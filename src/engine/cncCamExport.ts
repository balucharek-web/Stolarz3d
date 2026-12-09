import {
  CncToolDefinition,
  FurnitureProject,
  getMaterialMeta,
} from '../types/furniture';
import {
  pickDrillToolFromMagazine,
  pickEndmillFromMagazine,
  resolveCncMagazine,
} from './cncSimulator';
import {
  extractBoardDrillingMap,
  getBoardCustomHoles2D,
  getBoardOutline2D,
  getDadoGrooveLine2D,
  getLedGrooveLine2D,
  type BoardDrillingMap,
} from './documentation';
import { getCutoutOutlinePointsMm } from './geometry';
import { offsetPolygonOutward2D } from './carpentry';
import {
  isCatalogHardwarePart,
  isMaterialGrainDirectional,
  type CarpentryCutSpec,
} from './nesting';

function ringSignedArea2(pts: [number, number][]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    s += x1 * y2 - x2 * y1;
  }
  return s;
}

function cleanClosedRing(pts: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [x, y] of pts) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(x - prev[0], y - prev[1]) > 0.05) {
      out.push([x, y]);
    }
  }
  if (out.length > 2) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= 0.05) {
      out.pop();
    }
  }
  return out;
}

/** Ensures clockwise winding (negative signed area in XY) so right-hand compensation (CRC=2 / WRKR) cuts INSIDE a hole. */
function ensureRingCW(pts: [number, number][]): [number, number][] {
  const clean = cleanClosedRing(pts);
  if (clean.length < 3) return clean;
  return ringSignedArea2(clean) > 0 ? [...clean].reverse() : clean;
}

/** Ensures counter-clockwise winding (positive signed area in XY) so right-hand compensation (CRC=2 / WRKR) cuts OUTSIDE a part perimeter. */
function ensureRingCCW(pts: [number, number][]): [number, number][] {
  const clean = cleanClosedRing(pts);
  if (clean.length < 3) return clean;
  return ringSignedArea2(clean) < 0 ? [...clean].reverse() : clean;
}

/** Offsets a closed 2D ring by deltaMm (+outward, -inward) with safe fallback if the pocket is smaller than the tool diameter. */
function safeOffsetCncRing(pts: [number, number][], deltaMm: number): [number, number][] {
  const ccw = ensureRingCCW(pts);
  if (ccw.length < 3 || Math.abs(deltaMm) < 1e-4) return ccw;
  const off = cleanClosedRing(offsetPolygonOutward2D(ccw, deltaMm));
  if (off.length >= 3 && Math.abs(ringSignedArea2(off)) > 2) {
    return off;
  }
  return ccw;
}

export type CncMachineFormat = 'mpr' | 'cix' | 'nc';
export type SawOptimizerFormat = 'rozkroj_pl' | 'cutlist_optimizer' | 'opticut';

function sanitizeFileSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'element';
}

function fmt(n: number): string {
  return (Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, '');
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/* ==================== PURE-TS UNCOMPRESSED ZIP (STORE MODE, CRC32) ==================== */

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function buildZipBlob(entries: Array<{ name: string; content: string }>): Blob {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const dataBytes = encoder.encode(entry.content);
    const crc = crc32(dataBytes);

    // Local file header (30 bytes + name)
    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // compression: store
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lh.set(nameBytes, 30);

    localParts.push(lh, dataBytes);

    // Central directory header (46 bytes + name)
    const ch = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);
    centralParts.push(ch);

    offset += lh.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const blobParts: BlobPart[] = [
    ...localParts.map((u) => u.buffer as ArrayBuffer),
    ...centralParts.map((u) => u.buffer as ArrayBuffer),
    eocd.buffer as ArrayBuffer,
  ];
  return new Blob(blobParts, { type: 'application/zip' });
}

/* ==================== 1. HOMAG WOODWOP (.mpr) ==================== */

