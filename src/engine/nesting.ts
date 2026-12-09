import {
  getEdgeThicknessMm,
  getMaterialMeta,
  normalizeMaterialId,
  type EdgeBandingThickness,
  type FurniturePart,
  type MaterialId,
  type OffcutRemnant,
} from '../types/furniture';
import {
  buildArchBeamPolygon2D,
  computePolygonAreaM2,
  getCutoutOutlinePointsMm,
} from './geometry';

export interface CarpentryCutSpec {
  partId: string;
  partName: string;
  materialId: MaterialId;
  /** Nominal finished dimension along wood grain (mm) */
  grainLenMm: number;
  /** Nominal finished dimension across wood grain (mm) */
  crossWidMm: number;
  /** Board thickness (mm) */
  thicknessMm: number;
  /** Saw cut dimension along grain after ABS edgebanding deduction (mm) */
  sawLenMm: number;
  /** Saw cut dimension across grain after ABS edgebanding deduction (mm) */
  sawWidMm: number;
  /** True if material has directional wood grain (cannot freely rotate 90 deg on sheet) */
  grainLocked: boolean;
  /** Human-readable edge banding summary e.g. "2 mm (L1, S1)" or "2 mm (L1), 0.8 mm (L2)" or "Brak" */
  edgeBandingLabel: string;
  /** Resolved edge-banding flags mapped directly to sawLenMm (L1/L2) and sawWidMm (W1/W2) */
  edgeFlags: {
    L1: boolean;
    L2: boolean;
    W1: boolean;
    W2: boolean;
    thicknessMm: number;
    L1ThicknessMm?: EdgeBandingThickness;
    L2ThicknessMm?: EdgeBandingThickness;
    W1ThicknessMm?: EdgeBandingThickness;
    W2ThicknessMm?: EdgeBandingThickness;
  };
  /** Total linear meters of edge banding for this part */
  edgeBandingLinearM: number;
  /** Net surface area in m2 */
  areaM2: number;
  /** True if custom 2D shape or sloped panel (needs bounding box on saw + angle cuts) */
  isIrregular: boolean;
}

export interface EdgeBandingOrderLine {
  key: string;
  materialId: MaterialId;
  decorName: string;
  thicknessMm: 0.8 | 2;
  tapeWidthMm: 22 | 32 | 42;
  netLinearM: number;
  orderLinearM: number;
  wastePct: number;
}

export interface NestedPlacement {
  partId: string;
  partName: string;
  labelIndex: number;
  xMm: number;
  yMm: number;
  wMm: number;
  hMm: number;
  rotated: boolean;
  oversized?: boolean;
  grainLocked: boolean;
  grainMatchGroupId?: string;
}

export interface NestedSheet {
  sheetIndex: number;
  sheetWidthMm: number;
  sheetHeightMm: number;
  trimMm: number;
  placements: NestedPlacement[];
  usedAreaM2: number;
  wastePercent: number;
  /** True when this board comes from the workshop offcut remnant rack (0 PLN fresh purchase cost) */
  isOffcut?: boolean;
  offcutId?: string;
  offcutLabel?: string;
}

export interface MaterialNestingResult {
  /** Unique group key combining materialId and board thickness (e.g. "osb3__22") */
  groupKey: string;
  materialId: MaterialId;
  /** Exact board thickness for this sheet group (mm) */
  thicknessMm: number;
  sheetWidthMm: number;
  sheetHeightMm: number;
  kerfMm: number;
  trimMm: number;
  grainLocked: boolean;
  totalParts: number;
  /** Total boards (fresh factory sheets + used offcuts) */
  totalSheets: number;
  /** Count of fresh factory sheets to purchase */
  freshSheetsCount: number;
  /** Count of workshop offcut remnants reused */
  usedOffcutsCount: number;
  /** Estimated savings from reusing workshop offcuts (PLN) */
  savedOffcutCostPln: number;
  totalBoardAreaM2: number;
  totalSheetAreaM2: number;
  wastePercent: number;
  estimatedCostPln: number;
  sheets: NestedSheet[];
}

export interface LinearCutPlacement {
  partId: string;
  partName: string;
  labelIndex: number;
  startMm: number;
  lengthMm: number;
  oversized?: boolean;
  beamCutStartDeg?: number;
  beamCutEndDeg?: number;
  /** Length saved by nesting complementary angled bevel cuts head-to-tail (mm) */
  bevelSavedMm?: number;
  /** Workshop splice / KVH stock guidance when a beam exceeds standard commercial bar length */
  spliceNote?: string;
}

export interface LinearStockBar {
  barIndex: number;
  stockLengthMm: number;
  usedMm: number;
  wasteMm: number;
  wastePercent: number;
  cuts: LinearCutPlacement[];
}

export interface MaterialLinearResult {
  groupKey: string;
  materialId: MaterialId;
  /** Cross-section label e.g. "40×40 mm" */
  profileSectionLabel: string;
  sectionWidthMm: number;
  sectionDepthMm: number;
  stockLengthMm: number;
  kerfMm: number;
  totalParts: number;
  totalBars: number;
  totalCutLengthM: number;
  totalStockLengthM: number;
  /** Total timber/profile stock volume in m³ (for timber C24/KVH billing) */
  totalStockVolumeM3: number;
  /** Optional m³ unit rate used to derive pricePerLinearMPln */
  pricePerM3Pln?: number;
  wastePercent: number;
  pricePerLinearMPln: number;
  estimatedCostPln: number;
  bars: LinearStockBar[];
}

const DIRECTIONAL_GRAIN_MATERIALS = new Set<MaterialId>(['oak_craft', 'walnut']);

const LINEAR_TIMBER_MATERIALS = new Set<MaterialId>([
  'pine_timber',
  'spruce_plank',
  'larch_impregnated',
  // Legacy aliases from older saved projects
  'pine_wood',
  'spruce_c24',
  'larch_wood',
  'steel_black',
  'steel_galv',
]);

/**
 * Returns true for factory-bought catalog hardware modeled visually in 3D
 * (Blum Tandembox metal sides, aluminum Gola channels, plastic kitchen legs, wall hangers, timber brackets)
 * that must NEVER be nested onto 2D sheets or billed as raw steel/board stock.
 */
export function isCatalogHardwarePart(part: FurniturePart): boolean {
  if (part.kind === 'appliance') return true;
  if (
    part.hardwareTag === 'timber_connector' ||
    part.hardwareTag === 'post_anchor' ||
    part.hardwareTag === 'vent_grille' ||
    part.hardwareTag === 'countertop_bolt' ||
    part.hardwareTag === 'tandembox_side' ||
    part.hardwareTag === 'gola_profile' ||
    part.hardwareTag === 'wall_hanger' ||
    part.hardwareTag === 'h_profile_hdf'
  ) {
    return true;
  }
  // Catalog adjustable plastic kitchen plinth legs (billed per piece in hardware BOM, never cut from sheet/steel bar)
  if (part.hardwareTag === 'leg' && /regulowan|kuchenn|h100|h150/i.test(part.name)) {
    return true;
  }
  return false;
}

export function isMaterialGrainDirectional(materialId: MaterialId): boolean {
  const norm = normalizeMaterialId(materialId);
  if (DIRECTIONAL_GRAIN_MATERIALS.has(norm)) return true;
  return Boolean(getMaterialMeta(norm).grainDirectional);
}

/**
 * Classifies whether a part should be optimized on 1D linear stock bars (kantówki, łaty,
 * deski elewacyjne, profile stalowe) rather than 2D sheet panels.
 */
