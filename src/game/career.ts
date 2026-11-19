import type { CarSeries } from './carFactory';
import { SHOWCASE_LIVERIES, type CarLivery } from './liveries';
import { TRACK_CATALOG, getTrackCatalogEntry } from './tracksCatalog';

export type SkillTier = 'S' | 'A' | 'B' | 'C';

export interface RealDriverEntry {
  id: string;
  name: string;
  code: string;
  number: number;
  teamId: string;
  teamName: string;
  powerUnit: string;
  tier: SkillTier;
  aggression: number; // 0.45..0.95
  brakingSkill: number; // 0.90..1.05
  consistency: number; // 0.80..0.98
}

/**
 * The complete 22 real 2026 Formula 1 grid (11 teams × 2 drivers).
 * Sourced directly from the 2026 plan (§3):
 * S ≈ 0.97–1.00 pace, A ≈ 0.93–0.96, B ≈ 0.88–0.92, C ≈ 0.82–0.87.
 */
export const REAL_2026_DRIVERS: RealDriverEntry[] = [
  { id: 'ver', name: 'Max Verstappen', code: 'VER', number: 3, teamId: 'red-bull', teamName: 'Red Bull Racing', powerUnit: 'Red Bull Ford', tier: 'S', aggression: 0.94, brakingSkill: 1.05, consistency: 0.98 },
  { id: 'nor', name: 'Lando Norris', code: 'NOR', number: 1, teamId: 'mclaren', teamName: 'McLaren', powerUnit: 'Mercedes', tier: 'S', aggression: 0.80, brakingSkill: 1.03, consistency: 0.97 },
  { id: 'ant', name: 'Andrea Kimi Antonelli', code: 'ANT', number: 12, teamId: 'mercedes', teamName: 'Mercedes', powerUnit: 'Mercedes', tier: 'S', aggression: 0.88, brakingSkill: 1.01, consistency: 0.92 },
  { id: 'rus', name: 'George Russell', code: 'RUS', number: 63, teamId: 'mercedes', teamName: 'Mercedes', powerUnit: 'Mercedes', tier: 'S', aggression: 0.78, brakingSkill: 1.02, consistency: 0.97 },
  { id: 'lec', name: 'Charles Leclerc', code: 'LEC', number: 16, teamId: 'ferrari', teamName: 'Ferrari', powerUnit: 'Ferrari', tier: 'S', aggression: 0.90, brakingSkill: 1.04, consistency: 0.95 },

  { id: 'pia', name: 'Oscar Piastri', code: 'PIA', number: 81, teamId: 'mclaren', teamName: 'McLaren', powerUnit: 'Mercedes', tier: 'A', aggression: 0.79, brakingSkill: 1.01, consistency: 0.98 },
  { id: 'ham', name: 'Lewis Hamilton', code: 'HAM', number: 44, teamId: 'ferrari', teamName: 'Ferrari', powerUnit: 'Ferrari', tier: 'A', aggression: 0.86, brakingSkill: 1.04, consistency: 0.96 },
  { id: 'had', name: 'Isack Hadjar', code: 'HAD', number: 6, teamId: 'red-bull', teamName: 'Red Bull Racing', powerUnit: 'Red Bull Ford', tier: 'A', aggression: 0.87, brakingSkill: 0.99, consistency: 0.91 },
  { id: 'alb', name: 'Alex Albon', code: 'ALB', number: 23, teamId: 'williams', teamName: 'Williams', powerUnit: 'Mercedes', tier: 'A', aggression: 0.72, brakingSkill: 0.98, consistency: 0.95 },
  { id: 'sai', name: 'Carlos Sainz', code: 'SAI', number: 55, teamId: 'williams', teamName: 'Williams', powerUnit: 'Mercedes', tier: 'A', aggression: 0.82, brakingSkill: 1.00, consistency: 0.96 },

  { id: 'alo', name: 'Fernando Alonso', code: 'ALO', number: 14, teamId: 'aston-martin', teamName: 'Aston Martin', powerUnit: 'Honda', tier: 'B', aggression: 0.91, brakingSkill: 1.03, consistency: 0.97 },
  { id: 'gas', name: 'Pierre Gasly', code: 'GAS', number: 10, teamId: 'alpine', teamName: 'Alpine', powerUnit: 'Mercedes', tier: 'B', aggression: 0.77, brakingSkill: 0.97, consistency: 0.93 },
  { id: 'oco', name: 'Esteban Ocon', code: 'OCO', number: 31, teamId: 'haas', teamName: 'Haas', powerUnit: 'Ferrari', tier: 'B', aggression: 0.89, brakingSkill: 0.97, consistency: 0.92 },
  { id: 'bea', name: 'Oliver Bearman', code: 'BEA', number: 87, teamId: 'haas', teamName: 'Haas', powerUnit: 'Ferrari', tier: 'B', aggression: 0.84, brakingSkill: 0.96, consistency: 0.89 },
  { id: 'hul', name: 'Nico Hülkenberg', code: 'HUL', number: 27, teamId: 'audi', teamName: 'Audi', powerUnit: 'Audi', tier: 'B', aggression: 0.75, brakingSkill: 0.98, consistency: 0.95 },
  { id: 'law', name: 'Liam Lawson', code: 'LAW', number: 30, teamId: 'racing-bulls', teamName: 'Racing Bulls', powerUnit: 'Red Bull Ford', tier: 'B', aggression: 0.88, brakingSkill: 0.97, consistency: 0.90 },

  { id: 'str', name: 'Lance Stroll', code: 'STR', number: 18, teamId: 'aston-martin', teamName: 'Aston Martin', powerUnit: 'Honda', tier: 'C', aggression: 0.76, brakingSkill: 0.93, consistency: 0.84 },
  { id: 'col', name: 'Franco Colapinto', code: 'COL', number: 43, teamId: 'alpine', teamName: 'Alpine', powerUnit: 'Mercedes', tier: 'C', aggression: 0.83, brakingSkill: 0.94, consistency: 0.85 },
  { id: 'bor', name: 'Gabriel Bortoleto', code: 'BOR', number: 5, teamId: 'audi', teamName: 'Audi', powerUnit: 'Audi', tier: 'C', aggression: 0.78, brakingSkill: 0.95, consistency: 0.87 },
  { id: 'lin', name: 'Arvid Lindblad', code: 'LIN', number: 41, teamId: 'racing-bulls', teamName: 'Racing Bulls', powerUnit: 'Red Bull Ford', tier: 'C', aggression: 0.85, brakingSkill: 0.94, consistency: 0.84 },
  { id: 'bot', name: 'Valtteri Bottas', code: 'BOT', number: 77, teamId: 'cadillac', teamName: 'Cadillac', powerUnit: 'Ferrari', tier: 'C', aggression: 0.65, brakingSkill: 0.96, consistency: 0.93 },
  { id: 'per', name: 'Sergio Pérez', code: 'PER', number: 11, teamId: 'cadillac', teamName: 'Cadillac', powerUnit: 'Ferrari', tier: 'C', aggression: 0.79, brakingSkill: 0.95, consistency: 0.88 },
];

