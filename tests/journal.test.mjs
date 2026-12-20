import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dayKey,
  shiftDay,
  parseInput,
  validate,
  summary,
  checkImport,
} from '../packages/domain/journal.ts';

const baseMeta = {
  day: '2026-03-29',
  created: 1774782000000,
  updated: 1774782000000,
  zone: 'Europe/Prague',
  offset: -120,
};

function makeEntry(id, overrides) {
  return {
    id,
    ...baseMeta,
    ...overrides,
  };
}

test('shiftDay handles Prague DST transitions and calendar rollovers', () => {
  assert.equal(shiftDay('2026-03-28', 1), '2026-03-29');
  assert.equal(shiftDay('2026-03-29', 1), '2026-03-30');
  assert.equal(shiftDay('2026-03-29', -1), '2026-03-28');
  assert.equal(shiftDay('2026-10-25', 1), '2026-10-26');
  assert.equal(shiftDay('2026-10-25', -1), '2026-10-24');
  assert.equal(shiftDay('2026-02-28', 1), '2026-03-01');
  assert.equal(shiftDay('2026-12-31', 1), '2027-01-01');
  assert.equal(dayKey(new Date(2026, 2, 29, 0, 5)), '2026-03-29');
});

test('parseInput parses decimal commas, whitespace, zero, and blank strings', () => {
  assert.equal(parseInput('12,5'), 12.5);
  assert.equal(parseInput('  0,125  '), 0.125);
  assert.equal(parseInput('42.75'), 42.75);
  assert.equal(parseInput('0'), 0);
  assert.equal(parseInput(''), undefined);
  assert.equal(parseInput('   '), undefined);
});

test('parseInput rejects negative values, too many decimals, and invalid text', () => {
  assert.throws(() => parseInput('-1'));
  assert.throws(() => parseInput('1,2345'));
  assert.throws(() => parseInput('1,2,3'));
  assert.throws(() => parseInput('abc'));
});

test('summary distinguishes explicit zero from missing food values', () => {
  const zeroFood = makeEntry('00000000-0000-4000-8000-000000000001', {
    kind: 'food',
    name: 'Voda',
    qty: 250,
    unit: 'ml',
    kcal: 0,
  });
  const missingFood = makeEntry('00000000-0000-4000-8000-000000000002', {
    kind: 'food',
    name: 'Neznámá položka',
    qty: 100,
    unit: 'g',
  });

  assert.deepEqual(summary([zeroFood, missingFood], 'kcal'), {
    known: 1,
    count: 2,
    value: 0,
  });
  assert.deepEqual(summary([zeroFood, missingFood], 'protein'), {
    known: 0,
    count: 2,
    value: undefined,
  });
});

test('summary computes portion-scaled macros, kcal, calcium, and cost in CZK', () => {
  const entries = [
    makeEntry('00000000-0000-4000-8000-000000000001', {
      kind: 'food',
      name: 'Tvaroh',
      qty: 150,
      unit: 'g',
      kcal: 120,
      protein: 20,
      carbs: 4,
      fat: 2.5,
      calcium: 110,
      cost: 2450,
    }),
    makeEntry('00000000-0000-4000-8000-000000000002', {
      kind: 'food',
      name: 'Mléko',
      qty: 250,
      unit: 'ml',
      kcal: 46,
      protein: 3.4,
      carbs: 4.8,
      fat: 1.5,
      calcium: 120,
      cost: 1550,
    }),
    makeEntry('00000000-0000-4000-8000-000000000003', {
      kind: 'mass',
      name: 'Ranní váha',
      value: 72.4,
    }),
  ];

  assert.deepEqual(summary(entries, 'kcal'), { known: 2, count: 2, value: 295 });
  assert.deepEqual(summary(entries, 'protein'), { known: 2, count: 2, value: 38.5 });
  assert.deepEqual(summary(entries, 'carbs'), { known: 2, count: 2, value: 18 });
  assert.deepEqual(summary(entries, 'fat'), { known: 2, count: 2, value: 7.5 });
  assert.deepEqual(summary(entries, 'calcium'), { known: 2, count: 2, value: 465 });
  assert.deepEqual(summary(entries, 'cost'), { known: 2, count: 2, value: 40 });
});

test('validate accepts valid drafts across all entry kinds', () => {
  assert.doesNotThrow(() =>
    validate({
      kind: 'food',
      name: 'Ovesné vločky',
      qty: 80,
      unit: 'g',
      kcal: 0,
      cost: 0,
    }),
  );
  assert.doesNotThrow(() =>
    validate({
      kind: 'set',
      name: 'Dřep',
      kg: 100,
      reps: 5,
      rpe: 8.5,
      rest: 120,
    }),
  );
  assert.doesNotThrow(() =>
    validate({ kind: 'workout', name: 'Silový trénink', ended: 1774785600000 }),
  );
  assert.doesNotThrow(() =>
    validate({ kind: 'height', name: 'Výška', value: 178.5, period: 'am', minutesAwake: 10 }),
  );
  assert.doesNotThrow(() => validate({ kind: 'mass', name: 'Hmotnost', value: 72.3 }));
  assert.doesNotThrow(() => validate({ kind: 'sleep', name: 'Spánek', value: 8 }));
});

