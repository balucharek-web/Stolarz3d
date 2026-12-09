import * as THREE from 'three';
import {
  CabinetPlacementMode,
  CabinetPresetId,
  DrawerSlideType,
  DrawerStackPattern,
  Fastener,
  FurniturePart,
  HandlePitchMm,
  HandleStyle,
  MaterialId,
  ParametricCabinetConfig,
  ResizeAnchorMode,
  RoomConfig,
  ScrewType,
  SurfaceFinish,
} from '../types/furniture';
import { autoDetectJointFasteners } from './geometry';
import { getPartWorldBox, syncFastenersWithParts } from './carpentry';

export type { CabinetPlacementMode, CabinetPresetId, ParametricCabinetConfig, ResizeAnchorMode };

/** Single source of truth for parametric cabinet domain bounds (used by kernel, UI & storage) */
export const CABINET_LIMITS = {
  widthMm: { min: 240, max: 3600 },
  heightMm: { min: 240, max: 3000 },
  depthMm: { min: 180, max: 1200 },
  boardThicknessMm: { min: 12, max: 38 },
  plinthHeightMm: { min: 0, max: 200 },
  elevationYmm: { min: 0, max: 2600 },
  frontGapMm: { min: 1, max: 6 },
  wallFillerWidthMm: { min: 18, max: 180 },
} as const;

export interface PresetCapabilities {
  supportsBoardThickness: boolean;
  supportsShelves: boolean;
  supportsDrawers: boolean;
  supportsDividers: boolean;
  supportsDoors: boolean;
  supportsFrontType: boolean;
  supportsHandleStyle: boolean;
  supportsBack: boolean;
  supportsPlinth: boolean;
  supportsTopType: boolean;
  supportsCountertop: boolean;
  supportsWallFiller: boolean;
  supportsCornerBlind: boolean;
  supportsWardrobeRod: boolean;
  supportsLedGroove: boolean;
  /** Short Polish hint when a specialized preset manages its own internal layout */
  infoNote?: string;
}

export function getPresetCapabilities(preset: CabinetPresetId): PresetCapabilities {
  switch (preset) {
    case 'steel_rack':
      return {
        supportsBoardThickness: true,
        supportsShelves: true,
        supportsDrawers: false,
        supportsDividers: true,
        supportsDoors: false,
        supportsFrontType: false,
        supportsHandleStyle: false,
        supportsBack: true,
        supportsPlinth: true,
        supportsTopType: false,
        supportsCountertop: false,
        supportsWallFiller: false,
        supportsCornerBlind: false,
        supportsWardrobeRod: false,
        supportsLedGroove: false,
        infoNote: 'Regał stalowy: ramę tworzą słupki 40×40 mm; Przegrody określają liczbę przęseł.',
      };
    case 'oven_tower':
      return {
        supportsBoardThickness: true,
        supportsShelves: false,
        supportsDrawers: false,
        supportsDividers: false,
        supportsDoors: true,
        supportsFrontType: false,
        supportsHandleStyle: true,
        supportsBack: false,
        supportsPlinth: true,
        supportsTopType: false,
        supportsCountertop: false,
        supportsWallFiller: false,
        supportsCornerBlind: false,
        supportsWardrobeRod: false,
        supportsLedGroove: false,
        infoNote: 'Słupek AGD: stała wnęka pod piekarnik 600 mm + komin wentylacyjny 50 mm z tyłu.',
      };
    case 'fridge_tower':
      return {
        supportsBoardThickness: true,
        supportsShelves: false,
        supportsDrawers: false,
        supportsDividers: false,
        supportsDoors: true,
        supportsFrontType: false,
        supportsHandleStyle: true,
        supportsBack: false,
        supportsPlinth: true,
        supportsTopType: false,
        supportsCountertop: false,
        supportsWallFiller: false,
        supportsCornerBlind: false,
        supportsWardrobeRod: false,
        supportsLedGroove: false,
        infoNote: 'Zabudowa lodówki: otwarty tył + wentylacja cokołu 200 cm².',
      };
    case 'sink_cabinet':
      return {
        supportsBoardThickness: true,
        supportsShelves: false,
        supportsDrawers: true,
        supportsDividers: false,
        supportsDoors: true,
        supportsFrontType: false,
        supportsHandleStyle: true,
        supportsBack: false,
        supportsPlinth: true,
        supportsTopType: false,
        supportsCountertop: true,
        supportsWallFiller: false,
        supportsCornerBlind: false,
        supportsWardrobeRod: false,
        supportsLedGroove: false,
        infoNote: 'Szafka pod zlew: pionowa trawersa tylna, otwarty tył pod syfon oraz opcjonalna szuflada z wycięciem „U” pod syfon (ustaw liczbę szuflad ≥ 1).',
      };
    case 'dishwasher_bay':
      return {
        supportsBoardThickness: true,
        supportsShelves: false,
        supportsDrawers: false,
        supportsDividers: false,
        supportsDoors: false,
        supportsFrontType: false,
        supportsHandleStyle: true,
        supportsBack: false,
        supportsPlinth: true,
        supportsTopType: false,
        supportsCountertop: true,
        supportsWallFiller: false,
        supportsCornerBlind: false,
        supportsWardrobeRod: false,
        supportsLedGroove: false,
        infoNote: 'Wnęka na zmywarkę: front meblowy + zmywarka do zabudowy + opcjonalny bok końcowy.',
      };
    case 'corner_l':
    case 'wall_corner_l':
      return {
        supportsBoardThickness: true,
        supportsShelves: true,
        supportsDrawers: false,
        supportsDividers: false,
        supportsDoors: false,
        supportsFrontType: false,
        supportsHandleStyle: true,
        supportsBack: true,
        supportsPlinth: preset === 'corner_l',
        supportsTopType: preset === 'corner_l',
        supportsCountertop: preset === 'corner_l',
        supportsWallFiller: true,
        supportsCornerBlind: true,
        supportsWardrobeRod: false,
        supportsLedGroove: true,
        infoNote: 'Szafka narożna ślepa: front aktywny + blenda narożna 55 mm + strefa ślepa.',
      };
    case 'sliding_wardrobe':
      return {
        supportsBoardThickness: true,
        supportsShelves: true,
        supportsDrawers: false,
        supportsDividers: true,
        supportsDoors: false,
        supportsFrontType: false,
        supportsHandleStyle: false,
        supportsBack: true,
        supportsPlinth: true,
        supportsTopType: false,
        supportsCountertop: false,
        supportsWallFiller: true,
        supportsCornerBlind: false,
        supportsWardrobeRod: true,
        supportsLedGroove: true,
        infoNote: 'Szafa przesuwna: automatyczny tor aluminiowy 90 mm + zachodzące skrzydła przesuwne.',
      };
    default:
      return {
        supportsBoardThickness: true,
        supportsShelves: true,
        supportsDrawers: true,
        supportsDividers: true,
        supportsDoors: true,
        supportsFrontType: true,
        supportsHandleStyle: true,
        supportsBack: true,
        supportsPlinth: true,
        supportsTopType: true,
        supportsCountertop: true,
        supportsWallFiller: true,
        supportsCornerBlind: false,
        supportsWardrobeRod: true,
        supportsLedGroove: true,
      };
  }
}

/** Deterministic 32-bit FNV-1a base36 hash for stable ASCII topological part IDs */
export function hashGroupId(groupId: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < groupId.length; i++) {
    h ^= groupId.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36).padStart(7, '0');
}

/**
 * Distributes an integer span evenly across `count` parts with ZERO dropped remainder
 * (eliminates 1–4 mm cumulative gap drift from naive `Math.floor`).
 */
export function distributeIntegerSpan(total: number, count: number): number[] {
  const n = Math.max(1, Math.round(count));
  const safeTotal = Math.round(total);
  const base = Math.floor(safeTotal / n);
  const rem = safeTotal - base * n;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    out.push(base + (i < rem ? 1 : 0));
  }
  return out;
}

/**
 * Mirrors a ParametricCabinetConfig across X or Z so subsequent parametric rebuilds
 * preserve flipped door hinge sides, wall fillers, and rotation.
 */
export function mirrorCabinetConfig(
  cfg: ParametricCabinetConfig,
  axis: 'x' | 'z'
): ParametricCabinetConfig {
  const next = structuredClone(cfg);
  if (axis === 'x') {
    if (next.doorMode === 'single_left') next.doorMode = 'single_right';
    else if (next.doorMode === 'single_right') next.doorMode = 'single_left';
    if (next.wallFillerSide === 'left') next.wallFillerSide = 'right';
    else if (next.wallFillerSide === 'right') next.wallFillerSide = 'left';
    if (next.resizeAnchor === 'left') next.resizeAnchor = 'right';
    else if (next.resizeAnchor === 'right') next.resizeAnchor = 'left';
    if (typeof next.rotationYDeg === 'number') {
      next.rotationYDeg = normalizeYawDeg(-next.rotationYDeg);
    }
  } else {
    if (typeof next.rotationYDeg === 'number') {
      next.rotationYDeg = normalizeYawDeg(180 - next.rotationYDeg);
    } else {
      next.rotationYDeg = 180;
    }
  }
  return next;
}

export function normalizeYawDeg(deg: number): number {
  let d = ((deg % 360) + 360) % 360;
  if (d > 180) d -= 360;
  const r = Math.round(d * 10) / 10;
  return Math.abs(r - Math.round(r)) < 0.08 ? Math.round(r) : r;
}

export const CABINET_PRESETS: Record<
  CabinetPresetId,
  { label: string; desc: string; config: ParametricCabinetConfig }
> = {
  base_kitchen: {
    label: 'Szafka dolna kuchenna',
    desc: '800 × 820 × 560 mm · 2 trawersy, cokół 100 mm, blat',
    config: {
      name: 'Szafka dolna 80',
      preset: 'base_kitchen',
      widthMm: 800,
      heightMm: 820,
      depthMm: 560,
      boardThicknessMm: 18,
      plinthHeightMm: 100,
      elevationYmm: 0,
      plinthStyle: 'kitchen_legs',
      topType: 'stretchers',
      verticalDividers: 0,
      shelfCount: 1,
      drawerCount: 0,
      doorMode: 'double',
      frontType: 'overlay',
      frontGapMm: 3,
      handleStyle: 'gola_j',
      backType: 'hdf_grooved',
      slideType: 'ball_26mm',
      wallFillerSide: 'none',
      wallFillerWidthMm: 45,
      system32Holes: true,
      addWardrobeRod: false,
      corpusMaterialId: 'white_matte',
      frontMaterialId: 'oak_craft',
      frontFinish: 'satin',
      addCountertop: true,
      countertopMaterialId: 'concrete_top',
      autoFasteners: true,
      fastenerType: 'confirmat_7x50',
    },
  },
  corner_l: {
    label: 'Szafka narożna L',
    desc: '1050 × 820 × 560 mm · Ślepy bok + blenda + front + blat',
    config: {
      name: 'Szafka narożna 105',
      preset: 'corner_l',
      widthMm: 1050,
      heightMm: 820,
      depthMm: 560,
      boardThicknessMm: 18,
      plinthHeightMm: 100,
      elevationYmm: 0,
      plinthStyle: 'kitchen_legs',
      topType: 'stretchers',
      verticalDividers: 0,
      shelfCount: 1,
      drawerCount: 0,
      doorMode: 'single_right',
      frontType: 'overlay',
      frontGapMm: 3,
      handleStyle: 'bar',
      backType: 'hdf_grooved',
      slideType: 'none',
      wallFillerSide: 'none',
      wallFillerWidthMm: 50,
      system32Holes: true,
      cornerBlindWidthMm: 560,
      addWardrobeRod: false,
      corpusMaterialId: 'white_matte',
      frontMaterialId: 'oak_craft',
      frontFinish: 'satin',
      addCountertop: true,
      countertopMaterialId: 'concrete_top',
      autoFasteners: true,
      fastenerType: 'confirmat_7x50',
    },
  },
  drawer_chest: {
    label: 'Komoda z szufladami',
    desc: '900 × 860 × 450 mm · 4 szuflady Blum (dno −13 mm w nut)',
    config: {
      name: 'Komoda 4 szuflady',
      preset: 'drawer_chest',
      widthMm: 900,
      heightMm: 860,
      depthMm: 450,
      boardThicknessMm: 18,
      plinthHeightMm: 80,
      elevationYmm: 0,
      plinthStyle: 'plinth_board',
      topType: 'full_panel',
      verticalDividers: 0,
      shelfCount: 0,
      drawerCount: 4,
      doorMode: 'none',
      frontType: 'overlay',
      frontGapMm: 3,
      handleStyle: 'chamfer_45',
      backType: 'hdf_grooved',
      slideType: 'undermount_blum',
      wallFillerSide: 'none',
      wallFillerWidthMm: 45,
      system32Holes: false,
      addWardrobeRod: false,
      corpusMaterialId: 'oak_craft',
      frontMaterialId: 'anthracite_matte',
      frontFinish: 'gloss',
      addCountertop: false,
      countertopMaterialId: 'oak_craft',
      autoFasteners: true,
      fastenerType: 'minifix_15',
    },
  },
  wall_cabinet: {
    label: 'Szafka wisząca',
    desc: '800 × 720 × 320 mm · Podwieszana, Tip-On, 2 półki',
    config: {
      name: 'Szafka wisząca 80',
      preset: 'wall_cabinet',
      widthMm: 800,
      heightMm: 720,
      depthMm: 320,
      boardThicknessMm: 18,
      plinthHeightMm: 0,
      elevationYmm: 1420,
      plinthStyle: 'none',
      topType: 'full_panel',
      verticalDividers: 1,
      shelfCount: 2,
      drawerCount: 0,
      doorMode: 'double',
      frontType: 'overlay',
      frontGapMm: 3,
      handleStyle: 'tip_on',
      backType: 'hdf_grooved',
      slideType: 'none',
      wallFillerSide: 'none',
      wallFillerWidthMm: 45,
      system32Holes: true,
      addWardrobeRod: false,
      addLedGroove: true,
      corpusMaterialId: 'white_matte',
      frontMaterialId: 'white_matte',
      frontFinish: 'gloss',
      addCountertop: false,
      countertopMaterialId: 'concrete_top',
      autoFasteners: true,
      fastenerType: 'minifix_15',
    },
  },
  wardrobe: {
    label: 'Szafa hybrydowa',
    desc: '1200 × 2100 × 580 mm · 2 szuflady dół + półki + drążek',
    config: {
      name: 'Szafa 120',
      preset: 'wardrobe',
      widthMm: 1200,
      heightMm: 2100,
      depthMm: 580,
      boardThicknessMm: 18,
      plinthHeightMm: 80,
      elevationYmm: 0,
      plinthStyle: 'plinth_board',
      topType: 'full_panel',
      verticalDividers: 1,
      shelfCount: 3,
      drawerCount: 2,
      doorMode: 'double',
      frontType: 'overlay',
      frontGapMm: 3,
      handleStyle: 'bar',
      backType: 'hdf_grooved',
      slideType: 'undermount_blum',
      wallFillerSide: 'none',
      wallFillerWidthMm: 50,
      system32Holes: true,
      addWardrobeRod: true,
      corpusMaterialId: 'oak_craft',
      frontMaterialId: 'white_matte',
      frontFinish: 'satin',
      addCountertop: false,
      countertopMaterialId: 'oak_craft',
      autoFasteners: true,
      fastenerType: 'confirmat_7x50',
    },
  },
  sliding_wardrobe: {
    label: 'Szafa przesuwna',
    desc: '1800 × 2200 × 640 mm · Tory 90 mm, 2 przesuwne fronty, drążek',
    config: {
      name: 'Szafa przesuwna 180',
      preset: 'sliding_wardrobe',
      widthMm: 1800,
      heightMm: 2200,
      depthMm: 640,
      boardThicknessMm: 18,
      plinthHeightMm: 80,
      elevationYmm: 0,
      plinthStyle: 'plinth_board',
      topType: 'full_panel',
      verticalDividers: 2,
      shelfCount: 4,
      drawerCount: 0,
      doorMode: 'double',
      frontType: 'inset',
      frontGapMm: 3,
      handleStyle: 'gola_j',
      backType: 'hdf_grooved',
      slideType: 'none',
      wallFillerSide: 'none',
      wallFillerWidthMm: 50,
      system32Holes: true,
      addWardrobeRod: true,
      corpusMaterialId: 'white_matte',
      frontMaterialId: 'oak_craft',
      frontFinish: 'satin',
      addCountertop: false,
      countertopMaterialId: 'oak_craft',
      autoFasteners: true,
      fastenerType: 'confirmat_7x50',
    },
  },
  tv_console: {
    label: 'Szafka RTV niska',
    desc: '1600 × 480 × 420 mm · Nóżki, przegroda, 2 szuflady, bezuchwyt.',
    config: {
      name: 'Szafka RTV 160',
      preset: 'tv_console',
      widthMm: 1600,
      heightMm: 480,
      depthMm: 420,
      boardThicknessMm: 18,
      plinthHeightMm: 120,
      elevationYmm: 0,
      plinthStyle: 'legs',
      topType: 'full_panel',
      verticalDividers: 1,
      shelfCount: 0,
      drawerCount: 2,
      doorMode: 'none',
      frontType: 'overlay',
      frontGapMm: 3,
      handleStyle: 'tip_on',
      backType: 'hdf_grooved',
      slideType: 'undermount_blum',
      wallFillerSide: 'none',
      wallFillerWidthMm: 45,
      system32Holes: false,
      addWardrobeRod: false,
      corpusMaterialId: 'walnut',
      frontMaterialId: 'anthracite_matte',
      frontFinish: 'gloss',
      addCountertop: false,
      countertopMaterialId: 'walnut',
      autoFasteners: true,
      fastenerType: 'minifix_15',
    },
  },
  steel_rack: {
    label: 'Regał stal + OSB/drewno',
    desc: '1500 × 1900 × 500 mm · Profile stalowe 40×40, półki 22 mm, śruby M8',
    config: {
      name: 'Regał stalowy 150',
      preset: 'steel_rack',
      widthMm: 1500,
      heightMm: 1900,
      depthMm: 500,
      boardThicknessMm: 22,
      plinthHeightMm: 100,
      elevationYmm: 0,
      plinthStyle: 'none',
      topType: 'full_panel',
      verticalDividers: 1,
      shelfCount: 4,
      drawerCount: 0,
      doorMode: 'none',
      frontType: 'overlay',
      frontGapMm: 3,
      handleStyle: 'bar',
      backType: 'none',
      slideType: 'none',
      wallFillerSide: 'none',
      wallFillerWidthMm: 45,
      system32Holes: false,
      addWardrobeRod: false,
      corpusMaterialId: 'osb3',
      frontMaterialId: 'steel_black',
      frontFinish: 'matte',
      addCountertop: false,
      countertopMaterialId: 'osb3',
      autoFasteners: true,
      fastenerType: 'bolt_m8',
    },
  },
  oven_tower: {
    label: 'Słupek piekarnik AGD',
    desc: '600 × 2100 × 580 mm · Piekarnik 60, komin wentylacyjny 50 mm, szafki',
    config: {
      name: 'Słupek piekarnik 60',
      preset: 'oven_tower',
      widthMm: 600,
      heightMm: 2100,
      depthMm: 580,
      boardThicknessMm: 18,
      plinthHeightMm: 100,
      elevationYmm: 0,
      plinthStyle: 'plinth_board',
      topType: 'full_panel',
      verticalDividers: 0,
      shelfCount: 2,
      drawerCount: 0,
      doorMode: 'single_left',
      frontType: 'overlay',
      frontGapMm: 3,
      handleStyle: 'bar',
      backType: 'hdf_grooved',
      slideType: 'none',
      wallFillerSide: 'none',
      wallFillerWidthMm: 45,
      system32Holes: true,
      addWardrobeRod: false,
      corpusMaterialId: 'white_matte',
      frontMaterialId: 'oak_craft',
      frontFinish: 'satin',
      addCountertop: false,
      countertopMaterialId: 'concrete_top',
      autoFasteners: true,
      fastenerType: 'confirmat_7x50',
    },
  },
  sink_cabinet: {
    label: 'Szafka pod zlew',
    desc: '800 × 820 × 560 mm · Pionowy trawers tylny, syfon, zlew + wycięcie',
    config: {
      name: 'Szafka pod zlew 80',
      preset: 'sink_cabinet',
      widthMm: 800,
      heightMm: 820,
      depthMm: 560,
      boardThicknessMm: 18,
      plinthHeightMm: 100,
      elevationYmm: 0,
      plinthStyle: 'plinth_board',
      topType: 'stretchers',
      verticalDividers: 0,
      shelfCount: 0,
      drawerCount: 0,
      doorMode: 'double',
      frontType: 'overlay',
      frontGapMm: 3,
      handleStyle: 'gola_j',
      backType: 'none',
      slideType: 'none',
      wallFillerSide: 'none',
      wallFillerWidthMm: 45,
      system32Holes: false,
      addWardrobeRod: false,
      corpusMaterialId: 'white_matte',
      frontMaterialId: 'oak_craft',
      frontFinish: 'satin',
      addCountertop: true,
      countertopMaterialId: 'concrete_top',
      autoFasteners: true,
      fastenerType: 'confirmat_7x50',
    },
  },
  dishwasher_bay: {
    label: 'Zabudowa zmywarki',
    desc: '600 × 820 × 560 mm · Front zmywarki, cofnięty cokół, blat i bok',
    config: {
      name: 'Zmywarka 60',
      preset: 'dishwasher_bay',
      widthMm: 600,
      heightMm: 820,
      depthMm: 560,
      boardThicknessMm: 18,
      plinthHeightMm: 100,
      elevationYmm: 0,
      plinthStyle: 'plinth_board',
      topType: 'stretchers',
      verticalDividers: 0,
      shelfCount: 0,
      drawerCount: 0,
      doorMode: 'single_left',
      frontType: 'overlay',
      frontGapMm: 3,
      handleStyle: 'gola_j',
      backType: 'none',
      slideType: 'none',
      wallFillerSide: 'none',
      wallFillerWidthMm: 45,
      system32Holes: false,
      addWardrobeRod: false,
      corpusMaterialId: 'white_matte',
      frontMaterialId: 'oak_craft',
      frontFinish: 'satin',
      addCountertop: true,
      countertopMaterialId: 'concrete_top',
      autoFasteners: true,
      fastenerType: 'confirmat_7x50',
    },
  },
  wall_corner_l: {
    label: 'Szafka wisząca narożna L',
    desc: '860 × 720 × 340 mm · Górna narożna ze ślepym bokiem, 2 półki i frez LED',
    config: {
      name: 'Wisząca narożna 86',
      preset: 'wall_corner_l',
      widthMm: 860,
      heightMm: 720,
      depthMm: 340,
      boardThicknessMm: 18,
      plinthHeightMm: 0,
      elevationYmm: 1440,
      plinthStyle: 'none',
      topType: 'full_panel',
      verticalDividers: 0,
      shelfCount: 2,
      drawerCount: 0,
      doorMode: 'single_right',
      frontType: 'overlay',
      frontGapMm: 3,
      handleStyle: 'tip_on',
      backType: 'hdf_grooved',
      slideType: 'none',
      wallFillerSide: 'none',
      wallFillerWidthMm: 45,
      system32Holes: true,
      cornerBlindWidthMm: 340,
      addWardrobeRod: false,
      addLedGroove: true,
      corpusMaterialId: 'white_matte',
      frontMaterialId: 'white_matte',
      frontFinish: 'satin',
      addCountertop: false,
      countertopMaterialId: 'concrete_top',
      autoFasteners: true,
      fastenerType: 'confirmat_7x50',
    },
  },
  tall_pantry: {
    label: 'Słupek spiżarniany / Cargo',
    desc: '600 × 2100 × 560 mm · 4 szuflady dolne Blum + 3 półki górne + front',
    config: {
      name: 'Słupek spiżarnia 60',
      preset: 'tall_pantry',
      widthMm: 600,
      heightMm: 2100,
      depthMm: 560,
      boardThicknessMm: 18,
      plinthHeightMm: 100,
      elevationYmm: 0,
      plinthStyle: 'plinth_board',
      topType: 'full_panel',
      verticalDividers: 0,
      shelfCount: 3,
      drawerCount: 4,
      doorMode: 'single_left',
      frontType: 'overlay',
      frontGapMm: 3,
      handleStyle: 'gola_j',
      backType: 'hdf_grooved',
      slideType: 'undermount_blum',
      wallFillerSide: 'none',
      wallFillerWidthMm: 45,
      system32Holes: true,
      addWardrobeRod: false,
      corpusMaterialId: 'white_matte',
      frontMaterialId: 'oak_craft',
      frontFinish: 'satin',
      addCountertop: false,
      countertopMaterialId: 'concrete_top',
      autoFasteners: true,
      fastenerType: 'confirmat_7x50',
    },
  },
  fridge_tower: {
    label: 'Słupek pod lodówkę 210',
    desc: '600 × 2100 × 580 mm · Komin wentylacyjny, 2 fronty lodówki + szafka górna',
    config: {
      name: 'Zabudowa lodówki 60',
      preset: 'fridge_tower',
      widthMm: 600,
      heightMm: 2100,
      depthMm: 580,
      boardThicknessMm: 18,
      plinthHeightMm: 100,
      elevationYmm: 0,
      plinthStyle: 'plinth_board',
      topType: 'full_panel',
      verticalDividers: 0,
      shelfCount: 1,
      drawerCount: 0,
      doorMode: 'single_left',
      frontType: 'overlay',
      frontGapMm: 3,
      handleStyle: 'gola_j',
      backType: 'none',
      slideType: 'none',
      wallFillerSide: 'none',
      wallFillerWidthMm: 45,
      system32Holes: false,
      addWardrobeRod: false,
      corpusMaterialId: 'white_matte',
      frontMaterialId: 'oak_craft',
      frontFinish: 'satin',
      addCountertop: false,
      countertopMaterialId: 'concrete_top',
      autoFasteners: true,
      fastenerType: 'confirmat_7x50',
    },
  },
  kitchen_island: {
    label: 'Wyspa kuchenna z barkiem',
    desc: '1600 × 900 × 600 mm · Blat 900 mm (nawis 300 mm), 2 przegrody i dekoracyjne plecy',
    config: {
      name: 'Wyspa kuchenna 160',
      preset: 'kitchen_island',
      widthMm: 1600,
      heightMm: 900,
      depthMm: 600,
      boardThicknessMm: 18,
      plinthHeightMm: 100,
      elevationYmm: 0,
      plinthStyle: 'plinth_board',
      topType: 'stretchers',
      verticalDividers: 1,
      shelfCount: 1,
      drawerCount: 0,
      doorMode: 'double',
      frontType: 'overlay',
      frontGapMm: 3,
      handleStyle: 'gola_j',
      backType: 'hdf_grooved',
      slideType: 'undermount_blum',
      wallFillerSide: 'none',
      wallFillerWidthMm: 45,
      system32Holes: true,
      addWardrobeRod: false,
      corpusMaterialId: 'anthracite_matte',
      frontMaterialId: 'oak_craft',
      frontFinish: 'satin',
      addCountertop: true,
      countertopMaterialId: 'concrete_top',
      autoFasteners: true,
      fastenerType: 'confirmat_7x50',
    },
  },
};

