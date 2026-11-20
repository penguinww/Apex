import type { CarSeries } from './carFactory';
import type { CareerState } from './career';
import type {
  DatabaseStats,
  DbApiResponse,
  DriverProfileRecord,
  LeaderboardEntry,
  RaceResultInput,
  RaceResultRecord,
} from '../db/types';

const DRIVER_ID_KEY = 'apex_gp_driver_id_v1';
const DRIVER_NAME_KEY = 'apex_gp_driver_name_v1';
const LOCAL_RACES_KEY = 'apex_gp_db_races_cache_v1';
const FIA_POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

export function getOrCreateDriverId(): string {
  try {
    const existing = window.localStorage.getItem(DRIVER_ID_KEY);
    if (existing && existing.length >= 6) return existing;
    const generated = `drv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    window.localStorage.setItem(DRIVER_ID_KEY, generated);
    return generated;
  } catch {
    return 'drv_local_guest';
  }
}

export function getStoredDriverName(): string {
  try {
    const saved = window.localStorage.getItem(DRIVER_NAME_KEY);
    if (saved && saved.trim().length > 0) return saved.trim().slice(0, 24);
  } catch {
    // ignore storage restrictions
  }
  return 'APEX DRIVER';
}

export function setStoredDriverName(name: string): string {
  const clean = name.replace(/[^\w\s.-]/g, '').trim().slice(0, 24) || 'APEX DRIVER';
  try {
    window.localStorage.setItem(DRIVER_NAME_KEY, clean);
  } catch {
    // ignore storage restrictions
  }
  return clean;
}

function readLocalRaces(): RaceResultRecord[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_RACES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RaceResultRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocalRaces(records: RaceResultRecord[]): void {
  try {
    window.localStorage.setItem(LOCAL_RACES_KEY, JSON.stringify(records.slice(0, 120)));
  } catch {
    // ignore storage quota errors
  }
}

function appendLocalRace(record: RaceResultRecord): void {
  const existing = readLocalRaces().filter((r) => r.id !== record.id);
  writeLocalRaces([record, ...existing]);
}

function computeLocalProfile(driverId: string, driverName: string): DriverProfileRecord {
  const all = readLocalRaces().filter((r) => r.driverId === driverId);
  const tracksWithBest = new Set<string>();
  let wins = 0;
  let podiums = 0;
  let totalPoints = 0;
  for (const r of all) {
    if (!r.retired && r.position === 1) wins++;
    if (!r.retired && r.position <= 3) podiums++;
    totalPoints += r.pointsAwarded;
    if (!r.retired && r.bestLapSec !== null) tracksWithBest.add(r.trackSlug);
  }
  return {
    id: driverId,
    name: driverName,
    liveryId: all[0]?.liveryId ?? 'ferrari',
    series: all[0]?.series ?? 'f1',
    totalRaces: all.length,
    wins,
    podiums,
    totalPoints,
    bestLapCount: tracksWithBest.size,
    updatedAt: all[0]?.createdAt ?? Date.now(),
  };
}

function computeLocalStats(): DatabaseStats {
  const all = readLocalRaces();
  const drivers = new Set(all.map((r) => r.driverId));
  const tracks = new Set(all.map((r) => r.trackSlug));
  return {
    engine: 'local',
    totalRaces: all.length,
    totalDrivers: Math.max(1, drivers.size),
    totalCareers: 0,
    tracksRecorded: tracks.size,
    dbPath: 'browser://localStorage',
  };
}

async function fetchDbJson(url: string, init?: RequestInit): Promise<DbApiResponse | null> {
  try {
    const res = await fetch(url, init);
    if (!res.ok) return null;
    const data = (await res.json()) as DbApiResponse;
    return data && typeof data.ok === 'boolean' ? data : null;
  } catch {
    return null;
  }
}

export async function recordRaceToDb(
  input: RaceResultInput
): Promise<{ record: RaceResultRecord; backend: DatabaseStats['engine'] }> {
  const resp = await fetchDbJson('/api/db', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'record_race', result: input }),
  });

  if (resp?.ok && resp.record) {
    appendLocalRace(resp.record);
    return { record: resp.record, backend: resp.stats?.engine ?? 'sqlite' };
  }

  const pts = !input.retired && input.position >= 1 && input.position <= FIA_POINTS.length
    ? FIA_POINTS[input.position - 1]
    : 0;
  const fallbackRecord: RaceResultRecord = {
    ...input,
    id: `local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    pointsAwarded: pts,
    createdAt: Date.now(),
  };
  appendLocalRace(fallbackRecord);
  return { record: fallbackRecord, backend: 'local' };
}

