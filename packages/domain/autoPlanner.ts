import type { Entry } from './index';
import type { DailyNutritionTargets, EquipmentAccess, UserProfileConfig } from './onboarding';
import type {
  IngId,
  PriceCfg,
  Recipe,
  calcPantryMatch,
  calcRecipeMetrics,
  recipeDietFitScore,
  recipeMatchesExclusions,
} from './recipes';
import type { MuscleRecovery } from './recovery';

export type PlannerExercise = {
  name: string;
  primary: string[];
  secondary: string[];
  equipment: string;
  mode: 'strength' | 'cardio' | 'timed';
};

export type GeneratedTemplate = {
  name: string;
  focus: string;
  moves: string[];
};

export type SlotChoiceDraft = {
  recipeId: string;
  mult: number;
};

export type GeneratedWeeklyPlan = {
  choices: Record<string, SlotChoiceDraft>;
  summary: {
    days: number;
    uniqueRecipes: number;
    avgDailyKcal: number;
    avgDailyProtein: number;
  };
  budgetStatus?: {
    budgetKc: number;
    estimatedWeeklyH: number;
    minFeasibleWeeklyH: number;
    fits: boolean;
  };
};

export type DailyCoaching = {
  mealSuggestion?: {
    recipe: Recipe;
    reason: string;
    kcal: number;
    protein: number;
  };
  workoutSuggestion: {
    headline: string;
    detail: string;
    freshMuscles: string[];
  };
  nutrientHint: {
    title: string;
    detail: string;
  };
};

function addDaysIso(iso: string, offset: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + offset));
  return dt.toISOString().slice(0, 10);
}

const SLOTS = ['b', 's', 'l', 'd'] as const;
const SLOT_WEIGHTS: Record<(typeof SLOTS)[number], number> = {
  b: 0.23,
  s: 0.15,
  l: 0.33,
  d: 0.29,
};

