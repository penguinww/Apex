import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  GRID_SLOTS,
  SHOWCASE_SPOTS,
  TRACK,
  TRACK_LEN,
  cornerNameAt,
  getSurfaceAt,
  normalizeTrackData,
  sampleAt,
  wrapU,
  type TrackData,
} from './track';
import { TRACK_CATALOG } from './tracksCatalog';
import { SHOWCASE_LIVERIES } from './liveries';
import { CAR_SERIES_LIST, CAR_SERIES_SPECS } from './carFactory';
import { buildCircuitLandmarks } from './landmarks';
import type { ProceduralTextureSet } from './textures';

test('Silverstone default track uses real 5.891 km layout with 440 samples', () => {
  assert.equal(TRACK.samples.length, 440);
  assert.ok(Math.abs(TRACK_LEN - 5891) < 2, `Expected 5891m, got ${TRACK_LEN}`);
  const s0 = sampleAt(0);
  const tMag = Math.hypot(s0.tx, s0.tz);
  assert.ok(Math.abs(tMag - 1) < 1e-4, 'Tangent must be unit length');
  const dot = s0.tx * s0.rx + s0.tz * s0.rz;
  assert.ok(Math.abs(dot) < 1e-4, 'Right vector must be orthogonal to tangent');
});

test('All 25 tracks (24 real 2026 F1 + Sepang bonus, NO Imola) have valid JSONs & real lengths', () => {
  assert.equal(TRACK_CATALOG.length, 25);
  assert.equal(
    TRACK_CATALOG.some((t) => /imola/i.test(t.slug) || /imola/i.test(t.circuitName)),
    false,
    'Imola must NOT be included'
  );

  for (const entry of TRACK_CATALOG) {
    const filePath = path.join(process.cwd(), 'public', 'assets', 'tracks', `${entry.slug}.json`);
    assert.ok(fs.existsSync(filePath), `Missing track JSON: ${filePath}`);
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<TrackData>;
    const track = normalizeTrackData(raw, entry.slug);

    assert.ok(
      track.samples.length >= 400 && track.samples.length <= 500,
      `${entry.slug} sampleCount ${track.samples.length} outside [400, 500]`
    );
    const expectedM = entry.lengthKm * 1000;
    assert.ok(
      Math.abs(track.trackLength - expectedM) < 2,
      `${entry.slug} length ${track.trackLength}m != ${expectedM}m`
    );
    assert.ok(track.corners.length >= 5, `${entry.slug} needs corner names`);
    assert.ok(track.pitLane.length >= 20, `${entry.slug} needs pitLane points`);
    assert.ok((track.drsZones?.length ?? 0) >= 1, `${entry.slug} needs DRS zones`);

    // Verify no accidental self-intersection in 3D (excluding Suzuka bridge)
    const n = track.samples.length;
    for (let i = 0; i < n; i += 2) {
      const a = track.samples[i];
      for (let j = i + 20; j < n - 20; j += 2) {
        const b = track.samples[j];
        const d3d = Math.hypot(a.x - b.x, (a.y - b.y) * 4, a.z - b.z);
        assert.ok(d3d > 24, `${entry.slug} pinched at i=${i}, j=${j} (d=${d3d.toFixed(1)}m)`);
      }
    }
  }
});

test('wrapU, cornerNameAt, and getSurfaceAt work accurately', () => {
  assert.ok(Math.abs(wrapU(-0.25) - 0.75) < 1e-6);
  assert.ok(Math.abs(wrapU(1.5) - 0.5) < 1e-6);
  assert.equal(cornerNameAt(0.992), 'HAMILTON STRAIGHT');
  assert.equal(cornerNameAt(0.052), 'ABBEY');
  assert.equal(cornerNameAt(0.505), 'COPSE');

  const s = sampleAt(0);
  assert.equal(getSurfaceAt(s.x, s.z, 0).surface, 'asphalt');
  assert.equal(getSurfaceAt(s.x + s.rx * 9.0, s.z + s.rz * 9.0, 0).surface, 'kerb');
  assert.equal(getSurfaceAt(s.x + s.rx * 11.5, s.z + s.rz * 11.5, 0).surface, 'gravel');
  assert.equal(getSurfaceAt(s.x + s.rx * 22.0, s.z + s.rz * 22.0, 0).surface, 'grass');
});

test('All 11 real 2026 team liveries and 4 series car shapes (F4->F1) are configured', () => {
  assert.equal(GRID_SLOTS.length, 6);
  assert.ok(SHOWCASE_SPOTS.length >= 5);
  assert.equal(SHOWCASE_LIVERIES.length, 11);
  assert.deepEqual(
    CAR_SERIES_LIST.map((s) => s.id),
    ['f4', 'f3', 'f2', 'f1']
  );
  assert.equal(CAR_SERIES_SPECS.f4.hasHalo, false);
  assert.equal(CAR_SERIES_SPECS.f1.hasHalo, true);
  assert.ok(CAR_SERIES_SPECS.f4.bodyScale[0] < CAR_SERIES_SPECS.f1.bodyScale[0]);
});

