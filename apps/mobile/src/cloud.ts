import * as SecureStore from 'expo-secure-store';
import {
  hasCloudPhotoEntry,
  isValidCloudHandle,
  normalizeCloudHandle,
  stripPhotoFromMoves,
} from '@forma/domain/cloudMedia';
import {
  decodeLiveSessionMeta,
  decodeLiveSignal,
  encodeLiveSignal,
  filterPendingWorkoutInvites,
  type LiveSessionSignal,
  type LiveSignalRecord,
} from '@forma/domain/liveSession';

export type PublicProfile = {
  id: string;
  handle: string;
  display_name: string;
  bio: string;
  avatar_style: string;
  level: number;
  rarity_summary?: Record<string, unknown>;
  updated_at?: string;
};

export type CloudFriendship = {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: 'pending' | 'accepted' | 'declined';
  created_at?: string;
};

export type CloudWorkoutPayload = {
  title: string;
  day: string;
  duration_min?: number;
  volume_kg: number;
  sets_count: number;
  category?: string;
  difficulty?: string;
  difficulty_num?: number;
  public_text?: string;
  moves_json: string[];
  visibility: 'friends' | 'public';
};

export type CloudWorkoutRecord = CloudWorkoutPayload & {
  id: string;
  author_id: string;
  created_at: string;
};

export type StoredSession = {
  access_token: string;
  refresh_token?: string;
  expires_at?: number;
  user_id: string;
  email?: string;
  provider?: 'email' | 'google';
};

const SESSION_KEY = 'forma_supabase_session_v1';
const PENDING_DELETES_KEY = 'forma_cloud_pending_deletes_v1';
export const AUTH_REDIRECT_URI = 'forma://auth-callback';

export type PendingCloudDelete = {
  cloudId?: string;
  day: string;
  title: string;
};

async function readPendingDeletes(): Promise<PendingCloudDelete[]> {
  try {
    const raw = await SecureStore.getItemAsync(PENDING_DELETES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is PendingCloudDelete =>
        Boolean(x && typeof x === 'object' && typeof (x as PendingCloudDelete).day === 'string' && typeof (x as PendingCloudDelete).title === 'string'),
    );
  } catch {
    return [];
  }
}

async function writePendingDeletes(items: PendingCloudDelete[]): Promise<void> {
  try {
    if (items.length === 0) {
      await SecureStore.deleteItemAsync(PENDING_DELETES_KEY);
    } else {
      await SecureStore.setItemAsync(PENDING_DELETES_KEY, JSON.stringify(items.slice(-40)));
    }
  } catch {
    // ignore storage error
  }
}

export async function queuePendingCloudDelete(item: PendingCloudDelete): Promise<void> {
  const cur = await readPendingDeletes();
  const exists = cur.some(
    (x) =>
      (item.cloudId && x.cloudId === item.cloudId) ||
      (!item.cloudId && x.day === item.day && x.title === item.title),
  );
  if (!exists) {
    cur.push(item);
    await writePendingDeletes(cur);
  }
}

// Read public client config ONLY (never service_role!)
const SUPABASE_URL = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '');
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

export function isCloudConfigured(): boolean {
  return Boolean(
    SUPABASE_URL &&
      SUPABASE_ANON_KEY &&
      SUPABASE_URL.startsWith('https://'),
  );
}

export function getCloudEnvHint(): string {
  return 'EXPO_PUBLIC_SUPABASE_URL + EXPO_PUBLIC_SUPABASE_ANON_KEY';
}

async function saveCloudSession(session: StoredSession): Promise<void> {
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
}

