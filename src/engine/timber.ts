import * as THREE from 'three';
import polygonClipping from 'polygon-clipping';
import {
  type ArchCutoutStyle,
  type Fastener,
  type FurniturePart,
  type MaterialId,
  type PartCutout,
  type RoofRidgeAxis,
  type ShedSlopeDirection,
  type StandaloneRoofConfig,
  type StandaloneRoofType,
  type TimberCladdingStyle,
  type TimberInsulationType,
  type TimberRoofType,
  type TimberStructureConfig,
} from '../types/furniture';
import { autoDetectJointFasteners } from './geometry';
import { getPartQuaternion, getPartWorldBox, syncFastenersWithParts } from './carpentry';
import { applyRigidYawTransform, extractGroupYawDeg, hashGroupId } from './parametric';

export type {
  RoofRidgeAxis,
  ShedSlopeDirection,
  StandaloneRoofConfig,
  StandaloneRoofType,
  TimberCladdingStyle,
  TimberInsulationType,
  TimberRoofType,
  TimberStructureConfig,
};

export interface TimberPresetMeta {
  id: string;
  name: string;
  subtitle: string;
  config: TimberStructureConfig;
}

export const TIMBER_PRESETS: TimberPresetMeta[] = [
  {
    id: 'doghouse_gable',
    name: 'Buda dla psa (dwuspadowa)',
    subtitle: 'Szkielet C24 na legarach, ocieplenie EPS, poszycie OSB + gont 4 mm i wejście łukowe',
    config: {
      name: 'Buda dwuspadowa',
      widthMm: 900,
      depthMm: 1100,
      wallHeightMm: 680,
      postSizeMm: 45,
      frameMaterial: 'pine_timber',
      roofType: 'gable',
      roofPitchDeg: 28,
      overhangMm: 120,
      rafterSpacingMm: 350,
      roofMaterial: 'osb3',
      roofCovering: 'roof_shingle',
      addFloor: true,
      addFloorJoists: true,
      floorMaterial: 'osb3',
      addPostAnchors: false,
      addKneeBraces: false,
      addCollarTies: false,
      insulation: 'styrofoam_eps',
      claddingStyle: 'panel',
      claddingMaterial: 'spruce_plank',
      claddingThicknessMm: 18,
      claddingBoardWidthMm: 120,
      addArchEntrance: true,
      archWidthMm: 360,
      archHeightMm: 480,
      archStyle: 'semicircle',
      addCornerBrackets: true,
      autoFasteners: true,
    },
  },
  {
    id: 'doghouse_shed',
    name: 'Buda jednospadowa (nowoczesna)',
    subtitle: 'Dach ze spadkiem na legarach modrzewiowych, poszycie OSB + gont 4 mm i obicie deskami',
    config: {
      name: 'Buda jednospadowa',
      widthMm: 950,
      depthMm: 800,
      wallHeightMm: 650,
      postSizeMm: 45,
      frameMaterial: 'pine_timber',
      roofType: 'shed',
      roofPitchDeg: 14,
      overhangMm: 100,
      rafterSpacingMm: 320,
      roofMaterial: 'osb3',
      roofCovering: 'roof_shingle',
      addFloor: true,
      addFloorJoists: true,
      floorMaterial: 'osb3',
      addPostAnchors: false,
      addKneeBraces: false,
      addCollarTies: false,
      insulation: 'styrofoam_eps',
      claddingStyle: 'horizontal_boards',
      claddingMaterial: 'larch_impregnated',
      claddingThicknessMm: 18,
      claddingBoardWidthMm: 120,
      addArchEntrance: true,
      archWidthMm: 340,
      archHeightMm: 440,
      archStyle: 'segmental',
      addCornerBrackets: true,
      autoFasteners: true,
    },
  },
  {
    id: 'garden_pergola',
    name: 'Wiata / Altana ogrodowa',
    subtitle: 'Słupy 100×100 na kotwach H, miecze 45°, murłaty, krokwie i deskowanie z gontem',
    config: {
      name: 'Wiata ogrodowa',
      widthMm: 2800,
      depthMm: 2200,
      wallHeightMm: 2200,
      postSizeMm: 100,
      frameMaterial: 'larch_impregnated',
      roofType: 'shed',
      roofPitchDeg: 12,
      overhangMm: 250,
      rafterSpacingMm: 600,
      roofMaterial: 'spruce_plank',
      roofCovering: 'roof_shingle',
      addFloor: false,
      addFloorJoists: false,
      floorMaterial: 'larch_impregnated',
      addPostAnchors: true,
      addKneeBraces: true,
      addCollarTies: true,
      insulation: 'none',
      claddingStyle: 'none',
      claddingMaterial: 'larch_impregnated',
      claddingThicknessMm: 20,
      claddingBoardWidthMm: 140,
      addArchEntrance: false,
      archWidthMm: 800,
      archHeightMm: 1800,
      archStyle: 'semicircle',
      addCornerBrackets: true,
      autoFasteners: true,
    },
  },
  {
    id: 'timber_wall_frame',
    name: 'Ściana szkieletowa z ociepleniem',
    subtitle: 'Rama ze słupków C24 + wypełnienie izolacją i poszyciem OSB',
    config: {
      name: 'Ściana szkieletowa',
      widthMm: 1600,
      depthMm: 120,
      wallHeightMm: 1200,
      postSizeMm: 50,
      frameMaterial: 'pine_timber',
      roofType: 'none',
      roofPitchDeg: 0,
      overhangMm: 0,
      rafterSpacingMm: 500,
      roofMaterial: 'osb3',
      roofCovering: 'none',
      addFloor: false,
      addFloorJoists: false,
      floorMaterial: 'osb3',
      addPostAnchors: false,
      addKneeBraces: false,
      addCollarTies: false,
      insulation: 'mineral_wool',
      claddingStyle: 'panel',
      claddingMaterial: 'osb3',
      claddingThicknessMm: 18,
      claddingBoardWidthMm: 120,
      addArchEntrance: false,
      archWidthMm: 500,
      archHeightMm: 800,
      archStyle: 'semicircle',
      addCornerBrackets: true,
      autoFasteners: true,
    },
  },
  {
    id: 'workshop_rack',
    name: 'Rama stołu / regału C24',
    subtitle: 'Sztywna konstrukcja z kantówek 60×60 i blatem ze sklejki',
    config: {
      name: 'Konstrukcja warsztatowa',
      widthMm: 1400,
      depthMm: 700,
      wallHeightMm: 860,
      postSizeMm: 60,
      frameMaterial: 'pine_timber',
      roofType: 'flat',
      roofPitchDeg: 0,
      overhangMm: 30,
      rafterSpacingMm: 450,
      roofMaterial: 'birch_plywood',
      roofCovering: 'none',
      addFloor: true,
      addFloorJoists: false,
      floorMaterial: 'osb3',
      addPostAnchors: false,
      addKneeBraces: false,
      addCollarTies: false,
      insulation: 'none',
      claddingStyle: 'none',
      claddingMaterial: 'osb3',
      claddingThicknessMm: 18,
      claddingBoardWidthMm: 120,
      addArchEntrance: false,
      archWidthMm: 400,
      archHeightMm: 600,
      archStyle: 'semicircle',
      addCornerBrackets: true,
      autoFasteners: true,
    },
  },
];

let uidSeq = 1;
function mkId(prefix: string): string {
  uidSeq += 1;
  return `${prefix}_${Date.now().toString(36)}_${uidSeq}`;
}

/**
 * Computes Eurocode-5 compliant bird's-mouth seat cut dimensions (<= 30% rafter depth)
 * so gable rafters bear flat on the horizontal wall plate instead of balancing on a corner line.
 */
export function computeBirdsmouthMetrics(
  pitchDeg: number,
  halfSpanMm: number,
  rafterHeightMm: number,
  enabled = true
): { seatW: number; seatDrop: number } {
  const clampedPitch = Math.max(0, Math.min(55, pitchDeg));
  if (!enabled || clampedPitch < 6 || halfSpanMm < 80 || rafterHeightMm < 24) {
    return { seatW: 0, seatDrop: 0 };
  }
  const pitchRad = THREE.MathUtils.degToRad(clampedPitch);
  const tanP = Math.tan(pitchRad);
  const cosP = Math.cos(pitchRad);
  const targetSeatW = Math.min(60, Math.max(28, halfSpanMm * 0.14));
  const maxSeatDrop = (rafterHeightMm * 0.30) / cosP;
  const seatDrop = Math.min(maxSeatDrop, targetSeatW * tanP);
  const seatW = tanP > 1e-4 ? seatDrop / tanP : 0;
  if (seatW < 4 || seatDrop < 1) {
    return { seatW: 0, seatDrop: 0 };
  }
  return { seatW, seatDrop };
}

interface BirdsmouthRafterSpec {
  width: number;
  height: number;
  worldX: number;
  worldY: number;
  rotZDeg: number;
  customPolygon: [number, number][];
}

/**
 * Builds an exact bird's-mouth gable rafter in its own sloped local frame (`rotation = [0, 0, ±pitchDeg]`)
 * so wood grain, 1D linear bar nesting (`stockMode: 'linear'`), and `trimPartsToRoofPlane` all receive
 * true rafter cut length × rafter height × rafter thickness with 0.0 mm wall penetration.
 */
function buildBirdsmouthRafterSpec(params: {
  side: -1 | 1;
  halfSpan: number;
  overhangEave: number;
  fasciaInset: number;
  ridgeStopX: number;
  baseY: number;
  pitchRad: number;
  rafterH: number;
  seatW: number;
}): BirdsmouthRafterSpec {
  const {
    side,
    halfSpan,
    overhangEave,
    fasciaInset,
    ridgeStopX,
    baseY,
    pitchRad,
    rafterH,
    seatW,
  } = params;
  const tanP = Math.tan(pitchRad);
  const cosP = Math.cos(pitchRad);
  const r2 = (v: number) => Math.round(v * 100) / 100;

  const yUnder = (x: number) => baseY + (x + halfSpan - seatW) * tanP;
  const yTop = (x: number) => yUnder(x) + rafterH / cosP;

  const xOuter = -(halfSpan + Math.max(0, overhangEave - fasciaInset));
  const xWall = -halfSpan;
  const xSeatInner = -(halfSpan - seatW);
  const xInner = -ridgeStopX;

  let leftWorld: [number, number][];
  if (seatW > 2 && xOuter < xWall - 2) {
    leftWorld = [
      [xOuter, yUnder(xOuter)],
      [xWall, yUnder(xWall)],
      [xWall, baseY],
      [xSeatInner, baseY],
      [xInner, yUnder(xInner)],
      [xInner, yTop(xInner)],
      [xOuter, yTop(xOuter)],
    ];
  } else if (seatW > 2) {
    leftWorld = [
      [xWall, baseY],
      [xSeatInner, baseY],
      [xInner, yUnder(xInner)],
      [xInner, yTop(xInner)],
      [xWall, yTop(xWall)],
    ];
  } else {
    leftWorld = [
      [xOuter, yUnder(xOuter)],
      [xInner, yUnder(xInner)],
      [xInner, yTop(xInner)],
      [xOuter, yTop(xOuter)],
    ];
  }

  const worldPts: [number, number][] =
    side === -1
      ? leftWorld
      : [...leftWorld].reverse().map(([wx, wy]): [number, number] => [-wx, wy]);

  const rotZRad = side === -1 ? pitchRad : -pitchRad;
  const cInv = Math.cos(-rotZRad);
  const sInv = Math.sin(-rotZRad);
  const localPts: [number, number][] = worldPts.map(([wx, wy]) => [
    wx * cInv - wy * sInv,
    wx * sInv + wy * cInv,
  ]);

  let minLx = Infinity;
  let maxLx = -Infinity;
  let minLy = Infinity;
  let maxLy = -Infinity;
  for (const [lx, ly] of localPts) {
    if (lx < minLx) minLx = lx;
    if (lx > maxLx) maxLx = lx;
    if (ly < minLy) minLy = ly;
    if (ly > maxLy) maxLy = ly;
  }

  const cxL = (minLx + maxLx) / 2;
  const cyL = (minLy + maxLy) / 2;
  const cFwd = Math.cos(rotZRad);
  const sFwd = Math.sin(rotZRad);

  return {
    width: Math.max(12, maxLx - minLx),
    height: Math.max(12, maxLy - minLy),
    worldX: cxL * cFwd - cyL * sFwd,
    worldY: cxL * sFwd + cyL * cFwd,
    rotZDeg: Math.round(((rotZRad * 180) / Math.PI) * 10) / 10,
    customPolygon: localPts.map(([lx, ly]): [number, number] => [
      r2(lx - cxL),
      r2(ly - cyL),
    ]),
  };
}

interface ShedBirdsmouthRafterSpec {
  width: number;
  height: number;
  worldZ: number;
  worldY: number;
  rotZDeg: number;
  customPolygon: [number, number][];
}

/**
 * Builds an exact Eurocode-5 double bird's-mouth shed rafter (low wall seat cut + high wall seat cut)
 * oriented for `rotation = [0, -90, pitchDeg]` where local X runs up-slope along +Z and local Z is rafter thickness along X.
 */
function buildShedBirdsmouthRafterSpec(params: {
  run: number;
  overhangEave: number;
  fasciaInset: number;
  baseY: number;
  pitchRad: number;
  rafterH: number;
  seatW: number;
}): ShedBirdsmouthRafterSpec {
  const { run, overhangEave, fasciaInset, baseY, pitchRad, rafterH, seatW } = params;
  const tanP = Math.tan(pitchRad);
  const cosP = Math.cos(pitchRad);
  const r2 = (v: number) => Math.round(v * 100) / 100;

  const yUnder = (z: number) => baseY + (z + run / 2 - seatW) * tanP;
  const yTop = (z: number) => yUnder(z) + rafterH / cosP;

  const effOverhang = Math.max(0, overhangEave - fasciaInset);
  const zLowOuter = -(run / 2 + effOverhang);
  const zLowWall = -run / 2;
  const zLowSeatInner = -run / 2 + seatW;
  const zHighWallInner = run / 2 - seatW;
  const zHighWallOuter = run / 2;
  const zHighOuter = run / 2 + effOverhang;
  const yHighPlate = baseY + (run - seatW) * tanP;

  const worldPts: [number, number][] = [];
  if (seatW > 2 && run > 2 * seatW + 30) {
    if (zLowOuter < zLowWall - 2) {
      worldPts.push([zLowOuter, yUnder(zLowOuter)], [zLowWall, yUnder(zLowWall)]);
    }
    worldPts.push([zLowWall, baseY], [zLowSeatInner, baseY]);
    worldPts.push([zHighWallInner, yUnder(zHighWallInner)], [zHighWallInner, yHighPlate], [zHighWallOuter, yHighPlate]);
    if (zHighOuter > zHighWallOuter + 2) {
      worldPts.push([zHighOuter, yUnder(zHighOuter)], [zHighOuter, yTop(zHighOuter)]);
    } else {
      worldPts.push([zHighWallOuter, yTop(zHighWallOuter)]);
    }
    worldPts.push([zLowOuter < zLowWall - 2 ? zLowOuter : zLowWall, yTop(zLowOuter < zLowWall - 2 ? zLowOuter : zLowWall)]);
  } else {
    worldPts.push(
      [zLowOuter, yUnder(zLowOuter)],
      [zHighOuter, yUnder(zHighOuter)],
      [zHighOuter, yTop(zHighOuter)],
      [zLowOuter, yTop(zLowOuter)]
    );
  }

  const rotZRad = pitchRad;
  const cInv = Math.cos(-rotZRad);
  const sInv = Math.sin(-rotZRad);
  const localPts: [number, number][] = worldPts.map(([wz, wy]) => [
    wz * cInv - wy * sInv,
    wz * sInv + wy * cInv,
  ]);

  let minLx = Infinity;
  let maxLx = -Infinity;
  let minLy = Infinity;
  let maxLy = -Infinity;
  for (const [lx, ly] of localPts) {
    if (lx < minLx) minLx = lx;
    if (lx > maxLx) maxLx = lx;
    if (ly < minLy) minLy = ly;
    if (ly > maxLy) maxLy = ly;
  }

  const cxL = (minLx + maxLx) / 2;
  const cyL = (minLy + maxLy) / 2;
  const cFwd = Math.cos(rotZRad);
  const sFwd = Math.sin(rotZRad);

  return {
    width: Math.max(12, maxLx - minLx),
    height: Math.max(12, maxLy - minLy),
    worldZ: cxL * cFwd - cyL * sFwd,
    worldY: cxL * sFwd + cyL * cFwd,
    rotZDeg: Math.round(((rotZRad * 180) / Math.PI) * 10) / 10,
    customPolygon: localPts.map(([lx, ly]): [number, number] => [
      r2(lx - cxL),
      r2(ly - cyL),
    ]),
  };
}

/**
 * Builds an 8-vertex sealed gable infill polygon rising flush to the roof deck underside
 * with a clean 3-sided rectangular notch around the ridge board (0.0 mm gap, 0.0 mm collision).
 */
function buildSealedGableSpec(params: {
  halfSpan: number;
  baseY: number;
  yDeckWall: number;
  ridgeStopX: number;
  ridgeBotY: number;
  ridgeTopY: number;
  includeRafters: boolean;
}): { width: number; height: number; centerY: number; customPolygon: [number, number][] } {
  const { halfSpan, baseY, yDeckWall, ridgeStopX, ridgeBotY, ridgeTopY, includeRafters } = params;
  const r2 = (v: number) => Math.round(v * 100) / 100;

  if (includeRafters && ridgeStopX > 0.5 && ridgeBotY > baseY + 6) {
    const height = Math.max(20, ridgeTopY - baseY);
    const centerY = baseY + height / 2;
    const worldPts: [number, number][] = [
      [-halfSpan, baseY],
      [halfSpan, baseY],
      [halfSpan, yDeckWall],
      [ridgeStopX, ridgeTopY],
      [ridgeStopX, ridgeBotY],
      [-ridgeStopX, ridgeBotY],
      [-ridgeStopX, ridgeTopY],
      [-halfSpan, yDeckWall],
    ];
    return {
      width: 2 * halfSpan,
      height,
      centerY,
      customPolygon: worldPts.map(([x, y]): [number, number] => [r2(x), r2(y - centerY)]),
    };
  }

  const height = Math.max(20, ridgeTopY - baseY);
  const centerY = baseY + height / 2;
  const worldPts: [number, number][] =
    yDeckWall > baseY + 2
      ? [
          [-halfSpan, baseY],
          [halfSpan, baseY],
          [halfSpan, yDeckWall],
          [0, ridgeTopY],
          [-halfSpan, yDeckWall],
        ]
      : [
          [-halfSpan, baseY],
          [halfSpan, baseY],
          [0, ridgeTopY],
        ];
  return {
    width: 2 * halfSpan,
    height,
    centerY,
    customPolygon: worldPts.map(([x, y]): [number, number] => [r2(x), r2(y - centerY)]),
  };
}

/**
 * Computes open inter-rafter intervals strictly inside [spanStart, spanEnd] excluding rafter widths.
 */
