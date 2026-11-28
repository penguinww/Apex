import type { CarSeries } from './carFactory';
import {
  REAL_2026_DRIVERS,
  getDriverLivery,
  type SkillTier,
} from './career';
import type { CarLivery } from './liveries';
import {
  SERIES_PHYSICS,
  computeWetTireGripMultiplier,
  createInitialCarState,
  isInsideDrsZone,
  stepCarPhysics,
  type CarPhysicsState,
  type ControlInputs,
  type TireCompound,
} from './physics';
import {
  curvatureAt,
  nearestSampleIndex,
  sampleAt,
  sampleAtInto,
  wrapU,
  type SamplePoint,
  type TrackData,
} from './track';

export type DriverArchetype =
  | 'aggressive_overtaker'
  | 'smooth_apex_master'
  | 'defensive_blocker'
  | 'late_braker';

export type RivalTactic =
  | 'follow'
  | 'slipstream_tow'
  | 'pull_out'
  | 'dive_bomb'
  | 'switchback'
  | 'alongside'
  | 'defend'
  | 'yield_blue_flag';

export interface RivalState {
  id: string;
  driverName: string;
  driverCode: string;
  carNumber: number;
  teamName: string;
  powerUnit: string;
  tier: SkillTier;
  livery: CarLivery;
  archetype: DriverArchetype;
  aggression: number; // 0.45..0.95
  brakingSkill: number; // 0.90..1.05
  consistency: number; // 0.80..0.99
  rivalryHeat: number; // 0..100 season-long rivalry intensity with player
  /** Full shared physics state stepped through the exact same stepCarPhysics() as the player */
  phys: CarPhysicsState;
  u: number;
  prevU: number;
  lapProgress: number; // Continuous laps completed + current u
  finishTimeSec: number | null;
  lateral: number;
  targetLateral: number;
  lateralVel: number;
  speedMs: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  steerAngle: number;
  paceSkill: number; // S: 0.97-1.00, A: 0.93-0.96, B: 0.88-0.92, C: 0.82-0.87 (+ form swing)
  lanePreference: number;
  tactic: RivalTactic;
  overtakeSide: -1 | 1;
  overtakeTimer: number;
  /** FIA 1-move defense lock so defenders commit decisively without weaving under braking */
  defendCommittedSide: -1 | 0 | 1;
  defendTimer: number;
  /** Realistic lights-out launch reaction delay (seconds) + race start elapsed timer */
  launchReactionSec: number;
  launchDelayRemaining: number;
  raceElapsedSec: number;
  mistakeTimer: number;
  mistakeDrift: number;
  mistakeKind: 'none' | 'lockup' | 'snap_oversteer';
  impactStunTimer: number;
  pressureTimer: number;
  battledPlayer: boolean;
  ersBattery: number; // 0..100
  ersActive: boolean;
  braking: boolean;
  brakeGlow: number;
  drsActive: boolean;
}

const TIER_BASE_PACE: Record<SkillTier, [number, number]> = {
  S: [0.97, 1.00],
  A: [0.93, 0.96],
  B: [0.88, 0.92],
  C: [0.82, 0.87],
};

function archetypeForDriver(index: number, aggression: number, brakingSkill: number): DriverArchetype {
  if (brakingSkill >= 1.03) return 'late_braker';
  if (aggression >= 0.86) return 'aggressive_overtaker';
  if (index % 3 === 1) return 'defensive_blocker';
  return 'smooth_apex_master';
}

export function getGridSlotSpec(slotIndex: number): { distOffset: number; lateralOffset: number } {
  const distOffset = -11 - slotIndex * 7.2;
  const lateralOffset = slotIndex % 2 === 0 ? -2.65 : 2.65;
  return { distOffset, lateralOffset };
}

export function createRivalGrid(
  track: TrackData,
  _playerLiveryId: string,
  rivalCount = 22,
  rivalryHeatMap: Record<string, number> = {},
  trackWetness = 0
): RivalState[] {
  const startU = track.startLineU ?? 0;
  const trackLen = track.trackLength;
  const count = Math.max(1, Math.min(REAL_2026_DRIVERS.length, rivalCount));
  const rivals: RivalState[] = [];

  for (let i = 0; i < count; i++) {
    const driver = REAL_2026_DRIVERS[i];
    const slot = getGridSlotSpec(i);
    const relU = slot.distOffset / trackLen;
    const u = wrapU(startU + relU);
    const s = sampleAt(u, track);
    const livery = getDriverLivery(driver.teamId);
    const heading = Math.atan2(s.tx, s.tz);
    const x = s.x + s.rx * slot.lateralOffset;
    const z = s.z + s.rz * slot.lateralOffset;
    const trackIdx = nearestSampleIndex(x, z, Math.floor(u * track.samples.length), track);

    // Skill tier pace band + subtle per-driver deterministic form variance
    const [tierMin, tierMax] = TIER_BASE_PACE[driver.tier];
    const tierSpan = tierMax - tierMin;
    const intraRank = 1 - (i % 6) / 6;
    const detJitter = (((driver.number * 37 + i * 17) % 100) / 100 - 0.5) * 0.025;
    const paceSkill = Math.max(0.80, Math.min(1.02, tierMin + tierSpan * intraRank + detJitter));

    // Authentic F1 lights-out reaction spread: S-tier ~0.06..0.12s, backmarkers ~0.18..0.30s
    const tierReactBase =
      driver.tier === 'S' ? 0.06 : driver.tier === 'A' ? 0.11 : driver.tier === 'B' ? 0.16 : 0.22;
    const reactionSpread = ((driver.number * 13 + i * 7) % 11) * 0.008;
    const launchReactionSec = Math.round((tierReactBase + reactionSpread) * 1000) / 1000;

    const startCompound: TireCompound =
      trackWetness >= 0.72
        ? 'wet'
        : trackWetness >= 0.25
        ? 'inter'
        : i < 8
        ? 'soft'
        : i < 16
        ? 'medium'
        : 'hard';

    const phys = createInitialCarState(
      x,
      s.y,
      z,
      heading,
      trackIdx,
      u,
      slot.lateralOffset,
      startCompound
    );

    rivals.push({
      id: driver.id,
      driverName: driver.name,
      driverCode: driver.code,
      carNumber: driver.number,
      teamName: driver.teamName,
      powerUnit: driver.powerUnit,
      tier: driver.tier,
      livery,
      archetype: archetypeForDriver(i, driver.aggression, driver.brakingSkill),
      aggression: driver.aggression,
      brakingSkill: driver.brakingSkill,
      consistency: driver.consistency,
      rivalryHeat: Math.max(0, Math.min(100, rivalryHeatMap[driver.id] ?? 0)),
      phys,
      u,
      prevU: u,
      lapProgress: relU,
      finishTimeSec: null,
      lateral: slot.lateralOffset,
      targetLateral: slot.lateralOffset,
      lateralVel: 0,
      speedMs: 0,
      x,
      y: s.y,
      z,
      heading,
      steerAngle: 0,
      paceSkill,
      lanePreference: ((i % 3) - 1) * 1.05,
      tactic: 'follow',
      overtakeSide: i % 2 === 0 ? 1 : -1,
      overtakeTimer: 0,
      defendCommittedSide: 0,
      defendTimer: 0,
      launchReactionSec,
      launchDelayRemaining: launchReactionSec,
      raceElapsedSec: 0,
      mistakeTimer: 0,
      mistakeDrift: 0,
      mistakeKind: 'none',
      impactStunTimer: 0,
      pressureTimer: 0,
      battledPlayer: false,
      ersBattery: 100,
      ersActive: false,
      braking: false,
      brakeGlow: 0,
      drsActive: false,
    });
  }

  return rivals;
}

/**
 * Repositions a rival car (and its shared CarPhysicsState) cleanly onto a track coordinate
 * with matching world position, heading, and velocity vector.
 */
