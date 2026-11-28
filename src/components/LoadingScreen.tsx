interface LoadingScreenProps {
  visible: boolean;
  title: string;
  subtitle: string;
  engineReady: boolean;
  modelLoaded: boolean;
  worldModelsLoaded?: boolean;
  loadingTrack: boolean;
}

const STREAK_ROWS = [
  { top: '12%', width: '34%', delay: '0s', duration: '1.45s', color: 'from-transparent via-[#dc0700]/45 to-transparent' },
  { top: '28%', width: '48%', delay: '-0.55s', duration: '1.8s', color: 'from-transparent via-cyan-400/30 to-transparent' },
  { top: '52%', width: '40%', delay: '-1.1s', duration: '1.35s', color: 'from-transparent via-white/20 to-transparent' },
  { top: '71%', width: '54%', delay: '-0.3s', duration: '1.7s', color: 'from-transparent via-[#dc0700]/35 to-transparent' },
  { top: '86%', width: '38%', delay: '-0.9s', duration: '1.5s', color: 'from-transparent via-amber-400/25 to-transparent' },
];

export function LoadingScreen({
  visible,
  title,
  subtitle,
  engineReady,
  modelLoaded,
  worldModelsLoaded = false,
  loadingTrack,
}: LoadingScreenProps) {
  return (
    <div
      data-testid="loading-screen"
      aria-hidden={!visible}
      aria-busy={visible}
      className={`absolute inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#070a0f] px-6 text-center transition-opacity duration-500 ${
        visible ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
      }`}
    >
      {/* Radial carbon glow + subtle racing grid */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(220, 7, 0, 0.16) 0%, rgba(11, 17, 27, 0.92) 48%, #05070b 100%)',
        }}
      />

      {/* Looping horizontal high-speed aero streaks */}
      {visible && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          {STREAK_ROWS.map((s, idx) => (
            <div
              key={idx}
              className={`animate-speed-streak absolute left-0 h-[2px] bg-gradient-to-r ${s.color}`}
              style={{
                top: s.top,
                width: s.width,
                animationDelay: s.delay,
                animationDuration: s.duration,
              }}
            />
          ))}
        </div>
      )}

      {/* Main animated centerpiece */}
      <div className="relative z-10 flex w-full max-w-md flex-col items-center">
        {/* APEX GP Brand Header */}
        <div className="mb-3 flex items-center gap-2.5">
          <svg viewBox="0 0 64 36" className="h-7 w-12 shrink-0" fill="none" aria-hidden="true">
            <path d="M4 28L18 8H42L36 16H22L14 28H4Z" fill="#dc0700" />
            <path d="M28 28L38 14H60L53 23H42L37 28H28Z" fill="#f8fafc" />
          </svg>
          <span className="font-display text-2xl font-black italic tracking-wider text-white sm:text-3xl">
            APEX <span className="text-[#dc0700]">GP</span>
          </span>
        </div>

        {/* Continuous Animated Racing Circuit Loop + Spinning F1 Pirelli Wheel Hub */}
        <div className="relative my-2 flex h-36 w-64 items-center justify-center sm:h-40 sm:w-72">
          <svg
            viewBox="0 0 280 140"
            className="h-full w-full overflow-visible"
            fill="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="apexLoopGlow" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#ff1e14" />
                <stop offset="55%" stopColor="#f59e0b" />
                <stop offset="100%" stopColor="#38bdf8" />
              </linearGradient>
              <filter id="apexNeonBlur" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="3.2" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Base dark asphalt circuit ribbon */}
            <path
              d="M 54 110 C 20 110, 18 52, 56 38 C 92 24, 126 52, 166 36 C 204 20, 256 28, 256 68 C 256 106, 212 118, 174 100 C 142 84, 114 110, 54 110 Z"
              stroke="rgba(255,255,255,0.14)"
              strokeWidth="9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Primary glowing neon racing comet looping continuously around the circuit */}
            <path
              d="M 54 110 C 20 110, 18 52, 56 38 C 92 24, 126 52, 166 36 C 204 20, 256 28, 256 68 C 256 106, 212 118, 174 100 C 142 84, 114 110, 54 110 Z"
              stroke="url(#apexLoopGlow)"
              strokeWidth="4.5"
              strokeLinecap="round"
              filter={visible ? 'url(#apexNeonBlur)' : undefined}
              className={visible ? 'animate-circuit-loop' : ''}
            />

            {/* Secondary bright hot-white lead tip */}
            <path
              d="M 54 110 C 20 110, 18 52, 56 38 C 92 24, 126 52, 166 36 C 204 20, 256 28, 256 68 C 256 106, 212 118, 174 100 C 142 84, 114 110, 54 110 Z"
              stroke="#ffffff"
              strokeWidth="2.5"
              strokeLinecap="round"
              className={visible ? 'animate-circuit-loop-slow' : ''}
            />

            {/* Start/finish checkered marker + sector dots */}
            <circle cx="56" cy="38" r="3.5" fill="#dc0700" />
            <circle cx="166" cy="36" r="3.5" fill="#f59e0b" />
            <circle cx="174" cy="100" r="3.5" fill="#38bdf8" />
          </svg>

          {/* Center spinning F1 soft-compound tire spinner */}
          <div className="pointer-events-none absolute flex h-12 w-12 items-center justify-center rounded-full border-2 border-[#dc0700]/80 bg-[#0d121a]/95 shadow-[0_0_20px_rgba(220,7,0,0.35)]">
            <svg
              viewBox="0 0 40 40"
              className={`${visible ? 'animate-wheel-spin' : ''} h-8 w-8 text-slate-200`}
              fill="none"
              aria-hidden="true"
            >
              <circle cx="20" cy="20" r="15" stroke="#dc0700" strokeWidth="2.4" strokeDasharray="16 8" />
              <circle cx="20" cy="20" r="5" stroke="currentColor" strokeWidth="2" />
              <line x1="20" y1="5" x2="20" y2="15" stroke="currentColor" strokeWidth="2" />
              <line x1="20" y1="25" x2="20" y2="35" stroke="currentColor" strokeWidth="2" />
              <line x1="5" y1="20" x2="15" y2="20" stroke="currentColor" strokeWidth="2" />
              <line x1="25" y1="20" x2="35" y2="20" stroke="currentColor" strokeWidth="2" />
            </svg>
          </div>
        </div>

        {/* Looping 5-Light FIA Start Gantry Sequence */}
        <div
          className="mb-3 flex items-center gap-2 rounded-full border border-white/12 bg-[#0e141f]/90 px-4 py-1.5"
          aria-hidden="true"
        >
          {[0, 1, 2, 3, 4].map((idx) => (
            <span
              key={idx}
              className={`${visible ? 'animate-fia-light' : ''} h-2.5 w-2.5 rounded-full border border-white/15`}
              style={{ animationDelay: `${idx * 0.22}s` }}
            />
          ))}
        </div>

        {/* Status Title & Subtitle */}
        <h2 className="font-display text-base font-bold tracking-widest text-white uppercase sm:text-lg">
          {title}
        </h2>
        <p className="mt-0.5 font-telemetry text-xs tracking-wide text-slate-400">
          {subtitle}
        </p>

        {/* Continuous Looping Neon Shimmer Bar */}
        <div className="mt-3.5 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-white/10">
          <div className={`${visible ? 'animate-loading-bar' : ''} h-full w-2/5 rounded-full bg-gradient-to-r from-[#dc0700] via-amber-400 to-cyan-300 shadow-[0_0_12px_rgba(220,7,0,0.8)]`} />
        </div>

        {/* Live Telemetry Subsystems Checklist */}
        <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5 font-telemetry text-[10px]">
          <span
            className={`rounded border px-2 py-0.5 ${
              engineReady
                ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-300'
                : 'border-white/15 bg-white/5 text-slate-400'
            }`}
          >
            3D ENGINE {engineReady ? 'OK' : '…'}
          </span>
          <span
            className={`rounded border px-2 py-0.5 ${
              modelLoaded
                ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-300'
                : 'border-amber-400/40 bg-amber-500/10 text-amber-300'
            }`}
          >
            F1 CHASSIS {modelLoaded ? 'OK' : '…'}
          </span>
          <span
            className={`rounded border px-2 py-0.5 ${
              worldModelsLoaded
                ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-300'
                : 'border-amber-400/40 bg-amber-500/10 text-amber-300'
            }`}
          >
            3D WORLD {worldModelsLoaded ? 'OK' : '…'}
          </span>
          <span
            className={`rounded border px-2 py-0.5 ${
              !loadingTrack
                ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-300'
                : 'border-cyan-400/45 bg-cyan-500/15 text-cyan-200'
            }`}
          >
            CIRCUIT {loadingTrack ? 'LOADING' : 'READY'}
          </span>
        </div>
      </div>
    </div>
  );
}
