import type { ExerciseMeta } from './recovery';

export type PlanScore = {
  overall: number;
  grade: 'Výborný' | 'Vyvážený' | 'K úpravě' | 'Základní';
  pushCount: number;
  pullCount: number;
  upperCount: number;
  lowerCount: number;
  coveragePct: number;
  coveredMuscles: string[];
  missingGroups: string[];
  estMinutes: number;
  axialLoad: 'nízká' | 'střední' | 'vysoká';
  hasDecompression: boolean;
  tips: string[];
};

const PUSH_MUSCLES = new Set(['chest', 'delts', 'triceps']);
const PULL_MUSCLES = new Set(['lats', 'upperBack', 'traps', 'biceps']);
const UPPER_MUSCLES = new Set(['chest', 'delts', 'triceps', 'biceps', 'lats', 'upperBack', 'traps', 'forearms']);
const LOWER_MUSCLES = new Set(['quads', 'hamstrings', 'glutes', 'calves', 'adductors']);
const CORE_GROUPS = ['chest', 'lats', 'upperBack', 'delts', 'quads', 'hamstrings', 'glutes', 'abs'] as const;

const AXIAL_HINTS = ['squat', 'deadlift', 'overhead press', 'bent-over barbell row'];
const DECOMP_HINTS = ['dead hang', 'plank', 'bird dog', 'hanging knee'];

function clamp(v: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(v)));
}

export function scoreWorkoutPlan(
  moves: readonly string[],
  catalog: readonly ExerciseMeta[],
): PlanScore {
  const byName = new Map(catalog.map((ex) => [ex.name.trim().toLowerCase(), ex] as const));
  const covered = new Set<string>();

  let pushCount = 0;
  let pullCount = 0;
  let upperCount = 0;
  let lowerCount = 0;
  let axialHits = 0;
  let hasDecompression = false;
  let chestDeltFrontCount = 0;

  for (const raw of moves) {
    const ex = byName.get(raw.trim().toLowerCase());
    const low = raw.trim().toLowerCase();
    if (DECOMP_HINTS.some((h) => low.includes(h))) hasDecompression = true;
    if (AXIAL_HINTS.some((h) => low.includes(h))) axialHits += 1;
    if (!ex) continue;

    for (const m of ex.primary) covered.add(m);
    for (const m of ex.secondary) covered.add(m);

    const hasPush = ex.primary.some((m) => PUSH_MUSCLES.has(m));
    const hasPull = ex.primary.some((m) => PULL_MUSCLES.has(m));
    const hasUpper = ex.primary.some((m) => UPPER_MUSCLES.has(m));
    const hasLower = ex.primary.some((m) => LOWER_MUSCLES.has(m));

    if (hasPush) pushCount += 1;
    if (hasPull) pullCount += 1;
    if (hasUpper) upperCount += 1;
    if (hasLower) lowerCount += 1;
    if (ex.primary.includes('chest') || ex.primary.includes('delts')) chestDeltFrontCount += 1;
  }

  const missingGroups: string[] = [];
  if (!covered.has('lats') && !covered.has('upperBack')) missingGroups.push('Záda');
  if (!covered.has('hamstrings') && !covered.has('glutes')) missingGroups.push('Zadní řetězec');
  if (!covered.has('quads')) missingGroups.push('Přední stehna');
  if (!covered.has('chest') && !covered.has('delts')) missingGroups.push('Tlak (prsa/ramena)');
  if (!covered.has('abs') && !covered.has('obliques')) missingGroups.push('Střed těla');

  const coreCovered = CORE_GROUPS.filter((g) => covered.has(g)).length;
  const coveragePct = clamp((coreCovered / CORE_GROUPS.length) * 100);

  // Push/pull balance score
  let ppScore = 100;
  if (pushCount + pullCount > 0) {
    const diff = Math.abs(pushCount - pullCount);
    ppScore = clamp(100 - diff * 18);
  } else if (moves.length > 0) {
    ppScore = 65;
  } else {
    ppScore = 0;
  }

  // Upper/lower balance (mild penalty only for very unbalanced full plans)
  let ulScore = 100;
  if (moves.length >= 4 && upperCount > 0 && lowerCount === 0) ulScore = 62;
  else if (moves.length >= 4 && lowerCount > 0 && upperCount === 0) ulScore = 68;
  else if (upperCount + lowerCount > 0) {
    const ratio = Math.min(upperCount, lowerCount) / Math.max(upperCount, lowerCount, 1);
    ulScore = clamp(55 + ratio * 45);
  } else if (moves.length === 0) {
    ulScore = 0;
  }

  const axialLoad: PlanScore['axialLoad'] =
    axialHits >= 3 ? 'vysoká' : axialHits >= 1 ? 'střední' : 'nízká';

  const decompBonus = hasDecompression ? 10 : axialLoad === 'vysoká' ? -10 : 0;
  const lengthScore =
    moves.length === 0 ? 0 : moves.length >= 4 && moves.length <= 8 ? 100 : moves.length < 4 ? 65 : 75;

  const overall =
    moves.length === 0
      ? 0
      : clamp(0.32 * coveragePct + 0.28 * ppScore + 0.2 * ulScore + 0.2 * lengthScore + decompBonus);

  const grade: PlanScore['grade'] =
    overall >= 82
      ? 'Výborný'
      : overall >= 65
        ? 'Vyvážený'
        : overall >= 45
          ? 'K úpravě'
          : 'Základní';

  const tips: string[] = [];
  if (moves.length === 0) {
    tips.push('Přidej alespoň 4 cviky pro automatické vyhodnocení vyváženosti.');
  } else {
    if (!covered.has('hamstrings') && !covered.has('glutes')) {
      tips.push('Chybí zadní řetězec — zvaž přidat Rumunský mrtvý tah.');
    }
    if (pushCount >= pullCount + 2) {
      tips.push('Převaha tlaků — přidej tahový cvik (shyby nebo přítahy na kladce).');
    } else if (pullCount >= pushCount + 2) {
      tips.push('Převaha tahů — vyvaž tlakovým cvikem (tlaky s jednoručkami nebo kliky).');
    }
    if (axialLoad === 'vysoká' && !hasDecompression) {
      tips.push('Vyšší axiální zátěž páteře — zařaď na konec Vis na hrazdě (Dead Hang).');
    }
    if (chestDeltFrontCount >= 4) {
      tips.push(`Vysoký překryv předních ramen a prsou (${chestDeltFrontCount} cviky).`);
    }
    if (moves.length > 8) {
      tips.push('Plán je delší — zvaž rozdělení na 2 kratší tréninky.');
    }
    if (tips.length === 0) {
      tips.push('Vyvážený poměr tlaků, tahů a pokrytí hlavních partií.');
    }
  }

  return {
    overall,
    grade,
    pushCount,
    pullCount,
    upperCount,
    lowerCount,
    coveragePct,
    coveredMuscles: Array.from(covered),
    missingGroups,
    estMinutes: moves.length === 0 ? 0 : Math.max(15, moves.length * 8),
    axialLoad,
    hasDecompression,
    tips: tips.slice(0, 3),
  };
}
