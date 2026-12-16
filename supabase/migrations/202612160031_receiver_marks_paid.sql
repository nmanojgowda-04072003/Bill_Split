-- The person who is owed money can record that they received it, without the payer doing anything.
-- It is safe because it only ever lowers what is owed to the caller.
create or replace function public.record_received_payment(
  p_trip_id uuid,
  p_payer_id uuid,
  p_amount_minor bigint,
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
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED' using errcode='42501'; end if;
  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor > 9000000000000000 then raise exception 'INVALID_AMOUNT' using errcode='22023'; end if;
  if p_payer_id = auth.uid() then raise exception 'INVALID_PAYER' using errcode='22023'; end if;
  if not public.is_active_trip_member(p_trip_id,auth.uid()) or not public.is_active_trip_member(p_trip_id,p_payer_id) then
    raise exception 'NOT_TRIP_MEMBER' using errcode='42501';
  end if;
  -- one repayment at a time per trip, so two quick taps cannot both pass the balance check
  perform 1 from public.trips t where t.id=p_trip_id for update;
  if exists(select 1 from public.trips t where t.id=p_trip_id and t.ledger_locked) then
    raise exception 'LEDGER_LOCKED' using errcode='55000';
  end if;

  select b.net_minor into v_payer_net from public.get_trip_net_balances(p_trip_id) b where b.user_id=p_payer_id;
  select b.net_minor into v_recipient_net from public.get_trip_net_balances(p_trip_id) b where b.user_id=auth.uid();
  select coalesce(sum(s.amount_minor),0) into v_pending_out
  from public.settlements s where s.trip_id=p_trip_id and s.payer_id=p_payer_id and s.status='pending';
  select coalesce(sum(s.amount_minor),0) into v_pending_in
  from public.settlements s where s.trip_id=p_trip_id and s.recipient_id=auth.uid() and s.status='pending';
  if p_amount_minor > least(-coalesce(v_payer_net,0)-v_pending_out, coalesce(v_recipient_net,0)-v_pending_in) then
    raise exception 'REPAYMENT_EXCEEDS_OUTSTANDING_BALANCE' using errcode='22023';
  end if;

  insert into public.settlements(trip_id,payer_id,recipient_id,amount_minor,currency,status,idempotency_key,confirmed_at,confirmed_by)
  select p_trip_id,p_payer_id,auth.uid(),p_amount_minor,t.currency,'confirmed',p_idempotency_key,now(),auth.uid()
  from public.trips t where t.id=p_trip_id
  returning * into v_row;
  insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(p_trip_id,auth.uid(),'settlement.confirmed','settlement',v_row.id,jsonb_build_object('amount_minor',p_amount_minor));
  return v_row;
exception when unique_violation then
  raise exception 'DUPLICATE_SETTLEMENT_REQUEST' using errcode='23505';
end;
$$;

revoke all on function public.record_received_payment(uuid,uuid,bigint,uuid) from public;
grant execute on function public.record_received_payment(uuid,uuid,bigint,uuid) to authenticated;