export function isLinearStockPart(part: FurniturePart): boolean {
  if (isCatalogHardwarePart(part)) return false;
  if (part.stockMode === 'linear') return true;
  if (part.stockMode === 'sheet') return false;
  if (part.kind === 'profile') return true;
  if (part.kind === 'custom' || part.kind === 'sloped' || part.kind === 'door' || part.kind === 'countertop') {
    return false;
  }
  const normMat = normalizeMaterialId(part.materialId);
  const dims = [Math.round(part.width), Math.round(part.height), Math.round(part.depth)].sort(
    (a, b) => a - b
  );
  // Elongated timber beams, battens, slats, or narrow planks (section <= 160 mm, length >= 2.2x width)
  if (LINEAR_TIMBER_MATERIALS.has(normMat) && dims[1] <= 160 && dims[2] >= dims[1] * 2.2) {
    return true;
  }
  // Square/near-square structural timber posts of any material (e.g. 40x40, 60x60, 100x100, 140x140)
  if (dims[0] >= 28 && dims[1] <= 160 && dims[1] / Math.max(1, dims[0]) <= 1.8 && dims[2] >= dims[1] * 2) {
    return true;
  }
  return false;
}

/**
 * Computes true carpentry cut specification preserving wood grain orientation
 * and deducting exact ABS edgebanding thickness:
 * - preMilling08mm === false (panel saw without 0.8 mm edgebander pre-milling): deduct full ABS (0.8 -> -0.8, 2.0 -> -2.0).
 * - preMilling08mm === true (CNC edgebander with 0.8 mm pre-milling cutter): deduct max(0, ABS - 0.8) (0.8 -> 0, 2.0 -> -1.2).
 */
export function getCarpentryCutSpec(
  part: FurniturePart,
  preMilling08mm = false
): CarpentryCutSpec {
  const grainLocked = isMaterialGrainDirectional(part.materialId);

  // Identify thickness (smallest axis) and the two board-face dimensions.
  // Preserve which axis corresponds to the UV grain direction (local X unless rotated 90 deg).
  const dims = [
    { axis: 'x' as const, val: Math.round(part.width) },
    { axis: 'y' as const, val: Math.round(part.height) },
    { axis: 'z' as const, val: Math.round(part.depth) },
  ];

  // For custom / sloped panels, depth (Z) is always board thickness and X/Y are face dims
  let thicknessMm: number;
  let facePrimary: number; // along natural grain before grainRotated
  let faceSecondary: number;

  if (part.kind === 'custom' || part.kind === 'sloped') {
    thicknessMm = Math.round(part.depth);
    facePrimary = Math.round(part.width);
    faceSecondary = Math.round(part.height);
  } else {
    // Pick thinnest dimension as board thickness — MUST match applyBoxPlanarUVs in geometry.ts!
    const sorted = [...dims].sort((a, b) => a.val - b.val);
    const thinAxis = sorted[0].axis;
    thicknessMm = sorted[0].val;
    if (thinAxis === 'x') {
      // Vertical side panels (thickness = X): in 3D UV mapping u = Z (depth), v = Y (height).
      // So natural grain (grainRotated = false) runs along Z, and grainRotated = true rotates grain vertically along Y!
      facePrimary = Math.round(part.depth);
      faceSecondary = Math.round(part.height);
    } else if (thinAxis === 'y') {
      // Horizontal boards (thickness = Y): u = X (width), v = Z (depth)
      facePrimary = Math.round(part.width);
      faceSecondary = Math.round(part.depth);
    } else {
      // Front/back panels (thickness = Z): u = X (width), v = Y (height)
      facePrimary = Math.round(part.width);
      faceSecondary = Math.round(part.height);
    }
  }

  const grainLenMm = part.grainRotated ? faceSecondary : facePrimary;
  const crossWidMm = part.grainRotated ? facePrimary : faceSecondary;

  // Edge banding calculations with independent per-edge ABS thickness (0 / 0.8 / 2 mm)
  const eb = part.edgeBanding;
  let linearMm = 0;
  let deductGrainMm = 0;
  let deductCrossMm = 0;

  const isHorizontalShelf =
    part.kind !== 'custom' &&
    part.kind !== 'sloped' &&
    Math.round(part.height) <= Math.round(part.width) &&
    Math.round(part.height) <= Math.round(part.depth);
  const isVerticalSide =
    part.kind !== 'custom' &&
    part.kind !== 'sloped' &&
    Math.round(part.width) <= Math.round(part.height) &&
    Math.round(part.width) <= Math.round(part.depth);

  // When a user flips grainRotated from a panel's standard orientation, transpose L/W flags so the physical front edge stays banded!
  const swapEdgesForGrain =
    (isHorizontalShelf && Boolean(part.grainRotated)) ||
    (isVerticalSide && !part.grainRotated);

  const l1Thick = getEdgeThicknessMm(eb, swapEdgesForGrain ? 'left' : 'top');
  const l2Thick = getEdgeThicknessMm(eb, swapEdgesForGrain ? 'right' : 'bottom');
  const w1Thick = getEdgeThicknessMm(eb, swapEdgesForGrain ? 'top' : 'left');
  const w2Thick = getEdgeThicknessMm(eb, swapEdgesForGrain ? 'bottom' : 'right');

  const l1 = l1Thick > 0;
  const l2 = l2Thick > 0;
  const w1 = w1Thick > 0;
  const w2 = w2Thick > 0;
  const ebThickness = Math.max(l1Thick, l2Thick, w1Thick, w2Thick);

  const deductForThickness = (tEdge: EdgeBandingThickness): number => {
    if (tEdge <= 0) return 0;
    return preMilling08mm ? Math.max(0, Math.round((tEdge - 0.8) * 10) / 10) : tEdge;
  };

  const tagsByThickness = new Map<number, string[]>();
  const addTag = (tEdge: EdgeBandingThickness, tag: string) => {
    if (tEdge <= 0) return;
    const list = tagsByThickness.get(tEdge) ?? [];
    list.push(tag);
    tagsByThickness.set(tEdge, list);
  };

  if (l1) {
    addTag(l1Thick, 'L1');
    linearMm += grainLenMm;
    deductCrossMm += deductForThickness(l1Thick);
  }
  if (l2) {
    addTag(l2Thick, 'L2');
    linearMm += grainLenMm;
    deductCrossMm += deductForThickness(l2Thick);
  }
  if (w1) {
    addTag(w1Thick, 'S1');
    linearMm += crossWidMm;
    deductGrainMm += deductForThickness(w1Thick);
  }
  if (w2) {
    addTag(w2Thick, 'S2');
    linearMm += crossWidMm;
    deductGrainMm += deductForThickness(w2Thick);
  }

  const sawLenMm = Math.max(20, Math.round((grainLenMm - deductGrainMm) * 10) / 10);
  const sawWidMm = Math.max(20, Math.round((crossWidMm - deductCrossMm) * 10) / 10);

  const shoelaceAreaMm2 = (ring: [number, number][]): number => {
    if (ring.length < 3) return 0;
    let s = 0;
    for (let i = 0; i < ring.length; i++) {
      const [x1, y1] = ring[i];
      const [x2, y2] = ring[(i + 1) % ring.length];
      s += x1 * y2 - x2 * y1;
    }
    return Math.abs(s) * 0.5;
  };

  let areaM2: number;
  if (part.kind === 'custom' && part.archBeam) {
    const archPoly = buildArchBeamPolygon2D(
      part.width,
      part.height,
      part.archBeam.beamWidthMm,
      part.archBeam.style
    );
    areaM2 = computePolygonAreaM2(archPoly, part.width, part.height);
  } else if (part.kind === 'custom' && part.customPolygon && part.customPolygon.length >= 3) {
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
    const rawW = Math.max(1, maxX - minX);
    const rawH = Math.max(1, maxY - minY);
    const scaleFactor = (part.width / rawW) * (part.height / rawH);
    const outerAreaMm2 = shoelaceAreaMm2(part.customPolygon) * scaleFactor;
    let holesAreaMm2 = 0;
    if (part.customHoles && part.customHoles.length > 0) {
      for (const h of part.customHoles) {
        holesAreaMm2 += shoelaceAreaMm2(h) * scaleFactor;
      }
    }
    areaM2 = Math.max(0.001, (outerAreaMm2 - holesAreaMm2) / 1_000_000);
  } else if (part.kind === 'sloped') {
    const w = Math.max(1, part.width);
    const h = Math.max(1, part.height);
    const sTL = Math.max(0, Math.min(h - 1, part.slopeTopLeft ?? 0));
    const sTR = Math.max(0, Math.min(h - 1, part.slopeTopRight ?? 0));
    const sBL = Math.max(0, Math.min(h - 1, part.slopeBottomLeft ?? 0));
    const sBR = Math.max(0, Math.min(h - 1, part.slopeBottomRight ?? 0));
    const quad: [number, number][] = [
      [0, sBL],
      [w, sBR],
      [w, Math.max(sBR + 1, h - sTR)],
      [0, Math.max(sBL + 1, h - sTL)],
    ];
    areaM2 = Math.max(0.001, shoelaceAreaMm2(quad) / 1_000_000);
  } else {
    areaM2 = (grainLenMm * crossWidMm) / 1_000_000;
  }

  // Deduct internal / open-edge cutouts from net material area
  if (part.cutouts && part.cutouts.length > 0) {
    let cutoutAreaMm2 = 0;
    for (const c of part.cutouts) {
      if (c.shape === 'circle') {
        const r = Math.max(0, (c.diameterMm ?? c.widthMm) / 2);
        cutoutAreaMm2 += Math.PI * r * r;
      } else if (c.shape === 'oval') {
        cutoutAreaMm2 += Math.PI * Math.max(0, c.widthMm / 2) * Math.max(0, c.heightMm / 2);
      } else if (c.shape === 'arch') {
        const pts = getCutoutOutlinePointsMm(c, facePrimary, faceSecondary, 20);
        cutoutAreaMm2 += shoelaceAreaMm2(pts);
      } else {
        cutoutAreaMm2 += Math.max(0, c.widthMm) * Math.max(0, c.heightMm);
      }
    }
    areaM2 = Math.max(0.001, areaM2 - cutoutAreaMm2 / 1_000_000);
  }

  const edgeBandingLabel =
    tagsByThickness.size > 0
      ? Array.from(tagsByThickness.entries())
          .sort((a, b) => b[0] - a[0])
          .map(([tEdge, list]) => `${tEdge} mm (${list.join(', ')})`)
          .join(' · ')
      : 'Brak';

  return {
    partId: part.id,
    partName: part.name,
    materialId: normalizeMaterialId(part.materialId),
    grainLenMm,
    crossWidMm,
    thicknessMm,
    sawLenMm,
    sawWidMm,
    grainLocked,
    edgeBandingLabel,
    edgeFlags: {
      L1: l1,
      L2: l2,
      W1: w1,
      W2: w2,
      thicknessMm: ebThickness,
      L1ThicknessMm: l1Thick,
      L2ThicknessMm: l2Thick,
      W1ThicknessMm: w1Thick,
      W2ThicknessMm: w2Thick,
    },
    edgeBandingLinearM: Math.round((linearMm / 1000) * 100) / 100,
    areaM2,
    isIrregular: part.kind === 'custom' || part.kind === 'sloped',
  };
}

