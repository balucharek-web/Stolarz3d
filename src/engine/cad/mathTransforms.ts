import * as THREE from 'three';
import type { FurniturePart } from '../../types/furniture';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export interface PartObb {
  center: THREE.Vector3;
  axes: [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  half: [number, number, number];
}

/**
 * Canonical quaternion representation of a part's orientation (unit quaternion in S³).
 * Uses `part.orientationQuat` directly when present and consistent with `part.rotation`
 * (avoiding Euler XYZ gimbal-lock drift at pitch = ±90°), while automatically respecting
 * any explicit external Euler edit made via legacy UI controls.
 */
export function getPartQuaternion(part: FurniturePart): THREE.Quaternion {
  const euler = new THREE.Euler(
    part.rotation[0] * DEG2RAD,
    part.rotation[1] * DEG2RAD,
    part.rotation[2] * DEG2RAD,
    'XYZ'
  );
  const qEuler = new THREE.Quaternion().setFromEuler(euler).normalize();

  if (part.orientationQuat && part.orientationQuat.length === 4) {
    const [qx, qy, qz, qw] = part.orientationQuat;
    const normSq = qx * qx + qy * qy + qz * qz + qw * qw;
    if (Number.isFinite(normSq) && normSq > 1e-8) {
      const qStored = new THREE.Quaternion(qx, qy, qz, qw).normalize();
      // If stored quaternion represents the same 3D rotation within ~1.8° (|dot| > 0.9995),
      // prefer the exact stored quaternion to prevent gimbal-lock rounding drift.
      if (Math.abs(qStored.dot(qEuler)) > 0.9995) {
        return qStored;
      }
    }
  }
  return qEuler;
}

/**
 * Serializes a unit quaternion to a canonical `[x, y, z, w]` tuple with `w >= 0`
 * (resolving the antipodal double-cover ambiguity q ~ -q in SO(3)).
 */
export function quaternionToTuple(q: THREE.Quaternion): [number, number, number, number] {
  const nq = q.clone().normalize();
  const sign = nq.w < 0 ? -1 : 1;
  return [
    Math.round(nq.x * sign * 1e7) / 1e7,
    Math.round(nq.y * sign * 1e7) / 1e7,
    Math.round(nq.z * sign * 1e7) / 1e7,
    Math.round(nq.w * sign * 1e7) / 1e7,
  ];
}

/**
 * Converts a quaternion back to clean canonical Euler angles in degrees [-180, 180]
 * for UI display & JSON serialization, with explicit gimbal-lock stabilization near θ_y = ±90°.
 */
export function quaternionToCanonicalEulerDeg(q: THREE.Quaternion): [number, number, number] {
  const nq = q.clone().normalize();
  const norm = (rad: number) => {
    let deg = rad * RAD2DEG;
    while (deg > 180) deg -= 360;
    while (deg <= -180) deg += 360;
    const snapped = Math.round(deg * 1000) / 1000;
    return Math.abs(snapped) < 1e-6 ? 0 : snapped;
  };

  // Explicit rotation matrix extraction for XYZ Euler to handle |sin(ry)| -> 1 cleanly without jitter
  const m = new THREE.Matrix4().makeRotationFromQuaternion(nq).elements;
  // Column-major: m[0]=r00, m[4]=r01, m[8]=r02, m[1]=r10, m[5]=r11, m[9]=r12, m[2]=r20, m[6]=r21, m[10]=r22
  const r02 = Math.max(-1, Math.min(1, m[8]));
  const ry = Math.asin(r02);
  let rx: number;
  let rz: number;
  if (Math.abs(r02) < 1 - 1e-7) {
    rx = Math.atan2(-m[9], m[10]);
    rz = Math.atan2(-m[4], m[0]);
  } else {
    // Gimbal lock singularity (θ_y = ±90°): fix rz = 0 canonically so θ_x absorbs the combined roll/yaw smoothly
    rx = Math.atan2(m[6], m[5]);
    rz = 0;
  }
  return [norm(rx), norm(ry), norm(rz)];
}

/**
 * Geodesic Spherical Linear Interpolation (SLERP) on S³ between two part orientations.
 */
export function slerpPartOrientation(
  partA: FurniturePart,
  partB: FurniturePart,
  t: number
): { rotation: [number, number, number]; orientationQuat: [number, number, number, number] } {
  const qA = getPartQuaternion(partA);
  const qB = getPartQuaternion(partB);
  const qOut = new THREE.Quaternion().slerpQuaternions(qA, qB, Math.max(0, Math.min(1, t))).normalize();
  return {
    rotation: quaternionToCanonicalEulerDeg(qOut),
    orientationQuat: quaternionToTuple(qOut),
  };
}

/**
 * Builds the 4x4 rigid-body world transform matrix (mm) for a part (T * R).
 */
export function partToMatrix4(part: FurniturePart): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  const q = getPartQuaternion(part);
  const pos = new THREE.Vector3(part.position[0], part.position[1], part.position[2]);
  const scale = new THREE.Vector3(1, 1, 1);
  return m.compose(pos, q, scale);
}

