import type { DietId } from './diets';
import type { ExclusionFlag } from './onboarding';

export type FoodCategory = 'beef' | 'poultry' | 'fish' | 'eggs' | 'dairy' | 'fruit' | 'mixed';

export type IngId =
  | 'beef_steak'
  | 'beef_ground'
  | 'eggs'
  | 'salmon'
  | 'chicken_thigh'
  | 'turkey_breast'
  | 'butter'
  | 'yogurt'
  | 'tvaroh'
  | 'cheese'
  | 'cream'
  | 'honey'
  | 'banana'
  | 'berries'
  | 'apple'
  | 'orange'
  | 'milk'
  | 'kefir'
  | 'liver'
  | 'pork_loin';

export type Ing = {
  id: IngId;
  name: string;
  kcal: number;
  p: number;
  c: number;
  f: number;
  ca?: number;
  defKc: number;
  defG: number;
  unit: 'g' | 'ml';
  category: FoodCategory;
  image?: string;
  dealQuery: string;
};

export type DealLink = {
  store: string;
  url: string;
};

export function buildDealLinks(query: string): DealLink[] {
  const q = encodeURIComponent(query.trim());
  return [
    { store: 'Kupi.cz · Akce', url: `https://www.kupi.cz/hledej?f=${q}` },
    { store: 'Košík.cz', url: `https://www.kosik.cz/vyhledavani?search=${q}` },
    { store: 'Rohlík.cz', url: `https://www.rohlik.cz/hledat?q=${q}` },
  ];
}

export type ShoppingItemCost = {
  id: IngId;
  packs: number;
  packG: number;
  unitKc: number;
  packCostH: number;
  consumedCostH: number;
};

export type ShoppingCostSummary = {
  byId: Partial<Record<IngId, ShoppingItemCost>>;
  totalPacksH: number;
  totalConsumedH: number;
};

export function calcShoppingCost(
  toBuy: readonly { id: IngId; buyG: number }[],
  prices?: Partial<Record<IngId, PriceCfg>>,
): ShoppingCostSummary {
  const byId: Partial<Record<IngId, ShoppingItemCost>> = {};
  let totalPacksH = 0;
  let totalConsumedH = 0;

  for (const row of toBuy) {
    if (row.buyG <= 0) continue;
    const ing = INGS[row.id];
    const unitKc = prices?.[row.id]?.kc && prices[row.id]!.kc! > 0 ? prices[row.id]!.kc! : ing.defKc;
    const packG = prices?.[row.id]?.g && prices[row.id]!.g! > 0 ? prices[row.id]!.g! : ing.defG;
    const packs = Math.ceil(row.buyG / packG);
    const packCostH = Math.round(packs * unitKc * 100);
    const consumedCostH = Math.round((row.buyG / packG) * unitKc * 100);
    byId[row.id] = { id: row.id, packs, packG, unitKc, packCostH, consumedCostH };
    totalPacksH += packCostH;
    totalConsumedH += consumedCostH;
  }

  return { byId, totalPacksH, totalConsumedH };
}

export type PriceCfg = { kc: number | null; g: number | null };

export type Recipe = {
  id: string;
  name: string;
  tag: string;
  category: FoodCategory;
  tags: string[];
  mins: number;
  items: [IngId, number][];
  steps: string[];
  safety: string;
  image?: string;
  diets?: readonly DietId[];
};

export type RatingTag = 'tasty' | 'quick' | 'filling' | 'repeat' | 'too_heavy' | 'expensive';
export type RecipeRating = { recipeId: string; stars: 1 | 2 | 3 | 4 | 5; tags: RatingTag[]; at: number };
export type SwipeRecord = { recipeId: string; decision: 'like' | 'pass'; at: number };

export type PlannerState = {
  remKcal: string;
  remProt: string;
  budget: string;
  favs: IngId[];
  selected: Record<string, number>;
  prices: Partial<Record<IngId, PriceCfg>>;
  ratings?: RecipeRating[];
  swipes?: SwipeRecord[];
  pantryOnly?: boolean;
};

