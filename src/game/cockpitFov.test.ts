import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { AUDIO_CAMERA_PROFILES, F1AudioEngine } from './audio';
import {
  buildFallbackCarRig,
  buildRealCarRig,
  updateCarRigAnimation,
} from './carFactory';
import { DEFAULT_LIVERY } from './liveries';
import {
  CAMERA_MODE_LABELS,
  CAMERA_MODE_ORDER,
  DEFAULT_BASE_FOV,
  MAX_BASE_FOV,
  MIN_BASE_FOV,
  clampBaseFov,
  isFirstPersonCamera,
  nextCameraMode,
  resolveOptimalDpr,
} from './raceEngine';
import type { ProceduralTextureSet } from './textures';

test('5-camera FOV suite cycles cleanly from cockpit default and enforces 55..105 deg FOV clamping', () => {
  assert.deepEqual(CAMERA_MODE_ORDER, ['cockpit', 'helmet', 'tcam', 'nose', 'chase']);
  assert.equal(CAMERA_MODE_LABELS.cockpit, 'COCKPIT');
  assert.equal(CAMERA_MODE_LABELS.helmet, 'HELMET');
  assert.equal(CAMERA_MODE_LABELS.tcam, 'T-CAM');
  assert.equal(CAMERA_MODE_LABELS.nose, 'NOSE');
  assert.equal(CAMERA_MODE_LABELS.chase, 'CHASE');

  let mode = CAMERA_MODE_ORDER[0];
  const visited = [mode];
  for (let i = 0; i < CAMERA_MODE_ORDER.length; i++) {
    mode = nextCameraMode(mode);
    visited.push(mode);
  }
  assert.equal(visited[0], 'cockpit');
  assert.equal(visited[visited.length - 1], 'cockpit');
  assert.deepEqual(visited.slice(0, 5), [...CAMERA_MODE_ORDER]);

  assert.equal(isFirstPersonCamera('cockpit'), true);
  assert.equal(isFirstPersonCamera('helmet'), true);
  assert.equal(isFirstPersonCamera('tcam'), false);
  assert.equal(isFirstPersonCamera('nose'), false);
  assert.equal(isFirstPersonCamera('chase'), false);

  assert.equal(DEFAULT_BASE_FOV, 74);
  assert.equal(clampBaseFov(30), MIN_BASE_FOV);
  assert.equal(clampBaseFov(140), MAX_BASE_FOV);
  assert.equal(clampBaseFov(82.4), 82);
  assert.equal(clampBaseFov(Number.NaN), DEFAULT_BASE_FOV);
});

test('5-camera acoustic profiles differentiate cockpit, helmet, tcam, nose, and chase mixes cleanly', () => {
  const audio = new F1AudioEngine();
  assert.equal(audio.getCameraMode(), 'cockpit');

  for (const mode of CAMERA_MODE_ORDER) {
    audio.setCameraMode(mode);
    assert.equal(audio.getCameraMode(), mode);
    const prof = AUDIO_CAMERA_PROFILES[mode];
    assert.ok(prof.engineMult > 0 && prof.turboMult > 0 && prof.windMult > 0);
  }

  // Helmet damps top-end frequencies warmer than broadcast T-Cam; Nose has strongest wind rush; Chase has strongest reverb
  assert.ok(AUDIO_CAMERA_PROFILES.helmet.lowpassBaseHz < AUDIO_CAMERA_PROFILES.tcam.lowpassBaseHz);
  assert.ok(AUDIO_CAMERA_PROFILES.nose.windMult > AUDIO_CAMERA_PROFILES.cockpit.windMult);
  assert.ok(AUDIO_CAMERA_PROFILES.chase.reverbMult > AUDIO_CAMERA_PROFILES.helmet.reverbMult);
  audio.dispose();
});

