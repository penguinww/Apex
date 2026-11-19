import { computeLaunchFactor } from './physics';
import type { RivalState } from './rivals';
import { cornerNameAt, sampleAt, wrapU, type TrackData } from './track';

export type RacePhase = 'title' | 'countdown' | 'racing' | 'paused' | 'finished';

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

export interface RaceSessionState {
  phase: RacePhase;
  previousActivePhase: 'countdown' | 'racing';
  totalLaps: number;
  currentLap: number;
  raceTimeSec: number;
  currentLapTimeSec: number;
  bestLapTimeSec: number | null;
  lastLapTimeSec: number | null;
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
  return {
    phase: 'title',
    previousActivePhase: 'countdown',
    totalLaps: Math.max(1, totalLaps),
    currentLap: 1,
    raceTimeSec: 0,
    currentLapTimeSec: 0,
    bestLapTimeSec: null,
    lastLapTimeSec: null,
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
  remotePlayers?: RemoteStandingInput[]
): RaceStepEvents {
  const events: RaceStepEvents = {
    lightJustIlluminated: null,
    lightsOutJustTriggered: false,
    lapCompleted: null,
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
    let du = playerU - session.playerPrevU;
    if (du < -0.5) du += 1;
    if (du > 0.5) du -= 1;
    session.playerPrevU = playerU;

    const prevCompletedLaps = Math.floor(Math.max(0, session.playerLapProgress));
    session.playerLapProgress += du;
    const newCompletedLaps = Math.floor(Math.max(0, session.playerLapProgress));

    if (newCompletedLaps > prevCompletedLaps && session.raceTimeSec > 4.0) {
      const lapDuration = session.currentLapTimeSec;
      session.lastLapTimeSec = lapDuration;
      if (session.bestLapTimeSec === null || lapDuration < session.bestLapTimeSec) {
        session.bestLapTimeSec = lapDuration;
      }
      session.currentLapTimeSec = 0;
      events.lapCompleted = newCompletedLaps;

      if (newCompletedLaps >= session.totalLaps) {
        session.playerFinishTimeSec = session.raceTimeSec;
        session.phase = 'finished';
        events.raceJustFinished = true;
      } else {
        session.currentLap = newCompletedLaps + 1;
        session.lapNotice =
          session.currentLap === session.totalLaps
            ? 'FINAL LAP'
            : `LAP ${session.currentLap} / ${session.totalLaps}`;
        session.lapNoticeTimer = 2.2;
      }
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
