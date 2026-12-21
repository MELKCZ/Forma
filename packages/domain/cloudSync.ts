export const R2_FREE_QUOTA_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB
export const R2_SAFETY_CAP_BYTES = Math.floor(9.5 * 1024 * 1024 * 1024); // 9.5 GB soft guard
export const MAX_UPLOAD_PHOTO_BYTES = 4 * 1024 * 1024; // 4 MB per photo

export type SyncRow = {
  id: string;
  day: string;
  kind: string;
  created: number;
  updated: number;
  body: string;
  deleted: number | null;
  revision?: number;
};

export type MergeJournalResult = {
  toApplyLocally: SyncRow[];
  toPushRemotely: SyncRow[];
};

const MEDIA_PATH_RE = /^\/v1\/media\/([a-zA-Z0-9_-]{8,80})$/;

function normalizeOrigin(apiBaseUrl: string): string | null {
  if (typeof apiBaseUrl !== 'string' || !apiBaseUrl.trim()) return null;
  try {
    const u = new URL(apiBaseUrl.trim().replace(/\/+$/, ''));
    if (u.protocol !== 'https:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') {
      return null;
    }
    return u.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function isAllowedCloudMediaUrl(uri: unknown, apiBaseUrl: string): uri is string {
  if (typeof uri !== 'string') return false;
  const trimmed = uri.trim();
  if (!trimmed || trimmed.includes('..')) return false;
  const expectedOrigin = normalizeOrigin(apiBaseUrl);
  if (!expectedOrigin) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.origin.toLowerCase() !== expectedOrigin) return false;
    return MEDIA_PATH_RE.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function extractCloudMediaId(uri: string, apiBaseUrl: string): string | null {
  if (!isAllowedCloudMediaUrl(uri, apiBaseUrl)) return null;
  try {
    const parsed = new URL(uri.trim());
    const match = parsed.pathname.match(MEDIA_PATH_RE);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const kb = 1024;
  const mb = kb * 1024;
  const gb = mb * 1024;
  if (bytes >= gb) {
    return `${(bytes / gb).toFixed(2).replace('.', ',')} GB`;
  }
  if (bytes >= mb) {
    const v = bytes / mb;
    return `${v >= 100 ? Math.round(v) : v.toFixed(1).replace('.', ',')} MB`;
  }
  return `${Math.max(1, Math.round(bytes / kb))} KB`;
}

export function mergeJournalRows(
  localRows: readonly SyncRow[],
  remoteRows: readonly SyncRow[],
): MergeJournalResult {
  const localMap = new Map<string, SyncRow>();
  for (const r of localRows) {
    if (r && r.id) localMap.set(r.id, r);
  }
  const remoteMap = new Map<string, SyncRow>();
  for (const r of remoteRows) {
    if (r && r.id) remoteMap.set(r.id, r);
  }

  const toApplyLocally: SyncRow[] = [];
  const toPushRemotely: SyncRow[] = [];

  for (const [id, remote] of remoteMap.entries()) {
    const local = localMap.get(id);
    if (!local) {
      toApplyLocally.push(remote);
      continue;
    }
    const rUpd = Number.isFinite(remote.updated) ? remote.updated : 0;
    const lUpd = Number.isFinite(local.updated) ? local.updated : 0;

    if (rUpd > lUpd) {
      toApplyLocally.push(remote);
    } else if (lUpd > rUpd) {
      toPushRemotely.push(local);
    } else {
      // Equal updated timestamp: tombstones win deterministically, otherwise compare body
      const rDel = remote.deleted !== null && remote.deleted !== undefined;
      const lDel = local.deleted !== null && local.deleted !== undefined;
      if (rDel && !lDel) {
        toApplyLocally.push(remote);
      } else if (lDel && !rDel) {
        toPushRemotely.push(local);
      }
    }
  }

  for (const [id, local] of localMap.entries()) {
    if (!remoteMap.has(id)) {
      toPushRemotely.push(local);
    }
  }

  return { toApplyLocally, toPushRemotely };
}
