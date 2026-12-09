import * as THREE from 'three';
import {
  FurniturePart,
  FurnitureProject,
  getMaterialMeta,
} from '../types/furniture';
import {
  computePartWeightKg,
  computeSawCutAngles,
  getPartQuaternion,
} from './carpentry';
import { getCatalogHardwareBySku } from './hardwareCatalog';
import { isCatalogHardwarePart, isLinearStockPart } from './nesting';
import { getBoardCustomHoles2D, getBoardOutline2D } from './documentation';
import { getCutoutOutlinePointsMm } from './geometry';

function xmlEsc(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fmt(n: number, dec = 2): string {
  const f = Math.pow(10, dec);
  const v = Math.round(n * f) / f;
  return Number.isFinite(v) ? String(v) : '0';
}

function sanitizeSlug(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'projekt'
  );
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

/* ==================== 1. DESIGN2MACHINE BTLx 2.1 (HUNDEGGER / WEINMANN / KRÜSI) ==================== */

/**
 * Generates an industrial design2machine BTLx 2.1 XML timber machining file
 * compatible with Hundegger K2/Robot-Drive, Weinmann, Dietrich's, SEMA, and Cadwork.
 */
export function generateHundeggerBtlx(project: FurnitureProject): string {
  const timberParts = project.parts.filter(
    (p) => !p.hidden && !isCatalogHardwarePart(p) && p.kind !== 'appliance'
  );
  // Prioritize linear/timber members; if project has only panels, still export all panels as BTLx plates
  const linearMembers = timberParts.filter(
    (p) => isLinearStockPart(p) || p.kind === 'profile' || (p.joinery && p.joinery.length > 0)
  );
  const exportList = linearMembers.length > 0 ? linearMembers : timberParts;

  const isoNow = new Date().toISOString();
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<BTLx xmlns="https://www.design2machine.com" Version="2.1" Language="pl">',
    '  <FileHistory>',
    `    <InitialExportProgram CompanyName="Stolarz 3D" ProgramName="Stolarz 3D CAD/CAM" ProgramVersion="2.5" ComputerName="WebCAD" UserName="Operator" FileName="${xmlEsc(sanitizeSlug(project.name))}.btlx" ExportDate="${isoNow}" />`,
    '  </FileHistory>',
    `  <Project Name="${xmlEsc(project.name)}" Comment="Eksport ciesielski BTLx 2.1 (Stolarz 3D)">`,
    '    <Parts>',
  ];

  exportList.forEach((p, idx) => {
    const meta = getMaterialMeta(p.materialId);
    const dims: Array<{ axis: 'x' | 'y' | 'z'; val: number }> = [
      { axis: 'x', val: p.width },
      { axis: 'y', val: p.height },
      { axis: 'z', val: p.depth },
    ];
    dims.sort((a, b) => b.val - a.val);
    const lengthMm = dims[0].val;
    const heightMm = dims[1].val;
    const widthMm = dims[2].val;

    // World placement vectors (BTLx uses right-handed Z-up in mm: X=worldX, Y=-worldZ, Z=worldY)
    const q = getPartQuaternion(p);
    const xDir = new THREE.Vector3(
      dims[0].axis === 'x' ? 1 : 0,
      dims[0].axis === 'y' ? 1 : 0,
      dims[0].axis === 'z' ? 1 : 0
    ).applyQuaternion(q);
    const yDir = new THREE.Vector3(
      dims[1].axis === 'x' ? 1 : 0,
      dims[1].axis === 'y' ? 1 : 0,
      dims[1].axis === 'z' ? 1 : 0
    ).applyQuaternion(q);

    // Start corner of the beam along -longAxis/2
    const originThree = new THREE.Vector3(p.position[0], p.position[1], p.position[2]).addScaledVector(
      xDir,
      -lengthMm * 0.5
    );
    const toBtlxVec = (v: THREE.Vector3): [number, number, number] => [v.x, -v.z, v.y];
    const [ox, oy, oz] = toBtlxVec(originThree);
    const [xx, xy, xz] = toBtlxVec(xDir);
    const [yx, yy, yz] = toBtlxVec(yDir);

    const startAngle = 90 + (p.beamCutStartDeg ?? 0);
    const endAngle = 90 + (p.beamCutEndDeg ?? 0);

    lines.push(
      `      <Part SingleMemberNumber="${idx + 1}" Designation="${xmlEsc(p.name)}" Annotation="${xmlEsc(meta.shortName)}" ElementNumber="${xmlEsc(p.groupId || '1')}" Length="${fmt(lengthMm)}" Height="${fmt(heightMm)}" Width="${fmt(widthMm)}" Material="${xmlEsc(meta.name)}" Count="1">`
    );
    lines.push('        <Transformations>');
    lines.push('          <Transformation GUID="">');
    lines.push('            <Position>');
    lines.push(`              <ReferencePoint X="${fmt(ox)}" Y="${fmt(oy)}" Z="${fmt(oz)}" />`);
    lines.push(`              <XVector X="${fmt(xx, 5)}" Y="${fmt(xy, 5)}" Z="${fmt(xz, 5)}" />`);
    lines.push(`              <YVector X="${fmt(yx, 5)}" Y="${fmt(yy, 5)}" Z="${fmt(yz, 5)}" />`);
    lines.push('            </Position>');
    lines.push('          </Transformation>');
    lines.push('        </Transformations>');
    lines.push('        <Processings>');

    // Start & End saw cuts (always emitted so Hundegger trims exact length & bevel angles)
    lines.push(
      `          <Cut Name="Ciecie poczatkowe" ReferencePlaneID="1"><StartX>0</StartX><StartY>0</StartY><Angle>${fmt(startAngle)}</Angle><Inclination>90</Inclination></Cut>`
    );
    lines.push(
      `          <Cut Name="Ciecie koncowe" ReferencePlaneID="1"><StartX>${fmt(lengthMm)}</StartX><StartY>0</StartY><Angle>${fmt(endAngle)}</Angle><Inclination>90</Inclination></Cut>`
    );

    // Carpentry joinery operations (Lap, Mortise, Tenon, Dovetail, Birdsmouth)
    for (const j of p.joinery ?? []) {
      const refPlane = j.face === 'bottom' ? 3 : j.face === 'back' ? 4 : j.face === 'front' ? 2 : 1;
      const startX =
        j.end === 'start'
          ? 0
          : j.end === 'end'
            ? Math.max(0, lengthMm - j.lengthMm)
            : Math.max(0, lengthMm * 0.5 + (j.offsetMm ?? 0) - j.lengthMm * 0.5);
      const jW = j.widthMm ?? Math.round(widthMm * 0.5);

      if (j.kind === 'half_lap') {
        lines.push(
          `          <Lap Name="${xmlEsc(j.label || 'Nakladka')}" ReferencePlaneID="${refPlane}"><StartX>${fmt(startX)}</StartX><StartY>0</StartY><Angle>90</Angle><Inclination>90</Inclination><Length>${fmt(j.lengthMm)}</Length><Width>${fmt(widthMm)}</Width><Depth>${fmt(j.depthMm)}</Depth></Lap>`
        );
      } else if (j.kind === 'mortise') {
        lines.push(
          `          <Mortise Name="${xmlEsc(j.label || 'Gniazdo czopowe')}" ReferencePlaneID="${refPlane}"><StartX>${fmt(startX + j.lengthMm * 0.5)}</StartX><StartY>${fmt(widthMm * 0.5)}</StartY><Length>${fmt(j.lengthMm)}</Length><Width>${fmt(jW)}</Width><Depth>${fmt(j.depthMm)}</Depth><Limitation>limited</Limitation></Mortise>`
        );
      } else if (j.kind === 'tenon') {
        lines.push(
          `          <Tenon Name="${xmlEsc(j.label || 'Czop')}" ReferencePlaneID="${refPlane}"><StartX>${fmt(startX)}</StartX><StartY>${fmt(widthMm * 0.5)}</StartY><Length>${fmt(j.lengthMm)}</Length><Width>${fmt(jW)}</Width><Height>${fmt(Math.max(20, heightMm - j.depthMm * 2))}</Height></Tenon>`
        );
      } else if (j.kind === 'dovetail_notch') {
        lines.push(
          `          <DovetailMortise Name="${xmlEsc(j.label || 'Gniazdo jaskolczy ogon')}" ReferencePlaneID="${refPlane}"><StartX>${fmt(startX + j.lengthMm * 0.5)}</StartX><StartY>${fmt(widthMm * 0.5)}</StartY><Angle>90</Angle><Inclination>90</Inclination><Length>${fmt(j.lengthMm)}</Length><Width>${fmt(jW)}</Width><Depth>${fmt(j.depthMm)}</Depth><FlankAngle>14</FlankAngle></DovetailMortise>`
        );
      } else if (j.kind === 'dovetail_tenon') {
        lines.push(
          `          <DovetailTenon Name="${xmlEsc(j.label || 'Czop jaskolczy ogon')}" ReferencePlaneID="${refPlane}"><StartX>${fmt(startX)}</StartX><StartY>${fmt(widthMm * 0.5)}</StartY><Length>${fmt(j.lengthMm)}</Length><Width>${fmt(jW)}</Width><Depth>${fmt(j.depthMm)}</Depth><FlankAngle>14</FlankAngle></DovetailTenon>`
        );
      } else if (j.kind === 'birdsmouth') {
        lines.push(
          `          <Birdsmouth Name="${xmlEsc(j.label || 'Zacios krokwiowy')}" ReferencePlaneID="3"><StartX>${fmt(startX)}</StartX><Length>${fmt(j.lengthMm)}</Length><Depth>${fmt(j.depthMm)}</Depth><Angle>90</Angle></Birdsmouth>`
        );
      }
    }

    // Fastener drillings attached to this timber beam
    const beamFasteners = project.fasteners.filter((f) => f.partId === p.id);
    for (const f of beamFasteners) {
      const longCoord =
        dims[0].axis === 'x'
          ? f.localPosition[0] + p.width * 0.5
          : dims[0].axis === 'y'
            ? f.localPosition[1] + p.height * 0.5
            : f.localPosition[2] + p.depth * 0.5;
      const crossCoord =
        dims[2].axis === 'x'
          ? f.localPosition[0] + p.width * 0.5
          : dims[2].axis === 'y'
            ? f.localPosition[1] + p.height * 0.5
            : f.localPosition[2] + p.depth * 0.5;
      const dia = f.type === 'bolt_m8' ? 9 : f.type === 'dowel_8x35' ? 8 : 5;
      const dep = f.type === 'bolt_m8' ? widthMm : 45;
      lines.push(
        `          <Drilling Name="Otwor ${xmlEsc(f.type)}" ReferencePlaneID="1"><StartX>${fmt(longCoord)}</StartX><StartY>${fmt(crossCoord)}</StartY><Angle>90</Angle><Inclination>90</Inclination><Depth>${fmt(dep)}</Depth><Diameter>${fmt(dia)}</Diameter></Drilling>`
      );
    }

    lines.push('        </Processings>');
    lines.push('      </Part>');
  });

  lines.push('    </Parts>');
  lines.push('  </Project>');
  lines.push('</BTLx>');
  return lines.join('\r\n');
}

