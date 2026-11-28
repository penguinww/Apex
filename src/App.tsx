import {
  ChevronDown,
  Database,
  Flag,
  Globe,
  MapPin,
  Maximize2,
  Minimize2,
  Music,
  Play,
  RotateCcw,
  Smartphone,
  Sparkles,
  Trophy,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CareerHub } from './components/CareerHub';
import { DatabaseHub } from './components/DatabaseHub';
import { GraphicsDebugOverlay } from './components/GraphicsDebugOverlay';
import { LoadingScreen } from './components/LoadingScreen';
import { LobbyMusicPlayer } from './components/LobbyMusicPlayer';
import { MobileController, type SteerMode } from './components/MobileController';
import { MultiplayerLobby } from './components/MultiplayerLobby';
import { RaceHud } from './components/RaceHud';
import { RotatePrompt } from './components/RotatePrompt';
import { TrackSelector } from './components/TrackSelector';
import {
  deleteCareerFromDb,
  getOrCreateDriverId,
  getStoredDriverName,
  loadCareerFromDb,
  recordRaceToDb,
  saveCareerToDb,
} from './game/dbClient';
import {
  enterDocumentFullscreen,
  isDocumentFullscreen,
  isFullscreenSupported,
  subscribeFullscreenChange,
  toggleDocumentFullscreen,
  tryLockLandscapeOrientation,
} from './game/fullscreen';
import {
  GAMEPLAY_MUSIC_DEFAULT_VOLUME,
  GAMEPLAY_MUSIC_TITLE,
  GAMEPLAY_MUSIC_VIDEO_ID,
  LOBBY_MUSIC_DEFAULT_VOLUME,
  LOBBY_MUSIC_STORAGE_KEY,
  LOBBY_MUSIC_TITLE,
  LOBBY_MUSIC_VIDEO_ID,
  shouldPlayGameplayMusic,
  shouldPlayLobbyMusic,
} from './game/lobbyMusic';
import {
  VercelMultiplayerClient,
  type MultiplayerClientState,
} from './game/multiplayerClient';
import { normalizeRoomCode } from './multiplayer/roomStore';
import type { RoomSettings } from './multiplayer/types';
import { CAR_SERIES_LIST, CAR_SERIES_SPECS, type CarSeries } from './game/carFactory';
import {
  CAREER_CALENDARS,
  TOTAL_CAREER_LADDER_RACES,
  clearCareerState,
  getNextCareerRace,
  getRivalryHeatMap,
  loadCareerState,
  recordCareerRaceResult,
  saveCareerState,
  type CareerRaceEvent,
  type CareerState,
} from './game/career';
import { DEFAULT_LIVERY, SHOWCASE_LIVERIES } from './game/liveries';
import {
  TIRE_COMPOUND_LIST,
  WEATHER_LIST,
  type AssistPresetId,
  type ControlInputs,
  type TireCompound,
  type WeatherCondition,
} from './game/physics';
import {
  GRAPHICS_PRESETS,
  GRAPHICS_QUALITY_LIST,
  getNextGraphicsQuality,
  type GraphicsQuality,
  type GraphicsTuningOverrides,
} from './game/graphics';
import {
  ApexRaceEngine,
  CAMERA_MODE_LABELS,
  CAMERA_MODE_ORDER,
  MAX_BASE_FOV,
  MIN_BASE_FOV,
  buildMinimapGeometry,
  type RaceHudSnapshot,
  type ShowroomFocus,
} from './game/raceEngine';
import { formatRaceTime } from './game/raceRules';
import type { AiDifficulty } from './game/rivals';
import { TRACK } from './game/track';
import { DEFAULT_TRACK_SLUG, getKitLabel, getTrackCatalogEntry } from './game/tracksCatalog';

const DEFAULT_META = getTrackCatalogEntry(DEFAULT_TRACK_SLUG);
const DEFAULT_MINIMAP = buildMinimapGeometry(TRACK);

const INITIAL_SNAPSHOT: RaceHudSnapshot = {
  phase: 'title',
  trackSlug: DEFAULT_META.slug,
  round: DEFAULT_META.round,
  grandPrix: DEFAULT_META.grandPrix,
  circuitName: DEFAULT_META.circuitName,
  city: DEFAULT_META.city,
  country: DEFAULT_META.country,
  lengthKm: DEFAULT_META.lengthKm,
  catalogLaps: DEFAULT_META.laps,
  selectedLaps: 3,
  kit: DEFAULT_META.kit,
  kitLabel: getKitLabel(DEFAULT_META.kit),
  series: 'f1',
  liveryId: DEFAULT_LIVERY.id,
  lighting: DEFAULT_META.defaultLighting,
  graphicsQuality: 'ultra',
  cameraMode: 'cockpit',
  baseFov: 74,
  transparentHalo: false,
  minimalHud: false,
  muted: false,
  modelLoaded: false,
  worldModelsLoaded: false,
  loadingTrack: false,
  aiDifficulty: 'easy',
  weather: 'dry',
  assistPreset: 'sport',
  speedKmh: 0,
  gear: 1,
  rpmNorm: 0.22,
  ersBattery: 100,
  ersActive: false,
  ersHarvesting: false,
  inDrsZone: false,
  drsActive: false,
  drsDetectionArmed: false,
  slipstreamActive: false,
  tireTemp: 62,
  tireCompound: 'soft',
  tireHealth: 100,
  tireStatus: 'OPTIMAL',
  flatSpot: 0,
  brakeBias: 0.56,
  inPitLane: false,
  pitLimiterActive: false,
  pitStopTimer: 0,
  pitRequested: false,
  nextPitCompound: 'medium',
  damage: 0,
  frontWingDamage: 0,
  retired: false,
  surface: 'asphalt',
  cornerName: 'HAMILTON STRAIGHT',
  position: 23,
  totalCars: 23,
  currentLap: 1,
  totalLaps: 3,
  raceTimeSec: 0,
  currentLapTimeSec: 0,
  bestLapTimeSec: null,
  lastLapTimeSec: null,
  sectorColors: ['none', 'none', 'none'],
  lastSectorTimes: [null, null, null],
  flagStatus: 'green',
  trackLimitsWarnings: 0,
  timePenaltySec: 0,
  gapAheadSec: null,
  radioMessage: '',
  redLights: 0,
  lightsOut: false,
  lightsBannerTimer: 0,
  launchNotice: '',
  lapNotice: '',
  standings: [],
  miniDots: [],
  mapTrackPoints: DEFAULT_MINIMAP.points,
  mapStartX: DEFAULT_MINIMAP.startX,
  mapStartY: DEFAULT_MINIMAP.startY,
  battledRivalIds: [],
  playerX: 0,
  playerZ: 0,
  playerHeading: 0,
  playerLapProgress: 0,
};

const AI_DIFFICULTIES: { id: AiDifficulty; label: string }[] = [
  { id: 'easy', label: 'Easy' },
  { id: 'medium', label: 'Medium' },
  { id: 'pro', label: 'Pro' },
];

