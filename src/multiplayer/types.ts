import type { CarSeries } from '../game/carFactory';

export type RoomStatus = 'lobby' | 'racing' | 'finished';

export type TransportMode = 'p2p+api' | 'api-relay';

export interface PlayerTelemetryPacket {
  playerId: string;
  x: number;
  y: number;
  z: number;
  heading: number;
  vx: number;
  vz: number;
  speedMs: number;
  steerAngle: number;
  rpmNorm: number;
  gear: number;
  drsActive: boolean;
  brakeGlow: number;
  u: number;
  lapProgress: number;
  finishTimeSec: number | null;
  retired: boolean;
  damage: number;
  frontWingDamage: number;
  detachedWheels: [boolean, boolean, boolean, boolean];
  sentAt: number;
}

export interface RoomPlayer {
  id: string;
  name: string;
  liveryId: string;
  isHost: boolean;
  ready: boolean;
  gridSlot: number;
  joinedAt: number;
  lastSeenAt: number;
  telemetry: PlayerTelemetryPacket | null;
}

export interface RoomSettings {
  trackSlug: string;
  series: CarSeries;
  laps: number;
  aiCount: number;
}

export interface MultiplayerRoomState {
  code: string;
  hostId: string;
  status: RoomStatus;
  settings: RoomSettings;
  raceStartEpochMs: number | null;
  raceSequence: number;
  createdAt: number;
  updatedAt: number;
  players: RoomPlayer[];
}

export type MpApiRequest =
  | {
      action: 'create';
      playerId: string;
      name: string;
      liveryId: string;
      settings: RoomSettings;
    }
  | {
      action: 'join';
      code: string;
      playerId: string;
      name: string;
      liveryId: string;
    }
  | {
      action: 'leave';
      code: string;
      playerId: string;
    }
  | {
      action: 'ready';
      code: string;
      playerId: string;
      ready: boolean;
      liveryId?: string;
      name?: string;
    }
  | {
      action: 'settings';
      code: string;
      playerId: string;
      settings: Partial<RoomSettings>;
    }
  | {
      action: 'start';
      code: string;
      playerId: string;
    }
  | {
      action: 'return_lobby';
      code: string;
      playerId: string;
    }
  | {
      action: 'sync';
      code: string;
      playerId: string;
      telemetry?: PlayerTelemetryPacket | null;
    };

export interface MpApiResponse {
  ok: boolean;
  room?: MultiplayerRoomState;
  serverTimeMs: number;
  storage: 'upstash-redis' | 'memory';
  error?: string;
}

export type P2pWireMessage =
  | {
      type: 'hello';
      playerId: string;
      name: string;
      liveryId: string;
    }
  | {
      type: 'telemetry';
      telemetry: PlayerTelemetryPacket;
    }
  | {
      type: 'room_sync';
      room: MultiplayerRoomState;
    }
  | {
      type: 'ping';
      t: number;
    }
  | {
      type: 'pong';
      t: number;
    };
