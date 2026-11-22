import test from 'node:test';
import assert from 'node:assert/strict';
import type * as THREE from 'three';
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

test('Verified f1_car.glb, Radiance .hdr IBL maps, PBR textures, and Box3 auto-normalization work accurately', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const THREE = await import('three');
  const { normalizeAndGroundCarTemplate } = await import('./carFactory');
  const { DEFAULT_GRAPHICS_TUNING } = await import('./graphics');

  // Verify live tuning defaults match calibrated ACESFilmic & automotive PBR values
  assert.equal(DEFAULT_GRAPHICS_TUNING.envMapIntensity, 1.0);
  assert.equal(DEFAULT_GRAPHICS_TUNING.exposure, 0.88);
  assert.equal(DEFAULT_GRAPHICS_TUNING.clearcoatRoughness, 0.2);
  assert.ok(GRAPHICS_PRESETS.high.mobileMaxDpr >= 2.0);
  assert.ok(GRAPHICS_PRESETS.ultra.mobileMaxDpr >= 2.5);
  assert.ok(GRAPHICS_PRESETS.ultra.maxDpr >= 3.0);

  // Verify local binary GLB model header (glTF 2.0)
  const glbPath = path.join(process.cwd(), 'public', 'models', 'f1_car.glb');
  assert.ok(fs.existsSync(glbPath), 'public/models/f1_car.glb must exist');
  const glbBuf = fs.readFileSync(glbPath);
  assert.equal(glbBuf.toString('ascii', 0, 4), 'glTF');
  assert.equal(glbBuf.readUInt32LE(4), 2);

  // Verify all 5 Radiance .hdr IBL environment maps
  for (const preset of ['afternoon', 'coastal', 'desert', 'golden', 'night']) {
    const hdrPath = path.join(process.cwd(), 'public', 'textures', `env_${preset}.hdr`);
    assert.ok(fs.existsSync(hdrPath), `${hdrPath} must exist`);
    const hdrHead = fs.readFileSync(hdrPath).toString('ascii', 0, 10);
    assert.equal(hdrHead, '#?RADIANCE');
  }

  // Verify Box3 auto-normalization & wheel grounding to y = 0
  const rawGroup = new THREE.Group();
  const oversizedMesh = new THREE.Mesh(new THREE.BoxGeometry(20, 10, 52));
  oversizedMesh.position.set(4, 9, 0);
  rawGroup.add(oversizedMesh);

  normalizeAndGroundCarTemplate(rawGroup);
  const normBox = new THREE.Box3().setFromObject(rawGroup);
  const normSize = new THREE.Vector3();
  normBox.getSize(normSize);
  assert.ok(Math.abs(normSize.z - 5.2) < 0.05, `Expected ~5.2m normalized length, got ${normSize.z}`);
  assert.ok(Math.abs(normBox.min.y) < 0.01, `Expected grounded min.y ~ 0, got ${normBox.min.y}`);
});

