-- ScreenVault database setup
-- Paste this whole file into Supabase > SQL Editor > New query, then press Run. Safe to run more than once.

create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text,
  avatar_url text,
  top5 jsonb not null default '[null,null,null,null,null]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.diary_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  media_type text not null default 'tv',
  show_key text not null,
  show jsonb not null,
  watched_on date not null default current_date,
  rating numeric(2,1) check (rating is null or (rating between 0.5 and 5 and rating * 2 = floor(rating * 2))),
  review text,
  rewatch boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists diary_user_date on public.diary_entries (user_id, watched_on desc);

create table if not exists public.watchlist (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  media_type text not null default 'tv',
  show_key text not null,
  show jsonb not null,
  added_at timestamptz not null default now(),
  primary key (user_id, show_key)
);

create table if not exists public.favorites (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  media_type text not null default 'tv',
  show_key text not null,
  show jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, show_key)
);

-- Only the signed-in owner can read or change their own rows
alter table public.profiles enable row level security;
alter table public.diary_entries enable row level security;
alter table public.watchlist enable row level security;
alter table public.favorites enable row level security;

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for all to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "own diary" on public.diary_entries;
create policy "own diary" on public.diary_entries for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own watchlist" on public.watchlist;
create policy "own watchlist" on public.watchlist for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own favorites" on public.favorites;
create policy "own favorites" on public.favorites for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on public.profiles, public.diary_entries, public.watchlist, public.favorites to authenticated;

-- Profile pictures: public to view, each person can only write inside their own folder
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true)
on conflict (id) do nothing;

drop policy if exists "avatar read own" on storage.objects;
create policy "avatar read own" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "avatar insert own" on storage.objects;
create policy "avatar insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "avatar update own" on storage.objects;
create policy "avatar update own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "avatar delete own" on storage.objects;
create policy "avatar delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- Episode rankings (added in v6). Safe to run again.
create table if not exists public.episode_ratings (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  show_key text not null,
  season int not null,
  number int not null,
  ep_name text,
  show jsonb not null,
  rating numeric(2,1) not null check (rating between 0.5 and 5 and rating * 2 = floor(rating * 2)),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, show_key, season, number)
);
alter table public.episode_ratings enable row level security;
drop policy if exists "own episode ratings" on public.episode_ratings;
create policy "own episode ratings" on public.episode_ratings for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.episode_ratings to authenticated;

-- v7: rankings, tier lists and custom lists are saved on your profile. Safe to run again.
alter table public.profiles add column if not exists ranks jsonb not null default '{}'::jsonb;
alter table public.profiles add column if not exists tiers jsonb not null default '{}'::jsonb;
alter table public.profiles add column if not exists lists jsonb not null default '[]'::jsonb;

-- v8: per-type top 5, saved tier lists and daily matchups live on your profile. Safe to run again.
alter table public.profiles add column if not exists top5s jsonb not null default '{}'::jsonb;
alter table public.profiles add column if not exists tier_lists jsonb;
alter table public.profiles add column if not exists h2h jsonb not null default '{}'::jsonb;
