import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { FurnitureProject, getMaterialMeta, MaterialId } from '../types/furniture';
import {
  buildApplianceGroup,
  buildDoorHandleGroup,
  buildFastenerGroup,
  buildPartGeometry,
  MM_TO_M,
} from './geometry';
import {
  buildCarpentryConnectorDetailGroup,
  buildDoorHingeCupsGroup,
  buildFurnitureLegGroup,
  buildSlidingDoorRollersGroup,
  buildSlidingTrackGroup,
} from './hardware3D';
import { buildArchitecturalRoom3D } from './roomMesh3D';
import {
  buildPhotoMapsFromImage,
  generateAbsEdgeBandPBR,
  generateOsbEdge,
  generatePlywoodEdge,
  generateProceduralWoodPBR,
  generateRawChipboardEdgePBR,
  getPhotoPbrProfile,
  heightToNormalCanvas,
  hexToRgbTuple,
} from './materials';

import texOsbUrl from '../assets/images/tex_osb3_board_1795690459304.webp';
import texOakUrl from '../assets/images/tex_oak_craft_1795344820546.webp';
import texWalnutUrl from '../assets/images/tex_walnut_wood_1795344821285.webp';
import texBirchUrl from '../assets/images/tex_birch_plywood_1795344820360.webp';
import texConcreteUrl from '../assets/images/tex_concrete_top_1795344822022.webp';
import texGalvUrl from '../assets/images/tex_steel_galv_1795344820306.webp';

export type Export3DFormat = 'glb' | 'obj' | 'stl';

export interface Export3DOptions {
  /** Include architectural room (walls, floor, ceiling, slopes, doors/windows) in GLB/OBJ export */
  includeRoom?: boolean;
  /** Include 3D fasteners (screws, confirmat, minifix, dowels) in export */
  includeFasteners?: boolean;
}

const EXPORT_PHOTO_URLS: Partial<Record<MaterialId, string>> = {
  osb3: texOsbUrl,
  oak_craft: texOakUrl,
  walnut: texWalnutUrl,
  birch_plywood: texBirchUrl,
  concrete_top: texConcreteUrl,
  steel_galv: texGalvUrl,
};

