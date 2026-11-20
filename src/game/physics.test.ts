import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLapTireWear,
  computeLaunchFactor,
  computeTireWearGripMultiplier,
  computeTireWearStep,
  createInitialCarState,
  getTireHealthStatus,
  stepCarPhysics,
} from './physics';
import { createRivalGrid, resolveCarCollisions, stepRivals, type CarCollisionEvent } from './rivals';
import { TRACK, sampleAt } from './track';

test('Car stays stationary during red lights while revving engine RPM', () => {
  const s0 = sampleAt(0, TRACK);
  const heading = Math.atan2(s0.tx, s0.tz);
  const car = createInitialCarState(s0.x, s0.y, s0.z, heading, 0, 0, 0);

  for (let i = 0; i < 30; i++) {
    stepCarPhysics(car, { throttle: 1, brake: 0, steer: 0, ers: false }, TRACK, 'f1', 1 / 60, false);
  }

  assert.equal(car.speedMs, 0);
  assert.equal(car.x, s0.x);
  assert.equal(car.z, s0.z);
  assert.ok(car.rpmNorm > 0.75, `Expected high launch RPM, got ${car.rpmNorm}`);
});

test('Launch control rewards optimal 65%-91% RPM window', () => {
  const opt = computeLaunchFactor(0.78);
  const spin = computeLaunchFactor(0.98);
  const soft = computeLaunchFactor(0.2);

  assert.equal(opt.rating, 'OPTIMAL LAUNCH');
  assert.equal(spin.rating, 'WHEELSPIN');
  assert.equal(soft.rating, 'SOFT LAUNCH');
  assert.ok(opt.speedMs > spin.speedMs && spin.speedMs > soft.speedMs);
});

test('Throttle accelerates forward, steering Left increases heading, steering Right decreases heading', () => {
  const s0 = sampleAt(0, TRACK);
  const heading0 = Math.atan2(s0.tx, s0.tz);
  const car = createInitialCarState(s0.x, s0.y, s0.z, heading0, 0, 0, 0);

  for (let i = 0; i < 90; i++) {
    stepCarPhysics(car, { throttle: 1, brake: 0, steer: 0, ers: false }, TRACK, 'f1', 1 / 60, true);
  }
  assert.ok(car.speedMs > 24, `Expected >24 m/s after 1.5s full gas, got ${car.speedMs.toFixed(2)}`);

  // Steer Left (-1) => heading increases, visual front wheel angle positive
  const beforeLeft = car.heading;
  for (let i = 0; i < 20; i++) {
    stepCarPhysics(car, { throttle: 0.7, brake: 0, steer: -1, ers: false }, TRACK, 'f1', 1 / 60, true);
  }
  assert.ok(car.heading > beforeLeft, 'Steering left must increase heading (+Y rotation toward +X)');
  assert.ok(car.steerAngle > 0, 'Front wheels must visually angle positive on left turn');

  // Steer Right (+1) => heading decreases
  const beforeRight = car.heading;
  for (let i = 0; i < 35; i++) {
    stepCarPhysics(car, { throttle: 0.7, brake: 0, steer: 1, ers: false }, TRACK, 'f1', 1 / 60, true);
  }
  assert.ok(car.heading < beforeRight, 'Steering right must decrease heading');
});

