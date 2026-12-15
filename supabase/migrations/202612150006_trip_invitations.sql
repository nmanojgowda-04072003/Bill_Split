create or replace function public.create_trip_invitation(
  p_trip_id uuid,
  p_email text,
  p_token_hash text,
  p_expires_at timestamptz
)
returns public.trip_invitations
language plpgsql
security definer
set search_path=public
as $$
declare v_row public.trip_invitations;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED' using errcode='42501'; end if;
  if not exists(
    select 1 from public.trip_members m
    where m.trip_id=p_trip_id and m.user_id=auth.uid()
      and m.status='active' and m.role in ('creator','admin')
  ) then raise exception 'INVITE_PERMISSION_DENIED' using errcode='42501'; end if;
  if p_expires_at <= now() or p_expires_at > now()+interval '8 days' then
    raise exception 'INVALID_INVITATION_EXPIRY' using errcode='22023';
  end if;
  if length(trim(p_email)) < 5 or length(p_email) > 254 then
    raise exception 'INVALID_EMAIL' using errcode='22023';
  end if;
  insert into public.trip_invitations(trip_id,email,invited_by,token_hash,expires_at)
  values(p_trip_id,lower(trim(p_email)),auth.uid(),p_token_hash,p_expires_at)
  returning * into v_row;
  insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(p_trip_id,auth.uid(),'member.invited','invitation',v_row.id,jsonb_build_object('email',v_row.email));
  return v_row;
end;
$$;

create or replace function public.accept_trip_invitation(p_token_hash text)
returns uuid
language plpgsql
security definer
set search_path=public
as $$
declare v_invite public.trip_invitations; v_email text;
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
  insert into public.trip_members(trip_id,user_id,role,status,joined_at)
  values(v_invite.trip_id,auth.uid(),'member','active',now())
  on conflict(trip_id,user_id) do update set status='active',role='member',joined_at=now();
  update public.trip_invitations set accepted_at=now() where id=v_invite.id;
  insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(v_invite.trip_id,auth.uid(),'member.joined','invitation',v_invite.id,'{}'::jsonb);
  return v_invite.trip_id;
end;
$$;

revoke all on function public.create_trip_invitation(uuid,text,text,timestamptz) from public;
revoke all on function public.accept_trip_invitation(text) from public;
grant execute on function public.create_trip_invitation(uuid,text,text,timestamptz) to authenticated;
grant execute on function public.accept_trip_invitation(text) to authenticated;