export function generateWoodWopMpr(map: BoardDrillingMap, projectName: string): string {
  const L = map.faceWidthMm;
  const B = map.faceHeightMm;
  const D = map.thicknessMm;
  const lines: string[] = [];

  const hasTwoSides =
    map.holes.some((h) => h.face === 'Lico') &&
    map.holes.some((h) => h.face === 'Tył/Wnętrze');

  lines.push('[H');
  lines.push('VERSION="4.0 Alpha"');
  lines.push('WW="6.0"');
  lines.push('OP="1"');
  lines.push('FM="1"');
  lines.push('ML="2000"');
  lines.push('MAT="WEEKE"');
  lines.push(`IN="${projectName.replace(/"/g, '')} - ${map.part.name.replace(/"/g, '')}"`);
  if (hasTwoSides) {
    lines.push('KM="UWAGA: OBROBKA DWUSTRONNA - OTWORY NA STRONIE LICO ORAZ TYL/WNETRZE (WYMAGA OBROTU PLYTY!)"');
  }
  lines.push('');
  lines.push('[001');
  lines.push(`L="${fmt(L)}"`);
  lines.push('KM="Dlugosc formatki (X)"');
  lines.push(`B="${fmt(B)}"`);
  lines.push('KM="Szerokosc formatki (Y)"');
  lines.push(`D="${fmt(D)}"`);
  lines.push('KM="Grubosc plyty (Z)"');
  lines.push('');
  lines.push('<100 \\WerkStck\\');
  lines.push('LA="L"');
  lines.push('BR="B"');
  lines.push('DI="D"');
  lines.push('FNX="0"');
  lines.push('FNY="0"');
  lines.push('AX="0"');
  lines.push('AY="0"');
  lines.push('');

  // Collect WoodWOP contour definitions (]1, ]2, ...) & matching <105 \Konturfraesen\ macros
  const contourDefLines: string[] = [];
  const contourOpLines: string[] = [];
  let contourIdx = 1;

  const registerWoodWopContour = (
    rawPts: [number, number][],
    side: 'inside' | 'outside',
    comment: string
  ) => {
    // Inside cutout -> CW with WRKR (tool right of travel = inside hole)
    // Outside outline -> CCW with WRKR (tool right of travel = outside part)
    const ring = side === 'inside' ? ensureRingCW(rawPts) : ensureRingCCW(rawPts);
    if (ring.length < 3) return;
    const cid = contourIdx++;
    contourDefLines.push(`]${cid}`);
    contourDefLines.push('$E0');
    contourDefLines.push('KP');
    contourDefLines.push(`X=${fmt(ring[0][0])}`);
    contourDefLines.push(`Y=${fmt(ring[0][1])}`);
    contourDefLines.push('Z=0.0');
    contourDefLines.push('KO=00');
    for (let i = 1; i <= ring.length; i++) {
      const [px, py] = ring[i % ring.length];
      contourDefLines.push(`$E${i}`);
      contourDefLines.push('KL');
      contourDefLines.push(`X=${fmt(px)}`);
      contourDefLines.push(`Y=${fmt(py)}`);
    }
    contourDefLines.push('');

    contourOpLines.push('<105 \\Konturfraesen\\');
    contourOpLines.push(`EA="${cid}:0"`);
    contourOpLines.push(`EE="${cid}:${ring.length}"`);
    contourOpLines.push('MDA="TAN"');
    contourOpLines.push('STUFEN="0"');
    contourOpLines.push('RK="WRKR"');
    contourOpLines.push('T_="101"');
    contourOpLines.push(`TI="${fmt(D + 1)}"`);
    contourOpLines.push('XY="100"');
    contourOpLines.push(`KM="${comment.replace(/"/g, '')}"`);
    contourOpLines.push('');
  };

  // Pre-register arch (true KA circular arc!) & oval cutouts, CSG customHoles, and sloped/custom outer contours
  for (const c of map.cutouts) {
    if (c.shape === 'arch') {
      // Exact CW contour with true WoodWOP KA arc for the semicircular arch top (no 24-segment faceting!)
      const cx = L / 2 + c.xMm;
      const cy = B / 2 + c.yMm;
      const r = Math.max(5, Math.min(c.widthMm / 2, c.heightMm));
      const x0 = cx - c.widthMm / 2;
      const x1 = cx + c.widthMm / 2;
      const yBot = cy - c.heightMm / 2;
      const yTop = cy + c.heightMm / 2;
      const ySpring = Math.max(yBot + 1, yTop - r);
      const cid = contourIdx++;
      contourDefLines.push(`]${cid}`);
      contourDefLines.push('$E0');
      contourDefLines.push('KP');
      contourDefLines.push(`X=${fmt(x0)}`);
      contourDefLines.push(`Y=${fmt(yBot)}`);
      contourDefLines.push('Z=0.0');
      contourDefLines.push('KO=00');
      contourDefLines.push('$E1');
      contourDefLines.push('KL');
      contourDefLines.push(`X=${fmt(x0)}`);
      contourDefLines.push(`Y=${fmt(ySpring)}`);
      contourDefLines.push('$E2');
      contourDefLines.push('KA');
      contourDefLines.push(`X=${fmt(x1)}`);
      contourDefLines.push(`Y=${fmt(ySpring)}`);
      contourDefLines.push(`R=${fmt(r)}`);
      contourDefLines.push('DS=3'); // CW arc
      contourDefLines.push('$E3');
      contourDefLines.push('KL');
      contourDefLines.push(`X=${fmt(x1)}`);
      contourDefLines.push(`Y=${fmt(yBot)}`);
      contourDefLines.push('$E4');
      contourDefLines.push('KL');
      contourDefLines.push(`X=${fmt(x0)}`);
      contourDefLines.push(`Y=${fmt(yBot)}`);
      contourDefLines.push('');

      contourOpLines.push('<105 \\Konturfraesen\\');
      contourOpLines.push(`EA="${cid}:0"`);
      contourOpLines.push(`EE="${cid}:4"`);
      contourOpLines.push('MDA="TAN"');
      contourOpLines.push('STUFEN="0"');
      contourOpLines.push('RK="WRKR"');
      contourOpLines.push('T_="101"');
      contourOpLines.push(`TI="${fmt(D + 1)}"`);
      contourOpLines.push('XY="100"');
      contourOpLines.push(`KM="Kontur wyciecia (luk KA): ${(c.label || 'Luk').replace(/"/g, '')}"`);
      contourOpLines.push('');
    } else if (c.shape === 'oval') {
      const cPts = getCutoutOutlinePointsMm(c, L, B, 32).map(
        ([px, py]): [number, number] => [L / 2 + px, B / 2 + py]
      );
      registerWoodWopContour(
        cPts,
        'inside',
        `Kontur wyciecia: ${c.label || 'Owal'}`
      );
    }
  }
  const csgHolesMpr = getBoardCustomHoles2D(map.part, L, B);
  csgHolesMpr.forEach((ring, idx) => {
    registerWoodWopContour(ring, 'inside', `Otwor wewnetrzny CSG #${idx + 1}`);
  });
  if (map.part.kind === 'sloped' || map.part.kind === 'custom') {
    const outerPoly = getBoardOutline2D(map.part, L, B);
    if (outerPoly.length >= 3) {
      registerWoodWopContour(outerPoly, 'outside', 'Kontur zewnetrzny skos / ksztalt 2D');
    }
  }

  if (contourDefLines.length > 0) {
    lines.push(...contourDefLines);
  }

  // Vertical & Horizontal drillings
  for (const h of map.holes) {
    if (h.face === 'Krawędź') {
      // Determine nearest edge for WoodWOP horizontal bore direction (XP / XM / YP / YM)
      const dLeft = h.xMm;
      const dRight = Math.max(0, L - h.xMm);
      const dBottom = h.yMm;
      const dTop = Math.max(0, B - h.yMm);
      const minDist = Math.min(dLeft, dRight, dBottom, dTop);
      let bm = 'XP';
      let xa = h.xMm;
      let ya = h.yMm;
      if (minDist === dLeft) {
        bm = 'XP';
        xa = 0;
      } else if (minDist === dRight) {
        bm = 'XM';
        xa = L;
      } else if (minDist === dBottom) {
        bm = 'YP';
        ya = 0;
      } else {
        bm = 'YM';
        ya = B;
      }
      lines.push('<103 \\BohrHoriz\\');
      lines.push(`XA="${fmt(xa)}"`);
      lines.push(`YA="${fmt(ya)}"`);
      lines.push(`ZA="${fmt(D / 2)}"`);
      lines.push(`DU="${fmt(h.diameterMm)}"`);
      lines.push(`TI="${fmt(h.depthMm)}"`);
      lines.push(`BM="${bm}"`);
      lines.push('AN="1"');
      lines.push(`KM="${h.label.replace(/"/g, '')}"`);
      lines.push('');
    } else {
      const bm = h.depthMm >= D ? 'LSU' : 'LS';
      lines.push('<102 \\BohrVert\\');
      lines.push(`XA="${fmt(h.xMm)}"`);
      lines.push(`YA="${fmt(h.yMm)}"`);
      lines.push(`BM="${bm}"`);
      lines.push(`TI="${fmt(Math.min(D + 2, h.depthMm))}"`);
      lines.push(`DU="${fmt(h.diameterMm)}"`);
      lines.push('AN="1"');
      lines.push(`KM="${h.label.replace(/"/g, '')} (${h.face})"`);
      lines.push('');
    }
  }

  // Dado groove (<109 \Nuten\)
  const dado = getDadoGrooveLine2D(map.part, map.thinAxis, L, B);
  if (dado && map.part.dadoGroove?.enabled) {
    lines.push('<109 \\Nuten\\');
    lines.push(`XA="${fmt(dado.x1)}"`);
    lines.push(`YA="${fmt(dado.y1)}"`);
    lines.push(`XE="${fmt(dado.x2)}"`);
    lines.push(`YE="${fmt(dado.y2)}"`);
    lines.push(`NB="${fmt(dado.widthMm)}"`);
    lines.push(`TI="${fmt(dado.depthMm)}"`);
    lines.push('RK="NOWRK"');
    lines.push('BM="MID"');
    lines.push('KM="Nut pod plecy HDF"');
    lines.push('');
  }

  // Recessed LED channel groove (<109 \Nuten\)
  const led = getLedGrooveLine2D(map.part, map.thinAxis, L, B);
  if (led && map.part.ledGroove?.enabled) {
    lines.push('<109 \\Nuten\\');
    lines.push(`XA="${fmt(led.x1)}"`);
    lines.push(`YA="${fmt(led.y1)}"`);
    lines.push(`XE="${fmt(led.x2)}"`);
    lines.push(`YE="${fmt(led.y2)}"`);
    lines.push(`NB="${fmt(led.widthMm)}"`);
    lines.push(`TI="${fmt(led.depthMm)}"`);
    lines.push('RK="NOWRK"');
    lines.push('BM="MID"');
    lines.push('KM="Frez pod profil LED"');
    lines.push('');
  }

  // Simple rectangular & circular cutouts (<112 \Tasche\ pocket / through cutout)
  for (const c of map.cutouts) {
    if (c.shape === 'arch' || c.shape === 'oval') continue;
    const cx = L / 2 + c.xMm;
    const cy = B / 2 + c.yMm;
    const cw = c.shape === 'circle' ? c.diameterMm ?? c.widthMm : c.widthMm;
    const ch = c.shape === 'circle' ? c.diameterMm ?? c.heightMm : c.heightMm;
    const rad = c.shape === 'circle' ? cw / 2 : 8;
    lines.push('<112 \\Tasche\\');
    lines.push(`XA="${fmt(cx)}"`);
    lines.push(`YA="${fmt(cy)}"`);
    lines.push(`LA="${fmt(cw)}"`);
    lines.push(`BR="${fmt(ch)}"`);
    lines.push(`RD="${fmt(rad)}"`);
    lines.push(`TI="${fmt(D + 1)}"`);
    lines.push('WI="0"');
    lines.push('T_="101"');
    lines.push(`KM="Wyciecie: ${(c.label || (c.shape === 'circle' ? 'Otwor okragly' : 'Prostokat')).replace(/"/g, '')}"`);
    lines.push('');
  }

  if (contourOpLines.length > 0) {
    lines.push(...contourOpLines);
  }

  lines.push('!');
  return lines.join('\r\n');
}

/* ==================== 2. BIESSE bSolid / BiesseWorks (.cix) ==================== */