test('Braking slows car rapidly and barrier collision contains car inside track bounds', () => {
  const s0 = sampleAt(0, TRACK);
  const heading0 = Math.atan2(s0.tx, s0.tz);
  const car = createInitialCarState(s0.x, s0.y, s0.z, heading0, 0, 0, 0);

  for (let i = 0; i < 120; i++) {
    stepCarPhysics(car, { throttle: 1, brake: 0, steer: 0, ers: true }, TRACK, 'f1', 1 / 60, true);
  }
  const peakSpeed = car.speedMs;
  assert.ok(peakSpeed > 32);
  assert.ok(car.ersBattery < 100, 'ERS battery must drain when boosting');

  for (let i = 0; i < 60; i++) {
    stepCarPhysics(car, { throttle: 0, brake: 1, steer: 0, ers: false }, TRACK, 'f1', 1 / 60, true);
  }
  assert.ok(car.speedMs < peakSpeed * 0.45, 'F1 brakes must decelerate rapidly');

  // Drive diagonally right toward barrier and verify barrier containment
  const wallCar = createInitialCarState(s0.x, s0.y, s0.z, heading0 - 0.85, 0, 0, 0);
  for (let i = 0; i < 150; i++) {
    stepCarPhysics(wallCar, { throttle: 1, brake: 0, steer: 0.4, ers: false }, TRACK, 'f1', 1 / 60, true);
  }
  assert.ok(
    Math.abs(wallCar.lateralOffset) <= TRACK.barrierOffset - 1.0,
    `Car lateralOffset ${wallCar.lateralOffset} exceeded barrier`
  );
});

test('Aerodynamic slipstream tow increases speed and hard braking heats carbon brake rotors', () => {
  const s0 = sampleAt(0, TRACK);
  const heading0 = Math.atan2(s0.tx, s0.tz);
  const cleanAirCar = createInitialCarState(s0.x, s0.y, s0.z, heading0, 0, 0, 0);
  const towCar = createInitialCarState(s0.x, s0.y, s0.z, heading0, 0, 0, 0);

  for (let i = 0; i < 260; i++) {
    stepCarPhysics(
      cleanAirCar,
      { throttle: 1, brake: 0, steer: 0, ers: false, slipstreamFactor: 0 },
      TRACK,
      'f1',
      1 / 60,
      true
    );
    stepCarPhysics(
      towCar,
      { throttle: 1, brake: 0, steer: 0, ers: false, slipstreamFactor: 0.9 },
      TRACK,
      'f1',
      1 / 60,
      true
    );
  }

  assert.equal(cleanAirCar.slipstreamActive, false);
  assert.equal(towCar.slipstreamActive, true);
  assert.ok(
    towCar.speedMs > cleanAirCar.speedMs + 2.0,
    `Expected slipstream tow speed (${towCar.speedMs.toFixed(2)}) > clean air (${cleanAirCar.speedMs.toFixed(2)})`
  );

  // Hard braking from high speed must heat carbon brakes noticeably
  assert.ok(towCar.brakeGlow < 0.05);
  for (let i = 0; i < 35; i++) {
    stepCarPhysics(
      towCar,
      { throttle: 0, brake: 1, steer: 0, ers: false },
      TRACK,
      'f1',
      1 / 60,
      true
    );
  }
  assert.ok(towCar.brakeGlow > 0.3, `Expected glowing carbon rotors > 0.3, got ${towCar.brakeGlow}`);
});

