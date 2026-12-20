import type { IngId } from './recipes';

export type DietId =
  | 'primal'
  | 'ray_peat'
  | 'carnivore'
  | 'mediterranean'
  | 'athletic'
  | 'low_carb'
  | 'flexible';

export type DietAlert = {
  level: 'info' | 'warn';
  title: string;
  detail: string;
};

export type DietProfile = {
  id: DietId;
  name: { cs: string; en: string };
  shortName: { cs: string; en: string };
  tagline: { cs: string; en: string };
  description: { cs: string; en: string };
  accent: string;
  macroRatio: {
    proteinPct: number;
    carbsPct: number;
    fatPct: number;
  };
  focusNutrients: readonly ('protein' | 'calcium' | 'vitaminD' | 'magnesium' | 'zinc' | 'iron' | 'phosphorus' | 'fiber')[];
  preferredIngs: readonly IngId[];
  penalizedIngs: readonly IngId[];
  avoidSeedOils: boolean;
  flagNova4: boolean;
  caToPRatioNote?: string;
};

export const DIET_IDS: readonly DietId[] = [
  'primal',
  'ray_peat',
  'carnivore',
  'mediterranean',
  'athletic',
  'low_carb',
  'flexible',
];

export const DIETS: Record<DietId, DietProfile> = {
  primal: {
    id: 'primal',
    name: { cs: 'Primal (Maso, mléčné, ovoce, med)', en: 'Primal (Animal & Fruit)' },
    shortName: { cs: 'Primal', en: 'Primal' },
    tagline: { cs: 'Maso, vejce, mléčné, ovoce a med bez ultra-zpracování', en: 'Meat, eggs, dairy, fruit & honey' },
    description: {
      cs: 'Celistvé živočišné potraviny, mléčné výrobky, zralé ovoce a med. Omezuje vysoce zpracované potraviny (NOVA 4) a průmyslové oleje.',
      en: 'Whole animal foods, dairy, ripe fruit and honey. Minimizes NOVA 4 ultra-processed foods and seed oils.',
    },
    accent: '#FB923C',
    macroRatio: { proteinPct: 30, carbsPct: 32, fatPct: 38 },
    focusNutrients: ['protein', 'calcium', 'vitaminD', 'zinc'],
    preferredIngs: ['beef_steak', 'beef_ground', 'eggs', 'salmon', 'butter', 'tvaroh', 'yogurt', 'cheese', 'honey', 'berries', 'apple', 'orange', 'milk', 'kefir', 'liver'],
    penalizedIngs: [],
    avoidSeedOils: true,
    flagNova4: true,
  },
  ray_peat: {
    id: 'ray_peat',
    name: { cs: 'Ray Peat (Bioenergetická)', en: 'Ray Peat (Bioenergetic)' },
    shortName: { cs: 'Ray Peat', en: 'Ray Peat' },
    tagline: { cs: 'Mléčné s vápníkem, sladké ovoce, med, nízké PUFA', en: 'High-calcium dairy, ripe fruit, honey, low PUFA' },
    description: {
      cs: 'Podporuje buněčnou energii skrze snadno stravitelné cukry z ovoce a medu, mléčné výrobky s vysokým poměrem vápníku k fosforu, nasycené tuky (máslo) a nízký příjem PUFA.',
      en: 'Emphasizes bioenergetic metabolism: ripe fruit, orange juice, honey, calcium-rich dairy, butter, occasional liver, and very low PUFA.',
    },
    accent: '#F59E0B',
    macroRatio: { proteinPct: 24, carbsPct: 50, fatPct: 26 },
    focusNutrients: ['calcium', 'phosphorus', 'vitaminD', 'magnesium'],
    preferredIngs: ['milk', 'cheese', 'tvaroh', 'yogurt', 'orange', 'honey', 'apple', 'banana', 'butter', 'eggs', 'beef_steak', 'liver', 'kefir'],
    penalizedIngs: ['pork_loin'],
    avoidSeedOils: true,
    flagNova4: true,
    caToPRatioNote: 'Ray Peat sleduje vysoký vápník vůči fosforu (mléko, sýry, tvaroh) a omezení polynenasycených olejů (PUFA).',
  },
  carnivore: {
    id: 'carnivore',
    name: { cs: 'Carnivore (Živočišná)', en: 'Carnivore (Animal-Based)' },
    shortName: { cs: 'Carnivore', en: 'Carnivore' },
    tagline: { cs: 'Hovězí, vejce, ryby, máslo, tvrdé sýry a játra', en: 'Beef, eggs, fish, butter, hard cheese & liver' },
    description: {
      cs: 'Soustředí se čistě na maso, ryby, vejce, máslo, smetanu, tvrdé sýry a vnitřnosti s vysokou hustotou bílkovin, železa a zinku.',
      en: 'Focuses strictly on meat, fish, eggs, butter, cream, aged cheese and organs for dense protein, iron and zinc.',
    },
    accent: '#FB7185',
    macroRatio: { proteinPct: 38, carbsPct: 4, fatPct: 58 },
    focusNutrients: ['protein', 'iron', 'zinc', 'vitaminD'],
    preferredIngs: ['beef_steak', 'beef_ground', 'eggs', 'salmon', 'butter', 'cheese', 'cream', 'liver', 'pork_loin', 'chicken_thigh', 'turkey_breast'],
    penalizedIngs: ['banana', 'apple', 'orange', 'berries', 'honey'],
    avoidSeedOils: true,
    flagNova4: true,
  },
  mediterranean: {
    id: 'mediterranean',
    name: { cs: 'Středomořská', en: 'Mediterranean' },
    shortName: { cs: 'Středomořská', en: 'Mediterranean' },
    tagline: { cs: 'Ryby, fermentované mléčné, ovoce a vyvážené makra', en: 'Fish, fermented dairy, fruit & balanced macros' },
    description: {
      cs: 'Vyvážený celistvý styl s důrazem na ryby (omega-3), řecký jogurt, kefír, libové maso, čerstvé ovoce a dlouhodobou udržitelnost.',
      en: 'Balanced whole-food approach emphasizing fish (omega-3), Greek yogurt, kefir, poultry, fruit and sustainability.',
    },
    accent: '#14B8A6',
    macroRatio: { proteinPct: 26, carbsPct: 42, fatPct: 32 },
    focusNutrients: ['calcium', 'magnesium', 'vitaminD', 'fiber'],
    preferredIngs: ['salmon', 'yogurt', 'kefir', 'turkey_breast', 'chicken_thigh', 'cheese', 'orange', 'berries', 'apple', 'eggs', 'honey'],
    penalizedIngs: ['pork_loin'],
    avoidSeedOils: false,
    flagNova4: true,
  },
  athletic: {
    id: 'athletic',
    name: { cs: 'Sportovní celistvá', en: 'Whole-Food Athletic' },
    shortName: { cs: 'Sportovní', en: 'Athletic' },
    tagline: { cs: 'Vysoké bílkoviny a kvalitní sacharidy pro výkon', en: 'High protein & clean carbs for performance' },
    description: {
      cs: 'Navržená pro pravidelný silový trénink a regeneraci: vysoký podíl bílkovin a dobře stravitelných sacharidů okolo tréninku.',
      en: 'Built for regular strength training and recovery: high protein paired with clean carbs around workouts.',
    },
    accent: '#4F8CFF',
    macroRatio: { proteinPct: 32, carbsPct: 44, fatPct: 24 },
    focusNutrients: ['protein', 'magnesium', 'calcium', 'iron'],
    preferredIngs: ['turkey_breast', 'beef_steak', 'chicken_thigh', 'eggs', 'tvaroh', 'milk', 'banana', 'berries', 'honey', 'salmon', 'yogurt'],
    penalizedIngs: [],
    avoidSeedOils: true,
    flagNova4: true,
  },
  low_carb: {
    id: 'low_carb',
    name: { cs: 'Nízkosacharidová (Low-Carb)', en: 'Low-Carb Whole Food' },
    shortName: { cs: 'Low-Carb', en: 'Low-Carb' },
    tagline: { cs: 'Stabilní energie z bílkovin a zdravých tuků', en: 'Steady energy from protein & healthy fats' },
    description: {
      cs: 'Omezuje sladké ovoce a med, staví na mase, rybách, vejcích, másle, smetaně, tvarohu a bobulovém ovoci.',
      en: 'Limits sweet fruits and honey, focusing on meat, fish, eggs, butter, cream, cottage cheese and berries.',
    },
    accent: '#A855F7',
    macroRatio: { proteinPct: 32, carbsPct: 14, fatPct: 54 },
    focusNutrients: ['protein', 'magnesium', 'calcium', 'vitaminD'],
    preferredIngs: ['beef_ground', 'beef_steak', 'eggs', 'salmon', 'chicken_thigh', 'butter', 'cheese', 'cream', 'tvaroh', 'berries'],
    penalizedIngs: ['banana', 'honey', 'apple', 'orange'],
    avoidSeedOils: true,
    flagNova4: true,
  },
  flexible: {
    id: 'flexible',
    name: { cs: 'Flexibilní (Vlastní režim)', en: 'Flexible (Balanced)' },
    shortName: { cs: 'Flexibilní', en: 'Flexible' },
    tagline: { cs: 'Vyvážený základ bez přísných zákazů', en: 'Balanced whole-food base without strict rules' },
    description: {
      cs: 'Neutrální přehled makro- a mikroživin bez přísných dietních filtrů. Vhodné, pokud kombinuješ různé styly podle dne.',
      en: 'Neutral macro and micronutrient tracking without strict dietary filters. Ideal if you mix styles day to day.',
    },
    accent: '#10B981',
    macroRatio: { proteinPct: 28, carbsPct: 40, fatPct: 32 },
    focusNutrients: ['protein', 'calcium', 'vitaminD', 'magnesium'],
    preferredIngs: ['eggs', 'beef_steak', 'salmon', 'chicken_thigh', 'yogurt', 'tvaroh', 'berries', 'banana', 'apple', 'milk'],
    penalizedIngs: [],
    avoidSeedOils: false,
    flagNova4: false,
  },
};

