import { X } from 'lucide-react';
import { TRACK_CATALOG, getKitLabel, type TrackKit } from '../game/tracksCatalog';

interface TrackSelectorProps {
  open: boolean;
  activeSlug: string;
  onSelectTrack: (slug: string) => void;
  onClose: () => void;
}

function kitBadgeClass(kit: TrackKit): string {
  if (kit === 'night') return 'border-indigo-400/40 bg-indigo-500/20 text-indigo-200';
  if (kit === 'street') return 'border-amber-400/40 bg-amber-500/20 text-amber-200';
  return 'border-emerald-400/40 bg-emerald-500/20 text-emerald-200';
}

export function TrackSelector({
  open,
  activeSlug,
  onSelectTrack,
  onClose,
}: TrackSelectorProps) {
  if (!open) return null;

  return (
    <div
      className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-[#070a0f]/75 p-2.5 sm:p-3"
      role="dialog"
      aria-label="Select circuit"
      data-testid="track-selector-panel"
    >
      <div className="flex max-h-[92dvh] w-[min(95vw,460px)] flex-col overflow-hidden rounded-lg border border-white/15 bg-[#0c1017] shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-3.5 py-2.5">
          <div>
            <h2 className="text-sm font-bold tracking-wide text-white">
              2026 Calendar Circuits (25)
            </h2>
            <p className="text-[11px] text-slate-400">
              24 Official Rounds + Sepang Bonus · Shared 3-Kit Environments
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close track selector"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded border border-white/15 bg-[#151c27] text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mobile-scroll min-h-0 flex-1 divide-y divide-white/8 p-1.5">
        {TRACK_CATALOG.map((track) => {
          const active = track.slug === activeSlug;
          return (
            <button
              key={track.slug}
              type="button"
              onClick={() => {
                onSelectTrack(track.slug);
                onClose();
              }}
              aria-pressed={active}
              data-track-slug={track.slug}
              className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left transition-colors ${
                active
                  ? 'bg-[#dc0700]/22 ring-1 ring-[#dc0700]/70'
                  : 'hover:bg-white/7'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="inline-block w-6 shrink-0 font-mono text-[11px] font-bold text-slate-400">
                    {track.isBonus ? 'B25' : `R${String(track.round).padStart(2, '0')}`}
                  </span>
                  <span className="truncate text-xs font-bold text-white">
                    {track.grandPrix}
                  </span>
                  <span
                    className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${kitBadgeClass(
                      track.kit
                    )}`}
                  >
                    {getKitLabel(track.kit)}
                  </span>
                </div>
                <div className="mt-0.5 pl-8 text-[11px] text-slate-300">
                  <span className="truncate">{track.circuitName}</span>
                  <span className="text-slate-500"> · {track.city}, {track.country}</span>
                </div>
              </div>

              <div className="shrink-0 text-right font-mono text-[11px] tabular-nums text-slate-300">
                <div className="font-semibold text-white">{track.lengthKm.toFixed(3)} km</div>
                <div className="text-[10px] text-slate-400">{track.laps} laps</div>
              </div>
            </button>
          );
        })}
        </div>
      </div>
    </div>
  );
}