/**
 * Groups all ABS edge-banding rolls needed for wholesale ordering by:
 * Decor (materialId) × ABS Thickness (0.8 / 2.0 mm) × Tape Width (22 / 32 / 42 mm).
 */
export function summarizeEdgeBandingByDecor(
  parts: FurniturePart[],
  cutSpecs: Map<string, CarpentryCutSpec>,
  wastePct = 15
): EdgeBandingOrderLine[] {
  const safeWaste = Math.max(0, Math.min(40, wastePct));
  const buckets = new Map<
    string,
    {
      materialId: MaterialId;
      decorName: string;
      thicknessMm: 0.8 | 2;
      tapeWidthMm: 22 | 32 | 42;
      netLinearMm: number;
    }
  >();

  for (const part of parts) {
    if (isCatalogHardwarePart(part) || isLinearStockPart(part)) continue;
    const spec = cutSpecs.get(part.id);
    if (!spec || spec.edgeBandingLinearM <= 0) continue;
    const normMat = normalizeMaterialId(part.materialId);
    const meta = getMaterialMeta(normMat);
    const tapeWidthMm: 22 | 32 | 42 =
      spec.thicknessMm <= 19 ? 22 : spec.thicknessMm <= 28 ? 32 : 42;
    const ef = spec.edgeFlags;
    const edges: Array<{ thick: number; lenMm: number }> = [
      { thick: ef.L1ThicknessMm ?? (ef.L1 ? ef.thicknessMm : 0), lenMm: spec.grainLenMm },
      { thick: ef.L2ThicknessMm ?? (ef.L2 ? ef.thicknessMm : 0), lenMm: spec.grainLenMm },
      { thick: ef.W1ThicknessMm ?? (ef.W1 ? ef.thicknessMm : 0), lenMm: spec.crossWidMm },
      { thick: ef.W2ThicknessMm ?? (ef.W2 ? ef.thicknessMm : 0), lenMm: spec.crossWidMm },
    ];
    for (const e of edges) {
      if (e.thick <= 0 || e.lenMm <= 0) continue;
      const tNorm: 0.8 | 2 = e.thick >= 1.5 ? 2 : 0.8;
      const key = `${normMat}__${tNorm}__${tapeWidthMm}`;
      const existing = buckets.get(key) ?? {
        materialId: normMat,
        decorName: meta.name,
        thicknessMm: tNorm,
        tapeWidthMm,
        netLinearMm: 0,
      };
      existing.netLinearMm += e.lenMm;
      buckets.set(key, existing);
    }
  }

  return Array.from(buckets.entries())
    .map(([key, b]) => {
      const netLinearM = Math.round((b.netLinearMm / 1000) * 100) / 100;
      const orderLinearM = Math.round(netLinearM * (1 + safeWaste / 100) * 100) / 100;
      return {
        key,
        materialId: b.materialId,
        decorName: b.decorName,
        thicknessMm: b.thicknessMm,
        tapeWidthMm: b.tapeWidthMm,
        netLinearM,
        orderLinearM,
        wastePct: safeWaste,
      };
    })
    .sort((a, b) =>
      a.decorName.localeCompare(b.decorName, 'pl') ||
      b.thicknessMm - a.thicknessMm ||
      a.tapeWidthMm - b.tapeWidthMm
    );
}

interface FreeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface SheetBuilder {
  sheetWidthMm: number;
  sheetHeightMm: number;
  trimMm: number;
  freeRects: FreeRect[];
  placements: NestedPlacement[];
}

function createSheetBuilder(
  sheetWidthMm: number,
  sheetHeightMm: number,
  trimXMm: number,
  trimYMm: number = trimXMm
): SheetBuilder {
  const usableW = Math.max(100, sheetWidthMm - trimXMm * 2);
  const usableH = Math.max(100, sheetHeightMm - trimYMm * 2);
  return {
    sheetWidthMm,
    sheetHeightMm,
    trimMm: trimXMm,
    freeRects: [{ x: trimXMm, y: trimYMm, w: usableW, h: usableH }],
    placements: [],
  };
}

/**
 * Deterministic fast PRNG (Mulberry32) so multi-start Simulated Annealing layouts
 * are 100% reproducible across renders with zero visual flicker.
 */
function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 2D Guillotine placement (Best-Short-Side-Fit or Best-Area-Fit) with saw kerf allowance
 * and adaptive minimum remnant preservation.
 */
