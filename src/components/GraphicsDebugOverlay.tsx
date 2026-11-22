import { ChevronDown, ChevronUp, RotateCcw, Sliders, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  DEFAULT_GRAPHICS_TUNING,
  type GraphicsTuningOverrides,
} from '../game/graphics';

interface GraphicsDebugOverlayProps {
  onUpdateTuning: (patch: Partial<GraphicsTuningOverrides>) => void;
  onResetTuning: () => void;
}

const SLIDER_SPECS: Array<{
  key: keyof GraphicsTuningOverrides;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
}> = [
  { key: 'envMapIntensity', label: 'envMapIntensity', min: 0.2, max: 2.5, step: 0.05 },
  { key: 'exposure', label: 'exposure', min: 0.5, max: 1.8, step: 0.02 },
  { key: 'clearcoatRoughness', label: 'clearcoatRoughness', min: 0.0, max: 0.5, step: 0.01 },
  { key: 'bloomIntensity', label: 'bloomIntensity', min: 0.0, max: 0.8, step: 0.02 },
  { key: 'fogDensity', label: 'fogDensity', min: 0.2, max: 2.5, step: 0.05 },
  { key: 'sunElevation', label: 'sunElevation', min: 5, max: 85, step: 1, unit: '°' },
  { key: 'trackWetness', label: 'trackWetness', min: 0.0, max: 1.0, step: 0.05 },
];

export function GraphicsDebugOverlay({
  onUpdateTuning,
  onResetTuning,
}: GraphicsDebugOverlayProps) {
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [values, setValues] = useState<GraphicsTuningOverrides>(() => ({
    ...DEFAULT_GRAPHICS_TUNING,
    trackWetness: 0,
  }));

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'KeyG' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  if (!open) return null;

  const handleSliderChange = (key: keyof GraphicsTuningOverrides, nextVal: number) => {
    setValues((prev) => ({ ...prev, [key]: nextVal }));
    onUpdateTuning({ [key]: nextVal });
  };

  const handleReset = () => {
    setValues({ ...DEFAULT_GRAPHICS_TUNING, trackWetness: 0 });
    onResetTuning();
  };

  return (
    <div
      data-testid="graphics-debug-overlay"
      role="region"
      aria-label="Live Graphics Debug Overlay"
      className="pointer-events-auto fixed top-14 right-3 z-50 w-72 overflow-hidden rounded-lg border border-cyan-400/40 bg-[#0a0f18]/94 text-xs text-slate-100 shadow-2xl backdrop-blur-md"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/12 bg-[#111927] px-3 py-2">
        <div className="flex items-center gap-1.5">
          <Sliders className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
          <span className="font-display text-xs font-bold tracking-wider text-white uppercase">
            PBR Shader Tuner [G]
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand Graphics Tuner' : 'Collapse Graphics Tuner'}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-white/12 bg-white/5 text-slate-300 hover:bg-white/15 hover:text-white"
          >
            {collapsed ? (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close Graphics Tuner"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-white/12 bg-white/5 text-slate-300 hover:bg-white/15 hover:text-white"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="space-y-2.5 p-3">
          {SLIDER_SPECS.map((spec) => {
            const val = values[spec.key] ?? 0;
            return (
              <div key={spec.key} className="space-y-1">
                <div className="flex items-center justify-between font-mono text-[11px]">
                  <label htmlFor={`gfx-tune-${spec.key}`} className="text-slate-300">
                    {spec.label}
                  </label>
                  <span className="font-bold text-cyan-300">
                    {spec.step < 1 ? val.toFixed(2) : Math.round(val)}
                    {spec.unit ?? ''}
                  </span>
                </div>
                <input
                  id={`gfx-tune-${spec.key}`}
                  type="range"
                  min={spec.min}
                  max={spec.max}
                  step={spec.step}
                  value={val}
                  onChange={(e) => handleSliderChange(spec.key, Number(e.target.value))}
                  className="h-1.5 w-full cursor-pointer accent-cyan-400"
                />
              </div>
            );
          })}

          <div className="flex items-center justify-between border-t border-white/10 pt-2">
            <span className="text-[10px] text-slate-400">Press G to toggle</span>
            <button
              type="button"
              onClick={handleReset}
              className="flex cursor-pointer items-center gap-1 rounded border border-cyan-400/40 bg-cyan-500/15 px-2.5 py-1 font-display text-[11px] font-bold tracking-wider text-cyan-200 uppercase hover:bg-cyan-500/25 hover:text-white"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
