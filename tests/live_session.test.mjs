import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeLiveRoomParticipants,
  decodeLiveSessionMeta,
  decodeLiveSignal,
  encodeLiveSessionMeta,
  encodeLiveSignal,
  extractCleanLiveMoves,
  filterPendingWorkoutInvites,
  parseLiveMoveLine,
  resolveLiveRoomId,
} from '../packages/domain/liveSession.ts';

test('live session meta encode/decode round-trip and roomId resolution', () => {
  const encoded = encodeLiveSessionMeta({
    v: 1,
    roomId: 'self',
    role: 'host',
    hostName: 'Melk',
    invitedIds: ['u2', 'u2', 'u3'],
  });
  const decoded = decodeLiveSessionMeta(encoded);
  assert.ok(decoded);
  assert.equal(decoded.role, 'host');
  assert.equal(decoded.hostName, 'Melk');
  assert.deepEqual(decoded.invitedIds, ['u2', 'u3']);
  assert.equal(resolveLiveRoomId('row-host-1', decoded), 'row-host-1');
  assert.equal(decodeLiveSessionMeta('běžný text'), null);
});

test('live signal encode/decode and move line parsing', () => {
  const sigStr = encodeLiveSignal({ t: 'join', name: 'MelkTest', handle: 'melktest' }, 1000);
  const sig = decodeLiveSignal(sigStr);
  assert.deepEqual(sig, { t: 'join', name: 'MelkTest', handle: 'melktest', ts: 1000 });
  assert.equal(decodeLiveSignal('ahoj!'), null);

  assert.deepEqual(parseLiveMoveLine('Bench Press · 80×8, 80×8'), {
    name: 'Bench Press',
    summary: '80×8, 80×8',
  });
  assert.deepEqual(
    extractCleanLiveMoves([
      'Bench Press · 80×8',
      '__forma_photo__:12345:AAAA',
      'Pull Up · 10',
      'Bench Press',
    ]),
    ['Bench Press', 'Pull Up'],
  );
});

test('computeLiveRoomParticipants tracks true invited -> joined -> left and declined statuses', () => {
  const hostMeta = encodeLiveSessionMeta({
    v: 1,
    roomId: 'room-1',
    role: 'host',
    hostName: 'Melk',
    invitedIds: ['u-joined', 'u-pending', 'u-declined', 'u-left'],
  });
  const hostWorkout = {
    id: 'room-1',
    author_id: 'u-host',
    title: 'Upper',
    volume_kg: 1200,
    sets_count: 6,
    public_text: hostMeta,
    moves_json: ['Bench Press · 80×8'],
  };
  const guestRow = {
    id: 'g-1',
    author_id: 'u-joined',
    title: 'Upper',
    volume_kg: 800,
    sets_count: 4,
    public_text: encodeLiveSessionMeta({
      v: 1,
      roomId: 'room-1',
      role: 'guest',
      hostName: 'Melk',
      invitedIds: [],
    }),
    moves_json: ['Incline DB Press · 24×2 ×10'],
  };
  const signals = [
    { author_id: 'u-joined', signal: { t: 'join', name: 'Karel', ts: 10 } },
    { author_id: 'u-declined', signal: { t: 'decline', name: 'Pepa', ts: 12 } },
    { author_id: 'u-left', signal: { t: 'join', name: 'Jana', ts: 10 } },
    { author_id: 'u-left', signal: { t: 'leave', name: 'Jana', ts: 20 } },
  ];
  const profilesById = {
    'u-host': { id: 'u-host', display_name: 'Melk', handle: 'melk' },
    'u-joined': { id: 'u-joined', display_name: 'Karel', handle: 'karel' },
    'u-pending': { id: 'u-pending', display_name: 'MelkTest', handle: 'melktest' },
  };

  const parts = computeLiveRoomParticipants({
    hostWorkout,
    roomRows: [hostWorkout, guestRow],
    signals,
    profilesById,
  });
  const byId = new Map(parts.map((p) => [p.userId, p]));
  assert.equal(byId.get('u-host')?.status, 'host');
  assert.equal(byId.get('u-joined')?.status, 'joined');
  assert.equal(byId.get('u-joined')?.setsCount, 4);
  assert.equal(byId.get('u-pending')?.status, 'invited');
  assert.equal(byId.get('u-pending')?.setsCount, 0);
  assert.equal(byId.get('u-declined')?.status, 'declined');
  assert.equal(byId.get('u-left')?.status, 'left');
});

test('filterPendingWorkoutInvites excludes declined, joined, own, and already-active rooms', () => {
  const rows = [
    {
      id: 'w-pending',
      author_id: 'host-1',
      title: 'Push',
      volume_kg: 0,
      sets_count: 0,
      public_text: encodeLiveSessionMeta({ v: 1, roomId: 'self', role: 'host', hostName: 'Melk', invitedIds: ['me'] }),
      moves_json: ['Bench Press · 60×8'],
    },
    {
      id: 'w-declined',
      author_id: 'host-1',
      title: 'Pull',
      volume_kg: 0,
      sets_count: 0,
      public_text: encodeLiveSessionMeta({ v: 1, roomId: 'self', role: 'host', hostName: 'Melk', invitedIds: ['me'] }),
      moves_json: ['Pull Up'],
    },
    {
      id: 'w-active',
      author_id: 'host-1',
      title: 'Legs',
      volume_kg: 0,
      sets_count: 0,
      public_text: encodeLiveSessionMeta({ v: 1, roomId: 'room-active', role: 'host', hostName: 'Melk', invitedIds: ['me'] }),
      moves_json: ['Squat'],
    },
    {
      id: 'w-other',
      author_id: 'host-1',
      title: 'Arms',
      volume_kg: 0,
      sets_count: 0,
      public_text: encodeLiveSessionMeta({ v: 1, roomId: 'self', role: 'host', hostName: 'Melk', invitedIds: ['someone-else'] }),
      moves_json: ['Curl'],
    },
  ];
  const pending = filterPendingWorkoutInvites({
    myUserId: 'me',
    hostLiveRows: rows,
    signalsByWorkoutId: {
      'w-declined': [{ author_id: 'me', signal: { t: 'decline', ts: 100 } }],
    },
    activeRoomId: 'room-active',
  });
  assert.equal(pending.length, 1);
  assert.equal(pending[0].workout.id, 'w-pending');
  assert.deepEqual(pending[0].cleanMoves, ['Bench Press']);
});
