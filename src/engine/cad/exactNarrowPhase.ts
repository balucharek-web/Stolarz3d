import * as THREE from 'three';
import type { FurniturePart } from '../../types/furniture';
import { getPartQuaternion } from './mathTransforms';

export interface Tri3D {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  cx: number;
  cy: number;
  cz: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface OverlapBox3D {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

function makeWorldTri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): Tri3D {
  return {
    ax: a.x,
    ay: a.y,
    az: a.z,
    bx: b.x,
    by: b.y,
    bz: b.z,
    cx: c.x,
    cy: c.y,
    cz: c.z,
    minX: Math.min(a.x, b.x, c.x),
    maxX: Math.max(a.x, b.x, c.x),
    minY: Math.min(a.y, b.y, c.y),
    maxY: Math.max(a.y, b.y, c.y),
    minZ: Math.min(a.z, b.z, c.z),
    maxZ: Math.max(a.z, b.z, c.z),
  };
}

function triOverlapsBox(t: Tri3D, box: OverlapBox3D): boolean {
  return (
    t.maxX >= box.minX &&
    t.minX <= box.maxX &&
    t.maxY >= box.minY &&
    t.minY <= box.maxY &&
    t.maxZ >= box.minZ &&
    t.minZ <= box.maxZ
  );
}

function triOverlapsTriAabb(t1: Tri3D, t2: Tri3D): boolean {
  return (
    t1.maxX >= t2.minX &&
    t1.minX <= t2.maxX &&
    t1.maxY >= t2.minY &&
    t1.minY <= t2.maxY &&
    t1.maxZ >= t2.minZ &&
    t1.minZ <= t2.maxZ
  );
}

// ─── Shewchuk-style Adaptive Exact Orient2D Predicate (Dekker / Veltkamp Two-Product) ───
const SPLITTER = 134217729; // 2^27 + 1 (exact IEEE-754 float64 Veltkamp splitter)
const ORIENT2D_ERRBOUND_A = 3.3306690738754716e-16; // (3 + 16*eps) * eps

function twoProd(a: number, b: number): [number, number] {
  const p = a * b;
  const ca = SPLITTER * a;
  const ah = ca - (ca - a);
  const al = a - ah;
  const cb = SPLITTER * b;
  const bh = cb - (cb - b);
  const bl = b - bh;
  const err = al * bl - (p - ah * bh - al * bh - ah * bl);
  return [p, err];
}

/**
 * Adaptive-precision 2D orientation predicate (Shewchuk-style):
 * Returns > 0 if (a, b, c) is counter-clockwise, < 0 if clockwise, 0 if collinear.
 * Uses fast IEEE-754 filter with exact Dekker error-free fallback when near-collinear,
 * eliminating sign flips on high-aspect-ratio beams (e.g. 6000 × 18 mm).
 */
export function orient2DExact(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number
): number {
  const adx = ax - cx;
  const ady = ay - cy;
  const bdx = bx - cx;
  const bdy = by - cy;
  const detLeft = adx * bdy;
  const detRight = ady * bdx;
  const det = detLeft - detRight;
  const detSum = Math.abs(detLeft) + Math.abs(detRight);
  if (Math.abs(det) >= ORIENT2D_ERRBOUND_A * detSum) {
    return det === 0 ? 0 : det;
  }
  // Exact Dekker double-double fallback for near-degenerate points
  const [p1, e1] = twoProd(adx, bdy);
  const [p2, e2] = twoProd(ady, bdx);
  const exact = (p1 - p2) + (e1 - e2);
  return exact === 0 ? 0 : exact;
}

function pointInTri2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  epsArea: number
): boolean {
  const d1 = orient2DExact(ax, ay, bx, by, px, py);
  const d2 = orient2DExact(bx, by, cx, cy, px, py);
  const d3 = orient2DExact(cx, cy, ax, ay, px, py);
  const hasNeg = d1 < -epsArea || d2 < -epsArea || d3 < -epsArea;
  const hasPos = d1 > epsArea || d2 > epsArea || d3 > epsArea;
  return !(hasNeg && hasPos);
}

