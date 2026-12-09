import {
  FurniturePart,
  FurnitureProject,
  getEdgeThicknessMm,
  getMaterialMeta,
} from '../types/furniture';
import {
  computePartWeightKg,
  computeSawCutAngles,
} from './carpentry';
import {
  extractBoardDrillingMap,
  getBoardCustomHoles2D,
  getBoardOutline2D,
  getDadoGrooveLine2D,
  getLedGrooveLine2D,
  type BoardDrillingMap,
} from './documentation';
import { getCutoutOutlinePointsMm } from './geometry';
import { getCatalogHardwareBySku } from './hardwareCatalog';
import {
  isCatalogHardwarePart,
  isLinearStockPart,
  isMaterialGrainDirectional,
  type CarpentryCutSpec,
} from './nesting';

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmt(n: number, dec = 1): string {
  const f = Math.pow(10, dec);
  const v = Math.round(n * f) / f;
  return Number.isInteger(v) ? String(v) : v.toFixed(dec);
}

const JOINERY_LABELS_PL: Record<string, string> = {
  half_lap: 'Nakładka (pół na pół)',
  mortise: 'Gniazdo czopowe 3D',
  tenon: 'Czop 3D (4-stronny)',
  dovetail_notch: 'Gniazdo jaskółczy ogon (14°)',
  dovetail_tenon: 'Czop jaskółczy ogon (14°)',
  birdsmouth: 'Zacios krokwiowy 90°',
};

/**
 * Generates a high-precision ISO/PN technical 2D SVG for a single furniture panel/board
 * with outer perimeter, edgebanding callouts, CNC drillings, chain dimensions along X & Y,
 * cutouts, and dado/LED grooves.
 */
