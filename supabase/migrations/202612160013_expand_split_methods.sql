-- Add the split strategies defined by PRD v2.0. Kept separate from later
-- migrations because PostgreSQL requires new enum values to commit first.
alter type public.split_method add value if not exists 'exact';
alter type public.split_method add value if not exists 'percentage';
alter type public.split_method add value if not exists 'shares';