export function generateWeeklyMealPlan(
  profile: UserProfileConfig,
  targets: DailyNutritionTargets,
  recipes: readonly Recipe[],
  stock: Partial<Record<IngId, number>>,
  startDay: string,
  prices: Partial<Record<IngId, PriceCfg>>,
  helpers: {
    calcMetrics: typeof calcRecipeMetrics;
    calcPantry: typeof calcPantryMatch;
    calcDietFit: typeof recipeDietFitScore;
    matchesExclusions: typeof recipeMatchesExclusions;
  },
  opts?: { weeklyBudgetKc?: number },
): GeneratedWeeklyPlan {
  const allowed = recipes.filter((r) => helpers.matchesExclusions(r, profile.exclusions));
  const pool = allowed.length >= 4 ? allowed : [...recipes];

  const effectiveWeeklyBudgetKc =
    opts?.weeklyBudgetKc && opts.weeklyBudgetKc > 0
      ? opts.weeklyBudgetKc
      : profile.dailyBudgetKc
        ? profile.dailyBudgetKc * 7
        : null;
  const maxMealCostH =
    effectiveWeeklyBudgetKc !== null
      ? Math.round((effectiveWeeklyBudgetKc / 28) * 100)
      : null;

  const isBreakfast = (r: Recipe) =>
    r.tags.includes('snídaně') ||
    r.tags.includes('bez vaření') ||
    r.category === 'eggs' ||
    r.category === 'dairy' ||
    r.category === 'fruit';

  const isSnack = (r: Recipe) =>
    r.tags.includes('bez vaření') ||
    r.tags.includes('rychlé') ||
    r.category === 'dairy' ||
    r.category === 'fruit' ||
    r.mins <= 10;

  const breakfastPool = pool.filter(isBreakfast);
  const snackPool = pool.filter(isSnack);
  const mainPool = pool.filter((r) => r.category === 'beef' || r.category === 'poultry' || r.category === 'fish');
  const bCandidates = breakfastPool.length >= 2 ? breakfastPool : pool;
  const sCandidates = snackPool.length >= 2 ? snackPool : bCandidates;
  const mCandidates = mainPool.length >= 3 ? mainPool : pool;

  const slotTargetKcal = (slot: (typeof SLOTS)[number]): number =>
    Math.max(slot === 's' ? 220 : 380, Math.round(targets.kcal * SLOT_WEIGHTS[slot]));

  const pickMult = (r: Recipe, slot: (typeof SLOTS)[number] = 'l'): number => {
    const base = helpers.calcMetrics(r, 1, prices);
    if (base.totKcal <= 0) return 1;
    const ideal = slotTargetKcal(slot) / base.totKcal;
    if (ideal >= 1.75) return 2;
    if (ideal >= 1.25) return 1.5;
    if (ideal <= 0.68 && (targets.deficitAllowed || slot === 's')) return 0.5;
    return 1;
  };

  const scoreCandidate = (
    r: Recipe,
    slot: (typeof SLOTS)[number],
    usageCount: Map<string, number>,
    prevDayIds: Set<string>,
    sameDayIds: Set<string>,
  ): number => {
    const mult = pickMult(r, slot);
    const calc = helpers.calcMetrics(r, mult, prices);
    const pantry = helpers.calcPantry(r, mult, stock);
    let score = helpers.calcDietFit(r, profile.dietId) * 2.2;

    // Favorite ingredients boost
    for (const [ingId] of r.items) {
      if (profile.favoriteIngIds.includes(ingId)) score += 12;
    }

    // Prep time & budget fit
    if (r.mins <= profile.maxPrepMins) score += 8;
    else score -= (r.mins - profile.maxPrepMins) * 0.8;

    const slotBudgetH =
      effectiveWeeklyBudgetKc !== null
        ? Math.round((effectiveWeeklyBudgetKc / 7) * SLOT_WEIGHTS[slot] * 100)
        : maxMealCostH;

    if (slotBudgetH !== null && calc.costH !== null) {
      if (calc.costH <= slotBudgetH) score += opts?.weeklyBudgetKc ? 22 : 10;
      else {
        const penaltyScale = opts?.weeklyBudgetKc ? 0.95 : 0.4;
        score -= Math.min(opts?.weeklyBudgetKc ? 60 : 25, ((calc.costH - slotBudgetH) / 100) * penaltyScale);
      }
    }

    // Pantry match
    score += pantry.coveragePct * 0.14;

    // Variety penalties
    const used = usageCount.get(r.id) ?? 0;
    score -= used * 16;
    if (prevDayIds.has(r.id)) score -= 24;
    if (sameDayIds.has(r.id)) score -= 60;

    // Slight protein density preference
    score += Math.min(18, calc.totP * 0.28);

    // Avoid daily liver (vitamin A safety)
    if (r.items.some(([id]) => id === 'liver') && used >= 1) score -= 90;

    return score;
  };

  const choices: Record<string, SlotChoiceDraft> = {};
  const usageCount = new Map<string, number>();
  let prevDayIds = new Set<string>();
  let totalKcal = 0;
  let totalProt = 0;

  for (let d = 0; d < 7; d++) {
    const iso = addDaysIso(startDay, d);
    const sameDayIds = new Set<string>();

    for (let sIdx = 0; sIdx < SLOTS.length; sIdx++) {
      const slot = SLOTS[sIdx];
      const slotKey = `${iso}:${slot}`;
      const list = slot === 'b' ? bCandidates : slot === 's' ? sCandidates : mCandidates;
      let best = list[0];
      let bestScore = -Infinity;

      for (const cand of list) {
        const sc = scoreCandidate(cand, slot, usageCount, prevDayIds, sameDayIds);
        if (sc > bestScore) {
          bestScore = sc;
          best = cand;
        }
      }

      const mult = pickMult(best, slot);
      const calc = helpers.calcMetrics(best, mult, prices);
      choices[slotKey] = { recipeId: best.id, mult };
      usageCount.set(best.id, (usageCount.get(best.id) ?? 0) + 1);
      sameDayIds.add(best.id);
      totalKcal += calc.totKcal;
      totalProt += calc.totP;
    }

    prevDayIds = sameDayIds;
  }

  const slotRecipeCostH = (r: Recipe, mult: number): number => {
    const c = helpers.calcMetrics(r, mult, prices);
    return c.costH ?? 0;
  };
  const recipeById = new Map(pool.map((r) => [r.id, r]));

  const calcPlanCostH = (map: Record<string, SlotChoiceDraft>): number => {
    let sum = 0;
    for (const ch of Object.values(map)) {
      const r = recipeById.get(ch.recipeId);
      if (r) sum += slotRecipeCostH(r, ch.mult);
    }
    return Math.round(sum);
  };

  let budgetStatus: GeneratedWeeklyPlan['budgetStatus'];
  if (opts?.weeklyBudgetKc && opts.weeklyBudgetKc > 0) {
    const budgetH = Math.round(opts.weeklyBudgetKc * 100);
    const cheapestBreakfast = [...bCandidates].sort(
      (a, b) => slotRecipeCostH(a, pickMult(a, 'b')) - slotRecipeCostH(b, pickMult(b, 'b')),
    )[0];
    const cheapestSnack = [...sCandidates].sort(
      (a, b) => slotRecipeCostH(a, pickMult(a, 's')) - slotRecipeCostH(b, pickMult(b, 's')),
    )[0];
    const cheapestMain = [...mCandidates].sort(
      (a, b) => slotRecipeCostH(a, pickMult(a, 'l')) - slotRecipeCostH(b, pickMult(b, 'l')),
    )[0];
    const minFeasibleWeeklyH = Math.round(
      7 * slotRecipeCostH(cheapestBreakfast, pickMult(cheapestBreakfast, 'b')) +
        7 * slotRecipeCostH(cheapestSnack, pickMult(cheapestSnack, 's')) +
        14 * slotRecipeCostH(cheapestMain, pickMult(cheapestMain, 'l')),
    );

    // Greedy swap pass: replace highest-cost slots with cheaper allowed alternatives
    // until estimated weekly cost fits within the user's budget (or no cheaper option exists).
    for (let iter = 0; iter < 56; iter++) {
      const currentH = calcPlanCostH(choices);
      if (currentH <= budgetH) break;
      let bestSwap: { key: string; recipeId: string; mult: number; saveH: number } | null = null;
      for (const [key, ch] of Object.entries(choices)) {
        const curRec = recipeById.get(ch.recipeId);
        if (!curRec) continue;
        const curCost = slotRecipeCostH(curRec, ch.mult);
        const slot: (typeof SLOTS)[number] = key.endsWith(':b')
          ? 'b'
          : key.endsWith(':s')
            ? 's'
            : key.endsWith(':d')
              ? 'd'
              : 'l';
        const list = slot === 'b' ? bCandidates : slot === 's' ? sCandidates : mCandidates;
        for (const cand of list) {
          const candMult = pickMult(cand, slot);
          const candCost = slotRecipeCostH(cand, candMult);
          const saveH = curCost - candCost;
          if (saveH > 50 && (!bestSwap || saveH > bestSwap.saveH)) {
            bestSwap = { key, recipeId: cand.id, mult: candMult, saveH };
          }
        }
      }
      if (!bestSwap) break;
      choices[bestSwap.key] = { recipeId: bestSwap.recipeId, mult: bestSwap.mult };
    }

    // Recompute summary totals after potential budget swaps
    totalKcal = 0;
    totalProt = 0;
    usageCount.clear();
    for (const ch of Object.values(choices)) {
      const r = recipeById.get(ch.recipeId);
      if (!r) continue;
      const calc = helpers.calcMetrics(r, ch.mult, prices);
      totalKcal += calc.totKcal;
      totalProt += calc.totP;
      usageCount.set(r.id, (usageCount.get(r.id) ?? 0) + 1);
    }

    const finalH = calcPlanCostH(choices);
    budgetStatus = {
      budgetKc: opts.weeklyBudgetKc,
      estimatedWeeklyH: finalH,
      minFeasibleWeeklyH,
      fits: finalH <= budgetH,
    };
  }

  return {
    choices,
    summary: {
      days: 7,
      uniqueRecipes: usageCount.size,
      avgDailyKcal: Math.round(totalKcal / 7),
      avgDailyProtein: Math.round((totalProt / 7) * 10) / 10,
    },
    budgetStatus,
  };
}

