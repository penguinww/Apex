import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CarLivery } from './liveries';
import type { TireCompound } from './physics';
import {
  buildRealisticCockpitInterior,
  type CockpitOledTelemetry,
} from './cockpitInterior';
import {
  createExhaustFlameMaterial,
  enhanceAutomotivePaintMaterial,
  enhanceCarbonWeaveMaterial,
} from './shaders';
import type { ProceduralTextureSet } from './textures';

export type CarSeries = 'f4' | 'f3' | 'f2' | 'f1';

export interface CarSeriesSpec {
  id: CarSeries;
  label: string;
  title: string;
  specs: string;
  bodyScale: [number, number, number];
  wheelTrackScale: number;
  wheelScale: [number, number, number];
  hasHalo: boolean;
  hasDrs: boolean;
  aeroKitName: string;
}

export const CAR_SERIES_SPECS: Record<CarSeries, CarSeriesSpec> = {
  f4: {
    id: 'f4',
    label: 'F4',
    title: 'Formula 4 (Tatuus F4)',
    specs: '180 hp · 6-Speed · Narrow 13" Tyres · Open Roll Hoop',
    bodyScale: [0.76, 0.85, 0.77],
    wheelTrackScale: 0.78,
    wheelScale: [0.70, 0.82, 0.82],
    hasHalo: false,
    hasDrs: false,
    aeroKitName: 'AeroKit_F4',
  },
  f3: {
    id: 'f3',
    label: 'F3',
    title: 'Formula 3 (Dallara F3)',
    specs: '380 hp NA V6 · 6-Speed · Overhead Airbox · Halo + DRS',
    bodyScale: [0.84, 0.91, 0.86],
    wheelTrackScale: 0.85,
    wheelScale: [0.80, 0.88, 0.88],
    hasHalo: true,
    hasDrs: true,
    aeroKitName: 'AeroKit_F3',
  },
  f2: {
    id: 'f2',
    label: 'F2',
    title: 'Formula 2 (Dallara F2)',
    specs: '620 hp Turbo V6 · 6-Speed · Crescent Wing · Halo + DRS',
    bodyScale: [0.92, 0.96, 0.93],
    wheelTrackScale: 0.92,
    wheelScale: [0.91, 0.94, 0.94],
    hasHalo: true,
    hasDrs: true,
    aeroKitName: 'AeroKit_F2',
  },
  f1: {
    id: 'f1',
    label: 'F1',
    title: 'Formula 1 (2026)',
    specs: '~1000 hp Hybrid · 8-Speed · Ground Effect · Active Aero',
    bodyScale: [1.0, 1.0, 1.0],
    wheelTrackScale: 1.0,
    wheelScale: [1.0, 1.0, 1.0],
    hasHalo: true,
    hasDrs: true,
    aeroKitName: 'AeroKit_F1',
  },
};

export const CAR_SERIES_LIST: CarSeriesSpec[] = [
  CAR_SERIES_SPECS.f4,
  CAR_SERIES_SPECS.f3,
  CAR_SERIES_SPECS.f2,
  CAR_SERIES_SPECS.f1,
];

const TIRE_COMPOUND_RING_HEX: Record<TireCompound, number> = {
  soft: 0xef4444,
  medium: 0xfacc15,
  hard: 0xf8fafc,
  inter: 0x22c55e,
  wet: 0x0ea5e9,
};

export interface WheelRig {
  steerPivot: THREE.Object3D;
  spinNode: THREE.Object3D;
  isFront: boolean;
  baseY: number;
  radius: number;
  phase: number;
}

export type SteeringWheelTelemetry = CockpitOledTelemetry;

export interface CarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: WheelRig[];
  rearFlap: THREE.Object3D | null;
  frontWing: THREE.Object3D | null;
  driverHead: THREE.Object3D | null;
  steeringWheel: THREE.Object3D | null;
  rpmLedMats: THREE.MeshStandardMaterial[];
  rainLightMat: THREE.MeshStandardMaterial | null;
  brakeGlowMat: THREE.MeshStandardMaterial | null;
  exhaustGlowMat: THREE.MeshStandardMaterial | null;
  exhaustFlameMesh: THREE.Mesh | null;
  exhaustFlameMat: THREE.MeshBasicMaterial | THREE.ShaderMaterial | null;
  vortexGroup: THREE.Group | null;
  vortexMat: THREE.MeshBasicMaterial | null;
  tireStripeMat: THREE.MeshStandardMaterial | null;
  tireSidewallMat: THREE.MeshStandardMaterial | null;
  sponsorDecalMat: THREE.MeshStandardMaterial | null;
  numberPlateMat: THREE.MeshStandardMaterial | null;
  caliperMat: THREE.MeshStandardMaterial | null;
  bodyMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | null;
  secondaryMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | null;
  accentMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | null;
  markingMat: THREE.MeshStandardMaterial | null;
  shadowDisc: THREE.Mesh;
  series: CarSeries;
  isRealModel: boolean;
  setCastShadow: (enabled: boolean) => void;
  setLodLevel: (level: 0 | 1 | 2) => void;
  setCockpitView: (inCockpit: boolean, transparentHalo?: boolean) => void;
  setMirrorTexture: (tex: THREE.Texture | null) => void;
  updateSteeringWheelOled: (telemetry: SteeringWheelTelemetry, dt?: number, elapsed?: number) => void;
  dispose: () => void;
}

function hexToCss(hex: number): string {
  return `#${(hex & 0xffffff).toString(16).padStart(6, '0')}`;
}

interface LiveryDecalTexturePair {
  sponsorTex: THREE.CanvasTexture;
  numberTex: THREE.CanvasTexture;
}

const liveryDecalCache = new Map<string, LiveryDecalTexturePair>();
const tireSidewallCache = new Map<TireCompound, THREE.CanvasTexture>();

function getLiveryDecalTextures(livery: CarLivery): LiveryDecalTexturePair | null {
  if (typeof document === 'undefined') return null;
  const cached = liveryDecalCache.get(livery.id);
  if (cached) return cached;

  // 1. Sidepod / Rear-Wing Sponsor Decal Banner (512x128)
  const sc = document.createElement('canvas');
  sc.width = 512;
  sc.height = 128;
  const sctx = sc.getContext('2d');
  if (sctx) {
    sctx.fillStyle = hexToCss(livery.bodyColor);
    sctx.fillRect(0, 0, 512, 128);
    // Racing speed slash + accent trim strip
    sctx.fillStyle = hexToCss(livery.secondaryColor);
    sctx.beginPath();
    sctx.moveTo(0, 0);
    sctx.lineTo(92, 0);
    sctx.lineTo(54, 128);
    sctx.lineTo(0, 128);
    sctx.closePath();
    sctx.fill();
    sctx.fillStyle = hexToCss(livery.accentColor);
    sctx.fillRect(0, 112, 512, 16);
    sctx.beginPath();
    sctx.moveTo(92, 0);
    sctx.lineTo(106, 0);
    sctx.lineTo(68, 128);
    sctx.lineTo(54, 128);
    sctx.closePath();
    sctx.fill();

    // High-contrast wordmark legibility check (dark body -> white text, light body -> dark text)
    const r = (livery.bodyColor >> 16) & 0xff;
    const g = (livery.bodyColor >> 8) & 0xff;
    const b = livery.bodyColor & 0xff;
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    sctx.fillStyle = luma > 158 ? '#0d1117' : '#f8fafc';
    sctx.font = 'italic 900 44px system-ui, -apple-system, sans-serif';
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';
    sctx.fillText(livery.sponsorWordmark || livery.teamName.toUpperCase(), 292, 58);

    // Subtle FIA nose/sidepod technical stencil
    sctx.fillStyle = hexToCss(livery.accentColor);
    sctx.font = 'bold 28px ui-monospace, SFMono-Regular, monospace';
    sctx.fillText(`#${livery.carNumber}`, 44, 58);
  }
  const sponsorTex = new THREE.CanvasTexture(sc);
  sponsorTex.colorSpace = THREE.SRGBColorSpace;
  sponsorTex.anisotropy = 8;

  // 2. Engine-Cover Shark-Fin & Nose Racing Number Plate (256x256)
  const nc = document.createElement('canvas');
  nc.width = 256;
  nc.height = 256;
  const nctx = nc.getContext('2d');
  if (nctx) {
    nctx.fillStyle = hexToCss(livery.secondaryColor);
    nctx.fillRect(0, 0, 256, 256);
    // Diagonal team color stripe
    nctx.fillStyle = hexToCss(livery.bodyColor);
    nctx.beginPath();
    nctx.moveTo(0, 0);
    nctx.lineTo(256, 0);
    nctx.lineTo(256, 86);
    nctx.lineTo(0, 148);
    nctx.closePath();
    nctx.fill();
    nctx.fillStyle = hexToCss(livery.accentColor);
    nctx.fillRect(0, 224, 256, 22);

    // Bold motorsport racing number
    nctx.fillStyle = '#ffffff';
    nctx.strokeStyle = '#090d14';
    nctx.lineWidth = 8;
    nctx.font = 'italic 900 132px system-ui, -apple-system, sans-serif';
    nctx.textAlign = 'center';
    nctx.textBaseline = 'middle';
    const numStr = String(livery.carNumber);
    nctx.strokeText(numStr, 128, 134);
    nctx.fillText(numStr, 128, 134);
  }
  const numberTex = new THREE.CanvasTexture(nc);
  numberTex.colorSpace = THREE.SRGBColorSpace;
  numberTex.anisotropy = 8;

  const pair = { sponsorTex, numberTex };
  liveryDecalCache.set(livery.id, pair);
  return pair;
}

function getTireSidewallTexture(compound: TireCompound): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const cached = tireSidewallCache.get(compound);
  if (cached) return cached;

  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 256);
    const col = hexToCss(TIRE_COMPOUND_RING_HEX[compound] ?? 0xef4444);
    ctx.translate(128, 128);
    // Dual compound sidewall color arcs (Pirelli F1 style)
    ctx.strokeStyle = col;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(0, 0, 102, -0.95, 0.95);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 102, Math.PI - 0.95, Math.PI + 0.95);
    ctx.stroke();

    // Inner rim highlight ring
    ctx.strokeStyle = 'rgba(220,232,248,0.22)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 68, 0, Math.PI * 2);
    ctx.stroke();

    // Crisp sidewall lettering ("CINTURATO" for Inter/Wet, "P ZERO" for dry slicks)
    const isWet = compound === 'inter' || compound === 'wet';
    ctx.fillStyle = col;
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isWet ? 'CINTURATO' : 'P ZERO', 0, -86);
    ctx.save();
    ctx.rotate(Math.PI);
    ctx.fillText(compound === 'inter' ? 'INTER' : compound === 'wet' ? 'FULL WET' : 'APEX F1', 0, -86);
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tireSidewallCache.set(compound, tex);
  return tex;
}

function resolveFinishParams(finish: CarLivery['finish']) {
  if (finish === 'matte') {
    return { roughness: 0.44, metalness: 0.14, clearcoat: 0.18, clearcoatRoughness: 0.36 };
  }
  if (finish === 'satin') {
    return { roughness: 0.31, metalness: 0.24, clearcoat: 0.52, clearcoatRoughness: 0.22 };
  }
  if (finish === 'metallic') {
    return { roughness: 0.19, metalness: 0.54, clearcoat: 0.96, clearcoatRoughness: 0.09 };
  }
  // gloss
  return { roughness: 0.17, metalness: 0.22, clearcoat: 1.0, clearcoatRoughness: 0.08 };
}

/**
 * Shared immutable geometries and PBR materials reused across all 23 cars in the grid.
 * Cuts GPU shader program binds and geometry/material VRAM by >80% with zero visual change.
 */
interface SharedCarResources {
  // Immutable PBR materials shared across every car
  carbonMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial;
  tireMat: THREE.MeshStandardMaterial;
  rimMat: THREE.MeshStandardMaterial;
  metalMat: THREE.MeshStandardMaterial;
  glassMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial;
  interiorMat: THREE.MeshStandardMaterial;
  visorMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial;
  rollHoopMat: THREE.MeshStandardMaterial;
  tcamYellowMat: THREE.MeshStandardMaterial;
  mirrorGlassMat: THREE.MeshStandardMaterial;
  wheelCoverMat: THREE.MeshStandardMaterial;
  steeringLcdMat: THREE.MeshStandardMaterial;
  shadowMat: THREE.MeshBasicMaterial;

  // Shared component geometries
  rotorGeo: THREE.CylinderGeometry;
  caliperGeo: THREE.BoxGeometry;
  wheelCoverGeo: THREE.CylinderGeometry;
  sidewallDiscGeo: THREE.RingGeometry;
  brakeDuctGeo: THREE.BoxGeometry;
  stripeGeo: THREE.TorusGeometry;
  rainLightGeo: THREE.BoxGeometry;
  exhaustGeo: THREE.CylinderGeometry;
  flameGeo: THREE.ConeGeometry;
  vortexGeo: THREE.CylinderGeometry;
  helmetShellGeo: THREE.SphereGeometry;
  helmetVisorGeo: THREE.CylinderGeometry;
  helmetStripeGeo: THREE.BoxGeometry;
  driverTorsoGeo: THREE.BoxGeometry;
  hansCollarGeo: THREE.TorusGeometry;
  steerBodyGeo: THREE.BoxGeometry;
  steerGripGeo: THREE.CylinderGeometry;
  steerLcdGeo: THREE.PlaneGeometry;
  steerLedGeo: THREE.BoxGeometry;
  mirrorStalkGeo: THREE.BoxGeometry;
  mirrorHousingGeo: THREE.BoxGeometry;
  mirrorLensGeo: THREE.PlaneGeometry;
  diffuserStrakeGeo: THREE.BoxGeometry;
  sponsorPlateGeo: THREE.PlaneGeometry;
  rearWingBannerGeo: THREE.PlaneGeometry;
  numberPlateGeo: THREE.PlaneGeometry;
  shadowGeos: Record<CarSeries, THREE.PlaneGeometry>;

  // Series-specific aero kit geometries
  f4HoopGeo: THREE.TorusGeometry;
  f4StrutGeo: THREE.CylinderGeometry;
  f4EndplateGeo: THREE.BoxGeometry;
  f3AirboxGeo: THREE.ConeGeometry;
  f3SharkFinGeo: THREE.BoxGeometry;
  f3DrsPodGeo: THREE.BoxGeometry;
  f3DiveplaneGeo: THREE.BoxGeometry;
  f2GullArchGeo: THREE.TorusGeometry;
  f2SharkFinGeo: THREE.BoxGeometry;
  f2SideStrakeGeo: THREE.BoxGeometry;
  f2DrsPodGeo: THREE.BoxGeometry;
  f1WheelBrowGeo: THREE.TorusGeometry;
  f1FloorFenceGeo: THREE.BoxGeometry;
  f1BeamWingGeo: THREE.BoxGeometry;
  f1TcamStemGeo: THREE.BoxGeometry;
  f1TcamBarGeo: THREE.BoxGeometry;
  f1LouverGeo: THREE.BoxGeometry;
  f1BargeFinGeo: THREE.BoxGeometry;
  f1DrsPodGeo: THREE.BoxGeometry;
  f1SwanPylonGeo: THREE.BoxGeometry;
  f1FrontDiveplaneGeo: THREE.BoxGeometry;