export function generateBiesseCix(
  map: BoardDrillingMap,
  projectName: string,
  customMagazine?: CncToolDefinition[]
): string {
  const magazine = resolveCncMagazine(customMagazine);
  const routerTool = pickEndmillFromMagazine(8, magazine);
  const routerDiaFmt = fmt(routerTool.diameterMm);
  const L = map.faceWidthMm;
  const B = map.faceHeightMm;
  const D = map.thicknessMm;
  const lines: string[] = [];

  lines.push('BEGIN ID CID3');
  lines.push('  REL= 5.0');
  lines.push('END ID');
  lines.push('');
  lines.push('BEGIN MAINDATA');
  lines.push(`  LPX=${fmt(L)}`);
  lines.push(`  LPY=${fmt(B)}`);
  lines.push(`  LPZ=${fmt(D)}`);
  lines.push('  ORLST="1"');
  lines.push('  SIMMETRY=1');
  lines.push('  TLCHK=0');
  lines.push(`  TOOLING="${projectName.replace(/"/g, '')} - ${map.part.name.replace(/"/g, '')}"`);
  lines.push('  CUSTSTR=$B$KBsRug$');
  lines.push('  FCN=1.000000');
  lines.push('  XCUT=0');
  lines.push('  YCUT=0');
  lines.push('  JIGTH=0');
  lines.push('  CKOP=0');
  lines.push('  UNIQUE=0');
  lines.push('  MATERIAL="wood"');
  lines.push('END MAINDATA');
  lines.push('');

  let opIdx = 1;

  const hasTwoSidesBiesse =
    map.holes.some((h) => h.face === 'Lico') &&
    map.holes.some((h) => h.face === 'Tył/Wnętrze');

  for (const h of map.holes) {
    const isEdge = h.face === 'Krawędź';
    if (isEdge) {
      const dLeft = h.xMm;
      const dRight = Math.max(0, L - h.xMm);
      const dBottom = h.yMm;
      const dTop = Math.max(0, B - h.yMm);
      const minDist = Math.min(dLeft, dRight, dBottom, dTop);
      // BiesseWorks BH side coordinate convention:
      // SIDE=1 (Left -X face):  local X = distance along Y (h.yMm), entry at panel X=0
      // SIDE=2 (Top +Y face):   local X = distance along X (h.xMm), entry at panel Y=B
      // SIDE=3 (Right +X face): local X = distance along Y (h.yMm), entry at panel X=L
      // SIDE=4 (Bottom -Y face):local X = distance along X (h.xMm), entry at panel Y=0
      let side = 1;
      let bhX = 0;
      let bhY = Math.max(0, Math.min(B, h.yMm));
      if (minDist === dLeft) {
        side = 1;
        bhX = 0;
        bhY = Math.max(0, Math.min(B, h.yMm));
      } else if (minDist === dTop) {
        side = 2;
        bhX = Math.max(0, Math.min(L, h.xMm));
        bhY = B;
      } else if (minDist === dRight) {
        side = 3;
        bhX = L;
        bhY = Math.max(0, Math.min(B, h.yMm));
      } else {
        side = 4;
        bhX = Math.max(0, Math.min(L, h.xMm));
        bhY = 0;
      }
      lines.push('BEGIN MACRO');
      lines.push('  NAME=BH');
      lines.push(`  PARAM,NAME=ID,VALUE="BH_${opIdx++}"`);
      lines.push(`  PARAM,NAME=SIDE,VALUE=${side}`);
      lines.push('  PARAM,NAME=CRN,VALUE="1"');
      lines.push(`  PARAM,NAME=X,VALUE=${fmt(bhX)}`);
      lines.push(`  PARAM,NAME=Y,VALUE=${fmt(bhY)}`);
      lines.push(`  PARAM,NAME=Z,VALUE=${fmt(D / 2)}`);
      lines.push(`  PARAM,NAME=DP,VALUE=${fmt(h.depthMm)}`);
      lines.push(`  PARAM,NAME=DIA,VALUE=${fmt(h.diameterMm)}`);
      lines.push('  PARAM,NAME=THR,VALUE=NO');
      lines.push('  PARAM,NAME=OPT,VALUE=YES');
      lines.push('END MACRO');
      lines.push('');
    } else {
      // Biesse SIDE=0 (top face) vs SIDE=5 (bottom face) when two-sided boring is required!
      const biesseSide = hasTwoSidesBiesse && h.face === 'Tył/Wnętrze' ? 5 : 0;
      lines.push('BEGIN MACRO');
      lines.push('  NAME=BG');
      lines.push(`  PARAM,NAME=ID,VALUE="BG_${opIdx++}"`);
      lines.push(`  PARAM,NAME=SIDE,VALUE=${biesseSide}`);
      lines.push('  PARAM,NAME=CRN,VALUE="1"');
      lines.push(`  PARAM,NAME=X,VALUE=${fmt(h.xMm)}`);
      lines.push(`  PARAM,NAME=Y,VALUE=${fmt(h.yMm)}`);
      lines.push('  PARAM,NAME=Z,VALUE=0');
      lines.push(`  PARAM,NAME=DP,VALUE=${fmt(Math.min(D + 2, h.depthMm))}`);
      lines.push(`  PARAM,NAME=DIA,VALUE=${fmt(h.diameterMm)}`);
      lines.push(`  PARAM,NAME=THR,VALUE=${h.depthMm >= D ? 'YES' : 'NO'}`);
      lines.push('  PARAM,NAME=RTY,VALUE=rpNO');
      lines.push('  PARAM,NAME=OPT,VALUE=YES');
      lines.push('END MACRO');
      lines.push('');
    }
  }

  // Dado & LED grooves via CUT_G macro
  const grooves = [
    { line: getDadoGrooveLine2D(map.part, map.thinAxis, L, B), enabled: Boolean(map.part.dadoGroove?.enabled), tag: 'DADO' },
    { line: getLedGrooveLine2D(map.part, map.thinAxis, L, B), enabled: Boolean(map.part.ledGroove?.enabled), tag: 'LED' },
  ];
  for (const g of grooves) {
    if (!g.enabled || !g.line) continue;
    lines.push('BEGIN MACRO');
    lines.push('  NAME=CUT_G');
    lines.push(`  PARAM,NAME=ID,VALUE="${g.tag}_${opIdx++}"`);
    lines.push('  PARAM,NAME=SIDE,VALUE=0');
    lines.push('  PARAM,NAME=CRN,VALUE="1"');
    lines.push(`  PARAM,NAME=X,VALUE=${fmt(g.line.x1)}`);
    lines.push(`  PARAM,NAME=Y,VALUE=${fmt(g.line.y1)}`);
    lines.push(`  PARAM,NAME=XE,VALUE=${fmt(g.line.x2)}`);
    lines.push(`  PARAM,NAME=YE,VALUE=${fmt(g.line.y2)}`);
    lines.push(`  PARAM,NAME=DP,VALUE=${fmt(g.line.depthMm)}`);
    lines.push(`  PARAM,NAME=TH,VALUE=${fmt(g.line.widthMm)}`);
    lines.push('  PARAM,NAME=CRC,VALUE=0');
    lines.push('END MACRO');
    lines.push('');
  }

  // Internal cutouts via GEO + ROUT (strictly CW so CRC=2 right-hand compensation cuts strictly INSIDE)
  for (const c of map.cutouts) {
    const geoId = `CUT_${opIdx++}`;
    const cx = L / 2 + c.xMm;
    const cy = B / 2 + c.yMm;
    lines.push('BEGIN MACRO');
    lines.push('  NAME=GEO');
    lines.push(`  PARAM,NAME=ID,VALUE="${geoId}"`);
    lines.push('  PARAM,NAME=SIDE,VALUE=0');
    lines.push('  PARAM,NAME=CRN,VALUE="1"');
    lines.push(`  PARAM,NAME=DP,VALUE=${fmt(D + 1)}`);
    lines.push('END MACRO');

    if (c.shape === 'circle') {
      const r = (c.diameterMm ?? c.widthMm) / 2;
      lines.push('BEGIN MACRO');
      lines.push('  NAME=CIRCLE_CR');
      lines.push(`  PARAM,NAME=XC,VALUE=${fmt(cx)}`);
      lines.push(`  PARAM,NAME=YC,VALUE=${fmt(cy)}`);
      lines.push(`  PARAM,NAME=R,VALUE=${fmt(r)}`);
      lines.push('  PARAM,NAME=DIR,VALUE=dirCW');
      lines.push('END MACRO');
    } else if (c.shape === 'arch') {
      // Exact Biesse ARC_EP macro for semicircular arch top (CW winding so CRC=2 cuts INSIDE)
      const r = Math.max(5, Math.min(c.widthMm / 2, c.heightMm));
      const x0 = cx - c.widthMm / 2;
      const x1 = cx + c.widthMm / 2;
      const yBot = cy - c.heightMm / 2;
      const yTop = cy + c.heightMm / 2;
      const ySpring = Math.max(yBot + 1, yTop - r);
      lines.push('BEGIN MACRO');
      lines.push('  NAME=START_POINT');
      lines.push(`  PARAM,NAME=X,VALUE=${fmt(x0)}`);
      lines.push(`  PARAM,NAME=Y,VALUE=${fmt(yBot)}`);
      lines.push('END MACRO');
      lines.push('BEGIN MACRO');
      lines.push('  NAME=LINE_EP');
      lines.push(`  PARAM,NAME=XE,VALUE=${fmt(x0)}`);
      lines.push(`  PARAM,NAME=YE,VALUE=${fmt(ySpring)}`);
      lines.push('END MACRO');
      lines.push('BEGIN MACRO');
      lines.push('  NAME=ARC_EP');
      lines.push(`  PARAM,NAME=XE,VALUE=${fmt(x1)}`);
      lines.push(`  PARAM,NAME=YE,VALUE=${fmt(ySpring)}`);
      lines.push(`  PARAM,NAME=R,VALUE=${fmt(r)}`);
      lines.push('  PARAM,NAME=DIR,VALUE=dirCW');
      lines.push('END MACRO');
      lines.push('BEGIN MACRO');
      lines.push('  NAME=LINE_EP');
      lines.push(`  PARAM,NAME=XE,VALUE=${fmt(x1)}`);
      lines.push(`  PARAM,NAME=YE,VALUE=${fmt(yBot)}`);
      lines.push('END MACRO');
      lines.push('BEGIN MACRO');
      lines.push('  NAME=LINE_EP');
      lines.push(`  PARAM,NAME=XE,VALUE=${fmt(x0)}`);
      lines.push(`  PARAM,NAME=YE,VALUE=${fmt(yBot)}`);
      lines.push('END MACRO');
    } else if (c.shape === 'oval') {
      const cPts = ensureRingCW(
        getCutoutOutlinePointsMm(c, L, B, 32).map(([px, py]): [number, number] => [
          L / 2 + px,
          B / 2 + py,
        ])
      );
      if (cPts.length >= 3) {
        lines.push('BEGIN MACRO');
        lines.push('  NAME=START_POINT');
        lines.push(`  PARAM,NAME=X,VALUE=${fmt(cPts[0][0])}`);
        lines.push(`  PARAM,NAME=Y,VALUE=${fmt(cPts[0][1])}`);
        lines.push('END MACRO');
        for (let i = 1; i <= cPts.length; i++) {
          const [px, py] = cPts[i % cPts.length];
          lines.push('BEGIN MACRO');
          lines.push('  NAME=LINE_EP');
          lines.push(`  PARAM,NAME=XE,VALUE=${fmt(px)}`);
          lines.push(`  PARAM,NAME=YE,VALUE=${fmt(py)}`);
          lines.push('END MACRO');
        }
      }
    } else {
      const x0 = cx - c.widthMm / 2;
      const y0 = cy - c.heightMm / 2;
      const x1 = cx + c.widthMm / 2;
      const y1 = cy + c.heightMm / 2;
      // Strictly CW order: (x0,y0) -> (x0,y1) -> (x1,y1) -> (x1,y0) -> (x0,y0) so CRC=2 cuts INSIDE
      lines.push('BEGIN MACRO');
      lines.push('  NAME=START_POINT');
      lines.push(`  PARAM,NAME=X,VALUE=${fmt(x0)}`);
      lines.push(`  PARAM,NAME=Y,VALUE=${fmt(y0)}`);
      lines.push('END MACRO');
      for (const [tx, ty] of [
        [x0, y1],
        [x1, y1],
        [x1, y0],
        [x0, y0],
      ]) {
        lines.push('BEGIN MACRO');
        lines.push('  NAME=LINE_EP');
        lines.push(`  PARAM,NAME=XE,VALUE=${fmt(tx)}`);
        lines.push(`  PARAM,NAME=YE,VALUE=${fmt(ty)}`);
        lines.push('END MACRO');
      }
    }

    lines.push('BEGIN MACRO');
    lines.push('  NAME=ENDPATH');
    lines.push('END MACRO');
    lines.push('BEGIN MACRO');
    lines.push('  NAME=ROUT');
    lines.push(`  PARAM,NAME=ID,VALUE="ROUT_${opIdx++}"`);
    lines.push(`  PARAM,NAME=GID,VALUE="${geoId}"`);
    lines.push('  PARAM,NAME=SIDE,VALUE=0');
    lines.push(`  PARAM,NAME=DP,VALUE=${fmt(D + 1)}`);
    lines.push('  PARAM,NAME=CRC,VALUE=2');
    lines.push(`  PARAM,NAME=DIA,VALUE=${routerDiaFmt}`);
    lines.push('  PARAM,NAME=TIN,VALUE=1');
    lines.push('  PARAM,NAME=TOUT,VALUE=1');
    lines.push('  PARAM,NAME=LTI,VALUE=6');
    lines.push('  PARAM,NAME=LTO,VALUE=6');
    lines.push('  PARAM,NAME=THR,VALUE=YES');
    lines.push('END MACRO');
    lines.push('');
  }

  // Interior CSG polygon holes (customHoles) via GEO + ROUT (strictly CW for CRC=2 inside)
  const csgHolesBiesse = getBoardCustomHoles2D(map.part, L, B);
  for (const rawRing of csgHolesBiesse) {
    const ring = ensureRingCW(rawRing);
    if (ring.length < 3) continue;
    const geoId = `HOLE_${opIdx++}`;
    lines.push('BEGIN MACRO');
    lines.push('  NAME=GEO');
    lines.push(`  PARAM,NAME=ID,VALUE="${geoId}"`);
    lines.push('  PARAM,NAME=SIDE,VALUE=0');
    lines.push('  PARAM,NAME=CRN,VALUE="1"');
    lines.push(`  PARAM,NAME=DP,VALUE=${fmt(D + 1)}`);
    lines.push('END MACRO');
    lines.push('BEGIN MACRO');
    lines.push('  NAME=START_POINT');
    lines.push(`  PARAM,NAME=X,VALUE=${fmt(ring[0][0])}`);
    lines.push(`  PARAM,NAME=Y,VALUE=${fmt(ring[0][1])}`);
    lines.push('END MACRO');
    for (let i = 1; i <= ring.length; i++) {
      const [px, py] = ring[i % ring.length];
      lines.push('BEGIN MACRO');
      lines.push('  NAME=LINE_EP');
      lines.push(`  PARAM,NAME=XE,VALUE=${fmt(px)}`);
      lines.push(`  PARAM,NAME=YE,VALUE=${fmt(py)}`);
      lines.push('END MACRO');
    }
    lines.push('BEGIN MACRO');
    lines.push('  NAME=ENDPATH');
    lines.push('END MACRO');
    lines.push('BEGIN MACRO');
    lines.push('  NAME=ROUT');
    lines.push(`  PARAM,NAME=ID,VALUE="ROUT_${opIdx++}"`);
    lines.push(`  PARAM,NAME=GID,VALUE="${geoId}"`);
    lines.push('  PARAM,NAME=SIDE,VALUE=0');
    lines.push(`  PARAM,NAME=DP,VALUE=${fmt(D + 1)}`);
    lines.push('  PARAM,NAME=CRC,VALUE=2');
    lines.push(`  PARAM,NAME=DIA,VALUE=${routerDiaFmt}`);
    lines.push('  PARAM,NAME=TIN,VALUE=1');
    lines.push('  PARAM,NAME=TOUT,VALUE=1');
    lines.push('  PARAM,NAME=LTI,VALUE=6');
    lines.push('  PARAM,NAME=LTO,VALUE=6');
    lines.push('  PARAM,NAME=THR,VALUE=YES');
    lines.push('END MACRO');
    lines.push('');
  }

  // Outer perimeter contour for sloped / custom panels (strictly CCW so CRC=2 cuts OUTSIDE the panel)
  if (map.part.kind === 'sloped' || map.part.kind === 'custom') {
    const outerRing = ensureRingCCW(getBoardOutline2D(map.part, L, B));
    if (outerRing.length >= 3) {
      const geoId = `OUTER_${opIdx++}`;
      lines.push('BEGIN MACRO');
      lines.push('  NAME=GEO');
      lines.push(`  PARAM,NAME=ID,VALUE="${geoId}"`);
      lines.push('  PARAM,NAME=SIDE,VALUE=0');
      lines.push('  PARAM,NAME=CRN,VALUE="1"');
      lines.push(`  PARAM,NAME=DP,VALUE=${fmt(D + 1)}`);
      lines.push('END MACRO');
      lines.push('BEGIN MACRO');
      lines.push('  NAME=START_POINT');
      lines.push(`  PARAM,NAME=X,VALUE=${fmt(outerRing[0][0])}`);
      lines.push(`  PARAM,NAME=Y,VALUE=${fmt(outerRing[0][1])}`);
      lines.push('END MACRO');
      for (let i = 1; i <= outerRing.length; i++) {
        const [px, py] = outerRing[i % outerRing.length];
        lines.push('BEGIN MACRO');
        lines.push('  NAME=LINE_EP');
        lines.push(`  PARAM,NAME=XE,VALUE=${fmt(px)}`);
        lines.push(`  PARAM,NAME=YE,VALUE=${fmt(py)}`);
        lines.push('END MACRO');
      }
      lines.push('BEGIN MACRO');
      lines.push('  NAME=ENDPATH');
      lines.push('END MACRO');
      lines.push('BEGIN MACRO');
      lines.push('  NAME=ROUT');
      lines.push(`  PARAM,NAME=ID,VALUE="ROUT_${opIdx++}"`);
      lines.push(`  PARAM,NAME=GID,VALUE="${geoId}"`);
      lines.push('  PARAM,NAME=SIDE,VALUE=0');
      lines.push(`  PARAM,NAME=DP,VALUE=${fmt(D + 1)}`);
      lines.push('  PARAM,NAME=CRC,VALUE=2');
      lines.push(`  PARAM,NAME=DIA,VALUE=${routerDiaFmt}`);
      lines.push('  PARAM,NAME=TIN,VALUE=1');
      lines.push('  PARAM,NAME=TOUT,VALUE=1');
      lines.push('  PARAM,NAME=LTI,VALUE=6');
      lines.push('  PARAM,NAME=LTO,VALUE=6');
      lines.push('  PARAM,NAME=THR,VALUE=YES');
      lines.push('END MACRO');
      lines.push('');
    }
  }

  return lines.join('\r\n');
}

