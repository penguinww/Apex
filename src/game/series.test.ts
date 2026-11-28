import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  CAR_SERIES_SPECS,
  buildFallbackCarRig,
  disposeSharedCarResources,
  type CarSeries,
} from './carFactory';
import { DEFAULT_LIVERY, SHOWCASE_LIVERIES } from './liveries';
import {
  SERIES_PHYSICS,
  createInitialCarState,
  stepCarPhysics,
} from './physics';
import type { ProceduralTextureSet } from './textures';
import {
  TRACK,
  elevationSlopeAt,
  getSurfaceAt,
  getSurfaceAtInto,
  sampleAt,
  sampleAtInto,
  type SamplePoint,
  type SurfaceLookupResult,
  type TrackData,
  type TrackSample,
} from './track';

function createMockTextures(): ProceduralTextureSet {
  const t = () => new THREE.Texture();
  return {
    asphalt: t(),
    asphaltBump: t(),
    asphaltNormal: t(),
    asphaltRoughness: t(),
    grass: t(),
    grassNormal: t(),
    gravel: t(),
    gravelNormal: t(),
    kerbRedWhite: t(),
    kerbRedWhiteNormal: t(),
    kerbBlueWhite: t(),
    kerbYellowBlack: t(),
    kerbGreenWhite: t(),
    kerbOrangeWhite: t(),
    carbonAlbedo: t(),
    carbonBump: t(),
    carbonNormal: t(),
    carbonRoughness: t(),
    tireBump: t(),
    tireNormal: t(),
    tireRoughness: t(),
    brakeRotorAlbedo: t(),
    brakeRotorNormal: t(),
    alcantaraNormal: t(),
    nomexNormal: t(),
    paddockSponsorBanner: t(),
    sponsorBanner: t(),
    startGantryBanner: t(),
    finishChecker: t(),
    contactShadow: t(),
    smokeSprite: t(),
    dispose: () => {},
  } as unknown as ProceduralTextureSet;
}

function createStraightTrack(grade: number): TrackData {
  const count = 200;
  const trackLength = 2000;
  const samples: TrackSample[] = [];
  for (let i = 0; i < count; i++) {
    const s = (i / count) * trackLength;
    samples.push({
      u: i / count,
      x: 0,
      y: s * grade,
      z: s,
      tx: 0,
      tz: 1,
      rx: -1,
      rz: 0,
      curv: 0,
      racingOffset: 0,
    });
  }
  return {
    slug: `test-straight-${grade}`,
    circuitName: 'Test Straight',
    samples,
    sampleCount: count,
    trackLength,
    halfWidth: 7.5,
    kerbOuter: 9.0,
    barrierOffset: 15,
    startLineU: 0,
    drsZones: [{ startU: 0.05, endU: 0.45 }],
    corners: [{ u: 0.1, name: 'Test Straight' }],
    brakingBoards: [],
    pitLane: [],
  };
}

