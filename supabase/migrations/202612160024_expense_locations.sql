-- Where a receipt was added from. Visible to active trip members; writable only by whoever created the expense.
create table if not exists public.expense_locations(
  expense_id uuid primary key references public.expenses(id) on delete cascade,
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references public.profiles(id),
  latitude double precision not null check(latitude between -90 and 90),
  longitude double precision not null check(longitude between -180 and 180),
  accuracy_m integer check(accuracy_m >= 0),
  captured_at timestamptz not null default now()
);
alter table public.expense_locations enable row level security;
drop policy if exists "members read expense locations" on public.expense_locations;
create policy "members read expense locations" on public.expense_locations
  for select to authenticated using (public.is_active_trip_member(trip_id));
drop policy if exists "creator adds expense location" on public.expense_locations;
create policy "creator adds expense location" on public.expense_locations
  for insert to authenticated with check (
    user_id = auth.uid() and public.is_active_trip_member(trip_id)
    and exists(select 1 from public.expenses e where e.id=expense_id and e.trip_id=expense_locations.trip_id and e.created_by=auth.uid())
  );
grant select, insert on public.expense_locations to authenticated;