function computeBlockingIntervals(
  spanStart: number,
  spanEnd: number,
  rafterCenters: number[],
  rafterW: number,
  minBayLen = 18
): Array<[number, number]> {
  if (spanEnd - spanStart < minBayLen) return [];
  const sorted = [...rafterCenters].sort((a, b) => a - b);
  const bays: Array<[number, number]> = [];
  let cursor = spanStart;
  for (const rc of sorted) {
    const r0 = rc - rafterW / 2;
    const r1 = rc + rafterW / 2;
    if (r0 > cursor + minBayLen) {
      bays.push([cursor, Math.min(r0, spanEnd)]);
    }
    if (r1 > cursor) {
      cursor = Math.min(spanEnd, r1);
    }
  }
  if (spanEnd - cursor >= minBayLen) {
    bays.push([cursor, spanEnd]);
  }
  return bays;
}

/**
 * Generates a full parametric timber structure (frame + floor + insulation + cladding +
 * gable/shed/flat roof with rafters & trimmed gables + optional arched entrance + connectors).
 */
export function buildTimberStructure(
  cfg: TimberStructureConfig,
  originX = 0,
  originZ = 0,
  existingGroupId?: string
): { parts: FurniturePart[]; fasteners: Fastener[]; groupId: string } {
  const W = Math.max(300, Math.round(cfg.widthMm));
  const D = Math.max(100, Math.round(cfg.depthMm));
  const H = Math.max(250, Math.round(cfg.wallHeightMm));
  const P = Math.max(24, Math.min(140, Math.round(cfg.postSizeMm)));
  const pitchRad = (Math.max(0, Math.min(55, cfg.roofPitchDeg)) * Math.PI) / 180;
  const overhang = Math.max(0, Math.min(400, Math.round(cfg.overhangMm)));
  const cladT = Math.max(8, Math.min(38, Math.round(cfg.claddingThicknessMm || 18)));
  const groupId = existingGroupId ?? `timber_${Date.now().toString(36)}`;
  const groupHash = hashGroupId(groupId);
  let seq = 1;
  const mkId = (prefix: string) => `t_${groupHash}__${prefix}_${seq++}`;
  const r1 = (v: number) => Math.round(v * 10) / 10;

  const parts: FurniturePart[] = [];
  const isSingleWall = D <= P * 2.5;
  const floorT = cfg.addFloor ? 18 : 0;
  const useFloorJoists = cfg.addFloor && !isSingleWall && (cfg.addFloorJoists ?? true);
  const joistW = Math.max(40, Math.min(70, P));
  const joistH = useFloorJoists ? (W >= 1800 || D >= 1800 ? 95 : 50) : 0;
  const baseY = joistH + floorT;

  const addBeam = (
    name: string,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    rot: [number, number, number] = [0, 0, 0],
    extra?: Partial<FurniturePart>
  ) => {
    parts.push({
      id: mkId('tm'),
      name,
      kind: 'profile',
      materialId: cfg.frameMaterial,
      stockMode: 'linear',
      width: Math.max(10, r1(w)),
      height: Math.max(10, r1(h)),
      depth: Math.max(10, r1(d)),
      position: [r1(originX + x), r1(y), r1(originZ + z)],
      rotation: rot,
      groupId,
      ...extra,
    });
  };

  const addPanel = (
    name: string,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    materialId: MaterialId,
    extra?: Partial<FurniturePart>
  ) => {
    parts.push({
      id: mkId('tp'),
      name,
      kind: 'panel',
      materialId,
      width: Math.max(6, r1(w)),
      height: Math.max(6, r1(h)),
      depth: Math.max(6, r1(d)),
      position: [r1(originX + x), r1(y), r1(originZ + z)],
      rotation: [0, 0, 0],
      groupId,
      ...extra,
    });
  };

  // 1. Optional pressure-treated larch floor joists (legary) + Floor platform
  if (useFloorJoists) {
    const usableW = Math.max(0, W - joistW);
    const joistCount = Math.max(2, Math.ceil(usableW / 450) + 1);
    for (let i = 0; i < joistCount; i++) {
      const t = joistCount === 1 ? 0.5 : i / (joistCount - 1);
      const jx = -W / 2 + joistW / 2 + t * usableW;
      addBeam(
        `Legar podłogowy #${i + 1}`,
        joistW,
        joistH,
        D,
        jx,
        joistH / 2,
        0,
        [0, 0, 0],
        { materialId: 'larch_impregnated' }
      );
    }
  }
  if (cfg.addFloor) {
    addPanel('Podłoga konstrukcji', W, floorT, D, 0, joistH + floorT / 2, 0, cfg.floorMaterial);
  }

  // Shed roof underside plane: yRoof(z) = baseY + H + (z + D/2) * tan(pitchRad)
  // Front top plate inner top edge sits at z = D/2 - P, so frontFrameTopH stays strictly below rafters!
  const shedRise = cfg.roofType === 'shed' ? r1(D * Math.tan(pitchRad)) : 0;
  const frontTopH =
    cfg.roofType === 'shed' ? r1(H + Math.max(0, D - P) * Math.tan(pitchRad)) : H;
  const frontCladH = cfg.roofType === 'shed' ? r1(H + shedRise) : H;
  const backTopH = H;
  const backCladH =
    cfg.roofType === 'shed'
      ? Math.max(40, Math.floor(H - cladT * Math.tan(pitchRad)))
      : H;

  if (isSingleWall) {
    // Single timber stud wall frame (e.g. partition or wall segment)
    const wallThick = P;
    addBeam('Podwalina dolna', W, P, wallThick, 0, baseY + P / 2, 0);
    addBeam('Oczep górny', W, P, wallThick, 0, baseY + H - P / 2, 0);
    const innerH = Math.max(40, H - 2 * P);
    const studCount = Math.max(2, Math.ceil((W - P) / 550) + 1);
    for (let i = 0; i < studCount; i++) {
      const t = studCount === 1 ? 0.5 : i / (studCount - 1);
      const sx = -W / 2 + P / 2 + t * (W - P);
      addBeam(`Słupek #${i + 1}`, P, innerH, wallThick, sx, baseY + P + innerH / 2, 0);
    }
    if (cfg.insulation !== 'none') {
      for (let i = 0; i < studCount - 1; i++) {
        const x1 = -W / 2 + P / 2 + (i / (studCount - 1)) * (W - P) + P / 2;
        const x2 = -W / 2 + P / 2 + ((i + 1) / (studCount - 1)) * (W - P) - P / 2;
        const bayW = x2 - x1;
        if (bayW > 30) {
          addPanel(
            `Izolacja #${i + 1}`,
            bayW,
            innerH,
            wallThick,
            (x1 + x2) / 2,
            baseY + P + innerH / 2,
            0,
            cfg.insulation
          );
        }
      }
    }
    if (cfg.claddingStyle !== 'none') {
      addPanel(
        'Poszycie przednie',
        W,
        H,
        cladT,
        0,
        baseY + H / 2,
        wallThick / 2 + cladT / 2,
        cfg.claddingMaterial
      );
    }
  } else {
    // Full 4-wall 3D timber box structure
    const frontInnerH = Math.max(40, frontTopH - 2 * P);
    const backInnerH = Math.max(40, backTopH - 2 * P);

    // Bottom sill plates (podwaliny)
    addBeam('Podwalina przód', W, P, P, 0, baseY + P / 2, D / 2 - P / 2);
    addBeam('Podwalina tył', W, P, P, 0, baseY + P / 2, -D / 2 + P / 2);
    addBeam('Podwalina lewa', P, P, D - 2 * P, -W / 2 + P / 2, baseY + P / 2, 0);
    addBeam('Podwalina prawa', P, P, D - 2 * P, W / 2 - P / 2, baseY + P / 2, 0);

    // Corner posts
    addBeam('Słupek przód-lewy', P, frontInnerH, P, -W / 2 + P / 2, baseY + P + frontInnerH / 2, D / 2 - P / 2);
    addBeam('Słupek przód-prawy', P, frontInnerH, P, W / 2 - P / 2, baseY + P + frontInnerH / 2, D / 2 - P / 2);
    addBeam('Słupek tył-lewy', P, backInnerH, P, -W / 2 + P / 2, baseY + P + backInnerH / 2, -D / 2 + P / 2);
    addBeam('Słupek tył-prawy', P, backInnerH, P, W / 2 - P / 2, baseY + P + backInnerH / 2, -D / 2 + P / 2);

    // Top wall plates (murłaty / oczepy)
    addBeam('Oczep przód', W, P, P, 0, baseY + frontTopH - P / 2, D / 2 - P / 2);
    addBeam('Oczep tył', W, P, P, 0, baseY + backTopH - P / 2, -D / 2 + P / 2);

    if (cfg.roofType === 'shed' && shedRise > 10) {
      // Exact plumb-cut sloped side top plates strictly between front & back plates and flush with roof underside yRoof(z)
      const sideRun = Math.max(20, D - 2 * P);
      const pitchDeg = r1((pitchRad * 180) / Math.PI);
      const sideSlopeLen = sideRun / Math.cos(pitchRad) + P * Math.tan(pitchRad);
      const midY = baseY + H + (D / 2) * Math.tan(pitchRad) - (P / 2) / Math.cos(pitchRad);
      addBeam(
        'Oczep lewy (skos)',
        P,
        P,
        sideSlopeLen,
        -W / 2 + P / 2,
        midY,
        0,
        [-pitchDeg, 0, 0],
        { beamCutStartDeg: -pitchDeg, beamCutEndDeg: pitchDeg, beamCutAxis: 'z' }
      );
      addBeam(
        'Oczep prawy (skos)',
        P,
        P,
        sideSlopeLen,
        W / 2 - P / 2,
        midY,
        0,
        [-pitchDeg, 0, 0],
        { beamCutStartDeg: -pitchDeg, beamCutEndDeg: pitchDeg, beamCutAxis: 'z' }
      );
    } else {
      addBeam('Oczep lewy', P, P, D - 2 * P, -W / 2 + P / 2, baseY + H - P / 2, 0);
      addBeam('Oczep prawy', P, P, D - 2 * P, W / 2 - P / 2, baseY + H - P / 2, 0);
    }

    // Optional front doorway framing studs + lintel when arched entrance is enabled
    const archW = Math.max(160, Math.min(W - 2 * P - 40, Math.round(cfg.archWidthMm)));
    const archH = Math.max(180, Math.min(frontTopH - P - 20, Math.round(cfg.archHeightMm)));
    if (cfg.addArchEntrance) {
      const lintelY = baseY + archH + P / 2;
      if (lintelY + P / 2 <= baseY + frontTopH - P) {
        addBeam('Nadproże wejścia', archW + 2 * P, P, P, 0, lintelY, D / 2 - P / 2);
      }
      const studH = Math.max(40, Math.min(frontInnerH, archH - P));
      if (archW + 2 * P < W - 2 * P - 30) {
        addBeam('Słupek wejścia L', P, studH, P, -archW / 2 - P / 2, baseY + P + studH / 2, D / 2 - P / 2);
        addBeam('Słupek wejścia P', P, studH, P, archW / 2 + P / 2, baseY + P + studH / 2, D / 2 - P / 2);
      }
    }

    // 1b. Optional 45° carpentry wind knee braces (miecze / zastrzały) stiffening posts against lateral wind sway
    if (cfg.addKneeBraces && H >= 1000) {
      const braceT = Math.max(40, Math.min(P, Math.round(P * 0.85)));
      const braceSpan = Math.min(520, Math.max(240, Math.round(Math.min(W, D, H) * 0.24)));
      const braceLen = r1(braceSpan * Math.SQRT2 - braceT * 0.35);

      if (braceSpan * 2 < W - 2 * P - 80 && !cfg.addArchEntrance) {
        const yFrontTop = baseY + frontTopH - P;
        const yBackTop = baseY + backTopH - P;
        const xOff = W / 2 - P - braceSpan / 2;
        const zFront = D / 2 - P / 2;
        const zBack = -D / 2 + P / 2;
        // Front left & right 45° knee braces
        addBeam('Miecz wiatrowy PL 45°', braceLen, braceT, braceT, -xOff, yFrontTop - braceSpan / 2, zFront, [0, 0, 45], {
          beamCutStartDeg: -45,
          beamCutEndDeg: 45,
          beamCutAxis: 'x',
        });
        addBeam('Miecz wiatrowy PP 45°', braceLen, braceT, braceT, xOff, yFrontTop - braceSpan / 2, zFront, [0, 0, -45], {
          beamCutStartDeg: 45,
          beamCutEndDeg: -45,
          beamCutAxis: 'x',
        });
        // Back left & right 45° knee braces
        addBeam('Miecz wiatrowy TL 45°', braceLen, braceT, braceT, -xOff, yBackTop - braceSpan / 2, zBack, [0, 0, 45], {
          beamCutStartDeg: -45,
          beamCutEndDeg: 45,
          beamCutAxis: 'x',
        });
        addBeam('Miecz wiatrowy TP 45°', braceLen, braceT, braceT, xOff, yBackTop - braceSpan / 2, zBack, [0, 0, -45], {
          beamCutStartDeg: 45,
          beamCutEndDeg: -45,
          beamCutAxis: 'x',
        });
      }

      if (braceSpan * 2 < D - 2 * P - 80 && cfg.roofType !== 'shed') {
        const ySideTop = baseY + H - P;
        const zOff = D / 2 - P - braceSpan / 2;
        const xLeft = -W / 2 + P / 2;
        const xRight = W / 2 - P / 2;
        for (const [sideX, sideLabel] of [
          [xLeft, 'L'],
          [xRight, 'P'],
        ] as const) {
          addBeam(`Miecz boczny ${sideLabel}-przód 45°`, braceT, braceT, braceLen, sideX, ySideTop - braceSpan / 2, zOff, [45, 0, 0], {
            beamCutStartDeg: -45,
            beamCutEndDeg: 45,
            beamCutAxis: 'z',
          });
          addBeam(`Miecz boczny ${sideLabel}-tył 45°`, braceT, braceT, braceLen, sideX, ySideTop - braceSpan / 2, -zOff, [-45, 0, 0], {
            beamCutStartDeg: 45,
            beamCutEndDeg: -45,
            beamCutAxis: 'z',
          });
        }
      }
    }

    // 1c. Optional galvanized steel H-anchors under structural corner posts (protects timber from ground moisture)
    if (cfg.addPostAnchors) {
      const anchorW = P + 12;
      const anchorH = Math.min(180, Math.max(100, Math.round(P * 1.5)));
      const postCorners: Array<[number, number, string]> = [
        [-W / 2 + P / 2, D / 2 - P / 2, 'Kotwa słupowa H PL (+30 mm)'],
        [W / 2 - P / 2, D / 2 - P / 2, 'Kotwa słupowa H PP (+30 mm)'],
        [-W / 2 + P / 2, -D / 2 + P / 2, 'Kotwa słupowa H TL (+30 mm)'],
        [W / 2 - P / 2, -D / 2 + P / 2, 'Kotwa słupowa H TP (+30 mm)'],
      ];
      for (const [cx, cz, label] of postCorners) {
        parts.push({
          id: mkId('anc'),
          name: label,
          kind: 'profile',
          materialId: 'steel_galv',
          hardwareTag: 'post_anchor',
          connectorKind: 'angle_bracket_90',
          width: anchorW,
          height: anchorH,
          depth: anchorW,
          position: [r1(originX + cx), r1(anchorH / 2), r1(originZ + cz)],
          rotation: [0, 0, 0],
          groupId,
        });
      }
    }

    // 2. Insulation panels fitted inside wall frames
    if (cfg.insulation !== 'none') {
      // Back wall insulation
      addPanel(
        'Ocieplenie tył',
        W - 2 * P,
        backInnerH,
        P,
        0,
        baseY + P + backInnerH / 2,
        -D / 2 + P / 2,
        cfg.insulation
      );
      // Left & Right side wall insulation
      const sideInsH = Math.min(frontInnerH, backInnerH);
      addPanel(
        'Ocieplenie lewy bok',
        P,
        sideInsH,
        D - 2 * P,
        -W / 2 + P / 2,
        baseY + P + sideInsH / 2,
        0,
        cfg.insulation
      );
      addPanel(
        'Ocieplenie prawy bok',
        P,
        sideInsH,
        D - 2 * P,
        W / 2 - P / 2,
        baseY + P + sideInsH / 2,
        0,
        cfg.insulation
      );
      // Front insulation (respecting doorway if enabled)
      if (!cfg.addArchEntrance) {
        addPanel(
          'Ocieplenie przód',
          W - 2 * P,
          frontInnerH,
          P,
          0,
          baseY + P + frontInnerH / 2,
          D / 2 - P / 2,
          cfg.insulation
        );
      } else {
        const sideStripW = (W - 2 * P - archW - 2 * P) / 2;
        if (sideStripW > 30) {
          addPanel(
            'Ocieplenie przód L',
            sideStripW,
            frontInnerH,
            P,
            -W / 2 + P + sideStripW / 2,
            baseY + P + frontInnerH / 2,
            D / 2 - P / 2,
            cfg.insulation
          );
          addPanel(
            'Ocieplenie przód P',
            sideStripW,
            frontInnerH,
            P,
            W / 2 - P - sideStripW / 2,
            baseY + P + frontInnerH / 2,
            D / 2 - P / 2,
            cfg.insulation
          );
        }
      }
    }

    // 3. Outer Wall Cladding (solid panel OR vertical/horizontal boards)
    if (cfg.claddingStyle !== 'none') {
      const frontCutouts: PartCutout[] | undefined = cfg.addArchEntrance
        ? [
            {
              id: mkId('arch'),
              shape: 'arch',
              archStyle: cfg.archStyle,
              openEdge: 'bottom',
              xMm: 0,
              yMm: -frontCladH / 2 + archH / 2,
              widthMm: archW,
              heightMm: archH,
              label: 'Wejście łukowe',
            },
          ]
        : undefined;

      // Front wall cladding (always solid panel when arched doorway is enabled so the smooth arch cutout shines!)
      if (cfg.claddingStyle === 'panel' || cfg.addArchEntrance) {
        addPanel(
          cfg.addArchEntrance ? 'Ściana przednia z łukiem' : 'Obicie przód',
          W + 2 * cladT,
          frontCladH,
          cladT,
          0,
          baseY + frontCladH / 2,
          D / 2 + cladT / 2,
          cfg.claddingMaterial,
          frontCutouts ? { cutouts: frontCutouts } : undefined
        );
      } else {
        const frontStub: FurniturePart = {
          id: 'tmp_front',
          name: 'Obicie przód',
          kind: 'panel',
          materialId: cfg.claddingMaterial,
          width: W + 2 * cladT,
          height: frontCladH,
          depth: cladT,
          position: [originX, baseY + frontCladH / 2, originZ + D / 2 + cladT / 2],
          rotation: [0, 0, 0],
        };
        parts.push(
          ...generateWallCladding(frontStub, {
            orientation: cfg.claddingStyle === 'vertical_boards' ? 'vertical' : 'horizontal',
            boardWidthMm: cfg.claddingBoardWidthMm || 120,
            thicknessMm: cladT,
            gapMm: 3,
            materialId: cfg.claddingMaterial,
            faceSign: 0,
            groupId,
          })
        );
      }

      // Back wall cladding (trimmed to clear overhang drop cladT * tan(pitch) on shed roofs)
      if (cfg.claddingStyle === 'panel') {
        addPanel(
          'Obicie tył',
          W + 2 * cladT,
          backCladH,
          cladT,
          0,
          baseY + backCladH / 2,
          -D / 2 - cladT / 2,
          cfg.claddingMaterial
        );
      } else {
        const backStub: FurniturePart = {
          id: 'tmp_back',
          name: 'Obicie tył',
          kind: 'panel',
          materialId: cfg.claddingMaterial,
          width: W + 2 * cladT,
          height: backCladH,
          depth: cladT,
          position: [originX, baseY + backCladH / 2, originZ - D / 2 - cladT / 2],
          rotation: [0, 0, 0],
        };
        parts.push(
          ...generateWallCladding(backStub, {
            orientation: cfg.claddingStyle === 'vertical_boards' ? 'vertical' : 'horizontal',
            boardWidthMm: cfg.claddingBoardWidthMm || 120,
            thicknessMm: cladT,
            gapMm: 3,
            materialId: cfg.claddingMaterial,
            faceSign: 0,
            groupId,
          })
        );
      }

      // Side walls cladding (sloped trapezoid when shed roof: rises flush to roof deck underside with 0.0 mm gap!)
      if (cfg.roofType === 'shed' && shedRise > 10) {
        const shedRafterH = Math.max(40, Math.round(P * 1.1));
        const shedSideH = r1(frontCladH + shedRafterH / Math.cos(pitchRad));
        addPanel(
          'Obicie lewy bok (skos)',
          D,
          shedSideH,
          cladT,
          -W / 2 - cladT / 2,
          baseY + shedSideH / 2,
          0,
          cfg.claddingMaterial,
          {
            kind: 'sloped',
            rotation: [0, 90, 0],
            slopeTopLeft: 0,
            slopeTopRight: shedRise,
          }
        );
        addPanel(
          'Obicie prawy bok (skos)',
          D,
          shedSideH,
          cladT,
          W / 2 + cladT / 2,
          baseY + shedSideH / 2,
          0,
          cfg.claddingMaterial,
          {
            kind: 'sloped',
            rotation: [0, 90, 0],
            slopeTopLeft: 0,
            slopeTopRight: shedRise,
          }
        );
      } else if (cfg.claddingStyle === 'panel') {
        addPanel(
          'Obicie lewy bok',
          cladT,
          H,
          D,
          -W / 2 - cladT / 2,
          baseY + H / 2,
          0,
          cfg.claddingMaterial
        );
        addPanel(
          'Obicie prawy bok',
          cladT,
          H,
          D,
          W / 2 + cladT / 2,
          baseY + H / 2,
          0,
          cfg.claddingMaterial
        );
      } else {
        for (const side of [-1, 1] as const) {
          const stub: FurniturePart = {
            id: `tmp_side_${side}`,
            name: side < 0 ? 'Obicie lewy bok' : 'Obicie prawy bok',
            kind: 'panel',
            materialId: cfg.claddingMaterial,
            width: cladT,
            height: H,
            depth: D,
            position: [originX + side * (W / 2 + cladT / 2), baseY + H / 2, originZ],
            rotation: [0, 0, 0],
          };
          parts.push(
            ...generateWallCladding(stub, {
              orientation: cfg.claddingStyle === 'vertical_boards' ? 'vertical' : 'horizontal',
              boardWidthMm: cfg.claddingBoardWidthMm || 120,
              thicknessMm: cladT,
              gapMm: 3,
              materialId: cfg.claddingMaterial,
              faceSign: 0,
              groupId,
            })
          );
        }
      }
    }

    // 4. Roof System (Gable, Shed, or Flat) — bird's-mouth rafters, sealed gables, eave blocking & fascia
    const roofDeckT = 22;
    const rafterH = Math.max(40, Math.round(P * 1.1));
    const rafterW = Math.max(30, Math.round(P * 0.85));

    if (cfg.roofType === 'gable') {
      const halfSpan = W / 2 + (cfg.claddingStyle !== 'none' ? cladT : 0);
      const effectivePitchRad = Math.max(THREE.MathUtils.degToRad(5), pitchRad);
      const pitchDeg = r1((effectivePitchRad * 180) / Math.PI);
      const tanP = Math.tan(effectivePitchRad);
      const cosP = Math.cos(effectivePitchRad);
      const roofLenZ = D + 2 * overhang;
      const wallTopY = baseY + H;

      // Bird's-mouth seat cut (flat horizontal bearing on wall plate, <= 30% rafter depth)
      const { seatW } = computeBirdsmouthMetrics(pitchDeg, halfSpan, rafterH, true);
      const yRafterUnder = (x: number) => wallTopY + (x + halfSpan - seatW) * tanP;
      const yDeckUnder = (x: number) => yRafterUnder(x) + rafterH / cosP;
      const yDeckWall = yDeckUnder(-halfSpan);

      // Carpentry ridge board at x = 0: rafters abut its vertical side faces x = ±ridgeStopX cleanly
      const ridgeW = rafterW;
      const ridgeStopX = Math.min(ridgeW / 2, Math.max(0, halfSpan - seatW - 10));
      const ridgeBotY = yRafterUnder(-ridgeStopX);
      const ridgeTopY = yDeckUnder(-ridgeStopX);
      const ridgeBoardH = rafterH / cosP;
      const ridgeBoardY = ridgeBotY + ridgeBoardH / 2;

      // Fascia boards along eaves when overhang provides enough clearance
      const fasciaT = Math.min(24, Math.max(16, cladT));
      const hasFascia = overhang >= fasciaT + 25;
      const fasciaInset = hasFascia ? fasciaT : 0;

      // Front & Back sealed 8-vertex gable infill panels (0.0 mm gap to roof deck, notched around ridge board)
      if (cfg.claddingStyle !== 'none') {
        const gableSpec = buildSealedGableSpec({
          halfSpan,
          baseY: wallTopY,
          yDeckWall,
          ridgeStopX,
          ridgeBotY,
          ridgeTopY,
          includeRafters: true,
        });
        addPanel(
          'Szczyt przedni (szczelny)',
          gableSpec.width,
          gableSpec.height,
          cladT,
          0,
          gableSpec.centerY,
          D / 2 + cladT / 2,
          cfg.claddingMaterial,
          { kind: 'custom', customPolygon: gableSpec.customPolygon }
        );
        addPanel(
          'Szczyt tylny (szczelny)',
          gableSpec.width,
          gableSpec.height,
          cladT,
          0,
          gableSpec.centerY,
          -D / 2 - cladT / 2,
          cfg.claddingMaterial,
          { kind: 'custom', customPolygon: gableSpec.customPolygon }
        );
      }

      // Ridge board (deska/belka kalenicowa)
      addBeam(
        'Belka kalenicowa',
        ridgeW,
        ridgeBoardH,
        roofLenZ,
        0,
        ridgeBoardY,
        0
      );

      // Bird's-mouth rafter pairs bearing flat on wall plate & abutting ridge board at x = ±ridgeStopX
      const leftRafterSpec = buildBirdsmouthRafterSpec({
        side: -1,
        halfSpan,
        overhangEave: overhang,
        fasciaInset,
        ridgeStopX,
        baseY: wallTopY,
        pitchRad: effectivePitchRad,
        rafterH,
        seatW,
      });
      const rightRafterSpec = buildBirdsmouthRafterSpec({
        side: 1,
        halfSpan,
        overhangEave: overhang,
        fasciaInset,
        ridgeStopX,
        baseY: wallTopY,
        pitchRad: effectivePitchRad,
        rafterH,
        seatW,
      });

      const usableRun = Math.max(0, D - rafterW);
      const rafterCount = Math.max(2, Math.floor(usableRun / Math.max(180, cfg.rafterSpacingMm)) + 1);
      const rafterZs: number[] = [];
      for (let i = 0; i < rafterCount; i++) {
        const t = rafterCount === 1 ? 0.5 : i / (rafterCount - 1);
        const rz = -D / 2 + rafterW / 2 + t * usableRun;
        rafterZs.push(rz);
        if (seatW > 2) {
          addBeam(
            `Krokiew lewa #${i + 1}`,
            leftRafterSpec.width,
            leftRafterSpec.height,
            rafterW,
            leftRafterSpec.worldX,
            leftRafterSpec.worldY,
            rz,
            [0, 0, leftRafterSpec.rotZDeg],
            {
              kind: 'custom',
              stockMode: 'linear',
              customPolygon: leftRafterSpec.customPolygon,
            }
          );
          addBeam(
            `Krokiew prawa #${i + 1}`,
            rightRafterSpec.width,
            rightRafterSpec.height,
            rafterW,
            rightRafterSpec.worldX,
            rightRafterSpec.worldY,
            rz,
            [0, 0, rightRafterSpec.rotZDeg],
            {
              kind: 'custom',
              stockMode: 'linear',
              customPolygon: rightRafterSpec.customPolygon,
            }
          );
        } else {
          const rafterRunX = halfSpan + overhang - fasciaInset - ridgeStopX;
          const rafterLen = rafterRunX / cosP + rafterH * tanP;
          const leftRafterX = -(halfSpan + overhang - fasciaInset + ridgeStopX) / 2;
          const leftRafterY = yRafterUnder(leftRafterX) + (rafterH / 2) / cosP;
          addBeam(
            `Krokiew lewa #${i + 1}`,
            rafterLen,
            rafterH,
            rafterW,
            leftRafterX,
            leftRafterY,
            rz,
            [0, 0, pitchDeg],
            { beamCutStartDeg: -pitchDeg, beamCutEndDeg: pitchDeg, beamCutAxis: 'x' }
          );
          addBeam(
            `Krokiew prawa #${i + 1}`,
            rafterLen,
            rafterH,
            rafterW,
            -leftRafterX,
            leftRafterY,
            rz,
            [0, 0, -pitchDeg],
            { beamCutStartDeg: pitchDeg, beamCutEndDeg: -pitchDeg, beamCutAxis: 'x' }
          );
        }
      }

      // Front & Back king posts (słupki kalenicowe) supporting ridge board cleanly on open frames (carport/pergola)
      if (cfg.claddingStyle === 'none') {
        const kingH = r1(ridgeBotY - wallTopY);
        if (kingH >= 60) {
          const kingW = Math.min(P, Math.max(ridgeW, Math.round(P * 0.85)));
          const kingY = wallTopY + kingH / 2;
          addBeam(
            'Słupek kalenicowy przód',
            kingW,
            kingH,
            P,
            0,
            kingY,
            D / 2 - P / 2
          );
          addBeam(
            'Słupek kalenicowy tył',
            kingW,
            kingH,
            P,
            0,
            kingY,
            -D / 2 + P / 2
          );
        }
      }

      // Gable barge / fly rafters + lookout outriggers supporting front/back OSB roof overhangs
      if (overhang >= rafterW + 20) {
        const bargeZ = D / 2 + overhang - rafterW / 2;
        const lookoutLenZ = overhang - rafterW;
        const lookoutH = Math.max(24, Math.round(rafterH * 0.65));
        const xMid = halfSpan * 0.5;
        const rafterRunX = halfSpan + overhang - fasciaInset - ridgeStopX;
        const bargeRafterLen = rafterRunX / cosP + rafterH * tanP;
        const bargeLeftX = -(halfSpan + overhang - fasciaInset + ridgeStopX) / 2;
        const bargeLeftY = yRafterUnder(bargeLeftX) + (rafterH / 2) / cosP;
        const lookoutHalfProjX = (rafterW / 2) * cosP + (lookoutH / 2) * Math.sin(effectivePitchRad);
        const canPlaceLookouts =
          lookoutLenZ >= 25 &&
          xMid - lookoutHalfProjX > ridgeStopX + 8 &&
          xMid + lookoutHalfProjX < halfSpan + overhang - fasciaInset - 8;

        for (const [sign, label] of [
          [1, 'przód'],
          [-1, 'tył'],
        ] as const) {
          addBeam(
            `Krokiew skrajna okapu L (${label})`,
            bargeRafterLen,
            rafterH,
            rafterW,
            bargeLeftX,
            bargeLeftY,
            sign * bargeZ,
            [0, 0, pitchDeg],
            { beamCutStartDeg: -pitchDeg, beamCutEndDeg: pitchDeg, beamCutAxis: 'x' }
          );
          addBeam(
            `Krokiew skrajna okapu P (${label})`,
            bargeRafterLen,
            rafterH,
            rafterW,
            -bargeLeftX,
            bargeLeftY,
            sign * bargeZ,
            [0, 0, -pitchDeg],
            { beamCutStartDeg: pitchDeg, beamCutEndDeg: -pitchDeg, beamCutAxis: 'x' }
          );
          if (canPlaceLookouts) {
            const lookoutZ = sign * (D / 2 + lookoutLenZ / 2);
            const lookoutY = yDeckUnder(-xMid) - (lookoutH / 2) / cosP;
            addBeam(
              `Wysuwnica okapu L (${label})`,
              rafterW,
              lookoutH,
              lookoutLenZ,
              -xMid,
              lookoutY,
              lookoutZ,
              [0, 0, pitchDeg]
            );
            addBeam(
              `Wysuwnica okapu P (${label})`,
              rafterW,
              lookoutH,
              lookoutLenZ,
              xMid,
              lookoutY,
              lookoutZ,
              [0, 0, -pitchDeg]
            );
          }
        }
      }

      // Optional horizontal collar ties (jętki dachowe) — exact symmetric roof-slope trapezoid flush against rafter undersides
      const useCollarTies = cfg.addCollarTies ?? W >= 1500;
      if (useCollarTies && W >= 1100 && ridgeBotY - wallTopY >= 240) {
        const collarH = Math.max(40, Math.min(rafterH, 90));
        const collarY = wallTopY + (ridgeBotY - wallTopY) * 0.54;
        const xBot = (collarY - collarH / 2 - wallTopY) / tanP - halfSpan + seatW;
        const xTop = (collarY + collarH / 2 - wallTopY) / tanP - halfSpan + seatW;
        const collarSpanBot = r1(-2 * xBot);
        const collarSpanTop = r1(-2 * xTop);
        if (collarSpanTop >= 240 && collarSpanBot > collarSpanTop) {
          const halfBot = collarSpanBot / 2;
          const halfTop = collarSpanTop / 2;
          const halfH = collarH / 2;
          const collarPoly: [number, number][] = [
            [-halfBot, -halfH],
            [halfBot, -halfH],
            [halfTop, halfH],
            [-halfTop, halfH],
          ];
          rafterZs.forEach((rz, idx) => {
            addBeam(
              `Jętka dachowa #${idx + 1}`,
              collarSpanBot,
              collarH,
              rafterW,
              0,
              collarY,
              rz,
              [0, 0, 0],
              { kind: 'custom', stockMode: 'linear', customPolygon: collarPoly }
            );
          });
        }
      }

      // Beveled inter-rafter eave blocking above side walls (seals 0.0 mm gap to roof deck)
      if (cfg.claddingStyle !== 'none') {
        const blockT = cladT;
        const blockRise = r1(blockT * tanP);
        const blockMaxH = r1(Math.max(24, yDeckWall - wallTopY) + blockRise);
        const bays = computeBlockingIntervals(-D / 2, D / 2, rafterZs, rafterW);
        bays.forEach(([z0, z1], idx) => {
          const bayLenZ = z1 - z0;
          const bayZ = (z0 + z1) / 2;
          addPanel(
            `Przewiązka okapowa L #${idx + 1}`,
            blockT,
            blockMaxH,
            bayLenZ,
            -halfSpan + blockT / 2,
            wallTopY + blockMaxH / 2,
            bayZ,
            cfg.claddingMaterial,
            { kind: 'sloped', slopeTopLeft: blockRise, slopeTopRight: 0 }
          );
          addPanel(
            `Przewiązka okapowa P #${idx + 1}`,
            blockT,
            blockMaxH,
            bayLenZ,
            halfSpan - blockT / 2,
            wallTopY + blockMaxH / 2,
            bayZ,
            cfg.claddingMaterial,
            { kind: 'sloped', slopeTopLeft: 0, slopeTopRight: blockRise }
          );
        });
      }

      // Beveled eave fascia boards closing rafter tails cleanly flush under roof deck
      if (hasFascia) {
        const xFasciaOuter = halfSpan + overhang;
        const xFasciaInner = xFasciaOuter - fasciaT;
        const topOuterY = yDeckUnder(-xFasciaOuter);
        const topInnerY = yDeckUnder(-xFasciaInner);
        const botY = Math.min(yRafterUnder(-xFasciaInner), topOuterY - 22);
        const fasciaRise = r1(fasciaT * tanP);
        const fasciaH = r1(topInnerY - botY);
        const fasciaCenterY = botY + fasciaH / 2;
        addPanel(
          'Deska czołowa okapu L',
          fasciaT,
          fasciaH,
          roofLenZ,
          -(xFasciaOuter - fasciaT / 2),
          fasciaCenterY,
          0,
          cfg.claddingStyle !== 'none' ? cfg.claddingMaterial : cfg.frameMaterial,
          { kind: 'sloped', slopeTopLeft: fasciaRise, slopeTopRight: 0 }
        );
        addPanel(
          'Deska czołowa okapu P',
          fasciaT,
          fasciaH,
          roofLenZ,
          xFasciaOuter - fasciaT / 2,
          fasciaCenterY,
          0,
          cfg.claddingStyle !== 'none' ? cfg.claddingMaterial : cfg.frameMaterial,
          { kind: 'sloped', slopeTopLeft: 0, slopeTopRight: fasciaRise }
        );
      }

      // Exact mitered roof sheathing panels kissing at x = 0 with 0.0 mm gap & plumb eave cuts
      const deckRunX = halfSpan + overhang;
      const deckLen = deckRunX / cosP + roofDeckT * tanP;
      const leftDeckX = -deckRunX / 2;
      const leftDeckY = yDeckUnder(leftDeckX) + (roofDeckT / 2) / cosP;

      addPanel(
        'Połać dachu lewa',
        deckLen,
        roofDeckT,
        roofLenZ,
        leftDeckX,
        leftDeckY,
        0,
        cfg.roofMaterial,
        {
          rotation: [0, 0, pitchDeg],
          beamCutStartDeg: -pitchDeg,
          beamCutEndDeg: pitchDeg,
          beamCutAxis: 'x',
        }
      );
      addPanel(
        'Połać dachu prawa',
        deckLen,
        roofDeckT,
        roofLenZ,
        -leftDeckX,
        leftDeckY,
        0,
        cfg.roofMaterial,
        {
          rotation: [0, 0, -pitchDeg],
          beamCutStartDeg: pitchDeg,
          beamCutEndDeg: -pitchDeg,
          beamCutAxis: 'x',
        }
      );

      // Optional separate 4 mm bituminous roof shingle covering layer resting on top of structural deck
      if (cfg.roofCovering === 'roof_shingle' && cfg.roofMaterial !== 'roof_shingle') {
        const coverT = 4;
        const coverLen = deckRunX / cosP + coverT * tanP;
        const leftCoverY = yDeckUnder(leftDeckX) + (roofDeckT + coverT / 2) / cosP;
        addPanel(
          'Pokrycie dachu — gont L (4 mm)',
          coverLen,
          coverT,
          roofLenZ,
          leftDeckX,
          leftCoverY,
          0,
          'roof_shingle',
          {
            rotation: [0, 0, pitchDeg],
            beamCutStartDeg: -pitchDeg,
            beamCutEndDeg: pitchDeg,
            beamCutAxis: 'x',
          }
        );
        addPanel(
          'Pokrycie dachu — gont P (4 mm)',
          coverLen,
          coverT,
          roofLenZ,
          -leftDeckX,
          leftCoverY,
          0,
          'roof_shingle',
          {
            rotation: [0, 0, -pitchDeg],
            beamCutStartDeg: pitchDeg,
            beamCutEndDeg: -pitchDeg,
            beamCutAxis: 'x',
          }
        );
      }

      // Optional counter-battens (kontrłaty 25×50) & tile battens (łaty 40×50 @ 350 mm) above roof deck
      if (cfg.addRoofBattens) {
        const cbH = 25;
        const cbW = 50;
        const batH = 40;
        const batW = 50;
        const battenSpacing = 350;
        const cbLen = deckRunX / cosP;
        const cbOffsetY = (roofDeckT + cbH / 2) / cosP;
        const leftCbY = yDeckUnder(leftDeckX) + cbOffsetY;
        for (let i = 0; i < rafterZs.length; i++) {
          const rz = rafterZs[i];
          addBeam(`Kontrłata 25×50 L #${i + 1}`, cbLen, cbH, cbW, leftDeckX, leftCbY, rz, [0, 0, pitchDeg]);
          addBeam(`Kontrłata 25×50 P #${i + 1}`, cbLen, cbH, cbW, -leftDeckX, leftCbY, rz, [0, 0, -pitchDeg]);
        }
        const slopeLen = deckRunX / cosP;
        const battenRows = Math.max(2, Math.floor((slopeLen - 60) / battenSpacing) + 1);
        for (let r = 0; r < battenRows; r++) {
          const distFromEave = 45 + (r / Math.max(1, battenRows - 1)) * Math.max(0, slopeLen - 90);
          const bxAbs = Math.max(30, deckRunX - distFromEave * cosP);
          const batY = yDeckUnder(-bxAbs) + (roofDeckT + cbH + batH / 2) / cosP;
          addBeam(`Łata dachowa 40×50 L #${r + 1}`, batW, batH, roofLenZ, -bxAbs, batY, 0, [0, 0, pitchDeg]);
          addBeam(`Łata dachowa 40×50 P #${r + 1}`, batW, batH, roofLenZ, bxAbs, batY, 0, [0, 0, -pitchDeg]);
        }
      }
    } else if (cfg.roofType === 'shed') {
      const pitchDeg = r1((pitchRad * 180) / Math.PI);
      const tanP = Math.tan(pitchRad);
      const cosP = Math.cos(pitchRad);
      const totalRunZ = D + 2 * overhang;
      const roofW = W + 2 * overhang + (cfg.claddingStyle !== 'none' ? 2 * cladT : 0);
      const seatW = tanP > 0.03 ? Math.min(P, (rafterH * 0.28) / tanP) : 0;
      const seatDrop = seatW * tanP;
      const underCenterY = baseY + H + (D / 2 - seatW) * tanP;
      const yUnderZ = (z: number) => underCenterY + z * tanP;
      const yDeckUnderZ = (z: number) => yUnderZ(z) + rafterH / cosP;

      const fasciaT = Math.min(24, Math.max(16, cladT));
      const hasFascia = overhang >= fasciaT + 25;
      const fasciaInset = hasFascia ? fasciaT : 0;
      const rafterRunZ = D + 2 * Math.max(0, overhang - fasciaInset);

      const rafterLenZ = rafterRunZ / cosP + rafterH * tanP;
      const rafterCenterY = underCenterY + (rafterH / 2) / cosP;
      const shedRafterSpec =
        seatW > 2
          ? buildShedBirdsmouthRafterSpec({
              run: D,
              overhangEave: overhang,
              fasciaInset,
              baseY: baseY + H,
              pitchRad,
              rafterH,
              seatW,
            })
          : null;

      const usableSpan = Math.max(0, W - rafterW);
      const rafterCount = Math.max(2, Math.floor(usableSpan / Math.max(180, cfg.rafterSpacingMm)) + 1);
      const rafterXs: number[] = [];
      for (let i = 0; i < rafterCount; i++) {
        const t = rafterCount === 1 ? 0.5 : i / (rafterCount - 1);
        const rx = -W / 2 + rafterW / 2 + t * usableSpan;
        rafterXs.push(rx);
        if (shedRafterSpec) {
          addBeam(
            `Krokiew dachowa #${i + 1}`,
            shedRafterSpec.width,
            shedRafterSpec.height,
            rafterW,
            rx,
            shedRafterSpec.worldY,
            shedRafterSpec.worldZ,
            [0, -90, shedRafterSpec.rotZDeg],
            {
              kind: 'custom',
              stockMode: 'linear',
              customPolygon: shedRafterSpec.customPolygon,
              beamCutStartDeg: -pitchDeg,
              beamCutEndDeg: pitchDeg,
            }
          );
        } else {
          addBeam(
            `Krokiew dachowa #${i + 1}`,
            rafterW,
            rafterH,
            rafterLenZ,
            rx,
            rafterCenterY,
            0,
            [-pitchDeg, 0, 0],
            { beamCutStartDeg: -pitchDeg, beamCutEndDeg: pitchDeg, beamCutAxis: 'z' }
          );
        }
      }
      void seatDrop;

      // Beveled inter-rafter eave blocking above front (high) and back (low) top plates
      if (cfg.claddingStyle !== 'none') {
        const blockT = cladT;
        const blockRise = r1(blockT * tanP);
        const bays = computeBlockingIntervals(-W / 2, W / 2, rafterXs, rafterW);
        bays.forEach(([x0, x1], idx) => {
          const bayW = x1 - x0;
          const bayX = (x0 + x1) / 2;
          // Back (low) blocking on top of back plate (y = baseY + H)
          const backBotY = baseY + H;
          const backMaxH = r1(yDeckUnderZ(-D / 2 + blockT) - backBotY);
          if (backMaxH > blockRise + 18) {
            addPanel(
              `Przewiązka okapowa tył #${idx + 1}`,
              blockT,
              backMaxH,
              bayW,
              bayX,
              backBotY + backMaxH / 2,
              -D / 2 + blockT / 2,
              cfg.claddingMaterial,
              { kind: 'sloped', rotation: [0, 90, 0], slopeTopLeft: 0, slopeTopRight: blockRise }
            );
          }
          // Front (high) blocking on top of front plate (y = baseY + frontTopH)
          const frontBotY = baseY + frontTopH;
          const frontMaxH = r1(yDeckUnderZ(D / 2) - frontBotY);
          if (frontMaxH > blockRise + 18) {
            addPanel(
              `Przewiązka okapowa przód #${idx + 1}`,
              blockT,
              frontMaxH,
              bayW,
              bayX,
              frontBotY + frontMaxH / 2,
              D / 2 - blockT / 2,
              cfg.claddingMaterial,
              { kind: 'sloped', rotation: [0, 90, 0], slopeTopLeft: 0, slopeTopRight: blockRise }
            );
          }
        });
      }

      // Front & Back beveled fascia boards closing rafter ends
      if (hasFascia) {
        const fasciaRise = r1(fasciaT * tanP);
        const fasciaMat = cfg.claddingStyle !== 'none' ? cfg.claddingMaterial : cfg.frameMaterial;
        // Back (low) fascia
        const zBackOuter = -(D / 2 + overhang);
        const zBackInner = zBackOuter + fasciaT;
        const backTopOuter = yDeckUnderZ(zBackOuter);
        const backTopInner = yDeckUnderZ(zBackInner);
        const backBot = Math.min(yUnderZ(zBackInner), backTopOuter - 22);
        const backFasciaH = r1(backTopInner - backBot);
        addPanel(
          'Deska czołowa okapu tył',
          fasciaT,
          backFasciaH,
          roofW,
          0,
          backBot + backFasciaH / 2,
          zBackOuter + fasciaT / 2,
          fasciaMat,
          { kind: 'sloped', rotation: [0, 90, 0], slopeTopLeft: 0, slopeTopRight: fasciaRise }
        );
        // Front (high) fascia
        const zFrontOuter = D / 2 + overhang;
        const zFrontInner = zFrontOuter - fasciaT;
        const frontTopOuter = yDeckUnderZ(zFrontOuter);
        const frontTopInner = yDeckUnderZ(zFrontInner);
        const frontBot = Math.min(yUnderZ(zFrontInner), frontTopInner - 22);
        const frontFasciaH = r1(frontTopOuter - frontBot);
        addPanel(
          'Deska czołowa okapu przód',
          fasciaT,
          frontFasciaH,
          roofW,
          0,
          frontBot + frontFasciaH / 2,
          zFrontOuter - fasciaT / 2,
          fasciaMat,
          { kind: 'sloped', rotation: [0, 90, 0], slopeTopLeft: 0, slopeTopRight: fasciaRise }
        );
      }

      const deckLenZ = totalRunZ / cosP + roofDeckT * tanP;
      const deckCenterY = underCenterY + (rafterH + roofDeckT / 2) / cosP;
      addPanel(
        'Połać dachu (jednospadowy)',
        roofW,
        roofDeckT,
        deckLenZ,
        0,
        deckCenterY,
        0,
        cfg.roofMaterial,
        {
          rotation: [-pitchDeg, 0, 0],
          beamCutStartDeg: -pitchDeg,
          beamCutEndDeg: pitchDeg,
          beamCutAxis: 'z',
        }
      );
      if (cfg.roofCovering === 'roof_shingle' && cfg.roofMaterial !== 'roof_shingle') {
        const coverT = 4;
        const coverLenZ = totalRunZ / cosP + coverT * tanP;
        const coverCenterY = underCenterY + (rafterH + roofDeckT + coverT / 2) / cosP;
        addPanel(
          'Pokrycie dachu — gont (4 mm)',
          roofW,
          coverT,
          coverLenZ,
          0,
          coverCenterY,
          0,
          'roof_shingle',
          {
            rotation: [-pitchDeg, 0, 0],
            beamCutStartDeg: -pitchDeg,
            beamCutEndDeg: pitchDeg,
            beamCutAxis: 'z',
          }
        );
      }
      if (cfg.addRoofBattens) {
        const cbH = 25;
        const cbW = 50;
        const batH = 40;
        const batW = 50;
        const battenSpacing = 350;
        const cbLenZ = totalRunZ / cosP;
        const cbCenterY = underCenterY + (rafterH + roofDeckT + cbH / 2) / cosP;
        for (let i = 0; i < rafterXs.length; i++) {
          addBeam(`Kontrłata 25×50 #${i + 1}`, cbW, cbH, cbLenZ, rafterXs[i], cbCenterY, 0, [-pitchDeg, 0, 0]);
        }
        const battenRows = Math.max(2, Math.floor((cbLenZ - 60) / battenSpacing) + 1);
        for (let r = 0; r < battenRows; r++) {
          const frac = r / Math.max(1, battenRows - 1);
          const bz = -(totalRunZ / 2 - 40) + frac * Math.max(0, totalRunZ - 80);
          const batY = yDeckUnderZ(bz) + (roofDeckT + cbH + batH / 2) / cosP;
          addBeam(`Łata dachowa 40×50 #${r + 1}`, roofW, batH, batW, 0, batY, bz, [-pitchDeg, 0, 0]);
        }
      }
    } else if (cfg.roofType === 'flat') {
      const roofW = W + 2 * overhang;
      const roofD = D + 2 * overhang;
      addPanel(
        'Płyta górna / dach płaski',
        roofW,
        roofDeckT,
        roofD,
        0,
        baseY + H + roofDeckT / 2,
        0,
        cfg.roofMaterial
      );
      if (cfg.roofCovering === 'roof_shingle' && cfg.roofMaterial !== 'roof_shingle') {
        addPanel(
          'Pokrycie dachu — gont (4 mm)',
          roofW,
          4,
          roofD,
          0,
          baseY + H + roofDeckT + 2,
          0,
          'roof_shingle'
        );
      }
    }

    // 5. Galvanized Timber Corner Brackets (złącza ciesielskie 90×90 — flush against inner post & sill faces)
    if (cfg.addCornerBrackets) {
      const bSize = Math.min(70, Math.max(40, P));
      const bDepth = Math.max(30, Math.round(P * 0.7));
      const corners: Array<{ x: number; z: number; rotY: number; label: string }> = [
        { x: -W / 2 + P + bSize / 2, z: D / 2 - P - bDepth / 2, rotY: 0, label: 'Kątownik PL' },
        { x: W / 2 - P - bDepth / 2, z: D / 2 - P - bSize / 2, rotY: -90, label: 'Kątownik PP' },
        { x: -W / 2 + P + bDepth / 2, z: -D / 2 + P + bSize / 2, rotY: 90, label: 'Kątownik TL' },
        { x: W / 2 - P - bSize / 2, z: -D / 2 + P + bDepth / 2, rotY: 180, label: 'Kątownik TP' },
      ];
      for (const c of corners) {
        parts.push({
          id: mkId('tc'),
          name: `${c.label} 90°`,
          kind: 'profile',
          materialId: 'steel_galv',
          hardwareTag: 'timber_connector',
          connectorKind: 'angle_bracket_90',
          width: bSize,
          height: bSize,
          depth: bDepth,
          position: [r1(originX + c.x), r1(baseY + P + bSize / 2), r1(originZ + c.z)],
          rotation: [0, c.rotY, 0],
          groupId,
        });
      }
    }
  }

  const fasteners = cfg.autoFasteners
    ? autoDetectJointFasteners(parts, [], 'wood_4x45')
    : [];

  return { parts, fasteners, groupId };
}

