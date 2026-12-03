begin;
alter table public.challenges
  add column offer text check (offer in ('draw','takeback')),
  add column offer_by uuid,
  add column revision integer not null default 0;
alter table public.challenges drop constraint challenges_finish_reason_check;
alter table public.challenges add check (finish_reason in ('board','timeout','resign','draw'));
grant update (offer, offer_by, revision) on public.challenges to service_role;

create table public.rating_pools (
  player_id uuid not null references auth.users on delete cascade,
  pool text not null check(pool in ('standard','hyper','antichess','puzzle')),
  rating double precision not null default 1000,
  rd double precision not null default 350,
  volatility double precision not null default 0.06,
  puzzle_index integer not null default 0,
  primary key(player_id,pool)
);
create table public.rating_history (
  id bigint generated always as identity primary key,
  player_id uuid not null references auth.users on delete cascade,
  pool text not null,
  rating integer not null,
  played_at timestamptz not null default clock_timestamp()
);
create index rating_history_by_player on public.rating_history(player_id,pool,id desc);
alter table public.rating_pools enable row level security;
alter table public.rating_history enable row level security;
revoke all on public.rating_pools, public.rating_history from public, anon, authenticated;
grant select on public.rating_pools, public.rating_history to authenticated;
create policy "Own rating pools" on public.rating_pools for select to authenticated using(player_id = (select auth.uid()));
create policy "Own rating history" on public.rating_history for select to authenticated using(player_id = (select auth.uid()));
insert into public.rating_pools(player_id,pool,rating) select id,'standard',rating from public.chess_profiles where games > 0;
insert into public.rating_history(player_id,pool,rating) select player_id,pool,round(rating) from public.rating_pools;

-- One completed game is one rating period. Both players use the pre-game snapshots.
create function public.glicko_step(r double precision, rd double precision, sigma double precision,
  opponent double precision, opponent_rd double precision, score double precision)
returns double precision[] language plpgsql immutable set search_path = '' as $$
declare
  scale constant double precision := 173.7178;
  phi double precision := rd / scale;
  g double precision := 1 / sqrt(1 + 3 * power(opponent_rd / scale, 2) / power(pi(),2));
  e double precision := greatest(1e-12, least(1-1e-12, 1 / (1 + exp(g * greatest(-40,least(40,(opponent-r)/scale))))));
  v double precision := 1 / (g*g*e*(1-e));
  delta double precision := v*g*(score-e);
  a double precision := ln(sigma*sigma);
  lo double precision := a-30;
  hi double precision := greatest(a+10, ln(greatest(1,delta*delta)));
  x double precision;
  y double precision;
  f double precision;
  next_rd double precision;
begin
  for i in 1..60 loop
    x := (lo+hi)/2;
    y := exp(x);
    f := y*(delta*delta-phi*phi-v-y)/(2*power(phi*phi+v+y,2)) - (x-a)/0.25;
    if f > 0 then lo := x; else hi := x; end if;
  end loop;
  sigma := exp((lo+hi)/4);
  next_rd := 1/sqrt(1/(phi*phi+sigma*sigma)+1/v);
  return array[r+scale*next_rd*next_rd*g*(score-e), scale*next_rd, sigma];
end;
$$;

create or replace function public.settle_chess_rating() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  bucket text := case when new.variant='antichess' then 'antichess' when new.preset='hyper' then 'hyper' else 'standard' end;
  w public.rating_pools%rowtype;
  b public.rating_pools%rowtype;
  nw double precision[];
  nb double precision[];
  score double precision;
begin
  if old.result is not null or new.result is null then return new; end if;
  if new.finish_reason = 'timeout' then
    if old.turn_started_at is null or clock_timestamp() < old.turn_started_at +
      (case when old.version % 2 = 0 then old.white_ms else old.black_ms end) * interval '1 millisecond' then
      raise exception 'The clock is still running.' using errcode = 'CK003';
    end if;
    new.result := case when old.version % 2 = 0 then 'black' else 'white' end;
  elsif new.finish_reason in ('resign','draw') and old.turn_started_at is not null and
      clock_timestamp() >= old.turn_started_at +
      (case when old.version % 2 = 0 then old.white_ms else old.black_ms end) * interval '1 millisecond' then
    raise exception 'Time expired.' using errcode = 'CK001';
  end if;
  if not new.rated or new.opponent_id is null then return new; end if;
  -- Serialize profile updates in UUID order, including first-time pool creation.
  perform id from public.chess_profiles where id in(new.creator_id,new.opponent_id) order by id for update;
  insert into public.rating_pools(player_id,pool) values(new.creator_id,bucket),(new.opponent_id,bucket)
    on conflict do nothing;
  select * into strict w from public.rating_pools where player_id=new.creator_id and pool=bucket;
  select * into strict b from public.rating_pools where player_id=new.opponent_id and pool=bucket;
  score := case new.result when 'white' then 1 when 'black' then 0 else 0.5 end;
  nw := public.glicko_step(w.rating,w.rd,w.volatility,b.rating,b.rd,score);
  nb := public.glicko_step(b.rating,b.rd,b.volatility,w.rating,w.rd,1-score);
  new.white_delta := round(nw[1])-round(w.rating);
  new.black_delta := round(nb[1])-round(b.rating);
  insert into public.rating_history(player_id,pool,rating)
    select player_id,bucket,round(rating) from public.rating_pools as p
    where p.pool=bucket and p.player_id in(w.player_id,b.player_id)
      and not exists(select 1 from public.rating_history h where h.player_id=p.player_id and h.pool=bucket);
  update public.rating_pools set rating=nw[1],rd=nw[2],volatility=nw[3] where player_id=w.player_id and pool=bucket;
  update public.rating_pools set rating=nb[1],rd=nb[2],volatility=nb[3] where player_id=b.player_id and pool=bucket;
  insert into public.rating_history(player_id,pool,rating) values(w.player_id,bucket,round(nw[1])),(b.player_id,bucket,round(nb[1]));
  if bucket='standard' then
    update public.chess_profiles set rating=round(nw[1]) where id=w.player_id;
    update public.chess_profiles set rating=round(nb[1]) where id=b.player_id;
  end if;
  return new;
