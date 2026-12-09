import type { DrawerSlideType, FurniturePart, TimberConnectorKind } from '../types/furniture';

export type HardwareBrand = 'Blum' | 'Hettich' | 'Simpson Strong-Tie' | 'Rothoblaas';

export type HardwareCatalogCategory =
  | 'hinge'
  | 'drawer_slide'
  | 'lift'
  | 'timber_connector'
  | 'post_anchor';

export interface CatalogDrillSpec {
  /** Offset from primary mounting edge along X (mm) */
  edgeOffsetMm: number;
  /** Offset along Y from mounting center/reference (mm) */
  pitchOffsetMm: number;
  diameterMm: number;
  depthMm: number;
  label: string;
}

export interface CatalogHardwareItem {
  sku: string;
  brand: HardwareBrand;
  category: HardwareCatalogCategory;
  name: string;
  shortName: string;
  unitLabel: 'szt.' | 'kpl.' | 'para';
  pricePln: number;
  /** Manufacturer internal clearance deduction / installation rule summary */
  clearanceRuleSummary: string;
  /** Drawer box internal width deduction relative to cabinet internal clear width LW (mm) */
  drawerWidthDeductionMm?: number;
  /** Nominal commercial length NL (mm) for slides/runners */
  nominalLengthMm?: number;
  /** Load capacity (kg) or characteristic shear capacity (kN) */
  loadRating: string;
  /** Mapped built-in drawer slide type when applied to drawers */
  mapsToSlideType?: DrawerSlideType;
  /** Mapped built-in timber connector kind when applied to timber connectors */
  mapsToConnectorKind?: TimberConnectorKind;
  /** Exact manufacturer CNC drilling pattern relative to mounting center */
  drillingPattern: CatalogDrillSpec[];
}

/**
 * Curated industrial hardware catalog covering real-world Blum, Hettich,
 * Simpson Strong-Tie, and Rothoblaas SKUs with factory mounting deductions & CNC drilling specs.
 */
