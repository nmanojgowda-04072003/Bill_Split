-- Enforce split-method-specific invariants inside PostgreSQL as well as the API.
create or replace function public.create_expense_with_splits(
  p_trip_id uuid,
  p_title text,
  p_amount_minor bigint,
  p_expense_date timestamptz,
  p_paid_by uuid,
  p_created_by uuid,
  p_category text,
  p_description text,
  p_split_method public.split_method,
  p_splits jsonb,
  p_idempotency_key uuid default null,
  p_receipt_path text default null
)
returns public.expenses
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expense public.expenses;
  v_split_total numeric;
  v_split_count integer;
begin
  if auth.uid() is null or auth.uid() <> p_created_by then
    raise exception 'UNAUTHORIZED' using errcode = '42501';
  end if;
  if p_amount_minor <= 0 or p_amount_minor > 9000000000000000 then
    raise exception 'INVALID_AMOUNT' using errcode = '22023';
  end if;
  if length(trim(p_title)) not between 1 and 120 then
    raise exception 'INVALID_TITLE' using errcode = '22023';
  end if;
  if jsonb_typeof(p_splits) <> 'array' or jsonb_array_length(p_splits) = 0 then
    raise exception 'INVALID_SPLITS' using errcode = '22023';
  end if;
  if not public.is_active_trip_member(p_trip_id, auth.uid()) then
    raise exception 'NOT_TRIP_MEMBER' using errcode = '42501';
  end if;
  if not public.is_active_trip_member(p_trip_id, p_paid_by) then
    raise exception 'PAYER_NOT_TRIP_MEMBER' using errcode = '22023';
  end if;
  perform 1 from public.trips t where t.id = p_trip_id for update;
  if not found then raise exception 'TRIP_NOT_FOUND' using errcode = 'P0002'; end if;
  if exists (select 1 from public.trips t where t.id = p_trip_id and t.ledger_locked) then
    raise exception 'LEDGER_LOCKED' using errcode = '55000';
  end if;

  select count(*), coalesce(sum((s.value->>'share_minor')::numeric), 0)
  into v_split_count, v_split_total
  from jsonb_array_elements(p_splits) s(value);

  if v_split_count <> (select count(distinct s.value->>'user_id') from jsonb_array_elements(p_splits) s(value)) then
    raise exception 'DUPLICATE_SPLIT_MEMBER' using errcode = '22023';
  end if;
  if v_split_total <> p_amount_minor then
    raise exception 'SPLITS_DO_NOT_RECONCILE' using errcode = '22023';
  end if;
  if p_split_method = 'percentage' then
    if exists(select 1 from jsonb_array_elements(p_splits) s(value)
      where coalesce(s.value->>'percentage_basis_points','') !~ '^[0-9]+
  if exists (
    select 1 from jsonb_array_elements(p_splits) s(value)
    where (s.value->>'share_minor') is null
      or (s.value->>'share_minor') !~ '^[0-9]+$'
      or (s.value->>'share_minor')::numeric < 0
      or not public.is_active_trip_member(p_trip_id, (s.value->>'user_id')::uuid)
  ) then
    raise exception 'INVALID_SPLIT_MEMBER_OR_AMOUNT' using errcode = '22023';
  end if;

  if p_receipt_path is not null and (
    p_receipt_path not like p_trip_id::text || '/' || auth.uid()::text || '/%'
    or not exists(select 1 from storage.objects o where o.bucket_id='trip-receipts' and o.name=p_receipt_path)
  ) then
    raise exception 'INVALID_RECEIPT_PATH' using errcode = '42501';
  end if;

  insert into public.expenses (
    trip_id, paid_by, created_by, title, description, category,
    amount_minor, expense_date, split_method, status, source, idempotency_key, receipt_path
  ) values (
    p_trip_id, p_paid_by, p_created_by, trim(p_title), p_description,
    coalesce(nullif(trim(p_category), ''), 'other'), p_amount_minor,
    p_expense_date, p_split_method, 'confirmed', 'manual', p_idempotency_key, p_receipt_path
  ) returning * into v_expense;

  insert into public.expense_splits(expense_id, user_id, share_minor, percentage_basis_points, share_units)
  select v_expense.id, (s.value->>'user_id')::uuid, (s.value->>'share_minor')::bigint,
    nullif(s.value->>'percentage_basis_points','')::integer,
    nullif(s.value->>'share_units','')::bigint
  from jsonb_array_elements(p_splits) s(value);

  update public.expenses set confirmed_at = now() where id = v_expense.id returning * into v_expense;
  insert into public.activity_events(trip_id, actor_id, event_type, entity_type, entity_id, metadata)
  values (p_trip_id, auth.uid(), 'expense.created', 'expense', v_expense.id,
          jsonb_build_object('amount_minor', p_amount_minor, 'currency', (select currency from public.trips where id=p_trip_id)));
  return v_expense;
exception
  when unique_violation then
    raise exception 'DUPLICATE_EXPENSE_REQUEST' using errcode = '23505';
end;
$$;
        or (s.value->>'percentage_basis_points')::numeric > 10000)
      or (select coalesce(sum((s.value->>'percentage_basis_points')::numeric),0)
          from jsonb_array_elements(p_splits) s(value)) <> 10000 then
      raise exception 'PERCENTAGES_MUST_TOTAL_100_PERCENT' using errcode='22023';
    end if;
  elsif p_split_method = 'shares' then
    if exists(select 1 from jsonb_array_elements(p_splits) s(value)
      where coalesce(s.value->>'share_units','') !~ '^[1-9][0-9]*
  if exists (
    select 1 from jsonb_array_elements(p_splits) s(value)
    where (s.value->>'share_minor') is null
      or (s.value->>'share_minor') !~ '^[0-9]+$'
      or (s.value->>'share_minor')::numeric < 0
      or not public.is_active_trip_member(p_trip_id, (s.value->>'user_id')::uuid)
  ) then
    raise exception 'INVALID_SPLIT_MEMBER_OR_AMOUNT' using errcode = '22023';
  end if;

  if p_receipt_path is not null and (
    p_receipt_path not like p_trip_id::text || '/' || auth.uid()::text || '/%'
    or not exists(select 1 from storage.objects o where o.bucket_id='trip-receipts' and o.name=p_receipt_path)
  ) then
    raise exception 'INVALID_RECEIPT_PATH' using errcode = '42501';
  end if;

  insert into public.expenses (
    trip_id, paid_by, created_by, title, description, category,
    amount_minor, expense_date, split_method, status, source, idempotency_key, receipt_path
  ) values (
    p_trip_id, p_paid_by, p_created_by, trim(p_title), p_description,
    coalesce(nullif(trim(p_category), ''), 'other'), p_amount_minor,
    p_expense_date, p_split_method, 'confirmed', 'manual', p_idempotency_key, p_receipt_path
  ) returning * into v_expense;

  insert into public.expense_splits(expense_id, user_id, share_minor, percentage_basis_points, share_units)
  select v_expense.id, (s.value->>'user_id')::uuid, (s.value->>'share_minor')::bigint,
    nullif(s.value->>'percentage_basis_points','')::integer,
    nullif(s.value->>'share_units','')::bigint
  from jsonb_array_elements(p_splits) s(value);

  update public.expenses set confirmed_at = now() where id = v_expense.id returning * into v_expense;
  insert into public.activity_events(trip_id, actor_id, event_type, entity_type, entity_id, metadata)
  values (p_trip_id, auth.uid(), 'expense.created', 'expense', v_expense.id,
          jsonb_build_object('amount_minor', p_amount_minor, 'currency', (select currency from public.trips where id=p_trip_id)));
  return v_expense;
exception
  when unique_violation then
    raise exception 'DUPLICATE_EXPENSE_REQUEST' using errcode = '23505';
end;
$$;
        or (s.value->>'share_units')::numeric > 9000000000000000) then
      raise exception 'SHARE_UNITS_MUST_BE_POSITIVE_INTEGERS' using errcode='22023';
    end if;
  elsif p_split_method = 'equal' then
    if (select max((s.value->>'share_minor')::numeric)-min((s.value->>'share_minor')::numeric)
        from jsonb_array_elements(p_splits) s(value)) > 1 then
      raise exception 'EQUAL_SPLIT_MUST_BE_EVENLY_ALLOCATED' using errcode='22023';
    end if;
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_splits) s(value)
    where (s.value->>'share_minor') is null
      or (s.value->>'share_minor') !~ '^[0-9]+$'
      or (s.value->>'share_minor')::numeric < 0
      or not public.is_active_trip_member(p_trip_id, (s.value->>'user_id')::uuid)
  ) then
    raise exception 'INVALID_SPLIT_MEMBER_OR_AMOUNT' using errcode = '22023';
  end if;

  if p_receipt_path is not null and (
    p_receipt_path not like p_trip_id::text || '/' || auth.uid()::text || '/%'
    or not exists(select 1 from storage.objects o where o.bucket_id='trip-receipts' and o.name=p_receipt_path)
  ) then
    raise exception 'INVALID_RECEIPT_PATH' using errcode = '42501';
  end if;

  insert into public.expenses (
    trip_id, paid_by, created_by, title, description, category,
    amount_minor, expense_date, split_method, status, source, idempotency_key, receipt_path
  ) values (
    p_trip_id, p_paid_by, p_created_by, trim(p_title), p_description,
    coalesce(nullif(trim(p_category), ''), 'other'), p_amount_minor,
    p_expense_date, p_split_method, 'confirmed', 'manual', p_idempotency_key, p_receipt_path
  ) returning * into v_expense;

  insert into public.expense_splits(expense_id, user_id, share_minor, percentage_basis_points, share_units)
  select v_expense.id, (s.value->>'user_id')::uuid, (s.value->>'share_minor')::bigint,
    nullif(s.value->>'percentage_basis_points','')::integer,
    nullif(s.value->>'share_units','')::bigint
  from jsonb_array_elements(p_splits) s(value);

  update public.expenses set confirmed_at = now() where id = v_expense.id returning * into v_expense;
  insert into public.activity_events(trip_id, actor_id, event_type, entity_type, entity_id, metadata)
  values (p_trip_id, auth.uid(), 'expense.created', 'expense', v_expense.id,
          jsonb_build_object('amount_minor', p_amount_minor, 'currency', (select currency from public.trips where id=p_trip_id)));
  return v_expense;
