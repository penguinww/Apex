import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FH5_OPTIMAL_VISUAL_SETTINGS,
  GRAPHICS_PRESETS,
  GRAPHICS_QUALITY_LIST,
  computeAdaptiveDprScale,
  getNextGraphicsQuality,
  resolveInitialGraphicsQuality,
} from './graphics';

test('FH5 optimal visual calibration matches recommended brightness, saturation, sharpness, AF, SSAO & lens settings', () => {
  assert.equal(FH5_OPTIMAL_VISUAL_SETTINGS.sdrBrightness, 50);
  assert.equal(FH5_OPTIMAL_VISUAL_SETTINGS.hdrBrightnessNits, 150);
  assert.equal(FH5_OPTIMAL_VISUAL_SETTINGS.hdrSaturation, 118);
  assert.equal(FH5_OPTIMAL_VISUAL_SETTINGS.sharpness, 0.35);
  assert.equal(FH5_OPTIMAL_VISUAL_SETTINGS.anisotropy, 16);
  assert.equal(FH5_OPTIMAL_VISUAL_SETTINGS.motionBlur, 'off');
  assert.equal(FH5_OPTIMAL_VISUAL_SETTINGS.ssaoQuality, 'high');
  assert.equal(FH5_OPTIMAL_VISUAL_SETTINGS.lensEffects, 'medium');
  assert.equal(FH5_OPTIMAL_VISUAL_SETTINGS.nightShadows, true);
  assert.equal(FH5_OPTIMAL_VISUAL_SETTINGS.highContrastUi, true);
});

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

  // Mobile optimization budgets & FH5/Monoposto post-FX flags
  assert.ok(high.mobileMaxDpr < high.maxDpr);
  assert.ok(ultra.mobileMaxDpr < ultra.maxDpr);
  assert.ok(high.mobileShadowMapSize < high.shadowMapSize);
  assert.ok(ultra.mobileShadowMapSize < ultra.shadowMapSize);
  assert.equal(high.bloomResolutionScale, 0.5);
  assert.equal(ultra.bloomResolutionScale, 0.5);
  assert.equal(high.radialMotionBlur, true);
  assert.equal(high.sunLensGlare, true);
});

test('getNextGraphicsQuality cycles medium -> high -> ultra -> medium', () => {
  assert.equal(getNextGraphicsQuality('medium'), 'high');
  assert.equal(getNextGraphicsQuality('high'), 'ultra');
  assert.equal(getNextGraphicsQuality('ultra'), 'medium');
});

test('resolveInitialGraphicsQuality defaults to ultra on desktop, high on mobile, and medium on software GL', () => {
  assert.equal(resolveInitialGraphicsQuality(true), 'medium');
  assert.equal(resolveInitialGraphicsQuality(false), 'ultra');
  assert.equal(resolveInitialGraphicsQuality(false, true), 'high');
});

test('computeAdaptiveDprScale lowers scale on low FPS, holds steady in deadband, and recovers on high FPS', () => {
  // Low FPS drops scale smoothly
  const lowered = computeAdaptiveDprScale(1.0, 38, 56);
  assert.ok(lowered < 1.0 && lowered >= 0.76, `Expected lowered DRS scale, got ${lowered}`);

  // Deadband holds scale steady (no thrashing)
  assert.equal(computeAdaptiveDprScale(lowered, 50, 56), lowered);

  // High FPS recovers back toward 1.0
  const recovered = computeAdaptiveDprScale(lowered, 58, 56);
  assert.ok(recovered > lowered && recovered <= 1.0, `Expected recovered DRS scale, got ${recovered}`);

  // Floor & ceiling clamps respected
  assert.equal(computeAdaptiveDprScale(0.76, 20, 56), 0.76);
  assert.equal(computeAdaptiveDprScale(1.0, 60, 56), 1.0);
});
