import { describe, expect, it } from 'vitest';
import {
  DEFAULT_QUOTE_SETTINGS,
  FurniturePart,
  FurnitureProject,
  Fastener,
  MATERIAL_CATALOG,
  getEdgeThicknessMm,
} from '../../types/furniture';
import { buildParametricCabinet, CABINET_PRESETS } from '../parametric';
import {
  getCarpentryCutSpec,
  isCatalogHardwarePart,
  nestMaterialSheets,
  summarizeEdgeBandingByDecor,
} from '../nesting';
import { computeCommercialQuote, extractBoardDrillingMap } from '../documentation';
import { buildWorkshopPartCardsHtml } from '../workshopCardsPdf';
import { buildPanelSawCsv } from '../cncCamExport';

function makePart(overrides: Partial<FurniturePart> = {}): FurniturePart {
  return {
    id: 'part_1',
    name: 'Test Board',
    kind: 'panel',
    materialId: 'white_matte',
    width: 600,
    height: 720,
    depth: 18,
    position: [0, 360, 0],
    rotation: [0, 0, 0],
    ...overrides,
  };
}

describe('Furniture Carpenter Audit — 1. Drilling & CNC Accuracy', () => {
  it('uses authentic edge-boring pilot diameters for confirmat (Ø5×38), wood screw (Ø2.5×25), and dowel (Ø8×22)', () => {
    const sideWall = makePart({
      id: 'side_l',
      name: 'Bok lewy',
      kind: 'panel',
      width: 18,
      height: 720,
      depth: 560,
      position: [-291, 360, 0],
    });
    const shelf = makePart({
      id: 'deck_b',
      name: 'Wieniec dolny',
      kind: 'panel',
      width: 564,
      height: 18,
      depth: 560,
      position: [0, 9, 0],
    });

    // Fasteners mounted through outer left face of sideWall (localX = -9, localY = -351) into deck_b
    const fasteners: Fastener[] = [
      {
        id: 'f_conf',
        type: 'confirmat_7x50',
        partId: 'side_l',
        targetPartId: 'deck_b',
        localPosition: [-9, -351, -150],
        localNormal: [-1, 0, 0],
      },
      {
        id: 'f_wood',
        type: 'wood_4x45',
        partId: 'side_l',
        targetPartId: 'deck_b',
        localPosition: [-9, -351, 0],
        localNormal: [-1, 0, 0],
      },
      {
        id: 'f_dowel',
        type: 'dowel_8x35',
        partId: 'side_l',
        targetPartId: 'deck_b',
        localPosition: [-9, -351, 150],
        localNormal: [-1, 0, 0],
      },
    ];

    const deckMap = extractBoardDrillingMap(shelf, [sideWall, shelf], fasteners);
    const edgeHoles = deckMap.holes.filter((h) => h.face === 'Krawędź');

    const confHole = edgeHoles.find((h) => h.label.includes('konfirmat'));
    const woodHole = edgeHoles.find((h) => h.label.includes('wkręt'));
    const dowelHole = edgeHoles.find((h) => h.kind === 'dowel');

    expect(confHole).toBeDefined();
    expect(confHole?.diameterMm).toBe(5);
    expect(confHole?.depthMm).toBe(38);

    expect(woodHole).toBeDefined();
    expect(woodHole?.diameterMm).toBe(2.5);
    expect(woodHole?.depthMm).toBe(25);

    expect(dowelHole).toBeDefined();
    expect(dowelHole?.diameterMm).toBe(8);
    expect(dowelHole?.depthMm).toBe(22);
  });

  it('redirects catalog drawer_slide SKU drilling pattern onto mating vertical side wall, NOT onto drawer front', () => {
    const sideWall = makePart({
      id: 'side_l',
      name: 'Bok lewy',
      kind: 'panel',
      width: 18,
      height: 720,
      depth: 560,
      position: [-291, 360, 0],
      groupId: 'cab_1',
    });
    const drawerFront = makePart({
      id: 'drw_1',
      name: 'Front szuflady #1',
      kind: 'door',
      width: 596,
      height: 180,
      depth: 18,
      position: [0, 200, 290],
      groupId: 'cab_1',
      drawerSlideType: 'undermount_blum',
      drawerNominalLengthMm: 500,
      catalogHardwareSku: 'BLUM-760H5000S',
    });

    const frontMap = extractBoardDrillingMap(drawerFront, [sideWall, drawerFront], []);
    const sideMap = extractBoardDrillingMap(sideWall, [sideWall, drawerFront], []);

    // Drawer front must NOT get rail catalog mounting holes
    const frontSlideHoles = frontMap.holes.filter((h) => h.label.includes('BLUM-760H5000S'));
    expect(frontSlideHoles.length).toBe(0);

    // Side wall MUST receive projected BLUM-760H5000S System 32 rail mounting holes
    const sideSlideHoles = sideMap.holes.filter((h) => h.label.includes('BLUM-760H5000S'));
    expect(sideSlideHoles.length).toBeGreaterThanOrEqual(3);
  });

  it('generates NL-dependent System 32 slide rail stations (NL 300 vs NL 500) and Blum rear hook holes on drawer back', () => {
    const sideShort = makePart({
      id: 'side_short',
      name: 'Bok płytki',
      kind: 'panel',
      width: 18,
      height: 720,
      depth: 350,
      position: [-291, 360, 0],
      groupId: 'cab_short',
    });
    const drwShort = makePart({
      id: 'drw_short',
      name: 'Front szuflady NL300',
      kind: 'door',
      width: 596,
      height: 180,
      depth: 18,
      position: [0, 200, 185],
      groupId: 'cab_short',
      drawerSlideType: 'undermount_blum',
      drawerNominalLengthMm: 300,
    });

    const sideLong = makePart({
      id: 'side_long',
      name: 'Bok głęboki',
      kind: 'panel',
      width: 18,
      height: 720,
      depth: 560,
      position: [-291, 360, 0],
      groupId: 'cab_long',
    });
    const drwLong = makePart({
      id: 'drw_long',
      name: 'Front szuflady NL500',
      kind: 'door',
      width: 596,
      height: 180,
      depth: 18,
      position: [0, 200, 290],
      groupId: 'cab_long',
      drawerSlideType: 'undermount_blum',
      drawerNominalLengthMm: 500,
    });

    const mapShort = extractBoardDrillingMap(sideShort, [sideShort, drwShort], []);
    const mapLong = extractBoardDrillingMap(sideLong, [sideLong, drwLong], []);

    const shortXs = mapShort.holes.filter((h) => h.kind === 'slide_rail').map((h) => h.xMm);
    const longXs = mapLong.holes.filter((h) => h.kind === 'slide_rail').map((h) => h.xMm);

    expect(shortXs.length).toBeGreaterThanOrEqual(2);
    expect(longXs.length).toBeGreaterThan(shortXs.length);

    // Check Blum undermount rear hook holes (2x Ø6x10 mm) on parametric drawer back
    const cfg = structuredClone(CABINET_PRESETS.drawer_chest.config);
    cfg.slideType = 'undermount_blum';
    cfg.drawerCount = 2;
    const { parts, fasteners } = buildParametricCabinet(cfg, 0, 0);
    const drawerBack = parts.find(
      (p) => p.hardwareTag === 'drawer_box' && p.name.includes('tył')
    );
    expect(drawerBack).toBeDefined();
    const backMap = extractBoardDrillingMap(drawerBack!, parts, fasteners);
    const hookHoles = backMap.holes.filter((h) => h.label.includes('hak Blum'));
    expect(hookHoles.length).toBe(2);
    expect(hookHoles[0].diameterMm).toBe(6);
    expect(hookHoles[0].depthMm).toBe(10);
    expect(backMap.warnings?.some((n) => n.includes('33×14 mm'))).toBe(true);
  });
});

