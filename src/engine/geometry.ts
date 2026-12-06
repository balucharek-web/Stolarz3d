import * as THREE from 'three';
import {
  ArchCutoutStyle,
  Fastener,
  FurniturePart,
  PartCutout,
  ScrewType,
} from '../types/furniture';
import {
  auditSingleFastener,
  computeJointZones,
  getPartWorldBox,
  isWorldPointInsidePart,
  type FastenerAuditStatus,
  type WorldBox,
} from './carpentry';
import {
  buildDoorHingeCupsGroup,
  inferInnerFaceDirection,
} from './hardware3D';
import { buildSanitaryToilet3D, isSanitaryToiletType } from './sanitary3D';
import { buildExtendedAppliance3D } from './appliances3D';

export const MM_TO_M = 0.001;
export const M_TO_MM = 1000;

function hashPartUvOffset(seedStr?: string): [number, number] {
  if (!seedStr) return [0, 0];
  let h1 = 2166136261;
  let h2 = 16777619;
  for (let i = 0; i < seedStr.length; i++) {
    const c = seedStr.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ (c + i * 31), 2246822519);
  }
  return [((h1 >>> 0) % 997) / 997, ((h2 >>> 0) % 991) / 991];
}

/**
 * Re-project box-planar UVs onto a BufferGeometry so wood/OSB textures keep real-world scale
 * (1 seamless synthesized sheet tile = 1250mm), each board gets a unique deterministic UV crop
 * (zero cloned look between adjacent shelves/doors!), and thin cut edges show crisp veneer layers.
 */
function applyWorldScaleUVs(
  geometry: THREE.BufferGeometry,
  rotateGrain = false,
  boardDimsM?: [number, number, number],
  forcedThinAxis?: 'x' | 'y' | 'z',
  partId?: string,
  isProfile = false
) {
  const pos = geometry.attributes.position;
  const norm = geometry.attributes.normal;
  if (!pos || !norm) return;

  const uvArray = new Float32Array(pos.count * 2);
  const scale = 1 / 1.25; // 1250mm per seamless sheet tile
  const [offU, offV] = hashPartUvOffset(partId);

  // Determine which local axis is the thin board thickness (if any)
  const wM = boardDimsM ? boardDimsM[0] : 1;
  const hM = boardDimsM ? boardDimsM[1] : 1;
  const dM = boardDimsM ? boardDimsM[2] : 1;
  const thinAxis =
    forcedThinAxis ??
    (dM <= wM && dM <= hM ? 'z' : hM <= wM && hM <= dM ? 'y' : 'x');
  const thinThickness =
    forcedThinAxis === 'z'
      ? Math.max(0.008, dM)
      : forcedThinAxis === 'y'
        ? Math.max(0.008, hM)
        : forcedThinAxis === 'x'
          ? Math.max(0.008, wM)
          : Math.max(0.008, Math.min(wM, hM, dM));

  // For structural posts/profiles (e.g. 40x1600x40), project uniform world-scale UVs along the longest axis on all 4 sides
  if (isProfile) {
    const longAxis = hM >= wM && hM >= dM ? 'y' : wM >= dM ? 'x' : 'z';
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const nx = Math.abs(norm.getX(i));
      const ny = Math.abs(norm.getY(i));
      const nz = Math.abs(norm.getZ(i));

      let u: number;
      let v: number;
      if (nz >= nx && nz >= ny) {
        u = longAxis === 'y' ? y * scale : x * scale;
        v = longAxis === 'y' ? x * scale : y * scale;
      } else if (ny >= nx && ny >= nz) {
        u = longAxis === 'z' ? z * scale : x * scale;
        v = longAxis === 'z' ? x * scale : z * scale;
      } else {
        u = longAxis === 'y' ? y * scale : z * scale;
        v = longAxis === 'y' ? z * scale : y * scale;
      }
      if (rotateGrain) {
        uvArray[i * 2] = v + offU;
        uvArray[i * 2 + 1] = u + offV;
      } else {
        uvArray[i * 2] = u + offU;
        uvArray[i * 2 + 1] = v + offV;
      }
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvArray, 2));
    return;
  }

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const nz = Math.abs(norm.getZ(i));

    let u: number;
    let v: number;

    if (nz >= nx && nz >= ny) {
      if (thinAxis === 'y') {
        // Horizontal shelf front/back cut edge -> map V across thickness Y
        u = x * scale;
        v = (y / thinThickness) + 0.5;
      } else if (thinAxis === 'x') {
        // Vertical side panel front/back cut edge -> map V across thickness X
        u = y * scale;
        v = (x / thinThickness) + 0.5;
      } else {
        u = x * scale;
        v = y * scale;
      }
    } else if (ny >= nx && ny >= nz) {
      if (thinAxis === 'z') {
        // Top/bottom edge of Z-thin panel -> map V across thickness Z
        u = x * scale;
        v = (z / thinThickness) + 0.5;
      } else if (thinAxis === 'x') {
        u = z * scale;
        v = (x / thinThickness) + 0.5;
      } else {
        u = x * scale;
        v = z * scale;
      }
    } else {
      if (thinAxis === 'z') {
        // Left/right edge of Z-thin panel -> map V across thickness Z
        u = y * scale;
        v = (z / thinThickness) + 0.5;
      } else if (thinAxis === 'y') {
        u = z * scale;
        v = (y / thinThickness) + 0.5;
      } else {
        u = z * scale;
        v = y * scale;
      }
    }

    const isPrimaryFace =
      (thinAxis === 'z' && nz >= nx && nz >= ny) ||
      (thinAxis === 'y' && ny >= nx && ny >= nz) ||
      (thinAxis === 'x' && nx >= ny && nx >= nz);

    if (rotateGrain && isPrimaryFace) {
      uvArray[i * 2] = v + offU;
      uvArray[i * 2 + 1] = u + offV;
    } else if (isPrimaryFace) {
      uvArray[i * 2] = u + offU;
      uvArray[i * 2 + 1] = v + offV;
    } else {
      uvArray[i * 2] = u + offU;
      uvArray[i * 2 + 1] = v;
    }
  }

  geometry.setAttribute('uv', new THREE.BufferAttribute(uvArray, 2));
}

/**
 * Group triangles into materialIndex 0 (broad board faces) vs materialIndex 1 (thin cut edges)
 * so multi-material boards like birch plywood and OSB-3 render authentic cut edges on horizontal
 * shelves, vertical side walls, and sloped panels alike.
 */
function assignFaceEdgeGroups(
  geometry: THREE.BufferGeometry,
  dimsM: [number, number, number],
  forcedThinAxis?: 'x' | 'y' | 'z',
  isProfile = false
) {
  const norm = geometry.attributes.normal;
  if (!norm || geometry.index) return;

  const [wM, hM, dM] = dimsM;
  const thinAxis =
    forcedThinAxis ??
    (dM <= wM && dM <= hM ? 'z' : hM <= wM && hM <= dM ? 'y' : 'x');

  const triCount = Math.floor(norm.count / 3);
  if (triCount === 0) return;

  geometry.clearGroups();
  if (isProfile) {
    geometry.addGroup(0, triCount * 3, 0);
    return;
  }

  let runStart = 0;
  let runMat = -1;

  for (let t = 0; t < triCount; t++) {
    const v0 = t * 3;
    const nx = Math.abs(norm.getX(v0) + norm.getX(v0 + 1) + norm.getX(v0 + 2));
    const ny = Math.abs(norm.getY(v0) + norm.getY(v0 + 1) + norm.getY(v0 + 2));
    const nz = Math.abs(norm.getZ(v0) + norm.getZ(v0 + 1) + norm.getZ(v0 + 2));

    const isFace =
      (thinAxis === 'z' && nz >= nx && nz >= ny) ||
      (thinAxis === 'y' && ny >= nx && ny >= nz) ||
      (thinAxis === 'x' && nx >= ny && nx >= nz);

    const matIdx = isFace ? 0 : 1;
    if (runMat === -1) {
      runMat = matIdx;
      runStart = 0;
    } else if (matIdx !== runMat) {
      geometry.addGroup(runStart * 3, (t - runStart) * 3, runMat);
      runStart = t;
      runMat = matIdx;
    }
  }
  if (runMat !== -1) {
    geometry.addGroup(runStart * 3, (triCount - runStart) * 3, runMat);
  }
}

/**
 * Computes Face-Weighted Crease-Angle Smooth Normals on non-indexed ExtrudeGeometry:
 * - Preserves vertex count & triangle order (zero impact on UVs or multi-material groups).
 * - Smoothly interpolates normals across curved arches, rounded corners, bullnose edges, CNC holes,
 *   and multi-segment bevels (angle <= creaseAngleDeg), using triangle area weighting so large flat
 *   cabinet faces stay completely flat (no pillowy shading!) while bevels catch soft specular highlights.
 * - Keeps sharp mechanical edges (> creaseAngleDeg, e.g. 90° corners & miter cuts) razor-crisp.
 */
function computeSmoothCreaseNormals(
  geometry: THREE.BufferGeometry,
  creaseAngleDeg = 42
): void {
  const pos = geometry.attributes.position;
  if (!pos || geometry.index) {
    geometry.computeVertexNormals();
    return;
  }
  const vertCount = pos.count;
  const triCount = Math.floor(vertCount / 3);
  if (triCount === 0) return;

  const cosThreshold = Math.cos((creaseAngleDeg * Math.PI) / 180);

  // Per-triangle area-weighted normal (raw cross product) and unit face normal
  const faceAreaN = new Float32Array(triCount * 3);
  const faceUnitN = new Float32Array(triCount * 3);

  // Spatial bucket mapping quantized position -> list of triangle indices touching that vertex
  const buckets = new Map<string, number[]>();
  const vertKeys = new Array<string>(vertCount);

  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3;
    const i1 = i0 + 1;
    const i2 = i0 + 2;

    const ax = pos.getX(i0), ay = pos.getY(i0), az = pos.getZ(i0);
    const bx = pos.getX(i1), by = pos.getY(i1), bz = pos.getZ(i1);
    const cx = pos.getX(i2), cy = pos.getY(i2), cz = pos.getZ(i2);

    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;

    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);

    const t3 = t * 3;
    faceAreaN[t3] = nx;
    faceAreaN[t3 + 1] = ny;
    faceAreaN[t3 + 2] = nz;
    if (len > 1e-12) {
      faceUnitN[t3] = nx / len;
      faceUnitN[t3 + 1] = ny / len;
      faceUnitN[t3 + 2] = nz / len;
    }

    const k0 = `${Math.round(ax * 1e4)},${Math.round(ay * 1e4)},${Math.round(az * 1e4)}`;
    const k1 = `${Math.round(bx * 1e4)},${Math.round(by * 1e4)},${Math.round(bz * 1e4)}`;
    const k2 = `${Math.round(cx * 1e4)},${Math.round(cy * 1e4)},${Math.round(cz * 1e4)}`;
    vertKeys[i0] = k0;
    vertKeys[i1] = k1;
    vertKeys[i2] = k2;

    let b0 = buckets.get(k0);
    if (!b0) { b0 = []; buckets.set(k0, b0); }
    b0.push(t);

    let b1 = buckets.get(k1);
    if (!b1) { b1 = []; buckets.set(k1, b1); }
    b1.push(t);

    let b2 = buckets.get(k2);
    if (!b2) { b2 = []; buckets.set(k2, b2); }
    b2.push(t);
  }

  const outNormals = new Float32Array(vertCount * 3);
  for (let t = 0; t < triCount; t++) {
    const t3 = t * 3;
    const fnx = faceUnitN[t3];
    const fny = faceUnitN[t3 + 1];
    const fnz = faceUnitN[t3 + 2];

    for (let c = 0; c < 3; c++) {
      const vi = t * 3 + c;
      const adj = buckets.get(vertKeys[vi]);
      let sx = 0, sy = 0, sz = 0;
      if (adj) {
        for (let k = 0; k < adj.length; k++) {
          const nt = adj[k];
          const nt3 = nt * 3;
          const dot =
            fnx * faceUnitN[nt3] +
            fny * faceUnitN[nt3 + 1] +
            fnz * faceUnitN[nt3 + 2];
          if (dot >= cosThreshold) {
            sx += faceAreaN[nt3];
            sy += faceAreaN[nt3 + 1];
            sz += faceAreaN[nt3 + 2];
          }
        }
      }
      const slen = Math.hypot(sx, sy, sz);
      const o3 = vi * 3;
      if (slen > 1e-12) {
        outNormals[o3] = sx / slen;
        outNormals[o3 + 1] = sy / slen;
        outNormals[o3 + 2] = sz / slen;
      } else {
        outNormals[o3] = fnx;
        outNormals[o3 + 1] = fny;
        outNormals[o3 + 2] = fnz;
      }
    }
  }

  geometry.setAttribute('normal', new THREE.BufferAttribute(outNormals, 3));
}

/**
 * Samples a smooth 2D arch curve from left spring point `(cx - halfSpan, ySpring)`
 * over apex `(cx, ySpring + rise)` to right spring point `(cx + halfSpan, ySpring)`.
 * Works in any consistent unit (mm or meters).
 */
export function sampleArchCurve2D(
  cx: number,
  halfSpan: number,
  ySpring: number,
  rise: number,
  style: ArchCutoutStyle = 'semicircle',
  segments = 24
): [number, number][] {
  const hw = Math.max(0.0001, halfSpan);
  const h = Math.max(0.0001, rise);
  const segs = Math.max(8, segments);
  const pts: [number, number][] = [];

  if (style === 'gothic') {
    // True two-center pointed Gothic arch meeting crisply at (cx, ySpring + h)
    const halfSegs = Math.max(4, Math.round(segs / 2));
    const R = (hw * hw + h * h) / (2 * hw);
    const leftCenterX = cx - hw + R;
    const leftEndAngle = Math.atan2(h, cx - leftCenterX);
    for (let i = 0; i <= halfSegs; i++) {
      const t = i / halfSegs;
      const a = Math.PI + (leftEndAngle - Math.PI) * t;
      pts.push([leftCenterX + R * Math.cos(a), ySpring + R * Math.sin(a)]);
    }
    const rightCenterX = cx + hw - R;
    const rightStartAngle = Math.atan2(h, cx - rightCenterX);
    for (let i = 1; i <= halfSegs; i++) {
      const t = i / halfSegs;
      const a = rightStartAngle + (0 - rightStartAngle) * t;
      pts.push([rightCenterX + R * Math.cos(a), ySpring + R * Math.sin(a)]);
    }
    return pts;
  }

  if (style === 'elliptical') {
    for (let i = 0; i <= segs; i++) {
      const a = Math.PI * (1 - i / segs);
      pts.push([cx + hw * Math.cos(a), ySpring + h * Math.sin(a)]);
    }
    return pts;
  }

  if (style === 'segmental' || Math.abs(h - hw) > hw * 0.04) {
    // True circular segmental arc through (-hw, ySpring), (0, ySpring+h), (+hw, ySpring)
    // If h > hw (stilted semicircle), fall back to elliptical so arc stays tangent at jambs
    if (h > hw * 1.02) {
      for (let i = 0; i <= segs; i++) {
        const a = Math.PI * (1 - i / segs);
        pts.push([cx + hw * Math.cos(a), ySpring + h * Math.sin(a)]);
      }
      return pts;
    }
    const R = (hw * hw + h * h) / (2 * h);
    const centerY = ySpring + h - R;
    const alpha = Math.asin(Math.min(1, hw / R));
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const a = Math.PI / 2 + alpha - 2 * alpha * t;
      pts.push([cx + R * Math.cos(a), centerY + R * Math.sin(a)]);
    }
    return pts;
  }

  // Classic semicircular arch (exact crown at ySpring + h, vertical tangents at ±hw)
  for (let i = 0; i <= segs; i++) {
    const a = Math.PI * (1 - i / segs);
    pts.push([cx + hw * Math.cos(a), ySpring + h * Math.sin(a)]);
  }
  return pts;
}

/**
 * Computes a true constant-width inward parallel offset curve from an outer arch curve
 * (left-to-right clockwise order, starting/ending on y = yBase) using unit inward normals
 * with miter-limited bisectors at sharp joints (e.g. Gothic apex) and exact clipping to y >= yBase.
 */
