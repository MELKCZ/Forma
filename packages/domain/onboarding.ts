import type { DietId } from './diets';
import type { IngId } from './recipes';

export type AgeGroup = 'adult_18_plus' | 'minor_under_18' | 'unspecified';
export type BiologicalSex = 'male' | 'female' | 'unspecified';
export type PrimaryGoal =
  | 'strength_hypertrophy'
  | 'posture_mobility'
  | 'nutrition_energy'
  | 'recomposition';
export type ExclusionFlag =
  | 'no_dairy'
  | 'no_fish'
  | 'no_organ'
  | 'no_pork'
  | 'avoid_seed_oils';
export type ExperienceLevel = 'beginner' | 'intermediate' | 'advanced';
export type EquipmentAccess = 'full_gym' | 'dumbbells_home' | 'bodyweight_bar';

export type UserProfileConfig = {
  v: 1;
  completed: boolean;
  completedAt?: number;
  displayName: string;
  handle: string;
  ageYears?: number;
  ageGroup: AgeGroup;
  sex: BiologicalSex;
  heightCm?: number;
  weightKg?: number;
  sleepHoursGoal: number;
  goal: PrimaryGoal;
  dietId: DietId;
  favoriteIngIds: IngId[];
  exclusions: ExclusionFlag[];
  maxPrepMins: number;
  dailyBudgetKc?: number;
  experience: ExperienceLevel;
  trainingDaysPerWeek: number;
  sessionMinutes: number;
  equipment: EquipmentAccess;
  priorityMuscles: string[];
};

export const ONBOARDING_NAME = 'Profil & Onboarding v1';

const VALID_DIETS: readonly DietId[] = [
  'primal',
  'ray_peat',
  'carnivore',
  'mediterranean',
  'athletic',
  'low_carb',
  'flexible',
];

const VALID_EXCLUSIONS: readonly ExclusionFlag[] = [
  'no_dairy',
  'no_fish',
  'no_organ',
  'no_pork',
  'avoid_seed_oils',
];

const VALID_MUSCLES = new Set([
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
]);

export const DEFAULT_USER_PROFILE: UserProfileConfig = {
  v: 1,
  completed: false,
  displayName: '',
  handle: '',
  ageYears: undefined,
  ageGroup: 'unspecified',
  sex: 'unspecified',
  sleepHoursGoal: 8,
  goal: 'strength_hypertrophy',
  dietId: 'primal',
  favoriteIngIds: [],
  exclusions: ['avoid_seed_oils'],
  maxPrepMins: 20,
  experience: 'intermediate',
  trainingDaysPerWeek: 4,
  sessionMinutes: 55,
  equipment: 'full_gym',
  priorityMuscles: ['upperBack', 'lats', 'glutes'],
};

function pickEnum<T extends string>(val: unknown, allowed: readonly T[], fallback: T): T {
  return typeof val === 'string' && (allowed as readonly string[]).includes(val)
    ? (val as T)
    : fallback;
}

function clampNum(val: unknown, min: number, max: number): number | undefined {
  if (typeof val !== 'number' || !Number.isFinite(val)) return undefined;
  if (val < min || val > max) return undefined;
  return Math.round(val * 10) / 10;
}

export function deriveAgeGroup(ageYears?: number, fallback: AgeGroup = 'unspecified'): AgeGroup {
  if (typeof ageYears === 'number' && Number.isFinite(ageYears) && ageYears >= 10 && ageYears <= 99) {
    return ageYears >= 18 ? 'adult_18_plus' : 'minor_under_18';
  }
  return fallback;
}

