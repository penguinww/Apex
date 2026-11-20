import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GRAPHICS_PRESETS,
  GRAPHICS_QUALITY_LIST,
  getNextGraphicsQuality,
  resolveInitialGraphicsQuality,
} from './graphics';

test('Graphics presets scale monotonically from medium -> high -> ultra', () => {
  const med = GRAPHICS_PRESETS.medium;
  const high = GRAPHICS_PRESETS.high;
  const ultra = GRAPHICS_PRESETS.ultra;

  assert.equal(GRAPHICS_QUALITY_LIST.length, 3);
  assert.equal(med.postProcessing, false);
  assert.equal(high.postProcessing, true);
  assert.equal(ultra.postProcessing, true);

  assert.ok(med.shadowMapSize < high.shadowMapSize);
  assert.ok(high.shadowMapSize < ultra.shadowMapSize);
  assert.equal(ultra.shadowMapSize, 4096);

  assert.ok(high.msaaSamples <= ultra.msaaSamples);
  assert.ok(med.dynamicFloodlightCount < high.dynamicFloodlightCount);
  assert.ok(high.dynamicFloodlightCount < ultra.dynamicFloodlightCount);
  assert.ok(med.particleScale < high.particleScale);
  assert.ok(high.particleScale < ultra.particleScale);
  assert.equal(ultra.skidMarks, true);
  assert.equal(ultra.volumetricFloodCones, true);
  assert.equal(ultra.wingtipVortices, true);
  assert.equal(ultra.rivalShadows, true);
});

test('getNextGraphicsQuality cycles medium -> high -> ultra -> medium', () => {
  assert.equal(getNextGraphicsQuality('medium'), 'high');
  assert.equal(getNextGraphicsQuality('high'), 'ultra');
  assert.equal(getNextGraphicsQuality('ultra'), 'medium');
});

test('resolveInitialGraphicsQuality defaults to ultra on hardware WebGL and medium on software GL', () => {
  assert.equal(resolveInitialGraphicsQuality(true), 'medium');
  assert.equal(resolveInitialGraphicsQuality(false), 'ultra');
});