exception
  when unique_violation then
    raise exception 'DUPLICATE_EXPENSE_REQUEST' using errcode = '23505';
end;
$$;

create or replace function public.edit_trip_expense(
  p_expense_id uuid,
  p_title text,
  p_amount_minor bigint,
  p_expense_date timestamptz,
  p_paid_by uuid,
  p_category text,
  p_description text,
  p_split_method public.split_method,
  p_splits jsonb
)
returns public.expenses
language plpgsql
security definer
set search_path=public
as $$
declare v_expense public.expenses; v_role public.trip_role; v_total numeric; v_count integer;
begin
  select * into v_expense from public.expenses where id=p_expense_id for update;
  if not found then raise exception 'EXPENSE_NOT_FOUND' using errcode='P0002'; end if;
  if not public.is_active_trip_member(v_expense.trip_id,auth.uid()) then raise exception 'NOT_TRIP_MEMBER' using errcode='42501'; end if;
  select role into v_role from public.trip_members where trip_id=v_expense.trip_id and user_id=auth.uid() and status='active';
  if v_expense.created_by<>auth.uid() and v_role not in ('creator','admin') then
    raise exception 'EXPENSE_EDIT_PERMISSION_DENIED' using errcode='42501';
  end if;
  if v_expense.status<>'confirmed' then raise exception 'EXPENSE_NOT_EDITABLE' using errcode='55000'; end if;
  perform 1 from public.trips where id=v_expense.trip_id for update;
  if exists(select 1 from public.trips where id=v_expense.trip_id and ledger_locked) then
    raise exception 'LEDGER_LOCKED' using errcode='55000';
  end if;
  if p_amount_minor<=0 or p_amount_minor>9000000000000000 or length(trim(p_title)) not between 1 and 120 then
    raise exception 'INVALID_EXPENSE_FIELDS' using errcode='22023';
  end if;
  if not public.is_active_trip_member(v_expense.trip_id,p_paid_by) then raise exception 'PAYER_NOT_TRIP_MEMBER' using errcode='22023'; end if;
  if jsonb_typeof(p_splits)<>'array' or jsonb_array_length(p_splits)=0 then raise exception 'INVALID_SPLITS' using errcode='22023'; end if;
  select count(*),coalesce(sum((s.value->>'share_minor')::numeric),0)
  into v_count,v_total from jsonb_array_elements(p_splits) s(value);
  if v_total<>p_amount_minor then raise exception 'SPLITS_DO_NOT_RECONCILE' using errcode='22023'; end if;
  if p_split_method = 'percentage' then
    if exists(select 1 from jsonb_array_elements(p_splits) s(value)
      where coalesce(s.value->>'percentage_basis_points','') !~ '^[0-9]+
  if v_count<>(select count(distinct s.value->>'user_id') from jsonb_array_elements(p_splits) s(value)) then
    raise exception 'DUPLICATE_SPLIT_MEMBER' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(p_splits) s(value)
    where (s.value->>'share_minor') !~ '^[0-9]+$'
      or not public.is_active_trip_member(v_expense.trip_id,(s.value->>'user_id')::uuid)) then
    raise exception 'INVALID_SPLIT_MEMBER_OR_AMOUNT' using errcode='22023';
  end if;

  insert into public.expense_revisions(expense_id,changed_by,previous_record,previous_splits)
  values(
    v_expense.id,auth.uid(),to_jsonb(v_expense),
    coalesce((select jsonb_agg(jsonb_build_object('user_id',s.user_id,'share_minor',s.share_minor,
      'percentage_basis_points',s.percentage_basis_points,'share_units',s.share_units))
      from public.expense_splits s where s.expense_id=v_expense.id),'[]'::jsonb)
  );
  update public.expenses set title=trim(p_title),amount_minor=p_amount_minor,expense_date=p_expense_date,
    paid_by=p_paid_by,category=coalesce(nullif(trim(p_category),''),'other'),
    description=p_description,split_method=p_split_method,updated_at=now()
  where id=v_expense.id returning * into v_expense;
  delete from public.expense_splits where expense_id=v_expense.id;
  insert into public.expense_splits(expense_id,user_id,share_minor,percentage_basis_points,share_units)
  select v_expense.id,(s.value->>'user_id')::uuid,(s.value->>'share_minor')::bigint,
    nullif(s.value->>'percentage_basis_points','')::integer,
    nullif(s.value->>'share_units','')::bigint
  from jsonb_array_elements(p_splits) s(value);
  insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(v_expense.trip_id,auth.uid(),'expense.edited','expense',v_expense.id,jsonb_build_object('amount_minor',p_amount_minor));
  return v_expense;
