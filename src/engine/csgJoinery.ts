import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CarpentryJoineryOp, MiterEdgesConfig } from '../types/furniture';

const MM_TO_M = 0.001;

/**
 * Builds an exact watertight 3D prism geometry for a board/panel with real physical 45° miter bevels
 * (`miter45.left`, `miter45.right`, `miter45.top`, `miter45.bottom`) along its primary thin axis.
 * Front face keeps full outer dimensions; back face steps inward by `thickness` on each mitered edge
 * so two 45° panels meet at an exact crisp 90° mitered corner with zero gap and zero Z-fighting!
 */
export function buildMiteredPanelGeometry(
  w: number,
  h: number,
  d: number,
  miter: MiterEdgesConfig
): THREE.BufferGeometry {
  // Determine thin axis (thickness) vs face axes (U, V)
  const thinAxis: 'x' | 'y' | 'z' =
    d <= w && d <= h ? 'z' : h <= w && h <= d ? 'y' : 'x';

  const U = thinAxis === 'z' ? w : thinAxis === 'y' ? w : d;
  const V = thinAxis === 'z' ? h : thinAxis === 'y' ? d : h;
  const T = thinAxis === 'z' ? d : thinAxis === 'y' ? h : w;

  // Clamp bevel inset to 48% of face span so opposite 45° miters never self-intersect
  const maxU = U * 0.48;
  const maxV = V * 0.48;
  const inL = miter.left ? Math.min(T, maxU) : 0;
  const inR = miter.right ? Math.min(T, maxU) : 0;
  const inT = miter.top ? Math.min(T, maxV) : 0;
  const inB = miter.bottom ? Math.min(T, maxV) : 0;

  // Local (u, v, t) corners: front face t = +T/2 (full), back face t = -T/2 (stepped inward by 45°)
  const f0: [number, number, number] = [-U / 2, -V / 2, T / 2];
  const f1: [number, number, number] = [U / 2, -V / 2, T / 2];
  const f2: [number, number, number] = [U / 2, V / 2, T / 2];
  const f3: [number, number, number] = [-U / 2, V / 2, T / 2];

  const b0: [number, number, number] = [-U / 2 + inL, -V / 2 + inB, -T / 2];
  const b1: [number, number, number] = [U / 2 - inR, -V / 2 + inB, -T / 2];
  const b2: [number, number, number] = [U / 2 - inR, V / 2 - inT, -T / 2];
  const b3: [number, number, number] = [-U / 2 + inL, V / 2 - inT, -T / 2];

  // Map (u, v, t) -> Three.js local (x, y, z) keeping right-handed orientation
  const toXYZ = (p: [number, number, number]): [number, number, number] => {
    const [u, v, t] = p;
    if (thinAxis === 'z') return [u, v, t];
    if (thinAxis === 'y') return [u, t, -v];
    return [t, v, -u];
  };

  const positions: number[] = [];
  const uvs: number[] = [];

  const pushQuad = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number]
  ) => {
    const a = toXYZ(p0);
    const b = toXYZ(p1);
    const c = toXYZ(p2);
    const e = toXYZ(p3);
    positions.push(...a, ...b, ...c, ...a, ...c, ...e);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
  };

  // Outward-facing CCW quads
  pushQuad(f0, f1, f2, f3); // Front (+t)
  pushQuad(b1, b0, b3, b2); // Back (-t)
  pushQuad(b0, f0, f3, b3); // Left (-u)
  pushQuad(f1, b1, b2, f2); // Right (+u)
  pushQuad(f3, f2, b2, b3); // Top (+v)
  pushQuad(b0, b1, f1, f0); // Bottom (-v)

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

interface SubBox {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  w0: number;
  w1: number;
}

/**
 * Exact 3D Constructive Solid Geometry (CSG) axis-aligned box subtraction:
 * splits `box` into up to 6 non-overlapping watertight sub-boxes excluding `cut`.
 */
