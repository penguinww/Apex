import { computeLaunchFactor } from './physics';
import type { RivalState } from './rivals';
import { cornerNameAt, sampleAt, wrapU, type SurfaceType, type TrackData } from './track';

export type RacePhase = 'title' | 'countdown' | 'racing' | 'paused' | 'finished';
export type SectorColor = 'none' | 'purple' | 'green' | 'yellow';
export type MarshalFlag = 'green' | 'yellow' | 'blue' | 'black_white';

export interface StandingEntry {
  id: string;
  label: string;
  teamName: string;
  isPlayer: boolean;
  isHuman?: boolean;
  position: number;
  lapProgress: number;
  finishTimeSec: number | null;
  gapSec: number;
  swatchHex: string;
}

export interface RemoteStandingInput {
  id: string;
  label: string;
  teamName: string;
  lapProgress: number;
  finishTimeSec: number | null;
  swatchHex: string;
}

export interface RaceSessionTelemetryInput {
  surface?: SurfaceType;
  speedMs?: number;
  throttle?: number;
  inPitLane?: boolean;
}

export interface RaceSessionState {
  phase: RacePhase;
  previousActivePhase: 'countdown' | 'racing';
  totalLaps: number;
  currentLap: number;
  raceTimeSec: number;
  currentLapTimeSec: number;
  bestLapTimeSec: number | null;
  lastLapTimeSec: number | null;
  currentSector: 1 | 2 | 3;
  sectorElapsedSec: number;
  lastSectorTimes: [number | null, number | null, number | null];
  bestSectorTimes: [number | null, number | null, number | null];
  overallBestSectors: [number | null, number | null, number | null];
  sectorColors: [SectorColor, SectorColor, SectorColor];
  flagStatus: MarshalFlag;
  trackLimitsWarnings: number;
  trackLimitsCooldown: number;
  timePenaltySec: number;
  drsDetectionArmed: boolean;
  gapAheadSec: number | null;
  countdownElapsedSec: number;
  lightsHoldSec: number;
  redLights: number; // 0..5
  lightsOut: boolean;
  lightsBannerTimer: number;
  launchNotice: string;
  launchNoticeTimer: number;
  lapNotice: string;
  lapNoticeTimer: number;
  playerPrevU: number;
  playerLapProgress: number;
  playerFinishTimeSec: number | null;
  playerPosition: number;
  totalCars: number;
  cornerName: string;
  standings: StandingEntry[];
}

function getSectorIndexForU(u: number, s1End: number, s2End: number): 1 | 2 | 3 {
  const uw = wrapU(u);
  if (uw < s1End) return 1;
  if (uw < s2End) return 2;
  return 3;
}

export function createRaceSession(
  totalLaps: number,
  startU: number,
  playerRelU: number,
  track: TrackData,
  holdDurationSec?: number
): RaceSessionState {
  // Randomized FIA hold between 0.55s and 1.45s after all 5 red lights illuminate
  const lightsHoldSec =
    holdDurationSec !== undefined ? holdDurationSec : 0.55 + Math.random() * 0.9;
  const initU = wrapU(startU + playerRelU);
  // Seed realistic AI benchmark sector times from circuit length so Purple vs Green splits feel authentic
  const estLapSec = Math.max(55, track.trackLength / 63.5);
  const [s1End, s2End] = track.sectors ?? [0.33, 0.67];
  const s1Frac = Math.max(0.2, Math.min(0.45, s1End));
  const s2Frac = Math.max(0.2, Math.min(0.45, s2End - s1End));
  const s3Frac = Math.max(0.2, 1 - s1Frac - s2Frac);

  return {
    phase: 'title',
    previousActivePhase: 'countdown',
    totalLaps: Math.max(1, totalLaps),
    currentLap: 1,
    raceTimeSec: 0,
    currentLapTimeSec: 0,
    bestLapTimeSec: null,
    lastLapTimeSec: null,
    currentSector: 1,
    sectorElapsedSec: 0,
    lastSectorTimes: [null, null, null],
    bestSectorTimes: [null, null, null],
    overallBestSectors: [
      Math.round(estLapSec * s1Frac * 1000) / 1000,
      Math.round(estLapSec * s2Frac * 1000) / 1000,
      Math.round(estLapSec * s3Frac * 1000) / 1000,
    ],
    sectorColors: ['none', 'none', 'none'],
    flagStatus: 'green',
    trackLimitsWarnings: 0,
    trackLimitsCooldown: 0,
    timePenaltySec: 0,
    drsDetectionArmed: false,
    gapAheadSec: null,
    countdownElapsedSec: 0,
    lightsHoldSec,
    redLights: 0,
    lightsOut: false,
    lightsBannerTimer: 0,
    launchNotice: '',
    launchNoticeTimer: 0,
    lapNotice: '',
    lapNoticeTimer: 0,
    playerPrevU: initU,
    playerLapProgress: playerRelU,
    playerFinishTimeSec: null,
    playerPosition: 23,
    totalCars: 23,
    cornerName: cornerNameAt(initU, track),
    standings: [],
  };
}

