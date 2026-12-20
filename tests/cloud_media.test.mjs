import assert from 'node:assert/strict';
import test from 'node:test';
import {
  attachAvatarToRarity,
  AVATAR_RARITY_KEY,
  CLOUD_PHOTO_PREFIX,
  decodeCloudMoves,
  encodeMovesWithPhoto,
  extractAvatarFromRarity,
  hasCloudPhotoEntry,
  isValidCloudHandle,
  normalizeCloudHandle,
  stripAvatarFromRarity,
  stripPhotoFromMoves,
} from '../packages/domain/cloudMedia.ts';

const SAMPLE_B64 = 'aGVsbG8td29ybGQtdGhpcy1pcy1hLXNhbXBsZS1qcGVnLWJhc2U2NC1wYXlsb2Fk';

test('encodeMovesWithPhoto appends tagged photo and strips old tags', () => {
  const now = 1_700_000_000_000;
  const oldTag = `${CLOUD_PHOTO_PREFIX}${now - 1000}:${SAMPLE_B64}`;
  const encoded = encodeMovesWithPhoto(['Bench Press', oldTag, '  ', 'Squat'], SAMPLE_B64, 72, now);
  assert.equal(encoded.length, 3);
  assert.equal(encoded[0], 'Bench Press');
  assert.equal(encoded[1], 'Squat');
  assert.ok(encoded[2].startsWith(CLOUD_PHOTO_PREFIX));
  assert.equal(hasCloudPhotoEntry(encoded), true);

  const decoded = decodeCloudMoves(encoded, now + 1000);
  assert.deepEqual(decoded.moves, ['Bench Press', 'Squat']);
  assert.equal(decoded.photoBase64, SAMPLE_B64);
  assert.equal(decoded.photoExpired, false);
  assert.equal(decoded.photoExpiresAt, now + 72 * 3_600_000);
});

test('decodeCloudMoves detects expired photos and hides tag from moves', () => {
  const now = 1_700_000_000_000;
  const encoded = encodeMovesWithPhoto(['Pull Up'], SAMPLE_B64, 1, now);
  const afterExpiry = decodeCloudMoves(encoded, now + 2 * 3_600_000);
  assert.deepEqual(afterExpiry.moves, ['Pull Up']);
  assert.equal(afterExpiry.photoBase64, undefined);
  assert.equal(afterExpiry.photoExpired, true);

  const stripped = stripPhotoFromMoves(encoded);
  assert.deepEqual(stripped, ['Pull Up']);
  assert.equal(hasCloudPhotoEntry(stripped), false);
});

test('encodeMovesWithPhoto ignores invalid or oversized base64 safely', () => {
  const tooShort = encodeMovesWithPhoto(['Deadlift'], 'abc');
  assert.deepEqual(tooShort, ['Deadlift']);

  const badChars = encodeMovesWithPhoto(['Deadlift'], 'abc def!@#$%^&*()1234567890');
  assert.deepEqual(badChars, ['Deadlift']);

  const huge = 'A'.repeat(230_000);
  const skipped = encodeMovesWithPhoto(['Deadlift'], huge);
  assert.deepEqual(skipped, ['Deadlift']);
});

test('normalizeCloudHandle enforces strict Supabase regex ^[a-z0-9_]{3,24}$', () => {
  assert.equal(isValidCloudHandle('hpt49'), true);
  assert.equal(isValidCloudHandle('ab'), false);
  assert.equal(isValidCloudHandle('Melk!'), false);

  assert.equal(normalizeCloudHandle('@Hpt49'), 'hpt49');
  assert.equal(normalizeCloudHandle('Řízek!'), 'rizek');
  assert.equal(normalizeCloudHandle('ab', 'jan.novak@email.cz'), 'jan_novak'.replace('_', ''));
  assert.equal(normalizeCloudHandle('ab'), 'ab_atlet');
  assert.equal(normalizeCloudHandle('', 'Pepa Pro'), 'pepapro');
  assert.equal(normalizeCloudHandle('a'.repeat(40)).length, 24);
  assert.equal(isValidCloudHandle(normalizeCloudHandle('')), true);
  assert.equal(isValidCloudHandle(normalizeCloudHandle('x')), true);
});

test('avatar rarity helpers keep _avatar isolated from numeric rarity counts', () => {
  const rarity = attachAvatarToRarity({ common: 4, rare: 2 }, SAMPLE_B64);
  assert.equal(rarity[AVATAR_RARITY_KEY], SAMPLE_B64);
  assert.equal(extractAvatarFromRarity(rarity), SAMPLE_B64);
  assert.deepEqual(stripAvatarFromRarity(rarity), { common: 4, rare: 2 });

  const noAvatar = attachAvatarToRarity({ common: 1 }, '');
  assert.equal(extractAvatarFromRarity(noAvatar), undefined);
  assert.deepEqual(noAvatar, { common: 1 });
});
