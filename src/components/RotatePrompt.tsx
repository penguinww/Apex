interface RotatePromptProps {
  onRotateNow?: () => void;
  onDismiss?: () => void;
}

export function RotatePrompt({ onRotateNow, onDismiss }: RotatePromptProps) {
  return (
    <div
      data-testid="rotate-prompt"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#090c10] px-6 text-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rotate-heading"
    >
      <div className="mb-6 flex h-24 w-24 items-center justify-center rounded-2xl border border-white/12 bg-[#11161e]">
        <svg
          viewBox="0 0 64 64"
          className="h-14 w-14 text-white animate-rotate-phone"
          fill="none"
          aria-hidden="true"
        >
          <rect
            x="20"
            y="8"
            width="24"
            height="48"
            rx="4"
            stroke="currentColor"
            strokeWidth="2.8"
          />
          <line x1="28" y1="50" x2="36" y2="50" stroke="#dc0700" strokeWidth="3" strokeLinecap="round" />
          <path
            d="M12 24 C8 30, 8 38, 12 44"
            stroke="#f59e0b"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <path
            d="M52 20 C56 26, 56 34, 52 40"
            stroke="#f59e0b"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>
      </div>

      <h2
        id="rotate-heading"
        className="font-display text-2xl font-bold tracking-wide text-white"
      >
        Rotate Phone for Horizontal Controller
      </h2>
      <p className="mt-2 max-w-xs text-sm leading-relaxed text-slate-300">
        Turn your device horizontally — or tap Rotate Now — for dual-thumb steering, GAS/BRAKE/BOOST pedals, and full widescreen 3D racing.
      </p>

      <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
        {onRotateNow && (
          <button
            type="button"
            data-testid="rotate-now-btn"
            onClick={onRotateNow}
            className="cursor-pointer rounded-md bg-[#dc0700] px-5 py-2.5 font-display text-sm font-bold tracking-wider text-white shadow-lg hover:bg-[#f0130c]"
          >
            ROTATE SCREEN NOW
          </button>
        )}
        {onDismiss && (
          <button
            type="button"
            data-testid="rotate-dismiss-btn"
            onClick={onDismiss}
            className="cursor-pointer rounded-md border border-white/20 bg-[#161d29] px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-[#1e2736] hover:text-white"
          >
            Continue in Portrait
          </button>
        )}
      </div>
    </div>
  );
}