export const INGS: Record<IngId, Ing> = {
  beef_steak: { id: 'beef_steak', name: 'Hovězí roštěná', kcal: 190, p: 21, c: 0, f: 11, ca: 8, defKc: 145, defG: 300, unit: 'g', category: 'beef', image: 'https://www.themealdb.com/images/ingredients/Beef-Small.png', dealQuery: 'hovězí steak' },
  beef_ground: { id: 'beef_ground', name: 'Mleté hovězí 85/15', kcal: 215, p: 19, c: 0, f: 15, ca: 11, defKc: 129, defG: 500, unit: 'g', category: 'beef', image: 'https://www.themealdb.com/images/ingredients/Minced%20Beef-Small.png', dealQuery: 'mleté hovězí' },
  eggs: { id: 'eggs', name: 'Vejce celá', kcal: 143, p: 13, c: 1, f: 10, ca: 56, defKc: 65, defG: 600, unit: 'g', category: 'eggs', image: 'https://www.themealdb.com/images/ingredients/Eggs-Small.png', dealQuery: 'vejce' },
  salmon: { id: 'salmon', name: 'Losos filet', kcal: 208, p: 20, c: 0, f: 13, ca: 9, defKc: 159, defG: 300, unit: 'g', category: 'fish', image: 'https://www.themealdb.com/images/ingredients/Salmon-Small.png', dealQuery: 'losos filet' },
  chicken_thigh: { id: 'chicken_thigh', name: 'Kuřecí stehenní řízky', kcal: 165, p: 19, c: 0, f: 10, ca: 9, defKc: 115, defG: 500, unit: 'g', category: 'poultry', image: 'https://www.themealdb.com/images/ingredients/Chicken%20Thighs-Small.png', dealQuery: 'kuřecí stehenní řízky' },
  turkey_breast: { id: 'turkey_breast', name: 'Krůtí prsa', kcal: 114, p: 24, c: 0, f: 1.5, ca: 11, defKc: 139, defG: 500, unit: 'g', category: 'poultry', image: 'https://www.themealdb.com/images/ingredients/Turkey%20Mince-Small.png', dealQuery: 'krůtí prsa' },
  butter: { id: 'butter', name: 'Máslo 82 %', kcal: 717, p: 0.8, c: 0.6, f: 81, ca: 24, defKc: 65, defG: 250, unit: 'g', category: 'dairy', image: 'https://www.themealdb.com/images/ingredients/Butter-Small.png', dealQuery: 'máslo 250g' },
  yogurt: { id: 'yogurt', name: 'Řecký jogurt 10 %', kcal: 126, p: 6, c: 4, f: 10, ca: 115, defKc: 55, defG: 400, unit: 'g', category: 'dairy', image: 'https://www.themealdb.com/images/ingredients/Greek%20Yogurt-Small.png', dealQuery: 'řecký jogurt' },
  tvaroh: { id: 'tvaroh', name: 'Plnotučný tvaroh', kcal: 132, p: 11, c: 4, f: 8, ca: 95, defKc: 32, defG: 250, unit: 'g', category: 'dairy', image: 'https://www.themealdb.com/images/ingredients/Ricotta-Small.png', dealQuery: 'tvaroh plnotučný' },
  cheese: { id: 'cheese', name: 'Tvrdý sýr 45 %', kcal: 355, p: 25, c: 1, f: 28, ca: 720, defKc: 69, defG: 200, unit: 'g', category: 'dairy', image: 'https://www.themealdb.com/images/ingredients/Cheddar%20Cheese-Small.png', dealQuery: 'tvrdý sýr eidam' },
  cream: { id: 'cream', name: 'Smetana 33 %', kcal: 315, p: 2.2, c: 3, f: 33, ca: 65, defKc: 38, defG: 250, unit: 'ml', category: 'dairy', image: 'https://www.themealdb.com/images/ingredients/Heavy%20Cream-Small.png', dealQuery: 'smetana ke šlehání' },
  honey: { id: 'honey', name: 'Květový med', kcal: 304, p: 0.3, c: 82, f: 0, ca: 6, defKc: 180, defG: 500, unit: 'g', category: 'fruit', image: 'https://www.themealdb.com/images/ingredients/Honey-Small.png', dealQuery: 'med květový' },
  banana: { id: 'banana', name: 'Banán', kcal: 89, p: 1.1, c: 23, f: 0.3, ca: 5, defKc: 39, defG: 1000, unit: 'g', category: 'fruit', image: 'https://www.themealdb.com/images/ingredients/Banana-Small.png', dealQuery: 'banány' },
  berries: { id: 'berries', name: 'Borůvky', kcal: 57, p: 0.7, c: 14, f: 0.3, ca: 6, defKc: 59, defG: 250, unit: 'g', category: 'fruit', image: 'https://www.themealdb.com/images/ingredients/Blueberries-Small.png', dealQuery: 'borůvky' },
  apple: { id: 'apple', name: 'Jablko', kcal: 52, p: 0.3, c: 14, f: 0.2, ca: 6, defKc: 45, defG: 1000, unit: 'g', category: 'fruit', image: 'https://www.themealdb.com/images/ingredients/Apples-Small.png', dealQuery: 'jablka' },
  orange: { id: 'orange', name: 'Pomeranč', kcal: 47, p: 0.9, c: 12, f: 0.1, ca: 40, defKc: 49, defG: 1000, unit: 'g', category: 'fruit', image: 'https://www.themealdb.com/images/ingredients/Orange-Small.png', dealQuery: 'pomeranče' },
  milk: { id: 'milk', name: 'Plnotučné mléko 3,5 %', kcal: 64, p: 3.2, c: 4.7, f: 3.5, ca: 120, defKc: 32, defG: 1000, unit: 'ml', category: 'dairy', image: 'https://www.themealdb.com/images/ingredients/Milk-Small.png', dealQuery: 'plnotučné mléko' },
  kefir: { id: 'kefir', name: 'Kefírové mléko', kcal: 58, p: 3.3, c: 4.5, f: 3.0, ca: 120, defKc: 39, defG: 500, unit: 'ml', category: 'dairy', image: 'https://www.themealdb.com/images/ingredients/Buttermilk-Small.png', dealQuery: 'kefírové mléko' },
  liver: { id: 'liver', name: 'Hovězí játra', kcal: 135, p: 20.4, c: 3.9, f: 3.6, ca: 5, defKc: 69, defG: 500, unit: 'g', category: 'beef', image: 'https://www.themealdb.com/images/ingredients/Beef-Small.png', dealQuery: 'hovězí játra' },
  pork_loin: { id: 'pork_loin', name: 'Vepřová kotleta bez kosti', kcal: 143, p: 21, c: 0, f: 6.2, ca: 6, defKc: 109, defG: 500, unit: 'g', category: 'beef', image: 'https://www.themealdb.com/images/ingredients/Pork-Small.png', dealQuery: 'vepřová kotleta' },
};

export const ING_LIST: Ing[] = Object.values(INGS);
export const MULTS = [0.5, 1, 1.5, 2];