end;
$$;
        or (s.value->>'percentage_basis_points')::numeric > 10000)
      or (select coalesce(sum((s.value->>'percentage_basis_points')::numeric),0)
          from jsonb_array_elements(p_splits) s(value)) <> 10000 then
      raise exception 'PERCENTAGES_MUST_TOTAL_100_PERCENT' using errcode='22023';
    end if;
  elsif p_split_method = 'shares' then
    if exists(select 1 from jsonb_array_elements(p_splits) s(value)
      where coalesce(s.value->>'share_units','') !~ '^[1-9][0-9]*
  if v_count<>(select count(distinct s.value->>'user_id') from jsonb_array_elements(p_splits) s(value)) then
    raise exception 'DUPLICATE_SPLIT_MEMBER' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(p_splits) s(value)
    where (s.value->>'share_minor') !~ '^[0-9]+$'
      or not public.is_active_trip_member(v_expense.trip_id,(s.value->>'user_id')::uuid)) then
    raise exception 'INVALID_SPLIT_MEMBER_OR_AMOUNT' using errcode='22023';
  end if;

  insert into public.expense_revisions(expense_id,changed_by,previous_record,previous_splits)
  values(
    v_expense.id,auth.uid(),to_jsonb(v_expense),
    coalesce((select jsonb_agg(jsonb_build_object('user_id',s.user_id,'share_minor',s.share_minor,
      'percentage_basis_points',s.percentage_basis_points,'share_units',s.share_units))
      from public.expense_splits s where s.expense_id=v_expense.id),'[]'::jsonb)
  );
  update public.expenses set title=trim(p_title),amount_minor=p_amount_minor,expense_date=p_expense_date,
    paid_by=p_paid_by,category=coalesce(nullif(trim(p_category),''),'other'),
    description=p_description,split_method=p_split_method,updated_at=now()
  where id=v_expense.id returning * into v_expense;
  delete from public.expense_splits where expense_id=v_expense.id;
  insert into public.expense_splits(expense_id,user_id,share_minor,percentage_basis_points,share_units)
  select v_expense.id,(s.value->>'user_id')::uuid,(s.value->>'share_minor')::bigint,
    nullif(s.value->>'percentage_basis_points','')::integer,
    nullif(s.value->>'share_units','')::bigint
  from jsonb_array_elements(p_splits) s(value);
  insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(v_expense.trip_id,auth.uid(),'expense.edited','expense',v_expense.id,jsonb_build_object('amount_minor',p_amount_minor));
  return v_expense;