describe('Furniture Carpenter Audit — 2. Pre-Milling, Per-Edge ABS, PDF Card & Decor Summary', () => {
  it('computes authentic pre-milling deductions: false = full ABS, true = max(0, t - 0.8)', () => {
    // For thinAxis === 'z' & grainRotated === false: grainLenMm = width (600), crossWidMm = height (720)
    const board08 = makePart({
      width: 600,
      height: 720,
      depth: 18,
      edgeBanding: { thicknessMm: 0.8, top: true, bottom: true, left: true, right: true },
    });
    const noPre08 = getCarpentryCutSpec(board08, false);
    const withPre08 = getCarpentryCutSpec(board08, true);
    expect(noPre08.sawLenMm).toBe(598.4);
    expect(noPre08.sawWidMm).toBe(718.4);
    expect(withPre08.sawLenMm).toBe(600);
    expect(withPre08.sawWidMm).toBe(720);

    const board20 = makePart({
      width: 600,
      height: 720,
      depth: 18,
      edgeBanding: { thicknessMm: 2, top: true, bottom: true, left: true, right: true },
    });
    const noPre20 = getCarpentryCutSpec(board20, false);
    const withPre20 = getCarpentryCutSpec(board20, true);
    expect(noPre20.sawLenMm).toBe(596);
    expect(noPre20.sawWidMm).toBe(716);
    expect(withPre20.sawLenMm).toBe(597.6);
    expect(withPre20.sawWidMm).toBe(717.6);
  });

  it('supports mixed per-edge ABS thicknesses and summarizes ABS order by decor × thickness × tape width', () => {
    // thinAxis === 'z', grainRotated === false -> grainLenMm = width (500), crossWidMm = height (800)
    // L1 (top) = 2 mm, L2 (bottom) = 0.8 mm -> runs along grainLenMm (500 mm), deducted from crossWidMm (800 -> 797.2 mm)
    const mixedBoard = makePart({
      id: 'mixed_1',
      materialId: 'oak_craft',
      width: 500,
      height: 800,
      depth: 18,
      edgeBanding: {
        thicknessMm: 2,
        top: true,
        bottom: true,
        left: false,
        right: false,
        topThicknessMm: 2,
        bottomThicknessMm: 0.8,
        leftThicknessMm: 0,
        rightThicknessMm: 0,
      },
    });
    const thickTop = makePart({
      id: 'thick_1',
      materialId: 'oak_36_thick',
      width: 1000,
      height: 36,
      depth: 600,
      edgeBanding: { thicknessMm: 2, top: true, bottom: false, left: false, right: false },
    });

    expect(getEdgeThicknessMm(mixedBoard.edgeBanding, 'top')).toBe(2);
    expect(getEdgeThicknessMm(mixedBoard.edgeBanding, 'bottom')).toBe(0.8);
    expect(getEdgeThicknessMm(mixedBoard.edgeBanding, 'left')).toBe(0);

    const specMixed = getCarpentryCutSpec(mixedBoard, false);
    expect(specMixed.sawLenMm).toBe(500);
    expect(specMixed.sawWidMm).toBe(797.2);

    const cutSpecs = new Map([
      [mixedBoard.id, specMixed],
      [thickTop.id, getCarpentryCutSpec(thickTop, false)],
    ]);
    const summary = summarizeEdgeBandingByDecor([mixedBoard, thickTop], cutSpecs, 15);

    const oak22x2 = summary.find(
      (s) => s.materialId === 'oak_craft' && s.thicknessMm === 2 && s.tapeWidthMm === 22
    );
    const oak22x08 = summary.find(
      (s) => s.materialId === 'oak_craft' && s.thicknessMm === 0.8 && s.tapeWidthMm === 22
    );
    const oak42x2 = summary.find(
      (s) => s.materialId === 'oak_36_thick' && s.thicknessMm === 2 && s.tapeWidthMm === 42
    );

    expect(oak22x2).toBeDefined();
    expect(oak22x2?.netLinearM).toBeCloseTo(0.5, 2);
    expect(oak22x08).toBeDefined();
    expect(oak22x08?.netLinearM).toBeCloseTo(0.5, 2);
    expect(oak42x2).toBeDefined();
    expect(oak42x2?.tapeWidthMm).toBe(42);
  });

  it('draws front edge-banding on right vertical edge (X = L) for thinAxis === x side walls in workshop cards PDF', () => {
    const sideWall = makePart({
      id: 'side_pdf',
      name: 'Bok lewy',
      width: 18,
      height: 720,
      depth: 560,
      edgeBanding: { thicknessMm: 0.8, top: true, bottom: false, left: false, right: false },
    });
    const project: FurnitureProject = {
      id: 'p_pdf',
      name: 'Test PDF',
      updatedAt: Date.now(),
      parts: [sideWall],
      fasteners: [],
    };
    const cutSpecs = new Map([[sideWall.id, getCarpentryCutSpec(sideWall, false)]]);
    const html = buildWorkshopPartCardsHtml(project, cutSpecs, false);
    expect(html).toContain('data-edge="front"');
    expect(html).toContain('data-eb="0.8"');
    expect(html).toContain('Wymiar cięcia (piła)');
  });
});

