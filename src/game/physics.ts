import type { CarSeries } from './carFactory';
import {
  elevationAtU,
  elevationSlopeAt,
  getSurfaceAtInto,
  nearestSampleIndex,
  wrapU,
  type SurfaceLookupResult,
  type SurfaceType,
  type TrackData,
} from './track';

export type TireCompound = 'soft' | 'medium' | 'hard' | 'inter' | 'wet';
export type TireHealthStatus = 'OPTIMAL' | 'GOOD' | 'WORN' | 'CRITICAL';
export type WeatherCondition = 'dry' | 'damp' | 'rain';
export type AssistPresetId = 'off' | 'sport' | 'full';

export interface WeatherSpec {
  id: WeatherCondition;
  label: string;
  shortLabel: string;
  wetness: number;
  ambientTempC: number;
  drsAllowed: boolean;
}

export const WEATHER_SPECS: Record<WeatherCondition, WeatherSpec> = {
  dry: {
    id: 'dry',
    label: 'Dry',
    shortLabel: 'DRY',
    wetness: 0.0,
    ambientTempC: 26,
    drsAllowed: true,
  },
  damp: {
    id: 'damp',
    label: 'Damp',
    shortLabel: 'DAMP',
    wetness: 0.48,
    ambientTempC: 17,
    drsAllowed: false,
  },
  rain: {
    id: 'rain',
    label: 'Heavy Rain',
    shortLabel: 'WET',
    wetness: 0.92,
    ambientTempC: 13,
    drsAllowed: false,
  },
};

export const WEATHER_LIST: WeatherSpec[] = [
  WEATHER_SPECS.dry,
  WEATHER_SPECS.damp,
  WEATHER_SPECS.rain,
];

export function getWeatherWetness(weather: WeatherCondition): number {
  return WEATHER_SPECS[weather]?.wetness ?? 0;
}

export interface TireCompoundSpec {
  id: TireCompound;
  label: string;
  shortCode: 'S' | 'M' | 'H' | 'I' | 'W';
  badge: 'S' | 'M' | 'H' | 'I' | 'W';
  colorHex: string;
  gripMult: number;
  wearMult: number;
  isWetTire: boolean;
}

export const TIRE_COMPOUNDS: Record<TireCompound, TireCompoundSpec> = {
  soft: {
    id: 'soft',
    label: 'Soft',
    shortCode: 'S',
    badge: 'S',
    colorHex: '#ef4444',
    gripMult: 1.06,
    wearMult: 1.28,
    isWetTire: false,
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    shortCode: 'M',
    badge: 'M',
    colorHex: '#facc15',
    gripMult: 1.01,
    wearMult: 1.0,
    isWetTire: false,
  },
  hard: {
    id: 'hard',
    label: 'Hard',
    shortCode: 'H',
    badge: 'H',
    colorHex: '#f8fafc',
    gripMult: 0.97,
    wearMult: 0.74,
    isWetTire: false,
  },
  inter: {
    id: 'inter',
    label: 'Inter',
    shortCode: 'I',
    badge: 'I',
    colorHex: '#22c55e',
    gripMult: 0.91,
    wearMult: 1.12,
    isWetTire: true,
  },
  wet: {
    id: 'wet',
    label: 'Wet',
    shortCode: 'W',
    badge: 'W',
    colorHex: '#0ea5e9',
    gripMult: 0.85,
    wearMult: 1.04,
    isWetTire: true,
  },
};

export const TIRE_COMPOUND_LIST: TireCompoundSpec[] = [
  TIRE_COMPOUNDS.soft,
  TIRE_COMPOUNDS.medium,
  TIRE_COMPOUNDS.hard,
  TIRE_COMPOUNDS.inter,
  TIRE_COMPOUNDS.wet,
];

export function nextTireCompound(current: TireCompound): TireCompound {
  const idx = TIRE_COMPOUND_LIST.findIndex((c) => c.id === current);
  return TIRE_COMPOUND_LIST[(idx + 1) % TIRE_COMPOUND_LIST.length].id;
}

export const SURFACE_WEAR_MULTIPLIER: Record<SurfaceType, number> = {
  asphalt: 1.0,
  kerb: 2.25,
  grass: 3.15,
  gravel: 4.85,
};

export function getTireHealthStatus(tireHealth: number): TireHealthStatus {
  if (tireHealth >= 70) return 'OPTIMAL';
  if (tireHealth >= 45) return 'GOOD';
  if (tireHealth >= 22) return 'WORN';
  return 'CRITICAL';
}

/**
 * Authentic Pirelli dry/damp/wet crossover multiplier:
 * - Dry (w=0): Slicks (S/M/H) = 1.0; Inter = 0.90; Full Wet = 0.82 (tread block squirm)
 * - Damp (w~0.48): Slicks hydroplane (~0.70); Inter hits peak crossover (~1.04); Full Wet (~0.97)
 * - Heavy Rain (w~0.92): Slicks skate on standing water (~0.46); Inter saturates (~0.84); Full Wet evacuates water (~1.06)
 * - Painted kerbs become treacherous in the wet, while off-line asphalt ("wet line") retains slightly higher grip than polished rubber apexes.
 */
export function computeWetTireGripMultiplier(
  compound: TireCompound,
  trackWetness: number,
  surface: SurfaceType = 'asphalt',
  absLateralRatio = 0
): number {
  const w = Math.max(0, Math.min(1, trackWetness));
  let mult = 1.0;
  if (compound === 'inter') {
    // Bell-shaped peak around w = 0.48 (changeable / damp crossover)
    const dampBell = Math.exp(-Math.pow((w - 0.48) / 0.34, 2));
    mult = 0.86 + 0.19 * dampBell - Math.max(0, w - 0.68) * 0.32;
  } else if (compound === 'wet') {
    // Ramps monotonically with standing water depth; squirms on bone-dry asphalt
    mult = 0.82 + 0.26 * Math.pow(w, 0.85);
  } else {
    // Dry slicks (S/M/H): catastrophic aquaplaning once standing water builds
    if (w > 0.02) {
      mult = Math.max(0.44, 1.0 - 0.56 * Math.pow(w, 1.08));
    }
  }

  // Painted FIA kerbs become ice-slick when wet
  if (surface === 'kerb' && w > 0.12) {
    mult *= 1.0 - 0.32 * w;
  } else if (surface === 'asphalt' && w > 0.35 && absLateralRatio > 0.42) {
    // Real F1 "Wet Line" effect: un-rubbered outer asphalt has more macro-texture grip than polished dry apexes
    mult += Math.min(0.04, (absLateralRatio - 0.42) * 0.08 * w);
  }

  return Math.max(0.35, Math.min(1.12, mult));
}

/**
 * Pure tire wear calculation driven by lap count, surface type, speed, slip scrub, tire compound, and track wetness.
 * Grooved Inter/Wet compounds overheat and shred rapidly if run on a dry circuit!
 * Returns updated tireHealth clamped in [0, 100].
 */
export function computeTireWearStep(
  currentHealth: number,
  surface: SurfaceType,
  currentLap: number,
  speedMs: number,
  slipRatio: number,
  compound: TireCompound,
  dt: number,
  trackWetness = 0
): number {
  const absSpeed = Math.abs(speedMs);
  if (absSpeed < 1.0 || dt <= 0) {
    return Math.max(0, Math.min(100, currentHealth));
  }
  const surfMult = SURFACE_WEAR_MULTIPLIER[surface] ?? 1.0;
  const lapMult = 1 + Math.max(0, currentLap - 1) * 0.26;
  const compMult = TIRE_COMPOUNDS[compound]?.wearMult ?? 1.0;
  const speedFactor = Math.min(1.45, absSpeed / 58);
  const slipFactor = 1 + Math.min(1, Math.max(0, slipRatio)) * 2.2;

  const w = Math.max(0, Math.min(1, trackWetness));
  let wetWearMult = 1.0;
  if (compound === 'inter') {
    wetWearMult = w < 0.22 ? 2.35 - w * 4.5 : 0.88;
  } else if (compound === 'wet') {
    wetWearMult = w < 0.45 ? 3.15 - w * 4.2 : 0.84;
  } else if (w > 0.25) {
    // Cooler wet asphalt reduces thermal abrasion on slicks slightly (offset by higher slipRatio when sliding)
    wetWearMult = 1.0 - 0.22 * w;
  }

  // Base wear rate (~0.24% per second at racing speed on asphalt in Lap 1; much higher on gravel/kerbs & later laps)
  const wearDelta =
    0.24 * speedFactor * slipFactor * surfMult * lapMult * compMult * wetWearMult * dt;
  return Math.max(0, Math.min(100, currentHealth - wearDelta));
}

/**
 * Applies cumulative thermal-cycle tire wear when a lap is completed, scaled by lap count and compound.
 */
export function applyLapTireWear(
  currentHealth: number,
  completedLapCount: number,
  compound: TireCompound
): number {
  const compMult = TIRE_COMPOUNDS[compound]?.wearMult ?? 1.0;
  const lapStepWear = (1.6 + Math.max(1, completedLapCount) * 0.65) * compMult;
  return Math.max(0, Math.min(100, currentHealth - lapStepWear));
}

/**
 * Computes mechanical grip multiplier from current tire health (0..100) and compound.
 */
export function computeTireWearGripMultiplier(
  tireHealth: number,
  compound: TireCompound
): number {
  const baseCompoundGrip = TIRE_COMPOUNDS[compound]?.gripMult ?? 1.0;
  const h = Math.max(0, Math.min(100, tireHealth));
  let healthFactor = 1.0;
  if (h >= 70) {
    healthFactor = 1.0;
  } else if (h >= 40) {
    // Gradual drop from 1.0 -> 0.92
    healthFactor = 0.92 + ((h - 40) / 30) * 0.08;
  } else if (h >= 20) {
    // Noticeable wear 0.92 -> 0.83
    healthFactor = 0.83 + ((h - 20) / 20) * 0.09;
  } else {
    // "The Cliff" below 20% health: 0.83 -> 0.62
    healthFactor = 0.62 + (h / 20) * 0.21;
  }
  return baseCompoundGrip * healthFactor;
}

export interface SeriesPhysicsSpec {
  id: CarSeries;
  massKg: number; // Real FIA minimum weight incl. driver (kg)
  gearCount: 6 | 8; // 6-speed sequential (F4/F3/F2) vs 8-speed seamless (F1)
  maxSpeedMs: number; // Base top speed without DRS/ERS
  drsBonusMs: number;
  ersBonusMs: number;
  ersBoostMult: number; // Longitudinal acceleration multiplier under ERS / push-to-pass
  ersRegenMult: number; // Regenerative braking battery recovery factor
  accelForce: number; // Base longitudinal accel at mid-speed (m/s^2)
  turboTorqueSurge: number; // Extra low/mid-speed torque punch (strong on F2 turbo V6)
  engineBraking: number; // Throttle-off deceleration + MGU-K harvest drag (m/s^2)
  brakeDecel: number; // Peak mechanical braking decel (m/s^2)
  aeroBrakeCoeff: number; // Speed-squared aero braking assist scaling
  brakeGlowRate: number; // Steel discs (F4) glow lightly vs carbon-carbon rotors (F1/F2)
  downforceGrip: number; // Aero grip scaling with v^2
  baseLateralGrip: number; // Mechanical tire grip (m/s^2)
  wheelbase: number;
  dragCoeff: number;
  yawStiffness: number; // Turn-in responsiveness (higher on nimble F4 & razor-sharp F1, heavier on F2)
  powerOversteerGain: number; // Rear traction sensitivity on heavy exit throttle
  dirtyAirLoss: number; // High-speed downforce loss when following closely in turbulent wake
  slipPeakRad: number; // Pacejka optimal slip angle (wider/forgiving on F4, sharper on F1)
  bottomingSpeedMs: number; // Speed where ground-effect floor begins sparking on straights
  hasDrs: boolean;
}