test('Tire wear calculation scales with surface type, lap count, and tire compound', () => {
  // Surface type scaling: gravel > grass > kerb > asphalt
  const afterAsphalt = computeTireWearStep(100, 'asphalt', 1, 60, 0.1, 'soft', 1.0);
  const afterKerb = computeTireWearStep(100, 'kerb', 1, 60, 0.1, 'soft', 1.0);
  const afterGrass = computeTireWearStep(100, 'grass', 1, 60, 0.1, 'soft', 1.0);
  const afterGravel = computeTireWearStep(100, 'gravel', 1, 60, 0.1, 'soft', 1.0);

  assert.ok(afterAsphalt < 100, 'Tire health must decrease while driving');
  assert.ok(afterKerb < afterAsphalt, 'Kerb must wear tires faster than smooth asphalt');
  assert.ok(afterGrass < afterKerb, 'Grass must wear tires faster than kerbs');
  assert.ok(afterGravel < afterGrass, 'Gravel trap must wear tires fastest');

  // Lap count scaling: Lap 5 wears tires faster than Lap 1
  const lap1Health = computeTireWearStep(100, 'asphalt', 1, 65, 0.12, 'soft', 1.0);
  const lap5Health = computeTireWearStep(100, 'asphalt', 5, 65, 0.12, 'soft', 1.0);
  assert.ok(lap5Health < lap1Health, 'Higher lap count must accelerate tire degradation');

  // Completed lap thermal step wear
  const afterLapComplete = applyLapTireWear(90, 2, 'soft');
  assert.ok(afterLapComplete < 87, `Expected lap completion wear step to reduce health below 87, got ${afterLapComplete}`);

  // Tire health status thresholds and grip dropoff
  assert.equal(getTireHealthStatus(88), 'OPTIMAL');
  assert.equal(getTireHealthStatus(60), 'GOOD');
  assert.equal(getTireHealthStatus(30), 'WORN');
  assert.equal(getTireHealthStatus(12), 'CRITICAL');

  const freshSoftGrip = computeTireWearGripMultiplier(98, 'soft');
  const criticalSoftGrip = computeTireWearGripMultiplier(10, 'soft');
  assert.ok(freshSoftGrip > 1.0, 'Fresh soft tires should provide peak grip bonus');
  assert.ok(criticalSoftGrip < 0.8, 'Critically worn tires should suffer grip cliff');
});

test('Easy AI difficulty drives at a friendlier pace than Pro AI so player can overtake', () => {
  const s0 = sampleAt(0, TRACK);
  const heading0 = Math.atan2(s0.tx, s0.tz);
  const player = createInitialCarState(s0.x, s0.y, s0.z, heading0, 0, 0, 0);

  const easyRivals = createRivalGrid(TRACK, 'apex-red', 3);
  const proRivals = createRivalGrid(TRACK, 'apex-red', 3);

  for (let i = 0; i < 120; i++) {
    stepRivals(easyRivals, player, 0, TRACK, 'f1', 1 / 60, true, 'easy');
    stepRivals(proRivals, player, 0, TRACK, 'f1', 1 / 60, true, 'pro');
  }

  assert.ok(
    easyRivals[0].lapProgress < proRivals[0].lapProgress,
    `Expected Easy AI progress (${easyRivals[0].lapProgress}) < Pro AI progress (${proRivals[0].lapProgress})`
  );
});

test('Dynamic weight transfer shifts load rearward under acceleration and forward under trail braking', () => {
  const s0 = sampleAt(0, TRACK);
  const heading0 = Math.atan2(s0.tx, s0.tz);
  const car = createInitialCarState(s0.x, s0.y, s0.z, heading0, 0, 0, 0);

  // Full throttle shifts longitudinal load to rear axle (frontLoadRatio < 0.48)
  for (let i = 0; i < 90; i++) {
    stepCarPhysics(car, { throttle: 1, brake: 0, steer: 0, ers: true }, TRACK, 'f1', 1 / 60, true);
  }
  assert.ok(
    car.frontLoadRatio < 0.46,
    `Expected rearward weight transfer under acceleration (<0.46), got ${car.frontLoadRatio}`
  );

  // Heavy braking + turn-in at high speed shifts load to front axle (frontLoadRatio > 0.54) and triggers brake lockup
  for (let i = 0; i < 6; i++) {
    stepCarPhysics(car, { throttle: 0, brake: 1, steer: -0.8, ers: false }, TRACK, 'f1', 1 / 60, true);
  }
  assert.ok(
    car.frontLoadRatio > 0.54,
    `Expected forward weight transfer under braking (>0.54), got ${car.frontLoadRatio}`
  );
  assert.ok(car.brakeLockup > 0.1, `Expected front brake lockup under max brake + steer, got ${car.brakeLockup}`);
  assert.ok(car.yawRate > 0, `Expected positive chassis yawRate when trail-braking left, got ${car.yawRate}`);
});

