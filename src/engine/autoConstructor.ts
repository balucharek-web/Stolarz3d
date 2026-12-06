import type {
  FurniturePart,
  MaterialId,
  ParametricCabinetConfig,
  SnowLoadZone,
  StandaloneRoofConfig,
  TimberStructureConfig,
} from '../types/furniture';
import { getPartWorldBox, type WorldBox } from './carpentry';

export type StructureProfile =
  | 'auto'
  | 'insulated_frame'
  | 'carport_pergola'
  | 'vestibule';

export type ResolvedStructureProfile =
  | 'insulated_frame'
  | 'carport_pergola'
  | 'vestibule'
  | 'furniture_or_empty';

export type StructuralRuleCategory =
  | 'load_path'
  | 'corner_backing'
  | 'sheathing_support'
  | 'spacing'
  | 'bracing'
  | 'beam_bearing'
  | 'openings'
  | 'moisture_insulation'
  | 'roof_framing'
  | 'connectors';

export type StructuralIssueSeverity = 'critical' | 'warning' | 'info';

export type StructuralFixAction =
  | {
      kind: 'add_parts';
      label: string;
      parts: Omit<FurniturePart, 'id'>[];
    }
  | {
      kind: 'move_parts';
      label: string;
      updates: Array<{
        partId: string;
        position: [number, number, number];
      }>;
    };

export interface StructuralMarkerBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  color: 'red' | 'amber' | 'emerald';
  label?: string;
}

export interface StructuralAuditIssue {
  id: string;
  rule: StructuralRuleCategory;
  severity: StructuralIssueSeverity;
  title: string;
  detail: string;
  recommendation: string;
  partId?: string;
  secondaryPartId?: string;
  focusPointMm?: [number, number, number];
  markerBox?: StructuralMarkerBox;
  fix?: StructuralFixAction;
}

export interface StructuralAuditSummary {
  requestedProfile: StructureProfile;
  detectedProfile: ResolvedStructureProfile;
  detectedProfileLabel: string;
  snowZone: SnowLoadZone;
  isTimberStructure: boolean;
  stats: {
    posts: number;
    beams: number;
    rafters: number;
    braces: number;
    sheathing: number;
    insulation: number;
    totalStructural: number;
  };
  passedChecks: string[];
  issues: StructuralAuditIssue[];
  criticalCount: number;
  warningCount: number;
  fixableCount: number;
}

type MemberRole =
  | 'post'
  | 'sill_or_joist'
  | 'top_plate'
  | 'header_or_beam'
  | 'rafter'
  | 'brace'
  | 'wall_sheathing'
  | 'floor_sheathing'
  | 'roof_sheathing'
  | 'insulation'
  | 'other';

interface ClassifiedMember {
  part: FurniturePart;
  box: WorldBox;
  sizeX: number;
  sizeY: number;
  sizeZ: number;
  center: [number, number, number];
  role: MemberRole;
  /** Primary horizontal axis for beams/wall sheathing ('x' or 'z'), null if vertical/square */
  spanAxis: 'x' | 'z' | null;
  /** Normal axis for wall sheathing ('x' or 'z') */
  wallNormalAxis: 'x' | 'z' | null;
  /** Nominal beam section thickness/width in mm */
  sectionMinMm: number;
  sectionMaxMm: number;
}

const TIMBER_MATERIALS = new Set<string>([
  'pine_timber',
  'spruce_plank',
  'larch_impregnated',
  'osb3',
  'birch_plywood',
  'roof_shingle',
  'styrofoam_eps',
  'mineral_wool',
]);

const INSULATION_MATERIALS = new Set<string>([
  'styrofoam_eps',
  'mineral_wool',
]);

function boxesOverlap1D(aMin: number, aMax: number, bMin: number, bMax: number, tol = 0): number {
  return Math.min(aMax, bMax) - Math.max(aMin, bMin) + tol;
}

function boxesTouchOrOverlap(a: WorldBox, b: WorldBox, tol = 10): boolean {
  return (
    a.minX <= b.maxX + tol &&
    a.maxX >= b.minX - tol &&
    a.minY <= b.maxY + tol &&
    a.maxY >= b.minY - tol &&
    a.minZ <= b.maxZ + tol &&
    a.maxZ >= b.minZ - tol
  );
}

function boxHasSolidIntersection(a: WorldBox, b: WorldBox, minOverlap = 3): boolean {
  return (
    Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) > minOverlap &&
    Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) > minOverlap &&
    Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ) > minOverlap
  );
}

function makeWorldBoxFromPartSpec(spec: Omit<FurniturePart, 'id'>): WorldBox {
  return getPartWorldBox({ ...spec, id: '__preview__' });
}

function roundMm(v: number): number {
  return Math.round(v);
}

