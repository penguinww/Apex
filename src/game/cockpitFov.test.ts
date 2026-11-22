import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { AUDIO_CAMERA_PROFILES, F1AudioEngine } from './audio';
import {
  buildFallbackCarRig,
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

test('Live player cockpit rig attaches 15-LED sequential RPM strip, 3D gloved hands, and hides player helmet in cockpit POV', () => {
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
    assert.equal(rig.rpmLedMats.length, 15, 'Live cockpit wheel must have 15 sequential shift LEDs');
    assert.ok(
      rig.steeringWheel.getObjectByName('DriverGloves'),
      'Live cockpit wheel must mount 3D DriverGloves that steer with the wheel'
    );

    // Helmet visible externally, hidden in first-person cockpit POV so it never clips camera
    assert.equal(rig.driverHead?.visible, true);
    rig.setCockpitView(true, true);
    assert.equal(rig.driverHead?.visible, false);
    rig.setCockpitView(false, false);
    assert.equal(rig.driverHead?.visible, true);

    // High RPM activates sequential shift LEDs and OLED/mirror methods run safely
    updateCarRigAnimation(rig, 82, 0.18, 4, 12, true, false, false, 0.016, 1.5, 0.4, 0, 0, undefined, true, false, 0, 0, 0, 0.96);
    assert.ok(rig.rpmLedMats[0].emissiveIntensity > 0);
    assert.ok(rig.rpmLedMats[14].emissiveIntensity > 0);

    rig.updateSteeringWheelOled({
      speedKmh: 312,
      gear: 8,
      rpmNorm: 0.92,
      ersBattery: 0.78,
      ersActive: true,
      drsActive: true,
      inDrsZone: true,
      tireCompound: 'soft',
      tireHealth: 0.88,
      lapTimeSec: 74.2,
    });
    rig.setMirrorTexture(tex);
    rig.setMirrorTexture(null);
  } finally {
    rig.dispose();
    tex.dispose();
  }
});