function buildParallelInnerArchCurve2D(
  outerPts: [number, number][],
  offsetDist: number,
  yBase: number,
  fallbackInnerHw: number,
  fallbackInnerRise: number,
  style: ArchCutoutStyle,
  segments: number
): [number, number][] {
  const n = outerPts.length;
  if (n < 3 || offsetDist <= 1e-6) {
    return sampleArchCurve2D(0, fallbackInnerHw, yBase, fallbackInnerRise, style, segments);
  }

  // Segment inward normals: for left-to-right clockwise arch curve, inward normal is (ty, -tx) / len
  const segNormals: [number, number][] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = outerPts[i + 1][0] - outerPts[i][0];
    const dy = outerPts[i + 1][1] - outerPts[i][1];
    const len = Math.hypot(dx, dy);
    if (len > 1e-9) {
      segNormals.push([dy / len, -dx / len]);
    } else {
      segNormals.push(segNormals.length > 0 ? segNormals[segNormals.length - 1] : [0, -1]);
    }
  }

  const rawInner: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const [px, py] = outerPts[i];
    if (i === 0) {
      const [nx, ny] = segNormals[0];
      rawInner.push([px + nx * offsetDist, py + ny * offsetDist]);
    } else if (i === n - 1) {
      const [nx, ny] = segNormals[n - 2];
      rawInner.push([px + nx * offsetDist, py + ny * offsetDist]);
    } else {
      const [n1x, n1y] = segNormals[i - 1];
      const [n2x, n2y] = segNormals[i];
      const bx = n1x + n2x;
      const by = n1y + n2y;
      const dot = n1x * n2x + n1y * n2y;
      const denom = Math.max(0.4, 1 + dot);
      const scale = offsetDist / denom;
      rawInner.push([px + bx * scale, py + by * scale]);
    }
  }

  // Clip offset polyline to the half-plane y >= yBase so feet rest cleanly on y = yBase
  const clipped: [number, number][] = [];
  for (let i = 0; i < rawInner.length; i++) {
    const curr = rawInner[i];
    const currAbove = curr[1] >= yBase - 1e-9;
    if (i > 0) {
      const prev = rawInner[i - 1];
      const prevAbove = prev[1] >= yBase - 1e-9;
      if (prevAbove !== currAbove) {
        const dy = curr[1] - prev[1];
        const t = Math.abs(dy) > 1e-12 ? (yBase - prev[1]) / dy : 0;
        const ix = prev[0] + (curr[0] - prev[0]) * Math.max(0, Math.min(1, t));
        clipped.push([ix, yBase]);
      }
    }
    if (currAbove) {
      clipped.push([curr[0], Math.max(yBase, curr[1])]);
    }
  }

  // Snap endpoints onto y = yBase cleanly if they started nearly flush (semicircle/ellipse/gothic)
  if (clipped.length >= 2) {
    const epsSnap = Math.max(1e-5, offsetDist * 0.03);
    if (Math.abs(clipped[0][1] - yBase) <= epsSnap) {
      clipped[0] = [clipped[0][0], yBase];
    } else if (clipped[0][1] > yBase) {
      clipped.unshift([clipped[0][0], yBase]);
    }
    const last = clipped[clipped.length - 1];
    if (Math.abs(last[1] - yBase) <= epsSnap) {
      clipped[clipped.length - 1] = [last[0], yBase];
    } else if (last[1] > yBase) {
      clipped.push([last[0], yBase]);
    }
  }

  // Validate monotonicity in X (prevents cusp inversion when offsetDist exceeds minimum curvature radius)
  let valid = clipped.length >= 3 && clipped[clipped.length - 1][0] > clipped[0][0] + 1e-5;
  if (valid) {
    for (let i = 1; i < clipped.length; i++) {
      if (clipped[i][0] < clipped[i - 1][0] - 1e-4) {
        valid = false;
        break;
      }
    }
  }

  if (!valid) {
    return sampleArchCurve2D(0, fallbackInnerHw, yBase, fallbackInnerRise, style, segments);
  }
  return clipped;
}

/**
 * Builds a hollow curved arch beam / rim polygon ("kantówka w łuku" / pałąk łukowy)
 * with outer span `spanMm`, outer arch height `riseMm`, and radial beam width `beamWidthMm`.
 * Both bottom feet sit flat on y = -rise/2 so it rests cleanly on vertical posts or a sill.
 */
export function buildArchBeamPolygon2D(
  spanMm: number,
  riseMm: number,
  beamWidthMm: number,
  style: ArchCutoutStyle = 'semicircle',
  segments = 32
): [number, number][] {
  const W = Math.max(40, spanMm);
  const hw = W / 2;
  const rise = Math.max(25, riseMm > 0 ? riseMm : hw);
  const bw = Math.max(8, Math.min(beamWidthMm, hw - 6, rise - 6));
  const yBase = -rise / 2;

  const outerPts = sampleArchCurve2D(0, hw, yBase, rise, style, segments);
  const innerHw = Math.max(6, hw - bw);
  const innerRise = Math.max(8, rise - bw);
  const innerPts =
    style === 'semicircle' && Math.abs(rise - hw) <= hw * 0.02
      ? sampleArchCurve2D(0, innerHw, yBase, innerRise, style, segments)
      : buildParallelInnerArchCurve2D(outerPts, bw, yBase, innerHw, innerRise, style, segments);

  const r1 = (v: number) => Math.round(v * 10) / 10;
  const pts: [number, number][] = [];
  const pushUnique = (x: number, y: number, force = false) => {
    const rx = r1(x);
    const ry = r1(y);
    const prev = pts[pts.length - 1];
    if (force || !prev || Math.hypot(prev[0] - rx, prev[1] - ry) > 0.25) {
      pts.push([rx, ry]);
    }
  };

  outerPts.forEach(([x, y], idx) => {
    pushUnique(x, y, idx === 0 || idx === outerPts.length - 1);
  });
  for (let i = innerPts.length - 1; i >= 0; i--) {
    pushUnique(innerPts[i][0], innerPts[i][1], i === innerPts.length - 1 || i === 0);
  }
  if (pts.length > 2) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= 0.25) {
      pts.pop();
    }
  }
  return ensureCounterClockwise(pts);
}

/**
 * Computes effective arch rise for a cutout (in same unit as width/height).
 */
function resolveArchRise(
  cutout: PartCutout,
  widthUnit: number,
  heightUnit: number,
  unitScale: number
): number {
  const style: ArchCutoutStyle = cutout.archStyle ?? 'semicircle';
  const hw = widthUnit * 0.5;
  const maxRise = Math.max(0.001, heightUnit * 0.96);
  if (cutout.archRiseMm !== undefined && cutout.archRiseMm > 0) {
    return Math.min(maxRise, Math.max(0.002 * unitScale / MM_TO_M, cutout.archRiseMm * unitScale));
  }
  if (style === 'segmental') return Math.min(maxRise, hw * 0.45);
  if (style === 'gothic') return Math.min(maxRise, hw * 1.15);
  if (style === 'elliptical') return Math.min(maxRise, hw * 0.65);
  return Math.min(maxRise, hw);
}

/**
 * Generates an ordered 2D indentation path (in the panel's face coordinates centered at 0,0)
 * for an open-edge cutout entering from one of the 4 outer edges ('bottom'|'top'|'left'|'right').
 * Points are returned in CCW outer-boundary travel order along that edge.
 */
function buildEdgeCutoutIndentPoints(
  cutout: PartCutout,
  faceW: number,
  faceH: number,
  unitScale: number,
  segments = 24
): { edge: 'bottom' | 'top' | 'left' | 'right'; sortKey: number; pts: [number, number][] } | null {
  const edge = cutout.openEdge;
  if (!edge || edge === 'none') return null;

  const hw = faceW / 2;
  const hh = faceH / 2;
  const minMargin = Math.min(0.008 / MM_TO_M * unitScale, faceW * 0.08, faceH * 0.08);
  const cxRaw = cutout.xMm * unitScale;
  const cyRaw = cutout.yMm * unitScale;

  const cutW =
    cutout.shape === 'circle'
      ? (cutout.diameterMm ?? cutout.widthMm) * unitScale
      : cutout.widthMm * unitScale;
  const cutH =
    cutout.shape === 'circle'
      ? (cutout.diameterMm ?? cutout.heightMm) * unitScale
      : cutout.heightMm * unitScale;

  if (edge === 'bottom' || edge === 'top') {
    const maxSpan = Math.max(0.004 * (unitScale / MM_TO_M), faceW - minMargin * 2);
    const span = Math.min(cutW, maxSpan);
    const halfSpan = span / 2;
    const cx = Math.max(-hw + minMargin + halfSpan, Math.min(hw - minMargin - halfSpan, cxRaw));
    const maxDepth = Math.max(0.004 * (unitScale / MM_TO_M), faceH - minMargin);
    const depth = Math.min(cutH, maxDepth);
    const sign = edge === 'bottom' ? 1 : -1;
    const edgeY = edge === 'bottom' ? -hh : hh;

    // Build profile from left (-halfSpan) to right (+halfSpan) entering along +sign*Y
    const localPts: [number, number][] = [];
    if (cutout.shape === 'rect') {
      localPts.push([cx - halfSpan, edgeY]);
      localPts.push([cx - halfSpan, edgeY + sign * depth]);
      localPts.push([cx + halfSpan, edgeY + sign * depth]);
      localPts.push([cx + halfSpan, edgeY]);
    } else if (cutout.shape === 'circle' || cutout.shape === 'oval') {
      const rx = halfSpan;
      const ry = cutout.shape === 'circle' ? Math.min(halfSpan, depth) : depth;
      for (let i = 0; i <= segments; i++) {
        const a = Math.PI * (1 - i / segments);
        localPts.push([cx + rx * Math.cos(a), edgeY + sign * ry * Math.sin(a)]);
      }
    } else {
      // 'arch'
      const rise = Math.min(depth, resolveArchRise(cutout, span, depth, unitScale));
      const straight = Math.max(0, depth - rise);
      const archPts = sampleArchCurve2D(
        cx,
        halfSpan,
        straight,
        rise,
        cutout.archStyle ?? 'semicircle',
        segments
      );
      if (straight > 0.0005 * (unitScale / MM_TO_M)) {
        localPts.push([cx - halfSpan, edgeY]);
      }
      for (const [ax, ay] of archPts) {
        localPts.push([ax, edgeY + sign * ay]);
      }
      if (straight > 0.0005 * (unitScale / MM_TO_M)) {
        localPts.push([cx + halfSpan, edgeY]);
      }
    }

    // Bottom travels left->right (increasing X); Top travels right->left (decreasing X)
    const ordered = edge === 'bottom' ? localPts : [...localPts].reverse();
    return { edge, sortKey: edge === 'bottom' ? cx : -cx, pts: ordered };
  }

  // Left or Right edge: widthMm is opening span along Y, heightMm is inward depth along X
  const maxSpan = Math.max(0.004 * (unitScale / MM_TO_M), faceH - minMargin * 2);
  const span = Math.min(cutW, maxSpan);
  const halfSpan = span / 2;
  const cy = Math.max(-hh + minMargin + halfSpan, Math.min(hh - minMargin - halfSpan, cyRaw));
  const maxDepth = Math.max(0.004 * (unitScale / MM_TO_M), faceW - minMargin);
  const depth = Math.min(cutH, maxDepth);
  const sign = edge === 'left' ? 1 : -1;
  const edgeX = edge === 'left' ? -hw : hw;

  // Build profile from low Y (cy - halfSpan) to high Y (cy + halfSpan) entering along +sign*X
  const localPts: [number, number][] = [];
  if (cutout.shape === 'rect') {
    localPts.push([edgeX, cy - halfSpan]);
    localPts.push([edgeX + sign * depth, cy - halfSpan]);
    localPts.push([edgeX + sign * depth, cy + halfSpan]);
    localPts.push([edgeX, cy + halfSpan]);
  } else if (cutout.shape === 'circle' || cutout.shape === 'oval') {
    const ry = halfSpan;
    const rx = cutout.shape === 'circle' ? Math.min(halfSpan, depth) : depth;
    for (let i = 0; i <= segments; i++) {
      const a = Math.PI * (1 - i / segments);
      localPts.push([edgeX + sign * rx * Math.sin(a), cy + ry * Math.cos(a)]);
    }
  } else {
    const rise = Math.min(depth, resolveArchRise(cutout, span, depth, unitScale));
    const straight = Math.max(0, depth - rise);
    const archPts = sampleArchCurve2D(
      cy,
      halfSpan,
      straight,
      rise,
      cutout.archStyle ?? 'semicircle',
      segments
    );
    if (straight > 0.0005 * (unitScale / MM_TO_M)) {
      localPts.push([edgeX, cy - halfSpan]);
    }
    for (const [ay, axDepth] of archPts) {
      localPts.push([edgeX + sign * axDepth, ay]);
    }
    if (straight > 0.0005 * (unitScale / MM_TO_M)) {
      localPts.push([edgeX, cy + halfSpan]);
    }
  }

  // Right travels bottom->top (increasing Y); Left travels top->bottom (decreasing Y)
  const ordered = edge === 'right' ? localPts : [...localPts].reverse();
  return { edge, sortKey: edge === 'right' ? cy : -cy, pts: ordered };
}

/**
 * Generates closed 2D outline points (centered at 0,0 in mm) for any internal cutout
 * ('rect' | 'circle' | 'arch' | 'oval'), usable by DXF/SVG documentation and 3D geometry.
 */
export function getCutoutOutlinePointsMm(
  cutout: PartCutout,
  faceWMm: number,
  faceHMm: number,
  segments = 24
): [number, number][] {
  const maxHalfW = Math.max(5, faceWMm / 2 - 8);
  const maxHalfH = Math.max(5, faceHMm / 2 - 8);
  const cx = Math.max(-maxHalfW + 5, Math.min(maxHalfW - 5, cutout.xMm));
  const cy = Math.max(-maxHalfH + 5, Math.min(maxHalfH - 5, cutout.yMm));

  if (cutout.shape === 'circle') {
    const r = Math.max(
      4,
      Math.min((cutout.diameterMm ?? cutout.widthMm) * 0.5, maxHalfW - Math.abs(cx), maxHalfH - Math.abs(cy))
    );
    const pts: [number, number][] = [];
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    return pts;
  }

  const hw = Math.max(5, Math.min(cutout.widthMm * 0.5, maxHalfW - Math.abs(cx)));
  const hh = Math.max(5, Math.min(cutout.heightMm * 0.5, maxHalfH - Math.abs(cy)));

  if (cutout.shape === 'oval') {
    const pts: [number, number][] = [];
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      pts.push([cx + hw * Math.cos(a), cy + hh * Math.sin(a)]);
    }
    return pts;
  }

  if (cutout.shape === 'arch') {
    const rise = Math.min(hh * 1.92, resolveArchRise(cutout, hw * 2, hh * 2, 1));
    const ySpring = cy + hh - rise;
    const archPts = sampleArchCurve2D(cx, hw, ySpring, rise, cutout.archStyle ?? 'semicircle', segments);
    const pts: [number, number][] = [[cx - hw, cy - hh]];
    for (const p of archPts) pts.push(p);
    pts.push([cx + hw, cy - hh]);
    return pts;
  }

  return [
    [cx - hw, cy - hh],
    [cx - hw, cy + hh],
    [cx + hw, cy + hh],
    [cx + hw, cy - hh],
  ];
}

/**
 * Generates the CCW outer 2D polygon in mm (origin at 0,0 -> faceWMm x faceHMm)
 * incorporating rounded corners and any open-edge cutouts (e.g. arched doghouse doorway).
 */
export function getPanelOuterPolygonWithCutoutsMm(
  faceWMm: number,
  faceHMm: number,
  cornerRadiusMm = 0,
  cutouts?: PartCutout[],
  segments = 24
): [number, number][] {
  const hw = faceWMm / 2;
  const hh = faceHMm / 2;
  const r = Math.max(0, Math.min(cornerRadiusMm, hw * 0.45, hh * 0.45));
  const indents = (cutouts ?? [])
    .map((c) => buildEdgeCutoutIndentPoints(c, faceWMm, faceHMm, 1, segments))
    .filter((v): v is NonNullable<typeof v> => v !== null);

  const byEdge = {
    bottom: indents.filter((i) => i.edge === 'bottom').sort((a, b) => a.sortKey - b.sortKey),
    right: indents.filter((i) => i.edge === 'right').sort((a, b) => a.sortKey - b.sortKey),
    top: indents.filter((i) => i.edge === 'top').sort((a, b) => a.sortKey - b.sortKey),
    left: indents.filter((i) => i.edge === 'left').sort((a, b) => a.sortKey - b.sortKey),
  };

  const pts: [number, number][] = [];
  const pushPt = (x: number, y: number) => {
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(prev[0] - x, prev[1] - y) > 0.2) {
      pts.push([x, y]);
    }
  };
  const pushCornerArc = (cx: number, cy: number, a0: number, a1: number) => {
    const steps = 6;
    for (let i = 0; i <= steps; i++) {
      const a = a0 + ((a1 - a0) * i) / steps;
      pushPt(cx + r * Math.cos(a), cy + r * Math.sin(a));
    }
  };

  // Bottom edge (-hw -> +hw)
  if (r > 0.5) pushPt(-hw + r, -hh);
  else pushPt(-hw, -hh);
  for (const ind of byEdge.bottom) {
    for (const [x, y] of ind.pts) pushPt(x, y);
  }
  if (r > 0.5) pushCornerArc(hw - r, -hh + r, -Math.PI / 2, 0);
  else pushPt(hw, -hh);

  // Right edge (-hh -> +hh)
  for (const ind of byEdge.right) {
    for (const [x, y] of ind.pts) pushPt(x, y);
  }
  if (r > 0.5) pushCornerArc(hw - r, hh - r, 0, Math.PI / 2);
  else pushPt(hw, hh);

  // Top edge (+hw -> -hw)
  for (const ind of byEdge.top) {
    for (const [x, y] of ind.pts) pushPt(x, y);
  }
  if (r > 0.5) pushCornerArc(-hw + r, hh - r, Math.PI / 2, Math.PI);
  else pushPt(-hw, hh);

  // Left edge (+hh -> -hh)
  for (const ind of byEdge.left) {
    for (const [x, y] of ind.pts) pushPt(x, y);
  }
  if (r > 0.5) pushCornerArc(-hw + r, -hh + r, Math.PI, Math.PI * 1.5);

  return pts.map(([x, y]) => [x + hw, y + hh]);
}