const ASSIST_PRESETS: { id: AssistPresetId; label: string }[] = [
  { id: 'off', label: 'Pro' },
  { id: 'sport', label: 'Sport' },
  { id: 'full', label: 'Full' },
];

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ApexRaceEngine | null>(null);

  // Stage 1 UI state is initialized and bound immediately BEFORE Stage 2 3D engine setup.
  const [snapshot, setSnapshot] = useState<RaceHudSnapshot>(INITIAL_SNAPSHOT);
  const [engineReady, setEngineReady] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [initialBootLoading, setInitialBootLoading] = useState(true);
  const bootStartRef = useRef<number>(Date.now());

  // Mobile landscape, Auto-Rotate & Auto-Fullscreen state
  const [isPortraitMobile, setIsPortraitMobile] = useState(false);
  const [isShortLandscape, setIsShortLandscape] = useState(false);
  const [portraitDismissed, setPortraitDismissed] = useState(true);
  const [manualRotate, setManualRotate] = useState(false);
  const userToggledRotateRef = useRef<boolean>(false);
  const userExitedFullscreenRef = useRef<boolean>(false);
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [touchOverride, setTouchOverride] = useState<'auto' | 'on' | 'off'>('auto');
  const [steerMode, setSteerMode] = useState<SteerMode>('buttons');
  const [fullscreenSupported] = useState<boolean>(() => isFullscreenSupported());
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => isDocumentFullscreen());

  // Lobby background music state (plays on title/lobby screens, auto-pauses during race)
  const [lobbyMusicMuted, setLobbyMusicMuted] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(LOBBY_MUSIC_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [lobbyMusicPlaying, setLobbyMusicPlaying] = useState(false);
  const [lobbyMusicTrigger, setLobbyMusicTrigger] = useState(0);
  const [gameplayMusicTrigger, setGameplayMusicTrigger] = useState(0);

  // Menus, Career progression, Database Hub & Online Multiplayer
  const [trackMenuOpen, setTrackMenuOpen] = useState(false);
  const [careerHubOpen, setCareerHubOpen] = useState(false);
  const [dbHubOpen, setDbHubOpen] = useState(false);
  const [mpLobbyOpen, setMpLobbyOpen] = useState(false);
  const [driverId] = useState<string>(() => getOrCreateDriverId());
  const [driverName, setDriverName] = useState<string>(() => getStoredDriverName());
  const [initialRoomCode, setInitialRoomCode] = useState<string>('');
  const mpClientRef = useRef<VercelMultiplayerClient | null>(null);
  const [mpState, setMpState] = useState<MultiplayerClientState>({
    connected: false,
    playerId: '',
    room: null,
    p2pPeersConnected: 0,
    transportLabel: 'Vercel API Relay',
    storageBackend: 'memory',
    pingMs: null,
    error: null,
    busy: false,
  });
  const [career, setCareer] = useState<CareerState | null>(() => loadCareerState());
  const [activeRaceMode, setActiveRaceMode] = useState<'quick' | 'career' | 'multiplayer'>('quick');
  const [activeCareerEvent, setActiveCareerEvent] = useState<CareerRaceEvent | null>(null);
  const careerResultRecordedRef = useRef<boolean>(false);
  const dbResultRecordedRef = useRef<boolean>(false);

  // Automatically dismiss initial animated loop loading screen once 3D engine, F1 chassis & world GLBs finish loading
  useEffect(() => {
    if (!initialBootLoading) return;
    if (bootError) {
      setInitialBootLoading(false);
      return;
    }
    const elapsed = Date.now() - bootStartRef.current;
    if (engineReady && snapshot.modelLoaded && snapshot.worldModelsLoaded) {
      const remaining = Math.max(0, 1150 - elapsed);
      const timer = window.setTimeout(() => setInitialBootLoading(false), remaining);
      return () => window.clearTimeout(timer);
    }
    // Failsafe cap so slow/offline networks never trap the user on the loading screen
    const maxTimer = window.setTimeout(() => setInitialBootLoading(false), 5500);
    return () => window.clearTimeout(maxTimer);
  }, [initialBootLoading, engineReady, snapshot.modelLoaded, snapshot.worldModelsLoaded, bootError]);

  // Auto-Fullscreen & Landscape Orientation Lock on open (+ guaranteed engage on first user interaction)
  useEffect(() => {
    tryLockLandscapeOrientation();
    if (!fullscreenSupported) return;

    const tryAutoEnter = () => {
      if (userExitedFullscreenRef.current || isDocumentFullscreen()) return;
      void enterDocumentFullscreen(document.documentElement, true).then((entered) => {
        if (entered) {
          setIsFullscreen(true);
          window.requestAnimationFrame(() => engineRef.current?.handleResize());
        }
      });
    };

    // Attempt immediately on load (succeeds directly in PWA / WebView / permissive contexts)
    tryAutoEnter();

    // Standard browsers require a user gesture for requestFullscreen(); engage seamlessly on first tap/click/key
    const onFirstGesture = () => {
      if (userExitedFullscreenRef.current || isDocumentFullscreen()) return;
      void enterDocumentFullscreen(document.documentElement, true).then((entered) => {
        if (entered) {
          setIsFullscreen(true);
          window.removeEventListener('pointerdown', onFirstGesture, true);
          window.removeEventListener('keydown', onFirstGesture, true);
          window.requestAnimationFrame(() => engineRef.current?.handleResize());
        }
      });
    };

    window.addEventListener('pointerdown', onFirstGesture, true);
    window.addEventListener('keydown', onFirstGesture, true);
    return () => {
      window.removeEventListener('pointerdown', onFirstGesture, true);
      window.removeEventListener('keydown', onFirstGesture, true);
    };
  }, [fullscreenSupported]);

  // Viewport, automatic landscape rotation on portrait mobile & touch detection
  useEffect(() => {
    const checkViewport = () => {
      const vv = window.visualViewport;
      const w = Math.round(vv?.width ?? window.innerWidth);
      const h = Math.round(vv?.height ?? window.innerHeight);
      const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
      const hasTouch = coarse || navigator.maxTouchPoints > 0 || w <= 960;
      setIsTouchDevice(hasTouch);
      const portrait = h > w && (w < 820 || coarse);
      setIsPortraitMobile(portrait);
      setIsShortLandscape(w > h && h <= 520);

      // Automatically rotate to horizontal landscape on portrait mobile devices when opened
      if (portrait && !userToggledRotateRef.current) {
        setManualRotate(true);
        setPortraitDismissed(true);
        tryLockLandscapeOrientation();
      } else if (!portrait && w > h) {
        // If user physically rotates device to landscape, release CSS rotation automatically
        userToggledRotateRef.current = false;
        setManualRotate(false);
      }
      engineRef.current?.handleResize();
    };

    checkViewport();
    window.addEventListener('resize', checkViewport);
    window.addEventListener('orientationchange', checkViewport);
    window.visualViewport?.addEventListener('resize', checkViewport);
    const unsubFs = subscribeFullscreenChange((fs) => {
      setIsFullscreen(fs);
      window.requestAnimationFrame(() => {
        checkViewport();
        engineRef.current?.handleResize();
      });
    });
    return () => {
      window.removeEventListener('resize', checkViewport);
      window.removeEventListener('orientationchange', checkViewport);
      window.visualViewport?.removeEventListener('resize', checkViewport);
      unsubFs();
    };
  }, []);

  // Re-measure WebGL canvas cleanly whenever manual 90° rotation toggles
  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      engineRef.current?.handleResize();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [manualRotate]);

  // Stage 2: Isolated 3D Three.js engine boot wrapped in try/catch.
  // #gl is strictly a holder <div> — ApexRaceEngine creates its own <canvas> inside #gl.
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    let engine: ApexRaceEngine | null = null;
    try {
      engine = new ApexRaceEngine(
        mount,
        (snap) => setSnapshot(snap),
        (lost) => setContextLost(lost)
      );
      engineRef.current = engine;
      (window as unknown as { __apexEngine?: ApexRaceEngine }).__apexEngine = engine;
      setEngineReady(true);
      setBootError(null);

      const params = new URLSearchParams(window.location.search);
      const qWeather = params.get('weather');
      if (qWeather === 'dry' || qWeather === 'damp' || qWeather === 'rain') {
        engine.setWeather(qWeather);
      }
      const qAssists = params.get('assists');
      if (qAssists === 'off' || qAssists === 'sport' || qAssists === 'full') {
        engine.setAssistPreset(qAssists);
      }
      if (params.get('autostart') === '1') {
        engine.startRace(params.get('skipLights') === '1');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setBootError(message);
      setEngineReady(false);
    }

    return () => {
      if (engine) {
        engine.dispose();
      }
      engineRef.current = null;
    };
  }, []);

  // Initialize Vercel Multiplayer Client (WebRTC P2P + Vercel /api/mp Serverless Sync)
  useEffect(() => {
    const client = new VercelMultiplayerClient({
      onStateChange: (next) => {
        setMpState(next);
        if (next.room && next.room.status === 'racing') {
          engineRef.current?.syncMultiplayerRoster(next.room.players, next.playerId);
        }
      },
      onRemoteTelemetry: (updates) => {
        engineRef.current?.applyRemotePlayerTelemetry(updates);
      },
      onRaceStart: (room) => {
        setMpLobbyOpen(false);
        setTrackMenuOpen(false);
        setCareerHubOpen(false);
        setActiveRaceMode('multiplayer');
        setActiveCareerEvent(null);
        careerResultRecordedRef.current = false;
        setGameplayMusicTrigger((n) => n + 1);
        const me = room.players.find((p) => p.id === client.playerId);
        void engineRef.current?.startMultiplayerRace({
          trackSlug: room.settings.trackSlug,
          series: room.settings.series,
          laps: room.settings.laps,
          liveryId: me?.liveryId || DEFAULT_LIVERY.id,
          aiCount: room.settings.aiCount,
          localPlayerId: client.playerId,
          players: room.players,
        });
      },
    });
    mpClientRef.current = client;
    setMpState(client.getState());

    // Check if opened via Vercel room invite link (?room=XXXXXX)
    const params = new URLSearchParams(window.location.search);
    const inviteCode = normalizeRoomCode(params.get('room') || '');
    if (inviteCode.length >= 4) {
      setInitialRoomCode(inviteCode);
      setMpLobbyOpen(true);
    }

    const onUnload = () => {
      void client.leaveRoom();
    };
    window.addEventListener('beforeunload', onUnload);

    return () => {
      window.removeEventListener('beforeunload', onUnload);
      client.dispose();
      mpClientRef.current = null;
    };
  }, []);

  // Stream local player car telemetry at 20Hz to remote players during active multiplayer races
  useEffect(() => {
    const inMpRace =
      activeRaceMode === 'multiplayer' &&
      mpState.connected &&
      (snapshot.phase === 'countdown' ||
        snapshot.phase === 'racing' ||
        snapshot.phase === 'finished');

    mpClientRef.current?.setRacingActive(inMpRace);
    if (!inMpRace) return;

    const timer = window.setInterval(() => {
      const engine = engineRef.current;
      const client = mpClientRef.current;
      if (!engine || !client) return;
      client.pushLocalTelemetry(engine.getLocalTelemetryPacket(client.playerId));
    }, 50);

    return () => window.clearInterval(timer);
  }, [activeRaceMode, mpState.connected, snapshot.phase]);

  // Hydrate cloud career save from SQLite database if not yet present locally
  useEffect(() => {
    if (career) return;
    let active = true;
    void loadCareerFromDb(driverId).then((saved) => {
      if (active && saved) {
        setCareer(saved);
        saveCareerState(saved);
      }
    });
    return () => {
      active = false;
    };
  }, [driverId, career]);

  // Persist every completed race (Quick, Career, Multiplayer) into the FIA Telemetry SQLite Database
  useEffect(() => {
    if (snapshot.phase !== 'finished') {
      dbResultRecordedRef.current = false;
      return;
    }
    if (dbResultRecordedRef.current) return;
    dbResultRecordedRef.current = true;

    const effectiveName =
      activeRaceMode === 'career' && career?.driverName ? career.driverName : driverName;

    void recordRaceToDb({
      driverId,
      driverName: effectiveName,
      trackSlug: snapshot.trackSlug,
      series: snapshot.series,
      liveryId: snapshot.liveryId,
      mode: activeRaceMode,
      position: snapshot.position,
      totalCars: snapshot.totalCars,
      laps: snapshot.totalLaps,
      raceTimeSec: snapshot.raceTimeSec,
      bestLapSec: snapshot.bestLapTimeSec,
      tireCompound: snapshot.tireCompound,
      aiDifficulty: snapshot.aiDifficulty,
      retired: snapshot.retired,
    });
  }, [
    snapshot.phase,
    snapshot.trackSlug,
    snapshot.series,
    snapshot.liveryId,
    snapshot.position,
    snapshot.totalCars,
    snapshot.totalLaps,
    snapshot.raceTimeSec,
    snapshot.bestLapTimeSec,
    snapshot.tireCompound,
    snapshot.aiDifficulty,
    snapshot.retired,
    activeRaceMode,
    career,
    driverId,
    driverName,
  ]);

  // Record career race points, standings, rivalries & promotion once on checkered flag
  useEffect(() => {
    if (snapshot.phase !== 'finished') {
      careerResultRecordedRef.current = false;
      return;
    }
    if (activeRaceMode !== 'career' || !career || careerResultRecordedRef.current) {
      return;
    }
    careerResultRecordedRef.current = true;
    const nextState = recordCareerRaceResult(career, {
      finishingOrderIds: snapshot.standings.map((row) => row.id),
      playerRetired: snapshot.retired,
      playerFastestLap: !snapshot.retired && snapshot.position <= 3 && snapshot.bestLapTimeSec !== null,
      battledRivalIds: snapshot.battledRivalIds,
    });
    setCareer(nextState);
    saveCareerState(nextState);
    void saveCareerToDb(driverId, nextState);
  }, [
    snapshot.phase,
    snapshot.position,
    snapshot.retired,
    snapshot.standings,
    snapshot.battledRivalIds,
    snapshot.bestLapTimeSec,
    activeRaceMode,
    career,
    driverId,
  ]);

  const isStageRotated = manualRotate && isPortraitMobile;
  const isCompactLandscape = isShortLandscape || isStageRotated;

  // Horizontal touch controls appear as soon as a race starts (countdown or racing) on touch/mobile or rotated mode
  const showTouchControls =
    (snapshot.phase === 'countdown' || snapshot.phase === 'racing') &&
    (touchOverride === 'on' ||
      (touchOverride === 'auto' && (isTouchDevice || isStageRotated)));

  const lapOptions = useMemo(() => {
    const opts = [3, 5, 10, snapshot.catalogLaps];
    return Array.from(new Set(opts));
  }, [snapshot.catalogLaps]);

  const handleStartQuickRace = useCallback(() => {
    setTrackMenuOpen(false);
    setCareerHubOpen(false);
    setDbHubOpen(false);
    setActiveRaceMode('quick');
    setActiveCareerEvent(null);
    careerResultRecordedRef.current = false;
    dbResultRecordedRef.current = false;
    setGameplayMusicTrigger((n) => n + 1);
    (document.activeElement as HTMLElement | null)?.blur?.();
    engineRef.current?.startRace(false, true);
  }, []);

  const handleCreateCareer = useCallback(
    (nextCareer: CareerState) => {
      setCareer(nextCareer);
      saveCareerState(nextCareer);
      void saveCareerToDb(driverId, nextCareer);
      engineRef.current?.setLivery(nextCareer.liveryId);
      engineRef.current?.setSeries(nextCareer.series);
    },
    [driverId]
  );

  const handleToggleCareerFullLaps = useCallback(
    (full: boolean) => {
      setCareer((prev) => {
        if (!prev) return prev;
        const updated: CareerState = { ...prev, fullRaceLength: full };
        saveCareerState(updated);
        void saveCareerToDb(driverId, updated);
        return updated;
      });
    },
    [driverId]
  );

  const handleResetCareer = useCallback(() => {
    clearCareerState();
    void deleteCareerFromDb(driverId);
    setCareer(null);
    setActiveCareerEvent(null);
  }, [driverId]);

  const handleStartCareerRace = useCallback((currentCareer: CareerState) => {
    const nextEvent = getNextCareerRace(currentCareer);
    const laps = currentCareer.fullRaceLength ? nextEvent.fullLaps : nextEvent.defaultLaps;
    setCareerHubOpen(false);
    setTrackMenuOpen(false);
    setActiveRaceMode('career');
    setActiveCareerEvent(nextEvent);
    careerResultRecordedRef.current = false;
    setGameplayMusicTrigger((n) => n + 1);
    (document.activeElement as HTMLElement | null)?.blur?.();
    void engineRef.current?.startCareerRace({
      trackSlug: nextEvent.trackSlug,
      series: currentCareer.series,
      laps,
      liveryId: currentCareer.liveryId,
      rivalryHeatMap: getRivalryHeatMap(currentCareer),
    });
  }, []);

  const handleContinueNextCareerRace = useCallback(() => {
    if (!career) {
      setCareerHubOpen(true);
      engineRef.current?.returnToTitle();
      return;
    }
    handleStartCareerRace(career);
  }, [career, handleStartCareerRace]);

  const handleToggleRotate = useCallback(() => {
    userToggledRotateRef.current = true;
    setPortraitDismissed(true);
    setManualRotate((prev) => !prev);
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    const wasFs = isDocumentFullscreen();
    if (wasFs) {
      userExitedFullscreenRef.current = true;
    } else {
      userExitedFullscreenRef.current = false;
    }
    void toggleDocumentFullscreen(document.documentElement, true).then((fs) => {
      setIsFullscreen(fs);
      window.requestAnimationFrame(() => {
        engineRef.current?.handleResize();
      });
    });
  }, []);

  const handleToggleLobbyMusic = useCallback(() => {
    setLobbyMusicMuted((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(LOBBY_MUSIC_STORAGE_KEY, String(next));
      } catch {
        // ignore storage restrictions
      }
      if (!next) {
        setLobbyMusicTrigger((n) => n + 1);
        setGameplayMusicTrigger((n) => n + 1);
      }
      return next;
    });
  }, []);

  const handleRotateNowFromPrompt = useCallback(() => {
    setPortraitDismissed(true);
    setManualRotate(true);
  }, []);

  const handleSelectTrack = useCallback((slug: string) => {
    void engineRef.current?.setTrack(slug);
  }, []);

  const handleSelectSeries = useCallback((series: CarSeries) => {
    engineRef.current?.setSeries(series);
  }, []);

  const handleSelectCompound = useCallback((compound: TireCompound) => {
    engineRef.current?.setTireCompound(compound);
  }, []);

  const handleSelectDifficulty = useCallback((diff: AiDifficulty) => {
    engineRef.current?.setAiDifficulty(diff);
  }, []);

  const handleSelectGraphicsQuality = useCallback((quality: GraphicsQuality) => {
    engineRef.current?.setGraphicsQuality(quality);
  }, []);

  const handleCycleGraphicsQuality = useCallback(() => {
    const next = getNextGraphicsQuality(snapshot.graphicsQuality);
    engineRef.current?.setGraphicsQuality(next);
  }, [snapshot.graphicsQuality]);

  const handleUpdateGraphicsTuning = useCallback((patch: Partial<GraphicsTuningOverrides>) => {
    engineRef.current?.setGraphicsTuning(patch);
  }, []);

  const handleResetGraphicsTuning = useCallback(() => {
    engineRef.current?.resetGraphicsTuning();
  }, []);

  const handleSelectLivery = useCallback((liveryId: string) => {
    engineRef.current?.setLivery(liveryId);
  }, []);

  const handleSelectLaps = useCallback((laps: number) => {
    engineRef.current?.setRaceLaps(laps);
  }, []);

  const handleTouchInputs = useCallback((next: Partial<ControlInputs>) => {
    if (next.throttle || next.brake || next.steer || next.ers) {
      engineRef.current?.audio.unlock();
    }
    engineRef.current?.setTouchInputs(next);
  }, []);

  const cycleSteerMode = useCallback(() => {
    setSteerMode((prev) => (prev === 'buttons' ? 'slider' : 'buttons'));
  }, []);

  const activeLivery =
    SHOWCASE_LIVERIES.find((l) => l.id === snapshot.liveryId) ?? SHOWCASE_LIVERIES[0];
  const activeSeriesSpec = CAR_SERIES_SPECS[snapshot.series];

  const careerBadge =
    activeRaceMode === 'career' && activeCareerEvent && career
      ? `${career.series.toUpperCase()} R${activeCareerEvent.roundNumber} · ${activeCareerEvent.formatLabel.toUpperCase()}`
      : null;

  const multiplayerBadge =
    activeRaceMode === 'multiplayer' && mpState.room
      ? `ONLINE · ${mpState.room.code} · ${mpState.room.players.length}P${
          mpState.pingMs !== null ? ` · ${mpState.pingMs}ms` : ''
        }`
      : null;

  const handleMpCreateRoom = useCallback(
    async (driverName: string, liveryId: string, settings: RoomSettings) => {
      const ok = (await mpClientRef.current?.createRoom(driverName, liveryId, settings)) ?? false;
      return ok;
    },
    []
  );

  const handleMpJoinRoom = useCallback(
    async (code: string, driverName: string, liveryId: string) => {
      const ok = (await mpClientRef.current?.joinRoom(code, driverName, liveryId)) ?? false;
      return ok;
    },
    []
  );

  const handleMpToggleReady = useCallback(
    (ready: boolean, liveryId: string, driverName: string) => {
      void mpClientRef.current?.toggleReady(ready, liveryId, driverName);
    },
    []
  );

  const handleMpUpdateSettings = useCallback((patch: Partial<RoomSettings>) => {
    void mpClientRef.current?.updateSettings(patch);
  }, []);

  const handleMpStartRace = useCallback(() => {
    void mpClientRef.current?.startRace();
  }, []);

  const handleMpLeaveRoom = useCallback(() => {
    void mpClientRef.current?.leaveRoom();
    if (activeRaceMode === 'multiplayer') {
      setActiveRaceMode('quick');
      engineRef.current?.returnToTitle();
    }
  }, [activeRaceMode]);

  const handleReturnToMpLobby = useCallback(() => {
    void mpClientRef.current?.returnToLobby();
    engineRef.current?.returnToTitle();
    setMpLobbyOpen(true);
  }, []);

  const nextCareerPreview = career ? getNextCareerRace(career) : null;
  const careerRacesTotalInSeries = career ? CAREER_CALENDARS[career.series].totalRaces : 0;

  const bootStatusText = bootError
    ? `Boot: UI ready · 3D error (${bootError})`
    : engineReady
    ? `Boot: UI ready · 3D ready · ${
        snapshot.modelLoaded ? 'F1 GLB' : 'Loading F1…'
      } · ${
        snapshot.worldModelsLoaded ? '55 World GLBs' : 'Streaming 3D World…'
      } · 25 tracks · ${CAMERA_MODE_LABELS[snapshot.cameraMode]} POV (${snapshot.baseFov}° FOV)`
    : 'Boot: UI ready · Starting 3D engine…';

  // Stage container supports 90° manual landscape rotation on portrait phones so WebGL, HUD,
  // and bottom touch controls stay completely upright and playable at the bottom edge.
  const stageClass = isStageRotated
    ? 'fixed top-0 left-0 overflow-hidden bg-[#090c10]'
    : 'relative h-full w-full overflow-hidden bg-[#090c10]';

  const stageStyle = isStageRotated
    ? ({
        width: '100dvh',
        height: '100vw',
        transform: 'rotate(90deg) translateY(-100%)',
        transformOrigin: 'top left',
      } as const)
    : undefined;

  return (
    <main
      className="relative h-full w-full overflow-hidden bg-[#090c10]"
      data-phase={snapshot.phase}
      data-mode={activeRaceMode}
      data-rotated={isStageRotated}
      data-compact-landscape={isCompactLandscape}
      data-fullscreen={isFullscreen}
      data-speed-kmh={snapshot.speedKmh}
      data-tire-health={snapshot.tireHealth}
      data-tire-status={snapshot.tireStatus}
      data-damage={snapshot.damage}
      data-retired={snapshot.retired}
      data-player-x={snapshot.playerX.toFixed(2)}
      data-player-z={snapshot.playerZ.toFixed(2)}
    >
      <LobbyMusicPlayer
        testId="lobby-music-host"
        videoId={LOBBY_MUSIC_VIDEO_ID}
        volume={LOBBY_MUSIC_DEFAULT_VOLUME}
        title={`Lobby BGM: ${LOBBY_MUSIC_TITLE}`}
        active={shouldPlayLobbyMusic(snapshot.phase, false)}
        muted={lobbyMusicMuted}
        playTrigger={lobbyMusicTrigger}
        onPlayingChange={setLobbyMusicPlaying}
      />

      <LobbyMusicPlayer
        testId="gameplay-music-host"
        videoId={GAMEPLAY_MUSIC_VIDEO_ID}
        volume={GAMEPLAY_MUSIC_DEFAULT_VOLUME}
        title={`Gameplay BGM: ${GAMEPLAY_MUSIC_TITLE}`}
        active={shouldPlayGameplayMusic(snapshot.phase, false, false)}
        muted={lobbyMusicMuted || snapshot.muted}
        playTrigger={gameplayMusicTrigger}
      />

      <div className={stageClass} style={stageStyle}>
        {/* Boot Fix #2: #gl is strictly a holder <div> — Three.js mounts its own <canvas> inside #gl */}
        <div
          id="gl"
          ref={canvasMountRef}
          data-testid="race-canvas-mount"
          className={`absolute inset-0 h-full w-full ${snapshot.phase === 'title' ? 'cursor-grab active:cursor-grabbing' : ''}`}
        />

        {/* TITLE SCREEN OVERLAY — Pointer-transparent center/right lets players drag-orbit & zoom the live 3D Showroom! */}
        {snapshot.phase === 'title' && (
          <div
            data-testid="title-screen"
            className={`pointer-events-none absolute inset-0 z-20 flex flex-col justify-between gap-2 bg-gradient-to-r from-[#070a0f]/78 via-[#070a0f]/24 to-transparent ${
              isCompactLandscape
                ? 'pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.625rem,env(safe-area-inset-left))] pr-[max(0.625rem,env(safe-area-inset-right))]'
                : 'p-3 sm:p-5'
            }`}
          >
            {/* Top-Left Lockup & Compact Translucent Setup Card + Top-Right Utility Controls */}
            <div className="flex items-start justify-between gap-2">
              <div
                className={`pointer-events-auto mobile-scroll flex max-h-[82dvh] w-full flex-col items-start ${
                  isCompactLandscape ? 'max-w-[476px] gap-1.5' : 'max-w-[504px] gap-2'
                }`}
              >
                <div className="flex items-center gap-2.5 sm:gap-3">
                  <svg
                    viewBox="0 0 64 36"
                    className={`shrink-0 ${isCompactLandscape ? 'h-6 w-11' : 'h-8 w-14 sm:h-9 sm:w-16'}`}
                    fill="none"
                    aria-hidden="true"
                  >
                    <path d="M4 28L18 8H42L36 16H22L14 28H4Z" fill="#dc0700" />
                    <path d="M28 28L38 14H60L53 23H42L37 28H28Z" fill="#f8fafc" />
                  </svg>
                  <div>
                    <h1
                      className={`font-display font-bold italic tracking-wider text-white ${
                        isCompactLandscape ? 'text-2xl leading-none' : 'text-3xl sm:text-5xl'
                      }`}
                    >
                      APEX <span className="text-[#dc0700]">GP</span>
                    </h1>
                    <p
                      className={`font-medium tracking-wide text-slate-300 ${
                        isCompactLandscape ? 'text-[11px]' : 'text-xs'
                      }`}
                    >
                      {snapshot.grandPrix} · {snapshot.circuitName} ({snapshot.lengthKm.toFixed(3)} km)
                    </p>
                  </div>
                </div>

                {/* Compact Translucent Glass Pre-Race Setup Card */}
                <div
                  className={`w-full rounded-lg border border-white/15 bg-[#0b1018]/80 shadow-2xl backdrop-blur-md ${
                    isCompactLandscape ? 'p-2' : 'p-3'
                  }`}
                >
                  {/* Row 1: Circuit + Laps */}
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setTrackMenuOpen((o) => !o)}
                      aria-expanded={trackMenuOpen}
                      data-testid="track-selector-trigger"
                      className="inline-flex min-h-[36px] flex-1 cursor-pointer items-center justify-between gap-2 rounded-md border border-white/18 bg-[#151c27] px-3 py-1 text-left text-xs font-bold text-white transition-colors hover:bg-[#1d2635]"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <MapPin className="h-4 w-4 shrink-0 text-[#dc0700]" aria-hidden="true" />
                        <span className="truncate">
                          R{String(snapshot.round).padStart(2, '0')} · {snapshot.circuitName}
                        </span>
                      </span>
                      <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                    </button>

                    <div
                      className="flex items-center rounded-md border border-white/14 bg-[#141a24] p-0.5"
                      role="group"
                      aria-label="Race laps"
                    >
                      {lapOptions.map((laps) => {
                        const active = snapshot.selectedLaps === laps;
                        return (
                          <button
                            key={laps}
                            type="button"
                            onClick={() => handleSelectLaps(laps)}
                            aria-pressed={active}
                            className={`min-h-[30px] cursor-pointer rounded px-2 text-xs font-bold tabular-nums transition-colors ${
                              active
                                ? 'bg-white text-slate-950'
                                : 'text-slate-300 hover:bg-white/10 hover:text-white'
                            }`}
                          >
                            {laps}L
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Row 2: Category F4 -> F1 + AI Difficulty */}
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <div
                      className="flex items-center rounded-md border border-white/14 bg-[#141a24] p-0.5"
                      role="group"
                      aria-label="Formula category"
                    >
                      {CAR_SERIES_LIST.map((s) => {
                        const active = snapshot.series === s.id;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => handleSelectSeries(s.id)}
                            aria-pressed={active}
                            className={`min-h-[28px] cursor-pointer rounded px-2 text-xs font-bold transition-colors ${
                              active
                                ? 'bg-amber-400 text-slate-950'
                                : 'text-slate-300 hover:bg-white/10 hover:text-white'
                            }`}
                          >
                            {s.label}
                          </button>
                        );
                      })}
                    </div>

                    <div
                      className="flex items-center rounded-md border border-white/14 bg-[#141a24] p-0.5"
                      role="group"
                      aria-label="AI Difficulty"
                    >
                      {AI_DIFFICULTIES.map((d) => {
                        const active = snapshot.aiDifficulty === d.id;
                        return (
                          <button
                            key={d.id}
                            type="button"
                            data-testid={`ai-difficulty-${d.id}`}
                            onClick={() => handleSelectDifficulty(d.id)}
                            aria-pressed={active}
                            className={`min-h-[28px] cursor-pointer rounded px-2 text-[11px] font-bold transition-colors ${
                              active
                                ? 'bg-emerald-400 text-slate-950'
                                : 'text-slate-300 hover:bg-white/10 hover:text-white'
                            }`}
                          >
                            AI: {d.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Row 3: Weather Conditions (Dry / Damp / Rain) + Driving Assists (Pro / Sport / Full) */}
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <div
                      className="flex items-center rounded-md border border-white/14 bg-[#141a24] p-0.5"
                      role="group"
                      aria-label="Track weather"
                    >
                      {WEATHER_LIST.map((w) => {
                        const active = snapshot.weather === w.id;
                        return (
                          <button
                            key={w.id}
                            type="button"
                            data-testid={`weather-${w.id}`}
                            onClick={() => engineRef.current?.setWeather(w.id)}
                            aria-pressed={active}
                            className={`min-h-[26px] cursor-pointer rounded px-2 text-[11px] font-bold transition-colors ${
                              active
                                ? w.id === 'rain'
                                  ? 'bg-sky-400 text-slate-950'
                                  : w.id === 'damp'
                                  ? 'bg-emerald-400 text-slate-950'
                                  : 'bg-amber-300 text-slate-950'
                                : 'text-slate-300 hover:bg-white/10 hover:text-white'
                            }`}
                          >
                            {w.shortLabel}
                          </button>
                        );
                      })}
                    </div>

                    <div
                      className="flex items-center rounded-md border border-white/14 bg-[#141a24] p-0.5"
                      role="group"
                      aria-label="Driving assists"
                    >
                      {ASSIST_PRESETS.map((a) => {
                        const active = snapshot.assistPreset === a.id;
                        return (
                          <button
                            key={a.id}
                            type="button"
                            data-testid={`assist-${a.id}`}
                            onClick={() => engineRef.current?.setAssistPreset(a.id)}
                            aria-pressed={active}
                            className={`min-h-[26px] cursor-pointer rounded px-2 text-[11px] font-bold transition-colors ${
                              active
                                ? 'bg-cyan-400 text-slate-950'
                                : 'text-slate-300 hover:bg-white/10 hover:text-white'
                            }`}
                          >
                            TC/ABS: {a.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Row 4: All 5 Pirelli Tire Compounds (Soft / Medium / Hard / Inter / Wet) */}
                  <div className="mt-2 flex items-center justify-between gap-1.5">
                    <span className="text-[11px] font-semibold text-slate-300">
                      Tyres:
                    </span>
                    <div
                      className="flex items-center gap-0.5 rounded-md border border-white/14 bg-[#141a24] p-0.5"
                      role="group"
                      aria-label="Starting tire compound"
                    >
                      {TIRE_COMPOUND_LIST.map((c) => {
                        const active = snapshot.tireCompound === c.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            data-testid={`compound-${c.id}`}
                            onClick={() => handleSelectCompound(c.id)}
                            aria-pressed={active}
                            className={`flex min-h-[26px] cursor-pointer items-center gap-1 rounded px-1.5 text-[10px] font-bold transition-colors sm:px-2 sm:text-[11px] ${
                              active
                                ? 'bg-white/15 text-white ring-1 ring-white/50'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            <span
                              className="inline-block h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: c.colorHex }}
                            />
                            <span>{c.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Row 4: All 11 Real 2026 Team Livery Swatches */}
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Team livery">
                      {SHOWCASE_LIVERIES.map((livery) => {
                        const active = snapshot.liveryId === livery.id;
                        return (
                          <button
                            key={livery.id}
                            type="button"
                            onClick={() => handleSelectLivery(livery.id)}
                            aria-label={`${livery.teamName} livery`}
                            aria-pressed={active}
                            title={livery.teamName}
                            className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded border transition-transform ${
                              active
                                ? 'scale-105 border-white ring-1 ring-white/80'
                                : 'border-white/20 hover:border-white/60'
                            }`}
                          >
                            <span
                              className="h-3.5 w-3.5 rounded-xs"
                              style={{ backgroundColor: livery.swatchHex }}
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                    <span>
                      <strong className="text-slate-200">{activeLivery.teamName}</strong> ·{' '}
                      {activeSeriesSpec.title}
                    </span>
                    <span>Grid: P23 · 23 Cars (22 Rivals)</span>
                  </div>

                  {/* Primary CTAs: Quick Race + Career F4→F1 + Online Multiplayer */}
                  <div className={`${isCompactLandscape ? 'mt-2' : 'mt-2.5'} grid grid-cols-3 gap-1.5 sm:gap-2`}>
                    <button
                      type="button"
                      data-start="true"
                      data-testid="start-race-btn"
                      onClick={handleStartQuickRace}
                      className={`flex ${isCompactLandscape ? 'min-h-[38px] text-xs' : 'min-h-[44px] text-[13px]'} w-full cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-[#dc0700] px-2 py-1.5 font-display font-bold tracking-wide text-white shadow-lg transition-colors hover:bg-[#f0130c]`}
                    >
                      <Play className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden="true" />
                      <span>QUICK RACE</span>
                    </button>

                    <button
                      type="button"
                      data-testid="career-mode-btn"
                      onClick={() => setCareerHubOpen(true)}
                      className={`flex ${isCompactLandscape ? 'min-h-[38px] text-xs' : 'min-h-[44px] text-[13px]'} w-full cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-amber-400/50 bg-amber-400/15 px-2 py-1.5 font-display font-bold tracking-wide text-amber-200 shadow-lg transition-colors hover:bg-amber-400/25 hover:text-white`}
                    >
                      <Trophy className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
                      <span>
                        {career
                          ? `CAREER ${career.series.toUpperCase()}`
                          : 'CAREER F4→F1'}
                      </span>
                    </button>

                    <button
                      type="button"
                      data-testid="multiplayer-mode-btn"
                      onClick={() => setMpLobbyOpen(true)}
                      className={`relative flex ${isCompactLandscape ? 'min-h-[38px] text-xs' : 'min-h-[44px] text-[13px]'} w-full cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-cyan-400/40 bg-cyan-500/12 px-2 py-1.5 font-display font-bold tracking-wide text-cyan-200/90 shadow-lg transition-colors hover:bg-cyan-500/22 hover:text-white`}
                    >
                      <Globe className="h-3.5 w-3.5 shrink-0 text-cyan-300/80" aria-hidden="true" />
                      <span>MULTIPLAYER</span>
                      <span className="rounded bg-cyan-400/20 px-1 py-0.5 text-[8px] font-bold tracking-wider text-cyan-200 uppercase">
                        SOON
                      </span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Top-Right Utility: Database Records + Fullscreen + Graphics Quality + Lobby Music + Rotate buttons */}
              <div className="pointer-events-auto flex shrink-0 flex-wrap items-center justify-end gap-1.5 sm:gap-2">
                <button
                  type="button"
                  data-testid="database-hub-btn"
                  onClick={() => setDbHubOpen(true)}
                  aria-label="Open FIA Telemetry & Records Database"
                  title="FIA Telemetry & Records Database (Leaderboards & History)"
                  className={`flex ${isCompactLandscape ? 'h-8 px-2' : 'h-9 px-2.5'} cursor-pointer items-center gap-1.5 rounded-md border border-emerald-400/50 bg-[#0c1017]/90 text-xs font-bold text-emerald-200 transition-colors hover:bg-emerald-500/20 hover:text-white`}
                >
                  <Database className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                  <span>Records</span>
                </button>

                {fullscreenSupported && (
                  <button
                    type="button"
                    data-testid="title-fullscreen-btn"
                    onClick={handleToggleFullscreen}
                    aria-pressed={isFullscreen}
                    aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                    title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                    className={`flex ${isCompactLandscape ? 'h-8 px-2' : 'h-9 px-2.5'} cursor-pointer items-center gap-1.5 rounded-md border text-xs font-bold transition-colors ${
                      isFullscreen
                        ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/30'
                        : 'border-white/18 bg-[#0c1017]/88 text-slate-200 hover:bg-[#192130]'
                    }`}
                  >
                    {isFullscreen ? (
                      <Minimize2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <Maximize2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    <span className="hidden md:inline">
                      {isFullscreen ? 'Exit Full' : 'Fullscreen'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="graphics-quality-btn"
                  onClick={handleCycleGraphicsQuality}
                  aria-label={`Graphics Quality: ${GRAPHICS_PRESETS[snapshot.graphicsQuality].label}`}
                  title={`Graphics Quality: ${GRAPHICS_PRESETS[snapshot.graphicsQuality].label} (click to cycle)`}
                  className={`flex ${isCompactLandscape ? 'h-8 px-2' : 'h-9 px-2.5'} cursor-pointer items-center gap-1.5 rounded-md border text-xs font-bold transition-colors ${
                    snapshot.graphicsQuality === 'ultra'
                      ? 'border-cyan-400/55 bg-[#0c1017]/90 text-cyan-200 hover:bg-[#142030]'
                      : snapshot.graphicsQuality === 'high'
                      ? 'border-amber-400/50 bg-[#0c1017]/90 text-amber-200 hover:bg-[#192130]'
                      : 'border-white/18 bg-[#0c1017]/88 text-slate-300 hover:bg-[#192130]'
                  }`}
                >
                  <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{GRAPHICS_PRESETS[snapshot.graphicsQuality].shortLabel}</span>
                </button>

                <button
                  type="button"
                  data-testid="lobby-music-btn"
                  onClick={handleToggleLobbyMusic}
                  aria-pressed={!lobbyMusicMuted}
                  aria-label={
                    lobbyMusicMuted
                      ? `Unmute lobby music (${LOBBY_MUSIC_TITLE})`
                      : `Mute lobby music (${LOBBY_MUSIC_TITLE})`
                  }
                  title={`Lobby BGM: ${LOBBY_MUSIC_TITLE}`}
                  className={`flex ${isCompactLandscape ? 'h-8 px-2' : 'h-9 px-2.5'} cursor-pointer items-center gap-1.5 rounded-md border text-xs font-bold transition-colors ${
                    lobbyMusicMuted
                      ? 'border-white/15 bg-[#0c1017]/82 text-slate-400 hover:bg-[#192130] hover:text-slate-200'
                      : 'border-emerald-400/50 bg-[#0c1017]/90 text-emerald-200 hover:bg-[#15202b]'
                  }`}
                >
                  {lobbyMusicMuted ? (
                    <VolumeX className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  ) : (
                    <Music
                      className={`h-4 w-4 ${
                        lobbyMusicPlaying ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  <span className="hidden md:inline">
                    {lobbyMusicMuted ? 'BGM Off' : 'BGM'}
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="title-rotate-btn"
                  onClick={handleToggleRotate}
                  aria-pressed={manualRotate}
                  title="Rotate Screen to Landscape"
                  className={`flex ${isCompactLandscape ? 'h-8 px-2' : 'h-9 px-2.5'} cursor-pointer items-center gap-1.5 rounded-md border text-xs font-bold ${
                    manualRotate
                      ? 'border-amber-400 bg-amber-400/25 text-amber-200'
                      : 'border-white/18 bg-[#0c1017]/88 text-slate-200 hover:bg-[#192130]'
                  }`}
                >
                  <Smartphone className="h-4 w-4 rotate-90" aria-hidden="true" />
                  <span className="hidden md:inline">Rotate</span>
                </button>
              </div>
            </div>

            {/* Bottom Row: 3D Showroom Camera Focus Strip + Controls Hint + Boot Status Line */}
            <div className="flex shrink-0 flex-col gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="hidden text-xs font-medium tracking-wide text-slate-200 [text-shadow:0_1px_4px_rgba(0,0,0,0.95)] lg:block">
                  A/D Steer · W/S Gas/Brake · Space ERS · B Box Pit · T Next Tyre · V/N Brake Bias · C Camera · [ ] FOV · H OLED HUD
                </div>
                <div
                  data-testid="showroom-camera-bar"
                  className="pointer-events-auto ml-auto flex items-center gap-1 rounded-md border border-white/15 bg-[#0b1018]/80 px-1.5 py-1 shadow-lg backdrop-blur-md"
                >
                  <span className="hidden px-1.5 font-telemetry text-[9px] font-bold tracking-widest text-slate-400 uppercase sm:inline">
                    3D SHOWROOM
                  </span>
                  {(
                    [
                      { id: 'hero', label: 'Hero' },
                      { id: 'wheels', label: 'Wheels' },
                      { id: 'cockpit', label: 'Cockpit' },
                      { id: 'grid', label: 'Grid' },
                    ] as Array<{ id: ShowroomFocus; label: string }>
                  ).map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => engineRef.current?.setShowroomFocus(preset.id)}
                      className="cursor-pointer rounded border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-bold tracking-wider text-slate-200 uppercase transition-colors hover:border-red-500/60 hover:bg-red-600/20 hover:text-white"
                    >
                      {preset.label}
                    </button>
                  ))}
                  {!isCompactLandscape && (
                    <span className="hidden border-l border-white/12 pl-2 pr-1 font-telemetry text-[9px] text-slate-400 md:inline">
                      Drag to Orbit · Scroll Zoom
                    </span>
                  )}
                </div>
              </div>
              <div
                data-testid="boot-status"
                className={`text-center font-telemetry text-[10px] tracking-wide [text-shadow:0_1px_3px_rgba(0,0,0,0.95)] ${
                  bootError ? 'text-red-400' : 'text-slate-300/90'
                }`}
              >
                {bootStatusText}
              </div>
            </div>
          </div>
        )}

        {/* 25-Track Dropdown Modal */}
        <TrackSelector
          open={trackMenuOpen}
          activeSlug={snapshot.trackSlug}
          onSelectTrack={handleSelectTrack}
          onClose={() => setTrackMenuOpen(false)}
        />

        {/* F4 -> F3 -> F2 -> F1 Career Paddock Modal */}
        <CareerHub
          open={careerHubOpen}
          career={career}
          onClose={() => setCareerHubOpen(false)}
          onCreateCareer={handleCreateCareer}
          onToggleFullLaps={handleToggleCareerFullLaps}
          onStartCareerRace={handleStartCareerRace}
          onResetCareer={handleResetCareer}
        />

        {/* FIA Telemetry & Records SQLite Database Modal */}
        <DatabaseHub
          open={dbHubOpen}
          driverId={driverId}
          driverName={driverName}
          activeTrackSlug={snapshot.trackSlug}
          activeSeries={snapshot.series}
          activeLiveryId={snapshot.liveryId}
          onChangeDriverName={setDriverName}
          onClose={() => setDbHubOpen(false)}
        />

        {/* Online Multiplayer Paddock Modal (Vercel Serverless + WebRTC P2P) */}
        <MultiplayerLobby
          open={mpLobbyOpen}
          mpState={mpState}
          initialJoinCode={initialRoomCode}
          defaultTrackSlug={snapshot.trackSlug}
          defaultSeries={snapshot.series}
          defaultLaps={snapshot.selectedLaps}
          selectedLiveryId={snapshot.liveryId}
          onSelectLivery={handleSelectLivery}
          onCreateRoom={handleMpCreateRoom}
          onJoinRoom={handleMpJoinRoom}
          onToggleReady={handleMpToggleReady}
          onUpdateSettings={handleMpUpdateSettings}
          onStartRace={handleMpStartRace}
          onLeaveRoom={handleMpLeaveRoom}
          onClose={() => setMpLobbyOpen(false)}
        />

        {/* Live Graphics Debug Overlay (G Key) */}
        <GraphicsDebugOverlay
          onUpdateTuning={handleUpdateGraphicsTuning}
          onResetTuning={handleResetGraphicsTuning}
        />

        {/* ACTIVE RACE HUD & HORIZONTAL MOBILE CONTROLLER */}
        {(snapshot.phase === 'countdown' || snapshot.phase === 'racing') && (
          <>
            <RaceHud
              snapshot={snapshot}
              showTouchControls={showTouchControls}
              compactLandscape={isCompactLandscape}
              isFullscreen={isFullscreen}
              fullscreenSupported={fullscreenSupported}
              careerBadge={careerBadge}
              multiplayerBadge={multiplayerBadge}
              manualRotate={manualRotate}
              onToggleFullscreen={handleToggleFullscreen}
              onToggleRotate={handleToggleRotate}
              onToggleMuted={() => engineRef.current?.toggleMuted()}
              onTogglePause={() => engineRef.current?.togglePause()}
              onRestart={() => engineRef.current?.restartRace()}
              onCycleCamera={() => engineRef.current?.toggleCameraMode()}
              onChangeBaseFov={(deg) => engineRef.current?.setBaseFov(deg)}
              onToggleTransparentHalo={() => engineRef.current?.toggleTransparentHalo()}
              onToggleMinimalHud={() => engineRef.current?.toggleMinimalHud()}
              onTogglePitRequest={() => engineRef.current?.togglePitRequest()}
              onCycleNextPitCompound={() => engineRef.current?.cycleNextPitCompound()}
              onAdjustBrakeBias={(delta) => engineRef.current?.adjustBrakeBias(delta)}
            />
            <MobileController
              visible={showTouchControls}
              compactLandscape={isCompactLandscape}
              steerMode={steerMode}
              onToggleSteerMode={cycleSteerMode}
              ersBattery={snapshot.ersBattery}
              ersActive={snapshot.ersActive}
              inDrsZone={snapshot.inDrsZone}
              onInputChange={handleTouchInputs}
            />
          </>
        )}

        {/* PAUSE MODAL */}
        {snapshot.phase === 'paused' && (
          <div
            data-testid="pause-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Race Paused"
            className="absolute inset-0 z-30 flex items-center justify-center bg-[#070a0f]/75 p-2.5 sm:p-4"
          >
            <div className="mobile-scroll max-h-[92dvh] w-full max-w-sm rounded-lg border border-white/18 bg-[#0e131b] p-4 shadow-2xl sm:p-5">
              <h2 className="font-display text-2xl font-bold tracking-wider text-white">
                RACE PAUSED
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                {snapshot.circuitName} · Lap {snapshot.currentLap}/{snapshot.totalLaps} · P
                {snapshot.position}/{snapshot.totalCars} · Tire {snapshot.tireHealth}% (
                {snapshot.tireStatus})
              </p>

              {/* Control, Camera/FOV & AI Preferences */}
              <div className="mt-4 space-y-2.5 border-t border-b border-white/10 py-3">
                {/* 5-Camera POV Selector */}
                <div className="space-y-1 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-300">Camera POV [C]</span>
                    <span className="font-telemetry text-[10px] font-bold text-red-300">
                      {CAMERA_MODE_LABELS[snapshot.cameraMode]}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-0.5 rounded border border-white/15 bg-[#151c27] p-0.5">
                    {CAMERA_MODE_ORDER.map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        data-testid={`pause-cam-${mode}`}
                        onClick={() => engineRef.current?.setCameraMode(mode)}
                        className={`cursor-pointer rounded px-1 py-1 text-[10px] font-bold transition-colors ${
                          snapshot.cameraMode === mode
                            ? 'bg-[#dc0700] text-white'
                            : 'text-slate-300 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        {CAMERA_MODE_LABELS[mode]}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Live Base FOV Slider (55°–105°) */}
                <div className="space-y-1 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-300">Base FOV [ / ]</span>
                    <span className="font-telemetry font-bold text-cyan-300 tabular-nums">
                      {snapshot.baseFov}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={MIN_BASE_FOV}
                    max={MAX_BASE_FOV}
                    step={1}
                    value={snapshot.baseFov}
                    onChange={(e) => engineRef.current?.setBaseFov(Number(e.target.value))}
                    aria-label="Base Field of View"
                    className="w-full accent-cyan-400"
                  />
                </div>

                {/* Cockpit Halo Pillar & Diegetic HUD */}
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-300">Cockpit Options</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => engineRef.current?.toggleTransparentHalo()}
                      className={`cursor-pointer rounded border px-2 py-1 text-[10px] font-bold ${
                        snapshot.transparentHalo
                          ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200'
                          : 'border-white/15 bg-[#151c27] text-slate-300'
                      }`}
                    >
                      Halo: {snapshot.transparentHalo ? 'Ghost' : 'Solid'}
                    </button>
                    <button
                      type="button"
                      onClick={() => engineRef.current?.toggleMinimalHud()}
                      className={`cursor-pointer rounded border px-2 py-1 text-[10px] font-bold ${
                        snapshot.minimalHud
                          ? 'border-amber-400/70 bg-amber-400/20 text-amber-200'
                          : 'border-white/15 bg-[#151c27] text-slate-300'
                      }`}
                    >
                      HUD: {snapshot.minimalHud ? 'OLED' : 'Full'}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-300">Touch Steer Mode</span>
                  <div className="flex rounded border border-white/15 bg-[#151c27] p-0.5">
                    {(
                      [
                        { id: 'buttons', label: 'Paddles' },
                        { id: 'slider', label: 'Slider' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSteerMode(m.id)}
                        className={`cursor-pointer rounded px-2.5 py-1 text-xs font-bold ${
                          steerMode === m.id ? 'bg-white text-slate-950' : 'text-slate-300'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-300">Graphics Quality</span>
                  <div className="flex rounded border border-white/15 bg-[#151c27] p-0.5">
                    {GRAPHICS_QUALITY_LIST.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        data-testid={`pause-gfx-${g.id}`}
                        onClick={() => handleSelectGraphicsQuality(g.id)}
                        className={`cursor-pointer rounded px-2 py-1 text-xs font-bold ${
                          snapshot.graphicsQuality === g.id
                            ? 'bg-cyan-400 text-slate-950'
                            : 'text-slate-300'
                        }`}
                      >
                        {g.shortLabel}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-300">Weather</span>
                  <div className="flex rounded border border-white/15 bg-[#151c27] p-0.5">
                    {WEATHER_LIST.map((w: { id: WeatherCondition; shortLabel: string }) => (
                      <button
                        key={w.id}
                        type="button"
                        data-testid={`pause-weather-${w.id}`}
                        onClick={() => engineRef.current?.setWeather(w.id)}
                        className={`cursor-pointer rounded px-2 py-1 text-xs font-bold ${
                          snapshot.weather === w.id
                            ? 'bg-sky-400 text-slate-950'
                            : 'text-slate-300'
                        }`}
                      >
                        {w.shortLabel}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-300">Driving Assists</span>
                  <div className="flex rounded border border-white/15 bg-[#151c27] p-0.5">
                    {ASSIST_PRESETS.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        data-testid={`pause-assist-${a.id}`}
                        onClick={() => engineRef.current?.setAssistPreset(a.id)}
                        className={`cursor-pointer rounded px-2 py-1 text-xs font-bold ${
                          snapshot.assistPreset === a.id
                            ? 'bg-cyan-400 text-slate-950'
                            : 'text-slate-300'
                        }`}
                      >
                        {a.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-300">AI Difficulty</span>
                  <div className="flex rounded border border-white/15 bg-[#151c27] p-0.5">
                    {AI_DIFFICULTIES.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => handleSelectDifficulty(d.id)}
                        className={`cursor-pointer rounded px-2 py-1 text-xs font-bold ${
                          snapshot.aiDifficulty === d.id
                            ? 'bg-emerald-400 text-slate-950'
                            : 'text-slate-300'
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-300">On-Screen Controls</span>
                  <div className="flex rounded border border-white/15 bg-[#151c27] p-0.5">
                    {(['auto', 'on', 'off'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setTouchOverride(mode)}
                        className={`cursor-pointer rounded px-2 py-1 text-xs font-bold uppercase ${
                          touchOverride === mode ? 'bg-amber-400 text-slate-950' : 'text-slate-300'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-300">Race Music (BGM)</span>
                  <div className="flex rounded border border-white/15 bg-[#151c27] p-0.5">
                    {(
                      [
                        { muted: false, label: 'On' },
                        { muted: true, label: 'Off' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        data-testid={`pause-bgm-${opt.label.toLowerCase()}`}
                        onClick={() => {
                          if (lobbyMusicMuted !== opt.muted) {
                            handleToggleLobbyMusic();
                          }
                        }}
                        className={`cursor-pointer rounded px-2.5 py-1 text-xs font-bold ${
                          lobbyMusicMuted === opt.muted
                            ? 'bg-emerald-400 text-slate-950'
                            : 'text-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {fullscreenSupported && (
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-300">Fullscreen</span>
                    <button
                      type="button"
                      data-testid="pause-fullscreen-btn"
                      onClick={handleToggleFullscreen}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-bold ${
                        isFullscreen
                          ? 'border-cyan-400/60 bg-cyan-400 text-slate-950'
                          : 'border-white/15 bg-[#151c27] text-slate-200 hover:bg-[#1e2838]'
                      }`}
                    >
                      {isFullscreen ? (
                        <>
                          <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Exit</span>
                        </>
                      ) : (
                        <>
                          <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Enter</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>

              <div className="mt-4 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => engineRef.current?.togglePause()}
                  className="flex min-h-[42px] cursor-pointer items-center justify-center gap-2 rounded-md bg-[#dc0700] font-display text-base font-bold tracking-wider text-white hover:bg-[#f0130c]"
                >
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  RESUME
                </button>
                <button
                  type="button"
                  onClick={() => {
                    careerResultRecordedRef.current = false;
                    engineRef.current?.restartRace();
                  }}
                  className="flex min-h-[40px] cursor-pointer items-center justify-center gap-2 rounded-md border border-white/18 bg-[#151c27] text-sm font-bold text-white hover:bg-[#1d2736]"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  RESTART RACE
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.returnToTitle()}
                  className="flex min-h-[40px] cursor-pointer items-center justify-center rounded-md border border-white/12 bg-transparent text-xs font-semibold text-slate-300 hover:bg-white/8 hover:text-white"
                >
                  RETURN TO GRID MENU
                </button>
              </div>
            </div>
          </div>
        )}

        {/* CHECKERED FLAG RESULTS MODAL */}
        {snapshot.phase === 'finished' && (
          <div
            data-testid="results-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Race Results"
            className="absolute inset-0 z-30 flex items-center justify-center bg-[#070a0f]/82 p-2.5 sm:p-4"
          >
            <div className="mobile-scroll max-h-[92dvh] w-full max-w-md rounded-lg border border-white/18 bg-[#0e131b] p-4 shadow-2xl sm:p-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  {snapshot.retired ? (
                    <Flag className="h-7 w-7 text-red-500" aria-hidden="true" />
                  ) : snapshot.position <= 3 ? (
                    <Trophy className="h-7 w-7 text-amber-400" aria-hidden="true" />
                  ) : (
                    <Flag className="h-7 w-7 text-white" aria-hidden="true" />
                  )}
                  <div>
                    <h2
                      data-testid="results-heading"
                      className={`font-display text-2xl font-bold tracking-wider ${
                        snapshot.retired ? 'text-red-400' : 'text-white'
                      }`}
                    >
                      {snapshot.retired
                        ? 'RETIRED — DNF'
                        : snapshot.position === 1
                        ? 'GRAND PRIX WINNER'
                        : snapshot.position <= 3
                        ? `PODIUM FINISH — P${snapshot.position}`
                        : `FINISHED P${snapshot.position}`}
                    </h2>
                    <p className="text-xs text-slate-400">
                      {snapshot.grandPrix} · {snapshot.circuitName}
                      {careerBadge ? ` · ${careerBadge}` : ''}
                    </p>
                  </div>
                </div>
              </div>

              {/* Career Championship Points & Promotion Summary */}
              {activeRaceMode === 'career' && career?.lastRaceAward && (
                <div
                  data-testid="career-result-banner"
                  className="mt-3 rounded-md border border-amber-400/35 bg-amber-400/12 px-3 py-2 text-xs text-amber-100"
                >
                  <div className="flex items-center justify-between font-bold">
                    <span>
                      +{career.lastRaceAward.pointsEarned} FIA PTS
                      {career.lastRaceAward.fastestLapBonus ? ' (incl. +1 FL)' : ''}
                    </span>
                    <span className="font-telemetry text-amber-300">
                      SL {career.superLicencePoints}/40
                    </span>
                  </div>
                  {career.lastSeasonSummary && (
                    <div className="mt-1 text-[11px] text-emerald-300">
                      Season {career.lastSeasonSummary.seasonNumber}{' '}
                      {career.lastSeasonSummary.series.toUpperCase()} finished P
                      {career.lastSeasonSummary.finalPosition} —{' '}
                      {career.lastSeasonSummary.outcome === 'champion_promoted' ||
                      career.lastSeasonSummary.outcome === 'promoted'
                        ? `Promoted to ${career.series.toUpperCase()} (+${career.lastSeasonSummary.superLicenceAwarded} SL)`
                        : career.lastSeasonSummary.outcome === 'f1_champion'
                        ? 'FORMULA 1 WORLD CHAMPION!'
                        : `Repeating ${career.series.toUpperCase()} season`}
                    </div>
                  )}
                </div>
              )}

              <div className="mt-3 grid grid-cols-3 gap-2">
                <div className="rounded border border-white/12 bg-[#141b26] p-2.5">
                  <div className="text-[10px] font-bold tracking-wider text-slate-400">
                    TOTAL TIME{snapshot.timePenaltySec > 0 ? ` (+${snapshot.timePenaltySec.toFixed(0)}s PEN)` : ''}
                  </div>
                  <div className="mt-0.5 font-telemetry text-base font-bold text-white">
                    {snapshot.retired
                      ? 'DNF'
                      : formatRaceTime(snapshot.raceTimeSec + snapshot.timePenaltySec)}
                  </div>
                </div>
                <div className="rounded border border-white/12 bg-[#141b26] p-2.5">
                  <div className="text-[10px] font-bold tracking-wider text-slate-400">BEST LAP</div>
                  <div className="mt-0.5 font-telemetry text-base font-bold text-emerald-300">
                    {formatRaceTime(snapshot.bestLapTimeSec)}
                  </div>
                </div>
                <div className="rounded border border-white/12 bg-[#141b26] p-2.5">
                  <div className="text-[10px] font-bold tracking-wider text-slate-400">TIRE HEALTH</div>
                  <div className="mt-0.5 font-telemetry text-base font-bold text-amber-300">
                    {snapshot.tireHealth}% · {snapshot.tireStatus}
                  </div>
                </div>
              </div>

              <div className="mobile-scroll mt-3 max-h-44 divide-y divide-white/8 rounded border border-white/10 bg-[#121822]">
                {snapshot.standings.slice(0, 10).map((row) => (
                  <div
                    key={row.id}
                    className={`flex items-center justify-between px-3 py-1.5 text-xs ${
                      row.isPlayer ? 'bg-[#dc0700]/20 font-bold text-white' : 'text-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="w-6 font-telemetry text-slate-400">
                        {row.isPlayer && snapshot.retired ? 'DNF' : `P${row.position}`}
                      </span>
                      <span
                        className="h-2.5 w-2.5 rounded-xs"
                        style={{ backgroundColor: row.swatchHex }}
                      />
                      <span className="flex items-center gap-1.5">
                        <span>{row.isPlayer ? 'YOU' : row.label}</span>
                        {row.isHuman && !row.isPlayer && (
                          <span className="rounded bg-cyan-500/20 px-1 py-0.5 font-telemetry text-[9px] font-bold text-cyan-300">
                            ONLINE
                          </span>
                        )}
                      </span>
                      <span className="text-[11px] text-slate-400">{row.teamName}</span>
                    </div>
                    <span className="font-telemetry text-[11px]">
                      {row.isPlayer && snapshot.retired
                        ? 'RETIRED'
                        : row.position === 1
                        ? 'LEADER'
                        : `+${row.gapSec.toFixed(1)}s`}
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-4 flex gap-2.5">
                {activeRaceMode === 'multiplayer' ? (
                  <button
                    type="button"
                    data-start="true"
                    onClick={handleReturnToMpLobby}
                    className="flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-md bg-cyan-500 font-display text-sm font-bold tracking-wider text-slate-950 hover:bg-cyan-400"
                  >
                    <Globe className="h-4 w-4" aria-hidden="true" />
                    RETURN TO MULTIPLAYER LOBBY
                  </button>
                ) : activeRaceMode === 'career' ? (
                  <>
                    <button
                      type="button"
                      data-start="true"
                      onClick={handleContinueNextCareerRace}
                      className="flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-md bg-[#dc0700] font-display text-sm font-bold tracking-wider text-white hover:bg-[#f0130c]"
                    >
                      <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                      {nextCareerPreview && career
                        ? `NEXT: ${career.series.toUpperCase()} R${nextCareerPreview.roundNumber}`
                        : 'CAREER HUB'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        engineRef.current?.returnToTitle();
                        setCareerHubOpen(true);
                      }}
                      className="flex min-h-[44px] cursor-pointer items-center justify-center rounded-md border border-amber-400/40 bg-amber-400/15 px-3.5 text-xs font-bold text-amber-200 hover:bg-amber-400/25"
                    >
                      PADDOCK
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    data-start="true"
                    onClick={() => engineRef.current?.restartRace()}
                    className="flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-md bg-[#dc0700] font-display text-base font-bold tracking-wider text-white hover:bg-[#f0130c]"
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    RACE AGAIN
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (activeRaceMode === 'multiplayer') {
                      void mpClientRef.current?.leaveRoom();
                      setActiveRaceMode('quick');
                    }
                    engineRef.current?.returnToTitle();
                  }}
                  className="flex min-h-[44px] cursor-pointer items-center justify-center rounded-md border border-white/18 bg-[#151c27] px-4 text-xs font-bold text-slate-200 hover:bg-[#1e2838]"
                >
                  MENU
                </button>
              </div>
            </div>
          </div>
        )}

        {contextLost && (
          <div
            className="absolute inset-0 z-40 flex items-center justify-center bg-[#090c10]/90 p-6 text-center"
            role="alert"
          >
            <div className="max-w-sm rounded-lg border border-white/15 bg-[#10151d] p-5">
              <h2 className="font-display text-xl font-bold text-white">3D Viewport Paused</h2>
              <p className="mt-2 text-sm text-slate-300">
                WebGL context was interrupted by your browser. Reload or switch back to resume racing.
              </p>
            </div>
          </div>
        )}

        {/* Animated Looping Loading Screen (Initial Boot & Track Switching) */}
        <LoadingScreen
          visible={initialBootLoading || snapshot.loadingTrack}
          title={
            snapshot.loadingTrack
              ? `Loading ${snapshot.circuitName}`
              : 'Preparing 3D Pit Lane & Starting Grid'
          }
          subtitle={
            snapshot.loadingTrack
              ? `${snapshot.grandPrix} · ${snapshot.city}, ${snapshot.country}`
              : 'Streaming 55 Pre-Made 3D World GLBs · F1 Chassis · Cockpit Telemetry'
          }
          engineReady={engineReady}
          modelLoaded={snapshot.modelLoaded}
          worldModelsLoaded={snapshot.worldModelsLoaded}
          loadingTrack={snapshot.loadingTrack}
        />
      </div>

      {isPortraitMobile && !portraitDismissed && !manualRotate && (
        <RotatePrompt
          onRotateNow={handleRotateNowFromPrompt}
          onDismiss={() => setPortraitDismissed(true)}
        />
      )}
    </main>
  );
}