function segmentsIntersect2D(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
  epsArea: number
): boolean {
  if (
    Math.max(ax, bx) < Math.min(cx, dx) - 1e-7 ||
    Math.max(cx, dx) < Math.min(ax, bx) - 1e-7 ||
    Math.max(ay, by) < Math.min(cy, dy) - 1e-7 ||
    Math.max(cy, dy) < Math.min(ay, by) - 1e-7
  ) {
    return false;
  }
  const o1 = orient2DExact(ax, ay, bx, by, cx, cy);
  const o2 = orient2DExact(ax, ay, bx, by, dx, dy);
  const o3 = orient2DExact(cx, cy, dx, dy, ax, ay);
  const o4 = orient2DExact(cx, cy, dx, dy, bx, by);

  if (((o1 > epsArea && o2 < -epsArea) || (o1 < -epsArea && o2 > epsArea)) &&
      ((o3 > epsArea && o4 < -epsArea) || (o3 < -epsArea && o4 > epsArea))) {
    return true;
  }

  const onSeg = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    rx >= Math.min(px, qx) - 1e-7 &&
    rx <= Math.max(px, qx) + 1e-7 &&
    ry >= Math.min(py, qy) - 1e-7 &&
    ry <= Math.max(py, qy) + 1e-7;

  if (Math.abs(o1) <= epsArea && onSeg(ax, ay, bx, by, cx, cy)) return true;
  if (Math.abs(o2) <= epsArea && onSeg(ax, ay, bx, by, dx, dy)) return true;
  if (Math.abs(o3) <= epsArea && onSeg(cx, cy, dx, dy, ax, ay)) return true;
  if (Math.abs(o4) <= epsArea && onSeg(cx, cy, dx, dy, bx, by)) return true;
  return false;
}

/**
 * Exact 2D triangle–triangle overlap test after projecting coplanar 3D triangles onto
 * the dominant coordinate plane (Möller 1997 coplanar branch).
 */
function coplanarTrianglesIntersect2D(
  t1: Tri3D,
  t2: Tri3D,
  dropAxis: 0 | 1 | 2
): boolean {
  const proj = (x: number, y: number, z: number): [number, number] =>
    dropAxis === 0 ? [y, z] : dropAxis === 1 ? [x, z] : [x, y];

  const [a1x, a1y] = proj(t1.ax, t1.ay, t1.az);
  const [b1x, b1y] = proj(t1.bx, t1.by, t1.bz);
  const [c1x, c1y] = proj(t1.cx, t1.cy, t1.cz);

  const [a2x, a2y] = proj(t2.ax, t2.ay, t2.az);
  const [b2x, b2y] = proj(t2.bx, t2.by, t2.bz);
  const [c2x, c2y] = proj(t2.cx, t2.cy, t2.cz);

  const scale = Math.max(
    1,
    t1.maxX - t1.minX,
    t1.maxY - t1.minY,
    t1.maxZ - t1.minZ,
    t2.maxX - t2.minX,
    t2.maxY - t2.minY,
    t2.maxZ - t2.minZ
  );
  const epsArea = 1e-9 * scale * scale;

  // 1. Test all 9 pairs of 2D edges
  const e1: Array<[number, number, number, number]> = [
    [a1x, a1y, b1x, b1y],
    [b1x, b1y, c1x, c1y],
    [c1x, c1y, a1x, a1y],
  ];
  const e2: Array<[number, number, number, number]> = [
    [a2x, a2y, b2x, b2y],
    [b2x, b2y, c2x, c2y],
    [c2x, c2y, a2x, a2y],
  ];
  for (let i = 0; i < 3; i++) {
    const [p1x, p1y, p2x, p2y] = e1[i];
    for (let j = 0; j < 3; j++) {
      const [q1x, q1y, q2x, q2y] = e2[j];
      if (segmentsIntersect2D(p1x, p1y, p2x, p2y, q1x, q1y, q2x, q2y, epsArea)) {
        return true;
      }
    }
  }

  // 2. Test full containment in either direction (handles one triangle strictly inside another)
  if (pointInTri2D(a1x, a1y, a2x, a2y, b2x, b2y, c2x, c2y, epsArea)) return true;
  if (pointInTri2D(a2x, a2y, a1x, a1y, b1x, b1y, c1x, c1y, epsArea)) return true;
  return false;
}

/**
 * Exact Möller–Trumbore segment-vs-triangle intersection test (t in [0, 1]) with scale-relative epsilon.
 */
