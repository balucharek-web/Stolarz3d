import type { CncToolDefinition } from '../types/furniture';
import {
  getBoardCustomHoles2D,
  getBoardOutline2D,
  getDadoGrooveLine2D,
  getLedGrooveLine2D,
  type BoardDrillingMap,
} from './documentation';
import { getCutoutOutlinePointsMm } from './geometry';

export const DEFAULT_CNC_TOOL_MAGAZINE: CncToolDefinition[] = [
  {
    id: 'tool_drill_5',
    toolNumber: 1,
    name: 'Wiertło przelot./nieprzelot. Ø5 mm (System 32 / Konfirmat)',
    kind: 'drill',
    diameterMm: 5,
    maxDepthMm: 45,
    rpm: 14000,
    feedMmMin: 1200,
    plungeMmMin: 900,
    stepdownMm: 6,
  },
  {
    id: 'tool_drill_8',
    toolNumber: 2,
    name: 'Wiertło do kołków Ø8 mm',
    kind: 'drill',
    diameterMm: 8,
    maxDepthMm: 45,
    rpm: 12000,
    feedMmMin: 1100,
    plungeMmMin: 800,
    stepdownMm: 6,
  },
  {
    id: 'tool_drill_15',
    toolNumber: 3,
    name: 'Wiertło puszkowe Minifix Ø15 mm',
    kind: 'drill',
    diameterMm: 15,
    maxDepthMm: 22,
    rpm: 9000,
    feedMmMin: 850,
    plungeMmMin: 600,
    stepdownMm: 5,
  },
  {
    id: 'tool_hinge_35',
    toolNumber: 4,
    name: 'Wiertło puszkowe do zawiasów Ø35 mm',
    kind: 'hinge_borer',
    diameterMm: 35,
    maxDepthMm: 18,
    rpm: 6000,
    feedMmMin: 600,
    plungeMmMin: 450,
    stepdownMm: 5,
  },
  {
    id: 'tool_endmill_4',
    toolNumber: 5,
    name: 'Frez palcowy spiralny Ø4 mm (nut HDF)',
    kind: 'endmill',
    diameterMm: 4,
    maxDepthMm: 18,
    rpm: 18000,
    feedMmMin: 2200,
    plungeMmMin: 800,
    stepdownMm: 5,
  },
  {
    id: 'tool_endmill_6',
    toolNumber: 6,
    name: 'Frez palcowy diament/VHM Ø6 mm (LED / wycięcia)',
    kind: 'endmill',
    diameterMm: 6,
    maxDepthMm: 36,
    rpm: 18000,
    feedMmMin: 2600,
    plungeMmMin: 900,
    stepdownMm: 6,
  },
  {
    id: 'tool_endmill_8',
    toolNumber: 7,
    name: 'Frez rozkrojowy VHM Ø8 mm (kontury / skosy)',
    kind: 'endmill',
    diameterMm: 8,
    maxDepthMm: 45,
    rpm: 18000,
    feedMmMin: 3200,
    plungeMmMin: 1000,
    stepdownMm: 8,
  },
];

export function resolveCncMagazine(custom?: CncToolDefinition[]): CncToolDefinition[] {
  return custom && custom.length > 0 ? custom : DEFAULT_CNC_TOOL_MAGAZINE;
}

export function pickDrillToolFromMagazine(
  diameterMm: number,
  magazine: CncToolDefinition[]
): CncToolDefinition {
  const drills = magazine.filter((t) => t.kind === 'drill' || t.kind === 'hinge_borer');
  if (drills.length === 0) return DEFAULT_CNC_TOOL_MAGAZINE[0];
  let best = drills[0];
  let bestDiff = Math.abs(best.diameterMm - diameterMm);
  for (const t of drills) {
    const diff = Math.abs(t.diameterMm - diameterMm);
    if (diff < bestDiff) {
      best = t;
      bestDiff = diff;
    }
  }
  return best;
}

export function pickEndmillFromMagazine(
  maxDiameterMm: number,
  magazine: CncToolDefinition[]
): CncToolDefinition {
  const mills = magazine
    .filter((t) => t.kind === 'endmill' || t.kind === 'saw_groover')
    .sort((a, b) => a.diameterMm - b.diameterMm);
  if (mills.length === 0) return DEFAULT_CNC_TOOL_MAGAZINE[5];
  // Prefer the largest cutter <= maxDiameterMm for best rigidity, else smallest available
  const fitting = mills.filter((m) => m.diameterMm <= maxDiameterMm + 0.1);
  return fitting.length > 0 ? fitting[fitting.length - 1] : mills[0];
}

export type ToolpathMoveKind = 'rapid' | 'drill' | 'groove' | 'cutout' | 'perimeter';

export interface SimulatedToolpathSegment {
  id: string;
  kind: ToolpathMoveKind;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  zDepthMm: number;
  toolNumber: number;
  toolName: string;
  toolDiameterMm: number;
  rpm: number;
  feedMmMin: number;
  startTimeSec: number;
  endTimeSec: number;
  label: string;
}

