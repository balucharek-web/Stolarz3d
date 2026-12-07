import type {
  FurniturePart,
  ParametricCabinetConfig,
  SnowLoadZone,
  StandaloneRoofConfig,
  TimberStructureConfig,
} from '../types/furniture';
import { detectPartCollisions, type CollisionReport } from './carpentry';
import {
  runAutoConstructorAudit,
  type StructuralAuditSummary,
  type StructureProfile,
} from './autoConstructor';

export interface CadWorkerRequest {
  requestId: number;
  parts: FurniturePart[];
  fastenersCount: number;
  requestedProfile: StructureProfile;
  snowZone: SnowLoadZone;
  cabinetConfigs?: Record<string, ParametricCabinetConfig>;
  timberConfigs?: Record<string, TimberStructureConfig>;
  roofConfigs?: Record<string, StandaloneRoofConfig>;
}

export interface CadWorkerResponse {
  requestId: number;
  collisionReport: CollisionReport;
  autoConstructorAudit: StructuralAuditSummary;
  computeMs: number;
}

self.onmessage = (event: MessageEvent<CadWorkerRequest>) => {
  const {
    requestId,
    parts,
    fastenersCount,
    requestedProfile,
    snowZone,
    cabinetConfigs,
    timberConfigs,
    roofConfigs,
  } = event.data;

  const t0 = performance.now();
  const collisionReport = detectPartCollisions(parts);
  const autoConstructorAudit = runAutoConstructorAudit({
    parts,
    fastenersCount,
    requestedProfile,
    snowZone,
    cabinetConfigs,
    timberConfigs,
    roofConfigs,
  });
  const computeMs = Math.round((performance.now() - t0) * 10) / 10;

  const response: CadWorkerResponse = {
    requestId,
    collisionReport,
    autoConstructorAudit,
    computeMs,
  };
  (self as unknown as Worker).postMessage(response);
};