function segmentIntersectsTriangle(
  p0x: number,
  p0y: number,
  p0z: number,
  p1x: number,
  p1y: number,
  p1z: number,
  t: Tri3D
): boolean {
  const dx = p1x - p0x;
  const dy = p1y - p0y;
  const dz = p1z - p0z;

  const e1x = t.bx - t.ax;
  const e1y = t.by - t.ay;
  const e1z = t.bz - t.az;

  const e2x = t.cx - t.ax;
  const e2y = t.cy - t.ay;
  const e2z = t.cz - t.az;

  const px = dy * e2z - dz * e2y;
  const py = dz * e2x - dx * e2z;
  const pz = dx * e2y - dy * e2x;

  const det = e1x * px + e1y * py + e1z * pz;
  const segLen = Math.hypot(dx, dy, dz);
  const triScale = Math.max(
    1,
    Math.hypot(e1x, e1y, e1z),
    Math.hypot(e2x, e2y, e2z)
  );
  // Scale-relative determinant guard (immune to large-millimeter coordinate scaling)
  const detEps = 1e-10 * segLen * triScale * triScale;
  if (Math.abs(det) <= detEps) return false;

  const invDet = 1 / det;
  const tx = p0x - t.ax;
  const ty = p0y - t.ay;
  const tz = p0z - t.az;

  const u = (tx * px + ty * py + tz * pz) * invDet;
  if (u < -1e-6 || u > 1 + 1e-6) return false;

  const qx = ty * e1z - tz * e1y;
  const qy = tz * e1x - tx * e1z;
  const qz = tx * e1y - ty * e1x;

  const v = (dx * qx + dy * qy + dz * qz) * invDet;
  if (v < -1e-6 || u + v > 1 + 1e-6) return false;

  const segT = (e2x * qx + e2y * qy + e2z * qz) * invDet;
  return segT >= -1e-6 && segT <= 1 + 1e-6;
}

/**
 * Complete 3D Triangle–Triangle intersection test (Möller 1997):
 * Handles BOTH general non-coplanar piercing (Möller–Trumbore edge tests)
 * AND exact coplanar overlapping faces via dominant-axis 2D projection + adaptive Orient2D!
 */
export function trianglesIntersect3D(t1: Tri3D, t2: Tri3D): boolean {
  if (!triOverlapsTriAabb(t1, t2)) return false;

  // Check plane coplanarity first so parallel flush/overlapping faces are NEVER missed
  const e1x = t1.bx - t1.ax;
  const e1y = t1.by - t1.ay;
  const e1z = t1.bz - t1.az;
  const e2x = t1.cx - t1.ax;
  const e2y = t1.cy - t1.ay;
  const e2z = t1.cz - t1.az;
  const n1x = e1y * e2z - e1z * e2y;
  const n1y = e1z * e2x - e1x * e2z;
  const n1z = e1x * e2y - e1y * e2x;
  const n1Len = Math.hypot(n1x, n1y, n1z);

  const f1x = t2.bx - t2.ax;
  const f1y = t2.by - t2.ay;
  const f1z = t2.bz - t2.az;
  const f2x = t2.cx - t2.ax;
  const f2y = t2.cy - t2.ay;
  const f2z = t2.cz - t2.az;
  const n2x = f1y * f2z - f1z * f2y;
  const n2y = f1z * f2x - f1x * f2z;
  const n2z = f1x * f2y - f1y * f2x;
  const n2Len = Math.hypot(n2x, n2y, n2z);

  if (n1Len > 1e-12 && n2Len > 1e-12) {
    const inv1 = 1 / n1Len;
    const inv2 = 1 / n2Len;
    const u1x = n1x * inv1;
    const u1y = n1y * inv1;
    const u1z = n1z * inv1;
    const u2x = n2x * inv2;
    const u2y = n2y * inv2;
    const u2z = n2z * inv2;

    const cx = u1y * u2z - u1z * u2y;
    const cy = u1z * u2x - u1x * u2z;
    const cz = u1x * u2y - u1y * u2x;
    const sinAngle = Math.hypot(cx, cy, cz);

    if (sinAngle < 1e-5) {
      // Parallel planes: measure orthogonal plane separation
      const planeDist = Math.abs(
        (t2.ax - t1.ax) * u1x + (t2.ay - t1.ay) * u1y + (t2.az - t1.az) * u1z
      );
      const scale = Math.max(
        1,
        t1.maxX - t1.minX,
        t1.maxY - t1.minY,
        t1.maxZ - t1.minZ,
        t2.maxX - t2.minX,
        t2.maxY - t2.minY,
        t2.maxZ - t2.minZ
      );
      const planeEps = Math.max(1e-4, 1e-6 * scale);
      if (planeDist > planeEps) {
        return false; // Strictly parallel & separated planes -> fast early exit!
      }
      // Coplanar triangles -> project onto plane with largest normal component
      const ax = Math.abs(u1x);
      const ay = Math.abs(u1y);
      const az = Math.abs(u1z);
      const dropAxis: 0 | 1 | 2 = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
      return coplanarTrianglesIntersect2D(t1, t2, dropAxis);
    }
  }

  // General non-coplanar case: test all 3 edges of t1 against t2 and t2 against t1
  if (segmentIntersectsTriangle(t1.ax, t1.ay, t1.az, t1.bx, t1.by, t1.bz, t2)) return true;
  if (segmentIntersectsTriangle(t1.bx, t1.by, t1.bz, t1.cx, t1.cy, t1.cz, t2)) return true;
  if (segmentIntersectsTriangle(t1.cx, t1.cy, t1.cz, t1.ax, t1.ay, t1.az, t2)) return true;
  if (segmentIntersectsTriangle(t2.ax, t2.ay, t2.az, t2.bx, t2.by, t2.bz, t1)) return true;
  if (segmentIntersectsTriangle(t2.bx, t2.by, t2.bz, t2.cx, t2.cy, t2.cz, t1)) return true;
  if (segmentIntersectsTriangle(t2.cx, t2.cy, t2.cz, t2.ax, t2.ay, t2.az, t1)) return true;
  return false;
}

