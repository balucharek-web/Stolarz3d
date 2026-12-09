import type { FurniturePart, FurnitureProject } from '../types/furniture';
import { getPartWorldBox } from './carpentry';
import {
  extractBoardDrillingMap,
  getBoardCustomHoles2D,
  getBoardOutline2D,
  getDadoGrooveLine2D,
  getLedGrooveLine2D,
} from './documentation';
import { getCutoutOutlinePointsMm } from './geometry';
import { isCatalogHardwarePart } from './nesting';

/**
 * AutoCAD R12 / R2000 compatible 2D Vector DXF Exporter.
 * Generates clean, layered, 1:1 millimeter DXF files that open natively in
 * AutoCAD, LibreCAD, QCAD, DraftSight, Fusion 360, SketchUp, and CNC/laser CAM tools.
 *
 * Layers:
 *  - OUTLINE     (ACI 7  White)  : Part outer contours (LWPOLYLINE / POLYLINE)
 *  - CUTOUTS     (ACI 1  Red)    : Sink/hob/arch cutouts & openings
 *  - DRILLING    (ACI 5  Blue)   : CNC drill holes (CIRCLE with exact diameter)
 *  - GROOVES     (ACI 6  Magenta): Dado & LED milled grooves
 *  - DIMENSIONS  (ACI 3  Green)  : Reference dimension callouts
 *  - TEXT        (ACI 2  Yellow) : Part names & cut annotations
 */

const DXF_LAYERS: Array<{ name: string; color: number; linetype?: string }> = [
  { name: 'OUTLINE', color: 7 },
  { name: 'CUTOUTS', color: 1 },
  { name: 'DRILLING', color: 5 },
  { name: 'GROOVES', color: 6 },
  { name: 'DIMENSIONS', color: 3 },
  { name: 'TEXT', color: 2 },
];

function fmtDxf(n: number): string {
  const clean = Math.abs(n) < 1e-6 ? 0 : n;
  return (Math.round(clean * 1000) / 1000).toFixed(3).replace(/\.?0+$/, '');
}