export async function getCloudSession(): Promise<StoredSession | null> {
  try {
    const raw = await SecureStore.getItemAsync(SESSION_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw) as Partial<StoredSession>;
    if (typeof obj.access_token === 'string' && typeof obj.user_id === 'string') {
      return {
        access_token: obj.access_token,
        refresh_token: typeof obj.refresh_token === 'string' ? obj.refresh_token : undefined,
        expires_at: typeof obj.expires_at === 'number' ? obj.expires_at : undefined,
        user_id: obj.user_id,
        email: typeof obj.email === 'string' ? obj.email : undefined,
        provider: obj.provider === 'google' ? 'google' : 'email',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function clearCloudSession(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(SESSION_KEY);
  } catch {
    // ignore
  }
}

async function authFetch<T>(path: string, init?: RequestInit, bearer?: string): Promise<T> {
  if (!isCloudConfigured()) {
    throw Error('Cloud Supabase EU není připojen. Nastav veřejné env proměnné.');
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 14000);
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
      ...init,
      signal: ctl.signal,
      headers: {
        apikey: SUPABASE_ANON_KEY,
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
    const text = await res.text();
    const json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    if (!res.ok) {
      const msg =
        (typeof json.msg === 'string' && json.msg) ||
        (typeof json.error_description === 'string' && json.error_description) ||
        (typeof json.message === 'string' && json.message) ||
        `Auth HTTP ${res.status}`;
      throw Error(msg);
    }
    return json as T;
  } finally {
    clearTimeout(timer);
  }
}

type SupabaseAuthResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  user?: { id?: string; email?: string };
};

export async function signUpWithEmail(
  email: string,
  password: string,
): Promise<{ session: StoredSession | null; needsEmailConfirmation: boolean }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) throw Error('Zadej platný e-mail.');
  if (password.length < 6) throw Error('Heslo musí mít alespoň 6 znaků.');

  const data = await authFetch<SupabaseAuthResponse>('signup', {
    method: 'POST',
    body: JSON.stringify({ email: cleanEmail, password }),
  });

  if (data.access_token && data.user?.id) {
    const session: StoredSession = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: data.expires_in ? Math.floor(Date.now() / 1000) + data.expires_in : undefined,
      user_id: data.user.id,
      email: data.user.email ?? cleanEmail,
      provider: 'email',
    };
    await saveCloudSession(session);
    return { session, needsEmailConfirmation: false };
  }

  return { session: null, needsEmailConfirmation: true };
}

export async function signInWithEmail(email: string, password: string): Promise<StoredSession> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) throw Error('Zadej platný e-mail.');
  if (!password) throw Error('Zadej heslo.');

  const data = await authFetch<SupabaseAuthResponse>('token?grant_type=password', {
    method: 'POST',
    body: JSON.stringify({ email: cleanEmail, password }),
  });

  if (!data.access_token || !data.user?.id) {
    throw Error('Přihlášení se nezdařilo. Zkontroluj e-mail a heslo.');
  }

  const session: StoredSession = {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: data.expires_in ? Math.floor(Date.now() / 1000) + data.expires_in : undefined,
    user_id: data.user.id,
    email: data.user.email ?? cleanEmail,
    provider: 'email',
  };
  await saveCloudSession(session);
  return session;
}

export function getGoogleOAuthUrl(redirectUri = AUTH_REDIRECT_URI): string {
  if (!isCloudConfigured()) {
    throw Error('Cloud Supabase EU není připojen.');
  }
  return `${SUPABASE_URL}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(redirectUri)}`;
}

function parseParams(segment: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of segment.split('&')) {
    if (!pair) continue;
    const idx = pair.indexOf('=');
    const k = idx >= 0 ? pair.slice(0, idx) : pair;
    const v = idx >= 0 ? pair.slice(idx + 1) : '';
    if (k) out[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' '));
  }
  return out;
}

export async function handleOAuthCallbackUrl(url: string): Promise<StoredSession | null> {
  if (!url || !url.startsWith(AUTH_REDIRECT_URI)) return null;
  const hashIdx = url.indexOf('#');
  const queryIdx = url.indexOf('?');
  const params: Record<string, string> = {
    ...(queryIdx >= 0 ? parseParams(url.slice(queryIdx + 1, hashIdx >= 0 ? hashIdx : undefined)) : {}),
    ...(hashIdx >= 0 ? parseParams(url.slice(hashIdx + 1)) : {}),
  };

  const accessToken = params.access_token;
  if (!accessToken) return null;

  const user = await authFetch<{ id?: string; email?: string }>('user', { method: 'GET' }, accessToken);
  if (!user.id) throw Error('Nepodařilo se načíst uživatele z Google účtu.');

  const expiresIn = Number(params.expires_in);
  const session: StoredSession = {
    access_token: accessToken,
    refresh_token: params.refresh_token,
    expires_at: Number.isFinite(expiresIn) && expiresIn > 0 ? Math.floor(Date.now() / 1000) + expiresIn : undefined,
    user_id: user.id,
    email: user.email,
    provider: 'google',
  };
  await saveCloudSession(session);
  return session;
}

