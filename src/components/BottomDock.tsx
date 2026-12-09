import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ArrowDownToLine,
  Boxes,
  Camera,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Copy,
  Crosshair,
  DoorOpen,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FolderOpen,
  Gamepad2,
  Grid2X2,
  Group,
  Hammer,
  HelpCircle,
  Layers,
  LayoutPanelTop,
  Lightbulb,
  ListOrdered,
  Magnet,
  Map,
  Maximize2,
  MonitorPlay,
  Moon,
  MousePointer2,
  Move,
  Palette,
  PenTool,
  Redo2,
  RotateCw,
  Ruler,
  Scissors,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Sun,
  Trash2,
  Undo2,
  Ungroup,
  Wrench,
  X,
} from 'lucide-react';
import {
  AlignMode,
  CameraPreset,
  EditorTool,
  FitTargetMode,
  MaterialId,
  SceneBackdropTheme,
  SCREW_CATALOG,
  ScrewType,
  StudioLighting,
} from '../types/furniture';
import type { CarpentryJoinMode, CarpentryJoineryActionMode } from '../engine/carpentry';

export type UiMode = 'simple' | 'expert';
export type SelectionScope = 'group' | 'part';
type MobileSheetTab = 'tools' | 'view' | 'project';

interface BottomDockProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  uiMode: UiMode;
  onChangeUiMode: (mode: UiMode) => void;
  selectionScope: SelectionScope;
  onToggleSelectionScope: () => void;
  activeGroupEditLabel: string | null;
  onExitGroupEdit: () => void;
  selectedInGroup: boolean;
  onSelectWholeGroup: () => void;
  onEnterSinglePartEdit: () => void;
  nudgePadOpen: boolean;
  onToggleNudgePad: () => void;
  multiSelectMode?: boolean;
  onToggleMultiSelectMode?: () => void;
  tool: EditorTool;
  onChangeTool: (tool: EditorTool) => void;
  activeScrewType: ScrewType;
  onChangeScrewType: (type: ScrewType) => void;
  screwJointsOnly: boolean;
  onToggleScrewJointsOnly: () => void;
  snapMm: number;
  onCycleSnap: () => void;
  magneticSnap: boolean;
  onToggleMagneticSnap: () => void;
  showDimensions: boolean;
  onToggleShowDimensions: () => void;
  xrayMode: boolean;
  onToggleXray: () => void;
  showFasteners: boolean;
  onToggleShowFasteners: () => void;
  ledUnderCabinet: boolean;
  onToggleLedUnderCabinet: () => void;
  measurementsCount: number;
  onClearMeasurements: () => void;
  explodedAmount: number;
  onChangeExploded: (val: number) => void;
  openAmount: number;
  onChangeOpenAmount: (val: number) => void;
  assemblyStep: number;
  onToggleAssemblyMode: () => void;
  lighting: StudioLighting;
  onCycleLighting: () => void;
  onCameraPreset: (preset: CameraPreset) => void;
  onFocusAll?: () => void;
  onAutoFasteners: () => void;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel?: string | null;
  redoLabel?: string | null;
  onUndo: () => void;
  onRedo: () => void;
  selectedPartName: string | null;
  selectedCabinetName?: string | null;
  selectedCount: number;
  selectedIsSingleWholeGroup?: boolean;
  canGroupSelected?: boolean;
  addingToExistingGroup?: boolean;
  selectedCanUngroup: boolean;
  canEditParametricCabinet?: boolean;
  pairGapLabel?: string | null;
  canFitToSpace?: boolean;
  onFitToSpace?: () => void;
  onFitToAdjacentSurface?: () => void;
  onStartFitTargetPick?: (mode: FitTargetMode) => void;
  detectedCavityLabel?: string | null;
  onFillSelectedCavity?: (materialId: MaterialId) => void;
  onSelectAllParts?: () => void;
  latestMeasurementLabel?: string | null;
  selectedFastenerLabel: string | null;
  onAlignSelected: (mode: AlignMode) => void;
  onJoinSelected?: (mode: CarpentryJoinMode) => void;
  onDistributeSelected: (axis: 'x' | 'y' | 'z') => void;
  onGroupSelected: () => void;
  onUngroupSelected: () => void;
  onOpenInspector: () => void;
  onEditParametricCabinet?: () => void;
  onRotateSelected90?: () => void;
  onRotateAxis?: (axis: 'x' | 'y' | 'z', deltaDeg: number) => void;
  onQuickOrientation?: (preset: 'upright' | 'flat_x' | 'flat_z') => void;
  onDuplicateSelected?: () => void;
  onDropSelectedToFloor?: () => void;
  onDeleteSelected?: () => void;
  onDeleteSelectedFastener: () => void;
  onOpenProjects: () => void;
  onOpenTemplates: () => void;
  onOpenPartsList: () => void;
  onOpenMaterials: () => void;
  onOpenCabinetBuilder: () => void;
  onOpenCutList: () => void;
  onOpenSketch2D?: () => void;
  onOpenShortcuts?: () => void;
  onOpenCommandPalette?: () => void;
  onSnapshot: () => void;
  viewMode?: '3d' | 'plan2d';
  onToggleViewMode?: () => void;
  sceneTheme?: SceneBackdropTheme;
  onCycleSceneTheme?: () => void;
  onEnterPresentation?: () => void;
  onAddCornerBracket?: () => void;
  onAddArchBetweenPosts?: () => void;
  sectionPlaneEnabled?: boolean;
  onToggleSectionPlane?: () => void;
  p2pMoveActive?: boolean;
  onStartP2PMove?: () => void;
  onStartRoofTrimPick?: () => void;
  onOpenTimberBuilder?: () => void;
  onMirrorSelectedGroup?: (axis: 'x' | 'z', asDuplicate: boolean) => void;
  onApplyCarpentryJoinery?: (mode: CarpentryJoineryActionMode) => void;
  regionSelectActive?: boolean;
  onStartRegionSelect?: () => void;
  canCutWallArchOpening?: boolean;
  onCutWallArchOpening?: () => void;
  onOpenSpacingLayout?: () => void;
}

const QUICK_INFILL_MATERIALS: Array<{ id: MaterialId; label: string }> = [
  { id: 'styrofoam_eps', label: 'Styropian EPS' },
  { id: 'mineral_wool', label: 'Wełna min.' },
  { id: 'osb3', label: 'Płyta OSB' },
  { id: 'birch_plywood', label: 'Sklejka' },
  { id: 'white_matte', label: 'Płyta biała' },
  { id: 'oak_sonoma', label: 'Dąb Sonoma' },
  { id: 'glass_clear', label: 'Szkło' },
];

const LIGHTING_LABELS: Record<StudioLighting, string> = {
  daylight: 'Dzień',
  studio: 'Studio',
  warm: 'Ciepłe',
  photoreal: 'Studio HQ',
};

const THEME_LABELS: Record<SceneBackdropTheme, string> = {
  studio_light: 'Jasne',
  workshop_dark: 'Ciemne',
  blueprint_sketch: 'Szkic',
};

