-- Whoever can approve a join request needs to see who is asking.
drop policy if exists "approvers see pending requesters" on public.profiles;
create policy "approvers see pending requesters" on public.profiles
for select to authenticated using (
  exists (
    select 1 from public.trip_members p
    where p.user_id = profiles.id and p.status = 'pending'
      and public.has_trip_admin_permission(p.trip_id, auth.uid(), 'approve_requests')
  )
);
