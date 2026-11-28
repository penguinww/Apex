import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeTireWearGripMultiplier,
  computeTireWearStep,
  computeWetTireGripMultiplier,
  createInitialCarState,
  getWeatherWetness,
  stepCarPhysics,
} from './physics';
import { createRaceSession, stepRaceSession } from './raceRules';
import { createRivalGrid, setRivalTrackPosition } from './rivals';
import { TRACK, nearestSampleIndex, sampleAt } from './track';

test('Pirelli wet-dry tire crossover: Slicks win dry, Inters peak in damp, Full Wets win heavy rain', () => {
  const dryW = getWeatherWetness('dry');
  const dampW = getWeatherWetness('damp');
  const rainW = getWeatherWetness('rain');

  const drySoft =
    computeTireWearGripMultiplier(100, 'soft') * computeWetTireGripMultiplier('soft', dryW, 'asphalt');
  const dryInter =
    computeTireWearGripMultiplier(100, 'inter') * computeWetTireGripMultiplier('inter', dryW, 'asphalt');
  const dryWet =
    computeTireWearGripMultiplier(100, 'wet') * computeWetTireGripMultiplier('wet', dryW, 'asphalt');
  assert.ok(drySoft > dryInter && dryInter > dryWet, 'Dry slicks must outperform Inter and Full Wet');

  const dampSoft =
    computeTireWearGripMultiplier(100, 'soft') * computeWetTireGripMultiplier('soft', dampW, 'asphalt');
  const dampInter =
    computeTireWearGripMultiplier(100, 'inter') * computeWetTireGripMultiplier('inter', dampW, 'asphalt');
  const dampWet =
    computeTireWearGripMultiplier(100, 'wet') * computeWetTireGripMultiplier('wet', dampW, 'asphalt');
  assert.ok(
    dampInter > dampSoft && dampInter > dampWet,
    `Inter (${dampInter.toFixed(3)}) must peak above Soft (${dampSoft.toFixed(3)}) and Wet (${dampWet.toFixed(3)}) in damp conditions`
  );

  const rainSoft =
    computeTireWearGripMultiplier(100, 'soft') * computeWetTireGripMultiplier('soft', rainW, 'asphalt');
  const rainInter =
    computeTireWearGripMultiplier(100, 'inter') * computeWetTireGripMultiplier('inter', rainW, 'asphalt');
  const rainWet =
    computeTireWearGripMultiplier(100, 'wet') * computeWetTireGripMultiplier('wet', rainW, 'asphalt');
  assert.ok(
    rainWet > rainInter && rainInter > rainSoft,
    `Full Wet (${rainWet.toFixed(3)}) must beat Inter (${rainInter.toFixed(3)}) and aquaplaning Soft (${rainSoft.toFixed(3)}) in heavy rain`
  );

  // Painted kerbs lose significant grip in heavy rain compared to wet asphalt
  const wetAsphaltGrip = computeWetTireGripMultiplier('inter', rainW, 'asphalt', 0.2);
  const wetKerbGrip = computeWetTireGripMultiplier('inter', rainW, 'kerb', 0.2);
  assert.ok(wetKerbGrip < wetAsphaltGrip * 0.8, 'Painted kerbs must become slippery in rain');

  // Grooved wet tires overheat and shred much faster on bone-dry asphalt than in rain
  const wetOnDryHealth = computeTireWearStep(100, 'asphalt', 1, 65, 0.1, 'wet', 5.0, 0.0);
  const wetInRainHealth = computeTireWearStep(100, 'asphalt', 1, 65, 0.1, 'wet', 5.0, 0.92);
  assert.ok(
    100 - wetOnDryHealth > (100 - wetInRainHealth) * 2.5,
    'Full Wet compound must shred rapidly if driven on a bone-dry track'
  );
});

