import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSteps } from '../packages/domain/steps.ts';

test('analyzeSteps keeps unknown days null instead of zero and computes score/streak', () => {
  const empty = analyzeSteps({ history: [], goal: 10000, today: '2026-12-20' });
  assert.equal(empty.todaySteps, null);
  assert.equal(empty.avg7d, null);
  assert.equal(empty.total7d, null);
  assert.equal(empty.activityScore, null);
  assert.equal(empty.activityLabel, 'Chybí data');
  assert.equal(empty.days.length, 7);
  assert.ok(empty.days.every((d) => d.steps === null));

  const active = analyzeSteps({
    history: [
      { day: '2026-12-18', steps: 11200, sourceApp: 'Samsung Health' },
      { day: '2026-12-19', steps: 10500, sourceApp: 'Samsung Health' },
      { day: '2026-12-20', steps: 12000, sourceApp: 'Samsung Health' },
    ],
    goal: 10000,
    today: '2026-12-20',
  });
  assert.equal(active.todaySteps, 12000);
  assert.equal(active.streakDays, 3);
  assert.equal(active.pctOfGoal, 120);
  assert.equal(active.sourceApp, 'Samsung Health');
  assert.ok(active.activityScore !== null && active.activityScore >= 90);
  assert.equal(active.activityLabel, 'Výborná');
  assert.ok(active.estDistanceKm !== null && active.estDistanceKm > 8);
});
