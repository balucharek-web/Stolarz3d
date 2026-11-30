import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Crosshair,
  Layers,
  MousePointerClick,
  Pentagon,
  RotateCcw,
  Scissors,
  Sparkles,
  Square,
  Undo2,
  X,
} from 'lucide-react';
import {
  ArchCutoutStyle,
  FurniturePart,
  MATERIAL_CATALOG,
  MaterialId,
  Region3DPlacement,
  Region3DSelection,
  Region3DShapeMode,
} from '../types/furniture';
import { findBoardsOverlappingRegion3D } from '../engine/carpentry';
import { NumericInput } from './NumericInput';

export type Region3DPhase = 'idle' | 'pick_a' | 'pick_b' | 'pick_poly' | 'ready' | 'pick_part';

interface Region3DActionPanelProps {
  phase: Region3DPhase;
  shapeMode: Region3DShapeMode;
  pointA: [number, number, number] | null;
  polyPoints: [number, number, number][];
  region: Region3DSelection | null;
  parts: FurniturePart[];
  preselectedPartId: string | null;
  onChangeShapeMode: (mode: Region3DShapeMode) => void;
  onUndoPolyPoint: () => void;
  onFinishPoly: () => void;
  onResetToPickA: () => void;
  onStartPickExistingPart: (options: {
    placement: Region3DPlacement;
    keepOwnThickness: boolean;
    thicknessMm: number;
    clearanceMm: number;
  }) => void;
  onCancelPickExistingPart: () => void;
  onFillNewMaterial: (options: {
    materialId: MaterialId;
    thicknessMm: number;
    placement: Region3DPlacement;
    clearanceMm: number;
    asArchBeam?: boolean;
    archStyle?: ArchCutoutStyle;
    archBeamWidthMm?: number;
  }) => void;
  onFitExistingPart: (
    partId: string,
    options: {
      placement: Region3DPlacement;
      keepOwnThickness: boolean;
      thicknessMm: number;
      clearanceMm: number;
    }
  ) => void;
  onPunchCutout: (
    targetPartId: string,
    options: {
      shape: 'rect' | 'arch';
      archStyle: ArchCutoutStyle;
    }
  ) => void;
  onClose: () => void;
}

const QUICK_MATERIALS: Array<{ id: MaterialId; label: string; defaultThick: number }> = [
  { id: 'osb3', label: 'OSB 3', defaultThick: 18 },
  { id: 'birch_plywood', label: 'Sklejka', defaultThick: 18 },
  { id: 'pine_solid', label: 'Sosna', defaultThick: 20 },
  { id: 'oak_sonoma', label: 'Dąb', defaultThick: 18 },
  { id: 'white_matte', label: 'Biała', defaultThick: 18 },
  { id: 'styrofoam_eps', label: 'Styropian', defaultThick: 40 },
  { id: 'mineral_wool', label: 'Wełna', defaultThick: 50 },
  { id: 'glass_clear', label: 'Szyba', defaultThick: 8 },
];

const QUICK_THICKNESSES = [12, 16, 18, 22, 40, 50];

const ARCH_OPTIONS: Array<{ id: ArchCutoutStyle; label: string }> = [
  { id: 'semicircle', label: 'Półokrągły' },
  { id: 'segmental', label: 'Spłaszczony' },
  { id: 'gothic', label: 'Ostrołuk' },
  { id: 'elliptical', label: 'Eliptyczny' },
];

