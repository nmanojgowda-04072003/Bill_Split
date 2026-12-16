-- A member can only be removed once they owe nothing, are owed nothing and have no payment waiting.
create or replace function public.manage_trip_member(
  p_trip_id uuid,p_user_id uuid,p_action text
)
returns public.trip_members
language plpgsql
security definer
set search_path=public
as $$
declare v_member public.trip_members; v_actor_role public.trip_role;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED' using errcode='42501'; end if;
  if p_action<>'remove' then raise exception 'INVALID_MEMBER_ACTION' using errcode='22023'; end if;
  if not public.has_trip_admin_permission(p_trip_id,auth.uid(),'manage_members') then
    raise exception 'MEMBER_MANAGEMENT_PERMISSION_DENIED' using errcode='42501';
  end if;
  select role into v_actor_role from public.trip_members
    where trip_id=p_trip_id and user_id=auth.uid() and status='active';
  select * into v_member from public.trip_members
    where trip_id=p_trip_id and user_id=p_user_id and status='active' for update;
  if not found then raise exception 'ACTIVE_MEMBER_NOT_FOUND' using errcode='P0002'; end if;
  if v_member.role='creator' or p_user_id=auth.uid() then
    raise exception 'CANNOT_REMOVE_CREATOR_OR_SELF' using errcode='42501';
  end if;
  if v_actor_role='admin' and v_member.role<>'member' then
    raise exception 'ADMIN_CANNOT_REMOVE_ANOTHER_ADMIN' using errcode='42501';
  end if;
  -- removing someone with money outstanding would silently erase the debt
  perform 1 from public.trips where id=p_trip_id for update;
  if exists(select 1 from public.get_trip_net_balances(p_trip_id) b where b.user_id=p_user_id and b.net_minor<>0)
     or exists(select 1 from public.settlements s where s.trip_id=p_trip_id and s.status='pending' and p_user_id in (s.payer_id,s.recipient_id)) then
    raise exception 'MEMBER_HAS_UNSETTLED_BALANCE' using errcode='55000';
  end if;
  update public.trip_members set status='removed'
    where id=v_member.id returning * into v_member;
  insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(p_trip_id,auth.uid(),'member.removed','trip_member',p_user_id,'{}'::jsonb);
  return v_member;
end;
$$;
