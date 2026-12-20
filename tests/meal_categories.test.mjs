import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createCustomMealCategory,
  DEFAULT_MEAL_CATEGORIES,
  getAllMealCategories,
  groupFoodsByMealCategory,
  resolveMealCategory,
  sanitizeCustomMealCategories,
  suggestMealCategoryByHour,
} from '../packages/domain/mealCategories.ts';
import {
  DEFAULT_PREFERENCES,
  normalizePreferences,
  parsePreferences,
  serializePreferences,
} from '../packages/domain/preferences.ts';

test('default meal categories cover Snídaně, Oběd, Večeře, Svačina with distinct colors', () => {
  assert.equal(DEFAULT_MEAL_CATEGORIES.length, 4);
  assert.deepEqual(
    DEFAULT_MEAL_CATEGORIES.map((c) => c.id),
    ['breakfast', 'lunch', 'dinner', 'snack'],
  );
  const colors = new Set(DEFAULT_MEAL_CATEGORIES.map((c) => c.color));
  assert.equal(colors.size, 4);
});

test('suggestMealCategoryByHour picks sensible default meal by time of day', () => {
  assert.equal(suggestMealCategoryByHour(7), 'breakfast');
  assert.equal(suggestMealCategoryByHour(12), 'lunch');
  assert.equal(suggestMealCategoryByHour(15), 'snack');
  assert.equal(suggestMealCategoryByHour(19), 'dinner');
  assert.equal(suggestMealCategoryByHour(2), 'snack');
});

test('createCustomMealCategory validates label, prevents duplicates, and sanitizes cleanly', () => {
  const pre = createCustomMealCategory('Před tréninkem', 'zap', '#f97316', []);
  assert.equal(pre.id, 'custom_pred_treninkem');
  assert.equal(pre.color, '#F97316');
  assert.equal(pre.builtIn, false);

  assert.throws(() => createCustomMealCategory('   ', 'zap', '#F97316', []), /Zadej název/);
  assert.throws(() => createCustomMealCategory('snídaně', 'sun', '#F97316', []), /už existuje/);
  assert.throws(() => createCustomMealCategory('před tréninkem', 'zap', '#06B6D4', [pre]), /už existuje/);

  const sanitized = sanitizeCustomMealCategories([
    pre,
    { id: 'breakfast', label: 'Fake', icon: 'sun', color: '#111111' },
    { id: 'bad_color', label: 'Bad', icon: 'zap', color: 'red' },
    { id: 'bad_icon', label: 'BadIcon', icon: 'rocket', color: '#22C55E' },
  ]);
  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].id, pre.id);
});

test('groupFoodsByMealCategory keeps category order and places legacy entries under other', () => {
  const pre = createCustomMealCategory('Po tréninku', 'protein', '#06B6D4', []);
  const cats = getAllMealCategories([pre]);
  const foods = [
    { name: 'Steak', mealCategory: 'dinner' },
    { name: 'Vejce', mealCategory: 'breakfast' },
    { name: 'Tvaroh', mealCategory: pre.id },
    { name: 'Starší záznam' },
    { name: 'Neznámá kat.', mealCategory: 'deleted_cat' },
  ];

  const groups = groupFoodsByMealCategory(foods, cats);
  assert.deepEqual(groups.map((g) => g.id), ['breakfast', 'dinner', pre.id, 'other']);
  assert.equal(groups[3].category, null);
  assert.equal(groups[3].items.length, 2);
  assert.equal(resolveMealCategory(pre.id, cats)?.label, 'Po tréninku');
});

test('preferences serialize and normalize custom mealCategories', () => {
  const pre = createCustomMealCategory('Snídaně 2', 'flame', '#EAB308', []);
  const prefs = normalizePreferences({
    ...DEFAULT_PREFERENCES,
    mealCategories: [pre],
  });
  const roundTrip = parsePreferences(serializePreferences(prefs));
  assert.equal(roundTrip.mealCategories?.length, 1);
  assert.equal(roundTrip.mealCategories?.[0].label, 'Snídaně 2');
});
