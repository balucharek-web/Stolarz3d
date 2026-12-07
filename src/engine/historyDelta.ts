import type {
  Fastener,
  FurniturePart,
  FurnitureProject,
  PartConstraint,
} from '../types/furniture';

/**
 * Bidirectional delta-patch record for memory-efficient CAD Undo/Redo.
 * Instead of retaining 30+ full project deep-clones, each step records ONLY
 * the parts, fasteners, constraints, and metadata fields that actually changed.
 */
export interface ProjectDeltaEntry {
  label: string;
  timestamp: number;
  partsAdded: FurniturePart[];
  partsRemoved: FurniturePart[];
  partsUpdated: Array<{ before: FurniturePart; after: FurniturePart }>;
  /** Preserves original part order only if order changed without add/remove */
  partOrderBefore?: string[];
  partOrderAfter?: string[];
  fastenersChanged?: { before: Fastener[]; after: Fastener[] };
  constraintsChanged?: {
    before: PartConstraint[] | undefined;
    after: PartConstraint[] | undefined;
  };
  roomChanged?: {
    before: FurnitureProject['room'];
    after: FurnitureProject['room'];
  };
  configsChanged?: {
    before: Pick<FurnitureProject, 'cabinetConfigs' | 'timberConfigs' | 'roofConfigs'>;
    after: Pick<FurnitureProject, 'cabinetConfigs' | 'timberConfigs' | 'roofConfigs'>;
  };
  nameChanged?: { before: string; after: string };
}

function fastJsonEq(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined || a === null || b === null) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Computes a minimal bidirectional diff between `before` and `after`.
 * Returns `null` if the two project states are structurally identical.
 */
export function computeProjectDelta(
  before: FurnitureProject,
  after: FurnitureProject,
  label = 'Edycja projektu'
): ProjectDeltaEntry | null {
  const beforeMap = new Map<string, FurniturePart>();
  for (const p of before.parts) beforeMap.set(p.id, p);

  const afterMap = new Map<string, FurniturePart>();
  for (const p of after.parts) afterMap.set(p.id, p);

  const partsAdded: FurniturePart[] = [];
  const partsRemoved: FurniturePart[] = [];
  const partsUpdated: Array<{ before: FurniturePart; after: FurniturePart }> = [];

  for (const p of after.parts) {
    const prev = beforeMap.get(p.id);
    if (!prev) {
      partsAdded.push(p);
    } else if (prev !== p && !fastJsonEq(prev, p)) {
      partsUpdated.push({ before: prev, after: p });
    }
  }

  for (const p of before.parts) {
    if (!afterMap.has(p.id)) {
      partsRemoved.push(p);
    }
  }

  let orderChanged = false;
  if (partsAdded.length === 0 && partsRemoved.length === 0 && before.parts.length === after.parts.length) {
    for (let i = 0; i < before.parts.length; i++) {
      if (before.parts[i].id !== after.parts[i].id) {
        orderChanged = true;
        break;
      }
    }
  }

  const fastenersDiff =
    before.fasteners !== after.fasteners && !fastJsonEq(before.fasteners, after.fasteners)
      ? { before: before.fasteners, after: after.fasteners }
      : undefined;

  const constraintsDiff =
    before.constraints !== after.constraints && !fastJsonEq(before.constraints, after.constraints)
      ? { before: before.constraints, after: after.constraints }
      : undefined;

  const roomDiff =
    before.room !== after.room && !fastJsonEq(before.room, after.room)
      ? { before: before.room, after: after.room }
      : undefined;

  const configsBefore = {
    cabinetConfigs: before.cabinetConfigs,
    timberConfigs: before.timberConfigs,
    roofConfigs: before.roofConfigs,
  };
  const configsAfter = {
    cabinetConfigs: after.cabinetConfigs,
    timberConfigs: after.timberConfigs,
    roofConfigs: after.roofConfigs,
  };
  const configsDiff =
    (before.cabinetConfigs !== after.cabinetConfigs ||
      before.timberConfigs !== after.timberConfigs ||
      before.roofConfigs !== after.roofConfigs) &&
    !fastJsonEq(configsBefore, configsAfter)
      ? { before: configsBefore, after: configsAfter }
      : undefined;

  const nameDiff =
    before.name !== after.name ? { before: before.name, after: after.name } : undefined;

  const hasAnyChange =
    partsAdded.length > 0 ||
    partsRemoved.length > 0 ||
    partsUpdated.length > 0 ||
    orderChanged ||
    Boolean(fastenersDiff) ||
    Boolean(constraintsDiff) ||
    Boolean(roomDiff) ||
    Boolean(configsDiff) ||
    Boolean(nameDiff);

  if (!hasAnyChange) return null;

  return {
    label,
    timestamp: Date.now(),
    partsAdded,
    partsRemoved,
    partsUpdated,
    ...(orderChanged
      ? {
          partOrderBefore: before.parts.map((p) => p.id),
          partOrderAfter: after.parts.map((p) => p.id),
        }
      : {}),
    ...(fastenersDiff ? { fastenersChanged: fastenersDiff } : {}),
    ...(constraintsDiff ? { constraintsChanged: constraintsDiff } : {}),
    ...(roomDiff ? { roomChanged: roomDiff } : {}),
    ...(configsDiff ? { configsChanged: configsDiff } : {}),
    ...(nameDiff ? { nameChanged: nameDiff } : {}),
  };
}