export const PRO_HARDWARE_CATALOG: CatalogHardwareItem[] = [
  /* ==================== BLUM (MEBLE) ==================== */
  {
    sku: 'BLUM-71B3550',
    brand: 'Blum',
    category: 'hinge',
    name: 'Blum CLIP top BLUMOTION 110° (nakładany + prowadnik 173L6100)',
    shortName: 'Blum CLIP top 110°',
    unitLabel: 'szt.',
    pricePln: 26,
    clearanceRuleSummary: 'Puszka Ø35×13 mm, oś 21,5 mm od krawędzi (K=4 mm), otwory moc. Ø8×11 mm rozstaw 45 mm / 9,5 mm',
    loadRating: 'Soft-close BLUMOTION',
    drillingPattern: [
      { edgeOffsetMm: 21.5, pitchOffsetMm: 0, diameterMm: 35, depthMm: 13, label: 'Puszka Blum 71B3550 Ø35' },
      { edgeOffsetMm: 31, pitchOffsetMm: -22.5, diameterMm: 8, depthMm: 11, label: 'Mufa Blum 45/9,5 (góra)' },
      { edgeOffsetMm: 31, pitchOffsetMm: 22.5, diameterMm: 8, depthMm: 11, label: 'Mufa Blum 45/9,5 (dół)' },
    ],
  },
  {
    sku: 'BLUM-71B3750',
    brand: 'Blum',
    category: 'hinge',
    name: 'Blum CLIP top BLUMOTION 110° wpuszczany (krzywkowy)',
    shortName: 'Blum CLIP top wpuszczany',
    unitLabel: 'szt.',
    pricePln: 29,
    clearanceRuleSummary: 'Front wpuszczany (szczelina 2 mm), puszka Ø35×13 mm, oś 21,5 mm, prowadnik +2 mm w głąb',
    loadRating: 'Soft-close BLUMOTION',
    drillingPattern: [
      { edgeOffsetMm: 21.5, pitchOffsetMm: 0, diameterMm: 35, depthMm: 13, label: 'Puszka Blum 71B3750 Ø35' },
      { edgeOffsetMm: 31, pitchOffsetMm: -22.5, diameterMm: 8, depthMm: 11, label: 'Mufa Blum 45/9,5' },
      { edgeOffsetMm: 31, pitchOffsetMm: 22.5, diameterMm: 8, depthMm: 11, label: 'Mufa Blum 45/9,5' },
    ],
  },
  {
    sku: 'BLUM-760H5000S',
    brand: 'Blum',
    category: 'drawer_slide',
    name: 'Blum MOVENTO 760H NL=500 mm (40 kg, BLUMOTION pełny wysuw)',
    shortName: 'Blum MOVENTO 500',
    unitLabel: 'para',
    pricePln: 168,
    clearanceRuleSummary: 'Szer. wewn. szuflady = LW − 42 mm (dla boku 16 mm); gł. zabudowy min. 503 mm; sprzęgło T51.7601',
    drawerWidthDeductionMm: 42,
    nominalLengthMm: 500,
    loadRating: '40 kg',
    mapsToSlideType: 'undermount_blum',
    drillingPattern: [
      { edgeOffsetMm: 37, pitchOffsetMm: 0, diameterMm: 5, depthMm: 12, label: 'Blum MOVENTO Euro #1 (37 mm)' },
      { edgeOffsetMm: 165, pitchOffsetMm: 0, diameterMm: 5, depthMm: 12, label: 'Blum MOVENTO Euro #2 (165 mm)' },
      { edgeOffsetMm: 293, pitchOffsetMm: 0, diameterMm: 5, depthMm: 12, label: 'Blum MOVENTO Euro #3 (293 mm)' },
      { edgeOffsetMm: 453, pitchOffsetMm: 0, diameterMm: 5, depthMm: 12, label: 'Blum MOVENTO Euro #4 (453 mm)' },
    ],
  },
  {
    sku: 'BLUM-378M5002SA',
    brand: 'Blum',
    category: 'drawer_slide',
    name: 'Blum TANDEMBOX antaro M NL=500 mm (30 kg, komplet boków + prowadnice)',
    shortName: 'Blum TANDEMBOX M 500',
    unitLabel: 'kpl.',
    pricePln: 215,
    clearanceRuleSummary: 'Dno płyta 16 mm = LW − 75 mm; ścianka tylna = LW − 87 mm; długość dna = NL − 24 mm (476 mm)',
    drawerWidthDeductionMm: 75,
    nominalLengthMm: 500,
    loadRating: '30 kg',
    mapsToSlideType: 'tandembox_metabox',
    drillingPattern: [
      { edgeOffsetMm: 37, pitchOffsetMm: 0, diameterMm: 5, depthMm: 12, label: 'Blum TANDEMBOX #1 (37 mm)' },
      { edgeOffsetMm: 133, pitchOffsetMm: 0, diameterMm: 5, depthMm: 12, label: 'Blum TANDEMBOX #2 (133 mm)' },
      { edgeOffsetMm: 261, pitchOffsetMm: 0, diameterMm: 5, depthMm: 12, label: 'Blum TANDEMBOX #3 (261 mm)' },
      { edgeOffsetMm: 389, pitchOffsetMm: 0, diameterMm: 5, depthMm: 12, label: 'Blum TANDEMBOX #4 (389 mm)' },
    ],
  },
  {
    sku: 'BLUM-770M5002S',
    brand: 'Blum',
    category: 'drawer_slide',
    name: 'Blum LEGRABOX pure M NL=500 mm (40 kg, cienki bok 12,8 mm)',
    shortName: 'Blum LEGRABOX M 500',
    unitLabel: 'kpl.',
    pricePln: 335,
    clearanceRuleSummary: 'Dno płyta 16 mm = LW − 35 mm; ścianka tylna = LW − 38 mm; długość dna = NL − 10 mm (490 mm)',
    drawerWidthDeductionMm: 35,
    nominalLengthMm: 500,
    loadRating: '40 kg',
    mapsToSlideType: 'tandembox_metabox',
    drillingPattern: [
      { edgeOffsetMm: 37, pitchOffsetMm: 0, diameterMm: 5, depthMm: 12, label: 'Blum LEGRABOX #1 (37 mm)' },
      { edgeOffsetMm: 165, pitchOffsetMm: 0, diameterMm: 5, depthMm: 12, label: 'Blum LEGRABOX #2 (165 mm)' },
      { edgeOffsetMm: 325, pitchOffsetMm: 0, diameterMm: 5, depthMm: 12, label: 'Blum LEGRABOX #3 (325 mm)' },
    ],
  },
  {
    sku: 'BLUM-20K2500',
    brand: 'Blum',
    category: 'lift',
    name: 'Blum AVENTOS HK-XS (siłownik klapy górnej, kąt otw. 105°)',
    shortName: 'Blum AVENTOS HK-XS',
    unitLabel: 'kpl.',
    pricePln: 145,
    clearanceRuleSummary: 'Wysokość korpusu 240–600 mm, min. głębokość 125 mm, wiercenie boku 37/137 mm',
    loadRating: 'LF 500–1500',
    drillingPattern: [
      { edgeOffsetMm: 37, pitchOffsetMm: -20, diameterMm: 5, depthMm: 12, label: 'AVENTOS HK-XS #1' },
      { edgeOffsetMm: 137, pitchOffsetMm: -20, diameterMm: 5, depthMm: 12, label: 'AVENTOS HK-XS #2' },
    ],
  },

  /* ==================== HETTICH (MEBLE) ==================== */
  {
    sku: 'HET-9071205',
    brand: 'Hettich',
    category: 'hinge',
    name: 'Hettich Sensys 8645i 110° (Silent System, TH 52)',
    shortName: 'Hettich Sensys 8645i',
    unitLabel: 'szt.',
    pricePln: 24,
    clearanceRuleSummary: 'Puszka Ø35×12,8 mm, oś 21,5 mm, rozstaw śrub TH 52 mm / offset 5,5 mm',
    loadRating: 'Silent System (35° samozamyk)',
    drillingPattern: [
      { edgeOffsetMm: 21.5, pitchOffsetMm: 0, diameterMm: 35, depthMm: 12.8, label: 'Puszka Hettich Sensys Ø35' },
      { edgeOffsetMm: 27, pitchOffsetMm: -26, diameterMm: 5, depthMm: 11, label: 'Hettich TH 52/5,5 (góra)' },
      { edgeOffsetMm: 27, pitchOffsetMm: 26, diameterMm: 5, depthMm: 11, label: 'Hettich TH 52/5,5 (dół)' },
    ],
  },
  {
    sku: 'HET-9117714',
    brand: 'Hettich',
    category: 'drawer_slide',
    name: 'Hettich Quadro V6 Silent System NL=450 mm (30 kg, dolny montaż)',
    shortName: 'Hettich Quadro V6 450',
    unitLabel: 'para',
    pricePln: 134,
    clearanceRuleSummary: 'Szer. wewn. szuflady = LW − 42 mm (bok 16 mm); długość boku SKL = NL − 10 mm (440 mm)',
    drawerWidthDeductionMm: 42,
    nominalLengthMm: 450,
    loadRating: '30 kg',
    mapsToSlideType: 'undermount_blum',
    drillingPattern: [
      { edgeOffsetMm: 37, pitchOffsetMm: 0, diameterMm: 5, depthMm: 12, label: 'Hettich Quadro #1 (37 mm)' },
      { edgeOffsetMm: 165, pitchOffsetMm: 0, diameterMm: 5, depthMm: 12, label: 'Hettich Quadro #2 (165 mm)' },
      { edgeOffsetMm: 325, pitchOffsetMm: 0, diameterMm: 5, depthMm: 12, label: 'Hettich Quadro #3 (325 mm)' },
    ],
  },
  {
    sku: 'HET-9194650',
    brand: 'Hettich',
    category: 'drawer_slide',
    name: 'Hettich InnoTech Atira H=70 NL=470 mm (30 kg, stalowy bok)',
    shortName: 'Hettich InnoTech Atira',
    unitLabel: 'kpl.',
    pricePln: 189,
    clearanceRuleSummary: 'Dno płyta 16 mm = LW − 75 mm; plecy = LW − 87 mm; długość dna = 458 mm',
    drawerWidthDeductionMm: 75,
    nominalLengthMm: 470,
    loadRating: '30 kg',
    mapsToSlideType: 'tandembox_metabox',
    drillingPattern: [
      { edgeOffsetMm: 37, pitchOffsetMm: 0, diameterMm: 5, depthMm: 12, label: 'InnoTech Atira #1 (37 mm)' },
      { edgeOffsetMm: 165, pitchOffsetMm: 0, diameterMm: 5, depthMm: 12, label: 'InnoTech Atira #2 (165 mm)' },
      { edgeOffsetMm: 293, pitchOffsetMm: 0, diameterMm: 5, depthMm: 12, label: 'InnoTech Atira #3 (293 mm)' },
    ],
  },

  /* ==================== SIMPSON STRONG-TIE (CIESIELSTWO) ==================== */
  {
    sku: 'SIMP-ABR9020',
    brand: 'Simpson Strong-Tie',
    category: 'timber_connector',
    name: 'Simpson Strong-Tie ABR9020 (kątownik z przetłoczeniem 90×90×65×2,5 mm)',
    shortName: 'Simpson ABR9020',
    unitLabel: 'szt.',
    pricePln: 11.5,
    clearanceRuleSummary: 'Gwoździe pierścieniowe CNA4,0×50 lub wkręty CSA5,0×40 (14 otw. Ø5 + 2 otw. Ø11 pod śrubę M10)',
    loadRating: 'Rk = 11,4 kN (ETA-06/0106)',
    mapsToConnectorKind: 'angle_bracket_90',
    drillingPattern: [
      { edgeOffsetMm: 25, pitchOffsetMm: -20, diameterMm: 5, depthMm: 40, label: 'Simpson CSA5x40 #1' },
      { edgeOffsetMm: 25, pitchOffsetMm: 20, diameterMm: 5, depthMm: 40, label: 'Simpson CSA5x40 #2' },
      { edgeOffsetMm: 55, pitchOffsetMm: 0, diameterMm: 11, depthMm: 60, label: 'Simpson śruba M10' },
    ],
  },
  {
    sku: 'SIMP-BSN60/120',
    brand: 'Simpson Strong-Tie',
    category: 'timber_connector',
    name: 'Simpson Strong-Tie BSN 60×120 (wieszak belki 60×120×2,0 mm, ocynk Z275)',
    shortName: 'Simpson BSN 60×120',
    unitLabel: 'szt.',
    pricePln: 19,
    clearanceRuleSummary: 'Dla krokwi/belek szer. 60 mm, wys. 120–180 mm; luz montażowy czołowy 2 mm; wkręty CSA5×40',
    loadRating: 'Rk = 18,6 kN (ETA-06/0270)',
    mapsToConnectorKind: 'joist_hanger',
    drillingPattern: [
      { edgeOffsetMm: 22, pitchOffsetMm: -35, diameterMm: 5, depthMm: 40, label: 'Simpson BSN wkręt #1' },
      { edgeOffsetMm: 22, pitchOffsetMm: 0, diameterMm: 5, depthMm: 40, label: 'Simpson BSN wkręt #2' },
      { edgeOffsetMm: 22, pitchOffsetMm: 35, diameterMm: 5, depthMm: 40, label: 'Simpson BSN wkręt #3' },
    ],
  },
  {
    sku: 'SIMP-PB100-B',
    brand: 'Simpson Strong-Tie',
    category: 'post_anchor',
    name: 'Simpson Strong-Tie PB100 (podstawa słupa przykręcana 100×100 mm, dystans 30 mm)',
    shortName: 'Simpson PB100',
    unitLabel: 'szt.',
    pricePln: 48,
    clearanceRuleSummary: 'Pod słup 100×100 / 120×120 mm; chroni czoło drewna przed podciąganiem wilgoci; 4× kotwa M10',
    loadRating: 'Rk,ścisk = 42,0 kN',
    drillingPattern: [
      { edgeOffsetMm: 35, pitchOffsetMm: -25, diameterMm: 11, depthMm: 90, label: 'Kotwa słupa M10 #1' },
      { edgeOffsetMm: 35, pitchOffsetMm: 25, diameterMm: 11, depthMm: 90, label: 'Kotwa słupa M10 #2' },
    ],
  },

  /* ==================== ROTHOBLAAS (CIESIELSTWO PRO) ==================== */
  {
    sku: 'ROTHO-ALUMAXI-80',
    brand: 'Rothoblaas',
    category: 'timber_connector',
    name: 'Rothoblaas ALUMAXI 80×160 (ukryty łącznik aluminiowy belki, frez 25 mm)',
    shortName: 'Rothoblaas ALUMAXI',
    unitLabel: 'szt.',
    pricePln: 74,
    clearanceRuleSummary: 'Całkowicie ukryty w przekroju belki (gniazdo 82×164×25 mm); wkręty LBS Ø5×50 + kołki Ø12',
    loadRating: 'Rk = 34,5 kN (ETA-09/0361)',
    mapsToConnectorKind: 'joist_hanger',
    drillingPattern: [
      { edgeOffsetMm: 30, pitchOffsetMm: -40, diameterMm: 12, depthMm: 80, label: 'Rothoblaas kołek Ø12 #1' },
      { edgeOffsetMm: 30, pitchOffsetMm: 40, diameterMm: 12, depthMm: 80, label: 'Rothoblaas kołek Ø12 #2' },
    ],
  },
  {
    sku: 'ROTHO-TTN240',
    brand: 'Rothoblaas',
    category: 'timber_connector',
    name: 'Rothoblaas TITAN TTN240 (kątownik ścienny do szkieletu CLT/C24)',
    shortName: 'Rothoblaas TTN240',
    unitLabel: 'szt.',
    pricePln: 28,
    clearanceRuleSummary: 'Do kotwienia podwalin i ścian szkieletowych; wkręty LBS Ø5×50 + kotwa M12',
    loadRating: 'Rk = 27,8 kN (ETA-11/0496)',
    mapsToConnectorKind: 'angle_bracket_90',
    drillingPattern: [
      { edgeOffsetMm: 30, pitchOffsetMm: -45, diameterMm: 5, depthMm: 50, label: 'Rothoblaas LBS #1' },
      { edgeOffsetMm: 30, pitchOffsetMm: 0, diameterMm: 13, depthMm: 70, label: 'Rothoblaas kotwa M12' },
      { edgeOffsetMm: 30, pitchOffsetMm: 45, diameterMm: 5, depthMm: 50, label: 'Rothoblaas LBS #2' },
    ],
  },
  {
    sku: 'ROTHO-LOCK-T120',
    brand: 'Rothoblaas',
    category: 'post_anchor',
    name: 'Rothoblaas R20 / LOCK T (ukryta podstawa słupa z regulacją wysokości)',
    shortName: 'Rothoblaas R20 słup',
    unitLabel: 'szt.',
    pricePln: 64,
    clearanceRuleSummary: 'Ukryty trzpień Ø20 mm w osi słupa (wiercenie centralne Ø22×130 mm) + płyta stalowa 120×120',
    loadRating: 'Rk,ścisk = 56,0 kN',
    drillingPattern: [
      { edgeOffsetMm: 60, pitchOffsetMm: 0, diameterMm: 22, depthMm: 130, label: 'Rothoblaas trzpień Ø22' },
    ],
  },
];

