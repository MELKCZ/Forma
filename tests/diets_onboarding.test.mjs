import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DIET_IDS,
  DIETS,
  checkFoodForDiet,
  getDietProfile,
} from '../packages/domain/diets.ts';
import {
  DEFAULT_USER_PROFILE,
  computeDailyTargets,
  parseUserProfile,
  serializeUserProfile,
} from '../packages/domain/onboarding.ts';
import {
  RECIPES,
  calcPantryMatch,
  calcRecipeMetrics,
  recipeDietFitScore,
  recipeMatchesExclusions,
} from '../packages/domain/recipes.ts';
import {
  generateWeeklyMealPlan,
  generateWorkoutSplit,
  getDailyCoaching,
} from '../packages/domain/autoPlanner.ts';
import { scoreWorkoutPlan } from '../packages/domain/planScore.ts';
import { predictFoodNutrition } from '../packages/domain/foodEstimate.ts';
import { DEFAULT_PREFERENCES, THEME_IDS } from '../packages/domain/preferences.ts';

const SAMPLE_CATALOG = [
  { name: 'Bench Press', primary: ['chest'], secondary: ['delts', 'triceps'], equipment: 'Velká činka', mode: 'strength' },
  { name: 'Incline Dumbbell Press', primary: ['chest'], secondary: ['delts', 'triceps'], equipment: 'Jednoručky', mode: 'strength' },
  { name: 'Push-Up', primary: ['chest'], secondary: ['delts', 'triceps', 'abs'], equipment: 'Vlastní váha', mode: 'strength' },
  { name: 'Barbell Overhead Press', primary: ['delts'], secondary: ['triceps', 'abs'], equipment: 'Velká činka', mode: 'strength' },
  { name: 'Dumbbell Lateral Raise', primary: ['delts'], secondary: ['traps'], equipment: 'Jednoručky', mode: 'strength' },
  { name: 'Pull-Up', primary: ['lats'], secondary: ['biceps', 'upperBack'], equipment: 'Hrazda', mode: 'strength' },
  { name: 'Seated Cable Row', primary: ['upperBack', 'lats'], secondary: ['biceps'], equipment: 'Kladka', mode: 'strength' },
  { name: 'One-Arm Dumbbell Row', primary: ['lats', 'upperBack'], secondary: ['biceps'], equipment: 'Jednoručky', mode: 'strength' },
  { name: 'Cable Face Pull', primary: ['delts', 'upperBack'], secondary: ['traps'], equipment: 'Kladka', mode: 'strength' },
  { name: 'EZ-Bar Curl', primary: ['biceps'], secondary: ['forearms'], equipment: 'EZ osa', mode: 'strength' },
  { name: 'Dumbbell Hammer Curl', primary: ['biceps', 'forearms'], secondary: [], equipment: 'Jednoručky', mode: 'strength' },
  { name: 'Rope Triceps Pushdown', primary: ['triceps'], secondary: ['forearms'], equipment: 'Kladka', mode: 'strength' },
  { name: 'Chest Dip', primary: ['chest', 'triceps'], secondary: ['delts'], equipment: 'Bradla', mode: 'strength' },
  { name: 'Barbell Back Squat', primary: ['quads', 'glutes'], secondary: ['hamstrings', 'abs'], equipment: 'Velká činka', mode: 'strength' },
  { name: 'Dumbbell Romanian Deadlift', primary: ['hamstrings', 'glutes'], secondary: ['lowerBack'], equipment: 'Jednoručky', mode: 'strength' },
  { name: 'Dumbbell Lunge', primary: ['quads', 'glutes'], secondary: ['hamstrings'], equipment: 'Jednoručky', mode: 'strength' },
  { name: 'Barbell Hip Thrust', primary: ['glutes'], secondary: ['hamstrings'], equipment: 'Velká činka', mode: 'strength' },
  { name: 'Standing Machine Calf Raise', primary: ['calves'], secondary: [], equipment: 'Stroj', mode: 'strength' },
  { name: 'Forearm Plank', primary: ['abs'], secondary: ['obliques'], equipment: 'Vlastní váha', mode: 'timed' },
  { name: 'Side Plank', primary: ['obliques'], secondary: ['abs'], equipment: 'Vlastní váha', mode: 'timed' },
  { name: 'Dead Hang', primary: ['forearms', 'lats'], secondary: ['upperBack'], equipment: 'Hrazda', mode: 'timed' },
  { name: 'Back Extension', primary: ['lowerBack', 'glutes'], secondary: ['hamstrings'], equipment: 'Lavice', mode: 'strength' },
];

