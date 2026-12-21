import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractCloudMediaId,
  formatStorageBytes,
  isAllowedCloudMediaUrl,
  mergeJournalRows,
  R2_FREE_QUOTA_BYTES,
} from '../packages/domain/cloudSync.ts';

const API = 'https://forma-api.example.workers.dev';

test('isAllowedCloudMediaUrl strictly validates origin, https and path', () => {
  const valid = `${API}/v1/media/abc12345_XYZ?k=deadbeef`;
  assert.equal(isAllowedCloudMediaUrl(valid, API), true);
  assert.equal(extractCloudMediaId(valid, API), 'abc12345_XYZ');

  // Rejects other origin, path traversal, non-https, or wrong path
  assert.equal(isAllowedCloudMediaUrl('https://evil.com/v1/media/abc12345_XYZ', API), false);
  assert.equal(isAllowedCloudMediaUrl('http://forma-api.example.workers.dev/v1/media/abc12345_XYZ', API), false);
  assert.equal(isAllowedCloudMediaUrl(`${API}/v1/media/../secret`, API), false);
  assert.equal(isAllowedCloudMediaUrl(`${API}/v1/other/abc12345_XYZ`, API), false);
  assert.equal(extractCloudMediaId('https://evil.com/v1/media/abc12345_XYZ', API), null);
  assert.equal(isAllowedCloudMediaUrl('http://localhost:8787/v1/media/local12345', 'http://localhost:8787'), true);
});

test('formatStorageBytes formats KB, MB, GB in Czech decimal notation', () => {
  assert.equal(formatStorageBytes(0), '0 MB');
  assert.equal(formatStorageBytes(512 * 1024), '512 KB');
  assert.equal(formatStorageBytes(14.2 * 1024 * 1024), '14,2 MB');
  assert.equal(formatStorageBytes(1.25 * 1024 * 1024 * 1024), '1,25 GB');
  assert.equal(R2_FREE_QUOTA_BYTES, 10 * 1024 * 1024 * 1024);
});

test('mergeJournalRows handles new items, LWW conflict resolution, tombstones and idempotence', () => {
  const local = [
    { id: 'only-local', day: '2026-12-20', kind: 'meal', created: 100, updated: 100, body: '{"id":"only-local"}', deleted: null },
    { id: 'local-newer', day: '2026-12-20', kind: 'set', created: 100, updated: 500, body: '{"id":"local-newer","kg":80}', deleted: null },
    { id: 'remote-newer', day: '2026-12-20', kind: 'set', created: 100, updated: 200, body: '{"id":"remote-newer","kg":60}', deleted: null },
    { id: 'same-clean', day: '2026-12-20', kind: 'meal', created: 100, updated: 300, body: '{"id":"same-clean"}', deleted: null },
    { id: 'tie-del-remote', day: '2026-12-20', kind: 'meal', created: 100, updated: 400, body: '{"id":"tie-del-remote"}', deleted: null },
    { id: 'tie-del-local', day: '2026-12-20', kind: 'meal', created: 100, updated: 400, body: '{"id":"tie-del-local"}', deleted: 400 },
  ];
  const remote = [
    { id: 'only-remote', day: '2026-12-20', kind: 'workout', created: 150, updated: 150, body: '{"id":"only-remote"}', deleted: null },
    { id: 'local-newer', day: '2026-12-20', kind: 'set', created: 100, updated: 300, body: '{"id":"local-newer","kg":75}', deleted: null },
    { id: 'remote-newer', day: '2026-12-20', kind: 'set', created: 100, updated: 600, body: '{"id":"remote-newer","kg":65}', deleted: null },
    { id: 'same-clean', day: '2026-12-20', kind: 'meal', created: 100, updated: 300, body: '{"id":"same-clean"}', deleted: null },
    { id: 'tie-del-remote', day: '2026-12-20', kind: 'meal', created: 100, updated: 400, body: '{"id":"tie-del-remote"}', deleted: 400 },
    { id: 'tie-del-local', day: '2026-12-20', kind: 'meal', created: 100, updated: 400, body: '{"id":"tie-del-local"}', deleted: null },
  ];

  const { toApplyLocally, toPushRemotely } = mergeJournalRows(local, remote);
  assert.deepEqual(
    toApplyLocally.map((r) => r.id).sort(),
    ['only-remote', 'remote-newer', 'tie-del-remote'],
  );
  assert.deepEqual(
    toPushRemotely.map((r) => r.id).sort(),
    ['local-newer', 'only-local', 'tie-del-local'],
  );
});