function sanitizeFileName(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'projekt-stolarz3d';
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

interface ExportPbrBundle {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalScale: number;
}

function createExportTex(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  tileX = 1,
  tileY = tileX
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(tileX, tileY);
  tex.needsUpdate = true;
  return tex;
}

/** Loads a bundled JPEG texture and derives full PBR Albedo + Normal + Roughness maps for GLB export */
function loadPhotoPbrBundle(
  matId: MaterialId,
  url: string
): Promise<ExportPbrBundle | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const profile = getPhotoPbrProfile(matId);
        const { albedoCanvas, normalCanvas, roughnessCanvas } =
          buildPhotoMapsFromImage(img, profile, 512, 256);
        resolve({
          map: createExportTex(albedoCanvas, true, profile.tileScale),
          normalMap: createExportTex(normalCanvas, false, profile.tileScale),
          roughnessMap: createExportTex(roughnessCanvas, false, profile.tileScale),
          normalScale: profile.normalScale,
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function createProceduralWoodPbrBundle(baseHex: string, seed: number): ExportPbrBundle {
  const rgb = hexToRgbTuple(baseHex);
  const set = generateProceduralWoodPBR(rgb, seed, 256);
  const normalCanvas = heightToNormalCanvas(set.height, 1.2);
  return {
    map: createExportTex(set.albedo, true, 1.2),
    normalMap: createExportTex(normalCanvas, false, 1.2),
    roughnessMap: createExportTex(set.roughness, false, 1.2),
    normalScale: 0.24,
  };
}

/**
 * Builds a clean, self-contained Three.js Group of the current FurnitureProject
 * in true metric meters (1 unit = 1 m) with embedded PBR textures (albedo + normal + roughness)
 * and preserved board face/edge multi-material groups ready for Blender, SketchUp, Fusion 360, or AR.
 */
async function buildExportSceneGroup(
  project: FurnitureProject,
  format: Export3DFormat,
  options?: Export3DOptions
): Promise<{
  root: THREE.Group;
  dispose: () => void;
}> {
  const root = new THREE.Group();
  root.name = project.name || 'Stolarz3D_Project';

  const geometries: THREE.BufferGeometry[] = [];
  const materials = new Map<string, THREE.Material | THREE.Material[]>();
  const textures: THREE.Texture[] = [];

  // Preload full PBR photo & procedural bundles for GLB so exported models look photorealistic externally
  const loadedBundles = new Map<string, ExportPbrBundle>();
  if (format === 'glb') {
    const usedIds = new Set(project.parts.filter((p) => !p.hidden).map((p) => p.materialId));
    await Promise.all(
      Array.from(usedIds).map(async (matId) => {
        const url = EXPORT_PHOTO_URLS[matId];
        if (url) {
          const bundle = await loadPhotoPbrBundle(matId, url);
          if (bundle) {
            loadedBundles.set(matId, bundle);
            textures.push(bundle.map, bundle.normalMap, bundle.roughnessMap);
          }
        } else if (
          matId === 'pine_timber' ||
          matId === 'spruce_plank' ||
          matId === 'larch_impregnated' ||
          matId === 'pine_wood' ||
          matId === 'spruce_c24' ||
          matId === 'larch_wood'
        ) {
          const meta = getMaterialMeta(matId);
          const seed = matId.length * 131 + 5101;
          const bundle = createProceduralWoodPbrBundle(meta.swatchFallbackHex || '#D4AC75', seed);
          loadedBundles.set(matId, bundle);
          textures.push(bundle.map, bundle.normalMap, bundle.roughnessMap);
        }
      })
    );
  }

  /**
   * Strips non-finite or zero-area degenerate triangles so STL/OBJ/GLB exports remain watertight
   * and free of NaN normals in external CAD/slicer software.
   */
  const sanitizeExportGeometry = (geo: THREE.BufferGeometry): THREE.BufferGeometry => {
    const posAttr = geo.getAttribute('position');
    if (!posAttr || posAttr.count < 3) return geo;
    const indexAttr = geo.getIndex();
    const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(posAttr.count / 3);
    const getVertIdx = (tri: number, corner: number) =>
      indexAttr ? indexAttr.getX(tri * 3 + corner) : tri * 3 + corner;

    let hasDirty = false;
    for (let t = 0; t < triCount; t++) {
      const i0 = getVertIdx(t, 0);
      const i1 = getVertIdx(t, 1);
      const i2 = getVertIdx(t, 2);
      const ax = posAttr.getX(i0), ay = posAttr.getY(i0), az = posAttr.getZ(i0);
      const bx = posAttr.getX(i1), by = posAttr.getY(i1), bz = posAttr.getZ(i1);
      const cx = posAttr.getX(i2), cy = posAttr.getY(i2), cz = posAttr.getZ(i2);
      if (
        !Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(az) ||
        !Number.isFinite(bx) || !Number.isFinite(by) || !Number.isFinite(bz) ||
        !Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(cz)
      ) {
        hasDirty = true;
        break;
      }
      const ux = bx - ax, uy = by - ay, uz = bz - az;
      const vx = cx - ax, vy = cy - ay, vz = cz - az;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      if (nx * nx + ny * ny + nz * nz < 1e-18) {
        hasDirty = true;
        break;
      }
    }
    if (!hasDirty) return geo;

    const normAttr = geo.getAttribute('normal');
    const uvAttr = geo.getAttribute('uv');
    const outPos: number[] = [];
    const outNorm: number[] = [];
    const outUv: number[] = [];

    for (let t = 0; t < triCount; t++) {
      const i0 = getVertIdx(t, 0);
      const i1 = getVertIdx(t, 1);
      const i2 = getVertIdx(t, 2);
      const ax = posAttr.getX(i0), ay = posAttr.getY(i0), az = posAttr.getZ(i0);
      const bx = posAttr.getX(i1), by = posAttr.getY(i1), bz = posAttr.getZ(i1);
      const cx = posAttr.getX(i2), cy = posAttr.getY(i2), cz = posAttr.getZ(i2);
      if (
        !Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(az) ||
        !Number.isFinite(bx) || !Number.isFinite(by) || !Number.isFinite(bz) ||
        !Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(cz)
      ) {
        continue;
      }
      const ux = bx - ax, uy = by - ay, uz = bz - az;
      const vx = cx - ax, vy = cy - ay, vz = cz - az;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const crossLen = Math.hypot(nx, ny, nz);
      if (crossLen < 1e-9) continue;

      outPos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      const fnx = nx / crossLen, fny = ny / crossLen, fnz = nz / crossLen;
      for (const idx of [i0, i1, i2]) {
        if (normAttr) {
          const n0 = normAttr.getX(idx), n1 = normAttr.getY(idx), n2 = normAttr.getZ(idx);
          if (Number.isFinite(n0) && Number.isFinite(n1) && Number.isFinite(n2) && Math.hypot(n0, n1, n2) > 1e-6) {
            outNorm.push(n0, n1, n2);
          } else {
            outNorm.push(fnx, fny, fnz);
          }
        } else {
          outNorm.push(fnx, fny, fnz);
        }
        if (uvAttr) {
          const u = uvAttr.getX(idx), v = uvAttr.getY(idx);
          outUv.push(Number.isFinite(u) ? u : 0, Number.isFinite(v) ? v : 0);
        }
      }
    }

    const clean = new THREE.BufferGeometry();
    clean.setAttribute('position', new THREE.Float32BufferAttribute(outPos, 3));
    clean.setAttribute('normal', new THREE.Float32BufferAttribute(outNorm, 3));
    if (uvAttr && outUv.length === (outPos.length / 3) * 2) {
      clean.setAttribute('uv', new THREE.Float32BufferAttribute(outUv, 2));
    }
    clean.computeBoundingBox();
    clean.computeBoundingSphere();
    geo.dispose();
    return clean;
  };

  const buildEdgeExportMat = (
    materialId: string,
    isRawEdge: boolean
  ): THREE.MeshStandardMaterial | null => {
    if (format !== 'glb') return null;
    if (
      materialId === 'steel_black' ||
      materialId === 'steel_galv' ||
      materialId === 'glass_clear' ||
      materialId === 'hdf_white' ||
      materialId === 'hdf_black' ||
      materialId === 'pine_timber' ||
      materialId === 'spruce_plank' ||
      materialId === 'larch_impregnated' ||
      materialId === 'styrofoam_eps' ||
      materialId === 'mineral_wool' ||
      materialId === 'roof_shingle'
    ) {
      return null;
    }
    const meta = getMaterialMeta(materialId);
    const set =
      materialId === 'osb3'
        ? generateOsbEdge(256)
        : materialId === 'birch_plywood'
          ? generatePlywoodEdge(256)
          : isRawEdge
            ? generateRawChipboardEdgePBR(256)
            : generateAbsEdgeBandPBR(
                hexToRgbTuple(meta.swatchFallbackHex || '#C59B5F'),
                Boolean(meta.grainDirectional),
                256
              );
    const tileX = materialId === 'osb3' || isRawEdge ? 4.0 : materialId === 'birch_plywood' ? 3.5 : 2.5;
    const normalCanvas = heightToNormalCanvas(set.height, materialId === 'osb3' ? 2.0 : 1.1);
    const mapTex = createExportTex(set.albedo, true, tileX, 1.0);
    const normTex = createExportTex(normalCanvas, false, tileX, 1.0);
    const roughTex = createExportTex(set.roughness, false, tileX, 1.0);
    textures.push(mapTex, normTex, roughTex);
    return new THREE.MeshStandardMaterial({
      name: `${meta.name}_Krawedz`,
      color: new THREE.Color('#ffffff'),
      map: mapTex,
      normalMap: normTex,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughnessMap: roughTex,
      roughness: 0.92,
      metalness: 0.0,
    });
  };

  const getExportMaterial = (
    materialId: string,
    surfaceFinish?: string,
    isRawEdge = false
  ): THREE.Material | THREE.Material[] => {
    const key = `${materialId}__${surfaceFinish || 'matte'}__${isRawEdge ? 'raw' : 'banded'}`;
    const cached = materials.get(key);
    if (cached) return cached;
    const meta = getMaterialMeta(materialId);
    const isMetal = meta.category === 'Stal i szkło' && Boolean(meta.barLengthMm);
    const isGlass = materialId === 'glass_clear';
    const bundle = loadedBundles.get(materialId) ?? null;
    const baseRoughness = isGlass
      ? 0.06
      : isMetal
        ? 0.3
        : surfaceFinish === 'gloss'
          ? 0.12
          : surfaceFinish === 'satin'
            ? 0.38
            : bundle
              ? 1.0
              : 0.72;
    const faceMat = new THREE.MeshStandardMaterial({
      name: meta.name,
      color: bundle ? new THREE.Color('#ffffff') : new THREE.Color(meta.swatchFallbackHex || '#C59B5F'),
      map: bundle?.map ?? null,
      normalMap: bundle?.normalMap ?? null,
      normalScale: bundle
        ? new THREE.Vector2(
            bundle.normalScale * (surfaceFinish === 'gloss' ? 0.3 : 1.0),
            bundle.normalScale * (surfaceFinish === 'gloss' ? 0.3 : 1.0)
          )
        : new THREE.Vector2(1, 1),
      roughnessMap: surfaceFinish === 'gloss' ? null : (bundle?.roughnessMap ?? null),
      roughness: baseRoughness,
      metalness: isMetal ? 0.86 : 0.0,
      transparent: isGlass,
      opacity: isGlass ? 0.32 : 1,
    });

    const edgeMat = buildEdgeExportMat(materialId, isRawEdge);
    const result: THREE.Material | THREE.Material[] = edgeMat ? [faceMat, edgeMat] : faceMat;
    materials.set(key, result);
    return result;
  };

  const furnitureGroup = new THREE.Group();
  furnitureGroup.name = 'Meble';
  root.add(furnitureGroup);

  const partMap = new Map<string, THREE.Object3D>();

  for (const part of project.parts) {
    if (part.hidden) continue;

    if (part.kind === 'appliance' && part.applianceModel) {
      const appGroup = buildApplianceGroup(part);
      if (appGroup) {
        appGroup.name = part.name;
        appGroup.position.set(
          part.position[0] * MM_TO_M,
          part.position[1] * MM_TO_M,
          part.position[2] * MM_TO_M
        );
        appGroup.rotation.set(
          THREE.MathUtils.degToRad(part.rotation[0]),
          THREE.MathUtils.degToRad(part.rotation[1]),
          THREE.MathUtils.degToRad(part.rotation[2])
        );
        furnitureGroup.add(appGroup);
        continue;
      }
    }

    if (part.hardwareTag === 'leg') {
      const legGroup = buildFurnitureLegGroup(part);
      legGroup.name = part.name;
      legGroup.position.set(
        part.position[0] * MM_TO_M,
        part.position[1] * MM_TO_M,
        part.position[2] * MM_TO_M
      );
      legGroup.rotation.set(
        THREE.MathUtils.degToRad(part.rotation[0]),
        THREE.MathUtils.degToRad(part.rotation[1]),
        THREE.MathUtils.degToRad(part.rotation[2])
      );
      furnitureGroup.add(legGroup);
      continue;
    }

    const trackGroup = part.kind === 'profile' ? buildSlidingTrackGroup(part) : null;
    if (trackGroup) {
      trackGroup.name = part.name;
      trackGroup.position.set(
        part.position[0] * MM_TO_M,
        part.position[1] * MM_TO_M,
        part.position[2] * MM_TO_M
      );
      trackGroup.rotation.set(
        THREE.MathUtils.degToRad(part.rotation[0]),
        THREE.MathUtils.degToRad(part.rotation[1]),
        THREE.MathUtils.degToRad(part.rotation[2])
      );
      furnitureGroup.add(trackGroup);
      continue;
    }

    const geo = sanitizeExportGeometry(buildPartGeometry(part));
    geometries.push(geo);
    const isRawEdge = Boolean(part.edgeBanding && part.edgeBanding.thicknessMm === 0);
    const rawMat = getExportMaterial(part.materialId, part.surfaceFinish, isRawEdge);
    // Use multi-material array only when geometry still carries face/edge groups
    const mat = Array.isArray(rawMat) && geo.groups.length === 0 ? rawMat[0] : rawMat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = part.name;
    mesh.position.set(
      part.position[0] * MM_TO_M,
      part.position[1] * MM_TO_M,
      part.position[2] * MM_TO_M
    );
    mesh.rotation.set(
      THREE.MathUtils.degToRad(part.rotation[0]),
      THREE.MathUtils.degToRad(part.rotation[1]),
      THREE.MathUtils.degToRad(part.rotation[2])
    );

    if (part.kind === 'door') {
      const handleGroup = buildDoorHandleGroup(part);
      if (handleGroup) mesh.add(handleGroup);
      const hingesGroup = buildDoorHingeCupsGroup(part);
      if (hingesGroup) mesh.add(hingesGroup);
      const rollersGroup = buildSlidingDoorRollersGroup(part);
      if (rollersGroup) mesh.add(rollersGroup);
    }

    const connectorDetail = buildCarpentryConnectorDetailGroup(part);
    if (connectorDetail) {
      mesh.add(connectorDetail);
    }

    furnitureGroup.add(mesh);
    partMap.set(part.id, mesh);
  }

  // Optional 3D fasteners (included in GLB/OBJ by default)
  const includeFasteners = options?.includeFasteners ?? format !== 'stl';
  if (includeFasteners && project.fasteners.length > 0) {
    const upAxis = new THREE.Vector3(0, 1, 0);
    for (const f of project.fasteners) {
      const parentObj = partMap.get(f.partId);
      if (!parentObj) continue;
      const fGroup = buildFastenerGroup(f.type, false);
      fGroup.name = `Lacznik_${f.type}`;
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
      if (norm.lengthSq() > 0.001) {
        fGroup.quaternion.setFromUnitVectors(upAxis, norm);
      }
      parentObj.add(fGroup);
    }
  }

  // Optional architectural room shell (walls, floor, slopes, doors, windows) for GLB/OBJ
  const includeRoom = options?.includeRoom ?? (format !== 'stl');
  if (includeRoom && project.room?.enabled) {
    const roomGroup = new THREE.Group();
    roomGroup.name = 'Pomieszczenie';
    buildArchitecturalRoom3D(roomGroup, {
      ...project.room,
      style: {
        wallFinish: project.room.style?.wallFinish ?? 'warm_alabaster',
        floorFinish: project.room.style?.floorFinish ?? 'oak_parquet',
        showBaseboards: project.room.style?.showBaseboards ?? true,
        baseboardHeightMm: project.room.style?.baseboardHeightMm ?? 80,
        wallCutawayMode: 'solid',
      },
    });
    root.add(roomGroup);
  }

  root.updateMatrixWorld(true);

  const dispose = () => {
    for (const g of geometries) g.dispose();
    for (const t of textures) t.dispose();
    materials.forEach((m) => {
      if (Array.isArray(m)) m.forEach((sub) => sub.dispose());
      else m.dispose();
    });
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
        obj.geometry?.dispose();
        if (!obj.userData.sharedMaterial) {
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else if (obj.material) {
            obj.material.dispose();
          }
        }
      }
    });
  };

  return { root, dispose };
}

