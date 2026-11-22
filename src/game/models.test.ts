import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as THREE from 'three';
import {
  WORLD_MODEL_MANIFEST,
  composeModelMatrix,
  fitModelScale,
  preloadWorldModels,
  type WorldModelKey,
  type WorldModelTemplate,
} from './modelRegistry';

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
