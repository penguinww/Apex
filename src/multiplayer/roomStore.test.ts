import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_ROOM_PLAYERS,
  PLAYER_STALE_MS,
  clearMemoryRoomsForTest,
  createRoomState,
  handleMpAction,
  handleMpGet,
  joinRoomState,
  leaveRoomState,
  normalizeRoomCode,
  pruneStalePlayers,
} from './roomStore';
import { createRaceSession, stepRaceSession } from '../game/raceRules';
import { TRACK } from '../game/track';

test('Multiplayer room lifecycle: create, idempotent join, ready, host-only start, telemetry sync, host migration', async () => {
  clearMemoryRoomsForTest();

  // 1. Host creates room via Vercel /api/mp handler
  const createRes = await handleMpAction({
    action: 'create',
    playerId: 'host-1',
    name: 'VERSTAPPEN',
    liveryId: 'redbull',
    settings: { trackSlug: 'silverstone', series: 'f1', laps: 5, aiCount: 4 },
  });
  assert.equal(createRes.ok, true);
  assert.ok(createRes.room);
  const code = createRes.room.code;
  assert.equal(code.length, 6);
  assert.equal(createRes.room.players.length, 1);
  assert.equal(createRes.room.players[0].isHost, true);

  // 2. Guest joins by room code (case-insensitive with spaces)
  const joinRes = await handleMpAction({
    action: 'join',
    code: ` ${code.toLowerCase()} `,
    playerId: 'guest-2',
    name: 'HAMILTON',
    liveryId: 'ferrari',
  });
  assert.equal(joinRes.ok, true);
  assert.equal(joinRes.room?.players.length, 2);
  assert.equal(joinRes.room?.players[1].gridSlot, 1);

  // 3. Idempotent duplicate join does not duplicate guest
  const dupJoin = await handleMpAction({
    action: 'join',
    code,
    playerId: 'guest-2',
    name: 'HAMILTON',
    liveryId: 'ferrari',
  });
  assert.equal(dupJoin.ok, true);
  assert.equal(dupJoin.room?.players.length, 2);

  // 4. Guest cannot start race (host-authoritative)
  const guestStart = await handleMpAction({
    action: 'start',
    code,
    playerId: 'guest-2',
  });
  assert.equal(guestStart.ok, false);

  // 5. Guest toggles ready, Host starts synchronized race
  await handleMpAction({
    action: 'ready',
    code,
    playerId: 'guest-2',
    ready: true,
  });
  const startRes = await handleMpAction({
    action: 'start',
    code,
    playerId: 'host-1',
  });
  assert.equal(startRes.ok, true);
  assert.equal(startRes.room?.status, 'racing');
  assert.equal(startRes.room?.raceSequence, 1);
  assert.ok((startRes.room?.raceStartEpochMs ?? 0) > Date.now());

  // 6. Both drivers sync live car telemetry and can read each other's position
  const syncHost = await handleMpAction({
    action: 'sync',
    code,
    playerId: 'host-1',
    telemetry: {
      playerId: 'host-1',
      x: 120.5,
      y: 0,
      z: -45.2,
      heading: 1.2,
      vx: 30,
      vz: 40,
      speedMs: 50,
      steerAngle: 0.1,
      rpmNorm: 0.82,
      gear: 6,
      drsActive: true,
      brakeGlow: 0,
      u: 0.25,
      lapProgress: 0.25,
      finishTimeSec: null,
      retired: false,
      damage: 0,
      frontWingDamage: 0,
      detachedWheels: [false, false, false, false],
      sentAt: Date.now(),
    },
  });
  assert.equal(syncHost.ok, true);

  const getRes = await handleMpGet(code);
  assert.equal(getRes.ok, true);
  const hostInRoom = getRes.room?.players.find((p) => p.id === 'host-1');
  assert.equal(hostInRoom?.telemetry?.x, 120.5);
  assert.equal(hostInRoom?.telemetry?.gear, 6);

  // 7. Host leaves -> host automatically migrates to guest-2
  const leaveHost = await handleMpAction({
    action: 'leave',
    code,
    playerId: 'host-1',
  });
  assert.equal(leaveHost.ok, true);
  assert.equal(leaveHost.room?.hostId, 'guest-2');
  assert.equal(leaveHost.room?.players[0].isHost, true);

  // 8. Last player leaves -> room is cleaned up
  await handleMpAction({ action: 'leave', code, playerId: 'guest-2' });
  const afterCleanup = await handleMpGet(code);
  assert.equal(afterCleanup.ok, false);
});

test('Room enforces MAX_ROOM_PLAYERS cap and prunes stale disconnected players', () => {
  const t0 = 1_000_000;
  const room = createRoomState('ABC123', 'p0', 'HOST', 'ferrari', {}, t0);
  assert.equal(normalizeRoomCode('ab-c 123!'), 'ABC123');

  for (let i = 1; i < MAX_ROOM_PLAYERS; i++) {
    const res = joinRoomState(room, `p${i}`, `DRV${i}`, 'mclaren', t0 + i * 10);
    assert.equal(res.error, undefined);
  }
  assert.equal(room.players.length, MAX_ROOM_PLAYERS);

  const overflow = joinRoomState(room, 'p-extra', 'EXTRA', 'audi', t0 + 100);
  assert.ok(overflow.error);
  assert.equal(room.players.length, MAX_ROOM_PLAYERS);

  // Advance clock past stale timeout for host p0, keeping p1 fresh
  room.players[1].lastSeenAt = t0 + PLAYER_STALE_MS + 5000;
  pruneStalePlayers(room, t0 + PLAYER_STALE_MS + 6000);
  assert.equal(room.players.length, 1);
  assert.equal(room.hostId, 'p1');
  assert.equal(room.players[0].isHost, true);

  leaveRoomState(room, 'p1', t0 + PLAYER_STALE_MS + 7000);
  assert.equal(room.players.length, 0);
});

test('stepRaceSession integrates remote human players into live standings with isHuman flag', () => {
  const session = createRaceSession(3, 0, 0.2, TRACK, 0.85);
  session.phase = 'racing';
  session.playerLapProgress = 1.4;

  stepRaceSession(
    session,
    0.4,
    0.8,
    [],
    'Ferrari',
    '#dc0700',
    TRACK,
    1 / 60,
    [
      {
        id: 'remote-human-1',
        label: 'NORRIS_ONLINE',
        teamName: 'McLaren',
        lapProgress: 1.65,
        finishTimeSec: null,
        swatchHex: '#ff8000',
      },
    ]
  );

  assert.equal(session.totalCars, 2);
  assert.equal(session.standings[0].id, 'remote-human-1');
  assert.equal(session.standings[0].isHuman, true);
  assert.equal(session.standings[1].isPlayer, true);
  assert.equal(session.playerPosition, 2);
});
