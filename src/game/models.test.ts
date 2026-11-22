import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as THREE from 'three';
import { buildCircuitLandmarks } from './landmarks';
import {
  WORLD_MODEL_MANIFEST,
  composeModelMatrix,
  fitModelScale,
  preloadWorldModels,
  type WorldModelKey,
  type WorldModelLibrary,
  type WorldModelTemplate,
} from './modelRegistry';
import type { ProceduralTextureSet } from './textures';
import { normalizeTrackData, type TrackData } from './track';
import { TRACK_CATALOG } from './tracksCatalog';
import { buildPreMadeGlbWorldProps } from './worldSceneryBuilder';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');

test('all 55 curated pre-made CC0 world GLBs exist, are valid self-contained glTF 2.0 binaries, and stay size-bounded', () => {
  const keys = Object.keys(WORLD_MODEL_MANIFEST) as WorldModelKey[];
  assert.ok(keys.length >= 45, `Expected at least 45 world GLBs, found ${keys.length}`);

  let totalBytes = 0;

  for (const key of keys) {
    const relUrl = WORLD_MODEL_MANIFEST[key];
    assert.ok(relUrl.startsWith('/models/world/'), `${key}: unexpected URL ${relUrl}`);
    const absPath = path.join(PUBLIC_DIR, relUrl.replace(/^\//, ''));
    assert.ok(fs.existsSync(absPath), `Missing pre-made GLB on disk: ${absPath}`);

    const buf = fs.readFileSync(absPath);
    totalBytes += buf.length;
    assert.ok(buf.length > 1000, `${key}: suspiciously tiny GLB (${buf.length} bytes)`);
    assert.ok(
      buf.length < 4.5 * 1024 * 1024,
      `${key}: GLB exceeds 4.5 MB budget (${(buf.length / (1024 * 1024)).toFixed(2)} MB)`
    );

    // Verify glTF 2.0 binary header
    const magic = buf.subarray(0, 4).toString('ascii');
    const version = buf.readUInt32LE(4);
    const headerLen = buf.readUInt32LE(8);
    assert.equal(magic, 'glTF', `${key}: invalid magic ${magic}`);
    assert.equal(version, 2, `${key}: expected glTF version 2, got ${version}`);
    assert.equal(headerLen, buf.length, `${key}: header byteLength mismatch`);

    const c0Len = buf.readUInt32LE(12);
    const c0Type = buf.subarray(16, 20).toString('ascii');
    assert.equal(c0Type, 'JSON', `${key}: chunk 0 is not JSON`);

    const gltf = JSON.parse(buf.subarray(20, 20 + c0Len).toString('utf8')) as {
      meshes?: unknown[];
      images?: Array<{ uri?: string; bufferView?: number }>;
      buffers?: Array<{ uri?: string }>;
    };

    assert.ok(Array.isArray(gltf.meshes) && gltf.meshes.length > 0, `${key}: GLB has no meshes`);

    // Must be 100% self-contained (zero external image or buffer URIs)
    for (const img of gltf.images ?? []) {
      assert.ok(
        !img.uri || img.uri.startsWith('data:'),
        `${key}: GLB still references external image URI "${img.uri}"`
      );
    }
    for (const b of gltf.buffers ?? []) {
      assert.ok(!b.uri, `${key}: GLB still references external buffer URI "${b.uri}"`);
    }
  }

  // Manifest JSON should exist and record all installed CC0 models
  const manifestPath = path.join(PUBLIC_DIR, 'models', 'world', 'manifest.json');
  assert.ok(fs.existsSync(manifestPath), 'public/models/world/manifest.json missing');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
    license: string;
    count: number;
    totalBytes: number;
  };
  assert.equal(manifest.license, 'CC0-1.0');
  assert.equal(manifest.count, keys.length);
  assert.equal(manifest.totalBytes, totalBytes);
});

test('fitModelScale and composeModelMatrix normalize arbitrary native units to real-world meters', () => {
  const mockTemplate: WorldModelTemplate = {
    key: 'grandstand_covered',
    category: 'structure',
    parts: [],
    size: new THREE.Vector3(2.0, 4.0, 1.5),
    radius: 2.0,
  };

  const sUniform = fitModelScale(mockTemplate, { uniformHeight: 12.0 });
  assert.equal(sUniform.x, 3.0);
  assert.equal(sUniform.y, 3.0);
  assert.equal(sUniform.z, 3.0);

  const sExact = fitModelScale(mockTemplate, { width: 18.0, height: 10.0, depth: 9.0 });
  assert.equal(sExact.x, 9.0);
  assert.equal(sExact.y, 2.5);
  assert.equal(sExact.z, 6.0);

  const mat = composeModelMatrix(10, 2, -5, Math.PI * 0.5, sExact);
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  mat.decompose(pos, quat, scl);
  assert.ok(Math.abs(pos.x - 10) < 1e-5);
  assert.ok(Math.abs(pos.y - 2) < 1e-5);
  assert.ok(Math.abs(pos.z - -5) < 1e-5);
  assert.ok(Math.abs(scl.x - 9.0) < 1e-5);
  assert.ok(Math.abs(scl.y - 2.5) < 1e-5);
  assert.ok(Math.abs(scl.z - 6.0) < 1e-5);
});

test('preloadWorldModels resolves cleanly in headless Node test environment', async () => {
  const lib = await preloadWorldModels(false);
  assert.equal(lib.totalCount, Object.keys(WORLD_MODEL_MANIFEST).length);
  assert.equal(typeof lib.get, 'function');
  assert.equal(typeof lib.has, 'function');
});

test('buildPreMadeGlbWorldProps and buildCircuitLandmarks construct full instanced GLB worlds across permanent, street, harbor, and night circuits', () => {
  const unitGeo = new THREE.BoxGeometry(1, 1, 1);
  const unitMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
  const keys = Object.keys(WORLD_MODEL_MANIFEST) as WorldModelKey[];
  const map = new Map<WorldModelKey, WorldModelTemplate>();
  for (const key of keys) {
    map.set(key, {
      key,
      category: 'structure',
      parts: [
        {
          geometry: unitGeo,
          material: unitMat,
          localMatrix: new THREE.Matrix4(),
          isLightEmissive: key.includes('lamp') || key.includes('light'),
          isWindowEmissive: key.includes('skyscraper') || key.includes('building'),
          isFoliage:
            key.includes('tree') ||
            key.includes('palm') ||
            key.includes('pine') ||
            key.includes('bush') ||
            key.includes('shrub'),
        },
      ],
      size: new THREE.Vector3(1.5, 2.0, 1.5),
      radius: 1.5,
    });
  }
  const mockLibrary: WorldModelLibrary = {
    get: (k) => map.get(k) ?? null,
    has: (k) => map.has(k),
    keys: () => keys,
    loadedCount: keys.length,
    totalCount: keys.length,
  };

  const tex = new THREE.Texture();
  const mockTextures = {
    concreteAlbedo: tex,
    concreteNormal: tex,
    buildingDayAlbedo: tex,
    buildingNightAlbedo: tex,
    sponsorAlbedo: tex,
    lightHalo: tex,
  } as unknown as ProceduralTextureSet;

  try {
    for (const slug of ['silverstone', 'monaco', 'singapore']) {
      const catalog = TRACK_CATALOG.find((c) => c.slug === slug);
      assert.ok(catalog, `Missing catalog entry for ${slug}`);
      const filePath = path.join(PUBLIC_DIR, 'assets', 'tracks', `${slug}.json`);
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<TrackData>;
      const track = normalizeTrackData(raw, slug);

      const group = new THREE.Group();
      const disposables: Array<{ dispose: () => void }> = [];
      const floodlightPositions: Array<{ x: number; y: number; z: number }> = [];
      const isStreet = catalog.kit === 'street' || catalog.hasStreetWalls;
      const isNight = catalog.kit === 'night';

      const glbRes = buildPreMadeGlbWorldProps({
        group,
        track,
        catalog,
        textures: mockTextures,
        models: mockLibrary,
        samples: track.samples,
        groundY: -0.38,
        startU: track.startLineU ?? 0,
        kerbOuter: track.kerbOuter,
        vergeOuter: track.barrierOffset + 6,
        isStreet,
        isNight,
        isDesert: false,
        isLowDetail: false,
        isSoftwareGl: true,
        quality: 'high',
        castSceneryShadows: false,
        enableVolumetricFloods: false,
        disposables,
        floodlightPositions,
      });

      const animateLandmarks = buildCircuitLandmarks(
        group,
        track,
        catalog,
        mockTextures,
        -0.38,
        disposables,
        false,
        mockLibrary
      );

      assert.ok(
        group.getObjectByName('GLB_StartFinishGantry'),
        `${slug}: missing GLB_StartFinishGantry`
      );
      assert.equal(glbRes.lightPodMats.length, 5, `${slug}: expected 5 FIA start light pods`);
      assert.ok(
        group.getObjectByName('Landmark_FIATimingTower'),
        `${slug}: missing Landmark_FIATimingTower`
      );
      assert.ok(
        group.getObjectByName('Landmark_FIAMedicalHelipad'),
        `${slug}: missing Landmark_FIAMedicalHelipad`
      );
      assert.ok(
        group.getObjectByName('Landmark_BroadcastCompound'),
        `${slug}: missing Landmark_BroadcastCompound`
      );
      assert.ok(
        group.getObjectByName(`HeroLandmark_${slug}`),
        `${slug}: missing HeroLandmark_${slug}`
      );
      assert.ok(floodlightPositions.length >= 20, `${slug}: expected >= 20 floodlight anchors`);

      let instancedCount = 0;
      group.traverse((o) => {
        if ((o as THREE.InstancedMesh).isInstancedMesh) instancedCount++;
      });
      assert.ok(
        instancedCount >= 18,
        `${slug}: expected >= 18 instanced GLB batches, got ${instancedCount}`
      );

      glbRes.setFloodlights(3.5);
      glbRes.updateFloods(1.2);
      animateLandmarks(1.2);
      disposables.forEach((d) => d.dispose());
    }
  } finally {
    tex.dispose();
    unitGeo.dispose();
    unitMat.dispose();
  }
});
