-- Prevent a payer from recording more pending/confirmed repayment than the
-- currently outstanding amount they owe, or more than the recipient is due.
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
declare
  v_row public.settlements;
  v_payer_net numeric;
  v_recipient_net numeric;
  v_pending_out numeric;
  v_pending_in numeric;
  v_available numeric;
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

  select b.net_minor into v_payer_net
  from public.get_trip_net_balances(p_trip_id) b where b.user_id=auth.uid();
  select b.net_minor into v_recipient_net
  from public.get_trip_net_balances(p_trip_id) b where b.user_id=p_recipient_id;
  if coalesce(v_payer_net,0) >= 0 or coalesce(v_recipient_net,0) <= 0 then
    raise exception 'NO_OUTSTANDING_DEBT_BETWEEN_PARTIES' using errcode='22023';
  end if;

  select coalesce(sum(s.amount_minor),0) into v_pending_out
  from public.settlements s where s.trip_id=p_trip_id and s.payer_id=auth.uid() and s.status='pending';
  select coalesce(sum(s.amount_minor),0) into v_pending_in
  from public.settlements s where s.trip_id=p_trip_id and s.recipient_id=p_recipient_id and s.status='pending';
  v_available := least((-v_payer_net)-v_pending_out, v_recipient_net-v_pending_in);
  if p_amount_minor > v_available then
    raise exception 'REPAYMENT_EXCEEDS_OUTSTANDING_BALANCE' using errcode='22023';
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
