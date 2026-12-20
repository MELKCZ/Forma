export const LIVE_META_PREFIX = '__forma_live_room__:';
export const LIVE_SIGNAL_PREFIX = '__forma_live_sig__:';
const PHOTO_TAG_PREFIX = '__forma_photo__:';

export type LiveSessionMeta = {
  v: 1;
  roomId: string;
  role: 'host' | 'guest';
  hostName: string;
  invitedIds: string[];
};

export type LiveSignalType = 'join' | 'decline' | 'leave';

export type LiveSessionSignal = {
  t: LiveSignalType;
  name?: string;
  handle?: string;
  ts: number;
};

export type LiveParticipantStatus = 'host' | 'joined' | 'invited' | 'declined' | 'left';

export type LiveMoveView = {
  name: string;
  summary: string;
};

export type LiveParticipantView = {
  userId: string;
  displayName: string;
  handle?: string;
  status: LiveParticipantStatus;
  setsCount: number;
  volumeKg: number;
  moves: LiveMoveView[];
  lastUpdated?: string;
};

export type LiveWorkoutRowLite = {
  id: string;
  author_id: string;
  title: string;
  volume_kg: number;
  sets_count: number;
  public_text?: string | null;
  moves_json?: readonly string[] | null;
  created_at?: string;
};

export type LiveSignalRecord = {
  author_id: string;
  signal: LiveSessionSignal;
  created_at?: string;
};

export type LiveProfileLite = {
  id: string;
  display_name: string;
  handle: string;
};

export function encodeLiveSessionMeta(meta: LiveSessionMeta): string {
  const safeInvited = Array.from(
    new Set(meta.invitedIds.filter((id) => typeof id === 'string' && id.trim().length > 0)),
  ).slice(0, 20);
  const clean: LiveSessionMeta = {
    v: 1,
    roomId: (meta.roomId || 'self').trim().slice(0, 80) || 'self',
    role: meta.role === 'guest' ? 'guest' : 'host',
    hostName: (meta.hostName || 'Hostitel').trim().slice(0, 48) || 'Hostitel',
    invitedIds: safeInvited,
  };
  const encoded = `${LIVE_META_PREFIX}${JSON.stringify(clean)}`;
  return encoded.length <= 1900 ? encoded : `${LIVE_META_PREFIX}${JSON.stringify({ ...clean, invitedIds: safeInvited.slice(0, 10) })}`;
}

export function decodeLiveSessionMeta(publicText?: string | null): LiveSessionMeta | null {
  if (typeof publicText !== 'string' || !publicText.startsWith(LIVE_META_PREFIX)) return null;
  try {
    const raw = JSON.parse(publicText.slice(LIVE_META_PREFIX.length)) as Partial<LiveSessionMeta>;
    if (!raw || typeof raw !== 'object') return null;
    const invitedIds = Array.isArray(raw.invitedIds)
      ? raw.invitedIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];
    return {
      v: 1,
      roomId: typeof raw.roomId === 'string' && raw.roomId.trim() ? raw.roomId.trim() : 'self',
      role: raw.role === 'guest' ? 'guest' : 'host',
      hostName: typeof raw.hostName === 'string' && raw.hostName.trim() ? raw.hostName.trim() : 'Hostitel',
      invitedIds,
    };
  } catch {
    return null;
  }
}

export function resolveLiveRoomId(workoutRowId: string, meta: LiveSessionMeta | null): string {
  if (meta?.roomId && meta.roomId !== 'self') return meta.roomId;
  return workoutRowId;
}

export function encodeLiveSignal(
  sig: Omit<LiveSessionSignal, 'ts'>,
  nowMs = Date.now(),
): string {
  const payload: LiveSessionSignal = {
    t: sig.t,
    ...(sig.name ? { name: sig.name.trim().slice(0, 48) } : {}),
    ...(sig.handle ? { handle: sig.handle.trim().slice(0, 24) } : {}),
    ts: Math.round(nowMs),
  };
  return `${LIVE_SIGNAL_PREFIX}${JSON.stringify(payload)}`.slice(0, 480);
}

