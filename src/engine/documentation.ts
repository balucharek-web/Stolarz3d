import * as THREE from 'three';
import {
  Fastener,
  FurniturePart,
  FurnitureProject,
  getEdgeThicknessMm,
  getMaterialMeta,
  PartCutout,
  QuoteSettings,
  SCREW_MAP,
} from '../types/furniture';
import {
  computePartWeightKg,
  computeProjectWeightSummary,
  computeSawCutAngles,
  getPartQuaternion,
  getPartWorldBox,
} from './carpentry';
import {
  buildArchBeamPolygon2D,
  getCutoutOutlinePointsMm,
  getPanelOuterPolygonWithCutoutsMm,
  getProjectDimensionsMm,
} from './geometry';
import {
  isCatalogHardwarePart,
  isLinearStockPart,
  isMaterialGrainDirectional,
  nestLinearProfiles,
  summarizeEdgeBandingByDecor,
  type CarpentryCutSpec,
  type EdgeBandingOrderLine,
  type MaterialLinearResult,
  type MaterialNestingResult,
} from './nesting';
import { buildAssemblyPlan } from './assembly';
import {
  getCatalogHardwareBySku,
  summarizeCatalogHardwareBom,
  type CatalogHardwareBomLine,
} from './hardwareCatalog';

export interface DrillHole2D {
  id: string;
  /** X coordinate from left edge of the board's primary face (mm) */
  xMm: number;
  /** Y coordinate from bottom edge of the board's primary face (mm) */
  yMm: number;
  diameterMm: number;
  depthMm: number;
  face: 'Lico' | 'Tył/Wnętrze' | 'Krawędź';
  kind:
    | 'screw'
    | 'minifix_cam'
    | 'hinge_cup'
    | 'hinge_plate'
    | 'slide_rail'
    | 'shelf_pin'
    | 'dowel'
    | 'handle';
  label: string;
}

export interface BoardDrillingMap {
  part: FurniturePart;
  faceWidthMm: number;
  faceHeightMm: number;
  thicknessMm: number;
  thinAxis: 'x' | 'y' | 'z';
  holes: DrillHole2D[];
  cutouts: PartCutout[];
  /** True when dimensions and X/Y coordinates are offset for pre-edge-banding nesting CNC */
  preEdgeBandingMode?: boolean;
  /** Optional workshop / CNC production warnings (two-sided boring, thin board, shifted hinges) */
  warnings?: string[];
}

export interface CarpentryJoineryScheduleRow {
  index: number;
  partId: string;
  partName: string;
  materialLabel: string;
  sectionLabel: string;
  lengthMm: number;
  startAngleDeg: number;
  endAngleDeg: number;
  birdsmouthSummary: string;
  joinerySummary: string;
}

export interface HardwareBomSummary {
  hingeCupsCount: number;
  flapLiftsCount: number;
  drawerSlidePairs: number;
  ballSlidePairs: number;
  undermountSlidePairs: number;
  tandemboxSetsCount: number;
  handlesCount: number;
  tipOnCount: number;
  golaLinearM: number;
  slidingDoorsCount: number;
  legsCount: number;
  adjustableLegsCount: number;
  wallHangerPairs: number;
  mountingRailLinearM: number;
  timberConnectorsCount: number;
  postAnchorsCount: number;
  ventGrillesCount: number;
  plinthSealLinearM: number;
  countertopBoltsCount: number;
  /** Ø5 mm adjustable shelf support pins (podpórki półek, 4 szt. / półka) */
  shelfPinsCount: number;
  /** PVC/ALU H-profile connector strip for split 3 mm HDF backs (mb) */
  hdfHProfileLinearM: number;
  /** Snap-on plinth clips for adjustable kitchen legs (szt.) */
  plinthClipsCount: number;
  /** Small 3.5×16 mm mounting screws for hinges, slides, wall hangers & lifts (szt.) */
  smallMountingScrewsCount: number;
  fastenersTotal: number;
  appliancesCount: number;
  appliancesCostPln: number;
  catalogHardwareLines?: CatalogHardwareBomLine[];
  catalogHardwareCostPln?: number;
}

export interface CncMachiningSummary {
  cutoutsCount: number;
  dadoGrooveM: number;
  ledGrooveM: number;
  cncDrilledBoardsCount: number;
  miterJointsCount: number;
}

export interface CommercialQuoteBreakdown {
  hardware: HardwareBomSummary;
  sheetsCostPln: number;
  linearBarsCount: number;
  linearProfilesCostPln: number;
  cuttingLinearM: number;
  cuttingCostPln: number;
  /** Net perimeter of edge banding (m) */
  edgeBandingLinearM: number;
  /** Order length including technological edgebander lead-in/out waste (m) */
  edgeBandingOrderLinearM: number;
  edgeBandingWastePct: number;
  edgeBandingCostPln: number;
  /** Per-decor × thickness × tape width ABS roll order breakdown */
  edgeBandingBreakdown: EdgeBandingOrderLine[];
  cncMachining: CncMachiningSummary;
  cncMachiningCostPln: number;
  hardwareCostPln: number;
  /** Workshop assembly & machining labor cost (PLN) */
  workshopLaborCostPln: number;
  /** On-site client installation labor cost (PLN) */
  installationCostPln: number;
  /** Delivery & transport cost (PLN) */
  transportCostPln: number;
  /** Total labor + installation + transport cost (PLN) */
  laborCostPln: number;
  subtotalPln: number;
  marginPln: number;
  netTotalPln: number;
  vatPln: number;
  grossTotalPln: number;
}

function getBoardPrimaryPlane(part: FurniturePart): {
  thinAxis: 'x' | 'y' | 'z';
  faceW: number;
  faceH: number;
  thickness: number;
} {
  if (part.kind === 'custom' || part.kind === 'sloped') {
    return { thinAxis: 'z', faceW: part.width, faceH: part.height, thickness: part.depth };
  }
  if (part.depth <= part.width && part.depth <= part.height) {
    return { thinAxis: 'z', faceW: part.width, faceH: part.height, thickness: part.depth };
  }
  if (part.height <= part.width && part.height <= part.depth) {
    return { thinAxis: 'y', faceW: part.width, faceH: part.depth, thickness: part.height };
  }
  return { thinAxis: 'x', faceW: part.depth, faceH: part.height, thickness: part.width };
}

/**
 * Returns the exact 2D board outer contour vertices [xMm, yMm] in bottom-left origin coordinates
 * (X in [0, faceW], Y in [0, faceH]) for rectangular, sloped trapezoid, and custom polygon parts.
 */
export function getBoardOutline2D(
  part: FurniturePart,
  faceW: number,
  faceH: number
): [number, number][] {
  if (part.archBeam) {
    const poly = buildArchBeamPolygon2D(
      faceW,
      faceH,
      Math.max(10, part.archBeam.beamWidthMm),
      part.archBeam.style,
      32
    );
    return poly.map(([px, py]) => [
      Math.round((px + faceW / 2) * 10) / 10,
      Math.round((py + faceH / 2) * 10) / 10,
    ]);
  }
  if (part.customPolygon && part.customPolygon.length >= 3) {
    const pts = part.customPolygon;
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
    const rawW = Math.max(1, maxX - minX);
    const rawH = Math.max(1, maxY - minY);
    return pts.map(([px, py]) => [
      Math.round(((px - minX) / rawW) * faceW * 10) / 10,
      Math.round(((py - minY) / rawH) * faceH * 10) / 10,
    ]);
  }
  if (part.kind === 'sloped') {
    const bl = Math.max(0, Math.min(faceH - 20, part.slopeBottomLeft ?? 0));
    const br = Math.max(0, Math.min(faceH - 20, part.slopeBottomRight ?? 0));
    const tr = Math.max(br + 20, faceH - Math.max(0, part.slopeTopRight ?? 0));
    const tl = Math.max(bl + 20, faceH - Math.max(0, part.slopeTopLeft ?? 0));
    return [
      [0, bl],
      [faceW, br],
      [faceW, tr],
      [0, tl],
    ];
  }
  const hasOpenEdge = Boolean(
    part.cutouts?.some((c) => c.openEdge && c.openEdge !== 'none')
  );
  if (hasOpenEdge || (part.cornerRadiusMm ?? 0) > 0.5) {
    return getPanelOuterPolygonWithCutoutsMm(
      faceW,
      faceH,
      part.cornerRadiusMm ?? 0,
      part.cutouts,
      24
    );
  }
  return [
    [0, 0],
    [faceW, 0],
    [faceW, faceH],
    [0, faceH],
  ];
}

/**
 * Returns interior CSG polygon hole rings mapped into bottom-left board coordinates
 * (X in [0, faceW], Y in [0, faceH]) matching `getBoardOutline2D`.
 */
export function getBoardCustomHoles2D(
  part: FurniturePart,
  faceW: number,
  faceH: number
): [number, number][][] {
  if (
    !part.customPolygon ||
    part.customPolygon.length < 3 ||
    !part.customHoles ||
    part.customHoles.length === 0
  ) {
    return [];
  }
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
  return part.customHoles
    .filter((ring) => ring.length >= 3)
    .map((ring) =>
      ring.map(([hx, hy]) => [
        Math.round(((hx - minX) / rawW) * faceW * 10) / 10,
        Math.round(((hy - minY) / rawH) * faceH * 10) / 10,
      ])
    );
}

/**
 * Returns the exact 2D dado groove segment in bottom-left board coordinates (X in [0..faceW], Y in [0..faceH]).
 * Correctly places `edge: 'back'` vertically along X = insetMm for vertical side walls (thinAxis === 'x').
 */
export function getDadoGrooveLine2D(
  part: FurniturePart,
  thinAxis: 'x' | 'y' | 'z',
  faceW: number,
  faceH: number
): { x1: number; y1: number; x2: number; y2: number; widthMm: number; depthMm: number } | null {
  if (!part.dadoGroove?.enabled) return null;
  const ins = Math.max(2, part.dadoGroove.insetMm);
  const edge = part.dadoGroove.edge;
  const widthMm = part.dadoGroove.widthMm;
  const depthMm = part.dadoGroove.depthMm;

  if (thinAxis === 'x') {
    // Vertical side wall: X=0 is back (-Z), X=faceW is front (+Z), Y=0..faceH is bottom..top
    if (edge === 'back') {
      return { x1: ins, y1: 0, x2: ins, y2: faceH, widthMm, depthMm };
    }
    if (edge === 'top') {
      const y = Math.max(2, faceH - ins);
      return { x1: 0, y1: y, x2: faceW, y2: y, widthMm, depthMm };
    }
    return { x1: 0, y1: ins, x2: faceW, y2: ins, widthMm, depthMm };
  }
  if (thinAxis === 'y') {
    // Horizontal deck/shelf: X=width, Y=0 is back (-Z), Y=faceH is front (+Z)
    if (edge === 'top') {
      const y = Math.max(2, faceH - ins);
      return { x1: 0, y1: y, x2: faceW, y2: y, widthMm, depthMm };
    }
    return { x1: 0, y1: ins, x2: faceW, y2: ins, widthMm, depthMm };
  }
  // Front/back panel (thinAxis === 'z'): X=width, Y=height
  if (edge === 'top') {
    const y = Math.max(2, faceH - ins);
    return { x1: 0, y1: y, x2: faceW, y2: y, widthMm, depthMm };
  }
  return { x1: 0, y1: ins, x2: faceW, y2: ins, widthMm, depthMm };
}

/**
 * Returns the exact 2D recessed LED channel segment in bottom-left board coordinates (X in [0..faceW], Y in [0..faceH]).
 */
export function getLedGrooveLine2D(
  part: FurniturePart,
  thinAxis: 'x' | 'y' | 'z',
  faceW: number,
  faceH: number
): { x1: number; y1: number; x2: number; y2: number; widthMm: number; depthMm: number } | null {
  if (!part.ledGroove?.enabled) return null;
  const ins = Math.max(10, part.ledGroove.insetMm);
  const edge = part.ledGroove.edge;
  const widthMm = part.ledGroove.widthMm;
  const depthMm = part.ledGroove.depthMm;

  if (thinAxis === 'x') {
    // Vertical side wall: X=0 is back (-Z), X=faceW is front (+Z), Y=0..faceH is bottom..top
    const x = edge === 'back' ? ins : Math.max(10, faceW - ins);
    return { x1: x, y1: 8, x2: x, y2: Math.max(16, faceH - 8), widthMm, depthMm };
  }
  if (thinAxis === 'y') {
    // Horizontal bottom deck / shelf: X=width, Y=0 is back (-Z), Y=faceH is front (+Z)
    if (edge === 'left') {
      return { x1: ins, y1: 8, x2: ins, y2: Math.max(16, faceH - 8), widthMm, depthMm };
    }
    if (edge === 'right') {
      const x = Math.max(10, faceW - ins);
      return { x1: x, y1: 8, x2: x, y2: Math.max(16, faceH - 8), widthMm, depthMm };
    }
    const y = edge === 'back' ? ins : Math.max(10, faceH - ins);
    return { x1: 8, y1: y, x2: Math.max(16, faceW - 8), y2: y, widthMm, depthMm };
  }
  const y = edge === 'back' ? ins : Math.max(10, faceH - ins);
  return { x1: 8, y1: y, x2: Math.max(16, faceW - 8), y2: y, widthMm, depthMm };
}

function localPointToBoard2D(
  localPt: [number, number, number],
  thinAxis: 'x' | 'y' | 'z',
  faceW: number,
  faceH: number
): [number, number] {
  if (thinAxis === 'z') {
    return [
      Math.round((localPt[0] + faceW / 2) * 10) / 10,
      Math.round((localPt[1] + faceH / 2) * 10) / 10,
    ];
  }
  if (thinAxis === 'y') {
    return [
      Math.round((localPt[0] + faceW / 2) * 10) / 10,
      Math.round((localPt[2] + faceH / 2) * 10) / 10,
    ];
  }
  // thinAxis === 'x' -> faceW = depth (Z), faceH = height (Y)
  return [
    Math.round((localPt[2] + faceW / 2) * 10) / 10,
    Math.round((localPt[1] + faceH / 2) * 10) / 10,
  ];
}

/**
 * Extracts a workshop-accurate 2D Drilling Map (X/Y from bottom-left corner of the board)
 * including through-face screws, Minifix Ø15 cam pockets, mating-edge holes, and Ø35 mm cup hinges.
 */
