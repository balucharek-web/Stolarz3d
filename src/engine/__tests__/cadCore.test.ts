import { describe, expect, it } from 'vitest';
import type {
  FurniturePart,
  FurnitureProject,
  PartConstraint,
  StandaloneRoofConfig,
} from '../../types/furniture';
import { collectBroadPhasePairs } from '../spatialHash';
import {
  analyzeTimberMemberDeflection,
  detectPartCollisions,
  getPartWorldBox,
} from '../carpentry';
import {
  buildStandaloneRoof,
  buildTimberStructure,
  TIMBER_PRESETS,
} from '../timber';
import {
  getCarpentryCutSpec,
  nestLinearProfiles,
  nestMaterialSheets,
} from '../nesting';
import { extractBoardDrillingMap } from '../documentation';
import {
  generateBiesseCix,
  generateIsoGCode,
  generateWoodWopMpr,
} from '../cncCamExport';
import {
  buildInsetEdgeConstraints,
  pruneOrphanConstraints,
  solvePartConstraints,
} from '../constraints';
import {
  applyProjectDelta,
  computeProjectDelta,
  describeProjectDelta,
} from '../historyDelta';
import {
  generateOrthographicViewsDxf2D,
  generatePartsDxf2D,
  isValidDxfString,
} from '../dxfExport';
import { parseVcbInput } from '../../components/CadVcbOverlay';

function makePart(overrides: Partial<FurniturePart> & { id: string }): FurniturePart {
  return {
    name: overrides.id,
    kind: 'panel',
    width: 600,
    height: 18,
    depth: 400,
    position: [0, 9, 0],
    rotation: [0, 0, 0],
    materialId: 'oak_natural',
    ...overrides,
  };
}

function makeProject(
  parts: FurniturePart[],
  constraints?: PartConstraint[]
): FurnitureProject {
  return {
    id: 'proj_test',
    name: 'Projekt testowy CAD',
    parts,
    fasteners: [],
    constraints,
    updatedAt: 1700000000000,
  };
}

describe('1. Spatial Hash Grid & 15-Axis SAT Collisions', () => {
  it('matches O(N^2) brute-force AABB overlap oracle on 120 3D boxes including a giant beam', () => {
    const boxes: Array<{
      minX: number;
      maxX: number;
      minY: number;
      maxY: number;
      minZ: number;
      maxZ: number;
    }> = [];

    // Deterministic LCG PRNG for reproducible tests
    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };

    for (let i = 0; i < 119; i++) {
      const cx = (rand() - 0.5) * 4000;
      const cy = rand() * 2500;
      const cz = (rand() - 0.5) * 4000;
      const hx = 40 + rand() * 220;
      const hy = 40 + rand() * 220;
      const hz = 40 + rand() * 220;
      boxes.push({
        minX: cx - hx,
        maxX: cx + hx,
        minY: cy - hy,
        maxY: cy + hy,
        minZ: cz - hz,
        maxZ: cz + hz,
      });
    }

    // Giant beam spanning > 64 spatial hash cells
    boxes.push({
      minX: -5000,
      maxX: 5000,
      minY: 1000,
      maxY: 1200,
      minZ: -5000,
      maxZ: 5000,
    });

    const tol = 2;
    const oracle = new Set<string>();
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i];
      for (let j = i + 1; j < boxes.length; j++) {
        const b = boxes[j];
        if (
          a.maxX - b.minX > tol &&
          b.maxX - a.minX > tol &&
          a.maxY - b.minY > tol &&
          b.maxY - a.minY > tol &&
          a.maxZ - b.minZ > tol &&
          b.maxZ - a.minZ > tol
        ) {
          oracle.add(`${i}:${j}`);
        }
      }
    }

    const hashPairs = collectBroadPhasePairs(boxes, tol);
    const hashSet = new Set(hashPairs.map(([i, j]) => `${i}:${j}`));

    // Every true brute-force overlap must be returned by the Spatial Hash Grid
    for (const pair of oracle) {
      expect(hashSet.has(pair)).toBe(true);
    }
    expect(hashSet.size).toBe(oracle.size);
  });

  it('distinguishes touching boards, overlapping boards, and rotated non-colliding OBBs via SAT', () => {
    const floorBoard = makePart({
      id: 'a',
      width: 600,
      height: 18,
      depth: 400,
      position: [0, 9, 0],
    });
    const restingSide = makePart({
      id: 'b',
      width: 18,
      height: 700,
      depth: 400,
      position: [309, 350, 0], // flush at X = 300
    });
    expect(detectPartCollisions([floorBoard, restingSide]).pairs.length).toBe(0);

    const overlappingSide = makePart({
      id: 'b_overlap',
      width: 18,
      height: 700,
      depth: 400,
      position: [290, 350, 0], // 19 mm penetration
    });
    const overlapReport = detectPartCollisions([floorBoard, overlappingSide]);
    expect(overlapReport.pairs.length).toBe(1);
    expect(overlapReport.collidingIds.has('a')).toBe(true);

    // Two parallel beams rotated 45 deg: their AABBs overlap strongly, but their OBBs are separated!
    const diag1 = makePart({
      id: 'd1',
      width: 1000,
      height: 100,
      depth: 80,
      position: [0, 500, 0],
      rotation: [0, 45, 0],
    });
    const diag2 = makePart({
      id: 'd2',
      width: 1000,
      height: 100,
      depth: 80,
      position: [150, 500, 150], // perpendicular to +45 deg beam axis (~212 mm > 80 mm depth)
      rotation: [0, 45, 0],
    });
    expect(detectPartCollisions([diag1, diag2]).pairs.length).toBe(0);
  });
});