// Standalone roof types re-exported from ../types/furniture at top of file

export interface RoofTargetFootprint {
  widthMm: number;
  depthMm: number;
  baseYMm: number;
  minYMm: number;
  centerXMm: number;
  centerZMm: number;
  partCount: number;
  dominantPanelMaterial: MaterialId;
  dominantFrameMaterial: MaterialId;
  suggestedRidgeAxis: RoofRidgeAxis;
}

/**
 * Measures the exact world-space footprint & top elevation of an existing set of user-built parts
 * so a standalone roof can be placed squarely on top with 0 mm guesswork.
 */
export function computeRoofTargetFootprint(
  parts: FurniturePart[]
): RoofTargetFootprint | null {
  const isTiltedDeg = (deg: number) => {
    const m = Math.abs(deg || 0) % 90;
    return m > 3 && m < 87;
  };
  const isExistingRoofPart = (p: FurniturePart) => {
    if (p.groupId && /^dach\b/i.test(p.groupId.trim())) return true;
    if (isTiltedDeg(p.rotation?.[0] ?? 0) || isTiltedDeg(p.rotation?.[2] ?? 0)) return true;
    if (/połać|krokiew|kalenic|gąsior|dach\b|szczyt dachu|klin boczny|płyta dachu|belka dachowa/i.test(p.name)) {
      return true;
    }
    return false;
  };

  const allStructural = parts.filter(
    (p) =>
      !p.hidden &&
      p.kind !== 'appliance' &&
      p.hardwareTag !== 'timber_connector' &&
      p.hardwareTag !== 'leg'
  );
  if (allStructural.length === 0) return null;

  const nonRoof = allStructural.filter((p) => !isExistingRoofPart(p));
  const structural = nonRoof.length > 0 ? nonRoof : allStructural;

  const entries = structural.map((p) => {
    const b = getPartWorldBox(p);
    return {
      part: p,
      box: b,
      spanX: b.maxX - b.minX,
      spanY: b.maxY - b.minY,
      spanZ: b.maxZ - b.minZ,
    };
  });

  let minY = Infinity;
  let globalMaxY = -Infinity;
  for (const e of entries) {
    if (e.box.minY < minY) minY = e.box.minY;
    if (e.box.maxY > globalMaxY) globalMaxY = e.box.maxY;
  }
  const totalH = Math.max(1, globalMaxY - minY);

  // Cluster wall-top elevations (within ±15 mm) weighted by horizontal span so a single stray tall post
  // or chimney does not lift the entire roof above the actual wall plates.
  const upperCandidates = entries.filter((e) => e.box.maxY >= minY + totalH * 0.45);
  const topPool = upperCandidates.length > 0 ? upperCandidates : entries;

  const clusters: Array<{ sumY: number; count: number; maxY: number; weight: number }> = [];
  for (const e of topPool) {
    const w = Math.max(20, Math.max(e.spanX, e.spanZ));
    let matched = false;
    for (const c of clusters) {
      if (Math.abs(e.box.maxY - c.sumY / c.count) <= 15) {
        c.sumY += e.box.maxY;
        c.count += 1;
        if (e.box.maxY > c.maxY) c.maxY = e.box.maxY;
        c.weight += w;
        matched = true;
        break;
      }
    }
    if (!matched) {
      clusters.push({ sumY: e.box.maxY, count: 1, maxY: e.box.maxY, weight: w });
    }
  }

  const totalUpperWeight = clusters.reduce((s, c) => s + c.weight, 0);
  // Pick the highest cluster that represents a meaningful wall top (>= 18% of upper horizontal span)
  clusters.sort((a, b) => b.maxY - a.maxY);
  const wallTopCluster =
    clusters.find((c) => c.weight >= totalUpperWeight * 0.18) ?? clusters[0];
  const baseY = wallTopCluster ? wallTopCluster.maxY : globalMaxY;

  // Compute horizontal footprint from wall-level parts reaching near baseY so wider lower floor decks/porches
  // do not bloat the roof's wall-top footprint.
  const wallBandMinY = baseY - Math.max(80, totalH * 0.25);
  const wallFootprintEntries = entries.filter(
    (e) => e.box.maxY >= wallBandMinY && e.box.maxY <= baseY + 25
  );
  const footprintPool = wallFootprintEntries.length >= 2 ? wallFootprintEntries : entries;

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const e of footprintPool) {
    if (e.box.minX < minX) minX = e.box.minX;
    if (e.box.maxX > maxX) maxX = e.box.maxX;
    if (e.box.minZ < minZ) minZ = e.box.minZ;
    if (e.box.maxZ > maxZ) maxZ = e.box.maxZ;
  }

  const panelMatCounts = new Map<MaterialId, number>();
  const frameMatCounts = new Map<MaterialId, number>();
  for (const p of structural) {
    if (p.materialId !== 'styrofoam_eps' && p.materialId !== 'mineral_wool') {
      if (p.kind === 'profile') {
        frameMatCounts.set(p.materialId, (frameMatCounts.get(p.materialId) ?? 0) + 1);
      } else {
        panelMatCounts.set(p.materialId, (panelMatCounts.get(p.materialId) ?? 0) + 1);
      }
    }
  }

  let dominantPanelMaterial: MaterialId = 'osb3';
  let maxPanelCount = 0;
  for (const [m, c] of panelMatCounts) {
    if (c > maxPanelCount) {
      maxPanelCount = c;
      dominantPanelMaterial = m;
    }
  }

  let dominantFrameMaterial: MaterialId = 'pine_timber';
  let maxFrameCount = 0;
  for (const [m, c] of frameMatCounts) {
    if (c > maxFrameCount) {
      maxFrameCount = c;
      dominantFrameMaterial = m;
    }
  }

  const r1 = (v: number) => Math.round(v * 10) / 10;
  const widthMm = Math.max(100, r1(maxX - minX));
  const depthMm = Math.max(100, r1(maxZ - minZ));
  const suggestedRidgeAxis: RoofRidgeAxis = widthMm > depthMm * 1.12 ? 'x' : 'z';

  return {
    widthMm,
    depthMm,
    baseYMm: r1(baseY),
    minYMm: r1(minY),
    centerXMm: r1((minX + maxX) / 2),
    centerZMm: r1((minZ + maxZ) / 2),
    partCount: structural.length,
    dominantPanelMaterial,
    dominantFrameMaterial,
    suggestedRidgeAxis,
  };
}

