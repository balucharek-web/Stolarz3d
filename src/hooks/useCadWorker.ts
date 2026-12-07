import { useEffect, useRef, useState } from 'react';
import type {
  FurniturePart,
  ParametricCabinetConfig,
  SnowLoadZone,
  StandaloneRoofConfig,
  TimberStructureConfig,
} from '../types/furniture';
import { detectPartCollisions, type CollisionReport } from '../engine/carpentry';
import {
  runAutoConstructorAudit,
  type StructuralAuditSummary,
  type StructureProfile,
} from '../engine/autoConstructor';
import type { CadWorkerRequest, CadWorkerResponse } from '../engine/cadWorker';

export interface CadWorkerAnalysisInput {
  parts: FurniturePart[];
  fastenersCount: number;
  requestedProfile: StructureProfile;
  snowZone: SnowLoadZone;
  cabinetConfigs?: Record<string, ParametricCabinetConfig>;
  timberConfigs?: Record<string, TimberStructureConfig>;
  roofConfigs?: Record<string, StandaloneRoofConfig>;
}

export interface CadWorkerAnalysisState {
  collisionReport: CollisionReport;
  autoConstructorAudit: StructuralAuditSummary;
  isComputing: boolean;
  lastComputeMs: number;
}

/**
 * Runs 15-axis SAT + Spatial Hash Grid collision detection and universal Auto-Konstruktor
 * structural audits in a dedicated Web Worker so 60 FPS 3D interaction stays smooth on large assemblies.
 * Uses instant synchronous computation on tiny scenes (<= 18 parts) and graceful fallback if Worker is unavailable.
 */
export function useCadWorkerAnalysis(
  input: CadWorkerAnalysisInput
): CadWorkerAnalysisState {
  const {
    parts,
    fastenersCount,
    requestedProfile,
    snowZone,
    cabinetConfigs,
    timberConfigs,
    roofConfigs,
  } = input;

  const workerRef = useRef<Worker | null>(null);
  const workerSupportedRef = useRef<boolean>(true);
  const reqIdRef = useRef<number>(0);

  const [state, setState] = useState<CadWorkerAnalysisState>(() => ({
    collisionReport: detectPartCollisions(parts),
    autoConstructorAudit: runAutoConstructorAudit({
      parts,
      fastenersCount,
      requestedProfile,
      snowZone,
      cabinetConfigs,
      timberConfigs,
      roofConfigs,
    }),
    isComputing: false,
    lastComputeMs: 0,
  }));

  useEffect(() => {
    if (typeof Worker === 'undefined') {
      workerSupportedRef.current = false;
      return;
    }
    try {
      const worker = new Worker(new URL('../engine/cadWorker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = (event: MessageEvent<CadWorkerResponse>) => {
        const data = event.data;
        if (!data || data.requestId !== reqIdRef.current) return;
        const collidingIds =
          data.collisionReport.collidingIds instanceof Set
            ? data.collisionReport.collidingIds
            : new Set<string>(Array.from(data.collisionReport.collidingIds ?? []));
        setState({
          collisionReport: {
            collidingIds,
            pairs: data.collisionReport.pairs,
          },
          autoConstructorAudit: data.autoConstructorAudit,
          isComputing: false,
          lastComputeMs: data.computeMs,
        });
      };
      worker.onerror = () => {
        workerSupportedRef.current = false;
        worker.terminate();
        workerRef.current = null;
      };
      workerRef.current = worker;
      return () => {
        worker.terminate();
        workerRef.current = null;
      };
    } catch {
      workerSupportedRef.current = false;
      return undefined;
    }
  }, []);

  useEffect(() => {
    const nextId = ++reqIdRef.current;

    if (!workerSupportedRef.current || !workerRef.current || parts.length <= 18) {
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
      setState({
        collisionReport,
        autoConstructorAudit,
        isComputing: false,
        lastComputeMs: Math.round((performance.now() - t0) * 10) / 10,
      });
      return;
    }

    setState((prev) => (prev.isComputing ? prev : { ...prev, isComputing: true }));
    const payload: CadWorkerRequest = {
      requestId: nextId,
      parts,
      fastenersCount,
      requestedProfile,
      snowZone,
      cabinetConfigs,
      timberConfigs,
      roofConfigs,
    };
    workerRef.current.postMessage(payload);
  }, [
    parts,
    fastenersCount,
    requestedProfile,
    snowZone,
    cabinetConfigs,
    timberConfigs,
    roofConfigs,
  ]);

  return state;
}
