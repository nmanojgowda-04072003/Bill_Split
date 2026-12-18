-- Allow the authenticated trip owner to update their own trip row directly.
-- Do not depend on a trip_members subquery for ownership: that relation has its
-- own RLS policies and can make an otherwise valid creator update return no row.
drop policy if exists "trip owner updates own trip" on public.trips;
create policy "trip owner updates own trip" on public.trips
for update to authenticated
using (created_by = auth.uid())
with check (created_by = auth.uid());
