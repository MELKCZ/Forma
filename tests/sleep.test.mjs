import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_USER_PROFILE } from '../packages/domain/onboarding.ts';
import { analyzeSleep } from '../packages/domain/sleep.ts';

function makeSleepEntry(day, hours) {
  return {
    id: `sleep-${day}`,
    kind: 'sleep',
    name: 'Spánek',
    day,
    value: hours,
    created: Date.parse(`${day}T07:00:00Z`),
    updated: Date.parse(`${day}T07:00:00Z`),
    zone: 'Europe/Prague',
    offset: 60,
  };
}

function hmToMinutes(hm) {
  const [h, m] = hm.split(':').map(Number);
  return h * 60 + m;
}

test('analyzeSleep computes age-aware targets and adds +0.5h after training', () => {
  const minor = analyzeSleep({
    entries: [],
    profile: { ...DEFAULT_USER_PROFILE, ageYears: 16, ageGroup: 'minor_under_18' },
    today: '2026-12-20',
  });
  assert.equal(minor.targetHours, 9.0);

  const youngAdult = analyzeSleep({
    entries: [],
    profile: { ...DEFAULT_USER_PROFILE, ageYears: 22, ageGroup: 'adult_18_plus' },
    today: '2026-12-20',
  });
  assert.equal(youngAdult.targetHours, 8.0);

  const adult = analyzeSleep({
    entries: [],
    profile: { ...DEFAULT_USER_PROFILE, ageYears: 32, ageGroup: 'adult_18_plus' },
    today: '2026-12-20',
  });
  assert.equal(adult.targetHours, 7.75);

  const adultTrained = analyzeSleep({
    entries: [],
    profile: { ...DEFAULT_USER_PROFILE, ageYears: 32, ageGroup: 'adult_18_plus' },
    todayWorkouts: 1,
    today: '2026-12-20',
  });
  assert.equal(adultTrained.targetHours, 8.25);
});

test('analyzeSleep keeps missing entries null instead of turning them into zero', () => {
  const empty = analyzeSleep({
    entries: [],
    profile: { ...DEFAULT_USER_PROFILE, ageYears: 25, ageGroup: 'adult_18_plus' },
    today: '2026-12-20',
  });
  assert.equal(empty.qualityScore, null);
  assert.equal(empty.avg7dHours, null);
  assert.equal(empty.lastNightHours, null);
  assert.equal(empty.debtHours7d, null);
  assert.equal(empty.latestStages, undefined);
  assert.equal(empty.qualityLabel, 'Chybí data');
  assert.match(empty.recommendedBedtime, /^\d{2}:\d{2}$/);
  assert.equal(hmToMinutes(empty.recommendedBedtime) % 5, 0);
});

test('analyzeSleep uses real watch stages without faking missing stages', () => {
  const withStages = analyzeSleep({
    entries: [],
    watchSessions: [
      {
        startTime: '2026-12-19T23:00:00',
        endTime: '2026-12-20T07:00:00',
        durationHours: 8,
        sourceApp: 'Samsung Health',
        stages: { deepMin: 90, remMin: 110, lightMin: 260, awakeMin: 20 },
      },
    ],
    profile: { ...DEFAULT_USER_PROFILE, ageYears: 24, ageGroup: 'adult_18_plus' },
    today: '2026-12-20',
  });
  assert.deepEqual(withStages.latestStages, { deepMin: 90, remMin: 110, lightMin: 260, awakeMin: 20 });
  assert.equal(withStages.sourceApp, 'Samsung Health');
  assert.ok(withStages.qualityScore !== null && withStages.qualityScore >= 80);

  const poorStages = analyzeSleep({
    entries: [],
    watchSessions: [
      {
        startTime: '2026-12-19T23:00:00',
        endTime: '2026-12-20T07:00:00',
        durationHours: 8,
        sourceApp: 'Samsung Health',
        stages: { deepMin: 15, remMin: 20, lightMin: 345, awakeMin: 100 },
      },
    ],
    profile: { ...DEFAULT_USER_PROFILE, ageYears: 24, ageGroup: 'adult_18_plus' },
    today: '2026-12-20',
  });
  assert.ok(poorStages.qualityScore !== null && poorStages.qualityScore < withStages.qualityScore);

  const noStages = analyzeSleep({
    entries: [makeSleepEntry('2026-12-20', 8)],
    profile: { ...DEFAULT_USER_PROFILE, ageYears: 24, ageGroup: 'adult_18_plus' },
    today: '2026-12-20',
  });
  assert.equal(noStages.latestStages, undefined);
  assert.ok(noStages.qualityScore !== null && noStages.qualityScore >= 80);
});

test('analyzeSleep shifts bedtime earlier for sleep debt capped at 45 min and rounded to 5 min', () => {
  const rested = analyzeSleep({
    entries: [
      makeSleepEntry('2026-12-17', 8),
      makeSleepEntry('2026-12-18', 8),
      makeSleepEntry('2026-12-19', 8),
      makeSleepEntry('2026-12-20', 8),
    ],
    profile: { ...DEFAULT_USER_PROFILE, ageYears: 24, ageGroup: 'adult_18_plus' },
    today: '2026-12-20',
  });
  const indebted = analyzeSleep({
    entries: [
      makeSleepEntry('2026-12-17', 4.5),
      makeSleepEntry('2026-12-18', 4.5),
      makeSleepEntry('2026-12-19', 4.5),
      makeSleepEntry('2026-12-20', 4.5),
    ],
    profile: { ...DEFAULT_USER_PROFILE, ageYears: 24, ageGroup: 'adult_18_plus' },
    today: '2026-12-20',
  });
  const restedMin = hmToMinutes(rested.recommendedBedtime);
  const indebtedMin = hmToMinutes(indebted.recommendedBedtime);
  assert.equal(restedMin % 5, 0);
  assert.equal(indebtedMin % 5, 0);
  assert.equal(restedMin - indebtedMin, 45);
});
