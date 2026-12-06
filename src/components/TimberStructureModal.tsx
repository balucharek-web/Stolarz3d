import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Hammer,
  Home,
  Layers,
  RotateCcw,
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
  RoofRidgeAxis,
  ShedSlopeDirection,
  StandaloneRoofConfig,
  StandaloneRoofType,
  TIMBER_PRESETS,
  TimberCladdingStyle,
  TimberInsulationType,
  TimberRoofType,
  TimberStructureConfig,
  buildStandaloneRoof,
  buildTimberStructure,
  computeBirdsmouthMetrics,
  computeRoofTargetFootprint,
} from '../engine/timber';
import { NumericInput } from './NumericInput';

interface TimberStructureModalProps {
  open: boolean;
  parts?: FurniturePart[];
  selectedPartIds?: string[];
  onClose: () => void;
  onInsertStructure: (
    parts: FurniturePart[],
    fasteners: Fastener[],
    label: string,
    parametricMeta?: {
      groupId?: string;
      timberConfig?: TimberStructureConfig;
      roofConfig?: StandaloneRoofConfig;
    }
  ) => void;
}

const ARCH_STYLES: Array<{ id: ArchCutoutStyle; label: string }> = [
  { id: 'semicircle', label: 'Półokrągły' },
  { id: 'segmental', label: 'Segmentowy' },
  { id: 'elliptical', label: 'Eliptyczny' },
  { id: 'gothic', label: 'Ostrołuk' },
];

const POST_SIZES = [40, 45, 50, 60, 80, 100, 120];

const RAFTER_PRESETS: Array<{ w: number; h: number; label: string }> = [
  { w: 40, h: 40, label: '40×40' },
  { w: 40, h: 60, label: '40×60' },
  { w: 45, h: 70, label: '45×70' },
  { w: 50, h: 80, label: '50×80' },
  { w: 50, h: 100, label: '50×100' },
  { w: 60, h: 120, label: '60×120' },
];

type ModalMode = 'roof_only' | 'full_template';
type RoofTargetSource = 'selected' | 'all' | 'custom';

