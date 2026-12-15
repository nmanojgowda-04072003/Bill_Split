-- Persist the participant inputs used to derive each split. share_minor is
-- always the authoritative ledger value in integer paise.
alter table public.expense_splits
  add column if not exists percentage_basis_points integer,
  add column if not exists share_units bigint;

alter table public.expense_splits
  add constraint expense_splits_percentage_range
    check (percentage_basis_points is null or percentage_basis_points between 0 and 10000),
  add constraint expense_splits_share_units_positive
    check (share_units is null or share_units > 0);

create index if not exists expense_revisions_expense_created_idx
  on public.expense_revisions(expense_id, created_at desc);