function subtractAxisBox(box: SubBox, cut: SubBox): SubBox[] {
  const ix0 = Math.max(box.u0, cut.u0);
  const ix1 = Math.min(box.u1, cut.u1);
  const iy0 = Math.max(box.v0, cut.v0);
  const iy1 = Math.min(box.v1, cut.v1);
  const iz0 = Math.max(box.w0, cut.w0);
  const iz1 = Math.min(box.w1, cut.w1);

  const eps = 1e-5;
  if (ix1 - ix0 <= eps || iy1 - iy0 <= eps || iz1 - iz0 <= eps) {
    return [box];
  }

  const out: SubBox[] = [];
  // Left & Right slabs along U
  if (ix0 - box.u0 > eps) out.push({ ...box, u1: ix0 });
  if (box.u1 - ix1 > eps) out.push({ ...box, u0: ix1 });
  // Bottom & Top slabs along V (clamped to [ix0, ix1])
  if (iy0 - box.v0 > eps) out.push({ u0: ix0, u1: ix1, v0: box.v0, v1: iy0, w0: box.w0, w1: box.w1 });
  if (box.v1 - iy1 > eps) out.push({ u0: ix0, u1: ix1, v0: iy1, v1: box.v1, w0: box.w0, w1: box.w1 });
  // Back & Front slabs along W (clamped to [ix0, ix1] x [iy0, iy1])
  if (iz0 - box.w0 > eps) out.push({ u0: ix0, u1: ix1, v0: iy0, v1: iy1, w0: box.w0, w1: iz0 });
  if (box.w1 - iz1 > eps) out.push({ u0: ix0, u1: ix1, v0: iy0, v1: iy1, w0: iz1, w1: box.w1 });
  return out;
}

function makeNonIndexedBox(b: SubBox): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(b.u1 - b.u0, b.v1 - b.v0, b.w1 - b.w0);
  g.translate((b.u0 + b.u1) * 0.5, (b.v0 + b.v1) * 0.5, (b.w0 + b.w1) * 0.5);
  const nonIdx = g.index ? g.toNonIndexed() : g;
  if (g.index) g.dispose();
  return nonIdx;
}

function makeFlaredDovetailTenonGeo(
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  wHalfOuter: number,
  wHalfNeck: number
): THREE.BufferGeometry {
  // Trapezoidal 14° dovetail tenon extruded along V (height) so it flares smoothly toward the tip
  const shape = new THREE.Shape();
  shape.moveTo(u0, -wHalfNeck);
  shape.lineTo(u1, -wHalfOuter);
  shape.lineTo(u1, wHalfOuter);
  shape.lineTo(u0, wHalfNeck);
  shape.closePath();

  const extrude = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.002, v1 - v0),
    bevelEnabled: false,
  });
  // ExtrudeGeometry builds in XY extruded along +Z; rotate so (X->U, Z->V, Y->W)
  extrude.rotateX(-Math.PI / 2);
  extrude.translate(0, v0, 0);
  const nonIdx = extrude.index ? extrude.toNonIndexed() : extrude;
  if (extrude.index) extrude.dispose();
  return nonIdx;
}

/**
 * Exact watertight extruded 2D polygon prism along W ([-E/2, +E/2]) in beam local (U, V, W) space.
 * Used for true planar birdsmouth rafter seat-and-plumb cuts (zero staircase artifacts!).
 */
function makeExactUvPrismAlongW(
  uvLoopCcw: Array<[number, number]>,
  w0: number,
  w1: number
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(uvLoopCcw[0][0], uvLoopCcw[0][1]);
  for (let i = 1; i < uvLoopCcw.length; i++) {
    shape.lineTo(uvLoopCcw[i][0], uvLoopCcw[i][1]);
  }
  shape.closePath();
  const extrude = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.001, w1 - w0),
    bevelEnabled: false,
  });
  extrude.translate(0, 0, w0);
  const nonIdx = extrude.index ? extrude.toNonIndexed() : extrude;
  if (extrude.index) extrude.dispose();
  return nonIdx;
}