/** Strips Polish diacritics safely for ASCII DXF R12 compatibility across all legacy CAD/CAM readers */
function sanitizeDxfText(raw: string): string {
  return raw
    .replace(/ą/g, 'a')
    .replace(/ć/g, 'c')
    .replace(/ę/g, 'e')
    .replace(/ł/g, 'l')
    .replace(/ń/g, 'n')
    .replace(/ó/g, 'o')
    .replace(/ś/g, 's')
    .replace(/ź/g, 'z')
    .replace(/ż/g, 'z')
    .replace(/Ą/g, 'A')
    .replace(/Ć/g, 'C')
    .replace(/Ę/g, 'E')
    .replace(/Ł/g, 'L')
    .replace(/Ń/g, 'N')
    .replace(/Ó/g, 'O')
    .replace(/Ś/g, 'S')
    .replace(/Ź/g, 'Z')
    .replace(/Ż/g, 'Z')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

class DxfWriter {
  private entities: string[] = [];
  private dynamicLayers = new Map<string, { name: string; color: number; linetype?: string }>();

  registerLayer(name: string, color = 7, linetype = 'CONTINUOUS'): string {
    if (!DXF_LAYERS.some((l) => l.name === name) && !this.dynamicLayers.has(name)) {
      this.dynamicLayers.set(name, { name, color, linetype });
    }
    return name;
  }

  addLine(layer: string, x1: number, y1: number, x2: number, y2: number): void {
    this.entities.push(
      '0',
      'LINE',
      '8',
      layer,
      '10',
      fmtDxf(x1),
      '20',
      fmtDxf(y1),
      '30',
      '0',
      '11',
      fmtDxf(x2),
      '21',
      fmtDxf(y2),
      '31',
      '0'
    );
  }

  addClosedPolyline(layer: string, pts: Array<[number, number]>): void {
    if (pts.length < 3) return;
    // Use R12 POLYLINE + VERTEX + SEQEND (100% universal across every DXF reader ever made)
    this.entities.push('0', 'POLYLINE', '8', layer, '66', '1', '70', '1');
    for (const [x, y] of pts) {
      this.entities.push(
        '0',
        'VERTEX',
        '8',
        layer,
        '10',
        fmtDxf(x),
        '20',
        fmtDxf(y),
        '30',
        '0'
      );
    }
    this.entities.push('0', 'SEQEND', '8', layer);
  }

  addRect(layer: string, x: number, y: number, w: number, h: number): void {
    this.addClosedPolyline(layer, [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ]);
  }

  addCircle(layer: string, cx: number, cy: number, radius: number): void {
    if (radius <= 0.05) return;
    this.entities.push(
      '0',
      'CIRCLE',
      '8',
      layer,
      '10',
      fmtDxf(cx),
      '20',
      fmtDxf(cy),
      '30',
      '0',
      '40',
      fmtDxf(radius)
    );
  }

  addArc(
    layer: string,
    cx: number,
    cy: number,
    radius: number,
    startAngleDeg: number,
    endAngleDeg: number
  ): void {
    if (radius <= 0.05) return;
    this.entities.push(
      '0',
      'ARC',
      '8',
      layer,
      '10',
      fmtDxf(cx),
      '20',
      fmtDxf(cy),
      '30',
      '0',
      '40',
      fmtDxf(radius),
      '50',
      fmtDxf(startAngleDeg),
      '51',
      fmtDxf(endAngleDeg)
    );
  }

  addText(layer: string, x: number, y: number, height: number, text: string): void {
    const safe = sanitizeDxfText(text);
    if (!safe) return;
    this.entities.push(
      '0',
      'TEXT',
      '8',
      layer,
      '10',
      fmtDxf(x),
      '20',
      fmtDxf(y),
      '30',
      '0',
      '40',
      fmtDxf(Math.max(4, height)),
      '1',
      safe
    );
  }

  addSimpleDimLine(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    offsetMm: number,
    label: string
  ): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 1) return;
    const nx = (-dy / len) * offsetMm;
    const ny = (dx / len) * offsetMm;
    const ax = x1 + nx;
    const ay = y1 + ny;
    const bx = x2 + nx;
    const by = y2 + ny;
    // Extension lines + dimension line
    this.addLine('DIMENSIONS', x1, y1, ax, ay);
    this.addLine('DIMENSIONS', x2, y2, bx, by);
    this.addLine('DIMENSIONS', ax, ay, bx, by);
    const midX = (ax + bx) * 0.5;
    const midY = (ay + by) * 0.5;
    this.addText('DIMENSIONS', midX, midY + 8, Math.min(28, Math.max(12, len * 0.035)), label);
  }

  toString(): string {
    const allLayers = [...DXF_LAYERS, ...this.dynamicLayers.values()];
    const lines: string[] = [
      '0',
      'SECTION',
      '2',
      'HEADER',
      '9',
      '$ACADVER',
      '1',
      'AC1009',
      '9',
      '$INSUNITS',
      '70',
      '4', // 4 = Millimeters
      '9',
      '$MEASUREMENT',
      '70',
      '1', // Metric
      '0',
      'ENDSEC',
      '0',
      'SECTION',
      '2',
      'TABLES',
      '0',
      'TABLE',
      '2',
      'LAYER',
      '70',
      String(allLayers.length),
    ];

    for (const l of allLayers) {
      lines.push(
        '0',
        'LAYER',
        '2',
        l.name,
        '70',
        '0',
        '62',
        String(l.color),
        '6',
        l.linetype ?? 'CONTINUOUS'
      );
    }

    lines.push(
      '0',
      'ENDTAB',
      '0',
      'ENDSEC',
      '0',
      'SECTION',
      '2',
      'ENTITIES',
      ...this.entities,
      '0',
      'ENDSEC',
      '0',
      'EOF'
    );

    return lines.join('\r\n') + '\r\n';
  }
}

