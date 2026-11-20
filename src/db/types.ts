import type { CarSeries } from '../game/carFactory';
import type { CareerState } from '../game/career';
import type { TireCompound } from '../game/physics';
import type { AiDifficulty } from '../game/rivals';

export type RaceModeType = 'quick' | 'career' | 'multiplayer';

export interface DriverProfileRecord {
  id: string;
  name: string;
  liveryId: string;
  series: CarSeries;
  totalRaces: number;
  wins: number;
  podiums: number;
  totalPoints: number;
  bestLapCount: number;
  updatedAt: number;
}

export interface RaceResultInput {
  driverId: string;
  driverName: string;
  trackSlug: string;
  series: CarSeries;
  liveryId: string;
  mode: RaceModeType;
  position: number;
  totalCars: number;
  laps: number;
  raceTimeSec: number;
  bestLapSec: number | null;
  tireCompound: TireCompound;
  aiDifficulty: AiDifficulty;
  retired: boolean;
}

export interface RaceResultRecord extends RaceResultInput {
  id: string;
  pointsAwarded: number;
  createdAt: number;
}

export interface LeaderboardEntry {
  rank: number;
  id: string;
  driverId: string;
  driverName: string;
  trackSlug: string;
  series: CarSeries;
  liveryId: string;
  bestLapSec: number;
  raceTimeSec: number;
  position: number;
  tireCompound: TireCompound;
  mode: RaceModeType;
  createdAt: number;
}

export interface CareerSaveRecord {
  driverId: string;
  driverName: string;
  series: CarSeries;
  seasonNumber: number;
  superLicencePoints: number;
  career: CareerState;
  updatedAt: number;
}

export interface DatabaseStats {
  engine: 'sqlite' | 'memory' | 'local';
  totalRaces: number;
  totalDrivers: number;
  totalCareers: number;
  tracksRecorded: number;
  dbPath: string;
}

export type DbApiRequest =
  | {
      action: 'record_race';
      result: RaceResultInput;
    }
  | {
      action: 'update_profile';
      driverId: string;
      driverName: string;
      liveryId?: string;
      series?: CarSeries;
    }
  | {
      action: 'save_career';
      driverId: string;
      career: CareerState;
    }
  | {
      action: 'delete_career';
      driverId: string;
    };

export interface DbApiResponse {
  ok: boolean;
  error?: string;
  stats?: DatabaseStats;
  record?: RaceResultRecord;
  profile?: DriverProfileRecord | null;
  leaderboard?: LeaderboardEntry[];
  history?: RaceResultRecord[];
  career?: CareerState | null;
  serverTimeMs: number;
}