test('FIA wet-weather DRS lockout disables DRS when trackWetness >= 0.35', () => {
  const drsZone = TRACK.drsZones?.[0] ?? { startU: 0.1, endU: 0.2 };
  const midU = (drsZone.startU + drsZone.endU) * 0.5;
  const s = sampleAt(midU, TRACK);
  const heading = Math.atan2(s.tx, s.tz);
  const idx = nearestSampleIndex(s.x, s.z, 0, TRACK);

  const dryCar = createInitialCarState(s.x, s.y, s.z, heading, idx, midU, 0, 'soft');
  dryCar.vx = s.tx * 70;
  dryCar.vz = s.tz * 70;
  dryCar.speedMs = 70;
  stepCarPhysics(
    dryCar,
    { throttle: 1, brake: 0, steer: 0, ers: false, drsRequested: true, trackWetness: 0 },
    TRACK,
    'f1',
    1 / 60,
    true
  );
  assert.equal(dryCar.drsActive, true, 'DRS opens in dry conditions inside DRS zone');

  const wetCar = createInitialCarState(s.x, s.y, s.z, heading, idx, midU, 0, 'wet');
  wetCar.vx = s.tx * 70;
  wetCar.vz = s.tz * 70;
  wetCar.speedMs = 70;
  stepCarPhysics(
    wetCar,
    { throttle: 1, brake: 0, steer: 0, ers: false, drsRequested: true, trackWetness: 0.48 },
    TRACK,
    'f1',
    1 / 60,
    true
  );
  assert.equal(wetCar.inDrsZone, false);
  assert.equal(wetCar.drsActive, false, 'FIA wet DRS lockout must prevent DRS when damp/wet');
});

test('Driveable 3D Pit Lane enforces 80 km/h speed limiter and executes 2.4s tire/wing service', () => {
  const entryU = (TRACK.pitEntryU ?? 0.945) + 0.006;
  const s = sampleAt(entryU, TRACK);
  const heading = Math.atan2(s.tx, s.tz);
  const lat = TRACK.halfWidth + 1.2;
  const x = s.x + s.rx * lat;
  const z = s.z + s.rz * lat;
  const idx = nearestSampleIndex(x, z, 0, TRACK);

  const car = createInitialCarState(x, s.y, z, heading, idx, entryU, lat, 'soft');
  car.vx = s.tx * 34;
  car.vz = s.tz * 34;
  car.speedMs = 34;
  car.tireHealth = 22;
  car.flatSpot = 0.65;
  car.frontWingDamage = 0.9;
  car.frontWingDetached = true;

  // Step into pit entry gate with pitRequested + nextPitCompound = 'inter'
  stepCarPhysics(
    car,
    {
      throttle: 1,
      brake: 0,
      steer: 0,
      ers: false,
      pitRequested: true,
      nextPitCompound: 'inter',
    },
    TRACK,
    'f1',
    0.25,
    true
  );
  assert.equal(car.inPitLane, true, 'Car should enter pit lane corridor through entry slip road');
  assert.equal(car.pitLimiterActive, true, '80 km/h pit speed limiter must engage immediately');

  // Drive down pit lane until pit box service completes and car merges out
  let sawPitStopStart = false;
  let sawPitStopComplete = false;
  let maxPitLaneSpeedMs = 0;

  for (let step = 0; step < 1200; step++) {
    stepCarPhysics(
      car,
      {
        throttle: 1,
        brake: 0,
        steer: 0,
        ers: false,
        pitRequested: false,
        nextPitCompound: 'inter',
      },
      TRACK,
      'f1',
      1 / 60,
      true
    );
    if (car.pitStopJustStarted) sawPitStopStart = true;
    if (car.pitStopJustCompleted) sawPitStopComplete = true;
    if (car.inPitLane && step > 35) {
      maxPitLaneSpeedMs = Math.max(maxPitLaneSpeedMs, car.speedMs);
    }
    if (sawPitStopComplete && !car.inPitLane) break;
  }

  assert.equal(sawPitStopStart, true, 'Car must stop in team pit box at u ~ 0.012');
  assert.equal(sawPitStopComplete, true, '2.4s stationary pit crew service must complete');
  assert.ok(
    maxPitLaneSpeedMs <= 23.0,
    `Pit speed limiter must cap speed around 80 km/h (22.22 m/s), got ${maxPitLaneSpeedMs.toFixed(2)} m/s`
  );
  assert.equal(car.tireCompound, 'inter', 'Pit crew must fit requested nextPitCompound');
  assert.ok(car.tireHealth > 98, 'Pit stop must restore fresh 100% tire health');
  assert.equal(car.flatSpot, 0, 'Fresh tires must clear flat-spotting');
  assert.equal(car.frontWingDetached, false, 'Pit crew must replace detached front wing');
  assert.equal(car.frontWingDamage, 0, 'Pit crew must zero front wing damage');
  assert.equal(car.pitStopsCompleted, 1);
});