function createRoundedRectShape(
  wM: number,
  hM: number,
  radiusM: number,
  cutouts?: FurniturePart['cutouts']
): THREE.Shape {
  const hasEdgeCutouts = Boolean(
    cutouts?.some((c) => c.openEdge && c.openEdge !== 'none')
  );
  if (hasEdgeCutouts) {
    const hw = wM / 2;
    const hh = hM / 2;
    const polyMm = getPanelOuterPolygonWithCutoutsMm(
      wM * M_TO_MM,
      hM * M_TO_MM,
      radiusM * M_TO_MM,
      cutouts,
      28
    );
    const shape = new THREE.Shape();
    polyMm.forEach(([px, py], idx) => {
      const mx = px * MM_TO_M - hw;
      const my = py * MM_TO_M - hh;
      if (idx === 0) shape.moveTo(mx, my);
      else shape.lineTo(mx, my);
    });
    shape.closePath();
    return shape;
  }

  const hw = wM / 2;
  const hh = hM / 2;
  const r = Math.max(0, Math.min(radiusM, hw * 0.48, hh * 0.48));
  const shape = new THREE.Shape();
  if (r <= 0.0005) {
    shape.moveTo(-hw, -hh);
    shape.lineTo(hw, -hh);
    shape.lineTo(hw, hh);
    shape.lineTo(-hw, hh);
    shape.closePath();
    return shape;
  }
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  shape.closePath();
  return shape;
}

function appendCutoutHoles(
  shape: THREE.Shape,
  cutouts: FurniturePart['cutouts'],
  faceWM: number,
  faceHM: number
) {
  if (!cutouts || cutouts.length === 0) return;
  const maxHalfW = Math.max(0.005, faceWM / 2 - 0.008);
  const maxHalfH = Math.max(0.005, faceHM / 2 - 0.008);

  for (const c of cutouts) {
    // Open-edge cutouts are already carved into the outer contour
    if (c.openEdge && c.openEdge !== 'none') continue;

    const cx = THREE.MathUtils.clamp(c.xMm * MM_TO_M, -maxHalfW + 0.005, maxHalfW - 0.005);
    const cy = THREE.MathUtils.clamp(c.yMm * MM_TO_M, -maxHalfH + 0.005, maxHalfH - 0.005);
    const hole = new THREE.Path();
    if (c.shape === 'circle') {
      const rRaw = (c.diameterMm ?? c.widthMm) * 0.5 * MM_TO_M;
      const r = Math.max(
        0.004,
        Math.min(rRaw, maxHalfW - Math.abs(cx), maxHalfH - Math.abs(cy))
      );
      if (r < 0.004) continue;
      hole.absarc(cx, cy, r, 0, Math.PI * 2, true);
    } else if (c.shape === 'oval') {
      const rx = Math.max(
        0.005,
        Math.min(c.widthMm * 0.5 * MM_TO_M, maxHalfW - Math.abs(cx))
      );
      const ry = Math.max(
        0.005,
        Math.min(c.heightMm * 0.5 * MM_TO_M, maxHalfH - Math.abs(cy))
      );
      if (rx < 0.005 || ry < 0.005) continue;
      hole.absellipse(cx, cy, rx, ry, 0, Math.PI * 2, true, 0);
    } else if (c.shape === 'arch') {
      const hw = Math.max(
        0.005,
        Math.min(c.widthMm * 0.5 * MM_TO_M, maxHalfW - Math.abs(cx))
      );
      const hh = Math.max(
        0.005,
        Math.min(c.heightMm * 0.5 * MM_TO_M, maxHalfH - Math.abs(cy))
      );
      if (hw < 0.005 || hh < 0.005) continue;
      const rise = Math.min(hh * 1.92, resolveArchRise(c, hw * 2, hh * 2, MM_TO_M));
      const ySpring = cy + hh - rise;
      const archPts = sampleArchCurve2D(cx, hw, ySpring, rise, c.archStyle ?? 'semicircle', 28);
      // Clockwise for holes: bottom-left -> up left jamb -> arch left-to-right -> down right jamb -> bottom-left
      hole.moveTo(cx - hw, cy - hh);
      for (const [ax, ay] of archPts) {
        hole.lineTo(ax, ay);
      }
      hole.lineTo(cx + hw, cy - hh);
      hole.closePath();
    } else {
      const hw = Math.max(
        0.005,
        Math.min(c.widthMm * 0.5 * MM_TO_M, maxHalfW - Math.abs(cx))
      );
      const hh = Math.max(
        0.005,
        Math.min(c.heightMm * 0.5 * MM_TO_M, maxHalfH - Math.abs(cy))
      );
      if (hw < 0.005 || hh < 0.005) continue;
      // Clockwise for holes
      hole.moveTo(cx - hw, cy - hh);
      hole.lineTo(cx - hw, cy + hh);
      hole.lineTo(cx + hw, cy + hh);
      hole.lineTo(cx + hw, cy - hh);
      hole.closePath();
    }
    shape.holes.push(hole);
  }
}

/**
 * Build a realistic beveled BufferGeometry for any FurniturePart (panel, sloped/angled board,
 * structural profile, cabinet door, bullnose kitchen countertop, with optional cutouts & rounded corners).
 */
