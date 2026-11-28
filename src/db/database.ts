import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { CarSeries } from '../game/carFactory';
import type { CareerState } from '../game/career';
import type { TireCompound } from '../game/physics';
import type { AiDifficulty } from '../game/rivals';
import type {
  DatabaseStats,
  DbApiRequest,
  DbApiResponse,
  DriverProfileRecord,
  LeaderboardEntry,
  RaceModeType,
  RaceResultInput,
  RaceResultRecord,
} from './types';

const FIA_POINTS_TABLE = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
const ALLOWED_SERIES = new Set<CarSeries>(['f4', 'f3', 'f2', 'f1']);
const ALLOWED_COMPOUNDS = new Set<TireCompound>(['soft', 'medium', 'hard', 'inter', 'wet']);
const ALLOWED_MODES = new Set<RaceModeType>(['quick', 'career', 'multiplayer']);
const ALLOWED_DIFFICULTIES = new Set<AiDifficulty>(['easy', 'medium', 'pro']);

function sanitizeId(raw: string, fallback = 'driver_anon'): string {
  const clean = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 48);
  return clean.length >= 3 ? clean : fallback;
}

function sanitizeName(raw: string): string {
  const clean = String(raw || '')
    .replace(/[^\w\s.-]/g, '')
    .trim()
    .slice(0, 24);
  return clean.length > 0 ? clean : 'APEX DRIVER';
}

function sanitizeTrackSlug(raw: string): string {
  const clean = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 40);
  return clean.length > 0 ? clean : 'silverstone';
}

function sanitizeLiveryId(raw: string): string {
  const clean = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 32);
  return clean.length > 0 ? clean : 'ferrari';
}

export function computePointsForFinish(position: number, retired: boolean): number {
  if (retired || position < 1 || position > FIA_POINTS_TABLE.length) return 0;
  return FIA_POINTS_TABLE[position - 1];
}

function resolveDefaultDbPath(): string {
  if (process.env.APEX_DB_PATH) {
    return process.env.APEX_DB_PATH;
  }
  // Vercel Serverless Functions have a read-only deployment root, so use /tmp there
  if (process.env.VERCEL === '1' || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return path.join(os.tmpdir(), 'apex_gp.sqlite');
  }
  return path.resolve(process.cwd(), 'data', 'apex_gp.sqlite');
}

export class ApexDatabase {
  private db: DatabaseSync;
  public readonly dbPath: string;
  public readonly engine: 'sqlite' | 'memory';

