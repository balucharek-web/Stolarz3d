import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Pause,
  Play,
  RotateCcw,
  Settings2,
  Timer,
  Wrench,
} from 'lucide-react';
import type { CncToolDefinition } from '../types/furniture';
import type { BoardDrillingMap } from '../engine/documentation';
import {
  DEFAULT_CNC_TOOL_MAGAZINE,
  resolveCncMagazine,
  simulateBoardCncToolpath,
  type SimulatedToolpathSegment,
} from '../engine/cncSimulator';

interface CncSimulatorPanelProps {
  map: BoardDrillingMap;
  magazine?: CncToolDefinition[];
  onUpdateMagazine?: (next: CncToolDefinition[]) => void;
}

const SPEED_OPTIONS = [0.5, 1, 2, 5];

function formatDuration(sec: number): string {
  if (sec < 60) return `${sec.toFixed(1)} s`;
  const mins = Math.floor(sec / 60);
  const rem = sec - mins * 60;
  return `${mins}m ${rem.toFixed(0)}s`;
}

export const CncSimulatorPanel: React.FC<CncSimulatorPanelProps> = React.memo(({
  map,
  magazine,
  onUpdateMagazine,
}) => {
  const resolvedMag = useMemo(() => resolveCncMagazine(magazine), [magazine]);
  const sim = useMemo(
    () => simulateBoardCncToolpath(map, resolvedMag),
    [map, resolvedMag]
  );

  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(2);
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(0);
  const [showMagazine, setShowMagazine] = useState(false);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);

  // Reset playback when switching boards
  useEffect(() => {
    setPlaying(false);
    setCurrentTimeSec(0);
    lastTsRef.current = null;
  }, [map.part.id]);

  // Animation loop
  useEffect(() => {
    if (!playing || sim.totalCycleSec <= 0) {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      lastTsRef.current = null;
      return;
    }

    const tick = (ts: number) => {
      if (lastTsRef.current === null) {
        lastTsRef.current = ts;
      }
      const dt = Math.min(0.1, (ts - lastTsRef.current) / 1000) * speed;
      lastTsRef.current = ts;
      setCurrentTimeSec((prev) => {
        const next = prev + dt;
        if (next >= sim.totalCycleSec) {
          setPlaying(false);
          return sim.totalCycleSec;
        }
        return next;
      });
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      lastTsRef.current = null;
    };
  }, [playing, speed, sim.totalCycleSec]);

  // Compute current spindle position and active segment
  const spindleState = useMemo(() => {
    if (sim.segments.length === 0) {
      return {
        x: 0,
        y: 0,
        activeSeg: null as SimulatedToolpathSegment | null,
        completedCount: 0,
      };
    }
    for (let i = 0; i < sim.segments.length; i++) {
      const seg = sim.segments[i];
      if (currentTimeSec <= seg.endTimeSec || i === sim.segments.length - 1) {
        const dur = Math.max(0, seg.endTimeSec - seg.startTimeSec);
        const t =
          dur > 1e-5
            ? Math.max(0, Math.min(1, (currentTimeSec - seg.startTimeSec) / dur))
            : 1;
        return {
          x: seg.x1 + (seg.x2 - seg.x1) * t,
          y: seg.y1 + (seg.y2 - seg.y1) * t,
          activeSeg: seg,
          completedCount: i,
        };
      }
    }
    const last = sim.segments[sim.segments.length - 1];
    return {
      x: last.x2,
      y: last.y2,
      activeSeg: last,
      completedCount: sim.segments.length,
    };
  }, [sim.segments, currentTimeSec]);

  const pad = Math.max(45, Math.max(map.faceWidthMm, map.faceHeightMm) * 0.08);
  const vw = map.faceWidthMm + pad * 2;
  const vh = map.faceHeightMm + pad * 2;
  const toSvgX = (x: number) => pad + x;
  const toSvgY = (y: number) => pad + map.faceHeightMm - y;

  const handleEditTool = (
    toolNumber: number,
    patch: Partial<CncToolDefinition>
  ) => {
    if (!onUpdateMagazine) return;
    const next = resolvedMag.map((t) =>
      t.toolNumber === toolNumber ? { ...t, ...patch } : t
    );
    onUpdateMagazine(next);
  };

  return (
    <div className="rounded-xl border border-emerald-500/30 bg-zinc-950/90 p-3.5 space-y-3">
      {/* Header & Metrics */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Timer className="h-4 w-4 text-emerald-400 shrink-0" />
          <div>
            <div className="text-xs font-semibold text-emerald-200">
              Symulator wrzeciona CNC 2D + Magazyn narzędzi (T01–T07)
            </div>
            <div className="text-[10px] text-zinc-400">
              Animacja ścieżki G00/G01 dla formatki: <strong className="text-zinc-200">{map.part.name}</strong>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-num">
          <span className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-emerald-300">
            Cykl: {formatDuration(sim.totalCycleSec)}
          </span>
          <span className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-sky-300">
            Robocza: {sim.cuttingDistanceM} m
          </span>
          <span className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-zinc-400">
            Jałowa: {sim.rapidDistanceM} m
          </span>
          <span className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-amber-300">
            Zmian narz.: {sim.toolChangesCount}
          </span>
          <button
            type="button"
            onClick={() => setShowMagazine((v) => !v)}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-sans font-semibold transition-colors cursor-pointer ${
              showMagazine
                ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                : 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-amber-400/50'
            }`}
          >
            <Wrench className="h-3.5 w-3.5 text-amber-400" />
            <span>Magazyn narzędzi ({resolvedMag.length})</span>
          </button>
        </div>
      </div>

      {/* Warnings */}
      {sim.warnings.length > 0 && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 px-2.5 py-1.5 text-[11px] text-amber-200 space-y-0.5">
          {sim.warnings.map((w, idx) => (
            <div key={idx} className="flex items-start gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      {/* Playback Controls + Timeline */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/70 px-2.5 py-2">
        <button
          type="button"
          disabled={sim.segments.length === 0}
          onClick={() => {
            if (currentTimeSec >= sim.totalCycleSec - 0.01) {
              setCurrentTimeSec(0);
            }
            setPlaying((p) => !p);
          }}
          className="flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40 cursor-pointer"
        >
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          <span>{playing ? 'Pauza' : 'Start'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setPlaying(false);
            setCurrentTimeSec(0);
          }}
          className="flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-800 cursor-pointer"
          title="Powrót na początek programu"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>

        <div className="flex items-center gap-1">
          {SPEED_OPTIONS.map((sp) => (
            <button
              key={sp}
              type="button"
              onClick={() => setSpeed(sp)}
              className={`rounded-md px-1.5 py-0.5 text-[10px] font-mono-num font-semibold cursor-pointer ${
                speed === sp
                  ? 'bg-sky-500 text-zinc-950'
                  : 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {sp}×
            </button>
          ))}
        </div>

        <input
          type="range"
          min={0}
          max={Math.max(0.1, sim.totalCycleSec)}
          step={0.05}
          value={Math.min(currentTimeSec, Math.max(0.1, sim.totalCycleSec))}
          onChange={(e) => {
            setPlaying(false);
            setCurrentTimeSec(Number(e.target.value));
          }}
          aria-label="Oś czasu symulacji CNC"
          className="flex-1 min-w-[140px] accent-emerald-400 cursor-pointer"
        />

        <span className="text-[11px] font-mono-num text-zinc-300 whitespace-nowrap">
          {formatDuration(currentTimeSec)} / {formatDuration(sim.totalCycleSec)}
        </span>
      </div>

      {/* Live Toolpath Canvas SVG */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-start">
        <div className="lg:col-span-2 rounded-lg border border-zinc-800 bg-zinc-950 p-2">
          <svg
            viewBox={`0 0 ${vw} ${vh}`}
            className="w-full max-h-[260px] h-auto"
          >
            {/* Board stock rectangle */}
            <rect
              x={pad}
              y={pad}
              width={map.faceWidthMm}
              height={map.faceHeightMm}
              fill="#18181b"
              stroke="#52525b"
              strokeWidth={Math.max(1.5, vw * 0.0022)}
            />
            {/* G54 Origin Marker */}
            <circle
              cx={toSvgX(0)}
              cy={toSvgY(0)}
              r={Math.max(5, vw * 0.007)}
              fill="none"
              stroke="#ef4444"
              strokeWidth={Math.max(1.2, vw * 0.002)}
            />

            {/* All toolpath segments */}
            {sim.segments.map((seg, idx) => {
              const isDone = idx <= spindleState.completedCount;
              const isRapid = seg.kind === 'rapid';
              const strokeColor = isRapid
                ? isDone
                  ? '#38bdf8'
                  : '#1e3a5f'
                : seg.kind === 'drill'
                  ? isDone
                    ? '#f59e0b'
                    : '#452c07'
                  : seg.kind === 'cutout'
                    ? isDone
                      ? '#f87171'
                      : '#451212'
                    : isDone
                      ? '#34d399'
                      : '#0d3b2b';
              const sw = Math.max(1.4, vw * (isRapid ? 0.0018 : 0.0032));

              if (seg.kind === 'drill') {
                return (
                  <circle
                    key={seg.id}
                    cx={toSvgX(seg.x2)}
                    cy={toSvgY(seg.y2)}
                    r={Math.max(seg.toolDiameterMm * 0.5, vw * 0.004)}
                    fill={isDone ? 'rgba(245, 158, 11, 0.35)' : 'none'}
                    stroke={strokeColor}
                    strokeWidth={sw}
                  />
                );
              }

              return (
                <line
                  key={seg.id}
                  x1={toSvgX(seg.x1)}
                  y1={toSvgY(seg.y1)}
                  x2={toSvgX(seg.x2)}
                  y2={toSvgY(seg.y2)}
                  stroke={strokeColor}
                  strokeWidth={sw}
                  strokeDasharray={isRapid ? `${sw * 3} ${sw * 2}` : undefined}
                  strokeLinecap="round"
                />
              );
            })}

            {/* Active Spindle Head */}
            {sim.segments.length > 0 && (
              <g>
                <circle
                  cx={toSvgX(spindleState.x)}
                  cy={toSvgY(spindleState.y)}
                  r={Math.max(
                    (spindleState.activeSeg?.toolDiameterMm ?? 8) * 0.65,
                    vw * 0.011
                  )}
                  fill="rgba(16, 185, 129, 0.25)"
                  stroke="#10b981"
                  strokeWidth={Math.max(2, vw * 0.003)}
                />
                <circle
                  cx={toSvgX(spindleState.x)}
                  cy={toSvgY(spindleState.y)}
                  r={Math.max(2.5, vw * 0.004)}
                  fill="#ffffff"
                />
              </g>
            )}
          </svg>
        </div>

        {/* Live Spindle Telemetry & Operation Log */}
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-2.5 space-y-2 text-[11px]">
          <div className="flex items-center justify-between border-b border-zinc-800 pb-1.5">
            <span className="font-semibold text-zinc-200">Aktualny krok</span>
            <span className="font-mono-num text-emerald-300">
              {sim.segments.length > 0
                ? `${Math.min(spindleState.completedCount + 1, sim.segments.length)} / ${sim.segments.length}`
                : '0 / 0'}
            </span>
          </div>
          {spindleState.activeSeg ? (
            <div className="space-y-1">
              <div className="font-medium text-white truncate" title={spindleState.activeSeg.label}>
                {spindleState.activeSeg.label}
              </div>
              <div className="grid grid-cols-2 gap-1 text-[10px] font-mono-num text-zinc-300">
                <div>
                  Narz.: <span className="text-amber-300">T{String(spindleState.activeSeg.toolNumber).padStart(2, '0')}</span>
                </div>
                <div>
                  Ø: <span className="text-sky-300">{spindleState.activeSeg.toolDiameterMm} mm</span>
                </div>
                <div>
                  X: <span className="text-white">{spindleState.x.toFixed(1)}</span>
                </div>
                <div>
                  Y: <span className="text-white">{spindleState.y.toFixed(1)}</span>
                </div>
                <div>
                  Z: <span className="text-amber-200">{spindleState.activeSeg.zDepthMm} mm</span>
                </div>
                <div>
                  Posuw: <span className="text-emerald-300">{spindleState.activeSeg.feedMmMin}</span>
                </div>
              </div>
              <div className="text-[10px] text-zinc-400">
                {spindleState.activeSeg.toolName} · {spindleState.activeSeg.rpm} RPM
              </div>
            </div>
          ) : (
            <p className="text-zinc-500">Brak operacji CNC na tej formatce.</p>
          )}
          <div className="border-t border-zinc-800 pt-1.5 flex flex-wrap gap-2 text-[10px] text-zinc-400">
            <span className="flex items-center gap-1">
              <span className="h-1.5 w-3 bg-sky-400 inline-block" /> G00 (jałowy)
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-amber-400 inline-block" /> Wiercenie
            </span>
            <span className="flex items-center gap-1">
              <span className="h-1.5 w-3 bg-emerald-400 inline-block" /> Frez/Nut
            </span>
            <span className="flex items-center gap-1">
              <span className="h-1.5 w-3 bg-red-400 inline-block" /> Wycięcie
            </span>
          </div>
        </div>
      </div>

      {/* Expandable CNC Tool Magazine Editor */}
      {showMagazine && (
        <div className="rounded-lg border border-amber-500/30 bg-zinc-900/75 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
              <Settings2 className="h-3.5 w-3.5" />
              <span>Magazyn narzędzi CNC (używany w symulacji i eksporcie G-Code .nc)</span>
            </div>
            {onUpdateMagazine && (
              <button
                type="button"
                onClick={() => onUpdateMagazine(DEFAULT_CNC_TOOL_MAGAZINE.map((t) => ({ ...t })))}
                className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-[10px] text-zinc-300 hover:border-amber-400 hover:text-amber-200 cursor-pointer"
              >
                Przywróć domyślne T01–T07
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px] border-collapse">
              <thead>
                <tr className="border-b border-zinc-800 text-zinc-400">
                  <th className="py-1 pr-2">Nr</th>
                  <th className="py-1 px-2">Narzędzie</th>
                  <th className="py-1 px-2 text-right">Ø [mm]</th>
                  <th className="py-1 px-2 text-right">RPM</th>
                  <th className="py-1 px-2 text-right">Posuw [mm/min]</th>
                  <th className="py-1 px-2 text-right">Zagłęb. [mm/min]</th>
                  <th className="py-1 pl-2 text-right">Warstwa Z [mm]</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {resolvedMag.map((tool) => (
                  <tr key={tool.toolNumber} className="text-zinc-200">
                    <td className="py-1 pr-2 font-mono-num font-semibold text-amber-300">
                      T{String(tool.toolNumber).padStart(2, '0')}
                    </td>
                    <td className="py-1 px-2 text-zinc-300 whitespace-nowrap">{tool.name}</td>
                    <td className="py-1 px-2 text-right">
                      <input
                        type="number"
                        min={1}
                        max={60}
                        step={0.5}
                        disabled={!onUpdateMagazine}
                        value={tool.diameterMm}
                        onChange={(e) =>
                          handleEditTool(tool.toolNumber, {
                            diameterMm: Math.max(1, Number(e.target.value) || tool.diameterMm),
                          })
                        }
                        className="w-16 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-right font-mono-num text-white"
                      />
                    </td>
                    <td className="py-1 px-2 text-right">
                      <input
                        type="number"
                        min={1000}
                        max={24000}
                        step={500}
                        disabled={!onUpdateMagazine}
                        value={tool.rpm}
                        onChange={(e) =>
                          handleEditTool(tool.toolNumber, {
                            rpm: Math.max(1000, Number(e.target.value) || tool.rpm),
                          })
                        }
                        className="w-20 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-right font-mono-num text-white"
                      />
                    </td>
                    <td className="py-1 px-2 text-right">
                      <input
                        type="number"
                        min={200}
                        max={12000}
                        step={100}
                        disabled={!onUpdateMagazine}
                        value={tool.feedMmMin}
                        onChange={(e) =>
                          handleEditTool(tool.toolNumber, {
                            feedMmMin: Math.max(200, Number(e.target.value) || tool.feedMmMin),
                          })
                        }
                        className="w-20 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-right font-mono-num text-white"
                      />
                    </td>
                    <td className="py-1 px-2 text-right">
                      <input
                        type="number"
                        min={100}
                        max={4000}
                        step={50}
                        disabled={!onUpdateMagazine}
                        value={tool.plungeMmMin}
                        onChange={(e) =>
                          handleEditTool(tool.toolNumber, {
                            plungeMmMin: Math.max(100, Number(e.target.value) || tool.plungeMmMin),
                          })
                        }
                        className="w-20 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-right font-mono-num text-white"
                      />
                    </td>
                    <td className="py-1 pl-2 text-right">
                      <input
                        type="number"
                        min={1}
                        max={25}
                        step={0.5}
                        disabled={!onUpdateMagazine}
                        value={tool.stepdownMm}
                        onChange={(e) =>
                          handleEditTool(tool.toolNumber, {
                            stepdownMm: Math.max(1, Number(e.target.value) || tool.stepdownMm),
                          })
                        }
                        className="w-16 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-right font-mono-num text-white"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
});
CncSimulatorPanel.displayName = 'CncSimulatorPanel';
