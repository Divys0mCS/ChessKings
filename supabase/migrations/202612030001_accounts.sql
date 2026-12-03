create table public.saved_games (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  pgn text not null check (length(pgn) between 1 and 65536),
  created_at timestamptz not null default now()
);

create unique index saved_games_owner_pgn on public.saved_games (owner_id, md5(pgn));

create table public.challenges (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  opponent_id uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (opponent_id is null or opponent_id <> creator_id)
);

alter table public.saved_games enable row level security;
alter table public.challenges enable row level security;

revoke all on public.saved_games, public.challenges from public, anon, authenticated;
grant select on public.saved_games, public.challenges to authenticated;
grant insert (pgn) on public.saved_games to authenticated;
grant insert (id) on public.challenges to authenticated;

create policy "Read own games" on public.saved_games
  for select to authenticated using (owner_id = (select auth.uid()));
create policy "Save own games" on public.saved_games
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "Read participating challenges" on public.challenges
  for select to authenticated
  using ((select auth.uid()) in (creator_id, opponent_id));
create policy "Create own challenges" on public.challenges
  for insert to authenticated
  with check (creator_id = (select auth.uid()) and opponent_id is null);

create function public.accept_challenge(invite_id uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with accepted as (
    update public.challenges
    set opponent_id = auth.uid()
    where id = invite_id
      and auth.uid() is not null
      and creator_id <> auth.uid()
      and opponent_id is null
    returning id
  )
  select exists (select 1 from accepted);
$$;

revoke all on function public.accept_challenge(uuid) from public, anon;
grant execute on function public.accept_challenge(uuid) to authenticated;
