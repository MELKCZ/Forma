-- Forma Cloudflare D1 Schema (EU / weur)
-- Replaces Supabase PostgreSQL completely: Auth, Private Journal Sync, R2 Media Metadata, and Social Layer.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  google_sub TEXT UNIQUE,
  provider TEXT NOT NULL DEFAULT 'email',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS journal_entries (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  body TEXT NOT NULL,
  deleted INTEGER,
  revision INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS idx_journal_user_updated ON journal_entries(user_id, updated);
CREATE INDEX IF NOT EXISTS idx_journal_user_day ON journal_entries(user_id, day);

CREATE TABLE IF NOT EXISTS media_objects (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  r2_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('workout', 'avatar', 'progress', 'food')),
  visibility TEXT NOT NULL CHECK (visibility IN ('private', 'friends', 'public')) DEFAULT 'private',
  content_type TEXT NOT NULL DEFAULT 'image/jpeg',
  size_bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_media_owner ON media_objects(owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public_profiles (
  id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  handle TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  avatar_style TEXT NOT NULL DEFAULT 'ice',
  avatar_url TEXT,
  level INTEGER NOT NULL DEFAULT 1,
  rarity_summary TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_profiles_handle ON public_profiles(handle);

CREATE TABLE IF NOT EXISTS friendships (
  id TEXT PRIMARY KEY,
  requester_id TEXT NOT NULL REFERENCES public_profiles(id) ON DELETE CASCADE,
  addressee_id TEXT NOT NULL REFERENCES public_profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'declined')) DEFAULT 'pending',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (requester_id, addressee_id),
  CHECK (requester_id <> addressee_id)
);
CREATE INDEX IF NOT EXISTS idx_friendships_addressee ON friendships(addressee_id, status);
CREATE INDEX IF NOT EXISTS idx_friendships_requester ON friendships(requester_id, status);

CREATE TABLE IF NOT EXISTS public_workouts (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES public_profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  day TEXT NOT NULL,
  duration_min INTEGER,
  volume_kg INTEGER NOT NULL DEFAULT 0,
  sets_count INTEGER NOT NULL DEFAULT 0,
  category TEXT,
  difficulty TEXT,
  difficulty_num INTEGER,
  public_text TEXT,
  moves_json TEXT NOT NULL DEFAULT '[]',
  photo_url TEXT,
  visibility TEXT NOT NULL CHECK (visibility IN ('friends', 'public')) DEFAULT 'friends',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_workouts_author ON public_workouts(author_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_workouts_vis ON public_workouts(visibility, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_workouts_cat ON public_workouts(category, created_at DESC);

CREATE TABLE IF NOT EXISTS workout_reactions (
  workout_id TEXT NOT NULL REFERENCES public_workouts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES public_profiles(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'like',
  created_at TEXT NOT NULL,
  PRIMARY KEY (workout_id, user_id)
);

CREATE TABLE IF NOT EXISTS workout_comments (
  id TEXT PRIMARY KEY,
  workout_id TEXT NOT NULL REFERENCES public_workouts(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES public_profiles(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_comments_wid ON workout_comments(workout_id, created_at ASC);