export const BottomDock: React.FC<BottomDockProps> = React.memo(({
  collapsed,
  onToggleCollapse,
  uiMode,
  onChangeUiMode,
  selectionScope,
  onToggleSelectionScope,
  activeGroupEditLabel,
  onExitGroupEdit,
  selectedInGroup,
  onSelectWholeGroup,
  onEnterSinglePartEdit,
  nudgePadOpen,
  onToggleNudgePad,
  multiSelectMode = false,
  onToggleMultiSelectMode,
  tool,
  onChangeTool,
  activeScrewType,
  onChangeScrewType,
  screwJointsOnly,
  onToggleScrewJointsOnly,
  snapMm,
  onCycleSnap,
  magneticSnap,
  onToggleMagneticSnap,
  showDimensions,
  onToggleShowDimensions,
  xrayMode,
  onToggleXray,
  showFasteners,
  onToggleShowFasteners,
  ledUnderCabinet,
  onToggleLedUnderCabinet,
  measurementsCount,
  onClearMeasurements,
  explodedAmount,
  onChangeExploded,
  openAmount,
  onChangeOpenAmount,
  assemblyStep,
  onToggleAssemblyMode,
  lighting,
  onCycleLighting,
  onCameraPreset,
  onFocusAll,
  onAutoFasteners,
  canUndo,
  canRedo,
  undoLabel = null,
  redoLabel = null,
  onUndo,
  onRedo,
  selectedPartName,
  selectedCabinetName = null,
  selectedCount,
  selectedIsSingleWholeGroup = false,
  canGroupSelected = false,
  addingToExistingGroup = false,
  selectedCanUngroup,
  canEditParametricCabinet = false,
  pairGapLabel = null,
  canFitToSpace = false,
  onFitToSpace,
  detectedCavityLabel = null,
  onFillSelectedCavity,
  onSelectAllParts,
  latestMeasurementLabel = null,
  selectedFastenerLabel,
  onAlignSelected,
  onJoinSelected,
  onDistributeSelected,
  onGroupSelected,
  onUngroupSelected,
  onOpenInspector,
  onEditParametricCabinet,
  onRotateSelected90,
  onRotateAxis,
  onQuickOrientation,
  onDuplicateSelected,
  onDropSelectedToFloor,
  onDeleteSelected,
  onDeleteSelectedFastener,
  onOpenProjects,
  onOpenTemplates,
  onOpenPartsList,
  onOpenMaterials,
  onOpenCabinetBuilder,
  onOpenCutList,
  onOpenSketch2D,
  onOpenShortcuts,
  onOpenCommandPalette,
  onSnapshot,
  viewMode = '3d',
  onToggleViewMode,
  sceneTheme = 'studio_light',
  onCycleSceneTheme,
  onEnterPresentation,
  onAddCornerBracket,
  onAddArchBetweenPosts,
  onFitToAdjacentSurface,
  onStartFitTargetPick,
  sectionPlaneEnabled = false,
  onToggleSectionPlane,
  p2pMoveActive = false,
  onStartP2PMove,
  onStartRoofTrimPick,
  onOpenTimberBuilder,
  onMirrorSelectedGroup,
  onApplyCarpentryJoinery,
  regionSelectActive = false,
  onStartRegionSelect,
  canCutWallArchOpening = false,
  onCutWallArchOpening,
  onOpenSpacingLayout,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileSheetTab>('tools');
  const [fillPickerOpen, setFillPickerOpen] = useState(false);
  const [fitPickerOpen, setFitPickerOpen] = useState(false);
  const [dockMenu, setDockMenu] = useState<'none' | 'view' | 'scene' | 'fit'>('none');
  const desktopDockRef = useRef<HTMLDivElement | null>(null);

  // Close floating popovers on Escape or clicking outside (without blocking 3D orbit drags!)
  useEffect(() => {
    if (dockMenu === 'none' && !fillPickerOpen && !fitPickerOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (desktopDockRef.current && target && desktopDockRef.current.contains(target)) {
        return;
      }
      setDockMenu('none');
      setFillPickerOpen(false);
      setFitPickerOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDockMenu('none');
        setFillPickerOpen(false);
        setFitPickerOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [dockMenu, fillPickerOpen, fitPickerOpen]);

  const isExpert = uiMode === 'expert';
  const hasActiveViewEffect =
    openAmount > 0.02 ||
    explodedAmount > 0.02 ||
    showDimensions ||
    ledUnderCabinet ||
    assemblyStep > 0 ||
    !showFasteners;

  const desktopRailTools: Array<{
    id: EditorTool;
    label: string;
    shortcut: string;
    icon: React.ComponentType<{ className?: string }>;
    expertOnly?: boolean;
  }> = [
    { id: 'select', label: 'Zaznacz', shortcut: 'V', icon: MousePointer2 },
    { id: 'move', label: 'Przesuń', shortcut: 'G', icon: Move },
    { id: 'rotate', label: 'Obróć', shortcut: 'R', icon: RotateCw },
    { id: 'resize', label: 'Rozciągnij', shortcut: 'S', icon: Maximize2 },
    { id: 'screw', label: 'Wkręty', shortcut: 'W', icon: Wrench, expertOnly: true },
    { id: 'measure', label: 'Miarka 3D', shortcut: 'T', icon: Ruler, expertOnly: true },
  ];

  const visibleRailTools = desktopRailTools.filter((t) => isExpert || !t.expertOnly);

  const showContextStrip = Boolean(
    selectedPartName ||
      selectedFastenerLabel ||
      activeGroupEditLabel ||
      tool === 'screw' ||
      tool === 'resize' ||
      tool === 'rotate' ||
      tool === 'measure'
  );

  const ctxBtn =
    'flex h-7 items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.04] px-2 text-xs font-medium text-zinc-200 hover:bg-white/[0.1] hover:text-white transition-colors whitespace-nowrap cursor-pointer';

  const alignBtn =
    'flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-zinc-300 hover:bg-white/[0.1] hover:text-white transition-colors cursor-pointer';

  return (
    <>
      {/* =====================================================================
          DESKTOP LEFT VERTICAL CAD TOOL RAIL (>= md)
      ===================================================================== */}
      <aside
        aria-label="Narzędzia CAD"
        className="hidden md:flex studio-glass fixed left-3.5 top-1/2 -translate-y-1/2 z-30 flex-col items-center gap-1 rounded-2xl p-1.5"
      >
        {visibleRailTools.map(({ id, label, shortcut, icon: Icon }) => {
          const active = tool === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onChangeTool(id)}
              aria-label={`${label} (${shortcut})`}
              className={`group relative flex h-10 w-10 items-center justify-center rounded-xl transition-all cursor-pointer ${
                active
                  ? 'bg-amber-500 text-zinc-950 shadow-[0_2px_12px_rgba(245,158,11,0.35)]'
                  : 'text-zinc-300 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <Icon className="h-[18px] w-[18px]" />
              {/* Floating Tooltip + Shortcut Keycap */}
              <span
                role="tooltip"
                className="pointer-events-none absolute left-[calc(100%+10px)] top-1/2 -translate-y-1/2 -translate-x-1 opacity-0 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-150 flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#101216]/95 px-2.5 py-1 text-[11px] font-medium text-zinc-100 shadow-xl whitespace-nowrap"
              >
                <span>{label}</span>
                <kbd className="rounded bg-white/[0.08] px-1 py-0.5 text-[10px] font-mono-num text-zinc-400">
                  {shortcut}
                </kbd>
              </span>
            </button>
          );
        })}

        {onToggleMultiSelectMode && (
          <button
            type="button"
            onClick={onToggleMultiSelectMode}
            aria-label="Zaznacz wiele elementów (Shift + klik)"
            className={`group relative flex h-11 w-11 flex-col items-center justify-center rounded-xl transition-all cursor-pointer ${
              multiSelectMode
                ? 'bg-sky-500 text-zinc-950 shadow-[0_2px_12px_rgba(14,165,233,0.4)]'
                : 'text-zinc-300 hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <CheckSquare className="h-4 w-4" />
            <span className="text-[10px] font-medium leading-none mt-0.5">Wiele</span>
            {selectedCount > 1 && (
              <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-zinc-950 font-mono-num shadow">
                {selectedCount}
              </span>
            )}
            <span
              role="tooltip"
              className="pointer-events-none absolute left-[calc(100%+10px)] top-1/2 -translate-y-1/2 -translate-x-1 opacity-0 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-150 flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#101216]/95 px-2.5 py-1 text-[11px] font-medium text-zinc-100 shadow-xl whitespace-nowrap"
            >
              <span>Zaznacz wiele (łącz elementy)</span>
              <kbd className="rounded bg-white/[0.08] px-1 py-0.5 text-[10px] font-mono-num text-zinc-300">
                Shift+Klik
              </kbd>
            </span>
          </button>
        )}

        {isExpert && (
          <>
            <div className="my-1 h-px w-6 bg-white/[0.08]" />

            {/* SketchUp-Style Group vs Single Part Selection Toggle (Expert CAD only) */}
            <button
              type="button"
              onClick={onToggleSelectionScope}
              aria-label="Przełącz tryb zaznaczania szafka lub pojedyncza płyta"
              className={`group relative flex h-11 w-11 flex-col items-center justify-center rounded-xl transition-all cursor-pointer ${
                selectionScope === 'group'
                  ? 'bg-sky-500/15 text-sky-200 border border-sky-400/30'
                  : 'text-zinc-300 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              {selectionScope === 'group' ? (
                <Boxes className="h-4 w-4" />
              ) : (
                <Square className="h-4 w-4" />
              )}
              <span className="text-[10px] font-medium leading-none mt-0.5">
                {selectionScope === 'group' ? 'Moduł' : 'Płyta'}
              </span>
              <span
                role="tooltip"
                className="pointer-events-none absolute left-[calc(100%+10px)] top-1/2 -translate-y-1/2 -translate-x-1 opacity-0 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-150 rounded-lg border border-white/[0.1] bg-[#101216]/95 px-2.5 py-1 text-[11px] font-medium text-zinc-100 shadow-xl whitespace-nowrap"
              >
                {selectionScope === 'group'
                  ? 'Klik zaznacza całą szafkę jako 1 element'
                  : 'Tryb CNC: klik zaznacza pojedynczą płytę'}
              </span>
            </button>
          </>
        )}

        <div className="my-1 h-px w-6 bg-white/[0.08]" />

        {/* Undo / Redo with descriptive history tooltips */}
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          aria-label={undoLabel ? `Cofnij: ${undoLabel}` : 'Cofnij'}
          className="group relative flex h-10 w-10 items-center justify-center rounded-xl text-zinc-300 hover:bg-white/[0.08] hover:text-white disabled:opacity-25 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          <Undo2 className="h-4 w-4" />
          <span
            role="tooltip"
            className="pointer-events-none absolute left-[calc(100%+10px)] top-1/2 -translate-y-1/2 -translate-x-1 opacity-0 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-150 flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#101216]/95 px-2.5 py-1 text-[11px] font-medium text-zinc-100 shadow-xl whitespace-nowrap"
          >
            <span>{undoLabel ? `Cofnij: ${undoLabel}` : 'Cofnij'}</span>
            <kbd className="rounded bg-white/[0.08] px-1 py-0.5 text-[10px] font-mono-num text-zinc-300">
              Ctrl+Z
            </kbd>
          </span>
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          aria-label={redoLabel ? `Ponów: ${redoLabel}` : 'Ponów'}
          className="group relative flex h-10 w-10 items-center justify-center rounded-xl text-zinc-300 hover:bg-white/[0.08] hover:text-white disabled:opacity-25 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          <Redo2 className="h-4 w-4" />
          <span
            role="tooltip"
            className="pointer-events-none absolute left-[calc(100%+10px)] top-1/2 -translate-y-1/2 -translate-x-1 opacity-0 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-150 flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#101216]/95 px-2.5 py-1 text-[11px] font-medium text-zinc-100 shadow-xl whitespace-nowrap"
          >
            <span>{redoLabel ? `Ponów: ${redoLabel}` : 'Ponów'}</span>
            <kbd className="rounded bg-white/[0.08] px-1 py-0.5 text-[10px] font-mono-num text-zinc-300">
              Ctrl+Y
            </kbd>
          </span>
        </button>
      </aside>

      {/* =====================================================================
          MOBILE-FIRST THUMB DOCK & 3-TAB SHEET (< md)
      ===================================================================== */}
      <div className="md:hidden fixed inset-x-0 bottom-0 z-30 pointer-events-none">
        {/* Contextual Selection / Group-Drill / Rotate Bar above mobile nav */}
        {!mobileMenuOpen &&
          (selectedPartName ||
            selectedFastenerLabel ||
            activeGroupEditLabel ||
            tool === 'screw' ||
            tool === 'rotate' ||
            tool === 'measure') && (
            <div className="studio-glass animate-studio-pop mx-2.5 mb-2 pointer-events-auto flex items-center justify-between gap-1.5 rounded-2xl px-2.5 py-1.5 text-zinc-100">
              {selectedFastenerLabel ? (
                <>
                  <span className="text-xs font-medium text-zinc-200 truncate pl-1">
                    {selectedFastenerLabel}
                  </span>
                  <button
                    type="button"
                    onClick={onDeleteSelectedFastener}
                    className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-red-500/20 px-3 text-xs font-medium text-red-200 active:bg-red-500/35 whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Usuń</span>
                  </button>
                </>
              ) : tool === 'measure' ? (
                <>
                  <span className="text-xs font-medium text-sky-300 truncate pl-1 font-mono-num">
                    {latestMeasurementLabel
                      ? `Pomiar: ${latestMeasurementLabel}`
                      : 'Tapnij 2 punkty w 3D, aby zmierzyć'}
                  </span>
                  {measurementsCount > 0 && (
                    <button
                      type="button"
                      onClick={onClearMeasurements}
                      className="flex min-h-[36px] items-center gap-1 rounded-xl border border-white/[0.1] bg-white/[0.06] px-2.5 text-xs text-zinc-200 whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Wyczyść ({measurementsCount})</span>
                    </button>
                  )}
                </>
              ) : tool === 'rotate' && !selectedPartName ? (
                <span className="text-xs font-medium text-amber-300 truncate pl-1 py-1.5">
                  Obrót 3D: tapnij szafkę lub kantówkę, aby ją obrócić
                </span>
              ) : tool === 'rotate' && selectedPartName && onRotateAxis ? (
                <div className="w-full space-y-1.5 py-0.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[11px] font-semibold text-amber-300 truncate pl-0.5">
                      Obrót: {selectedCabinetName || (selectedCount > 1 ? `Grupa (${selectedCount})` : selectedPartName)}
                    </span>
                    <button
                      type="button"
                      onClick={onToggleNudgePad}
                      className={`flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold shrink-0 ${
                        nudgePadOpen
                          ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                          : 'border-white/[0.12] bg-white/[0.06] text-zinc-100'
                      }`}
                    >
                      <Gamepad2 className="h-3.5 w-3.5 text-amber-400" />
                      <span>Więcej / Dosuń</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-1 overflow-x-auto cad-scroll">
                    {([-90, -45, 45, 90] as const).map((deg) => (
                      <button
                        key={deg}
                        type="button"
                        onClick={() => onRotateAxis('y', deg)}
                        className="flex min-h-[36px] flex-1 min-w-[48px] items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.06] px-2 text-xs font-semibold font-mono-num text-zinc-100 active:bg-amber-500 active:text-zinc-950"
                      >
                        {deg > 0 ? `+${deg}°` : `${deg}°`}
                      </button>
                    ))}
                    {!selectedCabinetName && onQuickOrientation && (
                      <>
                        <button
                          type="button"
                          onClick={() => onQuickOrientation('upright')}
                          className="flex min-h-[36px] items-center justify-center rounded-xl border border-sky-400/30 bg-sky-500/12 px-2.5 text-[11px] font-semibold text-sky-200 active:bg-sky-500 active:text-zinc-950 whitespace-nowrap"
                        >
                          Pion
                        </button>
                        <button
                          type="button"
                          onClick={() => onQuickOrientation('flat_x')}
                          className="flex min-h-[36px] items-center justify-center rounded-xl border border-sky-400/30 bg-sky-500/12 px-2.5 text-[11px] font-semibold text-sky-200 active:bg-sky-500 active:text-zinc-950 whitespace-nowrap"
                        >
                          Poz. ↔
                        </button>
                        <button
                          type="button"
                          onClick={() => onQuickOrientation('flat_z')}
                          className="flex min-h-[36px] items-center justify-center rounded-xl border border-sky-400/30 bg-sky-500/12 px-2.5 text-[11px] font-semibold text-sky-200 active:bg-sky-500 active:text-zinc-950 whitespace-nowrap"
                        >
                          Poz. ↕
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ) : tool === 'screw' ? (
                <>
                  <select
                    aria-label="Rodzaj wkrętu"
                    value={activeScrewType}
                    onChange={(e) => onChangeScrewType(e.target.value as ScrewType)}
                    className="min-h-[38px] min-w-0 flex-1 rounded-xl border border-white/[0.1] bg-white/[0.06] px-2.5 text-xs font-medium text-zinc-100 focus:border-amber-500 focus:outline-none"
                  >
                    {SCREW_CATALOG.map((s) => (
                      <option key={s.id} value={s.id} className="bg-zinc-900">
                        {s.shortName}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={onToggleScrewJointsOnly}
                    className={`flex min-h-[38px] items-center gap-1 rounded-xl border px-2.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                      screwJointsOnly
                        ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-white/[0.08] bg-white/[0.04] text-zinc-400'
                    }`}
                  >
                    <span>Styki</span>
                  </button>
                  <button
                    type="button"
                    onClick={onAutoFasteners}
                    className="flex min-h-[38px] items-center gap-1 rounded-xl bg-amber-500 px-3 text-xs font-semibold text-zinc-950 active:bg-amber-400 whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Auto</span>
                  </button>
                </>
              ) : !selectedPartName && activeGroupEditLabel ? (
                <>
                  <span className="text-xs text-sky-300 truncate pl-1">
                    Wnętrze: {activeGroupEditLabel}
                  </span>
                  <button
                    type="button"
                    onClick={onExitGroupEdit}
                    className="flex min-h-[36px] items-center gap-1 rounded-xl bg-sky-500/20 border border-sky-400/35 px-3 text-xs font-semibold text-sky-200 whitespace-nowrap shrink-0"
                  >
                    <span>Wyjdź z edycji</span>
                  </button>
                </>
              ) : selectedCount >= 2 && !selectedCabinetName && !selectedIsSingleWholeGroup && onJoinSelected ? (
                <div className="w-full space-y-1.5 py-0.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="min-w-0 flex items-center gap-1.5 pl-0.5">
                      <span className="text-[11px] font-semibold text-amber-300 truncate font-mono-num">
                        {selectedCount} elem.
                      </span>
                      {pairGapLabel && (
                        <span className="rounded-md bg-sky-500/15 border border-sky-400/30 px-1.5 py-0.5 text-[10px] font-mono-num text-sky-200 whitespace-nowrap">
                          {pairGapLabel}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {canGroupSelected && (
                        <button
                          type="button"
                          onClick={onGroupSelected}
                          className="flex h-7 items-center gap-1 rounded-lg border border-sky-400/50 bg-sky-500/20 px-2 text-[11px] font-semibold text-sky-100 active:bg-sky-500/35 whitespace-nowrap"
                        >
                          <Group className="h-3.5 w-3.5" />
                          <span>{addingToExistingGroup ? 'Dodaj do grupy' : 'Grupuj'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onToggleNudgePad}
                        aria-label="Pad precyzji"
                        className={`flex h-7 w-7 items-center justify-center rounded-lg border ${
                          nudgePadOpen
                            ? 'border-amber-400/60 bg-amber-500/20 text-amber-300'
                            : 'border-white/[0.1] bg-white/[0.05] text-zinc-200'
                        }`}
                      >
                        <Gamepad2 className="h-3.5 w-3.5" />
                      </button>
                      {onDeleteSelected && (
                        <button
                          type="button"
                          onClick={onDeleteSelected}
                          aria-label="Usuń zaznaczone"
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-red-500/25 bg-red-500/10 text-red-300 active:bg-red-500/25"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 overflow-x-auto cad-scroll">
                    {detectedCavityLabel && onFillSelectedCavity && (
                      <button
                        type="button"
                        onClick={() => setFillPickerOpen((o) => !o)}
                        className="flex min-h-[36px] items-center justify-center gap-1 rounded-xl border border-emerald-400/55 bg-emerald-500/22 px-2.5 text-[11px] font-semibold text-emerald-100 active:bg-emerald-500 active:text-zinc-950 whitespace-nowrap shrink-0"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Wypełnij lukę ({detectedCavityLabel})</span>
                      </button>
                    )}
                    {onOpenSpacingLayout && (
                      <button
                        type="button"
                        onClick={onOpenSpacingLayout}
                        className="flex min-h-[36px] items-center justify-center gap-1 rounded-xl border border-sky-400/50 bg-sky-500/20 px-2.5 text-[11px] font-semibold text-sky-100 active:bg-sky-500 active:text-zinc-950 whitespace-nowrap shrink-0"
                      >
                        <Grid2X2 className="h-3.5 w-3.5" />
                        <span>Rozstaw (mm)</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onJoinSelected('corner_l')}
                      className="flex min-h-[36px] items-center justify-center rounded-xl border border-amber-400/45 bg-amber-500/18 px-2.5 text-[11px] font-semibold text-amber-200 active:bg-amber-500 active:text-zinc-950 whitespace-nowrap shrink-0"
                    >
                      Narożnik 90°
                    </button>
                    <button
                      type="button"
                      onClick={() => onJoinSelected('stack_top')}
                      className="flex min-h-[36px] items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.06] px-2.5 text-[11px] font-semibold text-zinc-100 active:bg-amber-500 active:text-zinc-950 whitespace-nowrap shrink-0"
                    >
                      Na górze
                    </button>
                    <button
                      type="button"
                      onClick={() => onJoinSelected('t_joint')}
                      className="flex min-h-[36px] items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.06] px-2.5 text-[11px] font-semibold text-zinc-100 active:bg-amber-500 active:text-zinc-950 whitespace-nowrap shrink-0"
                    >
                      Środek T
                    </button>
                    <button
                      type="button"
                      onClick={() => onJoinSelected('side_by_side')}
                      className="flex min-h-[36px] items-center justify-center rounded-xl border border-sky-400/35 bg-sky-500/12 px-2.5 text-[11px] font-semibold text-sky-200 active:bg-sky-500 active:text-zinc-950 whitespace-nowrap shrink-0"
                    >
                      Obok siebie
                    </button>
                    <button
                      type="button"
                      onClick={() => onJoinSelected('in_line')}
                      className="flex min-h-[36px] items-center justify-center rounded-xl border border-sky-400/35 bg-sky-500/12 px-2.5 text-[11px] font-semibold text-sky-200 active:bg-sky-500 active:text-zinc-950 whitespace-nowrap shrink-0"
                    >
                      W linii
                    </button>
                    {onAddCornerBracket && (
                      <button
                        type="button"
                        onClick={onAddCornerBracket}
                        className="flex min-h-[36px] items-center justify-center rounded-xl border border-emerald-400/45 bg-emerald-500/18 px-2.5 text-[11px] font-semibold text-emerald-200 active:bg-emerald-500 active:text-zinc-950 whitespace-nowrap shrink-0"
                      >
                        + Kątownik
                      </button>
                    )}
                    {selectedCount === 2 && onAddArchBetweenPosts && (
                      <button
                        type="button"
                        onClick={onAddArchBetweenPosts}
                        className="flex min-h-[36px] items-center justify-center rounded-xl border border-sky-400/50 bg-sky-500/20 px-2.5 text-[11px] font-semibold text-sky-200 active:bg-sky-500 active:text-zinc-950 whitespace-nowrap shrink-0"
                      >
                        + Łuk na słupkach
                      </button>
                    )}
                    {selectedCount === 2 && onApplyCarpentryJoinery && (
                      <>
                        <button
                          type="button"
                          onClick={() => onApplyCarpentryJoinery('half_lap')}
                          className="flex min-h-[36px] items-center justify-center rounded-xl border border-amber-400/40 bg-amber-500/12 px-2.5 text-[11px] font-semibold text-amber-200 active:bg-amber-500 active:text-zinc-950 whitespace-nowrap shrink-0"
                        >
                          Nakładka
                        </button>
                        <button
                          type="button"
                          onClick={() => onApplyCarpentryJoinery('mortise_tenon')}
                          className="flex min-h-[36px] items-center justify-center rounded-xl border border-amber-400/40 bg-amber-500/12 px-2.5 text-[11px] font-semibold text-amber-200 active:bg-amber-500 active:text-zinc-950 whitespace-nowrap shrink-0"
                        >
                          Czop+gniazdo
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => onAlignSelected('front')}
                      className="flex min-h-[36px] items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.05] px-2.5 text-[11px] font-medium text-zinc-200 active:bg-white/[0.14] whitespace-nowrap shrink-0"
                    >
                      Lico
                    </button>
                    {selectedCanUngroup && (
                      <button
                        type="button"
                        onClick={onUngroupSelected}
                        className="flex min-h-[36px] items-center justify-center gap-1 rounded-xl border border-white/[0.1] bg-white/[0.05] px-2.5 text-[11px] font-medium text-zinc-200 active:bg-white/[0.14] whitespace-nowrap shrink-0"
                      >
                        <Ungroup className="h-3.5 w-3.5" />
                        <span>Rozgrupuj</span>
                      </button>
                    )}
                  </div>
                  {fillPickerOpen && detectedCavityLabel && onFillSelectedCavity && (
                    <div className="flex items-center gap-1 overflow-x-auto cad-scroll pt-0.5">
                      {QUICK_INFILL_MATERIALS.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            onFillSelectedCavity(m.id);
                            setFillPickerOpen(false);
                          }}
                          className="rounded-lg border border-emerald-400/40 bg-emerald-950/80 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-100 active:bg-emerald-500 active:text-zinc-950 whitespace-nowrap shrink-0"
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="w-full space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1 pl-1">
                      <div className="text-xs font-semibold text-white truncate">
                        {selectedCabinetName
                          ? selectedCabinetName
                          : selectedIsSingleWholeGroup
                            ? `Grupa (${selectedCount} elem.)`
                            : selectedCount > 1
                              ? `${selectedCount} zaznaczonych`
                              : selectedPartName}
                      </div>
                      {activeGroupEditLabel ? (
                        <button
                          type="button"
                          onClick={onExitGroupEdit}
                          className="text-[11px] font-medium text-sky-300"
                        >
                          ← Wróć do całej grupy
                        </button>
                      ) : !selectedCabinetName && selectedIsSingleWholeGroup ? (
                        <div className="flex items-center gap-2.5 text-[11px]">
                          <button
                            type="button"
                            onClick={onEnterSinglePartEdit}
                            className="font-medium text-sky-300"
                          >
                            Edytuj 1 elem.
                          </button>
                          {onToggleMultiSelectMode && (
                            <button
                              type="button"
                              onClick={onToggleMultiSelectMode}
                              className="font-semibold text-amber-300"
                            >
                              {multiSelectMode ? 'Tapnij elem. do dodania...' : '+ Dodaj do grupy'}
                            </button>
                          )}
                        </div>
                      ) : !selectedCabinetName && onToggleMultiSelectMode ? (
                        <button
                          type="button"
                          onClick={onToggleMultiSelectMode}
                          className="text-[11px] font-medium text-sky-300"
                        >
                          {multiSelectMode
                            ? 'Tapnij kolejne elementy...'
                            : '+ Zaznacz 2. element (połącz)'}
                        </button>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {canCutWallArchOpening && onCutWallArchOpening && (
                        <button
                          type="button"
                          onClick={onCutWallArchOpening}
                          aria-label="Wytnij wejście łukowe w płycie"
                          title="Wytnij lub dopasuj wejście łukowe w tej płycie dokładnie do kantówek przy wejściu, łuku i podwaliny"
                          className="flex min-h-[42px] items-center gap-1 rounded-xl bg-sky-400 px-3 text-xs font-semibold text-zinc-950 active:bg-sky-300 whitespace-nowrap"
                        >
                          <Scissors className="h-3.5 w-3.5" />
                          <span>Wytnij</span>
                        </button>
                      )}
                      {canFitToSpace && (onFitToSpace || onStartFitTargetPick) && (
                        <button
                          type="button"
                          onClick={() => setFitPickerOpen((o) => !o)}
                          aria-label="Dopasuj do ściany lub luki"
                          title="Dopasuj element jako okładzinę, wypełnij lukę lub wskaż cel w 3D"
                          className={`flex min-h-[42px] items-center gap-1 rounded-xl border px-3 text-xs font-semibold whitespace-nowrap ${
                            fitPickerOpen
                              ? 'border-amber-400 bg-amber-500 text-zinc-950'
                              : 'border-white/[0.12] bg-white/[0.06] text-zinc-100 active:bg-white/[0.14]'
                          }`}
                        >
                          <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                          <span>Dopasuj</span>
                        </button>
                      )}
                      {selectedIsSingleWholeGroup && detectedCavityLabel && onFillSelectedCavity && (
                        <button
                          type="button"
                          onClick={() => setFillPickerOpen((o) => !o)}
                          aria-label="Wypełnij środek ramy"
                          className="flex min-h-[42px] items-center gap-1 rounded-xl border border-emerald-400/50 bg-emerald-500/20 px-3 text-xs font-semibold text-emerald-200 active:bg-emerald-500 active:text-zinc-950 whitespace-nowrap"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>Wypełnij</span>
                        </button>
                      )}
                      {selectedIsSingleWholeGroup && !selectedCabinetName && selectedCanUngroup && (
                        <button
                          type="button"
                          onClick={onUngroupSelected}
                          aria-label="Rozgrupuj"
                          title="Rozgrupuj"
                          className="flex h-[42px] w-[42px] items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.05] text-zinc-200 active:bg-white/[0.12]"
                        >
                          <Ungroup className="h-4 w-4" />
                        </button>
                      )}
                      {onOpenSpacingLayout && !selectedCabinetName && (
                        <button
                          type="button"
                          onClick={onOpenSpacingLayout}
                          aria-label="Rozstaw 4 nogi lub siatkę elementów"
                          title="Rozstaw 4 nogi / siatkę (mm)"
                          className="flex h-[42px] w-[42px] items-center justify-center rounded-xl border border-sky-400/35 bg-sky-500/15 text-sky-200 active:bg-sky-500 active:text-zinc-950"
                        >
                          <Grid2X2 className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onToggleNudgePad}
                        aria-label="Pad precyzyjnego przesuwania"
                        title="Pad precyzji ±mm"
                        className={`flex h-[42px] w-[42px] items-center justify-center rounded-xl border transition-colors ${
                          nudgePadOpen
                            ? 'border-amber-400/60 bg-amber-500/20 text-amber-300'
                            : 'border-white/[0.08] bg-white/[0.05] text-zinc-200 active:bg-white/[0.12]'
                        }`}
                      >
                        <Gamepad2 className="h-4 w-4" />
                      </button>
                      {onRotateSelected90 && !selectedIsSingleWholeGroup && (
                        <button
                          type="button"
                          onClick={onRotateSelected90}
                          aria-label="Obróć o 90 stopni"
                          className="flex h-[42px] w-[42px] items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.05] text-zinc-200 active:bg-white/[0.12]"
                        >
                          <RotateCw className="h-4 w-4" />
                        </button>
                      )}
                      {onDeleteSelected && (
                        <button
                          type="button"
                          onClick={onDeleteSelected}
                          aria-label="Usuń zaznaczone"
                          className="flex h-[42px] w-[42px] items-center justify-center rounded-xl border border-red-500/25 bg-red-500/10 text-red-300 active:bg-red-500/25"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                      {canEditParametricCabinet && onEditParametricCabinet && (
                        <button
                          type="button"
                          onClick={onEditParametricCabinet}
                          aria-label="Edytuj szafkę w kreatorze"
                          className="flex h-[42px] w-[42px] items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.08] text-zinc-100 active:bg-white/[0.16]"
                        >
                          <LayoutPanelTop className="h-4 w-4 text-amber-400" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onOpenInspector}
                        className="flex min-h-[42px] items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 text-xs font-semibold text-zinc-950 active:bg-amber-400 whitespace-nowrap"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        <span>Edytuj</span>
                      </button>
                    </div>
                  </div>
                  {fitPickerOpen && canFitToSpace && (
                    <div className="flex items-center gap-1 overflow-x-auto cad-scroll pt-0.5">
                      {onStartRegionSelect && (
                        <button
                          type="button"
                          onClick={() => {
                            onStartRegionSelect();
                            setFitPickerOpen(false);
                          }}
                          className="flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-950 active:bg-emerald-400 whitespace-nowrap shrink-0"
                        >
                          <Square className="h-3 w-3" />
                          <span>Obszar 3D (A→B)</span>
                        </button>
                      )}
                      {onStartFitTargetPick && (
                        <button
                          type="button"
                          onClick={() => {
                            onStartFitTargetPick('surface_cover');
                            setFitPickerOpen(false);
                          }}
                          className="flex items-center gap-1 rounded-lg border border-emerald-400/50 bg-emerald-950/80 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-100 active:bg-emerald-500 active:text-zinc-950 whitespace-nowrap shrink-0"
                        >
                          <Crosshair className="h-3 w-3" />
                          <span>Dopasuj do...</span>
                        </button>
                      )}
                      {onFitToAdjacentSurface && (
                        <button
                          type="button"
                          onClick={() => {
                            onFitToAdjacentSurface();
                            setFitPickerOpen(false);
                          }}
                          className="rounded-lg border border-emerald-400/45 bg-emerald-950/80 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-100 active:bg-emerald-500 active:text-zinc-950 whitespace-nowrap shrink-0"
                        >
                          Okładzina (zewn.)
                        </button>
                      )}
                      {onFitToSpace && (
                        <button
                          type="button"
                          onClick={() => {
                            onFitToSpace();
                            setFitPickerOpen(false);
                          }}
                          className="rounded-lg border border-sky-400/45 bg-sky-950/70 px-2.5 py-1.5 text-[11px] font-semibold text-sky-100 active:bg-sky-500 active:text-zinc-950 whitespace-nowrap shrink-0"
                        >
                          Wypełnij lukę
                        </button>
                      )}
                    </div>
                  )}
                  {fillPickerOpen && selectedIsSingleWholeGroup && detectedCavityLabel && onFillSelectedCavity && (
                    <div className="flex items-center gap-1 overflow-x-auto cad-scroll pt-0.5">
                      <span className="text-[10px] text-emerald-300 font-mono-num whitespace-nowrap shrink-0 pl-1">
                        Luka {detectedCavityLabel}:
                      </span>
                      {QUICK_INFILL_MATERIALS.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            onFillSelectedCavity(m.id);
                            setFillPickerOpen(false);
                          }}
                          className="rounded-lg border border-emerald-400/40 bg-emerald-950/80 px-2.5 py-1 text-[11px] font-semibold text-emerald-100 active:bg-emerald-500 active:text-zinc-950 whitespace-nowrap shrink-0"
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

        {/* Mobile 3-Tab Bottom Sheet ("Narzędzia" | "Widok 3D" | "Projekt") */}
        {mobileMenuOpen && (
          <>
            <div
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0 z-0 bg-black/50 backdrop-blur-[2px] pointer-events-auto"
              aria-hidden="true"
            />
            <div className="studio-sheet animate-studio-sheet relative z-10 mx-0 pointer-events-auto max-h-[76dvh] flex flex-col rounded-t-3xl border-b-0 text-zinc-100 overflow-hidden">
              {/* Drag Handle + Header + 3-Way Tab Selector */}
              <div className="px-4 pt-2.5 pb-3 border-b border-white/[0.08] space-y-3 shrink-0">
                <div className="flex justify-center">
                  <div className="h-1 w-10 rounded-full bg-white/20" />
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-0.5 rounded-xl bg-white/[0.05] p-0.5 border border-white/[0.08]">
                    <button
                      type="button"
                      onClick={() => onChangeUiMode('simple')}
                      className={`min-h-[32px] rounded-lg px-3 text-xs font-medium transition-colors ${
                        !isExpert
                          ? 'bg-amber-500 text-zinc-950 font-semibold'
                          : 'text-zinc-400'
                      }`}
                    >
                      Prosty
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeUiMode('expert')}
                      className={`min-h-[32px] rounded-lg px-3 text-xs font-medium transition-colors ${
                        isExpert
                          ? 'bg-amber-500 text-zinc-950 font-semibold'
                          : 'text-zinc-400'
                      }`}
                    >
                      Ekspert
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {onOpenCommandPalette && (
                      <button
                        type="button"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          onOpenCommandPalette();
                        }}
                        className="flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.05] px-2.5 text-xs font-medium text-zinc-200 active:bg-white/[0.12]"
                        aria-label="Szukaj polecenia"
                      >
                        <Search className="h-3.5 w-3.5 text-amber-400" />
                        <span>Szukaj</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-400 active:bg-white/[0.08]"
                      aria-label="Zamknij menu"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1 rounded-xl bg-white/[0.04] p-1 border border-white/[0.07]">
                  {(
                    [
                      { id: 'tools', label: 'Narzędzia' },
                      { id: 'view', label: 'Widok 3D' },
                      { id: 'project', label: 'Projekt' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setMobileTab(t.id)}
                      className={`min-h-[36px] rounded-lg text-xs font-medium transition-colors ${
                        mobileTab === t.id
                          ? 'bg-white/[0.12] text-white font-semibold shadow-sm'
                          : 'text-zinc-400'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Scrollable Active Tab Body */}
              <div className="cad-scroll overflow-y-auto px-4 py-3.5 space-y-4">
                {mobileTab === 'tools' && (
                  <>
                    {/* Quick Builders */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          onOpenCabinetBuilder();
                        }}
                        className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-amber-500 px-3 text-xs font-semibold text-zinc-950 active:bg-amber-400"
                      >
                        <LayoutPanelTop className="h-4 w-4" />
                        <span>Kreator szafki</span>
                      </button>
                      {onOpenSketch2D && (
                        <button
                          type="button"
                          onClick={() => {
                            setMobileMenuOpen(false);
                            onOpenSketch2D();
                          }}
                          className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.05] px-3 text-xs font-medium text-zinc-100 active:bg-white/[0.1]"
                        >
                          <PenTool className="h-4 w-4 text-amber-400" />
                          <span>Szkic 2D</span>
                        </button>
                      )}
                      {onOpenTimberBuilder && (
                        <button
                          type="button"
                          onClick={() => {
                            setMobileMenuOpen(false);
                            onOpenTimberBuilder();
                          }}
                          className="col-span-2 flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-amber-500/50 bg-amber-500/15 px-3 text-xs font-semibold text-amber-200 active:bg-amber-500/25"
                        >
                          <Hammer className="h-4 w-4 text-amber-400" />
                          <span>Kreator konstrukcji i dachu 3D</span>
                        </button>
                      )}
                      {onStartRegionSelect && (
                        <button
                          type="button"
                          onClick={() => {
                            setMobileMenuOpen(false);
                            onStartRegionSelect();
                          }}
                          className={`col-span-2 flex min-h-[46px] items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold ${
                            regionSelectActive
                              ? 'border-emerald-300 bg-emerald-500 text-zinc-950'
                              : 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200 active:bg-emerald-500/30'
                          }`}
                        >
                          <Square className="h-4 w-4 shrink-0" />
                          <span>Obszar 3D — wypełnij / dopasuj / wytnij</span>
                        </button>
                      )}
                    </div>

                    {/* Expert Extra CAD Tools */}
                    {isExpert && (
                      <div className="grid grid-cols-2 gap-2 pt-3 border-t border-white/[0.08]">
                        {(
                          [
                            { id: 'rotate', label: 'Obróć 3D', icon: RotateCw },
                            { id: 'measure', label: 'Miarka 3D', icon: Ruler },
                          ] as const
                        ).map(({ id, label, icon: Icon }) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => {
                              onChangeTool(id);
                              setMobileMenuOpen(false);
                            }}
                            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border text-xs font-medium ${
                              tool === id
                                ? 'border-amber-400/60 bg-amber-500/18 text-amber-200 font-semibold'
                                : 'border-white/[0.08] bg-white/[0.04] text-zinc-200 active:bg-white/[0.1]'
                            }`}
                          >
                            <Icon className="h-4 w-4 shrink-0" />
                            <span>{label}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Selection & Snapping Controls */}
                    <div className="space-y-2 pt-3 border-t border-white/[0.08]">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={onToggleSelectionScope}
                          className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-medium ${
                            selectionScope === 'group'
                              ? 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                              : 'border-white/[0.08] bg-white/[0.04] text-zinc-200'
                          }`}
                        >
                          {selectionScope === 'group' ? (
                            <Boxes className="h-4 w-4" />
                          ) : (
                            <Square className="h-4 w-4" />
                          )}
                          <span>
                            Klik: {selectionScope === 'group' ? 'Cała grupa' : '1 płyta'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={onToggleMagneticSnap}
                          className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-medium ${
                            magneticSnap
                              ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                              : 'border-white/[0.08] bg-white/[0.04] text-zinc-200'
                          }`}
                        >
                          <Magnet className="h-4 w-4" />
                          <span>Magnes: {magneticSnap ? 'Wł.' : 'Wył.'}</span>
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={onCycleSnap}
                        className="w-full min-h-[44px] rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 font-mono-num active:bg-white/[0.1]"
                      >
                        Skok siatki: {snapMm > 0 ? `${snapMm} mm` : 'Bez siatki'}
                      </button>
                    </div>
                  </>
                )}

                {mobileTab === 'view' && (
                  <>
                    {/* Sliders */}
                    <div className="space-y-3">
                      <div className="flex items-center gap-3">
                        <span className="text-xs text-zinc-300 whitespace-nowrap w-24">
                          Otwórz fronty
                        </span>
                        <input
                          type="range"
                          aria-label="Otwórz fronty i wysuń szuflady"
                          min={0}
                          max={1}
                          step={0.02}
                          value={openAmount}
                          onChange={(e) => onChangeOpenAmount(parseFloat(e.target.value))}
                          className="cad-slider flex-1"
                        />
                        <span className="w-9 text-right text-xs text-zinc-400 font-mono-num">
                          {Math.round(openAmount * 100)}%
                        </span>
                      </div>
                      {isExpert && (
                        <div className="flex items-center gap-3">
                          <span className="text-xs text-zinc-300 whitespace-nowrap w-24">
                            Rozstrzał 3D
                          </span>
                          <input
                            type="range"
                            aria-label="Widok rozstrzelony"
                            min={0}
                            max={1}
                            step={0.02}
                            value={explodedAmount}
                            onChange={(e) => onChangeExploded(parseFloat(e.target.value))}
                            className="cad-slider flex-1"
                          />
                          <span className="w-9 text-right text-xs text-zinc-400 font-mono-num">
                            {Math.round(explodedAmount * 100)}%
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Camera Presets (all 6 sides + 3D + Focus) */}
                    <div className="grid grid-cols-4 gap-1.5 pt-3 border-t border-white/[0.08]">
                      {(
                        [
                          { id: 'iso', label: '3D' },
                          { id: 'front', label: 'Przód' },
                          { id: 'back', label: 'Tył' },
                          { id: 'top', label: 'Góra' },
                          { id: 'left', label: 'Lewy' },
                          { id: 'right', label: 'Prawy' },
                          { id: 'bottom', label: 'Dół' },
                        ] as const
                      ).map((cam) => (
                        <button
                          key={cam.id}
                          type="button"
                          onClick={() => {
                            onCameraPreset(cam.id);
                            setMobileMenuOpen(false);
                          }}
                          className="min-h-[44px] rounded-xl border border-white/[0.08] bg-white/[0.04] text-xs font-medium text-zinc-200 active:bg-white/[0.12]"
                        >
                          {cam.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          if (onFocusAll) onFocusAll();
                          else onCameraPreset('iso');
                          setMobileMenuOpen(false);
                        }}
                        className="min-h-[44px] rounded-xl border border-amber-500/35 bg-amber-500/12 text-xs font-semibold text-amber-200 active:bg-amber-500/25"
                      >
                        Centruj
                      </button>
                    </div>

                    {/* Visual Toggles */}
                    <div className="grid grid-cols-2 gap-2 pt-3 border-t border-white/[0.08]">
                      <button
                        type="button"
                        onClick={onCycleLighting}
                        className={`${
                          isExpert ? '' : 'col-span-2'
                        } flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 active:bg-white/[0.1]`}
                      >
                        <Sun className="h-4 w-4 text-amber-400" />
                        <span>Światło: {LIGHTING_LABELS[lighting]}</span>
                      </button>

                      {isExpert ? (
                        <>
                          <button
                            type="button"
                            onClick={onToggleLedUnderCabinet}
                            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-medium ${
                              ledUnderCabinet
                                ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                                : 'border-white/[0.08] bg-white/[0.04] text-zinc-200'
                            }`}
                          >
                            <Lightbulb className="h-4 w-4" />
                            <span>LED: {ledUnderCabinet ? 'Wł.' : 'Wył.'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={onToggleShowDimensions}
                            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-medium ${
                              showDimensions
                                ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                                : 'border-white/[0.08] bg-white/[0.04] text-zinc-200'
                            }`}
                          >
                            <Ruler className="h-4 w-4" />
                            <span>Prześwity</span>
                          </button>
                          <button
                            type="button"
                            onClick={onToggleXray}
                            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-medium ${
                              xrayMode
                                ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                                : 'border-white/[0.08] bg-white/[0.04] text-zinc-200'
                            }`}
                          >
                            <Layers className="h-4 w-4" />
                            <span>Tryb RTG</span>
                          </button>
                          <button
                            type="button"
                            onClick={onToggleShowFasteners}
                            className="col-span-2 flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 text-xs font-medium text-zinc-200"
                          >
                            {showFasteners ? (
                              <Eye className="h-4 w-4" />
                            ) : (
                              <EyeOff className="h-4 w-4" />
                            )}
                            <span>{showFasteners ? 'Wkręty: Pokaż' : 'Wkręty: Ukryj'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onToggleAssemblyMode();
                              setMobileMenuOpen(false);
                            }}
                            className={`col-span-2 flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-medium ${
                              assemblyStep > 0
                                ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                                : 'border-white/[0.08] bg-white/[0.04] text-zinc-200'
                            }`}
                          >
                            <ListOrdered className="h-4 w-4" />
                            <span>Instrukcja montażu krok po kroku</span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onChangeUiMode('expert')}
                          className="col-span-2 flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 text-xs font-medium text-amber-300 active:bg-white/[0.1]"
                        >
                          <Sparkles className="h-3.5 w-3.5 shrink-0" />
                          <span>Włącz tryb Ekspert (RTG, LED, rozstrzał, montaż)</span>
                        </button>
                      )}
                      {onToggleViewMode && (
                        <button
                          type="button"
                          onClick={() => {
                            onToggleViewMode();
                            setMobileMenuOpen(false);
                          }}
                          className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold ${
                            viewMode === 'plan2d'
                              ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                              : 'border-white/[0.08] bg-white/[0.04] text-zinc-100'
                          }`}
                        >
                          <Map className="h-4 w-4 text-amber-400" />
                          <span>{viewMode === 'plan2d' ? 'Widok 3D' : 'Rzut Plan 2D'}</span>
                        </button>
                      )}
                      {onToggleSectionPlane && (
                        <button
                          type="button"
                          onClick={() => {
                            onToggleSectionPlane();
                            setMobileMenuOpen(false);
                          }}
                          className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold ${
                            sectionPlaneEnabled
                              ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                              : 'border-white/[0.08] bg-white/[0.04] text-zinc-100'
                          }`}
                        >
                          <Scissors className="h-4 w-4 text-amber-400" />
                          <span>Przekrój 3D</span>
                        </button>
                      )}
                      {onCycleSceneTheme && (
                        <button
                          type="button"
                          onClick={onCycleSceneTheme}
                          className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 text-xs font-medium text-zinc-200"
                        >
                          <Moon className="h-4 w-4 text-sky-300" />
                          <span>Tło: {THEME_LABELS[sceneTheme]}</span>
                        </button>
                      )}
                      {onEnterPresentation && (
                        <button
                          type="button"
                          onClick={() => {
                            setMobileMenuOpen(false);
                            onEnterPresentation();
                          }}
                          className="col-span-2 flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-amber-400/45 bg-amber-500/15 px-3 text-xs font-semibold text-amber-200 active:bg-amber-500 active:text-zinc-950"
                        >
                          <MonitorPlay className="h-4 w-4" />
                          <span>Tryb Prezentacji Klienta (Render 360°)</span>
                        </button>
                      )}
                    </div>
                  </>
                )}

                {mobileTab === 'project' && (
                  <div className="divide-y divide-white/[0.07]">
                    {(
                      [
                        {
                          label: 'Rozkrój płyt i wycena PDF',
                          desc: 'Optymalizacja cięcia, obrzeża, kosztorys',
                          icon: Scissors,
                          accent: true,
                          action: onOpenCutList,
                        },
                        {
                          label: 'Materiały, dekory i ceny',
                          desc: 'Płyty laminowane, drewno, własne tekstury',
                          icon: Palette,
                          action: onOpenMaterials,
                        },
                        {
                          label: 'Drzewo sceny i warstwy',
                          desc: 'Przeglądaj grupy, ukrywaj i blokuj elementy',
                          icon: Layers,
                          action: onOpenPartsList,
                        },
                        {
                          label: 'Szablony z Firestore',
                          desc: 'Gotowe projekty startowe i własne szablony',
                          icon: FolderOpen,
                          action: onOpenTemplates,
                        },
                        {
                          label: 'Moje projekty',
                          desc: 'Przełączaj, duplikuj i zmieniaj nazwy',
                          icon: FolderOpen,
                          action: onOpenProjects,
                        },
                        {
                          label: 'Zapisz wizualizację PNG',
                          desc: 'Eksportuj aktualny widok 3D jako obraz',
                          icon: Camera,
                          action: onSnapshot,
                        },
                      ] as Array<{
                        label: string;
                        desc: string;
                        icon: React.ComponentType<{ className?: string }>;
                        accent?: boolean;
                        action: () => void;
                      }>
                    ).map(({ label, desc, icon: Icon, accent, action }) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          action();
                        }}
                        className="flex w-full min-h-[52px] items-center gap-3 py-2.5 px-1 text-left active:bg-white/[0.05] transition-colors"
                      >
                        <span
                          className={`flex h-9 w-9 items-center justify-center rounded-xl shrink-0 ${
                            accent
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-white/[0.06] text-zinc-300'
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-zinc-100 truncate">
                            {label}
                          </div>
                          <div className="text-[11px] text-zinc-500 truncate">{desc}</div>
                        </div>
                      </button>
                    ))}
                    {onOpenShortcuts && (
                      <button
                        type="button"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          onOpenShortcuts();
                        }}
                        className="flex w-full min-h-[48px] items-center gap-3 py-2.5 px-1 text-left active:bg-white/[0.05] transition-colors"
                      >
                        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.06] text-zinc-300 shrink-0">
                          <HelpCircle className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-zinc-100">
                            Pomoc, skróty i gesty
                          </div>
                          <div className="text-[11px] text-zinc-500">
                            Obsługa dotykiem i skróty klawiszowe
                          </div>
                        </div>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {/* Mobile Fixed Bottom Thumb Bar (5 ergonomic targets, subtle top indicator) */}
        <nav
          aria-label="Narzędzia projektowania"
          className="relative z-10 pointer-events-auto border-t border-white/[0.08] bg-[#101216]/96 backdrop-blur-xl px-1.5 pt-1 pb-[max(0.375rem,env(safe-area-inset-bottom))]"
        >
          <div className="grid grid-cols-5 gap-1">
            {(
              [
                { id: 'select' as EditorTool, label: 'Zaznacz', icon: MousePointer2 },
                { id: 'move' as EditorTool, label: 'Przesuń', icon: Move },
                { id: 'resize' as EditorTool, label: 'Rozciągnij', icon: Maximize2 },
                isExpert
                  ? { id: 'screw' as EditorTool, label: 'Wkręty', icon: Wrench }
                  : { id: 'rotate' as EditorTool, label: 'Obróć', icon: RotateCw },
              ]
            ).map(({ id, label, icon: Icon }) => {
              const active = tool === id && !mobileMenuOpen;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onChangeTool(id);
                  }}
                  className={`relative flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-medium transition-colors ${
                    active
                      ? 'bg-amber-500/15 text-amber-300 font-semibold'
                      : 'text-zinc-400 active:bg-white/[0.06] active:text-zinc-100'
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0 left-1/2 -translate-x-1/2 h-[2px] w-6 rounded-full bg-amber-400"
                    />
                  )}
                  <Icon className="h-[18px] w-[18px]" />
                  <span className="leading-none">{label}</span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((o) => !o)}
              className={`relative flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-medium transition-colors ${
                mobileMenuOpen
                  ? 'bg-white/[0.1] text-amber-300 font-semibold'
                  : 'text-zinc-400 active:bg-white/[0.06] active:text-zinc-100'
              }`}
            >
              {mobileMenuOpen && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 h-[2px] w-6 rounded-full bg-amber-400"
                />
              )}
              <SlidersHorizontal className="h-[18px] w-[18px]" />
              <span className="leading-none">Menu</span>
            </button>
          </div>
        </nav>
      </div>

      {/* =====================================================================
          DESKTOP SLIM FLOATING GLASS VIEW & CONTEXT DOCK (>= md)
      ===================================================================== */}
      <div
        ref={desktopDockRef}
        className="hidden md:block fixed bottom-0 left-1/2 z-30 w-[min(1140px,calc(100vw-116px))] pb-3 pointer-events-none transition-transform duration-200 ease-out"
        style={{
          transform: collapsed
            ? 'translate(-50%, calc(100% - 34px))'
            : 'translate(-50%, 0)',
        }}
      >
        {/* Minimal Architectural Collapse Pill */}
        <div className="flex justify-center mb-1 pointer-events-auto">
          <button
            type="button"
            onClick={onToggleCollapse}
            className="flex items-center gap-1.5 rounded-full border border-white/[0.09] bg-[#101216]/90 backdrop-blur-md px-3 py-0.5 text-[10px] font-medium text-zinc-400 hover:text-zinc-100 shadow-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Pokaż lub ukryj pasek widoku (klawisz H)"
          >
            {collapsed ? (
              <>
                <ChevronUp className="h-3 w-3 text-amber-400" />
                <span>Widok i opcje</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-3 w-3 text-zinc-500" />
                <span>Ukryj</span>
              </>
            )}
          </button>
        </div>

        <div className="studio-glass pointer-events-auto rounded-2xl text-zinc-100 px-3.5 py-2">
          {/* Contextual Selection / Tool Strip (Only rendered when active) */}
          {showContextStrip && (
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-2 text-xs">
              {selectedFastenerLabel ? (
                <div className="flex items-center gap-2 min-w-0">
                  <Wrench className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                  <span className="truncate font-medium text-zinc-100">
                    Łącznik: {selectedFastenerLabel}
                  </span>
                </div>
              ) : tool === 'screw' ? (
                <div className="flex items-center gap-1.5 min-w-0">
                  <Crosshair className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                  <select
                    aria-label="Rodzaj wkrętu"
                    value={activeScrewType}
                    onChange={(e) => onChangeScrewType(e.target.value as ScrewType)}
                    className="h-7 rounded-lg border border-white/[0.1] bg-white/[0.06] px-2 text-xs font-medium text-zinc-100 focus:border-amber-500 focus:outline-none cursor-pointer"
                  >
                    {SCREW_CATALOG.map((s) => (
                      <option key={s.id} value={s.id} className="bg-zinc-900">
                        {s.shortName}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={onToggleScrewJointsOnly}
                    className={`flex h-7 items-center gap-1 rounded-lg border px-2 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                      screwJointsOnly
                        ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-white/[0.08] bg-white/[0.04] text-zinc-300'
                    }`}
                  >
                    <Magnet className="h-3.5 w-3.5" />
                    <span>Tylko styki</span>
                  </button>
                  <button
                    type="button"
                    onClick={onAutoFasteners}
                    className="flex h-7 items-center gap-1 rounded-lg bg-amber-500 px-2.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 whitespace-nowrap cursor-pointer transition-colors"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Auto wkręty</span>
                  </button>
                </div>
              ) : tool === 'measure' ? (
                <div className="flex items-center gap-2.5 min-w-0 text-sky-300">
                  <Ruler className="h-3.5 w-3.5 shrink-0" />
                  {latestMeasurementLabel ? (
                    <span className="truncate font-mono-num">
                      <span className="text-zinc-400">Ostatni pomiar: </span>
                      <strong className="text-amber-300 font-semibold">
                        {latestMeasurementLabel}
                      </strong>
                      <span className="hidden lg:inline text-zinc-400">
                        {' '}
                        · kliknij kolejne 2 punkty, aby zmierzyć
                      </span>
                    </span>
                  ) : (
                    <span className="truncate">
                      Miarka 3D: kliknij 2 punkty na ścianie, podłodze lub meblu, aby zmierzyć dystans w mm
                    </span>
                  )}
                </div>
              ) : tool === 'resize' && !selectedPartName ? (
                <div className="flex items-center gap-2 min-w-0 text-amber-300">
                  <Maximize2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    Rozciągnij: kliknij szafkę lub płytę w 3D, aby rozciągnąć jej wymiary uchwytami
                  </span>
                </div>
              ) : tool === 'rotate' && !selectedPartName ? (
                <div className="flex items-center gap-2 min-w-0 text-amber-300">
                  <RotateCw className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    Obrót 3D: kliknij szafkę lub element (np. kantówkę), aby go obrócić
                  </span>
                </div>
              ) : tool === 'rotate' && selectedPartName && onRotateAxis ? (
                <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                  <RotateCw className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                  <span className="truncate font-semibold text-white max-w-[160px]">
                    {selectedCabinetName || (selectedCount > 1 ? `Grupa (${selectedCount})` : selectedPartName)}
                  </span>
                  <div className="flex items-center gap-1 ml-1">
                    {([-90, -45, -15, 15, 45, 90] as const).map((deg) => (
                      <button
                        key={deg}
                        type="button"
                        onClick={() => onRotateAxis('y', deg)}
                        className="h-7 rounded-lg border border-white/[0.09] bg-white/[0.05] px-2 text-[11px] font-semibold font-mono-num text-zinc-100 hover:bg-amber-500/20 hover:border-amber-400/50 hover:text-amber-200 cursor-pointer transition-colors"
                        title={`Obróć w poziomie (Y) o ${deg > 0 ? `+${deg}` : deg}°`}
                      >
                        {deg > 0 ? `+${deg}°` : `${deg}°`}
                      </button>
                    ))}
                  </div>
                  {!selectedCabinetName && onQuickOrientation && (
                    <div className="flex items-center gap-1 pl-1.5 ml-0.5 border-l border-white/[0.1]">
                      <button
                        type="button"
                        onClick={() => onQuickOrientation('upright')}
                        className="h-7 rounded-lg border border-sky-400/30 bg-sky-500/12 px-2 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25 cursor-pointer transition-colors"
                        title="Postaw element pionowo (0°)"
                      >
                        Pion 0°
                      </button>
                      <button
                        type="button"
                        onClick={() => onQuickOrientation('flat_x')}
                        className="h-7 rounded-lg border border-sky-400/30 bg-sky-500/12 px-2 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25 cursor-pointer transition-colors"
                        title="Połóż element poziomo wzdłuż osi X"
                      >
                        Poziom ↔
                      </button>
                      <button
                        type="button"
                        onClick={() => onQuickOrientation('flat_z')}
                        className="h-7 rounded-lg border border-sky-400/30 bg-sky-500/12 px-2 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25 cursor-pointer transition-colors"
                        title="Połóż element poziomo wzdłuż osi Z"
                      >
                        Poziom ↕
                      </button>
                    </div>
                  )}
                </div>
              ) : selectedCabinetName ? (
                <div className="flex items-center gap-2 min-w-0">
                  <LayoutPanelTop className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                  <span className="truncate font-semibold text-white">
                    {selectedCabinetName}
                  </span>
                  <span className="hidden lg:inline text-[11px] text-zinc-400 whitespace-nowrap">
                    · szafka parametryczna
                  </span>
                </div>
              ) : selectedCount >= 2 ? (
                <div className="flex items-center gap-1 min-w-0 flex-wrap">
                  <span className="font-semibold text-amber-300 whitespace-nowrap mr-1 font-mono-num">
                    {selectedIsSingleWholeGroup ? `Grupa (${selectedCount})` : `${selectedCount} elem.`}
                  </span>
                  {pairGapLabel && (
                    <span className="rounded-md border border-sky-400/35 bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-mono-num text-sky-200 mr-1 whitespace-nowrap">
                      {pairGapLabel}
                    </span>
                  )}
                  {selectedIsSingleWholeGroup ? (
                    <>
                      <button
                        type="button"
                        onClick={onEnterSinglePartEdit}
                        title="Wejdź do wnętrza grupy, aby edytować pojedynczy element (lub kliknij 2× w 3D)"
                        className="h-7 rounded-lg border border-sky-400/35 bg-sky-500/12 px-2 text-[11px] font-medium text-sky-200 hover:bg-sky-500/20 cursor-pointer whitespace-nowrap transition-colors"
                      >
                        Edytuj 1 element
                      </button>
                      {onToggleMultiSelectMode && (
                        <button
                          type="button"
                          onClick={onToggleMultiSelectMode}
                          title="Włącz zaznaczanie wielu elementów (lub przytrzymaj Shift + klik), aby dodać kolejne elementy do tej grupy"
                          className={`flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                            multiSelectMode
                              ? 'border-amber-400/60 bg-amber-500/25 text-amber-200'
                              : 'border-amber-400/35 bg-amber-500/12 text-amber-200 hover:bg-amber-500/22'
                          }`}
                        >
                          <CheckSquare className="h-3 w-3" />
                          <span>{multiSelectMode ? 'Kliknij elem. do dodania...' : '+ Dodaj do grupy'}</span>
                        </button>
                      )}
                    </>
                  ) : onJoinSelected ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onJoinSelected('corner_l')}
                        title="Połącz 2 elementy pod kątem prostym (narożnik L, 90°, styk 0 mm)"
                        className="h-7 rounded-lg border border-amber-400/45 bg-amber-500/18 px-2 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/30 cursor-pointer whitespace-nowrap transition-colors"
                      >
                        Narożnik 90°
                      </button>
                      <button
                        type="button"
                        onClick={() => onJoinSelected('stack_top')}
                        title="Połóż 2. element idealnie na górze 1. elementu (belka na słupku)"
                        className="h-7 rounded-lg border border-white/[0.1] bg-white/[0.05] px-2 text-[11px] font-medium text-zinc-100 hover:bg-amber-500/20 hover:border-amber-400/45 hover:text-amber-200 cursor-pointer whitespace-nowrap transition-colors"
                      >
                        Na górze
                      </button>
                      <button
                        type="button"
                        onClick={() => onJoinSelected('t_joint')}
                        title="Połącz 2. element pod kątem 90° do środka 1. elementu (łączenie T)"
                        className="h-7 rounded-lg border border-white/[0.1] bg-white/[0.05] px-2 text-[11px] font-medium text-zinc-100 hover:bg-amber-500/20 hover:border-amber-400/45 hover:text-amber-200 cursor-pointer whitespace-nowrap transition-colors"
                      >
                        Środek T
                      </button>
                      <button
                        type="button"
                        onClick={() => onJoinSelected('side_by_side')}
                        title="Ustaw zaznaczone elementy obok siebie w jednej linii (styk 0 mm)"
                        className="h-7 rounded-lg border border-sky-400/35 bg-sky-500/12 px-2 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25 cursor-pointer whitespace-nowrap transition-colors"
                      >
                        Obok siebie
                      </button>
                      <button
                        type="button"
                        onClick={() => onJoinSelected('in_line')}
                        title="Złącz 2 elementy czoło do czoła w jednej osi (przedłużenie)"
                        className="h-7 rounded-lg border border-sky-400/35 bg-sky-500/12 px-2 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25 cursor-pointer whitespace-nowrap transition-colors"
                      >
                        W linii
                      </button>
                      {onAddCornerBracket && (
                        <button
                          type="button"
                          onClick={onAddCornerBracket}
                          title="Wstaw automatycznie stalowy kątownik ciesielski 3D w narożnik 2 zaznaczonych elementów"
                          className="h-7 rounded-lg border border-emerald-400/45 bg-emerald-500/18 px-2 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/30 cursor-pointer whitespace-nowrap transition-colors"
                        >
                          + Kątownik
                        </button>
                      )}
                      {selectedCount === 2 && onAddArchBetweenPosts && (
                        <button
                          type="button"
                          onClick={onAddArchBetweenPosts}
                          title="Wstaw idealnie dopasowaną kantówkę w łuku na szczycie 2 zaznaczonych słupków (z ich grubością!)"
                          className="h-7 rounded-lg border border-sky-400/50 bg-sky-500/20 px-2 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/35 cursor-pointer whitespace-nowrap transition-colors"
                        >
                          + Łuk na słupkach
                        </button>
                      )}
                      {selectedCount === 2 && onApplyCarpentryJoinery && (
                        <>
                          <button
                            type="button"
                            onClick={() => onApplyCarpentryJoinery('half_lap')}
                            title="Wytnij połączenie na nakładkę (Half-Lap) na styku 2 zaznaczonych kantówek"
                            className="h-7 rounded-lg border border-amber-400/40 bg-amber-500/14 px-2 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/28 cursor-pointer whitespace-nowrap transition-colors"
                          >
                            Nakładka
                          </button>
                          <button
                            type="button"
                            onClick={() => onApplyCarpentryJoinery('mortise_tenon')}
                            title="Utwórz czop + gniazdo w 2 stykających się belkach"
                            className="h-7 rounded-lg border border-amber-400/40 bg-amber-500/14 px-2 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/28 cursor-pointer whitespace-nowrap transition-colors"
                          >
                            Czop+gniazdo
                          </button>
                          <button
                            type="button"
                            onClick={() => onApplyCarpentryJoinery('joist_hanger')}
                            title="Wstaw ocynkowany wieszak belki w punkt styku"
                            className="h-7 rounded-lg border border-emerald-400/40 bg-emerald-500/14 px-2 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/28 cursor-pointer whitespace-nowrap transition-colors"
                          >
                            + Wieszak
                          </button>
                        </>
                      )}
                      <div className="mx-0.5 h-4 w-px bg-white/[0.1] shrink-0" aria-hidden="true" />
                    </>
                  ) : null}
                  {detectedCavityLabel && onFillSelectedCavity && (
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setFillPickerOpen((o) => !o)}
                        title={`Wypełnij wykrytą lukę (${detectedCavityLabel}) dowolnym materiałem`}
                        className="flex h-7 items-center gap-1 rounded-lg border border-emerald-400/50 bg-emerald-500/20 px-2 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/30 cursor-pointer whitespace-nowrap transition-colors"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Wypełnij lukę ({detectedCavityLabel})</span>
                      </button>
                      {fillPickerOpen && (
                        <div className="studio-glass absolute bottom-9 left-0 z-50 flex flex-wrap gap-1 rounded-xl p-1.5 w-64 shadow-2xl">
                          <div className="w-full px-1.5 pb-1 text-[10px] font-semibold text-emerald-300">
                            Wybierz materiał wypełnienia:
                          </div>
                          {QUICK_INFILL_MATERIALS.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                onFillSelectedCavity(m.id);
                                setFillPickerOpen(false);
                              }}
                              className="rounded-lg border border-white/[0.1] bg-white/[0.06] px-2 py-1 text-[11px] font-medium text-zinc-100 hover:border-emerald-400/60 hover:bg-emerald-500/20 hover:text-emerald-100 cursor-pointer transition-colors"
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => onAlignSelected('left')}
                    title="Wyrównaj do lewej"
                    className={alignBtn}
                  >
                    <AlignStartVertical className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAlignSelected('centerX')}
                    title="Wyśrodkuj X"
                    className={alignBtn}
                  >
                    <AlignCenterHorizontal className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAlignSelected('right')}
                    title="Wyrównaj do prawej"
                    className={alignBtn}
                  >
                    <AlignEndVertical className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAlignSelected('bottom')}
                    title="Wyrównaj do dołu"
                    className={alignBtn}
                  >
                    <AlignEndHorizontal className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAlignSelected('top')}
                    title="Wyrównaj do góry"
                    className={alignBtn}
                  >
                    <AlignStartHorizontal className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAlignSelected('front')}
                    title="Wyrównaj lico (+Z)"
                    className={`${ctxBtn} px-2 text-[11px]`}
                  >
                    Lico
                  </button>
                  {selectedCount >= 3 && !selectedIsSingleWholeGroup && (
                    <>
                      <button
                        type="button"
                        onClick={() => onDistributeSelected('x')}
                        title="Rozmieść równomiernie X"
                        className={`${ctxBtn} text-[11px]`}
                      >
                        <AlignHorizontalDistributeCenter className="h-3.5 w-3.5" />
                        <span>X</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDistributeSelected('y')}
                        title="Rozmieść równomiernie Y"
                        className={`${ctxBtn} text-[11px]`}
                      >
                        <AlignVerticalDistributeCenter className="h-3.5 w-3.5" />
                        <span>Y</span>
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-2 min-w-0">
                  <span className="truncate font-semibold text-white">
                    {selectedPartName ?? (activeGroupEditLabel ? `Wnętrze: ${activeGroupEditLabel}` : '')}
                  </span>
                  {activeGroupEditLabel ? (
                    <button
                      type="button"
                      onClick={onExitGroupEdit}
                      className="rounded-lg border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-[11px] font-medium text-sky-200 hover:bg-sky-500/25 cursor-pointer whitespace-nowrap"
                    >
                      ← Wróć do całej grupy
                    </button>
                  ) : selectedInGroup ? (
                    <button
                      type="button"
                      onClick={onSelectWholeGroup}
                      className="rounded-lg border border-sky-400/35 bg-sky-500/12 px-2 py-0.5 text-[11px] font-medium text-sky-200 hover:bg-sky-500/20 cursor-pointer whitespace-nowrap"
                    >
                      Zaznacz całą grupę
                    </button>
                  ) : onToggleMultiSelectMode ? (
                    <button
                      type="button"
                      onClick={onToggleMultiSelectMode}
                      title="Włącz zaznaczanie wielu elementów (lub przytrzymaj Shift + klik), aby połączyć ze sobą elementy"
                      className={`flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-medium cursor-pointer whitespace-nowrap transition-colors ${
                        multiSelectMode
                          ? 'border-sky-400/60 bg-sky-500/25 text-sky-200'
                          : 'border-white/[0.1] bg-white/[0.04] text-zinc-300 hover:bg-white/[0.1] hover:text-white'
                      }`}
                    >
                      <CheckSquare className="h-3 w-3 text-sky-400" />
                      <span>
                        {multiSelectMode ? 'Kliknij kolejne elementy...' : '+ Zaznacz 2. (połącz)'}
                      </span>
                    </button>
                  ) : null}
                  {onSelectAllParts && (
                    <button
                      type="button"
                      onClick={onSelectAllParts}
                      title="Zaznacz wszystkie widoczne elementy (Ctrl+A)"
                      className="hidden xl:inline-flex items-center rounded-lg border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[11px] font-medium text-zinc-400 hover:bg-white/[0.1] hover:text-white cursor-pointer whitespace-nowrap transition-colors"
                    >
                      Wszystko
                    </button>
                  )}
                </div>
              )}

              {/* Right Quick Actions for Selection */}
              <div className="flex flex-wrap items-center justify-end gap-1.5 min-w-0">
                {tool === 'measure' && measurementsCount > 0 ? (
                  <button
                    type="button"
                    onClick={onClearMeasurements}
                    className={ctxBtn}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-sky-400" />
                    <span>Wyczyść ({measurementsCount})</span>
                  </button>
                ) : selectedFastenerLabel ? (
                  <button
                    type="button"
                    onClick={onDeleteSelectedFastener}
                    className="flex h-7 items-center gap-1 rounded-lg bg-red-500/20 px-2.5 text-xs font-medium text-red-200 hover:bg-red-500/35 whitespace-nowrap cursor-pointer transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Usuń łącznik</span>
                  </button>
                ) : selectedPartName && tool !== 'screw' ? (
                  <>
                    {canCutWallArchOpening && onCutWallArchOpening && (
                      <button
                        type="button"
                        onClick={onCutWallArchOpening}
                        title="Wytnij lub dopasuj wejście łukowe w tej płycie dokładnie do kantówek przy wejściu, łuku i podwaliny"
                        className="flex h-8 items-center gap-1.5 rounded-lg border border-sky-400/45 bg-sky-500/18 px-2.5 text-xs font-medium text-sky-100 hover:bg-sky-500/28 whitespace-nowrap cursor-pointer transition-colors"
                      >
                        <Scissors className="h-3.5 w-3.5 text-sky-300" />
                        <span>Wytnij wejście</span>
                      </button>
                    )}

                    {/* Unified Fit, Alignment & Precision Popover — replaces 9 scattered icons */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setDockMenu((m) => (m === 'fit' ? 'none' : 'fit'))}
                        className={`flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                          dockMenu === 'fit' || nudgePadOpen || p2pMoveActive
                            ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                            : 'border-white/[0.09] bg-white/[0.04] text-zinc-200 hover:bg-white/[0.1] hover:text-white'
                        }`}
                        title="Dopasowanie, okładzina, punkt-do-punktu, precyzja, odbicie i cięcie do dachu"
                      >
                        <Crosshair className="h-3.5 w-3.5 text-amber-400" />
                        <span>Dopasuj i złącza</span>
                        <ChevronUp
                          className={`h-3 w-3 text-zinc-400 transition-transform ${
                            dockMenu === 'fit' ? 'rotate-180 text-amber-300' : ''
                          }`}
                        />
                      </button>

                      {dockMenu === 'fit' && (
                        <div className="studio-sheet animate-studio-pop absolute bottom-full right-0 mb-2.5 w-[264px] rounded-2xl p-2 text-zinc-100 z-40">
                          <div className="mb-1.5 flex items-center justify-between border-b border-white/[0.08] px-2 pb-1.5">
                            <span className="text-[11px] font-medium text-zinc-400">
                              Dopasowanie i precyzja
                            </span>
                            <button
                              type="button"
                              onClick={() => setDockMenu('none')}
                              className="rounded-md p-0.5 text-zinc-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
                              aria-label="Zamknij menu Dopasuj"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <div className="space-y-0.5">
                            {onOpenSpacingLayout && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDockMenu('none');
                                  onOpenSpacingLayout();
                                }}
                                className="flex w-full min-h-[36px] items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-sky-200 hover:bg-sky-500/15 transition-colors cursor-pointer"
                              >
                                <Grid2X2 className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                                <span>Rozstaw 4 nogi / Siatka (mm)...</span>
                              </button>
                            )}
                            {canFitToSpace && onStartFitTargetPick && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDockMenu('none');
                                  onStartFitTargetPick('surface_cover');
                                }}
                                className="flex w-full min-h-[36px] items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-zinc-100 hover:bg-white/[0.08] transition-colors cursor-pointer"
                              >
                                <Crosshair className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                                <span>Dopasuj do ściany / ramy...</span>
                              </button>
                            )}
                            {canFitToSpace && onFitToAdjacentSurface && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDockMenu('none');
                                  onFitToAdjacentSurface();
                                }}
                                className="flex w-full min-h-[36px] items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-zinc-100 hover:bg-white/[0.08] transition-colors cursor-pointer"
                              >
                                <Sparkles className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                                <span>Okładzina (na zewnątrz ściany)</span>
                              </button>
                            )}
                            {canFitToSpace && onFitToSpace && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDockMenu('none');
                                  onFitToSpace();
                                }}
                                className="flex w-full min-h-[36px] items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-zinc-100 hover:bg-white/[0.08] transition-colors cursor-pointer"
                              >
                                <Square className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                                <span>Wypełnij lukę między kantówkami</span>
                              </button>
                            )}
                            {onStartP2PMove && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDockMenu('none');
                                  onStartP2PMove();
                                }}
                                className="flex w-full min-h-[36px] items-center justify-between gap-2 rounded-xl px-2.5 text-left text-xs font-medium text-zinc-100 hover:bg-white/[0.08] transition-colors cursor-pointer"
                              >
                                <span className="flex items-center gap-2.5">
                                  <Crosshair className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                                  <span>Przesuń Punkt → Punkt (OSNAP)</span>
                                </span>
                                {p2pMoveActive && (
                                  <span className="text-[10px] font-semibold text-sky-300">
                                    Aktywne
                                  </span>
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setDockMenu('none');
                                onToggleNudgePad();
                              }}
                              className="flex w-full min-h-[36px] items-center justify-between gap-2 rounded-xl px-2.5 text-left text-xs font-medium text-zinc-100 hover:bg-white/[0.08] transition-colors cursor-pointer"
                            >
                              <span className="flex items-center gap-2.5">
                                <Gamepad2 className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                                <span>Pad precyzji (±1 / 10 / 50 mm)</span>
                              </span>
                              {nudgePadOpen && (
                                <span className="text-[10px] font-semibold text-amber-300">
                                  Włączony
                                </span>
                              )}
                            </button>
                            <div className="my-1 h-px bg-white/[0.07]" />
                            {onMirrorSelectedGroup && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDockMenu('none');
                                  onMirrorSelectedGroup('x', true);
                                }}
                                className="flex w-full min-h-[36px] items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-zinc-200 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
                              >
                                <FlipHorizontal2 className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                                <span>Odbij lustrzanie (kopia X)</span>
                              </button>
                            )}
                            {onStartRoofTrimPick && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDockMenu('none');
                                  onStartRoofTrimPick();
                                }}
                                className="flex w-full min-h-[36px] items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-zinc-200 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
                              >
                                <Scissors className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                                <span>Przytnij do połaci dachu</span>
                              </button>
                            )}
                            {onDropSelectedToFloor && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDockMenu('none');
                                  onDropSelectedToFloor();
                                }}
                                className="flex w-full min-h-[36px] items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium text-zinc-200 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
                              >
                                <ArrowDownToLine className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                                <span>Postaw na podłodze (Y = 0)</span>
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {canGroupSelected && (
                      <button
                        type="button"
                        onClick={onGroupSelected}
                        className="flex h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.05] px-2.5 text-xs font-medium text-zinc-100 hover:bg-white/[0.11] whitespace-nowrap cursor-pointer transition-colors"
                      >
                        <Group className="h-3.5 w-3.5 text-sky-400" />
                        <span>{addingToExistingGroup ? 'Dodaj do grupy' : 'Grupuj'}</span>
                      </button>
                    )}
                    {!selectedCabinetName && selectedCanUngroup && (
                      <button
                        type="button"
                        onClick={onUngroupSelected}
                        className="flex h-8 items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.04] px-2.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.1] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Ungroup className="h-3.5 w-3.5 text-zinc-400" />
                        <span>Rozgrupuj</span>
                      </button>
                    )}
                    {onRotateSelected90 && (
                      <button
                        type="button"
                        onClick={onRotateSelected90}
                        title="Obróć o 90°"
                        className="flex h-8 items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.04] px-2.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.1] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <RotateCw className="h-3.5 w-3.5 text-zinc-400" />
                        <span>90°</span>
                      </button>
                    )}
                    {onDuplicateSelected && (
                      <button
                        type="button"
                        onClick={onDuplicateSelected}
                        title="Duplikuj (Ctrl+D)"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-zinc-300 hover:bg-white/[0.1] hover:text-white transition-colors cursor-pointer"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {onDeleteSelected && (
                      <button
                        type="button"
                        onClick={onDeleteSelected}
                        title="Usuń (Delete)"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-500/25 bg-red-500/10 text-red-300 hover:bg-red-500/25 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {canEditParametricCabinet && onEditParametricCabinet && (
                      <button
                        type="button"
                        onClick={onEditParametricCabinet}
                        className="flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.05] px-2.5 text-xs font-medium text-zinc-100 hover:bg-white/[0.1] whitespace-nowrap cursor-pointer transition-colors"
                      >
                        <LayoutPanelTop className="h-3.5 w-3.5 text-amber-400" />
                        <span>Kreator</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onOpenInspector}
                      className="flex h-8 items-center gap-1.5 rounded-lg bg-amber-500 px-3 text-xs font-semibold text-zinc-950 hover:bg-amber-400 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      <span>Właściwości</span>
                    </button>
                  </>
                ) : null}
              </div>
            </div>
          )}

          {/* Single Clean Zero-Scroll Studio Bar: Snapping · Core Tools · Widok/Scena Popovers · Mode */}
          <div className="flex flex-nowrap items-center justify-between gap-2 overflow-visible">
            {/* Group 1: Snapping */}
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={onToggleMagneticSnap}
                className={`flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  magneticSnap
                    ? 'bg-amber-500/15 text-amber-300'
                    : 'text-zinc-400 hover:bg-white/[0.07] hover:text-white'
                }`}
                title="Magnes — przyciąganie do krawędzi płyt (M)"
              >
                <Magnet className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">Magnes</span>
              </button>

              <button
                type="button"
                onClick={onCycleSnap}
                className="h-8 rounded-lg px-2 text-xs font-medium text-zinc-300 hover:bg-white/[0.07] hover:text-white whitespace-nowrap cursor-pointer font-mono-num transition-colors"
                title="Skok przyciągania do siatki"
              >
                {snapMm > 0 ? `${snapMm}mm` : '0mm'}
              </button>

              <button
                type="button"
                onClick={onToggleShowDimensions}
                className={`flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  showDimensions
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-zinc-400 hover:bg-white/[0.07] hover:text-white'
                }`}
                title="Linie wymiarowe na scenie 3D — włącz/wyłącz (D)"
              >
                <Ruler className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">Wymiary</span>
              </button>
            </div>

            <div className="h-4 w-px bg-white/[0.08] shrink-0" aria-hidden="true" />

            {/* Group 2: Core 3D Workspace Tools */}
            <div className="flex items-center gap-1 shrink-0">
              {onStartRegionSelect && (
                <button
                  type="button"
                  onClick={() => {
                    setDockMenu('none');
                    onStartRegionSelect();
                  }}
                  className={`flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    regionSelectActive
                      ? 'bg-emerald-500 text-zinc-950 font-semibold'
                      : 'text-emerald-300 hover:bg-emerald-500/15'
                  }`}
                  title="Zaznacz obszar 3D (narożnik A → B), aby wypełnić materiałem, dopasować formatkę lub wyciąć otwór"
                >
                  <Square className="h-3.5 w-3.5" />
                  <span>Obszar 3D</span>
                </button>
              )}

              {onOpenTimberBuilder && (
                <button
                  type="button"
                  onClick={() => {
                    setDockMenu('none');
                    onOpenTimberBuilder();
                  }}
                  className="flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-amber-200 hover:bg-amber-500/15 whitespace-nowrap cursor-pointer transition-colors"
                  title="Kreator konstrukcji ciesielskiej i dachu 3D (buda, wiata, szkielet C24)"
                >
                  <Hammer className="h-3.5 w-3.5 text-amber-400" />
                  <span>Dach / Rama</span>
                </button>
              )}

              {onToggleViewMode && (
                <button
                  type="button"
                  onClick={() => {
                    setDockMenu('none');
                    onToggleViewMode();
                  }}
                  className={`flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    viewMode === 'plan2d'
                      ? 'bg-amber-500 text-zinc-950 font-semibold'
                      : 'text-zinc-200 hover:bg-white/[0.07] hover:text-white'
                  }`}
                  title="Przełącz interaktywny rzut z góry Plan 2D z wymiarami łańcuchowymi"
                >
                  <Map className="h-3.5 w-3.5" />
                  <span>Plan 2D</span>
                </button>
              )}

              {onToggleSectionPlane && (
                <button
                  type="button"
                  onClick={() => {
                    setDockMenu('none');
                    onToggleSectionPlane();
                  }}
                  className={`flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    sectionPlaneEnabled
                      ? 'bg-amber-500 text-zinc-950 font-semibold'
                      : 'text-zinc-200 hover:bg-white/[0.07] hover:text-white'
                  }`}
                  title="Przekrój 3D na żywo (płaszczyzna tnąca X / Y / Z)"
                >
                  <Scissors className="h-3.5 w-3.5" />
                  <span>Przekrój</span>
                </button>
              )}

              {isExpert && (
                <button
                  type="button"
                  onClick={onToggleXray}
                  className={`flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    xrayMode
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'text-zinc-300 hover:bg-white/[0.07] hover:text-white'
                  }`}
                  title="Tryb RTG (X)"
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>RTG</span>
                </button>
              )}
            </div>

            <div className="h-4 w-px bg-white/[0.08] shrink-0" aria-hidden="true" />

            {/* Group 3: Compact Upward Popovers (Widok & Scena) */}
            <div className="flex items-center gap-1 shrink-0">
              {/* Widok Popover */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setDockMenu((m) => (m === 'view' ? 'none' : 'view'))}
                  className={`flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    dockMenu === 'view'
                      ? 'bg-white/[0.12] text-white'
                      : hasActiveViewEffect
                        ? 'bg-amber-500/15 text-amber-200 hover:bg-amber-500/22'
                        : 'text-zinc-200 hover:bg-white/[0.07] hover:text-white'
                  }`}
                  title="Otwieranie frontów, rozstrzał, prześwity, LED, wkręty, montaż i prezentacja 360°"
                >
                  <DoorOpen className="h-3.5 w-3.5 text-amber-400" />
                  <span>Widok</span>
                  {hasActiveViewEffect && (
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden="true" />
                  )}
                  <ChevronUp
                    className={`h-3 w-3 text-zinc-400 transition-transform ${
                      dockMenu === 'view' ? 'rotate-180 text-amber-300' : ''
                    }`}
                  />
                </button>

                {dockMenu === 'view' && (
                  <div className="studio-sheet animate-studio-pop absolute bottom-full right-0 mb-2.5 w-[280px] rounded-2xl p-3 text-zinc-100 z-40">
                    <div className="mb-2.5 flex items-center justify-between border-b border-white/[0.08] pb-2">
                      <span className="text-[11px] font-medium text-zinc-400">
                        Widok i animacja
                      </span>
                      <button
                        type="button"
                        onClick={() => setDockMenu('none')}
                        className="rounded-md p-0.5 text-zinc-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
                        aria-label="Zamknij menu Widok"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {/* Sliders */}
                    <div className="space-y-2.5 mb-3">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <button
                            type="button"
                            onClick={() => onChangeOpenAmount(openAmount > 0.1 ? 0 : 1)}
                            className={`flex items-center gap-1.5 font-medium cursor-pointer ${
                              openAmount > 0.05 ? 'text-amber-300' : 'text-zinc-200 hover:text-white'
                            }`}
                          >
                            <DoorOpen className="h-3.5 w-3.5" />
                            <span>Otwórz fronty</span>
                          </button>
                          <span className="font-mono-num text-[11px] text-zinc-400">
                            {Math.round(openAmount * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          aria-label="Otwórz fronty i wysuń szuflady"
                          min={0}
                          max={1}
                          step={0.02}
                          value={openAmount}
                          onChange={(e) => onChangeOpenAmount(parseFloat(e.target.value))}
                          className="cad-slider w-full"
                        />
                      </div>

                      {isExpert && (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <button
                              type="button"
                              onClick={() => onChangeExploded(explodedAmount > 0.1 ? 0 : 0.6)}
                              className={`flex items-center gap-1.5 font-medium cursor-pointer ${
                                explodedAmount > 0.05
                                  ? 'text-amber-300'
                                  : 'text-zinc-200 hover:text-white'
                              }`}
                            >
                              <Boxes className="h-3.5 w-3.5" />
                              <span>Rozstrzał elementów</span>
                            </button>
                            <span className="font-mono-num text-[11px] text-zinc-400">
                              {Math.round(explodedAmount * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            aria-label="Widok rozstrzelony"
                            min={0}
                            max={1}
                            step={0.02}
                            value={explodedAmount}
                            onChange={(e) => onChangeExploded(parseFloat(e.target.value))}
                            className="cad-slider w-full"
                          />
                        </div>
                      )}
                    </div>

                    {/* Visual Toggles */}
                    {isExpert && (
                      <div className="grid grid-cols-2 gap-1.5 mb-2.5">
                        <button
                          type="button"
                          onClick={onToggleShowDimensions}
                          className={`flex h-8 items-center gap-1.5 rounded-lg border px-2 text-xs font-medium cursor-pointer transition-colors ${
                            showDimensions
                              ? 'border-sky-400/45 bg-sky-500/20 text-sky-200'
                              : 'border-white/[0.08] bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09]'
                          }`}
                        >
                          <Ruler className="h-3.5 w-3.5" />
                          <span>Wymiary (D)</span>
                        </button>

                        <button
                          type="button"
                          onClick={onToggleLedUnderCabinet}
                          className={`flex h-8 items-center gap-1.5 rounded-lg border px-2 text-xs font-medium cursor-pointer transition-colors ${
                            ledUnderCabinet
                              ? 'border-amber-400/45 bg-amber-500/20 text-amber-200'
                              : 'border-white/[0.08] bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09]'
                          }`}
                        >
                          <Lightbulb className="h-3.5 w-3.5" />
                          <span>LED (L)</span>
                        </button>

                        <button
                          type="button"
                          onClick={onToggleShowFasteners}
                          className={`flex h-8 items-center gap-1.5 rounded-lg border px-2 text-xs font-medium cursor-pointer transition-colors ${
                            showFasteners
                              ? 'border-white/[0.15] bg-white/[0.08] text-zinc-100'
                              : 'border-white/[0.08] bg-white/[0.03] text-zinc-500 hover:text-zinc-200'
                          }`}
                        >
                          {showFasteners ? (
                            <Eye className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <EyeOff className="h-3.5 w-3.5" />
                          )}
                          <span>Wkręty</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            onToggleAssemblyMode();
                            setDockMenu('none');
                          }}
                          className={`flex h-8 items-center gap-1.5 rounded-lg border px-2 text-xs font-medium cursor-pointer transition-colors ${
                            assemblyStep > 0
                              ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-200'
                              : 'border-white/[0.08] bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09]'
                          }`}
                        >
                          <ListOrdered className="h-3.5 w-3.5" />
                          <span>Montaż</span>
                        </button>
                      </div>
                    )}

                    {onEnterPresentation && (
                      <button
                        type="button"
                        onClick={() => {
                          setDockMenu('none');
                          onEnterPresentation();
                        }}
                        className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-500/15 px-3 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 cursor-pointer transition-colors"
                      >
                        <MonitorPlay className="h-3.5 w-3.5" />
                        <span>Tryb Prezentacji 360°</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Scena Popover */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setDockMenu((m) => (m === 'scene' ? 'none' : 'scene'))}
                  className={`flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    dockMenu === 'scene'
                      ? 'bg-white/[0.12] text-white'
                      : 'text-zinc-200 hover:bg-white/[0.07] hover:text-white'
                  }`}
                  title="Oświetlenie i tło sceny 3D"
                >
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  <span>{LIGHTING_LABELS[lighting]}</span>
                  <ChevronUp
                    className={`h-3 w-3 text-zinc-400 transition-transform ${
                      dockMenu === 'scene' ? 'rotate-180 text-amber-300' : ''
                    }`}
                  />
                </button>

                {dockMenu === 'scene' && (
                  <div className="studio-sheet animate-studio-pop absolute bottom-full right-0 mb-2.5 w-[228px] rounded-2xl p-2.5 text-zinc-100 z-40">
                    <div className="mb-2 flex items-center justify-between border-b border-white/[0.08] pb-1.5">
                      <span className="text-[11px] font-medium text-zinc-400">
                        Scena i światło
                      </span>
                      <button
                        type="button"
                        onClick={() => setDockMenu('none')}
                        className="rounded-md p-0.5 text-zinc-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
                        aria-label="Zamknij menu Scena"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={onCycleLighting}
                        className="flex h-8 w-full items-center justify-between rounded-lg border border-white/[0.08] bg-white/[0.04] px-2.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.1] cursor-pointer transition-colors"
                      >
                        <span className="flex items-center gap-1.5">
                          <Sun className="h-3.5 w-3.5 text-amber-400" />
                          <span>Światło</span>
                        </span>
                        <span className="font-semibold text-amber-300">
                          {LIGHTING_LABELS[lighting]}
                        </span>
                      </button>

                      {onCycleSceneTheme && (
                        <button
                          type="button"
                          onClick={onCycleSceneTheme}
                          className="flex h-8 w-full items-center justify-between rounded-lg border border-white/[0.08] bg-white/[0.04] px-2.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.1] cursor-pointer transition-colors"
                        >
                          <span className="flex items-center gap-1.5">
                            <Moon className="h-3.5 w-3.5 text-sky-300" />
                            <span>Tło sceny</span>
                          </span>
                          <span className="font-semibold text-sky-300">
                            {THEME_LABELS[sceneTheme]}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Group 4: Simple / Expert Segmented Switch + Shortcuts */}
            <div className="flex items-center gap-1 shrink-0">
              <div
                className="flex items-center rounded-xl border border-white/[0.08] bg-white/[0.04] p-0.5"
                title="Tryb Prosty ukrywa zaawansowane opcje warsztatowe (wkręty, RTG, CNC). Tryb Ekspert odblokowuje wszystko."
              >
                <button
                  type="button"
                  onClick={() => onChangeUiMode('simple')}
                  className={`rounded-lg px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    !isExpert
                      ? 'bg-amber-500 text-zinc-950 font-semibold shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Prosty
                </button>
                <button
                  type="button"
                  onClick={() => onChangeUiMode('expert')}
                  className={`rounded-lg px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isExpert
                      ? 'bg-amber-500 text-zinc-950 font-semibold shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Ekspert
                </button>
              </div>

              {onOpenShortcuts && (
                <button
                  type="button"
                  onClick={() => {
                    setDockMenu('none');
                    onOpenShortcuts();
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.07] hover:text-white transition-colors cursor-pointer"
                  title="Skróty klawiszowe (?)"
                  aria-label="Skróty klawiszowe"
                >
                  <HelpCircle className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
});
BottomDock.displayName = 'BottomDock';
