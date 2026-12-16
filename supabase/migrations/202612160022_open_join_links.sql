-- Reusable "anyone with the link" join links. Joining only creates a PENDING request;
-- the creator / authorised admin still approves each person.
create table if not exists public.trip_join_links(
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  token_hash text not null unique,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);
create index if not exists trip_join_links_trip_idx on public.trip_join_links(trip_id);
alter table public.trip_join_links enable row level security;
-- No policies on purpose: the table is only reachable through the SECURITY DEFINER functions below.

create or replace function public.create_trip_join_link(p_trip_id uuid, p_token_hash text, p_expires_at timestamptz)
returns public.trip_join_links
language plpgsql security definer set search_path=public
as $$
declare v_row public.trip_join_links;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED' using errcode='42501'; end if;
  if not exists(
    select 1 from public.trip_members m
    where m.trip_id=p_trip_id and m.user_id=auth.uid() and m.status='active'
      and (m.role='creator' or (m.role='admin' and exists(
        select 1 from public.trip_admin_permissions ap
        where ap.trip_id=p_trip_id and ap.user_id=auth.uid() and ap.can_manage_invitations)))
  ) then raise exception 'INVITE_PERMISSION_DENIED' using errcode='42501'; end if;
  if p_expires_at <= now() or p_expires_at > now()+interval '31 days' then
    raise exception 'INVALID_INVITATION_EXPIRY' using errcode='22023';
  end if;
  -- one active link per trip: creating a new one revokes the previous
  update public.trip_join_links set revoked_at=now() where trip_id=p_trip_id and revoked_at is null;
  insert into public.trip_join_links(trip_id,token_hash,created_by,expires_at)
  values(p_trip_id,p_token_hash,auth.uid(),p_expires_at) returning * into v_row;
  insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(p_trip_id,auth.uid(),'member.invited','join_link',v_row.id,jsonb_build_object('open_link',true));
  return v_row;
end;
$$;

create or replace function public.revoke_trip_join_links(p_trip_id uuid)
returns void
language plpgsql security definer set search_path=public
as $$
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED' using errcode='42501'; end if;
  if not exists(select 1 from public.trip_members m where m.trip_id=p_trip_id and m.user_id=auth.uid()
      and m.status='active' and m.role in ('creator','admin')) then
    raise exception 'INVITE_PERMISSION_DENIED' using errcode='42501';
  end if;
  update public.trip_join_links set revoked_at=now() where trip_id=p_trip_id and revoked_at is null;
end;
$$;

create or replace function public.request_join_via_link(p_token_hash text)
returns uuid
language plpgsql security definer set search_path=public
as $$
declare v_link public.trip_join_links; v_member public.trip_members;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED' using errcode='42501'; end if;
  select * into v_link from public.trip_join_links l
  where l.token_hash=p_token_hash and l.revoked_at is null and l.expires_at>now();
  if not found then raise exception 'INVITATION_INVALID_OR_EXPIRED' using errcode='22023'; end if;
  if exists(select 1 from public.trips t where t.id=v_link.trip_id and t.status='archived') then
    raise exception 'TRIP_ARCHIVED' using errcode='55000';
  end if;
  select * into v_member from public.trip_members where trip_id=v_link.trip_id and user_id=auth.uid() for update;
  if found and v_member.status='active' then
    return v_link.trip_id;  -- already in: just open the trip
  elsif found and v_member.status='pending' then
    raise exception 'JOIN_REQUEST_ALREADY_PENDING' using errcode='23505';
  elsif found then
    update public.trip_members set status='pending',role='member',joined_at=null where id=v_member.id;
  else
    insert into public.trip_members(trip_id,user_id,role,status,joined_at)
    values(v_link.trip_id,auth.uid(),'member','pending',null);
  end if;
  insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(v_link.trip_id,auth.uid(),'member.request_submitted','trip_member',auth.uid(),
    jsonb_build_object('join_link_id',v_link.id));
  return v_link.trip_id;
end;
$$;

revoke all on function public.create_trip_join_link(uuid,text,timestamptz) from public;
revoke all on function public.revoke_trip_join_links(uuid) from public;
revoke all on function public.request_join_via_link(text) from public;
grant execute on function public.create_trip_join_link(uuid,text,timestamptz) to authenticated;
grant execute on function public.revoke_trip_join_links(uuid) to authenticated;
grant execute on function public.request_join_via_link(text) to authenticated;
