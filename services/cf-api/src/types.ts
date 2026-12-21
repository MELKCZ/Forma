export interface Env {
  DB: D1Database;
  MEDIA: R2Bucket;
  JWT_SECRET: string;
  APP_REDIRECT_URI?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}

export type AuthUser = {
  id: string;
  email: string;
  provider: 'email' | 'google';
};

export type PublicProfileRow = {
  id: string;
  handle: string;
  display_name: string;
  bio: string;
  avatar_style: string;
  avatar_url: string | null;
  level: number;
  rarity_summary: string;
  updated_at: string;
};

export type WorkoutRow = {
  id: string;
  author_id: string;
  title: string;
  day: string;
  duration_min: number | null;
  volume_kg: number;
  sets_count: number;
  category: string | null;
  difficulty: string | null;
  difficulty_num: number | null;
  public_text: string | null;
  moves_json: string;
  photo_url: string | null;
  visibility: 'friends' | 'public';
  created_at: string;
};

export type MediaRow = {
  id: string;
  owner_id: string;
  r2_key: string;
  kind: 'workout' | 'avatar' | 'progress' | 'food';
  visibility: 'private' | 'friends' | 'public';
  content_type: string;
  size_bytes: number;
  created_at: number;
};

export type JournalEntryRow = {
  user_id: string;
  id: string;
  day: string;
  kind: string;
  created: number;
  updated: number;
  body: string;
  deleted: number | null;
  revision: number;
};
