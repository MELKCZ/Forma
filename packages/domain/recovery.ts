import type { Entry } from './index';

export type ExerciseMeta = {
  name: string;
  primary: readonly string[];
  secondary: readonly string[];
  mode: 'strength' | 'cardio' | 'timed';
  equipment?: string;
};

export type RecoveryStatus = 'fresh' | 'recovering' | 'fatigued';

export type MuscleRecovery = {
  id: string;
  pct: number;
  status: RecoveryStatus;
  hoursSinceLast: number | null;
  recentPrimarySets: number;
  recentSecondarySets: number;
};

export type RecoveryReport = {
  muscles: MuscleRecovery[];
  byId: Record<string, MuscleRecovery>;
  avgPct: number;
  sleepModifier: number;
  sleepHoursAvg: number | null;
};

export const ALL_MUSCLE_IDS: readonly string[] = [
  'chest',
  'delts',
  'biceps',
  'triceps',
  'forearms',
  'abs',
  'obliques',
  'traps',
  'lats',
  'upperBack',
  'lowerBack',
  'glutes',
  'quads',
  'hamstrings',
  'calves',
  'adductors',
];

const WINDOW_HOURS = 96;
const HALF_LIFE_HOURS = 26;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function calcMuscleRecovery(
  all: readonly Entry[],
  nowMs: number,
  catalog: readonly ExerciseMeta[],
): RecoveryReport {
  const byName = new Map(catalog.map((ex) => [ex.name.trim().toLowerCase(), ex] as const));

  // Recent sleep modifier (last 3 entries <= now)
  const sleepEntries = all
    .filter(
      (e) =>
        e.kind === 'sleep' &&
        typeof e.value === 'number' &&
        Number.isFinite(e.value) &&
        e.created <= nowMs &&
        nowMs - e.created <= 5 * 86400000,
    )
    .sort((a, b) => b.created - a.created)
    .slice(0, 3);

  const sleepHoursAvg =
    sleepEntries.length > 0
      ? Math.round(
          (sleepEntries.reduce((acc, e) => acc + (e.value ?? 0), 0) / sleepEntries.length) * 10,
        ) / 10
      : null;

  let sleepModifier = 1;
  if (sleepHoursAvg !== null) {
    if (sleepHoursAvg < 6) sleepModifier = 0.9;
    else if (sleepHoursAvg < 7) sleepModifier = 0.95;
    else if (sleepHoursAvg >= 8) sleepModifier = 1.08;
    else sleepModifier = 1.02;
  }

  const acc = new Map<
    string,
    { fatigue: number; lastHours: number | null; pri: number; sec: number }
  >();
  for (const id of ALL_MUSCLE_IDS) {
    acc.set(id, { fatigue: 0, lastHours: null, pri: 0, sec: 0 });
  }

  const applyLoad = (id: string, role: 'pri' | 'sec', hoursAgo: number, intensityMult: number) => {
    const slot = acc.get(id);
    if (!slot) return;
    const baseWeight = role === 'pri' ? 16 : 7.5;
    const effHalfLife = HALF_LIFE_HOURS / sleepModifier;
    const decay = Math.pow(0.5, hoursAgo / effHalfLife);
    slot.fatigue += baseWeight * intensityMult * decay;
    if (slot.lastHours === null || hoursAgo < slot.lastHours) slot.lastHours = hoursAgo;
    if (role === 'pri') slot.pri += 1;
    else slot.sec += 1;
  };

  for (const e of all) {
    if (e.kind !== 'set') continue;
    if (e.created > nowMs) continue;
    const hoursAgo = (nowMs - e.created) / 3600000;
    if (hoursAgo > WINDOW_HOURS || hoursAgo < 0) continue;

    const ex = byName.get(e.name.trim().toLowerCase());
    if (
      !ex ||
      e.setType === 'warmup' ||
      e.setType === 'cardio' ||
      e.setType === 'timed' ||
      ex.mode === 'cardio' ||
      ex.mode === 'timed'
    ) {
      continue;
    }

    const highIntensity =
      e.setType === 'failure' ||
      e.setType === 'drop' ||
      e.setType === 'negative' ||
      (typeof e.rpe === 'number' && e.rpe >= 9);
    const intensityMult = highIntensity ? 1.3 : 1.0;

    for (const id of ex.primary) applyLoad(id, 'pri', hoursAgo, intensityMult);
    for (const id of ex.secondary) applyLoad(id, 'sec', hoursAgo, intensityMult);
  }

  const muscles: MuscleRecovery[] = [];
  const byId: Record<string, MuscleRecovery> = {};
  let sumPct = 0;

  for (const id of ALL_MUSCLE_IDS) {
    const slot = acc.get(id)!;
    const pct = Math.round(clamp(100 - slot.fatigue, 0, 100));
    const status: RecoveryStatus =
      pct >= 80 ? 'fresh' : pct >= 50 ? 'recovering' : 'fatigued';
    const item: MuscleRecovery = {
      id,
      pct,
      status,
      hoursSinceLast: slot.lastHours === null ? null : Math.round(slot.lastHours),
      recentPrimarySets: slot.pri,
      recentSecondarySets: slot.sec,
    };
    muscles.push(item);
    byId[id] = item;
    sumPct += pct;
  }

  return {
    muscles,
    byId,
    avgPct: Math.round(sumPct / ALL_MUSCLE_IDS.length),
    sleepModifier,
    sleepHoursAvg,
  };
}