export function exportProjectBtlx(project: FurnitureProject): string {
  const xml = generateHundeggerBtlx(project);
  const filename = `${sanitizeSlug(project.name)}_ciesielstwo.btlx`;
  triggerDownload(new Blob([xml], { type: 'application/xml;charset=utf-8' }), filename);
  return filename;
}

/* ==================== 2. ISO 10303-21 STEP IFC4 (BIM: REVIT / ARCHICAD / BLENDERBIM) ==================== */

function ifcStr(raw: string): string {
  // STEP ASCII-safe string escaping
  const clean = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/'/g, "''")
    .replace(/[^\x20-\x7E]/g, '');
  return `'${clean}'`;
}

function makeIfcGuid(seedIndex: number): string {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
  let h = (seedIndex * 2654435761 + 1013904223) >>> 0;
  let out = '';
  for (let i = 0; i < 22; i++) {
    h = (Math.imul(h, 1664525) + 1013904223 + i * 31) >>> 0;
    out += chars[h % 64];
  }
  return out;
}

function classifyIfcEntity(part: FurniturePart): 'IFCBEAM' | 'IFCCOLUMN' | 'IFCSLAB' | 'IFCWALLSTANDARDCASE' | 'IFCFURNITURE' {
  const lower = part.name.toLowerCase();
  if (lower.includes('słup') || lower.includes('slup')) {
    return 'IFCCOLUMN';
  }
  if (lower.includes('noga')) {
    return part.kind === 'profile' ? 'IFCCOLUMN' : 'IFCFURNITURE';
  }
  if (
    lower.includes('krokiew') ||
    lower.includes('oczep') ||
    lower.includes('płatew') ||
    lower.includes('platew') ||
    lower.includes('jętka') ||
    lower.includes('jetka') ||
    lower.includes('belka') ||
    lower.includes('murłata') ||
    lower.includes('murlata') ||
    part.kind === 'profile'
  ) {
    return part.height > part.width * 2 && part.height > part.depth * 2 ? 'IFCCOLUMN' : 'IFCBEAM';
  }
  if (lower.includes('dach') || lower.includes('poszycie') || lower.includes('podłoga') || lower.includes('blat')) {
    return 'IFCSLAB';
  }
  if (lower.includes('ściana') || lower.includes('sciana')) {
    return 'IFCWALLSTANDARDCASE';
  }
  return 'IFCFURNITURE';
}