export function decodeLiveSignal(body?: string | null): LiveSessionSignal | null {
  if (typeof body !== 'string' || !body.startsWith(LIVE_SIGNAL_PREFIX)) return null;
  try {
    const raw = JSON.parse(body.slice(LIVE_SIGNAL_PREFIX.length)) as Partial<LiveSessionSignal>;
    if (!raw || (raw.t !== 'join' && raw.t !== 'decline' && raw.t !== 'leave')) return null;
    return {
      t: raw.t,
      name: typeof raw.name === 'string' ? raw.name : undefined,
      handle: typeof raw.handle === 'string' ? raw.handle : undefined,
      ts: typeof raw.ts === 'number' && Number.isFinite(raw.ts) ? raw.ts : 0,
    };
  } catch {
    return null;
  }
}

export function parseLiveMoveLine(raw: string): LiveMoveView {
  const clean = raw.trim();
  const sep = clean.indexOf(' · ');
  if (sep < 0) return { name: clean, summary: '' };
  return {
    name: clean.slice(0, sep).trim(),
    summary: clean.slice(sep + 3).trim(),
  };
}

export function extractCleanLiveMoves(movesJson: readonly string[] | undefined | null): string[] {
  if (!Array.isArray(movesJson)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of movesJson) {
    if (typeof raw !== 'string' || raw.startsWith(PHOTO_TAG_PREFIX)) continue;
    const { name } = parseLiveMoveLine(raw);
    const low = name.toLowerCase();
    if (!name || seen.has(low)) continue;
    seen.add(low);
    out.push(name);
  }
  return out;
}

function parseMovesArray(movesJson: readonly string[] | undefined | null): LiveMoveView[] {
  if (!Array.isArray(movesJson)) return [];
  const out: LiveMoveView[] = [];
  for (const raw of movesJson) {
    if (typeof raw !== 'string' || raw.startsWith(PHOTO_TAG_PREFIX)) continue;
    const parsed = parseLiveMoveLine(raw);
    if (parsed.name) out.push(parsed);
  }
  return out;
}

function latestSignalByUser(signals: readonly LiveSignalRecord[]): Map<string, LiveSessionSignal> {
  const map = new Map<string, LiveSessionSignal>();
  for (const rec of signals) {
    const prev = map.get(rec.author_id);
    if (!prev || rec.signal.ts >= prev.ts) {
      map.set(rec.author_id, rec.signal);
    }
  }
  return map;
}

export function computeLiveRoomParticipants({
  hostWorkout,
  roomRows,
  signals,
  profilesById,
}: {
  hostWorkout: LiveWorkoutRowLite | null;
  roomRows: readonly LiveWorkoutRowLite[];
  signals: readonly LiveSignalRecord[];
  profilesById: Record<string, LiveProfileLite | undefined>;
}): LiveParticipantView[] {
  if (!hostWorkout) return [];
  const hostMeta = decodeLiveSessionMeta(hostWorkout.public_text);
  const sigMap = latestSignalByUser(signals);
  const rowByAuthor = new Map<string, LiveWorkoutRowLite>();
  rowByAuthor.set(hostWorkout.author_id, hostWorkout);
  for (const row of roomRows) {
    if (!rowByAuthor.has(row.author_id) || row.author_id !== hostWorkout.author_id) {
      rowByAuthor.set(row.author_id, row);
    }
  }

  const hostProf = profilesById[hostWorkout.author_id];
  const participants: LiveParticipantView[] = [
    {
      userId: hostWorkout.author_id,
      displayName: hostProf?.display_name || hostMeta?.hostName || 'Hostitel',
      handle: hostProf?.handle,
      status: 'host',
      setsCount: hostWorkout.sets_count,
      volumeKg: hostWorkout.volume_kg,
      moves: parseMovesArray(hostWorkout.moves_json),
      lastUpdated: hostWorkout.created_at,
    },
  ];

  const memberIds = new Set<string>(hostMeta?.invitedIds ?? []);
  for (const uid of rowByAuthor.keys()) memberIds.add(uid);
  for (const uid of sigMap.keys()) memberIds.add(uid);
  memberIds.delete(hostWorkout.author_id);

  for (const uid of memberIds) {
    const latestSig = sigMap.get(uid);
    const guestRow = rowByAuthor.get(uid);
    const prof = profilesById[uid];
    const displayName = prof?.display_name || latestSig?.name || 'Přítel';
    const handle = prof?.handle || latestSig?.handle;

    let status: LiveParticipantStatus = 'invited';
    if (latestSig?.t === 'decline') {
      status = 'declined';
    } else if (latestSig?.t === 'leave') {
      status = 'left';
    } else if (guestRow || latestSig?.t === 'join') {
      status = 'joined';
    } else if (!hostMeta?.invitedIds.includes(uid)) {
      continue;
    }

    participants.push({
      userId: uid,
      displayName,
      handle,
      status,
      setsCount: status === 'joined' ? (guestRow?.sets_count ?? 0) : 0,
      volumeKg: status === 'joined' ? (guestRow?.volume_kg ?? 0) : 0,
      moves: status === 'joined' ? parseMovesArray(guestRow?.moves_json) : [],
      lastUpdated: guestRow?.created_at,
    });
  }

  return participants;
}

