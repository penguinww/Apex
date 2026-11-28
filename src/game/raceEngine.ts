import * as THREE from 'three';
import {
  F1AudioEngine,
  type EngineAudioTelemetry,
  type SpatialRivalVoiceInput,
} from './audio';
import {
  CAR_SERIES_SPECS,
  applyLiveryToCarRig,
  applyTireCompoundToCarRig,
  buildFallbackCarRig,
  buildRealCarRig,
  disposeSharedCarResources,
  preloadF1CarModel,
  updateCarRigAnimation,
  type CarRig,
  type CarSeries,
  type SteeringWheelTelemetry,
} from './carFactory';
import {
  DEFAULT_GRAPHICS_TUNING,
  GRAPHICS_PRESETS,
  computeAdaptiveDprScale,
  createDynamicSkyEnvMap,
  createPostProcessingPipeline,
  detectMobileGpu,
  loadHdrEnvMapAsync,
  resolveInitialGraphicsQuality,
  saveGraphicsQuality,
  type GraphicsQuality,
  type GraphicsTuningOverrides,
  type PostProcessingPipeline,
} from './graphics';
import { DEFAULT_LIVERY, SHOWCASE_LIVERIES } from './liveries';
import {
  ASSIST_PRESETS,
  SERIES_PHYSICS,
  TIRE_COMPOUNDS,
  applyLapTireWear,
  createInitialCarState,
  getTireHealthStatus,
  getWeatherWetness,
  nextTireCompound,
  stepCarPhysics,
  type AssistPresetId,
  type CarPhysicsState,
  type ControlInputs,
  type TireCompound,
  type TireHealthStatus,
  type WeatherCondition,
} from './physics';
import {
  createRaceParticleSystem,
  type RaceParticleSystem,
} from './particles';
import {
  createRaceSession,
  stepRaceSession,
  type MarshalFlag,
  type RacePhase,
  type RaceSessionState,
  type RaceSessionTelemetryInput,
  type RemoteStandingInput,
  type SectorColor,
  type StandingEntry,
} from './raceRules';
import type { RemoteTelemetryUpdate } from './multiplayerClient';
import type { PlayerTelemetryPacket, RoomPlayer } from '../multiplayer/types';
import {
  createRivalGrid,
  getGridSlotSpec,
  resolveCarCollisions,
  stepRivals,
  type AiDifficulty,
  type CarCollisionEvent,
  type RivalState,
} from './rivals';
import {
  preloadWorldModels,
  type WorldModelLibrary,
} from './modelRegistry';
import { buildTrackScenery, type SceneryRig } from './scenery';
import {
  createSkyDome,
  createSpeedShaderOverlay,
  type LightingPreset,
} from './shaders';
import { createProceduralTextures } from './textures';
import {
  TRACK,
  elevationSlopeAt,
  fetchTrackData,
  getTrackBounds,
  sampleAt,
  wrapU,
  type TrackBounds,
  type TrackData,
} from './track';
import {
  DEFAULT_TRACK_SLUG,
  getKitLabel,
  getTrackCatalogEntry,
  type TrackCatalogEntry,
  type TrackKit,
} from './tracksCatalog';

export type CameraMode = 'cockpit' | 'helmet' | 'tcam' | 'nose' | 'chase';

export type ShowroomFocus = 'hero' | 'wheels' | 'cockpit' | 'grid';

export const CAMERA_MODE_ORDER: readonly CameraMode[] = [
  'cockpit',
  'helmet',
  'tcam',
  'nose',
  'chase',
];

export const CAMERA_MODE_LABELS: Record<CameraMode, string> = {
  cockpit: 'COCKPIT',
  helmet: 'HELMET',
  tcam: 'T-CAM',
  nose: 'NOSE',
  chase: 'CHASE',
};

export const MIN_BASE_FOV = 55;
export const MAX_BASE_FOV = 105;
export const DEFAULT_BASE_FOV = 74;

export function clampBaseFov(deg: number): number {
  if (!Number.isFinite(deg)) return DEFAULT_BASE_FOV;
  return Math.max(MIN_BASE_FOV, Math.min(MAX_BASE_FOV, Math.round(deg)));
}

export function nextCameraMode(current: CameraMode): CameraMode {
  const idx = CAMERA_MODE_ORDER.indexOf(current);
  return CAMERA_MODE_ORDER[(idx + 1) % CAMERA_MODE_ORDER.length];
}

export function isFirstPersonCamera(mode: CameraMode): boolean {
  return mode === 'cockpit' || mode === 'helmet';
}

/**
 * Computes optimal WebGL pixel ratio:
 * - Never supersamples above the screen's actual physical `devicePixelRatio` (eliminates 4K over-rendering on 1x monitors)
 * - Caps total shaded pixels to protect GPU fill-rate on ultra-wide / 5K Retina displays
 * - Smoothly applies Adaptive Dynamic Resolution Scaling (`dynamicResScale`, 0.76..1.0)
 */
export function resolveOptimalDpr(
  nativeDevicePixelRatio: number,
  quality: GraphicsQuality,
  isMobile: boolean,
  isSoftwareGl: boolean,
  dynamicResScale = 1.0,
  cssWidth = 1280,
  cssHeight = 720
): number {
  if (isSoftwareGl) return 1.0;
  const cfg = GRAPHICS_PRESETS[quality];
  const maxDpr = isMobile ? cfg.mobileMaxDpr : cfg.maxDpr;
  const nativeClamped = Math.min(maxDpr, Math.max(1.0, nativeDevicePixelRatio || 1.0));

  const area = Math.max(1, cssWidth * cssHeight);
  const maxPixels = isMobile
    ? quality === 'ultra'
      ? 2_600_000
      : 2_000_000
    : quality === 'ultra'
    ? 4_200_000
    : quality === 'high'
    ? 3_200_000
    : 2_200_000;
  const budgetDpr = Math.sqrt(maxPixels / area);
  const effectiveBase = Math.min(nativeClamped, Math.max(1.0, budgetDpr));
  return Math.max(0.85, Math.round(effectiveBase * dynamicResScale * 100) / 100);
}

function loadSavedBaseFov(): number {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return DEFAULT_BASE_FOV;
    const raw = window.localStorage.getItem('apex_base_fov');
    if (!raw) return DEFAULT_BASE_FOV;
    return clampBaseFov(Number(raw));
  } catch {
    return DEFAULT_BASE_FOV;
  }
}

function loadSavedTransparentHalo(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem('apex_transparent_halo') === '1';
  } catch {
    return false;
  }
}

export interface MiniCarDot {
  u: number;
  x: number;
  y: number;
  isPlayer: boolean;
  isHuman?: boolean;
  color: string;
}

export interface MinimapGeometry {
  bounds: TrackBounds;
  points: string;
  startX: number;
  startY: number;
}

export function projectPointToMinimap(
  x: number,
  z: number,
  bounds: TrackBounds
): { x: number; y: number } {
  const span = Math.max(1, bounds.span);
  const mx = 50 + ((x - bounds.centerX) / span) * 76;
  const my = 50 + ((z - bounds.centerZ) / span) * 76;
  return {
    x: Math.round(mx * 10) / 10,
    y: Math.round(my * 10) / 10,
  };
}

export function buildMinimapGeometry(track: TrackData): MinimapGeometry {
  const bounds = getTrackBounds(track);
  const pts: string[] = [];
  const step = Math.max(1, Math.floor(track.samples.length / 140));
  for (let i = 0; i < track.samples.length; i += step) {
    const s = track.samples[i];
    const p = projectPointToMinimap(s.x, s.z, bounds);
    pts.push(`${p.x},${p.y}`);
  }
  const s0 = sampleAt(track.startLineU ?? 0, track);
  const startPt = projectPointToMinimap(s0.x, s0.z, bounds);
  return {
    bounds,
    points: pts.join(' '),
    startX: startPt.x,
    startY: startPt.y,
  };
}

export interface RaceHudSnapshot {
  phase: RacePhase;
  trackSlug: string;
  round: number;
  grandPrix: string;
  circuitName: string;
  city: string;
  country: string;
  lengthKm: number;
  catalogLaps: number;
  selectedLaps: number;
  kit: TrackKit;
  kitLabel: string;
  series: CarSeries;
  liveryId: string;
  lighting: LightingPreset;
  graphicsQuality: GraphicsQuality;
  cameraMode: CameraMode;
  baseFov: number;
  transparentHalo: boolean;
  minimalHud: boolean;
  muted: boolean;
  modelLoaded: boolean;
  worldModelsLoaded: boolean;
  loadingTrack: boolean;
  aiDifficulty: AiDifficulty;
  weather: WeatherCondition;
  assistPreset: AssistPresetId;

  // Live race telemetry & tire wear status
  speedKmh: number;
  gear: number;
  rpmNorm: number;
  ersBattery: number;
  ersActive: boolean;
  ersHarvesting: boolean;
  inDrsZone: boolean;
  drsActive: boolean;
  drsDetectionArmed: boolean;
  slipstreamActive: boolean;
  tireTemp: number;
  tireCompound: TireCompound;
  tireHealth: number;
  tireStatus: TireHealthStatus;
  flatSpot: number;
  brakeBias: number;
  inPitLane: boolean;
  pitLimiterActive: boolean;
  pitStopTimer: number;
  pitRequested: boolean;
  nextPitCompound: TireCompound;
  damage: number;
  frontWingDamage: number;
  retired: boolean;
  surface: string;
  cornerName: string;

  // Race progress, FIA sector splits, flags & timing
  position: number;
  totalCars: number;
  currentLap: number;
  totalLaps: number;
  raceTimeSec: number;
  currentLapTimeSec: number;
  bestLapTimeSec: number | null;
  lastLapTimeSec: number | null;
  sectorColors: [SectorColor, SectorColor, SectorColor];
  lastSectorTimes: [number | null, number | null, number | null];
  flagStatus: MarshalFlag;
  trackLimitsWarnings: number;
  timePenaltySec: number;
  gapAheadSec: number | null;
  radioMessage: string;
  redLights: number;
  lightsOut: boolean;
  lightsBannerTimer: number;
  launchNotice: string;
  lapNotice: string;
  standings: StandingEntry[];
  miniDots: MiniCarDot[];
  mapTrackPoints: string;
  mapStartX: number;
  mapStartY: number;
  battledRivalIds: string[];

  // Debug / test inspection fields
  playerX: number;
  playerZ: number;
  playerHeading: number;
  playerLapProgress: number;
  activeSparks?: number;
  totalCollisionSparks?: number;
  loadedAudioSamples?: number;
  totalAudioSamples?: number;
  multiplayerActive?: boolean;
  remoteHumanCount?: number;
}

interface RemoteHumanEntity {
  id: string;
  name: string;
  liveryId: string;
  teamName: string;
  swatchHex: string;
  gridSlot: number;
  rig: CarRig;
  badgeSprite: THREE.Sprite;
  x: number;
  y: number;
  z: number;
  heading: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetHeading: number;
  vx: number;
  vz: number;
  speedMs: number;
  steerAngle: number;
  drsActive: boolean;
  brakeGlow: number;
  u: number;
  lapProgress: number;
  finishTimeSec: number | null;
  retired: boolean;
  frontWingDamage: number;
  detachedWheels: [boolean, boolean, boolean, boolean];
  lastPacketAt: number;
}

function createDriverBadgeSprite(driverName: string, swatchHex: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 64);
    ctx.fillStyle = 'rgba(9, 13, 20, 0.86)';
    ctx.beginPath();
    ctx.roundRect(10, 10, 236, 44, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.9)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Team color bar
    ctx.fillStyle = swatchHex || '#22d3ee';
    ctx.fillRect(20, 19, 10, 26);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 24px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';
    ctx.fillText(driverName.slice(0, 12), 40, 33);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.position.set(0, 2.05, 0);
  sprite.scale.set(2.9, 0.72, 1);
  return sprite;
}

