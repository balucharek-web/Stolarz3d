import type { FurniturePart } from '../../types/furniture';

/**
 * Keys that define a shared CAD Component Definition (instanced across all linked siblings).
 * Instance-specific placement (`id`, `position`, `rotation`, `groupId`, `hidden`, `locked`) stays independent!
 */
const COMPONENT_SHARED_KEYS: ReadonlyArray<keyof FurniturePart> = [
  'width',
  'height',
  'depth',
  'materialId',
  'surfaceFinish',
  'grainRotated',
  'edgeBanding',
  'cornerRadiusMm',
  'cutouts',
  'dadoGroove',
  'ledGroove',
  'miter45',
  'joinery',
  'beamCutStartDeg',
  'beamCutEndDeg',
  'beamCutAxis',
  'slopeTopLeft',
  'slopeTopRight',
  'slopeBottomLeft',
  'slopeBottomRight',
  'customPolygon',
  'customHoles',
  'archBeam',
  'hingeSide',
  'hingeCount',
  'handleSide',
  'handleStyle',
  'handlePitchMm',
  'handleOrientation',
];

/**
 * Links two or more parts into a shared CAD Component Definition (like SketchUp Components / Fusion Instances).
 * The first selected part acts as the master template if they don't already share a componentDefId.
 */
export function linkPartsAsComponent(
  parts: FurniturePart[],
  partIds: string[],
  customDefId?: string
): { parts: FurniturePart[]; componentDefId: string; linkedCount: number } {
  const idSet = new Set(partIds);
  const existingDefId = parts.find((p) => idSet.has(p.id) && p.componentDefId)?.componentDefId;
  const componentDefId =
    customDefId ??
    existingDefId ??
    `comp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  let linkedCount = 0;
  const next = parts.map((p) => {
    if (!idSet.has(p.id)) return p;
    linkedCount += 1;
    return { ...p, componentDefId };
  });

  return { parts: next, componentDefId, linkedCount };
}

/**
 * Detaches a single part instance from its shared Component Definition ("Make Unique").
 */
export function unlinkPartFromComponent(
  parts: FurniturePart[],
  partId: string
): FurniturePart[] {
  return parts.map((p) => {
    if (p.id !== partId || !p.componentDefId) return p;
    const clone = { ...p };
    delete clone.componentDefId;
    return clone;
  });
}

/**
 * Counts how many instances currently share a given Component Definition ID.
 */
export function countComponentInstances(
  parts: FurniturePart[],
  componentDefId?: string
): number {
  if (!componentDefId) return 0;
  let count = 0;
  for (const p of parts) {
    if (p.componentDefId === componentDefId) count += 1;
  }
  return count;
}

/**
 * Propagates any changed Component Definition fields from an edited instance (`nextPart`)
 * to all sibling instances sharing the same `componentDefId`, preserving each sibling's
 * independent `id`, `name`, `position`, `rotation`, `groupId`, and visibility.
 */
export function propagateComponentEdit(
  parts: FurniturePart[],
  editedPartId: string,
  prevPart: FurniturePart | undefined,
  nextPart: FurniturePart
): { parts: FurniturePart[]; propagatedCount: number } {
  const defId = nextPart.componentDefId;
  if (!defId) return { parts, propagatedCount: 0 };

  // Compute only the shared definition keys that actually changed between prevPart and nextPart
  const changedPatch: Partial<FurniturePart> = {};
  let hasSharedChange = false;

  for (const key of COMPONENT_SHARED_KEYS) {
    const prevVal = prevPart ? prevPart[key] : undefined;
    const nextVal = nextPart[key];
    const changed =
      prevVal !== nextVal &&
      JSON.stringify(prevVal ?? null) !== JSON.stringify(nextVal ?? null);
    if (changed) {
      (changedPatch as Record<string, unknown>)[key] =
        nextVal !== undefined && typeof nextVal === 'object'
          ? JSON.parse(JSON.stringify(nextVal))
          : nextVal;
      hasSharedChange = true;
    }
  }

  if (!hasSharedChange) {
    return { parts, propagatedCount: 0 };
  }

  let propagatedCount = 0;
  const updated = parts.map((p) => {
    if (p.id === editedPartId || p.componentDefId !== defId) return p;
    propagatedCount += 1;
    return {
      ...p,
      ...changedPatch,
    };
  });

  return { parts: updated, propagatedCount };
}
