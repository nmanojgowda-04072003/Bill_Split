-- Users who signed up before the on_auth_user_created trigger existed have no profile,
-- which breaks the trips.created_by foreign key. Backfill them.
insert into public.profiles(id, full_name, email)
select u.id, coalesce(u.raw_user_meta_data->>'full_name',''), coalesce(u.email,'')
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id);