export const SERIES_PHYSICS: Record<CarSeries, SeriesPhysicsSpec> = {
  f4: {
    id: 'f4',
    massKg: 570,
    gearCount: 6,
    maxSpeedMs: 61.5, // ~221 km/h (Tatuus F4-T421)
    drsBonusMs: 0,
    ersBonusMs: 2.2, // Minimal slipstream/overtake push (no hybrid MGU-K)
    ersBoostMult: 1.07,
    ersRegenMult: 0.45,
    accelForce: 11.4,
    turboTorqueSurge: 0.02,
    engineBraking: 1.8,
    brakeDecel: 24.5, // Steel brake discs (~2.5G)
    aeroBrakeCoeff: 0.000018,
    brakeGlowRate: 0.35, // Steel discs glow subtly
    downforceGrip: 0.0018, // Low aero, pure mechanical momentum racing
    baseLateralGrip: 14.8,
    wheelbase: 2.75,
    dragCoeff: 0.00054,
    yawStiffness: 30.5, // Light & agile
    powerOversteerGain: 0.55, // Very planted, forgiving 180 hp
    dirtyAirLoss: 0.02, // Minimal aero wake penalty -> close pack racing
    slipPeakRad: 0.185, // Forgiving wide slip angle window
    bottomingSpeedMs: 95, // Higher ride height -> rarely bottoms on straights
    hasDrs: false,
  },
  f3: {
    id: 'f3',
    massKg: 673,
    gearCount: 6,
    maxSpeedMs: 75.0, // ~270 km/h (Dallara F3 2025, 380 hp NA V6)
    drsBonusMs: 4.2,
    ersBonusMs: 3.6,
    ersBoostMult: 1.12,
    ersRegenMult: 0.65,
    accelForce: 15.0,
    turboTorqueSurge: 0.06,
    engineBraking: 2.5,
    brakeDecel: 32.0, // ~3.3G braking
    aeroBrakeCoeff: 0.000032,
    brakeGlowRate: 0.68,
    downforceGrip: 0.0031,
    baseLateralGrip: 17.0,
    wheelbase: 2.95,
    dragCoeff: 0.00050,
    yawStiffness: 29.0,
    powerOversteerGain: 0.82,
    dirtyAirLoss: 0.05,
    slipPeakRad: 0.168,
    bottomingSpeedMs: 78,
    hasDrs: true,
  },
  f2: {
    id: 'f2',
    massKg: 795,
    gearCount: 6,
    maxSpeedMs: 86.5, // ~311 km/h (Dallara F2 2024, 620 hp 3.4L V6 Turbo)
    drsBonusMs: 5.2,
    ersBonusMs: 5.0,
    ersBoostMult: 1.17,
    ersRegenMult: 0.75,
    accelForce: 18.8,
    turboTorqueSurge: 0.24, // Punchy low-mid Mecachrome turbo kick
    engineBraking: 3.3,
    brakeDecel: 39.5, // Carbon brakes (~4.2G)
    aeroBrakeCoeff: 0.000044,
    brakeGlowRate: 0.92,
    downforceGrip: 0.0042,
    baseLateralGrip: 18.8,
    wheelbase: 3.15,
    dragCoeff: 0.00049,
    yawStiffness: 25.0, // Heaviest chassis (795 kg) -> deliberate weight transfer
    powerOversteerGain: 1.28, // Notorious F2 rear traction challenge out of slow hairpins
    dirtyAirLoss: 0.08,
    slipPeakRad: 0.155,
    bottomingSpeedMs: 72,
    hasDrs: true,
  },
  f1: {
    id: 'f1',
    massKg: 768,
    gearCount: 8,
    maxSpeedMs: 96.5, // ~347 km/h base, ~375+ km/h with DRS + 2026 MGU-K Override + tow
    drsBonusMs: 6.2,
    ersBonusMs: 8.0, // 2026 350kW MGU-K Manual Override Mode
    ersBoostMult: 1.28,
    ersRegenMult: 1.15,
    accelForce: 24.2,
    turboTorqueSurge: 0.16,
    engineBraking: 4.4, // Heavy MGU-K energy harvesting under deceleration
    brakeDecel: 50.5, // Ferocious 5.5G carbon-carbon stopping power
    aeroBrakeCoeff: 0.000058,
    brakeGlowRate: 1.15,
    downforceGrip: 0.0058, // Massive ground-effect downforce (~5.2G in fast sweeps)
    baseLateralGrip: 22.2,
    wheelbase: 3.4,
    dragCoeff: 0.00054,
    yawStiffness: 29.5, // Razor-sharp front end & instant aero bite
    powerOversteerGain: 1.12,
    dirtyAirLoss: 0.11, // Noticeable high-speed turbulent wake penalty
    slipPeakRad: 0.142, // Sharp knife-edge F1 tire peak
    bottomingSpeedMs: 64, // Ground-effect titanium plank sparks at 230+ km/h
    hasDrs: true,
  },
};

export type WheelIndex = 0 | 1 | 2 | 3; // 0: FL, 1: FR, 2: RL, 3: RR

export interface WheelTelemetry {
  slipRatio: number; // 0..1 longitudinal/combined slip intensity (wheelspin / lockup)
  slipAngle: number; // signed wheel slip angle (rad)
  loadN: number; // instantaneous vertical normal load on tire contact patch (N)
  surface: SurfaceType; // track surface directly beneath this wheel contact patch
  temp: number; // 0..1 individual tire temperature
  brakeTemp: number; // 0..1 individual brake rotor temperature
  compression: number; // 0..1 suspension travel compression (0 = airborne/unloaded, 1 = bump stop)
  locked: boolean; // true when this wheel is actively locking under braking
}

export interface DrivingAssists {
  tractionControl: number; // 0 (off) .. 1 (full TC)
  abs: number; // 0 (off) .. 1 (full ABS)
  steeringAssist: number; // 0 (off) .. 1 (counter-steer & stability help)
}

export const ASSIST_PRESETS: Record<'off' | 'sport' | 'full', DrivingAssists> = {
  off: { tractionControl: 0, abs: 0, steeringAssist: 0 },
  sport: { tractionControl: 0.45, abs: 0.45, steeringAssist: 0.35 },
  full: { tractionControl: 0.85, abs: 0.85, steeringAssist: 0.7 },
};

export interface ControlInputs {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. +1 (right)
  ers: boolean; // ERS overtake boost button
  drsRequested?: boolean;
  slipstreamFactor?: number; // 0..1 aerodynamic tow behind an ahead rival
  currentLap?: number; // 1-based lap count for tire wear scaling
  assists?: Partial<DrivingAssists>;
  brakeBias?: number; // 0.50..0.64 front brake bias override (default 0.56)
  trackWetness?: number; // 0 (bone dry) .. 1 (heavy standing water)
  pitRequested?: boolean; // True when driver arms "BOX THIS LAP"
  nextPitCompound?: TireCompound; // Tire compound to fit at the next pit stop
}

export interface CarPhysicsState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number; // Vertical airborne velocity (m/s) from kerb launches & heavy crash hops
  vz: number;
  groundClearance: number; // Height above track surface (m); > 0 when airborne
  heading: number;
  yawRate: number; // Chassis angular velocity (rad/s) with rotational inertia & crash spin impulse
  pitchAngle: number; // Dynamic spring-damper chassis pitch (rad)
  pitchVel: number;
  rollAngle: number; // Dynamic spring-damper chassis roll (rad)
  rollVel: number;
  steerFiltered: number; // Speed-sensitive progressive filtered steering (-1..1)
  speedMs: number; // Signed forward speed (m/s)
  totalSpeedMs: number;
  steerAngle: number; // Visual front wheel angle (rad)
  aLong: number;
  aLat: number;
  frontLoadRatio: number; // Dynamic longitudinal weight transfer (0.32..0.68, 0.50 neutral)
  slipRatio: number; // 0..1 lateral + longitudinal tire slip scrub intensity
  slipAngleRad: number; // Instantaneous chassis slip angle (rad)
  brakeLockup: number; // 0..1 front wheel lockup intensity under heavy braking + turn-in
  powerOversteer: number; // 0..1 rear axle traction break under heavy throttle on corner exit
  tireTemp: number; // 0..1 normalized tire temperature (0.65..0.88 optimal peak)
  tireCompound: TireCompound;
  tireHealth: number; // 0..100 percentage remaining
  tireStatus: TireHealthStatus;
  flatSpot: number; // 0..1 front-tire flat-spot vibration severity from heavy lockups (cleared on pit stop)
  brakeGlow: number; // 0..1 carbon brake rotor thermal glow
  bottoming: number; // 0..1 floor plank bottoming intensity for titanium sparks
  slipstreamActive: boolean;
  gear: number; // 0 = neutral, 1..8 = forward gears, -1 = reverse
  shiftCutTimer: number; // Brief sequential gearbox upshift torque cut (sec)
  downshiftBlipTimer: number; // Brief sequential downshift auto-blip pulse (sec)
  revLimiterActive: boolean; // True when bouncing off the rev limiter near redline
  engineLoad: number; // 0..1 combustion torque load (for on-load vs off-load audio mix)
  downforceN: number; // Instantaneous total aerodynamic downforce (N)
  rideHeightMm: number; // Ground-effect plank ride height (mm)
  bankAngleRad: number; // Track lateral banking angle under chassis (rad; >0 right side higher)
  brakeBias: number; // Front brake balance fraction (0.50..0.64)
  fuelKg: number; // Remaining race fuel load (kg) affecting mass & braking
  rpmNorm: number; // 0..1 engine RPM bar
  ersBattery: number; // 0..100
  ersActive: boolean;
  ersHarvesting: boolean; // True when MGU-K is actively regenerating energy under braking/lift-off
  inDrsZone: boolean;
  drsActive: boolean;
  inPitLane: boolean; // True when driving inside the paved pit-lane corridor
  pitLimiterActive: boolean; // True when FIA 80 km/h pit speed limiter is active
  pitStopTimer: number; // Remaining stationary service duration in pit box (sec)
  pitBoxServicedThisPass: boolean;
  pitStopsCompleted: number;
  pitStopJustStarted: boolean;
  pitStopJustCompleted: boolean;
  surface: SurfaceType;
  wheels: [WheelTelemetry, WheelTelemetry, WheelTelemetry, WheelTelemetry]; // [FL, FR, RL, RR]
  substepAccum: number; // Fixed-timestep 240Hz physics accumulator (sec)
  limiterPhase: number; // Internal phase for rhythmic rev-limiter cut
  wallImpact: number; // 0..1 impulse strength this step
  wallScrape: number; // 0..1 tangential barrier grinding intensity for continuous wall-scrape sparks
  wallContactX: number;
  wallContactY: number;
  wallContactZ: number;
  wallNormalX: number;
  wallNormalZ: number;
  lastImpactSpeedKmh: number; // Relative impact speed of most recent crash (km/h)
  lastImpactG: number; // FIA crash accelerometer reading (G) for most recent crash
  peakImpactG: number; // Highest G-force crash experienced during the race
  damage: number; // 0..100 cumulative chassis/aero damage percentage
  frontWingDamage: number; // 0..1 front wing structural/aero damage
  frontWingDetached: boolean; // True once front wing snaps completely off in heavy nose/wall hit
  frontWingJustDetached: boolean; // One-frame flag for spawning 3D shattered front wing debris
  floorDamage: number; // 0..1 ground-effect underfloor diffuser damage
  suspensionBias: number; // -1..+1 bent track-rod steering pull from hard single-side impacts
  impactJolt: number; // 0..1 transient chassis pitch/roll shock from collision
  retired: boolean; // True when a 200+ km/h crash detaches a wheel and retires the car
  retiredTimer: number; // Seconds elapsed since terminal crash (skids to stop before showing DNF screen)
  detachedWheels: [boolean, boolean, boolean, boolean]; // [FL, FR, RL, RR] detached state
  wheelJustDetached: number; // Bitmask (bits 0..3) of wheels that detached on this step
  recentPeakSpeedKmh: number; // Short rolling speed memory so a 200+ km/h slide across gravel into a barrier still registers as 200+ km/h
  trackIdx: number;
  u: number;
  lateralOffset: number;
}