const SKU_MAP = new Map<string, CatalogHardwareItem>(
  PRO_HARDWARE_CATALOG.map((item) => [item.sku, item])
);

export function getCatalogHardwareBySku(sku?: string): CatalogHardwareItem | undefined {
  if (!sku) return undefined;
  return SKU_MAP.get(sku);
}

export function getSuggestedHardwareForPart(part: FurniturePart): CatalogHardwareItem[] {
  const isTimber =
    part.kind === 'profile' ||
    part.hardwareTag === 'timber_connector' ||
    part.hardwareTag === 'post_anchor' ||
    part.materialId === 'pine_timber' ||
    part.materialId === 'spruce_plank' ||
    part.materialId === 'larch_impregnated';

  if (isTimber) {
    return PRO_HARDWARE_CATALOG.filter(
      (i) => i.category === 'timber_connector' || i.category === 'post_anchor'
    );
  }
  if (part.hardwareTag === 'drawer_front' || part.hardwareTag === 'drawer_box' || part.drawerSlideType) {
    return PRO_HARDWARE_CATALOG.filter((i) => i.category === 'drawer_slide');
  }
  if (part.kind === 'door' || part.hardwareTag === 'door_overlay' || part.hardwareTag === 'door_inset') {
    return PRO_HARDWARE_CATALOG.filter((i) => i.category === 'hinge' || i.category === 'lift');
  }
  return PRO_HARDWARE_CATALOG;
}

