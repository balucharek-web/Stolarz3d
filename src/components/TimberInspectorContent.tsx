import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  Hammer,
  Home,
  Layers,
  Palette,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Triangle,
} from 'lucide-react';
import {
  MATERIAL_CATALOG,
  MaterialId,
  RoofRidgeAxis,
  ShedSlopeDirection,
  SNOW_ZONE_LABELS,
  SnowLoadZone,
  StandaloneRoofConfig,
  StandaloneRoofType,
  TimberCladdingStyle,
  TimberInsulationType,
  TimberRoofType,
  TimberStructureConfig,
} from '../types/furniture';
import type { TimberDeflectionAudit } from '../engine/carpentry';
import { NumericInput } from './NumericInput';

type TimberTab = 'geometry' | 'roof' | 'materials';

interface TimberInspectorContentProps {
  mode: 'timber' | 'roof';
  groupId: string;
  timberConfig?: TimberStructureConfig | null;
  roofConfig?: StandaloneRoofConfig | null;
  materialsVersion: number;
  swatches: Partial<Record<MaterialId, string>>;
  uiMode: 'simple' | 'expert';
  timberAudits?: TimberDeflectionAudit[];
  onUpdateTimber?: (groupId: string, nextCfg: TimberStructureConfig) => void;
  onUpdateRoof?: (groupId: string, nextCfg: StandaloneRoofConfig) => void;
  onRefitRoofToWalls?: (groupId: string) => void;
  onDuplicateGroup?: () => void;
  onDeleteGroup?: () => void;
  onSwitchToSinglePartMode?: () => void;
}

const TIMBER_ROOF_OPTIONS: Array<{ id: TimberRoofType; label: string }> = [
  { id: 'gable', label: 'Dwuspad' },
  { id: 'shed', label: 'Jednospad' },
  { id: 'flat', label: 'Płaski' },
  { id: 'none', label: 'Brak' },
];

const STANDALONE_ROOF_OPTIONS: Array<{ id: StandaloneRoofType; label: string }> = [
  { id: 'gable', label: 'Dwuspadowy' },
  { id: 'shed', label: 'Jednospadowy' },
  { id: 'flat', label: 'Płaski' },
];

const CLADDING_OPTIONS: Array<{ id: TimberCladdingStyle; label: string }> = [
  { id: 'none', label: 'Szkielet' },
  { id: 'panel', label: 'Płyta' },
  { id: 'horizontal_boards', label: 'Deski poz.' },
  { id: 'vertical_boards', label: 'Deski pion.' },
];

const INSULATION_OPTIONS: Array<{ id: TimberInsulationType; label: string }> = [
  { id: 'none', label: 'Brak' },
  { id: 'styrofoam_eps', label: 'Styropian' },
  { id: 'mineral_wool', label: 'Wełna' },
];

const POST_SIZES = [40, 45, 50, 60, 80, 100, 120];