export async function updateDriverProfileInDb(
  driverId: string,
  driverName: string,
  liveryId?: string,
  series?: CarSeries
): Promise<DriverProfileRecord> {
  const cleanName = setStoredDriverName(driverName);
  const resp = await fetchDbJson('/api/db', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'update_profile',
      driverId,
      driverName: cleanName,
      liveryId,
      series,
    }),
  });
  if (resp?.ok && resp.profile) {
    return resp.profile;
  }
  return computeLocalProfile(driverId, cleanName);
}

export async function fetchTrackLeaderboardFromDb(
  trackSlug: string,
  series: CarSeries | 'all' = 'all',
  limit = 20
): Promise<{ entries: LeaderboardEntry[]; stats: DatabaseStats }> {
  const qs = new URLSearchParams({
    action: 'leaderboard',
    track: trackSlug,
    series,
    limit: String(limit),
  });
  const resp = await fetchDbJson(`/api/db?${qs.toString()}`);
  if (resp?.ok && resp.leaderboard) {
    return {
      entries: resp.leaderboard,
      stats: resp.stats ?? computeLocalStats(),
    };
  }

  const filtered = readLocalRaces()
    .filter(
      (r) =>
        r.trackSlug === trackSlug &&
        (series === 'all' || r.series === series) &&
        !r.retired &&
        r.bestLapSec !== null &&
        r.bestLapSec > 5
    )
    .sort((a, b) => (a.bestLapSec ?? 9999) - (b.bestLapSec ?? 9999))
    .slice(0, limit);

  return {
    entries: filtered.map((r, idx) => ({
      rank: idx + 1,
      id: r.id,
      driverId: r.driverId,
      driverName: r.driverName,
      trackSlug: r.trackSlug,
      series: r.series,
      liveryId: r.liveryId,
      bestLapSec: r.bestLapSec as number,
      raceTimeSec: r.raceTimeSec,
      position: r.position,
      tireCompound: r.tireCompound,
      mode: r.mode,
      createdAt: r.createdAt,
    })),
    stats: computeLocalStats(),
  };
}

export async function fetchDriverHistoryFromDb(
  driverId: string,
  driverName: string,
  limit = 25
): Promise<{
  history: RaceResultRecord[];
  profile: DriverProfileRecord;
  stats: DatabaseStats;
}> {
  const qs = new URLSearchParams({
    action: 'history',
    driverId,
    limit: String(limit),
  });
  const resp = await fetchDbJson(`/api/db?${qs.toString()}`);
  if (resp?.ok && resp.history) {
    return {
      history: resp.history,
      profile: resp.profile ?? computeLocalProfile(driverId, driverName),
      stats: resp.stats ?? computeLocalStats(),
    };
  }

  const localHistory = readLocalRaces()
    .filter((r) => r.driverId === driverId)
    .slice(0, limit);
  return {
    history: localHistory,
    profile: computeLocalProfile(driverId, driverName),
    stats: computeLocalStats(),
  };
}

export async function saveCareerToDb(driverId: string, career: CareerState): Promise<boolean> {
  const resp = await fetchDbJson('/api/db', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'save_career', driverId, career }),
  });
  return Boolean(resp?.ok);
}

export async function loadCareerFromDb(driverId: string): Promise<CareerState | null> {
  const qs = new URLSearchParams({ action: 'career', driverId });
  const resp = await fetchDbJson(`/api/db?${qs.toString()}`);
  return resp?.ok && resp.career ? resp.career : null;
}

export async function deleteCareerFromDb(driverId: string): Promise<boolean> {
  const resp = await fetchDbJson('/api/db', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'delete_career', driverId }),
  });
  return Boolean(resp?.ok);
}