export async function refreshCloudSession(force = false): Promise<StoredSession | null> {
  const cur = await getCloudSession();
  if (!cur) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (!force && (!cur.expires_at || cur.expires_at > nowSec + 120)) return cur;
  if (!cur.refresh_token || !isCloudConfigured()) return cur;
  try {
    const data = await authFetch<SupabaseAuthResponse>('token?grant_type=refresh_token', {
      method: 'POST',
      body: JSON.stringify({ refresh_token: cur.refresh_token }),
    });
    if (data.access_token && data.user?.id) {
      const next: StoredSession = {
        access_token: data.access_token,
        refresh_token: data.refresh_token ?? cur.refresh_token,
        expires_at: data.expires_in ? Math.floor(Date.now() / 1000) + data.expires_in : undefined,
        user_id: data.user.id,
        email: data.user.email ?? cur.email,
        provider: cur.provider,
      };
      await saveCloudSession(next);
      return next;
    }
  } catch {
    // Keep existing session if offline
  }
  return cur;
}

export async function signOutCloud(): Promise<void> {
  const cur = await getCloudSession();
  if (cur && isCloudConfigured()) {
    try {
      await authFetch('logout', { method: 'POST' }, cur.access_token);
    } catch {
      // Offline logout still clears local token
    }
  }
  await clearCloudSession();
}

async function restFetch<T>(path: string, init?: RequestInit, authToken?: string): Promise<T> {
  if (!isCloudConfigured()) throw Error('Cloud není nakonfigurován.');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 14000);
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      ...init,
      signal: ctl.signal,
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${authToken || SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) {
      let detail = '';
      try {
        detail = await res.text();
      } catch {
        detail = '';
      }
      const err = new Error(`Supabase HTTP ${res.status}${detail ? `: ${detail.slice(0, 180)}` : ''}`) as Error & {
        status?: number;
        body?: string;
      };
      err.status = res.status;
      err.body = detail;
      throw err;
    }
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  } finally {
    clearTimeout(timer);
  }
}

function isHttpStatus(err: unknown, code: number): boolean {
  return Boolean(err && typeof err === 'object' && (err as { status?: number }).status === code);
}

async function authedRestFetch<T>(path: string, init?: RequestInit, requireAuth = true): Promise<T> {
  let session = await refreshCloudSession();
  if (requireAuth && !session) {
    throw Error('Nejsi přihlášen ke cloudu.');
  }
  try {
    return await restFetch<T>(path, init, session?.access_token);
  } catch (err) {
    if (session && isHttpStatus(err, 401)) {
      const refreshed = await refreshCloudSession(true);
      if (refreshed?.access_token) {
        session = refreshed;
        return await restFetch<T>(path, init, refreshed.access_token);
      }
      if (requireAuth) {
        throw Error('Přihlášení vypršelo — přihlas se znovu v Nastavení → Účet.');
      }
    }
    throw err;
  }
}

export async function searchProfilesByHandle(handleQuery: string): Promise<PublicProfile[]> {
  if (!isCloudConfigured()) return [];
  const clean = handleQuery.trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_]/g, '');
  if (clean.length < 2) return [];
  const session = await refreshCloudSession();
  const encoded = encodeURIComponent(clean);
  return restFetch<PublicProfile[]>(
    `public_profiles?or=(handle.ilike.*${encoded}*,display_name.ilike.*${encoded}*)&limit=20`,
    { method: 'GET' },
    session?.access_token,
  );
}

export async function findProfileByExactHandle(handle: string): Promise<PublicProfile | null> {
  if (!isCloudConfigured()) return null;
  const clean = handle.trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_]/g, '');
  if (!isValidCloudHandle(clean)) return null;
  const session = await refreshCloudSession();
  const rows = await restFetch<PublicProfile[]>(
    `public_profiles?handle=ilike.${encodeURIComponent(clean)}&limit=1`,
    { method: 'GET' },
    session?.access_token,
  );
  return rows[0] ?? null;
}

export function buildFriendInviteUrl(handle: string): string {
  const clean = handle.trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_]/g, '');
  return `forma://friend/add?handle=${encodeURIComponent(clean)}`;
}