function buildBoardCardSvg(map: BoardDrillingMap, spec?: CarpentryCutSpec): string {
  const L = Math.max(20, map.faceWidthMm);
  const B = Math.max(20, map.faceHeightMm);
  const padL = Math.max(70, L * 0.14);
  const padR = Math.max(55, L * 0.1);
  const padT = Math.max(75, B * 0.16);
  const padB = Math.max(75, B * 0.16);
  const vbW = L + padL + padR;
  const vbH = B + padT + padB;
  const u = Math.max(vbW, vbH) / 760;

  // Map board coordinates (0..L left->right, 0..B bottom->top) into SVG (Y downward)
  const sx = (xMm: number) => padL + xMm;
  const sy = (yMm: number) => padT + (B - yMm);

  const outerPoly = getBoardOutline2D(map.part, L, B);
  const outerPts = outerPoly.map(([x, y]) => `${fmt(sx(x))},${fmt(sy(y))}`).join(' ');

  const csgHoles = getBoardCustomHoles2D(map.part, L, B);
  const dado = getDadoGrooveLine2D(map.part, map.thinAxis, L, B);
  const led = getLedGrooveLine2D(map.part, map.thinAxis, L, B);
  const ef = spec?.edgeFlags;
  const ebThick = ef?.thicknessMm ?? map.part.edgeBanding?.thicknessMm ?? 0;

  // Unique X and Y hole stations for crisp architectural chain dimensions
  const xStations = Array.from(
    new Set([
      0,
      ...map.holes.map((h) => Math.round(h.xMm * 10) / 10),
      L,
    ])
  )
    .filter((v) => v >= 0 && v <= L)
    .sort((a, b) => a - b);

  const yStations = Array.from(
    new Set([
      0,
      ...map.holes.map((h) => Math.round(h.yMm * 10) / 10),
      B,
    ])
  )
    .filter((v) => v >= 0 && v <= B)
    .sort((a, b) => a - b);

  const chainYTop = sy(B) - 24 * u;
  const overallYTop = sy(B) - 48 * u;
  const chainXLeft = sx(0) - 26 * u;
  const overallXLeft = sx(0) - 52 * u;

  const svgParts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(vbW)} ${fmt(vbH)}" style="width:100%;height:100%;max-height:112mm;background:#FFFFFF;">`,
    // Board outline
    `<polygon points="${outerPts}" fill="#F8FAFC" stroke="#0F172A" stroke-width="${fmt(2.2 * u)}" stroke-linejoin="miter" />`,
  ];

  // Edgebanding thick colored indicators mapped accurately to board physical face axes:
  // - thinAxis === 'x' (vertical side wall): eb.top = FRONT edge (X = L right), eb.bottom = REAR (X = 0 left), eb.left = BOTTOM (Y = 0), eb.right = TOP (Y = B)
  // - thinAxis === 'y' / 'z' (horizontal deck or front/back): eb.top = Y = B, eb.bottom = Y = 0, eb.left = X = 0, eb.right = X = L
  const eb = map.part.edgeBanding;
  const topT = getEdgeThicknessMm(eb, 'top');
  const bottomT = getEdgeThicknessMm(eb, 'bottom');
  const leftT = getEdgeThicknessMm(eb, 'left');
  const rightT = getEdgeThicknessMm(eb, 'right');

  const drawEbLine = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    thick: number,
    edgeTag: string
  ) => {
    if (thick <= 0) return;
    const color = thick >= 2 ? '#D97706' : '#0284C7';
    const wStroke = fmt((thick >= 2 ? 4.8 : 3.4) * u);
    svgParts.push(
      `<line data-edge="${edgeTag}" data-eb="${thick}" x1="${fmt(sx(x1))}" y1="${fmt(sy(y1))}" x2="${fmt(sx(x2))}" y2="${fmt(sy(y2))}" stroke="${color}" stroke-width="${wStroke}" />`
    );
  };

  if (map.thinAxis === 'x') {
    drawEbLine(L, 0, L, B, topT, 'front');
    drawEbLine(0, 0, 0, B, bottomT, 'rear');
    drawEbLine(0, 0, L, 0, leftT, 'bottom');
    drawEbLine(0, B, L, B, rightT, 'top');
  } else {
    drawEbLine(0, B, L, B, topT, 'top');
    drawEbLine(0, 0, L, 0, bottomT, 'bottom');
    drawEbLine(0, 0, 0, B, leftT, 'left');
    drawEbLine(L, 0, L, B, rightT, 'right');
  }

  // Grain direction arrow
  if (isMaterialGrainDirectional(map.part.materialId)) {
    const gx = sx(L * 0.5);
    const gy = sy(B * 0.5);
    const arrowHalf = Math.min(L, B) * 0.16;
    const isVert = Boolean(map.part.grainRotated);
    if (isVert) {
      svgParts.push(
        `<line x1="${fmt(gx)}" y1="${fmt(gy - arrowHalf)}" x2="${fmt(gx)}" y2="${fmt(gy + arrowHalf)}" stroke="#94A3B8" stroke-width="${fmt(1.2 * u)}" stroke-dasharray="${fmt(5 * u)} ${fmt(3 * u)}" />`,
        `<text x="${fmt(gx + 8 * u)}" y="${fmt(gy)}" font-size="${fmt(9 * u)}" fill="#64748B" font-family="monospace">SŁÓJ ↕</text>`
      );
    } else {
      svgParts.push(
        `<line x1="${fmt(gx - arrowHalf)}" y1="${fmt(gy)}" x2="${fmt(gx + arrowHalf)}" y2="${fmt(gy)}" stroke="#94A3B8" stroke-width="${fmt(1.2 * u)}" stroke-dasharray="${fmt(5 * u)} ${fmt(3 * u)}" />`,
        `<text x="${fmt(gx)}" y="${fmt(gy - 7 * u)}" text-anchor="middle" font-size="${fmt(9 * u)}" fill="#64748B" font-family="monospace">SŁÓJ ↔</text>`
      );
    }
  }

  // Dado & LED grooves
  if (dado && map.part.dadoGroove?.enabled) {
    svgParts.push(
      `<line x1="${fmt(sx(dado.x1))}" y1="${fmt(sy(dado.y1))}" x2="${fmt(sx(dado.x2))}" y2="${fmt(sy(dado.y2))}" stroke="#7C3AED" stroke-width="${fmt(Math.max(dado.widthMm, 2.5 * u))}" stroke-opacity="0.45" />`,
      `<text x="${fmt(sx((dado.x1 + dado.x2) / 2))}" y="${fmt(sy((dado.y1 + dado.y2) / 2) - 5 * u)}" text-anchor="middle" font-size="${fmt(8.5 * u)}" font-weight="700" fill="#6D28D9">NUT ${dado.widthMm}×${dado.depthMm}</text>`
    );
  }
  if (led && map.part.ledGroove?.enabled) {
    svgParts.push(
      `<line x1="${fmt(sx(led.x1))}" y1="${fmt(sy(led.y1))}" x2="${fmt(sx(led.x2))}" y2="${fmt(sy(led.y2))}" stroke="#0284C7" stroke-width="${fmt(Math.max(led.widthMm, 2.5 * u))}" stroke-opacity="0.45" />`,
      `<text x="${fmt(sx((led.x1 + led.x2) / 2))}" y="${fmt(sy((led.y1 + led.y2) / 2) - 5 * u)}" text-anchor="middle" font-size="${fmt(8.5 * u)}" font-weight="700" fill="#0369A1">LED ${led.widthMm}×${led.depthMm}</text>`
    );
  }

  // Cutouts
  for (const c of map.cutouts) {
    const cx = L / 2 + c.xMm;
    const cy = B / 2 + c.yMm;
    if (c.shape === 'circle') {
      const r = (c.diameterMm ?? c.widthMm) / 2;
      svgParts.push(
        `<circle cx="${fmt(sx(cx))}" cy="${fmt(sy(cy))}" r="${fmt(r)}" fill="#FEF2F2" stroke="#DC2626" stroke-width="${fmt(1.6 * u)}" stroke-dasharray="${fmt(4 * u)} ${fmt(2 * u)}" />`,
        `<text x="${fmt(sx(cx))}" y="${fmt(sy(cy))}" text-anchor="middle" dominant-baseline="central" font-size="${fmt(9 * u)}" font-weight="700" fill="#B91C1C">Ø${Math.round(r * 2)}</text>`
      );
    } else if (c.shape === 'arch' || c.shape === 'oval') {
      const pts = getCutoutOutlinePointsMm(c, L, B, 24)
        .map(([px, py]) => `${fmt(sx(L / 2 + px))},${fmt(sy(B / 2 + py))}`)
        .join(' ');
      svgParts.push(`<polygon points="${pts}" fill="#FEF2F2" stroke="#DC2626" stroke-width="${fmt(1.6 * u)}" />`);
    } else {
      svgParts.push(
        `<rect x="${fmt(sx(cx - c.widthMm / 2))}" y="${fmt(sy(cy + c.heightMm / 2))}" width="${fmt(c.widthMm)}" height="${fmt(c.heightMm)}" fill="#FEF2F2" stroke="#DC2626" stroke-width="${fmt(1.6 * u)}" />`,
        `<text x="${fmt(sx(cx))}" y="${fmt(sy(cy))}" text-anchor="middle" dominant-baseline="central" font-size="${fmt(9 * u)}" font-weight="700" fill="#B91C1C">${Math.round(c.widthMm)}×${Math.round(c.heightMm)}</text>`
      );
    }
  }

  // CSG interior holes
  for (const ring of csgHoles) {
    const pts = ring.map(([px, py]) => `${fmt(sx(px))},${fmt(sy(py))}`).join(' ');
    svgParts.push(`<polygon points="${pts}" fill="#FEF2F2" stroke="#DC2626" stroke-width="${fmt(1.5 * u)}" />`);
  }

  // CNC drill holes with crosshairs & index tags
  map.holes.forEach((h, idx) => {
    const hx = sx(h.xMm);
    const hy = sy(h.yMm);
    const r = Math.max(h.diameterMm * 0.5, 3.2 * u);
    const stroke =
      h.face === 'Krawędź' ? '#059669' : h.diameterMm >= 25 ? '#D97706' : '#0284C7';
    svgParts.push(
      `<circle cx="${fmt(hx)}" cy="${fmt(hy)}" r="${fmt(r)}" fill="${stroke}" fill-opacity="0.18" stroke="${stroke}" stroke-width="${fmt(1.4 * u)}" />`,
      `<line x1="${fmt(hx - r - 3 * u)}" y1="${fmt(hy)}" x2="${fmt(hx + r + 3 * u)}" y2="${fmt(hy)}" stroke="${stroke}" stroke-width="${fmt(0.8 * u)}" />`,
      `<line x1="${fmt(hx)}" y1="${fmt(hy - r - 3 * u)}" x2="${fmt(hx)}" y2="${fmt(hy + r + 3 * u)}" stroke="${stroke}" stroke-width="${fmt(0.8 * u)}" />`
    );
    if (map.holes.length <= 24) {
      svgParts.push(
        `<text x="${fmt(hx + r + 4 * u)}" y="${fmt(hy - 2 * u)}" font-size="${fmt(8.2 * u)}" font-weight="700" fill="#0F172A" font-family="monospace">#${idx + 1} Ø${fmt(h.diameterMm, 0)}</text>`
      );
    }
  });

  // Top overall width dimension (L)
  svgParts.push(
    `<line x1="${fmt(sx(0))}" y1="${fmt(sy(B))}" x2="${fmt(sx(0))}" y2="${fmt(overallYTop - 6 * u)}" stroke="#64748B" stroke-width="${fmt(0.9 * u)}" />`,
    `<line x1="${fmt(sx(L))}" y1="${fmt(sy(B))}" x2="${fmt(sx(L))}" y2="${fmt(overallYTop - 6 * u)}" stroke="#64748B" stroke-width="${fmt(0.9 * u)}" />`,
    `<line x1="${fmt(sx(0))}" y1="${fmt(overallYTop)}" x2="${fmt(sx(L))}" y2="${fmt(overallYTop)}" stroke="#0F172A" stroke-width="${fmt(1.5 * u)}" />`,
    `<text x="${fmt(sx(L / 2))}" y="${fmt(overallYTop - 5 * u)}" text-anchor="middle" font-size="${fmt(11.5 * u)}" font-weight="700" fill="#0F172A" font-family="monospace">${fmt(L, 1)} mm</text>`
  );

  // Top X chain dimension for drill stations (when <= 10 stations)
  if (xStations.length > 2 && xStations.length <= 10) {
    for (let i = 0; i < xStations.length - 1; i++) {
      const a = xStations[i];
      const b = xStations[i + 1];
      const seg = b - a;
      if (seg < 2) continue;
      svgParts.push(
        `<line x1="${fmt(sx(a))}" y1="${fmt(chainYTop)}" x2="${fmt(sx(b))}" y2="${fmt(chainYTop)}" stroke="#0284C7" stroke-width="${fmt(1.0 * u)}" />`,
        `<line x1="${fmt(sx(a))}" y1="${fmt(chainYTop - 4 * u)}" x2="${fmt(sx(a))}" y2="${fmt(chainYTop + 4 * u)}" stroke="#0284C7" stroke-width="${fmt(1.1 * u)}" />`,
        `<line x1="${fmt(sx(b))}" y1="${fmt(chainYTop - 4 * u)}" x2="${fmt(sx(b))}" y2="${fmt(chainYTop + 4 * u)}" stroke="#0284C7" stroke-width="${fmt(1.1 * u)}" />`
      );
      if (seg >= 22 * u) {
        svgParts.push(
          `<text x="${fmt(sx((a + b) / 2))}" y="${fmt(chainYTop - 4 * u)}" text-anchor="middle" font-size="${fmt(8.5 * u)}" font-weight="600" fill="#0369A1" font-family="monospace">${fmt(seg, 1)}</text>`
        );
      }
    }
  }

  // Left overall height dimension (B)
  svgParts.push(
    `<line x1="${fmt(sx(0))}" y1="${fmt(sy(0))}" x2="${fmt(overallXLeft - 6 * u)}" y2="${fmt(sy(0))}" stroke="#64748B" stroke-width="${fmt(0.9 * u)}" />`,
    `<line x1="${fmt(sx(0))}" y1="${fmt(sy(B))}" x2="${fmt(overallXLeft - 6 * u)}" y2="${fmt(sy(B))}" stroke="#64748B" stroke-width="${fmt(0.9 * u)}" />`,
    `<line x1="${fmt(overallXLeft)}" y1="${fmt(sy(0))}" x2="${fmt(overallXLeft)}" y2="${fmt(sy(B))}" stroke="#0F172A" stroke-width="${fmt(1.5 * u)}" />`,
    `<text x="${fmt(overallXLeft - 6 * u)}" y="${fmt(sy(B / 2))}" text-anchor="middle" font-size="${fmt(11.5 * u)}" font-weight="700" fill="#0F172A" font-family="monospace" transform="rotate(-90 ${fmt(overallXLeft - 6 * u)} ${fmt(sy(B / 2))})">${fmt(B, 1)} mm</text>`
  );

  // Left Y chain dimension for drill stations (when <= 10 stations)
  if (yStations.length > 2 && yStations.length <= 10) {
    for (let i = 0; i < yStations.length - 1; i++) {
      const a = yStations[i];
      const b = yStations[i + 1];
      const seg = b - a;
      if (seg < 2) continue;
      svgParts.push(
        `<line x1="${fmt(chainXLeft)}" y1="${fmt(sy(a))}" x2="${fmt(chainXLeft)}" y2="${fmt(sy(b))}" stroke="#0284C7" stroke-width="${fmt(1.0 * u)}" />`,
        `<line x1="${fmt(chainXLeft - 4 * u)}" y1="${fmt(sy(a))}" x2="${fmt(chainXLeft + 4 * u)}" y2="${fmt(sy(a))}" stroke="#0284C7" stroke-width="${fmt(1.1 * u)}" />`,
        `<line x1="${fmt(chainXLeft - 4 * u)}" y1="${fmt(sy(b))}" x2="${fmt(chainXLeft + 4 * u)}" y2="${fmt(sy(b))}" stroke="#0284C7" stroke-width="${fmt(1.1 * u)}" />`
      );
      if (seg >= 22 * u) {
        const my = sy((a + b) / 2);
        svgParts.push(
          `<text x="${fmt(chainXLeft - 5 * u)}" y="${fmt(my)}" text-anchor="middle" font-size="${fmt(8.5 * u)}" font-weight="600" fill="#0369A1" font-family="monospace" transform="rotate(-90 ${fmt(chainXLeft - 5 * u)} ${fmt(my)})">${fmt(seg, 1)}</text>`
        );
      }
    }
  }

  // Origin datum marker G54 (0,0)
  svgParts.push(
    `<circle cx="${fmt(sx(0))}" cy="${fmt(sy(0))}" r="${fmt(4.5 * u)}" fill="#DC2626" />`,
    `<text x="${fmt(sx(0) + 7 * u)}" y="${fmt(sy(0) + 14 * u)}" font-size="${fmt(8.5 * u)}" font-weight="700" fill="#DC2626" font-family="monospace">G54 (0,0)</text>`,
    '</svg>'
  );
  return svgParts.join('');
}

