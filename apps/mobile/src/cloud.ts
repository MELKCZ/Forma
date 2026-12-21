import * as SecureStore from 'expo-secure-store';
import {
  isValidCloudHandle,
  normalizeCloudHandle,
} from '@forma/domain/cloudMedia';
import {
  extractCloudMediaId,
  isAllowedCloudMediaUrl,
  type SyncRow,
} from '@forma/domain/cloudSync';
import {
  decodeLiveSessionMeta,
  decodeLiveSignal,
  encodeLiveSignal,
  filterPendingWorkoutInvites,
  type LiveSessionSignal,
  type LiveSignalRecord,
} from '@forma/domain/liveSession';
import { compressPhotoForCloud } from './photoCache';

export type PublicProfile = {
  id: string;
  handle: string;
  display_name: string;
  bio: string;
  avatar_style: string;
  avatar_url?: string | null;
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
  photo_url?: string | null;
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

export type CloudStorageUsage = {
  userBytes: number;
  userCount: number;
  bucketBytes: number;
  quotaBytes: number;
};

export type PendingCloudDelete = {
  cloudId?: string;
  day: string;
  title: string;
};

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

export type IncomingWorkoutInvite = {
  workout: CloudWorkoutRecord;
  roomId: string;
  hostProfile?: PublicProfile;
  cleanMoves: string[];
  invitedCount: number;
};

const SESSION_KEY = 'forma_cf_session_v1';
const PENDING_DELETES_KEY = 'forma_cloud_pending_deletes_v1';
export const AUTH_REDIRECT_URI = 'forma://auth-callback';

// Public Cloudflare Worker base URL ONLY (never secrets/tokens!)
const CF_API_URL = (process.env.EXPO_PUBLIC_CLOUDFLARE_API_URL ?? '').trim().replace(/\/+$/, '');

export function getCloudApiBaseUrl(): string {
  return CF_API_URL;
}

export function isCloudConfigured(): boolean {
  return Boolean(CF_API_URL && /^https:\/\/|^http:\/\/localhost|^http:\/\/127\.0\.0\.1/.test(CF_API_URL));
}

export function getCloudEnvHint(): string {
  return 'EXPO_PUBLIC_CLOUDFLARE_API_URL';
}

export function isCloudMediaUri(uri: unknown): boolean {
  return isAllowedCloudMediaUrl(uri, CF_API_URL);
}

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

export async function getCloudSession(): Promise<StoredSession | null> {
  try {
    const raw = await SecureStore.getItemAsync(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSession;
    if (!parsed?.access_token || !parsed?.user_id) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function saveCloudSession(session: StoredSession): Promise<void> {
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
}

export async function clearCloudSession(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(SESSION_KEY);
  } catch {
    // ignore
  }
}

function isHttpStatus(err: unknown, code: number): boolean {
  return Boolean(err && typeof err === 'object' && (err as { status?: number }).status === code);
}

async function cfFetch<T>(
  path: string,
  init?: RequestInit,
  authToken?: string,
  timeoutMs = 15000,
): Promise<T> {
  if (!isCloudConfigured()) throw Error('Cloudflare API není nakonfigurováno.');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(`${CF_API_URL}${path}`, {
      ...init,
      signal: ctl.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) {
      let detail = '';
      let msg = '';
      try {
        detail = await res.text();
        const parsed = detail ? (JSON.parse(detail) as { error?: string; message?: string }) : null;
        msg = parsed?.message || parsed?.error || '';
      } catch {
        // ignore parse failure
      }
      const err = new Error(msg || `Cloudflare HTTP ${res.status}`) as Error & {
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

async function authedFetch<T>(
  path: string,
  init?: RequestInit,
  requireAuth = true,
  timeoutMs = 15000,
): Promise<T> {
  let session = await refreshCloudSession();
  if (requireAuth && !session) {
    throw Error('Nejsi přihlášen ke cloudu.');
  }
  try {
    return await cfFetch<T>(path, init, session?.access_token, timeoutMs);
  } catch (err) {
    if (session && isHttpStatus(err, 401)) {
      const refreshed = await refreshCloudSession(true);
      if (refreshed?.access_token) {
        session = refreshed;
        return await cfFetch<T>(path, init, refreshed.access_token, timeoutMs);
      }
      if (requireAuth) {
        throw Error('Přihlášení vypršelo — přihlas se znovu v Nastavení → Účet.');
      }
    }
    throw err;
  }
}

type AuthApiResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  user?: { id?: string; email?: string; provider?: 'email' | 'google' };
};

export async function signUpWithEmail(
  email: string,
  password: string,
): Promise<{ session: StoredSession | null; needsEmailConfirmation: boolean }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) throw Error('Zadej platný e-mail.');
  if (password.length < 8) throw Error('Heslo musí mít alespoň 8 znaků.');

  const data = await cfFetch<AuthApiResponse>('/v1/auth/signup', {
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
  return { session: null, needsEmailConfirmation: false };
}

export async function signInWithEmail(email: string, password: string): Promise<StoredSession> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) throw Error('Zadej platný e-mail.');
  if (!password) throw Error('Zadej heslo.');

  const data = await cfFetch<AuthApiResponse>('/v1/auth/login', {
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
  if (!isCloudConfigured()) throw Error('Cloudflare API není připojeno.');
  return `${CF_API_URL}/v1/auth/google/start?redirect_to=${encodeURIComponent(redirectUri)}`;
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

  const user = await cfFetch<{ id?: string; email?: string }>('/v1/auth/me', { method: 'GET' }, accessToken);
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
    const data = await cfFetch<AuthApiResponse>('/v1/auth/refresh', {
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
        provider: data.user.provider ?? cur.provider,
      };
      await saveCloudSession(next);
      return next;
    }
  } catch (err) {
    if (isHttpStatus(err, 401)) {
      await clearCloudSession();
      return null;
    }
  }
  return cur;
}

export async function signOutCloud(): Promise<void> {
  const cur = await getCloudSession();
  if (cur && isCloudConfigured()) {
    try {
      await cfFetch('/v1/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refresh_token: cur.refresh_token }),
      }, cur.access_token);
    } catch {
      // Offline logout still clears local token
    }
  }
  await clearCloudSession();
}

// ---------------- R2 MEDIA (10 GB) ----------------
export async function uploadPhotoToCloud(
  localUri: string,
  kind: 'workout' | 'avatar' | 'progress' | 'food',
  visibility: 'private' | 'friends' | 'public' = 'private',
): Promise<string> {
  if (!localUri || !localUri.trim()) throw Error('Chybí cesta k fotce.');
  if (isCloudMediaUri(localUri)) return localUri;
  const maxDim = kind === 'avatar' ? 320 : 1280;
  const quality = kind === 'avatar' ? 80 : 82;
  const b64 = await compressPhotoForCloud(localUri, maxDim, quality);
  if (!b64) throw Error('Fotku se nepodařilo připravit k nahrání.');
  const res = await authedFetch<{ id: string; url: string; sizeBytes: number }>(
    '/v1/media/upload',
    {
      method: 'POST',
      body: JSON.stringify({ base64: b64, kind, visibility, contentType: 'image/jpeg' }),
    },
    true,
    30000,
  );
  if (!res?.url) throw Error('Server nevrátil adresu fotky.');
  return res.url;
}

export async function deletePhotoFromCloud(mediaUrl: string): Promise<void> {
  const id = extractCloudMediaId(mediaUrl, CF_API_URL);
  if (!id) return;
  await authedFetch(`/v1/media/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function getCloudStorageUsage(): Promise<CloudStorageUsage | null> {
  if (!isCloudConfigured()) return null;
  const session = await refreshCloudSession();
  if (!session) return null;
  return authedFetch<CloudStorageUsage>('/v1/media/usage', { method: 'GET' });
}

// ---------------- D1 PRIVATE JOURNAL SYNC ----------------
export async function pullJournalFromCloud(
  sinceMs = 0,
): Promise<{ entries: SyncRow[]; serverTime: number }> {
  return authedFetch<{ entries: SyncRow[]; serverTime: number }>(
    `/v1/journal/pull?since=${Math.max(0, Math.round(sinceMs))}`,
    { method: 'GET' },
    true,
    25000,
  );
}

export async function pushJournalToCloud(
  entries: readonly SyncRow[],
): Promise<{ applied: number; serverTime: number }> {
  return authedFetch<{ applied: number; serverTime: number }>(
    '/v1/journal/push',
    {
      method: 'POST',
      body: JSON.stringify({ entries }),
    },
    true,
    30000,
  );
}

// ---------------- PROFILES ----------------
export async function searchProfilesByHandle(handleQuery: string): Promise<PublicProfile[]> {
  if (!isCloudConfigured()) return [];
  const clean = handleQuery.trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_]/g, '');
  if (clean.length < 2) return [];
  return authedFetch<PublicProfile[]>(
    `/v1/profiles/search?q=${encodeURIComponent(clean)}`,
    { method: 'GET' },
    false,
  );
}

export async function findProfileByExactHandle(handle: string): Promise<PublicProfile | null> {
  if (!isCloudConfigured()) return null;
  const clean = handle.trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_]/g, '');
  if (!isValidCloudHandle(clean)) return null;
  return authedFetch<PublicProfile | null>(
    `/v1/profiles/by-handle/${encodeURIComponent(clean)}`,
    { method: 'GET' },
    false,
  );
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
  if (atMatch?.[1]) return atMatch[1].toLowerCase();
  return null;
}

export async function sendFriendRequestByHandle(handle: string): Promise<PublicProfile> {
  const clean = handle.trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_]/g, '');
  if (!isValidCloudHandle(clean)) {
    throw Error('Přezdívka musí mít 3–24 znaků (malá písmena, čísla, _).');
  }
  if (!isCloudConfigured()) throw Error('Cloudflare API není připojeno.');
  const session = await refreshCloudSession();
  if (!session) throw Error('Nejprve se přihlas ke cloudu v Nastavení → Účet.');
  const target = await findProfileByExactHandle(clean);
  if (!target) {
    throw Error(`Uživatel @${clean} neexistuje. Nejdřív se musí přihlásit v aktualizované aplikaci.`);
  }
  if (target.id === session.user_id) throw Error('Nemůžeš si přidat do přátel sám sebe.');
  await sendFriendRequest(target.id);
  return target;
}

export async function upsertOwnProfile(
  profile: Omit<PublicProfile, 'id' | 'updated_at'>,
): Promise<string> {
  const session = await refreshCloudSession();
  if (!session) throw Error('Nejsi přihlášen ke cloudu.');
  const rawClean = profile.handle.trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_]/g, '');
  const handle = isValidCloudHandle(rawClean)
    ? rawClean
    : normalizeCloudHandle(profile.handle, profile.display_name || session.email);
  const res = await authedFetch<{ handle: string }>('/v1/profiles/me', {
    method: 'PUT',
    body: JSON.stringify({
      ...profile,
      handle,
      display_name: (profile.display_name || 'Můj profil').trim().slice(0, 48) || 'Můj profil',
      bio: (profile.bio || '').trim().slice(0, 280),
      level: Math.max(1, Math.round(profile.level || 1)),
      rarity_summary: profile.rarity_summary ?? {},
    }),
  });
  return res?.handle || handle;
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
      return upsertOwnProfile({ ...profile, handle: `${normalized.slice(0, 19)}_${suffix}` });
    }
    throw err;
  }
}

export async function getProfilesByIds(ids: string[]): Promise<PublicProfile[]> {
  if (!isCloudConfigured() || ids.length === 0) return [];
  return authedFetch<PublicProfile[]>(
    '/v1/profiles/batch',
    { method: 'POST', body: JSON.stringify({ ids: ids.slice(0, 50) }) },
    false,
  );
}

// ---------------- FRIENDSHIPS ----------------
export async function sendFriendRequest(
  addresseeId: string,
  _fallbackProfile?: Omit<PublicProfile, 'id' | 'updated_at'>,
): Promise<void> {
  await authedFetch('/v1/friendships', {
    method: 'POST',
    body: JSON.stringify({ addressee_id: addresseeId }),
  });
}

export async function listFriendships(): Promise<CloudFriendship[]> {
  const session = await refreshCloudSession();
  if (!session) return [];
  return authedFetch<CloudFriendship[]>('/v1/friendships', { method: 'GET' });
}

export async function respondFriendRequest(
  friendshipId: string,
  status: 'accepted' | 'declined',
): Promise<void> {
  await authedFetch(`/v1/friendships/${encodeURIComponent(friendshipId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export async function removeFriendship(friendshipId: string): Promise<void> {
  await authedFetch(`/v1/friendships/${encodeURIComponent(friendshipId)}`, {
    method: 'DELETE',
  });
}

// ---------------- WORKOUTS & FEED ----------------
export async function publishWorkoutToCloud(payload: CloudWorkoutPayload): Promise<string> {
  const res = await authedFetch<{ id: string }>('/v1/workouts', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res?.id ?? '';
}

export async function listOwnCloudWorkouts(limit = 40): Promise<CloudWorkoutRecord[]> {
  if (!isCloudConfigured()) return [];
  const session = await refreshCloudSession();
  if (!session) return [];
  return authedFetch<CloudWorkoutRecord[]>(
    `/v1/workouts/own?limit=${Math.min(60, Math.max(1, limit))}`,
    { method: 'GET' },
  );
}

export async function deleteCloudWorkout(cloudId: string): Promise<void> {
  if (!cloudId) return;
  await authedFetch(`/v1/workouts/${encodeURIComponent(cloudId)}`, { method: 'DELETE' });
}

export async function deleteCloudWorkoutsByMatch(day: string, title: string): Promise<void> {
  if (!day || !title) return;
  await authedFetch(
    `/v1/workouts/by-match?day=${encodeURIComponent(day)}&title=${encodeURIComponent(title)}`,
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
      if (item.cloudId) await deleteCloudWorkout(item.cloudId);
      else await deleteCloudWorkoutsByMatch(item.day, item.title);
      flushed += 1;
    } catch {
      remaining.push(item);
    }
  }
  await writePendingDeletes(remaining);
  return flushed;
}

export async function pruneOwnCloudPhotos(_maxAgeHours = 72, _keepNewest = 5): Promise<number> {
  // No longer needed on Cloudflare R2 (10 GB dedicated object storage!)
  return 0;
}

export async function fetchCloudFeed(limit = 50): Promise<CloudWorkoutRecord[]> {
  if (!isCloudConfigured()) return [];
  return authedFetch<CloudWorkoutRecord[]>(
    `/v1/workouts/feed?limit=${Math.min(50, Math.max(1, limit))}`,
    { method: 'GET' },
    false,
  );
}

export async function fetchCloudComments(workoutId: string): Promise<CloudCommentRecord[]> {
  if (!isCloudConfigured()) return [];
  return authedFetch<CloudCommentRecord[]>(
    `/v1/workouts/${encodeURIComponent(workoutId)}/comments`,
    { method: 'GET' },
    false,
  );
}

export async function addCloudComment(workoutId: string, body: string): Promise<void> {
  const clean = body.trim().slice(0, 500);
  if (!clean) return;
  await authedFetch(`/v1/workouts/${encodeURIComponent(workoutId)}/comments`, {
    method: 'POST',
    body: JSON.stringify({ body: clean }),
  });
}

export async function fetchCloudReactions(workoutIds: string[]): Promise<CloudReactionRecord[]> {
  if (!isCloudConfigured() || workoutIds.length === 0) return [];
  return authedFetch<CloudReactionRecord[]>(
    '/v1/workouts/reactions/batch',
    { method: 'POST', body: JSON.stringify({ workout_ids: workoutIds.slice(0, 60) }) },
    false,
  );
}

export async function toggleCloudReaction(workoutId: string, currentlyLiked: boolean): Promise<void> {
  await authedFetch(`/v1/workouts/${encodeURIComponent(workoutId)}/reactions`, {
    method: currentlyLiked ? 'DELETE' : 'POST',
  });
}

// ---------------- LIVE SHARED WORKOUTS ----------------
export async function upsertLiveCloudWorkout(
  existingCloudId: string | null,
  payload: CloudWorkoutPayload,
): Promise<string> {
  if (existingCloudId) {
    const res = await authedFetch<{ id: string }>(
      `/v1/workouts/live/${encodeURIComponent(existingCloudId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    );
    return res?.id || existingCloudId;
  }
  const res = await authedFetch<{ id: string }>('/v1/workouts/live', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res?.id ?? '';
}

export async function fetchLiveFriendWorkouts(): Promise<CloudWorkoutRecord[]> {
  if (!isCloudConfigured()) return [];
  const session = await refreshCloudSession();
  if (!session) return [];
  return authedFetch<CloudWorkoutRecord[]>('/v1/workouts/live/friends', { method: 'GET' });
}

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
  if (!session) return { hostWorkout: null, roomRows: [], signals: [], profilesById: {} };

  const [liveRows, rawComments] = await Promise.all([
    authedFetch<CloudWorkoutRecord[]>('/v1/workouts/live/room', { method: 'GET' }).catch(() => [] as CloudWorkoutRecord[]),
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
    if (decoded) signals.push({ author_id: c.author_id, signal: decoded, created_at: c.created_at });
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
        if (decoded) list.push({ author_id: c.author_id, signal: decoded, created_at: c.created_at });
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