describe('2. Timber Roof Generator & Eurocode 5 C24 Structural Checks', () => {
  it('generates symmetrical collar ties, front/rear king posts, and barge rafters on gable roof', () => {
    const cfg: StandaloneRoofConfig = {
      roofType: 'gable',
      widthMm: 3600,
      depthMm: 4200,
      centerXMm: 0,
      centerZMm: 0,
      baseYMm: 2200,
      pitchDeg: 32,
      overhangEaveMm: 350,
      overhangGableMm: 300,
      ridgeAxis: 'z',
      shedSlopeDir: 'back',
      includeRafters: true,
      rafterWidthMm: 60,
      rafterHeightMm: 140,
      rafterSpacingMm: 750,
      rafterMaterial: 'spruce_c24',
      includeDeck: true,
      deckThicknessMm: 18,
      deckMaterial: 'osb_3',
      includeGables: false,
      gableThicknessMm: 18,
      gableMaterial: 'osb_3',
      includeBirdsmouth: true,
      includeEaveBlocking: true,
      includeFascia: true,
      includeRidgeCap: true,
      includeCollarTies: true,
      includeRoofCovering: false,
      includeRoofBattens: false,
      snowZone: 3,
      autoFasteners: false,
      groupRoof: true,
    };

    const built = buildStandaloneRoof(cfg);
    expect(built.parts.length).toBeGreaterThan(10);

    // Verify finite coordinates (no NaN / Infinity)
    for (const p of built.parts) {
      expect(Number.isFinite(p.width) && p.width > 0).toBe(true);
      expect(Number.isFinite(p.height) && p.height > 0).toBe(true);
      expect(Number.isFinite(p.depth) && p.depth > 0).toBe(true);
      for (const c of p.position) expect(Number.isFinite(c)).toBe(true);
      for (const r of p.rotation) expect(Number.isFinite(r)).toBe(true);
    }

    // Verify collar ties have symmetrical inward-tapered trapezoidal customPolygon matching rafters
    const collarTies = built.parts.filter((p) => p.name.includes('Jętka'));
    expect(collarTies.length).toBeGreaterThan(0);
    for (const ct of collarTies) {
      expect(ct.customPolygon).toBeDefined();
      expect(ct.customPolygon!.length).toBe(4);
      const [bl, br, tr, tl] = ct.customPolygon!;
      expect(bl[0]).toBeCloseTo(-br[0], 1);
      expect(tl[0]).toBeCloseTo(-tr[0], 1);
      expect(br[0]).toBeGreaterThan(tr[0]); // tapers inward toward ridge
    }

    // Verify ridge beam and gable rafters exist
    const ridgeBeams = built.parts.filter((p) => p.name.includes('Belka kalenicowa'));
    expect(ridgeBeams.length).toBeGreaterThanOrEqual(1);

    const rafters = built.parts.filter((p) => p.name.includes('Krokiew'));
    expect(rafters.length).toBeGreaterThanOrEqual(8);

    // Verify full open-frame timber structure (carport) with gable roof generates king posts + symmetrical collar ties
    const basePreset = TIMBER_PRESETS.find((p) => p.config.claddingStyle === 'none') ?? TIMBER_PRESETS[0];
    const timberBuilt = buildTimberStructure({
      ...basePreset.config,
      roofType: 'gable',
      roofPitchDeg: 30,
      claddingStyle: 'none',
    });
    const kingPosts = timberBuilt.parts.filter((p) => p.name.includes('Słupek kalenicowy'));
    expect(kingPosts.length).toBeGreaterThanOrEqual(2);
    const timberCollars = timberBuilt.parts.filter((p) => p.name.includes('Jętka'));
    expect(timberCollars.length).toBeGreaterThan(0);
  });

  it('flags undersized long-span C24 timber beam under snow load while passing sturdy short beam', () => {
    const postLeft = makePart({
      id: 'post_l',
      name: 'Słup lewy',
      kind: 'profile',
      width: 120,
      height: 2200,
      depth: 120,
      position: [-2500, 1100, 0],
      materialId: 'spruce_c24',
    });
    const postRight = makePart({
      id: 'post_r',
      name: 'Słup prawy',
      kind: 'profile',
      width: 120,
      height: 2200,
      depth: 120,
      position: [2500, 1100, 0],
      materialId: 'spruce_c24',
    });
    const weakBeam = makePart({
      id: 'beam_weak',
      name: 'Oczep nośny słaby',
      kind: 'profile',
      width: 5120,
      height: 60,
      depth: 60,
      position: [0, 2230, 0],
      materialId: 'spruce_c24',
    });
    const weakAudit = analyzeTimberMemberDeflection([postLeft, postRight, weakBeam], 1.2);
    const weakRes = weakAudit.get('beam_weak');
    expect(weakRes).toBeDefined();
    expect(weakRes?.status).toBe('critical');

    const postShortL = makePart({
      id: 'ps_l',
      name: 'Słup 1',
      kind: 'profile',
      width: 120,
      height: 2200,
      depth: 120,
      position: [-900, 1100, 0],
      materialId: 'spruce_c24',
    });
    const postShortR = makePart({
      id: 'ps_r',
      name: 'Słup 2',
      kind: 'profile',
      width: 120,
      height: 2200,
      depth: 120,
      position: [900, 1100, 0],
      materialId: 'spruce_c24',
    });
    const strongBeam = makePart({
      id: 'beam_strong',
      name: 'Oczep nośny mocny',
      kind: 'profile',
      width: 1920,
      height: 180,
      depth: 120,
      position: [0, 2290, 0],
      materialId: 'spruce_c24',
    });
    const strongAudit = analyzeTimberMemberDeflection(
      [postShortL, postShortR, strongBeam],
      1.2
    );
    expect(strongAudit.get('beam_strong')?.status).toBe('ok');
  });
});

