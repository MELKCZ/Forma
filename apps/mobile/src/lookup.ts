import * as SQLite from 'expo-sqlite';
import type { Draft } from '@forma/domain';
import { fromOff, normalize, productImage } from '@forma/domain/barcode';
import {
  dedupeCatalogHits,
  groupBrandVariants,
  isNonFoodProduct,
  normalizeText,
  parseApiBrand,
  type CatalogHit,
} from '@forma/domain/catalog';

let cache: Promise<SQLite.SQLiteDatabase> | undefined;
const calls: number[] = [];
let lastSearchKey = '';
let lastSearchAt = 0;

const PRODUCT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const NOT_FOUND_TTL_MS = 2 * 60 * 60 * 1000;
const SEARCH_TIMEOUT_MS = 15000;
const LOOKUP_TIMEOUT_MS = 15000;
const LOOKUP_RETRY_DELAY_MS = 900;
const LOOKUP_RATE_LIMIT = 25;

async function openCache(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync('off-cache.db');
  await db.execAsync(
    'CREATE TABLE IF NOT EXISTS product(code TEXT PRIMARY KEY, fetched INTEGER, body TEXT);' +
      'CREATE TABLE IF NOT EXISTS not_found(code TEXT PRIMARY KEY, fetched INTEGER);',
  );
  return db;
}

function draftToCatalogHit(d: Draft): CatalogHit | null {
  if (!d.barcode || !d.name) return null;
  return {
    code: d.barcode,
    name: d.name,
    brand: d.brand,
    pack: d.pack,
    ingredients: d.ingredients,
    nova: d.nova,
    image: productImage(d.image),
    kcal: d.kcal,
    protein: d.protein,
    carbs: d.carbs,
    fat: d.fat,
    sugars: d.sugars,
    unit: d.unit,
    fromCache: true,
    raw: d,
  };
}

function apiHitToCatalogHit(p: any): CatalogHit | null {
  const rawName = p?.product_name_cs || p?.product_name;
  if (!rawName || !p?.code) return null;
  const rawCatsArr = Array.isArray(p.categories_tags)
    ? p.categories_tags.filter((x: unknown): x is string => typeof x === 'string')
    : [];
  const rawCats = rawCatsArr.length ? rawCatsArr.join(' ') : typeof p.categories === 'string' ? p.categories : '';
  if (isNonFoodProduct(String(rawName), rawCats)) return null;
  try {
    const code = normalize(String(p.code), 'manual');
    const rawCountries = Array.isArray(p.countries)
      ? p.countries
      : Array.isArray(p.countries_tags)
        ? p.countries_tags
        : undefined;
    const countries = rawCountries
      ? rawCountries.filter((x: unknown): x is string => typeof x === 'string')
      : undefined;
    const nut = p?.nutriments && typeof p.nutriments === 'object' ? p.nutriments : undefined;
    const pickNum = (v: unknown): number | undefined =>
      typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 10000 ? v : undefined;
    const ingredients =
      typeof p.ingredients_text_cs === 'string' && p.ingredients_text_cs.trim()
        ? p.ingredients_text_cs.trim().slice(0, 600)
        : typeof p.ingredients_text === 'string' && p.ingredients_text.trim()
          ? p.ingredients_text.trim().slice(0, 600)
          : undefined;
    return {
      code,
      name: String(rawName).slice(0, 96),
      brand: parseApiBrand(p.brands),
      pack: typeof p.quantity === 'string' && p.quantity.trim() ? p.quantity.trim().slice(0, 40) : undefined,
      countries,
      categories: rawCatsArr.length ? rawCatsArr.slice(0, 20) : undefined,
      ingredients,
      nova: [1, 2, 3, 4].includes(Number(p.nova_group)) ? Number(p.nova_group) : undefined,
      image: productImage(p.image_front_small_url),
      kcal: pickNum(nut?.['energy-kcal_100g']),
      protein: pickNum(nut?.proteins_100g),
      carbs: pickNum(nut?.carbohydrates_100g),
      fat: pickNum(nut?.fat_100g),
      sugars: pickNum(nut?.sugars_100g),
      fromCache: false,
    };
  } catch {
    return null;
  }
}

async function fetchOffSearch(queryText: string, pageSize: number, signal: AbortSignal): Promise<CatalogHit[]> {
  const fields =
    'code,product_name,product_name_cs,brands,quantity,countries,categories_tags,ingredients_text_cs,ingredients_text,nova_group,nutriments,image_front_small_url';
  const url =
    'https://search.openfoodfacts.org/search?langs=cs,en&page_size=' +
    pageSize +
    '&fields=' +
    fields +
    '&q=' +
    encodeURIComponent(queryText);
  const res = await fetch(url, {
    signal,
    headers: { 'User-Agent': 'Forma/0.5 Android personal pilot' },
  });
  if (!res.ok) throw Error('OFF search error ' + res.status);
  const json = await res.json();
  const hits: CatalogHit[] = [];
  if (Array.isArray(json?.hits)) {
    for (const raw of json.hits) {
      const mapped = apiHitToCatalogHit(raw);
      if (mapped) hits.push(mapped);
    }
  }
  return hits;
}

