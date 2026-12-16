-- Tell open apps when something changes, over Supabase Realtime (WebSocket).
-- Row level security still decides who is told about which row.
do $$
declare t text;
begin
  foreach t in array array['notifications','settlements','trip_members','expenses','trips'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
