import { Clock, Globe, X } from 'lucide-react';
import type { CarSeries } from '../game/carFactory';
import type { MultiplayerClientState } from '../game/multiplayerClient';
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

export function MultiplayerLobby({ open, onClose }: MultiplayerLobbyProps) {
  if (!open) return null;

  return (
    <div
      data-testid="multiplayer-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Online Multiplayer Coming Soon"
      className="absolute inset-0 z-40 flex items-center justify-center bg-[#06090e]/85 p-3 sm:p-5"
    >
      <div className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-white/15 bg-[#0c1118] shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-white/10 bg-[#101621] px-4 py-2.5 sm:py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-400/40">
              <Globe className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold tracking-wider text-white sm:text-xl">
                ONLINE MULTIPLAYER
              </h2>
              <p className="text-[11px] text-slate-400">
                APEX GP Paddock
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Multiplayer"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-white/15 bg-white/5 text-slate-300 hover:bg-white/15 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="mobile-scroll flex min-h-0 flex-1 flex-col items-center justify-center px-5 py-7 text-center sm:py-10">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-cyan-400/35 bg-cyan-500/15 text-cyan-300 shadow-[0_0_24px_rgba(34,211,238,0.18)]">
            <Clock className="h-6 w-6" aria-hidden="true" />
          </div>

          <span className="inline-flex items-center rounded-full border border-cyan-400/40 bg-cyan-500/15 px-3 py-0.5 text-[10px] font-bold tracking-[0.2em] text-cyan-200 uppercase">
            In Development
          </span>

          <h3
            data-testid="mp-coming-soon-title"
            className="mt-3 font-display text-2xl font-black tracking-wider text-white sm:text-3xl"
          >
            COMING SOON.....
          </h3>

          <p className="mt-2 max-w-xs text-xs leading-relaxed text-slate-300 sm:text-sm">
            Online Multiplayer is currently in the pit lane for upgrades. Jump into Quick Race or Career F4→F1 while we prepare the grid.
          </p>

          <button
            type="button"
            onClick={onClose}
            className="mt-6 flex min-h-[40px] cursor-pointer items-center justify-center rounded-md border border-cyan-400/50 bg-cyan-500/20 px-6 py-2 font-display text-sm font-bold tracking-wider text-cyan-100 uppercase transition-colors hover:bg-cyan-500/30 hover:text-white"
          >
            BACK TO PADDOCK
          </button>
        </div>
      </div>
    </div>
  );
}