test('Live player cockpit rig attaches realistic survival cell, 15-LED PCU-8D wheel, sculpted gloves, Pitot probes, and hides player helmet in cockpit POV', () => {
  const tex = new THREE.Texture();
  const mockTextures = {
    contactShadow: tex,
    carbonNormal: tex,
    carbonBump: tex,
    carbonAlbedo: tex,
    tireAlbedo: tex,
    tireBump: tex,
  } as unknown as ProceduralTextureSet;

  const rig = buildFallbackCarRig(DEFAULT_LIVERY, mockTextures, false, true, 'f1', 'soft', true);
  try {
    assert.ok(rig.steeringWheel, 'Player cockpit rig must mount butterfly steering wheel');
    assert.equal(rig.steeringWheel.name, 'RealisticF1SteeringWheel');
    assert.equal(rig.rpmLedMats.length, 15, 'Live cockpit wheel must have 15 sequential shift LEDs');

    // Verify full hyper-realistic cockpit interior hierarchy
    assert.ok(
      rig.bodyGroup.getObjectByName('RealisticF1CockpitInterior'),
      'Player cockpit rig must mount RealisticF1CockpitInterior'
    );
    assert.ok(
      rig.bodyGroup.getObjectByName('CockpitSurvivalCell'),
      'Player cockpit rig must mount carbon CockpitSurvivalCell tub & FIA headrest'
    );
    assert.ok(
      rig.bodyGroup.getObjectByName('NoseconePitotArray'),
      'Player cockpit rig must mount twin stainless-steel NoseconePitotArray sensors'
    );
    const gloves = rig.steeringWheel.getObjectByName('DriverGloves');
    assert.ok(gloves, 'Live cockpit wheel must mount 3D DriverGloves that steer with the wheel');
    assert.ok(gloves.getObjectByName('DriverGloveLeft'), 'DriverGloves must include sculpted DriverGloveLeft');
    assert.ok(gloves.getObjectByName('DriverGloveRight'), 'DriverGloves must include sculpted DriverGloveRight');

    // Helmet visible externally, hidden in first-person cockpit POV so it never clips camera
    assert.equal(rig.driverHead?.visible, true);
    rig.setCockpitView(true, true);
    assert.equal(rig.driverHead?.visible, false);
    rig.setCockpitView(false, false);
    assert.equal(rig.driverHead?.visible, true);

    // High RPM activates sequential shift LEDs and OLED/FIA-LED/paddle/mirror updates run safely
    updateCarRigAnimation(rig, 82, 0.18, 4, 12, true, false, false, 0.016, 1.5, 0.4, 0, 0, undefined, true, false, 0, 0, 0, 0.96);
    assert.ok(rig.rpmLedMats[0].emissiveIntensity > 0);
    assert.ok(rig.rpmLedMats[14].emissiveIntensity > 0);

    // Gear shift transition (7 -> 8) triggers magnetic shift paddle pull and full PCU-8D OLED + FIA side LED update
    rig.updateSteeringWheelOled(
      {
        speedKmh: 294,
        gear: 7,
        rpmNorm: 0.94,
        ersBattery: 0.82,
        ersActive: true,
        drsActive: false,
        inDrsZone: true,
        tireCompound: 'soft',
        tireHealth: 0.9,
        tireTempC: 98,
        lapTimeSec: 73.1,
        bestLapSec: 72.8,
        currentLap: 2,
        totalLaps: 5,
        brakeGlow: 0.1,
        surface: 'track',
        damage: 0.04,
      },
      0.033,
      10.0
    );
    rig.updateSteeringWheelOled(
      {
        speedKmh: 318,
        gear: 8,
        rpmNorm: 0.91,
        ersBattery: 0.78,
        ersActive: true,
        drsActive: true,
        inDrsZone: true,
        tireCompound: 'soft',
        tireHealth: 0.88,
        tireTempC: 101,
        lapTimeSec: 74.2,
        bestLapSec: 72.8,
        currentLap: 2,
        totalLaps: 5,
        brakeGlow: 0.65,
        surface: 'kerb',
        damage: 0.04,
      },
      0.033,
      10.033
    );
    rig.setMirrorTexture(tex);
    rig.setMirrorTexture(null);

    // Performance guardrail: merged realistic cockpit must stay <= 56 draw calls (down from ~115+)
    const cockpitRoot = rig.bodyGroup.getObjectByName('RealisticF1CockpitInterior')!;
    let cockpitMeshes = 0;
    cockpitRoot.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) cockpitMeshes++;
    });
    assert.ok(
      cockpitMeshes <= 56,
      `Expected merged realistic cockpit <= 56 draw calls, got ${cockpitMeshes}`
    );
  } finally {
    rig.dispose();
    tex.dispose();
  }
});