function allowedByEquipment(equipment: string, access: EquipmentAccess): boolean {
  const eq = equipment.toLowerCase();
  if (access === 'full_gym') return true;
  if (access === 'dumbbells_home') {
    return (
      eq.includes('jednoruč') ||
      eq.includes('vlastní') ||
      eq.includes('hrazda') ||
      eq.includes('lavice') ||
      eq.includes('bradla')
    );
  }
  return eq.includes('vlastní') || eq.includes('hrazda') || eq.includes('bradla');
}

const PREFERRED_A: readonly string[] = [
  'Bench Press',
  'Pull-Up',
  'Barbell Overhead Press',
  'Bent-Over Barbell Row',
  'Barbell Back Squat',
  'Barbell Romanian Deadlift',
  'Conventional Deadlift',
  'EZ-Bar Curl',
  'Close-Grip Bench Press',
  'Standing Barbell Calf Raise',
  'Forearm Plank',
  'Dead Hang',
];

const PREFERRED_B: readonly string[] = [
  'Incline Dumbbell Press',
  'Machine Chest Press',
  'Cable Fly',
  'Chest Dip',
  'Seated Cable Row',
  'One-Arm Dumbbell Row',
  'Lat Pulldown',
  'Cable Face Pull',
  'Dumbbell Lateral Raise',
  'Dumbbell Hammer Curl',
  'Rope Triceps Pushdown',
  'Leg Press',
  'Dumbbell Bulgarian Split Squat',
  'Dumbbell Lunge',
  'Lying Leg Curl',
  'Dumbbell Romanian Deadlift',
  'Barbell Hip Thrust',
  'Standing Machine Calf Raise',
  'Side Plank',
];