/**
 * Generates ONLY a custom standalone 3D roof (gable, shed, or flat — rafters, ridge beam,
 * optional triangular gables, and roof sheathing/covering) resting cleanly at `cfg.baseYMm`
 * centered over the user's existing structure at `(cfg.centerXMm, cfg.centerZMm)`.
 */
export function buildStandaloneRoof(
  cfg: StandaloneRoofConfig,
  existingGroupId?: string
): { parts: FurniturePart[]; fasteners: Fastener[]; groupId?: string } {
  const parts: FurniturePart[] = [];
  const stamp = Date.now().toString(36);
  const groupId = existingGroupId ?? (cfg.groupRoof ? `Dach ${stamp.slice(-3).toUpperCase()}` : undefined);
  const idScope = groupId ? `r_${hashGroupId(groupId)}` : `r_${stamp}`;
  let seq = 1;
  const mkId = (prefix: string) => `${idScope}__${prefix}_${seq++}`;
  const r1 = (v: number) => Math.round(v * 10) / 10;

  const W = Math.max(120, cfg.widthMm);
  const D = Math.max(120, cfg.depthMm);
  const baseY = cfg.baseYMm;
  const pitchDegRaw = Math.max(5, Math.min(55, cfg.pitchDeg));
  const pitchRad = THREE.MathUtils.degToRad(pitchDegRaw);
  const overhangEave = Math.max(0, Math.min(800, cfg.overhangEaveMm));
  const overhangGable = Math.max(0, Math.min(800, cfg.overhangGableMm));
  const rafterW = Math.max(20, Math.min(160, Math.round(cfg.rafterWidthMm)));
  const rafterH = Math.max(30, Math.min(260, Math.round(cfg.rafterHeightMm)));
  const spacing = Math.max(150, Math.min(1200, Math.round(cfg.rafterSpacingMm)));
  const deckT = Math.max(6, Math.min(60, Math.round(cfg.deckThicknessMm)));
  const gableT = Math.max(8, Math.min(60, Math.round(cfg.gableThicknessMm)));

  // Determine canonical orientation yaw so all geometry is built cleanly in local frame then rotated around Y
  let yawDeg = 0;
  let span = W;
  let run = D;

  if (cfg.roofType === 'gable') {
    if (cfg.ridgeAxis === 'x') {
      yawDeg = 90;
      span = D;
      run = W;
    }
  } else if (cfg.roofType === 'shed') {
    if (cfg.shedSlopeDir === 'front') {
      yawDeg = 180;
    } else if (cfg.shedSlopeDir === 'left') {
      yawDeg = 90;
      span = D;
      run = W;
    } else if (cfg.shedSlopeDir === 'right') {
      yawDeg = -90;
      span = D;
      run = W;
    }
  }

  const yawRad = THREE.MathUtils.degToRad(yawDeg);
  const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawRad);

  const transformPart = (
    localPos: [number, number, number],
    localRotDeg: [number, number, number]
  ): { position: [number, number, number]; rotation: [number, number, number] } => {
    const v = new THREE.Vector3(localPos[0], localPos[1], localPos[2]);
    if (Math.abs(yawDeg) > 0.01) {
      v.applyQuaternion(qYaw);
    }
    const qLocal = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(
        THREE.MathUtils.degToRad(localRotDeg[0]),
        THREE.MathUtils.degToRad(localRotDeg[1]),
        THREE.MathUtils.degToRad(localRotDeg[2]),
        'XYZ'
      )
    );
    const qFinal = Math.abs(yawDeg) > 0.01 ? qYaw.clone().multiply(qLocal) : qLocal;
    const eFinal = new THREE.Euler().setFromQuaternion(qFinal, 'XYZ');
    return {
      position: [r1(cfg.centerXMm + v.x), r1(v.y), r1(cfg.centerZMm + v.z)],
      rotation: [
        r1(THREE.MathUtils.radToDeg(eFinal.x)),
        r1(THREE.MathUtils.radToDeg(eFinal.y)),
        r1(THREE.MathUtils.radToDeg(eFinal.z)),
      ],
    };
  };

  const pushPart = (
    prefix: string,
    name: string,
    kind: FurniturePart['kind'],
    w: number,
    h: number,
    d: number,
    localPos: [number, number, number],
    localRotDeg: [number, number, number],
    materialId: MaterialId,
    extra?: Partial<FurniturePart>
  ) => {
    const { position, rotation } = transformPart(localPos, localRotDeg);
    parts.push({
      id: mkId(prefix),
      name,
      kind,
      materialId,
      width: Math.max(4, r1(w)),
      height: Math.max(4, r1(h)),
      depth: Math.max(4, r1(d)),
      position,
      rotation,
      groupId,
      ...extra,
    });
  };

  if (cfg.roofType === 'gable') {
    const halfSpan = span / 2;
    const roofLenZ = run + 2 * overhangGable;
    const pitchDeg = r1(pitchDegRaw);
    const tanP = Math.tan(pitchRad);
    const cosP = Math.cos(pitchRad);

    const useBirdsmouth = cfg.includeRafters && (cfg.includeBirdsmouth ?? true);
    const useEaveBlocking = cfg.includeRafters && (cfg.includeEaveBlocking ?? cfg.includeGables);
    const fasciaT = Math.min(24, Math.max(16, gableT));
    const useFascia = cfg.includeRafters && (cfg.includeFascia ?? true) && overhangEave >= fasciaT + 25;
    const fasciaInset = useFascia ? fasciaT : 0;

    // Bird's-mouth seat cut (flat horizontal wall-plate bearing, <= 30% rafter depth)
    const { seatW, seatDrop } = computeBirdsmouthMetrics(pitchDegRaw, halfSpan, rafterH, useBirdsmouth);
    const yRafterUnder = (x: number) => baseY + (x + halfSpan - seatW) * tanP;
    const yDeckUnder = (x: number) => yRafterUnder(x) + (cfg.includeRafters ? rafterH / cosP : 0);
    const yDeckWall = yDeckUnder(-halfSpan);

    const ridgeW = rafterW;
    const ridgeStopX = cfg.includeRafters
      ? Math.min(ridgeW / 2, Math.max(0, halfSpan - seatW - 10))
      : 0;
    const ridgeBotY = yRafterUnder(-ridgeStopX);
    const ridgeTopY = yDeckUnder(-ridgeStopX);
    const ridgeBoardH = rafterH / cosP;
    const ridgeBoardY = ridgeBotY + ridgeBoardH / 2;

    // 1. Optional sealed gable infills (rise flush to roof deck underside with 3-sided ridge notch -> 0.0 mm gap & collision)
    if (cfg.includeGables) {
      const gableZ = Math.max(0, run / 2 - gableT / 2);
      const gableSpec = buildSealedGableSpec({
        halfSpan,
        baseY,
        yDeckWall,
        ridgeStopX,
        ridgeBotY,
        ridgeTopY,
        includeRafters: cfg.includeRafters,
      });
      pushPart(
        'rg',
        'Szczyt dachu #1',
        'custom',
        gableSpec.width,
        gableSpec.height,
        gableT,
        [0, gableSpec.centerY, gableZ],
        [0, 0, 0],
        cfg.gableMaterial,
        { customPolygon: gableSpec.customPolygon }
      );
      pushPart(
        'rg',
        'Szczyt dachu #2',
        'custom',
        gableSpec.width,
        gableSpec.height,
        gableT,
        [0, gableSpec.centerY, -gableZ],
        [0, 0, 0],
        cfg.gableMaterial,
        { customPolygon: gableSpec.customPolygon }
      );
    }

    // 2. Optional rafters + ridge board + inter-rafter eave blocking + fascia + gable lookouts
    if (cfg.includeRafters) {
      pushPart(
        'rk',
        'Belka kalenicowa',
        'profile',
        ridgeW,
        ridgeBoardH,
        roofLenZ,
        [0, ridgeBoardY, 0],
        [0, 0, 0],
        cfg.rafterMaterial
      );

      const rafterRunX = halfSpan + overhangEave - fasciaInset - ridgeStopX;
      const rafterLen = rafterRunX / cosP + rafterH * tanP;
      const leftRafterX = -(halfSpan + overhangEave - fasciaInset + ridgeStopX) / 2;
      const leftRafterY = yRafterUnder(leftRafterX) + (rafterH / 2) / cosP;
      const rightRafterX = -leftRafterX;

      const leftBmSpec =
        seatW > 2
          ? buildBirdsmouthRafterSpec({
              side: -1,
              halfSpan,
              overhangEave,
              fasciaInset,
              ridgeStopX,
              baseY,
              pitchRad,
              rafterH,
              seatW,
            })
          : null;
      const rightBmSpec =
        seatW > 2
          ? buildBirdsmouthRafterSpec({
              side: 1,
              halfSpan,
              overhangEave,
              fasciaInset,
              ridgeStopX,
              baseY,
              pitchRad,
              rafterH,
              seatW,
            })
          : null;

      const zInset = (cfg.includeGables ? gableT : 0) + rafterW / 2;
      const zMin = -run / 2 + zInset;
      const zMax = run / 2 - zInset;
      const rafterZs: number[] = [];
      if (zMax <= zMin + 1) {
        rafterZs.push(0);
      } else {
        const usableRun = zMax - zMin;
        const rafterCount = Math.max(2, Math.ceil(usableRun / spacing) + 1);
        for (let i = 0; i < rafterCount; i++) {
          const t = rafterCount === 1 ? 0.5 : i / (rafterCount - 1);
          rafterZs.push(zMin + t * usableRun);
        }
      }

      rafterZs.forEach((rz, idx) => {
        if (leftBmSpec && rightBmSpec) {
          pushPart(
            'rr',
            `Krokiew lewa #${idx + 1}`,
            'custom',
            leftBmSpec.width,
            leftBmSpec.height,
            rafterW,
            [leftBmSpec.worldX, leftBmSpec.worldY, rz],
            [0, 0, leftBmSpec.rotZDeg],
            cfg.rafterMaterial,
            { stockMode: 'linear', customPolygon: leftBmSpec.customPolygon }
          );
          pushPart(
            'rr',
            `Krokiew prawa #${idx + 1}`,
            'custom',
            rightBmSpec.width,
            rightBmSpec.height,
            rafterW,
            [rightBmSpec.worldX, rightBmSpec.worldY, rz],
            [0, 0, rightBmSpec.rotZDeg],
            cfg.rafterMaterial,
            { stockMode: 'linear', customPolygon: rightBmSpec.customPolygon }
          );
        } else {
          pushPart(
            'rr',
            `Krokiew lewa #${idx + 1}`,
            'profile',
            rafterLen,
            rafterH,
            rafterW,
            [leftRafterX, leftRafterY, rz],
            [0, 0, pitchDeg],
            cfg.rafterMaterial,
            { beamCutStartDeg: -pitchDeg, beamCutEndDeg: pitchDeg, beamCutAxis: 'x' }
          );
          pushPart(
            'rr',
            `Krokiew prawa #${idx + 1}`,
            'profile',
            rafterLen,
            rafterH,
            rafterW,
            [rightRafterX, leftRafterY, rz],
            [0, 0, -pitchDeg],
            cfg.rafterMaterial,
            { beamCutStartDeg: pitchDeg, beamCutEndDeg: -pitchDeg, beamCutAxis: 'x' }
          );
        }
      });

      // Optional gable collar ties (jętki dachowe) — exact symmetric roof-slope trapezoid flush against rafter undersides
      const useCollarTies = cfg.includeCollarTies ?? span >= 1600;
      if (useCollarTies && span >= 1100 && ridgeBotY - baseY >= 240) {
        const collarH = Math.max(40, Math.min(rafterH, 90));
        const collarY = baseY + (ridgeBotY - baseY) * 0.54;
        const xBot = (collarY - collarH / 2 - baseY) / tanP - halfSpan + seatW;
        const xTop = (collarY + collarH / 2 - baseY) / tanP - halfSpan + seatW;
        const collarSpanBot = r1(-2 * xBot);
        const collarSpanTop = r1(-2 * xTop);
        if (collarSpanTop >= 240 && collarSpanBot > collarSpanTop) {
          const halfBot = collarSpanBot / 2;
          const halfTop = collarSpanTop / 2;
          const halfH = collarH / 2;
          const collarPoly: [number, number][] = [
            [-halfBot, -halfH],
            [halfBot, -halfH],
            [halfTop, halfH],
            [-halfTop, halfH],
          ];
          rafterZs.forEach((rz, idx) => {
            pushPart(
              'rj',
              `Jętka dachowa #${idx + 1}`,
              'custom',
              collarSpanBot,
              collarH,
              rafterW,
              [0, collarY, rz],
              [0, 0, 0],
              cfg.rafterMaterial,
              { stockMode: 'linear', customPolygon: collarPoly }
            );
          });
        }
      }

      // Beveled inter-rafter eave blocking sealing side walls flush to roof deck underside
      if (useEaveBlocking) {
        const blockT = gableT;
        const blockRise = r1(blockT * tanP);
        const blockMinH = Math.max(22, yDeckWall - baseY);
        const blockMaxH = r1(blockMinH + blockRise);
        const zWallStart = -run / 2 + (cfg.includeGables ? gableT : 0);
        const zWallEnd = run / 2 - (cfg.includeGables ? gableT : 0);
        const bays = computeBlockingIntervals(zWallStart, zWallEnd, rafterZs, rafterW);
        bays.forEach(([z0, z1], idx) => {
          const bayLenZ = z1 - z0;
          const bayZ = (z0 + z1) / 2;
          pushPart(
            'rb',
            `Przewiązka okapowa L #${idx + 1}`,
            'sloped',
            blockT,
            blockMaxH,
            bayLenZ,
            [-halfSpan + blockT / 2, baseY + blockMaxH / 2, bayZ],
            [0, 0, 0],
            cfg.gableMaterial,
            { slopeTopLeft: blockRise, slopeTopRight: 0 }
          );
          pushPart(
            'rb',
            `Przewiązka okapowa P #${idx + 1}`,
            'sloped',
            blockT,
            blockMaxH,
            bayLenZ,
            [halfSpan - blockT / 2, baseY + blockMaxH / 2, bayZ],
            [0, 0, 0],
            cfg.gableMaterial,
            { slopeTopLeft: 0, slopeTopRight: blockRise }
          );
        });
      }

      // Barge / fly rafters + lookout purlins supporting gable overhang when overhangGable >= rafterW + 20
      if (overhangGable >= rafterW + 20) {
        const bargeZ = run / 2 + overhangGable - rafterW / 2;
        const lookoutLenZ = overhangGable - rafterW;
        const lookoutH = Math.max(24, Math.round(rafterH * 0.65));
        const xMid = halfSpan * 0.5;
        const lookoutHalfProjX = (rafterW / 2) * cosP + (lookoutH / 2) * Math.sin(pitchRad);
        const canPlaceLookouts =
          lookoutLenZ >= 25 &&
          xMid - lookoutHalfProjX > ridgeStopX + 8 &&
          xMid + lookoutHalfProjX < halfSpan + overhangEave - fasciaInset - 8;

        for (const [sign, label] of [
          [1, 'przód'],
          [-1, 'tył'],
        ] as const) {
          pushPart(
            'rr',
            `Krokiew skrajna okapu L (${label})`,
            'profile',
            rafterLen,
            rafterH,
            rafterW,
            [leftRafterX, leftRafterY, sign * bargeZ],
            [0, 0, pitchDeg],
            cfg.rafterMaterial,
            { beamCutStartDeg: -pitchDeg, beamCutEndDeg: pitchDeg, beamCutAxis: 'x' }
          );
          pushPart(
            'rr',
            `Krokiew skrajna okapu P (${label})`,
            'profile',
            rafterLen,
            rafterH,
            rafterW,
            [rightRafterX, leftRafterY, sign * bargeZ],
            [0, 0, -pitchDeg],
            cfg.rafterMaterial,
            { beamCutStartDeg: pitchDeg, beamCutEndDeg: -pitchDeg, beamCutAxis: 'x' }
          );

          if (canPlaceLookouts) {
            const lookoutZ = sign * (run / 2 + lookoutLenZ / 2);
            const lookoutY = yDeckUnder(-xMid) - (lookoutH / 2) / cosP;
            pushPart(
              'rl',
              `Wysięgnik okapu L (${label})`,
              'profile',
              rafterW,
              lookoutH,
              lookoutLenZ,
              [-xMid, lookoutY, lookoutZ],
              [0, 0, pitchDeg],
              cfg.rafterMaterial
            );
            pushPart(
              'rl',
              `Wysięgnik okapu P (${label})`,
              'profile',
              rafterW,
              lookoutH,
              lookoutLenZ,
              [xMid, lookoutY, lookoutZ],
              [0, 0, -pitchDeg],
              cfg.rafterMaterial
            );
          }
        }
      }

      // Beveled eave fascia boards closing rafter ends flush under roof deck
      if (useFascia) {
        const xFasciaOuter = halfSpan + overhangEave;
        const xFasciaInner = xFasciaOuter - fasciaT;
        const topOuterY = yDeckUnder(-xFasciaOuter);
        const topInnerY = yDeckUnder(-xFasciaInner);
        const botY = Math.min(yRafterUnder(-xFasciaInner), topOuterY - 22);
        const fasciaRise = r1(fasciaT * tanP);
        const fasciaH = r1(topInnerY - botY);
        const fasciaCenterY = botY + fasciaH / 2;
        pushPart(
          'rf',
          'Deska czołowa okapu L',
          'sloped',
          fasciaT,
          fasciaH,
          roofLenZ,
          [-(xFasciaOuter - fasciaT / 2), fasciaCenterY, 0],
          [0, 0, 0],
          cfg.rafterMaterial,
          { slopeTopLeft: fasciaRise, slopeTopRight: 0 }
        );
        pushPart(
          'rf',
          'Deska czołowa okapu P',
          'sloped',
          fasciaT,
          fasciaH,
          roofLenZ,
          [xFasciaOuter - fasciaT / 2, fasciaCenterY, 0],
          [0, 0, 0],
          cfg.rafterMaterial,
          { slopeTopLeft: 0, slopeTopRight: fasciaRise }
        );
      }
    }

    // 3. Optional roof sheathing / covering panels (exact mitered ridge join at x = 0, 0.0 mm gap)
    if (cfg.includeDeck) {
      const deckRunX = halfSpan + overhangEave;
      const deckLen = deckRunX / cosP + deckT * tanP;
      const leftDeckX = -deckRunX / 2;
      const leftDeckY = yDeckUnder(leftDeckX) + (deckT / 2) / cosP;

      pushPart(
        'rp',
        'Połać dachu lewa',
        'panel',
        deckLen,
        deckT,
        roofLenZ,
        [leftDeckX, leftDeckY, 0],
        [0, 0, pitchDeg],
        cfg.deckMaterial,
        { beamCutStartDeg: -pitchDeg, beamCutEndDeg: pitchDeg, beamCutAxis: 'x' }
      );
      pushPart(
        'rp',
        'Połać dachu prawa',
        'panel',
        deckLen,
        deckT,
        roofLenZ,
        [-leftDeckX, leftDeckY, 0],
        [0, 0, -pitchDeg],
        cfg.deckMaterial,
        { beamCutStartDeg: pitchDeg, beamCutEndDeg: -pitchDeg, beamCutAxis: 'x' }
      );

      const addShingleLayer = Boolean(cfg.includeRoofCovering && cfg.deckMaterial !== 'roof_shingle');
      const coverT = addShingleLayer ? 4 : 0;
      if (addShingleLayer) {
        const coverLen = deckRunX / cosP + coverT * tanP;
        const leftCoverY = yDeckUnder(leftDeckX) + (deckT + coverT / 2) / cosP;
        pushPart(
          'rs',
          'Pokrycie dachu — gont L (4 mm)',
          'panel',
          coverLen,
          coverT,
          roofLenZ,
          [leftDeckX, leftCoverY, 0],
          [0, 0, pitchDeg],
          'roof_shingle',
          { beamCutStartDeg: -pitchDeg, beamCutEndDeg: pitchDeg, beamCutAxis: 'x' }
        );
        pushPart(
          'rs',
          'Pokrycie dachu — gont P (4 mm)',
          'panel',
          coverLen,
          coverT,
          roofLenZ,
          [-leftDeckX, leftCoverY, 0],
          [0, 0, -pitchDeg],
          'roof_shingle',
          { beamCutStartDeg: pitchDeg, beamCutEndDeg: -pitchDeg, beamCutAxis: 'x' }
        );
      }

      // 4. Optional metal ridge cap (gąsior kalenicowy) resting flush on top of both roof decks (and shingle layer)
      if (cfg.includeRidgeCap) {
        const capT = 6;
        const capRunX = Math.min(90, Math.max(45, deckRunX * 0.18));
        const capLen = capRunX / cosP + capT * tanP;
        const leftCapX = -capRunX / 2;
        const leftCapY = yDeckUnder(leftCapX) + (deckT + coverT + capT / 2) / cosP;

        pushPart(
          'rc',
          'Gąsior kalenicowy L',
          'panel',
          capLen,
          capT,
          roofLenZ,
          [leftCapX, leftCapY, 0],
          [0, 0, pitchDeg],
          'steel_black',
          { beamCutStartDeg: -pitchDeg, beamCutEndDeg: pitchDeg, beamCutAxis: 'x' }
        );
        pushPart(
          'rc',
          'Gąsior kalenicowy P',
          'panel',
          capLen,
          capT,
          roofLenZ,
          [-leftCapX, leftCapY, 0],
          [0, 0, -pitchDeg],
          'steel_black',
          { beamCutStartDeg: pitchDeg, beamCutEndDeg: -pitchDeg, beamCutAxis: 'x' }
        );
      }
      // 5. Optional counter-battens (25×50) & roof tile battens (40×50 @ 350 mm) on gable standalone roof
      if (cfg.includeRoofBattens) {
        const cbH = 25;
        const cbW = 50;
        const batH = 40;
        const batW = 50;
        const battenSpacing = 350;
        const baseSurfH = deckT;
        const cbLen = deckRunX / cosP;
        const leftCbY = yDeckUnder(leftDeckX) + (baseSurfH + cbH / 2) / cosP;
        const battenUsable = Math.max(0, run - rafterW);
        const cbCount = Math.max(2, Math.ceil(battenUsable / spacing) + 1);
        for (let i = 0; i < cbCount; i++) {
          const t = cbCount === 1 ? 0.5 : i / (cbCount - 1);
          const rz = -run / 2 + rafterW / 2 + t * battenUsable;
          pushPart('rb', `Kontrłata 25×50 L #${i + 1}`, 'profile', cbLen, cbH, cbW, [leftDeckX, leftCbY, rz], [0, 0, pitchDeg], cfg.rafterMaterial);
          pushPart('rb', `Kontrłata 25×50 P #${i + 1}`, 'profile', cbLen, cbH, cbW, [-leftDeckX, leftCbY, rz], [0, 0, -pitchDeg], cfg.rafterMaterial);
        }
        const battenRows = Math.max(2, Math.floor((cbLen - 60) / battenSpacing) + 1);
        for (let r = 0; r < battenRows; r++) {
          const distFromEave = 45 + (r / Math.max(1, battenRows - 1)) * Math.max(0, cbLen - 90);
          const bxAbs = Math.max(30, deckRunX - distFromEave * cosP);
          const batY = yDeckUnder(-bxAbs) + (baseSurfH + cbH + batH / 2) / cosP;
          pushPart('rb', `Łata dachowa 40×50 L #${r + 1}`, 'profile', batW, batH, roofLenZ, [-bxAbs, batY, 0], [0, 0, pitchDeg], cfg.rafterMaterial);
          pushPart('rb', `Łata dachowa 40×50 P #${r + 1}`, 'profile', batW, batH, roofLenZ, [bxAbs, batY, 0], [0, 0, -pitchDeg], cfg.rafterMaterial);
        }
      }
    }
    void seatDrop;
  } else if (cfg.roofType === 'shed') {
    const pitchDeg = r1(pitchDegRaw);
    const tanP = Math.tan(pitchRad);
    const cosP = Math.cos(pitchRad);
    const totalRunZ = run + 2 * overhangEave;
    const roofW = span + 2 * overhangGable;
    const shedRise = run * tanP;

    const useEaveBlocking = cfg.includeRafters && (cfg.includeEaveBlocking ?? cfg.includeGables);
    const fasciaT = Math.min(24, Math.max(16, gableT));
    const useFascia = cfg.includeRafters && (cfg.includeFascia ?? true) && overhangEave >= fasciaT + 25;
    const fasciaInset = useFascia ? fasciaT : 0;

    // Eurocode-5 bird's-mouth seat depth <= 28% rafter height on both low & high plates
    const seatW = cfg.includeRafters && tanP > 0.03 ? Math.min(Math.max(70, gableT), (rafterH * 0.28) / tanP) : 0;
    const underCenterY = baseY + (run / 2 - seatW) * tanP;
    const yUnderZ = (z: number) => underCenterY + z * tanP;
    const yDeckUnderZ = (z: number) => yUnderZ(z) + (cfg.includeRafters ? rafterH / cosP : 0);

    // 1. Optional shed infill walls (left/right triangular side wedges + high-wall infill panel)
    let highWallTopY = baseY + (run - gableT) * tanP;
    if (cfg.includeGables && shedRise >= 20) {
      const wedgePoly: [number, number][] = [
        [r1(-run / 2), r1(-shedRise / 2)],
        [r1(run / 2), r1(-shedRise / 2)],
        [r1(-run / 2), r1(shedRise / 2)],
      ];
      const sideX = Math.max(0, span / 2 - gableT / 2);
      pushPart(
        'rg',
        'Klin boczny dachu L',
        'custom',
        run,
        shedRise,
        gableT,
        [-sideX, baseY + shedRise / 2, 0],
        [0, 90, 0],
        cfg.gableMaterial,
        { customPolygon: wedgePoly }
      );
      pushPart(
        'rg',
        'Klin boczny dachu P',
        'custom',
        run,
        shedRise,
        gableT,
        [sideX, baseY + shedRise / 2, 0],
        [0, 90, 0],
        cfg.gableMaterial,
        { customPolygon: wedgePoly }
      );

      const highWallW = span - 2 * gableT;
      const highWallH = Math.max(12, (run - gableT) * tanP);
      highWallTopY = baseY + highWallH;
      if (highWallW >= 30 && highWallH >= 15) {
        pushPart(
          'rg',
          'Nadstawka wysokiej ściany',
          'panel',
          highWallW,
          highWallH,
          gableT,
          [0, baseY + highWallH / 2, run / 2 - gableT / 2],
          [0, 0, 0],
          cfg.gableMaterial
        );
      }
    }

    // 2. Optional shed rafters (with Eurocode-5 double bird's-mouth notches) + inter-rafter blocking + fascia boards
    if (cfg.includeRafters) {
      const rafterRunZ = run + 2 * Math.max(0, overhangEave - fasciaInset);
      const rafterLenZ = rafterRunZ / cosP + rafterH * tanP;
      const rafterCenterY = underCenterY + (rafterH / 2) / cosP;
      const shedSpec =
        seatW > 2
          ? buildShedBirdsmouthRafterSpec({
              run,
              overhangEave,
              fasciaInset,
              baseY,
              pitchRad,
              rafterH,
              seatW,
            })
          : null;
      const usableSpan = Math.max(0, span - rafterW);
      const rafterCount = Math.max(2, Math.ceil(usableSpan / spacing) + 1);
      const rafterXs: number[] = [];
      for (let i = 0; i < rafterCount; i++) {
        const t = rafterCount === 1 ? 0.5 : i / (rafterCount - 1);
        const rx = -span / 2 + rafterW / 2 + t * usableSpan;
        rafterXs.push(rx);
        if (shedSpec) {
          pushPart(
            'rr',
            `Krokiew dachowa #${i + 1}`,
            'custom',
            shedSpec.width,
            shedSpec.height,
            rafterW,
            [rx, shedSpec.worldY, shedSpec.worldZ],
            [0, -90, shedSpec.rotZDeg],
            cfg.rafterMaterial,
            {
              stockMode: 'linear',
              customPolygon: shedSpec.customPolygon,
              beamCutStartDeg: -pitchDeg,
              beamCutEndDeg: pitchDeg,
            }
          );
        } else {
          pushPart(
            'rr',
            `Krokiew dachowa #${i + 1}`,
            'profile',
            rafterW,
            rafterH,
            rafterLenZ,
            [rx, rafterCenterY, 0],
            [-pitchDeg, 0, 0],
            cfg.rafterMaterial,
            { beamCutStartDeg: -pitchDeg, beamCutEndDeg: pitchDeg, beamCutAxis: 'z' }
          );
        }
      }

      // Beveled inter-rafter eave blocking above high and low walls
      if (useEaveBlocking) {
        const blockT = gableT;
        const blockRise = r1(blockT * tanP);
        const xMargin = cfg.includeGables ? gableT : 0;
        const bays = computeBlockingIntervals(-span / 2 + xMargin, span / 2 - xMargin, rafterXs, rafterW);
        bays.forEach(([x0, x1], idx) => {
          const bayW = x1 - x0;
          const bayX = (x0 + x1) / 2;
          // Low wall blocking at z = -run/2 + blockT/2
          const lowMaxH = r1(yDeckUnderZ(-run / 2 + blockT) - baseY);
          if (lowMaxH > blockRise + 18) {
            pushPart(
              'rb',
              `Przewiązka okapowa niska #${idx + 1}`,
              'sloped',
              blockT,
              lowMaxH,
              bayW,
              [bayX, baseY + lowMaxH / 2, -run / 2 + blockT / 2],
              [0, 90, 0],
              cfg.gableMaterial,
              { slopeTopLeft: 0, slopeTopRight: blockRise }
            );
          }
          // High wall blocking at z = +run/2 - blockT/2 sitting on top of Nadstawka wysokiej ściany
          const highMaxH = r1(yDeckUnderZ(run / 2) - highWallTopY);
          if (highMaxH > blockRise + 18) {
            pushPart(
              'rb',
              `Przewiązka okapowa wysoka #${idx + 1}`,
              'sloped',
              blockT,
              highMaxH,
              bayW,
              [bayX, highWallTopY + highMaxH / 2, run / 2 - blockT / 2],
              [0, 90, 0],
              cfg.gableMaterial,
              { slopeTopLeft: 0, slopeTopRight: blockRise }
            );
          }
        });
      }

      // Optional barge rafters supporting side overhangs
      if (overhangGable >= rafterW + 20) {
        const bargeX = span / 2 + overhangGable - rafterW / 2;
        for (const [sign, label] of [
          [-1, 'L'],
          [1, 'P'],
        ] as const) {
          pushPart(
            'rr',
            `Krokiew skrajna okapu ${label}`,
            'profile',
            rafterW,
            rafterH,
            rafterLenZ,
            [sign * bargeX, rafterCenterY, 0],
            [-pitchDeg, 0, 0],
            cfg.rafterMaterial,
            { beamCutStartDeg: -pitchDeg, beamCutEndDeg: pitchDeg, beamCutAxis: 'z' }
          );
        }
      }

      // Front & back beveled fascia boards closing rafter ends
      if (useFascia) {
        const fasciaRise = r1(fasciaT * tanP);
        // Low (back) fascia
        const zLowOuter = -(run / 2 + overhangEave);
        const zLowInner = zLowOuter + fasciaT;
        const lowTopOuter = yDeckUnderZ(zLowOuter);
        const lowTopInner = yDeckUnderZ(zLowInner);
        const lowBot = Math.min(yUnderZ(zLowInner), lowTopOuter - 22);
        const lowFasciaH = r1(lowTopInner - lowBot);
        pushPart(
          'rf',
          'Deska czołowa okapu niska',
          'sloped',
          fasciaT,
          lowFasciaH,
          roofW,
          [0, lowBot + lowFasciaH / 2, zLowOuter + fasciaT / 2],
          [0, 90, 0],
          cfg.rafterMaterial,
          { slopeTopLeft: 0, slopeTopRight: fasciaRise }
        );
        // High (front) fascia
        const zHighOuter = run / 2 + overhangEave;
        const zHighInner = zHighOuter - fasciaT;
        const highTopOuter = yDeckUnderZ(zHighOuter);
        const highTopInner = yDeckUnderZ(zHighInner);
        const highBot = Math.min(yUnderZ(zHighInner), highTopInner - 22);
        const highFasciaH = r1(highTopOuter - highBot);
        pushPart(
          'rf',
          'Deska czołowa okapu wysoka',
          'sloped',
          fasciaT,
          highFasciaH,
          roofW,
          [0, highBot + highFasciaH / 2, zHighOuter - fasciaT / 2],
          [0, 90, 0],
          cfg.rafterMaterial,
          { slopeTopLeft: 0, slopeTopRight: fasciaRise }
        );
      }
    }

    // 3. Optional shed roof sheathing (exact plumb cuts aligned with rafters)
    if (cfg.includeDeck) {
      const deckLenZ = totalRunZ / cosP + deckT * tanP;
      const deckCenterY =
        underCenterY + ((cfg.includeRafters ? rafterH : 0) + deckT / 2) / cosP;
      pushPart(
        'rp',
        'Połać dachu (jednospadowy)',
        'panel',
        roofW,
        deckT,
        deckLenZ,
        [0, deckCenterY, 0],
        [-pitchDeg, 0, 0],
        cfg.deckMaterial,
        { beamCutStartDeg: -pitchDeg, beamCutEndDeg: pitchDeg, beamCutAxis: 'z' }
      );
      if (cfg.includeRoofCovering && cfg.deckMaterial !== 'roof_shingle') {
        const coverT = 4;
        const coverLenZ = totalRunZ / cosP + coverT * tanP;
        const coverCenterY =
          underCenterY + ((cfg.includeRafters ? rafterH : 0) + deckT + coverT / 2) / cosP;
        pushPart(
          'rs',
          'Pokrycie dachu — gont (4 mm)',
          'panel',
          roofW,
          coverT,
          coverLenZ,
          [0, coverCenterY, 0],
          [-pitchDeg, 0, 0],
          'roof_shingle',
          { beamCutStartDeg: -pitchDeg, beamCutEndDeg: pitchDeg, beamCutAxis: 'z' }
        );
      }
      if (cfg.includeRoofBattens) {
        const cbH = 25;
        const cbW = 50;
        const batH = 40;
        const batW = 50;
        const battenSpacing = 350;
        const cbLenZ = totalRunZ / cosP;
        const cbCenterY =
          underCenterY + ((cfg.includeRafters ? rafterH : 0) + deckT + cbH / 2) / cosP;
        const battenUsable = Math.max(0, span - rafterW);
        const cbCount = Math.max(2, Math.ceil(battenUsable / spacing) + 1);
        for (let i = 0; i < cbCount; i++) {
          const t = cbCount === 1 ? 0.5 : i / (cbCount - 1);
          const rx = -span / 2 + rafterW / 2 + t * battenUsable;
          pushPart('rb', `Kontrłata 25×50 #${i + 1}`, 'profile', cbW, cbH, cbLenZ, [rx, cbCenterY, 0], [-pitchDeg, 0, 0], cfg.rafterMaterial);
        }
        const battenRows = Math.max(2, Math.floor((cbLenZ - 60) / battenSpacing) + 1);
        for (let r = 0; r < battenRows; r++) {
          const frac = r / Math.max(1, battenRows - 1);
          const bz = -(totalRunZ / 2 - 40) + frac * Math.max(0, totalRunZ - 80);
          const batY = yDeckUnderZ(bz) + (deckT + cbH + batH / 2) / cosP;
          pushPart('rb', `Łata dachowa 40×50 #${r + 1}`, 'profile', roofW, batH, batW, [0, batY, bz], [-pitchDeg, 0, 0], cfg.rafterMaterial);
        }
      }
    }
  } else {
    // Flat roof
    const roofW = W + 2 * overhangEave;
    const roofD = D + 2 * overhangGable;

    if (cfg.includeRafters) {
      const usableSpan = Math.max(0, W - rafterW);
      const rafterCount = Math.max(2, Math.ceil(usableSpan / spacing) + 1);
      for (let i = 0; i < rafterCount; i++) {
        const t = rafterCount === 1 ? 0.5 : i / (rafterCount - 1);
        const rx = -W / 2 + rafterW / 2 + t * usableSpan;
        pushPart(
          'rr',
          `Belka dachowa #${i + 1}`,
          'profile',
          rafterW,
          rafterH,
          roofD,
          [rx, baseY + rafterH / 2, 0],
          [0, 0, 0],
          cfg.rafterMaterial
        );
      }
    }

    if (cfg.includeDeck) {
      const deckY = baseY + (cfg.includeRafters ? rafterH : 0) + deckT / 2;
      pushPart(
        'rp',
        'Płyta dachu płaskiego',
        'panel',
        roofW,
        deckT,
        roofD,
        [0, deckY, 0],
        [0, 0, 0],
        cfg.deckMaterial
      );
    }
  }

  const fasteners = cfg.autoFasteners
    ? autoDetectJointFasteners(parts, [], 'wood_4x45')
    : [];

  return { parts, fasteners, groupId };
}