export function parseFriendInviteHandle(raw: string): string | null {
  const t = (raw ?? '').trim();
  if (!t) return null;
  const urlMatch = t.match(/forma:\/\/friend\/add\?(?:[^#\s]*&)?handle=([a-zA-Z0-9_@.-]+)/i);
  if (urlMatch?.[1]) {
    const clean = decodeURIComponent(urlMatch[1]).toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_]/g, '');
    return clean.length >= 2 ? clean : null;
  }
  const atMatch = t.match(/@([a-zA-Z0-9_]{2,24})/);
  if (atMatch?.[1]) {
    return atMatch[1].toLowerCase();
  }
  return null;
}

export async function sendFriendRequestByHandle(handle: string): Promise<PublicProfile> {
  const clean = handle.trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_]/g, '');
  if (!isValidCloudHandle(clean)) {
    throw Error('Přezdívka musí mít 3–24 znaků (malá písmena, čísla, _).');
  }
  if (!isCloudConfigured()) {
    throw Error('Cloud Supabase EU není připojen. Nelze ověřit existenci uživatele.');
  }
  const session = await refreshCloudSession();
  if (!session) {
    throw Error('Nejprve se přihlas ke cloudu v Nastavení → Účet.');
  }
  const target = await findProfileByExactHandle(clean);
  if (!target) {
    throw Error(`Uživatel @${clean} neexistuje. Nejdřív musí na svém mobilu otevřít aktualizovanou aplikaci (přihlášený ke cloudu).`);
  }
  if (target.id === session.user_id) {
    throw Error('Nemůžeš si přidat do přátel sám sebe.');
  }
  const existing = await listFriendships().catch(() => [] as CloudFriendship[]);
  const already = existing.find(
    (f) =>
      (f.requester_id === session.user_id && f.addressee_id === target.id) ||
      (f.addressee_id === session.user_id && f.requester_id === target.id),
  );
  if (already) {
    throw Error(
      already.status === 'accepted'
        ? `@${target.handle} už je v tvých přátelích.`
        : `Žádost s uživatelem @${target.handle} už čeká na vyřízení.`,
    );
  }
  await sendFriendRequest(target.id);
  return target;
}

export async function upsertOwnProfile(profile: Omit<PublicProfile, 'id' | 'updated_at'>): Promise<string> {
  const session = await refreshCloudSession();
  if (!session) throw Error('Nejsi přihlášen ke cloudu.');
  const rawClean = profile.handle.trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_]/g, '');
  const handle = isValidCloudHandle(rawClean)
    ? rawClean
    : normalizeCloudHandle(profile.handle, profile.display_name || session.email);

  const send = (tok: string) =>
    restFetch(
      'public_profiles?on_conflict=id',
      {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify({
          ...profile,
          handle,
          display_name: (profile.display_name || 'Můj profil').trim().slice(0, 48) || 'Můj profil',
          bio: (profile.bio || '').trim().slice(0, 280),
          level: Math.max(1, Math.round(profile.level || 1)),
          rarity_summary: profile.rarity_summary ?? {},
          id: session.user_id,
          updated_at: new Date().toISOString(),
        }),
      },
      tok,
    );

  try {
    await send(session.access_token);
    return handle;
  } catch (err) {
    if (isHttpStatus(err, 409)) {
      const conflictErr = new Error(`Přezdívka @${handle} už je obsazená. Zvol jinou.`) as Error & {
        status?: number;
      };
      conflictErr.status = 409;
      throw conflictErr;
    }
    if (isHttpStatus(err, 401)) {
      const refreshed = await refreshCloudSession(true);
      if (refreshed && refreshed.access_token !== session.access_token) {
        await send(refreshed.access_token);
        return handle;
      }
      throw Error('Přihlášení vypršelo — přihlas se znovu v Nastavení → Účet.');
    }
    if (isHttpStatus(err, 400)) {
      throw Error(`Neplatná přezdívka @${handle} (použij 3–24 znaků: a-z, 0-9, _).`);
    }
    throw err;
  }
}

export async function ensureOwnProfileSynced(
  profile: Omit<PublicProfile, 'id' | 'updated_at'>,
): Promise<string | null> {
  if (!isCloudConfigured()) return null;
  const session = await refreshCloudSession();
  if (!session) return null;
  const normalized = normalizeCloudHandle(profile.handle, profile.display_name || session.email);
  try {
    return await upsertOwnProfile({ ...profile, handle: normalized });
  } catch (err) {
    if (isHttpStatus(err, 409)) {
      const suffix = session.user_id.replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 4) || 'cz';
      const fallback = `${normalized.slice(0, 19)}_${suffix}`;
      return upsertOwnProfile({ ...profile, handle: fallback });
    }
    throw err;
  }
}

