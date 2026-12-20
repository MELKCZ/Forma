import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEFAULT_HOME_WIDGETS,
  DEFAULT_PREFERENCES,
  HOME_WIDGET_IDS,
  PREFERENCES_NAME,
  THEME_IDS,
  UI_STYLE_IDS,
  COLOR_SCHEME_IDS,
  convertDistance,
  convertEnergy,
  convertLengthCmToFtIn,
  convertMinorMoney,
  convertWeight,
  formatDistance,
  formatEnergy,
  formatLength,
  formatMoney,
  formatPortion,
  formatWeight,
  parsePreferences,
  serializePreferences,
} from '../packages/domain/preferences.ts';
import { checkImport, scalePer100, validate } from '../packages/domain/journal.ts';

test('parsePreferences falls back cleanly on missing or invalid JSON and preserves valid fields', () => {
  assert.deepEqual(parsePreferences(), DEFAULT_PREFERENCES);
  assert.deepEqual(parsePreferences('not-json'), DEFAULT_PREFERENCES);
  assert.deepEqual(parsePreferences('[]'), DEFAULT_PREFERENCES);

  const partial = parsePreferences(
    JSON.stringify({
      theme: 'clean_light',
      locale: 'en',
      units: { weight: 'lb', eurRate: -5 },
      visibility: { prices: false, growthTab: 'nope' },
    }),
  );
  assert.equal(partial.theme, 'clean_light');
  assert.equal(partial.locale, 'en');
  assert.equal(partial.units.weight, 'lb');
  assert.equal(partial.units.eurRate, DEFAULT_PREFERENCES.units.eurRate);
  assert.equal(partial.visibility.prices, false);
  assert.equal(partial.visibility.growthTab, true);

  const roundTrip = parsePreferences(serializePreferences(partial));
  assert.deepEqual(roundTrip, partial);
  assert.ok(THEME_IDS.length >= 8);
  assert.ok(THEME_IDS.includes('apple_glass'));
  assert.ok(THEME_IDS.includes('mono_noir'));
  assert.ok(UI_STYLE_IDS.includes('liquid_glass'));
  assert.ok(UI_STYLE_IDS.includes('spotify'));
  assert.ok(COLOR_SCHEME_IDS.includes('boreal'));
  assert.ok(COLOR_SCHEME_IDS.includes('liminal'));
  assert.equal(DEFAULT_PREFERENCES.visibility.foodTab, true);
  assert.equal(DEFAULT_PREFERENCES.visibility.gymTab, true);
  assert.equal(DEFAULT_PREFERENCES.visibility.progressTab, true);
  assert.deepEqual(DEFAULT_PREFERENCES.homeWidgets, DEFAULT_HOME_WIDGETS);
  assert.deepEqual(DEFAULT_HOME_WIDGETS, ['workout', 'nutrition', 'watch', 'ai']);
  assert.equal(DEFAULT_PREFERENCES.stepGoal, 10000);
  const wTest = parsePreferences(
    JSON.stringify({
      homeWidgets: ['sleep', 'bad_id', 'sleep', 'watch'],
      stepGoal: 12000,
      selectedWatchKey: 'Galaxy Watch 6|12:34',
      watchAliases: { 'Galaxy Watch 6|12:34': 'Moje hodinky', '': 'skip' },
    }),
  );
  assert.deepEqual(wTest.homeWidgets, ['sleep', 'watch']);
  assert.equal(wTest.stepGoal, 12000);
  assert.equal(wTest.selectedWatchKey, 'Galaxy Watch 6|12:34');
  assert.deepEqual(wTest.watchAliases, { 'Galaxy Watch 6|12:34': 'Moje hodinky' });
  assert.ok(HOME_WIDGET_IDS.includes('watch'));
  assert.ok(HOME_WIDGET_IDS.includes('sleep'));
});

