insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values(
  'trip-receipts','trip-receipts',false,10485760,
  array['image/jpeg','image/png','image/webp','application/pdf']
)
on conflict(id) do update set public=false,file_size_limit=10485760,
  allowed_mime_types=excluded.allowed_mime_types;

create policy "active trip members can view receipts"
on storage.objects for select to authenticated
using (
  bucket_id='trip-receipts'
  and public.is_active_trip_member((storage.foldername(name))[1]::uuid)
);

create policy "members can upload their own trip receipts"
on storage.objects for insert to authenticated
with check (
  bucket_id='trip-receipts'
  and (storage.foldername(name))[2]=auth.uid()::text
  and public.is_active_trip_member((storage.foldername(name))[1]::uuid)
);

create policy "uploaders and trip admins can delete receipts"
on storage.objects for delete to authenticated
using (
  bucket_id='trip-receipts'
  and (
    (storage.foldername(name))[2]=auth.uid()::text
    or exists(
      select 1 from public.trip_members m
      where m.trip_id=(storage.foldername(name))[1]::uuid
        and m.user_id=auth.uid() and m.status='active'
        and m.role in ('creator','admin')
    )
  )
);