  // Fallback sculpted F1 chassis geometries
  fbFloorGeo: THREE.BoxGeometry;
  fbTubGeo: THREE.BoxGeometry;
  fbNoseGeo: THREE.CylinderGeometry;
  fbSidepodGeo: THREE.BoxGeometry;
  fbEngineCoverGeo: THREE.BoxGeometry;
  fbHaloArchGeo: THREE.TorusGeometry;
  fbHaloPillarGeo: THREE.CylinderGeometry;
  fbFrontWingF4Geo: THREE.BoxGeometry;
  fbFrontWingGeo: THREE.BoxGeometry;
  fbFrontFlapGeo: THREE.BoxGeometry;
  fbRearWingF4Geo: THREE.BoxGeometry;
  fbRearWingGeo: THREE.BoxGeometry;
  fbEndplateGeo: THREE.BoxGeometry;
  fbTireGeo: THREE.CylinderGeometry;

  dispose: () => void;
}

let sharedResourcesCache: {
  textures: ProceduralTextureSet;
  isSoftwareGl: boolean;
  res: SharedCarResources;
} | null = null;

function getSharedCarResources(
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean
): SharedCarResources {
  if (
    sharedResourcesCache &&
    sharedResourcesCache.textures === textures &&
    sharedResourcesCache.isSoftwareGl === isSoftwareGl
  ) {
    return sharedResourcesCache.res;
  }
  if (sharedResourcesCache) {
    sharedResourcesCache.res.dispose();
    sharedResourcesCache = null;
  }

  const carbonMat = isSoftwareGl
    ? new THREE.MeshStandardMaterial({
        name: 'carbon',
        color: 0xb8c0cc,
        map: textures.carbonAlbedo,
        bumpMap: textures.carbonBump,
        bumpScale: 0.008,
        roughnessMap: textures.carbonRoughness,
        roughness: 0.56,
        metalness: 0.22,
        envMapIntensity: 0.72,
      })
    : new THREE.MeshPhysicalMaterial({
        name: 'carbon',
        color: 0xc8d2e0,
        map: textures.carbonAlbedo,
        normalMap: textures.carbonNormal,
        normalScale: new THREE.Vector2(1.05, 1.05),
        roughnessMap: textures.carbonRoughness,
        roughness: 0.48,
        metalness: 0.28,
        clearcoat: 0.44,
        clearcoatRoughness: 0.22,
        envMapIntensity: 1.05,
      });
  if (!isSoftwareGl) {
    enhanceCarbonWeaveMaterial(carbonMat);
  }

  const tireMat = new THREE.MeshStandardMaterial({
    name: 'tire',
    color: 0x16181c,
    roughnessMap: textures.tireRoughness,
    roughness: 0.88,
    metalness: 0.03,
    normalMap: isSoftwareGl ? null : textures.tireNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    bumpMap: isSoftwareGl ? textures.tireBump : null,
    bumpScale: 0.015,
    envMapIntensity: 0.36,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    name: 'rim',
    color: 0x2c3340,
    roughness: 0.20,
    metalness: 0.92,
    envMapIntensity: 1.42,
  });

  const metalMat = new THREE.MeshStandardMaterial({
    name: 'metal',
    color: 0xc2ccd8,
    roughness: 0.16,
    metalness: 0.95,
    envMapIntensity: 1.52,
  });

  const glassMat = isSoftwareGl
    ? new THREE.MeshStandardMaterial({
        name: 'glass',
        color: 0x121923,
        roughness: 0.08,
        metalness: 0.45,
        transparent: true,
        opacity: 0.74,
        envMapIntensity: 1.2,
      })
    : new THREE.MeshPhysicalMaterial({
        name: 'glass',
        color: 0x0b1320,
        roughness: 0.06,
        metalness: 0.50,
        clearcoat: 0.85,
        clearcoatRoughness: 0.08,
        iridescence: 0.75,
        iridescenceIOR: 1.38,
        transparent: true,
        opacity: 0.80,
        envMapIntensity: 1.5,
      });

  const interiorMat = new THREE.MeshStandardMaterial({
    name: 'interior',
    color: 0x0e1116,
    roughness: 0.82,
    metalness: 0.04,
  });

  const visorMat = isSoftwareGl
    ? new THREE.MeshStandardMaterial({
        color: 0x090d14,
        emissive: 0x102542,
        emissiveIntensity: 0.35,
        roughness: 0.08,
        metalness: 0.85,
      })
    : new THREE.MeshPhysicalMaterial({
        color: 0x060b14,
        emissive: 0x123258,
        emissiveIntensity: 0.34,
        roughness: 0.05,
        metalness: 0.88,
        clearcoat: 0.9,
        clearcoatRoughness: 0.06,
        iridescence: 0.85,
        iridescenceIOR: 1.44,
        envMapIntensity: 1.6,
      });

  const rollHoopMat = new THREE.MeshStandardMaterial({
    color: 0x1e232c,
    metalness: 0.75,
    roughness: 0.32,
    envMapIntensity: 1.0,
  });

  const tcamYellowMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0x4a2504,
    emissiveIntensity: 0.28,
    roughness: 0.28,
    metalness: 0.15,
  });

  const mirrorGlassMat = new THREE.MeshStandardMaterial({
    color: 0xdce7f5,
    roughness: 0.04,
    metalness: 0.98,
    envMapIntensity: 1.85,
  });

  const wheelCoverMat = new THREE.MeshStandardMaterial({
    color: 0x181b21,
    roughness: 0.34,
    metalness: 0.42,
    envMapIntensity: 1.05,
  });

  const steeringLcdMat = new THREE.MeshStandardMaterial({
    color: 0x07131e,
    emissive: 0x16a34a,
    emissiveIntensity: 0.85,
    roughness: 0.18,
    metalness: 0.25,
  });

  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadow,
    transparent: true,
    depthWrite: false,
    opacity: 0.78,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const rotorGeo = new THREE.CylinderGeometry(0.175, 0.175, 0.036, 18);
  rotorGeo.rotateZ(Math.PI / 2);

  const caliperGeo = new THREE.BoxGeometry(0.068, 0.13, 0.095);

  // 2022+ 18-inch F1 aerodynamic wheel cover disc tucked flush inside rim
  const wheelCoverGeo = new THREE.CylinderGeometry(0.228, 0.228, 0.024, 18);
  wheelCoverGeo.rotateZ(Math.PI / 2);

  // Flat Pirelli P ZERO compound sidewall ring decal
  const sidewallDiscGeo = new THREE.RingGeometry(0.215, 0.338, 28);
  sidewallDiscGeo.rotateY(Math.PI / 2);

  const brakeDuctGeo = new THREE.BoxGeometry(0.055, 0.24, 0.26);

  const stripeGeo = new THREE.TorusGeometry(0.258, 0.013, 6, 28);
  stripeGeo.rotateY(Math.PI / 2);

  const rainLightGeo = new THREE.BoxGeometry(0.085, 0.115, 0.045);

  const exhaustGeo = new THREE.CylinderGeometry(0.058, 0.064, 0.14, 12);
  exhaustGeo.rotateX(Math.PI / 2);

  const flameGeo = new THREE.ConeGeometry(0.055, 0.42, 10, 1, true);
  flameGeo.rotateX(-Math.PI / 2);
  flameGeo.translate(0, 0, -0.21);

  const vortexGeo = new THREE.CylinderGeometry(0.008, 0.048, 2.35, 8, 1, true);
  vortexGeo.rotateX(Math.PI / 2);
  vortexGeo.translate(0, 0, -1.18);

  const helmetShellGeo = new THREE.SphereGeometry(0.135, 16, 14);
  const helmetVisorGeo = new THREE.CylinderGeometry(0.129, 0.129, 0.066, 14, 1, false, -0.85, 1.7);
  const helmetStripeGeo = new THREE.BoxGeometry(0.044, 0.145, 0.24);
  const driverTorsoGeo = new THREE.BoxGeometry(0.36, 0.22, 0.26);
  const hansCollarGeo = new THREE.TorusGeometry(0.155, 0.026, 6, 14, Math.PI * 1.15);
  hansCollarGeo.rotateX(Math.PI / 2);

  // Sculpted F1 butterfly steering wheel (visible from T-Cam!)
  const steerBodyGeo = new THREE.BoxGeometry(0.27, 0.14, 0.032);
  const steerGripGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.155, 8);
  const steerLcdGeo = new THREE.PlaneGeometry(0.115, 0.058);
  const steerLedGeo = new THREE.BoxGeometry(0.018, 0.012, 0.012);

  // Aerodynamic twin wing mirrors + wide cockpit-visible glass lenses
  const mirrorStalkGeo = new THREE.BoxGeometry(0.24, 0.024, 0.068);
  const mirrorHousingGeo = new THREE.BoxGeometry(0.185, 0.082, 0.13);
  const mirrorLensGeo = new THREE.PlaneGeometry(0.16, 0.064);

  // Underfloor rear Venturi diffuser strake fins
  const diffuserStrakeGeo = new THREE.BoxGeometry(0.024, 0.20, 0.56);

  // Procedural livery decal plates (sidepod wordmark, rear wing billboard, engine-cover shark-fin number)
  const sponsorPlateGeo = new THREE.PlaneGeometry(1.16, 0.29);
  const rearWingBannerGeo = new THREE.PlaneGeometry(0.98, 0.24);
  const numberPlateGeo = new THREE.PlaneGeometry(0.38, 0.32);

  const makeShadowGeo = (s: CarSeries) => {
    const sp = CAR_SERIES_SPECS[s];
    const g = new THREE.PlaneGeometry(2.45 * sp.bodyScale[0], 5.45 * sp.bodyScale[2]);
    g.rotateX(-Math.PI / 2);
    return g;
  };
  const shadowGeos: Record<CarSeries, THREE.PlaneGeometry> = {
    f4: makeShadowGeo('f4'),
    f3: makeShadowGeo('f3'),
    f2: makeShadowGeo('f2'),
    f1: makeShadowGeo('f1'),
  };

  // Distinct F4 / F3 / F2 / F1 aero geometries (created once, shared by all cars)
  const f4HoopGeo = new THREE.TorusGeometry(0.19, 0.032, 8, 18, Math.PI);
  const f4StrutGeo = new THREE.CylinderGeometry(0.018, 0.022, 0.62, 6);
  const f4EndplateGeo = new THREE.BoxGeometry(0.035, 0.56, 0.44);

  const f3AirboxGeo = new THREE.ConeGeometry(0.17, 0.42, 3);
  f3AirboxGeo.rotateX(-Math.PI / 2);
  const f3SharkFinGeo = new THREE.BoxGeometry(0.028, 0.34, 1.12);
  const f3DrsPodGeo = new THREE.BoxGeometry(0.08, 0.24, 0.22);
  const f3DiveplaneGeo = new THREE.BoxGeometry(0.06, 0.11, 0.34);

  // F2 iconic curved crescent/gull-wing rear endplate arches + prominent shark fin
  const f2GullArchGeo = new THREE.TorusGeometry(0.24, 0.032, 8, 16, Math.PI * 0.72);
  const f2SharkFinGeo = new THREE.BoxGeometry(0.032, 0.42, 1.32);
  const f2SideStrakeGeo = new THREE.BoxGeometry(0.12, 0.055, 0.96);
  const f2DrsPodGeo = new THREE.BoxGeometry(0.10, 0.28, 0.26);

  // F1 2022-2026 ground-effect aero package: wheel aero brows, floor edge fences, rear beam wing,
  // swan-neck DRS actuator & pylon, T-Cam, cooling louvers, bargeboard fins, front wing diveplanes
  const f1WheelBrowGeo = new THREE.TorusGeometry(0.39, 0.024, 6, 16, Math.PI * 0.62);
  f1WheelBrowGeo.rotateY(Math.PI / 2);
  const f1FloorFenceGeo = new THREE.BoxGeometry(0.04, 0.14, 2.45);
  const f1BeamWingGeo = new THREE.BoxGeometry(1.16, 0.055, 0.26);
  const f1TcamStemGeo = new THREE.BoxGeometry(0.045, 0.15, 0.11);
  const f1TcamBarGeo = new THREE.BoxGeometry(0.30, 0.048, 0.085);
  const f1LouverGeo = new THREE.BoxGeometry(0.22, 0.025, 0.78);
  const f1BargeFinGeo = new THREE.BoxGeometry(0.035, 0.24, 0.62);
  const f1DrsPodGeo = new THREE.BoxGeometry(0.085, 0.25, 0.24);
  const f1SwanPylonGeo = new THREE.BoxGeometry(0.032, 0.42, 0.22);
  const f1FrontDiveplaneGeo = new THREE.BoxGeometry(0.055, 0.10, 0.36);

  // Sculpted Fallback F1 geometries (tapered nosecone, Halo arch, undercut sidepods, multi-element wings)
  const fbFloorGeo = new THREE.BoxGeometry(1.78, 0.07, 4.65);
  const fbTubGeo = new THREE.BoxGeometry(0.68, 0.44, 2.65);
  const fbNoseGeo = new THREE.CylinderGeometry(0.13, 0.29, 1.72, 10);
  fbNoseGeo.rotateX(Math.PI / 2);
  const fbSidepodGeo = new THREE.BoxGeometry(0.46, 0.34, 1.85);
  const fbEngineCoverGeo = new THREE.BoxGeometry(0.24, 0.34, 1.55);
  const fbHaloArchGeo = new THREE.TorusGeometry(0.32, 0.032, 8, 20, Math.PI);
  fbHaloArchGeo.rotateX(Math.PI / 2);
  const fbHaloPillarGeo = new THREE.CylinderGeometry(0.026, 0.034, 0.36, 8);
  const fbFrontWingF4Geo = new THREE.BoxGeometry(1.48, 0.06, 0.46);
  const fbFrontWingGeo = new THREE.BoxGeometry(1.92, 0.055, 0.48);
  const fbFrontFlapGeo = new THREE.BoxGeometry(1.82, 0.04, 0.22);
  const fbRearWingF4Geo = new THREE.BoxGeometry(0.84, 0.08, 0.34);
  const fbRearWingGeo = new THREE.BoxGeometry(1.08, 0.075, 0.36);
  const fbEndplateGeo = new THREE.BoxGeometry(0.04, 0.48, 0.52);
  const fbTireGeo = new THREE.CylinderGeometry(0.355, 0.355, 0.34, 18);
  fbTireGeo.rotateZ(Math.PI / 2);

  const res: SharedCarResources = {
    carbonMat,
    tireMat,
    rimMat,
    metalMat,
    glassMat,
    interiorMat,
    visorMat,
    rollHoopMat,
    tcamYellowMat,
    mirrorGlassMat,
    wheelCoverMat,
    steeringLcdMat,
    shadowMat,
    rotorGeo,
    caliperGeo,
    wheelCoverGeo,
    sidewallDiscGeo,
    brakeDuctGeo,
    stripeGeo,
    rainLightGeo,
    exhaustGeo,
    flameGeo,
    vortexGeo,
    helmetShellGeo,
    helmetVisorGeo,
    helmetStripeGeo,
    driverTorsoGeo,
    hansCollarGeo,
    steerBodyGeo,
    steerGripGeo,
    steerLcdGeo,
    steerLedGeo,
    mirrorStalkGeo,
    mirrorHousingGeo,
    mirrorLensGeo,
    diffuserStrakeGeo,
    sponsorPlateGeo,
    rearWingBannerGeo,
    numberPlateGeo,
    shadowGeos,
    f4HoopGeo,
    f4StrutGeo,
    f4EndplateGeo,
    f3AirboxGeo,
    f3SharkFinGeo,
    f3DrsPodGeo,
    f3DiveplaneGeo,
    f2GullArchGeo,
    f2SharkFinGeo,
    f2SideStrakeGeo,
    f2DrsPodGeo,
    f1WheelBrowGeo,
    f1FloorFenceGeo,
    f1BeamWingGeo,
    f1TcamStemGeo,
    f1TcamBarGeo,
    f1LouverGeo,
    f1BargeFinGeo,
    f1DrsPodGeo,
    f1SwanPylonGeo,
    f1FrontDiveplaneGeo,
    fbFloorGeo,
    fbTubGeo,
    fbNoseGeo,
    fbSidepodGeo,
    fbEngineCoverGeo,
    fbHaloArchGeo,
    fbHaloPillarGeo,
    fbFrontWingF4Geo,
    fbFrontWingGeo,
    fbFrontFlapGeo,
    fbRearWingF4Geo,
    fbRearWingGeo,
    fbEndplateGeo,
    fbTireGeo,
    dispose: () => {
      [
        carbonMat,
        tireMat,
        rimMat,
        metalMat,
        glassMat,
        interiorMat,
        visorMat,
        rollHoopMat,
        tcamYellowMat,
        mirrorGlassMat,
        wheelCoverMat,
        steeringLcdMat,
        shadowMat,
      ].forEach((m) => m.dispose());
      [
        rotorGeo,
        caliperGeo,
        wheelCoverGeo,
        sidewallDiscGeo,
        brakeDuctGeo,
        stripeGeo,
        rainLightGeo,
        exhaustGeo,
        flameGeo,
        vortexGeo,
        helmetShellGeo,
        helmetVisorGeo,
        helmetStripeGeo,
        driverTorsoGeo,
        hansCollarGeo,
        steerBodyGeo,
        steerGripGeo,
        steerLcdGeo,
        steerLedGeo,
        mirrorStalkGeo,
        mirrorHousingGeo,
        mirrorLensGeo,
        diffuserStrakeGeo,
        sponsorPlateGeo,
        rearWingBannerGeo,
        numberPlateGeo,
        shadowGeos.f4,
        shadowGeos.f3,
        shadowGeos.f2,
        shadowGeos.f1,
        f4HoopGeo,
        f4StrutGeo,
        f4EndplateGeo,
        f3AirboxGeo,
        f3SharkFinGeo,
        f3DrsPodGeo,
        f3DiveplaneGeo,
        f2GullArchGeo,
        f2SharkFinGeo,
        f2SideStrakeGeo,
        f2DrsPodGeo,
        f1WheelBrowGeo,
        f1FloorFenceGeo,
        f1BeamWingGeo,
        f1TcamStemGeo,
        f1TcamBarGeo,
        f1LouverGeo,
        f1BargeFinGeo,
        f1DrsPodGeo,
        f1SwanPylonGeo,
        f1FrontDiveplaneGeo,
        fbFloorGeo,
        fbTubGeo,
        fbNoseGeo,
        fbSidepodGeo,
        fbEngineCoverGeo,
        fbHaloArchGeo,
        fbHaloPillarGeo,
        fbFrontWingF4Geo,
        fbFrontWingGeo,
        fbFrontFlapGeo,
        fbRearWingF4Geo,
        fbRearWingGeo,
        fbEndplateGeo,
        fbTireGeo,
      ].forEach((g) => g.dispose());
    },
  };

  sharedResourcesCache = { textures, isSoftwareGl, res };
  return res;
}

