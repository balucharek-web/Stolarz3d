/**
 * 3D Uniform Spatial Hash Grid for O(N) broad-phase AABB overlap candidate generation.
 * Dramatically accelerates collision detection and joint queries on large CAD assemblies (200-1000+ parts)
 * while producing the exact same overlapping pairs as a naive O(N^2) loop.
 */

export interface SpatialAabb {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

/**
 * Returns unique index pairs `[i, j]` (with `i < j`) whose AABBs overlap by strictly more than `toleranceMm`
 * on all 3 axes (or touch within `paddingMm` when `toleranceMm <= 0`).
 *
 * For very small scenes (`boxes.length <= 24`), falls back to a tight direct loop to avoid hash overhead.
 */
/**
 * Computes a robust spatial hash cell size using the true statistical median (50th percentile)
 * of part maximum extents rather than the arithmetic mean, preventing a single giant beam or
 * wall slab from skewing cell sizes and degrading broad-phase hashing toward O(N^2).
 */
export function computeMedianSpatialCellSize(
  boxes: SpatialAabb[],
  skipPredicate?: (index: number) => boolean
): number {
  const extents: number[] = [];
  for (let i = 0; i < boxes.length; i++) {
    if (skipPredicate?.(i)) continue;
    const b = boxes[i];
    const ex = Math.max(10, b.maxX - b.minX);
    const ey = Math.max(10, b.maxY - b.minY);
    const ez = Math.max(10, b.maxZ - b.minZ);
    extents.push(Math.max(ex, ey, ez));
  }
  if (extents.length === 0) return 600;
  extents.sort((a, b) => a - b);
  const mid = extents.length >> 1;
  const medianDim =
    extents.length % 2 === 1 ? extents[mid] : (extents[mid - 1] + extents[mid]) * 0.5;
  return Math.max(250, Math.min(1800, Math.round(medianDim * 0.9)));
}

export function collectBroadPhasePairs(
  boxes: SpatialAabb[],
  toleranceMm = 0,
  skipPredicate?: (index: number) => boolean
): Array<[number, number]> {
  const n = boxes.length;
  const pairs: Array<[number, number]> = [];
  if (n < 2) return pairs;

  const overlaps = (a: SpatialAabb, b: SpatialAabb): boolean => {
    const dx = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
    if (dx <= toleranceMm) return false;
    const dy = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
    if (dy <= toleranceMm) return false;
    const dz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
    return dz > toleranceMm;
  };

  // For tiny scenes, direct loop is faster than hashing cells
  if (n <= 24) {
    for (let i = 0; i < n; i++) {
      if (skipPredicate?.(i)) continue;
      const a = boxes[i];
      for (let j = i + 1; j < n; j++) {
        if (skipPredicate?.(j)) continue;
        if (overlaps(a, boxes[j])) {
          pairs.push([i, j]);
        }
      }
    }
    return pairs;
  }

  // Adaptive cell size derived from true median part extent (outlier-resistant breakdown point 50%)
  const cellSize = computeMedianSpatialCellSize(boxes, skipPredicate);
  const invCell = 1 / cellSize;
  const pad = toleranceMm < 0 ? -toleranceMm : 0;

  const grid = new Map<string, number[]>();
  const largeIndices: number[] = [];

  for (let i = 0; i < n; i++) {
    if (skipPredicate?.(i)) continue;
    const b = boxes[i];
    const cx0 = Math.floor((b.minX - pad) * invCell);
    const cx1 = Math.floor((b.maxX + pad) * invCell);
    const cy0 = Math.floor((b.minY - pad) * invCell);
    const cy1 = Math.floor((b.maxY + pad) * invCell);
    const cz0 = Math.floor((b.minZ - pad) * invCell);
    const cz1 = Math.floor((b.maxZ + pad) * invCell);

    const cellSpan = (cx1 - cx0 + 1) * (cy1 - cy0 + 1) * (cz1 - cz0 + 1);
    // Avoid blowing up cell lists for giant beams/floor slabs spanning > 64 cells
    if (cellSpan > 64) {
      largeIndices.push(i);
      continue;
    }

    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        for (let cz = cz0; cz <= cz1; cz++) {
          const key = `${cx},${cy},${cz}`;
          let bucket = grid.get(key);
          if (!bucket) {
            bucket = [];
            grid.set(key, bucket);
          }
          bucket.push(i);
        }
      }
    }
  }

  const seen = new Set<number>();
  const recordIfOverlap = (aIdx: number, bIdx: number) => {
    const i = aIdx < bIdx ? aIdx : bIdx;
    const j = aIdx < bIdx ? bIdx : aIdx;
    const pairKey = i * n + j;
    if (seen.has(pairKey)) return;
    seen.add(pairKey);
    if (overlaps(boxes[i], boxes[j])) {
      pairs.push([i, j]);
    }
  };

  for (const bucket of grid.values()) {
    const len = bucket.length;
    if (len < 2) continue;
    for (let a = 0; a < len; a++) {
      for (let b = a + 1; b < len; b++) {
        recordIfOverlap(bucket[a], bucket[b]);
      }
    }
  }

  // Test giant parts against all active parts cleanly
  if (largeIndices.length > 0) {
    for (const li of largeIndices) {
      for (let j = 0; j < n; j++) {
        if (li === j || skipPredicate?.(j)) continue;
        recordIfOverlap(li, j);
      }
    }
  }

  return pairs;
}
