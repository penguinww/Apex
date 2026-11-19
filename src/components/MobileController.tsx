import { useCallback, useEffect, useRef, useState } from 'react';
import type { ControlInputs } from '../game/physics';

export type SteerMode = 'buttons' | 'slider';

interface MobileControllerProps {
  visible: boolean;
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
      className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-end justify-between px-2.5 pb-2.5 sm:px-5 sm:pb-3.5"
    >
      {/* Left Thumb Zone: Steer Mode Switch + Paddles / Slider Steering Control */}
      <div className="pointer-events-auto flex flex-col items-start gap-1.5">
        {onToggleSteerMode && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleSteerMode();
            }}
            data-testid="toggle-steer-mode"
            className="cursor-pointer rounded border border-white/18 bg-[#0b0f16]/88 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-slate-200 uppercase shadow hover:border-white/40 hover:text-white"
          >
            Steer: {steerModeLabel}
          </button>
        )}

        {steerMode === 'buttons' ? (
          <div className="flex items-end gap-2.5">
            <button
              type="button"
              aria-label="Steer Left"
              data-testid="touch-steer-left"
              {...bindPad('left')}
              className={`flex h-16 w-16 touch-none items-center justify-center rounded-xl border transition-transform sm:h-[72px] sm:w-[76px] ${
                pressed.left
                  ? 'scale-95 border-white bg-white/25 text-white'
                  : 'border-white/20 bg-[#0d121a]/84 text-slate-200'
              }`}
            >
              <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" aria-hidden="true">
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
              className={`flex h-16 w-16 touch-none items-center justify-center rounded-xl border transition-transform sm:h-[72px] sm:w-[76px] ${
                pressed.right
                  ? 'scale-95 border-white bg-white/25 text-white'
                  : 'border-white/20 bg-[#0d121a]/84 text-slate-200'
              }`}
            >
              <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" aria-hidden="true">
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
            className="relative flex h-16 w-48 touch-none items-center justify-between rounded-xl border border-white/22 bg-[#0d121a]/84 px-3 sm:w-56"
          >
            <span className="text-[10px] font-bold tracking-wider text-slate-400">L</span>
            <div className="h-5 w-0.5 bg-white/25" />
            <span className="text-[10px] font-bold tracking-wider text-slate-400">R</span>
            <div
              className="pointer-events-none absolute top-1/2 h-11 w-11 -translate-x-1/2 -translate-y-1/2 rounded-lg border border-white/80 bg-[#dc0700]/88 shadow-lg"
              style={{ left: `${50 + analogSteer * 40}%` }}
            >
              <div className="mx-auto mt-2.5 h-5 w-1 rounded-full bg-white" />
            </div>
          </div>
        )}
      </div>

      {/* Right Thumb Zone: Horizontal Pedals (BRAKE + GAS) + BOOST / DRS */}
      <div className="pointer-events-auto flex flex-col items-end gap-1.5">
        <div className="flex items-center gap-1.5">
          {inDrsZone && (
            <div className="rounded border border-emerald-400/70 bg-emerald-500/25 px-2 py-1 font-telemetry text-[10px] font-bold tracking-wider text-emerald-200">
              DRS
            </div>
          )}
          <button
            type="button"
            aria-label="ERS Boost"
            data-testid="touch-ers"
            disabled={ersBattery < 2}
            {...bindPad('ers')}
            className={`flex h-9 touch-none items-center gap-1.5 rounded-lg border px-2.5 font-display text-xs font-bold tracking-wider transition-transform ${
              ersActive || pressed.ers
                ? 'scale-95 border-cyan-300 bg-cyan-400 text-slate-950'
                : ersBattery < 2
                ? 'border-white/10 bg-[#0d121a]/60 text-slate-500'
                : 'border-cyan-400/50 bg-[#0d121a]/88 text-cyan-300'
            }`}
          >
            <span>BOOST</span>
            <span className="font-telemetry text-[11px]">{ersBattery}%</span>
          </button>
        </div>

        {/* Monoposto Vertical Metallic Pedals with Live Pressure Fill */}
        <div className="flex items-end gap-2.5">
          <button
            type="button"
            aria-label="Brake"
            data-testid="touch-brake"
            {...bindPad('brake')}
            className={`relative flex h-20 w-16 touch-none flex-col items-center justify-between overflow-hidden rounded-xl border p-2 transition-transform sm:h-24 sm:w-[70px] ${
              pressed.brake
                ? 'scale-95 border-[#ff4238] bg-[#dc0700]/85 text-white shadow-[0_0_16px_rgba(220,7,0,0.45)]'
                : 'border-red-500/45 bg-[#0d121a]/86 text-red-300'
            }`}
          >
            <div className="flex w-full flex-col gap-1 opacity-55">
              <span className="h-1 w-full rounded bg-current" />
              <span className="h-1 w-full rounded bg-current" />
              <span className="h-1 w-full rounded bg-current" />
            </div>
            <span className="font-display text-xs font-bold tracking-wider">BRAKE</span>
          </button>

          <button
            type="button"
            aria-label="Throttle"
            data-testid="touch-throttle"
            {...bindPad('throttle')}
            className={`relative flex h-24 w-[74px] touch-none flex-col items-center justify-between overflow-hidden rounded-xl border p-2.5 transition-transform sm:h-28 sm:w-20 ${
              pressed.throttle
                ? 'scale-95 border-emerald-300 bg-emerald-500/90 text-slate-950 shadow-[0_0_18px_rgba(16,185,129,0.5)]'
                : 'border-emerald-400/50 bg-[#0d121a]/88 text-emerald-300'
            }`}
          >
            <div className="flex w-full flex-col gap-1 opacity-60">
              <span className="h-1 w-full rounded bg-current" />
              <span className="h-1 w-full rounded bg-current" />
              <span className="h-1 w-full rounded bg-current" />
              <span className="h-1 w-full rounded bg-current" />
            </div>
            <span className="font-display text-sm font-bold tracking-wider">GAS</span>
          </button>
        </div>
      </div>
    </div>
  );
}