test('Performance optimizations: resolveOptimalDpr never supersamples above native DPR, and AI rivals swap to 3-draw-call CarLod2Proxy at distance', () => {
  // 1080p 1x monitor on Ultra must stay at 1.0x (never forced to 2.0x 4K supersampling!)
  assert.equal(resolveOptimalDpr(1.0, 'ultra', false, false, 1.0, 1920, 1080), 1.0);
  // 5K Retina screen caps total pixels cleanly instead of shading 15M+ pixels
  const retinaDpr = resolveOptimalDpr(2.0, 'ultra', false, false, 1.0, 2560, 1440);
  assert.ok(retinaDpr < 1.5 && retinaDpr >= 1.0, `Expected pixel-budgeted Retina DPR, got ${retinaDpr}`);
  // Adaptive DRS scales smoothly below 1.0 when GPU load rises
  const scaled = resolveOptimalDpr(1.0, 'ultra', false, false, 0.85, 1920, 1080);
  assert.equal(scaled, 0.85);
  // Software GL stays at 1.0
  assert.equal(resolveOptimalDpr(2.0, 'medium', false, true, 1.0, 1280, 720), 1.0);

  // Verify buildRealCarRig attaches CarLod2Proxy for AI rivals, skips shadow casting on non-silhouette wheel markings, and swaps cleanly on LOD 2
  const tex = new THREE.Texture();
  const mockTextures = {
    contactShadow: tex,
    carbonNormal: tex,
    carbonBump: tex,
    carbonAlbedo: tex,
    tireAlbedo: tex,
    tireBump: tex,
  } as unknown as ProceduralTextureSet;

  const mockModel = new THREE.Group();
  const bodyGeo = new THREE.BoxGeometry(1, 0.5, 4);
  const bodyMat = new THREE.MeshStandardMaterial({ name: 'body', color: 0xff0000 });
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.name = 'Bodywork_body';
  const markingMesh = new THREE.Mesh(bodyGeo, bodyMat);
  markingMesh.name = 'FrontLeftWheel_marking';
  mockModel.add(bodyMesh, markingMesh);

  const aiRig = buildRealCarRig(mockModel, DEFAULT_LIVERY, mockTextures, true, false, 'f1', 'soft', false, false, false);
  try {
    const lod2 = aiRig.bodyGroup.getObjectByName('CarLod2Proxy');
    assert.ok(lod2, 'AI rival real car rig must attach lightweight CarLod2Proxy');
    assert.equal(lod2.visible, false, 'CarLod2Proxy should be hidden at LOD 0');

    // Non-silhouette marking mesh must not cast shadows
    const clonedMarking = aiRig.bodyGroup.getObjectByName('FrontLeftWheel_marking') as THREE.Mesh;
    const clonedBody = aiRig.bodyGroup.getObjectByName('Bodywork_body') as THREE.Mesh;
    assert.equal(clonedBody.castShadow, true);
    assert.equal(clonedMarking.castShadow, false);

    // LOD 1 hides high-poly detail submeshes; LOD 2 swaps to 3-mesh CarLod2Proxy
    aiRig.setLodLevel(1);
    assert.equal(clonedMarking.visible, false);
    assert.equal(lod2.visible, false);

    aiRig.setLodLevel(2);
    assert.equal(lod2.visible, true);

    aiRig.setLodLevel(0);
    assert.equal(lod2.visible, false);
    assert.equal(clonedMarking.visible, true);
  } finally {
    aiRig.dispose();
    bodyGeo.dispose();
    bodyMat.dispose();
    tex.dispose();
  }
});