test('Sustained front brake lockups with ABS off accumulate tire flat-spotting', () => {
  const s = sampleAt(0.08, TRACK);
  const heading = Math.atan2(s.tx, s.tz);
  const idx = nearestSampleIndex(s.x, s.z, 0, TRACK);
  const car = createInitialCarState(s.x, s.y, s.z, heading, idx, 0.08, 0, 'soft');
  car.vx = s.tx * 78;
  car.vz = s.tz * 78;
  car.speedMs = 78;
  car.brakeBias = 0.63;

  for (let i = 0; i < 60; i++) {
    stepCarPhysics(
      car,
      {
        throttle: 0,
        brake: 1,
        steer: 0.45,
        ers: false,
        assists: { abs: 0, tractionControl: 0, steeringAssist: 0 },
        brakeBias: 0.63,
      },
      TRACK,
      'f1',
      1 / 60,
      true
    );
  }

  assert.ok(car.flatSpot > 0.02, `Expected front lockup to grind a flat spot, got ${car.flatSpot}`);
});

test('FIA Sporting Regs: 3-sector splits, Yellow Flag hazard detection, and Track Limits penalties', () => {
  const rivals = createRivalGrid(TRACK, 'crimson', 2, {}, 0.92);
  assert.equal(rivals[0].phys.tireCompound, 'wet', 'AI rivals start on Full Wets in heavy rain');

  const session = createRaceSession(3, 0, 0, TRACK, 0.5);
  session.phase = 'racing';
  session.raceTimeSec = 6.0;

  // Advance across S1 -> S2 -> S3 boundaries with >3s per sector
  const [s1End, s2End] = TRACK.sectors ?? [0.33, 0.67];
  session.sectorElapsedSec = 24.5;
  const evS1 = stepRaceSession(
    session,
    s1End + 0.02,
    0.7,
    rivals,
    'Scuderia',
    '#dc0700',
    TRACK,
    0.1
  );
  assert.equal(evS1.sectorCompleted, 1);
  assert.notEqual(session.sectorColors[0], 'none');

  session.sectorElapsedSec = 28.2;
  const evS2 = stepRaceSession(
    session,
    s2End + 0.02,
    0.7,
    rivals,
    'Scuderia',
    '#dc0700',
    TRACK,
    0.1
  );
  assert.equal(evS2.sectorCompleted, 2);
  assert.notEqual(session.sectorColors[1], 'none');

  // Place a retired car 45m ahead on track -> triggers FIA Yellow Flag
  const aheadU = s2End + 0.02 + 45 / TRACK.trackLength;
  setRivalTrackPosition(rivals[0], TRACK, aheadU, 0, 0);
  rivals[0].phys.retired = true;
  rivals[0].lapProgress = session.playerLapProgress + 45 / TRACK.trackLength;

  stepRaceSession(session, s2End + 0.021, 0.7, rivals, 'Scuderia', '#dc0700', TRACK, 0.1);
  assert.equal(session.flagStatus, 'yellow', 'Retired car within 165m ahead must wave Yellow Flag');

  // Clear hazard and trigger 4 Track Limits corner-cutting violations -> +3.0s FIA penalty
  rivals[0].phys.retired = false;
  rivals[0].speedMs = 65;
  for (let v = 1; v <= 4; v++) {
    session.trackLimitsCooldown = 0;
    const ev = stepRaceSession(
      session,
      s2End + 0.022 + v * 0.002,
      0.8,
      rivals,
      'Scuderia',
      '#dc0700',
      TRACK,
      0.1,
      undefined,
      { surface: 'grass', speedMs: 52, throttle: 1.0, inPitLane: false }
    );
    assert.equal(ev.trackLimitsWarningTriggered, v);
  }
  assert.equal(session.trackLimitsWarnings, 4);
  assert.equal(session.timePenaltySec, 3, '4th track limits violation must assess +3.0s penalty');
});
