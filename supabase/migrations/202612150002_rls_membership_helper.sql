-- Replace recursive membership policies with a narrowly scoped SECURITY DEFINER helper.
-- This avoids RLS policy recursion when policies query trip_members itself.
create or replace function public.is_active_trip_member(p_trip_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.trip_members m
    where m.trip_id = p_trip_id and m.user_id = p_user_id and m.status = 'active'
  );
$$;
revoke all on function public.is_active_trip_member(uuid, uuid) from public;
grant execute on function public.is_active_trip_member(uuid, uuid) to authenticated;

drop policy if exists "active members read trips" on public.trips;
drop policy if exists "creator updates trip" on public.trips;
drop policy if exists "members read membership" on public.trip_members;
drop policy if exists "members read expenses" on public.expenses;
drop policy if exists "members create own expenses" on public.expenses;
drop policy if exists "members read splits" on public.expense_splits;
drop policy if exists "members read settlements" on public.settlements;
drop policy if exists "members record repayments" on public.settlements;
drop policy if exists "recipients confirm settlements" on public.settlements;
drop policy if exists "members read activity" on public.activity_events;
drop policy if exists "profile self read" on public.profiles;

create policy "profiles visible to trip peers" on public.profiles
for select to authenticated using (
  id = auth.uid() or exists (
    select 1 from public.trip_members mine
    join public.trip_members peer on peer.trip_id = mine.trip_id
    where mine.user_id = auth.uid() and mine.status = 'active'
      and peer.user_id = profiles.id and peer.status = 'active'
  )
);
create policy "active members read trips" on public.trips
for select to authenticated using (public.is_active_trip_member(id));
create policy "creator updates trip" on public.trips
for update to authenticated using (
  exists (select 1 from public.trip_members m where m.trip_id = id and m.user_id = auth.uid() and m.role = 'creator' and m.status = 'active')
);
create policy "members read membership" on public.trip_members
for select to authenticated using (public.is_active_trip_member(trip_id));
create policy "members read expenses" on public.expenses
for select to authenticated using (public.is_active_trip_member(trip_id));
create policy "members create own expenses" on public.expenses
for insert to authenticated with check (created_by = auth.uid() and public.is_active_trip_member(trip_id));
create policy "members read splits" on public.expense_splits
for select to authenticated using (
  exists (select 1 from public.expenses e where e.id = expense_id and public.is_active_trip_member(e.trip_id))
);
create policy "members read settlements" on public.settlements
for select to authenticated using (public.is_active_trip_member(trip_id));
create policy "members record repayments" on public.settlements
for insert to authenticated with check (payer_id = auth.uid() and public.is_active_trip_member(trip_id));
create policy "recipients confirm settlements" on public.settlements
for update to authenticated using (recipient_id = auth.uid() and public.is_active_trip_member(trip_id))
with check (recipient_id = auth.uid() and public.is_active_trip_member(trip_id));
create policy "members read activity" on public.activity_events
for select to authenticated using (public.is_active_trip_member(trip_id));
