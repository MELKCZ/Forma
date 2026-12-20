import type { Entry } from './index';

export type FoodEstimateRef = {
  id: string;
  label: string;
  aliases: readonly string[];
  unit: 'g' | 'ml';
  per100: {
    kcal: number;
    protein: number;
    carbs: number;
    fat: number;
    calcium?: number;
    vitaminD?: number;
    magnesium?: number;
    zinc?: number;
    iron?: number;
    phosphorus?: number;
  };
};

export type FoodPrediction = {
  id: string;
  label: string;
  source: string;
  origin: 'history' | 'reference';
  unit: 'g' | 'ml';
  confidence: 'high' | 'medium';
  per100: {
    kcal: number;
    protein: number;
    carbs: number;
    fat: number;
    calcium?: number;
    vitaminD?: number;
    magnesium?: number;
    zinc?: number;
    iron?: number;
    phosphorus?: number;
  };
  portionQty: number;
  forPortion: {
    kcal: number;
    protein: number;
    carbs: number;
    fat: number;
    calcium?: number;
  };
};

const REFERENCE_FOODS: readonly FoodEstimateRef[] = [
  // Maso
  { id: 'beef_steak', label: 'Hovězí steak / roštěná', aliases: ['hovezi', 'steak', 'rostena', 'beef', 'svickova', 'entrecote'], unit: 'g', per100: { kcal: 190, protein: 21, carbs: 0, fat: 11, calcium: 8, zinc: 4.5, iron: 2.3, magnesium: 21, phosphorus: 200 } },
  { id: 'beef_lean', label: 'Hovězí libové (zadní)', aliases: ['hovezi zadni', 'libove hovezi', 'hovezi maso', 'roastbeef'], unit: 'g', per100: { kcal: 145, protein: 22, carbs: 0, fat: 6, calcium: 7, zinc: 4.8, iron: 2.5, magnesium: 22, phosphorus: 210 } },
  { id: 'beef_ground', label: 'Mleté hovězí 85/15', aliases: ['mlete hovezi', 'mlete', 'burger', 'ground beef'], unit: 'g', per100: { kcal: 215, protein: 19, carbs: 0, fat: 15, calcium: 11, zinc: 4.4, iron: 2.2, magnesium: 19, phosphorus: 175 } },
  { id: 'beef_liver', label: 'Hovězí játra', aliases: ['jatra', 'hovezi jatra', 'liver'], unit: 'g', per100: { kcal: 135, protein: 20.4, carbs: 3.9, fat: 3.6, calcium: 5, zinc: 4, iron: 4.9, magnesium: 18, phosphorus: 387 } },
  { id: 'chicken_breast', label: 'Kuřecí prsa', aliases: ['kureci prsa', 'kure', 'kureci', 'prsa', 'chicken breast'], unit: 'g', per100: { kcal: 120, protein: 22.5, carbs: 0, fat: 2.6, calcium: 5, zinc: 0.7, iron: 0.4, magnesium: 28, phosphorus: 213 } },
  { id: 'chicken_thigh', label: 'Kuřecí stehenní řízek', aliases: ['kureci stehno', 'stehenni rizek', 'kureci stehenni', 'stehno'], unit: 'g', per100: { kcal: 165, protein: 19, carbs: 0, fat: 10, calcium: 9, zinc: 1.5, iron: 0.8, magnesium: 23, phosphorus: 185 } },
  { id: 'turkey_breast', label: 'Krůtí prsa', aliases: ['kruti prsa', 'kruti', 'kruta', 'turkey'], unit: 'g', per100: { kcal: 114, protein: 24, carbs: 0, fat: 1.5, calcium: 11, zinc: 1.7, iron: 0.7, magnesium: 27, phosphorus: 205 } },
  { id: 'pork_loin', label: 'Vepřová kotleta / pečeně', aliases: ['veprove', 'kotleta', 'veprova kotleta', 'pecene', 'panenka'], unit: 'g', per100: { kcal: 143, protein: 21, carbs: 0, fat: 6.2, calcium: 6, zinc: 2.1, iron: 0.9, magnesium: 26, phosphorus: 220 } },
  { id: 'pork_neck', label: 'Vepřová krkovice', aliases: ['krkovice', 'veprova krkovice', 'bůček'], unit: 'g', per100: { kcal: 245, protein: 17, carbs: 0, fat: 19.5, calcium: 10, zinc: 2.3, iron: 1, magnesium: 20, phosphorus: 170 } },
  { id: 'bacon', label: 'Slanina (anglická / bok)', aliases: ['slanina', 'bacon', 'anglicka'], unit: 'g', per100: { kcal: 390, protein: 14, carbs: 0.5, fat: 37, calcium: 8, zinc: 1.5, iron: 0.6, phosphorus: 160 } },
  { id: 'duck', label: 'Kachní prsa', aliases: ['kachna', 'kachni prsa', 'duck'], unit: 'g', per100: { kcal: 201, protein: 19, carbs: 0, fat: 13.8, calcium: 11, zinc: 1.9, iron: 2.7, magnesium: 19, phosphorus: 190 } },
  { id: 'lamb', label: 'Jehněčí maso', aliases: ['jehneci', 'lamb'], unit: 'g', per100: { kcal: 206, protein: 20, carbs: 0, fat: 14, calcium: 12, zinc: 3.8, iron: 1.8, magnesium: 22, phosphorus: 190 } },

  // Ryby
  { id: 'salmon', label: 'Losos atlantský', aliases: ['losos', 'salmon', 'filet lososa'], unit: 'g', per100: { kcal: 208, protein: 20.4, carbs: 0, fat: 13.4, calcium: 9, vitaminD: 11, zinc: 0.4, iron: 0.3, magnesium: 27, phosphorus: 240 } },
  { id: 'tuna', label: 'Tuňák ve vlastní šťávě', aliases: ['tunak', 'tuna'], unit: 'g', per100: { kcal: 116, protein: 25.5, carbs: 0, fat: 1, calcium: 11, vitaminD: 1.7, zinc: 0.7, iron: 1.3, magnesium: 30, phosphorus: 230 } },
  { id: 'cod', label: 'Treska filet', aliases: ['treska', 'cod', 'bila ryba'], unit: 'g', per100: { kcal: 82, protein: 17.8, carbs: 0, fat: 0.7, calcium: 16, vitaminD: 0.9, magnesium: 32, phosphorus: 203 } },
  { id: 'mackerel', label: 'Makrela', aliases: ['makrela', 'mackerel'], unit: 'g', per100: { kcal: 205, protein: 18.6, carbs: 0, fat: 13.9, calcium: 12, vitaminD: 9, iron: 1.6, magnesium: 76, phosphorus: 217 } },
  { id: 'sardines', label: 'Sardinky v oleji / šťávě', aliases: ['sardinky', 'sardines'], unit: 'g', per100: { kcal: 208, protein: 24.6, carbs: 0, fat: 11.5, calcium: 382, vitaminD: 4.8, iron: 2.9, magnesium: 39, phosphorus: 490 } },
  { id: 'trout', label: 'Pstruh', aliases: ['pstruh', 'trout'], unit: 'g', per100: { kcal: 141, protein: 19.9, carbs: 0, fat: 6.2, calcium: 43, vitaminD: 16, magnesium: 22, phosphorus: 245 } },
  { id: 'shrimp', label: 'Krevety', aliases: ['krevety', 'shrimp'], unit: 'g', per100: { kcal: 99, protein: 20.3, carbs: 0.2, fat: 1.7, calcium: 64, zinc: 1.6, iron: 0.5, magnesium: 37, phosphorus: 214 } },

  // Vejce
  { id: 'eggs', label: 'Vejce celé', aliases: ['vejce', 'vajicko', 'vajicka', 'egg', 'omeleta', 'michana vejce'], unit: 'g', per100: { kcal: 143, protein: 12.6, carbs: 0.7, fat: 9.5, calcium: 56, vitaminD: 2, zinc: 1.3, iron: 1.75, magnesium: 12, phosphorus: 198 } },
  { id: 'egg_white', label: 'Vaječný bílek', aliases: ['bilek', 'bilky', 'egg white'], unit: 'g', per100: { kcal: 52, protein: 10.9, carbs: 0.7, fat: 0.2, calcium: 7, magnesium: 11, phosphorus: 15 } },
  { id: 'egg_yolk', label: 'Vaječný žloutek', aliases: ['zloutek', 'zloutky', 'egg yolk'], unit: 'g', per100: { kcal: 322, protein: 15.9, carbs: 3.6, fat: 26.5, calcium: 129, vitaminD: 5.4, iron: 2.7, zinc: 2.3, phosphorus: 390 } },

  // Mléčné produkty
  { id: 'tvaroh_full', label: 'Tvaroh plnotučný', aliases: ['tvaroh', 'tvaroh plnotucny'], unit: 'g', per100: { kcal: 132, protein: 11, carbs: 4, fat: 8, calcium: 95, phosphorus: 160 } },
  { id: 'tvaroh_half', label: 'Tvaroh polotučný', aliases: ['tvaroh polotucny', 'polotucny tvaroh'], unit: 'g', per100: { kcal: 104, protein: 12, carbs: 4, fat: 4.5, calcium: 100, phosphorus: 170 } },
  { id: 'tvaroh_lean', label: 'Tvaroh odtučněný', aliases: ['tvaroh odtucneny', 'nizkotucny tvaroh', 'tvaroh jemny'], unit: 'g', per100: { kcal: 68, protein: 12.2, carbs: 4.1, fat: 0.3, calcium: 105, phosphorus: 175 } },
  { id: 'skyr', label: 'Skyr přírodní', aliases: ['skyr'], unit: 'g', per100: { kcal: 63, protein: 11, carbs: 4, fat: 0.2, calcium: 120, phosphorus: 150 } },
  { id: 'cottage', label: 'Cottage cheese', aliases: ['cottage', 'cottage cheese'], unit: 'g', per100: { kcal: 98, protein: 12, carbs: 2.7, fat: 4.3, calcium: 83, phosphorus: 159 } },
  { id: 'greek_yogurt_10', label: 'Řecký jogurt 10 %', aliases: ['recky jogurt', 'jogurt 10', 'recky'], unit: 'g', per100: { kcal: 126, protein: 6, carbs: 4, fat: 10, calcium: 115, phosphorus: 110 } },
  { id: 'greek_yogurt_0', label: 'Řecký jogurt 0 %', aliases: ['recky jogurt 0', 'nizkotucny recky'], unit: 'g', per100: { kcal: 57, protein: 10, carbs: 3.6, fat: 0.2, calcium: 110, phosphorus: 135 } },
  { id: 'white_yogurt', label: 'Bílý jogurt 3,5 %', aliases: ['jogurt', 'bily jogurt', 'yogurt'], unit: 'g', per100: { kcal: 64, protein: 3.5, carbs: 4.7, fat: 3.5, calcium: 120, phosphorus: 95 } },
  { id: 'edam_30', label: 'Eidam 30 %', aliases: ['eidam', 'eidam 30', 'syr 30', 'tvrdy syr'], unit: 'g', per100: { kcal: 256, protein: 27, carbs: 1.5, fat: 16, calcium: 780, zinc: 3.5, phosphorus: 520 } },
  { id: 'edam_45', label: 'Eidam / Gouda 45 %', aliases: ['gouda', 'eidam 45', 'syr 45', 'syr', 'cheddar', 'cedar'], unit: 'g', per100: { kcal: 355, protein: 25, carbs: 1, fat: 28, calcium: 720, zinc: 3.6, phosphorus: 510 } },
  { id: 'mozzarella', label: 'Mozzarella', aliases: ['mozzarella', 'mozarela'], unit: 'g', per100: { kcal: 280, protein: 22, carbs: 2.2, fat: 20, calcium: 505, phosphorus: 354 } },
  { id: 'parmesan', label: 'Parmezán / Grana Padano', aliases: ['parmezan', 'parmesan', 'grana', 'parmigiano'], unit: 'g', per100: { kcal: 392, protein: 35.8, carbs: 3.2, fat: 25.8, calcium: 1184, zinc: 4.2, phosphorus: 694 } },
  { id: 'butter', label: 'Máslo 82 %', aliases: ['maslo', 'butter'], unit: 'g', per100: { kcal: 717, protein: 0.8, carbs: 0.6, fat: 81, calcium: 24 } },
  { id: 'ghee', label: 'Ghí (přepuštěné máslo)', aliases: ['ghi', 'ghee', 'prepustene maslo'], unit: 'g', per100: { kcal: 895, protein: 0, carbs: 0, fat: 99.5 } },
  { id: 'lard', label: 'Vepřové sádlo', aliases: ['sadlo', 'lard'], unit: 'g', per100: { kcal: 890, protein: 0, carbs: 0, fat: 99 } },
  { id: 'milk_full', label: 'Plnotučné mléko 3,5 %', aliases: ['mleko', 'plnotucne mleko', 'milk'], unit: 'ml', per100: { kcal: 64, protein: 3.2, carbs: 4.7, fat: 3.5, calcium: 120, phosphorus: 93 } },
  { id: 'milk_half', label: 'Polotučné mléko 1,5 %', aliases: ['polotucne mleko', 'mleko 1.5'], unit: 'ml', per100: { kcal: 47, protein: 3.3, carbs: 4.8, fat: 1.5, calcium: 122, phosphorus: 95 } },
  { id: 'kefir', label: 'Kefírové mléko', aliases: ['kefir', 'kefirove mleko', 'podmasli'], unit: 'ml', per100: { kcal: 58, protein: 3.3, carbs: 4.5, fat: 3, calcium: 120, phosphorus: 96 } },
  { id: 'cream_33', label: 'Smetana ke šlehání 33 %', aliases: ['smetana', 'smetana 33', 'slehacka', 'cream'], unit: 'ml', per100: { kcal: 315, protein: 2.2, carbs: 3, fat: 33, calcium: 65 } },
  { id: 'sour_cream', label: 'Zakysaná smetana 16 %', aliases: ['zakysana smetana', 'zakysanka'], unit: 'g', per100: { kcal: 170, protein: 2.7, carbs: 3.7, fat: 16, calcium: 100 } },

  // Ovoce a med
  { id: 'banana', label: 'Banán', aliases: ['banan', 'banana'], unit: 'g', per100: { kcal: 89, protein: 1.1, carbs: 22.8, fat: 0.3, calcium: 5, magnesium: 27, phosphorus: 22 } },
  { id: 'apple', label: 'Jablko', aliases: ['jablko', 'apple'], unit: 'g', per100: { kcal: 52, protein: 0.3, carbs: 13.8, fat: 0.2, calcium: 6, magnesium: 5 } },
  { id: 'orange', label: 'Pomeranč', aliases: ['pomeranc', 'orange'], unit: 'g', per100: { kcal: 47, protein: 0.9, carbs: 11.8, fat: 0.1, calcium: 40, magnesium: 10 } },
  { id: 'blueberries', label: 'Borůvky', aliases: ['boruvky', 'boruvka', 'blueberries'], unit: 'g', per100: { kcal: 57, protein: 0.7, carbs: 14.5, fat: 0.3, calcium: 6, magnesium: 6 } },
  { id: 'strawberries', label: 'Jahody', aliases: ['jahody', 'jahoda', 'strawberries'], unit: 'g', per100: { kcal: 32, protein: 0.7, carbs: 7.7, fat: 0.3, calcium: 16, magnesium: 13 } },
  { id: 'raspberries', label: 'Maliny', aliases: ['maliny', 'malina', 'raspberries'], unit: 'g', per100: { kcal: 52, protein: 1.2, carbs: 11.9, fat: 0.7, calcium: 25, magnesium: 22 } },
  { id: 'pear', label: 'Hruška', aliases: ['hruska', 'pear'], unit: 'g', per100: { kcal: 57, protein: 0.4, carbs: 15.2, fat: 0.1, calcium: 9, magnesium: 7 } },
  { id: 'grapes', label: 'Hroznové víno', aliases: ['hrozny', 'hroznove vino', 'grapes'], unit: 'g', per100: { kcal: 69, protein: 0.7, carbs: 18.1, fat: 0.2, calcium: 10, magnesium: 7 } },
  { id: 'mango', label: 'Mango', aliases: ['mango'], unit: 'g', per100: { kcal: 60, protein: 0.8, carbs: 15, fat: 0.4, calcium: 11, magnesium: 10 } },
  { id: 'avocado', label: 'Avokádo', aliases: ['avokado', 'avocado'], unit: 'g', per100: { kcal: 160, protein: 2, carbs: 8.5, fat: 14.7, calcium: 12, magnesium: 29 } },
  { id: 'dates', label: 'Datle sušené', aliases: ['datle', 'dates'], unit: 'g', per100: { kcal: 277, protein: 1.8, carbs: 75, fat: 0.2, calcium: 64, magnesium: 54 } },
  { id: 'honey', label: 'Med květový', aliases: ['med', 'honey'], unit: 'g', per100: { kcal: 304, protein: 0.3, carbs: 82.4, fat: 0, calcium: 6 } },

  // Další běžné položky
  { id: 'walnuts', label: 'Vlašské ořechy', aliases: ['vlasske orechy', 'orechy', 'walnuts'], unit: 'g', per100: { kcal: 654, protein: 15.2, carbs: 13.7, fat: 65.2, calcium: 98, magnesium: 158, zinc: 3.1, iron: 2.9, phosphorus: 346 } },
  { id: 'almonds', label: 'Mandle', aliases: ['mandle', 'almonds'], unit: 'g', per100: { kcal: 579, protein: 21.2, carbs: 21.6, fat: 49.9, calcium: 269, magnesium: 270, zinc: 3.1, iron: 3.7, phosphorus: 481 } },
  { id: 'rice_cooked', label: 'Rýže vařená', aliases: ['ryze varena', 'ryze', 'rice'], unit: 'g', per100: { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, calcium: 10, magnesium: 12 } },
  { id: 'potatoes', label: 'Brambory vařené', aliases: ['brambory', 'brambor', 'potato'], unit: 'g', per100: { kcal: 86, protein: 1.7, carbs: 20, fat: 0.1, calcium: 8, magnesium: 22 } },
  { id: 'sweet_potato', label: 'Batáty vařené', aliases: ['bataty', 'sladke brambory'], unit: 'g', per100: { kcal: 90, protein: 2, carbs: 20.7, fat: 0.2, calcium: 38, magnesium: 27 } },
  { id: 'oats', label: 'Ovesné vločky', aliases: ['vlocky', 'ovesne vlocky', 'kase', 'oats'], unit: 'g', per100: { kcal: 370, protein: 13.5, carbs: 60, fat: 7, calcium: 54, magnesium: 138, iron: 4.3, zinc: 3.6, phosphorus: 410 } },
  { id: 'sourdough_bread', label: 'Kváskový chléb', aliases: ['chleb', 'kvaskovy chleb', 'pecivo'], unit: 'g', per100: { kcal: 245, protein: 8.5, carbs: 49, fat: 1.2, calcium: 25, magnesium: 28, iron: 1.8 } },
  { id: 'olive_oil', label: 'Olivový olej', aliases: ['olivovy olej', 'olej', 'olive oil'], unit: 'ml', per100: { kcal: 824, protein: 0, carbs: 0, fat: 91.6 } },
  { id: 'dark_choc_85', label: 'Hořká čokoláda 85 %', aliases: ['cokolada', 'horka cokolada', 'chocolate'], unit: 'g', per100: { kcal: 598, protein: 7.8, carbs: 24, fat: 46, calcium: 73, magnesium: 228, iron: 11.9, zinc: 3.3 } },

  // Nápoje
  { id: 'cola', label: 'Coca-Cola / Cola', aliases: ['cola', 'coca cola', 'coca-cola', 'kola', 'pepsi'], unit: 'ml', per100: { kcal: 42, protein: 0, carbs: 10.6, fat: 0 } },
  { id: 'cola_zero', label: 'Coca-Cola Zero / bez cukru', aliases: ['cola zero', 'coca cola zero', 'pepsi max', 'zero cola'], unit: 'ml', per100: { kcal: 0, protein: 0, carbs: 0, fat: 0 } },
  { id: 'kofola', label: 'Kofola originál', aliases: ['kofola'], unit: 'ml', per100: { kcal: 33, protein: 0, carbs: 8, fat: 0 } },
  { id: 'orange_juice', label: 'Pomerančový džus 100 %', aliases: ['pomerancovy dzus', 'dzus', 'orange juice'], unit: 'ml', per100: { kcal: 45, protein: 0.7, carbs: 10.4, fat: 0.2, calcium: 11, magnesium: 11 } },
  { id: 'whey_protein', label: 'Syrovátkový protein (WPC)', aliases: ['whey', 'protein', 'syrovatkovy protein'], unit: 'g', per100: { kcal: 395, protein: 78, carbs: 7, fat: 6, calcium: 450 } },
];