/* ==================== 3. ISO G-CODE (.nc) ==================== */

export interface IsoGCodeOptions {
  /** Emit safety holding tabs (bridges) on the final through-pass of cutouts & outer contours */
  holdingTabs?: boolean;
  /** Width of each holding tab in mm (default 8 mm) */
  tabWidthMm?: number;
  /** Remaining bridge thickness left at the bottom of the board in mm (default 2.5 mm) */
  tabHeightMm?: number;
  /** Lead-in / lead-out tangential offset distance in mm (default 6 mm) */
  leadInMm?: number;
}

export function generateIsoGCode(
  map: BoardDrillingMap,
  projectName: string,
  customMagazine?: CncToolDefinition[],
  options?: IsoGCodeOptions
): string {
  const magazine = resolveCncMagazine(customMagazine);
  const holdingTabs = options?.holdingTabs ?? true;
  const tabWidthMm = Math.max(4, options?.tabWidthMm ?? 8);
  const tabHeightMm = Math.max(1.5, Math.min(5, options?.tabHeightMm ?? 2.5));
  const leadInMm = Math.max(0, options?.leadInMm ?? 6);
  const L = map.faceWidthMm;
  const B = map.faceHeightMm;
  const D = map.thicknessMm;
  const safeZ = 20;
  const retractZ = 5;
  const lines: string[] = [];

  const frontFaceHoles = map.holes.filter((h) => h.face === 'Lico');
  const backFaceHoles = map.holes.filter((h) => h.face === 'Tył/Wnętrze');
  const edgeHolesCount = map.holes.filter((h) => h.face === 'Krawędź').length;
  const hasTwoSides = frontFaceHoles.length > 0 && backFaceHoles.length > 0;

  lines.push('%');
  lines.push(`(STOLARZ3D PROJEKT - ISO G-CODE CNC)`);
  lines.push(`(PROJEKT: ${projectName.toUpperCase().replace(/[()]/g, '')})`);
  lines.push(`(FORMATKA: ${map.part.name.replace(/[()]/g, '')} | ${fmt(L)}x${fmt(B)}x${fmt(D)} mm)`);
  lines.push(`(ZERO DETALU G54: LEWY DOLNY ROG X0 Y0, GORA PLYTY Z0)`);
  if (hasTwoSides) {
    lines.push(`(UWAGA: OBROBKA DWUSTRONNA! PROGRAM ZATRZYMA SIE PRZEZ M00 DO OBROTU PLYTY)`);
  }
  if (edgeHolesCount > 0) {
    lines.push(`(UWAGA OPERATORA: POMINIETO ${edgeHolesCount} OTW. KRAWEDZIOWYCH - FREZARKA 3-OSIOWA WYMAGA WIERTARKI POZIOMEJ LUB PRZYRZADU)`);
  }
  if (holdingTabs) {
    lines.push(`(BEZPIECZENSTWO: MOSTKI TRZYMAJACE ${fmt(tabWidthMm)}x${fmt(tabHeightMm)} mm + WEJSCIE LEAD-IN ${fmt(leadInMm)} mm)`);
  }
  lines.push('G21 G90 G17 G40 G49 G80');
  lines.push('G54');
  lines.push(`G00 Z${fmt(safeZ)}`);
  lines.push('');

  const emitVerticalDrillGroup = (groupHoles: typeof map.holes, faceLabel: string) => {
    const verticalByDia = new Map<number, typeof map.holes>();
    for (const h of groupHoles) {
      const d = Math.round(h.diameterMm * 10) / 10;
      const arr = verticalByDia.get(d) ?? [];
      arr.push(h);
      verticalByDia.set(d, arr);
    }
    for (const [dia, holes] of Array.from(verticalByDia.entries()).sort((a, b) => a[0] - b[0])) {
      const magTool = pickDrillToolFromMagazine(dia, magazine);
      const rpm = magTool.rpm;
      const feed = magTool.plungeMmMin;
      const tNum = magTool.toolNumber;
      lines.push(`(WIERCENIE PIONOWE [${faceLabel}] FI ${fmt(dia)} mm - ${holes.length} OTW. | ${magTool.name.replace(/[()]/g, '')})`);
      lines.push(`T${String(tNum).padStart(2, '0')} M06`);
      lines.push(`S${rpm} M03`);
      lines.push(`G00 Z${fmt(safeZ)}`);

      for (const h of holes) {
        const zDepth = -Math.min(D + 1.5, h.depthMm);
        lines.push(`(OTWOR: ${h.label.replace(/[()]/g, '')})`);
        lines.push(`G00 X${fmt(h.xMm)} Y${fmt(h.yMm)}`);
        lines.push(`G83 X${fmt(h.xMm)} Y${fmt(h.yMm)} Z${fmt(zDepth)} R${fmt(retractZ)} Q${fmt(magTool.stepdownMm)} F${feed}`);
      }
      lines.push('G80');
      lines.push(`G00 Z${fmt(safeZ)}`);
      lines.push('M05');
      lines.push('');
    }
  };

  if (hasTwoSides) {
    emitVerticalDrillGroup(backFaceHoles, 'STRONA 1: TYL/WNETRZE');
    lines.push('(--- PAUZA TECHNOLOGICZNA: OBROC FORMATKE NA STRONE LICO I ZBAZUJ G54 ---)');
    lines.push(`G00 Z${fmt(safeZ + 20)}`);
    lines.push('M00');
    lines.push('');
    emitVerticalDrillGroup(frontFaceHoles, 'STRONA 2: LICO');
  } else if (backFaceHoles.length > 0) {
    emitVerticalDrillGroup(backFaceHoles, 'TYL/WNETRZE');
  } else if (frontFaceHoles.length > 0) {
    emitVerticalDrillGroup(frontFaceHoles, 'LICO');
  }

  // Grooves (Dado + LED) & Cutouts via properly sized endmills
  const dado = getDadoGrooveLine2D(map.part, map.thinAxis, L, B);
  const led = getLedGrooveLine2D(map.part, map.thinAxis, L, B);

  const emitSlotExactWidth = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    depth: number,
    slotWidthMm: number,
    toolDiaMm: number,
    comment: string
  ) => {
    lines.push(`(${comment} | SZER. ${fmt(slotWidthMm)} mm, FREZ FI ${fmt(toolDiaMm)} mm)`);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    // Unit perpendicular vector for multi-pass pocketing when slotWidthMm > toolDiaMm (e.g. 10 mm LED groove with Ø6 cutter!)
    const nx = -dy / len;
    const ny = dx / len;
    const extraW = Math.max(0, slotWidthMm - toolDiaMm);
    const offsets =
      extraW <= 0.2
        ? [0]
        : extraW <= toolDiaMm * 0.9
          ? [-extraW / 2, extraW / 2]
          : [-extraW / 2, 0, extraW / 2];

    const passes = Math.max(1, Math.ceil(depth / 5));
    for (const off of offsets) {
      const sx1 = x1 + nx * off;
      const sy1 = y1 + ny * off;
      const sx2 = x2 + nx * off;
      const sy2 = y2 + ny * off;
      lines.push(`G00 X${fmt(sx1)} Y${fmt(sy1)}`);
      lines.push(`G00 Z${fmt(retractZ)}`);
      for (let p = 1; p <= passes; p++) {
        const z = -(depth * p) / passes;
        const rev = p % 2 === 0;
        lines.push(`G01 Z${fmt(z)} F900`);
        lines.push(`G01 X${fmt(rev ? sx1 : sx2)} Y${fmt(rev ? sy1 : sy2)} F2400`);
      }
      lines.push(`G00 Z${fmt(safeZ)}`);
    }
  };

  // Dedicated endmill for narrow <= 5.5 mm HDF dado grooves
  if (dado && map.part.dadoGroove?.enabled && dado.widthMm <= 5.5) {
    const dadoMill = pickEndmillFromMagazine(dado.widthMm, magazine);
    const dadoToolDia = Math.min(dadoMill.diameterMm, Math.max(3, dado.widthMm));
    lines.push(`(FREZOWANIE NUTU HDF - ${dadoMill.name.replace(/[()]/g, '')} FI ${fmt(dadoToolDia)} mm)`);
    lines.push(`T${String(dadoMill.toolNumber).padStart(2, '0')} M06`);
    lines.push(`S${dadoMill.rpm} M03`);
    lines.push(`G00 Z${fmt(safeZ)}`);
    emitSlotExactWidth(
      dado.x1,
      dado.y1,
      dado.x2,
      dado.y2,
      dado.depthMm,
      dado.widthMm,
      dadoToolDia,
      `NUT HDF ${dado.widthMm}x${dado.depthMm} mm`
    );
    lines.push('M05');
    lines.push('');
  }

  const hasWideDado = Boolean(dado && map.part.dadoGroove?.enabled && dado.widthMm > 5.5);
  const hasRouting =
    hasWideDado ||
    (led && map.part.ledGroove?.enabled) ||
    map.cutouts.length > 0 ||
    map.part.kind === 'sloped' ||
    map.part.kind === 'custom';

  if (hasRouting) {
    const routerMill = pickEndmillFromMagazine(6, magazine);
    lines.push(`(FREZOWANIE KANALOW LED I WYCINANIE KONTUROW - ${routerMill.name.replace(/[()]/g, '')})`);
    lines.push(`T${String(routerMill.toolNumber).padStart(2, '0')} M06`);
    lines.push(`S${routerMill.rpm} M03`);
    lines.push(`G00 Z${fmt(safeZ)}`);

    if (hasWideDado && dado) {
      emitSlotExactWidth(
        dado.x1,
        dado.y1,
        dado.x2,
        dado.y2,
        dado.depthMm,
        dado.widthMm,
        routerMill.diameterMm,
        `NUT SZEROKI ${dado.widthMm}x${dado.depthMm} mm`
      );
    }
    if (led && map.part.ledGroove?.enabled) {
      emitSlotExactWidth(
        led.x1,
        led.y1,
        led.x2,
        led.y2,
        led.depthMm,
        led.widthMm,
        routerMill.diameterMm,
        `FREZ PROFIL LED ${led.widthMm}x${led.depthMm} mm`
      );
    }

    const toolRadiusMm = routerMill.diameterMm * 0.5; // endmill centerline offset (G40 active)
    const tabZ = -Math.max(1, D - tabHeightMm);

    const emitSegmentWithOptionalTab = (
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      z: number,
      feedMmMin: number,
      putTab: boolean
    ) => {
      const segLen = Math.hypot(x2 - x1, y2 - y1);
      if (!putTab || !holdingTabs || segLen < tabWidthMm * 2.5 || z >= tabZ - 0.1) {
        lines.push(`G01 X${fmt(x2)} Y${fmt(y2)} F${feedMmMin}`);
        return;
      }
      const midT = 0.5;
      const halfSpanT = (tabWidthMm * 0.5) / segLen;
      const tStart = midT - halfSpanT;
      const tEnd = midT + halfSpanT;
      const tx1 = x1 + (x2 - x1) * tStart;
      const ty1 = y1 + (y2 - y1) * tStart;
      const tx2 = x1 + (x2 - x1) * tEnd;
      const ty2 = y1 + (y2 - y1) * tEnd;
      lines.push(`G01 X${fmt(tx1)} Y${fmt(ty1)} F${feedMmMin}`);
      lines.push(`(MOSTEK TRZYMAJACY ${fmt(tabWidthMm)}x${fmt(tabHeightMm)} mm)`);
      lines.push(`G01 Z${fmt(tabZ)} F1200`);
      lines.push(`G01 X${fmt(tx2)} Y${fmt(ty2)} F${feedMmMin}`);
      lines.push(`G01 Z${fmt(z)} F900`);
      lines.push(`G01 X${fmt(x2)} Y${fmt(y2)} F${feedMmMin}`);
    };

    const emitRampedClosedLoop = (
      ring: [number, number][],
      cutDepth: number,
      passes: number,
      feedMmMin: number,
      side: 'inside' | 'outside'
    ) => {
      if (ring.length < 3) return;
      // Compute safe lead-in point offset toward the waste side of edge 0->1
      const [x0, y0] = ring[0];
      const [x1, y1] = ring[1];
      const eDx = x1 - x0;
      const eDy = y1 - y0;
      const eLen = Math.hypot(eDx, eDy) || 1;
      // Right normal of travel: (eDy, -eDx)/eLen -> waste side for both CW-inside & CCW-outside!
      const wasteNx = eDy / eLen;
      const wasteNy = -eDx / eLen;
      const effLead = Math.min(leadInMm, eLen * 0.35);
      const leadX = x0 + wasteNx * effLead;
      const leadY = y0 + wasteNy * effLead;

      lines.push(`G00 X${fmt(leadX)} Y${fmt(leadY)}`);
      lines.push(`G00 Z${fmt(retractZ)}`);
      lines.push('G01 Z1 F1200');
      for (let p = 1; p <= passes; p++) {
        const z = -(cutDepth * p) / passes;
        const isFinalPass = p === passes;
        // Lead-in ramp from waste side onto contour start point ring[0]
        if (effLead > 0.5) {
          lines.push(`(LEAD-IN ${side.toUpperCase()} -> KONTUR)`);
          lines.push(`G01 X${fmt(x0)} Y${fmt(y0)} Z${fmt(z * 0.5)} F900`);
        }
        // Ramp smoothly down along first edge ring[0] -> ring[1]
        lines.push(`G01 X${fmt(x1)} Y${fmt(y1)} Z${fmt(z)} F900`);
        let prevX = x1;
        let prevY = y1;
        const tabEvery = Math.max(1, Math.floor(ring.length / 2));
        for (let i = 2; i <= ring.length; i++) {
          const [px, py] = ring[i % ring.length];
          const placeTab = isFinalPass && (i % tabEvery === 0);
          emitSegmentWithOptionalTab(prevX, prevY, px, py, z, feedMmMin, placeTab);
          prevX = px;
          prevY = py;
        }
        // Finish-pass over the ramp segment ring[0] -> ring[1] at full pass depth z
        emitSegmentWithOptionalTab(prevX, prevY, x1, y1, z, feedMmMin, false);
        if (p < passes) {
          lines.push(`G01 X${fmt(x0)} Y${fmt(y0)} F${feedMmMin}`);
        } else if (effLead > 0.5) {
          // Clean tangential lead-out onto waste side before retracting Z
          lines.push(`(LEAD-OUT NA ODPAD)`);
          lines.push(`G01 X${fmt(x1 + wasteNx * effLead)} Y${fmt(y1 + wasteNy * effLead)} F${feedMmMin}`);
        }
      }
    };

    for (const c of map.cutouts) {
      const cx = L / 2 + c.xMm;
      const cy = B / 2 + c.yMm;
      const cutDepth = D + 0.8;
      const passes = Math.max(2, Math.ceil(cutDepth / 6));
      lines.push(`(WYCIECIE WEWNETRZNE [KOMPENSACJA -R${toolRadiusMm}mm]: ${(c.label || c.shape).replace(/[()]/g, '')})`);
      if (c.shape === 'circle') {
        const r = Math.max(0.5, (c.diameterMm ?? c.widthMm) / 2 - toolRadiusMm);
        const leadR = Math.max(0, r - Math.min(leadInMm, r * 0.4));
        lines.push(`G00 X${fmt(cx + leadR)} Y${fmt(cy)}`);
        lines.push(`G00 Z${fmt(retractZ)}`);
        lines.push('G01 Z1 F1200');
        lines.push(`G01 X${fmt(cx + r)} Y${fmt(cy)} F1200`);
        for (let p = 1; p <= passes; p++) {
          const z = -(cutDepth * p) / passes;
          // Helical ramp entry around full circle, followed by flat cleanup pass at z
          lines.push(`G02 X${fmt(cx + r)} Y${fmt(cy)} Z${fmt(z)} I${fmt(-r)} J0 F1400`);
          lines.push(`G02 X${fmt(cx + r)} Y${fmt(cy)} I${fmt(-r)} J0 F2000`);
        }
        // Lead-out back toward center before Z retract
        lines.push(`G01 X${fmt(cx + leadR)} Y${fmt(cy)} F1600`);
      } else if (c.shape === 'arch') {
        // Exact G02 circular arc interpolation for arch top (CW winding compensated by -R)
        const r = Math.max(2, Math.min(c.widthMm / 2, c.heightMm) - toolRadiusMm);
        const halfW = Math.max(2, c.widthMm / 2 - toolRadiusMm);
        const halfH = Math.max(2, c.heightMm / 2 - toolRadiusMm);
        const x0 = cx - halfW;
        const x1 = cx + halfW;
        const yBot = cy - halfH;
        const yTop = cy + halfH;
        const ySpring = Math.max(yBot + 1, yTop - r);
        lines.push(`(LUK G02 INTERPOLACJA KOLOWA R=${fmt(r)} mm)`);
        lines.push(`G00 X${fmt(cx)} Y${fmt(yBot + Math.min(leadInMm, halfH * 0.4))}`);
        lines.push(`G00 Z${fmt(retractZ)}`);
        lines.push('G01 Z1 F1200');
        for (let p = 1; p <= passes; p++) {
          const z = -(cutDepth * p) / passes;
          const isFinalPass = p === passes;
          lines.push(`G01 X${fmt(x0)} Y${fmt(yBot)} Z${fmt(z)} F900`);
          emitSegmentWithOptionalTab(x0, yBot, x0, ySpring, z, 2200, isFinalPass);
          // True CW circular arc from (x0, ySpring) to (x1, ySpring) around center (cx, ySpring)
          lines.push(`G02 X${fmt(x1)} Y${fmt(ySpring)} I${fmt(cx - x0)} J0 F2000`);
          emitSegmentWithOptionalTab(x1, ySpring, x1, yBot, z, 2200, isFinalPass);
          emitSegmentWithOptionalTab(x1, yBot, x0, yBot, z, 2200, false);
        }
        lines.push(`G01 X${fmt(cx)} Y${fmt(yBot + Math.min(leadInMm, halfH * 0.4))} F1800`);
      } else if (c.shape === 'oval') {
        const rawPts = getCutoutOutlinePointsMm(c, L, B, 32).map(
          ([px, py]): [number, number] => [L / 2 + px, B / 2 + py]
        );
        const compensated = ensureRingCW(safeOffsetCncRing(rawPts, -toolRadiusMm));
        emitRampedClosedLoop(compensated, cutDepth, passes, 2200, 'inside');
      } else {
        const halfW = Math.max(0.5, c.widthMm / 2 - toolRadiusMm);
        const halfH = Math.max(0.5, c.heightMm / 2 - toolRadiusMm);
        const x0 = cx - halfW;
        const y0 = cy - halfH;
        const x1 = cx + halfW;
        const y1 = cy + halfH;
        const rectCw: [number, number][] = [
          [x0, y0],
          [x0, y1],
          [x1, y1],
          [x1, y0],
        ];
        emitRampedClosedLoop(rectCw, cutDepth, passes, 2200, 'inside');
      }
      lines.push(`G00 Z${fmt(safeZ)}`);
    }

    // Interior CSG polygon holes (customHoles) with inward -R tool-radius compensation
    const csgHolesIso = getBoardCustomHoles2D(map.part, L, B);
    for (let hi = 0; hi < csgHolesIso.length; hi++) {
      const ring = csgHolesIso[hi];
      if (ring.length < 3) continue;
      const cutDepth = D + 0.8;
      const passes = Math.max(2, Math.ceil(cutDepth / 6));
      const compensatedHole = ensureRingCW(safeOffsetCncRing(ring, -toolRadiusMm));
      lines.push(`(OTWOR WEWNETRZNY CSG #${hi + 1} [KOMPENSACJA -R${toolRadiusMm}mm])`);
      emitRampedClosedLoop(compensatedHole, cutDepth, passes, 2200, 'inside');
      lines.push(`G00 Z${fmt(safeZ)}`);
    }

    // Sloped or custom 2D outer contour with outward +R tool-radius compensation
    if (map.part.kind === 'sloped' || map.part.kind === 'custom') {
      const poly = getBoardOutline2D(map.part, L, B);
      if (poly.length >= 3) {
        const cutDepth = D + 0.8;
        const passes = Math.max(2, Math.ceil(cutDepth / 6));
        const compensatedOuter = ensureRingCCW(safeOffsetCncRing(poly, +toolRadiusMm));
        lines.push(`(KONTUR ZEWNETRZNY SKOS / KSZTALT 2D [KOMPENSACJA +R${toolRadiusMm}mm])`);
        emitRampedClosedLoop(compensatedOuter, cutDepth, passes, 2400, 'outside');
        lines.push(`G00 Z${fmt(safeZ)}`);
      }
    }

    lines.push('M05');
  }

  lines.push('G00 X0 Y0');
  lines.push('M30');
  lines.push('%');
  return lines.join('\r\n');
}

