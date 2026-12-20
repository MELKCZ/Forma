import type { Draft } from './index';

export type CatalogHit = {
  code: string;
  name: string;
  brand?: string;
  pack?: string;
  countries?: string[];
  categories?: string[];
  ingredients?: string;
  nova?: number;
  image?: string;
  kcal?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  sugars?: number;
  unit?: 'g' | 'ml';
  fromCache?: boolean;
  raw?: Draft;
};

export type ParsedPack = {
  key: string;
  label?: string;
  amount?: number;
  baseUnit?: 'g' | 'ml';
};

const CZ_COUNTRY_TAGS = new Set([
  'en:czech-republic',
  'en:czechia',
  'cs:cesko',
  'cs:ceska-republika',
  'cs:czech-republic',
  'cz',
]);

const EU_NEIGHBOR_TAGS = new Set([
  'en:slovakia',
  'en:poland',
  'en:germany',
  'en:austria',
  'en:europe',
  'en:european-union',
]);

export function normalizeText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const NON_FOOD_TOKENS: readonly string[] = [
  'praci',
  'prasek na prani',
  'avivaz',
  'myck',
  'tablety do',
  'saponat',
  'cistic',
  'detergent',
  'sampon',
  'sprchov',
  'mydlo',
  'zubni pasta',
  'toothpaste',
  'deodorant',
  'parfem',
  'kosmetik',
  'cosmetic',
  'shampoo',
  'shower gel',
  'laundry',
  'dishwasher',
  'bleach',
  'krmivo',
  'granule pro',
  'pet food',
  'cat food',
  'dog food',
  'piskoty pro psy',
  'kocici',
  'for dogs',
  'for cats',
  'tabletky',
  'tablety ',
  'kapsle ',
  'kapsli',
  'paralen',
  'ibuprofen',
  'doplnek stravy',
  'vitaminov',
  'tobolek',
  'tobolky',
  'bcaa',
  'pre workout',
  'protein powder',
  'syrovatkovy prasek',
  'kreatin',
  'creatine',
];

export function isNonFoodProduct(name: string, categories?: string): boolean {
  const hay = normalizeText(`${name} ${categories ?? ''}`);
  if (!hay) return true;
  if (NON_FOOD_TOKENS.some((tok) => hay.includes(tok))) return true;
  // Filter standalone cleaning / pill "prášek" unless clearly culinary (baking powder / pudding / cocoa)
  if (/\bprasek\b/.test(hay) && !/(kypri|peciv|pudink|kakao|vanilk|cukru|cukr|mleko|skoric|koreni)/.test(hay)) {
    return true;
  }
  return false;
}

export function normalizeBrand(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const first = raw.split(',')[0]?.trim();
  if (!first) return undefined;
  return first.slice(0, 64);
}

export function parseApiBrand(raw: unknown): string | undefined {
  let candidate: string | undefined;
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && item.trim()) {
        candidate = item.trim();
        break;
      }
    }
  } else if (typeof raw === 'string') {
    candidate = raw.split(',')[0]?.trim();
  }
  if (!candidate) return undefined;
  const stripped = candidate.replace(/^[a-z]{2}:/i, '').trim();
  if (!stripped) return undefined;
  const formatted =
    stripped === stripped.toLowerCase()
      ? stripped.replace(/(^|[\s\-])([a-záčďéěíňóřšťúůýž])/g, (_, sep: string, ch: string) => sep + ch.toUpperCase())
      : stripped;
  return formatted.slice(0, 64);
}

export function brandSlug(brand: string): string {
  return normalizeText(brand);
}

function formatAmountLabel(amount: number, baseUnit: 'g' | 'ml'): string {
  if (baseUnit === 'ml' && amount >= 1000 && amount % 50 === 0) {
    const liters = (amount / 1000).toString().replace('.', ',');
    return `${liters} l`;
  }
  if (baseUnit === 'ml' && amount === 500) return '0,5 l';
  if (baseUnit === 'ml' && amount === 250) return '0,25 l';
  if (baseUnit === 'ml' && amount === 330) return '0,33 l';
  if (baseUnit === 'ml' && amount === 750) return '0,75 l';
  if (baseUnit === 'g' && amount >= 1000 && amount % 100 === 0) {
    const kg = (amount / 1000).toString().replace('.', ',');
    return `${kg} kg`;
  }
  return `${Math.round(amount)} ${baseUnit}`;
}

export function parsePackKey(pack?: string, name?: string): ParsedPack {
  const source = `${pack ?? ''} ${name ?? ''}`;
  const m = source.match(/(\d+(?:[.,]\d+)?)\s*(ml|l|cl|dl|g|kg)\b/i);
  if (!m) return { key: '' };
  const num = Number(m[1].replace(',', '.'));
  if (!Number.isFinite(num) || num <= 0) return { key: '' };
  const unit = m[2].toLowerCase();

  let amount = num;
  let baseUnit: 'g' | 'ml';
  if (unit === 'l') {
    amount = num * 1000;
    baseUnit = 'ml';
  } else if (unit === 'dl') {
    amount = num * 100;
    baseUnit = 'ml';
  } else if (unit === 'cl') {
    amount = num * 10;
    baseUnit = 'ml';
  } else if (unit === 'ml') {
    amount = num;
    baseUnit = 'ml';
  } else if (unit === 'kg') {
    amount = num * 1000;
    baseUnit = 'g';
  } else {
    amount = num;
    baseUnit = 'g';
  }

  const rounded = Math.round(amount);
  return {
    key: `${rounded}${baseUnit}`,
    label: formatAmountLabel(rounded, baseUnit),
    amount: rounded,
    baseUnit,
  };
}

