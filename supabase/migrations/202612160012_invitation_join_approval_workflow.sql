create or replace function public.accept_trip_invitation(p_token_hash text)
returns uuid
language plpgsql
security definer
set search_path=public
as $$
declare v_invite public.trip_invitations; v_email text; v_member public.trip_members;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED' using errcode='42501'; end if;
  select lower(u.email) into v_email from auth.users u where u.id=auth.uid();
  select * into v_invite from public.trip_invitations i
  where i.token_hash=p_token_hash and i.accepted_at is null and i.expires_at>now()
  for update;
  if not found then raise exception 'INVITATION_INVALID_OR_EXPIRED' using errcode='22023'; end if;
  if v_email is null or v_email<>lower(v_invite.email) then
    raise exception 'INVITATION_EMAIL_MISMATCH' using errcode='42501';
  end if;
  if exists(select 1 from public.trips t where t.id=v_invite.trip_id and t.status='archived') then
    raise exception 'TRIP_ARCHIVED' using errcode='55000';
  end if;

  select * into v_member from public.trip_members
  where trip_id=v_invite.trip_id and user_id=auth.uid() for update;
  if found and v_member.status='active' then
    raise exception 'ALREADY_ACTIVE_TRIP_MEMBER' using errcode='23505';
  elsif found and v_member.status='pending' then
    raise exception 'JOIN_REQUEST_ALREADY_PENDING' using errcode='23505';
  elsif found then
    update public.trip_members set status='pending',role='member',joined_at=null
    where id=v_member.id;
  else
    insert into public.trip_members(trip_id,user_id,role,status,joined_at)
    values(v_invite.trip_id,auth.uid(),'member','pending',null);
  end if;

  update public.trip_invitations set accepted_at=now() where id=v_invite.id;
  insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(v_invite.trip_id,auth.uid(),'member.request_submitted','trip_member',auth.uid(),
    jsonb_build_object('invitation_id',v_invite.id));
  return v_invite.trip_id;
end;
$$;

revoke all on function public.accept_trip_invitation(text) from public;
grant execute on function public.accept_trip_invitation(text) to authenticated;
