import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { LightingPreset } from './tracksCatalog';

export type GraphicsQuality = 'medium' | 'high' | 'ultra';

export const GRAPHICS_QUALITY_STORAGE_KEY = 'apex_gp_graphics_quality_v1';

export interface GraphicsPresetConfig {
  id: GraphicsQuality;
  label: string;
  shortLabel: string;
  maxDpr: number;
  minDpr: number;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  shadowFrustumHalf: number;
  rivalShadows: boolean;
  sceneryShadows: boolean;
  postProcessing: boolean;
  msaaSamples: number;
  bloomScale: number;
  dynamicFloodlightCount: number;
  carActionLight: boolean;
  skidMarks: boolean;
  volumetricFloodCones: boolean;
  wingtipVortices: boolean;
  particleScale: number;
}

export const GRAPHICS_PRESETS: Record<GraphicsQuality, GraphicsPresetConfig> = {
  medium: {
    id: 'medium',
    label: 'Medium',
    shortLabel: 'MED',
    maxDpr: 1.35,
    minDpr: 1.0,
    shadowsEnabled: false,
    shadowMapSize: 1024,
    shadowFrustumHalf: 55,
    rivalShadows: false,
    sceneryShadows: false,
    postProcessing: false,
    msaaSamples: 0,
    bloomScale: 0,
    dynamicFloodlightCount: 0,
    carActionLight: false,
    skidMarks: false,
    volumetricFloodCones: false,
    wingtipVortices: false,
    particleScale: 0.65,
  },
  high: {
    id: 'high',
    label: 'High',
    shortLabel: 'HIGH',
    maxDpr: 2.0,
    minDpr: 1.25,
    shadowsEnabled: true,
    shadowMapSize: 2048,
    shadowFrustumHalf: 58,
    rivalShadows: true,
    sceneryShadows: true,
    postProcessing: true,
    msaaSamples: 2,
    bloomScale: 0.85,
    dynamicFloodlightCount: 2,
    carActionLight: true,
    skidMarks: true,
    volumetricFloodCones: true,
    wingtipVortices: true,
    particleScale: 1.0,
  },
  ultra: {
    id: 'ultra',
    label: 'Ultra',
    shortLabel: 'ULTRA',
    maxDpr: 2.5,
    minDpr: 1.5,
    shadowsEnabled: true,
    shadowMapSize: 4096,
    shadowFrustumHalf: 54,
    rivalShadows: true,
    sceneryShadows: true,
    postProcessing: true,
    msaaSamples: 4,
    bloomScale: 1.0,
    dynamicFloodlightCount: 4,
    carActionLight: true,
    skidMarks: true,
    volumetricFloodCones: true,
    wingtipVortices: true,
    particleScale: 1.5,
  },
};

export const GRAPHICS_QUALITY_LIST: GraphicsPresetConfig[] = [
  GRAPHICS_PRESETS.medium,
  GRAPHICS_PRESETS.high,
  GRAPHICS_PRESETS.ultra,
];

export function resolveInitialGraphicsQuality(isSoftwareGl: boolean): GraphicsQuality {
  if (isSoftwareGl) return 'medium';
  try {
    const saved = window.localStorage.getItem(GRAPHICS_QUALITY_STORAGE_KEY);
    if (saved === 'medium' || saved === 'high' || saved === 'ultra') {
      return saved;
    }
  } catch {
    // ignore storage restrictions
  }
  return 'ultra';
}

export function saveGraphicsQuality(quality: GraphicsQuality): void {
  try {
    window.localStorage.setItem(GRAPHICS_QUALITY_STORAGE_KEY, quality);
  } catch {
    // ignore storage restrictions
  }
}

export function getNextGraphicsQuality(current: GraphicsQuality): GraphicsQuality {
  if (current === 'medium') return 'high';
  if (current === 'high') return 'ultra';
  return 'medium';
}

/**
 * Generates an HDR PMREM environment cubemap matched to each circuit's real lighting preset
 * (sky gradient, intense HDR sun/moon disc, ground bounce, and glowing overhead stadium light
 * banks on night & golden-hour circuits) so F1 clearcoat paint, chrome rims, helmet visors,
 * and rubbered asphalt reflect the true track atmosphere instead of a generic studio box.
 */