export async function publishWorkoutToCloud(payload: CloudWorkoutPayload): Promise<string> {
  const session = await refreshCloudSession();
  if (!session) throw Error('Nejsi přihlášen ke cloudu.');

  const safeTitle = (payload.title || 'Trénink').trim().slice(0, 96) || 'Trénink';
  const safeDuration =
    typeof payload.duration_min === 'number' && Number.isFinite(payload.duration_min)
      ? Math.max(1, Math.min(720, Math.round(payload.duration_min)))
      : undefined;
  const safeDifficultyNum =
    typeof payload.difficulty_num === 'number' && Number.isFinite(payload.difficulty_num)
      ? Math.max(1, Math.min(10, Math.round(payload.difficulty_num)))
      : undefined;
  const safeText =
    typeof payload.public_text === 'string' && payload.public_text.trim()
      ? payload.public_text.trim().slice(0, 2000)
      : undefined;
  const body = {
    title: safeTitle,
    day: payload.day,
    ...(safeDuration !== undefined ? { duration_min: safeDuration } : {}),
    volume_kg: Math.max(0, Math.round(payload.volume_kg || 0)),
    sets_count: Math.max(0, Math.round(payload.sets_count || 0)),
    ...(payload.category ? { category: payload.category } : {}),
    ...(payload.difficulty ? { difficulty: payload.difficulty } : {}),
    ...(safeDifficultyNum !== undefined ? { difficulty_num: safeDifficultyNum } : {}),
    ...(safeText !== undefined ? { public_text: safeText } : {}),
    moves_json: Array.isArray(payload.moves_json) ? payload.moves_json : [],
    visibility: payload.visibility === 'public' ? 'public' : 'friends',
    author_id: session.user_id,
  };

  const send = () =>
    authedRestFetch<{ id: string }[]>('public_workouts', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(body),
    });

  let rows: { id: string }[];
  try {
    rows = await send();
  } catch (err) {
    const errBody = String((err as { body?: string })?.body ?? '');
    if (isHttpStatus(err, 409) && (errBody.includes('23503') || errBody.includes('public_profiles'))) {
      await ensureOwnProfileSynced({
        handle: normalizeCloudHandle(session.email, session.user_id),
        display_name: session.email?.split('@')[0]?.slice(0, 48) || 'Atlet',
        bio: '',
        avatar_style: 'ice',
        level: 1,
        rarity_summary: {},
      });
      rows = await send();
    } else {
      throw err;
    }
  }
  void pruneOwnCloudPhotos(72, 5).catch(() => {});
  return rows?.[0]?.id ?? '';
}

export async function listOwnCloudWorkouts(limit = 40): Promise<CloudWorkoutRecord[]> {
  if (!isCloudConfigured()) return [];
  const session = await refreshCloudSession();
  if (!session) return [];
  return authedRestFetch<CloudWorkoutRecord[]>(
    `public_workouts?author_id=eq.${encodeURIComponent(session.user_id)}&or=(category.is.null,category.neq.LIVE)&order=created_at.desc&limit=${Math.min(60, Math.max(1, limit))}`,
    { method: 'GET' },
  );
}

export async function deleteCloudWorkoutsByMatch(day: string, title: string): Promise<void> {
  const session = await refreshCloudSession();
  if (!session || !day || !title) return;
  await authedRestFetch(
    `public_workouts?author_id=eq.${encodeURIComponent(session.user_id)}&day=eq.${encodeURIComponent(day)}&title=eq.${encodeURIComponent(title)}`,
    { method: 'DELETE' },
  );
}

export async function flushPendingCloudDeletes(): Promise<number> {
  if (!isCloudConfigured()) return 0;
  const session = await refreshCloudSession();
  if (!session) return 0;
  const pending = await readPendingDeletes();
  if (pending.length === 0) return 0;
  const remaining: PendingCloudDelete[] = [];
  let flushed = 0;
  for (const item of pending) {
    try {
      if (item.cloudId) {
        await deleteCloudWorkout(item.cloudId);
      } else {
        await deleteCloudWorkoutsByMatch(item.day, item.title);
      }
      flushed += 1;
    } catch {
      remaining.push(item);
    }
  }
  await writePendingDeletes(remaining);
  return flushed;
}