describe('3. 2D Guillotine Nesting, ABS Edgeband Deduction & 1D Linear Stock', () => {
  it('deducts 2 mm ABS edgebanding from saw cut dimensions and preserves grain lock', () => {
    const board = makePart({
      id: 'front_1',
      name: 'Front dębowy',
      width: 596,
      height: 716,
      depth: 18,
      materialId: 'oak_craft',
      edgeBanding: {
        thicknessMm: 2,
        top: true,
        bottom: true,
        left: true,
        right: true,
      },
    });
    const spec = getCarpentryCutSpec(board, false);
    // 2mm + 2mm deducted from both grain length (width=596 -> 592) and cross width (height=716 -> 712)
    expect(spec.sawLenMm).toBe(592);
    expect(spec.sawWidMm).toBe(712);
    expect(spec.grainLocked).toBe(true);

    const nested = nestMaterialSheets([board, { ...board, id: 'front_2' }]);
    expect(nested.length).toBe(1);
    expect(nested[0].sheets.length).toBe(1);
    expect(nested[0].sheets[0].placements.length).toBe(2);
    for (const pl of nested[0].sheets[0].placements) {
      expect(pl.xMm).toBeGreaterThanOrEqual(0);
      expect(pl.yMm).toBeGreaterThanOrEqual(0);
      expect(pl.xMm + pl.wMm).toBeLessThanOrEqual(nested[0].sheets[0].sheetWidthMm);
      expect(pl.yMm + pl.hMm).toBeLessThanOrEqual(nested[0].sheets[0].sheetHeightMm);
    }
  });

  it('packs 1D linear timber profiles cleanly onto standard stock bars', () => {
    const rafters: FurniturePart[] = Array.from({ length: 6 }, (_, i) =>
      makePart({
        id: `rafter_${i}`,
        name: `Krokiew ${i + 1}`,
        kind: 'profile',
        width: 2400,
        height: 140,
        depth: 60,
        position: [0, 2000 + i * 200, 0],
        materialId: 'spruce_c24',
      })
    );
    const linear = nestLinearProfiles(rafters, 3, 20, 6000);
    expect(linear.length).toBe(1);
    // 6 × 2400 mm onto 6000 mm bars -> 2 per bar = 3 bars
    expect(linear[0].bars.length).toBe(3);
  });
});