export const RECIPES: Recipe[] = [
  {
    id: 'steak_apple',
    name: 'Hovězí steak na másle s jablkem a medem',
    tag: 'Hovězí',
    category: 'beef',
    image: 'https://www.themealdb.com/images/media/meals/vussxq1511882648.jpg/preview',
    tags: ['vysoký protein', 'slané i sladké'],
    mins: 18,
    items: [['beef_steak', 220], ['butter', 20], ['apple', 120], ['honey', 10]],
    steps: [
      'Steak osuš papírovou utěrkou a zlehka osol.',
      'Na rozpáleném másle opeč maso z obou stran dozlatova a nech chvíli odpočinout.',
      'Ve výpeku krátce podus plátky jablka do změknutí a zakápni medem.',
    ],
    safety: 'Syrové maso krájej na odděleném prkénku od ovoce; steak tepelně uprav podle preference s dobře zataženým povrchem.',
  },
  {
    id: 'ground_eggs',
    name: 'Mleté hovězí s volskými oky a sýrem',
    tag: 'Hovězí + vejce',
    category: 'beef',
    image: 'https://www.themealdb.com/images/media/meals/44bzep1761848278.jpg/preview',
    tags: ['vysoký protein', 'syté', 'vápník'],
    mins: 16,
    items: [['beef_ground', 200], ['eggs', 120], ['cheese', 35], ['butter', 10]],
    steps: [
      'Mleté hovězí zprudka opeč na másle, rozdrob vařečkou a osol.',
      'V pánvi udělej dva důlky, vyklepni vejce a přikryj poklicí.',
      'Před podáváním posyp nahrubo nastrouhaným sýrem a nech rozpustit.',
    ],
    safety: 'Mleté hovězí vždy propeč zcela skrz bez růžového středu; po manipulaci se syrovým masem a skořápkami umyj ruce i náčiní.',
  },
  {
    id: 'salmon_orange',
    name: 'Losos na másle s pomerančovo-medovou glazurou',
    tag: 'Losos',
    category: 'fish',
    image: 'https://www.themealdb.com/images/media/meals/xxyupu1468262513.jpg/preview',
    tags: ['omega-3', 'rychlé', 'vitamin D'],
    mins: 15,
    items: [['salmon', 180], ['butter', 15], ['orange', 100], ['honey', 12]],
    steps: [
      'Filet lososa osuš, osol a polož kůží dolů na rozehřáté máslo.',
      'Opékej pomalu do křupavé kůže, pak otoč a přelij čerstvou šťávou z pomeranče s medem.',
      'Krátce zredukuj glazuru a přelij jí hotovou rybu na talíři.',
    ],
    safety: 'Lososa uchovávej v chladu do přípravy a opékej, dokud maso není neprůhledné a snadno se neodděluje vidličkou.',
  },
  {
    id: 'chicken_cream',
    name: 'Kuřecí stehenní kousky ve smetaně se sýrem',
    tag: 'Drůbež',
    category: 'poultry',
    image: 'https://www.themealdb.com/images/media/meals/syqypv1486981727.jpg/preview',
    tags: ['krémové', 'syté', 'vápník'],
    mins: 22,
    items: [['chicken_thigh', 220], ['cream', 80], ['butter', 15], ['cheese', 25]],
    steps: [
      'Kuřecí maso nakrájej na kostky, osol a opeč na másle dozlatova.',
      'Přilij smetanu, stáhni plamen a nech omáčku pomalu zhoustnout.',
      'Vmíchej nastrouhaný sýr do hladké omáčky a ihned podávej.',
    ],
    safety: 'Drůbež vždy zcela tepelně uprav, dokud šťáva není čirá a maso uvnitř bílé; prkénko po syrovém kuřeti ihned důkladně umyj.',
  },
  {
    id: 'turkey_banana',
    name: 'Krůtí plátky na másle s teplým banánem',
    tag: 'Drůbež',
    category: 'poultry',
    image: 'https://www.themealdb.com/images/media/meals/ypuxtw1511297463.jpg/preview',
    tags: ['rychlé', 'libové', 'vysoký protein'],
    mins: 15,
    items: [['turkey_breast', 200], ['butter', 15], ['banana', 120], ['honey', 10]],
    steps: [
      'Krůtí prsa nakrájej na tenčí plátky, osol a opeč na části másla z obou stran.',
      'Maso odlož na teplý talíř a na zbytku másla krátce opeč kolečka banánu.',
      'Banán lehce přelij medem a podávej vedle krůtích plátků.',
    ],
    safety: 'Krůtí maso důkladně propeč bez růžových míst a pro krájení ovoce použij čistý nůž i desku.',
  },
  {
    id: 'scramble_tvaroh',
    name: 'Míchaná vejce na másle s tvarohem a borůvkami',
    tag: 'Vejce + mléčné',
    category: 'eggs',
    image: 'https://www.themealdb.com/images/media/meals/utxryw1511721587.jpg/preview',
    tags: ['snídaně', 'rychlé', 'syté'],
    mins: 10,
    items: [['eggs', 180], ['butter', 15], ['tvaroh', 120], ['berries', 80], ['honey', 10]],
    steps: [
      'Vejce rozšlehej se špetkou soli a pomalu míchej na rozpuštěném másle do krémova.',
      'Do misky dej vychlazený tvaroh, přidej opláchnuté borůvky a zakápni medem.',
      'Podávej teplá vejce spolu se sladkým tvarohovým doplňkem.',
    ],
    safety: 'Vejce tepelně uprav do zpevnění bílků, borůvky důkladně omyj a tvaroh nech v chladu až do servírování.',
  },
  {
    id: 'yogurt_bowl',
    name: 'Řecký jogurt s banánem, borůvkami a medem',
    tag: 'Mléčné + ovoce',
    category: 'dairy',
    image: 'https://www.themealdb.com/images/media/meals/y2irzl1585563479.jpg/preview',
    tags: ['rychlé', 'bez vaření', 'sladké'],
    mins: 5,
    items: [['yogurt', 250], ['banana', 120], ['berries', 90], ['honey', 20]],
    steps: [
      'Do misky naber hustý řecký jogurt.',
      'Přidej na kolečka nakrájený banán a opláchnuté borůvky.',
      'Navrch přelij květovým medem a ihned podávej.',
    ],
    safety: 'Ovoce před podáváním pečlivě opláchni pod tekoucí vodou a jogurt spotřebuj čerstvý z lednice.',
  },
  {
    id: 'tvaroh_apple',
    name: 'Tvarohový pohár s jablkem, smetanou a medem',
    tag: 'Mléčné + ovoce',
    category: 'dairy',
    image: 'https://www.themealdb.com/images/media/meals/stnxzp1784835840.jpg/preview',
    tags: ['rychlé', 'bez vaření', 'sladké'],
    mins: 7,
    items: [['tvaroh', 220], ['cream', 40], ['apple', 130], ['honey', 18]],
    steps: [
      'Tvaroh jemně promíchej se smetanou do nadýchaného krému.',
      'Jablko nakrájej na malé kostičky a vmíchej do poháru.',
      'Zakápni medem a nech chvilku rozležet v chladu nebo sněz ihned.',
    ],
    safety: 'Jablko důkladně omyj, mléčné složky uchovávej v chladu a hotový pohár nenechávej dlouho při pokojové teplotě.',
  },
  {
    id: 'cheese_omelette',
    name: 'Sýrová omeleta se smetanou a pomerančem',
    tag: 'Vejce',
    category: 'eggs',
    image: 'https://www.themealdb.com/images/media/meals/yvpuuy1511797244.jpg/preview',
    tags: ['snídaně', 'rychlé', 'vápník'],
    mins: 12,
    items: [['eggs', 180], ['cheese', 45], ['cream', 30], ['butter', 12], ['orange', 110]],
    steps: [
      'Vejce rozšlehej se smetanou a špetkou soli.',
      'Nalij na máslo, posyp sýrem a pomalu opeč, pak omeletu přelož.',
      'Podávej s oloupanými měsíčky čerstvého pomeranče.',
    ],
    safety: 'Omeletu propeč tak, aby uvnitř nezůstala syrová tekutá směs, a po rozklepání vajec si umyj ruce.',
  },
  {
    id: 'beef_yogurt',
    name: 'Hovězí pánev s medovým jablkem a řeckým jogurtem',
    tag: 'Hovězí + mléčné',
    category: 'beef',
    image: 'https://www.themealdb.com/images/media/meals/ursuup1487348423.jpg/preview',
    tags: ['syté', 'vysoký protein'],
    mins: 18,
    items: [['beef_ground', 180], ['apple', 110], ['butter', 12], ['yogurt', 100], ['honey', 10]],
    steps: [
      'Mleté hovězí opeč na másle dozlatova a osol.',
      'Přidej kostky jablka, krátce prohřej a zjemni lžičkou medu.',
      'Na talíři doplň lžící studeného řeckého jogurtu.',
    ],
    safety: 'Mleté hovězí vždy propeč zcela bez růžového středu a studený jogurt přidej až na hotové jídlo na talíři.',
  },
  {
    id: 'milk_honey_banana',
    name: 'Mléčný koktejl s banánem, medem a tvarohem',
    tag: 'Mléčné + ovoce',
    category: 'dairy',
    image: 'https://www.themealdb.com/images/media/meals/sywswr1511383814.jpg/preview',
    tags: ['bez vaření', 'rychlé', 'po tréninku', 'vápník'],
    mins: 4,
    items: [['milk', 300], ['tvaroh', 125], ['banana', 110], ['honey', 15]],
    steps: [
      'Nalij vychlazené plnotučné mléko do mixéru.',
      'Přidej tvaroh, nakrájený banán a med.',
      'Rozmixuj do hladka a ihned vypij.',
    ],
    safety: 'Mléko a tvaroh uchovávej v chladu a hotový koktejl spotřebuj do hodiny.',
  },
  {
    id: 'kefir_berry_bowl',
    name: 'Kefírová miska s borůvkami, tvarohem a medem',
    tag: 'Mléčné + ovoce',
    category: 'dairy',
    image: 'https://www.themealdb.com/images/media/meals/rpvptu1511641092.jpg/preview',
    tags: ['bez vaření', 'rychlé', 'vápník'],
    mins: 4,
    items: [['kefir', 250], ['tvaroh', 120], ['berries', 100], ['honey', 12]],
    steps: [
      'Smíchej kefír s tvarohem do hladké krémové základny.',
      'Přidej omyté borůvky a zakápni medem.',
      'Podávej dobře vychlazené.',
    ],
    safety: 'Kefír i tvaroh nech v lednici až do přípravy a ovoce vždy opláchni.',
  },
  {
    id: 'beef_liver_apple',
    name: 'Hovězí játra na másle s karamelizovaným jablkem',
    tag: 'Vnitřnosti',
    category: 'beef',
    image: 'https://www.themealdb.com/images/media/meals/hob03q1780264260.jpg/preview',
    tags: ['mikroživiny', 'železo', 'vysoký protein'],
    mins: 14,
    items: [['liver', 150], ['butter', 20], ['apple', 140], ['honey', 8]],
    steps: [
      'Játra očisti, nakrájej na plátky a osuš.',
      'Na másle krátce podus plátky jablka s kapkou medu a dej stranou.',
      'Játra zprudka opeč z obou stran a osol až po sundání z ohně.',
    ],
    safety: 'Játra důkladně propeč (nejez syrová) a zařazuj je s mírou — kvůli velmi vysokému obsahu retinolu (vitaminu A) se nedoporučují každý den.',
  },
  {
    id: 'pork_loin_orange',
    name: 'Vepřová kotleta na másle s pomerančovým máslem',
    tag: 'Vepřové',
    category: 'beef',
    image: 'https://www.themealdb.com/images/media/meals/lwsnkl1604181187.jpg/preview',
    tags: ['vysoký protein', 'rychlé', 'syté'],
    mins: 16,
    items: [['pork_loin', 210], ['butter', 15], ['orange', 110], ['honey', 8]],
    steps: [
      'Kotletu zlehka osol a osuš papírovou utěrkou.',
      'Opeč na rozpáleném másle z obou stran dozlatova a krátce nech odpočinout.',
      'Ve výpeku krátce prohřej měsíčky pomeranče s lžičkou medu a přelij maso.',
    ],
    safety: 'Vepřové maso vždy důkladně propeč skrz a udržuj oddělené prkénko od čerstvého ovoce.',
  },
  {
    id: 'cottage_eggs_cheese',
    name: 'Zapečená vejce se smetanou, sýrem a jablkem',
    tag: 'Vejce + mléčné',
    category: 'eggs',
    image: 'https://www.themealdb.com/images/media/meals/hqaejl1695738653.jpg/preview',
    tags: ['snídaně', 'vápník', 'syté'],
    mins: 18,
    items: [['eggs', 180], ['cheese', 50], ['cream', 40], ['butter', 8], ['apple', 90]],
    steps: [
      'Zapékací misku vymaž máslem, rozklepni vejce a zalij smetanou.',
      'Posyp strouhaným sýrem a zapeč při 190 °C do zpevnění.',
      'Podávej s plátky čerstvého jablka.',
    ],
    safety: 'Vejce musí být po zapečení zcela pevná uprostřed i na okrajích.',
  },
  {
    id: 'salmon_cream_eggs',
    name: 'Míchaná vejce s lososem a smetanou',
    tag: 'Losos + vejce',
    category: 'fish',
    image: 'https://www.themealdb.com/images/media/meals/1550440197.jpg/preview',
    tags: ['omega-3', 'rychlé', 'vitamin D', 'snídaně'],
    mins: 10,
    items: [['salmon', 120], ['eggs', 180], ['cream', 30], ['butter', 12]],
    steps: [
      'Lososa nakrájej na kostičky a krátce opeč na másle do zatažení.',
      'Přilij rozšlehaná vejce se smetanou a pomalu míchej do krémova.',
      'Osol těsně před podáváním.',
    ],
    safety: 'Lososa i vejce důkladně tepelně uprav, ať nejsou syrová.',
  },
  {
    id: 'cheese_fruit_plate',
    name: 'Sýrový talíř s jablkem, pomerančem a medem',
    tag: 'Mléčné + ovoce',
    category: 'fruit',
    image: 'https://www.themealdb.com/images/media/meals/oal8x31764119345.jpg/preview',
    tags: ['bez vaření', 'rychlé', 'vápník'],
    mins: 5,
    items: [['cheese', 70], ['yogurt', 120], ['apple', 120], ['orange', 110], ['honey', 12]],
    steps: [
      'Tvrdý sýr nakrájej na kostky a naskládej vedle dílků jablka a pomeranče.',
      'Do misky přidej řecký jogurt jako dip.',
      'Sýr i ovoce lehce zakápni květovým medem.',
    ],
    safety: 'Ovoce omyj a mléčné výrobky nech do podávání v chladu.',
  },
  {
    id: 'turkey_cream_cheese',
    name: 'Krůtí prsa ve smetanovo-sýrové omáčce',
    tag: 'Drůbež + mléčné',
    category: 'poultry',
    image: 'https://www.themealdb.com/images/media/meals/wyxwsp1486979827.jpg/preview',
    tags: ['vysoký protein', 'krémové', 'vápník'],
    mins: 18,
    items: [['turkey_breast', 220], ['cream', 70], ['cheese', 35], ['butter', 12]],
    steps: [
      'Krůtí prsa nakrájej na nudličky a opeč na másle.',
      'Přilij smetanu, stáhni oheň a vmíchej nastrouhaný sýr.',
      'Krátce prohřej do hladké omáčky a podávej.',
    ],
    safety: 'Drůbež zcela propeč tak, aby uvnitř nebyla růžová.',
    diets: ['primal', 'carnivore', 'low_carb', 'athletic', 'flexible'],
  },
  {
    id: 'peat_orange_milk_bowl',
    name: 'Pomerančový tvaroh s mlékem, medem a sýrem',
    tag: 'Ray Peat · vápník',
    category: 'dairy',
    image: 'https://www.themealdb.com/images/media/meals/1543774956.jpg/preview',
    tags: ['ray peat', 'vápník', 'bez vaření', 'rychlé'],
    mins: 5,
    items: [['tvaroh', 180], ['milk', 200], ['orange', 180], ['honey', 22], ['cheese', 30]],
    steps: [
      'Rozmíchej tvaroh s částí mléka a květovým medem do jemného krému.',
      'Přidej čerstvé dílky sladkého pomeranče (nebo čerstvě vymačkanou šťávu zvlášť).',
      'Podávej s kousky tvrdého sýra a sklenicí mléka pro vysoký poměr vápníku.',
    ],
    safety: 'Mléčné výrobky uchovávej v chladu a pomeranč před loupáním omyj.',
    diets: ['ray_peat', 'primal', 'mediterranean', 'athletic', 'flexible'],
  },
  {
    id: 'peat_milk_coffee_eggs',
    name: 'Vejce na másle s teplým mlékem, medem a pomerančem',
    tag: 'Ray Peat · snídaně',
    category: 'eggs',
    image: 'https://www.themealdb.com/images/media/meals/sqrtwu1511721265.jpg/preview',
    tags: ['ray peat', 'snídaně', 'rychlé', 'vápník'],
    mins: 9,
    items: [['eggs', 180], ['butter', 15], ['milk', 250], ['orange', 150], ['honey', 15]],
    steps: [
      'Na másle zlehka připrav míchaná vejce a osol.',
      'Ohřej plnotučné mléko s lžičkou medu.',
      'Doplň čerstvým sladkým pomerančem pro stabilní ranní energii.',
    ],
    safety: 'Vejce tepelně uprav do zpevnění bílků a mléko nepřevařuj.',
    diets: ['ray_peat', 'primal', 'athletic', 'flexible'],
  },
  {
    id: 'carnivore_ribeye_butter',
    name: 'Hovězí roštěná na másle s tvrdým sýrem',
    tag: 'Carnivore · klasika',
    category: 'beef',
    image: 'https://www.themealdb.com/images/media/meals/kgfh3q1763075438.jpg/preview',
    tags: ['carnivore', 'low-carb', 'vysoký protein', 'syté'],
    mins: 14,
    items: [['beef_steak', 260], ['butter', 25], ['cheese', 35]],
    steps: [
      'Roštěnou osuš, osol a zprudka zatáhni na rozpálené pánvi.',
      'Stáhni plamen, přidej máslo a steak přelévej rozpuštěným máslem.',
      'Nech 3 minuty odpočinout a podávej s plátky vyzrálého tvrdého sýra.',
    ],
    safety: 'Syrové hovězí zpracuj na vyhrazeném prkénku a tepelně uprav dle preference.',
    diets: ['carnivore', 'primal', 'low_carb', 'flexible'],
  },
  {
    id: 'carnivore_burger_butter',
    name: 'Hovězí placky se sýrem, máslem a volským okem',
    tag: 'Carnivore · syté',
    category: 'beef',
    image: 'https://www.themealdb.com/images/media/meals/k420tj1585565244.jpg/preview',
    tags: ['carnivore', 'low-carb', 'vysoký protein'],
    mins: 15,
    items: [['beef_ground', 240], ['cheese', 45], ['eggs', 120], ['butter', 15]],
    steps: [
      'Z mletého hovězího vytvaruj dvě placky, osol a opeč na másle z obou stran.',
      'Na horké maso polož plátky sýra a nech rozpustit pod poklicí.',
      'Vedle na pánvi upeč dvě volská oka a polož je přímo na maso.',
    ],
    safety: 'Mleté hovězí vždy propeč skrz bez růžového středu; po manipulaci se syrovým masem umyj ruce.',
    diets: ['carnivore', 'primal', 'low_carb', 'flexible'],
  },
  {
    id: 'carnivore_salmon_butter',
    name: 'Losos na přepuštěném másle se smetanovou omáčkou',
    tag: 'Carnivore · ryby',
    category: 'fish',
    image: 'https://www.themealdb.com/images/media/meals/1548772327.jpg/preview',
    tags: ['carnivore', 'low-carb', 'omega-3', 'vitamin D'],
    mins: 14,
    items: [['salmon', 210], ['butter', 18], ['cream', 60]],
    steps: [
      'Lososa osuš, osol a opeč na másle kůží dolů do křupava.',
      'Otoč rybu, přilij smetanu a krátce zredukuj na jemnou omáčku.',
      'Podávej ihned s omáčkou z pánve.',
    ],
    safety: 'Lososa skladuj v chladu a propeč, dokud maso není neprůhledné.',
    diets: ['carnivore', 'primal', 'low_carb', 'mediterranean', 'flexible'],
  },
  {
    id: 'med_salmon_yogurt',
    name: 'Středomořský losos s řeckým jogurtem a pomerančem',
    tag: 'Středomořská · omega-3',
    category: 'fish',
    image: 'https://www.themealdb.com/images/media/meals/1549542994.jpg/preview',
    tags: ['středomořská', 'omega-3', 'vitamin D', 'rychlé'],
    mins: 15,
    items: [['salmon', 190], ['yogurt', 130], ['orange', 120], ['butter', 10]],
    steps: [
      'Lososa opeč na másle z obou stran dozlatova a zakápni šťávou z půlky pomeranče.',
      'Podávej se studeným řeckým jogurtem a čerstvými měsíčky pomeranče.',
    ],
    safety: 'Rybu důkladně tepelně uprav a jogurt podávej vychlazený až na talíři.',
    diets: ['mediterranean', 'primal', 'ray_peat', 'athletic', 'flexible'],
  },
  {
    id: 'athletic_turkey_banana_milk',
    name: 'Potréninková krůta s banánovo-mléčným koktejlem',
    tag: 'Sportovní · po tréninku',
    category: 'poultry',
    image: 'https://www.themealdb.com/images/media/meals/nmxec11782498644.jpg/preview',
    tags: ['sportovní', 'po tréninku', 'vysoký protein'],
    mins: 14,
    items: [['turkey_breast', 220], ['butter', 10], ['milk', 280], ['banana', 130], ['honey', 15]],
    steps: [
      'Krůtí prsa nakrájej na medailonky, osol a rychle opeč na másle.',
      'Vedle rozmixuj plnotučné mléko s banánem a medem pro rychlé doplnění glykogenu.',
    ],
    safety: 'Krůtí maso propeč zcela do bíla a koktejl spotřebuj čerstvý.',
    diets: ['athletic', 'primal', 'ray_peat', 'mediterranean', 'flexible'],
  },
  {
    id: 'lowcarb_tvaroh_berries',
    name: 'Low-Carb krémový tvaroh se smetanou a borůvkami',
    tag: 'Low-Carb · rychlé',
    category: 'dairy',
    image: 'https://www.themealdb.com/images/media/meals/v5jrnn1764362830.jpg/preview',
    tags: ['low-carb', 'bez vaření', 'rychlé', 'vápník'],
    mins: 4,
    items: [['tvaroh', 220], ['cream', 50], ['berries', 75]],
    steps: [
      'Plnotučný tvaroh vyšlehej se smetanou do hustého krému.',
      'Posyp opláchnutými borůvkami bez přidaného cukru.',
    ],
    safety: 'Borůvky omyj pod tekoucí vodou a tvaroh uchovávej v lednici.',
    diets: ['low_carb', 'primal', 'mediterranean', 'flexible'],
  },
];