  constructor(customPath?: string) {
    const targetPath = customPath ?? resolveDefaultDbPath();
    if (targetPath === ':memory:') {
      this.dbPath = ':memory:';
      this.engine = 'sqlite';
      this.db = new DatabaseSync(':memory:');
    } else {
      let resolvedPath = targetPath;
      try {
        const dir = path.dirname(resolvedPath);
        fs.mkdirSync(dir, { recursive: true });
        this.db = new DatabaseSync(resolvedPath);
        this.dbPath = resolvedPath;
        this.engine = 'sqlite';
      } catch {
        // Fallback to OS temp directory or in-memory SQLite if disk is read-only
        try {
          resolvedPath = path.join(os.tmpdir(), 'apex_gp.sqlite');
          this.db = new DatabaseSync(resolvedPath);
          this.dbPath = resolvedPath;
          this.engine = 'sqlite';
        } catch {
          this.db = new DatabaseSync(':memory:');
          this.dbPath = ':memory:';
          this.engine = 'memory';
        }
      }
    }

    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;

      CREATE TABLE IF NOT EXISTS drivers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        livery_id TEXT NOT NULL DEFAULT 'ferrari',
        series TEXT NOT NULL DEFAULT 'f1',
        total_races INTEGER NOT NULL DEFAULT 0,
        wins INTEGER NOT NULL DEFAULT 0,
        podiums INTEGER NOT NULL DEFAULT 0,
        total_points INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS race_results (
        id TEXT PRIMARY KEY,
        driver_id TEXT NOT NULL,
        driver_name TEXT NOT NULL,
        track_slug TEXT NOT NULL,
        series TEXT NOT NULL,
        livery_id TEXT NOT NULL,
        mode TEXT NOT NULL,
        position INTEGER NOT NULL,
        total_cars INTEGER NOT NULL,
        laps INTEGER NOT NULL,
        race_time_sec REAL NOT NULL,
        best_lap_sec REAL,
        tire_compound TEXT NOT NULL,
        ai_difficulty TEXT NOT NULL,
        retired INTEGER NOT NULL DEFAULT 0,
        points_awarded INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_race_leaderboard
        ON race_results (track_slug, series, retired, best_lap_sec);

      CREATE INDEX IF NOT EXISTS idx_race_driver_recent
        ON race_results (driver_id, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_race_recent
        ON race_results (created_at DESC);

      CREATE TABLE IF NOT EXISTS career_saves (
        driver_id TEXT PRIMARY KEY,
        driver_name TEXT NOT NULL,
        series TEXT NOT NULL,
        season_number INTEGER NOT NULL,
        super_licence_points INTEGER NOT NULL,
        career_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
  }

  public upsertDriverProfile(
    driverId: string,
    driverName: string,
    liveryId = 'ferrari',
    series: CarSeries = 'f1'
  ): DriverProfileRecord {
    const id = sanitizeId(driverId);
    const name = sanitizeName(driverName);
    const liv = sanitizeLiveryId(liveryId);
    const ser: CarSeries = ALLOWED_SERIES.has(series) ? series : 'f1';
    const now = Date.now();

    this.db
      .prepare(
        `INSERT INTO drivers (id, name, livery_id, series, total_races, wins, podiums, total_points, updated_at)
         VALUES (?, ?, ?, ?, 0, 0, 0, 0, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           livery_id = excluded.livery_id,
           series = excluded.series,
           updated_at = excluded.updated_at`
      )
      .run(id, name, liv, ser, now);

    return this.getDriverProfile(id)!;
  }

  public recordRaceResult(input: RaceResultInput): RaceResultRecord {
    const now = Date.now();
    const id = `race_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const driverId = sanitizeId(input.driverId);
    const driverName = sanitizeName(input.driverName);
    const trackSlug = sanitizeTrackSlug(input.trackSlug);
    const series: CarSeries = ALLOWED_SERIES.has(input.series) ? input.series : 'f1';
    const liveryId = sanitizeLiveryId(input.liveryId);
    const mode: RaceModeType = ALLOWED_MODES.has(input.mode) ? input.mode : 'quick';
    const tireCompound: TireCompound = ALLOWED_COMPOUNDS.has(input.tireCompound)
      ? input.tireCompound
      : 'soft';
    const aiDifficulty: AiDifficulty = ALLOWED_DIFFICULTIES.has(input.aiDifficulty)
      ? input.aiDifficulty
      : 'easy';
    const totalCars = Math.max(1, Math.min(30, Math.round(Number(input.totalCars) || 23)));
    const position = Math.max(1, Math.min(totalCars, Math.round(Number(input.position) || totalCars)));
    const laps = Math.max(1, Math.min(100, Math.round(Number(input.laps) || 3)));
    const raceTimeSec = Math.max(0, Number(input.raceTimeSec) || 0);
    const bestLapSec =
      input.bestLapSec !== null &&
      Number.isFinite(Number(input.bestLapSec)) &&
      Number(input.bestLapSec) > 5
        ? Number(input.bestLapSec)
        : null;
    const retired = Boolean(input.retired);
    const pointsAwarded = computePointsForFinish(position, retired);

    this.db
      .prepare(
        `INSERT INTO race_results (
          id, driver_id, driver_name, track_slug, series, livery_id, mode,
          position, total_cars, laps, race_time_sec, best_lap_sec,
          tire_compound, ai_difficulty, retired, points_awarded, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        driverId,
        driverName,
        trackSlug,
        series,
        liveryId,
        mode,
        position,
        totalCars,
        laps,
        raceTimeSec,
        bestLapSec,
        tireCompound,
        aiDifficulty,
        retired ? 1 : 0,
        pointsAwarded,
        now
      );

    const winInc = !retired && position === 1 ? 1 : 0;
    const podiumInc = !retired && position <= 3 ? 1 : 0;
    this.db
      .prepare(
        `INSERT INTO drivers (id, name, livery_id, series, total_races, wins, podiums, total_points, updated_at)
         VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           livery_id = excluded.livery_id,
           series = excluded.series,
           total_races = drivers.total_races + 1,
           wins = drivers.wins + excluded.wins,
           podiums = drivers.podiums + excluded.podiums,
           total_points = drivers.total_points + excluded.total_points,
           updated_at = excluded.updated_at`
      )
      .run(driverId, driverName, liveryId, series, winInc, podiumInc, pointsAwarded, now);

    return {
      id,
      driverId,
      driverName,
      trackSlug,
      series,
      liveryId,
      mode,
      position,
      totalCars,
      laps,
      raceTimeSec,
      bestLapSec,
      tireCompound,
      aiDifficulty,
      retired,
      pointsAwarded,
      createdAt: now,
    };
  }

  public getTrackLeaderboard(
    trackSlug: string,
    series?: CarSeries | 'all',
    limit = 20
  ): LeaderboardEntry[] {
    const slug = sanitizeTrackSlug(trackSlug);
    const lim = Math.max(1, Math.min(50, Math.round(limit)));
    const filterSeries = series && series !== 'all' && ALLOWED_SERIES.has(series) ? series : null;

    const sql = filterSeries
      ? `SELECT id, driver_id, driver_name, track_slug, series, livery_id,
                best_lap_sec, race_time_sec, position, tire_compound, mode, created_at
         FROM race_results
         WHERE track_slug = ? AND series = ? AND retired = 0 AND best_lap_sec IS NOT NULL AND best_lap_sec > 5
         ORDER BY best_lap_sec ASC, created_at ASC
         LIMIT ?`
      : `SELECT id, driver_id, driver_name, track_slug, series, livery_id,
                best_lap_sec, race_time_sec, position, tire_compound, mode, created_at
         FROM race_results
         WHERE track_slug = ? AND retired = 0 AND best_lap_sec IS NOT NULL AND best_lap_sec > 5
         ORDER BY best_lap_sec ASC, created_at ASC
         LIMIT ?`;

    const rows = (
      filterSeries
        ? this.db.prepare(sql).all(slug, filterSeries, lim)
        : this.db.prepare(sql).all(slug, lim)
    ) as Array<Record<string, unknown>>;

    return rows.map((r, idx) => ({
      rank: idx + 1,
      id: String(r.id),
      driverId: String(r.driver_id),
      driverName: String(r.driver_name),
      trackSlug: String(r.track_slug),
      series: r.series as CarSeries,
      liveryId: String(r.livery_id),
      bestLapSec: Number(r.best_lap_sec),
      raceTimeSec: Number(r.race_time_sec),
      position: Number(r.position),
      tireCompound: r.tire_compound as TireCompound,
      mode: r.mode as RaceModeType,
      createdAt: Number(r.created_at),
    }));
  }

  public getRecentRaces(driverId?: string, limit = 20): RaceResultRecord[] {
    const lim = Math.max(1, Math.min(50, Math.round(limit)));
    const cleanDriver = driverId ? sanitizeId(driverId, '') : '';
    const rows = (
      cleanDriver
        ? this.db
            .prepare(
              `SELECT * FROM race_results
               WHERE driver_id = ?
               ORDER BY created_at DESC
               LIMIT ?`
            )
            .all(cleanDriver, lim)
        : this.db
            .prepare(
              `SELECT * FROM race_results
               ORDER BY created_at DESC
               LIMIT ?`
            )
            .all(lim)
    ) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      driverId: String(r.driver_id),
      driverName: String(r.driver_name),
      trackSlug: String(r.track_slug),
      series: r.series as CarSeries,
      liveryId: String(r.livery_id),
      mode: r.mode as RaceModeType,
      position: Number(r.position),
      totalCars: Number(r.total_cars),
      laps: Number(r.laps),
      raceTimeSec: Number(r.race_time_sec),
      bestLapSec: r.best_lap_sec !== null && r.best_lap_sec !== undefined ? Number(r.best_lap_sec) : null,
      tireCompound: r.tire_compound as TireCompound,
      aiDifficulty: r.ai_difficulty as AiDifficulty,
      retired: Number(r.retired) === 1,
      pointsAwarded: Number(r.points_awarded),
      createdAt: Number(r.created_at),
    }));
  }

