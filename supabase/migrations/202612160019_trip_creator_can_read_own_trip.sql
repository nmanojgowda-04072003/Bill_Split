-- INSERT ... RETURNING is checked against the SELECT policy before the AFTER INSERT
-- trigger adds the creator's membership row, so creators must be able to read their own trip.
drop policy if exists "creator reads own trip" on public.trips;
create policy "creator reads own trip" on public.trips
for select to authenticated using (created_by = auth.uid());