export function buildPartGeometry(part: FurniturePart): THREE.BufferGeometry {
  const w = Math.max(part.width, 2) * MM_TO_M;
  const h = Math.max(part.height, 2) * MM_TO_M;
  const d = Math.max(part.depth, 2) * MM_TO_M;
  const hasCutouts = Boolean(part.cutouts && part.cutouts.length > 0);
  const cornerR = Math.max(0, (part.cornerRadiusMm ?? 0) * MM_TO_M);

  // Galvanized structural timber connectors (kątownik ciesielski, wieszak belki, płytka perforowana)
  if (part.connectorKind) {
    const steelT = Math.min(0.0035, Math.min(w, h, d) * 0.14);
    if (part.connectorKind === 'angle_bracket_90') {
      const shape = new THREE.Shape();
      shape.moveTo(-w / 2, -h / 2);
      shape.lineTo(w / 2, -h / 2);
      shape.lineTo(w / 2, -h / 2 + steelT);
      shape.lineTo(-w / 2 + steelT, -h / 2 + steelT);
      shape.lineTo(-w / 2 + steelT, h / 2);
      shape.lineTo(-w / 2, h / 2);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: Math.max(0.012, d),
        bevelEnabled: true,
        bevelThickness: 0.0006,
        bevelSize: 0.0006,
        bevelSegments: 1,
      });
      geo.translate(0, 0, -Math.max(0.012, d) / 2);
      geo.computeVertexNormals();
      applyWorldScaleUVs(geo, false, [w, h, d], 'z', part.id);
      assignFaceEdgeGroups(geo, [w, h, d], 'z');
      return geo;
    }
    if (part.connectorKind === 'joist_hanger') {
      // U-shaped stirrup profile with top outward mounting flanges
      const wing = Math.min(w * 0.28, 0.024);
      const innerHalfW = Math.max(0.01, w / 2 - wing);
      const shape = new THREE.Shape();
      shape.moveTo(-innerHalfW - wing, h / 2);
      shape.lineTo(-innerHalfW - wing, h / 2 - steelT);
      shape.lineTo(-innerHalfW - steelT, h / 2 - steelT);
      shape.lineTo(-innerHalfW - steelT, -h / 2);
      shape.lineTo(innerHalfW + steelT, -h / 2);
      shape.lineTo(innerHalfW + steelT, h / 2 - steelT);
      shape.lineTo(innerHalfW + wing, h / 2 - steelT);
      shape.lineTo(innerHalfW + wing, h / 2);
      shape.lineTo(innerHalfW, h / 2);
      shape.lineTo(innerHalfW, -h / 2 + steelT);
      shape.lineTo(-innerHalfW, -h / 2 + steelT);
      shape.lineTo(-innerHalfW, h / 2);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: Math.max(0.02, d),
        bevelEnabled: true,
        bevelThickness: 0.0005,
        bevelSize: 0.0005,
        bevelSegments: 1,
      });
      geo.translate(0, 0, -Math.max(0.02, d) / 2);
      geo.computeVertexNormals();
      applyWorldScaleUVs(geo, false, [w, h, d], 'z', part.id);
      assignFaceEdgeGroups(geo, [w, h, d], 'z');
      return geo;
    }
    if (part.connectorKind === 'nail_plate') {
      const shape = createRoundedRectShape(w, h, Math.min(0.004, w * 0.06, h * 0.06));
      // Perforated nail hole grid
      const cols = Math.max(3, Math.min(7, Math.floor(w / 0.022)));
      const rows = Math.max(2, Math.min(4, Math.floor(h / 0.022)));
      const holeR = Math.min(0.0026, w / (cols * 5), h / (rows * 5));
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const hx = -w * 0.36 + (cols > 1 ? (c / (cols - 1)) * w * 0.72 : 0);
          const hy = -h * 0.32 + (rows > 1 ? (r / (rows - 1)) * h * 0.64 : 0);
          const hole = new THREE.Path();
          hole.absarc(hx, hy, holeR, 0, Math.PI * 2, true);
          shape.holes.push(hole);
        }
      }
      const plateT = Math.max(0.0025, Math.min(0.006, d));
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: plateT,
        bevelEnabled: false,
        curveSegments: 8,
      });
      geo.translate(0, 0, -plateT / 2);
      geo.computeVertexNormals();
      applyWorldScaleUVs(geo, false, [w, h, d], 'z', part.id);
      assignFaceEdgeGroups(geo, [w, h, d], 'z');
      return geo;
    }
  }

  // Structural beam / board with carpentry joinery notches (half-lap, tenon, mortise, dovetail)
  if (
    part.joinery &&
    part.joinery.length > 0 &&
    part.kind !== 'custom' &&
    part.kind !== 'sloped' &&
    !hasCutouts
  ) {
    // Identify beam's longest axis (L), notch depth axis (T), and extrusion width axis (E)
    const dims: Array<{ axis: 'x' | 'y' | 'z'; val: number }> = [
      { axis: 'x', val: w },
      { axis: 'y', val: h },
      { axis: 'z', val: d },
    ];
    dims.sort((a, b) => b.val - a.val);
    const longAxis = dims[0].axis;
    const L = dims[0].val;
    const T = dims[1].val;
    const E = dims[2].val;

    const bevel = Math.min(0.001, T * 0.04, E * 0.04);
    const innerL = Math.max(0.004, L - bevel * 2);
    const innerT = Math.max(0.004, T - bevel * 2);
    const innerE = Math.max(0.004, E - bevel * 2);

    // Build 2D silhouette in (u along innerL in [-innerL/2..innerL/2], v along innerT in [-innerT/2..innerT/2])
    // Compensate outer bounds and notch shoulders for bevelSize so final bounding box equals exact L x T x E
    type NotchInterval = { u0: number; u1: number; cutDepth: number; side: 'top' | 'bottom' };
    const notches: NotchInterval[] = [];
    for (const j of part.joinery) {
      const jLen = Math.min(L * 0.45, Math.max(0.008, j.lengthMm * MM_TO_M));
      const jDep = Math.min(T * 0.72, Math.max(0.004, j.depthMm * MM_TO_M));
      let u0 = -innerL / 2;
      let u1 = -L / 2 + jLen + bevel;
      if (j.end === 'end') {
        u0 = L / 2 - jLen - bevel;
        u1 = innerL / 2;
      } else if (j.end === 'middle') {
        const off = Math.max(-L / 2 + jLen / 2, Math.min(L / 2 - jLen / 2, (j.offsetMm ?? 0) * MM_TO_M));
        u0 = Math.max(-innerL / 2, off - jLen / 2 - bevel);
        u1 = Math.min(innerL / 2, off + jLen / 2 + bevel);
      }
      if (j.kind === 'tenon') {
        // Double-sided shoulder creating a centered tenon tongue!
        const shoulder = Math.min(innerT * 0.36, jDep);
        notches.push({ u0, u1, cutDepth: shoulder, side: 'top' });
        notches.push({ u0, u1, cutDepth: shoulder, side: 'bottom' });
      } else {
        const side: 'top' | 'bottom' =
          j.face === 'back' || j.face === 'bottom' ? 'bottom' : 'top';
        notches.push({ u0, u1, cutDepth: Math.min(innerT * 0.75, jDep), side });
      }
    }

    const topNotches = notches.filter((n) => n.side === 'top').sort((a, b) => a.u0 - b.u0);
    const botNotches = notches.filter((n) => n.side === 'bottom').sort((a, b) => a.u0 - b.u0);

    const rawContour: Array<[number, number]> = [];
    const pushPt = (u: number, v: number) => {
      const prev = rawContour[rawContour.length - 1];
      if (!prev || Math.hypot(u - prev[0], v - prev[1]) > 1e-6) {
        rawContour.push([u, v]);
      }
    };

    // Bottom edge left -> right (-innerL/2 to +innerL/2)
    pushPt(-innerL / 2, -innerT / 2);
    for (const bn of botNotches) {
      const a0 = Math.max(-innerL / 2, bn.u0);
      const a1 = Math.min(innerL / 2, bn.u1);
      if (a1 - a0 < 0.002) continue;
      if (Math.abs(a0 - -innerL / 2) < 1e-6 && rawContour.length === 1) {
        rawContour[0] = [a0, -innerT / 2 + bn.cutDepth];
      } else {
        pushPt(a0, -innerT / 2);
        pushPt(a0, -innerT / 2 + bn.cutDepth);
      }
      pushPt(a1, -innerT / 2 + bn.cutDepth);
      if (Math.abs(a1 - innerL / 2) > 1e-6) {
        pushPt(a1, -innerT / 2);
      }
    }
    if (
      botNotches.length === 0 ||
      Math.abs(Math.min(innerL / 2, botNotches[botNotches.length - 1].u1) - innerL / 2) > 1e-6
    ) {
      pushPt(innerL / 2, -innerT / 2);
    }

    // Top edge right -> left (+innerL/2 to -innerL/2)
    const hasTopEndNotch =
      topNotches.length > 0 &&
      Math.abs(Math.min(innerL / 2, topNotches[topNotches.length - 1].u1) - innerL / 2) <= 1e-6;
    if (!hasTopEndNotch) {
      pushPt(innerL / 2, innerT / 2);
    }
    for (let i = topNotches.length - 1; i >= 0; i--) {
      const tn = topNotches[i];
      const a0 = Math.max(-innerL / 2, tn.u0);
      const a1 = Math.min(innerL / 2, tn.u1);
      if (a1 - a0 < 0.002) continue;
      if (Math.abs(a1 - innerL / 2) > 1e-6) {
        pushPt(a1, innerT / 2);
      }
      pushPt(a1, innerT / 2 - tn.cutDepth);
      pushPt(a0, innerT / 2 - tn.cutDepth);
      if (Math.abs(a0 - -innerL / 2) > 1e-6) {
        pushPt(a0, innerT / 2);
      }
    }
    const hasTopStartNotch =
      topNotches.length > 0 &&
      Math.abs(Math.max(-innerL / 2, topNotches[0].u0) - -innerL / 2) <= 1e-6;
    if (!hasTopStartNotch) {
      pushPt(-innerL / 2, innerT / 2);
    }
    if (
      rawContour.length > 2 &&
      Math.hypot(
        rawContour[0][0] - rawContour[rawContour.length - 1][0],
        rawContour[0][1] - rawContour[rawContour.length - 1][1]
      ) <= 1e-6
    ) {
      rawContour.pop();
    }

    const shape = new THREE.Shape();
    rawContour.forEach(([u, v], idx) => {
      if (idx === 0) shape.moveTo(u, v);
      else shape.lineTo(u, v);
    });
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: innerE,
      bevelEnabled: bevel > 0.0002,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 1,
    });
    geo.translate(0, 0, -innerE / 2);

    // Orient extruded beam (u=X, v=Y, ext=Z) to match (w, h, d)
    if (longAxis === 'y') {
      geo.rotateZ(Math.PI / 2);
      if (dims[1].axis === 'z') geo.rotateY(Math.PI / 2);
    } else if (longAxis === 'z') {
      geo.rotateY(Math.PI / 2);
      if (dims[1].axis === 'x') geo.rotateZ(Math.PI / 2);
    } else if (dims[1].axis === 'z') {
      geo.rotateX(Math.PI / 2);
    }

    geo.computeVertexNormals();
    applyWorldScaleUVs(geo, !!part.grainRotated, [w, h, d], undefined, part.id);
    assignFaceEdgeGroups(geo, [w, h, d]);
    computeSmoothCreaseNormals(geo, 40);
    return geo;
  }

  if (part.kind === 'countertop' && !hasCutouts && cornerR <= 0.0005) {
    // Bullnose kitchen worktop cross-section in YZ, extruded along X (width)
    const r = Math.min(h * 0.34, 0.008);
    const shape = new THREE.Shape();
    shape.moveTo(-d / 2, -h / 2);
    shape.lineTo(d / 2 - r, -h / 2);
    shape.quadraticCurveTo(d / 2, -h / 2, d / 2, -h / 2 + r);
    shape.lineTo(d / 2, h / 2 - r);
    shape.quadraticCurveTo(d / 2, h / 2, d / 2 - r, h / 2);
    shape.lineTo(-d / 2, h / 2);
    shape.closePath();

    const sideBevel = Math.min(0.0009, w * 0.04, h * 0.04);
    const innerW = Math.max(0.01, w - sideBevel * 2);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: innerW,
      bevelEnabled: sideBevel > 0.0002,
      bevelThickness: sideBevel,
      bevelSize: sideBevel,
      bevelSegments: 2,
      curveSegments: 12,
    });
    geo.rotateY(Math.PI / 2);
    geo.translate(-innerW / 2, 0, 0);
    geo.computeVertexNormals();
    applyWorldScaleUVs(geo, !!part.grainRotated, [w, h, d], undefined, part.id);
    assignFaceEdgeGroups(geo, [w, h, d]);
    computeSmoothCreaseNormals(geo, 46);
    return geo;
  }

  // Horizontal board (shelf, countertop, top/bottom) with internal cutouts or rounded corners -> extrude along Y!
  if (
    (hasCutouts || cornerR > 0.0005) &&
    part.kind !== 'custom' &&
    part.kind !== 'sloped' &&
    h <= w &&
    h <= d
  ) {
    const bevel = Math.min(0.0014, w * 0.04, d * 0.04, h * 0.14);
    const innerW = Math.max(0.004, w - bevel * 2);
    const innerD = Math.max(0.004, d - bevel * 2);
    const innerH = Math.max(0.002, h - bevel * 2);
    const shape = createRoundedRectShape(innerW, innerD, cornerR, part.cutouts);
    appendCutoutHoles(shape, part.cutouts, innerW, innerD);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: innerH,
      bevelEnabled: bevel > 0.0002,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 2,
      curveSegments: 24,
      steps: 1,
    });
    geo.translate(0, 0, -innerH / 2);
    // Rotate so XY shape lies flat in XZ plane (local +Y = thickness)
    geo.rotateX(-Math.PI / 2);
    geo.computeVertexNormals();
    applyWorldScaleUVs(geo, !!part.grainRotated, [w, h, d], 'y', part.id);
    assignFaceEdgeGroups(geo, [w, h, d], 'y');
    computeSmoothCreaseNormals(geo, 42);
    return geo;
  }

  // Vertical X-thin side wall with cutouts or rounded corners -> extrude along X!
  if (
    (hasCutouts || cornerR > 0.0005) &&
    part.kind !== 'custom' &&
    part.kind !== 'sloped' &&
    w < h &&
    w < d
  ) {
    const bevel = Math.min(0.0014, h * 0.04, d * 0.04, w * 0.14);
    const innerD = Math.max(0.004, d - bevel * 2);
    const innerH = Math.max(0.004, h - bevel * 2);
    const innerW = Math.max(0.002, w - bevel * 2);
    const shape = createRoundedRectShape(innerD, innerH, cornerR, part.cutouts);
    appendCutoutHoles(shape, part.cutouts, innerD, innerH);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: innerW,
      bevelEnabled: bevel > 0.0002,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 2,
      curveSegments: 24,
      steps: 1,
    });
    geo.translate(0, 0, -innerW / 2);
    geo.rotateY(Math.PI / 2);
    geo.computeVertexNormals();
    applyWorldScaleUVs(geo, !!part.grainRotated, [w, h, d], 'x', part.id);
    assignFaceEdgeGroups(geo, [w, h, d], 'x');
    computeSmoothCreaseNormals(geo, 42);
    return geo;
  }

  // Parametric hollow curved timber arch beam ("kantówka w łuku"):
  // Build directly in exact meters with exact inward/outward bevel compensation on BOTH
  // the outer rim AND inner arch opening so feet match vertical posts with 0.00 mm step!
  if (part.kind === 'custom' && part.archBeam) {
    const bevel = Math.min(0.0012, w * 0.04, h * 0.04, d * 0.12);
    const innerD = Math.max(0.002, d - bevel * 2);
    const bwM = Math.max(
      0.008,
      Math.min(part.archBeam.beamWidthMm * MM_TO_M, w * 0.5 - 0.006, h - 0.006)
    );

    const yBase = -h * 0.5 + bevel;
    // Outer contour shrinks inward by -bevel so ExtrudeGeometry bevel expands it to exact ±w/2, +h/2
    const outerHw = Math.max(0.006, w * 0.5 - bevel);
    const outerRise = Math.max(0.006, h - bevel * 2);
    // Inner contour expands outward into the solid by +bevel (innerHw + bevel, innerCrown + bevel)
    // so ExtrudeGeometry bevel pushing into the doorway lands at exact ±(w/2 - bwM) and +(h/2 - bwM)!
    const innerHw = Math.max(0.003, Math.min(outerHw - 0.002, w * 0.5 - bwM + bevel));
    const innerRise = Math.max(0.003, Math.min(outerRise - 0.002, h - bwM));

    const outerPts = sampleArchCurve2D(0, outerHw, yBase, outerRise, part.archBeam.style, 40);
    const innerOffsetM = Math.max(0.002, bwM - bevel * 2);
    const innerPts =
      part.archBeam.style === 'semicircle' && Math.abs(outerRise - outerHw) <= outerHw * 0.02
        ? sampleArchCurve2D(0, innerHw, yBase, innerRise, part.archBeam.style, 40)
        : buildParallelInnerArchCurve2D(
            outerPts,
            innerOffsetM,
            yBase,
            innerHw,
            innerRise,
            part.archBeam.style,
            40
          );

    const rawRing: [number, number][] = [];
    for (const pt of outerPts) rawRing.push(pt);
    for (let i = innerPts.length - 1; i >= 0; i--) rawRing.push(innerPts[i]);
    const ccwPts = ensureCounterClockwise(rawRing);

    const shape = new THREE.Shape();
    ccwPts.forEach(([mx, my], idx) => {
      if (idx === 0) shape.moveTo(mx, my);
      else shape.lineTo(mx, my);
    });
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: innerD,
      bevelEnabled: bevel > 0.0002,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 2,
      steps: 1,
    });

    geo.translate(0, 0, -innerD / 2);
    geo.computeVertexNormals();
    applyWorldScaleUVs(geo, !!part.grainRotated, [w, h, d], 'z', part.id, true);
    assignFaceEdgeGroups(geo, [w, h, d], 'z', true);
    computeSmoothCreaseNormals(geo, 42);
    return geo;
  }

  // Custom 2D sketched polygon extruded along local Z
  if (
    part.kind === 'custom' &&
    part.customPolygon &&
    part.customPolygon.length >= 3
  ) {
    const pts = ensureCounterClockwise(part.customPolygon);
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const [px, py] of pts) {
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    const rawW = Math.max(10, maxX - minX);
    const rawH = Math.max(10, maxY - minY);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;

    // Detect acute corners (< 35 deg) where ExtrudeGeometry miter bevel would spike/self-intersect,
    // and disable radial bevel when CSG customHoles exist so hole dimensions stay exact to 0.00 mm.
    let minCornerDeg = 180;
    let hasConcaveCorner = false;
    for (let i = 0; i < pts.length; i++) {
      const pPrev = pts[(i - 1 + pts.length) % pts.length];
      const pCurr = pts[i];
      const pNext = pts[(i + 1) % pts.length];
      const e1x = pCurr[0] - pPrev[0];
      const e1y = pCurr[1] - pPrev[1];
      const e2x = pNext[0] - pCurr[0];
      const e2y = pNext[1] - pCurr[1];
      const cross = e1x * e2y - e1y * e2x;
      if (cross < -1e-4) {
        hasConcaveCorner = true;
      }
      const v1x = pPrev[0] - pCurr[0];
      const v1y = pPrev[1] - pCurr[1];
      const v2x = pNext[0] - pCurr[0];
      const v2y = pNext[1] - pCurr[1];
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      if (l1 > 1e-4 && l2 > 1e-4) {
        const cosA = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)));
        const deg = (Math.acos(cosA) * 180) / Math.PI;
        if (deg < minCornerDeg) minCornerDeg = deg;
      }
    }
    const hasCustomHoles = Boolean(part.customHoles && part.customHoles.length > 0);
    const disableBevel = hasCustomHoles || minCornerDeg < 35 || hasConcaveCorner;

    const bevel = disableBevel ? 0 : Math.min(0.0012, w * 0.04, h * 0.04, d * 0.12);
    const innerD = disableBevel ? d : Math.max(0.002, d - bevel * 2);

    // Scale polygon proportionally to match part.width x part.height in meters
    const scaleX = (disableBevel ? w : Math.max(0.01, w - bevel * 2)) / rawW;
    const scaleY = (disableBevel ? h : Math.max(0.01, h - bevel * 2)) / rawH;

    const shape = new THREE.Shape();
    pts.forEach(([px, py], idx) => {
      const mx = (px - cx) * scaleX;
      const my = (py - cy) * scaleY;
      if (idx === 0) shape.moveTo(mx, my);
      else shape.lineTo(mx, my);
    });
    shape.closePath();
    if (part.customHoles && part.customHoles.length > 0) {
      for (const rawHole of part.customHoles) {
        if (!rawHole || rawHole.length < 3) continue;
        // Three.js requires CW winding for holes inside a CCW outer shape
        let signed2 = 0;
        for (let i = 0; i < rawHole.length; i++) {
          const [x1, y1] = rawHole[i];
          const [x2, y2] = rawHole[(i + 1) % rawHole.length];
          signed2 += x1 * y2 - x2 * y1;
        }
        const cwHole = signed2 > 0 ? [...rawHole].reverse() : rawHole;
        const holePath = new THREE.Path();
        cwHole.forEach(([px, py], idx) => {
          const mx = (px - cx) * scaleX;
          const my = (py - cy) * scaleY;
          if (idx === 0) holePath.moveTo(mx, my);
          else holePath.lineTo(mx, my);
        });
        holePath.closePath();
        shape.holes.push(holePath);
      }
    }
    if (hasCutouts) {
      appendCutoutHoles(
        shape,
        part.cutouts,
        disableBevel ? w : Math.max(0.01, w - bevel * 2),
        disableBevel ? h : Math.max(0.01, h - bevel * 2)
      );
    }

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: innerD,
      bevelEnabled: !disableBevel && bevel > 0.0002,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 2,
      steps: 1,
    });

    geo.translate(0, 0, -innerD / 2);
    geo.computeVertexNormals();
    // Custom polygons are extruded along Z; linear-stock custom parts (e.g. bird's-mouth rafters) use solid wood UVs
    const isLinearTimber = part.stockMode === 'linear';
    applyWorldScaleUVs(geo, !!part.grainRotated, [w, h, d], 'z', part.id, isLinearTimber);
    assignFaceEdgeGroups(geo, [w, h, d], 'z', isLinearTimber);
    computeSmoothCreaseNormals(geo, 42);
    return geo;
  }

  // Angled miter / plumb cuts on timber/steel profiles and roof deck panels (-60°..+60°)
  const canMiter =
    part.kind === 'profile' ||
    (part.kind === 'panel' &&
      !(part.cutouts && part.cutouts.length > 0) &&
      !(part.cornerRadiusMm && part.cornerRadiusMm > 0));
  const cutStartDeg = canMiter
    ? Math.max(-60, Math.min(60, part.beamCutStartDeg ?? 0))
    : 0;
  const cutEndDeg = canMiter
    ? Math.max(-60, Math.min(60, part.beamCutEndDeg ?? 0))
    : 0;

  if (canMiter && (Math.abs(cutStartDeg) > 0.2 || Math.abs(cutEndDeg) > 0.2)) {
    const tanStart = Math.tan((cutStartDeg * Math.PI) / 180);
    const tanEnd = Math.tan((cutEndDeg * Math.PI) / 180);
    const isProfile = part.kind === 'profile';

    // Resolve sliced axis: explicit beamCutAxis > tilt axis for flat panels > longest axis
    let miterAxis: 'x' | 'y' | 'z';
    if (part.beamCutAxis === 'x' || part.beamCutAxis === 'y' || part.beamCutAxis === 'z') {
      miterAxis = part.beamCutAxis;
    } else if (part.kind === 'panel' && h <= w && h <= d) {
      const absRx = Math.abs(part.rotation?.[0] ?? 0);
      const absRz = Math.abs(part.rotation?.[2] ?? 0);
      miterAxis = absRz >= absRx ? 'x' : 'z';
    } else if (w >= h && w >= d) {
      miterAxis = 'x';
    } else if (h >= w && h >= d) {
      miterAxis = 'y';
    } else {
      miterAxis = 'z';
    }

    const panelThinAxis: 'x' | 'y' | 'z' | undefined = isProfile
      ? undefined
      : h <= w && h <= d
        ? 'y'
        : w <= h && w <= d
          ? 'x'
          : 'z';

    if (miterAxis === 'x') {
      // Beam or sloped deck along X: start = left (-w/2), end = right (+w/2), cut across full height h
      const maxShift = w * 0.48;
      const dxStart = Math.max(-maxShift, Math.min(maxShift, h * tanStart));
      const dxEnd = Math.max(-maxShift, Math.min(maxShift, h * tanEnd));

      const shape = new THREE.Shape();
      shape.moveTo(-w / 2 + Math.max(0, dxStart), -h / 2);
      shape.lineTo(w / 2 - Math.max(0, dxEnd), -h / 2);
      shape.lineTo(w / 2 - Math.max(0, -dxEnd), h / 2);
      shape.lineTo(-w / 2 + Math.max(0, -dxStart), h / 2);
      shape.closePath();

      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: d,
        bevelEnabled: false,
        steps: 1,
      });
      geo.translate(0, 0, -d / 2);
      geo.computeVertexNormals();
      applyWorldScaleUVs(geo, !!part.grainRotated, [w, h, d], panelThinAxis, part.id, isProfile);
      assignFaceEdgeGroups(geo, [w, h, d], panelThinAxis, isProfile);
      return geo;
    }

    if (miterAxis === 'y') {
      // Vertical post along Y: start = bottom (-h/2), end = top (+h/2), cut across full width w
      const maxShift = h * 0.48;
      const dyStart = Math.max(-maxShift, Math.min(maxShift, w * tanStart));
      const dyEnd = Math.max(-maxShift, Math.min(maxShift, w * tanEnd));

      const shape = new THREE.Shape();
      shape.moveTo(-w / 2, -h / 2 + Math.max(0, dyStart));
      shape.lineTo(w / 2, -h / 2 + Math.max(0, -dyStart));
      shape.lineTo(w / 2, h / 2 - Math.max(0, -dyEnd));
      shape.lineTo(-w / 2, h / 2 - Math.max(0, dyEnd));
      shape.closePath();

      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: d,
        bevelEnabled: false,
        steps: 1,
      });
      geo.translate(0, 0, -d / 2);
      geo.computeVertexNormals();
      applyWorldScaleUVs(geo, !!part.grainRotated, [w, h, d], panelThinAxis, part.id, isProfile);
      assignFaceEdgeGroups(geo, [w, h, d], panelThinAxis, isProfile);
      return geo;
    }

    // Horizontal beam or sloped deck along Z: start = back (-d/2), end = front (+d/2), cut across full height h
    const maxShift = d * 0.48;
    const dzStart = Math.max(-maxShift, Math.min(maxShift, h * tanStart));
    const dzEnd = Math.max(-maxShift, Math.min(maxShift, h * tanEnd));

    const shape = new THREE.Shape();
    shape.moveTo(-d / 2 + Math.max(0, dzStart), -h / 2);
    shape.lineTo(d / 2 - Math.max(0, dzEnd), -h / 2);
    shape.lineTo(d / 2 - Math.max(0, -dzEnd), h / 2);
    shape.lineTo(-d / 2 + Math.max(0, -dzStart), h / 2);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: w,
      bevelEnabled: false,
      steps: 1,
    });
    geo.translate(0, 0, -w / 2);
    geo.rotateY(-Math.PI / 2);
    geo.computeVertexNormals();
    applyWorldScaleUVs(geo, !!part.grainRotated, [w, h, d], panelThinAxis, part.id, isProfile);
    assignFaceEdgeGroups(geo, [w, h, d], panelThinAxis, isProfile);
    return geo;
  }

  // Standard panel, sloped panel, profile, or door
  const minEdge = 0.012; // keep at least 12mm so geometry stays manifold
  const stl = part.kind === 'sloped' ? Math.max(0, (part.slopeTopLeft ?? 0) * MM_TO_M) : 0;
  const str = part.kind === 'sloped' ? Math.max(0, (part.slopeTopRight ?? 0) * MM_TO_M) : 0;
  const sbl = part.kind === 'sloped' ? Math.max(0, (part.slopeBottomLeft ?? 0) * MM_TO_M) : 0;
  const sbr = part.kind === 'sloped' ? Math.max(0, (part.slopeBottomRight ?? 0) * MM_TO_M) : 0;

  const yBottomLeft = -h / 2 + Math.min(sbl, h - minEdge);
  const yTopLeft = Math.max(yBottomLeft + minEdge, h / 2 - stl);

  const yBottomRight = -h / 2 + Math.min(sbr, h - minEdge);
  const yTopRight = Math.max(yBottomRight + minEdge, h / 2 - str);

  const bevel = Math.min(0.0014, w * 0.08, h * 0.08, d * 0.14);
  const innerW = Math.max(0.002, w - bevel * 2);
  const innerD = Math.max(0.002, d - bevel * 2);

  // Shrink slightly on Y for bevel so total outer bounding box matches exact mm dimensions
  const insetY = bevel;
  const hasEdgeCutouts = Boolean(
    part.cutouts?.some((c) => c.openEdge && c.openEdge !== 'none')
  );
  let shape: THREE.Shape;
  if (part.kind !== 'sloped' && (cornerR > 0.0005 || hasEdgeCutouts)) {
    shape = createRoundedRectShape(
      innerW,
      Math.max(0.004, h - bevel * 2),
      cornerR,
      part.cutouts
    );
  } else {
    shape = new THREE.Shape();
    shape.moveTo(-innerW / 2, yBottomLeft + insetY);
    shape.lineTo(innerW / 2, yBottomRight + insetY);
    shape.lineTo(innerW / 2, Math.max(yBottomRight + insetY + 0.002, yTopRight - insetY));
    shape.lineTo(-innerW / 2, Math.max(yBottomLeft + insetY + 0.002, yTopLeft - insetY));
    shape.closePath();
  }
  if (hasCutouts) {
    appendCutoutHoles(shape, part.cutouts, innerW, Math.max(0.01, h - bevel * 2));
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerD,
    bevelEnabled: bevel > 0.0002,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 24,
    steps: 1,
  });

  geo.translate(0, 0, -innerD / 2);
  geo.computeVertexNormals();
  const isProfile = part.kind === 'profile';
  applyWorldScaleUVs(geo, !!part.grainRotated, [w, h, d], undefined, part.id, isProfile);
  assignFaceEdgeGroups(geo, [w, h, d], undefined, isProfile);
  computeSmoothCreaseNormals(geo, 42);
  return geo;
}