export function normalizeUserProfile(
  raw?: Partial<UserProfileConfig> | Record<string, unknown>,
): UserProfileConfig {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const exclusions = Array.isArray(o.exclusions)
    ? o.exclusions.filter((x): x is ExclusionFlag =>
        typeof x === 'string' && (VALID_EXCLUSIONS as readonly string[]).includes(x),
      )
    : DEFAULT_USER_PROFILE.exclusions;

  const favoriteIngIds = Array.isArray(o.favoriteIngIds)
    ? (o.favoriteIngIds.filter((x): x is IngId => typeof x === 'string' && x.length > 0).slice(0, 12) as IngId[])
    : [];

  const priorityMuscles = Array.isArray(o.priorityMuscles)
    ? o.priorityMuscles.filter((x): x is string => typeof x === 'string' && VALID_MUSCLES.has(x)).slice(0, 16)
    : DEFAULT_USER_PROFILE.priorityMuscles;

  const rawDays = typeof o.trainingDaysPerWeek === 'number' ? Math.round(o.trainingDaysPerWeek) : 4;
  const trainingDaysPerWeek = Math.max(2, Math.min(6, Number.isFinite(rawDays) ? rawDays : 4));

  const rawMins = typeof o.sessionMinutes === 'number' ? Math.round(o.sessionMinutes) : 55;
  const sessionMinutes = Math.max(25, Math.min(120, Number.isFinite(rawMins) ? rawMins : 55));

  const rawPrep = typeof o.maxPrepMins === 'number' ? Math.round(o.maxPrepMins) : 20;
  const maxPrepMins = Math.max(5, Math.min(60, Number.isFinite(rawPrep) ? rawPrep : 20));

  const rawSleep = typeof o.sleepHoursGoal === 'number' ? o.sleepHoursGoal : 8;
  const sleepHoursGoal =
    Number.isFinite(rawSleep) && rawSleep >= 5 && rawSleep <= 12
      ? Math.round(rawSleep * 2) / 2
      : 8;

  const rawAge = typeof o.ageYears === 'number' && Number.isFinite(o.ageYears) ? Math.round(o.ageYears) : undefined;
  const ageYears = rawAge !== undefined && rawAge >= 10 && rawAge <= 99 ? rawAge : undefined;
  const fallbackGroup = pickEnum(o.ageGroup, ['adult_18_plus', 'minor_under_18', 'unspecified'] as const, 'unspecified');
  const ageGroup = deriveAgeGroup(ageYears, fallbackGroup);

  return {
    v: 1,
    completed: Boolean(o.completed),
    completedAt: typeof o.completedAt === 'number' && Number.isFinite(o.completedAt) ? o.completedAt : undefined,
    displayName: typeof o.displayName === 'string' ? o.displayName.trim().slice(0, 48) : '',
    handle:
      typeof o.handle === 'string'
        ? o.handle.trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24)
        : '',
    ageYears,
    ageGroup,
    sex: pickEnum(o.sex, ['male', 'female', 'unspecified'] as const, 'unspecified'),
    heightCm: clampNum(o.heightCm, 100, 240),
    weightKg: clampNum(o.weightKg, 25, 250),
    sleepHoursGoal,
    goal: pickEnum(
      o.goal,
      ['strength_hypertrophy', 'posture_mobility', 'nutrition_energy', 'recomposition'] as const,
      'strength_hypertrophy',
    ),
    dietId: pickEnum(o.dietId, VALID_DIETS, 'primal'),
    favoriteIngIds,
    exclusions,
    maxPrepMins,
    dailyBudgetKc: clampNum(o.dailyBudgetKc, 50, 2000),
    experience: pickEnum(o.experience, ['beginner', 'intermediate', 'advanced'] as const, 'intermediate'),
    trainingDaysPerWeek,
    sessionMinutes,
    equipment: pickEnum(o.equipment, ['full_gym', 'dumbbells_home', 'bodyweight_bar'] as const, 'full_gym'),
    priorityMuscles,
  };
}

export function parseUserProfile(raw?: string): UserProfileConfig {
  if (!raw) return DEFAULT_USER_PROFILE;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return DEFAULT_USER_PROFILE;
    return normalizeUserProfile(parsed as Record<string, unknown>);
  } catch {
    return DEFAULT_USER_PROFILE;
  }
}

export function serializeUserProfile(profile: UserProfileConfig): string {
  return JSON.stringify(normalizeUserProfile(profile));
}

export type DailyNutritionTargets = {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  calciumMg: number;
  vitaminDUg: number;
  magnesiumMg: number;
  deficitAllowed: boolean;
  isPersonalized: boolean;
  ageBracketLabel: string;
  safetyNote?: string;
};

