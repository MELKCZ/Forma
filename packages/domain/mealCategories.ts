export type MealCategoryIcon =
  | 'sun'
  | 'utensils'
  | 'moon'
  | 'sparkles'
  | 'flame'
  | 'protein'
  | 'carbs'
  | 'zap'
  | 'heart'
  | 'bookmark'
  | 'star';

export type MealCategoryDef = {
  id: string;
  label: string;
  icon: MealCategoryIcon;
  color: string;
  builtIn?: boolean;
};

export const MEAL_CATEGORY_ICONS: readonly MealCategoryIcon[] = [
  'sun',
  'utensils',
  'moon',
  'sparkles',
  'flame',
  'protein',
  'carbs',
  'zap',
  'heart',
  'bookmark',
  'star',
];

export const CUSTOM_MEAL_ICONS: readonly MealCategoryIcon[] = [
  'zap',
  'flame',
  'protein',
  'carbs',
  'star',
  'heart',
  'bookmark',
  'utensils',
];

export const CUSTOM_MEAL_COLORS: readonly string[] = [
  '#F97316',
  '#06B6D4',
  '#8B5CF6',
  '#22C55E',
  '#EF4444',
  '#EAB308',
  '#14B8A6',
  '#F43F5E',
];

export const DEFAULT_MEAL_CATEGORIES: readonly MealCategoryDef[] = [
  { id: 'breakfast', label: 'Snídaně', icon: 'sun', color: '#F59E0B', builtIn: true },
  { id: 'lunch', label: 'Oběd', icon: 'utensils', color: '#10B981', builtIn: true },
  { id: 'dinner', label: 'Večeře', icon: 'moon', color: '#6366F1', builtIn: true },
  { id: 'snack', label: 'Svačina', icon: 'sparkles', color: '#EC4899', builtIn: true },
];

const DEFAULT_ID_SET = new Set(DEFAULT_MEAL_CATEGORIES.map((c) => c.id));
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const MAX_CUSTOM_CATEGORIES = 12;

export function isMealCategoryIcon(value: unknown): value is MealCategoryIcon {
  return typeof value === 'string' && (MEAL_CATEGORY_ICONS as readonly string[]).includes(value);
}

function slugifyLabel(label: string): string {
  return label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
}

export function sanitizeCustomMealCategories(raw: unknown): MealCategoryDef[] {
  if (!Array.isArray(raw)) return [];
  const out: MealCategoryDef[] = [];
  const seenIds = new Set<string>(DEFAULT_ID_SET);
  const seenLabels = new Set<string>(DEFAULT_MEAL_CATEGORIES.map((c) => c.label.toLowerCase()));

  for (const item of raw) {
    if (out.length >= MAX_CUSTOM_CATEGORIES) break;
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const rawId = typeof obj.id === 'string' ? obj.id.trim().slice(0, 48) : '';
    const rawLabel = typeof obj.label === 'string' ? obj.label.trim().slice(0, 28) : '';
    const rawColor = typeof obj.color === 'string' ? obj.color.trim() : '';
    if (!rawId || !rawLabel || !isMealCategoryIcon(obj.icon) || !HEX_COLOR_RE.test(rawColor)) {
      continue;
    }
    const lowLabel = rawLabel.toLowerCase();
    if (seenIds.has(rawId) || seenLabels.has(lowLabel)) continue;
    seenIds.add(rawId);
    seenLabels.add(lowLabel);
    out.push({
      id: rawId,
      label: rawLabel,
      icon: obj.icon,
      color: rawColor.toUpperCase(),
      builtIn: false,
    });
  }
  return out;
}

export function getAllMealCategories(custom?: readonly MealCategoryDef[]): MealCategoryDef[] {
  const safeCustom = sanitizeCustomMealCategories(custom);
  return [...DEFAULT_MEAL_CATEGORIES, ...safeCustom];
}

export function suggestMealCategoryByHour(hour: number): string {
  const h = Number.isFinite(hour) ? hour : 12;
  if (h >= 5 && h <= 10) return 'breakfast';
  if (h >= 11 && h <= 14) return 'lunch';
  if (h >= 17 && h <= 22) return 'dinner';
  return 'snack';
}

export function createCustomMealCategory(
  label: string,
  icon: MealCategoryIcon,
  color: string,
  existing: readonly MealCategoryDef[] = [],
): MealCategoryDef {
  const cleanLabel = label.trim();
  if (!cleanLabel) throw new Error('Zadej název kategorie.');
  if (cleanLabel.length > 28) throw new Error('Název kategorie může mít nejvýše 28 znaků.');
  if (!isMealCategoryIcon(icon)) throw new Error('Vyber ikonu kategorie.');
  if (!HEX_COLOR_RE.test(color)) throw new Error('Vyber platnou barvu kategorie.');

  const allExisting = getAllMealCategories(existing);
  const customOnly = allExisting.filter((c) => !c.builtIn);
  if (customOnly.length >= MAX_CUSTOM_CATEGORIES) {
    throw new Error(`Lze mít nejvýše ${MAX_CUSTOM_CATEGORIES} vlastních kategorií.`);
  }

  const lowLabel = cleanLabel.toLowerCase();
  if (allExisting.some((c) => c.label.toLowerCase() === lowLabel)) {
    throw new Error(`Kategorie „${cleanLabel}“ už existuje.`);
  }

  const baseSlug = slugifyLabel(cleanLabel) || 'kategorie';
  let id = `custom_${baseSlug}`;
  let idx = 2;
  const usedIds = new Set(allExisting.map((c) => c.id));
  while (usedIds.has(id)) {
    id = `custom_${baseSlug}_${idx}`;
    idx += 1;
  }

  return {
    id,
    label: cleanLabel,
    icon,
    color: color.toUpperCase(),
    builtIn: false,
  };
}

export function resolveMealCategory(
  id: string | undefined,
  categories: readonly MealCategoryDef[],
): MealCategoryDef | undefined {
  if (!id) return undefined;
  return categories.find((c) => c.id === id);
}

export type FoodCategoryGroup<T> = {
  id: string;
  category: MealCategoryDef | null;
  items: T[];
};

export function groupFoodsByMealCategory<T extends { mealCategory?: string }>(
  items: readonly T[],
  categories: readonly MealCategoryDef[],
): FoodCategoryGroup<T>[] {
  const buckets = new Map<string, T[]>();
  const other: T[] = [];
  const knownIds = new Set(categories.map((c) => c.id));

  for (const item of items) {
    const cid = item.mealCategory;
    if (cid && knownIds.has(cid)) {
      const list = buckets.get(cid) ?? [];
      list.push(item);
      buckets.set(cid, list);
    } else {
      other.push(item);
    }
  }

  const groups: FoodCategoryGroup<T>[] = [];
  for (const cat of categories) {
    const list = buckets.get(cat.id);
    if (list && list.length > 0) {
      groups.push({ id: cat.id, category: cat, items: list });
    }
  }
  if (other.length > 0) {
    groups.push({ id: 'other', category: null, items: other });
  }
  return groups;
}