describe('Furniture Carpenter Audit — 3. Parametric Cabinet Construction', () => {
  it('supports bottom_through (kitchen default) and decks_through corpus geometry + realistic ABS 2 mm fronts / 0.8 mm corpus', () => {
    const baseCfg = structuredClone(CABINET_PRESETS.base_kitchen.config);
    const { parts: baseParts } = buildParametricCabinet(baseCfg, 0, 0);
    const leftSide = baseParts.find((p) => p.name.includes('Bok lewy'))!;
    const bottomDeck = baseParts.find((p) => p.name.includes('Wieniec dolny'))!;
    const front = baseParts.find((p) => p.kind === 'door')!;

    // bottom_through: bottom deck spans full width (600 mm), sides sit on top of bottom deck
    expect(bottomDeck.width).toBe(baseCfg.widthMm);
    const bodyH = baseCfg.heightMm - baseCfg.plinthHeightMm;
    expect(leftSide.height).toBe(bodyH - baseCfg.boardThicknessMm);

    // Authentic ABS defaults: 0.8 mm corpus, 2 mm 4-sided front
    expect(leftSide.edgeBanding?.thicknessMm).toBe(0.8);
    expect(front.edgeBanding?.thicknessMm).toBe(2);
    expect(front.edgeBanding?.top).toBe(true);
    expect(front.edgeBanding?.bottom).toBe(true);
    expect(front.edgeBanding?.left).toBe(true);
    expect(front.edgeBanding?.right).toBe(true);

    // decks_through: both decks span full width, sides shortened by 2×t
    const decksCfg = structuredClone(CABINET_PRESETS.wall_cabinet.config);
    decksCfg.corpusConstruction = 'decks_through';
    const { parts: deckParts } = buildParametricCabinet(decksCfg, 0, 0);
    const dLeft = deckParts.find((p) => p.name.includes('Bok lewy'))!;
    const dTop = deckParts.find((p) => p.name.includes('Wieniec górny'))!;
    expect(dTop.width).toBe(decksCfg.widthMm);
    expect(dLeft.height).toBe(decksCfg.heightMm - 2 * decksCfg.boardThicknessMm);
  });

  it('uses drawerBoxMaterial (white_16_drawer), 30 mm hinge spacer strip on tall_pantry internal drawers, middle Gola C + CNC notches, wall hanger cutouts & split HDF H-profile', () => {
    // 1. tall_pantry internal drawers behind hinged doors -> 30 mm hinge spacer strip + white_16_drawer boxes
    const pantryCfg = structuredClone(CABINET_PRESETS.tall_pantry.config);
    pantryCfg.drawerCount = 3;
    pantryCfg.doorMode = 'single_left';
    pantryCfg.slideType = 'undermount_blum';
    const { parts: pantryParts } = buildParametricCabinet(pantryCfg, 0, 0);

    const spacer = pantryParts.find((p) => p.name.includes('Listwa dystansowa pod zawias'));
    expect(spacer).toBeDefined();
    expect(spacer?.width).toBe(30);

    const drwBoxSide = pantryParts.find(
      (p) => p.hardwareTag === 'drawer_box' && p.name.includes('bok L')
    );
    expect(drwBoxSide).toBeDefined();
    expect(drwBoxSide?.materialId).toBe('white_16_drawer');
    // For thinAxis === 'x' drawer side walls, physical top edge maps to `right`
    expect(drwBoxSide?.edgeBanding?.right).toBe(true);
    expect(drwBoxSide?.edgeBanding?.thicknessMm).toBe(0.8);

    // 2. Middle Gola C profile + side CNC notches
    const chestCfg = structuredClone(CABINET_PRESETS.drawer_chest.config);
    chestCfg.handleStyle = 'gola_j';
    chestCfg.golaMiddleProfile = true;
    chestCfg.drawerCount = 3;
    chestCfg.continuousFrontGrain = true;
    const { parts: golaParts } = buildParametricCabinet(chestCfg, 0, 0);

    const golaBars = golaParts.filter((p) => p.hardwareTag === 'gola_profile');
    expect(golaBars.length).toBeGreaterThanOrEqual(2); // Top Gola J + Middle Gola C
    const golaSide = golaParts.find((p) => p.name.includes('Bok lewy'))!;
    expect(golaSide.cutouts?.some((c) => c.label?.includes('Gola C'))).toBe(true);

    // Continuous front grain group tags
    const drwFronts = golaParts.filter((p) => p.kind === 'door' && p.drawerSlideType);
    expect(drwFronts.length).toBe(3);
    expect(drwFronts.every((f) => Boolean(f.grainMatchGroupId))).toBe(true);
    expect(new Set(drwFronts.map((f) => f.grainMatchGroupId)).size).toBe(1);

    // 3. Wall cabinet HDF 2× corner hanger cutouts (32×48 mm)
    const wallCfg = structuredClone(CABINET_PRESETS.wall_cabinet.config);
    wallCfg.backType = 'hdf_grooved';
    const { parts: wallParts } = buildParametricCabinet(wallCfg, 0, 0);
    const wallHdf = wallParts.find((p) => p.materialId === 'hdf_white')!;
    expect(wallHdf.cutouts?.filter((c) => c.label?.includes('zawieszkę')).length).toBe(2);

    // 4. Split HDF H-profile connector strip (wide wardrobe > 1800 mm with verticalDivider)
    const wardCfg = structuredClone(CABINET_PRESETS.wardrobe.config);
    wardCfg.widthMm = 2000;
    wardCfg.verticalDividers = 1;
    const { parts: wardParts } = buildParametricCabinet(wardCfg, 0, 0);
    const hStrip = wardParts.find((p) => p.hardwareTag === 'h_profile_hdf');
    expect(hStrip).toBeDefined();
    expect(isCatalogHardwarePart(hStrip!)).toBe(true);
  });
});

