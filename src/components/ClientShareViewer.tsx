import React, { useMemo, useRef, useState } from 'react';
import {
  DoorOpen,
  Edit3,
  Expand,
  Mail,
  Phone,
  RotateCcw,
  Scissors,
  Sun,
  X,
} from 'lucide-react';
import {
  CameraPreset,
  FurnitureProject,
  SectionPlaneState,
  StudioLighting,
} from '../types/furniture';
import { getProjectDimensionsMm } from '../engine/geometry';
import { SharedClientPayload } from '../engine/storage';
import { Viewport3D, type Viewport3DHandle } from './Viewport3D';

interface ClientShareViewerProps {
  payload: SharedClientPayload;
  isPreviewFromEditor?: boolean;
  onExitPreview?: () => void;
  onOpenCopyInEditor: (project: FurnitureProject) => void;
}

const EMPTY_COLLISIONS = new Set<string>();
const EMPTY_AUDIT = new Map();
const EMPTY_TEXTURES = {};

export const ClientShareViewer: React.FC<ClientShareViewerProps> = ({
  payload,
  isPreviewFromEditor = false,
  onExitPreview,
  onOpenCopyInEditor,
}) => {
  const viewportRef = useRef<Viewport3DHandle | null>(null);
  const [openAmount, setOpenAmount] = useState(0);
  const [explodedAmount, setExplodedAmount] = useState(0);
  const [lighting, setLighting] = useState<StudioLighting>('daylight');
  const [autoOrbit, setAutoOrbit] = useState(true);
  const [sectionPlane, setSectionPlane] = useState<SectionPlaneState>({
    enabled: false,
    axis: 'z',
    offsetMm: 0,
    invert: false,
  });

  const dims = useMemo(() => getProjectDimensionsMm(payload.project.parts), [payload.project.parts]);

  const cycleLighting = () => {
    setLighting((prev) =>
      prev === 'daylight' ? 'warm' : prev === 'warm' ? 'studio' : 'daylight'
    );
  };

  const toggleSection = () => {
    setSectionPlane((prev) => ({
      ...prev,
      enabled: !prev.enabled,
      offsetMm: prev.enabled ? prev.offsetMm : 0,
    }));
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0F1115] text-zinc-100 select-none">
      {/* Top Client Brand Header (solid translucent, no backdrop-filter over WebGL) */}
      <header className="pointer-events-none fixed top-0 inset-x-0 z-20 flex items-start justify-between gap-3 p-3 sm:p-4">
        <div className="pointer-events-auto rounded-2xl border border-white/10 bg-[#121419]/92 px-3.5 py-2.5 shadow-xl max-w-[68vw] sm:max-w-md">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400 shrink-0" />
            <h1 className="text-sm font-semibold text-white truncate">
              {payload.project.name}
            </h1>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-400 font-mono-num">
            <span>
              {dims.width} × {dims.height} × {dims.depth} mm
            </span>
            {payload.companyName && (
              <>
                <span>·</span>
                <span className="text-amber-300 font-sans font-medium truncate">
                  {payload.companyName}
                </span>
              </>
            )}
          </div>
          {(payload.companyPhone || payload.companyEmail) && (
            <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-zinc-300">
              {payload.companyPhone && (
                <a
                  href={`tel:${payload.companyPhone}`}
                  className="flex items-center gap-1 hover:text-amber-300"
                >
                  <Phone className="h-3 w-3 text-amber-400" />
                  <span>{payload.companyPhone}</span>
                </a>
              )}
              {payload.companyEmail && (
                <a
                  href={`mailto:${payload.companyEmail}`}
                  className="flex items-center gap-1 hover:text-amber-300 truncate"
                >
                  <Mail className="h-3 w-3 text-amber-400" />
                  <span className="truncate">{payload.companyEmail}</span>
                </a>
              )}
            </div>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          {isPreviewFromEditor && onExitPreview ? (
            <button
              type="button"
              onClick={onExitPreview}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-amber-500/50 bg-[#121419]/92 px-3.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 cursor-pointer shadow-xl"
            >
              <X className="h-4 w-4" />
              <span>Wróć do edytora</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onOpenCopyInEditor(payload.project)}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-[#121419]/92 px-3.5 text-xs font-semibold text-zinc-100 hover:border-amber-500/60 hover:text-amber-300 cursor-pointer shadow-xl"
            >
              <Edit3 className="h-3.5 w-3.5 text-amber-400" />
              <span className="hidden sm:inline">Otwórz kopię w edytorze</span>
              <span className="sm:hidden">Edytuj kopię</span>
            </button>
          )}
        </div>
      </header>

      {/* Full-Bleed Read-Only Interactive 3D Canvas */}
      <main className="flex-1 w-full h-full">
        <Viewport3D
          ref={viewportRef}
          parts={payload.project.parts}
          fasteners={payload.project.fasteners}
          room={payload.project.room}
          selectedPartId={null}
          selectedPartIds={[]}
          selectedFastenerId={null}
          tool="select"
          activeScrewType="wood_4x45"
          screwJointsOnly={false}
          snapMm={10}
          magneticSnap={false}
          showDimensions={false}
          xrayMode={false}
          showFasteners={false}
          ledUnderCabinet={true}
          measurements={[]}
          explodedAmount={explodedAmount}
          openAmount={openAmount}
          assemblyStep={0}
          assemblyPlan={null}
          materialsVersion={0}
          lighting={lighting}
          customTextures={EMPTY_TEXTURES}
          collidingPartIds={EMPTY_COLLISIONS}
          fastenerAuditMap={EMPTY_AUDIT}
          clearances={[]}
          jointZones={[]}
          sceneTheme="studio_light"
          presentationMode={true}
          autoOrbit={autoOrbit}
          sectionPlane={sectionPlane}
          onSelectPart={() => {}}
          onSelectFastener={() => {}}
          onTransformPart={() => {}}
          onCloneTransformPart={() => {}}
          onResizePart={() => {}}
          onAddMeasurement={() => {}}
          onPlaceFastener={() => {}}
          onRejectScrewPlacement={() => {}}
          onContextMenu={() => {}}
        />
      </main>

      {/* Bottom Interactive Showcase Controls */}
      <div className="pointer-events-none fixed bottom-3 inset-x-0 z-20 flex flex-col items-center gap-2 px-3 pb-[env(safe-area-inset-bottom)]">
        {/* Section Plane Slider Strip when enabled */}
        {sectionPlane.enabled && (
          <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-2xl border border-amber-500/45 bg-[#121419]/95 px-3.5 py-2 shadow-xl">
            <span className="text-[11px] font-semibold text-amber-300">Przekrój 3D:</span>
            {(['x', 'y', 'z'] as const).map((ax) => (
              <button
                key={ax}
                type="button"
                onClick={() => setSectionPlane((s) => ({ ...s, axis: ax }))}
                className={`h-7 px-2 rounded-md text-[11px] font-mono-num font-semibold uppercase cursor-pointer ${
                  sectionPlane.axis === ax
                    ? 'bg-amber-500 text-zinc-950'
                    : 'bg-zinc-800 text-zinc-300'
                }`}
              >
                {ax}
              </button>
            ))}
            <input
              type="range"
              min={-Math.max(800, Math.round(Math.max(dims.width, dims.depth) * 0.7))}
              max={Math.max(1200, Math.round(Math.max(dims.width, dims.height, dims.depth) * 1.1))}
              step={10}
              value={sectionPlane.offsetMm}
              onChange={(e) =>
                setSectionPlane((s) => ({ ...s, offsetMm: Number(e.target.value) }))
              }
              className="w-32 sm:w-44 accent-amber-500"
            />
            <span className="text-[11px] font-mono-num text-zinc-300 w-16 text-right">
              {sectionPlane.offsetMm} mm
            </span>
          </div>
        )}

        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-white/10 bg-[#121419]/94 px-3 py-2 shadow-2xl max-w-full">
          {/* Camera presets */}
          <div className="flex items-center gap-1">
            {(
              [
                { id: 'iso', label: '3D' },
                { id: 'front', label: 'Przód' },
                { id: 'side', label: 'Bok' },
                { id: 'top', label: 'Góra' },
              ] as Array<{ id: CameraPreset; label: string }>
            ).map((cam) => (
              <button
                key={cam.id}
                type="button"
                onClick={() => {
                  setAutoOrbit(false);
                  viewportRef.current?.setCameraPreset(cam.id);
                }}
                className="min-h-[36px] rounded-lg px-2.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white cursor-pointer"
              >
                {cam.label}
              </button>
            ))}
          </div>

          <div className="hidden sm:block h-5 w-px bg-zinc-800" />

          {/* Open Fronts Slider */}
          <label className="flex items-center gap-1.5 text-[11px] text-zinc-300 px-1">
            <DoorOpen className="h-3.5 w-3.5 text-amber-400 shrink-0" />
            <span className="hidden md:inline">Fronty</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={openAmount}
              onChange={(e) => setOpenAmount(Number(e.target.value))}
              className="w-16 sm:w-20 accent-amber-500"
            />
          </label>

          {/* Exploded View Slider */}
          <label className="flex items-center gap-1.5 text-[11px] text-zinc-300 px-1">
            <Expand className="h-3.5 w-3.5 text-sky-400 shrink-0" />
            <span className="hidden md:inline">Rozstrzał</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={explodedAmount}
              onChange={(e) => setExplodedAmount(Number(e.target.value))}
              className="w-16 sm:w-20 accent-sky-400"
            />
          </label>

          <button
            type="button"
            onClick={toggleSection}
            className={`flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium cursor-pointer ${
              sectionPlane.enabled
                ? 'bg-amber-500 text-zinc-950 font-semibold'
                : 'text-zinc-300 hover:bg-zinc-800'
            }`}
            title="Przekrój 3D"
          >
            <Scissors className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Przekrój</span>
          </button>

          <button
            type="button"
            onClick={cycleLighting}
            className="flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 cursor-pointer"
            title="Zmień oświetlenie"
          >
            <Sun className="h-3.5 w-3.5 text-amber-400" />
          </button>

          <button
            type="button"
            onClick={() => setAutoOrbit((v) => !v)}
            className={`flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium cursor-pointer ${
              autoOrbit
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : 'text-zinc-400 hover:bg-zinc-800'
            }`}
            title="Automatyczny obrót kamery"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Obrót</span>
          </button>
        </div>
      </div>
    </div>
  );
};