function tryPlaceOnSheet(
  sheet: SheetBuilder,
  wMm: number,
  hMm: number,
  allowRotation: boolean,
  kerfMm: number,
  splitRule: 'shorter_leftover' | 'longer_leftover' = 'shorter_leftover',
  fitRule: 'bssf' | 'baf' = 'bssf',
  minRemnantMm = 15
): { rectIndex: number; rotated: boolean; placeW: number; placeH: number } | null {
  let bestScore = Infinity;
  let bestSecondary = Infinity;
  let bestChoice: { rectIndex: number; rotated: boolean; placeW: number; placeH: number } | null =
    null;

  const orientations: Array<{ w: number; h: number; rotated: boolean }> = [
    { w: wMm, h: hMm, rotated: false },
  ];
  if (allowRotation && wMm !== hMm) {
    orientations.push({ w: hMm, h: wMm, rotated: true });
  }

  for (let i = 0; i < sheet.freeRects.length; i++) {
    const fr = sheet.freeRects[i];
    for (const ori of orientations) {
      if (ori.w <= fr.w && ori.h <= fr.h) {
        const leftoverH = fr.w - ori.w;
        const leftoverV = fr.h - ori.h;
        const shortSide = Math.min(leftoverH, leftoverV);
        const longSide = Math.max(leftoverH, leftoverV);
        const areaWaste = fr.w * fr.h - ori.w * ori.h;
        const primary = fitRule === 'baf' ? areaWaste : shortSide;
        const secondary = fitRule === 'baf' ? shortSide : longSide;
        if (
          primary < bestScore ||
          (primary === bestScore && secondary < bestSecondary)
        ) {
          bestScore = primary;
          bestSecondary = secondary;
          bestChoice = {
            rectIndex: i,
            rotated: ori.rotated,
            placeW: ori.w,
            placeH: ori.h,
          };
        }
      }
    }
  }

  if (!bestChoice) return null;

  // Guillotine split using Shorter or Longer Leftover Axis rule
  const fr = sheet.freeRects.splice(bestChoice.rectIndex, 1)[0];
  const rightW = fr.w - bestChoice.placeW - kerfMm;
  const bottomH = fr.h - bestChoice.placeH - kerfMm;
  const horizontalFirst =
    splitRule === 'shorter_leftover' ? rightW <= bottomH : rightW >= bottomH;

  if (horizontalFirst) {
    // Horizontal cut first (wider bottom strip)
    if (rightW >= minRemnantMm) {
      sheet.freeRects.push({
        x: fr.x + bestChoice.placeW + kerfMm,
        y: fr.y,
        w: rightW,
        h: bestChoice.placeH,
      });
    }
    if (bottomH >= minRemnantMm) {
      sheet.freeRects.push({
        x: fr.x,
        y: fr.y + bestChoice.placeH + kerfMm,
        w: fr.w,
        h: bottomH,
      });
    }
  } else {
    // Vertical cut first (taller right strip)
    if (bottomH >= minRemnantMm) {
      sheet.freeRects.push({
        x: fr.x,
        y: fr.y + bestChoice.placeH + kerfMm,
        w: bestChoice.placeW,
        h: bottomH,
      });
    }
    if (rightW >= minRemnantMm) {
      sheet.freeRects.push({
        x: fr.x + bestChoice.placeW + kerfMm,
        y: fr.y,
        w: rightW,
        h: fr.h,
      });
    }
  }

  return bestChoice;
}

/**
 * Runs real 2D guillotine sheet nesting grouped strictly by material + board thickness.
 * Prevents mixing e.g. 18 mm and 22 mm OSB or 3 mm HDF and 16 mm plywood onto the same sheet.
 */