export function isDietId(value: unknown): value is DietId {
  return typeof value === 'string' && (DIET_IDS as readonly string[]).includes(value);
}

export function getDietProfile(id?: DietId): DietProfile {
  return id && id in DIETS ? DIETS[id] : DIETS.primal;
}

const SEED_OIL_RE =
  /(slunečnicový olej|řepkový olej|sójový olej|kukuřičný olej|palmový olej|sunflower oil|rapeseed oil|canola oil|soybean oil|corn oil|vegetable oil)/i;
const ARTIFICIAL_SWEETENER_RE =
  /(aspartam|sukralóza|acesulfam|saccharin|sucralose|aspartame|acesulfame)/i;

/**
 * Advisory-only food inspection for the selected diet.
 * Never blocks logging eaten food (AGENTS.md invariant).
 */
export function checkFoodForDiet(
  food: { name?: string; nova?: number; ingredients?: string; carbs?: number; sugars?: number },
  dietId: DietId,
): DietAlert[] {
  const diet = getDietProfile(dietId);
  const alerts: DietAlert[] = [];
  const ingredients = food.ingredients ?? '';

  if (diet.flagNova4 && food.nova === 4) {
    alerts.push({
      level: 'warn',
      title: 'NOVA 4 · Vysoce zpracovaný výrobek',
      detail: `V režimu ${diet.shortName.cs} se vyplatí upřednostnit méně zpracované suroviny.`,
    });
  }

  if (diet.avoidSeedOils && SEED_OIL_RE.test(ingredients)) {
    alerts.push({
      level: 'warn',
      title: dietId === 'ray_peat' ? 'Obsahuje PUFA / rostlinný olej' : 'Obsahuje rostlinný olej',
      detail:
        dietId === 'ray_peat'
          ? 'Ray Peat omezuje polynenasycené oleje (řepkový, slunečnicový, sójový).'
          : 'Ve složení byl nalezen průmyslový rostlinný olej.',
    });
  }

  if (diet.flagNova4 && ARTIFICIAL_SWEETENER_RE.test(ingredients)) {
    alerts.push({
      level: 'info',
      title: 'Umělé sladidlo ve složení',
      detail: 'Obsahuje náhradní sladidlo. Záznam můžeš normálně uložit.',
    });
  }

  if (dietId === 'carnivore' && typeof food.carbs === 'number' && food.carbs > 12) {
    alerts.push({
      level: 'info',
      title: 'Vyšší obsah sacharidů (Carnivore)',
      detail: `Tato položka má ${Math.round(food.carbs)} g sacharidů / 100 jednotek.`,
    });
  }

  if (dietId === 'low_carb' && typeof food.carbs === 'number' && food.carbs > 25) {
    alerts.push({
      level: 'info',
      title: 'Vyšší sacharidy (Low-Carb)',
      detail: `Obsahuje ${Math.round(food.carbs)} g sacharidů / 100 jednotek.`,
    });
  }

  return alerts;
}

