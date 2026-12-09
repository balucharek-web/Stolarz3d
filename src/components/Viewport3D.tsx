import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {
  CameraPreset,
  EditorTool,
  Fastener,
  FurniturePart,
  MeasureSegment,
  Region3DSelection,
  RoomConfig,
  SceneBackdropTheme,
  ScrewType,
  SectionPlaneState,
  StudioLighting,
} from '../types/furniture';
import { MaterialLibrary } from '../engine/materials';
import {
  buildApplianceGroup,
  buildDoorHandleGroup,
  buildDoorHingesGroup,
  buildFastenerGroup,
  buildPartGeometry,
  buildPartMachiningGroup,
  M_TO_MM,
  MM_TO_M,
} from '../engine/geometry';
import type { AssemblyPlan } from '../engine/assembly';
import {
  buildRegion3DFromCorners,
  buildRegion3DFromPolygon,
  evaluateScrewPlacement,
  getPartQuaternion,
  getPartWorldBox,
  snapGroupBoxToNeighbors,
  type ClearanceGuide,
  type FastenerAudit,
  type JointZone,
  type ScrewHoverFeedback,
  type SnapContactSeam,
  type WorldBox,
} from '../engine/carpentry';
import { buildArchitecturalRoom3D } from '../engine/roomMesh3D';
import {
  buildCabinetHardwareScene,
  buildCarpentryConnectorDetailGroup,
  buildFurnitureLegGroup,
  buildSlidingDoorRollersGroup,
  buildSlidingTrackGroup,
  computeDrawerSlideTravelMap,
  type CabinetHardwareRuntime,
} from '../engine/hardware3D';
import type { ContextMenuTarget } from './ContextMenu';
import type { StructuralMarkerBox } from '../engine/autoConstructor';

export interface Viewport3DHandle {
  setCameraPreset: (preset: CameraPreset) => void;
  orbitByAngles: (deltaAzimuthDeg: number, deltaPolarDeg: number) => void;
  zoomByFactor: (factor: number) => void;
  captureSnapshot: (options?: { highRes?: boolean }) => string | null;
  focusAll: () => void;
  focusPart: (partId: string) => void;
  focusPoint: (pointMm: [number, number, number], spanMm?: number) => void;
}

interface Viewport3DProps {
  parts: FurniturePart[];
  fasteners: Fastener[];
  room?: RoomConfig;
  selectedPartId: string | null;
  selectedPartIds: string[];
  selectedFastenerId: string | null;
  tool: EditorTool;
  activeScrewType: ScrewType;
  screwJointsOnly: boolean;
  snapMm: number;
  magneticSnap: boolean;
  showDimensions: boolean;
  xrayMode: boolean;
  showFasteners: boolean;
  ledUnderCabinet: boolean;
  measurements: MeasureSegment[];
  explodedAmount: number;
  openAmount: number;
  assemblyStep: number;
  assemblyPlan: AssemblyPlan | null;
  materialsVersion: number;
  lighting: StudioLighting;
  customTextures: Partial<Record<import('../types/furniture').MaterialId, string>>;
  collidingPartIds: Set<string>;
  fastenerAuditMap: Map<string, FastenerAudit>;
  clearances: ClearanceGuide[];
  jointZones: JointZone[];
  isParametricCabinetSelected?: boolean;
  sceneTheme?: SceneBackdropTheme;
  cameraProjection?: 'perspective' | 'orthographic';
  presentationMode?: boolean;
  autoOrbit?: boolean;
  onSelectPart: (id: string | null, additive?: boolean) => void;
  onSelectFastener: (id: string | null) => void;
  onTransformPart: (
    id: string,
    position: [number, number, number],
    rotation: [number, number, number]
  ) => void;
  onBatchTransformParts?: (
    updates: Array<{
      id: string;
      position: [number, number, number];
      rotation: [number, number, number];
    }>
  ) => void;
  onCloneTransformPart: (
    id: string,
    position: [number, number, number],
    rotation: [number, number, number]
  ) => void;
  onResizePart: (
    id: string,
    dims: { width: number; height: number; depth: number },
    position: [number, number, number]
  ) => void;
  onAddMeasurement: (seg: MeasureSegment) => void;
  onPlaceFastener: (
    partId: string,
    localPosition: [number, number, number],
    localNormal: [number, number, number],
    overrideType?: ScrewType,
    targetPartId?: string
  ) => void;
  onRejectScrewPlacement: (reason: string) => void;
  onContextMenu: (target: ContextMenuTarget | null) => void;
  onDoubleClickPart?: (id: string) => void;
  onSetClearanceDistance?: (
    partId: string,
    guide: ClearanceGuide,
    targetDistanceMm: number
  ) => void;
  roomEditMode?: boolean;
  selectedRoomWallIndex?: number | null;
  selectedRoomSlopeWallIndex?: number | null;
  selectedLegacySlope?: boolean;
  onSelectRoomWall?: (wallIndex: number | null) => void;
  onSelectRoomSlope?: (wallIndex: number | null, isLegacy?: boolean) => void;
  fitPickActive?: boolean;
  fitPickSourcePartId?: string | null;
  onPickFitTarget?: (targetPartId: string, faceNormal: [number, number, number]) => void;
  sectionPlane?: SectionPlaneState;
  p2pMoveActive?: boolean;
  p2pAnchorMm?: [number, number, number] | null;
  onPickP2PPoint?: (worldMm: [number, number, number]) => void;
  roofTrimPickActive?: boolean;
  onPickRoofTrimPart?: (roofPartId: string) => void;
  regionSelectPhase?: 'idle' | 'pick_a' | 'pick_b' | 'pick_poly' | 'ready' | 'pick_part';
  regionPointA?: [number, number, number] | null;
  regionNormalA?: [number, number, number] | null;
  regionPolyPoints?: [number, number, number][];
  regionPolyNormals?: ([number, number, number] | null)[];
  regionSelection?: Region3DSelection | null;
  onPickRegionCorner?: (
    pointMm: [number, number, number],
    normal: [number, number, number],
    hitPartId?: string
  ) => void;
  onPickRegionPolyVertex?: (
    pointMm: [number, number, number],
    normal: [number, number, number],
    hitPartId?: string
  ) => void;
  onCloseRegionPoly?: () => void;
  onPickRegionExistingPart?: (partId: string) => void;
  autoConstructorOverlay?: boolean;
  autoConstructorMarkers?: StructuralMarkerBox[];
  previewAutoFixParts?: Omit<FurniturePart, 'id'>[];
}

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _vec3C = new THREE.Vector3();
const _quatA = new THREE.Quaternion();
const _upVec = new THREE.Vector3(0, 1, 0);
const _mat3A = new THREE.Matrix3();
const _pointerNdc = new THREE.Vector2();

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.08,
    size / 2,
    size / 2,
    size * 0.5
  );
  grad.addColorStop(0, 'rgba(20, 24, 30, 0.28)');
  grad.addColorStop(0.55, 'rgba(20, 24, 30, 0.11)');
  grad.addColorStop(1, 'rgba(20, 24, 30, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createClearanceSprite(label: string, editable = false): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = editable ? 248 : 216;
  canvas.height = 52;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
  ctx.beginPath();
  ctx.roundRect(4, 4, canvas.width - 8, 44, 11);
  ctx.fill();
  ctx.strokeStyle = editable ? 'rgba(56, 189, 248, 0.9)' : 'rgba(14, 165, 233, 0.85)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = '#F0F9FF';
  ctx.font = 'bold 21px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, editable ? 105 : 108, 27);

  if (editable) {
    ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.beginPath();
    ctx.roundRect(canvas.width - 42, 11, 30, 30, 7);
    ctx.fill();
    ctx.fillStyle = '#7DD3FC';
    ctx.font = 'bold 17px sans-serif';
    ctx.fillText('✎', canvas.width - 27, 27);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    depthTest: false,
    transparent: true,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(editable ? 0.32 : 0.28, 0.068, 1);
  sprite.renderOrder = 998;
  sprite.userData.disposeMaterial = true;
  sprite.userData.disposeTexture = tex;
  return sprite;
}

interface BlueprintDimLabel {
  posMm: [number, number, number];
  text: string;
  subText?: string;
  variant: 'paper' | 'gap' | 'snap' | 'elev';
  clickableGuide?: { partId: string; guide: ClearanceGuide };
}

/**
 * Draws an architectural technical drafting dimension line in 3D space (ISO / PN carpentry style):
 *  - Thin witness/extension lines from both measured origin points to the offset dimension line (+ overshoot)
 *  - Crisp main dimension line
 *  - Authentic 45° architectural diagonal slash ticks at both endpoints
 *  - Registers the midpoint in `labels` for fixed-pixel screen-space rendering (always razor-sharp at any zoom)
 */
function addArchitecturalDimLine(
  root: THREE.Group,
  labels: BlueprintDimLabel[],
  originAMm: [number, number, number],
  originBMm: [number, number, number],
  offsetMm: [number, number, number],
  text: string,
  colorHex: number,
  variant: BlueprintDimLabel['variant'],
  subText?: string,
  clickableGuide?: { partId: string; guide: ClearanceGuide }
) {
  const oA = new THREE.Vector3(originAMm[0] * MM_TO_M, originAMm[1] * MM_TO_M, originAMm[2] * MM_TO_M);
  const oB = new THREE.Vector3(originBMm[0] * MM_TO_M, originBMm[1] * MM_TO_M, originBMm[2] * MM_TO_M);
  const off = new THREE.Vector3(offsetMm[0] * MM_TO_M, offsetMm[1] * MM_TO_M, offsetMm[2] * MM_TO_M);

  const pA = oA.clone().add(off);
  const pB = oB.clone().add(off);
  const spanVec = pB.clone().sub(pA);
  const spanM = spanVec.length();
  if (spanM < 0.004) return;

  const spanDir = spanVec.clone().normalize();
  let perpDir: THREE.Vector3;
  if (off.lengthSq() > 1e-6) {
    perpDir = off.clone().normalize();
  } else {
    perpDir =
      Math.abs(spanDir.y) > 0.9
        ? new THREE.Vector3(1, 0, 0)
        : new THREE.Vector3(0, 1, 0);
  }

  // Witness / extension lines (with crisp 24 mm drafting overshoot)
  if (off.lengthSq() > 1e-5) {
    const extStartGap = perpDir.clone().multiplyScalar(0.012);
    const overshoot = perpDir.clone().multiplyScalar(0.026);
    const extPts = [
      oA.clone().add(extStartGap),
      pA.clone().add(overshoot),
      oB.clone().add(extStartGap),
      pB.clone().add(overshoot),
    ];
    const extGeo = new THREE.BufferGeometry().setFromPoints(extPts);
    const extMat = new THREE.LineBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.48,
      depthTest: false,
    });
    const extLines = new THREE.LineSegments(extGeo, extMat);
    extLines.renderOrder = 996;
    extLines.userData.disposeMaterial = true;
    root.add(extLines);
  }

  // Main dimension line + 45° architectural diagonal tick marks at both ends
  const tickHalf = THREE.MathUtils.clamp(spanM * 0.045, 0.022, 0.065);
  const diagTick = spanDir.clone().add(perpDir).normalize().multiplyScalar(tickHalf);
  const endStub = spanDir.clone().multiplyScalar(tickHalf * 0.45);
  const mainPts = [
    pA.clone().sub(endStub),
    pB.clone().add(endStub),
    pA.clone().sub(diagTick),
    pA.clone().add(diagTick),
    pB.clone().sub(diagTick),
    pB.clone().add(diagTick),
  ];
  const mainGeo = new THREE.BufferGeometry().setFromPoints(mainPts);
  const mainMat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.94,
    depthTest: false,
  });
  const mainLines = new THREE.LineSegments(mainGeo, mainMat);
  mainLines.renderOrder = 997;
  mainLines.userData.disposeMaterial = true;
  root.add(mainLines);

  const mid = pA.clone().add(pB).multiplyScalar(0.5);
  labels.push({
    posMm: [mid.x * M_TO_MM, mid.y * M_TO_MM, mid.z * M_TO_MM],
    text,
    subText,
    variant,
    clickableGuide,
  });
}

function addSnapSeamHighlight(
  root: THREE.Group,
  labels: BlueprintDimLabel[],
  seam: SnapContactSeam
) {
  let a: THREE.Vector3;
  let b: THREE.Vector3;
  if (seam.axis === 'x') {
    const minY = Number.isFinite(seam.minA) && seam.maxA > seam.minA ? seam.minA : 0;
    const maxY = Number.isFinite(seam.maxA) && seam.maxA > seam.minA ? seam.maxA : 400;
    const zMid = Number.isFinite(seam.minB) && Number.isFinite(seam.maxB) ? (seam.minB + seam.maxB) * 0.5 : 0;
    a = new THREE.Vector3(seam.coordMm * MM_TO_M, minY * MM_TO_M, zMid * MM_TO_M);
    b = new THREE.Vector3(seam.coordMm * MM_TO_M, maxY * MM_TO_M, zMid * MM_TO_M);
  } else if (seam.axis === 'z') {
    const xMid = Number.isFinite(seam.minA) && Number.isFinite(seam.maxA) ? (seam.minA + seam.maxA) * 0.5 : 0;
    const minY = Number.isFinite(seam.minB) && seam.maxB > seam.minB ? seam.minB : 0;
    const maxY = Number.isFinite(seam.maxB) && seam.maxB > seam.minB ? seam.maxB : 400;
    a = new THREE.Vector3(xMid * MM_TO_M, minY * MM_TO_M, seam.coordMm * MM_TO_M);
    b = new THREE.Vector3(xMid * MM_TO_M, maxY * MM_TO_M, seam.coordMm * MM_TO_M);
  } else {
    const minX = Number.isFinite(seam.minA) && seam.maxA > seam.minA ? seam.minA : -200;
    const maxX = Number.isFinite(seam.maxA) && seam.maxA > seam.minA ? seam.maxA : 200;
    const zMid = Number.isFinite(seam.minB) && Number.isFinite(seam.maxB) ? (seam.minB + seam.maxB) * 0.5 : 0;
    a = new THREE.Vector3(minX * MM_TO_M, seam.coordMm * MM_TO_M, zMid * MM_TO_M);
    b = new THREE.Vector3(maxX * MM_TO_M, seam.coordMm * MM_TO_M, zMid * MM_TO_M);
  }

  const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
  const mat = new THREE.LineBasicMaterial({
    color: 0x059669,
    transparent: true,
    opacity: 0.98,
    depthTest: false,
  });
  const line = new THREE.Line(geo, mat);
  line.renderOrder = 999;
  line.userData.disposeMaterial = true;
  root.add(line);

  const mid = a.clone().add(b).multiplyScalar(0.5);
  labels.push({
    posMm: [mid.x * M_TO_MM, mid.y * M_TO_MM, mid.z * M_TO_MM],
    text: '0 mm · STYK',
    variant: 'snap',
  });
}

function formatMeasureDistanceMm(mm: number): string {
  return `${Math.round(mm).toLocaleString('pl-PL')} mm`;
}

function buildMeasureVisual(
  startMm: [number, number, number],
  endMm: [number, number, number],
  colorHex = '#38BDF8'
): THREE.Group {
  const g = new THREE.Group();
  const s = new THREE.Vector3(startMm[0] * MM_TO_M, startMm[1] * MM_TO_M, startMm[2] * MM_TO_M);
  const e = new THREE.Vector3(endMm[0] * MM_TO_M, endMm[1] * MM_TO_M, endMm[2] * MM_TO_M);

  const lineGeo = new THREE.BufferGeometry().setFromPoints([s, e]);
  const lineMat = new THREE.LineBasicMaterial({ color: colorHex, depthTest: false });
  const line = new THREE.Line(lineGeo, lineMat);
  line.renderOrder = 998;
  line.userData.disposeMaterial = true;
  g.add(line);

  // Subtle vertical drop-ticks at endpoints for spatial clarity
  const tickLen = 0.045;
  const tickGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(s.x, s.y - tickLen, s.z),
    new THREE.Vector3(s.x, s.y + tickLen, s.z),
    new THREE.Vector3(e.x, e.y - tickLen, e.z),
    new THREE.Vector3(e.x, e.y + tickLen, e.z),
  ]);
  const tickMat = new THREE.LineBasicMaterial({
    color: colorHex,
    depthTest: false,
    transparent: true,
    opacity: 0.7,
  });
  const ticks = new THREE.LineSegments(tickGeo, tickMat);
  ticks.renderOrder = 998;
  ticks.userData.disposeMaterial = true;
  g.add(ticks);

  const dotGeo = new THREE.SphereGeometry(0.016, 14, 12);
  const dotMat = new THREE.MeshBasicMaterial({ color: colorHex, depthTest: false });
  const dot1 = new THREE.Mesh(dotGeo, dotMat);
  dot1.position.copy(s);
  dot1.renderOrder = 999;
  dot1.userData.disposeMaterial = true;
  const dot2 = new THREE.Mesh(dotGeo.clone(), dotMat.clone());
  dot2.position.copy(e);
  dot2.renderOrder = 999;
  dot2.userData.disposeMaterial = true;
  g.add(dot1, dot2);

  return g;
}

type MeasureSnapKind =
  | 'corner'
  | 'midpoint'
  | 'edge'
  | 'face_center'
  | 'perp_gap'
  | 'surface'
  | 'floor';

interface MeasureSnapPick {
  pointMm: [number, number, number];
  kind: MeasureSnapKind;
  label: string;
  colorHex: string;
  worldNormal?: [number, number, number];
  hitPartId?: string;
}

function buildRegion3DPreviewGroup(
  region: Region3DSelection | null,
  pointA?: [number, number, number] | null
): THREE.Group {
  const g = new THREE.Group();
  if (!region) {
    if (pointA) g.add(buildSnapReticle(pointA, '#10B981', 'corner'));
    return g;
  }

  const cx = ((region.minX + region.maxX) / 2) * MM_TO_M;
  const cy = ((region.minY + region.maxY) / 2) * MM_TO_M;
  const cz = ((region.minZ + region.maxZ) / 2) * MM_TO_M;
  const sx = Math.max(0.008, (region.maxX - region.minX) * MM_TO_M);
  const sy = Math.max(0.008, (region.maxY - region.minY) * MM_TO_M);
  const sz = Math.max(0.008, (region.maxZ - region.minZ) * MM_TO_M);
  const nudge = 0.0025 * region.outwardSign;

  const planePos = new THREE.Vector3(cx, cy, cz);
  if (region.planeAxis === 'z') {
    planePos.z =
      region.outwardSign > 0
        ? region.maxZ * MM_TO_M + Math.abs(nudge)
        : region.minZ * MM_TO_M - Math.abs(nudge);
  } else if (region.planeAxis === 'x') {
    planePos.x =
      region.outwardSign > 0
        ? region.maxX * MM_TO_M + Math.abs(nudge)
        : region.minX * MM_TO_M - Math.abs(nudge);
  } else {
    planePos.y =
      region.outwardSign > 0
        ? region.maxY * MM_TO_M + Math.abs(nudge)
        : region.minY * MM_TO_M - Math.abs(nudge);
  }

  const planeMat = new THREE.MeshBasicMaterial({
    color: '#10B981',
    transparent: true,
    opacity: 0.26,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  if (region.mode === 'polygon' && region.polygon2DMm && region.polygon2DMm.length >= 3) {
    const shape = new THREE.Shape();
    region.polygon2DMm.forEach(([u, v], idx) => {
      if (idx === 0) shape.moveTo(u * MM_TO_M, v * MM_TO_M);
      else shape.lineTo(u * MM_TO_M, v * MM_TO_M);
    });
    shape.closePath();

    const shapeGeo = new THREE.ShapeGeometry(shape);
    if (region.planeAxis === 'x') shapeGeo.rotateY(Math.PI / 2);
    else if (region.planeAxis === 'y') shapeGeo.rotateX(-Math.PI / 2);

    const mesh = new THREE.Mesh(shapeGeo, planeMat);
    mesh.position.copy(planePos);
    mesh.renderOrder = 996;
    mesh.userData.disposeMaterial = true;
    g.add(mesh);

    // Crisp outer contour loop + corner dots along exact polygon perimeter
    const loopPts = region.polygon2DMm.map(([u, v]) => {
      const um = u * MM_TO_M;
      const vm = v * MM_TO_M;
      if (region.planeAxis === 'z') {
        return new THREE.Vector3(planePos.x + um, planePos.y + vm, planePos.z);
      }
      if (region.planeAxis === 'x') {
        return new THREE.Vector3(planePos.x, planePos.y + vm, planePos.z - um);
      }
      return new THREE.Vector3(planePos.x + um, planePos.y, planePos.z - vm);
    });
    const loopGeo = new THREE.BufferGeometry().setFromPoints(loopPts);
    const loopMat = new THREE.LineBasicMaterial({ color: '#34D399', depthTest: false });
    const loop = new THREE.LineLoop(loopGeo, loopMat);
    loop.renderOrder = 999;
    loop.userData.disposeMaterial = true;
    g.add(loop);

    const dotGeo = new THREE.SphereGeometry(0.011, 10, 8);
    const dotMat = new THREE.MeshBasicMaterial({ color: '#34D399', depthTest: false });
    loopPts.forEach((pt) => {
      const dot = new THREE.Mesh(dotGeo.clone(), dotMat.clone());
      dot.position.copy(pt);
      dot.renderOrder = 1000;
      dot.userData.disposeMaterial = true;
      g.add(dot);
    });
    dotGeo.dispose();
    dotMat.dispose();
  } else {
    if (pointA) g.add(buildSnapReticle(pointA, '#10B981', 'corner'));
    g.add(buildSnapReticle(region.pointB, '#38BDF8', 'corner'));

    let planeGeo: THREE.PlaneGeometry;
    if (region.planeAxis === 'z') {
      planeGeo = new THREE.PlaneGeometry(sx, sy);
    } else if (region.planeAxis === 'x') {
      planeGeo = new THREE.PlaneGeometry(sz, sy);
      planeGeo.rotateY(Math.PI / 2);
    } else {
      planeGeo = new THREE.PlaneGeometry(sx, sz);
      planeGeo.rotateX(-Math.PI / 2);
    }

    const planeMesh = new THREE.Mesh(planeGeo, planeMat);
    planeMesh.position.copy(planePos);
    planeMesh.renderOrder = 996;
    planeMesh.userData.disposeMaterial = true;
    g.add(planeMesh);

    const edgesGeo = new THREE.EdgesGeometry(planeGeo);
    const edgesMat = new THREE.LineBasicMaterial({
      color: '#34D399',
      depthTest: false,
    });
    const edges = new THREE.LineSegments(edgesGeo, edgesMat);
    edges.position.copy(planePos);
    edges.renderOrder = 999;
    edges.userData.disposeMaterial = true;
    g.add(edges);
  }

  // If corners spanned noticeable frame depth, show thin 3D bounding wireframe
  if (region.depthSpanMm >= 14) {
    const boxGeo = new THREE.BoxGeometry(sx, sy, sz);
    const boxEdges = new THREE.EdgesGeometry(boxGeo);
    boxGeo.dispose();
    const boxMat = new THREE.LineBasicMaterial({
      color: '#6EE7B7',
      transparent: true,
      opacity: 0.55,
      depthTest: false,
    });
    const boxWire = new THREE.LineSegments(boxEdges, boxMat);
    boxWire.position.set(cx, cy, cz);
    boxWire.renderOrder = 997;
    boxWire.userData.disposeMaterial = true;
    g.add(boxWire);
  }

  // Live center dimension label sprite
  const labelText =
    region.mode === 'polygon' && region.polygon2DMm
      ? `${region.spanUMm} × ${region.spanVMm} · ${region.polygon2DMm.length} pkt`
      : `${region.spanUMm} × ${region.spanVMm} mm`;
  const sprite = createClearanceSprite(labelText, false);
  sprite.position.copy(planePos);
  if (region.planeAxis === 'z') sprite.position.z += 0.016 * region.outwardSign;
  else if (region.planeAxis === 'x') sprite.position.x += 0.016 * region.outwardSign;
  else sprite.position.y += 0.026;
  sprite.scale.set(region.mode === 'polygon' ? 0.19 : 0.165, 0.044, 1);
  sprite.renderOrder = 1001;
  g.add(sprite);

  return g;
}

function buildRegion3DPolyDraftGroup(
  pointsMm: [number, number, number][],
  normals: ([number, number, number] | null)[],
  hoverSnap?: MeasureSnapPick | null
): THREE.Group {
  const g = new THREE.Group();
  const canClose = pointsMm.length >= 3;
  const firstPt = pointsMm[0];
  let snappedClose = false;
  let activeHoverMm = hoverSnap?.pointMm ?? null;

  if (canClose && firstPt && activeHoverMm) {
    const dToFirst = Math.hypot(
      activeHoverMm[0] - firstPt[0],
      activeHoverMm[1] - firstPt[1],
      activeHoverMm[2] - firstPt[2]
    );
    if (dToFirst <= 28) {
      snappedClose = true;
      activeHoverMm = firstPt;
    }
  }

  // Placed vertex markers (Vertex 0 turns amber when >= 3 vertices so user knows they can click to close)
  pointsMm.forEach((pt, idx) => {
    const color = idx === 0 && canClose ? '#F59E0B' : '#10B981';
    g.add(buildSnapReticle(pt, color, 'corner'));
  });

  // Live placed polyline
  if (pointsMm.length >= 2) {
    const linePts = pointsMm.map(
      (p) => new THREE.Vector3(p[0] * MM_TO_M, p[1] * MM_TO_M, p[2] * MM_TO_M)
    );
    const lineGeo = new THREE.BufferGeometry().setFromPoints(linePts);
    const lineMat = new THREE.LineBasicMaterial({ color: '#34D399', depthTest: false });
    const line = new THREE.Line(lineGeo, lineMat);
    line.renderOrder = 999;
    line.userData.disposeMaterial = true;
    g.add(line);
  }

  // Rubber-band edge from last placed vertex to hover point + live edge length badge
  if (activeHoverMm) {
    if (!snappedClose) {
      g.add(buildSnapReticle(activeHoverMm, '#38BDF8', hoverSnap?.kind ?? 'corner'));
    }
    const lastPt = pointsMm[pointsMm.length - 1];
    if (lastPt) {
      const segLen = Math.hypot(
        activeHoverMm[0] - lastPt[0],
        activeHoverMm[1] - lastPt[1],
        activeHoverMm[2] - lastPt[2]
      );
      const rbGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(lastPt[0] * MM_TO_M, lastPt[1] * MM_TO_M, lastPt[2] * MM_TO_M),
        new THREE.Vector3(
          activeHoverMm[0] * MM_TO_M,
          activeHoverMm[1] * MM_TO_M,
          activeHoverMm[2] * MM_TO_M
        ),
      ]);
      const rbMat = new THREE.LineDashedMaterial({
        color: snappedClose ? '#F59E0B' : '#38BDF8',
        dashSize: 0.022,
        gapSize: 0.014,
        depthTest: false,
      });
      const rbLine = new THREE.Line(rbGeo, rbMat);
      rbLine.computeLineDistances();
      rbLine.renderOrder = 999;
      rbLine.userData.disposeMaterial = true;
      g.add(rbLine);

      if (segLen >= 15) {
        const badge = createClearanceSprite(
          snappedClose ? 'Zamknij obrys' : `${Math.round(segLen)} mm`,
          false
        );
        badge.position.set(
          ((lastPt[0] + activeHoverMm[0]) / 2) * MM_TO_M,
          ((lastPt[1] + activeHoverMm[1]) / 2) * MM_TO_M + 0.02,
          ((lastPt[2] + activeHoverMm[2]) / 2) * MM_TO_M
        );
        badge.scale.set(snappedClose ? 0.16 : 0.125, 0.036, 1);
        badge.renderOrder = 1001;
        g.add(badge);
      }
    }
  }

  // Live translucent polygon fill preview as soon as >= 3 vertices are available
  const candidatePts =
    activeHoverMm && !snappedClose ? [...pointsMm, activeHoverMm] : pointsMm;
  const candidateNorms =
    activeHoverMm && !snappedClose
      ? [...normals, hoverSnap?.worldNormal ?? null]
      : normals;
  if (candidatePts.length >= 3) {
    const previewReg = buildRegion3DFromPolygon(candidatePts, candidateNorms);
    if (previewReg && previewReg.polygon2DMm && previewReg.polygon2DMm.length >= 3) {
      const shape = new THREE.Shape();
      previewReg.polygon2DMm.forEach(([u, v], idx) => {
        if (idx === 0) shape.moveTo(u * MM_TO_M, v * MM_TO_M);
        else shape.lineTo(u * MM_TO_M, v * MM_TO_M);
      });
      shape.closePath();

      const fillGeo = new THREE.ShapeGeometry(shape);
      const cx = ((previewReg.minX + previewReg.maxX) / 2) * MM_TO_M;
      const cy = ((previewReg.minY + previewReg.maxY) / 2) * MM_TO_M;
      const cz = ((previewReg.minZ + previewReg.maxZ) / 2) * MM_TO_M;
      const nudge = 0.002 * previewReg.outwardSign;
      const fillMesh = new THREE.Mesh(
        fillGeo,
        new THREE.MeshBasicMaterial({
          color: '#10B981',
          transparent: true,
          opacity: 0.2,
          side: THREE.DoubleSide,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        })
      );
      if (previewReg.planeAxis === 'z') {
        fillMesh.position.set(
          cx,
          cy,
          previewReg.outwardSign > 0
            ? previewReg.maxZ * MM_TO_M + Math.abs(nudge)
            : previewReg.minZ * MM_TO_M - Math.abs(nudge)
        );
      } else if (previewReg.planeAxis === 'x') {
        fillGeo.rotateY(Math.PI / 2);
        fillMesh.position.set(
          previewReg.outwardSign > 0
            ? previewReg.maxX * MM_TO_M + Math.abs(nudge)
            : previewReg.minX * MM_TO_M - Math.abs(nudge),
          cy,
          cz
        );
      } else {
        fillGeo.rotateX(-Math.PI / 2);
        fillMesh.position.set(
          cx,
          previewReg.outwardSign > 0
            ? previewReg.maxY * MM_TO_M + Math.abs(nudge)
            : previewReg.minY * MM_TO_M - Math.abs(nudge),
          cz
        );
      }
      fillMesh.renderOrder = 995;
      fillMesh.userData.disposeMaterial = true;
      g.add(fillMesh);
    }
  }

  return g;
}

const BOX_EDGE_INDICES: Array<[number, number]> = [
  [0, 1], [1, 3], [3, 2], [2, 0], // -Z face
  [4, 5], [5, 7], [7, 6], [6, 4], // +Z face
  [0, 4], [1, 5], [2, 6], [3, 7], // Z-connecting edges
];

const BOX_FACE_QUADS: Array<[number, number, number, number]> = [
  [0, 1, 3, 2],
  [4, 5, 7, 6],
  [0, 2, 6, 4],
  [1, 3, 7, 5],
  [0, 1, 5, 4],
  [2, 3, 7, 6],
];

function buildSnapReticle(
  ptMm: [number, number, number],
  colorHex: string,
  kind: MeasureSnapKind
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(ptMm[0] * MM_TO_M, ptMm[1] * MM_TO_M, ptMm[2] * MM_TO_M);

  const coreGeo = new THREE.SphereGeometry(kind === 'corner' ? 0.017 : 0.014, 14, 12);
  const coreMat = new THREE.MeshBasicMaterial({ color: colorHex, depthTest: false });
  const core = new THREE.Mesh(coreGeo, coreMat);
  core.renderOrder = 1000;
  core.userData.disposeMaterial = true;
  g.add(core);

  const haloGeo = new THREE.SphereGeometry(kind === 'corner' ? 0.03 : 0.024, 14, 12);
  const haloMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.28,
    depthTest: false,
  });
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.renderOrder = 999;
  halo.userData.disposeMaterial = true;
  g.add(halo);

  return g;
}

function closestPointOnSegment3D(
  p: [number, number, number],
  a: [number, number, number],
  b: [number, number, number]
): { pt: [number, number, number]; t: number; dist: number } {
  const abx = b[0] - a[0];
  const aby = b[1] - a[1];
  const abz = b[2] - a[2];
  const lenSq = abx * abx + aby * aby + abz * abz;
  if (lenSq < 1e-6) {
    return {
      pt: a,
      t: 0,
      dist: Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]),
    };
  }
  const t = Math.max(
    0,
    Math.min(1, ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby + (p[2] - a[2]) * abz) / lenSq)
  );
  const q: [number, number, number] = [a[0] + abx * t, a[1] + aby * t, a[2] + abz * t];
  return {
    pt: q,
    t,
    dist: Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]),
  };
}

