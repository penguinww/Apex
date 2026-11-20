import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialCarState } from './physics';
import { createRivalGrid, setRivalTrackPosition, stepRivals } from './rivals';
import { TRACK, sampleAt } from './track';

test('Remastered AI rivals exhibit realistic lights-out launch reaction spread by skill tier', () => {
  const rivals = createRivalGrid(TRACK, 'ferrari', 22);
  const sTier = rivals[0]; // Max Verstappen (S-tier)
  const cTier = rivals[rivals.length - 1]; // C-tier backmarker
  assert.ok(
    sTier.launchReactionSec < cTier.launchReactionSec,
    `Expected S-tier reaction (${sTier.launchReactionSec}s) < C-tier reaction (${cTier.launchReactionSec}s)`
  );

  const s0 = sampleAt(0, TRACK);
  const player = createInitialCarState(s0.x, s0.y, s0.z, Math.atan2(s0.tx, s0.tz), 0, -0.05, 0);
  // After 0.16s, S-tier should have launched while C-tier is still reacting
  for (let i = 0; i < 10; i++) {
    stepRivals(rivals, player, -0.05, TRACK, 'f1', 1 / 60, true, 'pro');
  }
  assert.ok(sTier.speedMs > cTier.speedMs, 'Expected S-tier rival to launch earlier than C-tier rival');
});

test('Remastered AI rivals tuck into slipstream tow then slingshot past, and avoid blind-spot clipping', () => {
  const rivals = createRivalGrid(TRACK, 'ferrari', 3);
  const s0 = sampleAt(0, TRACK);
  const player = createInitialCarState(s0.x, s0.y, s0.z, Math.atan2(s0.tx, s0.tz), 0, 0.9, 0);

  // Place rival 0 ~24m behind rival 1 on straight at similar-slightly faster speed -> slipstream_tow
  setRivalTrackPosition(rivals[1], TRACK, 0.024, 0, 62);
  setRivalTrackPosition(rivals[0], TRACK, 0.020, 0.4, 66);
  // Place rival 2 far away
  setRivalTrackPosition(rivals[2], TRACK, 0.5, 0, 50);

  let sawSlipstreamOrPullOut = false;
  for (let i = 0; i < 30; i++) {
    stepRivals(rivals, player, 0.9, TRACK, 'f1', 1 / 60, true, 'pro');
    if (rivals[0].tactic === 'slipstream_tow' || rivals[0].tactic === 'pull_out') {
      sawSlipstreamOrPullOut = true;
    }
  }
  assert.equal(sawSlipstreamOrPullOut, true, 'Expected AI attacker to engage slipstream tow / pull-out tactic');

  // Test AI-to-AI anti-clipping separation when two rivals start overlapping side-by-side
  setRivalTrackPosition(rivals[0], TRACK, 0.03, 0.0, 55);
  setRivalTrackPosition(rivals[1], TRACK, 0.03, 0.4, 55);
  stepRivals(rivals, player, 0.9, TRACK, 'f1', 1 / 60, true, 'pro');
  const distAfter = Math.hypot(rivals[0].x - rivals[1].x, rivals[0].z - rivals[1].z);
  assert.ok(
    distAfter >= 1.9,
    `Expected AI-to-AI anti-clipping separation >= 1.9m, got ${distAfter.toFixed(2)}m`
  );
});

test('Remastered AI defenders lock a decisive 1-move defense and backmarkers yield on blue flags', () => {
  const rivals = createRivalGrid(TRACK, 'ferrari', 2);
  const defender = rivals[1]; // defensive_blocker archetype
  defender.archetype = 'defensive_blocker';
  defender.aggression = 0.9;
  setRivalTrackPosition(defender, TRACK, 0.025, 0, 58);

  const s = sampleAt(0.022, TRACK);
  const fastPlayer = createInitialCarState(
    s.x + s.rx * 0.8,
    s.y,
    s.z + s.rz * 0.8,
    Math.atan2(s.tx, s.tz),
    0,
    0.022,
    0.8
  );
  fastPlayer.speedMs = 74;

  // Put rival 0 away
  setRivalTrackPosition(rivals[0], TRACK, 0.5, 0, 50);

  let sawDefend = false;
  for (let i = 0; i < 20; i++) {
    stepRivals(rivals, fastPlayer, 0.022 + i * 0.0001, TRACK, 'f1', 1 / 60, true, 'pro');
    if (defender.tactic === 'defend' && defender.defendCommittedSide !== 0) {
      sawDefend = true;
    }
  }
  assert.equal(sawDefend, true, 'Expected defender to lock a decisive 1-move defense side');

  // Blue flag test: player is 1 full lap ahead approaching lapped backmarker from behind
  const backmarker = rivals[0];
  setRivalTrackPosition(backmarker, TRACK, 0.025, 0, 48);
  backmarker.lapProgress = 0.025;
  stepRivals(rivals, fastPlayer, 1.022, TRACK, 'f1', 1 / 60, true, 'pro');
  assert.equal(backmarker.tactic, 'yield_blue_flag', 'Expected lapped backmarker to yield under blue flags');
});