test('High-speed barrier crash and car-to-car collision transfer impulse, yaw spin, and accumulate damage', () => {
  const s0 = sampleAt(0, TRACK);
  const heading0 = Math.atan2(s0.tx, s0.tz);

  // 1. High-speed barrier crash accumulates structural and front-wing damage
  const wallCar = createInitialCarState(s0.x, s0.y, s0.z, heading0 - 0.75, 0, 0, 0);
  let maxWallImpact = 0;
  for (let i = 0; i < 110; i++) {
    stepCarPhysics(wallCar, { throttle: 1, brake: 0, steer: 0.45, ers: true }, TRACK, 'f1', 1 / 60, true);
    if (wallCar.wallImpact > maxWallImpact) maxWallImpact = wallCar.wallImpact;
  }
  assert.ok(maxWallImpact > 0.25, `Expected significant barrier impact impulse, got ${maxWallImpact}`);
  assert.ok(wallCar.damage > 0, `Expected barrier crash to accumulate chassis damage, got ${wallCar.damage}`);

  // 2. Car-to-car off-center rear-end collision transfers forward speed to rival and yaw spin + damage to player
  const rivals = createRivalGrid(TRACK, 'apex-red', 1);
  const targetRival = rivals[0];
  targetRival.speedMs = 30;
  const fx = Math.sin(targetRival.heading);
  const fz = Math.cos(targetRival.heading);
  const rx = -fz;
  const rz = fx;

  // Position player 3.2m behind and 0.65m off-center to the right of rival, closing at 52 m/s
  const player = createInitialCarState(
    targetRival.x - fx * 3.2 + rx * 0.65,
    targetRival.y,
    targetRival.z - fz * 3.2 + rz * 0.65,
    targetRival.heading,
    0,
    targetRival.u,
    targetRival.lateral
  );
  player.speedMs = 52;
  player.vx = fx * 52;
  player.vz = fz * 52;

  const event: CarCollisionEvent = {
    intensity: 0,
    relativeSpeedKmh: 0,
    contactX: 0,
    contactY: 0,
    contactZ: 0,
    isNoseImpact: false,
    rivalCode: '',
    rivalId: '',
  };
  const intensity = resolveCarCollisions(player, rivals, event);

  assert.ok(intensity > 0.4, `Expected strong car-to-car impact intensity, got ${intensity}`);
  assert.equal(event.isNoseImpact, true, 'Expected nose-to-diffuser impact flag');
  assert.ok(targetRival.speedMs > 30, 'Struck rival ahead must receive forward momentum jolt');
  assert.ok(targetRival.phys.impactJolt > 0.2, 'Struck opponent must receive visible 3D chassis impactJolt');
  assert.ok(Math.abs(targetRival.phys.yawRate) > 0.1, 'Struck opponent must receive yaw spin torque from off-center hit');
  assert.ok(targetRival.phys.damage > 0, 'Struck opponent must accumulate crash damage');
  assert.ok(targetRival.impactStunTimer > 0, 'Struck opponent must enter impactStunTimer slide state');
  assert.ok(player.speedMs < 52, 'Striking player must lose forward speed on impact');
  assert.ok(Math.abs(player.yawRate) > 0.1, 'Off-center impact must impart yaw spin torque');
  assert.ok(player.damage > 0 && player.frontWingDamage > 0, 'Nose impact must damage front wing');
});