function snapWorldPointToPartOsnap(
  hitWorldM: THREE.Vector3,
  hitFaceNormalWorld: THREE.Vector3 | null,
  part: FurniturePart | undefined,
  partNode: THREE.Object3D | undefined,
  snapMm: number,
  pendingStartMm: [number, number, number] | null,
  projectPtToScreen: (ptMm: [number, number, number]) => { x: number; y: number } | null,
  pointerLocal: { x: number; y: number } | null
): MeasureSnapPick {
  const raw: [number, number, number] = [
    hitWorldM.x * M_TO_MM,
    hitWorldM.y * M_TO_MM,
    hitWorldM.z * M_TO_MM,
  ];

  const screenDistPx = (ptMm: [number, number, number]): number => {
    if (!pointerLocal) return Infinity;
    const scr = projectPtToScreen(ptMm);
    if (!scr) return Infinity;
    return Math.hypot(scr.x - pointerLocal.x, scr.y - pointerLocal.y);
  };

  if (part) {
    // Compute true world-space 8 corners (exact even on rotated/angled beams!)
    const corners: [number, number, number][] = [];
    if (partNode) {
      partNode.updateWorldMatrix(true, false);
      const hx = (part.width / 2) * MM_TO_M;
      const hy = (part.height / 2) * MM_TO_M;
      const hz = (part.depth / 2) * MM_TO_M;
      const v = new THREE.Vector3();
      for (const sz of [-1, 1]) {
        for (const sy of [-1, 1]) {
          for (const sx of [-1, 1]) {
            v.set(sx * hx, sy * hy, sz * hz).applyMatrix4(partNode.matrixWorld);
            corners.push([v.x * M_TO_MM, v.y * M_TO_MM, v.z * M_TO_MM]);
          }
        }
      }
    } else {
      const box = getPartWorldBox(part);
      for (const z of [box.minZ, box.maxZ]) {
        for (const y of [box.minY, box.maxY]) {
          for (const x of [box.minX, box.maxX]) {
            corners.push([x, y, z]);
          }
        }
      }
    }

    // 1. Priority OSNAP: Corner (Narożnik)
    let bestCorner: [number, number, number] | null = null;
    let bestCornerScore = Infinity;
    for (const c of corners) {
      const dMm = Math.hypot(c[0] - raw[0], c[1] - raw[1], c[2] - raw[2]);
      const dPx = screenDistPx(c);
      if (dMm <= 38 || dPx <= 24) {
        const score = Math.min(dMm, dPx * 1.4);
        if (score < bestCornerScore) {
          bestCornerScore = score;
          bestCorner = c;
        }
      }
    }
    if (bestCorner) {
      return {
        pointMm: [
          Math.round(bestCorner[0]),
          Math.max(0, Math.round(bestCorner[1])),
          Math.round(bestCorner[2]),
        ],
        kind: 'corner',
        label: 'Narożnik',
        colorHex: '#10B981',
      };
    }

    // 2. Priority OSNAP: Edge Midpoint (Środek krawędzi)
    let bestMid: [number, number, number] | null = null;
    let bestMidScore = Infinity;
    for (const [i, j] of BOX_EDGE_INDICES) {
      const m: [number, number, number] = [
        (corners[i][0] + corners[j][0]) / 2,
        (corners[i][1] + corners[j][1]) / 2,
        (corners[i][2] + corners[j][2]) / 2,
      ];
      const dMm = Math.hypot(m[0] - raw[0], m[1] - raw[1], m[2] - raw[2]);
      const dPx = screenDistPx(m);
      if (dMm <= 30 || dPx <= 20) {
        const score = Math.min(dMm, dPx * 1.4);
        if (score < bestMidScore) {
          bestMidScore = score;
          bestMid = m;
        }
      }
    }
    if (bestMid) {
      return {
        pointMm: [
          Math.round(bestMid[0]),
          Math.max(0, Math.round(bestMid[1])),
          Math.round(bestMid[2]),
        ],
        kind: 'midpoint',
        label: 'Środek krawędzi',
        colorHex: '#06B6D4',
      };
    }

    // 3. Priority OSNAP: Closest point on any of the 12 Edges (Krawędź)
    let bestEdgePt: [number, number, number] | null = null;
    let bestEdgeScore = Infinity;
    for (const [i, j] of BOX_EDGE_INDICES) {
      const seg = closestPointOnSegment3D(raw, corners[i], corners[j]);
      const dPx = screenDistPx(seg.pt);
      if (seg.dist <= 32 || dPx <= 20) {
        const score = Math.min(seg.dist, dPx * 1.4);
        if (score < bestEdgeScore) {
          bestEdgeScore = score;
          bestEdgePt = seg.pt;
        }
      }
    }
    if (bestEdgePt) {
      // If P1 is already placed, align the free coordinate along the edge with P1 when nearly perpendicular!
      let outPt: [number, number, number] = [
        Math.round(bestEdgePt[0]),
        Math.max(0, Math.round(bestEdgePt[1])),
        Math.round(bestEdgePt[2]),
      ];
      if (pendingStartMm) {
        const dx = Math.abs(outPt[0] - pendingStartMm[0]);
        const dy = Math.abs(outPt[1] - pendingStartMm[1]);
        const dz = Math.abs(outPt[2] - pendingStartMm[2]);
        // Only lock if very close (<= 14mm) to axis alignment
        if (dx > 0 && dx <= 14 && (dy > 30 || dz > 30)) outPt[0] = pendingStartMm[0];
        if (dy > 0 && dy <= 14 && (dx > 30 || dz > 30)) outPt[1] = pendingStartMm[1];
        if (dz > 0 && dz <= 14 && (dx > 30 || dy > 30)) outPt[2] = pendingStartMm[2];
      }
      return {
        pointMm: outPt,
        kind: 'edge',
        label: 'Krawędź',
        colorHex: '#F59E0B',
      };
    }

    // 4. Smart Perpendicular Gap Snap (P1 -> opposing face) for effortless clearance measurement
    if (pendingStartMm && hitFaceNormalWorld && hitFaceNormalWorld.lengthSq() > 0.5) {
      const n = hitFaceNormalWorld.clone().normalize();
      const vx = raw[0] - pendingStartMm[0];
      const vy = raw[1] - pendingStartMm[1];
      const vz = raw[2] - pendingStartMm[2];
      const vLen = Math.hypot(vx, vy, vz);
      if (vLen >= 5) {
        const dot = vx * n.x + vy * n.y + vz * n.z;
        const cosAngle = Math.abs(dot) / vLen;
        if (cosAngle >= 0.68) {
          const perpPt: [number, number, number] = [
            Math.round(pendingStartMm[0] + n.x * dot),
            Math.max(0, Math.round(pendingStartMm[1] + n.y * dot)),
            Math.round(pendingStartMm[2] + n.z * dot),
          ];
          const box = getPartWorldBox(part);
          if (
            perpPt[0] >= box.minX - 10 &&
            perpPt[0] <= box.maxX + 10 &&
            perpPt[1] >= box.minY - 10 &&
            perpPt[1] <= box.maxY + 10 &&
            perpPt[2] >= box.minZ - 10 &&
            perpPt[2] <= box.maxZ + 10
          ) {
            return {
              pointMm: perpPt,
              kind: 'perp_gap',
              label: 'Odstęp ⊥',
              colorHex: '#A855F7',
            };
          }
        }
      }
    }

    // 5. Face Center OSNAP
    let bestFace: [number, number, number] | null = null;
    let bestFaceScore = Infinity;
    for (const [a, b, c, d] of BOX_FACE_QUADS) {
      const fc: [number, number, number] = [
        (corners[a][0] + corners[b][0] + corners[c][0] + corners[d][0]) / 4,
        (corners[a][1] + corners[b][1] + corners[c][1] + corners[d][1]) / 4,
        (corners[a][2] + corners[b][2] + corners[c][2] + corners[d][2]) / 4,
      ];
      const dMm = Math.hypot(fc[0] - raw[0], fc[1] - raw[1], fc[2] - raw[2]);
      const dPx = screenDistPx(fc);
      if (dMm <= 26 || dPx <= 18) {
        const score = Math.min(dMm, dPx * 1.4);
        if (score < bestFaceScore) {
          bestFaceScore = score;
          bestFace = fc;
        }
      }
    }
    if (bestFace) {
      return {
        pointMm: [
          Math.round(bestFace[0]),
          Math.max(0, Math.round(bestFace[1])),
          Math.round(bestFace[2]),
        ],
        kind: 'face_center',
        label: 'Środek ściany',
        colorHex: '#38BDF8',
      };
    }

    return {
      pointMm: [Math.round(raw[0]), Math.max(0, Math.round(raw[1])), Math.round(raw[2])],
      kind: 'surface',
      label: 'Powierzchnia',
      colorHex: '#F59E0B',
    };
  }

  const step = snapMm > 0 ? Math.min(5, snapMm) : 1;
  return {
    pointMm: [
      Math.round(raw[0] / step) * step,
      Math.max(0, Math.round(raw[1] / step) * step),
      Math.round(raw[2] / step) * step,
    ],
    kind: 'floor',
    label: 'Podłoga',
    colorHex: '#F59E0B',
  };
}

/** Builds a lightweight studio cyclorama sky dome with smooth vertical photography gradient */
function buildStudioCycloramaDome(): {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
} {
  const geo = new THREE.SphereGeometry(32, 24, 16);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTopColor: { value: new THREE.Color('#DDE3EC') },
      uHorizonColor: { value: new THREE.Color('#F2F4F8') },
      uBottomColor: { value: new THREE.Color('#E3E7EE') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uBottomColor;
      varying vec3 vWorldPos;
      void main() {
        float h = normalize(vWorldPos).y;
        vec3 col = h >= 0.0
          ? mix(uHorizonColor, uTopColor, smoothstep(0.0, 0.72, h))
          : mix(uHorizonColor, uBottomColor, smoothstep(0.0, 0.45, -h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.renderOrder = -100;
  mesh.frustumCulled = false;
  return { mesh, material };
}

/** Bakes 3 thematic PMREM studio IBL reflection maps (neutral daylight, warm timber/home, dark studio) */
function buildThematicEnvTextures(renderer: THREE.WebGLRenderer): {
  neutral: THREE.Texture;
  warm: THREE.Texture;
  dark: THREE.Texture;
} {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const bakeVariant = (tintHex: string, intensityScale: number): THREE.Texture => {
    const envScene = new RoomEnvironment();
    const tint = new THREE.Color(tintHex);
    envScene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        const mat = obj.material as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
        if ('emissive' in mat && mat.emissive) {
          mat.emissive.multiply(tint);
          if ('emissiveIntensity' in mat) {
            mat.emissiveIntensity *= intensityScale;
          }
        }
        if ('color' in mat && mat.color) {
          mat.color.multiply(tint);
        }
      }
    });
    const rt = pmrem.fromScene(envScene, 0.04);
    envScene.dispose();
    return rt.texture;
  };

  const neutral = bakeVariant('#FFFFFF', 1.0);
  const warm = bakeVariant('#FFF0D4', 0.96);
  const dark = bakeVariant('#9BB0CC', 0.72);
  pmrem.dispose();
  return { neutral, warm, dark };
}

/** Subtle architectural diagonal wood-cut hatch texture for solid stencil section caps */
function createSectionHatchTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#D9B68C';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(92, 58, 28, 0.38)';
  ctx.lineWidth = 2.5;
  for (let i = -size; i < size * 2; i += 14) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.repeat.set(8, 8);
  tex.needsUpdate = true;
  return tex;
}

function disposeObjectTree(obj: THREE.Object3D) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments || child instanceof THREE.Line) {
      if (!child.userData.sharedGeometry) {
        child.geometry?.dispose();
      }
      // Only dispose non-pooled materials (outlines, handles, fasteners, guides)
      if (child.userData.disposeMaterial && !child.userData.sharedMaterial) {
        if (Array.isArray(child.material)) {
          child.material.forEach((m) => m.dispose());
        } else {
          child.material?.dispose();
        }
      }
    } else if (child instanceof THREE.Sprite) {
      if (child.userData.disposeTexture instanceof THREE.Texture) {
        child.userData.disposeTexture.dispose();
      }
      if (child.userData.disposeMaterial) {
        child.material.dispose();
      }
    }
  });
}

const LIGHTING_CONFIGS: Record<
  StudioLighting,
  {
    bg: string;
    keyColor: string;
    keyIntensity: number;
    hemiSky: string;
    hemiGround: string;
    hemiIntensity: number;
    rimColor: string;
    rimIntensity: number;
    exposure: number;
    softboxIntensity: number;
    envIntensity: number;
  }
> = {
  daylight: {
    bg: '#EAECEF',
    keyColor: '#FFF7E8',
    keyIntensity: 2.35,
    hemiSky: '#E6EFFA',
    hemiGround: '#C8BFB4',
    hemiIntensity: 0.72,
    rimColor: '#D6E6FF',
    rimIntensity: 0.58,
    exposure: 1.03,
    softboxIntensity: 0.3,
    envIntensity: 0.82,
  },
  studio: {
    bg: '#F3F4F6',
    keyColor: '#FFFFFF',
    keyIntensity: 2.5,
    hemiSky: '#F4F8FF',
    hemiGround: '#D2D6DC',
    hemiIntensity: 0.82,
    rimColor: '#EAF2FF',
    rimIntensity: 0.72,
    exposure: 1.06,
    softboxIntensity: 0.75,
    envIntensity: 0.92,
  },
  warm: {
    bg: '#E7E2DA',
    keyColor: '#FFE2B5',
    keyIntensity: 2.4,
    hemiSky: '#F3E5CE',
    hemiGround: '#AE9A82',
    hemiIntensity: 0.68,
    rimColor: '#C8D8F0',
    rimIntensity: 0.52,
    exposure: 1.02,
    softboxIntensity: 0.45,
    envIntensity: 0.78,
  },
  photoreal: {
    bg: '#ECEEF2',
    keyColor: '#FFF9EE',
    keyIntensity: 2.7,
    hemiSky: '#EEF4FF',
    hemiGround: '#C5BEB6',
    hemiIntensity: 0.64,
    rimColor: '#D8E8FF',
    rimIntensity: 0.86,
    exposure: 1.07,
    softboxIntensity: 1.85,
    envIntensity: 1.05,
  },
};