test('Forma balanced theme is default and all 7 diet profiles have valid macro ratios summing to 100%', () => {
  assert.equal(DEFAULT_PREFERENCES.theme, 'forma_balanced');
  assert.equal(THEME_IDS[0], 'forma_balanced');
  assert.ok(THEME_IDS.length >= 8);
  assert.ok(THEME_IDS.includes('apple_glass'));
  assert.ok(THEME_IDS.includes('mono_noir'));
  assert.equal(DIET_IDS.length, 7);

  for (const id of DIET_IDS) {
    const d = getDietProfile(id);
    const sum = d.macroRatio.proteinPct + d.macroRatio.carbsPct + d.macroRatio.fatPct;
    assert.equal(sum, 100, `Macro ratio for ${id} must sum to 100`);
    assert.ok(d.name.cs.length > 0 && d.name.en.length > 0);
  }
});

test('checkFoodForDiet flags seed oils for Ray Peat / Primal and stays advisory for Flexible', () => {
  const seedOilFood = { name: 'Sušenka', nova: 4, ingredients: 'pšeničná mouka, slunečnicový olej, cukr', carbs: 65 };
  const rayAlerts = checkFoodForDiet(seedOilFood, 'ray_peat');
  assert.ok(rayAlerts.some((a) => a.title.includes('PUFA')));
  assert.ok(rayAlerts.some((a) => a.title.includes('NOVA 4')));

  const carnAlerts = checkFoodForDiet({ name: 'Banán', carbs: 23 }, 'carnivore');
  assert.ok(carnAlerts.some((a) => a.title.includes('Carnivore')));

  const flexAlerts = checkFoodForDiet(seedOilFood, 'flexible');
  assert.equal(flexAlerts.length, 0);
});

test('computeDailyTargets uses exact ageYears and NEVER applies caloric deficit to minors (AGENTS.md guardrail)', () => {
  const minorProfile = {
    ...DEFAULT_USER_PROFILE,
    ageYears: 16,
    sex: 'male',
    heightCm: 174,
    weightKg: 62,
    goal: 'recomposition',
    dietId: 'ray_peat',
  };
  const minorTargets = computeDailyTargets(minorProfile);
  assert.equal(minorTargets.deficitAllowed, false);
  assert.ok(minorTargets.kcal >= 2200);
  assert.ok(Boolean(minorTargets.safetyNote));
  assert.equal(minorTargets.calciumMg, 1400);

  const minorPrimal = computeDailyTargets({ ...minorProfile, dietId: 'primal' });
  assert.equal(minorPrimal.calciumMg, 1300);

  const adult22 = computeDailyTargets({
    ...minorProfile,
    ageYears: 22,
    dietId: 'primal',
    goal: 'nutrition_energy',
  });
  const adult55 = computeDailyTargets({
    ...minorProfile,
    ageYears: 55,
    dietId: 'primal',
    goal: 'nutrition_energy',
  });
  assert.ok(adult22.kcal > adult55.kcal, 'Younger adult BMR should exceed older adult BMR');
  assert.equal(adult55.calciumMg, 1200);

  const adultRecomp = computeDailyTargets({
    ...minorProfile,
    ageYears: 22,
    dietId: 'primal',
    goal: 'recomposition',
  });
  assert.equal(adultRecomp.deficitAllowed, true);
  assert.ok(adultRecomp.kcal < adult22.kcal);

  const roundTrip = parseUserProfile(serializeUserProfile({ ...minorProfile, completed: true }));
  assert.equal(roundTrip.completed, true);
  assert.equal(roundTrip.ageYears, 16);
  assert.equal(roundTrip.ageGroup, 'minor_under_18');
  assert.equal(roundTrip.dietId, 'ray_peat');
});

test('generateWeeklyMealPlan respects exclusions, active diet, and builds 7x4 varied meals', () => {
  const carnivoreProfile = {
    ...DEFAULT_USER_PROFILE,
    dietId: 'carnivore',
    exclusions: ['no_pork'],
    trainingDaysPerWeek: 4,
  };
  const targets = computeDailyTargets(carnivoreProfile);
  const plan = generateWeeklyMealPlan(
    carnivoreProfile,
    targets,
    RECIPES,
    {},
    '2026-12-21',
    {},
    {
      calcMetrics: calcRecipeMetrics,
      calcPantry: calcPantryMatch,
      calcDietFit: recipeDietFitScore,
      matchesExclusions: recipeMatchesExclusions,
    },
  );

  assert.equal(Object.keys(plan.choices).length, 28);
  assert.ok(plan.summary.uniqueRecipes >= 4);
  for (const choice of Object.values(plan.choices)) {
    const r = RECIPES.find((x) => x.id === choice.recipeId);
    assert.ok(r);
    assert.equal(r.items.some(([id]) => id === 'pork_loin'), false);
  }
});