/**
 * Computes exact zero-drift integer drawer front heights (ordered bottom-to-top)
 * supporting classic kitchen stacks: equal, 1+2+2 (cutlery + 2 pots), 1+1+2, and fixed 140mm top cutlery.
 */
function computeDrawerRowHeights(
  totalSpan: number,
  rows: number,
  pattern: DrawerStackPattern = 'equal'
): number[] {
  const safeTotal = Math.max(rows * 80, Math.round(totalSpan));
  if (rows <= 1 || pattern === 'equal') {
    return distributeIntegerSpan(safeTotal, Math.max(1, rows));
  }

  if (pattern === 'top_cutlery') {
    const topH = Math.min(144, Math.max(96, Math.round(safeTotal * 0.24)));
    const lowerHeights = distributeIntegerSpan(safeTotal - topH, rows - 1);
    return [...lowerHeights, topH];
  }

  // Bottom-to-top weight vector (index 0 = bottom pot drawer, last index = top cutlery drawer)
  let weights: number[];
  if (pattern === 'kitchen_1_2_2') {
    if (rows === 2) weights = [2, 1];
    else if (rows === 3) weights = [2, 2, 1];
    else if (rows === 4) weights = [2, 2, 1, 1];
    else weights = [...Array(rows - 1).fill(2), 1];
  } else {
    // 'kitchen_1_1_2': deepest pot drawer at bottom, shallow equal drawers above
    if (rows === 2) weights = [2, 1];
    else if (rows === 3) weights = [2, 1, 1];
    else weights = [2, ...Array(rows - 1).fill(1)];
  }

  const wSum = weights.reduce((a, b) => a + b, 0);
  const raw = weights.map((w) => Math.max(80, Math.floor((safeTotal * w) / wSum)));
  let remainder = safeTotal - raw.reduce((a, b) => a + b, 0);
  // Distribute positive or negative integer remainder cleanly across rows (largest rows first)
  let idx = 0;
  while (remainder !== 0 && idx < rows * 4) {
    const target = idx % rows;
    if (remainder > 0) {
      raw[target] += 1;
      remainder -= 1;
    } else if (raw[target] > 80) {
      raw[target] -= 1;
      remainder += 1;
    }
    idx += 1;
  }
  return raw;
}

/**
 * Generates a collision-free, workshop-accurate parametric cabinet assembly
 * with deterministic topological IDs (`p_<groupHash>__<role>`) and zero-drift integer math.
 */