export function extractBoardDrillingMap(
  part: FurniturePart,
  allParts: FurniturePart[],
  fasteners: Fastener[],
  options?: { preEdgeBandingMode?: boolean }
): BoardDrillingMap {
  const { thinAxis, faceW, faceH, thickness } = getBoardPrimaryPlane(part);
  const holes: DrillHole2D[] = [];
  const warnings: string[] = [];
  const partMap = new Map(allParts.map((p) => [p.id, p]));

  const invPartQuat = getPartQuaternion(part).invert();
  const partPos = new THREE.Vector3(...part.position);

  // Safe blind-pocket depth clamping on thin boards (<= 16 mm) to avoid CNC through-blowout!
  const safeMinifixDepth =
    thickness <= 16 ? Math.max(9.5, Math.min(11.5, Math.round((thickness - 3.5) * 10) / 10)) : 13;
  const safeHingeCupDepth =
    thickness <= 16 ? Math.max(10.0, Math.min(11.5, Math.round((thickness - 3.5) * 10) / 10)) : 13;
  const safeHingeScrewDepth =
    thickness <= 16 ? Math.max(8.5, Math.min(9.5, Math.round((thickness - 4.5) * 10) / 10)) : 11;
  let warnedThinMinifix = false;
  let warnedThinHinge = false;

  for (const f of fasteners) {
    const meta = SCREW_MAP[f.type];
    if (f.partId === part.id) {
      const [xMm, yMm] = localPointToBoard2D(f.localPosition, thinAxis, faceW, faceH);
      holes.push({
        id: `${f.id}_host`,
        xMm: Math.max(0, Math.min(faceW, xMm)),
        yMm: Math.max(0, Math.min(faceH, yMm)),
        diameterMm: f.type === 'minifix_15' ? 5 : meta.diameterMm,
        depthMm: Math.min(thickness, meta.lengthMm),
        face: 'Lico',
        kind: f.type === 'dowel_8x35' ? 'dowel' : 'screw',
        label:
          f.type === 'minifix_15'
            ? 'Trzpień Minifix Ø5'
            : `${meta.shortName} (przelot)`,
      });
    } else if (f.targetPartId === part.id) {
      // Project fastener tip/cam position from host into this mating board's local frame
      const host = partMap.get(f.partId);
      if (!host) continue;
      const hostQuat = getPartQuaternion(host);
      const headW = new THREE.Vector3(...f.localPosition)
        .applyQuaternion(hostQuat)
        .add(new THREE.Vector3(...host.position));
      const inwardW = new THREE.Vector3(...f.localNormal)
        .applyQuaternion(hostQuat)
        .normalize()
        .negate();
      const depthProbe = f.type === 'minifix_15' ? 34 : Math.min(meta.lengthMm * 0.7, 30);
      const hitW = headW.addScaledVector(inwardW, depthProbe);
      const rel = hitW.sub(partPos).applyQuaternion(invPartQuat);
      const [xMm, yMm] = localPointToBoard2D([rel.x, rel.y, rel.z], thinAxis, faceW, faceH);

      if (f.type === 'minifix_15' && !warnedThinMinifix) {
        if (thickness < 14) {
          warnedThinMinifix = true;
          warnings.push(
            `Uwaga CNC: płyta ${Math.round(thickness)} mm jest za cienka pod puszkę Minifix Ø15 (ryzyko przebicia na wylot)!`
          );
        } else if (thickness <= 16) {
          warnedThinMinifix = true;
          warnings.push(
            `Płyta ${Math.round(thickness)} mm: ograniczono głębokość puszki Minifix Ø15 do ${safeMinifixDepth} mm (ochrona przed przebiciem).`
          );
        }
      }

      // Real carpentry edge-boring pilot diameters & depths:
      // - Confirmat 7×50: face clearance Ø7 mm, edge thread pilot Ø5 mm × 38 mm!
      // - Wood screw 4×45: face clearance Ø4 mm, edge pilot Ø2.5 mm × 25 mm!
      // - Wooden dowel 8×35: Ø8 mm × 22 mm!
      const edgePilotDiameter =
        f.type === 'minifix_15'
          ? 15
          : f.type === 'confirmat_7x50'
            ? 5
            : f.type === 'wood_4x45'
              ? 2.5
              : f.type === 'dowel_8x35'
                ? 8
                : meta.diameterMm;
      const edgePilotDepth =
        f.type === 'minifix_15'
          ? safeMinifixDepth
          : f.type === 'confirmat_7x50'
            ? 38
            : f.type === 'wood_4x45'
              ? 25
              : f.type === 'dowel_8x35'
                ? 22
                : Math.max(12, meta.lengthMm - 18);

      holes.push({
        id: `${f.id}_target`,
        xMm: Math.max(0, Math.min(faceW, xMm)),
        yMm: Math.max(0, Math.min(faceH, yMm)),
        diameterMm: edgePilotDiameter,
        depthMm: edgePilotDepth,
        face: f.type === 'minifix_15' ? 'Tył/Wnętrze' : 'Krawędź',
        kind: f.type === 'minifix_15' ? 'minifix_cam' : f.type === 'dowel_8x35' ? 'dowel' : 'screw',
        label:
          f.type === 'minifix_15'
            ? `Puszka Minifix Ø15×${safeMinifixDepth}`
            : f.type === 'confirmat_7x50'
              ? `Pilot konfirmatu Ø5×38 (w krawędź)`
              : f.type === 'wood_4x45'
                ? `Pilot wkrętu Ø2.5×25 (w krawędź)`
                : `${meta.shortName} (w krawędź)`,
      });
    }
  }

  // Helper: computes hinge Y positions (world mm) avoiding collisions with internal shelves / drawers (±26 mm zone)
  // Uses rotation-invariant local-frame projection so 90°/180° rotated cabinets detect interior shelves accurately!
  const computeSafeDoorHingeWorldYs = (door: FurniturePart): { ys: number[]; shiftedCount: number } => {
    const db = getPartWorldBox(door);
    const invDoorQuat = getPartQuaternion(door).invert();
    const doorCenter = new THREE.Vector3(...door.position);
    const count = Math.max(
      2,
      Math.min(5, door.hingeCount ?? (door.height > 1500 ? 4 : door.height > 950 ? 3 : 2))
    );
    const margin = Math.min(100, door.height * 0.18);
    const blockingYs: number[] = [];
    for (const other of allParts) {
      if (other.id === door.id || other.kind !== 'panel') continue;
      if (door.groupId && other.groupId && door.groupId !== other.groupId) continue;
      const ob = getPartWorldBox(other);
      const ody = ob.maxY - ob.minY;
      if (ody > 45) continue; // horizontal boards only
      const otherRel = new THREE.Vector3(...other.position)
        .sub(doorCenter)
        .applyQuaternion(invDoorQuat);
      // Shelf must lie behind the door (negative local Z) and span horizontally across its width
      if (Math.abs(otherRel.x) > door.width / 2 + Math.max(other.width, other.depth) / 2 - 20) continue;
      if (otherRel.z > 40 || otherRel.z < -(Math.max(other.width, other.depth) + 80)) continue;
      if (ob.maxY > db.minY + 45 && ob.minY < db.maxY - 45) {
        blockingYs.push((ob.minY + ob.maxY) / 2);
      }
    }

    const ys: number[] = [];
    let shiftedCount = 0;
    for (let i = 0; i < count; i++) {
      const frac = count === 1 ? 0.5 : i / (count - 1);
      let hy = Math.round(db.minY + margin + frac * Math.max(40, door.height - margin * 2));
      const hitsShelf = (yTest: number) => blockingYs.some((sy) => Math.abs(sy - yTest) < 28);
      if (hitsShelf(hy)) {
        const minAllowed = db.minY + 68;
        const maxAllowed = db.maxY - 68;
        const candidates = [hy + 44, hy - 44, hy + 64, hy - 64].filter(
          (c) => c >= minAllowed && c <= maxAllowed && !hitsShelf(c)
        );
        if (candidates.length > 0) {
          hy = Math.round(candidates[0]);
          shiftedCount += 1;
        }
      }
      ys.push(hy);
    }
    return { ys, shiftedCount };
  };

  // Add Ø35 mm cup hinge drillings + Blum 45 mm mounting screw bores (Ø8/Ø2.5 mm, +9.5 mm from cup center) on cabinet doors
  if (part.kind === 'door' && part.hingeSide && part.hingeSide !== 'none') {
    if (!warnedThinHinge) {
      if (thickness < 14) {
        warnedThinHinge = true;
        warnings.push(
          `Uwaga CNC: front ${Math.round(thickness)} mm jest za cienki pod puszkę zawiasu Ø35 (min. 16 mm; ryzyko przebicia)!`
        );
      } else if (thickness <= 16) {
        warnedThinHinge = true;
        warnings.push(
          `Front ${Math.round(thickness)} mm: ograniczono głębokość puszki zawiasu Ø35 do ${safeHingeCupDepth} mm (zalecany zawias do cienkich frontów).`
        );
      }
    }

    const count = Math.max(2, Math.min(5, part.hingeCount ?? (part.height > 1500 ? 4 : part.height > 950 ? 3 : 2)));
    const isInsetDoor = part.hardwareTag === 'door_inset';
    // Blum standard K=5 mm for 18 mm overlay -> 17.5 + 5 = 22.5 mm; inset K=4 mm -> 21.5 mm
    const cupInset = isInsetDoor ? 21.5 : 22.5;
    const screwOffsetFromCup = 9.5; // Blum standard +9.5 mm inward from cup centerline
    const screwHalfPitch = 22.5; // Blum 45 mm screw-to-screw spacing (±22.5 mm)
    const doorBox = getPartWorldBox(part);

    if (part.hingeSide === 'top') {
      const margin = Math.min(100, faceW * 0.2);
      for (let i = 0; i < count; i++) {
        const frac = count === 1 ? 0.5 : i / (count - 1);
        const xMm = Math.round(margin + frac * Math.max(40, faceW - margin * 2));
        const yMm = Math.round((faceH - cupInset) * 10) / 10;
        const sy = Math.round((yMm - screwOffsetFromCup) * 10) / 10;
        holes.push(
          {
            id: `${part.id}_hinge_${i}`,
            xMm,
            yMm,
            diameterMm: 35,
            depthMm: safeHingeCupDepth,
            face: 'Tył/Wnętrze',
            kind: 'hinge_cup',
            label: `Puszka zawiasu Ø35×${safeHingeCupDepth} #${i + 1}`,
          },
          {
            id: `${part.id}_hinge_${i}_s1`,
            xMm: Math.round((xMm - screwHalfPitch) * 10) / 10,
            yMm: sy,
            diameterMm: 8,
            depthMm: safeHingeScrewDepth,
            face: 'Tył/Wnętrze',
            kind: 'hinge_cup',
            label: `Wkręt/kołek puszki 45mm #${i + 1}A`,
          },
          {
            id: `${part.id}_hinge_${i}_s2`,
            xMm: Math.round((xMm + screwHalfPitch) * 10) / 10,
            yMm: sy,
            diameterMm: 8,
            depthMm: safeHingeScrewDepth,
            face: 'Tył/Wnętrze',
            kind: 'hinge_cup',
            label: `Wkręt/kołek puszki 45mm #${i + 1}B`,
          }
        );
      }
    } else {
      const { ys, shiftedCount } = computeSafeDoorHingeWorldYs(part);
      if (shiftedCount > 0) {
        warnings.push(
          `Przesunięto ${shiftedCount} szt. zawiasów o 44 mm w celu uniknięcia kolizji z półką wewnętrzną.`
        );
      }
      ys.forEach((worldY, i) => {
        const yMm = Math.max(45, Math.min(faceH - 45, Math.round((worldY - doorBox.minY) * 10) / 10));
        const isLeft = part.hingeSide === 'left';
        const xMm = isLeft ? cupInset : Math.round((faceW - cupInset) * 10) / 10;
        const sx = isLeft
          ? Math.round((cupInset + screwOffsetFromCup) * 10) / 10
          : Math.round((faceW - cupInset - screwOffsetFromCup) * 10) / 10;
        holes.push(
          {
            id: `${part.id}_hinge_${i}`,
            xMm,
            yMm,
            diameterMm: 35,
            depthMm: safeHingeCupDepth,
            face: 'Tył/Wnętrze',
            kind: 'hinge_cup',
            label: `Puszka zawiasu Ø35×${safeHingeCupDepth} #${i + 1}`,
          },
          {
            id: `${part.id}_hinge_${i}_s1`,
            xMm: sx,
            yMm: Math.round((yMm - screwHalfPitch) * 10) / 10,
            diameterMm: 8,
            depthMm: safeHingeScrewDepth,
            face: 'Tył/Wnętrze',
            kind: 'hinge_cup',
            label: `Wkręt/kołek puszki 45mm #${i + 1}A`,
          },
          {
            id: `${part.id}_hinge_${i}_s2`,
            xMm: sx,
            yMm: Math.round((yMm + screwHalfPitch) * 10) / 10,
            diameterMm: 8,
            depthMm: safeHingeScrewDepth,
            face: 'Tył/Wnętrze',
            kind: 'hinge_cup',
            label: `Wkręt/kołek puszki 45mm #${i + 1}B`,
          }
        );
      });
    }
  }

  // Bar Handle Through-Bores (2× Ø5 mm, standard pitch 96/128/160/192/320 mm) on doors & drawer fronts
  if (
    part.kind === 'door' &&
    (part.handleStyle === 'bar' || !part.handleStyle) &&
    part.hardwareTag !== 'sliding_door' &&
    (part.handlePitchMm || (part.handleSide && part.handleSide !== 'none'))
  ) {
    const pitch = part.handlePitchMm ?? (faceW >= 600 ? 160 : 128);
    const isHorizontal =
      part.handleOrientation === 'horizontal' ||
      part.hardwareTag === 'drawer_front' ||
      part.hingeSide === 'top' ||
      part.handleSide === 'top';
    const throughDepth = Math.round(thickness);

    if (isHorizontal && faceW >= pitch + 48) {
      const cx = faceW / 2;
      const cy =
        part.hingeSide === 'top'
          ? Math.min(faceH - 28, 45)
          : part.hardwareTag === 'drawer_front'
            ? faceH >= 240
              ? faceH - 65
              : faceH / 2
            : Math.max(28, faceH - 45);
      const ySafe = Math.max(24, Math.min(faceH - 24, Math.round(cy * 10) / 10));
      holes.push(
        {
          id: `${part.id}_hdl_1`,
          xMm: Math.round((cx - pitch / 2) * 10) / 10,
          yMm: ySafe,
          diameterMm: 5,
          depthMm: throughDepth,
          face: 'Lico',
          kind: 'handle',
          label: `Uchwyt reling ${pitch} mm (otwór L)`,
        },
        {
          id: `${part.id}_hdl_2`,
          xMm: Math.round((cx + pitch / 2) * 10) / 10,
          yMm: ySafe,
          diameterMm: 5,
          depthMm: throughDepth,
          face: 'Lico',
          kind: 'handle',
          label: `Uchwyt reling ${pitch} mm (otwór P)`,
        }
      );
    } else if (!isHorizontal && faceH >= pitch + 48 && part.handleSide && part.handleSide !== 'none') {
      const edgeSetback = 40;
      const hx =
        part.handleSide === 'left'
          ? Math.min(faceW - 24, edgeSetback)
          : Math.max(24, faceW - edgeSetback);
      const isUpperWallDoor = part.position[1] > 1250;
      const cy = isUpperWallDoor
        ? Math.min(faceH - pitch / 2 - 28, Math.max(pitch / 2 + 40, 120))
        : faceH <= 950
          ? Math.max(pitch / 2 + 28, faceH - 120)
          : Math.round(faceH * 0.5);
      const y1 = Math.max(24, Math.min(faceH - 24, Math.round((cy - pitch / 2) * 10) / 10));
      const y2 = Math.max(24, Math.min(faceH - 24, Math.round((cy + pitch / 2) * 10) / 10));
      holes.push(
        {
          id: `${part.id}_hdl_1`,
          xMm: Math.round(hx * 10) / 10,
          yMm: y1,
          diameterMm: 5,
          depthMm: throughDepth,
          face: 'Lico',
          kind: 'handle',
          label: `Uchwyt reling ${pitch} mm (dolny)`,
        },
        {
          id: `${part.id}_hdl_2`,
          xMm: Math.round(hx * 10) / 10,
          yMm: y2,
          diameterMm: 5,
          depthMm: throughDepth,
          face: 'Lico',
          kind: 'handle',
          label: `Uchwyt reling ${pitch} mm (górny)`,
        }
      );
    }
  }

  // Helper: transforms a point from `other`'s local space into `part`'s local space (rotation-invariant!)
  const otherLocalToPartLocal = (other: FurniturePart, localPt: [number, number, number]): THREE.Vector3 => {
    const oQuat = getPartQuaternion(other);
    return new THREE.Vector3(...localPt)
      .applyQuaternion(oQuat)
      .add(new THREE.Vector3(...other.position))
      .sub(partPos)
      .applyQuaternion(invPartQuat);
  };

  // System 32 auto-drilling on vertical side walls (thinAxis === 'x') — FULL 3D ROTATION-INVARIANT PROJECTION!
  if (thinAxis === 'x' && part.kind === 'panel' && faceW >= 200 && faceH >= 200) {
    const frontEdgeX = faceW; // local +Z maps to X = faceW on vertical side walls
    const halfD = part.depth / 2;
    const halfH = part.height / 2;

    // 1. Matching System 32 Hinge Mounting Plates (37 mm for overlay; 37 + frontThickness + 2 mm for inset doors!)
    for (const other of allParts) {
      if (other.id === part.id || other.kind !== 'door') continue;
      if (!other.hingeSide || other.hingeSide === 'none' || other.hingeSide === 'top') continue;
      if (part.groupId && other.groupId && part.groupId !== other.groupId) continue;

      const hingeLocalX = other.hingeSide === 'left' ? -other.width / 2 : other.width / 2;
      const hingeBackInPart = otherLocalToPartLocal(other, [hingeLocalX, 0, -other.depth / 2]);
      const hingeFrontInPart = otherLocalToPartLocal(other, [hingeLocalX, 0, other.depth / 2]);
      // Hinge edge must lie close to THIS side wall (local X ≈ 0) and near front face (local Z ≈ +halfD)
      if (Math.abs(hingeBackInPart.x) > 38 && Math.abs(hingeFrontInPart.x) > 38) continue;
      if (
        Math.abs(hingeBackInPart.z - halfD) > 38 &&
        Math.abs(hingeFrontInPart.z - halfD) > 38
      ) {
        continue;
      }

      const isInsetDoor =
        other.hardwareTag === 'door_inset' || hingeFrontInPart.z <= halfD + 1.5;
      const plateSetbackMm = isInsetDoor ? 37 + Math.round(other.depth) + 2 : 37;
      const { ys } = computeSafeDoorHingeWorldYs(other);

      ys.forEach((hingeWorldY, i) => {
        const localY = hingeWorldY - (part.position[1] - halfH);
        if (localY < 24 || localY > faceH - 24) return;
        const px = Math.max(12, Math.round((frontEdgeX - plateSetbackMm) * 10) / 10);
        holes.push(
          {
            id: `${part.id}_hplate_${other.id}_${i}_a`,
            xMm: px,
            yMm: Math.round((localY - 16) * 10) / 10,
            diameterMm: 5,
            depthMm: Math.min(12, Math.round(thickness - 4)),
            face: 'Tył/Wnętrze',
            kind: 'hinge_plate',
            label: `Prowadnik zawiasu S32 (${plateSetbackMm}mm${isInsetDoor ? ' wpuszcz.' : ''}) #${i + 1}A`,
          },
          {
            id: `${part.id}_hplate_${other.id}_${i}_b`,
            xMm: px,
            yMm: Math.round((localY + 16) * 10) / 10,
            diameterMm: 5,
            depthMm: Math.min(12, Math.round(thickness - 4)),
            face: 'Tył/Wnętrze',
            kind: 'hinge_plate',
            label: `Prowadnik zawiasu S32 (${plateSetbackMm}mm${isInsetDoor ? ' wpuszcz.' : ''}) #${i + 1}B`,
          }
        );
      });
    }

    // 2. Matching System 32 Drawer Slide Rail Holes (dynamic by Nominal Length NL 250..550 mm,
    // or manufacturer catalog SKU pattern when assigned on the mating drawer front!) — rotation-invariant!
    const getSlideRailOffsetsByNl = (nlMm: number): number[] => {
      if (nlMm <= 270) return [37, 37 + 96, 37 + 160];
      if (nlMm <= 320) return [37, 37 + 96, 37 + 192];
      if (nlMm <= 370) return [37, 37 + 128, 37 + 224];
      if (nlMm <= 420) return [37, 37 + 128, 37 + 256];
      if (nlMm <= 470) return [37, 37 + 128, 37 + 288];
      if (nlMm <= 520) return [37, 37 + 128, 37 + 256, 37 + 352];
      return [37, 37 + 128, 37 + 288, 37 + 416];
    };

    for (const other of allParts) {
      if (other.id === part.id) continue;
      // Only project slides from drawer fronts (or standalone drawers without drawer_box tag) to avoid duplicating per box panel
      if (other.hardwareTag === 'drawer_box' || other.hardwareTag === 'tandembox_side') continue;
      const otherCatHw = other.catalogHardwareSku
        ? getCatalogHardwareBySku(other.catalogHardwareSku)
        : undefined;
      const hasCatalogSlide = otherCatHw?.category === 'drawer_slide';
      if (!hasCatalogSlide && (!other.drawerSlideType || other.drawerSlideType === 'none')) continue;
      if (part.groupId && other.groupId && part.groupId !== other.groupId) continue;

      const leftEdgeInPart = otherLocalToPartLocal(other, [-other.width / 2, 0, 0]);
      const rightEdgeInPart = otherLocalToPartLocal(other, [other.width / 2, 0, 0]);
      const centerInPart = otherLocalToPartLocal(other, [0, 0, 0]);

      const otherMinYLocal = centerInPart.y - other.height / 2;
      const otherMaxYLocal = centerInPart.y + other.height / 2;
      if (otherMaxYLocal < -halfH + 10 || otherMinYLocal > halfH - 10) continue;
      if (Math.abs(centerInPart.z) > halfD + 45) continue;

      const halfT = part.width / 2;
      const nearSideX =
        Math.abs(leftEdgeInPart.x - halfT) <= 48 ||
        Math.abs(rightEdgeInPart.x + halfT) <= 48 ||
        Math.abs(leftEdgeInPart.x + halfT) <= 32 ||
        Math.abs(rightEdgeInPart.x - halfT) <= 32;
      if (!nearSideX) continue;

      const isUndermountOrCatalogBlum =
        other.drawerSlideType === 'undermount_blum' ||
        other.drawerSlideType === 'tandembox_metabox' ||
        hasCatalogSlide;
      const railY =
        Math.round(
          (isUndermountOrCatalogBlum ? otherMinYLocal + 28 + halfH : centerInPart.y + halfH) * 10
        ) / 10;
      if (railY < 20 || railY > faceH - 20) continue;

      if (hasCatalogSlide && otherCatHw && otherCatHw.drillingPattern.length > 0) {
        // Project branded drawer slide (e.g. Blum Movento 760H5000S / Hettich Quadro) onto the vertical side wall!
        otherCatHw.drillingPattern.forEach((dp, idx) => {
          const offsetFromFront = dp.edgeOffsetMm + dp.pitchOffsetMm;
          const hx = Math.round((frontEdgeX - offsetFromFront) * 10) / 10;
          if (hx < 20 || hx > frontEdgeX - 15) return;
          holes.push({
            id: `${part.id}_catslide_${other.id}_${idx}`,
            xMm: hx,
            yMm: railY,
            diameterMm: dp.diameterMm,
            depthMm: Math.min(dp.depthMm, Math.max(5, Math.round(thickness - 4))),
            face: 'Tył/Wnętrze',
            kind: 'slide_rail',
            label: `${otherCatHw.brand} ${otherCatHw.sku}: ${dp.label}`,
          });
        });
      } else {
        const nlMm = other.drawerNominalLengthMm ?? Math.min(500, Math.max(250, Math.round(faceW - 60)));
        const railOffsets = getSlideRailOffsetsByNl(nlMm).filter((off) => frontEdgeX - off >= 28);
        railOffsets.forEach((off, idx) => {
          holes.push({
            id: `${part.id}_slide_${other.id}_${idx}`,
            xMm: Math.round((frontEdgeX - off) * 10) / 10,
            yMm: railY,
            diameterMm: 5,
            depthMm: Math.min(12, Math.round(thickness - 4)),
            face: 'Tył/Wnętrze',
            kind: 'slide_rail',
            label: `Prowadnica S32 NL${nlMm} (${off}mm od przodu)`,
          });
        });
      }
    }

    // 3. Optional System 32 Adjustable Shelf-Pin Rows (dual Ø5×12 columns, 37 mm from front & rear)
    if (part.system32ShelfHoles) {
      const colFrontX = Math.max(20, frontEdgeX - 37);
      const colRearX = Math.min(colFrontX - 64, 37 + (part.dadoGroove?.enabled ? 20 : 0));
      const startY = 128;
      const endY = faceH - 128;
      let idx = 0;
      for (let y = startY; y <= endY; y += 32) {
        idx++;
        holes.push({
          id: `${part.id}_s32_f_${idx}`,
          xMm: Math.round(colFrontX * 10) / 10,
          yMm: y,
          diameterMm: 5,
          depthMm: Math.min(12, Math.round(thickness - 4)),
          face: 'Tył/Wnętrze',
          kind: 'shelf_pin',
          label: `System 32 podpórka P #${idx}`,
        });
        if (colRearX >= 25 && colRearX < colFrontX - 40) {
          holes.push({
            id: `${part.id}_s32_r_${idx}`,
            xMm: Math.round(colRearX * 10) / 10,
            yMm: y,
            diameterMm: 5,
            depthMm: Math.min(12, Math.round(thickness - 4)),
            face: 'Tył/Wnętrze',
            kind: 'shelf_pin',
            label: `System 32 podpórka T #${idx}`,
          });
        }
      }
    }

    // 4. Flap Lift / Gas-Strut (Aventos) Side Wall Mounting Bracket Holes (rotation-invariant!)
    for (const other of allParts) {
      if (other.id === part.id || other.kind !== 'door' || other.hingeSide !== 'top') continue;
      if (part.groupId && other.groupId && part.groupId !== other.groupId) continue;
      const leftInPart = otherLocalToPartLocal(other, [-other.width / 2, other.height / 2, -other.depth / 2]);
      const rightInPart = otherLocalToPartLocal(other, [other.width / 2, other.height / 2, -other.depth / 2]);
      if (Math.abs(leftInPart.z - halfD) > 38 && Math.abs(rightInPart.z - halfD) > 38) continue;
      if (Math.abs(leftInPart.x) > 38 && Math.abs(rightInPart.x) > 38) continue;
      const bracketY = Math.round((leftInPart.y - 85 + halfH) * 10) / 10;
      if (bracketY < 28 || bracketY > faceH - 28) continue;
      const bx1 = Math.max(20, Math.round((frontEdgeX - 37) * 10) / 10);
      const bx2 = Math.max(20, Math.round((frontEdgeX - 101) * 10) / 10);
      holes.push(
        {
          id: `${part.id}_flaplift_${other.id}_a`,
          xMm: bx1,
          yMm: bracketY,
          diameterMm: 5,
          depthMm: Math.min(12, Math.round(thickness - 4)),
          face: 'Tył/Wnętrze',
          kind: 'hinge_plate',
          label: 'Mocowanie siłownika / Aventos #1',
        },
        {
          id: `${part.id}_flaplift_${other.id}_b`,
          xMm: bx2,
          yMm: bracketY,
          diameterMm: 5,
          depthMm: Math.min(12, Math.round(thickness - 4)),
          face: 'Tył/Wnętrze',
          kind: 'hinge_plate',
          label: 'Mocowanie siłownika / Aventos #2',
        }
      );
    }
  }

  // Top-mounted hinge mounting plates on horizontal top decks (`thinAxis === 'y'`) — rotation-invariant!
  if (thinAxis === 'y' && part.kind === 'panel' && faceW >= 200 && faceH >= 180) {
    const frontEdgeY = faceH; // local +Z maps to Y = faceH on horizontal boards
    const halfD = part.depth / 2;
    const halfW = part.width / 2;
    for (const other of allParts) {
      if (other.id === part.id || other.kind !== 'door' || other.hingeSide !== 'top') continue;
      if (part.groupId && other.groupId && part.groupId !== other.groupId) continue;
      const topCenterBack = otherLocalToPartLocal(other, [0, other.height / 2, -other.depth / 2]);
      const topCenterFront = otherLocalToPartLocal(other, [0, other.height / 2, other.depth / 2]);
      if (Math.abs(topCenterBack.z - halfD) > 38 && Math.abs(topCenterFront.z - halfD) > 38) continue;
      if (Math.abs(topCenterBack.y) > 38) continue;

      const count = Math.max(2, Math.min(4, other.hingeCount ?? (other.width >= 800 ? 3 : 2)));
      const margin = Math.min(100, other.width * 0.2);
      const isInsetFlap = other.hardwareTag === 'door_inset' || topCenterFront.z <= halfD + 1.5;
      const flapSetbackMm = isInsetFlap ? 37 + Math.round(other.depth) + 2 : 37;
      const py = Math.max(15, Math.round((frontEdgeY - flapSetbackMm) * 10) / 10);
      for (let i = 0; i < count; i++) {
        const frac = count === 1 ? 0.5 : i / (count - 1);
        const hingeOnOtherX = -other.width / 2 + margin + frac * Math.max(40, other.width - margin * 2);
        const hingeInPart = otherLocalToPartLocal(other, [hingeOnOtherX, other.height / 2, -other.depth / 2]);
        const localX = hingeInPart.x + halfW;
        if (localX < 24 || localX > faceW - 24) continue;
        holes.push(
          {
            id: `${part.id}_topplate_${other.id}_${i}_a`,
            xMm: Math.round((localX - 16) * 10) / 10,
            yMm: py,
            diameterMm: 5,
            depthMm: Math.min(12, Math.round(thickness - 4)),
            face: 'Tył/Wnętrze',
            kind: 'hinge_plate',
            label: `Prowadnik klapy S32 (${flapSetbackMm}mm) #${i + 1}A`,
          },
          {
            id: `${part.id}_topplate_${other.id}_${i}_b`,
            xMm: Math.round((localX + 16) * 10) / 10,
            yMm: py,
            diameterMm: 5,
            depthMm: Math.min(12, Math.round(thickness - 4)),
            face: 'Tył/Wnętrze',
            kind: 'hinge_plate',
            label: `Prowadnik klapy S32 (${flapSetbackMm}mm) #${i + 1}B`,
          }
        );
      }
    }
  }

  // Blum Movento / Tandem Undermount Drawer Back Machining:
  // 2× Ø6×10 mm rear locating hook holes (12 mm from inner sides, 11 mm above bottom edge) + rear slide notch callout
  if (
    thinAxis === 'z' &&
    part.hardwareTag === 'drawer_box' &&
    part.drawerSlideType === 'undermount_blum' &&
    /tył|back/i.test(part.name) &&
    faceW >= 80 &&
    faceH >= 50
  ) {
    const hookY = 11;
    const hookInsetX = 12;
    holes.push(
      {
        id: `${part.id}_blum_hook_l`,
        xMm: hookInsetX,
        yMm: hookY,
        diameterMm: 6,
        depthMm: Math.min(10, Math.max(6, Math.round(thickness - 4))),
        face: 'Tył/Wnętrze',
        kind: 'dowel',
        label: 'Otwór pod hak Blum Movento/Tandem L (Ø6×10)',
      },
      {
        id: `${part.id}_blum_hook_r`,
        xMm: Math.round((faceW - hookInsetX) * 10) / 10,
        yMm: hookY,
        diameterMm: 6,
        depthMm: Math.min(10, Math.max(6, Math.round(thickness - 4))),
        face: 'Tył/Wnętrze',
        kind: 'dowel',
        label: 'Otwór pod hak Blum Movento/Tandem P (Ø6×10)',
      }
    );
    warnings.push(
      'Tył szuflady dolnego montażu (Blum Movento/Tandem): wykonać 2× podcięcie dolnych narożników 33×14 mm pod prowadnice oraz 2× otwór pod hak Ø6×10 mm.'
    );
  }

  // Branded Hardware Catalog CNC drilling patterns (Blum / Hettich / Simpson / Rothoblaas)
  // NOTE: 'drawer_slide' catalog patterns are mounted on vertical cabinet side walls (projected above in thinAxis === 'x'),
  // NOT on the drawer front/box itself!
  if (part.catalogHardwareSku) {
    const catalogHw = getCatalogHardwareBySku(part.catalogHardwareSku);
    if (
      catalogHw &&
      catalogHw.drillingPattern.length > 0 &&
      !(catalogHw.category === 'drawer_slide' && thinAxis !== 'x')
    ) {
      const refY = Math.min(faceH - 40, Math.max(40, faceH * 0.5));
      for (const dp of catalogHw.drillingPattern) {
        const hx = Math.round(Math.max(8, Math.min(faceW - 8, dp.edgeOffsetMm)) * 10) / 10;
        const hy = Math.round(Math.max(8, Math.min(faceH - 8, refY + dp.pitchOffsetMm)) * 10) / 10;
        holes.push({
          id: `${part.id}_cat_${catalogHw.sku}_${dp.label.replace(/\s+/g, '_')}`,
          xMm: hx,
          yMm: hy,
          diameterMm: dp.diameterMm,
          depthMm: Math.min(dp.depthMm, Math.max(5, Math.round(thickness - 2))),
          face: 'Tył/Wnętrze',
          kind:
            dp.diameterMm >= 30
              ? 'hinge_cup'
              : dp.diameterMm === 5
                ? 'shelf_pin'
                : 'screw',
          label: `${catalogHw.brand} ${catalogHw.sku}: ${dp.label}`,
        });
      }
    }
  }

  // Optional Pre-Edge-Banding CNC Nesting Coordinate Offset:
  // When drilling/routing raw saw-cut panels BEFORE applying 2 mm (or 0.8 mm) ABS edge banding,
  // shift faceW/faceH and every hole's X/Y by the exact per-edge ABS deduction on each banded edge!
  const preEdgeBandingMode = Boolean(options?.preEdgeBandingMode);
  let outFaceW = faceW;
  let outFaceH = faceH;
  if (preEdgeBandingMode && part.edgeBanding) {
    const eb = part.edgeBanding;
    const tTop = getEdgeThicknessMm(eb, 'top');
    const tBottom = getEdgeThicknessMm(eb, 'bottom');
    const tLeft = getEdgeThicknessMm(eb, 'left');
    const tRight = getEdgeThicknessMm(eb, 'right');
    // Map edgeBanding flags to board primary face axes:
    // thinAxis === 'z' (front/back): left/right along X (faceW), bottom/top along Y (faceH)
    // thinAxis === 'x' (side wall): front edge (eb.top) is at X = faceW, rear (eb.bottom) at X = 0, bottom/top at Y
    // thinAxis === 'y' (horizontal deck): front edge (eb.top) at Y = faceH, rear (eb.bottom) at Y = 0, left/right at X
    let deductLeft = 0;
    let deductRight = 0;
    let deductBottom = 0;
    let deductTop = 0;
    if (thinAxis === 'z') {
      deductLeft = tLeft;
      deductRight = tRight;
      deductBottom = tBottom;
      deductTop = tTop;
    } else if (thinAxis === 'x') {
      deductRight = tTop; // front edge is at X = faceW
      deductLeft = tBottom;
      deductBottom = tLeft;
      deductTop = tRight;
    } else {
      deductTop = tTop; // front edge is at Y = faceH
      deductBottom = tBottom;
      deductLeft = tLeft;
      deductRight = tRight;
    }

    if (deductLeft + deductRight + deductBottom + deductTop > 0) {
      outFaceW = Math.max(20, Math.round((faceW - deductLeft - deductRight) * 10) / 10);
      outFaceH = Math.max(20, Math.round((faceH - deductBottom - deductTop) * 10) / 10);
      for (const h of holes) {
        h.xMm = Math.max(0, Math.min(outFaceW, Math.round((h.xMm - deductLeft) * 10) / 10));
        h.yMm = Math.max(0, Math.min(outFaceH, Math.round((h.yMm - deductBottom) * 10) / 10));
      }
      const maxEb = Math.max(tTop, tBottom, tLeft, tRight);
      warnings.push(
        `Tryb CNC PRZED okleiną (nesting): wymiar roboczy ${outFaceW}×${outFaceH} mm, współrzędne X/Y skorygowane o ABS (do ${maxEb} mm).`
      );
    }
  }

  const hasFrontHoles = holes.some((h) => h.face === 'Lico');
  const hasBackHoles = holes.some((h) => h.face === 'Tył/Wnętrze');
  if (hasFrontHoles && hasBackHoles) {
    warnings.push('Obróbka dwustronna CNC: formatka wymaga wierceń z obu stron (Lico + Tył/Wnętrze).');
  }

  return {
    part,
    faceWidthMm: Math.round(outFaceW * 10) / 10,
    faceHeightMm: Math.round(outFaceH * 10) / 10,
    thicknessMm: Math.round(thickness),
    thinAxis,
    holes,
    cutouts: part.cutouts ?? [],
    preEdgeBandingMode,
    warnings: warnings.length > 0 ? warnings : undefined,
  };
}