export function disposeSharedCarResources(): void {
  if (sharedResourcesCache) {
    sharedResourcesCache.res.dispose();
    sharedResourcesCache = null;
  }
  liveryDecalCache.forEach((p) => {
    p.sponsorTex.dispose();
    p.numberTex.dispose();
  });
  liveryDecalCache.clear();
  tireSidewallCache.forEach((t) => t.dispose());
  tireSidewallCache.clear();
}

let cachedTemplatePromise: Promise<THREE.Group | null> | null = null;

/**
 * Computes the imported GLB model's Box3 bounding box, auto-scales and centers it
 * to match the car collider dimensions (~5.1m length) if outside expected bounds,
 * and grounds the wheel bottoms to y = 0.
 */
export function normalizeAndGroundCarTemplate(scene: THREE.Group): THREE.Group {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  if (box.isEmpty()) return scene;

  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  // Target F1 collider length is ~5.0m..5.6m along Z; auto-scale if imported model uses different units
  const maxSpan = Math.max(size.x, size.y, size.z);
  if (maxSpan > 0.01 && (maxSpan < 3.8 || maxSpan > 6.8)) {
    const scaleFactor = 5.2 / maxSpan;
    scene.scale.multiplyScalar(scaleFactor);
    scene.updateMatrixWorld(true);
    box.setFromObject(scene);
    box.getCenter(center);
  }

  // Center X laterally and ground wheel bottoms cleanly to y = 0
  if (Math.abs(center.x) > 0.05 || Math.abs(box.min.y) > 0.025) {
    scene.position.x -= center.x;
    scene.position.y -= box.min.y;
    scene.updateMatrixWorld(true);
  }
  return scene;
}

export function preloadF1CarModel(): Promise<THREE.Group | null> {
  if (cachedTemplatePromise) return cachedTemplatePromise;
  const loader = new GLTFLoader();
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('/draco/');
  loader.setDRACOLoader(dracoLoader);

  cachedTemplatePromise = new Promise((resolve) => {
    loader.load(
      '/models/f1_car.glb',
      (gltf) => {
        dracoLoader.dispose();
        resolve(normalizeAndGroundCarTemplate(gltf.scene));
      },
      undefined,
      (err) => {
        dracoLoader.dispose();
        console.warn('Failed to load /models/f1_car.glb, falling back:', err);
        resolve(null);
      }
    );
  });
  return cachedTemplatePromise;
}

function createContactShadowMesh(
  shared: SharedCarResources,
  series: CarSeries
): THREE.Mesh {
  const mesh = new THREE.Mesh(shared.shadowGeos[series], shared.shadowMat);
  mesh.position.set(0, 0.015, 0.05);
  mesh.renderOrder = 2;
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  return mesh;
}

function resolveCarMaterial(
  origMat: THREE.Material,
  livery: CarLivery,
  shared: SharedCarResources,
  isSoftwareGl: boolean,
  useFastMobileMaterial = false
): { mat: THREE.Material; owned: boolean } {
  const name = (origMat.name || '').toLowerCase();
  const useStandardPaint = isSoftwareGl || useFastMobileMaterial;
  const paintFinish = livery.finish ?? 'gloss';
  const fin = resolveFinishParams(paintFinish);

  // Per-car livery materials calibrated to team finish (gloss, metallic, satin, or matte)
  if (name === 'body') {
    const mat = useStandardPaint
      ? new THREE.MeshStandardMaterial({
          name: 'body',
          color: livery.bodyColor,
          roughness: fin.roughness + 0.04,
          metalness: fin.metalness,
          envMapIntensity: 1.12,
        })
      : new THREE.MeshPhysicalMaterial({
          name: 'body',
          color: livery.bodyColor,
          roughness: fin.roughness,
          metalness: fin.metalness,
          clearcoat: fin.clearcoat,
          clearcoatRoughness: fin.clearcoatRoughness,
          ior: 1.5,
          envMapIntensity: 1.28,
        });
    if (!useStandardPaint) enhanceAutomotivePaintMaterial(mat, paintFinish);
    return { mat, owned: true };
  }

  if (name === 'secondary') {
    const mat = useStandardPaint
      ? new THREE.MeshStandardMaterial({
          name: 'secondary',
          color: livery.secondaryColor,
          roughness: 0.28,
          metalness: 0.18,
          envMapIntensity: 1.05,
        })
      : new THREE.MeshPhysicalMaterial({
          name: 'secondary',
          color: livery.secondaryColor,
          roughness: Math.max(0.22, fin.roughness + 0.04),
          metalness: 0.20,
          clearcoat: Math.min(0.88, fin.clearcoat + 0.15),
          clearcoatRoughness: 0.16,
          ior: 1.5,
          envMapIntensity: 1.15,
        });
    if (!useStandardPaint) enhanceAutomotivePaintMaterial(mat, paintFinish);
    return { mat, owned: true };
  }

  if (name === 'accent') {
    const mat = useStandardPaint
      ? new THREE.MeshStandardMaterial({
          name: 'accent',
          color: livery.accentColor,
          roughness: 0.22,
          metalness: 0.22,
          envMapIntensity: 1.15,
        })
      : new THREE.MeshPhysicalMaterial({
          name: 'accent',
          color: livery.accentColor,
          roughness: 0.20,
          metalness: 0.24,
          clearcoat: 0.94,
          clearcoatRoughness: 0.10,
          ior: 1.5,
          envMapIntensity: 1.30,
        });
    if (!useStandardPaint) enhanceAutomotivePaintMaterial(mat, 'gloss');
    return { mat, owned: true };
  }

  if (name === 'marking') {
    const mat = new THREE.MeshStandardMaterial({
      name: 'marking',
      color: livery.accentColor,
      roughness: 0.28,
      metalness: 0.16,
      envMapIntensity: 1.18,
    });
    return { mat, owned: true };
  }

  // Immutable shared PBR materials (shared across all 23 cars!)
  if (name === 'carbon') return { mat: shared.carbonMat, owned: false };
  if (name === 'tire') return { mat: shared.tireMat, owned: false };
  if (name === 'rim') return { mat: shared.rimMat, owned: false };
  if (name === 'metal') return { mat: shared.metalMat, owned: false };
  if (name === 'glass') return { mat: shared.glassMat, owned: false };
  if (name === 'interior') return { mat: shared.interiorMat, owned: false };

  return { mat: origMat.clone(), owned: true };
}

export function applyLiveryToCarRig(rig: CarRig, livery: CarLivery): void {
  const fin = resolveFinishParams(livery.finish ?? 'gloss');
  if (rig.bodyMat) {
    rig.bodyMat.color.setHex(livery.bodyColor);
    rig.bodyMat.roughness = fin.roughness;
    rig.bodyMat.metalness = fin.metalness;
    if ('clearcoat' in rig.bodyMat) {
      const pm = rig.bodyMat as THREE.MeshPhysicalMaterial;
      pm.clearcoat = fin.clearcoat;
      pm.clearcoatRoughness = fin.clearcoatRoughness;
    }
  }
  if (rig.secondaryMat) rig.secondaryMat.color.setHex(livery.secondaryColor);
  if (rig.accentMat) rig.accentMat.color.setHex(livery.accentColor);
  if (rig.caliperMat) rig.caliperMat.color.setHex(livery.caliperColor ?? livery.accentColor);

  const decals = getLiveryDecalTextures(livery);
  if (decals) {
    if (rig.sponsorDecalMat) {
      rig.sponsorDecalMat.map = decals.sponsorTex;
      rig.sponsorDecalMat.needsUpdate = true;
    }
    if (rig.numberPlateMat) {
      rig.numberPlateMat.map = decals.numberTex;
      rig.numberPlateMat.needsUpdate = true;
    }
  }
}

export function applyTireCompoundToCarRig(rig: CarRig, compound: TireCompound): void {
  const hex = TIRE_COMPOUND_RING_HEX[compound] ?? 0xef4444;
  if (rig.tireStripeMat) {
    rig.tireStripeMat.color.setHex(hex);
    rig.tireStripeMat.emissive.setHex(hex);
  }
  if (rig.markingMat) {
    rig.markingMat.color.setHex(hex);
  }
  if (rig.tireSidewallMat) {
    const tex = getTireSidewallTexture(compound);
    if (tex) {
      rig.tireSidewallMat.map = tex;
      rig.tireSidewallMat.needsUpdate = true;
    }
  }
}

/**
 * Tailors the GLB open-wheeler chassis into authentic F4 / F3 / F2 / F1 visual silhouettes
 * and attaches series-specific shared-geometry aero kits:
 * - Scales child groups around their true geometric centers (compensating for origin-baked GLB nodes)
 *   so wings, nosecones, and diffusers stay locked to their chassis mounts across all 4 series.
 */
function scaleGroupAroundCenter(
  node: THREE.Object3D | undefined,
  sx: number,
  sy: number,
  sz: number,
  cy: number,
  cz: number
): void {
  if (!node) return;
  node.scale.set(sx, sy, sz);
  node.position.set(0, cy * (1 - sy), cz * (1 - sz));
}

function applySeriesSculpting(model: THREE.Group, series: CarSeries): void {
  const spec = CAR_SERIES_SPECS[series];
  model.scale.set(spec.bodyScale[0], spec.bodyScale[1], spec.bodyScale[2]);

  const halo = model.getObjectByName('Halo');
  if (halo) {
    halo.visible = spec.hasHalo;
  }

  const frontFlap = model.getObjectByName('FrontFlap');
  if (frontFlap) {
    frontFlap.visible = series !== 'f4';
  }

  const rearFlap = model.getObjectByName('RearFlap');
  if (rearFlap) {
    rearFlap.visible = spec.hasDrs;
  }

  const diffuser = model.getObjectByName('Diffuser');
  if (series === 'f4') {
    scaleGroupAroundCenter(diffuser, 0.72, 0.52, 0.65, 0.18, -1.98);
    scaleGroupAroundCenter(model.getObjectByName('Nose'), 0.94, 1.04, 0.88, 0.42, 1.71);
    scaleGroupAroundCenter(model.getObjectByName('FrontWing'), 0.78, 0.74, 0.68, 0.16, 2.40);
    scaleGroupAroundCenter(model.getObjectByName('RearWing'), 0.74, 0.84, 0.68, 0.86, -2.09);
    scaleGroupAroundCenter(model.getObjectByName('Sidepods'), 0.70, 0.82, 0.84, 0.40, -0.42);
    scaleGroupAroundCenter(model.getObjectByName('Floor'), 0.72, 1.0, 0.88, 0.12, -0.45);
  } else if (series === 'f3') {
    scaleGroupAroundCenter(diffuser, 0.84, 0.78, 0.85, 0.18, -1.98);
    scaleGroupAroundCenter(model.getObjectByName('Nose'), 0.96, 1.02, 0.94, 0.42, 1.71);
    scaleGroupAroundCenter(model.getObjectByName('FrontWing'), 0.88, 0.86, 0.82, 0.16, 2.40);
    scaleGroupAroundCenter(model.getObjectByName('RearWing'), 0.85, 0.92, 0.82, 0.86, -2.09);
    scaleGroupAroundCenter(model.getObjectByName('Sidepods'), 0.82, 0.88, 0.91, 0.40, -0.42);
    scaleGroupAroundCenter(model.getObjectByName('Floor'), 0.84, 1.0, 0.94, 0.12, -0.45);
  } else if (series === 'f2') {
    scaleGroupAroundCenter(diffuser, 0.92, 0.90, 0.94, 0.18, -1.98);
    scaleGroupAroundCenter(model.getObjectByName('FrontWing'), 0.94, 0.94, 0.91, 0.16, 2.40);
    scaleGroupAroundCenter(model.getObjectByName('RearWing'), 0.91, 0.96, 0.90, 0.86, -2.09);
    scaleGroupAroundCenter(model.getObjectByName('Sidepods'), 0.92, 0.94, 0.95, 0.40, -0.42);
    scaleGroupAroundCenter(model.getObjectByName('Floor'), 0.92, 1.0, 0.97, 0.12, -0.45);
  }
}