export type FoodVerdict = {
  verdict: 'clean' | 'caution' | 'avoid' | 'unknown';
  badge: string;
  inferred: boolean;
  reasons: string[];
  alternatives: string[];
};

const CONFECT_RE =
  /(adventni kalendar|advent calendar|cokolad|chocolate|bonbon|candy|gummy|gumidk|haribo|milka|oreo|kinder|snickers|mars\b|twix|bounty|susenk|biscuit|cookie|oplatk|wafer|tycink|chips|krupk|bramburk|crisps|limonad|cola\b|pepsi|fanta|sprite|energy\b|monster|red bull|zmrzlin|ice cream|nutella|sladkost|cukrovink|pralink|karamel|marshmallow|donuts|koblih|croissant|lollipop|lizatk)/i;
const PROCESSED_MEAT_RE =
  /(parky|salam|klobas|pastika|lunchmeat|hot dog|instantni|polotovar|taveny syr|margarin|margarine|majonez|dresink|ketchup|kecup|smetanovy krem|smesi na)/i;
const SWEET_CAT_TAGS_RE =
  /(chocolates|confectioneries|candies|biscuits|cakes|desserts|sodas|sweetened-beverages|energy-drinks|snacks|chips|ice-creams|advent-calendars)/i;
const WHOLE_FRUIT_OR_HONEY_RE =
  /^(jablk|banan|pomeranc|boruvk|malin|jahod|hrusk|med\b|kvetovy med|lesni med|apple|banana|orange|honey)/i;

