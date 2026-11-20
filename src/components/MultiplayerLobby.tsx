import {
  Check,
  Copy,
  Crown,
  Globe,
  LogOut,
  Play,
  Radio,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { CAR_SERIES_LIST, type CarSeries } from '../game/carFactory';
import { DEFAULT_LIVERY, SHOWCASE_LIVERIES } from '../game/liveries';
import type { MultiplayerClientState } from '../game/multiplayerClient';
import { TRACK_CATALOG, getTrackCatalogEntry } from '../game/tracksCatalog';
import { MAX_ROOM_PLAYERS, normalizeRoomCode } from '../multiplayer/roomStore';
import type { RoomSettings } from '../multiplayer/types';

interface MultiplayerLobbyProps {
  open: boolean;
  mpState: MultiplayerClientState;
  initialJoinCode?: string;
  defaultTrackSlug: string;
  defaultSeries: CarSeries;
  defaultLaps: number;
  selectedLiveryId: string;
  onSelectLivery: (liveryId: string) => void;
  onCreateRoom: (driverName: string, liveryId: string, settings: RoomSettings) => Promise<boolean>;
  onJoinRoom: (code: string, driverName: string, liveryId: string) => Promise<boolean>;
  onToggleReady: (ready: boolean, liveryId: string, driverName: string) => void;
  onUpdateSettings: (patch: Partial<RoomSettings>) => void;
  onStartRace: () => void;
  onLeaveRoom: () => void;
  onClose: () => void;
}

const AI_FILL_OPTIONS = [
  { count: 0, label: '0 AI (PvP)' },
  { count: 6, label: '+6 AI' },
  { count: 12, label: '+12 AI' },
];

const LAP_CHOICES = [3, 5, 10, 15];

function loadSavedDriverName(): string {
  try {
    return window.localStorage.getItem('apexgp_driver_name') || 'APEX DRIVER';
  } catch {
    return 'APEX DRIVER';
  }
}

export function MultiplayerLobby({
  open,
  mpState,
  initialJoinCode = '',
  defaultTrackSlug,
  defaultSeries,
  defaultLaps,
  selectedLiveryId,
  onSelectLivery,
  onCreateRoom,
  onJoinRoom,
  onToggleReady,
  onUpdateSettings,
  onStartRace,
  onLeaveRoom,
  onClose,
}: MultiplayerLobbyProps) {
  const [tab, setTab] = useState<'host' | 'join'>(initialJoinCode ? 'join' : 'host');
  const [driverName, setDriverName] = useState<string>(() => loadSavedDriverName());
  const [joinCode, setJoinCode] = useState<string>(() => normalizeRoomCode(initialJoinCode));
  const [trackSlug, setTrackSlug] = useState<string>(defaultTrackSlug);
  const [series, setSeries] = useState<CarSeries>(defaultSeries);
  const [laps, setLaps] = useState<number>(defaultLaps);
  const [aiCount, setAiCount] = useState<number>(6);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (initialJoinCode) {
      setJoinCode(normalizeRoomCode(initialJoinCode));
      setTab('join');
    }
  }, [initialJoinCode]);

  useEffect(() => {
    try {
      window.localStorage.setItem('apexgp_driver_name', driverName);
    } catch {
      // Ignore storage errors
    }
  }, [driverName]);

  if (!open) return null;

  const room = mpState.room;
  const localPlayer = room?.players.find((p) => p.id === mpState.playerId) ?? null;
  const isHost = Boolean(room && room.hostId === mpState.playerId);

  const handleCopyInvite = async () => {
    if (!room) return;
    const shareUrl = `${window.location.origin}${window.location.pathname}?room=${room.code}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleLiveryClick = (liveryId: string) => {
    onSelectLivery(liveryId);
    if (room && localPlayer) {
      onToggleReady(localPlayer.ready, liveryId, driverName);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onCreateRoom(driverName.trim() || 'APEX DRIVER', selectedLiveryId, {
      trackSlug,
      series,
      laps,
      aiCount,
    });
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeRoomCode(joinCode);
    if (cleaned.length < 4) return;
    await onJoinRoom(cleaned, driverName.trim() || 'APEX DRIVER', selectedLiveryId);
  };

  const roomTrackMeta = room ? getTrackCatalogEntry(room.settings.trackSlug) : null;

  return (
    <div
      data-testid="multiplayer-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Online Multiplayer Lobby"
      className="absolute inset-0 z-40 flex items-center justify-center bg-[#06090e]/85 p-2.5 sm:p-5"
    >
      <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-white/15 bg-[#0c1118] shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-white/10 bg-[#101621] px-4 py-2.5 sm:py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-400/40">
              <Globe className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold tracking-wider text-white sm:text-xl">
                ONLINE MULTIPLAYER PADDOCK
              </h2>
              <p className="text-[11px] text-slate-400">
                Vercel Serverless Signaling + WebRTC DataChannel Sync · Up to {MAX_ROOM_PLAYERS} Drivers
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Multiplayer Lobby"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-white/15 bg-white/5 text-slate-300 hover:bg-white/15 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="mobile-scroll min-h-0 flex-1 p-3.5 sm:p-4">
          {mpState.error && (
            <div
              role="alert"
              data-testid="mp-error"
              className="mb-3 rounded-md border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-200"
            >
              {mpState.error}
            </div>
          )}

          {!room ? (
            /* =========================================================
               PRE-LOBBY: CREATE OR JOIN A ROOM
               ========================================================= */
            <div className="space-y-4">
              {/* Driver Name & Team Livery */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="mp-driver-name"
                    className="block text-[11px] font-bold tracking-wider text-slate-300 uppercase"
                  >
                    Driver Callsign
                  </label>
                  <input
                    id="mp-driver-name"
                    data-testid="mp-driver-name-input"
                    type="text"
                    maxLength={16}
                    value={driverName}
                    onChange={(e) => setDriverName(e.target.value.toUpperCase())}
                    placeholder="VERSTAPPEN"
                    className="mt-1 w-full rounded-md border border-white/18 bg-[#141c28] px-3 py-2 font-telemetry text-sm font-bold text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                </div>

                <div>
                  <span className="block text-[11px] font-bold tracking-wider text-slate-300 uppercase">
                    2026 Team Livery
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {SHOWCASE_LIVERIES.map((liv) => {
                      const active = selectedLiveryId === liv.id;
                      return (
                        <button
                          key={liv.id}
                          type="button"
                          onClick={() => handleLiveryClick(liv.id)}
                          aria-label={`Select ${liv.teamName}`}
                          title={liv.teamName}
                          className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded border ${
                            active
                              ? 'scale-105 border-white ring-1 ring-cyan-400'
                              : 'border-white/20 hover:border-white/60'
                          }`}
                        >
                          <span
                            className="h-3.5 w-3.5 rounded-xs"
                            style={{ backgroundColor: liv.swatchHex }}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Host vs Join Tab Switch */}
              <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-white/12 bg-[#121924] p-1">
                <button
                  type="button"
                  data-testid="mp-tab-host"
                  onClick={() => setTab('host')}
                  className={`min-h-[36px] cursor-pointer rounded-md text-xs font-bold tracking-wider uppercase transition-colors ${
                    tab === 'host'
                      ? 'bg-[#dc0700] text-white shadow'
                      : 'text-slate-300 hover:bg-white/8 hover:text-white'
                  }`}
                >
                  Host Grand Prix
                </button>
                <button
                  type="button"
                  data-testid="mp-tab-join"
                  onClick={() => setTab('join')}
                  className={`min-h-[36px] cursor-pointer rounded-md text-xs font-bold tracking-wider uppercase transition-colors ${
                    tab === 'join'
                      ? 'bg-cyan-500 text-slate-950 shadow'
                      : 'text-slate-300 hover:bg-white/8 hover:text-white'
                  }`}
                >
                  Join by Room Code
                </button>
              </div>

              {tab === 'host' ? (
                <form onSubmit={handleCreateSubmit} className="space-y-3 rounded-lg border border-white/12 bg-[#111722] p-3.5">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="mp-track-select"
                        className="block text-[11px] font-bold tracking-wider text-slate-300 uppercase"
                      >
                        Circuit (25 Tracks)
                      </label>
                      <select
                        id="mp-track-select"
                        value={trackSlug}
                        onChange={(e) => setTrackSlug(e.target.value)}
                        className="mt-1 w-full rounded-md border border-white/18 bg-[#182130] px-2.5 py-2 text-xs font-bold text-white focus:border-cyan-400 focus:outline-none"
                      >
                        {TRACK_CATALOG.map((t) => (
                          <option key={t.slug} value={t.slug}>
                            R{String(t.round).padStart(2, '0')} · {t.circuitName} ({t.country})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <span className="block text-[11px] font-bold tracking-wider text-slate-300 uppercase">
                        Formula Category
                      </span>
                      <div className="mt-1 grid grid-cols-4 gap-1">
                        {CAR_SERIES_LIST.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => setSeries(s.id)}
                            className={`min-h-[34px] cursor-pointer rounded text-xs font-bold ${
                              series === s.id
                                ? 'bg-amber-400 text-slate-950'
                                : 'border border-white/14 bg-[#182130] text-slate-300 hover:text-white'
                            }`}
                          >
                            {s.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <span className="block text-[11px] font-bold tracking-wider text-slate-300 uppercase">
                        Race Distance
                      </span>
                      <div className="mt-1 grid grid-cols-4 gap-1">
                        {LAP_CHOICES.map((l) => (
                          <button
                            key={l}
                            type="button"
                            onClick={() => setLaps(l)}
                            className={`min-h-[32px] cursor-pointer rounded font-telemetry text-xs font-bold ${
                              laps === l
                                ? 'bg-white text-slate-950'
                                : 'border border-white/14 bg-[#182130] text-slate-300 hover:text-white'
                            }`}
                          >
                            {l}L
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="block text-[11px] font-bold tracking-wider text-slate-300 uppercase">
                        AI Grid Fillers
                      </span>
                      <div className="mt-1 grid grid-cols-3 gap-1">
                        {AI_FILL_OPTIONS.map((opt) => (
                          <button
                            key={opt.count}
                            type="button"
                            onClick={() => setAiCount(opt.count)}
                            className={`min-h-[32px] cursor-pointer rounded text-[11px] font-bold ${
                              aiCount === opt.count
                                ? 'bg-emerald-400 text-slate-950'
                                : 'border border-white/14 bg-[#182130] text-slate-300 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    data-testid="mp-create-room-btn"
                    disabled={mpState.busy}
                    className="flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-[#dc0700] font-display text-base font-bold tracking-wider text-white shadow-lg transition-colors hover:bg-[#f0130c] disabled:opacity-60"
                  >
                    <Users className="h-4 w-4" aria-hidden="true" />
                    {mpState.busy ? 'CREATING ROOM…' : 'CREATE ONLINE ROOM'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleJoinSubmit} className="space-y-3 rounded-lg border border-white/12 bg-[#111722] p-4">
                  <div>
                    <label
                      htmlFor="mp-room-code"
                      className="block text-[11px] font-bold tracking-wider text-slate-300 uppercase"
                    >
                      Enter 6-Character Room Code
                    </label>
                    <input
                      id="mp-room-code"
                      data-testid="mp-join-code-input"
                      type="text"
                      maxLength={6}
                      value={joinCode}
                      onChange={(e) => setJoinCode(normalizeRoomCode(e.target.value))}
                      placeholder="E.G. 7K9M2X"
                      className="mt-1.5 w-full rounded-md border border-cyan-400/40 bg-[#141c28] px-3 py-2.5 text-center font-telemetry text-xl font-bold tracking-[0.28em] text-white uppercase placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    data-testid="mp-join-room-btn"
                    disabled={mpState.busy || joinCode.length < 4}
                    className="flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-cyan-400 font-display text-base font-bold tracking-wider text-slate-950 shadow-lg transition-colors hover:bg-cyan-300 disabled:opacity-50"
                  >
                    <Radio className="h-4 w-4" aria-hidden="true" />
                    {mpState.busy ? 'JOINING ROOM…' : 'JOIN GRAND PRIX ROOM'}
                  </button>
                </form>
              )}
            </div>
          ) : (
            /* =========================================================
               ACTIVE ROOM LOBBY: ROSTER, INVITE CODE, SETTINGS & LAUNCH
               ========================================================= */
            <div className="space-y-4">
              {/* Room Code Banner + Transport Status */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-cyan-400/35 bg-gradient-to-r from-cyan-500/15 via-[#131b27] to-[#131b27] p-3.5">
                <div>
                  <div className="text-[10px] font-bold tracking-widest text-cyan-300 uppercase">
                    ROOM CODE · SHARE TO INVITE FRIENDS
                  </div>
                  <div className="mt-0.5 flex items-center gap-2.5">
                    <span
                      data-testid="mp-active-room-code"
                      className="font-telemetry text-2xl font-bold tracking-[0.22em] text-white"
                    >
                      {room.code}
                    </span>
                    <button
                      type="button"
                      data-testid="mp-copy-invite-btn"
                      onClick={handleCopyInvite}
                      className="inline-flex cursor-pointer items-center gap-1 rounded border border-white/20 bg-white/10 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-white/20"
                    >
                      {copied ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                          <span>COPIED LINK</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>COPY INVITE LINK</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="text-right">
                  <div className="inline-flex items-center gap-1.5 rounded border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 font-telemetry text-[10px] font-bold text-emerald-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    <span>{mpState.transportLabel}</span>
                  </div>
                  <div className="mt-1 font-telemetry text-[11px] text-slate-400">
                    {mpState.pingMs !== null ? `RTT ${mpState.pingMs} ms` : 'Syncing…'} ·{' '}
                    {room.players.length}/{MAX_ROOM_PLAYERS} Drivers
                  </div>
                </div>
              </div>

              {/* Session Settings Summary / Host Controls */}
              <div className="rounded-lg border border-white/12 bg-[#111722] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-bold tracking-widest text-slate-400 uppercase">
                      RACE CONFIGURATION
                    </div>
                    <div className="mt-0.5 text-sm font-bold text-white">
                      {roomTrackMeta ? `${roomTrackMeta.circuitName} (${roomTrackMeta.country})` : room.settings.trackSlug} ·{' '}
                      <span className="text-amber-300">{room.settings.series.toUpperCase()}</span> ·{' '}
                      {room.settings.laps} Laps ·{' '}
                      {room.settings.aiCount === 0 ? 'Humans Only' : `+${room.settings.aiCount} AI`}
                    </div>
                  </div>
                  {isHost && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        aria-label="Change circuit"
                        value={room.settings.trackSlug}
                        onChange={(e) => onUpdateSettings({ trackSlug: e.target.value })}
                        className="rounded border border-white/15 bg-[#182130] px-2 py-1 text-[11px] font-bold text-white"
                      >
                        {TRACK_CATALOG.map((t) => (
                          <option key={t.slug} value={t.slug}>
                            R{String(t.round).padStart(2, '0')} · {t.circuitName}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label="Change laps"
                        value={room.settings.laps}
                        onChange={(e) => onUpdateSettings({ laps: Number(e.target.value) })}
                        className="rounded border border-white/15 bg-[#182130] px-2 py-1 text-[11px] font-bold text-white"
                      >
                        {LAP_CHOICES.map((l) => (
                          <option key={l} value={l}>
                            {l} Laps
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </div>

              {/* Connected Drivers Roster */}
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold tracking-wider text-slate-300 uppercase">
                  <span>STARTING GRID ROSTER</span>
                  <span>{room.players.length} ONLINE</span>
                </div>
                <div
                  data-testid="mp-player-roster"
                  className="divide-y divide-white/8 rounded-lg border border-white/12 bg-[#111722]"
                >
                  {room.players.map((p, idx) => {
                    const liv =
                      SHOWCASE_LIVERIES.find((l) => l.id === p.liveryId) ?? DEFAULT_LIVERY;
                    const isSelf = p.id === mpState.playerId;
                    return (
                      <div
                        key={p.id}
                        data-testid={`mp-roster-row-${idx}`}
                        className={`flex items-center justify-between px-3 py-2.5 text-xs ${
                          isSelf ? 'bg-cyan-500/10' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="w-7 font-telemetry text-xs font-bold text-slate-400">
                            P{idx + 1}
                          </span>
                          <span
                            className="h-3.5 w-3.5 rounded-xs border border-white/30"
                            style={{ backgroundColor: liv.swatchHex }}
                          />
                          <span className="font-bold text-white">
                            {p.name}
                            {isSelf ? ' (YOU)' : ''}
                          </span>
                          <span className="text-[11px] text-slate-400">{liv.teamName}</span>
                          {p.isHost && (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                              <Crown className="h-3 w-3" aria-hidden="true" />
                              HOST
                            </span>
                          )}
                        </div>
                        <span
                          className={`rounded px-2 py-0.5 font-telemetry text-[10px] font-bold ${
                            p.ready
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-slate-700/60 text-slate-300'
                          }`}
                        >
                          {p.ready ? 'READY' : 'WAITING'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Action Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  data-testid="mp-leave-room-btn"
                  onClick={onLeaveRoom}
                  className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-md border border-white/15 bg-[#151d29] px-3.5 text-xs font-bold text-slate-300 hover:bg-white/10 hover:text-white"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  LEAVE ROOM
                </button>

                <div className="flex flex-1 justify-end gap-2">
                  {!isHost && localPlayer && (
                    <button
                      type="button"
                      data-testid="mp-ready-btn"
                      onClick={() =>
                        onToggleReady(!localPlayer.ready, selectedLiveryId, driverName)
                      }
                      className={`min-h-[42px] cursor-pointer rounded-md px-5 font-display text-sm font-bold tracking-wider ${
                        localPlayer.ready
                          ? 'border border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                          : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                      }`}
                    >
                      {localPlayer.ready ? 'READY ✓' : 'MARK READY'}
                    </button>
                  )}

                  {isHost && (
                    <button
                      type="button"
                      data-testid="mp-start-race-btn"
                      disabled={mpState.busy}
                      onClick={onStartRace}
                      className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-md bg-[#dc0700] px-6 font-display text-base font-bold tracking-wider text-white shadow-lg hover:bg-[#f0130c] disabled:opacity-60"
                    >
                      <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                      {mpState.busy ? 'LAUNCHING…' : 'START MULTIPLAYER RACE'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