const DAIRY_INGS = new Set<IngId>(['butter', 'yogurt', 'tvaroh', 'cheese', 'cream', 'milk', 'kefir']);
const SWEET_CARB_INGS = new Set<IngId>(['honey', 'banana', 'apple', 'orange', 'berries']);

export function recipeMatchesExclusions(
  recipe: Recipe,
  exclusions: readonly ExclusionFlag[],
): boolean {
  if (!exclusions.length) return true;
  for (const [id] of recipe.items) {
    if (exclusions.includes('no_dairy') && DAIRY_INGS.has(id)) return false;
    if (exclusions.includes('no_fish') && id === 'salmon') return false;
    if (exclusions.includes('no_organ') && id === 'liver') return false;
    if (exclusions.includes('no_pork') && id === 'pork_loin') return false;
  }
  return true;
}

export function recipeDietFitScore(recipe: Recipe, dietId: DietId): number {
  if (recipe.diets && recipe.diets.includes(dietId)) return 26;
  const hasSweetCarbs = recipe.items.some(([id]) => SWEET_CARB_INGS.has(id));
  const hasDairy = recipe.items.some(([id]) => DAIRY_INGS.has(id));
  const hasFish = recipe.items.some(([id]) => id === 'salmon');
  const hasPork = recipe.items.some(([id]) => id === 'pork_loin');

  switch (dietId) {
    case 'carnivore':
      return hasSweetCarbs ? -45 : 22;
    case 'low_carb': {
      const heavyFruit = recipe.items.some(([id]) => id === 'banana' || id === 'honey' || id === 'apple' || id === 'orange');
      return heavyFruit ? -28 : 18;
    }
    case 'ray_peat': {
      let s = 0;
      if (hasDairy) s += 14;
      if (recipe.items.some(([id]) => id === 'orange' || id === 'honey' || id === 'milk' || id === 'apple')) s += 14;
      if (hasPork) s -= 12;
      return s;
    }
    case 'mediterranean':
      return (hasFish ? 18 : 0) + (hasDairy ? 8 : 0) + (hasPork ? -10 : 4);
    case 'athletic':
      return (recipe.tags.includes('vysoký protein') || recipe.tags.includes('po tréninku') ? 16 : 6) + (hasSweetCarbs ? 8 : 0);
    case 'primal':
      return 14;
    case 'flexible':
    default:
      return 10;
  }
}

