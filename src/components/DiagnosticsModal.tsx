import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Crosshair,
  Eye,
  Hammer,
  Home,
  Info,
  Layers,
  Ruler,
  Scissors,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import {
  SNOW_ZONE_LOAD_KN_M2,
  type Fastener,
  type FurniturePart,
  type SnowLoadZone,
} from '../types/furniture';
import type {
  CollisionReport,
  CountertopBridgeIssue,
  DoorSwingCollision,
  DrawerPulloutCollision,
  FastenerAudit,
  RoomClearanceIssue,
  ShelfDeflectionAudit,
  TimberDeflectionAudit,
} from '../engine/carpentry';
import type {
  StructuralAuditIssue,
  StructuralAuditSummary,
  StructureProfile,
} from '../engine/autoConstructor';

export type DiagnosticCategory =
  | 'all'
  | 'constructor'
  | 'collision'
  | 'statics'
  | 'fastener'
  | 'room';

interface UnifiedDiagnosticItem {
  id: string;
  category: Exclude<DiagnosticCategory, 'all'>;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  detail: string;
  recommendation?: string;
  partId?: string;
  secondaryPartId?: string;
  focusPointMm?: [number, number, number];
  constructorIssue?: StructuralAuditIssue;
}

interface DiagnosticsModalProps {
  open: boolean;
  initialTab?: DiagnosticCategory;
  onClose: () => void;
  parts: FurniturePart[];
  fasteners: Fastener[];
  collisionReport: CollisionReport;
  fastenerAuditMap: Map<string, FastenerAudit>;
  shelfDeflectionMap: Map<string, ShelfDeflectionAudit>;
  timberDeflectionMap: Map<string, TimberDeflectionAudit>;
  roomIssues: RoomClearanceIssue[];
  doorSwingCollisions: DoorSwingCollision[];
  drawerPulloutCollisions: DrawerPulloutCollision[];
  countertopBridgeIssues: CountertopBridgeIssue[];
  autoConstructorAudit: StructuralAuditSummary;
  structureProfile: StructureProfile;
  onChangeStructureProfile: (profile: StructureProfile) => void;
  snowZone: SnowLoadZone;
  onChangeSnowZone: (zone: SnowLoadZone) => void;
  autoConstructorOverlay: boolean;
  onToggleAutoConstructorOverlay: () => void;
  onPreviewConstructorFix: (issue: StructuralAuditIssue) => void;
  onApplyConstructorFix: (issue: StructuralAuditIssue) => void;
  onApplyAllConstructorFixes: () => void;
  onRunAutoFasteners: () => void;
  onFocusPart: (
    partId?: string,
    secondaryPartId?: string,
    focusPointMm?: [number, number, number]
  ) => void;
  onOpenRoom: () => void;
  onOpenCutList: () => void;
}

const CATEGORY_TABS: Array<{ id: DiagnosticCategory; label: string }> = [
  { id: 'all', label: 'Wszystkie' },
  { id: 'constructor', label: 'Auto-Konstruktor' },
  { id: 'collision', label: 'Kolizje' },
  { id: 'statics', label: 'Statyka i blaty' },
  { id: 'fastener', label: 'Wkręty' },
  { id: 'room', label: 'Pokój i fronty' },
];

const PROFILE_OPTIONS: Array<{ id: StructureProfile; label: string }> = [
  { id: 'auto', label: 'Auto-wykrycie' },
  { id: 'insulated_frame', label: 'Buda / Domek' },
  { id: 'carport_pergola', label: 'Wiata / Pergola' },
  { id: 'vestibule', label: 'Wiatrołap / Ganek' },
];

const SNOW_ZONES: SnowLoadZone[] = [1, 2, 3, 4, 5];