/**
 * Linear Array (Szyk liniowy): duplicates a single part or an entire selection N times
 * along X, Y, or Z using either fixed gap spacing (mm) or total span distribution (mm).
 */
export function createLinearArrayOfParts(
  sourceParts: FurniturePart[],
  allFasteners: Fastener[],
  options: {
    axis: 'x' | 'y' | 'z';
    count: number; // total count INCLUDING original (>= 2)
    mode: 'gap' | 'span';
    gapMm: number;
    totalSpanMm: number;
    direction?: 1 | -1;
    groupTogether?: boolean;
  }
): { newParts: FurniturePart[]; newFasteners: Fastener[]; groupId?: string; message: string } {
  if (sourceParts.length === 0) {
    return { newParts: [], newFasteners: [], message: 'Zaznacz element do powielenia w szyku.' };
  }
  const totalCount = Math.max(2, Math.min(40, Math.round(options.count)));
  const dir = options.direction ?? 1;

  // Compute combined world bounding box of source parts
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;
  for (const p of sourceParts) {
    const b = getPartWorldBox(p);
    if (b.minX < minX) minX = b.minX;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxY > maxY) maxY = b.maxY;
    if (b.minZ < minZ) minZ = b.minZ;
    if (b.maxZ > maxZ) maxZ = b.maxZ;
  }

  const unitSpan =
    options.axis === 'x'
      ? maxX - minX
      : options.axis === 'y'
      ? maxY - minY
      : maxZ - minZ;

  const stepMm =
    options.mode === 'span'
      ? Math.max(5, (Math.max(unitSpan, options.totalSpanMm) - unitSpan) / (totalCount - 1))
      : unitSpan + options.gapMm;

  const sourceIdSet = new Set(sourceParts.map((p) => p.id));
  const sourceFasteners = allFasteners.filter((f) => sourceIdSet.has(f.partId));
  const sharedGroupId = options.groupTogether
    ? sourceParts[0].groupId || `arr_${Date.now().toString(36)}`
    : undefined;

  const newParts: FurniturePart[] = [];
  const newFasteners: Fastener[] = [];

  for (let i = 1; i < totalCount; i++) {
    const offset = Math.round(stepMm * i * dir * 10) / 10;
    const dx = options.axis === 'x' ? offset : 0;
    const dy = options.axis === 'y' ? offset : 0;
    const dz = options.axis === 'z' ? offset : 0;

    const idMap = new Map<string, string>();
    for (const src of sourceParts) {
      const nextId = mkId('arr');
      idMap.set(src.id, nextId);
      newParts.push({
        ...src,
        id: nextId,
        name: `${src.name.replace(/\s+#\d+$/, '')} #${i + 1}`,
        position: [
          Math.round((src.position[0] + dx) * 10) / 10,
          Math.round((src.position[1] + dy) * 10) / 10,
          Math.round((src.position[2] + dz) * 10) / 10,
        ],
        groupId: sharedGroupId ?? src.groupId,
      });
    }

    for (const f of sourceFasteners) {
      const mappedPartId = idMap.get(f.partId);
      if (!mappedPartId) continue;
      newFasteners.push({
        ...f,
        id: mkId('fa'),
        partId: mappedPartId,
        targetPartId: f.targetPartId ? idMap.get(f.targetPartId) : undefined,
      });
    }
  }

  const axisLabel = options.axis === 'x' ? 'X' : options.axis === 'y' ? 'Y' : 'Z';
  return {
    newParts,
    newFasteners,
    groupId: sharedGroupId,
    message: `Utworzono szyk liniowy: +${newParts.length} elem. w osi ${axisLabel} (krok ${Math.round(stepMm)} mm).`,
  };
}

