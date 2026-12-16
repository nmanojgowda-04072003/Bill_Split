-- 1) Optional payment screenshot on a repayment (shown under Receipts > Payments).
alter table public.settlements add column if not exists proof_path text;

create or replace function public.attach_settlement_proof(p_settlement_id uuid,p_proof_path text)
returns public.settlements
language plpgsql
security definer
set search_path=public
as $$
declare v_row public.settlements;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED' using errcode='42501'; end if;
  select * into v_row from public.settlements where id=p_settlement_id for update;
  if not found or v_row.payer_id<>auth.uid() then
    raise exception 'NOT_SETTLEMENT_PAYER' using errcode='42501';
  end if;
  if v_row.status<>'pending' then
    raise exception 'SETTLEMENT_NOT_PENDING' using errcode='22023';
  end if;
  if p_proof_path is null
     or p_proof_path not like v_row.trip_id::text||'/'||auth.uid()::text||'/%'
     or not exists(select 1 from storage.objects o where o.bucket_id='trip-receipts' and o.name=p_proof_path) then
    raise exception 'INVALID_PROOF_PATH' using errcode='42501';
  end if;
  update public.settlements set proof_path=p_proof_path where id=p_settlement_id returning * into v_row;
  return v_row;
end;
$$;

revoke all on function public.attach_settlement_proof(uuid,text) from public;

grant execute on function public.attach_settlement_proof(uuid,text) to authenticated;

-- 2) Private bucket for trip cover photos. Path: <trip_id>/cover-<uuid>.<ext>
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('trip-covers','trip-covers',false,5242880,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=false,file_size_limit=5242880,
  allowed_mime_types=excluded.allowed_mime_types;

create policy "active trip members can view trip covers"
on storage.objects for select to authenticated
using (
  bucket_id='trip-covers'
  and public.is_active_trip_member((storage.foldername(name))[1]::uuid)
);

create policy "trip creator can upload trip covers"
on storage.objects for insert to authenticated
with check (
  bucket_id='trip-covers'
  and exists(
    select 1 from public.trip_members m
    where m.trip_id=(storage.foldername(name))[1]::uuid
      and m.user_id=auth.uid() and m.status='active' and m.role='creator'
  )
);

create policy "trip creator can delete trip covers"
on storage.objects for delete to authenticated
using (
  bucket_id='trip-covers'
  and exists(
    select 1 from public.trip_members m
    where m.trip_id=(storage.foldername(name))[1]::uuid
      and m.user_id=auth.uid() and m.status='active' and m.role='creator'
  )
);