function normDietText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Honest advisory classifier for catalog products.
 * Never invents an unverified NOVA 4 label when OFF omits `nova` — uses `inferred: true`.
 */
export function classifyCatalogFood(
  food: {
    name?: string;
    brand?: string;
    nova?: number;
    ingredients?: string;
    categories?: readonly string[];
    carbs?: number;
    sugars?: number;
  },
  dietId: DietId,
): FoodVerdict {
  const diet = getDietProfile(dietId);
  const nameNorm = normDietText(food.name ?? '');
  const catsNorm = normDietText((food.categories ?? []).join(' '));
  const ingNorm = normDietText(food.ingredients ?? '');
  const alerts = checkFoodForDiet(food, dietId);
  const reasons: string[] = alerts.map((a) => `${a.title}: ${a.detail}`);

  const isWholeSweet = WHOLE_FRUIT_OR_HONEY_RE.test(nameNorm);
  const looksConfect = !isWholeSweet && (CONFECT_RE.test(nameNorm) || SWEET_CAT_TAGS_RE.test(catsNorm));
  const looksProcessed = PROCESSED_MEAT_RE.test(nameNorm) || PROCESSED_MEAT_RE.test(ingNorm);
  const highSugar = !isWholeSweet && typeof food.sugars === 'number' && food.sugars >= 18;

  if (food.nova === 4 && diet.flagNova4) {
    return {
      verdict: 'avoid',
      badge: 'NOVA 4',
      inferred: false,
      reasons: reasons.length ? reasons : ['Open Food Facts označuje výrobek jako NOVA 4 (vysoce zpracovaný).'],
      alternatives: ['Plnotučný tvaroh s medem a ovocem', 'Řecký jogurt s borůvkami', 'Tvrdý sýr a jablko'],
    };
  }

  if (looksConfect && dietId !== 'flexible') {
    if (!reasons.some((r) => /cukrovink|sladkost|adventn|zpracovan/i.test(r))) {
      const label = /advent/.test(nameNorm) ? 'Adventní kalendář / cukrovinka' : 'Sladkost / cukrovinka';
      reasons.unshift(`${label} — vysoce zpracovaná potravina s přidaným cukrem.`);
    }
    return {
      verdict: 'avoid',
      badge: 'Cukrovinka',
      inferred: true,
      reasons,
      alternatives: ['Tvaroh s květovým medem', 'Plnotučný jogurt + banán', 'Kvalitní vysokoprocentní čokoláda (85 %+) v malém množství'],
    };
  }

  if (looksProcessed && diet.flagNova4) {
    if (!reasons.some((r) => /zpracovan|polotovar/i.test(r))) {
      reasons.unshift('Pravděpodobně průmyslově zpracovaný výrobek nebo uzenina.');
    }
    return {
      verdict: 'caution',
      badge: 'Zpracované',
      inferred: true,
      reasons,
      alternatives: ['Čistá hovězí roštěná nebo mleté maso', 'Vejce a vyzrálý tvrdý sýr', 'Krůtí prsa nebo losos'],
    };
  }

  if (alerts.some((a) => a.level === 'warn')) {
    return {
      verdict: 'caution',
      badge: 'Pozor',
      inferred: false,
      reasons,
      alternatives: ['Máslo 82 % místo rostlinných tuků', 'Celistvý mléčný výrobek bez aditiv'],
    };
  }

  if (highSugar && dietId !== 'flexible') {
    reasons.unshift(`Vysoký podíl cukru (${Math.round(food.sugars ?? 0)} g / 100).`);
    return {
      verdict: 'caution',
      badge: 'Vysoký cukr',
      inferred: true,
      reasons,
      alternatives: ['Čerstvé ovoce (pomeranč, borůvky, jablko)', 'Neslazený kefír nebo řecký jogurt'],
    };
  }

  if (alerts.length > 0) {
    return {
      verdict: 'caution',
      badge: 'Poznámka',
      inferred: false,
      reasons,
      alternatives: ['Vyber variantu s kratším složením'],
    };
  }

  const wholeSignal =
    /(mlek|tvaroh|jogurt|kefir|syr|masl|vejc|hovez|kuret|kruti|losos|ryb|jablk|banan|pomeranc|boruvk|med\b|milk|yogurt|cheese|butter|egg|beef|salmon)/i.test(
      nameNorm,
    ) || food.nova === 1;

  if (wholeSignal) {
    return {
      verdict: 'clean',
      badge: 'Vhodné',
      inferred: food.nova === undefined,
      reasons: [`Dobře zapadá do režimu ${diet.shortName.cs}.`],
      alternatives: [],
    };
  }

  return {
    verdict: 'unknown',
    badge: 'Neznámé',
    inferred: true,
    reasons: ['U výrobku chybí úplné složení / NOVA. Zkontroluj etiketu nebo použij AI hodnocení.'],
    alternatives: [],
  };
}