describe('4. CNC CAM Export (WoodWOP MPR, Biesse CIX, ISO G-Code)', () => {
  it('generates valid MPR, CIX, and ISO G-Code programs with drilling & cutouts', () => {
    const board = makePart({
      id: 'cnc_side',
      name: 'Bok szafki',
      width: 18,
      height: 720,
      depth: 560,
      position: [0, 360, 0],
      materialId: 'white_matte',
      cutouts: [
        {
          id: 'cut_1',
          shape: 'rect',
          xMm: 0,
          yMm: 0,
          widthMm: 120,
          heightMm: 80,
        },
      ],
    });
    const map = extractBoardDrillingMap(board, [board], []);
    const mpr = generateWoodWopMpr(map, 'Szafka test');
    const cix = generateBiesseCix(map, 'Szafka test');
    const nc = generateIsoGCode(map, 'Szafka test');

    expect(mpr).toContain('[H');
    expect(mpr).toContain('VERSION="4.0 Alpha"');
    expect(cix).toContain('BEGIN ID CID3');
    expect(cix).toContain('END MACRO');
    expect(nc).toContain('G90');
    expect(nc).toContain('M30');
  });
});

describe('5. Parametric Geometric Constraint Solver (Mates)', () => {
  it('keeps tabletop resting on top of leg and 4 legs inset when tabletop resizes', () => {
    const tabletop = makePart({
      id: 'top',
      name: 'Blat stołu',
      width: 1400,
      height: 36,
      depth: 800,
      position: [0, 738, 0], // minY = 720, maxY = 756
    });
    const legFL = makePart({
      id: 'leg_fl',
      name: 'Noga PL',
      width: 60,
      height: 720,
      depth: 60,
      position: [-630, 360, 330], // 40 mm inset from minX=-700 and maxZ=+400
    });
    const legFR = makePart({
      id: 'leg_fr',
      name: 'Noga PP',
      width: 60,
      height: 720,
      depth: 60,
      position: [630, 360, 330],
    });
    const apron = makePart({
      id: 'apron_front',
      name: 'Oskrzynia przednia',
      width: 1200,
      height: 80,
      depth: 24,
      position: [0, 680, 330],
    });

    const constraints: PartConstraint[] = [
      ...buildInsetEdgeConstraints(legFL, tabletop),
      ...buildInsetEdgeConstraints(legFR, tabletop),
      {
        id: 'c_top_rest',
        kind: 'rest_on_top',
        targetPartId: 'top',
        anchorPartId: 'leg_fl',
        offsetMm: 0,
      },
      {
        id: 'c_apron_span',
        kind: 'span_between',
        targetPartId: 'apron_front',
        anchorPartId: 'leg_fl',
        secondaryAnchorPartId: 'leg_fr',
        axis: 'x',
        offsetMm: 0,
      },
    ];

    // Resize tabletop from 1400×800 to 1800×900!
    const resizedTop: FurniturePart = { ...tabletop, width: 1800, depth: 900 };
    const res = solvePartConstraints([resizedTop, legFL, legFR, apron], constraints);

    const solvedFL = res.parts.find((p) => p.id === 'leg_fl')!;
    const solvedFR = res.parts.find((p) => p.id === 'leg_fr')!;
    const solvedApron = res.parts.find((p) => p.id === 'apron_front')!;

    // Left leg must stay 40 mm inset from new minX = -900 -> leg minX = -860 -> center = -830
    expect(getPartWorldBox(solvedFL).minX).toBeCloseTo(-860, 1);
    expect(getPartWorldBox(solvedFL).maxZ).toBeCloseTo(410, 1);
    // Right leg must stay 40 mm inset from new maxX = +900 -> leg maxX = +860
    expect(getPartWorldBox(solvedFR).maxX).toBeCloseTo(860, 1);
    // Apron must automatically stretch to exact clear span between solvedFL.maxX (-800) and solvedFR.minX (+800) = 1600 mm!
    expect(solvedApron.width).toBeCloseTo(1600, 1);

    // Deleting a referenced part prunes orphan constraints safely
    const remaining = pruneOrphanConstraints([resizedTop, legFL], constraints);
    expect(remaining?.some((c) => c.targetPartId === 'leg_fr')).toBe(false);
    expect(remaining?.some((c) => c.id === 'c_apron_span')).toBe(false);
  });
});

