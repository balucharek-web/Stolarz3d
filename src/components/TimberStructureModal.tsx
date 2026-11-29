import React, { useMemo, useState } from 'react';
import {
  Check,
  Hammer,
  Home,
  Layers,
  Shield,
  Sparkles,
  Triangle,
  X,
} from 'lucide-react';
import {
  ArchCutoutStyle,
  Fastener,
  FurniturePart,
  MATERIAL_CATALOG,
  MaterialId,
} from '../types/furniture';
import {
  TIMBER_PRESETS,
  TimberCladdingStyle,
  TimberInsulationType,
  TimberRoofType,
  TimberStructureConfig,
  buildTimberStructure,
} from '../engine/timber';
import { NumericInput } from './NumericInput';

interface TimberStructureModalProps {
  open: boolean;
  onClose: () => void;
  onInsertStructure: (
    parts: FurniturePart[],
    fasteners: Fastener[],
    label: string
  ) => void;
}

const ARCH_STYLES: Array<{ id: ArchCutoutStyle; label: string }> = [
  { id: 'semicircle', label: 'Półokrągły' },
  { id: 'segmental', label: 'Segmentowy' },
  { id: 'elliptical', label: 'Eliptyczny' },
  { id: 'gothic', label: 'Ostrołuk' },
];

const POST_SIZES = [40, 45, 50, 60, 80, 100, 120];

