-- net > 0 means "should receive". Paying someone back raises the payer's net and lowers the receiver's;
-- the earlier version did the opposite, so confirmed repayments doubled the debt instead of clearing it.
create or replace function public.get_trip_net_balances(p_trip_id uuid)
returns table(user_id uuid, net_minor numeric)
language sql
stable
security definer
set search_path = public
as $$
  with member_ids as (
    select m.user_id from public.trip_members m
    where m.trip_id = p_trip_id and m.status = 'active'
  ),
  paid as (
    select e.paid_by as user_id, sum(e.amount_minor)::numeric as amount
    from public.expenses e
    where e.trip_id = p_trip_id and e.status = 'confirmed'
    group by e.paid_by
  ),
  owed as (
    select s.user_id, sum(s.share_minor)::numeric as amount
    from public.expense_splits s
    join public.expenses e on e.id = s.expense_id
    where e.trip_id = p_trip_id and e.status = 'confirmed'
    group by s.user_id
  ),
  paid_settlements as (
    select payer_id as user_id, sum(amount_minor)::numeric as amount
    from public.settlements
    where trip_id = p_trip_id and status = 'confirmed'
    group by payer_id
  ),
  received_settlements as (
    select recipient_id as user_id, sum(amount_minor)::numeric as amount
    from public.settlements
    where trip_id = p_trip_id and status = 'confirmed'
    group by recipient_id
  )
  select m.user_id,
    coalesce(p.amount,0) - coalesce(o.amount,0)
    + coalesce(ps.amount,0) - coalesce(rs.amount,0) as net_minor
  from member_ids m
  left join paid p on p.user_id = m.user_id
  left join owed o on o.user_id = m.user_id
  left join paid_settlements ps on ps.user_id = m.user_id
  left join received_settlements rs on rs.user_id = m.user_id
  where public.is_active_trip_member(p_trip_id, auth.uid())
  order by m.user_id;
$$;