export function buildLocalProductReview(
  food: {
    name?: string;
    brand?: string;
    nova?: number;
    ingredients?: string;
    categories?: readonly string[];
    kcal?: number;
    protein?: number;
    carbs?: number;
    fat?: number;
    sugars?: number;
  },
  dietId: DietId,
): string {
  const diet = getDietProfile(dietId);
  const verdict = classifyCatalogFood(food, dietId);
  const lines: string[] = [];
  const head = food.brand ? `${food.name ?? 'Výrobek'} (${food.brand})` : food.name ?? 'Výrobek';
  lines.push(`Hodnocení pro režim ${diet.shortName.cs}: ${head}`);
  lines.push(`Verdikt: ${verdict.badge}${verdict.inferred ? ' (odhad z názvu a údajů)' : ' (podle dat OFF)'}`);

  if (food.kcal !== undefined || food.protein !== undefined || food.sugars !== undefined) {
    const parts: string[] = [];
    if (food.kcal !== undefined) parts.push(`${Math.round(food.kcal)} kcal`);
    if (food.protein !== undefined) parts.push(`bílkoviny ${food.protein} g`);
    if (food.carbs !== undefined) parts.push(`sacharidy ${food.carbs} g`);
    if (food.sugars !== undefined) parts.push(`cukry ${food.sugars} g`);
    if (food.fat !== undefined) parts.push(`tuky ${food.fat} g`);
    lines.push(`Na 100 g/ml: ${parts.join(' · ')}`);
  }

  for (const r of verdict.reasons) {
    lines.push(`• ${r}`);
  }

  if (verdict.alternatives.length > 0) {
    lines.push(`Čistší alternativa: ${verdict.alternatives.join(', ')}.`);
  }
  return lines.join('\n');
}