export function createDynamicSkyEnvMap(
  renderer: THREE.WebGLRenderer,
  preset: LightingPreset
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  const disposables: Array<{ dispose: () => void }> = [];

  let zenith = 0x245694;
  let horizon = 0xbcd4ea;
  let ground = 0x354728;
  let sunColor = 0xfff4d6;
  let sunDir = new THREE.Vector3(0.55, 0.48, 0.35).normalize();
  let sunPower = 11.0;
  let hasFloodBanks = false;

  if (preset === 'night') {
    zenith = 0x050915;
    horizon = 0x1a2844;
    ground = 0x0c1018;
    sunColor = 0xdbeafe;
    sunDir.set(-0.45, 0.58, -0.45).normalize();
    sunPower = 3.2;
    hasFloodBanks = true;
  } else if (preset === 'golden') {
    zenith = 0x1c345e;
    horizon = 0xf0ab73;
    ground = 0x352e22;
    sunColor = 0xffb860;
    sunDir.set(0.75, 0.22, -0.58).normalize();
    sunPower = 14.0;
    hasFloodBanks = true;
  } else if (preset === 'desert') {
    zenith = 0x2d68a8;
    horizon = 0xebd8b7;
    ground = 0x8f734e;
    sunColor = 0xfff6dc;
    sunDir.set(0.45, 0.72, 0.35).normalize();
    sunPower = 12.5;
  } else if (preset === 'coastal') {
    zenith = 0x1258a6;
    horizon = 0xcce8fa;
    ground = 0x1d4d68;
    sunColor = 0xfff7df;
    sunDir.set(0.48, 0.62, 0.42).normalize();
    sunPower = 12.0;
  }

  const domeGeo = new THREE.SphereGeometry(60, 28, 18);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uZenith: { value: new THREE.Color(zenith) },
      uHorizon: { value: new THREE.Color(horizon) },
      uGround: { value: new THREE.Color(ground) },
      uSunColor: { value: new THREE.Color(sunColor) },
      uSunDir: { value: sunDir },
      uSunPower: { value: sunPower },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uSunPower;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec3 col;
        if (d.y >= 0.0) {
          col = mix(uHorizon, uZenith, smoothstep(0.0, 0.72, d.y));
        } else {
          col = mix(uHorizon * 0.65, uGround, smoothstep(0.0, 0.45, -d.y));
        }
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunColor * (pow(sunDot, 12.0) * 0.65 + pow(sunDot, 160.0) * uSunPower);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const dome = new THREE.Mesh(domeGeo, domeMat);
  envScene.add(dome);
  disposables.push(domeGeo, domeMat);

  // Add bright overhead studio/stadium specular light strips for crisp car clearcoat reflections
  const stripGeo = new THREE.PlaneGeometry(14, 2.2);
  disposables.push(stripGeo);
  if (hasFloodBanks) {
    const floodCol = preset === 'night' ? new THREE.Color(3.6, 3.9, 4.5) : new THREE.Color(2.4, 2.0, 1.5);
    const floodMat = new THREE.MeshBasicMaterial({ color: floodCol, side: THREE.DoubleSide });
    disposables.push(floodMat);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const strip = new THREE.Mesh(stripGeo, floodMat);
      strip.position.set(Math.cos(ang) * 28, 17, Math.sin(ang) * 28);
      strip.lookAt(0, 0, 0);
      envScene.add(strip);
    }
    // Subtle cyan/magenta skyline accent reflections in night mode
    if (preset === 'night') {
      const accentGeo = new THREE.PlaneGeometry(18, 4);
      const cyanMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 1.4, 2.0), side: THREE.DoubleSide });
      const warmMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 1.0, 0.35), side: THREE.DoubleSide });
      disposables.push(accentGeo, cyanMat, warmMat);
      const a1 = new THREE.Mesh(accentGeo, cyanMat);
      a1.position.set(36, 4, 0);
      a1.lookAt(0, 4, 0);
      const a2 = new THREE.Mesh(accentGeo, warmMat);
      a2.position.set(-36, 4, 12);
      a2.lookAt(0, 4, 0);
      envScene.add(a1, a2);
    }
  } else {
    // Subtle high-altitude bright cloud specular bands for daylight automotive clearcoat highlights
    const cloudBandMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.55, 1.62, 1.72),
      side: THREE.DoubleSide,
    });
    disposables.push(cloudBandMat);
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + 0.4;
      const strip = new THREE.Mesh(stripGeo, cloudBandMat);
      strip.position.set(Math.cos(ang) * 32, 22, Math.sin(ang) * 32);
      strip.lookAt(0, 0, 0);
      envScene.add(strip);
    }
  }

  const rt = pmrem.fromScene(envScene, 0.025);
  disposables.forEach((d) => d.dispose());
  pmrem.dispose();
  return rt.texture;
}

const CinematicGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uVignette: { value: 0.24 },
    uChromatic: { value: 0.0 },
    uContrast: { value: 1.06 },
    uSaturation: { value: 1.12 },
    uTint: { value: new THREE.Color(1.0, 1.0, 1.0) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uVignette;
    uniform float uChromatic;
    uniform float uContrast;
    uniform float uSaturation;
    uniform vec3 uTint;
    varying vec2 vUv;

    void main() {
      vec2 centered = vUv - 0.5;
      float dist = length(centered);

      vec3 col;
      if (uChromatic > 0.0001) {
        vec2 offset = centered * dist * uChromatic;
        col.r = texture2D(tDiffuse, vUv + offset).r;
        col.g = texture2D(tDiffuse, vUv).g;
        col.b = texture2D(tDiffuse, vUv - offset).b;
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }

      // Filmic saturation lift & micro-contrast (applied in HDR linear before OutputPass tone mapping)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);
      col = max(vec3(0.0), (col - 0.18) * uContrast + 0.18);
      col *= uTint;

      // Subtle broadcast lens vignette
      float vig = 1.0 - smoothstep(0.42, 1.08, dist * 1.38) * uVignette;
      col *= vig;

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export interface PostProcessingPipeline {
  render: () => void;
  resize: (width: number, height: number, dpr: number) => void;
  setLightingPreset: (preset: LightingPreset) => void;
  setQuality: (quality: GraphicsQuality) => void;
  update: (speedRatio: number, boostActive: boolean, trauma: number) => void;
  dispose: () => void;
}

export function createPostProcessingPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  initialWidth: number,
  initialHeight: number,
  initialDpr: number,
  initialQuality: GraphicsQuality
): PostProcessingPipeline {
  let quality = initialQuality;
  let width = Math.max(1, initialWidth);
  let height = Math.max(1, initialHeight);
  let dpr = initialDpr;
  let activePreset: LightingPreset = 'afternoon';

  let renderTarget: THREE.WebGLRenderTarget | null = null;
  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let gradePass: ShaderPass | null = null;
  let outputPass: OutputPass | null = null;

  const applyPresetParams = () => {
    if (!bloomPass || !gradePass) return;
    const cfg = GRAPHICS_PRESETS[quality];
    const scale = cfg.bloomScale;

    if (activePreset === 'night') {
      bloomPass.strength = 0.52 * scale;
      bloomPass.radius = 0.58;
      bloomPass.threshold = 0.80;
      gradePass.uniforms.uContrast.value = 1.08;
      gradePass.uniforms.uSaturation.value = 1.15;
      gradePass.uniforms.uVignette.value = 0.28;
      (gradePass.uniforms.uTint.value as THREE.Color).setRGB(0.97, 0.99, 1.04);
    } else if (activePreset === 'golden') {
      bloomPass.strength = 0.36 * scale;
      bloomPass.radius = 0.52;
      bloomPass.threshold = 0.88;
      gradePass.uniforms.uContrast.value = 1.07;
      gradePass.uniforms.uSaturation.value = 1.14;
      gradePass.uniforms.uVignette.value = 0.24;
      (gradePass.uniforms.uTint.value as THREE.Color).setRGB(1.03, 1.0, 0.96);
    } else if (activePreset === 'desert') {
      bloomPass.strength = 0.26 * scale;
      bloomPass.radius = 0.42;
      bloomPass.threshold = 0.96;
      gradePass.uniforms.uContrast.value = 1.06;
      gradePass.uniforms.uSaturation.value = 1.10;
      gradePass.uniforms.uVignette.value = 0.20;
      (gradePass.uniforms.uTint.value as THREE.Color).setRGB(1.02, 1.01, 0.98);
    } else if (activePreset === 'coastal') {
      bloomPass.strength = 0.28 * scale;
      bloomPass.radius = 0.44;
      bloomPass.threshold = 0.95;
      gradePass.uniforms.uContrast.value = 1.06;
      gradePass.uniforms.uSaturation.value = 1.13;
      gradePass.uniforms.uVignette.value = 0.20;
      (gradePass.uniforms.uTint.value as THREE.Color).setRGB(0.99, 1.01, 1.03);
    } else {
      // afternoon
      bloomPass.strength = 0.27 * scale;
      bloomPass.radius = 0.44;
      bloomPass.threshold = 0.95;
      gradePass.uniforms.uContrast.value = 1.06;
      gradePass.uniforms.uSaturation.value = 1.12;
      gradePass.uniforms.uVignette.value = 0.21;
      (gradePass.uniforms.uTint.value as THREE.Color).setRGB(1.0, 1.0, 1.01);
    }
  };

  const teardown = () => {
    if (composer) {
      composer.dispose();
      composer = null;
    }
    if (renderTarget) {
      renderTarget.dispose();
      renderTarget = null;
    }
    if (bloomPass) {
      bloomPass.dispose();
      bloomPass = null;
    }
    if (gradePass) {
      gradePass.dispose();
      gradePass = null;
    }
    if (outputPass) {
      outputPass.dispose();
      outputPass = null;
    }
  };

  const rebuild = () => {
    teardown();
    const cfg = GRAPHICS_PRESETS[quality];
    if (!cfg.postProcessing) return;

    const rtW = Math.max(1, Math.floor(width * dpr));
    const rtH = Math.max(1, Math.floor(height * dpr));
    const isWebGL2 = renderer.capabilities.isWebGL2;
    const maxSamples = isWebGL2 ? renderer.capabilities.maxSamples : 0;
    const samples = isWebGL2 ? Math.min(cfg.msaaSamples, maxSamples) : 0;

    renderTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: THREE.HalfFloatType,
      samples,
    });

    composer = new EffectComposer(renderer, renderTarget);
    composer.setPixelRatio(dpr);
    composer.setSize(width, height);

    const renderPass = new RenderPass(scene, camera);
    bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.3, 0.45, 0.92);
    gradePass = new ShaderPass(CinematicGradeShader);
    outputPass = new OutputPass();

    composer.addPass(renderPass);
    composer.addPass(bloomPass);
    composer.addPass(gradePass);
    composer.addPass(outputPass);

    applyPresetParams();
  };

  rebuild();

  return {
    render: () => {
      if (composer) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    },
    resize: (nextW: number, nextH: number, nextDpr: number) => {
      width = Math.max(1, nextW);
      height = Math.max(1, nextH);
      dpr = nextDpr;
      if (composer) {
        composer.setPixelRatio(dpr);
        composer.setSize(width, height);
        bloomPass?.resolution.set(width, height);
      }
    },
    setLightingPreset: (preset: LightingPreset) => {
      activePreset = preset;
      applyPresetParams();
    },
    setQuality: (nextQuality: GraphicsQuality) => {
      if (nextQuality === quality) return;
      quality = nextQuality;
      rebuild();
    },
    update: (speedRatio: number, boostActive: boolean, trauma: number) => {
      if (!gradePass) return;
      // Subtle peripheral chromatic aberration above ~220 km/h, on ERS/DRS boost, or on impact trauma
      const speedChrom = Math.max(0, (speedRatio - 0.52) / 0.48) * 0.0042;
      const boostChrom = boostActive ? 0.0026 : 0;
      const hitChrom = trauma * trauma * 0.0095;
      const targetChrom = Math.min(0.014, speedChrom + boostChrom + hitChrom);
      const cur = gradePass.uniforms.uChromatic.value as number;
      gradePass.uniforms.uChromatic.value = cur + (targetChrom - cur) * 0.16;
    },
    dispose: teardown,
  };
}