export function getDriverLivery(teamId: string): CarLivery {
  return SHOWCASE_LIVERIES.find((l) => l.id === teamId) ?? SHOWCASE_LIVERIES[0];
}

export type RaceFormat = 'race1' | 'race2' | 'race3' | 'sprint' | 'feature' | 'grand_prix';

export interface CareerRaceEvent {
  index: number; // 0-based index within the season
  roundNumber: number;
  trackSlug: string;
  format: RaceFormat;
  formatLabel: string;
  defaultLaps: number;
  fullLaps: number;
}

export interface SeriesCalendarSpec {
  series: CarSeries;
  title: string;
  shortTitle: string;
  rounds: number;
  totalRaces: number;
  defaultLaps: number;
  superLicenceTitlePts: number;
  events: CareerRaceEvent[];
}

function buildSeriesEvents(
  trackSlugs: string[],
  formats: Array<{ format: RaceFormat; label: string; defaultLaps: number }>
): CareerRaceEvent[] {
  const events: CareerRaceEvent[] = [];
  let idx = 0;
  for (let r = 0; r < trackSlugs.length; r++) {
    const slug = trackSlugs[r];
    const meta = getTrackCatalogEntry(slug);
    for (let f = 0; f < formats.length; f++) {
      const fmt = formats[f];
      events.push({
        index: idx++,
        roundNumber: r + 1,
        trackSlug: slug,
        format: fmt.format,
        formatLabel: fmt.label,
        defaultLaps: fmt.defaultLaps,
        fullLaps: fmt.format === 'sprint' ? Math.max(8, Math.round(meta.laps * 0.35)) : meta.laps,
      });
    }
  }
  return events;
}