describe('Furniture Carpenter Audit — 4 & 5. BOM Deduplication, Split Labor & Stock Materials', () => {
  it('includes all 5 new Polish workshop stock materials in MATERIAL_CATALOG', () => {
    const ids = new Set(MATERIAL_CATALOG.map((m) => m.id));
    expect(ids.has('mdf_raw_18')).toBe(true);
    expect(ids.has('white_16_drawer')).toBe(true);
    expect(ids.has('oak_36_thick')).toBe(true);
    expect(ids.has('countertop_4100_600')).toBe(true);
    expect(ids.has('countertop_4100_920')).toBe(true);
  });

  it('prevents BOM double-counting when catalogHardwareSku is assigned, counts workshop small parts, and splits labor/install/transport', () => {
    const cfg = structuredClone(CABINET_PRESETS.base_kitchen.config);
    cfg.shelfCount = 2;
    cfg.plinthStyle = 'kitchen_legs';
    const { parts, fasteners } = buildParametricCabinet(cfg, 0, 0);

    // Assign a catalog Blum hinge SKU to every hinged door
    for (const door of parts.filter((p) => p.kind === 'door')) {
      door.catalogHardwareSku = 'BLUM-71B3550';
    }

    const project: FurnitureProject = {
      id: 'proj_bom',
      name: 'BOM Test',
      updatedAt: Date.now(),
      parts,
      fasteners,
    };
    const cutSpecs = new Map(parts.map((p) => [p.id, getCarpentryCutSpec(p, false)]));
    const nesting = nestMaterialSheets(parts, 4, 10, [], false);
    const settings = {
      ...DEFAULT_QUOTE_SETTINGS,
      laborHours: 10,
      laborRatePln: 120,
      installationHours: 4,
      installationRatePln: 150,
      transportCostPln: 350,
    };

    const quote = computeCommercialQuote(project, nesting, cutSpecs, settings, []);

    // All doors have catalogHardwareSku -> generic hingeCupsCount MUST NOT double-count them
    expect(quote.hardware.hingeCupsCount).toBe(0);
    expect(
      quote.hardware.catalogHardwareLines?.some((l) => l.item.sku === 'BLUM-71B3550')
    ).toBe(true);

    // Workshop small parts are counted
    expect(quote.hardware.shelfPinsCount).toBe(8); // 2 shelves × 4 pins
    expect(quote.hardware.plinthClipsCount).toBeGreaterThanOrEqual(2);
    expect(quote.hardware.smallMountingScrewsCount).toBeGreaterThan(0);

    // Split labor + transport
    expect(quote.workshopLaborCostPln).toBe(1200);
    expect(quote.installationCostPln).toBe(600);
    expect(quote.transportCostPln).toBe(350);
    expect(quote.laborCostPln).toBe(2150);

    // Per-decor edge-banding breakdown populated
    expect(quote.edgeBandingBreakdown.length).toBeGreaterThan(0);
  });
});