/**
 * Exact watertight extruded 2D polygon prism along U ([u0, u1]) in beam local (U, V, W) space.
 * Shape coordinates are (W, V) extruded along +U — used for exact 14° flared dovetail pocket cheeks!
 */
function makeExactVwPrismAlongU(
  wvLoopCcw: Array<[number, number]>,
  u0: number,
  u1: number
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(wvLoopCcw[0][0], wvLoopCcw[0][1]);
  for (let i = 1; i < wvLoopCcw.length; i++) {
    shape.lineTo(wvLoopCcw[i][0], wvLoopCcw[i][1]);
  }
  shape.closePath();
  const extrude = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.001, u1 - u0),
    bevelEnabled: false,
  });
  // ExtrudeGeometry sits in (X=w, Y=v, Z=u in [0, u1-u0]).
  // Map (X, Y, Z) -> (U=Z+u0, V=Y, W=-X) via rotateY(+PI/2) or direct vertex remap preserving right-handedness!
  // Let's rotateY(+PI/2): (x, y, z) -> (z, y, -x), then mirror X? No: det(rotateY(+PI/2)) = +1!
  // Wait: if we feed (-w, v) into shape, rotateY(+PI/2) sends (-w, v, z) -> (z, v, w) with det = +1!
  extrude.dispose();

  const shapeMapped = new THREE.Shape();
  shapeMapped.moveTo(-wvLoopCcw[0][0], wvLoopCcw[0][1]);
  for (let i = 1; i < wvLoopCcw.length; i++) {
    shapeMapped.lineTo(-wvLoopCcw[i][0], wvLoopCcw[i][1]);
  }
  shapeMapped.closePath();
  const geo = new THREE.ExtrudeGeometry(shapeMapped, {
    depth: Math.max(0.001, u1 - u0),
    bevelEnabled: false,
  });
  geo.rotateY(Math.PI / 2);
  geo.translate(u0, 0, 0);
  const nonIdx = geo.index ? geo.toNonIndexed() : geo;
  if (geo.index) geo.dispose();
  return nonIdx;
}

/**
 * Builds true 3D CSG carpentry joinery geometry for structural timber beams & posts:
 * - `mortise`: genuine 4-walled recessed 3D blind/through pocket (NEVER cuts through side cheeks!)
 * - `tenon`: genuine 4-shoulder stepped 3D tenon (stepped on both height AND thickness!)
 * - `half_lap`: exact 3D lap notch
 * - `dovetail_notch`: exact analytical 14° flared trapezoidal socket (smooth beveled cheeks, zero staircase steps!)
 * - `dovetail_tenon`: flared 14° trapezoidal tenon tongue at beam end
 * - `birdsmouth`: exact analytical planar 90° seat-and-plumb rafter cut (smooth planes, zero staircase steps!)
 */