export function buildParametricCabinet(
  cfg: ParametricCabinetConfig,
  offsetXmm = 0,
  offsetZmm = 0,
  existingGroupId?: string
): { parts: FurniturePart[]; fasteners: Fastener[]; groupId: string } {
  const parts: FurniturePart[] = [];
  const t = Math.max(
    CABINET_LIMITS.boardThicknessMm.min,
    Math.min(CABINET_LIMITS.boardThicknessMm.max, Math.round(cfg.boardThicknessMm))
  );
  const W = Math.max(
    CABINET_LIMITS.widthMm.min,
    Math.min(CABINET_LIMITS.widthMm.max, Math.round(cfg.widthMm))
  );
  const H = Math.max(
    CABINET_LIMITS.heightMm.min,
    Math.min(CABINET_LIMITS.heightMm.max, Math.round(cfg.heightMm))
  );
  const D = Math.max(
    CABINET_LIMITS.depthMm.min,
    Math.min(CABINET_LIMITS.depthMm.max, Math.round(cfg.depthMm))
  );
  const plinthH =
    cfg.plinthStyle === 'none'
      ? 0
      : Math.max(
          CABINET_LIMITS.plinthHeightMm.min,
          Math.min(CABINET_LIMITS.plinthHeightMm.max, Math.round(cfg.plinthHeightMm))
        );
  const baseY = Math.max(
    CABINET_LIMITS.elevationYmm.min,
    Math.min(CABINET_LIMITS.elevationYmm.max, Math.round(cfg.elevationYmm))
  );
  const bodyH = Math.max(160, H - plinthH);
  const innerW = Math.max(120, W - 2 * t);
  const gap = Math.max(
    CABINET_LIMITS.frontGapMm.min,
    Math.min(CABINET_LIMITS.frontGapMm.max, Math.round(cfg.frontGapMm))
  );
  const isSliding = cfg.preset === 'sliding_wardrobe';
  const isCorner = cfg.preset === 'corner_l' || cfg.preset === 'wall_corner_l';
  const topType = cfg.topType ?? 'full_panel';
  const handleStyle: HandleStyle = cfg.handleStyle ?? 'bar';
  const resolvedHandlePitch: HandlePitchMm | undefined =
    handleStyle === 'bar' ? (cfg.handlePitchMm ?? (W >= 600 ? 160 : 128)) : undefined;
  const rawDividersCount = isCorner
    ? 0
    : (Math.max(0, Math.min(2, Math.round(cfg.verticalDividers ?? 0))) as 0 | 1 | 2);
  const effectiveDrawerCount =
    isSliding || isCorner ? 0 : Math.max(0, Math.min(6, Math.round(cfg.drawerCount)));
  const hasUpperZoneContent =
    cfg.shelfCount > 0 || Boolean(cfg.addWardrobeRod) || cfg.doorMode !== 'none';
  const isHybridCabinet = effectiveDrawerCount > 0 && hasUpperZoneContent && bodyH >= 900;
  // Wide commodes & RTV consoles (bay clear span >= 750 mm) use a reinforced 28 mm top deck so it never sags under load
  const topBayClearSpan = Math.floor((innerW - rawDividersCount * t) / (rawDividersCount + 1));
  const topDeckT =
    !isHybridCabinet &&
    effectiveDrawerCount > 0 &&
    topType === 'full_panel' &&
    topBayClearSpan >= 750
      ? Math.max(t, 28)
      : t;
  const innerH = Math.max(100, bodyH - t - topDeckT);

  const groupId =
    existingGroupId ?? `${cfg.name.trim() || 'Szafka'} #${Math.floor(10 + Math.random() * 89)}`;

  // Deterministic topological part ID generator — preserves identity across every parametric rebuild!
  const groupHash = hashGroupId(groupId);
  const usedTopoRoles = new Map<string, number>();
  const uid = (role: string): string => {
    const cleanRole = role.replace(/[^a-zA-Z0-9_-]/g, '_');
    const count = (usedTopoRoles.get(cleanRole) ?? 0) + 1;
    usedTopoRoles.set(cleanRole, count);
    return count === 1
      ? `p_${groupHash}__${cleanRole}`
      : `p_${groupHash}__${cleanRole}_${count}`;
  };

  // Dedicated Industrial Steel-Frame + Wood/OSB Rack Generator
  if (cfg.preset === 'steel_rack') {
    const postSize = 40;
    const bayCount = (Math.max(0, Math.min(2, Math.round(cfg.verticalDividers ?? 1))) + 1) as 1 | 2 | 3;
    const postPairs = bayCount + 1;
    const totalClearW = Math.max(200 * bayCount, W - postPairs * postSize);
    const bayWidths = distributeIntegerSpan(totalClearW, bayCount);
    const actualW = postPairs * postSize + bayWidths.reduce((a, b) => a + b, 0);
    const steelMat: MaterialId =
      cfg.frontMaterialId === 'steel_galv' || cfg.frontMaterialId === 'steel_black'
        ? cfg.frontMaterialId
        : 'steel_black';
    const postFrontZ = offsetZmm + D / 2 - postSize / 2;
    const postBackZ = offsetZmm - D / 2 + postSize / 2;

    const postXs: number[] = [];
    let cursorX = offsetXmm - actualW / 2;
    for (let p = 0; p < postPairs; p++) {
      postXs.push(Math.round(cursorX + postSize / 2));
      cursorX += postSize + (p < bayCount ? bayWidths[p] : 0);
    }

    // 1. Vertical steel corner & intermediate posts (front + back pairs)
    for (let p = 0; p < postPairs; p++) {
      const px = postXs[p];
      const label =
        p === 0 ? 'lewy' : p === postPairs - 1 ? 'prawy' : `środek ${p}`;
      parts.push(
        {
          id: uid(`rack_post_f_${p + 1}`),
          name: `${cfg.name} — Słupek stalowy ${label} przód`,
          kind: 'profile',
          materialId: steelMat,
          width: postSize,
          height: H,
          depth: postSize,
          position: [px, baseY + H / 2, postFrontZ],
          rotation: [0, 0, 0],
          groupId,
        },
        {
          id: uid(`rack_post_b_${p + 1}`),
          name: `${cfg.name} — Słupek stalowy ${label} tył`,
          kind: 'profile',
          materialId: steelMat,
          width: postSize,
          height: H,
          depth: postSize,
          position: [px, baseY + H / 2, postBackZ],
          rotation: [0, 0, 0],
          groupId,
        }
      );
    }

    // 2. Shelves across each bay (bottom deck + top deck + cfg.shelfCount intermediate shelves, or min 2 levels)
    const totalLevels = Math.max(2, Math.min(8, Math.round(cfg.shelfCount) + 1));
    const bottomShelfY = baseY + Math.max(80, Math.min(200, Math.round(cfg.plinthHeightMm || 100))) + t / 2;
    const topShelfY = baseY + H - t / 2;
    const levelSpan = Math.max(120, topShelfY - bottomShelfY);

    let bayCursorX = offsetXmm - actualW / 2 + postSize;
    for (let b = 0; b < bayCount; b++) {
      const bayW = bayWidths[b];
      const bx = Math.round(bayCursorX + bayW / 2);
      bayCursorX += bayW + postSize;
      for (let lv = 0; lv < totalLevels; lv++) {
        const sy =
          totalLevels === 1
            ? bottomShelfY
            : Math.round(bottomShelfY + (lv / (totalLevels - 1)) * levelSpan);
        parts.push({
          id: uid(`rack_shelf_${b + 1}_${lv + 1}`),
          name:
            bayCount > 1
              ? `${cfg.name} — Półka ${b + 1}.${lv + 1}`
              : `${cfg.name} — Półka ${lv + 1}`,
          kind: 'panel',
          materialId: cfg.corpusMaterialId,
          width: bayW,
          height: t,
          depth: D,
          position: [bx, sy, offsetZmm],
          rotation: [0, 0, 0],
          groupId,
        });
      }

      // Optional rear OSB/wood stiffening panel per bay (fits standard sheets cleanly)
      if (cfg.backType !== 'none') {
        const backThick = 18;
        const panelW = bayW + postSize;
        parts.push({
          id: uid(`rack_back_${b + 1}`),
          name: `${cfg.name} — Plecy tylne sekcja ${b + 1}`,
          kind: 'panel',
          materialId: cfg.corpusMaterialId,
          width: panelW,
          height: H,
          depth: backThick,
          position: [bx, baseY + H / 2, offsetZmm - D / 2 - backThick / 2],
          rotation: [0, 0, 0],
          groupId,
        });
      }
    }

    const rackFasteners = cfg.autoFasteners
      ? autoDetectJointFasteners(parts, [], 'bolt_m8')
      : [];
    return { parts, fasteners: rackFasteners, groupId };
  }

  // Dedicated Built-In Kitchen AGD Module 1: High Oven Tower with 50 mm rear ventilation chimney
  if (cfg.preset === 'oven_tower') {
    const bodyBottomY = baseY + plinthH;
    const bodyCenterY = bodyBottomY + bodyH / 2;
    const ventGapMm = 50; // Mandatory 50 mm rear air chimney behind built-in oven
    const shelfDepth = Math.max(420, D - ventGapMm);
    const shelfZ = Math.round(offsetZmm + ventGapMm / 2);
    const frontEdge2 = { thicknessMm: 0.8 as const, top: true };
    const allEdge08Oven = { thicknessMm: 2 as const, top: true, bottom: true, left: true, right: true };

    // Sides, Bottom, Top (top also recessed 35 mm at rear or full depth with vent clearance behind oven)
    parts.push(
      {
        id: uid('oven_side_l'),
        name: `${cfg.name} — Bok lewy`,
        kind: 'panel',
        materialId: cfg.corpusMaterialId,
        width: t,
        height: bodyH,
        depth: D,
        position: [offsetXmm - W / 2 + t / 2, bodyCenterY, offsetZmm],
        rotation: [0, 0, 0],
        grainRotated: true,
        edgeBanding: frontEdge2,
        system32ShelfHoles: Boolean(cfg.system32Holes),
        groupId,
      },
      {
        id: uid('oven_side_r'),
        name: `${cfg.name} — Bok prawy`,
        kind: 'panel',
        materialId: cfg.corpusMaterialId,
        width: t,
        height: bodyH,
        depth: D,
        position: [offsetXmm + W / 2 - t / 2, bodyCenterY, offsetZmm],
        rotation: [0, 0, 0],
        grainRotated: true,
        edgeBanding: frontEdge2,
        system32ShelfHoles: Boolean(cfg.system32Holes),
        groupId,
      },
      {
        id: uid('oven_btm'),
        name: `${cfg.name} — Wieniec dolny`,
        kind: 'panel',
        materialId: cfg.corpusMaterialId,
        width: innerW,
        height: t,
        depth: D,
        position: [offsetXmm, bodyBottomY + t / 2, offsetZmm],
        rotation: [0, 0, 0],
        edgeBanding: frontEdge2,
        groupId,
      },
      {
        id: uid('oven_top'),
        name: `${cfg.name} — Wieniec górny (szczelina went. 50mm)`,
        kind: 'panel',
        materialId: cfg.corpusMaterialId,
        width: innerW,
        height: t,
        depth: shelfDepth,
        position: [offsetXmm, bodyBottomY + bodyH - t / 2, shelfZ],
        rotation: [0, 0, 0],
        edgeBanding: frontEdge2,
        groupId,
      }
    );

    if (plinthH >= 20) {
      const ventW = Math.min(380, Math.max(180, W - 180));
      const ventH = Math.min(54, Math.max(24, plinthH - 34));
      parts.push(
        {
          id: uid('oven_plinth_f'),
          name: `${cfg.name} — Cokół przedni (wentylacja dolna)`,
          kind: 'panel',
          materialId: cfg.corpusMaterialId,
          width: innerW,
          height: plinthH,
          depth: t,
          position: [offsetXmm, baseY + plinthH / 2, offsetZmm + D / 2 - 45 - t / 2],
          rotation: [0, 0, 0],
          edgeBanding: { thicknessMm: 0.8, top: true, bottom: true },
          cutouts:
            plinthH >= 60
              ? [
                  {
                    id: uid('oven_vent_cut'),
                    shape: 'rect',
                    xMm: 0,
                    yMm: 0,
                    widthMm: ventW,
                    heightMm: ventH,
                    label: 'Kratka wentylacyjna piekarnika',
                  },
                ]
              : undefined,
          groupId,
        },
        {
          id: uid('oven_plinth_b'),
          name: `${cfg.name} — Cokół tylny`,
          kind: 'panel',
          materialId: cfg.corpusMaterialId,
          width: innerW,
          height: plinthH,
          depth: t,
          position: [offsetXmm, baseY + plinthH / 2, offsetZmm - D / 2 + 45 + t / 2],
          rotation: [0, 0, 0],
          groupId,
        }
      );
      if (plinthH >= 60) {
        parts.push({
          id: uid('oven_vent_grille'),
          name: `${cfg.name} — Kratka wentylacyjna cokołu ${ventW}×${ventH}`,
          kind: 'profile',
          materialId: 'steel_black',
          hardwareTag: 'vent_grille',
          width: ventW + 10,
          height: ventH + 8,
          depth: 8,
          position: [offsetXmm, baseY + plinthH / 2, offsetZmm + D / 2 - 45 + 2],
          rotation: [0, 0, 0],
          groupId,
        });
      }
    }

    // Oven niche geometry (standard 600 mm oven: 595 mm tall, sits ~760-780 mm from floor)
    const ovenShelfY = Math.round(bodyBottomY + Math.min(680, bodyH * 0.34));
    const ovenNicheH = 600;
    const aboveOvenShelfY = Math.round(ovenShelfY + t / 2 + ovenNicheH + t / 2);

    parts.push(
      {
        id: uid('oven_shelf_btm'),
        name: `${cfg.name} — Wieniec pod piekarnik (komin 50mm)`,
        kind: 'panel',
        materialId: cfg.corpusMaterialId,
        width: innerW,
        height: t,
        depth: shelfDepth,
        position: [offsetXmm, ovenShelfY, shelfZ],
        rotation: [0, 0, 0],
        edgeBanding: frontEdge2,
        groupId,
      },
      {
        id: uid('oven_shelf_top'),
        name: `${cfg.name} — Wieniec nad piekarnikiem (komin 50mm)`,
        kind: 'panel',
        materialId: cfg.corpusMaterialId,
        width: innerW,
        height: t,
        depth: shelfDepth,
        position: [offsetXmm, aboveOvenShelfY, shelfZ],
        rotation: [0, 0, 0],
        edgeBanding: frontEdge2,
        groupId,
      },
      // 3D Built-in Oven Appliance sitting cleanly inside the 564×600 mm niche
      {
        id: uid('oven_agd'),
        name: `${cfg.name} — Piekarnik do zabudowy 60`,
        kind: 'appliance',
        applianceModel: 'builtin_oven',
        appliancePricePln: 1850,
        materialId: 'anthracite_matte',
        width: Math.min(595, W - 4),
        height: 595,
        depth: Math.min(545, D - 35),
        position: [
          offsetXmm,
          Math.round(ovenShelfY + t / 2 + 298),
          Math.round(offsetZmm + D / 2 - Math.min(545, D - 35) / 2 + 12),
        ],
        rotation: [0, 0, 0],
        groupId,
      }
    );

    // Optional upper internal shelf inside top compartment
    const upperClearBottom = aboveOvenShelfY + t / 2;
    const upperClearTop = bodyBottomY + bodyH - t;
    if (upperClearTop - upperClearBottom >= 380) {
      parts.push({
        id: uid('oven_upper_shelf'),
        name: `${cfg.name} — Półka górna`,
        kind: 'panel',
        materialId: cfg.corpusMaterialId,
        width: innerW,
        height: t,
        depth: shelfDepth - 10,
        position: [offsetXmm, Math.round((upperClearBottom + upperClearTop) / 2), shelfZ],
        rotation: [0, 0, 0],
        edgeBanding: frontEdge2,
        groupId,
      });
    }

    // Partial HDF backs ONLY in bottom & top compartments (open behind oven for thermal airflow!)
    const lowHdfH = Math.max(120, Math.round(ovenShelfY - t / 2 - (bodyBottomY + t) - 4));
    const topHdfH = Math.max(120, Math.round(upperClearTop - upperClearBottom - 4));
    parts.push(
      {
        id: uid('oven_hdf_low'),
        name: `${cfg.name} — Plecy HDF 3mm (strefa dolna)`,
        kind: 'panel',
        materialId: 'hdf_white',
        width: W - 6,
        height: lowHdfH,
        depth: 3,
        position: [offsetXmm, Math.round(bodyBottomY + t + lowHdfH / 2 + 2), offsetZmm - D / 2 - 1.5],
        rotation: [0, 0, 0],
        groupId,
      },
      {
        id: uid('oven_hdf_top'),
        name: `${cfg.name} — Plecy HDF 3mm (strefa górna)`,
        kind: 'panel',
        materialId: 'hdf_white',
        width: W - 6,
        height: topHdfH,
        depth: 3,
        position: [offsetXmm, Math.round(upperClearBottom + topHdfH / 2 + 2), offsetZmm - D / 2 - 1.5],
        rotation: [0, 0, 0],
        groupId,
      }
    );

    // Lower & Upper overlay doors cleanly framing the oven faceplate
    const doorZ = offsetZmm + D / 2 + t / 2 + 1;
    const doorW = W - gap;
    const lowDoorBottom = bodyBottomY + gap / 2;
    const lowDoorTop = ovenShelfY + t / 2 - gap;
    const lowDoorH = Math.max(140, Math.round(lowDoorTop - lowDoorBottom));
    const topDoorBottom = aboveOvenShelfY - t / 2 + gap;
    const topDoorTop = bodyBottomY + bodyH - gap / 2;
    const topDoorH = Math.max(140, Math.round(topDoorTop - topDoorBottom));
    const isLeftHinged = cfg.doorMode !== 'single_right';

    parts.push(
      {
        id: uid('oven_door_low'),
        name: `${cfg.name} — Front dolny`,
        kind: 'door',
        materialId: cfg.frontMaterialId,
        surfaceFinish: cfg.frontFinish,
        width: doorW,
        height: lowDoorH,
        depth: t,
        position: [offsetXmm, Math.round(lowDoorBottom + lowDoorH / 2), doorZ],
        rotation: [0, 0, 0],
        grainRotated: lowDoorH > doorW,
        handleSide: isLeftHinged ? 'right' : 'left',
        handleStyle,
        handlePitchMm: resolvedHandlePitch,
        handleOrientation: 'vertical',
        hingeSide: isLeftHinged ? 'left' : 'right',
        hingeCount: 2,
        edgeBanding: allEdge08Oven,
        hardwareTag: 'door_overlay',
        groupId,
      },
      {
        id: uid('oven_door_top'),
        name: `${cfg.name} — Front górny`,
        kind: 'door',
        materialId: cfg.frontMaterialId,
        surfaceFinish: cfg.frontFinish,
        width: doorW,
        height: topDoorH,
        depth: t,
        position: [offsetXmm, Math.round(topDoorBottom + topDoorH / 2), doorZ],
        rotation: [0, 0, 0],
        grainRotated: topDoorH > doorW,
        handleSide: isLeftHinged ? 'right' : 'left',
        handleStyle,
        handlePitchMm: resolvedHandlePitch,
        handleOrientation: 'vertical',
        hingeSide: isLeftHinged ? 'left' : 'right',
        hingeCount: topDoorH > 900 ? 3 : 2,
        edgeBanding: allEdge08Oven,
        hardwareTag: 'door_overlay',
        groupId,
      }
    );

    const ovenFasteners = cfg.autoFasteners
      ? autoDetectJointFasteners(parts, [], cfg.fastenerType)
      : [];
    return { parts, fasteners: ovenFasteners, groupId };
  }

  // Dedicated Built-In Kitchen AGD Module 2: Sink Cabinet (vertical rear rail + open plumbing back + sink cutout)
  if (cfg.preset === 'sink_cabinet') {
    const bodyBottomY = baseY + plinthH;
    const bodyCenterY = bodyBottomY + bodyH / 2;
    const sinkCorpusConstruction = cfg.corpusConstruction ?? 'bottom_through';
    const sinkBottomThrough =
      sinkCorpusConstruction === 'bottom_through' || sinkCorpusConstruction === 'decks_through';
    const sinkSideH = sinkBottomThrough ? Math.max(120, bodyH - t) : bodyH;
    const sinkSideCenterY = sinkBottomThrough ? bodyBottomY + t + sinkSideH / 2 : bodyCenterY;
    const sinkBottomW = sinkBottomThrough ? W : innerW;
    // Wet-zone moisture seal: ABS 0.8 mm on front, back, and bottom edges of sink cabinet corpus
    const sinkSideEdge08 = { thicknessMm: 0.8 as const, top: true, bottom: true, left: true };
    const sinkBottomEdge08 = { thicknessMm: 0.8 as const, top: true, bottom: true, left: true, right: true };
    const frontEdge2 = { thicknessMm: 0.8 as const, top: true };
    const allEdge08Sink = { thicknessMm: 2 as const, top: true, bottom: true, left: true, right: true };

    parts.push(
      {
        id: uid('sink_side_l'),
        name: `${cfg.name} — Bok lewy`,
        kind: 'panel',
        materialId: cfg.corpusMaterialId,
        width: t,
        height: sinkSideH,
        depth: D,
        position: [offsetXmm - W / 2 + t / 2, sinkSideCenterY, offsetZmm],
        rotation: [0, 0, 0],
        grainRotated: true,
        edgeBanding: sinkSideEdge08,
        groupId,
      },
      {
        id: uid('sink_side_r'),
        name: `${cfg.name} — Bok prawy`,
        kind: 'panel',
        materialId: cfg.corpusMaterialId,
        width: t,
        height: sinkSideH,
        depth: D,
        position: [offsetXmm + W / 2 - t / 2, sinkSideCenterY, offsetZmm],
        rotation: [0, 0, 0],
        grainRotated: true,
        edgeBanding: sinkSideEdge08,
        groupId,
      },
      {
        id: uid('sink_btm'),
        name: `${cfg.name} — Wieniec dolny`,
        kind: 'panel',
        materialId: cfg.corpusMaterialId,
        width: sinkBottomW,
        height: t,
        depth: D,
        position: [offsetXmm, bodyBottomY + t / 2, offsetZmm],
        rotation: [0, 0, 0],
        edgeBanding: sinkBottomEdge08,
        groupId,
      },
      // Front vertical/horizontal narrow stretcher (keeps sink bowl clear!)
      {
        id: uid('sink_rail_f'),
        name: `${cfg.name} — Trawers przedni (pionowy pod zlew)`,
        kind: 'panel',
        materialId: cfg.corpusMaterialId,
        width: innerW,
        height: 75,
        depth: t,
        position: [offsetXmm, bodyBottomY + bodyH - 37.5, offsetZmm + D / 2 - t / 2],
        rotation: [0, 0, 0],
        edgeBanding: frontEdge2,
        groupId,
      },
      // Rear vertical stiffening rail (leaves room for faucet hoses & syphon!)
      {
        id: uid('sink_rail_b'),
        name: `${cfg.name} — Trawers tylny pionowy (miejsce na syfon)`,
        kind: 'panel',
        materialId: cfg.corpusMaterialId,
        width: innerW,
        height: 110,
        depth: t,
        position: [offsetXmm, bodyBottomY + bodyH - 55, offsetZmm - D / 2 + t / 2],
        rotation: [0, 0, 0],
        groupId,
      }
    );

    if (plinthH >= 20) {
      parts.push(
        {
          id: uid('sink_plinth_f'),
          name: `${cfg.name} — Cokół przedni`,
          kind: 'panel',
          materialId: cfg.corpusMaterialId,
          width: innerW,
          height: plinthH,
          depth: t,
          position: [offsetXmm, baseY + plinthH / 2, offsetZmm + D / 2 - 45 - t / 2],
          rotation: [0, 0, 0],
          edgeBanding: { thicknessMm: 0.8, top: true, bottom: true },
          groupId,
        },
        {
          id: uid('sink_plinth_b'),
          name: `${cfg.name} — Cokół tylny`,
          kind: 'panel',
          materialId: cfg.corpusMaterialId,
          width: innerW,
          height: plinthH,
          depth: t,
          position: [offsetXmm, baseY + plinthH / 2, offsetZmm - D / 2 + 45 + t / 2],
          rotation: [0, 0, 0],
          groupId,
        }
      );
    }

    // Sink U-drawer mode (when drawerCount >= 1) OR classic hinged sink doors
    const doorZ = offsetZmm + D / 2 + t / 2 + 1;
    const doorH = bodyH - gap;
    const useTopPull = handleStyle === 'gola_j' || handleStyle === 'chamfer_45';
    const sinkDrawerCount = Math.max(0, Math.min(2, Math.round(cfg.drawerCount ?? 0)));

    if (sinkDrawerCount >= 1) {
      const sinkSlideType = cfg.slideType === 'none' ? 'undermount_blum' : cfg.slideType;
      const isTandembox = sinkSlideType === 'tandembox_metabox';
      const isUndermount = sinkSlideType === 'undermount_blum';
      const boxThickness = isTandembox ? 14 : 16;
      const resolvedSinkWoodMat: MaterialId =
        cfg.drawerBoxMaterial === 'birch_plywood_16'
          ? 'birch_plywood'
          : cfg.drawerBoxMaterial === 'corpus_16'
            ? cfg.corpusMaterialId
            : 'white_16_drawer';
      const boxSideMat = isTandembox ? 'steel_black' : resolvedSinkWoodMat;
      const drawerSideTopEdge08 = { thicknessMm: 0.8 as const, right: true };
      const drawerBackTopEdge08 = { thicknessMm: 0.8 as const, top: true };
      const nominalSlideLen = Math.min(450, Math.max(300, Math.floor((D - 60) / 50) * 50));
      const boxDepth = isUndermount ? nominalSlideLen - 10 : nominalSlideLen;
      const boxOuterW = isTandembox
        ? Math.max(120, innerW - 47)
        : Math.max(120, innerW - (isUndermount ? 10 : 26));
      const boxInnerW = isTandembox
        ? Math.max(80, innerW - 75)
        : Math.max(80, boxOuterW - 2 * boxThickness);
      const frontInnerFaceZ = doorZ - t / 2;
      const boxCenterZ = Math.round((frontInnerFaceZ - 1 - boxDepth / 2) * 10) / 10;

      const rowHeights = computeDrawerRowHeights(
        bodyH - (sinkDrawerCount + 1) * gap,
        sinkDrawerCount,
        cfg.drawerStackPattern ?? 'equal'
      );
      let cursorY = bodyBottomY + gap / 2;
      for (let i = 0; i < sinkDrawerCount; i++) {
        const rowH = rowHeights[i];
        const isTopSiphonDrawer = i === sinkDrawerCount - 1;
        const frontCy = Math.round((cursorY + rowH / 2) * 10) / 10;
        const boxH = Math.max(70, Math.min(isTopSiphonDrawer ? 120 : 165, rowH - 42));
        const boxCy = Math.round(cursorY + 20 + boxH / 2);
        cursorY += rowH + gap;

        parts.push({
          id: uid(`sink_drw_f_${i + 1}`),
          name: isTopSiphonDrawer
            ? `${cfg.name} — Front szuflady pod zlew (wycięcie U)`
            : `${cfg.name} — Front szuflady dolnej (kosze)`,
          kind: 'door',
          materialId: cfg.frontMaterialId,
          surfaceFinish: cfg.frontFinish,
          width: W - gap,
          height: rowH,
          depth: t,
          position: [offsetXmm, frontCy, doorZ],
          rotation: [0, 0, 0],
          handleSide: 'top',
          handleStyle,
          handlePitchMm: resolvedHandlePitch,
          handleOrientation: 'horizontal',
          edgeBanding: allEdge08Sink,
          drawerSlideType: sinkSlideType,
          drawerNominalLengthMm: nominalSlideLen,
          hardwareTag: 'drawer_front',
          grainMatchGroupId: cfg.continuousFrontGrain ? `${groupId}__front_col_1` : undefined,
          grainMatchOrder: cfg.continuousFrontGrain ? i : undefined,
          groupId,
        });

        // Left & Right sides of drawer box
        parts.push(
          {
            id: uid(`sink_drw_l_${i + 1}`),
            name: `${cfg.name} — Szuflada ${i + 1} (bok L, NL${nominalSlideLen})`,
            kind: 'panel',
            materialId: boxSideMat,
            width: boxThickness,
            height: boxH,
            depth: boxDepth,
            position: [offsetXmm - boxOuterW / 2 + boxThickness / 2, boxCy, boxCenterZ],
            rotation: [0, 0, 0],
            edgeBanding: isTandembox ? undefined : drawerSideTopEdge08,
            drawerNominalLengthMm: nominalSlideLen,
            hardwareTag: isTandembox ? 'tandembox_side' : 'drawer_box',
            groupId,
          },
          {
            id: uid(`sink_drw_r_${i + 1}`),
            name: `${cfg.name} — Szuflada ${i + 1} (bok P, NL${nominalSlideLen})`,
            kind: 'panel',
            materialId: boxSideMat,
            width: boxThickness,
            height: boxH,
            depth: boxDepth,
            position: [offsetXmm + boxOuterW / 2 - boxThickness / 2, boxCy, boxCenterZ],
            rotation: [0, 0, 0],
            edgeBanding: isTandembox ? undefined : drawerSideTopEdge08,
            drawerNominalLengthMm: nominalSlideLen,
            hardwareTag: isTandembox ? 'tandembox_side' : 'drawer_box',
            groupId,
          }
        );

        // Siphon U-notch geometry on top drawer (open rear center 180×220 mm for sink bowl & trap)
        if (isTopSiphonDrawer && boxInnerW >= 320) {
          const uCutW = Math.min(220, Math.round(boxInnerW * 0.44));
          const uCutD = Math.min(220, Math.round(boxDepth * 0.52));
          const wingW = Math.max(50, Math.floor((boxInnerW - uCutW) / 2));
          // Left & right rear back wings flanking the siphon U-channel
          parts.push(
            {
              id: uid(`sink_drw_bk_l_${i + 1}`),
              name: `${cfg.name} — Szuflada U (tył lewy obok syfonu)`,
              kind: 'panel',
              materialId: resolvedSinkWoodMat,
              width: wingW,
              height: boxH,
              depth: boxThickness,
              position: [
                offsetXmm - boxInnerW / 2 + wingW / 2,
                boxCy,
                boxCenterZ - boxDepth / 2 + boxThickness / 2,
              ],
              rotation: [0, 0, 0],
              edgeBanding: drawerBackTopEdge08,
              drawerSlideType: sinkSlideType,
              drawerNominalLengthMm: nominalSlideLen,
              hardwareTag: 'drawer_box',
              groupId,
            },
            {
              id: uid(`sink_drw_bk_r_${i + 1}`),
              name: `${cfg.name} — Szuflada U (tył prawy obok syfonu)`,
              kind: 'panel',
              materialId: resolvedSinkWoodMat,
              width: wingW,
              height: boxH,
              depth: boxThickness,
              position: [
                offsetXmm + boxInnerW / 2 - wingW / 2,
                boxCy,
                boxCenterZ - boxDepth / 2 + boxThickness / 2,
              ],
              rotation: [0, 0, 0],
              edgeBanding: drawerBackTopEdge08,
              drawerSlideType: sinkSlideType,
              drawerNominalLengthMm: nominalSlideLen,
              hardwareTag: 'drawer_box',
              groupId,
            },
            // U-channel inner collar walls enclosing the siphon recess
            {
              id: uid(`sink_drw_u_l_${i + 1}`),
              name: `${cfg.name} — Ścianka wycięcia U (lewa)`,
              kind: 'panel',
              materialId: resolvedSinkWoodMat,
              width: boxThickness,
              height: boxH,
              depth: uCutD,
              position: [
                offsetXmm - uCutW / 2 - boxThickness / 2,
                boxCy,
                boxCenterZ - boxDepth / 2 + uCutD / 2,
              ],
              rotation: [0, 0, 0],
              edgeBanding: drawerSideTopEdge08,
              hardwareTag: 'drawer_box',
              groupId,
            },
            {
              id: uid(`sink_drw_u_r_${i + 1}`),
              name: `${cfg.name} — Ścianka wycięcia U (prawa)`,
              kind: 'panel',
              materialId: resolvedSinkWoodMat,
              width: boxThickness,
              height: boxH,
              depth: uCutD,
              position: [
                offsetXmm + uCutW / 2 + boxThickness / 2,
                boxCy,
                boxCenterZ - boxDepth / 2 + uCutD / 2,
              ],
              rotation: [0, 0, 0],
              edgeBanding: drawerSideTopEdge08,
              hardwareTag: 'drawer_box',
              groupId,
            },
            {
              id: uid(`sink_drw_u_f_${i + 1}`),
              name: `${cfg.name} — Przegroda przednia syfonu U`,
              kind: 'panel',
              materialId: resolvedSinkWoodMat,
              width: uCutW + boxThickness * 2,
              height: boxH,
              depth: boxThickness,
              position: [
                offsetXmm,
                boxCy,
                boxCenterZ - boxDepth / 2 + uCutD + boxThickness / 2,
              ],
              rotation: [0, 0, 0],
              edgeBanding: drawerBackTopEdge08,
              hardwareTag: 'drawer_box',
              groupId,
            },
            // Drawer bottom panel with U-shaped open-edge cutout for CNC nesting!
            {
              id: uid(`sink_drw_btm_${i + 1}`),
              name: `${cfg.name} — Dno szuflady z wycięciem U pod syfon`,
              kind: 'panel',
              materialId: resolvedSinkWoodMat,
              width: boxInnerW,
              height: 16,
              depth: boxDepth - boxThickness,
              position: [offsetXmm, Math.round(boxCy - boxH / 2 + 8), boxCenterZ],
              rotation: [0, 0, 0],
              cutouts: [
                {
                  id: uid(`sink_u_cut_${i + 1}`),
                  shape: 'rect',
                  xMm: 0,
                  yMm: -Math.round((boxDepth - boxThickness) / 2 - uCutD / 2),
                  widthMm: uCutW,
                  heightMm: uCutD,
                  openEdge: 'bottom',
                  label: 'Wycięcie U pod syfon',
                },
              ],
              hardwareTag: 'drawer_box',
              groupId,
            }
          );
        } else {
          // Standard full bottom drawer under sink (for waste bins)
          parts.push(
            {
              id: uid(`sink_drw_bk_${i + 1}`),
              name: `${cfg.name} — Szuflada ${i + 1} (tył)`,
              kind: 'panel',
              materialId: resolvedSinkWoodMat,
              width: boxInnerW,
              height: boxH,
              depth: boxThickness,
              position: [offsetXmm, boxCy, boxCenterZ - boxDepth / 2 + boxThickness / 2],
              rotation: [0, 0, 0],
              edgeBanding: drawerBackTopEdge08,
              drawerSlideType: sinkSlideType,
              drawerNominalLengthMm: nominalSlideLen,
              hardwareTag: 'drawer_box',
              groupId,
            },
            {
              id: uid(`sink_drw_btm_${i + 1}`),
              name: `${cfg.name} — Szuflada ${i + 1} (dno 16 mm pod kosze)`,
              kind: 'panel',
              materialId: resolvedSinkWoodMat,
              width: boxInnerW,
              height: 16,
              depth: boxDepth - boxThickness,
              position: [offsetXmm, Math.round(boxCy - boxH / 2 + 8), boxCenterZ],
              rotation: [0, 0, 0],
              hardwareTag: 'drawer_box',
              groupId,
            }
          );
        }
      }
    } else if (W <= 550) {
      parts.push({
        id: uid('sink_door'),
        name: `${cfg.name} — Front pod zlew`,
        kind: 'door',
        materialId: cfg.frontMaterialId,
        surfaceFinish: cfg.frontFinish,
        width: W - gap,
        height: doorH,
        depth: t,
        position: [offsetXmm, bodyCenterY, doorZ],
        rotation: [0, 0, 0],
        grainRotated: doorH > W - gap,
        handleSide: useTopPull ? 'top' : 'right',
        handleStyle,
        handlePitchMm: resolvedHandlePitch,
        handleOrientation: 'vertical',
        hingeSide: 'left',
        hingeCount: 2,
        edgeBanding: allEdge08Sink,
        hardwareTag: 'door_overlay',
        groupId,
      });
    } else {
      const [doorWL, doorWR] = distributeIntegerSpan(W - gap * 2, 2);
      const leftCx = offsetXmm - W / 2 + gap / 2 + doorWL / 2;
      const rightCx = offsetXmm + W / 2 - gap / 2 - doorWR / 2;
      parts.push(
        {
          id: uid('sink_door_l'),
          name: `${cfg.name} — Front lewy`,
          kind: 'door',
          materialId: cfg.frontMaterialId,
          surfaceFinish: cfg.frontFinish,
          width: doorWL,
          height: doorH,
          depth: t,
          position: [Math.round(leftCx * 10) / 10, bodyCenterY, doorZ],
          rotation: [0, 0, 0],
          grainRotated: doorH > doorWL,
          handleSide: useTopPull ? 'top' : 'right',
          handleStyle,
          handlePitchMm: resolvedHandlePitch,
          handleOrientation: 'vertical',
          hingeSide: 'left',
          hingeCount: 2,
          edgeBanding: allEdge08Sink,
          hardwareTag: 'door_overlay',
          groupId,
        },
        {
          id: uid('sink_door_r'),
          name: `${cfg.name} — Front prawy`,
          kind: 'door',
          materialId: cfg.frontMaterialId,
          surfaceFinish: cfg.frontFinish,
          width: doorWR,
          height: doorH,
          depth: t,
          position: [Math.round(rightCx * 10) / 10, bodyCenterY, doorZ],
          rotation: [0, 0, 0],
          grainRotated: doorH > doorWR,
          handleSide: useTopPull ? 'top' : 'left',
          handleStyle,
          handlePitchMm: resolvedHandlePitch,
          handleOrientation: 'vertical',
          hingeSide: 'right',
          hingeCount: 2,
          edgeBanding: allEdge08Sink,
          hardwareTag: 'door_overlay',
          groupId,
        }
      );
    }

    // Countertop with pre-cut sink hole (>= 55 mm front & rear bridges!) + 3D Kitchen Sink
    if (cfg.addCountertop) {
      const topH = 38;
      const overhangFront = 25;
      const topDepth = D + overhangFront;
      const sinkW = Math.min(580, Math.max(420, W - 160));
      const sinkD = Math.min(460, topDepth - 125);
      const cutW = sinkW - 30;
      const cutD = sinkD - 30;
      const topY = bodyBottomY + bodyH + topH / 2;
      const topZ = offsetZmm + overhangFront / 2;

      parts.push(
        {
          id: uid('sink_countertop'),
          name: `${cfg.name} — Blat 38 mm (z wycięciem pod zlew)`,
          kind: 'countertop',
          materialId: cfg.countertopMaterialId,
          width: W + 4,
          height: topH,
          depth: topDepth,
          position: [offsetXmm, topY, topZ],
          rotation: [0, 0, 0],
          edgeBanding: { thicknessMm: 2, top: true, left: true, right: true },
          cutouts: [
            {
              id: 'auto_app_sink_init',
              shape: 'rect',
              xMm: 0,
              yMm: 0,
              widthMm: cutW,
              heightMm: cutD,
              label: 'Wycięcie pod zlewozmywak',
            },
          ],
          groupId,
        },
        {
          id: uid('sink_agd'),
          name: `${cfg.name} — Zlewozmywak z baterią`,
          kind: 'appliance',
          applianceModel: 'kitchen_sink',
          appliancePricePln: 890,
          materialId: 'steel_galv',
          width: sinkW,
          height: 210,
          depth: sinkD,
          position: [offsetXmm, Math.round(topY - 40), topZ],
          rotation: [0, 0, 0],
          groupId,
        }
      );
    }

    const sinkFasteners = cfg.autoFasteners
      ? autoDetectJointFasteners(parts, [], cfg.fastenerType)
      : [];
    return { parts, fasteners: sinkFasteners, groupId };
  }

  // Dedicated Built-In Kitchen AGD Module 3: Dishwasher Bay (450/600 mm open niche + overlay front + recessed kickplate)
  if (cfg.preset === 'dishwasher_bay') {
    const bodyBottomY = baseY + plinthH;
    const bodyCenterY = bodyBottomY + bodyH / 2;
    const allEdge08Dw = { thicknessMm: 2 as const, top: true, bottom: true, left: true, right: true };
    const frontEdge2 = { thicknessMm: 0.8 as const, top: true };
    const dwFrontW = W - gap;
    const dwFrontH = bodyH - gap;
    const doorZ = offsetZmm + D / 2 + t / 2 + 1;

    // Standalone overlay dishwasher front (opens downward in real life; mounted to dishwasher door)
    parts.push({
      id: uid('dw_front'),
      name: `${cfg.name} — Front zmywarki ${W} mm`,
      kind: 'door',
      materialId: cfg.frontMaterialId,
      surfaceFinish: cfg.frontFinish,
      width: dwFrontW,
      height: dwFrontH,
      depth: t,
      position: [offsetXmm, bodyCenterY, doorZ],
      rotation: [0, 0, 0],
      grainRotated: dwFrontH > dwFrontW,
      handleSide: 'top',
      handleStyle,
      handlePitchMm: resolvedHandlePitch,
      handleOrientation: 'horizontal',
      edgeBanding: allEdge08Dw,
      hardwareTag: 'door_overlay',
      groupId,
    });

    // Recessed kickplate plinth (cofnięty o 65 mm i obniżony o 8 mm pod zawias zmywarki!)
    if (plinthH >= 20) {
      const kickH = Math.max(40, plinthH - 8);
      parts.push({
        id: uid('dw_plinth'),
        name: `${cfg.name} — Cokół podcięty pod zmywarkę`,
        kind: 'panel',
        materialId: cfg.corpusMaterialId,
        width: W,
        height: kickH,
        depth: t,
        position: [offsetXmm, baseY + kickH / 2, offsetZmm + D / 2 - 65 - t / 2],
        rotation: [0, 0, 0],
        edgeBanding: { thicknessMm: 0.8, top: true, bottom: true },
        groupId,
      });
    }

    // End support gable panel supporting the countertop next to the open dishwasher bay
    parts.push({
      id: uid('dw_gable'),
      name: `${cfg.name} — Bok końcowy podpierający blat`,
      kind: 'panel',
      materialId: cfg.frontMaterialId,
      surfaceFinish: cfg.frontFinish,
      width: t,
      height: H,
      depth: D,
      position: [offsetXmm + W / 2 + t / 2, baseY + H / 2, offsetZmm],
      rotation: [0, 0, 0],
      grainRotated: true,
      edgeBanding: frontEdge2,
      groupId,
    });

    if (cfg.addCountertop) {
      const topH = 38;
      const overhangFront = 25;
      parts.push({
        id: uid('dw_countertop'),
        name: `${cfg.name} — Blat 38 mm nad zmywarką`,
        kind: 'countertop',
        materialId: cfg.countertopMaterialId,
        width: W + t + 4,
        height: topH,
        depth: D + overhangFront,
        position: [
          offsetXmm + t / 2,
          bodyBottomY + bodyH + topH / 2,
          offsetZmm + overhangFront / 2,
        ],
        rotation: [0, 0, 0],
        edgeBanding: { thicknessMm: 2, top: true, left: true, right: true },
        groupId,
      });
    }

    const dwFasteners = cfg.autoFasteners
      ? autoDetectJointFasteners(parts, [], cfg.fastenerType)
      : [];
    return { parts, fasteners: dwFasteners, groupId };
  }

  // ==================== DEDICATED BUILT-IN FRIDGE TOWER (2100 mm + COOLING CHIMNEY) ====================
  if (cfg.preset === 'fridge_tower') {
    const bodyBottomY = baseY + plinthH;
    const bodyCenterY = bodyBottomY + bodyH / 2;
    const frontEdge2mm = { thicknessMm: 0.8 as const, top: true };
    const allEdge08 = {
      thicknessMm: 2 as const,
      top: true,
      bottom: true,
      left: true,
      right: true,
    };
    // Built-in fridge needs 60 mm rear ventilation chimney behind bottom deck and upper shelf
    const chimneyMm = 60;
    const ventDeckDepth = Math.max(260, D - chimneyMm);
    const ventDeckZ = offsetZmm + chimneyMm / 2;
    const fridgeBayH = Math.min(Math.max(1500, bodyH - 320), 1780);
    const topShelfY = bodyBottomY + t + fridgeBayH + t / 2;
    const hasTopCompartment = bodyH - (fridgeBayH + t * 2) >= 140;

    // 1. Full-height left & right sides
    parts.push({
      id: uid('fr_side_l'),
      name: `${cfg.name} — Bok lewy`,
      kind: 'panel',
      materialId: cfg.corpusMaterialId,
      width: t,
      height: bodyH,
      depth: D,
      position: [offsetXmm - W / 2 + t / 2, bodyCenterY, offsetZmm],
      rotation: [0, 0, 0],
      grainRotated: true,
      edgeBanding: frontEdge2mm,
      groupId,
    });
    parts.push({
      id: uid('fr_side_r'),
      name: `${cfg.name} — Bok prawy`,
      kind: 'panel',
      materialId: cfg.corpusMaterialId,
      width: t,
      height: bodyH,
      depth: D,
      position: [offsetXmm + W / 2 - t / 2, bodyCenterY, offsetZmm],
      rotation: [0, 0, 0],
      grainRotated: true,
      edgeBanding: frontEdge2mm,
      groupId,
    });

    // 2. Ventilated bottom deck (recessed 60 mm from back for airflow intake)
    parts.push({
      id: uid('fr_bot'),
      name: `${cfg.name} — Wieniec dolny wentylowany`,
      kind: 'panel',
      materialId: cfg.corpusMaterialId,
      width: innerW,
      height: t,
      depth: ventDeckDepth,
      position: [offsetXmm, bodyBottomY + t / 2, ventDeckZ],
      rotation: [0, 0, 0],
      edgeBanding: frontEdge2mm,
      groupId,
    });

    // 3. Top deck (also recessed 50 mm at back for warm air exhaust)
    parts.push({
      id: uid('fr_top'),
      name: `${cfg.name} — Wieniec górny (wywiew)`,
      kind: 'panel',
      materialId: cfg.corpusMaterialId,
      width: innerW,
      height: t,
      depth: Math.max(260, D - 50),
      position: [offsetXmm, bodyBottomY + bodyH - t / 2, offsetZmm + 25],
      rotation: [0, 0, 0],
      edgeBanding: frontEdge2mm,
      groupId,
    });

    // 4. Separator deck above fridge cavity
    if (hasTopCompartment) {
      parts.push({
        id: uid('fr_sep'),
        name: `${cfg.name} — Wieniec nad lodówką`,
        kind: 'panel',
        materialId: cfg.corpusMaterialId,
        width: innerW,
        height: t,
        depth: ventDeckDepth,
        position: [offsetXmm, topShelfY, ventDeckZ],
        rotation: [0, 0, 0],
        edgeBanding: frontEdge2mm,
        groupId,
      });
    }

    // 5. Rear stabilizing rail behind fridge cavity (leaves full cooling chimney open)
    parts.push({
      id: uid('fr_brace'),
      name: `${cfg.name} — Listwa wzmacniająca tylna`,
      kind: 'panel',
      materialId: cfg.corpusMaterialId,
      width: innerW,
      height: 110,
      depth: t,
      position: [offsetXmm, bodyBottomY + Math.round(bodyH * 0.45), offsetZmm - D / 2 + t / 2],
      rotation: [0, 0, 0],
      groupId,
    });

    // 6. Recessed plinth with ventilation gap & 3D catalog vent grille
    if (plinthH > 0) {
      const plinthSetback = 50;
      const ventW = Math.min(420, Math.max(180, W - 160));
      const ventH = Math.min(54, Math.max(24, plinthH - 34));
      parts.push({
        id: uid('fr_plinth'),
        name: `${cfg.name} — Cokół wentylowany`,
        kind: 'panel',
        materialId: cfg.frontMaterialId,
        width: W - 4,
        height: Math.max(30, plinthH - 2),
        depth: t,
        position: [offsetXmm, baseY + plinthH / 2, offsetZmm + D / 2 - plinthSetback],
        rotation: [0, 0, 0],
        edgeBanding: frontEdge2mm,
        cutouts: [
          {
            id: uid('vent_grille'),
            shape: 'rect',
            xMm: 0,
            yMm: 0,
            widthMm: ventW,
            heightMm: ventH,
            label: 'Kratka wentylacyjna lodówki',
          },
        ],
        groupId,
      });
      if (plinthH >= 60) {
        parts.push({
          id: uid('fr_vent_grille_part'),
          name: `${cfg.name} — Kratka wentylacyjna cokołu ${ventW}×${ventH}`,
          kind: 'profile',
          materialId: 'steel_black',
          hardwareTag: 'vent_grille',
          width: ventW + 10,
          height: ventH + 8,
          depth: 8,
          position: [offsetXmm, baseY + plinthH / 2, offsetZmm + D / 2 - plinthSetback + t / 2 + 2],
          rotation: [0, 0, 0],
          groupId,
        });
      }
    }

    // 7. Split refrigerator fronts (Lower freezer door + Upper fridge door + Top storage door)
    const doorZ = offsetZmm + D / 2 + t / 2 + 2;
    const frontW = W - gap;
    const hingeSide: 'left' | 'right' = cfg.doorMode === 'single_right' ? 'right' : 'left';
    const handleSide: 'left' | 'right' = hingeSide === 'left' ? 'right' : 'left';
    const freezerH = Math.min(720, Math.round(fridgeBayH * 0.4));
    const upperFridgeH = Math.max(400, fridgeBayH - freezerH - gap);

    parts.push({
      id: uid('fr_door_freezer'),
      name: `${cfg.name} — Front zamrażarki`,
      kind: 'door',
      materialId: cfg.frontMaterialId,
      surfaceFinish: cfg.frontFinish,
      width: frontW,
      height: freezerH,
      depth: t,
      position: [offsetXmm, bodyBottomY + freezerH / 2 + gap / 2, doorZ],
      rotation: [0, 0, 0],
      grainRotated: true,
      handleSide,
      handleStyle,
      handlePitchMm: resolvedHandlePitch,
      handleOrientation: 'vertical',
      hingeSide,
      hingeCount: 2,
      edgeBanding: allEdge08,
      hardwareTag: 'door_overlay',
      groupId,
    });

    parts.push({
      id: uid('fr_door_main'),
      name: `${cfg.name} — Front chłodziarki`,
      kind: 'door',
      materialId: cfg.frontMaterialId,
      surfaceFinish: cfg.frontFinish,
      width: frontW,
      height: upperFridgeH,
      depth: t,
      position: [offsetXmm, bodyBottomY + freezerH + gap + upperFridgeH / 2, doorZ],
      rotation: [0, 0, 0],
      grainRotated: true,
      handleSide,
      handleStyle,
      handlePitchMm: resolvedHandlePitch,
      handleOrientation: 'vertical',
      hingeSide,
      hingeCount: upperFridgeH >= 1000 ? 3 : 2,
      edgeBanding: allEdge08,
      hardwareTag: 'door_overlay',
      groupId,
    });

    if (hasTopCompartment) {
      const topDoorBottom = bodyBottomY + fridgeBayH + gap * 1.5;
      const topDoorH = Math.max(120, bodyBottomY + bodyH - topDoorBottom - gap / 2);
      parts.push({
        id: uid('fr_door_top'),
        name: `${cfg.name} — Front szafki górnej`,
        kind: 'door',
        materialId: cfg.frontMaterialId,
        surfaceFinish: cfg.frontFinish,
        width: frontW,
        height: topDoorH,
        depth: t,
        position: [offsetXmm, topDoorBottom + topDoorH / 2, doorZ],
        rotation: [0, 0, 0],
        handleSide: 'none',
        handleStyle: 'tip_on',
        hingeSide: 'top',
        hingeCount: 2,
        edgeBanding: allEdge08,
        hardwareTag: 'flap_door',
        groupId,
      });
    }

    const frFasteners = cfg.autoFasteners
      ? autoDetectJointFasteners(parts, [], cfg.fastenerType)
      : [];
    return { parts, fasteners: frFasteners, groupId };
  }

  const bodyBottomY = baseY + plinthH;
  const bodyCenterY = bodyBottomY + bodyH / 2;

  const backGroove =
    cfg.backType === 'hdf_grooved'
      ? { enabled: true, edge: 'back' as const, insetMm: 16, widthMm: 4, depthMm: 8 }
      : undefined;
  const bottomLedGroove = cfg.addLedGroove
    ? { enabled: true, edge: 'front' as const, insetMm: 45, widthMm: 10, depthMm: 8 }
    : undefined;

  // Polish workshop ABS standard: corpus & shelves 0.8 mm front edge, doors & drawer fronts 2.0 mm on 4 sides
  const frontEdge2mm = { thicknessMm: 0.8 as const, top: true };
  const allEdge08 = {
    thicknessMm: 2 as const,
    top: true,
    bottom: true,
    left: true,
    right: true,
  };

  // Sliding wardrobe reserves 90 mm at the front for double aluminum tracks + overlapping doors
  const trackRecessMm = isSliding ? 90 : 0;

  // Real recessed Gola L-profile channel under countertop on lower base cabinets
  const isWallMountedCab =
    cfg.preset === 'wall_cabinet' || cfg.preset === 'wall_corner_l' || baseY >= 900;
  // Internal drawers behind hinged doors: tall_pantry (Space Tower) or any non-hybrid cabinet combining doors + drawers
  const hasInternalDrawersBehindDoors =
    effectiveDrawerCount > 0 &&
    !isSliding &&
    !isCorner &&
    (cfg.doorMode === 'single_left' || cfg.doorMode === 'single_right' || cfg.doorMode === 'double') &&
    (cfg.preset === 'tall_pantry' || !isHybridCabinet);
  const useGolaTopProfile =
    handleStyle === 'gola_j' &&
    !isSliding &&
    !isWallMountedCab &&
    !isHybridCabinet &&
    !hasInternalDrawersBehindDoors &&
    cfg.frontType === 'overlay' &&
    bodyH <= 1050 &&
    (effectiveDrawerCount > 0 || cfg.doorMode !== 'none');
  const golaTopDropMm = useGolaTopProfile ? 30 : 0;

  // Corpus joinery assembly: bottom_through (dno pod bokami — standard kuchenny na nóżkach), decks_through, or sides_through
  const corpusConstruction =
    cfg.corpusConstruction ??
    (cfg.plinthStyle === 'kitchen_legs' ||
    cfg.preset === 'base_kitchen' ||
    cfg.preset === 'kitchen_island'
      ? 'bottom_through'
      : 'sides_through');
  const isBottomThrough =
    corpusConstruction === 'bottom_through' || corpusConstruction === 'decks_through';
  const isTopThrough = corpusConstruction === 'decks_through' && (topType !== 'stretchers' || isSliding);
  const sideBottomY = isBottomThrough ? bodyBottomY + t : bodyBottomY;
  const sideTopY = isTopThrough ? bodyBottomY + bodyH - topDeckT : bodyBottomY + bodyH;
  const sideH = Math.max(120, sideTopY - sideBottomY);
  const sideCenterY = sideBottomY + sideH / 2;
  const bottomDeckW = isBottomThrough ? W : innerW;
  const topDeckW = isTopThrough ? W : innerW;

  const golaNotchCutouts = useGolaTopProfile
    ? [
        {
          id: uid('gola_notch'),
          shape: 'rect' as const,
          xMm: Math.round(D / 2 - 13),
          yMm: Math.round(sideH / 2 - 16),
          widthMm: 26,
          heightMm: 32,
          openEdge: 'top' as const,
          label: 'Podcięcie CNC pod profil Gola L (26×32 mm)',
        },
      ]
    : undefined;

  // 1. Left & Right side walls (respecting corpusConstruction, with optional Gola L/C notches)
  const leftSidePart: FurniturePart = {
    id: uid('cab_side_l'),
    name: `${cfg.name} — Bok lewy`,
    kind: 'panel',
    materialId: cfg.corpusMaterialId,
    width: t,
    height: sideH,
    depth: D,
    position: [offsetXmm - W / 2 + t / 2, sideCenterY, offsetZmm],
    rotation: [0, 0, 0],
    grainRotated: true,
    edgeBanding: frontEdge2mm,
    dadoGroove: backGroove,
    cutouts: golaNotchCutouts ? golaNotchCutouts.map((c) => ({ ...c, id: uid('gola_notch_l') })) : undefined,
    system32ShelfHoles: Boolean(cfg.system32Holes),
    groupId,
  };
  const rightSidePart: FurniturePart = {
    id: uid('cab_side_r'),
    name: `${cfg.name} — Bok prawy`,
    kind: 'panel',
    materialId: cfg.corpusMaterialId,
    width: t,
    height: sideH,
    depth: D,
    position: [offsetXmm + W / 2 - t / 2, sideCenterY, offsetZmm],
    rotation: [0, 0, 0],
    grainRotated: true,
    edgeBanding: frontEdge2mm,
    dadoGroove: backGroove,
    cutouts: golaNotchCutouts ? golaNotchCutouts.map((c) => ({ ...c, id: uid('gola_notch_r') })) : undefined,
    system32ShelfHoles: Boolean(cfg.system32Holes),
    groupId,
  };
  parts.push(leftSidePart, rightSidePart);

  // Recessed aluminum Gola L-profile bar (catalog hardware — excluded from sheet/steel stock nesting)
  if (useGolaTopProfile) {
    parts.push({
      id: uid('cab_gola_top'),
      name: `${cfg.name} — Profil aluminiowy Gola L (górny)`,
      kind: 'profile',
      materialId: 'steel_galv',
      width: W,
      height: 28,
      depth: 22,
      position: [offsetXmm, bodyBottomY + bodyH - 14, offsetZmm + D / 2 - 12],
      rotation: [0, 0, 0],
      hardwareTag: 'gola_profile',
      groupId,
    });
  }

  // 2. Bottom deck + Top deck (or 2 kitchen upper stretchers / trawersy)
  parts.push({
    id: uid('cab_bottom'),
    name: `${cfg.name} — Wieniec dolny`,
    kind: 'panel',
    materialId: cfg.corpusMaterialId,
    width: bottomDeckW,
    height: t,
    depth: D,
    position: [offsetXmm, bodyBottomY + t / 2, offsetZmm],
    rotation: [0, 0, 0],
    edgeBanding: isBottomThrough
      ? { thicknessMm: 0.8, top: true, left: true, right: true }
      : frontEdge2mm,
    dadoGroove: backGroove,
    ledGroove: bottomLedGroove,
    groupId,
  });

  if (topType === 'stretchers' && !isSliding) {
    const stretcherDepth = Math.min(100, Math.max(70, Math.round(D * 0.2)));
    const topY = bodyBottomY + bodyH - t / 2;
    const golaStretcherSetback = useGolaTopProfile ? 26 : 0;
    parts.push({
      id: uid('cab_stretcher_f'),
      name: `${cfg.name} — Trawers górny przedni`,
      kind: 'panel',
      materialId: cfg.corpusMaterialId,
      width: innerW,
      height: t,
      depth: stretcherDepth,
      position: [offsetXmm, topY, offsetZmm + D / 2 - stretcherDepth / 2 - golaStretcherSetback],
      rotation: [0, 0, 0],
      edgeBanding: frontEdge2mm,
      groupId,
    });
    parts.push({
      id: uid('cab_stretcher_b'),
      name: `${cfg.name} — Trawers górny tylny`,
      kind: 'panel',
      materialId: cfg.corpusMaterialId,
      width: innerW,
      height: t,
      depth: stretcherDepth,
      position: [offsetXmm, topY, offsetZmm - D / 2 + stretcherDepth / 2],
      rotation: [0, 0, 0],
      dadoGroove: backGroove,
      groupId,
    });
  } else {
    parts.push({
      id: uid('cab_top'),
      name: `${cfg.name} — Wieniec górny`,
      kind: 'panel',
      materialId: cfg.corpusMaterialId,
      width: topDeckW,
      height: topDeckT,
      depth: D,
      position: [offsetXmm, bodyBottomY + bodyH - topDeckT / 2, offsetZmm],
      rotation: [0, 0, 0],
      edgeBanding: isTopThrough
        ? { thicknessMm: 0.8, top: true, left: true, right: true }
        : frontEdge2mm,
      dadoGroove: backGroove,
      groupId,
    });
  }

  // 3. Back panel (Dedicated 3 mm white HDF — hdf_white — in dado groove OR nailed behind)
  // Automatically splits across vertical dividers (H-profile join) when a single HDF panel would exceed a 2800×2070 mm sheet
  const backInsetForInterior = cfg.backType === 'hdf_grooved' ? 20 : 0;
  const dividersForBack = rawDividersCount;
  if (cfg.backType === 'hdf_grooved' || cfg.backType === 'hdf_nailed') {
    const isGrooved = cfg.backType === 'hdf_grooved';
    const totalHdfW = isGrooved ? Math.min(W - 4, innerW + 12) : W - 4;
    const totalHdfH = isGrooved ? Math.min(bodyH - 4, innerH + 12) : bodyH - 4;
    const hdfCenterY = isGrooved ? Math.round(bodyBottomY + t + innerH / 2) : bodyCenterY;
    const hdfZ = isGrooved ? offsetZmm - D / 2 + 16 : offsetZmm - D / 2 - 1.5;
    const splitBays =
      dividersForBack > 0 && (totalHdfW > 1800 || Math.min(totalHdfW, totalHdfH) > 2020)
        ? dividersForBack + 1
        : 1;

    const makeWallHangerCutout = (panelW: number, panelH: number, side: 'left' | 'right') => ({
      id: uid(`hdf_hanger_${side}`),
      shape: 'rect' as const,
      xMm: Math.round((side === 'left' ? -1 : 1) * (panelW / 2 - 16)),
      yMm: Math.round(panelH / 2 - 24),
      widthMm: 32,
      heightMm: 48,
      openEdge: 'top' as const,
      label: 'Wycięcie HDF pod zawieszkę Camar/Libra (32×48 mm)',
    });

    if (splitBays === 1) {
      const hangerCutouts = isWallMountedCab
        ? [
            makeWallHangerCutout(totalHdfW, totalHdfH, 'left'),
            makeWallHangerCutout(totalHdfW, totalHdfH, 'right'),
          ]
        : undefined;
      parts.push({
        id: uid('cab_back'),
        name: isGrooved ? `${cfg.name} — Plecy HDF 3mm (w nut)` : `${cfg.name} — Plecy HDF 3mm`,
        kind: 'panel',
        materialId: 'hdf_white',
        width: totalHdfW,
        height: totalHdfH,
        depth: 3,
        position: [offsetXmm, hdfCenterY, hdfZ],
        rotation: [0, 0, 0],
        cutouts: hangerCutouts,
        groupId,
      });
    } else {
      const hProfileGap = 2;
      const segW = Math.floor((totalHdfW - (splitBays - 1) * hProfileGap) / splitBays);
      const startLeftX = offsetXmm - (segW * splitBays + (splitBays - 1) * hProfileGap) / 2;
      for (let b = 0; b < splitBays; b++) {
        const segCx = Math.round(startLeftX + b * (segW + hProfileGap) + segW / 2);
        const segCutouts =
          isWallMountedCab && (b === 0 || b === splitBays - 1)
            ? [
                ...(b === 0 ? [makeWallHangerCutout(segW, totalHdfH, 'left')] : []),
                ...(b === splitBays - 1 ? [makeWallHangerCutout(segW, totalHdfH, 'right')] : []),
              ]
            : undefined;
        parts.push({
          id: uid(`cab_back_${b + 1}`),
          name: isGrooved
            ? `${cfg.name} — Plecy HDF 3mm cz. ${b + 1} (w nut)`
            : `${cfg.name} — Plecy HDF 3mm cz. ${b + 1}`,
          kind: 'panel',
          materialId: 'hdf_white',
          width: segW,
          height: totalHdfH,
          depth: 3,
          position: [segCx, hdfCenterY, hdfZ],
          rotation: [0, 0, 0],
          cutouts: segCutouts,
          groupId,
        });
        // Emit H-profile PVC/ALU connector strip between adjacent HDF back panels
        if (b < splitBays - 1) {
          const joinX = Math.round(startLeftX + (b + 1) * segW + b * hProfileGap + hProfileGap / 2);
          parts.push({
            id: uid(`cab_hdf_h_profile_${b + 1}`),
            name: `${cfg.name} — Listwa łącząca H do pleców HDF`,
            kind: 'profile',
            materialId: 'hdf_white',
            width: 14,
            height: totalHdfH,
            depth: 6,
            position: [joinX, hdfCenterY, hdfZ],
            rotation: [0, 0, 0],
            hardwareTag: 'h_profile_hdf',
            groupId,
          });
        }
      }
    }
  }

  // 3b. Wall cabinet mounting hanger brackets (Zawieszki Camar / Libra + wycięcie w HDF)
  if (isWallMountedCab) {
    const hangerY = bodyBottomY + bodyH - t - 28;
    const hangerZ = offsetZmm - D / 2 + (cfg.backType === 'hdf_grooved' ? 28 : 16);
    parts.push({
      id: uid('cab_hanger_l'),
      name: `${cfg.name} — Zawieszka meblowa L (Camar/Libra)`,
      kind: 'profile',
      materialId: 'steel_galv',
      width: 18,
      height: 44,
      depth: 38,
      position: [offsetXmm - W / 2 + t + 9, hangerY, hangerZ],
      rotation: [0, 0, 0],
      hardwareTag: 'wall_hanger',
      groupId,
    });
    parts.push({
      id: uid('cab_hanger_r'),
      name: `${cfg.name} — Zawieszka meblowa P (Camar/Libra)`,
      kind: 'profile',
      materialId: 'steel_galv',
      width: 18,
      height: 44,
      depth: 38,
      position: [offsetXmm + W / 2 - t - 9, hangerY, hangerZ],
      rotation: [0, 0, 0],
      hardwareTag: 'wall_hanger',
      groupId,
    });
  }

  // 4. Plinth board, adjustable kitchen H100/H150 legs + clip-on plinth, or steel legs
  if (plinthH >= 20 && cfg.plinthStyle === 'plinth_board') {
    parts.push({
      id: uid('cab_plinth_f'),
      name: `${cfg.name} — Cokół przedni`,
      kind: 'panel',
      materialId: cfg.corpusMaterialId,
      width: innerW,
      height: plinthH,
      depth: t,
      position: [offsetXmm, baseY + plinthH / 2, offsetZmm + D / 2 - 40 - t / 2],
      rotation: [0, 0, 0],
      edgeBanding: { thicknessMm: 0.8, top: true, bottom: true },
      groupId,
    });
    parts.push({
      id: uid('cab_plinth_b'),
      name: `${cfg.name} — Cokół tylny`,
      kind: 'panel',
      materialId: cfg.corpusMaterialId,
      width: innerW,
      height: plinthH,
      depth: t,
      position: [offsetXmm, baseY + plinthH / 2, offsetZmm - D / 2 + 40 + t / 2],
      rotation: [0, 0, 0],
      groupId,
    });
  } else if (plinthH >= 20 && cfg.plinthStyle === 'kitchen_legs') {
    const legSize = 32;
    const insetX = Math.min(68, W * 0.14);
    const insetFrontZ = Math.min(82, D * 0.18);
    const insetBackZ = Math.min(65, D * 0.15);
    const legCoords: [string, number, number][] = [
      [`Nóżka regulowana kuchenna H${plinthH} PL`, -W / 2 + insetX, D / 2 - insetFrontZ],
      [`Nóżka regulowana kuchenna H${plinthH} PP`, W / 2 - insetX, D / 2 - insetFrontZ],
      [`Nóżka regulowana kuchenna H${plinthH} TL`, -W / 2 + insetX, -D / 2 + insetBackZ],
      [`Nóżka regulowana kuchenna H${plinthH} TP`, W / 2 - insetX, -D / 2 + insetBackZ],
    ];
    if (W >= 950) {
      legCoords.push(
        [`Nóżka regulowana kuchenna H${plinthH} ŚP`, 0, D / 2 - insetFrontZ],
        [`Nóżka regulowana kuchenna H${plinthH} ŚT`, 0, -D / 2 + insetBackZ]
      );
    }
    for (const [label, lx, lz] of legCoords) {
      parts.push({
        id: uid('cab_kleg'),
        name: `${cfg.name} — ${label}`,
        kind: 'profile',
        materialId: 'anthracite_matte',
        width: legSize,
        height: plinthH,
        depth: legSize,
        position: [offsetXmm + lx, baseY + plinthH / 2, offsetZmm + lz],
        rotation: [0, 0, 0],
        hardwareTag: 'leg',
        groupId,
      });
    }
    // Clip-on full-width front kitchen plinth (aligns flush with adjacent cabinets for continuous plinth!)
    parts.push({
      id: uid('cab_plinth_clip'),
      name: `${cfg.name} — Cokół kuchenny na klipsy`,
      kind: 'panel',
      materialId: cfg.frontMaterialId,
      surfaceFinish: cfg.frontFinish,
      width: W,
      height: Math.max(24, plinthH - 2),
      depth: t,
      position: [offsetXmm, baseY + (plinthH - 2) / 2, offsetZmm + D / 2 - insetFrontZ + legSize / 2 + t / 2 + 2],
      rotation: [0, 0, 0],
      edgeBanding: { thicknessMm: 0.8, top: true, bottom: true },
      hardwareTag: 'plinth_clip',
      groupId,
    });
  } else if (plinthH >= 20 && cfg.plinthStyle === 'legs') {
    const legSize = 36;
    const insetX = Math.min(70, W * 0.14);
    const insetZ = Math.min(70, D * 0.16);
    const legCoords: [string, number, number][] = [
      ['Nóżka PL', -W / 2 + insetX, D / 2 - insetZ],
      ['Nóżka PP', W / 2 - insetX, D / 2 - insetZ],
      ['Nóżka TL', -W / 2 + insetX, -D / 2 + insetZ],
      ['Nóżka TP', W / 2 - insetX, -D / 2 + insetZ],
    ];
    if (W >= 1000) {
      legCoords.push(
        ['Nóżka ŚP', 0, D / 2 - insetZ],
        ['Nóżka ŚT', 0, -D / 2 + insetZ]
      );
    }
    for (const [label, lx, lz] of legCoords) {
      parts.push({
        id: uid('cab_leg'),
        name: `${cfg.name} — ${label}`,
        kind: 'profile',
        materialId: 'steel_black',
        width: legSize,
        height: plinthH,
        depth: legSize,
        position: [offsetXmm + lx, baseY + plinthH / 2, offsetZmm + lz],
        rotation: [0, 0, 0],
        hardwareTag: 'leg',
        groupId,
      });
    }
  }

  // 5. Optional Wall Filler Strips (Blenda przyścienna — L / P / Oba)
  const fillerW = Math.max(20, Math.min(140, Math.round(cfg.wallFillerWidthMm ?? 45)));
  const fillerZ = offsetZmm + D / 2 - t / 2;
  if (cfg.wallFillerSide === 'left' || cfg.wallFillerSide === 'both') {
    parts.push({
      id: uid('cab_filler_l'),
      name: `${cfg.name} — Blenda przyścienna L`,
      kind: 'panel',
      materialId: cfg.frontMaterialId,
      surfaceFinish: cfg.frontFinish,
      width: fillerW,
      height: bodyH,
      depth: t,
      position: [offsetXmm - W / 2 - fillerW / 2, bodyCenterY, fillerZ],
      rotation: [0, 0, 0],
      edgeBanding: allEdge08,
      hardwareTag: 'wall_filler',
      groupId,
    });
  }
  if (cfg.wallFillerSide === 'right' || cfg.wallFillerSide === 'both') {
    parts.push({
      id: uid('cab_filler_r'),
      name: `${cfg.name} — Blenda przyścienna P`,
      kind: 'panel',
      materialId: cfg.frontMaterialId,
      surfaceFinish: cfg.frontFinish,
      width: fillerW,
      height: bodyH,
      depth: t,
      position: [offsetXmm + W / 2 + fillerW / 2, bodyCenterY, fillerZ],
      rotation: [0, 0, 0],
      edgeBanding: allEdge08,
      hardwareTag: 'wall_filler',
      groupId,
    });
  }

  // Height of bottom drawer zone (in mm inside corpus) vs upper shelf/door zone
  let drawerInteriorZoneH = innerH;
  let upperZoneBottomY = bodyBottomY + t;
  let upperZoneInnerH = innerH;
  let separatorCenterY: number | null = null;
  // Wide hybrid wardrobes use a reinforced double-thickness separator deck so 1000+ mm spans never sag
  const separatorT = isHybridCabinet && innerW >= 950 ? Math.max(t, 36) : t;

  if (isHybridCabinet) {
    // Bottom ~38-44% reserved for drawers, separated by a full-width horizontal deck
    const rawDrwH = Math.max(
      effectiveDrawerCount * 155,
      Math.min(Math.round(innerH * 0.42), effectiveDrawerCount * 240)
    );
    drawerInteriorZoneH = Math.min(innerH - 360, rawDrwH);
    separatorCenterY = Math.round(bodyBottomY + t + drawerInteriorZoneH + separatorT / 2);
    upperZoneBottomY = separatorCenterY + separatorT / 2;
    upperZoneInnerH = bodyBottomY + bodyH - t - upperZoneBottomY;
  }

  const interiorFrontClearance = isSliding
    ? trackRecessMm + 4
    : cfg.frontType === 'inset'
      ? t + 4
      : 10;
  const interiorDepth = Math.max(120, D - backInsetForInterior - interiorFrontClearance);
  const interiorCenterZ = Math.round(
    offsetZmm - D / 2 + backInsetForInterior + interiorDepth / 2 + 2
  );

  // Add horizontal separator deck in hybrid cabinet
  if (isHybridCabinet && separatorCenterY !== null) {
    parts.push({
      id: uid('cab_sep_deck'),
      name: `${cfg.name} — Wieniec rozdzielający`,
      kind: 'panel',
      materialId: cfg.corpusMaterialId,
      width: innerW,
      height: separatorT,
      depth: interiorDepth,
      position: [offsetXmm, separatorCenterY, interiorCenterZ],
      rotation: [0, 0, 0],
      edgeBanding: frontEdge2mm,
      groupId,
    });
  }

  // 6. Vertical Dividers (0 / 1 / 2) — spanning full innerH (or upper zone in hybrid cabinets)
  const dividersCount = rawDividersCount;
  const bayCount = dividersCount + 1;
  const bayW = Math.floor((innerW - dividersCount * t) / bayCount);
  const bayCentersX: number[] = [];
  const dividerBottomY = isHybridCabinet ? upperZoneBottomY : bodyBottomY + t;
  const dividerH = isHybridCabinet ? upperZoneInnerH : innerH;

  for (let b = 0; b < bayCount; b++) {
    const leftEdge = offsetXmm - innerW / 2 + b * (bayW + t);
    bayCentersX.push(Math.round(leftEdge + bayW / 2));
    if (b < dividersCount) {
      const divX = Math.round(leftEdge + bayW + t / 2);
      parts.push({
        id: uid(`cab_div_${b + 1}`),
        name: `${cfg.name} — Przegroda pionowa ${b + 1}`,
        kind: 'panel',
        materialId: cfg.corpusMaterialId,
        width: t,
        height: Math.max(80, Math.round(dividerH)),
        depth: interiorDepth,
        position: [divX, Math.round(dividerBottomY + dividerH / 2), interiorCenterZ],
        rotation: [0, 0, 0],
        grainRotated: true,
        edgeBanding: frontEdge2mm,
        system32ShelfHoles: Boolean(cfg.system32Holes),
        groupId,
      });
    }
  }

  // 7. Internal Shelves + Optional Wardrobe Hanging Rod
  const shelvesActive = cfg.shelfCount > 0 && (effectiveDrawerCount === 0 || isHybridCabinet);
  const wantRod = Boolean(cfg.addWardrobeRod) && upperZoneInnerH >= 750 && interiorDepth >= 380;

  if (shelvesActive || wantRod) {
    // If we have 2+ bays and want a wardrobe rod: Bay 0 gets shelves, last bay gets top shelf + hanging rod!
    for (let b = 0; b < bayCount; b++) {
      const bx = bayCentersX[b];
      const isRodBay = wantRod && (bayCount === 1 || b === bayCount - 1);

      if (isRodBay) {
        // Place 1 upper hat shelf ~320mm from top + chrome oval rod 75mm underneath
        const hatShelfY = Math.round(upperZoneBottomY + upperZoneInnerH - 300);
        if (upperZoneInnerH >= 950) {
          parts.push({
            id: uid(`cab_hat_shelf_${b + 1}`),
            name: `${cfg.name} — Półka górna (nad drążkiem)`,
            kind: 'panel',
            materialId: cfg.corpusMaterialId,
            width: bayW,
            height: t,
            depth: interiorDepth,
            position: [bx, hatShelfY, interiorCenterZ],
            rotation: [0, 0, 0],
            edgeBanding: frontEdge2mm,
            groupId,
          });
        }
        const rodY = upperZoneInnerH >= 950 ? hatShelfY - t / 2 - 70 : Math.round(upperZoneBottomY + upperZoneInnerH - 95);
        parts.push({
          id: uid(`cab_rod_${b + 1}`),
          name: `${cfg.name} — Drążek na wieszaki`,
          kind: 'appliance',
          applianceModel: 'wardrobe_rod',
          appliancePricePln: 55,
          materialId: 'steel_galv',
          width: Math.max(120, bayW - 4),
          height: 32,
          depth: 32,
          position: [bx, rodY, interiorCenterZ],
          rotation: [0, 0, 0],
          groupId,
        });
      } else if (shelvesActive) {
        const slots = cfg.shelfCount + 1;
        const usableH = upperZoneInnerH - cfg.shelfCount * t;
        const clearStep = usableH / slots;
        let prevTopY = upperZoneBottomY;
        const cornerSupportX = isCorner
          ? Math.round(
              offsetXmm -
                W / 2 +
                Math.max(
                  260,
                  Math.min(W - 320, Math.round(cfg.cornerBlindWidthMm ?? Math.round(W * 0.52)))
                ) -
                27
            )
          : null;
        for (let i = 0; i < cfg.shelfCount; i++) {
          const sy = Math.round(upperZoneBottomY + clearStep * (i + 1) + t * i + t / 2);
          parts.push({
            id: uid(`cab_shelf_${b + 1}_${i + 1}`),
            name:
              bayCount > 1
                ? `${cfg.name} — Półka ${b + 1}.${i + 1}`
                : `${cfg.name} — Półka ${i + 1}`,
            kind: 'panel',
            materialId: cfg.corpusMaterialId,
            width: bayW,
            height: t,
            depth: interiorDepth,
            position: [bx, sy, interiorCenterZ],
            rotation: [0, 0, 0],
            edgeBanding: frontEdge2mm,
            groupId,
          });
          // Blind-corner cabinets >850 mm wide need a front support stile under the shelf so it doesn't sag
          if (isCorner && cornerSupportX !== null && bayW >= 800) {
            const stileH = Math.max(40, Math.round(sy - t / 2 - prevTopY));
            const stileDepth = Math.min(80, Math.max(50, Math.round(interiorDepth * 0.2)));
            parts.push({
              id: uid(`cab_corner_stile_${i + 1}`),
              name: `${cfg.name} — Słupek wsporczy półki ${i + 1}`,
              kind: 'panel',
              materialId: cfg.corpusMaterialId,
              width: t,
              height: stileH,
              depth: stileDepth,
              position: [
                cornerSupportX,
                Math.round(prevTopY + stileH / 2),
                Math.round(interiorCenterZ + interiorDepth / 2 - stileDepth / 2),
              ],
              rotation: [0, 0, 0],
              grainRotated: true,
              edgeBanding: frontEdge2mm,
              groupId,
            });
          }
          prevTopY = sy + t / 2;
        }
      }
    }
  }

  // 8. Full Multi-Part Drawers with real commercial slide Nominal Lengths (NL 250–550 mm):
  // - Blum Movento/Tandem: boxOuterW = LW − 10 mm, boxDepth = NL − 10 mm, recessed HDF +13 mm, +14 mm bottom locking clearance
  // - Blum Tandembox Antaro/Merivobox: bottomW = LW − 75 mm, backW = LW − 87 mm, bottomL = NL − 24 mm, metal sides tagged 'tandembox_side' (never nested as sheet steel!)
  // - Ball 26 mm: boxOuterW = LW − 26 mm, boxDepth = NL
  let topDrawerFrontTopY: number | null = null;
  if (effectiveDrawerCount > 0) {
    const drawerCols = !isHybridCabinet && dividersCount > 0 ? bayCount : 1;
    const rowsPerCol = Math.max(1, Math.round(effectiveDrawerCount / drawerCols));
    const isUndermount = cfg.slideType === 'undermount_blum';
    const isTandembox = cfg.slideType === 'tandembox_metabox';
    const slideClearanceTotal = isUndermount
      ? 10
      : cfg.slideType === 'ball_26mm'
        ? 26
        : 37.5 * 2; // Blum Tandembox inner steel carrier + rail space -> bottom = LW - 75 mm
    const boxThickness = isTandembox ? 14 : 16;
    const resolvedWoodDrawerMat: MaterialId =
      cfg.drawerBoxMaterial === 'birch_plywood_16'
        ? 'birch_plywood'
        : cfg.drawerBoxMaterial === 'corpus_16'
          ? cfg.corpusMaterialId
          : 'white_16_drawer';
    const boxSideMat = isTandembox ? 'steel_black' : resolvedWoodDrawerMat;
    const boxBackMat = isTandembox ? cfg.corpusMaterialId : resolvedWoodDrawerMat;
    const drawerSideTopEdge08 = { thicknessMm: 0.8 as const, right: true };
    const drawerBackTopEdge08 = { thicknessMm: 0.8 as const, top: true };

    // Middle Gola C-profile channel (30 mm gap + CNC side notches 26×56 mm) between stacked drawer rows
    const useGolaMiddleProfile =
      Boolean(cfg.golaMiddleProfile) &&
      handleStyle === 'gola_j' &&
      !isSliding &&
      !isWallMountedCab &&
      !hasInternalDrawersBehindDoors &&
      cfg.frontType === 'overlay' &&
      rowsPerCol >= 2;
    const rowGapMm = useGolaMiddleProfile ? 30 : gap;

    // Internal drawers behind hinged doors require 30 mm hinge-side spacer strip(s) to clear open 110° hinges
    const hingeSpacerMm = 30;
    const hingeSpacerLeft =
      hasInternalDrawersBehindDoors && (cfg.doorMode === 'single_left' || cfg.doorMode === 'double')
        ? hingeSpacerMm
        : 0;
    const hingeSpacerRight =
      hasInternalDrawersBehindDoors && (cfg.doorMode === 'single_right' || cfg.doorMode === 'double')
        ? hingeSpacerMm
        : 0;

    const frontZ = hasInternalDrawersBehindDoors
      ? offsetZmm + D / 2 - t / 2 - 4
      : cfg.frontType === 'overlay'
        ? offsetZmm + D / 2 + t / 2 + 1
        : offsetZmm + D / 2 - t / 2 - 1;
    // Drawer box front sits flush 1 mm behind the inner face of the drawer front
    const frontInnerFaceZ = frontZ - t / 2;
    const maxAvailDepth = Math.max(
      180,
      Math.floor(frontInnerFaceZ - 1 - (offsetZmm - D / 2 + backInsetForInterior + 14))
    );
    // Snap to real commercial nominal slide length NL (Blum/GTV/Hettich catalog lengths)
    const NOMINAL_SLIDE_LENGTHS = [250, 270, 300, 350, 400, 450, 500, 550];
    const nominalSlideLengthMm =
      [...NOMINAL_SLIDE_LENGTHS].reverse().find((nl) => nl + 6 <= maxAvailDepth) ??
      Math.max(150, Math.min(250, maxAvailDepth));
    const boxDepth = isUndermount
      ? Math.max(140, nominalSlideLengthMm - 10)
      : Math.min(nominalSlideLengthMm, maxAvailDepth);
    const boxCenterZ = Math.round((frontInnerFaceZ - 1 - boxDepth / 2) * 10) / 10;

    const drawerZoneExternalH = hasInternalDrawersBehindDoors
      ? (isHybridCabinet ? drawerInteriorZoneH : innerH) - gap * 2
      : isHybridCabinet
        ? cfg.frontType === 'overlay'
          ? drawerInteriorZoneH + t + separatorT / 2 - gap
          : drawerInteriorZoneH - gap
        : cfg.frontType === 'overlay'
          ? bodyH - golaTopDropMm - gap
          : innerH - gap;
    const totalDrawerFrontSpanH = Math.max(
      70 * rowsPerCol,
      Math.round(drawerZoneExternalH - (rowsPerCol - 1) * rowGapMm)
    );
    const rowFrontHeights = computeDrawerRowHeights(
      totalDrawerFrontSpanH,
      rowsPerCol,
      cfg.drawerStackPattern ?? 'equal'
    );
    const drawerZoneCeilingY =
      isHybridCabinet && separatorCenterY !== null
        ? separatorCenterY - separatorT / 2
        : bodyBottomY + bodyH - topDeckT - (useGolaTopProfile ? 14 : 0);
    const drawerZoneFloorY = bodyBottomY + t;

    // Emit 30 mm hinge-side spacer strip(s) when internal drawers sit behind hinged doors
    if (hingeSpacerLeft > 0 || hingeSpacerRight > 0) {
      const spacerH = Math.max(120, Math.round(drawerZoneCeilingY - drawerZoneFloorY));
      const spacerCy = Math.round(drawerZoneFloorY + spacerH / 2);
      const spacerDepth = Math.min(interiorDepth, boxDepth + 20);
      const spacerZ = Math.round(frontInnerFaceZ - spacerDepth / 2);
      if (hingeSpacerLeft > 0) {
        parts.push({
          id: uid('cab_hinge_spacer_l'),
          name: `${cfg.name} — Listwa dystansowa pod zawias 30 mm (L)`,
          kind: 'panel',
          materialId: cfg.corpusMaterialId,
          width: hingeSpacerLeft,
          height: spacerH,
          depth: spacerDepth,
          position: [offsetXmm - innerW / 2 + hingeSpacerLeft / 2, spacerCy, spacerZ],
          rotation: [0, 0, 0],
          grainRotated: true,
          edgeBanding: frontEdge2mm,
          groupId,
        });
      }
      if (hingeSpacerRight > 0) {
        parts.push({
          id: uid('cab_hinge_spacer_r'),
          name: `${cfg.name} — Listwa dystansowa pod zawias 30 mm (P)`,
          kind: 'panel',
          materialId: cfg.corpusMaterialId,
          width: hingeSpacerRight,
          height: spacerH,
          depth: spacerDepth,
          position: [offsetXmm + innerW / 2 - hingeSpacerRight / 2, spacerCy, spacerZ],
          rotation: [0, 0, 0],
          grainRotated: true,
          edgeBanding: frontEdge2mm,
          groupId,
        });
      }
    }

    const undermountGroove = isUndermount
      ? { enabled: true, edge: 'bottom' as const, insetMm: 13, widthMm: 4, depthMm: 7 }
      : undefined;

    const overlayColWidths =
      drawerCols > 1 && cfg.frontType === 'overlay' && !hasInternalDrawersBehindDoors
        ? distributeIntegerSpan(W - drawerCols * gap, drawerCols)
        : null;

    const emittedMidGolaRows = new Set<number>();
    let drawerIdx = 0;
    let colCursorX = offsetXmm - W / 2 + gap / 2;
    for (let col = 0; col < drawerCols; col++) {
      const colSpacerLeft = col === 0 ? hingeSpacerLeft : 0;
      const colSpacerRight = col === drawerCols - 1 ? hingeSpacerRight : 0;
      const rawBayCenterX = drawerCols > 1 ? bayCentersX[col] : offsetXmm;
      const rawBayClearW = drawerCols > 1 ? bayW : innerW;
      const bayClearW = Math.max(140, rawBayClearW - colSpacerLeft - colSpacerRight);
      const bayCenterX = Math.round((rawBayCenterX + (colSpacerLeft - colSpacerRight) / 2) * 10) / 10;
      const boxOuterW = isTandembox
        ? Math.max(100, bayClearW - 47) // Visual outer envelope of Tandembox metal walls
        : Math.max(100, bayClearW - slideClearanceTotal);
      const boxInnerW = isTandembox
        ? Math.max(60, bayClearW - 75) // Real Blum Tandembox bottom width = LW - 75 mm
        : Math.max(60, boxOuterW - 2 * boxThickness);
      const tandemBackW = Math.max(50, bayClearW - 87); // Real Blum Tandembox back width = LW - 87 mm
      // Consistent outer reveals (gap/2 on left & right outer edges, full gap between columns — exact integer distribution!)
      const frontW = hasInternalDrawersBehindDoors
        ? Math.max(120, bayClearW - 4)
        : overlayColWidths
          ? overlayColWidths[col]
          : drawerCols > 1
            ? bayW - gap * 2
            : cfg.frontType === 'overlay'
              ? W - gap
              : innerW - gap * 2;
      const frontCenterX = hasInternalDrawersBehindDoors
        ? bayCenterX
        : overlayColWidths
          ? Math.round((colCursorX + frontW / 2) * 10) / 10
          : bayCenterX;
      colCursorX += frontW + gap;

      let rowCursorY = hasInternalDrawersBehindDoors
        ? drawerZoneFloorY + gap
        : cfg.frontType === 'overlay'
          ? bodyBottomY + gap / 2
          : bodyBottomY + t + gap / 2;
      for (let i = 0; i < rowsPerCol; i++) {
        drawerIdx += 1;
        const rowH = rowFrontHeights[i];
        const frontBottomY = rowCursorY;
        rowCursorY += rowH + rowGapMm;
        const frontCenterY = Math.round((frontBottomY + rowH / 2) * 10) / 10;
        topDrawerFrontTopY = Math.max(topDrawerFrontTopY ?? 0, frontBottomY + rowH);

        // Emit middle Gola C-profile bar + CNC side notches (26×56 mm) between stacked drawer rows
        if (useGolaMiddleProfile && i < rowsPerCol - 1 && !emittedMidGolaRows.has(i)) {
          emittedMidGolaRows.add(i);
          const midGolaY = Math.round(frontBottomY + rowH + rowGapMm / 2);
          parts.push({
            id: uid(`cab_gola_mid_${i + 1}`),
            name: `${cfg.name} — Profil aluminiowy Gola C (środkowy ${i + 1})`,
            kind: 'profile',
            materialId: 'steel_galv',
            width: W,
            height: 54,
            depth: 26,
            position: [offsetXmm, midGolaY, offsetZmm + D / 2 - 13],
            rotation: [0, 0, 0],
            hardwareTag: 'gola_profile',
            groupId,
          });
          const notchY = Math.round(midGolaY - sideCenterY);
          const makeGolaCNotch = (idTag: string) => ({
            id: uid(idTag),
            shape: 'rect' as const,
            xMm: Math.round(D / 2 - 13),
            yMm: notchY,
            widthMm: 26,
            heightMm: 56,
            openEdge: 'right' as const,
            label: `Podcięcie CNC pod profil Gola C (26×56 mm)`,
          });
          leftSidePart.cutouts = [...(leftSidePart.cutouts ?? []), makeGolaCNotch(`gola_c_notch_l_${i + 1}`)];
          rightSidePart.cutouts = [...(rightSidePart.cutouts ?? []), makeGolaCNotch(`gola_c_notch_r_${i + 1}`)];
        }

        // Per-row drawer box height adapts cleanly to asymmetric stacks (shallow cutlery vs deep pot drawer!)
        const rowNominalBoxH = isTandembox
          ? Math.max(68, Math.min(rowH - 42, 175))
          : Math.max(68, Math.min(rowH - 36, 210));

        // Real Blum Movento/Tandem needs >= 14 mm under lowest box for locking devices (sprzęgła) + slide body
        const minBottomClearance = isUndermount ? 14 : isTandembox ? 12 : 8;
        const minBoxBottomY = Math.max(
          drawerZoneFloorY + minBottomClearance,
          Math.round(frontBottomY + 18)
        );
        const maxBoxTopY = Math.min(
          Math.round(frontBottomY + rowH - 12),
          Math.round(drawerZoneCeilingY - 8)
        );
        const thisBoxH = Math.max(56, Math.min(rowNominalBoxH, maxBoxTopY - minBoxBottomY));
        const boxCenterY = Math.round(minBoxBottomY + thisBoxH / 2);

        // Drawer Front (uses exact per-row rowH — zero overlap or gap drift!)
        parts.push({
          id: uid(`cab_drw_f_${drawerIdx}`),
          name: hasInternalDrawersBehindDoors
            ? `${cfg.name} — Front szuflady wewnętrznej ${drawerIdx}`
            : `${cfg.name} — Front szuflady ${drawerIdx}`,
          kind: 'door',
          materialId: hasInternalDrawersBehindDoors ? resolvedWoodDrawerMat : cfg.frontMaterialId,
          surfaceFinish: hasInternalDrawersBehindDoors ? 'matte' : cfg.frontFinish,
          width: frontW,
          height: hasInternalDrawersBehindDoors ? Math.min(rowH, thisBoxH + 20) : rowH,
          depth: t,
          position: [frontCenterX, frontCenterY, frontZ],
          rotation: [0, 0, 0],
          handleSide: hasInternalDrawersBehindDoors ? 'none' : 'top',
          handleStyle: hasInternalDrawersBehindDoors ? 'tip_on' : handleStyle,
          handlePitchMm: hasInternalDrawersBehindDoors ? undefined : resolvedHandlePitch,
          handleOrientation: 'horizontal',
          edgeBanding: hasInternalDrawersBehindDoors ? drawerBackTopEdge08 : allEdge08,
          drawerSlideType: cfg.slideType === 'none' ? 'ball_26mm' : cfg.slideType,
          drawerNominalLengthMm: nominalSlideLengthMm,
          hardwareTag: 'drawer_front',
          grainMatchGroupId:
            cfg.continuousFrontGrain && !hasInternalDrawersBehindDoors
              ? `${groupId}__front_col_${col + 1}`
              : undefined,
          grainMatchOrder: cfg.continuousFrontGrain && !hasInternalDrawersBehindDoors ? i : undefined,
          groupId,
        });

        // Drawer Box Left & Right sides (catalog metal walls tagged 'tandembox_side', OR 16 mm white/corpus/birch wood with 0.8 mm top edgeband)
        parts.push({
          id: uid(`cab_drw_l_${drawerIdx}`),
          name: isTandembox
            ? `${cfg.name} — Szuflada ${drawerIdx} (bok metalowy Tandembox NL${nominalSlideLengthMm} L)`
            : `${cfg.name} — Szuflada ${drawerIdx} (bok L, NL${nominalSlideLengthMm})`,
          kind: 'panel',
          materialId: boxSideMat,
          width: boxThickness,
          height: thisBoxH,
          depth: boxDepth,
          position: [
            bayCenterX - boxOuterW / 2 + boxThickness / 2,
            boxCenterY,
            boxCenterZ,
          ],
          rotation: [0, 0, 0],
          edgeBanding: isTandembox ? undefined : drawerSideTopEdge08,
          dadoGroove: undermountGroove,
          drawerNominalLengthMm: nominalSlideLengthMm,
          hardwareTag: isTandembox ? 'tandembox_side' : 'drawer_box',
          groupId,
        });
        parts.push({
          id: uid(`cab_drw_r_${drawerIdx}`),
          name: isTandembox
            ? `${cfg.name} — Szuflada ${drawerIdx} (bok metalowy Tandembox NL${nominalSlideLengthMm} P)`
            : `${cfg.name} — Szuflada ${drawerIdx} (bok P, NL${nominalSlideLengthMm})`,
          kind: 'panel',
          materialId: boxSideMat,
          width: boxThickness,
          height: thisBoxH,
          depth: boxDepth,
          position: [
            bayCenterX + boxOuterW / 2 - boxThickness / 2,
            boxCenterY,
            boxCenterZ,
          ],
          rotation: [0, 0, 0],
          edgeBanding: isTandembox ? undefined : drawerSideTopEdge08,
          dadoGroove: undermountGroove,
          drawerNominalLengthMm: nominalSlideLengthMm,
          hardwareTag: isTandembox ? 'tandembox_side' : 'drawer_box',
          groupId,
        });

        // Drawer Back (real Blum Tandembox LW − 87 mm; Undermount includes rear hook holes Ø6×10 + slide notch)
        const backH = isTandembox && rowH >= 200 ? Math.min(maxBoxTopY - minBoxBottomY, thisBoxH + 54) : thisBoxH;
        const backCenterY = Math.round(minBoxBottomY + backH / 2);
        parts.push({
          id: uid(`cab_drw_bk_${drawerIdx}`),
          name: isTandembox
            ? `${cfg.name} — Szuflada ${drawerIdx} (tył Tandembox 16mm LW−87)`
            : isUndermount
              ? `${cfg.name} — Szuflada ${drawerIdx} (tył + wycięcie hak NL${nominalSlideLengthMm})`
              : `${cfg.name} — Szuflada ${drawerIdx} (tył)`,
          kind: 'panel',
          materialId: boxBackMat,
          width: isTandembox ? tandemBackW : boxInnerW,
          height: backH,
          depth: 16,
          position: [
            bayCenterX,
            backCenterY,
            Math.round(boxCenterZ - boxDepth / 2 + 8),
          ],
          rotation: [0, 0, 0],
          edgeBanding: drawerBackTopEdge08,
          dadoGroove: undermountGroove,
          drawerSlideType: cfg.slideType === 'none' ? 'ball_26mm' : cfg.slideType,
          drawerNominalLengthMm: nominalSlideLengthMm,
          hardwareTag: 'drawer_box',
          groupId,
        });

        if (!isTandembox) {
          parts.push({
            id: uid(`cab_drw_fr_${drawerIdx}`),
            name: `${cfg.name} — Szuflada ${drawerIdx} (przód korpusu)`,
            kind: 'panel',
            materialId: resolvedWoodDrawerMat,
            width: boxInnerW,
            height: thisBoxH,
            depth: boxThickness,
            position: [
              bayCenterX,
              boxCenterY,
              Math.round(boxCenterZ + boxDepth / 2 - boxThickness / 2),
            ],
            rotation: [0, 0, 0],
            edgeBanding: drawerBackTopEdge08,
            dadoGroove: undermountGroove,
            drawerNominalLengthMm: nominalSlideLengthMm,
            hardwareTag: 'drawer_box',
            groupId,
          });
        }

        // Drawer Bottom: 16 mm melamine (LW − 75 × NL − 24) for Tandembox, recessed HDF 3 mm (+13 mm dado) for Blum, or bottom HDF for ball slides
        if (isTandembox) {
          const tandemBottomLen = Math.max(120, nominalSlideLengthMm - 24);
          parts.push({
            id: uid(`cab_drw_btm_${drawerIdx}`),
            name: `${cfg.name} — Szuflada ${drawerIdx} (dno 16mm Tandembox LW−75)`,
            kind: 'panel',
            materialId: cfg.corpusMaterialId,
            width: boxInnerW,
            height: 16,
            depth: tandemBottomLen,
            position: [
              bayCenterX,
              Math.round(minBoxBottomY + 8),
              Math.round(boxCenterZ + (boxDepth - tandemBottomLen) / 2),
            ],
            rotation: [0, 0, 0],
            drawerNominalLengthMm: nominalSlideLengthMm,
            hardwareTag: 'drawer_box',
            groupId,
          });
        } else if (isUndermount) {
          parts.push({
            id: uid(`cab_drw_btm_${drawerIdx}`),
            name: `${cfg.name} — Szuflada ${drawerIdx} (dno HDF 3mm w nut +13mm)`,
            kind: 'panel',
            materialId: 'hdf_white',
            width: boxInnerW + 10,
            height: 3,
            depth: boxDepth - 2 * boxThickness + 10,
            position: [
              bayCenterX,
              Math.round(boxCenterY - thisBoxH / 2 + 13),
              boxCenterZ,
            ],
            rotation: [0, 0, 0],
            drawerNominalLengthMm: nominalSlideLengthMm,
            hardwareTag: 'drawer_box',
            groupId,
          });
        } else {
          parts.push({
            id: uid(`cab_drw_btm_${drawerIdx}`),
            name: `${cfg.name} — Szuflada ${drawerIdx} (dno HDF 3mm)`,
            kind: 'panel',
            materialId: 'hdf_white',
            width: boxOuterW - 2,
            height: 3,
            depth: boxDepth - 2,
            position: [
              bayCenterX,
              Math.round(boxCenterY - thisBoxH / 2 - 1.5),
              boxCenterZ,
            ],
            rotation: [0, 0, 0],
            drawerNominalLengthMm: nominalSlideLengthMm,
            hardwareTag: 'drawer_box',
            groupId,
          });
        }
      }
    }
  }

  // 9. Specialized Doors: (A) Sliding Wardrobe Doors, (B) Blind Corner L Kitchen, or (C) Hinged Doors
  if (isSliding) {
    // Top & bottom double aluminum tracks inside the front 90 mm recess
    const trackDepth = 80;
    const trackCenterZ = offsetZmm + D / 2 - trackDepth / 2 - 4;
    const topTrackH = 38;
    const botTrackH = 14;
    parts.push({
      id: uid('cab_track_top'),
      name: `${cfg.name} — Tor górny aluminiowy`,
      kind: 'profile',
      materialId: 'steel_galv',
      width: innerW,
      height: topTrackH,
      depth: trackDepth,
      position: [
        offsetXmm,
        bodyBottomY + bodyH - t - topTrackH / 2,
        trackCenterZ,
      ],
      rotation: [0, 0, 0],
      groupId,
    });
    parts.push({
      id: uid('cab_track_bot'),
      name: `${cfg.name} — Tor dolny aluminiowy`,
      kind: 'profile',
      materialId: 'steel_galv',
      width: innerW,
      height: botTrackH,
      depth: trackDepth,
      position: [
        offsetXmm,
        bodyBottomY + t + botTrackH / 2,
        trackCenterZ,
      ],
      rotation: [0, 0, 0],
      groupId,
    });

    // Two overlapping sliding doors running on separate parallel Z planes (zero collision!)
    const slidingDoorH = Math.max(200, innerH - topTrackH - botTrackH - 8);
    const slidingDoorCenterY = Math.round(
      bodyBottomY + t + botTrackH + 4 + slidingDoorH / 2
    );
    const overlapMm = 24;
    const slidingDoorW = Math.round(innerW / 2 + overlapMm / 2);
    const travelMm = Math.max(120, Math.round(innerW - slidingDoorW - 10));

    // Left door on rear track (slides right), Right door on front track (slides left)
    const rearTrackZ = Math.round(trackCenterZ - 16);
    const frontTrackZ = Math.round(trackCenterZ + 16);
    parts.push({
      id: uid('cab_sdoor_l'),
      name: `${cfg.name} — Skrzydło przesuwne L (tylny tor)`,
      kind: 'door',
      materialId: cfg.frontMaterialId,
      surfaceFinish: cfg.frontFinish,
      width: slidingDoorW,
      height: slidingDoorH,
      depth: t,
      position: [
        Math.round(offsetXmm - innerW / 2 + slidingDoorW / 2),
        slidingDoorCenterY,
        rearTrackZ,
      ],
      rotation: [0, 0, 0],
      grainRotated: slidingDoorH > slidingDoorW,
      handleSide: 'left',
      handleStyle,
      edgeBanding: allEdge08,
      hardwareTag: 'sliding_door',
      slidingDirection: 'right',
      slidingTravelMm: travelMm,
      groupId,
    });
    parts.push({
      id: uid('cab_sdoor_r'),
      name: `${cfg.name} — Skrzydło przesuwne P (przedni tor)`,
      kind: 'door',
      materialId: cfg.frontMaterialId,
      surfaceFinish: cfg.frontFinish,
      width: slidingDoorW,
      height: slidingDoorH,
      depth: t,
      position: [
        Math.round(offsetXmm + innerW / 2 - slidingDoorW / 2),
        slidingDoorCenterY,
        frontTrackZ,
      ],
      rotation: [0, 0, 0],
      grainRotated: slidingDoorH > slidingDoorW,
      handleSide: 'right',
      handleStyle,
      edgeBanding: allEdge08,
      hardwareTag: 'sliding_door',
      slidingDirection: 'left',
      slidingTravelMm: travelMm,
      groupId,
    });
  } else if (isCorner) {
    // Blind Corner L Kitchen Cabinet: left fixed blind panel + corner filler + right hinged door
    const blindW = Math.max(
      260,
      Math.min(W - 320, Math.round(cfg.cornerBlindWidthMm ?? Math.round(W * 0.52)))
    );
    const doorH = bodyH - gap;
    const frontZ = offsetZmm + D / 2 + t / 2 + 1;
    const cornerFillerW = 55;
    const blindPanelW = Math.max(200, blindW - cornerFillerW - gap);
    const activeDoorW = Math.max(240, W - blindW - gap * 2);

    // Fixed blind panel (left side — concealed behind perpendicular kitchen run)
    parts.push({
      id: uid('cab_corner_blind'),
      name: `${cfg.name} — Ślepy panel narożny`,
      kind: 'panel',
      materialId: cfg.corpusMaterialId,
      width: blindPanelW,
      height: doorH,
      depth: t,
      position: [
        Math.round(offsetXmm - W / 2 + gap / 2 + blindPanelW / 2),
        bodyCenterY,
        frontZ,
      ],
      rotation: [0, 0, 0],
      edgeBanding: allEdge08,
      groupId,
    });

    // Corner front filler strip (blenda narożna 55 mm separating blind zone & hinged door)
    parts.push({
      id: uid('cab_corner_filler'),
      name: `${cfg.name} — Blenda narożna`,
      kind: 'panel',
      materialId: cfg.frontMaterialId,
      surfaceFinish: cfg.frontFinish,
      width: cornerFillerW,
      height: doorH,
      depth: t,
      position: [
        Math.round(offsetXmm - W / 2 + blindW - cornerFillerW / 2),
        bodyCenterY,
        frontZ,
      ],
      rotation: [0, 0, 0],
      edgeBanding: allEdge08,
      hardwareTag: 'wall_filler',
      groupId,
    });

    // Active hinged door on the right opening
    const hingesPerDoor = doorH > 1550 ? 4 : doorH > 950 ? 3 : 2;
    parts.push({
      id: uid('cab_corner_door'),
      name: `${cfg.name} — Front narożny`,
      kind: 'door',
      materialId: cfg.frontMaterialId,
      surfaceFinish: cfg.frontFinish,
      width: activeDoorW,
      height: doorH,
      depth: t,
      position: [
        Math.round(offsetXmm + W / 2 - gap / 2 - activeDoorW / 2),
        bodyCenterY,
        frontZ,
      ],
      rotation: [0, 0, 0],
      grainRotated: doorH > activeDoorW,
      handleSide:
        (handleStyle === 'gola_j' || handleStyle === 'chamfer_45') && bodyH <= 1050
          ? 'top'
          : 'left',
      handleStyle,
      handlePitchMm: resolvedHandlePitch,
      handleOrientation: 'vertical',
      hingeSide: 'right',
      hingeCount: hingesPerDoor,
      edgeBanding: allEdge08,
      hardwareTag: 'door_overlay',
      groupId,
    });
  } else if (cfg.doorMode !== 'none' && (effectiveDrawerCount === 0 || isHybridCabinet || hasInternalDrawersBehindDoors)) {
    // Standard hinged doors (either full height covering internal drawers, or upper zone cleanly above external drawers)
    const useUpperOnlyDoor = isHybridCabinet && !hasInternalDrawersBehindDoors;
    const hybridDoorBottomY =
      cfg.frontType === 'inset'
        ? upperZoneBottomY + gap
        : topDrawerFrontTopY !== null
          ? topDrawerFrontTopY + gap
          : separatorCenterY! - separatorT / 2 + gap;
    const hybridDoorTopY =
      cfg.frontType === 'inset'
        ? bodyBottomY + bodyH - t - gap
        : bodyBottomY + bodyH - gap / 2;
    const doorH = useUpperOnlyDoor
      ? Math.max(180, Math.round(hybridDoorTopY - hybridDoorBottomY))
      : cfg.frontType === 'overlay'
        ? Math.max(120, bodyH - golaTopDropMm - gap)
        : innerH - gap * 2;
    const doorCenterY = useUpperOnlyDoor
      ? Math.round(hybridDoorBottomY + doorH / 2)
      : Math.round(bodyCenterY - golaTopDropMm / 2);
    const doorZ =
      cfg.frontType === 'overlay'
        ? offsetZmm + D / 2 + t / 2 + 1
        : offsetZmm + D / 2 - t / 2 - 1;
    const hingesPerDoor = doorH > 1550 ? 4 : doorH > 950 ? 3 : 2;
    const hwTag = cfg.frontType === 'overlay' ? 'door_overlay' : 'door_inset';

    const useTopEdgePull =
      (handleStyle === 'gola_j' || handleStyle === 'chamfer_45') &&
      bodyH <= 1050 &&
      !useUpperOnlyDoor;

    if (cfg.doorMode === 'single_left' || cfg.doorMode === 'single_right') {
      const doorW = cfg.frontType === 'overlay' ? W - gap : innerW - gap * 2;
      const isLeftHinged = cfg.doorMode === 'single_left';
      parts.push({
        id: uid('cab_door'),
        name: `${cfg.name} — Front`,
        kind: 'door',
        materialId: cfg.frontMaterialId,
        surfaceFinish: cfg.frontFinish,
        width: doorW,
        height: doorH,
        depth: t,
        position: [offsetXmm, doorCenterY, doorZ],
        rotation: [0, 0, 0],
        grainRotated: doorH > doorW,
        handleSide: useTopEdgePull ? 'top' : isLeftHinged ? 'right' : 'left',
        handleStyle,
        handlePitchMm: resolvedHandlePitch,
        handleOrientation: 'vertical',
        hingeSide: isLeftHinged ? 'left' : 'right',
        hingeCount: hingesPerDoor,
        edgeBanding: allEdge08,
        hardwareTag: hwTag,
        groupId,
      });
    } else if (cfg.doorMode === 'double') {
      const totalSpan = cfg.frontType === 'overlay' ? W - gap : innerW - gap * 2;
      const [doorWL, doorWR] = distributeIntegerSpan(totalSpan - gap, 2);
      const leftCx = offsetXmm - totalSpan / 2 + doorWL / 2;
      const rightCx = offsetXmm + totalSpan / 2 - doorWR / 2;
      parts.push({
        id: uid('cab_door_l'),
        name: `${cfg.name} — Front lewy`,
        kind: 'door',
        materialId: cfg.frontMaterialId,
        surfaceFinish: cfg.frontFinish,
        width: doorWL,
        height: doorH,
        depth: t,
        position: [Math.round(leftCx * 10) / 10, doorCenterY, doorZ],
        rotation: [0, 0, 0],
        grainRotated: doorH > doorWL,
        handleSide: useTopEdgePull ? 'top' : 'right',
        handleStyle,
        handlePitchMm: resolvedHandlePitch,
        handleOrientation: 'vertical',
        hingeSide: 'left',
        hingeCount: hingesPerDoor,
        edgeBanding: allEdge08,
        hardwareTag: hwTag,
        groupId,
      });
      parts.push({
        id: uid('cab_door_r'),
        name: `${cfg.name} — Front prawy`,
        kind: 'door',
        materialId: cfg.frontMaterialId,
        surfaceFinish: cfg.frontFinish,
        width: doorWR,
        height: doorH,
        depth: t,
        position: [Math.round(rightCx * 10) / 10, doorCenterY, doorZ],
        rotation: [0, 0, 0],
        grainRotated: doorH > doorWR,
        handleSide: useTopEdgePull ? 'top' : 'left',
        handleStyle,
        handlePitchMm: resolvedHandlePitch,
        handleOrientation: 'vertical',
        hingeSide: 'right',
        hingeCount: hingesPerDoor,
        edgeBanding: allEdge08,
        hardwareTag: hwTag,
        groupId,
      });
    } else if (cfg.doorMode === 'flap_up') {
      // Upward-opening flap door (klapa na siłownikach gazowych / Blum Aventos)
      // Tall wall cabinets (>= 640 mm) split into 2 stacked flap doors; shorter cabinets use 1 full flap
      const flapW = cfg.frontType === 'overlay' ? W - gap : innerW - gap * 2;
      const flapCount = !isHybridCabinet && doorH >= 640 ? 2 : 1;
      const flapHeights = distributeIntegerSpan(doorH - (flapCount - 1) * gap, flapCount);
      let cursorY = doorCenterY - doorH / 2;
      const flapHinges = flapW >= 800 ? 3 : 2;
      for (let fi = 0; fi < flapCount; fi++) {
        const fh = flapHeights[fi];
        const cy = Math.round((cursorY + fh / 2) * 10) / 10;
        cursorY += fh + gap;
        parts.push({
          id: uid(`cab_flap_${fi + 1}`),
          name:
            flapCount > 1
              ? `${cfg.name} — Klapa uchylna ${fi === 0 ? 'dolna' : 'górna'}`
              : `${cfg.name} — Klapa uchylna (do góry)`,
          kind: 'door',
          materialId: cfg.frontMaterialId,
          surfaceFinish: cfg.frontFinish,
          width: flapW,
          height: fh,
          depth: t,
          position: [offsetXmm, cy, doorZ],
          rotation: [0, 0, 0],
          grainRotated: false,
          handleSide: 'none',
          handleStyle,
          handlePitchMm: resolvedHandlePitch,
          handleOrientation: 'horizontal',
          hingeSide: 'top',
          hingeCount: flapHinges,
          edgeBanding: allEdge08,
          hardwareTag: 'flap_door',
          groupId,
        });
      }
    }
  }

  // 10. Optional 38mm Kitchen Countertop (with 300 mm bar overhang & decorative rear panel for kitchen_island)
  if (cfg.preset === 'kitchen_island') {
    parts.push({
      id: uid('cab_island_back_decor'),
      name: `${cfg.name} — Plecy dekoracyjne wyspy`,
      kind: 'panel',
      materialId: cfg.frontMaterialId,
      surfaceFinish: cfg.frontFinish,
      width: W,
      height: bodyH + plinthH,
      depth: t,
      position: [offsetXmm, baseY + (bodyH + plinthH) / 2, offsetZmm - D / 2 - t / 2],
      rotation: [0, 0, 0],
      edgeBanding: allEdge08,
      groupId,
    });
  }

  if (cfg.addCountertop) {
    const topH = 38;
    const isIsland = cfg.preset === 'kitchen_island';
    const overhangFront = isIsland ? 30 : 25;
    const overhangBack = isIsland ? 300 : 0;
    const topDepth = D + overhangFront + overhangBack + (isIsland ? t : 0);
    const leftFillerExtra =
      cfg.wallFillerSide === 'left' || cfg.wallFillerSide === 'both' ? fillerW : 0;
    const rightFillerExtra =
      cfg.wallFillerSide === 'right' || cfg.wallFillerSide === 'both' ? fillerW : 0;
    const topW = W + (isIsland ? 40 : 4) + leftFillerExtra + rightFillerExtra;
    const topCenterX = offsetXmm + (rightFillerExtra - leftFillerExtra) / 2;
    const topCenterZ = offsetZmm + (overhangFront - overhangBack - (isIsland ? t : 0)) / 2;
    parts.push({
      id: uid('cab_countertop'),
      name: isIsland ? `${cfg.name} — Blat wyspowy z barkiem 38 mm` : `${cfg.name} — Blat 38 mm`,
      kind: 'countertop',
      materialId: cfg.countertopMaterialId,
      width: topW,
      height: topH,
      depth: topDepth,
      position: [topCenterX, bodyBottomY + bodyH + topH / 2, topCenterZ],
      rotation: [0, 0, 0],
      edgeBanding: isIsland
        ? { thicknessMm: 2, top: true, bottom: true, left: true, right: true }
        : { thicknessMm: 2, top: true, left: true, right: true },
      groupId,
    });
  }

  // 11. Automatically attach physically verified fasteners to the new cabinet
  const fasteners = cfg.autoFasteners
    ? autoDetectJointFasteners(parts, [], cfg.fastenerType)
    : [];

  return { parts, fasteners, groupId };
}