export function nestMaterialSheets(
  parts: FurniturePart[],
  kerfMm = 4,
  trimMm = 10,
  offcuts: OffcutRemnant[] = [],
  preMilling08mm = false
): MaterialNestingResult[] {
  // Global 1-based part index matching CutListModal, PDF, DXF, and Board Labels
  const globalIndexByPartId = new Map<string, number>();
  const partById = new Map<string, FurniturePart>();
  let runningIdx = 0;
  for (const p of parts) {
    partById.set(p.id, p);
    if (isCatalogHardwarePart(p)) continue;
    runningIdx += 1;
    globalIndexByPartId.set(p.id, runningIdx);
  }

  const byGroup = new Map<
    string,
    { materialId: MaterialId; thicknessMm: number; specs: CarpentryCutSpec[] }
  >();

  for (const part of parts) {
    // Catalog hardware (Tandembox metal sides, Gola channels, adjustable legs, appliances, HDF H-profiles),
    // connectors, and 1D linear bars are excluded from flat 2D sheet nesting
    if (isCatalogHardwarePart(part) || isLinearStockPart(part)) {
      continue;
    }
    const spec = getCarpentryCutSpec(part, preMilling08mm);
    const normMat = normalizeMaterialId(part.materialId);
    const groupKey = `${normMat}__${spec.thicknessMm}`;
    const bucket = byGroup.get(groupKey) ?? {
      materialId: normMat,
      thicknessMm: spec.thicknessMm,
      specs: [],
    };
    bucket.specs.push(spec);
    byGroup.set(groupKey, bucket);
  }

  const results: MaterialNestingResult[] = [];

  for (const [groupKey, { materialId, thicknessMm, specs }] of byGroup.entries()) {
    const meta = getMaterialMeta(materialId);
    const sheetW = meta.sheetWidthMm;
    const sheetH = meta.sheetHeightMm;
    const grainLocked = isMaterialGrainDirectional(materialId);
    const allowRotation = !grainLocked;
    // Factory postformed countertops (600/920 mm standard depth) are only trimmed along length, never depth
    const isCountertopStock = meta.category === 'Blaty';
    const trimXMm = trimMm;
    const trimYMm = isCountertopStock ? 0 : trimMm;

    type ExtendedBuilder = SheetBuilder & {
      boardW: number;
      boardH: number;
      boardTrimMm: number;
      isOffcut?: boolean;
      offcutId?: string;
      offcutLabel?: string;
    };

    const usableW = Math.max(100, sheetW - trimXMm * 2);
    const usableH = Math.max(100, sheetH - trimYMm * 2);

    type PackItem = {
      spec: CarpentryCutSpec;
      labelIndex: number;
      packW: number;
      packH: number;
      grainMatchGroupId?: string;
      /** When defined, this PackItem is a contiguous grain-matched super-block stacked along Y (same X column) */
      members?: Array<{ spec: CarpentryCutSpec; labelIndex: number }>;
    };

    // Group continuous-grain drawer/door fronts (grainMatchGroupId) into contiguous super-strips
    const grainGroups = new Map<string, Array<{ spec: CarpentryCutSpec; labelIndex: number; order: number }>>();
    const standaloneItems: PackItem[] = [];
    specs.forEach((s, idx) => {
      const labelIndex = globalIndexByPartId.get(s.partId) ?? idx + 1;
      const srcPart = partById.get(s.partId);
      const gmId = srcPart?.grainMatchGroupId;
      if (gmId) {
        const list = grainGroups.get(gmId) ?? [];
        list.push({ spec: s, labelIndex, order: srcPart?.grainMatchOrder ?? idx });
        grainGroups.set(gmId, list);
      } else {
        standaloneItems.push({
          spec: s,
          labelIndex,
          packW: s.sawLenMm,
          packH: s.sawWidMm,
        });
      }
    });

    const indexedItems: PackItem[] = [...standaloneItems];
    for (const [gmId, members] of grainGroups.entries()) {
      members.sort((a, b) => a.order - b.order);
      if (members.length >= 2) {
        const superW = Math.max(...members.map((m) => m.spec.sawLenMm));
        const superH =
          members.reduce((sum, m) => sum + m.spec.sawWidMm, 0) + kerfMm * (members.length - 1);
        if (superW <= usableW && superH <= usableH) {
          indexedItems.push({
            spec: {
              ...members[0].spec,
              sawLenMm: superW,
              sawWidMm: superH,
            },
            labelIndex: members[0].labelIndex,
            packW: superW,
            packH: superH,
            grainMatchGroupId: gmId,
            members: members.map((m) => ({ spec: m.spec, labelIndex: m.labelIndex })),
          });
          continue;
        }
      }
      // Fallback if single item or exceeds full sheet height
      for (const m of members) {
        indexedItems.push({
          spec: m.spec,
          labelIndex: m.labelIndex,
          packW: m.spec.sawLenMm,
          packH: m.spec.sawWidMm,
          grainMatchGroupId: gmId,
        });
      }
    }

    // Pre-populate matching workshop offcuts (sorted smallest-area first so smaller scraps are consumed before large ones)
    const matchingOffcuts = offcuts
      .filter(
        (o) =>
          o.materialId === materialId &&
          Math.abs(o.thicknessMm - thicknessMm) <= 0.5 &&
          o.lengthMm >= 120 &&
          o.widthMm >= 80 &&
          o.quantity > 0
      )
      .sort((a, b) => a.lengthMm * a.widthMm - b.lengthMm * b.widthMm);

    // Adaptive remnant threshold: never discard a strip that could still hold the narrowest piece!
    const minPieceDim = indexedItems.reduce(
      (m, it) => Math.min(m, it.packW, it.packH),
      Infinity
    );
    const adaptiveMinRemnantMm = Number.isFinite(minPieceDim)
      ? Math.max(8, Math.min(15, minPieceDim - 1))
      : 15;

    const pushPlacementForItem = (
      builder: ExtendedBuilder,
      item: PackItem,
      baseX: number,
      baseY: number,
      placeW: number,
      placeH: number,
      rotated: boolean,
      oversized = false
    ) => {
      if (item.members && item.members.length >= 2) {
        if (!rotated) {
          let cy = baseY;
          for (const m of item.members) {
            builder.placements.push({
              partId: m.spec.partId,
              partName: m.spec.partName,
              labelIndex: m.labelIndex,
              xMm: baseX,
              yMm: Math.round(cy * 10) / 10,
              wMm: m.spec.sawLenMm,
              hMm: m.spec.sawWidMm,
              rotated: false,
              oversized,
              grainLocked,
              grainMatchGroupId: item.grainMatchGroupId,
            });
            cy += m.spec.sawWidMm + kerfMm;
          }
        } else {
          let cx = baseX;
          for (const m of item.members) {
            builder.placements.push({
              partId: m.spec.partId,
              partName: m.spec.partName,
              labelIndex: m.labelIndex,
              xMm: Math.round(cx * 10) / 10,
              yMm: baseY,
              wMm: m.spec.sawWidMm,
              hMm: m.spec.sawLenMm,
              rotated: true,
              oversized,
              grainLocked,
              grainMatchGroupId: item.grainMatchGroupId,
            });
            cx += m.spec.sawWidMm + kerfMm;
          }
        }
      } else {
        builder.placements.push({
          partId: item.spec.partId,
          partName: item.spec.partName,
          labelIndex: item.labelIndex,
          xMm: baseX,
          yMm: baseY,
          wMm: placeW,
          hMm: placeH,
          rotated,
          oversized,
          grainLocked,
          grainMatchGroupId: item.grainMatchGroupId,
        });
      }
    };

    const runPackingStrategy = (
      ordered: typeof indexedItems,
      splitRule: 'shorter_leftover' | 'longer_leftover',
      fitRule: 'bssf' | 'baf' = 'bssf'
    ): ExtendedBuilder[] => {
      const builders: ExtendedBuilder[] = [];
      for (const off of matchingOffcuts) {
        const offTrim = isCountertopStock ? 0 : Math.min(4, trimMm);
        for (let q = 0; q < off.quantity; q++) {
          const b = createSheetBuilder(off.lengthMm, off.widthMm, offTrim, offTrim) as ExtendedBuilder;
          b.boardW = off.lengthMm;
          b.boardH = off.widthMm;
          b.boardTrimMm = offTrim;
          b.isOffcut = true;
          b.offcutId = off.id;
          b.offcutLabel =
            off.label || `Odpad ${off.lengthMm}×${off.widthMm}${off.quantity > 1 ? ` #${q + 1}` : ''}`;
          builders.push(b);
        }
      }

      for (const item of ordered) {
        const w = item.packW;
        const h = item.packH;
        const itemAllowRot = allowRotation && !item.members;

        let placed = false;
        for (const builder of builders) {
          const frBefore = [...builder.freeRects];
          const hit = tryPlaceOnSheet(
            builder,
            w,
            h,
            itemAllowRot,
            kerfMm,
            splitRule,
            fitRule,
            adaptiveMinRemnantMm
          );
          if (hit) {
            const placedRect = frBefore[hit.rectIndex];
            pushPlacementForItem(
              builder,
              item,
              placedRect.x,
              placedRect.y,
              hit.placeW,
              hit.placeH,
              hit.rotated,
              false
            );
            placed = true;
            break;
          }
        }

        if (!placed) {
          const fresh = createSheetBuilder(sheetW, sheetH, trimXMm, trimYMm) as ExtendedBuilder;
          fresh.boardW = sheetW;
          fresh.boardH = sheetH;
          fresh.boardTrimMm = trimMm;
          const frBefore = [...fresh.freeRects];
          const hit = tryPlaceOnSheet(
            fresh,
            w,
            h,
            itemAllowRot,
            kerfMm,
            splitRule,
            fitRule,
            adaptiveMinRemnantMm
          );
          if (hit) {
            const placedRect = frBefore[hit.rectIndex];
            pushPlacementForItem(
              fresh,
              item,
              placedRect.x,
              placedRect.y,
              hit.placeW,
              hit.placeH,
              hit.rotated,
              false
            );
          } else {
            // Oversized piece larger than standard sheet — place flagged on its own sheet
            pushPlacementForItem(
              fresh,
              item,
              trimXMm,
              trimYMm,
              Math.min(w, usableW),
              Math.min(h, usableH),
              false,
              true
            );
          }
          builders.push(fresh);
        }
      }

      return builders.filter((b) => b.placements.length > 0);
    };

    // Multi-heuristic portfolio: compare 4 sort criteria x 2 guillotine split axes x 2 fit scorers (16 starts)
    const orderings: Array<typeof indexedItems> = [
      [...indexedItems].sort((a, b) => {
        const maxA = Math.max(a.spec.sawLenMm, a.spec.sawWidMm);
        const maxB = Math.max(b.spec.sawLenMm, b.spec.sawWidMm);
        if (maxB !== maxA) return maxB - maxA;
        return b.spec.sawLenMm * b.spec.sawWidMm - a.spec.sawLenMm * a.spec.sawWidMm;
      }),
      [...indexedItems].sort((a, b) => {
        const areaDiff = b.spec.sawLenMm * b.spec.sawWidMm - a.spec.sawLenMm * a.spec.sawWidMm;
        if (areaDiff !== 0) return areaDiff;
        return Math.max(b.spec.sawLenMm, b.spec.sawWidMm) - Math.max(a.spec.sawLenMm, a.spec.sawWidMm);
      }),
      [...indexedItems].sort((a, b) => {
        const perimDiff =
          b.spec.sawLenMm + b.spec.sawWidMm - (a.spec.sawLenMm + a.spec.sawWidMm);
        if (perimDiff !== 0) return perimDiff;
        return b.spec.sawLenMm * b.spec.sawWidMm - a.spec.sawLenMm * a.spec.sawWidMm;
      }),
      [...indexedItems].sort((a, b) => {
        const minA = Math.min(a.spec.sawLenMm, a.spec.sawWidMm);
        const minB = Math.min(b.spec.sawLenMm, b.spec.sawWidMm);
        if (minB !== minA) return minB - minA;
        return b.spec.sawLenMm * b.spec.sawWidMm - a.spec.sawLenMm * a.spec.sawWidMm;
      }),
    ];

    const splitRules: Array<'shorter_leftover' | 'longer_leftover'> = [
      'shorter_leftover',
      'longer_leftover',
    ];
    const fitRules: Array<'bssf' | 'baf'> = ['bssf', 'baf'];

    const scoreLayout = (cand: ExtendedBuilder[]) => {
      const freshCnt = cand.filter((b) => !b.isOffcut).length;
      const totArea = cand.reduce((sum, b) => sum + b.boardW * b.boardH, 0);
      const lastFresh = [...cand].reverse().find((b) => !b.isOffcut);
      // Prefer layouts that leave the final fresh sheet as empty as possible (maximizes reusable offcut remnant!)
      const lastOcc = lastFresh
        ? lastFresh.placements.reduce((s, p) => s + p.wMm * p.hMm, 0)
        : 0;
      const usableSheetArea = Math.max(1, usableW * usableH);
      return {
        freshCnt,
        totArea,
        lastOcc,
        energy: freshCnt * 1000 + (totArea / usableSheetArea) * 10 + lastOcc / usableSheetArea,
      };
    };

    let activeBuilders: ExtendedBuilder[] = [];
    let bestOrder = orderings[0];
    let bestSplit: 'shorter_leftover' | 'longer_leftover' = 'shorter_leftover';
    let bestFit: 'bssf' | 'baf' = 'bssf';
    let bestScore = {
      freshCnt: Infinity,
      totArea: Infinity,
      lastOcc: Infinity,
      energy: Infinity,
    };

    const isScoreBetter = (
      a: ReturnType<typeof scoreLayout>,
      b: ReturnType<typeof scoreLayout>
    ) =>
      a.freshCnt < b.freshCnt ||
      (a.freshCnt === b.freshCnt && a.totArea < b.totArea - 1) ||
      (a.freshCnt === b.freshCnt &&
        Math.abs(a.totArea - b.totArea) <= 1 &&
        a.lastOcc < b.lastOcc);

    for (const ordered of orderings) {
      for (const splitRule of splitRules) {
        for (const fitRule of fitRules) {
          const cand = runPackingStrategy(ordered, splitRule, fitRule);
          const sc = scoreLayout(cand);
          if (isScoreBetter(sc, bestScore)) {
            bestScore = sc;
            activeBuilders = cand;
            bestOrder = ordered;
            bestSplit = splitRule;
            bestFit = fitRule;
          }
        }
      }
    }

    // Deterministic Simulated Annealing metaheuristic over part orderings & guillotine rules
    // (explores non-monotonic orderings to eliminate wasted sheets & maximize final remnant area)
    const totalNeededArea = indexedItems.reduce(
      (s, it) => s + it.spec.sawLenMm * it.spec.sawWidMm,
      0
    );
    const areaLowerBoundSheets = Math.max(1, Math.ceil(totalNeededArea / Math.max(1, usableW * usableH)));
    if (indexedItems.length >= 4 && indexedItems.length <= 120) {
      let seed = 2166136261;
      for (const it of indexedItems) {
        seed = Math.imul(seed ^ it.spec.sawLenMm, 16777619);
        seed = Math.imul(seed ^ it.spec.sawWidMm, 16777619);
      }
      const rand = createSeededRng(seed);
      const saIterations = bestScore.freshCnt > areaLowerBoundSheets ? 90 : 35;

      let curOrder = [...bestOrder];
      let curSplit = bestSplit;
      let curFit = bestFit;
      let curEnergy = bestScore.energy;
      let temp = 12.0;

      for (let step = 0; step < saIterations; step++) {
        const nextOrder = [...curOrder];
        let nextSplit = curSplit;
        let nextFit = curFit;
        const moveRoll = rand();

        if (moveRoll < 0.55) {
          // Swap two distinct parts
          const i = Math.floor(rand() * nextOrder.length);
          const j = Math.floor(rand() * nextOrder.length);
          if (i !== j) {
            const tmp = nextOrder[i];
            nextOrder[i] = nextOrder[j];
            nextOrder[j] = tmp;
          }
        } else if (moveRoll < 0.85) {
          // Relocate a part to a new rank
          const from = Math.floor(rand() * nextOrder.length);
          const to = Math.floor(rand() * nextOrder.length);
          if (from !== to) {
            const [moved] = nextOrder.splice(from, 1);
            nextOrder.splice(to, 0, moved);
          }
        } else if (moveRoll < 0.93) {
          nextSplit = nextSplit === 'shorter_leftover' ? 'longer_leftover' : 'shorter_leftover';
        } else {
          nextFit = nextFit === 'bssf' ? 'baf' : 'bssf';
        }

        const cand = runPackingStrategy(nextOrder, nextSplit, nextFit);
        const sc = scoreLayout(cand);
        const deltaE = sc.energy - curEnergy;

        if (deltaE < 0 || rand() < Math.exp(-deltaE / Math.max(0.05, temp))) {
          curOrder = nextOrder;
          curSplit = nextSplit;
          curFit = nextFit;
          curEnergy = sc.energy;
          if (isScoreBetter(sc, bestScore)) {
            bestScore = sc;
            activeBuilders = cand;
          }
        }
        temp *= 0.94;
      }
    }

    const singleSheetAreaM2 = (sheetW * sheetH) / 1_000_000;
    const sheets: NestedSheet[] = activeBuilders.map((b, idx) => {
      const boardAreaM2 = (b.boardW * b.boardH) / 1_000_000;
      const usedM2 = b.placements.reduce(
        (sum, p) => sum + (p.wMm * p.hMm) / 1_000_000,
        0
      );
      const wastePercent =
        boardAreaM2 > 0
          ? Math.max(0, Math.min(99, Math.round((1 - usedM2 / boardAreaM2) * 100)))
          : 0;
      return {
        sheetIndex: idx + 1,
        sheetWidthMm: b.boardW,
        sheetHeightMm: b.boardH,
        trimMm: b.boardTrimMm,
        placements: b.placements,
        usedAreaM2: Math.round(usedM2 * 100) / 100,
        wastePercent,
        isOffcut: b.isOffcut,
        offcutId: b.offcutId,
        offcutLabel: b.offcutLabel,
      };
    });

    const freshSheetsCount = sheets.filter((s) => !s.isOffcut).length;
    const usedOffcutsCount = sheets.filter((s) => s.isOffcut).length;
    const offcutUsedAreaM2 = sheets
      .filter((s) => s.isOffcut)
      .reduce((sum, s) => sum + s.usedAreaM2, 0);

    const totalBoardAreaM2 = specs.reduce((sum, s) => sum + s.areaM2, 0);
    const totalSheetAreaM2 = sheets.reduce(
      (sum, s) => sum + (s.sheetWidthMm * s.sheetHeightMm) / 1_000_000,
      0
    );
    const freshSheetAreaM2 = freshSheetsCount * singleSheetAreaM2;
    const totalWastePercent =
      totalSheetAreaM2 > 0
        ? Math.max(
            0,
            Math.min(99, Math.round((1 - totalBoardAreaM2 / totalSheetAreaM2) * 100))
          )
        : 0;

    // Estimate savings vs cutting without offcuts (fresh sheets needed if no offcuts were used, or value of reused area)
    const savedOffcutCostPln =
      usedOffcutsCount > 0 ? Math.round(offcutUsedAreaM2 * meta.pricePerM2Pln) : 0;

    results.push({
      groupKey,
      materialId,
      thicknessMm,
      sheetWidthMm: sheetW,
      sheetHeightMm: sheetH,
      kerfMm,
      trimMm,
      grainLocked,
      totalParts: specs.length,
      totalSheets: sheets.length,
      freshSheetsCount,
      usedOffcutsCount,
      savedOffcutCostPln,
      totalBoardAreaM2: Math.round(totalBoardAreaM2 * 100) / 100,
      totalSheetAreaM2: Math.round(totalSheetAreaM2 * 100) / 100,
      wastePercent: totalWastePercent,
      estimatedCostPln: Math.round(freshSheetAreaM2 * meta.pricePerM2Pln),
      sheets,
    });
  }

  return results;
}