/**
 * Applies a ProjectDeltaEntry in either the `'undo'` (backward) or `'redo'` (forward) direction.
 */
export function applyProjectDelta(
  current: FurnitureProject,
  delta: ProjectDeltaEntry,
  direction: 'undo' | 'redo'
): FurnitureProject {
  const isUndo = direction === 'undo';

  const toRemoveIds = new Set(
    (isUndo ? delta.partsAdded : delta.partsRemoved).map((p) => p.id)
  );
  const toAdd = isUndo ? delta.partsRemoved : delta.partsAdded;
  const updateMap = new Map<string, FurniturePart>();
  for (const u of delta.partsUpdated) {
    const target = isUndo ? u.before : u.after;
    updateMap.set(target.id, target);
  }

  let nextParts = current.parts
    .filter((p) => !toRemoveIds.has(p.id))
    .map((p) => updateMap.get(p.id) ?? p);

  if (toAdd.length > 0) {
    nextParts = [...nextParts, ...toAdd];
  }

  const targetOrder = isUndo ? delta.partOrderBefore : delta.partOrderAfter;
  if (targetOrder && targetOrder.length === nextParts.length) {
    const byId = new Map(nextParts.map((p) => [p.id, p]));
    const reordered: FurniturePart[] = [];
    for (const id of targetOrder) {
      const p = byId.get(id);
      if (p) reordered.push(p);
    }
    if (reordered.length === nextParts.length) {
      nextParts = reordered;
    }
  }

  const next: FurnitureProject = {
    ...current,
    parts: nextParts,
    updatedAt: Date.now(),
  };

  if (delta.fastenersChanged) {
    next.fasteners = isUndo ? delta.fastenersChanged.before : delta.fastenersChanged.after;
  }
  if (delta.constraintsChanged) {
    next.constraints = isUndo
      ? delta.constraintsChanged.before
      : delta.constraintsChanged.after;
  }
  if (delta.roomChanged) {
    next.room = isUndo ? delta.roomChanged.before : delta.roomChanged.after;
  }
  if (delta.configsChanged) {
    const cfg = isUndo ? delta.configsChanged.before : delta.configsChanged.after;
    next.cabinetConfigs = cfg.cabinetConfigs;
    next.timberConfigs = cfg.timberConfigs;
    next.roofConfigs = cfg.roofConfigs;
  }
  if (delta.nameChanged) {
    next.name = isUndo ? delta.nameChanged.before : delta.nameChanged.after;
  }

  return next;
}

/**
 * Infers a clean, human-readable Polish Undo/Redo label directly from a delta entry.
 */
export function describeProjectDelta(delta: ProjectDeltaEntry): string {
  if (delta.label && delta.label !== 'Edycja projektu') return delta.label;
  if (delta.roomChanged) return 'Zmiana pomieszczenia';
  if (delta.constraintsChanged && delta.partsUpdated.length === 0 && delta.partsAdded.length === 0) {
    return 'Zmiana więzów';
  }
  if (delta.partsAdded.length > 0 && delta.partsRemoved.length === 0) {
    return delta.partsAdded.length === 1
      ? `Dodano: ${delta.partsAdded[0].name}`
      : `Dodano ${delta.partsAdded.length} elem.`;
  }
  if (delta.partsRemoved.length > 0 && delta.partsAdded.length === 0) {
    return delta.partsRemoved.length === 1
      ? `Usunięto: ${delta.partsRemoved[0].name}`
      : `Usunięto ${delta.partsRemoved.length} elem.`;
  }
  if (delta.partsUpdated.length === 1) {
    return `Edycja: ${delta.partsUpdated[0].after.name}`;
  }
  if (delta.partsUpdated.length > 1) {
    return `Edycja ${delta.partsUpdated.length} elem.`;
  }
  if (delta.fastenersChanged) {
    const diff = delta.fastenersChanged.after.length - delta.fastenersChanged.before.length;
    if (diff > 0) return `Dodano ${diff} łączników`;
    if (diff < 0) return `Usunięto ${Math.abs(diff)} łączników`;
    return 'Zmiana łączników';
  }
  return 'Edycja projektu';
}
