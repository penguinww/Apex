import type {
  MpApiRequest,
  MpApiResponse,
  MultiplayerRoomState,
  PlayerTelemetryPacket,
  RoomPlayer,
  RoomSettings,
} from './types';

export const MAX_ROOM_PLAYERS = 8;
export const PLAYER_STALE_MS = 22_000;
export const ROOM_TTL_SEC = 3600;
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const memoryRooms = new Map<string, MultiplayerRoomState>();

export function normalizeRoomCode(raw: string): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

export function sanitizeDriverName(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .slice(0, 16);
  return cleaned.length > 0 ? cleaned : 'DRIVER';
}

export function generateRoomCode(rng: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    const idx = Math.floor(rng() * ROOM_CODE_ALPHABET.length);
    code += ROOM_CODE_ALPHABET[idx];
  }
  return code;
}

export function sanitizeSettings(raw: Partial<RoomSettings>): RoomSettings {
  const allowedSeries = new Set(['f4', 'f3', 'f2', 'f1']);
  const series = raw.series && allowedSeries.has(raw.series) ? raw.series : 'f1';
  const laps = Math.max(1, Math.min(78, Math.round(Number(raw.laps) || 3)));
  const aiCount = Math.max(0, Math.min(18, Math.round(Number(raw.aiCount ?? 6))));
  const trackSlug =
    typeof raw.trackSlug === 'string' && /^[a-z0-9-]+$/.test(raw.trackSlug)
      ? raw.trackSlug
      : 'silverstone';
  return { trackSlug, series, laps, aiCount };
}

function assignGridSlots(players: RoomPlayer[]): void {
  players.forEach((p, idx) => {
    p.gridSlot = idx;
  });
}

export function pruneStalePlayers(room: MultiplayerRoomState, now: number): MultiplayerRoomState {
  const active = room.players.filter((p) => now - p.lastSeenAt <= PLAYER_STALE_MS);
  room.players = active;
  if (active.length > 0 && !active.some((p) => p.id === room.hostId)) {
    room.hostId = active[0].id;
    active.forEach((p, idx) => {
      p.isHost = idx === 0;
    });
  }
  assignGridSlots(room.players);
  return room;
}

export function createRoomState(
  code: string,
  hostId: string,
  hostName: string,
  liveryId: string,
  settings: Partial<RoomSettings>,
  now = Date.now()
): MultiplayerRoomState {
  const host: RoomPlayer = {
    id: hostId,
    name: sanitizeDriverName(hostName),
    liveryId: liveryId || 'ferrari',
    isHost: true,
    ready: true,
    gridSlot: 0,
    joinedAt: now,
    lastSeenAt: now,
    telemetry: null,
  };
  return {
    code: normalizeRoomCode(code),
    hostId,
    status: 'lobby',
    settings: sanitizeSettings(settings),
    raceStartEpochMs: null,
    raceSequence: 0,
    createdAt: now,
    updatedAt: now,
    players: [host],
  };
}

export function joinRoomState(
  room: MultiplayerRoomState,
  playerId: string,
  name: string,
  liveryId: string,
  now = Date.now()
): { room: MultiplayerRoomState; error?: string } {
  pruneStalePlayers(room, now);
  const existing = room.players.find((p) => p.id === playerId);
  if (existing) {
    existing.name = sanitizeDriverName(name);
    existing.liveryId = liveryId || existing.liveryId;
    existing.lastSeenAt = now;
    room.updatedAt = now;
    return { room };
  }
  if (room.players.length >= MAX_ROOM_PLAYERS) {
    return { room, error: `Room is full (max ${MAX_ROOM_PLAYERS} drivers).` };
  }
  room.players.push({
    id: playerId,
    name: sanitizeDriverName(name),
    liveryId: liveryId || 'mclaren',
    isHost: room.players.length === 0,
    ready: room.players.length === 0,
    gridSlot: room.players.length,
    joinedAt: now,
    lastSeenAt: now,
    telemetry: null,
  });
  if (room.players.length === 1) {
    room.hostId = playerId;
  }
  assignGridSlots(room.players);
  room.updatedAt = now;
  return { room };
}

export function leaveRoomState(
  room: MultiplayerRoomState,
  playerId: string,
  now = Date.now()
): MultiplayerRoomState {
  room.players = room.players.filter((p) => p.id !== playerId);
  if (room.players.length > 0 && room.hostId === playerId) {
    room.hostId = room.players[0].id;
    room.players.forEach((p, idx) => {
      p.isHost = idx === 0;
    });
  }
  assignGridSlots(room.players);
  room.updatedAt = now;
  return room;
}