export async function pruneOwnCloudPhotos(maxAgeHours = 72, keepNewest = 5): Promise<number> {
  if (!isCloudConfigured()) return 0;
  const session = await refreshCloudSession();
  if (!session) return 0;
  const rows = await restFetch<{ id: string; created_at: string; moves_json: string[] }[]>(
    `public_workouts?select=id,created_at,moves_json&author_id=eq.${encodeURIComponent(session.user_id)}&order=created_at.desc&limit=40`,
    { method: 'GET' },
    session.access_token,
  );
  const cutoffMs = Date.now() - Math.max(1, maxAgeHours) * 3_600_000;
  let seenPhotos = 0;
  let stripped = 0;
  for (const row of rows) {
    if (!hasCloudPhotoEntry(row.moves_json)) continue;
    seenPhotos += 1;
    const createdMs = Date.parse(row.created_at);
    const expired = Number.isFinite(createdMs) && createdMs < cutoffMs;
    if (expired || seenPhotos > keepNewest) {
      const cleaned = stripPhotoFromMoves(row.moves_json);
      await restFetch(
        `public_workouts?id=eq.${encodeURIComponent(row.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ moves_json: cleaned }),
        },
        session.access_token,
      );
      stripped += 1;
    }
  }
  return stripped;
}

export async function fetchCloudFeed(limit = 50): Promise<CloudWorkoutRecord[]> {
  if (!isCloudConfigured()) return [];
  return authedRestFetch<CloudWorkoutRecord[]>(
    `public_workouts?or=(category.is.null,category.neq.LIVE)&order=created_at.desc&limit=${Math.min(50, Math.max(1, limit))}`,
    { method: 'GET' },
    false,
  );
}

export async function sendFriendRequest(
  addresseeId: string,
  fallbackProfile?: Omit<PublicProfile, 'id' | 'updated_at'>,
): Promise<void> {
  let session = await refreshCloudSession();
  if (!session) throw Error('Nejsi přihlášen ke cloudu.');
  const postReq = (tok: string, uid: string) =>
    restFetch(
      'friendships',
      {
        method: 'POST',
        body: JSON.stringify({
          requester_id: uid,
          addressee_id: addresseeId,
          status: 'pending',
        }),
      },
      tok,
    );

  try {
    await postReq(session.access_token, session.user_id);
  } catch (err) {
    if (isHttpStatus(err, 401)) {
      const refreshed = await refreshCloudSession(true);
      if (refreshed) {
        session = refreshed;
        await postReq(session.access_token, session.user_id);
        return;
      }
      throw Error('Přihlášení vypršelo — přihlas se znovu v Nastavení → Účet.');
    }
    if (isHttpStatus(err, 409)) {
      const body = String((err as { body?: string }).body ?? '');
      if (body.includes('23505') || body.includes('friendships_requester_id_addressee_id_key')) {
        throw Error('Žádost tomuto uživateli už byla odeslána.');
      }
      if (body.includes('23503') || body.includes('public_profiles')) {
        await ensureOwnProfileSynced(
          fallbackProfile ?? {
            handle: normalizeCloudHandle(session.email, session.user_id),
            display_name: session.email?.split('@')[0]?.slice(0, 48) || 'Atlet',
            bio: '',
            avatar_style: 'ice',
            level: 1,
            rarity_summary: {},
          },
        );
        await postReq(session.access_token, session.user_id);
        return;
      }
      throw Error('Žádost už existuje nebo tvůj profil ještě nebyl synchronizován — zkus to znovu.');
    }
    throw err;
  }
}

export async function listFriendships(): Promise<CloudFriendship[]> {
  const session = await refreshCloudSession();
  if (!session) return [];
  return authedRestFetch<CloudFriendship[]>(
    `friendships?or=(requester_id.eq.${session.user_id},addressee_id.eq.${session.user_id})&order=created_at.desc`,
    { method: 'GET' },
  );
}

export async function respondFriendRequest(
  friendshipId: string,
  status: 'accepted' | 'declined',
): Promise<void> {
  await authedRestFetch(
    `friendships?id=eq.${encodeURIComponent(friendshipId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    },
  );
}

export async function getProfilesByIds(ids: string[]): Promise<PublicProfile[]> {
  if (!isCloudConfigured() || ids.length === 0) return [];
  const safeIds = ids.map((id) => id.replace(/[^a-zA-Z0-9-]/g, '')).filter(Boolean);
  if (safeIds.length === 0) return [];
  return authedRestFetch<PublicProfile[]>(
    `public_profiles?id=in.(${safeIds.join(',')})&limit=50`,
    { method: 'GET' },
    false,
  );
}

export async function removeFriendship(friendshipId: string): Promise<void> {
  await authedRestFetch(
    `friendships?id=eq.${encodeURIComponent(friendshipId)}`,
    { method: 'DELETE' },
  );
}

export type CloudCommentRecord = {
  id: string;
  workout_id: string;
  author_id: string;
  body: string;
  created_at: string;
};

export type CloudReactionRecord = {
  workout_id: string;
  user_id: string;
  kind: 'like' | 'fire' | 'strong';
};

export async function fetchCloudComments(workoutId: string): Promise<CloudCommentRecord[]> {
  if (!isCloudConfigured()) return [];
  return authedRestFetch<CloudCommentRecord[]>(
    `workout_comments?workout_id=eq.${encodeURIComponent(workoutId)}&order=created_at.asc&limit=50`,
    { method: 'GET' },
    false,
  );
}

export async function addCloudComment(workoutId: string, body: string): Promise<void> {
  const session = await refreshCloudSession();
  if (!session) throw Error('Nejsi přihlášen ke cloudu.');
  const clean = body.trim().slice(0, 500);
  if (!clean) return;
  await authedRestFetch('workout_comments', {
    method: 'POST',
    body: JSON.stringify({ workout_id: workoutId, author_id: session.user_id, body: clean }),
  });
}

export async function fetchCloudReactions(workoutIds: string[]): Promise<CloudReactionRecord[]> {
  if (!isCloudConfigured() || workoutIds.length === 0) return [];
  const safeIds = workoutIds.map((id) => id.replace(/[^a-zA-Z0-9-]/g, '')).filter(Boolean);
  if (safeIds.length === 0) return [];
  return authedRestFetch<CloudReactionRecord[]>(
    `workout_reactions?workout_id=in.(${safeIds.join(',')})&select=workout_id,user_id,kind`,
    { method: 'GET' },
    false,
  );
}

export async function toggleCloudReaction(workoutId: string, currentlyLiked: boolean): Promise<void> {
  const session = await refreshCloudSession();
  if (!session) throw Error('Nejsi přihlášen ke cloudu.');
  if (currentlyLiked) {
    await authedRestFetch(
      `workout_reactions?workout_id=eq.${encodeURIComponent(workoutId)}&user_id=eq.${encodeURIComponent(session.user_id)}`,
      { method: 'DELETE' },
    );
  } else {
    await authedRestFetch('workout_reactions', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify({ workout_id: workoutId, user_id: session.user_id, kind: 'like' }),
    });
  }
}

export async function upsertLiveCloudWorkout(
  existingCloudId: string | null,
  payload: CloudWorkoutPayload,
): Promise<string> {
  const session = await refreshCloudSession();
  if (!session) throw Error('Nejsi přihlášen ke cloudu.');
  if (existingCloudId) {
    await authedRestFetch(`public_workouts?id=eq.${encodeURIComponent(existingCloudId)}`, {
      method: 'PATCH',
      body: JSON.stringify({
        title: (payload.title || 'Trénink').trim().slice(0, 96) || 'Trénink',
        volume_kg: Math.max(0, Math.round(payload.volume_kg || 0)),
        sets_count: Math.max(0, Math.round(payload.sets_count || 0)),
        public_text: payload.public_text,
        moves_json: payload.moves_json,
        category: 'LIVE',
        visibility: 'friends',
      }),
    });
    return existingCloudId;
  }
  const rows = await authedRestFetch<{ id: string }[]>('public_workouts', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      ...payload,
      title: (payload.title || 'Trénink').trim().slice(0, 96) || 'Trénink',
      volume_kg: Math.max(0, Math.round(payload.volume_kg || 0)),
      sets_count: Math.max(0, Math.round(payload.sets_count || 0)),
      category: 'LIVE',
      visibility: 'friends',
      author_id: session.user_id,
    }),
  });
  return rows[0]?.id ?? '';
}

