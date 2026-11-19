import Peer, { type DataConnection } from 'peerjs';
import type {
  MpApiRequest,
  MpApiResponse,
  MultiplayerRoomState,
  P2pWireMessage,
  PlayerTelemetryPacket,
  RoomSettings,
} from '../multiplayer/types';

export interface MultiplayerClientState {
  connected: boolean;
  playerId: string;
  room: MultiplayerRoomState | null;
  p2pPeersConnected: number;
  transportLabel: string;
  storageBackend: 'upstash-redis' | 'memory';
  pingMs: number | null;
  error: string | null;
  busy: boolean;
}

export interface RemoteTelemetryUpdate {
  playerId: string;
  name: string;
  liveryId: string;
  gridSlot: number;
  telemetry: PlayerTelemetryPacket;
}

function getOrCreateTabPlayerId(): string {
  try {
    const existing = window.sessionStorage.getItem('apexgp_mp_player_id');
    if (existing && existing.length >= 6) return existing;
    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().slice(0, 12)
        : `drv_${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage.setItem('apexgp_mp_player_id', id);
    return id;
  } catch {
    return `drv_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export class VercelMultiplayerClient {
  public readonly playerId: string;
  private room: MultiplayerRoomState | null = null;
  private storageBackend: 'upstash-redis' | 'memory' = 'memory';
  private pingMs: number | null = null;
  private error: string | null = null;
  private busy = false;

  private peer: Peer | null = null;
  private hostConn: DataConnection | null = null;
  private guestConns = new Map<string, DataConnection>();
  private latestLocalTelemetry: PlayerTelemetryPacket | null = null;
  private remoteTelemetryCache = new Map<string, PlayerTelemetryPacket>();
  private apiSyncTimer = 0;
  private p2pSendTimer = 0;
  private syncInFlight = false;
  private isRacing = false;
  private lastRaceSequenceSeen = 0;

  private onStateChange: (state: MultiplayerClientState) => void;
  private onRemoteTelemetry: (updates: RemoteTelemetryUpdate[]) => void;
  private onRaceStart: (room: MultiplayerRoomState) => void;

  constructor(callbacks: {
    onStateChange: (state: MultiplayerClientState) => void;
    onRemoteTelemetry: (updates: RemoteTelemetryUpdate[]) => void;
    onRaceStart: (room: MultiplayerRoomState) => void;
  }) {
    this.playerId = getOrCreateTabPlayerId();
    this.onStateChange = callbacks.onStateChange;
    this.onRemoteTelemetry = callbacks.onRemoteTelemetry;
    this.onRaceStart = callbacks.onRaceStart;
  }

  public getState(): MultiplayerClientState {
    const p2pCount = this.getP2pConnectedCount();
    const transportLabel =
      p2pCount > 0
        ? `WebRTC P2P (${p2pCount}) + Vercel API`
        : this.storageBackend === 'upstash-redis'
        ? 'Vercel API · Upstash Redis'
        : 'Vercel API Relay';
    return {
      connected: this.room !== null,
      playerId: this.playerId,
      room: this.room,
      p2pPeersConnected: p2pCount,
      transportLabel,
      storageBackend: this.storageBackend,
      pingMs: this.pingMs,
      error: this.error,
      busy: this.busy,
    };
  }

  private emitState(): void {
    this.onStateChange(this.getState());
  }

  private getP2pConnectedCount(): number {
    if (!this.room) return 0;
    if (this.room.hostId === this.playerId) {
      let open = 0;
      for (const conn of this.guestConns.values()) {
        if (conn.open) open++;
      }
      return open;
    }
    return this.hostConn?.open ? 1 : 0;
  }

  private async postApi(payload: MpApiRequest): Promise<MpApiResponse> {
    const t0 = performance.now();
    const res = await fetch('/api/mp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const rtt = Math.round(performance.now() - t0);
    const data = (await res.json()) as MpApiResponse;
    if (this.getP2pConnectedCount() === 0) {
      this.pingMs = rtt;
    }
    if (data.storage) {
      this.storageBackend = data.storage;
    }
    return data;
  }

  public async createRoom(
    driverName: string,
    liveryId: string,
    settings: RoomSettings
  ): Promise<boolean> {
    this.busy = true;
    this.error = null;
    this.emitState();

    try {
      const data = await this.postApi({
        action: 'create',
        playerId: this.playerId,
        name: driverName,
        liveryId,
        settings,
      });
      if (!data.ok || !data.room) {
        this.error = data.error || 'Failed to create room.';
        this.busy = false;
        this.emitState();
        return false;
      }
      this.applyIncomingRoom(data.room);
      this.setupP2pForRoom(data.room);
      this.startTimers();
      this.busy = false;
      this.emitState();
      return true;
    } catch (err) {
      this.error = err instanceof Error ? err.message : 'Network error creating room.';
      this.busy = false;
      this.emitState();
      return false;
    }
  }

  public async joinRoom(
    code: string,
    driverName: string,
    liveryId: string
  ): Promise<boolean> {
    this.busy = true;
    this.error = null;
    this.emitState();

    try {
      const data = await this.postApi({
        action: 'join',
        code,
        playerId: this.playerId,
        name: driverName,
        liveryId,
      });
      if (!data.ok || !data.room) {
        this.error = data.error || 'Could not join room. Check the 6-character code.';
        this.busy = false;
        this.emitState();
        return false;
      }
      this.applyIncomingRoom(data.room);
      this.setupP2pForRoom(data.room);
      this.startTimers();
      this.busy = false;
      this.emitState();
      return true;
    } catch (err) {
      this.error = err instanceof Error ? err.message : 'Network error joining room.';
      this.busy = false;
      this.emitState();
      return false;
    }
  }

  public async toggleReady(ready: boolean, liveryId?: string, name?: string): Promise<void> {
    if (!this.room) return;
    try {
      const data = await this.postApi({
        action: 'ready',
        code: this.room.code,
        playerId: this.playerId,
        ready,
        liveryId,
        name,
      });
      if (data.ok && data.room) {
        this.applyIncomingRoom(data.room);
        this.broadcastRoomOverP2p(data.room);
      }
    } catch {
      // Ignore transient ready error
    }
  }

  public async updateSettings(patch: Partial<RoomSettings>): Promise<void> {
    if (!this.room || this.room.hostId !== this.playerId) return;
    try {
      const data = await this.postApi({
        action: 'settings',
        code: this.room.code,
        playerId: this.playerId,
        settings: patch,
      });
      if (data.ok && data.room) {
        this.applyIncomingRoom(data.room);
        this.broadcastRoomOverP2p(data.room);
      }
    } catch {
      // Ignore
    }
  }

  public async startRace(): Promise<boolean> {
    if (!this.room || this.room.hostId !== this.playerId) return false;
    this.busy = true;
    this.error = null;
    this.emitState();
    try {
      const data = await this.postApi({
        action: 'start',
        code: this.room.code,
        playerId: this.playerId,
      });
      this.busy = false;
      if (!data.ok || !data.room) {
        this.error = data.error || 'Failed to start race.';
        this.emitState();
        return false;
      }
      this.applyIncomingRoom(data.room);
      this.broadcastRoomOverP2p(data.room);
      this.emitState();
      return true;
    } catch (err) {
      this.busy = false;
      this.error = err instanceof Error ? err.message : 'Network error starting race.';
      this.emitState();
      return false;
    }
  }

  public async returnToLobby(): Promise<void> {
    this.isRacing = false;
    this.latestLocalTelemetry = null;
    if (!this.room) return;
    if (this.room.hostId === this.playerId) {
      try {
        const data = await this.postApi({
          action: 'return_lobby',
          code: this.room.code,
          playerId: this.playerId,
        });
        if (data.ok && data.room) {
          this.applyIncomingRoom(data.room);
          this.broadcastRoomOverP2p(data.room);
        }
      } catch {
        // Ignore
      }
    }
    this.emitState();
  }

  public async leaveRoom(): Promise<void> {
    const code = this.room?.code;
    this.stopTimers();
    this.teardownP2p();
    this.room = null;
    this.isRacing = false;
    this.latestLocalTelemetry = null;
    this.remoteTelemetryCache.clear();
    this.lastRaceSequenceSeen = 0;
    this.error = null;
    this.pingMs = null;
    this.emitState();

    if (code) {
      try {
        await this.postApi({
          action: 'leave',
          code,
          playerId: this.playerId,
        });
      } catch {
        // Ignore leave error on unload
      }
    }
  }

  public setRacingActive(active: boolean): void {
    this.isRacing = active;
    if (!active) {
      this.latestLocalTelemetry = null;
    }
  }

  public pushLocalTelemetry(packet: PlayerTelemetryPacket): void {
    this.latestLocalTelemetry = packet;
  }

  private applyIncomingRoom(nextRoom: MultiplayerRoomState): void {
    const prevSeq = this.lastRaceSequenceSeen;
    this.room = nextRoom;

    // Extract remote player telemetry from authoritative server sync
    const updates: RemoteTelemetryUpdate[] = [];
    for (const p of nextRoom.players) {
      if (p.id === this.playerId) continue;
      if (p.telemetry) {
        const cached = this.remoteTelemetryCache.get(p.id);
        if (!cached || p.telemetry.sentAt >= cached.sentAt) {
          this.remoteTelemetryCache.set(p.id, p.telemetry);
          updates.push({
            playerId: p.id,
            name: p.name,
            liveryId: p.liveryId,
            gridSlot: p.gridSlot,
            telemetry: p.telemetry,
          });
        }
      }
    }
    if (updates.length > 0) {
      this.onRemoteTelemetry(updates);
    }

    // Trigger synchronized race launch exactly once per raceSequence
    if (nextRoom.status === 'racing' && nextRoom.raceSequence > prevSeq) {
      this.lastRaceSequenceSeen = nextRoom.raceSequence;
      this.isRacing = true;
      this.remoteTelemetryCache.clear();
      this.onRaceStart(nextRoom);
    }

    this.emitState();
  }

  private setupP2pForRoom(room: MultiplayerRoomState): void {
    this.teardownP2p();
    const hostPeerId = `apexgp-v1-${room.code}`;
    const isHost = room.hostId === this.playerId;

    try {
      const peer = isHost
        ? new Peer(hostPeerId, {
            debug: 0,
            config: {
              iceServers: [
                { urls: 'stun:stun.l.google.com:19302' },
                { urls: 'stun:stun1.l.google.com:19302' },
              ],
            },
          })
        : new Peer({
            debug: 0,
            config: {
              iceServers: [
                { urls: 'stun:stun.l.google.com:19302' },
                { urls: 'stun:stun1.l.google.com:19302' },
              ],
            },
          });

      this.peer = peer;

      if (isHost) {
        peer.on('connection', (conn) => {
          conn.on('open', () => {
            this.guestConns.set(conn.peer, conn);
            if (this.room) {
              conn.send({ type: 'room_sync', room: this.room } satisfies P2pWireMessage);
            }
            this.emitState();
          });
          conn.on('data', (raw) => {
            this.handleP2pMessage(raw as P2pWireMessage, conn);
          });
          conn.on('close', () => {
            this.guestConns.delete(conn.peer);
            this.emitState();
          });
          conn.on('error', () => {
            this.guestConns.delete(conn.peer);
            this.emitState();
          });
        });
      } else {
        peer.on('open', () => {
          const conn = peer.connect(hostPeerId, { reliable: false });
          this.hostConn = conn;
          conn.on('open', () => {
            conn.send({ type: 'ping', t: performance.now() } satisfies P2pWireMessage);
            this.emitState();
          });
          conn.on('data', (raw) => {
            this.handleP2pMessage(raw as P2pWireMessage, conn);
          });
          conn.on('close', () => {
            if (this.hostConn === conn) this.hostConn = null;
            this.emitState();
          });
          conn.on('error', () => {
            if (this.hostConn === conn) this.hostConn = null;
            this.emitState();
          });
        });
      }

      peer.on('error', () => {
        // Silently rely on Vercel /api/mp HTTP relay if WebRTC signaling is blocked
        this.emitState();
      });
    } catch {
      // WebRTC unavailable — Vercel /api/mp HTTP relay handles sync seamlessly
    }
  }

  private handleP2pMessage(msg: P2pWireMessage, fromConn: DataConnection): void {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'ping') {
      if (fromConn.open) {
        fromConn.send({ type: 'pong', t: msg.t } satisfies P2pWireMessage);
      }
      return;
    }
    if (msg.type === 'pong') {
      this.pingMs = Math.max(1, Math.round(performance.now() - msg.t));
      this.emitState();
      return;
    }
    if (msg.type === 'room_sync' && msg.room) {
      this.applyIncomingRoom(msg.room);
      return;
    }
    if (msg.type === 'telemetry' && msg.telemetry && this.room) {
      const pkt = msg.telemetry;
      if (pkt.playerId === this.playerId) return;
      this.remoteTelemetryCache.set(pkt.playerId, pkt);

      // Host relays guest telemetry to all other connected guests in star topology
      if (this.room.hostId === this.playerId) {
        for (const conn of this.guestConns.values()) {
          if (conn !== fromConn && conn.open) {
            conn.send(msg);
          }
        }
      }

      const rosterPlayer = this.room.players.find((p) => p.id === pkt.playerId);
      if (rosterPlayer) {
        this.onRemoteTelemetry([
          {
            playerId: rosterPlayer.id,
            name: rosterPlayer.name,
            liveryId: rosterPlayer.liveryId,
            gridSlot: rosterPlayer.gridSlot,
            telemetry: pkt,
          },
        ]);
      }
    }
  }

  private broadcastRoomOverP2p(room: MultiplayerRoomState): void {
    if (room.hostId !== this.playerId) return;
    const msg: P2pWireMessage = { type: 'room_sync', room };
    for (const conn of this.guestConns.values()) {
      if (conn.open) {
        try {
          conn.send(msg);
        } catch {
          // Ignore send failure
        }
      }
    }
  }

  private sendLocalTelemetryOverP2p(): void {
    if (!this.isRacing || !this.latestLocalTelemetry || !this.room) return;
    const msg: P2pWireMessage = {
      type: 'telemetry',
      telemetry: this.latestLocalTelemetry,
    };
    if (this.room.hostId === this.playerId) {
      for (const conn of this.guestConns.values()) {
        if (conn.open) {
          try {
            conn.send(msg);
          } catch {
            // Ignore
          }
        }
      }
    } else if (this.hostConn?.open) {
      try {
        this.hostConn.send(msg);
      } catch {
        // Ignore
      }
    }
  }

  private startTimers(): void {
    this.stopTimers();

    // 20Hz direct WebRTC P2P DataChannel streaming
    this.p2pSendTimer = window.setInterval(() => {
      this.sendLocalTelemetryOverP2p();
    }, 50);

    // Adaptive Vercel /api/mp authoritative sync loop:
    // - Lobby: 900ms roster polling
    // - Racing without P2P: 110ms (~9Hz) HTTP telemetry relay
    // - Racing with active WebRTC P2P: 2000ms gentle heartbeat & finish-state authority
    const scheduleApiTick = () => {
      const interval = !this.isRacing
        ? 900
        : this.getP2pConnectedCount() > 0
        ? 2000
        : 110;
      this.apiSyncTimer = window.setTimeout(async () => {
        if (!this.room) return;
        if (!this.syncInFlight) {
          this.syncInFlight = true;
          try {
            const data = await this.postApi({
              action: 'sync',
              code: this.room.code,
              playerId: this.playerId,
              telemetry: this.isRacing ? this.latestLocalTelemetry : null,
            });
            if (data.ok && data.room) {
              this.applyIncomingRoom(data.room);
            }
          } catch {
            // Transient network glitch — retry next tick
          } finally {
            this.syncInFlight = false;
          }
        }
        if (this.room) {
          scheduleApiTick();
        }
      }, interval);
    };

    scheduleApiTick();
  }

  private stopTimers(): void {
    if (this.apiSyncTimer) {
      window.clearTimeout(this.apiSyncTimer);
      this.apiSyncTimer = 0;
    }
    if (this.p2pSendTimer) {
      window.clearInterval(this.p2pSendTimer);
      this.p2pSendTimer = 0;
    }
  }

  private teardownP2p(): void {
    if (this.hostConn) {
      try {
        this.hostConn.close();
      } catch {
        // Ignore
      }
      this.hostConn = null;
    }
    for (const conn of this.guestConns.values()) {
      try {
        conn.close();
      } catch {
        // Ignore
      }
    }
    this.guestConns.clear();
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // Ignore
      }
      this.peer = null;
    }
  }

  public dispose(): void {
    void this.leaveRoom();
  }
}