test('Crashing at 200+ km/h detaches F1 wheel(s) and retires the car and struck opponent', () => {
  const s0 = sampleAt(0, TRACK);
  const heading0 = Math.atan2(s0.tx, s0.tz);

  // 1. Barrier crash at 220 km/h (61.1 m/s) detaches front wheel and retires car
  const barrierCrashCar = createInitialCarState(
    s0.x + s0.rx * (TRACK.barrierOffset - 1.5),
    s0.y,
    s0.z + s0.rz * (TRACK.barrierOffset - 1.5),
    heading0 - 0.55,
    0,
    0,
    TRACK.barrierOffset - 1.5
  );
  const fx = Math.sin(barrierCrashCar.heading);
  const fz = Math.cos(barrierCrashCar.heading);
  barrierCrashCar.speedMs = 62; // ~223 km/h
  barrierCrashCar.vx = fx * 62;
  barrierCrashCar.vz = fz * 62;

  for (let i = 0; i < 15; i++) {
    stepCarPhysics(
      barrierCrashCar,
      { throttle: 1, brake: 0, steer: 0.5, ers: false },
      TRACK,
      'f1',
      1 / 60,
      true
    );
  }

  assert.equal(barrierCrashCar.retired, true, '200+ km/h barrier crash must retire the car');
  assert.ok(
    barrierCrashCar.detachedWheels.some(Boolean),
    '200+ km/h barrier crash must detach at least one wheel'
  );
  assert.ok(barrierCrashCar.wheelJustDetached > 0, 'wheelJustDetached bitmask must be set');
  assert.equal(barrierCrashCar.tireHealth, 0, 'Retired car tire health must drop to 0');

  // 2. Car-to-car collision at 216 km/h (60 m/s) detaches front wheel and retires car AND struck opponent
  const rivals = createRivalGrid(TRACK, 'apex-red', 1);
  const r = rivals[0];
  r.speedMs = 35;
  r.phys.speedMs = 35;
  const rFx = Math.sin(r.heading);
  const rFz = Math.cos(r.heading);
  r.phys.vx = rFx * 35;
  r.phys.vz = rFz * 35;
  const fastPlayer = createInitialCarState(
    r.x - rFx * 3.1,
    r.y,
    r.z - rFz * 3.1,
    r.heading,
    0,
    r.u,
    r.lateral
  );
  fastPlayer.speedMs = 60; // 216 km/h
  fastPlayer.vx = rFx * 60;
  fastPlayer.vz = rFz * 60;

  resolveCarCollisions(fastPlayer, rivals);
  assert.equal(fastPlayer.retired, true, '200+ km/h car-to-car crash must retire the car');
  assert.ok(
    fastPlayer.detachedWheels.some(Boolean),
    '200+ km/h car-to-car crash must detach front wheel(s)'
  );
  assert.ok(
    r.phys.detachedWheels.some(Boolean),
    '200+ km/h car-to-car crash must also detach a wheel from the struck opponent'
  );
  assert.ok(
    r.phys.wheelJustDetached > 0,
    'Struck opponent wheelJustDetached bitmask must be set for 3D flying tire particle emission'
  );
});

test('Collision spark particle system triggers directional spark bursts and impact flashes on opponent and barrier collisions', async () => {
  const THREE = await import('three');
  const { createRaceParticleSystem } = await import('./particles');
  const scene = new THREE.Scene();
  const particles = createRaceParticleSystem(scene, false);

  assert.equal(particles.getActiveSparkCount(), 0);
  assert.equal(particles.getTotalCollisionSparksEmitted(), 0);

  // 1. Trigger opponent collision spark burst
  const oppSparks = particles.emitCollisionSparks({
    x: 12,
    y: 0.35,
    z: -18,
    normalX: 0.7,
    normalZ: 0.7,
    carVx: 10,
    carVz: 45,
    intensity: 0.85,
    source: 'opponent',
  });
  assert.ok(oppSparks >= 24, `Expected >=24 opponent collision sparks, got ${oppSparks}`);
  assert.equal(particles.getActiveSparkCount(), oppSparks);

  // 2. Trigger barrier collision spark burst
  const wallSparks = particles.emitCollisionSparks({
    x: 20,
    y: 0.28,
    z: -30,
    normalX: -1,
    normalZ: 0,
    carVx: 5,
    carVz: 50,
    intensity: 0.75,
    source: 'barrier',
  });
  assert.ok(wallSparks >= 20, `Expected >=20 barrier collision sparks, got ${wallSparks}`);
  assert.equal(
    particles.getTotalCollisionSparksEmitted(),
    oppSparks + wallSparks,
    'Total collision sparks counter must accumulate both opponent and barrier bursts'
  );

  // Step particle physics through ground bounce and thermal cooling
  for (let i = 0; i < 10; i++) {
    particles.update(1 / 60);
  }
  assert.ok(particles.getActiveSparkCount() > 0, 'Sparks must remain active during flight & asphalt bounce');

  particles.clear();
  assert.equal(particles.getActiveSparkCount(), 0);
  particles.dispose();
});