export function applyReadyState(
  room: MultiplayerRoomState,
  playerId: string,
  ready: boolean,
  liveryId?: string,
  name?: string,
  now = Date.now()
): MultiplayerRoomState {
  pruneStalePlayers(room, now);
  const target = room.players.find((p) => p.id === playerId);
  if (target) {
    target.ready = ready;
    if (liveryId) target.liveryId = liveryId;
    if (name) target.name = sanitizeDriverName(name);
    target.lastSeenAt = now;
    room.updatedAt = now;
  }
  return room;
}

export function applyRoomSettings(
  room: MultiplayerRoomState,
  playerId: string,
  patch: Partial<RoomSettings>,
  now = Date.now()
): { room: MultiplayerRoomState; error?: string } {
  if (room.hostId !== playerId) {
    return { room, error: 'Only the room host can update race settings.' };
  }
  room.settings = sanitizeSettings({ ...room.settings, ...patch });
  room.updatedAt = now;
  return { room };
}

export function startRoomRaceState(
  room: MultiplayerRoomState,
  playerId: string,
  now = Date.now()
): { room: MultiplayerRoomState; error?: string } {
  pruneStalePlayers(room, now);
  if (room.hostId !== playerId) {
    return { room, error: 'Only the host can start the Grand Prix.' };
  }
  if (room.players.length === 0) {
    return { room, error: 'No players in room.' };
  }
  room.status = 'racing';
  room.raceSequence += 1;
  room.raceStartEpochMs = now + 1200;
  room.players.forEach((p, idx) => {
    p.gridSlot = idx;
    p.telemetry = null;
    p.lastSeenAt = now;
  });
  room.updatedAt = now;
  return { room };
}

export function returnRoomToLobbyState(
  room: MultiplayerRoomState,
  playerId: string,
  now = Date.now()
): MultiplayerRoomState {
  pruneStalePlayers(room, now);
  if (room.hostId === playerId) {
    room.status = 'lobby';
    room.raceStartEpochMs = null;
    room.players.forEach((p) => {
      p.telemetry = null;
      p.ready = p.isHost;
    });
    room.updatedAt = now;
  }
  return room;
}

export function applyTelemetrySync(
  room: MultiplayerRoomState,
  playerId: string,
  telemetry: PlayerTelemetryPacket | null | undefined,
  now = Date.now()
): MultiplayerRoomState {
  pruneStalePlayers(room, now);
  const player = room.players.find((p) => p.id === playerId);
  if (player) {
    player.lastSeenAt = now;
    if (telemetry) {
      player.telemetry = {
        ...telemetry,
        playerId,
        sentAt: now,
      };
    }
    room.updatedAt = now;
  }
  return room;
}

// ============================================================================
// Dual Storage Adapter: Vercel KV / Upstash Redis REST (multi-instance Vercel)
// with zero-config in-memory fallback for local dev & single-instance testing.
// ============================================================================

function getRedisConfig(): { url: string; token: string } | null {
  const url =
    process.env.UPSTASH_REDIS_REST_URL ||
    process.env.KV_REST_API_URL ||
    '';
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.KV_REST_API_TOKEN ||
    '';
  if (url && token) {
    return { url: url.replace(/\/$/, ''), token };
  }
  return null;
}

async function readRoom(code: string): Promise<{ room: MultiplayerRoomState | null; storage: 'upstash-redis' | 'memory' }> {
  const normalized = normalizeRoomCode(code);
  const redis = getRedisConfig();
  if (redis) {
    try {
      const res = await fetch(`${redis.url}/get/apexgp:room:${normalized}`, {
        headers: { Authorization: `Bearer ${redis.token}` },
      });
      if (res.ok) {
        const json = (await res.json()) as { result?: string | null };
        if (json.result) {
          return {
            room: JSON.parse(json.result) as MultiplayerRoomState,
            storage: 'upstash-redis',
          };
        }
        return { room: null, storage: 'upstash-redis' };
      }
    } catch {
      // Fall through to memory store if external Redis is unreachable
    }
  }
  const existing = memoryRooms.get(normalized) ?? null;
  if (existing && Date.now() - existing.updatedAt > ROOM_TTL_SEC * 1000) {
    memoryRooms.delete(normalized);
    return { room: null, storage: 'memory' };
  }
  return { room: existing, storage: 'memory' };
}