interface AeroKitRefs {
  kitGroup: THREE.Group;
  heroDetailGroup: THREE.Group;
}

/**
 * Attaches distinct, authentic FIA F4 / F3 / F2 / F1 aerodynamic signature parts,
 * wing mirrors, Venturi diffuser strakes, procedural team sponsor decals, and racing number plates.
 * Splits micro-details into heroDetailGroup for effortless distance-based LOD culling.
 */
function attachSeriesAeroKit(
  model: THREE.Group,
  series: CarSeries,
  shared: SharedCarResources,
  bodyMat: THREE.Material,
  secondaryMat: THREE.Material,
  accentMat: THREE.Material,
  sponsorDecalMat: THREE.Material | null,
  numberPlateMat: THREE.Material | null,
  wheels: WheelRig[],
  shadowCastMeshes: THREE.Mesh[],
  castShadow: boolean,
  receiveShadow: boolean,
  mirrorMatOverride?: THREE.MeshStandardMaterial
): AeroKitRefs {
  const kitGroup = new THREE.Group();
  kitGroup.name = CAR_SERIES_SPECS[series].aeroKitName;

  const heroDetailGroup = new THREE.Group();
  heroDetailGroup.name = 'CarHeroDetails';
  kitGroup.add(heroDetailGroup);

  const addPart = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    px: number,
    py: number,
    pz: number,
    rx = 0,
    ry = 0,
    rz = 0,
    parent: THREE.Object3D = kitGroup,
    cast = castShadow
  ): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(px, py, pz);
    if (rx !== 0 || ry !== 0 || rz !== 0) m.rotation.set(rx, ry, rz);
    m.castShadow = cast;
    m.receiveShadow = receiveShadow;
    m.updateMatrix();
    m.matrixAutoUpdate = false;
    parent.add(m);
    if (cast) shadowCastMeshes.push(m);
    return m;
  };

  // Universal twin aerodynamic sidepod wing mirrors angled toward driver's cockpit eye (visible across 55-105 deg FOV!)
  const resolvedMirrorMat = mirrorMatOverride ?? shared.mirrorGlassMat;
  for (const side of [-1, 1]) {
    addPart(shared.mirrorStalkGeo, shared.carbonMat, side * 0.43, 0.605, 0.63, 0, 0, side * 0.22, heroDetailGroup, false);
    addPart(shared.mirrorHousingGeo, bodyMat, side * 0.545, 0.652, 0.635, 0, side * 0.26, 0, heroDetailGroup, false);
    addPart(
      shared.mirrorLensGeo,
      resolvedMirrorMat,
      side * 0.532,
      0.652,
      0.568,
      0,
      Math.PI + side * 0.26,
      0,
      heroDetailGroup,
      false
    );
  }

  // Underfloor rear Venturi diffuser strake fins (visible from chase cam!)
  const strakeXs = series === 'f4' ? [-0.22, 0.22] : [-0.42, -0.16, 0.16, 0.42];
  for (const sx of strakeXs) {
    addPart(shared.diffuserStrakeGeo, shared.carbonMat, sx, 0.17, -2.18, 0.22, 0, 0, heroDetailGroup, false);
  }

  // Procedural Sponsor & Racing Number Decals flush-mounted onto sidepods, rear wing, shark fin, and nosecone
  const spScaleX = series === 'f4' ? 0.70 : series === 'f3' ? 0.82 : series === 'f2' ? 0.92 : 1.0;
  if (sponsorDecalMat) {
    // Left & right sidepod sponsor decal plates flush outside Sidepods_body (X=±0.764 * spScaleX, Y=0.38)
    addPart(
      shared.sponsorPlateGeo,
      sponsorDecalMat,
      -0.764 * spScaleX,
      0.38,
      -0.20,
      0,
      -Math.PI / 2,
      0,
      heroDetailGroup,
      false
    );
    addPart(
      shared.sponsorPlateGeo,
      sponsorDecalMat,
      0.764 * spScaleX,
      0.38,
      -0.20,
      0,
      Math.PI / 2,
      0,
      heroDetailGroup,
      false
    );
    // Rear wing mainplane back sponsor billboard (clear of DRS RearFlap at Y=0.81, Z=-2.355)
    addPart(shared.rearWingBannerGeo, sponsorDecalMat, 0, 0.81, -2.355, 0.08, Math.PI, 0, kitGroup, false);
  }
  if (numberPlateMat) {
    // Engine-cover / dorsal racing number plates (left & right at Y=0.73, Z=-0.95) + flush nosecone top badge (Y=0.555, Z=1.42)
    addPart(shared.numberPlateGeo, numberPlateMat, -0.155, 0.64, -0.92, 0, -Math.PI / 2 + 0.08, -0.18, heroDetailGroup, false);
    addPart(shared.numberPlateGeo, numberPlateMat, 0.155, 0.64, -0.92, 0, Math.PI / 2 - 0.08, 0.18, heroDetailGroup, false);
    addPart(shared.numberPlateGeo, numberPlateMat, 0, 0.558, 1.42, -Math.PI / 2 + 0.19, 0, 0, heroDetailGroup, false);
  }

  if (series === 'f4') {
    // Tubular steel F4 safety roll hoop + twin rear diagonal brace struts
    addPart(shared.f4HoopGeo, shared.rollHoopMat, 0, 0.74, -0.22);
    addPart(shared.f4StrutGeo, shared.rollHoopMat, -0.14, 0.64, -0.46, -0.62, 0, 0.16);
    addPart(shared.f4StrutGeo, shared.rollHoopMat, 0.14, 0.64, -0.46, -0.62, 0, -0.16);
    addPart(shared.f4EndplateGeo, secondaryMat, -0.56, 0.78, -2.14);
    addPart(shared.f4EndplateGeo, secondaryMat, 0.56, 0.78, -2.14);
  } else if (series === 'f3') {
    addPart(shared.f3AirboxGeo, bodyMat, 0, 0.97, -0.26);
    addPart(shared.f3SharkFinGeo, bodyMat, 0, 0.86, -1.04);
    addPart(shared.f3DrsPodGeo, shared.carbonMat, 0, 0.94, -2.18);
    addPart(shared.f3DiveplaneGeo, accentMat, -0.82, 0.22, 2.28, 0.08, 0, 0.12, heroDetailGroup);
    addPart(shared.f3DiveplaneGeo, accentMat, 0.82, 0.22, 2.28, 0.08, 0, -0.12, heroDetailGroup);
  } else if (series === 'f2') {
    addPart(shared.f2GullArchGeo, bodyMat, -0.66, 0.86, -2.20, 0, Math.PI / 2, 0.36);
    addPart(shared.f2GullArchGeo, bodyMat, 0.66, 0.86, -2.20, 0, Math.PI / 2, 0.36);
    addPart(shared.f2SharkFinGeo, bodyMat, 0, 0.90, -1.10);
    addPart(shared.f2DrsPodGeo, shared.carbonMat, 0, 0.96, -2.22);
    addPart(shared.f2SideStrakeGeo, shared.carbonMat, -0.68, 0.42, -0.45, 0.14, 0, -0.18, heroDetailGroup);
    addPart(shared.f2SideStrakeGeo, shared.carbonMat, 0.68, 0.42, -0.45, 0.14, 0, 0.18, heroDetailGroup);
  } else {
    // 2022-2026 Formula 1 ground-effect signature aero package:
    // 1. Broadcast T-Cam pod atop airbox roll hoop (yellow/carbon camera housing)
    addPart(shared.f1TcamStemGeo, shared.carbonMat, 0, 1.02, -0.32);
    addPart(shared.f1TcamBarGeo, shared.tcamYellowMat, 0, 1.11, -0.32);
    // 2. Ground-effect floor edge Venturi fences
    addPart(shared.f1FloorFenceGeo, shared.carbonMat, -0.81, 0.14, -0.42);
    addPart(shared.f1FloorFenceGeo, shared.carbonMat, 0.81, 0.14, -0.42);
    // 3. Rear beam wing + central swan-neck DRS actuator pylon & hydraulic pod
    addPart(shared.f1BeamWingGeo, shared.carbonMat, 0, 0.46, -2.24, -0.18, 0, 0);
    addPart(shared.f1SwanPylonGeo, shared.carbonMat, 0, 0.72, -2.14, -0.15, 0, 0, heroDetailGroup);
    addPart(shared.f1DrsPodGeo, shared.carbonMat, 0, 0.98, -2.18, 0, 0, 0, heroDetailGroup);
    // 4. Sidepod cooling louver gill decks + undercut bargeboard fins + front wing endplate diveplanes
    addPart(shared.f1LouverGeo, shared.carbonMat, -0.48, 0.66, -0.48, 0.08, 0, -0.14, heroDetailGroup, false);
    addPart(shared.f1LouverGeo, shared.carbonMat, 0.48, 0.66, -0.48, 0.08, 0, 0.14, heroDetailGroup, false);
    addPart(shared.f1BargeFinGeo, shared.carbonMat, -0.68, 0.28, 0.68, 0, -0.22, 0, heroDetailGroup);
    addPart(shared.f1BargeFinGeo, shared.carbonMat, 0.68, 0.28, 0.68, 0, 0.22, 0, heroDetailGroup);
    addPart(shared.f1FrontDiveplaneGeo, accentMat, -0.92, 0.22, 2.34, 0.08, 0, 0.14, heroDetailGroup, false);
    addPart(shared.f1FrontDiveplaneGeo, accentMat, 0.92, 0.22, 2.34, 0.08, 0, -0.14, heroDetailGroup, false);
    // 5. Front wheel aero brow deflectors (mounted on front steerPivots so they steer with the wheels!)
    for (let i = 0; i < wheels.length; i++) {
      const w = wheels[i];
      if (!w.isFront) continue;
      const inwardX = w.steerPivot.position.x >= 0 ? -0.16 : 0.16;
      const brow = new THREE.Mesh(shared.f1WheelBrowGeo, shared.carbonMat);
      brow.position.set(inwardX, 0.03, 0.02);
      brow.rotation.x = -0.35;
      brow.castShadow = castShadow;
      brow.receiveShadow = receiveShadow;
      brow.updateMatrix();
      brow.matrixAutoUpdate = false;
      w.steerPivot.add(brow);
      if (castShadow) shadowCastMeshes.push(brow);
    }
  }

  model.add(kitGroup);
  return { kitGroup, heroDetailGroup };
}

interface LiveSteeringOledHandle {
  mat: THREE.MeshStandardMaterial;
  update: (t: SteeringWheelTelemetry) => void;
}

function createSteeringWheelOled(
  ownedDisposables: Array<{ dispose: () => void }>
): LiveSteeringOledHandle | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: tex,
    emissiveIntensity: 1.05,
    roughness: 0.16,
    metalness: 0.12,
  });
  ownedDisposables.push(tex, mat);

  let lastSignature = '';

  const render = (t: SteeringWheelTelemetry) => {
    const spd = Math.round(Math.max(0, t.speedKmh));
    const gearStr = t.gear <= 0 ? 'N' : String(t.gear);
    const ersPct = Math.round(Math.max(0, Math.min(100, t.ersBattery * 100)));
    const tirePct = Math.round(Math.max(0, Math.min(100, t.tireHealth * 100)));
    const lapSecTenth = Math.floor(Math.max(0, t.lapTimeSec) * 10);
    const sig = `${spd}|${gearStr}|${ersPct}|${t.ersActive ? 1 : 0}|${t.drsActive ? 2 : t.inDrsZone ? 1 : 0}|${t.tireCompound}|${tirePct}|${lapSecTenth}`;
    if (sig === lastSignature) return;
    lastSignature = sig;

    ctx.fillStyle = '#05080f';
    ctx.fillRect(0, 0, 256, 128);

    // Subtle carbon-telemetry grid border
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.strokeRect(3, 3, 250, 122);

    // Left panel: Speed (KM/H) + Tyre status
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 12px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('KM/H', 12, 10);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 32px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(String(spd).padStart(3, ' '), 10, 24);

    const compChar =
      t.tireCompound === 'soft'
        ? 'S'
        : t.tireCompound === 'medium'
        ? 'M'
        : t.tireCompound === 'inter'
        ? 'I'
        : t.tireCompound === 'wet'
        ? 'W'
        : 'H';
    const compColor =
      t.tireCompound === 'soft'
        ? '#ef4444'
        : t.tireCompound === 'medium'
        ? '#facc15'
        : t.tireCompound === 'inter'
        ? '#22c55e'
        : t.tireCompound === 'wet'
        ? '#0ea5e9'
        : '#f8fafc';
    ctx.fillStyle = compColor;
    ctx.beginPath();
    ctx.arc(22, 82, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#05080f';
    ctx.font = '900 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(compChar, 22, 83);

    ctx.fillStyle = tirePct < 35 ? '#f87171' : '#e2e8f0';
    ctx.font = 'bold 15px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${tirePct}%`, 38, 83);

    // Center hero: Giant FIA Gear Readout
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(92, 14, 72, 74);
    ctx.strokeStyle = t.rpmNorm > 0.92 ? '#38bdf8' : '#334155';
    ctx.lineWidth = 2;
    ctx.strokeRect(92, 14, 72, 74);

    ctx.fillStyle = t.rpmNorm > 0.92 ? '#38bdf8' : '#ffffff';
    ctx.font = '900 62px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(gearStr, 128, 53);

    // Right panel: DRS Pill + Lap Timer
    if (t.drsActive) {
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(174, 14, 70, 26);
      ctx.fillStyle = '#041309';
      ctx.font = '900 16px sans-serif';
      ctx.fillText('DRS', 209, 28);
    } else if (t.inDrsZone) {
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2;
      ctx.strokeRect(175, 15, 68, 24);
      ctx.fillStyle = '#facc15';
      ctx.font = '900 15px sans-serif';
      ctx.fillText('DRS', 209, 28);
    } else {
      ctx.fillStyle = '#111827';
      ctx.fillRect(174, 14, 70, 26);
      ctx.fillStyle = '#475569';
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText('DRS', 209, 28);
    }

    const mins = Math.floor(t.lapTimeSec / 60);
    const secs = (t.lapTimeSec % 60).toFixed(1).padStart(4, '0');
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'right';
    ctx.fillText('LAP', 244, 54);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 17px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(`${mins}:${secs}`, 244, 74);

    // Bottom full-width ERS Battery Deployment Bar
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(12, 102, 232, 15);
    const barW = Math.round(230 * (ersPct / 100));
    ctx.fillStyle = t.ersActive ? '#38bdf8' : ersPct < 15 ? '#f59e0b' : '#eab308';
    ctx.fillRect(13, 103, barW, 13);
    ctx.fillStyle = '#020617';
    ctx.font = '900 11px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(t.ersActive ? `ERS BOOST ${ersPct}%` : `ERS ${ersPct}%`, 18, 110);

    tex.needsUpdate = true;
  };

  // Paint initial pit-lane standby frame immediately
  render({
    speedKmh: 0,
    gear: 1,
    rpmNorm: 0.22,
    ersBattery: 1.0,
    ersActive: false,
    drsActive: false,
    inDrsZone: false,
    tireCompound: 'soft',
    tireHealth: 1.0,
    lapTimeSec: 0,
  });

  return { mat, update: render };
}

