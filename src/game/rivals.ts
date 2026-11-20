import type { CarSeries } from './carFactory';
import {
  REAL_2026_DRIVERS,
  getDriverLivery,
  type SkillTier,
} from './career';
import type { CarLivery } from './liveries';
import {
  SERIES_PHYSICS,
  createInitialCarState,
  isInsideDrsZone,
  stepCarPhysics,
  type CarPhysicsState,
  type ControlInputs,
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

export type RivalTactic = 'follow' | 'pull_out' | 'alongside' | 'defend';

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
  mistakeTimer: number;
  mistakeDrift: number;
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
  rivalryHeatMap: Record<string, number> = {}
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

    // Skill tier pace band + subtle deterministic-friendly per-race form swing (±0.02)
    const [tierMin, tierMax] = TIER_BASE_PACE[driver.tier];
    const tierSpan = tierMax - tierMin;
    const intraRank = 1 - (i % 6) / 6;
    const formSwing = (Math.random() - 0.5) * 0.04;
    const paceSkill = Math.max(0.80, Math.min(1.02, tierMin + tierSpan * intraRank + formSwing));

    const phys = createInitialCarState(
      x,
      s.y,
      z,
      heading,
      trackIdx,
      u,
      slot.lateralOffset,
      i < 8 ? 'soft' : 'medium'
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
      mistakeTimer: 0,
      mistakeDrift: 0,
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

const RIVAL_LOOK_DISTANCES = [20, 56, 102, 158, 215] as const;

function makeScratchSample(): SamplePoint {
  return { u: 0, x: 0, y: 0, z: 0, tx: 0, tz: 1, rx: -1, rz: 0, curv: 0, racingOffset: 0 };
}

const scratchRivalCur = makeScratchSample();
const scratchRivalLook = makeScratchSample();
const scratchRivalApex = makeScratchSample();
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
 * Steps all 22 AI rivals through the EXACT SAME stepCarPhysics() engine as the player:
 * - Same grip, downforce, braking, longitudinal weight transfer, grass/gravel slowdown, DRS & ERS boost.
 * - Zero-GC hot loop using preallocated scratch samples and inputs.
 * - Tactical racecraft: out-in-out racing line, pure-pursuit steering, overtaking on free side,
 *   defending inside line, mistakes under pressure, skill/aggression tiers, and season-long rivalry heat.
 */
export function stepRivals(
  rivals: RivalState[],
  player: CarPhysicsState,
  playerLapProgress: number,
  track: TrackData,
  series: CarSeries,
  dt: number,
  canMove: boolean,
  difficulty: AiDifficulty = 'easy'
): void {
  if (!canMove) {
    for (let i = 0; i < rivals.length; i++) {
      const r = rivals[i];
      r.phys.vx = 0;
      r.phys.vz = 0;
      r.phys.speedMs = 0;
      r.speedMs = 0;
    }
    return;
  }

  const spec = SERIES_PHYSICS[series];
  const trackLen = track.trackLength;
  const invTrackLen = 1 / trackLen;
  const latBound = Math.max(2.6, track.halfWidth - 1.55);
  const diffMult = AI_DIFFICULTY_SCALE[difficulty] ?? 0.84;
  const aeroCornerBoost = spec.downforceGrip * 980 * diffMult;
  const seriesGripOffset = series === 'f1' ? 7.8 : series === 'f2' ? 5.2 : series === 'f3' ? 3.8 : 2.2;

  for (let i = 0; i < rivals.length; i++) {
    const r = rivals[i];
    const p = r.phys;
    const s = sampleAtInto(r.u, track, scratchRivalCur);
    const heatNorm = r.rivalryHeat * 0.01;
    const effectivePace = r.paceSkill * diffMult;

    // 1. Physics-based corner speed & braking-distance planner calibrated per F4/F3/F2/F1 spec
    const aiLatGripBase =
      (spec.baseLateralGrip + seriesGripOffset) *
      (r.archetype === 'smooth_apex_master' ? 1.03 : 0.98) *
      effectivePace;
    const effectiveDecel = spec.brakeDecel * 0.78 * r.brakingSkill;
    let speedLimit = spec.maxSpeedMs * (0.93 * effectivePace + 0.045);
    let immediateCurv = curvatureAt(r.u + 20 * invTrackLen, track);
    let approachingHeavyBraking = false;
    let upcomingCornerDir = 0;

    for (let k = 0; k < RIVAL_LOOK_DISTANCES.length; k++) {
      const dist = RIVAL_LOOK_DISTANCES[k];
      const lookU = wrapU(r.u + dist * invTrackLen);
      const curv = curvatureAt(lookU, track);
      if (k === 0) immediateCurv = curv;
      if (curv > 0.0014) {
        const vCorner = Math.max(15, Math.sqrt((aiLatGripBase + aeroCornerBoost) / curv));
        const vAllow = Math.sqrt(vCorner * vCorner + 2 * effectiveDecel * Math.max(0, dist - 12));
        if (vAllow < speedLimit) {
          speedLimit = vAllow;
        }
        if (p.speedMs > vCorner + 9 && dist <= 130) {
          approachingHeavyBraking = true;
          const ls = sampleAtInto(lookU, track, scratchRivalLook);
          upcomingCornerDir = s.tx * ls.tz - s.tz * ls.tx;
        }
      }
    }

    // 2. Traffic scanning: closest car ahead & closest challenger right behind
    let closestAheadDist = Infinity;
    let closestAheadLat = 0;
    let closestAheadSpeed = speedLimit;
    let overlapConflict = false;
    let overlapSign = 0;
    let challengerBehindDist = Infinity;
    let challengerBehindSpeed = 0;
    let playerPressuring = false;

    const dPlayerM = (playerLapProgress - r.lapProgress) * trackLen;
    if (dPlayerM > 0 && dPlayerM < closestAheadDist) {
      closestAheadDist = dPlayerM;
      closestAheadLat = player.lateralOffset;
      closestAheadSpeed = player.speedMs;
    }
    if (Math.abs(dPlayerM) < 6.4 && Math.abs(player.lateralOffset - p.lateralOffset) < 2.85) {
      overlapConflict = true;
      overlapSign = p.lateralOffset >= player.lateralOffset ? 1 : -1;
      r.battledPlayer = true;
    }
    if (dPlayerM < -1.2 && dPlayerM > -26 && player.speedMs > p.speedMs + 0.8) {
      challengerBehindDist = -dPlayerM;
      challengerBehindSpeed = player.speedMs;
      playerPressuring = true;
      if (-dPlayerM < 14) r.battledPlayer = true;
    }

    const rLapProg = r.lapProgress;
    const pLat = p.lateralOffset;
    const pSpd = p.speedMs;
    for (let j = 0; j < rivals.length; j++) {
      if (i === j) continue;
      const other = rivals[j];
      const dM = (other.lapProgress - rLapProg) * trackLen;
      if (dM > 60 || dM < -24) continue;
      if (dM > 0 && dM < closestAheadDist) {
        closestAheadDist = dM;
        closestAheadLat = other.lateral;
        closestAheadSpeed = other.speedMs;
      }
      if (dM > -5.4 && dM < 5.4 && Math.abs(other.lateral - pLat) < 2.45) {
        overlapConflict = true;
        overlapSign = pLat >= other.lateral ? 1 : -1;
      }
      if (dM < -1.2 && dM > -20 && other.speedMs > pSpd + 2.0) {
        const behindD = -dM;
        if (behindD < challengerBehindDist) {
          challengerBehindDist = behindD;
          challengerBehindSpeed = other.speedMs;
        }
      }
    }

    // 3. Mistakes under pressure (more frequent for C/B tiers or when pressed into heavy braking)
    const underPressure =
      challengerBehindDist < 17 && (approachingHeavyBraking || immediateCurv > 0.0045);
    if (underPressure) {
      r.pressureTimer += dt * (playerPressuring ? 1.45 : 1.0);
      const mistakeThreshold = 0.85 + r.consistency * 2.4;
      if (r.pressureTimer > mistakeThreshold && r.mistakeTimer <= 0) {
        const errorChance = (1.03 - r.consistency) * (r.tier === 'C' ? 2.4 : r.tier === 'B' ? 1.6 : 0.85);
        if (Math.random() < errorChance * dt * 2.2) {
          r.mistakeTimer = 0.65 + (1 - r.consistency) * 2.2;
          r.mistakeDrift = (upcomingCornerDir >= 0 ? -1 : 1) * (1.8 + Math.random() * 1.4);
          r.pressureTimer = 0;
        }
      }
    } else {
      r.pressureTimer = Math.max(0, r.pressureTimer - dt * 0.65);
    }

    if (r.mistakeTimer > 0) {
      r.mistakeTimer = Math.max(0, r.mistakeTimer - dt);
      speedLimit *= 0.88;
    }

    // 4. Slipstream tow + DRS + Tactical ERS Boost (season-long rivals deploy ERS harder!)
    const inTowLane =
      closestAheadDist > 3.0 &&
      closestAheadDist < 34 &&
      Math.abs(closestAheadLat - pLat) < 2.15;
    const slipstreamFactor =
      inTowLane && pSpd > 24 ? Math.max(0, 1 - (closestAheadDist - 3.0) / 31) : 0;

    const inDrs = spec.hasDrs && isInsideDrsZone(r.u, track) && pSpd > 30;
    const drsRequested = inDrs && (closestAheadDist < 55 || pSpd > spec.maxSpeedMs * 0.72);
    const wantsErs =
      p.ersBattery > (playerPressuring && heatNorm > 0.35 ? 10 : 18) &&
      immediateCurv < 0.0028 &&
      pSpd > 24 &&
      ((closestAheadDist < 26 && r.tactic !== 'follow') ||
        (challengerBehindDist < 18 && (r.aggression > 0.72 || heatNorm > 0.35)) ||
        (playerPressuring && heatNorm > 0.45));

    if (wantsErs) {
      speedLimit += spec.ersBonusMs * (0.45 + heatNorm * 0.35);
    }
    if (drsRequested) {
      speedLimit += spec.drsBonusMs * 0.72;
    }

    // 5. Racing Line (Out-In-Out), Overtaking, & Defending State Machine
    let idealLat = r.lanePreference * 0.42;
    const lookApex = sampleAtInto(wrapU(r.u + 58 * invTrackLen), track, scratchRivalApex);
    const crossTurn = s.tx * lookApex.tz - s.tz * lookApex.tx;
    if (Math.abs(crossTurn) > 0.06) {
      idealLat = -Math.sign(crossTurn) * Math.min(latBound * 0.66, Math.abs(crossTurn) * 7.8);
    }

    if (r.overtakeTimer > 0) {
      r.overtakeTimer = Math.max(0, r.overtakeTimer - dt);
    }

    if (overlapConflict) {
      r.tactic = 'alongside';
      r.targetLateral = Math.max(-latBound, Math.min(latBound, pLat + overlapSign * 2.5));
    } else if (
      closestAheadDist < 30 &&
      closestAheadSpeed < speedLimit + 1.8 &&
      Math.abs(closestAheadLat - pLat) < 2.8
    ) {
      if (r.overtakeTimer <= 0) {
        const spaceLeft = latBound + closestAheadLat;
        const spaceRight = latBound - closestAheadLat;
        r.overtakeSide = spaceLeft > spaceRight ? -1 : 1;
        if (approachingHeavyBraking && Math.abs(upcomingCornerDir) > 0.05 && r.aggression > 0.72) {
          const insideSide: -1 | 1 = upcomingCornerDir > 0 ? -1 : 1;
          if ((insideSide < 0 ? spaceLeft : spaceRight) > 3.0) {
            r.overtakeSide = insideSide;
          }
        }
        r.overtakeTimer = 1.6 + r.aggression * 1.1;
      }
      r.tactic = 'pull_out';
      const passLat = closestAheadLat + r.overtakeSide * 3.15;
      r.targetLateral = Math.max(-latBound, Math.min(latBound, passLat));
      if (closestAheadDist < 10.5 && Math.abs(closestAheadLat - pLat) < 2.1) {
        speedLimit = Math.min(speedLimit, Math.max(12, closestAheadSpeed - 2.2));
      }
    } else if (
      challengerBehindDist < 22 &&
      challengerBehindSpeed > pSpd + 1.2 &&
      (r.archetype === 'defensive_blocker' || r.aggression > 0.78 || (playerPressuring && heatNorm > 0.3))
    ) {
      r.tactic = 'defend';
      const defendStrength = 0.44 + heatNorm * 0.24;
      const defendInside =
        Math.abs(crossTurn) > 0.05
          ? -Math.sign(crossTurn) * latBound * defendStrength
          : playerPressuring
          ? Math.max(-latBound * 0.65, Math.min(latBound * 0.65, player.lateralOffset * 0.75))
          : 0;
      r.targetLateral = defendInside;
    } else {
      r.tactic = 'follow';
      r.targetLateral = idealLat;
    }

    if (r.mistakeTimer > 0) {
      r.targetLateral = Math.max(-latBound, Math.min(latBound, r.targetLateral + r.mistakeDrift));
    }

    const latDiff = r.targetLateral - pLat;
    r.lateralVel += (latDiff * 3.4 - r.lateralVel * 2.8) * Math.min(1, dt * 6);
    const desiredLat =
      r.tactic === 'pull_out' || r.tactic === 'alongside'
        ? r.targetLateral
        : Math.max(-latBound, Math.min(latBound, pLat + latDiff * 0.72));

    if (r.impactStunTimer > 0) {
      r.impactStunTimer = Math.max(0, r.impactStunTimer - dt);
    }

    if (p.retired) {
      const sidePull = (pLat >= 0 ? 1 : -1) * (latBound - 0.4);
      r.targetLateral = sidePull;
    }

    // 6. Pure-Pursuit Steering Controller -> populates reusable zero-GC ControlInputs
    const baseLookAhead = Math.max(15, Math.min(42, 13 + pSpd * 0.42));
    const lookAheadM =
      r.tactic === 'pull_out' || r.tactic === 'alongside'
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
    const steerGain = (2.65 + Math.min(1.2, pSpd / 62)) * stunFactor;
    const steerCmd = Math.max(-1, Math.min(1, -headingErr * steerGain));

    const damagePacePenalty = Math.max(0.72, 1 - p.damage * 0.0022 - p.frontWingDamage * 0.08);
    const maxAiThrottle = Math.max(0.62, Math.min(1.0, (0.46 + effectivePace * 0.56) * damagePacePenalty));
    const speedErr = speedLimit * damagePacePenalty - pSpd;
    let throttleCmd = 0;
    let brakeCmd = 0;
    if (p.retired) {
      throttleCmd = 0;
      brakeCmd = 1;
    } else if (r.impactStunTimer > 0.25) {
      throttleCmd = 0.15;
      brakeCmd = 0.35;
    } else if (speedErr > 0.6) {
      throttleCmd = Math.min(maxAiThrottle, 0.35 + speedErr * 0.14);
      if (Math.abs(headingErr) > 0.38) {
        throttleCmd *= 0.55;
      }
    } else if (speedErr < -1.2) {
      brakeCmd = Math.min(1, (-speedErr - 0.8) / 14);
    } else {
      throttleCmd = 0.28 * maxAiThrottle;
    }

    scratchAiInputs.throttle = throttleCmd;
    scratchAiInputs.brake = brakeCmd;
    scratchAiInputs.steer = steerCmd;
    scratchAiInputs.ers = wantsErs && r.impactStunTimer <= 0 && !p.retired;
    scratchAiInputs.drsRequested = drsRequested && r.impactStunTimer <= 0 && !p.retired;
    scratchAiInputs.slipstreamFactor = slipstreamFactor;
    scratchAiInputs.currentLap = Math.max(1, Math.floor(Math.max(0, r.lapProgress)) + 1);

    // 7. Step the AI rival through the EXACT SAME physics engine as the player!
    const prevU = p.u;
    stepCarPhysics(p, scratchAiInputs, track, series, dt, true, { maxSubsteps: 1, isAi: true });

    if (p.speedMs < 2.0 && throttleCmd > 0.3) {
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
}

export interface CarCollisionEvent {
  intensity: number; // 0..1 normalized crash impulse
  relativeSpeedKmh: number;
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
 * symmetric momentum exchange (same physics for player & AI), yaw spin torque,
 * and 200+ km/h wheel detachment + retirement.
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
    outEvent.normalX = 0;
    outEvent.normalZ = 1;
    outEvent.isNoseImpact = false;
    outEvent.rivalCode = '';
    outEvent.rivalId = '';
  }

  for (let i = 0; i < rivals.length; i++) {
    const r = rivals[i];
    const rp = r.phys;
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

      const isNoseHit = !isSideContact && localForward < 0;
      const isRivalNoseHit = !isSideContact && localForward > 0;

      // Opponent structural & wing damage + high-speed wheel detachment
      if (combinedPeakKmh >= 200 && closingSpeedMs >= 2.5) {
        // Opponent loses the wheel on the struck corner (rear wheel if rear-ended, front wheel if side/front hit)
        const oppWheel = localForward < -0.5 ? (localRight >= 0 ? 3 : 2) : localRight >= 0 ? 1 : 0;
        if (!rp.detachedWheels[oppWheel]) {
          rp.detachedWheels[oppWheel] = true;
          rp.wheelJustDetached |= 1 << oppWheel;
        }
        rp.damage = 100;
        rp.frontWingDamage = 1;
        rp.tireHealth = 0;
        rp.tireStatus = 'CRITICAL';
        rp.retired = true;
        rp.yawRate += -sideSign * 3.8;
        rp.impactJolt = 1.0;
      } else if (closingSpeedMs > 3.5) {
        const oppDmgAdd = ((closingSpeedMs - 3.0) / 20) * (isRivalNoseHit ? 18 : 12);
        rp.damage = Math.min(100, rp.damage + oppDmgAdd);
        rp.frontWingDamage = Math.min(
          1,
          rp.frontWingDamage + ((closingSpeedMs - 3.0) / 18) * (isRivalNoseHit ? 0.55 : 0.32)
        );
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
        player.retired = true;
        player.damage = 100;
        player.frontWingDamage = 1;
        player.tireHealth = 0;
        player.tireStatus = 'CRITICAL';
        player.yawRate += (localRight >= 0 ? 1 : -1) * 4.2;
        player.impactJolt = 1.0;
      } else if (closingSpeedMs > 5.0) {
        const dmgAdd = ((closingSpeedMs - 5.0) / 24) * (isNoseHit ? 14 : 8);
        player.damage = Math.min(100, player.damage + dmgAdd);
        if (isNoseHit) {
          player.frontWingDamage = Math.min(
            1,
            player.frontWingDamage + ((closingSpeedMs - 5.0) / 20) * 0.42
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
          outEvent.contactX = (player.x + rp.x) * 0.5;
          outEvent.contactY = player.y + 0.35;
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