/**
 * Ensure polygon vertices are ordered counter-clockwise so ExtrudeGeometry faces outward.
 */
export function ensureCounterClockwise(pts: [number, number][]): [number, number][] {
  let signedArea2 = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    signedArea2 += x1 * y2 - x2 * y1;
  }
  return signedArea2 < 0 ? [...pts].reverse() : pts;
}

/**
 * Compute true polygon surface area in m² (scaled to part.width × part.height if resized).
 */
export function computePolygonAreaM2(
  pts: [number, number][],
  targetWidthMm?: number,
  targetHeightMm?: number
): number {
  if (pts.length < 3) return 0;
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  let area2 = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    area2 += x1 * y2 - x2 * y1;
    if (x1 < minX) minX = x1;
    if (x1 > maxX) maxX = x1;
    if (y1 < minY) minY = y1;
    if (y1 > maxY) maxY = y1;
  }
  const rawAreaMm2 = Math.abs(area2) * 0.5;
  const rawW = Math.max(1, maxX - minX);
  const rawH = Math.max(1, maxY - minY);
  const scaleFactor =
    targetWidthMm && targetHeightMm
      ? (targetWidthMm / rawW) * (targetHeightMm / rawH)
      : 1;
  return (rawAreaMm2 * scaleFactor) / 1_000_000;
}

/**
 * Extract a 2D editable polygon [xMm, yMm] from any existing FurniturePart
 * (used when opening an existing board inside the 2D Sketch Editor).
 */
export function partToEditablePolygon(part: FurniturePart): {
  polygon: [number, number][];
  thicknessMm: number;
  orientation: 'vertical' | 'horizontal';
} {
  if (part.kind === 'custom' && part.archBeam) {
    const isHoriz = Math.abs(Math.abs(part.rotation[0]) - 90) < 15;
    return {
      polygon: buildArchBeamPolygon2D(
        part.width,
        part.height,
        part.archBeam.beamWidthMm,
        part.archBeam.style,
        28
      ),
      thicknessMm: part.depth,
      orientation: isHoriz ? 'horizontal' : 'vertical',
    };
  }

  if (part.kind === 'custom' && part.customPolygon && part.customPolygon.length >= 3) {
    // Re-scale stored polygon to current part.width × part.height so edits stay 1:1
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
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
    const scaled: [number, number][] = part.customPolygon.map(([px, py]) => [
      Math.round(((px - cx) / rawW) * part.width),
      Math.round(((py - cy) / rawH) * part.height),
    ]);
    const isHoriz = Math.abs(Math.abs(part.rotation[0]) - 90) < 15;
    return {
      polygon: scaled,
      thicknessMm: part.depth,
      orientation: isHoriz ? 'horizontal' : 'vertical',
    };
  }

  // Convert horizontal shelf (thin Y) into horizontal custom shape (width × depth, thickness = height)
  if (part.kind !== 'sloped' && part.height <= part.width && part.height <= part.depth && part.height <= 60) {
    const hw = Math.round(part.width / 2);
    const hd = Math.round(part.depth / 2);
    return {
      polygon: [
        [-hw, -hd],
        [hw, -hd],
        [hw, hd],
        [-hw, hd],
      ],
      thicknessMm: part.height,
      orientation: 'horizontal',
    };
  }

  // Convert vertical side panel (thin X) into vertical custom shape rotated 90° around Y
  if (part.kind !== 'sloped' && part.width <= part.height && part.width <= part.depth && part.width <= 60) {
    const hd = Math.round(part.depth / 2);
    const hh = Math.round(part.height / 2);
    return {
      polygon: [
        [-hd, -hh],
        [hd, -hh],
        [hd, hh],
        [-hd, hh],
      ],
      thicknessMm: part.width,
      orientation: 'vertical',
    };
  }

  // Standard Z-thin panel or sloped panel
  const hw = Math.round(part.width / 2);
  const hh = Math.round(part.height / 2);
  const stl = part.kind === 'sloped' ? part.slopeTopLeft ?? 0 : 0;
  const str = part.kind === 'sloped' ? part.slopeTopRight ?? 0 : 0;
  const sbl = part.kind === 'sloped' ? part.slopeBottomLeft ?? 0 : 0;
  const sbr = part.kind === 'sloped' ? part.slopeBottomRight ?? 0 : 0;

  return {
    polygon: [
      [-hw, -hh + sbl],
      [hw, -hh + sbr],
      [hw, hh - str],
      [-hw, hh - stl],
    ],
    thicknessMm: part.depth,
    orientation: 'vertical',
  };
}

/**
 * Procedural cabinet door/drawer opening hardware:
 * - 'bar': classic metallic bar handle
 * - 'tip_on': clean handleless front with internal magnetic push-to-open latch
 * - 'gola_j': anodized brushed aluminum J-channel edge profile
 * - 'chamfer_45': 45° beveled undercut finger-pull groove along the opening edge
 */
export function buildDoorHandleGroup(part: FurniturePart): THREE.Group | null {
  if (part.kind !== 'door') {
    return null;
  }

  const style = part.handleStyle ?? 'bar';
  const side = part.handleSide ?? 'none';

  // Tip-On handleless: sleek exterior + beveled circular steel magnetic strike plate flush on the back face
  // (the actual cylindrical push-to-open latch body is mounted stationary on the cabinet carcass)
  if (style === 'tip_on') {
    const group = new THREE.Group();
    group.name = 'door_tip_on_strike';
    const w = part.width * MM_TO_M;
    const h = part.height * MM_TO_M;
    const d = part.depth * MM_TO_M;
    const strikeMat = new THREE.MeshStandardMaterial({
      color: '#CDD4DD',
      metalness: 0.92,
      roughness: 0.2,
    });
    const screwDarkMat = new THREE.MeshStandardMaterial({
      color: '#2A3038',
      metalness: 0.45,
      roughness: 0.6,
    });

    const openSide =
      side !== 'none'
        ? side
        : part.hingeSide === 'left'
          ? 'right'
          : part.hingeSide === 'right'
            ? 'left'
            : 'top';
    const xPos = openSide === 'left' ? -w / 2 + 0.024 : openSide === 'right' ? w / 2 - 0.024 : 0;
    const yPos = openSide === 'top' ? h / 2 - 0.024 : 0;

    // Beveled Ø18 mm magnetic catch disc + recessed center countersunk screw
    const discGeo = new THREE.CylinderGeometry(0.0085, 0.0095, 0.0018, 16);
    discGeo.rotateX(Math.PI / 2);
    const strikePlate = new THREE.Mesh(discGeo, strikeMat);
    strikePlate.position.set(xPos, yPos, -d / 2 - 0.0009);

    const centerScrew = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0024, 0.0024, 0.0008, 10).rotateX(Math.PI / 2),
      screwDarkMat
    );
    centerScrew.position.set(xPos, yPos, -d / 2 - 0.0019);

    group.add(strikePlate, centerScrew);
    return group;
  }

  if (side === 'none') {
    return null;
  }

  const group = new THREE.Group();
  group.name = 'door_handle';

  const w = part.width * MM_TO_M;
  const h = part.height * MM_TO_M;
  const d = part.depth * MM_TO_M;
  const isHorizontal = side === 'top';

  if (style === 'gola_j') {
    // True extruded anodized brushed aluminum J-channel edge profile (listwa krawędziowa UKW/Gola)
    const aluMat = new THREE.MeshStandardMaterial({
      color: '#CFD6DF',
      metalness: 0.92,
      roughness: 0.2,
    });
    const grooveMat = new THREE.MeshStandardMaterial({
      color: '#1A1E24',
      metalness: 0.25,
      roughness: 0.72,
    });

    // J-hook cross-section in XY: hugs board thickness along X (-d/2..+d/2), protrudes front catch lip
    const lipT = 0.0026;
    const rearD = d * 0.5 + 0.001;
    const frontD = d * 0.5 + 0.011;
    const jShape = new THREE.Shape();
    jShape.moveTo(-rearD, 0.0015);
    jShape.lineTo(frontD, 0.0015);
    jShape.lineTo(frontD, -0.0145);
    jShape.lineTo(frontD - 0.0045, -0.0145);
    jShape.lineTo(frontD - 0.0045, -0.0095);
    jShape.lineTo(frontD - lipT, -0.0095);
    jShape.lineTo(frontD - lipT, -lipT);
    jShape.lineTo(d * 0.5 + 0.0006, -lipT);
    jShape.lineTo(d * 0.5 + 0.0006, -0.018);
    jShape.lineTo(d * 0.5 - lipT, -0.018);
    jShape.lineTo(d * 0.5 - lipT, -0.0012);
    jShape.lineTo(-rearD, -0.0012);
    jShape.closePath();

    if (isHorizontal) {
      const stripLen = Math.max(0.08, w - 0.003);
      const jGeo = new THREE.ExtrudeGeometry(jShape, {
        depth: stripLen,
        bevelEnabled: true,
        bevelThickness: 0.0005,
        bevelSize: 0.0004,
        bevelSegments: 1,
      });
      // X (depth) -> +Z, Y (down from top edge) -> +Y, Z (length) -> +X
      jGeo.translate(0, 0, -stripLen / 2);
      jGeo.rotateY(-Math.PI / 2);
      computeSmoothCreaseNormals(jGeo, 42);
      const lip = new THREE.Mesh(jGeo, aluMat);
      lip.position.set(0, h / 2, 0);
      lip.castShadow = true;

      const shadowGroove = new THREE.Mesh(
        new THREE.BoxGeometry(stripLen - 0.004, 0.009, 0.0045),
        grooveMat
      );
      shadowGroove.position.set(0, h / 2 - 0.007, d / 2 + 0.004);
      group.add(lip, shadowGroove);
    } else {
      const stripLen = Math.max(0.12, h - 0.003);
      const jGeo = new THREE.ExtrudeGeometry(jShape, {
        depth: stripLen,
        bevelEnabled: true,
        bevelThickness: 0.0005,
        bevelSize: 0.0004,
        bevelSegments: 1,
      });
      jGeo.translate(0, 0, -stripLen / 2);
      // Orient length along Y and edge lip along left or right X edge
      jGeo.rotateX(Math.PI / 2);
      if (side === 'left') {
        jGeo.rotateZ(Math.PI / 2);
      } else {
        jGeo.rotateZ(-Math.PI / 2);
      }
      computeSmoothCreaseNormals(jGeo, 42);
      const lip = new THREE.Mesh(jGeo, aluMat);
      lip.position.set(side === 'left' ? -w / 2 : w / 2, 0, 0);
      lip.castShadow = true;

      const shadowGroove = new THREE.Mesh(
        new THREE.BoxGeometry(0.009, stripLen - 0.004, 0.0045),
        grooveMat
      );
      shadowGroove.position.set(
        side === 'left' ? -w / 2 + 0.007 : w / 2 - 0.007,
        0,
        d / 2 + 0.004
      );
      group.add(lip, shadowGroove);
    }
    return group;
  }

  if (style === 'chamfer_45') {
    // 45° CNC-milled finger-pull bevel (frezowany podchwyt 45°) with crisp shadow & highlight crease
    const bevelMat = new THREE.MeshStandardMaterial({
      color: '#2B3038',
      metalness: 0.14,
      roughness: 0.52,
    });
    const creaseMat = new THREE.MeshStandardMaterial({
      color: '#525A66',
      metalness: 0.25,
      roughness: 0.38,
    });
    if (isHorizontal) {
      const stripLen = Math.max(0.08, w - 0.004);
      const bevel = new THREE.Mesh(new THREE.BoxGeometry(stripLen, 0.019, 0.0055), bevelMat);
      bevel.rotation.x = Math.PI / 4;
      bevel.position.set(0, h / 2 - 0.0085, d / 2 - 0.0018);
      const topCrease = new THREE.Mesh(new THREE.BoxGeometry(stripLen, 0.0018, 0.0022), creaseMat);
      topCrease.position.set(0, h / 2 - 0.0012, d / 2 - 0.0005);
      group.add(bevel, topCrease);
    } else {
      const stripLen = Math.max(0.12, h - 0.004);
      const bevel = new THREE.Mesh(new THREE.BoxGeometry(0.019, stripLen, 0.0055), bevelMat);
      bevel.rotation.y = side === 'left' ? -Math.PI / 4 : Math.PI / 4;
      bevel.position.set(
        side === 'left' ? -w / 2 + 0.0085 : w / 2 - 0.0085,
        0,
        d / 2 - 0.0018
      );
      const edgeCrease = new THREE.Mesh(new THREE.BoxGeometry(0.0018, stripLen, 0.0022), creaseMat);
      edgeCrease.position.set(
        side === 'left' ? -w / 2 + 0.0012 : w / 2 - 0.0012,
        0,
        d / 2 - 0.0005
      );
      group.add(bevel, edgeCrease);
    }
    return group;
  }

  // Architectural brushed/satin metallic bar handle ('bar') with chamfered end caps & flush mounting rosettes
  const handleMat = new THREE.MeshStandardMaterial({
    color: '#282C33',
    metalness: 0.86,
    roughness: 0.24,
  });
  const accentCollarMat = new THREE.MeshStandardMaterial({
    color: '#A7B1BD',
    metalness: 0.92,
    roughness: 0.18,
  });

  const barLength = Math.min(0.18, Math.max(0.11, (isHorizontal ? w : h) * 0.42));
  const standoffDepth = 0.025;
  const barRadius = 0.0052;
  const endCapLen = 0.0045;
  const coreLen = Math.max(0.06, barLength - endCapLen * 2);

  // Cylindrical grab rail (replaces flat rectangular bar for authentic specular reflections)
  const railGeo = new THREE.CylinderGeometry(barRadius, barRadius, coreLen, 14);
  if (isHorizontal) {
    railGeo.rotateZ(Math.PI / 2);
  }
  const barMesh = new THREE.Mesh(railGeo, handleMat);
  barMesh.position.set(0, 0, standoffDepth);
  barMesh.castShadow = true;
  group.add(barMesh);

  // Chamfered end ferrules on both ends of the grab bar
  const capGeo = new THREE.CylinderGeometry(barRadius * 0.72, barRadius, endCapLen, 14);
  for (const dir of [-1, 1] as const) {
    const cap = new THREE.Mesh(capGeo, handleMat);
    if (isHorizontal) {
      cap.rotation.z = dir === 1 ? -Math.PI / 2 : Math.PI / 2;
      cap.position.set(dir * (coreLen / 2 + endCapLen / 2), 0, standoffDepth);
    } else {
      cap.rotation.z = dir === 1 ? 0 : Math.PI;
      cap.position.set(0, dir * (coreLen / 2 + endCapLen / 2), standoffDepth);
    }
    cap.castShadow = true;
    group.add(cap);
  }

  // Tapered standoff posts + flush circular mounting rosettes + subtle brushed-steel junction rings
  const legGeo = new THREE.CylinderGeometry(0.0036, 0.0046, standoffDepth - 0.002, 12);
  legGeo.rotateX(Math.PI / 2);
  const rosetteGeo = new THREE.CylinderGeometry(0.0072, 0.0082, 0.0026, 14);
  rosetteGeo.rotateX(Math.PI / 2);
  const ringGeo = new THREE.CylinderGeometry(0.0055, 0.0055, 0.0018, 12);
  ringGeo.rotateX(Math.PI / 2);

  const offset = barLength * 0.34;
  for (const s of [-1, 1] as const) {
    const lx = isHorizontal ? s * offset : 0;
    const ly = isHorizontal ? 0 : s * offset;

    const rosette = new THREE.Mesh(rosetteGeo, handleMat);
    rosette.position.set(lx, ly, 0.0013);

    const leg = new THREE.Mesh(legGeo, handleMat);
    leg.position.set(lx, ly, standoffDepth * 0.5 + 0.001);
    leg.castShadow = true;

    const ring = new THREE.Mesh(ringGeo, accentCollarMat);
    ring.position.set(lx, ly, standoffDepth - barRadius - 0.0005);

    group.add(rosette, leg, ring);
  }

  const edgeInset = 0.042;
  if (side === 'left') {
    group.position.set(-w / 2 + edgeInset, Math.min(h * 0.22, h / 2 - barLength / 2 - 0.04), d / 2);
  } else if (side === 'right') {
    group.position.set(w / 2 - edgeInset, Math.min(h * 0.22, h / 2 - barLength / 2 - 0.04), d / 2);
  } else if (side === 'top') {
    group.position.set(0, h / 2 - edgeInset, d / 2);
  }

  return group;
}

/**
 * Procedural Ø35 mm concealed cup hinges (door-side recessed cup + flange; carcass mounting
 * plates and articulating hinge arms are built by hardware3D.ts so they stay anchored to the carcass
 * and NEVER protrude past closed doors).
 */
export function buildDoorHingesGroup(part: FurniturePart): THREE.Group | null {
  return buildDoorHingeCupsGroup(part);
}