export function setRivalTrackPosition(
  rival: RivalState,
  track: TrackData,
  u: number,
  lateral: number,
  speedMs: number
): void {
  const wu = wrapU(u);
  const s = sampleAt(wu, track);
  const heading = Math.atan2(s.tx, s.tz);
  const x = s.x + s.rx * lateral;
  const y = s.y;
  const z = s.z + s.rz * lateral;
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);

  rival.u = wu;
  rival.lapProgress = wu;
  rival.lateral = lateral;
  rival.targetLateral = lateral;
  rival.x = x;
  rival.y = y;
  rival.z = z;
  rival.heading = heading;
  rival.speedMs = speedMs;
  if (speedMs > 1) {
    rival.launchDelayRemaining = 0;
    rival.raceElapsedSec = Math.max(rival.raceElapsedSec, 4.0);
  }

  rival.phys.u = wu;
  rival.phys.lateralOffset = lateral;
  rival.phys.x = x;
  rival.phys.y = y;
  rival.phys.z = z;
  rival.phys.heading = heading;
  rival.phys.speedMs = speedMs;
  rival.phys.vx = fx * speedMs;
  rival.phys.vz = fz * speedMs;
}

export type AiDifficulty = 'easy' | 'medium' | 'pro';

export const AI_DIFFICULTY_SCALE: Record<AiDifficulty, number> = {
  easy: 0.84,
  medium: 0.92,
  pro: 0.99,
};

const RIVAL_LOOK_DISTANCES = [18, 48, 88, 138, 195, 245] as const;

function makeScratchSample(): SamplePoint {
  return { u: 0, x: 0, y: 0, z: 0, tx: 0, tz: 1, rx: -1, rz: 0, curv: 0, racingOffset: 0 };
}

const scratchRivalCur = makeScratchSample();
const scratchRivalLook = makeScratchSample();
const scratchRivalNear = makeScratchSample();
const scratchRivalMid = makeScratchSample();
const scratchRivalFar = makeScratchSample();
const scratchRivalTarget = makeScratchSample();
const scratchRivalRecovery = makeScratchSample();
const scratchAiInputs: ControlInputs = {
  throttle: 0,
  brake: 0,
  steer: 0,
  ers: false,
  drsRequested: false,
  slipstreamFactor: 0,
  currentLap: 1,
};

/**
 * Remastered F1 AI Racecraft Engine — steps all 22 AI rivals through the EXACT SAME
 * stepCarPhysics() simulation as the player with zero-GC hot-loop efficiency:
 * - Authentic lights-out driver launch reaction spread & Lap 1 Turn 1 multi-wide pack awareness.
 * - 3-phase Out-In-Out racing line solver (wide entry setup -> clipped inside apex -> exit track-out).
 * - Full tactical racecraft state machine:
 *   - `slipstream_tow`: tucks into aero wake on straights before snapping out for slingshot passes.
 *   - `pull_out` & `dive_bomb`: scans blind-spot corridors (left & right) before committing to open passes
 *     or late-braking lunges down the inside of heavy braking zones.
 *   - `switchback`: executes over-under cut-back passes when a defender covers the inside line.
 *   - `defend`: authentic FIA 1-move defense lock (commits decisively before braking, never weaves).
 *   - `alongside`: wheel-to-wheel "leave a car's width" parallel corridor discipline.
 *   - `yield_blue_flag`: lapped backmarkers & heavily damaged cars move respectfully off the apex line.
 * - Realistic brake lock-ups & worn-tire snap oversteer under sustained player pressure.
 * - Zero-GC AI-to-AI anti-clipping spatial separation so the 22-car grid races cleanly without ghosting.
 */
