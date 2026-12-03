begin;
create table public.chess_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null check (username ~ '^[A-Za-z0-9_]{3,40}$'),
  rating integer not null default 1000,
  games integer not null default 0,
  quality_games integer not null default 0,
  quality_total double precision not null default 0
);
create unique index chess_username_unique on public.chess_profiles (lower(username));
alter table public.chess_profiles enable row level security;
revoke all on public.chess_profiles from public, anon, authenticated;
grant select (id, username, rating) on public.chess_profiles to authenticated;
create policy "Read chess identities" on public.chess_profiles for select to authenticated using (true);

create function public.create_chess_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  chosen text := trim(new.raw_user_meta_data ->> 'chess_username');
begin
  if chosen ~ '^[A-Za-z0-9_]{3,20}$' and lower(chosen) not like 'player\_%' then
    insert into public.chess_profiles (id, username) values (new.id, chosen) on conflict do nothing;
    if found then return new; end if;
  end if;
  insert into public.chess_profiles (id, username)
    values (new.id, 'Player_' || replace(new.id::text, '-', ''));
  return new;
end;
$$;
create trigger chess_profile_on_signup after insert on auth.users
  for each row execute function public.create_chess_profile();
insert into public.chess_profiles (id, username)
  select id, 'Player_' || replace(id::text, '-', '') from auth.users
  on conflict (id) do nothing;

create function public.set_chess_username(new_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if new_name is null or trim(new_name) !~ '^[A-Za-z0-9_]{3,20}$' or lower(trim(new_name)) like 'player\_%' then
    raise exception 'Use 3–20 letters, numbers or underscores. Player_ is reserved.';
  end if;
  update public.chess_profiles set username = trim(new_name) where id = auth.uid();
end;
$$;
revoke all on function public.set_chess_username(text) from public, anon;
grant execute on function public.set_chess_username(text) to authenticated;

alter table public.challenges
  add column rated boolean not null default false,
  add column result text check (result in ('white', 'black', 'draw')),
  add column finish_reason text check (finish_reason in ('board', 'timeout')),
  add column white_quality double precision not null default 0,
  add column black_quality double precision not null default 0,
  add column white_delta integer,
  add column black_delta integer;
alter table public.challenges alter column rated set default true;
grant update (result, finish_reason, white_quality, black_quality) on public.challenges to service_role;

create function public.settle_chess_rating() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  w public.chess_profiles%rowtype;
  b public.chess_profiles%rowtype;
  white_score double precision;
  expected double precision;
  w_quality double precision;
  b_quality double precision;
  factor double precision := 1;
  delta integer;
  measured boolean;
begin
  if old.result is not null or new.result is null then return new; end if;
  if new.finish_reason = 'timeout' then
    if old.turn_started_at is null or
      clock_timestamp() < old.turn_started_at + (case when old.version % 2 = 0 then old.white_ms else old.black_ms end) * interval '1 millisecond' then
      raise exception 'The clock is still running.' using errcode = 'CK003';
    end if;
    new.result := case when old.version % 2 = 0 then 'black' else 'white' end;
  end if;
  if not new.rated or new.opponent_id is null then return new; end if;

  perform id from public.chess_profiles where id in (new.creator_id, new.opponent_id) order by id for update;
  select * into strict w from public.chess_profiles where id = new.creator_id;
  select * into strict b from public.chess_profiles where id = new.opponent_id;
  white_score := case new.result when 'white' then 1 when 'black' then 0 else 0.5 end;
  expected := 1 / (1 + power(10.0, (b.rating - w.rating) / 400.0));
  w_quality := coalesce(new.white_quality / nullif((new.version + 1) / 2, 0), 0.5);
  b_quality := coalesce(new.black_quality / nullif(new.version / 2, 0), 0.5);
  measured := new.variant = 'standard' and new.version >= 2;
  if measured and ((white_score = 1 and w.rating < b.rating) or (white_score = 0 and b.rating < w.rating)) then
    if white_score = 1 then
      factor := 1 + 0.25 * ((w_quality - (w.quality_total + 2.5) / (w.quality_games + 5)) -
        (b_quality - (b.quality_total + 2.5) / (b.quality_games + 5)));
    else
      factor := 1 + 0.25 * ((b_quality - (b.quality_total + 2.5) / (b.quality_games + 5)) -
        (w_quality - (w.quality_total + 2.5) / (w.quality_games + 5)));
    end if;
  end if;
  delta := round(32 * (white_score - expected) * greatest(0.8, least(1.2, factor)));
  new.white_delta := delta;
  new.black_delta := -delta;
  update public.chess_profiles set rating = rating + delta, games = games + 1,
    quality_games = quality_games + measured::integer,
    quality_total = quality_total + case when measured then w_quality else 0 end where id = w.id;
  update public.chess_profiles set rating = rating - delta, games = games + 1,
    quality_games = quality_games + measured::integer,
    quality_total = quality_total + case when measured then b_quality else 0 end where id = b.id;
  return new;
end;
$$;
create trigger settle_chess_rating before update on public.challenges
  for each row execute function public.settle_chess_rating();
commit;