const F4_TRACKS = ['melbourne', 'barcelona', 'red-bull-ring', 'silverstone', 'spa', 'monza', 'zandvoort'];
const F3_TRACKS = ['melbourne', 'monaco', 'barcelona', 'red-bull-ring', 'silverstone', 'spa', 'hungaroring', 'monza', 'madring', 'bahrain'];
const F2_TRACKS = [
  'melbourne', 'miami', 'montreal', 'monaco', 'barcelona', 'red-bull-ring', 'silverstone',
  'spa', 'hungaroring', 'monza', 'madring', 'baku', 'lusail', 'yas-marina',
];
const F1_TRACKS = TRACK_CATALOG.filter((t) => !t.isBonus).map((t) => t.slug); // 24 official 2026 F1 tracks

export const CAREER_CALENDARS: Record<CarSeries, SeriesCalendarSpec> = {
  f4: {
    series: 'f4',
    title: 'FIA Formula 4 Championship',
    shortTitle: 'F4',
    rounds: 7,
    totalRaces: 21,
    defaultLaps: 3,
    superLicenceTitlePts: 12,
    events: buildSeriesEvents(F4_TRACKS, [
      { format: 'race1', label: 'Race 1', defaultLaps: 3 },
      { format: 'race2', label: 'Race 2', defaultLaps: 3 },
      { format: 'race3', label: 'Race 3', defaultLaps: 3 },
    ]),
  },
  f3: {
    series: 'f3',
    title: 'FIA Formula 3 Championship',
    shortTitle: 'F3',
    rounds: 10,
    totalRaces: 20,
    defaultLaps: 3,
    superLicenceTitlePts: 30,
    events: buildSeriesEvents(F3_TRACKS, [
      { format: 'sprint', label: 'Sprint', defaultLaps: 3 },
      { format: 'feature', label: 'Feature', defaultLaps: 3 },
    ]),
  },
  f2: {
    series: 'f2',
    title: 'FIA Formula 2 Championship',
    shortTitle: 'F2',
    rounds: 14,
    totalRaces: 28,
    defaultLaps: 3,
    superLicenceTitlePts: 40,
    events: buildSeriesEvents(F2_TRACKS, [
      { format: 'sprint', label: 'Sprint', defaultLaps: 3 },
      { format: 'feature', label: 'Feature', defaultLaps: 3 },
    ]),
  },
  f1: {
    series: 'f1',
    title: 'FIA Formula 1 World Championship',
    shortTitle: 'F1',
    rounds: 24,
    totalRaces: 24,
    defaultLaps: 5,
    superLicenceTitlePts: 40,
    events: buildSeriesEvents(F1_TRACKS, [
      { format: 'grand_prix', label: 'Grand Prix', defaultLaps: 5 },
    ]),
  },
};

export const TOTAL_CAREER_LADDER_RACES =
  CAREER_CALENDARS.f4.totalRaces +
  CAREER_CALENDARS.f3.totalRaces +
  CAREER_CALENDARS.f2.totalRaces +
  CAREER_CALENDARS.f1.totalRaces; // 21 + 20 + 28 + 24 = 93 races

export const SERIES_LADDER: CarSeries[] = ['f4', 'f3', 'f2', 'f1'];

