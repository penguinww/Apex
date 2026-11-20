import { useCallback, useEffect, useRef, useState } from 'react';
import type { ControlInputs } from '../game/physics';

export type SteerMode = 'buttons' | 'slider';

interface MobileControllerProps {
  visible: boolean;
  compactLandscape?: boolean;
  steerMode: SteerMode;
  onToggleSteerMode?: () => void;
  ersBattery: number;
  ersActive: boolean;
  inDrsZone: boolean;
  onInputChange: (next: Partial<ControlInputs>) => void;
}

type PadAction = 'left' | 'right' | 'throttle' | 'brake' | 'ers';

export function MobileController({
  visible,
  compactLandscape = false,
  steerMode,
  onToggleSteerMode,
  ersBattery,
  ersActive,
  inDrsZone,
  onInputChange,
}: MobileControllerProps) {
  const activePointersRef = useRef<Map<number, PadAction>>(new Map());
  const sliderPointerRef = useRef<number | null>(null);
  const sliderTrackRef = useRef<HTMLDivElement | null>(null);

  const [pressed, setPressed] = useState<Record<PadAction, boolean>>({
    left: false,
    right: false,
    throttle: false,
    brake: false,
    ers: false,
  });
  const [analogSteer, setAnalogSteer] = useState(0);

  const syncFromPointers = useCallback(
    (overrideSteer?: number) => {
      const counts: Record<PadAction, number> = {
        left: 0,
        right: 0,
        throttle: 0,
        brake: 0,
        ers: 0,
      };
      activePointersRef.current.forEach((action) => {
        counts[action] += 1;
      });

      const nextPressed: Record<PadAction, boolean> = {
        left: counts.left > 0,
        right: counts.right > 0,
        throttle: counts.throttle > 0,
        brake: counts.brake > 0,
        ers: counts.ers > 0,
      };
      setPressed(nextPressed);

      const digitalSteer = (nextPressed.right ? 1 : 0) - (nextPressed.left ? 1 : 0);
      const steerVal =
        steerMode === 'buttons'
          ? digitalSteer
          : overrideSteer !== undefined
          ? overrideSteer
          : digitalSteer !== 0
          ? digitalSteer
          : analogSteer;

      onInputChange({
        steer: steerVal,
        throttle: nextPressed.throttle ? 1 : 0,
        brake: nextPressed.brake ? 1 : 0,
        ers: nextPressed.ers,
      });
    },
    [analogSteer, onInputChange, steerMode]
  );

  // Release all touch inputs whenever controller hides or window blurs
  useEffect(() => {
    if (!visible) {
      activePointersRef.current.clear();
      sliderPointerRef.current = null;
      setAnalogSteer(0);
      setPressed({ left: false, right: false, throttle: false, brake: false, ers: false });
      onInputChange({ steer: 0, throttle: 0, brake: 0, ers: false });
    }
  }, [visible, onInputChange]);

  useEffect(() => {
    const clearAll = () => {
      activePointersRef.current.clear();
      sliderPointerRef.current = null;
      setAnalogSteer(0);
      setPressed({ left: false, right: false, throttle: false, brake: false, ers: false });
      onInputChange({ steer: 0, throttle: 0, brake: 0, ers: false });
    };
    window.addEventListener('blur', clearAll);
    return () => window.removeEventListener('blur', clearAll);
  }, [onInputChange]);

  const bindPad = (action: PadAction) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      activePointersRef.current.set(e.pointerId, action);
      syncFromPointers();
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      activePointersRef.current.delete(e.pointerId);
      syncFromPointers();
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      activePointersRef.current.delete(e.pointerId);
      syncFromPointers();
    },
  });

  const updateSliderFromClientX = useCallback(
    (clientX: number) => {
      const el = sliderTrackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const norm = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const clamped = Math.max(-1, Math.min(1, norm));
      const val = Math.abs(clamped) < 0.05 ? 0 : clamped;
      setAnalogSteer(val);
      syncFromPointers(val);
    },
    [syncFromPointers]
  );

  if (!visible) return null;

  const steerModeLabel = steerMode === 'buttons' ? 'Paddles' : 'Slider';

  return (
    <div
      data-testid="mobile-controller"
      className={`pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-end justify-between ${
        compactLandscape
          ? 'pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))]'
          : 'px-2.5 pb-2.5 sm:px-5 sm:pb-3.5'
      }`}
    >
      {/* Left Thumb Zone: Steer Mode Switch + Paddles / Slider Steering Control */}
      <div className={`pointer-events-auto flex flex-col items-start ${compactLandscape ? 'gap-1' : 'gap-1.5'}`}>
        {onToggleSteerMode && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleSteerMode();
            }}
            data-testid="toggle-steer-mode"
            className={`cursor-pointer rounded border border-white/18 bg-[#0b0f16]/85 font-bold tracking-wider text-slate-200 uppercase shadow hover:border-white/40 hover:text-white ${
              compactLandscape ? 'px-2 py-0.5 text-[9px]' : 'px-2.5 py-0.5 text-[10px]'
            }`}
          >
            Steer: {steerModeLabel}
          </button>
        )}

        {steerMode === 'buttons' ? (
          <div className={`flex items-end ${compactLandscape ? 'gap-2' : 'gap-2.5'}`}>
            <button
              type="button"
              aria-label="Steer Left"
              data-testid="touch-steer-left"
              {...bindPad('left')}
              className={`flex touch-none items-center justify-center rounded-xl border transition-transform ${
                compactLandscape ? 'h-14 w-14' : 'h-16 w-16 sm:h-[72px] sm:w-[76px]'
              } ${
                pressed.left
                  ? 'scale-95 border-white bg-white/25 text-white'
                  : 'border-white/20 bg-[#0d121a]/80 text-slate-200'
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                className={compactLandscape ? 'h-7 w-7' : 'h-8 w-8'}
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M15 5L8 12L15 19"
                  stroke="currentColor"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>

            <button
              type="button"
              aria-label="Steer Right"
              data-testid="touch-steer-right"
              {...bindPad('right')}
              className={`flex touch-none items-center justify-center rounded-xl border transition-transform ${
                compactLandscape ? 'h-14 w-14' : 'h-16 w-16 sm:h-[72px] sm:w-[76px]'
              } ${
                pressed.right
                  ? 'scale-95 border-white bg-white/25 text-white'
                  : 'border-white/20 bg-[#0d121a]/80 text-slate-200'
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                className={compactLandscape ? 'h-7 w-7' : 'h-8 w-8'}
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M9 5L16 12L9 19"
                  stroke="currentColor"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>
        ) : (
          <div
            ref={sliderTrackRef}
            role="slider"
            aria-label="Precision Steering Slider"
            aria-valuemin={-100}
            aria-valuemax={100}
            aria-valuenow={Math.round(analogSteer * 100)}
            data-testid="touch-steer-slider"
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.setPointerCapture?.(e.pointerId);
              sliderPointerRef.current = e.pointerId;
              updateSliderFromClientX(e.clientX);
            }}
            onPointerMove={(e) => {
              if (sliderPointerRef.current !== e.pointerId) return;
              updateSliderFromClientX(e.clientX);
            }}
            onPointerUp={(e) => {
              if (sliderPointerRef.current === e.pointerId) {
                sliderPointerRef.current = null;
                setAnalogSteer(0);
                syncFromPointers(0);
              }
            }}
            onPointerCancel={(e) => {
              if (sliderPointerRef.current === e.pointerId) {
                sliderPointerRef.current = null;
                setAnalogSteer(0);
                syncFromPointers(0);
              }
            }}
            className={`relative flex touch-none items-center justify-between rounded-xl border border-white/22 bg-[#0d121a]/80 px-3 ${
              compactLandscape ? 'h-14 w-[156px]' : 'h-16 w-48 sm:w-56'
            }`}
          >
            <span className="text-[10px] font-bold tracking-wider text-slate-400">L</span>
            <div className="h-5 w-0.5 bg-white/25" />
            <span className="text-[10px] font-bold tracking-wider text-slate-400">R</span>
            <div
              className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-lg border border-white/80 bg-[#dc0700]/88 shadow-lg ${
                compactLandscape ? 'h-9 w-9' : 'h-11 w-11'
              }`}
              style={{ left: `${50 + analogSteer * 40}%` }}
            >
              <div
                className={`mx-auto rounded-full bg-white ${
                  compactLandscape ? 'mt-2 h-4 w-1' : 'mt-2.5 h-5 w-1'
                }`}
              />
            </div>
          </div>
        )}
      </div>

      {/* Right Thumb Zone: Horizontal Pedals (BRAKE + GAS) + BOOST / DRS */}
      <div className={`pointer-events-auto flex flex-col items-end ${compactLandscape ? 'gap-1' : 'gap-1.5'}`}>
        <div className="flex items-center gap-1.5">
          {inDrsZone && (
            <div className="rounded border border-emerald-400/70 bg-emerald-500/25 px-1.5 py-0.5 font-telemetry text-[9px] font-bold tracking-wider text-emerald-200 sm:px-2 sm:py-1 sm:text-[10px]">
              DRS
            </div>
          )}
          <button
            type="button"
            aria-label="ERS Boost"
            data-testid="touch-ers"
            disabled={ersBattery < 2}
            {...bindPad('ers')}
            className={`flex touch-none items-center gap-1 rounded-lg border font-display font-bold tracking-wider transition-transform ${
              compactLandscape ? 'h-7 px-2 text-[10px]' : 'h-9 gap-1.5 px-2.5 text-xs'
            } ${
              ersActive || pressed.ers
                ? 'scale-95 border-cyan-300 bg-cyan-400 text-slate-950'
                : ersBattery < 2
                ? 'border-white/10 bg-[#0d121a]/60 text-slate-500'
                : 'border-cyan-400/50 bg-[#0d121a]/84 text-cyan-300'
            }`}
          >
            <span>BOOST</span>
            <span className="font-telemetry text-[10px]">{ersBattery}%</span>
          </button>
        </div>

        {/* Monoposto Vertical Metallic Pedals with Live Pressure Fill */}
        <div className={`flex items-end ${compactLandscape ? 'gap-2' : 'gap-2.5'}`}>
          <button
            type="button"
            aria-label="Brake"
            data-testid="touch-brake"
            {...bindPad('brake')}
            className={`relative flex touch-none flex-col items-center justify-between overflow-hidden rounded-xl border transition-transform ${
              compactLandscape ? 'h-[66px] w-[58px] p-1.5' : 'h-20 w-16 p-2 sm:h-24 sm:w-[70px]'
            } ${
              pressed.brake
                ? 'scale-95 border-[#ff4238] bg-[#dc0700]/85 text-white shadow-[0_0_16px_rgba(220,7,0,0.45)]'
                : 'border-red-500/45 bg-[#0d121a]/82 text-red-300'
            }`}
          >
            <div className="flex w-full flex-col gap-1 opacity-55">
              <span className="h-1 w-full rounded bg-current" />
              <span className="h-1 w-full rounded bg-current" />
              <span className="h-1 w-full rounded bg-current" />
            </div>
            <span className={`font-display font-bold tracking-wider ${compactLandscape ? 'text-[10px]' : 'text-xs'}`}>
              BRAKE
            </span>
          </button>

          <button
            type="button"
            aria-label="Throttle"
            data-testid="touch-throttle"
            {...bindPad('throttle')}
            className={`relative flex touch-none flex-col items-center justify-between overflow-hidden rounded-xl border transition-transform ${
              compactLandscape ? 'h-[78px] w-[66px] p-2' : 'h-24 w-[74px] p-2.5 sm:h-28 sm:w-20'
            } ${
              pressed.throttle
                ? 'scale-95 border-emerald-300 bg-emerald-500/90 text-slate-950 shadow-[0_0_18px_rgba(16,185,129,0.5)]'
                : 'border-emerald-400/50 bg-[#0d121a]/84 text-emerald-300'
            }`}
          >
            <div className="flex w-full flex-col gap-1 opacity-60">
              <span className="h-1 w-full rounded bg-current" />
              <span className="h-1 w-full rounded bg-current" />
              <span className="h-1 w-full rounded bg-current" />
              {!compactLandscape && <span className="h-1 w-full rounded bg-current" />}
            </div>
            <span className={`font-display font-bold tracking-wider ${compactLandscape ? 'text-xs' : 'text-sm'}`}>
              GAS
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