export async function deleteCloudWorkout(cloudId: string): Promise<void> {
  if (!cloudId) return;
  await authedRestFetch(`public_workouts?id=eq.${encodeURIComponent(cloudId)}`, {
    method: 'DELETE',
  });
}

export async function fetchLiveFriendWorkouts(): Promise<CloudWorkoutRecord[]> {
  if (!isCloudConfigured()) return [];
  const session = await refreshCloudSession();
  if (!session) return [];
  const since = new Date(Date.now() - 4 * 3600000).toISOString();
  return authedRestFetch<CloudWorkoutRecord[]>(
    `public_workouts?category=eq.LIVE&created_at=gte.${encodeURIComponent(since)}&author_id=neq.${encodeURIComponent(session.user_id)}&order=created_at.desc&limit=12`,
    { method: 'GET' },
  );
}

export type IncomingWorkoutInvite = {
  workout: CloudWorkoutRecord;
  roomId: string;
  hostProfile?: PublicProfile;
  cleanMoves: string[];
  invitedCount: number;
};

export async function sendLiveSessionSignal(
  hostWorkoutId: string,
  signal: Omit<LiveSessionSignal, 'ts'>,
): Promise<void> {
  if (!hostWorkoutId) return;
  await addCloudComment(hostWorkoutId, encodeLiveSignal(signal));
}