/**
 * Generates a 2-view carpentry beam technical drawing SVG (Front Elevation + Section)
 * displaying exact miter saw cut angles, birdsmouth notches, and 3D joinery pockets.
 */
function buildTimberBeamCardSvg(part: FurniturePart): string {
  const dims = [part.width, part.height, part.depth].sort((a, b) => b - a);
  const L = Math.max(100, dims[0]);
  const H = Math.max(20, dims[1]);
  const W = Math.max(20, dims[2]);

  const startDeg = part.beamCutStartDeg ?? 0;
  const endDeg = part.beamCutEndDeg ?? 0;
  const startTan = Math.tan((startDeg * Math.PI) / 180);
  const endTan = Math.tan((endDeg * Math.PI) / 180);
  const startShift = Math.max(-L * 0.2, Math.min(L * 0.2, H * startTan));
  const endShift = Math.max(-L * 0.2, Math.min(L * 0.2, H * endTan));

  // Scale beam visually so long 4000×140 rafters remain clearly legible on A4 paper
  const drawW = 640;
  const drawH = Math.max(74, Math.min(130, (H / L) * drawW * 2.2));
  const pxPerMmX = drawW / L;
  const ox = 85;
  const oy = 95;
  const secX = ox + drawW + 55;
  const secW = Math.max(44, Math.min(82, (W / H) * drawH));

  const x0Top = ox + Math.max(0, startShift) * pxPerMmX;
  const x0Bot = ox + Math.max(0, -startShift) * pxPerMmX;
  const x1Top = ox + drawW - Math.max(0, -endShift) * pxPerMmX;
  const x1Bot = ox + drawW - Math.max(0, endShift) * pxPerMmX;

  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 270" style="width:100%;height:100%;max-height:105mm;background:#FFFFFF;">`,
    // Beam main elevation polygon with true start/end saw angles
    `<polygon points="${fmt(x0Bot)},${fmt(oy + drawH)} ${fmt(x1Bot)},${fmt(oy + drawH)} ${fmt(x1Top)},${fmt(oy)} ${fmt(x0Top)},${fmt(oy)}" fill="#FEF3C7" stroke="#0F172A" stroke-width="2" />`,
    // Centerline
    `<line x1="${ox - 16}" y1="${fmt(oy + drawH / 2)}" x2="${ox + drawW + 16}" y2="${fmt(oy + drawH / 2)}" stroke="#94A3B8" stroke-width="1" stroke-dasharray="8 4" />`,
  ];

  // Draw joinery notches/mortises/dovetails/birdsmouth directly along the beam elevation
  for (const j of part.joinery ?? []) {
    const startMm =
      j.end === 'start'
        ? 0
        : j.end === 'end'
          ? Math.max(0, L - j.lengthMm)
          : Math.max(0, L * 0.5 + (j.offsetMm ?? 0) - j.lengthMm * 0.5);
    const jx = ox + startMm * pxPerMmX;
    const jw = Math.max(12, j.lengthMm * pxPerMmX);
    const jh = Math.max(12, Math.min(drawH * 0.78, (j.depthMm / H) * drawH));
    const isBottom = j.face === 'bottom' || j.face === 'back' || j.kind === 'birdsmouth';
    const jy = isBottom ? oy + drawH - jh : oy;

    if (j.kind === 'birdsmouth') {
      out.push(
        `<polygon points="${fmt(jx)},${fmt(oy + drawH)} ${fmt(jx + jw)},${fmt(oy + drawH)} ${fmt(jx + jw * 0.35)},${fmt(oy + drawH - jh)}" fill="#FFFFFF" stroke="#DC2626" stroke-width="2" />`
      );
    } else if (j.kind === 'dovetail_notch' || j.kind === 'dovetail_tenon') {
      const flare = Math.min(8, jw * 0.22);
      const pts = isBottom
        ? `${fmt(jx + flare)},${fmt(oy + drawH)} ${fmt(jx + jw - flare)},${fmt(oy + drawH)} ${fmt(jx + jw)},${fmt(oy + drawH - jh)} ${fmt(jx)},${fmt(oy + drawH - jh)}`
        : `${fmt(jx + flare)},${fmt(oy)} ${fmt(jx + jw - flare)},${fmt(oy)} ${fmt(jx + jw)},${fmt(oy + jh)} ${fmt(jx)},${fmt(oy + jh)}`;
      out.push(
        `<polygon points="${pts}" fill="#FEE2E2" stroke="#DC2626" stroke-width="1.8" />`
      );
    } else if (j.kind === 'mortise') {
      out.push(
        `<rect x="${fmt(jx)}" y="${fmt(oy + drawH * 0.28)}" width="${fmt(jw)}" height="${fmt(drawH * 0.44)}" fill="#DBEAFE" stroke="#0284C7" stroke-width="1.8" stroke-dasharray="4 2" />`
      );
    } else if (j.kind === 'tenon') {
      out.push(
        `<rect x="${fmt(jx)}" y="${fmt(oy)}" width="${fmt(jw)}" height="${fmt(jh * 0.55)}" fill="#FFFFFF" stroke="#DC2626" stroke-width="1.6" />`,
        `<rect x="${fmt(jx)}" y="${fmt(oy + drawH - jh * 0.55)}" width="${fmt(jw)}" height="${fmt(jh * 0.55)}" fill="#FFFFFF" stroke="#DC2626" stroke-width="1.6" />`
      );
    } else {
      out.push(
        `<rect x="${fmt(jx)}" y="${fmt(jy)}" width="${fmt(jw)}" height="${fmt(jh)}" fill="#FFFFFF" stroke="#DC2626" stroke-width="1.8" />`
      );
    }
    out.push(
      `<text x="${fmt(jx + jw / 2)}" y="${fmt(oy + drawH + 22)}" text-anchor="middle" font-size="10" font-weight="700" fill="#B91C1C" font-family="monospace">${Math.round(startMm)}..${Math.round(startMm + j.lengthMm)} (${j.depthMm}mm)</text>`
    );
  }

  // Overall length dimension line (top)
  out.push(
    `<line x1="${ox}" y1="${oy - 36}" x2="${ox + drawW}" y2="${oy - 36}" stroke="#0F172A" stroke-width="1.5" />`,
    `<line x1="${ox}" y1="${oy}" x2="${ox}" y2="${oy - 44}" stroke="#64748B" stroke-width="1" />`,
    `<line x1="${ox + drawW}" y1="${oy}" x2="${ox + drawW}" y2="${oy - 44}" stroke="#64748B" stroke-width="1" />`,
    `<text x="${fmt(ox + drawW / 2)}" y="${oy - 43}" text-anchor="middle" font-size="13" font-weight="700" fill="#0F172A" font-family="monospace">Długość całkowita L = ${Math.round(L)} mm</text>`,
    // Start & end miter saw angle badges
    `<rect x="${ox - 10}" y="${oy - 26}" width="118" height="20" rx="4" fill="#EFF6FF" stroke="#0284C7" stroke-width="1" />`,
    `<text x="${ox + 49}" y="${oy - 12}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#0369A1" font-family="monospace">Piła A: ${fmt(startDeg, 1)}° (${fmt(90 + startDeg, 1)}°)</text>`,
    `<rect x="${ox + drawW - 108}" y="${oy - 26}" width="118" height="20" rx="4" fill="#EFF6FF" stroke="#0284C7" stroke-width="1" />`,
    `<text x="${ox + drawW - 49}" y="${oy - 12}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#0369A1" font-family="monospace">Piła B: ${fmt(endDeg, 1)}° (${fmt(90 + endDeg, 1)}°)</text>`,
    // Cross-section view on right (B x H)
    `<rect x="${fmt(secX)}" y="${fmt(oy)}" width="${fmt(secW)}" height="${fmt(drawH)}" fill="#FDE68A" stroke="#0F172A" stroke-width="2" />`,
    `<line x1="${fmt(secX)}" y1="${fmt(oy)}" x2="${fmt(secX + secW)}" y2="${fmt(oy + drawH)}" stroke="#B45309" stroke-width="0.9" stroke-opacity="0.5" />`,
    `<line x1="${fmt(secX + secW)}" y1="${fmt(oy)}" x2="${fmt(secX)}" y2="${fmt(oy + drawH)}" stroke="#B45309" stroke-width="0.9" stroke-opacity="0.5" />`,
    `<text x="${fmt(secX + secW / 2)}" y="${oy - 10}" text-anchor="middle" font-size="11" font-weight="700" fill="#0F172A" font-family="monospace">Przekrój</text>`,
    `<text x="${fmt(secX + secW / 2)}" y="${fmt(oy + drawH + 18)}" text-anchor="middle" font-size="11" font-weight="700" fill="#0F172A" font-family="monospace">${Math.round(W)} × ${Math.round(H)} mm</text>`,
    '</svg>'
  );

  return out.join('');
}

