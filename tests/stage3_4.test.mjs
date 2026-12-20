import test from 'node:test';
import assert from 'node:assert/strict';
import { foodPhoto } from '../packages/domain/barcode.ts';
import { buildDealLinks, calcShoppingCost, INGS, RECIPES } from '../packages/domain/recipes.ts';
import { estimateE1rm } from '../packages/domain/prediction.ts';
import { calcMuscleRecovery } from '../packages/domain/recovery.ts';
import { suggestExercisesForToday } from '../packages/domain/planner.ts';
import { scoreWorkoutPlan } from '../packages/domain/planScore.ts';
import { computeGamification, evaluateDay, levelRankTitle, RARITY_LABEL } from '../packages/domain/gamification.ts';
import { countWorkoutRecords } from '../packages/domain/records.ts';

test('foodPhoto allows only verified OFF and TheMealDB HTTPS URLs', () => {
  assert.ok(foodPhoto('https://images.openfoodfacts.org/images/products/859/400/000/0012/front_cs.1.200.jpg'));
  assert.ok(foodPhoto('https://www.themealdb.com/images/media/meals/vussxq1511882648.jpg/preview'));
  assert.ok(foodPhoto('https://www.themealdb.com/images/ingredients/Minced%20Beef-Small.png'));
  assert.equal(foodPhoto('https://evil.example.com/photo.jpg'), undefined);
  assert.equal(foodPhoto('http://www.themealdb.com/images/ingredients/Beef-Small.png'), undefined);
  assert.equal(foodPhoto('javascript:alert(1)'), undefined);
  assert.ok(Object.values(INGS).every((ing) => Boolean(ing.image && foodPhoto(ing.image) && ing.dealQuery)));
  assert.ok(RECIPES.every((r) => Boolean(r.image && foodPhoto(r.image))));
});

test('buildDealLinks returns valid Czech discount and grocery search links', () => {
  const links = buildDealLinks('máslo 250g');
  assert.equal(links.length, 3);
  assert.ok(links[0].url.startsWith('https://www.kupi.cz/hledej?f='));
  assert.ok(links[1].url.startsWith('https://www.kosik.cz/vyhledavani?search='));
  assert.ok(links[2].url.startsWith('https://www.rohlik.cz/hledat?q='));
  assert.ok(links.every((l) => l.url.includes(encodeURIComponent('máslo 250g'))));
});

test('calcShoppingCost computes pack and consumed prices in exact haléře', () => {
  const cost = calcShoppingCost([
    { id: 'eggs', buyG: 300 },
    { id: 'butter', buyG: 260 },
  ]);
  // eggs: defG=600, defKc=65 -> 1 pack = 6500 h, consumed 300/600 = 3250 h
  assert.equal(cost.byId.eggs?.packs, 1);
  assert.equal(cost.byId.eggs?.packCostH, 6500);
  assert.equal(cost.byId.eggs?.consumedCostH, 3250);
  // butter: defG=250, defKc=65 -> 2 packs = 13000 h, consumed 260/250*65*100 = 6760 h
  assert.equal(cost.byId.butter?.packs, 2);
  assert.equal(cost.byId.butter?.packCostH, 13000);
  assert.equal(cost.byId.butter?.consumedCostH, 6760);
  assert.equal(cost.totalPacksH, 19500);
  assert.equal(cost.totalConsumedH, 10010);
});

test('countWorkoutRecords detects first-time records and new PRs strictly against prior history', () => {
  const base = { zone: 'Europe/Prague', offset: 60 };
  const all = [
    { id: 'w1', kind: 'workout', name: 'Day 1', day: '2026-12-18', created: 1000, updated: 1000, ended: 2000, ...base },
    { id: 's1', kind: 'set', name: 'Bench Press', session: 'w1', setType: 'normal', kg: 60, reps: 8, day: '2026-12-18', created: 1100, updated: 1100, ...base },
    { id: 'w2', kind: 'workout', name: 'Day 2', day: '2026-12-19', created: 5000, updated: 5000, ended: 6000, ...base },
    { id: 's2', kind: 'set', name: 'Bench Press', session: 'w2', setType: 'normal', kg: 65, reps: 8, day: '2026-12-19', created: 5100, updated: 5100, ...base },
    { id: 's3', kind: 'set', name: 'Pull-Up', session: 'w2', setType: 'normal', kg: 0, reps: 10, day: '2026-12-19', created: 5200, updated: 5200, ...base },
  ];
  const w1 = countWorkoutRecords('w1', all);
  assert.equal(w1.totalRecords, 1); // first bench record
  const w2 = countWorkoutRecords('w2', all);
  // Bench beat kg (65>60), e1RM, and set volume => 3 PRs; Pull-Up first time => 1 PR
  assert.equal(w2.totalRecords, 4);
  assert.equal(RARITY_LABEL.epic, 'Ego Lifter');
  assert.equal(RARITY_LABEL.legendary, 'Gym Rat');
  assert.equal(levelRankTitle(1), 'Discord Mod');
  assert.equal(levelRankTitle(8), 'Gym Rat');
});

test('estimateE1rm matches Epley formula with 1-rep identity and bounds', () => {
  assert.equal(estimateE1rm(0, 10), 0);
  assert.equal(estimateE1rm(100, 0), 0);
  assert.equal(estimateE1rm(100, 1), 100);
  assert.equal(estimateE1rm(60, 5), 70);
  assert.equal(estimateE1rm(100, 100), 200);
});

