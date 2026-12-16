-- Restore missing profiles, and let a signed-in user recreate their own (trips.created_by depends on it).
insert into public.profiles(id, full_name, email, avatar_url)
select u.id,
       left(coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', ''), 80),
       coalesce(u.email, ''),
       coalesce(u.raw_user_meta_data->>'avatar_url', u.raw_user_meta_data->>'picture')
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id);

create or replace function public.ensure_my_profile()
returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED' using errcode='42501'; end if;
  insert into public.profiles(id, full_name, email, avatar_url)
  select u.id,
         left(coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', ''), 80),
         coalesce(u.email, ''),
         coalesce(u.raw_user_meta_data->>'avatar_url', u.raw_user_meta_data->>'picture')
  from auth.users u where u.id = auth.uid()
  on conflict (id) do nothing;
end;
$$;
revoke all on function public.ensure_my_profile() from public;
grant execute on function public.ensure_my_profile() to authenticated;
