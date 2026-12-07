import React, { useEffect, useMemo, useState } from 'react';
import { Grid2X2, LayoutGrid, MoveHorizontal, X } from 'lucide-react';
import type { FurniturePart } from '../types/furniture';
import { getPartWorldBox } from '../engine/carpentry';

export type SpacingLayoutMode = 'rect_4' | 'grid' | 'row_1d';
export type SpacingMeasureRef = 'outer' | 'clear' | 'center';

export interface SpacingLayoutConfig {
  mode: SpacingLayoutMode;
  measureRef: SpacingMeasureRef;
  spanXMm: number;
  spanZMm: number;
  cols: number;
  rows: number;
  rowAxis: 'x' | 'z';
  rowCount: number;
  rowSpacingMm: number;
  groupTogether: boolean;
  alignYToFirst: boolean;
}

interface SpacingLayoutModalProps {
  open: boolean;
  selectedParts: FurniturePart[];
  onClose: () => void;
  onApply: (config: SpacingLayoutConfig) => void;
}

export const SpacingLayoutModal: React.FC<SpacingLayoutModalProps> = ({
  open,
  selectedParts,
  onClose,
  onApply,
}) => {
  const firstPart = selectedParts[0] ?? null;
  const firstBox = useMemo(
    () => (firstPart ? getPartWorldBox(firstPart) : null),
    [firstPart]
  );
  const partW = firstBox ? Math.max(10, Math.round(firstBox.maxX - firstBox.minX)) : 60;
  const partD = firstBox ? Math.max(10, Math.round(firstBox.maxZ - firstBox.minZ)) : 60;

  const [mode, setMode] = useState<SpacingLayoutMode>('rect_4');
  const [measureRef, setMeasureRef] = useState<SpacingMeasureRef>('outer');
  const [spanXMm, setSpanXMm] = useState<number>(1400);
  const [spanZMm, setSpanZMm] = useState<number>(800);
  const [cols, setCols] = useState<number>(3);
  const [rows, setRows] = useState<number>(2);
  const [rowAxis, setRowAxis] = useState<'x' | 'z'>('x');
  const [rowCount, setRowCount] = useState<number>(4);
  const [rowSpacingMm, setRowSpacingMm] = useState<number>(500);
  const [groupTogether, setGroupTogether] = useState<boolean>(true);
  const [alignYToFirst, setAlignYToFirst] = useState<boolean>(true);

  useEffect(() => {
    if (!open) return;
    if (selectedParts.length === 4) {
      setMode('rect_4');
    } else if (selectedParts.length === 2 || selectedParts.length === 3) {
      setMode('row_1d');
      setRowCount(selectedParts.length);
    } else if (selectedParts.length > 4) {
      setMode('grid');
    } else {
      setMode('rect_4');
    }
  }, [open, selectedParts.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const effectiveCols = mode === 'rect_4' ? 2 : mode === 'grid' ? Math.max(2, Math.min(8, cols)) : rowAxis === 'x' ? Math.max(2, Math.min(12, rowCount)) : 1;
  const effectiveRows = mode === 'rect_4' ? 2 : mode === 'grid' ? Math.max(2, Math.min(8, rows)) : rowAxis === 'z' ? Math.max(2, Math.min(12, rowCount)) : 1;
  const totalSlots = effectiveCols * effectiveRows;

  // Compute exact outer, clear, and center-to-center metrics for the preview
  const metrics = useMemo(() => {
    const computeAxis = (inputMm: number, count: number, elemSize: number) => {
      if (count <= 1) {
        return { outer: elemSize, clearGap: 0, pitch: 0 };
      }
      if (measureRef === 'outer') {
        const outer = Math.max(count * elemSize, inputMm);
        const totalPitch = outer - elemSize;
        const pitch = totalPitch / (count - 1);
        const clearGap = pitch - elemSize;
        return {
          outer: Math.round(outer),
          clearGap: Math.round(clearGap),
          pitch: Math.round(pitch),
        };
      }
      if (measureRef === 'clear') {
        const clearGap = Math.max(0, inputMm);
        const pitch = clearGap + elemSize;
        const outer = pitch * (count - 1) + elemSize;
        return {
          outer: Math.round(outer),
          clearGap: Math.round(clearGap),
          pitch: Math.round(pitch),
        };
      }
      // center-to-center pitch
      const pitch = Math.max(elemSize, inputMm);
      const outer = pitch * (count - 1) + elemSize;
      const clearGap = pitch - elemSize;
      return {
        outer: Math.round(outer),
        clearGap: Math.round(clearGap),
        pitch: Math.round(pitch),
      };
    };

    const inX = mode === 'row_1d' ? rowSpacingMm : spanXMm;
    const inZ = mode === 'row_1d' ? rowSpacingMm : spanZMm;

    return {
      x: computeAxis(inX, effectiveCols, partW),
      z: computeAxis(inZ, effectiveRows, partD),
    };
  }, [
    mode,
    measureRef,
    spanXMm,
    spanZMm,
    rowSpacingMm,
    effectiveCols,
    effectiveRows,
    partW,
    partD,
  ]);

  if (!open || !firstPart) return null;

  const isRepositioningExisting =
    selectedParts.length > 1 && selectedParts.length === totalSlots;

  const applyLabel = isRepositioningExisting
    ? `Ustaw ${selectedParts.length} zaznaczone elementy`
    : selectedParts.length === 1
      ? `Rozstaw ${totalSlots} elem. (1 + ${totalSlots - 1} kopii)`
      : `Rozstaw ${totalSlots} elementów`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[3px] p-3 sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Rozstaw 4 nogi lub siatka elementów"
    >
      <div className="studio-sheet animate-studio-pop flex w-full max-w-xl max-h-[90dvh] flex-col overflow-hidden rounded-2xl text-zinc-100">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] px-5 py-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 shrink-0">
              <Grid2X2 className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-white tracking-tight">
                Rozstaw elementów (4 nogi / siatka)
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5 truncate">
                Wzór: {firstPart.name} ({partW} × {partD} mm)
                {selectedParts.length > 1
                  ? ` · zaznaczono ${selectedParts.length} szt.`
                  : ' · sklonuje i wyrówna idealnie co do 1 mm'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-400 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer shrink-0"
            aria-label="Zamknij"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <div className="cad-scroll flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Mode selector */}
          <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.03] p-1">
            {(
              [
                { id: 'rect_4' as const, label: '4 nogi (prostokąt)', icon: Grid2X2 },
                { id: 'grid' as const, label: 'Siatka (X × Z)', icon: LayoutGrid },
                { id: 'row_1d' as const, label: 'Rząd (1D)', icon: MoveHorizontal },
              ]
            ).map((opt) => {
              const Icon = opt.icon;
              const active = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMode(opt.id)}
                  className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-amber-500 text-zinc-950 font-semibold'
                      : 'text-zinc-300 hover:bg-white/[0.07] hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{opt.label}</span>
                </button>
              );
            })}
          </div>

          {/* Measurement reference */}
          <div>
            <div className="text-[11px] font-medium text-zinc-400 mb-1.5">
              Jak liczysz wymiary?
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  {
                    id: 'outer' as const,
                    title: 'Zewnętrzny',
                    sub: 'pod blat / obrys',
                  },
                  {
                    id: 'clear' as const,
                    title: 'W świetle',
                    sub: 'przerwa między',
                  },
                  {
                    id: 'center' as const,
                    title: 'W osiach',
                    sub: 'środek–środek',
                  },
                ]
              ).map((ref) => {
                const active = measureRef === ref.id;
                return (
                  <button
                    key={ref.id}
                    type="button"
                    onClick={() => setMeasureRef(ref.id)}
                    className={`rounded-xl border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-amber-400/60 bg-amber-500/15 text-white'
                        : 'border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.07]'
                    }`}
                  >
                    <div className="text-xs font-semibold leading-tight">
                      {ref.title}
                    </div>
                    <div className="text-[10px] text-zinc-400 mt-0.5">
                      {ref.sub}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Dimension Inputs */}
          {mode !== 'row_1d' ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  {measureRef === 'outer'
                    ? 'Cała szerokość X (mm)'
                    : measureRef === 'clear'
                      ? 'Prześwit w osi X (mm)'
                      : 'Rozstaw osiowy X (mm)'}
                </label>
                <input
                  type="number"
                  min={50}
                  max={12000}
                  step={10}
                  value={spanXMm}
                  onChange={(e) => setSpanXMm(Math.max(20, Number(e.target.value) || 0))}
                  className="w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3 py-2 text-sm font-mono-num text-white focus:border-amber-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  {measureRef === 'outer'
                    ? 'Cała głębokość Z (mm)'
                    : measureRef === 'clear'
                      ? 'Prześwit w osi Z (mm)'
                      : 'Rozstaw osiowy Z (mm)'}
                </label>
                <input
                  type="number"
                  min={50}
                  max={12000}
                  step={10}
                  value={spanZMm}
                  onChange={(e) => setSpanZMm(Math.max(20, Number(e.target.value) || 0))}
                  className="w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3 py-2 text-sm font-mono-num text-white focus:border-amber-400 focus:outline-none"
                />
              </div>

              {mode === 'grid' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1">
                      Liczba w osi X (kolumny)
                    </label>
                    <input
                      type="number"
                      min={2}
                      max={8}
                      value={cols}
                      onChange={(e) =>
                        setCols(Math.max(2, Math.min(8, Number(e.target.value) || 2)))
                      }
                      className="w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3 py-2 text-sm font-mono-num text-white focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-300 mb-1">
                      Liczba w osi Z (rzędy)
                    </label>
                    <input
                      type="number"
                      min={2}
                      max={8}
                      value={rows}
                      onChange={(e) =>
                        setRows(Math.max(2, Math.min(8, Number(e.target.value) || 2)))
                      }
                      className="w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3 py-2 text-sm font-mono-num text-white focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  Oś rozstawu
                </label>
                <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.1] bg-white/[0.04] p-1">
                  <button
                    type="button"
                    onClick={() => setRowAxis('x')}
                    className={`min-h-[32px] rounded-lg text-xs font-semibold cursor-pointer ${
                      rowAxis === 'x'
                        ? 'bg-amber-500 text-zinc-950'
                        : 'text-zinc-300 hover:text-white'
                    }`}
                  >
                    Oś X
                  </button>
                  <button
                    type="button"
                    onClick={() => setRowAxis('z')}
                    className={`min-h-[32px] rounded-lg text-xs font-semibold cursor-pointer ${
                      rowAxis === 'z'
                        ? 'bg-amber-500 text-zinc-950'
                        : 'text-zinc-300 hover:text-white'
                    }`}
                  >
                    Oś Z
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  Liczba sztuk
                </label>
                <input
                  type="number"
                  min={2}
                  max={12}
                  value={rowCount}
                  onChange={(e) =>
                    setRowCount(Math.max(2, Math.min(12, Number(e.target.value) || 2)))
                  }
                  className="w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3 py-2 text-sm font-mono-num text-white focus:border-amber-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  {measureRef === 'outer'
                    ? 'Obrys (mm)'
                    : measureRef === 'clear'
                      ? 'Prześwit (mm)'
                      : 'Rozstaw (mm)'}
                </label>
                <input
                  type="number"
                  min={50}
                  max={12000}
                  step={10}
                  value={rowSpacingMm}
                  onChange={(e) =>
                    setRowSpacingMm(Math.max(20, Number(e.target.value) || 0))
                  }
                  className="w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3 py-2 text-sm font-mono-num text-white focus:border-amber-400 focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Quick Presets for 4 legs */}
          {mode === 'rect_4' && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-zinc-400 mr-1">Szybkie wymiary:</span>
              {[
                { label: 'Stół 140×80', x: 1400, z: 800 },
                { label: 'Stół 180×90', x: 1800, z: 900 },
                { label: 'Stolik 90×60', x: 900, z: 600 },
                { label: 'Buda 100×80', x: 1000, z: 800 },
                { label: 'Wiata 300×500', x: 3000, z: 5000 },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setMeasureRef('outer');
                    setSpanXMm(p.x);
                    setSpanZMm(p.z);
                  }}
                  className="rounded-lg border border-white/[0.08] bg-white/[0.04] px-2 py-1 text-[11px] text-zinc-300 hover:border-amber-400/50 hover:text-white transition-colors cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}

          {/* Top-Down Blueprint Preview */}
          <div className="rounded-xl border border-white/[0.08] bg-[#0D1016] p-3.5">
            <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-2">
              <span>Rzut z góry (podgląd wymiarów)</span>
              <span className="font-mono-num text-amber-300">
                Obrys: {metrics.x.outer} × {metrics.z.outer} mm
              </span>
            </div>
            <div className="flex items-center justify-center py-2">
              <svg
                viewBox="0 0 280 130"
                className="w-full max-w-[280px] h-[120px]"
                aria-hidden="true"
              >
                {/* Outer bounding rectangle */}
                <rect
                  x={44}
                  y={24}
                  width={192}
                  height={76}
                  fill="rgba(245, 158, 11, 0.06)"
                  stroke="rgba(245, 158, 11, 0.45)"
                  strokeDasharray="4 3"
                  strokeWidth={1}
                />
                {/* Elements in grid */}
                {Array.from({ length: effectiveCols }).map((_, ci) =>
                  Array.from({ length: effectiveRows }).map((__, ri) => {
                    const fx = effectiveCols === 1 ? 0.5 : ci / (effectiveCols - 1);
                    const fz = effectiveRows === 1 ? 0.5 : ri / (effectiveRows - 1);
                    const rx = 44 + fx * (192 - 16);
                    const ry = 24 + fz * (76 - 16);
                    return (
                      <rect
                        key={`${ci}-${ri}`}
                        x={rx}
                        y={ry}
                        width={16}
                        height={16}
                        rx={2}
                        fill="#F59E0B"
                        stroke="#FEF3C7"
                        strokeWidth={1}
                      />
                    );
                  })
                )}
                {/* Top X label */}
                <text
                  x={140}
                  y={15}
                  textAnchor="middle"
                  fill="#FDE68A"
                  fontSize={10}
                  fontFamily="monospace"
                >
                  X: {metrics.x.outer} mm (światło {metrics.x.clearGap} mm)
                </text>
                {/* Bottom center pitch label */}
                <text
                  x={140}
                  y={116}
                  textAnchor="middle"
                  fill="#94A3B8"
                  fontSize={9.5}
                  fontFamily="monospace"
                >
                  Z: {metrics.z.outer} mm · osie X={metrics.x.pitch} / Z={metrics.z.pitch} mm
                </text>
              </svg>
            </div>
          </div>

          {/* Options */}
          <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-300">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={groupTogether}
                onChange={(e) => setGroupTogether(e.target.checked)}
                className="accent-amber-500 h-4 w-4 rounded"
              />
              <span>Połącz wszystkie w jedną grupę</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={alignYToFirst}
                onChange={(e) => setAlignYToFirst(e.target.checked)}
                className="accent-amber-500 h-4 w-4 rounded"
              />
              <span>Wyrównaj poziom Y do 1. elementu</span>
            </label>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-white/[0.08] bg-black/25 px-5 py-3.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-xl px-3.5 text-xs font-medium text-zinc-300 hover:bg-white/[0.07] transition-colors cursor-pointer"
          >
            Anuluj
          </button>
          <button
            type="button"
            onClick={() => {
              onApply({
                mode,
                measureRef,
                spanXMm,
                spanZMm,
                cols: effectiveCols,
                rows: effectiveRows,
                rowAxis,
                rowCount,
                rowSpacingMm,
                groupTogether,
                alignYToFirst,
              });
              onClose();
            }}
            className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-amber-500 px-4 text-xs font-semibold text-zinc-950 hover:bg-amber-400 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Grid2X2 className="h-3.5 w-3.5 shrink-0" />
            <span>{applyLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