export const Region3DActionPanel: React.FC<Region3DActionPanelProps> = ({
  phase,
  shapeMode,
  pointA,
  polyPoints,
  region,
  parts,
  preselectedPartId,
  onChangeShapeMode,
  onUndoPolyPoint,
  onFinishPoly,
  onResetToPickA,
  onStartPickExistingPart,
  onCancelPickExistingPart,
  onFillNewMaterial,
  onFitExistingPart,
  onPunchCutout,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'fill' | 'existing' | 'cutout'>('fill');
  const [materialId, setMaterialId] = useState<MaterialId>('osb3');
  const [thicknessMm, setThicknessMm] = useState<number>(18);
  const [placement, setPlacement] = useState<Region3DPlacement>('front');
  const [clearanceMm, setClearanceMm] = useState<number>(0);
  const [keepOwnThickness, setKeepOwnThickness] = useState<boolean>(true);
  const [selectedExistingId, setSelectedExistingId] = useState<string>('');
  const [cutoutShape, setCutoutShape] = useState<'rect' | 'arch'>('rect');
  const [cutoutArchStyle, setCutoutArchStyle] = useState<ArchCutoutStyle>('semicircle');
  const [selectedCutTargetId, setSelectedCutTargetId] = useState<string>('');
  const [fillKind, setFillKind] = useState<'panel' | 'arch_beam'>('panel');
  const [fillArchStyle, setFillArchStyle] = useState<ArchCutoutStyle>('semicircle');
  const [fillArchBeamWidthMm, setFillArchBeamWidthMm] = useState<number>(40);

  const availableBoards = useMemo(
    () =>
      parts.filter(
        (p) => !p.hidden && p.kind !== 'appliance' && p.hardwareTag !== 'timber_connector'
      ),
    [parts]
  );

  const preselectedPart = useMemo(
    () => availableBoards.find((p) => p.id === preselectedPartId) ?? null,
    [availableBoards, preselectedPartId]
  );

  const overlappingBoards = useMemo(
    () => (region ? findBoardsOverlappingRegion3D(region, parts) : []),
    [parts, region]
  );

  // Sync smart defaults whenever a new 3D region is completed
  useEffect(() => {
    if (phase !== 'ready' || !region) return;
    // If user started Obszar 3D with a board already selected, default to "Istniejąca formatka" tab!
    if (preselectedPartId && availableBoards.some((p) => p.id === preselectedPartId)) {
      setSelectedExistingId(preselectedPartId);
      setActiveTab('existing');
    } else {
      setSelectedExistingId(availableBoards[0]?.id ?? '');
      setActiveTab('fill');
    }
    setFillKind('panel');
    if (region.depthSpanMm >= 24 && region.depthSpanMm <= 160) {
      setPlacement('inside');
      setThicknessMm(region.depthSpanMm);
      setFillArchBeamWidthMm(Math.max(20, Math.min(120, Math.round(region.depthSpanMm))));
    } else {
      setPlacement('front');
      setThicknessMm(18);
      setFillArchBeamWidthMm(40);
    }
    setSelectedCutTargetId(overlappingBoards[0]?.id ?? availableBoards[0]?.id ?? '');
  }, [phase, region, preselectedPartId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (phase === 'idle') return null;

  // Phase: Picking corners (2-corner Rectangle OR multi-vertex Polygon around openings)
  if (phase === 'pick_a' || phase === 'pick_b' || phase === 'pick_poly') {
    const isPoly = phase === 'pick_poly' || shapeMode === 'polygon';
    const canFinishPoly = isPoly && polyPoints.length >= 3;

    return (
      <div className="fixed top-[58px] left-1/2 z-40 -translate-x-1/2 w-[calc(100vw-24px)] max-w-[560px] rounded-2xl border border-emerald-400/55 bg-[#121419]/96 px-3.5 py-2.5 text-zinc-100 shadow-2xl space-y-2">
        {/* Top row: Rectangle vs Multi-Vertex Polygon switch + Close */}
        <div className="flex items-center justify-between gap-2">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-zinc-900 p-0.5 border border-zinc-800 flex-1 max-w-[300px]">
            <button
              type="button"
              onClick={() => onChangeShapeMode('rect')}
              className={`flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg px-2 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                !isPoly
                  ? 'bg-emerald-500 text-zinc-950'
                  : 'text-zinc-300 hover:text-white'
              }`}
            >
              <Square className="h-3.5 w-3.5 shrink-0" />
              <span>Prostokąt (2 pkt)</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeShapeMode('polygon')}
              className={`flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg px-2 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                isPoly
                  ? 'bg-emerald-500 text-zinc-950'
                  : 'text-zinc-300 hover:text-white'
              }`}
            >
              <Pentagon className="h-3.5 w-3.5 shrink-0" />
              <span>Wielokąt (obrys)</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[34px] items-center gap-1 rounded-lg border border-white/15 bg-zinc-800 px-2.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700 cursor-pointer whitespace-nowrap shrink-0"
          >
            <X className="h-3.5 w-3.5" />
            <span>Anuluj</span>
          </button>
        </div>

        {/* Second row: Contextual status + actions */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Crosshair className="h-4 w-4 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-emerald-300 truncate">
                {isPoly
                  ? polyPoints.length === 0
                    ? 'Wielokąt 3D: klikaj kolejne narożniki obrysu'
                    : polyPoints.length < 3
                      ? `Wielokąt 3D (${polyPoints.length} pkt): wskaż kolejne narożniki`
                      : `Wielokąt 3D (${polyPoints.length} pkt): kliknij 1. punkt lub „Zamknij”`
                  : phase === 'pick_a'
                    ? 'Prostokąt (1/2): Wskaż 1. narożnik A'
                    : 'Prostokąt (2/2): Wskaż przeciwległy narożnik B'}
              </div>
              <div className="text-[11px] text-zinc-400 truncate">
                {isPoly
                  ? 'Idealne na obrys ściany wokół wejścia (kształt Π, L, szczyt dachu)'
                  : phase === 'pick_a'
                    ? 'Przyciąga do rogów i krawędzi kantówek (OSNAP)'
                    : pointA
                      ? `Narożnik A: X ${Math.round(pointA[0])}, Y ${Math.round(pointA[1])}, Z ${Math.round(pointA[2])} mm`
                      : 'Kliknij drugi róg obszaru'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isPoly && phase === 'pick_b' && (
              <button
                type="button"
                onClick={onResetToPickA}
                className="min-h-[36px] rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700 cursor-pointer whitespace-nowrap"
              >
                Zmień A
              </button>
            )}
            {isPoly && polyPoints.length > 0 && (
              <button
                type="button"
                onClick={onUndoPolyPoint}
                className="flex min-h-[36px] items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700 cursor-pointer whitespace-nowrap"
                title="Cofnij ostatni wierzchołek (Backspace)"
              >
                <Undo2 className="h-3.5 w-3.5" />
                <span>Cofnij</span>
              </button>
            )}
            {canFinishPoly && (
              <button
                type="button"
                onClick={onFinishPoly}
                className="flex min-h-[36px] items-center gap-1 rounded-lg bg-emerald-500 px-3 text-[11px] font-bold text-zinc-950 hover:bg-emerald-400 cursor-pointer whitespace-nowrap"
                title="Zamknij wielokąt (Enter)"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Zamknij ({polyPoints.length})</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Phase: Picking an existing board on screen to fit into the highlighted 3D region
  if (phase === 'pick_part' && region) {
    return (
      <div className="fixed top-[58px] left-1/2 z-40 -translate-x-1/2 w-[calc(100vw-24px)] max-w-[540px] rounded-2xl border border-sky-400/55 bg-[#121419]/96 px-3.5 py-2.5 text-zinc-100 shadow-2xl">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <MousePointerClick className="h-4 w-4 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-sky-300 truncate">
                Kliknij w 3D istniejącą formatkę do dopasowania
              </div>
              <div className="text-[11px] text-zinc-400 font-mono-num truncate">
                Cel: obszar {region.spanUMm} × {region.spanVMm} mm (
                {placement === 'front'
                  ? 'na wierzchu'
                  : placement === 'inside'
                    ? 'wewnątrz ramy'
                    : 'z tyłu'}
                )
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onCancelPickExistingPart}
              className="min-h-[36px] rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700 cursor-pointer whitespace-nowrap"
            >
              Wróć
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-zinc-800 text-zinc-200 hover:bg-zinc-700 cursor-pointer"
              title="Zamknij"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Phase: Ready — Compact solid-dark action panel positioned cleanly at bottom-center (never obscures model center)
  if (!region) return null;

  const placementOptions: Array<{ id: Region3DPlacement; label: string }> = [
    { id: 'front', label: 'Na wierzchu' },
    { id: 'inside', label: 'Wewnątrz' },
    { id: 'back', label: 'Z tyłu' },
  ];

  return (
    <div className="fixed bottom-[74px] sm:bottom-[82px] left-1/2 z-40 -translate-x-1/2 w-[calc(100vw-20px)] max-w-[520px] rounded-2xl border border-emerald-500/45 bg-[#121419]/97 p-3.5 text-zinc-100 shadow-2xl">
      {/* Header: exact dimensions + polygon vertex count + repick + close */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-zinc-800">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-white">
            <span>
              {region.mode === 'polygon' && region.polygon2DMm
                ? `Wielokąt 3D (${region.polygon2DMm.length} pkt)`
                : 'Obszar 3D'}
            </span>
            <span className="text-zinc-500" aria-hidden="true">·</span>
            <span className="font-mono-num text-emerald-300">
              {region.spanUMm} × {region.spanVMm} mm
            </span>
            {typeof region.areaM2 === 'number' && region.areaM2 > 0 && (
              <>
                <span className="text-zinc-500" aria-hidden="true">·</span>
                <span className="font-mono-num text-zinc-400">
                  {region.areaM2.toFixed(2)} m²
                </span>
              </>
            )}
            {region.depthSpanMm >= 16 && (
              <>
                <span className="text-zinc-500" aria-hidden="true">·</span>
                <span className="font-mono-num text-zinc-400">
                  gł. {region.depthSpanMm} mm
                </span>
              </>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onResetToPickA}
            className="flex min-h-[36px] items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700 cursor-pointer whitespace-nowrap"
            title="Zaznacz inny obszar (nowe narożniki A i B)"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Zmień</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white cursor-pointer"
            title="Zamknij Obszar 3D"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* 3-Tab Mode Switcher: Fill new material | Fit existing board | Punch opening */}
      <div className="mt-2.5 grid grid-cols-3 gap-1 rounded-xl bg-zinc-900 p-1 border border-zinc-800">
        <button
          type="button"
          onClick={() => setActiveTab('fill')}
          className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'fill'
              ? 'bg-emerald-500 text-zinc-950'
              : 'text-zinc-300 hover:text-white'
          }`}
        >
          <Layers className="h-3.5 w-3.5 shrink-0" />
          <span>Wypełnij</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('existing')}
          className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'existing'
              ? 'bg-sky-500 text-zinc-950'
              : 'text-zinc-300 hover:text-white'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span>Istniejąca</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('cutout')}
          className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'cutout'
              ? 'bg-amber-500 text-zinc-950'
              : 'text-zinc-300 hover:text-white'
          }`}
        >
          <Scissors className="h-3.5 w-3.5 shrink-0" />
          <span>Wytnij otwór</span>
        </button>
      </div>

      {/* TAB 1: FILL WITH NEW MATERIAL OR CURVED ARCH BEAM */}
      {activeTab === 'fill' && (
        <div className="mt-3 space-y-2.5">
          {/* Quick Panel vs Curved Arch Beam switcher (for 2-corner rectangular regions) */}
          {region.mode !== 'polygon' && (
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-zinc-900 p-0.5 border border-zinc-800">
              <button
                type="button"
                onClick={() => setFillKind('panel')}
                className={`min-h-[34px] rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                  fillKind === 'panel'
                    ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/45'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Płyta pełna
              </button>
              <button
                type="button"
                onClick={() => {
                  setFillKind('arch_beam');
                  setMaterialId('pine_timber');
                  const beamCross =
                    region.depthSpanMm >= 24 && region.depthSpanMm <= 120
                      ? Math.round(region.depthSpanMm)
                      : 40;
                  setFillArchBeamWidthMm(beamCross);
                  setThicknessMm(beamCross);
                }}
                className={`min-h-[34px] rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                  fillKind === 'arch_beam'
                    ? 'bg-sky-500/25 text-sky-200 border border-sky-400/45'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Kantówka w łuku
              </button>
            </div>
          )}

          {fillKind === 'arch_beam' && region.mode !== 'polygon' && (
            <div className="rounded-xl border border-sky-500/35 bg-sky-500/8 p-2 space-y-2">
              <div className="grid grid-cols-4 gap-1">
                {ARCH_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFillArchStyle(opt.id)}
                    className={`min-h-[30px] rounded-md border text-[11px] font-medium cursor-pointer ${
                      fillArchStyle === opt.id
                        ? 'border-sky-400 bg-sky-500/25 text-sky-100 font-semibold'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-300 whitespace-nowrap">
                  Szer. kantówki (mm)
                </span>
                <div className="flex items-center gap-1">
                  {[40, 50, 60, 80].map((bw) => (
                    <button
                      key={bw}
                      type="button"
                      onClick={() => {
                        setFillArchBeamWidthMm(bw);
                        setThicknessMm(bw);
                      }}
                      className={`min-h-[28px] rounded-md px-2 text-[11px] font-mono-num cursor-pointer ${
                        fillArchBeamWidthMm === bw
                          ? 'bg-sky-400 text-zinc-950 font-semibold'
                          : 'bg-zinc-900 text-zinc-400 border border-zinc-800 hover:text-white'
                      }`}
                    >
                      {bw}
                    </button>
                  ))}
                  <NumericInput
                    min={15}
                    max={200}
                    step={5}
                    value={fillArchBeamWidthMm}
                    onChange={(v) => setFillArchBeamWidthMm(v)}
                    className="w-14 min-h-[28px] rounded-md border border-zinc-700 bg-zinc-900 px-1.5 text-xs font-mono-num text-white"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Quick popular materials */}
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5 cad-scroll">
            {QUICK_MATERIALS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setMaterialId(m.id);
                  if (placement !== 'inside' || region.depthSpanMm < 20) {
                    setThicknessMm(m.defaultThick);
                  }
                }}
                className={`min-h-[34px] rounded-lg border px-2.5 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  materialId === m.id
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200 font-semibold'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Full catalog material select + thickness */}
          <div className="grid grid-cols-12 gap-2">
            <label className="col-span-7">
              <span className="block text-[11px] text-zinc-400 mb-1">Materiał</span>
              <select
                value={materialId}
                onChange={(e) => setMaterialId(e.target.value as MaterialId)}
                className="w-full min-h-[38px] rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 text-xs text-zinc-100"
              >
                {MATERIAL_CATALOG.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="col-span-3">
              <span className="block text-[11px] text-zinc-400 mb-1">Grubość mm</span>
              <NumericInput
                min={4}
                max={200}
                step={2}
                value={thicknessMm}
                onChange={setThicknessMm}
                className="w-full min-h-[38px] rounded-lg border border-zinc-700 bg-zinc-900 px-2 text-xs font-mono-num text-white"
              />
            </label>
            <label className="col-span-2">
              <span className="block text-[11px] text-zinc-400 mb-1">Luz</span>
              <NumericInput
                min={0}
                max={20}
                step={1}
                value={clearanceMm}
                onChange={setClearanceMm}
                className="w-full min-h-[38px] rounded-lg border border-zinc-700 bg-zinc-900 px-2 text-xs font-mono-num text-white"
              />
            </label>
          </div>

          {/* Quick thickness presets + Placement toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              {QUICK_THICKNESSES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setThicknessMm(t)}
                  className={`min-h-[30px] rounded-md px-2 text-[11px] font-mono-num cursor-pointer ${
                    thicknessMm === t
                      ? 'bg-zinc-200 text-zinc-950 font-semibold'
                      : 'bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1 rounded-lg bg-zinc-900 p-0.5 border border-zinc-800">
              {placementOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setPlacement(opt.id);
                    if (opt.id === 'inside' && region.depthSpanMm >= 16 && region.depthSpanMm <= 160) {
                      setThicknessMm(region.depthSpanMm);
                    }
                  }}
                  className={`min-h-[30px] rounded-md px-2 text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                    placement === opt.id
                      ? 'bg-emerald-500/25 text-emerald-200 font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              onFillNewMaterial({
                materialId,
                thicknessMm,
                placement,
                clearanceMm,
                asArchBeam: fillKind === 'arch_beam' && region.mode !== 'polygon',
                archStyle: fillArchStyle,
                archBeamWidthMm: fillArchBeamWidthMm,
              })
            }
            className={`flex w-full min-h-[42px] items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold text-zinc-950 cursor-pointer ${
              fillKind === 'arch_beam' && region.mode !== 'polygon'
                ? 'bg-sky-400 hover:bg-sky-300 active:bg-sky-300'
                : 'bg-emerald-500 hover:bg-emerald-400 active:bg-emerald-400'
            }`}
          >
            <Check className="h-4 w-4" />
            <span>
              {region.mode === 'polygon'
                ? `Wstaw płytę po obrysie (${region.spanUMm} × ${region.spanVMm} × ${thicknessMm} mm)`
                : fillKind === 'arch_beam'
                  ? `Wstaw kantówkę w łuku ${fillArchBeamWidthMm}×${thicknessMm} (${region.spanUMm} × ${region.spanVMm} mm)`
                  : `Wstaw formatkę (${region.spanUMm} × ${region.spanVMm} × ${thicknessMm} mm)`}
            </span>
          </button>
        </div>
      )}

      {/* TAB 2: FIT EXISTING PART ALREADY ON SCREEN */}
      {activeTab === 'existing' && (
        <div className="mt-3 space-y-2.5">
          {preselectedPart && (
            <button
              type="button"
              onClick={() =>
                onFitExistingPart(preselectedPart.id, {
                  placement,
                  keepOwnThickness,
                  thicknessMm,
                  clearanceMm,
                })
              }
              className="flex w-full min-h-[42px] items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 text-xs font-bold text-zinc-950 hover:bg-sky-400 cursor-pointer"
            >
              <Sparkles className="h-4 w-4 shrink-0" />
              <span className="truncate">
                Dopasuj zaznaczoną: {preselectedPart.name}
              </span>
            </button>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onStartPickExistingPart({
                  placement,
                  keepOwnThickness,
                  thicknessMm,
                  clearanceMm,
                })
              }
              className="flex flex-1 min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-sky-400/55 bg-sky-500/15 px-3 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 cursor-pointer whitespace-nowrap"
            >
              <MousePointerClick className="h-4 w-4 shrink-0" />
              <span>Kliknij formatkę w 3D</span>
            </button>
            <div className="flex items-center gap-1 rounded-lg bg-zinc-900 p-0.5 border border-zinc-800">
              {placementOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPlacement(opt.id)}
                  className={`min-h-[34px] rounded-md px-2 text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                    placement === opt.id
                      ? 'bg-sky-500/25 text-sky-200 font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {availableBoards.length > 0 && (
            <div className="flex items-end gap-2">
              <label className="flex-1 min-w-0">
                <span className="block text-[11px] text-zinc-400 mb-1">
                  Lub wybierz z listy projektu
                </span>
                <select
                  value={selectedExistingId}
                  onChange={(e) => setSelectedExistingId(e.target.value)}
                  className="w-full min-h-[38px] rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 text-xs text-zinc-100"
                >
                  {availableBoards.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({Math.round(p.width)}×{Math.round(p.height)}×{Math.round(p.depth)})
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={!selectedExistingId}
                onClick={() => {
                  if (!selectedExistingId) return;
                  onFitExistingPart(selectedExistingId, {
                    placement,
                    keepOwnThickness,
                    thicknessMm,
                    clearanceMm,
                  });
                }}
                className="min-h-[38px] rounded-lg bg-zinc-100 px-3.5 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-40 cursor-pointer whitespace-nowrap"
              >
                Dopasuj
              </button>
            </div>
          )}

          <label className="flex items-center gap-2 text-[11px] text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={keepOwnThickness}
              onChange={(e) => setKeepOwnThickness(e.target.checked)}
              className="accent-sky-400"
            />
            <span>Zachowaj własną grubość formatki (np. 18 mm)</span>
          </label>
        </div>
      )}

      {/* TAB 3: PUNCH OPENING / ARCH CUTOUT IN OVERLAPPING BOARD */}
      {activeTab === 'cutout' && (
        <div className="mt-3 space-y-2.5">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setCutoutShape('rect')}
              className={`min-h-[36px] rounded-lg border text-xs font-semibold cursor-pointer ${
                cutoutShape === 'rect'
                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
              }`}
            >
              Otwór prostokątny
            </button>
            <button
              type="button"
              onClick={() => setCutoutShape('arch')}
              className={`min-h-[36px] rounded-lg border text-xs font-semibold cursor-pointer ${
                cutoutShape === 'arch'
                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
              }`}
            >
              Wejście łukowe
            </button>
          </div>

          {cutoutShape === 'arch' && (
            <div className="grid grid-cols-4 gap-1">
              {ARCH_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCutoutArchStyle(opt.id)}
                  className={`min-h-[32px] rounded-md border text-[11px] font-medium cursor-pointer ${
                    cutoutArchStyle === opt.id
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200 font-semibold'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          <label className="block">
            <span className="block text-[11px] text-zinc-400 mb-1">
              Płyta do wycięcia otworu
              {overlappingBoards.length > 0 ? ` (wykryto ${overlappingBoards.length} pasujące)` : ''}
            </span>
            <select
              value={selectedCutTargetId}
              onChange={(e) => setSelectedCutTargetId(e.target.value)}
              className="w-full min-h-[38px] rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 text-xs text-zinc-100"
            >
              {(overlappingBoards.length > 0 ? overlappingBoards : availableBoards).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({Math.round(p.width)}×{Math.round(p.height)}×{Math.round(p.depth)})
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            disabled={!selectedCutTargetId}
            onClick={() => {
              if (!selectedCutTargetId) return;
              onPunchCutout(selectedCutTargetId, {
                shape: cutoutShape,
                archStyle: cutoutArchStyle,
              });
            }}
            className="flex w-full min-h-[42px] items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 text-xs font-bold text-zinc-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
          >
            <Scissors className="h-4 w-4" />
            <span>
              Wytnij {cutoutShape === 'arch' ? 'wejście łukowe' : 'otwór'} ({region.spanUMm} ×{' '}
              {region.spanVMm} mm)
            </span>
          </button>
        </div>
      )}
    </div>
  );
};