function norm(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function scaleForPortion(per100: FoodEstimateRef['per100'], portionQty: number): FoodPrediction['forPortion'] {
  const f = portionQty / 100;
  return {
    kcal: Math.round(per100.kcal * f),
    protein: round1(per100.protein * f),
    carbs: round1(per100.carbs * f),
    fat: round1(per100.fat * f),
    calcium: per100.calcium !== undefined ? Math.round(per100.calcium * f) : undefined,
  };
}

function scoreMatch(queryNorm: string, queryTokens: string[], candidateText: string, unitMatch: boolean): number {
  const cNorm = norm(candidateText);
  if (!cNorm) return 0;
  const cTokens = cNorm.split(' ').filter(Boolean);
  let score = 0;
  if (cNorm === queryNorm) score = 120;
  else if (cNorm.startsWith(queryNorm)) score = 95;
  else if (cTokens.some((ct) => ct === queryNorm)) score = 88;
  else if (queryNorm.length >= 3 && cTokens.some((ct) => ct.startsWith(queryNorm))) score = 78;
  else if (queryTokens.length > 0 && queryTokens.every((qt) => cTokens.some((ct) => ct.startsWith(qt)))) score = 70;
  else if (queryTokens.length > 1) {
    let hits = 0;
    for (const qt of queryTokens) {
      if (qt.length >= 3 && cTokens.some((ct) => ct.startsWith(qt))) hits++;
    }
    if (hits > 0) score = Math.round((hits / queryTokens.length) * 52);
  }
  if (score > 0 && unitMatch) score += 6;
  return score;
}

export function predictFoodNutrition(
  nameQuery: string,
  qty: number | undefined,
  preferredUnit: 'g' | 'ml',
  history?: readonly Entry[],
): FoodPrediction[] {
  const qNorm = norm(nameQuery);
  if (qNorm.length < 2) return [];
  const qTokens = qNorm.split(' ').filter((t) => t.length >= 2);
  const portionQty = typeof qty === 'number' && Number.isFinite(qty) && qty > 0 ? qty : 100;

  const candidates: { pred: FoodPrediction; score: number; key: string }[] = [];

  if (history && history.length > 0) {
    const seenHistory = new Map<string, Entry>();
    for (const e of history) {
      if (
        e.kind !== 'food' ||
        !e.name.trim() ||
        !e.unit ||
        typeof e.kcal !== 'number' ||
        !Number.isFinite(e.kcal)
      ) {
        continue;
      }
      const key = `${norm(e.name)}|${e.unit}`;
      const prev = seenHistory.get(key);
      if (!prev || e.updated >= prev.updated) seenHistory.set(key, e);
    }

    for (const e of seenHistory.values()) {
      const sc = scoreMatch(qNorm, qTokens, e.name, e.unit === preferredUnit);
      if (sc < 34) continue;
      const per100: FoodEstimateRef['per100'] = {
        kcal: e.kcal!,
        protein: typeof e.protein === 'number' && Number.isFinite(e.protein) ? e.protein : 0,
        carbs: typeof e.carbs === 'number' && Number.isFinite(e.carbs) ? e.carbs : 0,
        fat: typeof e.fat === 'number' && Number.isFinite(e.fat) ? e.fat : 0,
        calcium: typeof e.calcium === 'number' && Number.isFinite(e.calcium) ? e.calcium : undefined,
        vitaminD: typeof e.vitaminD === 'number' && Number.isFinite(e.vitaminD) ? e.vitaminD : undefined,
        magnesium: typeof e.magnesium === 'number' && Number.isFinite(e.magnesium) ? e.magnesium : undefined,
        zinc: typeof e.zinc === 'number' && Number.isFinite(e.zinc) ? e.zinc : undefined,
        iron: typeof e.iron === 'number' && Number.isFinite(e.iron) ? e.iron : undefined,
        phosphorus: typeof e.phosphorus === 'number' && Number.isFinite(e.phosphorus) ? e.phosphorus : undefined,
      };
      // Only treat history macros as present if all three are defined — don't silently turn missing into 0
      const macrosComplete =
        typeof e.protein === 'number' &&
        typeof e.carbs === 'number' &&
        typeof e.fat === 'number';
      if (!macrosComplete) continue;

      candidates.push({
        key: `${norm(e.name)}|${e.unit}`,
        score: sc + 10,
        pred: {
          id: `hist:${e.id}`,
          label: e.name,
          source: 'Z tvého deníku',
          origin: 'history',
          unit: e.unit!,
          confidence: 'high',
          per100,
          portionQty,
          forPortion: scaleForPortion(per100, portionQty),
        },
      });
    }
  }

  for (const ref of REFERENCE_FOODS) {
    let best = scoreMatch(qNorm, qTokens, ref.label, ref.unit === preferredUnit);
    for (const alias of ref.aliases) {
      const sc = scoreMatch(qNorm, qTokens, alias, ref.unit === preferredUnit);
      if (sc > best) best = sc;
    }
    if (best < 34) continue;
    candidates.push({
      key: `${norm(ref.label)}|${ref.unit}`,
      score: best,
      pred: {
        id: `ref:${ref.id}`,
        label: ref.label,
        source: 'Odhad podle názvu · orientační',
        origin: 'reference',
        unit: ref.unit,
        confidence: best >= 75 ? 'high' : 'medium',
        per100: ref.per100,
        portionQty,
        forPortion: scaleForPortion(ref.per100, portionQty),
      },
    });
  }

  const deduped = new Map<string, { pred: FoodPrediction; score: number }>();
  for (const c of candidates) {
    const prev = deduped.get(c.key);
    if (!prev || c.score > prev.score) deduped.set(c.key, { pred: c.pred, score: c.score });
  }

  return Array.from(deduped.values())
    .sort((a, b) => b.score - a.score || a.pred.label.localeCompare(b.pred.label, 'cs'))
    .slice(0, 3)
    .map((x) => x.pred);
}