export const TimberInspectorContent: React.FC<TimberInspectorContentProps> = ({
  mode,
  groupId,
  timberConfig,
  roofConfig,
  materialsVersion,
  swatches,
  uiMode,
  timberAudits = [],
  onUpdateTimber,
  onUpdateRoof,
  onRefitRoofToWalls,
  onDuplicateGroup,
  onDeleteGroup,
  onSwitchToSinglePartMode,
}) => {
  const [tab, setTab] = useState<TimberTab>('geometry');
  const [matTarget, setMatTarget] = useState<'primary' | 'roof' | 'cladding' | 'floor'>('primary');
  const [nameDraft, setNameDraft] = useState(timberConfig?.name ?? groupId);

  useEffect(() => {
    setNameDraft(timberConfig?.name ?? groupId);
  }, [timberConfig?.name, groupId]);

  const catalog = useMemo(() => {
    void materialsVersion;
    return MATERIAL_CATALOG;
  }, [materialsVersion]);

  const patchTimber = (partial: Partial<TimberStructureConfig>) => {
    if (!timberConfig || !onUpdateTimber) return;
    onUpdateTimber(groupId, { ...structuredClone(timberConfig), ...partial });
  };

  const patchRoof = (partial: Partial<StandaloneRoofConfig>) => {
    if (!roofConfig || !onUpdateRoof) return;
    onUpdateRoof(groupId, { ...structuredClone(roofConfig), ...partial });
  };

  const commitName = () => {
    if (!timberConfig) return;
    const trimmed = nameDraft.trim() || timberConfig.name;
    if (trimmed !== timberConfig.name) {
      patchTimber({ name: trimmed });
    }
  };

  const activeMaterialId: MaterialId = (() => {
    if (mode === 'timber' && timberConfig) {
      if (matTarget === 'roof') return timberConfig.roofMaterial;
      if (matTarget === 'cladding') return timberConfig.claddingMaterial;
      if (matTarget === 'floor') return timberConfig.floorMaterial;
      return timberConfig.frameMaterial;
    }
    if (mode === 'roof' && roofConfig) {
      if (matTarget === 'roof') return roofConfig.deckMaterial;
      if (matTarget === 'cladding') return roofConfig.gableMaterial;
      return roofConfig.rafterMaterial;
    }
    return 'pine_timber';
  })();

  const setActiveMaterial = (matId: MaterialId) => {
    if (mode === 'timber') {
      if (matTarget === 'roof') patchTimber({ roofMaterial: matId });
      else if (matTarget === 'cladding') patchTimber({ claddingMaterial: matId });
      else if (matTarget === 'floor') patchTimber({ floorMaterial: matId });
      else patchTimber({ frameMaterial: matId });
    } else {
      if (matTarget === 'roof') patchRoof({ deckMaterial: matId });
      else if (matTarget === 'cladding') patchRoof({ gableMaterial: matId });
      else patchRoof({ rafterMaterial: matId });
    }
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {/* Header Banner */}
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] bg-amber-500/[0.06] px-3.5 py-2">
        <div className="flex items-center gap-2 min-w-0">
          {mode === 'roof' ? (
            <Triangle className="h-4 w-4 text-amber-400 shrink-0" />
          ) : (
            <Hammer className="h-4 w-4 text-amber-400 shrink-0" />
          )}
          <span className="text-[11px] font-semibold text-amber-200 truncate">
            {mode === 'roof' ? 'Dach parametryczny 3D' : 'Konstrukcja drewniana (parametryczna)'}
          </span>
        </div>
        {mode === 'roof' && onRefitRoofToWalls && (
          <button
            type="button"
            onClick={() => onRefitRoofToWalls(groupId)}
            className="flex min-h-[30px] items-center gap-1 rounded-lg bg-amber-500 px-2.5 text-[11px] font-semibold text-zinc-950 hover:bg-amber-400 transition-colors whitespace-nowrap cursor-pointer"
            title="Przelicz wymiary i wysokość dachu pod aktualne ściany poniżej"
          >
            <RefreshCw className="h-3 w-3 shrink-0" />
            <span>Dopasuj do ścian</span>
          </button>
        )}
      </div>

      {/* 3-Tab Switcher */}
      <div className="grid grid-cols-3 gap-1 border-b border-white/[0.08] px-3.5 py-2 shrink-0">
        {(
          [
            { id: 'geometry', label: 'Wymiary', icon: SlidersHorizontal },
            { id: 'roof', label: mode === 'roof' ? 'Więźba' : 'Dach i ściany', icon: Home },
            { id: 'materials', label: 'Materiały', icon: Palette },
          ] as const
        ).map(({ id, label, icon: Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex min-h-[34px] items-center justify-center gap-1 rounded-xl px-1.5 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-amber-500/18 text-amber-300 border border-amber-400/40 font-semibold'
                  : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 border border-transparent'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>

      {/* Body */}
      <div className="cad-scroll flex-1 overflow-y-auto px-4 py-3.5 space-y-4">
        {/* Live Eurocode 5 Structural Engineering Summary */}
        {timberAudits.length > 0 && (() => {
          const beamAudits = timberAudits.filter((a) => a.memberKind !== 'post');
          const postAudits = timberAudits.filter((a) => a.memberKind === 'post');
          const worstBeam = beamAudits.reduce<TimberDeflectionAudit | null>(
            (acc, cur) =>
              !acc ||
              Math.max(cur.bendingUtilizationPct ?? 0, cur.shearUtilizationPct ?? 0, (cur.deflectionMm / Math.max(0.1, cur.limitWarnMm)) * 100) >
                Math.max(acc.bendingUtilizationPct ?? 0, acc.shearUtilizationPct ?? 0, (acc.deflectionMm / Math.max(0.1, acc.limitWarnMm)) * 100)
                ? cur
                : acc,
            null
          );
          const worstPost = postAudits.reduce<TimberDeflectionAudit | null>(
            (acc, cur) =>
              !acc || (cur.bucklingUtilizationPct ?? 0) > (acc.bucklingUtilizationPct ?? 0)
                ? cur
                : acc,
            null
          );
          const thrustAudit = timberAudits.find((a) => a.thrustWarning);
          const hasCritical =
            timberAudits.some((a) => a.status === 'critical') || Boolean(thrustAudit);
          const hasWarning = timberAudits.some((a) => a.status === 'warning');
          const activeZone: SnowLoadZone =
            (mode === 'roof' ? roofConfig?.snowZone : timberConfig?.snowZone) ?? 2;
          return (
            <div
              className={`rounded-xl border px-3 py-2.5 space-y-1.5 text-[11px] ${
                hasCritical
                  ? 'border-red-500/45 bg-red-950/35 text-red-100'
                  : hasWarning
                    ? 'border-amber-500/45 bg-amber-950/30 text-amber-100'
                    : 'border-emerald-500/35 bg-emerald-950/25 text-emerald-100'
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span className="flex items-center gap-1.5">
                  {hasCritical || hasWarning ? (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  )}
                  <span>
                    Eurokod 5 ({hasCritical ? 'PRZEKROCZENIE!' : hasWarning ? 'Uwaga' : 'OK'})
                  </span>
                </span>
                <span className="text-[10px] font-mono-num opacity-85">
                  Strefa {activeZone}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[10px] font-mono-num opacity-90">
                {worstBeam && (
                  <>
                    <span>
                      SGU ugięcie: {worstBeam.deflectionMm}/{worstBeam.limitWarnMm} mm
                    </span>
                    <span>
                      SGN zgin.: {worstBeam.bendingUtilizationPct ?? 0}% · ścin.:{' '}
                      {worstBeam.shearUtilizationPct ?? 0}%
                    </span>
                  </>
                )}
                {worstPost && (
                  <span className="col-span-2">
                    Wyboczenie słupa: {worstPost.bucklingUtilizationPct ?? 0}% (λ=
                    {worstPost.slendernessRatio ?? 0})
                  </span>
                )}
              </div>
              {thrustAudit?.thrustWarning && (
                <div className="rounded-lg border border-red-400/35 bg-red-950/50 px-2 py-1 text-[10px] text-red-200 leading-snug">
                  ⚠ {thrustAudit.thrustWarning}
                </div>
              )}
              {worstBeam && (worstBeam.status !== 'ok' || (worstPost && worstPost.status !== 'ok')) && (
                <div className="text-[10px] leading-snug opacity-90">
                  {worstBeam.status !== 'ok' ? worstBeam.recommendation : worstPost?.recommendation}
                </div>
              )}
            </div>
          );
        })()}

        {mode === 'timber' && timberConfig && tab === 'geometry' && (
          <>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-zinc-400">Nazwa konstrukcji</label>
              <input
                type="text"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                onBlur={commitName}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitName();
                    (e.target as HTMLInputElement).blur();
                  }
                }}
                className="w-full rounded-xl border border-white/[0.1] bg-zinc-900/90 px-3 py-2 text-xs font-medium text-white focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Gabaryty zewnętrzne (mm)
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <span className="text-[10px] text-zinc-400">Szerokość</span>
                  <NumericInput
                    value={timberConfig.widthMm}
                    min={300}
                    max={12000}
                    step={50}
                    ariaLabel="Szerokość konstrukcji"
                    onChange={(v) => patchTimber({ widthMm: v })}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-2 text-center text-xs font-semibold font-mono-num text-white focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] text-zinc-400">Głębokość</span>
                  <NumericInput
                    value={timberConfig.depthMm}
                    min={100}
                    max={12000}
                    step={50}
                    ariaLabel="Głębokość konstrukcji"
                    onChange={(v) => patchTimber({ depthMm: v })}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-2 text-center text-xs font-semibold font-mono-num text-white focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] text-zinc-400">Wys. ściany</span>
                  <NumericInput
                    value={timberConfig.wallHeightMm}
                    min={250}
                    max={5000}
                    step={50}
                    ariaLabel="Wysokość ściany"
                    onChange={(v) => patchTimber({ wallHeightMm: v })}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-2 text-center text-xs font-semibold font-mono-num text-white focus:border-amber-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-zinc-400">Przekrój słupów i kantówek (mm)</span>
              <div className="grid grid-cols-4 gap-1.5">
                {POST_SIZES.map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => patchTimber({ postSizeMm: sz })}
                    className={`min-h-[30px] rounded-lg border text-xs font-mono-num cursor-pointer ${
                      timberConfig.postSizeMm === sz
                        ? 'border-amber-500 bg-amber-500/20 text-amber-200 font-semibold'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    {sz}×{sz}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-white/[0.08] bg-white/[0.02] p-3">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Podstawa i usztywnienia
              </span>
              <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                <span>Podłoga z płyty</span>
                <input
                  type="checkbox"
                  checked={timberConfig.addFloor}
                  onChange={(e) => patchTimber({ addFloor: e.target.checked })}
                  className="h-4 w-4 accent-amber-500"
                />
              </label>
              {timberConfig.addFloor && (
                <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                  <span>Legary modrzewiowe pod podłogą</span>
                  <input
                    type="checkbox"
                    checked={timberConfig.addFloorJoists ?? true}
                    onChange={(e) => patchTimber({ addFloorJoists: e.target.checked })}
                    className="h-4 w-4 accent-amber-500"
                  />
                </label>
              )}
              <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                <span>Miecze / zastrzały 45°</span>
                <input
                  type="checkbox"
                  checked={Boolean(timberConfig.addKneeBraces)}
                  onChange={(e) => patchTimber({ addKneeBraces: e.target.checked })}
                  className="h-4 w-4 accent-amber-500"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                <span>Kotwy słupów H (+30 mm od podłoża)</span>
                <input
                  type="checkbox"
                  checked={Boolean(timberConfig.addPostAnchors)}
                  onChange={(e) => patchTimber({ addPostAnchors: e.target.checked })}
                  className="h-4 w-4 accent-amber-500"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                <span>Kątowniki ciesielskie w narożnikach</span>
                <input
                  type="checkbox"
                  checked={timberConfig.addCornerBrackets}
                  onChange={(e) => patchTimber({ addCornerBrackets: e.target.checked })}
                  className="h-4 w-4 accent-amber-500"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                <span>Wejście łukowe z przodu</span>
                <input
                  type="checkbox"
                  checked={timberConfig.addArchEntrance}
                  onChange={(e) => patchTimber({ addArchEntrance: e.target.checked })}
                  className="h-4 w-4 accent-amber-500"
                />
              </label>
              {timberConfig.addArchEntrance && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="space-y-1">
                    <span className="text-[10px] text-zinc-400">Szer. wejścia</span>
                    <NumericInput
                      value={timberConfig.archWidthMm}
                      min={180}
                      max={Math.max(200, timberConfig.widthMm - 120)}
                      step={20}
                      ariaLabel="Szerokość wejścia łukowego"
                      onChange={(v) => patchTimber({ archWidthMm: v })}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-center text-xs font-mono-num text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <span className="text-[10px] text-zinc-400">Wys. wejścia</span>
                    <NumericInput
                      value={timberConfig.archHeightMm}
                      min={200}
                      max={Math.max(220, timberConfig.wallHeightMm - 60)}
                      step={20}
                      ariaLabel="Wysokość wejścia łukowego"
                      onChange={(v) => patchTimber({ archHeightMm: v })}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-center text-xs font-mono-num text-white"
                    />
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {mode === 'timber' && timberConfig && tab === 'roof' && (
          <>
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-zinc-400">Typ dachu</span>
              <div className="grid grid-cols-4 gap-1">
                {TIMBER_ROOF_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => patchTimber({ roofType: opt.id })}
                    className={`min-h-[32px] rounded-lg border text-[11px] font-medium cursor-pointer ${
                      timberConfig.roofType === opt.id
                        ? 'border-amber-500 bg-amber-500/20 text-amber-200 font-semibold'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {timberConfig.roofType !== 'none' && (
              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <span className="text-[10px] text-zinc-400">Kąt (°)</span>
                  <NumericInput
                    value={timberConfig.roofPitchDeg}
                    min={0}
                    max={55}
                    step={2}
                    ariaLabel="Kąt nachylenia dachu"
                    onChange={(v) => patchTimber({ roofPitchDeg: v })}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-center text-xs font-mono-num text-white"
                  />
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] text-zinc-400">Okap (mm)</span>
                  <NumericInput
                    value={timberConfig.overhangMm}
                    min={0}
                    max={400}
                    step={20}
                    ariaLabel="Okap dachu"
                    onChange={(v) => patchTimber({ overhangMm: v })}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-center text-xs font-mono-num text-white"
                  />
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] text-zinc-400">Rozstaw krokwi</span>
                  <NumericInput
                    value={timberConfig.rafterSpacingMm}
                    min={200}
                    max={1000}
                    step={50}
                    ariaLabel="Rozstaw krokwi"
                    onChange={(v) => patchTimber({ rafterSpacingMm: v })}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-center text-xs font-mono-num text-white"
                  />
                </div>
              </div>
            )}

            {timberConfig.roofType !== 'none' && (
              <div className="space-y-2 rounded-xl border border-white/[0.08] bg-white/[0.02] p-3">
                <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                  <span>Gont bitumiczny 4 mm na połaciach</span>
                  <input
                    type="checkbox"
                    checked={timberConfig.roofCovering === 'roof_shingle'}
                    onChange={(e) =>
                      patchTimber({ roofCovering: e.target.checked ? 'roof_shingle' : 'none' })
                    }
                    className="h-4 w-4 accent-amber-500"
                  />
                </label>
                {timberConfig.roofType === 'gable' && (
                  <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                    <span>Jętki dachowe (usztywnienie krokwi)</span>
                    <input
                      type="checkbox"
                      checked={Boolean(timberConfig.addCollarTies)}
                      onChange={(e) => patchTimber({ addCollarTies: e.target.checked })}
                      className="h-4 w-4 accent-amber-500"
                    />
                  </label>
                )}
                {(timberConfig.roofType === 'gable' || timberConfig.roofType === 'shed') && (
                  <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                    <span>Kontrłaty 25×50 + łaty dachowe 40×50</span>
                    <input
                      type="checkbox"
                      checked={Boolean(timberConfig.addRoofBattens)}
                      onChange={(e) => patchTimber({ addRoofBattens: e.target.checked })}
                      className="h-4 w-4 accent-amber-500"
                    />
                  </label>
                )}
                <div className="space-y-1 pt-1 border-t border-white/[0.06]">
                  <span className="text-[10px] font-medium text-zinc-400">
                    Strefa śniegowa (PN-EN 1991-1-3)
                  </span>
                  <select
                    value={timberConfig.snowZone ?? 2}
                    onChange={(e) =>
                      patchTimber({ snowZone: Number(e.target.value) as SnowLoadZone })
                    }
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-white focus:border-amber-500 focus:outline-none"
                  >
                    {([1, 2, 3, 4, 5] as SnowLoadZone[]).map((z) => (
                      <option key={z} value={z}>
                        {SNOW_ZONE_LABELS[z]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-zinc-400">Elewacja / obicie ścian</span>
              <div className="grid grid-cols-4 gap-1">
                {CLADDING_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => patchTimber({ claddingStyle: opt.id })}
                    className={`min-h-[30px] rounded-lg border text-[10px] font-medium cursor-pointer ${
                      timberConfig.claddingStyle === opt.id
                        ? 'border-amber-500 bg-amber-500/20 text-amber-200 font-semibold'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-zinc-400">Ocieplenie ścian</span>
              <div className="grid grid-cols-3 gap-1.5">
                {INSULATION_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => patchTimber({ insulation: opt.id })}
                    className={`min-h-[30px] rounded-lg border text-[11px] font-medium cursor-pointer ${
                      timberConfig.insulation === opt.id
                        ? 'border-amber-500 bg-amber-500/20 text-amber-200 font-semibold'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {mode === 'roof' && roofConfig && tab === 'geometry' && (
          <>
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-zinc-400">Typ dachu</span>
              <div className="grid grid-cols-3 gap-1.5">
                {STANDALONE_ROOF_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => patchRoof({ roofType: opt.id })}
                    className={`min-h-[32px] rounded-lg border text-[11px] font-medium cursor-pointer ${
                      roofConfig.roofType === opt.id
                        ? 'border-amber-500 bg-amber-500/20 text-amber-200 font-semibold'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <span className="text-[10px] text-zinc-400">Szer. obrysu</span>
                <NumericInput
                  value={roofConfig.widthMm}
                  min={120}
                  max={15000}
                  step={20}
                  ariaLabel="Szerokość obrysu dachu"
                  onChange={(v) => patchRoof({ widthMm: v })}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-2 text-center text-xs font-semibold font-mono-num text-white"
                />
              </div>
              <div className="space-y-1">
                <span className="text-[10px] text-zinc-400">Głęb. obrysu</span>
                <NumericInput
                  value={roofConfig.depthMm}
                  min={120}
                  max={15000}
                  step={20}
                  ariaLabel="Głębokość obrysu dachu"
                  onChange={(v) => patchRoof({ depthMm: v })}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-2 text-center text-xs font-semibold font-mono-num text-white"
                />
              </div>
              <div className="space-y-1">
                <span className="text-[10px] text-zinc-400">Wys. oparcia Y</span>
                <NumericInput
                  value={roofConfig.baseYMm}
                  min={0}
                  max={6000}
                  step={20}
                  ariaLabel="Wysokość oparcia dachu"
                  onChange={(v) => patchRoof({ baseYMm: v })}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-2 text-center text-xs font-semibold font-mono-num text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <span className="text-[10px] text-zinc-400">Kąt połaci (°)</span>
                <NumericInput
                  value={roofConfig.pitchDeg}
                  min={5}
                  max={55}
                  step={1}
                  ariaLabel="Kąt nachylenia połaci"
                  onChange={(v) => patchRoof({ pitchDeg: v })}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-2 text-center text-xs font-semibold font-mono-num text-white"
                />
              </div>
              <div className="space-y-1">
                <span className="text-[10px] text-zinc-400">Okap boczny</span>
                <NumericInput
                  value={roofConfig.overhangEaveMm}
                  min={0}
                  max={800}
                  step={20}
                  ariaLabel="Okap boczny"
                  onChange={(v) => patchRoof({ overhangEaveMm: v })}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-2 text-center text-xs font-semibold font-mono-num text-white"
                />
              </div>
              <div className="space-y-1">
                <span className="text-[10px] text-zinc-400">Okap szczyt.</span>
                <NumericInput
                  value={roofConfig.overhangGableMm}
                  min={0}
                  max={800}
                  step={20}
                  ariaLabel="Okap szczytowy"
                  onChange={(v) => patchRoof({ overhangGableMm: v })}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-2 text-center text-xs font-semibold font-mono-num text-white"
                />
              </div>
            </div>

            {roofConfig.roofType === 'gable' && (
              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-zinc-400">Oś kalenicy</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'z', label: 'Przód ↔ Tył (oś Z)' },
                      { id: 'x', label: 'Lewo ↔ Prawo (oś X)' },
                    ] as Array<{ id: RoofRidgeAxis; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => patchRoof({ ridgeAxis: opt.id })}
                      className={`min-h-[30px] rounded-lg border text-[11px] font-medium cursor-pointer ${
                        roofConfig.ridgeAxis === opt.id
                          ? 'border-amber-500 bg-amber-500/20 text-amber-200 font-semibold'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {roofConfig.roofType === 'shed' && (
              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-zinc-400">Kierunek spadku</span>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      { id: 'back', label: 'Tył' },
                      { id: 'front', label: 'Przód' },
                      { id: 'left', label: 'Lewo' },
                      { id: 'right', label: 'Prawo' },
                    ] as Array<{ id: ShedSlopeDirection; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => patchRoof({ shedSlopeDir: opt.id })}
                      className={`min-h-[30px] rounded-lg border text-[11px] font-medium cursor-pointer ${
                        roofConfig.shedSlopeDir === opt.id
                          ? 'border-amber-500 bg-amber-500/20 text-amber-200 font-semibold'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {mode === 'roof' && roofConfig && tab === 'roof' && (
          <>
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <span className="text-[10px] text-zinc-400">Szer. krokwi</span>
                <NumericInput
                  value={roofConfig.rafterWidthMm}
                  min={20}
                  max={160}
                  step={5}
                  ariaLabel="Szerokość krokwi"
                  onChange={(v) => patchRoof({ rafterWidthMm: v })}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-center text-xs font-mono-num text-white"
                />
              </div>
              <div className="space-y-1">
                <span className="text-[10px] text-zinc-400">Wys. krokwi</span>
                <NumericInput
                  value={roofConfig.rafterHeightMm}
                  min={30}
                  max={260}
                  step={10}
                  ariaLabel="Wysokość krokwi"
                  onChange={(v) => patchRoof({ rafterHeightMm: v })}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-center text-xs font-mono-num text-white"
                />
              </div>
              <div className="space-y-1">
                <span className="text-[10px] text-zinc-400">Rozstaw osi</span>
                <NumericInput
                  value={roofConfig.rafterSpacingMm}
                  min={150}
                  max={1200}
                  step={50}
                  ariaLabel="Rozstaw krokwi"
                  onChange={(v) => patchRoof({ rafterSpacingMm: v })}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-center text-xs font-mono-num text-white"
                />
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-white/[0.08] bg-white/[0.02] p-3">
              <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                <span>Krokwie i murłaty</span>
                <input
                  type="checkbox"
                  checked={roofConfig.includeRafters}
                  onChange={(e) => patchRoof({ includeRafters: e.target.checked })}
                  className="h-4 w-4 accent-amber-500"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                <span>Poszycie dachu (OSB / deski)</span>
                <input
                  type="checkbox"
                  checked={roofConfig.includeDeck}
                  onChange={(e) => patchRoof({ includeDeck: e.target.checked })}
                  className="h-4 w-4 accent-amber-500"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                <span>Gont bitumiczny 4 mm</span>
                <input
                  type="checkbox"
                  checked={Boolean(roofConfig.includeRoofCovering)}
                  onChange={(e) => patchRoof({ includeRoofCovering: e.target.checked })}
                  className="h-4 w-4 accent-amber-500"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                <span>Zacios ciesielski (bird&apos;s-mouth)</span>
                <input
                  type="checkbox"
                  checked={roofConfig.includeBirdsmouth ?? true}
                  onChange={(e) => patchRoof({ includeBirdsmouth: e.target.checked })}
                  className="h-4 w-4 accent-amber-500"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                <span>Szczyty (trójkąty)</span>
                <input
                  type="checkbox"
                  checked={roofConfig.includeGables}
                  onChange={(e) => patchRoof({ includeGables: e.target.checked })}
                  className="h-4 w-4 accent-amber-500"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                <span>Deski czołowe i wiatrownice</span>
                <input
                  type="checkbox"
                  checked={roofConfig.includeFascia ?? true}
                  onChange={(e) => patchRoof({ includeFascia: e.target.checked })}
                  className="h-4 w-4 accent-amber-500"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                <span>Jętki dachowe</span>
                <input
                  type="checkbox"
                  checked={Boolean(roofConfig.includeCollarTies)}
                  onChange={(e) => patchRoof({ includeCollarTies: e.target.checked })}
                  className="h-4 w-4 accent-amber-500"
                />
              </label>
              {(roofConfig.roofType === 'gable' || roofConfig.roofType === 'shed') && (
                <label className="flex items-center justify-between text-xs text-zinc-200 cursor-pointer">
                  <span>Kontrłaty 25×50 + łaty 40×50 (co 350 mm)</span>
                  <input
                    type="checkbox"
                    checked={Boolean(roofConfig.includeRoofBattens)}
                    onChange={(e) => patchRoof({ includeRoofBattens: e.target.checked })}
                    className="h-4 w-4 accent-amber-500"
                  />
                </label>
              )}
              <div className="space-y-1 pt-1 border-t border-white/[0.06]">
                <span className="text-[10px] font-medium text-zinc-400">
                  Strefa śniegowa (PN-EN 1991-1-3)
                </span>
                <select
                  value={roofConfig.snowZone ?? 2}
                  onChange={(e) =>
                    patchRoof({ snowZone: Number(e.target.value) as SnowLoadZone })
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-white focus:border-amber-500 focus:outline-none"
                >
                  {([1, 2, 3, 4, 5] as SnowLoadZone[]).map((z) => (
                    <option key={z} value={z}>
                      {SNOW_ZONE_LABELS[z]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </>
        )}

        {tab === 'materials' && (
          <>
            <div className={`grid gap-1 ${mode === 'timber' ? 'grid-cols-4' : 'grid-cols-3'}`}>
              <button
                type="button"
                onClick={() => setMatTarget('primary')}
                className={`min-h-[32px] rounded-lg border text-[10px] font-medium cursor-pointer ${
                  matTarget === 'primary'
                    ? 'border-amber-500 bg-amber-500/20 text-amber-200 font-semibold'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-400'
                }`}
              >
                {mode === 'roof' ? 'Krokwie' : 'Szkielet'}
              </button>
              <button
                type="button"
                onClick={() => setMatTarget('roof')}
                className={`min-h-[32px] rounded-lg border text-[10px] font-medium cursor-pointer ${
                  matTarget === 'roof'
                    ? 'border-amber-500 bg-amber-500/20 text-amber-200 font-semibold'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-400'
                }`}
              >
                {mode === 'roof' ? 'Poszycie' : 'Dach'}
              </button>
              <button
                type="button"
                onClick={() => setMatTarget('cladding')}
                className={`min-h-[32px] rounded-lg border text-[10px] font-medium cursor-pointer ${
                  matTarget === 'cladding'
                    ? 'border-amber-500 bg-amber-500/20 text-amber-200 font-semibold'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-400'
                }`}
              >
                {mode === 'roof' ? 'Szczyty' : 'Elewacja'}
              </button>
              {mode === 'timber' && (
                <button
                  type="button"
                  onClick={() => setMatTarget('floor')}
                  className={`min-h-[32px] rounded-lg border text-[10px] font-medium cursor-pointer ${
                    matTarget === 'floor'
                      ? 'border-amber-500 bg-amber-500/20 text-amber-200 font-semibold'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400'
                  }`}
                >
                  Podłoga
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {catalog.map((m) => {
                const selected = activeMaterialId === m.id;
                const swatchUrl = swatches[m.id];
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setActiveMaterial(m.id)}
                    className={`flex items-center gap-2 rounded-xl border p-2 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-amber-500 bg-amber-500/15 text-white'
                        : 'border-zinc-800 bg-zinc-900/75 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <span
                      className="h-7 w-7 rounded-lg border border-white/15 shrink-0 bg-cover bg-center"
                      style={{
                        backgroundColor: m.swatchFallbackHex,
                        backgroundImage: swatchUrl ? `url(${swatchUrl})` : undefined,
                      }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11px] font-semibold leading-tight">
                        {m.name}
                      </span>
                      <span className="block truncate text-[9px] text-zinc-500 font-mono-num">
                        {m.pricePerM2Pln} zł/m²
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {/* Footer Actions */}
        <div className="pt-2 border-t border-white/[0.08] space-y-2">
          <div className="grid grid-cols-2 gap-1.5">
            {onDuplicateGroup && (
              <button
                type="button"
                onClick={onDuplicateGroup}
                className="flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-medium text-zinc-200 hover:border-zinc-700 hover:text-white cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Duplikuj</span>
              </button>
            )}
            {onDeleteGroup && (
              <button
                type="button"
                onClick={onDeleteGroup}
                className="flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 text-xs font-medium text-red-300 hover:bg-red-500/20 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Usuń całość</span>
              </button>
            )}
          </div>

          {uiMode === 'expert' && onSwitchToSinglePartMode && (
            <button
              type="button"
              onClick={onSwitchToSinglePartMode}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] text-zinc-500 hover:text-zinc-300 transition-colors cursor-pointer"
            >
              <Layers className="h-3 w-3" />
              <span>Zaawansowane: edytuj pojedynczy element (CNC / złącza)</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