/**
 * Generates vertical or horizontal cladding boards / 3D slats (deski elewacyjne / lamelki)
 * covering a target wall/board surface cleanly.
 */
export function generateWallCladding(
  targetPart: FurniturePart,
  options: {
    orientation: 'vertical' | 'horizontal';
    boardWidthMm: number;
    thicknessMm: number;
    gapMm: number;
    materialId: MaterialId;
    /** 1 = front/+normal side, -1 = back/-normal side, 0 = centered in target plane (replacement) */
    faceSign: 1 | -1 | 0;
    groupId?: string;
  }
): FurniturePart[] {
  const b = getPartWorldBox(targetPart);
  const spanX = b.maxX - b.minX;
  const spanY = b.maxY - b.minY;
  const spanZ = b.maxZ - b.minZ;
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  const cz = (b.minZ + b.maxZ) / 2;

  const thinAxis: 'x' | 'y' | 'z' =
    spanX <= spanY && spanX <= spanZ ? 'x' : spanY <= spanX && spanY <= spanZ ? 'y' : 'z';

  const boardW = Math.max(16, Math.min(400, Math.round(options.boardWidthMm)));
  const thick = Math.max(6, Math.min(60, Math.round(options.thicknessMm)));
  const gap = Math.max(0, Math.min(120, Math.round(options.gapMm)));
  const groupId = options.groupId || `clad_${Date.now().toString(36)}`;
  const isSlat = boardW <= 60;
  const out: FurniturePart[] = [];

  if (thinAxis === 'z') {
    const zPos =
      options.faceSign === 0
        ? cz
        : options.faceSign > 0
        ? b.maxZ + thick / 2
        : b.minZ - thick / 2;
    if (options.orientation === 'vertical') {
      const step = boardW + gap;
      const count = Math.max(1, Math.floor((spanX + gap) / step));
      const actualW = (spanX - gap * (count - 1)) / count;
      for (let i = 0; i < count; i++) {
        const px = b.minX + actualW / 2 + i * (actualW + gap);
        out.push({
          id: mkId('cl'),
          name: `${isSlat ? 'Lamela' : 'Deska pionowa'} #${i + 1}`,
          kind: isSlat ? 'profile' : 'panel',
          stockMode: 'linear',
          materialId: options.materialId,
          width: Math.max(10, Math.round(actualW * 10) / 10),
          height: Math.round(spanY),
          depth: thick,
          position: [Math.round(px * 10) / 10, Math.round(cy), Math.round(zPos)],
          rotation: [0, 0, 0],
          grainRotated: true,
          groupId,
        });
      }
    } else {
      const step = boardW + gap;
      const count = Math.max(1, Math.floor((spanY + gap) / step));
      const actualH = (spanY - gap * (count - 1)) / count;
      for (let i = 0; i < count; i++) {
        const py = b.minY + actualH / 2 + i * (actualH + gap);
        out.push({
          id: mkId('cl'),
          name: `${isSlat ? 'Lamela pozioma' : 'Deska pozioma'} #${i + 1}`,
          kind: isSlat ? 'profile' : 'panel',
          stockMode: 'linear',
          materialId: options.materialId,
          width: Math.round(spanX),
          height: Math.max(10, Math.round(actualH * 10) / 10),
          depth: thick,
          position: [Math.round(cx), Math.round(py * 10) / 10, Math.round(zPos)],
          rotation: [0, 0, 0],
          groupId,
        });
      }
    }
  } else if (thinAxis === 'x') {
    const xPos =
      options.faceSign === 0
        ? cx
        : options.faceSign > 0
        ? b.maxX + thick / 2
        : b.minX - thick / 2;
    if (options.orientation === 'vertical') {
      const step = boardW + gap;
      const count = Math.max(1, Math.floor((spanZ + gap) / step));
      const actualD = (spanZ - gap * (count - 1)) / count;
      for (let i = 0; i < count; i++) {
        const pz = b.minZ + actualD / 2 + i * (actualD + gap);
        out.push({
          id: mkId('cl'),
          name: `${isSlat ? 'Lamela' : 'Deska pionowa'} #${i + 1}`,
          kind: isSlat ? 'profile' : 'panel',
          stockMode: 'linear',
          materialId: options.materialId,
          width: thick,
          height: Math.round(spanY),
          depth: Math.max(10, Math.round(actualD * 10) / 10),
          position: [Math.round(xPos), Math.round(cy), Math.round(pz * 10) / 10],
          rotation: [0, 0, 0],
          grainRotated: true,
          groupId,
        });
      }
    } else {
      const step = boardW + gap;
      const count = Math.max(1, Math.floor((spanY + gap) / step));
      const actualH = (spanY - gap * (count - 1)) / count;
      for (let i = 0; i < count; i++) {
        const py = b.minY + actualH / 2 + i * (actualH + gap);
        out.push({
          id: mkId('cl'),
          name: `${isSlat ? 'Lamela pozioma' : 'Deska pozioma'} #${i + 1}`,
          kind: isSlat ? 'profile' : 'panel',
          stockMode: 'linear',
          materialId: options.materialId,
          width: thick,
          height: Math.max(10, Math.round(actualH * 10) / 10),
          depth: Math.round(spanZ),
          position: [Math.round(xPos), Math.round(py * 10) / 10, Math.round(cz)],
          rotation: [0, 0, 0],
          groupId,
        });
      }
    }
  } else {
    // Horizontal deck (thinAxis === 'y'): place planks along X or Z
    const yPos =
      options.faceSign === 0
        ? cy
        : options.faceSign > 0
        ? b.maxY + thick / 2
        : b.minY - thick / 2;
    const step = boardW + gap;
    const count = Math.max(1, Math.floor((spanZ + gap) / step));
    const actualD = (spanZ - gap * (count - 1)) / count;
    for (let i = 0; i < count; i++) {
      const pz = b.minZ + actualD / 2 + i * (actualD + gap);
      out.push({
        id: mkId('cl'),
        name: `Deska tarasowa #${i + 1}`,
        kind: 'panel',
        stockMode: 'linear',
        materialId: options.materialId,
        width: Math.round(spanX),
        height: thick,
        depth: Math.max(10, Math.round(actualD * 10) / 10),
        position: [Math.round(cx), Math.round(yPos), Math.round(pz * 10) / 10],
        rotation: [0, 0, 0],
        groupId,
      });
    }
  }

  return out;
}