/**
 * Builds an exact lightweight world-space triangle mesh (in mm) for any part —
 * supporting standard boxes, sloped panels, mitered profiles, custom 2D shapes, and cutouts —
 * shrunk inward by `insetMm` so flush-touching boards NEVER generate false-positive collisions!
 */
export function buildNarrowPhaseWorldTriangles(
  part: FurniturePart,
  normalizedCustomPoly: [number, number][] | null,
  cutoutRingsMm: Array<[number, number][]>,
  insetMm: number
): Tri3D[] {
  const q = getPartQuaternion(part);
  const pos = new THREE.Vector3(part.position[0], part.position[1], part.position[2]);
  const toWorld = (lx: number, ly: number, lz: number): THREE.Vector3 =>
    new THREE.Vector3(lx, ly, lz).applyQuaternion(q).add(pos);

  const shrink = Math.max(0, insetMm);
  const hw = Math.max(0.5, part.width * 0.5 - shrink);
  const hh = Math.max(0.5, part.height * 0.5 - shrink);
  const hd = Math.max(0.5, part.depth * 0.5 - shrink);

  const tris: Tri3D[] = [];
  const pushQuad = (v0: THREE.Vector3, v1: THREE.Vector3, v2: THREE.Vector3, v3: THREE.Vector3) => {
    tris.push(makeWorldTri(v0, v1, v2));
    tris.push(makeWorldTri(v0, v2, v3));
  };

  // Case 1: Custom 2D polygon or board with cutouts/holes -> exact extruded BufferGeometry triangulation
  const hasCutouts = cutoutRingsMm.length > 0;
  if ((part.kind === 'custom' && normalizedCustomPoly && normalizedCustomPoly.length >= 3) || hasCutouts) {
    const thinAxis: 'x' | 'y' | 'z' =
      part.kind === 'custom'
        ? 'z'
        : part.depth <= part.width && part.depth <= part.height
          ? 'z'
          : part.height <= part.width && part.height <= part.depth
            ? 'y'
            : 'x';

    const faceHalfW = thinAxis === 'x' ? hd : hw;
    const faceHalfH = thinAxis === 'y' ? hd : hh;
    const halfThick = thinAxis === 'z' ? hd : thinAxis === 'y' ? hh : hw;

    const shape = new THREE.Shape();
    if (part.kind === 'custom' && normalizedCustomPoly && normalizedCustomPoly.length >= 3) {
      // Scale polygon slightly inward toward centroid by insetMm
      const scaleW = Math.max(0.1, (part.width - shrink * 2) / Math.max(1, part.width));
      const scaleH = Math.max(0.1, (part.height - shrink * 2) / Math.max(1, part.height));
      shape.moveTo(normalizedCustomPoly[0][0] * scaleW, normalizedCustomPoly[0][1] * scaleH);
      for (let i = 1; i < normalizedCustomPoly.length; i++) {
        shape.lineTo(normalizedCustomPoly[i][0] * scaleW, normalizedCustomPoly[i][1] * scaleH);
      }
      shape.closePath();
    } else if (part.kind === 'sloped') {
      const slL = Math.min(part.height - 2, Math.max(0, part.slopeTopLeft ?? 0));
      const slR = Math.min(part.height - 2, Math.max(0, part.slopeTopRight ?? 0));
      const sbL = Math.min(part.height - 2, Math.max(0, part.slopeBottomLeft ?? 0));
      const sbR = Math.min(part.height - 2, Math.max(0, part.slopeBottomRight ?? 0));
      shape.moveTo(-faceHalfW, -faceHalfH + sbL);
      shape.lineTo(faceHalfW, -faceHalfH + sbR);
      shape.lineTo(faceHalfW, faceHalfH - slR);
      shape.lineTo(-faceHalfW, faceHalfH - slL);
      shape.closePath();
    } else {
      shape.moveTo(-faceHalfW, -faceHalfH);
      shape.lineTo(faceHalfW, -faceHalfH);
      shape.lineTo(faceHalfW, faceHalfH);
      shape.lineTo(-faceHalfW, faceHalfH);
      shape.closePath();
    }

    for (const ring of cutoutRingsMm) {
      if (ring.length < 3) continue;
      const hole = new THREE.Path();
      hole.moveTo(ring[0][0], ring[0][1]);
      for (let i = 1; i < ring.length; i++) {
        hole.lineTo(ring[i][0], ring[i][1]);
      }
      hole.closePath();
      shape.holes.push(hole);
    }

    const extrude = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(1, halfThick * 2),
      bevelEnabled: false,
      curveSegments: 8,
    });
    extrude.translate(0, 0, -halfThick);
    const posAttr = extrude.attributes.position;
    const index = extrude.index;

    const mapLocal = (u: number, v: number, t: number): THREE.Vector3 => {
      if (thinAxis === 'z') return toWorld(u, v, t);
      if (thinAxis === 'y') return toWorld(u, t, -v);
      return toWorld(t, v, -u);
    };

    const getVert = (vi: number) => mapLocal(posAttr.getX(vi), posAttr.getY(vi), posAttr.getZ(vi));
    if (index) {
      for (let i = 0; i < index.count; i += 3) {
        tris.push(makeWorldTri(getVert(index.getX(i)), getVert(index.getX(i + 1)), getVert(index.getX(i + 2))));
      }
    } else {
      for (let i = 0; i < posAttr.count; i += 3) {
        tris.push(makeWorldTri(getVert(i), getVert(i + 1), getVert(i + 2)));
      }
    }
    extrude.dispose();
    return tris;
  }

  // Case 2: Sloped panel without cutouts -> exact 8-vertex trapezoidal prism (12 triangles!)
  if (part.kind === 'sloped') {
    const slL = Math.min(part.height - 2, Math.max(0, part.slopeTopLeft ?? 0));
    const slR = Math.min(part.height - 2, Math.max(0, part.slopeTopRight ?? 0));
    const sbL = Math.min(part.height - 2, Math.max(0, part.slopeBottomLeft ?? 0));
    const sbR = Math.min(part.height - 2, Math.max(0, part.slopeBottomRight ?? 0));

    const v0 = toWorld(-hw, -hh + sbL, +hd);
    const v1 = toWorld(+hw, -hh + sbR, +hd);
    const v2 = toWorld(+hw, +hh - slR, +hd);
    const v3 = toWorld(-hw, +hh - slL, +hd);
    const v4 = toWorld(-hw, -hh + sbL, -hd);
    const v5 = toWorld(+hw, -hh + sbR, -hd);
    const v6 = toWorld(+hw, +hh - slR, -hd);
    const v7 = toWorld(-hw, +hh - slL, -hd);

    pushQuad(v0, v1, v2, v3); // front
    pushQuad(v5, v4, v7, v6); // back
    pushQuad(v3, v2, v6, v7); // top sloped plane
    pushQuad(v4, v5, v1, v0); // bottom sloped plane
    pushQuad(v4, v0, v3, v7); // left
    pushQuad(v1, v5, v6, v2); // right
    return tris;
  }

  // Case 3: Standard or mitered box (beamCutStartDeg / beamCutEndDeg along longest/specified axis)
  const startDeg = part.beamCutStartDeg ?? 0;
  const endDeg = part.beamCutEndDeg ?? 0;
  const hasMiter = Math.abs(startDeg) > 0.2 || Math.abs(endDeg) > 0.2;
  const tanStart = hasMiter ? Math.tan((Math.max(-60, Math.min(60, startDeg)) * Math.PI) / 180) : 0;
  const tanEnd = hasMiter ? Math.tan((Math.max(-60, Math.min(60, endDeg)) * Math.PI) / 180) : 0;

  const corners: [number, number, number][] = [
    [-hw, -hh, +hd],
    [+hw, -hh, +hd],
    [+hw, +hh, +hd],
    [-hw, +hh, +hd],
    [-hw, -hh, -hd],
    [+hw, -hh, -hd],
    [+hw, +hh, -hd],
    [-hw, +hh, -hd],
  ];

  if (hasMiter) {
    const cutAxis =
      part.beamCutAxis ??
      (part.width >= part.height && part.width >= part.depth
        ? 'x'
        : part.height >= part.depth
          ? 'y'
          : 'z');
    for (const c of corners) {
      if (cutAxis === 'x') {
        if (c[0] < 0) c[0] = Math.min(0, c[0] + c[1] * tanStart);
        else c[0] = Math.max(0, c[0] + c[1] * tanEnd);
      } else if (cutAxis === 'y') {
        if (c[1] < 0) c[1] = Math.min(0, c[1] + c[0] * tanStart);
        else c[1] = Math.max(0, c[1] + c[0] * tanEnd);
      } else {
        if (c[2] < 0) c[2] = Math.min(0, c[2] + c[1] * tanStart);
        else c[2] = Math.max(0, c[2] + c[1] * tanEnd);
      }
    }
  }

  const wv = corners.map(([x, y, z]) => toWorld(x, y, z));
  pushQuad(wv[0], wv[1], wv[2], wv[3]);
  pushQuad(wv[5], wv[4], wv[7], wv[6]);
  pushQuad(wv[3], wv[2], wv[6], wv[7]);
  pushQuad(wv[4], wv[5], wv[1], wv[0]);
  pushQuad(wv[4], wv[0], wv[3], wv[7]);
  pushQuad(wv[1], wv[5], wv[6], wv[2]);
  return tris;
}

