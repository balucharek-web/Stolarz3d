import React from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Focus } from 'lucide-react';
import { CameraPreset } from '../types/furniture';

interface ViewCubeProps {
  onSelectView: (preset: CameraPreset) => void;
  onFocusAll: () => void;
  onOrbitStep?: (deltaAzimuthDeg: number, deltaPolarDeg: number) => void;
  cameraProjection?: 'perspective' | 'orthographic';
  onToggleProjection?: () => void;
  inspectorOpen?: boolean;
}

/**
 * Architectural Studio Camera Compass (Desktop/Tablet) tucked cleanly in the top-right corner
 * for 1-click orthographic, isometric & smooth directional orbit navigation. Automatically shifts
 * beside InspectorDrawer when open so it never collides or gets covered.
 */
export const ViewCube: React.FC<ViewCubeProps> = React.memo(({
  onSelectView,
  onFocusAll,
  onOrbitStep,
  cameraProjection = 'perspective',
  onToggleProjection,
  inspectorOpen = false,
}) => {
  const btn =
    'flex h-7 items-center justify-center rounded-lg text-[10px] font-medium tracking-tight text-zinc-300 hover:bg-white/[0.1] hover:text-white active:scale-[0.97] transition-all cursor-pointer select-none';

  return (
    <div
      aria-label="Kompas widoków kamery 3D"
      className={`hidden sm:flex studio-glass fixed top-[62px] z-20 flex-col gap-1 rounded-2xl p-1.5 transition-[right] duration-200 ease-out ${
        inspectorOpen ? 'right-[372px]' : 'right-3.5'
      }`}
    >
      <div className="grid grid-cols-3 gap-1 w-[132px]">
        <button
          type="button"
          onClick={() => onSelectView('iso')}
          className={`${btn} bg-amber-500/15 text-amber-300 hover:bg-amber-500 hover:text-zinc-950 font-semibold`}
          title="Widok izometryczny 3D"
        >
          3D
        </button>
        <button
          type="button"
          onClick={() => onSelectView('top')}
          className={`${btn} bg-white/[0.04]`}
          title="Widok z góry (rzut)"
        >
          Góra
        </button>
        <button
          type="button"
          onClick={onFocusAll}
          className={`${btn} bg-white/[0.04] text-zinc-400`}
          title="Dopasuj cały projekt (F)"
          aria-label="Dopasuj widok"
        >
          <Focus className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => onSelectView('left')}
          className={`${btn} bg-white/[0.04]`}
          title="Widok z lewej strony"
        >
          Lewy
        </button>
        <button
          type="button"
          onClick={() => onSelectView('front')}
          className={`${btn} bg-white/[0.1] text-white font-semibold`}
          title="Widok z przodu"
        >
          Przód
        </button>
        <button
          type="button"
          onClick={() => onSelectView('right')}
          className={`${btn} bg-white/[0.04]`}
          title="Widok z prawej strony"
        >
          Prawy
        </button>

        <button
          type="button"
          onClick={() => onSelectView('back')}
          className={`${btn} h-6 bg-white/[0.03] text-zinc-400`}
          title="Widok z tyłu (plecy modelu)"
        >
          Tył
        </button>
        <button
          type="button"
          onClick={() => onSelectView('bottom')}
          className={`${btn} h-6 bg-white/[0.03] text-zinc-400`}
          title="Widok od dołu (spód / okapy)"
        >
          Dół
        </button>
        {onToggleProjection ? (
          <button
            type="button"
            onClick={onToggleProjection}
            className={`${btn} h-6 font-mono-num ${
              cameraProjection === 'orthographic'
                ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40 font-semibold'
                : 'bg-white/[0.03] text-zinc-400'
            }`}
            title="Przełącz rzut: Perspektywa / Ortograficzny CAD (klawisz P)"
          >
            {cameraProjection === 'orthographic' ? 'Orto' : 'Persp'}
          </button>
        ) : (
          <div />
        )}
      </div>

      {onOrbitStep && (
        <div className="grid grid-cols-4 gap-1 w-[132px] pt-0.5 border-t border-white/[0.06]">
          <button
            type="button"
            onClick={() => onOrbitStep(-22.5, 0)}
            className={`${btn} h-6 bg-white/[0.04]`}
            title="Obróć widok w lewo (strzałka ←)"
            aria-label="Obróć kamerę w lewo"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onOrbitStep(0, -15)}
            className={`${btn} h-6 bg-white/[0.04]`}
            title="Pochyl widok w górę (strzałka ↑)"
            aria-label="Obróć kamerę w górę"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onOrbitStep(0, 15)}
            className={`${btn} h-6 bg-white/[0.04]`}
            title="Pochyl widok w dół (strzałka ↓)"
            aria-label="Obróć kamerę w dół"
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onOrbitStep(22.5, 0)}
            className={`${btn} h-6 bg-white/[0.04]`}
            title="Obróć widok w prawo (strzałka →)"
            aria-label="Obróć kamerę w prawo"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
});
ViewCube.displayName = 'ViewCube';