export const Viewport3D = React.memo(
  forwardRef<Viewport3DHandle, Viewport3DProps>(
  function Viewport3D(props, ref) {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const measureOverlayRef = useRef<HTMLDivElement | null>(null);
    const [contextLost, setContextLost] = useState(false);
    const [screwHoverHud, setScrewHoverHud] = useState<{
      x: number;
      y: number;
      feedback: ScrewHoverFeedback;
    } | null>(null);
    const [resizeHud, setResizeHud] = useState<{
      x: number;
      y: number;
      label: string;
    } | null>(null);
    const [rotateHud, setRotateHud] = useState<{
      title: string;
      angles: string;
    } | null>(null);
    const [activeClearanceEdit, setActiveClearanceEdit] = useState<{
      x: number;
      y: number;
      partId: string;
      guide: ClearanceGuide;
      value: string;
    } | null>(null);

    // Close inline 3D clearance editor whenever selection, tool or exploded view changes
    useEffect(() => {
      setActiveClearanceEdit(null);
    }, [props.selectedPartId, props.tool, props.explodedAmount]);

    // Keep latest props in a ref so Three.js event listeners never go stale
    const propsRef = useRef(props);
    propsRef.current = props;

    // Scene runtime refs
    const runtimeRef = useRef<{
      renderer: THREE.WebGLRenderer;
      scene: THREE.Scene;
      camera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
      orbit: OrbitControls;
      transform: TransformControls;
      groupPivotProxy: THREE.Group;
      activeGizmoMemberIds: Set<string>;
      materials: MaterialLibrary;
      partsRoot: THREE.Group;
      roomRoot: THREE.Group;
      guidesRoot: THREE.Group;
      jointZonesRoot: THREE.Group;
      ledRoot: THREE.Group;
      resizeHandlesRoot: THREE.Group;
      measureRoot: THREE.Group;
      measureLiveRoot: THREE.Group;
      p2pLiveRoot: THREE.Group;
      regionLiveRoot: THREE.Group;
      sectionFrameRoot: THREE.Group;
      autoConstructorRoot: THREE.Group;
      liveDragGuidesRoot: THREE.Group;
      staticBlueprintLabels: BlueprintDimLabel[];
      liveBlueprintLabels: BlueprintDimLabel[];
      clipPlane: THREE.Plane;
      partNodes: Map<string, THREE.Group>;
      partBasePos: Map<string, THREE.Vector3>;
      partBaseQuat: Map<string, THREE.Quaternion>;
      partExplodeDir: Map<string, THREE.Vector3>;
      partOpenMeta: Map<
        string,
        | { kind: 'door'; axis: 'x' | 'y'; localPivot: THREE.Vector3; maxAngleRad: number; throwZ?: number }
        | { kind: 'drawer'; slideDistM: number }
        | { kind: 'sliding'; slideDistM: number }
      >;
      hardwareRuntime: CabinetHardwareRuntime | null;
      screwPreview: THREE.Group;
      screwPreviewRingMat: THREE.MeshBasicMaterial;
      screwPreviewPinMat: THREE.MeshBasicMaterial;
      keyLight: THREE.DirectionalLight;
      hemiLight: THREE.HemisphereLight;
      rimLight: THREE.DirectionalLight;
      softboxLights: THREE.RectAreaLight[];
      contactShadow: THREE.Mesh;
      contactShadowMat: THREE.MeshBasicMaterial;
      gridHelper: THREE.GridHelper;
      cycloramaMat: THREE.ShaderMaterial;
      sectionHatchTex: THREE.CanvasTexture;
      envTextures: { neutral: THREE.Texture; warm: THREE.Texture; dark: THREE.Texture };
      composer: EffectComposer | null;
      renderPass: RenderPass | null;
      gtaoPass: GTAOPass | null;
      bloomPass: UnrealBloomPass | null;
      outputPass: OutputPass | null;
      renderCurrentFrame: () => void;
      isSoftwareGl: boolean;
      clearPendingMeasure: () => void;
      requestRender: () => void;
      startCameraTransition: (
        pos: THREE.Vector3,
        target: THREE.Vector3,
        orthoHalfH?: number
      ) => void;
      orbitByAngles: (deltaAzimuthDeg: number, deltaPolarDeg: number) => void;
      zoomByFactor: (factor: number) => void;
      setProjection: (mode: 'perspective' | 'orthographic') => void;
      updateProjectCameraBounds: (box: THREE.Box3 | null) => void;
      getFitDistanceForBox: (box: THREE.Box3) => {
        center: THREE.Vector3;
        size: THREE.Vector3;
        radius: number;
        fitDist: number;
        orthoHalfH: number;
      };
      setExplodedTarget: (v: number) => void;
      setOpenTarget: (v: number) => void;
      applyPartAnimations: () => void;
      isDraggingGizmo: boolean;
    } | null>(null);

    // Expose imperative camera & snapshot API
    useImperativeHandle(ref, () => ({
      setCameraPreset(preset: CameraPreset) {
        const rt = runtimeRef.current;
        if (!rt) return;
        const box = new THREE.Box3();
        rt.partsRoot.updateWorldMatrix(true, true);
        if (rt.partsRoot.children.length > 0) {
          box.setFromObject(rt.partsRoot);
        } else {
          box.set(new THREE.Vector3(-0.6, 0, -0.4), new THREE.Vector3(0.6, 1.2, 0.4));
        }
        const { center, fitDist, orthoHalfH } = rt.getFitDistanceForBox(box);
        const dist = Math.max(rt.orbit.minDistance + 0.1, Math.min(rt.orbit.maxDistance * 0.92, fitDist));

        let pos: THREE.Vector3;
        switch (preset) {
          case 'front':
            pos = new THREE.Vector3(center.x, center.y, center.z + dist);
            break;
          case 'back':
            pos = new THREE.Vector3(center.x, center.y, center.z - dist);
            break;
          case 'left':
            pos = new THREE.Vector3(center.x - dist, center.y, center.z);
            break;
          case 'right':
          case 'side':
            pos = new THREE.Vector3(center.x + dist, center.y, center.z);
            break;
          case 'top':
            pos = new THREE.Vector3(center.x, center.y + dist * 1.05, center.z + Math.max(0.02, dist * 0.015));
            break;
          case 'bottom':
            pos = new THREE.Vector3(center.x, center.y - dist * 0.96, center.z + Math.max(0.18, dist * 0.28));
            break;
          case 'iso':
          default: {
            const isoVec = new THREE.Vector3(0.66, 0.44, 0.72).normalize();
            pos = center.clone().addScaledVector(isoVec, dist);
            break;
          }
        }
        rt.startCameraTransition(pos, center, orthoHalfH);
      },
      orbitByAngles(deltaAzimuthDeg: number, deltaPolarDeg: number) {
        runtimeRef.current?.orbitByAngles(deltaAzimuthDeg, deltaPolarDeg);
      },
      zoomByFactor(factor: number) {
        runtimeRef.current?.zoomByFactor(factor);
      },
      focusAll() {
        const rt = runtimeRef.current;
        if (!rt) return;
        const box = new THREE.Box3();
        rt.partsRoot.updateWorldMatrix(true, true);
        if (rt.partsRoot.children.length > 0) {
          box.setFromObject(rt.partsRoot);
        } else {
          box.set(new THREE.Vector3(-0.6, 0, -0.4), new THREE.Vector3(0.6, 1.2, 0.4));
        }
        const { center, fitDist, orthoHalfH } = rt.getFitDistanceForBox(box);
        const dist = Math.max(rt.orbit.minDistance + 0.1, Math.min(rt.orbit.maxDistance * 0.92, fitDist));
        const isoVec = new THREE.Vector3(0.66, 0.42, 0.74).normalize();
        rt.startCameraTransition(
          center.clone().addScaledVector(isoVec, dist),
          center,
          orthoHalfH
        );
      },
      focusPart(partId: string) {
        const rt = runtimeRef.current;
        if (!rt) return;
        const node = rt.partNodes.get(partId);
        if (!node) return;
        node.updateWorldMatrix(true, true);
        const box = new THREE.Box3().setFromObject(node);
        const { center, fitDist, orthoHalfH } = rt.getFitDistanceForBox(box);
        const dist = Math.max(rt.orbit.minDistance + 0.05, Math.min(rt.orbit.maxDistance * 0.9, fitDist * 0.92));
        const dir = rt.camera.position.clone().sub(rt.orbit.target);
        if (dir.lengthSq() < 0.01) dir.set(0.66, 0.42, 0.74);
        dir.normalize();
        rt.startCameraTransition(center.clone().addScaledVector(dir, dist), center, orthoHalfH * 0.9);
      },
      focusPoint(pointMm: [number, number, number], spanMm = 700) {
        const rt = runtimeRef.current;
        if (!rt) return;
        const center = new THREE.Vector3(
          pointMm[0] * MM_TO_M,
          pointMm[1] * MM_TO_M,
          pointMm[2] * MM_TO_M
        );
        const half = Math.max(0.25, (spanMm * MM_TO_M) / 2);
        const box = new THREE.Box3(
          new THREE.Vector3(center.x - half, center.y - half, center.z - half),
          new THREE.Vector3(center.x + half, center.y + half, center.z + half)
        );
        const { fitDist, orthoHalfH } = rt.getFitDistanceForBox(box);
        const dist = Math.max(rt.orbit.minDistance + 0.08, Math.min(rt.orbit.maxDistance * 0.9, fitDist * 1.15));
        const dir = rt.camera.position.clone().sub(rt.orbit.target);
        if (dir.lengthSq() < 0.01) dir.set(0.66, 0.42, 0.74);
        dir.normalize();
        rt.startCameraTransition(center.clone().addScaledVector(dir, dist), center, orthoHalfH * 1.05);
      },
      captureSnapshot(options?: { highRes?: boolean }) {
        const rt = runtimeRef.current;
        if (!rt) return null;
        // Hide gizmo, guides, joint zones, resize handles & previews cleanly for studio photo export
        const helper = (rt.transform as unknown as { getHelper?: () => THREE.Object3D }).getHelper?.();
        const prevHelperVis = helper ? helper.visible : true;
        const prevPreviewVis = rt.screwPreview.visible;
        const prevGuidesVis = rt.guidesRoot.visible;
        const prevJointsVis = rt.jointZonesRoot.visible;
        const prevResizeVis = rt.resizeHandlesRoot.visible;
        const prevMeasureLiveVis = rt.measureLiveRoot.visible;
        const prevP2PVis = rt.p2pLiveRoot.visible;
        const prevRegionVis = rt.regionLiveRoot.visible;
        const prevSectionFrameVis = rt.sectionFrameRoot.visible;
        const prevAutoConVis = rt.autoConstructorRoot.visible;
        const prevLiveDragVis = rt.liveDragGuidesRoot.visible;
        if (helper) helper.visible = false;
        rt.screwPreview.visible = false;
        rt.guidesRoot.visible = false;
        rt.jointZonesRoot.visible = false;
        rt.resizeHandlesRoot.visible = false;
        rt.measureLiveRoot.visible = false;
        rt.p2pLiveRoot.visible = false;
        rt.regionLiveRoot.visible = false;
        rt.sectionFrameRoot.visible = false;
        rt.autoConstructorRoot.visible = false;
        rt.liveDragGuidesRoot.visible = false;

        let dataUrl: string | null = null;
        if (options?.highRes) {
          const prevSize = new THREE.Vector2();
          rt.renderer.getSize(prevSize);
          const prevPr = rt.renderer.getPixelRatio();
          const aspect = prevSize.x > 0 && prevSize.y > 0 ? prevSize.x / prevSize.y : 16 / 9;
          const maxTex = Math.min(4096, rt.renderer.capabilities.maxTextureSize || 4096);
          const targetMax = rt.isSoftwareGl ? Math.min(2560, maxTex) : Math.min(3840, maxTex);
          const outW = aspect >= 1 ? targetMax : Math.round(targetMax * aspect);
          const outH = aspect >= 1 ? Math.round(targetMax / aspect) : targetMax;
          const prevShadowSize = rt.keyLight.shadow.mapSize.clone();
          const boostedShadow = !rt.isSoftwareGl && maxTex >= 4096;
          try {
            if (boostedShadow) {
              rt.keyLight.shadow.mapSize.set(4096, 4096);
              rt.keyLight.shadow.map?.dispose();
              rt.keyLight.shadow.map = null;
            }
            rt.renderer.setPixelRatio(1);
            rt.renderer.setSize(outW, outH, false);
            if (rt.composer) {
              rt.composer.setPixelRatio(1);
              rt.composer.setSize(outW, outH);
              rt.gtaoPass?.setSize(outW, outH);
              rt.bloomPass?.setSize(outW, outH);
            }
            rt.renderCurrentFrame();
            dataUrl = rt.renderer.domElement.toDataURL('image/png');
          } finally {
            if (boostedShadow) {
              rt.keyLight.shadow.mapSize.copy(prevShadowSize);
              rt.keyLight.shadow.map?.dispose();
              rt.keyLight.shadow.map = null;
            }
            rt.renderer.setPixelRatio(prevPr);
            rt.renderer.setSize(prevSize.x, prevSize.y, false);
            if (rt.composer) {
              rt.composer.setPixelRatio(prevPr);
              rt.composer.setSize(prevSize.x, prevSize.y);
              rt.gtaoPass?.setSize(prevSize.x, prevSize.y);
              rt.bloomPass?.setSize(prevSize.x, prevSize.y);
            }
          }
        } else {
          rt.renderCurrentFrame();
          dataUrl = rt.renderer.domElement.toDataURL('image/png');
        }

        if (helper) helper.visible = prevHelperVis;
        rt.screwPreview.visible = prevPreviewVis;
        rt.guidesRoot.visible = prevGuidesVis;
        rt.jointZonesRoot.visible = prevJointsVis;
        rt.resizeHandlesRoot.visible = prevResizeVis;
        rt.measureLiveRoot.visible = prevMeasureLiveVis;
        rt.p2pLiveRoot.visible = prevP2PVis;
        rt.regionLiveRoot.visible = prevRegionVis;
        rt.sectionFrameRoot.visible = prevSectionFrameVis;
        rt.autoConstructorRoot.visible = prevAutoConVis;
        rt.liveDragGuidesRoot.visible = prevLiveDragVis;
        rt.requestRender();
        return dataUrl;
      },
    }));

    // Mount Three.js engine once
    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const isSoftwareGl = detectSoftwareGl();

      const renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        stencil: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: false,
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = LIGHTING_CONFIGS.daylight.exposure;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.localClippingEnabled = true;
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const initialLight = LIGHTING_CONFIGS[propsRef.current.lighting];
      scene.background = new THREE.Color(initialLight.bg);
      scene.fog = new THREE.Fog(initialLight.bg, 9.5, 28);

      // Studio Cyclorama vertical gradient backdrop dome
      const { mesh: cycloramaDome, material: cycloramaMat } = buildStudioCycloramaDome();
      scene.add(cycloramaDome);

      // Thematic Studio PBR IBL Reflections (neutral daylight / warm timber / dark studio)
      const envTextures = buildThematicEnvTextures(renderer);
      scene.environment = envTextures.neutral;
      scene.environmentIntensity = initialLight.envIntensity;

      const isTouchDevice =
        (typeof window !== 'undefined' &&
          window.matchMedia?.('(pointer: coarse)').matches) ||
        (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);

      const width = container.clientWidth || window.innerWidth;
      const height = container.clientHeight || window.innerHeight;
      const isPortrait = height > width;
      const perspCamera = new THREE.PerspectiveCamera(isPortrait ? 48 : 42, width / height, 0.05, 60);
      perspCamera.position.set(
        isPortrait ? 2.65 : 2.15,
        isPortrait ? 1.85 : 1.65,
        isPortrait ? 3.15 : 2.35
      );
      const initAspect = width / Math.max(1, height);
      const initHalfH = 1.6;
      const orthoCamera = new THREE.OrthographicCamera(
        -initHalfH * initAspect,
        initHalfH * initAspect,
        initHalfH,
        -initHalfH,
        -30,
        80
      );
      orthoCamera.position.copy(perspCamera.position);
      let camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = perspCamera;
      let currentProjection: 'perspective' | 'orthographic' = 'perspective';

      const orbit = new OrbitControls(camera, renderer.domElement);
      orbit.target.set(0, 0.85, 0);
      orbit.enableDamping = !isSoftwareGl;
      orbit.dampingFactor = 0.08;
      orbit.rotateSpeed = isTouchDevice ? 0.82 : 1.0;
      orbit.zoomSpeed = isTouchDevice ? 0.92 : 0.95;
      orbit.panSpeed = isTouchDevice ? 0.72 : 0.9;
      orbit.touches = {
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN,
      };
      orbit.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.PAN,
        RIGHT: THREE.MOUSE.PAN,
      };
      orbit.minPolarAngle = 0.03;
      orbit.maxPolarAngle = Math.PI * 0.92;
      orbit.minDistance = 0.35;
      orbit.maxDistance = 6.2;
      orbit.minZoom = 0.35;
      orbit.maxZoom = 10;
      orbit.screenSpacePanning = true;
      orbit.update();

      // 3-Point Studio Lighting Rig
      const hemiLight = new THREE.HemisphereLight(
        initialLight.hemiSky,
        initialLight.hemiGround,
        initialLight.hemiIntensity
      );
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight(
        initialLight.keyColor,
        initialLight.keyIntensity
      );
      keyLight.position.set(3.4, 5.1, 3.8);
      keyLight.castShadow = !isSoftwareGl;
      keyLight.shadow.mapSize.set(2048, 2048);
      keyLight.shadow.camera.near = 0.4;
      keyLight.shadow.camera.far = 16;
      const d = 2.2;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.00025;
      keyLight.shadow.normalBias = 0.008;
      keyLight.shadow.radius = 2.6;
      scene.add(keyLight);
      scene.add(keyLight.target);

      const rimLight = new THREE.DirectionalLight(
        initialLight.rimColor,
        initialLight.rimIntensity
      );
      rimLight.position.set(-3.5, 2.8, -3.2);
      scene.add(rimLight);

      // Studio Overhead RectAreaLight Softboxes (GPU-guarded: strictly skipped on software WebGL!)
      const softboxLights: THREE.RectAreaLight[] = [];
      if (!isSoftwareGl) {
        RectAreaLightUniformsLib.init();
        const overheadSoftbox = new THREE.RectAreaLight(
          '#FFFFFF',
          initialLight.softboxIntensity,
          2.6,
          1.4
        );
        overheadSoftbox.position.set(0.4, 3.1, 1.2);
        overheadSoftbox.lookAt(0, 0.7, 0);
        scene.add(overheadSoftbox);

        const sideSoftbox = new THREE.RectAreaLight(
          '#FFF5E6',
          initialLight.softboxIntensity * 0.65,
          1.6,
          2.2
        );
        sideSoftbox.position.set(-2.6, 1.5, 1.8);
        sideSoftbox.lookAt(0, 0.8, 0);
        scene.add(sideSoftbox);

        softboxLights.push(overheadSoftbox, sideSoftbox);
      }

      // Floor + Shadow Catcher + Subtle Metric Grid (100mm minor / 500mm major)
      const floorGeo = new THREE.PlaneGeometry(36, 36);
      const floorMat = new THREE.ShadowMaterial({ opacity: 0.18 });
      const floorMesh = new THREE.Mesh(floorGeo, floorMat);
      floorMesh.rotation.x = -Math.PI / 2;
      floorMesh.position.y = -0.001;
      floorMesh.receiveShadow = true;
      scene.add(floorMesh);

      const contactShadowTex = createContactShadowTexture();
      const contactShadowMat = new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.75,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const contactShadow = new THREE.Mesh(
        new THREE.PlaneGeometry(3.2, 2.4),
        contactShadowMat
      );
      contactShadow.rotation.x = -Math.PI / 2;
      contactShadow.position.y = 0.0005;
      scene.add(contactShadow);

      // Metric workshop grid: 6m x 6m with 60 divisions (100mm per cell)
      const gridHelper = new THREE.GridHelper(6, 60, '#B5BCC6', '#D5DAE1');
      gridHelper.position.y = 0.001;
      const gridMats = Array.isArray(gridHelper.material)
        ? gridHelper.material
        : [gridHelper.material];
      gridMats.forEach((m) => {
        m.transparent = true;
        m.opacity = 0.65;
        m.polygonOffset = true;
        m.polygonOffsetFactor = -1;
        m.polygonOffsetUnits = -1;
      });
      scene.add(gridHelper);

      const partsRoot = new THREE.Group();
      scene.add(partsRoot);

      const roomRoot = new THREE.Group();
      scene.add(roomRoot);

      const guidesRoot = new THREE.Group();
      scene.add(guidesRoot);

      const jointZonesRoot = new THREE.Group();
      scene.add(jointZonesRoot);

      const ledRoot = new THREE.Group();
      scene.add(ledRoot);

      const resizeHandlesRoot = new THREE.Group();
      scene.add(resizeHandlesRoot);

      const measureRoot = new THREE.Group();
      scene.add(measureRoot);

      const measureLiveRoot = new THREE.Group();
      scene.add(measureLiveRoot);

      const p2pLiveRoot = new THREE.Group();
      scene.add(p2pLiveRoot);

      const regionLiveRoot = new THREE.Group();
      scene.add(regionLiveRoot);

      const sectionFrameRoot = new THREE.Group();
      scene.add(sectionFrameRoot);

      const autoConstructorRoot = new THREE.Group();
      scene.add(autoConstructorRoot);

      const liveDragGuidesRoot = new THREE.Group();
      scene.add(liveDragGuidesRoot);

      const clipPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0);
      const sectionHatchTex = createSectionHatchTexture();

      // GPU Post-Processing Pipeline: 4x MSAA HDR RenderTarget -> GTAO (crevice AO) -> Subtle HDR LED Bloom -> ACES Output
      let composer: EffectComposer | null = null;
      let renderPass: RenderPass | null = null;
      let gtaoPass: GTAOPass | null = null;
      let bloomPass: UnrealBloomPass | null = null;
      let outputPass: OutputPass | null = null;
      let composerTarget: THREE.WebGLRenderTarget | null = null;

      if (!isSoftwareGl && renderer.capabilities.isWebGL2) {
        try {
          composerTarget = new THREE.WebGLRenderTarget(Math.max(1, width), Math.max(1, height), {
            samples: 4,
            type: THREE.HalfFloatType,
            stencilBuffer: true,
          });
          composer = new EffectComposer(renderer, composerTarget);
          composer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
          composer.setSize(Math.max(1, width), Math.max(1, height));

          renderPass = new RenderPass(scene, camera);
          composer.addPass(renderPass);

          gtaoPass = new GTAOPass(scene, camera, Math.max(1, width), Math.max(1, height));
          gtaoPass.output = GTAOPass.OUTPUT.Default;
          gtaoPass.blendIntensity = 0.58;
          gtaoPass.updateGtaoMaterial({
            radius: 0.16,
            distanceExponent: 1.4,
            thickness: 0.12,
            distanceFallOff: 0.9,
            scale: 1.0,
            samples: isTouchDevice ? 8 : 12,
          });
          gtaoPass.updatePdMaterial({
            lumaPhi: 10,
            depthPhi: 2,
            normalPhi: 3,
            radius: 4,
            radiusExponent: 1.5,
            rings: 2,
            samples: isTouchDevice ? 8 : 12,
          });
          composer.addPass(gtaoPass);

          bloomPass = new UnrealBloomPass(
            new THREE.Vector2(Math.max(1, width), Math.max(1, height)),
            0.22,
            0.35,
            1.08
          );
          bloomPass.enabled = false;
          composer.addPass(bloomPass);

          outputPass = new OutputPass();
          composer.addPass(outputPass);
        } catch {
          // Graceful fallback to direct WebGLRenderer if GPU rejects HalfFloat MSAA targets
          composerTarget?.dispose();
          composerTarget = null;
          composer = null;
          renderPass = null;
          gtaoPass = null;
          bloomPass = null;
          outputPass = null;
        }
      }

      // Screw placement hover preview marker (dynamically tinted Green=OK / Red=Invalid)
      const screwPreview = new THREE.Group();
      screwPreview.visible = false;
      const ringGeo = new THREE.RingGeometry(0.007, 0.012, 24);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: '#10B981',
        side: THREE.DoubleSide,
        depthTest: false,
      });
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.renderOrder = 999;
      const pinGeo = new THREE.CylinderGeometry(0.002, 0.002, 0.036, 10);
      const pinMat = new THREE.MeshBasicMaterial({
        color: '#10B981',
        depthTest: false,
      });
      const pinMesh = new THREE.Mesh(pinGeo, pinMat);
      pinMesh.position.y = 0.018;
      pinMesh.renderOrder = 999;
      screwPreview.add(ringMesh, pinMesh);
      scene.add(screwPreview);

      // TransformControls for interactive Move / Rotate gizmo (larger touch handles on phones)
      const transform = new TransformControls(camera, renderer.domElement);
      transform.setSize(isTouchDevice ? 1.32 : 0.94);
      const transformHelper = (
        transform as unknown as { getHelper?: () => THREE.Object3D }
      ).getHelper
        ? (transform as unknown as { getHelper: () => THREE.Object3D }).getHelper()
        : (transform as unknown as THREE.Object3D);
      scene.add(transformHelper);

      // Shared pivot proxy so rotating or moving a whole cabinet/group transforms ALL panels as one rigid body
      const groupPivotProxy = new THREE.Group();
      groupPivotProxy.name = 'group_pivot_proxy';
      scene.add(groupPivotProxy);
      const activeGizmoMemberIds = new Set<string>();

      const materials = new MaterialLibrary(renderer, isSoftwareGl, () => {
        runtimeRef.current?.requestRender();
      });
      const partNodes = new Map<string, THREE.Group>();
      const partBasePos = new Map<string, THREE.Vector3>();
      const partExplodeDir = new Map<string, THREE.Vector3>();

      // Animation & On-demand Coalesced Render Scheduler
      let frameId = 0;
      let renderBusy = false;
      let renderDirty = false;
      let disposed = false;
      let lastFrameTime = performance.now();

      let camAnimActive = false;
      const camCurLook = new THREE.Vector3(0, 0.85, 0);
      const camTargetLook = new THREE.Vector3(0, 0.85, 0);
      let camCurRadius = 3.2;
      let camTargetRadius = 3.2;
      let camCurPhi = Math.PI * 0.36;
      let camTargetPhi = Math.PI * 0.36;
      let camCurTheta = 0.72;
      let camTargetTheta = 0.72;
      let camCurOrthoHalfH = initHalfH;
      let camTargetOrthoHalfH = initHalfH;
      let camHasOrthoTarget = false;
      const _camSpherical = new THREE.Spherical();
      const _camOffset = new THREE.Vector3();
      const _clampTarget = new THREE.Vector3();
      const _clampDelta = new THREE.Vector3();
      let isClampingCamera = false;

      // Dynamic project bounding box used to guarantee the model can NEVER be zoomed/panned off screen (PC & tablet)
      const projectBounds = new THREE.Box3(
        new THREE.Vector3(-0.6, 0, -0.4),
        new THREE.Vector3(0.6, 1.2, 0.4)
      );
      const projectCenter = new THREE.Vector3(0, 0.6, 0);
      let projectRadius = 0.9;

      const getFitDistanceForBox = (box: THREE.Box3) => {
        const safeBox = box.isEmpty()
          ? new THREE.Box3(new THREE.Vector3(-0.6, 0, -0.4), new THREE.Vector3(0.6, 1.2, 0.4))
          : box;
        const center = safeBox.getCenter(new THREE.Vector3());
        const size = safeBox.getSize(new THREE.Vector3());
        const radius = Math.max(0.35, size.length() * 0.5);
        const w = container.clientWidth || window.innerWidth || 1;
        const h = container.clientHeight || window.innerHeight || 1;
        const aspect = Math.max(0.35, w / Math.max(1, h));
        const vFovRad = THREE.MathUtils.degToRad(perspCamera.fov);
        const hFovRad = 2 * Math.atan(Math.tan(vFovRad * 0.5) * aspect);
        const minHalfFov = Math.max(0.18, Math.min(vFovRad, hFovRad) * 0.5);
        const fitDist = (radius / Math.sin(minHalfFov)) * 1.14;
        const orthoHalfH = Math.max(
          0.45,
          Math.max(radius * 1.22, (radius * 1.22) / Math.min(1, aspect))
        );
        return { center, size, radius, fitDist, orthoHalfH };
      };

      const updateCameraLimits = () => {
        const { fitDist, orthoHalfH } = getFitDistanceForBox(projectBounds);
        orbit.minDistance = Math.max(0.22, Math.min(0.5, projectRadius * 0.32));
        // Project ALWAYS occupies at least ~30% of the smallest viewport axis even at max zoom-out
        orbit.maxDistance = Math.max(2.8, Math.min(14.5, fitDist * 2.1));

        const curOrthoHalfH = Math.max(0.35, (orthoCamera.top - orthoCamera.bottom) * 0.5);
        const maxAllowedOrthoHalfH = Math.max(1.8, orthoHalfH * 2.15);
        orbit.minZoom = Math.max(0.22, Math.min(0.95, curOrthoHalfH / maxAllowedOrthoHalfH));
        orbit.maxZoom = 10;

        if (scene.fog instanceof THREE.Fog) {
          scene.fog.near = Math.max(7.5, orbit.maxDistance * 1.45);
          scene.fog.far = Math.max(22, orbit.maxDistance * 3.4);
        }
      };

      const clampCameraToProjectBounds = () => {
        if (isClampingCamera) return;
        isClampingCamera = true;
        try {
          // Guard against degenerate NaN/Infinity touch gestures
          if (
            !Number.isFinite(orbit.target.x) ||
            !Number.isFinite(orbit.target.y) ||
            !Number.isFinite(orbit.target.z) ||
            !Number.isFinite(camera.position.x) ||
            !Number.isFinite(camera.position.y) ||
            !Number.isFinite(camera.position.z)
          ) {
            const { center, fitDist } = getFitDistanceForBox(projectBounds);
            orbit.target.copy(center);
            camera.position.set(center.x + fitDist * 0.66, center.y + fitDist * 0.42, center.z + fitDist * 0.74);
            camera.lookAt(orbit.target);
            return;
          }

          // Tight pan boundary around project so the model can NEVER drift off-screen
          const panMarginXZ = Math.max(0.38, projectRadius * 0.52);
          const minX = projectBounds.min.x - panMarginXZ;
          const maxX = projectBounds.max.x + panMarginXZ;
          const minY = Math.max(0.0, projectBounds.min.y - 0.12);
          const maxY = projectBounds.max.y + Math.max(0.28, projectRadius * 0.4);
          const minZ = projectBounds.min.z - panMarginXZ;
          const maxZ = projectBounds.max.z + panMarginXZ;

          _clampTarget.set(
            THREE.MathUtils.clamp(orbit.target.x, minX, maxX),
            THREE.MathUtils.clamp(orbit.target.y, minY, maxY),
            THREE.MathUtils.clamp(orbit.target.z, minZ, maxZ)
          );
          _clampDelta.subVectors(_clampTarget, orbit.target);
          if (_clampDelta.lengthSq() > 1e-10) {
            orbit.target.copy(_clampTarget);
            camera.position.add(_clampDelta);
            if (camAnimActive) {
              camCurLook.add(_clampDelta);
              camTargetLook.add(_clampDelta);
            }
          }

          // Clamp radial distance strictly within [minDistance, maxDistance]
          _camOffset.subVectors(camera.position, orbit.target);
          const dist = _camOffset.length();
          if (dist < 1e-4) {
            _camOffset.set(0.66, 0.42, 0.74).normalize().multiplyScalar(orbit.minDistance + 0.5);
            camera.position.copy(orbit.target).add(_camOffset);
          } else if (dist > orbit.maxDistance) {
            _camOffset.multiplyScalar(orbit.maxDistance / dist);
            camera.position.copy(orbit.target).add(_camOffset);
          } else if (dist < orbit.minDistance) {
            _camOffset.multiplyScalar(orbit.minDistance / dist);
            camera.position.copy(orbit.target).add(_camOffset);
          }

          // Clamp Orthographic zoom so ortho mode can never zoom the project into a microscopic dot
          if (currentProjection === 'orthographic') {
            const clampedZoom = THREE.MathUtils.clamp(
              orthoCamera.zoom,
              orbit.minZoom,
              orbit.maxZoom
            );
            if (Math.abs(clampedZoom - orthoCamera.zoom) > 1e-5) {
              orthoCamera.zoom = clampedZoom;
              orthoCamera.updateProjectionMatrix();
            }
          }
        } finally {
          isClampingCamera = false;
        }
      };

      const updateProjectCameraBounds = (box: THREE.Box3 | null) => {
        if (!box || box.isEmpty()) {
          projectBounds.set(new THREE.Vector3(-0.6, 0, -0.4), new THREE.Vector3(0.6, 1.2, 0.4));
        } else {
          projectBounds.copy(box);
        }
        projectBounds.getCenter(projectCenter);
        const sz = projectBounds.getSize(_vec3A);
        projectRadius = Math.max(0.42, sz.length() * 0.5);
        updateCameraLimits();
        clampCameraToProjectBounds();
      };
      updateCameraLimits();

      let explodedCurrent = propsRef.current.explodedAmount;
      let explodedTarget = propsRef.current.explodedAmount;
      let openCurrent = propsRef.current.openAmount;
      let openTarget = propsRef.current.openAmount;
      const partBaseQuat = new Map<string, THREE.Quaternion>();
      const partOpenMeta = new Map<
        string,
        | { kind: 'door'; axis: 'x' | 'y'; localPivot: THREE.Vector3; maxAngleRad: number; throwZ?: number }
        | { kind: 'drawer'; slideDistM: number }
        | { kind: 'sliding'; slideDistM: number }
      >();

      function afterDraw(cb: () => void) {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (typeof gl.fenceSync === 'function') {
          const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
          const poll = () => {
            if (disposed) {
              if (sync) gl.deleteSync(sync);
              return;
            }
            const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
            if (state === gl.UNSIGNALED) {
              frameId = window.setTimeout(poll, 5);
            } else {
              if (sync) gl.deleteSync(sync);
              frameId = window.setTimeout(cb, 80);
            }
          };
          frameId = window.setTimeout(poll, 5);
        } else {
          frameId = window.setTimeout(cb, 80);
        }
      }

      function applyPartAnimations() {
        const expAmt = explodedCurrent;
        const opnAmt = openCurrent;
        partNodes.forEach((node, id) => {
          const base = partBasePos.get(id);
          const baseQ = partBaseQuat.get(id);
          const dir = partExplodeDir.get(id);
          if (!base || !baseQ || !dir) return;
          // Do not override actively dragged gizmo object (or any member of an actively dragged cabinet/group)
          if (
            runtimeRef.current?.isDraggingGizmo &&
            (transform.object === node || activeGizmoMemberIds.has(id))
          ) {
            return;
          }
          _vec3A.copy(base).addScaledVector(dir, expAmt * 0.28);
          const meta = partOpenMeta.get(id);
          if (meta && opnAmt > 0.0005) {
            if (meta.kind === 'door') {
              const angle = meta.maxAngleRad * opnAmt;
              const localAxis = meta.axis === 'x' ? _vec3B.set(1, 0, 0) : _vec3B.copy(_upVec);
              const worldAxis = localAxis.applyQuaternion(baseQ).normalize();
              _quatA.setFromAxisAngle(worldAxis, angle);
              const worldPivot = _vec3C.copy(meta.localPivot).applyQuaternion(baseQ).add(_vec3A);
              node.position.copy(_vec3A).sub(worldPivot).applyQuaternion(_quatA).add(worldPivot);
              if (meta.throwZ) {
                const throwAmt = meta.throwZ * Math.sin(Math.min(Math.PI * 0.5, Math.abs(angle)));
                _vec3B.set(0, 0, 1).applyQuaternion(baseQ).normalize();
                node.position.addScaledVector(_vec3B, throwAmt);
              }
              node.quaternion.copy(_quatA).multiply(baseQ);
              return;
            } else if (meta.kind === 'sliding') {
              const slideAxis = _vec3B.set(1, 0, 0).applyQuaternion(baseQ).normalize();
              node.position.copy(_vec3A).addScaledVector(slideAxis, meta.slideDistM * opnAmt);
              node.quaternion.copy(baseQ);
              return;
            } else {
              const slideAxis = _vec3B.set(0, 0, 1).applyQuaternion(baseQ).normalize();
              node.position.copy(_vec3A).addScaledVector(slideAxis, meta.slideDistM * opnAmt);
              node.quaternion.copy(baseQ);
              return;
            }
          }
          node.position.copy(_vec3A);
          node.quaternion.copy(baseQ);
        });
        runtimeRef.current?.hardwareRuntime?.update(opnAmt, expAmt, partNodes);
      }

      const renderCurrentFrame = () => {
        const curProps = propsRef.current;
        const useComposer = Boolean(composer && !isSoftwareGl);
        if (useComposer && composer && renderPass && gtaoPass && bloomPass) {
          renderPass.camera = camera;
          gtaoPass.camera = camera;
          // GTAO shines in solid perspective view; disable cleanly in X-ray, orthographic, or active stencil section cut
          gtaoPass.enabled =
            !curProps.xrayMode &&
            currentProjection === 'perspective' &&
            !curProps.sectionPlane?.enabled;
          bloomPass.enabled = Boolean(curProps.ledUnderCabinet || curProps.presentationMode);
          composer.render();
        } else {
          renderer.render(scene, camera);
        }
      };

      function requestRender() {
        if (disposed) return;
        if (renderBusy) {
          renderDirty = true;
          return;
        }
        renderBusy = true;
        frameId = requestAnimationFrame(() => {
          if (disposed) return;
          renderDirty = false;
          const now = performance.now();
          const dt = Math.min(0.05, (now - lastFrameTime) / 1000);
          lastFrameTime = now;

          let needsMoreFrames = false;

          // Smooth spherical camera orbit damping (glides cleanly around model, never clips through center!)
          if (camAnimActive) {
            const lambda = 11;
            camCurLook.x = THREE.MathUtils.damp(camCurLook.x, camTargetLook.x, lambda, dt);
            camCurLook.y = THREE.MathUtils.damp(camCurLook.y, camTargetLook.y, lambda, dt);
            camCurLook.z = THREE.MathUtils.damp(camCurLook.z, camTargetLook.z, lambda, dt);
            camCurRadius = THREE.MathUtils.damp(camCurRadius, camTargetRadius, lambda, dt);
            camCurPhi = THREE.MathUtils.damp(camCurPhi, camTargetPhi, lambda, dt);
            camCurTheta = THREE.MathUtils.damp(camCurTheta, camTargetTheta, lambda, dt);

            let orthoDone = true;
            if (currentProjection === 'orthographic' && camHasOrthoTarget) {
              camCurOrthoHalfH = THREE.MathUtils.damp(camCurOrthoHalfH, camTargetOrthoHalfH, lambda, dt);
              const w = container?.clientWidth || 1;
              const h = container?.clientHeight || 1;
              const aspect = w / Math.max(1, h);
              orthoCamera.left = -camCurOrthoHalfH * aspect;
              orthoCamera.right = camCurOrthoHalfH * aspect;
              orthoCamera.top = camCurOrthoHalfH;
              orthoCamera.bottom = -camCurOrthoHalfH;
              orthoCamera.zoom = 1;
              orthoCamera.updateProjectionMatrix();
              orthoDone = Math.abs(camCurOrthoHalfH - camTargetOrthoHalfH) < 0.004;
            }

            const arrived =
              camCurLook.distanceToSquared(camTargetLook) < 0.0001 &&
              Math.abs(camCurRadius - camTargetRadius) < 0.003 &&
              Math.abs(camCurPhi - camTargetPhi) < 0.002 &&
              Math.abs(camCurTheta - camTargetTheta) < 0.002 &&
              orthoDone;

            if (arrived) {
              camCurLook.copy(camTargetLook);
              camCurRadius = camTargetRadius;
              camCurPhi = camTargetPhi;
              camCurTheta = camTargetTheta;
              if (currentProjection === 'orthographic' && camHasOrthoTarget) {
                const w = container?.clientWidth || 1;
                const h = container?.clientHeight || 1;
                const aspect = w / Math.max(1, h);
                orthoCamera.left = -camTargetOrthoHalfH * aspect;
                orthoCamera.right = camTargetOrthoHalfH * aspect;
                orthoCamera.top = camTargetOrthoHalfH;
                orthoCamera.bottom = -camTargetOrthoHalfH;
                orthoCamera.zoom = 1;
                orthoCamera.updateProjectionMatrix();
                updateCameraLimits();
              }
              camAnimActive = false;
              camHasOrthoTarget = false;
            } else {
              needsMoreFrames = true;
            }

            _camSpherical.set(
              THREE.MathUtils.clamp(camCurRadius, orbit.minDistance, orbit.maxDistance),
              THREE.MathUtils.clamp(camCurPhi, orbit.minPolarAngle, orbit.maxPolarAngle),
              camCurTheta
            );
            _camOffset.setFromSpherical(_camSpherical);
            orbit.target.copy(camCurLook);
            camera.position.copy(camCurLook).add(_camOffset);
            camera.lookAt(orbit.target);
            camera.updateMatrixWorld();

            if (!camAnimActive) {
              // Absorb final spherical pose cleanly into OrbitControls with zero residual damping drift
              const prevDamp = orbit.enableDamping;
              orbit.enableDamping = false;
              orbit.update();
              orbit.enableDamping = prevDamp;
              clampCameraToProjectBounds();
            }
          }

          // Smooth exploded-view & open-doors/drawers damping
          let animChanged = false;
          if (Math.abs(explodedCurrent - explodedTarget) > 0.001) {
            explodedCurrent = isSoftwareGl
              ? explodedTarget
              : THREE.MathUtils.damp(explodedCurrent, explodedTarget, 10, dt);
            animChanged = true;
            if (Math.abs(explodedCurrent - explodedTarget) > 0.001) {
              needsMoreFrames = true;
            }
          }
          if (Math.abs(openCurrent - openTarget) > 0.001) {
            openCurrent = isSoftwareGl
              ? openTarget
              : THREE.MathUtils.damp(openCurrent, openTarget, 9, dt);
            animChanged = true;
            if (Math.abs(openCurrent - openTarget) > 0.001) {
              needsMoreFrames = true;
            }
          }
          if (animChanged) {
            applyPartAnimations();
          }

          if (!camAnimActive) {
            const orbitMoved = orbit.update();
            clampCameraToProjectBounds();
            if ((orbitMoved && orbit.enableDamping) || orbit.autoRotate) {
              needsMoreFrames = true;
            }
          }

          renderCurrentFrame();
          syncMeasureOverlay();

          const done = () => {
            renderBusy = false;
            if (renderDirty || needsMoreFrames) {
              requestRender();
            }
          };

          if (isSoftwareGl) afterDraw(done);
          else done();
        });
      }

      const startCameraTransition = (
        pos: THREE.Vector3,
        target: THREE.Vector3,
        orthoHalfH?: number
      ) => {
        // Compute current spherical state if starting a fresh transition
        if (!camAnimActive) {
          camCurLook.copy(orbit.target);
          _camOffset.subVectors(camera.position, orbit.target);
          if (_camOffset.lengthSq() < 1e-6) _camOffset.set(0.66, 0.42, 0.74);
          _camSpherical.setFromVector3(_camOffset);
          camCurRadius = _camSpherical.radius;
          camCurPhi = _camSpherical.phi;
          camCurTheta = _camSpherical.theta;
          camCurOrthoHalfH =
            ((orthoCamera.top - orthoCamera.bottom) * 0.5) / Math.max(0.1, orthoCamera.zoom);
        }

        // Compute target spherical state with shortest-path azimuth wrapping
        camTargetLook.copy(target);
        _camOffset.subVectors(pos, target);
        if (_camOffset.lengthSq() < 1e-6) _camOffset.set(0.66, 0.42, 0.74);
        _camSpherical.setFromVector3(_camOffset);
        camTargetRadius = THREE.MathUtils.clamp(
          _camSpherical.radius,
          orbit.minDistance,
          orbit.maxDistance
        );
        camTargetPhi = THREE.MathUtils.clamp(
          _camSpherical.phi,
          orbit.minPolarAngle,
          orbit.maxPolarAngle
        );

        let dTheta = _camSpherical.theta - camCurTheta;
        while (dTheta > Math.PI) dTheta -= Math.PI * 2;
        while (dTheta < -Math.PI) dTheta += Math.PI * 2;
        camTargetTheta = camCurTheta + dTheta;

        camHasOrthoTarget =
          currentProjection === 'orthographic' && typeof orthoHalfH === 'number' && orthoHalfH > 0.1;
        if (camHasOrthoTarget && orthoHalfH) {
          camTargetOrthoHalfH = orthoHalfH;
        }

        if (isSoftwareGl) {
          _camSpherical.set(camTargetRadius, camTargetPhi, camTargetTheta);
          _camOffset.setFromSpherical(_camSpherical);
          orbit.target.copy(camTargetLook);
          camera.position.copy(camTargetLook).add(_camOffset);
          if (camHasOrthoTarget && orthoHalfH) {
            const w = container.clientWidth || 1;
            const h = container.clientHeight || 1;
            const aspect = w / Math.max(1, h);
            orthoCamera.left = -orthoHalfH * aspect;
            orthoCamera.right = orthoHalfH * aspect;
            orthoCamera.top = orthoHalfH;
            orthoCamera.bottom = -orthoHalfH;
            orthoCamera.zoom = 1;
            orthoCamera.updateProjectionMatrix();
            updateCameraLimits();
          }
          camAnimActive = false;
          camHasOrthoTarget = false;
          orbit.update();
          clampCameraToProjectBounds();
          requestRender();
        } else {
          camAnimActive = true;
          requestRender();
        }
      };

      const orbitByAngles = (deltaAzimuthDeg: number, deltaPolarDeg: number) => {
        if (!camAnimActive) {
          camCurLook.copy(orbit.target);
          camTargetLook.copy(orbit.target);
          _camOffset.subVectors(camera.position, orbit.target);
          if (_camOffset.lengthSq() < 1e-6) _camOffset.set(0.66, 0.42, 0.74);
          _camSpherical.setFromVector3(_camOffset);
          camCurRadius = THREE.MathUtils.clamp(_camSpherical.radius, orbit.minDistance, orbit.maxDistance);
          camTargetRadius = camCurRadius;
          camCurPhi = THREE.MathUtils.clamp(_camSpherical.phi, orbit.minPolarAngle, orbit.maxPolarAngle);
          camTargetPhi = camCurPhi;
          camCurTheta = _camSpherical.theta;
          camTargetTheta = camCurTheta;
          camHasOrthoTarget = false;
        }

        camTargetTheta += THREE.MathUtils.degToRad(deltaAzimuthDeg);
        camTargetPhi = THREE.MathUtils.clamp(
          camTargetPhi + THREE.MathUtils.degToRad(deltaPolarDeg),
          orbit.minPolarAngle + 0.02,
          orbit.maxPolarAngle - 0.02
        );
        camTargetRadius = THREE.MathUtils.clamp(camTargetRadius, orbit.minDistance, orbit.maxDistance);

        if (isSoftwareGl) {
          _camSpherical.set(camTargetRadius, camTargetPhi, camTargetTheta);
          _camOffset.setFromSpherical(_camSpherical);
          orbit.target.copy(camTargetLook);
          camera.position.copy(camTargetLook).add(_camOffset);
          camera.lookAt(orbit.target);
          camAnimActive = false;
          orbit.update();
          clampCameraToProjectBounds();
          requestRender();
        } else {
          camAnimActive = true;
          requestRender();
        }
      };

      const zoomByFactor = (factor: number) => {
        if (currentProjection === 'orthographic') {
          const nextZoom = THREE.MathUtils.clamp(
            orthoCamera.zoom / Math.max(0.2, factor),
            orbit.minZoom,
            orbit.maxZoom
          );
          orthoCamera.zoom = nextZoom;
          orthoCamera.updateProjectionMatrix();
          clampCameraToProjectBounds();
          requestRender();
          return;
        }
        const baseLook = camAnimActive ? camTargetLook.clone() : orbit.target.clone();
        let baseRadius: number;
        let basePhi: number;
        let baseTheta: number;
        if (camAnimActive) {
          baseRadius = camTargetRadius;
          basePhi = camTargetPhi;
          baseTheta = camTargetTheta;
        } else {
          _camOffset.subVectors(camera.position, orbit.target);
          if (_camOffset.lengthSq() < 1e-6) _camOffset.set(0.66, 0.42, 0.74);
          _camSpherical.setFromVector3(_camOffset);
          baseRadius = _camSpherical.radius;
          basePhi = _camSpherical.phi;
          baseTheta = _camSpherical.theta;
        }
        const nextRadius = THREE.MathUtils.clamp(
          baseRadius * factor,
          orbit.minDistance,
          orbit.maxDistance
        );
        _camSpherical.set(nextRadius, basePhi, baseTheta);
        const nextPos = baseLook.clone().add(_camOffset.setFromSpherical(_camSpherical));
        startCameraTransition(nextPos, baseLook);
      };

      const setProjection = (mode: 'perspective' | 'orthographic') => {
        if (mode === currentProjection) return;
        const w = container.clientWidth || 1;
        const h = container.clientHeight || 1;
        const aspect = w / h;
        const target = orbit.target.clone();

        if (mode === 'orthographic') {
          const dist = Math.max(0.5, perspCamera.position.distanceTo(target));
          const halfH = Math.max(
            0.35,
            dist * Math.tan(THREE.MathUtils.degToRad(perspCamera.fov * 0.5))
          );
          orthoCamera.left = -halfH * aspect;
          orthoCamera.right = halfH * aspect;
          orthoCamera.top = halfH;
          orthoCamera.bottom = -halfH;
          orthoCamera.zoom = 1;
          orthoCamera.position.copy(perspCamera.position);
          orthoCamera.quaternion.copy(perspCamera.quaternion);
          orthoCamera.updateProjectionMatrix();
          camera = orthoCamera;
        } else {
          const effHalfH = (orthoCamera.top - orthoCamera.bottom) / (2 * Math.max(0.1, orthoCamera.zoom));
          const dist = Math.max(
            0.6,
            Math.min(11.5, effHalfH / Math.tan(THREE.MathUtils.degToRad(perspCamera.fov * 0.5)))
          );
          const dir = orthoCamera.position.clone().sub(target);
          if (dir.lengthSq() < 1e-4) dir.set(0.68, 0.42, 0.74);
          dir.normalize();
          perspCamera.aspect = aspect;
          perspCamera.position.copy(target).addScaledVector(dir, dist);
          perspCamera.lookAt(target);
          perspCamera.updateProjectionMatrix();
          camera = perspCamera;
        }

        currentProjection = mode;
        camAnimActive = false;
        camHasOrthoTarget = false;
        (orbit as unknown as { object: THREE.Camera }).object = camera;
        transform.camera = camera;
        if (renderPass) renderPass.camera = camera;
        if (gtaoPass) gtaoPass.camera = camera;
        if (runtimeRef.current) {
          runtimeRef.current.camera = camera;
        }
        updateCameraLimits();
        orbit.update();
        clampCameraToProjectBounds();
        requestRender();
      };

      const setExplodedTarget = (v: number) => {
        explodedTarget = v;
        if (isSoftwareGl) {
          explodedCurrent = v;
          applyPartAnimations();
        }
        requestRender();
      };

      const setOpenTarget = (v: number) => {
        openTarget = v;
        if (isSoftwareGl) {
          openCurrent = v;
          applyPartAnimations();
        }
        requestRender();
      };

      let pendingMeasureStartMm: [number, number, number] | null = null;
      let pendingMeasureHoverMm: [number, number, number] | null = null;
      let pendingMeasureSnapLabel: string | null = null;
      const _projVec = new THREE.Vector3();

      const projectMmToScreen = (ptMm: [number, number, number]) => {
        const w = container.clientWidth || 1;
        const h = container.clientHeight || 1;
        _projVec.set(ptMm[0] * MM_TO_M, ptMm[1] * MM_TO_M, ptMm[2] * MM_TO_M);
        _projVec.project(camera);
        if (_projVec.z > 1 || _projVec.z < -1) return null;
        return {
          x: (_projVec.x * 0.5 + 0.5) * w,
          y: (-_projVec.y * 0.5 + 0.5) * h,
        };
      };

      const appendMeasureBadge = (
        layer: HTMLDivElement,
        x: number,
        y: number,
        mainText: string,
        subText: string | null,
        isLive: boolean
      ) => {
        const w = container.clientWidth || 1;
        const h = container.clientHeight || 1;
        const clampedX = Math.min(Math.max(82, x), Math.max(82, w - 82));
        const clampedY = Math.min(Math.max(28, y), Math.max(28, h - 108));

        const el = document.createElement('div');
        el.style.position = 'absolute';
        el.style.left = `${clampedX}px`;
        el.style.top = `${clampedY}px`;
        el.style.transform = 'translate(-50%, -100%) translateY(-10px)';
        el.style.pointerEvents = 'none';
        el.className = isLive
          ? 'rounded-xl border-2 border-amber-400 bg-[#0B0D14]/95 px-2.5 py-1.5 text-center shadow-[0_8px_28px_rgba(0,0,0,0.65)] backdrop-blur-md'
          : 'rounded-xl border border-sky-400/90 bg-[#090D18]/92 px-2.5 py-1 text-center shadow-[0_6px_22px_rgba(0,0,0,0.58)] backdrop-blur-md';

        const main = document.createElement('div');
        main.className = isLive
          ? 'text-[14px] font-bold leading-tight text-amber-200 font-mono-num whitespace-nowrap'
          : 'text-[13px] font-bold leading-tight text-white font-mono-num whitespace-nowrap';
        main.textContent = mainText;
        el.appendChild(main);

        if (subText) {
          const sub = document.createElement('div');
          sub.className = isLive
            ? 'mt-0.5 text-[10px] font-semibold leading-tight text-amber-300/90 font-mono-num whitespace-nowrap'
            : 'mt-0.5 text-[10px] font-medium leading-tight text-sky-300 font-mono-num whitespace-nowrap';
          sub.textContent = subText;
          el.appendChild(sub);
        }

        layer.appendChild(el);
      };

      const syncMeasureOverlay = () => {
        const layer = measureOverlayRef.current;
        if (!layer) return;
        layer.replaceChildren();

        const segs = propsRef.current.measurements;
        for (const seg of segs) {
          const dx = Math.abs(Math.round(seg.endMm[0] - seg.startMm[0]));
          const dy = Math.abs(Math.round(seg.endMm[1] - seg.startMm[1]));
          const dz = Math.abs(Math.round(seg.endMm[2] - seg.startMm[2]));
          const total = Math.round(
            Math.hypot(
              seg.endMm[0] - seg.startMm[0],
              seg.endMm[1] - seg.startMm[1],
              seg.endMm[2] - seg.startMm[2]
            )
          );
          if (total <= 0) continue;
          const midMm: [number, number, number] = [
            (seg.startMm[0] + seg.endMm[0]) / 2,
            (seg.startMm[1] + seg.endMm[1]) / 2,
            (seg.startMm[2] + seg.endMm[2]) / 2,
          ];
          const scr = projectMmToScreen(midMm);
          if (!scr) continue;
          const cmStr = `${(total / 10).toFixed(1).replace('.', ',')} cm`;
          const axisParts: string[] = [];
          if (dx > 0) axisParts.push(`X:${dx}`);
          if (dy > 0) axisParts.push(`Y:${dy}`);
          if (dz > 0) axisParts.push(`Z:${dz}`);
          const sub =
            axisParts.length > 1 ? `${cmStr} · ${axisParts.join(' ')}` : cmStr;
          appendMeasureBadge(layer, scr.x, scr.y, formatMeasureDistanceMm(total), sub, false);
        }

        if (propsRef.current.tool === 'measure') {
          if (pendingMeasureStartMm) {
            const p1Scr = projectMmToScreen(pendingMeasureStartMm);
            if (p1Scr) {
              const tag = document.createElement('div');
              tag.style.position = 'absolute';
              tag.style.left = `${p1Scr.x}px`;
              tag.style.top = `${p1Scr.y}px`;
              tag.style.transform = 'translate(-50%, -140%)';
              tag.className =
                'rounded-md border border-amber-400 bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-zinc-950 font-mono-num shadow-lg';
              tag.textContent = 'P1';
              layer.appendChild(tag);
            }
          }

          if (pendingMeasureStartMm && pendingMeasureHoverMm) {
            const dx = Math.abs(Math.round(pendingMeasureHoverMm[0] - pendingMeasureStartMm[0]));
            const dy = Math.abs(Math.round(pendingMeasureHoverMm[1] - pendingMeasureStartMm[1]));
            const dz = Math.abs(Math.round(pendingMeasureHoverMm[2] - pendingMeasureStartMm[2]));
            const total = Math.round(
              Math.hypot(
                pendingMeasureHoverMm[0] - pendingMeasureStartMm[0],
                pendingMeasureHoverMm[1] - pendingMeasureStartMm[1],
                pendingMeasureHoverMm[2] - pendingMeasureStartMm[2]
              )
            );
            const midMm: [number, number, number] = [
              (pendingMeasureStartMm[0] + pendingMeasureHoverMm[0]) / 2,
              (pendingMeasureStartMm[1] + pendingMeasureHoverMm[1]) / 2,
              (pendingMeasureStartMm[2] + pendingMeasureHoverMm[2]) / 2,
            ];
            const scr = projectMmToScreen(midMm);
            if (scr && total > 0) {
              const cmStr = `${(total / 10).toFixed(1).replace('.', ',')} cm`;
              const snapTag = pendingMeasureSnapLabel ? `${pendingMeasureSnapLabel} · ` : '';
              const sub = `${snapTag}${cmStr} · ΔX ${dx} · ΔY ${dy} · ΔZ ${dz}`;
              appendMeasureBadge(layer, scr.x, scr.y, formatMeasureDistanceMm(total), sub, true);
            }
          } else if (!pendingMeasureStartMm && pendingMeasureHoverMm) {
            const scr = projectMmToScreen(pendingMeasureHoverMm);
            if (scr) {
              const [hx, hy, hz] = pendingMeasureHoverMm;
              const snapTitle = pendingMeasureSnapLabel
                ? `P1 · ${pendingMeasureSnapLabel}`
                : 'Kliknij punkt 1';
              appendMeasureBadge(
                layer,
                scr.x,
                scr.y,
                snapTitle,
                `X:${Math.round(hx)} · Y:${Math.round(hy)} · Z:${Math.round(hz)} mm`,
                true
              );
            }
          }
        }

        // Architectural Blueprint Dimension Callouts ("Linie wymiarowe jak na kartce")
        // Always crisp fixed-pixel typography at any zoom level with automatic 2D anti-overlap de-collision
        const rt = runtimeRef.current;
        if (!rt) return;
        const activeLabels: BlueprintDimLabel[] =
          rt.liveBlueprintLabels.length > 0
            ? rt.liveBlueprintLabels
            : propsRef.current.showDimensions &&
                !propsRef.current.presentationMode &&
                propsRef.current.explodedAmount < 0.01
              ? rt.staticBlueprintLabels
              : [];

        if (activeLabels.length === 0) return;

        const w = container.clientWidth || 1;
        const h = container.clientHeight || 1;
        const placed: Array<{ x: number; y: number; halfW: number; halfH: number }> = [];

        for (const item of activeLabels) {
          const scr = projectMmToScreen(item.posMm);
          if (!scr) continue;
          if (scr.x < -40 || scr.x > w + 40 || scr.y < -30 || scr.y > h + 30) continue;

          const estHalfW = Math.max(40, item.text.length * 4.4 + (item.clickableGuide ? 14 : 8));
          const estHalfH = item.subText ? 20 : 14;
          let cx = Math.min(Math.max(estHalfW + 8, scr.x), Math.max(estHalfW + 8, w - estHalfW - 8));
          let cy = Math.min(Math.max(estHalfH + 10, scr.y), Math.max(estHalfH + 10, h - 98));

          // De-collide vertically so two blueprint labels NEVER stack into an unreadable smudge
          for (let attempt = 0; attempt < 6; attempt++) {
            const clash = placed.find(
              (p) =>
                Math.abs(p.x - cx) < p.halfW + estHalfW + 6 &&
                Math.abs(p.y - cy) < p.halfH + estHalfH + 5
            );
            if (!clash) break;
            const shiftDir = attempt % 2 === 0 ? -1 : 1;
            const mult = Math.floor(attempt / 2) + 1;
            cy = Math.min(
              Math.max(estHalfH + 10, scr.y + shiftDir * mult * (estHalfH * 2 + 8)),
              Math.max(estHalfH + 10, h - 98)
            );
          }
          placed.push({ x: cx, y: cy, halfW: estHalfW, halfH: estHalfH });

          const isClickable = Boolean(
            item.clickableGuide &&
              propsRef.current.onSetClearanceDistance &&
              rt.liveBlueprintLabels.length === 0
          );

          const el = document.createElement(isClickable ? 'button' : 'div');
          if (isClickable) {
            (el as HTMLButtonElement).type = 'button';
          }
          el.style.position = 'absolute';
          el.style.left = `${cx}px`;
          el.style.top = `${cy}px`;
          el.style.transform = 'translate(-50%, -50%)';
          el.style.pointerEvents = isClickable ? 'auto' : 'none';

          const variantClass =
            item.variant === 'snap'
              ? 'border-[1.5px] border-emerald-600 bg-emerald-50/96 text-emerald-900 shadow-[0_3px_12px_rgba(5,150,105,0.28)]'
              : item.variant === 'elev'
                ? 'border-[1.5px] border-amber-500 bg-amber-50/96 text-amber-950 shadow-[0_3px_10px_rgba(0,0,0,0.16)]'
                : item.variant === 'gap'
                  ? `border-[1.5px] border-sky-600 bg-white/96 text-slate-900 shadow-[0_3px_12px_rgba(2,132,199,0.22)] ${
                      isClickable ? 'hover:bg-sky-50 hover:border-sky-500 cursor-pointer transition-colors' : ''
                    }`
                  : 'border border-slate-500/80 bg-white/94 text-slate-900 shadow-[0_2px_8px_rgba(15,23,42,0.16)]';

          el.className = `rounded-md px-2 py-0.5 text-center leading-tight select-none ${variantClass}`;

          const row = document.createElement('div');
          row.className = 'flex items-center justify-center gap-1 whitespace-nowrap font-mono-num text-[13px] font-bold tracking-tight';
          const textSpan = document.createElement('span');
          textSpan.textContent = item.text;
          row.appendChild(textSpan);

          if (isClickable) {
            const editIcon = document.createElement('span');
            editIcon.className = 'text-[11px] font-semibold text-sky-600';
            editIcon.textContent = '✎';
            row.appendChild(editIcon);
            const clickMeta = item.clickableGuide!;
            el.addEventListener('pointerdown', (ev) => ev.stopPropagation());
            el.addEventListener('click', (ev) => {
              ev.stopPropagation();
              setActiveClearanceEdit({
                x: cx,
                y: cy,
                partId: clickMeta.partId,
                guide: clickMeta.guide,
                value: String(clickMeta.guide.distanceMm),
              });
            });
          }

          el.appendChild(row);

          if (item.subText) {
            const sub = document.createElement('div');
            sub.className = 'text-[10px] font-semibold text-slate-500 font-mono-num whitespace-nowrap';
            sub.textContent = item.subText;
            el.appendChild(sub);
          }

          layer.appendChild(el);
        }
      };

      const pickMeasureSnap = (clientX: number, clientY: number): MeasureSnapPick | null => {
        updateNdc(clientX, clientY);
        raycaster.setFromCamera(_pointerNdc, camera);
        const rect = renderer.domElement.getBoundingClientRect();
        const pointerLocal = { x: clientX - rect.left, y: clientY - rect.top };

        const partMeshes: THREE.Object3D[] = [];
        partNodes.forEach((g) => {
          const m = g.getObjectByName('main_mesh');
          if (m) partMeshes.push(m);
        });
        const partHits = raycaster.intersectObjects(partMeshes, false);
        if (partHits.length > 0) {
          const hit0 = partHits[0];
          const { partId } = resolveHitIds(hit0.object);
          const hitPart = propsRef.current.parts.find((p) => p.id === partId);
          const hitNode = partId ? partNodes.get(partId) : undefined;
          let worldNormal: THREE.Vector3 | null = null;
          if (hit0.face) {
            _mat3A.getNormalMatrix(hit0.object.matrixWorld);
            worldNormal = hit0.face.normal.clone().applyMatrix3(_mat3A).normalize();
          }
          const snapped = snapWorldPointToPartOsnap(
            hit0.point,
            worldNormal,
            hitPart,
            hitNode,
            propsRef.current.snapMm,
            pendingMeasureStartMm,
            projectMmToScreen,
            pointerLocal
          );
          return {
            ...snapped,
            worldNormal: worldNormal
              ? [
                  Number(worldNormal.x.toFixed(3)),
                  Number(worldNormal.y.toFixed(3)),
                  Number(worldNormal.z.toFixed(3)),
                ]
              : undefined,
            hitPartId: partId ?? undefined,
          };
        }

        // Raycast room walls/floor/obstacles when present so users can measure room niches & walls accurately
        const roomMeshes: THREE.Object3D[] = [];
        roomRoot.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh && obj.visible) {
            roomMeshes.push(obj);
          }
        });
        if (roomMeshes.length > 0) {
          const roomHits = raycaster.intersectObjects(roomMeshes, false);
          if (roomHits.length > 0) {
            const hitPt = roomHits[0].point;
            let roomNormal: [number, number, number] = [0, 0, 1];
            if (roomHits[0].face) {
              _mat3A.getNormalMatrix(roomHits[0].object.matrixWorld);
              const wn = roomHits[0].face.normal.clone().applyMatrix3(_mat3A).normalize();
              roomNormal = [
                Number(wn.x.toFixed(3)),
                Number(wn.y.toFixed(3)),
                Number(wn.z.toFixed(3)),
              ];
            }
            const room = propsRef.current.room;
            const rawX = hitPt.x * M_TO_MM;
            const rawY = hitPt.y * M_TO_MM;
            const rawZ = hitPt.z * M_TO_MM;
            const step = propsRef.current.snapMm > 0 ? propsRef.current.snapMm : 1;
            const snapRoomVal = (val: number, targets: number[]) => {
              for (const t of targets) {
                if (Math.abs(val - t) <= 28) return Math.round(t);
              }
              return Math.round(val / step) * step;
            };
            const halfW = room ? room.widthMm / 2 : 0;
            const halfD = room ? room.depthMm / 2 : 0;
            const roomH = room ? room.heightMm : 0;
            return {
              pointMm: [
                room ? snapRoomVal(rawX, [-halfW, 0, halfW]) : Math.round(rawX / step) * step,
                room
                  ? Math.max(0, snapRoomVal(rawY, [0, roomH]))
                  : Math.max(0, Math.round(rawY / step) * step),
                room ? snapRoomVal(rawZ, [-halfD, 0, halfD]) : Math.round(rawZ / step) * step,
              ],
              kind: 'surface',
              label: 'Ściana pokoju',
              colorHex: '#38BDF8',
              worldNormal: roomNormal,
            };
          }
        }

        if (raycaster.ray.intersectPlane(_floorPlane, _dragHit)) {
          const snapped = snapWorldPointToPartOsnap(
            _dragHit,
            null,
            undefined,
            undefined,
            propsRef.current.snapMm,
            pendingMeasureStartMm,
            projectMmToScreen,
            pointerLocal
          );
          return {
            ...snapped,
            worldNormal: [0, 1, 0],
          };
        }
        return null;
      };

      const clearPendingMeasure = () => {
        pendingMeasureStartMm = null;
        pendingMeasureHoverMm = null;
        pendingMeasureSnapLabel = null;
        disposeObjectTree(measureLiveRoot);
        measureLiveRoot.clear();
        requestRender();
      };

      runtimeRef.current = {
        renderer,
        scene,
        camera,
        orbit,
        transform,
        groupPivotProxy,
        activeGizmoMemberIds,
        materials,
        partsRoot,
        roomRoot,
        guidesRoot,
        jointZonesRoot,
        ledRoot,
        resizeHandlesRoot,
        measureRoot,
        measureLiveRoot,
        p2pLiveRoot,
        regionLiveRoot,
        sectionFrameRoot,
        autoConstructorRoot,
        liveDragGuidesRoot,
        staticBlueprintLabels: [],
        liveBlueprintLabels: [],
        clipPlane,
        partNodes,
        partBasePos,
        partBaseQuat,
        partExplodeDir,
        partOpenMeta,
        hardwareRuntime: null,
        screwPreview,
        screwPreviewRingMat: ringMat,
        screwPreviewPinMat: pinMat,
        keyLight,
        hemiLight,
        rimLight,
        softboxLights,
        contactShadow,
        contactShadowMat,
        gridHelper,
        cycloramaMat,
        sectionHatchTex,
        envTextures,
        composer,
        renderPass,
        gtaoPass,
        bloomPass,
        outputPass,
        renderCurrentFrame,
        isSoftwareGl,
        clearPendingMeasure,
        requestRender,
        startCameraTransition,
        orbitByAngles,
        zoomByFactor,
        setProjection,
        updateProjectCameraBounds,
        getFitDistanceForBox,
        setExplodedTarget,
        setOpenTarget,
        applyPartAnimations,
        isDraggingGizmo: false,
      };

      // Cancel camera animation when user manually interacts
      orbit.addEventListener('start', () => {
        camAnimActive = false;
        camHasOrthoTarget = false;
      });
      orbit.addEventListener('change', () => {
        if (!camAnimActive) {
          clampCameraToProjectBounds();
        }
        requestRender();
      });

      // Gizmo dragging integration with 2-Pass Anti-Collision Magnetic Face-to-Face Snapping
      let applyingMagneticSnap = false;

      const computeCombinedWorldBox = (
        parts: FurniturePart[],
        posOverrides?: Map<string, [number, number, number]>
      ): WorldBox | null => {
        let minX = Infinity,
          maxX = -Infinity,
          minY = Infinity,
          maxY = -Infinity,
          minZ = Infinity,
          maxZ = -Infinity;
        for (const p of parts) {
          const override = posOverrides?.get(p.id);
          const b = override ? getPartWorldBox(p, override) : getPartWorldBox(p);
          if (b.minX < minX) minX = b.minX;
          if (b.maxX > maxX) maxX = b.maxX;
          if (b.minY < minY) minY = b.minY;
          if (b.maxY > maxY) maxY = b.maxY;
          if (b.minZ < minZ) minZ = b.minZ;
          if (b.maxZ > maxZ) maxZ = b.maxZ;
        }
        if (!Number.isFinite(minX)) return null;
        return { minX, maxX, minY, maxY, minZ, maxZ };
      };

      const shiftBoxMm = (b: WorldBox, dx: number, dy: number, dz: number): WorldBox => ({
        minX: b.minX + dx,
        maxX: b.maxX + dx,
        minY: b.minY + dy,
        maxY: b.maxY + dy,
        minZ: b.minZ + dz,
        maxZ: b.maxZ + dz,
      });

      const computeSnappedTransformPos = (
        partId: string,
        rawPosMm: [number, number, number]
      ): { pos: [number, number, number]; contactSeams: SnapContactSeam[] } => {
        const snap = propsRef.current.snapMm;
        const roundSnap = (valMm: number) =>
          snap > 0 ? Math.round(valMm / snap) * snap : Math.round(valMm);

        if (propsRef.current.magneticSnap) {
          const movingPart = propsRef.current.parts.find((p) => p.id === partId);
          if (movingPart) {
            const box = getPartWorldBox(movingPart, rawPosMm);
            const exclude = new Set<string>([movingPart.id]);
            if (movingPart.groupId) {
              for (const p of propsRef.current.parts) {
                if (p.groupId === movingPart.groupId) exclude.add(p.id);
              }
            }
            const gSnap = snapGroupBoxToNeighbors(box, exclude, propsRef.current.parts, 40);
            const snappedPos: [number, number, number] = [
              gSnap.snappedAxes.x
                ? Math.round((rawPosMm[0] + gSnap.deltaMm[0]) * 10) / 10
                : roundSnap(rawPosMm[0]),
              gSnap.snappedAxes.y
                ? Math.round((rawPosMm[1] + gSnap.deltaMm[1]) * 10) / 10
                : Math.max(10, roundSnap(rawPosMm[1])),
              gSnap.snappedAxes.z
                ? Math.round((rawPosMm[2] + gSnap.deltaMm[2]) * 10) / 10
                : roundSnap(rawPosMm[2]),
            ];
            return { pos: snappedPos, contactSeams: gSnap.contactSeams };
          }
        }
        return {
          pos: [
            roundSnap(rawPosMm[0]),
            Math.max(10, roundSnap(rawPosMm[1])),
            roundSnap(rawPosMm[2]),
          ],
          contactSeams: [],
        };
      };

      const clearLiveDragFeedback = () => {
        if (liveDragGuidesRoot.children.length > 0) {
          disposeObjectTree(liveDragGuidesRoot);
          liveDragGuidesRoot.clear();
        }
        if (runtimeRef.current) {
          runtimeRef.current.liveBlueprintLabels = [];
        }
        guidesRoot.visible = true;
      };

      const addLiveAlignLaser = (a: THREE.Vector3, b: THREE.Vector3) => {
        const mat = new THREE.LineDashedMaterial({
          color: 0x059669,
          dashSize: 0.05,
          gapSize: 0.025,
          transparent: true,
          opacity: 0.92,
          depthTest: false,
        });
        const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
        const line = new THREE.Line(geo, mat);
        line.computeLineDistances();
        line.renderOrder = 998;
        line.userData.disposeMaterial = true;
        liveDragGuidesRoot.add(line);
      };

      const updateLiveDragFeedback = (
        mBox: WorldBox,
        excludeIds: Set<string>,
        contactSeams: SnapContactSeam[] = []
      ) => {
        disposeObjectTree(liveDragGuidesRoot);
        liveDragGuidesRoot.clear();
        guidesRoot.visible = false;

        const labels: BlueprintDimLabel[] = [];
        if (runtimeRef.current) {
          runtimeRef.current.liveBlueprintLabels = labels;
        }

        // Always show crisp emerald 0 mm contact seams when magnet catches
        for (const seam of contactSeams) {
          addSnapSeamHighlight(liveDragGuidesRoot, labels, seam);
        }

        // Respect user's `showDimensions` ("Wymiary") toggle for drafting dimension lines
        if (!propsRef.current.showDimensions) {
          return;
        }

        const mCx = (mBox.minX + mBox.maxX) * 0.5;
        const mCz = (mBox.minZ + mBox.maxZ) * 0.5;

        // Gather neighbor boxes (individual parts + grouped structures so walls measure cleanly face-to-face)
        const neighborBoxes: WorldBox[] = [];
        const groupedOthers = new Map<string, WorldBox>();
        for (const other of propsRef.current.parts) {
          if (excludeIds.has(other.id)) continue;
          const ob = getPartWorldBox(other);
          if (other.groupId) {
            const gb = groupedOthers.get(other.groupId);
            if (!gb) {
              groupedOthers.set(other.groupId, { ...ob });
            } else {
              if (ob.minX < gb.minX) gb.minX = ob.minX;
              if (ob.maxX > gb.maxX) gb.maxX = ob.maxX;
              if (ob.minY < gb.minY) gb.minY = ob.minY;
              if (ob.maxY > gb.maxY) gb.maxY = ob.maxY;
              if (ob.minZ < gb.minZ) gb.minZ = ob.minZ;
              if (ob.maxZ > gb.maxZ) gb.maxZ = ob.maxZ;
            }
          } else {
            neighborBoxes.push(ob);
          }
        }
        groupedOthers.forEach((gb) => neighborBoxes.push(gb));

        type NeighborMeasure = {
          otherBox: WorldBox;
          gapMm: number;
          pitchMm: number;
          score: number;
        };

        let bestX: NeighborMeasure | null = null;
        let bestZ: NeighborMeasure | null = null;

        let alignLaserX: { xMm: number; minZMm: number; maxZMm: number; yMm: number } | null = null;
        let alignLaserZ: { zMm: number; minXMm: number; maxXMm: number; yMm: number } | null = null;

        for (const ob of neighborBoxes) {
          const obCx = (ob.minX + ob.maxX) * 0.5;
          const obCz = (ob.minZ + ob.maxZ) * 0.5;

          let gapX: number | null = null;
          if (mBox.minX >= ob.maxX - 1) gapX = Math.max(0, mBox.minX - ob.maxX);
          else if (ob.minX >= mBox.maxX - 1) gapX = Math.max(0, ob.minX - mBox.maxX);

          if (gapX !== null && gapX <= 12000) {
            const zOverlap = Math.min(mBox.maxZ, ob.maxZ) - Math.max(mBox.minZ, ob.minZ);
            const zPenalty = zOverlap >= -10 ? 0 : Math.abs(zOverlap) * 0.65;
            const score = gapX + zPenalty;
            if (!bestX || score < bestX.score) {
              bestX = {
                otherBox: ob,
                gapMm: Math.round(gapX),
                pitchMm: Math.round(Math.abs(mCx - obCx)),
                score,
              };
            }
          }

          let gapZ: number | null = null;
          if (mBox.minZ >= ob.maxZ - 1) gapZ = Math.max(0, mBox.minZ - ob.maxZ);
          else if (ob.minZ >= mBox.maxZ - 1) gapZ = Math.max(0, ob.minZ - mBox.maxZ);

          if (gapZ !== null && gapZ <= 12000) {
            const xOverlap = Math.min(mBox.maxX, ob.maxX) - Math.max(mBox.minX, ob.minX);
            const xPenalty = xOverlap >= -10 ? 0 : Math.abs(xOverlap) * 0.65;
            const score = gapZ + xPenalty;
            if (!bestZ || score < bestZ.score) {
              bestZ = {
                otherBox: ob,
                gapMm: Math.round(gapZ),
                pitchMm: Math.round(Math.abs(mCz - obCz)),
                score,
              };
            }
          }

          if (!alignLaserX) {
            const matchX =
              Math.abs(mCx - obCx) <= 2.5
                ? obCx
                : Math.abs(mBox.minX - ob.minX) <= 2.5
                  ? ob.minX
                  : Math.abs(mBox.maxX - ob.maxX) <= 2.5
                    ? ob.maxX
                    : null;
            if (matchX !== null && Math.abs(mCz - obCz) > 5) {
              alignLaserX = {
                xMm: matchX,
                minZMm: Math.min(mBox.minZ, ob.minZ) - 90,
                maxZMm: Math.max(mBox.maxZ, ob.maxZ) + 90,
                yMm: Math.max(10, Math.min(mBox.minY, ob.minY) + 8),
              };
            }
          }
          if (!alignLaserZ) {
            const matchZ =
              Math.abs(mCz - obCz) <= 2.5
                ? obCz
                : Math.abs(mBox.minZ - ob.minZ) <= 2.5
                  ? ob.minZ
                  : Math.abs(mBox.maxZ - ob.maxZ) <= 2.5
                    ? ob.maxZ
                    : null;
            if (matchZ !== null && Math.abs(mCx - obCx) > 5) {
              alignLaserZ = {
                zMm: matchZ,
                minXMm: Math.min(mBox.minX, ob.minX) - 90,
                maxXMm: Math.max(mBox.maxX, ob.maxX) + 90,
                yMm: Math.max(10, Math.min(mBox.minY, ob.minY) + 8),
              };
            }
          }
        }

        const guideYMm = Math.max(24, (mBox.minY + mBox.maxY) * 0.5);

        if (bestX && bestX.gapMm >= 2) {
          const ob = bestX.otherBox;
          const x1 = mBox.minX >= ob.maxX - 1 ? ob.maxX : mBox.maxX;
          const x2 = mBox.minX >= ob.maxX - 1 ? mBox.minX : ob.minX;
          const zRef = Math.max(mBox.maxZ, ob.maxZ);
          addArchitecturalDimLine(
            liveDragGuidesRoot,
            labels,
            [x1, guideYMm, mCz],
            [x2, guideYMm, mCz],
            [0, 0, Math.max(90, zRef - mCz + 90)],
            `${bestX.gapMm} mm`,
            0x0284c7,
            'gap',
            bestX.pitchMm !== bestX.gapMm ? `osie ${bestX.pitchMm} mm` : undefined
          );
        }

        if (bestZ && bestZ.gapMm >= 2) {
          const ob = bestZ.otherBox;
          const z1 = mBox.minZ >= ob.maxZ - 1 ? ob.maxZ : mBox.maxZ;
          const z2 = mBox.minZ >= ob.maxZ - 1 ? mBox.minZ : ob.minZ;
          const xRef = Math.max(mBox.maxX, ob.maxX);
          addArchitecturalDimLine(
            liveDragGuidesRoot,
            labels,
            [mCx, guideYMm, z1],
            [mCx, guideYMm, z2],
            [Math.max(90, xRef - mCx + 90), 0, 0],
            `${bestZ.gapMm} mm`,
            0x0284c7,
            'gap',
            bestZ.pitchMm !== bestZ.gapMm ? `osie ${bestZ.pitchMm} mm` : undefined
          );
        }

        const minYRounded = Math.max(0, Math.round(mBox.minY));
        if (minYRounded >= 5) {
          addArchitecturalDimLine(
            liveDragGuidesRoot,
            labels,
            [mBox.maxX, 0, mBox.maxZ],
            [mBox.maxX, mBox.minY, mBox.maxZ],
            [80, 0, 0],
            `↑ ${minYRounded} mm`,
            0xd97706,
            'elev'
          );
        }

        if (alignLaserX) {
          addLiveAlignLaser(
            new THREE.Vector3(alignLaserX.xMm * MM_TO_M, alignLaserX.yMm * MM_TO_M, alignLaserX.minZMm * MM_TO_M),
            new THREE.Vector3(alignLaserX.xMm * MM_TO_M, alignLaserX.yMm * MM_TO_M, alignLaserX.maxZMm * MM_TO_M)
          );
        }
        if (alignLaserZ) {
          addLiveAlignLaser(
            new THREE.Vector3(alignLaserZ.minXMm * MM_TO_M, alignLaserZ.yMm * MM_TO_M, alignLaserZ.zMm * MM_TO_M),
            new THREE.Vector3(alignLaserZ.maxXMm * MM_TO_M, alignLaserZ.yMm * MM_TO_M, alignLaserZ.zMm * MM_TO_M)
          );
        }
      };

      const normalizeCleanDeg = (rad: number): number => {
        let deg = THREE.MathUtils.radToDeg(rad);
        deg = ((deg % 360) + 360) % 360;
        if (deg > 180) deg -= 360;
        const rounded = Math.round(deg * 10) / 10;
        return Math.abs(rounded - Math.round(rounded)) < 0.08 ? Math.round(rounded) : rounded;
      };

      const formatSignedDeg = (deg: number): string => {
        const r = Math.round(deg);
        return `${r > 0 ? '+' : ''}${r}°`;
      };

      let groupDragStart: {
        pivotStartPos: THREE.Vector3;
        pivotStartQuatInv: THREE.Quaternion;
        startWorldBox: WorldBox;
        memberIdSet: Set<string>;
        lastSnapDeltaMm: [number, number, number] | null;
        lastSnappedAxes: { x: boolean; y: boolean; z: boolean };
        members: Array<{
          id: string;
          node: THREE.Group;
          startPos: THREE.Vector3;
          startQuat: THREE.Quaternion;
        }>;
      } | null = null;
      const _groupDeltaPos = new THREE.Vector3();
      const _groupDeltaQuat = new THREE.Quaternion();
      const _groupRelPos = new THREE.Vector3();
      const _groupTempEuler = new THREE.Euler(0, 0, 0, 'XYZ');

      const syncGroupMembersFromProxy = () => {
        if (!groupDragStart) return;
        _groupDeltaPos.copy(groupPivotProxy.position).sub(groupDragStart.pivotStartPos);
        _groupDeltaQuat.copy(groupPivotProxy.quaternion).multiply(groupDragStart.pivotStartQuatInv);
        for (const m of groupDragStart.members) {
          _groupRelPos.copy(m.startPos).sub(groupDragStart.pivotStartPos);
          _groupRelPos.applyQuaternion(_groupDeltaQuat);
          m.node.position
            .copy(groupDragStart.pivotStartPos)
            .add(_groupRelPos)
            .add(_groupDeltaPos);
          m.node.quaternion.copy(_groupDeltaQuat).multiply(m.startQuat);
          m.node.rotation.setFromQuaternion(m.node.quaternion, 'XYZ');
        }
      };

      transform.addEventListener('dragging-changed', (ev) => {
        const dragging = Boolean((ev as { value?: unknown }).value);
        if (runtimeRef.current) {
          runtimeRef.current.isDraggingGizmo = dragging;
        }
        orbit.enabled = !dragging;

        if (dragging && transform.object === groupPivotProxy) {
          const memberIds = (groupPivotProxy.userData.memberIds as string[] | undefined) ?? [];
          const members: Array<{
            id: string;
            node: THREE.Group;
            startPos: THREE.Vector3;
            startQuat: THREE.Quaternion;
          }> = [];
          const memberParts: FurniturePart[] = [];
          for (const id of memberIds) {
            const node = partNodes.get(id);
            const part = propsRef.current.parts.find((p) => p.id === id);
            if (node && part) {
              members.push({
                id,
                node,
                startPos: node.position.clone(),
                startQuat: node.quaternion.clone(),
              });
              memberParts.push(part);
            }
          }
          const startWorldBox = computeCombinedWorldBox(memberParts) ?? {
            minX: 0,
            maxX: 0,
            minY: 0,
            maxY: 0,
            minZ: 0,
            maxZ: 0,
          };
          groupDragStart = {
            pivotStartPos: groupPivotProxy.position.clone(),
            pivotStartQuatInv: groupPivotProxy.quaternion.clone().invert(),
            startWorldBox,
            memberIdSet: new Set(memberIds),
            lastSnapDeltaMm: null,
            lastSnappedAxes: { x: false, y: false, z: false },
            members,
          };
        }

        if (!dragging) {
          setRotateHud(null);
          clearLiveDragFeedback();
          if (transform.object === groupPivotProxy && groupDragStart) {
            syncGroupMembersFromProxy();
            const isTranslate = transform.mode === 'translate';
            const snap = propsRef.current.snapMm;
            const snapDelta = (vMm: number) =>
              snap > 0 ? Math.round(vMm / snap) * snap : Math.round(vMm);
            let snappedDxMm = _groupDeltaPos.x * M_TO_MM;
            let snappedDyMm = _groupDeltaPos.y * M_TO_MM;
            let snappedDzMm = _groupDeltaPos.z * M_TO_MM;
            if (isTranslate) {
              if (propsRef.current.magneticSnap) {
                const candidateBox = shiftBoxMm(
                  groupDragStart.startWorldBox,
                  snappedDxMm,
                  snappedDyMm,
                  snappedDzMm
                );
                const gSnap = snapGroupBoxToNeighbors(
                  candidateBox,
                  groupDragStart.memberIdSet,
                  propsRef.current.parts,
                  42
                );
                snappedDxMm = gSnap.snappedAxes.x
                  ? Math.round((snappedDxMm + gSnap.deltaMm[0]) * 10) / 10
                  : snapDelta(snappedDxMm);
                snappedDyMm = gSnap.snappedAxes.y
                  ? Math.round((snappedDyMm + gSnap.deltaMm[1]) * 10) / 10
                  : snapDelta(snappedDyMm);
                snappedDzMm = gSnap.snappedAxes.z
                  ? Math.round((snappedDzMm + gSnap.deltaMm[2]) * 10) / 10
                  : snapDelta(snappedDzMm);
              } else {
                snappedDxMm = snapDelta(snappedDxMm);
                snappedDyMm = snapDelta(snappedDyMm);
                snappedDzMm = snapDelta(snappedDzMm);
              }
            }

            const rawUpdates = groupDragStart.members.map((m) => {
              const orig = propsRef.current.parts.find((p) => p.id === m.id);
              const posMm: [number, number, number] = isTranslate && orig
                ? [
                    Math.round((orig.position[0] + snappedDxMm) * 10) / 10,
                    Math.round((orig.position[1] + snappedDyMm) * 10) / 10,
                    Math.round((orig.position[2] + snappedDzMm) * 10) / 10,
                  ]
                : [
                    Math.round(m.node.position.x * M_TO_MM * 10) / 10,
                    Math.round(m.node.position.y * M_TO_MM * 10) / 10,
                    Math.round(m.node.position.z * M_TO_MM * 10) / 10,
                  ];
              _groupTempEuler.setFromQuaternion(m.node.quaternion, 'XYZ');
              const rotDeg: [number, number, number] = isTranslate && orig
                ? orig.rotation
                : [
                    normalizeCleanDeg(_groupTempEuler.x),
                    normalizeCleanDeg(_groupTempEuler.y),
                    normalizeCleanDeg(_groupTempEuler.z),
                  ];
              return { id: m.id, position: posMm, rotation: rotDeg };
            });

            // Floor safety: prevent any rotated/moved cabinet or group from sinking below Y = 0
            let minGroupY = Infinity;
            for (const u of rawUpdates) {
              const orig = propsRef.current.parts.find((p) => p.id === u.id);
              if (!orig) continue;
              const box = getPartWorldBox({
                ...orig,
                position: u.position,
                rotation: u.rotation,
              });
              minGroupY = Math.min(minGroupY, box.minY);
            }
            const floorLift = Number.isFinite(minGroupY) && minGroupY < 0 ? -minGroupY : 0;
            const finalUpdates =
              floorLift > 0
                ? rawUpdates.map((u) => ({
                    ...u,
                    position: [
                      u.position[0],
                      Math.round((u.position[1] + floorLift) * 10) / 10,
                      u.position[2],
                    ] as [number, number, number],
                  }))
                : rawUpdates;

            groupDragStart = null;
            if (propsRef.current.onBatchTransformParts) {
              propsRef.current.onBatchTransformParts(finalUpdates);
            } else if (finalUpdates.length > 0) {
              const first = finalUpdates[0];
              propsRef.current.onTransformPart(first.id, first.position, first.rotation);
            }
          } else if (transform.object) {
            const partId = transform.object.userData.partId as string | undefined;
            if (partId) {
              const rawPosMm: [number, number, number] = [
                transform.object.position.x * M_TO_MM,
                transform.object.position.y * M_TO_MM,
                transform.object.position.z * M_TO_MM,
              ];
              const rot: [number, number, number] = [
                normalizeCleanDeg(transform.object.rotation.x),
                normalizeCleanDeg(transform.object.rotation.y),
                normalizeCleanDeg(transform.object.rotation.z),
              ];
              let { pos } = computeSnappedTransformPos(partId, rawPosMm);
              const orig = propsRef.current.parts.find((p) => p.id === partId);
              if (orig) {
                const box = getPartWorldBox({ ...orig, position: pos, rotation: rot });
                if (box.minY < 0) {
                  pos = [pos[0], Math.round((pos[1] - box.minY) * 10) / 10, pos[2]];
                }
              }
              propsRef.current.onTransformPart(partId, pos, rot);
            }
          }
        }
        requestRender();
      });

      transform.addEventListener('change', () => {
        if (
          !applyingMagneticSnap &&
          runtimeRef.current?.isDraggingGizmo &&
          transform.object === groupPivotProxy &&
          groupDragStart
        ) {
          if (transform.mode === 'rotate') {
            syncGroupMembersFromProxy();
            _groupTempEuler.setFromQuaternion(_groupDeltaQuat, 'XYZ');
            const dx = THREE.MathUtils.radToDeg(_groupTempEuler.x);
            const dy = THREE.MathUtils.radToDeg(_groupTempEuler.y);
            const dz = THREE.MathUtils.radToDeg(_groupTempEuler.z);
            const parts: string[] = [];
            if (Math.abs(dy) >= 0.5 || (Math.abs(dx) < 0.5 && Math.abs(dz) < 0.5)) {
              parts.push(`Y: ${formatSignedDeg(dy)}`);
            }
            if (Math.abs(dx) >= 0.5) parts.push(`X: ${formatSignedDeg(dx)}`);
            if (Math.abs(dz) >= 0.5) parts.push(`Z: ${formatSignedDeg(dz)}`);
            setRotateHud({
              title: propsRef.current.isParametricCabinetSelected
                ? 'Obrót całej szafki'
                : `Obrót grupy (${groupDragStart.members.length} elem.)`,
              angles: parts.join(' · '),
            });
          } else if (transform.mode === 'translate' && groupDragStart.members.length > 0) {
            const rawDxMm = (groupPivotProxy.position.x - groupDragStart.pivotStartPos.x) * M_TO_MM;
            const rawDyMm = (groupPivotProxy.position.y - groupDragStart.pivotStartPos.y) * M_TO_MM;
            const rawDzMm = (groupPivotProxy.position.z - groupDragStart.pivotStartPos.z) * M_TO_MM;
            let finalDxMm = rawDxMm;
            let finalDyMm = rawDyMm;
            let finalDzMm = rawDzMm;
            let seams: SnapContactSeam[] = [];

            if (propsRef.current.magneticSnap) {
              const candidateBox = shiftBoxMm(
                groupDragStart.startWorldBox,
                rawDxMm,
                rawDyMm,
                rawDzMm
              );
              const gSnap = snapGroupBoxToNeighbors(
                candidateBox,
                groupDragStart.memberIdSet,
                propsRef.current.parts,
                42
              );
              seams = gSnap.contactSeams;
              if (gSnap.snappedAxes.x || gSnap.snappedAxes.y || gSnap.snappedAxes.z) {
                finalDxMm = rawDxMm + gSnap.deltaMm[0];
                finalDyMm = rawDyMm + gSnap.deltaMm[1];
                finalDzMm = rawDzMm + gSnap.deltaMm[2];
                applyingMagneticSnap = true;
                groupPivotProxy.position.set(
                  groupDragStart.pivotStartPos.x + finalDxMm * MM_TO_M,
                  groupDragStart.pivotStartPos.y + finalDyMm * MM_TO_M,
                  groupDragStart.pivotStartPos.z + finalDzMm * MM_TO_M
                );
                applyingMagneticSnap = false;
              }
            }
            syncGroupMembersFromProxy();
            const liveGroupBox = shiftBoxMm(
              groupDragStart.startWorldBox,
              finalDxMm,
              finalDyMm,
              finalDzMm
            );
            updateLiveDragFeedback(liveGroupBox, groupDragStart.memberIdSet, seams);
          }
          requestRender();
          return;
        }

        if (
          runtimeRef.current?.isDraggingGizmo &&
          transform.object &&
          transform.mode === 'rotate'
        ) {
          const rx = Math.round(normalizeCleanDeg(transform.object.rotation.x) * 10) / 10;
          const ry = Math.round(normalizeCleanDeg(transform.object.rotation.y) * 10) / 10;
          const rz = Math.round(normalizeCleanDeg(transform.object.rotation.z) * 10) / 10;
          setRotateHud({
            title: 'Obrót elementu',
            angles: `X: ${rx}° · Y: ${ry}° · Z: ${rz}°`,
          });
        }

        if (
          !applyingMagneticSnap &&
          runtimeRef.current?.isDraggingGizmo &&
          transform.object &&
          transform.mode === 'translate'
        ) {
          const partId = transform.object.userData.partId as string | undefined;
          if (partId) {
            const movingPart = propsRef.current.parts.find((p) => p.id === partId);
            if (movingPart) {
              let curPosMm: [number, number, number] = [
                transform.object.position.x * M_TO_MM,
                transform.object.position.y * M_TO_MM,
                transform.object.position.z * M_TO_MM,
              ];
              let seams: SnapContactSeam[] = [];
              const exclude = new Set<string>([movingPart.id]);
              if (movingPart.groupId) {
                for (const p of propsRef.current.parts) {
                  if (p.groupId === movingPart.groupId) exclude.add(p.id);
                }
              }

              if (propsRef.current.magneticSnap) {
                const candidateBox = getPartWorldBox(movingPart, curPosMm);
                const gSnap = snapGroupBoxToNeighbors(
                  candidateBox,
                  exclude,
                  propsRef.current.parts,
                  40
                );
                seams = gSnap.contactSeams;
                if (gSnap.snappedAxes.x || gSnap.snappedAxes.y || gSnap.snappedAxes.z) {
                  const targetX = curPosMm[0] + gSnap.deltaMm[0];
                  const targetY = curPosMm[1] + gSnap.deltaMm[1];
                  const targetZ = curPosMm[2] + gSnap.deltaMm[2];
                  applyingMagneticSnap = true;
                  transform.object.position.set(targetX * MM_TO_M, targetY * MM_TO_M, targetZ * MM_TO_M);
                  applyingMagneticSnap = false;
                  curPosMm = [targetX, targetY, targetZ];
                }
              }

              const rotDeg: [number, number, number] = [
                normalizeCleanDeg(transform.object.rotation.x),
                normalizeCleanDeg(transform.object.rotation.y),
                normalizeCleanDeg(transform.object.rotation.z),
              ];
              const liveBox = getPartWorldBox({
                ...movingPart,
                position: curPosMm,
                rotation: rotDeg,
              });
              updateLiveDragFeedback(liveBox, exclude, seams);
            }
          }
        }
        requestRender();
      });

      // Pointer / Touch Picking, Direct Board Drag (+Shift Y, +Alt Clone),
      // Right-Click Context Menu, Double-Click Focus & Live Green/Red Screw Placement
      const raycaster = new THREE.Raycaster();
      const activePointers = new Set<number>();
      let gestureWasMultiTouch = false;
      let downX = 0;
      let downY = 0;
      let downTime = 0;
      let downButton = 0;
      let lastMoveRaycast = 0;

      // Interactive 3D Face Resize Drag State (tool === 'resize')
      let resizeDragState: {
        partId: string;
        node: THREE.Group;
        handleMesh: THREE.Mesh;
        axis: 'x' | 'y' | 'z';
        sign: 1 | -1;
        origWidth: number;
        origHeight: number;
        origDepth: number;
        origPosMm: [number, number, number];
        worldAxisDir: THREE.Vector3;
        dragPlane: THREE.Plane;
        startHitPoint: THREE.Vector3;
        handleStartPos: THREE.Vector3;
        liveDims: { width: number; height: number; depth: number };
        livePosMm: [number, number, number];
        moved: boolean;
      } | null = null;
      const _floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

      // Direct mouse drag state for moving selected boards/groups without hunting thin gizmo arrows
      let directDragCandidate: {
        partId: string;
        node: THREE.Group;
        startWorldPos: THREE.Vector3;
        hitPoint: THREE.Vector3;
        planeXZ: THREE.Plane;
        planeY: THREE.Plane;
        offsetXZ: THREE.Vector3;
        offsetY: number;
        cloneOnDrop: boolean;
        active: boolean;
        coMoveIds: Set<string>;
        coMoveStartPos: Map<string, THREE.Vector3>;
        startWorldBox: WorldBox;
        lastFinalDeltaMm: [number, number, number];
      } | null = null;
      const _dragHit = new THREE.Vector3();

      const updateNdc = (clientX: number, clientY: number) => {
        const rect = renderer.domElement.getBoundingClientRect();
        _pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        _pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      };

      const collectRaycastTargets = () => {
        const targets: THREE.Object3D[] = [];
        partNodes.forEach((group) => {
          group.children.forEach((ch) => {
            if (ch.userData.raycastKind === 'part_mesh' || ch.userData.raycastKind === 'fastener') {
              targets.push(ch);
            }
          });
        });
        return targets;
      };

      const resolveHitIds = (hitObj: THREE.Object3D) => {
        let obj: THREE.Object3D | null = hitObj;
        let fastenerId: string | null = null;
        let partId: string | null = null;
        while (obj) {
          if (!fastenerId && obj.userData.fastenerId) {
            fastenerId = obj.userData.fastenerId;
          }
          if (!partId && obj.userData.partId) {
            partId = obj.userData.partId;
          }
          obj = obj.parent;
        }
        return { fastenerId, partId };
      };

      const onPointerDown = (e: PointerEvent) => {
        downButton = e.button;
        downX = e.clientX;
        downY = e.clientY;
        downTime = performance.now();

        // Dismiss open context menu on any canvas interaction
        propsRef.current.onContextMenu(null);

        if (e.button === 2 && e.pointerType === 'mouse') {
          return;
        }
        if (e.button !== 0 && e.pointerType === 'mouse') return;

        activePointers.add(e.pointerId);
        if (activePointers.size > 1) {
          gestureWasMultiTouch = true;
          screwPreview.visible = false;
          directDragCandidate = null;
          resizeDragState = null;
          setResizeHud(null);
          return;
        }
        gestureWasMultiTouch = false;

        // 3D Face Resize Handle Drag (works on desktop & touch)
        if (
          propsRef.current.tool === 'resize' &&
          propsRef.current.explodedAmount < 0.01 &&
          resizeHandlesRoot.children.length > 0
        ) {
          updateNdc(e.clientX, e.clientY);
          raycaster.setFromCamera(_pointerNdc, camera);
          const handleHits = raycaster.intersectObjects(resizeHandlesRoot.children, true);
          if (handleHits.length > 0) {
            let hitObj: THREE.Object3D | null = handleHits[0].object;
            while (hitObj && !hitObj.userData.resizeHandle) hitObj = hitObj.parent;
            const meta = hitObj?.userData.resizeHandle as
              | { partId: string; axis: 'x' | 'y' | 'z'; sign: 1 | -1 }
              | undefined;
            if (meta && hitObj instanceof THREE.Mesh) {
              const part = propsRef.current.parts.find((p) => p.id === meta.partId);
              const node = partNodes.get(meta.partId);
              if (part && node) {
                const quat = getPartQuaternion(part);
                const localAxis = new THREE.Vector3(
                  meta.axis === 'x' ? meta.sign : 0,
                  meta.axis === 'y' ? meta.sign : 0,
                  meta.axis === 'z' ? meta.sign : 0
                );
                const worldAxisDir = localAxis.applyQuaternion(quat).normalize();
                // Build a drag plane containing worldAxisDir and facing the camera
                const camDir = new THREE.Vector3();
                camera.getWorldDirection(camDir);
                const planeTan = new THREE.Vector3().crossVectors(worldAxisDir, camDir);
                if (planeTan.lengthSq() < 0.001) {
                  planeTan.set(0, 1, 0).cross(worldAxisDir);
                }
                const planeNormal = new THREE.Vector3()
                  .crossVectors(planeTan, worldAxisDir)
                  .normalize();
                const startHitPoint = handleHits[0].point.clone();
                const dragPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(
                  planeNormal,
                  startHitPoint
                );
                resizeDragState = {
                  partId: part.id,
                  node,
                  handleMesh: hitObj,
                  axis: meta.axis,
                  sign: meta.sign,
                  origWidth: part.width,
                  origHeight: part.height,
                  origDepth: part.depth,
                  origPosMm: [...part.position],
                  worldAxisDir,
                  dragPlane,
                  startHitPoint,
                  handleStartPos: hitObj.position.clone(),
                  liveDims: { width: part.width, height: part.height, depth: part.depth },
                  livePosMm: [...part.position],
                  moved: false,
                };
                orbit.enabled = false;
                return;
              }
            }
          }
        }

        // Desktop Direct Mouse Drag on already-selected board (or any board in Move tool)
        if (
          e.pointerType === 'mouse' &&
          !runtimeRef.current?.isDraggingGizmo &&
          propsRef.current.explodedAmount < 0.01 &&
          (propsRef.current.tool === 'select' || propsRef.current.tool === 'move') &&
          !e.shiftKey
        ) {
          const tcAxis = (transform as unknown as { axis?: string | null }).axis;
          if (!tcAxis) {
            updateNdc(e.clientX, e.clientY);
            raycaster.setFromCamera(_pointerNdc, camera);
            const meshes: THREE.Object3D[] = [];
            partNodes.forEach((g) => {
              const m = g.getObjectByName('main_mesh');
              if (m) meshes.push(m);
            });
            const hits = raycaster.intersectObjects(meshes, false);
            if (hits.length > 0) {
              const { partId } = resolveHitIds(hits[0].object);
              const hitPart = partId
                ? propsRef.current.parts.find((p) => p.id === partId)
                : undefined;
              const canDirectDrag =
                partId &&
                !hitPart?.locked &&
                (propsRef.current.tool === 'move' ||
                  propsRef.current.selectedPartIds.includes(partId) ||
                  propsRef.current.selectedPartId === partId);
              if (canDirectDrag && partId) {
                const node = partNodes.get(partId);
                if (node) {
                  const planeXZ = new THREE.Plane(new THREE.Vector3(0, 1, 0), -hits[0].point.y);
                  const camDir = new THREE.Vector3();
                  camera.getWorldDirection(camDir);
                  camDir.y = 0;
                  if (camDir.lengthSq() < 0.001) camDir.set(0, 0, 1);
                  camDir.normalize();
                  const planeY = new THREE.Plane().setFromNormalAndCoplanarPoint(
                    camDir,
                    hits[0].point
                  );
                  const coMoveIds = new Set<string>([partId]);
                  const coMoveStartPos = new Map<string, THREE.Vector3>([
                    [partId, node.position.clone()],
                  ]);
                  const coMoveParts: FurniturePart[] = hitPart ? [hitPart] : [];
                  if (!e.altKey && hitPart) {
                    const selectedSet = new Set(propsRef.current.selectedPartIds);
                    for (const other of propsRef.current.parts) {
                      if (other.id === hitPart.id || other.locked) continue;
                      const coMove =
                        (hitPart.groupId && other.groupId === hitPart.groupId) ||
                        (selectedSet.has(hitPart.id) && selectedSet.has(other.id));
                      if (coMove) {
                        const oNode = partNodes.get(other.id);
                        if (oNode) {
                          coMoveIds.add(other.id);
                          coMoveStartPos.set(other.id, oNode.position.clone());
                          coMoveParts.push(other);
                        }
                      }
                    }
                  }
                  const startWorldBox = computeCombinedWorldBox(coMoveParts) ?? {
                    minX: 0,
                    maxX: 0,
                    minY: 0,
                    maxY: 0,
                    minZ: 0,
                    maxZ: 0,
                  };
                  directDragCandidate = {
                    partId,
                    node,
                    startWorldPos: node.position.clone(),
                    hitPoint: hits[0].point.clone(),
                    planeXZ,
                    planeY,
                    offsetXZ: node.position.clone().sub(hits[0].point),
                    offsetY: node.position.y - hits[0].point.y,
                    cloneOnDrop: e.altKey,
                    active: false,
                    coMoveIds,
                    coMoveStartPos,
                    startWorldBox,
                    lastFinalDeltaMm: [0, 0, 0],
                  };
                  orbit.enabled = false;
                }
              }
            }
          }
        }
      };

      const onPointerCancel = (e: PointerEvent) => {
        activePointers.delete(e.pointerId);
        if (resizeDragState) {
          resizeDragState.node.scale.set(1, 1, 1);
          resizeDragState.node.position.set(
            resizeDragState.origPosMm[0] * MM_TO_M,
            resizeDragState.origPosMm[1] * MM_TO_M,
            resizeDragState.origPosMm[2] * MM_TO_M
          );
          resizeDragState.handleMesh.position.copy(resizeDragState.handleStartPos);
          resizeDragState = null;
          setResizeHud(null);
          orbit.enabled = true;
          requestRender();
        }
        if (directDragCandidate) {
          directDragCandidate.node.position.copy(directDragCandidate.startWorldPos);
          directDragCandidate = null;
          clearLiveDragFeedback();
          orbit.enabled = true;
          requestRender();
        }
        if (activePointers.size === 0) {
          gestureWasMultiTouch = false;
        }
      };

      const onPointerMove = (e: PointerEvent) => {
        // Active 3D Face Resize Drag (works on both mouse & touch)
        if (resizeDragState) {
          updateNdc(e.clientX, e.clientY);
          raycaster.setFromCamera(_pointerNdc, camera);
          if (raycaster.ray.intersectPlane(resizeDragState.dragPlane, _dragHit)) {
            const dispM = _dragHit.clone().sub(resizeDragState.startHitPoint);
            const rawDeltaMm = dispM.dot(resizeDragState.worldAxisDir) * M_TO_MM;
            const origDim =
              resizeDragState.axis === 'x'
                ? resizeDragState.origWidth
                : resizeDragState.axis === 'y'
                  ? resizeDragState.origHeight
                  : resizeDragState.origDepth;
            const snap = propsRef.current.snapMm;
            const rawTarget = Math.max(12, origDim + rawDeltaMm);
            const snappedDim =
              snap > 0 ? Math.max(12, Math.round(rawTarget / snap) * snap) : Math.round(rawTarget);
            const appliedDeltaMm = snappedDim - origDim;

            const nextDims = {
              width: resizeDragState.axis === 'x' ? snappedDim : resizeDragState.origWidth,
              height: resizeDragState.axis === 'y' ? snappedDim : resizeDragState.origHeight,
              depth: resizeDragState.axis === 'z' ? snappedDim : resizeDragState.origDepth,
            };
            const shiftMm = resizeDragState.worldAxisDir
              .clone()
              .multiplyScalar(appliedDeltaMm * 0.5);
            const nextPosMm: [number, number, number] = [
              Math.round((resizeDragState.origPosMm[0] + shiftMm.x) * 10) / 10,
              Math.max(10, Math.round((resizeDragState.origPosMm[1] + shiftMm.y) * 10) / 10),
              Math.round((resizeDragState.origPosMm[2] + shiftMm.z) * 10) / 10,
            ];

            resizeDragState.liveDims = nextDims;
            resizeDragState.livePosMm = nextPosMm;
            resizeDragState.moved = appliedDeltaMm !== 0;

            resizeDragState.node.scale.set(
              nextDims.width / resizeDragState.origWidth,
              nextDims.height / resizeDragState.origHeight,
              nextDims.depth / resizeDragState.origDepth
            );
            resizeDragState.node.position.set(
              nextPosMm[0] * MM_TO_M,
              nextPosMm[1] * MM_TO_M,
              nextPosMm[2] * MM_TO_M
            );
            resizeDragState.handleMesh.position
              .copy(resizeDragState.handleStartPos)
              .addScaledVector(resizeDragState.worldAxisDir, appliedDeltaMm * MM_TO_M);

            const rect = renderer.domElement.getBoundingClientRect();
            const axisLabel =
              resizeDragState.axis === 'x'
                ? 'Szer.'
                : resizeDragState.axis === 'y'
                  ? 'Wys.'
                  : 'Gł.';
            setResizeHud({
              x: e.clientX - rect.left,
              y: e.clientY - rect.top,
              label: `${axisLabel} ${snappedDim} mm (${appliedDeltaMm >= 0 ? '+' : ''}${appliedDeltaMm})`,
            });
            requestRender();
          }
          return;
        }

        if (e.pointerType === 'touch') return;

        // Handle active Direct Mouse Drag
        if (directDragCandidate) {
          const movedPx = Math.hypot(e.clientX - downX, e.clientY - downY);
          if (!directDragCandidate.active && movedPx > 5) {
            directDragCandidate.active = true;
          }
          if (directDragCandidate.active) {
            updateNdc(e.clientX, e.clientY);
            raycaster.setFromCamera(_pointerNdc, camera);
            const movingPart = propsRef.current.parts.find(
              (p) => p.id === directDragCandidate!.partId
            );
            let rawX = directDragCandidate.node.position.x * M_TO_MM;
            let rawY = directDragCandidate.node.position.y * M_TO_MM;
            let rawZ = directDragCandidate.node.position.z * M_TO_MM;

            if (e.shiftKey) {
              if (raycaster.ray.intersectPlane(directDragCandidate.planeY, _dragHit)) {
                rawY = (_dragHit.y + directDragCandidate.offsetY) * M_TO_MM;
              }
            } else {
              if (raycaster.ray.intersectPlane(directDragCandidate.planeXZ, _dragHit)) {
                rawX = (_dragHit.x + directDragCandidate.offsetXZ.x) * M_TO_MM;
                rawZ = (_dragHit.z + directDragCandidate.offsetXZ.z) * M_TO_MM;
              }
            }

            const rawDxMm = rawX - directDragCandidate.startWorldPos.x * M_TO_MM;
            const rawDyMm = rawY - directDragCandidate.startWorldPos.y * M_TO_MM;
            const rawDzMm = rawZ - directDragCandidate.startWorldPos.z * M_TO_MM;

            const snap = propsRef.current.snapMm;
            const roundGrid = (val: number) =>
              snap > 0 ? Math.round(val / snap) * snap : Math.round(val);

            let finalDxMm = roundGrid(rawDxMm);
            let finalDyMm = roundGrid(rawDyMm);
            let finalDzMm = roundGrid(rawDzMm);
            let seams: SnapContactSeam[] = [];

            if (propsRef.current.magneticSnap) {
              const candidateBox = shiftBoxMm(
                directDragCandidate.startWorldBox,
                rawDxMm,
                rawDyMm,
                rawDzMm
              );
              const gSnap = snapGroupBoxToNeighbors(
                candidateBox,
                directDragCandidate.coMoveIds,
                propsRef.current.parts,
                40
              );
              seams = gSnap.contactSeams;
              finalDxMm = gSnap.snappedAxes.x
                ? Math.round((rawDxMm + gSnap.deltaMm[0]) * 10) / 10
                : roundGrid(rawDxMm);
              finalDyMm = gSnap.snappedAxes.y
                ? Math.round((rawDyMm + gSnap.deltaMm[1]) * 10) / 10
                : roundGrid(rawDyMm);
              finalDzMm = gSnap.snappedAxes.z
                ? Math.round((rawDzMm + gSnap.deltaMm[2]) * 10) / 10
                : roundGrid(rawDzMm);
            }

            // Keep entire moving part/group above floor Y = 0
            if (directDragCandidate.startWorldBox.minY + finalDyMm < 0) {
              finalDyMm = Math.round(-directDragCandidate.startWorldBox.minY * 10) / 10;
            }

            directDragCandidate.lastFinalDeltaMm = [finalDxMm, finalDyMm, finalDzMm];

            if (movingPart) {
              directDragCandidate.coMoveStartPos.forEach((sPos, memberId) => {
                const mNode = partNodes.get(memberId);
                if (mNode) {
                  mNode.position.set(
                    sPos.x + finalDxMm * MM_TO_M,
                    sPos.y + finalDyMm * MM_TO_M,
                    sPos.z + finalDzMm * MM_TO_M
                  );
                }
              });

              const liveBox = shiftBoxMm(
                directDragCandidate.startWorldBox,
                finalDxMm,
                finalDyMm,
                finalDzMm
              );
              updateLiveDragFeedback(liveBox, directDragCandidate.coMoveIds, seams);
            }
            requestRender();
            return;
          }
        }

        // Live 3D Region Selection OSNAP hover reticle & stretching rectangle OR live multi-vertex polygon
        const regPhase = propsRef.current.regionSelectPhase;
        if (regPhase === 'pick_a' || regPhase === 'pick_b' || regPhase === 'pick_poly') {
          const now = performance.now();
          if (now - lastMoveRaycast < 24) return;
          lastMoveRaycast = now;

          const snap = pickMeasureSnap(e.clientX, e.clientY);
          disposeObjectTree(regionLiveRoot);
          regionLiveRoot.clear();

          if (regPhase === 'pick_poly') {
            const polyPts = propsRef.current.regionPolyPoints ?? [];
            const polyNorms = propsRef.current.regionPolyNormals ?? [];
            regionLiveRoot.add(buildRegion3DPolyDraftGroup(polyPts, polyNorms, snap));
          } else {
            const ptA = propsRef.current.regionPointA;
            const normA = propsRef.current.regionNormalA;
            if (regPhase === 'pick_b' && ptA && snap) {
              const previewRegion = buildRegion3DFromCorners(
                ptA,
                snap.pointMm,
                normA,
                snap.worldNormal,
                undefined,
                snap.hitPartId
              );
              regionLiveRoot.add(buildRegion3DPreviewGroup(previewRegion, ptA));
              if (!previewRegion) {
                regionLiveRoot.add(buildSnapReticle(snap.pointMm, '#38BDF8', snap.kind));
              }
            } else {
              if (ptA) {
                regionLiveRoot.add(buildSnapReticle(ptA, '#10B981', 'corner'));
              }
              if (snap) {
                regionLiveRoot.add(buildSnapReticle(snap.pointMm, '#10B981', snap.kind));
              }
            }
          }
          renderer.domElement.style.cursor = 'crosshair';
          requestRender();
          return;
        }
        if (regPhase === 'pick_part') {
          renderer.domElement.style.cursor = 'pointer';
          return;
        }

        // Live 3D Point-to-Point Move CAD OSNAP hover reticle & rubber-band A->B vector
        if (propsRef.current.p2pMoveActive) {
          const now = performance.now();
          if (now - lastMoveRaycast < 24) return;
          lastMoveRaycast = now;

          const snap = pickMeasureSnap(e.clientX, e.clientY);
          disposeObjectTree(p2pLiveRoot);
          p2pLiveRoot.clear();

          const anchor = propsRef.current.p2pAnchorMm;
          if (anchor) {
            p2pLiveRoot.add(buildSnapReticle(anchor, '#10B981', 'corner'));
          }
          if (snap) {
            p2pLiveRoot.add(buildSnapReticle(snap.pointMm, anchor ? '#38BDF8' : '#F59E0B', snap.kind));
            if (anchor) {
              const lineGeo = new THREE.BufferGeometry().setFromPoints([
                new THREE.Vector3(anchor[0] * MM_TO_M, anchor[1] * MM_TO_M, anchor[2] * MM_TO_M),
                new THREE.Vector3(
                  snap.pointMm[0] * MM_TO_M,
                  snap.pointMm[1] * MM_TO_M,
                  snap.pointMm[2] * MM_TO_M
                ),
              ]);
              const lineMat = new THREE.LineDashedMaterial({
                color: '#38BDF8',
                dashSize: 0.025,
                gapSize: 0.015,
                depthTest: false,
              });
              const line = new THREE.Line(lineGeo, lineMat);
              line.computeLineDistances();
              line.renderOrder = 999;
              p2pLiveRoot.add(line);
            }
          }
          renderer.domElement.style.cursor = 'crosshair';
          requestRender();
          return;
        }

        // Live 3D Tape Measure preview cursor & rubber-band segment with OSNAP reticle
        if (propsRef.current.tool === 'measure') {
          const now = performance.now();
          if (now - lastMoveRaycast < 24) return;
          lastMoveRaycast = now;

          const snap = pickMeasureSnap(e.clientX, e.clientY);
          pendingMeasureHoverMm = snap?.pointMm ?? null;
          pendingMeasureSnapLabel = snap?.label ?? null;

          disposeObjectTree(measureLiveRoot);
          measureLiveRoot.clear();
          if (snap) {
            if (pendingMeasureStartMm) {
              measureLiveRoot.add(
                buildMeasureVisual(pendingMeasureStartMm, snap.pointMm, snap.colorHex)
              );
              measureLiveRoot.add(buildSnapReticle(snap.pointMm, snap.colorHex, snap.kind));
            } else {
              measureLiveRoot.add(buildSnapReticle(snap.pointMm, snap.colorHex, snap.kind));
            }
          }
          requestRender();
          return;
        }

        if (propsRef.current.tool !== 'screw') {
          if (screwPreview.visible) {
            screwPreview.visible = false;
            setScrewHoverHud(null);
            requestRender();
          }
          // Subtle pointer cursor when hovering a clickable 3D clearance dimension sprite
          const isPrecisionPickHover =
            Boolean(propsRef.current.p2pMoveActive) ||
            Boolean(propsRef.current.fitPickActive) ||
            Boolean(propsRef.current.roofTrimPickActive) ||
            Boolean(propsRef.current.regionSelectPhase && propsRef.current.regionSelectPhase !== 'idle');
          if (
            !isPrecisionPickHover &&
            propsRef.current.showDimensions &&
            propsRef.current.onSetClearanceDistance &&
            propsRef.current.selectedPartId &&
            propsRef.current.explodedAmount < 0.01
          ) {
            const now = performance.now();
            if (now - lastMoveRaycast >= 55) {
              lastMoveRaycast = now;
              const clearanceSprites = guidesRoot.children.filter(
                (c) => c.userData?.raycastKind === 'clearance'
              );
              if (clearanceSprites.length > 0) {
                updateNdc(e.clientX, e.clientY);
                raycaster.setFromCamera(_pointerNdc, camera);
                const cHits = raycaster.intersectObjects(clearanceSprites, false);
                renderer.domElement.style.cursor = cHits.length > 0 ? 'pointer' : '';
              } else if (renderer.domElement.style.cursor === 'pointer') {
                renderer.domElement.style.cursor = '';
              }
            }
          } else if (renderer.domElement.style.cursor === 'pointer') {
            renderer.domElement.style.cursor = '';
          }
          return;
        }
        if (runtimeRef.current?.isDraggingGizmo) return;

        const now = performance.now();
        if (now - lastMoveRaycast < 35) return;
        lastMoveRaycast = now;

        updateNdc(e.clientX, e.clientY);
        raycaster.setFromCamera(_pointerNdc, camera);
        const meshes: THREE.Object3D[] = [];
        partNodes.forEach((g) => {
          const m = g.getObjectByName('main_mesh');
          if (m) meshes.push(m);
        });
        const hits = raycaster.intersectObjects(meshes, false);
        const hit = hits[0];
        if (hit && hit.face) {
          const { partId } = resolveHitIds(hit.object);
          const parentGroup = partId ? partNodes.get(partId) : undefined;
          if (partId && parentGroup) {
            parentGroup.updateWorldMatrix(true, false);
            _vec3B.copy(hit.point);
            parentGroup.worldToLocal(_vec3B);
            _vec3C.copy(hit.face.normal).normalize();

            const feedback = evaluateScrewPlacement(
              partId,
              [_vec3B.x * M_TO_MM, _vec3B.y * M_TO_MM, _vec3B.z * M_TO_MM],
              [_vec3C.x, _vec3C.y, _vec3C.z],
              propsRef.current.activeScrewType,
              propsRef.current.parts,
              true
            );

            if (feedback) {
              const colorHex = feedback.status === 'ok' ? '#10B981' : '#EF4444';
              ringMat.color.set(colorHex);
              pinMat.color.set(colorHex);

              _vec3A.set(...feedback.worldNormal).normalize();
              screwPreview.position
                .set(
                  feedback.worldPosition[0] * MM_TO_M,
                  feedback.worldPosition[1] * MM_TO_M,
                  feedback.worldPosition[2] * MM_TO_M
                )
                .addScaledVector(_vec3A, 0.002);
              _quatA.setFromUnitVectors(_upVec, _vec3A);
              screwPreview.quaternion.copy(_quatA);
              screwPreview.visible = true;

              const rect = renderer.domElement.getBoundingClientRect();
              setScrewHoverHud({
                x: e.clientX - rect.left,
                y: e.clientY - rect.top,
                feedback,
              });
              requestRender();
              return;
            }
          }
        }
        if (screwPreview.visible) {
          screwPreview.visible = false;
          setScrewHoverHud(null);
          requestRender();
        }
      };

      const onPointerUp = (e: PointerEvent) => {
        activePointers.delete(e.pointerId);
        const wasMulti = gestureWasMultiTouch;
        if (activePointers.size === 0) {
          gestureWasMultiTouch = false;
        }

        // Complete Interactive 3D Face Resize Drag
        if (resizeDragState) {
          const drag = resizeDragState;
          resizeDragState = null;
          orbit.enabled = true;
          setResizeHud(null);
          drag.node.scale.set(1, 1, 1);
          if (drag.moved) {
            propsRef.current.onResizePart(drag.partId, drag.liveDims, drag.livePosMm);
          } else {
            drag.node.position.set(
              drag.origPosMm[0] * MM_TO_M,
              drag.origPosMm[1] * MM_TO_M,
              drag.origPosMm[2] * MM_TO_M
            );
            drag.handleMesh.position.copy(drag.handleStartPos);
          }
          requestRender();
          return;
        }

        // Complete Direct Mouse Drag if active
        if (directDragCandidate) {
          const drag = directDragCandidate;
          directDragCandidate = null;
          clearLiveDragFeedback();
          orbit.enabled = true;
          if (drag.active) {
            const [dxMm, dyMm, dzMm] = drag.lastFinalDeltaMm;
            const finalRot: [number, number, number] = [
              Math.round(THREE.MathUtils.radToDeg(drag.node.rotation.x)),
              Math.round(THREE.MathUtils.radToDeg(drag.node.rotation.y)),
              Math.round(THREE.MathUtils.radToDeg(drag.node.rotation.z)),
            ];
            if (drag.cloneOnDrop) {
              const orig = propsRef.current.parts.find((p) => p.id === drag.partId);
              const finalPos: [number, number, number] = orig
                ? [
                    Math.round((orig.position[0] + dxMm) * 10) / 10,
                    Math.round((orig.position[1] + dyMm) * 10) / 10,
                    Math.round((orig.position[2] + dzMm) * 10) / 10,
                  ]
                : [
                    Math.round(drag.node.position.x * M_TO_MM * 10) / 10,
                    Math.round(drag.node.position.y * M_TO_MM * 10) / 10,
                    Math.round(drag.node.position.z * M_TO_MM * 10) / 10,
                  ];
              drag.node.position.copy(drag.startWorldPos);
              propsRef.current.onCloneTransformPart(drag.partId, finalPos, finalRot);
            } else if (drag.coMoveIds.size > 1 && propsRef.current.onBatchTransformParts) {
              const updates: Array<{
                id: string;
                position: [number, number, number];
                rotation: [number, number, number];
              }> = [];
              drag.coMoveIds.forEach((memberId) => {
                const orig = propsRef.current.parts.find((p) => p.id === memberId);
                if (!orig || orig.locked) return;
                updates.push({
                  id: memberId,
                  position: [
                    Math.round((orig.position[0] + dxMm) * 10) / 10,
                    Math.round((orig.position[1] + dyMm) * 10) / 10,
                    Math.round((orig.position[2] + dzMm) * 10) / 10,
                  ],
                  rotation: orig.rotation,
                });
              });
              if (updates.length > 0) {
                propsRef.current.onBatchTransformParts(updates);
              }
            } else {
              const orig = propsRef.current.parts.find((p) => p.id === drag.partId);
              const finalPos: [number, number, number] = orig
                ? [
                    Math.round((orig.position[0] + dxMm) * 10) / 10,
                    Math.round((orig.position[1] + dyMm) * 10) / 10,
                    Math.round((orig.position[2] + dzMm) * 10) / 10,
                  ]
                : [
                    Math.round(drag.node.position.x * M_TO_MM * 10) / 10,
                    Math.round(drag.node.position.y * M_TO_MM * 10) / 10,
                    Math.round(drag.node.position.z * M_TO_MM * 10) / 10,
                  ];
              propsRef.current.onTransformPart(drag.partId, finalPos, finalRot);
            }
            requestRender();
            return;
          }
        }

        // Right-Click Context Menu (only on crisp click, NOT right-drag pan!)
        if (e.button === 2 && downButton === 2 && e.pointerType === 'mouse') {
          const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
          if (dist <= 6) {
            updateNdc(e.clientX, e.clientY);
            raycaster.setFromCamera(_pointerNdc, camera);
            const targets = collectRaycastTargets();
            const hits = raycaster.intersectObjects(targets, true);
            if (hits.length > 0) {
              const { fastenerId, partId } = resolveHitIds(hits[0].object);
              if (fastenerId) {
                propsRef.current.onSelectFastener(fastenerId);
                propsRef.current.onContextMenu({
                  kind: 'fastener',
                  fastenerId,
                  label: 'Zaznaczony łącznik',
                  x: e.clientX,
                  y: e.clientY,
                });
                return;
              }
              if (partId) {
                const part = propsRef.current.parts.find((p) => p.id === partId);
                if (part) {
                  if (!propsRef.current.selectedPartIds.includes(partId)) {
                    propsRef.current.onSelectPart(partId, false);
                  }
                  propsRef.current.onContextMenu({
                    kind: 'part',
                    partId,
                    partName: part.name,
                    x: e.clientX,
                    y: e.clientY,
                  });
                  return;
                }
              }
            }
            propsRef.current.onContextMenu({
              kind: 'canvas',
              x: e.clientX,
              y: e.clientY,
            });
          }
          return;
        }

        if (wasMulti || activePointers.size > 0) return;
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        if (runtimeRef.current?.isDraggingGizmo) return;
        const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
        const elapsed = performance.now() - downTime;
        const maxTapDist = e.pointerType === 'touch' ? 14 : 7;
        if (dist > maxTapDist || elapsed > 500) return;

        // 3D Point-to-Point Tape Measure click handling with CAD OSNAP
        if (propsRef.current.tool === 'measure') {
          const snap = pickMeasureSnap(e.clientX, e.clientY);

          if (snap) {
            if (!pendingMeasureStartMm) {
              pendingMeasureStartMm = snap.pointMm;
              pendingMeasureHoverMm = snap.pointMm;
              pendingMeasureSnapLabel = snap.label;
              disposeObjectTree(measureLiveRoot);
              measureLiveRoot.clear();
              measureLiveRoot.add(buildSnapReticle(snap.pointMm, snap.colorHex, snap.kind));
              requestRender();
            } else {
              const seg: MeasureSegment = {
                id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                startMm: pendingMeasureStartMm,
                endMm: snap.pointMm,
              };
              pendingMeasureStartMm = null;
              pendingMeasureHoverMm = null;
              pendingMeasureSnapLabel = null;
              disposeObjectTree(measureLiveRoot);
              measureLiveRoot.clear();
              propsRef.current.onAddMeasurement(seg);
              requestRender();
            }
          }
          return;
        }

        updateNdc(e.clientX, e.clientY);
        raycaster.setFromCamera(_pointerNdc, camera);

        // Priority hit test: Clickable 3D Clearance Dimension Sprites (inline distance editor)
        const isPrecisionPickClick =
          propsRef.current.tool === 'screw' ||
          Boolean(propsRef.current.p2pMoveActive) ||
          Boolean(propsRef.current.fitPickActive) ||
          Boolean(propsRef.current.roofTrimPickActive) ||
          Boolean(propsRef.current.regionSelectPhase && propsRef.current.regionSelectPhase !== 'idle');
        if (
          !isPrecisionPickClick &&
          propsRef.current.showDimensions &&
          propsRef.current.selectedPartId &&
          propsRef.current.onSetClearanceDistance &&
          propsRef.current.explodedAmount < 0.01
        ) {
          const clearanceSprites = guidesRoot.children.filter(
            (c) => c.userData?.raycastKind === 'clearance'
          );
          if (clearanceSprites.length > 0) {
            const clearanceHits = raycaster.intersectObjects(clearanceSprites, false);
            if (clearanceHits.length > 0) {
              const guide = clearanceHits[0].object.userData
                .clearanceGuide as ClearanceGuide | undefined;
              if (guide) {
                const rect = renderer.domElement.getBoundingClientRect();
                setActiveClearanceEdit({
                  x: e.clientX - rect.left,
                  y: e.clientY - rect.top,
                  partId: propsRef.current.selectedPartId,
                  guide,
                  value: String(guide.distanceMm),
                });
                return;
              }
            }
          }
        }

        setActiveClearanceEdit(null);

        const raycastRoomElement = ():
          | { kind: 'wall'; wallIndex: number }
          | { kind: 'slope'; wallIndex: number | null; isLegacy: boolean }
          | null => {
          if (!propsRef.current.room?.enabled) return null;
          const roomTargets: THREE.Object3D[] = [];
          roomRoot.traverse((obj) => {
            if (
              obj instanceof THREE.Mesh &&
              (obj.userData.raycastKind === 'room_wall' ||
                obj.userData.raycastKind === 'room_slope')
            ) {
              roomTargets.push(obj);
            }
          });
          if (roomTargets.length === 0) return null;
          const rHits = raycaster.intersectObjects(roomTargets, false);
          if (rHits.length === 0) return null;
          const hitObj = rHits[0].object;
          if (hitObj.userData.raycastKind === 'room_slope') {
            return {
              kind: 'slope',
              wallIndex:
                typeof hitObj.userData.slopeWallIndex === 'number'
                  ? hitObj.userData.slopeWallIndex
                  : null,
              isLegacy: Boolean(hitObj.userData.isLegacySlope),
            };
          }
          if (
            hitObj.userData.raycastKind === 'room_wall' &&
            typeof hitObj.userData.wallIndex === 'number'
          ) {
            return { kind: 'wall', wallIndex: hitObj.userData.wallIndex };
          }
          return null;
        };

        // Interactive 3D Region Selection Pick Mode (Rect A->B, Multi-Vertex Polygon, or Pick Existing Board)
        const regClickPhase = propsRef.current.regionSelectPhase;
        if (
          (regClickPhase === 'pick_a' ||
            regClickPhase === 'pick_b' ||
            regClickPhase === 'pick_poly') &&
          (propsRef.current.onPickRegionCorner || propsRef.current.onPickRegionPolyVertex)
        ) {
          const snap = pickMeasureSnap(e.clientX, e.clientY);
          if (snap) {
            let normal: [number, number, number] = snap.worldNormal ?? [0, 0, 1];
            if (!snap.worldNormal) {
              _vec3A.copy(camera.position).sub(
                _vec3B.set(
                  snap.pointMm[0] * MM_TO_M,
                  snap.pointMm[1] * MM_TO_M,
                  snap.pointMm[2] * MM_TO_M
                )
              );
              if (_vec3A.lengthSq() > 1e-6) {
                _vec3A.normalize();
                normal = [
                  Number(_vec3A.x.toFixed(3)),
                  Number(_vec3A.y.toFixed(3)),
                  Number(_vec3A.z.toFixed(3)),
                ];
              }
            }
            if (regClickPhase === 'pick_poly') {
              const polyPts = propsRef.current.regionPolyPoints ?? [];
              if (polyPts.length >= 3) {
                const first = polyPts[0];
                const dToFirst = Math.hypot(
                  snap.pointMm[0] - first[0],
                  snap.pointMm[1] - first[1],
                  snap.pointMm[2] - first[2]
                );
                if (dToFirst <= 28 && propsRef.current.onCloseRegionPoly) {
                  propsRef.current.onCloseRegionPoly();
                  return;
                }
              }
              propsRef.current.onPickRegionPolyVertex?.(snap.pointMm, normal, snap.hitPartId);
            } else {
              propsRef.current.onPickRegionCorner?.(snap.pointMm, normal, snap.hitPartId);
            }
          }
          return;
        }
        if (regClickPhase === 'pick_part' && propsRef.current.onPickRegionExistingPart) {
          const targets = collectRaycastTargets();
          const hits = raycaster.intersectObjects(targets, true);
          for (const h of hits) {
            const { partId } = resolveHitIds(h.object);
            if (!partId) continue;
            propsRef.current.onPickRegionExistingPart(partId);
            return;
          }
          return;
        }

        // Interactive 3D Point-to-Point Move Pick Mode (Anchor A -> Target B)
        if (propsRef.current.p2pMoveActive && propsRef.current.onPickP2PPoint) {
          const snap = pickMeasureSnap(e.clientX, e.clientY);
          if (snap) {
            propsRef.current.onPickP2PPoint(snap.pointMm);
          }
          return;
        }

        // Interactive 3D Roof-Plane Trim Pick Mode: click roof slope/board to trim selected columns/walls to it
        if (propsRef.current.roofTrimPickActive && propsRef.current.onPickRoofTrimPart) {
          const targets = collectRaycastTargets();
          const hits = raycaster.intersectObjects(targets, true);
          for (const h of hits) {
            const { partId } = resolveHitIds(h.object);
            if (!partId) continue;
            propsRef.current.onPickRoofTrimPart(partId);
            return;
          }
          return;
        }

        // Interactive 3D Fit-Target Pick Mode: click ANY part/wall anywhere on screen to fit selected part to it!
        if (propsRef.current.fitPickActive && propsRef.current.onPickFitTarget) {
          const targets = collectRaycastTargets();
          const hits = raycaster.intersectObjects(targets, true);
          for (const h of hits) {
            const { partId } = resolveHitIds(h.object);
            if (!partId || partId === propsRef.current.fitPickSourcePartId) continue;
            let faceNormal: [number, number, number] = [0, 0, 1];
            if (h.face) {
              h.object.updateWorldMatrix(true, false);
              _mat3A.getNormalMatrix(h.object.matrixWorld);
              _vec3C.copy(h.face.normal).applyMatrix3(_mat3A).normalize();
              faceNormal = [
                Number(_vec3C.x.toFixed(3)),
                Number(_vec3C.y.toFixed(3)),
                Number(_vec3C.z.toFixed(3)),
              ];
            }
            propsRef.current.onPickFitTarget(partId, faceNormal);
            return;
          }
          return;
        }

        // In dedicated 3D Wall/Slope Edit Mode, prioritize selecting room walls & roof slopes!
        if (propsRef.current.roomEditMode && propsRef.current.tool !== 'screw') {
          const roomHit = raycastRoomElement();
          if (roomHit?.kind === 'slope') {
            propsRef.current.onSelectPart(null, false);
            propsRef.current.onSelectFastener(null);
            propsRef.current.onSelectRoomWall?.(null);
            propsRef.current.onSelectRoomSlope?.(roomHit.wallIndex, roomHit.isLegacy);
            return;
          }
          if (roomHit?.kind === 'wall') {
            propsRef.current.onSelectPart(null, false);
            propsRef.current.onSelectFastener(null);
            propsRef.current.onSelectRoomSlope?.(null, false);
            propsRef.current.onSelectRoomWall?.(roomHit.wallIndex);
            return;
          }
          propsRef.current.onSelectRoomWall?.(null);
          propsRef.current.onSelectRoomSlope?.(null, false);
          return;
        }

        const targets = collectRaycastTargets();
        const hits = raycaster.intersectObjects(targets, true);

        if (hits.length === 0) {
          if (propsRef.current.tool !== 'screw') {
            const hadFurnitureSelection = Boolean(
              propsRef.current.selectedPartId || propsRef.current.selectedFastenerId
            );
            propsRef.current.onSelectPart(null, false);
            propsRef.current.onSelectFastener(null);
            if (!hadFurnitureSelection) {
              const roomHit = raycastRoomElement();
              if (roomHit?.kind === 'slope') {
                propsRef.current.onSelectRoomWall?.(null);
                propsRef.current.onSelectRoomSlope?.(roomHit.wallIndex, roomHit.isLegacy);
                return;
              }
              if (roomHit?.kind === 'wall') {
                propsRef.current.onSelectRoomSlope?.(null, false);
                propsRef.current.onSelectRoomWall?.(roomHit.wallIndex);
                return;
              }
            }
            propsRef.current.onSelectRoomWall?.(null);
            propsRef.current.onSelectRoomSlope?.(null, false);
          }
          return;
        }

        const { fastenerId, partId } = resolveHitIds(hits[0].object);

        if (fastenerId) {
          propsRef.current.onSelectFastener(fastenerId);
          return;
        }

        if (propsRef.current.tool === 'screw' && partId && hits[0].face) {
          const parentGroup = partNodes.get(partId);
          if (parentGroup) {
            parentGroup.updateWorldMatrix(true, false);
            _vec3B.copy(hits[0].point);
            parentGroup.worldToLocal(_vec3B);

            const snap = propsRef.current.snapMm;
            _vec3C.copy(hits[0].face.normal).normalize();

            const snapCoord = (vMm: number, normalComp: number) => {
              if (snap <= 0 || Math.abs(normalComp) > 0.7) {
                return Number(vMm.toFixed(1));
              }
              return Math.round(vMm / snap) * snap;
            };

            const localPosMm: [number, number, number] = [
              snapCoord(_vec3B.x * M_TO_MM, _vec3C.x),
              snapCoord(_vec3B.y * M_TO_MM, _vec3C.y),
              snapCoord(_vec3B.z * M_TO_MM, _vec3C.z),
            ];
            const localNorm: [number, number, number] = [
              Number(_vec3C.x.toFixed(3)),
              Number(_vec3C.y.toFixed(3)),
              Number(_vec3C.z.toFixed(3)),
            ];

            const evalResult = evaluateScrewPlacement(
              partId,
              localPosMm,
              localNorm,
              propsRef.current.activeScrewType,
              propsRef.current.parts,
              true
            );

            if (evalResult) {
              if (propsRef.current.screwJointsOnly && evalResult.status !== 'ok') {
                propsRef.current.onRejectScrewPlacement(evalResult.reason);
                return;
              }
              propsRef.current.onPlaceFastener(
                partId,
                evalResult.localPosition,
                evalResult.localNormal,
                evalResult.status === 'ok' ? evalResult.recommendedType : undefined,
                evalResult.targetPartId
              );
            }
          }
          return;
        }

        if (partId) {
          propsRef.current.onSelectPart(partId, e.shiftKey);
        }
      };

      const onContextMenuDom = (e: MouseEvent) => {
        e.preventDefault();
      };

      const onDoubleClick = (e: MouseEvent) => {
        if (propsRef.current.tool === 'screw') return;
        updateNdc(e.clientX, e.clientY);
        raycaster.setFromCamera(_pointerNdc, camera);
        const meshes: THREE.Object3D[] = [];
        partNodes.forEach((g) => {
          const m = g.getObjectByName('main_mesh');
          if (m) meshes.push(m);
        });
        const hits = raycaster.intersectObjects(meshes, false);
        if (hits.length > 0) {
          const { partId } = resolveHitIds(hits[0].object);
          if (partId) {
            if (propsRef.current.onDoubleClickPart) {
              propsRef.current.onDoubleClickPart(partId);
            }
            const node = partNodes.get(partId);
            if (node) {
              node.updateWorldMatrix(true, true);
              const box = new THREE.Box3().setFromObject(node);
              const center = box.getCenter(new THREE.Vector3());
              const size = box.getSize(new THREE.Vector3());
              const dist = Math.max(0.85, size.length() * 1.65);
              const dir = camera.position.clone().sub(orbit.target);
              if (dir.lengthSq() < 0.01) dir.set(0.68, 0.42, 0.74);
              dir.normalize();
              startCameraTransition(center.clone().addScaledVector(dir, dist), center);
              return;
            }
          }
        }
        // Double-clicking a room wall or roof slope directly opens 3D wall/slope editing
        if (propsRef.current.room?.enabled) {
          const roomTargets: THREE.Object3D[] = [];
          roomRoot.traverse((obj) => {
            if (
              obj instanceof THREE.Mesh &&
              (obj.userData.raycastKind === 'room_wall' ||
                obj.userData.raycastKind === 'room_slope')
            ) {
              roomTargets.push(obj);
            }
          });
          if (roomTargets.length > 0) {
            const rHits = raycaster.intersectObjects(roomTargets, false);
            if (rHits.length > 0) {
              const hitObj = rHits[0].object;
              if (hitObj.userData.raycastKind === 'room_slope') {
                propsRef.current.onSelectPart(null, false);
                propsRef.current.onSelectRoomWall?.(null);
                propsRef.current.onSelectRoomSlope?.(
                  typeof hitObj.userData.slopeWallIndex === 'number'
                    ? hitObj.userData.slopeWallIndex
                    : null,
                  Boolean(hitObj.userData.isLegacySlope)
                );
                return;
              }
              if (
                hitObj.userData.raycastKind === 'room_wall' &&
                typeof hitObj.userData.wallIndex === 'number'
              ) {
                propsRef.current.onSelectPart(null, false);
                propsRef.current.onSelectRoomSlope?.(null, false);
                propsRef.current.onSelectRoomWall?.(hitObj.userData.wallIndex);
                return;
              }
            }
          }
        }
        // Double-click empty canvas -> Focus All
        const box = new THREE.Box3();
        partsRoot.updateWorldMatrix(true, true);
        if (partsRoot.children.length > 0) {
          box.setFromObject(partsRoot);
          const center = box.getCenter(new THREE.Vector3());
          const size = box.getSize(new THREE.Vector3());
          const dist = Math.max(1.8, size.length() * 1.2);
          startCameraTransition(
            new THREE.Vector3(
              center.x + dist * 0.68,
              center.y + dist * 0.42,
              center.z + dist * 0.74
            ),
            center
          );
        }
      };

      const onPointerLeave = () => {
        if (screwPreview.visible) {
          screwPreview.visible = false;
          setScrewHoverHud(null);
          requestRender();
        }
      };

      const dom = renderer.domElement;
      dom.addEventListener('pointerdown', onPointerDown);
      dom.addEventListener('pointermove', onPointerMove);
      dom.addEventListener('pointerup', onPointerUp);
      dom.addEventListener('pointercancel', onPointerCancel);
      dom.addEventListener('pointerleave', onPointerLeave);
      dom.addEventListener('contextmenu', onContextMenuDom);
      dom.addEventListener('dblclick', onDoubleClick);

      // Context loss protection
      const handleContextLost = (e: Event) => {
        e.preventDefault();
        setContextLost(true);
      };
      const handleContextRestored = () => {
        setContextLost(false);
        requestRender();
      };
      dom.addEventListener('webglcontextlost', handleContextLost);
      dom.addEventListener('webglcontextrestored', handleContextRestored);

      // Resize observer
      const resizeObserver = new ResizeObserver(() => {
        if (!container || disposed) return;
        const w = container.clientWidth || 1;
        const h = container.clientHeight || 1;
        const aspect = w / h;
        perspCamera.aspect = aspect;
        perspCamera.fov = h > w ? 48 : 42;
        perspCamera.updateProjectionMatrix();
        const halfH = (orthoCamera.top - orthoCamera.bottom) * 0.5;
        orthoCamera.left = -halfH * aspect;
        orthoCamera.right = halfH * aspect;
        orthoCamera.updateProjectionMatrix();
        updateCameraLimits();
        clampCameraToProjectBounds();
        renderer.setSize(w, h, false);
        if (composer) {
          composer.setSize(w, h);
          gtaoPass?.setSize(w, h);
          bloomPass?.setSize(w, h);
        }
        requestRender();
      });
      resizeObserver.observe(container);
      renderer.setSize(width, height, false);
      if (composer) {
        composer.setSize(width, height);
      }

      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }
      requestRender();

      return () => {
        disposed = true;
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        resizeObserver.disconnect();
        dom.removeEventListener('pointerdown', onPointerDown);
        dom.removeEventListener('pointermove', onPointerMove);
        dom.removeEventListener('pointerup', onPointerUp);
        dom.removeEventListener('pointercancel', onPointerCancel);
        dom.removeEventListener('pointerleave', onPointerLeave);
        dom.removeEventListener('contextmenu', onContextMenuDom);
        dom.removeEventListener('dblclick', onDoubleClick);
        dom.removeEventListener('webglcontextlost', handleContextLost);
        dom.removeEventListener('webglcontextrestored', handleContextRestored);

        transform.detach();
        transform.dispose();
        orbit.dispose();
        disposeObjectTree(partsRoot);
        disposeObjectTree(roomRoot);
        disposeObjectTree(guidesRoot);
        disposeObjectTree(jointZonesRoot);
        disposeObjectTree(ledRoot);
        disposeObjectTree(resizeHandlesRoot);
        disposeObjectTree(measureRoot);
        disposeObjectTree(measureLiveRoot);
        disposeObjectTree(p2pLiveRoot);
        disposeObjectTree(regionLiveRoot);
        disposeObjectTree(sectionFrameRoot);
        disposeObjectTree(autoConstructorRoot);
        disposeObjectTree(liveDragGuidesRoot);
        materials.dispose();
        floorGeo.dispose();
        floorMat.dispose();
        contactShadow.geometry.dispose();
        contactShadowMat.dispose();
        contactShadowTex.dispose();
        cycloramaDome.geometry.dispose();
        cycloramaMat.dispose();
        sectionHatchTex.dispose();
        ringGeo.dispose();
        ringMat.dispose();
        pinGeo.dispose();
        pinMat.dispose();
        envTextures.neutral.dispose();
        envTextures.warm.dispose();
        envTextures.dark.dispose();
        gtaoPass?.dispose();
        bloomPass?.dispose();
        outputPass?.dispose();
        composer?.dispose();
        composerTarget?.dispose();
        renderer.dispose();
        if (dom.parentNode === container) {
          container.removeChild(dom);
        }
        runtimeRef.current = null;
      };
    }, []);

    // Sync lighting preset + scene backdrop theme + Presentation Mode (Studio Render)
    useEffect(() => {
      const rt = runtimeRef.current;
      if (!rt) return;
      const cfg = LIGHTING_CONFIGS[props.lighting];
      const theme: SceneBackdropTheme = props.sceneTheme ?? 'studio_light';
      const isPres = Boolean(props.presentationMode);

      let bgColor = cfg.bg;
      let envBoost = 1;
      let keyBoost = 1;
      let rimBoost = 1;
      let exposureBoost = 0;

      if (theme === 'workshop_dark') {
        bgColor = isPres ? '#12151C' : '#161A22';
        envBoost = 0.88;
        keyBoost = 1.18;
        rimBoost = 1.45;
        exposureBoost = 0.04;
      } else if (theme === 'blueprint_sketch') {
        bgColor = '#F4F7FB';
        envBoost = 1.04;
        keyBoost = 0.96;
        rimBoost = 0.9;
      } else if (isPres) {
        bgColor = '#F1F3F6';
        envBoost = 1.12;
        keyBoost = 1.08;
        exposureBoost = 0.03;
      }

      rt.scene.background = new THREE.Color(bgColor);
      rt.scene.fog = new THREE.Fog(bgColor, isPres ? 11.5 : 9.5, isPres ? 34 : 28);

      // Sync thematic IBL reflection map & smooth Studio Cyclorama gradient backdrop
      if (theme === 'workshop_dark') {
        rt.scene.environment = rt.envTextures.dark;
        rt.cycloramaMat.uniforms.uTopColor.value.set(isPres ? '#0B0E14' : '#10141D');
        rt.cycloramaMat.uniforms.uHorizonColor.value.set(isPres ? '#1A202D' : '#1E2432');
        rt.cycloramaMat.uniforms.uBottomColor.value.set('#0E1218');
      } else if (theme === 'blueprint_sketch') {
        rt.scene.environment = rt.envTextures.neutral;
        rt.cycloramaMat.uniforms.uTopColor.value.set('#E2ECF8');
        rt.cycloramaMat.uniforms.uHorizonColor.value.set('#F5F8FC');
        rt.cycloramaMat.uniforms.uBottomColor.value.set('#EAF0F8');
      } else if (props.lighting === 'warm') {
        rt.scene.environment = rt.envTextures.warm;
        rt.cycloramaMat.uniforms.uTopColor.value.set(isPres ? '#E6DED2' : '#E9E2D6');
        rt.cycloramaMat.uniforms.uHorizonColor.value.set(isPres ? '#F6F1E9' : '#F4EFE7');
        rt.cycloramaMat.uniforms.uBottomColor.value.set('#E6DFD3');
      } else {
        rt.scene.environment = rt.envTextures.neutral;
        rt.cycloramaMat.uniforms.uTopColor.value.set(isPres ? '#DCE3ED' : '#E0E5ED');
        rt.cycloramaMat.uniforms.uHorizonColor.value.set(isPres ? '#F4F6FA' : '#F2F4F8');
        rt.cycloramaMat.uniforms.uBottomColor.value.set(isPres ? '#E2E6EE' : '#E5E9F0');
      }

      if (rt.gtaoPass) {
        rt.gtaoPass.blendIntensity = isPres ? 0.68 : 0.56;
      }
      if (rt.bloomPass) {
        rt.bloomPass.strength = props.ledUnderCabinet ? 0.25 : 0.14;
      }

      rt.scene.environmentIntensity = cfg.envIntensity * envBoost;
      rt.keyLight.color.set(cfg.keyColor);
      rt.keyLight.intensity = cfg.keyIntensity * keyBoost;
      rt.hemiLight.color.set(theme === 'workshop_dark' ? '#CBD5E1' : cfg.hemiSky);
      rt.hemiLight.groundColor.set(theme === 'workshop_dark' ? '#1E2430' : cfg.hemiGround);
      rt.hemiLight.intensity = cfg.hemiIntensity * (theme === 'workshop_dark' ? 0.72 : 1);
      rt.rimLight.color.set(theme === 'workshop_dark' ? '#E2E8F0' : cfg.rimColor);
      rt.rimLight.intensity = cfg.rimIntensity * rimBoost;
      rt.renderer.toneMappingExposure = cfg.exposure + exposureBoost;
      rt.softboxLights.forEach((sb, idx) => {
        const base = idx === 0 ? cfg.softboxIntensity : cfg.softboxIntensity * 0.65;
        sb.intensity = base * (isPres ? 1.25 : 1);
      });

      // Repaint metric floor grid to match theme & hide completely in Presentation Mode
      rt.gridHelper.visible = !isPres;
      const gridColorAttr = rt.gridHelper.geometry.getAttribute('color');
      if (gridColorAttr) {
        const majorCol = new THREE.Color(
          theme === 'workshop_dark'
            ? '#333C4D'
            : theme === 'blueprint_sketch'
              ? '#93C5FD'
              : '#B5BCC6'
        );
        const minorCol = new THREE.Color(
          theme === 'workshop_dark'
            ? '#232936'
            : theme === 'blueprint_sketch'
              ? '#DBEAFE'
              : '#D5DAE1'
        );
        // Three.js GridHelper writes center lines first (4 vertices per axis = 8 verts), then minor grid lines
        for (let i = 0; i < gridColorAttr.count; i++) {
          const c = i < 8 || i % 20 < 2 ? majorCol : minorCol;
          gridColorAttr.setXYZ(i, c.r, c.g, c.b);
        }
        gridColorAttr.needsUpdate = true;
      }

      // Grounding contact shadow feels richer in presentation studio mode, softer inside architectural room
      const inRoom = Boolean(props.room?.enabled);
      rt.contactShadow.position.y = inRoom ? 0.0024 : 0.0005;
      rt.contactShadowMat.opacity = inRoom
        ? isPres ? 0.44 : 0.34
        : isPres ? 0.9 : theme === 'workshop_dark' ? 0.55 : 0.75;

      // Hide CAD overlays cleanly in Presentation Mode
      rt.guidesRoot.visible = !isPres;
      rt.jointZonesRoot.visible = !isPres;
      rt.resizeHandlesRoot.visible = !isPres;
      rt.measureRoot.visible = !isPres;
      rt.measureLiveRoot.visible = !isPres;

      // Turntable auto-orbit in Presentation Mode (skipped on software WebGL for smoothness)
      const shouldAutoOrbit = Boolean(isPres && props.autoOrbit && !rt.isSoftwareGl);
      rt.orbit.autoRotate = shouldAutoOrbit;
      rt.orbit.autoRotateSpeed = 1.15;

      rt.requestRender();
    }, [props.lighting, props.sceneTheme, props.presentationMode, props.autoOrbit, props.ledUnderCabinet, props.room?.enabled]);

    // Sync saved 3D Tape Measure segments
    useEffect(() => {
      const rt = runtimeRef.current;
      if (!rt) return;
      disposeObjectTree(rt.measureRoot);
      rt.measureRoot.clear();
      for (const seg of props.measurements) {
        rt.measureRoot.add(buildMeasureVisual(seg.startMm, seg.endMm, '#0EA5E9'));
      }
      if (props.tool !== 'measure') {
        rt.clearPendingMeasure();
      }
      rt.requestRender();
    }, [props.measurements, props.tool]);

    // Sync exploded view & animated open-doors/drawers targets
    useEffect(() => {
      runtimeRef.current?.setExplodedTarget(props.explodedAmount);
    }, [props.explodedAmount]);

    useEffect(() => {
      runtimeRef.current?.setOpenTarget(props.openAmount);
    }, [props.openAmount]);

    // Invalidate custom material cache when warehouse catalog changes
    useEffect(() => {
      runtimeRef.current?.materials.invalidateCustomMaterials();
    }, [props.materialsVersion]);

    // Rebuild 3D Room / Alcove Shell, Sloped Attic Ceiling & Wall Obstacles
    useEffect(() => {
      const rt = runtimeRef.current;
      if (!rt) return;
      disposeObjectTree(rt.roomRoot);
      rt.roomRoot.clear();

      const room = props.room;
      if (!room || !room.enabled) {
        rt.requestRender();
        return;
      }

      buildArchitecturalRoom3D(rt.roomRoot, room, {
        selectedWallIndex: props.selectedRoomWallIndex,
        selectedSlopeWallIndex: props.selectedRoomSlopeWallIndex,
        selectedLegacySlope: props.selectedLegacySlope,
        roomEditMode: props.roomEditMode,
      });
      rt.requestRender();
    }, [
      props.room,
      props.selectedRoomWallIndex,
      props.selectedRoomSlopeWallIndex,
      props.selectedLegacySlope,
      props.roomEditMode,
    ]);

    // Incrementally sync 3D parts, outlines, fasteners & cabinet hardware (avoids tearing down untouched GPU geometries)
    useEffect(() => {
      const rt = runtimeRef.current;
      if (!rt) return;

      rt.materials.syncCustomTextures(props.customTextures);

      // Detach gizmo cleanly before updating scene graph (re-attached at end of effect)
      rt.transform.detach();
      rt.partBasePos.clear();
      rt.partBaseQuat.clear();
      rt.partExplodeDir.clear();
      rt.partOpenMeta.clear();

      // Pre-compute exact per-drawer full-extension travel distances (proportional to real box depth)
      const drawerTravelMap = computeDrawerSlideTravelMap(props.parts);
      const visiblePartIds = new Set<string>();

      // Compute centroid for natural radial exploded-view separation
      const centroid = new THREE.Vector3();
      if (props.parts.length > 0) {
        props.parts.forEach((p) => {
          centroid.x += p.position[0] * MM_TO_M;
          centroid.y += p.position[1] * MM_TO_M;
          centroid.z += p.position[2] * MM_TO_M;
        });
        centroid.divideScalar(props.parts.length);
      }

      // Group fasteners by partId
      const fastenersByPart = new Map<string, Fastener[]>();
      if (props.showFasteners) {
        for (const f of props.fasteners) {
          const list = fastenersByPart.get(f.partId) ?? [];
          list.push(f);
          fastenersByPart.set(f.partId, list);
        }
      }

      const activeStepPlan =
        props.assemblyStep > 0 && props.assemblyPlan
          ? props.assemblyPlan.steps.find((s) => s.step === props.assemblyStep) ?? null
          : null;
      const targetBaseIdSet = new Set<string>(
        activeStepPlan?.targetBasePartIds ?? []
      );

      // Lightweight neighbor fingerprint for parts that have interior-face machining (dado / System 32 / miters)
      const siblingCountByScope = new Map<string, number>();
      for (const p of props.parts) {
        if (p.hidden) continue;
        const scope = p.groupId ?? '__root__';
        siblingCountByScope.set(scope, (siblingCountByScope.get(scope) ?? 0) + 1);
      }

      const hwSignatureParts: string[] = [];

      for (const part of props.parts) {
        if (part.hidden) {
          continue;
        }
        const partStep =
          props.assemblyPlan?.partStepMap.get(part.id) ?? 1;
        if (props.assemblyStep > 0 && partStep > props.assemblyStep) {
          continue;
        }
        visiblePartIds.add(part.id);

        const basePos = new THREE.Vector3(
          part.position[0] * MM_TO_M,
          part.position[1] * MM_TO_M,
          part.position[2] * MM_TO_M
        );
        const baseQuat = getPartQuaternion(part);
        const dir = basePos.clone().sub(centroid);
        if (dir.lengthSq() < 0.0001) {
          dir.set(0, 0.2, 0);
        } else {
          dir.normalize().multiplyScalar(Math.min(1.4, basePos.distanceTo(centroid) + 0.35));
        }

        rt.partBasePos.set(part.id, basePos);
        rt.partBaseQuat.set(part.id, baseQuat);
        rt.partExplodeDir.set(part.id, dir);

        // Register animated kinematics for hinged doors and sliding drawers / cargo baskets
        const isDrawerLike =
          part.hardwareTag === 'drawer_front' ||
          part.hardwareTag === 'drawer_box' ||
          (part.drawerSlideType && part.drawerSlideType !== 'none') ||
          part.applianceModel === 'wire_cargo' ||
          /szuflad|cargo/i.test(part.name);

        if (part.hardwareTag === 'sliding_door') {
          const dirSign = part.slidingDirection === 'left' ? -1 : 1;
          const travelMm = part.slidingTravelMm ?? Math.round(part.width * 0.85);
          rt.partOpenMeta.set(part.id, {
            kind: 'sliding',
            slideDistM: travelMm * MM_TO_M * dirSign,
          });
        } else if (isDrawerLike) {
          rt.partOpenMeta.set(part.id, {
            kind: 'drawer',
            slideDistM: drawerTravelMap.get(part.id) ?? 0.34,
          });
        } else if (part.kind === 'door') {
          if (part.hingeSide === 'top') {
            const pivotY = (part.height * 0.5 - 2) * MM_TO_M;
            const pivotZ = (-part.depth * 0.5 + 2) * MM_TO_M;
            rt.partOpenMeta.set(part.id, {
              kind: 'door',
              axis: 'x',
              localPivot: new THREE.Vector3(0, pivotY, pivotZ),
              maxAngleRad: -THREE.MathUtils.degToRad(88),
              throwZ: 0.004,
            });
          } else {
            const hingeSide =
              part.hingeSide === 'left' || part.hingeSide === 'right'
                ? part.hingeSide
                : part.handleSide === 'left'
                  ? 'right'
                  : 'left';
            const isOverlay = part.hardwareTag !== 'door_inset';
            const edgeOffsetMm = isOverlay ? 3 : 0;
            const pivotX =
              (hingeSide === 'left'
                ? -part.width * 0.5 + edgeOffsetMm
                : part.width * 0.5 - edgeOffsetMm) * MM_TO_M;
            const pivotZ = (-part.depth * 0.5 + (isOverlay ? 3 : 1)) * MM_TO_M;
            rt.partOpenMeta.set(part.id, {
              kind: 'door',
              axis: 'y',
              localPivot: new THREE.Vector3(pivotX, 0, pivotZ),
              maxAngleRad: hingeSide === 'left' ? -THREE.MathUtils.degToRad(102) : THREE.MathUtils.degToRad(102),
              throwZ: isOverlay ? 0.004 : 0.001,
            });
          }
        }

        // Contribute to cabinet-hardware scene signature (doors/drawers/shelves/carcass boxes)
        hwSignatureParts.push(
          `${part.id}:${part.kind}:${part.hardwareTag ?? ''}:${part.drawerSlideType ?? ''}:${part.hingeSide ?? ''}:${part.handleStyle ?? ''}:${part.width}x${part.height}x${part.depth}@${part.position[0]},${part.position[1]},${part.position[2]}r${part.rotation[0]},${part.rotation[1]},${part.rotation[2]}`
        );

        // Compute deterministic bodyKey (excludes position/rotation & selection/outline state)
        const customTex = props.customTextures[part.materialId];
        const customTexSig = customTex
          ? `${customTex.length}:${customTex.slice(0, 24)}`
          : '';
        const hasMachining = Boolean(
          part.dadoGroove?.enabled ||
            part.ledGroove?.enabled ||
            part.system32ShelfHoles ||
            (part.miter45 &&
              (part.miter45.left || part.miter45.right || part.miter45.top || part.miter45.bottom))
        );
        const machiningScopeSig = hasMachining
          ? `${part.groupId ?? ''}:${siblingCountByScope.get(part.groupId ?? '__root__') ?? 0}:${Math.round(part.position[0])},${Math.round(part.position[1])}`
          : '';
        const {
          position: _pos,
          rotation: _rot,
          name: _name,
          locked: _locked,
          hidden: _hidden,
          ...geomProps
        } = part;
        const bodyKey = `${props.xrayMode ? '1' : '0'}|${props.materialsVersion}|${customTexSig}|${machiningScopeSig}|${JSON.stringify(geomProps)}`;

        const existingGroup = rt.partNodes.get(part.id);
        let group: THREE.Group;
        let geo: THREE.BufferGeometry;

        if (existingGroup && existingGroup.userData.bodyKey === bodyKey && existingGroup.userData.mainGeo) {
          // Reuse intact GPU geometry & material — zero BufferGeometry allocation or extrusion!
          group = existingGroup;
          geo = existingGroup.userData.mainGeo as THREE.BufferGeometry;
          group.position.copy(basePos);
          group.quaternion.copy(baseQuat);
        } else {
          // Dispose stale group if present, then build fresh geometry for this changed part only
          if (existingGroup) {
            rt.partsRoot.remove(existingGroup);
            disposeObjectTree(existingGroup);
            rt.partNodes.delete(part.id);
          }

          group = new THREE.Group();
          group.userData.partId = part.id;
          group.position.copy(basePos);
          group.quaternion.copy(baseQuat);

          const slidingTrackGroup =
            part.kind === 'profile' ? buildSlidingTrackGroup(part) : null;
          if (part.kind === 'appliance' || part.hardwareTag === 'leg' || slidingTrackGroup) {
            geo = new THREE.BoxGeometry(
              Math.max(10, part.width) * MM_TO_M,
              Math.max(10, part.height) * MM_TO_M,
              Math.max(10, part.depth) * MM_TO_M
            );
            const hitMat = new THREE.MeshBasicMaterial({
              transparent: true,
              opacity: 0,
              depthWrite: false,
            });
            const hitMesh = new THREE.Mesh(geo, hitMat);
            hitMesh.name = 'main_mesh';
            hitMesh.userData.partId = part.id;
            hitMesh.userData.raycastKind = 'part_mesh';
            hitMesh.userData.disposeMaterial = true;
            group.add(hitMesh);

            const detailGroup =
              part.kind === 'appliance'
                ? buildApplianceGroup(part)
                : part.hardwareTag === 'leg'
                  ? buildFurnitureLegGroup(part)
                  : slidingTrackGroup;
            if (detailGroup) {
              detailGroup.traverse((c) => {
                if (c instanceof THREE.Mesh) {
                  if (!c.userData.sharedMaterial) c.userData.disposeMaterial = true;
                  c.userData.partId = part.id;
                  c.userData.raycastKind = 'part_mesh';
                  c.castShadow = !props.xrayMode;
                  c.receiveShadow = true;
                }
              });
              group.add(detailGroup);
            }
          } else {
            geo = buildPartGeometry(part);
            const edgeMode =
              part.edgeBanding && part.edgeBanding.thicknessMm === 0
                ? 'raw'
                : 'banded';
            const mat = rt.materials.getMaterial(
              part.materialId,
              props.xrayMode,
              part.surfaceFinish ?? 'matte',
              edgeMode
            );
            const mesh = new THREE.Mesh(geo, mat);
            mesh.name = 'main_mesh';
            mesh.userData.partId = part.id;
            mesh.userData.raycastKind = 'part_mesh';
            mesh.castShadow = !props.xrayMode && part.materialId !== 'glass_clear';
            mesh.receiveShadow = true;
            group.add(mesh);

            // Cabinet door metallic handle / Tip-On strike plate
            const handleGroup = buildDoorHandleGroup(part);
            if (handleGroup) {
              handleGroup.traverse((c) => {
                if (c instanceof THREE.Mesh) {
                  if (!c.userData.sharedMaterial) c.userData.disposeMaterial = true;
                  c.userData.partId = part.id;
                }
              });
              group.add(handleGroup);
            }

            // Ø35 mm Concealed Cup Hinges (door-side recessed cup + flange)
            const hingesGroup = buildDoorHingesGroup(part);
            if (hingesGroup) {
              hingesGroup.traverse((c) => {
                if (c instanceof THREE.Mesh) {
                  if (!c.userData.sharedMaterial) c.userData.disposeMaterial = true;
                  c.userData.partId = part.id;
                }
              });
              group.add(hingesGroup);
            }

            // Sliding wardrobe door top guide carriages & bottom roller wheels
            const rollersGroup = buildSlidingDoorRollersGroup(part);
            if (rollersGroup) {
              rollersGroup.traverse((c) => {
                if (c instanceof THREE.Mesh) {
                  if (!c.userData.sharedMaterial) c.userData.disposeMaterial = true;
                  c.userData.partId = part.id;
                }
              });
              group.add(rollersGroup);
            }

            // Board Machining visual indicators (Interior-only Dado grooves, LED strips, System 32 Ø5mm holes & 45° miters)
            const machiningGroup = buildPartMachiningGroup(part, props.parts);
            if (machiningGroup) {
              machiningGroup.traverse((c) => {
                if (c instanceof THREE.Mesh || c instanceof THREE.InstancedMesh) {
                  if (!c.userData.sharedMaterial) c.userData.disposeMaterial = true;
                  c.userData.partId = part.id;
                }
              });
              group.add(machiningGroup);
            }

            // Perforated galvanized steel carpentry connector details (Ø5/Ø11 mm nail holes + stamped 45° stiffening rib)
            const connectorDetail = buildCarpentryConnectorDetailGroup(part);
            if (connectorDetail) {
              connectorDetail.traverse((c) => {
                if (c instanceof THREE.Mesh || c instanceof THREE.InstancedMesh) {
                  if (!c.userData.sharedMaterial) c.userData.disposeMaterial = true;
                  c.userData.partId = part.id;
                  c.userData.raycastKind = 'part_mesh';
                }
              });
              group.add(connectorDetail);
            }
          }

          group.userData.bodyKey = bodyKey;
          group.userData.mainGeo = geo;
          group.userData.outlineKey = '';
          group.userData.fastenersKey = '';
          rt.partsRoot.add(group);
          rt.partNodes.set(part.id, group);
        }

        // Incrementally update crisp architectural outline ONLY when selection/collision/assembly/xray state changes
        const isSelected =
          part.id === props.selectedPartId ||
          props.selectedPartIds.includes(part.id);
        const isColliding = props.collidingPartIds.has(part.id);
        const isActiveAssemblyStep = props.assemblyStep > 0 && partStep === props.assemblyStep;
        const isAssemblyTargetBase =
          props.assemblyStep > 0 && !isActiveAssemblyStep && targetBaseIdSet.has(part.id);
        const needsOutline =
          isSelected ||
          isColliding ||
          isActiveAssemblyStep ||
          isAssemblyTargetBase ||
          props.xrayMode;
        const nextOutlineKey = needsOutline
          ? `${isSelected ? 1 : 0}${isColliding ? 1 : 0}${isActiveAssemblyStep ? 1 : 0}${isAssemblyTargetBase ? 1 : 0}${props.xrayMode ? 1 : 0}`
          : 'none';

        if (group.userData.outlineKey !== nextOutlineKey) {
          const prevOutline = group.getObjectByName('outline_edges');
          if (prevOutline) {
            group.remove(prevOutline);
            disposeObjectTree(prevOutline);
          }
          if (needsOutline) {
            const edgesGeo = new THREE.EdgesGeometry(geo, 22);
            const edgesMat = new THREE.LineBasicMaterial({
              color: isColliding
                ? '#EF4444'
                : isSelected
                  ? '#F59E0B'
                  : isActiveAssemblyStep
                    ? '#10B981'
                    : isAssemblyTargetBase
                      ? '#38BDF8'
                      : '#4B5563',
              transparent:
                !isSelected && !isColliding && !isActiveAssemblyStep && !isAssemblyTargetBase,
              opacity:
                isSelected || isColliding || isActiveAssemblyStep || isAssemblyTargetBase
                  ? 1
                  : 0.35,
            });
            const edges = new THREE.LineSegments(edgesGeo, edgesMat);
            edges.name = 'outline_edges';
            edges.userData.disposeMaterial = true;
            group.add(edges);
          }
          group.userData.outlineKey = nextOutlineKey;
        }

        // Incrementally update attached fasteners ONLY when this part's visible fasteners or audit/selection changes
        const partFasteners = fastenersByPart.get(part.id) ?? [];
        const visibleFasteners: Array<{ f: Fastener; selected: boolean; status: string }> = [];
        for (const f of partFasteners) {
          if (props.assemblyStep > 0 && props.assemblyPlan && f.targetPartId) {
            const targetStep = props.assemblyPlan.partStepMap.get(f.targetPartId);
            if (targetStep && targetStep > props.assemblyStep) {
              continue;
            }
          }
          const audit = props.fastenerAuditMap.get(f.id);
          visibleFasteners.push({
            f,
            selected: f.id === props.selectedFastenerId,
            status: audit?.status ?? '',
          });
        }
        const nextFastenersKey =
          visibleFasteners.length === 0
            ? 'none'
            : visibleFasteners
                .map(
                  ({ f, selected, status }) =>
                    `${f.id}:${f.type}:${selected ? 1 : 0}:${status}:${f.localPosition.join(',')}:${f.localNormal.join(',')}`
                )
                .join('|');

        if (group.userData.fastenersKey !== nextFastenersKey) {
          const prevFasteners = group.getObjectByName('fasteners_container');
          if (prevFasteners) {
            group.remove(prevFasteners);
            disposeObjectTree(prevFasteners);
          }
          if (visibleFasteners.length > 0) {
            const fContainer = new THREE.Group();
            fContainer.name = 'fasteners_container';
            for (const { f, selected } of visibleFasteners) {
              const audit = props.fastenerAuditMap.get(f.id);
              const fGroup = buildFastenerGroup(f.type, selected, audit?.status);
              fGroup.position.set(
                f.localPosition[0] * MM_TO_M,
                f.localPosition[1] * MM_TO_M,
                f.localPosition[2] * MM_TO_M
              );
              const norm = new THREE.Vector3(
                f.localNormal[0],
                f.localNormal[1],
                f.localNormal[2]
              ).normalize();
              const q = new THREE.Quaternion().setFromUnitVectors(_upVec, norm);
              fGroup.quaternion.copy(q);
              fGroup.userData.fastenerId = f.id;
              fGroup.userData.partId = part.id;
              fGroup.userData.raycastKind = 'fastener';
              fGroup.traverse((c) => {
                if (c instanceof THREE.Mesh) {
                  c.userData.disposeMaterial = true;
                  c.userData.fastenerId = f.id;
                  c.userData.partId = part.id;
                  c.userData.raycastKind = 'fastener';
                }
              });
              fContainer.add(fGroup);
            }
            group.add(fContainer);
          }
          group.userData.fastenersKey = nextFastenersKey;
        }
      }

      // Dispose & remove ONLY parts that were deleted or hidden
      for (const [existingId, existingNode] of Array.from(rt.partNodes.entries())) {
        if (!visiblePartIds.has(existingId)) {
          rt.partsRoot.remove(existingNode);
          disposeObjectTree(existingNode);
          rt.partNodes.delete(existingId);
        }
      }

      // Rebuild carcass-mounted & articulated 3D hardware ONLY when visible parts/transforms changed
      const nextHwKey = hwSignatureParts.join('|');
      if (rt.partsRoot.userData.hardwareKey !== nextHwKey) {
        if (rt.hardwareRuntime) {
          rt.partsRoot.remove(rt.hardwareRuntime.root);
          disposeObjectTree(rt.hardwareRuntime.root);
          rt.hardwareRuntime = null;
        }
        const hwRuntime = buildCabinetHardwareScene(
          props.parts,
          rt.partBasePos,
          rt.partBaseQuat,
          rt.partExplodeDir,
          drawerTravelMap,
          visiblePartIds
        );
        rt.partsRoot.add(hwRuntime.root);
        rt.hardwareRuntime = hwRuntime;
        rt.partsRoot.userData.hardwareKey = nextHwKey;
      }

      // Apply current exploded & open-door/drawer transforms immediately after incremental sync
      rt.applyPartAnimations();

      // Fit directional shadow camera frustum tightly around furniture bounds for razor-sharp cabinet interior shadows
      if (props.parts.length > 0) {
        const bounds = new THREE.Box3();
        for (const p of props.parts) {
          const wb = getPartWorldBox(p);
          bounds.expandByPoint(
            new THREE.Vector3(wb.minX * MM_TO_M, wb.minY * MM_TO_M, wb.minZ * MM_TO_M)
          );
          bounds.expandByPoint(
            new THREE.Vector3(wb.maxX * MM_TO_M, wb.maxY * MM_TO_M, wb.maxZ * MM_TO_M)
          );
        }
        const center = bounds.getCenter(new THREE.Vector3());
        const size = bounds.getSize(new THREE.Vector3());
        // Full shadow frustum coverage up to 11.5 m (covers large sheds, gazebos & full kitchens without clipping)
        const halfExtent = Math.max(1.15, Math.min(11.5, size.length() * 0.68 + 0.4));
        rt.keyLight.target.position.copy(center);
        rt.keyLight.target.updateMatrixWorld();
        rt.keyLight.position.set(
          center.x + halfExtent * 1.55,
          center.y + halfExtent * 2.25,
          center.z + halfExtent * 1.65
        );
        rt.keyLight.shadow.camera.left = -halfExtent;
        rt.keyLight.shadow.camera.right = halfExtent;
        rt.keyLight.shadow.camera.top = halfExtent;
        rt.keyLight.shadow.camera.bottom = -halfExtent;
        rt.keyLight.shadow.camera.far = Math.max(16, halfExtent * 8);
        // Adaptive normalBias prevents peter-panning on 18mm cabinet boards & shadow acne on 10m sheds
        rt.keyLight.shadow.normalBias = THREE.MathUtils.clamp(halfExtent * 0.0032, 0.003, 0.018);
        rt.keyLight.shadow.updateMatrices?.(rt.keyLight);
        rt.keyLight.shadow.camera.updateProjectionMatrix();

        // Dynamically position studio RectAreaLight softboxes above/beside the project so they never clip inside tall builds!
        if (rt.softboxLights.length >= 2) {
          const overhead = rt.softboxLights[0];
          const sideFill = rt.softboxLights[1];
          const topY = bounds.max.y + Math.max(1.3, size.y * 0.65);
          overhead.width = Math.max(2.2, Math.min(6.5, size.x * 1.35));
          overhead.height = Math.max(1.2, Math.min(4.2, size.z * 1.35));
          overhead.position.set(center.x + 0.25, topY, center.z + Math.max(0.7, size.z * 0.5));
          overhead.lookAt(center.x, center.y, center.z);

          sideFill.width = Math.max(1.5, Math.min(4.5, size.z * 1.2 + 0.6));
          sideFill.height = Math.max(1.8, Math.min(4.0, size.y * 1.15 + 0.5));
          sideFill.position.set(
            bounds.min.x - Math.max(1.4, size.x * 0.65),
            center.y + size.y * 0.35,
            bounds.max.z + Math.max(1.2, size.z * 0.65)
          );
          sideFill.lookAt(center.x, center.y, center.z);
        }

        rt.updateProjectCameraBounds(bounds);
      } else {
        rt.updateProjectCameraBounds(null);
      }

      // Rebuild 3D Clearance Dimension Guides ("Prześwity w świetle") & Assembly Joint Contact Pins
      disposeObjectTree(rt.guidesRoot);
      rt.guidesRoot.clear();
      if (
        props.assemblyStep > 0 &&
        activeStepPlan &&
        activeStepPlan.jointPointsWorld.length > 0 &&
        props.explodedAmount < 0.01
      ) {
        const coreGeo = new THREE.SphereGeometry(0.011, 14, 14);
        const coreMat = new THREE.MeshBasicMaterial({
          color: '#10B981',
          depthTest: false,
          transparent: true,
          opacity: 0.95,
        });
        const haloGeo = new THREE.SphereGeometry(0.022, 14, 14);
        const haloMat = new THREE.MeshBasicMaterial({
          color: '#38BDF8',
          depthTest: false,
          transparent: true,
          opacity: 0.32,
          wireframe: true,
        });
        for (const pt of activeStepPlan.jointPointsWorld) {
          const marker = new THREE.Group();
          marker.position.set(pt[0] * MM_TO_M, pt[1] * MM_TO_M, pt[2] * MM_TO_M);
          const core = new THREE.Mesh(coreGeo, coreMat);
          core.renderOrder = 26;
          const halo = new THREE.Mesh(haloGeo, haloMat);
          halo.renderOrder = 25;
          marker.add(core, halo);
          rt.guidesRoot.add(marker);
        }
      }
      const hideClearancesForPrecisionTool =
        props.tool === 'measure' ||
        props.tool === 'screw' ||
        Boolean(props.p2pMoveActive) ||
        Boolean(props.fitPickActive) ||
        Boolean(props.roofTrimPickActive) ||
        Boolean(props.regionSelectPhase && props.regionSelectPhase !== 'idle');

      const staticLabels: BlueprintDimLabel[] = [];
      rt.staticBlueprintLabels = staticLabels;

      if (
        !hideClearancesForPrecisionTool &&
        props.showDimensions &&
        !props.presentationMode &&
        props.explodedAmount < 0.01
      ) {
        // 1. Selected part/group neighbor clearance lines ("Prześwity") with crisp clickable drafting labels
        if (props.clearances.length > 0 && props.selectedPartId) {
          const dirArrows: Record<ClearanceGuide['direction'], string> = {
            up: '↑',
            down: '↓',
            left: '←',
            right: '→',
            back: '↖',
          };
          for (const g of props.clearances) {
            const offsetMm: [number, number, number] =
              g.direction === 'up' || g.direction === 'down'
                ? [75, 0, 0]
                : g.direction === 'back'
                  ? [75, 0, 0]
                  : [0, 0, 85];
            addArchitecturalDimLine(
              rt.guidesRoot,
              staticLabels,
              g.startWorld,
              g.endWorld,
              offsetMm,
              `${dirArrows[g.direction]} ${g.distanceMm} mm`,
              0x0284c7,
              'gap',
              undefined,
              props.onSetClearanceDistance
                ? { partId: props.selectedPartId, guide: g }
                : undefined
            );
          }
        }

        // 2. Overall architectural blueprint perimeter dimensions (W × D × H like drafting on paper)
        if (props.parts.length > 0) {
          let minX = Infinity,
            maxX = -Infinity,
            minY = Infinity,
            maxY = -Infinity,
            minZ = Infinity,
            maxZ = -Infinity;
          for (const p of props.parts) {
            if (p.hidden) continue;
            const wb = getPartWorldBox(p);
            if (wb.minX < minX) minX = wb.minX;
            if (wb.maxX > maxX) maxX = wb.maxX;
            if (wb.minY < minY) minY = wb.minY;
            if (wb.maxY > maxY) maxY = wb.maxY;
            if (wb.minZ < minZ) minZ = wb.minZ;
            if (wb.maxZ > maxZ) maxZ = wb.maxZ;
          }
          if (Number.isFinite(minX)) {
            const totalW = Math.round(maxX - minX);
            const totalH = Math.round(maxY - minY);
            const totalD = Math.round(maxZ - minZ);
            const floorY = Math.max(4, minY);
            const margin = Math.max(140, Math.min(340, Math.max(totalW, totalD) * 0.08));

            if (totalW >= 20) {
              addArchitecturalDimLine(
                rt.guidesRoot,
                staticLabels,
                [minX, floorY, maxZ],
                [maxX, floorY, maxZ],
                [0, 0, margin],
                `${totalW} mm`,
                0x334155,
                'paper'
              );
            }
            if (totalD >= 20) {
              addArchitecturalDimLine(
                rt.guidesRoot,
                staticLabels,
                [maxX, floorY, minZ],
                [maxX, floorY, maxZ],
                [margin, 0, 0],
                `${totalD} mm`,
                0x334155,
                'paper'
              );
            }
            if (totalH >= 20) {
              addArchitecturalDimLine(
                rt.guidesRoot,
                staticLabels,
                [maxX, minY, minZ],
                [maxX, maxY, minZ],
                [margin, 0, 0],
                `${totalH} mm`,
                0x334155,
                'paper'
              );
            }
          }
        }
      }

      // Rebuild Live Emerald-Green "Joint X-Ray" Mounting Strips when Screw tool is active
      disposeObjectTree(rt.jointZonesRoot);
      rt.jointZonesRoot.clear();
      if (props.tool === 'screw' && props.explodedAmount < 0.01 && props.jointZones.length > 0) {
        for (const z of props.jointZones) {
          const stripGeo = new THREE.BoxGeometry(
            z.worldSize[0] * MM_TO_M,
            z.worldSize[1] * MM_TO_M,
            z.worldSize[2] * MM_TO_M
          );
          const stripMat = new THREE.MeshBasicMaterial({
            color: '#10B981',
            transparent: true,
            opacity: 0.34,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -2,
          });
          const stripMesh = new THREE.Mesh(stripGeo, stripMat);
          stripMesh.position.set(
            (z.worldCenter[0] + z.normalWorld[0] * 1.4) * MM_TO_M,
            (z.worldCenter[1] + z.normalWorld[1] * 1.4) * MM_TO_M,
            (z.worldCenter[2] + z.normalWorld[2] * 1.4) * MM_TO_M
          );
          stripMesh.userData.disposeMaterial = true;
          stripMesh.renderOrder = 995;
          rt.jointZonesRoot.add(stripMesh);

          const borderGeo = new THREE.EdgesGeometry(stripGeo);
          const borderMat = new THREE.LineBasicMaterial({
            color: '#34D399',
            transparent: true,
            opacity: 0.9,
          });
          const border = new THREE.LineSegments(borderGeo, borderMat);
          border.position.copy(stripMesh.position);
          border.userData.disposeMaterial = true;
          border.renderOrder = 996;
          rt.jointZonesRoot.add(border);
        }
      }

      // Update contact shadow size & elevation (sits cleanly ABOVE room floor y=0.0015 when room is enabled!)
      if (props.parts.length > 0) {
        const box = new THREE.Box3().setFromObject(rt.partsRoot);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const contactY = props.room?.enabled ? 0.0024 : 0.0005;
        rt.contactShadow.position.set(center.x, contactY, center.z);
        rt.contactShadow.scale.set(
          Math.max(0.6, size.x * 0.72),
          Math.max(0.5, size.z * 0.85),
          1
        );
        rt.contactShadow.visible = true;
      } else {
        rt.contactShadow.visible = false;
      }

      // Rebuild Under-Cabinet & Milled LED-Groove Warm 3000K Linear Strip Lighting when enabled
      disposeObjectTree(rt.ledRoot);
      rt.ledRoot.clear();
      if (props.ledUnderCabinet && props.explodedAmount < 0.01) {
        let ledLightBudget = rt.isSoftwareGl ? 0 : 4;
        const litPartIds = new Set<string>();

        const addLedStripAt = (
          lenM: number,
          widthM: number,
          posM: THREE.Vector3,
          quat: THREE.Quaternion | null,
          lightDropM: THREE.Vector3
        ) => {
          const g = new THREE.Group();
          // Recessed anodized aluminum channel housing
          const aluGeo = new THREE.BoxGeometry(lenM, 0.006, widthM + 0.004);
          const aluMat = new THREE.MeshStandardMaterial({
            color: '#C8CDD3',
            roughness: 0.32,
            metalness: 0.88,
          });
          const aluMesh = new THREE.Mesh(aluGeo, aluMat);
          aluMesh.userData.disposeMaterial = true;
          g.add(aluMesh);

          // Warm 3000K HDR milky polycarbonate LED diffuser (triggers subtle UnrealBloom glow!)
          const diffGeo = new THREE.BoxGeometry(Math.max(0.05, lenM - 0.008), 0.004, widthM);
          const diffMat = new THREE.MeshStandardMaterial({
            color: '#FFF6E0',
            emissive: '#FFC966',
            emissiveIntensity: 2.9,
            roughness: 0.2,
            toneMapped: false,
          });
          const diffMesh = new THREE.Mesh(diffGeo, diffMat);
          diffMesh.position.y = -0.002;
          diffMesh.userData.disposeMaterial = true;
          g.add(diffMesh);

          g.position.copy(posM);
          if (quat) g.quaternion.copy(quat);
          rt.ledRoot.add(g);

          if (ledLightBudget > 0) {
            // Continuous linear RectAreaLight bar casting authentic warm 3000K wash across worktop & backsplash
            const rectLight = new THREE.RectAreaLight('#FFD38A', 4.8, Math.max(0.16, lenM), 0.036);
            rectLight.position.copy(posM).add(lightDropM);
            if (quat) {
              rectLight.quaternion.copy(quat);
              rectLight.rotateX(-Math.PI / 2); // Aim emissive face straight downward (-Y in strip frame)
            } else {
              rectLight.lookAt(posM.x, posM.y - 1.0, posM.z + 0.08);
            }
            rt.ledRoot.add(rectLight);
            ledLightBudget--;
          }
        };

        // 1. Explicit milled LED grooves (`part.ledGroove?.enabled`)
        for (const p of props.parts) {
          if (p.hidden || !p.ledGroove?.enabled) continue;
          litPartIds.add(p.id);
          const lg = p.ledGroove;
          const q = getPartQuaternion(p);
          const center = new THREE.Vector3(p.position[0] * MM_TO_M, p.position[1] * MM_TO_M, p.position[2] * MM_TO_M);
          const isHorizontal = p.height <= p.width && p.height <= p.depth;
          if (isHorizontal) {
            const localY = -(p.height / 2 + 1) * MM_TO_M;
            const alongX = lg.edge === 'front' || lg.edge === 'back';
            const lenM = Math.max(0.12, ((alongX ? p.width : p.depth) - 24) * MM_TO_M);
            const localPos = new THREE.Vector3(
              lg.edge === 'left'
                ? (-p.width / 2 + lg.insetMm) * MM_TO_M
                : lg.edge === 'right'
                  ? (p.width / 2 - lg.insetMm) * MM_TO_M
                  : 0,
              localY,
              lg.edge === 'front'
                ? (p.depth / 2 - lg.insetMm) * MM_TO_M
                : lg.edge === 'back'
                  ? (-p.depth / 2 + lg.insetMm) * MM_TO_M
                  : 0
            );
            const worldPos = localPos.applyQuaternion(q).add(center);
            const stripQuat = q.clone();
            if (!alongX) {
              stripQuat.multiply(new THREE.Quaternion().setFromAxisAngle(_upVec, Math.PI / 2));
            }
            addLedStripAt(
              lenM,
              Math.max(0.008, lg.widthMm * MM_TO_M),
              worldPos,
              stripQuat,
              new THREE.Vector3(0, -0.04, 0.03)
            );
          }
        }

        // 2. Auto-detected hanging wall-cabinet bottoms without explicit ledGroove
        const ledCandidates = props.parts
          .filter((p) => !p.hidden && !litPartIds.has(p.id))
          .map((p) => ({ part: p, box: getPartWorldBox(p) }))
          .filter(
            ({ part, box }) =>
              part.kind !== 'door' &&
              part.kind !== 'profile' &&
              box.minY >= 460 &&
              part.height <= 60 &&
              part.width >= 260 &&
              part.depth >= 150
          )
          .sort((a, b) => b.part.width - a.part.width);

        for (const { part, box } of ledCandidates) {
          const stripLenM = Math.max(0.18, (part.width - 40) * MM_TO_M);
          const centerX = ((box.minX + box.maxX) / 2) * MM_TO_M;
          const underY = (box.minY - 3) * MM_TO_M;
          const stripZ = (box.minZ + (box.maxZ - box.minZ) * 0.35) * MM_TO_M;
          addLedStripAt(
            stripLenM,
            0.012,
            new THREE.Vector3(centerX, underY, stripZ),
            null,
            new THREE.Vector3(0, -0.04, 0.04)
          );
        }
      }

      // Rebuild Interactive 3D Face Resize Handles (when tool === 'resize' on selected part)
      disposeObjectTree(rt.resizeHandlesRoot);
      rt.resizeHandlesRoot.clear();
      if (
        props.tool === 'resize' &&
        props.selectedPartId &&
        props.explodedAmount < 0.01
      ) {
        const part = props.parts.find((p) => p.id === props.selectedPartId);
        if (part && !part.locked && !part.hidden) {
          const quat = getPartQuaternion(part);
          const centerM = new THREE.Vector3(
            part.position[0] * MM_TO_M,
            part.position[1] * MM_TO_M,
            part.position[2] * MM_TO_M
          );
          const faces: Array<{
            axis: 'x' | 'y' | 'z';
            sign: 1 | -1;
            offsetM: THREE.Vector3;
            color: string;
          }> = [
            { axis: 'x', sign: 1, offsetM: new THREE.Vector3((part.width / 2 + 24) * MM_TO_M, 0, 0), color: '#EF4444' },
            { axis: 'x', sign: -1, offsetM: new THREE.Vector3(-(part.width / 2 + 24) * MM_TO_M, 0, 0), color: '#EF4444' },
            { axis: 'y', sign: 1, offsetM: new THREE.Vector3(0, (part.height / 2 + 24) * MM_TO_M, 0), color: '#10B981' },
            { axis: 'y', sign: -1, offsetM: new THREE.Vector3(0, -(part.height / 2 + 24) * MM_TO_M, 0), color: '#10B981' },
            { axis: 'z', sign: 1, offsetM: new THREE.Vector3(0, 0, (part.depth / 2 + 24) * MM_TO_M), color: '#3B82F6' },
            { axis: 'z', sign: -1, offsetM: new THREE.Vector3(0, 0, -(part.depth / 2 + 24) * MM_TO_M), color: '#3B82F6' },
          ];
          for (const f of faces) {
            const worldPos = f.offsetM.clone().applyQuaternion(quat).add(centerM);
            const hGeo = new THREE.SphereGeometry(0.019, 14, 12);
            const hMat = new THREE.MeshBasicMaterial({
              color: f.color,
              depthTest: false,
            });
            const handle = new THREE.Mesh(hGeo, hMat);
            handle.position.copy(worldPos);
            handle.renderOrder = 999;
            handle.userData.disposeMaterial = true;
            handle.userData.resizeHandle = {
              partId: part.id,
              axis: f.axis,
              sign: f.sign,
            };
            rt.resizeHandlesRoot.add(handle);
          }
        }
      }

      // Attach TransformControls gizmo: use shared groupPivotProxy for cabinets/multi-selection
      // so rotating or moving transforms the ENTIRE cabinet/group as one rigid body!
      rt.activeGizmoMemberIds.clear();
      if (
        !props.presentationMode &&
        props.selectedPartId &&
        (props.tool === 'move' || props.tool === 'rotate') &&
        props.explodedAmount < 0.01
      ) {
        const activeIds =
          props.selectedPartIds.length > 0 && props.selectedPartIds.includes(props.selectedPartId)
            ? props.selectedPartIds
            : [props.selectedPartId];
        const unlockedParts = props.parts.filter(
          (p) => activeIds.includes(p.id) && !p.locked && !p.hidden && rt.partNodes.has(p.id)
        );

        const isRotateMode = props.tool === 'rotate';
        rt.transform.setMode(isRotateMode ? 'rotate' : 'translate');
        rt.transform.setTranslationSnap(
          !props.magneticSnap && props.snapMm > 0 ? props.snapMm * MM_TO_M : null
        );
        rt.transform.setRotationSnap(
          props.snapMm > 0 ? THREE.MathUtils.degToRad(15) : null
        );

        // On parametric cabinets in Rotate mode, keep only the clean green Y (horizontal) ring active
        // so users NEVER accidentally tip an entire kitchen cabinet onto its side on touchscreens!
        const lockToHorizontalY = Boolean(isRotateMode && props.isParametricCabinetSelected);
        rt.transform.showX = !lockToHorizontalY;
        rt.transform.showY = true;
        rt.transform.showZ = !lockToHorizontalY;

        if (unlockedParts.length > 1) {
          let minX = Infinity;
          let maxX = -Infinity;
          let minY = Infinity;
          let maxY = -Infinity;
          let minZ = Infinity;
          let maxZ = -Infinity;
          for (const p of unlockedParts) {
            const b = getPartWorldBox(p);
            minX = Math.min(minX, b.minX);
            maxX = Math.max(maxX, b.maxX);
            minY = Math.min(minY, b.minY);
            maxY = Math.max(maxY, b.maxY);
            minZ = Math.min(minZ, b.minZ);
            maxZ = Math.max(maxZ, b.maxZ);
            rt.activeGizmoMemberIds.add(p.id);
          }
          rt.groupPivotProxy.position.set(
            ((minX + maxX) / 2) * MM_TO_M,
            ((minY + maxY) / 2) * MM_TO_M,
            ((minZ + maxZ) / 2) * MM_TO_M
          );
          rt.groupPivotProxy.quaternion.identity();
          rt.groupPivotProxy.rotation.set(0, 0, 0);
          rt.groupPivotProxy.scale.set(1, 1, 1);
          rt.groupPivotProxy.userData.isGroupPivot = true;
          rt.groupPivotProxy.userData.memberIds = unlockedParts.map((p) => p.id);
          rt.transform.attach(rt.groupPivotProxy);
        } else if (unlockedParts.length === 1) {
          const singleNode = rt.partNodes.get(unlockedParts[0].id);
          if (singleNode) {
            rt.activeGizmoMemberIds.add(unlockedParts[0].id);
            rt.transform.attach(singleNode);
          }
        }
      }

      if (props.tool !== 'screw') {
        rt.screwPreview.visible = false;
        setScrewHoverHud(null);
      }

      rt.requestRender();
    }, [
      props.parts,
      props.fasteners,
      props.selectedPartId,
      props.selectedPartIds,
      props.selectedFastenerId,
      props.tool,
      props.snapMm,
      props.magneticSnap,
      props.showDimensions,
      props.xrayMode,
      props.showFasteners,
      props.ledUnderCabinet,
      props.explodedAmount,
      props.assemblyStep,
      props.assemblyPlan,
      props.materialsVersion,
      props.customTextures,
      props.collidingPartIds,
      props.fastenerAuditMap,
      props.clearances,
      props.jointZones,
      props.isParametricCabinetSelected,
      props.presentationMode,
      props.p2pMoveActive,
      props.fitPickActive,
      props.roofTrimPickActive,
      props.regionSelectPhase,
    ]);

    // Sync Perspective vs Orthographic CAD camera projection
    useEffect(() => {
      const rt = runtimeRef.current;
      if (!rt) return;
      rt.setProjection(props.cameraProjection ?? 'perspective');
    }, [props.cameraProjection]);

    // Sync Point-to-Point Move anchor marker & clear when deactivated
    useEffect(() => {
      const rt = runtimeRef.current;
      if (!rt) return;
      disposeObjectTree(rt.p2pLiveRoot);
      rt.p2pLiveRoot.clear();
      if (props.p2pMoveActive && props.p2pAnchorMm) {
        rt.p2pLiveRoot.add(buildSnapReticle(props.p2pAnchorMm, '#10B981', 'corner'));
      }
      if (
        !props.p2pMoveActive &&
        !props.roofTrimPickActive &&
        !props.fitPickActive &&
        (!props.regionSelectPhase || props.regionSelectPhase === 'idle' || props.regionSelectPhase === 'ready')
      ) {
        rt.renderer.domElement.style.cursor = '';
      } else if (
        props.roofTrimPickActive ||
        props.fitPickActive ||
        props.regionSelectPhase === 'pick_a' ||
        props.regionSelectPhase === 'pick_b' ||
        props.regionSelectPhase === 'pick_poly'
      ) {
        rt.renderer.domElement.style.cursor = 'crosshair';
      } else if (props.regionSelectPhase === 'pick_part') {
        rt.renderer.domElement.style.cursor = 'pointer';
      }
      rt.requestRender();
    }, [
      props.p2pMoveActive,
      props.p2pAnchorMm,
      props.roofTrimPickActive,
      props.fitPickActive,
      props.regionSelectPhase,
    ]);

    // Sync Live 3D Region Selection preview (Corner A / Polygon Draft / Finalized 3D area or polygon)
    useEffect(() => {
      const rt = runtimeRef.current;
      if (!rt) return;
      disposeObjectTree(rt.regionLiveRoot);
      rt.regionLiveRoot.clear();
      if (props.regionSelectPhase && props.regionSelectPhase !== 'idle') {
        if (props.regionSelection) {
          rt.regionLiveRoot.add(
            buildRegion3DPreviewGroup(props.regionSelection, props.regionSelection.pointA)
          );
        } else if (props.regionSelectPhase === 'pick_poly') {
          const polyPts = props.regionPolyPoints ?? [];
          if (polyPts.length > 0) {
            rt.regionLiveRoot.add(
              buildRegion3DPolyDraftGroup(polyPts, props.regionPolyNormals ?? [], null)
            );
          }
        } else if (props.regionPointA) {
          rt.regionLiveRoot.add(buildSnapReticle(props.regionPointA, '#10B981', 'corner'));
        }
      }
      rt.requestRender();
    }, [
      props.regionSelectPhase,
      props.regionPointA,
      props.regionPolyPoints,
      props.regionPolyNormals,
      props.regionSelection,
    ]);

    // Sync Live 3D Auto-Konstruktor Diagnostic Markers & Translucent Emerald Fix Ghost Previews
    useEffect(() => {
      const rt = runtimeRef.current;
      if (!rt) return;
      disposeObjectTree(rt.autoConstructorRoot);
      rt.autoConstructorRoot.clear();

      const showMarkers =
        Boolean(props.autoConstructorOverlay) &&
        !props.presentationMode &&
        props.explodedAmount < 0.01;
      const markers = props.autoConstructorMarkers ?? [];
      const ghostParts = props.previewAutoFixParts ?? [];

      if (showMarkers && markers.length > 0) {
        const palette: Record<StructuralMarkerBox['color'], { fill: string; edge: string }> = {
          red: { fill: '#EF4444', edge: '#F87171' },
          amber: { fill: '#F59E0B', edge: '#FBBF24' },
          emerald: { fill: '#10B981', edge: '#34D399' },
        };
        for (const m of markers) {
          const sx = Math.max(0.02, (m.maxX - m.minX) * MM_TO_M);
          const sy = Math.max(0.02, (m.maxY - m.minY) * MM_TO_M);
          const sz = Math.max(0.02, (m.maxZ - m.minZ) * MM_TO_M);
          const cx = ((m.minX + m.maxX) / 2) * MM_TO_M;
          const cy = ((m.minY + m.maxY) / 2) * MM_TO_M;
          const cz = ((m.minZ + m.maxZ) / 2) * MM_TO_M;
          const col = palette[m.color];

          const boxGeo = new THREE.BoxGeometry(sx, sy, sz);
          const fillMat = new THREE.MeshBasicMaterial({
            color: col.fill,
            transparent: true,
            opacity: 0.12,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -1,
          });
          const fillMesh = new THREE.Mesh(boxGeo, fillMat);
          fillMesh.position.set(cx, cy, cz);
          fillMesh.renderOrder = 992;
          fillMesh.userData.disposeMaterial = true;
          rt.autoConstructorRoot.add(fillMesh);

          const edgeGeo = new THREE.EdgesGeometry(boxGeo);
          const edgeMat = new THREE.LineBasicMaterial({
            color: col.edge,
            transparent: true,
            opacity: 0.9,
          });
          const edgeLines = new THREE.LineSegments(edgeGeo, edgeMat);
          edgeLines.position.set(cx, cy, cz);
          edgeLines.renderOrder = 993;
          edgeLines.userData.disposeMaterial = true;
          rt.autoConstructorRoot.add(edgeLines);
        }
      }

      if (!props.presentationMode && ghostParts.length > 0) {
        for (const spec of ghostParts) {
          const tempPart: FurniturePart = { ...spec, id: '__ac_ghost__' };
          const geo = buildPartGeometry(tempPart);
          const mat = new THREE.MeshBasicMaterial({
            color: '#10B981',
            transparent: true,
            opacity: 0.38,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -2,
          });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.position.set(
            spec.position[0] * MM_TO_M,
            spec.position[1] * MM_TO_M,
            spec.position[2] * MM_TO_M
          );
          mesh.quaternion.copy(getPartQuaternion(tempPart));
          mesh.renderOrder = 994;
          mesh.userData.disposeMaterial = true;
          rt.autoConstructorRoot.add(mesh);

          const edgeGeo = new THREE.EdgesGeometry(geo);
          const edgeMat = new THREE.LineBasicMaterial({
            color: '#34D399',
            transparent: true,
            opacity: 0.98,
          });
          const edges = new THREE.LineSegments(edgeGeo, edgeMat);
          edges.position.copy(mesh.position);
          edges.quaternion.copy(mesh.quaternion);
          edges.renderOrder = 995;
          edges.userData.disposeMaterial = true;
          rt.autoConstructorRoot.add(edges);
        }
      }

      rt.requestRender();
    }, [
      props.autoConstructorOverlay,
      props.autoConstructorMarkers,
      props.previewAutoFixParts,
      props.presentationMode,
      props.explodedAmount,
    ]);

    // Sync Live 3D Section Plane clipping (X / Y / Z) across parts & room meshes + visual cutting frame
    useEffect(() => {
      const rt = runtimeRef.current;
      if (!rt) return;
      const sp = props.sectionPlane;
      disposeObjectTree(rt.sectionFrameRoot);
      rt.sectionFrameRoot.clear();

      const applyClippingToTree = (root: THREE.Object3D, planes: THREE.Plane[] | null) => {
        root.traverse((obj) => {
          if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments || obj instanceof THREE.Line) {
            const mat = obj.material;
            if (Array.isArray(mat)) {
              for (const m of mat) {
                if (m && 'clippingPlanes' in m) {
                  m.clippingPlanes = planes;
                  m.clipShadows = Boolean(planes && planes.length > 0);
                  m.needsUpdate = true;
                }
              }
            } else if (mat && 'clippingPlanes' in mat) {
              mat.clippingPlanes = planes;
              mat.clipShadows = Boolean(planes && planes.length > 0);
              mat.needsUpdate = true;
            }
          }
        });
      };

      if (!sp || !sp.enabled) {
        applyClippingToTree(rt.partsRoot, null);
        applyClippingToTree(rt.roomRoot, null);
        rt.requestRender();
        return;
      }

      const offsetM = sp.offsetMm * MM_TO_M;
      const dirSign = sp.invert ? 1 : -1;
      if (sp.axis === 'x') {
        rt.clipPlane.set(new THREE.Vector3(dirSign, 0, 0), -dirSign * offsetM);
      } else if (sp.axis === 'y') {
        rt.clipPlane.set(new THREE.Vector3(0, dirSign, 0), -dirSign * offsetM);
      } else {
        rt.clipPlane.set(new THREE.Vector3(0, 0, dirSign), -dirSign * offsetM);
      }

      const planes = [rt.clipPlane];
      applyClippingToTree(rt.partsRoot, planes);
      applyClippingToTree(rt.roomRoot, planes);

      // Build subtle translucent amber section plane frame + SOLID STENCIL SECTION CAPS!
      rt.partsRoot.updateWorldMatrix(true, true);
      const box = new THREE.Box3();
      if (rt.partsRoot.children.length > 0) {
        box.setFromObject(rt.partsRoot);
      } else {
        box.set(new THREE.Vector3(-0.6, 0, -0.4), new THREE.Vector3(0.6, 1.2, 0.4));
      }
      box.expandByScalar(0.18);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());

      let planeW = Math.max(0.8, size.x);
      let planeH = Math.max(0.8, size.y);
      if (sp.axis === 'x') {
        planeW = Math.max(0.8, size.z);
        planeH = Math.max(0.8, size.y);
      } else if (sp.axis === 'y') {
        planeW = Math.max(0.8, size.x);
        planeH = Math.max(0.8, size.z);
      }

      // 1. Solid Stencil Section Cap pass (fills sliced boards/beams with hatched wood cross-section instead of hollow boxes!)
      if (!props.xrayMode) {
        const backStencilMat = new THREE.MeshBasicMaterial({
          depthWrite: false,
          depthTest: false,
          colorWrite: false,
          stencilWrite: true,
          stencilFunc: THREE.AlwaysStencilFunc,
          side: THREE.BackSide,
          stencilFail: THREE.IncrementWrapStencilOp,
          stencilZFail: THREE.IncrementWrapStencilOp,
          stencilZPass: THREE.IncrementWrapStencilOp,
          clippingPlanes: planes,
        });
        const frontStencilMat = new THREE.MeshBasicMaterial({
          depthWrite: false,
          depthTest: false,
          colorWrite: false,
          stencilWrite: true,
          stencilFunc: THREE.AlwaysStencilFunc,
          side: THREE.FrontSide,
          stencilFail: THREE.DecrementWrapStencilOp,
          stencilZFail: THREE.DecrementWrapStencilOp,
          stencilZPass: THREE.DecrementWrapStencilOp,
          clippingPlanes: planes,
        });

        let firstStencilMesh = true;
        rt.partsRoot.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.name === 'main_mesh' && obj.visible) {
            const backMesh = new THREE.Mesh(obj.geometry, backStencilMat);
            backMesh.matrixAutoUpdate = false;
            backMesh.matrix.copy(obj.matrixWorld);
            backMesh.renderOrder = 50;
            backMesh.userData.sharedGeometry = true;
            backMesh.userData.disposeMaterial = firstStencilMesh;

            const frontMesh = new THREE.Mesh(obj.geometry, frontStencilMat);
            frontMesh.matrixAutoUpdate = false;
            frontMesh.matrix.copy(obj.matrixWorld);
            frontMesh.renderOrder = 50;
            frontMesh.userData.sharedGeometry = true;
            frontMesh.userData.disposeMaterial = firstStencilMesh;
            firstStencilMesh = false;

            rt.sectionFrameRoot.add(backMesh, frontMesh);
          }
        });

        if (firstStencilMesh) {
          backStencilMat.dispose();
          frontStencilMat.dispose();
        } else {
          const capGeo = new THREE.PlaneGeometry(planeW * 1.15, planeH * 1.15);
          const capMat = new THREE.MeshStandardMaterial({
            color: '#E7C89E',
            map: rt.sectionHatchTex,
            roughness: 0.72,
            metalness: 0.04,
            side: THREE.DoubleSide,
            stencilWrite: true,
            stencilRef: 0,
            stencilFunc: THREE.NotEqualStencilFunc,
            stencilFail: THREE.ZeroStencilOp,
            stencilZFail: THREE.ZeroStencilOp,
            stencilZPass: THREE.ZeroStencilOp,
          });
          const capMesh = new THREE.Mesh(capGeo, capMat);
          capMesh.renderOrder = 51;
          capMesh.userData.disposeMaterial = true;
          if (sp.axis === 'x') {
            capMesh.rotation.y = Math.PI / 2;
            capMesh.position.set(offsetM, center.y, center.z);
          } else if (sp.axis === 'y') {
            capMesh.rotation.x = Math.PI / 2;
            capMesh.position.set(center.x, offsetM, center.z);
          } else {
            capMesh.position.set(center.x, center.y, offsetM);
          }
          rt.sectionFrameRoot.add(capMesh);
        }
      }

      // 2. Subtle amber section frame indicator
      const quadGeo = new THREE.PlaneGeometry(planeW, planeH);
      const quadMat = new THREE.MeshBasicMaterial({
        color: '#F59E0B',
        transparent: true,
        opacity: 0.06,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const quadMesh = new THREE.Mesh(quadGeo, quadMat);
      quadMesh.userData.disposeMaterial = true;

      const borderGeo = new THREE.EdgesGeometry(quadGeo);
      const borderMat = new THREE.LineBasicMaterial({
        color: '#F59E0B',
        transparent: true,
        opacity: 0.85,
      });
      const borderLines = new THREE.LineSegments(borderGeo, borderMat);
      borderLines.userData.disposeMaterial = true;

      const frameGrp = new THREE.Group();
      frameGrp.add(quadMesh, borderLines);
      if (sp.axis === 'x') {
        frameGrp.rotation.y = Math.PI / 2;
        frameGrp.position.set(offsetM, center.y, center.z);
      } else if (sp.axis === 'y') {
        frameGrp.rotation.x = Math.PI / 2;
        frameGrp.position.set(center.x, offsetM, center.z);
      } else {
        frameGrp.position.set(center.x, center.y, offsetM);
      }
      rt.sectionFrameRoot.add(frameGrp);
      rt.requestRender();
    }, [
      props.sectionPlane,
      props.parts,
      props.room,
      props.materialsVersion,
      props.xrayMode,
    ]);

    return (
      <div className="relative w-full h-full overflow-hidden">
        <div ref={mountRef} className="w-full h-full canvas-touch-lock" />
        {/* Live 3D Rotation Degree HUD */}
        {rotateHud && (
          <div className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 rounded-xl border border-amber-400/60 bg-[#101216]/95 px-3.5 py-1.5 text-xs shadow-2xl whitespace-nowrap">
            <span className="font-medium text-zinc-300">{rotateHud.title}</span>
            <span className="font-mono-num font-bold text-amber-300">{rotateHud.angles}</span>
          </div>
        )}
        {/* Live 3D Face Resize HUD near cursor */}
        {resizeHud && (
          <div
            style={{
              left: Math.min(Math.max(12, resizeHud.x + 16), window.innerWidth - 220),
              top: Math.max(12, resizeHud.y - 36),
            }}
            className="pointer-events-none absolute z-20 rounded-lg border border-amber-500/70 bg-[#141518]/95 px-2.5 py-1 text-xs font-semibold font-mono-num text-amber-300 shadow-lg whitespace-nowrap"
          >
            {resizeHud.label}
          </div>
        )}
        {/* Live Green/Red Screw Target HUD near cursor */}
        {props.tool === 'screw' && screwHoverHud && (
          <div
            style={{
              left: Math.min(Math.max(12, screwHoverHud.x + 16), window.innerWidth - 250),
              top: Math.max(12, screwHoverHud.y - 38),
            }}
            className={`pointer-events-none absolute z-20 flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold shadow-lg whitespace-nowrap ${
              screwHoverHud.feedback.status === 'ok'
                ? 'border-emerald-500/60 bg-emerald-950/95 text-emerald-100'
                : 'border-red-500/60 bg-red-950/95 text-red-100'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                screwHoverHud.feedback.status === 'ok' ? 'bg-emerald-400' : 'bg-red-400'
              }`}
            />
            <span>
              {screwHoverHud.feedback.status === 'ok'
                ? `Trafia: ${screwHoverHud.feedback.targetPartName} (${screwHoverHud.feedback.embedDepthMm ?? 18} mm)`
                : screwHoverHud.feedback.status === 'through'
                  ? `Przelot przez: ${screwHoverHud.feedback.targetPartName}`
                  : 'Powietrze — brak płyty za ścianką'}
            </span>
          </div>
        )}
        {/* Fixed-Pixel Screen-Space Projected 3D Tape Measure Labels (Always Razor Sharp at Any Zoom) */}
        <div
          ref={measureOverlayRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
        />
        {/* Inline Clickable 3D Clearance Distance Editor Popover */}
        {activeClearanceEdit && props.onSetClearanceDistance && (
          <form
            onSubmit={(ev) => {
              ev.preventDefault();
              const parsed = Number(activeClearanceEdit.value);
              if (!Number.isNaN(parsed) && parsed >= 0) {
                props.onSetClearanceDistance?.(
                  activeClearanceEdit.partId,
                  activeClearanceEdit.guide,
                  Math.max(0, Math.min(5000, Math.round(parsed)))
                );
              }
              setActiveClearanceEdit(null);
            }}
            onPointerDown={(ev) => ev.stopPropagation()}
            style={{
              left: Math.min(
                Math.max(12, activeClearanceEdit.x - 115),
                Math.max(12, window.innerWidth - 252)
              ),
              top: Math.min(
                Math.max(12, activeClearanceEdit.y - 68),
                Math.max(12, window.innerHeight - 190)
              ),
            }}
            className="absolute z-30 w-[236px] rounded-xl border border-sky-500/70 bg-[#141518] p-2.5 text-zinc-100 shadow-2xl space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-sky-300 truncate">
                Prześwit → {activeClearanceEdit.guide.targetName}
              </span>
              <button
                type="button"
                onClick={() => setActiveClearanceEdit(null)}
                className="flex h-6 w-6 items-center justify-center rounded text-zinc-400 hover:bg-zinc-800 hover:text-white cursor-pointer shrink-0"
                aria-label="Zamknij edycję prześwitu"
              >
                ×
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                autoFocus
                value={activeClearanceEdit.value}
                onChange={(ev) =>
                  setActiveClearanceEdit((prev) =>
                    prev ? { ...prev, value: ev.target.value } : null
                  )
                }
                onKeyDown={(ev) => {
                  if (ev.key === 'Backspace' || ev.key === 'Delete') {
                    ev.stopPropagation();
                  } else if (ev.key === 'Escape') {
                    ev.stopPropagation();
                    setActiveClearanceEdit(null);
                  }
                }}
                className="w-full min-w-0 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-mono-num text-white focus:border-sky-400 focus:outline-none"
              />
              <span className="text-[11px] font-mono-num text-zinc-400 shrink-0">mm</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  props.onSetClearanceDistance?.(
                    activeClearanceEdit.partId,
                    activeClearanceEdit.guide,
                    0
                  );
                  setActiveClearanceEdit(null);
                }}
                className="flex-1 min-h-[32px] rounded-lg border border-zinc-700 bg-zinc-900 px-2 text-[11px] font-medium text-zinc-200 hover:border-sky-500/60 hover:text-sky-200 whitespace-nowrap cursor-pointer"
              >
                0 mm (na styk)
              </button>
              <button
                type="submit"
                className="min-h-[32px] rounded-lg bg-sky-500 px-3 text-[11px] font-semibold text-zinc-950 hover:bg-sky-400 whitespace-nowrap cursor-pointer"
              >
                Zastosuj
              </button>
            </div>
            <p className="text-[10px] text-zinc-400 leading-tight">
              {activeClearanceEdit.guide.isSameGroup
                ? 'Przesunie tylko tę płytę wewnątrz modułu.'
                : 'Przesunie zaznaczony moduł / płytę względem celu.'}
            </p>
          </form>
        )}
        {contextLost && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#EAECEF] p-6">
            <div className="max-w-sm rounded-xl bg-[#141518] px-6 py-5 text-center text-zinc-100 shadow-lg">
              <p className="text-sm font-semibold">Utracono kontekst graficzny WebGL</p>
              <p className="mt-1.5 text-xs text-zinc-400">
                Przeglądarka wstrzymała renderowanie 3D. Odśwież widok, aby przywrócić scenę.
              </p>
            </div>
          </div>
        )}
      </div>
    );
  }
)
);
Viewport3D.displayName = 'Viewport3D';
