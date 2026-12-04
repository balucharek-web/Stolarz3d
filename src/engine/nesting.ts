import {
  getMaterialMeta,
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
  /** Saw cut dimension along grain after 2mm ABS deduction (mm) */
  sawLenMm: number;
  /** Saw cut dimension across grain after 2mm ABS deduction (mm) */
  sawWidMm: number;
  /** True if material has directional wood grain (cannot freely rotate 90 deg on sheet) */
  grainLocked: boolean;
  /** Human-readable edge banding summary e.g. "2 mm (L1, S1)" or "Brak" */
  edgeBandingLabel: string;
  /** Total linear meters of edge banding for this part */
  edgeBandingLinearM: number;
  /** Net surface area in m2 */
  areaM2: number;
  /** True if custom 2D shape or sloped panel (needs bounding box on saw + angle cuts) */
  isIrregular: boolean;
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
  wastePercent: number;
  pricePerLinearMPln: number;
  estimatedCostPln: number;
  bars: LinearStockBar[];
}

const DIRECTIONAL_GRAIN_MATERIALS = new Set<MaterialId>(['oak_craft', 'walnut']);

const LINEAR_TIMBER_MATERIALS = new Set<MaterialId>([
  'pine_wood',
  'spruce_c24',
  'larch_wood',
  'steel_black',
  'steel_galv',
]);

export function isMaterialGrainDirectional(materialId: MaterialId): boolean {
  if (DIRECTIONAL_GRAIN_MATERIALS.has(materialId)) return true;
  return Boolean(getMaterialMeta(materialId).grainDirectional);
}

/**
 * Classifies whether a part should be optimized on 1D linear stock bars (kantówki, łaty,
 * deski elewacyjne, profile stalowe) rather than 2D sheet panels.
 */
export function isLinearStockPart(part: FurniturePart): boolean {
  if (part.kind === 'appliance' || part.hardwareTag === 'timber_connector') return false;
  if (part.stockMode === 'linear') return true;
  if (part.stockMode === 'sheet') return false;
  if (part.kind === 'profile') return true;
  if (part.kind === 'custom' || part.kind === 'sloped' || part.kind === 'door' || part.kind === 'countertop') {
    return false;
  }
  const dims = [Math.round(part.width), Math.round(part.height), Math.round(part.depth)].sort(
    (a, b) => a - b
  );
  // Elongated timber beams, battens, slats, or narrow planks (section <= 150 mm, length >= 2.2x width)
  if (LINEAR_TIMBER_MATERIALS.has(part.materialId) && dims[1] <= 150 && dims[2] >= dims[1] * 2.2) {
    return true;
  }
  // Square/near-square structural timber posts of any material (e.g. 40x40, 60x60, 100x100)
  if (dims[0] >= 28 && dims[1] <= 140 && dims[1] / Math.max(1, dims[0]) <= 1.8 && dims[2] >= dims[1] * 2) {
    return true;
  }
  return false;
}

/**
 * Computes true carpentry cut specification preserving wood grain orientation
 * and deducting 2 mm per edge when 2 mm ABS edge banding is enabled.
 */
