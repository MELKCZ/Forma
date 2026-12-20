import test from 'node:test';
import assert from 'node:assert/strict';
import { groupBrandVariants, parseApiBrand } from '../packages/domain/catalog.ts';
import { predictFoodNutrition } from '../packages/domain/foodEstimate.ts';
import { RECIPES, calcWeeklyMealScore } from '../packages/domain/recipes.ts';

test('parseApiBrand strips OFF language prefixes and formats lowercase slugs', () => {
  assert.equal(parseApiBrand(['xx:madeta']), 'Madeta');
  assert.equal(parseApiBrand(['xx:coca-cola']), 'Coca-Cola');
  assert.equal(parseApiBrand('Madeta, a.s.'), 'Madeta');
  assert.equal(parseApiBrand(['  ', 'en:olma']), 'Olma');
  assert.equal(parseApiBrand([]), undefined);
  assert.equal(parseApiBrand(undefined), undefined);
});

test('groupBrandVariants matches name fallback when brand is missing while excluding other brands', () => {
  const hits = [
    { code: '8590000000011', name: 'Madeta Jihočeské mléko 1 l', pack: '1 l' },
    { code: '8590000000028', name: 'Jihočeské máslo 250 g', brand: 'Madeta', pack: '250 g' },
    { code: '8590000000035', name: 'Olma Madeta fake?', brand: 'Olma', pack: '200 g' },
    { code: '8590000000042', name: 'Pepsi 0,5 l', brand: 'Pepsi', pack: '0,5 l' },
  ];
  const variants = groupBrandVariants(hits, 'Madeta');
  assert.equal(variants.length, 2);
  assert.ok(variants.every((v) => v.brand === 'Madeta'));
});

test('predictFoodNutrition scales portions, preserves g vs ml, and prefers complete history entries', () => {
  const chicken200 = predictFoodNutrition('kuřecí prsa', 200, 'g');
  assert.ok(chicken200.length > 0);
  assert.equal(chicken200[0].unit, 'g');
  assert.equal(chicken200[0].portionQty, 200);
  assert.equal(chicken200[0].forPortion.kcal, 240);
  assert.equal(chicken200[0].forPortion.protein, 45);

  const milk300 = predictFoodNutrition('mléko', 300, 'ml');
  assert.ok(milk300.length > 0);
  assert.equal(milk300[0].unit, 'ml');
  assert.equal(milk300[0].forPortion.kcal, Math.round(milk300[0].per100.kcal * 3));

  // Short queries return empty
  assert.deepEqual(predictFoodNutrition('a', 100, 'g'), []);

  // History entry with complete macros is preferred; incomplete history entry is skipped
  const history = [
    {
      id: 'h1',
      kind: 'food',
      name: 'Domácí tvaroh',
      unit: 'g',
      kcal: 150,
      protein: 14,
      carbs: 3,
      fat: 9,
      day: '2026-12-18',
      created: 100,
      updated: 200,
      zone: 'Europe/Prague',
      offset: 60,
    },
    {
      id: 'h2',
      kind: 'food',
      name: 'Domácí tvaroh neúplný',
      unit: 'g',
      kcal: 150,
      day: '2026-12-18',
      created: 100,
      updated: 201,
      zone: 'Europe/Prague',
      offset: 60,
    },
  ];
  const fromHist = predictFoodNutrition('domaci tvaroh', 150, 'g', history);
  assert.equal(fromHist[0].origin, 'history');
  assert.equal(fromHist[0].label, 'Domácí tvaroh');
  assert.equal(fromHist[0].forPortion.kcal, 225);
  assert.ok(!fromHist.some((p) => p.label.includes('neúplný')));
});

test('calcWeeklyMealScore rewards diverse meals across 7 days and keeps score in 0-100', () => {
  const days = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];
  const find = (id) => RECIPES.find((r) => r.id === id);

  const varied = days.flatMap((day, i) => [
    { day, recipe: find(i % 2 === 0 ? 'scramble_tvaroh' : 'cheese_omelette'), mult: 1, cooked: i === 0 },
    { day, recipe: find(i % 3 === 0 ? 'salmon_orange' : i % 3 === 1 ? 'steak_apple' : 'chicken_cream'), mult: 1, cooked: false },
    { day, recipe: find(i % 2 === 0 ? 'yogurt_bowl' : 'kefir_berry_bowl'), mult: 1, cooked: false },
  ]);
  const monotonous = days.flatMap((day) => [
    { day, recipe: find('turkey_banana'), mult: 0.5, cooked: false },
    { day, recipe: find('turkey_banana'), mult: 0.5, cooked: false },
    { day, recipe: find('turkey_banana'), mult: 0.5, cooked: false },
  ]);

  const vScore = calcWeeklyMealScore(varied);
  const mScore = calcWeeklyMealScore(monotonous);

  assert.equal(Object.keys(vScore.byDay).length, 7);
  assert.ok(vScore.overall >= 0 && vScore.overall <= 100);
  assert.ok(mScore.overall >= 0 && mScore.overall <= 100);
  assert.ok(vScore.overall > mScore.overall, `Expected varied (${vScore.overall}) > monotonous (${mScore.overall})`);
  assert.ok(vScore.varietyScore > mScore.varietyScore);
  assert.ok(mScore.tip.length > 0);
});
