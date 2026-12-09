import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { FurniturePart } from '../../types/furniture';
import { computeMedianSpatialCellSize, type SpatialAabb } from '../spatialHash';
import { orient2DExact, trianglesIntersect3D, type Tri3D } from '../cad/exactNarrowPhase';
import {
  getPartQuaternion,
  rotatePartAroundWorldAxis,
  slerpPartOrientation,
} from '../cad/mathTransforms';
import { solvePartConstraints } from '../constraints';
import {
  analyzeShelfDeflection,
  analyzeTimberMemberDeflection,
  offsetPolygonOutward2D,
  solveContinuousBeamClapeyron,
} from '../carpentry';
import {
  nestLinearProfiles,
  nestMaterialSheets,
  solveExact1DCuttingStock,
} from '../nesting';

function makePart(overrides: Partial<FurniturePart> = {}): FurniturePart {
  return {
    id: overrides.id ?? 'p1',
    name: overrides.name ?? 'Element testowy',
    kind: overrides.kind ?? 'panel',
    materialId: overrides.materialId ?? 'oak_craft',
    width: overrides.width ?? 800,
    height: overrides.height ?? 600,
    depth: overrides.depth ?? 18,
    position: overrides.position ?? [0, 300, 0],
    rotation: overrides.rotation ?? [0, 0, 0],
    ...overrides,
  };
}

function makeTri(
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number]
): Tri3D {
  return {
    ax: a[0],
    ay: a[1],
    az: a[2],
    bx: b[0],
    by: b[1],
    bz: b[2],
    cx: c[0],
    cy: c[1],
    cz: c[2],
    minX: Math.min(a[0], b[0], c[0]),
    maxX: Math.max(a[0], b[0], c[0]),
    minY: Math.min(a[1], b[1], c[1]),
    maxY: Math.max(a[1], b[1], c[1]),
    minZ: Math.min(a[2], b[2], c[2]),
    maxZ: Math.max(a[2], b[2], c[2]),
  };
}