test('All 25 circuits build dedicated real-life hero landmarks and universal FIA structures cleanly', () => {
  const tex = new THREE.Texture();
  const mockTextures = {
    concreteAlbedo: tex,
    concreteNormal: tex,
    buildingDayAlbedo: tex,
    buildingNightAlbedo: tex,
  } as unknown as ProceduralTextureSet;

  for (const entry of TRACK_CATALOG) {
    const filePath = path.join(process.cwd(), 'public', 'assets', 'tracks', `${entry.slug}.json`);
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<TrackData>;
    const track = normalizeTrackData(raw, entry.slug);

    const parent = new THREE.Group();
    const disposables: Array<{ dispose: () => void }> = [];
    const animate = buildCircuitLandmarks(parent, track, entry, mockTextures, -0.38, disposables, true);

    assert.ok(parent.getObjectByName(`HeroLandmark_${entry.slug}`), `${entry.slug} missing HeroLandmark`);
    assert.ok(parent.getObjectByName('Landmark_FIATimingTower'), `${entry.slug} missing FIA Timing Tower`);
    assert.ok(parent.getObjectByName('Landmark_FIAMedicalHelipad'), `${entry.slug} missing FIA Medical Helipad`);
    assert.ok(parent.getObjectByName('Landmark_BroadcastCompound'), `${entry.slug} missing Broadcast Compound`);
    assert.ok(
      (parent.getObjectByName(`HeroLandmark_${entry.slug}`)?.children.length ?? 0) >= 1,
      `${entry.slug} HeroLandmark must contain real-life structures`
    );

    animate(1.5);
    disposables.forEach((d) => d.dispose());
  }
  tex.dispose();
});

test('Remastered 25 circuits expose banking/camber, authentic widths, sectors, kerb masks, runoff styles, and 2x subdivision', async () => {
  const { bankAngleAtU, subdivideTrackSamples } = await import('./track');

  let monacoHalfW = 0;
  let bahrainHalfW = 0;
  let zandvoortMaxBankDeg = 0;
  let spaElevSpan = 0;

  for (const entry of TRACK_CATALOG) {
    const filePath = path.join(process.cwd(), 'public', 'assets', 'tracks', `${entry.slug}.json`);
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<TrackData>;
    const track = normalizeTrackData(raw, entry.slug);

    assert.ok(track.halfWidth >= 6.4 && track.halfWidth <= 8.6, `${entry.slug} halfWidth out of FIA range`);
    assert.ok(track.kerbOuter > track.halfWidth && track.barrierOffset > track.kerbOuter, `${entry.slug} boundary ordering invalid`);
    assert.ok((track.kerbColors?.length ?? 0) >= 2, `${entry.slug} needs regional kerbColors`);
    assert.ok(Boolean(track.runoffStyle), `${entry.slug} needs runoffStyle`);
    assert.ok(
      track.sectors && track.sectors[0] > 0.2 && track.sectors[1] > track.sectors[0] + 0.15 && track.sectors[1] < 0.85,
      `${entry.slug} sectors invalid`
    );

    // Closed loop continuity check (last sample -> first sample step near avg ds)
    const first = track.samples[0];
    const last = track.samples[track.samples.length - 1];
    const avgDs = track.trackLength / track.samples.length;
    const closeDist = Math.hypot(first.x - last.x, first.z - last.z);
    assert.ok(
      Math.abs(closeDist - avgDs) < avgDs * 0.35,
      `${entry.slug} loop seam mismatch (${closeDist.toFixed(2)}m vs ${avgDs.toFixed(2)}m)`
    );

    let maxBankRad = 0;
    let minY = Infinity;
    let maxY = -Infinity;
    let kerbCount = 0;
    for (const s of track.samples) {
      const b = Math.abs(s.bank ?? 0);
      if (b > maxBankRad) maxBankRad = b;
      if (s.y < minY) minY = s.y;
      if (s.y > maxY) maxY = s.y;
      if ((s.kerbL ?? 0) > 0 || (s.kerbR ?? 0) > 0) kerbCount++;
    }
    assert.ok(maxBankRad <= 0.35, `${entry.slug} banking exceeded 20 deg safety cap`);
    assert.ok(kerbCount > 40, `${entry.slug} expected painted apex/exit kerbs across corners`);

    if (entry.slug === 'monaco') monacoHalfW = track.halfWidth;
    if (entry.slug === 'bahrain') bahrainHalfW = track.halfWidth;
    if (entry.slug === 'zandvoort') {
      zandvoortMaxBankDeg = (maxBankRad * 180) / Math.PI;
      assert.ok(Math.abs(bankAngleAtU(0.925, track)) > 0.18, 'Zandvoort Luyendykbocht must be strongly banked');
    }
    if (entry.slug === 'spa') spaElevSpan = maxY - minY;
  }

  assert.ok(monacoHalfW < bahrainHalfW - 1.5, `Monaco (${monacoHalfW}m) must be noticeably narrower than Bahrain (${bahrainHalfW}m)`);
  assert.ok(zandvoortMaxBankDeg >= 13, `Expected Zandvoort banking >= 13 deg, got ${zandvoortMaxBankDeg.toFixed(1)}`);
  assert.ok(spaElevSpan >= 28, `Expected Spa elevation span >= 28m, got ${spaElevSpan.toFixed(1)}m`);

  const sub = subdivideTrackSamples(TRACK, 2);
  assert.equal(sub.length, TRACK.samples.length * 2, '2x subdivision must double mesh sample count');
  assert.equal(sub[0].x, TRACK.samples[0].x, 'Subdivision must preserve original anchor points');
});