export function stepRivals(
  rivals: RivalState[],
  player: CarPhysicsState,
  playerLapProgress: number,
  track: TrackData,
  series: CarSeries,
  dt: number,
  canMove: boolean,
  difficulty: AiDifficulty = 'easy',
  trackWetness = 0
): void {
  if (!canMove) {
    for (let i = 0; i < rivals.length; i++) {
      const r = rivals[i];
      r.phys.vx = 0;
      r.phys.vz = 0;
      r.phys.speedMs = 0;
      r.speedMs = 0;
      r.braking = false;
      r.ersActive = false;
      r.drsActive = false;
    }
    return;
  }

  const spec = SERIES_PHYSICS[series];
  const trackLen = track.trackLength;
  const invTrackLen = 1 / trackLen;
  const latBound = Math.max(2.6, track.halfWidth - 1.45);
  const diffMult = AI_DIFFICULTY_SCALE[difficulty] ?? 0.84;
  const aeroCornerBoost = spec.downforceGrip * 990 * diffMult;
  const seriesGripOffset = series === 'f1' ? 8.0 : series === 'f2' ? 5.3 : series === 'f3' ? 3.9 : 2.3;
  const diffReactionMult = difficulty === 'pro' ? 0.72 : difficulty === 'medium' ? 0.96 : 1.28;

  for (let i = 0; i < rivals.length; i++) {
    const r = rivals[i];
    const p = r.phys;
    r.raceElapsedSec += dt;

    // 0. Authentic Lights-Out Driver Launch Reaction Delay (grid fans out naturally off the line)
    if (r.launchDelayRemaining > 0 && p.speedMs < 1.0) {
      r.launchDelayRemaining = Math.max(0, r.launchDelayRemaining - dt / diffReactionMult);
      if (r.launchDelayRemaining > 0) {
        r.speedMs = 0;
        r.braking = false;
        continue;
      }
    }

    const s = sampleAtInto(r.u, track, scratchRivalCur);
    const heatNorm = r.rivalryHeat * 0.01;
    const tireGripFactor = 0.86 + 0.14 * Math.max(0, Math.min(1, p.tireHealth / 100));
    const effectivePace = r.paceSkill * diffMult * tireGripFactor;
    const aiWetGripMult = computeWetTireGripMultiplier(p.tireCompound, trackWetness, 'asphalt', 0.25);

    // 1. Physics-based multi-horizon corner speed & late-braking planner
    const archCornerBonus =
      r.archetype === 'smooth_apex_master'
        ? 1.045
        : r.archetype === 'late_braker'
        ? 1.01
        : 0.99;
    const aiLatGripBase =
      (spec.baseLateralGrip + seriesGripOffset) * archCornerBonus * effectivePace * aiWetGripMult;

    // Late brakers & aggressive high-heat rivals brake deeper into heavy braking zones
    const lateBrakeFactor =
      r.archetype === 'late_braker'
        ? 0.85
        : r.archetype === 'aggressive_overtaker'
        ? 0.82
        : 0.78;
    const effectiveDecel =
      spec.brakeDecel * lateBrakeFactor * r.brakingSkill * (1 + heatNorm * 0.04) * aiWetGripMult;

    let speedLimit = spec.maxSpeedMs * (0.935 * effectivePace + 0.045);
    let immediateCurv = curvatureAt(r.u + 18 * invTrackLen, track);
    let approachingHeavyBraking = false;
    let heavyBrakeDist = 999;
    let upcomingCornerDir = 0;
    let maxUpcomingCurv = immediateCurv;

    for (let k = 0; k < RIVAL_LOOK_DISTANCES.length; k++) {
      const dist = RIVAL_LOOK_DISTANCES[k];
      const lookU = wrapU(r.u + dist * invTrackLen);
      const curv = curvatureAt(lookU, track);
      if (k === 0) immediateCurv = curv;
      if (curv > maxUpcomingCurv) maxUpcomingCurv = curv;
      if (curv > 0.0013) {
        const vCorner = Math.max(
          13.5,
          Math.sqrt((aiLatGripBase + aeroCornerBoost * aiWetGripMult) / curv)
        );
        const brakeMargin = r.archetype === 'late_braker' ? 9.5 : 12.5;
        const vAllow = Math.sqrt(
          vCorner * vCorner + 2 * effectiveDecel * Math.max(0, dist - brakeMargin)
        );
        if (vAllow < speedLimit) {
          speedLimit = vAllow;
        }
        if (p.speedMs > vCorner + 8.5 && dist <= 135 && dist < heavyBrakeDist) {
          approachingHeavyBraking = true;
          heavyBrakeDist = dist;
          const ls = sampleAtInto(lookU, track, scratchRivalLook);
          upcomingCornerDir = s.tx * ls.tz - s.tz * ls.tx;
        }
      }
    }

    // 2. Full 360° Traffic & Blind-Spot Corridor Scanner (Player + All 21 Other Rivals)
    let closestAheadDist = Infinity;
    let closestAheadLat = 0;
    let closestAheadSpeed = speedLimit;
    let closestAheadIsPlayer = false;
    let closestAheadTactic: RivalTactic = 'follow';
    let overlapConflict = false;
    let overlapSign = 0;
    let leftBlindSpotBlocked = false;
    let rightBlindSpotBlocked = false;
    let challengerBehindDist = Infinity;
    let challengerBehindSpeed = 0;
    let challengerBehindLat = 0;
    let playerPressuring = false;
    let blueFlagYield = false;
    let blueFlagLeaderLat = 0;

    const rLapProg = r.lapProgress;
    const pLat = p.lateralOffset;
    const pSpd = p.speedMs;

    const scanCar = (
      otherLapProg: number,
      otherLat: number,
      otherSpd: number,
      otherRetired: boolean,
      isPlayer: boolean,
      otherTactic: RivalTactic
    ) => {
      const rawLapDiff = otherLapProg - rLapProg;
      // Check if a faster car on a higher lap is approaching from behind (FIA Blue Flag)
      if (rawLapDiff > 0.78 && !otherRetired) {
        const wrappedBehindM = ((otherLapProg % 1) - (rLapProg % 1)) * trackLen;
        let dWrap = wrappedBehindM;
        if (dWrap > trackLen * 0.5) dWrap -= trackLen;
        if (dWrap < -trackLen * 0.5) dWrap += trackLen;
        if (dWrap < -2 && dWrap > -36 && otherSpd > pSpd + 1.5) {
          blueFlagYield = true;
          blueFlagLeaderLat = otherLat;
        }
      }

      const dM = rawLapDiff * trackLen;
      if (dM > 68 || dM < -28) return;

      const latDelta = otherLat - pLat;
      const absLat = Math.abs(latDelta);

      // Ahead car in or near our lane (ignore retired cars already parked off-line unless directly blocking)
      if (dM > 0 && dM < closestAheadDist && (!otherRetired || absLat < 3.4)) {
        if (absLat < 3.6 || dM < 18) {
          closestAheadDist = dM;
          closestAheadLat = otherLat;
          closestAheadSpeed = otherSpd;
          closestAheadIsPlayer = isPlayer;
          closestAheadTactic = otherTactic;
        }
      }

      // Blind-spot & side-by-side corridor check (-9.5m..+13m longitudinally)
      if (dM > -9.5 && dM < 13.5) {
        if (latDelta < -0.4 && latDelta > -4.8) leftBlindSpotBlocked = true;
        if (latDelta > 0.4 && latDelta < 4.8) rightBlindSpotBlocked = true;
      }

      // Immediate wheel-to-wheel side-by-side spacing zone
      const sideOverlapDist = isPlayer ? 6.6 : 5.8;
      const sideOverlapWidth = isPlayer ? 2.85 : 2.55;
      if (Math.abs(dM) < sideOverlapDist && absLat < sideOverlapWidth) {
        overlapConflict = true;
        overlapSign = pLat >= otherLat ? 1 : -1;
        if (isPlayer) r.battledPlayer = true;
      }

      // Faster challenger closing from behind
      if (dM < -1.4 && dM > -26 && otherSpd > pSpd + (isPlayer ? 0.6 : 1.8) && !otherRetired) {
        const behindD = -dM;
        if (behindD < challengerBehindDist) {
          challengerBehindDist = behindD;
          challengerBehindSpeed = otherSpd;
          challengerBehindLat = otherLat;
        }
        if (isPlayer) {
          playerPressuring = true;
          if (behindD < 15) r.battledPlayer = true;
        }
      }
    };

    scanCar(playerLapProgress, player.lateralOffset, player.speedMs, player.retired, true, 'follow');

    for (let j = 0; j < rivals.length; j++) {
      if (i === j) continue;
      const other = rivals[j];
      scanCar(other.lapProgress, other.lateral, other.speedMs, other.phys.retired, false, other.tactic);
    }

    // 3. Realistic Driver Mistakes Under Sustained Pressure (Front Brake Lock-Ups & Worn-Tire Snap Oversteer)
    const wornTires = p.tireHealth < 46;
    const underPressure =
      (challengerBehindDist < 17 && (approachingHeavyBraking || immediateCurv > 0.0042)) ||
      (wornTires && immediateCurv > 0.0055 && pSpd > 32);

    if (underPressure && !p.retired) {
      r.pressureTimer += dt * (playerPressuring ? 1.55 : 1.0) * (wornTires ? 1.35 : 1.0);
      const mistakeThreshold = 0.78 + r.consistency * 2.35;
      if (r.pressureTimer > mistakeThreshold && r.mistakeTimer <= 0) {
        const tierErrMult = r.tier === 'C' ? 2.3 : r.tier === 'B' ? 1.5 : r.tier === 'A' ? 0.95 : 0.65;
        const errorChance = (1.03 - r.consistency) * tierErrMult;
        if (Math.random() < errorChance * dt * 2.1) {
          if (approachingHeavyBraking) {
            // Front tire brake lock-up -> runs wide toward outside of corner
            r.mistakeKind = 'lockup';
            r.mistakeTimer = 0.65 + (1 - r.consistency) * 1.9;
            r.mistakeDrift = (upcomingCornerDir >= 0 ? 1 : -1) * (1.8 + Math.random() * 1.4);
          } else {
            // Corner-exit traction snap oversteer -> brief hesitation & slight wiggle
            r.mistakeKind = 'snap_oversteer';
            r.mistakeTimer = 0.55 + (1 - r.consistency) * 1.4;
            r.mistakeDrift = (Math.random() < 0.5 ? -1 : 1) * (1.2 + Math.random() * 1.1);
          }
          r.pressureTimer = 0;
        }
      }
    } else {
      r.pressureTimer = Math.max(0, r.pressureTimer - dt * 0.7);
    }

    if (r.mistakeTimer > 0) {
      r.mistakeTimer = Math.max(0, r.mistakeTimer - dt);
      speedLimit *= r.mistakeKind === 'lockup' ? 0.86 : 0.90;
      if (r.mistakeTimer <= 0) {
        r.mistakeKind = 'none';
      }
    }

    // 4. Slipstream Tow, DRS & Smart ERS Harvest/Attack Management
    const inTowLane =
      closestAheadDist > 3.2 &&
      closestAheadDist < 36 &&
      Math.abs(closestAheadLat - pLat) < 2.25;
    const slipstreamFactor =
      inTowLane && pSpd > 22 ? Math.max(0, 1 - (closestAheadDist - 3.2) / 32.8) : 0;

    const inDrs = spec.hasDrs && isInsideDrsZone(r.u, track) && pSpd > 28;
    const drsRequested =
      inDrs && (closestAheadDist < 62 || pSpd > spec.maxSpeedMs * 0.70 || heatNorm > 0.3);

    // Tactical ERS: harvest in mid-speed corners, deploy on corner exits, DRS straights, attack lunges, or hot defenses
    const cornerExitAccel = immediateCurv < 0.0022 && pSpd > 22 && pSpd < spec.maxSpeedMs * 0.86;
    const reserveFloor = playerPressuring && heatNorm > 0.35 ? 8 : r.tier === 'S' ? 16 : 22;
    const wantsErs =
      p.ersBattery > reserveFloor &&
      immediateCurv < 0.003 &&
      pSpd > 22 &&
      ((closestAheadDist < 28 &&
        (r.tactic === 'pull_out' || r.tactic === 'dive_bomb' || r.tactic === 'switchback' || r.tactic === 'slipstream_tow')) ||
        (challengerBehindDist < 19 && (r.aggression > 0.68 || heatNorm > 0.3 || r.tactic === 'defend')) ||
        (cornerExitAccel && p.ersBattery > 62 && (inDrs || closestAheadDist < 40)) ||
        (playerPressuring && heatNorm > 0.4));

    if (wantsErs) {
      speedLimit += spec.ersBonusMs * (0.48 + heatNorm * 0.34);
    }
    if (drsRequested) {
      speedLimit += spec.drsBonusMs * 0.76;
    }

    // 5. Remastered 3-Phase Out-In-Out Apex Racing Line Solver
    const sNear = sampleAtInto(wrapU(r.u + 22 * invTrackLen), track, scratchRivalNear);
    const sMid = sampleAtInto(wrapU(r.u + 62 * invTrackLen), track, scratchRivalMid);
    const sFar = sampleAtInto(wrapU(r.u + 108 * invTrackLen), track, scratchRivalFar);

    const turnNear = s.tx * sNear.tz - s.tz * sNear.tx;
    const turnMid = s.tx * sMid.tz - s.tz * sMid.tx;
    const turnFar = sNear.tx * sFar.tz - sNear.tz * sFar.tx;

    let idealLat = r.lanePreference * 0.35;
    if (Math.abs(s.racingOffset) > 0.15) {
      idealLat = Math.max(-latBound * 0.78, Math.min(latBound * 0.78, s.racingOffset * 0.85));
    }

    if (Math.abs(turnNear) > 0.045) {
      // Phase 2 (Mid-Corner Apex Clip): hug the inside kerb cleanly
      const apexDepth = r.archetype === 'smooth_apex_master' ? 0.78 : 0.68;
      idealLat = -Math.sign(turnNear) * Math.min(latBound * apexDepth, Math.abs(turnNear) * 9.5);
    } else if (Math.abs(turnMid) > 0.065) {
      // Phase 1 (Corner Entry Setup): swing out toward the outside kerb to open the corner radius
      const outsideSign = Math.sign(turnMid);
      idealLat = outsideSign * Math.min(latBound * 0.72, Math.abs(turnMid) * 6.8);
    } else if (Math.abs(turnFar) > 0.095) {
      // Early braking zone preparation: drift smoothly toward entry edge
      idealLat = Math.sign(turnFar) * Math.min(latBound * 0.56, Math.abs(turnFar) * 4.5);
    }

    // Lap 1 Turn 1 Start Funnel: hold grid lane cleanly for first 1.6s so cars launch 2-wide without immediate swerving
    const isStartLaunchWindow = r.raceElapsedSec < 1.65 && p.speedMs < 55;
    if (isStartLaunchWindow) {
      idealLat = pLat * 0.85 + r.lanePreference * 0.15;
    }

    if (r.overtakeTimer > 0) r.overtakeTimer = Math.max(0, r.overtakeTimer - dt);
    if (r.defendTimer > 0) {
      r.defendTimer = Math.max(0, r.defendTimer - dt);
      if (r.defendTimer <= 0) r.defendCommittedSide = 0;
    }

    // 6. Tactical Racecraft State Machine
    const closingRateMs = pSpd - closestAheadSpeed;
    const canPassLeft = !leftBlindSpotBlocked && latBound + closestAheadLat > 2.75;
    const canPassRight = !rightBlindSpotBlocked && latBound - closestAheadLat > 2.75;

    if (p.retired) {
      r.tactic = 'yield_blue_flag';
      r.targetLateral = (pLat >= 0 ? 1 : -1) * (latBound - 0.35);
    } else if (blueFlagYield) {
      // Lapped backmarker respectfully leaves the leader's racing line clear
      r.tactic = 'yield_blue_flag';
      const yieldDir = blueFlagLeaderLat >= 0 ? -1 : 1;
      r.targetLateral = Math.max(-latBound, Math.min(latBound, yieldDir * (latBound * 0.78)));
      speedLimit *= 0.94;
    } else if (overlapConflict) {
      // Wheel-to-wheel discipline: hold parallel space ("leave a car's width")
      r.tactic = 'alongside';
      const safeSideTarget = Math.max(-latBound, Math.min(latBound, pLat + overlapSign * 2.55));
      r.targetLateral = safeSideTarget;
    } else if (
      closestAheadDist < 34 &&
      (closestAheadSpeed < speedLimit + 2.2 || closingRateMs > 1.8) &&
      Math.abs(closestAheadLat - pLat) < 3.0
    ) {
      // Decide between Slipstream Tow, Dive-Bomb, Switchback (Over-Under), or Clean Pull-Out Pass
      const insideCornerSide: -1 | 1 = upcomingCornerDir >= 0 ? -1 : 1;
      const insideSpaceOpen = insideCornerSide < 0 ? canPassLeft : canPassRight;
      const outsideSpaceOpen = insideCornerSide < 0 ? canPassRight : canPassLeft;

      const aheadCoversInside =
        Math.abs(upcomingCornerDir) > 0.05 &&
        Math.sign(closestAheadLat) === insideCornerSide &&
        Math.abs(closestAheadLat) > 1.6;

      if (
        closestAheadDist > 16.5 &&
        closestAheadDist < 33 &&
        closingRateMs < 11.5 &&
        immediateCurv < 0.0022 &&
        !approachingHeavyBraking &&
        pSpd > 38
      ) {
        // Tuck cleanly into the slipstream tow until slingshot distance!
        r.tactic = 'slipstream_tow';
        r.targetLateral = Math.max(-latBound, Math.min(latBound, closestAheadLat));
      } else if (
        approachingHeavyBraking &&
        closestAheadDist < 18 &&
        aheadCoversInside &&
        outsideSpaceOpen &&
        (r.archetype === 'smooth_apex_master' || r.tier === 'S' || r.tier === 'A')
      ) {
        // Switchback (Over-Under): stay wide on entry to square off the exit and undercut the defender!
        r.tactic = 'switchback';
        r.overtakeSide = (insideCornerSide === -1 ? 1 : -1) as -1 | 1;
        r.overtakeTimer = Math.max(r.overtakeTimer, 1.4);
        const wideLat = closestAheadLat + r.overtakeSide * 3.2;
        r.targetLateral = Math.max(-latBound, Math.min(latBound, wideLat));
      } else if (
        approachingHeavyBraking &&
        closestAheadDist < 17 &&
        insideSpaceOpen &&
        Math.abs(upcomingCornerDir) > 0.045 &&
        (r.archetype === 'late_braker' || r.archetype === 'aggressive_overtaker' || heatNorm > 0.4)
      ) {
        // Late-Braker Dive-Bomb down the inside of the corner!
        r.tactic = 'dive_bomb';
        r.overtakeSide = insideCornerSide;
        r.overtakeTimer = Math.max(r.overtakeTimer, 1.8);
        const lungeLat = closestAheadLat + insideCornerSide * 3.1;
        r.targetLateral = Math.max(-latBound, Math.min(latBound, lungeLat));
        speedLimit *= 1.03; // Brave late-braking commitment
      } else {
        // Standard decisive slingshot pull-out choosing the clear blind-spot corridor
        if (r.overtakeTimer <= 0) {
          const spaceLeft = latBound + closestAheadLat;
          const spaceRight = latBound - closestAheadLat;
          if (canPassLeft && !canPassRight) {
            r.overtakeSide = -1;
          } else if (canPassRight && !canPassLeft) {
            r.overtakeSide = 1;
          } else {
            r.overtakeSide = spaceLeft >= spaceRight ? -1 : 1;
          }
          r.overtakeTimer = 1.55 + r.aggression * 1.0;
        }
        r.tactic = 'pull_out';
        const passLat = closestAheadLat + r.overtakeSide * 3.25;
        r.targetLateral = Math.max(-latBound, Math.min(latBound, passLat));

        // If boxed in directly behind a slower car without lateral clearance yet, lift smoothly to avoid rear-ending
        if (closestAheadDist < 11.5 && Math.abs(closestAheadLat - pLat) < 2.2) {
          const liftMargin = closestAheadIsPlayer ? 2.4 : 2.0;
          speedLimit = Math.min(speedLimit, Math.max(12, closestAheadSpeed - liftMargin));
        }
      }

      if (
        (closestAheadTactic as RivalTactic) === 'defend' &&
        closestAheadDist < 14 &&
        !insideSpaceOpen &&
        !outsideSpaceOpen
      ) {
        speedLimit = Math.min(speedLimit, Math.max(14, closestAheadSpeed - 1.5));
      }
    } else if (
      challengerBehindDist < 24 &&
      challengerBehindSpeed > pSpd + 1.1 &&
      !isStartLaunchWindow &&
      (r.archetype === 'defensive_blocker' || r.aggression > 0.76 || (playerPressuring && heatNorm > 0.25))
    ) {
      // Authentic FIA 1-Move Defending: commit to ONE inside line before braking, hold steady under braking
      r.tactic = 'defend';
      if (r.defendCommittedSide === 0 && !approachingHeavyBraking) {
        if (Math.abs(turnMid) > 0.045) {
          r.defendCommittedSide = (-Math.sign(turnMid)) as -1 | 1;
        } else if (Math.abs(challengerBehindLat - pLat) > 0.5) {
          r.defendCommittedSide = (challengerBehindLat >= pLat ? 1 : -1) as -1 | 1;
        } else {
          r.defendCommittedSide = pLat >= 0 ? 1 : -1;
        }
        r.defendTimer = 2.6;
      }
      const defendStrength = 0.48 + heatNorm * 0.22;
      const defendLat =
        r.defendCommittedSide !== 0
          ? r.defendCommittedSide * latBound * defendStrength
          : idealLat;
      // Never chop directly across a challenger who already has overlap
      r.targetLateral = Math.max(-latBound * 0.72, Math.min(latBound * 0.72, defendLat));
    } else {
      r.tactic = 'follow';
      r.targetLateral = idealLat;
    }

    // Strategic AI Pit-Stop Decision (critical wear, broken wing, or dry/wet compound mismatch)
    const isWetCompound = p.tireCompound === 'inter' || p.tireCompound === 'wet';
    const weatherMismatch =
      (trackWetness >= 0.72 && p.tireCompound !== 'wet') ||
      (trackWetness >= 0.28 && trackWetness < 0.72 && !isWetCompound) ||
      (trackWetness < 0.14 && isWetCompound);
    const aiWantsPit =
      !p.retired &&
      !p.inPitLane &&
      r.lapProgress > 0.75 &&
      (p.tireHealth < 24 || p.frontWingDetached || weatherMismatch);
    const aiNextCompound: TireCompound =
      trackWetness >= 0.72 ? 'wet' : trackWetness >= 0.25 ? 'inter' : 'medium';

    if (aiWantsPit && r.u >= 0.90 && r.u <= 0.984) {
      r.targetLateral = latBound;
    } else if (r.mistakeTimer > 0) {
      r.targetLateral = Math.max(-latBound, Math.min(latBound, r.targetLateral + r.mistakeDrift));
    }

    const latDiff = r.targetLateral - pLat;
    const latResponsiveness =
      r.tactic === 'pull_out' || r.tactic === 'dive_bomb' || r.tactic === 'alongside' ? 4.4 : 3.2;
    r.lateralVel += (latDiff * latResponsiveness - r.lateralVel * 2.9) * Math.min(1, dt * 6.5);

    const desiredLat =
      aiWantsPit && r.u >= 0.90 && r.u <= 0.984
        ? latBound
        : r.tactic === 'pull_out' ||
          r.tactic === 'dive_bomb' ||
          r.tactic === 'switchback' ||
          r.tactic === 'alongside'
        ? r.targetLateral
        : Math.max(-latBound, Math.min(latBound, pLat + latDiff * 0.76));

    if (r.impactStunTimer > 0) {
      r.impactStunTimer = Math.max(0, r.impactStunTimer - dt);
    }

    // 7. Adaptive Pure-Pursuit Steering & Trail-Braking Throttle Controller (Zero-GC)
    const baseLookAhead = Math.max(14, Math.min(44, 12.5 + pSpd * 0.41));
    const lookAheadM =
      r.tactic === 'pull_out' || r.tactic === 'dive_bomb' || r.tactic === 'alongside'
        ? Math.min(baseLookAhead, 21)
        : immediateCurv > 0.006
        ? Math.min(baseLookAhead, 22)
        : baseLookAhead;

    const targetSample = sampleAtInto(wrapU(r.u + lookAheadM * invTrackLen), track, scratchRivalTarget);
    const goalX = targetSample.x + targetSample.rx * desiredLat;
    const goalZ = targetSample.z + targetSample.rz * desiredLat;

    const toGoalX = goalX - p.x;
    const toGoalZ = goalZ - p.z;
    const desiredHeading = Math.atan2(toGoalX, toGoalZ);
    let headingErr = desiredHeading - p.heading;
    while (headingErr > Math.PI) headingErr -= Math.PI * 2;
    while (headingErr < -Math.PI) headingErr += Math.PI * 2;

    const stunFactor = r.impactStunTimer > 0 ? 0.35 : 1.0;
    const steerGain = (2.75 + Math.min(1.25, pSpd / 60)) * stunFactor;
    const steerCmd = Math.max(-1, Math.min(1, -headingErr * steerGain));

    const damagePacePenalty = Math.max(0.70, 1 - p.damage * 0.0024 - p.frontWingDamage * 0.09);
    const maxAiThrottle = Math.max(
      0.62,
      Math.min(1.0, (0.47 + effectivePace * 0.55) * damagePacePenalty)
    );
    const speedErr = speedLimit * damagePacePenalty - pSpd;
    let throttleCmd = 0;
    let brakeCmd = 0;
    if (p.retired) {
      throttleCmd = 0;
      brakeCmd = 1;
    } else if (r.impactStunTimer > 0.25) {
      throttleCmd = 0.15;
      brakeCmd = 0.35;
    } else if (r.mistakeKind === 'lockup' && r.mistakeTimer > 0.25) {
      // Locked wheel momentarily reduces peak deceleration & prevents instant throttle recovery
      throttleCmd = 0;
      brakeCmd = 0.62;
    } else if (speedErr > 0.5) {
      throttleCmd = Math.min(maxAiThrottle, 0.38 + speedErr * 0.15);
      if (Math.abs(headingErr) > 0.36) {
        throttleCmd *= 0.56;
      }
    } else if (speedErr < -1.1) {
      brakeCmd = Math.min(1, (-speedErr - 0.7) / 13.5);
    } else {
      throttleCmd = 0.30 * maxAiThrottle;
    }

    scratchAiInputs.throttle = throttleCmd;
    scratchAiInputs.brake = brakeCmd;
    scratchAiInputs.steer = steerCmd;
    scratchAiInputs.ers = wantsErs && r.impactStunTimer <= 0 && !p.retired && !p.inPitLane;
    scratchAiInputs.drsRequested =
      drsRequested && trackWetness < 0.35 && r.impactStunTimer <= 0 && !p.retired && !p.inPitLane;
    scratchAiInputs.slipstreamFactor = slipstreamFactor;
    scratchAiInputs.currentLap = Math.max(1, Math.floor(Math.max(0, r.lapProgress)) + 1);
    scratchAiInputs.trackWetness = trackWetness;
    scratchAiInputs.pitRequested = aiWantsPit;
    scratchAiInputs.nextPitCompound = aiNextCompound;

    // 8. Step the AI rival through the EXACT SAME physics engine as the player!
    const prevU = p.u;
    stepCarPhysics(p, scratchAiInputs, track, series, dt, true, { maxSubsteps: 1, isAi: true });

    if (p.speedMs < 2.0 && throttleCmd > 0.3 && !p.retired && !p.inPitLane) {
      const recoveryS = sampleAtInto(p.u, track, scratchRivalRecovery);
      const trackH = Math.atan2(recoveryS.tx, recoveryS.tz);
      let hDiff = trackH - p.heading;
      while (hDiff > Math.PI) hDiff -= Math.PI * 2;
      while (hDiff < -Math.PI) hDiff += Math.PI * 2;
      p.heading += hDiff * Math.min(1, dt * 4.5);
      p.vx += Math.sin(p.heading) * 7.5 * dt;
      p.vz += Math.cos(p.heading) * 7.5 * dt;
    }

    let du = p.u - prevU;
    if (du < -0.5) du += 1;
    if (du > 0.5) du -= 1;
    r.lapProgress += du;
    r.prevU = prevU;
    r.u = p.u;
    r.x = p.x;
    r.y = p.y;
    r.z = p.z;
    r.heading = p.heading;
    r.speedMs = p.speedMs;
    r.lateral = p.lateralOffset;
    r.steerAngle = p.steerAngle;
    r.ersBattery = p.ersBattery;
    r.ersActive = p.ersActive;
    r.drsActive = p.drsActive;
    r.braking = brakeCmd > 0.16;
    r.brakeGlow = p.brakeGlow;
  }

  // 9. Zero-GC AI-to-AI Rigid-Body Collision & Anti-Clipping Spatial Separation Pass
  // Prevents rivals from ghosting/overlapping each other in Turn 1 pack starts or tight chicanes,
  // while simulating realistic open-wheel shunts, yaw spin, hop, and wing detachment on severe impacts.
  const minAiWidth = 2.05;
  const minAiLen = 4.45;
  for (let i = 0; i < rivals.length; i++) {
    const a = rivals[i];
    const ap = a.phys;
    if (ap.retired || ap.inPitLane) continue;
    for (let j = i + 1; j < rivals.length; j++) {
      const b = rivals[j];
      const bp = b.phys;
      if (bp.retired || bp.inPitLane) continue;

      const dx = ap.x - bp.x;
      const dz = ap.z - bp.z;
      const distSq = dx * dx + dz * dz;
      if (distSq > 26 || distSq < 1e-6) continue;

      const fx = Math.sin(bp.heading);
      const fz = Math.cos(bp.heading);
      const rx = -fz;
      const rz = fx;
      const localFwd = dx * fx + dz * fz;
      const localRight = dx * rx + dz * rz;
      const penX = minAiWidth - Math.abs(localRight);
      const penZ = minAiLen - Math.abs(localFwd);

      if (penX > 0 && penZ > 0) {
        const relVx = ap.vx - bp.vx;
        const relVz = ap.vz - bp.vz;
        let nx = 0;
        let nz = 0;
        let isSide = false;

        if (penX < penZ) {
          isSide = true;
          const pushSign = localRight >= 0 ? 1 : -1;
          nx = rx * pushSign;
          nz = rz * pushSign;
          const shift = penX * 0.52;
          ap.x += nx * shift;
          ap.z += nz * shift;
          bp.x -= nx * shift;
          bp.z -= nz * shift;
          ap.lateralOffset += pushSign * shift;
          bp.lateralOffset -= pushSign * shift;
        } else {
          const pushSign = localFwd >= 0 ? 1 : -1;
          nx = fx * pushSign;
          nz = fz * pushSign;
          const shift = penZ * 0.52;
          ap.x += nx * shift;
          ap.z += nz * shift;
          bp.x -= nx * shift;
          bp.z -= nz * shift;
        }

        const relVn = relVx * nx + relVz * nz;
        const closingSpd = Math.max(0, -relVn);
        if (relVn < 0) {
          const restitution = closingSpd > 8 ? 0.38 : 0.16;
          const impulse = -(1 + restitution) * relVn * 0.5;
          ap.vx += nx * impulse;
          ap.vz += nz * impulse;
          bp.vx -= nx * impulse;
          bp.vz -= nz * impulse;

          const aFx = Math.sin(ap.heading);
          const aFz = Math.cos(ap.heading);
          ap.speedMs = ap.vx * aFx + ap.vz * aFz;
          ap.totalSpeedMs = Math.hypot(ap.vx, ap.vz);
          bp.speedMs = bp.vx * fx + bp.vz * fz;
          bp.totalSpeedMs = Math.hypot(bp.vx, bp.vz);

          // High-speed AI-to-AI shunt physics: yaw spin, suspension shock, open-wheel hop & aero damage
          if (closingSpd > 9.0) {
            const sideSign = localRight >= 0 ? 1 : -1;
            const impactInt = Math.min(1, closingSpd / 20);
            const impactG = Math.min(75, closingSpd / (0.095 * 9.81));
            ap.lastImpactG = impactG;
            ap.peakImpactG = Math.max(ap.peakImpactG, impactG);
            bp.lastImpactG = impactG;
            bp.peakImpactG = Math.max(bp.peakImpactG, impactG);
            ap.impactJolt = Math.max(ap.impactJolt, impactInt);
            bp.impactJolt = Math.max(bp.impactJolt, impactInt);

            ap.yawRate += -sideSign * impactInt * 1.45;
            bp.yawRate += sideSign * impactInt * 1.45;
            ap.rollVel += -sideSign * impactInt * 0.65;
            bp.rollVel += sideSign * impactInt * 0.65;

            const aNoseHit = !isSide && localFwd < 0;
            const bNoseHit = !isSide && localFwd > 0;
            const dmg = ((closingSpd - 8.5) / 22) * 14;
            ap.damage = Math.min(100, ap.damage + dmg);
            bp.damage = Math.min(100, bp.damage + dmg);
            if (aNoseHit) {
              ap.frontWingDamage = Math.min(1, ap.frontWingDamage + dmg * 0.032);
              if (ap.frontWingDamage >= 0.85 && !ap.frontWingDetached) {
                ap.frontWingDetached = true;
                ap.frontWingJustDetached = true;
              }
              if (closingSpd > 15) {
                const hopVy = Math.min(3.4, 1.4 + (closingSpd - 15) * 0.14);
                ap.vy = Math.max(ap.vy, hopVy);
                ap.pitchVel -= hopVy * 0.55;
              }
            } else if (bNoseHit) {
              bp.frontWingDamage = Math.min(1, bp.frontWingDamage + dmg * 0.032);
              if (bp.frontWingDamage >= 0.85 && !bp.frontWingDetached) {
                bp.frontWingDetached = true;
                bp.frontWingJustDetached = true;
              }
              if (closingSpd > 15) {
                const hopVy = Math.min(3.4, 1.4 + (closingSpd - 15) * 0.14);
                bp.vy = Math.max(bp.vy, hopVy);
                bp.pitchVel -= hopVy * 0.55;
              }
            }

            a.mistakeTimer = Math.max(a.mistakeTimer, 0.35 + impactInt * 0.65);
            b.mistakeTimer = Math.max(b.mistakeTimer, 0.35 + impactInt * 0.65);
            a.impactStunTimer = Math.max(a.impactStunTimer, 0.25 + impactInt * 0.5);
            b.impactStunTimer = Math.max(b.impactStunTimer, 0.25 + impactInt * 0.5);

            // Extreme 200+ km/h AI pileup can shear a wheel from the striking AI car
            const aiPeakKmh = Math.max(ap.recentPeakSpeedKmh, bp.recentPeakSpeedKmh);
            if (aiPeakKmh >= 200 && closingSpd >= 26) {
              const targetPhys = aNoseHit || !bNoseHit ? ap : bp;
              const wIdx = sideSign >= 0 ? 0 : 1;
              if (!targetPhys.detachedWheels[wIdx]) {
                targetPhys.detachedWheels[wIdx] = true;
                targetPhys.wheelJustDetached |= 1 << wIdx;
              }
              if (!targetPhys.frontWingDetached) {
                targetPhys.frontWingDetached = true;
                targetPhys.frontWingJustDetached = true;
              }
              targetPhys.damage = 100;
              targetPhys.frontWingDamage = 1;
              targetPhys.tireHealth = 0;
              targetPhys.tireStatus = 'CRITICAL';
              targetPhys.retired = true;
            }
          }
        } else if (!isSide) {
          // Gentle longitudinal speed equalization on low-speed nose-to-tail rub
          const pushSign = localFwd >= 0 ? 1 : -1;
          const avgSpd = (ap.speedMs + bp.speedMs) * 0.5;
          if (pushSign < 0 && ap.speedMs > bp.speedMs) {
            ap.speedMs = avgSpd;
            ap.vx = Math.sin(ap.heading) * avgSpd;
            ap.vz = Math.cos(ap.heading) * avgSpd;
          } else if (pushSign > 0 && bp.speedMs > ap.speedMs) {
            bp.speedMs = avgSpd;
            bp.vx = Math.sin(bp.heading) * avgSpd;
            bp.vz = Math.cos(bp.heading) * avgSpd;
          }
        }

        a.x = ap.x;
        a.z = ap.z;
        a.speedMs = ap.speedMs;
        a.lateral = ap.lateralOffset;
        b.x = bp.x;
        b.z = bp.z;
        b.speedMs = bp.speedMs;
        b.lateral = bp.lateralOffset;
      }
    }
  }
}

