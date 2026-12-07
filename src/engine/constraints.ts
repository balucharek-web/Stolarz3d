import type {
  FurniturePart,
  PartConstraint,
  PartConstraintEdge,
} from '../types/furniture';
import { getPartWorldBox, type WorldBox } from './carpentry';

export interface ConstraintSolveResult {
  parts: FurniturePart[];
  changedPartIds: Set<string>;
  iterations: number;
}

function getEdgeValue(box: WorldBox, edge: PartConstraintEdge): number {
  return box[edge];
}

function getEdgeAxis(edge: PartConstraintEdge): 0 | 1 | 2 {
  if (edge === 'minX' || edge === 'maxX') return 0;
  if (edge === 'minY' || edge === 'maxY') return 1;
  return 2;
}

function roundMm(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Prunes any constraints whose referenced parts no longer exist in the scene.
 */
export function pruneOrphanConstraints(
  parts: FurniturePart[],
  constraints?: PartConstraint[]
): PartConstraint[] | undefined {
  if (!constraints || constraints.length === 0) return undefined;
  const ids = new Set(parts.map((p) => p.id));
  const kept = constraints.filter(
    (c) =>
      ids.has(c.targetPartId) &&
      ids.has(c.anchorPartId) &&
      c.targetPartId !== c.anchorPartId &&
      (!c.secondaryAnchorPartId || ids.has(c.secondaryAnchorPartId))
  );
  return kept.length > 0 ? kept : undefined;
}

/**
 * Iterative geometric Constraint Solver (Relaxation / Gauss-Seidel propagation with cycle guard).
 * Whenever any anchor part is moved or resized, all dependent parts (`targetPartId`) automatically
 * update their position or span length so parametric mates stay exact to 0.1 mm.
 */
export function solvePartConstraints(
  parts: FurniturePart[],
  constraints?: PartConstraint[],
  maxIterations = 6
): ConstraintSolveResult {
  if (!constraints || constraints.length === 0) {
    return { parts, changedPartIds: new Set(), iterations: 0 };
  }

  const activeConstraints = constraints.filter((c) => c.enabled !== false);
  if (activeConstraints.length === 0) {
    return { parts, changedPartIds: new Set(), iterations: 0 };
  }

  const working = parts.map((p) => p);
  const indexById = new Map<string, number>();
  working.forEach((p, i) => indexById.set(p.id, i));

  const changedPartIds = new Set<string>();
  let iterations = 0;

  for (let iter = 0; iter < maxIterations; iter++) {
    let anyMovedThisPass = false;
    iterations = iter + 1;

    for (const c of activeConstraints) {
      const targetIdx = indexById.get(c.targetPartId);
      const anchorIdx = indexById.get(c.anchorPartId);
      if (targetIdx === undefined || anchorIdx === undefined || targetIdx === anchorIdx) {
        continue;
      }

      const target = working[targetIdx];
      const anchor = working[anchorIdx];
      const tBox = getPartWorldBox(target);
      const aBox = getPartWorldBox(anchor);

      if (c.kind === 'rest_on_top') {
        const desiredMinY = aBox.maxY + (c.offsetMm ?? 0);
        const dy = desiredMinY - tBox.minY;
        if (Math.abs(dy) > 0.05) {
          working[targetIdx] = {
            ...target,
            position: [
              target.position[0],
              roundMm(target.position[1] + dy),
              target.position[2],
            ],
          };
          changedPartIds.add(target.id);
          anyMovedThisPass = true;
        }
      } else if (c.kind === 'face_offset') {
        const anchorEdge = c.anchorEdge ?? 'minX';
        const targetEdge = c.targetEdge ?? anchorEdge;
        const axis = getEdgeAxis(targetEdge);
        if (getEdgeAxis(anchorEdge) !== axis) continue;

        const desiredVal = getEdgeValue(aBox, anchorEdge) + (c.offsetMm ?? 0);
        const currentVal = getEdgeValue(tBox, targetEdge);
        const delta = desiredVal - currentVal;
        if (Math.abs(delta) > 0.05) {
          const nextPos: [number, number, number] = [...target.position];
          nextPos[axis] = roundMm(nextPos[axis] + delta);
          working[targetIdx] = { ...target, position: nextPos };
          changedPartIds.add(target.id);
          anyMovedThisPass = true;
        }
      } else if (c.kind === 'align_center') {
        const axis = c.axis ?? 'x';
        const axisIdx = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
        const aCenter =
          axis === 'x'
            ? (aBox.minX + aBox.maxX) * 0.5
            : axis === 'y'
              ? (aBox.minY + aBox.maxY) * 0.5
              : (aBox.minZ + aBox.maxZ) * 0.5;
        const tCenter =
          axis === 'x'
            ? (tBox.minX + tBox.maxX) * 0.5
            : axis === 'y'
              ? (tBox.minY + tBox.maxY) * 0.5
              : (tBox.minZ + tBox.maxZ) * 0.5;
        const delta = aCenter + (c.offsetMm ?? 0) - tCenter;
        if (Math.abs(delta) > 0.05) {
          const nextPos: [number, number, number] = [...target.position];
          nextPos[axisIdx] = roundMm(nextPos[axisIdx] + delta);
          working[targetIdx] = { ...target, position: nextPos };
          changedPartIds.add(target.id);
          anyMovedThisPass = true;
        }
      } else if (c.kind === 'span_between' && c.secondaryAnchorPartId) {
        const secIdx = indexById.get(c.secondaryAnchorPartId);
        if (secIdx === undefined || secIdx === targetIdx || secIdx === anchorIdx) continue;
        const secBox = getPartWorldBox(working[secIdx]);
        const axis = c.axis ?? 'x';

        // Compute clear span between the two anchors along `axis`
        let gapMin: number;
        let gapMax: number;
        if (axis === 'x') {
          const left = aBox.maxX <= secBox.minX ? aBox : secBox;
          const right = left === aBox ? secBox : aBox;
          gapMin = left.maxX;
          gapMax = right.minX;
        } else if (axis === 'z') {
          const back = aBox.maxZ <= secBox.minZ ? aBox : secBox;
          const front = back === aBox ? secBox : aBox;
          gapMin = back.maxZ;
          gapMax = front.minZ;
        } else {
          const bot = aBox.maxY <= secBox.minY ? aBox : secBox;
          const top = bot === aBox ? secBox : aBox;
          gapMin = bot.maxY;
          gapMax = top.minY;
        }

        const clearance = c.offsetMm ?? 0;
        const desiredSpan = Math.max(20, roundMm(gapMax - gapMin - clearance * 2));
        const desiredCenter = roundMm((gapMin + gapMax) * 0.5);

        // Only adjust axis-aligned (unrotated or 90-deg yaw) parts cleanly
        const ryNorm = ((Math.round(target.rotation[1]) % 360) + 360) % 360;
        const rxNorm = ((Math.round(target.rotation[0]) % 360) + 360) % 360;
        const rzNorm = ((Math.round(target.rotation[2]) % 360) + 360) % 360;

        if (rxNorm === 0 && rzNorm === 0 && (ryNorm === 0 || ryNorm === 90 || ryNorm === 180 || ryNorm === 270)) {
          const axisIdx = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
          const currentCenter =
            axis === 'x'
              ? (tBox.minX + tBox.maxX) * 0.5
              : axis === 'y'
                ? (tBox.minY + tBox.maxY) * 0.5
                : (tBox.minZ + tBox.maxZ) * 0.5;

          let nextWidth = target.width;
          let nextHeight = target.height;
          let nextDepth = target.depth;
          if (axis === 'y') {
            nextHeight = desiredSpan;
          } else if (
            (axis === 'x' && (ryNorm === 0 || ryNorm === 180)) ||
            (axis === 'z' && (ryNorm === 90 || ryNorm === 270))
          ) {
            nextWidth = desiredSpan;
          } else {
            nextDepth = desiredSpan;
          }

          const deltaCenter = desiredCenter - currentCenter;
          if (
            Math.abs(deltaCenter) > 0.05 ||
            Math.abs(nextWidth - target.width) > 0.05 ||
            Math.abs(nextHeight - target.height) > 0.05 ||
            Math.abs(nextDepth - target.depth) > 0.05
          ) {
            const nextPos: [number, number, number] = [...target.position];
            nextPos[axisIdx] = roundMm(nextPos[axisIdx] + deltaCenter);
            working[targetIdx] = {
              ...target,
              width: nextWidth,
              height: nextHeight,
              depth: nextDepth,
              position: nextPos,
            };
            changedPartIds.add(target.id);
            anyMovedThisPass = true;
          }
        }
      }
    }

    if (!anyMovedThisPass) break;
  }

  return {
    parts: changedPartIds.size > 0 ? working : parts,
    changedPartIds,
    iterations,
  };
}

/**
 * Helper to create a clean `face_offset` constraint that preserves the current geometric
 * distance between the nearest corresponding edges of `target` and `anchor` along X or Z.
 * Ideal for locking table legs to stay e.g. 40 mm inset from a tabletop's edges when the tabletop resizes!
 */
export function buildInsetEdgeConstraints(
  target: FurniturePart,
  anchor: FurniturePart
): PartConstraint[] {
  const tBox = getPartWorldBox(target);
  const aBox = getPartWorldBox(anchor);
  const tCx = (tBox.minX + tBox.maxX) * 0.5;
  const aCx = (aBox.minX + aBox.maxX) * 0.5;
  const tCz = (tBox.minZ + tBox.maxZ) * 0.5;
  const aCz = (aBox.minZ + aBox.maxZ) * 0.5;

  const xEdge: PartConstraintEdge = tCx <= aCx ? 'minX' : 'maxX';
  const zEdge: PartConstraintEdge = tCz <= aCz ? 'minZ' : 'maxZ';
  const offsetX = roundMm(tBox[xEdge] - aBox[xEdge]);
  const offsetZ = roundMm(tBox[zEdge] - aBox[zEdge]);

  const uid = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  return [
    {
      id: `cstr_x_${uid}`,
      kind: 'face_offset',
      targetPartId: target.id,
      anchorPartId: anchor.id,
      anchorEdge: xEdge,
      targetEdge: xEdge,
      offsetMm: offsetX,
      enabled: true,
      label: `Odsunięcie ${xEdge === 'minX' ? 'lewej' : 'prawej'} krawędzi (${Math.abs(offsetX)} mm)`,
    },
    {
      id: `cstr_z_${uid}`,
      kind: 'face_offset',
      targetPartId: target.id,
      anchorPartId: anchor.id,
      anchorEdge: zEdge,
      targetEdge: zEdge,
      offsetMm: offsetZ,
      enabled: true,
      label: `Odsunięcie ${zEdge === 'minZ' ? 'tylnej' : 'przedniej'} krawędzi (${Math.abs(offsetZ)} mm)`,
    },
  ];
}

export function formatConstraintSummary(
  c: PartConstraint,
  partNameById: Map<string, string>
): string {
  const anchorName = partNameById.get(c.anchorPartId) ?? 'Element';
  const secName = c.secondaryAnchorPartId
    ? (partNameById.get(c.secondaryAnchorPartId) ?? 'Element 2')
    : '';
  if (c.kind === 'rest_on_top') {
    const gap = c.offsetMm ? ` (+${c.offsetMm} mm)` : '';
    return `Leży na wierzchu: ${anchorName}${gap}`;
  }
  if (c.kind === 'align_center') {
    const ax = (c.axis ?? 'x').toUpperCase();
    return `Wspólna oś ${ax} z: ${anchorName}`;
  }
  if (c.kind === 'span_between') {
    const ax = (c.axis ?? 'x').toUpperCase();
    return `Rozciągnięty (${ax}) między ${anchorName} ↔ ${secName}`;
  }
  const edgeNames: Record<PartConstraintEdge, string> = {
    minX: 'lewa krawędź',
    maxX: 'prawa krawędź',
    minY: 'dół',
    maxY: 'góra',
    minZ: 'tył',
    maxZ: 'przód',
  };
  const edgeLabel = edgeNames[c.anchorEdge ?? 'minX'];
  const off = c.offsetMm ?? 0;
  return `${edgeLabel} względem ${anchorName} (${off >= 0 ? '+' : ''}${off} mm)`;
}
