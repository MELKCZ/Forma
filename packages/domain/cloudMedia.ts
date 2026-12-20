export const CLOUD_PHOTO_PREFIX = '__forma_photo__:';
export const AVATAR_RARITY_KEY = '_avatar';

const HANDLE_RE = /^[a-z0-9_]{3,24}$/;
const MAX_WORKOUT_PHOTO_B64_CHARS = 220_000;
const MAX_AVATAR_B64_CHARS = 32_000;
const BASE64_SAFE_RE = /^[A-Za-z0-9+/=_-]+$/;

export type DecodedCloudMoves = {
  moves: string[];
  photoBase64?: string;
  photoExpiresAt?: number;
  photoExpired: boolean;
};

export function isValidCloudHandle(raw: string | undefined | null): boolean {
  if (typeof raw !== 'string') return false;
  return HANDLE_RE.test(raw);
}

function sanitizeHandleChars(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 24);
}

export function normalizeCloudHandle(
  raw: string | undefined | null,
  fallbackSeed?: string | null,
): string {
  const clean = sanitizeHandleChars(typeof raw === 'string' ? raw : '');
  if (HANDLE_RE.test(clean)) return clean;

  if (typeof fallbackSeed === 'string' && fallbackSeed.trim().length > 0) {
    const emailPrefix = fallbackSeed.includes('@')
      ? fallbackSeed.split('@')[0]
      : fallbackSeed;
    const fromSeed = sanitizeHandleChars(emailPrefix);
    if (HANDLE_RE.test(fromSeed)) return fromSeed;
    if (fromSeed.length > 0) {
      const paddedSeed = (fromSeed + '_atlet').slice(0, 24);
      if (HANDLE_RE.test(paddedSeed)) return paddedSeed;
    }
  }

  const base = clean.length > 0 ? clean : 'atlet';
  const padded = base.length < 3 ? `${base}_atlet`.slice(0, 24) : base.slice(0, 24);
  return HANDLE_RE.test(padded) ? padded : 'atlet_cz';
}

function cleanBase64Payload(raw: string | undefined | null, maxLen: number): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.replace(/\s+/g, '');
  if (trimmed.length < 16 || trimmed.length > maxLen) return undefined;
  if (!BASE64_SAFE_RE.test(trimmed)) return undefined;
  return trimmed;
}

export function stripPhotoFromMoves(rawMoves: readonly string[] | undefined | null): string[] {
  if (!Array.isArray(rawMoves)) return [];
  const out: string[] = [];
  for (const item of rawMoves) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.startsWith(CLOUD_PHOTO_PREFIX)) continue;
    out.push(trimmed);
  }
  return out;
}

export function hasCloudPhotoEntry(rawMoves: readonly string[] | undefined | null): boolean {
  if (!Array.isArray(rawMoves)) return false;
  return rawMoves.some((item) => typeof item === 'string' && item.startsWith(CLOUD_PHOTO_PREFIX));
}

export function encodeMovesWithPhoto(
  moves: readonly string[],
  photoBase64?: string | null,
  ttlHours = 72,
  nowMs = Date.now(),
): string[] {
  const cleanMoves = stripPhotoFromMoves(moves);
  const b64 = cleanBase64Payload(photoBase64, MAX_WORKOUT_PHOTO_B64_CHARS);
  if (!b64) return cleanMoves;
  const safeTtlHours = Number.isFinite(ttlHours) && ttlHours > 0 ? ttlHours : 72;
  const expiresAt = Math.round(nowMs + safeTtlHours * 3_600_000);
  return [...cleanMoves, `${CLOUD_PHOTO_PREFIX}${expiresAt}:${b64}`];
}

export function decodeCloudMoves(
  rawMoves: readonly string[] | undefined | null,
  nowMs = Date.now(),
): DecodedCloudMoves {
  if (!Array.isArray(rawMoves)) {
    return { moves: [], photoExpired: false };
  }
  const moves: string[] = [];
  let photoBase64: string | undefined;
  let photoExpiresAt: number | undefined;
  let photoExpired = false;

  for (const item of rawMoves) {
    if (typeof item !== 'string') continue;
    if (item.startsWith(CLOUD_PHOTO_PREFIX)) {
      const rest = item.slice(CLOUD_PHOTO_PREFIX.length);
      const sep = rest.indexOf(':');
      if (sep <= 0) continue;
      const expRaw = Number(rest.slice(0, sep));
      const b64 = cleanBase64Payload(rest.slice(sep + 1), MAX_WORKOUT_PHOTO_B64_CHARS);
      if (!Number.isFinite(expRaw) || expRaw <= 0) continue;
      photoExpiresAt = expRaw;
      if (nowMs > expRaw) {
        photoExpired = true;
        photoBase64 = undefined;
      } else if (b64) {
        photoExpired = false;
        photoBase64 = b64;
      }
      continue;
    }
    const trimmed = item.trim();
    if (trimmed) moves.push(trimmed);
  }

  return { moves, photoBase64, photoExpiresAt, photoExpired };
}

export function extractAvatarFromRarity(
  rarity: Record<string, unknown> | undefined | null,
): string | undefined {
  if (!rarity || typeof rarity !== 'object') return undefined;
  const val = rarity[AVATAR_RARITY_KEY];
  return cleanBase64Payload(typeof val === 'string' ? val : undefined, MAX_AVATAR_B64_CHARS);
}

export function stripAvatarFromRarity(
  rarity: Record<string, unknown> | undefined | null,
): Record<string, number> {
  const out: Record<string, number> = {};
  if (!rarity || typeof rarity !== 'object') return out;
  for (const [k, v] of Object.entries(rarity)) {
    if (k === AVATAR_RARITY_KEY) continue;
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
  }
  return out;
}

export function attachAvatarToRarity(
  rarity: Record<string, number> | undefined | null,
  avatarBase64?: string | null,
): Record<string, unknown> {
  const out: Record<string, unknown> = stripAvatarFromRarity(rarity);
  const b64 = cleanBase64Payload(avatarBase64, MAX_AVATAR_B64_CHARS);
  if (b64) out[AVATAR_RARITY_KEY] = b64;
  return out;
}