function buildButterflySteeringWheel(
  shared: SharedCarResources,
  livery: CarLivery,
  ownedDisposables: Array<{ dispose: () => void }>,
  enableLiveCockpit = false
): {
  group: THREE.Group;
  rpmLedMats: THREE.MeshStandardMaterial[];
  updateOled: (telemetry: SteeringWheelTelemetry) => void;
} {
  const wheelGrp = new THREE.Group();
  wheelGrp.name = 'ProceduralSteeringWheel';

  const body = new THREE.Mesh(shared.steerBodyGeo, shared.carbonMat);
  body.updateMatrix();
  body.matrixAutoUpdate = false;
  wheelGrp.add(body);

  for (const sx of [-0.125, 0.125]) {
    const grip = new THREE.Mesh(shared.steerGripGeo, shared.interiorMat);
    grip.position.set(sx, 0, 0);
    grip.updateMatrix();
    grip.matrixAutoUpdate = false;
    wheelGrp.add(grip);
  }

  // Live 256x128 F1 OLED telemetry display (for player cockpit) or shared static LCD (for AI)
  const oledHandle = enableLiveCockpit ? createSteeringWheelOled(ownedDisposables) : null;
  const lcdGeo = enableLiveCockpit ? new THREE.PlaneGeometry(0.145, 0.072) : shared.steerLcdGeo;
  if (enableLiveCockpit) ownedDisposables.push(lcdGeo);
  const lcd = new THREE.Mesh(lcdGeo, oledHandle ? oledHandle.mat : shared.steeringLcdMat);
  lcd.position.set(0, -0.004, -0.018);
  lcd.rotation.y = Math.PI;
  lcd.updateMatrix();
  lcd.matrixAutoUpdate = false;
  wheelGrp.add(lcd);

  // Rotary mode switches & thumb buttons flanking the OLED screen
  const rpmLedMats: THREE.MeshStandardMaterial[] = [];
  if (enableLiveCockpit) {
    const dialGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.01, 10);
    dialGeo.rotateX(Math.PI / 2);
    const dialColors = [0xef4444, 0x3b82f6, 0xfacc15];
    for (let d = 0; d < 3; d++) {
      const dMat = new THREE.MeshStandardMaterial({
        color: dialColors[d],
        roughness: 0.35,
        metalness: 0.4,
      });
      ownedDisposables.push(dMat);
      const dial = new THREE.Mesh(dialGeo, dMat);
      dial.position.set(-0.048 + d * 0.048, -0.052, -0.018);
      dial.updateMatrix();
      dial.matrixAutoUpdate = false;
      wheelGrp.add(dial);
    }
    ownedDisposables.push(dialGeo);

    // 15 authentic sequential F1 RPM shift LEDs (5 green -> 5 red -> 5 electric blue)
    const ledGeo15 = new THREE.BoxGeometry(0.0085, 0.0085, 0.009);
    ownedDisposables.push(ledGeo15);
    for (let i = 0; i < 15; i++) {
      const ledHex = i < 5 ? 0x22c55e : i < 10 ? 0xef4444 : 0x38bdf8;
      const mat = new THREE.MeshStandardMaterial({
        color: 0x0d1117,
        emissive: ledHex,
        emissiveIntensity: 0,
        roughness: 0.18,
      });
      ownedDisposables.push(mat);
      rpmLedMats.push(mat);
      const led = new THREE.Mesh(ledGeo15, mat);
      led.position.set(-0.098 + i * 0.014, 0.054, -0.018);
      led.updateMatrix();
      led.matrixAutoUpdate = false;
      wheelGrp.add(led);
    }

    // Animated 3D Driver Gloved Hands & Forearms gripping left/right wheel rims (turn 1:1 with wheel!)
    const glovesGroup = new THREE.Group();
    glovesGroup.name = 'DriverGloves';
    const gloveMat = new THREE.MeshStandardMaterial({
      color: livery.helmetAccent ?? livery.accentColor,
      roughness: 0.78,
      metalness: 0.04,
    });
    const palmMat = new THREE.MeshStandardMaterial({
      color: 0x16191f,
      roughness: 0.88,
      metalness: 0.02,
    });
    const suitMat = new THREE.MeshStandardMaterial({
      color: livery.bodyColor,
      roughness: 0.72,
      metalness: 0.05,
    });
    const palmGeo = new THREE.BoxGeometry(0.052, 0.088, 0.064);
    const thumbGeo = new THREE.BoxGeometry(0.042, 0.024, 0.026);
    const cuffGeo = new THREE.CylinderGeometry(0.032, 0.038, 0.24, 8);
    cuffGeo.rotateX(Math.PI / 2);
    ownedDisposables.push(gloveMat, palmMat, suitMat, palmGeo, thumbGeo, cuffGeo);

    for (const side of [-1, 1]) {
      const hand = new THREE.Group();
      hand.position.set(side * 0.132, -0.008, -0.012);

      const gloveBack = new THREE.Mesh(palmGeo, gloveMat);
      gloveBack.position.set(side * 0.012, 0, -0.004);
      gloveBack.rotation.z = side * 0.08;
      const gloveInner = new THREE.Mesh(palmGeo, palmMat);
      gloveInner.scale.set(0.65, 0.92, 0.86);
      gloveInner.position.set(-side * 0.008, 0, 0.004);
      const thumb = new THREE.Mesh(thumbGeo, gloveMat);
      thumb.position.set(-side * 0.026, 0.032, -0.02);
      thumb.rotation.z = -side * 0.22;
      const forearm = new THREE.Mesh(cuffGeo, suitMat);
      forearm.position.set(side * 0.038, -0.052, -0.13);
      forearm.rotation.set(0.28, -side * 0.22, 0);

      hand.add(gloveBack, gloveInner, thumb, forearm);
      glovesGroup.add(hand);
    }
    wheelGrp.add(glovesGroup);
  } else {
    // 5 live RPM shift LEDs for distant AI cars
    const ledColors = [0x22c55e, 0x22c55e, 0xef4444, 0xef4444, 0xa855f7];
    for (let i = 0; i < 5; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0x11151c,
        emissive: ledColors[i],
        emissiveIntensity: 0,
        roughness: 0.2,
      });
      ownedDisposables.push(mat);
      rpmLedMats.push(mat);
      const led = new THREE.Mesh(shared.steerLedGeo, mat);
      led.position.set(-0.068 + i * 0.034, 0.052, -0.017);
      led.updateMatrix();
      led.matrixAutoUpdate = false;
      wheelGrp.add(led);
    }
  }

  return {
    group: wheelGrp,
    rpmLedMats,
    updateOled: (telemetry: SteeringWheelTelemetry) => {
      if (oledHandle) oledHandle.update(telemetry);
    },
  };
}

interface Lod2CarGeometries {
  bodyGeo: THREE.BufferGeometry;
  carbonGeo: THREE.BufferGeometry;
  wheelsGeo: THREE.BufferGeometry;
}

let cachedLod2CarGeos: Lod2CarGeometries | null = null;

function bakeLod2Part(
  geo: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number,
  rx = 0
): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (rx !== 0) g.rotateX(rx);
  g.translate(x, y, z);
  if (!g.attributes.normal) g.computeVertexNormals();
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal') g.deleteAttribute(attr);
  }
  return g;
}

/**
 * Shared 3-draw-call (~180 triangle) F1 silhouette proxy rendered for distant AI rivals (>95m),
 * slashing per-car geometry by 99.8% (from 113,898 tris / 56 draw calls -> 180 tris / 3 draw calls).
 */
function getLod2CarGeometries(): Lod2CarGeometries {
  if (cachedLod2CarGeos) return cachedLod2CarGeos;

  const hull = new THREE.BoxGeometry(0.68, 0.34, 3.85);
  const sidepods = new THREE.BoxGeometry(1.42, 0.34, 1.85);
  const airbox = new THREE.BoxGeometry(0.36, 0.36, 1.35);
  const nose = new THREE.BoxGeometry(0.36, 0.16, 1.15);
  const bodyGeo = mergeGeometries(
    [
      bakeLod2Part(hull, 0, 0.34, -0.15),
      bakeLod2Part(sidepods, 0, 0.34, -0.35),
      bakeLod2Part(airbox, 0, 0.68, -0.58),
      bakeLod2Part(nose, 0, 0.28, 2.02, 0.08),
    ],
    false
  )!;
  hull.dispose();
  sidepods.dispose();
  airbox.dispose();
  nose.dispose();

  const floor = new THREE.BoxGeometry(1.52, 0.06, 3.4);
  const fWing = new THREE.BoxGeometry(1.92, 0.08, 0.44);
  const rWing = new THREE.BoxGeometry(1.04, 0.28, 0.36);
  const rPillar = new THREE.BoxGeometry(0.1, 0.44, 0.24);
  const carbonGeo = mergeGeometries(
    [
      bakeLod2Part(floor, 0, 0.12, -0.2),
      bakeLod2Part(fWing, 0, 0.16, 2.32),
      bakeLod2Part(rWing, 0, 0.88, -2.18),
      bakeLod2Part(rPillar, 0, 0.64, -2.12),
    ],
    false
  )!;
  floor.dispose();
  fWing.dispose();
  rWing.dispose();
  rPillar.dispose();

  const fTire = new THREE.CylinderGeometry(0.35, 0.35, 0.33, 8);
  fTire.rotateZ(Math.PI / 2);
  const rTire = new THREE.CylinderGeometry(0.355, 0.355, 0.41, 8);
  rTire.rotateZ(Math.PI / 2);
  const wheelsGeo = mergeGeometries(
    [
      bakeLod2Part(fTire, -0.82, 0.35, 1.62),
      bakeLod2Part(fTire, 0.82, 0.35, 1.62),
      bakeLod2Part(rTire, -0.84, 0.355, -1.62),
      bakeLod2Part(rTire, 0.84, 0.355, -1.62),
    ],
    false
  )!;
  fTire.dispose();
  rTire.dispose();

  cachedLod2CarGeos = { bodyGeo, carbonGeo, wheelsGeo };
  return cachedLod2CarGeos;
}

function isNonSilhouetteShadowPart(lowerName: string): boolean {
  return (
    lowerName.includes('marking') ||
    lowerName.includes('metal') ||
    lowerName.includes('rim') ||
    lowerName.includes('interior') ||
    lowerName.includes('glass') ||
    lowerName.includes('accent') ||
    lowerName.includes('suspension') ||
    lowerName.includes('exhaust') ||
    lowerName.includes('steering') ||
    lowerName.includes('cockpit_carbon') ||
    lowerName.includes('wheel_carbon')
  );
}

function isLod1DetailSubmesh(lowerName: string): boolean {
  return (
    lowerName.includes('wheel_marking') ||
    lowerName.includes('wheel_metal') ||
    lowerName.includes('wheel_rim') ||
    lowerName.includes('wheel_carbon') ||
    lowerName.includes('interior') ||
    lowerName.includes('glass') ||
    lowerName.includes('suspension') ||
    lowerName.includes('exhaust') ||
    lowerName.includes('cockpit_marking') ||
    lowerName.includes('cockpit_accent')
  );
}