export interface RaceStepEvents {
  lightJustIlluminated: number | null; // 1..5
  lightsOutJustTriggered: boolean;
  lapCompleted: number | null;
  sectorCompleted: 1 | 2 | 3 | null;
  flagChangedTo: MarshalFlag | null;
  trackLimitsWarningTriggered: number | null;
  raceJustFinished: boolean;
  launchSpeedMs: number | null;
}

export function stepRaceSession(
  session: RaceSessionState,
  playerU: number,
  launchRpmNorm: number,
  rivals: RivalState[],
  playerTeamName: string,
  playerSwatchHex: string,
  track: TrackData,
  dt: number,
  remotePlayers?: RemoteStandingInput[],
  telemetry?: RaceSessionTelemetryInput
): RaceStepEvents {
  const events: RaceStepEvents = {
    lightJustIlluminated: null,
    lightsOutJustTriggered: false,
    lapCompleted: null,
    sectorCompleted: null,
    flagChangedTo: null,
    trackLimitsWarningTriggered: null,
    raceJustFinished: false,
    launchSpeedMs: null,
  };

  if (session.lightsBannerTimer > 0) {
    session.lightsBannerTimer = Math.max(0, session.lightsBannerTimer - dt);
  }
  if (session.launchNoticeTimer > 0) {
    session.launchNoticeTimer = Math.max(0, session.launchNoticeTimer - dt);
    if (session.launchNoticeTimer === 0) session.launchNotice = '';
  }
  if (session.lapNoticeTimer > 0) {
    session.lapNoticeTimer = Math.max(0, session.lapNoticeTimer - dt);
    if (session.lapNoticeTimer === 0) session.lapNotice = '';
  }
  if (session.trackLimitsCooldown > 0) {
    session.trackLimitsCooldown = Math.max(0, session.trackLimitsCooldown - dt);
  }

  if (session.phase === 'countdown') {
    session.countdownElapsedSec += dt;
    // Lights 1..5 illuminate every 0.85s starting at 0.15s
    const expectedLights = Math.min(
      5,
      Math.max(0, Math.floor((session.countdownElapsedSec - 0.15) / 0.85) + 1)
    );
    if (expectedLights > session.redLights) {
      session.redLights = expectedLights;
      events.lightJustIlluminated = expectedLights;
    }

    const lightsOutAt = 0.15 + 4 * 0.85 + session.lightsHoldSec;
    if (session.countdownElapsedSec >= lightsOutAt) {
      session.lightsOut = true;
      session.redLights = 0;
      session.phase = 'racing';
      session.lightsBannerTimer = 1.6;
      events.lightsOutJustTriggered = true;

      const launch = computeLaunchFactor(launchRpmNorm);
      events.launchSpeedMs = launch.speedMs;
      session.launchNotice = launch.rating;
      session.launchNoticeTimer = 2.0;
    }
  } else if (session.phase === 'racing') {
    session.raceTimeSec += dt;
    session.currentLapTimeSec += dt;
    session.sectorElapsedSec += dt;

    // Record exact AI rival finish timestamps as each crosses totalLaps
    if (session.raceTimeSec > 4.0) {
      for (let i = 0; i < rivals.length; i++) {
        const r = rivals[i];
        if (r.finishTimeSec === null && r.lapProgress >= session.totalLaps) {
          r.finishTimeSec = session.raceTimeSec;
        }
      }
    }

    // Signed shortest delta in u (-0.5..+0.5) relative to startLineU
    const prevU = session.playerPrevU;
    let du = playerU - prevU;
    if (du < -0.5) du += 1;
    if (du > 0.5) du -= 1;
    session.playerPrevU = playerU;

    const prevCompletedLaps = Math.floor(Math.max(0, session.playerLapProgress));
    session.playerLapProgress += du;
    const newCompletedLaps = Math.floor(Math.max(0, session.playerLapProgress));

    // ---- LIVE 3-SECTOR FIA TIMING SPLITS (PURPLE / GREEN / YELLOW) ----
    const [s1End, s2End] = track.sectors ?? [0.33, 0.67];
    const nextSec = getSectorIndexForU(playerU, s1End, s2End);
    const recordSectorSplit = (secNum: 1 | 2 | 3) => {
      const idx = secNum - 1;
      const splitSec = session.sectorElapsedSec;
      if (splitSec > 3.0) {
        session.lastSectorTimes[idx] = splitSec;
        const ovBest = session.overallBestSectors[idx];
        const myBest = session.bestSectorTimes[idx];
        if (ovBest === null || splitSec <= ovBest) {
          session.overallBestSectors[idx] = splitSec;
          session.bestSectorTimes[idx] = splitSec;
          session.sectorColors[idx] = 'purple';
        } else if (myBest === null || splitSec <= myBest) {
          session.bestSectorTimes[idx] = splitSec;
          session.sectorColors[idx] = 'green';
        } else {
          session.sectorColors[idx] = 'yellow';
        }
        events.sectorCompleted = secNum;
      }
      session.sectorElapsedSec = 0;
    };

    if (session.playerLapProgress > 0.02) {
      if (session.currentSector === 1 && nextSec === 2 && du > 0) {
        recordSectorSplit(1);
        session.currentSector = 2;
      } else if (session.currentSector === 2 && nextSec === 3 && du > 0) {
        recordSectorSplit(2);
        session.currentSector = 3;
      }
    }

    if (newCompletedLaps > prevCompletedLaps && session.raceTimeSec > 4.0) {
      if (session.currentSector === 3) {
        recordSectorSplit(3);
      }
      session.currentSector = 1;
      session.sectorElapsedSec = 0;

      const lapDuration = session.currentLapTimeSec;
      session.lastLapTimeSec = lapDuration;
      if (session.bestLapTimeSec === null || lapDuration < session.bestLapTimeSec) {
        session.bestLapTimeSec = lapDuration;
      }
      session.currentLapTimeSec = 0;
      events.lapCompleted = newCompletedLaps;

      if (newCompletedLaps >= session.totalLaps) {
        session.playerFinishTimeSec = session.raceTimeSec + session.timePenaltySec;
        session.phase = 'finished';
        events.raceJustFinished = true;
      } else {
        session.currentLap = newCompletedLaps + 1;
        // Reset S1..S3 bars cleanly for the new lap after brief display
        session.sectorColors = ['none', 'none', 'none'];
        session.lapNotice =
          session.currentLap === session.totalLaps
            ? 'FINAL LAP'
            : `LAP ${session.currentLap} / ${session.totalLaps}`;
        session.lapNoticeTimer = 2.2;
      }
    }

    // ---- FIA MARSHAL FLAGS, TRACK LIMITS & 1.0s DRS DETECTION RULE ----
    let minGapAheadM = Infinity;
    let yellowHazardAhead = false;
    let blueFlagApproaching = false;

    for (let i = 0; i < rivals.length; i++) {
      const r = rivals[i];
      const dLap = r.lapProgress - session.playerLapProgress;
      const dM = dLap * track.trackLength;
      if (dM > 1.5 && dM < minGapAheadM && !r.phys.inPitLane) {
        minGapAheadM = dM;
      }
      // Yellow flag: retired or spun/crawling car within 165m ahead on track
      if (
        session.raceTimeSec > 4.5 &&
        dM > 2 &&
        dM < 165 &&
        !r.phys.inPitLane &&
        (r.phys.retired || r.speedMs < 13)
      ) {
        yellowHazardAhead = true;
      }
      // Blue flag: lapped player being caught by a car >= 1 lap ahead
      if (dLap > 0.78 && !r.phys.retired) {
        let wrapM = (((r.lapProgress % 1) - (session.playerLapProgress % 1)) * track.trackLength);
        if (wrapM > track.trackLength * 0.5) wrapM -= track.trackLength;
        if (wrapM < -track.trackLength * 0.5) wrapM += track.trackLength;
        if (wrapM < -2 && wrapM > -38) {
          blueFlagApproaching = true;
        }
      }
    }

    const refSpeedMs = Math.max(28, Math.abs(telemetry?.speedMs ?? 62));
    session.gapAheadSec =
      minGapAheadM < Infinity ? Math.round((minGapAheadM / refSpeedMs) * 100) / 100 : null;

    // DRS 1.0-second detection point check
    const zones = track.drsZones;
    if (zones && zones.length > 0) {
      let insideAnyZone = false;
      for (let zIdx = 0; zIdx < zones.length; zIdx++) {
        const z = zones[zIdx];
        const detU = z.detectionU ?? wrapU(z.startU - 0.02);
        const crossedDet =
          du > 0 &&
          ((prevU <= detU && playerU >= detU) ||
            (prevU > playerU && (playerU >= detU || prevU <= detU)));
        if (crossedDet) {
          session.drsDetectionArmed =
            rivals.length === 0 || (session.gapAheadSec !== null && session.gapAheadSec <= 1.05);
        }
        const inZ =
          z.startU <= z.endU
            ? playerU >= z.startU && playerU <= z.endU
            : playerU >= z.startU || playerU <= z.endU;
        if (inZ) insideAnyZone = true;
      }
      // Also arm dynamically if entering a zone directly within 1.0s of an ahead car on Lap >= 2
      if (!insideAnyZone && session.gapAheadSec !== null && session.gapAheadSec <= 1.05) {
        session.drsDetectionArmed = true;
      }
    }

    // Track limits check: cutting across grass at >135 km/h under high throttle
    if (
      telemetry &&
      !telemetry.inPitLane &&
      telemetry.surface === 'grass' &&
      (telemetry.speedMs ?? 0) > 38 &&
      (telemetry.throttle ?? 0) > 0.68 &&
      session.raceTimeSec > 3.5 &&
      session.trackLimitsCooldown <= 0
    ) {
      session.trackLimitsWarnings += 1;
      session.trackLimitsCooldown = 4.8;
      events.trackLimitsWarningTriggered = session.trackLimitsWarnings;
      if (session.trackLimitsWarnings <= 3) {
        session.lapNotice =
          session.trackLimitsWarnings === 3
            ? 'BLACK & WHITE FLAG · TRACK LIMITS (3/3)'
            : `TRACK LIMITS WARNING (${session.trackLimitsWarnings}/3)`;
        session.lapNoticeTimer = 2.6;
      } else {
        session.timePenaltySec += 3;
        session.lapNotice = `+3.0s PENALTY · TRACK LIMITS (TOTAL +${session.timePenaltySec}s)`;
        session.lapNoticeTimer = 2.8;
      }
    }

    const prevFlag = session.flagStatus;
    const nextFlag: MarshalFlag = yellowHazardAhead
      ? 'yellow'
      : blueFlagApproaching
      ? 'blue'
      : session.trackLimitsWarnings >= 3 && session.trackLimitsCooldown > 1.8
      ? 'black_white'
      : 'green';
    session.flagStatus = nextFlag;
    if (nextFlag !== prevFlag) {
      events.flagChangedTo = nextFlag;
    }
  }

  session.cornerName = cornerNameAt(playerU, track);

  // Build sorted classification
  const entries: StandingEntry[] = [
    {
      id: 'player',
      label: 'YOU',
      teamName: playerTeamName,
      isPlayer: true,
      isHuman: true,
      position: 1,
      lapProgress: session.playerLapProgress,
      finishTimeSec: session.playerFinishTimeSec,
      gapSec: 0,
      swatchHex: playerSwatchHex,
    },
  ];

  if (remotePlayers && remotePlayers.length > 0) {
    for (let i = 0; i < remotePlayers.length; i++) {
      const rp = remotePlayers[i];
      entries.push({
        id: rp.id,
        label: rp.label,
        teamName: rp.teamName,
        isPlayer: false,
        isHuman: true,
        position: i + 2,
        lapProgress: rp.lapProgress,
        finishTimeSec: rp.finishTimeSec,
        gapSec: 0,
        swatchHex: rp.swatchHex,
      });
    }
  }

  for (let i = 0; i < rivals.length; i++) {
    const r = rivals[i];
    entries.push({
      id: r.id,
      label: r.driverCode,
      teamName: r.teamName,
      isPlayer: false,
      isHuman: false,
      position: entries.length + 1,
      lapProgress: r.lapProgress,
      finishTimeSec: r.finishTimeSec,
      gapSec: 0,
      swatchHex: r.livery.swatchHex,
    });
  }

  entries.sort((a, b) => {
    if (a.finishTimeSec !== null && b.finishTimeSec !== null) {
      return a.finishTimeSec - b.finishTimeSec;
    }
    if (a.finishTimeSec !== null) return -1;
    if (b.finishTimeSec !== null) return 1;
    return b.lapProgress - a.lapProgress;
  });

  const leader = entries[0];
  const leaderProg = leader?.lapProgress ?? 0;
  for (let i = 0; i < entries.length; i++) {
    entries[i].position = i + 1;
    if (
      leader?.finishTimeSec !== null &&
      entries[i].finishTimeSec !== null
    ) {
      entries[i].gapSec = Math.max(0, entries[i].finishTimeSec! - leader.finishTimeSec!);
    } else {
      const progDiff = Math.max(0, leaderProg - entries[i].lapProgress);
      entries[i].gapSec = (progDiff * track.trackLength) / 62;
    }
    if (entries[i].isPlayer) {
      session.playerPosition = i + 1;
    }
  }

  session.totalCars = entries.length;
  session.standings = entries;
  return events;
}

export function formatRaceTime(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return '--:--.---';
  }
  const totalMs = Math.round(seconds * 1000);
  const mins = Math.floor(totalMs / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${mins}:${String(secs).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

export function computeTrackDotPositions(
  track: TrackData,
  playerU: number,
  rivals: RivalState[]
): { playerX: number; playerY: number; rivalDots: Array<{ x: number; y: number; color: string }> } {
  const s = sampleAt(playerU, track);
  return {
    playerX: s.x,
    playerY: s.z,
    rivalDots: rivals.map((r) => ({ x: r.x, y: r.z, color: r.livery.swatchHex })),
  };
}
