import type { CarSeries } from './carFactory';
import {
  getSurfaceAt,
  nearestSampleIndex,
  sampleAt,
  wrapU,
  type SurfaceType,
  type TrackData,
} from './track';

export type TireCompound = 'soft' | 'medium' | 'hard';
export type TireHealthStatus = 'OPTIMAL' | 'GOOD' | 'WORN' | 'CRITICAL';

export interface TireCompoundSpec {
  id: TireCompound;
  label: string;
  shortCode: 'S' | 'M' | 'H';
  badge: 'S' | 'M' | 'H';
  colorHex: string;
  gripMult: number;
  wearMult: number;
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
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    shortCode: 'M',
    badge: 'M',
    colorHex: '#facc15',
    gripMult: 1.01,
    wearMult: 1.0,
  },
  hard: {
    id: 'hard',
    label: 'Hard',
    shortCode: 'H',
    badge: 'H',
    colorHex: '#f8fafc',
    gripMult: 0.97,
    wearMult: 0.74,
  },
};

export const TIRE_COMPOUND_LIST: TireCompoundSpec[] = [
  TIRE_COMPOUNDS.soft,
  TIRE_COMPOUNDS.medium,
  TIRE_COMPOUNDS.hard,
];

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
 * Pure tire wear calculation driven by lap count, surface type, speed, slip scrub, and tire compound.
 * Returns updated tireHealth clamped in [0, 100].
 */
export function computeTireWearStep(
  currentHealth: number,
  surface: SurfaceType,
  currentLap: number,
  speedMs: number,
  slipRatio: number,
  compound: TireCompound,
  dt: number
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

  // Base wear rate (~0.24% per second at racing speed on asphalt in Lap 1; much higher on gravel/kerbs & later laps)
  const wearDelta = 0.24 * speedFactor * slipFactor * surfMult * lapMult * compMult * dt;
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
  maxSpeedMs: number; // Base top speed without DRS/ERS
  drsBonusMs: number;
  ersBonusMs: number;
  accelForce: number; // Base longitudinal accel at mid-speed (m/s^2)
  brakeDecel: number; // Peak braking decel (m/s^2)
  downforceGrip: number; // Aero grip scaling with v^2
  baseLateralGrip: number; // Mechanical tire grip (m/s^2)
  wheelbase: number;
  dragCoeff: number;
  hasDrs: boolean;
}

export const SERIES_PHYSICS: Record<CarSeries, SeriesPhysicsSpec> = {
  f4: {
    id: 'f4',
    maxSpeedMs: 62.5, // ~225 km/h
    drsBonusMs: 0,
    ersBonusMs: 4.5,
    accelForce: 11.8,
    brakeDecel: 27.0,
    downforceGrip: 0.0024,
    baseLateralGrip: 15.2,
    wheelbase: 2.75,
    dragCoeff: 0.0028,
    hasDrs: false,
  },
  f3: {
    id: 'f3',
    maxSpeedMs: 73.5, // ~265 km/h
    drsBonusMs: 3.8,
    ersBonusMs: 5.5,
    accelForce: 15.0,
    brakeDecel: 33.0,
    downforceGrip: 0.0032,
    baseLateralGrip: 17.2,
    wheelbase: 2.95,
    dragCoeff: 0.0025,
    hasDrs: true,
  },
  f2: {
    id: 'f2',
    maxSpeedMs: 85.0, // ~306 km/h
    drsBonusMs: 4.8,
    ersBonusMs: 6.5,
    accelForce: 18.2,
    brakeDecel: 39.0,
    downforceGrip: 0.0040,
    baseLateralGrip: 19.0,
    wheelbase: 3.15,
    dragCoeff: 0.0023,
    hasDrs: true,
  },
  f1: {
    id: 'f1',
    maxSpeedMs: 96.5, // ~347 km/h base, ~374 km/h with DRS + ERS + tow
    drsBonusMs: 6.0,
    ersBonusMs: 7.8,
    accelForce: 23.2,
    brakeDecel: 49.0,
    downforceGrip: 0.0054,
    baseLateralGrip: 22.0,
    wheelbase: 3.4,
    dragCoeff: 0.00202,
    hasDrs: true,
  },
};