export function buildRealCarRig(
  template: THREE.Group,
  livery: CarLivery,
  textures: ProceduralTextureSet,
  castShadow: boolean,
  isSoftwareGl: boolean,
  series: CarSeries = 'f1',
  tireCompound: TireCompound = 'soft',
  enableVortices = false,
  useFastMobileMaterial = false,
  enableLiveCockpit = false
): CarRig {
  const shared = getSharedCarResources(textures, isSoftwareGl);
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const model = SkeletonUtils.clone(template) as THREE.Group;
  applySeriesSculpting(model, series);
  bodyGroup.add(model);

  const spec = CAR_SERIES_SPECS[series];
  const matCache = new Map<string, THREE.Material>();
  const ownedDisposables: Array<{ dispose: () => void }> = [];
  const shadowCastMeshes: THREE.Mesh[] = [];
  const wheelHeroNodes: THREE.Object3D[] = [];
  const lod1DetailNodes: THREE.Object3D[] = [];

  let rearFlap: THREE.Object3D | null = null;
  const frontWing: THREE.Object3D | null = model.getObjectByName('FrontWing') ?? null;
  const driverHead: THREE.Object3D | null =
    model.getObjectByName('DriverHelmet') ?? model.getObjectByName('Helmet') ?? null;
  let steeringWheel: THREE.Object3D | null =
    model.getObjectByName('SteeringWheel') ?? null;
  let bodyMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | null = null;
  let secondaryMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | null = null;
  let accentMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | null = null;
  let markingMat: THREE.MeshStandardMaterial | null = null;

  const canCastShadow = castShadow && !isSoftwareGl;
  const canReceiveShadow = !isSoftwareGl;

  model.traverse((obj) => {
    if (obj.name === 'RearFlap') {
      rearFlap = spec.hasDrs ? obj : null;
    }
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      const lowerName = (mesh.name || '').toLowerCase();
      // Exclude tiny interior/wheel-spoke/suspension sub-meshes from shadow pass (~60% fewer shadow tris!)
      const castsSilhouette = !isNonSilhouetteShadowPart(lowerName);
      mesh.castShadow = canCastShadow && castsSilhouette;
      mesh.receiveShadow = canReceiveShadow;
      if (castsSilhouette) {
        shadowCastMeshes.push(mesh);
      }
      if (!enableLiveCockpit && isLod1DetailSubmesh(lowerName)) {
        lod1DetailNodes.push(mesh);
      }
      // Rigid f1_car.glb sub-meshes never animate relative to their parent group — freeze local matrix
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
      if (mesh.material && !Array.isArray(mesh.material)) {
        const key = mesh.material.name || mesh.material.uuid;
        let resolved = matCache.get(key);
        if (!resolved) {
          const { mat, owned } = resolveCarMaterial(
            mesh.material,
            livery,
            shared,
            isSoftwareGl,
            useFastMobileMaterial
          );
          resolved = mat;
          matCache.set(key, resolved);
          if (owned) ownedDisposables.push(resolved);
          const lower = key.toLowerCase();
          if (lower === 'body') bodyMat = resolved as THREE.MeshPhysicalMaterial;
          else if (lower === 'secondary') secondaryMat = resolved as THREE.MeshPhysicalMaterial;
          else if (lower === 'accent') accentMat = resolved as THREE.MeshPhysicalMaterial;
          else if (lower === 'marking') markingMat = resolved as THREE.MeshStandardMaterial;
        }
        mesh.material = resolved;
      }
    }
  });

  // Procedural sponsor & racing-number decal materials
  const decalPair = getLiveryDecalTextures(livery);
  const sponsorDecalMat = decalPair
    ? new THREE.MeshStandardMaterial({
        map: decalPair.sponsorTex,
        roughness: 0.28,
        metalness: 0.14,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        side: THREE.DoubleSide,
      })
    : null;
  const numberPlateMat = decalPair
    ? new THREE.MeshStandardMaterial({
        map: decalPair.numberTex,
        roughness: 0.30,
        metalness: 0.12,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        side: THREE.DoubleSide,
      })
    : null;
  if (sponsorDecalMat) ownedDisposables.push(sponsorDecalMat);
  if (numberPlateMat) ownedDisposables.push(numberPlateMat);

  // Wrap each of the 4 wheel nodes in an orthogonal steerPivot -> spinNode hierarchy
  const wheelSpecs = [
    {
      name: 'FrontLeftWheel',
      aliases: ['front_left', 'wheel_fl', 'tire_fl', 'rim_fl', 'fl_wheel'],
      isFront: true,
      isLeft: true,
      radius: 0.3525 * spec.wheelScale[1],
    },
    {
      name: 'FrontRightWheel',
      aliases: ['front_right', 'wheel_fr', 'tire_fr', 'rim_fr', 'fr_wheel'],
      isFront: true,
      isLeft: false,
      radius: 0.3525 * spec.wheelScale[1],
    },
    {
      name: 'RearLeftWheel',
      aliases: ['rear_left', 'wheel_rl', 'tire_rl', 'rim_rl', 'rl_wheel'],
      isFront: false,
      isLeft: true,
      radius: 0.355 * spec.wheelScale[1],
    },
    {
      name: 'RearRightWheel',
      aliases: ['rear_right', 'wheel_rr', 'tire_rr', 'rim_rr', 'rr_wheel'],
      isFront: false,
      isLeft: false,
      radius: 0.355 * spec.wheelScale[1],
    },
  ];

  const findWheelNode = (wSpec: (typeof wheelSpecs)[number]): THREE.Object3D | null => {
    const exact = model.getObjectByName(wSpec.name);
    if (exact) return exact;
    let matched: THREE.Object3D | null = null;
    model.traverse((child) => {
      if (matched) return;
      const lower = (child.name || '').toLowerCase();
      if (!lower) return;
      if (wSpec.aliases.some((alias) => lower.includes(alias))) {
        matched = child;
      } else if (
        (lower.includes('wheel') || lower.includes('tire') || lower.includes('rim')) &&
        (wSpec.isFront ? lower.includes('front') : lower.includes('rear')) &&
        (wSpec.isLeft ? lower.includes('left') : lower.includes('right'))
      ) {
        matched = child;
      }
    });
    return matched;
  };

  // Pirelli-style sidewall compound color stripe ring + P ZERO lettering decal
  const stripeHex = TIRE_COMPOUND_RING_HEX[tireCompound] ?? 0xef4444;
  const tireStripeMat = new THREE.MeshStandardMaterial({
    color: stripeHex,
    emissive: stripeHex,
    emissiveIntensity: 0.35,
    roughness: 0.42,
    metalness: 0.08,
  });
  ownedDisposables.push(tireStripeMat);

  const sidewallTex = getTireSidewallTexture(tireCompound);
  const tireSidewallMat = sidewallTex
    ? new THREE.MeshStandardMaterial({
        map: sidewallTex,
        transparent: true,
        alphaTest: 0.15,
        roughness: 0.65,
        side: THREE.DoubleSide,
      })
    : null;
  if (tireSidewallMat) ownedDisposables.push(tireSidewallMat);

  const caliperMat = new THREE.MeshStandardMaterial({
    color: livery.caliperColor ?? livery.accentColor,
    roughness: 0.28,
    metalness: 0.62,
  });
  ownedDisposables.push(caliperMat);

  const wheels: WheelRig[] = [];
  for (let i = 0; i < wheelSpecs.length; i++) {
    const wSpec = wheelSpecs[i];
    const wheelNode = findWheelNode(wSpec);
    if (!wheelNode || !wheelNode.parent) continue;

    const parent = wheelNode.parent;
    const steerPivot = new THREE.Group();
    steerPivot.name = `SteerPivot_${wSpec.name}`;
    steerPivot.position.copy(wheelNode.position);
    wheelNode.position.set(0, 0, 0);

    if (series !== 'f1') {
      wheelNode.scale.set(
        spec.wheelScale[0] / spec.bodyScale[0],
        spec.wheelScale[1] / spec.bodyScale[1],
        spec.wheelScale[2] / spec.bodyScale[2]
      );
    }

    const sideSign = steerPivot.position.x >= 0 ? 1 : -1;
    // Front tires are 0.146m half-width; rear tires are 0.196m half-width in f1_car.glb
    const tireHalfW = wSpec.isFront ? 0.148 : 0.198;
    const stripeMesh = new THREE.Mesh(shared.stripeGeo, tireStripeMat);
    stripeMesh.position.set(sideSign * (tireHalfW + 0.003), 0, 0);
    stripeMesh.updateMatrix();
    stripeMesh.matrixAutoUpdate = false;
    wheelNode.add(stripeMesh);

    if (tireSidewallMat) {
      const sidewall = new THREE.Mesh(shared.sidewallDiscGeo, tireSidewallMat);
      sidewall.position.set(sideSign * (tireHalfW + 0.006), 0, 0);
      sidewall.updateMatrix();
      sidewall.matrixAutoUpdate = false;
      wheelNode.add(sidewall);
      wheelHeroNodes.push(sidewall);
    }

    // 2022+ 18-inch F1 aerodynamic wheel cover disc flush with outer rim
    if (series === 'f1' && !useFastMobileMaterial) {
      const cover = new THREE.Mesh(shared.wheelCoverGeo, shared.wheelCoverMat);
      cover.position.set(sideSign * (tireHalfW - 0.012), 0, 0);
      cover.updateMatrix();
      cover.matrixAutoUpdate = false;
      wheelNode.add(cover);
      wheelHeroNodes.push(cover);
    }

    parent.remove(wheelNode);
    steerPivot.add(wheelNode);
    parent.add(steerPivot);

    wheels.push({
      steerPivot,
      spinNode: wheelNode,
      isFront: wSpec.isFront,
      baseY: steerPivot.position.y,
      radius: wSpec.radius,
      phase: i * 1.57,
    });
  }

  // Dedicated per-car mirror glass material for live rear-view mirror reflection in Cockpit/Helmet POV
  const playerMirrorMat = enableLiveCockpit ? shared.mirrorGlassMat.clone() : undefined;
  if (playerMirrorMat) ownedDisposables.push(playerMirrorMat);

  // Attach series-specific F4 / F3 / F2 / F1 aerodynamic signature package + mirrors + decals
  const { kitGroup, heroDetailGroup } = attachSeriesAeroKit(
    model,
    series,
    shared,
    bodyMat ?? shared.carbonMat,
    secondaryMat ?? shared.carbonMat,
    accentMat ?? shared.carbonMat,
    sponsorDecalMat,
    numberPlateMat,
    wheels,
    shadowCastMeshes,
    canCastShadow,
    canReceiveShadow,
    playerMirrorMat
  );

  // Heat-reactive cherry-red HDR drilled carbon-ceramic brake rotors + team calipers + carbon brake ducts inside wheel hubs
  const brakeGlowMat = new THREE.MeshStandardMaterial({
    color: 0x62666e,
    map: textures.brakeRotorAlbedo,
    normalMap: isSoftwareGl ? null : textures.brakeRotorNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    emissive: 0xff1e08,
    emissiveIntensity: 0,
    roughness: 0.42,
    metalness: 0.56,
  });
  ownedDisposables.push(brakeGlowMat);
  for (let i = 0; i < wheels.length; i++) {
    const sideInward = wheels[i].steerPivot.position.x > 0 ? -0.055 : 0.055;
    const rotor = new THREE.Mesh(shared.rotorGeo, brakeGlowMat);
    rotor.position.set(sideInward, 0, 0);
    rotor.updateMatrix();
    rotor.matrixAutoUpdate = false;
    wheels[i].steerPivot.add(rotor);

    if (!useFastMobileMaterial) {
      const caliper = new THREE.Mesh(shared.caliperGeo, caliperMat);
      caliper.position.set(sideInward * 1.15, -0.05, wheels[i].isFront ? -0.11 : 0.11);
      caliper.updateMatrix();
      caliper.matrixAutoUpdate = false;
      wheels[i].steerPivot.add(caliper);
      wheelHeroNodes.push(caliper);

      const duct = new THREE.Mesh(shared.brakeDuctGeo, shared.carbonMat);
      duct.position.set(sideInward * 2.0, 0.03, 0.02);
      duct.updateMatrix();
      duct.matrixAutoUpdate = false;
      wheels[i].steerPivot.add(duct);
      wheelHeroNodes.push(duct);
    }
  }

  // FIA rear rain/ERS light on rear crash structure (-Z) tuned for HDR bloom
  if (markingMat) {
    (markingMat as THREE.MeshStandardMaterial).color.setHex(stripeHex);
  }
  const rainLightMat = new THREE.MeshStandardMaterial({
    color: 0x330000,
    emissive: 0xff1a1a,
    emissiveIntensity: 2.2,
    roughness: 0.25,
  });
  const rainLight = new THREE.Mesh(shared.rainLightGeo, rainLightMat);
  rainLight.position.set(0, 0.315 * spec.bodyScale[1], -2.33 * spec.bodyScale[2]);
  rainLight.updateMatrix();
  rainLight.matrixAutoUpdate = false;
  bodyGroup.add(rainLight);
  ownedDisposables.push(rainLightMat);

  // Rear central exhaust pipe aligned with GLB Exhaust_metal (Y=0.40, Z=-2.04) + dynamic afterburner/overrun flame cone
  const exhaustGlowMat = new THREE.MeshStandardMaterial({
    color: 0x1e2229,
    emissive: 0xff6a1a,
    emissiveIntensity: 0,
    roughness: 0.32,
    metalness: 0.82,
  });
  const glbExhaustNode = model.getObjectByName('Exhaust_metal') as THREE.Mesh | undefined;
  if (glbExhaustNode && glbExhaustNode.isMesh) {
    glbExhaustNode.material = exhaustGlowMat;
  }
  const exhaustMesh = new THREE.Mesh(shared.exhaustGeo, exhaustGlowMat);
  exhaustMesh.position.set(0, 0.405 * spec.bodyScale[1], -2.05 * spec.bodyScale[2]);
  exhaustMesh.updateMatrix();
  exhaustMesh.matrixAutoUpdate = false;
  bodyGroup.add(exhaustMesh);
  ownedDisposables.push(exhaustGlowMat);

  const exhaustFlameMat = isSoftwareGl
    ? new THREE.MeshBasicMaterial({
        color: 0xff9233,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    : createExhaustFlameMaterial();
  const exhaustFlameMesh = new THREE.Mesh(shared.flameGeo, exhaustFlameMat);
  exhaustFlameMesh.position.set(0, 0.405 * spec.bodyScale[1], -2.14 * spec.bodyScale[2]);
  exhaustFlameMesh.visible = false;
  bodyGroup.add(exhaustFlameMesh);
  ownedDisposables.push(exhaustFlameMat);

  // High-speed rear wingtip condensation vortices (F1/F2/F3 high-downforce wings at 240+ km/h)
  let vortexGroup: THREE.Group | null = null;
  let vortexMat: THREE.MeshBasicMaterial | null = null;
  if (enableVortices && !isSoftwareGl && series !== 'f4') {
    vortexGroup = new THREE.Group();
    vortexMat = new THREE.MeshBasicMaterial({
      color: 0xdbeeff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const wingHalfX = 0.54 * spec.bodyScale[0];
    const wingY = 0.94 * spec.bodyScale[1];
    const wingZ = -2.22 * spec.bodyScale[2];
    const vLeft = new THREE.Mesh(shared.vortexGeo, vortexMat);
    vLeft.position.set(-wingHalfX, wingY, wingZ);
    const vRight = new THREE.Mesh(shared.vortexGeo, vortexMat);
    vRight.position.set(wingHalfX, wingY, wingZ);
    vortexGroup.add(vLeft, vRight);
    vortexGroup.visible = false;
    bodyGroup.add(vortexGroup);
    ownedDisposables.push(vortexMat);
  }

  // Hide legacy static dash glass/markings & flat mirror glass inside f1_car.glb on all cars
  for (const legacyName of ['Cockpit_glass', 'Cockpit_marking', 'Sidepods_glass']) {
    const legacyNode = model.getObjectByName(legacyName);
    if (legacyNode) legacyNode.visible = false;
  }

  // Hyper-Realistic F1 Cockpit Interior (Player Car)
  let rpmLedMats: THREE.MeshStandardMaterial[] = [];
  let updateSteeringWheelOledFn: (
    telemetry: SteeringWheelTelemetry,
    dt?: number,
    elapsed?: number
  ) => void = () => {};

  if (enableLiveCockpit) {
    const realisticCockpit = buildRealisticCockpitInterior(
      livery,
      spec,
      shared.carbonMat,
      isSoftwareGl,
      textures
    );
    bodyGroup.add(realisticCockpit.cockpitGroup);
    steeringWheel = realisticCockpit.steeringWheel;
    rpmLedMats = realisticCockpit.rpmLedMats;
    updateSteeringWheelOledFn = realisticCockpit.updateTelemetry;
    ownedDisposables.push(realisticCockpit);
  }

  // Animated 3D Driver Helmet + HANS Collar + Racing Suit Shoulders inside cockpit
  let resolvedDriverHead: THREE.Object3D | null = driverHead;
  if (!resolvedDriverHead) {
    const torso = new THREE.Mesh(shared.driverTorsoGeo, secondaryMat ?? shared.interiorMat);
    torso.position.set(0, 0.44 * spec.bodyScale[1], -0.09 * spec.bodyScale[2]);
    torso.updateMatrix();
    torso.matrixAutoUpdate = false;
    const hans = new THREE.Mesh(shared.hansCollarGeo, shared.carbonMat);
    hans.position.set(0, 0.55 * spec.bodyScale[1], -0.09 * spec.bodyScale[2]);
    hans.updateMatrix();
    hans.matrixAutoUpdate = false;
    bodyGroup.add(torso, hans);

    const helmetGroup = new THREE.Group();
    helmetGroup.position.set(0, 0.65 * spec.bodyScale[1], -0.08 * spec.bodyScale[2]);
    const shellMat =
      isSoftwareGl || !enableLiveCockpit
        ? new THREE.MeshStandardMaterial({
            color: livery.helmetPrimary ?? livery.accentColor,
            roughness: 0.16,
            metalness: 0.35,
            envMapIntensity: 1.4,
          })
        : new THREE.MeshPhysicalMaterial({
            color: livery.helmetPrimary ?? livery.accentColor,
            roughness: 0.11,
            metalness: 0.38,
            clearcoat: 1.0,
            clearcoatRoughness: 0.05,
            envMapIntensity: 1.65,
          });
    const stripeMat = new THREE.MeshStandardMaterial({
      color: livery.helmetAccent ?? livery.bodyColor,
      roughness: 0.18,
      metalness: 0.3,
    });
    const shell = new THREE.Mesh(shared.helmetShellGeo, shellMat);
    shell.scale.set(0.92, 0.96, 1.08);
    shell.updateMatrix();
    shell.matrixAutoUpdate = false;
    const hStripe = new THREE.Mesh(shared.helmetStripeGeo, stripeMat);
    hStripe.position.set(0, 0.068, -0.01);
    hStripe.updateMatrix();
    hStripe.matrixAutoUpdate = false;
    const visor = new THREE.Mesh(shared.helmetVisorGeo, shared.visorMat);
    visor.position.set(0, 0.01, 0.02);
    visor.updateMatrix();
    visor.matrixAutoUpdate = false;
    helmetGroup.add(shell, hStripe, visor);
    bodyGroup.add(helmetGroup);
    resolvedDriverHead = helmetGroup;
    ownedDisposables.push(shellMat, stripeMat);
  }

  // Ultra-fast 3-draw-call (~180-tri) LOD2 silhouette proxy for distant AI rivals (>95m)
  let lod2Proxy: THREE.Group | null = null;
  if (!enableLiveCockpit) {
    const lod2Geos = getLod2CarGeometries();
    lod2Proxy = new THREE.Group();
    lod2Proxy.name = 'CarLod2Proxy';
    lod2Proxy.scale.set(spec.bodyScale[0], spec.bodyScale[1], spec.bodyScale[2]);
    const lod2Body = new THREE.Mesh(lod2Geos.bodyGeo, bodyMat ?? shared.interiorMat);
    const lod2Carbon = new THREE.Mesh(lod2Geos.carbonGeo, shared.carbonMat);
    const lod2Wheels = new THREE.Mesh(lod2Geos.wheelsGeo, shared.tireMat);
    lod2Body.matrixAutoUpdate = false;
    lod2Carbon.matrixAutoUpdate = false;
    lod2Wheels.matrixAutoUpdate = false;
    lod2Proxy.add(lod2Body, lod2Carbon, lod2Wheels);
    lod2Proxy.updateMatrix();
    lod2Proxy.matrixAutoUpdate = false;
    lod2Proxy.visible = false;
    bodyGroup.add(lod2Proxy);
  }

  const shadowDisc = createContactShadowMesh(shared, series);
  root.add(shadowDisc);

  // Lazy per-car Halo ghosting helper (clones Halo mesh materials only if transparentHalo is enabled)
  const haloObj = model.getObjectByName('Halo') ?? null;
  let haloMeshesCloned = false;
  const haloMats: THREE.Material[] = [];

  let currentCastShadow = canCastShadow;
  let currentLod: 0 | 1 | 2 = 0;
  let currentInCockpit = false;
  let currentTransparentHalo = false;

  return {
    root,
    bodyGroup,
    wheels,
    rearFlap,
    frontWing,
    driverHead: resolvedDriverHead,
    steeringWheel,
    rpmLedMats,
    rainLightMat,
    brakeGlowMat,
    exhaustGlowMat,
    exhaustFlameMesh,
    exhaustFlameMat,
    vortexGroup,
    vortexMat,
    tireStripeMat,
    tireSidewallMat,
    sponsorDecalMat,
    numberPlateMat,
    caliperMat,
    bodyMat,
    secondaryMat,
    accentMat,
    markingMat,
    shadowDisc,
    series,
    isRealModel: true,
    setCastShadow: (enabled: boolean) => {
      const next = enabled && !isSoftwareGl;
      if (next === currentCastShadow) return;
      currentCastShadow = next;
      for (let i = 0; i < shadowCastMeshes.length; i++) {
        shadowCastMeshes[i].castShadow = next;
      }
    },
    setLodLevel: (level: 0 | 1 | 2) => {
      if (level === currentLod) return;
      currentLod = level;
      const showHero = level === 0 || currentInCockpit;
      const useLod2Proxy = Boolean(lod2Proxy && level === 2 && !currentInCockpit);

      model.visible = !useLod2Proxy;
      if (lod2Proxy) lod2Proxy.visible = useLod2Proxy;

      heroDetailGroup.visible = showHero && !useLod2Proxy;
      for (let i = 0; i < wheelHeroNodes.length; i++) {
        wheelHeroNodes[i].visible = showHero;
      }
      for (let i = 0; i < lod1DetailNodes.length; i++) {
        lod1DetailNodes[i].visible = showHero;
      }
      if (steeringWheel) steeringWheel.visible = showHero;
      kitGroup.visible = level < 2 || currentInCockpit;
    },
    setCockpitView: (inCockpit: boolean, transparentHalo = false) => {
      const wantGhost = inCockpit && transparentHalo;
      if (inCockpit === currentInCockpit && wantGhost === currentTransparentHalo) return;
      currentInCockpit = inCockpit;
      currentTransparentHalo = wantGhost;

      // Hide player's own helmet inside Cockpit/Helmet POV so it never clips the camera
      if (resolvedDriverHead) {
        resolvedDriverHead.visible = !inCockpit;
      }
      if (inCockpit) {
        heroDetailGroup.visible = true;
        kitGroup.visible = true;
        if (steeringWheel) steeringWheel.visible = true;
      }

      if (haloObj && spec.hasHalo) {
        if (wantGhost && !haloMeshesCloned) {
          haloMeshesCloned = true;
          haloObj.traverse((node) => {
            if ((node as THREE.Mesh).isMesh) {
              const m = node as THREE.Mesh;
              if (m.material && !Array.isArray(m.material)) {
                const cloned = m.material.clone();
                m.material = cloned;
                haloMats.push(cloned);
                ownedDisposables.push(cloned);
              }
            }
          });
        }
        for (const hm of haloMats) {
          hm.transparent = wantGhost;
          hm.opacity = wantGhost ? 0.22 : 1.0;
          hm.depthWrite = !wantGhost;
          hm.needsUpdate = true;
        }
      }
    },
    setMirrorTexture: (tex: THREE.Texture | null) => {
      if (!playerMirrorMat) return;
      if (tex) {
        // Flip U horizontally so rear-view mirrors reflect left-is-left and right-is-right naturally
        tex.wrapS = THREE.RepeatWrapping;
        tex.repeat.x = -1;
        tex.offset.x = 1;
        playerMirrorMat.map = tex;
        playerMirrorMat.emissive.setHex(0xffffff);
        playerMirrorMat.emissiveMap = tex;
        playerMirrorMat.emissiveIntensity = 0.88;
        playerMirrorMat.color.setHex(0x202630);
        playerMirrorMat.roughness = 0.08;
        playerMirrorMat.metalness = 0.14;
      } else {
        playerMirrorMat.map = null;
        playerMirrorMat.emissive.setHex(0x000000);
        playerMirrorMat.emissiveMap = null;
        playerMirrorMat.emissiveIntensity = 0;
        playerMirrorMat.color.setHex(0xdce7f5);
        playerMirrorMat.roughness = 0.04;
        playerMirrorMat.metalness = 0.98;
      }
      playerMirrorMat.needsUpdate = true;
    },
    updateSteeringWheelOled: updateSteeringWheelOledFn,
    dispose: () => {
      ownedDisposables.forEach((d) => d.dispose());
    },
  };
}

export function buildFallbackCarRig(
  livery: CarLivery,
  textures: ProceduralTextureSet,
  castShadow: boolean,
  isSoftwareGl: boolean,
  series: CarSeries = 'f1',
  tireCompound: TireCompound = 'soft',
  enableLiveCockpit = false
): CarRig {
  const shared = getSharedCarResources(textures, isSoftwareGl);
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const spec = CAR_SERIES_SPECS[series];
  const fin = resolveFinishParams(livery.finish ?? 'gloss');
  bodyGroup.scale.set(spec.bodyScale[0], spec.bodyScale[1], spec.bodyScale[2]);

  const paintMat = isSoftwareGl
    ? new THREE.MeshStandardMaterial({
        color: livery.bodyColor,
        roughness: fin.roughness + 0.04,
        metalness: fin.metalness,
      })
    : new THREE.MeshPhysicalMaterial({
        color: livery.bodyColor,
        roughness: fin.roughness,
        metalness: fin.metalness,
        clearcoat: fin.clearcoat,
        clearcoatRoughness: fin.clearcoatRoughness,
        envMapIntensity: 1.45,
      });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: livery.secondaryColor,
    roughness: 0.34,
    metalness: 0.24,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: livery.accentColor,
    roughness: 0.24,
    metalness: 0.22,
  });
  const stripeHex = TIRE_COMPOUND_RING_HEX[tireCompound] ?? 0xef4444;
  const tireStripeMat = new THREE.MeshStandardMaterial({
    color: stripeHex,
    emissive: stripeHex,
    emissiveIntensity: 0.3,
    roughness: 0.45,
  });
  const ownedDisposables: Array<{ dispose: () => void }> = [
    paintMat,
    secondaryMat,
    accentMat,
    tireStripeMat,
  ];

  const decalPair = getLiveryDecalTextures(livery);
  const sponsorDecalMat = decalPair
    ? new THREE.MeshStandardMaterial({ map: decalPair.sponsorTex, roughness: 0.28, side: THREE.DoubleSide })
    : null;
  const numberPlateMat = decalPair
    ? new THREE.MeshStandardMaterial({ map: decalPair.numberTex, roughness: 0.30, side: THREE.DoubleSide })
    : null;
  if (sponsorDecalMat) ownedDisposables.push(sponsorDecalMat);
  if (numberPlateMat) ownedDisposables.push(numberPlateMat);

  const canCast = castShadow && !isSoftwareGl;
  const canRecv = !isSoftwareGl;
  const shadowCastMeshes: THREE.Mesh[] = [];

  const addMesh = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
    parent: THREE.Object3D = bodyGroup
  ) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (rx || ry || rz) m.rotation.set(rx, ry, rz);
    m.castShadow = canCast;
    m.receiveShadow = canRecv;
    parent.add(m);
    shadowCastMeshes.push(m);
    return m;
  };

  // Sculpted ground-effect floor, monocoque survival cell, tapered nosecone, undercut sidepods, engine cover
  addMesh(shared.fbFloorGeo, shared.carbonMat, 0, 0.14, -0.05);
  addMesh(shared.fbTubGeo, paintMat, 0, 0.42, 0.05);
  addMesh(shared.fbNoseGeo, paintMat, 0, 0.32, 1.72, 0.09);
  addMesh(shared.fbSidepodGeo, paintMat, -0.50, 0.41, -0.26, 0, 0.08, -0.06);
  addMesh(shared.fbSidepodGeo, paintMat, 0.50, 0.41, -0.26, 0, -0.08, 0.06);
  addMesh(shared.fbEngineCoverGeo, secondaryMat, 0, 0.70, -0.92, -0.14);

  // Halo cockpit protection arch (F3/F2/F1)
  if (spec.hasHalo) {
    addMesh(shared.fbHaloArchGeo, shared.carbonMat, 0, 0.72, 0.05);
    addMesh(shared.fbHaloPillarGeo, shared.carbonMat, 0, 0.62, 0.36, 0.48);
  }

  // Multi-element front wing + endplates
  const frontWingGroup = new THREE.Group();
  frontWingGroup.position.set(0, 0.14, 2.42);
  addMesh(series === 'f4' ? shared.fbFrontWingF4Geo : shared.fbFrontWingGeo, accentMat, 0, 0, 0, 0, 0, 0, frontWingGroup);
  if (series !== 'f4') {
    addMesh(shared.fbFrontFlapGeo, paintMat, 0, 0.065, -0.14, -0.24, 0, 0, frontWingGroup);
  }
  const fwHalf = series === 'f4' ? 0.74 : 0.96;
  addMesh(shared.fbEndplateGeo, secondaryMat, -fwHalf, 0.16, -0.04, 0, 0, 0, frontWingGroup);
  addMesh(shared.fbEndplateGeo, secondaryMat, fwHalf, 0.16, -0.04, 0, 0, 0, frontWingGroup);
  bodyGroup.add(frontWingGroup);

  // Rear wing mainplane + DRS flap
  const rearWing = addMesh(
    series === 'f4' ? shared.fbRearWingF4Geo : shared.fbRearWingGeo,
    secondaryMat,
    0,
    0.96,
    -2.18
  );
  addMesh(shared.fbEndplateGeo, secondaryMat, -0.54, 0.80, -2.18);
  addMesh(shared.fbEndplateGeo, secondaryMat, 0.54, 0.80, -2.18);

  const wheels: WheelRig[] = [];
  const wheelCoords: Array<[number, number, number, boolean]> = [
    [-0.82, 0.355, 1.72, true],
    [0.82, 0.355, 1.72, true],
    [-0.78, 0.355, -1.70, false],
    [0.78, 0.355, -1.70, false],
  ];

  wheelCoords.forEach(([wx, wy, wz, isFront], i) => {
    const steerPivot = new THREE.Group();
    steerPivot.position.set(wx, wy, wz);
    const spinNode = new THREE.Mesh(shared.fbTireGeo, shared.tireMat);
    spinNode.castShadow = canCast;
    shadowCastMeshes.push(spinNode);
    const sideOut = wx >= 0 ? 0.172 : -0.172;
    const stripe = new THREE.Mesh(shared.stripeGeo, tireStripeMat);
    stripe.position.set(sideOut, 0, 0);
    spinNode.add(stripe);
    steerPivot.add(spinNode);
    bodyGroup.add(steerPivot);
    wheels.push({
      steerPivot,
      spinNode,
      isFront,
      baseY: wy,
      radius: 0.355,
      phase: i * 1.57,
    });
  });

  const playerMirrorMat = enableLiveCockpit ? shared.mirrorGlassMat.clone() : undefined;
  if (playerMirrorMat) ownedDisposables.push(playerMirrorMat);

  const { kitGroup, heroDetailGroup } = attachSeriesAeroKit(
    bodyGroup,
    series,
    shared,
    paintMat,
    secondaryMat,
    accentMat,
    sponsorDecalMat,
    numberPlateMat,
    wheels,
    shadowCastMeshes,
    canCast,
    canRecv,
    playerMirrorMat
  );

  // Hyper-realistic survival cell + butterfly steering wheel + sculpted gloved hands for player;
  // lightweight butterfly wheel for non-player AI fallback cars
  let steeringWheel: THREE.Group;
  let rpmLedMats: THREE.MeshStandardMaterial[];
  let updateSteeringWheelOledFn: (
    telemetry: SteeringWheelTelemetry,
    dt?: number,
    elapsed?: number
  ) => void;

  if (enableLiveCockpit) {
    const realisticCockpit = buildRealisticCockpitInterior(
      livery,
      { ...spec, bodyScale: [1, 1, 1] },
      shared.carbonMat,
      isSoftwareGl
    );
    bodyGroup.add(realisticCockpit.cockpitGroup);
    steeringWheel = realisticCockpit.steeringWheel;
    rpmLedMats = realisticCockpit.rpmLedMats;
    updateSteeringWheelOledFn = realisticCockpit.updateTelemetry;
    ownedDisposables.push(realisticCockpit);
  } else {
    const fbWheel = buildButterflySteeringWheel(shared, livery, ownedDisposables, false);
    fbWheel.group.position.set(0, 0.55, 0.34);
    fbWheel.group.rotation.x = -0.32;
    bodyGroup.add(fbWheel.group);
    steeringWheel = fbWheel.group;
    rpmLedMats = fbWheel.rpmLedMats;
    updateSteeringWheelOledFn = fbWheel.updateOled;
  }

  // Driver helmet in fallback rig
  const helmetGroup = new THREE.Group();
  helmetGroup.position.set(0, 0.65, -0.08);
  const helmetMat = new THREE.MeshStandardMaterial({
    color: livery.helmetPrimary ?? livery.accentColor,
    roughness: 0.16,
    metalness: 0.35,
  });
  ownedDisposables.push(helmetMat);
  helmetGroup.add(new THREE.Mesh(shared.helmetShellGeo, helmetMat));
  const visor = new THREE.Mesh(shared.helmetVisorGeo, shared.visorMat);
  visor.position.set(0, 0.01, 0.02);
  helmetGroup.add(visor);
  bodyGroup.add(helmetGroup);

  const shadowDisc = createContactShadowMesh(shared, series);
  root.add(shadowDisc);

  let currentCastShadow = canCast;
  let currentLod: 0 | 1 | 2 = 0;
  let currentInCockpit = false;

  return {
    root,
    bodyGroup,
    wheels,
    rearFlap: spec.hasDrs ? rearWing : null,
    frontWing: frontWingGroup,
    driverHead: helmetGroup,
    steeringWheel,
    rpmLedMats,
    rainLightMat: null,
    brakeGlowMat: null,
    exhaustGlowMat: null,
    exhaustFlameMesh: null,
    exhaustFlameMat: null,
    vortexGroup: null,
    vortexMat: null,
    tireStripeMat,
    tireSidewallMat: null,
    sponsorDecalMat,
    numberPlateMat,
    caliperMat: null,
    bodyMat: paintMat,
    secondaryMat,
    accentMat,
    markingMat: accentMat,
    shadowDisc,
    series,
    isRealModel: false,
    setCastShadow: (enabled: boolean) => {
      const next = enabled && !isSoftwareGl;
      if (next === currentCastShadow) return;
      currentCastShadow = next;
      for (let i = 0; i < shadowCastMeshes.length; i++) {
        shadowCastMeshes[i].castShadow = next;
      }
    },
    setLodLevel: (level: 0 | 1 | 2) => {
      if (level === currentLod) return;
      currentLod = level;
      heroDetailGroup.visible = level === 0 || currentInCockpit;
      kitGroup.visible = level < 2 || currentInCockpit;
    },
    setCockpitView: (inCockpit: boolean) => {
      currentInCockpit = inCockpit;
      helmetGroup.visible = !inCockpit;
      if (inCockpit) {
        heroDetailGroup.visible = true;
        kitGroup.visible = true;
        steeringWheel.visible = true;
      }
    },
    setMirrorTexture: (tex: THREE.Texture | null) => {
      if (!playerMirrorMat) return;
      if (tex) {
        tex.wrapS = THREE.RepeatWrapping;
        tex.repeat.x = -1;
        tex.offset.x = 1;
        playerMirrorMat.map = tex;
        playerMirrorMat.emissive.setHex(0xffffff);
        playerMirrorMat.emissiveMap = tex;
        playerMirrorMat.emissiveIntensity = 0.88;
        playerMirrorMat.roughness = 0.08;
        playerMirrorMat.metalness = 0.14;
      } else {
        playerMirrorMat.map = null;
        playerMirrorMat.emissive.setHex(0x000000);
        playerMirrorMat.emissiveMap = null;
        playerMirrorMat.emissiveIntensity = 0;
        playerMirrorMat.roughness = 0.04;
        playerMirrorMat.metalness = 0.98;
      }
      playerMirrorMat.needsUpdate = true;
    },
    updateSteeringWheelOled: updateSteeringWheelOledFn,
    dispose: () => {
      ownedDisposables.forEach((m) => m.dispose());
    },
  };
}