function equipmentRank(ex: PlannerExercise, variant: 'A' | 'B'): number {
  const eq = ex.equipment.toLowerCase();
  if (variant === 'A') {
    if (PREFERRED_A.includes(ex.name)) return 5;
    if (PREFERRED_B.includes(ex.name)) return 1;
    if (eq.includes('velká') || eq.includes('činka') || eq.includes('hrazda')) return 3;
    return 2;
  }
  if (PREFERRED_B.includes(ex.name)) return 5;
  if (PREFERRED_A.includes(ex.name)) return 1;
  if (eq.includes('jednoruč') || eq.includes('kladka') || eq.includes('stroj') || eq.includes('bradla')) return 3;
  return 2;
}

function pickExercises(
  pool: readonly PlannerExercise[],
  targetGroups: readonly string[][],
  priorityMuscles: readonly string[],
  usedAcrossSplit: Set<string>,
  maxCount: number,
  postureFocus: boolean,
  variant: 'A' | 'B',
): string[] {
  const chosen: string[] = [];
  const sessionUsed = new Set<string>();

  for (const musclesWanted of targetGroups) {
    if (chosen.length >= maxCount) break;
    const matching = pool.filter(
      (ex) => !sessionUsed.has(ex.name) && ex.primary.some((m) => musclesWanted.includes(m)),
    );
    const freshPool = matching.filter((ex) => !usedAcrossSplit.has(ex.name));
    const candidates = (freshPool.length > 0 ? freshPool : matching).sort((a, b) => {
      const aUnused = usedAcrossSplit.has(a.name) ? 0 : 1;
      const bUnused = usedAcrossSplit.has(b.name) ? 0 : 1;
      if (bUnused !== aUnused) return bUnused - aUnused;
      const aEq = equipmentRank(a, variant);
      const bEq = equipmentRank(b, variant);
      if (bEq !== aEq) return bEq - aEq;
      const aPrio = a.primary.filter((m) => priorityMuscles.includes(m)).length;
      const bPrio = b.primary.filter((m) => priorityMuscles.includes(m)).length;
      if (bPrio !== aPrio) return bPrio - aPrio;
      return b.primary.length + b.secondary.length - (a.primary.length + a.secondary.length);
    });
    const pick = candidates[0];
    if (pick) {
      chosen.push(pick.name);
      sessionUsed.add(pick.name);
      usedAcrossSplit.add(pick.name);
    }
  }

  if (postureFocus && chosen.length < maxCount) {
    for (const bonus of variant === 'A' ? ['Dead Hang', 'Forearm Plank', 'Back Extension'] : ['Cable Face Pull', 'Side Plank', 'Dead Hang']) {
      if (chosen.length >= maxCount) break;
      const found = pool.find((ex) => ex.name === bonus && !sessionUsed.has(ex.name));
      if (found) {
        chosen.push(found.name);
        sessionUsed.add(found.name);
        usedAcrossSplit.add(found.name);
      }
    }
  }

  return chosen;
}

