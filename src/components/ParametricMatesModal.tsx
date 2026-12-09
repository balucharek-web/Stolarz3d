import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Link2,
  Plus,
  Sparkles,
  ToggleLeft,
  ToggleRight,
  Trash2,
  X,
} from 'lucide-react';
import type {
  FurniturePart,
  PartConstraint,
  PartConstraintEdge,
  PartConstraintKind,
} from '../types/furniture';
import {
  buildInsetEdgeConstraints,
  formatConstraintSummary,
  solvePartConstraints,
} from '../engine/constraints';
import { getPartWorldBox } from '../engine/carpentry';
import { useModalA11y } from '../hooks/useModalA11y';

interface ParametricMatesModalProps {
  open: boolean;
  parts: FurniturePart[];
  constraints: PartConstraint[];
  initialTargetPartId?: string | null;
  onAddConstraints: (items: PartConstraint[]) => void;
  onUpdateConstraint?: (id: string, patch: Partial<PartConstraint>) => void;
  onDeleteConstraint: (id: string) => void;
  onClose: () => void;
}

const EDGE_LABELS: Array<{ id: PartConstraintEdge; label: string; axis: 'x' | 'y' | 'z' }> = [
  { id: 'minX', label: 'Lewa ściana (-X)', axis: 'x' },
  { id: 'maxX', label: 'Prawa ściana (+X)', axis: 'x' },
  { id: 'minY', label: 'Dół (-Y)', axis: 'y' },
  { id: 'maxY', label: 'Góra (+Y)', axis: 'y' },
  { id: 'minZ', label: 'Tył (-Z)', axis: 'z' },
  { id: 'maxZ', label: 'Przód (+Z)', axis: 'z' },
];