const SAMPLE_CATALOG = [
  { name: 'Bench Press', primary: ['chest'], secondary: ['delts', 'triceps'], mode: 'strength', equipment: 'Velká činka' },
  { name: 'Seated Cable Row', primary: ['lats', 'upperBack'], secondary: ['biceps'], mode: 'strength', equipment: 'Kladka' },
  { name: 'Barbell Back Squat', primary: ['quads'], secondary: ['glutes'], mode: 'strength', equipment: 'Velká činka' },
  { name: 'Dumbbell Romanian Deadlift', primary: ['hamstrings', 'glutes'], secondary: ['lowerBack'], mode: 'strength', equipment: 'Jednoručky' },
  { name: 'Dead Hang', primary: ['forearms'], secondary: ['lats'], mode: 'timed', equipment: 'Hrazda' },
  { name: 'Incline Dumbbell Press', primary: ['chest'], secondary: ['delts', 'triceps'], mode: 'strength', equipment: 'Jednoručky' },
  { name: 'Barbell Overhead Press', primary: ['delts'], secondary: ['triceps'], mode: 'strength', equipment: 'Velká činka' },
];

test('calcMuscleRecovery lowers score after recent hard sets and incorporates sleep', () => {
  const now = Date.parse('2026-12-19T18:00:00Z');
  const recentSets = [0, 1, 2, 3].map((i) => ({
    id: `s${i}`,
    kind: 'set',
    name: 'Bench Press',
    setType: 'failure',
    kg: 80,
    reps: 8,
    day: '2026-12-19',
    created: now - 2 * 3600000,
    updated: now - 2 * 3600000,
    zone: 'Europe/Prague',
    offset: 60,
  }));
  const report = calcMuscleRecovery(recentSets, now, SAMPLE_CATALOG);
  assert.ok(report.byId.chest.pct < 50, `Expected fatigued chest, got ${report.byId.chest.pct}`);
  assert.equal(report.byId.chest.status, 'fatigued');
  assert.equal(report.byId.hamstrings.pct, 100);
  assert.equal(report.byId.hamstrings.status, 'fresh');

  const suggestions = suggestExercisesForToday(SAMPLE_CATALOG, report.muscles, recentSets, '2026-12-19', 4);
  assert.ok(suggestions.length >= 3);
  assert.notEqual(suggestions[0].name, 'Bench Press');
});

test('scoreWorkoutPlan scores balanced full-body plans higher than push-only plans', () => {
  const balanced = scoreWorkoutPlan(
    ['Barbell Back Squat', 'Bench Press', 'Seated Cable Row', 'Dumbbell Romanian Deadlift', 'Dead Hang'],
    SAMPLE_CATALOG,
  );
  const pushOnly = scoreWorkoutPlan(
    ['Bench Press', 'Incline Dumbbell Press', 'Barbell Overhead Press'],
    SAMPLE_CATALOG,
  );
  assert.ok(balanced.overall > pushOnly.overall, `Expected balanced (${balanced.overall}) > pushOnly (${pushOnly.overall})`);
  assert.equal(balanced.hasDecompression, true);
  assert.ok(pushOnly.tips.some((t) => t.toLowerCase().includes('tah') || t.toLowerCase().includes('zadní')));
});

test('evaluateDay and computeGamification assign rarities, XP, levels and streaks without calorie penalties', () => {
  const base = { zone: 'Europe/Prague', offset: 60 };
  const mythicDay = [
    { id: 'w1', kind: 'workout', name: 'Push', day: '2026-12-19', ended: 200, created: 100, updated: 200, ...base },
    { id: 'm1', kind: 'mobility', name: 'Postoj u zdi', value: 60, day: '2026-12-19', created: 100, updated: 100, ...base },
    { id: 'sl1', kind: 'sleep', name: 'Spánek', value: 8, day: '2026-12-19', created: 100, updated: 100, ...base },
    { id: 'f1', kind: 'food', name: 'Steak', kcal: 600, protein: 45, carbs: 0, fat: 30, day: '2026-12-19', created: 100, updated: 100, ...base },
    { id: 'f2', kind: 'food', name: 'Jogurt', kcal: 300, protein: 15, carbs: 20, fat: 10, day: '2026-12-19', created: 100, updated: 100, ...base },
    { id: 'h1', kind: 'height', name: 'Výška', value: 180, period: 'am', day: '2026-12-19', created: 100, updated: 100, ...base },
  ];
  const r = evaluateDay('2026-12-19', mythicDay);
  assert.equal(r.rarity, 'mythic');
  assert.equal(r.score, 100);
  assert.ok(r.xp >= 120);

  const g = computeGamification(
    [
      ...mythicDay,
      { id: 'sl2', kind: 'sleep', name: 'Spánek', value: 7.5, day: '2026-12-18', created: 90, updated: 90, ...base },
    ],
    '2026-12-19',
  );
  assert.equal(g.currentStreak, 2);
  assert.equal(g.bestStreak, 2);
  assert.ok(g.level >= 2);
  assert.ok(g.rarityCounts.mythic === 1);
  assert.ok(g.badges.some((b) => b.id === 'first_workout' && b.unlocked));
});