export function filterPendingWorkoutInvites<T extends LiveWorkoutRowLite>({
  myUserId,
  hostLiveRows,
  signalsByWorkoutId,
  activeRoomId,
}: {
  myUserId: string;
  hostLiveRows: readonly T[];
  signalsByWorkoutId: Record<string, readonly LiveSignalRecord[] | undefined>;
  activeRoomId?: string | null;
}): { workout: T; meta: LiveSessionMeta; roomId: string; cleanMoves: string[] }[] {
  const out: { workout: T; meta: LiveSessionMeta; roomId: string; cleanMoves: string[] }[] = [];
  for (const row of hostLiveRows) {
    if (row.author_id === myUserId) continue;
    const meta = decodeLiveSessionMeta(row.public_text);
    if (!meta || meta.role !== 'host') continue;
    if (!meta.invitedIds.includes(myUserId)) continue;

    const roomId = resolveLiveRoomId(row.id, meta);
    if (activeRoomId && roomId === activeRoomId) continue;

    const mySigs = (signalsByWorkoutId[row.id] ?? []).filter((s) => s.author_id === myUserId);
    const latest = mySigs.reduce<LiveSessionSignal | null>(
      (best, cur) => (!best || cur.signal.ts >= best.ts ? cur.signal : best),
      null,
    );
    if (latest && (latest.t === 'decline' || latest.t === 'leave' || latest.t === 'join')) {
      continue;
    }

    out.push({
      workout: row,
      meta,
      roomId,
      cleanMoves: extractCleanLiveMoves(row.moves_json),
    });
  }
  return out;
}

export function mergeAutoSyncedPartnerMoves({
  myUserId,
  currentMoves,
  participants,
  dismissedMoves = [],
}: {
  myUserId: string;
  currentMoves: readonly string[];
  participants: readonly LiveParticipantView[];
  dismissedMoves?: readonly string[];
}): { mergedMoves: string[]; addedMoves: { name: string; byName: string }[] } {
  const seen = new Set(currentMoves.map((m) => m.trim().toLowerCase()).filter(Boolean));
  const dismissed = new Set(dismissedMoves.map((m) => m.trim().toLowerCase()).filter(Boolean));
  const mergedMoves = [...currentMoves];
  const addedMoves: { name: string; byName: string }[] = [];

  for (const p of participants) {
    if (p.userId === myUserId) continue;
    if (p.status !== 'host' && p.status !== 'joined') continue;
    for (const mv of p.moves) {
      const clean = (mv.name ?? '').trim();
      if (!clean || clean.length > 96) continue;
      const low = clean.toLowerCase();
      if (seen.has(low) || dismissed.has(low)) continue;
      seen.add(low);
      mergedMoves.push(clean);
      addedMoves.push({ name: clean, byName: p.displayName || 'Parťák' });
    }
  }

  return { mergedMoves, addedMoves };
}