export function generateWorkoutSplit(
  profile: UserProfileConfig,
  catalog: readonly PlannerExercise[],
): GeneratedTemplate[] {
  const filtered = catalog.filter((ex) => allowedByEquipment(ex.equipment, profile.equipment));
  const pool = filtered.length >= 6 ? filtered : catalog;
  const days = Math.max(2, Math.min(6, profile.trainingDaysPerWeek));
  const ageModCap =
    (profile.ageYears !== undefined && (profile.ageYears < 18 || profile.ageYears >= 50))
      ? 5
      : 7;
  const perDay =
    profile.experience === 'beginner'
      ? Math.min(5, Math.max(4, Math.floor(profile.sessionMinutes / 11)))
      : Math.min(ageModCap, Math.max(5, Math.floor(profile.sessionMinutes / 9)));
  const postureFocus =
    profile.goal === 'posture_mobility' ||
    (profile.ageYears !== undefined && (profile.ageYears < 18 || profile.ageYears >= 50));

  const specs: { name: string; focus: string; groups: string[][] }[] =
    days === 2
      ? [
          {
            name: 'Celé tělo A',
            focus: 'Základní silový plán · přední i zadní řetězec',
            groups: [['quads', 'glutes'], ['chest'], ['lats', 'upperBack'], ['delts'], ['hamstrings'], ['abs', 'forearms']],
          },
          {
            name: 'Celé tělo B',
            focus: 'Vyvážený objem · tah, držení těla a střed',
            groups: [['hamstrings', 'glutes'], ['lats'], ['chest', 'triceps'], ['upperBack', 'delts'], ['quads'], ['obliques', 'abs']],
          },
        ]
      : days === 3
        ? [
            {
              name: 'Push · Tlak',
              focus: 'Prsa, ramena, triceps a stabilita středu',
              groups: [['chest'], ['delts'], ['chest'], ['triceps'], ['delts'], ['abs']],
            },
            {
              name: 'Pull · Tah & Držení',
              focus: 'Záda, lopatky, biceps a dekomprese páteře',
              groups: [['lats'], ['upperBack'], ['lats', 'upperBack'], ['delts', 'upperBack'], ['biceps'], ['forearms', 'lowerBack']],
            },
            {
              name: 'Nohy & Střed těla',
              focus: 'Stehna, hýždě, lýtka a pevné jádro',
              groups: [['quads'], ['hamstrings'], ['glutes'], ['quads', 'glutes'], ['calves'], ['abs']],
            },
          ]
        : days === 4
          ? [
              {
                name: 'Horní tělo A',
                focus: 'Tlak & tah · rovnováha hrudníku a zad',
                groups: [['chest'], ['lats'], ['delts'], ['upperBack'], ['triceps'], ['biceps']],
              },
              {
                name: 'Dolní tělo A',
                focus: 'Dřepové vzory, hýždě a stabilizace páteře',
                groups: [['quads'], ['hamstrings'], ['glutes'], ['quads', 'adductors'], ['calves'], ['abs']],
              },
              {
                name: 'Horní tělo B',
                focus: 'Šířka zad, zadní ramena a dekomprese',
                groups: [['lats', 'upperBack'], ['chest'], ['upperBack', 'delts'], ['delts'], ['biceps'], ['forearms']],
              },
              {
                name: 'Dolní tělo B',
                focus: 'Zadní řetězec, mobilita kyčlí a jádro',
                groups: [['hamstrings', 'glutes'], ['quads'], ['lowerBack', 'glutes'], ['hamstrings'], ['calves'], ['obliques', 'abs']],
              },
            ]
          : days === 5
            ? [
                {
                  name: 'Push · Tlak',
                  focus: 'Prsa, ramena a triceps',
                  groups: [['chest'], ['delts'], ['chest'], ['triceps'], ['delts'], ['abs']],
                },
                {
                  name: 'Pull · Tah',
                  focus: 'Široký zádový, horní záda a biceps',
                  groups: [['lats'], ['upperBack'], ['lats'], ['delts', 'upperBack'], ['biceps'], ['forearms']],
                },
                {
                  name: 'Nohy · Síla',
                  focus: 'Přední a zadní stehna, hýždě, lýtka',
                  groups: [['quads'], ['hamstrings'], ['glutes'], ['quads'], ['calves'], ['abs']],
                },
                {
                  name: 'Horní tělo · Rovnováha',
                  focus: 'Držení těla, ramena a paže',
                  groups: [['upperBack'], ['chest'], ['lats'], ['delts'], ['biceps'], ['triceps']],
                },
                {
                  name: 'Dolní tělo & Mobilita',
                  focus: 'Zadní řetězec, střed těla a dekomprese',
                  groups: [['hamstrings', 'glutes'], ['quads', 'glutes'], ['lowerBack'], ['abs'], ['obliques'], ['forearms']],
                },
              ]
            : [
                {
                  name: 'Push A',
                  focus: 'Prsa a silové tlaky',
                  groups: [['chest'], ['delts'], ['chest'], ['triceps'], ['delts'], ['abs']],
                },
                {
                  name: 'Pull A',
                  focus: 'Svislý a vodorovný tah zad',
                  groups: [['lats'], ['upperBack'], ['lats'], ['biceps'], ['upperBack', 'delts'], ['forearms']],
                },
                {
                  name: 'Nohy A',
                  focus: 'Přední stehna a hýždě',
                  groups: [['quads'], ['glutes'], ['hamstrings'], ['quads'], ['calves'], ['abs']],
                },
                {
                  name: 'Push B',
                  focus: 'Ramena, šikmý tlak a triceps',
                  groups: [['delts'], ['chest'], ['chest', 'triceps'], ['delts'], ['triceps'], ['obliques']],
                },
                {
                  name: 'Pull B',
                  focus: 'Lopatky, držení těla a paže',
                  groups: [['upperBack'], ['lats'], ['lowerBack'], ['delts', 'upperBack'], ['biceps'], ['forearms']],
                },
                {
                  name: 'Nohy B & Střed',
                  focus: 'Zadní řetězec, lýtka a jádro',
                  groups: [['hamstrings'], ['glutes'], ['quads'], ['adductors', 'hamstrings'], ['calves'], ['abs']],
                },
              ];

  const usedAcrossSplit = new Set<string>();
  return specs.map((spec, idx) => {
    const variant: 'A' | 'B' =
      /\bB\b/i.test(spec.name) || idx % 2 === 1 ? 'B' : 'A';
    const moves = pickExercises(
      pool,
      spec.groups,
      profile.priorityMuscles,
      usedAcrossSplit,
      perDay,
      postureFocus,
      variant,
    );
    return { name: spec.name, focus: spec.focus, moves };
  });
}