/**
 * Generates a standards-compliant ISO 10303-21 IFC4 STEP file (.ifc) in millimeters
 * (right-handed Z-up coordinate system: X_ifc = X_3d, Y_ifc = -Z_3d, Z_ifc = Y_3d).
 * Opens cleanly in ArchiCAD, Autodesk Revit, FreeCAD, and BlenderBIM.
 */
export function generateIfc4Bim(project: FurnitureProject): string {
  const timestamp = new Date().toISOString().replace(/\.\d+Z$/, '');
  const entities: string[] = [];
  let nextId = 1;
  const add = (stmt: string): number => {
    const id = nextId++;
    entities.push(`#${id}=${stmt};`);
    return id;
  };

  // Owner history & units (millimeters)
  const person = add(`IFCPERSON($,'Operator','Stolarz 3D',$,$,$,$,$)`);
  const org = add(`IFCORGANIZATION($,'Stolarz 3D CAD/CAM','Web CAD/CAM',$,$)`);
  const personOrg = add(`IFCPERSONANDORGANIZATION(#${person},#${org},$)`);
  const app = add(`IFCAPPLICATION(#${org},'2.5','Stolarz 3D','STOLARZ3D')`);
  const ownerHist = add(
    `IFCOWNERHISTORY(#${personOrg},#${app},$,.ADDED.,$,#${personOrg},#${app},${Math.floor(Date.now() / 1000)})`
  );

  const lenUnit = add(`IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)`);
  const areaUnit = add(`IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)`);
  const volUnit = add(`IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)`);
  const angleUnit = add(`IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)`);
  const unitAssign = add(`IFCUNITASSIGNMENT((#${lenUnit},#${areaUnit},#${volUnit},#${angleUnit}))`);

  const originPt = add(`IFCCARTESIANPOINT((0.,0.,0.))`);
  const dirZ = add(`IFCDIRECTION((0.,0.,1.))`);
  const dirX = add(`IFCDIRECTION((1.,0.,0.))`);
  const worldAxis = add(`IFCAXIS2PLACEMENT3D(#${originPt},#${dirZ},#${dirX})`);
  const geomCtx = add(
    `IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#${worldAxis},$)`
  );
  const bodySubCtx = add(
    `IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,#${geomCtx},$,.MODEL_VIEW.,$)`
  );

  const ifcProj = add(
    `IFCPROJECT('${makeIfcGuid(1)}',#${ownerHist},${ifcStr(project.name)},'Projekt Stolarz 3D',$,$,$,(#${geomCtx}),#${unitAssign})`
  );

  const sitePlace = add(`IFCLOCALPLACEMENT($,#${worldAxis})`);
  const ifcSite = add(
    `IFCSITE('${makeIfcGuid(2)}',#${ownerHist},'Dzialka / Pracownia',$,$,#${sitePlace},$,$,.ELEMENT.,$,$,$,$,$)`
  );
  const bldgPlace = add(`IFCLOCALPLACEMENT(#${sitePlace},#${worldAxis})`);
  const ifcBldg = add(
    `IFCBUILDING('${makeIfcGuid(3)}',#${ownerHist},${ifcStr(project.name)},$,$,#${bldgPlace},$,$,.ELEMENT.,$,$,$)`
  );
  const storeyPlace = add(`IFCLOCALPLACEMENT(#${bldgPlace},#${worldAxis})`);
  const ifcStorey = add(
    `IFCBUILDINGSTOREY('${makeIfcGuid(4)}',#${ownerHist},'Poziom 0 (+0.00 m)',$,$,#${storeyPlace},$,$,.ELEMENT.,0.)`
  );

  add(`IFCRELAGGREGATES('${makeIfcGuid(5)}',#${ownerHist},$,$,#${ifcProj},(#${ifcSite}))`);
  add(`IFCRELAGGREGATES('${makeIfcGuid(6)}',#${ownerHist},$,$,#${ifcSite},(#${ifcBldg}))`);
  add(`IFCRELAGGREGATES('${makeIfcGuid(7)}',#${ownerHist},$,$,#${ifcBldg},(#${ifcStorey}))`);

  const extrudedDir = add(`IFCDIRECTION((0.,0.,1.))`);
  const profileOrigin = add(`IFCCARTESIANPOINT((0.,0.))`);
  const profileDir = add(`IFCDIRECTION((1.,0.))`);
  const profileAxis = add(`IFCAXIS2PLACEMENT2D(#${profileOrigin},#${profileDir})`);

  const productIds: number[] = [];
  const exportParts = project.parts.filter((p) => !p.hidden);

  const emitIfcPolyline2D = (ring: Array<[number, number]>): number => {
    const ptIds: number[] = [];
    for (const [rx, ry] of ring) {
      ptIds.push(add(`IFCCARTESIANPOINT((${fmt(rx, 3)},${fmt(ry, 3)}))`));
    }
    // Close the loop cleanly back to first point
    if (ptIds.length > 0) ptIds.push(ptIds[0]);
    return add(`IFCPOLYLINE((${ptIds.map((id) => `#${id}`).join(',')}))`);
  };

  exportParts.forEach((p, idx) => {
    const q = getPartQuaternion(p);

    const hasCustomShape =
      p.kind === 'sloped' ||
      p.kind === 'custom' ||
      Boolean(p.cutouts && p.cutouts.length > 0) ||
      Boolean(p.customHoles && p.customHoles.length > 0) ||
      Math.abs(p.beamCutStartDeg ?? 0) > 0.2 ||
      Math.abs(p.beamCutEndDeg ?? 0) > 0.2;

    let localPlace: number;
    let solid: number;

    if (hasCustomShape) {
      // Determine thin extrusion axis & orthonormal right-handed face axes (U, V, E) in Three.js local space
      const thinAxis: 'x' | 'y' | 'z' =
        p.depth <= p.width && p.depth <= p.height
          ? 'z'
          : p.height <= p.width && p.height <= p.depth
            ? 'y'
            : 'x';

      // Right-handed local basis (U, V, E) so U × V = E:
      // thinAxis='z': U=+X (width),  V=+Y (height), E=+Z (depth)
      // thinAxis='y': U=+X (width),  V=-Z (depth),  E=+Y (height)
      // thinAxis='x': U=-Z (depth),  V=+Y (height), E=+X (width)
      const faceW = thinAxis === 'x' ? p.depth : p.width;
      const faceH = thinAxis === 'y' ? p.depth : p.height;
      const thick = thinAxis === 'z' ? p.depth : thinAxis === 'y' ? p.height : p.width;

      const uLocal =
        thinAxis === 'x' ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(1, 0, 0);
      const eLocal =
        thinAxis === 'z'
          ? new THREE.Vector3(0, 0, 1)
          : thinAxis === 'y'
            ? new THREE.Vector3(0, 1, 0)
            : new THREE.Vector3(1, 0, 0);

      const uWorld = uLocal.clone().applyQuaternion(q).normalize();
      const eWorld = eLocal.clone().applyQuaternion(q).normalize();

      // Convert Three.js (x, y, z) -> IFC right-handed Z-up (x, -z, y)
      const ifcZAxis = new THREE.Vector3(eWorld.x, -eWorld.z, eWorld.y).normalize();
      const ifcXAxis = new THREE.Vector3(uWorld.x, -uWorld.z, uWorld.y).normalize();

      const baseThree = new THREE.Vector3(p.position[0], p.position[1], p.position[2]).addScaledVector(
        eWorld,
        -thick * 0.5
      );
      const locPt = add(
        `IFCCARTESIANPOINT((${fmt(baseThree.x, 3)},${fmt(-baseThree.z, 3)},${fmt(baseThree.y, 3)}))`
      );
      const locZ = add(
        `IFCDIRECTION((${fmt(ifcZAxis.x, 6)},${fmt(ifcZAxis.y, 6)},${fmt(ifcZAxis.z, 6)}))`
      );
      const locX = add(
        `IFCDIRECTION((${fmt(ifcXAxis.x, 6)},${fmt(ifcXAxis.y, 6)},${fmt(ifcXAxis.z, 6)}))`
      );
      const axis3D = add(`IFCAXIS2PLACEMENT3D(#${locPt},#${locZ},#${locX})`);
      localPlace = add(`IFCLOCALPLACEMENT(#${storeyPlace},#${axis3D})`);

      // Outer 2D contour centered at (0, 0) in (U, V)
      const rawOutline = getBoardOutline2D(p, faceW, faceH);
      const centeredOuter: Array<[number, number]> =
        rawOutline.length >= 3
          ? rawOutline.map(([ox, oy]) => [ox - faceW * 0.5, oy - faceH * 0.5])
          : [
              [-faceW * 0.5, -faceH * 0.5],
              [faceW * 0.5, -faceH * 0.5],
              [faceW * 0.5, faceH * 0.5],
              [-faceW * 0.5, faceH * 0.5],
            ];
      const outerPolyId = emitIfcPolyline2D(centeredOuter);

      // Collect inner void rings (cutouts + customHoles)
      const innerCurveIds: number[] = [];
      for (const cut of p.cutouts ?? []) {
        const cPts = getCutoutOutlinePointsMm(cut, faceW, faceH, 24);
        if (cPts.length >= 3) {
          innerCurveIds.push(emitIfcPolyline2D(cPts));
        }
      }
      for (const holeRing of getBoardCustomHoles2D(p, faceW, faceH)) {
        if (holeRing.length >= 3) {
          innerCurveIds.push(
            emitIfcPolyline2D(holeRing.map(([hx, hy]) => [hx - faceW * 0.5, hy - faceH * 0.5]))
          );
        }
      }

      const profileDefId =
        innerCurveIds.length > 0
          ? add(
              `IFCARBITRARYPROFILEDEFWITHVOIDS(.AREA.,${ifcStr(p.name)},#${outerPolyId},(${innerCurveIds.map((id) => `#${id}`).join(',')}))`
            )
          : add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,${ifcStr(p.name)},#${outerPolyId})`);

      solid = add(
        `IFCEXTRUDEDAREASOLID(#${profileDefId},#${worldAxis},#${extrudedDir},${fmt(thick, 2)})`
      );
    } else {
      // Fast rectangular prism representation for standard un-cut panels/beams
      const threeX = new THREE.Vector3(1, 0, 0).applyQuaternion(q).normalize();
      const threeY = new THREE.Vector3(0, 1, 0).applyQuaternion(q).normalize();

      const ifcZAxis = new THREE.Vector3(threeY.x, -threeY.z, threeY.y).normalize();
      const ifcXAxis = new THREE.Vector3(threeX.x, -threeX.z, threeX.y).normalize();

      const baseThree = new THREE.Vector3(p.position[0], p.position[1], p.position[2]).addScaledVector(
        threeY,
        -p.height * 0.5
      );
      const bx = fmt(baseThree.x, 3);
      const by = fmt(-baseThree.z, 3);
      const bz = fmt(baseThree.y, 3);

      const locPt = add(`IFCCARTESIANPOINT((${bx},${by},${bz}))`);
      const locZ = add(`IFCDIRECTION((${fmt(ifcZAxis.x, 6)},${fmt(ifcZAxis.y, 6)},${fmt(ifcZAxis.z, 6)}))`);
      const locX = add(`IFCDIRECTION((${fmt(ifcXAxis.x, 6)},${fmt(ifcXAxis.y, 6)},${fmt(ifcXAxis.z, 6)}))`);
      const axis3D = add(`IFCAXIS2PLACEMENT3D(#${locPt},#${locZ},#${locX})`);
      localPlace = add(`IFCLOCALPLACEMENT(#${storeyPlace},#${axis3D})`);

      const rectProf = add(
        `IFCRECTANGLEPROFILEDEF(.AREA.,${ifcStr(p.name)},#${profileAxis},${fmt(p.width, 2)},${fmt(p.depth, 2)})`
      );
      solid = add(
        `IFCEXTRUDEDAREASOLID(#${rectProf},#${worldAxis},#${extrudedDir},${fmt(p.height, 2)})`
      );
    }

    const shapeRep = add(`IFCSHAPEREPRESENTATION(#${bodySubCtx},'Body','SweptSolid',(#${solid}))`);
    const prodShape = add(`IFCPRODUCTDEFINITIONSHAPE($,$,(#${shapeRep}))`);

    const entityType = classifyIfcEntity(p);
    const guid = makeIfcGuid(100 + idx * 7);
    const desc = `${getMaterialMeta(p.materialId).name} | ${Math.round(p.width)}x${Math.round(p.height)}x${Math.round(p.depth)} mm`;
    let prodId: number;
    if (entityType === 'IFCFURNITURE') {
      prodId = add(
        `IFCFURNITURE('${guid}',#${ownerHist},${ifcStr(p.name)},${ifcStr(desc)},${ifcStr(p.groupId || 'Meble')},#${localPlace},#${prodShape},${ifcStr(p.id)},.NOTDEFINED.)`
      );
    } else if (entityType === 'IFCBEAM') {
      prodId = add(
        `IFCBEAM('${guid}',#${ownerHist},${ifcStr(p.name)},${ifcStr(desc)},${ifcStr(p.groupId || 'Konstrukcja')},#${localPlace},#${prodShape},${ifcStr(p.id)},.BEAM.)`
      );
    } else if (entityType === 'IFCCOLUMN') {
      prodId = add(
        `IFCCOLUMN('${guid}',#${ownerHist},${ifcStr(p.name)},${ifcStr(desc)},${ifcStr(p.groupId || 'Konstrukcja')},#${localPlace},#${prodShape},${ifcStr(p.id)},.COLUMN.)`
      );
    } else if (entityType === 'IFCSLAB') {
      prodId = add(
        `IFCSLAB('${guid}',#${ownerHist},${ifcStr(p.name)},${ifcStr(desc)},${ifcStr(p.groupId || 'Poszycie')},#${localPlace},#${prodShape},${ifcStr(p.id)},.ROOF.)`
      );
    } else {
      prodId = add(
        `IFCWALLSTANDARDCASE('${guid}',#${ownerHist},${ifcStr(p.name)},${ifcStr(desc)},${ifcStr(p.groupId || 'Sciana')},#${localPlace},#${prodShape},${ifcStr(p.id)},.STANDARD.)`
      );
    }
    productIds.push(prodId);

    // Attach IFC Property Set (Material, Dimensions, Weight, Hardware SKU)
    const meta = getMaterialMeta(p.materialId);
    const hw = getCatalogHardwareBySku(p.catalogHardwareSku);
    const props: number[] = [
      add(`IFCPROPERTYSINGLEVALUE('Material',$,IFCLABEL(${ifcStr(meta.name)}),$)`),
      add(`IFCPROPERTYSINGLEVALUE('DimensionsMm',$,IFCLABEL('${Math.round(p.width)}x${Math.round(p.height)}x${Math.round(p.depth)}'),$)`),
      add(`IFCPROPERTYSINGLEVALUE('WeightKg',$,IFCREAL(${fmt(computePartWeightKg(p), 2)}),$)`),
    ];
    if (hw) {
      props.push(add(`IFCPROPERTYSINGLEVALUE('HardwareSKU',$,IFCLABEL(${ifcStr(`${hw.brand} ${hw.sku}`)}),$)`));
    }
    const pset = add(
      `IFCPROPERTYSET('${makeIfcGuid(5000 + idx)}',#${ownerHist},'Pset_Stolarz3D',$,(${props.map((id) => `#${id}`).join(',')}))`
    );
    add(`IFCRELDEFINESBYPROPERTIES('${makeIfcGuid(9000 + idx)}',#${ownerHist},$,$,(#${prodId}),#${pset})`);
  });

  if (productIds.length > 0) {
    add(
      `IFCRELCONTAINEDINSPATIALSTRUCTURE('${makeIfcGuid(99)}',#${ownerHist},'Elementy projektu',$,(${productIds.map((id) => `#${id}`).join(',')}),#${ifcStorey})`
    );
  }

  const header = [
    'ISO-10303-21;',
    'HEADER;',
    `FILE_DESCRIPTION(('ViewDefinition [CoordinationView_V2.0]'),'2;1');`,
    `FILE_NAME(${ifcStr(`${sanitizeSlug(project.name)}.ifc`)},'${timestamp}',('Operator'),('Stolarz 3D'),'Stolarz 3D CAD/CAM 2.5','Stolarz 3D','');`,
    `FILE_SCHEMA(('IFC4'));`,
    'ENDSEC;',
    'DATA;',
  ];

  return [...header, ...entities, 'ENDSEC;', 'END-ISO-10303-21;'].join('\r\n');
}

export function exportProjectIfc4(project: FurnitureProject): string {
  const ifc = generateIfc4Bim(project);
  const filename = `${sanitizeSlug(project.name)}_bim.ifc`;
  triggerDownload(new Blob([ifc], { type: 'application/x-step;charset=utf-8' }), filename);
  return filename;
}