export const TimberStructureModal: React.FC<TimberStructureModalProps> = ({
  open,
  onClose,
  onInsertStructure,
}) => {
  const [selectedPresetId, setSelectedPresetId] = useState<string>(TIMBER_PRESETS[0].id);
  const [cfg, setCfg] = useState<TimberStructureConfig>(() => ({
    ...TIMBER_PRESETS[0].config,
  }));

  const timberMaterials = useMemo(
    () =>
      MATERIAL_CATALOG.filter(
        (m) =>
          m.category === 'Budowa i ogród' ||
          m.category === 'Płyty konstrukcyjne' ||
          m.category === 'Stal i szkło'
      ),
    []
  );

  const claddingMaterials = useMemo(
    () =>
      MATERIAL_CATALOG.filter(
        (m) =>
          m.category === 'Budowa i ogród' ||
          m.category === 'Płyty konstrukcyjne' ||
          m.category === 'Płyty meblowe'
      ),
    []
  );

  const roofMaterials = useMemo(
    () =>
      MATERIAL_CATALOG.filter(
        (m) =>
          m.category === 'Izolacja i dach' ||
          m.category === 'Płyty konstrukcyjne' ||
          m.category === 'Budowa i ogród'
      ),
    []
  );

  const previewSummary = useMemo(() => {
    const pitchRad = (Math.max(0, Math.min(45, cfg.roofPitchDeg)) * Math.PI) / 180;
    const riseMm =
      cfg.roofType === 'gable'
        ? Math.round((cfg.widthMm / 2) * Math.tan(pitchRad))
        : cfg.roofType === 'shed'
          ? Math.round(cfg.depthMm * Math.tan(pitchRad))
          : 0;
    const totalHeightMm = cfg.wallHeightMm + (cfg.addFloor ? 18 : 0) + riseMm;
    const roofSpanW = cfg.widthMm + (cfg.roofType !== 'none' ? cfg.overhangMm * 2 : 0);
    const roofSpanD = cfg.depthMm + (cfg.roofType !== 'none' ? cfg.overhangMm * 2 : 0);
    return { riseMm, totalHeightMm, roofSpanW, roofSpanD };
  }, [cfg]);

  if (!open) return null;

  const update = <K extends keyof TimberStructureConfig>(
    key: K,
    value: TimberStructureConfig[K]
  ) => {
    setCfg((prev) => ({ ...prev, [key]: value }));
  };

  const applyPreset = (presetId: string) => {
    const found = TIMBER_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setSelectedPresetId(found.id);
    setCfg({ ...found.config });
  };

  const handleInsert = () => {
    const built = buildTimberStructure(cfg, 0, 0);
    onInsertStructure(
      built.parts,
      built.fasteners,
      `${cfg.name} (${built.parts.length} elem.)`
    );
    onClose();
  };

  // Live 2D architectural front elevation preview SVG
  const svgW = 320;
  const svgH = 210;
  const maxDim = Math.max(previewSummary.roofSpanW, previewSummary.totalHeightMm, 600);
  const scale = Math.min(220 / Math.max(400, previewSummary.roofSpanW), 140 / Math.max(400, previewSummary.totalHeightMm));
  const baseLineY = 178;
  const cx = svgW / 2;
  const wPx = cfg.widthMm * scale;
  const hPx = cfg.wallHeightMm * scale;
  const floorPx = (cfg.addFloor ? 18 : 0) * scale;
  const risePx = previewSummary.riseMm * scale;
  const overPx = cfg.overhangMm * scale;
  const postPx = Math.max(4, cfg.postSizeMm * scale);
  const wallTopY = baseLineY - floorPx - hPx;
  const leftX = cx - wPx / 2;
  const rightX = cx + wPx / 2;

  const archWpx = Math.min(wPx * 0.72, cfg.archWidthMm * scale);
  const archHpx = Math.min(hPx * 0.88, cfg.archHeightMm * scale);
  const archLeftX = cx - archWpx / 2;
  const archRightX = cx + archWpx / 2;
  const archBottomY = baseLineY - floorPx;
  const archTopY = archBottomY - archHpx;

  let archPath = '';
  if (cfg.addArchEntrance && archWpx > 8 && archHpx > 8) {
    const r = Math.min(archWpx / 2, archHpx * 0.55);
    if (cfg.archStyle === 'gothic') {
      archPath = `M ${archLeftX} ${archBottomY} L ${archLeftX} ${archTopY + r} Q ${archLeftX} ${archTopY + r * 0.15} ${cx} ${archTopY} Q ${archRightX} ${archTopY + r * 0.15} ${archRightX} ${archTopY + r} L ${archRightX} ${archBottomY} Z`;
    } else if (cfg.archStyle === 'segmental') {
      const segRise = Math.min(r * 0.45, archHpx * 0.35);
      archPath = `M ${archLeftX} ${archBottomY} L ${archLeftX} ${archTopY + segRise} Q ${cx} ${archTopY - segRise * 0.4} ${archRightX} ${archTopY + segRise} L ${archRightX} ${archBottomY} Z`;
    } else {
      archPath = `M ${archLeftX} ${archBottomY} L ${archLeftX} ${archTopY + r} A ${archWpx / 2} ${r} 0 0 1 ${archRightX} ${archTopY + r} L ${archRightX} ${archBottomY} Z`;
    }
  }

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/65 p-0 md:p-4"
    >
      <div className="w-full md:max-w-5xl rounded-t-3xl md:rounded-2xl border border-zinc-800 bg-[#141518] text-zinc-100 shadow-2xl flex flex-col max-h-[93dvh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-zinc-800 px-4 sm:px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-400 shrink-0">
              <Home className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-white truncate">
                Kreator konstrukcji ciesielskiej i dachu 3D
              </h2>
              <p className="text-xs text-zinc-400 truncate">
                Buda, wiata, ściana szkieletowa lub stelaż C24 — z dachem, ociepleniem, obiciem i złączami
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-400 hover:bg-zinc-800 hover:text-white cursor-pointer shrink-0"
            aria-label="Zamknij kreator konstrukcji"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto cad-scroll p-4 sm:p-5 space-y-5">
          {/* Presets Row */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wide">
              Gotowe szablony konstrukcji
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              {TIMBER_PRESETS.map((preset) => {
                const active = selectedPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset.id)}
                    className={`rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-amber-500 bg-amber-500/12 text-white'
                        : 'border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <div className="text-xs font-semibold truncate">{preset.name}</div>
                    <div className="mt-0.5 text-[10px] text-zinc-400 line-clamp-2 leading-snug">
                      {preset.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left: Live Elevation Schematic + Dimensions */}
            <div className="lg:col-span-5 space-y-3">
              <div className="rounded-xl border border-zinc-800 bg-[#0F1115] p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-zinc-200">Podgląd elewacji frontowej</span>
                  <span className="font-mono-num text-amber-300">
                    H całk. {previewSummary.totalHeightMm} mm
                  </span>
                </div>
                <svg
                  viewBox={`0 0 ${svgW} ${svgH}`}
                  className="w-full h-auto rounded-lg border border-zinc-800/90 bg-[#171A21]"
                >
                  {/* Ground line */}
                  <line x1={16} y1={baseLineY} x2={svgW - 16} y2={baseLineY} stroke="#3F3F46" strokeWidth={1.5} />

                  {/* Floor deck */}
                  {cfg.addFloor && (
                    <rect
                      x={leftX}
                      y={baseLineY - floorPx}
                      width={wPx}
                      height={Math.max(3, floorPx)}
                      fill="#A16207"
                      fillOpacity={0.55}
                      stroke="#D97706"
                      strokeWidth={1}
                    />
                  )}

                  {/* Insulation tint */}
                  {cfg.insulation !== 'none' && (
                    <rect
                      x={leftX + postPx}
                      y={wallTopY + postPx}
                      width={Math.max(0, wPx - postPx * 2)}
                      height={Math.max(0, hPx - postPx * 2)}
                      fill={cfg.insulation === 'styrofoam_eps' ? '#E4E4E7' : '#FACC15'}
                      fillOpacity={0.14}
                    />
                  )}

                  {/* Cladding vertical/horizontal hint lines */}
                  {cfg.claddingStyle !== 'none' && (
                    <rect
                      x={leftX}
                      y={wallTopY}
                      width={wPx}
                      height={hPx}
                      fill="#B45309"
                      fillOpacity={0.16}
                      stroke="#F59E0B"
                      strokeOpacity={0.45}
                      strokeWidth={1}
                    />
                  )}

                  {/* Frame posts & beams */}
                  <rect x={leftX} y={wallTopY} width={postPx} height={hPx} fill="#D97706" fillOpacity={0.8} />
                  <rect x={rightX - postPx} y={wallTopY} width={postPx} height={hPx} fill="#D97706" fillOpacity={0.8} />
                  <rect x={leftX} y={wallTopY} width={wPx} height={postPx} fill="#F59E0B" fillOpacity={0.85} />
                  <rect x={leftX} y={baseLineY - floorPx - postPx} width={wPx} height={postPx} fill="#F59E0B" fillOpacity={0.85} />

                  {/* Arch entrance cutout preview */}
                  {archPath && (
                    <path
                      d={archPath}
                      fill="#0B0D12"
                      stroke="#38BDF8"
                      strokeWidth={1.5}
                    />
                  )}

                  {/* Roof geometry */}
                  {cfg.roofType === 'gable' && (
                    <>
                      <polygon
                        points={`${leftX},${wallTopY} ${cx},${wallTopY - risePx} ${rightX},${wallTopY}`}
                        fill="#D97706"
                        fillOpacity={0.28}
                        stroke="#F59E0B"
                        strokeWidth={1.2}
                      />
                      <polyline
                        points={`${leftX - overPx},${wallTopY + overPx * Math.tan((cfg.roofPitchDeg * Math.PI) / 180)} ${cx},${wallTopY - risePx - 4} ${rightX + overPx},${wallTopY + overPx * Math.tan((cfg.roofPitchDeg * Math.PI) / 180)}`}
                        fill="none"
                        stroke="#F97316"
                        strokeWidth={4}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </>
                  )}
                  {cfg.roofType === 'shed' && (
                    <rect
                      x={leftX - overPx}
                      y={wallTopY - risePx - 6}
                      width={wPx + overPx * 2}
                      height={Math.max(7, risePx + 6)}
                      fill="#EA580C"
                      fillOpacity={0.3}
                      stroke="#F97316"
                      strokeWidth={2}
                    />
                  )}
                  {cfg.roofType === 'flat' && (
                    <rect
                      x={leftX - overPx}
                      y={wallTopY - 7}
                      width={wPx + overPx * 2}
                      height={7}
                      fill="#EA580C"
                      fillOpacity={0.5}
                      stroke="#F97316"
                      strokeWidth={1.5}
                    />
                  )}

                  {/* Dimension Labels */}
                  <text x={cx} y={baseLineY + 18} textAnchor="middle" fill="#A1A1AA" fontSize="11" fontFamily="JetBrains Mono, monospace">
                    Szer. {cfg.widthMm} mm · Gł. {cfg.depthMm} mm
                  </text>
                  {cfg.roofType !== 'none' && (
                    <text x={cx} y={18} textAnchor="middle" fill="#FBBF24" fontSize="10" fontFamily="JetBrains Mono, monospace">
                      Dach: {previewSummary.roofSpanW}×{previewSummary.roofSpanD} mm · kąt {cfg.roofPitchDeg}°
                    </text>
                  )}
                </svg>

                <div className="grid grid-cols-3 gap-2 pt-1 text-center text-[11px] font-mono-num">
                  <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 py-1.5">
                    <div className="text-[10px] text-zinc-500">Kantówka</div>
                    <div className="text-zinc-200 font-semibold">{cfg.postSizeMm}×{cfg.postSizeMm}</div>
                  </div>
                  <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 py-1.5">
                    <div className="text-[10px] text-zinc-500">Kalenica</div>
                    <div className="text-amber-300 font-semibold">+{previewSummary.riseMm} mm</div>
                  </div>
                  <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 py-1.5">
                    <div className="text-[10px] text-zinc-500">Okap</div>
                    <div className="text-sky-300 font-semibold">{cfg.roofType === 'none' ? '—' : `${cfg.overhangMm} mm`}</div>
                  </div>
                </div>
              </div>

              {/* Dimensions & Frame Section */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/55 p-3.5 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                  <Hammer className="h-3.5 w-3.5 text-amber-400" />
                  <span>Wymiary i szkielet z kantówek [mm]</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <label>
                    <span className="text-[10px] text-zinc-400">Szerokość (X)</span>
                    <NumericInput
                      min={300}
                      max={6000}
                      step={50}
                      value={cfg.widthMm}
                      onChange={(v) => update('widthMm', v)}
                      className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs font-mono-num text-white focus:border-amber-500 focus:outline-none"
                    />
                  </label>
                  <label>
                    <span className="text-[10px] text-zinc-400">Głębokość (Z)</span>
                    <NumericInput
                      min={100}
                      max={6000}
                      step={50}
                      value={cfg.depthMm}
                      onChange={(v) => update('depthMm', v)}
                      className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs font-mono-num text-white focus:border-amber-500 focus:outline-none"
                    />
                  </label>
                  <label>
                    <span className="text-[10px] text-zinc-400">Wys. ściany (Y)</span>
                    <NumericInput
                      min={250}
                      max={3500}
                      step={50}
                      value={cfg.wallHeightMm}
                      onChange={(v) => update('wallHeightMm', v)}
                      className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs font-mono-num text-white focus:border-amber-500 focus:outline-none"
                    />
                  </label>
                </div>

                <div>
                  <span className="text-[10px] text-zinc-400 block mb-1">Przekrój kantówki (słupy i oczepy)</span>
                  <div className="flex flex-wrap gap-1.5">
                    {POST_SIZES.map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => update('postSizeMm', sz)}
                        className={`min-h-[30px] rounded-lg px-2 py-1 text-[11px] font-mono-num font-semibold cursor-pointer ${
                          cfg.postSizeMm === sz
                            ? 'bg-amber-500 text-zinc-950'
                            : 'border border-zinc-700 bg-zinc-950 text-zinc-300 hover:border-amber-500/50'
                        }`}
                      >
                        {sz}×{sz}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="block">
                  <span className="text-[10px] text-zinc-400">Materiał szkieletu</span>
                  <select
                    value={cfg.frameMaterial}
                    onChange={(e) => update('frameMaterial', e.target.value as MaterialId)}
                    className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-white"
                  >
                    {timberMaterials.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            {/* Right: Roof, Insulation, Cladding, Arch Entrance, Hardware */}
            <div className="lg:col-span-7 space-y-3.5">
              {/* Roof Configuration */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/55 p-3.5 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                  <Triangle className="h-3.5 w-3.5 text-amber-400" />
                  <span>Konstrukcja dachu i krokwi</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: 'gable', label: 'Dwuspadowy' },
                      { id: 'shed', label: 'Jednospadowy' },
                      { id: 'flat', label: 'Płaski' },
                      { id: 'none', label: 'Bez dachu' },
                    ] as Array<{ id: TimberRoofType; label: string }>
                  ).map((rt) => (
                    <button
                      key={rt.id}
                      type="button"
                      onClick={() => update('roofType', rt.id)}
                      className={`min-h-[34px] rounded-lg border text-xs font-medium cursor-pointer ${
                        cfg.roofType === rt.id
                          ? 'border-amber-500 bg-amber-500/15 text-amber-300 font-semibold'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white'
                      }`}
                    >
                      {rt.label}
                    </button>
                  ))}
                </div>

                {cfg.roofType !== 'none' && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {cfg.roofType !== 'flat' && (
                      <label>
                        <span className="text-[10px] text-zinc-400">Kąt dachu [°]</span>
                        <NumericInput
                          min={5}
                          max={45}
                          step={1}
                          value={cfg.roofPitchDeg}
                          onChange={(v) => update('roofPitchDeg', v)}
                          className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs font-mono-num text-white"
                        />
                      </label>
                    )}
                    <label>
                      <span className="text-[10px] text-zinc-400">Okap [mm]</span>
                      <NumericInput
                        min={0}
                        max={400}
                        step={20}
                        value={cfg.overhangMm}
                        onChange={(v) => update('overhangMm', v)}
                        className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs font-mono-num text-white"
                      />
                    </label>
                    <label>
                      <span className="text-[10px] text-zinc-400">Rozstaw krokwi</span>
                      <NumericInput
                        min={200}
                        max={1000}
                        step={50}
                        value={cfg.rafterSpacingMm}
                        onChange={(v) => update('rafterSpacingMm', v)}
                        className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs font-mono-num text-white"
                      />
                    </label>
                    <label className={cfg.roofType === 'flat' ? 'col-span-2' : ''}>
                      <span className="text-[10px] text-zinc-400">Pokrycie dachu</span>
                      <select
                        value={cfg.roofMaterial}
                        onChange={(e) => update('roofMaterial', e.target.value as MaterialId)}
                        className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-white"
                      >
                        {roofMaterials.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.shortName}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
              </div>

              {/* Insulation & Cladding */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/55 p-3.5 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                  <Shield className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Ocieplenie ścian, podłoga i obicie zewnętrzne</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <span className="text-[10px] text-zinc-400 block mb-1">Izolacja w ramie</span>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'none', label: 'Brak' },
                          { id: 'styrofoam_eps', label: 'Styropian' },
                          { id: 'mineral_wool', label: 'Wełna' },
                        ] as Array<{ id: TimberInsulationType; label: string }>
                      ).map((ins) => (
                        <button
                          key={ins.id}
                          type="button"
                          onClick={() => update('insulation', ins.id)}
                          className={`min-h-[32px] rounded-lg border text-[11px] font-medium cursor-pointer ${
                            cfg.insulation === ins.id
                              ? 'border-emerald-500 bg-emerald-500/15 text-emerald-200 font-semibold'
                              : 'border-zinc-800 bg-zinc-950 text-zinc-400'
                          }`}
                        >
                          {ins.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-400 block mb-1">Rodzaj obicia zewnętrznego</span>
                    <div className="grid grid-cols-2 gap-1">
                      {(
                        [
                          { id: 'none', label: 'Sam szkielet' },
                          { id: 'panel', label: 'Płyta / OSB' },
                          { id: 'horizontal_boards', label: 'Deski poziom' },
                          { id: 'vertical_boards', label: 'Deski pion' },
                        ] as Array<{ id: TimberCladdingStyle; label: string }>
                      ).map((cl) => (
                        <button
                          key={cl.id}
                          type="button"
                          onClick={() => update('claddingStyle', cl.id)}
                          className={`min-h-[30px] rounded-lg border text-[11px] font-medium cursor-pointer ${
                            cfg.claddingStyle === cl.id
                              ? 'border-sky-500 bg-sky-500/15 text-sky-200 font-semibold'
                              : 'border-zinc-800 bg-zinc-950 text-zinc-400'
                          }`}
                        >
                          {cl.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {cfg.claddingStyle !== 'none' && (
                  <div className="grid grid-cols-3 gap-2">
                    <label className="col-span-2 sm:col-span-1">
                      <span className="text-[10px] text-zinc-400">Materiał obicia</span>
                      <select
                        value={cfg.claddingMaterial}
                        onChange={(e) => update('claddingMaterial', e.target.value as MaterialId)}
                        className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-white"
                      >
                        {claddingMaterials.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.shortName}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span className="text-[10px] text-zinc-400">Grubość [mm]</span>
                      <NumericInput
                        min={8}
                        max={38}
                        step={2}
                        value={cfg.claddingThicknessMm}
                        onChange={(v) => update('claddingThicknessMm', v)}
                        className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs font-mono-num text-white"
                      />
                    </label>
                    {(cfg.claddingStyle === 'horizontal_boards' || cfg.claddingStyle === 'vertical_boards') && (
                      <label>
                        <span className="text-[10px] text-zinc-400">Szer. deski</span>
                        <NumericInput
                          min={60}
                          max={240}
                          step={10}
                          value={cfg.claddingBoardWidthMm}
                          onChange={(v) => update('claddingBoardWidthMm', v)}
                          className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs font-mono-num text-white"
                        />
                      </label>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap gap-x-4 gap-y-2 pt-1 border-t border-zinc-800/80 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer text-zinc-200">
                    <input
                      type="checkbox"
                      checked={cfg.addFloor}
                      onChange={(e) => update('addFloor', e.target.checked)}
                      className="h-4 w-4 accent-amber-500"
                    />
                    <span>Dodaj podłogę OSB 18 mm</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-zinc-200">
                    <input
                      type="checkbox"
                      checked={cfg.addCornerBrackets}
                      onChange={(e) => update('addCornerBrackets', e.target.checked)}
                      className="h-4 w-4 accent-amber-500"
                    />
                    <span>Kątowniki ciesielskie 90°</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-zinc-200">
                    <input
                      type="checkbox"
                      checked={cfg.autoFasteners}
                      onChange={(e) => update('autoFasteners', e.target.checked)}
                      className="h-4 w-4 accent-amber-500"
                    />
                    <span>Auto-wkręty konstrukcyjne</span>
                  </label>
                </div>
              </div>

              {/* Arched Entrance Cutout */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/55 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-zinc-200">
                    <input
                      type="checkbox"
                      checked={cfg.addArchEntrance}
                      onChange={(e) => update('addArchEntrance', e.target.checked)}
                      className="h-4 w-4 accent-sky-500"
                    />
                    <Layers className="h-3.5 w-3.5 text-sky-400" />
                    <span>Wejście łukowe na ścianie frontowej</span>
                  </label>
                </div>
                {cfg.addArchEntrance && (
                  <div className="space-y-2 pt-1">
                    <div className="flex flex-wrap gap-1.5">
                      {ARCH_STYLES.map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => update('archStyle', st.id)}
                          className={`min-h-[30px] rounded-lg border px-2.5 text-[11px] font-medium cursor-pointer ${
                            cfg.archStyle === st.id
                              ? 'border-sky-500 bg-sky-500/15 text-sky-200 font-semibold'
                              : 'border-zinc-800 bg-zinc-950 text-zinc-400'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label>
                        <span className="text-[10px] text-zinc-400">Szerokość wejścia [mm]</span>
                        <NumericInput
                          min={160}
                          max={Math.max(200, cfg.widthMm - cfg.postSizeMm * 2 - 40)}
                          step={20}
                          value={cfg.archWidthMm}
                          onChange={(v) => update('archWidthMm', v)}
                          className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs font-mono-num text-white"
                        />
                      </label>
                      <label>
                        <span className="text-[10px] text-zinc-400">Wysokość łuku [mm]</span>
                        <NumericInput
                          min={180}
                          max={Math.max(220, cfg.wallHeightMm - cfg.postSizeMm - 20)}
                          step={20}
                          value={cfg.archHeightMm}
                          onChange={(v) => update('archHeightMm', v)}
                          className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs font-mono-num text-white"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 px-4 sm:px-5 py-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] shrink-0">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <Sparkles className="h-3.5 w-3.5 text-amber-400 shrink-0" />
            <span>
              Wszystkie kantówki, krokwie i deski trafią automatycznie na rozkrój liniowy 1D.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-xl border border-zinc-700 bg-zinc-900 px-4 text-xs font-medium text-zinc-300 hover:bg-zinc-800 cursor-pointer"
            >
              Anuluj
            </button>
            <button
              type="button"
              onClick={handleInsert}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-amber-500 px-5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 cursor-pointer"
            >
              <Check className="h-4 w-4" />
              <span>Wstaw konstrukcję 3D</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