/**
 * Visual machining overlay for Dado Grooves (nut pod plecy HDF / dno szuflady),
 * Recessed LED strip channels, System 32 Ø5 mm shelf-pin rows, and 45° miter chamfers (gerung).
 * Strictly confined to INTERIOR faces so grooves and LED strips never bleed through exterior cabinet walls.
 */
export function buildPartMachiningGroup(
  part: FurniturePart,
  allParts?: FurniturePart[]
): THREE.Group | null {
  const hasDado = Boolean(part.dadoGroove?.enabled);
  const hasLed = Boolean(part.ledGroove?.enabled);
  const hasSys32 = Boolean(part.system32ShelfHoles);
  const hasMiter = Boolean(
    part.miter45 &&
      (part.miter45.left || part.miter45.right || part.miter45.top || part.miter45.bottom)
  );
  if (!hasDado && !hasLed && !hasSys32 && !hasMiter) return null;

  const group = new THREE.Group();
  group.name = 'part_machining';
  const w = part.width * MM_TO_M;
  const h = part.height * MM_TO_M;
  const d = part.depth * MM_TO_M;

  const { innerX, innerY, isMiddleDivider } = inferInnerFaceDirection(part, allParts ?? []);
  const faceSignX = innerX === 0 ? 1 : innerX;
  const faceSignY = innerY === 0 ? 1 : innerY;

  if (hasDado && part.dadoGroove) {
    const g = part.dadoGroove;
    const grooveW = Math.max(0.003, g.widthMm * MM_TO_M);
    const inset = g.insetMm * MM_TO_M;
    const grooveMat = new THREE.MeshBasicMaterial({
      color: '#1C1917',
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const surfaceDepth = 0.0014; // thin recessed dark slot sitting strictly on the INNER face

    if (w <= h && w <= d) {
      // Vertical side panel or drawer side (X-thin): draw ONLY on interior X face (or both faces if divider)
      const faces: number[] = isMiddleDivider ? [-1, 1] : [faceSignX];
      for (const s of faces) {
        if (g.edge === 'bottom' || g.edge === 'top') {
          // Horizontal bottom/top dado groove (e.g. Blum undermount drawer box bottom groove +13 mm)
          const yPos = g.edge === 'bottom' ? -h / 2 + inset : h / 2 - inset;
          const strip = new THREE.Mesh(
            new THREE.BoxGeometry(surfaceDepth, grooveW, Math.max(0.01, d - 0.006)),
            grooveMat
          );
          strip.position.set(s * (w / 2 - surfaceDepth * 0.35), yPos, 0);
          strip.userData.disposeMaterial = true;
          group.add(strip);
        } else {
          // Vertical rear dado groove (e.g. HDF back groove near -Z)
          const zPos = -d / 2 + inset;
          const strip = new THREE.Mesh(
            new THREE.BoxGeometry(surfaceDepth, Math.max(0.01, h - 0.006), grooveW),
            grooveMat
          );
          strip.position.set(s * (w / 2 - surfaceDepth * 0.35), 0, zPos);
          strip.userData.disposeMaterial = true;
          group.add(strip);
        }
      }
    } else if (h <= w && h <= d) {
      // Horizontal deck/shelf (Y-thin): draw ONLY on interior Y face (+Y for bottom deck, -Y for top deck)
      const zPos = -d / 2 + inset;
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(0.01, w - 0.006), surfaceDepth, grooveW),
        grooveMat
      );
      strip.position.set(0, faceSignY * (h / 2 - surfaceDepth * 0.35), zPos);
      strip.userData.disposeMaterial = true;
      group.add(strip);
    } else {
      // Z-thin vertical panel (e.g. drawer box back / inner front with bottom HDF groove)
      const zSign = part.name.includes('tył') ? 1 : -1;
      const yPos = g.edge === 'top' ? h / 2 - inset : -h / 2 + inset;
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(0.01, w - 0.006), grooveW, surfaceDepth),
        grooveMat
      );
      strip.position.set(0, yPos, zSign * (d / 2 - surfaceDepth * 0.35));
      strip.userData.disposeMaterial = true;
      group.add(strip);
    }
  }

  if (hasLed && part.ledGroove) {
    const lg = part.ledGroove;
    const ledW = Math.max(0.008, lg.widthMm * MM_TO_M);
    const inset = lg.insetMm * MM_TO_M;
    const aluMat = new THREE.MeshStandardMaterial({
      color: '#C0C7D0',
      metalness: 0.82,
      roughness: 0.28,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const diffuserMat = new THREE.MeshStandardMaterial({
      color: '#FFF9E6',
      emissive: '#FFE8A3',
      emissiveIntensity: 0.75,
      roughness: 0.35,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    if (h <= w && h <= d) {
      // Horizontal bottom deck / shelf: LED strip recessed into underside (-Y face)
      const zPos = lg.edge === 'back' ? -d / 2 + inset : d / 2 - inset;
      const rail = new THREE.Mesh(new THREE.BoxGeometry(w - 0.012, 0.0024, ledW), aluMat);
      rail.position.set(0, -h / 2 - 0.0004, zPos);
      rail.userData.disposeMaterial = true;
      const diffuser = new THREE.Mesh(
        new THREE.BoxGeometry(w - 0.016, 0.0028, ledW * 0.68),
        diffuserMat
      );
      diffuser.position.set(0, -h / 2 - 0.0007, zPos);
      diffuser.userData.disposeMaterial = true;
      group.add(rail, diffuser);
    } else if (w <= h && w <= d) {
      // Vertical side wall: LED channel strictly on INTERIOR face (never shining through exterior wall!)
      const zPos = lg.edge === 'back' ? -d / 2 + inset : d / 2 - inset;
      const faces: number[] = isMiddleDivider ? [-1, 1] : [faceSignX];
      for (const s of faces) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.0022, h - 0.016, ledW), aluMat);
        rail.position.set(s * (w / 2 + 0.0003), 0, zPos);
        rail.userData.disposeMaterial = true;
        const diffuser = new THREE.Mesh(
          new THREE.BoxGeometry(0.0026, h - 0.02, ledW * 0.66),
          diffuserMat
        );
        diffuser.position.set(s * (w / 2 + 0.0006), 0, zPos);
        diffuser.userData.disposeMaterial = true;
        group.add(rail, diffuser);
      }
    }
  }

  // System 32 dual vertical columns of Ø5 mm shelf-pin holes (37 mm front & back inset, 32 mm pitch)
  if (hasSys32 && w <= h && w <= d && h >= 0.24 && d >= 0.16) {
    const holeMat = new THREE.MeshStandardMaterial({
      color: '#2A2520',
      roughness: 0.92,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const holeGeo = new THREE.CylinderGeometry(0.0025, 0.0025, 0.0012, 10);
    holeGeo.rotateZ(Math.PI / 2);

    const zFront = d / 2 - 0.037;
    const zBack = -d / 2 + 0.037;
    const yStart = -h / 2 + 0.096;
    const yEnd = h / 2 - 0.096;
    const pitch = 0.032; // exact 32 mm System 32 spacing
    const yCount = Math.max(0, Math.floor((yEnd - yStart) / pitch) + 1);
    const faces: number[] = isMiddleDivider ? [-1, 1] : [faceSignX];
    const totalHoles = yCount * 2 * faces.length;

    if (totalHoles > 0) {
      const inst = new THREE.InstancedMesh(holeGeo, holeMat, totalHoles);
      inst.name = 'system32_holes';
      const mat4 = new THREE.Matrix4();
      const quat = new THREE.Quaternion();
      const scale = new THREE.Vector3(1, 1, 1);
      const pos = new THREE.Vector3();
      let idx = 0;

      for (const s of faces) {
        const xFace = s * (w / 2 + 0.0002);
        for (let i = 0; i < yCount; i++) {
          const y = yStart + i * pitch;
          pos.set(xFace, y, zFront);
          mat4.compose(pos, quat, scale);
          inst.setMatrixAt(idx++, mat4);

          pos.set(xFace, y, zBack);
          mat4.compose(pos, quat, scale);
          inst.setMatrixAt(idx++, mat4);
        }
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.userData.disposeMaterial = true;
      group.add(inst);
    }
  }

  if (hasMiter && part.miter45) {
    const miterMat = new THREE.MeshBasicMaterial({
      color: '#F59E0B',
      transparent: true,
      opacity: 0.55,
    });
    const t = 0.0025;
    if (part.miter45.left) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(t, h, d + 0.001), miterMat);
      m.position.set(-w / 2, 0, 0);
      m.userData.disposeMaterial = true;
      group.add(m);
    }
    if (part.miter45.right) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(t, h, d + 0.001), miterMat);
      m.position.set(w / 2, 0, 0);
      m.userData.disposeMaterial = true;
      group.add(m);
    }
    if (part.miter45.top) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, t, d + 0.001), miterMat);
      m.position.set(0, h / 2, 0);
      m.userData.disposeMaterial = true;
      group.add(m);
    }
    if (part.miter45.bottom) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, t, d + 0.001), miterMat);
      m.position.set(0, -h / 2, 0);
      m.userData.disposeMaterial = true;
      group.add(m);
    }
  }

  return group;
}

/**
 * Builds rich, multi-mesh 3D models for wardrobe interiors and built-in kitchen appliances
 * (closet rod with hangers, pull-out wire cargo basket, induction hob, sink with faucet, built-in oven).
 */
export function buildApplianceGroup(part: FurniturePart): THREE.Group | null {
  if (part.kind !== 'appliance' || !part.applianceModel) return null;

  const group = new THREE.Group();
  const w = Math.max(0.04, part.width * MM_TO_M);
  const h = Math.max(0.02, part.height * MM_TO_M);
  const d = Math.max(0.02, part.depth * MM_TO_M);

  const chromeMat = new THREE.MeshStandardMaterial({
    color: '#D8DEE6',
    metalness: 0.92,
    roughness: 0.16,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: '#1E2228',
    metalness: 0.65,
    roughness: 0.35,
  });
  const glassBlackMat = new THREE.MeshPhysicalMaterial({
    color: '#101216',
    roughness: 0.08,
    metalness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });

  if (part.applianceModel === 'wardrobe_rod') {
    // Oval polished chrome hanging bar
    const bar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.011, 0.011, Math.max(0.08, w - 0.012), 18),
      chromeMat
    );
    bar.rotation.z = Math.PI / 2;
    bar.scale.set(1, 1, 0.62);
    bar.castShadow = true;
    group.add(bar);

    // Left & right mounting rosettes
    const flangeGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.008, 16);
    flangeGeo.rotateZ(Math.PI / 2);
    const fL = new THREE.Mesh(flangeGeo, chromeMat);
    fL.position.x = -w / 2 + 0.004;
    const fR = new THREE.Mesh(flangeGeo.clone(), chromeMat);
    fR.position.x = w / 2 - 0.004;
    group.add(fL, fR);

    // 3 realistic wooden coat hangers suspended on the rod
    const woodMat = new THREE.MeshStandardMaterial({
      color: '#B88956',
      roughness: 0.58,
      metalness: 0.02,
    });
    const hangerCount = w > 0.55 ? 3 : 2;
    for (let i = 0; i < hangerCount; i++) {
      const frac = (i / (hangerCount - 1) - 0.5) * 0.52;
      const hx = w * frac;
      const hook = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.0025, 8, 16, Math.PI * 1.4), chromeMat);
      hook.position.set(hx, 0.002, 0);
      hook.rotation.y = Math.PI / 2;
      const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.014, 0.19), woodMat);
      leftArm.position.set(hx, -0.055, -0.085);
      leftArm.rotation.x = 0.28;
      const rightArm = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.014, 0.19), woodMat);
      rightArm.position.set(hx, -0.055, 0.085);
      rightArm.rotation.x = -0.28;
      const crossBar = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.32, 8), woodMat);
      crossBar.rotation.x = Math.PI / 2;
      crossBar.position.set(hx, -0.082, 0);
      group.add(hook, leftArm, rightArm, crossBar);
    }
  } else if (part.applianceModel === 'induction_hob') {
    // Sleek flush glass ceramic cooktop
    const base = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.55, d), darkMetalMat);
    base.position.y = -h * 0.2;
    const topGlass = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.28, d), glassBlackMat);
    topGlass.position.y = h * 0.22;
    topGlass.receiveShadow = true;
    group.add(base, topGlass);

    // 4 etched induction zone rings
    const ringMat = new THREE.MeshBasicMaterial({ color: '#94A3B8', side: THREE.DoubleSide });
    const zones: Array<[number, number, number]> = [
      [-w * 0.24, -d * 0.2, Math.min(w, d) * 0.19],
      [w * 0.24, -d * 0.18, Math.min(w, d) * 0.16],
      [-w * 0.24, d * 0.18, Math.min(w, d) * 0.15],
      [w * 0.24, d * 0.18, Math.min(w, d) * 0.2],
    ];
    for (const [zx, zz, r] of zones) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.003, r, 28), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(zx, h * 0.37, zz);
      group.add(ring);
    }
    // Red touch-slider control bar
    const ctrl = new THREE.Mesh(
      new THREE.PlaneGeometry(w * 0.34, 0.012),
      new THREE.MeshBasicMaterial({ color: '#EF4444' })
    );
    ctrl.rotation.x = -Math.PI / 2;
    ctrl.position.set(0, h * 0.37, d * 0.4);
    group.add(ctrl);
  } else if (part.applianceModel === 'kitchen_sink') {
    const steelMat = new THREE.MeshStandardMaterial({
      color: '#C7CDD4',
      metalness: 0.88,
      roughness: 0.24,
    });
    const innerMat = new THREE.MeshStandardMaterial({
      color: '#9BA3AD',
      metalness: 0.84,
      roughness: 0.32,
    });
    const drainDarkMat = new THREE.MeshStandardMaterial({
      color: '#1E232B',
      metalness: 0.5,
      roughness: 0.6,
    });

    // True hollow 4-wall + recessed floor stainless steel kitchen basin
    const rimH = 0.006;
    const wallT = 0.006;
    const bw = w * 0.84;
    const bd = d * 0.72;
    const basinZ = d * 0.06;
    const bh = Math.max(0.11, h - rimH);
    const rimY = h / 2 - rimH / 2;

    // 4 outer top rim strips framing the true hollow basin opening
    const leftRimW = (w - bw) / 2;
    const backRimD = Math.max(0.035, d / 2 + (basinZ - bd / 2));
    const frontRimD = Math.max(0.02, d / 2 - (basinZ + bd / 2));

    const rimBack = new THREE.Mesh(new THREE.BoxGeometry(w, rimH, backRimD), steelMat);
    rimBack.position.set(0, rimY, -d / 2 + backRimD / 2);
    const rimFront = new THREE.Mesh(new THREE.BoxGeometry(w, rimH, frontRimD), steelMat);
    rimFront.position.set(0, rimY, d / 2 - frontRimD / 2);
    const rimLeft = new THREE.Mesh(new THREE.BoxGeometry(leftRimW, rimH, bd), steelMat);
    rimLeft.position.set(-w / 2 + leftRimW / 2, rimY, basinZ);
    const rimRight = new THREE.Mesh(new THREE.BoxGeometry(leftRimW, rimH, bd), steelMat);
    rimRight.position.set(w / 2 - leftRimW / 2, rimY, basinZ);
    group.add(rimBack, rimFront, rimLeft, rimRight);

    // 4 recessed vertical stainless basin walls + solid recessed bottom floor
    const wallY = h / 2 - rimH - bh / 2;
    const wallLeft = new THREE.Mesh(new THREE.BoxGeometry(wallT, bh, bd), innerMat);
    wallLeft.position.set(-bw / 2 - wallT / 2, wallY, basinZ);
    const wallRight = new THREE.Mesh(new THREE.BoxGeometry(wallT, bh, bd), innerMat);
    wallRight.position.set(bw / 2 + wallT / 2, wallY, basinZ);
    const wallFront = new THREE.Mesh(new THREE.BoxGeometry(bw + wallT * 2, bh, wallT), innerMat);
    wallFront.position.set(0, wallY, basinZ + bd / 2 + wallT / 2);
    const wallBack = new THREE.Mesh(new THREE.BoxGeometry(bw + wallT * 2, bh, wallT), innerMat);
    wallBack.position.set(0, wallY, basinZ - bd / 2 - wallT / 2);
    const basinFloor = new THREE.Mesh(new THREE.BoxGeometry(bw + wallT * 2, wallT, bd + wallT * 2), innerMat);
    basinFloor.position.set(0, h / 2 - rimH - bh, basinZ);
    group.add(wallLeft, wallRight, wallFront, wallBack, basinFloor);

    // Chrome basket strainer drain sitting inside the recessed basin floor + rear overflow slot
    const floorTopY = h / 2 - rimH - bh + wallT / 2;
    const drainRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.044, 0.04, 0.005, 20),
      chromeMat
    );
    drainRing.position.set(0, floorTopY + 0.002, basinZ - bd * 0.08);
    const drainHole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.026, 0.006, 16),
      drainDarkMat
    );
    drainHole.position.set(0, floorTopY + 0.0025, basinZ - bd * 0.08);
    const overflowSlot = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.012, 0.003), drainDarkMat);
    overflowSlot.position.set(0, h / 2 - rimH - 0.028, basinZ - bd / 2 + 0.001);
    group.add(drainRing, drainHole, overflowSlot);

    // Arched gooseneck chrome kitchen faucet
    const tapBaseZ = -d * 0.4;
    const tapPost = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.17, 14), chromeMat);
    tapPost.position.set(0, h / 2 + 0.085, tapBaseZ);
    const tapArch = new THREE.Mesh(
      new THREE.TorusGeometry(0.085, 0.011, 10, 22, Math.PI),
      chromeMat
    );
    tapArch.rotation.y = Math.PI / 2;
    tapArch.position.set(0, h / 2 + 0.17, tapBaseZ + 0.085);
    const tapSpout = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.045, 12), chromeMat);
    tapSpout.position.set(0, h / 2 + 0.15, tapBaseZ + 0.17);
    const lever = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.085, 8), chromeMat);
    lever.rotation.z = -Math.PI / 2.4;
    lever.position.set(0.048, h / 2 + 0.06, tapBaseZ);
    group.add(tapPost, tapArch, tapSpout, lever);
  } else if (part.applianceModel === 'builtin_oven') {
    // Dark metal body
    const body = new THREE.Mesh(new THREE.BoxGeometry(w * 0.96, h * 0.96, d * 0.92), darkMetalMat);
    body.position.z = -d * 0.04;
    // Gloss black glass front door
    const front = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.024), glassBlackMat);
    front.position.z = d / 2 - 0.012;
    front.castShadow = true;
    // Top stainless control bezel
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.17, 0.026), chromeMat);
    bezel.position.set(0, h * 0.415, d / 2 - 0.011);
    // Digital clock display strip
    const display = new THREE.Mesh(
      new THREE.BoxGeometry(w * 0.24, h * 0.065, 0.006),
      new THREE.MeshBasicMaterial({ color: '#0F172A' })
    );
    display.position.set(0, h * 0.415, d / 2 + 0.004);
    const clockGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(w * 0.15, h * 0.024),
      new THREE.MeshBasicMaterial({ color: '#38BDF8' })
    );
    clockGlow.position.set(0, h * 0.415, d / 2 + 0.008);
    // 2 rotary control knobs
    const knobGeo = new THREE.CylinderGeometry(0.02, 0.022, 0.02, 16);
    knobGeo.rotateX(Math.PI / 2);
    const knobL = new THREE.Mesh(knobGeo, chromeMat);
    knobL.position.set(-w * 0.28, h * 0.415, d / 2 + 0.012);
    const knobR = new THREE.Mesh(knobGeo.clone(), chromeMat);
    knobR.position.set(w * 0.28, h * 0.415, d / 2 + 0.012);
    // Tubular stainless oven handle
    const handleBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.01, 0.01, w * 0.78, 12),
      chromeMat
    );
    handleBar.rotation.z = Math.PI / 2;
    handleBar.position.set(0, h * 0.25, d / 2 + 0.038);
    const standGeo = new THREE.CylinderGeometry(0.007, 0.007, 0.034, 8);
    standGeo.rotateX(Math.PI / 2);
    const sL = new THREE.Mesh(standGeo, chromeMat);
    sL.position.set(-w * 0.34, h * 0.25, d / 2 + 0.018);
    const sR = new THREE.Mesh(standGeo.clone(), chromeMat);
    sR.position.set(w * 0.34, h * 0.25, d / 2 + 0.018);
    // Subtle inner viewing window frame
    const win = new THREE.Mesh(
      new THREE.PlaneGeometry(w * 0.74, h * 0.48),
      new THREE.MeshStandardMaterial({ color: '#1F242B', roughness: 0.2, metalness: 0.4 })
    );
    win.position.set(0, -h * 0.08, d / 2 + 0.002);
    group.add(body, front, bezel, display, clockGlow, knobL, knobR, handleBar, sL, sR, win);
  } else if (part.applianceModel === 'wire_cargo') {
    // Pull-out 2-tier chrome wire cargo basket
    const postGeo = new THREE.CylinderGeometry(0.006, 0.006, h, 8);
    const corners: [number, number][] = [
      [-w / 2 + 0.01, -d / 2 + 0.01],
      [w / 2 - 0.01, -d / 2 + 0.01],
      [-w / 2 + 0.01, d / 2 - 0.01],
      [w / 2 - 0.01, d / 2 - 0.01],
    ];
    for (const [cx, cz] of corners) {
      const post = new THREE.Mesh(postGeo, chromeMat);
      post.position.set(cx, 0, cz);
      group.add(post);
    }

    const tiers = [-h * 0.36, h * 0.14];
    for (const ty of tiers) {
      // Perimeter rails (bottom + guard rail)
      for (const railOffY of [0, 0.085]) {
        const frontR = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, w - 0.02, 8), chromeMat);
        frontR.rotation.z = Math.PI / 2;
        frontR.position.set(0, ty + railOffY, d / 2 - 0.01);
        const backR = frontR.clone();
        backR.position.z = -d / 2 + 0.01;
        const leftR = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, d - 0.02, 8), chromeMat);
        leftR.rotation.x = Math.PI / 2;
        leftR.position.set(-w / 2 + 0.01, ty + railOffY, 0);
        const rightR = leftR.clone();
        rightR.position.x = w / 2 - 0.01;
        group.add(frontR, backR, leftR, rightR);
      }
      // Wire grid rods on bottom of basket
      const wireCount = Math.max(4, Math.min(9, Math.round(w / 0.045)));
      for (let i = 0; i < wireCount; i++) {
        const wx = -w / 2 + 0.02 + ((w - 0.04) * i) / (wireCount - 1);
        const wire = new THREE.Mesh(
          new THREE.CylinderGeometry(0.0025, 0.0025, d - 0.02, 6),
          chromeMat
        );
        wire.rotation.x = Math.PI / 2;
        wire.position.set(wx, ty, 0);
        group.add(wire);
      }
    }
  } else if (part.applianceModel && isSanitaryToiletType(part.applianceModel)) {
    const wcGroup = buildSanitaryToilet3D(part.applianceModel, w, h, d);
    wcGroup.position.set(0, -h / 2, -d / 2);
    group.add(wcGroup);
  } else {
    const extGroup = buildExtendedAppliance3D(part.applianceModel, w, h, d);
    if (extGroup) {
      // Dispose unused top-level materials created in buildApplianceGroup
      chromeMat.dispose();
      darkMetalMat.dispose();
      glassBlackMat.dispose();
      return extGroup;
    }
  }

  return group;
}

