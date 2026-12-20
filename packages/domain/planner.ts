import type { Entry } from './index';
import type { ExerciseMeta, MuscleRecovery } from './recovery';

export type ExerciseSuggestion = {
  name: string;
  equipment: string;
  primary: readonly string[];
  reason: string;
  recoveryPct: number;
  kind: 'strength' | 'decompression';
};

const AXIAL_HINTS = ['squat', 'deadlift', 'overhead press', 'barbell row', 'bent-over'];
const DECOMPRESSION_HINTS = ['dead hang', 'plank', 'bird dog', 'hanging knee'];

function isAxial(name: string): boolean {
  const n = name.toLowerCase();
  return AXIAL_HINTS.some((h) => n.includes(h));
}

function isDecompression(name: string): boolean {
  const n = name.toLowerCase();
  return DECOMPRESSION_HINTS.some((h) => n.includes(h));
}

export function suggestExercisesForToday(
  catalog: readonly ExerciseMeta[],
  recovery: readonly MuscleRecovery[],
  all: readonly Entry[],
  day: string,
  limit = 6,
): ExerciseSuggestion[] {
  const recMap = new Map(recovery.map((m) => [m.id, m] as const));
  const byName = new Map(catalog.map((ex) => [ex.name.trim().toLowerCase(), ex] as const));

  const targetMs = Date.parse(day + 'T23:59:59Z');
  const sevenDaysMs = 7 * 86400000;
  const twoDaysMs = 2 * 86400000;
  const sets7d = new Map<string, number>();
  let recentAxialSets = 0;

  for (const e of all) {
    if (e.kind !== 'set' || e.day > day) continue;
    if (e.setType === 'warmup' || e.setType === 'cardio' || e.setType === 'timed') continue;
    const eMs = Date.parse(e.day + 'T12:00:00Z');
    const diff = targetMs - eMs;
    if (diff < 0 || diff > sevenDaysMs) continue;
    const ex = byName.get(e.name.trim().toLowerCase());
    if (!ex || ex.mode !== 'strength') continue;
    for (const m of ex.primary) sets7d.set(m, (sets7d.get(m) ?? 0) + 1);
    if (diff <= twoDaysMs && isAxial(ex.name)) recentAxialSets += 1;
  }

  const scored = catalog
    .filter((ex) => ex.mode === 'strength' && ex.primary.length > 0)
    .map((ex) => {
      const avgRec =
        ex.primary.reduce((acc, m) => acc + (recMap.get(m)?.pct ?? 100), 0) /
        ex.primary.length;
      const weeklySets = ex.primary.reduce((acc, m) => acc + (sets7d.get(m) ?? 0), 0);
      const secRec =
        ex.secondary.length > 0
          ? ex.secondary.reduce((acc, m) => acc + (recMap.get(m)?.pct ?? 100), 0) /
            ex.secondary.length
          : 100;

      let score = avgRec * 1.1 + secRec * 0.2 - weeklySets * 3.5;
      if (recentAxialSets >= 4 && isAxial(ex.name)) score -= 28;
      if (avgRec >= 80 && weeklySets === 0) score += 12;

      const reason =
        avgRec >= 85 && weeklySets === 0
          ? 'Čerstvá a za 7 dní nezatížená partie'
          : avgRec >= 80
            ? `Svaly připraveny (${Math.round(avgRec)} %)`
            : `Regeneruje (${Math.round(avgRec)} %) · lehčí varianta`;

      return {
        score,
        item: {
          name: ex.name,
          equipment: ex.equipment ?? 'Vlastní váha',
          primary: ex.primary,
          reason,
          recoveryPct: Math.round(avgRec),
          kind: 'strength' as const,
        },
      };
    })
    .sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name, 'cs'));

  const picked: ExerciseSuggestion[] = [];
  const usedMuscles = new Set<string>();

  // Reserve 1 slot for decompression / mobility if axial load was high
  const decomp = catalog.find((ex) => isDecompression(ex.name));
  const addDecomp = recentAxialSets >= 4 && Boolean(decomp);
  const strengthLimit = addDecomp ? Math.max(1, limit - 1) : limit;

  for (const s of scored) {
    if (picked.length >= strengthLimit) break;
    const primaryKey = s.item.primary[0];
    if (primaryKey && usedMuscles.has(primaryKey) && picked.length < strengthLimit) continue;
    picked.push(s.item);
    if (primaryKey) usedMuscles.add(primaryKey);
  }

  for (const s of scored) {
    if (picked.length >= strengthLimit) break;
    if (picked.some((p) => p.name === s.item.name)) continue;
    picked.push(s.item);
  }

  if (addDecomp && decomp) {
    picked.push({
      name: decomp.name,
      equipment: decomp.equipment ?? 'Hrazda / podložka',
      primary: decomp.primary,
      reason: 'Vyšší axiální zátěž — vhodné pro uvolnění a postoj',
      recoveryPct: 100,
      kind: 'decompression',
    });
  }

  return picked;
}
