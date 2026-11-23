import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { LightingPreset } from './tracksCatalog';

export type GraphicsQuality = 'medium' | 'high' | 'ultra';

export const GRAPHICS_QUALITY_STORAGE_KEY = 'apex_gp_graphics_quality_v1';

export type MotionBlurMode = 'off' | 'short';
export type SsaoQuality = 'medium' | 'high';
export type LensEffectsQuality = 'low' | 'medium' | 'high';

export interface GraphicsTuningOverrides {
  envMapIntensity: number;
  exposure: number;
  clearcoatRoughness: number;
  bloomIntensity: number;
  fogDensity: number;
  sunElevation: number;
  trackWetness?: number;
}

export const DEFAULT_GRAPHICS_TUNING: GraphicsTuningOverrides = {
  envMapIntensity: 1.0,
  exposure: 0.88,
  clearcoatRoughness: 0.2,
  bloomIntensity: 0.14,
  fogDensity: 1.0,
  sunElevation: 48,
};

export interface VisualSettingsConfig {
  /** SDR Brightness (0..100, optimal 50 — balanced mid-tone gamma) */
  sdrBrightness: number;
  /** HDR Paper White in nits (80..500, optimal 150 — preserves sky cloud detail & night contrast) */
  hdrBrightnessNits: number;
  /** HDR Saturation (50..130, optimal 118 — deep foliage/dirt/clearcoat without neon clipping) */
  hdrSaturation: number;
  /** Contrast-Adaptive Sharpness (0.0..1.0, optimal 0.35 — crisp detail with zero white halos) */
  sharpness: number;
  /** Anisotropic Filtering cap (1..16, optimal 16x for razor-sharp road lines & asphalt grain) */
  anisotropy: number;
  /** Motion Blur ('off' for sharpest braking points, or 'short') */
  motionBlur: MotionBlurMode;
  /** SSAO & Contact Shadow depth ('high' grounds cars, wheel wells & kerbs) */
  ssaoQuality: SsaoQuality;
  /** Bloom & Sun Glare ('medium' keeps sunset road contrast crisp) */
  lensEffects: LensEffectsQuality;
  /** Real-time shadows during night races */
  nightShadows: boolean;
  /** High-contrast dark HUD backdrops */
  highContrastUi: boolean;
}

export const FH5_OPTIMAL_VISUAL_SETTINGS: VisualSettingsConfig = {
  sdrBrightness: 50,
  hdrBrightnessNits: 150,
  hdrSaturation: 118,
  sharpness: 0.35,
  anisotropy: 16,
  motionBlur: 'off',
  ssaoQuality: 'high',
  lensEffects: 'medium',
  nightShadows: true,
  highContrastUi: true,
};

export interface GraphicsPresetConfig {
  id: GraphicsQuality;
  label: string;
  shortLabel: string;
  maxDpr: number;
  minDpr: number;
  mobileMaxDpr: number;
  mobileMinDpr: number;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  mobileShadowMapSize: number;
  shadowFrustumHalf: number;
  rivalShadows: boolean;
  sceneryShadows: boolean;
  postProcessing: boolean;
  msaaSamples: number;
  mobileMsaaSamples: number;
  bloomScale: number;
  bloomResolutionScale: number;
  radialMotionBlur: boolean;
  sunLensGlare: boolean;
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
    maxDpr: 1.75,
    minDpr: 1.25,
    mobileMaxDpr: 1.5,
    mobileMinDpr: 1.15,
    shadowsEnabled: false,
    shadowMapSize: 1024,
    mobileShadowMapSize: 1024,
    shadowFrustumHalf: 55,
    rivalShadows: false,
    sceneryShadows: false,
    postProcessing: false,
    msaaSamples: 0,
    mobileMsaaSamples: 0,
    bloomScale: 0,
    bloomResolutionScale: 0,
    radialMotionBlur: false,
    sunLensGlare: false,
    dynamicFloodlightCount: 0,
    carActionLight: false,
    skidMarks: true,
    volumetricFloodCones: false,
    wingtipVortices: false,
    particleScale: 0.65,
  },
  high: {
    id: 'high',
    label: 'High',
    shortLabel: 'HIGH',
    maxDpr: 2.5,
    minDpr: 1.75,
    mobileMaxDpr: 2.0,
    mobileMinDpr: 1.5,
    shadowsEnabled: true,
    shadowMapSize: 2048,
    mobileShadowMapSize: 1536,
    shadowFrustumHalf: 56,
    rivalShadows: true,
    sceneryShadows: true,
    postProcessing: true,
    msaaSamples: 4,
    mobileMsaaSamples: 0,
    bloomScale: 0.9,
    bloomResolutionScale: 0.5,
    radialMotionBlur: true,
    sunLensGlare: true,
    dynamicFloodlightCount: 3,
    carActionLight: true,
    skidMarks: true,
    volumetricFloodCones: true,
    wingtipVortices: true,
    particleScale: 1.1,
  },
  ultra: {
    id: 'ultra',
    label: 'Ultra',
    shortLabel: 'ULTRA',
    maxDpr: 3.0,
    minDpr: 2.0,
    mobileMaxDpr: 2.5,
    mobileMinDpr: 1.75,
    shadowsEnabled: true,
    shadowMapSize: 4096,
    mobileShadowMapSize: 2048,
    shadowFrustumHalf: 52,
    rivalShadows: true,
    sceneryShadows: true,
    postProcessing: true,
    msaaSamples: 8,
    mobileMsaaSamples: 0,
    bloomScale: 1.08,
    bloomResolutionScale: 0.5,
    radialMotionBlur: true,
    sunLensGlare: true,
    dynamicFloodlightCount: 4,
    carActionLight: true,
    skidMarks: true,
    volumetricFloodCones: true,
    wingtipVortices: true,
    particleScale: 1.65,
  },
};

