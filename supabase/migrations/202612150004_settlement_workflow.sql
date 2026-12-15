alter table public.settlements add column if not exists idempotency_key uuid;
create unique index if not exists settlements_trip_idempotency_idx
on public.settlements(trip_id,idempotency_key) where idempotency_key is not null;

create or replace function public.record_trip_settlement(
  p_trip_id uuid,
  p_recipient_id uuid,
  p_amount_minor bigint,
  p_note text default null,
  p_idempotency_key uuid default null
)
returns public.settlements
language plpgsql
security definer
set search_path=public
as $$
declare v_row public.settlements;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED' using errcode='42501'; end if;
  if p_amount_minor <= 0 or p_amount_minor > 9000000000000000 then raise exception 'INVALID_AMOUNT' using errcode='22023'; end if;
  if p_recipient_id = auth.uid() then raise exception 'INVALID_RECIPIENT' using errcode='22023'; end if;
  if not public.is_active_trip_member(p_trip_id,auth.uid()) or not public.is_active_trip_member(p_trip_id,p_recipient_id) then
    raise exception 'NOT_TRIP_MEMBER' using errcode='42501';
  end if;
  if exists(select 1 from public.trips t where t.id=p_trip_id and t.ledger_locked) then
    raise exception 'LEDGER_LOCKED' using errcode='55000';
  end if;
  insert into public.settlements(trip_id,payer_id,recipient_id,amount_minor,currency,note,status,idempotency_key)
  select p_trip_id,auth.uid(),p_recipient_id,p_amount_minor,t.currency,p_note,'pending',p_idempotency_key
  from public.trips t where t.id=p_trip_id
  returning * into v_row;
  insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(p_trip_id,auth.uid(),'settlement.recorded','settlement',v_row.id,jsonb_build_object('amount_minor',p_amount_minor));
  return v_row;
exception when unique_violation then
  raise exception 'DUPLICATE_SETTLEMENT_REQUEST' using errcode='23505';
end;
$$;

create or replace function public.respond_to_settlement(p_settlement_id uuid,p_accept boolean)
returns public.settlements
language plpgsql
security definer
set search_path=public
as $$
declare v_row public.settlements;
begin
  update public.settlements s
  set status=case when p_accept then 'confirmed'::public.settlement_status else 'rejected'::public.settlement_status end,
      confirmed_at=case when p_accept then now() else null end,
      confirmed_by=case when p_accept then auth.uid() else null end,
      rejected_at=case when p_accept then null else now() end
  where s.id=p_settlement_id and s.recipient_id=auth.uid() and s.status='pending'
  returning * into v_row;
  if not found then raise exception 'SETTLEMENT_NOT_PENDING_OR_NOT_RECIPIENT' using errcode='42501'; end if;
  insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(v_row.trip_id,auth.uid(),case when p_accept then 'settlement.confirmed' else 'settlement.rejected' end,'settlement',v_row.id,jsonb_build_object('amount_minor',v_row.amount_minor));
  return v_row;
end;
$$;

revoke all on function public.record_trip_settlement(uuid,uuid,bigint,text,uuid) from public;
revoke all on function public.respond_to_settlement(uuid,boolean) from public;
grant execute on function public.record_trip_settlement(uuid,uuid,bigint,text,uuid) to authenticated;
grant execute on function public.respond_to_settlement(uuid,boolean) to authenticated;