test('F4 -> F3 -> F2 -> F1 physics scale realistically across gearbox, top speed, braking, and brake heat', () => {
  const flatTrack = createStraightTrack(0);
  const seriesOrder: CarSeries[] = ['f4', 'f3', 'f2', 'f1'];

  const peakSpeeds: Record<CarSeries, number> = { f4: 0, f3: 0, f2: 0, f1: 0 };
  const maxGears: Record<CarSeries, number> = { f4: 0, f3: 0, f2: 0, f1: 0 };
  const decelDrops: Record<CarSeries, number> = { f4: 0, f3: 0, f2: 0, f1: 0 };
  const brakeGlows: Record<CarSeries, number> = { f4: 0, f3: 0, f2: 0, f1: 0 };

  for (const series of seriesOrder) {
    const car = createInitialCarState(0, 0, 0, 0, 0, 0, 0);

    // Full throttle run for 10 seconds to reach top speed & top gear
    for (let i = 0; i < 600; i++) {
      stepCarPhysics(
        car,
        { throttle: 1, brake: 0, steer: 0, ers: false, drsRequested: true },
        flatTrack,
        series,
        1 / 60,
        true
      );
      if (car.gear > maxGears[series]) maxGears[series] = car.gear;
    }
    peakSpeeds[series] = car.speedMs;

    // Hard brake for 0.6 seconds from a standardized 55 m/s to compare braking force & rotor glow
    const brakeCar = createInitialCarState(0, 0, 100, 0, 10, 0.05, 0);
    brakeCar.speedMs = 55;
    brakeCar.vz = 55;
    for (let i = 0; i < 36; i++) {
      stepCarPhysics(
        brakeCar,
        { throttle: 0, brake: 1, steer: 0, ers: false },
        flatTrack,
        series,
        1 / 60,
        true
      );
    }
    decelDrops[series] = 55 - brakeCar.speedMs;
    brakeGlows[series] = brakeCar.brakeGlow;
  }

  // Strictly increasing top speed F4 < F3 < F2 < F1
  assert.ok(peakSpeeds.f4 < peakSpeeds.f3, `F4 (${peakSpeeds.f4}) < F3 (${peakSpeeds.f3})`);
  assert.ok(peakSpeeds.f3 < peakSpeeds.f2, `F3 (${peakSpeeds.f3}) < F2 (${peakSpeeds.f2})`);
  assert.ok(peakSpeeds.f2 < peakSpeeds.f1, `F2 (${peakSpeeds.f2}) < F1 (${peakSpeeds.f1})`);

  // Authentic gearbox counts: 6-speed for F4/F3/F2, 8-speed for F1
  assert.equal(SERIES_PHYSICS.f4.gearCount, 6);
  assert.equal(SERIES_PHYSICS.f3.gearCount, 6);
  assert.equal(SERIES_PHYSICS.f2.gearCount, 6);
  assert.equal(SERIES_PHYSICS.f1.gearCount, 8);
  assert.ok(maxGears.f4 <= 6 && maxGears.f3 <= 6 && maxGears.f2 <= 6);
  assert.equal(maxGears.f1, 8, `Expected F1 to reach 8th gear, got ${maxGears.f1}`);

  // Strictly increasing braking power F4 < F3 < F2 < F1
  assert.ok(decelDrops.f4 < decelDrops.f3, `F4 brake decel < F3`);
  assert.ok(decelDrops.f3 < decelDrops.f2, `F3 brake decel < F2`);
  assert.ok(decelDrops.f2 < decelDrops.f1, `F2 brake decel < F1`);

  // Carbon F1 brakes glow significantly hotter than steel F4 brakes
  assert.ok(
    brakeGlows.f1 > brakeGlows.f4 * 1.8,
    `Expected F1 carbon brake glow (${brakeGlows.f1.toFixed(2)}) >> F4 steel (${brakeGlows.f4.toFixed(2)})`
  );
});

test('F2 turbo surge induces stronger corner-exit power oversteer than planted F4, and F4 has no DRS', () => {
  const flatTrack = createStraightTrack(0);

  // Check DRS availability inside DRS zone (u = 0.15)
  const f4Drs = createInitialCarState(0, 0, 300, 0, 30, 0.15, 0);
  f4Drs.speedMs = 42;
  f4Drs.vz = 42;
  const f1Drs = createInitialCarState(0, 0, 300, 0, 30, 0.15, 0);
  f1Drs.speedMs = 60;
  f1Drs.vz = 60;
  stepCarPhysics(f4Drs, { throttle: 1, brake: 0, steer: 0, ers: false, drsRequested: true }, flatTrack, 'f4', 1 / 60, true);
  stepCarPhysics(f1Drs, { throttle: 1, brake: 0, steer: 0, ers: false, drsRequested: true }, flatTrack, 'f1', 1 / 60, true);
  assert.equal(f4Drs.drsActive, false, 'F4 must not activate DRS');
  assert.equal(f1Drs.drsActive, true, 'F1 must activate DRS in DRS zone');

  // Corner-exit full throttle + steering snap comparison: F2 turbo vs F4 NA
  const f4Exit = createInitialCarState(0, 0, 100, 0, 10, 0.05, 0);
  f4Exit.speedMs = 26;
  f4Exit.vz = 26;
  const f2Exit = createInitialCarState(0, 0, 100, 0, 10, 0.05, 0);
  f2Exit.speedMs = 26;
  f2Exit.vz = 26;

  let maxF4Oversteer = 0;
  let maxF2Oversteer = 0;
  for (let i = 0; i < 30; i++) {
    stepCarPhysics(f4Exit, { throttle: 1, brake: 0, steer: -0.9, ers: false }, flatTrack, 'f4', 1 / 60, true);
    stepCarPhysics(f2Exit, { throttle: 1, brake: 0, steer: -0.9, ers: false }, flatTrack, 'f2', 1 / 60, true);
    if (f4Exit.powerOversteer > maxF4Oversteer) maxF4Oversteer = f4Exit.powerOversteer;
    if (f2Exit.powerOversteer > maxF2Oversteer) maxF2Oversteer = f2Exit.powerOversteer;
  }
  assert.ok(
    maxF2Oversteer > maxF4Oversteer + 0.05,
    `Expected F2 turbo oversteer (${maxF2Oversteer.toFixed(3)}) > F4 (${maxF4Oversteer.toFixed(3)})`
  );
});