/**
 * Extracts position (mm), canonical Euler degrees, and exact unit quaternion from a 4x4 rigid transform matrix.
 */
export function matrix4ToPartPose(m: THREE.Matrix4): {
  position: [number, number, number];
  rotation: [number, number, number];
  orientationQuat: [number, number, number, number];
} {
  const pos = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  m.decompose(pos, q, scale);
  q.normalize();
  return {
    position: [
      Math.round(pos.x * 1000) / 1000,
      Math.round(pos.y * 1000) / 1000,
      Math.round(pos.z * 1000) / 1000,
    ],
    rotation: quaternionToCanonicalEulerDeg(q),
    orientationQuat: quaternionToTuple(q),
  };
}

/**
 * Composes an incremental rotation around a world-space unit axis cleanly via quaternions
 * (gimbal-lock free for compound roof rafter / hip / valley orientations and pitch = ±90°!).
 */
export function rotatePartAroundWorldAxis(
  part: FurniturePart,
  worldAxis: [number, number, number],
  angleDeg: number,
  pivotWorldMm?: [number, number, number]
): {
  position: [number, number, number];
  rotation: [number, number, number];
  orientationQuat: [number, number, number, number];
} {
  const axisVec = new THREE.Vector3(...worldAxis).normalize();
  const qDelta = new THREE.Quaternion().setFromAxisAngle(axisVec, angleDeg * DEG2RAD);
  const qCurr = getPartQuaternion(part);
  const qNext = qDelta.clone().multiply(qCurr).normalize();

  const pos = new THREE.Vector3(...part.position);
  if (pivotWorldMm) {
    const pivot = new THREE.Vector3(...pivotWorldMm);
    pos.sub(pivot).applyQuaternion(qDelta).add(pivot);
  }

  return {
    position: [
      Math.round(pos.x * 1000) / 1000,
      Math.round(pos.y * 1000) / 1000,
      Math.round(pos.z * 1000) / 1000,
    ],
    rotation: quaternionToCanonicalEulerDeg(qNext),
    orientationQuat: quaternionToTuple(qNext),
  };
}

/**
 * Builds the 3D Oriented Bounding Box (OBB) of a part in world millimeters.
 */
export function buildPartObb(part: FurniturePart): PartObb {
  const q = getPartQuaternion(part);
  return {
    center: new THREE.Vector3(part.position[0], part.position[1], part.position[2]),
    axes: [
      new THREE.Vector3(1, 0, 0).applyQuaternion(q),
      new THREE.Vector3(0, 1, 0).applyQuaternion(q),
      new THREE.Vector3(0, 0, 1).applyQuaternion(q),
    ],
    half: [part.width * 0.5, part.height * 0.5, part.depth * 0.5],
  };
}

/**
 * Exact 15-axis 3D Separating Axis Theorem (SAT) overlap test for two Oriented Bounding Boxes.
 * Returns minimum penetration depth in mm (> toleranceMm if colliding), or 0 if separated.
 */
export function obbOverlapSatMm(a: PartObb, b: PartObb, toleranceMm: number): number {
  const diff = new THREE.Vector3().subVectors(b.center, a.center);
  let minOverlap = Infinity;

  const testAxis = (axis: THREE.Vector3): boolean => {
    const lenSq = axis.lengthSq();
    if (lenSq < 1e-8) return true; // parallel cross-product axis -> skip
    const invLen = 1 / Math.sqrt(lenSq);
    const nx = axis.x * invLen;
    const ny = axis.y * invLen;
    const nz = axis.z * invLen;

    const rA =
      a.half[0] * Math.abs(a.axes[0].x * nx + a.axes[0].y * ny + a.axes[0].z * nz) +
      a.half[1] * Math.abs(a.axes[1].x * nx + a.axes[1].y * ny + a.axes[1].z * nz) +
      a.half[2] * Math.abs(a.axes[2].x * nx + a.axes[2].y * ny + a.axes[2].z * nz);
    const rB =
      b.half[0] * Math.abs(b.axes[0].x * nx + b.axes[0].y * ny + b.axes[0].z * nz) +
      b.half[1] * Math.abs(b.axes[1].x * nx + b.axes[1].y * ny + b.axes[1].z * nz) +
      b.half[2] * Math.abs(b.axes[2].x * nx + b.axes[2].y * ny + b.axes[2].z * nz);
    const dist = Math.abs(diff.x * nx + diff.y * ny + diff.z * nz);
    const overlap = rA + rB - dist;
    if (overlap <= toleranceMm) return false;
    if (overlap < minOverlap) minOverlap = overlap;
    return true;
  };

  for (let i = 0; i < 3; i++) {
    if (!testAxis(a.axes[i])) return 0;
  }
  for (let j = 0; j < 3; j++) {
    if (!testAxis(b.axes[j])) return 0;
  }
  const cross = new THREE.Vector3();
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      cross.crossVectors(a.axes[i], b.axes[j]);
      if (!testAxis(cross)) return 0;
    }
  }
  return Number.isFinite(minOverlap) ? minOverlap : 0;
}