export function updateCarRigAnimation(
  rig: CarRig,
  speedMs: number,
  steerAngle: number,
  aLong: number,
  aLat: number,
  drsActive: boolean,
  braking: boolean,
  roughSurface: boolean,
  dt: number,
  elapsed: number,
  brakeGlow = 0,
  frontWingDamage = 0,
  impactJolt = 0,
  detachedWheels?: [boolean, boolean, boolean, boolean],
  ersActive = false,
  frontWingDetached = false,
  physPitch?: number,
  physRoll?: number,
  groundClearance = 0,
  rpmNorm = 0.25,
  wheelCompressions?: [number, number, number, number],
  ersHarvesting = false,
  pitLimiterActive = false,
  trackWetness = 0
): void {
  const absSpeed = Math.abs(speedMs);
  const flDetached = detachedWheels?.[0] ?? false;
  const frDetached = detachedWheels?.[1] ?? false;
  const anyWheelDetached = flDetached || frDetached || (detachedWheels?.[2] ?? false) || (detachedWheels?.[3] ?? false);
  const airborne = groundClearance > 0.03;

  for (let i = 0; i < rig.wheels.length; i++) {
    const w = rig.wheels[i];
    const isDetached = detachedWheels?.[i] ?? false;
    w.steerPivot.visible = !isDetached;
    if (isDetached) continue;

    w.spinNode.rotation.x += (speedMs * dt) / w.radius;
    if (w.isFront) {
      w.steerPivot.rotation.y = steerAngle;
    }
    const sideSign = w.steerPivot.position.x >= 0 ? 1 : -1;
    const rollDeflection = airborne
      ? 0
      : wheelCompressions
      ? Math.max(-0.024, Math.min(0.024, wheelCompressions[i] ?? 0))
      : Math.max(-0.016, Math.min(0.016, aLat * 0.00055 * sideSign));
    const aeroSquat = airborne
      ? 0.028
      : -Math.min(0.014, (absSpeed / 95) * (absSpeed / 95) * 0.014);
    const vib =
      (!airborne && roughSurface && absSpeed > 4) || impactJolt > 0.1
        ? Math.sin(elapsed * 38 + w.phase) *
          (0.022 * Math.min(1, absSpeed / 38) + impactJolt * 0.032)
        : 0;
    const targetY = w.baseY + rollDeflection + aeroSquat + vib;
    w.steerPivot.position.y += (targetY - w.steerPivot.position.y) * Math.min(1, dt * 18);
  }

  const joltPitch = impactJolt > 0.05 ? Math.sin(elapsed * 45) * impactJolt * 0.045 : 0;
  const joltRoll = impactJolt > 0.05 ? Math.cos(elapsed * 52) * impactJolt * 0.055 : 0;
  const brokenPitchOffset = flDetached || frDetached ? 0.055 : 0;
  const brokenRollOffset = (frDetached ? -0.075 : 0) + (flDetached ? 0.075 : 0);
  const targetBodyY = anyWheelDetached && !airborne ? -0.095 : 0;
  const basePitch =
    physPitch !== undefined
      ? physPitch
      : Math.max(-0.048, Math.min(0.048, -aLong * 0.0016));
  const baseRoll =
    physRoll !== undefined
      ? physRoll
      : Math.max(-0.055, Math.min(0.055, -aLat * 0.0015));
  const targetPitch = basePitch + joltPitch + brokenPitchOffset;
  const targetRoll = baseRoll + joltRoll + brokenRollOffset;
  const damp = Math.min(1, dt * 12);
  const bodyAttitudeDamp = physPitch !== undefined ? Math.min(1, dt * 24) : damp;
  rig.bodyGroup.position.y += (targetBodyY - rig.bodyGroup.position.y) * damp;
  rig.bodyGroup.rotation.x += (targetPitch - rig.bodyGroup.rotation.x) * bodyAttitudeDamp;
  rig.bodyGroup.rotation.z += (targetRoll - rig.bodyGroup.rotation.z) * bodyAttitudeDamp;

  // Keep contact shadow glued to the asphalt plane underneath the car even during airborne crash launches
  const clampedClearance = Math.max(0, groundClearance);
  const desiredShadowY = -clampedClearance + 0.015;
  const desiredShadowScale = Math.max(0.55, 1 - clampedClearance * 0.16);
  if (
    Math.abs(rig.shadowDisc.position.y - desiredShadowY) > 0.001 ||
    Math.abs(rig.shadowDisc.scale.x - desiredShadowScale) > 0.001
  ) {
    rig.shadowDisc.position.y = desiredShadowY;
    rig.shadowDisc.scale.set(desiredShadowScale, desiredShadowScale, desiredShadowScale);
    rig.shadowDisc.updateMatrix();
  }

  if (rig.driverHead) {
    const headYaw = Math.max(-0.38, Math.min(0.38, steerAngle * 1.15));
    const headRoll = Math.max(-0.24, Math.min(0.24, steerAngle * 0.45 - aLat * 0.004)) + joltRoll * 1.6;
    const headPitch = Math.max(-0.18, Math.min(0.18, -aLong * 0.003)) + joltPitch * 1.8;
    rig.driverHead.rotation.y += (headYaw - rig.driverHead.rotation.y) * damp;
    rig.driverHead.rotation.z += (headRoll - rig.driverHead.rotation.z) * damp;
    rig.driverHead.rotation.x += (headPitch - rig.driverHead.rotation.x) * damp;
  }

  if (rig.steeringWheel) {
    rig.steeringWheel.rotation.z = -steerAngle * 3.2;
    const ledCount = rig.rpmLedMats.length;
    if (ledCount > 0) {
      const shiftFlash = rpmNorm > 0.94;
      const intensity = shiftFlash ? (Math.sin(elapsed * 38) > 0 ? 3.8 : 0.15) : 2.5;
      for (let i = 0; i < ledCount; i++) {
        const frac = ledCount === 1 ? 0 : i / (ledCount - 1);
        const thresh = 0.48 + frac * 0.46;
        rig.rpmLedMats[i].emissiveIntensity = shiftFlash || rpmNorm >= thresh ? intensity : 0;
      }
    }
  }

  if (rig.frontWing) {
    rig.frontWing.visible = !frontWingDetached;
    if (!frontWingDetached) {
      const aeroFlex = Math.min(0.018, (absSpeed / 92) * (absSpeed / 92) * 0.018);
      const dmgDroop = frontWingDamage * 0.032;
      const dmgTiltZ =
        frontWingDamage > 0.1
          ? frontWingDamage * 0.085 +
            Math.sin(elapsed * 44) * frontWingDamage * 0.016 * Math.min(1, absSpeed / 35)
          : 0;
      const nextRx = rig.frontWing.rotation.x + (aeroFlex + dmgDroop - rig.frontWing.rotation.x) * damp;
      rig.frontWing.rotation.x = nextRx;
      rig.frontWing.rotation.z += (dmgTiltZ - rig.frontWing.rotation.z) * damp;
      // Compensate for origin-baked FrontWing pivot (Z ~ 2.4m) so wing flexes about its own chord instead of diving underground
      rig.frontWing.position.y = Math.sin(nextRx) * 2.15;
    }
  }

  if (rig.rearFlap) {
    // +0.52 rad flattens the 33-deg sloped RearFlap_secondary airfoil horizontally when DRS opens
    const targetFlap = drsActive ? 0.52 : 0;
    rig.rearFlap.rotation.x += (targetFlap - rig.rearFlap.rotation.x) * Math.min(1, dt * 16);
  }

  if (rig.rainLightMat) {
    if (pitLimiterActive) {
      rig.rainLightMat.emissiveIntensity = Math.sin(elapsed * 50.26) > 0 ? 4.8 : 0.15;
    } else if (braking) {
      rig.rainLightMat.emissiveIntensity = 4.4;
    } else if (trackWetness > 0.25 || ersHarvesting) {
      // Authentic FIA 4 Hz rear rain / MGU-K energy harvesting warning strobe
      rig.rainLightMat.emissiveIntensity = Math.sin(elapsed * 25.13) > 0 ? 4.2 : 0.12;
    } else {
      rig.rainLightMat.emissiveIntensity = Math.sin(elapsed * 16) > 0 ? 1.5 : 0.2;
    }
  }

  if (rig.brakeGlowMat) {
    const g = Math.max(0, Math.min(1, brakeGlow));
    rig.brakeGlowMat.emissive.setRGB(
      1.0,
      0.06 + g * g * 0.44,
      0.01 + Math.max(0, g - 0.55) * 0.28
    );
    rig.brakeGlowMat.emissiveIntensity = g * 7.2;
  }

  if (rig.exhaustGlowMat) {
    const overrunPulse =
      braking && absSpeed > 32
        ? 2.4 + Math.max(0, Math.sin(elapsed * 44)) * 3.1
        : ersActive && absSpeed > 25
        ? 2.8 + Math.sin(elapsed * 52) * 0.8
        : absSpeed > 55
        ? 0.9
        : 0.12;
    rig.exhaustGlowMat.emissive.setHex(ersActive && !braking ? 0x38bdf8 : 0xff6a1a);
    rig.exhaustGlowMat.emissiveIntensity = overrunPulse;
  }

  if (rig.exhaustFlameMesh && rig.exhaustFlameMat) {
    const overrunBurst = braking && absSpeed > 34 ? Math.max(0, Math.sin(elapsed * 46)) : 0;
    const ersFlame = ersActive && absSpeed > 22 ? 0.65 + 0.35 * Math.sin(elapsed * 58) : 0;
    const flameIntensity = Math.max(overrunBurst, ersFlame * 0.85);
    if (flameIntensity > 0.08) {
      rig.exhaustFlameMesh.visible = true;
      const isErsPlume = ersActive && !braking;
      if (rig.exhaustFlameMat instanceof THREE.ShaderMaterial) {
        rig.exhaustFlameMat.uniforms.uTime.value = elapsed;
        rig.exhaustFlameMat.uniforms.uIntensity.value = Math.min(1.0, flameIntensity);
        rig.exhaustFlameMat.uniforms.uErsMode.value = isErsPlume ? 1.0 : 0.0;
      } else {
        rig.exhaustFlameMat.opacity = Math.min(0.92, flameIntensity * 0.85);
        rig.exhaustFlameMat.color.setHex(isErsPlume ? 0x66ccff : 0xff8c2b);
      }
      const lenScale = 0.72 + flameIntensity * 1.25;
      rig.exhaustFlameMesh.scale.set(0.88 + flameIntensity * 0.32, 0.88 + flameIntensity * 0.32, lenScale);
    } else {
      rig.exhaustFlameMesh.visible = false;
    }
  }

  if (rig.vortexGroup && rig.vortexMat) {
    const speedFactor = Math.max(0, (absSpeed - 65) / 28);
    const cornerBoost = Math.min(1, Math.abs(aLat) / 28) * 0.5;
    const vortexAlpha = Math.min(0.28, speedFactor * (0.14 + cornerBoost) * (drsActive ? 0.45 : 1.0));
    if (vortexAlpha > 0.015) {
      rig.vortexGroup.visible = true;
      rig.vortexMat.opacity = vortexAlpha;
      const pulse = 0.92 + Math.sin(elapsed * 24) * 0.08;
      rig.vortexGroup.scale.set(1, 1, (0.75 + speedFactor * 0.55) * pulse);
    } else {
      rig.vortexGroup.visible = false;
    }
  }
}