test('Gravitational elevation grade slows uphill acceleration and assists downhill speed', () => {
  const uphill = createStraightTrack(0.10); // +10% Eau Rouge-style climb
  const downhill = createStraightTrack(-0.10); // -10% descent

  assert.ok(elevationSlopeAt(20, uphill) > 0.08);
  assert.ok(elevationSlopeAt(20, downhill) < -0.08);

  const upCar = createInitialCarState(0, 0, 100, 0, 10, 0.05, 0);
  const downCar = createInitialCarState(0, 0, 100, 0, 10, 0.05, 0);
  upCar.speedMs = 25;
  upCar.vz = 25;
  downCar.speedMs = 25;
  downCar.vz = 25;

  for (let i = 0; i < 120; i++) {
    stepCarPhysics(upCar, { throttle: 1, brake: 0, steer: 0, ers: false }, uphill, 'f4', 1 / 60, true);
    stepCarPhysics(downCar, { throttle: 1, brake: 0, steer: 0, ers: false }, downhill, 'f4', 1 / 60, true);
  }

  assert.ok(
    downCar.speedMs > upCar.speedMs + 2.5,
    `Expected downhill (${downCar.speedMs.toFixed(2)} m/s) significantly faster than uphill (${upCar.speedMs.toFixed(2)} m/s)`
  );
});

test('Zero-GC sampleAtInto and getSurfaceAtInto match allocating sampleAt and getSurfaceAt exactly', () => {
  const outSample: SamplePoint = {
    u: 0,
    x: 0,
    y: 0,
    z: 0,
    tx: 0,
    tz: 1,
    rx: 1,
    rz: 0,
    curv: 0,
    racingOffset: 0,
  };
  const outSurf: SurfaceLookupResult = {
    idx: 0,
    sample: TRACK.samples[0],
    lateral: 0,
    surface: 'asphalt',
    grip: 1.56,
  };

  for (let k = 0; k < 20; k++) {
    const u = k / 20;
    const expected = sampleAt(u, TRACK);
    sampleAtInto(u, TRACK, outSample);
    assert.ok(Math.abs(outSample.x - expected.x) < 1e-9);
    assert.ok(Math.abs(outSample.y - expected.y) < 1e-9);
    assert.ok(Math.abs(outSample.z - expected.z) < 1e-9);
    assert.ok(Math.abs(outSample.curv - expected.curv) < 1e-9);

    for (const lat of [0, 8.2, 11.5]) {
      const px = expected.x + expected.rx * lat;
      const pz = expected.z + expected.rz * lat;
      const expectedSurf = getSurfaceAt(px, pz, undefined, TRACK);
      getSurfaceAtInto(px, pz, expectedSurf.idx, TRACK, outSurf);
      assert.equal(outSurf.surface, expectedSurf.surface);
      assert.equal(outSurf.grip, expectedSurf.grip);
      assert.ok(Math.abs(outSurf.lateral - expectedSurf.lateral) < 1e-6);
      assert.ok(Math.abs(outSurf.sample.u - expectedSurf.sample.u) < 1e-6);
    }
  }
});