export const TimberStructureModal: React.FC<TimberStructureModalProps> = ({
  open,
  parts = [],
  selectedPartIds = [],
  onClose,
  onInsertStructure,
}) => {
  const [modalMode, setModalMode] = useState<ModalMode>('roof_only');
  const [targetSource, setTargetSource] = useState<RoofTargetSource>('all');

  // Standalone Roof state (fitted directly onto user's existing project!)
  const [roofCfg, setRoofCfg] = useState<StandaloneRoofConfig>({
    roofType: 'gable',
    widthMm: 900,
    depthMm: 1100,
    centerXMm: 0,
    centerZMm: 0,
    baseYMm: 600,
    pitchDeg: 28,
    overhangEaveMm: 120,
    overhangGableMm: 120,
    ridgeAxis: 'z',
    shedSlopeDir: 'back',
    includeRafters: true,
    rafterWidthMm: 40,
    rafterHeightMm: 60,
    rafterSpacingMm: 350,
    rafterMaterial: 'pine_timber',
    includeDeck: true,
    deckThicknessMm: 18,
    deckMaterial: 'osb3',
    includeRoofCovering: true,
    includeCollarTies: false,
    includeGables: true,
    gableThicknessMm: 18,
    gableMaterial: 'osb3',
    includeBirdsmouth: true,
    includeEaveBlocking: true,
    includeFascia: true,
    includeRidgeCap: true,
    autoFasteners: true,
    groupRoof: true,
  });

  // Full Template Structure state
  const [selectedPresetId, setSelectedPresetId] = useState<string>(TIMBER_PRESETS[0].id);
  const [cfg, setCfg] = useState<TimberStructureConfig>(() => ({
    ...TIMBER_PRESETS[0].config,
  }));

  const allFootprint = useMemo(() => computeRoofTargetFootprint(parts), [parts]);

  const selectedPartsList = useMemo(
    () => (selectedPartIds.length > 0 ? parts.filter((p) => selectedPartIds.includes(p.id)) : []),
    [parts, selectedPartIds]
  );
  const selectedFootprint = useMemo(
    () => (selectedPartsList.length > 0 ? computeRoofTargetFootprint(selectedPartsList) : null),
    [selectedPartsList]
  );

  // When modal opens, auto-select "Sam dach na mój projekt" if project already has elements!
  useEffect(() => {
    if (!open) return;
    if (allFootprint && allFootprint.partCount > 0) {
      setModalMode('roof_only');
      const useSelected = Boolean(selectedFootprint && selectedFootprint.partCount >= 2);
      const src: RoofTargetSource = useSelected ? 'selected' : 'all';
      const fp = useSelected ? selectedFootprint! : allFootprint;
      setTargetSource(src);
      setRoofCfg((prev) => ({
        ...prev,
        widthMm: fp.widthMm,
        depthMm: fp.depthMm,
        centerXMm: fp.centerXMm,
        centerZMm: fp.centerZMm,
        baseYMm: fp.baseYMm,
        ridgeAxis: fp.suggestedRidgeAxis,
        rafterMaterial: fp.dominantFrameMaterial,
        gableMaterial: fp.dominantPanelMaterial,
      }));
    } else {
      setModalMode('full_template');
      setTargetSource('custom');
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyFootprintSource = (source: RoofTargetSource) => {
    setTargetSource(source);
    const fp =
      source === 'selected'
        ? selectedFootprint
        : source === 'all'
          ? allFootprint
          : null;
    if (fp) {
      setRoofCfg((prev) => ({
        ...prev,
        widthMm: fp.widthMm,
        depthMm: fp.depthMm,
        centerXMm: fp.centerXMm,
        centerZMm: fp.centerZMm,
        baseYMm: fp.baseYMm,
        ridgeAxis: fp.suggestedRidgeAxis,
        rafterMaterial: fp.dominantFrameMaterial,
        gableMaterial: fp.dominantPanelMaterial,
      }));
    }
  };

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

  const activeFootprint =
    targetSource === 'selected'
      ? selectedFootprint
      : targetSource === 'all'
        ? allFootprint
        : null;

  const roofSummary = useMemo(() => {
    const pitchRad = (Math.max(5, Math.min(55, roofCfg.pitchDeg)) * Math.PI) / 180;
    const gableSpan = roofCfg.ridgeAxis === 'z' ? roofCfg.widthMm : roofCfg.depthMm;
    const gableRun = roofCfg.ridgeAxis === 'z' ? roofCfg.depthMm : roofCfg.widthMm;
    const shedRun =
      roofCfg.shedSlopeDir === 'left' || roofCfg.shedSlopeDir === 'right'
        ? roofCfg.widthMm
        : roofCfg.depthMm;
    const shedSpan =
      roofCfg.shedSlopeDir === 'left' || roofCfg.shedSlopeDir === 'right'
        ? roofCfg.depthMm
        : roofCfg.widthMm;

    const riseMm =
      roofCfg.roofType === 'gable'
        ? Math.round((gableSpan / 2) * Math.tan(pitchRad))
        : roofCfg.roofType === 'shed'
          ? Math.round(shedRun * Math.tan(pitchRad))
          : 0;

    const slopeLenMm =
      roofCfg.roofType === 'gable'
        ? Math.round((gableSpan / 2 + roofCfg.overhangEaveMm) / Math.cos(pitchRad))
        : roofCfg.roofType === 'shed'
          ? Math.round((shedRun + roofCfg.overhangEaveMm * 2) / Math.cos(pitchRad))
          : Math.round(roofCfg.widthMm + roofCfg.overhangEaveMm * 2);

    const outerW =
      roofCfg.roofType === 'gable'
        ? Math.round(
            roofCfg.ridgeAxis === 'z'
              ? gableSpan + roofCfg.overhangEaveMm * 2
              : gableRun + roofCfg.overhangGableMm * 2
          )
        : roofCfg.roofType === 'shed'
          ? Math.round(
              roofCfg.shedSlopeDir === 'left' || roofCfg.shedSlopeDir === 'right'
                ? shedRun + roofCfg.overhangEaveMm * 2
                : shedSpan + roofCfg.overhangGableMm * 2
            )
          : Math.round(roofCfg.widthMm + roofCfg.overhangEaveMm * 2);

    const outerD =
      roofCfg.roofType === 'gable'
        ? Math.round(
            roofCfg.ridgeAxis === 'z'
              ? gableRun + roofCfg.overhangGableMm * 2
              : gableSpan + roofCfg.overhangEaveMm * 2
          )
        : roofCfg.roofType === 'shed'
          ? Math.round(
              roofCfg.shedSlopeDir === 'left' || roofCfg.shedSlopeDir === 'right'
                ? shedSpan + roofCfg.overhangGableMm * 2
                : shedRun + roofCfg.overhangEaveMm * 2
            )
          : Math.round(roofCfg.depthMm + roofCfg.overhangGableMm * 2);

    const roofStackH =
      (roofCfg.includeRafters ? roofCfg.rafterHeightMm : 0) +
      (roofCfg.includeDeck ? roofCfg.deckThicknessMm : 0);
    const cosPitch = roofCfg.roofType === 'flat' ? 1 : Math.cos(pitchRad);
    const bm =
      roofCfg.roofType === 'gable' && roofCfg.includeRafters
        ? computeBirdsmouthMetrics(
            roofCfg.pitchDeg,
            gableSpan / 2,
            roofCfg.rafterHeightMm,
            roofCfg.includeBirdsmouth ?? true
          )
        : { seatW: 0, seatDrop: 0 };
    const capExtra =
      roofCfg.roofType === 'gable' && roofCfg.includeDeck && roofCfg.includeRidgeCap
        ? 6 / cosPitch
        : 0;
    const topYMm = Math.round(
      roofCfg.baseYMm + riseMm - bm.seatDrop + roofStackH / cosPitch + capExtra
    );
    const eaveDropYMm =
      roofCfg.roofType === 'flat'
        ? Math.round(roofCfg.baseYMm)
        : Math.round(roofCfg.baseYMm - bm.seatDrop - roofCfg.overhangEaveMm * Math.tan(pitchRad));
    const lowEaveWarning =
      roofCfg.roofType !== 'flat' &&
      (eaveDropYMm < roofCfg.baseYMm - 220 || (roofCfg.baseYMm >= 500 && eaveDropYMm < 420));

    return {
      riseMm,
      slopeLenMm,
      outerW,
      outerD,
      topYMm,
      eaveDropYMm,
      lowEaveWarning,
      gableSpan,
      shedRun,
    };
  }, [roofCfg]);

  const previewSummary = useMemo(() => {
    const pitchRad = (Math.max(0, Math.min(55, cfg.roofPitchDeg)) * Math.PI) / 180;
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

  const updateRoof = <K extends keyof StandaloneRoofConfig>(
    key: K,
    value: StandaloneRoofConfig[K]
  ) => {
    setRoofCfg((prev) => ({ ...prev, [key]: value }));
  };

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

  const canInsertRoof =
    roofCfg.includeRafters ||
    roofCfg.includeDeck ||
    (roofCfg.roofType === 'gable' && roofCfg.includeGables);

  const handleInsert = () => {
    if (modalMode === 'roof_only') {
      if (!canInsertRoof) return;
      const built = buildStandaloneRoof(roofCfg);
      const typeLabel =
        roofCfg.roofType === 'gable'
          ? 'Dach dwuspadowy'
          : roofCfg.roofType === 'shed'
            ? 'Dach jednospadowy'
            : 'Dach płaski';
      onInsertStructure(
        built.parts,
        built.fasteners,
        `${typeLabel} ${roofSummary.outerW}×${roofSummary.outerD} mm (${built.parts.length} elem.)`,
        built.groupId
          ? { groupId: built.groupId, roofConfig: structuredClone(roofCfg) }
          : undefined
      );
      onClose();
      return;
    }

    const built = buildTimberStructure(cfg, 0, 0);
    onInsertStructure(
      built.parts,
      built.fasteners,
      `${cfg.name} (${built.parts.length} elem.)`,
      { groupId: built.groupId, timberConfig: structuredClone(cfg) }
    );
    onClose();
  };

  // --- SVG Preview for Mode 1: Standalone Roof sitting on user's existing structure ---
  const rSvgW = 320;
  const rSvgH = 210;
  const wallBodyH = Math.max(180, Math.min(1800, roofCfg.baseYMm));
  const previewSpan =
    roofCfg.roofType === 'gable'
      ? roofSummary.gableSpan
      : roofCfg.roofType === 'shed'
        ? roofSummary.shedRun
        : roofCfg.widthMm;
  const previewSpanWithEaves = previewSpan + roofCfg.overhangEaveMm * 2;
  const rTotalH = wallBodyH + roofSummary.riseMm + 90;
  const rScale = Math.min(
    225 / Math.max(300, previewSpanWithEaves),
    140 / Math.max(300, rTotalH)
  );
  const rBaseY = 180;
  const rCx = rSvgW / 2;
  const rSpanPx = previewSpan * rScale;
  const rWallPx = Math.max(32, wallBodyH * rScale);
  const rRisePx = roofSummary.riseMm * rScale;
  const rOverPx = roofCfg.overhangEaveMm * rScale;
  const rWallTopY = rBaseY - rWallPx;
  const rLeftX = rCx - rSpanPx / 2;
  const rRightX = rCx + rSpanPx / 2;
  const rPitchRad = (Math.max(5, Math.min(55, roofCfg.pitchDeg)) * Math.PI) / 180;

  // --- SVG Preview for Mode 2: Full Template Structure ---
  const svgW = 320;
  const svgH = 210;
  const scale = Math.min(
    220 / Math.max(400, previewSummary.roofSpanW),
    140 / Math.max(400, previewSummary.totalHeightMm)
  );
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
        {/* Header with Mode Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 px-4 sm:px-5 py-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-400 shrink-0">
              {modalMode === 'roof_only' ? (
                <Triangle className="h-4.5 w-4.5" />
              ) : (
                <Home className="h-4.5 w-4.5" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-white truncate">
                {modalMode === 'roof_only'
                  ? 'Projektowanie dachu na Twoją konstrukcję'
                  : 'Gotowe konstrukcje ciesielskie (szablony)'}
              </h2>
              <p className="text-xs text-zinc-400 truncate">
                {modalMode === 'roof_only'
                  ? 'Wstawia sam dach (krokwie, kalenicę, szczyty i poszycie) dopasowany dokładnie do Twoich ścian'
                  : 'Kompletna buda, wiata lub ściana szkieletowa od zera — ze ścianami i dachem'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-zinc-900 p-1 border border-zinc-800">
              <button
                type="button"
                onClick={() => setModalMode('roof_only')}
                className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  modalMode === 'roof_only'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                Sam dach na mój projekt
              </button>
              <button
                type="button"
                onClick={() => setModalMode('full_template')}
                className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  modalMode === 'full_template'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                Gotowe szablony
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-400 hover:bg-zinc-800 hover:text-white cursor-pointer shrink-0"
              aria-label="Zamknij kreator dachu"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto cad-scroll p-4 sm:p-5 space-y-4">
          {modalMode === 'roof_only' ? (
            <>
              {/* Target Footprint Detection Bar */}
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/8 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-emerald-300">
                    {activeFootprint
                      ? targetSource === 'selected'
                        ? `Dopasowano do zaznaczonych elementów (${activeFootprint.partCount} elem.)`
                        : `Dopasowano automatycznie do Twojego projektu (${activeFootprint.partCount} elem.)`
                      : 'Własne wymiary dachu (niezależnie od projektu)'}
                  </div>
                  <div className="text-[11px] text-zinc-300 font-mono-num">
                    Podstawa: {Math.round(roofCfg.widthMm)} × {Math.round(roofCfg.depthMm)} mm · poziom oparcia Y ={' '}
                    {Math.round(roofCfg.baseYMm)} mm · środek ({Math.round(roofCfg.centerXMm)},{' '}
                    {Math.round(roofCfg.centerZMm)})
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedFootprint && (
                    <button
                      type="button"
                      onClick={() => applyFootprintSource('selected')}
                      className={`min-h-[32px] rounded-lg border px-2.5 text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                        targetSource === 'selected'
                          ? 'border-emerald-400 bg-emerald-500/25 text-emerald-100'
                          : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:text-white'
                      }`}
                    >
                      Zaznaczone ({selectedFootprint.partCount})
                    </button>
                  )}
                  {allFootprint && (
                    <button
                      type="button"
                      onClick={() => applyFootprintSource('all')}
                      className={`min-h-[32px] rounded-lg border px-2.5 text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                        targetSource === 'all'
                          ? 'border-emerald-400 bg-emerald-500/25 text-emerald-100'
                          : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:text-white'
                      }`}
                    >
                      Cały projekt ({allFootprint.partCount})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => applyFootprintSource('custom')}
                    className={`min-h-[32px] rounded-lg border px-2.5 text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                      targetSource === 'custom'
                        ? 'border-sky-400 bg-sky-500/25 text-sky-100'
                        : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:text-white'
                    }`}
                  >
                    Własne wymiary
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Left: Live Roof-on-Your-Model Elevation Preview + Base Dimensions */}
                <div className="lg:col-span-5 space-y-3">
                  <div className="rounded-xl border border-zinc-800 bg-[#0F1115] p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-zinc-200">
                        Podgląd dachu na konstrukcji
                      </span>
                      <span className="font-mono-num text-amber-300">
                        Szczyt Y = {roofSummary.topYMm} mm
                      </span>
                    </div>
                    <svg
                      viewBox={`0 0 ${rSvgW} ${rSvgH}`}
                      className="w-full h-auto rounded-lg border border-zinc-800/90 bg-[#171A21]"
                    >
                      {/* Floor line */}
                      <line
                        x1={16}
                        y1={rBaseY}
                        x2={rSvgW - 16}
                        y2={rBaseY}
                        stroke="#3F3F46"
                        strokeWidth={1.5}
                      />

                      {/* User's existing structure outline (never modified!) */}
                      <rect
                        x={rLeftX}
                        y={rWallTopY}
                        width={rSpanPx}
                        height={rWallPx}
                        fill="#27272A"
                        fillOpacity={0.5}
                        stroke="#71717A"
                        strokeDasharray="4 3"
                        strokeWidth={1.2}
                      />
                      <text
                        x={rCx}
                        y={rWallTopY + rWallPx / 2 + 4}
                        textAnchor="middle"
                        fill="#A1A1AA"
                        fontSize="10"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        Twoja konstrukcja
                      </text>

                      {/* New standalone roof on top */}
                      {roofCfg.roofType === 'gable' && (
                        <>
                          {roofCfg.includeGables && (
                            <polygon
                              points={`${rLeftX},${rWallTopY} ${rCx},${rWallTopY - rRisePx} ${rRightX},${rWallTopY}`}
                              fill="#D97706"
                              fillOpacity={0.28}
                              stroke="#F59E0B"
                              strokeWidth={1.2}
                            />
                          )}
                          <polyline
                            points={`${rLeftX - rOverPx},${rWallTopY + rOverPx * Math.tan(rPitchRad)} ${rCx},${rWallTopY - rRisePx - 3} ${rRightX + rOverPx},${rWallTopY + rOverPx * Math.tan(rPitchRad)}`}
                            fill="none"
                            stroke="#F97316"
                            strokeWidth={roofCfg.includeDeck ? 4.5 : 2.5}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </>
                      )}
                      {roofCfg.roofType === 'shed' && (
                        <line
                          x1={rLeftX - rOverPx}
                          y1={rWallTopY + rOverPx * Math.tan(rPitchRad) - 2}
                          x2={rRightX + rOverPx}
                          y2={rWallTopY - rRisePx - rOverPx * Math.tan(rPitchRad) - 2}
                          stroke="#F97316"
                          strokeWidth={roofCfg.includeDeck ? 5 : 3}
                          strokeLinecap="round"
                        />
                      )}
                      {roofCfg.roofType === 'flat' && (
                        <rect
                          x={rLeftX - rOverPx}
                          y={rWallTopY - 8}
                          width={rSpanPx + rOverPx * 2}
                          height={8}
                          fill="#EA580C"
                          fillOpacity={0.55}
                          stroke="#F97316"
                          strokeWidth={1.5}
                        />
                      )}

                      <text
                        x={rCx}
                        y={rBaseY + 18}
                        textAnchor="middle"
                        fill="#A1A1AA"
                        fontSize="10.5"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        Dach zewn.: {roofSummary.outerW} × {roofSummary.outerD} mm
                      </text>
                      <text
                        x={rCx}
                        y={16}
                        textAnchor="middle"
                        fill="#FBBF24"
                        fontSize="10"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {roofCfg.roofType === 'flat'
                          ? `Dach płaski · oparcie Y=${Math.round(roofCfg.baseYMm)} mm`
                          : `Kąt ${roofCfg.pitchDeg}° · kalenica +${roofSummary.riseMm} mm · połać ${roofSummary.slopeLenMm} mm`}
                      </text>
                    </svg>

                    <div className="grid grid-cols-4 gap-1.5 pt-1 text-center text-[11px] font-mono-num">
                      <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 py-1.5 px-1">
                        <div className="text-[10px] text-zinc-500">Kalenica</div>
                        <div className="text-amber-300 font-semibold">+{roofSummary.riseMm} mm</div>
                      </div>
                      <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 py-1.5 px-1">
                        <div className="text-[10px] text-zinc-500">Dł. połaci</div>
                        <div className="text-zinc-200 font-semibold">{roofSummary.slopeLenMm} mm</div>
                      </div>
                      <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 py-1.5 px-1">
                        <div className="text-[10px] text-zinc-500">Okap</div>
                        <div className="text-sky-300 font-semibold">
                          {roofCfg.overhangEaveMm}/{roofCfg.overhangGableMm}
                        </div>
                      </div>
                      <div
                        className={`rounded-lg border py-1.5 px-1 ${
                          roofSummary.lowEaveWarning
                            ? 'border-amber-500/60 bg-amber-500/10'
                            : 'border-zinc-800 bg-zinc-900/70'
                        }`}
                        title="Rzędna dolnej krawędzi okapu nad podłogą (Y)"
                      >
                        <div className="text-[10px] text-zinc-500">Prześwit Y</div>
                        <div
                          className={`font-semibold ${
                            roofSummary.lowEaveWarning ? 'text-amber-300' : 'text-emerald-300'
                          }`}
                        >
                          {roofSummary.eaveDropYMm} mm
                        </div>
                      </div>
                    </div>
                    {roofSummary.lowEaveWarning && (
                      <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[10.5px] text-amber-200 leading-snug">
                        Uwaga: okap schodzi nisko (Y = {roofSummary.eaveDropYMm} mm) — sprawdź prześwit nad wejściem lub zmniejsz wysunięcie okapu.
                      </div>
                    )}
                  </div>

                  {/* Base footprint & elevation fine-tuning */}
                  <div className="rounded-xl border border-zinc-800 bg-zinc-900/55 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-zinc-200">
                        Podstawa i poziom oparcia dachu [mm]
                      </span>
                      {activeFootprint && (
                        <button
                          type="button"
                          onClick={() => applyFootprintSource(targetSource)}
                          className="flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-[10px] font-medium text-zinc-300 hover:text-white cursor-pointer"
                          title="Przywróć wymiary zmierzone z Twojej konstrukcji"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Resetuj z modelu</span>
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <label>
                        <span className="text-[10px] text-zinc-400">Szer. bazy (X)</span>
                        <NumericInput
                          min={120}
                          max={8000}
                          step={10}
                          value={roofCfg.widthMm}
                          onChange={(v) => updateRoof('widthMm', v)}
                          className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs font-mono-num text-white"
                        />
                      </label>
                      <label>
                        <span className="text-[10px] text-zinc-400">Gł. bazy (Z)</span>
                        <NumericInput
                          min={120}
                          max={8000}
                          step={10}
                          value={roofCfg.depthMm}
                          onChange={(v) => updateRoof('depthMm', v)}
                          className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs font-mono-num text-white"
                        />
                      </label>
                      <label>
                        <span className="text-[10px] text-zinc-400">Poziom Y (góra)</span>
                        <NumericInput
                          min={0}
                          max={5000}
                          step={10}
                          value={roofCfg.baseYMm}
                          onChange={(v) => updateRoof('baseYMm', v)}
                          className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs font-mono-num text-white"
                        />
                      </label>
                    </div>
                  </div>
                </div>

                {/* Right: Roof Type, Direction, Pitch/Overhang, Rafters, Deck, Gables */}
                <div className="lg:col-span-7 space-y-3.5">
                  {/* Roof Type & Orientation */}
                  <div className="rounded-xl border border-zinc-800 bg-zinc-900/55 p-3.5 space-y-3">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                      <Triangle className="h-3.5 w-3.5 text-amber-400" />
                      <span>Kształt, kierunek i nachylenie dachu</span>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'gable', label: 'Dwuspadowy' },
                          { id: 'shed', label: 'Jednospadowy' },
                          { id: 'flat', label: 'Płaski' },
                        ] as Array<{ id: StandaloneRoofType; label: string }>
                      ).map((rt) => (
                        <button
                          key={rt.id}
                          type="button"
                          onClick={() => updateRoof('roofType', rt.id)}
                          className={`min-h-[36px] rounded-lg border text-xs font-semibold cursor-pointer ${
                            roofCfg.roofType === rt.id
                              ? 'border-amber-500 bg-amber-500/18 text-amber-200'
                              : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white'
                          }`}
                        >
                          {rt.label}
                        </button>
                      ))}
                    </div>

                    {roofCfg.roofType === 'gable' && (
                      <div>
                        <span className="text-[10px] text-zinc-400 block mb-1">
                          Kierunek kalenicy (szczytu)
                        </span>
                        <div className="grid grid-cols-2 gap-1.5">
                          {(
                            [
                              { id: 'z', label: 'Kalenica przód–tył (spadki lewo/prawo)' },
                              { id: 'x', label: 'Kalenica lewo–prawo (spadki przód/tył)' },
                            ] as Array<{ id: RoofRidgeAxis; label: string }>
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => updateRoof('ridgeAxis', opt.id)}
                              className={`min-h-[34px] rounded-lg border px-2 text-[11px] font-medium cursor-pointer ${
                                roofCfg.ridgeAxis === opt.id
                                  ? 'border-sky-400 bg-sky-500/18 text-sky-200 font-semibold'
                                  : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {roofCfg.roofType === 'shed' && (
                      <div>
                        <span className="text-[10px] text-zinc-400 block mb-1">
                          Kierunek spadku wody (niższa krawędź oparta na ścianie)
                        </span>
                        <div className="grid grid-cols-4 gap-1.5">
                          {(
                            [
                              { id: 'back', label: 'Do tyłu (-Z)' },
                              { id: 'front', label: 'Do przodu (+Z)' },
                              { id: 'left', label: 'W lewo (-X)' },
                              { id: 'right', label: 'W prawo (+X)' },
                            ] as Array<{ id: ShedSlopeDirection; label: string }>
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => updateRoof('shedSlopeDir', opt.id)}
                              className={`min-h-[32px] rounded-lg border px-1.5 text-[11px] font-medium cursor-pointer ${
                                roofCfg.shedSlopeDir === opt.id
                                  ? 'border-sky-400 bg-sky-500/18 text-sky-200 font-semibold'
                                  : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-2">
                      {roofCfg.roofType !== 'flat' && (
                        <label>
                          <span className="text-[10px] text-zinc-400">Kąt dachu [°]</span>
                          <NumericInput
                            min={5}
                            max={55}
                            step={1}
                            value={roofCfg.pitchDeg}
                            onChange={(v) => updateRoof('pitchDeg', v)}
                            className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs font-mono-num text-white"
                          />
                        </label>
                      )}
                      <label>
                        <span className="text-[10px] text-zinc-400">Okap po spadku [mm]</span>
                        <NumericInput
                          min={0}
                          max={600}
                          step={20}
                          value={roofCfg.overhangEaveMm}
                          onChange={(v) => updateRoof('overhangEaveMm', v)}
                          className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs font-mono-num text-white"
                        />
                      </label>
                      <label>
                        <span className="text-[10px] text-zinc-400">Okap szczytowy [mm]</span>
                        <NumericInput
                          min={0}
                          max={600}
                          step={20}
                          value={roofCfg.overhangGableMm}
                          onChange={(v) => updateRoof('overhangGableMm', v)}
                          className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs font-mono-num text-white"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Roof Layers: Rafters, Deck, Gables */}
                  <div className="rounded-xl border border-zinc-800 bg-zinc-900/55 p-3.5 space-y-3">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                      <Layers className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Warstwy dachu do wygenerowania</span>
                    </div>

                    {/* 1. Rafters */}
                    <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-2.5 space-y-2">
                      <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-zinc-100">
                        <input
                          type="checkbox"
                          checked={roofCfg.includeRafters}
                          onChange={(e) => updateRoof('includeRafters', e.target.checked)}
                          className="h-4 w-4 accent-amber-500"
                        />
                        <span>
                          {roofCfg.roofType === 'gable'
                            ? 'Krokwie i belka kalenicowa (więźba)'
                            : 'Krokwie / belki nośne dachu'}
                        </span>
                      </label>
                      {roofCfg.includeRafters && (
                        <div className="space-y-2 pt-1">
                          <div className="flex flex-wrap items-center gap-1">
                            {RAFTER_PRESETS.map((rp) => {
                              const active =
                                roofCfg.rafterWidthMm === rp.w &&
                                roofCfg.rafterHeightMm === rp.h;
                              return (
                                <button
                                  key={rp.label}
                                  type="button"
                                  onClick={() => {
                                    updateRoof('rafterWidthMm', rp.w);
                                    updateRoof('rafterHeightMm', rp.h);
                                  }}
                                  className={`min-h-[28px] rounded-md px-2 text-[11px] font-mono-num cursor-pointer ${
                                    active
                                      ? 'bg-amber-500 text-zinc-950 font-semibold'
                                      : 'border border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-amber-500/50'
                                  }`}
                                >
                                  {rp.label}
                                </button>
                              );
                            })}
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            <label>
                              <span className="text-[10px] text-zinc-400">Rozstaw [mm]</span>
                              <NumericInput
                                min={150}
                                max={1200}
                                step={50}
                                value={roofCfg.rafterSpacingMm}
                                onChange={(v) => updateRoof('rafterSpacingMm', v)}
                                className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs font-mono-num text-white"
                              />
                            </label>
                            <label className="col-span-2">
                              <span className="text-[10px] text-zinc-400">Materiał krokwi</span>
                              <select
                                value={roofCfg.rafterMaterial}
                                onChange={(e) =>
                                  updateRoof('rafterMaterial', e.target.value as MaterialId)
                                }
                                className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-white"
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
                      )}
                    </div>

                    {/* 2. Roof Deck / Sheathing */}
                    <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-2.5 space-y-2">
                      <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-zinc-100">
                        <input
                          type="checkbox"
                          checked={roofCfg.includeDeck}
                          onChange={(e) => updateRoof('includeDeck', e.target.checked)}
                          className="h-4 w-4 accent-amber-500"
                        />
                        <span>Poszycie / pokrycie połaci dachu</span>
                      </label>
                      {roofCfg.includeDeck && (
                        <div className="grid grid-cols-3 gap-2 pt-1">
                          <label className="col-span-2">
                            <span className="text-[10px] text-zinc-400">Materiał pokrycia</span>
                            <select
                              value={roofCfg.deckMaterial}
                              onChange={(e) =>
                                updateRoof('deckMaterial', e.target.value as MaterialId)
                              }
                              className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-white"
                            >
                              {roofMaterials.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label>
                            <span className="text-[10px] text-zinc-400">Grubość [mm]</span>
                            <NumericInput
                              min={6}
                              max={50}
                              step={2}
                              value={roofCfg.deckThicknessMm}
                              onChange={(v) => updateRoof('deckThicknessMm', v)}
                              className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs font-mono-num text-white"
                            />
                          </label>
                        </div>
                      )}
                    </div>

                    {/* 3. Gables / Shed Side Wedges (Gable & Shed roofs) */}
                    {(roofCfg.roofType === 'gable' || roofCfg.roofType === 'shed') && (
                      <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-2.5 space-y-2">
                        <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-zinc-100">
                          <input
                            type="checkbox"
                            checked={roofCfg.includeGables}
                            onChange={(e) => updateRoof('includeGables', e.target.checked)}
                            className="h-4 w-4 accent-amber-500"
                          />
                          <span>
                            {roofCfg.roofType === 'gable'
                              ? 'Szczyty trójkątne (zamknięcie przodu i tyłu pod dachem)'
                              : 'Ścianki boczne (kliny) i nadstawka pod spadek dachu'}
                          </span>
                        </label>
                        {roofCfg.includeGables && (
                          <div className="grid grid-cols-3 gap-2 pt-1">
                            <label className="col-span-2">
                              <span className="text-[10px] text-zinc-400">
                                {roofCfg.roofType === 'gable' ? 'Materiał szczytów' : 'Materiał ścianek pod dachem'}
                              </span>
                              <select
                                value={roofCfg.gableMaterial}
                                onChange={(e) =>
                                  updateRoof('gableMaterial', e.target.value as MaterialId)
                                }
                                className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-white"
                              >
                                {claddingMaterials.map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.name}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label>
                              <span className="text-[10px] text-zinc-400">Grubość [mm]</span>
                              <NumericInput
                                min={8}
                                max={50}
                                step={2}
                                value={roofCfg.gableThicknessMm}
                                onChange={(v) => updateRoof('gableThicknessMm', v)}
                                className="mt-0.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs font-mono-num text-white"
                              />
                            </label>
                          </div>
                        )}
                      </div>
                    )}

                    {/* 4. Carpentry sealing & finishing options */}
                    {roofCfg.roofType === 'gable' && roofCfg.includeRafters && (
                      <label className="flex items-center gap-2 cursor-pointer text-xs text-zinc-200 pt-0.5">
                        <input
                          type="checkbox"
                          checked={roofCfg.includeBirdsmouth ?? true}
                          onChange={(e) => updateRoof('includeBirdsmouth', e.target.checked)}
                          className="h-4 w-4 accent-amber-500"
                        />
                        <span>Zacios krokwiowy na murłacie (płaskie oparcie na ścianie)</span>
                      </label>
                    )}

                    {(roofCfg.roofType === 'gable' || roofCfg.roofType === 'shed') &&
                      roofCfg.includeRafters && (
                        <>
                          <label className="flex items-center gap-2 cursor-pointer text-xs text-zinc-200 pt-0.5">
                            <input
                              type="checkbox"
                              checked={roofCfg.includeEaveBlocking ?? true}
                              onChange={(e) => updateRoof('includeEaveBlocking', e.target.checked)}
                              className="h-4 w-4 accent-amber-500"
                            />
                            <span>Zaślepki międzykrokwiowe nad ścianami (szczelne zamknięcie)</span>
                          </label>
                          <label className="flex items-center gap-2 cursor-pointer text-xs text-zinc-200 pt-0.5">
                            <input
                              type="checkbox"
                              checked={roofCfg.includeFascia ?? true}
                              onChange={(e) => updateRoof('includeFascia', e.target.checked)}
                              className="h-4 w-4 accent-amber-500"
                            />
                            <span>Deski czołowe okapu (zamknięcie końcówek krokwi)</span>
                          </label>
                        </>
                      )}

                    {roofCfg.roofType === 'gable' && roofCfg.includeRafters && (
                      <label className="flex items-center gap-2 cursor-pointer text-xs text-zinc-200 pt-0.5">
                        <input
                          type="checkbox"
                          checked={roofCfg.includeCollarTies ?? roofSummary.gableSpan >= 1600}
                          onChange={(e) => updateRoof('includeCollarTies', e.target.checked)}
                          className="h-4 w-4 accent-amber-500"
                        />
                        <span>Jętki dachowe (poziome stężenie krokwi przy rozpiętości ≥110 cm)</span>
                      </label>
                    )}

                    {roofCfg.includeDeck && roofCfg.deckMaterial !== 'roof_shingle' && (
                      <label className="flex items-center gap-2 cursor-pointer text-xs text-zinc-200 pt-0.5">
                        <input
                          type="checkbox"
                          checked={Boolean(roofCfg.includeRoofCovering)}
                          onChange={(e) => updateRoof('includeRoofCovering', e.target.checked)}
                          className="h-4 w-4 accent-amber-500"
                        />
                        <span>Warstwa pokrycia: gont bitumiczny 4 mm (na poszyciu nośnym)</span>
                      </label>
                    )}

                    {roofCfg.roofType === 'gable' && roofCfg.includeDeck && (
                      <label className="flex items-center gap-2 cursor-pointer text-xs text-zinc-200 pt-0.5">
                        <input
                          type="checkbox"
                          checked={Boolean(roofCfg.includeRidgeCap)}
                          onChange={(e) => updateRoof('includeRidgeCap', e.target.checked)}
                          className="h-4 w-4 accent-amber-500"
                        />
                        <span>Gąsior / obróbka kalenicy (uszczelnienie styku połaci)</span>
                      </label>
                    )}

                    <label className="flex items-center gap-2 cursor-pointer text-xs text-zinc-200 pt-0.5">
                      <input
                        type="checkbox"
                        checked={Boolean(roofCfg.autoFasteners)}
                        onChange={(e) => updateRoof('autoFasteners', e.target.checked)}
                        className="h-4 w-4 accent-amber-500"
                      />
                      <span>Automatyczne wkręty i złącza ciesielskie dachu</span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer text-xs text-zinc-200 pt-0.5">
                      <input
                        type="checkbox"
                        checked={roofCfg.groupRoof}
                        onChange={(e) => updateRoof('groupRoof', e.target.checked)}
                        className="h-4 w-4 accent-amber-500"
                      />
                      <span>Zgrupuj wszystkie elementy dachu razem (łatwe przesuwanie/ukrywanie)</span>
                    </label>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <>
              {/* FULL TEMPLATE MODE (existing templates preserved 100%) */}
              <div className="space-y-2">
                <div className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wide">
                  Gotowe szablony konstrukcji (cała budowla od zera)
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
                      <line x1={16} y1={baseLineY} x2={svgW - 16} y2={baseLineY} stroke="#3F3F46" strokeWidth={1.5} />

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

                      <rect x={leftX} y={wallTopY} width={postPx} height={hPx} fill="#D97706" fillOpacity={0.8} />
                      <rect x={rightX - postPx} y={wallTopY} width={postPx} height={hPx} fill="#D97706" fillOpacity={0.8} />
                      <rect x={leftX} y={wallTopY} width={wPx} height={postPx} fill="#F59E0B" fillOpacity={0.85} />
                      <rect x={leftX} y={baseLineY - floorPx - postPx} width={wPx} height={postPx} fill="#F59E0B" fillOpacity={0.85} />

                      {archPath && (
                        <path
                          d={archPath}
                          fill="#0B0D12"
                          stroke="#38BDF8"
                          strokeWidth={1.5}
                        />
                      )}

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
                          <span className="text-[10px] text-zinc-400">Poszycie nośne dachu</span>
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
                    {cfg.roofType !== 'none' && (
                      <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-1 text-xs">
                        {cfg.roofMaterial !== 'roof_shingle' && (
                          <label className="flex items-center gap-2 cursor-pointer text-zinc-200">
                            <input
                              type="checkbox"
                              checked={cfg.roofCovering === 'roof_shingle'}
                              onChange={(e) =>
                                update('roofCovering', e.target.checked ? 'roof_shingle' : 'none')
                              }
                              className="h-4 w-4 accent-amber-500"
                            />
                            <span>Pokrycie wierzchnie: gont bitumiczny 4 mm</span>
                          </label>
                        )}
                        {cfg.roofType === 'gable' && (
                          <label className="flex items-center gap-2 cursor-pointer text-zinc-200">
                            <input
                              type="checkbox"
                              checked={cfg.addCollarTies ?? cfg.widthMm >= 1500}
                              onChange={(e) => update('addCollarTies', e.target.checked)}
                              className="h-4 w-4 accent-amber-500"
                            />
                            <span>Jętki dachowe (≥110 cm)</span>
                          </label>
                        )}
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
                        <span>Podłoga OSB 18 mm</span>
                      </label>
                      {cfg.addFloor && (
                        <label className="flex items-center gap-2 cursor-pointer text-zinc-200">
                          <input
                            type="checkbox"
                            checked={cfg.addFloorJoists ?? true}
                            onChange={(e) => update('addFloorJoists', e.target.checked)}
                            className="h-4 w-4 accent-amber-500"
                          />
                          <span>Legary modrzewiowe (dylatacja od gruntu)</span>
                        </label>
                      )}
                      {!cfg.addFloor && (
                        <label className="flex items-center gap-2 cursor-pointer text-zinc-200">
                          <input
                            type="checkbox"
                            checked={Boolean(cfg.addPostAnchors)}
                            onChange={(e) => update('addPostAnchors', e.target.checked)}
                            className="h-4 w-4 accent-amber-500"
                          />
                          <span>Kotwy słupowe H (ocynk)</span>
                        </label>
                      )}
                      <label className="flex items-center gap-2 cursor-pointer text-zinc-200">
                        <input
                          type="checkbox"
                          checked={Boolean(cfg.addKneeBraces)}
                          onChange={(e) => update('addKneeBraces', e.target.checked)}
                          className="h-4 w-4 accent-amber-500"
                        />
                        <span>Miecze / zastrzały wiatrowe 45°</span>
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
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 px-4 sm:px-5 py-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] shrink-0">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <Sparkles className="h-3.5 w-3.5 text-amber-400 shrink-0" />
            <span>
              {modalMode === 'roof_only'
                ? 'Twoja konstrukcja pozostaje nietknięta — dodany zostanie wyłącznie zaprojektowany dach.'
                : 'Wszystkie kantówki, krokwie i deski trafią automatycznie na rozkrój liniowy 1D.'}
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
              disabled={modalMode === 'roof_only' && !canInsertRoof}
              onClick={handleInsert}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-amber-500 px-5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
            >
              <Check className="h-4 w-4" />
              <span>
                {modalMode === 'roof_only'
                  ? 'Wstaw sam dach na konstrukcję'
                  : 'Wstaw gotową konstrukcję 3D'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