/**
 * Trims the top edge of any selected vertical boards/slats/walls to the exact underside plane
 * of a tilted roof board or rafter (`roofPartId`), converting them cleanly to `sloped` trapezoids!
 */
interface RoofUndersidePlane {
  part: FurniturePart;
  normal: THREE.Vector3;
  point: THREE.Vector3;
  planeYAt: (x: number, z: number) => number;
}

/**
 * Extracts the exact downward-facing underside plane of a sloped roof panel OR tall narrow rafter
 * (e.g. 50×100×1200 mm at up to 60° pitch).
 */
function extractRoofUndersidePlane(roof: FurniturePart): RoofUndersidePlane | null {
  const q = getPartQuaternion(roof);
  const axes: Array<{ key: 'x' | 'y' | 'z'; dim: number; vec: THREE.Vector3 }> = [
    { key: 'x', dim: roof.width, vec: new THREE.Vector3(1, 0, 0).applyQuaternion(q).normalize() },
    { key: 'y', dim: roof.height, vec: new THREE.Vector3(0, 1, 0).applyQuaternion(q).normalize() },
    { key: 'z', dim: roof.depth, vec: new THREE.Vector3(0, 0, 1).applyQuaternion(q).normalize() },
  ];

  const sortedByDim = [...axes].sort((a, b) => a.dim - b.dim);
  let chosen = sortedByDim[0];

  // For flat/sloped roof panels, the thin axis is the true face normal.
  // For rafters/beams (where height > width, e.g. 50×100×1200), exclude the longest beam axis
  // and select the cross-section axis whose world direction is most vertical!
  const isThinPanel =
    roof.kind !== 'profile' &&
    roof.stockMode !== 'linear' &&
    sortedByDim[0].dim <= sortedByDim[1].dim * 0.45;
  if (!isThinPanel) {
    const crossSectionAxes = sortedByDim.slice(0, 2);
    chosen =
      Math.abs(crossSectionAxes[0].vec.y) >= Math.abs(crossSectionAxes[1].vec.y)
        ? crossSectionAxes[0]
        : crossSectionAxes[1];
  }

  const worldNormal = chosen.vec.clone();
  if (worldNormal.y > 0) {
    worldNormal.negate();
  }
  if (Math.abs(worldNormal.y) < 0.15) {
    return null;
  }

  const halfRoofThick = chosen.dim / 2;
  const roofCenter = new THREE.Vector3(roof.position[0], roof.position[1], roof.position[2]);
  const undersidePoint = roofCenter.clone().addScaledVector(worldNormal, halfRoofThick);

  const planeYAt = (x: number, z: number): number =>
    undersidePoint.y -
    (worldNormal.x * (x - undersidePoint.x) + worldNormal.z * (z - undersidePoint.z)) /
      worldNormal.y;

  return { part: roof, normal: worldNormal, point: undersidePoint, planeYAt };
}

/**
 * Finds the opposing symmetric roof slope belonging to the same gable roof so vertical walls/boards
 * spanning across the ridge are trimmed cleanly under BOTH slopes into a single peak polygon.
 */
function findGablePartnerPlane(
  primary: RoofUndersidePlane,
  allParts: FurniturePart[]
): RoofUndersidePlane | null {
  const hLen1 = Math.hypot(primary.normal.x, primary.normal.z);
  if (hLen1 < 0.05) return null; // flat roof has no opposite gable slope
  const hx1 = primary.normal.x / hLen1;
  const hz1 = primary.normal.z / hLen1;
  const box1 = getPartWorldBox(primary.part);

  let best: { plane: RoofUndersidePlane; score: number } | null = null;

  for (const cand of allParts) {
    if (
      cand.id === primary.part.id ||
      cand.hidden ||
      cand.kind === 'appliance' ||
      cand.hardwareTag === 'timber_connector'
    ) {
      continue;
    }
    const sameGroup = Boolean(primary.part.groupId && cand.groupId === primary.part.groupId);
    const looksLikeRoof =
      sameGroup ||
      cand.kind === primary.part.kind ||
      /połać|krokiew|dach/i.test(cand.name);
    if (!looksLikeRoof) continue;

    const candPlane = extractRoofUndersidePlane(cand);
    if (!candPlane) continue;

    const hLen2 = Math.hypot(candPlane.normal.x, candPlane.normal.z);
    if (hLen2 < 0.05) continue;
    const hx2 = candPlane.normal.x / hLen2;
    const hz2 = candPlane.normal.z / hLen2;

    // Require opposite horizontal slope direction and matching pitch
    const horizDot = hx1 * hx2 + hz1 * hz2;
    if (horizDot > -0.9) continue;
    if (Math.abs(primary.normal.y - candPlane.normal.y) > 0.16) continue;

    // Require spatial proximity / overlap along the ridge and near the same elevation
    const box2 = getPartWorldBox(cand);
    const maxDist = Math.max(box1.maxX - box1.minX, box1.maxZ - box1.minZ) * 1.6 + 300;
    const centerDist = Math.hypot(
      cand.position[0] - primary.part.position[0],
      cand.position[2] - primary.part.position[2]
    );
    if (centerDist > maxDist) continue;
    if (Math.abs(box1.maxY - box2.maxY) > 350) continue;

    const score = (sameGroup ? 0 : 10000) + (cand.kind === primary.part.kind ? 0 : 1000) + centerDist;
    if (!best || score < best.score) {
      best = { plane: candPlane, score };
    }
  }

  return best ? best.plane : null;
}

/**
 * Trims the top edge of any selected vertical boards/slats/walls to the exact underside plane(s)
 * of a tilted roof board or rafter (`roofPartId`). Automatically detects dual-slope gable roofs
 * and trims full-width walls into clean peaked polygons while preserving holes & arch cutouts!
 */