/**
 * Computes the overall bounding box dimensions of a named group in mm.
 */
export function getGroupBoundingSizeMm(
  parts: FurniturePart[],
  groupId: string
): {
  width: number;
  height: number;
  depth: number;
  count: number;
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
} | null {
  const members = parts.filter((p) => p.groupId === groupId);
  if (members.length === 0) return null;

  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;

  for (const p of members) {
    const b = getPartWorldBox(p);
    minX = Math.min(minX, b.minX);
    minY = Math.min(minY, b.minY);
    minZ = Math.min(minZ, b.minZ);
    maxX = Math.max(maxX, b.maxX);
    maxY = Math.max(maxY, b.maxY);
    maxZ = Math.max(maxZ, b.maxZ);
  }

  return {
    width: Math.round(maxX - minX),
    height: Math.round(maxY - minY),
    depth: Math.round(maxZ - minZ),
    count: members.length,
    minX,
    minY,
    minZ,
    maxX,
    maxY,
    maxZ,
  };
}

/**
 * Infers the dominant Y-axis rotation (yaw in degrees) of an existing group's horizontal/vertical boards.
 */
export function extractGroupYawDeg(
  members: FurniturePart[],
  fallbackDeg = 0
): number {
  const counts = new Map<number, number>();
  for (const p of members) {
    if (p.kind === 'appliance' || p.hardwareTag === 'leg' || p.hardwareTag === 'wall_hanger') continue;
    const rx = Math.abs(p.rotation?.[0] ?? 0);
    const rz = Math.abs(p.rotation?.[2] ?? 0);
    if (rx > 2 || rz > 2) continue;
    const ry = normalizeYawDeg(p.rotation?.[1] ?? 0);
    const bucket = Math.round(ry * 2) / 2;
    counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
  }
  if (counts.size === 0) return normalizeYawDeg(fallbackDeg);
  let bestYaw = normalizeYawDeg(fallbackDeg);
  let bestCount = -1;
  for (const [yaw, cnt] of counts.entries()) {
    if (cnt > bestCount) {
      bestCount = cnt;
      bestYaw = yaw;
    }
  }
  return bestYaw;
}