/**
 * Generates and opens a print-ready multi-page A4 Landscape Workshop Part Cards PDF:
 * one dedicated technical drawing sheet per furniture board AND per timber beam/rafter.
 */
export function buildWorkshopPartCardsHtml(
  project: FurnitureProject,
  cutSpecs: Map<string, CarpentryCutSpec>,
  preEdgeBandingMode = false
): string {
  const parts = project.parts.filter(
    (p) => !p.hidden && !isCatalogHardwarePart(p) && p.kind !== 'appliance'
  );
  const dateStr = new Date().toLocaleDateString('pl-PL');

  const pagesHtml = parts
    .map((part, idx) => {
      const meta = getMaterialMeta(part.materialId);
      const isTimber = isLinearStockPart(part) || part.kind === 'profile';
      const weightKg = computePartWeightKg(part);
      const hw = getCatalogHardwareBySku(part.catalogHardwareSku);
      const partNo = `#${String(idx + 1).padStart(2, '0')}`;

      if (isTimber) {
        const dims = [part.width, part.height, part.depth].sort((a, b) => b - a);
        const volM3 = (dims[0] * dims[1] * dims[2]) / 1e9;
        const startDeg = part.beamCutStartDeg ?? 0;
        const endDeg = part.beamCutEndDeg ?? 0;
        const svg = buildTimberBeamCardSvg(part);
        const joineryRows = (part.joinery ?? [])
          .map(
            (j, jIdx) => `<tr>
              <td>${jIdx + 1}</td>
              <td><strong>${esc(JOINERY_LABELS_PL[j.kind] || j.kind)}</strong></td>
              <td>${j.end === 'start' ? 'Początek (A)' : j.end === 'end' ? 'Koniec (B)' : `Środek (${j.offsetMm ?? 0} mm)`}</td>
              <td>${j.face}</td>
              <td class="mono">${j.lengthMm} × ${j.depthMm} mm${j.widthMm ? ` (szer. ${j.widthMm})` : ''}</td>
            </tr>`
          )
          .join('');

        return `<section class="sheet">
          <header class="titleblock">
            <div class="tb-main">
              <div class="tb-badge timber">KARTA BELKI CIESIELSKIEJ ${partNo} / ${parts.length}</div>
              <h1>${esc(part.name)}</h1>
              <div class="tb-sub">Projekt: <strong>${esc(project.name)}</strong>${part.groupId ? ` · Zespół: ${esc(part.groupId)}` : ''} · Data: ${dateStr}</div>
            </div>
            <div class="tb-grid">
              <div><span>Materiał</span><strong>${esc(meta.name)}</strong></div>
              <div><span>Przekrój × Długość</span><strong class="mono">${Math.round(dims[2])} × ${Math.round(dims[1])} × ${Math.round(dims[0])} mm</strong></div>
              <div><span>Kąty piły ukośnicy</span><strong class="mono">A: ${fmt(startDeg, 1)}° | B: ${fmt(endDeg, 1)}°</strong></div>
              <div><span>Objętość / Masa</span><strong class="mono">${volM3.toFixed(4)} m³ / ${weightKg.toFixed(1)} kg</strong></div>
            </div>
          </header>
          <div class="drawing-box">${svg}</div>
          <div class="meta-row">
            <div class="meta-card">
              <h3>Złącza ciesielskie i wręby (${part.joinery?.length ?? 0})</h3>
              ${
                joineryRows
                  ? `<table><thead><tr><th>Lp</th><th>Typ złącza</th><th>Położenie</th><th>Strona</th><th>Wymiary obróbki</th></tr></thead><tbody>${joineryRows}</tbody></table>`
                  : `<p class="empty">Brak wrębów — cięcie proste / kątowe według nastaw piły A i B.</p>`
              }
            </div>
            <div class="meta-card narrow">
              <h3>Okucie katalogowe & kontrola</h3>
              ${
                hw
                  ? `<div class="sku-box"><strong>${esc(hw.brand)} ${esc(hw.sku)}</strong><div>${esc(hw.name)}</div><div class="sku-rule">${esc(hw.clearanceRuleSummary)}</div></div>`
                  : `<p class="empty">Brak przypisanego złącza katalogowego (Simpson / Rothoblaas).</p>`
              }
              <ul class="checklist">
                <li>☐ Sprawdzono długość i przekrój ${Math.round(dims[2])}×${Math.round(dims[1])} mm</li>
                <li>☐ Ustawiono kąt ukośnicy A (${fmt(startDeg, 1)}°) i B (${fmt(endDeg, 1)}°)</li>
                <li>☐ Wykonano wręby / czopy i oznaczono numerem ${partNo}</li>
              </ul>
            </div>
          </div>
        </section>`;
      }

      // Furniture panel / board technical card
      const map = extractBoardDrillingMap(part, project.parts, project.fasteners, {
        preEdgeBandingMode,
      });
      const spec = cutSpecs.get(part.id);
      const svg = buildBoardCardSvg(map, spec);
      const eb = part.edgeBanding;
      const ebSummary = spec?.edgeBandingLabel && spec.edgeBandingLabel !== 'Brak'
        ? spec.edgeBandingLabel
        : eb && eb.thicknessMm > 0
          ? `${eb.thicknessMm} mm`
          : 'Brak';
      const nettoLabel = spec
        ? `${spec.grainLenMm} × ${spec.crossWidMm} mm`
        : `${fmt(map.faceWidthMm, 1)} × ${fmt(map.faceHeightMm, 1)} mm`;
      const sawLabel = spec
        ? `${spec.sawLenMm} × ${spec.sawWidMm} mm`
        : `${fmt(map.faceWidthMm, 1)} × ${fmt(map.faceHeightMm, 1)} mm`;

      const holeRows = map.holes
        .slice(0, 18)
        .map(
          (h, hIdx) => `<tr>
            <td class="mono">#${hIdx + 1}</td>
            <td class="mono">${fmt(h.xMm, 1)}</td>
            <td class="mono">${fmt(h.yMm, 1)}</td>
            <td class="mono">Ø${fmt(h.diameterMm, 1)} × ${fmt(h.depthMm, 1)}</td>
            <td>${esc(h.face)}</td>
            <td>${esc(h.label)}</td>
          </tr>`
        )
        .join('');

      return `<section class="sheet">
        <header class="titleblock">
          <div class="tb-main">
            <div class="tb-badge board">KARTA FORMATKI CNC ${partNo} / ${parts.length}</div>
            <h1>${esc(part.name)}</h1>
            <div class="tb-sub">Projekt: <strong>${esc(project.name)}</strong>${part.groupId ? ` · Zespół: ${esc(part.groupId)}` : ''} · Tryb CNC: ${preEdgeBandingMode ? 'Przed okleiną (nesting)' : 'Wymiar gotowy (netto)'} · Data: ${dateStr}</div>
          </div>
          <div class="tb-grid">
            <div><span>Materiał / Grubość</span><strong>${esc(meta.name)} (${map.thicknessMm} mm)</strong></div>
            <div><span>Wymiar gotowy (netto)</span><strong class="mono">${nettoLabel}</strong></div>
            <div><span>Wymiar cięcia (piła)</span><strong class="mono">${sawLabel}</strong></div>
            <div><span>Okleina ABS / Masa</span><strong>${esc(ebSummary)} · ${weightKg.toFixed(1)} kg</strong></div>
          </div>
        </header>
        <div class="drawing-box">${svg}</div>
        <div class="meta-row">
          <div class="meta-card">
            <h3>Tabela wierceń CNC (${map.holes.length} otw., baza G54 lewy-dolny róg)</h3>
            ${
              holeRows
                ? `<table><thead><tr><th>Nr</th><th>X [mm]</th><th>Y [mm]</th><th>Śr. × Gł.</th><th>Strona</th><th>Opis</th></tr></thead><tbody>${holeRows}</tbody></table>`
                : `<p class="empty">Brak wierceń CNC na tej formatce.</p>`
            }
            ${map.holes.length > 18 ? `<p class="empty">… oraz ${map.holes.length - 18} kolejnych otworów (komplet w programie CNC .mpr/.cix/.nc).</p>` : ''}
          </div>
          <div class="meta-card narrow">
            <h3>Obróbki dodatkowe & okucia</h3>
            <ul class="ops">
              <li>Kierunek słojów: <strong>${isMaterialGrainDirectional(part.materialId) ? (part.grainRotated ? 'Pionowy ↕' : 'Poziomy ↔') : 'Dowolny'}</strong></li>
              ${part.dadoGroove?.enabled ? `<li>Nut pod plecy HDF: <strong>${part.dadoGroove.widthMm} × ${part.dadoGroove.depthMm} mm</strong> (ods. ${part.dadoGroove.insetMm} mm)</li>` : ''}
              ${part.ledGroove?.enabled ? `<li>Frez pod profil LED: <strong>${part.ledGroove.widthMm} × ${part.ledGroove.depthMm} mm</strong></li>` : ''}
              ${part.miter45 && (part.miter45.left || part.miter45.right || part.miter45.top || part.miter45.bottom) ? `<li>Faza 45° (gerung): <strong>${[part.miter45.left && 'L', part.miter45.right && 'P', part.miter45.top && 'G', part.miter45.bottom && 'D'].filter(Boolean).join(', ')}</strong></li>` : ''}
              ${part.cutouts && part.cutouts.length > 0 ? `<li>Wycięcia: <strong>${part.cutouts.length} szt.</strong></li>` : ''}
            </ul>
            ${
              hw
                ? `<div class="sku-box"><strong>${esc(hw.brand)} ${esc(hw.sku)}</strong><div>${esc(hw.name)}</div><div class="sku-rule">${esc(hw.clearanceRuleSummary)}</div></div>`
                : ''
            }
          </div>
        </div>
      </section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="pl">
<head>
  <meta charset="UTF-8" />
  <title>Karty rysunkowe 2D — ${esc(project.name)}</title>
  <style>
    @page { size: A4 landscape; margin: 9mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #0F172A; background: #fff; }
    .sheet { page-break-after: always; display: flex; flex-direction: column; gap: 8px; height: 190mm; }
    .sheet:last-child { page-break-after: auto; }
    .titleblock { display: flex; justify-content: space-between; align-items: stretch; gap: 10px; border: 1.5px solid #0F172A; border-radius: 6px; padding: 7px 10px; background: #F8FAFC; }
    .tb-main { flex: 1; min-width: 0; }
    .tb-badge { display: inline-block; font-size: 9px; font-weight: 800; letter-spacing: 0.06em; padding: 2px 6px; border-radius: 4px; margin-bottom: 3px; }
    .tb-badge.board { background: #E0F2FE; color: #0369A1; border: 1px solid #7DD3FC; }
    .tb-badge.timber { background: #FEF3C7; color: #92400E; border: 1px solid #FCD34D; }
    h1 { margin: 0; font-size: 15px; line-height: 1.2; }
    .tb-sub { font-size: 10px; color: #475569; margin-top: 2px; }
    .tb-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 14px; border-left: 1px solid #CBD5E1; padding-left: 10px; font-size: 10px; }
    .tb-grid span { display: block; font-size: 8.5px; color: #64748B; text-transform: uppercase; letter-spacing: 0.04em; }
    .drawing-box { flex: 1; min-height: 92mm; border: 1px solid #CBD5E1; border-radius: 6px; padding: 4px; display: flex; align-items: center; justify-content: center; background: #FFFFFF; overflow: hidden; }
    .meta-row { display: flex; gap: 8px; min-height: 46mm; max-height: 58mm; }
    .meta-card { flex: 1.4; border: 1px solid #CBD5E1; border-radius: 6px; padding: 6px 8px; overflow: hidden; }
    .meta-card.narrow { flex: 0.9; background: #F8FAFC; }
    h3 { margin: 0 0 4px 0; font-size: 10.5px; color: #0F172A; border-bottom: 1px solid #E2E8F0; padding-bottom: 3px; }
    table { width: 100%; border-collapse: collapse; font-size: 9px; }
    th, td { border-bottom: 1px solid #E2E8F0; padding: 2px 4px; text-align: left; }
    th { background: #F1F5F9; font-weight: 700; color: #334155; }
    .mono { font-family: "JetBrains Mono", ui-monospace, monospace; }
    .empty { margin: 4px 0; font-size: 9.5px; color: #64748B; }
    .ops, .checklist { margin: 4px 0; padding-left: 14px; font-size: 9.5px; line-height: 1.45; }
    .checklist { list-style: none; padding-left: 0; margin-top: 6px; color: #334155; }
    .sku-box { margin-top: 5px; padding: 5px 7px; border-radius: 5px; border: 1px solid #F59E0B; background: #FFFBEB; font-size: 9px; line-height: 1.35; }
    .sku-rule { color: #78350F; margin-top: 2px; }
  </style>
</head>
<body>
${pagesHtml || '<p style="padding:20px;font-family:sans-serif;">Brak elementów do wydrukowania.</p>'}
</body>
</html>`;
}

export function printWorkshopPartCardsPdf(
  project: FurnitureProject,
  cutSpecs: Map<string, CarpentryCutSpec>,
  preEdgeBandingMode = false
): void {
  const html = buildWorkshopPartCardsHtml(project, cutSpecs, preEdgeBandingMode);
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument;
  if (doc) {
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => iframe.remove(), 1500);
    }, 280);
  } else {
    iframe.remove();
  }
}