export function trimPartsToRoofPlane(
  partIds: string[],
  roofPartId: string,
  allParts: FurniturePart[]
): { patches: Map<string, Partial<FurniturePart>>; trimmedCount: number; message: string } {
  const roof = allParts.find((p) => p.id === roofPartId);
  if (!roof) {
    return { patches: new Map(), trimmedCount: 0, message: 'Nie znaleziono połaci dachowej.' };
  }

  const primaryPlane = extractRoofUndersidePlane(roof);
  if (!primaryPlane) {
    return {
      patches: new Map(),
      trimmedCount: 0,
      message: 'Wskazany element jest pionowy — wskaż pochyłą połać dachu lub krokiew.',
    };
  }

  const partnerPlane = findGablePartnerPlane(primaryPlane, allParts);
  const activePlanes: RoofUndersidePlane[] = partnerPlane
    ? [primaryPlane, partnerPlane]
    : [primaryPlane];

  // Detect optional ridge beam belonging to the same gable roof so full-width walls trimmed
  // under both slopes automatically notch cleanly below the ridge beam (0.0 mm collision).
  const ridgeBeams: Array<{ part: FurniturePart; box: ReturnType<typeof getPartWorldBox> }> = [];
  if (partnerPlane) {
    const b1 = getPartWorldBox(primaryPlane.part);
    const b2 = getPartWorldBox(partnerPlane.part);
    const roofMinX = Math.min(b1.minX, b2.minX);
    const roofMaxX = Math.max(b1.maxX, b2.maxX);
    const roofMinZ = Math.min(b1.minZ, b2.minZ);
    const roofMaxZ = Math.max(b1.maxZ, b2.maxZ);
    const roofMaxY = Math.max(b1.maxY, b2.maxY);

    for (const cand of allParts) {
      if (
        cand.id === roofPartId ||
        cand.id === partnerPlane.part.id ||
        cand.hidden ||
        cand.kind !== 'profile'
      ) {
        continue;
      }
      const sameGroup = Boolean(roof.groupId && cand.groupId === roof.groupId);
      if (!sameGroup && !/kalenic/i.test(cand.name)) continue;
      if (Math.abs(cand.rotation[0] % 90) > 2 || Math.abs(cand.rotation[2] % 90) > 2) continue;
      const cb = getPartWorldBox(cand);
      if (
        cb.maxX >= roofMinX &&
        cb.minX <= roofMaxX &&
        cb.maxZ >= roofMinZ &&
        cb.minZ <= roofMaxZ &&
        cb.maxY <= roofMaxY + 20 &&
        cb.maxY >= Math.min(b1.minY, b2.minY)
      ) {
        ridgeBeams.push({ part: cand, box: cb });
      }
    }
  }

  const patches = new Map<string, Partial<FurniturePart>>();
  let dualSlopeUsed = false;
  const r1 = (v: number) => Math.round(v * 10) / 10;

  for (const id of partIds) {
    if (id === roofPartId || (partnerPlane && id === partnerPlane.part.id)) continue;
    const p = allParts.find((x) => x.id === id);
    if (!p || p.kind === 'appliance' || p.hardwareTag === 'timber_connector') continue;

    const box = getPartWorldBox(p);
    const spanX = box.maxX - box.minX;
    const spanZ = box.maxZ - box.minZ;
    const bottomY = box.minY;
    const cx = (box.minX + box.maxX) / 2;
    const cz = (box.minZ + box.maxZ) / 2;

    const alongX = spanX >= spanZ;
    const thickness = Math.max(4, r1(alongX ? spanZ : spanX));
    const faceWidth = Math.max(12, r1(alongX ? spanX : spanZ));

    // Evaluate BOTH front & back thickness faces for each active roof plane so thick walls/posts never poke through
    const planeBounds = activePlanes.map((pl) => {
      const yLeft = alongX
        ? Math.min(pl.planeYAt(box.minX, box.minZ), pl.planeYAt(box.minX, box.maxZ))
        : Math.min(pl.planeYAt(box.minX, box.minZ), pl.planeYAt(box.maxX, box.minZ));
      const yRight = alongX
        ? Math.min(pl.planeYAt(box.maxX, box.minZ), pl.planeYAt(box.maxX, box.maxZ))
        : Math.min(pl.planeYAt(box.minX, box.maxZ), pl.planeYAt(box.maxX, box.maxZ));
      return { yLeft, yRight };
    });

    const isDualActive =
      planeBounds.length === 2 &&
      ((planeBounds[0].yLeft < planeBounds[1].yLeft - 1 &&
        planeBounds[1].yRight < planeBounds[0].yRight - 1) ||
        (planeBounds[1].yLeft < planeBounds[0].yLeft - 1 &&
          planeBounds[0].yRight < planeBounds[1].yRight - 1));

    const rotXFlat = Math.abs(p.rotation[0] % 360) < 1;
    const rotZFlat = Math.abs(p.rotation[2] % 360) < 1;
    const rotYMod = ((p.rotation[1] % 360) + 360) % 360;
    const isAxisAlignedY =
      Math.abs(rotYMod) < 1 ||
      Math.abs(rotYMod - 90) < 1 ||
      Math.abs(rotYMod - 180) < 1 ||
      Math.abs(rotYMod - 270) < 1;

    // Multi-plane (gable peak) OR existing custom polygon clipping path
    const shouldPolygonClip =
      rotXFlat &&
      rotZFlat &&
      isAxisAlignedY &&
      !p.archBeam &&
      (isDualActive || (p.kind === 'custom' && p.customPolygon && p.customPolygon.length >= 3));

    if (shouldPolygonClip) {
      let partAlongX = alongX;
      let uDir = 1;
      let subjectPoly: [number, number][][] = [];

      if (p.kind === 'custom' && p.customPolygon && p.customPolygon.length >= 3) {
        let pMinX = Infinity, pMaxX = -Infinity, pMinY = Infinity, pMaxY = -Infinity;
        for (const [vx, vy] of p.customPolygon) {
          if (vx < pMinX) pMinX = vx;
          if (vx > pMaxX) pMaxX = vx;
          if (vy < pMinY) pMinY = vy;
          if (vy > pMaxY) pMaxY = vy;
        }
        const rawW = Math.max(1, pMaxX - pMinX);
        const rawH = Math.max(1, pMaxY - pMinY);
        const rawCx = (pMinX + pMaxX) / 2;
        const rawCy = (pMinY + pMaxY) / 2;
        const sx = p.width / rawW;
        const sy = p.height / rawH;
        partAlongX = Math.abs(rotYMod) < 1 || Math.abs(rotYMod - 180) < 1;
        uDir = Math.abs(rotYMod) < 1 || Math.abs(rotYMod - 270) < 1 ? 1 : -1;
        const uCenter = partAlongX ? p.position[0] : p.position[2];

        const toWorldUY = (ring: [number, number][]): [number, number][] =>
          ring.map(([vx, vy]) => [
            uCenter + uDir * (vx - rawCx) * sx,
            p.position[1] + (vy - rawCy) * sy,
          ]);

        subjectPoly = [toWorldUY(p.customPolygon)];
        if (p.customHoles) {
          for (const h of p.customHoles) {
            if (h.length >= 3) subjectPoly.push(toWorldUY(h));
          }
        }
      } else {
        partAlongX = alongX;
        // Custom polygons extrude along Z; rotation [0, 90, 0] maps local +X -> world -Z (uDir = -1)
        uDir = partAlongX ? 1 : -1;
        const uMin0 = partAlongX ? box.minX : box.minZ;
        const uMax0 = partAlongX ? box.maxX : box.maxZ;
        const topY = box.maxY;
        subjectPoly = [
          [
            [uMin0, bottomY],
            [uMax0, bottomY],
            [uMax0, topY],
            [uMin0, topY],
          ],
        ];
      }

      const uMin = partAlongX ? box.minX : box.minZ;
      const uMax = partAlongX ? box.maxX : box.maxZ;
      const uSpan = Math.max(1, uMax - uMin);
      const pad = 2000;
      const u0 = uMin - pad;
      const u1 = uMax + pad;
      const yFloor = bottomY - pad;

      // Clip subject against EVERY active roof underside half-plane
      let clippedMulti: [number, number][][][] = [subjectPoly];
      for (const pl of activePlanes) {
        const yL = partAlongX
          ? Math.min(pl.planeYAt(box.minX, box.minZ), pl.planeYAt(box.minX, box.maxZ))
          : Math.min(pl.planeYAt(box.minX, box.minZ), pl.planeYAt(box.maxX, box.minZ));
        const yR = partAlongX
          ? Math.min(pl.planeYAt(box.maxX, box.minZ), pl.planeYAt(box.maxX, box.maxZ))
          : Math.min(pl.planeYAt(box.minX, box.maxZ), pl.planeYAt(box.maxX, box.maxZ));
        const slopePerMm = (yR - yL) / uSpan;
        const yAtU0 = yL + slopePerMm * (u0 - uMin);
        const yAtU1 = yL + slopePerMm * (u1 - uMin);
        const clipPoly: [number, number][][] = [
          [
            [u0, yFloor],
            [u1, yFloor],
            [u1, yAtU1],
            [u0, yAtU0],
            [u0, yFloor],
          ],
        ];
        clippedMulti = polygonClipping.intersection(clippedMulti, [clipPoly]);
        if (clippedMulti.length === 0) break;
      }

      // Notch peak flat under any intersecting gable ridge beam
      if (isDualActive && clippedMulti.length > 0 && ridgeBeams.length > 0) {
        for (const rb of ridgeBeams) {
          if (
            rb.box.maxX > box.minX &&
            rb.box.minX < box.maxX &&
            rb.box.maxZ > box.minZ &&
            rb.box.minZ < box.maxZ &&
            rb.box.minY > bottomY + 20
          ) {
            const ridgeClip: [number, number][][] = [
              [
                [u0, yFloor],
                [u1, yFloor],
                [u1, rb.box.minY],
                [u0, rb.box.minY],
                [u0, yFloor],
              ],
            ];
            clippedMulti = polygonClipping.intersection(clippedMulti, [ridgeClip]);
            if (clippedMulti.length === 0) break;
          }
        }
      }

      if (clippedMulti.length > 0) {
        let bestPoly = clippedMulti[0];
        let bestArea = -1;
        for (const poly of clippedMulti) {
          const outer = poly[0];
          if (!outer || outer.length < 4) continue;
          let a = 0;
          for (let i = 0; i < outer.length - 1; i++) {
            a += outer[i][0] * outer[i + 1][1] - outer[i + 1][0] * outer[i][1];
          }
          if (Math.abs(a) > bestArea) {
            bestArea = Math.abs(a);
            bestPoly = poly;
          }
        }
        const outerClosed = bestPoly[0];
        const outerOpen: [number, number][] = outerClosed
          .slice(0, outerClosed.length - 1)
          .map(([u, y]) => [u, y]);
        if (outerOpen.length >= 3 && bestArea > 200) {
          let nMinU = Infinity, nMaxU = -Infinity, nMinY = Infinity, nMaxY = -Infinity;
          for (const [u, y] of outerOpen) {
            if (u < nMinU) nMinU = u;
            if (u > nMaxU) nMaxU = u;
            if (y < nMinY) nMinY = y;
            if (y > nMaxY) nMaxY = y;
          }
          const newW = Math.max(12, r1(nMaxU - nMinU));
          const newH = Math.max(20, r1(nMaxY - nMinY));
          const newUCenter = (nMinU + nMaxU) / 2;
          const newYCenter = (nMinY + nMaxY) / 2;
          const toLocalPoly = (ring: [number, number][]): [number, number][] =>
            ring.map(([u, y]) => [r1((u - newUCenter) * uDir), r1(y - newYCenter)]);
          const newHoles = bestPoly
            .slice(1)
            .map((h) => toLocalPoly(h.slice(0, h.length - 1).map(([u, y]) => [u, y])))
            .filter((h) => h.length >= 3);

          // Shift existing cutouts (e.g. arched doorways) so they stay fixed in world coordinates
          const oldUCenter = partAlongX ? p.position[0] : p.position[2];
          const dU = (oldUCenter - newUCenter) * uDir;
          const dY = p.position[1] - newYCenter;
          const shiftedCutouts =
            p.cutouts && p.cutouts.length > 0
              ? p.cutouts.map((c) => ({
                  ...c,
                  xMm: r1(c.xMm + dU),
                  yMm: r1(c.yMm + dY),
                }))
              : undefined;

          if (isDualActive) dualSlopeUsed = true;
          patches.set(id, {
            kind: 'custom',
            width: newW,
            height: newH,
            depth: p.kind === 'custom' ? p.depth : thickness,
            position: partAlongX
              ? [r1(newUCenter), r1(newYCenter), p.position[2]]
              : [p.position[0], r1(newYCenter), r1(newUCenter)],
            rotation: p.kind === 'custom' ? p.rotation : partAlongX ? [0, 0, 0] : [0, 90, 0],
            customPolygon: toLocalPoly(outerOpen),
            customHoles: newHoles.length > 0 ? newHoles : undefined,
            ...(shiftedCutouts ? { cutouts: shiftedCutouts } : {}),
          });
          continue;
        }
      }
    }

    // Single active slope path: pick the lower plane at both ends
    const yLeft = Math.min(...planeBounds.map((b) => b.yLeft));
    const yRight = Math.min(...planeBounds.map((b) => b.yRight));

    const hLeft = Math.max(20, Math.round(yLeft - bottomY));
    const hRight = Math.max(20, Math.round(yRight - bottomY));
    const maxH = Math.max(hLeft, hRight);

    const slopeTopLeft = Math.max(0, maxH - hLeft);
    const slopeTopRight = Math.max(0, maxH - hRight);
    const isSloped = Math.abs(slopeTopLeft - slopeTopRight) >= 2;

    if (isSloped) {
      // Sloped part always extrudes along local Z; rotate [0, 90, 0] if board runs along Z
      patches.set(id, {
        kind: 'sloped',
        width: faceWidth,
        height: maxH,
        depth: thickness,
        position: [r1(cx), r1(bottomY + maxH / 2), r1(cz)],
        rotation: alongX ? [0, 0, 0] : [0, 90, 0],
        slopeTopLeft: alongX ? slopeTopLeft : slopeTopRight,
        slopeTopRight: alongX ? slopeTopRight : slopeTopLeft,
        slopeBottomLeft: 0,
        slopeBottomRight: 0,
      });
    } else {
      // Flat horizontal trim
      patches.set(id, {
        height: maxH,
        position: [p.position[0], r1(bottomY + maxH / 2), p.position[2]],
      });
    }
  }

  return {
    patches,
    trimmedCount: patches.size,
    message:
      patches.size > 0
        ? dualSlopeUsed
          ? `Przycięto ${patches.size} elem. idealnie pod obie połacie dachu dwuspadowego („${roof.name}”).`
          : `Przycięto ${patches.size} elem. idealnie pod skos połaci „${roof.name}”.`
        : 'Nie udało się przyciąć zaznaczonych elementów.',
  };
}

/**
 * Parametric in-place rebuild for a TimberStructureConfig group:
 * Preserves world X/Z center, Y-axis rotation (`rotationYDeg`), and manual cutouts/joinery.
 */
export function rebuildTimberStructureInPlace(
  existingParts: FurniturePart[],
  existingFasteners: Fastener[],
  groupId: string,
  nextCfg: TimberStructureConfig,
  prevCfg?: TimberStructureConfig
): {
  parts: FurniturePart[];
  fasteners: Fastener[];
  newPartIds: string[];
  syncedConfig: TimberStructureConfig;
} {
  const oldMembers = existingParts.filter((p) => p.groupId === groupId);
  const oldMemberIds = new Set(oldMembers.map((p) => p.id));

  let minX = Infinity,
    maxX = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;
  for (const p of oldMembers) {
    const b = getPartWorldBox(p);
    minX = Math.min(minX, b.minX);
    maxX = Math.max(maxX, b.maxX);
    minZ = Math.min(minZ, b.minZ);
    maxZ = Math.max(maxZ, b.maxZ);
  }
  const worldCenter: [number, number, number] =
    oldMembers.length > 0 ? [(minX + maxX) / 2, 0, (minZ + maxZ) / 2] : [0, 0, 0];

  const yawDeg = extractGroupYawDeg(oldMembers, nextCfg.rotationYDeg ?? prevCfg?.rotationYDeg ?? 0);
  const syncedConfig: TimberStructureConfig = {
    ...structuredClone(nextCfg),
    rotationYDeg: yawDeg,
  };

  // Build in local space at (0, 0), then rigidly transform to worldCenter with preserved yawDeg
  const rebuiltLocal = buildTimberStructure(syncedConfig, 0, 0, groupId);
  const oldById = new Map(oldMembers.map((p) => [p.id, p]));
  const partsWithOverrides = rebuiltLocal.parts.map((np) => {
    const prev = oldById.get(np.id);
    if (!prev) return np;
    return {
      ...np,
      locked: prev.locked,
      hidden: prev.hidden,
    };
  });
  const worldParts = applyRigidYawTransform(partsWithOverrides, [0, 0, 0], worldCenter, yawDeg);

  const keptParts = existingParts.filter((p) => !oldMemberIds.has(p.id));
  const keptFasteners = existingFasteners.filter(
    (f) => !oldMemberIds.has(f.partId) && !(f.targetPartId && oldMemberIds.has(f.targetPartId))
  );

  return {
    parts: [...keptParts, ...worldParts],
    fasteners: [...keptFasteners, ...rebuiltLocal.fasteners],
    newPartIds: worldParts.map((p) => p.id),
    syncedConfig,
  };
}

/**
 * Parametric in-place rebuild for a StandaloneRoofConfig group:
 * Preserves manual X/Z translation and Y rotation, and keeps non-roof fasteners intact.
 */
export function rebuildStandaloneRoofInPlace(
  existingParts: FurniturePart[],
  existingFasteners: Fastener[],
  groupId: string,
  nextCfg: StandaloneRoofConfig,
  prevCfg?: StandaloneRoofConfig
): {
  parts: FurniturePart[];
  fasteners: Fastener[];
  newPartIds: string[];
  syncedConfig: StandaloneRoofConfig;
} {
  const oldMembers = existingParts.filter((p) => p.groupId === groupId);
  const oldMemberIds = new Set(oldMembers.map((p) => p.id));

  let centerX = nextCfg.centerXMm;
  let centerZ = nextCfg.centerZMm;
  const centerExplicitlyChanged =
    prevCfg !== undefined &&
    (Math.abs(prevCfg.centerXMm - nextCfg.centerXMm) > 0.5 ||
      Math.abs(prevCfg.centerZMm - nextCfg.centerZMm) > 0.5);

  if (!centerExplicitlyChanged && oldMembers.length > 0) {
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    for (const p of oldMembers) {
      const b = getPartWorldBox(p);
      minX = Math.min(minX, b.minX);
      maxX = Math.max(maxX, b.maxX);
      minZ = Math.min(minZ, b.minZ);
      maxZ = Math.max(maxZ, b.maxZ);
    }
    centerX = Math.round(((minX + maxX) / 2) * 10) / 10;
    centerZ = Math.round(((minZ + maxZ) / 2) * 10) / 10;
  }

  const extraYaw = nextCfg.rotationYDeg ?? prevCfg?.rotationYDeg ?? 0;
  const syncedConfig: StandaloneRoofConfig = {
    ...structuredClone(nextCfg),
    centerXMm: centerX,
    centerZMm: centerZ,
    groupRoof: true,
    rotationYDeg: extraYaw,
  };

  const built = buildStandaloneRoof(
    { ...syncedConfig, centerXMm: 0, centerZMm: 0 },
    groupId
  );
  const worldParts = applyRigidYawTransform(
    built.parts,
    [0, 0, 0],
    [centerX, 0, centerZ],
    extraYaw
  );

  const keptParts = existingParts.filter((p) => !oldMemberIds.has(p.id));
  const keptFasteners = existingFasteners.filter(
    (f) => !oldMemberIds.has(f.partId) && !(f.targetPartId && oldMemberIds.has(f.targetPartId))
  );
  const finalParts = [...keptParts, ...worldParts];
  const finalFasteners = syncFastenersWithParts(
    existingParts,
    finalParts,
    keptFasteners,
    new Set()
  ).fasteners;

  return {
    parts: finalParts,
    fasteners: [...finalFasteners, ...built.fasteners],
    newPartIds: worldParts.map((p) => p.id),
    syncedConfig,
  };
}

/**
 * Re-fits an existing parametric standalone roof to the current non-roof walls/structure below it!
 */
export function refitStandaloneRoofToWalls(
  existingParts: FurniturePart[],
  existingFasteners: Fastener[],
  groupId: string,
  prevCfg: StandaloneRoofConfig
): {
  parts: FurniturePart[];
  fasteners: Fastener[];
  newPartIds: string[];
  syncedConfig: StandaloneRoofConfig;
  fitted: boolean;
} {
  const nonRoofParts = existingParts.filter((p) => p.groupId !== groupId);
  const fp = computeRoofTargetFootprint(nonRoofParts);
  if (!fp) {
    return {
      parts: existingParts,
      fasteners: existingFasteners,
      newPartIds: existingParts.filter((p) => p.groupId === groupId).map((p) => p.id),
      syncedConfig: prevCfg,
      fitted: false,
    };
  }
  const nextCfg: StandaloneRoofConfig = {
    ...structuredClone(prevCfg),
    widthMm: fp.widthMm,
    depthMm: fp.depthMm,
    centerXMm: fp.centerXMm,
    centerZMm: fp.centerZMm,
    baseYMm: fp.baseYMm,
  };
  const rebuilt = rebuildStandaloneRoofInPlace(
    existingParts,
    existingFasteners,
    groupId,
    nextCfg,
    prevCfg
  );
  return { ...rebuilt, fitted: true };
}