/**
 * Rigidly transforms parts from local space into world space (Y rotation around pivot + translation).
 * Fasteners stored in each part's local coordinate frame stay 100% invariant under this transform!
 */
export function applyRigidYawTransform(
  parts: FurniturePart[],
  pivotLocal: [number, number, number],
  worldOrigin: [number, number, number],
  yawDeg: number
): FurniturePart[] {
  const cleanYaw = normalizeYawDeg(yawDeg);
  const hasYaw = Math.abs(cleanYaw) > 0.05;
  const qYaw = hasYaw
    ? new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        THREE.MathUtils.degToRad(cleanYaw)
      )
    : null;

  return parts.map((p) => {
    const v = new THREE.Vector3(
      p.position[0] - pivotLocal[0],
      p.position[1] - pivotLocal[1],
      p.position[2] - pivotLocal[2]
    );
    if (qYaw) v.applyQuaternion(qYaw);

    let nextRot: [number, number, number] = [...p.rotation];
    if (qYaw) {
      const qCurr = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(
          THREE.MathUtils.degToRad(p.rotation[0]),
          THREE.MathUtils.degToRad(p.rotation[1]),
          THREE.MathUtils.degToRad(p.rotation[2]),
          'XYZ'
        )
      );
      const qNext = qYaw.clone().multiply(qCurr);
      const eNext = new THREE.Euler().setFromQuaternion(qNext, 'XYZ');
      nextRot = [
        normalizeYawDeg(THREE.MathUtils.radToDeg(eNext.x)),
        normalizeYawDeg(THREE.MathUtils.radToDeg(eNext.y)),
        normalizeYawDeg(THREE.MathUtils.radToDeg(eNext.z)),
      ];
    }

    return {
      ...p,
      position: [
        Math.round((worldOrigin[0] + v.x) * 10) / 10,
        Math.round((worldOrigin[1] + v.y) * 10) / 10,
        Math.round((worldOrigin[2] + v.z) * 10) / 10,
      ] as [number, number, number],
      rotation: nextRot,
    };
  });
}