/**
 * Exact 1D Cutting-Stock Branch-and-Bound solver with Martello–Toth duplicate-bin
 * symmetry breaking and exact continuous lower bound:
 *   L0 = ceil( sum(l_i + kerf) / (usableLen + kerf) )
 * Outperforms Best-Fit-Decreasing (11/9 OPT worst case) and proves global optimality
 * in milliseconds for typical carpentry/steel bar lists (<= 80 pieces).
 */
export function solveExact1DCuttingStock(
  lengthsMm: number[],
  usableLenMm: number,
  kerfMm: number,
  maxNodes = 30_000
): { bins: number[][]; lowerBound: number; optimal: boolean } {
  const n = lengthsMm.length;
  if (n === 0) return { bins: [], lowerBound: 0, optimal: true };

  // Sort piece indices descending by length
  const order = lengthsMm
    .map((len, idx) => ({ len, idx }))
    .sort((a, b) => b.len - a.len);

  const capWithKerf = usableLenMm + kerfMm;
  const itemWeights = order.map((o) => o.len + kerfMm);

  // Suffix sums for fast O(1) dynamic lower-bound pruning
  const suffixSum = new Array<number>(n + 1).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    suffixSum[i] = suffixSum[i + 1] + itemWeights[i];
  }
  const lowerBound = Math.max(1, Math.ceil(suffixSum[0] / capWithKerf));

  // Initial BFD upper bound (guaranteed valid starting solution)
  const bfdRem: number[] = [];
  const bfdBins: number[][] = [];
  for (let i = 0; i < n; i++) {
    const w = itemWeights[i];
    let bestIdx = -1;
    let bestLeft = Infinity;
    for (let b = 0; b < bfdRem.length; b++) {
      if (w <= bfdRem[b] && bfdRem[b] - w < bestLeft) {
        bestLeft = bfdRem[b] - w;
        bestIdx = b;
      }
    }
    if (bestIdx >= 0) {
      bfdRem[bestIdx] -= w;
      bfdBins[bestIdx].push(order[i].idx);
    } else {
      bfdRem.push(capWithKerf - w);
      bfdBins.push([order[i].idx]);
    }
  }

  let bestBins: number[][] = bfdBins;
  let bestCount = bfdBins.length;
  if (bestCount <= lowerBound || n > 80) {
    return { bins: bestBins, lowerBound, optimal: bestCount <= lowerBound };
  }

  let nodesVisited = 0;
  let solvedOptimal = false;
  const curRem: number[] = [];
  const curBins: number[][] = [];

  const dfs = (itemPos: number, totalFree: number) => {
    if (solvedOptimal || nodesVisited >= maxNodes) return;
    nodesVisited++;

    if (itemPos === n) {
      if (curBins.length < bestCount) {
        bestCount = curBins.length;
        bestBins = curBins.map((b) => [...b]);
        if (bestCount <= lowerBound) {
          solvedOptimal = true;
        }
      }
      return;
    }

    // Dynamic continuous lower-bound prune
    const remNeed = suffixSum[itemPos];
    const extraNeeded = Math.max(0, remNeed - totalFree);
    const minPossibleBins = curBins.length + Math.ceil(extraNeeded / capWithKerf);
    if (minPossibleBins >= bestCount) return;

    const w = itemWeights[itemPos];
    const origIdx = order[itemPos].idx;

    // Try placing into existing open bins with Martello–Toth duplicate-capacity symmetry breaking
    const triedRem = new Set<number>();
    for (let b = 0; b < curBins.length; b++) {
      const rem = curRem[b];
      if (w <= rem && !triedRem.has(rem)) {
        triedRem.add(rem);
        curRem[b] = rem - w;
        curBins[b].push(origIdx);
        dfs(itemPos + 1, totalFree - w);
        curBins[b].pop();
        curRem[b] = rem;
        if (solvedOptimal || nodesVisited >= maxNodes) return;
      }
    }

    // Open a new bin only if it can still beat bestCount
    if (curBins.length + 1 < bestCount) {
      curRem.push(capWithKerf - w);
      curBins.push([origIdx]);
      dfs(itemPos + 1, totalFree + (capWithKerf - w));
      curBins.pop();
      curRem.pop();
    }
  };

  dfs(0, 0);

  return {
    bins: bestBins,
    lowerBound,
    optimal: solvedOptimal || nodesVisited < maxNodes,
  };
}