export interface ControlInputs {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. +1 (right)
  ers: boolean; // ERS overtake boost button
  drsRequested?: boolean;
  slipstreamFactor?: number; // 0..1 aerodynamic tow behind an ahead rival
  currentLap?: number; // 1-based lap count for tire wear scaling
}

export interface CarPhysicsState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  yawRate: number; // Chassis angular velocity (rad/s) with rotational inertia & crash spin impulse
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
  brakeGlow: number; // 0..1 carbon brake rotor thermal glow
  bottoming: number; // 0..1 floor plank bottoming intensity for titanium sparks
  slipstreamActive: boolean;
  gear: number; // 0 = neutral, 1..8 = forward gears, -1 = reverse
  rpmNorm: number; // 0..1 engine RPM bar
  ersBattery: number; // 0..100
  ersActive: boolean;
  inDrsZone: boolean;
  drsActive: boolean;
  surface: SurfaceType;
  wallImpact: number; // 0..1 impulse strength this step
  wallScrape: number; // 0..1 tangential barrier grinding intensity for continuous wall-scrape sparks
  wallContactX: number;
  wallContactY: number;
  wallContactZ: number;
  wallNormalX: number;
  wallNormalZ: number;
  lastImpactSpeedKmh: number; // Relative impact speed of most recent crash (km/h)
  damage: number; // 0..100 cumulative chassis/aero damage percentage
  frontWingDamage: number; // 0..1 front wing structural/aero damage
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
  return {
    x,
    y,
    z,
    vx: 0,
    vz: 0,
    heading,
    yawRate: 0,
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
    brakeGlow: 0,
    bottoming: 0,
    slipstreamActive: false,
    gear: 1,
    rpmNorm: 0.22,
    ersBattery: 100,
    ersActive: false,
    inDrsZone: false,
    drsActive: false,
    surface: 'asphalt',
    wallImpact: 0,
    wallScrape: 0,
    wallContactX: x,
    wallContactY: y + 0.28,
    wallContactZ: z,
    wallNormalX: 0,
    wallNormalZ: 1,
    lastImpactSpeedKmh: 0,
    damage: 0,
    frontWingDamage: 0,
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

export function computeGearAndRpm(
  speedMs: number,
  throttle: number,
  maxSpeedMs: number
): { gear: number; rpmNorm: number } {
  if (speedMs < -0.5) {
    return { gear: -1, rpmNorm: Math.min(0.85, 0.25 + Math.abs(speedMs) / 25) };
  }
  const absSpeed = Math.max(0, speedMs);
  const ratio = Math.min(1.14, absSpeed / Math.max(20, maxSpeedMs));

  const gearThresholds = [0, 0.14, 0.26, 0.39, 0.52, 0.65, 0.78, 0.90, 1.25];
  let gear = 1;
  for (let g = 1; g <= 8; g++) {
    if (ratio >= gearThresholds[g - 1]) {
      gear = g;
    }
  }

  const low = gearThresholds[gear - 1];
  const high = gearThresholds[gear];
  const inGear = Math.max(0, Math.min(1, (ratio - low) / Math.max(0.06, high - low)));
  const baseRpm = gear === 1 ? 0.28 + inGear * 0.70 : 0.64 + inGear * 0.34;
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

function pacejkaGripMultiplier(slipAngleAbs: number): number {
  const peakAngle = 0.15;
  const norm = slipAngleAbs / peakAngle;
  const mu = Math.sin(1.38 * Math.atan(1.65 * norm));
  return Math.max(0.76, Math.min(1.06, 0.86 + 0.20 * mu));
}

export interface PhysicsStepOptions {
  maxSubsteps?: number;
  isAi?: boolean;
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
  const maxSubsteps = options?.maxSubsteps ?? 6;
  const throttle = state.retired ? 0 : Math.max(0, Math.min(1, inputs.throttle));
  const brake = state.retired ? 1 : Math.max(0, Math.min(1, inputs.brake));
  const steerInput = state.retired ? 0 : Math.max(-1, Math.min(1, inputs.steer));
  const slipstream = state.retired ? 0 : Math.max(0, Math.min(1, inputs.slipstreamFactor ?? 0));
  const currentLap = Math.max(1, inputs.currentLap ?? 1);

  state.wallImpact = 0;
  state.wallScrape = 0;
  state.impactJolt = Math.max(0, state.impactJolt - dt * 3.8);
  if (state.retired) {
    state.retiredTimer += dt;
  }

  if (!canMove) {
    state.vx = 0;
    state.vz = 0;
    state.yawRate = 0;
    state.steerFiltered = steerInput;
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
    state.drsActive = false;
    state.gear = 1;
    const targetRpm = 0.2 + throttle * 0.78;
    state.rpmNorm += (targetRpm - state.rpmNorm) * Math.min(1, dt * 10);
    const targetVisSteer = -steerInput * 0.34;
    state.steerAngle += (targetVisSteer - state.steerAngle) * Math.min(1, dt * 12);
    return;
  }

  const substeps = Math.max(1, Math.min(maxSubsteps, Math.ceil(dt * 240)));
  const h = dt / substeps;

  let accumALong = 0;
  let accumALat = 0;
  let maxImpact = 0;
  let maxScrape = 0;

  // ERS state update
  const wantsErs =
    !state.retired && inputs.ers && throttle > 0.2 && state.speedMs > 5 && state.ersBattery > 1.5;
  state.ersActive = wantsErs;
  if (wantsErs) {
    state.ersBattery = Math.max(0, state.ersBattery - dt * 12.5);
  } else if (!state.retired) {
    const regenRate = brake > 0.2 && state.speedMs > 12 ? 10.2 * brake : 2.2;
    state.ersBattery = Math.min(100, state.ersBattery + dt * regenRate);
  }

  state.slipstreamActive = !state.retired && slipstream > 0.14 && state.speedMs > 25;

  // Tire temperature warms through high-load cornering/braking toward optimal 0.75..0.85 window
  const workHeat =
    (Math.abs(state.aLat) / 28 +
      brake * 0.45 +
      state.slipRatio * 0.8 +
      state.brakeLockup * 0.65 +
      Math.abs(state.speedMs) / 140) *
    0.11;
  const ambientCool = (state.tireTemp - 0.58) * 0.045;
  state.tireTemp = Math.max(0.45, Math.min(1.0, state.tireTemp + (workHeat - ambientCool) * dt));
  const tireThermalMult =
    state.tireTemp < 0.65
      ? 0.92 + (state.tireTemp - 0.45) * 0.4
      : state.tireTemp <= 0.90
      ? 1.0 + (0.90 - Math.abs(state.tireTemp - 0.78)) * 0.12
      : 1.0 - (state.tireTemp - 0.90) * 0.5;

  // Strategic Tire Wear multiplier from health & compound
  const tireWearGripMult = computeTireWearGripMultiplier(state.tireHealth, state.tireCompound);

  // Structural/aero damage penalty (up to 14% downforce loss and 4.5% top speed loss at 100% damage)
  const damageNorm = Math.max(0, Math.min(1, state.damage / 100));
  const wingDamageNorm = Math.max(0, Math.min(1, state.frontWingDamage));
  const aeroHealthMult = 1 - wingDamageNorm * 0.12 - damageNorm * 0.06;
  const topSpeedDamageMult = 1 - damageNorm * 0.045;

  // Progressive speed-sensitive steering input filtering: crisp turn-in + rapid centering
  const absCurrentSpeed = Math.abs(state.speedMs);
  const centeringFast = Math.abs(steerInput) < Math.abs(state.steerFiltered);
  const steerResponseRate = centeringFast
    ? 22.0
    : 18.0 - Math.min(6.5, (absCurrentSpeed / 92) * 6.5);
  state.steerFiltered +=
    (steerInput - state.steerFiltered) * Math.min(1, dt * steerResponseRate);

  for (let step = 0; step < substeps; step++) {
    const fx = Math.sin(state.heading);
    const fz = Math.cos(state.heading);
    const rx = -fz;
    const rz = fx;

    let vForward = state.vx * fx + state.vz * fz;
    let vRight = state.vx * rx + state.vz * rz;

    const surf = getSurfaceAt(state.x, state.z, state.trackIdx, track);
    state.trackIdx = surf.idx;
    state.surface = surf.surface;
    state.lateralOffset = surf.lateral;

    const nSeg = track.samples.length;
    const sA = track.samples[surf.idx];
    const dAlong = (state.x - sA.x) * sA.tx + (state.z - sA.z) * sA.tz;
    const segLen = track.trackLength / nSeg;
    state.u = wrapU((surf.idx + dAlong / Math.max(1, segLen)) / nSeg);

    state.inDrsZone = !state.retired && spec.hasDrs && isInsideDrsZone(state.u, track);
    state.drsActive =
      !state.retired &&
      state.inDrsZone &&
      throttle > 0.5 &&
      brake < 0.1 &&
      state.speedMs > 30 &&
      Math.abs(state.steerFiltered) < 0.48 &&
      (inputs.drsRequested ?? true);

    const surfaceGripMult =
      surf.surface === 'asphalt'
        ? 1.0
        : surf.surface === 'kerb'
        ? 0.92
        : surf.surface === 'gravel'
        ? 0.48
        : 0.54;

    const surfaceDrag =
      surf.surface === 'asphalt'
        ? 0
        : surf.surface === 'kerb'
        ? 0.45
        : surf.surface === 'gravel'
        ? 10.5
        : 7.5;

    const towTopBonus = slipstream * (series === 'f1' ? 5.6 : 3.8);
    const topSpeed =
      (spec.maxSpeedMs +
        (state.drsActive ? spec.drsBonusMs : 0) +
        (state.ersActive ? spec.ersBonusMs : 0) +
        towTopBonus) *
      topSpeedDamageMult *
      (surf.surface === 'gravel' ? 0.56 : surf.surface === 'grass' ? 0.62 : 1.0);

    let aLong = 0;
    const speedRatio = Math.max(0, vForward) / Math.max(1, topSpeed);

    // Front wheel lockup check when combining maximum braking with heavy steering or low-grip surface
    const lockupDemand =
      brake > 0.78 && vForward > 16
        ? (brake - 0.78) * 2.2 * (0.45 + Math.abs(state.steerFiltered) * 0.9 + (1 - surfaceGripMult))
        : 0;
    state.brakeLockup = Math.max(0, Math.min(1, lockupDemand));

    // Rear power-oversteer demand under heavy throttle in low gears / high lateral load / kerbs
    const powerSlipDemand =
      throttle > 0.78 && vForward > 4 && vForward < 54 && Math.abs(state.steerFiltered) > 0.38
        ? (throttle - 0.75) *
          1.8 *
          Math.abs(state.steerFiltered) *
          (1.3 - Math.min(0.6, vForward / 70)) *
          (2.0 - surfaceGripMult * tireWearGripMult)
        : 0;
    state.powerOversteer = Math.max(0, Math.min(1, powerSlipDemand));

    if (throttle > 0 && !state.retired) {
      const torqueCurve = Math.max(0.10, 1 - Math.pow(speedRatio, 1.72));
      const ersBoost = state.ersActive ? 1.26 : 1.0;
      const drsBoost = state.drsActive ? 1.08 : 1.0;
      const towBoost = 1 + slipstream * 0.15;
      const lowSpeedCap = vForward < 16 ? 0.88 + (vForward / 16) * 0.12 : 1.0;
      const tractionLoss = 1 - state.powerOversteer * 0.14;
      aLong +=
        throttle *
        spec.accelForce *
        torqueCurve *
        ersBoost *
        drsBoost *
        towBoost *
        lowSpeedCap *
        tractionLoss *
        Math.min(1.06, surfaceGripMult * tireThermalMult * tireWearGripMult + 0.08);
    }

    if (state.retired) {
      // Crippled 3-wheeled chassis scraping floor plank to a stop
      if (Math.abs(vForward) > 0.4) {
        aLong -= Math.sign(vForward) * 22.5;
      } else {
        vForward = 0;
      }
    } else if (brake > 0) {
      if (vForward > 0.8) {
        const aeroBrakeBonus = 1 + Math.min(0.44, vForward * vForward * 0.00005 * aeroHealthMult);
        // Slight longitudinal braking loss if front tires lock up
        const lockupPenalty = 1 - state.brakeLockup * 0.14;
        aLong -=
          brake *
          spec.brakeDecel *
          aeroBrakeBonus *
          lockupPenalty *
          Math.min(1.06, surfaceGripMult * tireThermalMult * tireWearGripMult + 0.06);
      } else {
        aLong -= brake * 8.5;
      }
    }

    const aeroDragFactor =
      (state.drsActive ? 0.81 : 1.0) * (1 - slipstream * 0.25) * (1 + damageNorm * 0.08);
    const drag =
      spec.dragCoeff * aeroDragFactor * vForward * Math.abs(vForward) +
      0.14 * vForward +
      surfaceDrag * Math.sign(vForward) * Math.min(1, Math.abs(vForward) / 4);
    aLong -= drag;

    // Dynamic longitudinal weight transfer: braking shifts load forward (up to 64%), acceleration shifts load rearward (down to 37%)
    const targetFrontLoad = Math.max(0.36, Math.min(0.65, 0.48 - aLong * 0.0038));
    state.frontLoadRatio += (targetFrontLoad - state.frontLoadRatio) * Math.min(1, h * 26);

    const speedAbs = Math.abs(vForward);
    const maxSteerAngle = 0.43 / (1 + Math.pow(speedAbs / 35, 1.30));
    const wheelAngle = -state.steerFiltered * maxSteerAngle;

    const slipAngleRad = speedAbs > 1.5 ? Math.atan2(vRight, speedAbs) : 0;
    const pacejkaMult = pacejkaGripMultiplier(Math.abs(slipAngleRad));

    // Trail-braking front bite bonus vs front-lockup understeer penalty
    const trailBrakeBite =
      state.frontLoadRatio > 0.50
        ? 1 + (state.frontLoadRatio - 0.50) * 0.85 * (1 - state.brakeLockup * 1.45)
        : 1 - (0.50 - state.frontLoadRatio) * 0.22;
    const dirtyAirDownforce = 1 - slipstream * 0.05;

    const maxLatAccel =
      (spec.baseLateralGrip +
        spec.downforceGrip * speedAbs * speedAbs * dirtyAirDownforce * aeroHealthMult) *
      surfaceGripMult *
      tireThermalMult *
      tireWearGripMult *
      trailBrakeBite *
      pacejkaMult;

    let desiredYawRate = 0;
    if (!state.retired && speedAbs > 0.4) {
      const kinematicYaw = (vForward / spec.wheelbase) * Math.tan(wheelAngle);
      const gripLimitedYaw = maxLatAccel / Math.max(4.5, speedAbs);
      const clampedYaw = Math.max(-gripLimitedYaw, Math.min(gripLimitedYaw, kinematicYaw));
      // Self-aligning pneumatic trail torque + subtle power-oversteer yaw rotation on corner exit
      const selfAlignYaw = -slipAngleRad * Math.min(2.6, speedAbs * 0.045);
      const oversteerYaw =
        Math.sign(wheelAngle) * state.powerOversteer * 0.22 * Math.min(1, speedAbs / 24);
      desiredYawRate = clampedYaw + selfAlignYaw * 0.16 + oversteerYaw;
    } else if (state.retired) {
      // Decaying crash spin while skidding on 3 wheels
      desiredYawRate = 0;
      state.yawRate *= Math.max(0, 1 - h * 2.4);
    } else {
      state.yawRate *= Math.max(0, 1 - h * 18);
    }

    // Integrate chassis yaw rate with rotational inertia (responsive turn-in + physical crash spin recovery)
    const yawStiffness = state.retired ? 2.2 : 28.0 * Math.max(0.45, surfaceGripMult);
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

    // Kerb strike lateral pull when riding outer serrated kerbs at high speed
    if (surf.surface === 'kerb' && speedAbs > 22) {
      const kerbPull = Math.sign(surf.lateral) * 1.65 * h;
      vRight += kerbPull;
    }

    const latInduced =
      vForward * state.yawRate * h * (0.44 + state.powerOversteer * 0.24);
    vRight -= latInduced;

    const lateralKill = Math.min(
      1,
      h *
        ((state.retired ? 4.2 : 11.8) *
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
    if (slipRatio > 0.15) {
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

    // Barrier collision & crashing physics along track perimeter
    const barrierIdx = nearestSampleIndex(state.x, state.z, state.trackIdx, track);
    state.trackIdx = barrierIdx;
    const bs = track.samples[barrierIdx];
    const dx = state.x - bs.x;
    const dz = state.z - bs.z;
    const lat = dx * bs.rx + dz * bs.rz;
    const wallLimit = track.barrierOffset - 1.15;

    if (Math.abs(lat) > wallLimit) {
      const sign = Math.sign(lat);
      const excess = Math.abs(lat) - wallLimit;
      state.x -= bs.rx * sign * excess;
      state.z -= bs.rz * sign * excess;

      // Record exact world-space barrier contact point on the outer flank of the car & inward normal
      state.wallContactX = state.x + bs.rx * sign * 0.98 + newFx * 0.45;
      state.wallContactY = state.y + 0.28;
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
        if (impactStrength > maxImpact) {
          maxImpact = impactStrength;
          state.lastImpactSpeedKmh = Math.round(effectiveCrashKmh);
        }

        // Restitution bounce off Armco/Tecpro barrier + tangential wall scrape friction
        const restitution = 0.36;
        const newVN = -vDotN * restitution;
        const wallFriction = Math.max(0.68, 0.91 - impactStrength * 0.22);
        const newVT = vDotT * wallFriction;
        state.vx = bs.tx * newVT + bs.rx * newVN;
        state.vz = bs.tz * newVT + bs.rz * newVN;

        // Angular yaw impulse from barrier impact + alignment along barrier
        const trackHeading = Math.atan2(bs.tx, bs.tz);
        let diff = trackHeading - state.heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;

        // Glancing hit deflects nose along barrier; steep head-on hit imparts dramatic spin jolt
        const impactAngleAbs = Math.abs(Math.sin(diff));
        const spinKick = sign * impactStrength * (impactAngleAbs > 0.55 ? 2.4 : 0.85);
        state.yawRate = state.yawRate * 0.5 + diff * 3.2 - spinKick;
        state.heading += diff * Math.min(0.55, h * 16 + impactStrength * 0.22);
        state.impactJolt = Math.max(state.impactJolt, impactStrength);

        // 200+ km/h terminal crash: wheel(s) shear off the suspension and the car is retired!
        if (!isAi && effectiveCrashKmh >= 200 && normalSpeedMs > 2.2 && !state.retired) {
          const primaryWheel = sign > 0 ? 1 : 0; // 1 = FrontRight, 0 = FrontLeft
          state.detachedWheels[primaryWheel] = true;
          state.wheelJustDetached |= 1 << primaryWheel;
          if (normalSpeedMs > 12 || impactAngleAbs > 0.42) {
            const secondWheel = sign > 0 ? 0 : 1;
            state.detachedWheels[secondWheel] = true;
            state.wheelJustDetached |= 1 << secondWheel;
          }
          state.retired = true;
          state.damage = 100;
          state.frontWingDamage = 1;
          state.tireHealth = 0;
          state.tireStatus = 'CRITICAL';
          state.yawRate = -sign * (3.4 + impactAngleAbs * 2.2);
          state.impactJolt = 1.0;
          maxImpact = 1.0;
        } else if (normalSpeedMs > 6.0) {
          // Structural & front-wing aero damage on non-terminal barrier crashes (> 6 m/s normal impact)
          const dmgGain = ((normalSpeedMs - 6.0) / 26) * (10 + impactAngleAbs * 14);
          state.damage = Math.min(100, state.damage + dmgGain);
          if (impactAngleAbs > 0.28) {
            state.frontWingDamage = Math.min(
              1,
              state.frontWingDamage + ((normalSpeedMs - 6.0) / 22) * 0.45
            );
          }
          state.tireHealth = Math.max(0, state.tireHealth - impactStrength * 1.4);
        }
      }
    }

    const newSegFrac = wrapU(
      (barrierIdx + ((state.x - bs.x) * bs.tx + (state.z - bs.z) * bs.tz) / Math.max(1, segLen)) /
        nSeg
    );
    const elevSample = sampleAt(newSegFrac, track);
    state.y = elevSample.y;
    state.u = newSegFrac;
    state.lateralOffset = Math.max(-wallLimit, Math.min(wallLimit, lat));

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

  // Update tire wear based on lap count & surface type
  if (!state.retired) {
    state.tireHealth = computeTireWearStep(
      state.tireHealth,
      state.surface,
      currentLap,
      state.speedMs,
      state.slipRatio,
      state.tireCompound,
      dt
    );
    state.tireStatus = getTireHealthStatus(state.tireHealth);
  }

  // Carbon brake disc glow buildup under heavy high-speed braking
  const brakeHeatInput =
    brake > 0.18 && state.speedMs > 12
      ? brake * Math.min(1.4, state.speedMs / 55) * dt * 2.8
      : 0;
  const brakeAirCool = (0.35 + Math.abs(state.speedMs) / 70) * dt * 0.95;
  state.brakeGlow = Math.max(0, Math.min(1, state.brakeGlow + brakeHeatInput - brakeAirCool));

  // Ground-effect plank bottoming intensity (triggers titanium skid sparks — continuous when wheel is detached!)
  const highSpeedComp = Math.max(0, (Math.abs(state.speedMs) - 64) / 26);
  const kerbBumpSpark =
    state.surface === 'kerb' && Math.abs(state.speedMs) > 34 ? 0.58 : 0;
  const detachedScrape = state.retired && state.totalSpeedMs > 2.5 ? 1.0 : 0;
  state.bottoming = Math.min(1, Math.max(highSpeedComp, kerbBumpSpark, detachedScrape));

  const targetVisSteer = (-state.steerFiltered * 0.34) / (1 + Math.abs(state.speedMs) / 55);
  state.steerAngle += (targetVisSteer - state.steerAngle) * Math.min(1, dt * 16);

  const gearInfo = computeGearAndRpm(state.speedMs, throttle, spec.maxSpeedMs);
  state.gear = state.retired ? 0 : gearInfo.gear;
  state.rpmNorm = state.retired ? Math.max(0, state.rpmNorm - dt * 1.8) : gearInfo.rpmNorm;
}
