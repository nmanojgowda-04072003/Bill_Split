create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  activity_event_id uuid not null references public.activity_events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  trip_id uuid not null references public.trips(id) on delete cascade,
  notification_type text not null,
  title text not null,
  message text not null,
  reference_type text,
  reference_id uuid,
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  unique(activity_event_id,user_id)
);
create index notifications_user_unread_idx on public.notifications(user_id,is_read,created_at desc);
create index notifications_user_created_idx on public.notifications(user_id,created_at desc);

alter table public.notifications enable row level security;
create policy "users read own notifications" on public.notifications
for select to authenticated using(user_id=auth.uid());
grant select on public.notifications to authenticated;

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
    and ((m.status='active' and (new.actor_id is null or m.user_id<>new.actor_id))
      or (new.event_type in ('member.request_rejected','member.removed') and m.user_id=new.entity_id))
  on conflict(activity_event_id,user_id) do nothing;
  return new;
end;
$$;

create trigger activity_event_notifications
after insert on public.activity_events
for each row execute function public.create_trip_activity_notifications();

create or replace function public.mark_trip_notification_read(p_notification_id uuid)
returns boolean
language plpgsql
security definer
set search_path=public
as $$
declare v_updated integer;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED' using errcode='42501'; end if;
  update public.notifications set is_read=true
  where id=p_notification_id and user_id=auth.uid() and is_read=false;
  get diagnostics v_updated=row_count;
  return v_updated=1;
end;
$$;

create or replace function public.mark_all_trip_notifications_read()
returns integer
language plpgsql
security definer
set search_path=public
as $$
declare v_updated integer;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED' using errcode='42501'; end if;
  update public.notifications set is_read=true
  where user_id=auth.uid() and is_read=false;
  get diagnostics v_updated=row_count;
  return v_updated;
end;
$$;

revoke all on function public.create_trip_activity_notifications() from public;
revoke all on function public.mark_trip_notification_read(uuid) from public;
revoke all on function public.mark_all_trip_notifications_read() from public;
grant execute on function public.mark_trip_notification_read(uuid) to authenticated;
grant execute on function public.mark_all_trip_notifications_read() to authenticated;