export function exportSingleBoardCnc(
  map: BoardDrillingMap,
  projectName: string,
  format: CncMachineFormat,
  boardIndex: number,
  customMagazine?: CncToolDefinition[]
): string {
  const code =
    format === 'mpr'
      ? generateWoodWopMpr(map, projectName)
      : format === 'cix'
        ? generateBiesseCix(map, projectName, customMagazine)
        : generateIsoGCode(map, projectName, customMagazine);
  const filename = `${String(boardIndex).padStart(2, '0')}_${sanitizeFileSlug(map.part.name)}_${map.faceWidthMm}x${map.faceHeightMm}.${format}`;
  triggerDownload(new Blob([code], { type: 'text/plain;charset=utf-8' }), filename);
  return filename;
}

export function exportProjectCncZip(
  project: FurnitureProject,
  format: CncMachineFormat,
  preEdgeBandingMode = false
): { filename: string; boardCount: number } {
  const boards = project.parts.filter(
    (p) => p.kind !== 'profile' && !isCatalogHardwarePart(p)
  );
  const entries: Array<{ name: string; content: string }> = [];

  const manifestLines: string[] = [
    `STOLARZ3D PROJEKT — PACZKA CNC (${format.toUpperCase()})`,
    `Projekt: ${project.name}`,
    `Data: ${new Date().toLocaleString('pl-PL')}`,
    `Tryb wiercenia CNC: ${
      preEdgeBandingMode
        ? 'PRZED OKLEINA (nesting — wymiary i X/Y skorygowane o grubosc obrzeza ABS)'
        : 'PO OKLEINIE (wymiar gotowy formatki)'
    }`,
    `Format maszyn: ${
      format === 'mpr'
        ? 'HOMAG / Weeke WoodWOP (.mpr)'
        : format === 'cix'
          ? 'Biesse bSolid / BiesseWorks (.cix)'
          : 'ISO G-Code (.nc)'
    }`,
    '',
    'Lista programow CNC:',
  ];

  boards.forEach((part, idx) => {
    const map = extractBoardDrillingMap(part, project.parts, project.fasteners, {
      preEdgeBandingMode,
    });
    const code =
      format === 'mpr'
        ? generateWoodWopMpr(map, project.name)
        : format === 'cix'
          ? generateBiesseCix(map, project.name, project.cncToolMagazine)
          : generateIsoGCode(map, project.name, project.cncToolMagazine);
    const fileName = `${String(idx + 1).padStart(2, '0')}_${sanitizeFileSlug(part.name)}_${map.faceWidthMm}x${map.faceHeightMm}.${format}`;
    entries.push({ name: fileName, content: code });
    const warnStr = map.warnings && map.warnings.length > 0 ? `  [UWAGA: ${map.warnings.join('; ')}]` : '';
    manifestLines.push(
      `  ${fileName}  |  ${getMaterialMeta(part.materialId).shortName} ${map.thicknessMm} mm  |  ${map.holes.length} otw., ${map.cutouts.length} wyc.${warnStr}`
    );
  });

  entries.unshift({ name: 'README_CNC.txt', content: manifestLines.join('\r\n') });

  const zipBlob = buildZipBlob(entries);
  const filename = `${sanitizeFileSlug(project.name)}_cnc_${format}.zip`;
  triggerDownload(zipBlob, filename);
  return { filename, boardCount: boards.length };
}