end;
$$;

create function public.match_identities(match_id uuid)
returns table(id uuid,username text,rating integer) language sql security definer set search_path='' as $$
  select p.id,p.username,round(coalesce(r.rating,1000))::integer
  from public.challenges c join public.chess_profiles p on p.id in(c.creator_id,c.opponent_id)
  left join public.rating_pools r on r.player_id=p.id and r.pool=
    case when c.variant='antichess' then 'antichess' when c.preset='hyper' then 'hyper' else 'standard' end
  where c.id=match_id and auth.uid() in(c.creator_id,c.opponent_id);
$$;
revoke all on function public.match_identities(uuid) from public, anon;
grant execute on function public.match_identities(uuid) to authenticated;

create function public.record_puzzle(player uuid, expected_index integer)
returns integer language plpgsql security definer set search_path='' as $$
declare
  updated integer;
  next_rating integer;
begin
  insert into public.rating_pools(player_id,pool) values(player,'puzzle') on conflict do nothing;
  update public.rating_pools set rating=rating+15+5*(expected_index/5),puzzle_index=puzzle_index+1
    where player_id=player and pool='puzzle' and puzzle_index=expected_index
    returning puzzle_index,round(rating) into updated,next_rating;
  if updated is null then return null; end if;
  if expected_index=0 then
    insert into public.rating_history(player_id,pool,rating) values(player,'puzzle',1000);
  end if;
  insert into public.rating_history(player_id,pool,rating) values(player,'puzzle',next_rating);
  return next_rating;
end;
$$;
revoke all on function public.record_puzzle(uuid,integer) from public, anon, authenticated;
grant execute on function public.record_puzzle(uuid,integer) to service_role;

alter table public.saved_games
  add column match_id uuid,
  add column title text,
  add column variant text not null default 'standard';
drop index public.saved_games_owner_pgn;
create unique index saved_games_owner_pgn on public.saved_games(owner_id,md5(pgn)) where match_id is null;
create unique index saved_games_owner_match on public.saved_games(owner_id,match_id) where match_id is not null;

create or replace function public.limit_saved_chess_games()
returns trigger language plpgsql set search_path='' as $$
declare
  total integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(73304002, pg_catalog.hashtext(new.owner_id::text));
  if exists(select 1 from public.saved_games where owner_id=new.owner_id and
    ((match_id is null and new.match_id is null and md5(pgn)=md5(new.pgn)) or match_id=new.match_id)) then
    return new;
  end if;
  select count(*) into total from public.saved_games where owner_id=new.owner_id;
  if total >= 10 then
    delete from public.saved_games where id in (
      select id from public.saved_games where owner_id=new.owner_id
      order by created_at,id limit greatest(3,total-9)
    );
  end if;
  return new;
end;
$$;

create function public.save_online_match(game_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  inserted uuid;
begin
  insert into public.saved_games(owner_id,pgn,match_id,title,variant)
    select auth.uid(), c.pgn,c.id,w.username || ' vs ' || b.username,c.variant
    from public.challenges c join public.chess_profiles w on w.id=c.creator_id
      join public.chess_profiles b on b.id=c.opponent_id
    where c.id=game_id and auth.uid() in(c.creator_id,c.opponent_id) and c.pgn<>''
    on conflict do nothing returning id into inserted;
  return inserted is not null;
end;
$$;
revoke all on function public.save_online_match(uuid) from public,anon;
grant execute on function public.save_online_match(uuid) to authenticated;

-- Charge elapsed time on an accepted takeback, with no increment for either player.
create or replace function public.advance_chess_clock()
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
    if old.offer = 'takeback' and new.pgn <> old.pgn and length(new.pgn) <= length(old.pgn) then increment_ms := 0; end if;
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

commit;
