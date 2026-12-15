create table if not exists public.trip_admin_permissions (
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  can_manage_invitations boolean not null default false,
  can_approve_requests boolean not null default false,
  can_manage_members boolean not null default false,
  can_review_expenses boolean not null default false,
  assigned_by uuid not null references public.profiles(id),
  assigned_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (trip_id,user_id)
);

alter table public.trip_admin_permissions enable row level security;
drop policy if exists "creators and assigned admins read admin permissions" on public.trip_admin_permissions;
create policy "creators and assigned admins read admin permissions"
on public.trip_admin_permissions for select to authenticated
using (
  user_id=auth.uid()
  or exists(select 1 from public.trip_members m
    where m.trip_id=trip_admin_permissions.trip_id
      and m.user_id=auth.uid() and m.status='active' and m.role='creator')
);
grant select on public.trip_admin_permissions to authenticated;

create or replace function public.has_trip_admin_permission(
  p_trip_id uuid,p_user_id uuid,p_permission text
)
returns boolean
language sql
stable
security definer
set search_path=public,pg_temp
set row_security=off
as $$
  select p_user_id=auth.uid() and (exists(
    select 1 from public.trip_members m
    where m.trip_id=p_trip_id and m.user_id=p_user_id
      and m.status='active' and m.role='creator'
  ) or exists(
    select 1
    from public.trip_members m
    join public.trip_admin_permissions ap
      on ap.trip_id=m.trip_id and ap.user_id=m.user_id
    where m.trip_id=p_trip_id and m.user_id=p_user_id
      and m.status='active' and m.role='admin'
      and case p_permission
        when 'manage_invitations' then ap.can_manage_invitations
        when 'approve_requests' then ap.can_approve_requests
        when 'manage_members' then ap.can_manage_members
        when 'review_expenses' then ap.can_review_expenses
        else false
      end
  ));
$$;
revoke all on function public.has_trip_admin_permission(uuid,uuid,text) from public;
grant execute on function public.has_trip_admin_permission(uuid,uuid,text) to authenticated;

drop policy if exists "members read membership" on public.trip_members;
create policy "members read active membership and authorized pending requests"
on public.trip_members for select to authenticated
using (
  public.is_active_trip_member(trip_id)
  and (
    status='active'
    or public.has_trip_admin_permission(trip_id,auth.uid(),'approve_requests')
  )
);

create or replace function public.set_trip_admin_permissions(
  p_trip_id uuid,p_user_id uuid,p_permissions jsonb
)
returns public.trip_admin_permissions
language plpgsql
security definer
set search_path=public
as $$
declare v_row public.trip_admin_permissions; v_is_admin boolean;
  v_invites boolean; v_approvals boolean; v_members boolean; v_expenses boolean;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED' using errcode='42501'; end if;
  if not exists(select 1 from public.trip_members m where m.trip_id=p_trip_id
    and m.user_id=auth.uid() and m.status='active' and m.role='creator') then
    raise exception 'CREATOR_PERMISSION_REQUIRED' using errcode='42501';
  end if;
  if p_user_id=auth.uid() then raise exception 'CANNOT_CHANGE_CREATOR_ROLE' using errcode='22023'; end if;
  if not exists(select 1 from public.trip_members m where m.trip_id=p_trip_id
    and m.user_id=p_user_id and m.status='active' and m.role<>'creator') then
    raise exception 'ACTIVE_MEMBER_NOT_FOUND' using errcode='P0002';
  end if;
  perform 1 from public.trips where id=p_trip_id for update;
  if not found then raise exception 'TRIP_NOT_FOUND' using errcode='P0002'; end if;
  if p_permissions is null or jsonb_typeof(p_permissions)<>'object' then raise exception 'INVALID_PERMISSION_OBJECT' using errcode='22023'; end if;
  if exists(select 1 from jsonb_object_keys(p_permissions) as keys(key)
    where key not in ('is_admin','manage_invitations','approve_requests','manage_members','review_expenses')) then
    raise exception 'UNKNOWN_PERMISSION_KEY' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_each(p_permissions) e where jsonb_typeof(e.value)<>'boolean') then
    raise exception 'PERMISSIONS_MUST_BE_BOOLEAN' using errcode='22023';
  end if;
  v_is_admin:=coalesce((p_permissions->>'is_admin')::boolean,false);
  v_invites:=coalesce((p_permissions->>'manage_invitations')::boolean,false);
  v_approvals:=coalesce((p_permissions->>'approve_requests')::boolean,false);
  v_members:=coalesce((p_permissions->>'manage_members')::boolean,false);
  v_expenses:=coalesce((p_permissions->>'review_expenses')::boolean,false);

  if not v_is_admin then
    update public.trip_members set role='member'
    where trip_id=p_trip_id and user_id=p_user_id and role='admin';
    delete from public.trip_admin_permissions where trip_id=p_trip_id and user_id=p_user_id;
    insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
    values(p_trip_id,auth.uid(),'member.admin_revoked','trip_member',p_user_id,'{}'::jsonb);
    return null;
  end if;

  update public.trip_members set role='admin'
  where trip_id=p_trip_id and user_id=p_user_id and status='active';
  insert into public.trip_admin_permissions(
    trip_id,user_id,can_manage_invitations,can_approve_requests,
    can_manage_members,can_review_expenses,assigned_by,assigned_at,updated_at
  ) values(p_trip_id,p_user_id,v_invites,v_approvals,v_members,v_expenses,auth.uid(),now(),now())
  on conflict(trip_id,user_id) do update set
    can_manage_invitations=excluded.can_manage_invitations,
    can_approve_requests=excluded.can_approve_requests,
    can_manage_members=excluded.can_manage_members,
    can_review_expenses=excluded.can_review_expenses,
    assigned_by=auth.uid(),updated_at=now()
  returning * into v_row;
  insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(p_trip_id,auth.uid(),'member.admin_permissions_updated','trip_member',p_user_id,
    jsonb_build_object('manage_invitations',v_invites,'approve_requests',v_approvals,
      'manage_members',v_members,'review_expenses',v_expenses));
  return v_row;