test('generateWorkoutSplit builds balanced splits matching requested days and equipment', () => {
  const gym4 = generateWorkoutSplit(
    { ...DEFAULT_USER_PROFILE, trainingDaysPerWeek: 4, equipment: 'full_gym', goal: 'posture_mobility' },
    SAMPLE_CATALOG,
  );
  assert.equal(gym4.length, 4);
  for (const tpl of gym4) {
    assert.ok(tpl.moves.length >= 4);
    const sc = scoreWorkoutPlan(tpl.moves, SAMPLE_CATALOG);
    assert.ok(sc.overall >= 50, `Expected solid plan score for ${tpl.name}, got ${sc.overall}`);
  }

  const home3 = generateWorkoutSplit(
    { ...DEFAULT_USER_PROFILE, trainingDaysPerWeek: 3, equipment: 'bodyweight_bar' },
    SAMPLE_CATALOG,
  );
  assert.equal(home3.length, 3);
  for (const tpl of home3) {
    for (const move of tpl.moves) {
      const ex = SAMPLE_CATALOG.find((x) => x.name === move);
      assert.ok(ex);
      assert.ok(['Vlastní váha', 'Hrazda', 'Bradla'].includes(ex.equipment));
    }
  }
});

test('getDailyCoaching recommends diet-appropriate meal and fresh muscles', () => {
  const prof = { ...DEFAULT_USER_PROFILE, dietId: 'ray_peat' };
  const targets = computeDailyTargets(prof);
  const coaching = getDailyCoaching(
    prof,
    targets,
    [],
    [
      { id: 'lats', pct: 100, status: 'fresh', hoursSinceLast: null, recentPrimarySets: 0, recentSecondarySets: 0 },
      { id: 'chest', pct: 35, status: 'fatigued', hoursSinceLast: 12, recentPrimarySets: 6, recentSecondarySets: 2 },
    ],
    RECIPES,
    { tvaroh: 300, milk: 500, orange: 300, honey: 200, cheese: 100 },
    {
      calcMetrics: calcRecipeMetrics,
      calcPantry: calcPantryMatch,
      calcDietFit: recipeDietFitScore,
      matchesExclusions: recipeMatchesExclusions,
    },
  );

  assert.ok(coaching.mealSuggestion);
  assert.ok(coaching.workoutSuggestion.freshMuscles.includes('široký zádový'));
  assert.ok(coaching.nutrientHint.title.length > 0);
});

test('predictFoodNutrition matches cola to Coca-Cola and never dark chocolate', () => {
  const preds = predictFoodNutrition('cola', 500, 'ml');
  assert.ok(preds.length > 0);
  assert.ok(preds[0].label.toLowerCase().includes('cola'));
  assert.equal(preds.some((p) => p.label.toLowerCase().includes('čokoláda')), false);
});

test('4-day split differentiates A and B sessions and keeps all 10 priority muscles', () => {
  const all10 = ['upperBack', 'lats', 'chest', 'delts', 'quads', 'hamstrings', 'glutes', 'abs', 'biceps', 'triceps'];
  const normalized = parseUserProfile(serializeUserProfile({ ...DEFAULT_USER_PROFILE, priorityMuscles: all10 }));
  assert.equal(normalized.priorityMuscles.length, 10);
  assert.ok(normalized.priorityMuscles.includes('delts'));
  assert.ok(normalized.priorityMuscles.includes('abs'));

  const split4 = generateWorkoutSplit(
    { ...normalized, trainingDaysPerWeek: 4, equipment: 'full_gym', sessionMinutes: 60 },
    SAMPLE_CATALOG,
  );
  assert.equal(split4.length, 4);
  const upperA = new Set(split4[0].moves);
  const upperB = split4[2].moves;
  const distinctInB = upperB.filter((m) => !upperA.has(m)).length;
  assert.ok(distinctInB >= Math.ceil(upperB.length * 0.6), `Expected A/B differentiation, got ${distinctInB}/${upperB.length} unique in Upper B`);
});