export interface BoardCncSimulationResult {
  segments: SimulatedToolpathSegment[];
  totalCycleSec: number;
  cuttingDistanceM: number;
  rapidDistanceM: number;
  toolChangesCount: number;
  usedTools: CncToolDefinition[];
  warnings: string[];
}

/**
 * Simulates the complete 3-axis CNC machining program for a board using the configured
 * Tool Magazine — producing exact timed segments for animated 2D spindle playback,
 * cycle time estimation, and tool-vs-geometry collision/width warnings.
 */
export function simulateBoardCncToolpath(
  map: BoardDrillingMap,
  customMagazine?: CncToolDefinition[]
): BoardCncSimulationResult {
  const magazine = resolveCncMagazine(customMagazine);
  const L = map.faceWidthMm;
  const B = map.faceHeightMm;
  const D = map.thicknessMm;

  const segments: SimulatedToolpathSegment[] = [];
  const warnings: string[] = [];
  const usedToolMap = new Map<string, CncToolDefinition>();

  let curX = 0;
  let curY = 0;
  let curTime = 0;
  let curToolId: string | null = null;
  let toolChangesCount = 0;
  let cuttingDistMm = 0;
  let rapidDistMm = 0;
  let segSeq = 1;

  const rapidFeedMmSec = 12000 / 60; // 12 m/min G00 rapid traverse

  const switchTool = (tool: CncToolDefinition) => {
    usedToolMap.set(tool.id, tool);
    if (curToolId !== tool.id) {
      if (curToolId !== null) {
        curTime += 4.5; // Automatic tool changer (ATC) swap duration
        toolChangesCount++;
      } else {
        curTime += 2.0; // Initial spindle spin-up
      }
      curToolId = tool.id;
    }
  };

  const addMove = (
    kind: ToolpathMoveKind,
    x2: number,
    y2: number,
    zDepthMm: number,
    tool: CncToolDefinition,
    label: string,
    extraSec = 0
  ) => {
    const dist = Math.hypot(x2 - curX, y2 - curY);
    const speedMmSec = kind === 'rapid' ? rapidFeedMmSec : Math.max(5, tool.feedMmMin / 60);
    const dur = dist / speedMmSec + extraSec;
    if (kind === 'rapid') rapidDistMm += dist;
    else cuttingDistMm += dist;

    segments.push({
      id: `seg_${segSeq++}`,
      kind,
      x1: curX,
      y1: curY,
      x2,
      y2,
      zDepthMm,
      toolNumber: tool.toolNumber,
      toolName: tool.name,
      toolDiameterMm: tool.diameterMm,
      rpm: tool.rpm,
      feedMmMin: kind === 'rapid' ? 12000 : tool.feedMmMin,
      startTimeSec: curTime,
      endTimeSec: curTime + dur,
      label,
    });
    curX = x2;
    curY = y2;
    curTime += dur;
  };

  // 1. Vertical drillings grouped by diameter
  const verticalHoles = map.holes.filter((h) => h.face !== 'Krawędź');
  const byDia = new Map<number, typeof verticalHoles>();
  for (const h of verticalHoles) {
    const key = Math.round(h.diameterMm * 10) / 10;
    const arr = byDia.get(key) ?? [];
    arr.push(h);
    byDia.set(key, arr);
  }

  for (const [dia, holes] of Array.from(byDia.entries()).sort((a, b) => a[0] - b[0])) {
    const tool = pickDrillToolFromMagazine(dia, magazine);
    if (Math.abs(tool.diameterMm - dia) > 0.6) {
      warnings.push(
        `Brak dokładnego wiertła Ø${dia} mm w magazynie — dobrano T${String(tool.toolNumber).padStart(2, '0')} (Ø${tool.diameterMm} mm).`
      );
    }
    switchTool(tool);
    for (const h of holes) {
      addMove('rapid', h.xMm, h.yMm, 0, tool, `Dojazd G00 → ${h.label}`);
      const plungeSec = (Math.min(D + 2, h.depthMm) * 2) / Math.max(4, tool.plungeMmMin / 60) + 0.35;
      if (h.depthMm > tool.maxDepthMm) {
        warnings.push(`Otwór ${h.label} (${h.depthMm} mm) przekracza max głębokość narzędzia T${tool.toolNumber} (${tool.maxDepthMm} mm).`);
      }
      addMove('drill', h.xMm, h.yMm, Math.min(D + 2, h.depthMm), tool, `Wiercenie Ø${dia}×${h.depthMm} (${h.label})`, plungeSec);
    }
  }

  // 2. Dado & LED grooves
  const dado = getDadoGrooveLine2D(map.part, map.thinAxis, L, B);
  if (dado && map.part.dadoGroove?.enabled) {
    const tool = pickEndmillFromMagazine(dado.widthMm, magazine);
    if (tool.diameterMm > dado.widthMm + 0.2) {
      warnings.push(
        `Frez T${String(tool.toolNumber).padStart(2, '0')} (Ø${tool.diameterMm} mm) jest szerszy niż nut HDF (${dado.widthMm} mm)!`
      );
    }
    switchTool(tool);
    const passes = Math.max(1, Math.ceil(dado.depthMm / Math.max(1, tool.stepdownMm)));
    addMove('rapid', dado.x1, dado.y1, 0, tool, 'Dojazd pod nut HDF');
    for (let p = 1; p <= passes; p++) {
      const rev = p % 2 === 0;
      addMove(
        'groove',
        rev ? dado.x1 : dado.x2,
        rev ? dado.y1 : dado.y2,
        (dado.depthMm * p) / passes,
        tool,
        `Nut HDF ${dado.widthMm}×${dado.depthMm} mm (przejście ${p}/${passes})`,
        0.4
      );
    }
  }

  const led = getLedGrooveLine2D(map.part, map.thinAxis, L, B);
  if (led && map.part.ledGroove?.enabled) {
    const tool = pickEndmillFromMagazine(Math.min(6, led.widthMm), magazine);
    switchTool(tool);
    const passes = Math.max(1, Math.ceil(led.depthMm / Math.max(1, tool.stepdownMm)));
    addMove('rapid', led.x1, led.y1, 0, tool, 'Dojazd pod kanał LED');
    for (let p = 1; p <= passes; p++) {
      const rev = p % 2 === 0;
      addMove(
        'groove',
        rev ? led.x1 : led.x2,
        rev ? led.y1 : led.y2,
        (led.depthMm * p) / passes,
        tool,
        `Kanał LED ${led.widthMm}×${led.depthMm} mm (przejście ${p}/${passes})`,
        0.4
      );
    }
  }

  // 3. Internal cutouts & CSG holes
  const emitLoop = (
    pts: [number, number][],
    kind: ToolpathMoveKind,
    tool: CncToolDefinition,
    label: string
  ) => {
    if (pts.length < 3) return;
    const cutDepth = D + 0.8;
    const passes = Math.max(1, Math.ceil(cutDepth / Math.max(2, tool.stepdownMm)));
    addMove('rapid', pts[0][0], pts[0][1], 0, tool, `Dojazd → ${label}`);
    for (let p = 1; p <= passes; p++) {
      const z = (cutDepth * p) / passes;
      for (let i = 1; i <= pts.length; i++) {
        const [px, py] = pts[i % pts.length];
        addMove(kind, px, py, z, tool, `${label} (Z=-${z.toFixed(1)} mm)`, i === 1 ? 0.35 : 0);
      }
    }
  };

  if (map.cutouts.length > 0) {
    const mill = pickEndmillFromMagazine(6, magazine);
    switchTool(mill);
    for (const c of map.cutouts) {
      const cx = L / 2 + c.xMm;
      const cy = B / 2 + c.yMm;
      let pts: [number, number][] = [];
      if (c.shape === 'circle') {
        const r = Math.max(1, (c.diameterMm ?? c.widthMm) / 2);
        for (let i = 0; i < 20; i++) {
          const a = (i / 20) * Math.PI * 2;
          pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
        }
      } else if (c.shape === 'arch' || c.shape === 'oval') {
        pts = getCutoutOutlinePointsMm(c, L, B, 20).map(([px, py]) => [L / 2 + px, B / 2 + py]);
      } else {
        pts = [
          [cx - c.widthMm / 2, cy - c.heightMm / 2],
          [cx + c.widthMm / 2, cy - c.heightMm / 2],
          [cx + c.widthMm / 2, cy + c.heightMm / 2],
          [cx - c.widthMm / 2, cy + c.heightMm / 2],
        ];
      }
      emitLoop(pts, 'cutout', mill, `Wycięcie: ${c.label || c.shape}`);
    }
  }

  const csgHoles = getBoardCustomHoles2D(map.part, L, B);
  if (csgHoles.length > 0) {
    const mill = pickEndmillFromMagazine(6, magazine);
    switchTool(mill);
    csgHoles.forEach((ring, idx) => {
      emitLoop(ring, 'cutout', mill, `Otwór CSG #${idx + 1}`);
    });
  }

  // 4. Outer perimeter contour for sloped / custom boards
  if (map.part.kind === 'sloped' || map.part.kind === 'custom') {
    const outerMill = pickEndmillFromMagazine(8, magazine);
    switchTool(outerMill);
    const poly = getBoardOutline2D(map.part, L, B);
    emitLoop(poly, 'perimeter', outerMill, 'Kontur zewnętrzny 2D');
  }

  // Return to G54 home
  if (segments.length > 0) {
    const lastTool = Array.from(usedToolMap.values()).pop() ?? magazine[0];
    addMove('rapid', 0, 0, 0, lastTool, 'Powrót G00 X0 Y0 (M30)');
  }

  return {
    segments,
    totalCycleSec: Math.round(curTime * 10) / 10,
    cuttingDistanceM: Math.round((cuttingDistMm / 1000) * 100) / 100,
    rapidDistanceM: Math.round((rapidDistMm / 1000) * 100) / 100,
    toolChangesCount,
    usedTools: Array.from(usedToolMap.values()),
    warnings,
  };
}