/* ==================== 4. COMMERCIAL PANEL SAW OPTIMIZER CSV EXPORTS ==================== */

export interface PanelSawCsvOptions {
  /** 'saw' outputs post-deduction saw dimensions (default); 'finished' outputs finished netto dimensions (for wholesalers like Kronospan/eRozkrój that deduct ABS automatically) */
  dimensionMode?: 'saw' | 'finished';
  /** When true (default), merges identical boards (same material, thickness, dimensions, grain, per-edge ABS & CNC notes) into a single row with summed Qty */
  mergeIdentical?: boolean;
}

export function buildPanelSawCsv(
  project: FurnitureProject,
  cutSpecs: Map<string, CarpentryCutSpec>,
  format: SawOptimizerFormat,
  options: PanelSawCsvOptions = {}
): { csv: string; filename: string; rowCount: number } {
  const dimensionMode = options.dimensionMode ?? 'saw';
  const mergeIdentical = options.mergeIdentical ?? true;
  const boards = project.parts.filter(
    (p) => p.kind !== 'profile' && !isCatalogHardwarePart(p)
  );
  const slug = sanitizeFileSlug(project.name);

  type CsvRowEntry = {
    indices: number[];
    names: string[];
    materialName: string;
    materialShort: string;
    thicknessMm: number;
    lenMm: number;
    widMm: number;
    nettoLenMm: number;
    nettoWidMm: number;
    sawLenMm: number;
    sawWidMm: number;
    qty: number;
    grainLocked: boolean;
    l1T: number;
    l2T: number;
    w1T: number;
    w2T: number;
    notes: string;
  };

  const entries: CsvRowEntry[] = [];
  const mergedMap = new Map<string, CsvRowEntry>();

  boards.forEach((p, idx) => {
    const spec = cutSpecs.get(p.id);
    const meta = getMaterialMeta(p.materialId);
    const grainLocked = isMaterialGrainDirectional(p.materialId);
    const ef = spec?.edgeFlags;
    const thicknessMm = spec?.thicknessMm ?? Math.round(p.depth);
    const nettoLenMm = spec?.grainLenMm ?? Math.round(Math.max(p.width, p.height));
    const nettoWidMm = spec?.crossWidMm ?? Math.round(Math.min(p.width, p.height));
    const sawLenMm = spec?.sawLenMm ?? nettoLenMm;
    const sawWidMm = spec?.sawWidMm ?? nettoWidMm;
    const lenMm = dimensionMode === 'finished' ? nettoLenMm : sawLenMm;
    const widMm = dimensionMode === 'finished' ? nettoWidMm : sawWidMm;
    const l1T = ef?.L1ThicknessMm ?? (ef?.L1 ? ef.thicknessMm : 0);
    const l2T = ef?.L2ThicknessMm ?? (ef?.L2 ? ef.thicknessMm : 0);
    const w1T = ef?.W1ThicknessMm ?? (ef?.W1 ? ef.thicknessMm : 0);
    const w2T = ef?.W2ThicknessMm ?? (ef?.W2 ? ef.thicknessMm : 0);

    const notesArr: string[] = [];
    if (p.dadoGroove?.enabled) notesArr.push(`Nut ${p.dadoGroove.widthMm}x${p.dadoGroove.depthMm}`);
    if (p.ledGroove?.enabled) notesArr.push(`Frez LED ${p.ledGroove.widthMm}x${p.ledGroove.depthMm}`);
    if (p.hingeSide && p.hingeSide !== 'none') notesArr.push(`Zawiasy fi35 x${p.hingeCount ?? 2}`);
    if (p.cutouts?.length) notesArr.push(`Wyciecia: ${p.cutouts.length}`);
    if (p.cornerRadiusMm) notesArr.push(`Zaokraglenie R${p.cornerRadiusMm}`);
    if (p.grainMatchGroupId) notesArr.push(`Ciagly sloj`);
    const notes = notesArr.join(', ');

    const mergeKey = mergeIdentical
      ? [
          meta.id,
          thicknessMm,
          lenMm,
          widMm,
          grainLocked ? 'G' : 'F',
          l1T,
          l2T,
          w1T,
          w2T,
          notes,
        ].join('|')
      : p.id;

    const existing = mergedMap.get(mergeKey);
    if (existing) {
      existing.qty += 1;
      existing.indices.push(idx + 1);
      if (!existing.names.includes(p.name)) existing.names.push(p.name);
    } else {
      const entry: CsvRowEntry = {
        indices: [idx + 1],
        names: [p.name],
        materialName: meta.name,
        materialShort: meta.shortName,
        thicknessMm,
        lenMm,
        widMm,
        nettoLenMm,
        nettoWidMm,
        sawLenMm,
        sawWidMm,
        qty: 1,
        grainLocked,
        l1T,
        l2T,
        w1T,
        w2T,
        notes,
      };
      mergedMap.set(mergeKey, entry);
      entries.push(entry);
    }
  });

  const formatLabel = (e: CsvRowEntry): string => {
    const idxTag = e.indices.length === 1 ? `#${e.indices[0]}` : `#${e.indices[0]}..#${e.indices[e.indices.length - 1]}`;
    const baseName = e.names.length === 1 ? e.names[0] : `${e.names[0]} (+${e.names.length - 1})`;
    return `${idxTag} ${baseName}`;
  };

  const modeSuffix = dimensionMode === 'finished' ? '_netto' : '';

  if (format === 'cutlist_optimizer') {
    // Official CutListOptimizer.com CSV import columns: Length,Width,Qty,Material,Label,Enabled
    const header = 'Length,Width,Qty,Material,Label,Enabled';
    const rows = entries.map((e) => {
      const matLabel = `${e.materialShort} ${e.thicknessMm}mm`.replace(/,/g, ' ');
      const label = formatLabel(e).replace(/,/g, ' ');
      return `${e.lenMm},${e.widMm},${e.qty},"${matLabel}","${label}",true`;
    });
    return {
      csv: '\uFEFF' + [header, ...rows].join('\r\n'),
      filename: `${slug}_cutlist_optimizer${modeSuffix}.csv`,
      rowCount: entries.length,
    };
  }

  if (format === 'opticut') {
    // OptiCut / PRO100 Rozkrój compatible semicolon CSV (per-edge ABS thicknesses)
    const header = 'Nazwa;Material;Grubosc;Dlugosc;Szerokosc;Ilosc;Obrot;Okleina_L1;Okleina_L2;Okleina_W1;Okleina_W2';
    const rows = entries.map((e) =>
      [
        `"${formatLabel(e).replace(/"/g, '""')}"`,
        `"${e.materialName.replace(/"/g, '""')}"`,
        e.thicknessMm,
        e.lenMm,
        e.widMm,
        e.qty,
        e.grainLocked ? 'N' : 'T',
        e.l1T > 0 ? String(e.l1T) : '',
        e.l2T > 0 ? String(e.l2T) : '',
        e.w1T > 0 ? String(e.w1T) : '',
        e.w2T > 0 ? String(e.w2T) : '',
      ].join(';')
    );
    return {
      csv: '\uFEFF' + [header, ...rows].join('\r\n'),
      filename: `${slug}_opticut_pro100${modeSuffix}.csv`,
      rowCount: entries.length,
    };
  }

  // Rozkrój.pl / eRozkrój / Kronospan / Egger Polish saw-service order sheet (both Netto & Saw dimensions + summed Qty)
  const fmtAbs = (tEdge: number) => (tEdge > 0 ? `ABS ${tEdge}mm` : '');
  const header =
    'Lp;Nazwa formatki;Material;Grubosc [mm];Dlugosc gotowa [mm];Szerokosc gotowa [mm];Dlugosc pila [mm];Szerokosc pila [mm];Szt;Sloj;Okleina L1 (dlugosc);Okleina L2 (dlugosc);Okleina W1 (szerokosc);Okleina W2 (szerokosc);Uwagi CNC';
  const rows = entries.map((e, i) =>
    [
      i + 1,
      `"${(e.names.length === 1 ? e.names[0] : `${e.names[0]} (+${e.names.length - 1})`).replace(/"/g, '""')}"`,
      `"${e.materialName.replace(/"/g, '""')}"`,
      e.thicknessMm,
      e.nettoLenMm,
      e.nettoWidMm,
      e.sawLenMm,
      e.sawWidMm,
      e.qty,
      e.grainLocked ? 'TAK' : 'NIE',
      fmtAbs(e.l1T),
      fmtAbs(e.l2T),
      fmtAbs(e.w1T),
      fmtAbs(e.w2T),
      `"${e.notes}"`,
    ].join(';')
  );
  return {
    csv: '\uFEFF' + [header, ...rows].join('\r\n'),
    filename: `${slug}_rozkroj_hurtownia${modeSuffix}.csv`,
    rowCount: entries.length,
  };
}

export function exportPanelSawCsv(
  project: FurnitureProject,
  cutSpecs: Map<string, CarpentryCutSpec>,
  format: SawOptimizerFormat,
  options: PanelSawCsvOptions = {}
): string {
  const { csv, filename } = buildPanelSawCsv(project, cutSpecs, format, options);
  triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), filename);
  return filename;
}