export function calcRecipeMetrics(
  recipe: Recipe,
  mult: number,
  prices: Partial<Record<IngId, PriceCfg>>,
) {
  let rawG = 0;
  let totKcal = 0;
  let totP = 0;
  let totC = 0;
  let totF = 0;
  let totCa = 0;
  let caKnown = true;
  let rawCostH = 0;
  let unknownPrice = false;

  for (const [id, baseG] of recipe.items) {
    const g = baseG * mult;
    const ing = INGS[id];
    rawG += g;
    totKcal += (ing.kcal * g) / 100;
    totP += (ing.p * g) / 100;
    totC += (ing.c * g) / 100;
    totF += (ing.f * g) / 100;
    if (ing.ca !== undefined) totCa += (ing.ca * g) / 100;
    else caKnown = false;

    const custom = prices[id];
    const p: PriceCfg = custom ? custom : { kc: ing.defKc, g: ing.defG };
    if (p.kc !== null && p.g !== null && p.kc > 0 && p.g > 0) {
      rawCostH += (g / p.g) * p.kc * 100;
    } else {
      unknownPrice = true;
    }
  }

  const grams = Math.max(1, Math.round(rawG));
  const f100 = 100 / grams;
  const costH = unknownPrice ? null : Math.round(rawCostH);
  const costPer10gProteinH =
    costH !== null && totP > 0.01 ? Math.round((costH * 10) / totP) : null;

  return {
    grams,
    totKcal: Math.round(totKcal),
    totP: Math.round(totP * 10) / 10,
    totC: Math.round(totC * 10) / 10,
    totF: Math.round(totF * 10) / 10,
    totCa: caKnown ? Math.round(totCa) : null,
    per100: {
      kcal: Math.round(totKcal * f100),
      p: Math.round(totP * f100 * 10) / 10,
      c: Math.round(totC * f100 * 10) / 10,
      f: Math.round(totF * f100 * 10) / 10,
      ca: caKnown ? Math.round(totCa * f100) : undefined,
    },
    costH,
    costPer10gProteinH,
  };
}

