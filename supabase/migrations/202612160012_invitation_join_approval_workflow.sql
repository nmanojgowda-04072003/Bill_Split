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

create or replace function public.create_trip_activity_notifications()
returns trigger
language plpgsql
security definer
set search_path=public
as $$
declare v_title text; v_message text;
begin
  v_title:=case new.event_type
    when 'member.invited' then 'Trip invitation created'
    when 'member.joined' then 'A member joined'
    when 'member.request_submitted' then 'New join request'
    when 'member.request_approved' then 'Join request approved'
    when 'member.request_rejected' then 'Join request rejected'
    when 'member.removed' then 'A member was removed'
    when 'member.admin_permissions_updated' then 'Admin permissions updated'
    when 'member.admin_revoked' then 'Admin access revoked'
    when 'expense.created' then 'New expense added'
    when 'expense.edited' then 'Expense updated'
    when 'expense.reversed' then 'Expense reversed'
    when 'settlement.recorded' then 'Repayment recorded'
    when 'settlement.confirmed' then 'Repayment confirmed'
    when 'settlement.rejected' then 'Repayment rejected'
    when 'ledger.locked' then 'Expense ledger locked'
    when 'ledger.unlocked' then 'Expense ledger unlocked'
    when 'trip.completed' then 'Trip completed'
    when 'trip.archived' then 'Trip archived'
    else 'Trip activity'
  end;
  v_message:=case new.event_type
    when 'member.invited' then 'A trip invitation was created.'
    when 'member.joined' then 'A new member joined the trip.'
    when 'member.request_submitted' then 'A person requested to join the trip.'
    when 'member.request_approved' then 'A pending join request was approved.'
    when 'member.request_rejected' then 'A pending join request was rejected.'
    when 'member.removed' then 'A member no longer has access to the trip.'
    when 'member.admin_permissions_updated' then 'A trip admin permission set was changed.'
    when 'member.admin_revoked' then 'A member’s admin access was revoked.'
    when 'expense.created' then 'A confirmed expense was added to the trip.'
    when 'expense.edited' then 'A confirmed expense was updated.'
    when 'expense.reversed' then 'An expense was reversed with an audit record.'
    when 'settlement.recorded' then 'A repayment is waiting for recipient review.'
    when 'settlement.confirmed' then 'A repayment was confirmed by its recipient.'
    when 'settlement.rejected' then 'A repayment was rejected by its recipient.'
    when 'ledger.locked' then 'New expense changes are disabled.'
    when 'ledger.unlocked' then 'Expense changes are enabled again.'
    when 'trip.completed' then 'The trip has been marked completed.'
    when 'trip.archived' then 'The trip has been archived.'
    else 'There is new activity in your trip.'
  end;
  insert into public.notifications(
    activity_event_id,user_id,trip_id,notification_type,title,message,reference_type,reference_id
  )
  select new.id,m.user_id,new.trip_id,new.event_type,v_title,v_message,new.entity_type,new.entity_id
  from public.trip_members m
  where m.trip_id=new.trip_id
    and (
      (
        m.status='active'
        and (new.actor_id is null or m.user_id<>new.actor_id)
        and (
          new.event_type<>'member.request_submitted'
          or m.role='creator'
          or exists(
            select 1 from public.trip_admin_permissions ap
            where ap.trip_id=new.trip_id and ap.user_id=m.user_id
              and ap.can_approve_requests
          )
        )
      )
      or (
        new.event_type in ('member.request_rejected','member.removed')
        and m.user_id=new.entity_id
      )
    )
  on conflict(activity_event_id,user_id) do nothing;
  return new;
end;
$$;