export const GRAPHICS_QUALITY_LIST: GraphicsPresetConfig[] = [
  GRAPHICS_PRESETS.medium,
  GRAPHICS_PRESETS.high,
  GRAPHICS_PRESETS.ultra,
];

/**
 * Detects mobile / touch-first tile-based GPUs (Adreno, Mali, Apple Mobile) so we can
 * automatically apply mobile-optimized DPR caps, shadow sizes, and fast shader paths
 * while preserving full Forza Horizon 5 / Monoposto visual fidelity.
 */
export function detectMobileGpu(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
    return true;
  }
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const smallEdge = Math.min(window.innerWidth || 1024, window.innerHeight || 1024);
  return coarse && smallEdge <= 920;
}

export function resolveInitialGraphicsQuality(
  isSoftwareGl: boolean,
  isMobile = false
): GraphicsQuality {
  if (isSoftwareGl) return 'medium';
  try {
    const saved = window.localStorage.getItem(GRAPHICS_QUALITY_STORAGE_KEY);
    if (saved === 'medium' || saved === 'high' || saved === 'ultra') {
      return saved;
    }
  } catch {
    // ignore storage restrictions
  }
  // Mobile GPUs default to HIGH (full HDR filmic grading, shadows, bloom, sun glare, specular tarmac
  // with mobile-tuned DPR & shadow resolution for smooth 50-60 FPS); Desktop defaults to ULTRA.
  return isMobile ? 'high' : 'ultra';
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
 * Hysteresis-stabilized Dynamic Resolution Scaling (DRS) helper.
 * Gently lowers render resolution when FPS dips below target on heavy corners/grid starts
 * and restores 1.0x native resolution when frame rate recovers — zero stutter, crisp visuals.
 */
export function computeAdaptiveDprScale(
  currentScale: number,
  avgFps: number,
  targetFps = 56
): number {
  if (avgFps < targetFps - 11) {
    return Math.max(0.76, Math.round((currentScale - 0.08) * 100) / 100);
  }
  if (avgFps > targetFps - 2 && currentScale < 1.0) {
    return Math.min(1.0, Math.round((currentScale + 0.06) * 100) / 100);
  }
  return currentScale;
}

/**
 * Generates an HDR PMREM environment cubemap inspired by Forza Horizon 5 & Monoposto:
 * rich Rayleigh sky dome, luminous 360° horizon reflection ribbon (sweeps crisply across
 * curved F1 sidepods, nosecones & clearcoat paint), high-intensity HDR solar disc,
 * warm sunlit asphalt ground bounce, and glowing overhead stadium light banks.
 */
export function createDynamicSkyEnvMap(
  renderer: THREE.WebGLRenderer,
  preset: LightingPreset
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  const disposables: Array<{ dispose: () => void }> = [];

  let zenith = 0x164c94;
  let horizon = 0xd4e8fa;
  let horizonRibbon = 0xf0f7ff;
  let ground = 0x2f3b28;
  let sunColor = 0xfff3d1;
  let sunDir = new THREE.Vector3(0.55, 0.44, 0.38).normalize();
  let sunPower = 11.5;
  let hasFloodBanks = false;

  if (preset === 'night') {
    zenith = 0x050916;
    horizon = 0x1c2e50;
    horizonRibbon = 0x3b6096;
    ground = 0x0d121c;
    sunColor = 0xdcebff;
    sunDir.set(-0.45, 0.58, -0.45).normalize();
    sunPower = 3.2;
    hasFloodBanks = true;
  } else if (preset === 'golden') {
    zenith = 0x162f5c;
    horizon = 0xf0a668;
    horizonRibbon = 0xf5d4a6;
    ground = 0x382c20;
    sunColor = 0xffbe5e;
    sunDir.set(0.75, 0.21, -0.58).normalize();
    sunPower = 14.0;
    hasFloodBanks = true;
  } else if (preset === 'desert') {
    zenith = 0x1f62ad;
    horizon = 0xe8d4b4;
    horizonRibbon = 0xf2e6d0;
    ground = 0x866844;
    sunColor = 0xfff6d8;
    sunDir.set(0.45, 0.68, 0.38).normalize();
    sunPower = 12.5;
  } else if (preset === 'coastal') {
    zenith = 0x0b56ad;
    horizon = 0xc6e2f5;
    horizonRibbon = 0xe2f2fc;
    ground = 0x1b526e;
    sunColor = 0xfff7dc;
    sunDir.set(0.48, 0.58, 0.44).normalize();
    sunPower = 12.0;
  }

  const domeGeo = new THREE.SphereGeometry(60, 48, 32);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uZenith: { value: new THREE.Color(zenith) },
      uHorizon: { value: new THREE.Color(horizon) },
      uHorizonRibbon: { value: new THREE.Color(horizonRibbon) },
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
      uniform vec3 uHorizonRibbon;
      uniform vec3 uGround;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uSunPower;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec3 col;
        if (d.y >= 0.0) {
          col = mix(uHorizon, uZenith, smoothstep(0.0, 0.68, d.y));
          // Dual-band automotive horizon reflection ribbon for crisp clearcoat sweep along sidepods
          float ribbon = exp(-pow((d.y - 0.048) * 15.0, 2.0));
          float upperBand = exp(-pow((d.y - 0.22) * 8.0, 2.0));
          col += uHorizonRibbon * (ribbon * 0.58 + upperBand * 0.16);
        } else {
          // Ground bounce with dark tarmac horizon contrast for sculpted sidepod curves
          col = mix(uGround * 0.52, uGround, smoothstep(0.0, 0.42, -d.y));
        }
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunColor * (pow(sunDot, 10.0) * 0.54 + pow(sunDot, 160.0) * uSunPower);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const dome = new THREE.Mesh(domeGeo, domeMat);
  envScene.add(dome);
  disposables.push(domeGeo, domeMat);

  // Overhead stadium / sky light strips for crisp clearcoat paint reflections
  const stripGeo = new THREE.PlaneGeometry(18, 2.6);
  disposables.push(stripGeo);
  if (hasFloodBanks) {
    const floodCol =
      preset === 'night'
        ? new THREE.Color(3.2, 3.5, 4.1)
        : new THREE.Color(2.25, 1.75, 1.28);
    const floodMat = new THREE.MeshBasicMaterial({ color: floodCol, side: THREE.DoubleSide });
    disposables.push(floodMat);
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const strip = new THREE.Mesh(stripGeo, floodMat);
      strip.position.set(Math.cos(ang) * 26, 15.5, Math.sin(ang) * 26);
      strip.lookAt(0, 0, 0);
      envScene.add(strip);
    }
    if (preset === 'night') {
      const accentGeo = new THREE.PlaneGeometry(22, 4.8);
      const cyanMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.32, 1.35, 2.0),
        side: THREE.DoubleSide,
      });
      const warmMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(1.75, 0.90, 0.30),
        side: THREE.DoubleSide,
      });
      disposables.push(accentGeo, cyanMat, warmMat);
      const a1 = new THREE.Mesh(accentGeo, cyanMat);
      a1.position.set(34, 4.8, 0);
      a1.lookAt(0, 4, 0);
      const a2 = new THREE.Mesh(accentGeo, warmMat);
      a2.position.set(-34, 4.8, 12);
      a2.lookAt(0, 4, 0);
      envScene.add(a1, a2);
    }
  } else {
    // Balanced sky softboxes + horizon cloud strips for glossy clearcoat sweeps without over-brightening
    const skySoftboxMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.85, 1.92, 2.02),
      side: THREE.DoubleSide,
    });
    disposables.push(skySoftboxMat);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.35;
      const strip = new THREE.Mesh(stripGeo, skySoftboxMat);
      strip.position.set(Math.cos(ang) * 30, 20, Math.sin(ang) * 30);
      strip.lookAt(0, 0, 0);
      envScene.add(strip);
    }
  }

  const rt = pmrem.fromScene(envScene, 0.020);
  disposables.forEach((d) => d.dispose());
  pmrem.dispose();
  return rt.texture;
}