export function getCarpentryCutSpec(part: FurniturePart): CarpentryCutSpec {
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

  // Edge banding calculations
  const eb = part.edgeBanding;
  const ebThickness = eb?.thicknessMm ?? 0;
  const tags: string[] = [];
  let linearMm = 0;
  let deductGrainMm = 0;
  let deductCrossMm = 0;

  if (eb && ebThickness > 0) {
    // L1 (top) & L2 (bottom) run along grainLenMm -> they reduce crossWidMm when >=0.8mm ABS is pre-milled
    // S1 (left) & S2 (right) run along crossWidMm -> they reduce grainLenMm when >=0.8mm ABS is pre-milled
    const deductPerEdge = ebThickness >= 0.8 ? Math.round(ebThickness * 2) / 2 : 0;
    if (eb.top) {
      tags.push('L1');
      linearMm += grainLenMm;
      deductCrossMm += deductPerEdge;
    }
    if (eb.bottom) {
      tags.push('L2');
      linearMm += grainLenMm;
      deductCrossMm += deductPerEdge;
    }
    if (eb.left) {
      tags.push('S1');
      linearMm += crossWidMm;
      deductGrainMm += deductPerEdge;
    }
    if (eb.right) {
      tags.push('S2');
      linearMm += crossWidMm;
      deductGrainMm += deductPerEdge;
    }
  }

  const sawLenMm = Math.max(20, grainLenMm - deductGrainMm);
  const sawWidMm = Math.max(20, crossWidMm - deductCrossMm);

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
    tags.length > 0 && ebThickness > 0
      ? `${ebThickness} mm (${tags.join(', ')})`
      : 'Brak';

  return {
    partId: part.id,
    partName: part.name,
    materialId: part.materialId,
    grainLenMm,
    crossWidMm,
    thicknessMm,
    sawLenMm,
    sawWidMm,
    grainLocked,
    edgeBandingLabel,
    edgeBandingLinearM: Math.round((linearMm / 1000) * 100) / 100,
    areaM2,
    isIrregular: part.kind === 'custom' || part.kind === 'sloped',
  };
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
 * 2D Guillotine Best-Short-Side-Fit placement with saw kerf allowance.
 */
function tryPlaceOnSheet(
  sheet: SheetBuilder,
  wMm: number,
  hMm: number,
  allowRotation: boolean,
  kerfMm: number,
  splitRule: 'shorter_leftover' | 'longer_leftover' = 'shorter_leftover'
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
        if (
          shortSide < bestScore ||
          (shortSide === bestScore && longSide < bestSecondary)
        ) {
          bestScore = shortSide;
          bestSecondary = longSide;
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
    if (rightW > 15) {
      sheet.freeRects.push({
        x: fr.x + bestChoice.placeW + kerfMm,
        y: fr.y,
        w: rightW,
        h: bestChoice.placeH,
      });
    }
    if (bottomH > 15) {
      sheet.freeRects.push({
        x: fr.x,
        y: fr.y + bestChoice.placeH + kerfMm,
        w: fr.w,
        h: bottomH,
      });
    }
  } else {
    // Vertical cut first (taller right strip)
    if (bottomH > 15) {
      sheet.freeRects.push({
        x: fr.x,
        y: fr.y + bestChoice.placeH + kerfMm,
        w: bestChoice.placeW,
        h: bottomH,
      });
    }
    if (rightW > 15) {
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
  offcuts: OffcutRemnant[] = []
): MaterialNestingResult[] {
  // Global 1-based part index matching CutListModal, PDF, DXF, and Board Labels
  const globalIndexByPartId = new Map<string, number>();
  let runningIdx = 0;
  for (const p of parts) {
    if (p.kind === 'appliance') continue;
    runningIdx += 1;
    globalIndexByPartId.set(p.id, runningIdx);
  }

  const byGroup = new Map<
    string,
    { materialId: MaterialId; thicknessMm: number; specs: CarpentryCutSpec[] }
  >();

  for (const part of parts) {
    // Steel/timber linear bars, connectors, and 3D appliances are excluded from flat 2D sheet nesting
    if (
      part.kind === 'appliance' ||
      part.hardwareTag === 'timber_connector' ||
      isLinearStockPart(part)
    ) {
      continue;
    }
    const spec = getCarpentryCutSpec(part);
    const groupKey = `${part.materialId}__${spec.thicknessMm}`;
    const bucket = byGroup.get(groupKey) ?? {
      materialId: part.materialId,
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
    // Factory postformed countertops (600 mm standard depth) are only trimmed along length, never depth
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

    const indexedItems = specs.map((s, idx) => ({
      spec: s,
      labelIndex: globalIndexByPartId.get(s.partId) ?? idx + 1,
    }));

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

    const usableW = Math.max(100, sheetW - trimXMm * 2);
    const usableH = Math.max(100, sheetH - trimYMm * 2);

    const runPackingStrategy = (
      ordered: typeof indexedItems,
      splitRule: 'shorter_leftover' | 'longer_leftover'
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
        const { spec, labelIndex } = item;
        const w = spec.sawLenMm;
        const h = spec.sawWidMm;

        let placed = false;
        for (const builder of builders) {
          const frBefore = [...builder.freeRects];
          const hit = tryPlaceOnSheet(builder, w, h, allowRotation, kerfMm, splitRule);
          if (hit) {
            const placedRect = frBefore[hit.rectIndex];
            builder.placements.push({
              partId: spec.partId,
              partName: spec.partName,
              labelIndex,
              xMm: placedRect.x,
              yMm: placedRect.y,
              wMm: hit.placeW,
              hMm: hit.placeH,
              rotated: hit.rotated,
              grainLocked,
            });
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
          const hit = tryPlaceOnSheet(fresh, w, h, allowRotation, kerfMm, splitRule);
          if (hit) {
            const placedRect = frBefore[hit.rectIndex];
            fresh.placements.push({
              partId: spec.partId,
              partName: spec.partName,
              labelIndex,
              xMm: placedRect.x,
              yMm: placedRect.y,
              wMm: hit.placeW,
              hMm: hit.placeH,
              rotated: hit.rotated,
              grainLocked,
            });
          } else {
            // Oversized piece larger than standard sheet — place flagged on its own sheet
            fresh.placements.push({
              partId: spec.partId,
              partName: spec.partName,
              labelIndex,
              xMm: trimXMm,
              yMm: trimYMm,
              wMm: Math.min(w, usableW),
              hMm: Math.min(h, usableH),
              rotated: false,
              oversized: true,
              grainLocked,
            });
          }
          builders.push(fresh);
        }
      }

      return builders.filter((b) => b.placements.length > 0);
    };

    // Multi-heuristic portfolio: compare 3 sort criteria x 2 guillotine split axes and pick best layout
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
    ];

    const splitRules: Array<'shorter_leftover' | 'longer_leftover'> = [
      'shorter_leftover',
      'longer_leftover',
    ];

    let activeBuilders: ExtendedBuilder[] = [];
    let bestFresh = Infinity;
    let bestTotalArea = Infinity;
    let bestLastSheetOccupancy = Infinity;

    for (const ordered of orderings) {
      for (const splitRule of splitRules) {
        const cand = runPackingStrategy(ordered, splitRule);
        const freshCnt = cand.filter((b) => !b.isOffcut).length;
        const totArea = cand.reduce((sum, b) => sum + b.boardW * b.boardH, 0);
        const lastFresh = [...cand].reverse().find((b) => !b.isOffcut);
        // Prefer layouts that leave the final fresh sheet as empty as possible (maximizes reusable offcut remnant!)
        const lastOcc = lastFresh
          ? lastFresh.placements.reduce((s, p) => s + p.wMm * p.hMm, 0)
          : 0;
        const isBetter =
          freshCnt < bestFresh ||
          (freshCnt === bestFresh && totArea < bestTotalArea - 1) ||
          (freshCnt === bestFresh &&
            Math.abs(totArea - bestTotalArea) <= 1 &&
            lastOcc < bestLastSheetOccupancy);
        if (isBetter) {
          bestFresh = freshCnt;
          bestTotalArea = totArea;
          bestLastSheetOccupancy = lastOcc;
          activeBuilders = cand;
        }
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
 * 1D Linear Bar Cutting Optimization (Best-Fit-Decreasing) for steel profiles,
 * aluminum tracks, and wooden battens (`kind === 'profile'`).
 * Groups by material + cross-section (e.g. 40×40 mm) onto standard stock lengths (6000 mm / 3000 mm).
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
    if (p.kind === 'appliance' || p.hardwareTag === 'timber_connector') continue;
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
    const dims = [Math.round(p.width), Math.round(p.height), Math.round(p.depth)].sort(
      (a, b) => a - b
    );
    const secW = dims[0];
    const secD = dims[1];
    const lengthMm = dims[2];
    const key = `${p.materialId}__${secW}x${secD}`;
    const bucket = groups.get(key) ?? {
      materialId: p.materialId,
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
    const stockLengthMm =
      stockLengthOverrideMm && stockLengthOverrideMm >= 1000
        ? stockLengthOverrideMm
        : meta.barLengthMm ?? (isSteel ? 6000 : 3000);
    const pricePerLinearMPln =
      meta.pricePerLinearMPln ?? (isSteel ? 30 : Math.max(12, Math.round(meta.pricePerM2Pln * 0.25)));

    const usableLen = Math.max(200, stockLengthMm - endTrimMm * 2);

    // Sort longest pieces first for Best-Fit-Decreasing 1D bin packing
    const sorted = [...g.items].sort((a, b) => b.lengthMm - a.lengthMm);

    const openBars: Array<{
      cursorMm: number;
      remainingMm: number;
      cuts: LinearCutPlacement[];
    }> = [];

    for (const piece of sorted) {
      const needMm = piece.lengthMm;
      let bestBarIdx = -1;
      let bestLeftover = Infinity;

      for (let i = 0; i < openBars.length; i++) {
        const bar = openBars[i];
        const extraKerf = bar.cuts.length > 0 ? kerfMm : 0;
        const required = needMm + extraKerf;
        if (required <= bar.remainingMm) {
          const leftover = bar.remainingMm - required;
          if (leftover < bestLeftover) {
            bestLeftover = leftover;
            bestBarIdx = i;
          }
        }
      }

      if (bestBarIdx >= 0) {
        const bar = openBars[bestBarIdx];
        const startMm = bar.cursorMm + (bar.cuts.length > 0 ? kerfMm : 0);
        bar.cuts.push({
          partId: piece.partId,
          partName: piece.partName,
          labelIndex: piece.labelIndex,
          startMm,
          lengthMm: needMm,
          beamCutStartDeg: piece.beamCutStartDeg,
          beamCutEndDeg: piece.beamCutEndDeg,
        });
        bar.cursorMm = startMm + needMm;
        bar.remainingMm = Math.max(0, stockLengthMm - endTrimMm - bar.cursorMm);
      } else {
        const oversized = needMm > usableLen;
        openBars.push({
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
            },
          ],
        });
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
      wastePercent: totalWastePercent,
      pricePerLinearMPln,
      estimatedCostPln: Math.round(totalStockLengthM * pricePerLinearMPln),
      bars,
    });
  }

  return results;
}