export async function searchCatalog(
  query: string,
  opts?: { localOnly?: boolean; brand?: string },
): Promise<{ items: CatalogHit[]; notice: string }> {
  const db = await (cache ??= openCache());
  const rows = await db.getAllAsync<{ body: string }>('SELECT body FROM product ORDER BY fetched DESC LIMIT 1000');
  const trimmed = query.trim();
  const normQ = normalizeText(trimmed);
  const brandFilter = opts?.brand ? normalizeText(opts.brand) : undefined;

  const localHits: CatalogHit[] = [];
  for (const r of rows) {
    try {
      const d = JSON.parse(r.body) as Draft;
      const hit = draftToCatalogHit(d);
      if (!hit) continue;
      if (brandFilter) {
        const bNorm = hit.brand ? normalizeText(hit.brand) : '';
        const nameNorm = normalizeText(hit.name);
        if (!bNorm.includes(brandFilter) && !nameNorm.includes(brandFilter)) continue;
        if (normQ && !nameNorm.includes(normQ) && !hit.code.includes(trimmed)) continue;
        localHits.push(hit);
      } else if (
        !normQ ||
        normalizeText(hit.name).includes(normQ) ||
        (hit.brand ? normalizeText(hit.brand).includes(normQ) : false) ||
        hit.code.includes(trimmed)
      ) {
        localHits.push(hit);
      }
    } catch {
      // skip corrupted cache row
    }
  }

  const finalize = (allHits: CatalogHit[]) =>
    opts?.brand
      ? groupBrandVariants(allHits, opts.brand)
      : dedupeCatalogHits(allHits, trimmed);

  if (opts?.localOnly || (!opts?.brand && trimmed.length < 2)) {
    return { items: finalize(localHits), notice: 'Dříve načtené výrobky' };
  }

  const searchKey = `${opts?.brand ? normalizeText(opts.brand) : ''}|${normQ}`;
  if (searchKey === lastSearchKey && Date.now() - lastSearchAt < 1000) {
    return {
      items: finalize(localHits),
      notice: 'Zkus hledání za okamžik. Zatím zobrazuji místní výsledky.',
    };
  }
  lastSearchKey = searchKey;
  lastSearchAt = Date.now();

  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), SEARCH_TIMEOUT_MS);

  try {
    let remote: CatalogHit[] = [];
    let anySucceeded = false;
    if (opts?.brand) {
      const cleanBrand = opts.brand.replace(/"/g, '').trim();
      try {
        const czBrandHits = await fetchOffSearch(`countries:"en:czech-republic" ${cleanBrand}`, 45, abort.signal);
        remote = [...remote, ...czBrandHits];
        anySucceeded = true;
      } catch {
        // Fallback to plain Astra query below
      }
      if (remote.length < 12) {
        try {
          const globalBrand = await fetchOffSearch(cleanBrand, 45, abort.signal);
          remote = [...remote, ...globalBrand];
          anySucceeded = true;
        } catch {
          // handled below if neither succeeded
        }
      }
      if (!anySucceeded) throw Error('OFF unavailable');
      if (normQ) {
        remote = remote.filter(
          (h) => normalizeText(h.name).includes(normQ) || (h.pack ? normalizeText(h.pack).includes(normQ) : false),
        );
      }
    } else {
      const cleanQ = trimmed.replace(/"/g, '');
      try {
        const czHits = await fetchOffSearch(`countries:"en:czech-republic" ${cleanQ}`, 35, abort.signal);
        remote = [...remote, ...czHits];
        anySucceeded = true;
      } catch {
        // Fallback to plain Astra query below
      }
      if (remote.length < 8) {
        try {
          const globalHits = await fetchOffSearch(cleanQ, 40, abort.signal);
          remote = [...remote, ...globalHits];
          anySucceeded = true;
        } catch {
          // handled below if neither succeeded
        }
      }
      if (!anySucceeded) throw Error('OFF unavailable');
    }

    const queryTokens = normQ.split(' ').filter((t) => t.length >= 2);
    const relevantRemote = !opts?.brand && queryTokens.length > 0
      ? remote.filter((h) => {
          const hay = normalizeText(`${h.name} ${h.brand ?? ''}`);
          if (isNonFoodProduct(h.name)) return false;
          const matchesQuery = queryTokens.some((qt) => hay.includes(qt));
          if (!matchesQuery) return false;
          // Prefer real front-of-pack product photos when present; skip garbage 1-char names
          return h.name.trim().length >= 3;
        })
      : remote;

    const withPhoto = relevantRemote.filter((h) => Boolean(h.image));
    const filteredRemote = withPhoto.length >= 5 ? withPhoto : relevantRemote;

    const merged = finalize([...localHits, ...filteredRemote]);
    if (normQ && !opts?.brand) {
      merged.sort((a, b) => {
        const aName = normalizeText(a.name);
        const bName = normalizeText(b.name);
        const aScore = (aName.startsWith(normQ) ? 30 : aName.includes(normQ) ? 15 : 0) + (a.image ? 4 : 0) + (a.kcal !== undefined ? 3 : 0);
        const bScore = (bName.startsWith(normQ) ? 30 : bName.includes(normQ) ? 15 : 0) + (b.image ? 4 : 0) + (b.kcal !== undefined ? 3 : 0);
        return bScore - aScore;
      });
    }
    return {
      items: merged,
      notice: merged.length
        ? opts?.brand
          ? `${merged.length} variant od výrobce ${opts.brand}`
          : `${merged.length} unikátních výrobků (upřednostněna ČR)`
        : 'Žádná shoda. Zkus jinou značku nebo sken.',
    };
  } catch {
    return {
      items: finalize(localHits),
      notice: 'Online katalog je nedostupný. Zobrazuji místní výsledky.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function searchFood(
  query: string,
  localOnly = false,
): Promise<{ items: Draft[]; notice: string }> {
  const res = await searchCatalog(query, { localOnly });
  return {
    items: res.items.map((h) =>
      h.raw ?? {
        kind: 'food',
        name: h.name,
        barcode: h.code,
        brand: h.brand,
        pack: h.pack,
        nova: h.nova,
        image: h.image,
      },
    ),
    notice: res.notice,
  };
}

export type LookupOptions = {
  forceRefresh?: boolean;
  onRetry?: () => void;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchOffProduct(code: string): Promise<
  | { kind: 'ok'; body: unknown }
  | { kind: 'not_found' }
  | { kind: 'retryable' }
  | { kind: 'failed' }
> {
  const ctl = new AbortController();
  const timeout = setTimeout(() => ctl.abort(), LOOKUP_TIMEOUT_MS);
  try {
    const response = await fetch(
      'https://world.openfoodfacts.org/api/v3.6/product/' +
        code +
        '?fields=code,product_name,product_name_cs,brands,quantity,nutrition,ingredients_text,ingredients_text_cs,nova_group,image_front_small_url,image_front_url',
      {
        headers: { 'User-Agent': 'Forma/0.5 (Android cz.forma.denik personal pilot)' },
        signal: ctl.signal,
      },
    );
    if (response.status === 404) return { kind: 'not_found' };
    if (response.status === 429 || response.status >= 500) return { kind: 'retryable' };
    if (!response.ok) return { kind: 'failed' };
    return { kind: 'ok', body: await response.json() };
  } catch {
    return { kind: 'retryable' };
  } finally {
    clearTimeout(timeout);
  }
}

export async function lookup(raw: string, type: string, opts?: LookupOptions): Promise<Draft> {
  const code = normalize(raw, type);
  const missing = (source: string): Draft => ({ kind: 'food', name: '', barcode: code, source });
  const db = await (cache ??= openCache());

  const hit = await db.getFirstAsync<{ body: string; fetched: number }>(
    'SELECT body,fetched FROM product WHERE code=?',
    code,
  );
  if (!opts?.forceRefresh && hit && Date.now() - hit.fetched < PRODUCT_TTL_MS) {
    return JSON.parse(hit.body);
  }

  if (!opts?.forceRefresh) {
    const nf = await db.getFirstAsync<{ fetched: number }>(
      'SELECT fetched FROM not_found WHERE code=?',
      code,
    );
    if (nf && Date.now() - nf.fetched < NOT_FOUND_TTL_MS) {
      return hit ? JSON.parse(hit.body) : missing('Výrobek v Open Food Facts chybí.');
    }
  }

  const fallback = () =>
    hit ? JSON.parse(hit.body) : missing('Databáze je nedostupná. Zkus to znovu nebo doplň etiketu ručně.');

  while (calls.length && Date.now() - calls[0] >= 60000) calls.shift();
  if (calls.length >= LOOKUP_RATE_LIMIT) return fallback();
  calls.push(Date.now());

  let result = await fetchOffProduct(code);
  if (result.kind === 'retryable') {
    opts?.onRetry?.();
    await sleep(LOOKUP_RETRY_DELAY_MS);
    result = await fetchOffProduct(code);
  }

  if (result.kind === 'not_found') {
    await db.runAsync('INSERT OR REPLACE INTO not_found VALUES(?,?)', code, Date.now());
    return hit ? JSON.parse(hit.body) : missing('Výrobek v Open Food Facts chybí.');
  }
  if (result.kind !== 'ok') {
    return fallback();
  }

  try {
    const product = fromOff(code, result.body);
    await db.runAsync('INSERT OR REPLACE INTO product VALUES(?,?,?)', code, Date.now(), JSON.stringify(product));
    await db.runAsync('DELETE FROM not_found WHERE code=?', code);
    return product;
  } catch {
    return fallback();
  }
}
