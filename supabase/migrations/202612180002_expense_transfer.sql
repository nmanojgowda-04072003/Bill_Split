-- Safe first-release expense transfer.
-- Receipt-bearing expenses and expenses in trips with settlement history are intentionally blocked.
create table if not exists public.expense_transfers (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.expenses(id),
  source_trip_id uuid not null references public.trips(id),
  destination_trip_id uuid not null references public.trips(id),
  initiated_by uuid not null references public.profiles(id),
  idempotency_key uuid not null unique,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (char_length(currency)=3),
  payer_id uuid not null references public.profiles(id),
  split_snapshot jsonb not null,
  expense_snapshot jsonb not null,
  created_at timestamptz not null default now(),
  constraint expense_transfers_different_trips check (source_trip_id <> destination_trip_id)
);
create index if not exists expense_transfers_source_idx on public.expense_transfers(source_trip_id,created_at desc);
create index if not exists expense_transfers_destination_idx on public.expense_transfers(destination_trip_id,created_at desc);
create index if not exists expense_transfers_expense_idx on public.expense_transfers(expense_id,created_at desc);
alter table public.expense_transfers enable row level security;
drop policy if exists "trip members read related expense transfers" on public.expense_transfers;
create policy "trip members read related expense transfers" on public.expense_transfers
for select to authenticated using (
  public.is_active_trip_member(source_trip_id,auth.uid())
  or public.is_active_trip_member(destination_trip_id,auth.uid())
);
revoke all on public.expense_transfers from anon, authenticated;
grant select on public.expense_transfers to authenticated;