export const DiagnosticsModal: React.FC<DiagnosticsModalProps> = ({
  open,
  initialTab,
  onClose,
  parts,
  fasteners,
  collisionReport,
  fastenerAuditMap,
  shelfDeflectionMap,
  timberDeflectionMap,
  roomIssues,
  doorSwingCollisions,
  drawerPulloutCollisions,
  countertopBridgeIssues,
  autoConstructorAudit,
  structureProfile,
  onChangeStructureProfile,
  snowZone,
  onChangeSnowZone,
  autoConstructorOverlay,
  onToggleAutoConstructorOverlay,
  onPreviewConstructorFix,
  onApplyConstructorFix,
  onApplyAllConstructorFixes,
  onRunAutoFasteners,
  onFocusPart,
  onOpenRoom,
  onOpenCutList,
}) => {
  const [filter, setFilter] = useState<DiagnosticCategory>(initialTab ?? 'all');

  useEffect(() => {
    if (open && initialTab) {
      setFilter(initialTab);
    }
  }, [open, initialTab]);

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

  const items = useMemo<UnifiedDiagnosticItem[]>(() => {
    const list: UnifiedDiagnosticItem[] = [];
    const partById = new Map(parts.map((p) => [p.id, p]));
    const fastenerById = new Map(fasteners.map((f) => [f.id, f]));

    // 0. Universal Auto-Konstruktor engineering audit issues
    for (const issue of autoConstructorAudit.issues) {
      list.push({
        id: issue.id,
        category: 'constructor',
        severity: issue.severity,
        title: issue.title,
        detail: issue.detail,
        recommendation: issue.recommendation,
        partId: issue.partId,
        secondaryPartId: issue.secondaryPartId,
        focusPointMm: issue.focusPointMm,
        constructorIssue: issue,
      });
    }

    // 1. Part-to-part geometric collisions
    for (const pair of collisionReport.pairs) {
      list.push({
        id: `col-${pair.aId}-${pair.bId}`,
        category: 'collision',
        severity: pair.overlapMm >= 5 ? 'critical' : 'warning',
        title: `Kolizja: ${pair.aName} ↔ ${pair.bName}`,
        detail: `Elementy przenikają się o ${Math.round(pair.overlapMm)} mm. Przesuń lub skróć jeden z nich (użyj Magnesu albo „Dopasuj do...”).`,
        partId: pair.aId,
        secondaryPartId: pair.bId,
      });
    }

    // 2. Eurocode 5 timber statics (deflection, ULS bending/shear, buckling, roof thrust)
    timberDeflectionMap.forEach((audit) => {
      if (audit.status === 'ok' && !audit.thrustWarning) return;
      list.push({
        id: `timber-${audit.partId}`,
        category: 'statics',
        severity: audit.status === 'critical' ? 'critical' : 'warning',
        title: `Eurokod 5 (strefa ${snowZone}): ${audit.partName}`,
        detail: audit.thrustWarning || audit.recommendation,
        partId: audit.partId,
      });
    });

    // 3. Shelf sag / deflection
    shelfDeflectionMap.forEach((audit) => {
      if (audit.status === 'ok') return;
      list.push({
        id: `shelf-${audit.partId}`,
        category: 'statics',
        severity: audit.status === 'critical' ? 'critical' : 'warning',
        title: `Ugięcie półki: ${audit.partName} (${audit.deflectionMm.toFixed(1)} mm)`,
        detail: audit.recommendation,
        partId: audit.partId,
      });
    });

    // 4. Countertop cutout narrow bridges
    for (const issue of countertopBridgeIssues) {
      if (issue.status === 'ok') continue;
      list.push({
        id: `bridge-${issue.partId}-${issue.cutoutId}`,
        category: 'statics',
        severity: issue.status === 'critical' ? 'critical' : 'warning',
        title: `Mostek blatu: ${issue.partName} (${issue.cutoutLabel})`,
        detail: issue.message,
        partId: issue.partId,
      });
    }

    // 5. Fastener physics errors (through / air)
    fastenerAuditMap.forEach((audit) => {
      if (audit.status === 'ok') return;
      const f = fastenerById.get(audit.fastenerId);
      const host = f ? partById.get(f.partId) : undefined;
      list.push({
        id: `fast-${audit.fastenerId}`,
        category: 'fastener',
        severity: audit.status === 'through' ? 'critical' : 'warning',
        title:
          audit.status === 'through'
            ? `Wkręt przebija na wylot${host ? `: ${host.name}` : ''}`
            : `Wkręt trafia w powietrze${host ? `: ${host.name}` : ''}`,
        detail: audit.reason,
        partId: host?.id,
      });
    });

    // 6. Room walls / ceiling / attic slope / obstacle clearance issues
    for (const issue of roomIssues) {
      list.push({
        id: `room-${issue.partId}-${issue.kind}`,
        category: 'room',
        severity: 'critical',
        title: `Kolizja z pomieszczeniem: ${issue.partName}`,
        detail: issue.message,
        partId: issue.partId,
      });
    }

    // 7. Dynamic door swing collisions
    for (const col of doorSwingCollisions) {
      list.push({
        id: `door-${col.doorId}-${col.hitLabel}`,
        category: 'room',
        severity: col.hitAngleDeg < 75 ? 'critical' : 'warning',
        title: `Otwieranie frontu (${col.hitAngleDeg}°): ${col.doorName}`,
        detail: `${col.hitLabel} — ${col.recommendation}`,
        partId: col.doorId,
      });
    }

    // 8. Drawer pullout collisions
    for (const col of drawerPulloutCollisions) {
      list.push({
        id: `drawer-${col.drawerId}-${col.hitLabel}`,
        category: 'room',
        severity: 'critical',
        title: `Wysuw szuflady (${Math.round(col.hitDistanceMm)}/${Math.round(col.pulloutMm)} mm): ${col.drawerName}`,
        detail: `${col.hitLabel} — ${col.recommendation}`,
        partId: col.drawerId,
      });
    }

    const sevRank = { critical: 0, warning: 1, info: 2 };
    list.sort((a, b) => sevRank[a.severity] - sevRank[b.severity]);
    return list;
  }, [
    parts,
    fasteners,
    autoConstructorAudit.issues,
    collisionReport,
    fastenerAuditMap,
    shelfDeflectionMap,
    timberDeflectionMap,
    snowZone,
    roomIssues,
    doorSwingCollisions,
    drawerPulloutCollisions,
    countertopBridgeIssues,
  ]);

  const countsByCategory = useMemo(() => {
    const counts: Record<DiagnosticCategory, number> = {
      all: items.length,
      constructor: 0,
      collision: 0,
      statics: 0,
      fastener: 0,
      room: 0,
    };
    for (const item of items) {
      counts[item.category] += 1;
    }
    return counts;
  }, [items]);

  const visibleItems = useMemo(
    () => (filter === 'all' ? items : items.filter((i) => i.category === filter)),
    [items, filter]
  );

  const criticalCount = items.filter((i) => i.severity === 'critical').length;
  const warningCount = items.filter((i) => i.severity === 'warning').length;
  const showConstructorBar =
    filter === 'constructor' ||
    (filter === 'all' && autoConstructorAudit.isTimberStructure);

  if (!open) return null;

  const getCategoryIcon = (cat: UnifiedDiagnosticItem['category']) => {
    switch (cat) {
      case 'constructor':
        return Hammer;
      case 'collision':
        return Layers;
      case 'statics':
        return Ruler;
      case 'fastener':
        return Wrench;
      case 'room':
        return Home;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[3px] p-3 sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Auto-Konstruktor i diagnostyka projektu"
    >
      <div className="studio-sheet animate-studio-pop flex w-full max-w-3xl max-h-[88dvh] flex-col overflow-hidden rounded-2xl text-zinc-100">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] px-5 py-4 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-amber-400 shrink-0" />
              <h2 className="text-base font-semibold text-white tracking-tight">
                Auto-Konstruktor i diagnostyka projektu
              </h2>
            </div>
            <p className="mt-1 text-xs text-zinc-400 font-mono-num">
              {items.length === 0 ? (
                <span className="font-sans text-emerald-300">
                  Wszystkie kontrole konstrukcyjne, kolizji i Eurokod 5 zaliczone
                </span>
              ) : (
                <>
                  {criticalCount > 0 && (
                    <span className="text-red-300 font-sans font-medium">
                      {criticalCount} krytycznych
                    </span>
                  )}
                  {criticalCount > 0 && warningCount > 0 && (
                    <span aria-hidden="true"> · </span>
                  )}
                  {warningCount > 0 && (
                    <span className="text-amber-300 font-sans font-medium">
                      {warningCount} ostrzeżeń
                    </span>
                  )}
                  {autoConstructorAudit.fixableCount > 0 && (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span className="text-emerald-300 font-sans font-medium">
                        {autoConstructorAudit.fixableCount} do naprawy w 1 klik
                      </span>
                    </>
                  )}
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-400 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer shrink-0"
            aria-label="Zamknij diagnostykę"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto cad-scroll border-b border-white/[0.08] bg-white/[0.02] px-4 py-2 shrink-0">
          {CATEGORY_TABS.map((tab) => {
            const count = countsByCategory[tab.id];
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-amber-500 text-zinc-950 font-semibold'
                    : 'text-zinc-300 hover:bg-white/[0.07] hover:text-white'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`font-mono-num text-[11px] ${
                    active ? 'text-zinc-900' : 'text-zinc-400'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Universal Auto-Konstruktor Engineering Bar */}
        {showConstructorBar && (
          <div className="border-b border-white/[0.08] bg-white/[0.025] px-5 py-3 shrink-0 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-zinc-400 mr-1">
                  Profil:
                </span>
                {PROFILE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeStructureProfile(opt.id)}
                    className={`min-h-[30px] rounded-lg px-2.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      structureProfile === opt.id
                        ? 'bg-white/[0.14] text-white border border-amber-400/50'
                        : 'border border-white/[0.07] bg-white/[0.03] text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <span
                  className="text-[11px] font-medium text-zinc-400"
                  title="Strefa obciążenia śniegiem PN-EN 1991-1-3"
                >
                  Śnieg (PN-EN):
                </span>
                <div className="flex items-center rounded-lg border border-white/[0.08] bg-white/[0.03] p-0.5">
                  {SNOW_ZONES.map((z) => (
                    <button
                      key={z}
                      type="button"
                      onClick={() => onChangeSnowZone(z)}
                      title={`Strefa ${z} — sk = ${SNOW_ZONE_LOAD_KN_M2[z]} kN/m²`}
                      className={`h-6 min-w-[26px] rounded-md px-1.5 text-[11px] font-mono-num font-medium transition-colors cursor-pointer ${
                        snowZone === z
                          ? 'bg-amber-500 text-zinc-950 font-semibold'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {z === 1 ? 'I' : z === 2 ? 'II' : z === 3 ? 'III' : z === 4 ? 'IV' : 'V'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="text-zinc-300 leading-snug">
                <span className="font-medium text-white">
                  {autoConstructorAudit.detectedProfileLabel}
                </span>
                {autoConstructorAudit.isTimberStructure && (
                  <span className="text-zinc-400 font-mono-num">
                    {' · '}
                    {autoConstructorAudit.stats.posts} słup. · {autoConstructorAudit.stats.beams} bel. ·{' '}
                    {autoConstructorAudit.stats.rafters} krok. · {autoConstructorAudit.stats.sheathing} płyt
                    {autoConstructorAudit.stats.insulation > 0
                      ? ` · ${autoConstructorAudit.stats.insulation} izol.`
                      : ''}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onToggleAutoConstructorOverlay}
                  className={`flex min-h-[32px] items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    autoConstructorOverlay
                      ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                      : 'border-white/[0.09] bg-white/[0.04] text-zinc-300 hover:bg-white/[0.08]'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5 shrink-0" />
                  <span>Znaczniki w 3D: {autoConstructorOverlay ? 'WŁ' : 'WYŁ'}</span>
                </button>

                {autoConstructorAudit.fixableCount > 0 && (
                  <button
                    type="button"
                    onClick={onApplyAllConstructorFixes}
                    className="flex min-h-[32px] items-center gap-1.5 rounded-lg bg-emerald-500 px-3 text-[11px] font-semibold text-zinc-950 hover:bg-emerald-400 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0" />
                    <span>Napraw wszystkie ({autoConstructorAudit.fixableCount})</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Diagnostic List */}
        <div className="cad-scroll flex-1 overflow-y-auto divide-y divide-white/[0.07] px-5">
          {visibleItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <CheckCircle2 className="h-10 w-10 text-emerald-400 mb-3" />
              <div className="text-sm font-semibold text-white">
                {filter === 'constructor' && !autoConstructorAudit.isTimberStructure
                  ? 'Brak szkieletu budowlanego w scenie'
                  : items.length === 0
                    ? 'Wszystkie kontrole zaliczone'
                    : 'Brak problemów w tej kategorii'}
              </div>
              <p className="mt-1 max-w-md text-xs text-zinc-400 leading-relaxed">
                {filter === 'constructor' && !autoConstructorAudit.isTimberStructure
                  ? 'Dodaj konstrukcję z kantówek/płyt (np. budę, wiatę garażową lub wiatrołap) albo wybierz ręcznie profil powyżej, aby uruchomić audyt konstrukcyjny.'
                  : items.length === 0
                    ? 'Nie wykryto błędów konstrukcyjnych, przenikania płyt, błędnych wkrętów, przekroczeń Eurokod 5 ani kolizji z pomieszczeniem.'
                    : 'Wybierz zakładkę „Wszystkie”, aby zobaczyć pozostałe uwagi projektu.'}
              </p>
            </div>
          ) : (
            visibleItems.map((item) => {
              const Icon = getCategoryIcon(item.category);
              const isCritical = item.severity === 'critical';
              const isInfo = item.severity === 'info';
              const cIssue = item.constructorIssue;
              const hasFix = Boolean(cIssue?.fix);
              const isNoFastenersRule = cIssue?.rule === 'connectors';

              return (
                <div
                  key={item.id}
                  className="flex flex-col gap-3 py-3.5"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`mt-0.5 flex h-8 w-8 items-center justify-center rounded-lg shrink-0 ${
                        isCritical
                          ? 'bg-red-500/15 text-red-400'
                          : isInfo
                            ? 'bg-sky-500/15 text-sky-300'
                            : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs sm:text-[13px] font-semibold text-white">
                          {item.title}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                            isCritical
                              ? 'text-red-300'
                              : isInfo
                                ? 'text-sky-300'
                                : 'text-amber-300'
                          }`}
                        >
                          {isInfo ? (
                            <Info className="h-3 w-3 shrink-0" />
                          ) : (
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                          )}
                          <span>
                            {isCritical
                              ? 'Krytyczne'
                              : isInfo
                                ? 'Wskazówka'
                                : 'Ostrzeżenie'}
                          </span>
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-zinc-300 leading-relaxed">
                        {item.detail}
                      </p>
                      {item.recommendation && (
                        <p className="mt-1 text-[11px] text-zinc-400 leading-relaxed">
                          <span className="text-zinc-300 font-medium">Rozwiązanie: </span>
                          {item.recommendation}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Action Row */}
                  <div className="flex flex-wrap items-center justify-end gap-2 pl-11">
                    {hasFix && cIssue && (
                      <button
                        type="button"
                        onClick={() => {
                          onPreviewConstructorFix(cIssue);
                          onClose();
                        }}
                        className="flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-3 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5 text-emerald-300 shrink-0" />
                        <span>Podgląd poprawki w 3D</span>
                      </button>
                    )}

                    {hasFix && cIssue && (
                      <button
                        type="button"
                        onClick={() => onApplyConstructorFix(cIssue)}
                        className="flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Sparkles className="h-3.5 w-3.5 shrink-0" />
                        <span>{cIssue.fix!.label}</span>
                      </button>
                    )}

                    {isNoFastenersRule && (
                      <button
                        type="button"
                        onClick={() => {
                          onRunAutoFasteners();
                        }}
                        className="flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Wrench className="h-3.5 w-3.5 shrink-0" />
                        <span>Rozmieść auto-wkręty</span>
                      </button>
                    )}

                    {(item.partId || item.focusPointMm) && (
                      <button
                        type="button"
                        onClick={() => {
                          onFocusPart(
                            item.partId,
                            item.secondaryPartId,
                            item.focusPointMm
                          );
                          onClose();
                        }}
                        className="flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.05] px-3 text-xs font-medium text-zinc-100 hover:border-amber-400/50 hover:bg-amber-500/15 hover:text-amber-200 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Crosshair className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                        <span>Pokaż w 3D</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {/* Passed Structural Checks Summary (shown in Auto-Konstruktor tab when timber structure exists) */}
          {(filter === 'constructor' || filter === 'all') &&
            autoConstructorAudit.isTimberStructure &&
            autoConstructorAudit.passedChecks.length > 0 && (
              <div className="py-4">
                <div className="text-[11px] font-medium text-emerald-300 mb-2 flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Zaliczone kontrole konstrukcyjne ({autoConstructorAudit.passedChecks.length})
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {autoConstructorAudit.passedChecks.map((check) => (
                    <div
                      key={check}
                      className="flex items-start gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/[0.05] px-2.5 py-2 text-[11px] text-zinc-300 leading-snug"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
                      <span>{check}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
        </div>

        {/* Footer Quick Shortcuts */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] bg-black/25 px-5 py-3 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenRoom();
              }}
              className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 hover:bg-white/[0.09] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Home className="h-3.5 w-3.5 text-sky-400" />
              <span>Konfigurator pokoju</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCutList();
              }}
              className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 hover:bg-white/[0.09] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Scissors className="h-3.5 w-3.5 text-amber-400" />
              <span>Rozkrój i raporty</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] rounded-xl bg-amber-500 px-4 text-xs font-semibold text-zinc-950 hover:bg-amber-400 transition-colors cursor-pointer whitespace-nowrap"
          >
            Zamknij
          </button>
        </div>
      </div>
    </div>
  );
};