/**
 * Generates a 1:1 millimeter multi-layer 2D DXF sheet laying out every cuttable part
 * with its exact outer polygon, cutouts, CNC drill holes, dado/LED grooves, and dimensions.
 */
export function generatePartsDxf2D(project: FurnitureProject): string {
  const writer = new DxfWriter();
  const exportableParts = project.parts.filter(
    (p) => p.kind !== 'appliance' && !isCatalogHardwarePart(p)
  );

  writer.addText(
    'TEXT',
    0,
    120,
    36,
    `STOLARZ 3D - FORMATKI 2D (MM): ${project.name} (${exportableParts.length} elem.)`
  );

  const GAP_X = 180;
  const GAP_Y = 260;
  const MAX_ROW_WIDTH = 4200;

  let cursorX = 0;
  let cursorY = 0;
  let rowMaxH = 0;

  for (let idx = 0; idx < exportableParts.length; idx++) {
    const part = exportableParts[idx];
    const drillingMap = extractBoardDrillingMap(part, project.parts, project.fasteners);
    const lenMm = Math.max(10, drillingMap.faceWidthMm);
    const widMm = Math.max(10, drillingMap.faceHeightMm);

    if (cursorX > 0 && cursorX + lenMm > MAX_ROW_WIDTH) {
      cursorX = 0;
      cursorY -= rowMaxH + GAP_Y;
      rowMaxH = 0;
    }

    const ox = cursorX;
    const oy = cursorY - widMm;

    // 1. Exact outer contour on depth-coded CAM layer (e.g. OUTLINE_Z18) for Alphacam / VCarve / Estlcam
    const zTag = fmtDxf(Math.round(drillingMap.thicknessMm * 10) / 10).replace('.', '_');
    const outlineLayer = writer.registerLayer(`OUTLINE_Z${zTag}`, 7);
    const cutoutLayer = writer.registerLayer(`CUTOUT_Z${zTag}`, 1);

    const outline = getBoardOutline2D(part, lenMm, widMm);
    if (outline && outline.length >= 3) {
      writer.addClosedPolyline(
        outlineLayer,
        outline.map(([x, y]) => [ox + x, oy + y] as [number, number])
      );
    } else {
      writer.addRect(outlineLayer, ox, oy, lenMm, widMm);
    }

    // 2. Cutouts — native CIRCLE and ARC+LINE for exact non-faceted CAM toolpaths!
    if (part.cutouts && part.cutouts.length > 0) {
      for (const cut of part.cutouts) {
        const cx = ox + lenMm * 0.5 + cut.xMm;
        const cy = oy + widMm * 0.5 + cut.yMm;
        if (cut.shape === 'circle') {
          const rad = (cut.diameterMm ?? cut.widthMm) * 0.5;
          writer.addCircle(cutoutLayer, cx, cy, rad);
        } else if (cut.shape === 'arch') {
          const r = Math.max(5, Math.min(cut.widthMm * 0.5, cut.heightMm));
          const x0 = cx - cut.widthMm * 0.5;
          const x1 = cx + cut.widthMm * 0.5;
          const yBot = cy - cut.heightMm * 0.5;
          const yTop = cy + cut.heightMm * 0.5;
          const ySpring = Math.max(yBot + 1, yTop - r);
          writer.addLine(cutoutLayer, x0, yBot, x1, yBot);
          writer.addLine(cutoutLayer, x1, yBot, x1, ySpring);
          writer.addArc(cutoutLayer, cx, ySpring, r, 0, 180);
          writer.addLine(cutoutLayer, x0, ySpring, x0, yBot);
        } else {
          const pts = getCutoutOutlinePointsMm(cut, lenMm, widMm);
          if (pts.length >= 3) {
            const mapped: Array<[number, number]> = pts.map(([lx, ly]) => [
              ox + lx + lenMm * 0.5,
              oy + ly + widMm * 0.5,
            ]);
            writer.addClosedPolyline(cutoutLayer, mapped);
          }
        }
      }
    }
    const customHoleRings = getBoardCustomHoles2D(part, lenMm, widMm);
    for (const ring of customHoleRings) {
      if (ring.length >= 3) {
        writer.addClosedPolyline(
          cutoutLayer,
          ring.map(([hx, hy]) => [ox + hx, oy + hy] as [number, number])
        );
      }
    }

    // 3. CNC drill holes on diameter+depth-coded CAM layers (e.g. DRILL_D8_Z15, DRILL_D35_Z13)
    for (const h of drillingMap.holes) {
      if (h.face === 'Lico' || h.face === 'Tył/Wnętrze') {
        const dTag = fmtDxf(Math.round(h.diameterMm * 10) / 10).replace('.', '_');
        const dpTag = fmtDxf(Math.round(Math.min(drillingMap.thicknessMm, h.depthMm) * 10) / 10).replace('.', '_');
        const drillLayer = writer.registerLayer(`DRILL_D${dTag}_Z${dpTag}`, 5);
        writer.addCircle(drillLayer, ox + h.xMm, oy + h.yMm, h.diameterMm * 0.5);
      }
    }

    // 4. Dado & LED grooves on width+depth-coded CAM layers (e.g. GROOVE_W4_Z8)
    const dadoLine = getDadoGrooveLine2D(part, drillingMap.thinAxis, lenMm, widMm);
    if (dadoLine) {
      const wTag = fmtDxf(Math.round(dadoLine.widthMm * 10) / 10).replace('.', '_');
      const dpTag = fmtDxf(Math.round(dadoLine.depthMm * 10) / 10).replace('.', '_');
      const grooveLayer = writer.registerLayer(`GROOVE_W${wTag}_Z${dpTag}`, 6);
      writer.addLine(
        grooveLayer,
        ox + dadoLine.x1,
        oy + dadoLine.y1,
        ox + dadoLine.x2,
        oy + dadoLine.y2
      );
    }
    const ledLine = getLedGrooveLine2D(part, drillingMap.thinAxis, lenMm, widMm);
    if (ledLine) {
      const wTag = fmtDxf(Math.round(ledLine.widthMm * 10) / 10).replace('.', '_');
      const dpTag = fmtDxf(Math.round(ledLine.depthMm * 10) / 10).replace('.', '_');
      const grooveLayer = writer.registerLayer(`GROOVE_W${wTag}_Z${dpTag}`, 6);
      writer.addLine(
        grooveLayer,
        ox + ledLine.x1,
        oy + ledLine.y1,
        ox + ledLine.x2,
        oy + ledLine.y2
      );
    }

    // 5. Dimensions + Part label
    writer.addSimpleDimLine(ox, oy + widMm, ox + lenMm, oy + widMm, 35, `${Math.round(lenMm)} mm`);
    writer.addSimpleDimLine(ox, oy, ox, oy + widMm, -35, `${Math.round(widMm)} mm`);
    writer.addText(
      'TEXT',
      ox,
      oy - 28,
      18,
      `#${idx + 1} ${part.name} (${Math.round(lenMm)}x${Math.round(widMm)}x${Math.round(drillingMap.thicknessMm)} mm)`
    );

    cursorX += lenMm + GAP_X;
    if (widMm > rowMaxH) rowMaxH = widMm;
  }

  return writer.toString();
}