end;
$$;
        or (s.value->>'share_units')::numeric > 9000000000000000) then
      raise exception 'SHARE_UNITS_MUST_BE_POSITIVE_INTEGERS' using errcode='22023';
    end if;
  elsif p_split_method = 'equal' then
    if (select max((s.value->>'share_minor')::numeric)-min((s.value->>'share_minor')::numeric)
        from jsonb_array_elements(p_splits) s(value)) > 1 then
      raise exception 'EQUAL_SPLIT_MUST_BE_EVENLY_ALLOCATED' using errcode='22023';
    end if;
  end if;

  if v_count<>(select count(distinct s.value->>'user_id') from jsonb_array_elements(p_splits) s(value)) then
    raise exception 'DUPLICATE_SPLIT_MEMBER' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(p_splits) s(value)
    where (s.value->>'share_minor') !~ '^[0-9]+$'
      or not public.is_active_trip_member(v_expense.trip_id,(s.value->>'user_id')::uuid)) then
    raise exception 'INVALID_SPLIT_MEMBER_OR_AMOUNT' using errcode='22023';
  end if;

  insert into public.expense_revisions(expense_id,changed_by,previous_record,previous_splits)
  values(
    v_expense.id,auth.uid(),to_jsonb(v_expense),
    coalesce((select jsonb_agg(jsonb_build_object('user_id',s.user_id,'share_minor',s.share_minor,
      'percentage_basis_points',s.percentage_basis_points,'share_units',s.share_units))
      from public.expense_splits s where s.expense_id=v_expense.id),'[]'::jsonb)
  );
  update public.expenses set title=trim(p_title),amount_minor=p_amount_minor,expense_date=p_expense_date,
    paid_by=p_paid_by,category=coalesce(nullif(trim(p_category),''),'other'),
    description=p_description,split_method=p_split_method,updated_at=now()
  where id=v_expense.id returning * into v_expense;
  delete from public.expense_splits where expense_id=v_expense.id;
  insert into public.expense_splits(expense_id,user_id,share_minor,percentage_basis_points,share_units)
  select v_expense.id,(s.value->>'user_id')::uuid,(s.value->>'share_minor')::bigint,
    nullif(s.value->>'percentage_basis_points','')::integer,
    nullif(s.value->>'share_units','')::bigint
  from jsonb_array_elements(p_splits) s(value);
  insert into public.activity_events(trip_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(v_expense.trip_id,auth.uid(),'expense.edited','expense',v_expense.id,jsonb_build_object('amount_minor',p_amount_minor));
  return v_expense;
end;
$$;