/**
 * Extracts a workshop Carpentry Joinery & Rafter Cut-Sheet (Karta trasowania ciesielskiego)
 * listing every timber beam, rafter, collar tie, post, and purlin with saw miter angles,
 * bird's-mouth seat cuts, and half-lap/mortise/tenon operations.
 */
export function extractCarpentryJoinerySchedule(
  parts: FurniturePart[]
): CarpentryJoineryScheduleRow[] {
  const rows: CarpentryJoineryScheduleRow[] = [];
  let idx = 0;

  for (const p of parts) {
    if (isCatalogHardwarePart(p) || p.hidden) continue;
    const isTimberOrBeam =
      isLinearStockPart(p) ||
      Boolean(p.joinery && p.joinery.length > 0) ||
      Boolean(p.beamCutStartDeg || p.beamCutEndDeg) ||
      /krokiew|murłat|kalenic|jętka|legar|słup|oczep|miecz|zastrzał|płatew|belka/i.test(p.name);
    if (!isTimberOrBeam) continue;

    idx += 1;
    const dims = [Math.round(p.width), Math.round(p.height), Math.round(p.depth)].sort((a, b) => a - b);
    const secW = dims[0];
    const secH = dims[1];
    const lenMm = dims[2];

    const startDeg = Math.round((p.beamCutStartDeg ?? 0) * 10) / 10;
    const endDeg = Math.round((p.beamCutEndDeg ?? 0) * 10) / 10;

    // Detect bird's-mouth seat cuts on custom rafter polygons
    let birdsmouthSummary = '—';
    if (/krokiew/i.test(p.name) && p.customPolygon && p.customPolygon.length >= 6) {
      const seatDepthApprox = Math.round(secH * 0.25);
      birdsmouthSummary =
        p.customPolygon.length >= 8
          ? `2× zacios (murłata niska + wysoka, gł. ~${seatDepthApprox} mm ≤ 1/3 h)`
          : `1× zacios na murłacie (gł. ~${seatDepthApprox} mm ≤ 1/3 h)`;
    } else if (startDeg !== 0 || endDeg !== 0) {
      birdsmouthSummary = `Cięcia skośne ${startDeg}° / ${endDeg}°`;
    }

    const joineryOps = (p.joinery ?? []).map((j) => {
      const kindLabel =
        j.kind === 'half_lap'
          ? 'Nakładka'
          : j.kind === 'mortise'
            ? 'Gniazdo'
            : j.kind === 'tenon'
              ? 'Czop'
              : 'Zacios';
      const posLabel =
        j.end === 'start'
          ? 'początek'
          : j.end === 'end'
            ? 'koniec'
            : `środek (${j.offsetMm ?? 0} mm)`;
      return `${kindLabel} [${j.face}, ${posLabel}]: ${j.lengthMm}×${j.depthMm} mm`;
    });

    rows.push({
      index: idx,
      partId: p.id,
      partName: p.name,
      materialLabel: getMaterialMeta(p.materialId).shortName,
      sectionLabel: `${secW}×${secH} mm`,
      lengthMm: lenMm,
      startAngleDeg: startDeg,
      endAngleDeg: endDeg,
      birdsmouthSummary,
      joinerySummary: joineryOps.length > 0 ? joineryOps.join('; ') : '—',
    });
  }

  return rows;
}