export const ParametricMatesModal: React.FC<ParametricMatesModalProps> = ({
  open,
  parts,
  constraints,
  initialTargetPartId,
  onAddConstraints,
  onUpdateConstraint,
  onDeleteConstraint,
  onClose,
}) => {
  const [kind, setKind] = useState<PartConstraintKind>('face_offset');
  const [targetPartId, setTargetPartId] = useState<string>(
    initialTargetPartId && parts.some((p) => p.id === initialTargetPartId)
      ? initialTargetPartId
      : (parts[0]?.id ?? '')
  );
  const [anchorPartId, setAnchorPartId] = useState<string>(
    parts.find((p) => p.id !== (initialTargetPartId ?? parts[0]?.id))?.id ?? ''
  );
  const [secondaryAnchorPartId, setSecondaryAnchorPartId] = useState<string>(
    parts[2]?.id ?? ''
  );
  const [anchorEdge, setAnchorEdge] = useState<PartConstraintEdge>('maxX');
  const [targetEdge, setTargetEdge] = useState<PartConstraintEdge>('minX');
  const [axis, setAxis] = useState<'x' | 'y' | 'z'>('x');
  const [offsetMm, setOffsetMm] = useState<number>(0);
  const [recipeStatus, setRecipeStatus] = useState<string | null>(null);

  const partNameMap = useMemo(
    () => new Map(parts.map((p) => [p.id, p.name])),
    [parts]
  );

  const solverConflicts = useMemo(() => {
    if (!open || constraints.length === 0) return [];
    return solvePartConstraints(parts, constraints).conflicts;
  }, [open, parts, constraints]);

  const { dialogRef, dialogProps } = useModalA11y(open, onClose, 'parametric-mates-modal');

  if (!open) return null;

  const resolvedTargetId =
    parts.some((p) => p.id === targetPartId) ? targetPartId : (parts[0]?.id ?? '');
  const otherParts = parts.filter((p) => p.id !== resolvedTargetId);
  const resolvedAnchorId =
    otherParts.some((p) => p.id === anchorPartId)
      ? anchorPartId
      : (otherParts[0]?.id ?? '');
  const thirdParts = otherParts.filter((p) => p.id !== resolvedAnchorId);
  const resolvedSecondaryId =
    thirdParts.some((p) => p.id === secondaryAnchorPartId)
      ? secondaryAnchorPartId
      : (thirdParts[0]?.id ?? '');

  const anchorAxis = EDGE_LABELS.find((e) => e.id === anchorEdge)?.axis ?? 'x';
  const compatibleTargetEdges = EDGE_LABELS.filter((e) => e.axis === anchorAxis);
  const resolvedTargetEdge = compatibleTargetEdges.some((e) => e.id === targetEdge)
    ? targetEdge
    : compatibleTargetEdges[0].id;

  const handleCreate = () => {
    if (!resolvedTargetId || !resolvedAnchorId) return;
    const uid = `${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;

    if (kind === 'rest_on_top') {
      onAddConstraints([
        {
          id: `cstr_top_${uid}`,
          kind: 'rest_on_top',
          targetPartId: resolvedTargetId,
          anchorPartId: resolvedAnchorId,
          offsetMm,
          enabled: true,
        },
      ]);
      return;
    }

    if (kind === 'align_center') {
      onAddConstraints([
        {
          id: `cstr_ax_${uid}`,
          kind: 'align_center',
          targetPartId: resolvedTargetId,
          anchorPartId: resolvedAnchorId,
          axis,
          offsetMm,
          enabled: true,
        },
      ]);
      return;
    }

    if (kind === 'coaxial') {
      onAddConstraints([
        {
          id: `cstr_coax_${uid}`,
          kind: 'coaxial',
          targetPartId: resolvedTargetId,
          anchorPartId: resolvedAnchorId,
          axis,
          enabled: true,
        },
      ]);
      return;
    }

    if (kind === 'parallel_angle') {
      onAddConstraints([
        {
          id: `cstr_ang_${uid}`,
          kind: 'parallel_angle',
          targetPartId: resolvedTargetId,
          anchorPartId: resolvedAnchorId,
          axis,
          angleOffsetDeg: offsetMm,
          enabled: true,
        },
      ]);
      return;
    }

    if (kind === 'span_between') {
      if (!resolvedSecondaryId) return;
      onAddConstraints([
        {
          id: `cstr_span_${uid}`,
          kind: 'span_between',
          targetPartId: resolvedTargetId,
          anchorPartId: resolvedAnchorId,
          secondaryAnchorPartId: resolvedSecondaryId,
          axis,
          offsetMm,
          enabled: true,
        },
      ]);
      return;
    }

    onAddConstraints([
      {
        id: `cstr_face_${uid}`,
        kind: 'face_offset',
        targetPartId: resolvedTargetId,
        anchorPartId: resolvedAnchorId,
        anchorEdge,
        targetEdge: resolvedTargetEdge,
        offsetMm,
        enabled: true,
      },
    ]);
  };

  /**
   * 1-Click Recipe: Automatically detect a horizontal tabletop / top deck and the vertical
   * corner legs beneath it, then bind each leg's X/Z inset edges to the tabletop + rest tabletop on top of the first leg.
   */
  const handleRecipeTableLegs = () => {
    const boxes = parts.map((p) => ({ part: p, box: getPartWorldBox(p) }));
    // Tabletop candidate: horizontal wide panel with largest footprint elevated above floor
    const topCandidates = boxes
      .filter(({ box }) => {
        const dx = box.maxX - box.minX;
        const dy = box.maxY - box.minY;
        const dz = box.maxZ - box.minZ;
        return dx >= 300 && dz >= 250 && dy <= 120 && box.minY >= 200;
      })
      .sort((a, b) => {
        const areaA = (a.box.maxX - a.box.minX) * (a.box.maxZ - a.box.minZ);
        const areaB = (b.box.maxX - b.box.minX) * (b.box.maxZ - b.box.minZ);
        return areaB - areaA;
      });

    const tabletop = topCandidates[0];
    if (!tabletop) {
      setRecipeStatus('Nie znaleziono poziomego blatu powyżej 200 mm od podłogi.');
      return;
    }

    // Legs: vertical parts whose top is close to tabletop minY and horizontally within tabletop footprint
    const legs = boxes.filter(({ part, box }) => {
      if (part.id === tabletop.part.id) return false;
      const dx = box.maxX - box.minX;
      const dy = box.maxY - box.minY;
      const dz = box.maxZ - box.minZ;
      const isVertical = dy > dx * 1.5 && dy > dz * 1.5 && dy >= 200;
      const underTop =
        Math.abs(box.maxY - tabletop.box.minY) <= 80 &&
        box.minX >= tabletop.box.minX - 40 &&
        box.maxX <= tabletop.box.maxX + 40 &&
        box.minZ >= tabletop.box.minZ - 40 &&
        box.maxZ <= tabletop.box.maxZ + 40;
      return isVertical && underTop;
    });

    if (legs.length === 0) {
      setRecipeStatus(`Znaleziono blat "${tabletop.part.name}", ale brak pionowych nóg pod spodem.`);
      return;
    }

    const newConstraints: PartConstraint[] = [];
    for (const leg of legs) {
      newConstraints.push(...buildInsetEdgeConstraints(leg.part, tabletop.part));
    }
    onAddConstraints(newConstraints);
    setRecipeStatus(
      `Zapięto ${legs.length} nóg (${newConstraints.length} więzów krawędzi X/Z) do blatu "${tabletop.part.name}".`
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        {...dialogProps}
        aria-label="Edytor więzów parametrycznych (Mates PRO)"
        className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl border border-zinc-800 bg-zinc-950 text-zinc-100 shadow-2xl overflow-hidden focus:outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-amber-400" />
            <div>
              <h2 className="text-sm font-semibold text-white">
                Edytor więzów parametrycznych (Mates PRO)
              </h2>
              <p className="text-[11px] text-zinc-400">
                Wiązania geometryczne z automatycznym solverem 0,1 mm (TopSolid / Fusion 360)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white cursor-pointer"
            aria-label="Zamknij edytor więzów"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto cad-scroll p-5 space-y-5">
          {/* 1-Click Recipes */}
          <div className="rounded-xl border border-amber-500/30 bg-amber-950/15 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                <span>Szybki przepis parametryczny (1 kliknięcie)</span>
              </div>
              <button
                type="button"
                onClick={handleRecipeTableLegs}
                className="rounded-lg border border-amber-400/50 bg-amber-500/20 px-3 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/30 cursor-pointer"
              >
                Zepnij 4 nogi do blatu (stały offset przy zmianie rozmiaru)
              </button>
            </div>
            {recipeStatus && (
              <div className="text-[11px] text-emerald-300">{recipeStatus}</div>
            )}
          </div>

          {/* Live Solver Conflict / Cycle Diagnostics */}
          {solverConflicts.length > 0 && (
            <div className="rounded-xl border border-rose-500/50 bg-rose-950/30 p-3 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-200">
                <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
                <span>Wykryto konflikt w grafie więzów ({solverConflicts.length})</span>
              </div>
              {solverConflicts.map((cf, i) => (
                <p key={i} className="text-[11px] text-rose-200/90 leading-snug">
                  • {cf.message}
                </p>
              ))}
            </div>
          )}

          {/* Add New Constraint Form */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
            <div className="text-xs font-semibold text-zinc-200">Dodaj nowy więz geometryczny</div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'face_offset', label: 'Styk / Odstęp ściany' },
                  { id: 'rest_on_top', label: 'Leży na wierzchu' },
                  { id: 'align_center', label: 'Wspólna oś X/Y/Z' },
                  { id: 'span_between', label: 'Rozepnij między 2' },
                  { id: 'coaxial', label: 'Współosiowość (2 osie)' },
                  { id: 'parallel_angle', label: 'Równoległy kąt (°)' },
                ] as Array<{ id: PartConstraintKind; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setKind(opt.id)}
                  className={`min-h-[32px] rounded-lg px-2 text-[11px] font-medium cursor-pointer transition-colors ${
                    kind === opt.id
                      ? 'bg-amber-500 text-zinc-950 font-semibold'
                      : 'border border-zinc-700 bg-zinc-950 text-zinc-300 hover:border-amber-500/40'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
              <label className="space-y-1">
                <span className="text-zinc-400">Element zależny (poruszany / rozciągany):</span>
                <select
                  value={resolvedTargetId}
                  onChange={(e) => setTargetPartId(e.target.value)}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100"
                >
                  {parts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-zinc-400">
                  {kind === 'span_between' ? 'Oparcie A (np. lewy bok):' : 'Element bazowy (kotwica):'}
                </span>
                <select
                  value={resolvedAnchorId}
                  onChange={(e) => setAnchorPartId(e.target.value)}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100"
                >
                  {otherParts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>

              {kind === 'span_between' && (
                <label className="space-y-1">
                  <span className="text-zinc-400">Oparcie B (np. prawy bok):</span>
                  <select
                    value={resolvedSecondaryId}
                    onChange={(e) => setSecondaryAnchorPartId(e.target.value)}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100"
                  >
                    {thirdParts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {kind === 'face_offset' && (
                <>
                  <label className="space-y-1">
                    <span className="text-zinc-400">Ściana elementu bazowego:</span>
                    <select
                      value={anchorEdge}
                      onChange={(e) => setAnchorEdge(e.target.value as PartConstraintEdge)}
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100"
                    >
                      {EDGE_LABELS.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-zinc-400">Ściana elementu zależnego (ta sama oś):</span>
                    <select
                      value={resolvedTargetEdge}
                      onChange={(e) => setTargetEdge(e.target.value as PartConstraintEdge)}
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100"
                    >
                      {compatibleTargetEdges.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}

              {(kind === 'align_center' ||
                kind === 'span_between' ||
                kind === 'coaxial' ||
                kind === 'parallel_angle') && (
                <label className="space-y-1">
                  <span className="text-zinc-400">
                    {kind === 'coaxial' ? 'Oś wału / słupa:' : 'Oś wiązania:'}
                  </span>
                  <div className="flex gap-1.5">
                    {(['x', 'y', 'z'] as const).map((ax) => (
                      <button
                        key={ax}
                        type="button"
                        onClick={() => setAxis(ax)}
                        className={`flex-1 rounded-lg py-1.5 text-xs font-mono-num font-semibold uppercase cursor-pointer ${
                          axis === ax
                            ? 'bg-sky-500 text-zinc-950'
                            : 'border border-zinc-700 bg-zinc-950 text-zinc-300'
                        }`}
                      >
                        Oś {ax}
                      </button>
                    ))}
                  </div>
                </label>
              )}

              {kind !== 'coaxial' && (
                <label className="space-y-1">
                  <span className="text-zinc-400">
                    {kind === 'span_between'
                      ? 'Luz montażowy z każdej strony [mm]:'
                      : kind === 'parallel_angle'
                        ? 'Przesunięcie kątowe [°]:'
                        : 'Odsunięcie / Offset [mm]:'}
                  </span>
                  <input
                    type="number"
                    step={1}
                    value={offsetMm}
                    onChange={(e) => setOffsetMm(Number(e.target.value) || 0)}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-mono-num text-zinc-100"
                  />
                </label>
              )}
            </div>

            <button
              type="button"
              onClick={handleCreate}
              disabled={!resolvedTargetId || !resolvedAnchorId || (kind === 'span_between' && !resolvedSecondaryId)}
              className="flex items-center justify-center gap-1.5 w-full min-h-[36px] rounded-xl bg-amber-500 text-xs font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Dodaj więz parametryczny</span>
            </button>
          </div>

          {/* Full Project Constraint Map */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-zinc-200">
                Aktywna mapa więzów w projekcie ({constraints.length})
              </h3>
            </div>
            {constraints.length === 0 ? (
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-6 text-center text-xs text-zinc-500">
                Brak zdefiniowanych więzów parametrycznych. Dodaj pierwszy więz powyżej lub użyj szybkiego przepisu.
              </div>
            ) : (
              <div className="space-y-1.5">
                {constraints.map((c) => {
                  const targetName = partNameMap.get(c.targetPartId) ?? 'Element';
                  const summary = formatConstraintSummary(c, partNameMap);
                  const isEnabled = c.enabled !== false;
                  return (
                    <div
                      key={c.id}
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11px] ${
                        isEnabled
                          ? 'border-zinc-800 bg-zinc-900/75'
                          : 'border-zinc-800/50 bg-zinc-950/50 opacity-60'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-white truncate">{targetName}</div>
                        <div className="text-zinc-400 truncate">{summary}</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {onUpdateConstraint && (
                          <label className="flex items-center gap-1 text-[10px] text-zinc-400">
                            <span>Offset:</span>
                            <input
                              type="number"
                              step={1}
                              value={c.offsetMm ?? 0}
                              onChange={(e) =>
                                onUpdateConstraint(c.id, {
                                  offsetMm: Number(e.target.value) || 0,
                                })
                              }
                              className="w-16 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-right font-mono-num text-white"
                            />
                            <span>mm</span>
                          </label>
                        )}
                        {onUpdateConstraint && (
                          <button
                            type="button"
                            onClick={() => onUpdateConstraint(c.id, { enabled: !isEnabled })}
                            className="text-zinc-300 hover:text-amber-300 cursor-pointer"
                            title={isEnabled ? 'Wyłącz tymczasowo więz' : 'Włącz więz'}
                          >
                            {isEnabled ? (
                              <ToggleRight className="h-5 w-5 text-emerald-400" />
                            ) : (
                              <ToggleLeft className="h-5 w-5 text-zinc-500" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeleteConstraint(c.id)}
                          className="rounded-md p-1 text-zinc-400 hover:bg-red-500/15 hover:text-red-400 cursor-pointer"
                          aria-label="Usuń więz"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