export function buildCsgJoineryBeamGeometry(
  w: number,
  h: number,
  d: number,
  joinery: CarpentryJoineryOp[]
): THREE.BufferGeometry {
  // Identify beam's longest axis (U = length), secondary axis (V = height/depth), tertiary axis (W = width)
  const dims: Array<{ axis: 'x' | 'y' | 'z'; val: number }> = [
    { axis: 'x', val: w },
    { axis: 'y', val: h },
    { axis: 'z', val: d },
  ];
  dims.sort((a, b) => b.val - a.val);
  const longAxis = dims[0].axis;
  const secondAxis = dims[1].axis;
  const L = dims[0].val;
  const T = dims[1].val;
  const E = dims[2].val;

  let solids: SubBox[] = [
    { u0: -L / 2, u1: L / 2, v0: -T / 2, v1: T / 2, w0: -E / 2, w1: E / 2 },
  ];
  const extraGeos: THREE.BufferGeometry[] = [];

  const subtractCut = (cut: SubBox) => {
    const next: SubBox[] = [];
    for (const s of solids) {
      next.push(...subtractAxisBox(s, cut));
    }
    solids = next;
  };

  for (const j of joinery) {
    const jLen = Math.min(L * 0.45, Math.max(0.01, j.lengthMm * MM_TO_M));
    const jDep = Math.min(T * 0.78, Math.max(0.005, j.depthMm * MM_TO_M));
    const jWid = Math.min(
      E * 0.75,
      Math.max(0.008, (j.widthMm ? j.widthMm * MM_TO_M : E * 0.42))
    );

    let u0 = -L / 2;
    let u1 = -L / 2 + jLen;
    if (j.end === 'end') {
      u0 = L / 2 - jLen;
      u1 = L / 2;
    } else if (j.end === 'middle') {
      const off = Math.max(-L / 2 + jLen / 2, Math.min(L / 2 - jLen / 2, (j.offsetMm ?? 0) * MM_TO_M));
      u0 = off - jLen / 2;
      u1 = off + jLen / 2;
    }

    const isBottom = j.face === 'bottom' || j.face === 'back';

    if (j.kind === 'mortise') {
      // True 4-walled recessed 3D mortise pocket centered across width E
      const v0 = isBottom ? -T / 2 : T / 2 - jDep;
      const v1 = isBottom ? -T / 2 + jDep : T / 2;
      subtractCut({ u0, u1, v0, v1, w0: -jWid / 2, w1: jWid / 2 });
    } else if (j.kind === 'tenon') {
      // True 4-shoulder 3D tenon: cut top/bottom shoulders AND left/right side cheeks!
      const vShoulder = Math.min(T * 0.32, jDep);
      const wHalf = Math.min(E * 0.34, jWid * 0.5);
      // Cut top & bottom shoulders full width
      subtractCut({ u0, u1, v0: T / 2 - vShoulder, v1: T / 2, w0: -E / 2, w1: E / 2 });
      subtractCut({ u0, u1, v0: -T / 2, v1: -T / 2 + vShoulder, w0: -E / 2, w1: E / 2 });
      // Cut front & back cheeks along E
      subtractCut({ u0, u1, v0: -T / 2, v1: T / 2, w0: wHalf, w1: E / 2 });
      subtractCut({ u0, u1, v0: -T / 2, v1: T / 2, w0: -E / 2, w1: -wHalf });
    } else if (j.kind === 'dovetail_tenon') {
      // Remove end zone and attach real 14° flared trapezoidal dovetail tongue!
      subtractCut({ u0, u1, v0: -T / 2, v1: T / 2, w0: -E / 2, w1: E / 2 });
      const vMargin = Math.min(T * 0.16, jDep * 0.35);
      const neckHalf = Math.max(0.004, jWid * 0.36);
      const outerHalf = Math.min(E * 0.44, neckHalf + jLen * Math.tan((14 * Math.PI) / 180));
      const isStart = j.end === 'start';
      extraGeos.push(
        makeFlaredDovetailTenonGeo(
          u0,
          u1,
          -T / 2 + vMargin,
          T / 2 - vMargin,
          isStart ? neckHalf : outerHalf,
          isStart ? outerHalf : neckHalf
        )
      );
    } else if (j.kind === 'dovetail_notch') {
      // Exact analytical 14° flared trapezoidal dovetail socket (smooth planar cheeks, zero voxel steps!)
      const v0 = isBottom ? -T / 2 : T / 2 - jDep;
      const v1 = isBottom ? -T / 2 + jDep : T / 2;
      const mouthHalf = Math.min(E * 0.40, Math.max(0.004, jWid * 0.38));
      const flare = jDep * Math.tan((14 * Math.PI) / 180);
      const floorHalf = Math.min(E * 0.47, mouthHalf + flare);
      // Carve the full [u0..u1] x [v0..v1] x [-E/2..+E/2] bounding slab out of solids...
      subtractCut({ u0, u1, v0, v1, w0: -E / 2, w1: E / 2 });
      // ...and restore the two exact smooth trapezoidal cheek prisms framing the 14° pocket!
      const wAtV0 = isBottom ? mouthHalf : floorHalf;
      const wAtV1 = isBottom ? floorHalf : mouthHalf;
      // Right cheek: w from +wAtV to +E/2
      extraGeos.push(
        makeExactVwPrismAlongU(
          [
            [wAtV0, v0],
            [E / 2, v0],
            [E / 2, v1],
            [wAtV1, v1],
          ],
          u0,
          u1
        )
      );
      // Left cheek: w from -E/2 to -wAtV
      extraGeos.push(
        makeExactVwPrismAlongU(
          [
            [-E / 2, v0],
            [-wAtV0, v0],
            [-wAtV1, v1],
            [-E / 2, v1],
          ],
          u0,
          u1
        )
      );
    } else if (j.kind === 'birdsmouth') {
      // Exact analytical 90° seat-and-plumb rafter birdsmouth cut (smooth planar faces, zero staircase steps!)
      const vBot = -T / 2;
      const vApex = -T / 2 + jDep;
      const uApex = u0 + (u1 - u0) * 0.28;
      // Carve the bounding notch rectangle [u0..u1] x [vBot..vApex] across full beam thickness E...
      subtractCut({ u0, u1, v0: vBot, v1: vApex, w0: -E / 2, w1: E / 2 });
      // ...and restore the exact complementary solid timber above the plumb & seat cut lines!
      extraGeos.push(
        makeExactUvPrismAlongW(
          [
            [u0, vBot],
            [uApex, vApex],
            [u0, vApex],
          ],
          -E / 2,
          E / 2
        )
      );
      extraGeos.push(
        makeExactUvPrismAlongW(
          [
            [uApex, vApex],
            [u1, vBot],
            [u1, vApex],
          ],
          -E / 2,
          E / 2
        )
      );
    } else {
      // half_lap: exact full-width rectangular lap notch
      const v0 = isBottom ? -T / 2 : T / 2 - jDep;
      const v1 = isBottom ? -T / 2 + jDep : T / 2;
      subtractCut({ u0, u1, v0, v1, w0: -E / 2, w1: E / 2 });
    }
  }

  const allGeos = [...solids.map(makeNonIndexedBox), ...extraGeos];
  const merged =
    allGeos.length > 0
      ? mergeGeometries(allGeos, false)
      : new THREE.BoxGeometry(L, T, E).toNonIndexed();
  allGeos.forEach((g) => g.dispose());

  const geo = merged ?? new THREE.BoxGeometry(L, T, E).toNonIndexed();

  // Map (U -> longAxis, V -> secondAxis, W -> remaining axis) into part's local (x, y, z)
  const posAttr = geo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const u = posAttr.getX(i);
    const v = posAttr.getY(i);
    const ww = posAttr.getZ(i);
    let nx = u;
    let ny = v;
    let nz = ww;
    if (longAxis === 'x' && secondAxis === 'y') {
      nx = u;
      ny = v;
      nz = ww;
    } else if (longAxis === 'x' && secondAxis === 'z') {
      nx = u;
      ny = -ww;
      nz = v;
    } else if (longAxis === 'y' && secondAxis === 'x') {
      nx = -v;
      ny = u;
      nz = ww;
    } else if (longAxis === 'y' && secondAxis === 'z') {
      nx = ww;
      ny = u;
      nz = v;
    } else if (longAxis === 'z' && secondAxis === 'y') {
      nx = -ww;
      ny = v;
      nz = u;
    } else {
      // longAxis === 'z', secondAxis === 'x'
      nx = v;
      ny = ww;
      nz = u;
    }
    posAttr.setXYZ(i, nx, ny, nz);
  }
  posAttr.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}
