-- Atomic expense creation: the API calls this function only after validating the caller's Supabase access token.
-- All money values are integer minor units and each expense must reconcile exactly.
create or replace function public.create_expense_with_splits(
  p_trip_id uuid,
  p_title text,
  p_amount_minor bigint,
  p_expense_date timestamptz,
  p_paid_by uuid,
  p_created_by uuid,
  p_category text,
  p_description text,
  p_split_method public.split_method,
  p_splits jsonb,
  p_idempotency_key uuid default null,
  p_receipt_path text default null
)
returns public.expenses
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expense public.expenses;
  v_split_total numeric;
  v_split_count integer;
begin
  if auth.uid() is null or auth.uid() <> p_created_by then
    raise exception 'UNAUTHORIZED' using errcode = '42501';
  end if;
  if p_amount_minor <= 0 or p_amount_minor > 9000000000000000 then
    raise exception 'INVALID_AMOUNT' using errcode = '22023';
  end if;
  if length(trim(p_title)) not between 1 and 120 then
    raise exception 'INVALID_TITLE' using errcode = '22023';
  end if;
  if jsonb_typeof(p_splits) <> 'array' or jsonb_array_length(p_splits) = 0 then
    raise exception 'INVALID_SPLITS' using errcode = '22023';
  end if;
  if not public.is_active_trip_member(p_trip_id, auth.uid()) then
    raise exception 'NOT_TRIP_MEMBER' using errcode = '42501';
  end if;
  if not public.is_active_trip_member(p_trip_id, p_paid_by) then
    raise exception 'PAYER_NOT_TRIP_MEMBER' using errcode = '22023';
  end if;
  perform 1 from public.trips t where t.id = p_trip_id for update;
  if not found then raise exception 'TRIP_NOT_FOUND' using errcode = 'P0002'; end if;
  if exists (select 1 from public.trips t where t.id = p_trip_id and t.ledger_locked) then
    raise exception 'LEDGER_LOCKED' using errcode = '55000';
  end if;

  select count(*), coalesce(sum((s.value->>'share_minor')::numeric), 0)
  into v_split_count, v_split_total
  from jsonb_array_elements(p_splits) s(value);

  if v_split_count <> (select count(distinct s.value->>'user_id') from jsonb_array_elements(p_splits) s(value)) then
    raise exception 'DUPLICATE_SPLIT_MEMBER' using errcode = '22023';
  end if;
  if v_split_total <> p_amount_minor then
    raise exception 'SPLITS_DO_NOT_RECONCILE' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_splits) s(value)
    where (s.value->>'share_minor') is null
      or (s.value->>'share_minor') !~ '^[0-9]+$'
      or (s.value->>'share_minor')::numeric < 0
      or not public.is_active_trip_member(p_trip_id, (s.value->>'user_id')::uuid)
  ) then
    raise exception 'INVALID_SPLIT_MEMBER_OR_AMOUNT' using errcode = '22023';
  end if;

  if p_receipt_path is not null and (
    p_receipt_path not like p_trip_id::text || '/' || auth.uid()::text || '/%'
    or not exists(select 1 from storage.objects o where o.bucket_id='trip-receipts' and o.name=p_receipt_path)
  ) then
    raise exception 'INVALID_RECEIPT_PATH' using errcode = '42501';
  end if;

  insert into public.expenses (
    trip_id, paid_by, created_by, title, description, category,
    amount_minor, expense_date, split_method, status, source, idempotency_key, receipt_path
  ) values (
    p_trip_id, p_paid_by, p_created_by, trim(p_title), p_description,
    coalesce(nullif(trim(p_category), ''), 'other'), p_amount_minor,
    p_expense_date, p_split_method, 'confirmed', 'manual', p_idempotency_key, p_receipt_path
  ) returning * into v_expense;

  insert into public.expense_splits(expense_id, user_id, share_minor)
  select v_expense.id, (s.value->>'user_id')::uuid, (s.value->>'share_minor')::bigint
  from jsonb_array_elements(p_splits) s(value);

  update public.expenses set confirmed_at = now() where id = v_expense.id returning * into v_expense;
  insert into public.activity_events(trip_id, actor_id, event_type, entity_type, entity_id, metadata)
  values (p_trip_id, auth.uid(), 'expense.created', 'expense', v_expense.id,
          jsonb_build_object('amount_minor', p_amount_minor, 'currency', (select currency from public.trips where id=p_trip_id)));
  return v_expense;
exception
  when unique_violation then
    raise exception 'DUPLICATE_EXPENSE_REQUEST' using errcode = '23505';
end;
$$;

revoke all on function public.create_expense_with_splits(uuid,text,bigint,timestamptz,uuid,uuid,text,text,public.split_method,jsonb,uuid,text) from public;
grant execute on function public.create_expense_with_splits(uuid,text,bigint,timestamptz,uuid,uuid,text,text,public.split_method,jsonb,uuid,text) to authenticated;

create or replace function public.get_trip_net_balances(p_trip_id uuid)
returns table(user_id uuid, net_minor numeric)
language sql
stable
security definer
set search_path = public
as $$
  with member_ids as (
    select m.user_id from public.trip_members m
    where m.trip_id = p_trip_id and m.status = 'active'
  ),
  paid as (
    select e.paid_by as user_id, sum(e.amount_minor)::numeric as amount
    from public.expenses e
    where e.trip_id = p_trip_id and e.status = 'confirmed'
    group by e.paid_by
  ),
  owed as (
    select s.user_id, sum(s.share_minor)::numeric as amount
    from public.expense_splits s
    join public.expenses e on e.id = s.expense_id
    where e.trip_id = p_trip_id and e.status = 'confirmed'
    group by s.user_id
  ),
  paid_settlements as (
    select payer_id as user_id, sum(amount_minor)::numeric as amount
    from public.settlements
    where trip_id = p_trip_id and status = 'confirmed'
    group by payer_id
  ),
  received_settlements as (
    select recipient_id as user_id, sum(amount_minor)::numeric as amount
    from public.settlements
    where trip_id = p_trip_id and status = 'confirmed'
    group by recipient_id
  )
  select m.user_id,
    coalesce(p.amount,0) - coalesce(o.amount,0)
    - coalesce(ps.amount,0) + coalesce(rs.amount,0) as net_minor
  from member_ids m
  left join paid p on p.user_id = m.user_id
  left join owed o on o.user_id = m.user_id
  left join paid_settlements ps on ps.user_id = m.user_id
  left join received_settlements rs on rs.user_id = m.user_id
  where public.is_active_trip_member(p_trip_id, auth.uid())
  order by m.user_id;
$$;
revoke all on function public.get_trip_net_balances(uuid) from public;
grant execute on function public.get_trip_net_balances(uuid) to authenticated;