test('Distinct F4/F3/F2/F1 car rigs attach series aero kits, share immutable GPU materials, and toggle castShadow', () => {
  const textures = createMockTextures();
  const seriesOrder: CarSeries[] = ['f4', 'f3', 'f2', 'f1'];
  const rigs = seriesOrder.map((series, idx) =>
    buildFallbackCarRig(SHOWCASE_LIVERIES[idx] ?? DEFAULT_LIVERY, textures, true, false, series, 'soft')
  );

  try {
    // Each series has its dedicated named aero kit group
    for (let i = 0; i < seriesOrder.length; i++) {
      const s = seriesOrder[i];
      const kit = rigs[i].root.getObjectByName(CAR_SERIES_SPECS[s].aeroKitName);
      assert.ok(kit, `Expected ${CAR_SERIES_SPECS[s].aeroKitName} on ${s} rig`);
    }

    // F4 has no DRS rearFlap, while F3/F2/F1 do
    assert.equal(rigs[0].rearFlap, null);
    assert.ok(rigs[1].rearFlap !== null);
    assert.ok(rigs[2].rearFlap !== null);
    assert.ok(rigs[3].rearFlap !== null);

    // F1 attaches front wheel aero brow deflectors on front steerPivots
    const f4FrontChildren = rigs[0].wheels[0].steerPivot.children.length;
    const f1FrontChildren = rigs[3].wheels[0].steerPivot.children.length;
    assert.ok(
      f1FrontChildren > f4FrontChildren,
      `Expected F1 front steerPivot to include wheel brow deflector (${f1FrontChildren} > ${f4FrontChildren})`
    );

    // Shared immutable GPU materials (tireMat) are reused across distinct rigs
    const f4TireMat = (rigs[0].wheels[0].spinNode as THREE.Mesh).material;
    const f1TireMat = (rigs[3].wheels[0].spinNode as THREE.Mesh).material;
    assert.equal(f4TireMat, f1TireMat, 'Expected immutable tire material to be shared across cars');

    // Distance-based shadow-pass culling toggle works cleanly
    const f1Rig = rigs[3];
    f1Rig.setCastShadow(false);
    let anyCasting = false;
    f1Rig.root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && (obj as THREE.Mesh).castShadow) anyCasting = true;
    });
    assert.equal(anyCasting, false, 'Expected setCastShadow(false) to disable shadow casting on all rig meshes');

    f1Rig.setCastShadow(true);
    f1Rig.root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && (obj as THREE.Mesh).castShadow) anyCasting = true;
    });
    assert.equal(anyCasting, true, 'Expected setCastShadow(true) to re-enable shadow casting');

    // Distance LOD system toggles hero micro-details and aero kits cleanly
    const heroDetails = f1Rig.root.getObjectByName('CarHeroDetails');
    const aeroKit = f1Rig.root.getObjectByName('AeroKit_F1');
    assert.ok(heroDetails, 'Expected CarHeroDetails group for mirrors/diffuser/diveplanes');
    assert.equal(heroDetails.visible, true);
    f1Rig.setLodLevel(1);
    assert.equal(heroDetails.visible, false);
    assert.equal(aeroKit?.visible, true);
    f1Rig.setLodLevel(2);
    assert.equal(aeroKit?.visible, false);
    f1Rig.setLodLevel(0);
    assert.equal(heroDetails.visible, true);
    assert.equal(aeroKit?.visible, true);

    // All 11 liveries define authentic paint finishes, racing numbers, and sponsor wordmarks
    for (const liv of SHOWCASE_LIVERIES) {
      assert.ok(['gloss', 'metallic', 'matte', 'satin'].includes(liv.finish), `${liv.id} invalid finish`);
      assert.ok(liv.carNumber > 0 && liv.carNumber <= 99, `${liv.id} invalid carNumber`);
      assert.ok(liv.sponsorWordmark.length >= 3, `${liv.id} missing sponsorWordmark`);
    }
  } finally {
    rigs.forEach((r) => r.dispose());
    disposeSharedCarResources();
  }
});