/**
 * Computes full commercial carpentry quote (sheets + linear timber/steel + cutting + ABS edge banding with waste +
 * CNC machining services + differentiated hardware BOM + labor + margin + VAT).
 */
export function computeCommercialQuote(
  project: FurnitureProject,
  nestingResults: MaterialNestingResult[],
  cutSpecs: Map<string, CarpentryCutSpec>,
  settings: QuoteSettings,
  linearResults?: MaterialLinearResult[]
): CommercialQuoteBreakdown {
  let sheetsCostPln = 0;
  for (const nr of nestingResults) {
    sheetsCostPln += nr.estimatedCostPln;
  }

  const linear = linearResults ?? nestLinearProfiles(project.parts);
  const linearBarsCount = linear.reduce((s, r) => s + r.totalBars, 0);
  const linearProfilesCostPln = linear.reduce((s, r) => s + r.estimatedCostPln, 0);

  let cuttingLinearM = 0;
  let edgeBandingLinearM = 0;
  let hingeCupsCount = 0;
  let flapLiftsCount = 0;
  let ballSlidePairs = 0;
  let undermountSlidePairs = 0;
  let tandemboxSetsCount = 0;
  let handlesCount = 0;
  let tipOnCount = 0;
  let golaLinearMm = 0;
  let slidingDoorsCount = 0;
  let legsCount = 0;
  let adjustableLegsCount = 0;
  let wallHangerSingleCount = 0;
  let mountingRailMm = 0;
  let timberConnectorsCount = 0;
  let postAnchorsCount = 0;
  let ventGrillesCount = 0;
  let plinthSealMm = 0;
  let explicitCountertopBolts = 0;
  let shelfPinsCount = 0;
  let hdfHProfileMm = 0;
  let plinthClipPanelsCount = 0;
  let appliancesCount = 0;
  let appliancesCostPln = 0;

  // CNC & workshop machining counters
  let cutoutsCount = 0;
  let dadoGrooveMm = 0;
  let ledGrooveMm = 0;
  let cncDrilledBoardsCount = 0;
  let miterJointsCount = 0;
  const wallRailGroups = new Set<string>();

  for (const p of project.parts) {
    const catHw = p.catalogHardwareSku ? getCatalogHardwareBySku(p.catalogHardwareSku) : undefined;
    const catCategory = catHw?.category;

    if (p.kind === 'appliance') {
      appliancesCount += 1;
      appliancesCostPln += Math.round(p.appliancePricePln ?? 0);
      continue;
    }
    if (p.hardwareTag === 'timber_connector') {
      if (catCategory !== 'timber_connector') {
        timberConnectorsCount += 1;
      }
      continue;
    }
    if (p.hardwareTag === 'post_anchor') {
      if (catCategory !== 'post_anchor') {
        postAnchorsCount += 1;
      }
      continue;
    }
    if (p.hardwareTag === 'vent_grille') {
      ventGrillesCount += 1;
      continue;
    }
    if (p.hardwareTag === 'countertop_bolt') {
      explicitCountertopBolts += 1;
      continue;
    }
    if (p.hardwareTag === 'h_profile_hdf') {
      hdfHProfileMm += Math.max(p.width, p.height);
      continue;
    }
    if (p.hardwareTag === 'wall_hanger') {
      wallHangerSingleCount += 1;
      if (p.groupId && !wallRailGroups.has(p.groupId)) {
        wallRailGroups.add(p.groupId);
        // Rotation-invariant cabinet width for galvanized wall hanging rail!
        const cfgWidth = project.cabinetConfigs?.[p.groupId]?.widthMm;
        if (cfgWidth && cfgWidth >= 200) {
          mountingRailMm += Math.round(cfgWidth);
        } else {
          const grpParts = project.parts.filter((gp) => gp.groupId === p.groupId);
          const refQuat = getPartQuaternion(p).invert();
          const refPos = new THREE.Vector3(...p.position);
          let minLocalX = Infinity;
          let maxLocalX = -Infinity;
          for (const gp of grpParts) {
            const rel = new THREE.Vector3(...gp.position).sub(refPos).applyQuaternion(refQuat);
            const halfSpan = gp.width / 2;
            minLocalX = Math.min(minLocalX, rel.x - halfSpan);
            maxLocalX = Math.max(maxLocalX, rel.x + halfSpan);
          }
          const span = Number.isFinite(maxLocalX - minLocalX) ? maxLocalX - minLocalX : 600;
          mountingRailMm += Math.max(300, Math.round(span));
        }
      }
      continue;
    }
    if (p.hardwareTag === 'gola_profile') {
      golaLinearMm += Math.max(p.width, p.height);
      continue;
    }
    if (p.hardwareTag === 'tandembox_side') {
      continue;
    }

    const spec = cutSpecs.get(p.id);
    if (spec && !isLinearStockPart(p) && !isCatalogHardwarePart(p)) {
      cuttingLinearM += (spec.sawLenMm + spec.sawWidMm) / 1000;
      edgeBandingLinearM += spec.edgeBandingLinearM;
    }

    // Count 4× Ø5 mm shelf support pins per interior removable shelf
    if (
      p.kind === 'panel' &&
      p.height <= 36 &&
      /półka/i.test(p.name) &&
      !/wieniec|dno|trawers|cokół/i.test(p.name)
    ) {
      shelfPinsCount += 4;
    }

    // Track silicone floor plinth seal & snap-on plinth clips along front floor-resting plinth strips
    if (p.hardwareTag === 'plinth_clip') {
      plinthClipPanelsCount += 1;
    }
    if (
      p.hardwareTag === 'plinth_clip' ||
      /cokół przedni|cokół wentylowany|cokół podcięty/i.test(p.name)
    ) {
      plinthSealMm += Math.max(p.width, p.depth);
    }

    // CNC machining meters & operations
    if (p.cutouts && p.cutouts.length > 0) {
      cutoutsCount += p.cutouts.length;
    }
    if (p.dadoGroove?.enabled && spec) {
      dadoGrooveMm += Math.max(spec.sawLenMm, spec.sawWidMm);
    }
    if (p.ledGroove?.enabled && spec) {
      ledGrooveMm += Math.max(spec.sawLenMm, spec.sawWidMm);
    }
    if (p.system32ShelfHoles || (p.kind === 'door' && p.hingeSide && p.hingeSide !== 'none')) {
      cncDrilledBoardsCount += 1;
    }
    if (p.kind === 'countertop') {
      const meta = getMaterialMeta(p.materialId);
      const stockLen = Math.max(3050, meta.sheetWidthMm || 3050);
      if (p.width > stockLen) {
        miterJointsCount += Math.floor((p.width - 1) / stockLen);
      }
      if (p.miter45?.left) miterJointsCount += 1;
      if (p.miter45?.right) miterJointsCount += 1;
    }

    if (p.kind === 'door') {
      const style = p.handleStyle ?? 'bar';
      if (style === 'tip_on') {
        tipOnCount += 1;
      } else if (style === 'gola_j' && p.handleSide && p.handleSide !== 'none') {
        // Count Gola only if no dedicated physical gola_profile bar exists in this cabinet group
        const hasPhysicalGola =
          Boolean(p.groupId) &&
          project.parts.some((gp) => gp.groupId === p.groupId && gp.hardwareTag === 'gola_profile');
        if (!hasPhysicalGola) {
          golaLinearMm += p.handleSide === 'top' ? p.width : p.height;
        }
      } else if (style === 'bar' && p.handleSide && p.handleSide !== 'none') {
        handlesCount += 1;
      }
      // Eliminate double-counting: skip generic hinge/lift billing when a branded catalog SKU of that category is assigned!
      if (p.hingeSide && p.hingeSide !== 'none' && catCategory !== 'hinge') {
        hingeCupsCount += p.hingeCount ?? (p.height > 1500 ? 4 : p.height > 950 ? 3 : 2);
      }
      if ((p.hingeSide === 'top' || p.hardwareTag === 'flap_door') && catCategory !== 'lift') {
        flapLiftsCount += 1;
      }
      if (p.hardwareTag === 'sliding_door') {
        slidingDoorsCount += 1;
      }
    }

    // Count drawer slide pairs once per drawer (never on drawer_box backs, and skip generic billing if catalog drawer_slide SKU is assigned!)
    if (p.hardwareTag !== 'drawer_box' && catCategory !== 'drawer_slide') {
      if (p.drawerSlideType === 'ball_26mm') ballSlidePairs += 1;
      else if (p.drawerSlideType === 'undermount_blum') undermountSlidePairs += 1;
      else if (p.drawerSlideType === 'tandembox_metabox') tandemboxSetsCount += 1;
    }

    if (p.hardwareTag === 'leg') {
      if (/regulowan|kuchenn|h100|h150/i.test(p.name)) {
        adjustableLegsCount += 1;
      } else {
        legsCount += 1;
      }
    }
  }

  const catalogBom = summarizeCatalogHardwareBom(project.parts);
  const catalogHingesQty = catalogBom.lines
    .filter((l) => l.item.category === 'hinge')
    .reduce((s, l) => s + l.quantity, 0);
  const catalogSlidesQty = catalogBom.lines
    .filter((l) => l.item.category === 'drawer_slide')
    .reduce((s, l) => s + l.quantity, 0);
  const catalogLiftsQty = catalogBom.lines
    .filter((l) => l.item.category === 'lift')
    .reduce((s, l) => s + l.quantity, 0);

  const drawerSlidePairs = ballSlidePairs + undermountSlidePairs + tandemboxSetsCount;
  const wallHangerPairs = Math.ceil(wallHangerSingleCount / 2);
  const mountingRailLinearM = Math.round((mountingRailMm / 1000) * 100) / 100;
  const plinthSealLinearM = Math.round((plinthSealMm / 1000) * 100) / 100;
  const hdfHProfileLinearM = Math.round((hdfHProfileMm / 1000) * 100) / 100;
  const plinthClipsCount =
    plinthClipPanelsCount > 0
      ? Math.max(plinthClipPanelsCount * 2, Math.floor(adjustableLegsCount / 2))
      : 0;
  const smallMountingScrewsCount =
    (hingeCupsCount + catalogHingesQty) * 4 +
    (drawerSlidePairs + catalogSlidesQty) * 8 +
    wallHangerPairs * 6 +
    (flapLiftsCount + catalogLiftsQty) * 4;
  const countertopBoltsCount = explicitCountertopBolts + miterJointsCount * 3;
  const fastenersTotal = project.fasteners.length;
  const golaLinearM = Math.round((golaLinearMm / 1000) * 100) / 100;

  const edgeBandingWastePct = Math.max(0, Math.min(40, settings.edgeBandingWastePct ?? 15));
  const edgeBandingOrderLinearM =
    Math.round(edgeBandingLinearM * (1 + edgeBandingWastePct / 100) * 100) / 100;
  const edgeBandingBreakdown = summarizeEdgeBandingByDecor(
    project.parts,
    cutSpecs,
    edgeBandingWastePct
  );

  const flapLiftPrice = settings.flapLiftPricePln ?? 145;
  const connectorPrice = settings.connectorPricePln ?? 9.5;
  const postAnchorPrice = settings.postAnchorPricePln ?? 38;
  const ventGrillePrice = settings.ventGrillePricePln ?? 29;
  const plinthSealPrice = settings.plinthSealPerMPln ?? 12;
  const countertopBoltPrice = settings.countertopBoltPricePln ?? 8.5;
  const shelfPinPrice = settings.shelfPinPricePln ?? 0.35;
  const hdfHProfilePrice = settings.hdfHProfilePerMPln ?? 8.5;
  const plinthClipPrice = settings.plinthClipPricePln ?? 2.2;
  const smallScrewPrice = settings.smallScrewPricePln ?? 0.12;
  const slideBallPrice = settings.slideBallPricePln ?? 28;
  const slideUndermountPrice = settings.slideUndermountPricePln ?? 160;
  const slideTandemboxPrice = settings.slideTandemboxPricePln ?? 240;
  const adjustableLegPrice = settings.adjustableLegPricePln ?? 4.5;
  const wallHangerPairPrice = settings.wallHangerPairPricePln ?? 26;
  const mountingRailPerMPrice = settings.mountingRailPerMPln ?? 22;

  const dadoGrooveM = Math.round((dadoGrooveMm / 1000) * 100) / 100;
  const ledGrooveM = Math.round((ledGrooveMm / 1000) * 100) / 100;
  const cncMachiningCostPln = Math.round(
    cutoutsCount * (settings.cutoutPricePln ?? 45) +
      dadoGrooveM * (settings.dadoGroovePerMPln ?? 8) +
      ledGrooveM * (settings.ledGroovePerMPln ?? 18) +
      cncDrilledBoardsCount * (settings.cncDrillingPerBoardPln ?? 12) +
      miterJointsCount * (settings.countertopMiterJointPricePln ?? 120)
  );

  const cuttingCostPln = Math.round(cuttingLinearM * settings.cuttingPricePerMbPln);
  const edgeBandingCostPln = Math.round(edgeBandingOrderLinearM * settings.edgeBandingPricePerMbPln);
  const hardwareCostPln = Math.round(
    hingeCupsCount * settings.hingePricePln +
      flapLiftsCount * flapLiftPrice +
      ballSlidePairs * slideBallPrice +
      undermountSlidePairs * slideUndermountPrice +
      tandemboxSetsCount * slideTandemboxPrice +
      handlesCount * settings.handlePricePln +
      tipOnCount * 22 +
      golaLinearM * 68 +
      slidingDoorsCount * 145 +
      legsCount * settings.legPricePln +
      adjustableLegsCount * adjustableLegPrice +
      wallHangerPairs * wallHangerPairPrice +
      mountingRailLinearM * mountingRailPerMPrice +
      timberConnectorsCount * connectorPrice +
      postAnchorsCount * postAnchorPrice +
      ventGrillesCount * ventGrillePrice +
      plinthSealLinearM * plinthSealPrice +
      countertopBoltsCount * countertopBoltPrice +
      shelfPinsCount * shelfPinPrice +
      hdfHProfileLinearM * hdfHProfilePrice +
      plinthClipsCount * plinthClipPrice +
      smallMountingScrewsCount * smallScrewPrice +
      fastenersTotal * settings.fastenerPricePln +
      appliancesCostPln +
      catalogBom.totalPln
  );
  const workshopLaborCostPln = Math.round(settings.laborHours * settings.laborRatePln);
  const installationCostPln = Math.round(
    (settings.installationHours ?? 0) * (settings.installationRatePln ?? 140)
  );
  const transportCostPln = Math.round(settings.transportCostPln ?? 0);
  const laborCostPln = workshopLaborCostPln + installationCostPln + transportCostPln;
  const subtotalPln =
    sheetsCostPln +
    linearProfilesCostPln +
    cuttingCostPln +
    edgeBandingCostPln +
    cncMachiningCostPln +
    hardwareCostPln +
    laborCostPln;
  const marginPln = Math.round(subtotalPln * (settings.marginPercent / 100));
  const netTotalPln = subtotalPln + marginPln;
  const vatPln = Math.round(netTotalPln * (settings.vatPercent / 100));
  const grossTotalPln = netTotalPln + vatPln;

  return {
    hardware: {
      hingeCupsCount,
      flapLiftsCount,
      drawerSlidePairs,
      ballSlidePairs,
      undermountSlidePairs,
      tandemboxSetsCount,
      handlesCount,
      tipOnCount,
      golaLinearM,
      slidingDoorsCount,
      legsCount,
      adjustableLegsCount,
      wallHangerPairs,
      mountingRailLinearM,
      timberConnectorsCount,
      postAnchorsCount,
      ventGrillesCount,
      plinthSealLinearM,
      countertopBoltsCount,
      shelfPinsCount,
      hdfHProfileLinearM,
      plinthClipsCount,
      smallMountingScrewsCount,
      fastenersTotal,
      appliancesCount,
      appliancesCostPln,
      catalogHardwareLines: catalogBom.lines,
      catalogHardwareCostPln: catalogBom.totalPln,
    },
    sheetsCostPln,
    linearBarsCount,
    linearProfilesCostPln,
    cuttingLinearM: Math.round(cuttingLinearM * 10) / 10,
    cuttingCostPln,
    edgeBandingLinearM: Math.round(edgeBandingLinearM * 100) / 100,
    edgeBandingOrderLinearM,
    edgeBandingWastePct,
    edgeBandingCostPln,
    edgeBandingBreakdown,
    cncMachining: {
      cutoutsCount,
      dadoGrooveM,
      ledGrooveM,
      cncDrilledBoardsCount,
      miterJointsCount,
    },
    cncMachiningCostPln,
    hardwareCostPln,
    workshopLaborCostPln,
    installationCostPln,
    transportCostPln,
    laborCostPln,
    subtotalPln,
    marginPln,
    netTotalPln,
    vatPln,
    grossTotalPln,
  };
}

/**
 * Generates a standards-compliant AutoCAD R12 ASCII DXF file containing all project boards
 * arranged in a clean 2D production grid with dedicated CAD/CNC layers:
 *   OUTLINE (board contours & rounded corners), CUTOUT (internal holes), DRILL (screw/hinge circles),
 *   GROOVE (dado back grooves), TEXT (part index & dimensions).
 */