function createInitialWheelTelemetry(staticLoadN: number): WheelTelemetry {
  return {
    slipRatio: 0,
    slipAngle: 0,
    loadN: staticLoadN,
    surface: 'asphalt',
    temp: 0.68,
    brakeTemp: 0,
    compression: 0.35,
    locked: false,
  };
}

export function createInitialCarState(
  x: number,
  y: number,
  z: number,
  heading: number,
  trackIdx: number,
  u: number,
  lateralOffset: number,
  tireCompound: TireCompound = 'soft'
): CarPhysicsState {
  const staticFrontN = 792 * 9.81 * 0.24;
  const staticRearN = 792 * 9.81 * 0.26;
  return {
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    groundClearance: 0,
    heading,
    yawRate: 0,
    pitchAngle: 0,
    pitchVel: 0,
    rollAngle: 0,
    rollVel: 0,
    steerFiltered: 0,
    speedMs: 0,
    totalSpeedMs: 0,
    steerAngle: 0,
    aLong: 0,
    aLat: 0,
    frontLoadRatio: 0.48,
    slipRatio: 0,
    slipAngleRad: 0,
    brakeLockup: 0,
    powerOversteer: 0,
    tireTemp: 0.68,
    tireCompound,
    tireHealth: 100,
    tireStatus: 'OPTIMAL',
    flatSpot: 0,
    brakeGlow: 0,
    bottoming: 0,
    slipstreamActive: false,
    gear: 1,
    shiftCutTimer: 0,
    downshiftBlipTimer: 0,
    revLimiterActive: false,
    engineLoad: 0,
    downforceN: 0,
    rideHeightMm: 34,
    bankAngleRad: 0,
    brakeBias: 0.56,
    fuelKg: 24,
    rpmNorm: 0.22,
    ersBattery: 100,
    ersActive: false,
    ersHarvesting: false,
    inDrsZone: false,
    drsActive: false,
    inPitLane: false,
    pitLimiterActive: false,
    pitStopTimer: 0,
    pitBoxServicedThisPass: false,
    pitStopsCompleted: 0,
    pitStopJustStarted: false,
    pitStopJustCompleted: false,
    surface: 'asphalt',
    wheels: [
      createInitialWheelTelemetry(staticFrontN),
      createInitialWheelTelemetry(staticFrontN),
      createInitialWheelTelemetry(staticRearN),
      createInitialWheelTelemetry(staticRearN),
    ],
    substepAccum: 0,
    limiterPhase: 0,
    wallImpact: 0,
    wallScrape: 0,
    wallContactX: x,
    wallContactY: y + 0.28,
    wallContactZ: z,
    wallNormalX: 0,
    wallNormalZ: 1,
    lastImpactSpeedKmh: 0,
    lastImpactG: 0,
    peakImpactG: 0,
    damage: 0,
    frontWingDamage: 0,
    frontWingDetached: false,
    frontWingJustDetached: false,
    floorDamage: 0,
    suspensionBias: 0,
    impactJolt: 0,
    retired: false,
    retiredTimer: 0,
    detachedWheels: [false, false, false, false],
    wheelJustDetached: 0,
    recentPeakSpeedKmh: 0,
    trackIdx,
    u,
    lateralOffset,
  };
}

export function isInsideDrsZone(u: number, track: TrackData): boolean {
  const zones = track.drsZones;
  if (!zones || zones.length === 0) return false;
  const uw = wrapU(u);
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    if (z.startU <= z.endU) {
      if (uw >= z.startU && uw <= z.endU) return true;
    } else {
      if (uw >= z.startU || uw <= z.endU) return true;
    }
  }
  return false;
}

const GEAR_THRESHOLDS_8 = [0, 0.14, 0.26, 0.39, 0.52, 0.65, 0.78, 0.90, 1.25];
const GEAR_THRESHOLDS_6 = [0, 0.19, 0.36, 0.53, 0.70, 0.87, 1.25];

function makeScratchSurf(): SurfaceLookupResult {
  return {
    idx: 0,
    sample: {
      u: 0,
      x: 0,
      y: 0,
      z: 0,
      tx: 0,
      tz: 1,
      rx: -1,
      rz: 0,
      curv: 0,
      racingOffset: 0,
    },
    lateral: 0,
    surface: 'asphalt',
    grip: 1.56,
  };
}

const scratchSurf: SurfaceLookupResult = makeScratchSurf();
const scratchWheelSurfs: [
  SurfaceLookupResult,
  SurfaceLookupResult,
  SurfaceLookupResult,
  SurfaceLookupResult
] = [makeScratchSurf(), makeScratchSurf(), makeScratchSurf(), makeScratchSurf()];
const scratchWheelLoads: [number, number, number, number] = [0, 0, 0, 0];
const scratchWheelSurfNames: [SurfaceType, SurfaceType, SurfaceType, SurfaceType] = [
  'asphalt',
  'asphalt',
  'asphalt',
  'asphalt',
];

const FIXED_PHYSICS_DT = 1 / 240;

function surfaceGripFactor(surface: SurfaceType): number {
  if (surface === 'asphalt') return 1.0;
  if (surface === 'kerb') return 0.92;
  if (surface === 'gravel') return 0.48;
  return 0.54;
}

function surfaceDragFactor(surface: SurfaceType): number {
  if (surface === 'asphalt') return 0;
  if (surface === 'kerb') return 0.45;
  if (surface === 'gravel') return 10.5;
  return 7.5;
}

function classifyLateralSurface(absLat: number, track: TrackData): SurfaceType {
  if (absLat <= track.halfWidth) return 'asphalt';
  if (absLat <= track.kerbOuter) return 'kerb';
  if (absLat <= track.kerbOuter + 3.8) return 'gravel';
  return 'grass';
}

function getSampleBankRad(track: TrackData, idx: number, frac: number): number {
  const samples = track.samples;
  const n = samples.length;
  const s0 = samples[idx] as { bank?: number };
  const b0 = s0.bank ?? 0;
  if (frac === 0) return b0;
  const nextIdx = frac >= 0 ? (idx + 1 < n ? idx + 1 : 0) : idx > 0 ? idx - 1 : n - 1;
  const s1 = samples[nextIdx] as { bank?: number };
  const b1 = s1.bank ?? 0;
  if (b0 === 0 && b1 === 0) return 0;
  const t = Math.min(1, Math.abs(frac));
  return b0 + (b1 - b0) * t;
}

export function computeGearAndRpm(
  speedMs: number,
  throttle: number,
  maxSpeedMs: number,
  gearCount: 6 | 8 = 8
): { gear: number; rpmNorm: number } {
  if (speedMs < -0.5) {
    return { gear: -1, rpmNorm: Math.min(0.85, 0.25 + Math.abs(speedMs) / 25) };
  }
  const absSpeed = Math.max(0, speedMs);
  const ratio = Math.min(1.16, absSpeed / Math.max(20, maxSpeedMs));
  const thresholds = gearCount === 6 ? GEAR_THRESHOLDS_6 : GEAR_THRESHOLDS_8;

  let gear = 1;
  for (let g = 1; g <= gearCount; g++) {
    if (ratio >= thresholds[g - 1]) {
      gear = g;
    }
  }

  const low = thresholds[gear - 1];
  const high = thresholds[gear];
  const inGear = Math.max(0, Math.min(1, (ratio - low) / Math.max(0.06, high - low)));
  const baseRpm = gear === 1 ? 0.28 + inGear * 0.70 : 0.62 + inGear * 0.36;
  const loadBoost = throttle * 0.055;
  return {
    gear,
    rpmNorm: Math.max(0.18, Math.min(1, baseRpm + loadBoost)),
  };
}

/**
 * Computes real-life F1 launch quality from countdown clutch RPM (0..1).
 * Optimal launch window is 0.65..0.91 RPM: delivers instant traction surge.
 */
export function computeLaunchFactor(launchRpmNorm: number): {
  speedMs: number;
  rating: 'OPTIMAL LAUNCH' | 'WHEELSPIN' | 'SOFT LAUNCH';
} {
  if (launchRpmNorm >= 0.65 && launchRpmNorm <= 0.91) {
    return { speedMs: 16.5, rating: 'OPTIMAL LAUNCH' };
  }
  if (launchRpmNorm > 0.91) {
    return { speedMs: 11.2, rating: 'WHEELSPIN' };
  }
  if (launchRpmNorm >= 0.35) {
    return { speedMs: 10.4, rating: 'SOFT LAUNCH' };
  }
  return { speedMs: 6.5, rating: 'SOFT LAUNCH' };
}

function pacejkaGripMultiplier(slipAngleAbs: number, peakAngle = 0.15): number {
  const norm = slipAngleAbs / peakAngle;
  const mu = Math.sin(1.42 * Math.atan(1.68 * norm));
  return Math.max(0.74, Math.min(1.07, 0.85 + 0.22 * mu));
}

export interface PhysicsStepOptions {
  maxSubsteps?: number;
  isAi?: boolean;
  assists?: Partial<DrivingAssists>;
}