end;
$$;

create or replace function public.review_trip_join_request(
  p_trip_id uuid,p_user_id uuid,p_approve boolean
)
returns public.trip_members
language plpgsql
security definer
set search_path=public
as $$
declare v_member public.trip_members;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED' using errcode='42501'; end if;
  if not public.has_trip_admin_permission(p_trip_id,auth.uid(),'approve_requests') then
    raise exception 'APPROVAL_PERMISSION_DENIED' using errcode='42501';
  end if;
  select * into v_member from public.trip_members
  where trip_id=p_trip_id and user_id=p_user_id and status='pending' for update;
  if not found then raise exception 'PENDING_REQUEST_NOT_FOUND' using errcode='P0002'; end if;
  update public.trip_members set status=case when p_approve then 'active'::public.member_status else 'removed'::public.member_status end,
    role='member',joined_at=case when p_approve then now() else joined_at end
  where id=v_member.id returning * into v_member;
  insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(p_trip_id,auth.uid(),case when p_approve then 'member.request_approved' else 'member.request_rejected' end,
    'trip_member',p_user_id,'{}'::jsonb);
  return v_member;
end;
$$;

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
  update public.trip_members set status='removed'
    where id=v_member.id returning * into v_member;
  insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(p_trip_id,auth.uid(),'member.removed','trip_member',p_user_id,'{}'::jsonb);
  return v_member;
end;
$$;

create or replace function public.create_trip_invitation(
  p_trip_id uuid,p_email text,p_token_hash text,p_expires_at timestamptz
)
returns public.trip_invitations
language plpgsql
security definer
set search_path=public
as $$
declare v_row public.trip_invitations;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED' using errcode='42501'; end if;
  if not public.has_trip_admin_permission(p_trip_id,auth.uid(),'manage_invitations') then
    raise exception 'INVITE_PERMISSION_DENIED' using errcode='42501';
  end if;
  if p_expires_at<=now() or p_expires_at>now()+interval '8 days' then
    raise exception 'INVALID_INVITATION_EXPIRY' using errcode='22023';
  end if;
  if length(trim(p_email))<5 or length(p_email)>254 then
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