function shortestAngleDelta(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class ApexRaceEngine {
  private container: HTMLElement;
  private onSnapshot: (snap: RaceHudSnapshot) => void;
  private onContextLost: (lost: boolean) => void;

  public readonly isSoftwareGl: boolean;
  public readonly isMobileGpu: boolean;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly audio: F1AudioEngine;

  private hemiLight: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private dynamicFloodLights: THREE.PointLight[] = [];
  private carActionLight: THREE.PointLight;
  private carLightFlash = 0;
  private envMapCache = new Map<LightingPreset, THREE.Texture>();
  private postFx: PostProcessingPipeline;
  private skyDome: ReturnType<typeof createSkyDome>;
  private speedOverlay: ReturnType<typeof createSpeedShaderOverlay>;
  private textures: ReturnType<typeof createProceduralTextures>;
  private scenery: SceneryRig;
  private particles: RaceParticleSystem;

  private carTemplate: THREE.Group | null = null;
  private worldModels: WorldModelLibrary | null = null;
  private playerRig: CarRig;
  private rivalRigs: CarRig[] = [];

  private activeCatalog: TrackCatalogEntry = getTrackCatalogEntry(DEFAULT_TRACK_SLUG);
  private activeTrack: TrackData = TRACK;
  private minimapGeo: MinimapGeometry = buildMinimapGeometry(TRACK);

  private series: CarSeries = 'f1';
  private liveryId = DEFAULT_LIVERY.id;
  private tireCompound: TireCompound = 'soft';
  private aiDifficulty: AiDifficulty = 'easy';
  private weather: WeatherCondition = 'dry';
  private assistPreset: AssistPresetId = 'sport';
  private brakeBias = 0.56;
  private pitRequested = false;
  private nextPitCompound: TireCompound = 'medium';
  private radioMessage = '';
  private radioTimer = 0;
  private radioWarnedWornTires = false;
  private radioAnnouncedDrsLap2 = false;
  private lastInPitLane = false;
  private scratchSessionTelemetry: RaceSessionTelemetryInput = {
    surface: 'asphalt',
    speedMs: 0,
    throttle: 0,
    inPitLane: false,
  };
  private lighting: LightingPreset = this.activeCatalog.defaultLighting;
  private graphicsQuality: GraphicsQuality;
  private cameraMode: CameraMode = 'cockpit';
  private baseFov: number = loadSavedBaseFov();
  private transparentHalo: boolean = loadSavedTransparentHalo();
  private minimalHud = false;
  private selectedLaps = 3;
  private modelLoaded = false;
  private worldModelsLoaded = false;
  private loadingTrack = false;
  private trackLoadSeq = 0;
  private rivalryHeatMap: Record<string, number> = {};

  // Live 3D Rear-View Wing Mirror pass (desktop High/Ultra in Cockpit & Helmet POV)
  private rearMirrorCamera = new THREE.PerspectiveCamera(54, 2.0, 0.25, 240);
  private rearMirrorTarget: THREE.WebGLRenderTarget | null = null;
  private mirrorFrameCounter = 0;
  private mirrorTextureBound = false;
  private oledUpdateAccum = 0;

  // Interactive 3D Pit-Lane / Grid Showroom orbit state (active during phase === 'title')
  private showroomYaw = 0.62;
  private showroomTargetYaw = 0.62;
  private showroomPitch = 0.24;
  private showroomTargetPitch = 0.24;
  private showroomDist = 5.9;
  private showroomTargetDist = 5.9;
  private showroomLookZ = 0.35;
  private showroomTargetLookZ = 0.35;
  private showroomLookY = 0.56;
  private showroomTargetLookY = 0.56;
  private showroomDragging = false;
  private showroomLastX = 0;
  private showroomLastY = 0;
  private showroomLastInteractTime = -10;

  private playerPhysics!: CarPhysicsState;
  private rivals: RivalState[] = [];
  private remoteHumans = new Map<string, RemoteHumanEntity>();
  private multiplayerActive = false;
  private multiplayerAiCount = 22;
  private multiplayerPlayerSlot = 22;
  private session!: RaceSessionState;

  private keys = new Set<string>();
  private touchInputs: ControlInputs = { throttle: 0, brake: 0, steer: 0, ers: false };
  private cameraTrauma = 0;
  private skidMarkAccum = 0;
  private collisionEvent: CarCollisionEvent = {
    intensity: 0,
    relativeSpeedKmh: 0,
    contactX: 0,
    contactY: 0,
    contactZ: 0,
    isNoseImpact: false,
    rivalCode: '',
    rivalId: '',
  };
  private smoothCamPos = new THREE.Vector3();
  private smoothLookTarget = new THREE.Vector3();
  private smoothLateralLean = 0;
  private smoothHeadLong = 0;
  private smoothHeadLat = 0;
  private smoothLookApexYaw = 0;
  private smoothBrakeFov = 0;
  private camInitialized = false;

  // Scratch vectors & buffers (zero-GC in rAF)
  private scratchCamGoal = new THREE.Vector3();
  private scratchLookGoal = new THREE.Vector3();
  private scratchUp = new THREE.Vector3(0, 1, 0);
  private scratchFloodIdx = new Int32Array(4);
  private lastFloodSearchX = Number.NaN;
  private lastFloodSearchZ = Number.NaN;
  private lastFloodLighting: LightingPreset | '' = '';
  private lastFloodCount = -1;
  private scratchInputs: ControlInputs = {
    throttle: 0,
    brake: 0,
    steer: 0,
    ers: false,
    drsRequested: true,
    slipstreamFactor: 0,
    currentLap: 1,
  };
  private scratchRemoteStandings: RemoteStandingInput[] = [];
  private scratchSunWorld = new THREE.Vector3();
  private scratchCamFwd = new THREE.Vector3();
  private scratchWheelSurfaces: [string, string, string, string] = [
    'asphalt',
    'asphalt',
    'asphalt',
    'asphalt',
  ];
  private scratchWheelComp: [number, number, number, number] = [0.35, 0.35, 0.35, 0.35];
  private scratchAudioTelemetry: EngineAudioTelemetry = {
    brake: 0,
    brakeGlow: 0,
    brakeLockup: 0,
    revLimiterActive: false,
    engineLoad: 0,
    downshiftBlip: false,
    shiftCutTimer: 0,
    drsActive: false,
    inDrsZone: false,
    bottoming: 0,
    series: 'f1',
    dt: 0.016,
    wheelSurfaces: ['asphalt', 'asphalt', 'asphalt', 'asphalt'],
  };
  private scratchRivalAudio: SpatialRivalVoiceInput[] = [];
  private scratchOledTelemetry: SteeringWheelTelemetry = {
    speedKmh: 0,
    gear: 1,
    rpmNorm: 0.22,
    ersBattery: 1,
    ersActive: false,
    drsActive: false,
    inDrsZone: false,
    tireCompound: 'soft',
    tireHealth: 1,
    tireTempC: 90,
    lapTimeSec: 0,
    bestLapSec: null,
    currentLap: 1,
    totalLaps: 3,
    brakeGlow: 0,
    surface: 'asphalt',
    damage: 0,
  };
  private scratchShadowMask = new Uint8Array(32);
  private scratchShadowTopIdx = new Int32Array(8);
  private scratchShadowTopDist = new Float64Array(8);
  private showroomShadowFrame = 0;
  private dynamicResScale = 1.0;
  private frameTimeEmaMs = 16.6;
  private lastAdaptiveCheck = 0;
  private graphicsTuning: GraphicsTuningOverrides = { ...DEFAULT_GRAPHICS_TUNING };
  private customTuningActive = false;

  private frameId = 0;
  private timerId = 0;
  private lastTime = performance.now();
  private elapsed = 0;
  private lastHudEmit = 0;
  private disposed = false;

  constructor(
    container: HTMLElement,
    onSnapshot: (snap: RaceHudSnapshot) => void,
    onContextLost: (lost: boolean) => void
  ) {
    this.container = container;
    this.onSnapshot = onSnapshot;
    this.onContextLost = onContextLost;

    this.isSoftwareGl = detectSoftwareWebGL();
    this.isMobileGpu = detectMobileGpu();
    this.graphicsQuality = resolveInitialGraphicsQuality(this.isSoftwareGl, this.isMobileGpu);
    const gfxCfg = GRAPHICS_PRESETS[this.graphicsQuality];
    this.audio = new F1AudioEngine();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.88;
    const targetDpr = this.computeTargetDpr();
    const initW = container.clientWidth || window.innerWidth;
    const initH = Math.max(1, container.clientHeight || window.innerHeight);
    this.renderer.setPixelRatio(targetDpr);
    this.renderer.setSize(initW, initH);
    this.renderer.shadowMap.enabled = gfxCfg.shadowsEnabled && !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xb8d8f8);
    this.scene.fog = new THREE.Fog(0xb8d8f8, 380, 2400);

    const aspect = initW / initH;
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.035, 7600);
    this.scene.add(this.camera);

    this.hemiLight = new THREE.HemisphereLight(0xd2e7ff, 0x3b542a, 0.78);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1d0, 2.35);
    this.sunLight.position.set(180, 290, 140);
    this.sunLight.castShadow = gfxCfg.shadowsEnabled && !this.isSoftwareGl;
    const shadowRes = this.isSoftwareGl
      ? 1024
      : this.isMobileGpu
      ? gfxCfg.mobileShadowMapSize
      : gfxCfg.shadowMapSize;
    const frustumHalf = gfxCfg.shadowFrustumHalf;
    this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.sunLight.shadow.camera.left = -frustumHalf;
    this.sunLight.shadow.camera.right = frustumHalf;
    this.sunLight.shadow.camera.top = frustumHalf;
    this.sunLight.shadow.camera.bottom = -frustumHalf;
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 750;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.018;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Sculpted 3-point automotive fill / rim light opposite the sun for crisp sidepod & wing definition
    this.rimLight = new THREE.DirectionalLight(0xaad2ff, 0.50);
    this.rimLight.position.set(-160, 120, -140);
    this.scene.add(this.rimLight);
    this.scene.add(this.rimLight.target);

    // Pooled dynamic overhead stadium floodlights for live specular gleams on night & golden-hour circuits
    for (let i = 0; i < 4; i++) {
      const fl = new THREE.PointLight(0xfff2d6, 0, 58, 1.65);
      fl.position.set(0, -100, 0);
      this.scene.add(fl);
      this.dynamicFloodLights.push(fl);
    }

    // Dynamic car underbody / rear action light (illuminates asphalt during spark showers, flames & impacts)
    this.carActionLight = new THREE.PointLight(0xffae42, 0, 15, 2.0);
    this.carActionLight.position.set(0, -100, 0);
    this.scene.add(this.carActionLight);

    this.skyDome = createSkyDome(this.isMobileGpu);
    this.scene.add(this.skyDome.mesh);
    this.speedOverlay = createSpeedShaderOverlay(this.camera);

    this.audio.setLowPowerMode(this.isMobileGpu);
    this.audio.setCameraMode(this.cameraMode);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso, this.isMobileGpu);
    this.scenery = buildTrackScenery(
      this.scene,
      this.activeTrack,
      this.activeCatalog,
      this.textures,
      this.isSoftwareGl,
      {
        sceneryShadows: gfxCfg.sceneryShadows,
        volumetricFloodCones: gfxCfg.volumetricFloodCones,
        quality: this.graphicsQuality,
        isMobile: this.isMobileGpu,
        models: this.worldModels,
      }
    );
    this.particles = createRaceParticleSystem(
      this.scene,
      this.isSoftwareGl,
      this.textures.smokeSprite,
      gfxCfg.particleScale
    );

    this.postFx = createPostProcessingPipeline(
      this.renderer,
      this.scene,
      this.camera,
      initW,
      initH,
      targetDpr,
      this.graphicsQuality,
      this.isMobileGpu
    );

    const playerLivery = SHOWCASE_LIVERIES.find((l) => l.id === this.liveryId) ?? DEFAULT_LIVERY;
    this.playerRig = buildFallbackCarRig(
      playerLivery,
      this.textures,
      true,
      this.isSoftwareGl,
      this.series,
      this.tireCompound,
      true
    );
    this.scene.add(this.playerRig.root);

    this.resetGridState('title');
    this.applyLighting(this.activeCatalog.defaultLighting);

    this.precompileSceneShaders();

    preloadF1CarModel().then((template) => {
      if (this.disposed || !template) return;
      this.carTemplate = template;
      this.rebuildAllCarRigs();
      this.modelLoaded = true;
      this.renderer.shadowMap.needsUpdate = true;
      this.precompileSceneShaders();
      this.emitSnapshot(true);
    });

    preloadWorldModels(this.isMobileGpu).then((lib) => {
      if (this.disposed) return;
      this.worldModels = lib;
      this.worldModelsLoaded = true;
      if (lib.loadedCount > 0) {
        const curGfx = GRAPHICS_PRESETS[this.graphicsQuality];
        this.scenery.dispose();
        this.scenery = buildTrackScenery(
          this.scene,
          this.activeTrack,
          this.activeCatalog,
          this.textures,
          this.isSoftwareGl,
          {
            sceneryShadows: curGfx.sceneryShadows,
            volumetricFloodCones: curGfx.volumetricFloodCones,
            quality: this.graphicsQuality,
            isMobile: this.isMobileGpu,
            models: this.worldModels,
          }
        );
        this.scenery.setTrackWetness(this.graphicsTuning.trackWetness ?? 0);
        this.invalidateFloodCache();
        this.applyLighting(this.lighting);
        this.renderer.shadowMap.needsUpdate = true;
        this.precompileSceneShaders();
      }
      this.emitSnapshot(true);
    });

    this.attachEvents();
    this.syncBodyState();
    this.emitSnapshot(true);
    this.postFx.render();
    (window as unknown as { __apexEngine?: ApexRaceEngine }).__apexEngine = this;
    this.startLoop();
  }

  private precompileSceneShaders(): void {
    if (this.isSoftwareGl || this.disposed) return;
    const r = this.renderer as THREE.WebGLRenderer & {
      compileAsync?: (scene: THREE.Object3D, camera: THREE.Camera) => Promise<unknown>;
    };
    if (typeof r.compileAsync === 'function') {
      void r.compileAsync(this.scene, this.camera).catch(() => {
        this.renderer.compile(this.scene, this.camera);
      });
    } else {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  private computeTargetDpr(): number {
    const cssW = this.container?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280);
    const cssH = Math.max(
      1,
      this.container?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720)
    );
    const nativeDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return resolveOptimalDpr(
      nativeDpr,
      this.graphicsQuality,
      this.isMobileGpu,
      this.isSoftwareGl,
      this.dynamicResScale,
      cssW,
      cssH
    );
  }

  private getOrCreateEnvMap(preset: LightingPreset): THREE.Texture {
    let tex = this.envMapCache.get(preset);
    if (!tex) {
      tex = createDynamicSkyEnvMap(this.renderer, preset);
      this.envMapCache.set(preset, tex);
      if (!this.isMobileGpu) {
        loadHdrEnvMapAsync(this.renderer, preset, (hdrPmrem) => {
          if (this.disposed) {
            hdrPmrem.dispose();
            return;
          }
          const prev = this.envMapCache.get(preset);
          this.envMapCache.set(preset, hdrPmrem);
          if (this.lighting === preset) {
            this.scene.environment = hdrPmrem;
          }
          if (prev && prev !== hdrPmrem) {
            prev.dispose();
          }
        });
      }
    }
    return tex;
  }

  private buildCarRigForLivery(
    livery: (typeof SHOWCASE_LIVERIES)[number],
    castShadow: boolean,
    isPlayer = false,
    compound: TireCompound = 'soft'
  ): CarRig {
    const gfxCfg = GRAPHICS_PRESETS[this.graphicsQuality];
    const shouldCast = castShadow && gfxCfg.shadowsEnabled && !this.isSoftwareGl;
    if (this.carTemplate) {
      return buildRealCarRig(
        this.carTemplate,
        livery,
        this.textures,
        shouldCast,
        this.isSoftwareGl,
        this.series,
        compound,
        isPlayer && gfxCfg.wingtipVortices,
        !isPlayer && this.isMobileGpu,
        isPlayer
      );
    }
    return buildFallbackCarRig(
      livery,
      this.textures,
      shouldCast,
      this.isSoftwareGl,
      this.series,
      compound,
      isPlayer
    );
  }

  private rebuildAllCarRigs(): void {
    const playerLivery = SHOWCASE_LIVERIES.find((l) => l.id === this.liveryId) ?? DEFAULT_LIVERY;
    const gfxCfg = GRAPHICS_PRESETS[this.graphicsQuality];
    const rivalCastShadow = gfxCfg.rivalShadows && gfxCfg.shadowsEnabled;
    const rivalCompounds: TireCompound[] = ['soft', 'medium', 'hard'];

    this.scene.remove(this.playerRig.root);
    this.playerRig.dispose();
    this.playerRig = this.buildCarRigForLivery(playerLivery, true, true, this.tireCompound);
    this.mirrorTextureBound = false;
    this.scene.add(this.playerRig.root);
    this.syncPlayerCockpitVisibility();

    for (let i = 0; i < this.rivalRigs.length; i++) {
      this.scene.remove(this.rivalRigs[i].root);
      this.rivalRigs[i].dispose();
    }
    this.rivalRigs = this.rivals.map((r, idx) => {
      const rig = this.buildCarRigForLivery(
        r.livery,
        rivalCastShadow,
        false,
        r.phys?.tireCompound ?? rivalCompounds[idx % rivalCompounds.length]
      );
      this.scene.add(rig.root);
      return rig;
    });

    for (const remote of this.remoteHumans.values()) {
      const liv = SHOWCASE_LIVERIES.find((l) => l.id === remote.liveryId) ?? DEFAULT_LIVERY;
      this.scene.remove(remote.rig.root);
      remote.rig.dispose();
      const nextRig = this.buildCarRigForLivery(liv, rivalCastShadow, false, 'soft');
      nextRig.root.add(remote.badgeSprite);
      remote.rig = nextRig;
      this.scene.add(nextRig.root);
    }

    this.syncCarMeshes();
  }

  private resetGridState(targetPhase: RacePhase): void {
    const track = this.activeTrack;
    const startU = track.startLineU ?? 0;

    const aiCount = this.multiplayerActive ? this.multiplayerAiCount : 22;
    const wetness = this.getEffectiveWetness();
    this.rivals = createRivalGrid(track, this.liveryId, aiCount, this.rivalryHeatMap, wetness);

    // In multiplayer, human players start at the front slots (P1..P8) and AI fillers line up behind them
    const totalGridCars = this.multiplayerActive
      ? Math.max(1, this.remoteHumans.size + 1 + aiCount)
      : this.rivals.length + 1;
    const playerSlotIndex = this.multiplayerActive ? this.multiplayerPlayerSlot : 22;
    const playerSlot = getGridSlotSpec(playerSlotIndex);
    const playerRelU = playerSlot.distOffset / track.trackLength;
    const playerU = wrapU(startU + playerRelU);
    const s = sampleAt(playerU, track);
    const heading = Math.atan2(s.tx, s.tz);
    const startIdx = Math.floor(playerU * track.samples.length) % track.samples.length;

    // If multiplayer has AI fillers, shift AI rivals behind human grid slots
    if (this.multiplayerActive && this.rivals.length > 0) {
      const humanCount = this.remoteHumans.size + 1;
      for (let i = 0; i < this.rivals.length; i++) {
        const slot = getGridSlotSpec(humanCount + i);
        const relU = slot.distOffset / track.trackLength;
        const u = wrapU(startU + relU);
        const rs = sampleAt(u, track);
        const rHead = Math.atan2(rs.tx, rs.tz);
        const r = this.rivals[i];
        r.u = u;
        r.lapProgress = relU;
        r.lateral = slot.lateralOffset;
        r.x = rs.x + rs.rx * slot.lateralOffset;
        r.y = rs.y;
        r.z = rs.z + rs.rz * slot.lateralOffset;
        r.heading = rHead;
        r.phys.x = r.x;
        r.phys.y = r.y;
        r.phys.z = r.z;
        r.phys.heading = rHead;
        r.phys.u = u;
        r.phys.lateralOffset = slot.lateralOffset;
        r.phys.trackIdx = Math.floor(u * track.samples.length) % track.samples.length;
      }
    }

    this.playerPhysics = createInitialCarState(
      s.x + s.rx * playerSlot.lateralOffset,
      s.y,
      s.z + s.rz * playerSlot.lateralOffset,
      heading,
      startIdx,
      playerU,
      playerSlot.lateralOffset,
      this.tireCompound
    );
    this.playerPhysics.brakeBias = this.brakeBias;
    this.pitRequested = false;
    this.lastInPitLane = false;
    this.radioMessage = '';
    this.radioTimer = 0;
    this.radioWarnedWornTires = false;
    this.radioAnnouncedDrsLap2 = false;

    // Place remote human cars on their assigned starting grid slots
    for (const remote of this.remoteHumans.values()) {
      const slot = getGridSlotSpec(remote.gridSlot);
      const relU = slot.distOffset / track.trackLength;
      const ru = wrapU(startU + relU);
      const rs = sampleAt(ru, track);
      const rHead = Math.atan2(rs.tx, rs.tz);
      remote.x = rs.x + rs.rx * slot.lateralOffset;
      remote.y = rs.y;
      remote.z = rs.z + rs.rz * slot.lateralOffset;
      remote.heading = rHead;
      remote.targetX = remote.x;
      remote.targetY = remote.y;
      remote.targetZ = remote.z;
      remote.targetHeading = rHead;
      remote.vx = 0;
      remote.vz = 0;
      remote.speedMs = 0;
      remote.u = ru;
      remote.lapProgress = relU;
      remote.finishTimeSec = null;
      remote.retired = false;
      remote.frontWingDamage = 0;
      remote.detachedWheels = [false, false, false, false];
    }

    // Use deterministic hold duration (0.85s) in multiplayer so all clients get Lights Out together
    const holdOverride = this.multiplayerActive ? 0.85 : undefined;
    this.session = createRaceSession(this.selectedLaps, startU, playerRelU, track, holdOverride);
    this.session.totalCars = totalGridCars;
    this.session.playerPosition = Math.min(totalGridCars, playerSlotIndex + 1);
    this.session.phase = targetPhase;
    this.session.previousActivePhase = targetPhase === 'racing' ? 'racing' : 'countdown';
    this.scenery.setStartLights(0, false);

    // Ensure rival rigs count matches rivals
    if (this.rivalRigs.length !== this.rivals.length) {
      this.rebuildAllCarRigs();
    } else {
      for (let i = 0; i < this.rivals.length; i++) {
        applyLiveryToCarRig(this.rivalRigs[i], this.rivals[i].livery);
        applyTireCompoundToCarRig(this.rivalRigs[i], this.rivals[i].phys.tireCompound);
      }
      this.syncCarMeshes();
    }

    this.particles.clear();
    this.cameraTrauma = 0;
    this.camInitialized = false;
    this.snapCameraImmediate();
    this.syncBodyState();
  }

  private syncCarMeshes(): void {
    const playerSlopePitch = -Math.atan(
      elevationSlopeAt(this.playerPhysics.trackIdx, this.activeTrack)
    );
    this.playerRig.root.position.set(
      this.playerPhysics.x,
      this.playerPhysics.y + this.playerPhysics.groundClearance,
      this.playerPhysics.z
    );
    this.playerRig.root.rotation.order = 'YXZ';
    this.playerRig.root.rotation.set(
      playerSlopePitch,
      this.playerPhysics.heading,
      -this.playerPhysics.bankAngleRad
    );

    for (let i = 0; i < this.rivals.length; i++) {
      const r = this.rivals[i];
      const rig = this.rivalRigs[i];
      if (!rig) continue;
      const rivalSlopePitch = -Math.atan(
        elevationSlopeAt(r.phys.trackIdx, this.activeTrack)
      );
      rig.root.position.set(r.x, r.y + r.phys.groundClearance, r.z);
      rig.root.rotation.order = 'YXZ';
      rig.root.rotation.set(rivalSlopePitch, r.heading, -r.phys.bankAngleRad);
    }

    for (const remote of this.remoteHumans.values()) {
      remote.rig.root.position.set(remote.x, remote.y, remote.z);
      remote.rig.root.rotation.set(0, remote.heading, 0);
    }
  }

  private syncBodyState(): void {
    const phase = this.session.phase;
    if (phase === 'title') {
      document.body.dataset.state = 'title';
    } else if (phase === 'paused') {
      document.body.dataset.state = 'paused';
    } else if (phase === 'finished') {
      document.body.dataset.state = 'gameover';
    } else {
      document.body.dataset.state = 'playing';
    }
  }

  private syncPlayerCockpitVisibility(): void {
    if (!this.playerRig) return;
    const inFirstPerson =
      this.session?.phase !== 'title' && isFirstPersonCamera(this.cameraMode);
    this.playerRig.setCockpitView(inFirstPerson, this.transparentHalo);
    if (!inFirstPerson && this.mirrorTextureBound) {
      this.playerRig.setMirrorTexture(null);
      this.mirrorTextureBound = false;
    }
  }

  private updateRearViewMirror(): void {
    const allowLiveMirror =
      !this.isMobileGpu &&
      !this.isSoftwareGl &&
      this.graphicsQuality !== 'medium' &&
      this.session.phase !== 'title' &&
      isFirstPersonCamera(this.cameraMode);

    if (!allowLiveMirror) {
      if (this.mirrorTextureBound) {
        this.playerRig.setMirrorTexture(null);
        this.mirrorTextureBound = false;
      }
      return;
    }

    if (!this.rearMirrorTarget) {
      const mirrorW = this.graphicsQuality === 'ultra' ? 512 : 384;
      const mirrorH = this.graphicsQuality === 'ultra' ? 256 : 192;
      this.rearMirrorTarget = new THREE.WebGLRenderTarget(mirrorW, mirrorH, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        stencilBuffer: false,
      });
    }

    // Render every 3rd frame (~20 Hz fluid rear traffic) with player's own 114k-tri car & cockpit hidden!
    this.mirrorFrameCounter++;
    if (this.mirrorFrameCounter % 3 !== 0 && this.mirrorTextureBound) return;

    const p = this.playerPhysics;
    const fx = Math.sin(p.heading);
    const fz = Math.cos(p.heading);
    const baseY = p.y + p.groundClearance;
    const trackSlope = elevationSlopeAt(p.trackIdx, this.activeTrack);

    // Anchor just behind rear wing looking cleanly back down the racing line
    this.rearMirrorCamera.position.set(p.x - fx * 2.48, baseY + 0.94, p.z - fz * 2.48);
    this.rearMirrorCamera.up.set(0, 1, 0);
    this.rearMirrorCamera.lookAt(
      p.x - fx * 48,
      baseY + 0.72 - trackSlope * 45.5,
      p.z - fz * 48
    );
    this.rearMirrorCamera.updateMatrixWorld();

    const prevTarget = this.renderer.getRenderTarget();
    const prevShadows = this.renderer.shadowMap.enabled;
    const prevPlayerVis = this.playerRig.root.visible;
    const prevSpeedVis = this.speedOverlay.mesh.visible;
    this.playerRig.root.visible = false;
    this.speedOverlay.mesh.visible = false;
    this.renderer.shadowMap.enabled = false;
    this.renderer.setRenderTarget(this.rearMirrorTarget);
    this.renderer.clear();
    this.renderer.render(this.scene, this.rearMirrorCamera);
    this.renderer.setRenderTarget(prevTarget);
    this.renderer.shadowMap.enabled = prevShadows;
    this.playerRig.root.visible = prevPlayerVis;
    this.speedOverlay.mesh.visible = prevSpeedVis;

    if (!this.mirrorTextureBound) {
      this.playerRig.setMirrorTexture(this.rearMirrorTarget.texture);
      this.mirrorTextureBound = true;
    }
  }

  private snapCameraImmediate(): void {
    const p = this.playerPhysics;
    const fx = Math.sin(p.heading);
    const fz = Math.cos(p.heading);
    const spec = CAR_SERIES_SPECS[this.series];
    const sy = spec.bodyScale[1];
    const sz = spec.bodyScale[2];
    const trackSlope = elevationSlopeAt(p.trackIdx, this.activeTrack);

    this.smoothHeadLong = 0;
    this.smoothHeadLat = 0;
    this.smoothLookApexYaw = 0;
    this.smoothBrakeFov = 0;

    if (this.cameraMode === 'cockpit' || this.cameraMode === 'helmet') {
      const isHelmet = this.cameraMode === 'helmet';
      const eyeY = (isHelmet ? 0.715 : 0.735) * sy;
      const eyeZ = (isHelmet ? -0.065 : -0.045) * sz;
      this.smoothCamPos.set(p.x + fx * eyeZ, p.y + eyeY, p.z + fz * eyeZ);
      this.smoothLookTarget.set(
        p.x + fx * 34,
        p.y + eyeY - (isHelmet ? 1.50 : 1.45) + trackSlope * 34,
        p.z + fz * 34
      );
    } else if (this.cameraMode === 'tcam') {
      this.smoothCamPos.set(p.x - fx * 0.24, p.y + 1.18 * sy, p.z - fz * 0.24);
      this.smoothLookTarget.set(
        p.x + fx * 28,
        p.y + 0.86 + trackSlope * 28,
        p.z + fz * 28
      );
    } else if (this.cameraMode === 'nose') {
      this.smoothCamPos.set(p.x + fx * (1.68 * sz), p.y + 0.42 * sy, p.z + fz * (1.68 * sz));
      this.smoothLookTarget.set(
        p.x + fx * 36,
        p.y + 0.36 + trackSlope * 36,
        p.z + fz * 36
      );
    } else {
      this.smoothCamPos.set(p.x - fx * 6.9, p.y + 2.74, p.z - fz * 6.9);
      this.smoothLookTarget.set(
        p.x + fx * 11.2,
        p.y + 0.12 + trackSlope * 11.2,
        p.z + fz * 11.2
      );
    }
    this.camera.position.copy(this.smoothCamPos);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.smoothLookTarget);
    this.camInitialized = true;
    this.syncPlayerCockpitVisibility();
  }

  private updateCamera(dt: number): void {
    const phase = this.session.phase;
    const p = this.playerPhysics;
    const fx = Math.sin(p.heading);
    const fz = Math.cos(p.heading);
    const rx = -fz;
    const rz = fx;

    if (phase === 'title') {
      // Interactive 3D Pit-Lane / Grid Showroom orbit camera (drag to orbit, wheel to zoom, gentle auto-pan when idle)
      if (!this.showroomDragging && this.elapsed - this.showroomLastInteractTime > 3.5) {
        this.showroomTargetYaw += dt * 0.14;
      }

      const orbitDamp = 1 - Math.exp(-7.5 * dt);
      this.showroomYaw += (this.showroomTargetYaw - this.showroomYaw) * orbitDamp;
      this.showroomPitch += (this.showroomTargetPitch - this.showroomPitch) * orbitDamp;
      this.showroomDist += (this.showroomTargetDist - this.showroomDist) * orbitDamp;
      this.showroomLookZ += (this.showroomTargetLookZ - this.showroomLookZ) * orbitDamp;
      this.showroomLookY += (this.showroomTargetLookY - this.showroomLookY) * orbitDamp;

      const worldOrbitYaw = p.heading + this.showroomYaw;
      const cosPitch = Math.cos(this.showroomPitch);
      const sinPitch = Math.sin(this.showroomPitch);

      const targetX = p.x + fx * this.showroomLookZ;
      const targetY = p.y + this.showroomLookY;
      const targetZ = p.z + fz * this.showroomLookZ;

      this.scratchCamGoal.set(
        targetX + Math.sin(worldOrbitYaw) * cosPitch * this.showroomDist,
        Math.max(p.y + 0.45, targetY + sinPitch * this.showroomDist),
        targetZ + Math.cos(worldOrbitYaw) * cosPitch * this.showroomDist
      );
      this.scratchLookGoal.set(targetX, targetY, targetZ);

      this.smoothCamPos.copy(this.scratchCamGoal);
      this.smoothLookTarget.copy(this.scratchLookGoal);
      this.camInitialized = true;

      this.camera.position.copy(this.smoothCamPos);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(this.smoothLookTarget);
      if (Math.abs(this.camera.fov - 46) > 0.1) {
        this.camera.fov += (46 - this.camera.fov) * (1 - Math.exp(-8 * dt));
        this.camera.updateProjectionMatrix();
      }
      return;
    }

    const spec = CAR_SERIES_SPECS[this.series];
    const sy = spec.bodyScale[1];
    const sz = spec.bodyScale[2];
    const speedRatio = Math.min(1, Math.abs(p.speedMs) / 92);

    // Smooth driver G-force inertia, lateral neck lean, braking FOV compression & Look-to-Apex (±8°)
    const gDamp = 1 - Math.exp(-10 * dt);
    this.smoothLateralLean += (p.aLat * 0.015 - this.smoothLateralLean) * (1 - Math.exp(-8 * dt));
    const targetHeadLong = Math.max(-0.075, Math.min(0.06, -p.aLong * 0.0022));
    const targetHeadLat = Math.max(-0.045, Math.min(0.045, p.aLat * 0.0014));
    const targetApexYaw = Math.max(-0.145, Math.min(0.145, p.steerAngle * 0.56));
    const targetBrakeFov = p.aLong < -4 ? Math.min(3.2, (-p.aLong - 4) * 0.095) : 0;

    this.smoothHeadLong += (targetHeadLong - this.smoothHeadLong) * gDamp;
    this.smoothHeadLat += (targetHeadLat - this.smoothHeadLat) * gDamp;
    this.smoothLookApexYaw += (targetApexYaw - this.smoothLookApexYaw) * (1 - Math.exp(-9 * dt));
    this.smoothBrakeFov += (targetBrakeFov - this.smoothBrakeFov) * (1 - Math.exp(-11 * dt));

    const baseCarY = p.y + p.groundClearance;
    const trackSlope = elevationSlopeAt(p.trackIdx, this.activeTrack);

    if (this.cameraMode === 'cockpit' || this.cameraMode === 'helmet') {
      const isHelmet = this.cameraMode === 'helmet';
      const eyeY = (isHelmet ? 0.715 : 0.735) * sy;
      const eyeZ = (isHelmet ? -0.065 : -0.045) * sz + this.smoothHeadLong * (isHelmet ? 1.2 : 0.95);
      const eyeLat = this.smoothHeadLat * (isHelmet ? 1.25 : 1.0);
      // Subtle high-RPM V6 hybrid chassis vibration felt through the carbon monocoque
      const rpmBuzz =
        this.session.phase === 'racing'
          ? Math.sin(this.elapsed * 95) * p.rpmNorm * p.rpmNorm * (isHelmet ? 0.0018 : 0.0012)
          : 0;

      // Rotate forward gaze smoothly into apexes (+-8 deg)
      const gazeHeading = p.heading + this.smoothLookApexYaw;
      const gfx = Math.sin(gazeHeading);
      const gfz = Math.cos(gazeHeading);
      const lookDist = 34;

      this.scratchCamGoal.set(
        p.x + fx * eyeZ + rx * eyeLat,
        baseCarY + eyeY - p.pitchAngle * 0.14 + eyeZ * trackSlope + rpmBuzz,
        p.z + fz * eyeZ + rz * eyeLat
      );
      this.scratchLookGoal.set(
        this.scratchCamGoal.x + gfx * lookDist,
        this.scratchCamGoal.y - (isHelmet ? 1.50 : 1.45) - p.pitchAngle * 14 + trackSlope * lookDist,
        this.scratchCamGoal.z + gfz * lookDist
      );
      // Rigid car-local attachment: smoothed G-force head motion is already in eyeZ/eyeLat, so copy directly to eliminate world-space lag into the Halo/headrest at 340 km/h
      this.smoothCamPos.copy(this.scratchCamGoal);
      this.smoothLookTarget.copy(this.scratchLookGoal);
    } else if (this.cameraMode === 'tcam') {
      this.scratchCamGoal.set(
        p.x - fx * 0.24 + rx * (this.smoothLateralLean * 0.18),
        baseCarY + 1.18 * sy - 0.24 * trackSlope,
        p.z - fz * 0.24 + rz * (this.smoothLateralLean * 0.18)
      );
      this.scratchLookGoal.set(
        p.x + fx * 28 + rx * this.smoothLateralLean,
        baseCarY + 0.84 - p.pitchAngle * 14 + trackSlope * 28,
        p.z + fz * 28 + rz * this.smoothLateralLean
      );
      this.smoothCamPos.copy(this.scratchCamGoal);
      this.smoothLookTarget.copy(this.scratchLookGoal);
    } else if (this.cameraMode === 'nose') {
      const noseZ = 1.68 * sz;
      this.scratchCamGoal.set(
        p.x + fx * noseZ,
        baseCarY + 0.42 * sy + noseZ * trackSlope,
        p.z + fz * noseZ
      );
      this.scratchLookGoal.set(
        this.scratchCamGoal.x + fx * 38 + rx * (this.smoothLateralLean * 0.6),
        baseCarY + 0.34 - p.pitchAngle * 16 + trackSlope * 38,
        this.scratchCamGoal.z + fz * 38 + rz * (this.smoothLateralLean * 0.6)
      );
      this.smoothCamPos.copy(this.scratchCamGoal);
      this.smoothLookTarget.copy(this.scratchLookGoal);
    } else {
      const distBack = 6.9 + speedRatio * 1.15;
      const heightUp = 2.74 + speedRatio * 0.24;
      this.scratchCamGoal.set(
        p.x - fx * distBack + rx * (this.smoothLateralLean * 0.65),
        p.y + p.groundClearance * 0.45 + heightUp - distBack * trackSlope * 0.5,
        p.z - fz * distBack + rz * (this.smoothLateralLean * 0.65)
      );
      this.scratchLookGoal.set(
        p.x + fx * 11.2,
        p.y + p.groundClearance * 0.5 + 0.12 + trackSlope * 11.2,
        p.z + fz * 11.2
      );

      const chaseDamp = 1 - Math.exp(-15 * dt);
      const lookDamp = 1 - Math.exp(-18 * dt);
      this.smoothCamPos.lerp(this.scratchCamGoal, chaseDamp);
      this.smoothLookTarget.lerp(this.scratchLookGoal, lookDamp);
    }

    // Subtle kerb/gravel/impact & high-speed helmet aero buffet vibration (projected along car-local right & vertical axes)
    this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 2.8);
    const wheelOnKerb = p.wheels.some((w) => w.surface === 'kerb');
    const wheelOnGravel = p.wheels.some((w) => w.surface === 'gravel');
    const wheelOnGrass = p.wheels.some((w) => w.surface === 'grass');
    const roughShake =
      (p.surface === 'gravel' || wheelOnGravel
        ? 0.14
        : p.surface === 'kerb' || wheelOnKerb
        ? 0.042
        : p.surface === 'grass' || wheelOnGrass
        ? 0.08
        : 0) * speedRatio;
    const isFpv = isFirstPersonCamera(this.cameraMode);
    const aeroBuffet =
      this.cameraMode === 'helmet'
        ? speedRatio * speedRatio * 0.011
        : this.cameraMode === 'cockpit' || this.cameraMode === 'nose'
        ? speedRatio * speedRatio * 0.0045
        : 0;
    const curSlip = this.scratchInputs.slipstreamFactor ?? 0;
    const wakeTurbulence =
      curSlip > 0.4 && speedRatio > 0.52
        ? (curSlip - 0.4) * speedRatio * (isFpv ? 0.009 : 0.016)
        : 0;
    const flatSpotBuzz =
      p.flatSpot > 0.04 && p.groundClearance < 0.03
        ? p.flatSpot * speedRatio * (isFpv ? 0.014 : 0.024)
        : 0;
    const traumaScale = isFpv ? 0.055 : 0.18;
    const totalShake =
      this.cameraTrauma * this.cameraTrauma * traumaScale +
      roughShake * (isFpv ? 0.24 : 1.0) +
      aeroBuffet +
      wakeTurbulence;

    this.camera.position.copy(this.smoothCamPos);
    if (totalShake > 0.001 || flatSpotBuzz > 0.0005) {
      const wheelFreq = Math.max(18, Math.min(88, Math.abs(p.speedMs) * 2.8));
      const flatVib = flatSpotBuzz > 0 ? Math.sin(this.elapsed * wheelFreq) * flatSpotBuzz : 0;
      const latVib = Math.sin(this.elapsed * 59) * totalShake + flatVib * 0.45;
      const vertVib = Math.cos(this.elapsed * 67) * totalShake * 0.72 + flatVib;
      this.camera.position.x += rx * latVib;
      this.camera.position.y += vertVib;
      this.camera.position.z += rz * latVib;
    }

    // Horizon tilt: road banking alignment + subtle lateral neck roll in cockpit/helmet POV
    const bankWeight =
      this.cameraMode === 'cockpit' || this.cameraMode === 'helmet' || this.cameraMode === 'nose'
        ? 0.92
        : this.cameraMode === 'tcam'
        ? 0.8
        : 0.48;
    const neckRoll =
      this.cameraMode === 'helmet'
        ? Math.max(-0.085, Math.min(0.085, -p.aLat * 0.0022))
        : this.cameraMode === 'cockpit'
        ? Math.max(-0.045, Math.min(0.045, -p.aLat * 0.0012))
        : 0;
    const camBank = p.bankAngleRad * bankWeight + neckRoll;
    if (Math.abs(camBank) > 0.0015) {
      const sinB = Math.sin(camBank);
      const cosB = Math.cos(camBank);
      this.scratchUp.set(-rx * sinB, cosB, -rz * sinB);
    } else {
      this.scratchUp.set(0, 1, 0);
    }
    this.camera.up.copy(this.scratchUp);
    this.camera.lookAt(this.smoothLookTarget);

    // User-configurable Base FOV + dynamic speed, ERS, DRS expansion & braking compression
    let modeBaseFov = this.baseFov;
    let maxSpeedKick = 14;
    if (this.cameraMode === 'helmet') {
      modeBaseFov = this.baseFov - 2;
      maxSpeedKick = 16;
    } else if (this.cameraMode === 'tcam') {
      modeBaseFov = Math.max(52, this.baseFov - 10);
      maxSpeedKick = 16;
    } else if (this.cameraMode === 'nose') {
      modeBaseFov = this.baseFov + 4;
      maxSpeedKick = 18;
    } else if (this.cameraMode === 'chase') {
      modeBaseFov = Math.max(52, this.baseFov - 12);
      maxSpeedKick = 18;
    }

    const targetFov = Math.max(
      48,
      Math.min(
        118,
        modeBaseFov +
          speedRatio * maxSpeedKick +
          (p.ersActive ? 3.5 : 0) +
          (p.drsActive ? 2.0 : 0) -
          this.smoothBrakeFov
      )
    );
    this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-8 * dt));
    this.camera.updateProjectionMatrix();
  }

  private applyLighting(preset: LightingPreset): void {
    this.lighting = preset;
    this.skyDome.setLightingPreset(preset);
    this.scene.environment = this.getOrCreateEnvMap(preset);
    this.postFx.setLightingPreset(preset);

    if (preset === 'night') {
      const fogColor = 0x0b1424;
      (this.scene.background as THREE.Color).setHex(fogColor);
      if (this.scene.fog instanceof THREE.Fog) {
        this.scene.fog.color.setHex(fogColor);
        this.scene.fog.near = 420;
        this.scene.fog.far = 2600;
      }
      this.renderer.toneMappingExposure = 1.14;
      this.hemiLight.color.setHex(0x6688c4);
      this.hemiLight.groundColor.setHex(0x131b29);
      this.hemiLight.intensity = 0.88;
      this.sunLight.color.setHex(0xd4e4ff);
      this.sunLight.intensity = 1.38;
      this.rimLight.color.setHex(0x46a4f0);
      this.rimLight.intensity = 0.62;
      this.scene.environmentIntensity = 0.90;
      this.scenery.setFloodlights(3.2);
    } else if (preset === 'golden') {
      const fogColor = 0xe4a26c;
      (this.scene.background as THREE.Color).setHex(fogColor);
      if (this.scene.fog instanceof THREE.Fog) {
        this.scene.fog.color.setHex(fogColor);
        this.scene.fog.near = 360;
        this.scene.fog.far = 2300;
      }
      this.renderer.toneMappingExposure = 1.05;
      this.hemiLight.color.setHex(0xf6cca2);
      this.hemiLight.groundColor.setHex(0x333620);
      this.hemiLight.intensity = 0.74;
      this.sunLight.color.setHex(0xffb45a);
      this.sunLight.intensity = 2.45;
      this.rimLight.color.setHex(0x7e99e0);
      this.rimLight.intensity = 0.52;
      this.scene.environmentIntensity = 0.86;
      this.scenery.setFloodlights(2.0);
    } else if (preset === 'desert') {
      const fogColor = 0xe5cfa8;
      (this.scene.background as THREE.Color).setHex(fogColor);
      if (this.scene.fog instanceof THREE.Fog) {
        this.scene.fog.color.setHex(fogColor);
        this.scene.fog.near = 350;
        this.scene.fog.far = 2250;
      }
      this.renderer.toneMappingExposure = 0.92;
      this.hemiLight.color.setHex(0xfaecd2);
      this.hemiLight.groundColor.setHex(0x846743);
      this.hemiLight.intensity = 0.76;
      this.sunLight.color.setHex(0xfff1d0);
      this.sunLight.intensity = 2.32;
      this.rimLight.color.setHex(0x9ec4e8);
      this.rimLight.intensity = 0.44;
      this.scene.environmentIntensity = 0.82;
      this.scenery.setFloodlights(0.3);
    } else if (preset === 'coastal') {
      const fogColor = 0xb8d8f8;
      (this.scene.background as THREE.Color).setHex(fogColor);
      if (this.scene.fog instanceof THREE.Fog) {
        this.scene.fog.color.setHex(fogColor);
        this.scene.fog.near = 420;
        this.scene.fog.far = 2600;
      }
      this.renderer.toneMappingExposure = 0.94;
      this.hemiLight.color.setHex(0xcce8fa);
      this.hemiLight.groundColor.setHex(0x33584f);
      this.hemiLight.intensity = 0.82;
      this.sunLight.color.setHex(0xfff2d6);
      this.sunLight.intensity = 2.38;
      this.rimLight.color.setHex(0x7abef0);
      this.rimLight.intensity = 0.50;
      this.scene.environmentIntensity = 0.86;
      this.scenery.setFloodlights(0.35);
    } else {
      const fogColor = 0xb8d8f8;
      (this.scene.background as THREE.Color).setHex(fogColor);
      if (this.scene.fog instanceof THREE.Fog) {
        this.scene.fog.color.setHex(fogColor);
        this.scene.fog.near = 380;
        this.scene.fog.far = 2400;
      }
      this.renderer.toneMappingExposure = 0.93;
      this.hemiLight.color.setHex(0xc4dff8);
      this.hemiLight.groundColor.setHex(0x395426);
      this.hemiLight.intensity = 0.78;
      this.sunLight.color.setHex(0xffeecc);
      this.sunLight.intensity = 2.35;
      this.rimLight.color.setHex(0x88b4e8);
      this.rimLight.intensity = 0.48;
      this.scene.environmentIntensity = 0.86;
      this.scenery.setFloodlights(0.5);
    }

    const wetness = this.getEffectiveWetness();
    this.skyDome.setWeatherWetness(wetness);
    this.scenery.setTrackWetness(wetness);
    if (wetness > 0.05) {
      const rainFogTarget = new THREE.Color(preset === 'night' ? 0x0d1522 : 0x6b7888);
      (this.scene.background as THREE.Color).lerp(rainFogTarget, wetness * 0.85);
      if (this.scene.fog instanceof THREE.Fog) {
        this.scene.fog.color.copy(this.scene.background as THREE.Color);
        this.scene.fog.near *= 1 - wetness * 0.48;
        this.scene.fog.far *= 1 - wetness * 0.52;
      }
      if (preset !== 'night') {
        this.sunLight.intensity *= 1 - wetness * 0.62;
        this.hemiLight.intensity *= 1 - wetness * 0.14;
        this.scenery.setFloodlights(Math.max(0.5, wetness * 1.45));
      }
    }

    if (this.customTuningActive) {
      this.applyGraphicsTuningToScene();
    }

    this.invalidateFloodCache();
    this.updateSunForPlayer();
  }

  private getEffectiveWetness(): number {
    if (this.customTuningActive && this.graphicsTuning.trackWetness !== undefined) {
      return Math.max(getWeatherWetness(this.weather), this.graphicsTuning.trackWetness);
    }
    return getWeatherWetness(this.weather);
  }

  private invalidateFloodCache(): void {
    this.lastFloodSearchX = Number.NaN;
    this.lastFloodSearchZ = Number.NaN;
    this.lastFloodCount = -1;
  }

  private updateSunForPlayer(): void {
    const p = this.playerPhysics;
    const fx = Math.sin(p.heading);
    const fz = Math.cos(p.heading);
    const gfxCfg = GRAPHICS_PRESETS[this.graphicsQuality];

    // Lead shadow frustum ahead of car and snap to shadow-map texel grid to eliminate shadow edge crawling
    const rawLeadX = p.x + fx * 14;
    const rawLeadZ = p.z + fz * 14;
    const shadowRes = this.isSoftwareGl
      ? 1024
      : this.isMobileGpu
      ? gfxCfg.mobileShadowMapSize
      : gfxCfg.shadowMapSize;
    const texelStep = Math.max(0.05, (gfxCfg.shadowFrustumHalf * 2) / shadowRes);
    const leadX = Math.round(rawLeadX / texelStep) * texelStep;
    const leadZ = Math.round(rawLeadZ / texelStep) * texelStep;

    const sunDist = 340;
    if (this.customTuningActive) {
      const elRad = (Math.max(5, Math.min(85, this.graphicsTuning.sunElevation)) * Math.PI) / 180;
      const sunDir = this.skyDome.getSunDir();
      sunDir.set(Math.cos(elRad) * 0.78, Math.sin(elRad), Math.cos(elRad) * 0.62).normalize();
      this.sunLight.position.set(
        leadX + sunDir.x * sunDist,
        p.y + sunDir.y * sunDist,
        leadZ + sunDir.z * sunDist
      );
      this.rimLight.position.set(
        leadX - sunDir.x * 220,
        p.y + 125,
        leadZ - sunDir.z * 220
      );
    } else {
      const sunDir = this.skyDome.getSunDir();
      this.sunLight.position.set(
        leadX + sunDir.x * sunDist,
        p.y + Math.max(85, sunDir.y * sunDist),
        leadZ + sunDir.z * sunDist
      );
      this.rimLight.position.set(
        leadX - sunDir.x * 220,
        p.y + 115,
        leadZ - sunDir.z * 220
      );
    }
    this.sunLight.target.position.set(leadX, p.y, leadZ);
    this.rimLight.target.position.set(p.x, p.y, p.z);

    // Position pooled overhead stadium PointLights on the closest floodlight towers for live night/dusk specular reflections
    const activeLightCount =
      this.lighting === 'night' || this.lighting === 'golden'
        ? Math.min(this.dynamicFloodLights.length, gfxCfg.dynamicFloodlightCount)
        : 0;
    const baseFloodIntensity = this.lighting === 'night' ? 74 : 34;
    const towers = this.scenery.floodlightPositions;

    // Skip redundant tower searches until the car moves >3.5m or lighting/quality changes
    const moveDx = leadX - this.lastFloodSearchX;
    const moveDz = leadZ - this.lastFloodSearchZ;
    const needsFloodUpdate =
      activeLightCount !== this.lastFloodCount ||
      this.lighting !== this.lastFloodLighting ||
      Number.isNaN(this.lastFloodSearchX) ||
      moveDx * moveDx + moveDz * moveDz > 12.25;
    if (!needsFloodUpdate) return;

    this.lastFloodSearchX = leadX;
    this.lastFloodSearchZ = leadZ;
    this.lastFloodLighting = this.lighting;
    this.lastFloodCount = activeLightCount;

    if (activeLightCount > 0 && towers.length > 0) {
      // Find nearest N towers using scratch Int32Array (zero heap allocations)
      const chosenIdx = this.scratchFloodIdx;
      let chosenCount = 0;
      for (let k = 0; k < activeLightCount; k++) {
        let bestIdx = -1;
        let bestDistSq = Infinity;
        for (let i = 0; i < towers.length; i++) {
          let alreadyChosen = false;
          for (let c = 0; c < chosenCount; c++) {
            if (chosenIdx[c] === i) {
              alreadyChosen = true;
              break;
            }
          }
          if (alreadyChosen) continue;
          const dx = towers[i].x - leadX;
          const dz = towers[i].z - leadZ;
          const dSq = dx * dx + dz * dz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestIdx = i;
          }
        }
        if (bestIdx >= 0) {
          chosenIdx[chosenCount++] = bestIdx;
          const t = towers[bestIdx];
          const light = this.dynamicFloodLights[k];
          light.position.set(t.x, t.y, t.z);
          light.intensity = baseFloodIntensity;
        }
      }
      for (let k = chosenCount; k < this.dynamicFloodLights.length; k++) {
        this.dynamicFloodLights[k].intensity = 0;
      }
    } else {
      for (let k = 0; k < this.dynamicFloodLights.length; k++) {
        this.dynamicFloodLights[k].intensity = 0;
      }
    }
  }

  // ---- Public Controls API ----

  public startRace(skipCountdown = false, fromUserGesture = false): void {
    this.clearMultiplayerState();
    if (fromUserGesture) {
      this.audio.unlock();
    }
    this.keys.clear();
    this.precompileSceneShaders();
    this.resetGridState(skipCountdown ? 'racing' : 'countdown');
    if (skipCountdown) {
      this.session.lightsOut = true;
      this.scenery.setStartLights(0, true);
    }
    this.emitSnapshot(true);
  }

  public async startCareerRace(opts: {
    trackSlug: string;
    series: CarSeries;
    laps: number;
    liveryId: string;
    rivalryHeatMap: Record<string, number>;
  }): Promise<void> {
    this.clearMultiplayerState();
    this.audio.unlock();
    this.rivalryHeatMap = opts.rivalryHeatMap;
    this.selectedLaps = Math.max(1, opts.laps);
    this.liveryId = opts.liveryId;
    const seriesChanged = this.series !== opts.series;
    this.series = opts.series;

    if (this.activeCatalog.slug !== opts.trackSlug) {
      await this.setTrack(opts.trackSlug);
    }
    if (seriesChanged) {
      this.rebuildAllCarRigs();
    } else {
      const livery = SHOWCASE_LIVERIES.find((l) => l.id === this.liveryId) ?? DEFAULT_LIVERY;
      applyLiveryToCarRig(this.playerRig, livery);
    }
    this.startRace(false, true);
  }

  public async startMultiplayerRace(opts: {
    trackSlug: string;
    series: CarSeries;
    laps: number;
    liveryId: string;
    aiCount: number;
    localPlayerId: string;
    players: RoomPlayer[];
  }): Promise<void> {
    this.audio.unlock();
    this.clearMultiplayerState();
    this.multiplayerActive = true;
    this.multiplayerAiCount = Math.max(0, Math.min(18, opts.aiCount));
    this.selectedLaps = Math.max(1, opts.laps);
    this.liveryId = opts.liveryId;

    const localRoster = opts.players.find((p) => p.id === opts.localPlayerId);
    this.multiplayerPlayerSlot = localRoster ? localRoster.gridSlot : 0;

    const seriesChanged = this.series !== opts.series;
    this.series = opts.series;

    if (this.activeCatalog.slug !== opts.trackSlug) {
      await this.setTrack(opts.trackSlug);
    }

    // Spawn 3D cars + driver name badges for all remote human drivers
    this.syncMultiplayerRoster(opts.players, opts.localPlayerId);

    if (seriesChanged) {
      this.rebuildAllCarRigs();
    } else {
      const livery = SHOWCASE_LIVERIES.find((l) => l.id === this.liveryId) ?? DEFAULT_LIVERY;
      applyLiveryToCarRig(this.playerRig, livery);
    }

    this.keys.clear();
    this.resetGridState('countdown');
    this.emitSnapshot(true);
  }

  public syncMultiplayerRoster(players: RoomPlayer[], localPlayerId: string): void {
    const activeRemoteIds = new Set<string>();
    const track = this.activeTrack;
    const startU = track.startLineU ?? 0;

    for (const p of players) {
      if (p.id === localPlayerId) continue;
      activeRemoteIds.add(p.id);
      const existing = this.remoteHumans.get(p.id);
      if (existing) {
        existing.gridSlot = p.gridSlot;
        continue;
      }

      const liv = SHOWCASE_LIVERIES.find((l) => l.id === p.liveryId) ?? DEFAULT_LIVERY;
      const rig = this.buildCarRigForLivery(liv, false);
      const badgeSprite = createDriverBadgeSprite(p.name, liv.swatchHex);
      rig.root.add(badgeSprite);
      this.scene.add(rig.root);

      const slot = getGridSlotSpec(p.gridSlot);
      const relU = slot.distOffset / track.trackLength;
      const ru = wrapU(startU + relU);
      const rs = sampleAt(ru, track);
      const rHead = Math.atan2(rs.tx, rs.tz);

      this.remoteHumans.set(p.id, {
        id: p.id,
        name: p.name,
        liveryId: liv.id,
        teamName: liv.teamName,
        swatchHex: liv.swatchHex,
        gridSlot: p.gridSlot,
        rig,
        badgeSprite,
        x: rs.x + rs.rx * slot.lateralOffset,
        y: rs.y,
        z: rs.z + rs.rz * slot.lateralOffset,
        heading: rHead,
        targetX: rs.x + rs.rx * slot.lateralOffset,
        targetY: rs.y,
        targetZ: rs.z + rs.rz * slot.lateralOffset,
        targetHeading: rHead,
        vx: 0,
        vz: 0,
        speedMs: 0,
        steerAngle: 0,
        drsActive: false,
        brakeGlow: 0,
        u: ru,
        lapProgress: relU,
        finishTimeSec: null,
        retired: false,
        frontWingDamage: 0,
        detachedWheels: [false, false, false, false],
        lastPacketAt: performance.now(),
      });
    }

    for (const [id, ent] of this.remoteHumans.entries()) {
      if (!activeRemoteIds.has(id)) {
        this.disposeRemoteEntity(ent);
        this.remoteHumans.delete(id);
      }
    }
  }

  public applyRemotePlayerTelemetry(updates: RemoteTelemetryUpdate[]): void {
    const now = performance.now();
    for (const upd of updates) {
      let ent = this.remoteHumans.get(upd.playerId);
      if (!ent) {
        const liv = SHOWCASE_LIVERIES.find((l) => l.id === upd.liveryId) ?? DEFAULT_LIVERY;
        const rig = this.buildCarRigForLivery(liv, false);
        const badgeSprite = createDriverBadgeSprite(upd.name, liv.swatchHex);
        rig.root.add(badgeSprite);
        this.scene.add(rig.root);
        ent = {
          id: upd.playerId,
          name: upd.name,
          liveryId: liv.id,
          teamName: liv.teamName,
          swatchHex: liv.swatchHex,
          gridSlot: upd.gridSlot,
          rig,
          badgeSprite,
          x: upd.telemetry.x,
          y: upd.telemetry.y,
          z: upd.telemetry.z,
          heading: upd.telemetry.heading,
          targetX: upd.telemetry.x,
          targetY: upd.telemetry.y,
          targetZ: upd.telemetry.z,
          targetHeading: upd.telemetry.heading,
          vx: upd.telemetry.vx,
          vz: upd.telemetry.vz,
          speedMs: upd.telemetry.speedMs,
          steerAngle: upd.telemetry.steerAngle,
          drsActive: upd.telemetry.drsActive,
          brakeGlow: upd.telemetry.brakeGlow,
          u: upd.telemetry.u,
          lapProgress: upd.telemetry.lapProgress,
          finishTimeSec: upd.telemetry.finishTimeSec,
          retired: upd.telemetry.retired,
          frontWingDamage: upd.telemetry.frontWingDamage,
          detachedWheels: upd.telemetry.detachedWheels,
          lastPacketAt: now,
        };
        this.remoteHumans.set(upd.playerId, ent);
      } else {
        const pkt = upd.telemetry;
        ent.targetX = pkt.x;
        ent.targetY = pkt.y;
        ent.targetZ = pkt.z;
        ent.targetHeading = pkt.heading;
        ent.vx = pkt.vx;
        ent.vz = pkt.vz;
        ent.speedMs = pkt.speedMs;
        ent.steerAngle = pkt.steerAngle;
        ent.drsActive = pkt.drsActive;
        ent.brakeGlow = pkt.brakeGlow;
        ent.u = pkt.u;
        ent.lapProgress = pkt.lapProgress;
        ent.finishTimeSec = pkt.finishTimeSec;
        ent.retired = pkt.retired;
        ent.frontWingDamage = pkt.frontWingDamage;
        ent.detachedWheels = pkt.detachedWheels;
        ent.lastPacketAt = now;
      }
    }
  }

  public getLocalTelemetryPacket(playerId: string): PlayerTelemetryPacket {
    const p = this.playerPhysics;
    return {
      playerId,
      x: p.x,
      y: p.y,
      z: p.z,
      heading: p.heading,
      vx: p.vx,
      vz: p.vz,
      speedMs: p.speedMs,
      steerAngle: p.steerAngle,
      rpmNorm: p.rpmNorm,
      gear: p.gear,
      drsActive: p.drsActive,
      brakeGlow: p.brakeGlow,
      u: p.u,
      lapProgress: this.session.playerLapProgress,
      finishTimeSec: this.session.playerFinishTimeSec,
      retired: p.retired,
      damage: p.damage,
      frontWingDamage: p.frontWingDamage,
      detachedWheels: [
        p.detachedWheels[0],
        p.detachedWheels[1],
        p.detachedWheels[2],
        p.detachedWheels[3],
      ],
      sentAt: Date.now(),
    };
  }

  private disposeRemoteEntity(ent: RemoteHumanEntity): void {
    this.scene.remove(ent.rig.root);
    const mat = ent.badgeSprite.material as THREE.SpriteMaterial;
    mat.map?.dispose();
    mat.dispose();
    ent.rig.dispose();
  }

  public clearMultiplayerState(): void {
    this.multiplayerActive = false;
    this.multiplayerAiCount = 22;
    this.multiplayerPlayerSlot = 22;
    for (const ent of this.remoteHumans.values()) {
      this.disposeRemoteEntity(ent);
    }
    this.remoteHumans.clear();
  }

  private stepRemoteHumanCars(dt: number, canCollide: boolean): void {
    if (this.remoteHumans.size === 0) return;
    const p = this.playerPhysics;
    const interpAlpha = 1 - Math.exp(-14 * dt);

    const gfxCfg = GRAPHICS_PRESETS[this.graphicsQuality];
    const remoteCastShadow = gfxCfg.rivalShadows && gfxCfg.shadowsEnabled && !this.isSoftwareGl;
    const shadowCullRadius = gfxCfg.shadowFrustumHalf + 28;
    const shadowCullDistSq = shadowCullRadius * shadowCullRadius;

    for (const remote of this.remoteHumans.values()) {
      // Smooth velocity-extrapolated dead reckoning (capped at 0.35s so cars never fly off-track on packet loss)
      const sincePktSec = Math.min(0.35, Math.max(0, (performance.now() - remote.lastPacketAt) / 1000));
      const predX = remote.targetX + remote.vx * sincePktSec;
      const predZ = remote.targetZ + remote.vz * sincePktSec;

      const dxErr = predX - remote.x;
      const dzErr = predZ - remote.z;
      if (dxErr * dxErr + dzErr * dzErr > 900) {
        // Snap cleanly on teleport / grid reset
        remote.x = predX;
        remote.y = remote.targetY;
        remote.z = predZ;
        remote.heading = remote.targetHeading;
      } else {
        remote.x += dxErr * interpAlpha;
        remote.y += (remote.targetY - remote.y) * interpAlpha;
        remote.z += dzErr * interpAlpha;
        remote.heading += shortestAngleDelta(remote.heading, remote.targetHeading) * interpAlpha;
      }

      const rdx = remote.x - p.x;
      const rdz = remote.z - p.z;
      remote.rig.setCastShadow(remoteCastShadow && rdx * rdx + rdz * rdz < shadowCullDistSq);

      updateCarRigAnimation(
        remote.rig,
        remote.speedMs,
        remote.steerAngle,
        0,
        0,
        remote.drsActive,
        remote.brakeGlow > 0.12,
        false,
        dt,
        this.elapsed,
        remote.brakeGlow,
        remote.frontWingDamage,
        0,
        remote.detachedWheels
      );

      // Car-to-car collision & 3D sparks against remote human opponent
      if (canCollide && !p.retired && !remote.retired) {
        const dx = p.x - remote.x;
        const dz = p.z - remote.z;
        const distSq = dx * dx + dz * dz;
        const minDist = 2.15;
        if (distSq > 0.0001 && distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const nz = dz / dist;
          const overlap = minDist - dist;
          p.x += nx * overlap * 0.72;
          p.z += nz * overlap * 0.72;

          const relVx = p.vx - remote.vx;
          const relVz = p.vz - remote.vz;
          const approach = -(relVx * nx + relVz * nz);
          if (approach > 0.5) {
            const impulse = Math.min(18, approach * 0.65);
            p.vx += nx * impulse;
            p.vz += nz * impulse;
            const intensity = Math.min(1, approach / 26);
            p.damage = Math.min(100, p.damage + intensity * 12);
            this.cameraTrauma = Math.min(1, this.cameraTrauma + intensity * 0.62);
            this.audio.playImpactThud(Math.max(0.25, intensity));
            this.particles.emitCollisionSparks({
              x: (p.x + remote.x) * 0.5,
              y: p.y + 0.35,
              z: (p.z + remote.z) * 0.5,
              normalX: nx,
              normalZ: nz,
              carVx: p.vx,
              carVz: p.vz,
              intensity: Math.max(0.38, intensity),
              source: 'opponent',
            });
          }
        }
      }
    }
  }

  public restartRace(): void {
    this.audio.unlock();
    this.keys.clear();
    this.resetGridState('countdown');
    this.emitSnapshot(true);
  }

  public returnToTitle(): void {
    this.clearMultiplayerState();
    this.keys.clear();
    this.audio.silenceEngine();
    this.resetGridState('title');
    this.emitSnapshot(true);
  }

  public togglePause(): void {
    const p = this.session.phase;
    if (p === 'countdown' || p === 'racing') {
      this.session.previousActivePhase = p;
      this.session.phase = 'paused';
      this.keys.clear();
      this.audio.silenceEngine();
      this.syncBodyState();
      this.emitSnapshot(true);
    } else if (p === 'paused') {
      this.session.phase = this.session.previousActivePhase;
      this.lastTime = performance.now();
      this.syncBodyState();
      this.emitSnapshot(true);
    }
  }

  public setCameraMode(mode: CameraMode): void {
    if (this.cameraMode === mode) return;
    this.cameraMode = mode;
    this.audio.setCameraMode(this.cameraMode);
    if (this.session.phase !== 'title') {
      this.snapCameraImmediate();
      this.postFx?.render();
    } else {
      this.syncPlayerCockpitVisibility();
    }
    this.emitSnapshot(true);
  }

  public toggleCameraMode(): void {
    this.setCameraMode(nextCameraMode(this.cameraMode));
  }

  public setBaseFov(deg: number): void {
    const clamped = clampBaseFov(deg);
    if (clamped === this.baseFov) return;
    this.baseFov = clamped;
    try {
      window.localStorage?.setItem('apex_base_fov', String(clamped));
    } catch {
      // ignore storage errors
    }
    this.emitSnapshot(true);
  }

  public adjustBaseFov(delta: number): void {
    this.setBaseFov(this.baseFov + delta);
  }

  public setTransparentHalo(enabled: boolean): void {
    if (this.transparentHalo === enabled) return;
    this.transparentHalo = enabled;
    try {
      window.localStorage?.setItem('apex_transparent_halo', enabled ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    this.syncPlayerCockpitVisibility();
    this.emitSnapshot(true);
  }

  public toggleTransparentHalo(): void {
    this.setTransparentHalo(!this.transparentHalo);
  }

  public setMinimalHud(enabled: boolean): void {
    if (this.minimalHud === enabled) return;
    this.minimalHud = enabled;
    this.emitSnapshot(true);
  }

  public toggleMinimalHud(): void {
    this.setMinimalHud(!this.minimalHud);
  }

  public setShowroomFocus(focus: ShowroomFocus): void {
    this.showroomLastInteractTime = this.elapsed;
    if (focus === 'wheels') {
      this.showroomTargetYaw = 1.18;
      this.showroomTargetPitch = 0.14;
      this.showroomTargetDist = 3.7;
      this.showroomTargetLookZ = 1.25;
      this.showroomTargetLookY = 0.36;
    } else if (focus === 'cockpit') {
      this.showroomTargetYaw = 2.52;
      this.showroomTargetPitch = 0.44;
      this.showroomTargetDist = 2.05;
      this.showroomTargetLookZ = 0.25;
      this.showroomTargetLookY = 0.62;
    } else if (focus === 'grid') {
      this.showroomTargetYaw = 2.86;
      this.showroomTargetPitch = 0.34;
      this.showroomTargetDist = 10.6;
      this.showroomTargetLookZ = 8.5;
      this.showroomTargetLookY = 1.05;
    } else {
      // Dramatic 3/4 front hero showroom angle
      this.showroomTargetYaw = 0.62;
      this.showroomTargetPitch = 0.24;
      this.showroomTargetDist = 5.9;
      this.showroomTargetLookZ = 0.35;
      this.showroomTargetLookY = 0.56;
    }
  }

  public toggleMuted(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.isMuted());
    this.emitSnapshot(true);
  }

  public setSeries(series: CarSeries): void {
    if (this.series === series) return;
    this.series = series;
    this.rebuildAllCarRigs();
    if (this.session.phase === 'title') this.setShowroomFocus('hero');
    this.emitSnapshot(true);
  }

  public setTireCompound(compound: TireCompound): void {
    this.tireCompound = compound;
    if (this.playerPhysics) {
      this.playerPhysics.tireCompound = compound;
    }
    applyTireCompoundToCarRig(this.playerRig, compound);
    if (this.session.phase === 'title') this.setShowroomFocus('wheels');
    this.emitSnapshot(true);
  }

  public setGraphicsQuality(quality: GraphicsQuality): void {
    const resolved: GraphicsQuality = this.isSoftwareGl ? 'medium' : quality;
    if (this.graphicsQuality === resolved) return;
    this.graphicsQuality = resolved;
    this.dynamicResScale = 1.0;
    this.frameTimeEmaMs = 16.6;
    saveGraphicsQuality(resolved);

    const cfg = GRAPHICS_PRESETS[resolved];
    const targetDpr = this.computeTargetDpr();
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);

    this.renderer.setPixelRatio(targetDpr);
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = cfg.shadowsEnabled && !this.isSoftwareGl;

    const shadowRes = this.isSoftwareGl
      ? 1024
      : this.isMobileGpu
      ? cfg.mobileShadowMapSize
      : cfg.shadowMapSize;
    this.sunLight.castShadow = cfg.shadowsEnabled && !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.sunLight.shadow.camera.left = -cfg.shadowFrustumHalf;
    this.sunLight.shadow.camera.right = cfg.shadowFrustumHalf;
    this.sunLight.shadow.camera.top = cfg.shadowFrustumHalf;
    this.sunLight.shadow.camera.bottom = -cfg.shadowFrustumHalf;
    this.sunLight.shadow.camera.updateProjectionMatrix();
    if (this.sunLight.shadow.map) {
      this.sunLight.shadow.map.dispose();
      this.sunLight.shadow.map = null;
    }

    this.postFx.setQuality(resolved);
    this.postFx.resize(w, h, targetDpr);

    // Rebuild scenery & particles & car rigs for the new visual quality tier
    this.scenery.dispose();
    this.scenery = buildTrackScenery(
      this.scene,
      this.activeTrack,
      this.activeCatalog,
      this.textures,
      this.isSoftwareGl,
      {
        sceneryShadows: cfg.sceneryShadows,
        volumetricFloodCones: cfg.volumetricFloodCones,
        quality: this.graphicsQuality,
        isMobile: this.isMobileGpu,
        models: this.worldModels,
      }
    );
    this.scenery.setTrackWetness(this.graphicsTuning.trackWetness ?? 0);
    this.particles.dispose();
    this.particles = createRaceParticleSystem(
      this.scene,
      this.isSoftwareGl,
      this.textures.smokeSprite,
      cfg.particleScale
    );
    this.rebuildAllCarRigs();
    this.applyLighting(this.lighting);
    this.precompileSceneShaders();
    this.postFx.render();
    this.emitSnapshot(true);
  }

  public getGraphicsTuning(): GraphicsTuningOverrides {
    return { ...this.graphicsTuning };
  }

  public setGraphicsTuning(patch: Partial<GraphicsTuningOverrides>): void {
    this.customTuningActive = true;
    this.graphicsTuning = { ...this.graphicsTuning, ...patch };
    this.applyGraphicsTuningToScene();
    this.invalidateFloodCache();
    this.updateSunForPlayer();
    this.postFx.render();
  }

  public resetGraphicsTuning(): void {
    this.customTuningActive = false;
    this.graphicsTuning = { ...DEFAULT_GRAPHICS_TUNING };
    this.renderer.toneMappingExposure = 0.93;
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.near = 380;
      this.scene.fog.far = 2400;
    }
    this.postFx.setTuningOverrides({
      exposure: undefined,
      bloomIntensity: undefined,
    });
    this.scenery.setTrackWetness(0);
    this.updateCarClearcoatAndEnv(DEFAULT_GRAPHICS_TUNING.envMapIntensity, DEFAULT_GRAPHICS_TUNING.clearcoatRoughness);
    this.applyLighting(this.lighting);
    this.postFx.render();
  }

  private updateCarClearcoatAndEnv(envMapIntensity: number, clearcoatRoughness: number): void {
    const updateRigMats = (rig: CarRig) => {
      if (rig.bodyMat) {
        rig.bodyMat.envMapIntensity = envMapIntensity;
        if ('clearcoatRoughness' in rig.bodyMat) {
          (rig.bodyMat as THREE.MeshPhysicalMaterial).clearcoatRoughness = clearcoatRoughness;
        }
      }
      if (rig.accentMat && 'clearcoatRoughness' in rig.accentMat) {
        rig.accentMat.envMapIntensity = envMapIntensity;
        (rig.accentMat as THREE.MeshPhysicalMaterial).clearcoatRoughness = clearcoatRoughness;
      }
    };
    updateRigMats(this.playerRig);
    for (let i = 0; i < this.rivalRigs.length; i++) {
      if (this.rivalRigs[i]) updateRigMats(this.rivalRigs[i]);
    }
  }

  private applyGraphicsTuningToScene(): void {
    const t = this.graphicsTuning;
    this.renderer.toneMappingExposure = t.exposure;
    this.scene.environmentIntensity = t.envMapIntensity * 0.85;
    this.updateCarClearcoatAndEnv(t.envMapIntensity, t.clearcoatRoughness);
    this.scenery.setTrackWetness(t.trackWetness ?? 0);
    if (this.scene.fog instanceof THREE.Fog) {
      const fogScale = Math.max(0.15, t.fogDensity);
      this.scene.fog.near = 380 / fogScale;
      this.scene.fog.far = 2400 / fogScale;
    }
    this.postFx.setTuningOverrides({
      exposure: t.exposure,
      bloomIntensity: t.bloomIntensity,
    });
  }

  public setAiDifficulty(difficulty: AiDifficulty): void {
    this.aiDifficulty = difficulty;
    this.emitSnapshot(true);
  }

  public setWeather(weather: WeatherCondition): void {
    if (this.weather === weather) return;
    this.weather = weather;
    const wetness = this.getEffectiveWetness();
    if (this.session.phase === 'title') {
      const autoStartTire: TireCompound =
        weather === 'rain' ? 'wet' : weather === 'damp' ? 'inter' : 'soft';
      this.tireCompound = autoStartTire;
      this.nextPitCompound = weather === 'rain' ? 'wet' : weather === 'damp' ? 'inter' : 'medium';
      if (this.playerPhysics) {
        this.playerPhysics.tireCompound = autoStartTire;
      }
      applyTireCompoundToCarRig(this.playerRig, autoStartTire);
      this.rivals = createRivalGrid(
        this.activeTrack,
        this.liveryId,
        22,
        this.rivalryHeatMap,
        wetness
      );
      for (let i = 0; i < this.rivals.length; i++) {
        if (this.rivalRigs[i]) {
          applyTireCompoundToCarRig(this.rivalRigs[i], this.rivals[i].phys.tireCompound);
        }
      }
      this.syncCarMeshes();
    } else if (this.session.phase === 'racing') {
      if (weather === 'rain') {
        this.nextPitCompound = 'wet';
        this.triggerEngineerRadio('Heavy rain hitting the circuit — DRS disabled, box for Full Wets!');
      } else if (weather === 'damp') {
        this.nextPitCompound = 'inter';
        this.triggerEngineerRadio('Track is damp — Inters are the crossover tyre, watch painted kerbs.');
      } else {
        this.nextPitCompound = 'medium';
        this.triggerEngineerRadio('Track drying rapidly — slicks ready in the pit lane.');
      }
    }
    this.applyLighting(this.lighting);
    this.emitSnapshot(true);
  }

  public setAssistPreset(preset: AssistPresetId): void {
    if (this.assistPreset === preset) return;
    this.assistPreset = preset;
    this.emitSnapshot(true);
  }

  public adjustBrakeBias(delta: number): void {
    const next = Math.round(Math.max(0.50, Math.min(0.64, this.brakeBias + delta)) * 1000) / 1000;
    if (next === this.brakeBias) return;
    this.brakeBias = next;
    if (this.playerPhysics) {
      this.playerPhysics.brakeBias = next;
    }
    this.emitSnapshot(true);
  }

  public togglePitRequest(): void {
    if (this.playerPhysics?.inPitLane) return;
    this.pitRequested = !this.pitRequested;
    if (this.pitRequested) {
      const label = TIRE_COMPOUNDS[this.nextPitCompound]?.label ?? 'Medium';
      this.triggerEngineerRadio(`Copy, box this lap for ${label}s — pit entry right, 80 km/h limit.`);
    } else {
      this.triggerEngineerRadio('Copy — stay out, stay out!');
    }
    this.emitSnapshot(true);
  }

  public cycleNextPitCompound(): void {
    this.nextPitCompound = nextTireCompound(this.nextPitCompound);
    this.emitSnapshot(true);
  }

  public triggerEngineerRadio(message: string, durationSec = 4.4): void {
    this.radioMessage = message;
    this.radioTimer = durationSec;
    this.audio.playRadioSquelch(true);
  }

  public setLivery(liveryId: string): void {
    const livery = SHOWCASE_LIVERIES.find((l) => l.id === liveryId);
    if (!livery) return;
    this.liveryId = livery.id;
    applyLiveryToCarRig(this.playerRig, livery);
    this.rivals = createRivalGrid(
      this.activeTrack,
      this.liveryId,
      22,
      this.rivalryHeatMap,
      this.getEffectiveWetness()
    );
    if (this.rivalRigs.length !== this.rivals.length) {
      this.rebuildAllCarRigs();
    } else {
      for (let i = 0; i < this.rivals.length; i++) {
        if (this.rivalRigs[i]) {
          applyLiveryToCarRig(this.rivalRigs[i], this.rivals[i].livery);
          applyTireCompoundToCarRig(this.rivalRigs[i], this.rivals[i].phys.tireCompound);
        }
      }
    }
    this.syncCarMeshes();
    if (this.session.phase === 'title') this.setShowroomFocus('hero');
    this.emitSnapshot(true);
  }

  public setRaceLaps(laps: number): void {
    this.selectedLaps = Math.max(1, Math.min(78, Math.round(laps)));
    this.session.totalLaps = this.selectedLaps;
    this.emitSnapshot(true);
  }

  public async setTrack(slug: string): Promise<void> {
    if (slug === this.activeCatalog.slug && !this.loadingTrack) return;
    const seq = ++this.trackLoadSeq;
    this.loadingTrack = true;
    this.emitSnapshot(true);

    try {
      const nextTrack = await fetchTrackData(slug);
      if (this.disposed || seq !== this.trackLoadSeq) return;

      const nextCatalog = getTrackCatalogEntry(slug);
      this.activeTrack = nextTrack;
      this.activeCatalog = nextCatalog;
      this.minimapGeo = buildMinimapGeometry(nextTrack);

      const gfxCfg = GRAPHICS_PRESETS[this.graphicsQuality];
      this.scenery.dispose();
      this.scenery = buildTrackScenery(
        this.scene,
        this.activeTrack,
        this.activeCatalog,
        this.textures,
        this.isSoftwareGl,
        {
          sceneryShadows: gfxCfg.sceneryShadows,
          volumetricFloodCones: gfxCfg.volumetricFloodCones,
          quality: this.graphicsQuality,
          isMobile: this.isMobileGpu,
          models: this.worldModels,
        }
      );
      this.scenery.setTrackWetness(this.graphicsTuning.trackWetness ?? 0);

      this.applyLighting(nextCatalog.defaultLighting);
      this.resetGridState(this.session.phase === 'title' ? 'title' : 'countdown');
      if (this.session.phase === 'title') this.setShowroomFocus('grid');
      this.precompileSceneShaders();
      this.loadingTrack = false;
      this.emitSnapshot(true);
    } catch (err) {
      console.error('Failed to switch track:', err);
      if (seq === this.trackLoadSeq && !this.disposed) {
        this.loadingTrack = false;
        this.emitSnapshot(true);
      }
    }
  }

  public setTouchInputs(next: Partial<ControlInputs>): void {
    if (
      (next.throttle && next.throttle > 0) ||
      (next.brake && next.brake > 0) ||
      (next.steer && next.steer !== 0) ||
      next.ers
    ) {
      this.audio.unlock();
    }
    if (next.throttle !== undefined) this.touchInputs.throttle = next.throttle;
    if (next.brake !== undefined) this.touchInputs.brake = next.brake;
    if (next.steer !== undefined) this.touchInputs.steer = next.steer;
    if (next.ers !== undefined) this.touchInputs.ers = next.ers;
  }

  private computePlayerSlipstream(): number {
    const trackLen = this.activeTrack.trackLength;
    const pProg = this.session.playerLapProgress;
    const pLat = this.playerPhysics.lateralOffset;
    let best = 0;
    for (let i = 0; i < this.rivals.length; i++) {
      const r = this.rivals[i];
      const gapM = (r.lapProgress - pProg) * trackLen;
      if (gapM > 2.5 && gapM < 34 && Math.abs(r.lateral - pLat) < 1.95) {
        const strength = (1 - (gapM - 2.5) / 31.5) * (1 - Math.abs(r.lateral - pLat) / 2.2);
        if (strength > best) best = strength;
      }
    }
    return best;
  }

  private gatherInputs(): ControlInputs {
    const k = this.keys;
    const keyThrottle = k.has('KeyW') || k.has('ArrowUp') ? 1 : 0;
    const keyBrake = k.has('KeyS') || k.has('ArrowDown') ? 1 : 0;
    const keyLeft = k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0;
    const keyRight = k.has('KeyD') || k.has('ArrowRight') ? 1 : 0;
    const keyErs = k.has('Space') || k.has('ShiftLeft') || k.has('ShiftRight');

    const wetness = this.getEffectiveWetness();
    // FIA Sporting Regs: DRS disabled on Lap 1 (in multi-lap races), under Yellow Flag, or in Wet conditions
    const drsLapAllowed =
      (this.session?.totalLaps ?? 1) <= 1 || (this.session?.currentLap ?? 1) >= 2;
    const drsEligible =
      wetness < 0.35 && this.session?.flagStatus !== 'yellow' && drsLapAllowed;

    const inp = this.scratchInputs;
    inp.throttle = Math.max(keyThrottle, this.touchInputs.throttle);
    inp.brake = Math.max(keyBrake, this.touchInputs.brake);
    inp.steer = Math.max(-1, Math.min(1, keyRight - keyLeft + this.touchInputs.steer));
    inp.ers = keyErs || this.touchInputs.ers;
    inp.drsRequested = drsEligible;
    inp.slipstreamFactor = this.computePlayerSlipstream();
    inp.currentLap = this.session?.currentLap ?? 1;
    inp.assists = ASSIST_PRESETS[this.assistPreset];
    inp.brakeBias = this.brakeBias;
    inp.trackWetness = wetness;
    inp.pitRequested = this.pitRequested;
    inp.nextPitCompound = this.nextPitCompound;
    return inp;
  }

  private emitSnapshot(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastHudEmit < 65) return;
    this.lastHudEmit = now;

    const p = this.playerPhysics;
    const s = this.session;
    const playerLivery = SHOWCASE_LIVERIES.find((l) => l.id === this.liveryId) ?? DEFAULT_LIVERY;
    const bounds = this.minimapGeo.bounds;

    const miniDots: MiniCarDot[] = [];
    if (!this.minimalHud && s.phase !== 'title') {
      for (let i = 0; i < this.rivals.length; i++) {
        const r = this.rivals[i];
        const pt = projectPointToMinimap(r.x, r.z, bounds);
        miniDots.push({
          u: r.u,
          x: pt.x,
          y: pt.y,
          isPlayer: false,
          isHuman: false,
          color: r.livery.swatchHex,
        });
      }
      for (const remote of this.remoteHumans.values()) {
        const pt = projectPointToMinimap(remote.x, remote.z, bounds);
        miniDots.push({
          u: remote.u,
          x: pt.x,
          y: pt.y,
          isPlayer: false,
          isHuman: true,
          color: remote.swatchHex,
        });
      }
      const playerPt = projectPointToMinimap(p.x, p.z, bounds);
      miniDots.push({
        u: p.u,
        x: playerPt.x,
        y: playerPt.y,
        isPlayer: true,
        isHuman: true,
        color: playerLivery.swatchHex,
      });
    }

    this.onSnapshot({
      phase: s.phase,
      trackSlug: this.activeCatalog.slug,
      round: this.activeCatalog.round,
      grandPrix: this.activeCatalog.grandPrix,
      circuitName: this.activeCatalog.circuitName,
      city: this.activeCatalog.city,
      country: this.activeCatalog.country,
      lengthKm: this.activeCatalog.lengthKm,
      catalogLaps: this.activeCatalog.laps,
      selectedLaps: s.totalLaps,
      kit: this.activeCatalog.kit,
      kitLabel: getKitLabel(this.activeCatalog.kit),
      series: this.series,
      liveryId: this.liveryId,
      lighting: this.lighting,
      graphicsQuality: this.graphicsQuality,
      cameraMode: this.cameraMode,
      baseFov: this.baseFov,
      transparentHalo: this.transparentHalo,
      minimalHud: this.minimalHud,
      muted: this.audio.isMuted(),
      modelLoaded: this.modelLoaded,
      worldModelsLoaded: this.worldModelsLoaded,
      loadingTrack: this.loadingTrack,
      aiDifficulty: this.aiDifficulty,
      weather: this.weather,
      assistPreset: this.assistPreset,

      speedKmh: Math.round(Math.abs(p.speedMs) * 3.6),
      gear: p.gear,
      rpmNorm: p.rpmNorm,
      ersBattery: Math.round(p.ersBattery),
      ersActive: p.ersActive,
      ersHarvesting: p.ersHarvesting,
      inDrsZone: p.inDrsZone,
      drsActive: p.drsActive,
      drsDetectionArmed: s.drsDetectionArmed,
      slipstreamActive: p.slipstreamActive,
      tireTemp: Math.round(65 + p.tireTemp * 55),
      tireCompound: p.tireCompound,
      tireHealth: Math.round(p.tireHealth),
      tireStatus: p.tireStatus,
      flatSpot: Math.round(p.flatSpot * 100),
      brakeBias: this.brakeBias,
      inPitLane: p.inPitLane,
      pitLimiterActive: p.pitLimiterActive,
      pitStopTimer: Math.round(p.pitStopTimer * 10) / 10,
      pitRequested: this.pitRequested,
      nextPitCompound: this.nextPitCompound,
      damage: Math.round(p.damage),
      frontWingDamage: Math.round(p.frontWingDamage * 100),
      retired: p.retired,
      surface: p.surface,
      cornerName: s.cornerName,

      position: s.playerPosition,
      totalCars: s.totalCars,
      currentLap: s.currentLap,
      totalLaps: s.totalLaps,
      raceTimeSec: s.raceTimeSec,
      currentLapTimeSec: s.currentLapTimeSec,
      bestLapTimeSec: s.bestLapTimeSec,
      lastLapTimeSec: s.lastLapTimeSec,
      sectorColors: [s.sectorColors[0], s.sectorColors[1], s.sectorColors[2]],
      lastSectorTimes: [s.lastSectorTimes[0], s.lastSectorTimes[1], s.lastSectorTimes[2]],
      flagStatus: s.flagStatus,
      trackLimitsWarnings: s.trackLimitsWarnings,
      timePenaltySec: s.timePenaltySec,
      gapAheadSec: s.gapAheadSec,
      radioMessage: this.radioMessage,
      redLights: s.redLights,
      lightsOut: s.lightsOut,
      lightsBannerTimer: s.lightsBannerTimer,
      launchNotice: s.launchNotice,
      lapNotice: s.lapNotice,
      standings: s.standings,
      miniDots,
      mapTrackPoints: this.minimapGeo.points,
      mapStartX: this.minimapGeo.startX,
      mapStartY: this.minimapGeo.startY,
      battledRivalIds: this.rivals.filter((r) => r.battledPlayer).map((r) => r.id),

      playerX: p.x,
      playerZ: p.z,
      playerHeading: p.heading,
      playerLapProgress: s.playerLapProgress,
      activeSparks: this.particles ? this.particles.getActiveSparkCount() : 0,
      totalCollisionSparks: this.particles ? this.particles.getTotalCollisionSparksEmitted() : 0,
      loadedAudioSamples: this.audio.getLoadedSampleCount(),
      totalAudioSamples: this.audio.getTotalSampleCount(),
      multiplayerActive: this.multiplayerActive,
      remoteHumanCount: this.remoteHumans.size,
    });
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.audio.unlock();
    this.keys.add(e.code);
    if (e.repeat) return;

    const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
      return;
    }

    if (
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'Space'
    ) {
      e.preventDefault();
    }

    if (this.session.phase === 'title') {
      return;
    }

    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (
        this.session.phase === 'countdown' ||
        this.session.phase === 'racing' ||
        this.session.phase === 'paused'
      ) {
        this.togglePause();
      }
    } else if (e.code === 'KeyC') {
      this.toggleCameraMode();
    } else if (e.code === 'KeyB') {
      this.togglePitRequest();
    } else if (e.code === 'KeyT') {
      this.cycleNextPitCompound();
    } else if (e.code === 'KeyV') {
      this.adjustBrakeBias(-0.01);
    } else if (e.code === 'KeyN') {
      this.adjustBrakeBias(0.01);
    } else if (e.code === 'BracketLeft') {
      this.adjustBaseFov(-2);
    } else if (e.code === 'BracketRight') {
      this.adjustBaseFov(2);
    } else if (e.code === 'KeyH') {
      this.toggleMinimalHud();
    } else if (e.code === 'KeyM') {
      this.toggleMuted();
    } else if (e.code === 'KeyR' && this.session.phase !== 'countdown') {
      this.restartRace();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handlePointerDown = (e: PointerEvent): void => {
    if (this.session.phase !== 'title') return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    this.showroomDragging = true;
    this.showroomLastX = e.clientX;
    this.showroomLastY = e.clientY;
    this.showroomLastInteractTime = this.elapsed;
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.showroomDragging || this.session.phase !== 'title') return;
    const dx = e.clientX - this.showroomLastX;
    const dy = e.clientY - this.showroomLastY;
    this.showroomLastX = e.clientX;
    this.showroomLastY = e.clientY;
    this.showroomTargetYaw -= dx * 0.0075;
    this.showroomTargetPitch = Math.max(
      0.06,
      Math.min(1.12, this.showroomTargetPitch + dy * 0.0055)
    );
    this.showroomLastInteractTime = this.elapsed;
  };

  private handlePointerUp = (): void => {
    this.showroomDragging = false;
  };

  private handleWheel = (e: WheelEvent): void => {
    if (this.session.phase !== 'title') return;
    this.showroomTargetDist = Math.max(
      1.9,
      Math.min(14.5, this.showroomTargetDist + e.deltaY * 0.0045)
    );
    this.showroomLastInteractTime = this.elapsed;
  };

  private handleBlur = (): void => {
    this.keys.clear();
    this.showroomDragging = false;
    this.touchInputs = { throttle: 0, brake: 0, steer: 0, ers: false };
    this.audio.silenceEngine();
  };

  private handleVisibility = (): void => {
    if (document.hidden) {
      this.handleBlur();
    }
  };

  private attachEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    document.addEventListener('visibilitychange', this.handleVisibility);

    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('wheel', this.handleWheel, { passive: true });
    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.onContextLost(true);
  };

  private handleContextRestored = (): void => {
    this.onContextLost(false);
  };

  public handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const targetDpr = this.computeTargetDpr();
    this.renderer.setPixelRatio(targetDpr);
    this.renderer.setSize(w, h);
    this.postFx.resize(w, h, targetDpr);
    if (this.scene && this.camera) {
      this.postFx.render();
    }
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.timerId = window.setTimeout(cb, 16);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (status === gl.UNSIGNALED) {
        this.timerId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.timerId = window.setTimeout(cb, 16);
      }
    };
    this.timerId = window.setTimeout(poll, 5);
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;

      const now = performance.now();
      const maxDt = this.isSoftwareGl ? 0.14 : 0.05;
      const dt = Math.min(maxDt, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;
      this.elapsed += dt;

      const phase = this.session.phase;
      const effectiveWetness = this.getEffectiveWetness();
      if (this.radioTimer > 0) {
        this.radioTimer = Math.max(0, this.radioTimer - dt);
        if (this.radioTimer === 0) {
          this.radioMessage = '';
          this.audio.playRadioSquelch(false);
          this.emitSnapshot(true);
        }
      }
      const inputs = this.gatherInputs();
      const playerLivery = SHOWCASE_LIVERIES.find((l) => l.id === this.liveryId) ?? DEFAULT_LIVERY;

      if (phase === 'countdown' || phase === 'racing') {
        const canMove = phase === 'racing';

        stepCarPhysics(
          this.playerPhysics,
          inputs,
          this.activeTrack,
          this.series,
          dt,
          canMove
        );

        stepRivals(
          this.rivals,
          this.playerPhysics,
          this.session.playerLapProgress,
          this.activeTrack,
          this.series,
          dt,
          canMove,
          this.aiDifficulty,
          effectiveWetness
        );

        // Pit lane entry, pneumatic wheel guns & fresh tire compound 3D rig swap
        const pPit = this.playerPhysics;
        if (pPit.inPitLane && !this.lastInPitLane) {
          this.pitRequested = false;
          this.triggerEngineerRadio('Pit limiter engaged — 80 km/h. Guide to your team pit box.');
          this.emitSnapshot(true);
        }
        this.lastInPitLane = pPit.inPitLane;
        if (pPit.pitStopJustStarted) {
          this.audio.playPitStopWheelGuns();
          this.emitSnapshot(true);
        }
        if (pPit.pitStopJustCompleted) {
          this.tireCompound = pPit.tireCompound;
          applyTireCompoundToCarRig(this.playerRig, pPit.tireCompound);
          const fittedLbl = TIRE_COMPOUNDS[pPit.tireCompound]?.label ?? 'Medium';
          this.triggerEngineerRadio(`2.4s stop — fresh ${fittedLbl}s fitted, wing repaired. Go go!`);
          this.radioWarnedWornTires = false;
          this.emitSnapshot(true);
        }
        for (let ri = 0; ri < this.rivals.length; ri++) {
          const rp = this.rivals[ri].phys;
          if (rp.pitStopJustCompleted && this.rivalRigs[ri]) {
            applyTireCompoundToCarRig(this.rivalRigs[ri], rp.tireCompound);
          }
        }

        if (canMove) {
          const bump = resolveCarCollisions(this.playerPhysics, this.rivals, this.collisionEvent);
          if (bump > 0) {
            this.cameraTrauma = Math.min(1, this.cameraTrauma + bump * 0.65);
            this.audio.playImpactThud(bump * 0.85);

            const ce = this.collisionEvent;
            // Dedicated 3D collision spark burst + impact flash at the exact opponent contact point
            this.particles.emitCollisionSparks({
              x: ce.contactX,
              y: ce.contactY,
              z: ce.contactZ,
              normalX: ce.normalX ?? 0,
              normalZ: ce.normalZ ?? 1,
              carVx: this.playerPhysics.vx,
              carVz: this.playerPhysics.vz,
              intensity: Math.max(0.35, bump),
              source: 'opponent',
            });

            // Emit carbon-fiber debris shards from BOTH player and struck opponent
            const struckRival = this.rivals.find((rv) => rv.id === ce.rivalId);
            const oppColor = struckRival ? struckRival.livery.bodyColor : 0xe2e8f0;
            const shardCount = bump > 0.55 ? 8 : 5;
            for (let d = 0; d < shardCount; d++) {
              const colorHex =
                d % 3 === 0
                  ? 0x1a1e24
                  : d % 3 === 1
                  ? oppColor
                  : playerLivery.bodyColor;
              this.particles.emitDebris(
                ce.contactX + (Math.random() - 0.5) * 0.9,
                ce.contactY + Math.random() * 0.35,
                ce.contactZ + (Math.random() - 0.5) * 0.9,
                this.playerPhysics.vx * 0.42 + (Math.random() - 0.5) * 15,
                2.6 + Math.random() * 5.6,
                this.playerPhysics.vz * 0.42 + (Math.random() - 0.5) * 15,
                colorHex,
                0.8 + Math.random() * 0.75
              );
            }
          }

          // Spawn flying 3D detached F1 wheel(s) and carbon shards when an OPPONENT loses a wheel in a high-speed crash
          for (let ri = 0; ri < this.rivals.length; ri++) {
            const rv = this.rivals[ri];
            const rp = rv.phys;
            if (rp.wheelJustDetached !== 0) {
              const rfx = Math.sin(rp.heading);
              const rfz = Math.cos(rp.heading);
              const rrx = -rfz;
              const rrz = rfx;
              const rMask = rp.wheelJustDetached;
              rp.wheelJustDetached = 0;

              for (let wIdx = 0; wIdx < 4; wIdx++) {
                if ((rMask & (1 << wIdx)) === 0) continue;
                const isFront = wIdx < 2;
                const isRight = wIdx === 1 || wIdx === 3;
                const sideSign = isRight ? 1 : -1;
                const fwdOffset = isFront ? 1.55 : -1.55;
                const latOffset = sideSign * 0.85;
                const wx = rp.x + rfx * fwdOffset + rrx * latOffset;
                const wy = rp.y + 0.38;
                const wz = rp.z + rfz * fwdOffset + rrz * latOffset;

                this.particles.emitDetachedWheel(
                  wx,
                  wy,
                  wz,
                  rp.vx * 0.72 + rfx * 9 + rrx * sideSign * (6.5 + Math.random() * 5),
                  6.8 + Math.random() * 3.5,
                  rp.vz * 0.72 + rfz * 9 + rrz * sideSign * (6.5 + Math.random() * 5)
                );

                this.particles.emitCollisionSparks({
                  x: wx,
                  y: wy - 0.15,
                  z: wz,
                  normalX: rrx * sideSign,
                  normalZ: rrz * sideSign,
                  carVx: rp.vx,
                  carVz: rp.vz,
                  intensity: 1.0,
                  source: 'opponent',
                });

                for (let s = 0; s < 6; s++) {
                  this.particles.emitDebris(
                    wx,
                    wy,
                    wz,
                    rp.vx * 0.4 + (Math.random() - 0.5) * 16,
                    3.0 + Math.random() * 5.5,
                    rp.vz * 0.4 + (Math.random() - 0.5) * 16,
                    s % 2 === 0 ? rv.livery.bodyColor : 0x1a1e24,
                    0.9 + Math.random() * 0.7
                  );
                }
              }
            }

            if (rp.frontWingJustDetached) {
              rp.frontWingJustDetached = false;
              const rfx = Math.sin(rp.heading);
              const rfz = Math.cos(rp.heading);
              const noseX = rp.x + rfx * 2.15;
              const noseY = rp.y + rp.groundClearance + 0.25;
              const noseZ = rp.z + rfz * 2.15;
              for (let s = 0; s < 8; s++) {
                this.particles.emitDebris(
                  noseX + (Math.random() - 0.5) * 1.2,
                  noseY + Math.random() * 0.22,
                  noseZ + (Math.random() - 0.5) * 1.2,
                  rp.vx * 0.55 + (Math.random() - 0.5) * 17,
                  2.6 + Math.random() * 5.4,
                  rp.vz * 0.55 + (Math.random() - 0.5) * 17,
                  s % 3 === 0 ? rv.livery.accentColor : s % 3 === 1 ? rv.livery.bodyColor : 0x16191f,
                  1.15 + Math.random() * 0.85
                );
              }
            }
          }

          // Dedicated barrier collision & wall-scraping spark system at the exact barrier contact point
          if (this.playerPhysics.wallImpact > 0.04 || this.playerPhysics.wallScrape > 0.08) {
            const p = this.playerPhysics;
            const wi = p.wallImpact;
            const sparkIntensity = Math.max(wi, p.wallScrape * 0.65);

            this.particles.emitCollisionSparks({
              x: p.wallContactX,
              y: p.wallContactY,
              z: p.wallContactZ,
              normalX: p.wallNormalX,
              normalZ: p.wallNormalZ,
              carVx: p.vx,
              carVz: p.vz,
              intensity: sparkIntensity,
              source: 'barrier',
            });

            if (wi > 0.08) {
              this.cameraTrauma = Math.min(1, this.cameraTrauma + wi * 0.82);
              this.audio.playImpactThud(wi);
            }

            // Burst carbon-fiber aero shards on medium/heavy barrier hits
            if (wi > 0.25) {
              const shardCount = wi > 0.6 ? 7 : 4;
              for (let d = 0; d < shardCount; d++) {
                const shardColor = d % 3 === 0 ? playerLivery.accentColor : 0x1a1e24;
                this.particles.emitDebris(
                  p.wallContactX + (Math.random() - 0.5) * 0.8,
                  p.wallContactY + Math.random() * 0.25,
                  p.wallContactZ + (Math.random() - 0.5) * 0.8,
                  p.vx * 0.35 + (Math.random() - 0.5) * 15,
                  2.4 + Math.random() * 5.8,
                  p.vz * 0.35 + (Math.random() - 0.5) * 15,
                  shardColor,
                  0.8 + Math.random() * 0.75
                );
              }
            }
          }

          // 200+ km/h terminal crash: spawn full-size 3D detached F1 tire(s) flying & bouncing off the car!
          if (this.playerPhysics.wheelJustDetached !== 0) {
            const p = this.playerPhysics;
            const fx = Math.sin(p.heading);
            const fz = Math.cos(p.heading);
            const rx = -fz;
            const rz = fx;
            const mask = p.wheelJustDetached;
            p.wheelJustDetached = 0;

            for (let wIdx = 0; wIdx < 4; wIdx++) {
              if ((mask & (1 << wIdx)) === 0) continue;
              const isFront = wIdx < 2;
              const isRight = wIdx === 1 || wIdx === 3;
              const sideSign = isRight ? 1 : -1;
              const fwdOffset = isFront ? 1.55 : -1.55;
              const latOffset = sideSign * 0.85;
              const wx = p.x + fx * fwdOffset + rx * latOffset;
              const wy = p.y + p.groundClearance + 0.38;
              const wz = p.z + fz * fwdOffset + rz * latOffset;

              // Launch the 3D F1 tire forward + upward + outward so it bounces down the track
              this.particles.emitDetachedWheel(
                wx,
                wy,
                wz,
                p.vx * 0.75 + fx * 11 + rx * sideSign * (7 + Math.random() * 5),
                7.2 + Math.random() * 3.5,
                p.vz * 0.75 + fz * 11 + rz * sideSign * (7 + Math.random() * 5)
              );

              // Shower of suspension carbon shards & sparks from the sheared wheel hub
              for (let s = 0; s < 7; s++) {
                this.particles.emitDebris(
                  wx,
                  wy,
                  wz,
                  p.vx * 0.45 + (Math.random() - 0.5) * 18,
                  3.2 + Math.random() * 6.0,
                  p.vz * 0.45 + (Math.random() - 0.5) * 18,
                  s % 2 === 0 ? 0x1a1e24 : playerLivery.bodyColor,
                  0.95 + Math.random() * 0.75
                );
                this.particles.emitSpark(
                  wx,
                  wy - 0.2,
                  wz,
                  (Math.random() - 0.5) * 22,
                  2.5 + Math.random() * 4.5,
                  (Math.random() - 0.5) * 22,
                  p.heading,
                  1.2
                );
              }
            }

            this.cameraTrauma = 1.0;
            this.audio.playImpactThud(1.0);
            this.emitSnapshot(true);
          }

          // Shattered front wing detachment: burst painted endplates & carbon flap debris from the nose
          if (this.playerPhysics.frontWingJustDetached) {
            const p = this.playerPhysics;
            p.frontWingJustDetached = false;
            const fx = Math.sin(p.heading);
            const fz = Math.cos(p.heading);
            const rx = -fz;
            const rz = fx;
            const noseX = p.x + fx * 2.2;
            const noseY = p.y + p.groundClearance + 0.24;
            const noseZ = p.z + fz * 2.2;

            for (let s = 0; s < 10; s++) {
              const lateralSpread = (Math.random() - 0.5) * 1.55;
              const col =
                s % 3 === 0
                  ? playerLivery.accentColor
                  : s % 3 === 1
                  ? playerLivery.bodyColor
                  : 0x16191f;
              this.particles.emitDebris(
                noseX + rx * lateralSpread,
                noseY + Math.random() * 0.2,
                noseZ + rz * lateralSpread,
                p.vx * 0.52 + (Math.random() - 0.5) * 18,
                2.8 + Math.random() * 5.8,
                p.vz * 0.52 + (Math.random() - 0.5) * 18,
                col,
                1.2 + Math.random() * 0.9
              );
              if (s < 5) {
                this.particles.emitSpark(
                  noseX + rx * lateralSpread,
                  noseY,
                  noseZ + rz * lateralSpread,
                  (Math.random() - 0.5) * 18,
                  2.0 + Math.random() * 3.8,
                  (Math.random() - 0.5) * 18,
                  p.heading,
                  1.05
                );
              }
            }

            this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.55);
            this.audio.playImpactThud(0.85);
            this.emitSnapshot(true);
          }
        }

        const remoteStandings = this.scratchRemoteStandings;
        remoteStandings.length = 0;
        for (const remote of this.remoteHumans.values()) {
          remoteStandings.push({
            id: remote.id,
            label: remote.name,
            teamName: remote.teamName,
            lapProgress: remote.lapProgress,
            finishTimeSec: remote.finishTimeSec,
            swatchHex: remote.swatchHex,
          });
        }

        this.stepRemoteHumanCars(dt, canMove);

        const sessTel = this.scratchSessionTelemetry;
        sessTel.surface = this.playerPhysics.surface;
        sessTel.speedMs = this.playerPhysics.speedMs;
        sessTel.throttle = inputs.throttle;
        sessTel.inPitLane = this.playerPhysics.inPitLane;

        const events = stepRaceSession(
          this.session,
          this.playerPhysics.u,
          this.playerPhysics.rpmNorm,
          this.rivals,
          playerLivery.teamName,
          playerLivery.swatchHex,
          this.activeTrack,
          dt,
          remoteStandings,
          sessTel
        );

        // Contextual Race Engineer Radio Callouts (FIA Flags, Track Limits, DRS Lap 2, Tyre Wear)
        if (events.flagChangedTo === 'yellow') {
          this.triggerEngineerRadio('Yellow flag ahead — slow car on circuit, DRS disabled.');
          this.emitSnapshot(true);
        } else if (events.flagChangedTo === 'blue') {
          this.triggerEngineerRadio('Blue flag — faster car lapping, hold a predictable line.');
          this.emitSnapshot(true);
        }
        if (events.trackLimitsWarningTriggered !== null) {
          const w = events.trackLimitsWarningTriggered;
          if (w < 3) {
            this.triggerEngineerRadio(`Track limits warning (${w}/3) — keep it inside the white lines.`);
          } else if (w === 3) {
            this.triggerEngineerRadio('Black & white flag (3/3) — next track limits is a +3.0s penalty!');
          } else {
            this.triggerEngineerRadio(`+3.0s FIA time penalty — exceeding track limits (${this.session.timePenaltySec.toFixed(0)}s total).`);
          }
          this.emitSnapshot(true);
        }
        if (
          phase === 'racing' &&
          !this.radioWarnedWornTires &&
          !this.playerPhysics.retired &&
          !this.playerPhysics.inPitLane &&
          this.playerPhysics.tireHealth < 34
        ) {
          this.radioWarnedWornTires = true;
          this.triggerEngineerRadio('Tyres are worn past the cliff — press [B] to box this lap.');
          this.emitSnapshot(true);
        }

        // Transition to RETIRED (finished) once the crippled 3-wheeled car skids to a halt (or after 1.5s)
        if (this.playerPhysics.retired && this.session.phase === 'racing') {
          if (
            this.playerPhysics.retiredTimer >= 1.5 ||
            (this.playerPhysics.retiredTimer >= 0.25 && this.playerPhysics.totalSpeedMs < 2.0)
          ) {
            this.session.phase = 'finished';
            this.audio.silenceEngine();
            this.syncBodyState();
            this.emitSnapshot(true);
          }
        }

        if (events.lapCompleted !== null) {
          this.playerPhysics.tireHealth = applyLapTireWear(
            this.playerPhysics.tireHealth,
            events.lapCompleted,
            this.playerPhysics.tireCompound
          );
          this.playerPhysics.tireStatus = getTireHealthStatus(this.playerPhysics.tireHealth);
          if (Math.abs(this.playerPhysics.speedMs) > 45) {
            this.audio.playRivalFlyby(Math.abs(this.playerPhysics.speedMs) * 0.65, 0);
          }
          if (
            this.session.currentLap === 2 &&
            !this.radioAnnouncedDrsLap2 &&
            effectiveWetness < 0.35 &&
            this.session.phase === 'racing'
          ) {
            this.radioAnnouncedDrsLap2 = true;
            this.triggerEngineerRadio('DRS enabled from this lap — push to close the gap!');
          } else if (
            this.session.currentLap === this.session.totalLaps &&
            this.session.phase === 'racing'
          ) {
            this.triggerEngineerRadio('Final lap — deploy overtake battery, everything you have!');
          }
          this.emitSnapshot(true);
        }

        if (events.lightJustIlluminated !== null) {
          this.scenery.setStartLights(this.session.redLights, false);
          this.audio.playStartLightTone(false);
          this.emitSnapshot(true);
        }

        if (events.lightsOutJustTriggered) {
          this.scenery.setStartLights(0, true);
          this.audio.playStartLightTone(true);
          if (effectiveWetness >= 0.35) {
            this.triggerEngineerRadio('Lights out — low grip in the spray, watch painted kerbs into T1!');
          } else {
            this.triggerEngineerRadio('Good launch — elbows out into Turn 1, DRS active Lap 2.');
          }
          if (events.launchSpeedMs !== null) {
            const fx = Math.sin(this.playerPhysics.heading);
            const fz = Math.cos(this.playerPhysics.heading);
            this.playerPhysics.vx = fx * events.launchSpeedMs;
            this.playerPhysics.vz = fz * events.launchSpeedMs;
            this.playerPhysics.speedMs = events.launchSpeedMs;
          }
          // AI launch speed scaled by difficulty & applied to shared physics velocity vector
          const aiBaseLaunch =
            this.aiDifficulty === 'easy' ? 5.6 : this.aiDifficulty === 'medium' ? 7.4 : 8.8;
          const aiStepLaunch =
            this.aiDifficulty === 'easy' ? 0.14 : this.aiDifficulty === 'medium' ? 0.22 : 0.28;
          for (let i = 0; i < this.rivals.length; i++) {
            const r = this.rivals[i];
            const launchSpd = aiBaseLaunch + (this.rivals.length - i) * aiStepLaunch;
            const rfx = Math.sin(r.phys.heading);
            const rfz = Math.cos(r.phys.heading);
            r.phys.vx = rfx * launchSpd;
            r.phys.vz = rfz * launchSpd;
            r.phys.speedMs = launchSpd;
            r.phys.totalSpeedMs = launchSpd;
            r.speedMs = launchSpd;
          }
          this.syncBodyState();
          this.emitSnapshot(true);
        }

        if (events.raceJustFinished) {
          this.audio.playFinishFanfare();
          this.audio.silenceEngine();
          this.syncBodyState();
          this.emitSnapshot(true);
        }

        const engineActive =
          (phase === 'countdown' || phase === 'racing') && !this.playerPhysics.retired;
        const pAudio = this.playerPhysics;
        for (let w = 0; w < 4; w++) {
          this.scratchWheelSurfaces[w] = pAudio.wheels[w].surface;
        }
        this.scratchAudioTelemetry.brake = inputs.brake;
        this.scratchAudioTelemetry.brakeGlow = pAudio.brakeGlow;
        this.scratchAudioTelemetry.brakeLockup = pAudio.brakeLockup;
        this.scratchAudioTelemetry.revLimiterActive = pAudio.revLimiterActive;
        this.scratchAudioTelemetry.pitLimiterActive = pAudio.pitLimiterActive;
        this.scratchAudioTelemetry.inPitLane = pAudio.inPitLane;
        this.scratchAudioTelemetry.trackWetness = effectiveWetness;
        this.scratchAudioTelemetry.engineLoad = pAudio.engineLoad;
        this.scratchAudioTelemetry.downshiftBlip = pAudio.downshiftBlipTimer > 0;
        this.scratchAudioTelemetry.shiftCutTimer = pAudio.shiftCutTimer;
        this.scratchAudioTelemetry.drsActive = pAudio.drsActive;
        this.scratchAudioTelemetry.inDrsZone = pAudio.inDrsZone;
        this.scratchAudioTelemetry.bottoming = pAudio.bottoming;
        this.scratchAudioTelemetry.series = this.series;
        this.scratchAudioTelemetry.dt = dt;
        this.scratchAudioTelemetry.wheelSurfaces = this.scratchWheelSurfaces;

        // Environment acoustics: Monaco Fairmont Tunnel echo -> street canyon walls -> pit wall -> open plains
        const inMonacoTunnel =
          this.activeCatalog.slug === 'monaco' && pAudio.u > 0.58 && pAudio.u < 0.625;
        const nearPitComplex = pAudio.u > 0.96 || pAudio.u < 0.04;
        const wallProximity =
          this.activeCatalog.hasStreetWalls
            ? 0.36
            : nearPitComplex
            ? 0.22
            : 0.06;
        this.audio.setEnvironmentReverb(inMonacoTunnel ? 0.88 : wallProximity);

        this.audio.updateEngine(
          pAudio.rpmNorm,
          inputs.throttle,
          pAudio.gear,
          pAudio.speedMs,
          pAudio.slipRatio,
          pAudio.surface,
          pAudio.ersActive,
          engineActive,
          this.scratchAudioTelemetry
        );
        this.audio.updateScrape(
          engineActive ? pAudio.wallScrape : 0,
          pAudio.speedMs
        );

        // Pooled continuous 3D Doppler rival engine audio + close pass-by Ferrari flyby burst
        if (this.scratchRivalAudio.length !== this.rivals.length) {
          this.scratchRivalAudio = this.rivals.map((rv) => ({
            x: rv.x,
            z: rv.z,
            vx: rv.phys.vx,
            vz: rv.phys.vz,
            speedMs: rv.speedMs,
            active: !rv.phys.retired,
          }));
        } else {
          for (let i = 0; i < this.rivals.length; i++) {
            const rv = this.rivals[i];
            const dst = this.scratchRivalAudio[i];
            dst.x = rv.x;
            dst.z = rv.z;
            dst.vx = rv.phys.vx;
            dst.vz = rv.phys.vz;
            dst.speedMs = rv.speedMs;
            dst.active = !rv.phys.retired;
          }
        }
        this.audio.updateRivalsAudio(
          pAudio.x,
          pAudio.z,
          pAudio.vx,
          pAudio.vz,
          pAudio.heading,
          this.scratchRivalAudio,
          engineActive
        );

        if (phase === 'racing' && !pAudio.retired) {
          for (let i = 0; i < this.rivals.length; i++) {
            const rv = this.rivals[i];
            const dx = rv.x - pAudio.x;
            const dz = rv.z - pAudio.z;
            const distSq = dx * dx + dz * dz;
            if (distSq < 85) {
              const relSpd = Math.abs(pAudio.speedMs - rv.speedMs);
              if (relSpd > 14) {
                const rx = -Math.cos(pAudio.heading);
                const rz = Math.sin(pAudio.heading);
                const latSide = (dx * rx + dz * rz) / Math.max(1, Math.sqrt(distSq));
                this.audio.playRivalFlyby(relSpd, Math.max(-1, Math.min(1, latSide)));
                break;
              }
            }
          }
        }
      } else {
        this.audio.silenceEngine();
      }

      // Sync visual 3D cars, per-wheel suspension travel, steering wheel RPM LEDs & distance LODs
      this.syncCarMeshes();
      const rough =
        this.playerPhysics.surface === 'kerb' ||
        this.playerPhysics.surface === 'gravel' ||
        this.playerPhysics.surface === 'grass';
      for (let w = 0; w < 4; w++) {
        this.scratchWheelComp[w] = this.playerPhysics.wheels[w].compression;
      }
      this.playerRig.setLodLevel(0);
      updateCarRigAnimation(
        this.playerRig,
        this.playerPhysics.speedMs,
        this.playerPhysics.steerAngle,
        this.playerPhysics.aLong,
        this.playerPhysics.aLat,
        this.playerPhysics.drsActive,
        inputs.brake > 0.15,
        rough,
        dt,
        this.elapsed,
        this.playerPhysics.brakeGlow,
        this.playerPhysics.frontWingDamage,
        this.playerPhysics.impactJolt,
        this.playerPhysics.detachedWheels,
        this.playerPhysics.ersActive,
        this.playerPhysics.frontWingDetached,
        this.playerPhysics.pitchAngle,
        this.playerPhysics.rollAngle,
        this.playerPhysics.groundClearance,
        this.playerPhysics.rpmNorm,
        this.scratchWheelComp,
        this.playerPhysics.ersHarvesting,
        this.playerPhysics.pitLimiterActive,
        effectiveWetness
      );

      // Distance-culled rival rig LOD, nearest-N shadow cap, far visibility culling & animation culling
      const gfxCfg = GRAPHICS_PRESETS[this.graphicsQuality];
      const rivalCastShadow = gfxCfg.rivalShadows && gfxCfg.shadowsEnabled && !this.isSoftwareGl;
      const maxShadowRivals = this.isMobileGpu ? 3 : 6;
      const shadowCullRadius = this.isMobileGpu ? 34 : Math.min(48, gfxCfg.shadowFrustumHalf + 8);
      const shadowCullDistSq = shadowCullRadius * shadowCullRadius;
      const lod0DistSq = this.isMobileGpu ? 38 * 38 : 58 * 58;
      const lod1DistSq = this.isMobileGpu ? 95 * 95 : 145 * 145;
      const maxVisDistSq = this.isMobileGpu ? 320 * 320 : 440 * 440;
      const px = this.playerPhysics.x;
      const pz = this.playerPhysics.z;
      const maxAnimDistSq = 185 * 185;

      // Pass 1 (zero-GC): identify the nearest N rivals inside the shadow frustum
      this.scratchShadowMask.fill(0);
      if (rivalCastShadow) {
        const topIdx = this.scratchShadowTopIdx;
        const topDist = this.scratchShadowTopDist;
        for (let k = 0; k < maxShadowRivals; k++) {
          topIdx[k] = -1;
          topDist[k] = shadowCullDistSq;
        }
        for (let i = 0; i < this.rivals.length; i++) {
          const r = this.rivals[i];
          const dSq = (r.x - px) * (r.x - px) + (r.z - pz) * (r.z - pz);
          if (dSq >= topDist[maxShadowRivals - 1]) continue;
          let pos = maxShadowRivals - 1;
          while (pos > 0 && dSq < topDist[pos - 1]) {
            topDist[pos] = topDist[pos - 1];
            topIdx[pos] = topIdx[pos - 1];
            pos--;
          }
          topDist[pos] = dSq;
          topIdx[pos] = i;
        }
        for (let k = 0; k < maxShadowRivals; k++) {
          if (topIdx[k] >= 0) this.scratchShadowMask[topIdx[k]] = 1;
        }
      }

      for (let i = 0; i < this.rivals.length; i++) {
        const r = this.rivals[i];
        const rig = this.rivalRigs[i];
        if (!rig) continue;
        const dSq = (r.x - px) * (r.x - px) + (r.z - pz) * (r.z - pz);
        const visible = dSq < maxVisDistSq;
        rig.root.visible = visible;
        if (!visible) {
          rig.setCastShadow(false);
          continue;
        }
        rig.setLodLevel(dSq < lod0DistSq ? 0 : dSq < lod1DistSq ? 1 : 2);
        rig.setCastShadow(this.scratchShadowMask[i] === 1);
        if (dSq > maxAnimDistSq) continue;
        updateCarRigAnimation(
          rig,
          r.speedMs,
          r.steerAngle,
          r.phys.aLong,
          r.phys.aLat,
          r.drsActive,
          r.braking,
          r.phys.surface !== 'asphalt',
          dt,
          this.elapsed,
          r.brakeGlow,
          r.phys.frontWingDamage,
          r.phys.impactJolt,
          r.phys.detachedWheels,
          r.ersActive,
          r.phys.frontWingDetached,
          r.phys.pitchAngle,
          r.phys.rollAngle,
          r.phys.groundClearance,
          r.phys.rpmNorm,
          undefined,
          r.phys.ersHarvesting,
          r.phys.pitLimiterActive,
          effectiveWetness
        );
      }

      // Pooled Zero-GC particle effects: titanium floor sparks + wet rooster-tail spray + volumetric tire smoke + crash smoke + skid marks
      this.carLightFlash = Math.max(0, this.carLightFlash - dt * 6.5);
      if (phase === 'racing') {
        const p = this.playerPhysics;
        const fx = Math.sin(p.heading);
        const fz = Math.cos(p.heading);
        const rx = -fz;
        const rz = fx;
        const absSpd = Math.abs(p.speedMs);
        const onGround = p.groundClearance < 0.05;

        // Dense wet-weather diffuser & rear-tire rooster-tail mist spray (player + nearby rivals)
        if (effectiveWetness > 0.22) {
          if (onGround && absSpd > 13) {
            const sprayInt = Math.min(1.4, (absSpd / 55) * effectiveWetness * 1.35);
            const side = Math.random() > 0.5 ? 0.72 : -0.72;
            this.particles.emitWaterSpray(
              p.x - fx * 2.15 + rx * side * (Math.random() > 0.35 ? 1 : 0),
              p.y + 0.22,
              p.z - fz * 2.15 + rz * side * (Math.random() > 0.35 ? 1 : 0),
              p.vx * 0.26 - fx * 3.5,
              1.6 + Math.min(2.4, absSpd * 0.035),
              p.vz * 0.26 - fz * 3.5,
              sprayInt
            );
          }
          for (let i = 0; i < this.rivals.length; i++) {
            const rv = this.rivals[i];
            if (rv.speedMs < 15 || rv.phys.retired) continue;
            const dSq = (rv.x - px) * (rv.x - px) + (rv.z - pz) * (rv.z - pz);
            if (dSq > 155 * 155) continue;
            if (Math.random() < Math.min(0.68, effectiveWetness * 0.72)) {
              const rfx = Math.sin(rv.heading);
              const rfz = Math.cos(rv.heading);
              this.particles.emitWaterSpray(
                rv.x - rfx * 2.2,
                rv.y + 0.24,
                rv.z - rfz * 2.2,
                rv.phys.vx * 0.24 - rfx * 3.2,
                1.5 + Math.min(2.2, rv.speedMs * 0.03),
                rv.phys.vz * 0.24 - rfz * 3.2,
                Math.min(1.35, (rv.speedMs / 56) * effectiveWetness * 1.3)
              );
            }
          }
        }

        const highDownforceCompression =
          onGround && absSpd > 75 && (p.surface === 'kerb' || Math.sin(this.elapsed * 23) > 0.9);
        const crashLandingBounce = onGround && p.vy > 0.5 && p.impactJolt > 0.3;
        if (
          (onGround && p.bottoming > 0.28) ||
          p.wallImpact > 0.12 ||
          highDownforceCompression ||
          crashLandingBounce
        ) {
          const sparkIntensity = Math.min(
            1,
            Math.max(p.bottoming, p.wallImpact, crashLandingBounce ? 0.9 : 0.45)
          );
          this.carLightFlash = Math.max(
            this.carLightFlash,
            p.wallImpact > 0.12 || crashLandingBounce ? 1.0 : 0.65
          );
          this.particles.emitFloorSparks(
            p.x - fx * 1.45,
            p.y + p.groundClearance + 0.11,
            p.z - fz * 1.45,
            fx,
            fz,
            rx,
            rz,
            p.heading,
            p.speedMs,
            sparkIntensity
          );
        }
        if (onGround && (p.surface === 'gravel' || p.surface === 'grass') && absSpd > 6) {
          const dustCol = p.surface === 'gravel' ? 0xc2ab87 : 0x5c7544;
          const side = Math.random() > 0.5 ? 0.8 : -0.8;
          this.particles.emitDust(
            p.x - fx * 1.7 + rx * side,
            p.y + 0.24,
            p.z - fz * 1.7 + rz * side,
            -fx * 2 + (Math.random() - 0.5) * 2.2,
            1.4 + Math.random() * 1.2,
            -fz * 2 + (Math.random() - 0.5) * 2.2,
            dustCol,
            1.35
          );
        } else if (onGround && p.brakeLockup > 0.2 && absSpd > 14) {
          // Per-wheel billowing white tyre smoke plume from actively locking front tire(s)!
          const lockFL = p.wheels[0].locked || (!p.wheels[1].locked && p.brakeLockup > 0.24);
          const lockFR = p.wheels[1].locked;
          if (lockFL) {
            this.particles.emitTireSmoke(
              p.x + fx * 1.52 - rx * 0.84,
              p.y + 0.2,
              p.z + fz * 1.52 - rz * 0.84,
              p.vx * 0.15,
              0.75 + Math.random() * 0.55,
              p.vz * 0.15,
              Math.min(1, p.brakeLockup * 1.15),
              0xf1f5f9
            );
          }
          if (lockFR) {
            this.particles.emitTireSmoke(
              p.x + fx * 1.52 + rx * 0.84,
              p.y + 0.2,
              p.z + fz * 1.52 + rz * 0.84,
              p.vx * 0.15,
              0.75 + Math.random() * 0.55,
              p.vz * 0.15,
              Math.min(1, p.brakeLockup * 1.15),
              0xf1f5f9
            );
          }
        } else if (onGround && (p.slipRatio > 0.22 || p.powerOversteer > 0.22) && absSpd > 10) {
          // Billowing rear tyre smoke under heavy corner-exit wheelspin or drift
          const smokeIntensity = Math.min(1, Math.max(p.slipRatio, p.powerOversteer));
          const side = p.aLat >= 0 ? -0.8 : 0.8;
          this.particles.emitTireSmoke(
            p.x - fx * 1.62 + rx * side,
            p.y + 0.2,
            p.z - fz * 1.62 + rz * side,
            p.vx * 0.18,
            0.85 + Math.random() * 0.65,
            p.vz * 0.18,
            smokeIntensity,
            0xe2e8f0
          );
        }

        // Dark oil/engine crash smoke plume from heavily damaged or retired cars (player & nearby rivals)
        if ((p.retired || p.damage > 60) && Math.random() < (p.retired ? 0.65 : 0.32)) {
          this.particles.emitDust(
            p.x - fx * 1.35 + (Math.random() - 0.5) * 0.4,
            p.y + p.groundClearance + 0.52,
            p.z - fz * 1.35 + (Math.random() - 0.5) * 0.4,
            p.vx * 0.2 + (Math.random() - 0.5) * 1.5,
            1.8 + Math.random() * 1.4,
            p.vz * 0.2 + (Math.random() - 0.5) * 1.5,
            p.retired ? 0x161b22 : 0x2b3340,
            p.retired ? 1.65 : 1.32
          );
        }
        for (let i = 0; i < this.rivals.length; i++) {
          const rv = this.rivals[i];
          const rp = rv.phys;
          if (!rp.retired && rp.damage <= 65) continue;
          const dSq = (rv.x - px) * (rv.x - px) + (rv.z - pz) * (rv.z - pz);
          if (dSq > 140 * 140) continue;
          if (Math.random() < (rp.retired ? 0.35 : 0.16)) {
            const rfx = Math.sin(rp.heading);
            const rfz = Math.cos(rp.heading);
            this.particles.emitDust(
              rp.x - rfx * 1.35,
              rp.y + rp.groundClearance + 0.5,
              rp.z - rfz * 1.35,
              rp.vx * 0.18 + (Math.random() - 0.5) * 1.2,
              1.6 + Math.random() * 1.2,
              rp.vz * 0.18 + (Math.random() - 0.5) * 1.2,
              0x1e242c,
              1.45
            );
          }
        }

        // Persistent 3D rubber tire skid marks per locking/spinning wheel on asphalt
        if (gfxCfg.skidMarks && onGround && p.surface === 'asphalt' && absSpd > 9) {
          const lockingFront = p.brakeLockup > 0.22;
          const slidingRear = p.slipRatio > 0.24 || p.powerOversteer > 0.22;
          if (lockingFront || slidingRear) {
            this.skidMarkAccum += absSpd * dt;
            if (this.skidMarkAccum >= 1.15) {
              const segLen = Math.min(2.8, this.skidMarkAccum + 0.28);
              this.skidMarkAccum = 0;
              const velYaw = Math.hypot(p.vx, p.vz) > 1 ? Math.atan2(p.vx, p.vz) : p.heading;
              const halfTrack = 0.8;
              if (lockingFront) {
                const intensity = Math.min(1, p.brakeLockup * 1.25);
                if (p.wheels[0].locked || !p.wheels[1].locked) {
                  this.particles.emitSkidMark(
                    p.x + fx * 1.58 - rx * halfTrack,
                    p.y,
                    p.z + fz * 1.58 - rz * halfTrack,
                    velYaw,
                    segLen,
                    0.31,
                    intensity
                  );
                }
                if (p.wheels[1].locked || !p.wheels[0].locked) {
                  this.particles.emitSkidMark(
                    p.x + fx * 1.58 + rx * halfTrack,
                    p.y,
                    p.z + fz * 1.58 + rz * halfTrack,
                    velYaw,
                    segLen,
                    0.31,
                    intensity
                  );
                }
              }
              if (slidingRear) {
                const intensity = Math.min(1, Math.max(p.slipRatio, p.powerOversteer) * 1.15);
                this.particles.emitSkidMark(
                  p.x - fx * 1.58 - rx * halfTrack,
                  p.y,
                  p.z - fz * 1.58 - rz * halfTrack,
                  velYaw,
                  segLen,
                  0.34,
                  intensity
                );
                this.particles.emitSkidMark(
                  p.x - fx * 1.58 + rx * halfTrack,
                  p.y,
                  p.z - fz * 1.58 + rz * halfTrack,
                  velYaw,
                  segLen,
                  0.34,
                  intensity
                );
              }
            }
          } else {
            this.skidMarkAccum = 0;
          }
        }

        // Dynamic car action PointLight illuminating asphalt during sparks, overrun exhaust flames & ERS
        if (gfxCfg.carActionLight) {
          const exhaustFlame =
            (inputs.brake > 0.15 && absSpd > 34) || (p.ersActive && absSpd > 22) ? 0.55 : 0;
          const glowPower = Math.max(this.carLightFlash, exhaustFlame, this.cameraTrauma * 0.8);
          if (glowPower > 0.04) {
            this.carActionLight.position.set(p.x - fx * 2.1, p.y + 0.55, p.z - fz * 2.1);
            this.carActionLight.color.setHex(
              p.ersActive && this.carLightFlash < 0.2 ? 0x38bdf8 : 0xffaa38
            );
            this.carActionLight.intensity = glowPower * (this.lighting === 'night' ? 18 : 9);
          } else {
            this.carActionLight.intensity = 0;
          }
        } else {
          this.carActionLight.intensity = 0;
        }
      } else {
        this.carActionLight.intensity = 0;
      }

      this.updateSunForPlayer();
      this.updateCamera(dt);
      const rainIntensity =
        this.weather === 'rain'
          ? 0.96
          : this.weather === 'damp'
          ? 0.36
          : effectiveWetness > 0.25
          ? Math.min(1, (effectiveWetness - 0.2) * 1.1)
          : 0;
      this.particles.setRainIntensity(
        rainIntensity,
        this.camera.position,
        this.playerPhysics.vx,
        this.playerPhysics.vz
      );
      this.particles.update(dt, this.camera.position);

      // Update live 512x256 PCU-8D steering wheel OLED, FIA side LEDs & magnetic shift paddles at ~30Hz (Zero-GC)
      if (
        this.session.phase === 'countdown' ||
        this.session.phase === 'racing' ||
        this.session.phase === 'title'
      ) {
        const oledInterval = this.session.phase === 'title' ? 0.25 : 0.033;
        this.oledUpdateAccum += dt;
        if (this.oledUpdateAccum >= oledInterval) {
          const stepDt = this.oledUpdateAccum;
          this.oledUpdateAccum = 0;
          const p = this.playerPhysics;
          const t = this.scratchOledTelemetry;
          t.speedKmh = Math.abs(p.speedMs) * 3.6;
          t.gear = p.gear;
          t.rpmNorm = p.rpmNorm;
          t.ersBattery = p.ersBattery / 100;
          t.ersActive = p.ersActive;
          t.drsActive = p.drsActive;
          t.inDrsZone = p.inDrsZone;
          t.drsDetectionArmed = this.session.drsDetectionArmed;
          t.tireCompound = p.tireCompound;
          t.tireHealth = p.tireHealth / 100;
          t.tireTempC = Math.round(65 + p.tireTemp * 55);
          t.lapTimeSec = this.session.currentLapTimeSec;
          t.bestLapSec = this.session.bestLapTimeSec;
          t.currentLap = this.session.currentLap;
          t.totalLaps = this.session.totalLaps;
          t.brakeGlow = p.brakeGlow;
          t.surface = p.surface;
          t.damage = p.damage;
          t.brakeBias = this.brakeBias;
          t.inPitLane = p.inPitLane;
          t.pitLimiterActive = p.pitLimiterActive;
          t.pitStopTimer = p.pitStopTimer;
          t.flagStatus = this.session.flagStatus;
          this.playerRig.updateSteeringWheelOled(t, stepDt, this.elapsed);
        }
      }

      const speedNorm =
        this.session.phase === 'racing'
          ? Math.min(1, Math.max(0, (Math.abs(this.playerPhysics.speedMs) - 38) / 56))
          : 0;
      const boostActive = this.playerPhysics.drsActive || this.playerPhysics.ersActive;
      const sunDir = this.skyDome.getSunDir();

      // Project distant sun position into normalized 2D screen space for FH5 lens glare & anamorphic streak (zero-GC)
      this.camera.getWorldDirection(this.scratchCamFwd);
      const sunFacing = Math.max(0, this.scratchCamFwd.dot(sunDir));
      let sunScreenX = 0.5;
      let sunScreenY = 0.85;
      let sunGlareStrength = 0;
      if (sunFacing > 0.28 && this.lighting !== 'night') {
        this.scratchSunWorld
          .copy(this.camera.position)
          .addScaledVector(sunDir, 2200)
          .project(this.camera);
        sunScreenX = this.scratchSunWorld.x * 0.5 + 0.5;
        sunScreenY = this.scratchSunWorld.y * 0.5 + 0.5;
        const onScreenFade =
          Math.max(0, 1 - Math.max(0, Math.abs(sunScreenX - 0.5) - 0.42) * 3.0) *
          Math.max(0, 1 - Math.max(0, Math.abs(sunScreenY - 0.5) - 0.42) * 3.0);
        sunGlareStrength = Math.pow((sunFacing - 0.28) / 0.72, 1.8) * onScreenFade;
      }

      this.speedOverlay.update(this.elapsed, speedNorm, boostActive);
      this.skyDome.update(this.elapsed, this.camera.position);
      this.scenery.update(
        this.elapsed,
        sunDir,
        this.scene.background as THREE.Color
      );
      this.updateRearViewMirror();

      // Cars are stationary on the grid in Showroom ('title'), so throttle 4K shadow map rebuilds to every 6th frame
      if (this.renderer.shadowMap.enabled) {
        if (this.session.phase === 'title') {
          this.renderer.shadowMap.autoUpdate = false;
          this.showroomShadowFrame++;
          if (this.showroomShadowFrame % 6 === 1) {
            this.renderer.shadowMap.needsUpdate = true;
          }
        } else {
          this.renderer.shadowMap.autoUpdate = true;
        }
      }

      this.postFx.update(
        speedNorm,
        boostActive,
        this.cameraTrauma,
        sunScreenX,
        sunScreenY,
        sunGlareStrength,
        this.elapsed
      );
      this.postFx.render();

      // Adaptive Dynamic Resolution Scaling (DRS): full 0.76..1.0x range keeps both desktop & mobile locked at 50-60 FPS
      if (!this.isSoftwareGl && this.session.phase === 'racing') {
        const frameMs = dt * 1000;
        if (frameMs > 4 && frameMs < 100) {
          this.frameTimeEmaMs += (frameMs - this.frameTimeEmaMs) * 0.08;
        }
        if (this.elapsed - this.lastAdaptiveCheck >= 1.2) {
          this.lastAdaptiveCheck = this.elapsed;
          const avgFps = 1000 / Math.max(8, this.frameTimeEmaMs);
          const nextScale = computeAdaptiveDprScale(this.dynamicResScale, avgFps, 56);
          if (Math.abs(nextScale - this.dynamicResScale) >= 0.04) {
            this.dynamicResScale = nextScale;
            const targetDpr = this.computeTargetDpr();
            const w = this.container.clientWidth || window.innerWidth;
            const h = Math.max(1, this.container.clientHeight || window.innerHeight);
            this.renderer.setPixelRatio(targetDpr);
            this.renderer.setSize(w, h);
            this.postFx.resize(w, h, targetDpr);
          }
        }
      }

      if (this.session.phase === 'countdown' || this.session.phase === 'racing') {
        this.emitSnapshot(false);
      }

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.afterDraw(tick);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.timerId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    document.removeEventListener('visibilitychange', this.handleVisibility);

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.handlePointerDown);
    canvas.removeEventListener('wheel', this.handleWheel);
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.rearMirrorTarget?.dispose();
    this.rearMirrorTarget = null;
    this.audio.dispose();
    this.postFx.dispose();
    this.envMapCache.forEach((tex) => tex.dispose());
    this.envMapCache.clear();
    this.particles.dispose();
    this.skyDome.dispose();
    this.speedOverlay.dispose();
    this.playerRig.dispose();
    this.rivalRigs.forEach((r) => r.dispose());
    for (const remote of this.remoteHumans.values()) {
      this.disposeRemoteEntity(remote);
    }
    this.remoteHumans.clear();
    disposeSharedCarResources();
    this.scenery.dispose();
    this.textures.dispose();
    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}

export { SERIES_PHYSICS, CAR_SERIES_SPECS };