export interface CareerDriverStanding {
  id: string; // 'player' or RealDriverEntry.id
  name: string;
  code: string;
  teamName: string;
  swatchHex: string;
  isPlayer: boolean;
  points: number;
  wins: number;
  podiums: number;
  bestFinish: number;
  rivalryHeat: number; // 0..100 season-long rivalry intensity with player
}

export interface SeasonHistoryEntry {
  seasonNumber: number;
  series: CarSeries;
  finalPosition: number;
  points: number;
  wins: number;
  outcome: 'promoted' | 'champion_promoted' | 'f1_champion' | 'retained' | 'repeated';
  superLicenceAwarded: number;
}

export interface CareerState {
  version: number;
  created: boolean;
  driverName: string;
  driverCode: string;
  liveryId: string;
  series: CarSeries;
  seasonNumber: number;
  seasonsInCurrentSeries: number;
  raceIndex: number; // 0..events.length
  fullRaceLength: boolean;
  superLicencePoints: number;
  standings: CareerDriverStanding[];
  history: SeasonHistoryEntry[];
  lastSeasonSummary: SeasonHistoryEntry | null;
  lastRaceAward: {
    position: number;
    pointsEarned: number;
    fastestLapBonus: boolean;
    retired: boolean;
    rivalHeated: string[];
  } | null;
}

const STORAGE_KEY = 'apex_gp_career_v2';

const GP_POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
const SPRINT_POINTS = [10, 8, 6, 5, 4, 3, 2, 1];

export function computePointsForPosition(
  position: number,
  format: RaceFormat,
  hasFastestLap: boolean,
  retired: boolean
): number {
  if (retired || position < 1) return 0;
  const isSprint = format === 'sprint';
  const table = isSprint ? SPRINT_POINTS : GP_POINTS;
  const base = position <= table.length ? table[position - 1] : 0;
  const flBonus = hasFastestLap && position <= table.length ? 1 : 0;
  return base + flBonus;
}

export function computeSuperLicencePoints(series: CarSeries, finalPosition: number): number {
  const tables: Record<CarSeries, number[]> = {
    f4: [12, 10, 7, 5, 3, 2, 1],
    f3: [30, 25, 20, 15, 12, 9, 7, 5, 3, 2],
    f2: [40, 40, 40, 30, 20, 10, 8, 6, 4, 3],
    f1: [40, 40, 40, 40, 40, 40, 40, 40, 40, 40],
  };
  const t = tables[series];
  if (finalPosition >= 1 && finalPosition <= t.length) {
    return t[finalPosition - 1];
  }
  return 0;
}

function buildFreshStandings(
  driverName: string,
  driverCode: string,
  liveryId: string,
  previousRivalryHeat?: Record<string, number>
): CareerDriverStanding[] {
  const playerLivery = SHOWCASE_LIVERIES.find((l) => l.id === liveryId) ?? SHOWCASE_LIVERIES[3];
  const rows: CareerDriverStanding[] = [
    {
      id: 'player',
      name: driverName.trim() || 'Alex Mercer',
      code: driverCode.trim().toUpperCase().slice(0, 3) || 'YOU',
      teamName: playerLivery.teamName,
      swatchHex: playerLivery.swatchHex,
      isPlayer: true,
      points: 0,
      wins: 0,
      podiums: 0,
      bestFinish: 23,
      rivalryHeat: 0,
    },
  ];

  for (const d of REAL_2026_DRIVERS) {
    const liv = getDriverLivery(d.teamId);
    const carriedHeat = previousRivalryHeat ? Math.round((previousRivalryHeat[d.id] ?? 0) * 0.45) : 0;
    rows.push({
      id: d.id,
      name: d.name,
      code: d.code,
      teamName: d.teamName,
      swatchHex: liv.swatchHex,
      isPlayer: false,
      points: 0,
      wins: 0,
      podiums: 0,
      bestFinish: 23,
      rivalryHeat: carriedHeat,
    });
  }
  return rows;
}

