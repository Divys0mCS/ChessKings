begin;

alter table public.challenges
  add column preset text check (preset in ('hyper', 'bullet', 'bullet2', 'blitz', 'blitz32', 'rapid', 'rapid1510')),
  add column variant text not null default 'standard' check (variant in ('standard', 'antichess')),
  add column public_queue boolean not null default false,
  add column white_ms integer,
  add column black_ms integer,
  add column turn_started_at timestamptz;

create index pending_public_matches on public.challenges (preset, variant, created_at)
  where public_queue and opponent_id is null;

create function public.start_lobby_game(time_preset text, game_variant text, find_opponent boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
  match_id uuid;
begin
  if player is null or time_preset is null or game_variant is null or find_opponent is null then
    raise exception 'Invalid game request.';
  end if;
  if find_opponent then
    perform pg_catalog.pg_advisory_xact_lock(73304001);
    delete from public.challenges where public_queue and opponent_id is null
      and created_at < now() - interval '10 minutes';
    select id into match_id from public.challenges
      where public_queue and opponent_id is null and creator_id = player
      and preset = time_preset and variant = game_variant;
    if found then return match_id; end if;
    delete from public.challenges where public_queue and opponent_id is null and creator_id = player;
    select id into match_id from public.challenges
      where public_queue and opponent_id is null and creator_id <> player
      and preset = time_preset and variant = game_variant order by created_at, id limit 1;
    if found then
      update public.challenges set opponent_id = player where id = match_id and opponent_id is null;
      if found then return match_id; end if;
    end if;
  end if;
  insert into public.challenges (creator_id, preset, variant, public_queue)
    values (player, time_preset, game_variant, find_opponent) returning id into match_id;
  return match_id;
end;
$$;

create function public.cancel_waiting_game(match_id uuid)
returns boolean language sql security definer set search_path = '' as $$
  with removed as (
    delete from public.challenges where id = match_id and creator_id = auth.uid() and opponent_id is null
    returning id
  ) select exists (select 1 from removed);
$$;

create or replace function public.accept_challenge(invite_id uuid)
returns boolean language sql security definer set search_path = '' as $$
  with accepted as (
    update public.challenges set opponent_id = auth.uid()
    where id = invite_id and auth.uid() is not null and creator_id <> auth.uid()
      and opponent_id is null and not public_queue
    returning id
  ) select exists (select 1 from accepted);
$$;

create function public.advance_chess_clock()
returns trigger language plpgsql set search_path = '' as $$
declare
  instant timestamptz := clock_timestamp();
  elapsed bigint;
  increment_ms integer := case new.preset when 'blitz32' then 2000 when 'rapid1510' then 10000 else 0 end;
begin
  if new.preset is null then return new; end if;
  if old.opponent_id is null and new.opponent_id is not null then
    new.white_ms := 1000 * case new.preset
      when 'hyper' then 30 when 'bullet' then 60 when 'bullet2' then 120
      when 'blitz' then 300 when 'blitz32' then 180 when 'rapid' then 600 when 'rapid1510' then 900 end;
    new.black_ms := new.white_ms;
    new.turn_started_at := instant;
  elsif new.version <> old.version then
    elapsed := greatest(0, floor(extract(epoch from instant - old.turn_started_at) * 1000));
    if elapsed >= (case when old.version % 2 = 0 then old.white_ms else old.black_ms end) then
      raise exception 'Time expired.' using errcode = 'CK001';
    end if;
    if old.version % 2 = 0 then
      new.white_ms := old.white_ms - elapsed + increment_ms;
    else
      new.black_ms := old.black_ms - elapsed + increment_ms;
    end if;
    new.turn_started_at := instant;
  end if;
  return new;
end;
$$;

create trigger advance_chess_clock before update on public.challenges
  for each row execute function public.advance_chess_clock();

create function public.limit_saved_chess_games()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(73304002, pg_catalog.hashtext(new.owner_id::text));
  if exists (select 1 from public.saved_games where owner_id = new.owner_id and pgn = new.pgn) then
    return new;
  end if;
  if (select count(*) from public.saved_games where owner_id = new.owner_id) >= 10 then
    raise exception 'Saved game limit reached. Delete a saved game first.' using errcode = 'CK002';
  end if;
  return new;
end;
$$;

create trigger limit_saved_chess_games before insert on public.saved_games
  for each row execute function public.limit_saved_chess_games();
grant delete on public.saved_games to authenticated;
create policy "Delete own games" on public.saved_games
  for delete to authenticated using (owner_id = (select auth.uid()));

revoke all on function public.start_lobby_game(text,text,boolean), public.cancel_waiting_game(uuid) from public, anon;
grant execute on function public.start_lobby_game(text,text,boolean), public.cancel_waiting_game(uuid) to authenticated;
commit;