  public getDriverProfile(driverId: string): DriverProfileRecord | null {
    const id = sanitizeId(driverId, '');
    if (!id) return null;
    const row = this.db.prepare(`SELECT * FROM drivers WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;

    const bestLapRow = this.db
      .prepare(
        `SELECT COUNT(DISTINCT track_slug) AS cnt
         FROM race_results
         WHERE driver_id = ? AND retired = 0 AND best_lap_sec IS NOT NULL`
      )
      .get(id) as Record<string, unknown> | undefined;

    return {
      id: String(row.id),
      name: String(row.name),
      liveryId: String(row.livery_id),
      series: row.series as CarSeries,
      totalRaces: Number(row.total_races),
      wins: Number(row.wins),
      podiums: Number(row.podiums),
      totalPoints: Number(row.total_points),
      bestLapCount: Number(bestLapRow?.cnt ?? 0),
      updatedAt: Number(row.updated_at),
    };
  }

  public saveCareer(driverId: string, career: CareerState): void {
    const id = sanitizeId(driverId);
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO career_saves (driver_id, driver_name, series, season_number, super_licence_points, career_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(driver_id) DO UPDATE SET
           driver_name = excluded.driver_name,
           series = excluded.series,
           season_number = excluded.season_number,
           super_licence_points = excluded.super_licence_points,
           career_json = excluded.career_json,
           updated_at = excluded.updated_at`
      )
      .run(
        id,
        sanitizeName(career.driverName),
        ALLOWED_SERIES.has(career.series) ? career.series : 'f4',
        Math.max(1, Math.round(Number(career.seasonNumber) || 1)),
        Math.max(0, Math.round(Number(career.superLicencePoints) || 0)),
        JSON.stringify(career),
        now
      );
  }