export function stepCarPhysics(
  state: CarPhysicsState,
  inputs: ControlInputs,
  track: TrackData,
  series: CarSeries,
  dt: number,
  canMove: boolean,
  options?: PhysicsStepOptions
): void {
  const spec = SERIES_PHYSICS[series];
  const isAi = options?.isAi === true;
  const maxSubsteps = options?.maxSubsteps ?? 8;
  const rawThrottle = state.retired ? 0 : Math.max(0, Math.min(1, inputs.throttle));
  const rawBrake = state.retired ? 1 : Math.max(0, Math.min(1, inputs.brake));
  const rawSteerInput = state.retired ? 0 : Math.max(-1, Math.min(1, inputs.steer));
  const slipstream = state.retired ? 0 : Math.max(0, Math.min(1, inputs.slipstreamFactor ?? 0));
  const currentLap = Math.max(1, inputs.currentLap ?? 1);
  const trackWetness = Math.max(0, Math.min(1, inputs.trackWetness ?? 0));
  const pitRequested = inputs.pitRequested === true;
  const tcAssist = Math.max(
    0,
    Math.min(1, inputs.assists?.tractionControl ?? options?.assists?.tractionControl ?? 0)
  );
  const absAssist = Math.max(
    0,
    Math.min(1, inputs.assists?.abs ?? options?.assists?.abs ?? 0)
  );
  const steerAssist = Math.max(
    0,
    Math.min(1, inputs.assists?.steeringAssist ?? options?.assists?.steeringAssist ?? 0)
  );
  if (inputs.brakeBias !== undefined) {
    state.brakeBias = Math.max(0.5, Math.min(0.64, inputs.brakeBias));
  }

  state.wallImpact = 0;
  state.wallScrape = 0;
  state.pitStopJustStarted = false;
  state.pitStopJustCompleted = false;

  if (!canMove) {
    state.vx = 0;
    state.vz = 0;
    state.yawRate = 0;
    state.steerFiltered = rawSteerInput;
    state.speedMs = 0;
    state.totalSpeedMs = 0;
    state.aLong = 0;
    state.aLat = 0;
    state.frontLoadRatio = 0.48;
    state.slipRatio = 0;
    state.slipAngleRad = 0;
    state.brakeLockup = 0;
    state.powerOversteer = 0;
    state.brakeGlow = Math.max(0, state.brakeGlow - dt * 0.6);
    state.bottoming = 0;
    state.slipstreamActive = false;
    state.ersActive = false;
    state.ersHarvesting = false;
    state.drsActive = false;
    state.downforceN = 0;
    state.rideHeightMm = series === 'f1' ? 34 : series === 'f2' ? 38 : 44;
    state.bankAngleRad = 0;
    state.gear = 1;
    const targetRpm = 0.2 + rawThrottle * 0.78;
    state.rpmNorm += (targetRpm - state.rpmNorm) * Math.min(1, dt * 10);
    state.revLimiterActive = state.rpmNorm > 0.95 && rawThrottle > 0.85;
    state.engineLoad = rawThrottle;
    const targetVisSteer = -rawSteerInput * 0.34;
    state.steerAngle += (targetVisSteer - state.steerAngle) * Math.min(1, dt * 12);
    const totalWeightN = (spec.massKg + state.fuelKg) * 9.81;
    for (let w = 0; w < 4; w++) {
      const wt = state.wheels[w];
      wt.loadN = totalWeightN * (w < 2 ? 0.24 : 0.26);
      wt.slipRatio = 0;
      wt.slipAngle = 0;
      wt.surface = state.surface;
      wt.locked = false;
      wt.compression = 0.34;
      wt.brakeTemp = Math.max(0, wt.brakeTemp - dt * 0.4);
    }
    return;
  }

  // True 240Hz fixed-timestep accumulator for player car (frame-rate independent 60Hz/120Hz/144Hz);
  // AI cars run single-step at frame dt for zero-overhead 22-car 60fps simulation.
  let substeps = 1;
  let h = dt;
  if (!isAi && maxSubsteps > 1) {
    state.substepAccum = Math.min(0.05, state.substepAccum + Math.max(0, dt));
    substeps = Math.floor((state.substepAccum + 1e-7) / FIXED_PHYSICS_DT);
    if (substeps > maxSubsteps) {
      substeps = maxSubsteps;
      state.substepAccum = 0;
    } else {
      state.substepAccum = Math.max(0, state.substepAccum - substeps * FIXED_PHYSICS_DT);
    }
    if (substeps <= 0) {
      return;
    }
    h = FIXED_PHYSICS_DT;
  }

  let accumALong = 0;
  let accumALat = 0;
  let maxImpact = 0;
  let maxScrape = 0;

  const nSeg = track.samples.length;
  const segLen = Math.max(1, track.trackLength / nSeg);
  const invSegLen = 1 / segLen;
  const invNSeg = 1 / nSeg;
  const halfWheelbase = spec.wheelbase * 0.5;
  const halfTrackFront = series === 'f4' ? 0.78 : 0.92;
  const halfTrackRear = series === 'f4' ? 0.76 : 0.9;
  const baseRideHeightMm = series === 'f1' ? 34 : series === 'f2' ? 38 : series === 'f3' ? 42 : 48;
  const pitEntryU = track.pitEntryU ?? 0.945;
  const pitExitU = track.pitExitU ?? 0.055;
  const pitLaneLat = track.barrierOffset + 4.9;
  const PIT_LIMIT_SPEED_MS = 22.22; // FIA 80 km/h pit lane speed limit

  for (let step = 0; step < substeps; step++) {
    let throttle = rawThrottle;
    let brake = rawBrake;
    let steerInput = rawSteerInput;

    state.impactJolt = Math.max(0, state.impactJolt - h * 3.8);
    if (state.retired) {
      state.retiredTimer += h;
    }
    if (state.shiftCutTimer > 0) {
      state.shiftCutTimer = Math.max(0, state.shiftCutTimer - h);
    }
    if (state.downshiftBlipTimer > 0) {
      state.downshiftBlipTimer = Math.max(0, state.downshiftBlipTimer - h);
    }

    // Chassis center track lookup first so pit-lane corridor & wetness rules have exact (u, lateral)
    const surf = getSurfaceAtInto(state.x, state.z, state.trackIdx, track, scratchSurf);
    state.trackIdx = surf.idx;
    const sA = surf.sample;
    const dAlong = (state.x - sA.x) * sA.tx + (state.z - sA.z) * sA.tz;
    const segFrac = dAlong * invSegLen;
    state.u = wrapU((surf.idx + segFrac) * invNSeg);

    // ---- LIVE FIA PIT LANE ENTRY, 80 KM/H SPEED LIMITER & 2.4s PIT BOX STOP ----
    if (!state.inPitLane && !state.retired) {
      const inEntryGate = state.u >= pitEntryU - 0.006 && state.u <= 0.982;
      if (
        inEntryGate &&
        (surf.lateral > track.halfWidth + 0.75 || (pitRequested && surf.lateral > -2.6))
      ) {
        state.inPitLane = true;
        state.pitBoxServicedThisPass = false;
      }
    }

    if (state.inPitLane && !state.retired) {
      state.pitLimiterActive = true;
      // Exit merge back onto main straight past pitExitU
      if (state.u > pitExitU + 0.012 && state.u < 0.5) {
        state.inPitLane = false;
        state.pitLimiterActive = false;
      } else if (state.pitStopTimer > 0) {
        // Stationary 2.4-second F1 pit crew service in team pit box!
        state.pitStopTimer = Math.max(0, state.pitStopTimer - h);
        state.vx = 0;
        state.vz = 0;
        state.yawRate = 0;
        state.speedMs = 0;
        state.totalSpeedMs = 0;
        state.gear = 1;
        const idleRev = 0.28 + rawThrottle * 0.45;
        state.rpmNorm += (idleRev - state.rpmNorm) * Math.min(1, h * 12);
        state.revLimiterActive = false;
        state.drsActive = false;
        state.ersActive = false;
        state.ersHarvesting = false;
        state.surface = 'asphalt';
        state.lateralOffset = surf.lateral;
        if (state.pitStopTimer === 0) {
          if (inputs.nextPitCompound) {
            state.tireCompound = inputs.nextPitCompound;
          }
          state.tireHealth = 100;
          state.tireStatus = 'OPTIMAL';
          state.flatSpot = 0;
          state.tireTemp = 0.76; // Warm out of FIA tire blankets
          state.frontWingDamage = 0;
          state.frontWingDetached = false;
          state.floorDamage = Math.max(0, state.floorDamage - 0.5);
          state.damage = Math.max(0, state.damage - 45);
          state.suspensionBias *= 0.2;
          state.pitStopsCompleted += 1;
          state.pitStopJustCompleted = true;
        }
        continue;
      } else {
        // Guide smoothly along the paved 3D pit lane ribbon -> pit box (u ~ 0.012) -> pit exit merge
        const inExitMerge = state.u >= 0.032 && state.u <= pitExitU + 0.015;
        const targetPitLat = inExitMerge ? track.halfWidth * 0.55 : pitLaneLat;
        const lookPitIdx = (surf.idx + 3) % nSeg;
        const psLook = track.samples[lookPitIdx];
        const goalPitX = psLook.x + psLook.rx * targetPitLat;
        const goalPitZ = psLook.z + psLook.rz * targetPitLat;
        const desiredPitHeading = Math.atan2(goalPitX - state.x, goalPitZ - state.z);
        let hErr = desiredPitHeading - state.heading;
        while (hErr > Math.PI) hErr -= Math.PI * 2;
        while (hErr < -Math.PI) hErr += Math.PI * 2;
        steerInput = Math.max(-1, Math.min(1, -hErr * 3.4));

        // Decelerate smoothly into the team pit box around u = 0.012 if not yet serviced
        if (!state.pitBoxServicedThisPass) {
          const distToBoxU = state.u > 0.5 ? 1.0 - state.u + 0.012 : 0.012 - state.u;
          const distToBoxM = distToBoxU * track.trackLength;
          if (distToBoxM <= 2.4 && Math.abs(surf.lateral - pitLaneLat) < 3.6) {
            state.pitStopTimer = 2.4;
            state.pitBoxServicedThisPass = true;
            state.pitStopJustStarted = true;
            state.vx = 0;
            state.vz = 0;
            continue;
          } else if (distToBoxM > 0 && distToBoxM < 34) {
            const targetApproachSpd = Math.max(4.5, Math.sqrt(2 * 16.0 * Math.max(0, distToBoxM - 1.2)));
            const curFwd = state.vx * Math.sin(state.heading) + state.vz * Math.cos(state.heading);
            if (curFwd > targetApproachSpd) {
              throttle = 0;
              brake = Math.min(1, (curFwd - targetApproachSpd) * 0.22 + 0.25);
            } else {
              throttle = Math.max(throttle, 0.45);
              brake = 0;
            }
          } else {
            throttle = Math.max(throttle, 0.65);
          }
        } else {
          // Accelerate cleanly down pit exit at 80 km/h
          throttle = Math.max(throttle, 0.78);
          brake = 0;
        }
      }
    } else {
      state.pitLimiterActive = false;
    }

    const fx = Math.sin(state.heading);
    const fz = Math.cos(state.heading);
    const rx = -fz;
    const rz = fx;

    let vForward = state.vx * fx + state.vz * fz;
    let vRight = state.vx * rx + state.vz * rz;
    const absCurrentSpeed = Math.abs(vForward);

    // Enforce FIA 80 km/h (22.22 m/s) Pit Lane Speed Limiter
    if (state.pitLimiterActive && vForward > PIT_LIMIT_SPEED_MS) {
      throttle = 0;
      if (vForward > PIT_LIMIT_SPEED_MS + 1.2) {
        brake = Math.max(brake, Math.min(1, (vForward - PIT_LIMIT_SPEED_MS) * 0.18));
      }
    }

    // ERS / MGU-K Override state update (scaled by series regen & deployment characteristics)
    const wantsErs =
      !state.retired &&
      !state.inPitLane &&
      inputs.ers &&
      throttle > 0.2 &&
      vForward > 5 &&
      state.ersBattery > 1.5;
    state.ersActive = wantsErs;
    if (wantsErs) {
      state.ersBattery = Math.max(0, state.ersBattery - h * 12.5);
      state.ersHarvesting = false;
    } else if (!state.retired) {
      const isBrakingHarvest = brake > 0.2 && vForward > 12;
      const isLiftHarvest = throttle < 0.08 && vForward > 28;
      const regenRate = isBrakingHarvest
        ? 10.2 * brake * spec.ersRegenMult
        : 2.0 * spec.ersRegenMult;
      state.ersHarvesting = (isBrakingHarvest || isLiftHarvest) && state.ersBattery < 99.5 && series === 'f1';
      state.ersBattery = Math.min(100, state.ersBattery + h * regenRate);
    } else {
      state.ersHarvesting = false;
    }

    state.slipstreamActive = !state.retired && !state.inPitLane && slipstream > 0.14 && vForward > 25;

    // Tire temperature: water spray cools slicks below window in rain, whereas grooved wet tires overheat on dry asphalt!
    const isGroovedWet = TIRE_COMPOUNDS[state.tireCompound]?.isWetTire === true;
    const dryGrooveOverheat = isGroovedWet && trackWetness < 0.25 ? (0.25 - trackWetness) * 0.42 : 0;
    const workHeat =
      (Math.abs(state.aLat) / 28 +
        brake * 0.45 +
        state.slipRatio * 0.8 +
        state.brakeLockup * 0.65 +
        absCurrentSpeed / 140) *
        0.11 +
      dryGrooveOverheat * (absCurrentSpeed / 65);
    const ambientEquil = isGroovedWet ? 0.66 - trackWetness * 0.08 : 0.58 - trackWetness * 0.13;
    const waterSprayCool = trackWetness * (0.025 + (absCurrentSpeed / 95) * 0.045);
    const ambientCool = (state.tireTemp - ambientEquil) * (0.045 + waterSprayCool);
    state.tireTemp = Math.max(0.42, Math.min(1.0, state.tireTemp + (workHeat - ambientCool) * h));
    const tireThermalMult =
      state.tireTemp < 0.65
        ? 0.92 + (state.tireTemp - 0.45) * 0.4
        : state.tireTemp <= 0.9
        ? 1.0 + (0.9 - Math.abs(state.tireTemp - 0.78)) * 0.12
        : 1.0 - (state.tireTemp - 0.9) * 0.5;

    // Dynamic fuel mass burn (lightens chassis progressively as race distance unfolds)
    if (!state.retired && throttle > 0.1 && absCurrentSpeed > 5) {
      state.fuelKg = Math.max(2, state.fuelKg - h * 0.032 * (0.4 + 0.6 * throttle));
    }
    const totalMassKg = spec.massKg + state.fuelKg;
    const massFactor = (spec.massKg + 24) / totalMassKg;

    // Strategic Tire Wear multiplier from health & compound
    const tireWearGripMult = computeTireWearGripMultiplier(state.tireHealth, state.tireCompound);

    // Structural/aero damage penalty (damaged/detached front wing causes authentic high-speed understeer; floor damage cuts ground-effect downforce)
    const damageNorm = Math.max(0, Math.min(1, state.damage / 100));
    const wingDamageNorm = state.frontWingDetached
      ? 1.0
      : Math.max(0, Math.min(1, state.frontWingDamage));
    const floorDamageNorm = Math.max(0, Math.min(1, state.floorDamage));
    const aeroHealthMult = Math.max(
      0.58,
      1 - wingDamageNorm * 0.18 - floorDamageNorm * 0.22 - damageNorm * 0.06
    );
    const topSpeedDamageMult = 1 - damageNorm * 0.048 - (state.frontWingDetached ? 0.025 : 0);

    // Progressive speed-sensitive steering input filtering + bent track-rod suspension pull
    const effectiveSteerInput = Math.max(
      -1,
      Math.min(1, steerInput + state.suspensionBias * (0.09 * Math.min(1, absCurrentSpeed / 35)))
    );
    const centeringFast = Math.abs(effectiveSteerInput) < Math.abs(state.steerFiltered);
    const steerResponseRate = centeringFast
      ? 22.0
      : 18.0 - Math.min(6.5, (absCurrentSpeed / Math.max(55, spec.maxSpeedMs)) * 6.5);
    state.steerFiltered +=
      (effectiveSteerInput - state.steerFiltered) * Math.min(1, h * steerResponseRate);

    state.surface = state.inPitLane ? 'asphalt' : surf.surface;
    state.lateralOffset = surf.lateral;

    // Track lateral banking angle (rad; >0 right side higher, <0 left side higher)
    const bankRad = state.inPitLane ? 0 : getSampleBankRad(track, surf.idx, segFrac);
    state.bankAngleRad = bankRad;

    // Per-wheel contact patch surface lookup:
    // Full world-space 4-corner query for player; fast analytical lateral projection for 22 AI rivals.
    let surfFL: SurfaceType;
    let surfFR: SurfaceType;
    let surfRL: SurfaceType;
    let surfRR: SurfaceType;
    if (state.inPitLane) {
      surfFL = 'asphalt';
      surfFR = 'asphalt';
      surfRL = 'asphalt';
      surfRR = 'asphalt';
    } else if (!isAi) {
      const flX = state.x + fx * halfWheelbase - rx * halfTrackFront;
      const flZ = state.z + fz * halfWheelbase - rz * halfTrackFront;
      const frX = state.x + fx * halfWheelbase + rx * halfTrackFront;
      const frZ = state.z + fz * halfWheelbase + rz * halfTrackFront;
      const rlX = state.x - fx * halfWheelbase - rx * halfTrackRear;
      const rlZ = state.z - fz * halfWheelbase - rz * halfTrackRear;
      const rrX = state.x - fx * halfWheelbase + rx * halfTrackRear;
      const rrZ = state.z - fz * halfWheelbase + rz * halfTrackRear;

      surfFL = getSurfaceAtInto(flX, flZ, surf.idx, track, scratchWheelSurfs[0]).surface;
      surfFR = getSurfaceAtInto(frX, frZ, surf.idx, track, scratchWheelSurfs[1]).surface;
      surfRL = getSurfaceAtInto(rlX, rlZ, surf.idx, track, scratchWheelSurfs[2]).surface;
      surfRR = getSurfaceAtInto(rrX, rrZ, surf.idx, track, scratchWheelSurfs[3]).surface;
    } else {
      const latAlign = rx * sA.rx + rz * sA.rz;
      const fwdAlign = fx * sA.rx + fz * sA.rz;
      const dLatFwd = fwdAlign * halfWheelbase;
      const dLatFront = latAlign * halfTrackFront;
      const dLatRear = latAlign * halfTrackRear;
      surfFL = classifyLateralSurface(Math.abs(surf.lateral + dLatFwd - dLatFront), track);
      surfFR = classifyLateralSurface(Math.abs(surf.lateral + dLatFwd + dLatFront), track);
      surfRL = classifyLateralSurface(Math.abs(surf.lateral - dLatFwd - dLatRear), track);
      surfRR = classifyLateralSurface(Math.abs(surf.lateral - dLatFwd + dLatRear), track);
    }

    const absLatRatio = Math.min(1, Math.abs(surf.lateral) / Math.max(1, track.halfWidth));
    const wetGripMult = computeWetTireGripMultiplier(
      state.tireCompound,
      trackWetness,
      state.surface,
      absLatRatio
    );

    const gFL = surfaceGripFactor(surfFL);
    const gFR = surfaceGripFactor(surfFR);
    const gRL = surfaceGripFactor(surfRL);
    const gRR = surfaceGripFactor(surfRR);
    const frontSurfaceGrip = 0.5 * (gFL + gFR);
    const rearSurfaceGrip = 0.5 * (gRL + gRR);
    const surfaceGripMult = (0.48 * frontSurfaceGrip + 0.52 * rearSurfaceGrip) * wetGripMult;
    const surfaceDrag =
      0.25 *
      (surfaceDragFactor(surfFL) +
        surfaceDragFactor(surfFR) +
        surfaceDragFactor(surfRL) +
        surfaceDragFactor(surfRR));

    // FIA Sporting Regs: Race Control disables DRS when track wetness >= 0.35 or inside pit lane
    const drsWeatherAllowed = trackWetness < 0.35 && !state.inPitLane;
    state.inDrsZone =
      !state.retired && spec.hasDrs && drsWeatherAllowed && isInsideDrsZone(state.u, track);
    state.drsActive =
      !state.retired &&
      state.inDrsZone &&
      throttle > 0.5 &&
      brake < 0.1 &&
      vForward > 30 &&
      Math.abs(state.steerFiltered) < 0.48 &&
      (inputs.drsRequested ?? true);

    const towTopBonus = slipstream * (series === 'f1' ? 5.8 : series === 'f2' ? 4.4 : 3.6);
    const rawTopSpeed =
      (spec.maxSpeedMs +
        (state.drsActive ? spec.drsBonusMs : 0) +
        (state.ersActive ? spec.ersBonusMs : 0) +
        towTopBonus) *
      topSpeedDamageMult *
      (state.surface === 'gravel' ? 0.56 : state.surface === 'grass' ? 0.62 : 1.0);
    const topSpeed = state.pitLimiterActive
      ? Math.min(PIT_LIMIT_SPEED_MS, rawTopSpeed)
      : rawTopSpeed;

    let aLong = 0;
    const speedAbs = Math.abs(vForward);
    const speedRatio = Math.max(0, vForward) / Math.max(1, topSpeed);
    const airborneFactor =
      state.groundClearance > 0.03 ? Math.max(0.08, 1 - state.groundClearance * 2.4) : 1.0;

    // Aerodynamic ground-effect downforce & ride-height compression
    const dirtyAirDownforce = 1 - slipstream * spec.dirtyAirLoss;
    const drsAeroMult = state.drsActive ? 0.86 : 1.0;
    const rawDownforceAccel =
      spec.downforceGrip * speedAbs * speedAbs * dirtyAirDownforce * aeroHealthMult * drsAeroMult;
    const downforceN = totalMassKg * rawDownforceAccel * airborneFactor;
    state.downforceN = downforceN;

    const rideCompressionMm = Math.min(baseRideHeightMm - 8, (downforceN / 26000) * 23);
    const kerbCompMm =
      surfFL === 'kerb' || surfFR === 'kerb' || surfRL === 'kerb' || surfRR === 'kerb' ? 3.5 : 0;
    state.rideHeightMm = Math.max(
      7,
      baseRideHeightMm - rideCompressionMm - kerbCompMm + state.groundClearance * 1000
    );

    // Real-world Kamm's friction circle: cornering lateral load consumes available tire traction
    const approxMaxLat = Math.max(
      10,
      (spec.baseLateralGrip + rawDownforceAccel) * surfaceGripMult
    );
    const latLoadUtilization = Math.min(1, Math.abs(vForward * state.yawRate) / approxMaxLat);

    // Aero-bleed braking threshold + ABS modulation + front brake bias + wet aquaplaning lockup sensitivity
    const aeroLockupBuffer = Math.min(0.24, rawDownforceAccel / 140);
    const biasLockShift = (state.brakeBias - 0.56) * 0.45;
    const wetLockPenalty = Math.max(0, 1 - wetGripMult) * 0.22;
    const lockupThreshold = Math.min(
      0.94,
      0.74 +
        aeroLockupBuffer * 0.35 -
        latLoadUtilization * 0.14 -
        biasLockShift -
        wetLockPenalty +
        absAssist * 0.14
    );

    const rawLockupDemand =
      brake > lockupThreshold && vForward > 14
        ? (brake - lockupThreshold) *
          2.5 *
          (0.42 +
            Math.abs(state.steerFiltered) * 0.95 +
            latLoadUtilization * 0.55 +
            (1 - frontSurfaceGrip * wetGripMult))
        : 0;
    state.brakeLockup = Math.max(0, Math.min(1, rawLockupDemand * (1 - absAssist * 0.88)));

    // Rear power-oversteer demand scaled by category torque, wet traction & Traction Control assist
    const rawPowerSlip =
      throttle > 0.74 &&
      vForward > 4 &&
      vForward < 58 &&
      (Math.abs(state.steerFiltered) > 0.34 || latLoadUtilization > 0.45 || wetGripMult < 0.78)
        ? (throttle - 0.72) *
          1.75 *
          spec.powerOversteerGain *
          (Math.abs(state.steerFiltered) + latLoadUtilization * 0.5 + Math.max(0, 0.85 - wetGripMult) * 0.6) *
          (1.28 - Math.min(0.62, vForward / 72)) *
          (2.0 - rearSurfaceGrip * wetGripMult * tireWearGripMult)
        : 0;
    state.powerOversteer = Math.max(0, Math.min(1, rawPowerSlip * (1 - tcAssist * 0.86)));

    // Rev limiter bounce near top gear redline / peak speed OR 80 km/h pit lane limiter
    const atPitLimit =
      state.pitLimiterActive && !state.retired && rawThrottle > 0.25 && vForward >= PIT_LIMIT_SPEED_MS - 0.8;
    const atRedline =
      (!state.retired &&
        throttle > 0.55 &&
        state.gear === spec.gearCount &&
        (state.rpmNorm >= 0.975 || speedRatio >= 0.995)) ||
      atPitLimit;
    state.revLimiterActive = atRedline;
    if (atRedline) {
      state.limiterPhase += h * (atPitLimit ? 58 : 95);
    } else {
      state.limiterPhase = 0;
    }
    const limiterCutMult = atPitLimit
      ? vForward >= PIT_LIMIT_SPEED_MS
        ? 0.0
        : 0.42
      : atRedline && Math.sin(state.limiterPhase) > 0
      ? 0.52
      : 1.0;

    if (throttle > 0 && !state.retired) {
      // Category-specific torque curve: punchy low/mid-speed turbo surge on F2 vs linear NA on F4/F3
      const midBandBell = Math.exp(-Math.pow((speedRatio - 0.34) * 3.2, 2));
      const torqueCurve =
        Math.max(0.24, 1 - 0.72 * Math.pow(speedRatio, 1.45)) *
        (1 + spec.turboTorqueSurge * midBandBell);
      const ersBoost = state.ersActive ? spec.ersBoostMult : 1.0;
      const drsBoost = state.drsActive ? 1.08 : 1.0;
      const towBoost = 1 + slipstream * 0.15;
      const lowSpeedCap = vForward < 15 ? 0.88 + (vForward / 15) * 0.12 : 1.0;
      const shiftCutMult = state.shiftCutTimer > 0 ? (series === 'f1' ? 0.88 : 0.76) : 1.0;
      const tcTorqueTrim = tcAssist > 0 && rawPowerSlip > 0.15 ? 1 - tcAssist * Math.min(0.26, rawPowerSlip * 0.32) : 1.0;
      // Combined-slip traction budget: heavy mid-corner load trims excess exit wheelspin acceleration
      const combinedSlipTraction =
        1 - latLoadUtilization * latLoadUtilization * 0.12 - state.powerOversteer * 0.15;
      aLong +=
        throttle *
        spec.accelForce *
        massFactor *
        shiftCutMult *
        limiterCutMult *
        tcTorqueTrim *
        airborneFactor *
        torqueCurve *
        ersBoost *
        drsBoost *
        towBoost *
        lowSpeedCap *
        Math.max(0.65, combinedSlipTraction) *
        Math.min(1.06, rearSurfaceGrip * wetGripMult * tireThermalMult * tireWearGripMult + 0.08);
    } else if (!state.retired && vForward > 3 && brake < 0.05) {
      // Authentic throttle-off engine braking + MGU-K harvest drag
      aLong -= spec.engineBraking * (0.4 + 0.6 * state.rpmNorm) * airborneFactor;
    }

    if (state.retired) {
      // Crippled 3-wheeled chassis scraping floor plank to a stop (only when touching ground)
      if (Math.abs(vForward) > 0.4) {
        aLong -= Math.sign(vForward) * 22.5 * airborneFactor;
      } else {
        vForward = 0;
      }
    } else if (brake > 0) {
      if (vForward > 0.8) {
        const aeroBrakeBonus =
          1 + Math.min(0.48, vForward * vForward * spec.aeroBrakeCoeff * aeroHealthMult);
        // Combined-slip braking loss if front tires lock up or cornering load is saturated
        const lockupPenalty = 1 - state.brakeLockup * 0.16 - latLoadUtilization * 0.08;
        aLong -=
          brake *
          spec.brakeDecel *
          massFactor *
          airborneFactor *
          aeroBrakeBonus *
          Math.max(0.62, lockupPenalty) *
          Math.min(1.06, frontSurfaceGrip * wetGripMult * tireThermalMult * tireWearGripMult + 0.06);
      } else {
        aLong -= brake * 8.5 * airborneFactor;
      }
    }

    const standingWaterDrag = trackWetness > 0.3 ? trackWetness * 0.00008 * vForward * Math.abs(vForward) : 0;
    const aeroDragFactor =
      (state.drsActive ? 0.8 : 1.0) *
      (1 - slipstream * 0.26) *
      (1 + damageNorm * 0.08 + floorDamageNorm * 0.06);
    const drag =
      spec.dragCoeff * aeroDragFactor * vForward * Math.abs(vForward) +
      standingWaterDrag +
      0.022 * vForward +
      surfaceDrag * airborneFactor * Math.sign(vForward) * Math.min(1, Math.abs(vForward) / 4);
    aLong -= drag;

    // Gravitational longitudinal grade acceleration on hills (Spa Eau Rouge/Raidillon, COTA T1, Austria)
    const trackGrade = elevationSlopeAt(surf.idx, track);
    if (trackGrade !== 0) {
      const headingAlongTrack = fx * sA.tx + fz * sA.tz;
      aLong -= 9.81 * trackGrade * headingAlongTrack;
    }

    // Track lateral banking gravity vector (Zandvoort Hugenholtz/Luyendyk, Madring Monumental, Spa camber)
    let bankARight = 0;
    if (bankRad !== 0) {
      const gravMag = -9.81 * Math.sin(bankRad);
      const gravTrackX = gravMag * sA.rx;
      const gravTrackZ = gravMag * sA.rz;
      aLong += (gravTrackX * fx + gravTrackZ * fz) * airborneFactor;
      bankARight = (gravTrackX * rx + gravTrackZ * rz) * airborneFactor;
    }

    // Dynamic longitudinal weight transfer: braking shifts load forward (up to 65%), accel rearward (down to 36%)
    const targetFrontLoad = Math.max(0.36, Math.min(0.65, 0.48 - aLong * 0.0038));
    state.frontLoadRatio += (targetFrontLoad - state.frontLoadRatio) * Math.min(1, h * 26);

    const maxSteerAngle = 0.43 / (1 + Math.pow(speedAbs / 35, 1.3));
    const wheelAngle = -state.steerFiltered * maxSteerAngle;

    const slipAngleRad = speedAbs > 1.5 ? Math.atan2(vRight, speedAbs) : 0;
    const pacejkaMult = pacejkaGripMultiplier(Math.abs(slipAngleRad), spec.slipPeakRad);

    // 4-wheel vertical normal force distribution (static + longitudinal pitch + lateral roll + aero + banking)
    const staticWeightN = totalMassKg * 9.81 * Math.cos(bankRad);
    const rawLatAccel = vForward * state.yawRate;
    const bankNormalAddN = totalMassKg * Math.abs(rawLatAccel) * Math.abs(Math.sin(bankRad));
    const totalVerticalN = Math.max(
      1200,
      staticWeightN * airborneFactor + downforceN + bankNormalAddN * airborneFactor
    );
    const frontAxleN = totalVerticalN * state.frontLoadRatio;
    const rearAxleN = totalVerticalN * (1 - state.frontLoadRatio);
    // Positive rawLatAccel = turning left -> centrifugal weight transfers onto Right wheels (FR, RR)
    const effLatForRoll = rawLatAccel + bankARight;
    const latTransferFrac = Math.max(-0.36, Math.min(0.36, (effLatForRoll / 42) * 0.34));
    const loadFL = Math.max(200, frontAxleN * (0.5 - latTransferFrac * 1.06));
    const loadFR = Math.max(200, frontAxleN * (0.5 + latTransferFrac * 1.06));
    const loadRL = Math.max(200, rearAxleN * (0.5 - latTransferFrac * 0.94));
    const loadRR = Math.max(200, rearAxleN * (0.5 + latTransferFrac * 0.94));

    // Tire load sensitivity: excessive lateral transfer slightly reduces net axle grip (~0.97..1.0)
    const loadBalancePenalty = 1 - Math.abs(latTransferFrac) * 0.08;

    // Trail-braking front bite bonus vs front-lockup, flat-spot & wing-damage understeer penalty
    const flatSpotUndersteer = 1 - state.flatSpot * 0.06;
    const trailBrakeBite =
      state.frontLoadRatio > 0.5
        ? 1 + (state.frontLoadRatio - 0.5) * 0.88 * (1 - state.brakeLockup * 1.45)
        : 1 - (0.5 - state.frontLoadRatio) * 0.22;
    const wingUndersteerMult =
      1 - wingDamageNorm * (state.frontWingDetached ? 0.22 : 0.11) * Math.min(1, speedAbs / 55);

    // Banking cornering grip bonus (positive when banking leans into the turn; penalty if off-camber)
    let bankCornerAssist = 0;
    if (bankARight !== 0 && Math.abs(wheelAngle) > 0.004) {
      const assistsTurn = Math.sign(wheelAngle) * bankARight < 0;
      bankCornerAssist = assistsTurn
        ? Math.abs(bankARight) * 1.15
        : -Math.abs(bankARight) * 0.45;
    }

    const maxLatAccel = Math.max(
      4,
      (spec.baseLateralGrip + rawDownforceAccel) *
        airborneFactor *
        surfaceGripMult *
        tireThermalMult *
        tireWearGripMult *
        trailBrakeBite *
        flatSpotUndersteer *
        wingUndersteerMult *
        loadBalancePenalty *
        pacejkaMult +
        bankCornerAssist
    );

    let desiredYawRate = 0;
    if (!state.retired && speedAbs > 0.4 && airborneFactor > 0.2) {
      const kinematicYaw = (vForward / spec.wheelbase) * Math.tan(wheelAngle);
      const gripLimitedYaw = maxLatAccel / Math.max(4.5, speedAbs);
      const clampedYaw = Math.max(-gripLimitedYaw, Math.min(gripLimitedYaw, kinematicYaw));
      // Counter-steering into an oversteer slide delivers authentic stabilization bite
      const isCounterSteering =
        Math.abs(slipAngleRad) > 0.06 && Math.sign(wheelAngle) === Math.sign(slipAngleRad);
      const selfAlignGain =
        (isCounterSteering ? 0.28 : 0.16) +
        (Math.abs(slipAngleRad) > 0.05 ? steerAssist * 0.24 : 0);
      const selfAlignYaw = -slipAngleRad * Math.min(2.8, speedAbs * 0.048);
      const oversteerYaw =
        Math.sign(wheelAngle) *
        state.powerOversteer *
        (isCounterSteering ? 0.08 : 0.24) *
        Math.min(1, speedAbs / 24);
      desiredYawRate = clampedYaw + selfAlignYaw * selfAlignGain + oversteerYaw;
    } else if (state.retired || airborneFactor <= 0.2) {
      desiredYawRate = 0;
      state.yawRate *= Math.max(0, 1 - h * (airborneFactor <= 0.2 ? 0.45 : 2.2));
    } else {
      state.yawRate *= Math.max(0, 1 - h * 18);
    }

    // Integrate chassis yaw rate with category-specific rotational inertia
    const yawStiffness =
      state.retired || airborneFactor <= 0.2
        ? 1.8
        : spec.yawStiffness * Math.max(0.45, surfaceGripMult) * airborneFactor;
    state.yawRate += (desiredYawRate - state.yawRate) * Math.min(1, h * yawStiffness);
    state.heading += state.yawRate * h;

    const newFx = Math.sin(state.heading);
    const newFz = Math.cos(state.heading);
    const newRx = -newFz;
    const newRz = newFx;

    vForward += aLong * h;
    const absoluteMaxSpeed =
      (spec.maxSpeedMs + spec.drsBonusMs + spec.ersBonusMs + 8.0) * 1.06;
    vForward = Math.max(-18, Math.min(absoluteMaxSpeed, vForward));

    // Apply banking lateral gravitational pull into the banked slope
    if (bankARight !== 0) {
      vRight += bankARight * h;
    }

    // Per-wheel kerb strike lateral tug + serrated-kerb suspension kick at high speed
    const leftOnKerb = surfFL === 'kerb' || surfRL === 'kerb';
    const rightOnKerb = surfFR === 'kerb' || surfRR === 'kerb';
    const anyKerb = surf.surface === 'kerb' || leftOnKerb || rightOnKerb;
    if (anyKerb && speedAbs > 22 && state.groundClearance <= 0.02) {
      const kerbDir =
        leftOnKerb && !rightOnKerb
          ? -1
          : rightOnKerb && !leftOnKerb
          ? 1
          : Math.sign(surf.lateral) || 1;
      const kerbStrength = surf.surface === 'kerb' ? 1.65 : 0.72;
      vRight += kerbDir * kerbStrength * h;
      if (speedAbs > 52 && surf.surface === 'kerb') {
        state.vy = Math.max(state.vy, 0.32 + Math.min(0.45, (speedAbs - 52) * 0.015));
        state.rollVel += kerbDir * 0.45 * h * 60;
      }
    }

    const latInduced =
      vForward * state.yawRate * h * (0.44 + state.powerOversteer * 0.24) * airborneFactor;
    vRight -= latInduced;

    const lateralKill = Math.min(
      1,
      h *
        ((state.retired ? 4.2 : 11.8) *
          airborneFactor *
          surfaceGripMult *
          pacejkaMult *
          tireWearGripMult *
          (1 - state.powerOversteer * 0.28))
    );
    vRight *= 1 - lateralKill;

    const slipSpeed = Math.abs(vRight);
    const slipRatio = Math.min(
      1,
      slipSpeed / Math.max(8, speedAbs) + state.brakeLockup * 0.45 + state.powerOversteer * 0.35
    );
    if (slipRatio > 0.15 && airborneFactor > 0.3) {
      vForward *= 1 - Math.min(0.07, slipRatio * h * 1.15);
    }

    state.vx = newFx * vForward + newRx * vRight;
    state.vz = newFz * vForward + newRz * vRight;
    const preImpactSpeedMs = Math.hypot(state.vx, state.vz);
    const preImpactSpeedKmh = preImpactSpeedMs * 3.6;
    const peakDecayRate = state.surface === 'asphalt' || state.surface === 'kerb' ? 24 : 5.5;
    state.recentPeakSpeedKmh = Math.max(
      preImpactSpeedKmh,
      state.recentPeakSpeedKmh - h * peakDecayRate
    );

    state.x += state.vx * h;
    state.z += state.vz * h;

    // Vertical rigid-body gravity & suspension landing bounce physics
    if (state.groundClearance > 0 || state.vy > 0) {
      state.vy -= 9.81 * h;
      state.groundClearance += state.vy * h;
      if (state.groundClearance <= 0) {
        const landingSpeed = Math.abs(state.vy);
        state.groundClearance = 0;
        if (landingSpeed > 2.2) {
          state.vy = landingSpeed * 0.26;
          const landJolt = Math.min(1, landingSpeed / 9.5);
          state.impactJolt = Math.max(state.impactJolt, landJolt * 0.85);
          state.pitchVel -= landJolt * 1.8;
          state.floorDamage = Math.min(1, state.floorDamage + landJolt * 0.18);
        } else {
          state.vy = 0;
        }
      }
    }

    // Dynamic 3D spring-damper pitch & roll integration (reacts to braking dive, cornering roll, banking & crash shocks)
    const targetPitch = Math.max(-0.055, Math.min(0.055, -aLong * 0.00165));
    const targetRoll = Math.max(
      -0.065,
      Math.min(0.065, -(vForward * state.yawRate + bankARight) * 0.0016)
    );
    state.pitchVel += ((targetPitch - state.pitchAngle) * 58 - state.pitchVel * 9.5) * h;
    state.rollVel += ((targetRoll - state.rollAngle) * 64 - state.rollVel * 10.2) * h;
    state.pitchAngle = Math.max(-0.32, Math.min(0.32, state.pitchAngle + state.pitchVel * h));
    state.rollAngle = Math.max(-0.36, Math.min(0.36, state.rollAngle + state.rollVel * h));

    // Energy-based barrier collision & crashing physics along track perimeter + pit lane corridor
    const barrierIdx = nearestSampleIndex(state.x, state.z, state.trackIdx, track);
    state.trackIdx = barrierIdx;
    const bs = track.samples[barrierIdx];
    const dx = state.x - bs.x;
    const dz = state.z - bs.z;
    const lat = dx * bs.rx + dz * bs.rz;
    const wallLimit = track.barrierOffset - 1.15;
    const inOpenPitEntry = !state.inPitLane && state.u >= pitEntryU - 0.006 && state.u <= 0.982;
    const minLatLimit =
      state.inPitLane && (state.u > 0.984 || state.u < 0.030)
        ? track.barrierOffset + 0.95
        : -wallLimit;
    const maxLatLimit =
      state.inPitLane || inOpenPitEntry ? track.barrierOffset + 8.4 : wallLimit;

    if (lat < minLatLimit || lat > maxLatLimit) {
      const sign = lat > maxLatLimit ? 1 : -1;
      const excess = lat > maxLatLimit ? lat - maxLatLimit : minLatLimit - lat;
      state.x -= bs.rx * sign * excess;
      state.z -= bs.rz * sign * excess;

      state.wallContactX = state.x + bs.rx * sign * 0.98 + newFx * 0.45;
      state.wallContactY = state.y + state.groundClearance + 0.28;
      state.wallContactZ = state.z + bs.rz * sign * 0.98 + newFz * 0.45;
      state.wallNormalX = -bs.rx * sign;
      state.wallNormalZ = -bs.rz * sign;

      const vDotN = state.vx * bs.rx + state.vz * bs.rz;
      const vDotT = state.vx * bs.tx + state.vz * bs.tz;
      const scrapeStrength = Math.min(1, Math.abs(vDotT) / 36);
      if (scrapeStrength > maxScrape) {
        maxScrape = scrapeStrength;
      }

      if (vDotN * sign > 0) {
        const normalSpeedMs = Math.abs(vDotN);
        const impactStrength = Math.min(1, Math.max(normalSpeedMs / 20, scrapeStrength * 0.24));
        const effectiveCrashKmh = Math.max(preImpactSpeedKmh, state.recentPeakSpeedKmh);

        // Street circuits have close rigid concrete walls (higher restitution & peak G) vs permanent TecPro barriers
        const isTightConcreteWall = track.barrierOffset - track.kerbOuter < 3.0;
        const restitution = isTightConcreteWall ? 0.38 : 0.26;
        const deltaVN = normalSpeedMs * (1 + restitution);
        const pulseDur = isTightConcreteWall ? 0.075 : 0.115;
        const impactG = Math.round((deltaVN / (pulseDur * 9.81)) * 10) / 10;

        if (impactStrength > maxImpact) {
          maxImpact = impactStrength;
          state.lastImpactSpeedKmh = Math.round(effectiveCrashKmh);
          state.lastImpactG = impactG;
          if (impactG > state.peakImpactG) state.peakImpactG = impactG;
        }

        const newVN = -vDotN * restitution;
        const wallFriction = Math.max(0.64, 0.9 - impactStrength * 0.24);
        const newVT = vDotT * wallFriction;
        state.vx = bs.tx * newVT + bs.rx * newVN;
        state.vz = bs.tz * newVT + bs.rz * newVN;

        const trackHeading = Math.atan2(bs.tx, bs.tz);
        let diff = trackHeading - state.heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;

        const impactAngleAbs = Math.abs(Math.sin(diff));
        const spinKick = sign * impactStrength * (impactAngleAbs > 0.55 ? 2.6 : 0.95);
        state.yawRate = state.yawRate * 0.48 + diff * 3.1 - spinKick;
        state.heading += diff * Math.min(0.55, h * 16 + impactStrength * 0.22);
        state.impactJolt = Math.max(state.impactJolt, impactStrength);

        state.rollVel += -sign * impactStrength * 2.8;
        state.pitchVel += impactAngleAbs * impactStrength * 2.2;
        if (normalSpeedMs > 11.5) {
          state.vy = Math.max(state.vy, Math.min(4.6, (normalSpeedMs - 9.5) * 0.22));
        }

        // 200+ km/h terminal crash: wheel(s) shear off the suspension, front wing snaps, and chassis hops!
        if (!isAi && effectiveCrashKmh >= 200 && normalSpeedMs > 2.2 && !state.retired) {
          const primaryWheel = sign > 0 ? 1 : 0; // 1 = FrontRight, 0 = FrontLeft
          state.detachedWheels[primaryWheel] = true;
          state.wheelJustDetached |= 1 << primaryWheel;
          if (normalSpeedMs > 12 || impactAngleAbs > 0.42) {
            const secondWheel = sign > 0 ? 0 : 1;
            state.detachedWheels[secondWheel] = true;
            state.wheelJustDetached |= 1 << secondWheel;
          }
          if (!state.frontWingDetached) {
            state.frontWingDetached = true;
            state.frontWingJustDetached = true;
          }
          state.retired = true;
          state.damage = 100;
          state.frontWingDamage = 1;
          state.floorDamage = 1;
          state.suspensionBias = Math.max(-1, Math.min(1, state.suspensionBias + sign * 0.65));
          state.tireHealth = 0;
          state.tireStatus = 'CRITICAL';
          state.yawRate = -sign * (3.6 + impactAngleAbs * 2.4);
          state.vy = Math.max(state.vy, 2.4 + Math.min(2.6, normalSpeedMs * 0.12));
          state.rollVel += -sign * 4.2;
          state.pitchVel += 3.2;
          state.impactJolt = 1.0;
          maxImpact = 1.0;
        } else if (normalSpeedMs > 5.5) {
          const dmgGain = ((normalSpeedMs - 5.5) / 24) * (10 + impactAngleAbs * 15);
          state.damage = Math.min(100, state.damage + dmgGain);
          state.floorDamage = Math.min(1, state.floorDamage + impactStrength * 0.14);
          if (normalSpeedMs > 8.5) {
            state.suspensionBias = Math.max(
              -1,
              Math.min(1, state.suspensionBias + sign * Math.min(0.35, (normalSpeedMs - 8) * 0.025))
            );
          }
          if (impactAngleAbs > 0.25) {
            state.frontWingDamage = Math.min(
              1,
              state.frontWingDamage + ((normalSpeedMs - 5.5) / 20) * 0.48
            );
            if (!state.frontWingDetached && state.frontWingDamage >= 0.85) {
              state.frontWingDetached = true;
              state.frontWingJustDetached = true;
            }
          }
          state.tireHealth = Math.max(0, state.tireHealth - impactStrength * 1.5);
        }
      }
    }

    const newSegFrac = wrapU(
      (barrierIdx + ((state.x - bs.x) * bs.tx + (state.z - bs.z) * bs.tz) * invSegLen) * invNSeg
    );
    const clampedLat = Math.max(minLatLimit, Math.min(maxLatLimit, lat));
    state.y = elevationAtU(newSegFrac, track) + clampedLat * Math.sin(bankRad);
    state.u = newSegFrac;
    state.lateralOffset = clampedLat;

    // Update tire wear, flat-spotting, brake rotor heat, steering angle, gearbox, and 4-wheel telemetry per fixed substep
    const stepFx = Math.sin(state.heading);
    const stepFz = Math.cos(state.heading);
    const stepSpeedMs = state.vx * stepFx + state.vz * stepFz;
    const stepAbsSpeed = Math.abs(stepSpeedMs);

    if (!state.retired) {
      // Sustained front brake lockups on dry/damp asphalt grind a flat spot onto the tire carcass!
      if (state.brakeLockup > 0.30 && state.surface === 'asphalt' && stepSpeedMs > 16) {
        const flatSpotGain =
          (state.brakeLockup - 0.30) * (stepSpeedMs / 58) * (1 - trackWetness * 0.55) * 0.55 * h;
        state.flatSpot = Math.min(1, state.flatSpot + flatSpotGain);
      }
      state.tireHealth = computeTireWearStep(
        state.tireHealth,
        state.surface,
        currentLap,
        stepSpeedMs,
        slipRatio + state.flatSpot * 0.14,
        state.tireCompound,
        h,
        trackWetness
      );
      state.tireStatus = getTireHealthStatus(state.tireHealth);
    }

    const brakeHeatInput =
      brake > 0.18 && stepSpeedMs > 12
        ? brake * Math.min(1.4, stepSpeedMs / 55) * h * 2.8 * spec.brakeGlowRate
        : 0;
    const brakeAirCool = (0.35 + stepAbsSpeed / 70) * h * 0.95;
    state.brakeGlow = Math.max(0, Math.min(1, state.brakeGlow + brakeHeatInput - brakeAirCool));

    const targetVisSteer = (-state.steerFiltered * 0.34) / (1 + stepAbsSpeed / 55);
    state.steerAngle += (targetVisSteer - state.steerAngle) * Math.min(1, h * 16);

    const prevGear = state.gear;
    const gearInfo = computeGearAndRpm(stepSpeedMs, throttle, spec.maxSpeedMs, spec.gearCount);
    const nextGear = state.retired ? 0 : gearInfo.gear;
    if (!state.retired && nextGear > prevGear && prevGear >= 1) {
      state.shiftCutTimer = series === 'f1' ? 0.032 : 0.068;
    } else if (!state.retired && nextGear < prevGear && nextGear >= 1) {
      state.downshiftBlipTimer = 0.075;
    }
    state.gear = nextGear;
    state.rpmNorm = state.retired ? Math.max(0, state.rpmNorm - h * 1.8) : gearInfo.rpmNorm;
    state.engineLoad = state.retired
      ? 0
      : Math.max(
          0,
          Math.min(
            1,
            throttle * (state.shiftCutTimer > 0 ? 0.2 : limiterCutMult) +
              (state.downshiftBlipTimer > 0 ? 0.42 : 0)
          )
        );

    // Update individual 4-wheel telemetry in-place (zero allocation!)
    const refWheelLoadN = Math.max(1500, (totalMassKg * 9.81) * 0.45);
    scratchWheelLoads[0] = loadFL;
    scratchWheelLoads[1] = loadFR;
    scratchWheelLoads[2] = loadRL;
    scratchWheelLoads[3] = loadRR;
    scratchWheelSurfNames[0] = surfFL;
    scratchWheelSurfNames[1] = surfFR;
    scratchWheelSurfNames[2] = surfRL;
    scratchWheelSurfNames[3] = surfRR;
    // Inside front wheel unloads first under trail braking, so it locks earlier than the outside front!
    const flUnloadBias = loadFR > loadFL ? 1.28 : 0.78;
    const frUnloadBias = loadFL > loadFR ? 1.28 : 0.78;
    const rearBiasRatio = (1 - state.brakeBias) / Math.max(0.1, state.brakeBias);

    for (let w = 0; w < 4; w++) {
      const wt = state.wheels[w];
      const wLoad = scratchWheelLoads[w];
      const wSurf = scratchWheelSurfNames[w];
      const isFront = w < 2;
      wt.loadN = wLoad;
      wt.surface = wSurf;

      const wLockIntensity = isFront
        ? Math.min(1, state.brakeLockup * (w === 0 ? flUnloadBias : frUnloadBias))
        : Math.min(1, state.brakeLockup * rearBiasRatio * 0.45);
      wt.locked = !state.retired && wLockIntensity > 0.22 && stepSpeedMs > 12;

      const wRearSpin = !isFront ? state.powerOversteer : 0;
      wt.slipRatio = Math.min(
        1,
        Math.max(slipSpeed / Math.max(8, stepAbsSpeed), wLockIntensity, wRearSpin)
      );
      wt.slipAngle = isFront ? slipAngleRad - wheelAngle * 0.45 : slipAngleRad;

      // Per-wheel thermal evolution (loaded outside tires & locking/spinning tires heat faster)
      const loadHeatRatio = Math.min(2.2, wLoad / Math.max(1200, totalMassKg * 2.45));
      const wHeat =
        (loadHeatRatio * (Math.abs(rawLatAccel) / 34) + wt.slipRatio * 0.95 + brake * 0.35) * 0.1;
      const wCool = (wt.temp - 0.58) * 0.05;
      wt.temp = Math.max(0.45, Math.min(1.0, wt.temp + (wHeat - wCool) * h));

      const wBrakeShare = isFront ? state.brakeBias * 1.85 : (1 - state.brakeBias) * 1.7;
      const wBrakeHeat =
        brake > 0.18 && stepSpeedMs > 12
          ? brake * wBrakeShare * Math.min(1.4, stepSpeedMs / 55) * h * 2.5 * spec.brakeGlowRate
          : 0;
      wt.brakeTemp = Math.max(0, Math.min(1, wt.brakeTemp + wBrakeHeat - brakeAirCool));

      // Suspension travel compression (0 = airborne/unloaded, 1 = full bump stop)
      const kerbBump = wSurf === 'kerb' && stepAbsSpeed > 18 ? 0.16 : 0;
      const targetComp =
        state.groundClearance > 0.04
          ? 0
          : Math.max(0.05, Math.min(1, (wLoad / (refWheelLoadN * 1.9)) + kerbBump));
      wt.compression += (targetComp - wt.compression) * Math.min(1, h * 34);
    }

    accumALong += aLong;
    accumALat += vForward * state.yawRate;
    state.slipRatio = slipRatio;
    state.slipAngleRad = slipAngleRad;
  }

  const finalFx = Math.sin(state.heading);
  const finalFz = Math.cos(state.heading);
  state.speedMs = state.vx * finalFx + state.vz * finalFz;
  state.totalSpeedMs = Math.hypot(state.vx, state.vz);
  state.aLong = accumALong / substeps;
  state.aLat = accumALat / substeps;
  state.wallImpact = maxImpact;
  state.wallScrape = maxScrape;

  // Ground-effect plank bottoming intensity (triggers titanium skid sparks — series-dependent ride height!)
  const highSpeedComp = Math.max(0, (Math.abs(state.speedMs) - spec.bottomingSpeedMs) / 26);
  const rideBottom = Math.max(0, (13.5 - state.rideHeightMm) / 6.5);
  const kerbBumpSpark = state.surface === 'kerb' && Math.abs(state.speedMs) > 34 ? 0.58 : 0;
  const detachedScrape =
    state.retired && state.totalSpeedMs > 2.5 && state.groundClearance <= 0.05 ? 1.0 : 0;
  const landingSpark = state.groundClearance === 0 && state.impactJolt > 0.35 ? 0.85 : 0;
  state.bottoming = Math.min(
    1,
    Math.max(highSpeedComp, rideBottom, kerbBumpSpark, detachedScrape, landingSpark)
  );
}