export function isCzechProduct(hit: CatalogHit): boolean {
  if (hit.code.startsWith('859')) return true;
  if (!hit.countries?.length) return false;
  return hit.countries.some((tag) => CZ_COUNTRY_TAGS.has(tag.toLowerCase()));
}

function isNearbyEu(hit: CatalogHit): boolean {
  if (!hit.countries?.length) return false;
  return hit.countries.some((tag) => EU_NEIGHBOR_TAGS.has(tag.toLowerCase()));
}

function hasCompleteMacros(hit: CatalogHit): boolean {
  return (
    typeof hit.kcal === 'number' &&
    typeof hit.protein === 'number' &&
    typeof hit.carbs === 'number' &&
    typeof hit.fat === 'number'
  );
}

export function scoreCatalogHit(hit: CatalogHit, query?: string): number {
  let score = 0;
  if (isCzechProduct(hit)) score += 45;
  else if (isNearbyEu(hit)) score += 12;
  if (hit.image) score += 18;
  if (hasCompleteMacros(hit)) score += 12;
  if (hit.pack && hit.pack.trim()) score += 6;
  if (hit.brand && hit.brand.trim()) score += 6;
  if (hit.fromCache) score += 5;

  if (query && query.trim()) {
    const q = normalizeText(query);
    const n = normalizeText(hit.name);
    const b = hit.brand ? normalizeText(hit.brand) : '';
    if (n === q) score += 25;
    else if (n.startsWith(q)) score += 18;
    else if (n.includes(q)) score += 15;
    else if (b && b.includes(q)) score += 10;
  }
  return score;
}

function stripPackAndBrand(name: string, brand: string | undefined, packInfo: ParsedPack): string {
  let out = normalizeText(name);
  if (brand) {
    const b = normalizeText(brand);
    if (b && out.startsWith(b + ' ')) {
      out = out.slice(b.length + 1).trim();
    }
  }
  out = out
    .replace(/\b\d+\s+\d+\s*(?:ml|l|cl|dl|g|kg)\b/g, ' ')
    .replace(/\b\d+\s*(?:ml|l|cl|dl|g|kg)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!out) return normalizeText(name) || packInfo.key;
  return out;
}

export function dedupeCatalogHits(hits: readonly CatalogHit[], query?: string): CatalogHit[] {
  const bestByKey = new Map<string, { hit: CatalogHit; score: number }>();

  for (const hit of hits) {
    if (!hit.code || !hit.name.trim()) continue;
    const brand = normalizeBrand(hit.brand);
    const packInfo = parsePackKey(hit.pack, hit.name);
    const cleanName = stripPackAndBrand(hit.name, brand, packInfo);
    const bSlug = brand ? brandSlug(brand) : '';
    const key = `${bSlug}|${cleanName}|${packInfo.key}`;
    const candidate: CatalogHit = {
      ...hit,
      brand,
      pack: packInfo.label ?? hit.pack,
    };
    const sc = scoreCatalogHit(candidate, query);
    const prev = bestByKey.get(key);
    if (!prev || sc > prev.score || (sc === prev.score && isCzechProduct(candidate) && !isCzechProduct(prev.hit))) {
      bestByKey.set(key, { hit: candidate, score: sc });
    }
  }

  return Array.from(bestByKey.values())
    .sort((a, b) => b.score - a.score || a.hit.name.localeCompare(b.hit.name, 'cs'))
    .map((x) => x.hit);
}

export function groupBrandVariants(hits: readonly CatalogHit[], brand: string): CatalogHit[] {
  const target = brandSlug(brand);
  if (!target) return [];

  const filtered: CatalogHit[] = [];
  for (const hit of hits) {
    const b = normalizeBrand(hit.brand);
    if (b) {
      const slug = brandSlug(b);
      if (slug === target || slug.includes(target) || target.includes(slug)) {
        filtered.push(hit);
      }
    } else if (normalizeText(hit.name).includes(target)) {
      filtered.push({ ...hit, brand: brand.trim() });
    }
  }

  const deduped = dedupeCatalogHits(filtered, brand);
  return deduped.sort((a, b) => {
    const pa = parsePackKey(a.pack, a.name);
    const pb = parsePackKey(b.pack, b.name);
    const na = stripPackAndBrand(a.name, a.brand, pa);
    const nb = stripPackAndBrand(b.name, b.brand, pb);
    if (na !== nb) return na.localeCompare(nb, 'cs');
    if (pa.baseUnit !== pb.baseUnit) return (pa.baseUnit ?? '').localeCompare(pb.baseUnit ?? '');
    return (pa.amount ?? 0) - (pb.amount ?? 0);
  });
}