export function createNewCareer(
  driverName = 'Alex Mercer',
  liveryId = 'ferrari',
  startingSeries: CarSeries = 'f4'
): CareerState {
  const cleanName = driverName.trim() || 'Alex Mercer';
  const parts = cleanName.split(/\s+/);
  const code = (parts[parts.length - 1] || cleanName).slice(0, 3).toUpperCase();
  return {
    version: 2,
    created: true,
    driverName: cleanName,
    driverCode: code,
    liveryId,
    series: startingSeries,
    seasonNumber: 1,
    seasonsInCurrentSeries: 1,
    raceIndex: 0,
    fullRaceLength: false,
    superLicencePoints: startingSeries === 'f1' ? 40 : 0,
    standings: buildFreshStandings(cleanName, code, liveryId),
    history: [],
    lastSeasonSummary: null,
    lastRaceAward: null,
  };
}

export function getNextCareerRace(career: CareerState): CareerRaceEvent {
  const cal = CAREER_CALENDARS[career.series];
  const idx = Math.max(0, Math.min(cal.events.length - 1, career.raceIndex));
  return cal.events[idx];
}

export function getRivalryHeatMap(career: CareerState | null): Record<string, number> {
  if (!career) return {};
  const map: Record<string, number> = {};
  for (const row of career.standings) {
    if (!row.isPlayer && row.rivalryHeat > 0) {
      map[row.id] = row.rivalryHeat;
    }
  }
  return map;
}

export function getSortedStandings(standings: CareerDriverStanding[]): CareerDriverStanding[] {
  return [...standings].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.podiums !== a.podiums) return b.podiums - a.podiums;
    return a.bestFinish - b.bestFinish;
  });
}

export interface CareerRaceResultInput {
  /** Ordered classification from P1..P23 with driver IDs ('player' or RealDriverEntry.id) */
  finishingOrderIds: string[];
  playerRetired: boolean;
  playerFastestLap: boolean;
  /** Rival IDs that battled wheel-to-wheel or made contact with the player during the race */
  battledRivalIds: string[];
}

/**
 * Pure career state transition after completing a career race:
 * Awards FIA points (+1 fastest lap), updates season-long rivalry heat,
 * advances the calendar, and resolves end-of-season promotion & Super Licence points.
 */