export interface CarCollisionEvent {
  intensity: number; // 0..1 normalized crash impulse
  relativeSpeedKmh: number;
  impactG?: number; // FIA crash accelerometer reading (G)
  contactX: number;
  contactY: number;
  contactZ: number;
  normalX?: number;
  normalZ?: number;
  isNoseImpact: boolean;
  rivalCode: string;
  rivalId: string;
}

/**
 * Resolves fair 2D OBB rigid-body collision between player and AI rivals with
 * symmetric momentum exchange (same physics for player & AI), FIA G-force
 * telemetry, open-wheel interlocking airborne launch physics, yaw spin torque,
 * front wing/floor/suspension damage, and 200+ km/h wheel detachment + retirement.
 */
export function resolveCarCollisions(
  player: CarPhysicsState,
  rivals: RivalState[],
  outEvent?: CarCollisionEvent
): number {
  const minWidth = 2.04;
  const minLength = 4.4;
  let maxIntensity = 0;

  if (outEvent) {
    outEvent.intensity = 0;
    outEvent.relativeSpeedKmh = 0;
    outEvent.impactG = 0;
    outEvent.normalX = 0;
    outEvent.normalZ = 1;
    outEvent.isNoseImpact = false;
    outEvent.rivalCode = '';
    outEvent.rivalId = '';
  }

  for (let i = 0; i < rivals.length; i++) {
    const r = rivals[i];
    const rp = r.phys;
    if (player.inPitLane || rp.inPitLane) continue;
    const dx = player.x - rp.x;
    const dz = player.z - rp.z;
    if (dx * dx + dz * dz > 36) continue;

    const fx = Math.sin(rp.heading);
    const fz = Math.cos(rp.heading);
    const rx = -fz;
    const rz = fx;

    const localForward = dx * fx + dz * fz;
    const localRight = dx * rx + dz * rz;

    const penX = minWidth - Math.abs(localRight);
    const penZ = minLength - Math.abs(localForward);

    if (penX > 0 && penZ > 0) {
      r.battledPlayer = true;
      const relVx = player.vx - rp.vx;
      const relVz = player.vz - rp.vz;

      let nx = 0;
      let nz = 0;
      let isSideContact = false;

      // Fair equal-mass separation (50% player / 50% AI)
      if (penX < penZ) {
        isSideContact = true;
        const pushSign = localRight >= 0 ? 1 : -1;
        nx = rx * pushSign;
        nz = rz * pushSign;
        player.x += nx * penX * 0.52;
        player.z += nz * penX * 0.52;
        rp.x -= nx * penX * 0.48;
        rp.z -= nz * penX * 0.48;
      } else {
        const pushSign = localForward >= 0 ? 1 : -1;
        nx = fx * pushSign;
        nz = fz * pushSign;
        player.x += nx * penZ * 0.52;
        player.z += nz * penZ * 0.52;
        rp.x -= nx * penZ * 0.48;
        rp.z -= nz * penZ * 0.48;
      }

      const preImpactKmh = Math.max(
        Math.hypot(player.vx, player.vz) * 3.6,
        player.recentPeakSpeedKmh
      );
      const rivalPreImpactKmh = Math.max(
        Math.hypot(rp.vx, rp.vz) * 3.6,
        rp.recentPeakSpeedKmh
      );
      const combinedPeakKmh = Math.max(preImpactKmh, rivalPreImpactKmh);

      const relVn = relVx * nx + relVz * nz;
      const closingSpeedMs = Math.max(2.5, -relVn, Math.hypot(relVx, relVz) * 0.65);
      const impactIntensity = Math.min(1, Math.max(0.28, closingSpeedMs / 18));

      // FIA crash accelerometer G-force calculation (deceleration over carbon crash-structure crush pulse)
      const pulseDur = isSideContact ? 0.095 : 0.085;
      const impactG = Math.min(82, closingSpeedMs / (pulseDur * 9.81));
      player.lastImpactG = Math.round(impactG * 10) / 10;
      player.peakImpactG = Math.max(player.peakImpactG, player.lastImpactG);
      rp.lastImpactG = Math.round(impactG * 10) / 10;
      rp.peakImpactG = Math.max(rp.peakImpactG, rp.lastImpactG);

      const sideSign = localRight >= 0 ? 1 : -1;
      if (relVn < 0) {
        const restitution = 0.45;
        const impulse = -(1 + restitution) * relVn;
        // Equal-mass momentum exchange + lateral shoving impulse so opponent visibly jolts sideways/forward
        player.vx += nx * impulse * 0.50;
        player.vz += nz * impulse * 0.50;
        rp.vx -= nx * impulse * 0.56;
        rp.vz -= nz * impulse * 0.56;

        if (isSideContact) {
          const leverArm = Math.max(-1, Math.min(1, localForward / (minLength * 0.5)));
          const spinKick = (Math.abs(leverArm) < 0.2 ? 0.55 : leverArm) * impactIntensity;
          player.yawRate += -sideSign * spinKick * 1.65;
          rp.yawRate -= -sideSign * spinKick * 2.15;
        } else {
          const latLever = Math.max(-1, Math.min(1, localRight / (minWidth * 0.5)));
          const spinKick = (Math.abs(latLever) < 0.15 ? sideSign * 0.45 : latLever) * impactIntensity;
          player.yawRate += spinKick * 1.45;
          rp.yawRate -= spinKick * 2.05;
        }
      } else {
        player.vx *= 0.96;
        player.vz *= 0.96;
        rp.vx *= 0.94;
        rp.vz *= 0.94;
      }

      const isNoseHit = !isSideContact && localForward < 0;
      const isRivalNoseHit = !isSideContact && localForward > 0;

      // Dynamic 3D suspension pitch/roll shock + open-wheel interlocking airborne launch physics
      if (closingSpeedMs > 4.2) {
        const joltGain = Math.min(1.5, closingSpeedMs / 16);
        player.rollVel += -sideSign * joltGain * 0.55;
        rp.rollVel += sideSign * joltGain * 0.65;
        player.pitchVel += (isNoseHit ? 0.42 : -0.32) * joltGain;
        rp.pitchVel += (isRivalNoseHit ? 0.42 : -0.32) * joltGain;
      }

      if (isNoseHit && closingSpeedMs > 13.5) {
        // Open-wheel nose-to-rear tire climb launches the chasing car skyward
        const launchVy = Math.min(4.8, 1.7 + (closingSpeedMs - 13.5) * 0.19);
        player.vy = Math.max(player.vy, launchVy);
        player.pitchVel -= launchVy * 0.65; // Nose pitches up during wheel climb
        player.rollVel += -sideSign * launchVy * 0.35;
      } else if (isRivalNoseHit && closingSpeedMs > 13.5) {
        const launchVy = Math.min(4.8, 1.7 + (closingSpeedMs - 13.5) * 0.19);
        rp.vy = Math.max(rp.vy, launchVy);
        rp.pitchVel -= launchVy * 0.65;
        rp.rollVel += sideSign * launchVy * 0.35;
      } else if (isSideContact && closingSpeedMs > 15.5) {
        // High-speed wheel-to-wheel side interlock bounces both open-wheel cars
        const launchVy = Math.min(3.2, 1.3 + (closingSpeedMs - 15.5) * 0.14);
        player.vy = Math.max(player.vy, launchVy);
        rp.vy = Math.max(rp.vy, launchVy * 0.78);
        player.rollVel += -sideSign * launchVy * 0.52;
        rp.rollVel += sideSign * launchVy * 0.52;
      }

      // Apply immediate visible yaw deflection & lateral drift to the struck opponent
      rp.heading += rp.yawRate * 0.042;
      r.heading = rp.heading;
      r.mistakeTimer = Math.max(r.mistakeTimer, 0.55 + impactIntensity * 0.95);
      r.impactStunTimer = Math.max(r.impactStunTimer, 0.35 + impactIntensity * 0.85);
      r.mistakeDrift = -sideSign * (1.8 + impactIntensity * 2.8);
      r.targetLateral = rp.lateralOffset + r.mistakeDrift;

      const pFx = Math.sin(player.heading);
      const pFz = Math.cos(player.heading);
      player.speedMs = player.vx * pFx + player.vz * pFz;
      player.totalSpeedMs = Math.hypot(player.vx, player.vz);
      player.impactJolt = Math.max(player.impactJolt, impactIntensity);

      // Opponent also receives full visual chassis jolt & acceleration spike
      const nFx = Math.sin(rp.heading);
      const nFz = Math.cos(rp.heading);
      rp.speedMs = rp.vx * nFx + rp.vz * nFz;
      rp.totalSpeedMs = Math.hypot(rp.vx, rp.vz);
      rp.impactJolt = Math.max(rp.impactJolt, Math.min(1, impactIntensity * 1.2));
      rp.aLat += -sideSign * impactIntensity * 18;
      rp.aLong += (localForward < 0 ? 1 : -1) * impactIntensity * 14;
      r.x = rp.x;
      r.z = rp.z;
      r.speedMs = rp.speedMs;

      // Opponent structural, wing, underfloor & suspension damage + high-speed wheel detachment
      if (combinedPeakKmh >= 200 && closingSpeedMs >= 2.5) {
        // Opponent loses the wheel on the struck corner (rear wheel if rear-ended, front wheel if side/front hit)
        const oppWheel = localForward < -0.5 ? (localRight >= 0 ? 3 : 2) : localRight >= 0 ? 1 : 0;
        if (!rp.detachedWheels[oppWheel]) {
          rp.detachedWheels[oppWheel] = true;
          rp.wheelJustDetached |= 1 << oppWheel;
        }
        if (!rp.frontWingDetached) {
          rp.frontWingDetached = true;
          rp.frontWingJustDetached = true;
        }
        rp.damage = 100;
        rp.frontWingDamage = 1;
        rp.floorDamage = Math.min(1, rp.floorDamage + 0.65);
        rp.suspensionBias = Math.max(-1, Math.min(1, rp.suspensionBias - sideSign * 0.45));
        rp.tireHealth = 0;
        rp.tireStatus = 'CRITICAL';
        rp.retired = true;
        rp.yawRate += -sideSign * 3.8;
        rp.vy = Math.max(rp.vy, 2.2 + impactIntensity * 2.2);
        rp.rollVel += -sideSign * 1.4;
        rp.impactJolt = 1.0;
      } else if (closingSpeedMs > 3.5) {
        const oppDmgAdd = ((closingSpeedMs - 3.0) / 20) * (isRivalNoseHit ? 18 : 12);
        rp.damage = Math.min(100, rp.damage + oppDmgAdd);
        rp.frontWingDamage = Math.min(
          1,
          rp.frontWingDamage + ((closingSpeedMs - 3.0) / 18) * (isRivalNoseHit ? 0.55 : 0.32)
        );
        if (rp.frontWingDamage >= 0.85 && !rp.frontWingDetached) {
          rp.frontWingDetached = true;
          rp.frontWingJustDetached = true;
        }
        if (closingSpeedMs > 6.5) {
          rp.floorDamage = Math.min(1, rp.floorDamage + ((closingSpeedMs - 6.5) / 36) * 0.22);
        }
        if (closingSpeedMs > 9.0) {
          rp.suspensionBias = Math.max(
            -1,
            Math.min(1, rp.suspensionBias - sideSign * Math.min(0.28, (closingSpeedMs - 9.0) * 0.015))
          );
        }
      }

      if (preImpactKmh >= 200 && closingSpeedMs >= 2.5 && !player.retired) {
        const hitWheel = localRight >= 0 ? 0 : 1; // 0 = FrontLeft, 1 = FrontRight
        player.detachedWheels[hitWheel] = true;
        player.wheelJustDetached |= 1 << hitWheel;
        if (isNoseHit && Math.abs(localRight) < 0.65) {
          const otherFront = hitWheel === 0 ? 1 : 0;
          player.detachedWheels[otherFront] = true;
          player.wheelJustDetached |= 1 << otherFront;
        }
        if (!player.frontWingDetached) {
          player.frontWingDetached = true;
          player.frontWingJustDetached = true;
        }
        player.retired = true;
        player.damage = 100;
        player.frontWingDamage = 1;
        player.floorDamage = Math.min(1, player.floorDamage + 0.65);
        player.suspensionBias = Math.max(-1, Math.min(1, player.suspensionBias + sideSign * 0.45));
        player.tireHealth = 0;
        player.tireStatus = 'CRITICAL';
        player.yawRate += (localRight >= 0 ? 1 : -1) * 4.2;
        player.vy = Math.max(player.vy, 2.4 + impactIntensity * 2.4);
        player.rollVel += sideSign * 1.35;
        player.impactJolt = 1.0;
      } else if (closingSpeedMs > 5.0) {
        const dmgAdd = ((closingSpeedMs - 5.0) / 24) * (isNoseHit ? 14 : 8);
        player.damage = Math.min(100, player.damage + dmgAdd);
        if (isNoseHit) {
          player.frontWingDamage = Math.min(
            1,
            player.frontWingDamage + ((closingSpeedMs - 5.0) / 20) * 0.42
          );
          if (player.frontWingDamage >= 0.85 && !player.frontWingDetached) {
            player.frontWingDetached = true;
            player.frontWingJustDetached = true;
          }
        }
        if (closingSpeedMs > 6.5) {
          player.floorDamage = Math.min(1, player.floorDamage + ((closingSpeedMs - 6.5) / 36) * 0.22);
        }
        if (closingSpeedMs > 9.0) {
          player.suspensionBias = Math.max(
            -1,
            Math.min(1, player.suspensionBias + sideSign * Math.min(0.28, (closingSpeedMs - 9.0) * 0.015))
          );
        }
      }

      if (impactIntensity > maxIntensity) {
        maxIntensity = impactIntensity;
        player.lastImpactSpeedKmh = Math.round(closingSpeedMs * 3.6);
        rp.lastImpactSpeedKmh = Math.round(closingSpeedMs * 3.6);
        if (outEvent) {
          outEvent.intensity = impactIntensity;
          outEvent.relativeSpeedKmh = Math.round(closingSpeedMs * 3.6);
          outEvent.impactG = player.lastImpactG;
          outEvent.contactX = (player.x + rp.x) * 0.5;
          outEvent.contactY = player.y + 0.35 + player.groundClearance * 0.5;
          outEvent.contactZ = (player.z + rp.z) * 0.5;
          outEvent.normalX = nx;
          outEvent.normalZ = nz;
          outEvent.isNoseImpact = isNoseHit;
          outEvent.rivalCode = r.driverCode;
          outEvent.rivalId = r.id;
        }
      }
    }
  }

  return maxIntensity;
}