describe('Furniture Carpenter Audit — 6. Continuous Front Grain Nesting & Panel-Saw CSV Merging', () => {
  it('nests continuousFrontGrain drawer fronts consecutively along the same sheet column separated by kerf', () => {
    const fronts: FurniturePart[] = [0, 1, 2].map((idx) =>
      makePart({
        id: `fr_${idx}`,
        name: `Front szuflady #${idx + 1}`,
        kind: 'door',
        materialId: 'oak_craft',
        width: 596,
        height: 220,
        depth: 18,
        grainMatchGroupId: 'grp_grain_1',
        grainMatchOrder: idx,
        edgeBanding: { thicknessMm: 2, top: true, bottom: true, left: true, right: true },
      })
    );

    const kerfMm = 4;
    const nested = nestMaterialSheets(fronts, kerfMm, 10, [], false);
    expect(nested.length).toBe(1);
    expect(nested[0].sheets.length).toBe(1);

    const placements = nested[0].sheets[0].placements;
    expect(placements.length).toBe(3);

    // All 3 fronts share the exact same sheet and X coordinate, stacked contiguously along Y with kerf
    const byOrder = ['fr_0', 'fr_1', 'fr_2'].map((id) => placements.find((p) => p.partId === id)!);
    expect(byOrder[0].xMm).toBe(byOrder[1].xMm);
    expect(byOrder[1].xMm).toBe(byOrder[2].xMm);
    expect(byOrder[1].yMm).toBeCloseTo(byOrder[0].yMm + byOrder[0].hMm + kerfMm, 1);
    expect(byOrder[2].yMm).toBeCloseTo(byOrder[1].yMm + byOrder[1].hMm + kerfMm, 1);
  });

  it('merges identical parts in buildPanelSawCsv (Qty = 2) and switches between saw and finished dimension modes', () => {
    // Vertical side panels (width = 18, height = 720, depth = 560, grainRotated = true -> grainLen = 720, crossWid = 560)
    const sideL = makePart({
      id: 's_l',
      name: 'Bok lewy',
      materialId: 'white_matte',
      width: 18,
      height: 720,
      depth: 560,
      grainRotated: true,
      edgeBanding: { thicknessMm: 2, top: true, bottom: false, left: false, right: false },
    });
    const sideR = makePart({
      id: 's_r',
      name: 'Bok prawy',
      materialId: 'white_matte',
      width: 18,
      height: 720,
      depth: 560,
      grainRotated: true,
      edgeBanding: { thicknessMm: 2, top: true, bottom: false, left: false, right: false },
    });

    const project: FurnitureProject = {
      id: 'csv_proj',
      name: 'CSV Test',
      updatedAt: Date.now(),
      parts: [sideL, sideR],
      fasteners: [],
    };
    const cutSpecs = new Map([
      [sideL.id, getCarpentryCutSpec(sideL, false)],
      [sideR.id, getCarpentryCutSpec(sideR, false)],
    ]);

    const mergedSaw = buildPanelSawCsv(project, cutSpecs, 'cutlist_optimizer', {
      dimensionMode: 'saw',
      mergeIdentical: true,
    });
    const mergedLines = mergedSaw.csv.replace(/^\uFEFF/, '').trim().split('\n');
    expect(mergedLines.length).toBe(2); // header + 1 merged row
    expect(mergedLines[1]).toContain('720,558,2,');

    const unmergedFinished = buildPanelSawCsv(project, cutSpecs, 'cutlist_optimizer', {
      dimensionMode: 'finished',
      mergeIdentical: false,
    });
    const unmergedLines = unmergedFinished.csv.replace(/^\uFEFF/, '').trim().split('\n');
    expect(unmergedLines.length).toBe(3); // header + 2 separate rows
    expect(unmergedLines[1]).toContain('720,560,1,');
  });
});
