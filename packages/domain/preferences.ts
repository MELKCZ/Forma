import type { MealCategoryDef, MealCategoryIcon } from './mealCategories';

export type ThemeId =
  | 'forma_balanced'
  | 'apple_glass'
  | 'mono_noir'
  | 'amoled_lime'
  | 'carbon_ice'
  | 'obsidian_ember'
  | 'slate_emerald'
  | 'clean_light';

export type UiStyleId = 'liquid_glass' | 'spotify' | 'tiktok' | 'youtube';
export type ColorSchemeId = 'graphite' | 'boreal' | 'aqua' | 'aether' | 'liminal';

export type Locale = 'cs' | 'en';
export type WeightUnit = 'kg' | 'lb';
export type LengthUnit = 'cm' | 'ft_in';
export type DistanceUnit = 'km' | 'mi';
export type EnergyUnit = 'kcal' | 'kj';
export type Currency = 'CZK' | 'EUR';

export type VisibilitySettings = {
  foodTab: boolean;
  gymTab: boolean;
  progressTab: boolean;
  micros: boolean;
  prices: boolean;
  growthTab: boolean;
  forecasts: boolean;
  primalAlerts: boolean;
  gamification: boolean;
  social: boolean;
};

export type UnitSettings = {
  weight: WeightUnit;
  length: LengthUnit;
  distance: DistanceUnit;
  energy: EnergyUnit;
  currency: Currency;
  eurRate: number;
};

export type HomeWidgetId =
  | 'workout'
  | 'nutrition'
  | 'watch'
  | 'sleep'
  | 'ai'
  | 'guide'
  | 'plan'
  | 'streak';

export const HOME_WIDGET_IDS: readonly HomeWidgetId[] = [
  'workout',
  'nutrition',
  'watch',
  'sleep',
  'ai',
  'guide',
  'plan',
  'streak',
];

export const DEFAULT_HOME_WIDGETS: HomeWidgetId[] = [
  'workout',
  'nutrition',
  'watch',
  'ai',
];

export type UserPreferences = {
  v: 1;
  theme: ThemeId;
  uiStyle: UiStyleId;
  colorScheme: ColorSchemeId;
  locale: Locale;
  units: UnitSettings;
  visibility: VisibilitySettings;
  homeWidgets?: HomeWidgetId[];
  selectedWatchKey?: string;
  watchAliases?: Record<string, string>;
  stepGoal?: number;
  mealCategories?: MealCategoryDef[];
};

export const PREFERENCES_NAME = 'Nastavení v1';

export const UI_STYLE_IDS: readonly UiStyleId[] = [
  'liquid_glass',
  'spotify',
  'tiktok',
  'youtube',
];

export const COLOR_SCHEME_IDS: readonly ColorSchemeId[] = [
  'graphite',
  'boreal',
  'aqua',
  'aether',
  'liminal',
];

export const THEME_IDS: readonly ThemeId[] = [
  'forma_balanced',
  'apple_glass',
  'mono_noir',
  'amoled_lime',
  'carbon_ice',
  'obsidian_ember',
  'slate_emerald',
  'clean_light',
];

export const DEFAULT_PREFERENCES: UserPreferences = {
  v: 1,
  theme: 'forma_balanced',
  uiStyle: 'tiktok',
  colorScheme: 'graphite',
  locale: 'cs',
  units: {
    weight: 'kg',
    length: 'cm',
    distance: 'km',
    energy: 'kcal',
    currency: 'CZK',
    eurRate: 25,
  },
  visibility: {
    foodTab: true,
    gymTab: true,
    progressTab: true,
    micros: true,
    prices: true,
    growthTab: true,
    forecasts: true,
    primalAlerts: true,
    gamification: true,
    social: true,
  },
  homeWidgets: [...DEFAULT_HOME_WIDGETS],
  stepGoal: 10000,
};

function pickEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function pickBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function normalizePreferences(input: Partial<UserPreferences> | Record<string, unknown>): UserPreferences {
  const o = input as Record<string, unknown>;
  const u = (o.units && typeof o.units === 'object' ? o.units : {}) as Record<string, unknown>;
  const v = (o.visibility && typeof o.visibility === 'object' ? o.visibility : {}) as Record<string, unknown>;

  const rawRate = u.eurRate;
  const eurRate =
    typeof rawRate === 'number' && Number.isFinite(rawRate) && rawRate >= 1 && rawRate <= 1000
      ? Math.round(rawRate * 1000) / 1000
      : DEFAULT_PREFERENCES.units.eurRate;

  const rawWidgets = Array.isArray(o.homeWidgets) ? o.homeWidgets : undefined;
  const seenWidgets = new Set<HomeWidgetId>();
  const homeWidgets: HomeWidgetId[] = [];
  if (rawWidgets) {
    for (const id of rawWidgets) {
      if (typeof id === 'string' && (HOME_WIDGET_IDS as readonly string[]).includes(id)) {
        const w = id as HomeWidgetId;
        if (!seenWidgets.has(w)) {
          seenWidgets.add(w);
          homeWidgets.push(w);
        }
      }
    }
  }

  const rawStepGoal = o.stepGoal;
  const stepGoal =
    typeof rawStepGoal === 'number' && Number.isFinite(rawStepGoal) && rawStepGoal >= 2000 && rawStepGoal <= 50000
      ? Math.round(rawStepGoal)
      : DEFAULT_PREFERENCES.stepGoal ?? 10000;

  const selectedWatchKey =
    typeof o.selectedWatchKey === 'string' && o.selectedWatchKey.trim().length > 0 && o.selectedWatchKey.trim().length <= 120
      ? o.selectedWatchKey.trim()
      : undefined;

  const watchAliases: Record<string, string> = {};
  if (o.watchAliases && typeof o.watchAliases === 'object' && !Array.isArray(o.watchAliases)) {
    let count = 0;
    for (const [k, val] of Object.entries(o.watchAliases as Record<string, unknown>)) {
      if (count >= 20) break;
      const ck = k.trim().slice(0, 48);
      const cv = typeof val === 'string' ? val.trim().slice(0, 48) : '';
      if (ck && cv) {
        watchAliases[ck] = cv;
        count += 1;
      }
    }
  }

  const MEAL_ICON_SET = new Set<MealCategoryIcon>([
    'sun', 'utensils', 'moon', 'sparkles', 'flame', 'protein', 'carbs', 'zap', 'heart', 'bookmark', 'star',
  ]);
  const DEFAULT_MEAL_IDS = new Set(['breakfast', 'lunch', 'dinner', 'snack']);
  const DEFAULT_MEAL_LABELS = new Set(['snídaně', 'oběd', 'večeře', 'svačina']);
  const mealCategories: MealCategoryDef[] = [];
  if (Array.isArray(o.mealCategories)) {
    const seenIds = new Set(DEFAULT_MEAL_IDS);
    const seenLabels = new Set(DEFAULT_MEAL_LABELS);
    for (const item of o.mealCategories) {
      if (mealCategories.length >= 12) break;
      if (!item || typeof item !== 'object') continue;
      const m = item as Record<string, unknown>;
      const mid = typeof m.id === 'string' ? m.id.trim().slice(0, 48) : '';
      const mlabel = typeof m.label === 'string' ? m.label.trim().slice(0, 28) : '';
      const mcolor = typeof m.color === 'string' ? m.color.trim() : '';
      const micon = m.icon as MealCategoryIcon;
      if (!mid || !mlabel || !MEAL_ICON_SET.has(micon) || !/^#[0-9a-fA-F]{6}$/.test(mcolor)) continue;
      if (seenIds.has(mid) || seenLabels.has(mlabel.toLowerCase())) continue;
      seenIds.add(mid);
      seenLabels.add(mlabel.toLowerCase());
      mealCategories.push({ id: mid, label: mlabel, icon: micon, color: mcolor.toUpperCase(), builtIn: false });
    }
  }

  return {
    v: 1,
    theme: pickEnum(o.theme, THEME_IDS, DEFAULT_PREFERENCES.theme),
    uiStyle: pickEnum(o.uiStyle, UI_STYLE_IDS, DEFAULT_PREFERENCES.uiStyle),
    colorScheme: pickEnum(o.colorScheme, COLOR_SCHEME_IDS, DEFAULT_PREFERENCES.colorScheme),
    locale: pickEnum(o.locale, ['cs', 'en'] as const, DEFAULT_PREFERENCES.locale),
    units: {
      weight: pickEnum(u.weight, ['kg', 'lb'] as const, DEFAULT_PREFERENCES.units.weight),
      length: pickEnum(u.length, ['cm', 'ft_in'] as const, DEFAULT_PREFERENCES.units.length),
      distance: pickEnum(u.distance, ['km', 'mi'] as const, DEFAULT_PREFERENCES.units.distance),
      energy: pickEnum(u.energy, ['kcal', 'kj'] as const, DEFAULT_PREFERENCES.units.energy),
      currency: pickEnum(u.currency, ['CZK', 'EUR'] as const, DEFAULT_PREFERENCES.units.currency),
      eurRate,
    },
    visibility: {
      foodTab: pickBool(v.foodTab, DEFAULT_PREFERENCES.visibility.foodTab),
      gymTab: pickBool(v.gymTab, DEFAULT_PREFERENCES.visibility.gymTab),
      progressTab: pickBool(v.progressTab, DEFAULT_PREFERENCES.visibility.progressTab),
      micros: pickBool(v.micros, DEFAULT_PREFERENCES.visibility.micros),
      prices: pickBool(v.prices, DEFAULT_PREFERENCES.visibility.prices),
      growthTab: pickBool(v.growthTab, DEFAULT_PREFERENCES.visibility.growthTab),
      forecasts: pickBool(v.forecasts, DEFAULT_PREFERENCES.visibility.forecasts),
      primalAlerts: pickBool(v.primalAlerts, DEFAULT_PREFERENCES.visibility.primalAlerts),
      gamification: pickBool(v.gamification, DEFAULT_PREFERENCES.visibility.gamification),
      social: pickBool(v.social, DEFAULT_PREFERENCES.visibility.social),
    },
    homeWidgets: rawWidgets !== undefined && homeWidgets.length > 0 ? homeWidgets : [...DEFAULT_HOME_WIDGETS],
    stepGoal,
    ...(selectedWatchKey ? { selectedWatchKey } : {}),
    ...(Object.keys(watchAliases).length > 0 ? { watchAliases } : {}),
    ...(mealCategories.length > 0 ? { mealCategories } : {}),
  };
}

export function parsePreferences(raw?: string): UserPreferences {
  if (!raw) return DEFAULT_PREFERENCES;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return DEFAULT_PREFERENCES;
    }
    return normalizePreferences(parsed as Record<string, unknown>);
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function serializePreferences(prefs: UserPreferences): string {
  return JSON.stringify(normalizePreferences(prefs));
}

export function convertWeight(kg: number, unit: WeightUnit): number {
  return unit === 'lb' ? kg * 2.20462262185 : kg;
}

export function convertEnergy(kcal: number, unit: EnergyUnit): number {
  return unit === 'kj' ? kcal * 4.184 : kcal;
}

export function convertDistance(km: number, unit: DistanceUnit): number {
  return unit === 'mi' ? km * 0.6213711922 : km;
}

export function convertLengthCmToFtIn(cm: number): { feet: number; inches: number } {
  const totalInches = cm / 2.54;
  let feet = Math.floor(totalInches / 12);
  let inches = Math.round((totalInches - feet * 12) * 10) / 10;
  if (inches >= 12) {
    feet += 1;
    inches = 0;
  }
  return { feet, inches };
}

export function convertMinorMoney(halere: number, currency: Currency, eurRate = 25): number {
  if (currency === 'EUR') {
    const safeRate = Number.isFinite(eurRate) && eurRate >= 1 && eurRate <= 1000 ? eurRate : 25;
    return Math.round(halere / safeRate);
  }
  return Math.round(halere);
}

function groupInt(intStr: string, sep: string): string {
  return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

export function formatDecimal(value: number, locale: Locale, maxDecimals = 1): string {
  if (!Number.isFinite(value)) return '—';
  const factor = Math.pow(10, maxDecimals);
  const rounded = Math.round(value * factor) / factor;
  const safe = Object.is(rounded, -0) ? 0 : rounded;
  const fixed = maxDecimals > 0
    ? safe.toFixed(maxDecimals).replace(/\.?0+$/, '')
    : String(Math.round(safe));
  const neg = fixed.startsWith('-');
  const unsigned = neg ? fixed.slice(1) : fixed;
  const [intPart, fracPart] = unsigned.split('.');
  const sep = locale === 'cs' ? '\u00A0' : ',';
  const dec = locale === 'cs' ? ',' : '.';
  const grouped = groupInt(intPart ?? '0', sep);
  return `${neg ? '-' : ''}${grouped}${fracPart ? `${dec}${fracPart}` : ''}`;
}

export function energyUnitLabel(units: UnitSettings): string {
  return units.energy === 'kj' ? 'kJ' : 'kcal';
}

export function formatEnergyValue(
  kcal: number | undefined,
  units: UnitSettings,
  locale: Locale,
): string {
  if (kcal === undefined || !Number.isFinite(kcal)) return '—';
  return formatDecimal(convertEnergy(kcal, units.energy), locale, 0);
}

export function formatEnergy(
  kcal: number | undefined,
  units: UnitSettings,
  locale: Locale,
): string {
  if (kcal === undefined || !Number.isFinite(kcal)) return '—';
  return `${formatEnergyValue(kcal, units, locale)}\u00A0${energyUnitLabel(units)}`;
}

export function formatWeight(
  kg: number | undefined,
  units: UnitSettings,
  locale: Locale,
  dec = 1,
): string {
  if (kg === undefined || !Number.isFinite(kg)) return '—';
  return `${formatDecimal(convertWeight(kg, units.weight), locale, dec)}\u00A0${units.weight}`;
}

export function formatLength(
  cm: number | undefined,
  units: UnitSettings,
  locale: Locale,
): string {
  if (cm === undefined || !Number.isFinite(cm)) return '—';
  if (units.length === 'ft_in') {
    const { feet, inches } = convertLengthCmToFtIn(cm);
    return `${feet}'\u00A0${formatDecimal(inches, locale, 1)}"`;
  }
  return `${formatDecimal(cm, locale, 1)}\u00A0cm`;
}

export function formatDistance(
  km: number | undefined,
  units: UnitSettings,
  locale: Locale,
): string {
  if (km === undefined || !Number.isFinite(km)) return '—';
  return `${formatDecimal(convertDistance(km, units.distance), locale, 2)}\u00A0${units.distance}`;
}

export function formatMoney(
  halere: number | undefined,
  units: UnitSettings,
  locale: Locale,
): string {
  if (halere === undefined || !Number.isFinite(halere)) return '—';
  const minor = convertMinorMoney(halere, units.currency, units.eurRate);
  const neg = minor < 0;
  const abs = Math.abs(minor);
  const major = Math.floor(abs / 100);
  const rem = abs % 100;
  const sep = locale === 'cs' ? '\u00A0' : ',';
  const dec = locale === 'cs' ? ',' : '.';
  const majorStr = groupInt(String(major), sep);
  const numStr = rem === 0 ? majorStr : `${majorStr}${dec}${String(rem).padStart(2, '0')}`;
  const sign = neg ? '-' : '';
  return units.currency === 'EUR'
    ? `${sign}${numStr}\u00A0€`
    : `${sign}${numStr}\u00A0Kč`;
}

export function formatPortion(
  qty: number | undefined,
  unit: 'g' | 'ml' | undefined,
  locale: Locale,
): string {
  if (qty === undefined || !Number.isFinite(qty)) {
    if (unit) return locale === 'cs' ? `Porce v\u00A0${unit} neuvedena` : `Portion in ${unit} missing`;
    return locale === 'cs' ? 'Porce neuvedena' : 'Portion missing';
  }
  const num = formatDecimal(qty, locale, 1);
  if (unit) return `${num}\u00A0${unit}`;
  return locale === 'cs' ? `${num} (jednotka neuvedena)` : `${num} (unit missing)`;
}