test('Custom GLSL shaders and onBeforeCompile PBR patches transform Three.js shader chunks cleanly', async () => {
  const THREE = await import('three');
  const {
    createExhaustFlameMaterial,
    createHarborWaterMaterial,
    createSkyDome,
    createVolumetricFloodConeMaterial,
    enhanceAsphaltMaterial,
    enhanceAutomotivePaintMaterial,
    enhanceCarbonWeaveMaterial,
    enhanceKerbMaterial,
    enhanceTerrainMaterial,
  } = await import('./shaders');

  assert.equal(GRAPHICS_PRESETS.ultra.msaaSamples, 8);

  const runOnBeforeCompile = (mat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial) => {
    const mockShader = {
      vertexShader: THREE.ShaderLib.physical.vertexShader,
      fragmentShader: THREE.ShaderLib.physical.fragmentShader,
      uniforms: {},
    };
    mat.onBeforeCompile(mockShader as never, {} as never);
    return mockShader;
  };

  // 1. Automotive metallic clearcoat flake shader
  const paintMat = new THREE.MeshPhysicalMaterial({ color: 0xdc0000, clearcoat: 0.92 });
  enhanceAutomotivePaintMaterial(paintMat);
  const paintShader = runOnBeforeCompile(paintMat);
  assert.ok(paintShader.vertexShader.includes('vPaintLocalPos'), 'Paint vertex shader must declare vPaintLocalPos');
  assert.ok(paintShader.fragmentShader.includes('apexFlakeHash'), 'Paint fragment shader must include metallic flake sparkle');

  // 2. Aerospace 2x2 twill carbon-fiber shader
  const carbonMat = new THREE.MeshPhysicalMaterial({ color: 0x121418 });
  enhanceCarbonWeaveMaterial(carbonMat);
  const carbonShader = runOnBeforeCompile(carbonMat);
  assert.ok(carbonShader.fragmentShader.includes('vCarbonLocalPos'), 'Carbon shader must include weave shimmer');

  // 3. Multi-layer dry matte asphalt with macro weathering & silica micro-glint
  const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x2a2d32 });
  enhanceAsphaltMaterial(asphaltMat);
  const asphaltShader = runOnBeforeCompile(asphaltMat);
  assert.ok(asphaltShader.fragmentShader.includes('vAsphaltWorldPos'), 'Asphalt shader must include world-space weathering & silica glint');
  assert.ok(asphaltShader.fragmentShader.includes('clamp(roughnessFactor'), 'Asphalt must clamp dry matte roughness');

  // 4. World-space anti-tiling terrain shader (grass, sand, urban)
  for (const biome of ['grass', 'sand', 'urban'] as const) {
    const tMat = new THREE.MeshStandardMaterial();
    enhanceTerrainMaterial(tMat, biome);
    const tShader = runOnBeforeCompile(tMat);
    assert.ok(tShader.fragmentShader.includes('vTerrainWorldPos'), `Terrain shader (${biome}) must inject world-space coordinates`);
  }

  // 5. Rubber-scuffed 3D FIA kerb shader
  const kerbMat = new THREE.MeshStandardMaterial();
  enhanceKerbMaterial(kerbMat);
  const kerbShader = runOnBeforeCompile(kerbMat);
  assert.ok(kerbShader.fragmentShader.includes('rubberScuff'), 'Kerb shader must include apex rubber scuffing');

  // 6. Supersonic exhaust flame GLSL shader
  const flameMat = createExhaustFlameMaterial();
  assert.ok(flameMat instanceof THREE.ShaderMaterial);
  assert.ok('uTime' in flameMat.uniforms && 'uIntensity' in flameMat.uniforms && 'uErsMode' in flameMat.uniforms);
  flameMat.dispose();

  // 7. Fresnel volumetric stadium floodlight shaft shader
  const floodCtrl = createVolumetricFloodConeMaterial(true);
  floodCtrl.setOpacity(0.1);
  floodCtrl.update(2.5);
  assert.equal(floodCtrl.material.uniforms.uOpacity.value, 0.1);
  assert.equal(floodCtrl.material.uniforms.uTime.value, 2.5);
  floodCtrl.material.dispose();

  // 8. Upgraded atmospheric sky dome (Henyey-Greenstein Mie + Beer-Lambert clouds + crepuscular rays) & water caustics
  const sky = createSkyDome(false);
  const skyMat = sky.mesh.material as THREE.ShaderMaterial;
  assert.ok(skyMat.fragmentShader.includes('hgPhase'), 'Sky dome must include Henyey-Greenstein Mie phase function');
  assert.ok(skyMat.fragmentShader.includes('shaftPattern'), 'Desktop sky dome must include crepuscular sunbeams');
  sky.dispose();

  const water = createHarborWaterMaterial(false);
  assert.ok(water.material.fragmentShader.includes('caustic'), 'Harbor water shader must include shallow caustics');
  water.material.dispose();
});

test('Remastered 1K CC0 HDRIs, asphalt PBR maps, wetness uniform, and volumetric particle emitters work cleanly', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const THREE = await import('three');
  const { enhanceAsphaltMaterial } = await import('./shaders');
  const { createRaceParticleSystem } = await import('./particles');

  // All 5 HDRIs are upgraded 1K (1024x512) CC0 Radiance files (> 500 KB each)
  for (const preset of ['afternoon', 'coastal', 'desert', 'golden', 'night']) {
    const p = path.join(process.cwd(), 'public', 'textures', `env_${preset}.hdr`);
    const stat = fs.statSync(p);
    assert.ok(stat.size > 500_000, `Expected 1K HDRI for ${preset} (>500KB), got ${stat.size}`);
  }

  // Real CC0 Poly Haven 1K asphalt PBR textures exist
  for (const fname of ['asphalt_pbr_diffuse.jpg', 'asphalt_pbr_normal.jpg', 'asphalt_pbr_roughness.jpg']) {
    const p = path.join(process.cwd(), 'public', 'textures', fname);
    assert.ok(fs.existsSync(p), `Missing CC0 asphalt PBR texture: ${fname}`);
    assert.ok(fs.statSync(p).size > 100_000, `Asphalt PBR texture ${fname} unexpectedly small`);
  }

  // Asphalt shader exposes live wetness uniform
  const asphaltMat = new THREE.MeshStandardMaterial();
  const uniforms = enhanceAsphaltMaterial(asphaltMat, 0.25);
  assert.equal(uniforms.uWetness.value, 0.25);
  assert.equal(asphaltMat.userData.asphaltUniforms, uniforms);
  asphaltMat.dispose();

  // Volumetric tyre smoke & titanium floor sparks operate cleanly in particle system
  const scene = new THREE.Scene();
  const particles = createRaceParticleSystem(scene, false, undefined, 1.2);
  particles.emitFloorSparks(0, 0.1, 0, 0, 1, -1, 0, 0, 82, 0.8);
  assert.ok(particles.getActiveSparkCount() >= 2, 'Floor sparks must spawn active spark streaks');
  particles.emitTireSmoke(1, 0.2, 2, 0, 0.6, 0, 0.9);
  particles.update(1 / 60, new THREE.Vector3(0, 3, -7));
  particles.clear();
  assert.equal(particles.getActiveSparkCount(), 0);
  particles.dispose();
});