  public loadCareer(driverId: string): CareerState | null {
    const id = sanitizeId(driverId, '');
    if (!id) return null;
    const row = this.db
      .prepare(`SELECT career_json FROM career_saves WHERE driver_id = ?`)
      .get(id) as Record<string, unknown> | undefined;
    if (!row || typeof row.career_json !== 'string') return null;
    try {
      const parsed = JSON.parse(row.career_json) as CareerState;
      return parsed && typeof parsed.version === 'number' && parsed.version >= 1 && Array.isArray(parsed.standings)
        ? parsed
        : null;
    } catch {
      return null;
    }
  }

  public deleteCareer(driverId: string): void {
    const id = sanitizeId(driverId, '');
    if (!id) return;
    this.db.prepare(`DELETE FROM career_saves WHERE driver_id = ?`).run(id);
  }

  public getStats(): DatabaseStats {
    const races = this.db.prepare(`SELECT COUNT(*) AS c FROM race_results`).get() as Record<string, unknown>;
    const drivers = this.db.prepare(`SELECT COUNT(*) AS c FROM drivers`).get() as Record<string, unknown>;
    const careers = this.db.prepare(`SELECT COUNT(*) AS c FROM career_saves`).get() as Record<string, unknown>;
    const tracks = this.db
      .prepare(`SELECT COUNT(DISTINCT track_slug) AS c FROM race_results`)
      .get() as Record<string, unknown>;

    return {
      engine: this.engine,
      totalRaces: Number(races?.c ?? 0),
      totalDrivers: Number(drivers?.c ?? 0),
      totalCareers: Number(careers?.c ?? 0),
      tracksRecorded: Number(tracks?.c ?? 0),
      dbPath: this.dbPath,
    };
  }

