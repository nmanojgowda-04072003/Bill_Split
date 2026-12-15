-- Creator-controlled trip lifecycle (PRD 9.3): upcoming -> active -> completed -> archived.
-- Completion does not settle balances. Archiving also locks the ledger.
create or replace function public.set_trip_status(p_trip_id uuid,p_status public.trip_status)
returns public.trips
language plpgsql
security definer
set search_path=public
as $$
declare v_trip public.trips;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED' using errcode='42501'; end if;
  select * into v_trip from public.trips where id=p_trip_id for update;
  if not found then raise exception 'TRIP_NOT_FOUND' using errcode='P0002'; end if;
  if not exists(select 1 from public.trip_members m where m.trip_id=p_trip_id and m.user_id=auth.uid() and m.status='active' and m.role='creator') then
    raise exception 'TRIP_STATUS_PERMISSION_DENIED' using errcode='42501';
  end if;
  if v_trip.status=p_status then return v_trip; end if;
  if not (
    (v_trip.status='upcoming'  and p_status in ('active','completed'))
    or (v_trip.status='active'    and p_status in ('completed'))
    or (v_trip.status='completed' and p_status in ('active','archived'))
    or (v_trip.status='archived'  and p_status in ('completed'))
  ) then
    raise exception 'INVALID_STATUS_TRANSITION' using errcode='22023';
  end if;
  update public.trips
  set status=p_status,
      ledger_locked=case when p_status='archived' then true else ledger_locked end,
      updated_at=now()
  where id=p_trip_id returning * into v_trip;
  insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(p_trip_id,auth.uid(),'trip.status_changed','trip',p_trip_id,jsonb_build_object('status',p_status));
  return v_trip;
end;
$$;
revoke all on function public.set_trip_status(uuid,public.trip_status) from public;
grant execute on function public.set_trip_status(uuid,public.trip_status) to authenticated;