/**
 * 1D Linear Bar Cutting Optimization (Exact Branch-and-Bound + Best-Fit-Decreasing + Bevel Nesting)
 * for steel profiles, aluminum tracks, and wooden beams (`kind === 'profile'`).
 * Groups by material + cross-section (e.g. 40×40 mm) onto standard stock lengths (3/4/5/6 m).
 */
export function nestLinearProfiles(
  parts: FurniturePart[],
  kerfMm = 3,
  endTrimMm = 20,
  stockLengthOverrideMm?: number
): MaterialLinearResult[] {
  const globalIndexByPartId = new Map<string, number>();
  let runningIdx = 0;
  for (const p of parts) {
    if (isCatalogHardwarePart(p)) continue;
    runningIdx += 1;
    globalIndexByPartId.set(p.id, runningIdx);
  }

  const groups = new Map<
    string,
    {
      materialId: MaterialId;
      secW: number;
      secD: number;
      items: Array<{
        partId: string;
        partName: string;
        lengthMm: number;
        labelIndex: number;
        beamCutStartDeg?: number;
        beamCutEndDeg?: number;
      }>;
    }
  >();

  for (const p of parts) {
    if (!isLinearStockPart(p)) continue;
    const normMat = normalizeMaterialId(p.materialId);
    const dims = [Math.round(p.width), Math.round(p.height), Math.round(p.depth)].sort(
      (a, b) => a - b
    );
    const secW = dims[0];
    const secD = dims[1];
    const lengthMm = dims[2];
    const key = `${normMat}__${secW}x${secD}`;
    const bucket = groups.get(key) ?? {
      materialId: normMat,
      secW,
      secD,
      items: [],
    };
    bucket.items.push({
      partId: p.id,
      partName: p.name,
      lengthMm,
      labelIndex: globalIndexByPartId.get(p.id) ?? bucket.items.length + 1,
      beamCutStartDeg: p.beamCutStartDeg,
      beamCutEndDeg: p.beamCutEndDeg,
    });
    groups.set(key, bucket);
  }

  const results: MaterialLinearResult[] = [];

  for (const [groupKey, g] of groups.entries()) {
    const meta = getMaterialMeta(g.materialId);
    const isSteel =
      g.materialId === 'steel_black' ||
      g.materialId === 'steel_galv' ||
      meta.category === 'Stal i szkło';

    // Select optimal commercial stock bar length (3/4/5/6 m for structural timber C24/KVH, 6 m for steel)
    const longestPieceMm = g.items.reduce((m, it) => Math.max(m, it.lengthMm), 0);
    let stockLengthMm: number;
    if (stockLengthOverrideMm && stockLengthOverrideMm >= 1000) {
      stockLengthMm = stockLengthOverrideMm;
    } else if (meta.commercialBarLengthsMm && meta.commercialBarLengthsMm.length > 0) {
      const sortedLengths = [...meta.commercialBarLengthsMm].sort((a, b) => a - b);
      const fitting = sortedLengths.find((L) => L - endTrimMm * 2 >= longestPieceMm);
      // Prefer at least 4000 mm for multi-piece structural timber so waste is minimized
      const defaultMin = meta.barLengthMm ?? 4000;
      stockLengthMm = fitting
        ? Math.max(fitting, longestPieceMm > 2600 ? Math.min(defaultMin, sortedLengths[sortedLengths.length - 1]) : fitting)
        : sortedLengths[sortedLengths.length - 1];
    } else {
      stockLengthMm = meta.barLengthMm ?? (isSteel ? 6000 : 4000);
    }

    // Volume-based timber pricing (PLN/m³ * section_m²) so 140×140 posts cost proportionally more than 40×60 battens
    const sectionAreaM2 = (g.secW / 1000) * (g.secD / 1000);
    const pricePerM3Pln = !isSteel ? meta.pricePerM3Pln : undefined;
    const pricePerLinearMPln =
      pricePerM3Pln && pricePerM3Pln > 0
        ? Math.max(4, Math.round(sectionAreaM2 * pricePerM3Pln * 100) / 100)
        : meta.pricePerLinearMPln ?? (isSteel ? 30 : Math.max(12, Math.round(meta.pricePerM2Pln * 0.25)));

    const usableLen = Math.max(200, stockLengthMm - endTrimMm * 2);

    const computeBevelOverlapMm = (
      prevEndDeg: number | undefined,
      nextStartDeg: number | undefined,
      pieceLenMm: number
    ): number => {
      const a1 = Math.abs(prevEndDeg ?? 0);
      const a2 = Math.abs(nextStartDeg ?? 0);
      if (a1 < 8 || a2 < 8) return 0;
      // Complementary/matching bevel angles (within 4°) allow flipping the next beam to nest triangles head-to-tail
      if (Math.abs(a1 - a2) > 4) return 0;
      const rad = (Math.min(60, (a1 + a2) / 2) * Math.PI) / 180;
      const triangleOverlap = Math.round(g.secD * Math.tan(rad) * 0.85);
      return Math.max(0, Math.min(triangleOverlap, Math.round(pieceLenMm * 0.25)));
    };

    // 1. Run BFD with bevel-nesting (handles bevel overlaps & oversized pieces seamlessly)
    const sorted = [...g.items].sort((a, b) => b.lengthMm - a.lengthMm);
    const bfdBars: Array<{
      cursorMm: number;
      remainingMm: number;
      cuts: LinearCutPlacement[];
    }> = [];

    for (const piece of sorted) {
      const needMm = piece.lengthMm;
      let bestBarIdx = -1;
      let bestLeftover = Infinity;
      let bestBevelSaved = 0;

      for (let i = 0; i < bfdBars.length; i++) {
        const bar = bfdBars[i];
        const extraKerf = bar.cuts.length > 0 ? kerfMm : 0;
        const prevCut = bar.cuts.length > 0 ? bar.cuts[bar.cuts.length - 1] : undefined;
        const bevelSaved = prevCut
          ? computeBevelOverlapMm(prevCut.beamCutEndDeg, piece.beamCutStartDeg, needMm)
          : 0;
        const required = Math.max(10, needMm + extraKerf - bevelSaved);
        if (required <= bar.remainingMm) {
          const leftover = bar.remainingMm - required;
          if (leftover < bestLeftover) {
            bestLeftover = leftover;
            bestBarIdx = i;
            bestBevelSaved = bevelSaved;
          }
        }
      }

      if (bestBarIdx >= 0) {
        const bar = bfdBars[bestBarIdx];
        const advanceKerf = bar.cuts.length > 0 ? kerfMm : 0;
        const startMm = Math.max(endTrimMm, bar.cursorMm + advanceKerf - bestBevelSaved);
        bar.cuts.push({
          partId: piece.partId,
          partName: piece.partName,
          labelIndex: piece.labelIndex,
          startMm,
          lengthMm: needMm,
          beamCutStartDeg: piece.beamCutStartDeg,
          beamCutEndDeg: piece.beamCutEndDeg,
          bevelSavedMm: bestBevelSaved > 0 ? bestBevelSaved : undefined,
        });
        bar.cursorMm = startMm + needMm;
        bar.remainingMm = Math.max(0, stockLengthMm - endTrimMm - bar.cursorMm);
      } else {
        const oversized = needMm > usableLen;
        bfdBars.push({
          cursorMm: endTrimMm + Math.min(needMm, usableLen),
          remainingMm: Math.max(0, usableLen - needMm),
          cuts: [
            {
              partId: piece.partId,
              partName: piece.partName,
              labelIndex: piece.labelIndex,
              startMm: endTrimMm,
              lengthMm: needMm,
              oversized,
              beamCutStartDeg: piece.beamCutStartDeg,
              beamCutEndDeg: piece.beamCutEndDeg,
              spliceNote: oversized
                ? `Długość ${needMm} mm > sztanga ${stockLengthMm} mm: połącz na nakładkę skośną nad podporą lub zamów dłużycę KVH/BSH.`
                : undefined,
            },
          ],
        });
      }
    }

    // 2. Run Exact Branch-and-Bound Cutting Stock on all fitting pieces and adopt if it saves bars!
    const fittingItems = sorted.filter((it) => it.lengthMm <= usableLen);
    const oversizedItems = sorted.filter((it) => it.lengthMm > usableLen);
    let openBars = bfdBars;

    if (fittingItems.length >= 2 && fittingItems.length <= 80) {
      const exactSol = solveExact1DCuttingStock(
        fittingItems.map((it) => it.lengthMm),
        usableLen,
        kerfMm
      );
      const exactTotalBars = exactSol.bins.length + oversizedItems.length;
      if (exactTotalBars < bfdBars.length) {
        const rebuilt: typeof bfdBars = [];
        for (const binIdxs of exactSol.bins) {
          let cursorMm = endTrimMm;
          const cuts: LinearCutPlacement[] = [];
          for (const idx of binIdxs) {
            const piece = fittingItems[idx];
            const prevCut = cuts.length > 0 ? cuts[cuts.length - 1] : undefined;
            const bevelSaved = prevCut
              ? computeBevelOverlapMm(prevCut.beamCutEndDeg, piece.beamCutStartDeg, piece.lengthMm)
              : 0;
            const advanceKerf = cuts.length > 0 ? kerfMm : 0;
            const startMm = Math.max(endTrimMm, cursorMm + advanceKerf - bevelSaved);
            cuts.push({
              partId: piece.partId,
              partName: piece.partName,
              labelIndex: piece.labelIndex,
              startMm,
              lengthMm: piece.lengthMm,
              beamCutStartDeg: piece.beamCutStartDeg,
              beamCutEndDeg: piece.beamCutEndDeg,
              bevelSavedMm: bevelSaved > 0 ? bevelSaved : undefined,
            });
            cursorMm = startMm + piece.lengthMm;
          }
          rebuilt.push({
            cursorMm,
            remainingMm: Math.max(0, stockLengthMm - endTrimMm - cursorMm),
            cuts,
          });
        }
        for (const piece of oversizedItems) {
          rebuilt.push({
            cursorMm: endTrimMm + usableLen,
            remainingMm: 0,
            cuts: [
              {
                partId: piece.partId,
                partName: piece.partName,
                labelIndex: piece.labelIndex,
                startMm: endTrimMm,
                lengthMm: piece.lengthMm,
                oversized: true,
                beamCutStartDeg: piece.beamCutStartDeg,
                beamCutEndDeg: piece.beamCutEndDeg,
                spliceNote: `Długość ${piece.lengthMm} mm > sztanga ${stockLengthMm} mm: połącz na nakładkę skośną nad podporą lub zamów dłużycę KVH/BSH.`,
              },
            ],
          });
        }
        openBars = rebuilt;
      }
    }

    const bars: LinearStockBar[] = openBars.map((b, idx) => {
      const usedMm = b.cuts.reduce((s, c) => s + c.lengthMm, 0);
      const wasteMm = Math.max(0, stockLengthMm - usedMm);
      const wastePercent = Math.max(
        0,
        Math.min(99, Math.round((wasteMm / stockLengthMm) * 100))
      );
      return {
        barIndex: idx + 1,
        stockLengthMm,
        usedMm,
        wasteMm,
        wastePercent,
        cuts: b.cuts,
      };
    });

    const totalCutMm = g.items.reduce((s, it) => s + it.lengthMm, 0);
    const totalStockMm = bars.length * stockLengthMm;
    const totalWastePercent =
      totalStockMm > 0
        ? Math.max(0, Math.min(99, Math.round(((totalStockMm - totalCutMm) / totalStockMm) * 100)))
        : 0;
    const totalStockLengthM = Math.round((totalStockMm / 1000) * 100) / 100;
    const totalStockVolumeM3 = Math.round(totalStockLengthM * sectionAreaM2 * 1000) / 1000;

    results.push({
      groupKey,
      materialId: g.materialId,
      profileSectionLabel: `${g.secW}×${g.secD} mm`,
      sectionWidthMm: g.secW,
      sectionDepthMm: g.secD,
      stockLengthMm,
      kerfMm,
      totalParts: g.items.length,
      totalBars: bars.length,
      totalCutLengthM: Math.round((totalCutMm / 1000) * 100) / 100,
      totalStockLengthM,
      totalStockVolumeM3,
      pricePerM3Pln,
      wastePercent: totalWastePercent,
      pricePerLinearMPln,
      estimatedCostPln: Math.round(totalStockLengthM * pricePerLinearMPln),
      bars,
    });
  }

  return results;
}