/**
 * Computes corpus-only bounding box (excluding countertop 2mm side overhang and 3D appliances)
 * so adjacent kitchen/wardrobe modules snap side-by-side flush without collisions.
 */
function getCorpusBounds(parts: FurniturePart[]): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
} | null {
  const structural = parts.filter(
    (p) => p.kind !== 'countertop' && p.kind !== 'appliance'
  );
  const list = structural.length > 0 ? structural : parts;
  if (list.length === 0) return null;

  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;
  for (const p of list) {
    const b = getPartWorldBox(p);
    minX = Math.min(minX, b.minX);
    maxX = Math.max(maxX, b.maxX);
    minY = Math.min(minY, b.minY);
    maxY = Math.max(maxY, b.maxY);
    minZ = Math.min(minZ, b.minZ);
    maxZ = Math.max(maxZ, b.maxZ);
  }
  return { minX, maxX, minY, maxY, minZ, maxZ };
}

/**
 * Commercial Smart Resize for any grouped non-parametric assembly (PRO100 / Polyboard style):
 * Un-rotates the group into its local frame before scaling so 90°/180° rotated groups NEVER
 * stretch board thicknesses! Also scales `customPolygon` / `customHoles` vertices cleanly and
 * preserves plinths via semantic `hardwareTag` metadata.
 */