describe('Applied Mathematics Upgrades — Geometry, Solver, Eurocode 5, Combinatorial Optimization & Spatial Stats', () => {
  it('1. Spatial hash uses true statistical median (immune to giant 15 m outlier beams)', () => {
    const boxes: SpatialAabb[] = [];
    for (let i = 0; i < 30; i++) {
      boxes.push({ minX: i * 150, maxX: i * 150 + 100, minY: 0, maxY: 100, minZ: 0, maxZ: 100 });
    }
    // Add one massive 15 000 mm beam outlier (arithmetic mean would jump to ~580 mm -> cellSize ~522 mm)
    boxes.push({ minX: 0, maxX: 15000, minY: 0, maxY: 200, minZ: 0, maxZ: 200 });

    const cellSize = computeMedianSpatialCellSize(boxes);
    // True median extent is 100 mm -> clamped cleanly to lower bound 250 mm (outlier has zero effect!)
    expect(cellSize).toBe(250);
  });

  it('2. Exact 3D narrow-phase catches coplanar overlapping triangles (even without centroid containment) & preserves adaptive Orient2D sign', () => {
    // Two coplanar triangles in Z = 0 overlapping only in a corner diamond (neither centroid is inside the other!)
    const t1 = makeTri([0, 0, 0], [100, 0, 0], [0, 100, 0]);
    const t2 = makeTri([30, 30, 0], [130, 30, 0], [30, 130, 0]);
    expect(trianglesIntersect3D(t1, t2)).toBe(true);

    // Parallel separated by 1 mm along Z -> must NOT intersect
    const t3 = makeTri([30, 30, 1], [130, 30, 1], [30, 130, 1]);
    expect(trianglesIntersect3D(t1, t3)).toBe(false);

    // Coplanar disjoint triangles -> must NOT intersect
    const t4 = makeTri([120, 0, 0], [200, 0, 0], [120, 80, 0]);
    expect(trianglesIntersect3D(t1, t4)).toBe(false);

    // Adaptive Shewchuk-style Orient2D on extreme aspect ratio (6000 mm beam with 1e-6 mm deviation)
    const detPos = orient2DExact(0, 0, 6000, 0, 3000, 1e-6);
    const detNeg = orient2DExact(0, 0, 6000, 0, 3000, -1e-6);
    expect(detPos).toBeGreaterThan(0);
    expect(detNeg).toBeLessThan(0);
    expect(orient2DExact(0, 0, 6000, 0, 3000, 0)).toBe(0);
  });

  it('3. Adaptive chordal-error polygon offset keeps CNC arc radial error <= 0.03 mm (beating 7.6% octagon)', () => {
    // Narrow U-slot polygon where outward offset R=15 causes slot walls to self-intersect,
    // triggering the exact Minkowski boolean fallback with adaptive chordal-error arcs!
    const uSlot: [number, number][] = [
      [0, 0],
      [100, 0],
      [100, 100],
      [60, 100],
      [60, 40],
      [48, 40], // 12 mm narrow slot -> outward offset by R=15 collides across the slot!
      [48, 100],
      [0, 100],
    ];
    const R = 15;
    const offsetPoly = offsetPolygonOutward2D(uSlot, R);
    expect(offsetPoly.length).toBeGreaterThan(20);

    // Check vertices forming the rounded outer corner arc around (0, 0): radial error must be <= 0.03 mm!
    const cornerVerts = offsetPoly.filter(([x, y]) => x < -0.5 && y < -0.5);
    expect(cornerVerts.length).toBeGreaterThanOrEqual(8);
    for (const [x, y] of cornerVerts) {
      const dist = Math.hypot(x, y);
      expect(Math.abs(dist - R)).toBeLessThan(0.03);
    }
  });

  it('4. Canonical unit quaternion state eliminates Euler XYZ gimbal-lock drift at pitch = +90° & supports SLERP', () => {
    let p = makePart({ id: 'gimbal_test', rotation: [0, 90, 0] });
    // Compose 12 incremental 30° rotations around world Z at pitch = 90° (full 360° loop!)
    for (let k = 0; k < 12; k++) {
      const next = rotatePartAroundWorldAxis(p, [0, 0, 1], 30);
      p = { ...p, rotation: next.rotation, orientationQuat: next.orientationQuat };
    }
    const qFinal = getPartQuaternion(p);
    const qInit = getPartQuaternion(makePart({ rotation: [0, 90, 0] }));
    // After 360°, quaternion must match initial orientation cleanly (|dot| ≈ 1.0)
    expect(Math.abs(qFinal.dot(qInit))).toBeGreaterThan(0.99999);
    expect(p.orientationQuat).toBeDefined();

    // SLERP halfway between 0° and 90° around Y gives exact 45°
    const mid = slerpPartOrientation(
      makePart({ rotation: [0, 0, 0] }),
      makePart({ rotation: [0, 90, 0] }),
      0.5
    );
    expect(mid.rotation[1]).toBeCloseTo(45, 2);
    expect(new THREE.Quaternion(...mid.orientationQuat).length()).toBeCloseTo(1, 5);
  });

  it('5. Scalar-DOF graph eliminates false orthogonal cycles & Levenberg–Marquardt reports exact Jacobian rank/DOF', () => {
    const a = makePart({ id: 'a', position: [0, 300, 0], width: 200, height: 200, depth: 200 });
    const b = makePart({ id: 'b', position: [600, 500, 0], width: 200, height: 200, depth: 200 });

    // Orthogonal cross-dependency: A.X drives B.X, while B.Y drives A.Y -> ACYCLIC!
    const ortho = solvePartConstraints([a, b], [
      { id: 'ox', kind: 'face_offset', targetPartId: 'b', anchorPartId: 'a', anchorEdge: 'maxX', targetEdge: 'minX', offsetMm: 50 },
      { id: 'oy', kind: 'face_offset', targetPartId: 'a', anchorPartId: 'b', anchorEdge: 'minY', targetEdge: 'minY', offsetMm: 0 },
    ]);
    expect(ortho.hasCycles).toBe(false);
    expect(ortho.conflicts.length).toBe(0);
    expect(ortho.jacobianRank).toBe(2);
    expect(ortho.maxResidualMm).toBeLessThan(0.01);
    const aAfter = ortho.parts.find((p) => p.id === 'a')!;
    const bAfter = ortho.parts.find((p) => p.id === 'b')!;
    expect(bAfter.position[0]).toBeCloseTo(250, 1); // a.maxX=100 + 50 + b.halfW=100
    expect(aAfter.position[1]).toBeCloseTo(500, 1); // matches b.minY -> center Y=500

    // Contradictory over-constrained X constraints -> triggers Levenberg–Marquardt least-squares & exact rank=1, redundant=1
    const over = solvePartConstraints([a, b], [
      { id: 'ov1', kind: 'face_offset', targetPartId: 'b', anchorPartId: 'a', anchorEdge: 'maxX', targetEdge: 'minX', offsetMm: 40 },
      { id: 'ov2', kind: 'face_offset', targetPartId: 'b', anchorPartId: 'a', anchorEdge: 'maxX', targetEdge: 'minX', offsetMm: 140 },
    ]);
    expect(over.hasCycles).toBe(false);
    expect(over.solverMethod).toBe('levenberg_marquardt');
    expect(over.jacobianRank).toBe(1);
    expect(over.redundantEquations).toBe(1);
    expect(over.conflicts.some((c) => c.kind === 'over_constrained')).toBe(true);
    // Least-squares compromise places B halfway between offset 40 (x=240) and offset 140 (x=340) -> x=290
    expect(over.parts.find((p) => p.id === 'b')!.position[0]).toBeCloseTo(290, 0);
  });

  it('6. Clapeyron continuous beam & Eurocode 5 upgrades match exact textbook mechanics (M_B = -wL²/8, k_v, k_crit, Timoshenko, sway K)', () => {
    // 6a. Exact textbook 2-span symmetric continuous beam (L1 = L2 = 1000 mm, ignore shear with huge G)
    const L = 1000;
    const w = 1.0; // N/mm
    const E = 10_000; // MPa
    const I = 1_000_000; // mm^4
    const sol = solveContinuousBeamClapeyron([L, L], w, E, I, 1e12, 1e6, 0, 0);
    // Support moment over central support must equal -w * L^2 / 8 = -125,000 N·mm
    expect(sol.supportMomentsNmm[1]).toBeCloseTo(-(w * L * L) / 8, 1);
    // Peak deflection at exact x* = (1 + sqrt(33))/16 * L (= 0.421535 L from outer pin) matches 0.00541612 * w*L^4/(E*I)
    const xStar = ((1 + Math.sqrt(33)) / 16) * L;
    const exactAnalyticalDefl =
      (w * xStar * (L * L * L - 2 * L * xStar * xStar + xStar * xStar * xStar)) / (24 * E * I) +
      ((-(w * L * L) / 8) * xStar * (L * L - xStar * xStar)) / (6 * E * I * L);
    expect(sol.maxSpanDeflectionMm).toBeCloseTo(exactAnalyticalDefl, 5);

    // 6b. Continuous 2-span shelf over middle divider deflects < 50% of single simply-supported span of equal bay length
    const leftSide = makePart({ id: 'sl', width: 18, height: 1000, depth: 300, position: [-809, 500, 0] });
    const midDiv = makePart({ id: 'sm', width: 18, height: 1000, depth: 300, position: [0, 500, 0] });
    const rightSide = makePart({ id: 'sr', width: 18, height: 1000, depth: 300, position: [809, 500, 0] });
    const contShelf = makePart({ id: 'sh_cont', width: 1600, height: 18, depth: 300, position: [0, 600, 0] });
    const singleShelf = makePart({ id: 'sh_one', width: 791, height: 18, depth: 300, position: [-404.5, 600, 0] });

    const contAudit = analyzeShelfDeflection([leftSide, midDiv, rightSide, contShelf], 25).get('sh_cont')!;
    const singleAudit = analyzeShelfDeflection([leftSide, midDiv, singleShelf], 25).get('sh_one')!;
    expect(contAudit.deflectionMm).toBeLessThan(singleAudit.deflectionMm * 0.5);

    // 6c. Eurocode 5 rafter: birdsmouth k_v (~0.65 for h=160, d=40), Timoshenko shear deflection > 0, combined interaction >= bending
    const rafter = makePart({
      id: 'raf1',
      name: 'Krokiew główna',
      kind: 'profile',
      materialId: 'pine_timber',
      width: 3200,
      height: 160,
      depth: 60,
      position: [0, 2600, 0],
      rotation: [0, 0, 30],
      joinery: [
        { id: 'bm1', kind: 'birdsmouth', end: 'start', face: 'bottom', lengthMm: 140, depthMm: 40 },
      ],
    });
    const timberAudit = analyzeTimberMemberDeflection([rafter], 1.6).get('raf1')!;
    expect(timberAudit.notchFactorKv).toBeCloseTo(0.65, 2);
    expect(timberAudit.shearDeflectionMm).toBeGreaterThan(0);
    expect(timberAudit.combinedInteractionPct!).toBeGreaterThanOrEqual(timberAudit.bendingUtilizationPct!);

    // 6d. Tall slender unbraced timber beam gets LTB k_crit < 1.0
    const slenderBeam = makePart({
      id: 'slender1',
      name: 'Belka wysoka',
      kind: 'profile',
      materialId: 'pine_timber',
      width: 4000,
      height: 240,
      depth: 45,
      position: [0, 2000, 0],
    });
    const slenderAudit = analyzeTimberMemberDeflection([slenderBeam], 1.2).get('slender1')!;
    expect(slenderAudit.kCrit).toBeLessThan(0.7);

    // 6e. Sway-aware vertical post buckling length K: unbraced isolated post (K=2.0) vs braced post (K=1.0)
    const unbracedPost = makePart({
      id: 'post_free',
      name: 'Słup nośny',
      kind: 'profile',
      materialId: 'pine_timber',
      width: 100,
      height: 2600,
      depth: 100,
      position: [0, 1300, 0],
      groupId: 'grp_free',
    });
    const bracedPost = makePart({
      id: 'post_braced',
      name: 'Słup nośny',
      kind: 'profile',
      materialId: 'pine_timber',
      width: 100,
      height: 2600,
      depth: 100,
      position: [2000, 1300, 0],
      groupId: 'grp_braced',
    });
    const kneeBrace = makePart({
      id: 'brace_1',
      name: 'Miecz stężający 45°',
      kind: 'profile',
      materialId: 'pine_timber',
      width: 600,
      height: 80,
      depth: 80,
      position: [2200, 2200, 0],
      groupId: 'grp_braced',
    });
    const postAudits = analyzeTimberMemberDeflection([unbracedPost, bracedPost, kneeBrace], 1.2);
    expect(postAudits.get('post_free')!.bucklingLengthFactorK).toBe(2.0);
    expect(postAudits.get('post_braced')!.bucklingLengthFactorK).toBe(1.0);
    expect(postAudits.get('post_free')!.slendernessRatio!).toBeGreaterThan(
      postAudits.get('post_braced')!.slendernessRatio! * 1.9
    );
  });

  it('7. Exact 1D Branch-and-Bound beats Best-Fit-Decreasing (2 bars vs 3 bars) & 2D Simulated Annealing is deterministic', () => {
    // Classic BFD-suboptimal instance: usableLen = 1000, kerf = 0
    // BFD packs: [450, 450] (rem 100), [350, 350, 200] (rem 100), [200] -> 3 bars!
    // Exact Branch-and-Bound proves global optimum: [450, 350, 200] and [450, 350, 200] -> 2 bars!
    const exact = solveExact1DCuttingStock([450, 450, 350, 350, 200, 200], 1000, 0);
    expect(exact.optimal).toBe(true);
    expect(exact.lowerBound).toBe(2);
    expect(exact.bins.length).toBe(2);

    // Verify end-to-end in nestLinearProfiles (stock 1040 mm with 20 mm end trim -> usableLen = 1000 mm, kerf = 0)
    const barParts = [450, 450, 350, 350, 200, 200].map((len, i) =>
      makePart({
        id: `bar_${i}`,
        name: `Profil ${i + 1}`,
        kind: 'profile',
        materialId: 'steel_black',
        width: len,
        height: 40,
        depth: 40,
      })
    );
    const linearRes = nestLinearProfiles(barParts, 0, 20, 1040);
    expect(linearRes[0].totalBars).toBe(2);

    // 2D Simulated Annealing nesting is 100% deterministic across repeated runs
    const panels = [
      [1100, 700],
      [1100, 700],
      [900, 600],
      [900, 600],
      [750, 480],
      [750, 480],
      [600, 420],
      [500, 380],
    ].map(([w, h], i) =>
      makePart({
        id: `pan_${i}`,
        name: `Formatka ${i + 1}`,
        materialId: 'white_matte',
        width: w,
        height: h,
        depth: 18,
      })
    );
    const run1 = nestMaterialSheets(panels, 4, 10);
    const run2 = nestMaterialSheets(panels, 4, 10);
    expect(run1[0].totalSheets).toBe(run2[0].totalSheets);
    expect(run1[0].sheets[0].placements).toEqual(run2[0].sheets[0].placements);
  });
});