describe('6. Bidirectional Delta-Patch Undo/Redo History', () => {
  it('round-trips add, update, delete, and constraint edits losslessly', () => {
    const p1 = makePart({ id: 'p1', name: 'Płyta A', position: [0, 9, 0] });
    const p2 = makePart({ id: 'p2', name: 'Płyta B', position: [500, 9, 0] });
    const p3 = makePart({ id: 'p3', name: 'Płyta C', position: [1000, 9, 0] });

    const before = makeProject([p1, p2]);
    const after = makeProject(
      [{ ...p1, position: [120, 9, 0] }, p3],
      [{ id: 'c1', kind: 'rest_on_top', targetPartId: 'p3', anchorPartId: 'p1' }]
    );

    const delta = computeProjectDelta(before, after);
    expect(delta).not.toBeNull();
    expect(delta!.partsAdded.map((p) => p.id)).toEqual(['p3']);
    expect(delta!.partsRemoved.map((p) => p.id)).toEqual(['p2']);
    expect(delta!.partsUpdated.length).toBe(1);
    expect(describeProjectDelta(delta!).length).toBeGreaterThan(0);

    const undone = applyProjectDelta(after, delta!, 'undo');
    expect(undone.parts.map((p) => p.id).sort()).toEqual(['p1', 'p2']);
    expect(undone.parts.find((p) => p.id === 'p1')!.position).toEqual([0, 9, 0]);
    expect(undone.constraints).toBeUndefined();

    const redone = applyProjectDelta(undone, delta!, 'redo');
    expect(redone.parts.map((p) => p.id).sort()).toEqual(['p1', 'p3']);
    expect(redone.parts.find((p) => p.id === 'p1')!.position).toEqual([120, 9, 0]);
    expect(redone.constraints?.length).toBe(1);
  });
});

describe('7. Multi-Layer AutoCAD DXF 2D Export & VCB Parser', () => {
  it('produces valid ASCII R12 DXF with layers for both Cut Parts and 3-View Orthographic Plans', () => {
    const proj = makeProject([
      makePart({ id: 'blat', name: 'Blat dębowy', width: 1200, height: 36, depth: 700, position: [0, 738, 0] }),
      makePart({ id: 'noga', name: 'Noga lewa', width: 60, height: 720, depth: 60, position: [-540, 360, 0] }),
    ]);

    const partsDxf = generatePartsDxf2D(proj);
    expect(isValidDxfString(partsDxf)).toBe(true);
    expect(partsDxf).toContain('OUTLINE');
    expect(partsDxf).toContain('DIMENSIONS');
    expect(partsDxf).toContain('Blat debowy'); // Polish diacritics ASCII-transliterated for R12 safety

    const orthoDxf = generateOrthographicViewsDxf2D(proj);
    expect(isValidDxfString(orthoDxf)).toBe(true);
    expect(orthoDxf).toContain('ELEWACJA PRZOD (X-Y)');
    expect(orthoDxf).toContain('ELEWACJA BOK (Z-Y)');
    expect(orthoDxf).toContain('RZUT Z GORY (X-Z)');
  });

  it('parses SketchUp/AutoCAD VCB keyboard inputs accurately', () => {
    expect(parseVcbInput('1400')).toEqual({ kind: 'scalar', value: 1400 });
    expect(parseVcbInput('-250.5mm')).toEqual({ kind: 'scalar', value: -250.5 });
    expect(parseVcbInput('45°')).toEqual({ kind: 'scalar', value: 45 });
    expect(parseVcbInput('x500')).toEqual({ kind: 'axis', axis: 'x', value: 500 });
    expect(parseVcbInput('z-320')).toEqual({ kind: 'axis', axis: 'z', value: -320 });
    expect(parseVcbInput('1400;0;800')).toEqual({ kind: 'vector', dx: 1400, dy: 0, dz: 800 });
    expect(parseVcbInput('1200, 100, 600')).toEqual({ kind: 'vector', dx: 1200, dy: 100, dz: 600 });
    expect(parseVcbInput('500;250')).toEqual({ kind: 'vector', dx: 500, dy: 0, dz: 250 });
    expect(parseVcbInput('abc')).toBeNull();
  });
});