export function smartResizeGroup(
  parts: FurniturePart[],
  fasteners: Fastener[],
  groupId: string,
  targetW: number,
  targetH: number,
  targetD: number
): { parts: FurniturePart[]; fasteners: Fastener[] } {
  const members = parts.filter((p) => p.groupId === groupId);
  if (members.length === 0) return { parts, fasteners };

  const yawDeg = extractGroupYawDeg(members, 0);
  const worldBounds = getGroupBoundingSizeMm(parts, groupId);
  if (!worldBounds) return { parts, fasteners };

  const worldCenter: [number, number, number] = [
    (worldBounds.minX + worldBounds.maxX) / 2,
    worldBounds.minY,
    (worldBounds.minZ + worldBounds.maxZ) / 2,
  ];

  // Transform members into un-rotated local group space around worldCenter
  const localMembers = applyRigidYawTransform(members, worldCenter, [0, 0, 0], -yawDeg);
  const localMap = new Map(localMembers.map((m) => [m.id, m]));

  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;
  for (const p of localMembers) {
    const b = getPartWorldBox(p);
    minX = Math.min(minX, b.minX);
    maxX = Math.max(maxX, b.maxX);
    minY = Math.min(minY, b.minY);
    maxY = Math.max(maxY, b.maxY);
    minZ = Math.min(minZ, b.minZ);
    maxZ = Math.max(maxZ, b.maxZ);
  }

  // If the group is rotated ±90°, the caller's world targetW / targetD correspond to local D / W
  const absYaw = Math.abs(yawDeg);
  const isQuarterTurn = absYaw > 45 && absYaw < 135;
  const localTargetW = isQuarterTurn ? targetD : targetW;
  const localTargetD = isQuarterTurn ? targetW : targetD;

  const oldW = Math.max(40, maxX - minX);
  const oldH = Math.max(40, maxY - minY);
  const oldD = Math.max(40, maxZ - minZ);

  const newW = Math.max(120, Math.round(localTargetW));
  const newH = Math.max(120, Math.round(targetH));
  const newD = Math.max(120, Math.round(localTargetD));

  const dW = newW - oldW;
  const dH = newH - oldH;
  const dD = newD - oldD;
  if (Math.abs(dW) < 0.5 && Math.abs(dH) < 0.5 && Math.abs(dD) < 0.5) {
    return { parts, fasteners };
  }

  const centerX = (minX + maxX) / 2;
  const baseY = minY;
  const centerZ = (minZ + maxZ) / 2;
  const changedIds = new Set<string>();

  const resizedLocal: FurniturePart[] = localMembers.map((p) => {
    changedIds.add(p.id);
    const isThinX = p.width <= 42 && p.width < p.height && p.width < p.depth;
    const isThinY = p.height <= 42 && p.height < p.width && p.height < p.depth;
    const isThinZ = p.depth <= 42 && p.depth < p.width && p.depth < p.height;
    const isProfileLeg =
      p.hardwareTag === 'leg' ||
      (p.kind === 'profile' && p.width <= 60 && p.depth <= 60);
    const isPlinth =
      p.hardwareTag === 'plinth_clip' ||
      p.hardwareTag === 'leg' ||
      p.name.toLowerCase().includes('cokół');

    let nextW = p.width;
    let nextX = p.position[0];
    if (isThinX || isProfileLeg) {
      const rel = (p.position[0] - centerX) / (oldW / 2);
      nextX = centerX + rel * (newW / 2);
      if (Math.abs(p.position[0] - p.width / 2 - minX) < 3) {
        nextX = centerX - newW / 2 + p.width / 2;
      } else if (Math.abs(p.position[0] + p.width / 2 - maxX) < 3) {
        nextX = centerX + newW / 2 - p.width / 2;
      }
    } else if (p.width >= oldW * 0.72) {
      nextW = Math.max(40, Math.round(p.width + dW));
      nextX = centerX + (p.position[0] - centerX);
    } else {
      const ratioX = newW / oldW;
      nextW = Math.max(40, Math.round(p.width * ratioX));
      nextX = centerX + (p.position[0] - centerX) * ratioX;
    }

    let nextH = p.height;
    let nextY = p.position[1];
    if (isThinY) {
      const relY = (p.position[1] - baseY) / oldH;
      nextY = baseY + relY * newH;
      if (Math.abs(p.position[1] - p.height / 2 - baseY) < 3) {
        nextY = baseY + p.height / 2;
      } else if (Math.abs(p.position[1] + p.height / 2 - maxY) < 3) {
        nextY = baseY + newH - p.height / 2;
      }
    } else if (isPlinth) {
      nextH = p.height;
      nextY = p.position[1];
    } else if (p.height >= oldH * 0.65) {
      nextH = Math.max(40, Math.round(p.height + dH));
      nextY = p.position[1] + dH / 2;
    } else {
      const ratioY = newH / oldH;
      nextH = Math.max(40, Math.round(p.height * ratioY));
      nextY = baseY + (p.position[1] - baseY) * ratioY;
    }

    let nextD = p.depth;
    let nextZ = p.position[2];
    if (isThinZ || isProfileLeg) {
      const relZ = (p.position[2] - centerZ) / (oldD / 2);
      nextZ = centerZ + relZ * (newD / 2);
      if (Math.abs(p.position[2] - p.depth / 2 - minZ) < 3) {
        nextZ = centerZ - newD / 2 + p.depth / 2;
      } else if (Math.abs(p.position[2] + p.depth / 2 - maxZ) < 3) {
        nextZ = centerZ + newD / 2 - p.depth / 2;
      }
    } else if (p.depth >= oldD * 0.68) {
      nextD = Math.max(60, Math.round(p.depth + dD));
      nextZ = centerZ + (p.position[2] - centerZ);
    } else {
      const ratioZ = newD / oldD;
      nextD = Math.max(60, Math.round(p.depth * ratioZ));
      nextZ = centerZ + (p.position[2] - centerZ) * ratioZ;
    }

    const scalePolyX = p.width > 0 ? nextW / p.width : 1;
    const scalePolyY = p.height > 0 ? nextH / p.height : 1;
    const nextPoly =
      p.customPolygon && p.customPolygon.length >= 3
        ? p.customPolygon.map(
            ([vx, vy]) =>
              [
                Math.round(vx * scalePolyX * 10) / 10,
                Math.round(vy * scalePolyY * 10) / 10,
              ] as [number, number]
          )
        : p.customPolygon;
    const nextHoles =
      p.customHoles && p.customHoles.length > 0
        ? p.customHoles.map((ring) =>
            ring.map(
              ([vx, vy]) =>
                [
                  Math.round(vx * scalePolyX * 10) / 10,
                  Math.round(vy * scalePolyY * 10) / 10,
                ] as [number, number]
            )
          )
        : p.customHoles;

    return {
      ...p,
      width: Math.round(nextW),
      height: Math.round(nextH),
      depth: Math.round(nextD),
      customPolygon: nextPoly,
      customHoles: nextHoles,
      position: [
        Math.round(nextX * 10) / 10,
        Math.round(nextY * 10) / 10,
        Math.round(nextZ * 10) / 10,
      ] as [number, number, number],
    };
  });

  // Transform resized local parts back to world coordinates around worldCenter
  const resizedWorld = applyRigidYawTransform(resizedLocal, [0, 0, 0], worldCenter, yawDeg);
  const resizedWorldMap = new Map(resizedWorld.map((p) => [p.id, p]));
  void localMap;

  const nextParts = parts.map((p) => resizedWorldMap.get(p.id) ?? p);
  const synced = syncFastenersWithParts(parts, nextParts, fasteners, changedIds);
  return { parts: nextParts, fasteners: synced.fasteners };
}

/**
 * Fast O(1) analytical footprint estimator for smart placement (avoids building full 3D geometry just to measure AABB).
 */
export function estimateCabinetCorpusFootprint(cfg: ParametricCabinetConfig): {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
} {
  const W = Math.max(CABINET_LIMITS.widthMm.min, Math.round(cfg.widthMm));
  const D = Math.max(CABINET_LIMITS.depthMm.min, Math.round(cfg.depthMm));
  const t = Math.max(CABINET_LIMITS.boardThicknessMm.min, Math.round(cfg.boardThicknessMm));
  const caps = getPresetCapabilities(cfg.preset);
  const fillerW =
    caps.supportsWallFiller && cfg.wallFillerSide !== 'none'
      ? Math.max(18, Math.min(180, Math.round(cfg.wallFillerWidthMm || 45)))
      : 0;
  const leftExtra =
    cfg.wallFillerSide === 'left' || cfg.wallFillerSide === 'both' ? fillerW : 0;
  const rightExtra =
    cfg.wallFillerSide === 'right' || cfg.wallFillerSide === 'both' ? fillerW : 0;
  const backExtra =
    cfg.backType === 'hdf_nailed' && caps.supportsBack
      ? 3
      : cfg.preset === 'kitchen_island'
        ? t
        : 0;
  const frontExtra =
    cfg.frontType === 'overlay' && cfg.doorMode !== 'none' ? t + 1 : 0;
  return {
    minX: -W / 2 - leftExtra,
    maxX: W / 2 + rightExtra,
    minZ: -D / 2 - backExtra,
    maxZ: D / 2 + frontExtra,
  };
}