/**
 * Shared geometries & materials for realistic 3D fasteners (screws, confirmats, M8 bolts, dowels).
 * Convention: Origin [0,0,0] is the board surface; +Y points outward along the surface normal;
 * shaft penetrates inward along -Y.
 */
export function buildFastenerGroup(
  type: ScrewType,
  selected: boolean,
  auditStatus?: FastenerAuditStatus
): THREE.Group {
  const group = new THREE.Group();

  const isWarn = auditStatus === 'through' || auditStatus === 'air';
  const highlightColor = '#F59E0B';
  const warnColor = '#EF4444';
  const activeColor = (base: string) =>
    selected ? highlightColor : isWarn ? warnColor : base;
  const activeEmissive = selected
    ? new THREE.Color('#92400E')
    : isWarn
      ? new THREE.Color('#991B1B')
      : new THREE.Color('#000000');

  if (type === 'wood_4x45') {
    // Yellow-zinc plated wood screw 4×45 mm (Spax / PZ2 countersunk with helical thread & drill tip)
    const headMat = new THREE.MeshStandardMaterial({
      color: activeColor('#D9AE4E'),
      metalness: 0.88,
      roughness: 0.24,
      emissive: activeEmissive,
    });
    const threadMat = new THREE.MeshStandardMaterial({
      color: activeColor('#B98E34'),
      metalness: 0.85,
      roughness: 0.32,
      emissive: activeEmissive,
    });
    const slotMat = new THREE.MeshStandardMaterial({
      color: '#2C220D',
      metalness: 0.35,
      roughness: 0.75,
    });

    // 45° conical countersunk head + thin machined top chamfer lip
    const headCone = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0046, 0.0020, 0.0032, 16),
      headMat
    );
    headCone.position.y = -0.0004;
    const headRim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0043, 0.0046, 0.0005, 16),
      headMat
    );
    headRim.position.y = 0.0014;
    group.add(headCone, headRim);

    // PZ2 Pozidriv cross recess (primary cross + 45° secondary star ticks)
    const slot1 = new THREE.Mesh(new THREE.BoxGeometry(0.0052, 0.0007, 0.0011), slotMat);
    slot1.position.y = 0.00155;
    const slot2 = new THREE.Mesh(new THREE.BoxGeometry(0.0011, 0.0007, 0.0052), slotMat);
    slot2.position.y = 0.00155;
    const pzTick1 = new THREE.Mesh(new THREE.BoxGeometry(0.0034, 0.0006, 0.0005), slotMat);
    pzTick1.rotation.y = Math.PI / 4;
    pzTick1.position.y = 0.00155;
    const pzTick2 = new THREE.Mesh(new THREE.BoxGeometry(0.0034, 0.0006, 0.0005), slotMat);
    pzTick2.rotation.y = -Math.PI / 4;
    pzTick2.position.y = 0.00155;
    group.add(slot1, slot2, pzTick1, pzTick2);

    // Smooth upper clamping shank (12 mm) + lower threaded core (27 mm)
    const upperNeck = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0019, 0.0019, 0.012, 10),
      headMat
    );
    upperNeck.position.y = -0.008;
    const threadCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0015, 0.0012, 0.027, 10),
      headMat
    );
    threadCore.position.y = -0.0275;
    // Sharp tapered drill point at tip (-41..-45 mm)
    const drillTip = new THREE.Mesh(
      new THREE.ConeGeometry(0.0013, 0.0045, 10),
      headMat
    );
    drillTip.rotation.x = Math.PI;
    drillTip.position.y = -0.043;
    group.add(upperNeck, threadCore, drillTip);

    // 10 pitched helical thread flights along lower shank (single instanced draw call)
    const threadGeo = new THREE.TorusGeometry(0.00185, 0.00048, 6, 12);
    threadGeo.rotateX(Math.PI / 2);
    const threadCount = 10;
    const threads = new THREE.InstancedMesh(threadGeo, threadMat, threadCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < threadCount; i++) {
      const frac = i / (threadCount - 1);
      const yPos = -0.0155 - frac * 0.0245;
      const taper = 1 - frac * 0.16;
      dummy.position.set(0, yPos, 0);
      dummy.rotation.set(0.16, 0, 0.08);
      dummy.scale.set(taper, 1, taper);
      dummy.updateMatrix();
      threads.setMatrixAt(i, dummy.matrix);
    }
    threads.instanceMatrix.needsUpdate = true;
    group.add(threads);
  } else if (type === 'confirmat_7x50') {
    // Zinc-plated furniture confirmat 7×50 mm (flanged countersunk head + 4 mm Allen hex socket + deep coarse threads)
    const mat = new THREE.MeshStandardMaterial({
      color: activeColor('#D4DBE3'),
      metalness: 0.9,
      roughness: 0.22,
      emissive: activeEmissive,
    });
    const threadMat = new THREE.MeshStandardMaterial({
      color: activeColor('#B4BDC8'),
      metalness: 0.88,
      roughness: 0.3,
      emissive: activeEmissive,
    });
    const hexMat = new THREE.MeshStandardMaterial({
      color: '#232830',
      metalness: 0.45,
      roughness: 0.65,
    });

    // Flat top wafer + countersunk under-cone
    const headTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0056, 0.0056, 0.0014, 18),
      mat
    );
    headTop.position.y = 0.0007;
    const headTaper = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0056, 0.0035, 0.0024, 16),
      mat
    );
    headTaper.position.y = -0.0012;
    group.add(headTop, headTaper);

    // Recessed 4 mm Allen hex socket
    const hexSocket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0025, 0.0025, 0.0009, 6),
      hexMat
    );
    hexSocket.position.y = 0.0014;
    group.add(hexSocket);

    // Thick Ø7 mm smooth guiding shoulder (10 mm) + Ø4.8 mm core shaft + blunt pilot tip
    const shoulder = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0034, 0.0034, 0.01, 12),
      mat
    );
    shoulder.position.y = -0.0074;
    const coreShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0024, 0.0022, 0.036, 12),
      mat
    );
    coreShaft.position.y = -0.030;
    const bluntTip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0022, 0.0014, 0.0035, 10),
      mat
    );
    bluntTip.position.y = -0.0495;
    group.add(shoulder, coreShaft, bluntTip);

    // 11 deep coarse furniture thread rings (Ø7 mm outer crest)
    const threadGeo = new THREE.TorusGeometry(0.0031, 0.00072, 6, 14);
    threadGeo.rotateX(Math.PI / 2);
    const threadCount = 11;
    const threads = new THREE.InstancedMesh(threadGeo, threadMat, threadCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < threadCount; i++) {
      const frac = i / (threadCount - 1);
      const yPos = -0.0145 - frac * 0.0325;
      dummy.position.set(0, yPos, 0);
      dummy.rotation.set(0.14, 0, 0.06);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      threads.setMatrixAt(i, dummy.matrix);
    }
    threads.instanceMatrix.needsUpdate = true;
    group.add(threads);
  } else if (type === 'minifix_15') {
    // Authentic Hettich / Häfele Minifix Ø15 mm eccentric cam lock + stepped steel dowel bolt
    const zincMat = new THREE.MeshStandardMaterial({
      color: activeColor('#B6C0CC'),
      metalness: 0.91,
      roughness: 0.22,
      emissive: activeEmissive,
    });
    const steelPinMat = new THREE.MeshStandardMaterial({
      color: activeColor('#D2D9E2'),
      metalness: 0.92,
      roughness: 0.18,
      emissive: activeEmissive,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: '#252A33',
      metalness: 0.45,
      roughness: 0.65,
    });

    // Subtle flush entry collar ring marking the dowel axis on host face
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0044, 0.0044, 0.0012, 14),
      darkMat
    );
    collar.position.y = 0.0004;
    group.add(collar);

    // Stepped Minifix steel dowel bolt: threaded wood tip + flange stop + smooth neck + spherical capture head
    const threadBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0026, 0.0022, 0.011, 10),
      steelPinMat
    );
    threadBase.position.y = -0.0055;
    const stopFlange = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0042, 0.0042, 0.002, 12),
      steelPinMat
    );
    stopFlange.position.y = -0.0115;
    const pinShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0024, 0.0024, 0.018, 12),
      steelPinMat
    );
    pinShaft.position.y = -0.021;
    const ballHead = new THREE.Mesh(
      new THREE.SphereGeometry(0.0038, 10, 8),
      steelPinMat
    );
    ballHead.position.y = -0.033;
    group.add(threadBase, stopFlange, pinShaft, ballHead);

    // 4 wood-entry thread rings on upper anchor section
    const boltThreadGeo = new THREE.TorusGeometry(0.0028, 0.00048, 5, 10);
    boltThreadGeo.rotateX(Math.PI / 2);
    const boltThreads = new THREE.InstancedMesh(boltThreadGeo, zincMat, 4);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 4; i++) {
      dummy.position.set(0, -0.0025 - i * 0.0023, 0);
      dummy.rotation.set(0.12, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      boltThreads.setMatrixAt(i, dummy.matrix);
    }
    boltThreads.instanceMatrix.needsUpdate = true;
    group.add(boltThreads);

    // Ø15 mm die-cast zinc eccentric cam lock drum seated 34 mm deep inside mating board
    const camDrum = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0075, 0.0075, 0.012, 18),
      zincMat
    );
    camDrum.rotation.x = Math.PI / 2;
    camDrum.position.y = -0.034;

    // Outer lip flange + dark PZ2 tightening cross-slot + directional arrow notch on cam face
    const camRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.0066, 0.0006, 6, 18),
      steelPinMat
    );
    camRim.position.set(0, -0.034, 0.0061);
    const camSlot1 = new THREE.Mesh(new THREE.BoxGeometry(0.0072, 0.0014, 0.0012), darkMat);
    camSlot1.position.set(0, -0.034, 0.006);
    const camSlot2 = new THREE.Mesh(new THREE.BoxGeometry(0.0014, 0.0072, 0.0012), darkMat);
    camSlot2.position.set(0, -0.034, 0.006);
    // Dark radial locking entry pocket on drum side
    const camNotch = new THREE.Mesh(new THREE.BoxGeometry(0.0044, 0.004, 0.009), darkMat);
    camNotch.position.set(0, -0.0272, 0);
    group.add(camDrum, camRim, camSlot1, camSlot2, camNotch);
  } else if (type === 'bolt_m8') {
    // Structural M8 DIN 933 hex bolt + DIN 125 washer + threaded shank + M8 Nyloc hex nut
    const steelMat = new THREE.MeshStandardMaterial({
      color: activeColor('#7A8491'),
      metalness: 0.88,
      roughness: 0.28,
      emissive: activeEmissive,
    });
    const threadMat = new THREE.MeshStandardMaterial({
      color: activeColor('#58616D'),
      metalness: 0.84,
      roughness: 0.36,
      emissive: activeEmissive,
    });
    const nylocBlueMat = new THREE.MeshStandardMaterial({
      color: '#2563EB',
      metalness: 0.1,
      roughness: 0.55,
    });

    // Beveled DIN 125 flat washer flush on surface
    const washer = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0094, 0.0098, 0.0016, 18),
      steelMat
    );
    washer.position.y = 0.0008;
    group.add(washer);

    // Hex bolt head + circular forged boss crown on top
    const hexHead = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0074, 0.0074, 0.0052, 6),
      steelMat
    );
    hexHead.position.y = 0.0042;
    const headCrown = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0056, 0.0064, 0.0008, 12),
      steelMat
    );
    headCrown.position.y = 0.0071;
    group.add(hexHead, headCrown);

    // M8 bolt core shank (54 mm)
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0038, 0.0038, 0.054, 12),
      steelMat
    );
    shaft.position.y = -0.027;
    const endChamfer = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0038, 0.003, 0.0018, 12),
      steelMat
    );
    endChamfer.position.y = -0.0548;
    group.add(shaft, endChamfer);

    // 12 fine metric M8 thread pitch rings along lower 32 mm
    const threadGeo = new THREE.TorusGeometry(0.00385, 0.00048, 5, 12);
    threadGeo.rotateX(Math.PI / 2);
    const threadCount = 12;
    const threads = new THREE.InstancedMesh(threadGeo, threadMat, threadCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < threadCount; i++) {
      dummy.position.set(0, -0.020 - i * 0.0028, 0);
      dummy.rotation.set(0.09, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      threads.setMatrixAt(i, dummy.matrix);
    }
    threads.instanceMatrix.needsUpdate = true;
    group.add(threads);

    // Mating rear washer + M8 hex nut + blue Nyloc locking collar near bottom end
    const rearWasher = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0094, 0.0094, 0.0014, 16),
      steelMat
    );
    rearWasher.position.y = -0.0435;
    const hexNut = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0074, 0.0074, 0.0064, 6),
      steelMat
    );
    hexNut.position.y = -0.0475;
    const nylocRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.0044, 0.0009, 6, 14),
      nylocBlueMat
    );
    nylocRing.rotation.x = Math.PI / 2;
    nylocRing.position.y = -0.051;
    group.add(rearWasher, hexNut, nylocRing);
  } else {
    // Fluted beechwood dowel Ø8×35 mm with 45° chamfered ends and 8 longitudinal glue grooves
    const woodMat = new THREE.MeshStandardMaterial({
      color: activeColor('#CAA068'),
      roughness: 0.72,
      metalness: 0.02,
      emissive: activeEmissive,
    });
    const grooveMat = new THREE.MeshStandardMaterial({
      color: activeColor('#8C6335'),
      roughness: 0.85,
      metalness: 0.0,
      emissive: activeEmissive,
    });

    // Main cylindrical body (31 mm) + top & bottom 45° chamfered cones (2 mm each)
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.004, 0.004, 0.031, 16),
      woodMat
    );
    body.position.y = -0.016;
    const topChamfer = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0029, 0.004, 0.002, 16),
      woodMat
    );
    topChamfer.position.y = 0.0005;
    const botChamfer = new THREE.Mesh(
      new THREE.CylinderGeometry(0.004, 0.0029, 0.002, 16),
      woodMat
    );
    botChamfer.position.y = -0.0325;
    group.add(body, topChamfer, botChamfer);

    // 8 longitudinal fluted glue grooves (single instanced draw call)
    const fluteGeo = new THREE.BoxGeometry(0.00055, 0.0295, 0.00045);
    const fluteCount = 8;
    const flutes = new THREE.InstancedMesh(fluteGeo, grooveMat, fluteCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < fluteCount; i++) {
      const ang = (i / fluteCount) * Math.PI * 2;
      dummy.position.set(Math.cos(ang) * 0.00395, -0.016, Math.sin(ang) * 0.00395);
      dummy.rotation.set(0, -ang, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      flutes.setMatrixAt(i, dummy.matrix);
    }
    flutes.instanceMatrix.needsUpdate = true;
    group.add(flutes);
  }

  if (isWarn) {
    const ringGeo = new THREE.RingGeometry(0.0085, 0.012, 20);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#EF4444',
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.0022;
    group.add(ring);
  }

  return group;
}