test('unit conversions preserve exact relationships and handle ft+in rollover', () => {
  assert.equal(convertWeight(100, 'kg'), 100);
  assert.ok(Math.abs(convertWeight(100, 'lb') - 220.462262) < 0.001);
  assert.equal(convertEnergy(100, 'kcal'), 100);
  assert.ok(Math.abs(convertEnergy(100, 'kj') - 418.4) < 0.001);
  assert.equal(convertDistance(10, 'km'), 10);
  assert.ok(Math.abs(convertDistance(10, 'mi') - 6.213712) < 0.001);
  assert.deepEqual(convertLengthCmToFtIn(180), { feet: 5, inches: 10.9 });
  assert.deepEqual(convertLengthCmToFtIn(182.87), { feet: 6, inches: 0 });
  assert.equal(convertMinorMoney(3240, 'CZK'), 3240);
  assert.equal(convertMinorMoney(2500, 'EUR', 25), 100);
});

test('formatters keep minor currency units, respect locale, and never turn unknown into zero', () => {
  const cz = DEFAULT_PREFERENCES.units;
  const enEur = { ...cz, weight: 'lb', length: 'ft_in', distance: 'mi', energy: 'kj', currency: 'EUR', eurRate: 25 };

  assert.equal(formatMoney(3240, cz, 'cs'), '32,40\u00A0Kč');
  assert.equal(formatMoney(998, cz, 'cs'), '9,98\u00A0Kč');
  assert.equal(formatMoney(333, cz, 'cs'), '3,33\u00A0Kč');
  assert.equal(formatMoney(5400, cz, 'cs'), '54\u00A0Kč');
  assert.equal(formatMoney(undefined, cz, 'cs'), '—');
  assert.equal(formatMoney(3250, enEur, 'en'), '1.30\u00A0€');

  assert.equal(formatEnergy(undefined, cz, 'cs'), '—');
  assert.equal(formatEnergy(0, cz, 'cs'), '0\u00A0kcal');
  assert.equal(formatEnergy(100, enEur, 'en'), '418\u00A0kJ');
  assert.equal(formatWeight(75.5, cz, 'cs'), '75,5\u00A0kg');
  assert.equal(formatWeight(undefined, cz, 'cs'), '—');
  assert.equal(formatLength(180, enEur, 'en'), "5'\u00A010.9\"");
  assert.equal(formatDistance(10, enEur, 'en'), '6.21\u00A0mi');

  assert.equal(formatPortion(250, 'ml', 'cs'), '250\u00A0ml');
  assert.equal(formatPortion(250, 'g', 'cs'), '250\u00A0g');
  assert.equal(formatPortion(undefined, 'ml', 'cs'), 'Porce v\u00A0ml neuvedena');
});

test('scalePer100 preserves precision and treats undefined separately from zero', () => {
  assert.equal(scalePer100(3.2, 250), 8);
  assert.equal(scalePer100(0, 250), 0);
  assert.equal(scalePer100(undefined, 250), undefined);
  assert.equal(scalePer100(3.2, undefined), undefined);
  assert.equal(scalePer100(-1, 100), undefined);
});

test('preferences planner entry passes validate and checkImport for encrypted backup', () => {
  const settings = serializePreferences({
    ...DEFAULT_PREFERENCES,
    theme: 'obsidian_ember',
    locale: 'en',
  });
  const draft = { kind: 'planner', name: PREFERENCES_NAME, settings };
  assert.doesNotThrow(() => validate(draft));
  const entry = {
    ...draft,
    id: '00000000-0000-4000-8000-000000000099',
    day: '2026-12-19',
    created: 1797690000000,
    updated: 1797690000000,
    zone: 'Europe/Prague',
    offset: 60,
  };
  assert.equal(checkImport([entry]).length, 1);
});

test('UI TSX files contain no emoji or pictograph icons', () => {
  const dir = 'apps/mobile/src';
  const emojiRegex = /[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u;
  const offenders = [];
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.tsx')) continue;
    const text = readFileSync(join(dir, file), 'utf8');
    if (emojiRegex.test(text)) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
});

test('App source uses custom appAlert dialog instead of native Alert.alert', () => {
  const dir = 'apps/mobile/src';
  const offenders = [];
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.tsx') && !file.endsWith('.ts')) continue;
    const text = readFileSync(join(dir, file), 'utf8');
    if (text.includes('Alert.alert(')) offenders.push(file);
  }
  assert.deepEqual(offenders, [], `Native Alert.alert found in: ${offenders.join(', ')}`);
});
