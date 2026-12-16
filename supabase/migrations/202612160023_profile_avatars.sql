-- Profile photos. Public-read bucket (avatars are shown to trip peers); only the owner can write,
-- and only under their own <user_id>/ folder.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('avatars','avatars',true,2097152,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=true,file_size_limit=2097152,allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists "avatars owner insert" on storage.objects;
drop policy if exists "avatars owner update" on storage.objects;
drop policy if exists "avatars owner delete" on storage.objects;
create policy "avatars owner insert" on storage.objects for insert to authenticated
  with check(bucket_id='avatars' and (storage.foldername(name))[1]=auth.uid()::text);
create policy "avatars owner update" on storage.objects for update to authenticated
  using(bucket_id='avatars' and (storage.foldername(name))[1]=auth.uid()::text);
create policy "avatars owner delete" on storage.objects for delete to authenticated
  using(bucket_id='avatars' and (storage.foldername(name))[1]=auth.uid()::text);

-- Light server-side validation of profile fields.
alter table public.profiles drop constraint if exists profiles_phone_format;
alter table public.profiles add constraint profiles_phone_format
  check(phone is null or phone='' or phone ~ '^\+?[0-9 ()-]{7,20}$') not valid;
alter table public.profiles drop constraint if exists profiles_name_length;
alter table public.profiles add constraint profiles_name_length check(char_length(full_name)<=80) not valid;