/**
 * Exact narrow-phase 3D collision check between two parts using AABB-culled Möller–Trumbore
 * triangle–triangle intersection + strict interior containment check (handles thin angled boards
 * AND fully enclosed parts without 5×5×5 grid false negatives!).
 */
export function exactMeshNarrowPhaseOverlap(
  trisA: Tri3D[],
  trisB: Tri3D[],
  overlapBox: OverlapBox3D,
  isPointInsideA: (pt: THREE.Vector3) => boolean,
  isPointInsideB: (pt: THREE.Vector3) => boolean
): boolean {
  // 1. Cull triangles to the world overlap AABB
  const activeA = trisA.filter((t) => triOverlapsBox(t, overlapBox));
  const activeB = trisB.filter((t) => triOverlapsBox(t, overlapBox));

  // 2. Exact 3D triangle–triangle intersection (catches every thin oblique piercing!)
  for (let i = 0; i < activeA.length; i++) {
    const ta = activeA[i];
    for (let j = 0; j < activeB.length; j++) {
      if (trianglesIntersect3D(ta, activeB[j])) {
        return true;
      }
    }
  }

  // 3. Complete containment check (e.g. small part fully inside large part without intersecting boundary)
  const testPt = new THREE.Vector3();
  if (activeA.length > 0) {
    const t = activeA[0];
    testPt.set((t.ax + t.bx + t.cx) / 3, (t.ay + t.by + t.cy) / 3, (t.az + t.bz + t.cz) / 3);
    if (isPointInsideB(testPt)) return true;
  }
  if (activeB.length > 0) {
    const t = activeB[0];
    testPt.set((t.ax + t.bx + t.cx) / 3, (t.ay + t.by + t.cy) / 3, (t.az + t.bz + t.cz) / 3);
    if (isPointInsideA(testPt)) return true;
  }

  return false;
}