test('validate rejects bad values across food, measurements, and metadata', () => {
  assert.throws(() => validate({ kind: 'mass', name: '   ', value: 70 }));
  assert.throws(() => validate({ kind: 'mass', name: 'a'.repeat(97), value: 70 }));
  assert.throws(() => validate({ kind: 'food', name: 'Voda', qty: 0, unit: 'ml' }));
  assert.throws(() => validate({ kind: 'food', name: 'Voda', qty: 100, unit: 'kg' }));
  assert.throws(() => validate({ kind: 'food', name: 'Sýr', qty: 100, unit: 'g', cost: 12.5 }));
  assert.throws(() => validate({ kind: 'food', name: 'Sýr', qty: 100, unit: 'g', calcium: -1 }));
  assert.throws(() => validate({ kind: 'height', name: 'Výška', value: 175 }));
  assert.throws(() => validate({ kind: 'height', name: 'Výška', value: 9, period: 'am' }));
  assert.throws(() =>
    validate({ kind: 'height', name: 'Výška', value: 175, period: 'pm', minutesAwake: 1441 }),
  );
  assert.throws(() => validate({ kind: 'mass', name: 'Hmotnost', value: 0.05 }));
  assert.throws(() => validate({ kind: 'sleep', name: 'Spánek', value: 24.5 }));
  assert.throws(() => validate({ kind: 'other', name: 'Neznámý' }));
});

test('validate rejects fractional reps and invalid set bounds', () => {
  assert.throws(() => validate({ kind: 'set', name: 'Shyb', kg: 0, reps: 8.5 }));
  assert.throws(() => validate({ kind: 'set', name: 'Shyb', kg: 0, reps: 0 }));
  assert.throws(() => validate({ kind: 'set', name: 'Shyb', kg: -5, reps: 5 }));
  assert.throws(() => validate({ kind: 'set', name: 'Shyb', kg: 20, reps: 5, rpe: 8.25 }));
  assert.throws(() => validate({ kind: 'set', name: 'Shyb', kg: 20, reps: 5, rest: 3601 }));
});

test('checkImport rejects empty backups, malformed dates, and duplicate ids', () => {
  assert.throws(() => checkImport([]));

  const first = makeEntry('00000000-0000-4000-8000-000000000001', {
    kind: 'mass',
    name: 'Hmotnost',
    value: 70,
  });
  const duplicate = makeEntry('00000000-0000-4000-8000-000000000001', {
    kind: 'sleep',
    name: 'Spánek',
    value: 7.5,
  });
  assert.throws(() => checkImport([first, duplicate]));

  const badDate = makeEntry('00000000-0000-4000-8000-000000000002', {
    day: '2026-02-30',
    kind: 'mass',
    name: 'Hmotnost',
    value: 70,
  });
  assert.throws(() => checkImport([badDate]));

  const badId = makeEntry('not-a-uuid', {
    kind: 'mass',
    name: 'Hmotnost',
    value: 70,
  });
  assert.throws(() => checkImport([badId]));
});

test('checkImport rejects sets whose workout session is missing or wrong kind', () => {
  const orphanSet = makeEntry('00000000-0000-4000-8000-000000000002', {
    kind: 'set',
    name: 'Bench press',
    kg: 60,
    reps: 8,
    session: '00000000-0000-4000-8000-000000000001',
  });
  assert.throws(() => checkImport([orphanSet]));

  const food = makeEntry('00000000-0000-4000-8000-000000000001', {
    kind: 'food',
    name: 'Banán',
    qty: 120,
    unit: 'g',
  });
  assert.throws(() => checkImport([food, orphanSet]));
});

test('checkImport accepts a valid backup with workout, linked set, and food entries', () => {
  const workoutId = '00000000-0000-4000-8000-000000000001';
  const backup = [
    makeEntry(workoutId, {
      kind: 'workout',
      name: 'Trénink A',
      ended: 1774785600000,
    }),
    makeEntry('00000000-0000-4000-8000-000000000002', {
      kind: 'set',
      name: 'Mrtvý tah',
      kg: 120,
      reps: 5,
      rpe: 8.5,
      session: workoutId,
    }),
    makeEntry('00000000-0000-4000-8000-000000000003', {
      kind: 'food',
      name: 'Vejce',
      qty: 120,
      unit: 'g',
      kcal: 143,
      protein: 12.6,
      calcium: 56,
      cost: 1800,
    }),
  ];

  const restored = checkImport(backup);
  assert.equal(restored, backup);
  assert.equal(restored.length, 3);
});
