create table public.expense_revisions(
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.expenses(id),
  changed_by uuid not null references public.profiles(id),
  previous_record jsonb not null,
  previous_splits jsonb not null,
  created_at timestamptz not null default now()
);
create index expense_revisions_expense_idx on public.expense_revisions(expense_id,created_at desc);
alter table public.expense_revisions enable row level security;
create policy "members read expense revisions" on public.expense_revisions
for select to authenticated using (
  exists(select 1 from public.expenses e where e.id=expense_id and public.is_active_trip_member(e.trip_id,auth.uid()))
);
grant select on public.expense_revisions to authenticated;

create or replace function public.edit_trip_expense(
  p_expense_id uuid,
  p_title text,
  p_amount_minor bigint,
  p_expense_date timestamptz,
  p_paid_by uuid,
  p_category text,
  p_description text,
  p_split_method public.split_method,
  p_splits jsonb
)
returns public.expenses
language plpgsql
security definer
set search_path=public
as $$
declare v_expense public.expenses; v_role public.trip_role; v_total numeric; v_count integer;
begin
  select * into v_expense from public.expenses where id=p_expense_id for update;
  if not found then raise exception 'EXPENSE_NOT_FOUND' using errcode='P0002'; end if;
  if not public.is_active_trip_member(v_expense.trip_id,auth.uid()) then raise exception 'NOT_TRIP_MEMBER' using errcode='42501'; end if;
  select role into v_role from public.trip_members where trip_id=v_expense.trip_id and user_id=auth.uid() and status='active';
  if v_expense.created_by<>auth.uid() and v_role not in ('creator','admin') then
    raise exception 'EXPENSE_EDIT_PERMISSION_DENIED' using errcode='42501';
  end if;
  if v_expense.status<>'confirmed' then raise exception 'EXPENSE_NOT_EDITABLE' using errcode='55000'; end if;
  perform 1 from public.trips where id=v_expense.trip_id for update;
  if exists(select 1 from public.trips where id=v_expense.trip_id and ledger_locked) then
    raise exception 'LEDGER_LOCKED' using errcode='55000';
  end if;
  if p_amount_minor<=0 or p_amount_minor>9000000000000000 or length(trim(p_title)) not between 1 and 120 then
    raise exception 'INVALID_EXPENSE_FIELDS' using errcode='22023';
  end if;
  if not public.is_active_trip_member(v_expense.trip_id,p_paid_by) then raise exception 'PAYER_NOT_TRIP_MEMBER' using errcode='22023'; end if;
  if jsonb_typeof(p_splits)<>'array' or jsonb_array_length(p_splits)=0 then raise exception 'INVALID_SPLITS' using errcode='22023'; end if;
  select count(*),coalesce(sum((s.value->>'share_minor')::numeric),0)
  into v_count,v_total from jsonb_array_elements(p_splits) s(value);
  if v_total<>p_amount_minor then raise exception 'SPLITS_DO_NOT_RECONCILE' using errcode='22023'; end if;
  if v_count<>(select count(distinct s.value->>'user_id') from jsonb_array_elements(p_splits) s(value)) then
    raise exception 'DUPLICATE_SPLIT_MEMBER' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(p_splits) s(value)
    where (s.value->>'share_minor') !~ '^[0-9]+$'
      or not public.is_active_trip_member(v_expense.trip_id,(s.value->>'user_id')::uuid)) then
    raise exception 'INVALID_SPLIT_MEMBER_OR_AMOUNT' using errcode='22023';
  end if;

  insert into public.expense_revisions(expense_id,changed_by,previous_record,previous_splits)
  values(
    v_expense.id,auth.uid(),to_jsonb(v_expense),
    coalesce((select jsonb_agg(jsonb_build_object('user_id',s.user_id,'share_minor',s.share_minor))
      from public.expense_splits s where s.expense_id=v_expense.id),'[]'::jsonb)
  );
  update public.expenses set title=trim(p_title),amount_minor=p_amount_minor,expense_date=p_expense_date,
    paid_by=p_paid_by,category=coalesce(nullif(trim(p_category),''),'other'),
    description=p_description,split_method=p_split_method,updated_at=now()
  where id=v_expense.id returning * into v_expense;
  delete from public.expense_splits where expense_id=v_expense.id;
  insert into public.expense_splits(expense_id,user_id,share_minor)
  select v_expense.id,(s.value->>'user_id')::uuid,(s.value->>'share_minor')::bigint
  from jsonb_array_elements(p_splits) s(value);
  insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(v_expense.trip_id,auth.uid(),'expense.edited','expense',v_expense.id,jsonb_build_object('amount_minor',p_amount_minor));
  return v_expense;
end;
$$;

create or replace function public.reverse_trip_expense(p_expense_id uuid,p_reason text)
returns public.expenses
language plpgsql
security definer
set search_path=public
as $$
declare v_expense public.expenses; v_role public.trip_role;
begin
  select * into v_expense from public.expenses where id=p_expense_id for update;
  if not found then raise exception 'EXPENSE_NOT_FOUND' using errcode='P0002'; end if;
  if not public.is_active_trip_member(v_expense.trip_id,auth.uid()) then raise exception 'NOT_TRIP_MEMBER' using errcode='42501'; end if;
  select role into v_role from public.trip_members where trip_id=v_expense.trip_id and user_id=auth.uid() and status='active';
  if v_role not in ('creator','admin') then raise exception 'EXPENSE_REVERSE_PERMISSION_DENIED' using errcode='42501'; end if;
  if v_expense.status<>'confirmed' then raise exception 'EXPENSE_NOT_REVERSIBLE' using errcode='55000'; end if;
  perform 1 from public.trips where id=v_expense.trip_id for update;
  if exists(select 1 from public.trips where id=v_expense.trip_id and ledger_locked) then raise exception 'LEDGER_LOCKED' using errcode='55000'; end if;
  insert into public.expense_revisions(expense_id,changed_by,previous_record,previous_splits)
  values(v_expense.id,auth.uid(),to_jsonb(v_expense),
    coalesce((select jsonb_agg(jsonb_build_object('user_id',s.user_id,'share_minor',s.share_minor))
      from public.expense_splits s where s.expense_id=v_expense.id),'[]'::jsonb));
  update public.expenses set status='reversed',reversed_at=now(),updated_at=now()
  where id=v_expense.id returning * into v_expense;
  insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(v_expense.trip_id,auth.uid(),'expense.reversed','expense',v_expense.id,jsonb_build_object('reason',left(coalesce(p_reason,''),300)));
  return v_expense;
end;
$$;

revoke all on function public.edit_trip_expense(uuid,text,bigint,timestamptz,uuid,text,text,public.split_method,jsonb) from public;
revoke all on function public.reverse_trip_expense(uuid,text) from public;
grant execute on function public.edit_trip_expense(uuid,text,bigint,timestamptz,uuid,text,text,public.split_method,jsonb) to authenticated;
grant execute on function public.reverse_trip_expense(uuid,text) to authenticated;
