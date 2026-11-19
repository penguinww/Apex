import test from 'node:test';
import assert from 'node:assert/strict';
import { createRaceSession, formatRaceTime, stepRaceSession } from './raceRules';
import { createRivalGrid, setRivalTrackPosition, stepRivals } from './rivals';
import { createInitialCarState } from './physics';
import { TRACK, sampleAt, wrapU } from './track';

test('FIA 5-light start sequence lights 1..5 sequentially and transitions to racing after hold', () => {
  const rivals = createRivalGrid(TRACK, 'ferrari', 9);
  const session = createRaceSession(3, 0, -0.015, TRACK, 0.8);
  session.phase = 'countdown';

  const lightsSeen: number[] = [];
  let wentLightsOut = false;

  for (let step = 0; step < 360; step++) {
    const ev = stepRaceSession(
      session,
      wrapU(-0.015),
      0.8,
      rivals,
      'Scuderia Ferrari',
      '#dc0700',
      TRACK,
      1 / 60
    );
    if (ev.lightJustIlluminated !== null) {
      lightsSeen.push(ev.lightJustIlluminated);
    }
    if (ev.lightsOutJustTriggered) {
      wentLightsOut = true;
      break;
    }
  }

  assert.deepEqual(lightsSeen, [1, 2, 3, 4, 5]);
  assert.equal(wentLightsOut, true);
  assert.equal(session.phase, 'racing');
  assert.equal(session.redLights, 0);
  assert.equal(session.launchNotice, 'OPTIMAL LAUNCH');
});

test('Lap counter ignores initial start-line crossing and finishes race after totalLaps', () => {
  const rivals = createRivalGrid(TRACK, 'ferrari', 9);
  const s0 = sampleAt(0, TRACK);
  const player = createInitialCarState(s0.x, s0.y, s0.z, 0, 0, 0.985, -2.6);
  const session = createRaceSession(2, 0, -0.015, TRACK, 0.5);
  session.phase = 'racing';

  let u = 0.985;
  let completedLaps = 0;

  // Simulate driving 2.1 full laps cleanly
  const totalSteps = 1200;
  for (let i = 0; i < totalSteps; i++) {
    u = wrapU(u + 0.0018);
    stepRivals(rivals, player, session.playerLapProgress, TRACK, 'f1', 1 / 60, true);
    const ev = stepRaceSession(
      session,
      u,
      0.8,
      rivals,
      'Scuderia Ferrari',
      '#dc0700',
      TRACK,
      1 / 60
    );
    if (ev.lapCompleted !== null) completedLaps = ev.lapCompleted;
    if (ev.raceJustFinished) break;
  }

  assert.equal(completedLaps, 2);
  assert.equal(session.phase, 'finished');
  assert.ok(session.bestLapTimeSec !== null && session.bestLapTimeSec > 0);
  assert.equal(session.standings.length, 10);
});

test('formatRaceTime formats MM:SS.mmm cleanly', () => {
  assert.equal(formatRaceTime(null), '--:--.---');
  assert.equal(formatRaceTime(84.321), '1:24.321');
});

test('AI rivals pull out to overtake slower cars cleanly and record finishTimeSec at checkered flag', () => {
  const rivals = createRivalGrid(TRACK, 'ferrari', 4);
  const s0 = sampleAt(0, TRACK);
  const blocker = createInitialCarState(s0.x, s0.y, s0.z, Math.atan2(s0.tx, s0.tz), 0, 0.02, 0);
  blocker.speedMs = 30;
  blocker.lateralOffset = 0;
  let blockerProg = 0.02;

  // Place rival 0 directly behind slow blocker in same lane using shared physics state
  setRivalTrackPosition(rivals[0], TRACK, 0.017, 0, 68);

  let maxLatPullOut = 0;
  for (let i = 0; i < 120; i++) {
    blockerProg += (blocker.speedMs * (1 / 60)) / TRACK.trackLength;
    stepRivals(rivals, blocker, blockerProg, TRACK, 'f1', 1 / 60, true, 'pro');
    maxLatPullOut = Math.max(maxLatPullOut, Math.abs(rivals[0].lateral));
  }

  assert.ok(
    maxLatPullOut > 1.8,
    `Expected AI attacker to pull out laterally >= 1.8m to overtake, maxLat=${maxLatPullOut.toFixed(2)}`
  );
  assert.ok(
    rivals[0].lapProgress > blockerProg,
    `Expected AI attacker to complete pass ahead of slow blocker`
  );

  // Verify AI crossing totalLaps records finishTimeSec accurately
  const session = createRaceSession(1, 0, -0.02, TRACK, 0.5);
  session.phase = 'racing';
  session.raceTimeSec = 78.45;
  rivals[0].lapProgress = 1.01;
  stepRaceSession(session, 0.9, 0.8, rivals, 'Scuderia Ferrari', '#dc0700', TRACK, 1 / 60);

  assert.ok(rivals[0].finishTimeSec !== null, 'Expected leading AI finishTimeSec to be recorded');
  assert.equal(session.standings[0].id, rivals[0].id);
});

