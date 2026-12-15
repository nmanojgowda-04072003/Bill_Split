create or replace function public.set_trip_ledger_lock(p_trip_id uuid,p_locked boolean)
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
    raise exception 'LEDGER_LOCK_PERMISSION_DENIED' using errcode='42501';
  end if;
  update public.trips set ledger_locked=p_locked,updated_at=now()
  where id=p_trip_id returning * into v_trip;
  insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(p_trip_id,auth.uid(),case when p_locked then 'ledger.locked' else 'ledger.unlocked' end,'trip',p_trip_id,jsonb_build_object('locked',p_locked));
  return v_trip;
end;
$$;
revoke all on function public.set_trip_ledger_lock(uuid,boolean) from public;
grant execute on function public.set_trip_ledger_lock(uuid,boolean) to authenticated;
