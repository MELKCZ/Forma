import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateWeeklyMealPlan } from '../packages/domain/autoPlanner.ts';
import { computeDailyTargets, DEFAULT_USER_PROFILE } from '../packages/domain/onboarding.ts';
import {
  calcPantryMatch,
  calcRecipeMetrics,
  RECIPES,
  recipeDietFitScore,
  recipeMatchesExclusions,
} from '../packages/domain/recipes.ts';

test('every recipe ID in RECIPES has an explicit https guide URL in guide.ts', () => {
  const src = readFileSync(new URL('../apps/mobile/src/guide.ts', import.meta.url), 'utf8');
  for (const r of RECIPES) {
    assert.ok(
      src.includes(`${r.id}: 'https://`),
      `Missing explicit https recipe guide URL for ${r.id}`,
    );
  }
});

test('generateWeeklyMealPlan respects feasible and flags infeasible weeklyBudgetKc', () => {
  const profile = { ...DEFAULT_USER_PROFILE, ageYears: 24, ageGroup: 'adult_18_plus' };
  const targets = computeDailyTargets(profile);
  const helpers = {
    calcMetrics: calcRecipeMetrics,
    calcPantry: calcPantryMatch,
    calcDietFit: recipeDietFitScore,
    matchesExclusions: recipeMatchesExclusions,
  };

  const generous = generateWeeklyMealPlan(profile, targets, RECIPES, {}, '2026-12-20', {}, helpers, {
    weeklyBudgetKc: 3500,
  });
  assert.equal(Object.keys(generous.choices).length, 28);
  assert.ok(Object.keys(generous.choices).some((k) => k.endsWith(':s')));
  assert.ok(generous.budgetStatus);
  assert.equal(generous.budgetStatus.fits, true);
  assert.ok(generous.budgetStatus.estimatedWeeklyH <= 3500 * 100);

  const impossible = generateWeeklyMealPlan(profile, targets, RECIPES, {}, '2026-12-20', {}, helpers, {
    weeklyBudgetKc: 300,
  });
  assert.ok(impossible.budgetStatus);
  assert.equal(impossible.budgetStatus.fits, false);
  assert.ok(impossible.budgetStatus.minFeasibleWeeklyH > 300 * 100);
});
