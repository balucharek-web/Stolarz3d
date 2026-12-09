import React from 'react';
import { CornerDownLeft, Keyboard, Move, RotateCw, X } from 'lucide-react';

export interface VcbLastAction {
  kind: 'move' | 'rotate';
  partIds: string[];
  /** Starting world positions (mm) before the last drag/move */
  startPositions: Record<string, [number, number, number]>;
  /** Starting Euler rotations (deg) before the last rotate */
  startRotations: Record<string, [number, number, number]>;
  /** Normalized world move direction vector from the last move (defaults to +X) */
  unitDir: [number, number, number];
  /** Dominant axis label for clear user feedback */
  axisLabel: string;
  /** Last applied magnitude (mm or deg) */
  lastValue: number;
  timestamp: number;
}

interface CadVcbOverlayProps {
  /** Current typed keyboard buffer (e.g. "1400", "-250", "x400", "1400,0,800") */
  buffer: string;
  /** Whether the user is actively typing a VCB value or recently finished a transform */
  lastAction: VcbLastAction | null;
  activeTool: 'move' | 'rotate' | string;
  hasSelection: boolean;
  onSubmit: () => void;
  onCancel: () => void;
}

/**
 * Parses a SketchUp/AutoCAD VCB keyboard entry.
 * Supported formats:
 *  - "1400" / "-250" / "45.5"     -> scalar distance (mm) along last drag direction or angle (deg)
 *  - "x500" / "y-120" / "z800"    -> explicit axis delta (mm or deg)
 *  - "1400, 0, 800" / "500;200"   -> explicit X, Y, Z (or X, Z) delta vector in mm
 */
export function parseVcbInput(raw: string):
  | { kind: 'scalar'; value: number }
  | { kind: 'axis'; axis: 'x' | 'y' | 'z'; value: number }
  | { kind: 'vector'; dx: number; dy: number; dz: number }
  | null {
  const cleaned = raw.trim().replace(/mm|°|deg/gi, '').trim();
  if (!cleaned) return null;

  // Explicit axis prefix: x500, y-120, z800
  const axisMatch = cleaned.match(/^([xyz])\s*[:=]?\s*(-?\d+(?:[.,]\d+)?)$/i);
  if (axisMatch) {
    const val = Number(axisMatch[2].replace(',', '.'));
    if (!Number.isFinite(val)) return null;
    return {
      kind: 'axis',
      axis: axisMatch[1].toLowerCase() as 'x' | 'y' | 'z',
      value: val,
    };
  }

  // Vector format separated by semicolon or space or comma (when 2-3 numbers)
  const parts = cleaned.split(/[;\s]+/).filter(Boolean);
  if (parts.length === 2 || parts.length === 3) {
    const nums = parts.map((p) => Number(p.replace(',', '.')));
    if (nums.every((n) => Number.isFinite(n))) {
      return parts.length === 3
        ? { kind: 'vector', dx: nums[0], dy: nums[1], dz: nums[2] }
        : { kind: 'vector', dx: nums[0], dy: 0, dz: nums[1] };
    }
  }
  const commaParts = cleaned.split(',').map((s) => s.trim()).filter(Boolean);
  if (commaParts.length === 3) {
    const nums = commaParts.map((p) => Number(p));
    if (nums.every((n) => Number.isFinite(n))) {
      return { kind: 'vector', dx: nums[0], dy: nums[1], dz: nums[2] };
    }
  }

  // Plain scalar number
  const num = Number(cleaned.replace(',', '.'));
  if (Number.isFinite(num)) {
    return { kind: 'scalar', value: num };
  }
  return null;
}

export const CadVcbOverlay: React.FC<CadVcbOverlayProps> = React.memo(({
  buffer,
  lastAction,
  activeTool,
  hasSelection,
  onSubmit,
  onCancel,
}) => {
  const isTyping = buffer.length > 0;
  const showHint = !isTyping && lastAction !== null && hasSelection;

  if (!isTyping && !showHint) return null;

  const isRotateMode =
    (lastAction?.kind === 'rotate' && activeTool !== 'move') ||
    (activeTool === 'rotate' && lastAction?.kind !== 'move');

  const unit = isRotateMode ? '°' : 'mm';
  const modeLabel = isRotateMode
    ? 'Obrót VCB'
    : lastAction
      ? `Przesunięcie (${lastAction.axisLabel})`
      : 'Przesunięcie VCB';

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-24 right-3.5 z-30 hidden md:flex items-center gap-2.5 rounded-2xl border border-amber-400/45 bg-[#101216]/96 px-3.5 py-2 text-xs text-zinc-100 shadow-2xl"
    >
      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400 shrink-0">
        {isRotateMode ? (
          <RotateCw className="h-3.5 w-3.5" />
        ) : isTyping ? (
          <Keyboard className="h-3.5 w-3.5" />
        ) : (
          <Move className="h-3.5 w-3.5" />
        )}
      </span>

      <div className="flex flex-col min-w-0">
        <span className="text-[10px] font-medium text-zinc-400 leading-tight">
          {modeLabel}
        </span>
        {isTyping ? (
          <div className="flex items-baseline gap-1 font-mono-num text-sm font-bold text-amber-300">
            <span>{buffer}</span>
            <span className="text-[11px] font-medium text-zinc-400">{unit}</span>
          </div>
        ) : (
          <div className="text-[11px] text-zinc-300 whitespace-nowrap">
            Wpisz wymiar (np.{' '}
            <span className="font-mono-num font-semibold text-amber-300">
              {isRotateMode ? '45' : '1400'}
            </span>
            {!isRotateMode && (
              <>
                {' '}lub{' '}
                <span className="font-mono-num text-zinc-200">x500</span>
              </>
            )}
            ) + Enter
          </div>
        )}
      </div>

      {isTyping && (
        <div className="flex items-center gap-1 pl-1 border-l border-white/[0.08]">
          <button
            type="button"
            onClick={onSubmit}
            className="flex h-7 items-center gap-1 rounded-lg bg-amber-500 px-2 text-[11px] font-semibold text-zinc-950 hover:bg-amber-400 cursor-pointer"
            title="Zastosuj (Enter)"
          >
            <CornerDownLeft className="h-3 w-3" />
            <span>OK</span>
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
            aria-label="Anuluj wpis VCB"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
});
CadVcbOverlay.displayName = 'CadVcbOverlay';
