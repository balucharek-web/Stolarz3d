import { describe, expect, it } from 'vitest';
import type { CncToolDefinition, FurniturePart, FurnitureProject } from '../../types/furniture';
import {
  generateBiesseCix,
  generateIsoGCode,
  generateWoodWopMpr,
} from '../cncCamExport';
import { generatePartsDxf2D, isValidDxfString } from '../dxfExport';
import { buildCsgJoineryBeamGeometry } from '../csgJoinery';
import { generateIfc4Bim } from '../timberBimExport';
import { evaluateParametricFormula, solvePartConstraints } from '../constraints';
import {
  detectPartCollisions,
  linkPartsAsComponent,
  matrix4ToPartPose,
  partToMatrix4,
  propagateComponentEdit,
  rotatePartAroundWorldAxis,
  unlinkPartFromComponent,
} from '../carpentry';
import type { BoardDrillingMap } from '../documentation';

function makePart(overrides: Partial<FurniturePart> = {}): FurniturePart {
  return {
    id: overrides.id ?? 'p1',
    name: overrides.name ?? 'Płyta testowa',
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

describe('CAD/CAM Kernel Upgrades — CAM Post-Processors, Exact CSG, IFC4, Solver, Narrow-Phase & Components', () => {
  it('1. Biesse CIX uses edge-clamped BH coords, dynamic tool magazine DIA, lead-in/out, and ARC_EP for arches', () => {
    const part = makePart({
      id: 'arch_board',
      name: 'Ściana z łukiem',
      width: 1000,
      height: 800,
      depth: 18,
      cutouts: [
        {
          id: 'c_arch',
          shape: 'arch',
          xMm: 0,
          yMm: 0,
          widthMm: 400,
          heightMm: 500,
          label: 'Przejście łukowe',
        },
      ],
    });
    const map: BoardDrillingMap = {
      part,
      faceWidthMm: 1000,
      faceHeightMm: 800,
      thicknessMm: 18,
      thinAxis: 'z',
      holes: [
        {
          id: 'h_edge',
          xMm: 12, // near Left edge -> must clamp X=0 on SIDE=1
          yMm: 350,
          diameterMm: 8,
          depthMm: 30,
          face: 'Krawędź',
          kind: 'dowel',
          label: 'Kołek lewy',
        },
      ],
      cutouts: part.cutouts!,
      warnings: [],
    };
    const customMagazine: CncToolDefinition[] = [
      {
        id: 'mill_10',
        toolNumber: 9,
        name: 'Frez VHM Ø10 mm',
        kind: 'endmill',
        diameterMm: 10,
        maxDepthMm: 45,
        rpm: 18000,
        feedMmMin: 3000,
        plungeMmMin: 1000,
        stepdownMm: 6,
      },
    ];

    const cix = generateBiesseCix(map, 'Test Projekt', customMagazine);
    expect(cix).toContain('NAME=BH');
    expect(cix).toContain('PARAM,NAME=SIDE,VALUE=1');
    expect(cix).toContain('PARAM,NAME=X,VALUE=0');
    expect(cix).toContain('PARAM,NAME=Y,VALUE=350');
    expect(cix).toContain('NAME=ARC_EP');
    expect(cix).toContain('PARAM,NAME=DIA,VALUE=10');
    expect(cix).toContain('PARAM,NAME=TIN,VALUE=1');
    expect(cix).toContain('PARAM,NAME=TOUT,VALUE=1');

    const mpr = generateWoodWopMpr(map, 'Test Projekt');
    expect(mpr).toContain('\r\nKA\r\n');
    expect(mpr).toContain('DS=3');

    const nc = generateIsoGCode(map, 'Test Projekt', customMagazine);
    expect(nc).toContain('G02');
    expect(nc).toContain('MOSTEK TRZYMAJACY');
    expect(nc).toContain('LUK G02 INTERPOLACJA KOLOWA');
  });

  it('2. DXF R12 exports CAM depth/diameter-coded layers and native ARC/CIRCLE entities', () => {
    const board = makePart({
      id: 'dxf_board',
      name: 'Front z nutem i zawiasami',
      kind: 'door',
      width: 600,
      height: 720,
      depth: 18,
      dadoGroove: {
        enabled: true,
        edge: 'back',
        insetMm: 18,
        widthMm: 4,
        depthMm: 8,
      },
      hingeSide: 'left',
      hingeCount: 2,
      cutouts: [
        {
          id: 'c_circ',
          shape: 'circle',
          xMm: 0,
          yMm: 100,
          widthMm: 60,
          heightMm: 60,
          diameterMm: 60,
          label: 'Przelotka',
        },
        {
          id: 'c_arch',
          shape: 'arch',
          xMm: 0,
          yMm: -100,
          widthMm: 200,
          heightMm: 220,
          label: 'Łuk',
        },
      ],
    });
    const proj: FurnitureProject = {
      id: 'proj_dxf',
      name: 'Szafka CAM',
      parts: [board],
      fasteners: [],
    };
    const dxf = generatePartsDxf2D(proj);
    expect(isValidDxfString(dxf)).toBe(true);
    expect(dxf).toContain('OUTLINE_Z18');
    expect(dxf).toContain('CUTOUT_Z18');
    expect(dxf).toContain('GROOVE_W4_Z8');
    expect(dxf).toContain('DRILL_D35_Z');
    expect(dxf).toContain('\r\nCIRCLE\r\n');
    expect(dxf).toContain('\r\nARC\r\n');
  });

  it('3. Exact analytical CSG joinery produces smooth non-staircase planar geometry for birdsmouth & dovetail_notch', () => {
    const birdsmouthGeo = buildCsgJoineryBeamGeometry(2.4, 0.16, 0.08, [
      {
        id: 'j1',
        kind: 'birdsmouth',
        end: 'middle',
        offsetMm: -500,
        lengthMm: 140,
        depthMm: 45,
        face: 'bottom',
      },
    ]);
    birdsmouthGeo.computeBoundingBox();
    expect(birdsmouthGeo.attributes.position.count).toBeGreaterThan(24);
    expect(birdsmouthGeo.boundingBox!.max.x - birdsmouthGeo.boundingBox!.min.x).toBeCloseTo(2.4, 3);
    // Smooth analytical prism uses far fewer vertices than 6-step voxel carving
    const normals = birdsmouthGeo.attributes.normal;
    for (let i = 0; i < normals.count; i++) {
      expect(Number.isFinite(normals.getX(i))).toBe(true);
      expect(Number.isFinite(normals.getY(i))).toBe(true);
      expect(Number.isFinite(normals.getZ(i))).toBe(true);
    }
    birdsmouthGeo.dispose();

    const dovetailGeo = buildCsgJoineryBeamGeometry(2.0, 0.14, 0.10, [
      {
        id: 'j2',
        kind: 'dovetail_notch',
        end: 'middle',
        offsetMm: 0,
        lengthMm: 120,
        depthMm: 50,
        widthMm: 50,
        face: 'top',
      },
    ]);
    dovetailGeo.computeBoundingBox();
    expect(dovetailGeo.attributes.position.count).toBeGreaterThan(36);
    expect(dovetailGeo.boundingBox!.max.y - dovetailGeo.boundingBox!.min.y).toBeCloseTo(0.14, 3);
    dovetailGeo.dispose();
  });

  it('4. IFC4 BIM export preserves sloped panels & cutouts via IFCARBITRARYCLOSEDPROFILEDEF and IFCARBITRARYPROFILEDEFWITHVOIDS', () => {
    const slopedWall = makePart({
      id: 'sloped_1',
      name: 'Ściana skośna',
      kind: 'sloped',
      width: 1200,
      height: 2200,
      depth: 18,
      slopeTopRight: 600,
    });
    const cutoutCounter = makePart({
      id: 'top_1',
      name: 'Blat ze zlewem',
      kind: 'panel',
      width: 1800,
      height: 38,
      depth: 600,
      cutouts: [
        {
          id: 'sink',
          shape: 'rect',
          xMm: 0,
          yMm: 0,
          widthMm: 500,
          heightMm: 400,
          label: 'Zlew',
        },
      ],
    });
    const plainBoard = makePart({
      id: 'plain_1',
      name: 'Półka prosta',
      width: 600,
      height: 18,
      depth: 400,
    });

    const ifc = generateIfc4Bim({
      id: 'bim_test',
      name: 'Dom BIM',
      parts: [slopedWall, cutoutCounter, plainBoard],
      fasteners: [],
    });

    expect(ifc).toContain('IFCARBITRARYCLOSEDPROFILEDEF');
    expect(ifc).toContain('IFCARBITRARYPROFILEDEFWITHVOIDS');
    expect(ifc).toContain('IFCRECTANGLEPROFILEDEF');
  });

  it('5. Constraint Solver detects cycles & over-constrained conflicts, evaluates safe formulas, and solves coaxial/parallel/oriented span', () => {
    expect(evaluateParametricFormula('(H - 3 * T) / 2', { H: 720, T: 18 })).toBeCloseTo(333, 6);
    expect(evaluateParametricFormula('min(W / 2, 400) + 12', { W: 1000 })).toBeCloseTo(412, 6);
    // Rejects unsafe/invalid tokens cleanly
    expect(evaluateParametricFormula('process.exit(1)', {})).toBeNull();

    const a = makePart({ id: 'a', position: [0, 300, 0], width: 200, height: 600, depth: 200 });
    const b = makePart({ id: 'b', position: [500, 300, 120], width: 200, height: 600, depth: 200 });

    // Cycle detection (A -> B and B -> A)
    const cycleRes = solvePartConstraints([a, b], [
      { id: 'c1', kind: 'face_offset', targetPartId: 'b', anchorPartId: 'a', anchorEdge: 'maxX', targetEdge: 'minX', offsetMm: 10 },
      { id: 'c2', kind: 'face_offset', targetPartId: 'a', anchorPartId: 'b', anchorEdge: 'maxX', targetEdge: 'minX', offsetMm: 10 },
    ]);
    expect(cycleRes.hasCycles).toBe(true);
    expect(cycleRes.conflicts.some((c) => c.kind === 'cycle')).toBe(true);

    // Over-constrained detection (two contradictory X offsets on B from A)
    const overRes = solvePartConstraints([a, b], [
      { id: 'c3', kind: 'face_offset', targetPartId: 'b', anchorPartId: 'a', anchorEdge: 'maxX', targetEdge: 'minX', offsetMm: 50 },
      { id: 'c4', kind: 'face_offset', targetPartId: 'b', anchorPartId: 'a', anchorEdge: 'maxX', targetEdge: 'minX', offsetMm: 200 },
    ]);
    expect(overRes.hasCycles).toBe(false);
    expect(overRes.conflicts.some((c) => c.kind === 'over_constrained')).toBe(true);

    // Coaxial (aligns X and Z) + Parallel angle + Formula offset
    const post = makePart({ id: 'post', position: [100, 500, -80], rotation: [0, 30, 0], width: 100, height: 1000, depth: 100 });
    const cap = makePart({ id: 'cap', position: [450, 900, 200], rotation: [0, 0, 0], width: 140, height: 40, depth: 140 });
    const solvedCoax = solvePartConstraints(
      [post, cap],
      [
        { id: 'coax1', kind: 'coaxial', targetPartId: 'cap', anchorPartId: 'post', axis: 'y' },
        { id: 'ang1', kind: 'parallel_angle', targetPartId: 'cap', anchorPartId: 'post', axis: 'y', angleOffsetDeg: 15 },
        { id: 'top1', kind: 'rest_on_top', targetPartId: 'cap', anchorPartId: 'post', formula: 'GAP * 2' },
      ],
      12,
      { GAP: 5 }
    );
    const capAfter = solvedCoax.parts.find((p) => p.id === 'cap')!;
    expect(capAfter.position[0]).toBeCloseTo(100, 1);
    expect(capAfter.position[2]).toBeCloseTo(-80, 1);
    expect(capAfter.position[1]).toBeCloseTo(1000 + 10 + 20, 1); // post maxY=1000 + GAP*2=10 + cap halfH=20
    expect(capAfter.rotation[1]).toBeCloseTo(45, 1);
    expect(solvedCoax.conflicts.length).toBe(0);

    // Oriented 45° span_between (diagonal brace between two posts at 45°)
    const anchor1 = makePart({ id: 'pA', position: [0, 500, 0], width: 100, height: 1000, depth: 100 });
    const anchor2 = makePart({ id: 'pB', position: [1000, 500, 1000], width: 100, height: 1000, depth: 100 });
    const diagBeam = makePart({
      id: 'diag',
      position: [200, 500, 200],
      rotation: [0, -45, 0],
      width: 400,
      height: 80,
      depth: 80,
    });
    const solvedDiag = solvePartConstraints([anchor1, anchor2, diagBeam], [
      { id: 'span_diag', kind: 'span_between', targetPartId: 'diag', anchorPartId: 'pA', secondaryAnchorPartId: 'pB', axis: 'x', offsetMm: 0 },
    ]);
    const diagAfter = solvedDiag.parts.find((p) => p.id === 'diag')!;
    // Center distance = sqrt(1000^2 + 1000^2) = 1414.21 mm; each 100x100 post projected onto 45° has half-extent = 70.71 mm
    // Clear span = 1414.21 - 2 * 70.71 = 1272.79 mm!
    expect(diagAfter.width).toBeCloseTo(1272.8, 0);
    expect(diagAfter.position[0]).toBeCloseTo(500, 1);
    expect(diagAfter.position[2]).toBeCloseTo(500, 1);
  });

  it('6. Exact Möller-Trumbore triangle narrow-phase catches thin angled piercing on sloped panels & rejects empty slope corner', () => {
    const sloped = makePart({
      id: 'sloped_panel',
      kind: 'sloped',
      width: 1000,
      height: 1000,
      depth: 18,
      slopeTopRight: 700, // top-right corner drops steeply from Y=1000 down to Y=300
      position: [0, 500, 0],
    });
    // Part sitting cleanly in the cut-away top-right void (inside AABB, outside true sloped solid!)
    const inVoid = makePart({
      id: 'in_void',
      width: 120,
      height: 120,
      depth: 120,
      position: [380, 860, 0],
    });
    const noHit = detectPartCollisions([sloped, inVoid], 2.0);
    expect(noHit.pairs.length).toBe(0);

    // Very thin 8mm angled board piercing right through the solid lower-left body of the sloped panel
    const thinPiercer = makePart({
      id: 'thin_piercer',
      width: 300,
      height: 8,
      depth: 80,
      position: [-200, 350, 0],
      rotation: [0, 0, 35],
    });
    const hit = detectPartCollisions([sloped, thinPiercer], 2.0);
    expect(hit.pairs.length).toBe(1);
    expect(hit.collidingIds.has('thin_piercer')).toBe(true);
  });

  it('7. Quaternion/Matrix4 transforms compose compound rotations cleanly & Component/Instance propagates edits across siblings', () => {
    const rafter = makePart({ id: 'r1', position: [100, 200, 300], rotation: [25, 45, 0] });
    const mat = partToMatrix4(rafter);
    const pose = matrix4ToPartPose(mat);
    expect(pose.position[0]).toBeCloseTo(100, 2);
    expect(pose.rotation[0]).toBeCloseTo(25, 2);
    expect(pose.rotation[1]).toBeCloseTo(45, 2);

    const rotated = rotatePartAroundWorldAxis(rafter, [0, 1, 0], 90, [0, 200, 0]);
    expect(rotated.position[0]).toBeCloseTo(300, 1);
    expect(rotated.position[2]).toBeCloseTo(-100, 1);

    // Component / Instance linking, edit propagation, and Make Unique unlinking
    const s1 = makePart({ id: 'shelf_1', name: 'Półka 1', width: 600, depth: 300, height: 18, position: [0, 300, 0] });
    const s2 = makePart({ id: 'shelf_2', name: 'Półka 2', width: 600, depth: 300, height: 18, position: [0, 600, 0] });
    const s3 = makePart({ id: 'shelf_3', name: 'Półka 3', width: 600, depth: 300, height: 18, position: [0, 900, 0] });

    const linked = linkPartsAsComponent([s1, s2, s3], ['shelf_1', 'shelf_2', 'shelf_3']);
    expect(linked.linkedCount).toBe(3);

    // Edit width & material on shelf_1 -> must propagate to shelf_2 and shelf_3 while preserving their Y positions!
    const prevS1 = linked.parts[0];
    const editedS1: FurniturePart = { ...prevS1, width: 750, materialId: 'walnut' };
    const updatedList = linked.parts.map((p) => (p.id === 'shelf_1' ? editedS1 : p));
    const prop = propagateComponentEdit(updatedList, 'shelf_1', prevS1, editedS1);
    expect(prop.propagatedCount).toBe(2);
    expect(prop.parts[1].width).toBe(750);
    expect(prop.parts[1].materialId).toBe('walnut');
    expect(prop.parts[1].position[1]).toBe(600); // position preserved!
    expect(prop.parts[2].width).toBe(750);
    expect(prop.parts[2].position[1]).toBe(900); // position preserved!

    // Unlink shelf_3 ("Make Unique") -> further edits on shelf_1 must NOT change shelf_3
    const afterUnlink = unlinkPartFromComponent(prop.parts, 'shelf_3');
    const prevS1b = afterUnlink[0];
    const editedS1b: FurniturePart = { ...prevS1b, depth: 360 };
    const prop2 = propagateComponentEdit(
      afterUnlink.map((p) => (p.id === 'shelf_1' ? editedS1b : p)),
      'shelf_1',
      prevS1b,
      editedS1b
    );
    expect(prop2.propagatedCount).toBe(1);
    expect(prop2.parts[1].depth).toBe(360);
    expect(prop2.parts[2].depth).toBe(300); // shelf_3 stayed unique!
  });
});