export async function fetchLiveRoomState(
  roomId: string,
  hostWorkoutId: string,
): Promise<{
  hostWorkout: CloudWorkoutRecord | null;
  roomRows: CloudWorkoutRecord[];
  signals: LiveSignalRecord[];
  profilesById: Record<string, PublicProfile>;
}> {
  if (!isCloudConfigured() || !hostWorkoutId) {
    return { hostWorkout: null, roomRows: [], signals: [], profilesById: {} };
  }
  const session = await refreshCloudSession();
  if (!session) {
    return { hostWorkout: null, roomRows: [], signals: [], profilesById: {} };
  }
  const since = new Date(Date.now() - 6 * 3600000).toISOString();
  const [liveRows, rawComments] = await Promise.all([
    authedRestFetch<CloudWorkoutRecord[]>(
      `public_workouts?category=eq.LIVE&created_at=gte.${encodeURIComponent(since)}&order=created_at.desc&limit=30`,
      { method: 'GET' },
    ).catch(() => [] as CloudWorkoutRecord[]),
    fetchCloudComments(hostWorkoutId).catch(() => [] as CloudCommentRecord[]),
  ]);

  const roomRows = liveRows.filter((row) => {
    if (row.id === hostWorkoutId) return true;
    const meta = decodeLiveSessionMeta(row.public_text);
    return Boolean(meta && meta.roomId === roomId);
  });
  const hostWorkout =
    roomRows.find((r) => r.id === hostWorkoutId) ??
    liveRows.find((r) => r.id === hostWorkoutId) ??
    null;

  const signals: LiveSignalRecord[] = [];
  for (const c of rawComments) {
    const decoded = decodeLiveSignal(c.body);
    if (decoded) {
      signals.push({ author_id: c.author_id, signal: decoded, created_at: c.created_at });
    }
  }

  const hostMeta = decodeLiveSessionMeta(hostWorkout?.public_text);
  const idSet = new Set<string>();
  if (hostWorkout) idSet.add(hostWorkout.author_id);
  for (const r of roomRows) idSet.add(r.author_id);
  for (const s of signals) idSet.add(s.author_id);
  for (const inv of hostMeta?.invitedIds ?? []) idSet.add(inv);

  const profs = idSet.size > 0 ? await getProfilesByIds(Array.from(idSet)).catch(() => [] as PublicProfile[]) : [];
  const profilesById: Record<string, PublicProfile> = {};
  for (const p of profs) profilesById[p.id] = p;

  return { hostWorkout, roomRows, signals, profilesById };
}

export async function fetchIncomingLiveWorkoutInvites(
  activeRoomId?: string | null,
): Promise<IncomingWorkoutInvite[]> {
  if (!isCloudConfigured()) return [];
  const session = await refreshCloudSession();
  if (!session) return [];
  const liveRows = await fetchLiveFriendWorkouts();
  const candidateRows = liveRows.filter((row) => {
    const meta = decodeLiveSessionMeta(row.public_text);
    return Boolean(meta && meta.role === 'host' && meta.invitedIds.includes(session.user_id));
  });
  if (candidateRows.length === 0) return [];

  const signalsByWorkoutId: Record<string, LiveSignalRecord[]> = {};
  await Promise.all(
    candidateRows.map(async (row) => {
      const comments = await fetchCloudComments(row.id).catch(() => [] as CloudCommentRecord[]);
      const list: LiveSignalRecord[] = [];
      for (const c of comments) {
        const decoded = decodeLiveSignal(c.body);
        if (decoded) {
          list.push({ author_id: c.author_id, signal: decoded, created_at: c.created_at });
        }
      }
      signalsByWorkoutId[row.id] = list;
    }),
  );

  const pending = filterPendingWorkoutInvites({
    myUserId: session.user_id,
    hostLiveRows: candidateRows,
    signalsByWorkoutId,
    activeRoomId,
  });
  if (pending.length === 0) return [];

  const hostIds = Array.from(new Set(pending.map((p) => p.workout.author_id)));
  const hostProfs = await getProfilesByIds(hostIds).catch(() => [] as PublicProfile[]);
  const hostMap = new Map<string, PublicProfile>();
  for (const p of hostProfs) hostMap.set(p.id, p);

  return pending.map((p) => ({
    workout: p.workout,
    roomId: p.roomId,
    hostProfile: hostMap.get(p.workout.author_id),
    cleanMoves: p.cleanMoves,
    invitedCount: p.meta.invitedIds.length,
  }));
}