export function calcPantryMatch(
  recipe: Recipe,
  mult: number,
  stock: Partial<Record<IngId, number>>,
) {
  let matchedCount = 0;
  let totalNeed = 0;
  let totalHaveCapped = 0;
  const missingItems: { id: IngId; needG: number; haveG: number; shortG: number }[] = [];

  for (const [id, baseG] of recipe.items) {
    const needG = Math.round(baseG * mult);
    const haveG = Math.max(0, Math.round(stock[id] ?? 0));
    totalNeed += needG;
    totalHaveCapped += Math.min(needG, haveG);
    if (haveG >= needG) matchedCount++;
    else missingItems.push({ id, needG, haveG, shortG: needG - haveG });
  }

  const coveragePct = totalNeed > 0 ? Math.round((totalHaveCapped / totalNeed) * 100) : 0;
  return {
    coveragePct,
    matchedCount,
    totalCount: recipe.items.length,
    canCookNow: missingItems.length === 0 && recipe.items.length > 0,
    missingItems,
  };
}

export function calcShoppingTotals(
  selected: Record<string, number>,
  recipes: readonly Recipe[],
  prices: Partial<Record<IngId, PriceCfg>>,
  stock: Partial<Record<IngId, number>> = {},
) {
  const totals: Partial<Record<IngId, number>> = {};
  for (const r of recipes) {
    const m = selected[r.id];
    if (!m) continue;
    for (const [id, g] of r.items) totals[id] = (totals[id] ?? 0) + g * m;
  }

  let rawConsumedH = 0;
  let rawPackedH = 0;
  let unknownCount = 0;

  const rows = (Object.entries(totals) as [IngId, number][]).map(([id, g]) => {
    const ing = INGS[id];
    const custom = prices[id];
    const p: PriceCfg = custom ? custom : { kc: ing.defKc, g: ing.defG };
    const needG = Math.round(g);
    const haveG = Math.max(0, Math.round(stock[id] ?? 0));
    const buyG = Math.max(0, needG - haveG);

    if (p.kc !== null && p.g !== null && p.kc > 0 && p.g > 0) {
      const packs = buyG > 0 ? Math.ceil(buyG / p.g) : 0;
      const cH = (g / p.g) * p.kc * 100;
      const pH = packs * p.kc * 100;
      rawConsumedH += cH;
      rawPackedH += pH;
      return {
        id,
        needG,
        haveG,
        buyG,
        packs,
        packG: p.g,
        consumedH: Math.round(cH),
        packedH: Math.round(pH),
      };
    }

    unknownCount++;
    return {
      id,
      needG,
      haveG,
      buyG,
      packs: null,
      packG: p.g,
      consumedH: null,
      packedH: null,
    };
  });

  return {
    rows,
    consumedH: Math.round(rawConsumedH),
    packedH: Math.round(rawPackedH),
    unknownCount,
  };
}