const MUSCLE_NAMES_CS: Record<string, string> = {
  chest: 'prsa',
  delts: 'ramena',
  biceps: 'biceps',
  triceps: 'triceps',
  forearms: 'předloktí',
  abs: 'břicho',
  obliques: 'šikmé břišní',
  traps: 'trapézy',
  lats: 'široký zádový',
  upperBack: 'horní záda',
  lowerBack: 'spodní záda',
  glutes: 'hýždě',
  quads: 'přední stehna',
  hamstrings: 'zadní stehna',
  calves: 'lýtka',
  adductors: 'adduktory',
};

export function getDailyCoaching(
  profile: UserProfileConfig,
  targets: DailyNutritionTargets,
  todayEntries: readonly Entry[],
  recoveryMuscles: readonly MuscleRecovery[],
  recipes: readonly Recipe[],
  stock: Partial<Record<IngId, number>>,
  helpers: {
    calcMetrics: typeof calcRecipeMetrics;
    calcPantry: typeof calcPantryMatch;
    calcDietFit: typeof recipeDietFitScore;
    matchesExclusions: typeof recipeMatchesExclusions;
  },
): DailyCoaching {
  let eatenKcal = 0;
  let eatenProt = 0;
  let eatenCa = 0;
  let foodCount = 0;

  for (const e of todayEntries) {
    if (e.kind !== 'food') continue;
    foodCount++;
    if (typeof e.qty === 'number' && e.qty > 0) {
      if (typeof e.kcal === 'number') eatenKcal += (e.kcal * e.qty) / 100;
      if (typeof e.protein === 'number') eatenProt += (e.protein * e.qty) / 100;
      if (typeof e.calcium === 'number') eatenCa += (e.calcium * e.qty) / 100;
    }
  }

  const remProt = Math.max(0, targets.proteinG - eatenProt);
  const remKcal = Math.max(0, targets.kcal - eatenKcal);
  const pool = recipes.filter((r) => helpers.matchesExclusions(r, profile.exclusions));
  const candidates = pool.length > 0 ? pool : recipes;

  let bestMeal: DailyCoaching['mealSuggestion'];
  let bestScore = -Infinity;
  for (const r of candidates) {
    const calc = helpers.calcMetrics(r, 1, {});
    const pantry = helpers.calcPantry(r, 1, stock);
    let s = helpers.calcDietFit(r, profile.dietId) * 2;
    if (r.mins <= profile.maxPrepMins) s += 8;
    s += pantry.coveragePct * 0.2;
    if (remProt > 25) s += Math.min(25, calc.totP * 0.45);
    if (remKcal > 250) {
      s -= Math.abs(calc.totKcal - Math.min(remKcal, 750)) * 0.025;
    }
    for (const [ingId] of r.items) {
      if (profile.favoriteIngIds.includes(ingId)) s += 10;
    }
    if (s > bestScore) {
      bestScore = s;
      const reason = pantry.canCookNow
        ? 'Máš 100 % surovin ve spíži'
        : remProt > 30
          ? `Doplní ${Math.round(calc.totP)} g bílkovin · hotovo za ${r.mins} min`
          : `Skvěle sedí tvému stylu · ${r.mins} min`;
      bestMeal = { recipe: r, reason, kcal: calc.totKcal, protein: calc.totP };
    }
  }

  const fresh = recoveryMuscles
    .filter((m) => m.status === 'fresh')
    .sort((a, b) => {
      const aPrio = profile.priorityMuscles.includes(a.id) ? 1 : 0;
      const bPrio = profile.priorityMuscles.includes(b.id) ? 1 : 0;
      if (bPrio !== aPrio) return bPrio - aPrio;
      return b.pct - a.pct;
    })
    .slice(0, 3);

  const fatigued = recoveryMuscles.filter((m) => m.status === 'fatigued');
  const freshNames = fresh.map((m) => MUSCLE_NAMES_CS[m.id] ?? m.id);

  const workoutSuggestion: DailyCoaching['workoutSuggestion'] =
    fatigued.length >= 6
      ? {
          headline: 'Lehká mobilita a dekomprese',
          detail: 'Více svalových skupin ještě regeneruje — dnes zvaž vis na hrazdě, chůzi nebo spánek.',
          freshMuscles: freshNames,
        }
      : freshNames.length > 0
        ? {
            headline: `Čerstvé partie: ${freshNames.join(', ')}`,
            detail: 'Ideální čas zaměřit dnešní trénink na zregenerované svaly.',
            freshMuscles: freshNames,
          }
        : {
            headline: 'Vyvážený silový trénink',
            detail: 'Všechny hlavní partie jsou připravené k tréninku podle tvého plánu.',
            freshMuscles: [],
          };

  const nutrientHint: DailyCoaching['nutrientHint'] =
    foodCount === 0
      ? {
          title: 'Začni s bílkovinami a vápníkem',
          detail: `Denní orientační cíl: ${targets.proteinG} g bílkovin a ${targets.calciumMg} mg vápníku.`,
        }
      : eatenCa < targets.calciumMg * 0.55
        ? {
            title: 'Doplň vápník',
            detail: `Zatím máš ${Math.round(eatenCa)} / ${targets.calciumMg} mg — pomůže tvaroh, tvrdý sýr nebo kefír.`,
          }
        : remProt > 35
          ? {
              title: `Zbývá ~${Math.round(remProt)} g bílkovin`,
              detail: 'Přidej kvalitní zdroj bílkovin (maso, vejce, rybu nebo tvaroh).',
            }
          : {
              title: 'Skvělý denní základ',
              detail: 'Hlavní živiny jsou dobře rozložené — nezapomeň na hydrataci a spánek.',
            };

  return { mealSuggestion: bestMeal, workoutSuggestion, nutrientHint };
}
