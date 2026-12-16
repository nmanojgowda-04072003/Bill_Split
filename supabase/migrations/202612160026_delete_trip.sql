-- Permanently delete a trip and everything recorded in it. Only the trip creator may do this.
-- The app removes the trip's storage files first; p_dry_run lets it confirm it is allowed before doing so.
create or replace function public.delete_trip(p_trip_id uuid, p_confirm_name text, p_dry_run boolean default false)
returns void
language plpgsql
security definer
set search_path=public
as $$
declare v_trip public.trips;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED' using errcode='42501'; end if;
  select * into v_trip from public.trips where id=p_trip_id for update;
  if not found or v_trip.created_by<>auth.uid() then
    raise exception 'ONLY_THE_TRIP_CREATOR_CAN_DELETE' using errcode='42501';
  end if;
  if trim(coalesce(p_confirm_name,''))<>trim(v_trip.name) then
    raise exception 'TRIP_NAME_DOES_NOT_MATCH' using errcode='22023';
  end if;
  if p_dry_run then return; end if;

  delete from public.expense_revisions where expense_id in (select id from public.expenses where trip_id=p_trip_id);
  delete from public.expenses where trip_id=p_trip_id;        -- splits and locations cascade
  delete from public.settlements where trip_id=p_trip_id;
  delete from public.activity_events where trip_id=p_trip_id; -- notifications cascade
  delete from public.trips where id=p_trip_id;                -- members, invites, permissions, join links cascade
end;
$$;

revoke all on function public.delete_trip(uuid,text,boolean) from public;
grant execute on function public.delete_trip(uuid,text,boolean) to authenticated;
