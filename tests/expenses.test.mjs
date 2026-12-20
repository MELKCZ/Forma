import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeExpenses, mapFoodCategoryToExpense, sanitizePurchaseRecord } from '../packages/domain/expenses.ts';

test('analyzeExpenses separates purchases from diary consumed cost and produces tips in halere', () => {
  const purchases = [
    sanitizePurchaseRecord({
      id: 'p1',
      day: '2026-12-20',
      name: 'Hovězí roštěná',
      costH: 85000,
      category: mapFoodCategoryToExpense('beef'),
      source: 'pantry',
    }),
    sanitizePurchaseRecord({
      id: 'p2',
      day: '2026-12-18',
      name: 'Plnotučný tvaroh',
      costH: 3200,
      category: mapFoodCategoryToExpense('dairy'),
      source: 'shop',
    }),
    sanitizePurchaseRecord({
      id: 'p3',
      day: '2026-12-01',
      name: 'Losos filet',
      costH: 20000,
      category: 'meat',
      source: 'manual',
    }),
  ].filter(Boolean);

  const diaryEntries = [
    {
      id: 'f1',
      kind: 'food',
      name: 'Steak',
      day: '2026-12-20',
      cost: 14900,
      qty: 200,
      unit: 'g',
      created: 1,
      updated: 1,
      zone: 'Europe/Prague',
      offset: 60,
    },
  ];

  const summary = analyzeExpenses({
    purchases,
    diaryEntries,
    weeklyBudgetKc: 800,
    today: '2026-12-20',
  });

  assert.equal(summary.total7dH, 88200);
  assert.equal(summary.total30dH, 108200);
  assert.equal(summary.diaryConsumed7dH, 14900);
  assert.equal(summary.budgetDeltaH, -8200);
  assert.equal(summary.dailyBars.length, 7);
  assert.equal(summary.byCategory[0].category, 'meat');
  assert.ok(summary.tips.length >= 1);
  assert.equal(sanitizePurchaseRecord({ id: '', day: 'bad', name: '', costH: -5 }), null);
});
