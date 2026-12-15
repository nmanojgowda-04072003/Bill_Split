-- Keep split input metadata in the immutable snapshot when an expense is reversed.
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
    coalesce((select jsonb_agg(jsonb_build_object('user_id',s.user_id,'share_minor',s.share_minor,
      'percentage_basis_points',s.percentage_basis_points,'share_units',s.share_units))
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