create or replace function public.transfer_trip_expense(
  p_expense_id uuid,
  p_destination_trip_id uuid,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_expense public.expenses;
  v_source public.trips;
  v_destination public.trips;
  v_splits jsonb;
  v_transfer_id uuid;
  v_existing public.expense_transfers;
  v_source_role public.trip_role;
begin
  if v_actor is null then raise exception 'UNAUTHENTICATED' using errcode='42501'; end if;
  if p_expense_id is null or p_destination_trip_id is null or p_idempotency_key is null then
    raise exception 'INVALID_TRANSFER_REQUEST' using errcode='22023';
  end if;

  select * into v_existing from public.expense_transfers
    where idempotency_key=p_idempotency_key and initiated_by=v_actor;
  if found then
    if v_existing.expense_id<>p_expense_id or v_existing.destination_trip_id<>p_destination_trip_id then
      raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode='23505';
    end if;
    return jsonb_build_object('transfer_id',v_existing.id,'expense_id',v_existing.expense_id,
      'source_trip_id',v_existing.source_trip_id,'destination_trip_id',v_existing.destination_trip_id,
      'amount_minor',v_existing.amount_minor,'currency',v_existing.currency,'status','completed');
  end if;

  select * into v_expense from public.expenses where id=p_expense_id for update;
  if not found then raise exception 'EXPENSE_NOT_FOUND' using errcode='P0002'; end if;
  if v_expense.status <> 'confirmed' then raise exception 'EXPENSE_NOT_TRANSFERABLE' using errcode='55000'; end if;
  if v_expense.trip_id = p_destination_trip_id then raise exception 'SAME_TRIP' using errcode='22023'; end if;

  -- Lock both trip rows in deterministic order to serialize concurrent transfers and ledger changes.
  perform 1 from public.trips
    where id in (v_expense.trip_id,p_destination_trip_id)
    order by id for update;
  select * into v_source from public.trips where id=v_expense.trip_id;
  select * into v_destination from public.trips where id=p_destination_trip_id;
  if v_source.id is null or v_destination.id is null then raise exception 'TRIP_NOT_FOUND' using errcode='P0002'; end if;
  if v_source.status<>'active' or v_destination.status<>'active' then raise exception 'TRIP_NOT_ACTIVE' using errcode='55000'; end if;
  if v_source.ledger_locked or v_destination.ledger_locked then raise exception 'LEDGER_LOCKED' using errcode='55000'; end if;
  if v_source.currency <> v_destination.currency then raise exception 'CURRENCY_MISMATCH' using errcode='22023'; end if;

  if not public.is_active_trip_member(v_source.id,v_actor)
     or not public.is_active_trip_member(v_destination.id,v_actor) then
    raise exception 'TRANSFER_REQUIRES_ACTIVE_MEMBERSHIP_IN_BOTH_TRIPS' using errcode='42501';
  end if;

  select m.role into v_source_role from public.trip_members m
    where m.trip_id=v_source.id and m.user_id=v_actor and m.status='active';
  if not (
    v_source_role='creator'
    or v_expense.created_by=v_actor
    or public.has_trip_admin_permission(v_source.id,v_actor,'review_expenses')
  ) then raise exception 'SOURCE_TRANSFER_PERMISSION_DENIED' using errcode='42501'; end if;

  if not (
    exists(select 1 from public.trip_members m where m.trip_id=v_destination.id and m.user_id=v_actor and m.status='active' and m.role='creator')
    or public.has_trip_admin_permission(v_destination.id,v_actor,'review_expenses')
  ) then raise exception 'DESTINATION_TRANSFER_PERMISSION_DENIED' using errcode='42501'; end if;

  -- Phase 1 deliberately blocks receipts: their private storage paths are scoped to the source trip.
  if v_expense.receipt_path is not null then raise exception 'RECEIPT_TRANSFER_NOT_YET_SUPPORTED' using errcode='55000'; end if;

  -- Settlement rows are trip-level rather than expense-linked. Block if source trip has any live or confirmed settlement history.
  if exists(select 1 from public.settlements s where s.trip_id=v_source.id and s.status in ('pending','confirmed','disputed')) then
    raise exception 'SOURCE_TRIP_HAS_SETTLEMENT_HISTORY' using errcode='55000';
  end if;

  if not public.is_active_trip_member(v_destination.id,v_expense.paid_by) then
    raise exception 'PAYER_NOT_DESTINATION_MEMBER' using errcode='22023';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id',s.user_id,'share_minor',s.share_minor,
    'percentage_basis_points',s.percentage_basis_points,'share_units',s.share_units
  ) order by s.user_id),'[]'::jsonb)
  into v_splits from public.expense_splits s where s.expense_id=v_expense.id;

  if jsonb_array_length(v_splits)=0 then raise exception 'EXPENSE_SPLITS_MISSING' using errcode='55000'; end if;
  if exists(select 1 from public.expense_splits s
    where s.expense_id=v_expense.id and not public.is_active_trip_member(v_destination.id,s.user_id)) then
    raise exception 'MISSING_DESTINATION_PARTICIPANT' using errcode='22023';
  end if;
  if (select coalesce(sum(s.share_minor),0) from public.expense_splits s where s.expense_id=v_expense.id) <> v_expense.amount_minor then
    raise exception 'SPLITS_DO_NOT_RECONCILE' using errcode='22023';
  end if;

  insert into public.expense_transfers(
    expense_id,source_trip_id,destination_trip_id,initiated_by,idempotency_key,
    amount_minor,currency,payer_id,split_snapshot,expense_snapshot
  ) values (
    v_expense.id,v_source.id,v_destination.id,v_actor,p_idempotency_key,
    v_expense.amount_minor,v_source.currency,v_expense.paid_by,v_splits,to_jsonb(v_expense)
  ) returning id into v_transfer_id;

  update public.expenses set trip_id=v_destination.id,updated_at=now()
    where id=v_expense.id;
  update public.expense_locations set trip_id=v_destination.id
    where expense_id=v_expense.id;

  insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
  values
    (v_source.id,v_actor,'expense.transferred_out','expense',v_expense.id,
      jsonb_build_object('transfer_id',v_transfer_id,'destination_trip_id',v_destination.id,'destination_trip_name',v_destination.name,'amount_minor',v_expense.amount_minor,'currency',v_source.currency)),
    (v_destination.id,v_actor,'expense.transferred_in','expense',v_expense.id,
      jsonb_build_object('transfer_id',v_transfer_id,'source_trip_id',v_source.id,'source_trip_name',v_source.name,'amount_minor',v_expense.amount_minor,'currency',v_source.currency));

  return jsonb_build_object(
    'transfer_id',v_transfer_id,'expense_id',v_expense.id,
    'source_trip_id',v_source.id,'destination_trip_id',v_destination.id,
    'amount_minor',v_expense.amount_minor,'currency',v_source.currency,'status','completed'
  );
end;
$$;

revoke all on function public.transfer_trip_expense(uuid,uuid,uuid) from public, anon;
grant execute on function public.transfer_trip_expense(uuid,uuid,uuid) to authenticated;