export function recordCareerRaceResult(
  prev: CareerState,
  result: CareerRaceResultInput
): CareerState {
  const cal = CAREER_CALENDARS[prev.series];
  const event = cal.events[Math.min(prev.raceIndex, cal.events.length - 1)];

  // Ensure every driver appears in finishing order
  const order = [...result.finishingOrderIds];
  for (const s of prev.standings) {
    if (!order.includes(s.id)) order.push(s.id);
  }

  // If player retired, place player at back for points classification
  let playerPos = order.indexOf('player') + 1;
  if (result.playerRetired) {
    const filtered = order.filter((id) => id !== 'player');
    filtered.push('player');
    order.length = 0;
    order.push(...filtered);
    playerPos = order.length;
  }

  const fastestLapHolderId = result.playerFastestLap && !result.playerRetired
    ? 'player'
    : order[0] === 'player'
    ? order[1] || 'ver'
    : order[0];

  const battledSet = new Set(result.battledRivalIds);
  const heatedCodes: string[] = [];

  const updatedStandings = prev.standings.map((row) => {
    const pos = order.indexOf(row.id) + 1;
    const isRetired = row.isPlayer && result.playerRetired;
    const hasFl = row.id === fastestLapHolderId;
    const pts = computePointsForPosition(pos, event.format, hasFl, isRetired);

    let nextHeat = row.rivalryHeat;
    if (!row.isPlayer) {
      // Natural slight cool-down between rounds
      nextHeat = Math.max(0, nextHeat - 4);
      // Close championship position finish near player increases rivalry heat
      if (!result.playerRetired && Math.abs(pos - playerPos) <= 2) {
        nextHeat = Math.min(100, nextHeat + 14);
      }
      // Direct wheel-to-wheel battles / contact ramp rivalry heat sharply
      if (battledSet.has(row.id)) {
        nextHeat = Math.min(100, nextHeat + 22);
        heatedCodes.push(row.code);
      }
    }

    return {
      ...row,
      points: row.points + pts,
      wins: row.wins + (!isRetired && pos === 1 ? 1 : 0),
      podiums: row.podiums + (!isRetired && pos <= 3 ? 1 : 0),
      bestFinish: !isRetired && pos < row.bestFinish ? pos : row.bestFinish,
      rivalryHeat: nextHeat,
    };
  });

  const sorted = getSortedStandings(updatedStandings);
  const playerPtsEarned = computePointsForPosition(
    playerPos,
    event.format,
    result.playerFastestLap,
    result.playerRetired
  );

  const nextRaceIndex = prev.raceIndex + 1;
  const seasonComplete = nextRaceIndex >= cal.events.length;

  const lastRaceAward = {
    position: playerPos,
    pointsEarned: playerPtsEarned,
    fastestLapBonus: result.playerFastestLap && !result.playerRetired && playerPtsEarned > 0,
    retired: result.playerRetired,
    rivalHeated: heatedCodes,
  };

  if (!seasonComplete) {
    return {
      ...prev,
      raceIndex: nextRaceIndex,
      standings: sorted,
      lastRaceAward,
      lastSeasonSummary: null,
    };
  }

  // Season finale completed -> resolve promotion, Super Licence points, and next season
  const finalPlayerIdx = sorted.findIndex((s) => s.isPlayer);
  const finalPlayerPos = finalPlayerIdx >= 0 ? finalPlayerIdx + 1 : sorted.length;
  const playerRow = sorted[finalPlayerIdx] ?? sorted[0];
  const slAwarded = computeSuperLicencePoints(prev.series, finalPlayerPos);
  const nextSuperLicence = Math.min(80, prev.superLicencePoints + slAwarded);

  const curLadderIdx = SERIES_LADDER.indexOf(prev.series);
  let nextSeries: CarSeries = prev.series;
  let nextSeasonsInSeries = prev.seasonsInCurrentSeries + 1;
  let outcome: SeasonHistoryEntry['outcome'] = 'repeated';

  if (prev.series === 'f1') {
    nextSeries = 'f1';
    outcome = finalPlayerPos === 1 ? 'f1_champion' : 'retained';
  } else if (finalPlayerPos <= 3) {
    // Top 3 promotes; F3 & F2 champions MUST move up (per FIA rule)
    nextSeries = SERIES_LADDER[Math.min(SERIES_LADDER.length - 1, curLadderIdx + 1)];
    nextSeasonsInSeries = 1;
    outcome = finalPlayerPos === 1 ? 'champion_promoted' : 'promoted';
  } else {
    nextSeries = prev.series;
    outcome = 'repeated';
  }

  const summary: SeasonHistoryEntry = {
    seasonNumber: prev.seasonNumber,
    series: prev.series,
    finalPosition: finalPlayerPos,
    points: playerRow.points,
    wins: playerRow.wins,
    outcome,
    superLicenceAwarded: slAwarded,
  };

  const carriedHeat: Record<string, number> = {};
  for (const s of sorted) {
    if (!s.isPlayer) carriedHeat[s.id] = s.rivalryHeat;
  }

  return {
    ...prev,
    series: nextSeries,
    seasonNumber: prev.seasonNumber + 1,
    seasonsInCurrentSeries: nextSeasonsInSeries,
    raceIndex: 0,
    superLicencePoints: nextSuperLicence,
    standings: buildFreshStandings(prev.driverName, prev.driverCode, prev.liveryId, carriedHeat),
    history: [...prev.history, summary],
    lastSeasonSummary: summary,
    lastRaceAward,
  };
}

export function saveCareerState(state: CareerState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota / private-mode restrictions
  }
}

export function loadCareerState(): CareerState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CareerState;
    if (!parsed || parsed.version !== 2 || !Array.isArray(parsed.standings)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearCareerState(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}