const DIET_MACRO_RATIOS: Record<DietId, { p: number; c: number; f: number }> = {
  primal: { p: 0.3, c: 0.32, f: 0.38 },
  ray_peat: { p: 0.24, c: 0.5, f: 0.26 },
  carnivore: { p: 0.38, c: 0.04, f: 0.58 },
  mediterranean: { p: 0.26, c: 0.42, f: 0.32 },
  athletic: { p: 0.32, c: 0.44, f: 0.24 },
  low_carb: { p: 0.32, c: 0.14, f: 0.54 },
  flexible: { p: 0.28, c: 0.4, f: 0.32 },
};

/**
 * Pure daily target estimator tailored by exact ageYears, height, weight, sex, activity, and diet.
 * Safety invariant (AGENTS.md): NEVER applies a caloric deficit for minor_under_18 (< 18)
 * or unspecified age. Always returns supportive nourishment baselines.
 */
export function computeDailyTargets(profile: UserProfileConfig): DailyNutritionTargets {
  const effectiveGroup = deriveAgeGroup(profile.ageYears, profile.ageGroup);
  const deficitAllowed = effectiveGroup === 'adult_18_plus';
  const ratio = DIET_MACRO_RATIOS[profile.dietId] ?? DIET_MACRO_RATIOS.primal;

  const weight = profile.weightKg ?? 72;
  const height = profile.heightCm ?? 176;
  const age = profile.ageYears ?? 25;
  const isPersonalized = Boolean(profile.weightKg && profile.heightCm && profile.ageYears);

  const activity =
    profile.trainingDaysPerWeek >= 5
      ? 1.62
      : profile.trainingDaysPerWeek >= 3
        ? 1.5
        : 1.38;

  const sexOffset = profile.sex === 'male' ? 5 : profile.sex === 'female' ? -161 : -78;
  const bmr = 10 * weight + 6.25 * height - 5 * age + sexOffset;
  let kcal = Math.round((bmr * activity) / 50) * 50;

  if (profile.goal === 'strength_hypertrophy') {
    kcal += 200;
  } else if (profile.goal === 'recomposition' && deficitAllowed) {
    kcal = Math.max(1700, kcal - 250);
  }

  // Minor or unspecified age: enforce nourishing floor and never subtract deficit
  if (!deficitAllowed) {
    kcal = Math.max(2200, kcal);
  }

  // Older adults (50+) benefit from slightly higher protein ratio to preserve lean mass
  const proteinRatio = age >= 50 ? Math.min(0.4, ratio.p + 0.03) : ratio.p;
  const fatRatio = ratio.f;
  const carbsRatio = Math.max(0.04, 1 - proteinRatio - fatRatio);

  const proteinG = Math.round((kcal * proteinRatio) / 4);
  const carbsG = Math.round((kcal * carbsRatio) / 4);
  const fatG = Math.round((kcal * fatRatio) / 9);

  // Age-adapted reference mineral baselines (DRI-informed, non-diagnostic)
  const baseCa = !deficitAllowed || age <= 18 ? 1300 : age >= 51 ? 1200 : 1000;
  const calciumMg = profile.dietId === 'ray_peat' ? Math.max(1400, baseCa) : baseCa;
  const vitaminDUg = age >= 70 ? 20 : 15;
  const magnesiumMg =
    !deficitAllowed
      ? 360
      : profile.sex === 'female'
        ? age >= 31
          ? 320
          : 310
        : age >= 31
          ? 420
          : 400;

  const ageBracketLabel =
    !deficitAllowed
      ? profile.ageYears
        ? `${profile.ageYears} let · plnohodnotná výživa bez deficitu`
        : 'Výživa bez kalorických omezení'
      : age >= 50
        ? `${age} let · důraz na bílkoviny a regeneraci`
        : `${age} let · personalizovaný výpočet`;

  return {
    kcal,
    proteinG,
    carbsG,
    fatG,
    calciumMg,
    vitaminDUg,
    magnesiumMg,
    deficitAllowed,
    isPersonalized,
    ageBracketLabel,
    safetyNote: !deficitAllowed
      ? 'Bezpečnostní režim: pro věk pod 18 let aplikace nikdy nenastavuje kalorický deficit ani omezující diety.'
      : undefined,
  };
}
