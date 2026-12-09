import * as THREE from 'three';
import polygonClipping from 'polygon-clipping';
import {
  SCREW_MAP,
  SNOW_ZONE_LOAD_KN_M2,
  type ArchCutoutStyle,
  type CutoutOpenEdge,
  type Fastener,
  type FitTargetMode,
  type FitTargetScope,
  type FurniturePart,
  type HandleSide,
  type MaterialId,
  type PartCutout,
  type Region3DPlacement,
  type Region3DSelection,
  type RoomConfig,
  type SnowLoadZone,
  type StandaloneRoofConfig,
  type TimberStructureConfig,
} from '../types/furniture';
import {
  computeWallSegments,
  doesBoxIntersectRoomDoorSwing,
  findNearestWallSegment,
  getEffectiveRoomWallSlopes,
  getRoomCeilingHeightAtXZ,
  getRoomDoorSwingBox,
  getRoomPolygonPoints,
  getWallObstacleWorldBox,
  pointInPolygonXZ,
} from './roomGeometry';
import {
  buildArchBeamPolygon2D,
  getCutoutOutlinePointsMm,
  getPanelOuterPolygonWithCutoutsMm,
  sampleArchCurve2D,
} from './geometry';
import { collectBroadPhasePairs } from './spatialHash';
import {
  buildPartObb,
  getPartQuaternion,
  matrix4ToPartPose,
  obbOverlapSatMm,
  partToMatrix4,
  quaternionToCanonicalEulerDeg,
  rotatePartAroundWorldAxis,
  type PartObb,
} from './cad/mathTransforms';
import {
  buildNarrowPhaseWorldTriangles,
  exactMeshNarrowPhaseOverlap,
  type Tri3D,
} from './cad/exactNarrowPhase';
export {
  buildPartObb,
  getPartQuaternion,
  matrix4ToPartPose,
  obbOverlapSatMm,
  partToMatrix4,
  quaternionToCanonicalEulerDeg,
  rotatePartAroundWorldAxis,
  type PartObb,
};
export {
  countComponentInstances,
  linkPartsAsComponent,
  propagateComponentEdit,
  unlinkPartFromComponent,
} from './cad/components';

export interface WorldBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface SnapResult {
  position: [number, number, number];
  snappedAxes: { x: boolean; y: boolean; z: boolean };
}

export interface CollisionPair {
  aId: string;
  bId: string;
  aName: string;
  bName: string;
  overlapMm: number;
}

export interface CollisionReport {
  collidingIds: Set<string>;
  pairs: CollisionPair[];
}

export type FastenerAuditStatus = 'ok' | 'through' | 'air';

export interface FastenerAudit {
  fastenerId: string;
  status: FastenerAuditStatus;
  reason: string;
  targetPartName?: string;
  embedDepthMm?: number;
}

export interface ClearanceGuide {
  direction: 'up' | 'down' | 'left' | 'right' | 'back';
  distanceMm: number;
  startWorld: [number, number, number];
  endWorld: [number, number, number];
  targetName: string;
  targetPartId?: string;
  isSameGroup?: boolean;
}

export interface SawCutAngle {
  label: string;
  interiorDeg: number;
  sawMiterDeg: number;
}

const DEG2RAD = Math.PI / 180;

/**
 * Centers and scales a custom 2D polygon to match part.width × part.height (mm),
 * identical to buildPartGeometry in geometry.ts so physics & 3D mesh never drift.
 */
export function getNormalizedCustomPolygon(
  part: FurniturePart
): [number, number][] | null {
  if (part.kind !== 'custom') {
    return null;
  }
  if (part.archBeam) {
    return buildArchBeamPolygon2D(
      Math.max(40, part.width),
      Math.max(30, part.height),
      Math.max(10, part.archBeam.beamWidthMm),
      part.archBeam.style,
      28
    );
  }
  if (!part.customPolygon || part.customPolygon.length < 3) {
    return null;
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [px, py] of part.customPolygon) {
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  const rawW = Math.max(10, maxX - minX);
  const rawH = Math.max(10, maxY - minY);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const scaleX = Math.max(6, part.width) / rawW;
  const scaleY = Math.max(6, part.height) / rawH;
  return part.customPolygon.map(([px, py]) => [
    (px - cx) * scaleX,
    (py - cy) * scaleY,
  ]);
}

/**
 * Exact world-space AABB for any part (rectangular, sloped, or custom 2D polygon).
 */
export function getPartWorldBox(
  part: FurniturePart,
  overridePosition?: [number, number, number]
): WorldBox {
  const pos = overridePosition ?? part.position;
  const quat = getPartQuaternion(part);
  const hz = part.depth / 2;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  const v = new THREE.Vector3();

  const includeLocal = (lx: number, ly: number, lz: number) => {
    v.set(lx, ly, lz).applyQuaternion(quat);
    const wx = v.x + pos[0];
    const wy = v.y + pos[1];
    const wz = v.z + pos[2];
    if (wx < minX) minX = wx;
    if (wx > maxX) maxX = wx;
    if (wy < minY) minY = wy;
    if (wy > maxY) maxY = wy;
    if (wz < minZ) minZ = wz;
    if (wz > maxZ) maxZ = wz;
  };

  const normalizedPoly = getNormalizedCustomPolygon(part);
  if (normalizedPoly) {
    for (const [px, py] of normalizedPoly) {
      includeLocal(px, py, -hz);
      includeLocal(px, py, hz);
    }
  } else if (part.kind === 'sloped') {
    const hw = part.width / 2;
    const hh = part.height / 2;
    const tl = Math.min(part.height - 20, Math.max(0, part.slopeTopLeft ?? 0));
    const tr = Math.min(part.height - 20, Math.max(0, part.slopeTopRight ?? 0));
    const bl = Math.min(part.height - 20, Math.max(0, part.slopeBottomLeft ?? 0));
    const br = Math.min(part.height - 20, Math.max(0, part.slopeBottomRight ?? 0));
    const corners: [number, number][] = [
      [-hw, -hh + bl],
      [hw, -hh + br],
      [hw, hh - tr],
      [-hw, hh - tl],
    ];
    for (const [cx, cy] of corners) {
      includeLocal(cx, cy, -hz);
      includeLocal(cx, cy, hz);
    }
  } else {
    const hw = part.width / 2;
    const hh = part.height / 2;
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          includeLocal(sx * hw, sy * hh, sz * hz);
        }
      }
    }
  }

  return { minX, maxX, minY, maxY, minZ, maxZ };
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) return (px - ax) * (px - ax) + (py - ay) * (py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return (px - cx) * (px - cx) + (py - cy) * (py - cy);
}

/**
 * Ray-casting point-in-polygon check with signed boundary tolerance (mm).
 * - toleranceMm >= 0: points within `toleranceMm` of any edge count as INSIDE.
 * - toleranceMm < 0: points within `|toleranceMm|` of any edge count as OUTSIDE (strict interior).
 */
export function isPointInPolygon2D(
  px: number,
  py: number,
  poly: [number, number][],
  toleranceMm = 0.5
): boolean {
  const n = poly.length;
  if (n < 3) return false;
  const tolSq = toleranceMm * toleranceMm;

  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (pointToSegmentDistSq(px, py, xj, yj, xi, yi) <= tolSq) {
      return toleranceMm >= 0;
    }
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Checks if a world-space point (mm) lies inside the solid volume of a part.
 * Supports rectangular panels, sloped trapezoids, arbitrary custom 2D shapes,
 * CSG customHoles, and internal/open-edge cutouts (rect, circle, oval, arch).
 */
export function isWorldPointInsidePart(
  worldPoint: THREE.Vector3,
  part: FurniturePart,
  toleranceMm = 0.5
): boolean {
  const invQuat = getPartQuaternion(part).invert();
  const local = worldPoint
    .clone()
    .sub(new THREE.Vector3(part.position[0], part.position[1], part.position[2]))
    .applyQuaternion(invQuat);

  const hasCutouts = Boolean(part.cutouts && part.cutouts.length > 0);
  const hz = part.depth / 2 + toleranceMm;
  if (Math.abs(local.z) > hz) return false;

  const normalizedPoly = getNormalizedCustomPolygon(part);
  if (normalizedPoly) {
    if (!isPointInPolygon2D(local.x, local.y, normalizedPoly, toleranceMm)) {
      return false;
    }
    if (
      part.customHoles &&
      part.customHoles.length > 0 &&
      part.customPolygon &&
      part.customPolygon.length >= 3
    ) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const [px, py] of part.customPolygon) {
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
      const rawW = Math.max(10, maxX - minX);
      const rawH = Math.max(10, maxY - minY);
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const scaleX = Math.max(6, part.width) / rawW;
      const scaleY = Math.max(6, part.height) / rawH;
      const holeShrink = -Math.max(0.2, Math.min(0.8, Math.abs(toleranceMm)));
      for (const rawHole of part.customHoles) {
        if (!rawHole || rawHole.length < 3) continue;
        const normHole: [number, number][] = rawHole.map(([px, py]) => [
          (px - cx) * scaleX,
          (py - cy) * scaleY,
        ]);
        if (isPointInPolygon2D(local.x, local.y, normHole, holeShrink)) {
          return false;
        }
      }
    }
    if (hasCutouts && part.cutouts) {
      const holeShrink = -Math.max(0.2, Math.min(0.8, Math.abs(toleranceMm)));
      for (const c of part.cutouts) {
        if (c.openEdge && c.openEdge !== 'none') continue;
        const cPoly = getCutoutOutlinePointsMm(c, part.width, part.height, 20);
        if (cPoly.length >= 3 && isPointInPolygon2D(local.x, local.y, cPoly, holeShrink)) {
          return false;
        }
      }
    }
    return true;
  }

  const hw = part.width / 2;
  const hh = part.height / 2;
  if (Math.abs(local.x) > hw + toleranceMm) return false;

  if (part.kind === 'sloped') {
    const u = Math.max(0, Math.min(1, (local.x + hw) / Math.max(1, part.width)));
    const tl = Math.min(part.height - 20, Math.max(0, part.slopeTopLeft ?? 0));
    const tr = Math.min(part.height - 20, Math.max(0, part.slopeTopRight ?? 0));
    const bl = Math.min(part.height - 20, Math.max(0, part.slopeBottomLeft ?? 0));
    const br = Math.min(part.height - 20, Math.max(0, part.slopeBottomRight ?? 0));
    const yTop = hh - (tl * (1 - u) + tr * u);
    const yBot = -hh + (bl * (1 - u) + br * u);
    if (local.y < yBot - toleranceMm || local.y > yTop + toleranceMm) return false;
    if (hasCutouts && part.cutouts) {
      const holeShrink = -Math.max(0.2, Math.min(0.8, Math.abs(toleranceMm)));
      for (const c of part.cutouts) {
        if (c.openEdge && c.openEdge !== 'none') continue;
        const cPoly = getCutoutOutlinePointsMm(c, part.width, part.height, 20);
        if (cPoly.length >= 3 && isPointInPolygon2D(local.x, local.y, cPoly, holeShrink)) {
          return false;
        }
      }
    }
    return true;
  }

  if (Math.abs(local.y) > hh + toleranceMm) return false;

  // Exact parallelogram / trapezoid check for mitered profiles and roof deck panels
  const canMiter =
    part.kind === 'profile' ||
    (part.kind === 'panel' &&
      !hasCutouts &&
      !(part.cornerRadiusMm && part.cornerRadiusMm > 0));
  if (
    canMiter &&
    (Math.abs(part.beamCutStartDeg ?? 0) > 0.2 || Math.abs(part.beamCutEndDeg ?? 0) > 0.2)
  ) {
    const cutStartDeg = Math.max(-60, Math.min(60, part.beamCutStartDeg ?? 0));
    const cutEndDeg = Math.max(-60, Math.min(60, part.beamCutEndDeg ?? 0));
    const tanStart = Math.tan((cutStartDeg * Math.PI) / 180);
    const tanEnd = Math.tan((cutEndDeg * Math.PI) / 180);

    let miterAxis: 'x' | 'y' | 'z';
    if (part.beamCutAxis === 'x' || part.beamCutAxis === 'y' || part.beamCutAxis === 'z') {
      miterAxis = part.beamCutAxis;
    } else if (part.kind === 'panel' && part.height <= part.width && part.height <= part.depth) {
      const absRx = Math.abs(part.rotation?.[0] ?? 0);
      const absRz = Math.abs(part.rotation?.[2] ?? 0);
      miterAxis = absRz >= absRx ? 'x' : 'z';
    } else if (part.width >= part.height && part.width >= part.depth) {
      miterAxis = 'x';
    } else if (part.height >= part.width && part.height >= part.depth) {
      miterAxis = 'y';
    } else {
      miterAxis = 'z';
    }

    if (miterAxis === 'x') {
      const maxShift = part.width * 0.48;
      const dxStart = Math.max(-maxShift, Math.min(maxShift, part.height * tanStart));
      const dxEnd = Math.max(-maxShift, Math.min(maxShift, part.height * tanEnd));
      const poly: [number, number][] = [
        [-hw + Math.max(0, dxStart), -hh],
        [hw - Math.max(0, dxEnd), -hh],
        [hw - Math.max(0, -dxEnd), hh],
        [-hw + Math.max(0, -dxStart), hh],
      ];
      return isPointInPolygon2D(local.x, local.y, poly, toleranceMm);
    }
    if (miterAxis === 'y') {
      const maxShift = part.height * 0.48;
      const dyStart = Math.max(-maxShift, Math.min(maxShift, part.width * tanStart));
      const dyEnd = Math.max(-maxShift, Math.min(maxShift, part.width * tanEnd));
      const poly: [number, number][] = [
        [-hw, -hh + Math.max(0, dyStart)],
        [hw, -hh + Math.max(0, -dyStart)],
        [hw, hh - Math.max(0, -dyEnd)],
        [-hw, hh - Math.max(0, dyEnd)],
      ];
      return isPointInPolygon2D(local.x, local.y, poly, toleranceMm);
    }
    const hd = part.depth / 2;
    const maxShift = part.depth * 0.48;
    const dzStart = Math.max(-maxShift, Math.min(maxShift, part.height * tanStart));
    const dzEnd = Math.max(-maxShift, Math.min(maxShift, part.height * tanEnd));
    const poly: [number, number][] = [
      [-hd + Math.max(0, dzStart), -hh],
      [hd - Math.max(0, dzEnd), -hh],
      [hd - Math.max(0, -dzEnd), hh],
      [-hd + Math.max(0, -dzStart), hh],
    ];
    return isPointInPolygon2D(local.z, local.y, poly, toleranceMm);
  }

  // Evaluate cutouts (including open-edge arched doorways and internal holes) on primary board face
  if (hasCutouts && part.cutouts) {
    let faceW = part.width;
    let faceH = part.height;
    let fu = local.x;
    let fv = local.y;
    if (part.height <= part.width && part.height <= part.depth) {
      // Extruded along Y (rotateX(-PI/2) maps shape (x, y) -> local (x, 0, -y))
      faceW = part.width;
      faceH = part.depth;
      fu = local.x;
      fv = -local.z;
    } else if (part.width < part.height && part.width < part.depth) {
      // Extruded along X (rotateY(PI/2) maps shape (x, y) -> local (0, y, -x))
      faceW = part.depth;
      faceH = part.height;
      fu = -local.z;
      fv = local.y;
    }

    const hasOpenEdge = part.cutouts.some((c) => c.openEdge && c.openEdge !== 'none');
    if (hasOpenEdge) {
      const outer = getPanelOuterPolygonWithCutoutsMm(
        faceW,
        faceH,
        part.cornerRadiusMm ?? 0,
        part.cutouts,
        24
      ).map(([px, py]): [number, number] => [px - faceW / 2, py - faceH / 2]);
      if (!isPointInPolygon2D(fu, fv, outer, toleranceMm)) {
        return false;
      }
    }

    const holeShrink = -Math.max(0.2, Math.min(0.8, Math.abs(toleranceMm)));
    for (const c of part.cutouts) {
      if (c.openEdge && c.openEdge !== 'none') continue;
      const cPoly = getCutoutOutlinePointsMm(c, faceW, faceH, 20);
      if (cPoly.length >= 3 && isPointInPolygon2D(fu, fv, cPoly, holeShrink)) {
        return false;
      }
    }
  }

  return true;
}

export interface SnapContactSeam {
  axis: 'x' | 'y' | 'z';
  coordMm: number;
  minA: number;
  maxA: number;
  minB: number;
  maxB: number;
}

export interface SnapAlignGuide2D {
  axis: 'x' | 'z';
  coordMm: number;
  fromMm: number;
  toMm: number;
}

export interface GroupSnapResult {
  deltaMm: [number, number, number];
  snappedAxes: { x: boolean; y: boolean; z: boolean };
  contactSeams: SnapContactSeam[];
  alignGuides: SnapAlignGuide2D[];
}

function boxesStrictlyOverlap3D(a: WorldBox, b: WorldBox, eps = 1.0): boolean {
  return (
    Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) > eps &&
    Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) > eps &&
    Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ) > eps
  );
}

function shiftWorldBox(b: WorldBox, dx: number, dy: number, dz: number): WorldBox {
  return {
    minX: b.minX + dx,
    maxX: b.maxX + dx,
    minY: b.minY + dy,
    maxY: b.maxY + dy,
    minZ: b.minZ + dz,
    maxZ: b.maxZ + dz,
  };
}

/**
 * Validates whether a face-to-face snap candidate (`d`) along one axis is geometrically valid:
 * - Separated boxes (approaching contact) are always valid within `thresholdMm`.
 * - Slightly penetrating boxes are valid ONLY if the moving box is on the matching side of `ob`
 *   and penetration does not exceed ~49% of the thinner member (prevents thin 18 mm side-by-side
 *   boards from being jerked sideways out of flush alignment).
 */
function isValidFaceContactCandidate(
  d: number,
  side: 'positive' | 'negative',
  movingMin: number,
  movingMax: number,
  obMin: number,
  obMax: number,
  thresholdMm: number
): boolean {
  if (Math.abs(d) > thresholdMm) return false;
  const movingSize = Math.max(1, movingMax - movingMin);
  const obSize = Math.max(1, obMax - obMin);
  const maxPenetration = Math.min(thresholdMm, Math.min(movingSize, obSize) * 0.49 + 1.5);
  const movingCenter = (movingMin + movingMax) * 0.5;
  const obCenter = (obMin + obMax) * 0.5;

  if (side === 'positive') {
    // movingMin -> obMax (moving box sits on +side of ob)
    if (d <= 0.001) return true; // separated or already touching
    return movingCenter >= obCenter - 0.5 && d <= maxPenetration;
  } else {
    // movingMax -> obMin (moving box sits on -side of ob)
    if (d >= -0.001) return true; // separated or already touching
    return movingCenter <= obCenter + 0.5 && -d <= maxPenetration;
  }
}

/**
 * 2-Pass Anti-Collision Magnetic Snap Solver for any moving world AABB (single part OR whole group/wall frame):
 *  - Pass 1 (Face-to-Face Flush Contact): Locks exact 0.0 mm touching faces (`ob.max ↔ my.min` / `ob.min ↔ my.max`)
 *    and floor (`Y = 0`) FIRST, preventing moving boards/walls from ever being pulled into interior collisions.
 *  - Pass 2 (Flush Edge & Center Alignment): On remaining unlocked axes, aligns outer corners (`min ↔ min`,
 *    `max ↔ max`) and centers (`cx ↔ cx`) ONLY if doing so does NOT introduce a 3D interior collision.
 */
export function snapGroupBoxToNeighbors(
  movingBox: WorldBox,
  excludePartIds: Set<string>,
  allParts: FurniturePart[],
  thresholdMm = 38,
  options?: { lockY?: boolean }
): GroupSnapResult {
  const lockY = Boolean(options?.lockY);
  // Collect neighbor target boxes: individual non-excluded parts PLUS combined AABBs of non-excluded groups
  const partBoxes: WorldBox[] = [];
  const targetBoxes: WorldBox[] = [];
  const groupBoxes = new Map<string, WorldBox>();

  for (const other of allParts) {
    if (excludePartIds.has(other.id) || other.hidden) continue;
    const ob = getPartWorldBox(other);
    partBoxes.push(ob);
    targetBoxes.push(ob);
    if (other.groupId) {
      const gb = groupBoxes.get(other.groupId);
      if (!gb) {
        groupBoxes.set(other.groupId, { ...ob });
      } else {
        if (ob.minX < gb.minX) gb.minX = ob.minX;
        if (ob.maxX > gb.maxX) gb.maxX = ob.maxX;
        if (ob.minY < gb.minY) gb.minY = ob.minY;
        if (ob.maxY > gb.maxY) gb.maxY = ob.maxY;
        if (ob.minZ < gb.minZ) gb.minZ = ob.minZ;
        if (ob.maxZ > gb.maxZ) gb.maxZ = ob.maxZ;
      }
    }
  }
  groupBoxes.forEach((gb) => targetBoxes.push(gb));

  let dx1: number | null = null;
  let dy1: number | null = null;
  let dz1: number | null = null;
  let seamX: SnapContactSeam | null = null;
  let seamY: SnapContactSeam | null = null;
  let seamZ: SnapContactSeam | null = null;

  // Floor contact snap (Y = 0)
  if (!lockY && Math.abs(-movingBox.minY) <= thresholdMm) {
    dy1 = -movingBox.minY;
  }

  const faceProximity = Math.max(thresholdMm + 12, 48);

  // PASS 1: Tier-1 Face-to-Face Flush Contact (0.0 mm gap, 0.0 mm collision)
  for (const ob of targetBoxes) {
    const nearX =
      movingBox.maxX >= ob.minX - faceProximity && movingBox.minX <= ob.maxX + faceProximity;
    const nearY =
      movingBox.maxY >= ob.minY - faceProximity && movingBox.minY <= ob.maxY + faceProximity;
    const nearZ =
      movingBox.maxZ >= ob.minZ - faceProximity && movingBox.minZ <= ob.maxZ + faceProximity;

    if (nearY && nearZ) {
      const cands: Array<{ d: number; coord: number; side: 'positive' | 'negative' }> = [
        { d: ob.maxX - movingBox.minX, coord: ob.maxX, side: 'positive' },
        { d: ob.minX - movingBox.maxX, coord: ob.minX, side: 'negative' },
      ];
      for (const c of cands) {
        if (
          isValidFaceContactCandidate(
            c.d,
            c.side,
            movingBox.minX,
            movingBox.maxX,
            ob.minX,
            ob.maxX,
            thresholdMm
          ) &&
          (dx1 === null || Math.abs(c.d) < Math.abs(dx1))
        ) {
          dx1 = c.d;
          seamX = {
            axis: 'x',
            coordMm: c.coord,
            minA: Math.max(movingBox.minY, ob.minY),
            maxA: Math.min(movingBox.maxY, ob.maxY),
            minB: Math.max(movingBox.minZ, ob.minZ),
            maxB: Math.min(movingBox.maxZ, ob.maxZ),
          };
        }
      }
    }

    if (!lockY && nearX && nearZ) {
      const cands: Array<{ d: number; coord: number; side: 'positive' | 'negative' }> = [
        { d: ob.maxY - movingBox.minY, coord: ob.maxY, side: 'positive' },
        { d: ob.minY - movingBox.maxY, coord: ob.minY, side: 'negative' },
      ];
      for (const c of cands) {
        if (
          isValidFaceContactCandidate(
            c.d,
            c.side,
            movingBox.minY,
            movingBox.maxY,
            ob.minY,
            ob.maxY,
            thresholdMm
          ) &&
          (dy1 === null || Math.abs(c.d) < Math.abs(dy1))
        ) {
          dy1 = c.d;
          seamY = {
            axis: 'y',
            coordMm: c.coord,
            minA: Math.max(movingBox.minX, ob.minX),
            maxA: Math.min(movingBox.maxX, ob.maxX),
            minB: Math.max(movingBox.minZ, ob.minZ),
            maxB: Math.min(movingBox.maxZ, ob.maxZ),
          };
        }
      }
    }

    if (nearX && nearY) {
      const cands: Array<{ d: number; coord: number; side: 'positive' | 'negative' }> = [
        { d: ob.maxZ - movingBox.minZ, coord: ob.maxZ, side: 'positive' },
        { d: ob.minZ - movingBox.maxZ, coord: ob.minZ, side: 'negative' },
      ];
      for (const c of cands) {
        if (
          isValidFaceContactCandidate(
            c.d,
            c.side,
            movingBox.minZ,
            movingBox.maxZ,
            ob.minZ,
            ob.maxZ,
            thresholdMm
          ) &&
          (dz1 === null || Math.abs(c.d) < Math.abs(dz1))
        ) {
          dz1 = c.d;
          seamZ = {
            axis: 'z',
            coordMm: c.coord,
            minA: Math.max(movingBox.minX, ob.minX),
            maxA: Math.min(movingBox.maxX, ob.maxX),
            minB: Math.max(movingBox.minY, ob.minY),
            maxB: Math.min(movingBox.maxY, ob.maxY),
          };
        }
      }
    }
  }

  // Apply Pass 1 face-to-face snaps before evaluating Pass 2 flush corner/edge alignments
  const afterPass1 = shiftWorldBox(movingBox, dx1 ?? 0, dy1 ?? 0, dz1 ?? 0);
  const edgeThreshold = Math.min(thresholdMm, 28);

  let dx2: number | null = null;
  let dy2: number | null = null;
  let dz2: number | null = null;
  let alignX: SnapAlignGuide2D | null = null;
  let alignZ: SnapAlignGuide2D | null = null;

  const afterCx = (afterPass1.minX + afterPass1.maxX) * 0.5;
  const afterCz = (afterPass1.minZ + afterPass1.maxZ) * 0.5;

  const collidesAnyPart = (box: WorldBox) =>
    partBoxes.some((pb) => boxesStrictlyOverlap3D(box, pb, 1.0));

  // PASS 2: Tier-2 Flush Edge & Center Alignment (only when non-colliding!)
  for (const ob of targetBoxes) {
    const obCx = (ob.minX + ob.maxX) * 0.5;
    const obCz = (ob.minZ + ob.maxZ) * 0.5;

    if (dx1 === null) {
      const xAligns: Array<{ d: number; coord: number }> = [
        { d: ob.minX - afterPass1.minX, coord: ob.minX },
        { d: ob.maxX - afterPass1.maxX, coord: ob.maxX },
        { d: obCx - afterCx, coord: obCx },
      ];
      for (const a of xAligns) {
        if (Math.abs(a.d) <= edgeThreshold && (dx2 === null || Math.abs(a.d) < Math.abs(dx2))) {
          const testBox = shiftWorldBox(afterPass1, a.d, 0, 0);
          if (!collidesAnyPart(testBox)) {
            dx2 = a.d;
            alignX = {
              axis: 'x',
              coordMm: a.coord,
              fromMm: Math.min(testBox.minZ, ob.minZ),
              toMm: Math.max(testBox.maxZ, ob.maxZ),
            };
          }
        }
      }
    }

    if (!lockY && dy1 === null) {
      const nearXZ =
        afterPass1.maxX >= ob.minX - 600 &&
        afterPass1.minX <= ob.maxX + 600 &&
        afterPass1.maxZ >= ob.minZ - 600 &&
        afterPass1.minZ <= ob.maxZ + 600;
      if (nearXZ) {
        const yAligns = [ob.minY - afterPass1.minY, ob.maxY - afterPass1.maxY];
        for (const d of yAligns) {
          if (Math.abs(d) <= edgeThreshold && (dy2 === null || Math.abs(d) < Math.abs(dy2))) {
            const testBox = shiftWorldBox(afterPass1, dx2 ?? 0, d, 0);
            if (!collidesAnyPart(testBox)) {
              dy2 = d;
            }
          }
        }
      }
    }

    if (dz1 === null) {
      const zAligns: Array<{ d: number; coord: number }> = [
        { d: ob.minZ - afterPass1.minZ, coord: ob.minZ },
        { d: ob.maxZ - afterPass1.maxZ, coord: ob.maxZ },
        { d: obCz - afterCz, coord: obCz },
      ];
      for (const a of zAligns) {
        if (Math.abs(a.d) <= edgeThreshold && (dz2 === null || Math.abs(a.d) < Math.abs(dz2))) {
          const testBox = shiftWorldBox(afterPass1, dx2 ?? 0, dy2 ?? 0, a.d);
          if (!collidesAnyPart(testBox)) {
            dz2 = a.d;
            alignZ = {
              axis: 'z',
              coordMm: a.coord,
              fromMm: Math.min(testBox.minX, ob.minX),
              toMm: Math.max(testBox.maxX, ob.maxX),
            };
          }
        }
      }
    }
  }

  const finalDx = (dx1 ?? 0) + (dx2 ?? 0);
  let finalDy = lockY ? 0 : (dy1 ?? 0) + (dy2 ?? 0);
  const finalDz = (dz1 ?? 0) + (dz2 ?? 0);

  // Never sink below floor
  if (!lockY && movingBox.minY + finalDy < 0) {
    finalDy = -movingBox.minY;
    dy1 = finalDy;
  }

  const contactSeams: SnapContactSeam[] = [];
  if (seamX) {
    // Recompute seam Z bounds after finalDz so visual seam tracks the aligned corner accurately
    contactSeams.push({
      ...seamX,
      minB: seamX.minB + (dz2 ?? 0),
      maxB: seamX.maxB + (dz2 ?? 0),
    });
  }
  if (seamY) contactSeams.push(seamY);
  if (seamZ) {
    contactSeams.push({
      ...seamZ,
      minA: seamZ.minA + (dx2 ?? 0),
      maxA: seamZ.maxA + (dx2 ?? 0),
    });
  }

  const alignGuides: SnapAlignGuide2D[] = [];
  if (alignX) alignGuides.push(alignX);
  if (alignZ) alignGuides.push(alignZ);

  return {
    deltaMm: [
      Math.round(finalDx * 10) / 10,
      Math.round(finalDy * 10) / 10,
      Math.round(finalDz * 10) / 10,
    ],
    snappedAxes: {
      x: dx1 !== null || dx2 !== null,
      y: !lockY && (dy1 !== null || dy2 !== null),
      z: dz1 !== null || dz2 !== null,
    },
    contactSeams,
    alignGuides,
  };
}

/**
 * Magnetic face-to-face & flush-edge snapping against neighboring boards and floor (Y=0).
 */
export function snapPartToNeighbors(
  movingPart: FurniturePart,
  candidatePos: [number, number, number],
  allParts: FurniturePart[],
  thresholdMm = 38
): SnapResult {
  const myBox = getPartWorldBox(movingPart, candidatePos);
  const exclude = new Set<string>([movingPart.id]);
  if (movingPart.groupId) {
    for (const p of allParts) {
      if (p.groupId === movingPart.groupId) exclude.add(p.id);
    }
  }
  const res = snapGroupBoxToNeighbors(myBox, exclude, allParts, thresholdMm);
  return {
    position: [
      Math.round((candidatePos[0] + res.deltaMm[0]) * 10) / 10,
      Math.round((candidatePos[1] + res.deltaMm[1]) * 10) / 10,
      Math.round((candidatePos[2] + res.deltaMm[2]) * 10) / 10,
    ],
    snappedAxes: res.snappedAxes,
  };
}

/**
 * Real-time collision detection between boards (> toleranceMm overlap in 3D).
 * Pipeline:
 *  1. O(N) 3D Uniform Spatial Hash Grid broad-phase (`collectBroadPhasePairs`)
 *  2. Exact 15-axis 3D SAT for Oriented Bounding Boxes (`obbOverlapSatMm`)
 *  3. Exact 3D Möller–Trumbore Triangle–Triangle narrow-phase (`exactMeshNarrowPhaseOverlap`)
 *     for custom polygons, sloped panels, mitered profiles, and cutouts/arches (zero 5×5×5 grid misses!).
 */
export function detectPartCollisions(
  parts: FurniturePart[],
  toleranceMm = 2.0
): CollisionReport {
  const boxes = parts.map((p) => getPartWorldBox(p));
  const obbs = parts.map((p) => buildPartObb(p));
  const collidingIds = new Set<string>();
  const pairs: CollisionPair[] = [];
  const triCache = new Map<number, Tri3D[]>();

  const getCachedTris = (idx: number): Tri3D[] => {
    const cached = triCache.get(idx);
    if (cached) return cached;
    const p = parts[idx];
    const poly = getNormalizedCustomPolygon(p);
    const cutoutRings: Array<[number, number][]> = [];
    if (p.cutouts && p.cutouts.length > 0) {
      const thinAxis: 'x' | 'y' | 'z' =
        p.kind === 'custom'
          ? 'z'
          : p.depth <= p.width && p.depth <= p.height
            ? 'z'
            : p.height <= p.width && p.height <= p.depth
              ? 'y'
              : 'x';
      const fw = thinAxis === 'x' ? p.depth : p.width;
      const fh = thinAxis === 'y' ? p.depth : p.height;
      for (const c of p.cutouts) {
        const ring = getCutoutOutlinePointsMm(c, fw, fh, 16);
        if (ring.length >= 3) cutoutRings.push(ring);
      }
    }
    if (p.customHoles && p.customHoles.length > 0) {
      for (const h of p.customHoles) {
        if (h.length >= 3) cutoutRings.push(h);
      }
    }
    // Inset mesh by half tolerance so flush-touching panels never trigger false collisions
    const tris = buildNarrowPhaseWorldTriangles(p, poly, cutoutRings, Math.max(0.25, toleranceMm * 0.45));
    triCache.set(idx, tris);
    return tris;
  };

  // O(N) Spatial Hash Grid broad-phase replaces naive O(N^2) scanning on large assemblies
  const candidatePairs = collectBroadPhasePairs(
    boxes,
    toleranceMm,
    (idx) => parts[idx].kind === 'appliance'
  );

  for (const [i, j] of candidatePairs) {
    const a = parts[i];
    const b = parts[j];
    const ba = boxes[i];
    const bb = boxes[j];

    const oxMin = Math.max(ba.minX, bb.minX);
    const oxMax = Math.min(ba.maxX, bb.maxX);
    const oyMin = Math.max(ba.minY, bb.minY);
    const oyMax = Math.min(ba.maxY, bb.maxY);
    const ozMin = Math.max(ba.minZ, bb.minZ);
    const ozMax = Math.min(ba.maxZ, bb.maxZ);

    const dx = oxMax - oxMin;
    const dy = oyMax - oyMin;
    const dz = ozMax - ozMin;

    if (dx <= toleranceMm || dy <= toleranceMm || dz <= toleranceMm) {
      continue;
    }

    // Allow legitimate dado-groove joints (e.g. 3-4mm HDF back or recessed Blum drawer bottom inside a grooved board)
    const isThinHdf = (p: FurniturePart) =>
      Math.min(p.width, p.height, p.depth) <= 4.5 &&
      (p.materialId === 'hdf_white' || p.materialId === 'hdf_black' || /hdf|plecy|dno/i.test(p.name));
    if (
      (isThinHdf(a) && b.dadoGroove?.enabled && Math.min(dx, dy, dz) <= (b.dadoGroove.widthMm ?? 4) + 1) ||
      (isThinHdf(b) && a.dadoGroove?.enabled && Math.min(dx, dy, dz) <= (a.dadoGroove.widthMm ?? 4) + 1)
    ) {
      continue;
    }

    // Exact 15-axis 3D SAT check for oriented bounding boxes (eliminates false positives & false negatives on angled beams!)
    const satOverlap = obbOverlapSatMm(obbs[i], obbs[j], toleranceMm);
    if (satOverlap <= toleranceMm) {
      continue;
    }

    // Refine narrow-phase when either part has non-box geometry (custom polygon, sloped panel, miter cuts, or cutouts/arches)
    const hasCutoutsA = Boolean((a.cutouts && a.cutouts.length > 0) || (a.customHoles && a.customHoles.length > 0));
    const hasCutoutsB = Boolean((b.cutouts && b.cutouts.length > 0) || (b.customHoles && b.customHoles.length > 0));
    const hasMiterA =
      (a.kind === 'profile' || a.kind === 'panel') &&
      (Math.abs(a.beamCutStartDeg ?? 0) > 0.2 || Math.abs(a.beamCutEndDeg ?? 0) > 0.2);
    const hasMiterB =
      (b.kind === 'profile' || b.kind === 'panel') &&
      (Math.abs(b.beamCutStartDeg ?? 0) > 0.2 || Math.abs(b.beamCutEndDeg ?? 0) > 0.2);
    const needsShapeNarrowPhase =
      a.kind === 'custom' ||
      b.kind === 'custom' ||
      a.kind === 'sloped' ||
      b.kind === 'sloped' ||
      hasCutoutsA ||
      hasCutoutsB ||
      hasMiterA ||
      hasMiterB;

    if (needsShapeNarrowPhase) {
      const hit = exactMeshNarrowPhaseOverlap(
        getCachedTris(i),
        getCachedTris(j),
        { minX: oxMin, maxX: oxMax, minY: oyMin, maxY: oyMax, minZ: ozMin, maxZ: ozMax },
        (pt) => isWorldPointInsidePart(pt, a, -0.5),
        (pt) => isWorldPointInsidePart(pt, b, -0.5)
      );
      if (!hit) continue;
    }

    collidingIds.add(a.id);
    collidingIds.add(b.id);
    pairs.push({
      aId: a.id,
      bId: b.id,
      aName: a.name,
      bName: b.name,
      overlapMm: Math.round(Math.min(dx, dy, dz, satOverlap)),
    });
  }

  return { collidingIds, pairs };
}

/**
 * Audits a single fastener against all parts in the scene.
 * Shared single source of truth used by both analyzeFasteners and autoDetectJointFasteners.
 */
export function auditSingleFastener(
  f: Fastener,
  parts: FurniturePart[],
  partMap: Map<string, FurniturePart>,
  boxMap: Map<string, WorldBox>
): FastenerAudit | null {
  const host = partMap.get(f.partId);
  if (!host) return null;

  const meta = SCREW_MAP[f.type];
  const lengthMm = meta.lengthMm;
  const hostQuat = getPartQuaternion(host);
  const hostPos = new THREE.Vector3(...host.position);

  const headWorld = new THREE.Vector3(...f.localPosition)
    .applyQuaternion(hostQuat)
    .add(hostPos);

  const outwardNormal = new THREE.Vector3(...f.localNormal)
    .applyQuaternion(hostQuat)
    .normalize();

  const inwardDir = outwardNormal.clone().negate();

  // Candidate neighbors whose AABB is near the screw ray
  const tipWorld = headWorld.clone().addScaledVector(inwardDir, lengthMm);
  const rayMinX = Math.min(headWorld.x, tipWorld.x) - 5;
  const rayMaxX = Math.max(headWorld.x, tipWorld.x) + 5;
  const rayMinY = Math.min(headWorld.y, tipWorld.y) - 5;
  const rayMaxY = Math.max(headWorld.y, tipWorld.y) + 5;
  const rayMinZ = Math.min(headWorld.z, tipWorld.z) - 5;
  const rayMaxZ = Math.max(headWorld.z, tipWorld.z) + 5;

  const candidateNeighbors = parts.filter((p) => {
    if (p.id === host.id) return false;
    const b = boxMap.get(p.id)!;
    return (
      b.maxX >= rayMinX &&
      b.minX <= rayMaxX &&
      b.maxY >= rayMinY &&
      b.minY <= rayMaxY &&
      b.maxZ >= rayMinZ &&
      b.minZ <= rayMaxZ
    );
  });

  const stepMm = 2;
  const neighborHits = new Map<string, number>();
  let tipInsideAny = false;
  const probe = new THREE.Vector3();

  for (let t = 2; t <= lengthMm; t += stepMm) {
    probe.copy(headWorld).addScaledVector(inwardDir, t);
    const inHost = isWorldPointInsidePart(probe, host, 0.8);
    let inNeighbor = false;

    for (const nb of candidateNeighbors) {
      if (isWorldPointInsidePart(probe, nb, 0.8)) {
        inNeighbor = true;
        neighborHits.set(nb.id, (neighborHits.get(nb.id) ?? 0) + stepMm);
      }
    }

    if (t >= lengthMm - stepMm) {
      tipInsideAny = inHost || inNeighbor;
    }
  }

  // Exact tip check at lengthMm - 0.5mm
  probe.copy(headWorld).addScaledVector(inwardDir, Math.max(2, lengthMm - 0.5));
  const tipInHost = isWorldPointInsidePart(probe, host, 0.8);
  let tipInNeighbor = false;
  for (const nb of candidateNeighbors) {
    if (isWorldPointInsidePart(probe, nb, 0.8)) {
      tipInNeighbor = true;
      break;
    }
  }
  tipInsideAny = tipInsideAny && (tipInHost || tipInNeighbor);

  let bestTarget: FurniturePart | undefined;
  let bestEmbedMm = 0;
  for (const [nbId, mm] of neighborHits.entries()) {
    if (mm > bestEmbedMm) {
      bestEmbedMm = mm;
      bestTarget = partMap.get(nbId);
    }
  }

  if (!bestTarget || bestEmbedMm < 6) {
    return {
      fastenerId: f.id,
      status: 'air',
      reason: tipInsideAny
        ? 'Wkręt siedzi tylko w jednej płycie (nie łapie sąsiedniego elementu).'
        : 'Wkręt w powietrzu — nie łapie sąsiedniej płyty i wystaje z tyłu!',
    };
  }
  if (!tipInsideAny) {
    return {
      fastenerId: f.id,
      status: 'through',
      targetPartName: bestTarget.name,
      embedDepthMm: bestEmbedMm,
      reason: `Przelot! ${meta.shortName} przechodzi na wylot przez „${bestTarget.name}”.`,
    };
  }
  return {
    fastenerId: f.id,
    status: 'ok',
    targetPartName: bestTarget.name,
    embedDepthMm: bestEmbedMm,
    reason: `OK — wkręcony w „${bestTarget.name}” na ok. ${bestEmbedMm} mm.`,
  };
}

/**
 * Physical fastener audit: checks whether each screw/confirmat/bolt/dowel
 * actually bites into a neighboring board and doesn't poke out the other side.
 */
export function analyzeFasteners(
  parts: FurniturePart[],
  fasteners: Fastener[]
): Map<string, FastenerAudit> {
  const result = new Map<string, FastenerAudit>();
  const partMap = new Map<string, FurniturePart>();
  const boxMap = new Map<string, WorldBox>();

  for (const p of parts) {
    partMap.set(p.id, p);
    boxMap.set(p.id, getPartWorldBox(p));
  }

  for (const f of fasteners) {
    const audit = auditSingleFastener(f, parts, partMap, boxMap);
    if (audit) {
      result.set(f.id, audit);
    }
  }

  return result;
}

/**
 * Cleans bevel chamfer normals on manual screw clicks and gently snaps a clicked
 * screw onto a touching board behind the face (within 28 mm) so carpentry screws
 * hit the centerline of hidden 18 mm shelves reliably.
 */
export function snapManualFastenerToJoint(
  partId: string,
  rawLocalPos: [number, number, number],
  rawLocalNorm: [number, number, number],
  screwType: Fastener['type'],
  parts: FurniturePart[],
  snapRadiusMm = 28
): { localPosition: [number, number, number]; localNormal: [number, number, number] } {
  const partMap = new Map<string, FurniturePart>();
  const boxMap = new Map<string, WorldBox>();
  for (const p of parts) {
    partMap.set(p.id, p);
    boxMap.set(p.id, getPartWorldBox(p));
  }

  const host = partMap.get(partId);
  if (!host) {
    return { localPosition: rawLocalPos, localNormal: rawLocalNorm };
  }

  // 1. Clean 45° bevel chamfer normals on orthogonal board faces
  let norm: [number, number, number] = [...rawLocalNorm];
  let pos: [number, number, number] = [...rawLocalPos];
  const ax = Math.abs(norm[0]);
  const ay = Math.abs(norm[1]);
  const az = Math.abs(norm[2]);

  if (host.kind === 'panel' || host.kind === 'profile' || host.kind === 'door' || host.kind === 'countertop') {
    if (ax >= ay && ax >= az) {
      const s = norm[0] >= 0 ? 1 : -1;
      norm = [s, 0, 0];
      pos[0] = Number(((s * host.width) / 2).toFixed(1));
    } else if (ay >= ax && ay >= az) {
      const s = norm[1] >= 0 ? 1 : -1;
      norm = [0, s, 0];
      pos[1] = Number(((s * host.height) / 2).toFixed(1));
    } else {
      const s = norm[2] >= 0 ? 1 : -1;
      norm = [0, 0, s];
      pos[2] = Number(((s * host.depth) / 2).toFixed(1));
    }
  } else if (az > 0.65) {
    // Broad front/back face of sloped or custom board
    const s = norm[2] >= 0 ? 1 : -1;
    norm = [0, 0, s];
    pos[2] = Number(((s * host.depth) / 2).toFixed(1));
  }

  const testCandidate = (candPos: [number, number, number]): FastenerAudit | null =>
    auditSingleFastener(
      { id: '__probe__', partId, type: screwType, localPosition: candPos, localNormal: norm },
      parts,
      partMap,
      boxMap
    );

  // 2. Search for a touching neighbor behind the clicked point within snapRadiusMm
  // and always snap onto the thin mating board's exact centerline (e.g. 9 mm in 18 mm board)
  const hostQuat = getPartQuaternion(host);
  const invHostQuat = hostQuat.clone().invert();
  const hostPos = new THREE.Vector3(...host.position);
  const headWorld = new THREE.Vector3(...pos).applyQuaternion(hostQuat).add(hostPos);
  const inwardWorld = new THREE.Vector3(...norm).applyQuaternion(hostQuat).normalize().negate();

  // Probe point just past the back side of the host along inwardWorld
  const screwLen = SCREW_MAP[screwType].lengthMm;
  let bestSnapPos: [number, number, number] | null = null;
  let bestDistSq = snapRadiusMm * snapRadiusMm;

  for (const nb of parts) {
    if (
      nb.id === host.id ||
      nb.kind === 'door' ||
      nb.kind === 'appliance' ||
      nb.materialId === 'glass_clear'
    ) {
      continue;
    }
    const nbox = boxMap.get(nb.id)!;

    // Check if neighbor lies along the inward ray (within screw length + small tolerance)
    const sampleDepth = Math.min(screwLen - 6, Math.max(18, screwLen * 0.65));
    const probeW = headWorld.clone().addScaledVector(inwardWorld, sampleDepth);

    // Closest point on neighbor AABB to probeW
    const clampedX = Math.max(nbox.minX, Math.min(nbox.maxX, probeW.x));
    const clampedY = Math.max(nbox.minY, Math.min(nbox.maxY, probeW.y));
    const clampedZ = Math.max(nbox.minZ, Math.min(nbox.maxZ, probeW.z));

    const dx = clampedX - probeW.x;
    const dy = clampedY - probeW.y;
    const dz = clampedZ - probeW.z;
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq > bestDistSq) continue;

    // Pull laterally toward the center of the thin dimension of the neighbor
    const targetW = new THREE.Vector3(
      nbox.maxX - nbox.minX <= 50 ? (nbox.minX + nbox.maxX) / 2 : clampedX,
      nbox.maxY - nbox.minY <= 50 ? (nbox.minY + nbox.maxY) / 2 : clampedY,
      nbox.maxZ - nbox.minZ <= 50 ? (nbox.minZ + nbox.maxZ) / 2 : clampedZ
    );

    // Project lateral offset back onto the host's clicked face plane
    const offsetW = targetW.clone().sub(headWorld);
    const alongNormal = offsetW.dot(inwardWorld);
    offsetW.addScaledVector(inwardWorld, -alongNormal);
    if (offsetW.lengthSq() > bestDistSq) continue;

    const snappedHeadW = headWorld.clone().add(offsetW);
    if (!isWorldPointInsidePart(snappedHeadW, host, 1.5)) continue;

    const relLocal = snappedHeadW.clone().sub(hostPos).applyQuaternion(invHostQuat);
    const candPos: [number, number, number] = [
      Number(relLocal.x.toFixed(1)),
      Number(relLocal.y.toFixed(1)),
      Number(relLocal.z.toFixed(1)),
    ];
    // Preserve exact face depth coordinate
    if (Math.abs(norm[0]) > 0.9) candPos[0] = pos[0];
    if (Math.abs(norm[1]) > 0.9) candPos[1] = pos[1];
    if (Math.abs(norm[2]) > 0.9) candPos[2] = pos[2];

    const check = testCandidate(candPos);
    if (check?.status === 'ok') {
      bestDistSq = offsetW.lengthSq();
      bestSnapPos = candPos;
    }
  }

  return {
    localPosition: bestSnapPos ?? pos,
    localNormal: norm,
  };
}

export interface JointZone {
  id: string;
  hostPartId: string;
  targetPartId: string;
  targetPartName: string;
  axis: 'x' | 'y' | 'z';
  /** Outer host face coordinate along contact axis (mm) */
  faceCoordMm: number;
  /** Outward unit normal in world space */
  normalWorld: [number, number, number];
  /** Center of the mounting strip on the outer host face (world mm) */
  worldCenter: [number, number, number];
  /** Size of the mounting strip [sx, sy, sz] in world mm (thin along contact axis) */
  worldSize: [number, number, number];
  /** Long axis index (0=X, 1=Y, 2=Z) and bounds along the contact patch */
  longAxisIdx: 0 | 1 | 2;
  shortAxisIdx: 0 | 1 | 2;
  longMin: number;
  longMax: number;
  shortMid: number;
  /** Best screw type that fits this joint's thickness */
  recommendedScrew: Fastener['type'];
}

export interface ScrewHoverFeedback {
  partId: string;
  localPosition: [number, number, number];
  localNormal: [number, number, number];
  worldPosition: [number, number, number];
  worldNormal: [number, number, number];
  status: FastenerAuditStatus;
  reason: string;
  targetPartId?: string;
  targetPartName?: string;
  embedDepthMm?: number;
  recommendedType: Fastener['type'];
  snappedToJoint: boolean;
}

function worldToPartLocalPrecise(
  part: FurniturePart,
  worldMm: THREE.Vector3
): [number, number, number] {
  const invQuat = getPartQuaternion(part).invert();
  const rel = worldMm
    .clone()
    .sub(new THREE.Vector3(...part.position))
    .applyQuaternion(invQuat);
  return [
    Number(rel.x.toFixed(1)),
    Number(rel.y.toFixed(1)),
    Number(rel.z.toFixed(1)),
  ];
}

function worldNormalToPartLocalPrecise(
  part: FurniturePart,
  normalWorld: THREE.Vector3
): [number, number, number] {
  const invQuat = getPartQuaternion(part).invert();
  const n = normalWorld.clone().applyQuaternion(invQuat).normalize();
  return [Number(n.x.toFixed(3)), Number(n.y.toFixed(3)), Number(n.z.toFixed(3))];
}

/**
 * Computes all physically valid structural contact patches ("strefy styku")
 * across X, Y, and Z faces so the UI can highlight legal screw mounting strips
 * and synchronize screws automatically when boards move or resize.
 */
export function computeJointZones(
  parts: FurniturePart[],
  preferredScrewType: Fastener['type'] = 'wood_4x45'
): JointZone[] {
  const zones: JointZone[] = [];
  const tol = 2.5;

  const isThinHdfBackOrBottom = (p: FurniturePart): boolean => {
    const minDim = Math.min(p.width, p.height, p.depth);
    return (
      minDim <= 4.5 &&
      (p.materialId === 'hdf_white' ||
        p.materialId === 'hdf_black' ||
        /hdf|plecy|dno/i.test(p.name))
    );
  };

  const isNonFastenable = (p: FurniturePart): boolean =>
    p.kind === 'door' ||
    p.kind === 'appliance' ||
    p.materialId === 'glass_clear' ||
    p.hardwareTag === 'leg' ||
    p.hardwareTag === 'drawer_front' ||
    p.hardwareTag === 'sliding_door' ||
    isThinHdfBackOrBottom(p);

  const isSteelPart = (p: FurniturePart): boolean =>
    p.materialId === 'steel_black' || p.materialId === 'steel_galv';

  const partMap = new Map<string, FurniturePart>();
  const boxMap = new Map<string, WorldBox>();
  for (const p of parts) {
    partMap.set(p.id, p);
    boxMap.set(p.id, getPartWorldBox(p));
  }

  const baseScrewOrder: Fastener['type'][] = [
    preferredScrewType,
    ...(['wood_4x45', 'confirmat_7x50', 'minifix_15', 'dowel_8x35', 'bolt_m8'] as Fastener['type'][]).filter(
      (t) => t !== preferredScrewType
    ),
  ];

  const getPairScrewOrder = (host: FurniturePart, other: FurniturePart): Fastener['type'][] => {
    if (isSteelPart(host) || isSteelPart(other)) {
      return [
        'bolt_m8',
        ...baseScrewOrder.filter((t) => t !== 'bolt_m8'),
      ];
    }
    if (host.hardwareTag === 'drawer_box' || other.hardwareTag === 'drawer_box') {
      const drwPref: Fastener['type'][] = ['wood_4x45', 'confirmat_7x50', 'dowel_8x35', 'minifix_15'];
      return drwPref;
    }
    return baseScrewOrder;
  };

  const evaluateAxis = (
    a: FurniturePart,
    b: FurniturePart,
    ba: WorldBox,
    bb: WorldBox,
    axis: 'x' | 'y' | 'z',
    oMin: [number, number, number],
    oMax: [number, number, number]
  ) => {
    const idx = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
    const uIdx = (idx === 0 ? 1 : 0) as 0 | 1 | 2;
    const vIdx = (idx === 2 ? 1 : 2) as 0 | 1 | 2;

    const uSpan = oMax[uIdx] - oMin[uIdx];
    const vSpan = oMax[vIdx] - oMin[vIdx];
    if (uSpan < 10 || vSpan < 10) return;
    if (Math.max(uSpan, vSpan) < 22) return;

    const thickA =
      axis === 'x' ? ba.maxX - ba.minX : axis === 'y' ? ba.maxY - ba.minY : ba.maxZ - ba.minZ;
    const thickB =
      axis === 'x' ? bb.maxX - bb.minX : axis === 'y' ? bb.maxY - bb.minY : bb.maxZ - bb.minZ;

    const candidates: Array<{
      host: FurniturePart;
      other: FurniturePart;
      bHost: WorldBox;
      bOther: WorldBox;
      thick: number;
    }> = [];
    if (thickA <= 48 && a.kind !== 'countertop') {
      candidates.push({ host: a, other: b, bHost: ba, bOther: bb, thick: thickA });
    }
    if (thickB <= 48 && b.kind !== 'countertop') {
      candidates.push({ host: b, other: a, bHost: bb, bOther: ba, thick: thickB });
    }
    if (candidates.length === 0) return;

    candidates.sort((c1, c2) => c1.thick - c2.thick);

    const longAxisIdx = uSpan >= vSpan ? uIdx : vIdx;
    const shortAxisIdx = uSpan >= vSpan ? vIdx : uIdx;
    const longMin = oMin[longAxisIdx];
    const longMax = oMax[longAxisIdx];
    const shortSpan = oMax[shortAxisIdx] - oMin[shortAxisIdx];
    const shortMid = (oMin[shortAxisIdx] + oMax[shortAxisIdx]) / 2;

    for (const cand of candidates) {
      const { host, other, bHost, bOther } = cand;
      const hostCenter =
        axis === 'x'
          ? (bHost.minX + bHost.maxX) / 2
          : axis === 'y'
            ? (bHost.minY + bHost.maxY) / 2
            : (bHost.minZ + bHost.maxZ) / 2;
      const otherCenter =
        axis === 'x'
          ? (bOther.minX + bOther.maxX) / 2
          : axis === 'y'
            ? (bOther.minY + bOther.maxY) / 2
            : (bOther.minZ + bOther.maxZ) / 2;

      const hostBeforeOther = hostCenter < otherCenter;
      const faceCoord =
        axis === 'x'
          ? hostBeforeOther
            ? bHost.minX
            : bHost.maxX
          : axis === 'y'
            ? hostBeforeOther
              ? bHost.minY
              : bHost.maxY
            : hostBeforeOther
              ? bHost.minZ
              : bHost.maxZ;

      const normalTuple: [number, number, number] = [
        axis === 'x' ? (hostBeforeOther ? -1 : 1) : 0,
        axis === 'y' ? (hostBeforeOther ? -1 : 1) : 0,
        axis === 'z' ? (hostBeforeOther ? -1 : 1) : 0,
      ];

      // Countertops may ONLY be fastened upward from underneath (e.g. via kitchen stretchers)
      if (other.kind === 'countertop' && !(axis === 'y' && normalTuple[1] === -1)) {
        continue;
      }

      const normalVec = new THREE.Vector3(...normalTuple);
      const pairScrewOrder = getPairScrewOrder(host, other);
      const minRequiredEmbed = isSteelPart(host) && cand.thick >= 30 ? 10 : 6;

      // Probe 3 points along the long span to confirm at least one valid screw fits
      const testFractions = [0.5, 0.25, 0.75];
      let matchedScrew: Fastener['type'] | null = null;

      for (const frac of testFractions) {
        if (matchedScrew) break;
        const coords: [number, number, number] = [0, 0, 0];
        coords[idx] = faceCoord;
        coords[longAxisIdx] = longMin + (longMax - longMin) * frac;
        coords[shortAxisIdx] = shortMid;
        const headW = new THREE.Vector3(...coords);
        if (!isWorldPointInsidePart(headW, host, 1.5)) continue;

        const localPos = worldToPartLocalPrecise(host, headW);
        const localNorm = worldNormalToPartLocalPrecise(host, normalVec);

        for (const st of pairScrewOrder) {
          const audit = auditSingleFastener(
            {
              id: '__zone_probe__',
              partId: host.id,
              type: st,
              localPosition: localPos,
              localNormal: localNorm,
            },
            parts,
            partMap,
            boxMap
          );
          if (
            audit &&
            audit.status === 'ok' &&
            audit.targetPartName === other.name &&
            (audit.embedDepthMm ?? 0) >= minRequiredEmbed
          ) {
            matchedScrew = st;
            break;
          }
        }
      }

      if (!matchedScrew) continue;

      const center: [number, number, number] = [0, 0, 0];
      center[idx] = faceCoord;
      center[longAxisIdx] = (longMin + longMax) / 2;
      center[shortAxisIdx] = shortMid;

      const size: [number, number, number] = [1.5, 1.5, 1.5];
      size[longAxisIdx] = Math.max(12, longMax - longMin);
      size[shortAxisIdx] = Math.min(28, Math.max(10, shortSpan));

      zones.push({
        id: `jz_${host.id}_${other.id}_${axis}`,
        hostPartId: host.id,
        targetPartId: other.id,
        targetPartName: other.name,
        axis,
        faceCoordMm: faceCoord,
        normalWorld: normalTuple,
        worldCenter: center,
        worldSize: size,
        longAxisIdx,
        shortAxisIdx,
        longMin,
        longMax,
        shortMid,
        recommendedScrew: matchedScrew,
      });
      return;
    }
  };

  for (let i = 0; i < parts.length; i++) {
    const a = parts[i];
    if (isNonFastenable(a)) continue;
    const aAligned =
      Math.abs(a.rotation[0] % 90) < 1 &&
      Math.abs(a.rotation[1] % 90) < 1 &&
      Math.abs(a.rotation[2] % 90) < 1;
    if (!aAligned) continue;
    const ba = boxMap.get(a.id)!;

    for (let j = i + 1; j < parts.length; j++) {
      const b = parts[j];
      if (isNonFastenable(b)) continue;
      const bAligned =
        Math.abs(b.rotation[0] % 90) < 1 &&
        Math.abs(b.rotation[1] % 90) < 1 &&
        Math.abs(b.rotation[2] % 90) < 1;
      if (!bAligned) continue;
      const bb = boxMap.get(b.id)!;

      // Movable drawer boxes must NEVER be screwed/doweled to the cabinet carcass or another drawer!
      if (a.hardwareTag === 'drawer_box' || b.hardwareTag === 'drawer_box') {
        if (a.hardwareTag !== 'drawer_box' || b.hardwareTag !== 'drawer_box') continue;
        if (Math.abs(ba.minY - bb.minY) > 6 || Math.abs(ba.maxY - bb.maxY) > 6) continue;
      }

      const oxMin = Math.max(ba.minX, bb.minX);
      const oxMax = Math.min(ba.maxX, bb.maxX);
      const oyMin = Math.max(ba.minY, bb.minY);
      const oyMax = Math.min(ba.maxY, bb.maxY);
      const ozMin = Math.max(ba.minZ, bb.minZ);
      const ozMax = Math.min(ba.maxZ, bb.maxZ);

      const ox = oxMax - oxMin;
      const oy = oyMax - oyMin;
      const oz = ozMax - ozMin;

      const oMin: [number, number, number] = [oxMin, oyMin, ozMin];
      const oMax: [number, number, number] = [oxMax, oyMax, ozMax];

      if (ox >= -tol && ox <= tol) evaluateAxis(a, b, ba, bb, 'x', oMin, oMax);
      if (oy >= -tol && oy <= tol) evaluateAxis(a, b, ba, bb, 'y', oMin, oMax);
      if (oz >= -tol && oz <= tol) evaluateAxis(a, b, ba, bb, 'z', oMin, oMax);
    }
  }

  return zones;
}

/**
 * Live hover & click evaluation for the Screw tool:
 * snaps cleanly onto nearby joint strips behind the hovered face, verifies
 * real penetration depth, and returns Green ('ok') vs Red ('air'/'through') feedback.
 */
export function evaluateScrewPlacement(
  partId: string,
  rawLocalPos: [number, number, number],
  rawLocalNorm: [number, number, number],
  screwType: Fastener['type'],
  parts: FurniturePart[],
  autoFitLength = true
): ScrewHoverFeedback | null {
  const partMap = new Map<string, FurniturePart>();
  const boxMap = new Map<string, WorldBox>();
  for (const p of parts) {
    partMap.set(p.id, p);
    boxMap.set(p.id, getPartWorldBox(p));
  }

  const host = partMap.get(partId);
  if (!host) return null;

  const snapped = snapManualFastenerToJoint(
    partId,
    rawLocalPos,
    rawLocalNorm,
    screwType,
    parts,
    30
  );

  const snappedToJoint =
    Math.hypot(
      snapped.localPosition[0] - rawLocalPos[0],
      snapped.localPosition[1] - rawLocalPos[1],
      snapped.localPosition[2] - rawLocalPos[2]
    ) > 1.2;

  let chosenType: Fastener['type'] = screwType;
  let audit = auditSingleFastener(
    {
      id: '__hover__',
      partId,
      type: chosenType,
      localPosition: snapped.localPosition,
      localNormal: snapped.localNormal,
    },
    parts,
    partMap,
    boxMap
  );

  // If the clicked/snapped spot hits a board but chosen screw is slightly too short/long, check if a catalog screw fits
  if (autoFitLength && audit && audit.status !== 'ok') {
    const fallbacks = (['wood_4x45', 'confirmat_7x50', 'minifix_15', 'dowel_8x35', 'bolt_m8'] as Fastener['type'][]).filter(
      (t) => t !== screwType
    );
    for (const fb of fallbacks) {
      const fbSnap = snapManualFastenerToJoint(partId, rawLocalPos, rawLocalNorm, fb, parts, 30);
      const fbAudit = auditSingleFastener(
        {
          id: '__hover_fb__',
          partId,
          type: fb,
          localPosition: fbSnap.localPosition,
          localNormal: fbSnap.localNormal,
        },
        parts,
        partMap,
        boxMap
      );
      if (fbAudit?.status === 'ok') {
        chosenType = fb;
        audit = fbAudit;
        snapped.localPosition = fbSnap.localPosition;
        snapped.localNormal = fbSnap.localNormal;
        break;
      }
    }
  }

  const hostQuat = getPartQuaternion(host);
  const hostPos = new THREE.Vector3(...host.position);
  const worldPos = new THREE.Vector3(...snapped.localPosition)
    .applyQuaternion(hostQuat)
    .add(hostPos);
  const worldNorm = new THREE.Vector3(...snapped.localNormal)
    .applyQuaternion(hostQuat)
    .normalize();

  const targetPart = audit?.targetPartName
    ? parts.find((p) => p.id !== host.id && p.name === audit?.targetPartName)
    : undefined;

  return {
    partId,
    localPosition: snapped.localPosition,
    localNormal: snapped.localNormal,
    worldPosition: [worldPos.x, worldPos.y, worldPos.z],
    worldNormal: [worldNorm.x, worldNorm.y, worldNorm.z],
    status: audit?.status ?? 'air',
    reason: audit?.reason ?? 'Brak sąsiedniej płyty za ścianką',
    targetPartId: targetPart?.id,
    targetPartName: audit?.targetPartName,
    embedDepthMm: audit?.embedDepthMm,
    recommendedType: chosenType,
    snappedToJoint,
  };
}

/**
 * Enriches a fastener with relational joint metadata (targetPartId, jointAxis, jointParamU)
 * so future moves/resizes of either board keep the screw automatically synchronized.
 */
export function bindFastenerToJoint(
  fastener: Fastener,
  parts: FurniturePart[],
  zones?: JointZone[]
): Fastener {
  const host = parts.find((p) => p.id === fastener.partId);
  if (!host) return fastener;

  const activeZones = zones ?? computeJointZones(parts, fastener.type);
  const hostQuat = getPartQuaternion(host);
  const headWorld = new THREE.Vector3(...fastener.localPosition)
    .applyQuaternion(hostQuat)
    .add(new THREE.Vector3(...host.position));
  const normWorld = new THREE.Vector3(...fastener.localNormal)
    .applyQuaternion(hostQuat)
    .normalize();

  let bestZone: JointZone | null = null;
  let bestScore = Infinity;

  for (const z of activeZones) {
    if (z.hostPartId !== fastener.partId) continue;
    const dot =
      normWorld.x * z.normalWorld[0] +
      normWorld.y * z.normalWorld[1] +
      normWorld.z * z.normalWorld[2];
    if (dot < 0.85) continue;

    const coords = [headWorld.x, headWorld.y, headWorld.z];
    const axisIdx = z.axis === 'x' ? 0 : z.axis === 'y' ? 1 : 2;
    const dFace = Math.abs(coords[axisIdx] - z.faceCoordMm);
    const dShort = Math.abs(coords[z.shortAxisIdx] - z.shortMid);
    const longVal = coords[z.longAxisIdx];
    const outsideLong =
      longVal < z.longMin - 15
        ? z.longMin - longVal
        : longVal > z.longMax + 15
          ? longVal - z.longMax
          : 0;

    if (dFace > 8 || dShort > 28 || outsideLong > 20) continue;
    const score = dFace * 2 + dShort + outsideLong;
    if (score < bestScore) {
      bestScore = score;
      bestZone = z;
    }
  }

  if (!bestZone) return fastener;

  const coords = [headWorld.x, headWorld.y, headWorld.z];
  const span = Math.max(1, bestZone.longMax - bestZone.longMin);
  const paramU = Math.max(
    0.05,
    Math.min(0.95, (coords[bestZone.longAxisIdx] - bestZone.longMin) / span)
  );

  return {
    ...fastener,
    targetPartId: bestZone.targetPartId,
    jointAxis: bestZone.axis,
    jointParamU: Number(paramU.toFixed(4)),
  };
}

/**
 * Synchronizes all fasteners whenever one or more boards are moved or resized:
 * - Fasteners attached to a joint slide along the host face to follow the mating shelf/panel.
 * - Proportional spacing (`jointParamU`) adapts when boards are widened/deepened.
 * - Screws whose joint was pulled completely apart (no longer touching) are cleanly dropped
 *   so no floating ghost screws remain in mid-air (fully reversible with Undo!).
 */
export function syncFastenersWithParts(
  prevParts: FurniturePart[],
  nextParts: FurniturePart[],
  fasteners: Fastener[],
  changedPartIds: Set<string>
): { fasteners: Fastener[]; movedCount: number; removedCount: number } {
  if (fasteners.length === 0 || changedPartIds.size === 0) {
    return { fasteners, movedCount: 0, removedCount: 0 };
  }

  // First bind any legacy/unbound fasteners against the PREVIOUS geometry so we know who they joined!
  const prevZones = computeJointZones(prevParts);
  const boundFasteners = fasteners.map((f) =>
    f.targetPartId ? f : bindFastenerToJoint(f, prevParts, prevZones)
  );

  const nextZones = computeJointZones(nextParts);
  const nextPartMap = new Map<string, FurniturePart>();
  const nextBoxMap = new Map<string, WorldBox>();
  for (const p of nextParts) {
    nextPartMap.set(p.id, p);
    nextBoxMap.set(p.id, getPartWorldBox(p));
  }

  let movedCount = 0;
  let removedCount = 0;
  const updated: Fastener[] = [];

  for (const f of boundFasteners) {
    const touchesChanged =
      changedPartIds.has(f.partId) ||
      (f.targetPartId ? changedPartIds.has(f.targetPartId) : false);

    if (!touchesChanged || !f.targetPartId) {
      updated.push(f);
      continue;
    }

    // If BOTH host and target moved together by the same rigid delta (group / multiselect),
    // the local position on host is already valid — verify quickly first!
    if (changedPartIds.has(f.partId) && changedPartIds.has(f.targetPartId)) {
      const quickAudit = auditSingleFastener(f, nextParts, nextPartMap, nextBoxMap);
      if (quickAudit?.status === 'ok') {
        updated.push(f);
        continue;
      }
    }

    // Look up the updated joint zone between host and target
    const matchingZone = nextZones.find(
      (z) =>
        z.hostPartId === f.partId &&
        z.targetPartId === f.targetPartId &&
        (!f.jointAxis || z.axis === f.jointAxis)
    );

    if (!matchingZone) {
      // Check if fastener is still physically valid (e.g. sloped roof screw into a post)
      const stillValid = auditSingleFastener(f, nextParts, nextPartMap, nextBoxMap);
      if (stillValid?.status === 'ok') {
        updated.push(f);
      } else {
        // Boards were pulled apart — remove orphaned floating screw cleanly
        removedCount++;
      }
      continue;
    }

    const host = nextPartMap.get(matchingZone.hostPartId);
    if (!host) {
      removedCount++;
      continue;
    }

    const axisIdx =
      matchingZone.axis === 'x' ? 0 : matchingZone.axis === 'y' ? 1 : 2;
    const u = f.jointParamU ?? 0.5;
    const longCoord =
      matchingZone.longMin + (matchingZone.longMax - matchingZone.longMin) * u;

    const coords: [number, number, number] = [0, 0, 0];
    coords[axisIdx] = matchingZone.faceCoordMm;
    coords[matchingZone.longAxisIdx] = longCoord;
    coords[matchingZone.shortAxisIdx] = matchingZone.shortMid;

    const headWorld = new THREE.Vector3(...coords);
    const normWorld = new THREE.Vector3(...matchingZone.normalWorld);
    const newLocalPos = worldToPartLocalPrecise(host, headWorld);
    const newLocalNorm = worldNormalToPartLocalPrecise(host, normWorld);

    const candidate: Fastener = {
      ...f,
      localPosition: newLocalPos,
      localNormal: newLocalNorm,
      jointAxis: matchingZone.axis,
      jointParamU: u,
    };

    const audit = auditSingleFastener(candidate, nextParts, nextPartMap, nextBoxMap);
    if (audit?.status === 'ok') {
      const shifted =
        Math.hypot(
          newLocalPos[0] - f.localPosition[0],
          newLocalPos[1] - f.localPosition[1],
          newLocalPos[2] - f.localPosition[2]
        ) > 0.5;
      if (shifted) movedCount++;
      updated.push(candidate);
    } else {
      // Try the zone's recommended screw length if board thickness changed
      const resizedCandidate: Fastener = {
        ...candidate,
        type: matchingZone.recommendedScrew,
      };
      const retryAudit = auditSingleFastener(
        resizedCandidate,
        nextParts,
        nextPartMap,
        nextBoxMap
      );
      if (retryAudit?.status === 'ok') {
        movedCount++;
        updated.push(resizedCandidate);
      } else {
        removedCount++;
      }
    }
  }

  return { fasteners: updated, movedCount, removedCount };
}

/**
 * Computes interior clearances ("prześwity w świetle") from the selected part
 * to the nearest neighboring surfaces (up, down/floor, left, right, back)
 * including enabled room walls & ceiling so dimensions can be clicked and edited directly in 3D.
 */
export function computePartClearances(
  selectedPart: FurniturePart,
  allParts: FurniturePart[],
  room?: RoomConfig
): ClearanceGuide[] {
  const sb = getPartWorldBox(selectedPart);
  const cx = (sb.minX + sb.maxX) / 2;
  const cy = (sb.minY + sb.maxY) / 2;
  const cz = (sb.minZ + sb.maxZ) / 2;

  const guides: ClearanceGuide[] = [];
  const otherBoxes = allParts
    .filter((p) => p.id !== selectedPart.id)
    .map((p) => ({ part: p, box: getPartWorldBox(p) }));

  const overlaps1D = (aMin: number, aMax: number, bMin: number, bMax: number) =>
    Math.min(aMax, bMax) - Math.max(aMin, bMin) > 8;

  const isSameGroupPart = (other?: FurniturePart) =>
    Boolean(selectedPart.groupId && other?.groupId && other.groupId === selectedPart.groupId);

  // DOWN (-Y): start with floor Y = 0
  let downDist = sb.minY;
  let downTarget = 'Podłoga';
  let downTargetPart: FurniturePart | undefined;
  for (const { part, box } of otherBoxes) {
    if (
      overlaps1D(sb.minX, sb.maxX, box.minX, box.maxX) &&
      overlaps1D(sb.minZ, sb.maxZ, box.minZ, box.maxZ) &&
      box.maxY <= sb.minY + 0.5
    ) {
      const gap = sb.minY - box.maxY;
      if (gap < downDist) {
        downDist = gap;
        downTarget = part.name;
        downTargetPart = part;
      }
    }
  }
  if (downDist > 1 && downDist <= 3000) {
    guides.push({
      direction: 'down',
      distanceMm: Math.round(downDist),
      startWorld: [cx, sb.minY, cz],
      endWorld: [cx, sb.minY - downDist, cz],
      targetName: downTarget,
      targetPartId: downTargetPart?.id,
      isSameGroup: isSameGroupPart(downTargetPart),
    });
  }

  // UP (+Y): boards above or room ceiling
  let upDist = Infinity;
  let upTarget = '';
  let upTargetPart: FurniturePart | undefined;
  if (room?.enabled && room.showCeiling && room.heightMm >= sb.maxY - 0.5) {
    upDist = room.heightMm - sb.maxY;
    upTarget = 'Sufit';
  }
  for (const { part, box } of otherBoxes) {
    if (
      overlaps1D(sb.minX, sb.maxX, box.minX, box.maxX) &&
      overlaps1D(sb.minZ, sb.maxZ, box.minZ, box.maxZ) &&
      box.minY >= sb.maxY - 0.5
    ) {
      const gap = box.minY - sb.maxY;
      if (gap < upDist) {
        upDist = gap;
        upTarget = part.name;
        upTargetPart = part;
      }
    }
  }
  if (upDist > 1 && upDist <= 3000) {
    guides.push({
      direction: 'up',
      distanceMm: Math.round(upDist),
      startWorld: [cx, sb.maxY, cz],
      endWorld: [cx, sb.maxY + upDist, cz],
      targetName: upTarget,
      targetPartId: upTargetPart?.id,
      isSameGroup: isSameGroupPart(upTargetPart),
    });
  }

  // LEFT (-X): boards or room left wall
  let leftDist = Infinity;
  let leftTarget = '';
  let leftTargetPart: FurniturePart | undefined;
  if (room?.enabled && room.showLeftWall) {
    const wallX = -room.widthMm / 2;
    if (wallX <= sb.minX + 0.5) {
      leftDist = sb.minX - wallX;
      leftTarget = 'Ściana lewa';
    }
  }
  for (const { part, box } of otherBoxes) {
    if (
      overlaps1D(sb.minY, sb.maxY, box.minY, box.maxY) &&
      overlaps1D(sb.minZ, sb.maxZ, box.minZ, box.maxZ) &&
      box.maxX <= sb.minX + 0.5
    ) {
      const gap = sb.minX - box.maxX;
      if (gap < leftDist) {
        leftDist = gap;
        leftTarget = part.name;
        leftTargetPart = part;
      }
    }
  }
  if (leftDist > 1 && leftDist <= 3500) {
    guides.push({
      direction: 'left',
      distanceMm: Math.round(leftDist),
      startWorld: [sb.minX, cy, cz],
      endWorld: [sb.minX - leftDist, cy, cz],
      targetName: leftTarget,
      targetPartId: leftTargetPart?.id,
      isSameGroup: isSameGroupPart(leftTargetPart),
    });
  }

  // RIGHT (+X): boards or room right wall
  let rightDist = Infinity;
  let rightTarget = '';
  let rightTargetPart: FurniturePart | undefined;
  if (room?.enabled && room.showRightWall) {
    const wallX = room.widthMm / 2;
    if (wallX >= sb.maxX - 0.5) {
      rightDist = wallX - sb.maxX;
      rightTarget = 'Ściana prawa';
    }
  }
  for (const { part, box } of otherBoxes) {
    if (
      overlaps1D(sb.minY, sb.maxY, box.minY, box.maxY) &&
      overlaps1D(sb.minZ, sb.maxZ, box.minZ, box.maxZ) &&
      box.minX >= sb.maxX - 0.5
    ) {
      const gap = box.minX - sb.maxX;
      if (gap < rightDist) {
        rightDist = gap;
        rightTarget = part.name;
        rightTargetPart = part;
      }
    }
  }
  if (rightDist > 1 && rightDist <= 3500) {
    guides.push({
      direction: 'right',
      distanceMm: Math.round(rightDist),
      startWorld: [sb.maxX, cy, cz],
      endWorld: [sb.maxX + rightDist, cy, cz],
      targetName: rightTarget,
      targetPartId: rightTargetPart?.id,
      isSameGroup: isSameGroupPart(rightTargetPart),
    });
  }

  // BACK (-Z): distance to back wall when room is enabled (useful for pipe clearance or wall alignment)
  if (room?.enabled && room.showBackWall && room.backWallZMm <= sb.minZ + 0.5) {
    let backDist = sb.minZ - room.backWallZMm;
    let backTarget = 'Ściana tylna';
    let backTargetPart: FurniturePart | undefined;
    for (const { part, box } of otherBoxes) {
      if (
        overlaps1D(sb.minX, sb.maxX, box.minX, box.maxX) &&
        overlaps1D(sb.minY, sb.maxY, box.minY, box.maxY) &&
        box.maxZ <= sb.minZ + 0.5
      ) {
        const gap = sb.minZ - box.maxZ;
        if (gap < backDist) {
          backDist = gap;
          backTarget = part.name;
          backTargetPart = part;
        }
      }
    }
    if (backDist > 1 && backDist <= 2500) {
      guides.push({
        direction: 'back',
        distanceMm: Math.round(backDist),
        startWorld: [cx, cy, sb.minZ],
        endWorld: [cx, cy, sb.minZ - backDist],
        targetName: backTarget,
        targetPartId: backTargetPart?.id,
        isSameGroup: isSameGroupPart(backTargetPart),
      });
    }
  }

  return guides;
}

/**
 * Exact saw/miter angles for sloped boards and custom 2D polygon corners.
 */
export function computeSawCutAngles(part: FurniturePart): SawCutAngle[] {
  const angles: SawCutAngle[] = [];

  if (part.kind === 'profile') {
    const startDeg = Math.abs(part.beamCutStartDeg ?? 0);
    const endDeg = Math.abs(part.beamCutEndDeg ?? 0);
    if (startDeg > 0.4) {
      angles.push({
        label: 'Zacios start',
        interiorDeg: Math.round((90 - startDeg) * 10) / 10,
        sawMiterDeg: Math.round(startDeg * 10) / 10,
      });
    }
    if (endDeg > 0.4) {
      angles.push({
        label: 'Zacios koniec',
        interiorDeg: Math.round((90 - endDeg) * 10) / 10,
        sawMiterDeg: Math.round(endDeg * 10) / 10,
      });
    }
    return angles;
  }

  if (part.kind === 'sloped') {
    const tl = Math.max(0, part.slopeTopLeft ?? 0);
    const tr = Math.max(0, part.slopeTopRight ?? 0);
    const bl = Math.max(0, part.slopeBottomLeft ?? 0);
    const br = Math.max(0, part.slopeBottomRight ?? 0);
    const w = Math.max(1, part.width);

    if (Math.abs(tl - tr) > 1) {
      const slopeDeg = (Math.atan2(Math.abs(tl - tr), w) * 180) / Math.PI;
      angles.push({
        label: 'Skos górny',
        interiorDeg: Math.round((90 - slopeDeg) * 10) / 10,
        sawMiterDeg: Math.round(slopeDeg * 10) / 10,
      });
    }
    if (Math.abs(bl - br) > 1) {
      const slopeDeg = (Math.atan2(Math.abs(bl - br), w) * 180) / Math.PI;
      angles.push({
        label: 'Skos dolny',
        interiorDeg: Math.round((90 - slopeDeg) * 10) / 10,
        sawMiterDeg: Math.round(slopeDeg * 10) / 10,
      });
    }
    return angles;
  }

  if (part.kind === 'custom' && part.customPolygon && part.customPolygon.length >= 3) {
    const pts = part.customPolygon;
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const prev = pts[(i - 1 + n) % n];
      const curr = pts[i];
      const next = pts[(i + 1) % n];
      const v1x = prev[0] - curr[0];
      const v1y = prev[1] - curr[1];
      const v2x = next[0] - curr[0];
      const v2y = next[1] - curr[1];
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      if (l1 < 1 || l2 < 1) continue;
      const dot = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)));
      const angleDeg = (Math.acos(dot) * 180) / Math.PI;
      if (Math.abs(angleDeg - 90) > 0.6 && Math.abs(angleDeg - 180) > 0.6) {
        const miter = Math.round(Math.abs(90 - angleDeg) * 10) / 10;
        angles.push({
          label: `Narożnik P${i + 1}`,
          interiorDeg: Math.round(angleDeg * 10) / 10,
          sawMiterDeg: miter,
        });
      }
    }
  }

  return angles;
}

/**
 * Checks 2D polygon edges for self-intersection (crossed/bowtie contours).
 * Returns indices of edges involved in any intersection.
 */
function orient2D(a: [number, number], b: [number, number], c: [number, number]): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function pointOnSegmentStrict2D(
  p: [number, number],
  a: [number, number],
  b: [number, number],
  tol = 1e-4
): boolean {
  const minX = Math.min(a[0], b[0]) - tol;
  const maxX = Math.max(a[0], b[0]) + tol;
  const minY = Math.min(a[1], b[1]) - tol;
  const maxY = Math.max(a[1], b[1]) + tol;
  return p[0] >= minX && p[0] <= maxX && p[1] >= minY && p[1] <= maxY;
}

function segmentsProperlyIntersect(
  a: [number, number],
  b: [number, number],
  c: [number, number],
  d: [number, number]
): boolean {
  const lenAB = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const lenCD = Math.hypot(d[0] - c[0], d[1] - c[1]);
  if (lenAB < 1e-7 || lenCD < 1e-7) return false;

  // Scale-invariant relative tolerance for orientation predicates (mm²)
  const eps = Math.max(1e-7, 1e-9 * lenAB * lenCD);
  const o1 = orient2D(a, b, c);
  const o2 = orient2D(a, b, d);
  const o3 = orient2D(c, d, a);
  const o4 = orient2D(c, d, b);

  // Strict crossing intersection
  if (
    ((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) &&
    ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps))
  ) {
    return true;
  }

  // Collinear overlap or T-junction (catches zero-area folded spikes and retracing edges)
  const colTol = Math.max(1e-4, 1e-6 * lenAB * lenCD);
  if (Math.abs(o1) <= colTol && pointOnSegmentStrict2D(c, a, b)) return true;
  if (Math.abs(o2) <= colTol && pointOnSegmentStrict2D(d, a, b)) return true;
  if (Math.abs(o3) <= colTol && pointOnSegmentStrict2D(a, c, d)) return true;
  if (Math.abs(o4) <= colTol && pointOnSegmentStrict2D(b, c, d)) return true;

  return false;
}

export function findSelfIntersectingEdges(
  points: [number, number][],
  closed: boolean
): Set<number> {
  const bad = new Set<number>();
  const n = points.length;
  const edgeCount = closed ? n : n - 1;
  if (edgeCount < 3) return bad;

  for (let i = 0; i < edgeCount; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];

    for (let j = i + 2; j < edgeCount; j++) {
      // Skip adjacent edges (including closing edge to edge 0)
      if (closed && i === 0 && j === edgeCount - 1) continue;
      const c = points[j];
      const d = points[(j + 1) % n];
      if (segmentsProperlyIntersect(a, b, c, d)) {
        bad.add(i);
        bad.add(j);
      }
    }
  }

  return bad;
}

/**
 * Mirrors a part cleanly across a vertical X plane (default X = 0):
 * flips slopes, door handles, edge banding L/R, rotations, and custom 2D shapes.
 */
export function mirrorPartX(
  part: FurniturePart,
  pivotX = 0,
  asDuplicate = false
): FurniturePart {
  const flipHandle = (h?: HandleSide): HandleSide | undefined => {
    if (h === 'left') return 'right';
    if (h === 'right') return 'left';
    return h;
  };

  let mirroredPoly: [number, number][] | undefined = part.customPolygon;
  if (part.kind === 'custom' && part.customPolygon && part.customPolygon.length >= 3) {
    // Flip X and reverse order to preserve counter-clockwise winding
    mirroredPoly = part.customPolygon
      .map(([x, y]) => [-x, y] as [number, number])
      .reverse();
  }

  const mirroredEdge = part.edgeBanding
    ? {
        ...part.edgeBanding,
        left: part.edgeBanding.right,
        right: part.edgeBanding.left,
      }
    : undefined;

  return {
    ...part,
    id: asDuplicate ? `part-${Date.now()}-${Math.floor(Math.random() * 10000)}` : part.id,
    groupId: asDuplicate ? undefined : part.groupId,
    name: asDuplicate ? `${part.name} (lustro)` : part.name,
    position: [
      Math.round((2 * pivotX - part.position[0]) * 10) / 10,
      part.position[1],
      part.position[2],
    ],
    rotation: [part.rotation[0], -part.rotation[1], -part.rotation[2]],
    slopeTopLeft: part.slopeTopRight,
    slopeTopRight: part.slopeTopLeft,
    slopeBottomLeft: part.slopeBottomRight,
    slopeBottomRight: part.slopeBottomLeft,
    handleSide: flipHandle(part.handleSide),
    edgeBanding: mirroredEdge,
    customPolygon: mirroredPoly,
  };
}

/**
 * Computes fresh, non-colliding `groupId` assignments when duplicating parts or whole groups:
 * - If an ENTIRE group is being duplicated (all members selected, or a parametric group),
 *   assigns a brand-new unique `groupId` so the duplicate is its own independent group.
 * - If only a single part or partial subset of a group is duplicated, omits it from the map
 *   so callers assign `groupId: undefined` (never re-attaching copies to the original group!).
 */
export function resolveDuplicatedGroupIdMap(
  srcParts: FurniturePart[],
  allParts: FurniturePart[],
  parametricGroupIds: Set<string>,
  suffix: string
): Map<string, string> {
  const existingGroupIds = new Set<string>();
  const totalByGroup = new Map<string, number>();
  for (const p of allParts) {
    if (!p.groupId) continue;
    existingGroupIds.add(p.groupId);
    totalByGroup.set(p.groupId, (totalByGroup.get(p.groupId) ?? 0) + 1);
  }

  const copiedByGroup = new Map<string, number>();
  for (const p of srcParts) {
    if (!p.groupId) continue;
    copiedByGroup.set(p.groupId, (copiedByGroup.get(p.groupId) ?? 0) + 1);
  }

  const remap = new Map<string, string>();
  copiedByGroup.forEach((copiedCount, gid) => {
    const totalCount = totalByGroup.get(gid) ?? 0;
    const isCompleteGroup = copiedCount > 0 && copiedCount === totalCount;
    const shouldKeepAsNewGroup =
      isCompleteGroup && (copiedCount >= 2 || parametricGroupIds.has(gid));
    if (!shouldKeepAsNewGroup) return;

    // Strip any previous trailing copy hash ` #xyz` to avoid `#abc #def #ghi` chains
    const baseName = gid.replace(/\s+#[a-z0-9]{3,6}$/i, '');
    let candidate = `${baseName} #${suffix}`;
    let attempt = 2;
    while (existingGroupIds.has(candidate) || Array.from(remap.values()).includes(candidate)) {
      candidate = `${baseName} #${suffix}${attempt}`;
      attempt++;
    }
    remap.set(gid, candidate);
  });

  return remap;
}

/**
 * Duplicates a shelf vertically into `count` total shelves distributed across `spanHeightMm`
 * so every gap ("prześwit w świetle") between shelves is identical.
 * Returns only the newly created shelves (excluding the original base shelf).
 */
export function createEvenShelfArray(
  basePart: FurniturePart,
  newCopiesCount: number,
  totalSpanHeightMm: number
): { newParts: FurniturePart[]; clearanceMm: number } {
  const count = Math.max(1, Math.min(10, Math.round(newCopiesCount)));
  const box = getPartWorldBox(basePart);
  const thickness = Math.max(4, box.maxY - box.minY);
  const usableSpan = Math.max(thickness * (count + 1) + 40, totalSpanHeightMm);

  // Distribute evenly from basePart.position[1] upward across usableSpan
  const stepCenterY = usableSpan / count;
  const clearanceMm = Math.round(stepCenterY - thickness);

  const newParts: FurniturePart[] = [];
  for (let i = 1; i <= count; i++) {
    newParts.push({
      ...basePart,
      id: `part-${Date.now()}-${i}-${Math.floor(Math.random() * 1000)}`,
      name: `${basePart.name} #${i + 1}`,
      position: [
        basePart.position[0],
        Math.round((basePart.position[1] + stepCenterY * i) * 10) / 10,
        basePart.position[2],
      ],
      customPolygon: basePart.customPolygon
        ? basePart.customPolygon.map(([x, y]) => [x, y] as [number, number])
        : undefined,
      edgeBanding: basePart.edgeBanding ? { ...basePart.edgeBanding } : undefined,
    });
  }

  return { newParts, clearanceMm };
}

/**
 * Aligns 2+ selected boards to a common Left/Right/CenterX/Bottom/Top/Front/Back edge
 * while preserving exact geometry and resyncing relational fasteners.
 */
export function alignSelectedParts(
  parts: FurniturePart[],
  fasteners: Fastener[],
  selectedIds: string[],
  mode: import('../types/furniture').AlignMode
): { parts: FurniturePart[]; fasteners: Fastener[] } {
  const idSet = new Set(selectedIds);
  const targets = parts.filter((p) => idSet.has(p.id));
  if (targets.length < 2) return { parts, fasteners };

  const boxes = new Map<string, WorldBox>();
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;

  for (const p of targets) {
    const b = getPartWorldBox(p);
    boxes.set(p.id, b);
    minX = Math.min(minX, b.minX);
    maxX = Math.max(maxX, b.maxX);
    minY = Math.min(minY, b.minY);
    maxY = Math.max(maxY, b.maxY);
    minZ = Math.min(minZ, b.minZ);
    maxZ = Math.max(maxZ, b.maxZ);
  }
  const midX = (minX + maxX) / 2;

  const nextParts = parts.map((p) => {
    if (!idSet.has(p.id)) return p;
    const b = boxes.get(p.id)!;
    let dx = 0,
      dy = 0,
      dz = 0;
    if (mode === 'left') dx = minX - b.minX;
    else if (mode === 'right') dx = maxX - b.maxX;
    else if (mode === 'centerX') dx = midX - (b.minX + b.maxX) / 2;
    else if (mode === 'bottom') dy = minY - b.minY;
    else if (mode === 'top') dy = maxY - b.maxY;
    else if (mode === 'front') dz = maxZ - b.maxZ;
    else if (mode === 'back') dz = minZ - b.minZ;

    if (Math.abs(dx) < 0.1 && Math.abs(dy) < 0.1 && Math.abs(dz) < 0.1) return p;
    return {
      ...p,
      position: [
        Math.round((p.position[0] + dx) * 10) / 10,
        Math.max(10, Math.round((p.position[1] + dy) * 10) / 10),
        Math.round((p.position[2] + dz) * 10) / 10,
      ] as [number, number, number],
    };
  });

  const synced = syncFastenersWithParts(parts, nextParts, fasteners, idSet);
  return { parts: nextParts, fasteners: synced.fasteners };
}

/**
 * Evenly distributes 3+ selected boards along X, Y, or Z with identical clear gaps between them.
 */
export function distributeSelectedParts(
  parts: FurniturePart[],
  fasteners: Fastener[],
  selectedIds: string[],
  axis: 'x' | 'y' | 'z'
): { parts: FurniturePart[]; fasteners: Fastener[] } {
  const idSet = new Set(selectedIds);
  const items = parts
    .filter((p) => idSet.has(p.id))
    .map((p) => {
      const b = getPartWorldBox(p);
      const min = axis === 'x' ? b.minX : axis === 'y' ? b.minY : b.minZ;
      const max = axis === 'x' ? b.maxX : axis === 'y' ? b.maxY : b.maxZ;
      return { part: p, min, max, size: max - min, center: (min + max) / 2 };
    })
    .sort((a, b) => a.center - b.center);

  if (items.length < 3) return { parts, fasteners };

  const first = items[0];
  const last = items[items.length - 1];
  const totalSpan = last.max - first.min;
  const totalOccupied = items.reduce((s, it) => s + it.size, 0);
  const gap = (totalSpan - totalOccupied) / (items.length - 1);

  const deltaById = new Map<string, number>();
  let cursor = first.min;
  for (const it of items) {
    const targetCenter = cursor + it.size / 2;
    deltaById.set(it.part.id, targetCenter - it.center);
    cursor += it.size + gap;
  }

  const nextParts = parts.map((p) => {
    const d = deltaById.get(p.id);
    if (d === undefined || Math.abs(d) < 0.1) return p;
    const pos: [number, number, number] = [...p.position];
    const idx = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
    pos[idx] = Math.round((pos[idx] + d) * 10) / 10;
    if (idx === 1) pos[1] = Math.max(10, pos[1]);
    return { ...p, position: pos };
  });

  const synced = syncFastenersWithParts(parts, nextParts, fasteners, idSet);
  return { parts: nextParts, fasteners: synced.fasteners };
}

export function groupSelectedParts(
  parts: FurniturePart[],
  selectedIds: string[],
  cabinetGroupIds?: Set<string>
): { parts: FurniturePart[]; groupId: string; addedToExisting: boolean; totalInGroup: number } {
  const idSet = new Set(selectedIds);
  const existingGroups = new Set<string>();
  let preferredGroupId: string | null = null;

  for (const p of parts) {
    if (!idSet.has(p.id) || !p.groupId) continue;
    existingGroups.add(p.groupId);
    if (!preferredGroupId && (!cabinetGroupIds || !cabinetGroupIds.has(p.groupId))) {
      preferredGroupId = p.groupId;
    }
  }

  // Pull in any remaining members of non-cabinet groups that were partially selected so no fragments split off
  for (const p of parts) {
    if (
      p.groupId &&
      existingGroups.has(p.groupId) &&
      (!cabinetGroupIds || !cabinetGroupIds.has(p.groupId))
    ) {
      idSet.add(p.id);
    }
  }

  const addedToExisting = Boolean(preferredGroupId && existingGroups.size >= 1);
  const groupId = preferredGroupId ?? `grp_${Date.now().toString(36)}`;
  let totalInGroup = 0;

  const nextParts = parts.map((p) => {
    if (idSet.has(p.id)) {
      totalInGroup += 1;
      return { ...p, groupId };
    }
    return p;
  });

  return {
    groupId,
    parts: nextParts,
    addedToExisting,
    totalInGroup,
  };
}

export function ungroupSelectedParts(
  parts: FurniturePart[],
  selectedIds: string[]
): FurniturePart[] {
  const idSet = new Set(selectedIds);
  const targetGroups = new Set<string>();
  for (const p of parts) {
    if (idSet.has(p.id) && p.groupId) targetGroups.add(p.groupId);
  }
  return parts.map((p) =>
    idSet.has(p.id) || (p.groupId && targetGroups.has(p.groupId))
      ? { ...p, groupId: undefined }
      : p
  );
}

export type CarpentryJoinMode =
  | 'corner_l'
  | 't_joint'
  | 'stack_top'
  | 'side_by_side'
  | 'in_line';

type AxisKey = 'x' | 'y' | 'z';

function getBoxSpan(b: WorldBox, axis: AxisKey): { min: number; max: number; size: number; center: number } {
  const min = axis === 'x' ? b.minX : axis === 'y' ? b.minY : b.minZ;
  const max = axis === 'x' ? b.maxX : axis === 'y' ? b.maxY : b.maxZ;
  return { min, max, size: max - min, center: (min + max) / 2 };
}

function getLongestWorldAxis(b: WorldBox): AxisKey {
  const sx = b.maxX - b.minX;
  const sy = b.maxY - b.minY;
  const sz = b.maxZ - b.minZ;
  if (sy >= sx && sy >= sz) return 'y';
  if (sx >= sy && sx >= sz) return 'x';
  return 'z';
}

function getLocalLongestAxis(p: FurniturePart): AxisKey {
  if (p.height >= p.width && p.height >= p.depth) return 'y';
  if (p.width >= p.height && p.width >= p.depth) return 'x';
  return 'z';
}

/**
 * Returns a clean 90-degree Euler rotation [rx, ry, rz] that orients `part`'s
 * longest local dimension along `targetAxis`.
 */
function rotationToAlignLongestAxis(
  part: FurniturePart,
  targetAxis: AxisKey
): [number, number, number] {
  const localLong = getLocalLongestAxis(part);
  if (localLong === targetAxis) return [0, 0, 0];
  if (localLong === 'y' && targetAxis === 'x') return [0, 0, 90];
  if (localLong === 'y' && targetAxis === 'z') return [90, 0, 0];
  if (localLong === 'x' && targetAxis === 'y') return [0, 0, 90];
  if (localLong === 'x' && targetAxis === 'z') return [0, 90, 0];
  if (localLong === 'z' && targetAxis === 'x') return [0, 90, 0];
  if (localLong === 'z' && targetAxis === 'y') return [90, 0, 0];
  return [0, 0, 0];
}

function roundMm(val: number): number {
  return Math.round(val * 10) / 10;
}

/**
 * Commercial CAD carpentry mate / join engine for 2+ selected parts (e.g. kantówki, beams, panels).
 * Preserves the first selected part as the stationary anchor and aligns/orients the second part
 * to an exact 0 mm flush joint (Corner 90° L, T-Joint, Stack on Top, Side-by-Side, or Collinear In-Line).
 */
export function joinSelectedParts(
  parts: FurniturePart[],
  fasteners: Fastener[],
  selectedIds: string[],
  mode: CarpentryJoinMode
): { parts: FurniturePart[]; fasteners: Fastener[]; summary: string } {
  const orderedSelected = selectedIds
    .map((id) => parts.find((p) => p.id === id))
    .filter((p): p is FurniturePart => Boolean(p && !p.locked && !p.hidden));

  if (orderedSelected.length < 2) {
    return { parts, fasteners, summary: 'Zaznacz co najmniej 2 odblokowane elementy' };
  }

  // Side-by-side supports 2 OR MORE parts chained cleanly in one straight flush row (0 mm gap)
  if (mode === 'side_by_side') {
    const anchor = orderedSelected[0];
    const anchorBox = getPartWorldBox(anchor);
    const anchorMinY = anchorBox.minY;
    const anchorCenterZ = (anchorBox.minZ + anchorBox.maxZ) / 2;

    // Sort remaining items left-to-right relative to their current X or preserve selection order
    const rest = orderedSelected.slice(1);
    const updates = new Map<string, { position: [number, number, number]; rotation: [number, number, number] }>();
    let cursorX = anchorBox.maxX;

    for (const p of rest) {
      const b = getPartWorldBox(p);
      const dx = cursorX - b.minX;
      const dy = anchorMinY - b.minY;
      const dz = anchorCenterZ - (b.minZ + b.maxZ) / 2;
      const nextPos: [number, number, number] = [
        roundMm(p.position[0] + dx),
        roundMm(p.position[1] + dy),
        roundMm(p.position[2] + dz),
      ];
      updates.set(p.id, { position: nextPos, rotation: p.rotation });
      cursorX += b.maxX - b.minX;
    }

    const changedIds = new Set(updates.keys());
    const nextParts = parts.map((p) => {
      const u = updates.get(p.id);
      return u ? { ...p, position: u.position, rotation: u.rotation } : p;
    });
    const synced = syncFastenersWithParts(parts, nextParts, fasteners, changedIds);
    return {
      parts: nextParts,
      fasteners: synced.fasteners,
      summary: `Ustawiono ${orderedSelected.length} elem. obok siebie w jednej linii (styk 0 mm)`,
    };
  }

  // 2-element carpentry mate joints: 1st selected = base anchor, 2nd selected = mated part
  let basePart = orderedSelected[0];
  let movePart = orderedSelected[1];
  let baseBox = getPartWorldBox(basePart);
  let moveBox = getPartWorldBox(movePart);

  // Smart ergonomic override for stack_top: if user selected a floating beam first and a standing post second,
  // place the beam cleanly ON TOP of the standing post instead of stacking the post onto the floating beam!
  if (mode === 'stack_top' && baseBox.minY > moveBox.minY + 80) {
    const tmpP = basePart;
    basePart = movePart;
    movePart = tmpP;
    const tmpB = baseBox;
    baseBox = moveBox;
    moveBox = tmpB;
  }

  let nextRot: [number, number, number] = [...movePart.rotation];
  let orientedMove: FurniturePart = { ...movePart, rotation: nextRot };
  let mBox = moveBox;

  const baseLong = getLongestWorldAxis(baseBox);
  let moveLong = getLongestWorldAxis(mBox);

  let dx = 0;
  let dy = 0;
  let dz = 0;
  let summary = '';

  if (mode === 'corner_l' || mode === 't_joint') {
    // Ensure perpendicular orientation if both elements are currently parallel
    if (moveLong === baseLong) {
      const targetPerp: AxisKey =
        baseLong === 'y' ? 'x' : baseLong === 'x' ? 'z' : 'x';
      nextRot = rotationToAlignLongestAxis(movePart, targetPerp);
      orientedMove = { ...movePart, rotation: nextRot };
      mBox = getPartWorldBox(orientedMove);
      moveLong = getLongestWorldAxis(mBox);
    }

    const axes: AxisKey[] = ['x', 'y', 'z'];
    const sharedAxis =
      axes.find((a) => a !== baseLong && a !== moveLong) ?? 'z';

    const baseShared = getBoxSpan(baseBox, sharedAxis);
    const moveShared = getBoxSpan(mBox, sharedAxis);
    const deltaShared = baseShared.center - moveShared.center;

    const baseAlongMove = getBoxSpan(baseBox, moveLong);
    const moveAlongMove = getBoxSpan(mBox, moveLong);
    // Snap near end of movePart flush to the side of basePart it is currently closer to
    const onNegativeSide = moveAlongMove.center < baseAlongMove.center;
    const deltaAlongMove = onNegativeSide
      ? baseAlongMove.min - moveAlongMove.max
      : baseAlongMove.max - moveAlongMove.min;

    const baseAlongBase = getBoxSpan(baseBox, baseLong);
    const moveAlongBase = getBoxSpan(mBox, baseLong);
    let deltaAlongBase = 0;
    if (mode === 'corner_l') {
      // Flush outer corner: snap top-to-top (or max-to-max) if closer to max end, else min-to-min
      const closerToMax = moveAlongBase.center >= baseAlongBase.center;
      deltaAlongBase = closerToMax
        ? baseAlongBase.max - moveAlongBase.max
        : baseAlongBase.min - moveAlongBase.min;
      summary = 'Połączono pod kątem prostym — narożnik L (90°, styk 0 mm)';
    } else {
      // T-joint: center movePart cleanly along the middle of basePart
      deltaAlongBase = baseAlongBase.center - moveAlongBase.center;
      summary = 'Połączono w literę T (środek, 90°, styk 0 mm)';
    }

    const deltas: Record<AxisKey, number> = { x: 0, y: 0, z: 0 };
    deltas[sharedAxis] = deltaShared;
    deltas[moveLong] = deltaAlongMove;
    deltas[baseLong] = deltaAlongBase;
    dx = deltas.x;
    dy = deltas.y;
    dz = deltas.z;
  } else if (mode === 'stack_top') {
    // Rest movePart 0 mm flush ON TOP of basePart
    dy = baseBox.maxY - mBox.minY;
    dz = (baseBox.minZ + baseBox.maxZ) / 2 - (mBox.minZ + mBox.maxZ) / 2;

    const bCenterX = (baseBox.minX + baseBox.maxX) / 2;
    const mCenterX = (mBox.minX + mBox.maxX) / 2;
    const bSpanX = baseBox.maxX - baseBox.minX;
    const mSpanX = mBox.maxX - mBox.minX;

    // If a long horizontal beam is sitting on a narrower post, flush its outer edge or center nicely
    if (mSpanX > bSpanX * 1.4 && Math.abs(mCenterX - bCenterX) > bSpanX * 0.45) {
      dx = mCenterX < bCenterX ? baseBox.maxX - mBox.maxX : baseBox.minX - mBox.minX;
    } else {
      dx = bCenterX - mCenterX;
    }
    summary = 'Ustawiono idealnie na górze (styk 0 mm)';
  } else if (mode === 'in_line') {
    // Collinear end-to-end splice along basePart's longest axis
    nextRot = rotationToAlignLongestAxis(movePart, baseLong);
    orientedMove = { ...movePart, rotation: nextRot };
    mBox = getPartWorldBox(orientedMove);

    const deltas: Record<AxisKey, number> = { x: 0, y: 0, z: 0 };
    for (const axis of ['x', 'y', 'z'] as AxisKey[]) {
      const bSpan = getBoxSpan(baseBox, axis);
      const mSpan = getBoxSpan(mBox, axis);
      if (axis === baseLong) {
        const beforeBase = mSpan.center < bSpan.center;
        deltas[axis] = beforeBase ? bSpan.min - mSpan.max : bSpan.max - mSpan.min;
      } else {
        deltas[axis] = bSpan.center - mSpan.center;
      }
    }
    dx = deltas.x;
    dy = deltas.y;
    dz = deltas.z;
    summary = 'Połączono w jednej linii (czoło do czoła, styk 0 mm)';
  }

  let nextPos: [number, number, number] = [
    roundMm(movePart.position[0] + dx),
    roundMm(movePart.position[1] + dy),
    roundMm(movePart.position[2] + dz),
  ];

  // Floor safety: prevent the joined element from dipping below floor Y = 0
  const finalBox = getPartWorldBox({ ...movePart, position: nextPos, rotation: nextRot });
  if (finalBox.minY < 0) {
    nextPos = [nextPos[0], roundMm(nextPos[1] - finalBox.minY), nextPos[2]];
  }

  const changedIds = new Set<string>([movePart.id]);
  const nextParts = parts.map((p) =>
    p.id === movePart.id ? { ...p, position: nextPos, rotation: nextRot } : p
  );
  const synced = syncFastenersWithParts(parts, nextParts, fasteners, changedIds);
  return { parts: nextParts, fasteners: synced.fasteners, summary };
}

/**
 * Automatically computes the inside 90° corner between two selected timber/steel elements
 * and builds a properly sized, flush-aligned 3D galvanized steel carpentry L-bracket.
 */
export function buildCornerBracketForPair(
  parts: FurniturePart[],
  selectedIds: string[]
): { bracket: Omit<FurniturePart, 'id'>; summary: string } | null {
  const pair = selectedIds
    .map((id) => parts.find((p) => p.id === id))
    .filter((p): p is FurniturePart => Boolean(p && !p.hidden));
  if (pair.length < 2) return null;

  const boxA = getPartWorldBox(pair[0]);
  const boxB = getPartWorldBox(pair[1]);

  const spanA = {
    x: boxA.maxX - boxA.minX,
    y: boxA.maxY - boxA.minY,
    z: boxA.maxZ - boxA.minZ,
  };
  const spanB = {
    x: boxB.maxX - boxB.minX,
    y: boxB.maxY - boxB.minY,
    z: boxB.maxZ - boxB.minZ,
  };

  const minSection = Math.min(
    Math.min(spanA.x, spanA.y, spanA.z),
    Math.min(spanB.x, spanB.y, spanB.z)
  );
  const leg = minSection <= 55 ? 60 : minSection <= 90 ? 90 : 105;
  const widthD = minSection <= 55 ? 40 : minSection <= 90 ? 65 : 90;
  const wallT = leg >= 105 ? 5 : leg >= 90 ? 4 : 3.5;

  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const cAx = (boxA.minX + boxA.maxX) / 2;
  const cAy = (boxA.minY + boxA.maxY) / 2;
  const cAz = (boxA.minZ + boxA.maxZ) / 2;
  const cBx = (boxB.minX + boxB.maxX) / 2;
  const cBy = (boxB.minY + boxB.maxY) / 2;
  const cBz = (boxB.minZ + boxB.maxZ) / 2;

  const contactX = (clamp(cBx, boxA.minX, boxA.maxX) + clamp(cAx, boxB.minX, boxB.maxX)) / 2;
  const contactY = (clamp(cBy, boxA.minY, boxA.maxY) + clamp(cAy, boxB.minY, boxB.maxY)) / 2;
  const contactZ = (clamp(cBz, boxA.minZ, boxA.maxZ) + clamp(cAz, boxB.minZ, boxB.maxZ)) / 2;

  const axisA = getLongestWorldAxis(boxA);
  const axisB = getLongestWorldAxis(boxB);

  const half = leg / 2;
  const lPoly: [number, number][] = [
    [-half, -half],
    [half, -half],
    [half, -half + wallT],
    [-half + wallT, -half + wallT],
    [-half + wallT, half],
    [-half, half],
  ];

  let rotation: [number, number, number] = [0, 0, 0];
  let posX = contactX;
  let posY = contactY;
  let posZ = contactZ;

  const pairAxes = new Set<AxisKey>([axisA, axisB]);
  if (pairAxes.has('x') && pairAxes.has('z')) {
    const dirX = cAx + cBx - 2 * contactX >= 0 ? 1 : -1;
    const dirZ = cAz + cBz - 2 * contactZ >= 0 ? 1 : -1;
    posX = contactX + dirX * (half * 0.72);
    posZ = contactZ + dirZ * (half * 0.72);
    const ry = dirX > 0 && dirZ > 0 ? 0 : dirX < 0 && dirZ > 0 ? 90 : dirX < 0 && dirZ < 0 ? 180 : -90;
    rotation = [90, ry, 0];
  } else if (pairAxes.has('y') && pairAxes.has('z')) {
    const dirY = cAy + cBy - 2 * contactY >= 0 ? 1 : -1;
    const dirZ = cAz + cBz - 2 * contactZ >= 0 ? 1 : -1;
    posY = contactY + dirY * (half * 0.72);
    posZ = contactZ + dirZ * (half * 0.72);
    const rz = dirY > 0 ? (dirZ > 0 ? 0 : 90) : dirZ > 0 ? -90 : 180;
    rotation = [0, 90, rz];
  } else {
    const dirX = cAx + cBx - 2 * contactX >= 0 ? 1 : -1;
    const dirY = cAy + cBy - 2 * contactY >= 0 ? 1 : -1;
    posX = contactX + dirX * (half * 0.72);
    posY = contactY + dirY * (half * 0.72);
    const rz = dirX > 0 && dirY > 0 ? 0 : dirX < 0 && dirY > 0 ? 90 : dirX < 0 && dirY < 0 ? 180 : -90;
    rotation = [0, 0, rz];
  }

  const safeY = Math.max(half, roundMm(posY));
  const bracket: Omit<FurniturePart, 'id'> = {
    name: `Kątownik ciesielski ${leg}×${leg}×${widthD}`,
    kind: 'custom',
    materialId: 'steel_galv',
    width: leg,
    height: leg,
    depth: widthD,
    customPolygon: lPoly,
    position: [roundMm(posX), safeY, roundMm(posZ)],
    rotation,
  };

  return {
    bracket,
    summary: `Wstawiono kątownik ${leg}×${leg}×${widthD} mm w narożnik połączenia`,
  };
}

export type ShelfLoadStatus = 'ok' | 'warning' | 'critical';

export interface ShelfDeflectionAudit {
  partId: string;
  partName: string;
  /** Longest unsupported clear span between physical vertical supports (mm) */
  maxUnsupportedSpanMm: number;
  thicknessMm: number;
  depthMm: number;
  /** Assumed uniform distributed load (kg per linear meter, e.g. 30 kg/m books) */
  loadKgPerM: number;
  /** Total load on that unsupported span (kg) */
  spanLoadKg: number;
  /** Estimated mid-span sag under load (mm) using Euler-Bernoulli beam formula */
  deflectionMm: number;
  /** Safe recommended max load on this span keeping sag <= 2.0 mm (kg) */
  safeMaxLoadKg: number;
  status: ShelfLoadStatus;
  recommendation: string;
}

function getMaterialElasticModulusMpa(materialId: string): number {
  switch (materialId) {
    case 'steel_black':
    case 'steel_galv':
      return 200_000;
    case 'glass_clear':
      return 70_000;
    case 'larch_impregnated':
    case 'larch_wood':
      return 12_000; // European larch C27 structural timber
    case 'pine_timber':
    case 'spruce_c24':
      return 11_000; // EN 338 C24 structural pine/spruce mean E0,mean = 11 000 MPa
    case 'spruce_plank':
    case 'pine_wood':
      return 10_500;
    case 'birch_plywood':
      return 7200;
    case 'osb3':
      return 3800;
    case 'concrete_top':
      return 12_000;
    case 'hdf_white':
    case 'hdf_black':
      return 3200;
    default:
      // EN 312 P2 melamine-faced furniture board / MDF short-term elastic modulus (creep applied once below)
      return 2800;
  }
}

export interface TimberDeflectionAudit {
  partId: string;
  partName: string;
  memberKind: 'rafter' | 'joist' | 'beam' | 'post';
  spanMm: number;
  sectionWidthMm: number;
  sectionHeightMm: number;
  tributarySpacingMm: number;
  designLoadKnM2: number;
  deflectionMm: number;
  limitWarnMm: number;
  limitCritMm: number;
  roofPitchDeg?: number;
  snowZone?: SnowLoadZone;
  bendingUtilizationPct?: number;
  shearUtilizationPct?: number;
  /** Combined EC5 §6.3.2/§6.3.3 axial compression + lateral-torsional bending interaction (%) */
  combinedInteractionPct?: number;
  /** EC5 §6.3.3 lateral-torsional buckling stability factor k_crit (0..1) */
  kCrit?: number;
  /** EC5 §6.5.2 notched-beam fracture reduction factor k_v (0..1) for birdsmouth/notched supports */
  notchFactorKv?: number;
  /** Effective buckling length factor K (1.0 braced, 1.5 semi-rigid sway, 2.0 unbraced cantilever) */
  bucklingLengthFactorK?: number;
  /** Timoshenko shear deflection component δ_V (mm) included in total deflectionMm */
  shearDeflectionMm?: number;
  bucklingUtilizationPct?: number;
  slendernessRatio?: number;
  thrustForceKn?: number;
  thrustWarning?: string;
  status: ShelfLoadStatus;
  recommendation: string;
}

export interface ContinuousBeamSolution {
  /** Support moments M_0..M_m [N·mm] (negative = hogging over support) */
  supportMomentsNmm: number[];
  /** Maximum absolute design bending moment across all spans & supports [N·mm] */
  maxAbsMomentNmm: number;
  /** Maximum shear force at any support face [N] */
  maxShearN: number;
  /** Peak downward deflection across interior spans [mm] (bending + Timoshenko shear) */
  maxSpanDeflectionMm: number;
  /** Index of the governing interior span */
  governingSpanIndex: number;
  /** Pure Timoshenko shear deflection component on governing span [mm] */
  governingShearDeflectionMm: number;
}

/**
 * Exact multi-span continuous Euler–Bernoulli + Timoshenko beam solver using
 * Clapeyron's Three-Moment Theorem (tridiagonal Thomas algorithm, O(m) exact).
 * Handles arbitrary span lengths L_1..L_m and optional left/right cantilever overhangs.
 */
export function solveContinuousBeamClapeyron(
  spansMm: number[],
  wNPerMm: number,
  E: number,
  I: number,
  G: number,
  areaMm2: number,
  leftOverhangMm = 0,
  rightOverhangMm = 0
): ContinuousBeamSolution {
  const m = spansMm.length;
  if (m === 0) {
    return {
      supportMomentsNmm: [0],
      maxAbsMomentNmm: 0,
      maxShearN: 0,
      maxSpanDeflectionMm: 0,
      governingSpanIndex: 0,
      governingShearDeflectionMm: 0,
    };
  }

  const M = new Array<number>(m + 1).fill(0);
  // End cantilever hogging moments (negative convention)
  M[0] = leftOverhangMm > 0 ? -0.5 * wNPerMm * leftOverhangMm * leftOverhangMm : 0;
  M[m] = rightOverhangMm > 0 ? -0.5 * wNPerMm * rightOverhangMm * rightOverhangMm : 0;

  // Interior supports 1..(m-1): tridiagonal system
  // L_i * M_{i-1} + 2*(L_i + L_{i+1}) * M_i + L_{i+1} * M_{i+1} = -w * (L_i^3 + L_{i+1}^3) / 4
  const nInt = m - 1;
  if (nInt > 0) {
    const a = new Array<number>(nInt).fill(0);
    const b = new Array<number>(nInt).fill(0);
    const c = new Array<number>(nInt).fill(0);
    const d = new Array<number>(nInt).fill(0);

    for (let k = 0; k < nInt; k++) {
      const L1 = spansMm[k];
      const L2 = spansMm[k + 1];
      a[k] = L1;
      b[k] = 2 * (L1 + L2);
      c[k] = L2;
      let rhs = -0.25 * wNPerMm * (L1 * L1 * L1 + L2 * L2 * L2);
      if (k === 0) rhs -= L1 * M[0];
      if (k === nInt - 1) rhs -= L2 * M[m];
      d[k] = rhs;
    }

    // Thomas forward sweep
    for (let k = 1; k < nInt; k++) {
      const mult = a[k] / b[k - 1];
      b[k] -= mult * c[k - 1];
      d[k] -= mult * d[k - 1];
    }
    // Back substitution
    M[nInt] = d[nInt - 1] / b[nInt - 1];
    for (let k = nInt - 2; k >= 0; k--) {
      M[k + 1] = (d[k] - c[k] * M[k + 2]) / b[k];
    }
  }

  let maxAbsMomentNmm = Math.max(...M.map((v) => Math.abs(v)));
  let maxShearN = Math.max(wNPerMm * leftOverhangMm, wNPerMm * rightOverhangMm);
  let maxSpanDeflectionMm = 0;
  let governingSpanIndex = 0;
  let governingShearDeflectionMm = 0;

  const kappa = 1.2; // Rectangular cross-section Timoshenko shear correction factor
  const denomEI = Math.max(1e-6, E * I);
  const denomGA = Math.max(1e-6, G * areaMm2);

  for (let k = 0; k < m; k++) {
    const L = spansMm[k];
    const ML = M[k];
    const MR = M[k + 1];
    const VL = 0.5 * wNPerMm * L + (MR - ML) / L;
    const VR = wNPerMm * L - VL;
    maxShearN = Math.max(maxShearN, Math.abs(VL), Math.abs(VR));

    if (wNPerMm > 1e-12) {
      const xZeroV = VL / wNPerMm;
      if (xZeroV > 0 && xZeroV < L) {
        const mPos = ML + VL * xZeroV - 0.5 * wNPerMm * xZeroV * xZeroV;
        if (Math.abs(mPos) > maxAbsMomentNmm) maxAbsMomentNmm = Math.abs(mPos);
      }
    }

    const evalDefl = (x: number): { yTotal: number; yShear: number } => {
      const u = L - x;
      const yBending =
        (wNPerMm * x * (L * L * L - 2 * L * x * x + x * x * x)) / (24 * denomEI) +
        (ML * u * (L * L - u * u) + MR * x * (L * L - x * x)) / (6 * denomEI * L);
      const yShear = (kappa * wNPerMm * x * u) / (2 * denomGA);
      return { yTotal: Math.max(0, yBending + yShear), yShear };
    };

    // Coarse 16-point bracket + 4-iteration Newton–Raphson polish on y'(x) = 0 (exact to < 1e-11 mm!)
    let bestX = L * 0.5;
    let spanMaxDefl = 0;
    let spanPeakShear = 0;
    const steps = 16;
    for (let s = 1; s < steps; s++) {
      const x = (L * s) / steps;
      const { yTotal, yShear } = evalDefl(x);
      if (yTotal > spanMaxDefl) {
        spanMaxDefl = yTotal;
        spanPeakShear = yShear;
        bestX = x;
      }
    }
    let x = bestX;
    for (let it = 0; it < 4; it++) {
      const u = L - x;
      const yp =
        (wNPerMm * (L * L * L - 6 * L * x * x + 4 * x * x * x)) / (24 * denomEI) +
        (ML * (-L * L + 3 * u * u) + MR * (L * L - 3 * x * x)) / (6 * denomEI * L) +
        (kappa * wNPerMm * (L - 2 * x)) / (2 * denomGA);
      const ypp =
        (wNPerMm * (-12 * L * x + 12 * x * x)) / (24 * denomEI) +
        (ML * (-6 * u) + MR * (-6 * x)) / (6 * denomEI * L) -
        (kappa * wNPerMm) / denomGA;
      if (Math.abs(ypp) < 1e-18) break;
      const xNext = Math.max(1e-4 * L, Math.min((1 - 1e-4) * L, x - yp / ypp));
      const { yTotal, yShear } = evalDefl(xNext);
      if (yTotal >= spanMaxDefl) {
        spanMaxDefl = yTotal;
        spanPeakShear = yShear;
        x = xNext;
      } else {
        break;
      }
    }

    if (spanMaxDefl >= maxSpanDeflectionMm) {
      maxSpanDeflectionMm = spanMaxDefl;
      governingSpanIndex = k;
      governingShearDeflectionMm = spanPeakShear;
    }
  }

  return {
    supportMomentsNmm: M,
    maxAbsMomentNmm,
    maxShearN,
    maxSpanDeflectionMm,
    governingSpanIndex,
    governingShearDeflectionMm,
  };
}

const TIMBER_MEMBER_MATERIALS = new Set<string>([
  'pine_timber',
  'spruce_plank',
  'larch_impregnated',
  'spruce_c24',
  'pine_wood',
  'larch_wood',
]);

/**
 * PN-EN 1991-1-3 snow shape coefficient μ₁(α) for pitched roofs.
 */
function getRoofSnowShapeFactor(pitchDeg: number): number {
  const a = Math.max(0, Math.min(85, Math.abs(pitchDeg)));
  if (a <= 30) return 0.8;
  if (a >= 60) return 0.0;
  return 0.8 * ((60 - a) / 30);
}

/**
 * Eurocode 5 (PN-EN 1995-1-1) & PN-EN 1991-1-3 timber structural analyzer:
 * - SGU deflection (L/250 warning, L/200 critical) with Timoshenko shear deflection δ_V = 1.2 w L²/(8 G A),
 *   exact Clapeyron 2-span continuous beam analysis for collar-tied rafters, true bearing span,
 *   exact perpendicular sibling spacing, and exact cos²(α) snow vs cos(α) dead-load projection.
 * - SGN (ULS) combined axial compression + bending + lateral-torsional buckling stability (§6.3.2 & §6.3.3 k_crit),
 *   and EC5 §6.5.2 notched-beam shear fracture factor k_v for birdsmouth seat cuts.
 * - Vertical post Euler buckling check with sway-aware effective buckling length K (1.0 braced, 1.5 frame, 2.0 unbraced).
 * - Gable roof horizontal thrust check H = q·L²/(8·f) when gable roofs ≥ 1800 mm lack collar ties.
 */
export function analyzeTimberMemberDeflection(
  parts: FurniturePart[],
  defaultSnowLoadKnM2 = 1.2,
  timberConfigs?: Record<string, TimberStructureConfig>,
  roofConfigs?: Record<string, StandaloneRoofConfig>
): Map<string, TimberDeflectionAudit> {
  const result = new Map<string, TimberDeflectionAudit>();
  const timberMembers = parts.filter((p) => {
    if (
      p.hidden ||
      p.kind === 'appliance' ||
      p.hardwareTag === 'timber_connector' ||
      p.hardwareTag === 'post_anchor'
    ) {
      return false;
    }
    const isTimber = TIMBER_MEMBER_MATERIALS.has(p.materialId);
    if (!isTimber) return false;
    return (
      p.kind === 'profile' ||
      p.stockMode === 'linear' ||
      /krokiew|legar|kalenic|belka|oczep|jętka|słup/i.test(p.name)
    );
  });

  if (timberMembers.length === 0) return result;

  const boxes = new Map<string, WorldBox>();
  for (const p of timberMembers) {
    boxes.set(p.id, getPartWorldBox(p));
  }

  // Group structural context: posts, collar-tie elevation, bracing/knee-braces, roof decking/battens
  const postsPerGroup = new Map<string, number>();
  const hasCollarTieInGroup = new Set<string>();
  const collarTieYByGroup = new Map<string, number>();
  const hasBracingInGroup = new Set<string>();
  const hasRoofLateralRestraintInGroup = new Set<string>();

  for (const p of parts) {
    if (p.hidden || !p.groupId) continue;
    if (/jętka|kleszcz/i.test(p.name)) {
      hasCollarTieInGroup.add(p.groupId);
      collarTieYByGroup.set(p.groupId, p.position[1]);
    }
    if (/miecz|zastrzał/i.test(p.name)) {
      hasBracingInGroup.add(p.groupId);
    }
    if (/łata|kontrłata|poszycie|deskowanie|dach/i.test(p.name) && p.kind !== 'profile') {
      hasRoofLateralRestraintInGroup.add(p.groupId);
    }
    if (/ściana|elewacj|płyta osb|okładzina/i.test(p.name)) {
      hasBracingInGroup.add(p.groupId);
    }
  }
  for (const p of timberMembers) {
    if (!p.groupId) continue;
    if (/słup/i.test(p.name) && !/słupek/i.test(p.name)) {
      postsPerGroup.set(p.groupId, (postsPerGroup.get(p.groupId) ?? 0) + 1);
    }
    if (/łata|kontrłata/i.test(p.name)) {
      hasRoofLateralRestraintInGroup.add(p.groupId);
    }
  }

  // C24 softwood design values (PN-EN 338 + PN-EN 1995-1-1, service class 2, medium-term k_mod = 0.8, γ_M = 1.3)
  const kMod = 0.8;
  const gammaM = 1.3;
  const fmK = 24.0; // MPa
  const fmD = (kMod * fmK) / gammaM; // 14.77 MPa
  const fvD = (kMod * 4.0) / gammaM; // 2.46 MPa
  const fc0K = 21.0; // MPa
  const fc0D = (kMod * fc0K) / gammaM; // 12.92 MPa
  const E005 = 7400; // MPa (5th percentile modulus for buckling & LTB)

  for (const p of timberMembers) {
    // Skip roof battens/counter-battens, knee braces, sills, and small blocking
    if (/łata|kontrłata|miecz|zastrzał|podwalina|przewiązka|deskowanie|poszycie|słupek/i.test(p.name)) {
      continue;
    }

    const b = boxes.get(p.id)!;
    const dx = b.maxX - b.minX;
    const dy = b.maxY - b.minY;
    const dz = b.maxZ - b.minZ;
    const horizSpan = Math.hypot(dx, dz);

    const tCfg = p.groupId ? timberConfigs?.[p.groupId] : undefined;
    const rCfg = p.groupId ? roofConfigs?.[p.groupId] : undefined;
    const snowZone: SnowLoadZone = tCfg?.snowZone ?? rCfg?.snowZone ?? 3;
    const snowSkKnM2 =
      tCfg?.snowZone || rCfg?.snowZone
        ? SNOW_ZONE_LOAD_KN_M2[snowZone]
        : Math.max(0.7, defaultSnowLoadKnM2);

    // ─── A. VERTICAL POST EULER BUCKLING CHECK (PN-EN 1995-1-1 §6.3.2, sway-aware K) ───
    const isVerticalPost =
      dy >= 1000 &&
      dy > horizSpan * 1.4 &&
      (/słup/i.test(p.name) || Math.min(p.width, p.depth) >= 60);

    if (isVerticalPost) {
      const postHeightMm = Math.round(dy);
      const secA = Math.round(Math.min(p.width, p.depth));
      const secB = Math.round(Math.max(p.width, p.depth));
      if (secA < 45) continue;

      const groupPostCount = p.groupId ? (postsPerGroup.get(p.groupId) ?? 1) : 1;
      const isBraced = Boolean(
        tCfg?.addKneeBraces ||
          (tCfg?.claddingStyle && tCfg.claddingStyle !== 'none') ||
          (p.groupId && hasBracingInGroup.has(p.groupId))
      );
      // Effective buckling length factor K:
      // - K = 1.0: braced frame with knee braces / shear walls (non-sway hinged-hinged)
      // - K = 1.5: multi-post frame tied by top wall plate without diagonal knee braces (semi-sway)
      // - K = 2.0: isolated unbraced free-standing cantilever post (P_cr is 4x lower!)
      const bucklingLengthFactorK = isBraced ? 1.0 : groupPostCount >= 4 ? 1.5 : 2.0;

      const areaMm2 = secA * secB;
      const iMinMm = secA / Math.sqrt(12); // radius of gyration around weak axis
      const lEffMm = postHeightMm * bucklingLengthFactorK;
      const lambda = lEffMm / iMinMm;
      const lambdaRel = (lambda / Math.PI) * Math.sqrt(fc0K / E005);
      let kc = 1.0;
      if (lambdaRel > 0.3) {
        const betaC = 0.2; // solid structural timber
        const k = 0.5 * (1 + betaC * (lambdaRel - 0.3) + lambdaRel * lambdaRel);
        kc = Math.min(1.0, 1 / (k + Math.sqrt(Math.max(0.0001, k * k - lambdaRel * lambdaRel))));
      }

      // Estimate tributary roof area carried by this post
      const roofAreaM2 = tCfg
        ? ((tCfg.widthMm + (tCfg.overhangMm ?? 0) * 2) / 1000) *
          ((tCfg.depthMm + (tCfg.overhangMm ?? 0) * 2) / 1000)
        : 12.0;
      const effectivePostCount = Math.max(4, groupPostCount);
      const tribAreaM2 = roofAreaM2 / effectivePostCount;
      const roofPitch = tCfg?.roofPitchDeg ?? 15;
      const mu1 = getRoofSnowShapeFactor(roofPitch);
      // ULS axial load N_Ed [N]: (1.35 * g + 1.5 * mu1 * s_k) kN/m² * area [m²] * 1000
      const qDesignKnM2 = 1.35 * 0.55 + 1.5 * mu1 * snowSkKnM2;
      const nEdN = qDesignKnM2 * tribAreaM2 * 1000;
      const nCRdN = kc * areaMm2 * fc0D;
      const bucklingUtilizationPct = Math.round((nEdN / Math.max(1, nCRdN)) * 100);
      const slendernessRatio = Math.round(lambda);

      let status: ShelfLoadStatus = 'ok';
      let recommendation = `Eurokod 5 (słup) OK — wyboczenie ${bucklingUtilizationPct}% (K=${bucklingLengthFactorK.toFixed(1)}, smukłość λ=${slendernessRatio}, k_c=${kc.toFixed(2)}, przekrój ${secA}×${secB} mm, strefa śniegowa ${snowZone}).`;
      if (bucklingUtilizationPct >= 100 || slendernessRatio > 150) {
        status = 'critical';
        recommendation = `Ryzyko wyboczenia słupa! Wytężenie ${bucklingUtilizationPct}% (K=${bucklingLengthFactorK.toFixed(1)}, λ=${slendernessRatio}${!isBraced ? ' — brak stężeń/mieczy zwiększa l_ef!' : ''}). Zwiększ przekrój słupa (obecnie ${secA}×${secB} mm) lub dodaj zastrzały/miecze.`;
      } else if (bucklingUtilizationPct >= 80 || slendernessRatio > 120) {
        status = 'warning';
        recommendation = `Podwyższona smukłość słupa (K=${bucklingLengthFactorK.toFixed(1)}, λ=${slendernessRatio}, wytężenie ${bucklingUtilizationPct}%). Rozważ przekrój min. ${Math.max(120, secA + 20)}×${Math.max(120, secB + 20)} mm lub miecze stężające (redukcja K→1,0).`;
      }

      result.set(p.id, {
        partId: p.id,
        partName: p.name,
        memberKind: 'post',
        spanMm: postHeightMm,
        sectionWidthMm: secA,
        sectionHeightMm: secB,
        tributarySpacingMm: Math.round(Math.sqrt(tribAreaM2) * 1000),
        designLoadKnM2: Math.round((0.55 + mu1 * snowSkKnM2) * 100) / 100,
        deflectionMm: 0,
        limitWarnMm: 0,
        limitCritMm: 0,
        snowZone,
        bucklingLengthFactorK,
        bucklingUtilizationPct,
        slendernessRatio,
        status,
        recommendation,
      });
      continue;
    }

    // Skip other predominantly vertical pieces
    if (dy > horizSpan * 1.15) continue;

    // ─── B. RAFTERS, FLOOR JOISTS & HORIZONTAL BEAMS (SGU + SGN + TIMOSHENKO + EC5 INTERACTION) ───
    const dims = [
      { axis: 'x' as const, val: p.width },
      { axis: 'y' as const, val: p.height },
      { axis: 'z' as const, val: p.depth },
    ];
    const longest = dims.reduce((a, c) => (c.val > a.val ? c : a), dims[0]);
    const fullLengthMm = Math.round(longest.val);
    if (fullLengthMm < 600) continue;

    // Section height h resists vertical bending (typically local Y for rafters/beams/joists)
    const sectionHeightMm = Math.round(
      longest.axis === 'y' ? Math.max(p.width, p.depth) : p.height
    );
    const sectionWidthMm = Math.round(
      longest.axis === 'x' ? p.depth : longest.axis === 'z' ? p.width : Math.min(p.width, p.depth)
    );
    if (sectionHeightMm < 35 || sectionWidthMm < 24) continue;

    const lowerName = p.name.toLowerCase();
    const memberKind: TimberDeflectionAudit['memberKind'] = lowerName.includes('krokiew')
      ? 'rafter'
      : lowerName.includes('legar')
        ? 'joist'
        : 'beam';

    // Determine true roof pitch angle from part quaternion or config
    const quat = getPartQuaternion(p);
    const localLongVec =
      longest.axis === 'x'
        ? new THREE.Vector3(1, 0, 0)
        : longest.axis === 'y'
          ? new THREE.Vector3(0, 1, 0)
          : new THREE.Vector3(0, 0, 1);
    const worldLongVec = localLongVec.clone().applyQuaternion(quat).normalize();
    const measuredPitchDeg = THREE.MathUtils.radToDeg(
      Math.asin(Math.min(0.99, Math.abs(worldLongVec.y)))
    );
    const roofPitchDeg =
      memberKind === 'rafter'
        ? Math.round(
            Math.max(
              measuredPitchDeg,
              tCfg?.roofPitchDeg ?? rCfg?.pitchDeg ?? measuredPitchDeg
            ) * 10
          ) / 10
        : 0;
    const pitchRad = THREE.MathUtils.degToRad(roofPitchDeg);
    const cosAlpha = Math.max(0.25, Math.cos(pitchRad));
    const sinAlpha = Math.sin(pitchRad);

    // True bearing span L_eff: for rafters deduct eaves overhang(s) instead of inflating L^4 with cantilevers!
    let bearingSpanMm = fullLengthMm;
    let eaveOverhangSlopeMm = 0;
    if (memberKind === 'rafter') {
      const cfgOverhang = tCfg?.overhangMm ?? rCfg?.overhangEaveMm ?? 0;
      const roofType = tCfg?.roofType ?? rCfg?.roofType;
      if (cfgOverhang > 0) {
        const slopeOverhang = cfgOverhang / cosAlpha;
        eaveOverhangSlopeMm = slopeOverhang;
        const overhangCount = roofType === 'shed' ? 2 : 1;
        bearingSpanMm = Math.max(600, Math.round(fullLengthMm - overhangCount * slopeOverhang));
      } else if (tCfg && tCfg.roofType === 'gable') {
        bearingSpanMm = Math.max(600, Math.round((tCfg.widthMm / 2) / cosAlpha));
      } else if (rCfg && rCfg.roofType === 'gable') {
        bearingSpanMm = Math.max(600, Math.round((rCfg.widthMm / 2) / cosAlpha));
      }
    }

    const isGableRafter =
      memberKind === 'rafter' &&
      (tCfg?.roofType === 'gable' || rCfg?.roofType === 'gable') &&
      roofPitchDeg >= 8;
    const hasCollarTies = Boolean(
      tCfg?.addCollarTies ||
        rCfg?.includeCollarTies ||
        (p.groupId && hasCollarTieInGroup.has(p.groupId))
    );

    // Estimate tributary spacing perpendicular to the beam's true world-space horizontal run axis
    const horizRunDir = new THREE.Vector3(worldLongVec.x, 0, worldLongVec.z);
    if (horizRunDir.lengthSq() < 1e-4) {
      horizRunDir.set(1, 0, 0);
    } else {
      horizRunDir.normalize();
    }
    const perpDir = new THREE.Vector3(-horizRunDir.z, 0, horizRunDir.x);

    let nearestSpacing = Infinity;
    for (const other of timberMembers) {
      if (other.id === p.id) continue;
      if (p.groupId && other.groupId && other.groupId !== p.groupId) continue;
      const sameFamily =
        (memberKind === 'rafter' && /krokiew/i.test(other.name)) ||
        (memberKind === 'joist' && /legar/i.test(other.name)) ||
        (memberKind === 'beam' && other.groupId === p.groupId && !/krokiew|legar|słup/i.test(other.name));
      if (!sameFamily) continue;
      if (Math.abs(other.position[1] - p.position[1]) > 180) continue;

      const deltaXZ = new THREE.Vector3(
        other.position[0] - p.position[0],
        0,
        other.position[2] - p.position[2]
      );
      const perpDist = Math.abs(deltaXZ.dot(perpDir));
      const parallelDist = Math.abs(deltaXZ.dot(horizRunDir));
      if (perpDist >= 160 && parallelDist < bearingSpanMm * 0.65 && perpDist < nearestSpacing) {
        nearestSpacing = perpDist;
      }
    }
    const resolvedSpacing = Number.isFinite(nearestSpacing)
      ? nearestSpacing
      : memberKind === 'rafter'
        ? (tCfg?.rafterSpacingMm ?? rCfg?.rafterSpacingMm ?? 600)
        : 600;
    const tributarySpacingMm = Math.round(Math.max(250, Math.min(1400, resolvedSpacing)));

    // Characteristic loads (PN-EN 1991-1-1 & PN-EN 1991-1-3)
    const mu1 = memberKind === 'rafter' ? getRoofSnowShapeFactor(roofPitchDeg) : 0.8;
    const gkKnM2 = memberKind === 'joist' ? 0.35 : 0.45;
    const qkKnM2 = memberKind === 'joist' ? Math.max(1.5, snowSkKnM2) : mu1 * snowSkKnM2;

    // Normal load perpendicular to member axis:
    // For pitched rafters: snow acts on horizontal plan -> s * cos²(α); dead load acts on slope -> g * cos(α)
    const qPerpCharKnM2 =
      memberKind === 'rafter'
        ? qkKnM2 * cosAlpha * cosAlpha + gkKnM2 * cosAlpha
        : qkKnM2 + gkKnM2;
    const qPerpUlsKnM2 =
      memberKind === 'rafter'
        ? 1.5 * qkKnM2 * cosAlpha * cosAlpha + 1.35 * gkKnM2 * cosAlpha
        : 1.5 * qkKnM2 + 1.35 * gkKnM2;

    // Section mechanical properties (Euler-Bernoulli + Timoshenko shear modulus G ≈ E / 16 for softwood C24)
    const E = getMaterialElasticModulusMpa(p.materialId);
    const G = E / 16; // PN-EN 338 C24: E0,mean = 11000 MPa, Gmean = 690 MPa (~E/16)
    const areaMm2 = sectionWidthMm * sectionHeightMm;
    const I = (sectionWidthMm * Math.pow(sectionHeightMm, 3)) / 12; // mm⁴
    const creepFactor = 1.25; // Eurocode 5 w_fin = w_inst * (1 + ψ2 * k_def) for medium-term snow

    const wCharNPerMm = qPerpCharKnM2 * (tributarySpacingMm / 1000);
    const wUlsNPerMm = qPerpUlsKnM2 * (tributarySpacingMm / 1000);

    // 1. Structural Span Model:
    // If a gable rafter has a collar tie, solve exact 2-span continuous beam via Clapeyron's Three-Moment Theorem
    // using actual collar-tie elevation from scene (or standard 0.62 lower / 0.38 upper split), replacing hardcoded 0.78!
    let L = bearingSpanMm;
    let rawBendingPlusShearDefl: number;
    let shearDeflectionMm: number;
    let mDesignNmm: number;
    let vDesignN: number;

    if (memberKind === 'rafter' && isGableRafter && hasCollarTies && bearingSpanMm >= 1200) {
      let lowerRatio = 0.62;
      if (p.groupId && collarTieYByGroup.has(p.groupId) && dy > 200) {
        const tieY = collarTieYByGroup.get(p.groupId)!;
        const measured = (tieY - b.minY) / dy;
        if (measured > 0.35 && measured < 0.82) lowerRatio = measured;
      }
      const L1 = Math.max(400, Math.round(bearingSpanMm * lowerRatio));
      const L2 = Math.max(300, bearingSpanMm - L1);
      L = Math.max(L1, L2);

      const sguSol = solveContinuousBeamClapeyron(
        [L1, L2],
        wCharNPerMm,
        E,
        I,
        G,
        areaMm2,
        eaveOverhangSlopeMm,
        0
      );
      const ulsSol = solveContinuousBeamClapeyron(
        [L1, L2],
        wUlsNPerMm,
        E,
        I,
        G,
        areaMm2,
        eaveOverhangSlopeMm,
        0
      );
      rawBendingPlusShearDefl = sguSol.maxSpanDeflectionMm * creepFactor;
      shearDeflectionMm = Math.round(sguSol.governingShearDeflectionMm * creepFactor * 100) / 100;
      mDesignNmm = ulsSol.maxAbsMomentNmm;
      vDesignN = ulsSol.maxShearN;
    } else {
      // Single-span Euler–Bernoulli bending + Timoshenko shear deflection (δ_V = 1.2 * w * L² / (8 G A))
      const rawBend = ((5 * wCharNPerMm * Math.pow(L, 4)) / (384 * E * I)) * creepFactor;
      const rawShear = ((1.2 * wCharNPerMm * L * L) / (8 * G * areaMm2)) * creepFactor;
      rawBendingPlusShearDefl = rawBend + rawShear;
      shearDeflectionMm = Math.round(rawShear * 100) / 100;
      mDesignNmm = (wUlsNPerMm * L * L) / 8;
      vDesignN = (wUlsNPerMm * L) / 2;
    }

    const deflectionMm = Math.round(rawBendingPlusShearDefl * 100) / 100;
    const limitWarnMm = Math.round((L / 250) * 10) / 10;
    const limitCritMm = Math.round((L / 200) * 10) / 10;

    // 2. SGN (ULS) Bending, Lateral-Torsional Buckling (k_crit), and Combined Axial+Bending Interaction
    const sectionModulusMm3 = (sectionWidthMm * sectionHeightMm * sectionHeightMm) / 6;
    const sigmaM = mDesignNmm / Math.max(1, sectionModulusMm3);

    // EC5 §6.3.3 Lateral-Torsional Buckling factor k_crit
    const hasLateralBracing = Boolean(
      tCfg?.addRoofBattens ||
        rCfg?.includeRoofBattens ||
        rCfg?.includeDeck ||
        (p.groupId && hasRoofLateralRestraintInGroup.has(p.groupId))
    );
    const lEfLtb = hasLateralBracing ? 0.35 * L : 0.9 * L;
    const sigmaMCrit = (0.78 * sectionWidthMm * sectionWidthMm * E005) / Math.max(1, sectionHeightMm * lEfLtb);
    const lambdaRelM = Math.sqrt(fmK / Math.max(0.1, sigmaMCrit));
    const kCrit =
      lambdaRelM <= 0.75
        ? 1.0
        : lambdaRelM <= 1.4
          ? Math.max(0.1, 1.56 - 0.75 * lambdaRelM)
          : Math.max(0.1, 1 / (lambdaRelM * lambdaRelM));
    const bendingUtilizationPct = Math.round((sigmaM / (kCrit * fmD)) * 100);

    // EC5 §6.3.2 Combined Axial Compression + Bending Stability on inclined rafters
    let combinedInteractionPct = bendingUtilizationPct;
    if (memberKind === 'rafter' && sinAlpha > 0.05) {
      // Axial compression along sloped rafter: q_parallel = (1.5 * qk * cos(α) + 1.35 * gk) * sin(α)
      const qParallelUlsKnM2 = (1.5 * qkKnM2 * cosAlpha + 1.35 * gkKnM2) * sinAlpha;
      const wParallelNPerMm = qParallelUlsKnM2 * (tributarySpacingMm / 1000);
      const nEdAxialN = wParallelNPerMm * bearingSpanMm;
      const sigmaC0D = nEdAxialN / Math.max(1, areaMm2);

      // In-plane strong-axis buckling (roof battens restrain out-of-plane; if unbraced also consider weak axis)
      const iEffRafter = hasLateralBracing
        ? sectionHeightMm / Math.sqrt(12)
        : Math.min(sectionWidthMm, sectionHeightMm) / Math.sqrt(12);
      const lambdaRafter = L / iEffRafter;
      const lambdaRelRafter = (lambdaRafter / Math.PI) * Math.sqrt(fc0K / E005);
      let kcRafter = 1.0;
      if (lambdaRelRafter > 0.3) {
        const betaC = 0.2;
        const kVal = 0.5 * (1 + betaC * (lambdaRelRafter - 0.3) + lambdaRelRafter * lambdaRelRafter);
        kcRafter = Math.min(
          1.0,
          1 / (kVal + Math.sqrt(Math.max(0.0001, kVal * kVal - lambdaRelRafter * lambdaRelRafter)))
        );
      }
      // PN-EN 1995-1-1 eq. (6.23) / (6.35): σ_c,0,d / (k_c * f_c,0,d) + σ_m,d / (k_crit * f_m,d) <= 1.0
      const etaComb = sigmaC0D / (kcRafter * fc0D) + sigmaM / (kCrit * fmD);
      combinedInteractionPct = Math.round(etaComb * 100);
    }

    // 3. EC5 §6.5.2 Notched-Beam Shear & Fracture Check (k_v) using actual birdsmouth notch depth
    const birdsmouthOp = p.joinery?.find((op) => op.kind === 'birdsmouth');
    const hasBirdsmouth =
      Boolean(birdsmouthOp) ||
      (memberKind === 'rafter' &&
        (Boolean(p.customPolygon && p.customPolygon.length > 4) || roofPitchDeg >= 5));
    let notchFactorKv = 1.0;
    let hEffShear = sectionHeightMm;
    if (hasBirdsmouth) {
      const notchDepthMm = birdsmouthOp
        ? Math.max(5, Math.min(sectionHeightMm * 0.5, birdsmouthOp.depthMm))
        : Math.min(sectionHeightMm * 0.28, 45);
      hEffShear = Math.max(sectionHeightMm * 0.5, sectionHeightMm - notchDepthMm);
      const alphaNotch = Math.max(0.4, Math.min(0.99, hEffShear / sectionHeightMm));
      // PN-EN 1995-1-1 §6.5.2 eq. (6.62) for solid softwood (k_n = 5.0, vertical notch i = 0, support offset x = 40 mm)
      const kn = 5.0;
      const xSupportMm = 40;
      const denomKv =
        Math.sqrt(sectionHeightMm) *
        (Math.sqrt(alphaNotch * (1 - alphaNotch)) +
          0.8 * (xSupportMm / sectionHeightMm) * Math.sqrt(1 / alphaNotch - alphaNotch * alphaNotch));
      notchFactorKv = Math.max(0.25, Math.min(1.0, kn / Math.max(1e-4, denomKv)));
    }
    const tauD = (1.5 * vDesignN) / Math.max(1, sectionWidthMm * hEffShear);
    const shearUtilizationPct = Math.round((tauD / (notchFactorKv * fvD)) * 100);

    // 4. Gable roof horizontal thrust warning (rozkład siły rozporowej bez jętek)
    let thrustForceKn: number | undefined;
    let thrustWarning: string | undefined;
    if (isGableRafter && !hasCollarTies) {
      const fullHorizSpanMm = tCfg?.widthMm ?? rCfg?.widthMm ?? Math.round(bearingSpanMm * cosAlpha * 2);
      if (fullHorizSpanMm >= 1800) {
        const riseMm = Math.max(200, (fullHorizSpanMm / 2) * Math.tan(pitchRad));
        const qPlanUlsKnPerM = (1.5 * qkKnM2 + 1.35 * gkKnM2) * (tributarySpacingMm / 1000);
        const spanM = fullHorizSpanMm / 1000;
        const riseM = riseMm / 1000;
        // H = q * L² / (8 * f) [kN] per rafter pair
        const thrustKn = Math.round(((qPlanUlsKnPerM * spanM * spanM) / (8 * riseM)) * 10) / 10;
        thrustForceKn = thrustKn;
        thrustWarning = `Dach dwuspadowy (${fullHorizSpanMm} mm) bez jętek generuje rozpór poziomy H ≈ ${thrustKn.toFixed(1)} kN/parę krokwi na murłaty! Włącz jętki lub podeprzyj kalenicę słupami.`;
      }
    }

    // Combined status (SGU deflection + SGN combined axial/bending/LTB + notched shear + thrust)
    const maxUlsPct = Math.max(bendingUtilizationPct, combinedInteractionPct, shearUtilizationPct);
    let status: ShelfLoadStatus = 'ok';
    let recommendation = `Eurokod 5 OK — SGU ${deflectionMm.toFixed(1)}/${limitWarnMm.toFixed(1)} mm (w tym ścin. ${shearDeflectionMm.toFixed(1)} mm), SGN interakcja ${combinedInteractionPct}% (k_crit=${kCrit.toFixed(2)}), ścinanie ${shearUtilizationPct}%${hasBirdsmouth ? ` (k_v=${notchFactorKv.toFixed(2)})` : ''} (L_ef=${L} mm, ${sectionWidthMm}×${sectionHeightMm} mm, rozstaw ${tributarySpacingMm} mm, strefa ${snowZone}).`;

    if (deflectionMm >= limitCritMm || maxUlsPct >= 100) {
      status = 'critical';
      recommendation =
        maxUlsPct >= 100
          ? `PRZEKROCZONA NOŚNOŚĆ SGN (Eurokod 5)! Interakcja zginanie+ściskanie ${combinedInteractionPct}% (k_crit=${kCrit.toFixed(2)}), ścinanie na zaciosie ${shearUtilizationPct}% (k_v=${notchFactorKv.toFixed(2)}, L_ef=${L} mm, strefa ${snowZone}). Zwiększ przekrój (obecnie ${sectionWidthMm}×${sectionHeightMm} mm) lub zagęść rozstaw!`
          : `Przekroczony limit ugięcia L/200 (${deflectionMm.toFixed(1)} > ${limitCritMm.toFixed(1)} mm na L_ef=${L} mm; SGN ${combinedInteractionPct}%). Zwiększ wysokość przekroju lub zagęść rozstaw.`;
    } else if (deflectionMm >= limitWarnMm || maxUlsPct >= 85 || Boolean(thrustWarning)) {
      status = 'warning';
      recommendation = thrustWarning
        ? thrustWarning
        : `Blisko granicy Eurokod 5 — SGU ${deflectionMm.toFixed(1)} mm (L/250=${limitWarnMm.toFixed(1)} mm), SGN interakcja ${combinedInteractionPct}% / ścinanie ${shearUtilizationPct}%${hasBirdsmouth ? ` (k_v=${notchFactorKv.toFixed(2)})` : ''}. Rozważ większy przekrój lub jętki.`;
    }

    result.set(p.id, {
      partId: p.id,
      partName: p.name,
      memberKind,
      spanMm: L,
      sectionWidthMm,
      sectionHeightMm,
      tributarySpacingMm,
      designLoadKnM2: Math.round(qPerpCharKnM2 * 100) / 100,
      deflectionMm,
      limitWarnMm,
      limitCritMm,
      roofPitchDeg: memberKind === 'rafter' ? roofPitchDeg : undefined,
      snowZone,
      bendingUtilizationPct,
      shearUtilizationPct,
      combinedInteractionPct,
      kCrit: Math.round(kCrit * 1000) / 1000,
      notchFactorKv: hasBirdsmouth ? Math.round(notchFactorKv * 1000) / 1000 : undefined,
      shearDeflectionMm,
      thrustForceKn,
      thrustWarning,
      status,
      recommendation,
    });
  }

  return result;
}

/**
 * Real-world carpentry Shelf Deflection (Sag) Analyzer.
 * Finds every horizontal shelf/deck in the project, detects physical vertical supports
 * underneath or flanking it (sides, dividers, posts, legs, plinths), and solves the exact
 * multi-span continuous Euler–Bernoulli + Timoshenko beam via Clapeyron's Three-Moment Theorem
 * (accounting for negative hogging moments over middle dividers AND free cantilever overhangs!).
 */
export function analyzeShelfDeflection(
  parts: FurniturePart[],
  loadKgPerM = 25
): Map<string, ShelfDeflectionAudit> {
  const result = new Map<string, ShelfDeflectionAudit>();
  const boxes = new Map<string, WorldBox>();
  for (const p of parts) {
    boxes.set(p.id, getPartWorldBox(p));
  }

  for (const p of parts) {
    if (
      p.kind === 'appliance' ||
      p.kind === 'door' ||
      p.kind === 'profile' ||
      p.hardwareTag === 'drawer_box' ||
      p.hardwareTag === 'leg'
    ) {
      continue;
    }

    const b = boxes.get(p.id)!;
    const dx = b.maxX - b.minX;
    const dy = b.maxY - b.minY;
    const dz = b.maxZ - b.minZ;

    // Only evaluate horizontal shelves/tops (not floor-resting base boards sitting on Y=0)
    // Supports BOTH X-spanning shelves AND 90°-rotated Z-spanning shelves!
    const spanAlongX = dx >= dz;
    const primarySpan = spanAlongX ? dx : dz;
    const crossWidth = spanAlongX ? dz : dx;
    const isHorizontalBoard =
      Math.abs(p.rotation[0] % 90) < 2 &&
      Math.abs(p.rotation[2] % 90) < 2 &&
      dy <= 44 &&
      primarySpan >= 320 &&
      crossWidth >= 140 &&
      b.minY > 35;

    if (!isHorizontalBoard) continue;

    const pMinS = spanAlongX ? b.minX : b.minZ;
    const pMaxS = spanAlongX ? b.maxX : b.maxZ;
    const pMinC = spanAlongX ? b.minZ : b.minX;
    const pMaxC = spanAlongX ? b.maxZ : b.maxX;

    // Collect support intervals along the true primary span axis (X or Z)
    const supportIntervals: Array<[number, number]> = [];
    let continuousPlinthUnderCount = 0;

    for (const other of parts) {
      if (
        other.id === p.id ||
        other.kind === 'door' ||
        other.kind === 'appliance' ||
        other.hardwareTag === 'drawer_box'
      ) {
        continue;
      }
      const ob = boxes.get(other.id)!;
      const ody = ob.maxY - ob.minY;
      const oMinS = spanAlongX ? ob.minX : ob.minZ;
      const oMaxS = spanAlongX ? ob.maxX : ob.maxZ;
      const oMinC = spanAlongX ? ob.minZ : ob.minX;
      const oMaxC = spanAlongX ? ob.maxZ : ob.maxX;
      const oSpanS = oMaxS - oMinS;
      const oSpanC = oMaxC - oMinC;

      // Ignore thin horizontal boards; keep vertical walls, dividers, posts, legs, plinths
      if (ody < 45) continue;

      const crossOverlap = Math.min(pMaxC, oMaxC) - Math.max(pMinC, oMinC);
      if (crossOverlap < 14) continue;

      const supportsUnder =
        ob.maxY >= b.minY - 8 && ob.maxY <= b.minY + 12 && ob.minY < b.minY - 20;
      const supportsAbove =
        ob.minY >= b.maxY - 12 &&
        ob.minY <= b.maxY + 8 &&
        ob.maxY > b.maxY + 120 &&
        oSpanS <= 90 &&
        oMaxS >= pMinS - 8 &&
        oMinS <= pMaxS + 8;
      const flanksVertical =
        ob.minY <= b.minY + 12 &&
        ob.maxY >= b.maxY - 12 &&
        oSpanS <= 90 &&
        oMaxS >= pMinS - 8 &&
        oMinS <= pMaxS + 8;

      if (supportsUnder || supportsAbove || flanksVertical) {
        // Ignore thin rear back wall running flush behind the shelf (does not prevent front-edge sag)
        const isThinRearWall =
          oSpanC <= 24 &&
          (oMaxC <= pMinC + 32 || oMinC >= pMaxC - 32) &&
          !supportsUnder;
        if (isThinRearWall) continue;

        if (supportsUnder && oSpanS >= primarySpan * 0.7 && b.minY <= 220) {
          continuousPlinthUnderCount += 1;
        }

        const clampedMin = Math.max(pMinS, oMinS);
        const clampedMax = Math.min(pMaxS, oMaxS);
        if (clampedMax >= clampedMin - 8) {
          supportIntervals.push([clampedMin, clampedMax]);
        }
      }
    }

    if (continuousPlinthUnderCount >= 1) {
      continue;
    }

    // Sort & merge overlapping support intervals along the primary span axis
    supportIntervals.sort((u, v) => u[0] - v[0]);
    const merged: Array<[number, number]> = [];
    for (const iv of supportIntervals) {
      if (merged.length === 0 || iv[0] > merged[merged.length - 1][1]) {
        merged.push([iv[0], iv[1]]);
      } else {
        merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], iv[1]);
      }
    }

    // Evaluate continuous multi-span beam via Clapeyron Three-Moment Theorem + Timoshenko shear + cantilevers
    const E = getMaterialElasticModulusMpa(p.materialId);
    const isIsotropic = p.materialId.startsWith('steel') || p.materialId === 'glass_clear';
    const G = isIsotropic ? E / 2.6 : E / 16;
    const thicknessMm = Math.max(4, Math.round(dy));
    const depthMm = Math.max(80, Math.round(crossWidth));
    // Deduct largest internal cutout width across the cross-section from effective bending width
    let maxCutoutCrossMm = 0;
    if (p.cutouts && p.cutouts.length > 0) {
      for (const c of p.cutouts) {
        const cCross =
          c.shape === 'circle' ? (c.diameterMm ?? c.widthMm) : Math.min(c.widthMm, c.heightMm);
        if (cCross > maxCutoutCrossMm) maxCutoutCrossMm = cCross;
      }
    }
    const effectiveSectionWidthMm = Math.max(depthMm * 0.35, depthMm - maxCutoutCrossMm);
    const areaMm2 = effectiveSectionWidthMm * thicknessMm;
    const I = (effectiveSectionWidthMm * Math.pow(thicknessMm, 3)) / 12; // mm⁴
    const wNPerMm = (loadKgPerM * 9.81) / 1000;
    const creepFactor = isIsotropic ? 1.0 : 1.35;

    let maxSpanMm = Math.round(primarySpan);
    let rawDeflectionMm =
      (((5 * wNPerMm * Math.pow(maxSpanMm, 4)) / (384 * E * I)) +
        (1.2 * wNPerMm * maxSpanMm * maxSpanMm) / (8 * G * areaMm2)) *
      creepFactor;
    let isCantileverCritical = false;

    if (merged.length > 0) {
      let bestDefl = 0;
      let governingSpan = 120;

      const leftOverhang = Math.max(0, merged[0][0] - pMinS);
      const rightOverhang = Math.max(0, pMaxS - merged[merged.length - 1][1]);

      if (merged.length >= 2) {
        const interiorSpans: number[] = [];
        for (let i = 0; i < merged.length - 1; i++) {
          interiorSpans.push(Math.max(120, Math.round(merged[i + 1][0] - merged[i][1])));
        }
        // Exact multi-span continuous beam (captures hogging moment relief over middle dividers!)
        const contSol = solveContinuousBeamClapeyron(
          interiorSpans,
          wNPerMm,
          E,
          I,
          G,
          areaMm2,
          leftOverhang > 40 ? leftOverhang : 0,
          rightOverhang > 40 ? rightOverhang : 0
        );
        bestDefl = contSol.maxSpanDeflectionMm * creepFactor;
        governingSpan = interiorSpans[contSol.governingSpanIndex];
        isCantileverCritical = false;
      }

      // Left & right free cantilever overhangs: δ_cantilever = (w L⁴ / (8 E I) + 1.2 w L² / (2 G A)) * creep
      for (const ov of [leftOverhang, rightOverhang]) {
        if (ov > 40) {
          const cLen = Math.round(ov);
          const cDefl =
            ((wNPerMm * Math.pow(cLen, 4)) / (8 * E * I) +
              (1.2 * wNPerMm * cLen * cLen) / (2 * G * areaMm2)) *
            creepFactor;
          if (cDefl > bestDefl) {
            bestDefl = cDefl;
            governingSpan = cLen;
            isCantileverCritical = true;
          }
        }
      }

      maxSpanMm = governingSpan;
      rawDeflectionMm = bestDefl;
    }

    const L = maxSpanMm;
    const deflectionMm = Math.round(rawDeflectionMm * 100) / 100;
    const spanLoadKg = Math.round((loadKgPerM * (L / 1000)) * 10) / 10;

    // Max safe load keeping deflection <= 2.0 mm
    const safeMaxLoadKg =
      rawDeflectionMm > 0.001
        ? Math.min(250, Math.round((spanLoadKg * (2.0 / rawDeflectionMm)) * 10) / 10)
        : 250;

    const limitWarn = Math.min(2.2, L / 320);
    const limitCrit = Math.min(3.8, L / 200);

    let status: ShelfLoadStatus = 'ok';
    let recommendation = `Sztywność OK — ugięcie ~${deflectionMm.toFixed(1)} mm przy ${spanLoadKg} kg (udźwig bezpieczny ok. ${safeMaxLoadKg} kg).`;
    if (deflectionMm >= limitCrit) {
      status = 'critical';
      recommendation = isCantileverCritical
        ? `Ryzyko ugięcia wspornika (${deflectionMm.toFixed(1)} mm na przewieszeniu ${L} mm)! Podeprzyj wolny koniec lub skróć wysięg.`
        : `Ryzyko ugięcia (${deflectionMm.toFixed(1)} mm na rozpiętości ${L} mm)! Dodaj przegrodę pionową lub zwiększ grubość płyty do min. 22–25 mm.`;
    } else if (deflectionMm >= limitWarn) {
      status = 'warning';
      recommendation = isCantileverCritical
        ? `Graniczne przewieszenie wspornikowe (${L} mm, ugięcie ~${deflectionMm.toFixed(1)} mm). Warto dodać wspornik pod wolnym końcem.`
        : `Graniczna rozpiętość (${L} mm, ugięcie ~${deflectionMm.toFixed(1)} mm). Pod ciężkie książki/narzędzia warto dodać podparcie pośrodku.`;
    }

    result.set(p.id, {
      partId: p.id,
      partName: p.name,
      maxUnsupportedSpanMm: L,
      thicknessMm,
      depthMm,
      loadKgPerM,
      spanLoadKg,
      deflectionMm,
      safeMaxLoadKg,
      status,
      recommendation,
    });
  }

  return result;
}

export interface RoomClearanceIssue {
  partId: string;
  partName: string;
  kind: 'wall_out' | 'ceiling_out' | 'slope_hit' | 'obstacle_hit';
  message: string;
}

/**
 * Computes exact world-space AABB (mm) for a room obstacle mounted on back, left, or right wall.
 */
export function getRoomObstacleWorldBox(
  obs: import('../types/furniture').RoomObstacle,
  room: import('../types/furniture').RoomConfig
): WorldBox {
  const halfW = room.widthMm / 2;
  const minY = obs.elevationMm;
  const maxY = obs.elevationMm + obs.heightMm;

  if (obs.wall === 'back') {
    const minX = -halfW + obs.offsetMm;
    const maxX = minX + obs.widthMm;
    const minZ = room.backWallZMm;
    const maxZ = room.backWallZMm + obs.depthMm;
    return { minX, maxX, minY, maxY, minZ, maxZ };
  }
  if (obs.wall === 'left') {
    const minX = -halfW;
    const maxX = -halfW + obs.depthMm;
    const minZ = room.backWallZMm + obs.offsetMm;
    const maxZ = minZ + obs.widthMm;
    return { minX, maxX, minY, maxY, minZ, maxZ };
  }
  // right wall
  const maxX = halfW;
  const minX = halfW - obs.depthMm;
  const minZ = room.backWallZMm + obs.offsetMm;
  const maxZ = minZ + obs.widthMm;
  return { minX, maxX, minY, maxY, minZ, maxZ };
}

/**
 * Evaluates maximum allowable ceiling height at world X inside a room with optional attic slope.
 */
export function getRoomCeilingHeightAtX(
  xMm: number,
  room: import('../types/furniture').RoomConfig,
  zMm = 0
): number {
  return getRoomCeilingHeightAtXZ(xMm, zMm, room);
}

/**
 * Audits all furniture parts against enabled Room / Alcove walls, attic ceiling slope,
 * and placed obstacles (radiators, electrical sockets, pipes, windows).
 */
export function auditRoomClearances(
  parts: FurniturePart[],
  room?: import('../types/furniture').RoomConfig
): RoomClearanceIssue[] {
  if (!room || !room.enabled) return [];
  const issues: RoomClearanceIssue[] = [];
  const tol = 3; // 3 mm tolerance

  const hasCustomPolygon = Boolean(room.floorPoints && room.floorPoints.length >= 3);
  const polyPts = getRoomPolygonPoints(room);
  const wallSegments = computeWallSegments(polyPts);
  const hiddenSet = new Set<number>(room.hiddenWallIndices ?? []);
  const halfW = room.widthMm / 2;

  const obstacleBoxes: Array<{ label: string; box: WorldBox }> = [
    ...room.obstacles.map((o) => ({
      label: o.label,
      box: getRoomObstacleWorldBox(o, room),
    })),
  ];

  for (const wobs of room.wallObstacles ?? []) {
    const wb = getWallObstacleWorldBox(wobs, wallSegments);
    if (wb) obstacleBoxes.push({ label: wobs.label, box: wb });
  }

  const roomDoorZones = (room.openings ?? [])
    .map((op) => ({ op, box: getRoomDoorSwingBox(op, wallSegments) }))
    .filter((entry): entry is { op: NonNullable<RoomConfig['openings']>[number]; box: WorldBox } => entry.box !== null);

  for (const p of parts) {
    const b = getPartWorldBox(p);

    if (hasCustomPolygon) {
      // Check all 4 XZ footprint corners of part against exact room polygon
      const corners: Array<[number, number]> = [
        [b.minX, b.minZ],
        [b.maxX, b.minZ],
        [b.maxX, b.maxZ],
        [b.minX, b.maxZ],
      ];
      let worstDist = 0;
      let worstWallLabel = '';
      let worstWallIdx = -1;
      for (const [cx, cz] of corners) {
        if (!pointInPolygonXZ(cx, cz, polyPts, tol)) {
          const nearest = findNearestWallSegment(cx, cz, wallSegments);
          if (nearest && nearest.distanceMm > worstDist) {
            worstDist = nearest.distanceMm;
            worstWallLabel = nearest.segment.label;
            worstWallIdx = nearest.segment.index;
          }
        }
      }
      if (worstDist > tol && !hiddenSet.has(worstWallIdx)) {
        issues.push({
          partId: p.id,
          partName: p.name,
          kind: 'wall_out',
          message: `„${p.name}” wchodzi w ścianę (${worstWallLabel}) o ${Math.round(worstDist)} mm.`,
        });
      }
    } else {
      if (room.showLeftWall && b.minX < -halfW - tol) {
        issues.push({
          partId: p.id,
          partName: p.name,
          kind: 'wall_out',
          message: `„${p.name}” wchodzi w lewą ścianę wnęki o ${Math.round(-halfW - b.minX)} mm.`,
        });
      }
      if (room.showRightWall && b.maxX > halfW + tol) {
        issues.push({
          partId: p.id,
          partName: p.name,
          kind: 'wall_out',
          message: `„${p.name}” wchodzi w prawą ścianę wnęki o ${Math.round(b.maxX - halfW)} mm.`,
        });
      }
      if (room.showBackWall && b.minZ < room.backWallZMm - tol) {
        issues.push({
          partId: p.id,
          partName: p.name,
          kind: 'wall_out',
          message: `„${p.name}” przekracza tylną ścianę o ${Math.round(room.backWallZMm - b.minZ)} mm.`,
        });
      }
    }

    if (b.maxY > room.heightMm + tol) {
      issues.push({
        partId: p.id,
        partName: p.name,
        kind: 'ceiling_out',
        message: `„${p.name}” przekracza wysokość sufitu (${room.heightMm} mm) o ${Math.round(b.maxY - room.heightMm)} mm.`,
      });
    }

    const activeSlopes = getEffectiveRoomWallSlopes(room, wallSegments);
    if (activeSlopes.length > 0) {
      // Check actual 3D top corners + center against all active wall roof slopes
      const checkPts: Array<[number, number]> = [
        [b.minX, b.minZ],
        [b.maxX, b.minZ],
        [b.maxX, b.maxZ],
        [b.minX, b.maxZ],
        [(b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2],
      ];
      for (const [cx, cz] of checkPts) {
        const ceilAtXZ = getRoomCeilingHeightAtXZ(cx, cz, room, activeSlopes);
        if (b.maxY > ceilAtXZ + tol) {
          const probe = new THREE.Vector3(cx, ceilAtXZ + tol + 2, cz);
          if (isWorldPointInsidePart(probe, p, 2)) {
            issues.push({
              partId: p.id,
              partName: p.name,
              kind: 'slope_hit',
              message: `„${p.name}” koliduje ze skosem dachu poddasza (wysokość skosu w tym miejscu: ${Math.round(ceilAtXZ)} mm).`,
            });
            break;
          }
        }
      }
    }

    for (const { label, box: ob } of obstacleBoxes) {
      const ox = Math.min(b.maxX, ob.maxX) - Math.max(b.minX, ob.minX);
      const oy = Math.min(b.maxY, ob.maxY) - Math.max(b.minY, ob.minY);
      const oz = Math.min(b.maxZ, ob.maxZ) - Math.max(b.minZ, ob.minZ);
      if (ox > tol && oy > tol && oz > tol) {
        issues.push({
          partId: p.id,
          partName: p.name,
          kind: 'obstacle_hit',
          message: `„${p.name}” zasłania / koliduje z przeszkodą: ${label}.`,
        });
      }
    }

    for (const { op, box: db } of roomDoorZones) {
      const ox = Math.min(b.maxX, db.maxX) - Math.max(b.minX, db.minX);
      const oy = Math.min(b.maxY, db.maxY) - Math.max(b.minY, db.minY);
      const oz = Math.min(b.maxZ, db.maxZ) - Math.max(b.minZ, db.minZ);
      if (
        ox > 15 &&
        oy > 15 &&
        oz > 15 &&
        doesBoxIntersectRoomDoorSwing(b, op, wallSegments, 15)
      ) {
        issues.push({
          partId: p.id,
          partName: p.name,
          kind: 'obstacle_hit',
          message: `„${p.name}” wchodzi w strefę otwierania drzwi pomieszczenia (${op.label}).`,
        });
      }
    }
  }

  return issues;
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. DYNAMIC DOOR SWING COLLISION ANALYZER (95°–105° sweep vs walls, obstacles, adjacent cabinets)
// ═══════════════════════════════════════════════════════════════════════════

export interface DoorSwingCollision {
  doorId: string;
  doorName: string;
  hitAngleDeg: number;
  hitKind: 'wall' | 'obstacle' | 'cabinet' | 'ceiling';
  hitLabel: string;
  recommendation: string;
}

/**
 * Sweeps every hinged door (left, right, or upward flap) in 10° steps from 12° to 100°
 * (including handle clearance protrusion) and detects dynamic collisions against room walls,
 * ceiling/attic slope, room obstacles (radiator, window, pipe), and neighboring cabinets.
 */
export function analyzeDoorSwingCollisions(
  parts: FurniturePart[],
  room?: import('../types/furniture').RoomConfig
): DoorSwingCollision[] {
  const results: DoorSwingCollision[] = [];
  const boxMap = new Map<string, WorldBox>();
  for (const p of parts) {
    boxMap.set(p.id, getPartWorldBox(p));
  }

  const hasCustomPolygon = Boolean(room?.enabled && room.floorPoints && room.floorPoints.length >= 3);
  const polyPts = room && room.enabled ? getRoomPolygonPoints(room) : [];
  const wallSegments = room && room.enabled ? computeWallSegments(polyPts) : [];

  const obstacleBoxes: Array<{ label: string; box: WorldBox }> =
    room && room.enabled
      ? [
          ...room.obstacles.map((obs) => ({
            label: obs.label,
            box: getRoomObstacleWorldBox(obs, room),
          })),
          ...(room.wallObstacles ?? [])
            .map((wobs) => ({
              label: wobs.label,
              box: getWallObstacleWorldBox(wobs, wallSegments),
            }))
            .filter((x): x is { label: string; box: WorldBox } => x.box !== null),
        ]
      : [];

  for (const door of parts) {
    if (
      door.kind !== 'door' ||
      door.hardwareTag === 'drawer_front' ||
      door.hardwareTag === 'sliding_door'
    ) {
      continue;
    }
    const hingeSide =
      door.hingeSide && door.hingeSide !== 'none'
        ? door.hingeSide
        : door.handleSide === 'left'
          ? 'right'
          : door.handleSide === 'right'
            ? 'left'
            : null;
    if (!hingeSide) continue;

    const handleProtrusionMm =
      door.handleStyle === 'bar' || !door.handleStyle ? 28 : 4;
    const halfW = door.width / 2;
    const halfH = door.height / 2;
    const halfD = door.depth / 2;
    const baseQuat = getPartQuaternion(door);
    const basePos = new THREE.Vector3(...door.position);

    const isFlap = hingeSide === 'top';
    const maxSweepDeg = isFlap ? 90 : 100;

    // Pivot in door's local space (outer hinge edge)
    const pivotLocal = isFlap
      ? new THREE.Vector3(0, halfH, -halfD)
      : new THREE.Vector3(hingeSide === 'left' ? -halfW : halfW, 0, -halfD);

    // Sample points on the swinging leaf (far edge corners + midpoints + handle tip)
    const localSamples: THREE.Vector3[] = isFlap
      ? [
          new THREE.Vector3(-halfW + 12, -halfH, halfD + handleProtrusionMm),
          new THREE.Vector3(0, -halfH, halfD + handleProtrusionMm),
          new THREE.Vector3(halfW - 12, -halfH, halfD + handleProtrusionMm),
          new THREE.Vector3(-halfW + 12, 0, halfD),
          new THREE.Vector3(halfW - 12, 0, halfD),
        ]
      : [
          new THREE.Vector3(hingeSide === 'left' ? halfW : -halfW, -halfH + 15, halfD + handleProtrusionMm),
          new THREE.Vector3(hingeSide === 'left' ? halfW : -halfW, 0, halfD + handleProtrusionMm),
          new THREE.Vector3(hingeSide === 'left' ? halfW : -halfW, halfH - 15, halfD + handleProtrusionMm),
          new THREE.Vector3(0, 0, halfD + handleProtrusionMm),
        ];

    let foundHit: DoorSwingCollision | null = null;

    for (let deg = 12; deg <= maxSweepDeg && !foundHit; deg += 8) {
      const rad = THREE.MathUtils.degToRad(deg);
      const swingQuat = isFlap
        ? new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -rad)
        : new THREE.Quaternion().setFromAxisAngle(
            new THREE.Vector3(0, 1, 0),
            hingeSide === 'left' ? -rad : rad
          );

      for (const ls of localSamples) {
        const rel = ls.clone().sub(pivotLocal).applyQuaternion(swingQuat).add(pivotLocal);
        const worldPt = rel.applyQuaternion(baseQuat).add(basePos);

        // 1. Check Room Walls & Ceiling / Attic Slope
        if (room && room.enabled) {
          if (hasCustomPolygon) {
            if (!pointInPolygonXZ(worldPt.x, worldPt.z, polyPts, 0)) {
              const nearest = findNearestWallSegment(worldPt.x, worldPt.z, wallSegments);
              const wallName = nearest ? nearest.segment.label : 'Ściana pomieszczenia';
              foundHit = {
                doorId: door.id,
                doorName: door.name,
                hitAngleDeg: deg,
                hitKind: 'wall',
                hitLabel: wallName,
                recommendation: `Front uderza w ścianę (${wallName}) przy ~${deg}° — dodaj blendę przyścienną min. 45 mm lub ogranicznik kąta 86°.`,
              };
              break;
            }
          } else {
            const halfRoomW = room.widthMm / 2;
            if (room.showLeftWall && worldPt.x < -halfRoomW + 4) {
              foundHit = {
                doorId: door.id,
                doorName: door.name,
                hitAngleDeg: deg,
                hitKind: 'wall',
                hitLabel: 'Lewa ściana wnęki',
                recommendation: `Front uderza w lewą ścianę przy ~${deg}° — dodaj blendę przyścienną min. 45 mm lub ogranicznik kąta 86°.`,
              };
              break;
            }
            if (room.showRightWall && worldPt.x > halfRoomW - 4) {
              foundHit = {
                doorId: door.id,
                doorName: door.name,
                hitAngleDeg: deg,
                hitKind: 'wall',
                hitLabel: 'Prawa ściana wnęki',
                recommendation: `Front uderza w prawą ścianę przy ~${deg}° — dodaj blendę przyścienną min. 45 mm lub ogranicznik kąta 86°.`,
              };
              break;
            }
          }
          const ceilY = getRoomCeilingHeightAtX(worldPt.x, room);
          if (worldPt.y > ceilY - 5) {
            foundHit = {
              doorId: door.id,
              doorName: door.name,
              hitAngleDeg: deg,
              hitKind: 'ceiling',
              hitLabel: room.slopedCeiling.enabled ? 'Skos dachu / sufit' : 'Sufit pomieszczenia',
              recommendation: `Klapa uderza w sufit/skos przy ~${deg}° — zastosuj ogranicznik podnośnika ${Math.max(60, deg - 12)}° lub obniż szafkę.`,
            };
            break;
          }

          // 2. Check Room Obstacles (radiator, window, pipe, wallObstacles)
          for (const { label, box: ob } of obstacleBoxes) {
            if (
              worldPt.x >= ob.minX - 4 &&
              worldPt.x <= ob.maxX + 4 &&
              worldPt.y >= ob.minY - 4 &&
              worldPt.y <= ob.maxY + 4 &&
              worldPt.z >= ob.minZ - 4 &&
              worldPt.z <= ob.maxZ + 4
            ) {
              foundHit = {
                doorId: door.id,
                doorName: door.name,
                hitAngleDeg: deg,
                hitKind: 'obstacle',
                hitLabel: label,
                recommendation: `Front koliduje przy ~${deg}° z „${label}” — zastosuj blendę dystansową, odwróć stronę zawiasów lub ogranicznik kąta.`,
              };
              break;
            }
          }
          if (foundHit) break;
        }

        // 3. Check Neighboring Cabinets / Protruding Panels from OTHER groups (e.g. L-corner perpendicular cabinet)
        for (const other of parts) {
          if (other.id === door.id) continue;
          // Skip parts belonging to the same cabinet carcass
          if (door.groupId && other.groupId === door.groupId) continue;
          if (other.hardwareTag === 'leg') continue;
          const ob = boxMap.get(other.id)!;
          if (
            worldPt.x >= ob.minX + 3 &&
            worldPt.x <= ob.maxX - 3 &&
            worldPt.y >= ob.minY + 3 &&
            worldPt.y <= ob.maxY - 3 &&
            worldPt.z >= ob.minZ + 3 &&
            worldPt.z <= ob.maxZ - 3
          ) {
            foundHit = {
              doorId: door.id,
              doorName: door.name,
              hitAngleDeg: deg,
              hitKind: 'cabinet',
              hitLabel: other.name,
              recommendation: `Front uderza w „${other.name}” przy ~${deg}° — odsuń szafkę blendą narożną min. 45 mm lub zmień kierunek otwierania.`,
            };
            break;
          }
        }
        if (foundHit) break;
      }
    }

    if (foundHit) {
      results.push(foundHit);
    }
  }

  return results;
}

export interface DrawerPulloutCollision {
  drawerId: string;
  drawerName: string;
  hitDistanceMm: number;
  pulloutMm: number;
  hitKind: 'wall' | 'obstacle' | 'cabinet';
  hitLabel: string;
  recommendation: string;
}

/**
 * Sweeps every drawer front linearly along its local +Z pull-out normal by full slide extension
 * (plus bar handle protrusion) and detects collisions against room walls, radiators/pipes,
 * and perpendicular neighboring cabinets/handles (classic L-corner kitchen collision).
 */
export function analyzeDrawerPulloutCollisions(
  parts: FurniturePart[],
  room?: import('../types/furniture').RoomConfig
): DrawerPulloutCollision[] {
  const results: DrawerPulloutCollision[] = [];
  const boxMap = new Map<string, WorldBox>();
  for (const p of parts) {
    boxMap.set(p.id, getPartWorldBox(p));
  }

  const hasCustomPolygon = Boolean(room?.enabled && room.floorPoints && room.floorPoints.length >= 3);
  const polyPts = room && room.enabled ? getRoomPolygonPoints(room) : [];
  const wallSegments = room && room.enabled ? computeWallSegments(polyPts) : [];

  const obstacleBoxes: Array<{ label: string; box: WorldBox }> =
    room && room.enabled
      ? [
          ...room.obstacles.map((obs) => ({
            label: obs.label,
            box: getRoomObstacleWorldBox(obs, room),
          })),
          ...(room.wallObstacles ?? [])
            .map((wobs) => ({
              label: wobs.label,
              box: getWallObstacleWorldBox(wobs, wallSegments),
            }))
            .filter((x): x is { label: string; box: WorldBox } => x.box !== null),
        ]
      : [];

  for (const drawer of parts) {
    if (drawer.hidden || drawer.hardwareTag !== 'drawer_front') continue;

    const pulloutMm = Math.min(drawer.drawerNominalLengthMm ?? 400, 450);
    const handleProtrusionMm =
      drawer.handleStyle === 'bar' || !drawer.handleStyle ? 28 : 4;
    const baseQuat = getPartQuaternion(drawer);
    const basePos = new THREE.Vector3(...drawer.position);
    const halfW = Math.max(20, drawer.width / 2 - 6);
    const halfH = Math.max(15, drawer.height / 2 - 6);
    const halfD = drawer.depth / 2;

    // Sample points across the leading face of the drawer front + bar handle tip
    const localSamples: THREE.Vector3[] = [
      new THREE.Vector3(-halfW, -halfH, halfD + handleProtrusionMm),
      new THREE.Vector3(0, 0, halfD + handleProtrusionMm),
      new THREE.Vector3(halfW, -halfH, halfD + handleProtrusionMm),
      new THREE.Vector3(-halfW, halfH, halfD + handleProtrusionMm),
      new THREE.Vector3(halfW, halfH, halfD + handleProtrusionMm),
    ];

    let foundHit: DrawerPulloutCollision | null = null;

    for (let dist = 40; dist <= pulloutMm && !foundHit; dist += 40) {
      for (const ls of localSamples) {
        const sweptLocal = new THREE.Vector3(ls.x, ls.y, ls.z + dist);
        const worldPt = sweptLocal.applyQuaternion(baseQuat).add(basePos);

        // 1. Check room walls
        if (room && room.enabled) {
          if (hasCustomPolygon) {
            if (!pointInPolygonXZ(worldPt.x, worldPt.z, polyPts)) {
              foundHit = {
                drawerId: drawer.id,
                drawerName: drawer.name,
                hitDistanceMm: dist,
                pulloutMm,
                hitKind: 'wall',
                hitLabel: 'ściana pomieszczenia',
                recommendation: `Szuflada uderza w ścianę po wysunięciu na ${dist} mm (pełny wysuw ${pulloutMm} mm) — zastosuj blendę dystansową lub krótsze prowadnice.`,
              };
              break;
            }
          } else {
            const halfRoomW = room.widthMm / 2;
            const halfRoomD = room.depthMm / 2;
            if (
              worldPt.x < -halfRoomW + 4 ||
              worldPt.x > halfRoomW - 4 ||
              worldPt.z < -halfRoomD + 4 ||
              worldPt.z > halfRoomD - 4
            ) {
              foundHit = {
                drawerId: drawer.id,
                drawerName: drawer.name,
                hitDistanceMm: dist,
                pulloutMm,
                hitKind: 'wall',
                hitLabel: 'ściana pomieszczenia',
                recommendation: `Szuflada uderza w ścianę po wysunięciu na ${dist} mm (pełny wysuw ${pulloutMm} mm) — zastosuj blendę dystansową lub zmień ustawienie szafki.`,
              };
              break;
            }
          }

          // 2. Check room obstacles (radiators, window sills, pipes)
          for (const { label, box: ob } of obstacleBoxes) {
            if (
              worldPt.x >= ob.minX - 2 &&
              worldPt.x <= ob.maxX + 2 &&
              worldPt.y >= ob.minY - 2 &&
              worldPt.y <= ob.maxY + 2 &&
              worldPt.z >= ob.minZ - 2 &&
              worldPt.z <= ob.maxZ + 2
            ) {
              foundHit = {
                drawerId: drawer.id,
                drawerName: drawer.name,
                hitDistanceMm: dist,
                pulloutMm,
                hitKind: 'obstacle',
                hitLabel: label,
                recommendation: `Szuflada zahacza o „${label}” po wysunięciu na ${dist} mm — odsuń szafkę blendą lub zmień układ.`,
              };
              break;
            }
          }
          if (foundHit) break;
        }

        // 3. Check neighboring cabinets / handles from OTHER groups (e.g. L-corner perpendicular cabinet handle)
        for (const other of parts) {
          if (other.id === drawer.id || other.hidden) continue;
          if (drawer.groupId && other.groupId === drawer.groupId) continue;
          if (other.hardwareTag === 'leg' || other.hardwareTag === 'plinth_clip') continue;
          const ob = boxMap.get(other.id)!;
          // Account for protruding bar handle (+28 mm) on perpendicular doors/drawers
          const otherHandlePad =
            other.kind === 'door' && (other.handleStyle === 'bar' || !other.handleStyle) ? 24 : 0;
          if (
            worldPt.x >= ob.minX - otherHandlePad + 3 &&
            worldPt.x <= ob.maxX + otherHandlePad - 3 &&
            worldPt.y >= ob.minY + 3 &&
            worldPt.y <= ob.maxY - 3 &&
            worldPt.z >= ob.minZ - otherHandlePad + 3 &&
            worldPt.z <= ob.maxZ + otherHandlePad - 3
          ) {
            foundHit = {
              drawerId: drawer.id,
              drawerName: drawer.name,
              hitDistanceMm: dist,
              pulloutMm,
              hitKind: 'cabinet',
              hitLabel: other.name,
              recommendation: `Szuflada koliduje przy wysuwie ${dist} mm z „${other.name}” (możliwe uderzenie o uchwyt prostopadłego frontu) — dodaj blendę narożną min. 45 mm!`,
            };
            break;
          }
        }
        if (foundHit) break;
      }
    }

    if (foundHit) {
      results.push(foundHit);
    }
  }

  return results;
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. SHARED COUNTERTOP MERGER & AUTO APPLIANCE CUTOUTS (+ 50 mm BRIDGE AUDIT)
// ═══════════════════════════════════════════════════════════════════════════

export interface CountertopBridgeIssue {
  partId: string;
  partName: string;
  cutoutId: string;
  cutoutLabel: string;
  frontBridgeMm: number;
  backBridgeMm: number;
  sideBridgeMm: number;
  status: 'ok' | 'warning' | 'critical';
  message: string;
}

/**
 * Merges horizontally adjacent aligned kitchen countertops along BOTH X-runs (rotY ≈ 0°/180°)
 * and Z-runs (rotY ≈ ±90° for L-shaped and U-shaped kitchens), preserving & re-projecting
 * cutouts in local countertop coordinates.
 */
export function mergeCountertopsForRow(parts: FurniturePart[]): {
  parts: FurniturePart[];
  mergedCount: number;
  needsMiterJoint: boolean;
  euroJointCount: number;
} {
  const normMod180 = (deg: number) => {
    const m = ((deg % 180) + 180) % 180;
    return m;
  };

  const xCountertops = parts.filter((p) => {
    if (p.kind !== 'countertop') return false;
    const m = normMod180(p.rotation[1]);
    return m < 2 || m > 178;
  });
  const zCountertops = parts.filter((p) => {
    if (p.kind !== 'countertop') return false;
    const m = normMod180(p.rotation[1]);
    return Math.abs(m - 90) < 2;
  });

  if (xCountertops.length + zCountertops.length < 2) {
    return { parts, mergedCount: 0, needsMiterJoint: false, euroJointCount: 0 };
  }

  const removeIds = new Set<string>();
  const mergedParts: FurniturePart[] = [];
  let mergedCount = 0;
  let needsMiterJoint = false;
  let euroJointCount = 0;

  const mergeAxisGroup = (items: FurniturePart[], runAxis: 'x' | 'z') => {
    if (items.length < 2) return;
    const sorted = [...items].sort((a, b) =>
      runAxis === 'x' ? a.position[0] - b.position[0] : a.position[2] - b.position[2]
    );
    const clusters: FurniturePart[][] = [];

    for (const ct of sorted) {
      const b = getPartWorldBox(ct);
      let addedToCluster = false;
      for (const cluster of clusters) {
        const last = cluster[cluster.length - 1];
        const lb = getPartWorldBox(last);
        const sameY = Math.abs(ct.position[1] - last.position[1]) <= 12;
        const sameCross =
          runAxis === 'x'
            ? Math.abs(ct.position[2] - last.position[2]) <= 35
            : Math.abs(ct.position[0] - last.position[0]) <= 35;
        const sameD = Math.abs(ct.depth - last.depth) <= 35;
        const gap = runAxis === 'x' ? b.minX - lb.maxX : b.minZ - lb.maxZ;
        if (sameY && sameCross && sameD && gap >= -25 && gap <= 45) {
          cluster.push(ct);
          addedToCluster = true;
          break;
        }
      }
      if (!addedToCluster) {
        clusters.push([ct]);
      }
    }

    for (const cluster of clusters) {
      if (cluster.length < 2) continue;
      mergedCount += cluster.length;

      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      let sumY = 0;
      let maxH = 38;

      for (const ct of cluster) {
        const b = getPartWorldBox(ct);
        minX = Math.min(minX, b.minX);
        maxX = Math.max(maxX, b.maxX);
        minZ = Math.min(minZ, b.minZ);
        maxZ = Math.max(maxZ, b.maxZ);
        sumY += ct.position[1];
        maxH = Math.max(maxH, ct.height);
        removeIds.add(ct.id);
      }

      const spanX = Math.round(maxX - minX);
      const spanZ = Math.round(maxZ - minZ);
      const totalRun = runAxis === 'x' ? spanX : spanZ;
      const totalDepth = runAxis === 'x' ? spanZ : spanX;
      const centerX = Math.round((minX + maxX) / 2);
      const centerY = Math.round(sumY / cluster.length);
      const centerZ = Math.round((minZ + maxZ) / 2);
      const base = cluster[0];
      const targetRotY = runAxis === 'x' ? 0 : base.rotation[1] >= 0 ? 90 : -90;
      const targetRot: [number, number, number] = [0, targetRotY, 0];

      if (totalRun > 3050) {
        needsMiterJoint = true;
        euroJointCount += Math.floor((totalRun - 1) / 3050);
      }

      // Re-project existing cutouts accurately through world space into the merged countertop's local XZ frame
      const targetInvQuat = new THREE.Quaternion()
        .setFromEuler(new THREE.Euler(0, THREE.MathUtils.degToRad(targetRotY), 0, 'XYZ'))
        .invert();
      const mergedCutouts: import('../types/furniture').PartCutout[] = [];
      for (const ct of cluster) {
        if (!ct.cutouts) continue;
        const srcQuat = getPartQuaternion(ct);
        for (const cut of ct.cutouts) {
          const localVec = new THREE.Vector3(cut.xMm, 0, cut.yMm).applyQuaternion(srcQuat);
          const worldX = ct.position[0] + localVec.x;
          const worldZ = ct.position[2] + localVec.z;
          const relWorld = new THREE.Vector3(worldX - centerX, 0, worldZ - centerZ).applyQuaternion(
            targetInvQuat
          );
          mergedCutouts.push({
            ...cut,
            xMm: Math.round(relWorld.x),
            yMm: Math.round(relWorld.z),
          });
        }
      }

      mergedParts.push({
        ...base,
        id: `ct_shared_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name:
          totalRun > 3050
            ? `Blat wspólny ${totalRun} mm (łączenie na śruby rzymskie)`
            : `Blat wspólny ciągu (${totalRun}×${totalDepth} mm)`,
        width: totalRun,
        height: maxH,
        depth: totalDepth,
        position: [centerX, centerY, centerZ],
        rotation: targetRot,
        cutouts: mergedCutouts.length > 0 ? mergedCutouts : undefined,
        groupId: undefined,
      });
    }
  };

  mergeAxisGroup(xCountertops, 'x');
  mergeAxisGroup(zCountertops, 'z');

  let nextParts =
    mergedCount > 0
      ? [...parts.filter((p) => !removeIds.has(p.id)), ...mergedParts]
      : parts.map((p) => (p.kind === 'countertop' ? { ...p } : p));

  // Snap perpendicular L/U corner countertops cleanly into a flush 90° mason's miter / euro-joint
  const ctIndices: number[] = [];
  nextParts.forEach((p, idx) => {
    if (p.kind === 'countertop') ctIndices.push(idx);
  });

  for (let i = 0; i < ctIndices.length; i++) {
    for (let j = i + 1; j < ctIndices.length; j++) {
      const idxA = ctIndices[i];
      const idxB = ctIndices[j];
      const a = nextParts[idxA];
      const b = nextParts[idxB];
      const rotA = normMod180(a.rotation[1]);
      const rotB = normMod180(b.rotation[1]);
      const dRot = Math.abs(rotA - rotB);
      if (Math.abs(dRot - 90) >= 5 || Math.abs(a.position[1] - b.position[1]) > 15) continue;

      const ba = getPartWorldBox(a);
      const bb = getPartWorldBox(b);
      const gapX = Math.max(0, Math.max(ba.minX - bb.maxX, bb.minX - ba.maxX));
      const gapZ = Math.max(0, Math.max(ba.minZ - bb.maxZ, bb.minZ - ba.maxZ));
      if (gapX > 65 || gapZ > 65) continue;

      // Determine which is X-run and which is Z-run; butt the Z-run flush against the X-run face
      const aIsX = rotA < 5 || rotA > 175;
      const xIdx = aIsX ? idxA : idxB;
      const zIdx = aIsX ? idxB : idxA;
      const xCt = nextParts[xIdx];
      const zCt = nextParts[zIdx];
      const bx = getPartWorldBox(xCt);
      const bz = getPartWorldBox(zCt);

      // Snap Z-run countertop cleanly to touch X-run's front (+Z) or back (-Z) edge
      const meetsFrontOfX = zCt.position[2] >= xCt.position[2];
      const targetJointZ = meetsFrontOfX ? bx.maxZ : bx.minZ;
      const newMinZ = meetsFrontOfX ? targetJointZ : bz.minZ;
      const newMaxZ = meetsFrontOfX ? bz.maxZ : targetJointZ;
      const newZLen = Math.round(newMaxZ - newMinZ);

      if (newZLen >= 200) {
        const rotYNorm = ((zCt.rotation[1] % 360) + 360) % 360;
        // For rotY = 90°, local +X points toward -Z; for rotY = 270° (-90°), local +X points toward +Z
        const localLeftAtMaxZ = Math.abs(rotYNorm - 90) < 10;
        const jointEdge: 'left' | 'right' = meetsFrontOfX
          ? localLeftAtMaxZ
            ? 'right'
            : 'left'
          : localLeftAtMaxZ
            ? 'left'
            : 'right';

        nextParts[zIdx] = {
          ...zCt,
          width: newZLen,
          position: [zCt.position[0], xCt.position[1], Math.round((newMinZ + newMaxZ) / 2)],
          miter45: { ...(zCt.miter45 ?? {}), [jointEdge]: true },
          name: zCt.name.includes('eurozłącze') ? zCt.name : `${zCt.name} (eurozłącze 90°)`,
        };
        needsMiterJoint = true;
        euroJointCount += 1;
      }
    }
  }

  if (mergedCount === 0 && euroJointCount === 0) {
    return { parts, mergedCount: 0, needsMiterJoint: false, euroJointCount: 0 };
  }

  return { parts: nextParts, mergedCount, needsMiterJoint, euroJointCount };
}

/**
 * Merges adjacent clip-on kitchen plinth boards (`hardwareTag === 'plinth_clip'`)
 * along aligned X-runs and Z-runs into one continuous front plinth strip.
 */
export function mergePlinthsForRow(parts: FurniturePart[]): {
  parts: FurniturePart[];
  mergedCount: number;
} {
  const normMod180 = (deg: number) => ((deg % 180) + 180) % 180;
  const plinths = parts.filter((p) => p.hardwareTag === 'plinth_clip');
  if (plinths.length < 2) return { parts, mergedCount: 0 };

  const xPlinths = plinths.filter((p) => {
    const m = normMod180(p.rotation[1]);
    return m < 2 || m > 178;
  });
  const zPlinths = plinths.filter((p) => Math.abs(normMod180(p.rotation[1]) - 90) < 2);

  const removeIds = new Set<string>();
  const mergedParts: FurniturePart[] = [];
  let mergedCount = 0;

  const mergeAxis = (items: FurniturePart[], runAxis: 'x' | 'z') => {
    if (items.length < 2) return;
    const sorted = [...items].sort((a, b) =>
      runAxis === 'x' ? a.position[0] - b.position[0] : a.position[2] - b.position[2]
    );
    const clusters: FurniturePart[][] = [];
    for (const pl of sorted) {
      const b = getPartWorldBox(pl);
      let added = false;
      for (const c of clusters) {
        const last = c[c.length - 1];
        const lb = getPartWorldBox(last);
        const sameY = Math.abs(pl.position[1] - last.position[1]) <= 8;
        const sameH = Math.abs(pl.height - last.height) <= 8;
        const sameCross =
          runAxis === 'x'
            ? Math.abs(pl.position[2] - last.position[2]) <= 15
            : Math.abs(pl.position[0] - last.position[0]) <= 15;
        const gap = runAxis === 'x' ? b.minX - lb.maxX : b.minZ - lb.maxZ;
        if (sameY && sameH && sameCross && gap >= -10 && gap <= 30) {
          c.push(pl);
          added = true;
          break;
        }
      }
      if (!added) clusters.push([pl]);
    }

    for (const c of clusters) {
      if (c.length < 2) continue;
      mergedCount += c.length;
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const pl of c) {
        const b = getPartWorldBox(pl);
        minX = Math.min(minX, b.minX);
        maxX = Math.max(maxX, b.maxX);
        minZ = Math.min(minZ, b.minZ);
        maxZ = Math.max(maxZ, b.maxZ);
        removeIds.add(pl.id);
      }
      const base = c[0];
      const totalRun = Math.round(runAxis === 'x' ? maxX - minX : maxZ - minZ);
      mergedParts.push({
        ...base,
        id: `plinth_shared_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: `Cokół ciągły ciągu (${totalRun}×${base.height} mm)`,
        width: totalRun,
        position: [
          Math.round((minX + maxX) / 2),
          base.position[1],
          Math.round((minZ + maxZ) / 2),
        ],
        rotation: [0, runAxis === 'x' ? 0 : base.rotation[1] >= 0 ? 90 : -90, 0],
        groupId: undefined,
      });
    }
  };

  mergeAxis(xPlinths, 'x');
  mergeAxis(zPlinths, 'z');

  if (mergedCount === 0) return { parts, mergedCount: 0 };
  return {
    parts: [...parts.filter((p) => !removeIds.has(p.id)), ...mergedParts],
    mergedCount,
  };
}

/**
 * Automatically creates or updates exact rectangular cutouts on countertops
 * underneath placed kitchen sinks (`kitchen_sink`) and induction hobs (`induction_hob`),
 * accurately transforming offsets into the countertop's local XZ frame (works for 0°, 90°, 180°, -90° L/U kitchens).
 */
export function syncApplianceCutoutsOnCountertops(parts: FurniturePart[]): {
  parts: FurniturePart[];
  cutoutsSynced: number;
} {
  const appliances = parts.filter(
    (p) =>
      p.kind === 'appliance' &&
      (p.applianceModel === 'kitchen_sink' || p.applianceModel === 'induction_hob')
  );
  if (appliances.length === 0) return { parts, cutoutsSynced: 0 };

  let cutoutsSynced = 0;

  const nextParts = parts.map((part) => {
    if (part.kind !== 'countertop') return part;
    const ctBox = getPartWorldBox(part);
    const invQuat = getPartQuaternion(part).invert();
    const manualCutouts = (part.cutouts ?? []).filter((c) => !c.id.startsWith('auto_app_'));
    const autoCutouts: import('../types/furniture').PartCutout[] = [];

    for (const app of appliances) {
      const ab = getPartWorldBox(app);
      const xOverlap = Math.min(ctBox.maxX, ab.maxX) - Math.max(ctBox.minX, ab.minX);
      const zOverlap = Math.min(ctBox.maxZ, ab.maxZ) - Math.max(ctBox.minZ, ab.minZ);
      const yDist = Math.abs(ab.maxY - ctBox.maxY);
      if (xOverlap < 120 || zOverlap < 120 || yDist > 360) continue;

      const isHob = app.applianceModel === 'induction_hob';
      const rawCutW = isHob ? Math.min(560, Math.round(app.width - 30)) : Math.round(app.width - 30);
      const rawCutH = isHob ? Math.min(490, Math.round(app.depth - 30)) : Math.round(app.depth - 30);

      // Project appliance world offset into the countertop's local XZ coordinate space
      const worldDelta = new THREE.Vector3(
        app.position[0] - part.position[0],
        0,
        app.position[2] - part.position[2]
      ).applyQuaternion(invQuat);
      const relX = Math.round(worldDelta.x);
      const relY = Math.round(worldDelta.z);

      // Swap cutout width/depth if appliance is oriented 90° relative to countertop
      const relRot = Math.abs((((app.rotation[1] - part.rotation[1]) % 180) + 180) % 180);
      const isSwapped = Math.abs(relRot - 90) < 15;
      const cutW = isSwapped ? rawCutH : rawCutW;
      const cutH = isSwapped ? rawCutW : rawCutH;

      autoCutouts.push({
        id: `auto_app_${app.id}`,
        shape: 'rect',
        xMm: relX,
        yMm: relY,
        widthMm: Math.max(120, cutW),
        heightMm: Math.max(120, cutH),
        label: isHob ? 'Wycięcie pod płytę indukcyjną' : 'Wycięcie pod zlewozmywak',
      });
      cutoutsSynced += 1;
    }

    if (autoCutouts.length === 0 && manualCutouts.length === (part.cutouts?.length ?? 0)) {
      return part;
    }
    const combined = [...manualCutouts, ...autoCutouts];
    return {
      ...part,
      cutouts: combined.length > 0 ? combined : undefined,
    };
  });

  return { parts: nextParts, cutoutsSynced };
}

/**
 * Audits all countertop cutouts against the real-world carpentry minimum bridge rule
 * (minimum 50 mm front and rear bridge so laminate/HPL countertops don't snap during transport/installation).
 */
export function analyzeCountertopCutouts(parts: FurniturePart[]): CountertopBridgeIssue[] {
  const issues: CountertopBridgeIssue[] = [];
  for (const part of parts) {
    if (part.kind !== 'countertop' || !part.cutouts || part.cutouts.length === 0) continue;
    const halfW = part.width / 2;
    const halfD = part.depth / 2;
    for (const cut of part.cutouts) {
      const cw = cut.shape === 'circle' ? (cut.diameterMm ?? cut.widthMm) : cut.widthMm;
      const ch = cut.shape === 'circle' ? (cut.diameterMm ?? cut.heightMm) : cut.heightMm;
      const frontBridgeMm = Math.round(halfD - (cut.yMm + ch / 2));
      const backBridgeMm = Math.round(halfD + (cut.yMm - ch / 2));
      const leftBridgeMm = Math.round(halfW + (cut.xMm - cw / 2));
      const rightBridgeMm = Math.round(halfW - (cut.xMm + cw / 2));
      const sideBridgeMm = Math.min(leftBridgeMm, rightBridgeMm);
      const minFB = Math.min(frontBridgeMm, backBridgeMm);

      if (minFB < 35 || sideBridgeMm < 40) {
        issues.push({
          partId: part.id,
          partName: part.name,
          cutoutId: cut.id,
          cutoutLabel: cut.label || 'Otwór w blacie',
          frontBridgeMm,
          backBridgeMm,
          sideBridgeMm,
          status: 'critical',
          message: `Krytycznie cienki mostek blatu (${minFB} mm przód/tył, zalecane min. 50 mm) — ryzyko pęknięcia blatu przy montażu!`,
        });
      } else if (minFB < 50) {
        issues.push({
          partId: part.id,
          partName: part.name,
          cutoutId: cut.id,
          cutoutLabel: cut.label || 'Otwór w blacie',
          frontBridgeMm,
          backBridgeMm,
          sideBridgeMm,
          status: 'warning',
          message: `Wąski mostek blatu (przód: ${frontBridgeMm} mm, tył: ${backBridgeMm} mm — bezpieczne minimum to 50 mm).`,
        });
      }
    }
  }
  return issues;
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. PART & FURNITURE WEIGHT CALCULATOR + HARDWARE LOAD SIZING (FLAPS / HINGES / SLIDES)
// ═══════════════════════════════════════════════════════════════════════════

export function getMaterialDensityKgM3(materialId: string): number {
  switch (materialId) {
    case 'osb3':
      return 640;
    case 'birch_plywood':
      return 680;
    case 'hdf_white':
    case 'hdf_black':
      return 860;
    case 'concrete_top':
      return 760; // 38 mm laminated postforming particleboard core
    case 'glass_clear':
      return 2500;
    case 'steel_black':
    case 'steel_galv':
      return 7850;
    case 'pine_timber':
      return 480; // Kiln-dried C24 pine/spruce structural timber
    case 'spruce_plank':
      return 470;
    case 'larch_impregnated':
      return 590;
    case 'styrofoam_eps':
      return 20; // Expanded polystyrene EPS 70/80
    case 'mineral_wool':
      return 45; // Stone / glass wool insulation slab
    case 'roof_shingle':
      return 1150; // Bitumen asphalt shingle / felt
    default:
      // Standard 18 mm furniture particleboard / MDF laminated
      return 690;
  }
}

/**
 * Computes realistic mass of a single part in kilograms (kg),
 * accounting for hollow steel tube wall thickness (2 mm), sloped trapezoids, custom polygons, and cutouts.
 */
export function computePartWeightKg(part: FurniturePart): number {
  if (part.kind === 'appliance') {
    switch (part.applianceModel) {
      case 'builtin_oven':
        return 34;
      case 'fridge_freezer':
        return 66;
      case 'dishwasher_60':
        return 42;
      case 'range_hood':
        return 14;
      case 'microwave_builtin':
        return 18;
      case 'induction_hob':
        return 11.5;
      case 'kitchen_sink':
        return 7.5;
      case 'wire_cargo':
        return 6.2;
      case 'wardrobe_rod':
        return 1.2;
      case 'wc_geberit':
        return 38;
      case 'wc_low_cistern':
        return 32;
      case 'wc_high_cistern':
        return 30;
      case 'bathroom_sink':
        return 12;
      case 'shower_cabin':
        return 52;
      case 'bathtub_170':
        return 36;
      case 'washing_machine':
        return 68;
      case 'tumble_dryer':
        return 49;
      case 'towel_radiator':
        return 11;
      case 'led_mirror':
        return 8.5;
      case 'bed_double':
        return 64;
      case 'bed_single':
        return 38;
      case 'dressing_bench':
        return 12;
      case 'tv_65':
        return 22;
      case 'sofa_3seat':
        return 56;
      case 'office_chair':
        return 16;
      case 'desk_monitor_set':
        return 6.5;
      case 'coffee_table':
        return 14;
      default:
        return 4;
    }
  }

  const density = getMaterialDensityKgM3(part.materialId);

  // Hollow rectangular steel tube (2 mm wall thickness) instead of solid steel bar!
  if (part.kind === 'profile' && (part.materialId === 'steel_black' || part.materialId === 'steel_galv')) {
    const dims = [part.width, part.height, part.depth].sort((a, b) => a - b);
    const a = dims[0];
    const b = dims[1];
    const len = dims[2];
    const wall = Math.min(2, a * 0.25);
    const crossAreaMm2 = a * b - Math.max(0, a - 2 * wall) * Math.max(0, b - 2 * wall);
    const volM3 = (crossAreaMm2 * len) / 1_000_000_000;
    return Math.round(volM3 * density * 100) / 100;
  }

  let volMm3 = part.width * part.height * part.depth;

  // Adjust for sloped trapezoid area
  if (part.kind === 'sloped') {
    const leftH = Math.max(10, part.height - (part.slopeTopLeft ?? 0) - (part.slopeBottomLeft ?? 0));
    const rightH = Math.max(10, part.height - (part.slopeTopRight ?? 0) - (part.slopeBottomRight ?? 0));
    volMm3 = ((leftH + rightH) / 2) * part.width * part.depth;
  } else if (part.kind === 'custom' && part.customPolygon && part.customPolygon.length >= 3) {
    let area2 = 0;
    const pts = part.customPolygon;
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[(i + 1) % pts.length];
      area2 += x1 * y2 - x2 * y1;
    }
    volMm3 = Math.abs(area2 * 0.5) * part.depth;
  }

  // Subtract internal and edge-open cutouts (arch doorway, sink, hob, oval, cable grommet)
  if (part.cutouts && part.cutouts.length > 0) {
    const thickness = Math.min(part.width, part.height, part.depth);
    for (const c of part.cutouts) {
      let cutAreaMm2 = c.widthMm * c.heightMm;
      if (c.shape === 'circle') {
        const r = (c.diameterMm ?? c.widthMm) / 2;
        cutAreaMm2 = Math.PI * r * r * (c.openEdge && c.openEdge !== 'none' ? 0.5 : 1);
      } else if (c.shape === 'oval') {
        cutAreaMm2 =
          Math.PI * (c.widthMm / 2) * (c.heightMm / 2) * (c.openEdge && c.openEdge !== 'none' ? 0.5 : 1);
      } else if (c.shape === 'arch') {
        const rise = Math.min(c.heightMm, c.archRiseMm ?? c.widthMm / 2);
        const rectPart = c.widthMm * Math.max(0, c.heightMm - rise);
        const archPart = (Math.PI / 4) * c.widthMm * rise;
        cutAreaMm2 = rectPart + archPart;
      }
      volMm3 = Math.max(0, volMm3 - cutAreaMm2 * thickness);
    }
  }

  // Gloss MDF fronts are ~10% denser than standard chipboard
  const finishFactor = part.surfaceFinish === 'gloss' ? 1.09 : 1.0;
  const kg = (volMm3 / 1_000_000_000) * density * finishFactor;
  return Math.round(kg * 100) / 100;
}

export interface FlapHardwareRecommendation {
  partId: string;
  partName: string;
  weightKg: number;
  powerFactorLF: number;
  recommendedLift: string;
}

export interface HingeWeightRecommendation {
  partId: string;
  partName: string;
  weightKg: number;
  currentHinges: number;
  recommendedHinges: number;
  needsMoreHinges: boolean;
}

export interface DrawerSlideLoadRecommendation {
  partId: string;
  partName: string;
  widthMm: number;
  recommendedLoadKg: 30 | 40 | 60;
  note: string;
}

export interface ProjectWeightSummary {
  totalWeightKg: number;
  boardsWeightKg: number;
  appliancesWeightKg: number;
  heaviestPart: { id: string; name: string; weightKg: number } | null;
  partWeights: Map<string, number>;
  flapRecommendations: FlapHardwareRecommendation[];
  hingeRecommendations: HingeWeightRecommendation[];
  drawerRecommendations: DrawerSlideLoadRecommendation[];
}

/**
 * Computes complete project mass breakdown (kg) and real carpentry hardware load recommendations
 * (gas-strut/Aventos power factor LF, Ø35 hinge counts by weight, and drawer slide load classes 30/40/60 kg).
 */
export function computeProjectWeightSummary(parts: FurniturePart[]): ProjectWeightSummary {
  const partWeights = new Map<string, number>();
  let boardsWeightKg = 0;
  let appliancesWeightKg = 0;
  let heaviestPart: { id: string; name: string; weightKg: number } | null = null;
  const flapRecommendations: FlapHardwareRecommendation[] = [];
  const hingeRecommendations: HingeWeightRecommendation[] = [];
  const drawerRecommendations: DrawerSlideLoadRecommendation[] = [];

  for (const part of parts) {
    const kg = computePartWeightKg(part);
    partWeights.set(part.id, kg);
    if (part.kind === 'appliance') {
      appliancesWeightKg += kg;
    } else {
      boardsWeightKg += kg;
    }
    if (!heaviestPart || kg > heaviestPart.weightKg) {
      heaviestPart = { id: part.id, name: part.name, weightKg: kg };
    }

    if (part.kind === 'door' && part.hingeSide === 'top') {
      // Blum Aventos power factor LF = corpus/front height (mm) × front weight including handle (kg)
      const weightWithHandle = kg + 0.35;
      const lf = Math.round(part.height * weightWithHandle);
      const recommendedLift =
        lf <= 960
          ? '2 × siłownik gazowy 60N (lub Aventos HK-XS)'
          : lf <= 1800
            ? '2 × siłownik gazowy 80N (lub Aventos HK-S)'
            : lf <= 3200
              ? '2 × siłownik gazowy 100N (lub Aventos HK top 22K2500)'
              : 'Blum Aventos HK top 22K2700 / 2900 (ciężka klapa)';
      flapRecommendations.push({
        partId: part.id,
        partName: part.name,
        weightKg: kg,
        powerFactorLF: lf,
        recommendedLift,
      });
    } else if (
      part.kind === 'door' &&
      (part.hingeSide === 'left' || part.hingeSide === 'right')
    ) {
      const currentHinges =
        part.hingeCount ?? (part.height > 1500 ? 4 : part.height > 950 ? 3 : 2);
      const byWeight = kg > 19 ? 5 : kg > 14 ? 4 : kg > 9 ? 3 : 2;
      const byHeight = part.height > 1900 ? 5 : part.height > 1500 ? 4 : part.height > 950 ? 3 : 2;
      const recommendedHinges = Math.max(byWeight, byHeight);
      hingeRecommendations.push({
        partId: part.id,
        partName: part.name,
        weightKg: kg,
        currentHinges,
        recommendedHinges,
        needsMoreHinges: currentHinges < recommendedHinges,
      });
    }

    if (part.hardwareTag === 'drawer_front') {
      const recommendedLoadKg: 30 | 40 | 60 =
        part.width >= 900 ? 60 : part.width >= 650 ? 40 : 30;
      drawerRecommendations.push({
        partId: part.id,
        partName: part.name,
        widthMm: part.width,
        recommendedLoadKg,
        note:
          recommendedLoadKg === 60
            ? 'Szeroka szuflada ≥900 mm — wymagane prowadnice 60 kg (np. Blum Movento 60 / Tandembox)'
            : recommendedLoadKg === 40
              ? 'Zalecane prowadnice o udźwigu 40 kg (talerze / garnki)'
              : 'Standardowe prowadnice 30 kg wystarczające',
      });
    }
  }

  return {
    totalWeightKg: Math.round((boardsWeightKg + appliancesWeightKg) * 10) / 10,
    boardsWeightKg: Math.round(boardsWeightKg * 10) / 10,
    appliancesWeightKg: Math.round(appliancesWeightKg * 10) / 10,
    heaviestPart,
    partWeights,
    flapRecommendations,
    hingeRecommendations,
    drawerRecommendations,
  };
}

// ============================================================================
// PAIR GAP MEASUREMENT, UNIVERSAL FIT-TO-SPACE & TIMBER FRAME BUILDER
// ============================================================================

export interface PairGapSummary {
  gapX: number;
  gapY: number;
  gapZ: number;
  isTouching: boolean;
  isOverlapping: boolean;
  label: string;
}

/**
 * Computes exact axis-aligned surface-to-surface clearance (mm) between two parts.
 * Positive = open gap, 0 = flush contact, negative = overlap.
 */
export function computePairGapSummary(a: FurniturePart, b: FurniturePart): PairGapSummary {
  const ba = getPartWorldBox(a);
  const bb = getPartWorldBox(b);

  const gapX = Math.round(Math.max(bb.minX - ba.maxX, ba.minX - bb.maxX));
  const gapY = Math.round(Math.max(bb.minY - ba.maxY, ba.minY - bb.maxY));
  const gapZ = Math.round(Math.max(bb.minZ - ba.maxZ, ba.minZ - bb.maxZ));

  const positiveAxes: Array<{ axis: string; val: number }> = [];
  if (gapX > 0) positiveAxes.push({ axis: 'X', val: gapX });
  if (gapY > 0) positiveAxes.push({ axis: 'Y', val: gapY });
  if (gapZ > 0) positiveAxes.push({ axis: 'Z', val: gapZ });

  if (positiveAxes.length === 0) {
    const maxNeg = Math.max(gapX, gapY, gapZ);
    const isTouching = Math.abs(maxNeg) <= 1;
    if (isTouching) {
      return { gapX, gapY, gapZ, isTouching: true, isOverlapping: false, label: 'Styk 0 mm' };
    }
    return {
      gapX,
      gapY,
      gapZ,
      isTouching: false,
      isOverlapping: true,
      label: `Nachodzą ${Math.abs(maxNeg)} mm`,
    };
  }

  positiveAxes.sort((u, v) => v.val - u.val);
  const label =
    positiveAxes.length === 1
      ? `Odstęp ${positiveAxes[0].axis}: ${positiveAxes[0].val} mm`
      : `Odstęp ${positiveAxes.map((p) => `${p.axis}:${p.val}`).join(' · ')} mm`;

  return { gapX, gapY, gapZ, isTouching: false, isOverlapping: false, label };
}

export type FitSpaceAxisMode = 'auto' | 'x' | 'y' | 'z' | 'all';

export interface CavityAlternative {
  label: string;
  patch: Partial<FurniturePart>;
  worldSize: { width: number; height: number; depth: number };
}

export interface FitToSpaceResult {
  fitted: boolean;
  patch?: Partial<FurniturePart>;
  fittedAxes: Array<'x' | 'y' | 'z'>;
  alignedThinAxis?: 'x' | 'y' | 'z';
  newWorldSize?: { width: number; height: number; depth: number };
  cavityAlternatives?: CavityAlternative[];
  message: string;
}

/**
 * Maps each world axis ('x'|'y'|'z') to which local dimension ('width'|'height'|'depth')
 * controls it for a part with arbitrary 90-degree-multiple (or near-orthogonal) rotation.
 */
function resolveLocalDimMapForRotation(
  rotationDeg: [number, number, number]
): Record<'x' | 'y' | 'z', 'width' | 'height' | 'depth'> {
  const euler = new THREE.Euler(
    THREE.MathUtils.degToRad(rotationDeg[0]),
    THREE.MathUtils.degToRad(rotationDeg[1]),
    THREE.MathUtils.degToRad(rotationDeg[2]),
    'XYZ'
  );
  const vecByDim: Record<'width' | 'height' | 'depth', THREE.Vector3> = {
    width: new THREE.Vector3(1, 0, 0).applyEuler(euler),
    height: new THREE.Vector3(0, 1, 0).applyEuler(euler),
    depth: new THREE.Vector3(0, 0, 1).applyEuler(euler),
  };

  // Exhaustively evaluate all 6 axis permutations to find the globally optimal alignment
  const perms: Array<['width' | 'height' | 'depth', 'width' | 'height' | 'depth', 'width' | 'height' | 'depth']> = [
    ['width', 'height', 'depth'],
    ['width', 'depth', 'height'],
    ['height', 'width', 'depth'],
    ['height', 'depth', 'width'],
    ['depth', 'width', 'height'],
    ['depth', 'height', 'width'],
  ];

  let bestPerm = perms[0];
  let bestScore = -1;
  for (const perm of perms) {
    const score =
      Math.abs(vecByDim[perm[0]].x) +
      Math.abs(vecByDim[perm[1]].y) +
      Math.abs(vecByDim[perm[2]].z);
    if (score > bestScore + 1e-9) {
      bestScore = score;
      bestPerm = perm;
    }
  }

  return { x: bestPerm[0], y: bestPerm[1], z: bestPerm[2] };
}

// ============================================================================
// UNIVERSAL 2D CSG WALL / FRAME CAVITY SOLVER
// Exact 2D Boolean subtraction (BigBox \ AllCoplanarObstacles) using
// Martinez-Rueda-Feito polygon clipping. Works for ANY construction:
// arched doorways, rectangular doorways, floating windows (holes),
// diagonal braces (zastrzały), sloped gable roofs (krokwie), multi-stud walls,
// horizontal floor joist frames, and arbitrary user-sketched polygons.
// ============================================================================

function polygonSignedArea2D(ring: [number, number][]): number {
  let sum = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % n];
    sum += x1 * y2 - x2 * y1;
  }
  return sum * 0.5;
}

function convexHull2D(points: [number, number][]): [number, number][] {
  if (points.length <= 3) return ensurePolygonCCW(points);
  const pts = [...points].sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

  const lower: [number, number][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 1e-6) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 1e-6) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function cleanAndSimplifyRing2D(
  rawRing: [number, number][],
  minStepMm = 0.25,
  collinearTolMm = 0.2
): [number, number][] {
  // Remove closing duplicate if present
  const dedup: [number, number][] = [];
  for (const [x, y] of rawRing) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const prev = dedup[dedup.length - 1];
    if (!prev || Math.hypot(prev[0] - x, prev[1] - y) > minStepMm) {
      dedup.push([x, y]);
    }
  }
  while (
    dedup.length > 2 &&
    Math.hypot(dedup[0][0] - dedup[dedup.length - 1][0], dedup[0][1] - dedup[dedup.length - 1][1]) <=
      minStepMm
  ) {
    dedup.pop();
  }
  if (dedup.length < 3) return [];

  // Remove collinear redundant mid-points along straight edges (preserving curves)
  const out: [number, number][] = [];
  const n = dedup.length;
  for (let i = 0; i < n; i++) {
    const prev = dedup[(i - 1 + n) % n];
    const curr = dedup[i];
    const next = dedup[(i + 1) % n];
    const dx = next[0] - prev[0];
    const dy = next[1] - prev[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-5) continue;
    const perpDist = Math.abs((curr[0] - prev[0]) * dy - (curr[1] - prev[1]) * dx) / len;
    if (perpDist > collinearTolMm) {
      out.push(curr);
    }
  }
  return out.length >= 3 ? out : dedup;
}

function toClosedClipRing(pts: [number, number][]): [number, number][] {
  if (pts.length < 3) return [];
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const ring: [number, number][] = pts.map(([x, y]) => [r2(x), r2(y)]);
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    ring.push([first[0], first[1]]);
  }
  return ring;
}

/**
 * Offsets a simple CCW 2D polygon outward by `offsetMm` (or inward if negative),
 * with index-safe miter clamping AND topological self-intersection cleanup via
 * boolean edge-capsule union/difference whenever concave or short edges collide.
 */
export function offsetPolygonOutward2D(
  ring: [number, number][],
  offsetMm: number
): [number, number][] {
  const cleaned = cleanAndSimplifyRing2D(ring, 0.2, 0.08);
  if (cleaned.length < 3) return [];
  const ccw = ensurePolygonCCW(cleaned);
  if (Math.abs(offsetMm) <= 0.05) return ccw;

  const n = ccw.length;
  const edges: Array<{
    origX: number;
    origY: number;
    endX: number;
    endY: number;
    ax: number;
    ay: number;
    dx: number;
    dy: number;
    nx: number;
    ny: number;
  }> = [];
  for (let i = 0; i < n; i++) {
    const a = ccw[i];
    const b = ccw[(i + 1) % n];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-5) continue;
    const ux = dx / len;
    const uy = dy / len;
    // Outward normal for CCW winding is (uy, -ux)
    const nx = uy;
    const ny = -ux;
    edges.push({
      origX: a[0],
      origY: a[1],
      endX: b[0],
      endY: b[1],
      ax: a[0] + nx * offsetMm,
      ay: a[1] + ny * offsetMm,
      dx: ux,
      dy: uy,
      nx,
      ny,
    });
  }
  const m = edges.length;
  if (m < 3) return ccw;

  const maxMiter = Math.abs(offsetMm) * 2.4;
  const result: [number, number][] = [];
  for (let i = 0; i < m; i++) {
    const e1 = edges[(i - 1 + m) % m];
    const e2 = edges[i];
    const origX = e2.origX;
    const origY = e2.origY;
    const denom = e1.dx * e2.dy - e1.dy * e2.dx;
    if (Math.abs(denom) < 1e-4) {
      const mx = e1.nx + e2.nx;
      const my = e1.ny + e2.ny;
      const ml = Math.hypot(mx, my) || 1;
      result.push([origX + (mx / ml) * offsetMm, origY + (my / ml) * offsetMm]);
    } else {
      const t = ((e2.ax - e1.ax) * e2.dy - (e2.ay - e1.ay) * e2.dx) / denom;
      let ix = e1.ax + t * e1.dx;
      let iy = e1.ay + t * e1.dy;
      const dist = Math.hypot(ix - origX, iy - origY);
      if (dist > maxMiter) {
        const s = maxMiter / dist;
        ix = origX + (ix - origX) * s;
        iy = origY + (iy - origY) * s;
      }
      result.push([ix, iy]);
    }
  }

  // Verify topological validity: no self-intersections and preserved CCW orientation
  const signedArea = polygonSignedArea2D(result);
  const hasSelfHit =
    signedArea <= 1e-3 || findSelfIntersectingEdges(result, true).size > 0;
  if (!hasSelfHit) {
    return result;
  }

  // Topological fallback: exact Minkowski-style boolean edge-band + miter-cap union/difference
  try {
    const d = Math.abs(offsetMm);
    const baseClip: [number, number][][] = [toClosedClipRing(ccw)];
    const bands: [number, number][][][] = [];
    for (const e of edges) {
      const b0: [number, number] = [e.origX - e.nx * d, e.origY - e.ny * d];
      const b1: [number, number] = [e.endX - e.nx * d, e.endY - e.ny * d];
      const b2: [number, number] = [e.endX + e.nx * d, e.endY + e.ny * d];
      const b3: [number, number] = [e.origX + e.nx * d, e.origY + e.ny * d];
      bands.push([toClosedClipRing(ensurePolygonCCW([b0, b1, b2, b3]))]);

      // Adaptive chordal-error vertex cap: guarantees radial error ΔR = d*(1 - cos(π/n)) <= 0.02 mm
      // (eliminates the 7.6% radial error of a fixed octagon on CNC tool-radius offsets!)
      const maxChordErrorMm = 0.02;
      const ratio = Math.min(0.5, maxChordErrorMm / Math.max(0.05, d));
      const arcSegments = Math.max(
        12,
        Math.min(64, Math.ceil(Math.PI / Math.acos(1 - ratio)))
      );
      const cap: [number, number][] = [];
      for (let k = 0; k < arcSegments; k++) {
        const ang = (k / arcSegments) * Math.PI * 2;
        cap.push([e.origX + d * Math.cos(ang), e.origY + d * Math.sin(ang)]);
      }
      bands.push([toClosedClipRing(cap)]);
    }

    const res =
      offsetMm > 0
        ? polygonClipping.union(baseClip, ...bands)
        : polygonClipping.difference(baseClip, ...bands);

    let bestRing: [number, number][] = [];
    let bestArea = 0;
    for (const poly of res) {
      if (!poly || poly.length === 0) continue;
      const cand = ensurePolygonCCW(cleanAndSimplifyRing2D(poly[0], 0.05, 0.015));
      if (cand.length < 3) continue;
      const a = Math.abs(polygonSignedArea2D(cand));
      if (a > bestArea) {
        bestArea = a;
        bestRing = cand;
      }
    }
    if (bestRing.length >= 3) {
      return bestRing;
    }
  } catch {
    // Fall through to cleaned result below
  }

  return offsetMm < 0 ? [] : result;
}

function getWorldUVAxes(thinAxis: AxisKey): {
  uAxis: AxisKey;
  vAxis: AxisKey;
  uSign: 1 | -1;
  vSign: 1 | -1;
  rotation: [number, number, number];
} {
  if (thinAxis === 'z') {
    return { uAxis: 'x', vAxis: 'y', uSign: 1, vSign: 1, rotation: [0, 0, 0] };
  }
  if (thinAxis === 'x') {
    return { uAxis: 'z', vAxis: 'y', uSign: -1, vSign: 1, rotation: [0, 90, 0] };
  }
  return { uAxis: 'x', vAxis: 'z', uSign: 1, vSign: -1, rotation: [-90, 0, 0] };
}

/**
 * Projects any FurniturePart (rectangular beam, rotated diagonal brace, sloped gable panel,
 * curved parametric archBeam, or custom polygon) into exact 2D obstacle polygon(s) in the
 * wall's (uAxis, vAxis) plane, expanded outward by `offsetMm` to seal micro-gaps and guarantee
 * collision-free clearance against ExtrudeGeometry bevels.
 */
function projectPartToObstacleClipPolys2D(
  part: FurniturePart,
  uAxis: AxisKey,
  vAxis: AxisKey,
  offsetMm: number
): [number, number][][][] {
  const quat = getPartQuaternion(part);
  const pos = part.position;
  const tmp = new THREE.Vector3();

  const toUV = (lx: number, ly: number, lz: number): [number, number] => {
    tmp.set(lx, ly, lz).applyQuaternion(quat);
    const wx = tmp.x + pos[0];
    const wy = tmp.y + pos[1];
    const wz = tmp.z + pos[2];
    const u = uAxis === 'x' ? wx : uAxis === 'y' ? wy : wz;
    const v = vAxis === 'x' ? wx : vAxis === 'y' ? wy : wz;
    return [u, v];
  };

  // 1. Parametric curved arch beam: build directly with exact +offset outer & -offset inner curves
  //    and extend bottom feet down by -offset so the arch seals watertight onto doorway jamb posts!
  if (part.kind === 'custom' && part.archBeam) {
    const w = Math.max(40, part.width);
    const h = Math.max(30, part.height);
    const bw = Math.max(10, Math.min(part.archBeam.beamWidthMm, w * 0.5 - 6, h - 6));
    const style = part.archBeam.style ?? 'semicircle';
    const yBase = -h * 0.5 - offsetMm;
    const outerPts = sampleArchCurve2D(0, w * 0.5 + offsetMm, yBase, h + offsetMm * 2, style, 36);
    const innerHw = Math.max(4, w * 0.5 - bw - offsetMm);
    const innerRise = Math.max(6, h - bw);
    const innerPts = sampleArchCurve2D(0, innerHw, yBase, innerRise, style, 36);

    const localRing: [number, number][] = [];
    for (const pt of outerPts) localRing.push(pt);
    for (let i = innerPts.length - 1; i >= 0; i--) localRing.push(innerPts[i]);

    const worldRing = cleanAndSimplifyRing2D(
      localRing.map(([lx, ly]) => toUV(lx, ly, 0)),
      0.2,
      0.05
    );
    const closed = toClosedClipRing(ensurePolygonCCW(worldRing));
    return closed.length >= 4 ? [[closed]] : [];
  }

  // 2. Arbitrary user-sketched custom polygon (with optional customHoles)
  const normPoly = getNormalizedCustomPolygon(part);
  if (normPoly && normPoly.length >= 3) {
    const worldOuter = normPoly.map(([lx, ly]) => toUV(lx, ly, 0));
    const expandedOuter = offsetPolygonOutward2D(worldOuter, offsetMm);
    const closedOuter = toClosedClipRing(expandedOuter);
    if (closedOuter.length < 4) return [];

    const polyRings: [number, number][][] = [closedOuter];
    if (part.customHoles && part.customHoles.length > 0 && part.customPolygon && part.customPolygon.length >= 3) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const [px, py] of part.customPolygon) {
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
      const rawW = Math.max(10, maxX - minX);
      const rawH = Math.max(10, maxY - minY);
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const scaleX = Math.max(6, part.width) / rawW;
      const scaleY = Math.max(6, part.height) / rawH;
      for (const rawHole of part.customHoles) {
        if (!rawHole || rawHole.length < 3) continue;
        const wHole = rawHole.map(([px, py]) => toUV((px - cx) * scaleX, (py - cy) * scaleY, 0));
        // Shrink obstacle's interior hole inward by -offsetMm so cavity clears the hole edge
        const shrunkHole = offsetPolygonOutward2D(wHole, -offsetMm);
        if (shrunkHole.length >= 3 && Math.abs(polygonSignedArea2D(shrunkHole)) > 100) {
          const closedHole = toClosedClipRing(shrunkHole.reverse());
          if (closedHole.length >= 4) polyRings.push(closedHole);
        }
      }
    }
    return [polyRings];
  }

  // 3. Sloped trapezoid / gable panel
  if (part.kind === 'sloped') {
    const hw = part.width / 2;
    const hh = part.height / 2;
    const tl = Math.min(part.height - 20, Math.max(0, part.slopeTopLeft ?? 0));
    const tr = Math.min(part.height - 20, Math.max(0, part.slopeTopRight ?? 0));
    const bl = Math.min(part.height - 20, Math.max(0, part.slopeBottomLeft ?? 0));
    const br = Math.min(part.height - 20, Math.max(0, part.slopeBottomRight ?? 0));
    const corners: [number, number][] = [
      toUV(-hw, -hh + bl, 0),
      toUV(hw, -hh + br, 0),
      toUV(hw, hh - tr, 0),
      toUV(-hw, hh - tl, 0),
    ];
    const expanded = offsetPolygonOutward2D(corners, offsetMm);
    const closed = toClosedClipRing(expanded);
    return closed.length >= 4 ? [[closed]] : [];
  }

  // 4. Standard box / beam / post / rotated diagonal brace / sloped roof rafter:
  //    Project all 8 local corners onto (u, v) and take exact 2D convex hull!
  const hw = part.width / 2;
  const hh = part.height / 2;
  const hd = part.depth / 2;
  const projected: [number, number][] = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        projected.push(toUV(sx * hw, sy * hh, sz * hd));
      }
    }
  }
  const hull = convexHull2D(projected);
  const expanded = offsetPolygonOutward2D(hull, offsetMm);
  const closed = toClosedClipRing(expanded);
  return closed.length >= 4 ? [[closed]] : [];
}

function isAxisAlignedRectangle2D(ring: [number, number][], tolMm = 0.6): boolean {
  if (ring.length !== 4) return false;
  for (let i = 0; i < 4; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % 4];
    const dx = Math.abs(b[0] - a[0]);
    const dy = Math.abs(b[1] - a[1]);
    if (dx > tolMm && dy > tolMm) return false;
  }
  return true;
}

/**
 * Runs exact 2D CSG boolean subtraction on a single coplanar wall/frame cluster
 * to extract ALL genuine enclosed interior cavities, ranks them intelligently,
 * and returns a FitToSpaceResult with full 1-click cycle alternatives.
 */
function solveWallCavitiesInPlaneCSG(
  part: FurniturePart,
  boxP: WorldBox,
  centerP: Record<AxisKey, number>,
  thinAxis: AxisKey,
  thinSpan: number,
  clusterParts: Array<{ part: FurniturePart; box: WorldBox }>,
  frameCenterThin: number,
  frameThickMm: number,
  clearance: number,
  alignThinAxis: boolean
): FitToSpaceResult | null {
  if (clusterParts.length < 3) return null;
  if (part.archBeam || part.connectorKind || part.kind === 'appliance') return null;

  const { uAxis, vAxis, uSign, vSign, rotation } = getWorldUVAxes(thinAxis);
  const pU = getBoxSpan(boxP, uAxis);
  const pV = getBoxSpan(boxP, vAxis);

  // Offset obstacles outward by >= 1.4 mm so ExtrudeGeometry bevels (1.2 mm) never collide
  // and microscopic joint seams between touching beams/arches/rafters seal watertight!
  const offsetMm = Math.max(clearance, 1.4);

  let envMinU = Infinity;
  let envMaxU = -Infinity;
  let envMinV = Infinity;
  let envMaxV = -Infinity;

  const archGuides: Array<{
    minU: number;
    maxU: number;
    minV: number;
    maxV: number;
    bw: number;
    innerMinU: number;
    innerMaxU: number;
    innerCrownV: number;
  }> = [];

  const obstaclePolys: [number, number][][][] = [];
  for (const item of clusterParts) {
    const bU = getBoxSpan(item.box, uAxis);
    const bV = getBoxSpan(item.box, vAxis);
    if (bU.min < envMinU) envMinU = bU.min;
    if (bU.max > envMaxU) envMaxU = bU.max;
    if (bV.min < envMinV) envMinV = bV.min;
    if (bV.max > envMaxV) envMaxV = bV.max;

    if (item.part.archBeam) {
      const bw = item.part.archBeam.beamWidthMm;
      archGuides.push({
        minU: bU.min,
        maxU: bU.max,
        minV: bV.min,
        maxV: bV.max,
        bw,
        innerMinU: bU.min + bw,
        innerMaxU: bU.max - bw,
        innerCrownV: bV.max - bw,
      });
    }

    const polys = projectPartToObstacleClipPolys2D(item.part, uAxis, vAxis, offsetMm);
    for (const poly of polys) {
      obstaclePolys.push(poly);
    }
  }

  if (obstaclePolys.length < 3) return null;
  if (envMaxU - envMinU < 60 || envMaxV - envMinV < 60) return null;

  const M = 45;
  const bigMinU = envMinU - M;
  const bigMaxU = envMaxU + M;
  const bigMinV = envMinV - M;
  const bigMaxV = envMaxV + M;
  const bigBox: [number, number][][] = [
    toClosedClipRing([
      [bigMinU, bigMinV],
      [bigMaxU, bigMinV],
      [bigMaxU, bigMaxV],
      [bigMinU, bigMaxV],
    ]),
  ];

  // If vertical wall sits on floor (Y ≈ 0), add a virtual floor bar below Y = 0 so doorways
  // without a bottom sill are still cleanly closed at the floor line!
  if (vAxis === 'y' && envMinV <= 25) {
    const floorTopV = Math.max(0, envMinV) + Math.max(clearance, 0.4);
    obstaclePolys.push([
      toClosedClipRing([
        [bigMinU, bigMinV],
        [bigMaxU, bigMinV],
        [bigMaxU, floorTopV],
        [bigMinU, floorTopV],
      ]),
    ]);
  }

  let diffResult: [number, number][][][];
  try {
    diffResult = polygonClipping.difference(bigBox, ...obstaclePolys);
  } catch {
    return null;
  }

  if (!diffResult || diffResult.length === 0) return null;

  interface CandidateCavity {
    outerRing: [number, number][];
    holeRings: [number, number][][];
    minU: number;
    maxU: number;
    minV: number;
    maxV: number;
    spanU: number;
    spanV: number;
    area: number;
    isRect: boolean;
    isArchDoorwayInterior: boolean;
    containsBoardCenter: boolean;
    overlapScore: number;
    distToCenter: number;
  }

  const cavities: CandidateCavity[] = [];
  for (const poly of diffResult) {
    if (!poly || poly.length === 0) continue;
    const rawOuter = poly[0];
    if (!rawOuter || rawOuter.length < 4) continue;

    // Discard exterior air polygons touching BigBox's outer perimeter
    let touchesExterior = false;
    for (const [u, v] of rawOuter) {
      if (
        u <= bigMinU + 2.5 ||
        u >= bigMaxU - 2.5 ||
        v <= bigMinV + 2.5 ||
        v >= bigMaxV - 2.5
      ) {
        touchesExterior = true;
        break;
      }
    }
    if (touchesExterior) continue;

    const outerRing = ensurePolygonCCW(cleanAndSimplifyRing2D(rawOuter, 0.3, 0.2));
    if (outerRing.length < 3) continue;

    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const [u, v] of outerRing) {
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const spanU = maxU - minU;
    const spanV = maxV - minV;
    if (spanU < 18 || spanV < 18) continue;

    let area = Math.abs(polygonSignedArea2D(outerRing));
    const holeRings: [number, number][][] = [];
    for (let hIdx = 1; hIdx < poly.length; hIdx++) {
      const cleanedHole = cleanAndSimplifyRing2D(poly[hIdx], 0.3, 0.2);
      if (cleanedHole.length >= 3) {
        const hArea = Math.abs(polygonSignedArea2D(cleanedHole));
        if (hArea >= 250) {
          holeRings.push(cleanedHole);
          area -= hArea;
        }
      }
    }
    if (area < 500) continue;

    // Detect if this cavity is the hollow doorway opening directly underneath an archBeam
    let isArchDoorwayInterior = false;
    for (const ag of archGuides) {
      const cU = (minU + maxU) / 2;
      if (
        cU >= ag.innerMinU - 10 &&
        cU <= ag.innerMaxU + 10 &&
        spanU <= ag.maxU - ag.minU - ag.bw * 1.2 + 20 &&
        maxV <= ag.innerCrownV + 24 &&
        maxV >= ag.minV - 10
      ) {
        isArchDoorwayInterior = true;
        break;
      }
    }

    const insideOuter = isPointInPolygon2D(centerP[uAxis], centerP[vAxis], outerRing, 2);
    const insideHole = holeRings.some((hr) =>
      isPointInPolygon2D(centerP[uAxis], centerP[vAxis], hr, -1)
    );
    const containsBoardCenter = insideOuter && !insideHole;

    // Bounding-box overlap ratio between board's current footprint and this cavity
    const ovU = Math.max(0, Math.min(pU.max, maxU) - Math.max(pU.min, minU));
    const ovV = Math.max(0, Math.min(pV.max, maxV) - Math.max(pV.min, minV));
    const overlapScore = ovU * ovV;
    const distToCenter = Math.hypot(
      (minU + maxU) / 2 - centerP[uAxis],
      (minV + maxV) / 2 - centerP[vAxis]
    );

    const isRect = holeRings.length === 0 && isAxisAlignedRectangle2D(outerRing, 0.65);

    cavities.push({
      outerRing,
      holeRings,
      minU,
      maxU,
      minV,
      maxV,
      spanU,
      spanV,
      area,
      isRect,
      isArchDoorwayInterior,
      containsBoardCenter,
      overlapScore,
      distToCenter,
    });
  }

  if (cavities.length === 0) return null;

  const isInsulationMat =
    part.materialId === 'styrofoam_eps' || part.materialId === 'mineral_wool';
  const isDoorPart = part.kind === 'door';
  const hasNonDoorwayCavity = cavities.some((c) => !c.isArchDoorwayInterior);

  // Intelligent cavity ranking:
  // 1. Unless the part is a door (or a small panel tucked strictly inside a doorway),
  //    never plug an arched doorway when a surrounding wall cavity exists!
  // 2. If user positioned the board cleanly inside a specific non-doorway bay, pick that bay first.
  // 3. Otherwise prefer the cavity with the largest overlap / surrounding area.
  const boardArea = Math.max(1, pU.size * pV.size);
  const scoreCavity = (c: CandidateCavity): number => {
    let score = 0;
    const isSmallForThisCavity = pU.size <= c.spanU + 25 && pV.size <= c.spanV + 25;
    if (c.isArchDoorwayInterior && hasNonDoorwayCavity && !isDoorPart) {
      if (isInsulationMat || !isSmallForThisCavity) {
        score -= 1e9;
      } else {
        score -= 2e6;
      }
    }
    if (c.containsBoardCenter && boardArea <= c.area * 2.2) {
      score += 5e7;
    }
    score += c.overlapScore * 10;
    score += c.area * 2;
    score -= c.distToCenter * 40;
    return score;
  };

  cavities.sort((a, b) => scoreCavity(b) - scoreCavity(a));

  const targetThinCenter = alignThinAxis ? frameCenterThin : getBoxSpan(boxP, thinAxis).center;
  // Keep board thickness; if it was wildly thicker than the frame (rare), keep as-is unless user changes it
  const thickness = Math.max(4, Math.round(thinSpan * 10) / 10);
  void frameThickMm;

  const r1 = (n: number) => Math.round(n * 10) / 10;

  const buildAlternativeForCavity = (cav: CandidateCavity, idx: number): CavityAlternative => {
    const cavW = Math.max(12, Math.round(cav.spanU * 10) / 10);
    const cavH = Math.max(12, Math.round(cav.spanV * 10) / 10);
    const cU = (cav.minU + cav.maxU) / 2;
    const cV = (cav.minV + cav.maxV) / 2;

    const pos: [number, number, number] =
      thinAxis === 'z'
        ? [r1(cU), Math.max(r1(cavH / 2), r1(cV)), r1(targetThinCenter)]
        : thinAxis === 'x'
          ? [r1(targetThinCenter), Math.max(r1(cavH / 2), r1(cV)), r1(cU)]
          : [r1(cU), Math.max(r1(thickness / 2), r1(targetThinCenter)), r1(cV)];

    const worldW =
      thinAxis === 'x' ? Math.round(thickness) : Math.round(cavW);
    const worldH =
      thinAxis === 'y' ? Math.round(thickness) : Math.round(cavH);
    const worldD =
      thinAxis === 'z'
        ? Math.round(thickness)
        : thinAxis === 'x'
          ? Math.round(cavW)
          : Math.round(cavH);

    const shapeLabel = cav.isArchDoorwayInterior
      ? 'Otwór wejściowy (łuk)'
      : cav.holeRings.length > 0
        ? `Wypełnienie z otworem #${idx + 1}`
        : cav.isRect
          ? `Luka prostokątna #${idx + 1}`
          : `Wypełnienie konturowe #${idx + 1}`;

    if (cav.isRect && cav.holeRings.length === 0) {
      const oriented = buildOrientedBoardDimsAndRot(
        { ...part, kind: 'panel' },
        worldW,
        worldH,
        worldD,
        thinAxis
      );
      return {
        label: shapeLabel,
        worldSize: { width: worldW, height: worldH, depth: worldD },
        patch: {
          kind: 'panel',
          width: oriented.width,
          height: oriented.height,
          depth: oriented.depth,
          rotation: oriented.rotation,
          position: pos,
          customPolygon: undefined,
          customHoles: undefined,
          archBeam: undefined,
          cutouts: undefined,
        },
      };
    }

    const toLocalRing = (worldRing: [number, number][]): [number, number][] =>
      worldRing.map(([u, v]) => [r1((u - cU) * uSign), r1((v - cV) * vSign)]);

    const customPolygon = ensurePolygonCCW(toLocalRing(cav.outerRing));
    const customHoles =
      cav.holeRings.length > 0
        ? cav.holeRings.map((hr) => toLocalRing(hr))
        : undefined;

    // Derive width/height directly from the quantized customPolygon bounds (0.1 mm precision)
    // so buildPartGeometry never introduces ±0.5 mm affine stretch drift!
    let pMinX = Infinity;
    let pMaxX = -Infinity;
    let pMinY = Infinity;
    let pMaxY = -Infinity;
    for (const [px, py] of customPolygon) {
      if (px < pMinX) pMinX = px;
      if (px > pMaxX) pMaxX = px;
      if (py < pMinY) pMinY = py;
      if (py > pMaxY) pMaxY = py;
    }
    const exactPolyW = Math.max(12, r1(pMaxX - pMinX));
    const exactPolyH = Math.max(12, r1(pMaxY - pMinY));

    return {
      label: shapeLabel,
      worldSize: { width: worldW, height: worldH, depth: worldD },
      patch: {
        kind: 'custom',
        width: exactPolyW,
        height: exactPolyH,
        depth: r1(thickness),
        rotation,
        position: pos,
        customPolygon,
        customHoles,
        archBeam: undefined,
        cutouts: undefined,
      },
    };
  };

  const alternatives = cavities.slice(0, 12).map((cav, idx) => buildAlternativeForCavity(cav, idx));
  const best = alternatives[0];
  const bestCav = cavities[0];
  const multiHint =
    alternatives.length > 1 ? ` (wykryto ${alternatives.length} luk — użyj „Następna luka”)` : '';

  const desc = bestCav.isRect
    ? 'Dopasowano do luki między kantówkami'
    : bestCav.holeRings.length > 0
      ? 'Wycięto płytę z otworem wewnętrznym między kantówkami'
      : 'Wycięto płytę dokładnie po konturze między kantówkami';

  return {
    fitted: true,
    fittedAxes: [uAxis, vAxis],
    alignedThinAxis: alignThinAxis ? thinAxis : undefined,
    newWorldSize: best.worldSize,
    patch: best.patch,
    cavityAlternatives: alternatives,
    message: `${desc}: ${Math.round(bestCav.spanU)} × ${Math.round(bestCav.spanV)} × ${Math.round(thickness)} mm${
      clearance > 0 ? ` (luz ${clearance} mm)` : ''
    }${multiHint}`,
  };
}

/**
 * Discovers the nearest coplanar wall/frame cluster parallel to `thinAxis` (even if the board
 * is currently floating up to 500 mm in front of or behind the wall!) and runs exact 2D CSG
 * cavity detection on it.
 */
function findAndSolveNearestWallCavitiesCSG(
  part: FurniturePart,
  allParts: FurniturePart[],
  boxP: WorldBox,
  centerP: Record<AxisKey, number>,
  thinAxis: AxisKey,
  thinSpan: number,
  clearance: number,
  alignThinAxis: boolean
): FitToSpaceResult | null {
  if (part.archBeam || part.connectorKind || part.kind === 'appliance') return null;

  const { uAxis, vAxis } = getWorldUVAxes(thinAxis);
  const pU = getBoxSpan(boxP, uAxis);
  const pV = getBoxSpan(boxP, vAxis);
  const pThin = getBoxSpan(boxP, thinAxis);

  // Collect potential structural/framing members parallel to thinAxis within ±500 mm
  const nearParts: Array<{ part: FurniturePart; box: WorldBox; tSpan: ReturnType<typeof getBoxSpan> }> = [];
  for (const other of allParts) {
    if (other.id === part.id || other.hidden || other.kind === 'appliance' || other.connectorKind) {
      continue;
    }
    const ob = getPartWorldBox(other);
    const oThin = getBoxSpan(ob, thinAxis);
    if (oThin.size > 240) continue; // exclude perpendicular walls/rails running long along thinAxis
    if (Math.abs(oThin.center - pThin.center) > 500) continue;

    const oU = getBoxSpan(ob, uAxis);
    const oV = getBoxSpan(ob, vAxis);
    if (
      oU.max < pU.min - 420 ||
      oU.min > pU.max + 420 ||
      oV.max < pV.min - 420 ||
      oV.min > pV.max + 420
    ) {
      continue;
    }
    nearParts.push({ part: other, box: ob, tSpan: oThin });
  }

  if (nearParts.length < 3) return null;

  // Cluster by thinAxis center into distinct parallel wall planes (tolerance 32 mm)
  const planes: Array<{
    centerSum: number;
    weightSum: number;
    members: typeof nearParts;
  }> = [];

  const sortedByThick = [...nearParts].sort((a, b) => b.tSpan.size - a.tSpan.size);
  for (const item of sortedByThick) {
    let bestPlane: (typeof planes)[number] | null = null;
    let bestDiff = Infinity;
    for (const pl of planes) {
      const plCenter = pl.centerSum / pl.weightSum;
      const diff = Math.abs(item.tSpan.center - plCenter);
      if (diff <= 32 && diff < bestDiff) {
        bestDiff = diff;
        bestPlane = pl;
      }
    }
    const w = Math.max(10, item.tSpan.size);
    if (bestPlane) {
      bestPlane.members.push(item);
      bestPlane.centerSum += item.tSpan.center * w;
      bestPlane.weightSum += w;
    } else {
      planes.push({
        centerSum: item.tSpan.center * w,
        weightSum: w,
        members: [item],
      });
    }
  }

  // Sort candidate wall planes closest-first along thinAxis to the board being fitted
  planes.sort(
    (a, b) =>
      Math.abs(a.centerSum / a.weightSum - pThin.center) -
      Math.abs(b.centerSum / b.weightSum - pThin.center)
  );

  for (const pl of planes) {
    if (pl.members.length < 3) continue;
    const planeCenter = pl.centerSum / pl.weightSum;
    // Estimate core structural frame thickness (ignore thin cladding skins touching outside)
    const thicknesses = pl.members.map((m) => m.tSpan.size).sort((a, b) => a - b);
    const frameThick = thicknesses[Math.floor(thicknesses.length * 0.65)] ?? 40;
    const coreMin = planeCenter - frameThick * 0.5;
    const coreMax = planeCenter + frameThick * 0.5;

    // Include ALL non-hidden parts in the project that strictly overlap this wall's core band
    // (excludes outer OSB sheathing glued to the outer face with 0 mm core overlap!)
    const coreCluster: Array<{ part: FurniturePart; box: WorldBox }> = [];
    for (const other of allParts) {
      if (other.id === part.id || other.hidden || other.kind === 'appliance' || other.connectorKind) {
        continue;
      }
      const ob = getPartWorldBox(other);
      const oThin = getBoxSpan(ob, thinAxis);
      if (oThin.size > Math.max(frameThick * 2.3 + 30, 240)) continue;
      const overlapThin = Math.min(coreMax, oThin.max) - Math.max(coreMin, oThin.min);
      if (overlapThin < Math.min(4, oThin.size * 0.45)) continue;

      const oU = getBoxSpan(ob, uAxis);
      const oV = getBoxSpan(ob, vAxis);
      if (
        oU.max < pU.min - 600 ||
        oU.min > pU.max + 600 ||
        oV.max < pV.min - 600 ||
        oV.min > pV.max + 600
      ) {
        continue;
      }
      coreCluster.push({ part: other, box: ob });
    }

    const solved = solveWallCavitiesInPlaneCSG(
      part,
      boxP,
      centerP,
      thinAxis,
      thinSpan,
      coreCluster,
      planeCenter,
      frameThick,
      clearance,
      alignThinAxis
    );
    if (solved) return solved;
  }

  return null;
}

/**
 * Universal Smart Fit-to-Space / Fill-Cavity algorithm.
 * Uses exact 2D CSG boolean cavity solving first (handling curved arches, diagonal braces,
 * sloped gable roofs, floating windows, multi-stud frames, and floating panels near a wall),
 * falling back seamlessly to 1D raycasting for open shelves and room corners.
 */
export function fitPartToSurroundingSpace(
  partId: string,
  allParts: FurniturePart[],
  options?: {
    axes?: FitSpaceAxisMode;
    clearanceMm?: number;
    room?: RoomConfig;
    alignThinAxis?: boolean;
  }
): FitToSpaceResult {
  const part = allParts.find((p) => p.id === partId);
  if (!part) {
    return { fitted: false, fittedAxes: [], message: 'Nie znaleziono elementu do dopasowania.' };
  }
  if (part.kind === 'appliance') {
    return {
      fitted: false,
      fittedAxes: [],
      message: 'Urządzenia AGD mają stałe wymiary katalogowe.',
    };
  }

  const axesMode: FitSpaceAxisMode = options?.axes ?? 'auto';
  const clearance = Math.max(0, Math.min(30, options?.clearanceMm ?? 0));
  const alignThinAxis = options?.alignThinAxis ?? true;

  const boxP = getPartWorldBox(part);
  const spanX = Math.max(1, boxP.maxX - boxP.minX);
  const spanY = Math.max(1, boxP.maxY - boxP.minY);
  const spanZ = Math.max(1, boxP.maxZ - boxP.minZ);
  const centerP: Record<AxisKey, number> = {
    x: (boxP.minX + boxP.maxX) / 2,
    y: (boxP.minY + boxP.maxY) / 2,
    z: (boxP.minZ + boxP.maxZ) / 2,
  };

  // Determine thinnest world axis (board/insulation thickness) vs the 2 primary span axes
  let thinAxis: AxisKey = 'z';
  if (spanX <= spanY && spanX <= spanZ) thinAxis = 'x';
  else if (spanY <= spanX && spanY <= spanZ) thinAxis = 'y';
  else thinAxis = 'z';

  const thinSpan = thinAxis === 'x' ? spanX : thinAxis === 'y' ? spanY : spanZ;
  const thinMin = thinAxis === 'x' ? boxP.minX : thinAxis === 'y' ? boxP.minY : boxP.minZ;
  const thinMax = thinAxis === 'x' ? boxP.maxX : thinAxis === 'y' ? boxP.maxY : boxP.maxZ;

  // Universal 2D CSG wall/frame cavity solver (works for arches, braces, gable roofs, windows, studs!)
  if (axesMode === 'auto') {
    const csgResult = findAndSolveNearestWallCavitiesCSG(
      part,
      allParts,
      boxP,
      centerP,
      thinAxis,
      thinSpan,
      clearance,
      alignThinAxis
    );
    if (csgResult) {
      return csgResult;
    }
  }

  const targetAxes: AxisKey[] =
    axesMode === 'x'
      ? ['x']
      : axesMode === 'y'
        ? ['y']
        : axesMode === 'z'
          ? ['z']
          : axesMode === 'all'
            ? ['x', 'y', 'z']
            : (['x', 'y', 'z'] as AxisKey[]).filter((a) => a !== thinAxis);

  const thinPlaneTol = Math.max(60, thinSpan * 0.9);
  const candidates: Array<{ part: FurniturePart; box: WorldBox }> = [];
  for (const other of allParts) {
    if (other.id === part.id || other.hidden) continue;
    const ob = getPartWorldBox(other);
    const oThin = getBoxSpan(ob, thinAxis);
    if (axesMode !== 'all') {
      if (oThin.max < thinMin - thinPlaneTol || oThin.min > thinMax + thinPlaneTol) {
        continue;
      }
    }
    candidates.push({ part: other, box: ob });
  }

  const nextMin: Record<AxisKey, number> = { x: boxP.minX, y: boxP.minY, z: boxP.minZ };
  const nextMax: Record<AxisKey, number> = { x: boxP.maxX, y: boxP.maxY, z: boxP.maxZ };
  const fittedAxes: AxisKey[] = [];
  const boundaryPartsUsed: Array<{ part: FurniturePart; box: WorldBox }> = [];

  for (const axis of targetAxes) {
    const cA = centerP[axis];
    const otherAxes = (['x', 'y', 'z'] as AxisKey[]).filter((a) => a !== axis);
    const crossAxis = otherAxes.find((a) => a !== thinAxis) ?? otherAxes[0];
    const cCross = centerP[crossAxis];

    let bestLow: number | null = null;
    let bestLowItem: { part: FurniturePart; box: WorldBox } | null = null;
    let bestHigh: number | null = null;
    let bestHighItem: { part: FurniturePart; box: WorldBox } | null = null;

    for (const cand of candidates) {
      const aSpan = getBoxSpan(cand.box, axis);
      const bSpan = getBoxSpan(cand.box, crossAxis);

      if (bSpan.max < cCross - 6 || bSpan.min > cCross + 6) continue;

      const thirdAxis = otherAxes.find((a) => a !== crossAxis)!;
      const tSpan = getBoxSpan(cand.box, thirdAxis);
      const pThird = getBoxSpan(boxP, thirdAxis);
      const thirdTol = thirdAxis === thinAxis ? thinPlaneTol : 6;
      if (tSpan.max < pThird.min - thirdTol || tSpan.min > pThird.max + thirdTol) continue;

      if (aSpan.max < cA - 2) {
        if (bestLow === null || aSpan.max > bestLow) {
          bestLow = aSpan.max;
          bestLowItem = cand;
        }
      }
      if (aSpan.min > cA + 2) {
        if (bestHigh === null || aSpan.min < bestHigh) {
          bestHigh = aSpan.min;
          bestHighItem = cand;
        }
      }
    }

    if (axis === 'y' && bestLow === null && bestHigh !== null && cA > 5) {
      bestLow = 0;
    }

    const room = options?.room;
    if (room?.enabled) {
      if (axis === 'x') {
        const roomMinX = -room.widthMm / 2;
        const roomMaxX = room.widthMm / 2;
        if (bestLow === null && bestHigh !== null && cA > roomMinX + 5 && cA - roomMinX <= 2200) {
          bestLow = roomMinX;
        }
        if (bestHigh === null && bestLow !== null && cA < roomMaxX - 5 && roomMaxX - cA <= 2200) {
          bestHigh = roomMaxX;
        }
      } else if (axis === 'y') {
        if (bestHigh === null && bestLow !== null && cA < room.heightMm - 5 && room.heightMm - cA <= 2200) {
          bestHigh = room.heightMm;
        }
      } else if (axis === 'z') {
        const roomMinZ = -room.depthMm / 2;
        const roomMaxZ = room.depthMm / 2;
        if (bestLow === null && bestHigh !== null && cA > roomMinZ + 5 && cA - roomMinZ <= 2200) {
          bestLow = roomMinZ;
        }
        if (bestHigh === null && bestLow !== null && cA < roomMaxZ - 5 && roomMaxZ - cA <= 2200) {
          bestHigh = roomMaxZ;
        }
      }
    }

    if (bestLow !== null && bestHigh !== null) {
      const lowTarget = bestLow + clearance;
      const highTarget = bestHigh - clearance;
      const newSize = highTarget - lowTarget;
      if (newSize >= 12) {
        nextMin[axis] = lowTarget;
        nextMax[axis] = highTarget;
        fittedAxes.push(axis);
        if (bestLowItem) boundaryPartsUsed.push(bestLowItem);
        if (bestHighItem) boundaryPartsUsed.push(bestHighItem);
      }
    }
  }

  if (fittedAxes.length === 0) {
    return {
      fitted: false,
      fittedAxes: [],
      message:
        'Nie wykryto otaczającej ramy ani sąsiednich ścianek — przesuń środek elementu w okolice luki i kliknij ponownie.',
    };
  }

  let alignedThinAxis: AxisKey | undefined;
  if (alignThinAxis && axesMode === 'auto' && boundaryPartsUsed.length >= 2) {
    let sumThinCenter = 0;
    let maxFrameThin = 0;
    let minFrameThin = Infinity;
    for (const bp of boundaryPartsUsed) {
      const sp = getBoxSpan(bp.box, thinAxis);
      sumThinCenter += sp.center;
      maxFrameThin = Math.max(maxFrameThin, sp.size);
      minFrameThin = Math.min(minFrameThin, sp.size);
    }
    if (maxFrameThin <= Math.max(thinSpan * 2.6 + 30, 140) && minFrameThin >= 10) {
      const avgCenter = sumThinCenter / boundaryPartsUsed.length;
      nextMin[thinAxis] = avgCenter - thinSpan / 2;
      nextMax[thinAxis] = avgCenter + thinSpan / 2;
      alignedThinAxis = thinAxis;
    }
  }

  const worldW = Math.max(10, Math.round(nextMax.x - nextMin.x));
  const worldH = Math.max(10, Math.round(nextMax.y - nextMin.y));
  const worldD = Math.max(10, Math.round(nextMax.z - nextMin.z));

  const nextPos: [number, number, number] = [
    Math.round(((nextMin.x + nextMax.x) / 2) * 10) / 10,
    Math.max(Math.round((worldH / 2) * 10) / 10, Math.round(((nextMin.y + nextMax.y) / 2) * 10) / 10),
    Math.round(((nextMin.z + nextMax.z) / 2) * 10) / 10,
  ];

  const dimMap = resolveLocalDimMapForRotation(part.rotation);
  const nextDims = {
    width: part.width,
    height: part.height,
    depth: part.depth,
  };
  if (fittedAxes.includes('x')) nextDims[dimMap.x] = worldW;
  if (fittedAxes.includes('y')) nextDims[dimMap.y] = worldH;
  if (fittedAxes.includes('z')) nextDims[dimMap.z] = worldD;

  const axisNames = fittedAxes.map((a) => a.toUpperCase()).join(' × ');
  return {
    fitted: true,
    fittedAxes,
    alignedThinAxis,
    newWorldSize: { width: worldW, height: worldH, depth: worldD },
    patch: {
      width: nextDims.width,
      height: nextDims.height,
      depth: nextDims.depth,
      position: nextPos,
    },
    message: `Dopasowano do luki (${axisNames}): ${worldW} × ${worldH} × ${worldD} mm${
      clearance > 0 ? ` (luz ${clearance} mm)` : ''
    }`,
  };
}

/**
 * Detects an arched doorway (`archBeam` + doorway jamb posts + optional bottom sill)
 * directly behind a vertical wall cladding board (e.g. OSB / plywood / facade panel fitted via
 * "Cała ściana") and computes an exact, bevel-compensated `PartCutout`:
 * - Hugs the EXACT inner faces of the doorway jamb posts & inner arch curve (0.0 mm flush)
 * - When a bottom sill (`podwalina`) exists across the doorway bottom, uses an interior cutout
 *   (`openEdge: 'none'`) starting at the sill top so the cladding covers the sill cleanly!
 * - When no bottom sill exists, opens cleanly to the bottom edge (`openEdge: 'bottom'`).
 */
export function detectWallArchOpeningForBoard(
  board: FurniturePart,
  allParts: FurniturePart[]
): { cutout: PartCutout; archName: string; coversBottomSill: boolean } | null {
  if (board.kind !== 'panel' && board.kind !== 'sloped' && board.kind !== 'door') return null;
  if (board.archBeam || board.connectorKind) return null;

  const boardBox = getPartWorldBox(board);
  const spanX = boardBox.maxX - boardBox.minX;
  const spanY = boardBox.maxY - boardBox.minY;
  const spanZ = boardBox.maxZ - boardBox.minZ;

  let thinAxis: AxisKey = 'z';
  if (spanX <= spanY && spanX <= spanZ) thinAxis = 'x';
  else if (spanY <= spanX && spanY <= spanZ) thinAxis = 'y';
  else thinAxis = 'z';

  if (thinAxis !== 'z' && thinAxis !== 'x') return null;
  const uAxis: AxisKey = thinAxis === 'z' ? 'x' : 'z';

  const boardThin = getBoxSpan(boardBox, thinAxis);
  const boardU = getBoxSpan(boardBox, uAxis);
  const boardCenterY = (boardBox.minY + boardBox.maxY) / 2;

  let bestMatch: { archPart: FurniturePart; archBox: WorldBox; gapThin: number } | null = null;
  for (const other of allParts) {
    if (other.id === board.id || other.hidden || !other.archBeam) continue;
    const ab = getPartWorldBox(other);
    const aThin = getBoxSpan(ab, thinAxis);
    const aU = getBoxSpan(ab, uAxis);

    // Arch must lie in parallel plane right behind/beside the cladding board
    if (aThin.size > Math.max(180, boardThin.size * 6)) continue;
    const gapThin = Math.max(0, aThin.min - boardThin.max, boardThin.min - aThin.max);
    if (gapThin > 95) continue;

    // Arch must sit within the board's face span
    if (aU.min < boardU.min - 12 || aU.max > boardU.max + 12) continue;
    if (ab.maxY > boardBox.maxY + 5 || ab.minY < boardBox.minY + 10) continue;

    if (!bestMatch || gapThin < bestMatch.gapThin) {
      bestMatch = { archPart: other, archBox: ab, gapThin };
    }
  }

  if (!bestMatch) return null;

  const { archPart, archBox } = bestMatch;
  const aU = getBoxSpan(archBox, uAxis);
  const aThin = getBoxSpan(archBox, thinAxis);
  const bw = archPart.archBeam!.beamWidthMm;
  const archRiseOuter = archBox.maxY - archBox.minY;

  const archInnerMinU = aU.min + bw;
  const archInnerMaxU = aU.max - bw;
  const innerRiseRaw = Math.max(20, archRiseOuter - bw);
  const innerCrownY = archBox.minY + innerRiseRaw;

  // Gather coplanar framing parts in the exact wall plane of the arch beam
  const wallPlaneTol = Math.max(45, aThin.size * 0.85);
  const wallParts: Array<{ part: FurniturePart; box: WorldBox }> = [];
  for (const other of allParts) {
    if (other.id === board.id || other.id === archPart.id || other.hidden) continue;
    if (other.kind === 'appliance' || other.connectorKind) continue;
    const ob = getPartWorldBox(other);
    const oThin = getBoxSpan(ob, thinAxis);
    if (oThin.size > Math.max(200, aThin.size * 2.2)) continue;
    if (Math.abs(oThin.center - aThin.center) > wallPlaneTol) continue;
    wallParts.push({ part: other, box: ob });
  }

  // Detect left & right vertical doorway jamb posts underneath the arch feet
  let leftJambInnerU: number | null = null;
  let rightJambInnerU: number | null = null;
  for (const wp of wallParts) {
    const cU = getBoxSpan(wp.box, uAxis);
    const cV = getBoxSpan(wp.box, 'y');
    if (cV.size < 45 || cV.size <= cU.size * 0.9) continue;
    if (cV.max < archBox.minY - 60 || cV.max > archBox.minY + 45) continue;

    if (cU.min <= aU.min + 45 && cU.max >= aU.min - 15 && cU.center < aU.center) {
      if (Math.abs(cU.max - archInnerMinU) <= 45) {
        if (leftJambInnerU === null || cU.max > leftJambInnerU) {
          leftJambInnerU = cU.max;
        }
      }
    }
    if (cU.max >= aU.max - 45 && cU.min <= aU.max + 15 && cU.center > aU.center) {
      if (Math.abs(cU.min - archInnerMaxU) <= 45) {
        if (rightJambInnerU === null || cU.min < rightJambInnerU) {
          rightJambInnerU = cU.min;
        }
      }
    }
  }

  // Exact inner doorway U bounds hugging BOTH the actual doorway jamb posts and the arch inner span
  const openMinU = leftJambInnerU !== null ? Math.max(archInnerMinU, leftJambInnerU) : archInnerMinU;
  const openMaxU = rightJambInnerU !== null ? Math.min(archInnerMaxU, rightJambInnerU) : archInnerMaxU;
  const openWidthRaw = openMaxU - openMinU;
  if (openWidthRaw < 40) return null;
  const openCenterU = (openMinU + openMaxU) / 2;

  // Detect horizontal bottom sill ("podwalina") OR floor platform ("podłoga") spanning beneath the doorway
  let sillTopY: number | null = null;
  for (const other of allParts) {
    if (other.id === board.id || other.id === archPart.id || other.hidden) continue;
    if (other.kind === 'appliance' || other.connectorKind) continue;
    const ob = getPartWorldBox(other);
    const oThin = getBoxSpan(ob, thinAxis);
    // Must overlap the wall plane behind the cladding board (works for both 50mm sill beam AND deep floor slab!)
    const overlapWithArch = Math.min(oThin.max, aThin.max) - Math.max(oThin.min, aThin.min);
    const gapToBoard = Math.max(0, oThin.min - boardThin.max, boardThin.min - oThin.max);
    if (overlapWithArch < 4 && gapToBoard > 60) continue;

    const cU = getBoxSpan(ob, uAxis);
    const cV = getBoxSpan(ob, 'y');
    if (cV.size >= cU.size * 0.65) continue; // must be horizontal element
    const overlapU = Math.min(cU.max, openMaxU) - Math.max(cU.min, openMinU);
    if (overlapU < openWidthRaw * 0.5) continue;
    if (cV.max > archBox.minY - 20) continue;
    if (cV.min > boardBox.minY + 45) continue;
    if (cV.max >= boardBox.minY + 12 && (sillTopY === null || cV.max > sillTopY)) {
      sillTopY = cV.max;
    }
  }

  // Compensate for ExtrudeGeometry bevel (up to 1.4 mm inward into cutout openings in geometry.ts)
  const boardMinDim = Math.min(board.width, board.height, board.depth);
  const bevelMm = Math.min(1.4, boardMinDim * 0.14);

  // If a bottom sill / floor slab exists and sits at least 12 mm above board bottom, cover it cleanly!
  const coversBottomSill = sillTopY !== null && sillTopY >= boardBox.minY + 12;
  const openBottomY = coversBottomSill ? sillTopY! : boardBox.minY;
  const openHeightRaw = innerCrownY - openBottomY;
  if (openHeightRaw < 40) return null;

  const widthMm = Math.round((openWidthRaw + bevelMm * 2) * 10) / 10;
  const archRiseMm = Math.round((innerRiseRaw + bevelMm) * 10) / 10;
  const heightMm = Math.round((openHeightRaw + (coversBottomSill ? bevelMm * 2 : bevelMm)) * 10) / 10;

  if (widthMm >= boardU.size - 8 || heightMm >= spanY - 8) {
    return null;
  }

  const openCenterY = coversBottomSill ? (openBottomY + innerCrownY) / 2 : boardCenterY;
  const yMm = coversBottomSill ? Math.round((openCenterY - boardCenterY) * 10) / 10 : 0;

  // Transform exact doorway center into board local face X coordinate
  const boardCenterX = (boardBox.minX + boardBox.maxX) / 2;
  const boardCenterZ = (boardBox.minZ + boardBox.maxZ) / 2;
  const doorwayWorldCenter = new THREE.Vector3(
    thinAxis === 'z' ? openCenterU : boardCenterX,
    boardCenterY,
    thinAxis === 'x' ? openCenterU : boardCenterZ
  );
  const invQuat = getPartQuaternion(board).invert();
  const localVec = doorwayWorldCenter
    .sub(new THREE.Vector3(board.position[0], board.position[1], board.position[2]))
    .applyQuaternion(invQuat);

  const isLocalXThin =
    board.kind === 'panel' && board.width < board.height && board.width < board.depth;
  const xMm = Math.round((isLocalXThin ? -localVec.z : localVec.x) * 10) / 10;

  return {
    archName: archPart.name,
    coversBottomSill,
    cutout: {
      id: `cut-arch-${Date.now().toString(36)}`,
      label: 'Wejście łukowe',
      shape: 'arch',
      openEdge: coversBottomSill ? 'none' : 'bottom',
      archStyle: archPart.archBeam!.style ?? 'semicircle',
      archRiseMm,
      widthMm,
      heightMm,
      xMm,
      yMm,
    },
  };
}

export interface DetectedInnerCavity {
  width: number;
  height: number;
  depth: number;
  position: [number, number, number];
  plane: 'xy' | 'zy' | 'xz';
  frameThicknessMm: number;
}

/**
 * Inspects 2+ selected parts (e.g. a timber wall frame or cabinet sides) and detects
 * the clean inner rectangular opening enclosed by them so the user can fill it with
 * any material (styrofoam, OSB, shelf, glass, mineral wool) in 1 click.
 */
export function detectInnerCavityOfParts(
  selectedParts: FurniturePart[]
): DetectedInnerCavity | null {
  const valid = selectedParts.filter((p) => !p.hidden && p.kind !== 'appliance');
  if (valid.length < 2) return null;

  const boxes = valid.map((p) => getPartWorldBox(p));
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (const b of boxes) {
    if (b.minX < minX) minX = b.minX;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxY > maxY) maxY = b.maxY;
    if (b.minZ < minZ) minZ = b.minZ;
    if (b.maxZ > maxZ) maxZ = b.maxZ;
  }

  const totalX = maxX - minX;
  const totalY = maxY - minY;
  const totalZ = maxZ - minZ;

  let plane: 'xy' | 'zy' | 'xz';
  let axisA: AxisKey;
  let axisB: AxisKey;
  let thinAxis: AxisKey;

  if (totalZ <= totalX && totalZ <= totalY) {
    plane = 'xy';
    axisA = 'x';
    axisB = 'y';
    thinAxis = 'z';
  } else if (totalX <= totalY && totalX <= totalZ) {
    plane = 'zy';
    axisA = 'z';
    axisB = 'y';
    thinAxis = 'x';
  } else {
    plane = 'xz';
    axisA = 'x';
    axisB = 'z';
    thinAxis = 'y';
  }

  const spanOf = (a: AxisKey): [number, number] =>
    a === 'x' ? [minX, maxX] : a === 'y' ? [minY, maxY] : [minZ, maxZ];
  const overallA = spanOf(axisA);
  const overallB = spanOf(axisB);
  const overallThin = spanOf(thinAxis);
  const frameThicknessMm = Math.max(10, Math.round(overallThin[1] - overallThin[0]));

  const cutsA = new Set<number>([overallA[0], overallA[1]]);
  const cutsB = new Set<number>([overallB[0], overallB[1]]);
  for (const b of boxes) {
    const sA = getBoxSpan(b, axisA);
    const sB = getBoxSpan(b, axisB);
    cutsA.add(Math.round(sA.min));
    cutsA.add(Math.round(sA.max));
    cutsB.add(Math.round(sB.min));
    cutsB.add(Math.round(sB.max));
  }

  const sortedA = Array.from(cutsA).sort((u, v) => u - v);
  const sortedB = Array.from(cutsB).sort((u, v) => u - v);
  const cols = sortedA.length - 1;
  const rows = sortedB.length - 1;
  if (cols < 1 || rows < 1) return null;

  const empty: boolean[][] = Array.from({ length: rows }, (_, r) => {
    const midB = (sortedB[r] + sortedB[r + 1]) / 2;
    return Array.from({ length: cols }, (_, c) => {
      const midA = (sortedA[c] + sortedA[c + 1]) / 2;
      if (sortedA[c + 1] - sortedA[c] < 10 || sortedB[r + 1] - sortedB[r] < 10) return false;
      for (const b of boxes) {
        const sA = getBoxSpan(b, axisA);
        const sB = getBoxSpan(b, axisB);
        if (midA > sA.min + 0.5 && midA < sA.max - 0.5 && midB > sB.min + 0.5 && midB < sB.max - 0.5) {
          return false;
        }
      }
      return true;
    });
  });

  let bestArea = 0;
  let bestRect: { a0: number; a1: number; b0: number; b1: number } | null = null;

  for (let r0 = 0; r0 < rows; r0++) {
    for (let c0 = 0; c0 < cols; c0++) {
      if (!empty[r0][c0]) continue;
      let maxC = cols;
      for (let r1 = r0; r1 < rows; r1++) {
        if (!empty[r1][c0]) break;
        let c1 = c0;
        while (c1 < maxC && empty[r1][c1]) c1++;
        maxC = c1;
        const w = sortedA[maxC] - sortedA[c0];
        const h = sortedB[r1 + 1] - sortedB[r0];
        const area = w * h;
        if (area > bestArea && w >= 40 && h >= 40) {
          bestArea = area;
          bestRect = {
            a0: sortedA[c0],
            a1: sortedA[maxC],
            b0: sortedB[r0],
            b1: sortedB[r1 + 1],
          };
        }
      }
    }
  }

  if (!bestRect) return null;

  const spanA = Math.round(bestRect.a1 - bestRect.a0);
  const spanB = Math.round(bestRect.b1 - bestRect.b0);
  const centerA = Math.round(((bestRect.a0 + bestRect.a1) / 2) * 10) / 10;
  const centerB = Math.round(((bestRect.b0 + bestRect.b1) / 2) * 10) / 10;
  const centerThin = Math.round(((overallThin[0] + overallThin[1]) / 2) * 10) / 10;

  if (plane === 'xy') {
    return {
      plane,
      width: spanA,
      height: spanB,
      depth: frameThicknessMm,
      position: [centerA, centerB, centerThin],
      frameThicknessMm,
    };
  }
  if (plane === 'zy') {
    return {
      plane,
      width: frameThicknessMm,
      height: spanB,
      depth: spanA,
      position: [centerThin, centerB, centerA],
      frameThicknessMm,
    };
  }
  return {
    plane,
    width: spanA,
    height: frameThicknessMm,
    depth: spanB,
    position: [centerA, centerThin, centerB],
    frameThicknessMm,
  };
}

export type TimberFramePresetKind = 'rect' | 'door_opening' | 'reinforced';

export interface TimberFrameAssemblyOptions {
  kind: TimberFramePresetKind;
  materialId: MaterialId;
  outerWidthMm: number;
  outerHeightMm: number;
  beamSectionMm: number;
  beamDepthMm?: number;
  orientation?: 'vertical' | 'horizontal';
  doorWidthMm?: number;
  doorHeightMm?: number;
  infillMaterialId?: MaterialId | null;
}

/**
 * Generates a clean, zero-collision, pre-grouped timber frame wall/floor assembly
 * (and optional perfectly fitted insulation/OSB infill panels inside every cavity).
 */
export function buildTimberFrameAssembly(
  opts: TimberFrameAssemblyOptions
): Omit<FurniturePart, 'id'>[] {
  const mat = opts.materialId;
  const t = Math.max(24, Math.min(160, Math.round(opts.beamSectionMm)));
  const d = Math.max(24, Math.min(200, Math.round(opts.beamDepthMm ?? opts.beamSectionMm)));
  const W = Math.max(t * 3 + 60, Math.round(opts.outerWidthMm));
  const H = Math.max(t * 3 + 60, Math.round(opts.outerHeightMm));
  const innerW = W - 2 * t;
  const innerH = H - 2 * t;
  const horizontal = opts.orientation === 'horizontal';
  const groupId = `grp_frame_${Date.now().toString(36)}`;

  const parts: Omit<FurniturePart, 'id'>[] = [];
  const pushBeam = (name: string, cx: number, cy: number, bw: number, bh: number) => {
    if (horizontal) {
      parts.push({
        name,
        kind: 'panel',
        materialId: mat,
        width: Math.round(bw),
        height: d,
        depth: Math.round(bh),
        position: [Math.round(cx), Math.round(d / 2), Math.round(-(cy - H / 2))],
        rotation: [0, 0, 0],
        groupId,
      });
    } else {
      parts.push({
        name,
        kind: 'panel',
        materialId: mat,
        width: Math.round(bw),
        height: Math.round(bh),
        depth: d,
        position: [Math.round(cx), Math.round(cy), 0],
        rotation: [0, 0, 0],
        groupId,
      });
    }
  };

  const pushInfill = (name: string, cx: number, cy: number, iw: number, ih: number) => {
    if (!opts.infillMaterialId || iw < 20 || ih < 20) return;
    if (horizontal) {
      parts.push({
        name,
        kind: 'panel',
        materialId: opts.infillMaterialId,
        width: Math.round(iw),
        height: d,
        depth: Math.round(ih),
        position: [Math.round(cx), Math.round(d / 2), Math.round(-(cy - H / 2))],
        rotation: [0, 0, 0],
        groupId,
      });
    } else {
      parts.push({
        name,
        kind: 'panel',
        materialId: opts.infillMaterialId,
        width: Math.round(iw),
        height: Math.round(ih),
        depth: d,
        position: [Math.round(cx), Math.round(cy), 0],
        rotation: [0, 0, 0],
        groupId,
      });
    }
  };

  pushBeam(`Słupek lewy (${t}×${d})`, -W / 2 + t / 2, H / 2, t, H);
  pushBeam(`Słupek prawy (${t}×${d})`, W / 2 - t / 2, H / 2, t, H);
  pushBeam(`Belka dolna (${t}×${d})`, 0, t / 2, innerW, t);
  pushBeam(`Belka górna (${t}×${d})`, 0, H - t / 2, innerW, t);

  if (opts.kind === 'rect') {
    pushInfill('Wypełnienie ramy', 0, H / 2, innerW, innerH);
  } else if (opts.kind === 'reinforced') {
    pushBeam(`Słupek środkowy (${t}×${d})`, 0, H / 2, t, innerH);
    const halfSpan = (innerW - t) / 2;
    pushInfill('Wypełnienie lewe', -(t / 2 + halfSpan / 2), H / 2, halfSpan, innerH);
    pushInfill('Wypełnienie prawe', t / 2 + halfSpan / 2, H / 2, halfSpan, innerH);
  } else if (opts.kind === 'door_opening') {
    const maxDoorW = Math.max(120, innerW - 2 * t - 40);
    const doorW = Math.min(maxDoorW, Math.max(120, Math.round(opts.doorWidthMm ?? Math.round(W * 0.36))));
    const maxDoorH = Math.max(160, innerH - t - 40);
    const doorH = Math.min(maxDoorH, Math.max(160, Math.round(opts.doorHeightMm ?? Math.round(H * 0.62))));

    const lintelCenterY = t + doorH + t / 2;
    pushBeam(`Nadproże otworu (${t}×${d})`, 0, lintelCenterY, innerW, t);

    const jambCenterY = t + doorH / 2;
    const leftJambX = -(doorW / 2 + t / 2);
    const rightJambX = doorW / 2 + t / 2;
    pushBeam(`Słupek otworu lewy (${t}×${d})`, leftJambX, jambCenterY, t, doorH);
    pushBeam(`Słupek otworu prawy (${t}×${d})`, rightJambX, jambCenterY, t, doorH);

    const topCavityH = H - t - (t + doorH + t);
    const topCavityY = t + doorH + t + topCavityH / 2;
    pushInfill('Wypełnienie górne', 0, topCavityY, innerW, topCavityH);

    const sideCavityW = (innerW - doorW - 2 * t) / 2;
    if (sideCavityW >= 24) {
      const leftCavityX = -innerW / 2 + sideCavityW / 2;
      const rightCavityX = innerW / 2 - sideCavityW / 2;
      pushInfill('Wypełnienie boczne L', leftCavityX, jambCenterY, sideCavityW, doorH);
      pushInfill('Wypełnienie boczne P', rightCavityX, jambCenterY, sideCavityW, doorH);
    }
  }

  return parts;
}

export interface FitToTargetResult {
  fitted: boolean;
  patch?: Partial<FurniturePart>;
  resolvedAxis?: AxisKey;
  resolvedSign?: 1 | -1;
  targetPartIds?: string[];
  targetLabel?: string;
  cavityAlternatives?: CavityAlternative[];
  message: string;
}

/**
 * Resolves the target part set when the user clicks a part in 3D or picks from a list:
 * - scope === 'part': strictly that single part
 * - scope === 'group': whole groupId if grouped, or auto-detected connected coplanar wall/frame
 */
export function resolveFitTargetParts(
  targetPartId: string,
  allParts: FurniturePart[],
  excludePartId: string,
  scope: FitTargetScope
): { parts: FurniturePart[]; label: string } {
  const anchor = allParts.find((p) => p.id === targetPartId && !p.hidden);
  if (!anchor) return { parts: [], label: '' };

  if (scope === 'part') {
    return { parts: [anchor], label: anchor.name };
  }

  if (anchor.groupId) {
    const members = allParts.filter(
      (p) => !p.hidden && p.id !== excludePartId && p.groupId === anchor.groupId
    );
    if (members.length > 0) {
      return {
        parts: members,
        label: members.length > 1 ? `Grupa (${members.length} elem.)` : anchor.name,
      };
    }
  }

  // Ungrouped anchor in 'group' scope: check if it belongs to a connected coplanar wall/frame
  const anchorBox = getPartWorldBox(anchor);
  const aSpanX = anchorBox.maxX - anchorBox.minX;
  const aSpanY = anchorBox.maxY - anchorBox.minY;
  const aSpanZ = anchorBox.maxZ - anchorBox.minZ;
  const candidateThinAxes: AxisKey[] = [];
  if (aSpanZ <= 120) candidateThinAxes.push('z');
  if (aSpanX <= 120) candidateThinAxes.push('x');
  if (aSpanY <= 120) candidateThinAxes.push('y');

  let bestCluster: FurniturePart[] = [anchor];
  for (const planeAxis of candidateThinAxes) {
    const aSpan = getBoxSpan(anchorBox, planeAxis);
    const samePlane = allParts.filter((p) => {
      if (p.hidden || p.id === excludePartId || p.kind === 'appliance') return false;
      const b = getPartWorldBox(p);
      const sp = getBoxSpan(b, planeAxis);
      return (
        Math.abs(sp.center - aSpan.center) <= Math.max(18, aSpan.size * 0.45) &&
        sp.size <= Math.max(aSpan.size * 1.6 + 15, 130)
      );
    });
    const visited = new Set<string>([anchor.id]);
    const queue: FurniturePart[] = [anchor];
    const boxCache = new Map<string, WorldBox>();
    for (const p of samePlane) boxCache.set(p.id, getPartWorldBox(p));

    while (queue.length > 0) {
      const curr = queue.shift()!;
      const cb = boxCache.get(curr.id) ?? getPartWorldBox(curr);
      for (const other of samePlane) {
        if (visited.has(other.id)) continue;
        const ob = boxCache.get(other.id)!;
        const gapX = Math.max(0, ob.minX - cb.maxX, cb.minX - ob.maxX);
        const gapY = Math.max(0, ob.minY - cb.maxY, cb.minY - ob.maxY);
        const gapZ = Math.max(0, ob.minZ - cb.maxZ, cb.minZ - ob.maxZ);
        if (gapX <= 12 && gapY <= 12 && gapZ <= 12) {
          visited.add(other.id);
          queue.push(other);
        }
      }
    }
    if (visited.size > bestCluster.length) {
      bestCluster = samePlane.filter((p) => visited.has(p.id));
    }
  }

  return {
    parts: bestCluster,
    label:
      bestCluster.length > 1
        ? `Ściana / rama (${bestCluster.length} elem.)`
        : anchor.name,
  };
}

function getCombinedWorldBox(parts: FurniturePart[]): WorldBox {
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;
  for (const p of parts) {
    const b = getPartWorldBox(p);
    if (b.minX < minX) minX = b.minX;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxY > maxY) maxY = b.maxY;
    if (b.minZ < minZ) minZ = b.minZ;
    if (b.maxZ > maxZ) maxZ = b.maxZ;
  }
  return { minX, maxX, minY, maxY, minZ, maxZ };
}

function resolveFaceAxisAndSign(
  targetBox: WorldBox,
  sourceBox: WorldBox,
  faceNormal?: [number, number, number],
  flipSide?: boolean
): { axis: AxisKey; sign: 1 | -1 } {
  let axis: AxisKey = 'z';
  let sign: 1 | -1 = 1;

  if (
    faceNormal &&
    (Math.abs(faceNormal[0]) > 0.1 ||
      Math.abs(faceNormal[1]) > 0.1 ||
      Math.abs(faceNormal[2]) > 0.1)
  ) {
    const ax = Math.abs(faceNormal[0]);
    const ay = Math.abs(faceNormal[1]);
    const az = Math.abs(faceNormal[2]);
    if (ax >= ay && ax >= az) {
      axis = 'x';
      sign = faceNormal[0] >= 0 ? 1 : -1;
    } else if (ay >= ax && ay >= az) {
      axis = 'y';
      sign = faceNormal[1] >= 0 ? 1 : -1;
    } else {
      axis = 'z';
      sign = faceNormal[2] >= 0 ? 1 : -1;
    }
  } else {
    // Pick the thinnest axis of the target wall/panel and orient toward the source part
    const sx = targetBox.maxX - targetBox.minX;
    const sy = targetBox.maxY - targetBox.minY;
    const sz = targetBox.maxZ - targetBox.minZ;
    if (sx <= sy && sx <= sz) axis = 'x';
    else if (sy <= sx && sy <= sz) axis = 'y';
    else axis = 'z';
    const srcC = getBoxSpan(sourceBox, axis).center;
    const tgtC = getBoxSpan(targetBox, axis).center;
    sign = srcC >= tgtC ? 1 : -1;
  }

  if (flipSide) sign = (sign === 1 ? -1 : 1) as 1 | -1;
  return { axis, sign };
}

function buildOrientedBoardDimsAndRot(
  part: FurniturePart,
  worldW: number,
  worldH: number,
  worldD: number,
  thinAxis: AxisKey
): { width: number; height: number; depth: number; rotation: [number, number, number] } {
  const rw = Math.max(4, Math.round(worldW));
  const rh = Math.max(4, Math.round(worldH));
  const rd = Math.max(4, Math.round(worldD));

  // Custom polygons & sloped boards are always extruded along local Z
  if (part.kind === 'custom' || part.kind === 'sloped') {
    if (thinAxis === 'x') {
      return { width: rd, height: rh, depth: rw, rotation: [0, 90, 0] };
    }
    if (thinAxis === 'y') {
      return { width: rw, height: rd, depth: rh, rotation: [90, 0, 0] };
    }
    return { width: rw, height: rh, depth: rd, rotation: [0, 0, 0] };
  }

  // Standard panels/doors/shelves/OSB/styrofoam handle X-thin, Y-thin, and Z-thin natively at [0,0,0]!
  return { width: rw, height: rh, depth: rd, rotation: [0, 0, 0] };
}

/**
 * Fits ANY selected part to ANY target part/group clicked in 3D or chosen from a list,
 * regardless of where the selected part currently sits on screen:
 * - 'surface_cover': matches the FULL outer surface of the target wall/frame and sits flush on the clicked face
 * - 'inner_cavity': detects the inner opening of the target frame/group and fits neatly inside it
 * - 'attach_only': keeps part dimensions and snaps it flush onto the clicked target face
 */
export function fitPartToTarget(
  partId: string,
  targetPartId: string,
  allParts: FurniturePart[],
  options: {
    mode: FitTargetMode;
    scope: FitTargetScope;
    faceNormal?: [number, number, number];
    flipSide?: boolean;
    clearanceMm?: number;
  }
): FitToTargetResult {
  const part = allParts.find((p) => p.id === partId);
  if (!part) {
    return { fitted: false, message: 'Nie znaleziono zaznaczonego elementu.' };
  }
  if (part.kind === 'appliance') {
    return { fitted: false, message: 'Urządzenia AGD mają stałe wymiary katalogowe.' };
  }

  const { parts: targetParts, label: targetLabel } = resolveFitTargetParts(
    targetPartId,
    allParts,
    partId,
    options.scope
  );
  if (targetParts.length === 0) {
    return { fitted: false, message: 'Nie znaleziono docelowego elementu ani grupy.' };
  }

  const clearance = Math.max(0, Math.min(30, options.clearanceMm ?? 0));
  const targetBox = getCombinedWorldBox(targetParts);
  const sourceBox = getPartWorldBox(part);
  const boardThickness = Math.max(3, Math.round(Math.min(part.width, part.height, part.depth)));

  if (options.mode === 'inner_cavity') {
    // 1. Universal 2D CSG Cavity Solver on the clicked target wall/frame plane!
    //    Automatically includes ALL coplanar framing elements (posts, beams, arches, braces,
    //    rafters) inside the target wall's bounding envelope — even if ungrouped!
    const tSpanX = targetBox.maxX - targetBox.minX;
    const tSpanY = targetBox.maxY - targetBox.minY;
    const tSpanZ = targetBox.maxZ - targetBox.minZ;
    let targetThinAxis: AxisKey = 'z';
    if (tSpanX <= tSpanY && tSpanX <= tSpanZ) targetThinAxis = 'x';
    else if (tSpanY <= tSpanX && tSpanY <= tSpanZ) targetThinAxis = 'y';
    else targetThinAxis = 'z';

    const targetThinSpan = getBoxSpan(targetBox, targetThinAxis);
    if (targetThinSpan.size <= 240) {
      const { uAxis, vAxis } = getWorldUVAxes(targetThinAxis);
      const tU = getBoxSpan(targetBox, uAxis);
      const tV = getBoxSpan(targetBox, vAxis);
      const coreCluster: Array<{ part: FurniturePart; box: WorldBox }> = [];
      for (const other of allParts) {
        if (other.id === part.id || other.hidden || other.kind === 'appliance' || other.connectorKind) {
          continue;
        }
        const ob = getPartWorldBox(other);
        const oThin = getBoxSpan(ob, targetThinAxis);
        if (oThin.size > Math.max(targetThinSpan.size * 2.2 + 30, 240)) continue;
        const overlapThin =
          Math.min(targetThinSpan.max, oThin.max) - Math.max(targetThinSpan.min, oThin.min);
        if (overlapThin < Math.min(4, oThin.size * 0.45)) continue;
        const oU = getBoxSpan(ob, uAxis);
        const oV = getBoxSpan(ob, vAxis);
        if (oU.max < tU.min - 80 || oU.min > tU.max + 80 || oV.max < tV.min - 80 || oV.min > tV.max + 80) {
          continue;
        }
        coreCluster.push({ part: other, box: ob });
      }

      const centerP: Record<AxisKey, number> = {
        x: (sourceBox.minX + sourceBox.maxX) / 2,
        y: (sourceBox.minY + sourceBox.maxY) / 2,
        z: (sourceBox.minZ + sourceBox.maxZ) / 2,
      };
      const csgSolved = solveWallCavitiesInPlaneCSG(
        part,
        sourceBox,
        centerP,
        targetThinAxis,
        boardThickness,
        coreCluster,
        targetThinSpan.center,
        targetThinSpan.size,
        clearance,
        true
      );
      if (csgSolved && csgSolved.fitted && csgSolved.patch) {
        return {
          fitted: true,
          resolvedAxis: targetThinAxis,
          resolvedSign: 1,
          targetPartIds: targetParts.map((p) => p.id),
          targetLabel,
          patch: csgSolved.patch,
          cavityAlternatives: csgSolved.cavityAlternatives,
          message: csgSolved.message,
        };
      }
    }

    const cavity = detectInnerCavityOfParts(targetParts);
    if (cavity) {
      const thinAxis: AxisKey =
        cavity.plane === 'xy' ? 'z' : cavity.plane === 'zy' ? 'x' : 'y';
      const innerThickness = Math.min(boardThickness, cavity.frameThicknessMm);
      const worldW =
        thinAxis === 'x'
          ? innerThickness
          : Math.max(12, cavity.width - clearance * 2);
      const worldH =
        thinAxis === 'y'
          ? innerThickness
          : Math.max(12, cavity.height - clearance * 2);
      const worldD =
        thinAxis === 'z'
          ? innerThickness
          : Math.max(12, cavity.depth - clearance * 2);

      const oriented = buildOrientedBoardDimsAndRot(part, worldW, worldH, worldD, thinAxis);
      const pos: [number, number, number] = [
        cavity.position[0],
        Math.max(Math.round((worldH / 2) * 10) / 10, cavity.position[1]),
        cavity.position[2],
      ];

      return {
        fitted: true,
        resolvedAxis: thinAxis,
        resolvedSign: 1,
        targetPartIds: targetParts.map((p) => p.id),
        targetLabel,
        patch: {
          width: oriented.width,
          height: oriented.height,
          depth: oriented.depth,
          rotation: oriented.rotation,
          position: pos,
          customPolygon: undefined,
          customHoles: undefined,
          archBeam: undefined,
          cutouts: undefined,
        },
        message: `Wpasowano wewnątrz „${targetLabel}”: ${worldW} × ${worldH} × ${worldD} mm`,
      };
    }

    // Fallback: if no enclosed cavity was detected on a single part, try surrounding space near target
    const res = fitPartToSurroundingSpace(partId, allParts, {
      axes: 'auto',
      clearanceMm: clearance,
    });
    if (res.fitted && res.patch) {
      return {
        fitted: true,
        patch: res.patch,
        targetPartIds: targetParts.map((p) => p.id),
        targetLabel,
        cavityAlternatives: res.cavityAlternatives,
        message: res.message,
      };
    }
    return {
      fitted: false,
      message: `Cel „${targetLabel}” nie ma zamkniętej luki wewnętrznej — użyj trybu „Cała powierzchnia” lub zaznacz całą ramę.`,
    };
  }

  const { axis, sign } = resolveFaceAxisAndSign(
    targetBox,
    sourceBox,
    options.faceNormal,
    options.flipSide
  );

  if (options.mode === 'surface_cover') {
    const envelope = resolveSmartSurfaceCoverEnvelope(
      part,
      targetParts,
      targetBox,
      allParts,
      axis,
      sign,
      boardThickness,
      clearance
    );

    const { uAxis, vAxis } = getWorldUVAxes(axis);
    const uSpan = Math.max(12, Math.round((envelope.uMax - envelope.uMin) * 10) / 10);
    const vSpan = Math.max(12, Math.round((envelope.vMax - envelope.vMin) * 10) / 10);
    const uCenter = (envelope.uMin + envelope.uMax) / 2;
    const vCenter = (envelope.vMin + envelope.vMax) / 2;
    const axCenter =
      sign === 1
        ? envelope.planePos + boardThickness / 2
        : envelope.planePos - boardThickness / 2;

    const spanByAxis: Record<AxisKey, number> = {
      x: axis === 'x' ? boardThickness : uAxis === 'x' ? uSpan : vSpan,
      y: axis === 'y' ? boardThickness : uAxis === 'y' ? uSpan : vSpan,
      z: axis === 'z' ? boardThickness : uAxis === 'z' ? uSpan : vSpan,
    };
    const centerByAxis: Record<AxisKey, number> = {
      x: axis === 'x' ? axCenter : uAxis === 'x' ? uCenter : vCenter,
      y: axis === 'y' ? axCenter : uAxis === 'y' ? uCenter : vCenter,
      z: axis === 'z' ? axCenter : uAxis === 'z' ? uCenter : vCenter,
    };

    const worldW = Math.max(4, Math.round(spanByAxis.x));
    const worldH = Math.max(4, Math.round(spanByAxis.y));
    const worldD = Math.max(4, Math.round(spanByAxis.z));

    const px = Math.round(centerByAxis.x * 10) / 10;
    const py = Math.round(Math.max(worldH / 2, centerByAxis.y) * 10) / 10;
    const pz = Math.round(centerByAxis.z * 10) / 10;

    const oriented = buildOrientedBoardDimsAndRot(part, worldW, worldH, worldD, axis);

    // Preserve existing cutouts in world space AND auto-re-sync arched doorway cutouts!
    let nextCutouts = part.cutouts;
    let archResynced = false;
    if (part.cutouts && part.cutouts.length > 0) {
      const prevSpanX = sourceBox.maxX - sourceBox.minX;
      const prevSpanY = sourceBox.maxY - sourceBox.minY;
      const prevSpanZ = sourceBox.maxZ - sourceBox.minZ;
      const prevThinAxis: AxisKey =
        prevSpanX <= prevSpanY && prevSpanX <= prevSpanZ
          ? 'x'
          : prevSpanY <= prevSpanX && prevSpanY <= prevSpanZ
            ? 'y'
            : 'z';

      const prevCenterU = getBoxSpan(sourceBox, uAxis).center;
      const prevCenterV = getBoxSpan(sourceBox, vAxis).center;
      const newCenterU = uAxis === 'x' ? px : uAxis === 'y' ? py : pz;
      const newCenterV = vAxis === 'x' ? px : vAxis === 'y' ? py : pz;
      const deltaU = prevThinAxis === axis ? newCenterU - prevCenterU : 0;
      const deltaV = prevThinAxis === axis ? newCenterV - prevCenterV : 0;

      const isLocalXThin =
        part.kind === 'panel' && oriented.width < oriented.height && oriented.width < oriented.depth;
      const deltaFaceX = isLocalXThin ? -deltaU : deltaU;

      const shiftedNonArch = part.cutouts
        .filter((c) => c.shape !== 'arch')
        .map((c) => ({
          ...c,
          xMm: Math.round((c.xMm - deltaFaceX) * 10) / 10,
          yMm: Math.round((c.yMm - deltaV) * 10) / 10,
        }));

      const existingArchCutouts = part.cutouts.filter((c) => c.shape === 'arch');
      if (existingArchCutouts.length > 0) {
        const fittedCandidate: FurniturePart = {
          ...part,
          width: oriented.width,
          height: oriented.height,
          depth: oriented.depth,
          rotation: oriented.rotation,
          position: [px, py, pz],
        };
        const reDetected = detectWallArchOpeningForBoard(fittedCandidate, allParts);
        if (reDetected) {
          nextCutouts = [...shiftedNonArch, reDetected.cutout];
          archResynced = true;
        } else {
          nextCutouts = [
            ...shiftedNonArch,
            ...existingArchCutouts.map((c) => ({
              ...c,
              xMm: Math.round((c.xMm - deltaFaceX) * 10) / 10,
              yMm: Math.round((c.yMm - deltaV) * 10) / 10,
            })),
          ];
        }
      } else if (deltaFaceX !== 0 || deltaV !== 0) {
        nextCutouts = shiftedNonArch;
      }
    }

    const sideName =
      axis === 'z'
        ? sign === 1
          ? 'przód'
          : 'tył'
        : axis === 'x'
          ? sign === 1
            ? 'prawa strona'
            : 'lewa strona'
          : sign === 1
            ? 'góra'
            : 'spód';

    const notes: string[] = [];
    if (envelope.wrappedExtraMm > 0) {
      notes.push(`zakładka narożna +${Math.round(envelope.wrappedExtraMm)} mm`);
    }
    if (envelope.trimmedByMm > 0) {
      notes.push(`przycięto styk -${Math.round(envelope.trimmedByMm)} mm`);
    }
    if (envelope.stackedLayer) {
      notes.push('warstwa zewnętrzna');
    }
    if (archResynced) {
      notes.push('dopasowano łuk i podwalinę');
    }

    return {
      fitted: true,
      resolvedAxis: axis,
      resolvedSign: sign,
      targetPartIds: targetParts.map((p) => p.id),
      targetLabel,
      patch: {
        width: oriented.width,
        height: oriented.height,
        depth: oriented.depth,
        rotation: oriented.rotation,
        position: [px, py, pz],
        ...(nextCutouts !== part.cutouts ? { cutouts: nextCutouts } : {}),
      },
      message: `Dopasowano do „${targetLabel}” (${sideName}): ${worldW} × ${worldH} × ${worldD} mm${
        notes.length > 0 ? ` · ${notes.join(', ')}` : ''
      }`,
    };
  }

  // 'attach_only': keep size, orient flat panel parallel to clicked face, and snap flush to surface
  const sDims = [
    sourceBox.maxX - sourceBox.minX,
    sourceBox.maxY - sourceBox.minY,
    sourceBox.maxZ - sourceBox.minZ,
  ].sort((a, b) => a - b);
  const isFlatPanel = sDims[0] <= sDims[1] * 0.45;
  let nextW = Math.round(sourceBox.maxX - sourceBox.minX);
  let nextH = Math.round(sourceBox.maxY - sourceBox.minY);
  let nextD = Math.round(sourceBox.maxZ - sourceBox.minZ);
  let nextRot: [number, number, number] = [...part.rotation];

  if (isFlatPanel) {
    const major = Math.round(sDims[2]);
    const mid = Math.round(sDims[1]);
    const thin = Math.round(sDims[0]);
    if (axis === 'x') {
      nextW = thin;
      nextH = targetBox.maxY - targetBox.minY >= targetBox.maxZ - targetBox.minZ ? major : mid;
      nextD = nextH === major ? mid : major;
    } else if (axis === 'y') {
      nextH = thin;
      nextW = targetBox.maxX - targetBox.minX >= targetBox.maxZ - targetBox.minZ ? major : mid;
      nextD = nextW === major ? mid : major;
    } else {
      nextD = thin;
      nextW = targetBox.maxX - targetBox.minX >= targetBox.maxY - targetBox.minY ? major : mid;
      nextH = nextW === major ? mid : major;
    }
    const oriented = buildOrientedBoardDimsAndRot(part, nextW, nextH, nextD, axis);
    nextW = oriented.width;
    nextH = oriented.height;
    nextD = oriented.depth;
    nextRot = oriented.rotation;
  }

  const worldW = axis === 'x' && isFlatPanel ? sDims[0] : sourceBox.maxX - sourceBox.minX;
  const worldH = axis === 'y' && isFlatPanel ? sDims[0] : sourceBox.maxY - sourceBox.minY;
  const worldD = axis === 'z' && isFlatPanel ? sDims[0] : sourceBox.maxZ - sourceBox.minZ;

  let px = (targetBox.minX + targetBox.maxX) / 2;
  let py = (targetBox.minY + targetBox.maxY) / 2;
  let pz = (targetBox.minZ + targetBox.maxZ) / 2;

  if (axis === 'x') {
    px = sign === 1 ? targetBox.maxX + worldW / 2 : targetBox.minX - worldW / 2;
  } else if (axis === 'y') {
    py = sign === 1 ? targetBox.maxY + worldH / 2 : targetBox.minY - worldH / 2;
  } else {
    pz = sign === 1 ? targetBox.maxZ + worldD / 2 : targetBox.minZ - worldD / 2;
  }
  py = Math.max(worldH / 2, py);

  return {
    fitted: true,
    resolvedAxis: axis,
    resolvedSign: sign,
    targetPartIds: targetParts.map((p) => p.id),
    targetLabel,
    patch: {
      width: nextW,
      height: nextH,
      depth: nextD,
      rotation: nextRot,
      position: [
        Math.round(px * 10) / 10,
        Math.round(py * 10) / 10,
        Math.round(pz * 10) / 10,
      ],
    },
    message: `Przyklejono do powierzchni „${targetLabel}” (bez zmiany rozmiaru).`,
  };
}

/**
 * Commercial-CAD Surface Cover Envelope Solver:
 * Computes the intelligent exterior/interior panel envelope on face `(axis, sign)` of a target
 * wall or frame, handling:
 * 1. Multi-layer coplanar stacking (never Z-fights inside an existing outer panel on the same face)
 * 2. Iterative corner lap-joint wrapping (automatically extends over perpendicular side panels,
 *    corner posts, multi-layer insulation+cladding, and flush floor/ceiling edges!)
 * 3. Anti-collision butt-trimming (if a perpendicular corner panel ALREADY wraps across our slab,
 *    trims cleanly to its inner face with 0.0 mm collision and 0.0 mm gap)
 */
function resolveSmartSurfaceCoverEnvelope(
  part: FurniturePart,
  targetParts: FurniturePart[],
  targetBox: WorldBox,
  allParts: FurniturePart[],
  axis: AxisKey,
  sign: 1 | -1,
  boardThickness: number,
  clearance: number
): {
  uMin: number;
  uMax: number;
  vMin: number;
  vMax: number;
  planePos: number;
  wrappedExtraMm: number;
  trimmedByMm: number;
  stackedLayer: boolean;
} {
  const { uAxis, vAxis } = getWorldUVAxes(axis);
  const targetIdSet = new Set(targetParts.map((p) => p.id));

  const isAxisAligned = (p: FurniturePart): boolean => {
    for (let i = 0; i < 3; i++) {
      const deg = ((p.rotation[i] % 90) + 90) % 90;
      if (deg > 3 && deg < 87) return false;
    }
    return true;
  };

  const buildWorldBoxFromLocal = (
    axMin: number,
    axMax: number,
    cUMin: number,
    cUMax: number,
    cVMin: number,
    cVMax: number
  ): WorldBox => {
    const mins: Record<AxisKey, number> = { x: 0, y: 0, z: 0 };
    const maxs: Record<AxisKey, number> = { x: 0, y: 0, z: 0 };
    mins[axis] = axMin;
    maxs[axis] = axMax;
    mins[uAxis] = cUMin;
    maxs[uAxis] = cUMax;
    mins[vAxis] = cVMin;
    maxs[vAxis] = cVMax;
    return {
      minX: mins.x,
      maxX: maxs.x,
      minY: mins.y,
      maxY: maxs.y,
      minZ: mins.z,
      maxZ: maxs.z,
    };
  };

  const sceneOthers: Array<{ part: FurniturePart; box: WorldBox; aligned: boolean }> = [];
  for (const other of allParts) {
    if (
      other.id === part.id ||
      other.hidden ||
      other.kind === 'appliance' ||
      other.connectorKind
    ) {
      continue;
    }
    sceneOthers.push({
      part: other,
      box: getPartWorldBox(other),
      aligned: isAxisAligned(other),
    });
  }

  const collidesAny = (cand: WorldBox, tolMm = 1.5): boolean => {
    for (const ob of sceneOthers) {
      const ox = Math.min(cand.maxX, ob.box.maxX) - Math.max(cand.minX, ob.box.minX);
      if (ox <= tolMm) continue;
      const oy = Math.min(cand.maxY, ob.box.maxY) - Math.max(cand.minY, ob.box.minY);
      if (oy <= tolMm) continue;
      const oz = Math.min(cand.maxZ, ob.box.maxZ) - Math.max(cand.minZ, ob.box.minZ);
      if (oz <= tolMm) continue;
      return true;
    }
    return false;
  };

  let planePos = sign === 1 ? getBoxSpan(targetBox, axis).max : getBoxSpan(targetBox, axis).min;
  let uMin = getBoxSpan(targetBox, uAxis).min;
  let uMax = getBoxSpan(targetBox, uAxis).max;
  let vMin = getBoxSpan(targetBox, vAxis).min;
  let vMax = getBoxSpan(targetBox, vAxis).max;

  // Step A: Multi-layer coplanar stacking (avoid colliding inside an existing outer panel on this face)
  let stackedLayer = false;
  for (let pass = 0; pass < 3; pass++) {
    let advanced = false;
    const slabMin = sign === 1 ? planePos : planePos - boardThickness;
    const slabMax = sign === 1 ? planePos + boardThickness : planePos;
    const faceArea = Math.max(1, (uMax - uMin) * (vMax - vMin));

    for (const ob of sceneOthers) {
      if (targetIdSet.has(ob.part.id) || !ob.aligned) continue;
      const oAx = getBoxSpan(ob.box, axis);
      if (oAx.size > 120) continue;
      const axOv = Math.min(slabMax, oAx.max) - Math.max(slabMin, oAx.min);
      if (axOv < Math.min(4, boardThickness * 0.35, oAx.size * 0.35)) continue;

      const oU = getBoxSpan(ob.box, uAxis);
      const oV = getBoxSpan(ob.box, vAxis);
      const ovU = Math.max(0, Math.min(uMax, oU.max) - Math.max(uMin, oU.min));
      const ovV = Math.max(0, Math.min(vMax, oV.max) - Math.max(vMin, oV.min));
      if (ovU * ovV >= faceArea * 0.52) {
        const nextPlane = sign === 1 ? oAx.max : oAx.min;
        if ((sign === 1 && nextPlane > planePos + 0.5) || (sign === -1 && nextPlane < planePos - 0.5)) {
          planePos = nextPlane;
          stackedLayer = true;
          advanced = true;
        }
      }
    }
    if (!advanced) break;
  }

  const slabMin = sign === 1 ? planePos : planePos - boardThickness;
  const slabMax = sign === 1 ? planePos + boardThickness : planePos;

  // Step B: Iterative corner lap-joint extension (wraps perpendicular side panels, corner posts,
  // multi-layer insulation + siding, and flush floor/ceiling edges!)
  let wrappedExtraMm = 0;
  const flushBehindPlane = (oAx: { min: number; max: number }): boolean =>
    sign === 1
      ? oAx.max >= planePos - 14 && oAx.max <= planePos + 3.5
      : oAx.min <= planePos + 14 && oAx.min >= planePos - 3.5;

  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    const currUSpan = Math.max(10, uMax - uMin);
    const currVSpan = Math.max(10, vMax - vMin);

    for (const ob of sceneOthers) {
      if (!ob.aligned) continue;
      const oAx = getBoxSpan(ob.box, axis);
      if (!flushBehindPlane(oAx)) continue;

      const oU = getBoxSpan(ob.box, uAxis);
      const oV = getBoxSpan(ob.box, vAxis);
      const vOv = Math.min(vMax, oV.max) - Math.max(vMin, oV.min);
      const uOv = Math.min(uMax, oU.max) - Math.max(uMin, oU.min);

      // +U lateral corner wrap (right side cladding / corner post)
      if (
        oU.size >= 4 &&
        oU.size <= 145 &&
        (oU.size <= oAx.size * 0.75 || oU.size <= 120) &&
        oU.min >= uMax - 8 &&
        oU.min <= uMax + 8 &&
        oU.max > uMax + 1.5 &&
        vOv >= Math.min(oV.size, currVSpan) * 0.55
      ) {
        const extBox = buildWorldBoxFromLocal(
          slabMin + 1,
          slabMax - 1,
          uMax + 1,
          oU.max - 0.5,
          vMin + 1,
          vMax - 1
        );
        if (!collidesAny(extBox)) {
          wrappedExtraMm += oU.max - uMax;
          uMax = oU.max;
          changed = true;
        }
      }

      // -U lateral corner wrap (left side cladding / corner post)
      if (
        oU.size >= 4 &&
        oU.size <= 145 &&
        (oU.size <= oAx.size * 0.75 || oU.size <= 120) &&
        oU.max <= uMin + 8 &&
        oU.max >= uMin - 8 &&
        oU.min < uMin - 1.5 &&
        vOv >= Math.min(oV.size, currVSpan) * 0.55
      ) {
        const extBox = buildWorldBoxFromLocal(
          slabMin + 1,
          slabMax - 1,
          oU.min + 0.5,
          uMin - 1,
          vMin + 1,
          vMax - 1
        );
        if (!collidesAny(extBox)) {
          wrappedExtraMm += uMin - oU.min;
          uMin = oU.min;
          changed = true;
        }
      }

      // +V perimeter wrap (e.g. horizontal ceiling/lid board flush behind wall)
      if (
        oV.size >= 4 &&
        oV.size <= 120 &&
        (oV.size <= oAx.size * 0.75 || oV.size <= 90) &&
        oV.min >= vMax - 8 &&
        oV.min <= vMax + 8 &&
        oV.max > vMax + 1.5 &&
        uOv >= Math.min(oU.size, currUSpan) * 0.55
      ) {
        const extBox = buildWorldBoxFromLocal(
          slabMin + 1,
          slabMax - 1,
          uMin + 1,
          uMax - 1,
          vMax + 1,
          oV.max - 0.5
        );
        if (!collidesAny(extBox)) {
          wrappedExtraMm += oV.max - vMax;
          vMax = oV.max;
          changed = true;
        }
      }

      // -V perimeter wrap (e.g. horizontal bottom floor board flush behind wall, clamped >= 0 on Y)
      if (
        oV.size >= 4 &&
        oV.size <= 120 &&
        (oV.size <= oAx.size * 0.75 || oV.size <= 90) &&
        oV.max <= vMin + 8 &&
        oV.max >= vMin - 8 &&
        oV.min < vMin - 1.5 &&
        uOv >= Math.min(oU.size, currUSpan) * 0.55
      ) {
        const targetVMin = vAxis === 'y' ? Math.max(0, oV.min) : oV.min;
        if (targetVMin < vMin - 1.5) {
          const extBox = buildWorldBoxFromLocal(
            slabMin + 1,
            slabMax - 1,
            uMin + 1,
            uMax - 1,
            targetVMin + 0.5,
            vMin - 1
          );
          if (!collidesAny(extBox)) {
            wrappedExtraMm += vMin - targetVMin;
            vMin = targetVMin;
            changed = true;
          }
        }
      }
    }

    if (!changed) break;
  }

  // Step C: Anti-collision butt-trim against already-wrapped perpendicular panels intersecting our slab
  let trimmedByMm = 0;
  for (const ob of sceneOthers) {
    if (!ob.aligned) continue;
    const oAx = getBoxSpan(ob.box, axis);
    const axOv = Math.min(slabMax, oAx.max) - Math.max(slabMin, oAx.min);
    if (axOv < 2) continue;

    const oU = getBoxSpan(ob.box, uAxis);
    const oV = getBoxSpan(ob.box, vAxis);
    const vOv = Math.min(vMax, oV.max) - Math.max(vMin, oV.min);
    const uOv = Math.min(uMax, oU.max) - Math.max(uMin, oU.min);

    if (oU.size <= 145 && vOv >= Math.min(oV.size, vMax - vMin) * 0.55) {
      // Intrudes from +U corner
      if (oU.min < uMax - 1.5 && oU.min > uMin + 40 && oU.max >= uMax - 4) {
        trimmedByMm += uMax - oU.min;
        uMax = oU.min;
      }
      // Intrudes from -U corner
      if (oU.max > uMin + 1.5 && oU.max < uMax - 40 && oU.min <= uMin + 4) {
        trimmedByMm += oU.max - uMin;
        uMin = oU.max;
      }
    }

    if (oV.size <= 120 && uOv >= Math.min(oU.size, uMax - uMin) * 0.55) {
      if (oV.min < vMax - 1.5 && oV.min > vMin + 40 && oV.max >= vMax - 4) {
        trimmedByMm += vMax - oV.min;
        vMax = oV.min;
      }
      if (oV.max > vMin + 1.5 && oV.max < vMax - 40 && oV.min <= vMin + 4) {
        trimmedByMm += oV.max - vMin;
        vMin = oV.max;
      }
    }
  }

  if (clearance > 0) {
    if (uMax - uMin > clearance * 2 + 12) {
      uMin += clearance;
      uMax -= clearance;
    }
    if (vMax - vMin > clearance * 2 + 12) {
      vMin += clearance;
      vMax -= clearance;
    }
  }

  return {
    uMin,
    uMax,
    vMin,
    vMax,
    planePos,
    wrappedExtraMm,
    trimmedByMm,
    stackedLayer,
  };
}

/**
 * 1-click "Cała powierzchnia (obok)": finds the closest wall/frame/part adjacent to the
 * selected board (strongly preferring parallel wall frames overlapping our board's footprint so
 * re-fitting NEVER jumps onto a touching perpendicular side panel!) and covers its full outer
 * face flush with intelligent corner lap-joint wrapping and zero collision.
 */
export function fitPartToAdjacentSurface(
  partId: string,
  allParts: FurniturePart[],
  clearanceMm = 0
): FitToTargetResult {
  const part = allParts.find((p) => p.id === partId);
  if (!part) return { fitted: false, message: 'Nie znaleziono elementu.' };

  const pBox = getPartWorldBox(part);
  const pCenter = [
    (pBox.minX + pBox.maxX) / 2,
    (pBox.minY + pBox.maxY) / 2,
    (pBox.minZ + pBox.maxZ) / 2,
  ];
  const pSpanX = pBox.maxX - pBox.minX;
  const pSpanY = pBox.maxY - pBox.minY;
  const pSpanZ = pBox.maxZ - pBox.minZ;
  const thinAxis: AxisKey =
    pSpanX <= pSpanY && pSpanX <= pSpanZ ? 'x' : pSpanY <= pSpanX && pSpanY <= pSpanZ ? 'y' : 'z';
  const { uAxis, vAxis } = getWorldUVAxes(thinAxis);
  const pThin = getBoxSpan(pBox, thinAxis);
  const pU = getBoxSpan(pBox, uAxis);
  const pV = getBoxSpan(pBox, vAxis);

  let bestTarget: FurniturePart | null = null;
  let bestScore = Infinity;

  for (const other of allParts) {
    if (other.id === partId || other.hidden || other.kind === 'appliance' || other.connectorKind) {
      continue;
    }
    const ob = getPartWorldBox(other);
    const gapX = Math.max(0, ob.minX - pBox.maxX, pBox.minX - ob.maxX);
    const gapY = Math.max(0, ob.minY - pBox.maxY, pBox.minY - ob.maxY);
    const gapZ = Math.max(0, ob.minZ - pBox.maxZ, pBox.minZ - ob.maxZ);
    const dist = Math.hypot(gapX, gapY, gapZ);
    const oCenter = [(ob.minX + ob.maxX) / 2, (ob.minY + ob.maxY) / 2, (ob.minZ + ob.maxZ) / 2];
    const centerDist = Math.hypot(
      oCenter[0] - pCenter[0],
      oCenter[1] - pCenter[1],
      oCenter[2] - pCenter[2]
    );

    // Strongly prefer parts directly behind/in front of our board's face (overlapping U×V)
    // and penalize perpendicular side panels sitting off to the edge!
    const oThin = getBoxSpan(ob, thinAxis);
    const oU = getBoxSpan(ob, uAxis);
    const oV = getBoxSpan(ob, vAxis);
    const ovU = Math.max(0, Math.min(pU.max, oU.max) - Math.max(pU.min, oU.min));
    const ovV = Math.max(0, Math.min(pV.max, oV.max) - Math.max(pV.min, oV.min));
    const hasFaceOverlap = ovU > 8 && ovV > 8;
    const isPerpSideCladding =
      !hasFaceOverlap && oU.size <= 65 && oThin.size > Math.max(120, oU.size * 2.5);

    let score = dist * 3 + centerDist * 0.25;
    if (hasFaceOverlap) {
      // Bonus for sitting right behind our board's broad face
      const gapNormal = Math.max(0, oThin.min - pThin.max, pThin.min - oThin.max);
      score = gapNormal * 2.5 + centerDist * 0.12 - 180;
    } else if (isPerpSideCladding) {
      score += 450;
    }

    if (score < bestScore) {
      bestScore = score;
      bestTarget = other;
    }
  }

  if (!bestTarget) {
    return {
      fitted: false,
      message: 'Brak innych elementów na scenie — dodaj najpierw ścianę lub ramę.',
    };
  }

  const { parts: targetParts } = resolveFitTargetParts(bestTarget.id, allParts, partId, 'group');
  const tBox = getCombinedWorldBox(targetParts.length > 0 ? targetParts : [bestTarget]);
  const srcC = getBoxSpan(pBox, thinAxis).center;
  const tgtC = getBoxSpan(tBox, thinAxis).center;
  const sign: 1 | -1 = srcC >= tgtC ? 1 : -1;
  const normal: [number, number, number] =
    thinAxis === 'x' ? [sign, 0, 0] : thinAxis === 'y' ? [0, sign, 0] : [0, 0, sign];

  return fitPartToTarget(partId, bestTarget.id, allParts, {
    mode: 'surface_cover',
    scope: 'group',
    faceNormal: normal,
    clearanceMm,
  });
}

/**
 * Mirrors an entire selection or grouped wall/cabinet across the X or Z axis,
 * flipping positions, rotations, sloped corners, custom polygons, cutouts, hinge/handle sides,
 * and cloning/mirroring all attached fasteners!
 */
export function mirrorPartsGroup(
  partIds: string[],
  allParts: FurniturePart[],
  allFasteners: Fastener[],
  axis: 'x' | 'z',
  asDuplicate: boolean
): {
  parts: FurniturePart[];
  fasteners: Fastener[];
  selectedIds: string[];
  message: string;
} {
  const idSet = new Set(partIds);
  const targets = allParts.filter((p) => idSet.has(p.id) && !p.locked);
  if (targets.length === 0) {
    return {
      parts: allParts,
      fasteners: allFasteners,
      selectedIds: partIds,
      message: 'Brak odblokowanych elementów do odbicia lustrzanego.',
    };
  }

  const groupBox = getCombinedWorldBox(targets);
  // Mirror across group center when flipping in place, or across outer edge + 60 mm gap when duplicating
  const pivot =
    axis === 'x'
      ? asDuplicate
        ? groupBox.maxX + 30
        : (groupBox.minX + groupBox.maxX) / 2
      : asDuplicate
      ? groupBox.maxZ + 30
      : (groupBox.minZ + groupBox.maxZ) / 2;

  const newGroupId =
    asDuplicate && targets.length > 1
      ? `mir_${Date.now().toString(36)}`
      : undefined;

  const idMap = new Map<string, string>();
  const mirroredList: FurniturePart[] = [];

  for (let i = 0; i < targets.length; i++) {
    const p = targets[i];
    const nextId = asDuplicate
      ? `part_${Date.now().toString(36)}_${i}_${Math.random().toString(36).slice(2, 5)}`
      : p.id;
    idMap.set(p.id, nextId);

    const pos: [number, number, number] = [...p.position];
    if (axis === 'x') {
      pos[0] = Math.round((2 * pivot - pos[0]) * 10) / 10;
    } else {
      pos[2] = Math.round((2 * pivot - pos[2]) * 10) / 10;
    }

    const rot: [number, number, number] = [...p.rotation];
    if (axis === 'x') {
      rot[1] = -rot[1];
      rot[2] = -rot[2];
    } else {
      rot[0] = -rot[0];
      rot[1] = -rot[1];
    }

    const flipSide = (s?: FurniturePart['handleSide']): FurniturePart['handleSide'] => {
      if (s === 'left') return 'right';
      if (s === 'right') return 'left';
      return s;
    };

    const nextPoly =
      p.customPolygon && p.customPolygon.length >= 3 && axis === 'x'
        ? p.customPolygon.map(([x, y]) => [-x, y] as [number, number]).reverse()
        : p.customPolygon;

    const nextHoles =
      p.customHoles && p.customHoles.length > 0 && axis === 'x'
        ? p.customHoles.map((ring) =>
            ring.map(([x, y]) => [-x, y] as [number, number]).reverse()
          )
        : p.customHoles;

    const nextCutouts =
      p.cutouts && axis === 'x'
        ? p.cutouts.map((c) => ({
            ...c,
            xMm: -c.xMm,
            openEdge:
              c.openEdge === 'left'
                ? ('right' as const)
                : c.openEdge === 'right'
                ? ('left' as const)
                : c.openEdge,
          }))
        : p.cutouts;

    const mirrored: FurniturePart = {
      ...p,
      id: nextId,
      name: asDuplicate ? `${p.name} (lustro)` : p.name,
      position: pos,
      rotation: rot,
      groupId: asDuplicate ? newGroupId : p.groupId,
      handleSide: axis === 'x' ? flipSide(p.handleSide) : p.handleSide,
      hingeSide: axis === 'x' ? flipSide(p.hingeSide) : p.hingeSide,
      slidingDirection:
        axis === 'x' && p.slidingDirection
          ? p.slidingDirection === 'left'
            ? 'right'
            : 'left'
          : p.slidingDirection,
      slopeTopLeft: axis === 'x' ? p.slopeTopRight : p.slopeTopLeft,
      slopeTopRight: axis === 'x' ? p.slopeTopLeft : p.slopeTopRight,
      slopeBottomLeft: axis === 'x' ? p.slopeBottomRight : p.slopeBottomLeft,
      slopeBottomRight: axis === 'x' ? p.slopeBottomLeft : p.slopeBottomRight,
      beamCutStartDeg: axis === 'x' ? p.beamCutEndDeg : p.beamCutStartDeg,
      beamCutEndDeg: axis === 'x' ? p.beamCutStartDeg : p.beamCutEndDeg,
      customPolygon: nextPoly,
      customHoles: nextHoles,
      cutouts: nextCutouts,
    };
    mirroredList.push(mirrored);
  }

  const nextParts = asDuplicate
    ? [...allParts, ...mirroredList]
    : allParts.map((p) => {
        const rep = mirroredList.find((m) => m.id === p.id);
        return rep ?? p;
      });

  const targetFasteners = allFasteners.filter((f) => idSet.has(f.partId));
  const mirroredFasteners: Fastener[] = targetFasteners.map((f, idx) => {
    const lp: [number, number, number] = [...f.localPosition];
    const ln: [number, number, number] = [...f.localNormal];
    if (axis === 'x') {
      lp[0] = -lp[0];
      ln[0] = -ln[0];
    } else {
      lp[2] = -lp[2];
      ln[2] = -ln[2];
    }
    return {
      ...f,
      id: asDuplicate ? `fm_${Date.now().toString(36)}_${idx}` : f.id,
      partId: idMap.get(f.partId) ?? f.partId,
      targetPartId: f.targetPartId ? idMap.get(f.targetPartId) : undefined,
      localPosition: lp,
      localNormal: ln,
    };
  });

  const nextFasteners = asDuplicate
    ? [...allFasteners, ...mirroredFasteners]
    : allFasteners.map((f) => {
        const rep = mirroredFasteners.find((m) => m.id === f.id);
        return rep ?? f;
      });

  const axisLabel = axis === 'x' ? 'X (lewo/prawo)' : 'Z (przód/tył)';
  return {
    parts: nextParts,
    fasteners: nextFasteners,
    selectedIds: mirroredList.map((m) => m.id),
    message: asDuplicate
      ? `Utworzono lustrzaną kopię ${mirroredList.length} elem. w osi ${axisLabel}.`
      : `Odbito lustrzanie ${mirroredList.length} elem. w osi ${axisLabel}.`,
  };
}

export type CarpentryJoineryActionMode =
  | 'half_lap'
  | 'mortise_tenon'
  | 'angle_bracket_90'
  | 'joist_hanger'
  | 'nail_plate';

/**
 * Applies real carpentry timber joinery between 2 selected beams/posts:
 * - half_lap: opposing half-thickness interlocking notches on both beams
 * - mortise_tenon: tenon shoulder on abutting beam + matching mortise pocket on receiving post
 * - angle_bracket_90 / joist_hanger / nail_plate: places realistic 3D galvanized steel connector at joint
 */
export function applyCarpentryJoinery(
  partIds: string[],
  allParts: FurniturePart[],
  mode: CarpentryJoineryActionMode
): {
  patches: Map<string, Partial<FurniturePart>>;
  addedParts: FurniturePart[];
  message: string;
} {
  const patches = new Map<string, Partial<FurniturePart>>();
  const addedParts: FurniturePart[] = [];

  const sel = partIds
    .map((id) => allParts.find((p) => p.id === id))
    .filter((p): p is FurniturePart => Boolean(p && p.kind !== 'appliance'));

  if (sel.length < 2) {
    return {
      patches,
      addedParts,
      message: 'Zaznacz dokładnie 2 stykające się lub krzyżujące kantówki / belki.',
    };
  }

  const [a, b] = sel;
  const boxA = getPartWorldBox(a);
  const boxB = getPartWorldBox(b);

  // Compute joint centroid between boxes
  const ixMin = Math.max(boxA.minX, boxB.minX);
  const ixMax = Math.min(boxA.maxX, boxB.maxX);
  const iyMin = Math.max(boxA.minY, boxB.minY);
  const iyMax = Math.min(boxA.maxY, boxB.maxY);
  const izMin = Math.max(boxA.minZ, boxB.minZ);
  const izMax = Math.min(boxA.maxZ, boxB.maxZ);

  const jointX = ixMin <= ixMax ? (ixMin + ixMax) / 2 : (boxA.minX + boxA.maxX + boxB.minX + boxB.maxX) / 4;
  const jointY = iyMin <= iyMax ? (iyMin + iyMax) / 2 : (boxA.minY + boxA.maxY + boxB.minY + boxB.maxY) / 4;
  const jointZ = izMin <= izMax ? (izMin + izMax) / 2 : (boxA.minZ + boxA.maxZ + boxB.minZ + boxB.maxZ) / 4;

  // Determine local long axis, true contact face ('front'|'back'|'top'|'bottom'),
  // local offset along beam, and actual cross-section thickness along the mating axis!
  const classifyJointOnBeam = (p: FurniturePart, other: FurniturePart) => {
    const invQuat = getPartQuaternion(p).invert();
    const pCenter = new THREE.Vector3(...p.position);
    const jointLocal = new THREE.Vector3(jointX, jointY, jointZ)
      .sub(pCenter)
      .applyQuaternion(invQuat);
    const otherLocal = new THREE.Vector3(...other.position)
      .sub(pCenter)
      .applyQuaternion(invQuat);

    const dims: Array<{ axis: AxisKey; len: number; val: number; otherVal: number }> = [
      { axis: 'x', len: p.width, val: jointLocal.x, otherVal: otherLocal.x },
      { axis: 'y', len: p.height, val: jointLocal.y, otherVal: otherLocal.y },
      { axis: 'z', len: p.depth, val: jointLocal.z, otherVal: otherLocal.z },
    ];
    dims.sort((u, v) => v.len - u.len);
    const longInfo = dims[0];
    const span = Math.max(10, longInfo.len);
    const rel = (longInfo.val + span / 2) / span;
    const end: 'start' | 'end' | 'middle' = rel < 0.22 ? 'start' : rel > 0.78 ? 'end' : 'middle';
    const offsetMm = Math.round(longInfo.val);

    // Choose mating contact face from the two transverse local axes
    // normalized by half-dimension so we pick the actual touching surface
    const t1 = dims[1];
    const t2 = dims[2];
    const score1 = Math.abs(t1.val) / Math.max(1, t1.len / 2);
    const score2 = Math.abs(t2.val) / Math.max(1, t2.len / 2);
    const chosen = score1 >= score2 ? t1 : t2;
    const sign = Math.abs(chosen.val) > 1 ? Math.sign(chosen.val) : Math.sign(chosen.otherVal) || 1;

    let face: 'front' | 'back' | 'top' | 'bottom' = 'front';
    if (chosen.axis === 'y') {
      face = sign >= 0 ? 'top' : 'bottom';
    } else if (chosen.axis === 'z') {
      face = sign >= 0 ? 'front' : 'back';
    } else {
      // X-axis transverse (on a vertical Y-post or Z-beam): map +X -> 'front', -X -> 'back'
      face = sign >= 0 ? 'front' : 'back';
    }

    const thickness = Math.round(chosen.len);
    const crossWidth = Math.round((chosen === t1 ? t2 : t1).len);
    return { longAxis: longInfo.axis, end, offsetMm, face, thickness, crossWidth };
  };

  if (mode === 'half_lap') {
    const infoA = classifyJointOnBeam(a, b);
    const infoB = classifyJointOnBeam(b, a);
    const lapLenA = Math.max(25, Math.min(220, Math.round(infoB.crossWidth + 4)));
    const lapLenB = Math.max(25, Math.min(220, Math.round(infoA.crossWidth + 4)));
    const depthA = Math.max(8, Math.round(infoA.thickness / 2));
    const depthB = Math.max(8, Math.round(infoB.thickness / 2));

    patches.set(a.id, {
      joinery: [
        ...(a.joinery ?? []),
        {
          id: `hl_${Date.now().toString(36)}_a`,
          kind: 'half_lap',
          end: infoA.end,
          face: infoA.face,
          lengthMm: lapLenA,
          depthMm: depthA,
          offsetMm: infoA.end === 'middle' ? infoA.offsetMm : undefined,
          label: `Nakładka z ${b.name}`,
        },
      ],
    });
    patches.set(b.id, {
      joinery: [
        ...(b.joinery ?? []),
        {
          id: `hl_${Date.now().toString(36)}_b`,
          kind: 'half_lap',
          end: infoB.end,
          face: infoB.face,
          lengthMm: lapLenB,
          depthMm: depthB,
          offsetMm: infoB.end === 'middle' ? infoB.offsetMm : undefined,
          label: `Nakładka z ${a.name}`,
        },
      ],
    });
    return {
      patches,
      addedParts,
      message: `Wykonano złącze na nakładkę (half-lap ${depthA}/${depthB} mm, strony ${infoA.face}/${infoB.face}) między „${a.name}” i „${b.name}”.`,
    };
  }

  if (mode === 'mortise_tenon') {
    const infoA = classifyJointOnBeam(a, b);
    const infoB = classifyJointOnBeam(b, a);
    // Whichever beam meets at its end gets the tenon; the other receives the mortise
    const tenonPart = infoA.end !== 'middle' ? a : b;
    const mortisePart = tenonPart.id === a.id ? b : a;
    const tInfo = tenonPart.id === a.id ? infoA : infoB;
    const mInfo = mortisePart.id === a.id ? infoA : infoB;

    const tenonLen = Math.max(20, Math.min(80, Math.round(mInfo.thickness * 0.65)));
    const tenonWidth = Math.max(12, Math.round(tInfo.thickness * 0.45));
    const shoulderDepth = Math.max(6, Math.round((tInfo.thickness - tenonWidth) / 2));

    patches.set(tenonPart.id, {
      joinery: [
        ...(tenonPart.joinery ?? []),
        {
          id: `tn_${Date.now().toString(36)}`,
          kind: 'tenon',
          end: tInfo.end === 'middle' ? 'start' : tInfo.end,
          face: tInfo.face,
          lengthMm: tenonLen,
          depthMm: shoulderDepth,
          widthMm: tenonWidth,
          label: `Czop ${tenonLen}×${tenonWidth} mm`,
        },
      ],
    });
    patches.set(mortisePart.id, {
      joinery: [
        ...(mortisePart.joinery ?? []),
        {
          id: `mt_${Date.now().toString(36)}`,
          kind: 'mortise',
          end: mInfo.end,
          face: mInfo.face,
          lengthMm: Math.max(24, Math.round(tInfo.crossWidth * 0.85)),
          depthMm: tenonLen,
          widthMm: tenonWidth + 1,
          offsetMm: mInfo.end === 'middle' ? mInfo.offsetMm : undefined,
          label: `Gniazdo pod ${tenonPart.name}`,
        },
      ],
    });
    return {
      patches,
      addedParts,
      message: `Wykonano połączenie czop + gniazdo (${tenonLen} mm, strona ${mInfo.face}) między „${tenonPart.name}” a „${mortisePart.name}”.`,
    };
  }

  // Galvanized steel structural timber connectors (angle_bracket_90 | joist_hanger | nail_plate)
  const secSize = Math.max(
    40,
    Math.min(110, Math.round(Math.min(a.width, a.height, a.depth, b.width, b.height, b.depth) * 1.1))
  );
  const connectorLabels: Record<'angle_bracket_90' | 'joist_hanger' | 'nail_plate', string> = {
    angle_bracket_90: `Kątownik ciesielski ${secSize}×${secSize}`,
    joist_hanger: `Wieszak belki ${secSize} mm`,
    nail_plate: `Płytka perforowana ${secSize * 2}×${secSize}`,
  };

  const dims: [number, number, number] =
    mode === 'angle_bracket_90'
      ? [secSize, secSize, Math.max(35, Math.round(secSize * 0.75))]
      : mode === 'joist_hanger'
      ? [secSize + 10, Math.round(secSize * 1.4), Math.max(55, secSize)]
      : [secSize * 2, secSize, 4];

  addedParts.push({
    id: `tc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    name: connectorLabels[mode],
    kind: 'profile',
    materialId: 'steel_galv',
    hardwareTag: 'timber_connector',
    connectorKind: mode,
    width: dims[0],
    height: dims[1],
    depth: dims[2],
    position: [Math.round(jointX), Math.round(jointY), Math.round(jointZ)],
    rotation: [0, 0, 0],
    groupId: a.groupId && a.groupId === b.groupId ? a.groupId : undefined,
  });

  return {
    patches,
    addedParts,
    message: `Dodano złącze ciesielskie: ${connectorLabels[mode]} (uwzględnione w kosztorysie).`,
  };
}

// ============================================================================
// INTERACTIVE 3D REGION SELECTOR -> FILL / FIT EXISTING BOARD / PUNCH OPENING
// ============================================================================

/**
 * Infers an exact planar 3D region from two user-picked OSNAP corners (A and B)
 * along with the clicked surface normals.
 */
export function buildRegion3DFromCorners(
  pointA: [number, number, number],
  pointB: [number, number, number],
  normalA?: [number, number, number] | null,
  normalB?: [number, number, number] | null,
  hitPartIdA?: string,
  hitPartIdB?: string
): Region3DSelection | null {
  const minX = Math.min(pointA[0], pointB[0]);
  const maxX = Math.max(pointA[0], pointB[0]);
  const minY = Math.min(pointA[1], pointB[1]);
  const maxY = Math.max(pointA[1], pointB[1]);
  const minZ = Math.min(pointA[2], pointB[2]);
  const maxZ = Math.max(pointA[2], pointB[2]);

  const dx = Math.round((maxX - minX) * 10) / 10;
  const dy = Math.round((maxY - minY) * 10) / 10;
  const dz = Math.round((maxZ - minZ) * 10) / 10;

  // Determine dominant face normal from clicked corners (for smart tie-breaking)
  const nRef = normalA ?? normalB ?? [0, 0, 1];
  const anx = Math.abs(nRef[0]);
  const any = Math.abs(nRef[1]);
  const anz = Math.abs(nRef[2]);
  const dominantNormalAxis: AxisKey =
    anz >= anx && anz >= any ? 'z' : anx >= any ? 'x' : 'y';

  // Pick the thin/normal axis: smallest delta, with a preference for dominantNormalAxis when close
  let planeAxis: AxisKey;
  const minDelta = Math.min(dx, dy, dz);
  const deltaFor = (ax: AxisKey) => (ax === 'x' ? dx : ax === 'y' ? dy : dz);
  if (deltaFor(dominantNormalAxis) <= minDelta + 15 && deltaFor(dominantNormalAxis) < 160) {
    planeAxis = dominantNormalAxis;
  } else if (dz <= dx && dz <= dy) {
    planeAxis = 'z';
  } else if (dx <= dy && dx <= dz) {
    planeAxis = 'x';
  } else {
    planeAxis = 'y';
  }

  const spanUMm =
    planeAxis === 'z' ? Math.round(dx) : planeAxis === 'x' ? Math.round(dz) : Math.round(dx);
  const spanVMm =
    planeAxis === 'z' ? Math.round(dy) : planeAxis === 'x' ? Math.round(dy) : Math.round(dz);
  const depthSpanMm = Math.round(deltaFor(planeAxis));

  if (spanUMm < 12 || spanVMm < 12) {
    return null;
  }

  const rawSign =
    planeAxis === 'x' ? nRef[0] : planeAxis === 'y' ? nRef[1] : nRef[2];
  const outwardSign: 1 | -1 = rawSign < -0.15 ? -1 : 1;

  return {
    mode: 'rect',
    pointA,
    pointB,
    areaM2: Math.round(((spanUMm * spanVMm) / 1_000_000) * 1000) / 1000,
    planeAxis,
    outwardSign,
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    spanUMm,
    spanVMm,
    depthSpanMm,
    hitPartIdA,
    hitPartIdB,
  };
}

function ensurePolygonCCW(pts: [number, number][]): [number, number][] {
  let area2 = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    area2 += x1 * y2 - x2 * y1;
  }
  return area2 < 0 ? [...pts].reverse() : pts;
}

/**
 * Infers an exact planar 3D polygon region from N (>= 3) snapped 3D vertices
 * (supports U-shapes / Π-shapes around doorways, L-shapes, notched panels, and gable triangles).
 */
export function buildRegion3DFromPolygon(
  rawPointsMm: [number, number, number][],
  normals?: ([number, number, number] | null)[],
  hitPartIds?: (string | undefined)[]
): Region3DSelection | null {
  if (rawPointsMm.length < 3) return null;

  // Deduplicate near-identical consecutive points (< 4 mm)
  const pts: [number, number, number][] = [];
  for (const p of rawPointsMm) {
    const prev = pts[pts.length - 1];
    if (prev && Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]) < 4) {
      continue;
    }
    pts.push(p);
  }
  if (pts.length >= 2) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1], first[2] - last[2]) < 4) {
      pts.pop();
    }
  }
  if (pts.length < 3) return null;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, y, z] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }

  const dx = Math.round((maxX - minX) * 10) / 10;
  const dy = Math.round((maxY - minY) * 10) / 10;
  const dz = Math.round((maxZ - minZ) * 10) / 10;

  // Average available normals to infer preferred face orientation
  let nx = 0;
  let ny = 0;
  let nz = 0;
  if (normals) {
    for (const n of normals) {
      if (!n) continue;
      nx += n[0];
      ny += n[1];
      nz += n[2];
    }
  }
  const nLen = Math.hypot(nx, ny, nz);
  const nRef: [number, number, number] =
    nLen > 0.05 ? [nx / nLen, ny / nLen, nz / nLen] : [0, 0, 1];

  const anx = Math.abs(nRef[0]);
  const any = Math.abs(nRef[1]);
  const anz = Math.abs(nRef[2]);
  const dominantNormalAxis: AxisKey =
    anz >= anx && anz >= any ? 'z' : anx >= any ? 'x' : 'y';

  const deltaFor = (ax: AxisKey) => (ax === 'x' ? dx : ax === 'y' ? dy : dz);
  const minDelta = Math.min(dx, dy, dz);

  let planeAxis: AxisKey;
  if (deltaFor(dominantNormalAxis) <= minDelta + 20 && deltaFor(dominantNormalAxis) < 160) {
    planeAxis = dominantNormalAxis;
  } else if (dz <= dx && dz <= dy) {
    planeAxis = 'z';
  } else if (dx <= dy && dx <= dz) {
    planeAxis = 'x';
  } else {
    planeAxis = 'y';
  }

  const spanUMm =
    planeAxis === 'z' ? Math.round(dx) : planeAxis === 'x' ? Math.round(dz) : Math.round(dx);
  const spanVMm =
    planeAxis === 'z' ? Math.round(dy) : planeAxis === 'x' ? Math.round(dy) : Math.round(dz);
  const depthSpanMm = Math.round(deltaFor(planeAxis));

  if (spanUMm < 12 || spanVMm < 12) return null;

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const cz = (minZ + maxZ) / 2;

  // Project 3D points to local 2D coordinates matching geometry.ts customPolygon rotation convention:
  // - planeAxis 'z' (rot [0, 0, 0]): local X = wx - cx, local Y = wy - cy
  // - planeAxis 'x' (rot [0, 90, 0]): local X = -(wz - cz), local Y = wy - cy
  // - planeAxis 'y' (rot [-90, 0, 0]): local X = wx - cx, local Y = -(wz - cz)
  const raw2D: [number, number][] = pts.map(([wx, wy, wz]) => {
    if (planeAxis === 'z') {
      return [Math.round((wx - cx) * 10) / 10, Math.round((wy - cy) * 10) / 10];
    }
    if (planeAxis === 'x') {
      return [Math.round(-(wz - cz) * 10) / 10, Math.round((wy - cy) * 10) / 10];
    }
    return [Math.round((wx - cx) * 10) / 10, Math.round(-(wz - cz) * 10) / 10];
  });

  // Remove consecutive duplicate 2D points after projection
  const clean2D: [number, number][] = [];
  for (const pt of raw2D) {
    const prev = clean2D[clean2D.length - 1];
    if (prev && Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) < 3) continue;
    clean2D.push(pt);
  }
  if (clean2D.length >= 2) {
    const first = clean2D[0];
    const last = clean2D[clean2D.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 3) {
      clean2D.pop();
    }
  }
  if (clean2D.length < 3) return null;

  let area2 = 0;
  for (let i = 0; i < clean2D.length; i++) {
    const [x1, y1] = clean2D[i];
    const [x2, y2] = clean2D[(i + 1) % clean2D.length];
    area2 += x1 * y2 - x2 * y1;
  }
  const areaMm2 = Math.abs(area2) * 0.5;
  if (areaMm2 < 150) return null;

  const rawSign =
    planeAxis === 'x' ? nRef[0] : planeAxis === 'y' ? nRef[1] : nRef[2];
  const outwardSign: 1 | -1 = rawSign < -0.15 ? -1 : 1;

  const validHits = (hitPartIds ?? []).filter((id): id is string => Boolean(id));

  return {
    mode: 'polygon',
    pointA: pts[0],
    pointB: pts[pts.length - 1],
    polygonPointsMm: pts,
    polygon2DMm: clean2D,
    areaM2: Math.round((areaMm2 / 1_000_000) * 1000) / 1000,
    planeAxis,
    outwardSign,
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    spanUMm,
    spanVMm,
    depthSpanMm,
    hitPartIdA: validHits[0],
    hitPartIdB: validHits[validHits.length - 1],
  };
}

function computeRegionWorldPlacement(
  region: Region3DSelection,
  thicknessMm: number,
  placement: Region3DPlacement,
  clearanceMm = 0
): {
  worldW: number;
  worldH: number;
  worldD: number;
  position: [number, number, number];
} {
  const clear = Math.max(0, Math.min(20, clearanceMm));
  const t = Math.max(4, Math.round(thicknessMm));
  const cx = (region.minX + region.maxX) / 2;
  const cy = (region.minY + region.maxY) / 2;
  const cz = (region.minZ + region.maxZ) / 2;

  const spanX = Math.max(12, Math.round(region.maxX - region.minX - clear * 2));
  const spanY = Math.max(12, Math.round(region.maxY - region.minY - clear * 2));
  const spanZ = Math.max(12, Math.round(region.maxZ - region.minZ - clear * 2));

  let worldW = spanX;
  let worldH = spanY;
  let worldD = spanZ;
  let px = cx;
  let py = cy;
  let pz = cz;

  const sign =
    placement === 'front'
      ? region.outwardSign
      : placement === 'back'
        ? ((region.outwardSign === 1 ? -1 : 1) as 1 | -1)
        : 0;

  if (region.planeAxis === 'z') {
    worldD = t;
    if (sign > 0) pz = region.maxZ + t / 2;
    else if (sign < 0) pz = region.minZ - t / 2;
    else pz = cz;
  } else if (region.planeAxis === 'x') {
    worldW = t;
    if (sign > 0) px = region.maxX + t / 2;
    else if (sign < 0) px = region.minX - t / 2;
    else px = cx;
  } else {
    worldH = t;
    if (sign > 0) py = region.maxY + t / 2;
    else if (sign < 0) py = region.minY - t / 2;
    else py = cy;
  }

  py = Math.max(worldH / 2, py);
  return {
    worldW,
    worldH,
    worldD,
    position: [
      Math.round(px * 10) / 10,
      Math.round(py * 10) / 10,
      Math.round(pz * 10) / 10,
    ],
  };
}

function buildPolygonCustomLayout(
  region: Region3DSelection,
  thicknessMm: number,
  placement: Region3DPlacement,
  clearanceMm = 0
): {
  width: number;
  height: number;
  depth: number;
  position: [number, number, number];
  rotation: [number, number, number];
  customPolygon: [number, number][];
} {
  const t = Math.max(4, Math.round(thicknessMm));
  const { worldW, worldH, worldD, position } = computeRegionWorldPlacement(
    region,
    t,
    placement,
    clearanceMm
  );
  const ccw = ensurePolygonCCW(region.polygon2DMm ?? []);

  if (region.planeAxis === 'z') {
    return {
      width: worldW,
      height: worldH,
      depth: t,
      position,
      rotation: [0, 0, 0],
      customPolygon: ccw,
    };
  }
  if (region.planeAxis === 'x') {
    return {
      width: worldD,
      height: worldH,
      depth: t,
      position,
      rotation: [0, 90, 0],
      customPolygon: ccw,
    };
  }
  return {
    width: worldW,
    height: worldD,
    depth: t,
    position,
    rotation: [-90, 0, 0],
    customPolygon: ccw,
  };
}

/**
 * Creates a brand-new board/insulation panel sized and positioned cleanly for a selected 3D region
 * (supports both standard 2-corner rectangles and arbitrary multi-vertex custom polygons).
 */
export function createPartForRegion3D(
  region: Region3DSelection,
  options: {
    materialId: MaterialId;
    thicknessMm: number;
    placement: Region3DPlacement;
    clearanceMm?: number;
    name?: string;
    asArchBeam?: boolean;
    archStyle?: ArchCutoutStyle;
    archBeamWidthMm?: number;
  }
): FurniturePart {
  const labelPrefix =
    options.materialId === 'styrofoam_eps'
      ? 'Styropian'
      : options.materialId === 'mineral_wool'
        ? 'Wełna'
        : options.materialId === 'glass_clear'
          ? 'Szyba'
          : 'Formatka';

  if (region.mode === 'polygon' && region.polygon2DMm && region.polygon2DMm.length >= 3) {
    const layout = buildPolygonCustomLayout(
      region,
      options.thicknessMm,
      options.placement,
      options.clearanceMm ?? 0
    );
    return {
      id: `reg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name:
        options.name?.trim() ||
        `${labelPrefix} obrys ${region.spanUMm}×${region.spanVMm}`,
      kind: 'custom',
      customPolygon: layout.customPolygon,
      materialId: options.materialId,
      width: layout.width,
      height: layout.height,
      depth: layout.depth,
      position: layout.position,
      rotation: layout.rotation,
    };
  }

  const { worldW, worldH, worldD, position } = computeRegionWorldPlacement(
    region,
    options.thicknessMm,
    options.placement,
    options.clearanceMm ?? 0
  );

  // Parametric hollow curved timber arch beam directly inside the selected 3D region
  if (options.asArchBeam) {
    const style: ArchCutoutStyle = options.archStyle ?? 'semicircle';
    const bw = Math.max(15, Math.min(250, Math.round(options.archBeamWidthMm ?? options.thicknessMm ?? 40)));
    const depth = Math.max(10, Math.round(options.thicknessMm || bw));

    let spanMm = worldW;
    let riseMm = worldH;
    let rotation: [number, number, number] = [0, 0, 0];

    if (region.planeAxis === 'x') {
      spanMm = worldD;
      riseMm = worldH;
      rotation = [0, 90, 0];
    } else if (region.planeAxis === 'y') {
      spanMm = worldW;
      riseMm = worldD;
      rotation = [-90, 0, 0];
    }

    spanMm = Math.max(60, Math.round(spanMm));
    riseMm = Math.max(40, Math.round(riseMm));

    return {
      id: `reg_arch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: options.name?.trim() || `Kantówka w łuku ${bw}×${depth} (${spanMm} mm)`,
      kind: 'custom',
      materialId: options.materialId,
      width: spanMm,
      height: riseMm,
      depth,
      position,
      rotation,
      archBeam: { beamWidthMm: bw, style },
      customPolygon: buildArchBeamPolygon2D(spanMm, riseMm, bw, style, 32),
    };
  }

  return {
    id: `reg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: options.name?.trim() || `${labelPrefix} ${region.spanUMm}×${region.spanVMm}`,
    kind: 'panel',
    materialId: options.materialId,
    width: worldW,
    height: worldH,
    depth: worldD,
    position,
    rotation: [0, 0, 0],
  };
}

/**
 * Builds a perfectly sized parametric curved timber arch beam sitting flush on top of 2 vertical posts,
 * matching their exact outer span, cross-section thickness, depth, wall plane, and material.
 */
export function buildArchBeamBetweenPosts(
  partA: FurniturePart,
  partB: FurniturePart,
  style: ArchCutoutStyle = 'semicircle'
): { part: FurniturePart | null; message: string } {
  const boxA = getPartWorldBox(partA);
  const boxB = getPartWorldBox(partB);

  const cAx = (boxA.minX + boxA.maxX) / 2;
  const cAz = (boxA.minZ + boxA.maxZ) / 2;
  const cBx = (boxB.minX + boxB.maxX) / 2;
  const cBz = (boxB.minZ + boxB.maxZ) / 2;

  const dxCenter = Math.abs(cBx - cAx);
  const dzCenter = Math.abs(cBz - cAz);

  if (dxCenter < 30 && dzCenter < 30) {
    return {
      part: null,
      message: 'Zaznacz 2 oddzielone słupki (lewy i prawy), aby rozpiąć między nimi łuk.',
    };
  }

  const r1 = (v: number) => Math.round(v * 10) / 10;
  const alongX = dxCenter >= dzCenter;
  const spanMm = r1(
    alongX
      ? Math.max(boxA.maxX, boxB.maxX) - Math.min(boxA.minX, boxB.minX)
      : Math.max(boxA.maxZ, boxB.maxZ) - Math.min(boxA.minZ, boxB.minZ)
  );

  if (spanMm < 80) {
    return {
      part: null,
      message: 'Rozpiętość między słupkami jest zbyt mała (< 80 mm) na łuk z kantówki.',
    };
  }

  const postWidthA = alongX ? boxA.maxX - boxA.minX : boxA.maxZ - boxA.minZ;
  const postWidthB = alongX ? boxB.maxX - boxB.minX : boxB.maxZ - boxB.minZ;
  const postDepthA = alongX ? boxA.maxZ - boxA.minZ : boxA.maxX - boxA.minX;
  const postDepthB = alongX ? boxB.maxZ - boxB.minZ : boxB.maxX - boxB.minX;

  const beamWidthMm = Math.max(
    15,
    Math.min(200, r1((postWidthA + postWidthB) / 2))
  );
  const depthMm = Math.max(
    15,
    Math.min(200, r1((postDepthA + postDepthB) / 2))
  );

  // Sit squarely on top of the two posts (if top heights are close, use lower top so it never floats)
  const topY =
    Math.abs(boxA.maxY - boxB.maxY) <= 120
      ? Math.min(boxA.maxY, boxB.maxY)
      : Math.max(boxA.maxY, boxB.maxY);

  const riseMm = Math.max(
    beamWidthMm + 25,
    r1(
      style === 'semicircle'
        ? spanMm / 2
        : style === 'segmental'
          ? spanMm * 0.28
          : style === 'gothic'
            ? spanMm * 0.58
            : spanMm * 0.36
    )
  );

  const cx = alongX
    ? (Math.min(boxA.minX, boxB.minX) + Math.max(boxA.maxX, boxB.maxX)) / 2
    : (cAx + cBx) / 2;
  const cz = alongX
    ? (cAz + cBz) / 2
    : (Math.min(boxA.minZ, boxB.minZ) + Math.max(boxA.maxZ, boxB.maxZ)) / 2;

  const rotation: [number, number, number] = alongX ? [0, 0, 0] : [0, 90, 0];

  const archPart: FurniturePart = {
    id: `arch_posts_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: `Kantówka w łuku ${Math.round(beamWidthMm)}×${Math.round(depthMm)} (${Math.round(spanMm)} mm)`,
    kind: 'custom',
    materialId: partA.materialId,
    width: spanMm,
    height: riseMm,
    depth: depthMm,
    position: [r1(cx), r1(topY + riseMm / 2), r1(cz)],
    rotation,
    archBeam: { beamWidthMm, style },
    customPolygon: buildArchBeamPolygon2D(spanMm, riseMm, beamWidthMm, style, 32),
  };

  return {
    part: archPart,
    message: `Wstawiono kantówkę w łuku ${Math.round(beamWidthMm)}×${Math.round(depthMm)} mm o rozpiętości ${Math.round(spanMm)} mm na słupkach.`,
  };
}

/**
 * Teleports, orients, and resizes (or reshapes into an exact custom polygon) an existing board
 * cleanly into a selected 3D region.
 */
export function fitExistingPartToRegion3D(
  part: FurniturePart,
  region: Region3DSelection,
  options: {
    placement: Region3DPlacement;
    keepOwnThickness: boolean;
    thicknessMm?: number;
    clearanceMm?: number;
  }
): { patch: Partial<FurniturePart>; message: string } {
  const ownThin =
    part.kind === 'custom' && part.archBeam
      ? Math.max(10, Math.round(part.depth))
      : Math.max(4, Math.round(Math.min(part.width, part.height, part.depth)));
  const resolvedThickness = options.keepOwnThickness
    ? ownThin
    : Math.max(4, Math.round(options.thicknessMm ?? ownThin));

  if (region.mode === 'polygon' && region.polygon2DMm && region.polygon2DMm.length >= 3) {
    const layout = buildPolygonCustomLayout(
      region,
      resolvedThickness,
      options.placement,
      options.clearanceMm ?? 0
    );
    return {
      patch: {
        kind: 'custom',
        customPolygon: layout.customPolygon,
        archBeam: undefined,
        cutouts: undefined,
        width: layout.width,
        height: layout.height,
        depth: layout.depth,
        rotation: layout.rotation,
        position: layout.position,
      },
      message: `Dopasowano „${part.name}” do wielokąta ${region.polygon2DMm.length}-pkt (${region.spanUMm} × ${region.spanVMm} mm, grub. ${resolvedThickness} mm).`,
    };
  }

  const { worldW, worldH, worldD, position } = computeRegionWorldPlacement(
    region,
    resolvedThickness,
    options.placement,
    options.clearanceMm ?? 0
  );
  const oriented = buildOrientedBoardDimsAndRot(part, worldW, worldH, worldD, region.planeAxis);

  if (part.kind === 'custom' && part.archBeam) {
    return {
      patch: {
        width: oriented.width,
        height: oriented.height,
        depth: oriented.depth,
        rotation: oriented.rotation,
        position,
        customPolygon: buildArchBeamPolygon2D(
          oriented.width,
          oriented.height,
          part.archBeam.beamWidthMm,
          part.archBeam.style,
          32
        ),
      },
      message: `Dopasowano łuk „${part.name}” (${oriented.width} × ${oriented.height} mm, przekrój ${part.archBeam.beamWidthMm}×${oriented.depth} mm).`,
    };
  }

  return {
    patch: {
      width: oriented.width,
      height: oriented.height,
      depth: oriented.depth,
      rotation: oriented.rotation,
      position,
    },
    message: `Dopasowano „${part.name}” do obszaru ${region.spanUMm} × ${region.spanVMm} mm (grub. ${resolvedThickness} mm).`,
  };
}

/**
 * Finds boards/panels that overlap the selected 3D region (candidates for punching a doorway/window cutout).
 */
export function findBoardsOverlappingRegion3D(
  region: Region3DSelection,
  allParts: FurniturePart[]
): FurniturePart[] {
  const pad = 45;
  const rMinX = region.minX - pad;
  const rMaxX = region.maxX + pad;
  const rMinY = region.minY - pad;
  const rMaxY = region.maxY + pad;
  const rMinZ = region.minZ - pad;
  const rMaxZ = region.maxZ + pad;

  const candidates = allParts.filter((p) => {
    if (p.hidden || p.kind === 'appliance' || p.hardwareTag === 'timber_connector') return false;
    if (p.kind === 'custom' || p.kind === 'sloped') return false;
    const b = getPartWorldBox(p);
    if (b.maxX < rMinX || b.minX > rMaxX) return false;
    if (b.maxY < rMinY || b.minY > rMaxY) return false;
    if (b.maxZ < rMinZ || b.minZ > rMaxZ) return false;
    // Prefer boards whose thin axis matches the region's planeAxis and are larger than the cutout
    const sx = b.maxX - b.minX;
    const sy = b.maxY - b.minY;
    const sz = b.maxZ - b.minZ;
    const thin = Math.min(sx, sy, sz);
    const maxSpan = Math.max(sx, sy, sz);
    return thin <= 90 && maxSpan >= Math.min(region.spanUMm, region.spanVMm) * 0.8;
  });

  // Sort by hitPartId match first, then by largest planar overlap area
  return candidates.sort((a, b) => {
    const aHit = a.id === region.hitPartIdA || a.id === region.hitPartIdB ? 1 : 0;
    const bHit = b.id === region.hitPartIdA || b.id === region.hitPartIdB ? 1 : 0;
    if (aHit !== bHit) return bHit - aHit;
    const boxA = getPartWorldBox(a);
    const boxB = getPartWorldBox(b);
    const areaA = (boxA.maxX - boxA.minX) * (boxA.maxY - boxA.minY) + (boxA.maxZ - boxA.minZ) * (boxA.maxY - boxA.minY);
    const areaB = (boxB.maxX - boxB.minX) * (boxB.maxY - boxB.minY) + (boxB.maxZ - boxB.minZ) * (boxB.maxY - boxB.minY);
    return areaB - areaA;
  });
}

/**
 * Punches an exact rectangular or arched opening cutout into `targetPart` matching a selected 3D region.
 * Automatically converts edge-touching regions (e.g. doorway reaching floor) into an open-edge cutout!
 */
export function punchCutoutFromRegion3D(
  targetPart: FurniturePart,
  region: Region3DSelection,
  options: {
    shape: 'rect' | 'arch';
    archStyle?: ArchCutoutStyle;
  }
): { patch: Partial<FurniturePart> | null; message: string } {
  if (targetPart.kind === 'custom' || targetPart.kind === 'sloped') {
    return {
      patch: null,
      message: 'Wycinanie otworów z obszaru 3D obsługuje standardowe płyty i ścianki.',
    };
  }

  // Transform all 8 corners of the region into targetPart's local space (in mm)
  const qInv = getPartQuaternion(targetPart).invert();
  const center = new THREE.Vector3(
    targetPart.position[0],
    targetPart.position[1],
    targetPart.position[2]
  );

  const corners: [number, number, number][] = [
    [region.minX, region.minY, region.minZ],
    [region.maxX, region.minY, region.minZ],
    [region.minX, region.maxY, region.minZ],
    [region.maxX, region.maxY, region.minZ],
    [region.minX, region.minY, region.maxZ],
    [region.maxX, region.minY, region.maxZ],
    [region.minX, region.maxY, region.maxZ],
    [region.maxX, region.maxY, region.maxZ],
  ];

  // Determine targetPart's local thin axis & shape-space mapping (matches geometry.ts exactly)
  const w = targetPart.width;
  const h = targetPart.height;
  const d = targetPart.depth;
  const thinAxis: AxisKey =
    h <= w && h <= d ? 'y' : w < h && w < d ? 'x' : 'z';

  const faceW = thinAxis === 'z' ? w : thinAxis === 'y' ? w : d;
  const faceH = thinAxis === 'z' ? h : thinAxis === 'y' ? d : h;

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;

  for (const [cx, cy, cz] of corners) {
    const local = new THREE.Vector3(cx, cy, cz).sub(center).applyQuaternion(qInv);
    const u = thinAxis === 'z' ? local.x : thinAxis === 'y' ? local.x : -local.z;
    const v = thinAxis === 'z' ? local.y : thinAxis === 'y' ? -local.z : local.y;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  const halfW = faceW / 2;
  const halfH = faceH / 2;
  const cMinU = Math.max(-halfW, minU);
  const cMaxU = Math.min(halfW, maxU);
  const cMinV = Math.max(-halfH, minV);
  const cMaxV = Math.min(halfH, maxV);

  const cutW = Math.round(cMaxU - cMinU);
  const cutH = Math.round(cMaxV - cMinV);

  if (cutW < 20 || cutH < 20) {
    return {
      patch: null,
      message: `Zaznaczony obszar nie przecina powierzchni płyty „${targetPart.name}”.`,
    };
  }

  // Auto-detect if the opening touches one of the board's outer edges (e.g. doorway from bottom)
  const edgeTol = 25;
  let openEdge: CutoutOpenEdge = 'none';
  if (cMinV <= -halfH + edgeTol && cMaxV < halfH - 12) {
    openEdge = 'bottom';
  } else if (cMaxV >= halfH - edgeTol && cMinV > -halfH + 12) {
    openEdge = 'top';
  } else if (cMinU <= -halfW + edgeTol && cMaxU < halfW - 12) {
    openEdge = 'left';
  } else if (cMaxU >= halfW - edgeTol && cMinU > -halfW + 12) {
    openEdge = 'right';
  }

  const resolvedCutH = openEdge === 'bottom' ? Math.round(cMaxV - -halfH) : openEdge === 'top' ? Math.round(halfH - cMinV) : cutH;
  const resolvedCutW = openEdge === 'left' ? Math.round(cMaxU - -halfW) : openEdge === 'right' ? Math.round(halfW - cMinU) : cutW;
  const xMm = Math.round((cMinU + cMaxU) / 2);
  const yMm = Math.round((cMinV + cMaxV) / 2);

  const style: ArchCutoutStyle = options.archStyle ?? 'semicircle';
  const suggestedRise =
    style === 'semicircle'
      ? Math.round(resolvedCutW / 2)
      : style === 'segmental'
        ? Math.round(resolvedCutW * 0.24)
        : style === 'gothic'
          ? Math.round(resolvedCutW * 0.58)
          : Math.round(resolvedCutW * 0.34);

  const cutout: PartCutout = {
    id: `cut_reg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    shape: options.shape,
    xMm,
    yMm,
    widthMm: Math.max(20, Math.min(faceW - 8, resolvedCutW)),
    heightMm: Math.max(20, Math.min(faceH - 8, resolvedCutH)),
    archStyle: options.shape === 'arch' ? style : undefined,
    archRiseMm:
      options.shape === 'arch'
        ? Math.min(Math.max(20, resolvedCutH - 10), Math.max(20, suggestedRise))
        : undefined,
    openEdge: openEdge !== 'none' ? openEdge : undefined,
    label: options.shape === 'arch' ? 'Wejście łukowe (Obszar 3D)' : 'Otwór (Obszar 3D)',
  };

  return {
    patch: {
      cutouts: [...(targetPart.cutouts ?? []), cutout],
    },
    message: `Wycięto ${options.shape === 'arch' ? 'łuk' : 'otwór'} ${cutout.widthMm} × ${cutout.heightMm} mm w płycie „${targetPart.name}”.`,
  };
}