export function generateProjectDxf(
  parts: FurniturePart[],
  fasteners: Fastener[]
): string {
  const lines: string[] = [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$INSUNITS', '70', '4', // Millimeters
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'ENTITIES',
  ];

  const addLine = (layer: string, x1: number, y1: number, x2: number, y2: number) => {
    lines.push(
      '0', 'LINE',
      '8', layer,
      '10', x1.toFixed(2),
      '20', y1.toFixed(2),
      '11', x2.toFixed(2),
      '21', y2.toFixed(2)
    );
  };

  const addCircle = (layer: string, cx: number, cy: number, r: number) => {
    lines.push(
      '0', 'CIRCLE',
      '8', layer,
      '10', cx.toFixed(2),
      '20', cy.toFixed(2),
      '40', r.toFixed(2)
    );
  };

  const addText = (layer: string, x: number, y: number, height: number, text: string) => {
    const clean = text.replace(/[^\x20-\x7E]/g, (ch) => {
      const map: Record<string, string> = {
        ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z',
        Ą: 'A', Ć: 'C', Ę: 'E', Ł: 'L', Ń: 'N', Ó: 'O', Ś: 'S', Ź: 'Z', Ż: 'Z',
        Ø: 'fi', '×': 'x', '—': '-',
      };
      return map[ch] ?? '';
    });
    lines.push(
      '0', 'TEXT',
      '8', layer,
      '10', x.toFixed(2),
      '20', y.toFixed(2),
      '40', height.toFixed(1),
      '1', clean
    );
  };

  let cursorX = 0;
  let cursorY = 0;
  let rowMaxH = 0;
  const maxRowW = 3600;
  const gap = 120;

  parts.filter((p) => p.kind !== 'appliance').forEach((part, idx) => {
    const map = extractBoardDrillingMap(part, parts, fasteners);
    const w = map.faceWidthMm;
    const h = map.faceHeightMm;

    if (cursorX > 0 && cursorX + w > maxRowW) {
      cursorX = 0;
      cursorY += rowMaxH + gap;
      rowMaxH = 0;
    }

    const ox = cursorX;
    const oy = cursorY;

    // 1. Outer contour on layer OUTLINE (exact polygon for sloped trapezoids & custom 2D shapes!)
    const outlinePts = getBoardOutline2D(part, w, h);
    for (let i = 0; i < outlinePts.length; i++) {
      const [x1, y1] = outlinePts[i];
      const [x2, y2] = outlinePts[(i + 1) % outlinePts.length];
      addLine('OUTLINE', ox + x1, oy + y1, ox + x2, oy + y2);
    }

    // 2. Internal cutouts on layer CUTOUT (open-edge cutouts are already carved in OUTLINE)
    for (const c of map.cutouts) {
      if (c.openEdge && c.openEdge !== 'none') continue;
      const cx = ox + w / 2 + c.xMm;
      const cy = oy + h / 2 + c.yMm;
      if (c.shape === 'circle') {
        addCircle('CUTOUT', cx, cy, (c.diameterMm ?? c.widthMm) / 2);
      } else if (c.shape === 'arch' || c.shape === 'oval') {
        const cPts = getCutoutOutlinePointsMm(c, w, h, 24);
        for (let i = 0; i < cPts.length; i++) {
          const [x1, y1] = cPts[i];
          const [x2, y2] = cPts[(i + 1) % cPts.length];
          addLine('CUTOUT', ox + w / 2 + x1, oy + h / 2 + y1, ox + w / 2 + x2, oy + h / 2 + y2);
        }
      } else {
        const hw = c.widthMm / 2;
        const hh = c.heightMm / 2;
        addLine('CUTOUT', cx - hw, cy - hh, cx + hw, cy - hh);
        addLine('CUTOUT', cx + hw, cy - hh, cx + hw, cy + hh);
        addLine('CUTOUT', cx + hw, cy + hh, cx - hw, cy + hh);
        addLine('CUTOUT', cx - hw, cy + hh, cx - hw, cy - hh);
      }
    }

    // 2b. Interior CSG polygon holes (customHoles) on layer CUTOUT
    const customHoleRings = getBoardCustomHoles2D(part, w, h);
    for (const ring of customHoleRings) {
      for (let i = 0; i < ring.length; i++) {
        const [x1, y1] = ring[i];
        const [x2, y2] = ring[(i + 1) % ring.length];
        addLine('CUTOUT', ox + x1, oy + y1, ox + x2, oy + y2);
      }
    }

    // 3. Drill holes on layer DRILL
    for (const hole of map.holes) {
      addCircle('DRILL', ox + hole.xMm, oy + hole.yMm, Math.max(1.5, hole.diameterMm / 2));
    }

    // 4. Dado groove on layer GROOVE (respects vertical side wall X-axis vs horizontal Y-axis)
    const groove = getDadoGrooveLine2D(part, map.thinAxis, w, h);
    if (groove) {
      addLine('GROOVE', ox + groove.x1, oy + groove.y1, ox + groove.x2, oy + groove.y2);
    }

    // 4b. Recessed LED channel on layer LED_GROOVE
    const led = getLedGrooveLine2D(part, map.thinAxis, w, h);
    if (led) {
      addLine('LED_GROOVE', ox + led.x1, oy + led.y1, ox + led.x2, oy + led.y2);
    }

    // 5. Part label on layer TEXT
    addText(
      'TEXT',
      ox + 12,
      oy + h + 18,
      20,
      `#${idx + 1} ${part.name} (${w}x${h}x${map.thicknessMm}mm)`
    );

    cursorX += w + gap;
    rowMaxH = Math.max(rowMaxH, h + 60);
  });

  lines.push('0', 'ENDSEC', '0', 'EOF');
  return lines.join('\n');
}

function getPartLocalVertices3D(part: FurniturePart): THREE.Vector3[] {
  const hw = part.width / 2;
  const hh = part.height / 2;
  const hd = part.depth / 2;

  if (part.kind === 'custom' && part.archBeam) {
    const poly = buildArchBeamPolygon2D(
      part.width,
      part.height,
      Math.max(10, part.archBeam.beamWidthMm),
      part.archBeam.style,
      24
    );
    const verts: THREE.Vector3[] = [];
    for (const [lx, ly] of poly) {
      verts.push(new THREE.Vector3(lx, ly, -hd), new THREE.Vector3(lx, ly, hd));
    }
    return verts;
  }

  if (part.kind === 'custom' && part.customPolygon && part.customPolygon.length >= 3) {
    const pts = part.customPolygon;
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
    const rawW = Math.max(1, maxX - minX);
    const rawH = Math.max(1, maxY - minY);
    const verts: THREE.Vector3[] = [];
    for (const [px, py] of pts) {
      const lx = ((px - minX) / rawW - 0.5) * part.width;
      const ly = ((py - minY) / rawH - 0.5) * part.height;
      verts.push(new THREE.Vector3(lx, ly, -hd), new THREE.Vector3(lx, ly, hd));
    }
    return verts;
  }

  if (part.kind === 'sloped') {
    const yBL = -hh + Math.max(0, Math.min(part.height - 20, part.slopeBottomLeft ?? 0));
    const yBR = -hh + Math.max(0, Math.min(part.height - 20, part.slopeBottomRight ?? 0));
    const yTL = Math.max(yBL + 20, hh - Math.max(0, part.slopeTopLeft ?? 0));
    const yTR = Math.max(yBR + 20, hh - Math.max(0, part.slopeTopRight ?? 0));
    return [
      new THREE.Vector3(-hw, yBL, -hd),
      new THREE.Vector3(hw, yBR, -hd),
      new THREE.Vector3(hw, yTR, -hd),
      new THREE.Vector3(-hw, yTL, -hd),
      new THREE.Vector3(-hw, yBL, hd),
      new THREE.Vector3(hw, yBR, hd),
      new THREE.Vector3(hw, yTR, hd),
      new THREE.Vector3(-hw, yTL, hd),
    ];
  }

  return [
    new THREE.Vector3(-hw, -hh, -hd),
    new THREE.Vector3(hw, -hh, -hd),
    new THREE.Vector3(hw, hh, -hd),
    new THREE.Vector3(-hw, hh, -hd),
    new THREE.Vector3(-hw, -hh, hd),
    new THREE.Vector3(hw, -hh, hd),
    new THREE.Vector3(hw, hh, hd),
    new THREE.Vector3(-hw, hh, hd),
  ];
}

function convexHull2D(points: [number, number][]): [number, number][] {
  if (points.length <= 3) return points;
  const sorted = [...points].sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] - b[0]));
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

  const lower: [number, number][] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

/**
 * Builds crisp 2D Orthographic Projection SVGs (Front XY, Side ZY, Top XZ) of the whole furniture piece.
 * Projects exact 3D vertices + 2D convex hull so rotated roofs, tilted shelves, and sloped panels draw accurately.
 */
export function buildOrthographicSvg(
  parts: FurniturePart[],
  view: 'front' | 'back' | 'side' | 'top' | 'section_x' | 'section_z'
): string {
  const visibleParts = parts.filter((p) => !p.hidden);
  if (visibleParts.length === 0) {
    return '<svg viewBox="0 0 200 120" xmlns="http://www.w3.org/2000/svg"></svg>';
  }

  // Compute global project center for cross-section slicing planes
  let gMinX = Infinity,
    gMaxX = -Infinity,
    gMinZ = Infinity,
    gMaxZ = -Infinity;
  const partBoxes = new Map<string, ReturnType<typeof getPartWorldBox>>();
  for (const p of visibleParts) {
    const b = getPartWorldBox(p);
    partBoxes.set(p.id, b);
    if (b.minX < gMinX) gMinX = b.minX;
    if (b.maxX > gMaxX) gMaxX = b.maxX;
    if (b.minZ < gMinZ) gMinZ = b.minZ;
    if (b.maxZ > gMaxZ) gMaxZ = b.maxZ;
  }
  const midX = (gMinX + gMaxX) / 2;
  const midZ = (gMinZ + gMaxZ) / 2;
  const isSection = view === 'section_x' || view === 'section_z';

  const activeParts = isSection
    ? visibleParts.filter((p) => {
        const b = partBoxes.get(p.id)!;
        if (view === 'section_x') return b.minX <= midX + 2 && b.maxX >= midX - 2;
        return b.minZ <= midZ + 2 && b.maxZ >= midZ - 2;
      })
    : visibleParts;

  const drawParts = activeParts.length > 0 ? activeParts : visibleParts;

  let minU = Infinity,
    maxU = -Infinity,
    minV = Infinity,
    maxV = -Infinity;

  const rawBreaksU: number[] = [];
  const rawBreaksV: number[] = [];

  const shapes = drawParts.map((part) => {
    const quat = getPartQuaternion(part);
    const pos = new THREE.Vector3(...part.position);
    let pMinU = Infinity,
      pMaxU = -Infinity,
      pMinV = Infinity,
      pMaxV = -Infinity;
    const projected: [number, number][] = getPartLocalVertices3D(part).map((v) => {
      const w = v.applyQuaternion(quat).add(pos);
      const u =
        view === 'side' || view === 'section_x'
          ? w.z
          : view === 'back'
          ? -w.x
          : w.x;
      const vv = view === 'top' ? w.z : w.y;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (vv < minV) minV = vv;
      if (vv > maxV) maxV = vv;
      if (u < pMinU) pMinU = u;
      if (u > pMaxU) pMaxU = u;
      if (vv < pMinV) pMinV = vv;
      if (vv > pMaxV) pMaxV = vv;
      return [u, vv];
    });
    if (pMaxU - pMinU >= 25) {
      rawBreaksU.push(pMinU, pMaxU);
    }
    if (pMaxV - pMinV >= 25) {
      rawBreaksV.push(pMinV, pMaxV);
    }
    const hull = convexHull2D(projected);
    return { part, hull };
  });

  const spanU = Math.max(100, maxU - minU);
  const spanV = Math.max(100, maxV - minV);
  const pad = Math.max(210, Math.max(spanU, spanV) * 0.22);
  const vbW = spanU + pad * 2;
  const vbH = spanV + pad * 2;
  const sw = Math.max(2, Math.max(spanU, spanV) * 0.0036);
  const fs = Math.max(22, Math.max(spanU, spanV) * 0.036);
  const tick = Math.max(10, sw * 3.5);

  const mapU = (u: number) => pad + (u - minU);
  const mapV = (v: number) => (view === 'top' ? pad + (v - minV) : pad + (maxV - v));

  // Build deduplicated structural dimension chain breaks (max 5 clean segments per axis)
  const buildChain = (raw: number[], lo: number, hi: number): number[] => {
    const sorted = [...raw, lo, hi].sort((a, b) => a - b);
    const merged: number[] = [];
    const tol = Math.max(18, (hi - lo) * 0.045);
    for (const v of sorted) {
      if (merged.length === 0 || v - merged[merged.length - 1] > tol) {
        merged.push(v);
      }
    }
    if (merged.length > 0) {
      merged[0] = lo;
      merged[merged.length - 1] = hi;
    }
    if (merged.length > 6) {
      return [lo, hi];
    }
    return merged;
  };

  const chainU = buildChain(rawBreaksU, minU, maxU);
  const chainV = buildChain(rawBreaksV, minV, maxV);

  const hatchStep = Math.max(14, Math.round(Math.max(spanU, spanV) * 0.02));
  const defs = `<defs>
    <pattern id="hatch-wood-${view}" width="${hatchStep}" height="${hatchStep}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="${hatchStep}" height="${hatchStep}" fill="#FEF3C7" />
      <line x1="0" y1="0" x2="0" y2="${hatchStep}" stroke="#B45309" stroke-width="${(sw * 0.85).toFixed(1)}" stroke-opacity="0.55" />
    </pattern>
    <pattern id="hatch-insul-${view}" width="${hatchStep * 1.4}" height="${hatchStep * 1.4}" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
      <rect width="${hatchStep * 1.4}" height="${hatchStep * 1.4}" fill="#F0F9FF" />
      <line x1="0" y1="0" x2="0" y2="${hatchStep * 1.4}" stroke="#0284C7" stroke-width="${(sw * 0.8).toFixed(1)}" stroke-opacity="0.5" />
      <line x1="0" y1="0" x2="${hatchStep * 1.4}" y2="0" stroke="#0284C7" stroke-width="${(sw * 0.8).toFixed(1)}" stroke-opacity="0.5" />
    </pattern>
  </defs>`;

  const bodyPolys = shapes
    .map(({ part, hull }) => {
      let fill = '#F8FAFC';
      if (isSection) {
        if (part.materialId === 'styrofoam_eps' || part.materialId === 'mineral_wool') {
          fill = `url(#hatch-insul-${view})`;
        } else if (part.hardwareTag === 'timber_connector' || part.materialId === 'steel_black' || part.materialId === 'steel_galv') {
          fill = '#94A3B8';
        } else {
          fill = `url(#hatch-wood-${view})`;
        }
      } else {
        fill =
          part.materialId === 'styrofoam_eps' || part.materialId === 'mineral_wool'
            ? '#E0F2FE'
            : part.kind === 'door'
              ? '#FDE68A'
              : part.kind === 'countertop'
                ? '#E5E7EB'
                : part.kind === 'profile'
                  ? '#CBD5E1'
                  : '#F8FAFC';
      }
      const ptsStr = hull
        .map(([u, v]) => `${mapU(u).toFixed(1)},${mapV(v).toFixed(1)}`)
        .join(' ');
      return `<polygon points="${ptsStr}" fill="${fill}" fill-opacity="${isSection ? '0.92' : '0.78'}" stroke="#18181B" stroke-width="${(isSection ? sw * 1.25 : sw).toFixed(1)}" stroke-linejoin="round" />`;
    })
    .join('');

  // Horizontal dimension chains (inner bay chain + outer total dimension)
  const innerDimY = pad + spanV + pad * 0.28;
  const outerDimY = pad + spanV + pad * 0.64;
  let chainUHtml = '';
  if (chainU.length > 2) {
    for (let i = 0; i < chainU.length - 1; i++) {
      const x1 = mapU(chainU[i]);
      const x2 = mapU(chainU[i + 1]);
      const segMm = Math.round(chainU[i + 1] - chainU[i]);
      if (segMm < 10) continue;
      chainUHtml += `<line x1="${x1.toFixed(1)}" y1="${(pad + spanV + sw * 2).toFixed(1)}" x2="${x1.toFixed(1)}" y2="${(innerDimY + tick).toFixed(1)}" stroke="#94A3B8" stroke-width="${(sw * 0.6).toFixed(1)}" />`;
      chainUHtml += `<line x1="${x1.toFixed(1)}" y1="${innerDimY.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${innerDimY.toFixed(1)}" stroke="#0284C7" stroke-width="${(sw * 0.85).toFixed(1)}" />`;
      chainUHtml += `<line x1="${(x1 - tick * 0.5).toFixed(1)}" y1="${(innerDimY + tick * 0.5).toFixed(1)}" x2="${(x1 + tick * 0.5).toFixed(1)}" y2="${(innerDimY - tick * 0.5).toFixed(1)}" stroke="#0284C7" stroke-width="${sw.toFixed(1)}" />`;
      if (x2 - x1 > fs * 1.8) {
        chainUHtml += `<text x="${((x1 + x2) / 2).toFixed(1)}" y="${(innerDimY - fs * 0.25).toFixed(1)}" text-anchor="middle" fill="#0369A1" font-size="${(fs * 0.78).toFixed(0)}" font-family="monospace" font-weight="600">${segMm}</text>`;
      }
    }
    const lastX = mapU(chainU[chainU.length - 1]);
    chainUHtml += `<line x1="${lastX.toFixed(1)}" y1="${(pad + spanV + sw * 2).toFixed(1)}" x2="${lastX.toFixed(1)}" y2="${(innerDimY + tick).toFixed(1)}" stroke="#94A3B8" stroke-width="${(sw * 0.6).toFixed(1)}" />`;
    chainUHtml += `<line x1="${(lastX - tick * 0.5).toFixed(1)}" y1="${(innerDimY + tick * 0.5).toFixed(1)}" x2="${(lastX + tick * 0.5).toFixed(1)}" y2="${(innerDimY - tick * 0.5).toFixed(1)}" stroke="#0284C7" stroke-width="${sw.toFixed(1)}" />`;
  }

  // Vertical dimension chain (inner + outer)
  const innerDimX = pad + spanU + pad * 0.28;
  const outerDimX = pad + spanU + pad * 0.62;
  let chainVHtml = '';
  if (chainV.length > 2) {
    for (let i = 0; i < chainV.length - 1; i++) {
      const y1 = mapV(chainV[i]);
      const y2 = mapV(chainV[i + 1]);
      const segMm = Math.round(chainV[i + 1] - chainV[i]);
      if (segMm < 10) continue;
      chainVHtml += `<line x1="${(pad + spanU + sw * 2).toFixed(1)}" y1="${y1.toFixed(1)}" x2="${(innerDimX + tick).toFixed(1)}" y2="${y1.toFixed(1)}" stroke="#94A3B8" stroke-width="${(sw * 0.6).toFixed(1)}" />`;
      chainVHtml += `<line x1="${innerDimX.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${innerDimX.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#0284C7" stroke-width="${(sw * 0.85).toFixed(1)}" />`;
      if (Math.abs(y2 - y1) > fs * 1.1) {
        chainVHtml += `<text x="${(innerDimX + fs * 0.2).toFixed(1)}" y="${((y1 + y2) / 2 + fs * 0.25).toFixed(1)}" text-anchor="start" fill="#0369A1" font-size="${(fs * 0.74).toFixed(0)}" font-family="monospace" font-weight="600">${segMm}</text>`;
      }
    }
  }

  return `<svg viewBox="0 0 ${vbW.toFixed(0)} ${vbH.toFixed(0)}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;max-height:240px;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:8px;">
    ${defs}
    ${bodyPolys}
    ${chainUHtml}
    ${chainVHtml}
    <line x1="${pad}" y1="${outerDimY.toFixed(1)}" x2="${(pad + spanU).toFixed(1)}" y2="${outerDimY.toFixed(1)}" stroke="#D97706" stroke-width="${sw.toFixed(1)}" />
    <line x1="${(pad - tick * 0.6).toFixed(1)}" y1="${(outerDimY + tick * 0.6).toFixed(1)}" x2="${(pad + tick * 0.6).toFixed(1)}" y2="${(outerDimY - tick * 0.6).toFixed(1)}" stroke="#D97706" stroke-width="${(sw * 1.2).toFixed(1)}" />
    <line x1="${(pad + spanU - tick * 0.6).toFixed(1)}" y1="${(outerDimY + tick * 0.6).toFixed(1)}" x2="${(pad + spanU + tick * 0.6).toFixed(1)}" y2="${(outerDimY - tick * 0.6).toFixed(1)}" stroke="#D97706" stroke-width="${(sw * 1.2).toFixed(1)}" />
    <text x="${(pad + spanU / 2).toFixed(1)}" y="${(outerDimY + fs * 1.02).toFixed(1)}" text-anchor="middle" fill="#18181B" font-size="${fs.toFixed(0)}" font-family="monospace" font-weight="700">${Math.round(spanU)} mm</text>
    <line x1="${outerDimX.toFixed(1)}" y1="${pad}" x2="${outerDimX.toFixed(1)}" y2="${(pad + spanV).toFixed(1)}" stroke="#D97706" stroke-width="${sw.toFixed(1)}" />
    <text x="${(outerDimX + fs * 0.26).toFixed(1)}" y="${(pad + spanV / 2 + fs * 0.3).toFixed(1)}" text-anchor="start" fill="#18181B" font-size="${fs.toFixed(0)}" font-family="monospace" font-weight="700">${Math.round(spanV)} mm</text>
  </svg>`;
}