/**
 * Fused Single-Pass Next-Gen Cinema Post-Processing Shader (FH5 / F1 25 calibrated):
 * 1. Subtle distant tarmac heat-haze shimmer on warm/desert circuits (`uHeatHaze` + `uTime`)
 * 2. AgX-inspired highlight desaturation roll-off blended with ACES Filmic tone mapping
 * 3. Zero-halo Contrast-Adaptive Sharpening (0.35 CAS) for crisp asphalt, kerbs & aero wings
 * 4. 8-Tap Dual-Ring Local SSAO / Micro-Cavity Grounding (4 cardinal + 4 diagonal taps on desktop)
 * 5. Broadcast F1 anamorphic sun lens streak + dual optical aperture ghosts
 * 6. Split-tone warm-sun/cool-shadow grading, smart vibrance & anti-banding filmic micro-dither
 */
function createForzaFilmicShader(isMobile: boolean) {
  const blurSamples = isMobile ? 3 : 4;
  return {
    uniforms: {
      tDiffuse: { value: null as THREE.Texture | null },
      uTexelSize: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
      uTime: { value: 0.0 },
      uHeatHaze: { value: 0.0 },
      uExposure: { value: 1.06 },
      uVignette: { value: 0.10 },
      uChromatic: { value: 0.0 },
      uMotionBlur: { value: 0.0 },
      uContrast: { value: 1.05 },
      uMidLift: { value: 0.96 },
      uShadowLift: { value: 0.012 },
      uSaturation: { value: FH5_OPTIMAL_VISUAL_SETTINGS.hdrSaturation / 100 },
      uSharpness: { value: FH5_OPTIMAL_VISUAL_SETTINGS.sharpness },
      uLocalAoStrength: { value: FH5_OPTIMAL_VISUAL_SETTINGS.ssaoQuality === 'high' ? 0.34 : 0.16 },
      uWarmHighlights: { value: new THREE.Color(1.03, 1.01, 0.97) },
      uCoolShadows: { value: new THREE.Color(0.95, 0.98, 1.04) },
      uSunScreenPos: { value: new THREE.Vector2(0.5, 0.78) },
      uSunGlare: { value: 0.0 },
      uSunColor: { value: new THREE.Color(1.0, 0.90, 0.72) },
      uAspect: { value: 1.77 },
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
      uniform vec2 uTexelSize;
      uniform float uTime;
      uniform float uHeatHaze;
      uniform float uExposure;
      uniform float uVignette;
      uniform float uChromatic;
      uniform float uMotionBlur;
      uniform float uContrast;
      uniform float uMidLift;
      uniform float uShadowLift;
      uniform float uSaturation;
      uniform float uSharpness;
      uniform float uLocalAoStrength;
      uniform vec3 uWarmHighlights;
      uniform vec3 uCoolShadows;
      uniform vec2 uSunScreenPos;
      uniform float uSunGlare;
      uniform vec3 uSunColor;
      uniform float uAspect;
      varying vec2 vUv;

      float hashScreen(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      // True AgX-inspired inset/outset Filmic tone mapper blended with Narkowicz ACES:
      // Prevents hue skew on Ferrari Rosso / McLaren Papaya / titanium sparks while rolling
      // specular sun & floodlight peaks smoothly into creamy cinema white.
      vec3 acesFilmic(vec3 x) {
        const mat3 agxInset = mat3(
          0.842479062253094, 0.0423282422610123, 0.0423756549057051,
          0.0784335999999992, 0.878468636469772, 0.0784336,
          0.0792237451477643, 0.0791661274605434, 0.879142973793104
        );
        const mat3 agxOutset = mat3(
          1.19687900512017, -0.0528968517574562, -0.0529716355144438,
          -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
          -0.0990297440797205, -0.0989611768448433, 1.15107367264116
        );
        vec3 inset = agxInset * max(x, vec3(0.0));
        float peak = max(inset.r, max(inset.g, inset.b));
        float roll = smoothstep(1.25, 5.4, peak);
        float avg = dot(inset, vec3(0.2126, 0.7152, 0.0722));
        inset = mix(inset, vec3(avg), roll * 0.44);
        const float a = 2.51;
        const float b = 0.03;
        const float c = 2.43;
        const float d = 0.59;
        const float e = 0.14;
        vec3 mapped = clamp((inset * (a * inset + b)) / (inset * (c * inset + d) + e), 0.0, 1.0);
        return clamp(agxOutset * mapped, 0.0, 1.0);
      }

      vec3 linearToSrgb(vec3 c) {
        vec3 low = c * 12.92;
        vec3 high = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
        return mix(low, high, step(vec3(0.0031308), c));
      }

      void main() {
        // 0. Delicate rising atmospheric tarmac heat-haze shimmer along the distant horizon band
        vec2 sampleUv = vUv;
        if (uHeatHaze > 0.001) {
          float horizonBand = exp(-pow((vUv.y - 0.50) * 8.5, 2.0)) * (1.0 - smoothstep(0.32, 0.72, abs(vUv.x - 0.5) * 2.0));
          float waveA = sin(vUv.x * 46.0 + uTime * 8.5) * cos(vUv.y * 62.0 - uTime * 11.2);
          float waveB = sin(vUv.x * 84.0 - uTime * 13.4 + vUv.y * 28.0);
          vec2 hazeOff = vec2((waveA * 0.65 + waveB * 0.35), waveA * 0.45) * uHeatHaze * horizonBand * 0.0014;
          sampleUv = clamp(vUv + hazeOff, vec2(0.001), vec2(0.999));
        }

        vec2 centered = sampleUv - vec2(0.5, 0.48);
        float dist = length(centered);

        // 1. Optional Short peripheral motion blur (0.0 when Motion Blur = Off) + impact chromatic split
        vec3 rawCol;
        float edgeMask = smoothstep(0.32, 0.94, dist);
        float blurAmt = uMotionBlur * edgeMask;

        if (blurAmt > 0.0005) {
          vec2 dir = centered * blurAmt;
          vec3 acc = texture2D(tDiffuse, sampleUv).rgb * 0.46;
          ${
            blurSamples === 4
              ? `
          acc += texture2D(tDiffuse, sampleUv - dir * 0.35).rgb * 0.22;
          acc += texture2D(tDiffuse, sampleUv - dir * 0.72).rgb * 0.18;
          acc += texture2D(tDiffuse, sampleUv - dir * 1.12).rgb * 0.14;
          `
              : `
          acc += texture2D(tDiffuse, sampleUv - dir * 0.45).rgb * 0.31;
          acc += texture2D(tDiffuse, sampleUv - dir * 0.95).rgb * 0.23;
          `
          }
          rawCol = acc;
          if (uChromatic > 0.0002) {
            vec2 cOff = centered * dist * uChromatic;
            rawCol.r = mix(rawCol.r, texture2D(tDiffuse, sampleUv + cOff).r, 0.65);
            rawCol.b = mix(rawCol.b, texture2D(tDiffuse, sampleUv - cOff).b, 0.65);
          }
        } else if (uChromatic > 0.0002) {
          vec2 cOff = centered * dist * uChromatic;
          rawCol.r = texture2D(tDiffuse, sampleUv + cOff).r;
          rawCol.g = texture2D(tDiffuse, sampleUv).g;
          rawCol.b = texture2D(tDiffuse, sampleUv - cOff).b;
        } else {
          rawCol = texture2D(tDiffuse, sampleUv).rgb;
        }

        // 2. Broadcast F1 Lens Effects: controlled solar halo, crisp anamorphic streak & dual aperture ghosts
        if (uSunGlare > 0.005) {
          vec2 dSun = vUv - uSunScreenPos;
          vec2 dSunAspect = vec2(dSun.x * uAspect, dSun.y);
          float sunDist = length(dSunAspect);
          float softHalo = exp(-sunDist * 3.8) * 0.20;
          float hotCore = exp(-sunDist * 16.5) * 0.34;
          float streakMain = exp(-abs(dSun.y) * 58.0) * exp(-abs(dSun.x) * 2.6) * 0.24;
          float streakBlue = exp(-abs(dSun.y) * 82.0) * exp(-abs(dSun.x) * 1.8) * 0.11;
          vec2 ghostPos1 = vec2(1.0) - uSunScreenPos;
          float ghostDist1 = length(vec2((vUv.x - ghostPos1.x) * uAspect, vUv.y - ghostPos1.y));
          float ghostOrb1 = smoothstep(0.15, 0.03, ghostDist1) * 0.055;
          vec2 ghostPos2 = mix(vec2(0.5), ghostPos1, 0.45);
          float ghostDist2 = length(vec2((vUv.x - ghostPos2.x) * uAspect, vUv.y - ghostPos2.y));
          float ghostRing = smoothstep(0.085, 0.06, ghostDist2) * smoothstep(0.03, 0.06, ghostDist2) * 0.042;
          rawCol += uSunColor * (softHalo + hotCore + streakMain + ghostOrb1) * uSunGlare;
          rawCol += vec3(0.48, 0.76, 1.0) * (streakBlue + ghostRing) * uSunGlare;
        }

        // 3. 150-nit Paper White HDR Exposure & AgX-ACES Filmic Tone Mapping
        vec3 col = acesFilmic(max(rawCol, vec3(0.0)) * uExposure);

        // 4. Zero-Halo Contrast-Adaptive Sharpening (0.35 CAS) + Multi-Ring GTAO Micro-Cavity Grounding
        if (uSharpness > 0.001 || uLocalAoStrength > 0.001) {
          vec3 n = acesFilmic(max(texture2D(tDiffuse, sampleUv + vec2(0.0, uTexelSize.y)).rgb, vec3(0.0)) * uExposure);
          vec3 s = acesFilmic(max(texture2D(tDiffuse, sampleUv - vec2(0.0, uTexelSize.y)).rgb, vec3(0.0)) * uExposure);
          vec3 e = acesFilmic(max(texture2D(tDiffuse, sampleUv + vec2(uTexelSize.x, 0.0)).rgb, vec3(0.0)) * uExposure);
          vec3 w = acesFilmic(max(texture2D(tDiffuse, sampleUv - vec2(uTexelSize.x, 0.0)).rgb, vec3(0.0)) * uExposure);

          if (uSharpness > 0.001) {
            vec3 minRGB = min(col, min(min(n, s), min(e, w)));
            vec3 maxRGB = max(col, max(max(n, s), max(e, w)));
            vec3 invMax = 1.0 / max(maxRGB, vec3(0.001));
            vec3 amp = sqrt(clamp(min(minRGB, 1.0 - maxRGB) * invMax, 0.0, 1.0));
            float peak = -1.0 / mix(10.0, 5.0, clamp(uSharpness, 0.0, 1.0));
            vec3 wt = amp * peak;
            vec3 sharp = (col + (n + s + e + w) * wt) / max(vec3(0.001), 1.0 + 4.0 * wt);
            // Strict [minRGB, maxRGB] clamp eliminates white edge halos around spoilers & fences
            col = clamp(sharp, minRGB, maxRGB);
          }

          if (uLocalAoStrength > 0.001) {
            float cLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
            float fineAvg = dot((n + s + e + w) * 0.25, vec3(0.2126, 0.7152, 0.0722));
            ${
              isMobile
                ? 'float avgLuma = fineAvg;'
                : `
            // Second wider 2.6px diagonal ring + 4.8px horizon ring for GTAO-style tire & floor grounding
            vec2 diag = uTexelSize * 2.6;
            vec3 ne = acesFilmic(max(texture2D(tDiffuse, sampleUv + vec2(diag.x, diag.y)).rgb, vec3(0.0)) * uExposure);
            vec3 nw = acesFilmic(max(texture2D(tDiffuse, sampleUv + vec2(-diag.x, diag.y)).rgb, vec3(0.0)) * uExposure);
            vec3 se = acesFilmic(max(texture2D(tDiffuse, sampleUv + vec2(diag.x, -diag.y)).rgb, vec3(0.0)) * uExposure);
            vec3 sw = acesFilmic(max(texture2D(tDiffuse, sampleUv + vec2(-diag.x, -diag.y)).rgb, vec3(0.0)) * uExposure);
            float wideAvg = dot((ne + nw + se + sw) * 0.25, vec3(0.2126, 0.7152, 0.0722));
            float avgLuma = fineAvg * 0.52 + wideAvg * 0.48;`
            }
            float cavity = clamp((avgLuma - cLuma) * 2.45, 0.0, 0.42);
            // Weight AO stronger in lower half of screen (road, wheels, kerbs) and gentler on bright sky
            float groundWeight = mix(1.12, 0.45, smoothstep(0.45, 0.85, vUv.y));
            col *= 1.0 - cavity * uLocalAoStrength * groundWeight * (1.0 - smoothstep(0.42, 0.84, cLuma));
          }
        }

        // 5. SDR Brightness 50 mid-tone gamma + readable shadow floor (night tunnels never crush pure black)
        col = pow(max(col, vec3(0.0)), vec3(uMidLift));
        col += uShadowLift * (1.0 - col);

        // 6. Warm-sun / cool-shadow split-toning & HDR Saturation 118 smart vibrance
        float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
        vec3 splitTint = mix(uCoolShadows, uWarmHighlights, smoothstep(0.12, 0.78, luma));
        col *= splitTint;

        float maxC = max(col.r, max(col.g, col.b));
        float minC = min(col.r, min(col.g, col.b));
        float curSat = maxC - minC;
        float dynSat = mix(uSaturation, 1.0 + (uSaturation - 1.0) * 0.48, clamp(curSat * 1.4, 0.0, 1.0));
        col = mix(vec3(luma), col, dynSat);

        // Clean mid-grey contrast + restrained optical vignette
        col = clamp((col - 0.5) * uContrast + 0.5, 0.0, 1.0);
        float vig = 1.0 - smoothstep(0.50, 1.16, dist * 1.36) * uVignette;
        col *= vig;

        // 7. Accurate linear -> sRGB output encoding + subtle anti-banding filmic micro-dither
        vec3 srgb = linearToSrgb(col);
        float dither = (hashScreen(gl_FragCoord.xy + fract(uTime * 17.3)) - 0.5) * (1.35 / 255.0);
        gl_FragColor = vec4(clamp(srgb + dither, 0.0, 1.0), 1.0);
      }
    `,
  };
}

/**
 * Asynchronously loads the verified Radiance .hdr environment map for the given time-of-day
 * preset (/textures/env_<preset>.hdr) via RGBELoader and converts it to a PMREM reflection cubemap.
 */
export function loadHdrEnvMapAsync(
  renderer: THREE.WebGLRenderer,
  preset: LightingPreset,
  onLoaded: (pmremTexture: THREE.Texture) => void
): void {
  if (typeof window === 'undefined') return;
  const loader = new RGBELoader();
  loader.load(
    `/textures/env_${preset}.hdr`,
    (hdrTex) => {
      hdrTex.mapping = THREE.EquirectangularReflectionMapping;
      const pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
      const rt = pmrem.fromEquirectangular(hdrTex);
      hdrTex.dispose();
      pmrem.dispose();
      onLoaded(rt.texture);
    },
    undefined,
    () => {
      // Procedural PMREM environment map is already active as instant fallback
    }
  );
}

export interface PostProcessingPipeline {
  render: () => void;
  resize: (width: number, height: number, dpr: number) => void;
  setLightingPreset: (preset: LightingPreset) => void;
  setQuality: (quality: GraphicsQuality) => void;
  setTuningOverrides: (overrides: Partial<GraphicsTuningOverrides>) => void;
  update: (
    speedRatio: number,
    boostActive: boolean,
    trauma: number,
    sunScreenX?: number,
    sunScreenY?: number,
    sunGlareStrength?: number,
    elapsedSec?: number
  ) => void;
  dispose: () => void;
}

export function createPostProcessingPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  initialWidth: number,
  initialHeight: number,
  initialDpr: number,
  initialQuality: GraphicsQuality,
  isMobile = false
): PostProcessingPipeline {
  let quality = initialQuality;
  let width = Math.max(1, initialWidth);
  let height = Math.max(1, initialHeight);
  let dpr = initialDpr;
  let activePreset: LightingPreset = 'afternoon';
  let customExposureOverride: number | null = null;
  let customBloomOverride: number | null = null;

  let renderTarget: THREE.WebGLRenderTarget | null = null;
  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let filmicPass: ShaderPass | null = null;
  let smaaPass: SMAAPass | null = null;

  const visual = FH5_OPTIMAL_VISUAL_SETTINGS;
  // Paper White 150 nits = 1.0x reference; SDR 50 = neutral gamma
  const hdrPaperWhiteScale = Math.max(0.75, Math.min(1.45, visual.hdrBrightnessNits / 150));
  const sdrGammaOffset = (50 - visual.sdrBrightness) * 0.004;
  const lensBloomMult =
    visual.lensEffects === 'low' ? 0.65 : visual.lensEffects === 'high' ? 1.3 : 1.0;
  const lensGlareMult =
    visual.lensEffects === 'low' ? 0.5 : visual.lensEffects === 'high' ? 1.45 : 1.0;

  const applyPresetParams = () => {
    if (!bloomPass || !filmicPass) return;
    const cfg = GRAPHICS_PRESETS[quality];
    const scale = cfg.bloomScale * lensBloomMult;
    const u = filmicPass.uniforms;

    u.uSharpness.value = visual.sharpness;
    u.uLocalAoStrength.value = visual.ssaoQuality === 'high' ? 0.34 : 0.16;
    u.uMidLift.value = Math.max(0.84, Math.min(1.12, 0.96 + sdrGammaOffset));
    u.uShadowLift.value = 0.012;
    u.uSaturation.value = visual.hdrSaturation / 100;

    if (activePreset === 'night') {
      // Night: readable shadow detail + crisp popping headlights & floodlights
      bloomPass.strength = customBloomOverride ?? 0.34 * scale;
      bloomPass.radius = 0.50;
      bloomPass.threshold = 0.90;
      u.uExposure.value = (customExposureOverride ?? 1.14) * hdrPaperWhiteScale;
      u.uContrast.value = 1.05;
      u.uVignette.value = 0.14;
      (u.uWarmHighlights.value as THREE.Color).setRGB(1.02, 1.01, 0.99);
      (u.uCoolShadows.value as THREE.Color).setRGB(0.93, 0.96, 1.05);
      (u.uSunColor.value as THREE.Color).setRGB(0.75, 0.88, 1.0);
    } else if (activePreset === 'golden') {
      // Golden hour: Medium Lens Effects keeps sunset glow rich without washing out road contrast
      bloomPass.strength = customBloomOverride ?? 0.20 * scale;
      bloomPass.radius = 0.42;
      bloomPass.threshold = 1.08;
      u.uExposure.value = (customExposureOverride ?? 1.05) * hdrPaperWhiteScale;
      u.uContrast.value = 1.05;
      u.uVignette.value = 0.12;
      (u.uWarmHighlights.value as THREE.Color).setRGB(1.05, 1.01, 0.93);
      (u.uCoolShadows.value as THREE.Color).setRGB(0.94, 0.97, 1.05);
      (u.uSunColor.value as THREE.Color).setRGB(1.0, 0.78, 0.46);
    } else if (activePreset === 'desert') {
      // Desert midday: 150-nit Paper White prevents chalky sand & keeps rich sky cloud texture
      bloomPass.strength = customBloomOverride ?? 0.14 * scale;
      bloomPass.radius = 0.36;
      bloomPass.threshold = 1.12;
      u.uExposure.value = (customExposureOverride ?? 0.88) * hdrPaperWhiteScale;
      u.uContrast.value = 1.05;
      u.uVignette.value = 0.10;
      (u.uWarmHighlights.value as THREE.Color).setRGB(1.03, 1.01, 0.96);
      (u.uCoolShadows.value as THREE.Color).setRGB(0.95, 0.98, 1.04);
      (u.uSunColor.value as THREE.Color).setRGB(1.0, 0.92, 0.76);
    } else if (activePreset === 'coastal') {
      bloomPass.strength = customBloomOverride ?? 0.15 * scale;
      bloomPass.radius = 0.38;
      bloomPass.threshold = 1.10;
      u.uExposure.value = (customExposureOverride ?? 0.88) * hdrPaperWhiteScale;
      u.uContrast.value = 1.05;
      u.uVignette.value = 0.10;
      (u.uWarmHighlights.value as THREE.Color).setRGB(1.03, 1.01, 0.97);
      (u.uCoolShadows.value as THREE.Color).setRGB(0.94, 0.98, 1.05);
      (u.uSunColor.value as THREE.Color).setRGB(1.0, 0.93, 0.78);
    } else {
      // Afternoon: balanced 0.88 ACES Filmic exposure preventing blown-out white cars & barriers
      bloomPass.strength = customBloomOverride ?? 0.14 * scale;
      bloomPass.radius = 0.38;
      bloomPass.threshold = 1.10;
      u.uExposure.value = (customExposureOverride ?? 0.88) * hdrPaperWhiteScale;
      u.uContrast.value = 1.05;
      u.uVignette.value = 0.10;
      (u.uWarmHighlights.value as THREE.Color).setRGB(1.03, 1.01, 0.97);
      (u.uCoolShadows.value as THREE.Color).setRGB(0.95, 0.98, 1.04);
      (u.uSunColor.value as THREE.Color).setRGB(1.0, 0.91, 0.74);
    }
  };

  const updateTexelSize = () => {
    if (!filmicPass) return;
    const rtW = Math.max(1, Math.floor(width * dpr));
    const rtH = Math.max(1, Math.floor(height * dpr));
    (filmicPass.uniforms.uTexelSize.value as THREE.Vector2).set(1 / rtW, 1 / rtH);
    filmicPass.uniforms.uAspect.value = width / Math.max(1, height);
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
    if (filmicPass) {
      filmicPass.dispose();
      filmicPass = null;
    }
    if (smaaPass) {
      smaaPass.dispose();
      smaaPass = null;
    }
  };

  const rebuild = () => {
    teardown();
    const cfg = GRAPHICS_PRESETS[quality];
    // Mobile guardrail: bypass heavy multi-pass EffectComposer / bloom so mid-range mobile GPUs stay locked at 60 FPS
    if (!cfg.postProcessing || isMobile) return;

    const rtW = Math.max(1, Math.floor(width * dpr));
    const rtH = Math.max(1, Math.floor(height * dpr));
    const isWebGL2 = renderer.capabilities.isWebGL2;
    const maxSamples = isWebGL2 ? renderer.capabilities.maxSamples : 0;
    const desiredSamples = isMobile ? cfg.mobileMsaaSamples : cfg.msaaSamples;
    // On HiDPI screens (dpr >= 1.5), 4x MSAA is visually indistinguishable from 8x while halving GPU fill-rate & resolve VRAM
    const hiDpiCapped = dpr >= 1.5 ? Math.min(4, desiredSamples) : desiredSamples;
    const samples = isWebGL2 ? Math.min(hiDpiCapped, maxSamples) : 0;

    renderTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: THREE.HalfFloatType,
      samples,
    });

    composer = new EffectComposer(renderer, renderTarget);
    composer.setPixelRatio(dpr);
    composer.setSize(width, height);

    const renderPass = new RenderPass(scene, camera);
    const bloomScale = cfg.bloomResolutionScale || 0.5;
    const bloomW = Math.max(1, Math.floor(width * bloomScale));
    const bloomH = Math.max(1, Math.floor(height * bloomScale));
    bloomPass = new UnrealBloomPass(new THREE.Vector2(bloomW, bloomH), 0.16, 0.38, 1.10);
    filmicPass = new ShaderPass(createForzaFilmicShader(isMobile));

    composer.addPass(renderPass);
    composer.addPass(bloomPass);
    composer.addPass(filmicPass);

    // Add crisp SMAA subpixel antialiasing when WebGL2 MSAA render targets are unavailable (e.g. samples == 0)
    if (samples === 0) {
      smaaPass = new SMAAPass();
      composer.addPass(smaaPass);
    }

    updateTexelSize();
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
        const cfg = GRAPHICS_PRESETS[quality];
        const bloomScale = cfg.bloomResolutionScale || 0.5;
        composer.setPixelRatio(dpr);
        composer.setSize(width, height);
        bloomPass?.resolution.set(
          Math.max(1, Math.floor(width * bloomScale)),
          Math.max(1, Math.floor(height * bloomScale))
        );
        updateTexelSize();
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
    setTuningOverrides: (overrides: Partial<GraphicsTuningOverrides>) => {
      if (overrides.exposure !== undefined) {
        customExposureOverride = overrides.exposure;
      }
      if (overrides.bloomIntensity !== undefined) {
        customBloomOverride = overrides.bloomIntensity;
      }
      applyPresetParams();
    },
    update: (
      speedRatio: number,
      boostActive: boolean,
      trauma: number,
      sunScreenX = 0.5,
      sunScreenY = 0.78,
      sunGlareStrength = 0,
      elapsedSec = 0
    ) => {
      if (!filmicPass) return;
      const cfg = GRAPHICS_PRESETS[quality];
      const u = filmicPass.uniforms;

      u.uTime.value = elapsedSec;
      const targetHaze =
        activePreset === 'desert'
          ? 0.85
          : activePreset === 'golden'
          ? 0.45
          : activePreset === 'night'
          ? 0.0
          : 0.24;
      const curHaze = u.uHeatHaze.value as number;
      u.uHeatHaze.value = curHaze + (targetHaze - curHaze) * 0.1;

      // Subtle optical chromatic split only on hard impacts or ERS boost (zero blur during normal driving)
      const boostChrom = boostActive ? 0.0018 : 0;
      const hitChrom = trauma * trauma * 0.0085;
      const targetChrom = Math.min(0.011, boostChrom + hitChrom);
      const curChrom = u.uChromatic.value as number;
      u.uChromatic.value = curChrom + (targetChrom - curChrom) * 0.16;

      // Motion Blur: Off (0) for razor-sharp braking points, or Short (subtle peripheral-only <= 0.009)
      const targetBlur =
        cfg.radialMotionBlur && visual.motionBlur === 'short'
          ? Math.min(
              0.009,
              Math.max(0, (speedRatio - 0.55) / 0.45) * 0.006 + (boostActive ? 0.003 : 0)
            )
          : 0;
      const curBlur = u.uMotionBlur.value as number;
      u.uMotionBlur.value = curBlur + (targetBlur - curBlur) * 0.16;

      // Medium Lens Effects: restrained sun lens glare so road contrast stays clean into sunset
      const glareTarget =
        cfg.sunLensGlare && activePreset !== 'night'
          ? Math.max(0, Math.min(1, sunGlareStrength)) *
            (activePreset === 'golden' ? 0.28 : 0.18) *
            lensGlareMult
          : 0;
      const curGlare = u.uSunGlare.value as number;
      u.uSunGlare.value = curGlare + (glareTarget - curGlare) * 0.15;
      (u.uSunScreenPos.value as THREE.Vector2).set(sunScreenX, sunScreenY);
    },
    dispose: teardown,
  };
}