export type WeeklyMealScore = {
  overall: number;
  grade: 'Výborné' | 'Dobré' | 'Vyvážit' | 'Základní';
  proteinScore: number;
  varietyScore: number;
  micronutrientScore: number;
  pantryScore: number;
  avgDaily: {
    kcal: number;
    protein: number;
    carbs: number;
    fat: number;
    calcium: number;
    costH: number | null;
  };
  byDay: Record<
    string,
    {
      score: number;
      kcal: number;
      protein: number;
      carbs: number;
      fat: number;
      calcium: number;
      costH: number | null;
    }
  >;
  tip: string;
};

function clampScore(v: number): number {
  return Math.max(0, Math.min(100, Math.round(v)));
}

export function calcWeeklyMealScore(
  entries: readonly { day: string; recipe: Recipe; mult: number; cooked: boolean }[],
  prices: Partial<Record<IngId, PriceCfg>> = {},
  stock: Partial<Record<IngId, number>> = {},
): WeeklyMealScore {
  const byDayAcc = new Map<
    string,
    {
      kcal: number;
      protein: number;
      carbs: number;
      fat: number;
      calcium: number;
      caComplete: boolean;
      costH: number;
      costComplete: boolean;
      categories: Set<FoodCategory>;
      recipeIds: Set<string>;
      hasFishOrEggsOrLiver: boolean;
      count: number;
      cookedCount: number;
    }
  >();

  const uniqueRecipes = new Set<string>();
  const uniqueCategories = new Set<FoodCategory>();
  let fishCount = 0;
  let eggCount = 0;
  let liverCount = 0;
  let cookedTotal = 0;
  let totalCoverageSum = 0;

  for (const item of entries) {
    const calc = calcRecipeMetrics(item.recipe, item.mult, prices);
    const pantry = calcPantryMatch(item.recipe, item.mult, stock);
    uniqueRecipes.add(item.recipe.id);
    uniqueCategories.add(item.recipe.category);
    if (item.recipe.category === 'fish') fishCount++;
    if (item.recipe.category === 'eggs') eggCount++;
    if (item.recipe.items.some(([id]) => id === 'liver')) liverCount++;
    if (item.cooked) cookedTotal++;
    totalCoverageSum += item.cooked ? 100 : pantry.coveragePct;

    let d = byDayAcc.get(item.day);
    if (!d) {
      d = {
        kcal: 0,
        protein: 0,
        carbs: 0,
        fat: 0,
        calcium: 0,
        caComplete: true,
        costH: 0,
        costComplete: true,
        categories: new Set(),
        recipeIds: new Set(),
        hasFishOrEggsOrLiver: false,
        count: 0,
        cookedCount: 0,
      };
      byDayAcc.set(item.day, d);
    }
    d.kcal += calc.totKcal;
    d.protein += calc.totP;
    d.carbs += calc.totC;
    d.fat += calc.totF;
    if (calc.totCa !== null) d.calcium += calc.totCa;
    else d.caComplete = false;
    if (calc.costH !== null) d.costH += calc.costH;
    else d.costComplete = false;
    d.categories.add(item.recipe.category);
    d.recipeIds.add(item.recipe.id);
    if (
      item.recipe.category === 'fish' ||
      item.recipe.category === 'eggs' ||
      item.recipe.items.some(([id]) => id === 'liver')
    ) {
      d.hasFishOrEggsOrLiver = true;
    }
    d.count++;
    if (item.cooked) d.cookedCount++;
  }

  const dayCount = Math.max(1, byDayAcc.size);
  let sumKcal = 0;
  let sumP = 0;
  let sumC = 0;
  let sumF = 0;
  let sumCa = 0;
  let sumCostH = 0;
  let allCostKnown = true;

  const byDay: WeeklyMealScore['byDay'] = {};
  for (const [iso, d] of byDayAcc.entries()) {
    sumKcal += d.kcal;
    sumP += d.protein;
    sumC += d.carbs;
    sumF += d.fat;
    sumCa += d.calcium;
    if (d.costComplete) sumCostH += d.costH;
    else allCostKnown = false;

    const dProtScore = clampScore(Math.min(100, (d.protein / 100) * 100));
    const dVarScore = clampScore(
      Math.min(60, (d.categories.size / 3) * 60) + Math.min(40, (d.recipeIds.size / 3) * 40),
    );
    const dMicroScore = clampScore(
      Math.min(70, (d.calcium / 900) * 70) + (d.hasFishOrEggsOrLiver ? 30 : 0),
    );
    const dScore = clampScore(0.42 * dProtScore + 0.30 * dVarScore + 0.28 * dMicroScore);

    byDay[iso] = {
      score: dScore,
      kcal: Math.round(d.kcal),
      protein: Math.round(d.protein * 10) / 10,
      carbs: Math.round(d.carbs * 10) / 10,
      fat: Math.round(d.fat * 10) / 10,
      calcium: Math.round(d.calcium),
      costH: d.costComplete ? Math.round(d.costH) : null,
    };
  }

  const avgDaily = {
    kcal: Math.round(sumKcal / dayCount),
    protein: Math.round((sumP / dayCount) * 10) / 10,
    carbs: Math.round((sumC / dayCount) * 10) / 10,
    fat: Math.round((sumF / dayCount) * 10) / 10,
    calcium: Math.round(sumCa / dayCount),
    costH: allCostKnown && entries.length > 0 ? Math.round(sumCostH / dayCount) : null,
  };

  // Positive-habit nutrient balance (never penalizes calories)
  const proteinEnergyShare = avgDaily.kcal > 0 ? (avgDaily.protein * 4) / avgDaily.kcal : 0;
  const proteinDailyFactor = Math.min(1, avgDaily.protein / 105);
  const proteinShareFactor = Math.min(1, proteinEnergyShare / 0.24);
  const proteinScore = entries.length
    ? clampScore(70 * proteinDailyFactor + 30 * proteinShareFactor)
    : 0;

  const varietyScore = entries.length
    ? clampScore(
        Math.min(50, (uniqueCategories.size / 5) * 50) +
          Math.min(50, (uniqueRecipes.size / Math.min(8, entries.length)) * 50),
      )
    : 0;

  const caFactor = Math.min(1, avgDaily.calcium / 900);
  const dFactor = Math.min(1, (fishCount * 0.45 + eggCount * 0.15 + liverCount * 0.35) / 1.5);
  const micronutrientScore = entries.length ? clampScore(65 * caFactor + 35 * dFactor) : 0;

  const pantryScore = entries.length
    ? clampScore(totalCoverageSum / entries.length)
    : 0;

  const overall = entries.length
    ? clampScore(
        0.35 * proteinScore +
          0.30 * varietyScore +
          0.25 * micronutrientScore +
          0.10 * pantryScore,
      )
    : 0;

  const grade: WeeklyMealScore['grade'] =
    overall >= 82
      ? 'Výborné'
      : overall >= 66
        ? 'Dobré'
        : overall >= 48
          ? 'Vyvážit'
          : 'Základní';

  let tip = 'Týdenní jídelníček je pestře a vyváženě poskládaný.';
  if (entries.length === 0) {
    tip = 'Naplánuj jídla pro zobrazení orientačního skóre.';
  } else if (fishCount === 0) {
    tip = 'Přidej do týdne alespoň 1–2× lososa pro vitamin D a omega-3.';
  } else if (avgDaily.calcium < 700) {
    tip = 'Doplň tvaroh, řecký jogurt nebo tvrdý sýr pro vyšší vápník.';
  } else if (uniqueRecipes.size <= 4) {
    tip = 'Vystřídej pár receptů pro větší pestrost mikroživin.';
  } else if (avgDaily.protein < 85) {
    tip = 'Zvaž větší porci masa, vajec nebo tvarohu pro více bílkovin.';
  }

  return {
    overall,
    grade,
    proteinScore,
    varietyScore,
    micronutrientScore,
    pantryScore,
    avgDaily,
    byDay,
    tip,
  };
}