export interface CatalogHardwareBomLine {
  item: CatalogHardwareItem;
  quantity: number;
  totalPln: number;
  partNames: string[];
}

export function summarizeCatalogHardwareBom(parts: FurniturePart[]): {
  lines: CatalogHardwareBomLine[];
  totalPln: number;
} {
  const map = new Map<string, { item: CatalogHardwareItem; qty: number; names: string[] }>();

  for (const p of parts) {
    const item = getCatalogHardwareBySku(p.catalogHardwareSku);
    if (!item) continue;
    const qty =
      item.category === 'hinge' ? Math.max(2, p.hingeCount ?? 2) : 1;
    const prev = map.get(item.sku);
    if (!prev) {
      map.set(item.sku, { item, qty, names: [p.name] });
    } else {
      prev.qty += qty;
      if (!prev.names.includes(p.name)) prev.names.push(p.name);
    }
  }

  const lines: CatalogHardwareBomLine[] = [];
  let totalPln = 0;
  map.forEach((v) => {
    const lineTotal = Math.round(v.qty * v.item.pricePln * 100) / 100;
    totalPln += lineTotal;
    lines.push({
      item: v.item,
      quantity: v.qty,
      totalPln: lineTotal,
      partNames: v.names,
    });
  });

  return {
    lines: lines.sort((a, b) => a.item.brand.localeCompare(b.item.brand) || a.item.sku.localeCompare(b.item.sku)),
    totalPln: Math.round(totalPln * 100) / 100,
  };
}
