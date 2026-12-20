-- Forma EU Social Backend Migration (Optional Cloud Layer)
-- STRICT PRIVACY: Private encrypted journal (forma.db: food, height, weight, privateNotes, private photos)
-- is NEVER uploaded to Supabase. Only explicitly published profile/workout records exist here.

create extension if not exists "pgcrypto";

create table if not exists public.public_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  handle text not null unique check (handle ~ '^[a-z0-9_]{3,24}$'),
  display_name text not null check (char_length(display_name) between 1 and 48),
  bio text not null default '' check (char_length(bio) <= 280),
  avatar_style text not null default 'lime',
  level int not null default 1 check (level >= 1),
  rarity_summary jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.public_profiles(id) on delete cascade,
  addressee_id uuid not null references public.public_profiles(id) on delete cascade,
  status text not null check (status in ('pending', 'accepted', 'declined')) default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (requester_id <> addressee_id),
  unique (requester_id, addressee_id)
);

create table if not exists public.public_workouts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.public_profiles(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 96),
  day date not null,
  duration_min int check (duration_min > 0 and duration_min <= 720),
  volume_kg int not null default 0 check (volume_kg >= 0),
  sets_count int not null default 0 check (sets_count >= 0),
  category text,
  difficulty text,
  difficulty_num int check (difficulty_num between 1 and 10),
  public_text text check (char_length(public_text) <= 2000),
  moves_json jsonb not null default '[]'::jsonb,
  visibility text not null check (visibility in ('friends', 'public')) default 'friends',
  created_at timestamptz not null default now()
);

create table if not exists public.workout_reactions (
  workout_id uuid not null references public.public_workouts(id) on delete cascade,
  user_id uuid not null references public.public_profiles(id) on delete cascade,
  kind text not null check (kind in ('like', 'fire', 'strong')) default 'like',
  created_at timestamptz not null default now(),
  primary key (workout_id, user_id)
);

create table if not exists public.workout_comments (
  id uuid primary key default gen_random_uuid(),
  workout_id uuid not null references public.public_workouts(id) on delete cascade,
  author_id uuid not null references public.public_profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists idx_friendships_addressee on public.friendships(addressee_id, status);
create index if not exists idx_public_workouts_author on public.public_workouts(author_id, created_at desc);
create index if not exists idx_public_workouts_vis on public.public_workouts(visibility, created_at desc);
create index if not exists idx_workout_comments_wid on public.workout_comments(workout_id, created_at asc);

-- Helper: check accepted friendship between two users
create or replace function public.are_friends(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.friendships f
    where f.status = 'accepted'
      and ((f.requester_id = a and f.addressee_id = b)
        or (f.requester_id = b and f.addressee_id = a))
  );
$$;

-- Enable Row Level Security on every table
alter table public.public_profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.public_workouts enable row level security;
alter table public.workout_reactions enable row level security;
alter table public.workout_comments enable row level security;

-- public_profiles policies
create policy "profiles_read_all" on public.public_profiles
  for select using (true);
create policy "profiles_insert_own" on public.public_profiles
  for insert with check (auth.uid() = id);
create policy "profiles_update_own" on public.public_profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);
create policy "profiles_delete_own" on public.public_profiles
  for delete using (auth.uid() = id);

-- friendships policies
create policy "friendships_read_member" on public.friendships
  for select using (auth.uid() = requester_id or auth.uid() = addressee_id);
create policy "friendships_insert_requester" on public.friendships
  for insert with check (auth.uid() = requester_id and status = 'pending');
create policy "friendships_update_addressee" on public.friendships
  for update using (auth.uid() = addressee_id) with check (auth.uid() = addressee_id and status in ('accepted', 'declined'));
create policy "friendships_delete_member" on public.friendships
  for delete using (auth.uid() = requester_id or auth.uid() = addressee_id);

-- public_workouts policies
create policy "workouts_read_visible" on public.public_workouts
  for select using (
    visibility = 'public'
    or author_id = auth.uid()
    or (visibility = 'friends' and public.are_friends(author_id, auth.uid()))
  );
create policy "workouts_insert_own" on public.public_workouts
  for insert with check (auth.uid() = author_id);
create policy "workouts_update_own" on public.public_workouts
  for update using (auth.uid() = author_id) with check (auth.uid() = author_id);
create policy "workouts_delete_own" on public.public_workouts
  for delete using (auth.uid() = author_id);

-- workout_reactions policies
create policy "reactions_read_visible" on public.workout_reactions
  for select using (
    exists (
      select 1 from public.public_workouts w
      where w.id = workout_id
        and (w.visibility = 'public' or w.author_id = auth.uid()
          or (w.visibility = 'friends' and public.are_friends(w.author_id, auth.uid())))
    )
  );
create policy "reactions_insert_own" on public.workout_reactions
  for insert with check (auth.uid() = user_id);
create policy "reactions_delete_own" on public.workout_reactions
  for delete using (auth.uid() = user_id);

-- workout_comments policies
create policy "comments_read_visible" on public.workout_comments
  for select using (
    exists (
      select 1 from public.public_workouts w
      where w.id = workout_id
        and (w.visibility = 'public' or w.author_id = auth.uid()
          or (w.visibility = 'friends' and public.are_friends(w.author_id, auth.uid())))
    )
  );
create policy "comments_insert_own" on public.workout_comments
  for insert with check (auth.uid() = author_id);
create policy "comments_delete_own" on public.workout_comments
  for delete using (auth.uid() = author_id);