async function writeRoom(room: MultiplayerRoomState): Promise<'upstash-redis' | 'memory'> {
  const normalized = normalizeRoomCode(room.code);
  const redis = getRedisConfig();
  if (redis) {
    try {
      const payload = JSON.stringify(room);
      const res = await fetch(`${redis.url}/set/apexgp:room:${normalized}?EX=${ROOM_TTL_SEC}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${redis.token}`,
          'Content-Type': 'text/plain',
        },
        body: payload,
      });
      if (res.ok) {
        return 'upstash-redis';
      }
    } catch {
      // Fall through to memory store
    }
  }
  memoryRooms.set(normalized, room);
  return 'memory';
}

async function deleteRoom(code: string): Promise<void> {
  const normalized = normalizeRoomCode(code);
  const redis = getRedisConfig();
  if (redis) {
    try {
      await fetch(`${redis.url}/del/apexgp:room:${normalized}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${redis.token}` },
      });
    } catch {
      // Ignore
    }
  }
  memoryRooms.delete(normalized);
}

export async function handleMpGet(codeRaw: string): Promise<MpApiResponse> {
  const now = Date.now();
  const code = normalizeRoomCode(codeRaw);
  if (!code) {
    return { ok: false, serverTimeMs: now, storage: getRedisConfig() ? 'upstash-redis' : 'memory', error: 'Room code is required.' };
  }
  const { room, storage } = await readRoom(code);
  if (!room) {
    return { ok: false, serverTimeMs: now, storage, error: `Room ${code} not found.` };
  }
  pruneStalePlayers(room, now);
  return { ok: true, room, serverTimeMs: now, storage };
}

export async function handleMpAction(body: MpApiRequest): Promise<MpApiResponse> {
  const now = Date.now();
  const defaultStorage = getRedisConfig() ? 'upstash-redis' : 'memory';

  if (!body || typeof body !== 'object' || !('action' in body)) {
    return { ok: false, serverTimeMs: now, storage: defaultStorage, error: 'Invalid request payload.' };
  }

  if (body.action === 'create') {
    let code = generateRoomCode();
    for (let attempt = 0; attempt < 5; attempt++) {
      const existing = await readRoom(code);
      if (!existing.room) break;
      code = generateRoomCode();
    }
    const room = createRoomState(code, body.playerId, body.name, body.liveryId, body.settings, now);
    const storage = await writeRoom(room);
    return { ok: true, room, serverTimeMs: now, storage };
  }

  const code = normalizeRoomCode(body.code);
  const { room, storage } = await readRoom(code);
  if (!room) {
    return { ok: false, serverTimeMs: now, storage, error: `Room ${code || '(empty)'} not found or expired.` };
  }

  switch (body.action) {
    case 'join': {
      const res = joinRoomState(room, body.playerId, body.name, body.liveryId, now);
      if (res.error) {
        return { ok: false, serverTimeMs: now, storage, error: res.error };
      }
      const written = await writeRoom(res.room);
      return { ok: true, room: res.room, serverTimeMs: now, storage: written };
    }
    case 'leave': {
      const updated = leaveRoomState(room, body.playerId, now);
      if (updated.players.length === 0) {
        await deleteRoom(code);
        return { ok: true, serverTimeMs: now, storage };
      }
      const written = await writeRoom(updated);
      return { ok: true, room: updated, serverTimeMs: now, storage: written };
    }
    case 'ready': {
      const updated = applyReadyState(room, body.playerId, body.ready, body.liveryId, body.name, now);
      const written = await writeRoom(updated);
      return { ok: true, room: updated, serverTimeMs: now, storage: written };
    }
    case 'settings': {
      const res = applyRoomSettings(room, body.playerId, body.settings, now);
      if (res.error) {
        return { ok: false, serverTimeMs: now, storage, error: res.error };
      }
      const written = await writeRoom(res.room);
      return { ok: true, room: res.room, serverTimeMs: now, storage: written };
    }
    case 'start': {
      const res = startRoomRaceState(room, body.playerId, now);
      if (res.error) {
        return { ok: false, serverTimeMs: now, storage, error: res.error };
      }
      const written = await writeRoom(res.room);
      return { ok: true, room: res.room, serverTimeMs: now, storage: written };
    }
    case 'return_lobby': {
      const updated = returnRoomToLobbyState(room, body.playerId, now);
      const written = await writeRoom(updated);
      return { ok: true, room: updated, serverTimeMs: now, storage: written };
    }
    case 'sync': {
      const updated = applyTelemetrySync(room, body.playerId, body.telemetry, now);
      const written = await writeRoom(updated);
      return { ok: true, room: updated, serverTimeMs: now, storage: written };
    }
    default:
      return { ok: false, serverTimeMs: now, storage, error: 'Unsupported multiplayer action.' };
  }
}

export function clearMemoryRoomsForTest(): void {
  memoryRooms.clear();
}