/**
 * Exports the entire 3D project to GLB (binary GLTF 2.0 with embedded PBR textures & room),
 * OBJ, or binary STL (furniture-only for 3D printing).
 */
export async function exportProjectTo3D(
  project: FurnitureProject,
  format: Export3DFormat,
  options?: Export3DOptions
): Promise<string> {
  const baseName = sanitizeFileName(project.name);
  const { root, dispose } = await buildExportSceneGroup(project, format, options);

  try {
    if (format === 'glb') {
      const exporter = new GLTFExporter();
      const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
        exporter.parse(
          root,
          (result) => {
            if (result instanceof ArrayBuffer) {
              resolve(result);
            } else {
              const json = JSON.stringify(result);
              resolve(new TextEncoder().encode(json).buffer);
            }
          },
          (err) => reject(err),
          { binary: true, onlyVisible: true }
        );
      });
      const filename = `${baseName}.glb`;
      triggerBlobDownload(new Blob([buffer], { type: 'model/gltf-binary' }), filename);
      return filename;
    }

    if (format === 'obj') {
      const exporter = new OBJExporter();
      const objText = exporter.parse(root);
      const filename = `${baseName}.obj`;
      triggerBlobDownload(new Blob([objText], { type: 'text/plain;charset=utf-8' }), filename);
      return filename;
    }

    const exporter = new STLExporter();
    const stlResult = exporter.parse(root, { binary: true });
    const filename = `${baseName}.stl`;
    const bytes =
      stlResult instanceof DataView
        ? new Uint8Array(stlResult.buffer, stlResult.byteOffset, stlResult.byteLength)
        : new TextEncoder().encode(String(stlResult));
    triggerBlobDownload(
      new Blob([bytes.slice().buffer], { type: 'model/stl' }),
      filename
    );
    return filename;
  } finally {
    dispose();
  }
}