const PDF_NEST_COLORS = [
  '#D97706',
  '#0284C7',
  '#059669',
  '#7C3AED',
  '#DB2777',
  '#EA580C',
  '#0D9488',
  '#4F46E5',
];

function buildPdfNestingSectionHtml(
  nestingResults: MaterialNestingResult[],
  linearResults: MaterialLinearResult[]
): string {
  if (nestingResults.length === 0 && linearResults.length === 0) return '';

  const sheetsHtml = nestingResults
    .map((nr) => {
      const meta = getMaterialMeta(nr.materialId);
      const sheetSvgs = nr.sheets
        .map((sheet) => {
          const w = sheet.sheetWidthMm;
          const h = sheet.sheetHeightMm;
          const pieces = sheet.placements
            .map((pl, idx) => {
              const color = pl.oversized
                ? '#DC2626'
                : PDF_NEST_COLORS[idx % PDF_NEST_COLORS.length];
              const fontSize = Math.max(24, Math.min(54, Math.min(pl.wMm, pl.hMm) * 0.22));
              const showDims = pl.wMm >= 140 && pl.hMm >= 90;
              return `<g>
                <rect x="${pl.xMm}" y="${pl.yMm}" width="${pl.wMm}" height="${pl.hMm}" fill="${color}" fill-opacity="0.18" stroke="${color}" stroke-width="5" />
                <text x="${pl.xMm + pl.wMm / 2}" y="${pl.yMm + pl.hMm / 2 - (showDims ? fontSize * 0.25 : 0)}" text-anchor="middle" dominant-baseline="middle" fill="#18181B" font-size="${fontSize.toFixed(0)}" font-family="monospace" font-weight="700">#${pl.labelIndex}</text>
                ${
                  showDims
                    ? `<text x="${pl.xMm + pl.wMm / 2}" y="${pl.yMm + pl.hMm / 2 + fontSize * 0.78}" text-anchor="middle" dominant-baseline="middle" fill="#3F3F46" font-size="${(fontSize * 0.62).toFixed(0)}" font-family="monospace">${pl.wMm}×${pl.hMm}${pl.rotated ? ' ↻' : ''}</text>`
                    : ''
                }
              </g>`;
            })
            .join('');

          return `<div class="nest-card">
            <div class="nest-head">
              <strong>${escapeHtml(meta.name)} (${nr.thicknessMm} mm) — ${sheet.isOffcut ? `<span style="background:#059669;color:#fff;padding:1px 5px;border-radius:3px;font-size:10px;margin-right:4px;">ODPAD</span>${escapeHtml(sheet.offcutLabel || 'Resztka z magazynu')}` : `Arkusz #${sheet.sheetIndex}`}</strong>
              <span>${w} × ${h} mm · ${sheet.placements.length} szt. · Odpad ${sheet.wastePercent}%${nr.grainLocked ? ' · Słój →' : ''}</span>
            </div>
            <svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;max-height:200px;background:#FAFAFA;border:1px solid #D4D4D8;border-radius:4px;">
              <rect x="0" y="0" width="${w}" height="${h}" fill="#F4F4F5" stroke="#52525B" stroke-width="6" />
              ${pieces}
            </svg>
          </div>`;
        })
        .join('');
      return sheetSvgs;
    })
    .join('');

  const barsHtml = linearResults
    .map((lr) => {
      const meta = getMaterialMeta(lr.materialId);
      return lr.bars
        .map((bar) => {
          const L = bar.stockLengthMm;
          const barH = 260;
          const cutsSvg = bar.cuts
            .map((c, idx) => {
              const color = c.oversized
                ? '#DC2626'
                : PDF_NEST_COLORS[idx % PDF_NEST_COLORS.length];
              return `<g>
                <rect x="${c.startMm}" y="30" width="${c.lengthMm}" height="${barH - 60}" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="8" />
                <text x="${c.startMm + c.lengthMm / 2}" y="${barH / 2 - 14}" text-anchor="middle" fill="#18181B" font-size="68" font-family="monospace" font-weight="700">#${c.labelIndex}</text>
                <text x="${c.startMm + c.lengthMm / 2}" y="${barH / 2 + 54}" text-anchor="middle" fill="#3F3F46" font-size="54" font-family="monospace">${c.lengthMm} mm</text>
              </g>`;
            })
            .join('');
          return `<div class="nest-card">
            <div class="nest-head">
              <strong>${escapeHtml(meta.name)} (${lr.profileSectionLabel}) — Sztanga 1D #${bar.barIndex}</strong>
              <span>Sztanga ${L} mm · Wykorzystano ${bar.usedMm} mm · Odpad ${bar.wasteMm} mm (${bar.wastePercent}%)</span>
            </div>
            <svg viewBox="0 0 ${L} ${barH}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;max-height:64px;background:#FAFAFA;border:1px solid #D4D4D8;border-radius:4px;">
              <rect x="0" y="20" width="${L}" height="${barH - 40}" fill="#F4F4F5" stroke="#52525B" stroke-width="8" />
              ${cutsSvg}
            </svg>
          </div>`;
        })
        .join('');
    })
    .join('');

  return `<div class="page-break"></div>
  <h2>4. Mapy rozkroju 2D (arkusze) i 1D (sztangi liniowe)</h2>
  ${sheetsHtml}
  ${barsHtml}`;
}

/**
 * Generates a complete, workshop-ready printable Technical Documentation & Client Offer PDF pack
 * via a hidden iframe (never triggers blocked window.open popups).
 */
export function printTechnicalDocumentation(params: {
  project: FurnitureProject;
  cutSpecs: Map<string, CarpentryCutSpec>;
  nestingResults: MaterialNestingResult[];
  linearResults?: MaterialLinearResult[];
  quote: CommercialQuoteBreakdown;
  quoteSettings: QuoteSettings;
  kerfMm: number;
  snapshotDataUrl: string | null;
}) {
  const { project, cutSpecs, nestingResults, quote, quoteSettings, kerfMm, snapshotDataUrl } = params;
  const linearResults = params.linearResults ?? nestLinearProfiles(project.parts, kerfMm);
  const overall = getProjectDimensionsMm(project.parts);
  const dateStr = new Date().toLocaleDateString('pl-PL');

  const frontSvg = buildOrthographicSvg(project.parts, 'front');
  const sideSvg = buildOrthographicSvg(project.parts, 'side');
  const topSvg = buildOrthographicSvg(project.parts, 'top');

  const boardParts = project.parts.filter((p) => p.kind !== 'appliance');
  const drillingMaps = boardParts
    .map((p, idx) => ({ idx: idx + 1, map: extractBoardDrillingMap(p, project.parts, project.fasteners) }))
    .filter(
      (item) =>
        item.map.holes.length > 0 ||
        item.map.cutouts.length > 0 ||
        Boolean(item.map.part.customHoles?.length) ||
        Boolean(item.map.part.archBeam) ||
        item.map.part.dadoGroove?.enabled ||
        item.map.part.ledGroove?.enabled
    );

  const weightSummary = computeProjectWeightSummary(project.parts);

  const cutRowsHtml = boardParts
    .map((p, i) => {
      const spec = cutSpecs.get(p.id);
      const isProfile = p.kind === 'profile';
      const sortedProfileDims = isProfile
        ? [Math.round(p.width), Math.round(p.height), Math.round(p.depth)].sort((a, b) => a - b)
        : null;
      const machiningNotes: string[] = [];
      const sawAngles = computeSawCutAngles(p);
      if (sawAngles.length > 0) machiningNotes.push(`Skos ${sawAngles.map((a) => `${a.interiorDeg}°`).join('/')}`);
      if (p.cornerRadiusMm) machiningNotes.push(`R${p.cornerRadiusMm}`);
      if (p.cutouts?.length) machiningNotes.push(`${p.cutouts.length} wyc.`);
      if (p.dadoGroove?.enabled) machiningNotes.push(`Nut ${p.dadoGroove.widthMm}×${p.dadoGroove.depthMm}`);
      if (p.ledGroove?.enabled) machiningNotes.push(`Frez LED ${p.ledGroove.widthMm}×${p.ledGroove.depthMm}`);
      if (p.hingeSide && p.hingeSide !== 'none') machiningNotes.push(`Zawias Ø35 (${p.hingeCount ?? 2} szt)`);
      const finishedDim = isProfile && sortedProfileDims
        ? `Profil ${sortedProfileDims[0]}×${sortedProfileDims[1]} × ${sortedProfileDims[2]}`
        : spec
          ? `${spec.grainLenMm} × ${spec.crossWidMm} × ${spec.thicknessMm}`
          : `${p.width} × ${p.height} × ${p.depth}`;
      const sawDim = isProfile && sortedProfileDims
        ? `1D: ${sortedProfileDims[2]} mm`
        : spec
          ? `${spec.sawLenMm} × ${spec.sawWidMm}`
          : '-';
      const kg = computePartWeightKg(p);
      return `<tr>
        <td>${i + 1}</td>
        <td><strong>${escapeHtml(p.name)}</strong></td>
        <td>${escapeHtml(getMaterialMeta(p.materialId).shortName)}</td>
        <td class="num">${finishedDim}</td>
        <td class="num">${sawDim}</td>
        <td class="num">${isProfile ? '—' : spec ? escapeHtml(spec.edgeBandingLabel) : 'Brak'}</td>
        <td class="num">${kg.toFixed(1)} kg</td>
        <td>${escapeHtml(machiningNotes.join(', ') || '—')}</td>
      </tr>`;
    })
    .join('');

  const nestingSectionHtml = buildPdfNestingSectionHtml(nestingResults, linearResults);

  const drillCardsHtml = drillingMaps
    .map(({ idx, map }) => {
      const pad = 65;
      const vw = map.faceWidthMm + pad * 2;
      const vh = map.faceHeightMm + pad * 2;
      const fs = Math.max(18, Math.max(map.faceWidthMm, map.faceHeightMm) * 0.036);
      const outlinePts = getBoardOutline2D(map.part, map.faceWidthMm, map.faceHeightMm)
        .map(([x, y]) => `${(pad + x).toFixed(1)},${(pad + map.faceHeightMm - y).toFixed(1)}`)
        .join(' ');
      const groove = getDadoGrooveLine2D(map.part, map.thinAxis, map.faceWidthMm, map.faceHeightMm);
      const grooveSvg = groove
        ? `<line x1="${(pad + groove.x1).toFixed(1)}" y1="${(pad + map.faceHeightMm - groove.y1).toFixed(1)}" x2="${(pad + groove.x2).toFixed(1)}" y2="${(pad + map.faceHeightMm - groove.y2).toFixed(1)}" stroke="#0284C7" stroke-width="${Math.max(4, groove.widthMm)}" stroke-dasharray="14 8" />`
        : '';
      const led = getLedGrooveLine2D(map.part, map.thinAxis, map.faceWidthMm, map.faceHeightMm);
      const ledSvg = led
        ? `<line x1="${(pad + led.x1).toFixed(1)}" y1="${(pad + map.faceHeightMm - led.y1).toFixed(1)}" x2="${(pad + led.x2).toFixed(1)}" y2="${(pad + map.faceHeightMm - led.y2).toFixed(1)}" stroke="#F59E0B" stroke-width="${Math.max(6, led.widthMm)}" stroke-linecap="butt" opacity="0.85" />`
        : '';
      const cutoutsSvg = map.cutouts
        .filter((c) => !c.openEdge || c.openEdge === 'none')
        .map((c) => {
          const cx = pad + map.faceWidthMm / 2 + c.xMm;
          const cy = pad + map.faceHeightMm - (map.faceHeightMm / 2 + c.yMm);
          if (c.shape === 'circle') {
            return `<circle cx="${cx}" cy="${cy}" r="${(c.diameterMm ?? c.widthMm) / 2}" fill="#FEF2F2" stroke="#DC2626" stroke-width="3" stroke-dasharray="10 6" />`;
          }
          if (c.shape === 'arch' || c.shape === 'oval') {
            const pts = getCutoutOutlinePointsMm(c, map.faceWidthMm, map.faceHeightMm, 24)
              .map(
                ([px, py]) =>
                  `${(pad + map.faceWidthMm / 2 + px).toFixed(1)},${(pad + map.faceHeightMm - (map.faceHeightMm / 2 + py)).toFixed(1)}`
              )
              .join(' ');
            return `<polygon points="${pts}" fill="#FEF2F2" stroke="#DC2626" stroke-width="3" stroke-dasharray="10 6" />`;
          }
          return `<rect x="${cx - c.widthMm / 2}" y="${cy - c.heightMm / 2}" width="${c.widthMm}" height="${c.heightMm}" fill="#FEF2F2" stroke="#DC2626" stroke-width="3" stroke-dasharray="10 6" />`;
        })
        .join('');
      const customHolesSvg = getBoardCustomHoles2D(
        map.part,
        map.faceWidthMm,
        map.faceHeightMm
      )
        .map((ring) => {
          const pts = ring
            .map(([hx, hy]) => `${(pad + hx).toFixed(1)},${(pad + map.faceHeightMm - hy).toFixed(1)}`)
            .join(' ');
          return `<polygon points="${pts}" fill="#FEF2F2" stroke="#DC2626" stroke-width="3" stroke-dasharray="10 6" />`;
        })
        .join('');
      const holesSvg = map.holes
        .map((h, hi) => {
          const hx = pad + h.xMm;
          const hy = pad + map.faceHeightMm - h.yMm;
          const r = Math.max(5, h.diameterMm / 2);
          const stroke =
            h.kind === 'hinge_cup'
              ? '#2563EB'
              : h.kind === 'hinge_plate'
                ? '#0284C7'
                : h.kind === 'slide_rail'
                  ? '#059669'
                  : h.kind === 'shelf_pin'
                    ? '#64748B'
                    : h.kind === 'minifix_cam'
                      ? '#7C3AED'
                      : '#D97706';
          return `<circle cx="${hx}" cy="${hy}" r="${r}" fill="none" stroke="${stroke}" stroke-width="3" />
            ${h.kind === 'shelf_pin' ? '' : `<text x="${hx + r + 5}" y="${hy + fs * 0.3}" font-size="${(fs * 0.85).toFixed(0)}" fill="#18181B" font-family="monospace">O${hi + 1}</text>`}`;
        })
        .join('');
      const holeTable = map.holes
        .map(
          (h, hi) =>
            `<tr><td>O${hi + 1}</td><td>${escapeHtml(h.label)}</td><td>${h.face}</td><td class="num">${h.xMm}</td><td class="num">${h.yMm}</td><td class="num">Ø${h.diameterMm} × ${h.depthMm}</td></tr>`
        )
        .join('');

      return `<div class="drill-card">
        <div class="drill-head">
          <strong>#${idx} ${escapeHtml(map.part.name)}</strong>
          <span>${map.faceWidthMm} × ${map.faceHeightMm} × ${map.thicknessMm} mm (${escapeHtml(getMaterialMeta(map.part.materialId).shortName)})</span>
        </div>
        <div class="drill-grid">
          <svg viewBox="0 0 ${vw} ${vh}" style="width:100%;max-height:190px;background:#FAFAFA;border:1px solid #E4E4E7;border-radius:6px;">
            <polygon points="${outlinePts}" fill="#FFFFFF" stroke="#18181B" stroke-width="4" stroke-linejoin="round" />
            ${grooveSvg}
            ${ledSvg}
            ${cutoutsSvg}
            ${customHolesSvg}
            ${holesSvg}
            <text x="${pad + map.faceWidthMm / 2}" y="${pad - 18}" text-anchor="middle" font-size="${fs.toFixed(0)}" fill="#18181B" font-family="monospace">${map.faceWidthMm} mm</text>
            <text x="${pad - 16}" y="${pad + map.faceHeightMm / 2}" text-anchor="end" font-size="${fs.toFixed(0)}" fill="#18181B" font-family="monospace">${map.faceHeightMm}</text>
          </svg>
          <table>
            <thead><tr><th>Otw.</th><th>Opis</th><th>Strona</th><th class="num">X [mm]</th><th class="num">Y [mm]</th><th class="num">Wymiar</th></tr></thead>
            <tbody>${holeTable || '<tr><td colspan="6">Tylko wycięcia / nutowanie</td></tr>'}</tbody>
          </table>
        </div>
      </div>`;
    })
    .join('');

  const carpentrySchedule = extractCarpentryJoinerySchedule(project.parts);
  const carpentryScheduleRowsHtml = carpentrySchedule
    .map(
      (r) => `<tr>
        <td class="num">${r.index}</td>
        <td><strong>${escapeHtml(r.partName)}</strong></td>
        <td>${escapeHtml(r.materialLabel)}</td>
        <td class="num">${escapeHtml(r.sectionLabel)}</td>
        <td class="num">${r.lengthMm} mm</td>
        <td class="num">${r.startAngleDeg}° / ${r.endAngleDeg}°</td>
        <td>${escapeHtml(r.birdsmouthSummary)}</td>
        <td>${escapeHtml(r.joinerySummary)}</td>
      </tr>`
    )
    .join('');

  const assemblyPlan = buildAssemblyPlan(project.parts, project.fasteners, 'grouped');
  const assemblyRowsHtml = assemblyPlan.steps
    .map((s) => {
      const partsList = s.items
        .map((it) => {
          const target =
            it.attachToNames.length > 0
              ? ` <span style="color:#0369A1;">(→ ${escapeHtml(it.attachToNames.slice(0, 2).join(', '))}${it.attachToNames.length > 2 ? ` +${it.attachToNames.length - 2}` : ''})</span>`
              : ' <span style="color:#047857;">(baza startowa)</span>';
          return `<div>• <strong>${escapeHtml(it.partName)}</strong>${target}</div>`;
        })
        .join('');
      return `<tr>
        <td class="num"><strong>${s.step}</strong></td>
        <td><strong>${escapeHtml(s.title)}</strong><div style="color:#52525B;margin-top:2px;">${escapeHtml(s.instruction)}</div></td>
        <td>${partsList}</td>
        <td>${escapeHtml(s.fastenerSummary || '—')}</td>
      </tr>`;
    })
    .join('');

  const html = `<!DOCTYPE html>
<html lang="pl">
<head>
  <meta charset="UTF-8" />
  <title>Dokumentacja Techniczna — ${escapeHtml(project.name)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #18181B; margin: 0; padding: 24px; font-size: 12px; line-height: 1.45; }
    h1 { font-size: 20px; margin: 0 0 4px; }
    h2 { font-size: 14px; margin: 20px 0 8px; padding-bottom: 4px; border-bottom: 2px solid #F59E0B; }
    .meta { color: #52525B; font-size: 11px; margin-bottom: 14px; }
    .header-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 16px; border: 1px solid #E4E4E7; border-radius: 8px; padding: 12px; background: #FAFAFA; }
    .preview-img { width: 100%; max-height: 260px; object-fit: contain; border: 1px solid #E4E4E7; border-radius: 8px; background: #F4F4F5; margin-bottom: 14px; }
    .ortho-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 14px; }
    .ortho-box { text-align: center; }
    .ortho-box div { font-size: 11px; font-weight: 600; margin-bottom: 4px; color: #3F3F46; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { border-bottom: 1px solid #E4E4E7; padding: 5px 6px; text-align: left; }
    th { background: #F4F4F5; font-weight: 600; color: #3F3F46; }
    .num { text-align: right; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .quote-total { font-size: 14px; font-weight: 700; background: #FFFBEB; }
    .nest-card { border: 1px solid #E4E4E7; border-radius: 8px; padding: 8px 10px; margin-bottom: 10px; page-break-inside: avoid; }
    .nest-head { display: flex; justify-content: space-between; margin-bottom: 6px; font-size: 11px; color: #3F3F46; }
    .drill-card { border: 1px solid #E4E4E7; border-radius: 8px; padding: 10px; margin-bottom: 10px; page-break-inside: avoid; }
    .drill-head { display: flex; justify-content: space-between; margin-bottom: 8px; font-size: 12px; }
    .drill-grid { display: grid; grid-template-columns: 230px 1fr; gap: 12px; align-items: start; }
    .page-break { page-break-before: always; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <div class="header-grid">
    <div>
      <h1>${escapeHtml(project.name)}</h1>
      <div class="meta">Wykonawca: <strong>${escapeHtml(quoteSettings.companyName)}</strong> · Data: ${dateStr}</div>
      <div class="meta">Klient: <strong>${escapeHtml(quoteSettings.clientName)}</strong></div>
    </div>
    <div style="text-align:right;">
      <div style="font-size:11px;color:#52525B;">Gabaryt całkowity (S × W × G)</div>
      <div style="font-size:16px;font-weight:700;font-family:monospace;">${overall.width} × ${overall.height} × ${overall.depth} mm</div>
      <div style="font-size:11px;color:#52525B;margin-top:4px;">${boardParts.length} elementów · ${project.fasteners.length} łączników · ${nestingResults.reduce((s, n) => s + n.totalSheets, 0)} arkuszy${quote.linearBarsCount > 0 ? ` · ${quote.linearBarsCount} sztang 1D` : ''} · Masa: <strong>${weightSummary.totalWeightKg} kg</strong></div>
    </div>
  </div>

  ${snapshotDataUrl ? `<img class="preview-img" src="${snapshotDataUrl}" alt="Wizualizacja 3D" />` : ''}

  <h2>1. Rzuty techniczne 2D z wymiarowaniem</h2>
  <div class="ortho-grid">
    <div class="ortho-box"><div>Widok z przodu (X × Y)</div>${frontSvg}</div>
    <div class="ortho-box"><div>Widok z boku (Z × Y)</div>${sideSvg}</div>
    <div class="ortho-box"><div>Rzut z góry (X × Z)</div>${topSvg}</div>
  </div>

  <h2>2. Kosztorys ofertowy dla klienta</h2>
  <table>
    <thead><tr><th>Pozycja</th><th>Zakres / Ilość</th><th class="num">Wartość netto [zł]</th></tr></thead>
    <tbody>
      <tr><td>Materiał płytowy (arkusze 2D wg grubości, rzaz ${kerfMm} mm)</td><td>${nestingResults.reduce((s, n) => s + n.totalSheets, 0)} ark.</td><td class="num">${quote.sheetsCostPln} zł</td></tr>
      ${quote.linearBarsCount > 0 ? `<tr><td>Profile liniowe / sztangi 1D</td><td>${quote.linearBarsCount} sztang</td><td class="num">${quote.linearProfilesCostPln} zł</td></tr>` : ''}
      <tr><td>Usługa rozkroju na pile formatowej</td><td>${quote.cuttingLinearM} mb × ${quoteSettings.cuttingPricePerMbPln} zł</td><td class="num">${quote.cuttingCostPln} zł</td></tr>
      <tr><td>Okleinowanie krawędzi ABS/PCV (+${quote.edgeBandingWastePct}% naddatku)</td><td>${quote.edgeBandingLinearM} mb netto (${quote.edgeBandingOrderLinearM} mb zam.) × ${quoteSettings.edgeBandingPricePerMbPln} zł</td><td class="num">${quote.edgeBandingCostPln} zł</td></tr>
      ${quote.cncMachiningCostPln > 0 ? `<tr><td>Usługi obróbcze CNC (wycięcia, nuty, LED, wiercenia)</td><td>${quote.cncMachining.cutoutsCount} wyc. · ${quote.cncMachining.dadoGrooveM} mb nut · ${quote.cncMachining.ledGrooveM} mb LED · ${quote.cncMachining.cncDrilledBoardsCount} form. CNC${quote.cncMachining.miterJointsCount > 0 ? ` · ${quote.cncMachining.miterJointsCount} łącz. blatu` : ''}</td><td class="num">${quote.cncMachiningCostPln} zł</td></tr>` : ''}
      <tr><td>Okucia i akcesoria meblowe</td><td>Zawiasy: ${quote.hardware.hingeCupsCount} · Prowadnice: ${quote.hardware.drawerSlidePairs} kpl${quote.hardware.tandemboxSetsCount > 0 ? ` (w tym Tandembox: ${quote.hardware.tandemboxSetsCount})` : ''}${quote.hardware.flapLiftsCount > 0 ? ` · Podnośniki klap: ${quote.hardware.flapLiftsCount} kpl.` : ''} · Uchwyty: ${quote.hardware.handlesCount}${quote.hardware.tipOnCount > 0 ? ` · Tip-On: ${quote.hardware.tipOnCount} szt.` : ''}${quote.hardware.golaLinearM > 0 ? ` · Gola: ${quote.hardware.golaLinearM} mb` : ''}${quote.hardware.wallHangerPairs > 0 ? ` · Zawieszki: ${quote.hardware.wallHangerPairs} par + ${quote.hardware.mountingRailLinearM} mb szyny` : ''}${quote.hardware.slidingDoorsCount > 0 ? ` · System przesuwny: ${quote.hardware.slidingDoorsCount} skrz.` : ''} · Nóżki: ${quote.hardware.legsCount + quote.hardware.adjustableLegsCount} · Wkręty: ${quote.hardware.fastenersTotal}</td><td class="num">${quote.hardwareCostPln} zł</td></tr>
      <tr><td>Robocizna i montaż warsztatowy</td><td>${quoteSettings.laborHours} h × ${quoteSettings.laborRatePln} zł/h</td><td class="num">${quote.laborCostPln} zł</td></tr>
      <tr><td>Marża pracowni (${quoteSettings.marginPercent}%)</td><td></td><td class="num">${quote.marginPln} zł</td></tr>
      <tr><td><strong>RAZEM NETTO</strong></td><td></td><td class="num"><strong>${quote.netTotalPln} zł</strong></td></tr>
      <tr><td>Podatek VAT (${quoteSettings.vatPercent}%)</td><td></td><td class="num">${quote.vatPln} zł</td></tr>
      <tr class="quote-total"><td>DO ZAPŁATY BRUTTO</td><td></td><td class="num">${quote.grossTotalPln} zł</td></tr>
    </tbody>
  </table>
  ${quoteSettings.notes ? `<p class="meta" style="margin-top:8px;">Uwagi: ${escapeHtml(quoteSettings.notes)}</p>` : ''}

  <div class="page-break"></div>
  <h2>3. Lista rozkroju na piłę formatową i cięcie profili 1D</h2>
  <table>
    <thead>
      <tr><th>#</th><th>Element</th><th>Materiał</th><th class="num">Gotowy [mm]</th><th class="num">Cięcie piłą</th><th class="num">Okleina</th><th class="num">Waga</th><th>Obróbki</th></tr>
    </thead>
    <tbody>${cutRowsHtml}</tbody>
  </table>

  ${nestingSectionHtml}

  ${
    drillingMaps.length > 0
      ? `<div class="page-break"></div>
  <h2>5. Karty wierceń 2D i wycięć (współrzędne X/Y od lewego dolnego narożnika)</h2>
  ${drillCardsHtml}`
      : ''
  }

  ${
    carpentrySchedule.length > 0
      ? `<div class="page-break"></div>
  <h2>5B. Karta trasowania ciesielskiego (kąty cięcia, zaciosy, czopy i nakładki)</h2>
  <table>
    <thead>
      <tr><th class="num">#</th><th>Belka / Krokiew</th><th>Materiał</th><th class="num">Przekrój</th><th class="num">Długość</th><th class="num">Kąty piły</th><th>Zacios / Siodełko</th><th>Połączenia ciesielskie</th></tr>
    </thead>
    <tbody>${carpentryScheduleRowsHtml}</tbody>
  </table>`
      : ''
  }

  ${
    assemblyPlan.steps.length > 0
      ? `<div class="page-break"></div>
  <h2>6. Kolejność montażu (wykryta automatycznie ze styków fizycznych: ${assemblyPlan.totalContacts} styków)</h2>
  <table>
    <thead>
      <tr><th class="num">Krok</th><th>Etap i wskazówka warsztatowa</th><th>Elementy i baza styku</th><th>Łączniki</th></tr>
    </thead>
    <tbody>${assemblyRowsHtml}</tbody>
  </table>`
      : ''
  }
</body>
</html>`;

  printHtmlViaHiddenIframe(html);
}

function printHtmlViaHiddenIframe(html: string) {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1500);
  }, 250);
}

/**
 * Classifies any furniture part into a logical 5-step workshop assembly order:
 * 1: Korpus główny -> 2: Podstawa i plecy -> 3: Półki, szuflady, wnętrze -> 4: Fronty -> 5: Blat i AGD
 */
export function classifyAssemblyStep(part: FurniturePart): 1 | 2 | 3 | 4 | 5 {
  const lower = part.name.toLowerCase();
  if (part.kind === 'countertop') return 5;
  if (part.kind === 'appliance') {
    if (part.applianceModel === 'wardrobe_rod' || part.applianceModel === 'wire_cargo') {
      return 3;
    }
    return 5;
  }
  if (part.kind === 'door' || part.hardwareTag === 'drawer_front') return 4;
  if (
    part.hardwareTag === 'drawer_box' ||
    lower.includes('szuflad') ||
    lower.includes('półk') ||
    lower.includes('polk')
  ) {
    return 3;
  }
  if (
    part.hardwareTag === 'leg' ||
    lower.includes('cokół') ||
    lower.includes('cokol') ||
    lower.includes('nóżk') ||
    lower.includes('nozk') ||
    lower.includes('plecy') ||
    lower.includes('hdf') ||
    (part.depth <= 6 && part.width > 120 && part.height > 120)
  ) {
    return 2;
  }
  return 1;
}

/**
 * Standard Code-128B bar-width pattern table (ISO/IEC 15417) for scannable workshop labels.
 */
const CODE128_PATTERNS: string[] = [
  '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213',
  '221312','231212','112232','122132','122231','113222','123122','123221','223211','221132',
  '221231','213212','223112','312131','311222','321122','321221','312212','322112','322211',
  '212123','212321','232121','111323','131123','131321','112313','132113','132311','211313',
  '231113','231311','112133','112331','132131','113123','113321','133121','313121','211331',
  '231131','213113','213311','213131','311123','311321','331121','312113','312311','332111',
  '314111','221411','431111','111224','111422','121124','121421','141122','141221','112214',
  '112412','122114','122411','142112','142211','241211','221114','413111','241112','134111',
  '111242','121142','121241','114212','124112','124211','411212','421112','421211','212141',
  '214121','412121','111143','111341','131141','114113','114311','411113','411311','113141',
  '114131','311141','411131','211412','211214','211232','2331112',
];

function buildCode128Svg(rawText: string): string {
  const clean = rawText
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^ -~]/g, '')
    .slice(0, 22) || 'P01';
  const codes: number[] = [104]; // Start Code B
  let checksum = 104;
  for (let i = 0; i < clean.length; i++) {
    const val = Math.max(0, Math.min(94, clean.charCodeAt(i) - 32));
    codes.push(val);
    checksum += val * (i + 1);
  }
  codes.push(checksum % 103);
  codes.push(106); // Stop pattern

  let x = 2;
  const rects: string[] = [];
  for (const code of codes) {
    const pat = CODE128_PATTERNS[code] ?? CODE128_PATTERNS[0];
    for (let j = 0; j < pat.length; j++) {
      const w = Number(pat[j]);
      if (j % 2 === 0) {
        rects.push(`<rect x="${x}" y="0" width="${w}" height="15" fill="#0F172A"/>`);
      }
      x += w;
    }
  }
  const totalW = x + 2;
  return `<svg viewBox="0 0 ${totalW} 15" preserveAspectRatio="none" class="bc-svg" aria-label="${escapeHtml(clean)}">${rects.join('')}</svg>`;
}

/**
 * Generates an A4 printable workshop board sticker sheet (3 columns × 7 rows)
 * with board index, saw vs finished dims, sheet badge, scannable Code-128B barcode,
 * grain arrow, CNC notes, and visual ABS edge-banding bars.
 */
export function printBoardLabels(
  project: FurnitureProject,
  cutSpecs: Map<string, CarpentryCutSpec>,
  nestingResults?: MaterialNestingResult[],
  linearResults?: MaterialLinearResult[]
) {
  // Build lookup: partId -> sheet/bar label (e.g. "Ark. 1", "Odpad 1", or "Szt. 2")
  const sheetByPartId = new Map<string, string>();
  if (nestingResults) {
    for (const res of nestingResults) {
      for (const sheet of res.sheets) {
        const prefix = sheet.isOffcut ? 'Odpad' : 'Ark.';
        const tag = `${prefix} ${sheet.sheetIndex}`;
        for (const placed of sheet.placements) {
          sheetByPartId.set(placed.partId, tag);
        }
      }
    }
  }
  if (linearResults) {
    for (const lr of linearResults) {
      for (const bar of lr.bars) {
        const tag = `Szt. ${bar.barIndex}`;
        for (const cut of bar.cuts) {
          sheetByPartId.set(cut.partId, tag);
        }
      }
    }
  }

  const boardParts = project.parts.filter(
    (p) => p.kind !== 'appliance' && p.hardwareTag !== 'timber_connector'
  );
  const cardsHtml = boardParts
    .map((p, idx) => {
      const spec = cutSpecs.get(p.id);
      const meta = getMaterialMeta(p.materialId);
      const sheetTag = sheetByPartId.get(p.id);
      const cabinetCfg = p.groupId ? project.cabinetConfigs?.[p.groupId] : undefined;
      const groupLabel = cabinetCfg?.name || p.groupId || '';

      // Dedicated 1D linear bar/beam sticker (kantówka, krokiew, deska, profil stalowy)
      if (isLinearStockPart(p)) {
        const dims = [Math.round(p.width), Math.round(p.height), Math.round(p.depth)].sort(
          (a, b) => a - b
        );
        const secLabel = `${dims[0]}×${dims[1]} mm`;
        const lenMm = dims[2];
        const barcodeVal = `1D-${String(idx + 1).padStart(2, '0')}-${lenMm}`;
        const linearNotes: string[] = [];
        if (p.beamCutStartDeg || p.beamCutEndDeg) {
          linearNotes.push(`Kąt ${p.beamCutStartDeg ?? 0}° / ${p.beamCutEndDeg ?? 0}°`);
        }
        if (p.joinery?.length) {
          linearNotes.push(`Złącza: ${p.joinery.length}×`);
        }
        return `<div class="label">
          <div class="l-head">
            <span class="badge">#${idx + 1}</span>
            ${sheetTag ? `<span class="sheet">${escapeHtml(sheetTag)}</span>` : ''}
            <span class="proj">${escapeHtml(groupLabel || project.name)}</span>
            <span class="thick">SZTANGA 1D</span>
          </div>
          <div class="l-name">${escapeHtml(p.name)}</div>
          <div class="l-mat">${escapeHtml(meta.name)}</div>
          <div class="l-body">
            <div class="l-dims">
              <div><span class="lbl">Przekrój:</span> <strong>${secLabel}</strong></div>
              <div><span class="lbl">Długość:</span> <strong>${lenMm} mm</strong></div>
              <div class="cnc">${escapeHtml(linearNotes.length > 0 ? linearNotes.join(' · ') : 'Cięcie liniowe 1D')}</div>
            </div>
            <svg viewBox="0 0 76 44" class="eb-svg">
              <rect x="6" y="15" width="64" height="14" rx="2" fill="#FEF3C7" stroke="#B45309" stroke-width="2" />
              <text x="38" y="25" text-anchor="middle" font-size="8.5" font-family="monospace" font-weight="700" fill="#0F172A">${lenMm}</text>
            </svg>
          </div>
          <div class="l-foot">
            ${buildCode128Svg(barcodeVal)}
            <span class="bc-txt">${escapeHtml(barcodeVal)}</span>
          </div>
        </div>`;
      }

      const eb = p.edgeBanding;
      const hasEb = eb && eb.thicknessMm > 0;
      const ebColor = eb?.thicknessMm === 2 ? '#D97706' : '#0284C7';
      const topStroke = hasEb && eb.top ? ebColor : '#CBD5E1';
      const bottomStroke = hasEb && eb.bottom ? ebColor : '#CBD5E1';
      const leftStroke = hasEb && eb.left ? ebColor : '#CBD5E1';
      const rightStroke = hasEb && eb.right ? ebColor : '#CBD5E1';
      const topW = hasEb && eb.top ? 5 : 1.5;
      const bottomW = hasEb && eb.bottom ? 5 : 1.5;
      const leftW = hasEb && eb.left ? 5 : 1.5;
      const rightW = hasEb && eb.right ? 5 : 1.5;
      const grainLocked = isMaterialGrainDirectional(p.materialId);

      const cncTags: string[] = [];
      const sawAngles = computeSawCutAngles(p);
      if (sawAngles.length > 0) {
        cncTags.push(`Skos ${sawAngles.map((a) => `${a.interiorDeg}°`).join('/')}`);
      }
      if (p.cornerRadiusMm) cncTags.push(`R${p.cornerRadiusMm}`);
      if (p.cutouts?.length) cncTags.push(`${p.cutouts.length} wyc.`);
      if (p.dadoGroove?.enabled) cncTags.push(`Nut ${p.dadoGroove.widthMm}×${p.dadoGroove.depthMm}`);
      if (p.ledGroove?.enabled) cncTags.push(`LED ${p.ledGroove.widthMm}×${p.ledGroove.depthMm}`);
      if (p.hingeSide && p.hingeSide !== 'none') cncTags.push(`Ø35 ×${p.hingeCount ?? 2}`);
      if (p.system32ShelfHoles) cncTags.push('Sys32');
      if (p.kind === 'door' && p.handleStyle === 'gola_j') cncTags.push('Gola J');
      if (p.kind === 'door' && p.handleStyle === 'chamfer_45') cncTags.push('Frez 45°');
      if (p.kind === 'door' && p.handleStyle === 'tip_on') cncTags.push('Tip-On');
      if (p.surfaceFinish === 'gloss') cncTags.push('POŁYSK');

      const sawL = spec ? spec.sawLenMm : Math.round(p.width);
      const sawW = spec ? spec.sawWidMm : Math.round(p.height);
      const barcodeVal = `P${String(idx + 1).padStart(2, '0')}-${sawL}x${sawW}`;

      return `<div class="label">
        <div class="l-head">
          <span class="badge">#${idx + 1}</span>
          ${sheetTag ? `<span class="sheet">${escapeHtml(sheetTag)}</span>` : ''}
          <span class="proj">${escapeHtml(groupLabel || project.name)}</span>
          <span class="thick">${spec ? spec.thicknessMm : p.depth} mm</span>
        </div>
        <div class="l-name">${escapeHtml(p.name)}</div>
        <div class="l-mat">${escapeHtml(meta.name)}${grainLocked ? ' · ↔ Słój' : ''}</div>
        <div class="l-body">
          <div class="l-dims">
            <div><span class="lbl">Gotowy:</span> <strong>${spec ? `${spec.grainLenMm}×${spec.crossWidMm}` : `${p.width}×${p.height}`}</strong></div>
            <div><span class="lbl">Piła:</span> <strong>${sawL}×${sawW}</strong></div>
            <div><span class="lbl">ABS:</span> ${escapeHtml(spec?.edgeBandingLabel || 'Brak')}</div>
            ${cncTags.length ? `<div class="cnc">${escapeHtml(cncTags.join(' · '))}</div>` : ''}
          </div>
          <svg viewBox="0 0 76 48" class="eb-svg">
            <rect x="8" y="6" width="60" height="36" fill="#F8FAFC" />
            <line x1="8" y1="6" x2="68" y2="6" stroke="${topStroke}" stroke-width="${topW}" />
            <line x1="8" y1="42" x2="68" y2="42" stroke="${bottomStroke}" stroke-width="${bottomW}" />
            <line x1="8" y1="6" x2="8" y2="42" stroke="${leftStroke}" stroke-width="${leftW}" />
            <line x1="68" y1="6" x2="68" y2="42" stroke="${rightStroke}" stroke-width="${rightW}" />
            ${
              grainLocked
                ? `<line x1="16" y1="15" x2="60" y2="15" stroke="#94A3B8" stroke-width="1.2" /><polygon points="60,15 55,12.5 55,17.5" fill="#94A3B8" /><polygon points="16,15 21,12.5 21,17.5" fill="#94A3B8" />`
                : ''
            }
            <text x="38" y="31" text-anchor="middle" font-size="9" font-family="monospace" font-weight="700" fill="#334155">${spec ? spec.grainLenMm : p.width}</text>
          </svg>
        </div>
        <div class="l-foot">
          ${buildCode128Svg(barcodeVal)}
          <span class="bc-txt">${escapeHtml(barcodeVal)}</span>
        </div>
      </div>`;
    })
    .join('');

  const html = `<!DOCTYPE html>
<html lang="pl">
<head>
  <meta charset="UTF-8" />
  <title>Etykiety na formatki — ${escapeHtml(project.name)}</title>
  <style>
    @page { size: A4 portrait; margin: 7mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Inter, -apple-system, sans-serif; color: #111827; background: #fff; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2.5mm; }
    .label { border: 1px dashed #94A3B8; border-radius: 3px; padding: 2.2mm 2.5mm; height: 38.5mm; display: flex; flex-direction: column; justify-content: space-between; page-break-inside: avoid; }
    .l-head { display: flex; align-items: center; justify-content: space-between; gap: 3px; font-size: 7.5px; }
    .badge { background: #18181B; color: #F59E0B; font-weight: 700; padding: 1px 4px; border-radius: 2.5px; font-family: monospace; font-size: 8.5px; }
    .sheet { background: #E0F2FE; color: #0369A1; font-weight: 700; padding: 1px 4px; border-radius: 2.5px; font-family: monospace; font-size: 7.5px; }
    .proj { color: #64748B; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 1; }
    .thick { font-family: monospace; font-weight: 700; color: #0F172A; }
    .l-name { font-size: 9.5px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.15; }
    .l-mat { font-size: 7.5px; color: #475569; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .l-body { display: flex; align-items: center; justify-content: space-between; gap: 3px; }
    .l-dims { font-size: 8px; line-height: 1.25; font-family: monospace; min-width: 0; }
    .lbl { font-family: Inter, sans-serif; color: #64748B; }
    .cnc { color: #B45309; font-weight: 700; font-size: 7px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 34mm; }
    .eb-svg { width: 48px; height: 31px; flex-shrink: 0; }
    .l-foot { display: flex; align-items: center; justify-content: space-between; gap: 4px; border-top: 0.5px solid #E2E8F0; padding-top: 1.5px; }
    .bc-svg { height: 11px; flex: 1; max-width: 36mm; display: block; }
    .bc-txt { font-family: monospace; font-size: 7px; color: #334155; font-weight: 600; white-space: nowrap; }
  </style>
</head>
<body>
  <div class="grid">${cardsHtml}</div>
</body>
</html>`;

  printHtmlViaHiddenIframe(html);
}

/**
 * Generates an executive, client-facing Commercial Offer PDF (Oferta Handlowa PDF)
 * with company logo, contact/NIP header, 3D snapshot render, itemized commercial summary
 * (optionally folding internal margin into unit lines), lead time, validity date, and signature blocks.
 */
export function printClientOfferPdf(params: {
  project: FurnitureProject;
  quote: CommercialQuoteBreakdown;
  quoteSettings: QuoteSettings;
  snapshotDataUrl: string | null;
}) {
  const { project, quote, quoteSettings, snapshotDataUrl } = params;
  const dims = getProjectDimensionsMm(project.parts);
  const now = new Date();
  const validDays = Math.max(1, Math.round(quoteSettings.offerValidDays ?? 14));
  const leadDays = Math.max(1, Math.round(quoteSettings.deliveryLeadDays ?? 14));
  const validUntil = new Date(now.getTime() + validDays * 86400000);
  const offerNo = `OF/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${String(now.getDate()).padStart(2, '0')}-${project.id.slice(-3).toUpperCase()}`;

  const hideMargin = quoteSettings.hideMarginOnClientOffer !== false;
  const marginMult = hideMargin ? 1 + quoteSettings.marginPercent / 100 : 1;

  const materialsNet = Math.round((quote.sheetsCostPln + quote.linearProfilesCostPln) * marginMult);
  const processingNet = Math.round(
    (quote.cuttingCostPln + quote.edgeBandingCostPln + quote.cncMachiningCostPln) * marginMult
  );
  const hardwareNet = Math.round(quote.hardwareCostPln * marginMult);
  const laborNet = hideMargin
    ? Math.max(0, quote.netTotalPln - materialsNet - processingNet - hardwareNet)
    : quote.laborCostPln;

  const frontSvg = buildOrthographicSvg(project.parts, 'front');
  const safeLogo =
    quoteSettings.companyLogoDataUrl &&
    quoteSettings.companyLogoDataUrl.startsWith('data:image/')
      ? `<img src="${quoteSettings.companyLogoDataUrl}" alt="Logo" style="max-height:54px;max-width:150px;object-fit:contain;" />`
      : '';

  const html = `<!DOCTYPE html>
<html lang="pl">
<head>
  <meta charset="UTF-8" />
  <title>Oferta handlowa — ${escapeHtml(project.name)}</title>
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: 'Plus Jakarta Sans', Inter, -apple-system, sans-serif; color: #18181B; font-size: 11px; line-height: 1.45; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #18181B; padding-bottom: 12px; margin-bottom: 16px; gap: 16px; }
    .brand { display: flex; align-items: center; gap: 12px; }
    .brand h1 { margin: 0; font-size: 18px; letter-spacing: -0.02em; }
    .meta { font-size: 10px; color: #52525B; margin-top: 2px; }
    .offer-box { text-align: right; }
    .offer-no { font-family: monospace; font-size: 13px; font-weight: 700; color: #B45309; }
    .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 16px; }
    .card { border: 1px solid #E4E4E7; border-radius: 8px; padding: 10px 12px; background: #FAFAFA; }
    .card h3 { margin: 0 0 6px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; color: #71717A; }
    .visuals { display: grid; grid-template-columns: 1.3fr 1fr; gap: 12px; margin-bottom: 16px; align-items: center; }
    .snap { width: 100%; max-height: 220px; object-fit: contain; border-radius: 8px; border: 1px solid #E4E4E7; background: #F4F4F5; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
    th { text-align: left; font-size: 10px; color: #52525B; border-bottom: 1.5px solid #18181B; padding: 7px 6px; }
    td { padding: 8px 6px; border-bottom: 1px solid #E4E4E7; }
    .num { text-align: right; font-family: monospace; font-variant-numeric: tabular-nums; }
    .totals { margin-left: auto; width: 260px; border: 1.5px solid #18181B; border-radius: 8px; padding: 10px 12px; background: #FFFBEB; }
    .tot-row { display: flex; justify-content: space-between; padding: 3px 0; }
    .tot-gross { border-top: 1px solid #D4D4D8; margin-top: 5px; padding-top: 6px; font-size: 14px; font-weight: 800; color: #0F172A; }
    .notes { margin-top: 14px; padding: 10px 12px; border: 1px solid #E4E4E7; border-radius: 8px; font-size: 10px; color: #3F3F46; }
    .sigs { display: grid; grid-template-columns: 1fr 1fr; gap: 36px; margin-top: 34px; }
    .sig { border-top: 1px solid #71717A; padding-top: 6px; text-align: center; font-size: 10px; color: #52525B; }
  </style>
</head>
<body>
  <div class="header">
    <div class="brand">
      ${safeLogo}
      <div>
        <h1>${escapeHtml(quoteSettings.companyName || 'Pracownia Stolarska')}</h1>
        <div class="meta">
          ${quoteSettings.companyNip ? `NIP: ${escapeHtml(quoteSettings.companyNip)} · ` : ''}
          ${quoteSettings.companyPhone ? `Tel: ${escapeHtml(quoteSettings.companyPhone)} · ` : ''}
          ${quoteSettings.companyEmail ? escapeHtml(quoteSettings.companyEmail) : ''}
        </div>
      </div>
    </div>
    <div class="offer-box">
      <div class="offer-no">OFERTA ${escapeHtml(offerNo)}</div>
      <div class="meta">Data wystawienia: ${now.toLocaleDateString('pl-PL')}</div>
      <div class="meta">Ważna do: ${validUntil.toLocaleDateString('pl-PL')}</div>
    </div>
  </div>

  <div class="grid2">
    <div class="card">
      <h3>Zamawiający</h3>
      <div><strong>${escapeHtml(quoteSettings.clientName || 'Klient indywidualny')}</strong></div>
      <div class="meta">Przedmiot realizacji: ${escapeHtml(project.name)}</div>
    </div>
    <div class="card">
      <h3>Parametry realizacji</h3>
      <div>Wymiary gabarytowe: <strong>${dims.width} × ${dims.height} × ${dims.depth} mm</strong></div>
      <div class="meta">Przewidywany czas realizacji: <strong>${leadDays} dni roboczych</strong> od akceptacji</div>
    </div>
  </div>

  <div class="visuals">
    ${snapshotDataUrl ? `<img src="${snapshotDataUrl}" alt="Wizualizacja 3D" class="snap" />` : '<div class="card" style="height:180px;display:flex;align-items:center;justify-content:center;color:#71717A;">Wizualizacja 3D projektu</div>'}
    <div>
      <div style="font-size:10px;font-weight:700;color:#52525B;margin-bottom:4px;">Rzut przedni z wymiarami (mm)</div>
      ${frontSvg}
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:36px;">Lp.</th>
        <th>Zakres prac i materiałów</th>
        <th class="num" style="width:120px;">Wartość netto</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td class="num">1</td>
        <td><strong>Materiały drzewne, płyty i elementy konstrukcyjne</strong><div class="meta">Płyty meblowe/konstrukcyjne oraz elementy liniowe 1D zgodnie z projektem</div></td>
        <td class="num">${materialsNet.toLocaleString('pl-PL')} zł</td>
      </tr>
      <tr>
        <td class="num">2</td>
        <td><strong>Rozkrój formatowy, CNC i okleinowanie krawędzi</strong><div class="meta">Cięcie ${quote.cuttingLinearM.toFixed(1)} mb · Okleina ABS ${quote.edgeBandingOrderLinearM.toFixed(1)} mb (z naddatkiem +${quote.edgeBandingWastePct}%)${quote.cncMachiningCostPln > 0 ? ` · Obróbki CNC (${quote.cncMachining.cutoutsCount} wyc., ${quote.cncMachining.cncDrilledBoardsCount} form.)` : ''}</div></td>
        <td class="num">${processingNet.toLocaleString('pl-PL')} zł</td>
      </tr>
      <tr>
        <td class="num">3</td>
        <td><strong>Okucia, złącza ciesielskie, wkręty i wyposażenie</strong><div class="meta">Zawiasy: ${quote.hardware.hingeCupsCount} · Prowadnice: ${quote.hardware.drawerSlidePairs} par · Złącza: ${quote.hardware.timberConnectorsCount} · Wkręty: ${quote.hardware.fastenersTotal}</div></td>
        <td class="num">${hardwareNet.toLocaleString('pl-PL')} zł</td>
      </tr>
      <tr>
        <td class="num">4</td>
        <td><strong>Wykonanie warsztatowe, pasowanie i montaż</strong><div class="meta">Prace stolarskie, wykończenie i przygotowanie do odbioru</div></td>
        <td class="num">${laborNet.toLocaleString('pl-PL')} zł</td>
      </tr>
      ${
        !hideMargin && quote.marginPln > 0
          ? `<tr>
              <td class="num">5</td>
              <td><strong>Marża i obsługa projektu (${quoteSettings.marginPercent}%)</strong></td>
              <td class="num">${quote.marginPln.toLocaleString('pl-PL')} zł</td>
            </tr>`
          : ''
      }
    </tbody>
  </table>

  <div class="totals">
    <div class="tot-row"><span>Razem netto:</span><strong class="num">${quote.netTotalPln.toLocaleString('pl-PL')} zł</strong></div>
    <div class="tot-row"><span>Podatek VAT (${quoteSettings.vatPercent}%):</span><strong class="num">${quote.vatPln.toLocaleString('pl-PL')} zł</strong></div>
    <div class="tot-row tot-gross"><span>DO ZAPŁATY BRUTTO:</span><span class="num">${quote.grossTotalPln.toLocaleString('pl-PL')} zł</span></div>
  </div>

  ${
    quoteSettings.notes?.trim()
      ? `<div class="notes"><strong>Warunki oferty i uwagi:</strong><br/>${escapeHtml(quoteSettings.notes)}</div>`
      : ''
  }

  <div class="sigs">
    <div class="sig">Podpis Wykonawcy (${escapeHtml(quoteSettings.companyName || 'Pracownia')})</div>
    <div class="sig">Akceptacja i podpis Zamawiającego (data i podpis)</div>
  </div>
</body>
</html>`;

  printHtmlViaHiddenIframe(html);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