/**
 * Generates an orthographic 3-view architectural/carpentry DXF drawing:
 *  - Top View (Rzut z góry X-Z)
 *  - Front Elevation (Elewacja przód X-Y)
 *  - Side Elevation (Elewacja bok Z-Y)
 */
export function generateOrthographicViewsDxf2D(project: FurnitureProject): string {
  const writer = new DxfWriter();
  const parts = project.parts;
  if (parts.length === 0) {
    writer.addText('TEXT', 0, 0, 30, `PUSTY PROJEKT: ${project.name}`);
    return writer.toString();
  }

  const boxes = parts.map((p) => ({ part: p, box: getPartWorldBox(p) }));
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const { box } of boxes) {
    if (box.minX < minX) minX = box.minX;
    if (box.maxX > maxX) maxX = box.maxX;
    if (box.minY < minY) minY = box.minY;
    if (box.maxY > maxY) maxY = box.maxY;
    if (box.minZ < minZ) minZ = box.minZ;
    if (box.maxZ > maxZ) maxZ = box.maxZ;
  }

  const totalW = Math.max(10, maxX - minX);
  const totalH = Math.max(10, maxY - minY);
  const totalD = Math.max(10, maxZ - minZ);
  const VIEW_GAP = 450;

  // View 1: Front Elevation (X vs Y) at origin (0, 0)
  writer.addText('TEXT', 0, totalH + 110, 32, `ELEWACJA PRZOD (X-Y) - ${project.name}`);
  for (const { part, box } of boxes) {
    const layer = part.kind === 'appliance' ? 'CUTOUTS' : 'OUTLINE';
    writer.addRect(
      layer,
      box.minX - minX,
      box.minY - minY,
      box.maxX - box.minX,
      box.maxY - box.minY
    );
  }
  writer.addSimpleDimLine(0, 0, totalW, 0, -90, `${Math.round(totalW)} mm`);
  writer.addSimpleDimLine(0, 0, 0, totalH, -90, `${Math.round(totalH)} mm`);

  // View 2: Side Elevation (Z vs Y) to the right of Front Elevation
  const sideOx = totalW + VIEW_GAP;
  writer.addText('TEXT', sideOx, totalH + 110, 32, 'ELEWACJA BOK (Z-Y)');
  for (const { part, box } of boxes) {
    const layer = part.kind === 'appliance' ? 'CUTOUTS' : 'OUTLINE';
    writer.addRect(
      layer,
      sideOx + (box.minZ - minZ),
      box.minY - minY,
      box.maxZ - box.minZ,
      box.maxY - box.minY
    );
  }
  writer.addSimpleDimLine(sideOx, 0, sideOx + totalD, 0, -90, `${Math.round(totalD)} mm`);

  // View 3: Top Plan View (X vs Z) below Front Elevation
  const topOy = -(totalD + VIEW_GAP);
  writer.addText('TEXT', 0, topOy + totalD + 90, 32, 'RZUT Z GORY (X-Z)');
  for (const { part, box } of boxes) {
    const layer = part.kind === 'appliance' ? 'CUTOUTS' : 'OUTLINE';
    // Mirror Z so front (+Z) sits at bottom of top-down plan, matching architectural convention
    const yBottom = topOy + (maxZ - box.maxZ);
    writer.addRect(
      layer,
      box.minX - minX,
      yBottom,
      box.maxX - box.minX,
      box.maxZ - box.minZ
    );
  }
  writer.addSimpleDimLine(0, topOy, totalW, topOy, -90, `${Math.round(totalW)} mm`);
  writer.addSimpleDimLine(0, topOy, 0, topOy + totalD, -90, `${Math.round(totalD)} mm`);

  return writer.toString();
}

function triggerDxfDownload(content: string, filename: string): void {
  const blob = new Blob([content], { type: 'application/dxf;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadPartsDxf2D(project: FurnitureProject): void {
  const content = generatePartsDxf2D(project);
  const slug = sanitizeDxfText(project.name).toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'projekt';
  triggerDxfDownload(content, `${slug}-formatki-2d.dxf`);
}

export function downloadOrthographicViewsDxf2D(project: FurnitureProject): void {
  const content = generateOrthographicViewsDxf2D(project);
  const slug = sanitizeDxfText(project.name).toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'projekt';
  triggerDxfDownload(content, `${slug}-rzuty-2d.dxf`);
}

export function isValidDxfString(dxf: string): boolean {
  return (
    dxf.includes('SECTION') &&
    dxf.includes('TABLES') &&
    dxf.includes('ENTITIES') &&
    dxf.trim().endsWith('EOF')
  );
}