/**
 * Compute axis-aligned bounding box in mm for a part (accounting for its rotation)
 */
export function getPartWorldBoundsMm(part: FurniturePart): {
  min: [number, number, number];
  max: [number, number, number];
} {
  const euler = new THREE.Euler(
    THREE.MathUtils.degToRad(part.rotation[0]),
    THREE.MathUtils.degToRad(part.rotation[1]),
    THREE.MathUtils.degToRad(part.rotation[2]),
    'XYZ'
  );
  const quat = new THREE.Quaternion().setFromEuler(euler);
  const hx = part.width / 2;
  const hy = part.height / 2;
  const hz = part.depth / 2;

  const corners = [
    new THREE.Vector3(-hx, -hy, -hz),
    new THREE.Vector3(hx, -hy, -hz),
    new THREE.Vector3(-hx, hy, -hz),
    new THREE.Vector3(hx, hy, -hz),
    new THREE.Vector3(-hx, -hy, hz),
    new THREE.Vector3(hx, -hy, hz),
    new THREE.Vector3(-hx, hy, hz),
    new THREE.Vector3(hx, hy, hz),
  ];

  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;

  for (const c of corners) {
    c.applyQuaternion(quat);
    const wx = c.x + part.position[0];
    const wy = c.y + part.position[1];
    const wz = c.z + part.position[2];
    if (wx < minX) minX = wx;
    if (wy < minY) minY = wy;
    if (wz < minZ) minZ = wz;
    if (wx > maxX) maxX = wx;
    if (wy > maxY) maxY = wy;
    if (wz > maxZ) maxZ = wz;
  }

  return {
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
  };
}

/**
 * Compute overall furniture dimensions in mm
 */
export function getProjectDimensionsMm(parts: FurniturePart[]): {
  width: number;
  height: number;
  depth: number;
} {
  if (parts.length === 0) return { width: 0, height: 0, depth: 0 };
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;

  for (const part of parts) {
    const b = getPartWorldBoundsMm(part);
    minX = Math.min(minX, b.min[0]);
    minY = Math.min(minY, b.min[1]);
    minZ = Math.min(minZ, b.min[2]);
    maxX = Math.max(maxX, b.max[0]);
    maxY = Math.max(maxY, b.max[1]);
    maxZ = Math.max(maxZ, b.max[2]);
  }

  return {
    width: Math.round(maxX - minX),
    height: Math.round(maxY - minY),
    depth: Math.round(maxZ - minZ),
  };
}

/**
 * Automatically detects structural joints between touching boards along X, Y, and Z faces
 * and generates ONLY physically valid, relationally bound fasteners verified by auditSingleFastener.
 * Pass `filterPartId` to auto-fasten only the joints touching one specific board (e.g. from context menu).
 */
export function autoDetectJointFasteners(
  parts: FurniturePart[],
  existing: Fastener[],
  screwType: ScrewType,
  filterPartId?: string
): Fastener[] {
  const added: Fastener[] = [];
  const zones = computeJointZones(parts, screwType);

  const partMap = new Map<string, FurniturePart>();
  const boxMap = new Map<string, WorldBox>();
  for (const p of parts) {
    partMap.set(p.id, p);
    boxMap.set(p.id, getPartWorldBox(p));
  }

  // Precompute world positions of existing fasteners so we never double-fasten the same joint spot
  const placedWorldPoints: THREE.Vector3[] = [];
  for (const f of existing) {
    const host = partMap.get(f.partId);
    if (!host) continue;
    placedWorldPoints.push(partLocalToWorld(host, f.localPosition));
  }

  const isNearAnyFastener = (worldPt: THREE.Vector3) => {
    for (const pt of placedWorldPoints) {
      if (pt.distanceToSquared(worldPt) < 34 * 34) return true;
    }
    return false;
  };

  const baseScrewOrder: ScrewType[] = [
    screwType,
    ...(['wood_4x45', 'confirmat_7x50', 'minifix_15', 'dowel_8x35', 'bolt_m8'] as ScrewType[]).filter(
      (t) => t !== screwType
    ),
  ];

  for (const z of zones) {
    if (filterPartId && z.hostPartId !== filterPartId && z.targetPartId !== filterPartId) {
      continue;
    }

    const host = partMap.get(z.hostPartId);
    const other = partMap.get(z.targetPartId);
    if (!host || !other) continue;

    const longSpan = z.longMax - z.longMin;
    const count =
      longSpan > 900 ? 4 : longSpan > 380 ? 3 : longSpan > 90 ? 2 : 1;
    const margin = count === 1 ? longSpan * 0.5 : Math.min(55, longSpan * 0.22);
    const axisIdx = z.axis === 'x' ? 0 : z.axis === 'y' ? 1 : 2;
    const normalWorld = new THREE.Vector3(...z.normalWorld);

    const zoneScrewOrder: ScrewType[] = [
      z.recommendedScrew,
      ...baseScrewOrder.filter((t) => t !== z.recommendedScrew),
    ];

    for (let k = 0; k < count; k++) {
      const longCoord =
        count === 1
          ? z.longMin + longSpan * 0.5
          : z.longMin + margin + (k / (count - 1)) * (longSpan - margin * 2);

      const paramU =
        longSpan > 1 ? (longCoord - z.longMin) / longSpan : 0.5;

      const coords: [number, number, number] = [0, 0, 0];
      coords[axisIdx] = z.faceCoordMm;
      coords[z.longAxisIdx] = longCoord;
      coords[z.shortAxisIdx] = z.shortMid;

      const headWorld = new THREE.Vector3(coords[0], coords[1], coords[2]);
      if (!isWorldPointInsidePart(headWorld, host, 1.5)) continue;
      if (isNearAnyFastener(headWorld)) continue;

      const localPos = worldToPartLocal(host, headWorld);
      const localNorm = worldNormalToPartLocal(host, normalWorld);

      let validType: ScrewType | null = null;
      for (const candidateType of zoneScrewOrder) {
        const probeFastener: Fastener = {
          id: '__auto_probe__',
          partId: host.id,
          type: candidateType,
          localPosition: localPos,
          localNormal: localNorm,
        };
        const audit = auditSingleFastener(probeFastener, parts, partMap, boxMap);
        if (audit && audit.status === 'ok' && audit.targetPartName === other.name) {
          validType = candidateType;
          break;
        }
      }

      if (!validType) continue;

      added.push({
        id: `f_auto_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        partId: host.id,
        type: validType,
        localPosition: localPos,
        localNormal: localNorm,
        targetPartId: other.id,
        jointAxis: z.axis,
        jointParamU: Number(paramU.toFixed(4)),
      });
      placedWorldPoints.push(headWorld);
    }
  }

  // Secondary pass: non-orthogonal / rotated panels & diagonal braces (e.g. sloped roof, tilted shelf + lip, steel brace)
  const isAligned90 = (p: FurniturePart) =>
    Math.abs(p.rotation[0] % 90) < 1 &&
    Math.abs(p.rotation[1] % 90) < 1 &&
    Math.abs(p.rotation[2] % 90) < 1;

  const isEligibleRotatedHost = (p: FurniturePart) =>
    p.kind !== 'door' &&
    p.kind !== 'appliance' &&
    p.kind !== 'countertop' &&
    p.materialId !== 'glass_clear' &&
    p.hardwareTag !== 'leg' &&
    p.hardwareTag !== 'drawer_box' &&
    Math.min(p.width, p.height, p.depth) >= 8 &&
    Math.min(p.width, p.height, p.depth) <= 44;

  const isSteelMat = (id: string) => id === 'steel_black' || id === 'steel_galv';

  for (const host of parts) {
    if (isAligned90(host) || !isEligibleRotatedHost(host)) continue;
    const hBox = boxMap.get(host.id)!;

    // Identify the thinnest local axis of the rotated part (the face normal direction to screw through)
    const dims: Array<{ axis: 0 | 1 | 2; size: number }> = (
      [
        { axis: 0 as const, size: host.width },
        { axis: 1 as const, size: host.height },
        { axis: 2 as const, size: host.depth },
      ]
    ).sort((a, b) => a.size - b.size);
    const thinIdx = dims[0].axis;
    const uIdx = dims[1].axis;
    const vIdx = dims[2].axis;
    const halfThin = dims[0].size / 2;
    const uSize = dims[1].size;
    const vSize = dims[2].size;

    const uSteps = Math.max(1, Math.min(9, Math.round(uSize / 120)));
    const vSteps = Math.max(1, Math.min(13, Math.round(vSize / 120)));

    for (const other of parts) {
      if (
        other.id === host.id ||
        other.kind === 'door' ||
        other.kind === 'appliance' ||
        other.materialId === 'glass_clear' ||
        other.hardwareTag === 'leg' ||
        other.hardwareTag === 'drawer_box'
      ) {
        continue;
      }
      if (filterPartId && host.id !== filterPartId && other.id !== filterPartId) continue;

      const oBox = boxMap.get(other.id)!;
      if (
        hBox.maxX < oBox.minX - 6 ||
        hBox.minX > oBox.maxX + 6 ||
        hBox.maxY < oBox.minY - 6 ||
        hBox.minY > oBox.maxY + 6 ||
        hBox.maxZ < oBox.minZ - 6 ||
        hBox.minZ > oBox.maxZ + 6
      ) {
        continue;
      }

      const pairOrder: ScrewType[] =
        isSteelMat(host.materialId) || isSteelMat(other.materialId)
          ? ['bolt_m8', 'wood_4x45', ...baseScrewOrder.filter((t) => t !== 'bolt_m8' && t !== 'wood_4x45')]
          : ['wood_4x45', ...baseScrewOrder.filter((t) => t !== 'wood_4x45')];

      // Try both faces (+thin and -thin) along a clean grid in host local space
      const validHits: Array<{
        localPos: [number, number, number];
        localNorm: [number, number, number];
        worldPos: THREE.Vector3;
        type: ScrewType;
      }> = [];

      for (const sign of [1, -1] as const) {
        const localNorm: [number, number, number] = [0, 0, 0];
        localNorm[thinIdx] = sign;

        for (let iu = 0; iu < uSteps; iu++) {
          const uFrac = uSteps === 1 ? 0.5 : (iu + 0.5) / uSteps;
          const uVal = (uFrac - 0.5) * (uSize - Math.min(24, uSize * 0.15));
          for (let iv = 0; iv < vSteps; iv++) {
            const vFrac = vSteps === 1 ? 0.5 : (iv + 0.5) / vSteps;
            const vVal = (vFrac - 0.5) * (vSize - Math.min(24, vSize * 0.15));

            const localPos: [number, number, number] = [0, 0, 0];
            localPos[thinIdx] = Number((sign * halfThin).toFixed(1));
            localPos[uIdx] = Number(uVal.toFixed(1));
            localPos[vIdx] = Number(vVal.toFixed(1));

            const headWorld = partLocalToWorld(host, localPos);
            if (isNearAnyFastener(headWorld)) continue;

            for (const candidateType of pairOrder) {
              const audit = auditSingleFastener(
                {
                  id: '__auto_rot_probe__',
                  partId: host.id,
                  type: candidateType,
                  localPosition: localPos,
                  localNormal: localNorm,
                },
                parts,
                partMap,
                boxMap
              );
              if (audit && audit.status === 'ok' && audit.targetPartName === other.name) {
                validHits.push({ localPos, localNorm, worldPos: headWorld, type: candidateType });
                break;
              }
            }
          }
        }
      }

      if (validHits.length === 0) continue;

      // Pick up to 2 well-spaced fasteners per rotated host-target pair (ends if wide, center if narrow)
      const selectedHits =
        validHits.length <= 2
          ? validHits
          : [validHits[0], validHits[validHits.length - 1]];

      for (const hit of selectedHits) {
        if (isNearAnyFastener(hit.worldPos)) continue;
        added.push({
          id: `f_auto_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          partId: host.id,
          type: hit.type,
          localPosition: hit.localPos,
          localNormal: hit.localNorm,
          targetPartId: other.id,
        });
        placedWorldPoints.push(hit.worldPos);
      }
    }
  }

  return added;
}

function partLocalToWorld(
  part: FurniturePart,
  localMm: [number, number, number]
): THREE.Vector3 {
  const euler = new THREE.Euler(
    THREE.MathUtils.degToRad(part.rotation[0]),
    THREE.MathUtils.degToRad(part.rotation[1]),
    THREE.MathUtils.degToRad(part.rotation[2]),
    'XYZ'
  );
  const quat = new THREE.Quaternion().setFromEuler(euler);
  return new THREE.Vector3(localMm[0], localMm[1], localMm[2])
    .applyQuaternion(quat)
    .add(new THREE.Vector3(...part.position));
}

function worldToPartLocal(part: FurniturePart, worldMm: THREE.Vector3): [number, number, number] {
  const euler = new THREE.Euler(
    THREE.MathUtils.degToRad(part.rotation[0]),
    THREE.MathUtils.degToRad(part.rotation[1]),
    THREE.MathUtils.degToRad(part.rotation[2]),
    'XYZ'
  );
  const invQuat = new THREE.Quaternion().setFromEuler(euler).invert();
  const rel = worldMm.clone().sub(new THREE.Vector3(...part.position)).applyQuaternion(invQuat);
  return [
    Number(rel.x.toFixed(1)),
    Number(rel.y.toFixed(1)),
    Number(rel.z.toFixed(1)),
  ];
}

function worldNormalToPartLocal(part: FurniturePart, normalWorld: THREE.Vector3): [number, number, number] {
  const euler = new THREE.Euler(
    THREE.MathUtils.degToRad(part.rotation[0]),
    THREE.MathUtils.degToRad(part.rotation[1]),
    THREE.MathUtils.degToRad(part.rotation[2]),
    'XYZ'
  );
  const invQuat = new THREE.Quaternion().setFromEuler(euler).invert();
  const n = normalWorld.clone().applyQuaternion(invQuat).normalize();
  return [Number(n.x.toFixed(3)), Number(n.y.toFixed(3)), Number(n.z.toFixed(3))];
}