  public close(): void {
    this.db.close();
  }
}

let sharedDb: ApexDatabase | null = null;

export function getSharedDatabase(): ApexDatabase {
  if (!sharedDb) {
    sharedDb = new ApexDatabase();
  }
  return sharedDb;
}

export function handleDbGet(
  params: {
    action?: string;
    track?: string;
    series?: string;
    driverId?: string;
    limit?: number;
  },
  db: ApexDatabase = getSharedDatabase()
): DbApiResponse {
  const action = params.action || 'stats';
  const serverTimeMs = Date.now();

  if (action === 'stats') {
    return { ok: true, stats: db.getStats(), serverTimeMs };
  }

  if (action === 'leaderboard') {
    const trackSlug = params.track || 'silverstone';
    const series = (params.series as CarSeries | 'all' | undefined) ?? 'all';
    const limit = params.limit ?? 20;
    return {
      ok: true,
      leaderboard: db.getTrackLeaderboard(trackSlug, series, limit),
      stats: db.getStats(),
      serverTimeMs,
    };
  }

  if (action === 'history') {
    const limit = params.limit ?? 25;
    const history = db.getRecentRaces(params.driverId || undefined, limit);
    const profile = params.driverId ? db.getDriverProfile(params.driverId) : null;
    return {
      ok: true,
      history,
      profile,
      stats: db.getStats(),
      serverTimeMs,
    };
  }

  if (action === 'career') {
    if (!params.driverId) {
      return { ok: false, error: 'Missing driverId', serverTimeMs };
    }
    return {
      ok: true,
      career: db.loadCareer(params.driverId),
      profile: db.getDriverProfile(params.driverId),
      serverTimeMs,
    };
  }

  return { ok: false, error: `Unknown DB query action: ${action}`, serverTimeMs };
}

export function handleDbPost(
  body: DbApiRequest,
  db: ApexDatabase = getSharedDatabase()
): DbApiResponse {
  const serverTimeMs = Date.now();
  if (!body || typeof body !== 'object' || !('action' in body)) {
    return { ok: false, error: 'Invalid database request payload', serverTimeMs };
  }

  if (body.action === 'record_race') {
    if (!body.result || typeof body.result !== 'object') {
      return { ok: false, error: 'Missing race result payload', serverTimeMs };
    }
    const record = db.recordRaceResult(body.result);
    const profile = db.getDriverProfile(record.driverId);
    return { ok: true, record, profile, stats: db.getStats(), serverTimeMs };
  }

  if (body.action === 'update_profile') {
    const profile = db.upsertDriverProfile(
      body.driverId,
      body.driverName,
      body.liveryId,
      body.series
    );
    return { ok: true, profile, serverTimeMs };
  }

  if (body.action === 'save_career') {
    if (!body.driverId || !body.career) {
      return { ok: false, error: 'Missing driverId or career payload', serverTimeMs };
    }
    db.saveCareer(body.driverId, body.career);
    return { ok: true, stats: db.getStats(), serverTimeMs };
  }

  if (body.action === 'delete_career') {
    if (!body.driverId) {
      return { ok: false, error: 'Missing driverId', serverTimeMs };
    }
    db.deleteCareer(body.driverId);
    return { ok: true, stats: db.getStats(), serverTimeMs };
  }

  return { ok: false, error: 'Unsupported database action', serverTimeMs };
}