/** Extracts effective inner room X/Z bounds from either custom polygonal `floorPoints` or legacy rectangular dims */
function getRoomPlacementBounds(room: RoomConfig | undefined): {
  minX: number;
  maxX: number;
  backWallZ: number | null;
} | null {
  if (!room?.enabled) return null;
  if (room.floorPoints && room.floorPoints.length >= 3) {
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity;
    for (const pt of room.floorPoints) {
      minX = Math.min(minX, pt.xMm);
      maxX = Math.max(maxX, pt.xMm);
      minZ = Math.min(minZ, pt.zMm);
    }
    return {
      minX,
      maxX,
      backWallZ: room.showBackWall ? minZ : null,
    };
  }
  return {
    minX: -room.widthMm / 2,
    maxX: room.widthMm / 2,
    backWallZ: room.showBackWall ? room.backWallZMm : null,
  };
}

/**
 * PRO100 / KD Max style smart placement for new parametric cabinets:
 * Uses fast analytical footprint + polygonal room bounds to align new modules flush next to
 * the selected cabinet (or rightmost compatible-elevation cabinet in a row), or against alcove walls.
 */
export function computeSmartCabinetPlacement(
  cfg: ParametricCabinetConfig,
  existingParts: FurniturePart[],
  selectedPartId: string | null,
  room: RoomConfig | undefined,
  mode: CabinetPlacementMode = 'auto'
): { offsetXmm: number; offsetZmm: number; label: string } {
  const fp = estimateCabinetCorpusFootprint(cfg);
  const newMinX = fp.minX;
  const newMaxX = fp.maxX;
  const newMinZ = fp.minZ;

  if (mode === 'center') {
    return { offsetXmm: 0, offsetZmm: 0, label: 'Środek sceny (0, 0)' };
  }

  const isWallHanging = cfg.elevationYmm >= 900;
  const roomBounds = getRoomPlacementBounds(room);
  const backWallZ = roomBounds ? roomBounds.backWallZ : null;

  if (mode === 'back_wall') {
    const targetZ = backWallZ !== null ? Math.round(backWallZ - newMinZ) : 0;
    const centerX = roomBounds ? Math.round((roomBounds.minX + roomBounds.maxX) / 2) : 0;
    return {
      offsetXmm: centerX,
      offsetZmm: targetZ,
      label: backWallZ !== null ? 'Wyśrodkowana przy ścianie tylnej' : 'Wyśrodkowana (X: 0)',
    };
  }

  const findAnchor = (
    preferLeftmost: boolean
  ): { bounds: NonNullable<ReturnType<typeof getCorpusBounds>>; name: string } | null => {
    if (existingParts.length === 0) return null;

    if (selectedPartId) {
      const sel = existingParts.find((p) => p.id === selectedPartId);
      if (sel) {
        const members = sel.groupId
          ? existingParts.filter((p) => p.groupId === sel.groupId)
          : [sel];
        const b = getCorpusBounds(members);
        if (b) {
          const anchorIsWall = b.minY >= 900;
          if (anchorIsWall === isWallHanging || mode === 'right' || mode === 'left') {
            return { bounds: b, name: sel.groupId ?? sel.name };
          }
        }
      }
    }

    const buckets = new Map<string, FurniturePart[]>();
    for (const p of existingParts) {
      const key = p.groupId ?? `__all__`;
      const list = buckets.get(key) ?? [];
      list.push(p);
      buckets.set(key, list);
    }

    let best: { bounds: NonNullable<ReturnType<typeof getCorpusBounds>>; name: string } | null = null;
    for (const [key, list] of buckets.entries()) {
      const b = getCorpusBounds(list);
      if (!b) continue;
      const bucketIsWall = b.minY >= 900;
      if (bucketIsWall !== isWallHanging) continue;
      if (!best) {
        best = { bounds: b, name: key === '__all__' ? 'istniejącej zabudowy' : key };
      } else if (preferLeftmost ? b.minX < best.bounds.minX : b.maxX > best.bounds.maxX) {
        best = { bounds: b, name: key === '__all__' ? 'istniejącej zabudowy' : key };
      }
    }
    return best;
  };

  if (mode === 'left') {
    const anchor = findAnchor(true);
    if (anchor) {
      return {
        offsetXmm: Math.round(anchor.bounds.minX - newMaxX),
        offsetZmm: Math.round(anchor.bounds.minZ - newMinZ),
        label: `Obok z lewej: ${anchor.name}`,
      };
    }
  }

  const anchor = findAnchor(false);
  if (anchor) {
    const rightOffsetX = Math.round(anchor.bounds.maxX - newMinX);
    const alignedZ = Math.round(anchor.bounds.minZ - newMinZ);
    if (
      mode === 'auto' &&
      roomBounds &&
      room?.showRightWall &&
      rightOffsetX + newMaxX > roomBounds.maxX + 2
    ) {
      const leftAnchor = findAnchor(true);
      if (leftAnchor) {
        const leftOffsetX = Math.round(leftAnchor.bounds.minX - newMaxX);
        if (leftOffsetX + newMinX >= roomBounds.minX - 2) {
          return {
            offsetXmm: leftOffsetX,
            offsetZmm: Math.round(leftAnchor.bounds.minZ - newMinZ),
            label: `Obok z lewej: ${leftAnchor.name} (prawa ściana pełna)`,
          };
        }
      }
    }
    return {
      offsetXmm: rightOffsetX,
      offsetZmm: alignedZ,
      label: `W ciągu z prawej: ${anchor.name}`,
    };
  }

  if (roomBounds) {
    const offsetZmm = backWallZ !== null ? Math.round(backWallZ - newMinZ) : 0;
    if (room?.showLeftWall) {
      return {
        offsetXmm: Math.round(roomBounds.minX - newMinX),
        offsetZmm,
        label: 'Przy lewej i tylnej ścianie wnęki',
      };
    }
    return {
      offsetXmm: Math.round((roomBounds.minX + roomBounds.maxX) / 2),
      offsetZmm,
      label: 'Przy tylnej ścianie wnęki',
    };
  }

  return { offsetXmm: 0, offsetZmm: 0, label: 'Środek sceny (0, 0)' };
}

/**
 * Fast metadata-only rename for a parametric cabinet (ZERO geometry rebuild, ZERO fastener recalc!).
 */
export function renameParametricCabinetInPlace(
  existingParts: FurniturePart[],
  groupId: string,
  oldName: string,
  nextName: string
): FurniturePart[] {
  const fromPrefix = `${oldName} — `;
  const toPrefix = `${nextName} — `;
  return existingParts.map((p) => {
    if (p.groupId !== groupId) return p;
    if (p.name.startsWith(fromPrefix)) {
      return { ...p, name: toPrefix + p.name.slice(fromPrefix.length) };
    }
    const dashIdx = p.name.indexOf(' — ');
    if (dashIdx >= 0) {
      return { ...p, name: toPrefix + p.name.slice(dashIdx + 3) };
    }
    return p;
  });
}

/**
 * Single-pass, transform-preserving parametric cabinet rebuild:
 * - Preserves Y-axis rotation (`rotationYDeg` or inferred from existing corpus) — NEVER snaps rotated cabinets back to 0°!
 * - Preserves manual vertical elevation when user moved cabinet in 3D (unless `elevationYmm` was explicitly changed)
 * - Anchors width changes cleanly to `left | center | right` edge in the cabinet's LOCAL frame
 * - Anchors rear wall face (`local minZ`) so depth changes grow forward cleanly away from the wall
 * - Carries forward manual per-part overrides (`cutouts`, `joinery`, `locked`, `hidden`) via deterministic IDs
 * - Preserves & resyncs cross-cabinet fasteners connecting this module to adjacent modules
 * - Optionally cascades/shifts aligned neighboring cabinets when `cascadeNeighbors` is enabled
 */
export function rebuildParametricCabinetInPlace(
  existingParts: FurniturePart[],
  existingFasteners: Fastener[],
  groupId: string,
  nextCfg: ParametricCabinetConfig,
  prevCfg?: ParametricCabinetConfig
): {
  parts: FurniturePart[];
  fasteners: Fastener[];
  newPartIds: string[];
  syncedConfig: ParametricCabinetConfig;
  shiftedNeighborsCount: number;
} {
  const oldMembers = existingParts.filter((p) => p.groupId === groupId);
  const oldMemberIds = new Set(oldMembers.map((p) => p.id));

  // Detect fast rename-only change (no geometric/hardware/material mutation)
  if (prevCfg && oldMembers.length > 0) {
    const stripName = (c: ParametricCabinetConfig) => {
      const { name: _n, ...rest } = c;
      void _n;
      return JSON.stringify(rest);
    };
    if (prevCfg.name !== nextCfg.name && stripName(prevCfg) === stripName(nextCfg)) {
      const renamedParts = renameParametricCabinetInPlace(
        existingParts,
        groupId,
        prevCfg.name,
        nextCfg.name
      );
      return {
        parts: renamedParts,
        fasteners: existingFasteners,
        newPartIds: oldMembers.map((p) => p.id),
        syncedConfig: structuredClone(nextCfg),
        shiftedNeighborsCount: 0,
      };
    }
  }

  // 1. Infer real world transform (yaw + world center + actual elevation Y)
  const yawDeg = extractGroupYawDeg(oldMembers, nextCfg.rotationYDeg ?? prevCfg?.rotationYDeg ?? 0);
  const oldWorldBounds = getCorpusBounds(oldMembers);
  const oldWorldCenter: [number, number, number] = oldWorldBounds
    ? [
        (oldWorldBounds.minX + oldWorldBounds.maxX) / 2,
        0,
        (oldWorldBounds.minZ + oldWorldBounds.maxZ) / 2,
      ]
    : [0, 0, 0];

  // Un-rotate old members into local frame around oldWorldCenter so we measure true local edges even at 90°/180°
  const oldLocalMembers =
    oldMembers.length > 0
      ? applyRigidYawTransform(oldMembers, oldWorldCenter, [0, 0, 0], -yawDeg)
      : [];
  const oldLocalBounds = getCorpusBounds(oldLocalMembers);

  // Sync actual floor elevation Y if user vertically dragged cabinet in 3D without editing elevationYmm field
  const elevationExplicitlyChanged =
    prevCfg !== undefined &&
    Math.abs((prevCfg.elevationYmm ?? 0) - (nextCfg.elevationYmm ?? 0)) > 0.5;
  const effectiveElevationY =
    !elevationExplicitlyChanged && oldLocalBounds
      ? Math.max(0, Math.round(oldLocalBounds.minY))
      : Math.max(0, Math.round(nextCfg.elevationYmm));

  const effectiveCfg: ParametricCabinetConfig = {
    ...structuredClone(nextCfg),
    elevationYmm: effectiveElevationY,
    rotationYDeg: yawDeg,
  };

  // 2. SINGLE-PASS build in local origin (0, 0) — fasteners are already in part-local coordinates!
  const rebuiltLocal = buildParametricCabinet(effectiveCfg, 0, 0, groupId);
  const newLocalBounds = getCorpusBounds(rebuiltLocal.parts);

  // 3. Align local X (respecting resizeAnchor) and local rear Z face
  let localShiftX = 0;
  let localShiftZ = 0;
  let deltaWidthMm = 0;
  const anchor: ResizeAnchorMode = effectiveCfg.resizeAnchor ?? 'center';
  if (oldLocalBounds && newLocalBounds) {
    const oldLocalW = oldLocalBounds.maxX - oldLocalBounds.minX;
    const newLocalW = newLocalBounds.maxX - newLocalBounds.minX;
    deltaWidthMm = Math.round(newLocalW - oldLocalW);

    if (anchor === 'left') {
      localShiftX = Math.round((oldLocalBounds.minX - newLocalBounds.minX) * 10) / 10;
    } else if (anchor === 'right') {
      localShiftX = Math.round((oldLocalBounds.maxX - newLocalBounds.maxX) * 10) / 10;
    } else {
      const oldCx = (oldLocalBounds.minX + oldLocalBounds.maxX) / 2;
      const newCx = (newLocalBounds.minX + newLocalBounds.maxX) / 2;
      localShiftX = Math.round((oldCx - newCx) * 10) / 10;
    }
    // Anchor rear face so depth changes grow forward cleanly away from the wall
    localShiftZ = Math.round((oldLocalBounds.minZ - newLocalBounds.minZ) * 10) / 10;
  }

  const shiftedLocalParts = rebuiltLocal.parts.map((p) => ({
    ...p,
    position: [
      Math.round((p.position[0] + localShiftX) * 10) / 10,
      p.position[1],
      Math.round((p.position[2] + localShiftZ) * 10) / 10,
    ] as [number, number, number],
  }));

  // 4. Carry forward manual per-part overrides (user cutouts, joinery, lock/hide) by deterministic ID or legacy role suffix
  const oldById = new Map(oldMembers.map((p) => [p.id, p]));
  const oldByNameSuffix = new Map<string, FurniturePart>();
  for (const p of oldMembers) {
    const idx = p.name.indexOf(' — ');
    if (idx >= 0) {
      const suffix = p.name.slice(idx + 3);
      if (!oldByNameSuffix.has(suffix)) oldByNameSuffix.set(suffix, p);
    }
  }
  const legacyIdRemap = new Map<string, string>();

  const partsWithOverrides = shiftedLocalParts.map((nextP) => {
    let matchedOld = oldById.get(nextP.id);
    if (!matchedOld) {
      const idx = nextP.name.indexOf(' — ');
      if (idx >= 0) {
        const candidate = oldByNameSuffix.get(nextP.name.slice(idx + 3));
        if (candidate && candidate.kind === nextP.kind) {
          matchedOld = candidate;
          legacyIdRemap.set(candidate.id, nextP.id);
        }
      }
    }
    if (!matchedOld) return nextP;

    const mergedCutouts = (() => {
      const gen = nextP.cutouts ?? [];
      const old = matchedOld.cutouts ?? [];
      if (old.length === 0) return nextP.cutouts;
      const genIds = new Set(gen.map((c) => c.id));
      const userAdded = old.filter(
        (c) => !genIds.has(c.id) && !c.id.startsWith('sink_cutout_')
      );
      return userAdded.length > 0 ? [...gen, ...userAdded] : nextP.cutouts;
    })();

    return {
      ...nextP,
      cutouts: mergedCutouts,
      joinery: matchedOld.joinery && matchedOld.joinery.length > 0 ? matchedOld.joinery : nextP.joinery,
      locked: matchedOld.locked,
      hidden: matchedOld.hidden,
    };
  });

  // 5. Transform rebuilt parts from local frame back into world space with preserved yawDeg!
  const rebuiltWorldParts = applyRigidYawTransform(
    partsWithOverrides,
    [0, 0, 0],
    oldWorldCenter,
    yawDeg
  );
  const newPartIdSet = new Set(rebuiltWorldParts.map((p) => p.id));

  // 6. Optional Neighbor Cascade along the cabinet's local X row axis
  let keptParts = existingParts.filter((p) => !oldMemberIds.has(p.id));
  const shiftedNeighborPartIds = new Set<string>();
  let shiftedNeighborsCount = 0;

  if (
    effectiveCfg.cascadeNeighbors &&
    Math.abs(deltaWidthMm) >= 1 &&
    (anchor === 'left' || anchor === 'right') &&
    oldLocalBounds
  ) {
    const pushDirLocalX = anchor === 'left' ? 1 : -1;
    const shiftAmountLocalX = pushDirLocalX * deltaWidthMm;
    const yawRad = THREE.MathUtils.degToRad(yawDeg);
    // Local +X unit vector rotated around Y by yawDeg is (cos(yaw), 0, -sin(yaw))
    const worldShiftX = Math.round(Math.cos(yawRad) * shiftAmountLocalX * 10) / 10;
    const worldShiftZ = Math.round(-Math.sin(yawRad) * shiftAmountLocalX * 10) / 10;

    // Group other parts by groupId (ignore ungrouped single loose boards)
    const neighborGroups = new Map<string, FurniturePart[]>();
    for (const p of keptParts) {
      if (!p.groupId || p.locked) continue;
      const list = neighborGroups.get(p.groupId) ?? [];
      list.push(p);
      neighborGroups.set(p.groupId, list);
    }

    const groupsToShift = new Set<string>();
    for (const [nGroupId, nMembers] of neighborGroups.entries()) {
      const nYaw = extractGroupYawDeg(nMembers, 0);
      const yawDiff = Math.abs(normalizeYawDeg(nYaw - yawDeg));
      if (yawDiff > 5) continue;

      const nLocal = applyRigidYawTransform(nMembers, oldWorldCenter, [0, 0, 0], -yawDeg);
      const nb = getCorpusBounds(nLocal);
      if (!nb) continue;

      // Same elevation band & same row depth alignment
      const yOverlap =
        Math.min(nb.maxY, oldLocalBounds.maxY) - Math.max(nb.minY, oldLocalBounds.minY) > 100;
      const zAligned = Math.abs(nb.minZ - oldLocalBounds.minZ) <= 180;
      if (!yOverlap || !zAligned) continue;

      const isOnPushSide =
        pushDirLocalX > 0
          ? nb.minX >= oldLocalBounds.maxX - 15
          : nb.maxX <= oldLocalBounds.minX + 15;
      if (isOnPushSide) {
        groupsToShift.add(nGroupId);
      }
    }

    if (groupsToShift.size > 0) {
      shiftedNeighborsCount = groupsToShift.size;
      keptParts = keptParts.map((p) => {
        if (!p.groupId || !groupsToShift.has(p.groupId)) return p;
        shiftedNeighborPartIds.add(p.id);
        return {
          ...p,
          position: [
            Math.round((p.position[0] + worldShiftX) * 10) / 10,
            p.position[1],
            Math.round((p.position[2] + worldShiftZ) * 10) / 10,
          ] as [number, number, number],
        };
      });
    }
  }

  // 7. Preserve external & cross-cabinet fasteners (remapping legacy IDs if matched)
  const keptExternalFasteners: Fastener[] = [];
  const crossFastenerIds = new Set<string>();
  for (const f of existingFasteners) {
    const mappedPartId = legacyIdRemap.get(f.partId) ?? f.partId;
    const mappedTargetId = f.targetPartId
      ? legacyIdRemap.get(f.targetPartId) ?? f.targetPartId
      : undefined;
    const partWasOld = oldMemberIds.has(f.partId);
    const targetWasOld = Boolean(f.targetPartId && oldMemberIds.has(f.targetPartId));

    if (!partWasOld && !targetWasOld) {
      keptExternalFasteners.push(f);
    } else if (partWasOld !== targetWasOld) {
      // Cross-cabinet fastener connecting this cabinet to an external part — preserve if its endpoint still exists!
      const partExists = !partWasOld || newPartIdSet.has(mappedPartId);
      const targetExists = !targetWasOld || (mappedTargetId ? newPartIdSet.has(mappedTargetId) : false);
      if (partExists && targetExists) {
        keptExternalFasteners.push({
          ...f,
          partId: mappedPartId,
          targetPartId: mappedTargetId,
        });
        crossFastenerIds.add(mappedPartId);
      }
    }
  }

  const finalParts = [...keptParts, ...rebuiltWorldParts];
  let finalExternalFasteners = keptExternalFasteners;
  if (crossFastenerIds.size > 0 || shiftedNeighborPartIds.size > 0) {
    const dirtyIds = new Set([...crossFastenerIds, ...shiftedNeighborPartIds]);
    finalExternalFasteners = syncFastenersWithParts(
      existingParts,
      finalParts,
      keptExternalFasteners,
      dirtyIds
    ).fasteners;
  }

  return {
    parts: finalParts,
    fasteners: [...finalExternalFasteners, ...rebuiltLocal.fasteners],
    newPartIds: rebuiltWorldParts.map((p) => p.id),
    syncedConfig: effectiveCfg,
    shiftedNeighborsCount,
  };
}

/**
 * Global Parametric Variables batch updater:
 * Applies shared workshop/design parameters (board thickness, plinth height, front gap,
 * handle style, or materials) across ALL parametric cabinets in one atomic operation,
 * preserving every cabinet's rotation, position, elevation, and custom CNC cutouts!
 */
export function applyGlobalCabinetParams(
  parts: FurniturePart[],
  fasteners: Fastener[],
  cabinetConfigs: Record<string, ParametricCabinetConfig>,
  patch: Partial<
    Pick<
      ParametricCabinetConfig,
      | 'boardThicknessMm'
      | 'plinthHeightMm'
      | 'frontGapMm'
      | 'handleStyle'
      | 'corpusMaterialId'
      | 'frontMaterialId'
      | 'frontFinish'
      | 'countertopMaterialId'
      | 'fastenerType'
    >
  >
): {
  parts: FurniturePart[];
  fasteners: Fastener[];
  cabinetConfigs: Record<string, ParametricCabinetConfig>;
  updatedCount: number;
} {
  let currParts = parts;
  let currFasteners = fasteners;
  const nextConfigs: Record<string, ParametricCabinetConfig> = { ...cabinetConfigs };
  let updatedCount = 0;

  for (const [groupId, prevCfg] of Object.entries(cabinetConfigs)) {
    if (!currParts.some((p) => p.groupId === groupId)) continue;
    const caps = getPresetCapabilities(prevCfg.preset);
    const nextCfg: ParametricCabinetConfig = { ...structuredClone(prevCfg) };

    if (patch.boardThicknessMm !== undefined && caps.supportsBoardThickness) {
      nextCfg.boardThicknessMm = patch.boardThicknessMm;
    }
    if (patch.plinthHeightMm !== undefined && caps.supportsPlinth && nextCfg.plinthStyle !== 'none') {
      nextCfg.plinthHeightMm = patch.plinthHeightMm;
    }
    if (patch.frontGapMm !== undefined) {
      nextCfg.frontGapMm = patch.frontGapMm;
    }
    if (patch.handleStyle !== undefined && caps.supportsHandleStyle) {
      nextCfg.handleStyle = patch.handleStyle;
    }
    if (patch.corpusMaterialId !== undefined) {
      nextCfg.corpusMaterialId = patch.corpusMaterialId;
    }
    if (patch.frontMaterialId !== undefined) {
      nextCfg.frontMaterialId = patch.frontMaterialId;
    }
    if (patch.frontFinish !== undefined) {
      nextCfg.frontFinish = patch.frontFinish;
    }
    if (patch.countertopMaterialId !== undefined && caps.supportsCountertop) {
      nextCfg.countertopMaterialId = patch.countertopMaterialId;
    }
    if (patch.fastenerType !== undefined) {
      nextCfg.fastenerType = patch.fastenerType;
    }

    const res = rebuildParametricCabinetInPlace(
      currParts,
      currFasteners,
      groupId,
      nextCfg,
      prevCfg
    );
    currParts = res.parts;
    currFasteners = res.fasteners;
    nextConfigs[groupId] = res.syncedConfig;
    updatedCount += 1;
  }

  return {
    parts: currParts,
    fasteners: currFasteners,
    cabinetConfigs: nextConfigs,
    updatedCount,
  };
}
