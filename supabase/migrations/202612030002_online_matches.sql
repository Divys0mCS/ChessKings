begin;
alter table public.challenges
  add column pgn text not null default '',
  add column version integer not null default 0;
grant select on public.challenges to service_role;
grant update (pgn, version) on public.challenges to service_role;
alter publication supabase_realtime add table public.challenges;
commit;