create or replace function public.edit_trip_expense(
  p_expense_id uuid,p_title text,p_amount_minor bigint,p_expense_date timestamptz,
  p_paid_by uuid,p_category text,p_description text,p_split_method public.split_method,p_splits jsonb
)
returns public.expenses
language plpgsql
security definer
set search_path=public
as $$
declare v_expense public.expenses; v_total numeric; v_count integer;
begin
  select * into v_expense from public.expenses where id=p_expense_id for update;
  if not found then raise exception 'EXPENSE_NOT_FOUND' using errcode='P0002'; end if;
  if not public.is_active_trip_member(v_expense.trip_id,auth.uid()) then raise exception 'NOT_TRIP_MEMBER' using errcode='42501'; end if;
  if v_expense.created_by<>auth.uid()
    and not public.has_trip_admin_permission(v_expense.trip_id,auth.uid(),'review_expenses') then
    raise exception 'EXPENSE_EDIT_PERMISSION_DENIED' using errcode='42501';
  end if;
  if v_expense.status<>'confirmed' then raise exception 'EXPENSE_NOT_EDITABLE' using errcode='55000'; end if;
  perform 1 from public.trips where id=v_expense.trip_id for update;
  if exists(select 1 from public.trips where id=v_expense.trip_id and ledger_locked) then raise exception 'LEDGER_LOCKED' using errcode='55000'; end if;
  if p_amount_minor<=0 or p_amount_minor>9000000000000000 or length(trim(p_title)) not between 1 and 120 then
    raise exception 'INVALID_EXPENSE_FIELDS' using errcode='22023';
  end if;
  if not public.is_active_trip_member(v_expense.trip_id,p_paid_by) then raise exception 'PAYER_NOT_TRIP_MEMBER' using errcode='22023'; end if;
  if jsonb_typeof(p_splits)<>'array' or jsonb_array_length(p_splits)=0 then raise exception 'INVALID_SPLITS' using errcode='22023'; end if;
  select count(*),coalesce(sum((s.value->>'share_minor')::numeric),0)
    into v_count,v_total from jsonb_array_elements(p_splits) s(value);
  if v_total<>p_amount_minor then raise exception 'SPLITS_DO_NOT_RECONCILE' using errcode='22023'; end if;
  if v_count<>(select count(distinct s.value->>'user_id') from jsonb_array_elements(p_splits) s(value)) then
    raise exception 'DUPLICATE_SPLIT_MEMBER' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(p_splits) s(value)
    where (s.value->>'share_minor') !~ '^[0-9]+$'
      or not public.is_active_trip_member(v_expense.trip_id,(s.value->>'user_id')::uuid)) then
    raise exception 'INVALID_SPLIT_MEMBER_OR_AMOUNT' using errcode='22023';
  end if;
  insert into public.expense_revisions(expense_id,changed_by,previous_record,previous_splits)
  values(v_expense.id,auth.uid(),to_jsonb(v_expense),
    coalesce((select jsonb_agg(jsonb_build_object('user_id',s.user_id,'share_minor',s.share_minor))
      from public.expense_splits s where s.expense_id=v_expense.id),'[]'::jsonb));
  update public.expenses set title=trim(p_title),amount_minor=p_amount_minor,expense_date=p_expense_date,
    paid_by=p_paid_by,category=coalesce(nullif(trim(p_category),''),'other'),
    description=p_description,split_method=p_split_method,updated_at=now()
  where id=v_expense.id returning * into v_expense;
  delete from public.expense_splits where expense_id=v_expense.id;
  insert into public.expense_splits(expense_id,user_id,share_minor)
    select v_expense.id,(s.value->>'user_id')::uuid,(s.value->>'share_minor')::bigint
    from jsonb_array_elements(p_splits) s(value);
  insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
    values(v_expense.trip_id,auth.uid(),'expense.edited','expense',v_expense.id,jsonb_build_object('amount_minor',p_amount_minor));
  return v_expense;
end;
$$;

create or replace function public.reverse_trip_expense(p_expense_id uuid,p_reason text)
returns public.expenses
language plpgsql
security definer
set search_path=public
as $$
declare v_expense public.expenses;
begin
  select * into v_expense from public.expenses where id=p_expense_id for update;
  if not found then raise exception 'EXPENSE_NOT_FOUND' using errcode='P0002'; end if;
  if not public.is_active_trip_member(v_expense.trip_id,auth.uid()) then raise exception 'NOT_TRIP_MEMBER' using errcode='42501'; end if;
  if not public.has_trip_admin_permission(v_expense.trip_id,auth.uid(),'review_expenses') then
    raise exception 'EXPENSE_REVERSE_PERMISSION_DENIED' using errcode='42501';
  end if;
  if v_expense.status<>'confirmed' then raise exception 'EXPENSE_NOT_REVERSIBLE' using errcode='55000'; end if;
  perform 1 from public.trips where id=v_expense.trip_id for update;
  if exists(select 1 from public.trips where id=v_expense.trip_id and ledger_locked) then raise exception 'LEDGER_LOCKED' using errcode='55000'; end if;
  insert into public.expense_revisions(expense_id,changed_by,previous_record,previous_splits)
  values(v_expense.id,auth.uid(),to_jsonb(v_expense),
    coalesce((select jsonb_agg(jsonb_build_object('user_id',s.user_id,'share_minor',s.share_minor))
      from public.expense_splits s where s.expense_id=v_expense.id),'[]'::jsonb));
  update public.expenses set status='reversed',reversed_at=now(),updated_at=now()
    where id=v_expense.id returning * into v_expense;
  insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
    values(v_expense.trip_id,auth.uid(),'expense.reversed','expense',v_expense.id,
      jsonb_build_object('reason',left(coalesce(p_reason,''),300)));
  return v_expense;
end;
$$;

revoke all on function public.set_trip_admin_permissions(uuid,uuid,jsonb) from public;
revoke all on function public.review_trip_join_request(uuid,uuid,boolean) from public;
revoke all on function public.manage_trip_member(uuid,uuid,text) from public;
revoke all on function public.create_trip_invitation(uuid,text,text,timestamptz) from public;
revoke all on function public.edit_trip_expense(uuid,text,bigint,timestamptz,uuid,text,text,public.split_method,jsonb) from public;
revoke all on function public.reverse_trip_expense(uuid,text) from public;

grant execute on function public.set_trip_admin_permissions(uuid,uuid,jsonb) to authenticated;
grant execute on function public.review_trip_join_request(uuid,uuid,boolean) to authenticated;
grant execute on function public.manage_trip_member(uuid,uuid,text) to authenticated;
grant execute on function public.create_trip_invitation(uuid,text,text,timestamptz) to authenticated;
grant execute on function public.edit_trip_expense(uuid,text,bigint,timestamptz,uuid,text,text,public.split_method,jsonb) to authenticated;
grant execute on function public.reverse_trip_expense(uuid,text) to authenticated;
