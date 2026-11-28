import { memo, useState } from 'react';
import {
  Camera,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Pause,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { TIRE_COMPOUNDS } from '../game/physics';
import { formatRaceTime } from '../game/raceRules';
import {
  CAMERA_MODE_LABELS,
  MAX_BASE_FOV,
  MIN_BASE_FOV,
  isFirstPersonCamera,
  type RaceHudSnapshot,
} from '../game/raceEngine';

interface RaceHudProps {
  snapshot: RaceHudSnapshot;
  showTouchControls: boolean;
  compactLandscape: boolean;
  isFullscreen: boolean;
  fullscreenSupported: boolean;
  careerBadge?: string | null;
  multiplayerBadge?: string | null;
  manualRotate: boolean;
  onToggleFullscreen: () => void;
  onToggleRotate: () => void;
  onToggleMuted: () => void;
  onTogglePause: () => void;
  onRestart: () => void;
  onCycleCamera: () => void;
  onChangeBaseFov: (deg: number) => void;
  onToggleTransparentHalo: () => void;
  onToggleMinimalHud: () => void;
  onTogglePitRequest: () => void;
  onCycleNextPitCompound: () => void;
  onAdjustBrakeBias: (delta: number) => void;
}

const RPM_SEGMENTS = 12;

const VISOR_RAINDROPS: ReadonlyArray<{ left: string; top: string; size: number; opacity: number }> = [
  { left: '8%', top: '14%', size: 6, opacity: 0.48 },
  { left: '19%', top: '9%', size: 4, opacity: 0.38 },
  { left: '31%', top: '16%', size: 5, opacity: 0.42 },
  { left: '68%', top: '12%', size: 6, opacity: 0.46 },
  { left: '81%', top: '17%', size: 5, opacity: 0.44 },
  { left: '91%', top: '24%', size: 7, opacity: 0.5 },
  { left: '6%', top: '34%', size: 5, opacity: 0.4 },
  { left: '93%', top: '42%', size: 5, opacity: 0.42 },
  { left: '12%', top: '68%', size: 6, opacity: 0.36 },
  { left: '87%', top: '71%', size: 6, opacity: 0.38 },
  { left: '24%', top: '22%', size: 3, opacity: 0.32 },
  { left: '75%', top: '26%', size: 4, opacity: 0.34 },
];

function getTireHealthColorHex(health: number): string {
  if (health >= 75) return '#22c55e'; // Optimal green
  if (health >= 45) return '#eab308'; // Good yellow
  if (health >= 20) return '#f97316'; // Worn orange
  return '#ef4444'; // Critical red
}

function getTireStatusClass(status: RaceHudSnapshot['tireStatus']): string {
  switch (status) {
    case 'OPTIMAL':
      return 'text-emerald-400';
    case 'GOOD':
      return 'text-amber-300';
    case 'WORN':
      return 'text-orange-400';
    case 'CRITICAL':
      return 'text-red-400 animate-pulse';
  }
}

export const RaceHud = memo(function RaceHud({
  snapshot,
  showTouchControls,
  compactLandscape,
  isFullscreen,
  fullscreenSupported,
  careerBadge,
  multiplayerBadge,
  manualRotate,
  onToggleFullscreen,
  onToggleRotate,
  onToggleMuted,
  onTogglePause,
  onRestart,
  onCycleCamera,
  onChangeBaseFov,
  onToggleTransparentHalo,
  onToggleMinimalHud,
  onTogglePitRequest,
  onCycleNextPitCompound,
  onAdjustBrakeBias,
}: RaceHudProps) {
  const [fovDrawerOpen, setFovDrawerOpen] = useState(false);

  const showStartLights =
    snapshot.phase === 'countdown' || snapshot.lightsBannerTimer > 0;
  const activeRpmCount = Math.round(snapshot.rpmNorm * RPM_SEGMENTS);
  const gearLabel =
    snapshot.gear < 0 ? 'R' : snapshot.gear === 0 ? 'N' : String(snapshot.gear);

  // Optimal launch RPM window: 65%..91%
  const launchInSweetSpot = snapshot.rpmNorm >= 0.65 && snapshot.rpmNorm <= 0.91;

  const compoundSpec = TIRE_COMPOUNDS[snapshot.tireCompound];
  const nextCompoundSpec = TIRE_COMPOUNDS[snapshot.nextPitCompound];
  const tireHex = getTireHealthColorHex(snapshot.tireHealth);
  const surfaceHighWear = snapshot.surface !== 'asphalt';
  const utilBtnSize = compactLandscape ? 'h-8 w-8' : 'h-9 w-9';
  const isHelmetCam = snapshot.cameraMode === 'helmet';
  const isFpv = isFirstPersonCamera(snapshot.cameraMode);
  const camLabel = CAMERA_MODE_LABELS[snapshot.cameraMode];
  const isWetWeather = snapshot.weather !== 'dry';

  return (
    <div
      data-testid="race-hud"
      data-camera-mode={snapshot.cameraMode}
      data-minimal-hud={snapshot.minimalHud}
      className={`pointer-events-none absolute inset-0 z-10 flex flex-col justify-between ${
        compactLandscape
          ? 'pt-[max(0.375rem,env(safe-area-inset-top))] pb-[max(0.375rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))]'
          : 'p-2 sm:p-3.5'
      }`}
    >
      {/* Polycarbonate Visor Raindrops in First-Person Cockpit / Helmet POV during Damp / Rain */}
      {isFpv && isWetWeather && (
        <div
          data-testid="visor-raindrops"
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
        >
          {VISOR_RAINDROPS.map((drop, i) => (
            <span
              key={i}
              className="absolute rounded-full border border-sky-100/45 bg-gradient-to-b from-white/40 to-sky-300/15 shadow-[0_2px_6px_rgba(186,230,253,0.3)]"
              style={{
                left: drop.left,
                top: drop.top,
                width: `${drop.size}px`,
                height: `${Math.round(drop.size * (snapshot.weather === 'rain' ? 2.1 : 1.4))}px`,
                opacity: snapshot.weather === 'rain' ? drop.opacity : drop.opacity * 0.6,
              }}
            />
          ))}
        </div>
      )}

      {/* Real-Life FIA 8860 Carbon F1 Helmet Visor Aperture (active strictly in HELMET POV) */}
      {isHelmetCam && (
        <div
          data-testid="helmet-visor-overlay"
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
        >
          {/* Peripheral carbon helmet eyeport aperture & cheek-pad shadow */}
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 80% 66% at 50% 47%, transparent 58%, rgba(5, 8, 13, 0.50) 81%, rgba(3, 5, 9, 0.96) 100%)',
            }}
          />
          {/* Sculpted FIA Zylon ballistic upper brow band + subtle carbon weave */}
          <div
            className="absolute inset-x-0 top-0 h-[10.5%]"
            style={{
              background:
                'linear-gradient(180deg, rgba(6, 9, 14, 0.96) 0%, rgba(10, 16, 26, 0.72) 48%, rgba(12, 26, 46, 0.22) 78%, transparent 100%)',
              borderBottom: '1px solid rgba(255,255,255,0.06)',
              borderBottomLeftRadius: '45% 28%',
              borderBottomRightRadius: '45% 28%',
            }}
          />
          {/* Subtle carbon chin-bar & lower breath-deflector silhouette at very bottom */}
          <div
            className="absolute inset-x-0 bottom-0 h-[8.5%]"
            style={{
              background:
                'radial-gradient(ellipse 68% 100% at 50% 115%, rgba(5, 7, 12, 0.92) 0%, rgba(6, 9, 14, 0.62) 55%, transparent 100%)',
            }}
          />
          {/* Curved polycarbonate visor diagonal anti-glare sheen */}
          <div
            className="absolute -top-12 -left-20 h-44 w-[58%] -rotate-6 opacity-30"
            style={{
              background:
                'linear-gradient(112deg, transparent 14%, rgba(255,255,255,0.18) 46%, rgba(165,220,255,0.09) 54%, transparent 78%)',
            }}
          />
          {/* Left & right miniature visor tear-off pull-tabs + pivot posts */}
          <div
            className="absolute left-[1.6%] top-[44%] flex flex-col items-start gap-1 opacity-75"
          >
            <div className="h-3 w-3 rounded-full border border-white/25 bg-[#12161e] shadow-inner" />
            <div className="h-5 w-2.5 rounded-r border border-white/20 bg-white/10" />
          </div>
          <div
            className="absolute right-[1.6%] top-[44%] flex flex-col items-end gap-1 opacity-75"
          >
            <div className="h-3 w-3 rounded-full border border-white/25 bg-[#12161e] shadow-inner" />
            <div className="h-5 w-2.5 rounded-l border border-white/20 bg-white/10" />
          </div>
          {/* Inner neoprene visor seal gasket line */}
          <div className="absolute inset-[1.2%] rounded-[44px] border-2 border-black/55 shadow-[inset_0_0_54px_rgba(0,0,0,0.72)]" />
        </div>
      )}

      {/* Top Perimeter Row: Left Position/Lap + 2D Circuit Map | Center Start Lights | Right Timing/Utility */}
      <div className="relative z-10 flex items-start justify-between gap-1.5 sm:gap-2">
        {/* Top-Left Stack: Broadcast Position/Lap Strip + 2D Circuit Minimap */}
        <div className={`flex flex-col items-start ${compactLandscape ? 'gap-1' : 'gap-1.5'}`}>
          <div
            className={`flex items-center rounded-md border border-white/15 bg-[#0b0f16]/88 shadow-lg ${
              compactLandscape ? 'gap-1.5 px-2 py-1' : 'gap-2.5 px-3 py-1.5'
            }`}
          >
            <div className="flex items-baseline gap-1">
              <span className="text-[9px] font-bold tracking-widest text-slate-400">POS</span>
              <span
                data-testid="hud-position"
                className={`font-display font-bold leading-none text-white tabular-nums ${
                  compactLandscape ? 'text-lg' : 'text-2xl'
                }`}
              >
                P{snapshot.position}
              </span>
              <span className="font-telemetry text-[10px] text-slate-400">/{snapshot.totalCars}</span>
            </div>

            <div className={`${compactLandscape ? 'h-4' : 'h-5'} w-px bg-white/12`} />

            <div className="flex items-baseline gap-1">
              <span className="text-[9px] font-bold tracking-widest text-slate-400">LAP</span>
              <span
                data-testid="hud-lap"
                className={`font-display font-bold leading-none text-white tabular-nums ${
                  compactLandscape ? 'text-base' : 'text-xl'
                }`}
              >
                {snapshot.currentLap}/{snapshot.totalLaps}
              </span>
            </div>

            {!compactLandscape && !snapshot.minimalHud && (
              <>
                <div className="hidden h-5 w-px bg-white/12 lg:block" />
                <div className="hidden max-w-[175px] truncate text-xs font-semibold tracking-wide text-slate-200 lg:block">
                  {snapshot.cornerName}
                </div>
              </>
            )}

            {careerBadge && !compactLandscape && (
              <span className="rounded border border-amber-400/40 bg-amber-400/20 px-1.5 py-0.5 font-telemetry text-[10px] font-bold tracking-wider text-amber-300">
                {careerBadge}
              </span>
            )}

            {multiplayerBadge && (
              <span
                data-testid="hud-multiplayer-badge"
                className="rounded border border-cyan-400/50 bg-cyan-500/20 px-1.5 py-0.5 font-telemetry text-[9px] font-bold tracking-wider text-cyan-200"
              >
                {multiplayerBadge}
              </span>
            )}

            {snapshot.inDrsZone && (
              <span
                className={`rounded px-1.5 py-0.5 font-telemetry text-[9px] font-bold tracking-wider ${
                  snapshot.drsActive
                    ? 'bg-emerald-400 text-slate-950'
                    : 'border border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                }`}
              >
                DRS
              </span>
            )}

            {snapshot.slipstreamActive && (
              <span className="rounded bg-amber-400 px-1.5 py-0.5 font-telemetry text-[9px] font-bold tracking-wider text-slate-950">
                TOW
              </span>
            )}

            {snapshot.weather !== 'dry' && (
              <span
                data-testid="hud-weather-badge"
                className={`rounded px-1.5 py-0.5 font-telemetry text-[9px] font-bold tracking-wider ${
                  snapshot.weather === 'rain'
                    ? 'bg-sky-500/30 text-sky-200 border border-sky-400/50'
                    : 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/50'
                }`}
              >
                {snapshot.weather === 'rain' ? 'WET' : 'DAMP'}
              </span>
            )}

            {snapshot.timePenaltySec > 0 && (
              <span
                data-testid="hud-penalty-badge"
                className="rounded bg-red-600 px-1.5 py-0.5 font-telemetry text-[9px] font-bold tracking-wider text-white"
              >
                +{snapshot.timePenaltySec.toFixed(0)}s PEN
              </span>
            )}
          </div>

          {/* 2D Circuit Minimap with Live Car Telemetry Dots (hidden in Minimal/Diegetic OLED mode) */}
          {!snapshot.minimalHud && (
          <div
            data-testid="circuit-minimap"
            className={`flex items-center gap-2 rounded-lg border border-white/15 bg-[#0b0f16]/80 shadow-lg ${
              compactLandscape ? 'p-1' : 'p-1.5'
            }`}
          >
            <svg
              viewBox="0 0 100 100"
              className={`shrink-0 ${compactLandscape ? 'h-12 w-12' : 'h-16 w-16 sm:h-20 sm:w-20'}`}
              aria-label={`${snapshot.circuitName} 2D Circuit Map`}
            >
              {/* Track Asphalt Border */}
              <polygon
                points={snapshot.mapTrackPoints}
                fill="none"
                stroke="rgba(15, 23, 42, 0.95)"
                strokeWidth="6.5"
                strokeLinejoin="round"
              />
              {/* Track Centerline Ribbon */}
              <polygon
                points={snapshot.mapTrackPoints}
                fill="none"
                stroke="rgba(226, 232, 240, 0.72)"
                strokeWidth="2.8"
                strokeLinejoin="round"
              />
              {/* Start/Finish Marker */}
              <circle
                cx={snapshot.mapStartX}
                cy={snapshot.mapStartY}
                r="3.1"
                fill="#ffffff"
                stroke="#090d14"
                strokeWidth="1.2"
              />
              {/* Live Rival, Remote Human & Player Markers */}
              {snapshot.miniDots.map((dot, idx) =>
                dot.isPlayer ? null : dot.isHuman ? (
                  <g key={`human-${idx}`}>
                    <circle
                      cx={dot.x}
                      cy={dot.y}
                      r="4.6"
                      fill="rgba(34, 211, 238, 0.32)"
                    />
                    <circle
                      cx={dot.x}
                      cy={dot.y}
                      r="3.0"
                      fill={dot.color}
                      stroke="#22d3ee"
                      strokeWidth="1.2"
                    />
                  </g>
                ) : (
                  <circle
                    key={`rival-${idx}`}
                    cx={dot.x}
                    cy={dot.y}
                    r="2.4"
                    fill={dot.color}
                    stroke="#090d14"
                    strokeWidth="0.8"
                  />
                )
              )}
              {snapshot.miniDots
                .filter((d) => d.isPlayer)
                .map((dot, idx) => (
                  <g key={`player-${idx}`}>
                    <circle
                      cx={dot.x}
                      cy={dot.y}
                      r="5.2"
                      fill="rgba(220, 7, 0, 0.35)"
                    />
                    <circle
                      cx={dot.x}
                      cy={dot.y}
                      r="3.4"
                      fill="#dc0700"
                      stroke="#ffffff"
                      strokeWidth="1.3"
                    />
                  </g>
                ))}
            </svg>

            {!compactLandscape && (
              <div className="hidden flex-col gap-0.5 pr-1 sm:flex">
                <span className="text-[9px] font-bold tracking-widest text-slate-400 uppercase">
                  {snapshot.circuitName}
                </span>
                <span className="max-w-[115px] truncate font-telemetry text-[10px] font-semibold text-slate-200">
                  {snapshot.cornerName}
                </span>
                <span className="font-telemetry text-[10px] text-slate-400">
                  AI: <strong className="text-slate-200 uppercase">{snapshot.aiDifficulty}</strong>
                </span>
              </div>
            )}
          </div>
          )}
        </div>

        {/* Top-Center: FIA 5-Red-Light Start Gantry + Launch RPM */}
        {showStartLights && (
          <div
            data-testid="fia-start-lights"
            className={`flex flex-col items-center rounded-lg border border-white/20 bg-[#0b0f16]/94 shadow-2xl ${
              compactLandscape ? 'px-2.5 py-1.5' : 'px-3.5 py-2'
            }`}
          >
            <div className={`flex items-center ${compactLandscape ? 'gap-1.5' : 'gap-2'}`}>
              {[1, 2, 3, 4, 5].map((pod) => {
                const litRed = snapshot.phase === 'countdown' && pod <= snapshot.redLights;
                const litGreen = snapshot.lightsOut && snapshot.lightsBannerTimer > 0;
                const ledSize = compactLandscape ? 'h-2.5 w-2.5' : 'h-3 w-3 sm:h-3.5 sm:w-3.5';
                return (
                  <div
                    key={pod}
                    className="flex flex-col gap-1 rounded border border-white/15 bg-[#151a22] p-1"
                  >
                    <span
                      className={`${ledSize} rounded-full transition-colors ${
                        litGreen
                          ? 'bg-[#22ff55] shadow-[0_0_12px_#22ff55]'
                          : litRed
                          ? 'bg-[#ff1b1b] shadow-[0_0_12px_#ff1b1b]'
                          : 'bg-[#2b1012]'
                      }`}
                    />
                    <span
                      className={`${ledSize} rounded-full transition-colors ${
                        litGreen
                          ? 'bg-[#22ff55] shadow-[0_0_12px_#22ff55]'
                          : litRed
                          ? 'bg-[#ff1b1b] shadow-[0_0_12px_#ff1b1b]'
                          : 'bg-[#2b1012]'
                      }`}
                    />
                  </div>
                );
              })}
            </div>

            {snapshot.phase === 'countdown' ? (
              <div className="mt-1 flex w-full flex-col items-center gap-0.5">
                <div className="flex w-full items-center justify-between gap-2 whitespace-nowrap text-[9px] font-bold tracking-wider sm:text-[10px]">
                  <span className="text-slate-400">
                    {compactLandscape ? 'HOLD GAS' : 'HOLD GAS FOR LAUNCH'}
                  </span>
                  <span className={launchInSweetSpot ? 'text-emerald-400' : 'text-amber-300'}>
                    {launchInSweetSpot ? 'OPTIMAL' : `${Math.round(snapshot.rpmNorm * 100)}%`}
                  </span>
                </div>
                <div
                  className={`relative h-1.5 overflow-hidden rounded-full bg-white/10 ${
                    compactLandscape ? 'w-32' : 'w-44'
                  }`}
                >
                  <div
                    className="absolute inset-y-0 bg-emerald-500/35"
                    style={{ left: '65%', width: '26%' }}
                  />
                  <div
                    className={`h-full transition-all duration-75 ${
                      launchInSweetSpot
                        ? 'bg-emerald-400'
                        : snapshot.rpmNorm > 0.91
                        ? 'bg-red-500'
                        : 'bg-amber-400'
                    }`}
                    style={{ width: `${Math.round(snapshot.rpmNorm * 100)}%` }}
                  />
                </div>
              </div>
            ) : (
              <div
                className={`mt-0.5 font-display font-bold tracking-widest text-emerald-400 ${
                  compactLandscape ? 'text-xs' : 'text-sm'
                }`}
              >
                LIGHTS OUT!
              </div>
            )}
          </div>
        )}

        {/* Top-Right: Live Lap Timer + S1/S2/S3 Broadcast Sector Splits + Camera / FOV / Utility Controls */}
        <div className="relative flex shrink-0 items-center gap-1.5 sm:gap-2">
          {!compactLandscape && !snapshot.minimalHud && (
            <div className="hidden flex-col gap-1 whitespace-nowrap rounded-md border border-white/15 bg-[#0b0f16]/88 px-3 py-1.5 shadow-lg lg:flex">
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <div className="text-[9px] font-bold tracking-widest text-slate-400">LAP TIME</div>
                  <div
                    data-testid="hud-lap-time"
                    className="font-telemetry text-sm font-bold tabular-nums text-white"
                  >
                    {formatRaceTime(snapshot.currentLapTimeSec)}
                  </div>
                </div>
                <div className="h-6 w-px bg-white/12" />
                <div className="text-right">
                  <div className="text-[9px] font-bold tracking-widest text-slate-400">BEST</div>
                  <div className="font-telemetry text-sm font-bold tabular-nums text-emerald-300">
                    {formatRaceTime(snapshot.bestLapTimeSec)}
                  </div>
                </div>
                {snapshot.gapAheadSec !== null && (
                  <>
                    <div className="h-6 w-px bg-white/12" />
                    <div className="text-right">
                      <div className="text-[9px] font-bold tracking-widest text-slate-400">INT</div>
                      <div
                        className={`font-telemetry text-xs font-bold tabular-nums ${
                          snapshot.gapAheadSec <= 1.0 ? 'text-emerald-400' : 'text-slate-200'
                        }`}
                      >
                        -{snapshot.gapAheadSec.toFixed(2)}s
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Official FIA S1 / S2 / S3 Sector Timing Color Bars */}
              <div data-testid="hud-sector-bars" className="grid grid-cols-3 gap-1">
                {(['S1', 'S2', 'S3'] as const).map((lbl, idx) => {
                  const col = snapshot.sectorColors[idx];
                  const secTime = snapshot.lastSectorTimes[idx];
                  const barClass =
                    col === 'purple'
                      ? 'bg-purple-500 text-white'
                      : col === 'green'
                      ? 'bg-emerald-400 text-slate-950'
                      : col === 'yellow'
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-white/10 text-slate-400';
                  return (
                    <div
                      key={lbl}
                      className={`flex items-center justify-between rounded-xs px-1.5 py-0.5 font-telemetry text-[9px] font-bold ${barClass}`}
                    >
                      <span>{lbl}</span>
                      {secTime !== null && <span>{secTime.toFixed(1)}</span>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="pointer-events-auto flex items-center gap-1 sm:gap-1.5">
            {/* 5-Camera POV Cycle Pill (COCKPIT / HELMET / T-CAM / NOSE / CHASE) */}
            <button
              type="button"
              tabIndex={-1}
              data-testid="hud-camera-btn"
              onClick={(e) => {
                e.currentTarget.blur();
                onCycleCamera();
              }}
              aria-label={`Camera View: ${camLabel} (click to cycle)`}
              title={`Camera View: ${camLabel} [C]`}
              className={`flex ${compactLandscape ? 'h-8 px-2' : 'h-9 px-2.5'} cursor-pointer items-center gap-1.5 rounded-md border text-[10px] font-bold tracking-wider transition-colors sm:text-xs ${
                isFpv
                  ? 'border-red-500/65 bg-red-600/20 text-red-100 hover:bg-red-600/30'
                  : 'border-white/18 bg-[#0b0f16]/88 text-slate-200 hover:bg-[#192130] hover:text-white'
              }`}
            >
              <Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{camLabel}</span>
            </button>

            {/* Live FOV & Cockpit Options Quick Popover Trigger */}
            <button
              type="button"
              tabIndex={-1}
              data-testid="hud-fov-btn"
              aria-expanded={fovDrawerOpen}
              onClick={(e) => {
                e.currentTarget.blur();
                setFovDrawerOpen((o) => !o);
              }}
              aria-label={`Field of View ${snapshot.baseFov} degrees`}
              title={`FOV ${snapshot.baseFov}° ([ / ]) · Halo & HUD`}
              className={`flex ${compactLandscape ? 'h-8 px-1.5' : 'h-9 px-2'} cursor-pointer items-center gap-1 rounded-md border font-telemetry text-[10px] font-bold tabular-nums transition-colors sm:text-xs ${
                fovDrawerOpen
                  ? 'border-cyan-400/75 bg-cyan-500/25 text-cyan-100'
                  : 'border-white/18 bg-[#0b0f16]/88 text-slate-200 hover:bg-[#192130] hover:text-white'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{snapshot.baseFov}°</span>
            </button>

            {/* Minimal / Diegetic Cockpit OLED-Only HUD Toggle [H] */}
            <button
              type="button"
              tabIndex={-1}
              data-testid="hud-minimal-btn"
              aria-pressed={snapshot.minimalHud}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMinimalHud();
              }}
              aria-label={snapshot.minimalHud ? 'Show Full 2D HUD' : 'Minimal Diegetic Cockpit HUD'}
              title={snapshot.minimalHud ? 'Restore Full HUD [H]' : 'Diegetic Steering OLED HUD [H]'}
              className={`flex ${utilBtnSize} cursor-pointer items-center justify-center rounded-md border transition-colors ${
                snapshot.minimalHud
                  ? 'border-amber-400/75 bg-amber-400/25 text-amber-200'
                  : 'border-white/18 bg-[#0b0f16]/88 text-slate-200 hover:bg-[#192130] hover:text-white'
              }`}
            >
              {snapshot.minimalHud ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            {fullscreenSupported && (
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleFullscreen();
                }}
                aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                aria-pressed={isFullscreen}
                title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                data-testid="hud-fullscreen-btn"
                className={`flex ${utilBtnSize} cursor-pointer items-center justify-center rounded-md border ${
                  isFullscreen
                    ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200'
                    : 'border-white/18 bg-[#0b0f16]/88 text-slate-200 hover:bg-[#192130] hover:text-white'
                }`}
              >
                {isFullscreen ? (
                  <Minimize2 className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Maximize2 className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            )}

            {(!compactLandscape || manualRotate) && (
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleRotate();
                }}
                aria-label={manualRotate ? 'Exit Rotated Landscape' : 'Rotate Landscape'}
                aria-pressed={manualRotate}
                title="Rotate Screen"
                data-testid="hud-rotate-btn"
                className={`flex ${utilBtnSize} cursor-pointer items-center justify-center rounded-md border ${
                  manualRotate
                    ? 'border-amber-400 bg-amber-400/25 text-amber-200'
                    : 'border-white/18 bg-[#0b0f16]/88 text-slate-200 hover:bg-[#192130] hover:text-white'
                }`}
              >
                <Smartphone className="h-4 w-4 rotate-90" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMuted();
              }}
              aria-label={snapshot.muted ? 'Unmute Audio' : 'Mute Audio'}
              title="Toggle Sound [M]"
              className={`flex ${utilBtnSize} cursor-pointer items-center justify-center rounded-md border border-white/18 bg-[#0b0f16]/88 text-slate-200 hover:bg-[#192130] hover:text-white`}
            >
              {snapshot.muted ? (
                <VolumeX className="h-4 w-4 text-slate-400" aria-hidden="true" />
              ) : (
                <Volume2 className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            {!compactLandscape && (
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onRestart();
                }}
                aria-label="Restart Race"
                title="Restart [R]"
                className="hidden h-9 w-9 cursor-pointer items-center justify-center rounded-md border border-white/18 bg-[#0b0f16]/88 text-slate-200 hover:bg-[#192130] hover:text-white lg:flex"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onTogglePause();
              }}
              aria-label="Pause Race"
              title="Pause [P / Esc]"
              data-testid="hud-pause-btn"
              className={`flex ${utilBtnSize} cursor-pointer items-center justify-center rounded-md border border-white/18 bg-[#0b0f16]/88 text-slate-200 hover:bg-[#192130] hover:text-white`}
            >
              <Pause className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Floating FOV, Halo & Diegetic Cockpit Quick Popover */}
          {fovDrawerOpen && (
            <div
              data-testid="hud-fov-popover"
              className="pointer-events-auto absolute top-11 right-0 z-30 w-64 rounded-lg border border-white/18 bg-[#0b0f16]/94 p-3 shadow-2xl backdrop-blur-md"
            >
              <div className="flex items-center justify-between text-[11px] font-bold tracking-wider text-slate-200">
                <span>BASE FOV [ / ]</span>
                <span className="font-telemetry text-cyan-300 tabular-nums">{snapshot.baseFov}°</span>
              </div>
              <input
                type="range"
                min={MIN_BASE_FOV}
                max={MAX_BASE_FOV}
                step={1}
                value={snapshot.baseFov}
                onChange={(e) => onChangeBaseFov(Number(e.target.value))}
                aria-label="Base Field of View"
                className="mt-1.5 w-full accent-cyan-400"
              />
              <div className="mt-1 flex justify-between font-telemetry text-[9px] text-slate-400">
                <span>55° SIM</span>
                <span>74° STD</span>
                <span>105° WIDE</span>
              </div>

              <div className="mt-2.5 flex items-center justify-between border-t border-white/10 pt-2 text-[11px]">
                <span className="font-semibold text-slate-300">Halo Center Pillar</span>
                <button
                  type="button"
                  data-testid="hud-halo-toggle"
                  onClick={onToggleTransparentHalo}
                  className={`cursor-pointer rounded border px-2 py-0.5 text-[10px] font-bold tracking-wider ${
                    snapshot.transparentHalo
                      ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200'
                      : 'border-white/18 bg-white/5 text-slate-300'
                  }`}
                >
                  {snapshot.transparentHalo ? 'GHOST' : 'SOLID'}
                </button>
              </div>

              <div className="mt-2 flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-300">Cockpit HUD Mode [H]</span>
                <button
                  type="button"
                  onClick={onToggleMinimalHud}
                  className={`cursor-pointer rounded border px-2 py-0.5 text-[10px] font-bold tracking-wider ${
                    snapshot.minimalHud
                      ? 'border-amber-400/75 bg-amber-400/20 text-amber-200'
                      : 'border-white/18 bg-white/5 text-slate-300'
                  }`}
                >
                  {snapshot.minimalHud ? 'OLED ONLY' : 'FULL 2D'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* FIA Marshal Flags, Pit Speed Limiter, Pit Stop Service & Race Engineer Team Radio */}
      <div className="relative z-10 mx-auto mt-1 flex flex-col items-center gap-1">
        {snapshot.pitStopTimer > 0 ? (
          <div
            data-testid="hud-pit-stop-banner"
            className="rounded border border-red-400/70 bg-red-600/92 px-4 py-1 text-center font-display text-xs font-bold tracking-widest text-white shadow-xl sm:text-sm"
          >
            PIT CREW SERVICE · {snapshot.pitStopTimer.toFixed(1)}s · FITTING {nextCompoundSpec.label.toUpperCase()}
          </div>
        ) : snapshot.pitLimiterActive ? (
          <div
            data-testid="hud-pit-limiter-banner"
            className="rounded border border-amber-300/80 bg-amber-400/95 px-3.5 py-0.5 text-center font-display text-xs font-bold tracking-widest text-slate-950 shadow-xl"
          >
            PIT LIMITER ACTIVE · 80 KM/H
          </div>
        ) : snapshot.flagStatus === 'yellow' ? (
          <div
            data-testid="hud-flag-banner"
            className="animate-pulse rounded border border-yellow-300 bg-yellow-400/95 px-3.5 py-0.5 text-center font-display text-xs font-bold tracking-widest text-slate-950 shadow-xl"
          >
            YELLOW FLAG — INCIDENT AHEAD · NO DRS
          </div>
        ) : snapshot.flagStatus === 'blue' ? (
          <div
            data-testid="hud-flag-banner"
            className="rounded border border-sky-300 bg-sky-500/90 px-3.5 py-0.5 text-center font-display text-xs font-bold tracking-widest text-slate-950 shadow-xl"
          >
            BLUE FLAG — FASTER CAR APPROACHING
          </div>
        ) : snapshot.flagStatus === 'black_white' && snapshot.trackLimitsWarnings === 3 ? (
          <div
            data-testid="hud-flag-banner"
            className="rounded border border-white/60 bg-slate-950/92 px-3.5 py-0.5 text-center font-display text-xs font-bold tracking-widest text-white shadow-xl"
          >
            BLACK &amp; WHITE FLAG — TRACK LIMITS WARNING (3/3)
          </div>
        ) : null}

        {(snapshot.launchNotice || snapshot.lapNotice) && (
          <div
            data-testid="hud-event-banner"
            className={`rounded border border-white/20 bg-[#0b0f16]/90 px-3 py-0.5 text-center font-display font-bold tracking-widest text-amber-300 shadow-lg ${
              compactLandscape ? 'text-[11px]' : 'px-4 py-1 text-xs sm:text-sm'
            }`}
          >
            {snapshot.launchNotice || snapshot.lapNotice}
          </div>
        )}

        {snapshot.radioMessage && !compactLandscape && (
          <div
            data-testid="hud-team-radio"
            className="flex max-w-md items-center gap-2.5 rounded-md border border-cyan-400/45 bg-[#08101c]/92 px-3 py-1.5 shadow-2xl backdrop-blur-sm"
          >
            <div className="flex items-center gap-1 border-r border-white/15 pr-2">
              <span className="h-2.5 w-0.5 animate-pulse bg-cyan-400" />
              <span className="h-3.5 w-0.5 animate-pulse bg-cyan-300" />
              <span className="h-2 w-0.5 animate-pulse bg-cyan-400" />
              <span className="ml-1 font-telemetry text-[9px] font-bold tracking-widest text-cyan-300">
                RADIO
              </span>
            </div>
            <span className="text-[11px] font-medium italic text-slate-100 sm:text-xs">
              &ldquo;{snapshot.radioMessage}&rdquo;
            </span>
          </div>
        )}
      </div>

      {/* Bottom Telemetry & Tire Strategy Pod (hidden in Minimal/Diegetic OLED mode so player drives off the 3D Steering Wheel!) */}
      {!snapshot.minimalHud ? (
      <div
        className={`relative z-10 mx-auto flex w-fit flex-col items-center rounded-lg border border-white/16 bg-[#0b0f16]/88 shadow-xl ${
          compactLandscape
            ? 'gap-0.5 px-2 py-1'
            : `gap-1 px-2.5 py-1.5 sm:px-3.5 sm:py-2 ${showTouchControls ? 'mb-0' : 'mb-1'}`
        }`}
      >
        {/* 12-LED F1 Shift Lights Strip */}
        <div className="flex items-center gap-0.5 sm:gap-1" aria-hidden="true">
          {Array.from({ length: RPM_SEGMENTS }, (_, idx) => {
            const lit = idx < activeRpmCount;
            const color =
              idx < 4
                ? lit
                  ? 'bg-emerald-400'
                  : 'bg-emerald-950/60'
                : idx < 8
                ? lit
                  ? 'bg-[#ff2b2b]'
                  : 'bg-red-950/60'
                : lit
                ? 'bg-sky-400'
                : 'bg-sky-950/60';
            return (
              <span
                key={idx}
                className={`rounded-xs ${compactLandscape ? 'h-1 w-1.5' : 'h-1.5 w-2 sm:w-3'} ${color}`}
              />
            );
          })}
        </div>

        {/* Speed · Gear · ERS · Tire Wear · Pit & Brake Bias Strategy Pod */}
        <div className={`flex items-center ${compactLandscape ? 'gap-1.5' : 'gap-2 sm:gap-3'}`}>
          {/* Speed Readout */}
          <div className="flex items-baseline gap-0.5 sm:gap-1">
            <span
              data-testid="hud-speed"
              className={`font-display font-bold leading-none text-white tabular-nums ${
                compactLandscape ? 'text-xl' : 'text-2xl sm:text-3xl'
              }`}
            >
              {snapshot.speedKmh}
            </span>
            <span className="text-[8px] font-bold tracking-wider text-slate-400 sm:text-[9px]">
              KM/H
            </span>
          </div>

          <div className={`${compactLandscape ? 'h-4' : 'h-6'} w-px bg-white/14`} />

          {/* Gear Readout */}
          <div className="flex flex-col items-center">
            <span className="text-[7px] font-bold tracking-widest text-slate-400 sm:text-[8px]">
              GEAR
            </span>
            <span
              data-testid="hud-gear"
              className={`font-display font-bold leading-none text-amber-400 tabular-nums ${
                compactLandscape ? 'text-base' : 'text-lg sm:text-xl'
              }`}
            >
              {gearLabel}
            </span>
          </div>

          {!showTouchControls && !compactLandscape && (
            <>
              <div className="hidden h-6 w-px bg-white/14 sm:block" />

              {/* ERS Battery + MGU-K Harvesting Status */}
              <div className="hidden w-16 sm:block sm:w-20">
                <div className="flex items-center justify-between text-[9px] font-bold tracking-wider">
                  <span
                    className={
                      snapshot.ersActive
                        ? 'text-cyan-300'
                        : snapshot.ersHarvesting
                        ? 'text-emerald-400'
                        : 'text-slate-400'
                    }
                  >
                    {snapshot.ersActive ? 'OVT' : snapshot.ersHarvesting ? 'REGEN' : 'ERS'}
                  </span>
                  <span className="font-telemetry text-slate-200">{snapshot.ersBattery}%</span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/12">
                  <div
                    className={`h-full transition-all duration-100 ${
                      snapshot.ersActive
                        ? 'bg-cyan-300'
                        : snapshot.ersHarvesting
                        ? 'bg-emerald-400'
                        : 'bg-cyan-500'
                    }`}
                    style={{ width: `${snapshot.ersBattery}%` }}
                  />
                </div>
              </div>
            </>
          )}

          <div className={`${compactLandscape ? 'h-4' : 'h-6'} w-px bg-white/14`} />

          {/* Tire Wear & Surface Strategy Status Pod */}
          <div data-testid="hud-tire-pod" className="flex items-center gap-1.5 sm:gap-2">
            {/* 4-Wheel F1 Tire Condition Diagram + Compound Badge */}
            <div className="relative flex items-center justify-center">
              {!compactLandscape && (
                <div className="grid grid-cols-2 gap-0.5 rounded border border-white/10 bg-slate-900/90 p-1">
                  {[0, 1, 2, 3].map((wheelIdx) => (
                    <span
                      key={wheelIdx}
                      className="h-2 w-1.5 rounded-[1px] transition-colors"
                      style={{ backgroundColor: tireHex }}
                    />
                  ))}
                </div>
              )}
              <span
                title={`${compoundSpec.label} Compound`}
                className={`flex h-4 w-4 items-center justify-center rounded-full border text-[9px] font-extrabold ${
                  compactLandscape ? '' : 'ml-1'
                }`}
                style={{
                  borderColor: compoundSpec.colorHex,
                  color: compoundSpec.colorHex,
                }}
              >
                {compoundSpec.badge}
              </span>
            </div>

            {/* Tire Health % + Status + Surface Wear Factor */}
            <div className={`flex flex-col ${compactLandscape ? 'min-w-[52px]' : 'min-w-[70px] sm:min-w-[80px]'}`}>
              <div className="flex items-center justify-between gap-1 text-[8px] font-bold tracking-wider sm:text-[9px]">
                <span
                  data-testid="hud-tire-status"
                  className={getTireStatusClass(snapshot.tireStatus)}
                >
                  {snapshot.flatSpot >= 25
                    ? 'FLAT'
                    : compactLandscape
                    ? snapshot.tireStatus.slice(0, 3)
                    : snapshot.tireStatus}
                </span>
                <span
                  data-testid="hud-tire-health"
                  className="font-telemetry text-slate-100 tabular-nums"
                >
                  {snapshot.tireHealth}%
                </span>
              </div>
              <div className="mt-0.5 h-1 w-full overflow-hidden rounded-full bg-white/12 sm:h-1.5">
                <div
                  className="h-full transition-all duration-150"
                  style={{
                    width: `${snapshot.tireHealth}%`,
                    backgroundColor: tireHex,
                  }}
                />
              </div>
              {!compactLandscape && (
                <div className="mt-0.5 flex items-center justify-between text-[8px] font-semibold tracking-wider">
                  <span
                    data-testid="hud-surface"
                    className={
                      surfaceHighWear ? 'text-amber-300 uppercase' : 'text-slate-400 uppercase'
                    }
                  >
                    {snapshot.surface}
                  </span>
                  <span className="text-slate-400">{snapshot.tireTemp}°C</span>
                </div>
              )}
            </div>
          </div>

          {!compactLandscape && (
            <>
              <div className="hidden h-6 w-px bg-white/14 md:block" />

              {/* Live Pit-Wall Box Request [B], Next Tire Compound [T] & Brake Bias [V/N] */}
              <div className="pointer-events-auto hidden items-center gap-1 md:flex">
                <button
                  type="button"
                  tabIndex={-1}
                  data-testid="hud-box-btn"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onTogglePitRequest();
                  }}
                  title="Request Pit Stop This Lap [B]"
                  className={`cursor-pointer rounded border px-1.5 py-0.5 font-telemetry text-[9px] font-bold tracking-wider transition-colors ${
                    snapshot.inPitLane
                      ? 'border-amber-400 bg-amber-400 text-slate-950'
                      : snapshot.pitRequested
                      ? 'border-red-400 bg-red-600/35 text-red-100 animate-pulse'
                      : 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/12'
                  }`}
                >
                  {snapshot.inPitLane ? 'IN PIT' : snapshot.pitRequested ? 'BOXING' : 'BOX [B]'}
                </button>

                <button
                  type="button"
                  tabIndex={-1}
                  data-testid="hud-next-tire-btn"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onCycleNextPitCompound();
                  }}
                  title={`Next Pit Compound: ${nextCompoundSpec.label} [T]`}
                  className="flex cursor-pointer items-center gap-1 rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-telemetry text-[9px] font-bold text-slate-200 hover:bg-white/12"
                >
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{ backgroundColor: nextCompoundSpec.colorHex }}
                  />
                  <span>{nextCompoundSpec.badge}</span>
                </button>

                <button
                  type="button"
                  tabIndex={-1}
                  data-testid="hud-bbal-btn"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onAdjustBrakeBias(snapshot.brakeBias >= 0.62 ? -0.08 : 0.01);
                  }}
                  title="Front Brake Bias [V / N]"
                  className="cursor-pointer rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-telemetry text-[9px] font-bold text-orange-300 tabular-nums hover:bg-white/12"
                >
                  BB {Math.round(snapshot.brakeBias * 100)}%
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      ) : (
        <div className="relative z-10 mx-auto mb-1 rounded-full border border-white/12 bg-[#0b0f16]/65 px-2.5 py-0.5 font-telemetry text-[9px] tracking-widest text-slate-300">
          DIEGETIC COCKPIT OLED · PRESS [H] FOR 2D HUD
        </div>
      )}
    </div>
  );
});