function normalizeDeg(deg: number): number {
  let d = deg % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

function getTiltedAngleDeg(part: FurniturePart): number {
  const angles = [part.rotation[0], part.rotation[2]].map((r) => {
    const a = Math.abs(normalizeDeg(r));
    return Math.min(a, Math.abs(90 - a), Math.abs(180 - a));
  });
  return Math.max(angles[0], angles[1]);
}

function isStructuralCandidate(
  part: FurniturePart,
  cabinetConfigs?: Record<string, ParametricCabinetConfig>
): boolean {
  if (part.kind === 'appliance') return false;
  if (part.hardwareTag) return false;
  if (part.groupId && cabinetConfigs && cabinetConfigs[part.groupId]) {
    return false;
  }
  return true;
}

function classifyMembers(
  parts: FurniturePart[],
  cabinetConfigs?: Record<string, ParametricCabinetConfig>
): { members: ClassifiedMember[]; groundY: number; wallTopY: number } {
  const candidates = parts.filter((p) => isStructuralCandidate(p, cabinetConfigs));
  if (candidates.length === 0) {
    return { members: [], groundY: 0, wallTopY: 0 };
  }

  const raw = candidates.map((part) => {
    const box = getPartWorldBox(part);
    const sizeX = Math.max(1, box.maxX - box.minX);
    const sizeY = Math.max(1, box.maxY - box.minY);
    const sizeZ = Math.max(1, box.maxZ - box.minZ);
    const center: [number, number, number] = [
      (box.minX + box.maxX) / 2,
      (box.minY + box.maxY) / 2,
      (box.minZ + box.maxZ) / 2,
    ];
    return { part, box, sizeX, sizeY, sizeZ, center };
  });

  // Ground reference is lowest structural Y (typically 0 or skid height)
  let groundY = Infinity;
  for (const r of raw) {
    if (r.box.minY < groundY) groundY = r.box.minY;
  }
  if (!Number.isFinite(groundY)) groundY = 0;

  // First pass: detect posts to estimate wallTopY accurately
  const preliminaryPostTops: number[] = [];
  for (const r of raw) {
    const horizMax = Math.max(r.sizeX, r.sizeZ);
    const horizMin = Math.min(r.sizeX, r.sizeZ);
    const tilt = getTiltedAngleDeg(r.part);
    const isSlenderVertical =
      tilt < 12 &&
      r.sizeY >= 260 &&
      r.sizeY >= horizMax * 1.65 &&
      horizMax <= 260 &&
      horizMin >= 24 &&
      !INSULATION_MATERIALS.has(r.part.materialId);
    if (isSlenderVertical) {
      preliminaryPostTops.push(r.box.maxY);
    }
  }
  preliminaryPostTops.sort((a, b) => a - b);
  const wallTopY =
    preliminaryPostTops.length > 0
      ? preliminaryPostTops[Math.floor(preliminaryPostTops.length * 0.7)]
      : Math.max(...raw.map((r) => r.box.maxY));

  const members: ClassifiedMember[] = raw.map((r) => {
    const { part, box, sizeX, sizeY, sizeZ, center } = r;
    const dims = [sizeX, sizeY, sizeZ].sort((a, b) => a - b);
    const minDim = dims[0];
    const midDim = dims[1];
    const maxDim = dims[2];
    const tilt = getTiltedAngleDeg(part);
    const nameLower = part.name.toLowerCase();

    let role: MemberRole = 'other';
    let spanAxis: 'x' | 'z' | null = null;
    let wallNormalAxis: 'x' | 'z' | null = null;
    let sectionMinMm = minDim;
    let sectionMaxMm = midDim;

    if (
      INSULATION_MATERIALS.has(part.materialId) ||
      /styropian|wełna|welna|izolacj|eps|xps/.test(nameLower)
    ) {
      role = 'insulation';
      if (sizeX < sizeZ * 0.35 && sizeY >= 150) wallNormalAxis = 'x';
      else if (sizeZ < sizeX * 0.35 && sizeY >= 150) wallNormalAxis = 'z';
    } else if (
      // Diagonal brace / knee brace (miecz / zastrzał / krzyżulec)
      (/zastrza|miecz|krzyżul|stężen|stezen|brace/.test(nameLower) ||
        (part.kind === 'profile' &&
          tilt >= 22 &&
          tilt <= 68 &&
          maxDim >= 220 &&
          maxDim <= 1700 &&
          box.maxY <= wallTopY + 120))
    ) {
      role = 'brace';
      spanAxis = sizeX >= sizeZ ? 'x' : 'z';
    } else if (
      // Inclined rafter (krokiew)
      /krokiew|krokwi|jętk|jetk|rafter/.test(nameLower) ||
      (tilt >= 4 &&
        tilt <= 65 &&
        (part.kind === 'profile' || part.kind === 'sloped') &&
        Math.min(part.width, part.height, part.depth) <= 140 &&
        Math.max(part.width, part.height, part.depth) >= 450 &&
        box.maxY >= wallTopY - 200)
    ) {
      role = 'rafter';
      spanAxis = sizeX >= sizeZ ? 'x' : 'z';
      sectionMinMm = Math.min(part.width, part.depth);
      sectionMaxMm = Math.min(Math.max(part.width, part.depth), part.height);
    } else if (
      // Vertical post / stud (słup / słupek)
      tilt < 12 &&
      sizeY >= 260 &&
      sizeY >= Math.max(sizeX, sizeZ) * 1.65 &&
      Math.max(sizeX, sizeZ) <= 260 &&
      Math.min(sizeX, sizeZ) >= 24
    ) {
      role = 'post';
      sectionMinMm = Math.min(sizeX, sizeZ);
      sectionMaxMm = Math.max(sizeX, sizeZ);
    } else if (
      // Horizontal beam / plate / purlin / joist / header
      tilt < 8 &&
      Math.max(sizeX, sizeZ) >= 280 &&
      Math.max(sizeX, sizeZ) >= Math.max(sizeY, Math.min(sizeX, sizeZ)) * 1.9 &&
      sizeY <= 300 &&
      Math.min(sizeX, sizeZ) <= 260 &&
      (part.kind === 'profile' ||
        /belka|oczep|murłat|murlat|podwalin|legar|płatew|platew|nadproż|rygiel|kantówk|łata|lata/.test(
          nameLower
        ) ||
        Math.min(sizeX, sizeZ) >= 32)
    ) {
      spanAxis = sizeX >= sizeZ ? 'x' : 'z';
      sectionMinMm = Math.min(sizeY, spanAxis === 'x' ? sizeZ : sizeX);
      sectionMaxMm = Math.max(sizeY, spanAxis === 'x' ? sizeZ : sizeX);
      if (box.minY <= groundY + 140) {
        role = 'sill_or_joist';
      } else if (
        preliminaryPostTops.length > 0 &&
        box.minY >= wallTopY - 220
      ) {
        role = 'top_plate';
      } else {
        role = 'header_or_beam';
      }
    } else if (
      // Planar sheathing / board / wall / floor / roof deck
      minDim <= 42 &&
      maxDim >= 240 &&
      midDim >= 140
    ) {
      if (
        tilt >= 4 ||
        /dach|pokryci|blach|gont|papa|połać|polac/.test(nameLower) ||
        part.materialId === 'roof_shingle' ||
        (sizeY <= 45 &&
          preliminaryPostTops.length > 0 &&
          box.minY >= wallTopY - 120)
      ) {
        role = 'roof_sheathing';
        spanAxis = sizeX >= sizeZ ? 'x' : 'z';
      } else if (sizeY <= 45 && box.minY <= groundY + 260) {
        role = 'floor_sheathing';
        spanAxis = sizeX >= sizeZ ? 'x' : 'z';
      } else if (tilt < 10 && (sizeX <= 42 || sizeZ <= 42) && sizeY >= 200) {
        role = 'wall_sheathing';
        wallNormalAxis = sizeX <= sizeZ ? 'x' : 'z';
        spanAxis = wallNormalAxis === 'x' ? 'z' : 'x';
      } else {
        role = 'other';
      }
    }

    return {
      part,
      box,
      sizeX,
      sizeY,
      sizeZ,
      center,
      role,
      spanAxis,
      wallNormalAxis,
      sectionMinMm,
      sectionMaxMm,
    };
  });

  return { members, groundY, wallTopY };
}

function resolveStructureProfile(
  requested: StructureProfile,
  members: ClassifiedMember[],
  timberConfigs?: Record<string, TimberStructureConfig>,
  roofConfigs?: Record<string, StandaloneRoofConfig>
): { profile: ResolvedStructureProfile; isTimberStructure: boolean } {
  const posts = members.filter((m) => m.role === 'post');
  const beams = members.filter(
    (m) =>
      m.role === 'sill_or_joist' ||
      m.role === 'top_plate' ||
      m.role === 'header_or_beam'
  );
  const rafters = members.filter((m) => m.role === 'rafter');
  const wallSheathing = members.filter((m) => m.role === 'wall_sheathing');
  const roofSheathing = members.filter((m) => m.role === 'roof_sheathing');
  const insulation = members.filter((m) => m.role === 'insulation');

  const timberPartCount = members.filter(
    (m) =>
      m.part.kind === 'profile' ||
      TIMBER_MATERIALS.has(m.part.materialId) ||
      m.role === 'post' ||
      m.role === 'rafter' ||
      m.role === 'brace'
  ).length;

  const hasTimberMeta =
    (timberConfigs && Object.keys(timberConfigs).length > 0) ||
    (roofConfigs && Object.keys(roofConfigs).length > 0);

  const hasFramingSkeleton =
    hasTimberMeta ||
    posts.length >= 2 ||
    rafters.length >= 2 ||
    (beams.length >= 3 && timberPartCount >= 3) ||
    insulation.length >= 1;

  if (requested !== 'auto') {
    return {
      profile: requested,
      isTimberStructure: members.length >= 2,
    };
  }

  if (!hasFramingSkeleton || members.length < 2) {
    return {
      profile: 'furniture_or_empty',
      isTimberStructure: false,
    };
  }

  // Compute overall structure height & footprint
  const maxPostH = posts.reduce((acc, p) => Math.max(acc, p.sizeY), 0);
  const hasDoorOpening = members.some(
    (m) =>
      m.part.kind === 'door' ||
      (m.part.cutouts && m.part.cutouts.length > 0)
  );

  // Heuristic auto-detection:
  // 1) Insulation present OR low/enclosed frame with wall sheathing -> insulated_frame (buda/domek)
  if (insulation.length > 0) {
    return { profile: 'insulated_frame', isTimberStructure: true };
  }
  if (
    maxPostH >= 1850 &&
    wallSheathing.length === 0 &&
    (posts.length >= 4 || rafters.length >= 2 || roofSheathing.length > 0)
  ) {
    return { profile: 'carport_pergola', isTimberStructure: true };
  }
  if (
    maxPostH >= 1750 &&
    wallSheathing.length >= 1 &&
    (hasDoorOpening || wallSheathing.length <= 5)
  ) {
    return { profile: 'vestibule', isTimberStructure: true };
  }
  if (wallSheathing.length >= 2 || (posts.length >= 4 && maxPostH < 1850)) {
    return { profile: 'insulated_frame', isTimberStructure: true };
  }
  return { profile: 'carport_pergola', isTimberStructure: true };
}

function getProfileLabel(profile: ResolvedStructureProfile): string {
  switch (profile) {
    case 'insulated_frame':
      return 'Szkielet ocieplany (buda / domek / altana zabudowana)';
    case 'carport_pergola':
      return 'Konstrukcja słupowo-belkowa (wiata garażowa / pergola)';
    case 'vestibule':
      return 'Wiatrołap / ganek / zabudowa wejściowa';
    case 'furniture_or_empty':
      return 'Mebel / scena bez szkieletu budowlanego';
  }
}

function pickPrimaryTimberMaterial(members: ClassifiedMember[]): MaterialId {
  const counts = new Map<MaterialId, number>();
  for (const m of members) {
    if (
      m.role === 'post' ||
      m.role === 'sill_or_joist' ||
      m.role === 'top_plate' ||
      m.role === 'header_or_beam' ||
      m.role === 'rafter'
    ) {
      counts.set(m.part.materialId, (counts.get(m.part.materialId) ?? 0) + 1);
    }
  }
  let best: MaterialId = 'pine_timber';
  let bestN = 0;
  counts.forEach((n, id) => {
    if (n > bestN) {
      bestN = n;
      best = id;
    }
  });
  return best;
}

/**
 * Checks whether a proposed new timber member collides solidly with existing structural members.
 */
function proposedPartCollides(
  spec: Omit<FurniturePart, 'id'>,
  existingMembers: ClassifiedMember[]
): boolean {
  const b = makeWorldBoxFromPartSpec(spec);
  for (const m of existingMembers) {
    if (m.role === 'insulation') continue;
    if (boxHasSolidIntersection(b, m.box, 4)) return true;
  }
  return false;
}

/**
 * Universal, 100% geometry-driven Structural Auto-Constructor Auditor.
 * Works on ANY wooden structure: doghouse (buda), carport (wiata garażowa),
 * vestibule (wiatrołap), shed, pergola, or custom hand-built frame.
 */
export function runAutoConstructorAudit(params: {
  parts: FurniturePart[];
  fastenersCount: number;
  requestedProfile: StructureProfile;
  snowZone: SnowLoadZone;
  cabinetConfigs?: Record<string, ParametricCabinetConfig>;
  timberConfigs?: Record<string, TimberStructureConfig>;
  roofConfigs?: Record<string, StandaloneRoofConfig>;
}): StructuralAuditSummary {
  const {
    parts,
    fastenersCount,
    requestedProfile,
    snowZone,
    cabinetConfigs,
    timberConfigs,
    roofConfigs,
  } = params;

  const { members, groundY, wallTopY } = classifyMembers(parts, cabinetConfigs);
  const { profile: detectedProfile, isTimberStructure } =
    resolveStructureProfile(requestedProfile, members, timberConfigs, roofConfigs);

  const posts = members.filter((m) => m.role === 'post');
  const sillsAndJoists = members.filter((m) => m.role === 'sill_or_joist');
  const topPlates = members.filter((m) => m.role === 'top_plate');
  const headersAndBeams = members.filter((m) => m.role === 'header_or_beam');
  const allBeams = [...sillsAndJoists, ...topPlates, ...headersAndBeams];
  const rafters = members.filter((m) => m.role === 'rafter');
  const braces = members.filter((m) => m.role === 'brace');
  const wallSheathing = members.filter((m) => m.role === 'wall_sheathing');
  const floorSheathing = members.filter((m) => m.role === 'floor_sheathing');
  const roofSheathing = members.filter((m) => m.role === 'roof_sheathing');
  const allSheathing = [...wallSheathing, ...floorSheathing, ...roofSheathing];
  const insulation = members.filter((m) => m.role === 'insulation');

  const stats = {
    posts: posts.length,
    beams: allBeams.length,
    rafters: rafters.length,
    braces: braces.length,
    sheathing: allSheathing.length,
    insulation: insulation.length,
    totalStructural: members.length,
  };

  const issues: StructuralAuditIssue[] = [];
  const passedChecks: string[] = [];

  if (!isTimberStructure || members.length < 2) {
    return {
      requestedProfile,
      detectedProfile,
      detectedProfileLabel: getProfileLabel(detectedProfile),
      snowZone,
      isTimberStructure: false,
      stats,
      passedChecks: [],
      issues: [],
      criticalCount: 0,
      warningCount: 0,
      fixableCount: 0,
    };
  }

  const timberMat = pickPrimaryTimberMaterial(members);
  const postAnchors = parts.filter(
    (p) => p.hardwareTag === 'post_anchor' || p.hardwareTag === 'leg'
  );

  // Compute global structural footprint bounds from frame members (posts + beams, fallback all)
  const frameMembers = posts.length > 0 || allBeams.length > 0 ? [...posts, ...allBeams] : members;
  const structBox: WorldBox = {
    minX: Math.min(...frameMembers.map((m) => m.box.minX)),
    maxX: Math.max(...frameMembers.map((m) => m.box.maxX)),
    minY: Math.min(...frameMembers.map((m) => m.box.minY)),
    maxY: Math.max(...frameMembers.map((m) => m.box.maxY)),
    minZ: Math.min(...frameMembers.map((m) => m.box.minZ)),
    maxZ: Math.max(...frameMembers.map((m) => m.box.maxZ)),
  };
  const structCenterX = (structBox.minX + structBox.maxX) / 2;
  const structCenterZ = (structBox.minZ + structBox.maxZ) / 2;
  const structSpanX = structBox.maxX - structBox.minX;
  const structSpanZ = structBox.maxZ - structBox.minZ;
  const structHeight = Math.max(
    1,
    (posts.length > 0 ? Math.max(...posts.map((p) => p.box.maxY)) : structBox.maxY) -
      groundY
  );

  // Typical stud/post cross-section for generating matching auto-fix timber members
  const typicalStudSec =
    posts.length > 0
      ? Math.round(
          posts.reduce((acc, p) => acc + p.sectionMinMm, 0) / posts.length
        )
      : allBeams.length > 0
        ? Math.round(
            allBeams.reduce((acc, b) => acc + b.sectionMinMm, 0) / allBeams.length
          )
        : 50;
  const clampedStudSec = Math.max(35, Math.min(160, typicalStudSec));

  // =========================================================================
  // RULE 1: GRAVITY LOAD PATH & FLOATING MEMBERS (Universal)
  // =========================================================================
  const memberIds = members.map((m) => m.part.id);
  const groundedSet = new Set<string>();
  const adj = new Map<string, Set<string>>();
  for (const id of memberIds) adj.set(id, new Set());

  // Seed grounded members: bottom within 120mm of groundY OR resting on post anchor / leg
  for (const m of members) {
    if (m.box.minY <= Math.max(120, groundY + 120)) {
      groundedSet.add(m.part.id);
      continue;
    }
    for (const anc of postAnchors) {
      const aBox = getPartWorldBox(anc);
      if (boxesTouchOrOverlap(m.box, aBox, 14)) {
        groundedSet.add(m.part.id);
        break;
      }
    }
  }

  for (let i = 0; i < members.length; i++) {
    for (let j = i + 1; j < members.length; j++) {
      if (boxesTouchOrOverlap(members[i].box, members[j].box, 12)) {
        adj.get(members[i].part.id)!.add(members[j].part.id);
        adj.get(members[j].part.id)!.add(members[i].part.id);
      }
    }
  }

  // BFS from grounded supports
  const reachable = new Set<string>(groundedSet);
  const queue = Array.from(groundedSet);
  while (queue.length > 0) {
    const curr = queue.shift()!;
    const neighbors = adj.get(curr);
    if (!neighbors) continue;
    neighbors.forEach((nextId) => {
      if (!reachable.has(nextId)) {
        reachable.add(nextId);
        queue.push(nextId);
      }
    });
  }

  let floatingCount = 0;
  for (const m of members) {
    if (reachable.has(m.part.id)) continue;
    floatingCount++;
    // Find highest reachable support directly underneath in XZ footprint
    let bestSupportY = groundY;
    for (const other of members) {
      if (!reachable.has(other.part.id)) continue;
      if (
        other.box.maxY <= m.box.minY + 2 &&
        boxesOverlap1D(m.box.minX, m.box.maxX, other.box.minX, other.box.maxX, 4) > 0 &&
        boxesOverlap1D(m.box.minZ, m.box.maxZ, other.box.minZ, other.box.maxZ, 4) > 0
      ) {
        if (other.box.maxY > bestSupportY) bestSupportY = other.box.maxY;
      }
    }
    const dropGapMm = roundMm(m.box.minY - bestSupportY);
    const nextY = roundMm(m.part.position[1] - (m.box.minY - bestSupportY));

    issues.push({
      id: `ac-float-${m.part.id}`,
      rule: 'load_path',
      severity: 'critical',
      title: `Brak podparcia (element wisi ${dropGapMm} mm nad podporą): ${m.part.name}`,
      detail: `Element nie ma żadnego styku ani ścieżki przenoszenia obciążeń do podłoża lub podpartego szkieletu (szczelina ${dropGapMm} mm).`,
      recommendation:
        'Opuść element bezpośrednio na konstrukcję nośną lub podeprzyj go słupkiem/podwaliną.',
      partId: m.part.id,
      focusPointMm: m.center,
      markerBox: {
        ...m.box,
        color: 'red',
        label: `Wisi ${dropGapMm} mm`,
      },
      fix:
        dropGapMm > 0
          ? {
              kind: 'move_parts',
              label: `Opuść na podporę (-${dropGapMm} mm)`,
              updates: [
                {
                  partId: m.part.id,
                  position: [m.part.position[0], nextY, m.part.position[2]],
                },
              ],
            }
          : undefined,
    });
  }
  if (floatingCount === 0) {
    passedChecks.push('Ścieżka obciążeń: wszystkie elementy konstrukcyjne mają podparcie do podłoża');
  }

  // =========================================================================
  // RULE 2: INTERIOR CORNER NAILING BACKER CHECK (L-Corner / California Corner)
  // Crucial for insulated doghouses (buda), sheds, vestibules (wiatrołap)!
  // =========================================================================
  const shouldCheckCorners =
    detectedProfile === 'insulated_frame' ||
    detectedProfile === 'vestibule' ||
    wallSheathing.length > 0 ||
    insulation.length > 0;

  let cornerIssuesFound = 0;
  if (shouldCheckCorners && posts.length >= 4 && structSpanX >= 350 && structSpanZ >= 350) {
    const cornerDefs: Array<{
      id: string;
      label: string;
      cornerX: number;
      cornerZ: number;
      inwardX: 1 | -1;
      inwardZ: 1 | -1;
    }> = [
      {
        id: 'fl',
        label: 'przedni-lewy',
        cornerX: structBox.minX,
        cornerZ: structBox.maxZ,
        inwardX: 1,
        inwardZ: -1,
      },
      {
        id: 'fr',
        label: 'przedni-prawy',
        cornerX: structBox.maxX,
        cornerZ: structBox.maxZ,
        inwardX: -1,
        inwardZ: -1,
      },
      {
        id: 'bl',
        label: 'tylny-lewy',
        cornerX: structBox.minX,
        cornerZ: structBox.minZ,
        inwardX: 1,
        inwardZ: 1,
      },
      {
        id: 'br',
        label: 'tylny-prawy',
        cornerX: structBox.maxX,
        cornerZ: structBox.minZ,
        inwardX: -1,
        inwardZ: 1,
      },
    ];

    for (const c of cornerDefs) {
      // Find the corner post closest to this corner within 180 mm
      const nearbyPosts = posts.filter((p) => {
        const dx = c.inwardX > 0 ? p.box.minX - c.cornerX : c.cornerX - p.box.maxX;
        const dz = c.inwardZ > 0 ? p.box.minZ - c.cornerZ : c.cornerZ - p.box.maxZ;
        return dx >= -25 && dx <= 160 && dz >= -25 && dz <= 160;
      });
      if (nearbyPosts.length === 0) continue;

      // Pick the outermost corner post
      const cornerPost = nearbyPosts.sort((a, b) => {
        const da = Math.hypot(a.center[0] - c.cornerX, a.center[2] - c.cornerZ);
        const db = Math.hypot(b.center[0] - c.cornerX, b.center[2] - c.cornerZ);
        return da - db;
      })[0];

      // Determine wall thickness along X (for Z-running wall) and along Z (for X-running wall)
      const wallDepthX = cornerPost.sizeX;
      const wallDepthZ = cornerPost.sizeZ;

      // Inner re-entrant corner point: where interior sheathing of Wall X meets Wall Z
      const innerCornerX = c.inwardX > 0 ? cornerPost.box.maxX : cornerPost.box.minX;
      const innerCornerZ = c.inwardZ > 0 ? cornerPost.box.maxZ : cornerPost.box.minZ;

      // Required nailing strip width for interior boards (>= 25 mm of solid timber past the inner corner face)
      const backerReachMm = 28;
      // Zone A: inside face of Z-running wall (board runs along Z, sits at X = innerCornerX, extends inward along Z from innerCornerZ)
      const zoneAlongZ: WorldBox = {
        minX: c.inwardX > 0 ? cornerPost.box.minX : cornerPost.box.minX,
        maxX: c.inwardX > 0 ? cornerPost.box.maxX : cornerPost.box.maxX,
        minY: cornerPost.box.minY + 40,
        maxY: cornerPost.box.maxY - 40,
        minZ: c.inwardZ > 0 ? innerCornerZ + 2 : innerCornerZ - backerReachMm - 2,
        maxZ: c.inwardZ > 0 ? innerCornerZ + backerReachMm + 2 : innerCornerZ - 2,
      };
      // Zone B: inside face of X-running wall (board runs along X, sits at Z = innerCornerZ, extends inward along X from innerCornerX)
      const zoneAlongX: WorldBox = {
        minX: c.inwardX > 0 ? innerCornerX + 2 : innerCornerX - backerReachMm - 2,
        maxX: c.inwardX > 0 ? innerCornerX + backerReachMm + 2 : innerCornerX - 2,
        minY: cornerPost.box.minY + 40,
        maxY: cornerPost.box.maxY - 40,
        minZ: cornerPost.box.minZ,
        maxZ: cornerPost.box.maxZ,
      };

      // Check if ANY vertical post provides nailing backing in Zone A (along Z wall) or Zone B (along X wall)
      const hasBackerAlongZ = posts.some(
        (p) =>
          p.part.id !== cornerPost.part.id &&
          boxesOverlap1D(p.box.minY, p.box.maxY, zoneAlongZ.minY, zoneAlongZ.maxY) >
            cornerPost.sizeY * 0.5 &&
          // Must touch the interior face X = innerCornerX (within 8mm) and extend into Z cavity >= 20mm
          Math.abs(
            (c.inwardX > 0 ? p.box.maxX : p.box.minX) - innerCornerX
          ) <= 12 &&
          boxesOverlap1D(p.box.minZ, p.box.maxZ, zoneAlongZ.minZ, zoneAlongZ.maxZ) >= 20
      );

      const hasBackerAlongX = posts.some(
        (p) =>
          p.part.id !== cornerPost.part.id &&
          boxesOverlap1D(p.box.minY, p.box.maxY, zoneAlongX.minY, zoneAlongX.maxY) >
            cornerPost.sizeY * 0.5 &&
          Math.abs(
            (c.inwardZ > 0 ? p.box.maxZ : p.box.minZ) - innerCornerZ
          ) <= 12 &&
          boxesOverlap1D(p.box.minX, p.box.maxX, zoneAlongX.minX, zoneAlongX.maxX) >= 20
      );

      // Also check if corner post itself is an L-composite or wider than adjacent plates (meaning it already protrudes >= 22mm inward past wall depth)
      const adjPlatesZ = allBeams.filter(
        (b) =>
          b.spanAxis === 'z' &&
          boxesTouchOrOverlap(b.box, cornerPost.box, 14)
      );
      const adjPlatesX = allBeams.filter(
        (b) =>
          b.spanAxis === 'x' &&
          boxesTouchOrOverlap(b.box, cornerPost.box, 14)
      );

      const plateDepthX =
        adjPlatesZ.length > 0 ? Math.min(...adjPlatesZ.map((b) => b.sizeX)) : wallDepthX;
      const plateDepthZ =
        adjPlatesX.length > 0 ? Math.min(...adjPlatesX.map((b) => b.sizeZ)) : wallDepthZ;

      const postAlreadyBacksZ = cornerPost.sizeZ >= plateDepthZ + 22;
      const postAlreadyBacksX = cornerPost.sizeX >= plateDepthX + 22;

      const needsZ = !hasBackerAlongZ && !postAlreadyBacksZ;
      const needsX = !hasBackerAlongX && !postAlreadyBacksX;

      if (!needsZ && !needsX) continue;
      // Only flag when BOTH or the critical unbacked interior corner lacks backing:
      // In a real L-corner (California corner), adding ONE backer stud turned flat (or stepped inward) gives solid backing for the perpendicular wall while keeping full insulation cavity!
      // Specifically, if BOTH sides lack backing, inserting an L-backer stud on the X-wall AND/OR Z-wall fixes interior sheathing mounting cleanly!
      cornerIssuesFound++;

      // Build clean, non-colliding California / L-corner nailing stud(s)
      const backerHeight = roundMm(cornerPost.sizeY);
      const backerCenterY = roundMm(cornerPost.center[1]);
      const backerThickness = Math.max(28, Math.min(45, Math.round(clampedStudSec * 0.75)));
      const backerWidth = Math.max(40, Math.min(wallDepthX, clampedStudSec));

      const fixParts: Omit<FurniturePart, 'id'>[] = [];

      // First choice: place nailing backer flush with interior face of Wall Z (extending inward along Z from innerCornerZ)
      if (needsZ) {
        const bx = roundMm(
          c.inwardX > 0
            ? innerCornerX - backerThickness / 2
            : innerCornerX + backerThickness / 2
        );
        const bz = roundMm(
          c.inwardZ > 0
            ? innerCornerZ + backerWidth / 2
            : innerCornerZ - backerWidth / 2
        );
        const specZ: Omit<FurniturePart, 'id'> = {
          name: `Listwa narożna L (${c.label} — ściana Z)`,
          kind: 'profile',
          materialId: timberMat,
          width: backerThickness,
          height: backerHeight,
          depth: backerWidth,
          position: [bx, backerCenterY, bz],
          rotation: [0, 0, 0],
          groupId: cornerPost.part.groupId,
        };
        if (!proposedPartCollides(specZ, members)) {
          fixParts.push(specZ);
        }
      }

      // Second choice: also place nailing backer flush with interior face of Wall X (extending inward along X from innerCornerX)
      if (needsX) {
        const bx = roundMm(
          c.inwardX > 0
            ? innerCornerX + backerWidth / 2
            : innerCornerX - backerWidth / 2
        );
        const bz = roundMm(
          c.inwardZ > 0
            ? innerCornerZ - backerThickness / 2
            : innerCornerZ + backerThickness / 2
        );
        const specX: Omit<FurniturePart, 'id'> = {
          name: `Listwa narożna L (${c.label} — ściana X)`,
          kind: 'profile',
          materialId: timberMat,
          width: backerWidth,
          height: backerHeight,
          depth: backerThickness,
          position: [bx, backerCenterY, bz],
          rotation: [0, 0, 0],
          groupId: cornerPost.part.groupId,
        };
        if (!proposedPartCollides(specX, members)) {
          fixParts.push(specX);
        }
      }

      const missingDesc =
        needsX && needsZ
          ? 'obu wewnętrznych ścian (osi X i Z)'
          : needsZ
            ? 'wewnętrznej płyty w osi Z'
            : 'wewnętrznej płyty w osi X';

      issues.push({
        id: `ac-corner-${c.id}`,
        rule: 'corner_backing',
        severity:
          detectedProfile === 'insulated_frame' || insulation.length > 0
            ? 'critical'
            : 'warning',
        title: `Narożnik ${c.label}: brak oparcia pod wewnętrzną płytę (narożnik L)`,
        detail: `Pojedynczy słupek narożny (${roundMm(cornerPost.sizeX)}×${roundMm(cornerPost.sizeZ)} mm) nie daje powierzchni do przykręcenia ${missingDesc} od środka — krawędź płyty wewnętrznej nie ma w co wkręcić wkrętów.`,
        recommendation:
          'Dodaj wewnętrzną listwę / słupek narożny typu L (tzw. California Corner), zlicowany z wnętrzem ramy. Zachowasz miejsce na ciągłe ocieplenie styropianem/wełną i zyskasz pewne oparcie pod wkręty.',
        partId: cornerPost.part.id,
        focusPointMm: [innerCornerX, backerCenterY, innerCornerZ],
        markerBox: {
          minX: Math.min(cornerPost.box.minX, innerCornerX - 30),
          maxX: Math.max(cornerPost.box.maxX, innerCornerX + 30),
          minY: cornerPost.box.minY,
          maxY: cornerPost.box.maxY,
          minZ: Math.min(cornerPost.box.minZ, innerCornerZ - 30),
          maxZ: Math.max(cornerPost.box.maxZ, innerCornerZ + 30),
          color:
            detectedProfile === 'insulated_frame' || insulation.length > 0
              ? 'red'
              : 'amber',
          label: `Narożnik L (${c.label})`,
        },
        fix:
          fixParts.length > 0
            ? {
                kind: 'add_parts',
                label:
                  fixParts.length > 1
                    ? `Dodaj ${fixParts.length} listwy narożne L`
                    : 'Dodaj listwę narożną L',
                parts: fixParts,
              }
            : undefined,
      });
    }
    if (cornerIssuesFound === 0) {
      passedChecks.push('Narożniki szkieletu: wszystkie narożniki mają oparcie montażowe dla poszycia wewnętrznego');
    }
  }

  // =========================================================================
  // RULE 3: UNSUPPORTED SHEATHING EDGES (Mid-air panel seams)
  // =========================================================================
  let unsupportedSheathingEdges = 0;
  for (const sh of wallSheathing) {
    if (!sh.wallNormalAxis || !sh.spanAxis) continue;
    const isNormalX = sh.wallNormalAxis === 'x';
    const edges = isNormalX
      ? [
          { coord: sh.box.minZ, label: 'tylnej/lewej' },
          { coord: sh.box.maxZ, label: 'przedniej/prawej' },
        ]
      : [
          { coord: sh.box.minX, label: 'lewej' },
          { coord: sh.box.maxX, label: 'prawej' },
        ];

    for (const edge of edges) {
      // Check if any vertical post stands behind this edge (within 15 mm of board plane and overlapping the edge by >= 12 mm)
      const supported = posts.some((p) => {
        const yOverlap = boxesOverlap1D(p.box.minY, p.box.maxY, sh.box.minY, sh.box.maxY);
        if (yOverlap < sh.sizeY * 0.45) return false;
        const planeDist = isNormalX
          ? Math.max(0, p.box.minX - sh.box.maxX, sh.box.minX - p.box.maxX)
          : Math.max(0, p.box.minZ - sh.box.maxZ, sh.box.minZ - p.box.maxZ);
        if (planeDist > 20) return false;
        const pMin = isNormalX ? p.box.minZ : p.box.minX;
        const pMax = isNormalX ? p.box.maxZ : p.box.maxX;
        return edge.coord >= pMin - 18 && edge.coord <= pMax + 18;
      });

      if (!supported && posts.length >= 2) {
        unsupportedSheathingEdges++;
        // Determine inward side of the wall sheathing (toward structure center)
        const inwardSign = isNormalX
          ? sh.center[0] > structCenterX
            ? -1
            : 1
          : sh.center[2] > structCenterZ
            ? -1
            : 1;
        const studPosX = isNormalX
          ? roundMm(
              inwardSign > 0
                ? sh.box.maxX + clampedStudSec / 2
                : sh.box.minX - clampedStudSec / 2
            )
          : roundMm(edge.coord);
        const studPosZ = isNormalX
          ? roundMm(edge.coord)
          : roundMm(
              inwardSign > 0
                ? sh.box.maxZ + clampedStudSec / 2
                : sh.box.minZ - clampedStudSec / 2
            );

        // Trim stud height cleanly to wall posts height if available
        const refMinY = posts.length > 0 ? Math.min(...posts.map((p) => p.box.minY)) : sh.box.minY;
        const refMaxY = posts.length > 0 ? Math.max(...posts.map((p) => p.box.maxY)) : sh.box.maxY;
        const studH = Math.max(200, roundMm(refMaxY - refMinY));
        const studY = roundMm((refMinY + refMaxY) / 2);

        const fixSpec: Omit<FurniturePart, 'id'> = {
          name: `Słupek pod krawędź (${sh.part.name})`,
          kind: 'profile',
          materialId: timberMat,
          width: clampedStudSec,
          height: studH,
          depth: clampedStudSec,
          position: [studPosX, studY, studPosZ],
          rotation: [0, 0, 0],
          groupId: sh.part.groupId,
        };

        const canPlace = !proposedPartCollides(fixSpec, members);

        issues.push({
          id: `ac-edge-${sh.part.id}-${edge.label}`,
          rule: 'sheathing_support',
          severity: 'warning',
          title: `Niepodparta krawędź płyty: ${sh.part.name}`,
          detail: `Na ${edge.label} krawędzi poszycia brak słupka konstrukcyjnego pod wkręty — krawędź płyty wisi w powietrzu i będzie pracować.`,
          recommendation:
            'Wstaw słupek podpierający dokładnie za krawędzią płyty, aby móc ją stabilnie przykręcić.',
          partId: sh.part.id,
          focusPointMm: [studPosX, studY, studPosZ],
          markerBox: {
            minX: studPosX - clampedStudSec / 2,
            maxX: studPosX + clampedStudSec / 2,
            minY: refMinY,
            maxY: refMaxY,
            minZ: studPosZ - clampedStudSec / 2,
            maxZ: studPosZ + clampedStudSec / 2,
            color: 'amber',
            label: 'Brak słupka pod krawędzią',
          },
          fix: canPlace
            ? {
                kind: 'add_parts',
                label: 'Wstaw słupek pod krawędź',
                parts: [fixSpec],
              }
            : undefined,
        });
      }
    }
  }
  if (wallSheathing.length > 0 && unsupportedSheathingEdges === 0) {
    passedChecks.push('Poszycie ścienne: krawędzie płyt opierają się na słupkach szkieletu');
  }

  // =========================================================================
  // RULE 4: FRAMING SPACING (Wall Studs, Floor Joists, Rafters)
  // =========================================================================
  let spacingIssuesFound = 0;

  // 4A. Wall stud spacing along outer wall planes (for insulated_frame & vestibule)
  if (
    (detectedProfile === 'insulated_frame' || detectedProfile === 'vestibule') &&
    posts.length >= 4
  ) {
    const wallSheathingThickness =
      wallSheathing.length > 0
        ? Math.min(...wallSheathing.map((s) => Math.min(s.sizeX, s.sizeZ)))
        : 12;
    // Real carpentry rule: 10–12mm OSB/sklejka max ~650mm clear bay (or 1020mm for 15–18mm / EPS 1000mm sheet)
    const maxStudBayMm =
      wallSheathingThickness <= 13 ? 720 : 1020;

    // Group posts along the 4 perimeter wall lines (minX, maxX, minZ, maxZ)
    const wallPlanes: Array<{
      id: string;
      label: string;
      axis: 'x' | 'z';
      planeCoord: number;
      members: ClassifiedMember[];
    }> = [
      {
        id: 'front',
        label: 'ściana przednia',
        axis: 'x',
        planeCoord: structBox.maxZ,
        members: posts.filter((p) => Math.abs(p.box.maxZ - structBox.maxZ) <= 95),
      },
      {
        id: 'back',
        label: 'ściana tylna',
        axis: 'x',
        planeCoord: structBox.minZ,
        members: posts.filter((p) => Math.abs(p.box.minZ - structBox.minZ) <= 95),
      },
      {
        id: 'left',
        label: 'ściana lewa',
        axis: 'z',
        planeCoord: structBox.minX,
        members: posts.filter((p) => Math.abs(p.box.minX - structBox.minX) <= 95),
      },
      {
        id: 'right',
        label: 'ściana prawa',
        axis: 'z',
        planeCoord: structBox.maxX,
        members: posts.filter((p) => Math.abs(p.box.maxX - structBox.maxX) <= 95),
      },
    ];

    for (const wp of wallPlanes) {
      if (wp.members.length < 2) continue;
      const sorted = [...wp.members].sort((a, b) =>
        wp.axis === 'x' ? a.center[0] - b.center[0] : a.center[2] - b.center[2]
      );
      for (let i = 0; i < sorted.length - 1; i++) {
        const a = sorted[i];
        const b = sorted[i + 1];
        const clearBayMm =
          wp.axis === 'x' ? b.box.minX - a.box.maxX : b.box.minZ - a.box.maxZ;
        if (clearBayMm <= maxStudBayMm) continue;

        // Check if this bay is an intentional doorway opening (door part or cutout overlapping bay)
        const midCoord =
          wp.axis === 'x'
            ? (a.box.maxX + b.box.minX) / 2
            : (a.box.maxZ + b.box.minZ) / 2;
        const hasOpeningHere = parts.some((p) => {
          if (p.kind === 'door') {
            const dBox = getPartWorldBox(p);
            const c = wp.axis === 'x' ? (dBox.minX + dBox.maxX) / 2 : (dBox.minZ + dBox.maxZ) / 2;
            return Math.abs(c - midCoord) < clearBayMm * 0.45;
          }
          if (p.cutouts && p.cutouts.length > 0) {
            const pBox = getPartWorldBox(p);
            const touchesWall =
              wp.axis === 'x'
                ? Math.abs((pBox.minZ + pBox.maxZ) / 2 - wp.planeCoord) < 120
                : Math.abs((pBox.minX + pBox.maxX) / 2 - wp.planeCoord) < 120;
            return touchesWall;
          }
          return false;
        });
        if (hasOpeningHere && clearBayMm <= 1250) continue;

        spacingIssuesFound++;
        const neededStuds = Math.max(1, Math.ceil(clearBayMm / maxStudBayMm) - 1);
        const step = clearBayMm / (neededStuds + 1);
        const avgMinY = Math.min(a.box.minY, b.box.minY);
        const avgMaxY = Math.min(a.box.maxY, b.box.maxY);
        const studH = Math.max(200, roundMm(avgMaxY - avgMinY));
        const studY = roundMm((avgMinY + avgMaxY) / 2);
        const alignedPlane =
          wp.axis === 'x'
            ? roundMm((a.center[2] + b.center[2]) / 2)
            : roundMm((a.center[0] + b.center[0]) / 2);
        const sx = roundMm(Math.min(a.sizeX, b.sizeX));
        const sz = roundMm(Math.min(a.sizeZ, b.sizeZ));

        const newStuds: Omit<FurniturePart, 'id'>[] = [];
        for (let k = 1; k <= neededStuds; k++) {
          const coord = roundMm(
            (wp.axis === 'x' ? a.box.maxX : a.box.maxZ) + step * k
          );
          const spec: Omit<FurniturePart, 'id'> = {
            name: `Słupek pośredni (${wp.label})`,
            kind: 'profile',
            materialId: timberMat,
            width: sx,
            height: studH,
            depth: sz,
            position:
              wp.axis === 'x'
                ? [coord, studY, alignedPlane]
                : [alignedPlane, studY, coord],
            rotation: [0, 0, 0],
            groupId: a.part.groupId,
          };
          if (!proposedPartCollides(spec, members)) {
            newStuds.push(spec);
          }
        }

        issues.push({
          id: `ac-stud-span-${wp.id}-${i}`,
          rule: 'spacing',
          severity: clearBayMm > maxStudBayMm * 1.35 ? 'critical' : 'warning',
          title: `Zbyt duży rozstaw słupków (${roundMm(clearBayMm)} mm) — ${wp.label}`,
          detail: `Światło między słupkami wynosi ${roundMm(clearBayMm)} mm (zalecane maks. ${maxStudBayMm} mm dla poszycia ${roundMm(wallSheathingThickness)} mm i stabilnego ułożenia izolacji).`,
          recommendation: `Wstaw ${neededStuds === 1 ? 'słupek pośredni' : `${neededStuds} słupki pośrednie`} w osi ściany, aby usztywnić poszycie i podzielić pole izolacji.`,
          partId: a.part.id,
          secondaryPartId: b.part.id,
          focusPointMm:
            wp.axis === 'x'
              ? [midCoord, studY, alignedPlane]
              : [alignedPlane, studY, midCoord],
          markerBox:
            wp.axis === 'x'
              ? {
                  minX: a.box.maxX,
                  maxX: b.box.minX,
                  minY: avgMinY,
                  maxY: avgMaxY,
                  minZ: alignedPlane - sz / 2,
                  maxZ: alignedPlane + sz / 2,
                  color: 'amber',
                  label: `Rozstaw ${roundMm(clearBayMm)} mm`,
                }
              : {
                  minX: alignedPlane - sx / 2,
                  maxX: alignedPlane + sx / 2,
                  minY: avgMinY,
                  maxY: avgMaxY,
                  minZ: a.box.maxZ,
                  maxZ: b.box.minZ,
                  color: 'amber',
                  label: `Rozstaw ${roundMm(clearBayMm)} mm`,
                },
          fix:
            newStuds.length > 0
              ? {
                  kind: 'add_parts',
                  label:
                    newStuds.length === 1
                      ? 'Wstaw słupek pośredni'
                      : `Wstaw ${newStuds.length} słupki pośrednie`,
                  parts: newStuds,
                }
              : undefined,
        });
      }
    }
  }

  // 4B. Floor joist spacing under floor sheathing (e.g. doghouse / shed / porch floor)
  for (const fl of floorSheathing) {
    const flThickness = fl.sizeY;
    const maxJoistSpan = flThickness <= 18 ? 550 : 680;
    const minFootprintSpan = Math.min(fl.sizeX, fl.sizeZ);
    if (minFootprintSpan <= maxJoistSpan) continue;

    // Find sill/joist beams directly under this floor panel
    const joistsUnder = sillsAndJoists.filter(
      (j) =>
        j.box.maxY <= fl.box.minY + 12 &&
        j.box.maxY >= fl.box.minY - 35 &&
        boxesOverlap1D(j.box.minX, j.box.maxX, fl.box.minX, fl.box.maxX) > 60 &&
        boxesOverlap1D(j.box.minZ, j.box.maxZ, fl.box.minZ, fl.box.maxZ) > 60
    );

    const spanAlongX = fl.sizeX <= fl.sizeZ;
    const dirJoists = joistsUnder.filter((j) =>
      spanAlongX ? j.spanAxis === 'x' : j.spanAxis === 'z'
    );

    // Measure largest unsupported clear span across the floor panel
    const perpMin = spanAlongX ? fl.box.minZ : fl.box.minX;
    const perpMax = spanAlongX ? fl.box.maxZ : fl.box.maxX;
    const intervals = dirJoists
      .map((j) =>
        spanAlongX ? [j.box.minZ, j.box.maxZ] : [j.box.minX, j.box.maxX]
      )
      .sort((a, b) => a[0] - b[0]);

    let worstGap = 0;
    let gapStart = perpMin;
    let gapEnd = perpMax;
    if (intervals.length === 0) {
      worstGap = perpMax - perpMin;
    } else {
      let cursor = perpMin;
      for (const [s, e] of intervals) {
        if (s - cursor > worstGap) {
          worstGap = s - cursor;
          gapStart = cursor;
          gapEnd = s;
        }
        cursor = Math.max(cursor, e);
      }
      if (perpMax - cursor > worstGap) {
        worstGap = perpMax - cursor;
        gapStart = cursor;
        gapEnd = perpMax;
      }
    }

    if (worstGap > maxJoistSpan) {
      spacingIssuesFound++;
      const needed = Math.max(1, Math.ceil(worstGap / maxJoistSpan) - 1);
      const step = worstGap / (needed + 1);
      const joistH =
        joistsUnder.length > 0
          ? roundMm(joistsUnder[0].sizeY)
          : Math.max(40, Math.min(80, clampedStudSec));
      const joistW =
        joistsUnder.length > 0
          ? roundMm(joistsUnder[0].sectionMinMm)
          : clampedStudSec;
      const joistY = roundMm(fl.box.minY - joistH / 2);
      const newJoists: Omit<FurniturePart, 'id'>[] = [];
      for (let k = 1; k <= needed; k++) {
        const c = roundMm(gapStart + step * k);
        const spec: Omit<FurniturePart, 'id'> = {
          name: `Legar podłogowy ${k}`,
          kind: 'profile',
          materialId: timberMat,
          width: spanAlongX ? roundMm(fl.sizeX - 2 * joistW) : joistW,
          height: joistH,
          depth: spanAlongX ? joistW : roundMm(fl.sizeZ - 2 * joistW),
          position: spanAlongX
            ? [roundMm(fl.center[0]), joistY, c]
            : [c, joistY, roundMm(fl.center[2])],
          rotation: [0, 0, 0],
          groupId: fl.part.groupId,
        };
        if (spec.width >= 100 && spec.depth >= 24 && !proposedPartCollides(spec, members)) {
          newJoists.push(spec);
        }
      }

      issues.push({
        id: `ac-joist-${fl.part.id}`,
        rule: 'spacing',
        severity: worstGap > maxJoistSpan * 1.4 ? 'critical' : 'warning',
        title: `Brak legarów pod podłogą (rozpiętość ${roundMm(worstGap)} mm): ${fl.part.name}`,
        detail: `Płyta podłogowa grubości ${roundMm(flThickness)} mm ma niepodparty odcinek ${roundMm(worstGap)} mm (zalecany rozstaw legarów maks. ${maxJoistSpan} mm) — podłoga będzie się uginać.`,
        recommendation: `Dodaj ${needed === 1 ? 'legar pośredni' : `${needed} legary pośrednie`} pod płytą podłogową.`,
        partId: fl.part.id,
        focusPointMm: [fl.center[0], fl.box.minY, fl.center[2]],
        markerBox: {
          minX: spanAlongX ? fl.box.minX : gapStart,
          maxX: spanAlongX ? fl.box.maxX : gapEnd,
          minY: Math.max(0, fl.box.minY - joistH),
          maxY: fl.box.minY,
          minZ: spanAlongX ? gapStart : fl.box.minZ,
          maxZ: spanAlongX ? gapEnd : fl.box.maxZ,
          color: 'amber',
          label: `Brak legarów (${roundMm(worstGap)} mm)`,
        },
        fix:
          newJoists.length > 0
            ? {
                kind: 'add_parts',
                label:
                  newJoists.length === 1
                    ? 'Wstaw legar podłogowy'
                    : `Wstaw ${newJoists.length} legary podłogowe`,
                parts: newJoists,
              }
            : undefined,
      });
    }
  }

  // 4C. Rafter spacing check (for carports, vestibules, roofs)
  if (rafters.length >= 2) {
    // Group rafters by dominant span axis
    for (const axis of ['x', 'z'] as const) {
      const grp = rafters.filter((r) => r.spanAxis === axis);
      if (grp.length < 2) continue;
      // Sort perpendicular to rafter span axis
      const sorted = [...grp].sort((a, b) =>
        axis === 'x' ? a.center[2] - b.center[2] : a.center[0] - b.center[0]
      );
      const maxRafterSpacingMm = snowZone >= 4 ? 850 : 1000;

      for (let i = 0; i < sorted.length - 1; i++) {
        const a = sorted[i];
        const b = sorted[i + 1];
        // Skip opposite halves of a gable roof (same perp coordinate, separated along span axis)
        const perpDist =
          axis === 'x'
            ? Math.abs(b.center[2] - a.center[2])
            : Math.abs(b.center[0] - a.center[0]);
        if (perpDist < 120) continue;
        // Ensure they belong to the same roof slope side (overlapping along span axis)
        const spanOverlap =
          axis === 'x'
            ? boxesOverlap1D(a.box.minX, a.box.maxX, b.box.minX, b.box.maxX)
            : boxesOverlap1D(a.box.minZ, a.box.maxZ, b.box.minZ, b.box.maxZ);
        if (spanOverlap < Math.min(a.sizeX, b.sizeX, a.sizeZ, b.sizeZ) * 0.4) continue;

        if (perpDist > maxRafterSpacingMm) {
          spacingIssuesFound++;
          const midCoord =
            axis === 'x'
              ? roundMm((a.center[2] + b.center[2]) / 2)
              : roundMm((a.center[0] + b.center[0]) / 2);

          const clonedRafter: Omit<FurniturePart, 'id'> = {
            ...structuredClone(a.part),
            name: `Krokiew pośrednia`,
            position:
              axis === 'x'
                ? [a.part.position[0], a.part.position[1], midCoord]
                : [midCoord, a.part.position[1], a.part.position[2]],
          };
          delete (clonedRafter as Partial<FurniturePart>).id;

          issues.push({
            id: `ac-rafter-span-${a.part.id}-${b.part.id}`,
            rule: 'spacing',
            severity: perpDist > maxRafterSpacingMm * 1.25 ? 'critical' : 'warning',
            title: `Zbyt duży rozstaw krokwi (${roundMm(perpDist)} mm w osiach)`,
            detail: `Odległość między krokwiami wynosi ${roundMm(perpDist)} mm — dla strefy śniegowej ${snowZone} (PN-EN 1991-1-3) zalecany maks. rozstaw osiowy to ${maxRafterSpacingMm} mm.`,
            recommendation:
              'Wstaw krokiew pośrednią, aby zmniejszyć obciążenie śniegiem na pojedynczą krokiew i pokrycie dachu.',
            partId: a.part.id,
            secondaryPartId: b.part.id,
            focusPointMm:
              axis === 'x'
                ? [a.center[0], a.center[1], midCoord]
                : [midCoord, a.center[1], a.center[2]],
            markerBox: {
              minX: Math.min(a.box.minX, b.box.minX),
              maxX: Math.max(a.box.maxX, b.box.maxX),
              minY: Math.min(a.box.minY, b.box.minY),
              maxY: Math.max(a.box.maxY, b.box.maxY),
              minZ: Math.min(a.box.minZ, b.box.minZ),
              maxZ: Math.max(a.box.maxZ, b.box.maxZ),
              color: 'amber',
              label: `Rozstaw krokwi ${roundMm(perpDist)} mm`,
            },
            fix: !proposedPartCollides(clonedRafter, members)
              ? {
                  kind: 'add_parts',
                  label: 'Wstaw krokiew pośrednią',
                  parts: [clonedRafter],
                }
              : undefined,
          });
        }
      }
    }
  }

  if (spacingIssuesFound === 0) {
    passedChecks.push('Rozstawy konstrukcyjne: słupki, legary i krokwie mieszczą się w normach ciesielskich');
  }

  // =========================================================================
  // RULE 5: LATERAL WIND BRACING / KNEE BRACES (Miecze / Zastrzały 45°)
  // Essential for carports (wiata garażowa), pergolas, open vestibules!
  // =========================================================================
  let bracingIssuesFound = 0;
  if (posts.length >= 2 && topPlates.length >= 1 && structHeight >= 1350) {
    for (const axis of ['x', 'z'] as const) {
      const platesInAxis = topPlates.filter((b) => b.spanAxis === axis);
      if (platesInAxis.length === 0) continue;

      // Is this axis braced by wall sheathing running parallel to this axis?
      const hasSheathingBrace = wallSheathing.some(
        (s) => s.spanAxis === axis && s.sizeY >= structHeight * 0.55
      );
      // Or by diagonal timber knee braces / wind braces in this axis?
      const hasTimberBrace = braces.some((br) => br.spanAxis === axis);

      if (!hasSheathingBrace && !hasTimberBrace) {
        bracingIssuesFound++;
        // Pick the longest top plate in this axis and its supporting posts to generate 45° knee braces
        const mainPlate = [...platesInAxis].sort(
          (a, b) =>
            (axis === 'x' ? b.sizeX - a.sizeX : b.sizeZ - a.sizeZ)
        )[0];

        const supportingPosts = posts
          .filter(
            (p) =>
              Math.abs(p.box.maxY - mainPlate.box.minY) <= 45 &&
              boxesOverlap1D(p.box.minX, p.box.maxX, mainPlate.box.minX, mainPlate.box.maxX, 15) > 0 &&
              boxesOverlap1D(p.box.minZ, p.box.maxZ, mainPlate.box.minZ, mainPlate.box.maxZ, 15) > 0
          )
          .sort((a, b) =>
            axis === 'x' ? a.center[0] - b.center[0] : a.center[2] - b.center[2]
          );

        const fixBraces: Omit<FurniturePart, 'id'>[] = [];
        if (supportingPosts.length >= 2) {
          const leftPost = supportingPosts[0];
          const rightPost = supportingPosts[supportingPosts.length - 1];
          const braceLeg = Math.min(520, Math.max(320, Math.round(structHeight * 0.22)));
          const braceLen = roundMm(braceLeg * Math.SQRT2);
          const braceSec = Math.max(45, Math.min(100, Math.round(clampedStudSec * 0.85)));

          // Build left & right 45° knee braces under mainPlate
          const pairs: Array<{ post: ClassifiedMember; dir: 1 | -1; suffix: string }> = [
            { post: leftPost, dir: 1, suffix: 'lewy' },
            { post: rightPost, dir: -1, suffix: 'prawy' },
          ];
          for (const { post, dir, suffix } of pairs) {
            const pEdge =
              axis === 'x'
                ? dir > 0
                  ? post.box.maxX
                  : post.box.minX
                : dir > 0
                  ? post.box.maxZ
                  : post.box.minZ;
            const centerAlong = roundMm(pEdge + dir * (braceLeg / 2));
            const centerY = roundMm(mainPlate.box.minY - braceLeg / 2);
            const perpCoord =
              axis === 'x' ? roundMm(post.center[2]) : roundMm(post.center[0]);

            const spec: Omit<FurniturePart, 'id'> =
              axis === 'x'
                ? {
                    name: `Miecz stężający 45° (oś X — ${suffix})`,
                    kind: 'profile',
                    materialId: timberMat,
                    width: braceLen,
                    height: braceSec,
                    depth: braceSec,
                    position: [centerAlong, centerY, perpCoord],
                    rotation: [0, 0, dir > 0 ? 45 : -45],
                    beamCutStartDeg: 45,
                    beamCutEndDeg: -45,
                    beamCutAxis: 'x',
                    groupId: mainPlate.part.groupId,
                  }
                : {
                    name: `Miecz stężający 45° (oś Z — ${suffix})`,
                    kind: 'profile',
                    materialId: timberMat,
                    width: braceSec,
                    height: braceSec,
                    depth: braceLen,
                    position: [perpCoord, centerY, centerAlong],
                    rotation: [dir > 0 ? -45 : 45, 0, 0],
                    beamCutStartDeg: 45,
                    beamCutEndDeg: -45,
                    beamCutAxis: 'z',
                    groupId: mainPlate.part.groupId,
                  };
            fixBraces.push(spec);
          }
        }

        const axisLabel = axis === 'x' ? 'X (szerokość)' : 'Z (głębokość)';
        issues.push({
          id: `ac-brace-${axis}`,
          rule: 'bracing',
          severity:
            detectedProfile === 'carport_pergola' || structHeight >= 1800
              ? 'critical'
              : 'warning',
          title: `Brak stężenia wiatrowego w osi ${axisLabel}`,
          detail: `Rama słupowo-belkowa o wysokości ${roundMm(structHeight)} mm nie ma ani pełnego poszycia płytowego, ani ukośnych mieczy/zastrzałów w osi ${axis.toUpperCase()} — przy podmuchu wiatru lub obciążeniu poziomym konstrukcja może się „złożyć” jak równoległobok.`,
          recommendation:
            'Dodaj parę mieczy stężających 45° między słupami a oczepem/murłatą lub usztywnij ścianę poszyciem z płyty OSB ≥ 12 mm.',
          partId: mainPlate.part.id,
          focusPointMm: mainPlate.center,
          markerBox: {
            ...mainPlate.box,
            minY: Math.max(groundY, mainPlate.box.minY - 450),
            color:
              detectedProfile === 'carport_pergola' || structHeight >= 1800
                ? 'red'
                : 'amber',
            label: `Brak mieczy w osi ${axis.toUpperCase()}`,
          },
          fix:
            fixBraces.length > 0
              ? {
                  kind: 'add_parts',
                  label: `Dodaj ${fixBraces.length} miecze 45° (oś ${axis.toUpperCase()})`,
                  parts: fixBraces,
                }
              : undefined,
        });
      }
    }
    if (bracingIssuesFound === 0) {
      passedChecks.push('Sztywność przestrzenna: konstrukcja ma stężenia wiatrowe lub poszycie tarczowe w obu osiach');
    }
  }

  // =========================================================================
  // RULE 6: BEAM END BEARING & OVERHANG / CANTILEVER RATIO
  // =========================================================================
  let beamBearingIssues = 0;
  for (const bm of topPlates) {
    if (!bm.spanAxis) continue;
    const isX = bm.spanAxis === 'x';
    const bStart = isX ? bm.box.minX : bm.box.minZ;
    const bEnd = isX ? bm.box.maxX : bm.box.maxZ;
    const totalLen = bEnd - bStart;
    if (totalLen < 400) continue;

    // Find all vertical posts or crossing beams supporting bm from below
    const supports = [...posts, ...allBeams].filter((sup) => {
      if (sup.part.id === bm.part.id) return false;
      if (Math.abs(sup.box.maxY - bm.box.minY) > 25) return false;
      const ovX = boxesOverlap1D(sup.box.minX, sup.box.maxX, bm.box.minX, bm.box.maxX);
      const ovZ = boxesOverlap1D(sup.box.minZ, sup.box.maxZ, bm.box.minZ, bm.box.maxZ);
      return ovX >= 18 && ovZ >= 18;
    });

    if (supports.length === 0) continue; // Already caught by Rule 1 (floating)

    const supMin = Math.min(...supports.map((s) => (isX ? s.box.minX : s.box.minZ)));
    const supMax = Math.max(...supports.map((s) => (isX ? s.box.maxX : s.box.maxZ)));
    const backspan = Math.max(300, supMax - supMin);
    const leftCantilever = Math.max(0, supMin - bStart);
    const rightCantilever = Math.max(0, bEnd - supMax);
    const maxAllowedCantilever = Math.min(
      1100,
      Math.max(250, Math.min(backspan * 0.38, bm.sizeY * 6.5))
    );

    const badEnds: Array<{ side: 'start' | 'end'; overhangMm: number; coord: number }> = [];
    if (leftCantilever > maxAllowedCantilever) {
      badEnds.push({ side: 'start', overhangMm: leftCantilever, coord: bStart + clampedStudSec / 2 });
    }
    if (rightCantilever > maxAllowedCantilever) {
      badEnds.push({ side: 'end', overhangMm: rightCantilever, coord: bEnd - clampedStudSec / 2 });
    }

    for (const end of badEnds) {
      beamBearingIssues++;
      const postH = Math.max(200, roundMm(bm.box.minY - groundY));
      const postY = roundMm(groundY + postH / 2);
      const px = isX ? roundMm(end.coord) : roundMm(bm.center[0]);
      const pz = isX ? roundMm(bm.center[2]) : roundMm(end.coord);
      const postSec = Math.max(
        clampedStudSec,
        roundMm(isX ? bm.sizeZ : bm.sizeX)
      );

      const fixPost: Omit<FurniturePart, 'id'> = {
        name: `Słup podporowy (${bm.part.name})`,
        kind: 'profile',
        materialId: timberMat,
        width: postSec,
        height: postH,
        depth: postSec,
        position: [px, postY, pz],
        rotation: [0, 0, 0],
        groupId: bm.part.groupId,
      };

      issues.push({
        id: `ac-cantilever-${bm.part.id}-${end.side}`,
        rule: 'beam_bearing',
        severity: end.overhangMm > maxAllowedCantilever * 1.35 ? 'critical' : 'warning',
        title: `Zbyt długi wspornik belki (${roundMm(end.overhangMm)} mm): ${bm.part.name}`,
        detail: `Koniec belki wystaje ${roundMm(end.overhangMm)} mm poza ostatni słup (bezpieczny wysięg wspornikowy dla wysokości przekroju ${roundMm(bm.sizeY)} mm to maks. ~${roundMm(maxAllowedCantilever)} mm).`,
        recommendation:
          'Podeprzyj wystający koniec belki dodatkowym słupem nośnym lub skróć wysięg wspornika.',
        partId: bm.part.id,
        focusPointMm: [px, bm.center[1], pz],
        markerBox: {
          minX: px - postSec / 2,
          maxX: px + postSec / 2,
          minY: groundY,
          maxY: bm.box.minY,
          minZ: pz - postSec / 2,
          maxZ: pz + postSec / 2,
          color: 'red',
          label: `Wspornik ${roundMm(end.overhangMm)} mm`,
        },
        fix: !proposedPartCollides(fixPost, members)
          ? {
              kind: 'add_parts',
              label: 'Dodaj słup pod koniec belki',
              parts: [fixPost],
            }
          : undefined,
      });
    }
  }
  if (topPlates.length > 0 && beamBearingIssues === 0) {
    passedChecks.push('Oparcie belek i oczepów: końce belek oraz wysięgi wspornikowe są prawidłowo podparte');
  }

  // =========================================================================
  // RULE 7: OPENINGS — MISSING HEADER (NADPROŻE) & TRIMMER STUDS
  // Applies to doghouse entrance arch/rect cutout, vestibule doors, windows!
  // =========================================================================
  let openingIssuesFound = 0;
  for (const sh of wallSheathing) {
    if (!sh.part.cutouts || sh.part.cutouts.length === 0 || !sh.wallNormalAxis) continue;
    const isNormalX = sh.wallNormalAxis === 'x';
    const inwardSign = isNormalX
      ? sh.center[0] > structCenterX
        ? -1
        : 1
      : sh.center[2] > structCenterZ
        ? -1
        : 1;

    for (const cut of sh.part.cutouts) {
      const cutW = cut.shape === 'circle' ? (cut.diameterMm ?? cut.widthMm) : cut.widthMm;
      const cutH = cut.shape === 'circle' ? (cut.diameterMm ?? cut.heightMm) : cut.heightMm;
      if (cutW < 180 || cutH < 180) continue;

      // Approximate world coordinates of cutout opening on wall face
      const cutCenterAlong = (isNormalX ? sh.center[2] : sh.center[0]) + cut.xMm;
      const cutTopY = sh.center[1] + cut.yMm + cutH / 2;
      const cutBotY = sh.center[1] + cut.yMm - cutH / 2;
      const cutMinAlong = cutCenterAlong - cutW / 2;
      const cutMaxAlong = cutCenterAlong + cutW / 2;

      const framePlaneCoord = isNormalX
        ? roundMm(
            inwardSign > 0
              ? sh.box.maxX + clampedStudSec / 2
              : sh.box.minX - clampedStudSec / 2
          )
        : roundMm(
            inwardSign > 0
              ? sh.box.maxZ + clampedStudSec / 2
              : sh.box.minZ - clampedStudSec / 2
          );

      // Check for horizontal header right above the opening
      const hasHeader = allBeams.some((b) => {
        if (b.spanAxis !== (isNormalX ? 'z' : 'x')) return false;
        const planeDist = isNormalX
          ? Math.abs(b.center[0] - framePlaneCoord)
          : Math.abs(b.center[2] - framePlaneCoord);
        if (planeDist > clampedStudSec + 45) return false;
        const bMin = isNormalX ? b.box.minZ : b.box.minX;
        const bMax = isNormalX ? b.box.maxZ : b.box.maxX;
        return (
          b.box.minY >= cutTopY - 35 &&
          b.box.minY <= cutTopY + 140 &&
          bMin <= cutMinAlong + 25 &&
          bMax >= cutMaxAlong - 25
        );
      });

      // Check for left & right trimmer studs flanking the opening
      const hasLeftTrimmer = posts.some((p) => {
        const planeDist = isNormalX
          ? Math.abs(p.center[0] - framePlaneCoord)
          : Math.abs(p.center[2] - framePlaneCoord);
        if (planeDist > clampedStudSec + 45) return false;
        const pMax = isNormalX ? p.box.maxZ : p.box.maxX;
        return Math.abs(pMax - cutMinAlong) <= 45 && p.box.maxY >= cutTopY - 25;
      });
      const hasRightTrimmer = posts.some((p) => {
        const planeDist = isNormalX
          ? Math.abs(p.center[0] - framePlaneCoord)
          : Math.abs(p.center[2] - framePlaneCoord);
        if (planeDist > clampedStudSec + 45) return false;
        const pMin = isNormalX ? p.box.minZ : p.box.minX;
        return Math.abs(pMin - cutMaxAlong) <= 45 && p.box.maxY >= cutTopY - 25;
      });

      if (!hasHeader || !hasLeftTrimmer || !hasRightTrimmer) {
        openingIssuesFound++;
        const fixParts: Omit<FurniturePart, 'id'>[] = [];
        const refMinY =
          posts.length > 0 ? Math.min(...posts.map((p) => p.box.minY)) : Math.max(groundY, cutBotY);
        const refMaxY =
          posts.length > 0 ? Math.max(...posts.map((p) => p.box.maxY)) : cutTopY + clampedStudSec + 80;
        const studH = Math.max(200, roundMm(refMaxY - refMinY));
        const studY = roundMm((refMinY + refMaxY) / 2);

        if (!hasLeftTrimmer) {
          const cAlong = roundMm(cutMinAlong - clampedStudSec / 2);
          const spec: Omit<FurniturePart, 'id'> = {
            name: `Słupek ościeżnicowy lewy (${cut.label || 'otwór'})`,
            kind: 'profile',
            materialId: timberMat,
            width: clampedStudSec,
            height: studH,
            depth: clampedStudSec,
            position: isNormalX
              ? [framePlaneCoord, studY, cAlong]
              : [cAlong, studY, framePlaneCoord],
            rotation: [0, 0, 0],
            groupId: sh.part.groupId,
          };
          if (!proposedPartCollides(spec, members)) fixParts.push(spec);
        }
        if (!hasRightTrimmer) {
          const cAlong = roundMm(cutMaxAlong + clampedStudSec / 2);
          const spec: Omit<FurniturePart, 'id'> = {
            name: `Słupek ościeżnicowy prawy (${cut.label || 'otwór'})`,
            kind: 'profile',
            materialId: timberMat,
            width: clampedStudSec,
            height: studH,
            depth: clampedStudSec,
            position: isNormalX
              ? [framePlaneCoord, studY, cAlong]
              : [cAlong, studY, framePlaneCoord],
            rotation: [0, 0, 0],
            groupId: sh.part.groupId,
          };
          if (!proposedPartCollides(spec, members)) fixParts.push(spec);
        }
        if (!hasHeader) {
          const headerLen = roundMm(cutW);
          const headerY = roundMm(cutTopY + clampedStudSec / 2);
          const spec: Omit<FurniturePart, 'id'> = {
            name: `Nadproże nad otworem (${cut.label || 'wejście'})`,
            kind: 'profile',
            materialId: timberMat,
            width: isNormalX ? clampedStudSec : headerLen,
            height: clampedStudSec,
            depth: isNormalX ? headerLen : clampedStudSec,
            position: isNormalX
              ? [framePlaneCoord, headerY, roundMm(cutCenterAlong)]
              : [roundMm(cutCenterAlong), headerY, framePlaneCoord],
            rotation: [0, 0, 0],
            groupId: sh.part.groupId,
          };
          if (!proposedPartCollides(spec, members)) fixParts.push(spec);
        }

        const missingBits = [
          !hasHeader ? 'nadproża' : null,
          !hasLeftTrimmer || !hasRightTrimmer ? 'słupków ościeżnicowych po bokach' : null,
        ]
          .filter(Boolean)
          .join(' oraz ');

        issues.push({
          id: `ac-opening-${sh.part.id}-${cut.id}`,
          rule: 'openings',
          severity: 'warning',
          title: `Otwór „${cut.label || 'wejście/okno'}” bez obramowania w szkielecie`,
          detail: `W płycie „${sh.part.name}” wycięto otwór ${roundMm(cutW)}×${roundMm(cutH)} mm, ale za nim w szkielecie brakuje ${missingBits}. Bez ramy otworu nie przykręcisz wewnętrznej płyty ani opaski wokół wejścia, a styropian w przekroju otworu zostanie odsłonięty.`,
          recommendation:
            'Dodaj słupki ościeżnicowe po obu stronach otworu oraz poziome nadproże zamykające izolację i przenoszące obciążenie dachu.',
          partId: sh.part.id,
          focusPointMm: isNormalX
            ? [framePlaneCoord, cutTopY, cutCenterAlong]
            : [cutCenterAlong, cutTopY, framePlaneCoord],
          markerBox: isNormalX
            ? {
                minX: framePlaneCoord - clampedStudSec / 2,
                maxX: framePlaneCoord + clampedStudSec / 2,
                minY: cutBotY,
                maxY: cutTopY + clampedStudSec,
                minZ: cutMinAlong - clampedStudSec,
                maxZ: cutMaxAlong + clampedStudSec,
                color: 'amber',
                label: 'Brak ramy otworu',
              }
            : {
                minX: cutMinAlong - clampedStudSec,
                maxX: cutMaxAlong + clampedStudSec,
                minY: cutBotY,
                maxY: cutTopY + clampedStudSec,
                minZ: framePlaneCoord - clampedStudSec / 2,
                maxZ: framePlaneCoord + clampedStudSec / 2,
                color: 'amber',
                label: 'Brak ramy otworu',
              },
          fix:
            fixParts.length > 0
              ? {
                  kind: 'add_parts',
                  label: `Dodaj ramę otworu (${fixParts.length} elem.)`,
                  parts: fixParts,
                }
              : undefined,
        });
      }
    }
  }
  if (openingIssuesFound === 0 && wallSheathing.some((s) => (s.part.cutouts?.length ?? 0) > 0)) {
    passedChecks.push('Otwory wejściowe i okienne: wszystkie wycięcia mają słupki ościeżnicowe i nadproże');
  }

  // =========================================================================
  // RULE 8: MOISTURE SEPARATION & INSULATION CONTINUITY
  // =========================================================================
  let moistureIssues = 0;

  // 8A. Ground contact without post anchors (wiata/carport) or raised floor skids (buda/domek)
  const groundedWoodMembers = members.filter(
    (m) =>
      (m.role === 'post' || m.role === 'sill_or_joist' || m.role === 'floor_sheathing') &&
      m.box.minY < 10 &&
      TIMBER_MATERIALS.has(m.part.materialId)
  );
  if (groundedWoodMembers.length > 0 && postAnchors.length === 0) {
    moistureIssues++;
    if (detectedProfile === 'carport_pergola' && posts.length >= 2) {
      // Auto-fix: generate galvanized H-anchors / post shoes under every ground-touching post
      const groundPosts = posts.filter((p) => p.box.minY < 20);
      const anchorSpecs: Omit<FurniturePart, 'id'>[] = groundPosts.map((p, idx) => ({
        name: `Kotwa stalowa słupa ${idx + 1}`,
        kind: 'profile',
        materialId: 'steel_galv',
        width: roundMm(p.sizeX + 12),
        height: 45,
        depth: roundMm(p.sizeZ + 12),
        position: [roundMm(p.center[0]), 22, roundMm(p.center[2])],
        rotation: [0, 0, 0],
        hardwareTag: 'post_anchor',
        groupId: p.part.groupId,
      }));
      issues.push({
        id: 'ac-moisture-anchors',
        rule: 'moisture_insulation',
        severity: 'warning',
        title: `Słupy drewniane stoją bezpośrednio na gruncie (Y = 0) bez kotew`,
        detail: `${groundPosts.length} słupów drewnianych dotyka bezpośrednio podłoża bez stalowych kotew/podstaw — drewno będzie podciągać wilgoć kapilarną i gnić u podstawy.`,
        recommendation:
          'Zastosuj ocynkowane kotwy słupowe (np. typu H lub U na stopie betonowej) unoszące czoło słupa min. 30–50 mm nad grunt.',
        partId: groundPosts[0]?.part.id,
        focusPointMm: groundPosts[0]?.center,
        fix:
          anchorSpecs.length > 0
            ? {
                kind: 'add_parts',
                label: `Dodaj ${anchorSpecs.length} kotwy stalowe pod słupy`,
                parts: anchorSpecs,
              }
            : undefined,
      });
    } else if (detectedProfile === 'insulated_frame' || detectedProfile === 'vestibule') {
      issues.push({
        id: 'ac-moisture-ground',
        rule: 'moisture_insulation',
        severity: 'warning',
        title: 'Drewno bezpośrednio na podłożu (Y = 0) — brak dylatacji od wilgoci',
        detail:
          'Dolne elementy drewniane / podłoga leżą bezpośrednio na poziomie Y = 0 bez nóżek, legarów dystansowych lub izolacji przeciwwilgociowej. W budzie lub wiatrołapie powoduje to wychładzanie podłogi i gnicie drewna.',
        recommendation:
          'Unieś konstrukcję na stopkach/legarach min. 40–50 mm nad ziemię (lub podłóż papę / kotwy ocynkowane) dla wentylacji od spodu.',
        partId: groundedWoodMembers[0].part.id,
        focusPointMm: groundedWoodMembers[0].center,
      });
    }
  }

  // 8B. Insulation thickness vs stud depth + missing floor/roof insulation
  if (insulation.length > 0) {
    const wallIns = insulation.filter((i) => i.wallNormalAxis !== null);
    for (const ins of wallIns) {
      const insThick = ins.wallNormalAxis === 'x' ? ins.sizeX : ins.sizeZ;
      if (posts.length > 0 && insThick > clampedStudSec + 4) {
        moistureIssues++;
        issues.push({
          id: `ac-ins-thick-${ins.part.id}`,
          rule: 'moisture_insulation',
          severity: 'critical',
          title: `Izolacja (${roundMm(insThick)} mm) jest grubsza niż słupki (${clampedStudSec} mm)`,
          detail: `Warstwa izolacji „${ins.part.name}” wystaje ${roundMm(insThick - clampedStudSec)} mm poza grubość ramy — nie da się równo przykręcić płyt poszycia bez miażdżenia izolacji lub szczeliny.`,
          recommendation: `Dopasuj grubość styropianu/wełny do przekroju słupków (${clampedStudSec} mm) lub zwiększ głębokość słupków do ${roundMm(insThick)} mm.`,
          partId: ins.part.id,
          focusPointMm: ins.center,
        });
      }
    }

    const hasFloorIns = insulation.some(
      (i) => i.sizeY <= 120 && i.box.minY <= groundY + 240
    );
    const hasRoofIns = insulation.some(
      (i) => i.box.maxY >= wallTopY - 120
    );
    if (wallIns.length >= 2 && !hasFloorIns && floorSheathing.length > 0) {
      moistureIssues++;
      issues.push({
        id: 'ac-ins-floor-missing',
        rule: 'moisture_insulation',
        severity: 'warning',
        title: 'Ściany są ocieplone, ale brak izolacji w podłodze',
        detail:
          'W konstrukcji ocieplanej (np. buda, domek) największe straty ciepła uciekają przez nieocieploną podłogę od gruntu.',
        recommendation:
          'Dodaj warstwę styropianu EPS/XPS między legarami podłogi i zamknij ją od spodu płytą/deskami.',
        partId: floorSheathing[0].part.id,
        focusPointMm: floorSheathing[0].center,
      });
    }
    if (wallIns.length >= 2 && !hasRoofIns && (roofSheathing.length > 0 || rafters.length > 0)) {
      moistureIssues++;
      issues.push({
        id: 'ac-ins-roof-missing',
        rule: 'moisture_insulation',
        severity: 'warning',
        title: 'Ściany są ocieplone, ale brak izolacji dachu/sufitu',
        detail:
          'Ciepłe powietrze unosi się do góry — bez ocieplenia dachu lub stropu izolacja samych ścian traci większość skuteczności.',
        recommendation:
          'Wypełnij przestrzeń między krokwiami lub nad sufitem styropianem/wełną i zabezpiecz od środka płytą.',
        partId: (roofSheathing[0] ?? rafters[0]).part.id,
        focusPointMm: (roofSheathing[0] ?? rafters[0]).center,
      });
    }
  }
  if (moistureIssues === 0) {
    passedChecks.push('Wilgoć i izolacja: brak wykrytych kolizji grubości izolacji lub błędów posadowienia');
  }

  // =========================================================================
  // RULE 9: ROOF PITCH, RAFTER BEARING & GABLE THRUST (JĘTKI)
  // =========================================================================
  let roofIssuesFound = 0;

  // 9A. Flat roof ponding check (outdoor roof < 3 deg)
  for (const r of roofSheathing) {
    const tiltDeg = getTiltedAngleDeg(r.part);
    const hasSlopeDrop =
      (r.part.slopeTopLeft ?? 0) > 15 ||
      (r.part.slopeTopRight ?? 0) > 15;
    if (tiltDeg < 2.5 && !hasSlopeDrop && Math.max(r.sizeX, r.sizeZ) >= 600) {
      roofIssuesFound++;
      issues.push({
        id: `ac-roof-flat-${r.part.id}`,
        rule: 'roof_framing',
        severity: 'warning',
        title: `Dach całkowicie płaski (spadek ~0°): ${r.part.name}`,
        detail: `Pokrycie dachu „${r.part.name}” nie ma spadku — woda deszczowa i roztopowy śnieg będą zalegać na połaci, powodując przecieki i nadmierne ugięcie.`,
        recommendation:
          'Nadaj dachowi spadek min. 5°–8° (dla papy/blachy trapezowej) lub min. 15° (dla gontu/blachodachówki).',
        partId: r.part.id,
        focusPointMm: r.center,
      });
    }
  }

  // 9B. Gable roof collar ties (jętki) check when opposing rafters meet at a ridge
  if (rafters.length >= 4) {
    const xRafters = rafters.filter((r) => r.spanAxis === 'x');
    const posSlope = xRafters.filter((r) => normalizeDeg(r.part.rotation[2]) > 6);
    const negSlope = xRafters.filter((r) => normalizeDeg(r.part.rotation[2]) < -6);
    if (posSlope.length >= 2 && negSlope.length >= 2) {
      const ridgeMaxY = Math.max(...xRafters.map((r) => r.box.maxY));
      const eaveMinY = Math.min(...xRafters.map((r) => r.box.minY));
      const roofSpanX =
        Math.max(...xRafters.map((r) => r.box.maxX)) -
        Math.min(...xRafters.map((r) => r.box.minX));

      // Check if there is a supported ridge beam OR horizontal collar ties (jętki) inside the roof triangle
      const hasCollarTieOrRidgeSupport =
        allBeams.some(
          (b) =>
            b.spanAxis === 'x' &&
            b.box.minY > eaveMinY + 60 &&
            b.box.maxY < ridgeMaxY - 40
        ) ||
        posts.some((p) => p.box.maxY >= ridgeMaxY - 120);

      if (!hasCollarTieOrRidgeSupport && roofSpanX >= 1400) {
        roofIssuesFound++;
        const tieY = roundMm(eaveMinY + (ridgeMaxY - eaveMinY) * 0.45);
        const tieSpecs: Omit<FurniturePart, 'id'>[] = [];
        for (const leftR of posSlope) {
          const pairR = negSlope.find(
            (nr) => Math.abs(nr.center[2] - leftR.center[2]) <= 80
          );
          if (!pairR) continue;
          const tieLen = roundMm(
            Math.max(300, (pairR.center[0] - leftR.center[0]) * 1.15)
          );
          const tieX = roundMm((leftR.center[0] + pairR.center[0]) / 2);
          const tieZ = roundMm(leftR.center[2] + leftR.sizeZ * 0.75);
          tieSpecs.push({
            name: `Jętka (ściąg krokwi)`,
            kind: 'profile',
            materialId: timberMat,
            width: tieLen,
            height: Math.max(80, Math.min(140, roundMm(leftR.sectionMaxMm))),
            depth: Math.max(35, Math.min(50, roundMm(leftR.sectionMinMm))),
            position: [tieX, tieY, tieZ],
            rotation: [0, 0, 0],
            groupId: leftR.part.groupId,
          });
        }

        issues.push({
          id: 'ac-roof-collar-ties',
          rule: 'roof_framing',
          severity: 'critical',
          title: `Dach dwuspadowy (${roundMm(roofSpanX)} mm) bez jętek i słupa kalenicowego`,
          detail:
            'Krokwie opierające się o siebie w kalenicy bez jętek (ściągów) generują duży rozpór poziomy, który wypycha ściany i murłaty na zewnątrz pod ciężarem śniegu.',
          recommendation:
            'Dodaj poziome jętki spinające pary krokwi w 1/2 wysokości dachu lub podeprzyj belkę kalenicową słupami.',
          partId: posSlope[0].part.id,
          focusPointMm: [structCenterX, tieY, structCenterZ],
          fix:
            tieSpecs.length > 0
              ? {
                  kind: 'add_parts',
                  label: `Dodaj ${tieSpecs.length} jętek spinających`,
                  parts: tieSpecs,
                }
              : undefined,
        });
      }
    }
  }
  if ((rafters.length > 0 || roofSheathing.length > 0) && roofIssuesFound === 0) {
    passedChecks.push('Konstrukcja dachu: spadek połaci oraz podparcie krokwi bez krytycznych uchybień');
  }

  // =========================================================================
  // RULE 10: FASTENERS / CONNECTORS COMPLETENESS
  // =========================================================================
  if (members.length >= 4 && fastenersCount === 0) {
    issues.push({
      id: 'ac-no-fasteners',
      rule: 'connectors',
      severity: 'info',
      title: 'Brak wkrętów / łączników w zestawieniu montażowym',
      detail: `Konstrukcja ma ${members.length} elementów, ale nie dodano jeszcze żadnych wkrętów ciesielskich ani złączy — zestawienie materiałów nie policzy łączników.`,
      recommendation:
        'Użyj funkcji „Auto wkręty” (w trybie Ekspert lub przez Ctrl+K), aby automatycznie rozmieścić wkręty na stykach konstrukcyjnych.',
    });
  } else if (fastenersCount > 0) {
    passedChecks.push(`Łączniki i złącza: w projekcie uwzględniono ${fastenersCount} wkrętów / łączników`);
  }

  // Sort: critical -> warning -> info
  const rank: Record<StructuralIssueSeverity, number> = {
    critical: 0,
    warning: 1,
    info: 2,
  };
  issues.sort((a, b) => rank[a.severity] - rank[b.severity]);

  const criticalCount = issues.filter((i) => i.severity === 'critical').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const fixableCount = issues.filter((i) => Boolean(i.fix)).length;

  return {
    requestedProfile,
    detectedProfile,
    detectedProfileLabel: getProfileLabel(detectedProfile),
    snowZone,
    isTimberStructure: true,
    stats,
    passedChecks,
    issues,
    criticalCount,
    warningCount,
    fixableCount,
  };
}