test('All 22 downloaded racing audio samples exist in public/audio with valid RIFF WAVE headers', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { DOWNLOADED_AUDIO_MANIFEST } = await import('./audio');

  const entries = Object.entries(DOWNLOADED_AUDIO_MANIFEST);
  assert.equal(entries.length, 22, 'Expected 22 downloaded racing sound samples in manifest');

  for (const [key, relUrl] of entries) {
    const diskPath = path.join(process.cwd(), 'public', relUrl.replace(/^\//, ''));
    assert.ok(fs.existsSync(diskPath), `Missing downloaded audio file for ${key} at ${diskPath}`);
    const buf = fs.readFileSync(diskPath);
    assert.ok(buf.length > 10000, `Audio file ${diskPath} is unexpectedly small (${buf.length} bytes)`);
    assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF', `Expected RIFF header in ${diskPath}`);
    assert.equal(buf.subarray(8, 12).toString('ascii'), 'WAVE', `Expected WAVE format in ${diskPath}`);
  }
});

test('Heavy barrier crash computes FIA G-force, triggers airborne hop + gravity landing, bends suspension, and snaps front wing', () => {
  const s0 = sampleAt(0, TRACK);
  const heading0 = Math.atan2(s0.tx, s0.tz);

  // Launch diagonally at ~225 km/h into the right barrier
  const car = createInitialCarState(
    s0.x + s0.rx * (TRACK.barrierOffset - 1.6),
    s0.y,
    s0.z + s0.rz * (TRACK.barrierOffset - 1.6),
    heading0 - 0.65,
    0,
    0,
    TRACK.barrierOffset - 1.6
  );
  const fx = Math.sin(car.heading);
  const fz = Math.cos(car.heading);
  car.speedMs = 62.5;
  car.vx = fx * 62.5;
  car.vz = fz * 62.5;

  let maxClearance = 0;
  for (let i = 0; i < 120; i++) {
    stepCarPhysics(car, { throttle: 0.4, brake: 0, steer: 0, ers: false }, TRACK, 'f1', 1 / 60, true);
    if (car.groundClearance > maxClearance) maxClearance = car.groundClearance;
  }

  assert.ok(car.peakImpactG >= 10, `Expected high FIA peakImpactG >= 10G, got ${car.peakImpactG}`);
  assert.ok(maxClearance > 0.08, `Expected heavy crash to launch car airborne (>0.08m), got ${maxClearance}`);
  assert.equal(car.groundClearance, 0, 'Gravity must settle crashed car back onto the track surface');
  assert.equal(car.frontWingDetached, true, 'Heavy high-speed barrier crash must detach the front wing');
  assert.ok(car.floorDamage > 0.1, `Expected underfloor crash damage > 0.1, got ${car.floorDamage}`);
  assert.ok(Math.abs(car.suspensionBias) > 0.05, `Expected bent suspensionBias from single-sided hit, got ${car.suspensionBias}`);
});

test('High-speed open-wheel nose-to-rear collision launches chasing car airborne with FIA G-force and wing detachment', () => {
  const rivals = createRivalGrid(TRACK, 'apex-red', 1);
  const r = rivals[0];
  r.speedMs = 28;
  r.phys.speedMs = 28;
  const fx = Math.sin(r.heading);
  const fz = Math.cos(r.heading);
  r.phys.vx = fx * 28;
  r.phys.vz = fz * 28;

  // Player closing fast at 50 m/s (180 km/h, below 200 km/h wheel-shear threshold, 22 m/s closing delta)
  const player = createInitialCarState(
    r.x - fx * 3.1,
    r.y,
    r.z - fz * 3.1,
    r.heading,
    0,
    r.u,
    r.lateral
  );
  player.speedMs = 50;
  player.vx = fx * 50;
  player.vz = fz * 50;
  player.frontWingDamage = 0.55; // Already weakened front wing should snap off on this impact

  const ev: CarCollisionEvent = {
    intensity: 0,
    relativeSpeedKmh: 0,
    impactG: 0,
    contactX: 0,
    contactY: 0,
    contactZ: 0,
    isNoseImpact: false,
    rivalCode: '',
    rivalId: '',
  };
  resolveCarCollisions(player, rivals, ev);

  assert.ok(player.vy > 1.5, `Expected open-wheel rear-end launch vy > 1.5 m/s, got ${player.vy}`);
  assert.ok(player.pitchVel < 0, `Expected nose-up pitchVel < 0 on wheel climb, got ${player.pitchVel}`);
  assert.ok((ev.impactG ?? 0) > 10, `Expected FIA impactG > 10G, got ${ev.impactG}`);
  assert.equal(player.frontWingDetached, true, 'Weakened front wing must snap completely off when damage exceeds 85%');
  assert.equal(player.frontWingJustDetached, true, 'frontWingJustDetached one-frame debris flag must fire');

  // Step a few frames and verify airborne climb then gravity descent
  let peakAirHeight = 0;
  for (let i = 0; i < 90; i++) {
    stepCarPhysics(player, { throttle: 0, brake: 0.5, steer: 0, ers: false }, TRACK, 'f1', 1 / 60, true);
    if (player.groundClearance > peakAirHeight) peakAirHeight = player.groundClearance;
  }
  assert.ok(peakAirHeight > 0.15, `Expected visible open-wheel airborne arc > 0.15m, got ${peakAirHeight}`);
  assert.equal(player.groundClearance, 0, 'Car must land back on asphalt after open-wheel hop');
});

test('Fuel burns under throttle, sequential upshifts trigger shiftCutTimer, and 3D pitch/roll spring-damper reacts dynamically', () => {
  const s0 = sampleAt(0, TRACK);
  const heading0 = Math.atan2(s0.tx, s0.tz);
  const car = createInitialCarState(s0.x, s0.y, s0.z, heading0, 0, 0, 0);
  const initialFuel = car.fuelKg;

  let sawShiftCut = false;
  let maxPitchAbs = 0;
  let maxRollAbs = 0;

  for (let i = 0; i < 180; i++) {
    stepCarPhysics(car, { throttle: 1, brake: 0, steer: 0, ers: false }, TRACK, 'f2', 1 / 60, true);
    if (car.shiftCutTimer > 0) sawShiftCut = true;
    if (Math.abs(car.pitchAngle) > maxPitchAbs) maxPitchAbs = Math.abs(car.pitchAngle);
  }

  for (let i = 0; i < 25; i++) {
    stepCarPhysics(car, { throttle: 0.4, brake: 0.3, steer: -0.75, ers: false }, TRACK, 'f2', 1 / 60, true);
    if (Math.abs(car.rollAngle) > maxRollAbs) maxRollAbs = Math.abs(car.rollAngle);
  }

  assert.ok(car.fuelKg < initialFuel, `Expected race fuel to burn below ${initialFuel}kg, got ${car.fuelKg}`);
  assert.equal(sawShiftCut, true, 'Expected sequential gearbox upshift to trigger brief shiftCutTimer');
  assert.ok(maxPitchAbs > 0.008, `Expected dynamic 3D chassis pitch response > 0.008 rad, got ${maxPitchAbs}`);
  assert.ok(maxRollAbs > 0.008, `Expected dynamic 3D chassis roll response > 0.008 rad, got ${maxRollAbs}`);
});


