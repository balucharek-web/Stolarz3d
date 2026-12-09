import React, { Suspense, lazy, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FolderKanban,
  Group,
  ImagePlus,
  Layers,
  LayoutPanelTop,
  Link2,
  Lock,
  Minus,
  PenTool,
  Plus,
  RotateCcw,
  RotateCw,
  Ruler,
  Sparkles,
  Trash2,
  Ungroup,
  Unlock,
  X,
} from 'lucide-react';
import { NumericInput } from './NumericInput';
import {
  CabinetInspectorContent,
  type GlobalCabinetParamsPatch,
} from './CabinetInspectorContent';
import { TimberInspectorContent } from './TimberInspectorContent';
const ParametricMatesModal = lazy(() =>
  import('./ParametricMatesModal').then((m) => ({ default: m.ParametricMatesModal }))
);
import {
  getCatalogHardwareBySku,
  getSuggestedHardwareForPart,
  PRO_HARDWARE_CATALOG,
} from '../engine/hardwareCatalog';
import {
  ArchCutoutStyle,
  CutoutOpenEdge,
  DrawerSlideType,
  EdgeBandingThickness,
  Fastener,
  FitTargetMode,
  FitTargetScope,
  FurniturePart,
  getEdgeThicknessMm,
  HandleSide,
  HandleStyle,
  MATERIAL_CATALOG,
  type MaterialCategory,
  MaterialId,
  PART_KIND_LABELS,
  ParametricCabinetConfig,
  PartCutout,
  PartKind,
  SCREW_MAP,
  StandaloneRoofConfig,
  SurfaceFinish,
  TimberStructureConfig,
} from '../types/furniture';
import { getMaterialSwatchDataUrl } from '../engine/materials';
import {
  buildArchBeamPolygon2D,
  computePolygonAreaM2,
  getPartWorldBoundsMm,
} from '../engine/geometry';
import {
  computePartWeightKg,
  computeProjectWeightSummary,
  computeSawCutAngles,
  type ClearanceGuide,
  type CountertopBridgeIssue,
  type DoorSwingCollision,
  type DrawerPulloutCollision,
  type FastenerAudit,
  type FitSpaceAxisMode,
  type CarpentryJoineryActionMode,
  type ShelfDeflectionAudit,
  type TimberDeflectionAudit,
} from '../engine/carpentry';
import type {
  CarpentryJoineryKind,
  CarpentryJoineryOp,
  PartConstraint,
} from '../types/furniture';
import {
  buildInsetEdgeConstraints,
  formatConstraintSummary,
} from '../engine/constraints';

type InspectorTab = 'dimensions' | 'material' | 'machining' | 'hardware';

interface InspectorDrawerProps {
  open: boolean;
  uiMode?: 'simple' | 'expert';
  part: FurniturePart | null;
  selectedParts: FurniturePart[];
  allParts: FurniturePart[];
  partFasteners: Fastener[];
  groupBounds: { width: number; height: number; depth: number; count: number } | null;
  hasParametricConfig?: boolean;
  parametricCabinetConfig?: ParametricCabinetConfig | null;
  parametricCabinetGroupId?: string | null;
  parametricTimberConfig?: TimberStructureConfig | null;
  parametricTimberGroupId?: string | null;
  parametricRoofConfig?: StandaloneRoofConfig | null;
  parametricRoofGroupId?: string | null;
  totalParametricCabinets?: number;
  materialsVersion: number;
  customTextures: Partial<Record<MaterialId, string>>;
  isColliding: boolean;
  clearances: ClearanceGuide[];
  fastenerAuditMap: Map<string, FastenerAudit>;
  shelfDeflection?: ShelfDeflectionAudit;
  timberDeflection?: TimberDeflectionAudit;
  groupTimberAudits?: TimberDeflectionAudit[];
  doorSwingCollision?: DoorSwingCollision;
  drawerPulloutCollision?: DrawerPulloutCollision;
  countertopBridgeIssues?: CountertopBridgeIssue[];
  countertopCount?: number;
  onClose: () => void;
  onUpdatePart: (id: string, patch: Partial<FurniturePart>) => void;
  onBatchUpdateParts: (
    ids: string[],
    updater: Partial<FurniturePart> | ((p: FurniturePart) => Partial<FurniturePart>)
  ) => void;
  onSelectPartIds: (ids: string[]) => void;
  onSetClearanceDistance?: (
    partId: string,
    guide: ClearanceGuide,
    targetDistanceMm: number
  ) => void;
  onOpenParametricEditor?: () => void;
  onUpdateParametricCabinet?: (groupId: string, nextCfg: ParametricCabinetConfig) => void;
  onApplyGlobalCabinetParams?: (patch: GlobalCabinetParamsPatch) => void;
  onUpdateParametricTimber?: (groupId: string, nextCfg: TimberStructureConfig) => void;
  onUpdateParametricRoof?: (groupId: string, nextCfg: StandaloneRoofConfig) => void;
  onRefitStandaloneRoof?: (groupId: string) => void;
  onSaveCabinetAsTemplate?: (config: ParametricCabinetConfig) => void;
  onGroupSelected?: () => void;
  onUngroupSelected?: () => void;
  onLinkComponent?: () => void;
  onUnlinkComponent?: (partId: string) => void;
  onSmartResizeGroup: (groupId: string, width: number, height: number, depth: number) => void;
  onDuplicatePart: (id: string) => void;
  onDeletePart: (id: string) => void;
  onDeleteFastener: (id: string) => void;
  onClearPartFasteners: (partId: string) => void;
  onSetCustomTexture: (id: MaterialId, dataUrl: string | null) => void;
  onEditPartShape: (part: FurniturePart) => void;
  onMirrorPart: (id: string, asDuplicate: boolean) => void;
  onDistributeShelves: (id: string, count: number, spanHeightMm: number) => void;
  onFitPartToSpace?: (id: string, axes: FitSpaceAxisMode, clearanceMm: number) => void;
  onFitPartToAdjacentSurface?: (id: string, clearanceMm: number) => void;
  onStartFitTargetPick?: (
    partId: string,
    mode: FitTargetMode,
    scope: FitTargetScope,
    clearanceMm: number
  ) => void;
  onFitPartToTarget?: (
    partId: string,
    targetPartId: string,
    mode: FitTargetMode,
    scope: FitTargetScope,
    clearanceMm: number
  ) => void;
  onFlipLastFitSide?: () => void;
  canFlipLastFitSide?: boolean;
  onMergeCountertops?: () => void;
  onSyncApplianceCutouts?: () => void;
  onLinearArray?: (options: {
    axis: 'x' | 'y' | 'z';
    count: number;
    mode: 'gap' | 'span';
    gapOrSpanMm: number;
    direction: 1 | -1;
    groupResult: boolean;
  }) => void;
  onGenerateWallCladding?: (
    partId: string,
    options: {
      orientation: 'horizontal' | 'vertical';
      boardWidthMm: number;
      thicknessMm: number;
      gapMm: number;
      materialId: MaterialId;
      side: 1 | -1;
    }
  ) => void;
  onMirrorGroup?: (axis: 'x' | 'z', asDuplicate: boolean) => void;
  onStartP2PMove?: () => void;
  onStartRoofTrimPick?: () => void;
  onApplyCarpentryJoinery?: (mode: CarpentryJoineryActionMode) => void;
  onStartRegionSelect?: () => void;
  constraints?: PartConstraint[];
  onAddConstraints?: (items: PartConstraint[]) => void;
  onUpdateConstraint?: (id: string, patch: Partial<PartConstraint>) => void;
  onDeleteConstraint?: (id: string) => void;
}

const THICKNESS_PRESETS = [6, 12, 16, 18, 22, 38];

const CLEARANCE_ARROWS: Record<ClearanceGuide['direction'], string> = {
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
  back: '↖',
};

function NumberStepper({
  label,
  value,
  step = 10,
  min,
  max,
  unit = 'mm',
  onChange,
}: {
  label: string;
  value: number;
  step?: number;
  min?: number;
  max?: number;
  unit?: string;
  onChange: (next: number) => void;
}) {
  const clamp = (v: number) => {
    let out = v;
    if (min !== undefined) out = Math.max(min, out);
    if (max !== undefined) out = Math.min(max, out);
    return Math.round(out);
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-[11px] text-zinc-400">
        <span>{label}</span>
        <span className="font-mono-num text-zinc-500">{unit}</span>
      </div>
      <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-900 overflow-hidden focus-within:border-amber-500">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onChange(clamp(value - step))}
          className="flex h-9 w-8 items-center justify-center text-zinc-400 hover:bg-zinc-800 hover:text-white cursor-pointer shrink-0"
          aria-label={`Zmniejsz ${label}`}
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <NumericInput
          value={value}
          min={min}
          max={max}
          step={step}
          ariaLabel={label}
          onChange={onChange}
          className="w-full min-w-0 bg-transparent text-center text-xs font-medium text-zinc-100 font-mono-num focus:outline-none py-1.5"
        />
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onChange(clamp(value + step))}
          className="flex h-9 w-8 items-center justify-center text-zinc-400 hover:bg-zinc-800 hover:text-white cursor-pointer shrink-0"
          aria-label={`Zwiększ ${label}`}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

export const InspectorDrawer: React.FC<InspectorDrawerProps> = React.memo(({
  open,
  uiMode = 'expert',
  part,
  selectedParts,
  allParts,
  partFasteners,
  groupBounds,
  hasParametricConfig = false,
  parametricCabinetConfig = null,
  parametricCabinetGroupId = null,
  parametricTimberConfig = null,
  parametricTimberGroupId = null,
  parametricRoofConfig = null,
  parametricRoofGroupId = null,
  totalParametricCabinets = 1,
  materialsVersion,
  customTextures,
  isColliding,
  clearances,
  fastenerAuditMap,
  shelfDeflection,
  timberDeflection,
  groupTimberAudits = [],
  doorSwingCollision,
  drawerPulloutCollision,
  countertopBridgeIssues = [],
  countertopCount = 0,
  onClose,
  onUpdatePart,
  onBatchUpdateParts,
  onSelectPartIds,
  onSetClearanceDistance,
  onOpenParametricEditor,
  onUpdateParametricCabinet,
  onApplyGlobalCabinetParams,
  onUpdateParametricTimber,
  onUpdateParametricRoof,
  onRefitStandaloneRoof,
  onSaveCabinetAsTemplate,
  onGroupSelected,
  onUngroupSelected,
  onLinkComponent,
  onUnlinkComponent,
  onSmartResizeGroup,
  onDuplicatePart,
  onDeletePart,
  onDeleteFastener,
  onClearPartFasteners,
  onSetCustomTexture,
  onEditPartShape,
  onMirrorPart,
  onDistributeShelves,
  onFitPartToSpace,
  onFitPartToAdjacentSurface,
  onStartFitTargetPick,
  onFitPartToTarget,
  onFlipLastFitSide,
  canFlipLastFitSide,
  onMergeCountertops,
  onSyncApplianceCutouts,
  onLinearArray,
  onGenerateWallCladding,
  onMirrorGroup,
  onStartP2PMove,
  onStartRoofTrimPick,
  onApplyCarpentryJoinery,
  onStartRegionSelect,
  constraints = [],
  onAddConstraints,
  onUpdateConstraint,
  onDeleteConstraint,
}) => {
  const textureFileRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<InspectorTab>('dimensions');
  const [fitClearanceMm, setFitClearanceMm] = useState<number>(0);
  const [fitMode, setFitMode] = useState<FitTargetMode>('surface_cover');
  const [fitScope, setFitScope] = useState<FitTargetScope>('group');
  const [batchMode, setBatchMode] = useState<boolean>(true);
  const [editingClearanceDir, setEditingClearanceDir] = useState<
    ClearanceGuide['direction'] | null
  >(null);
  const [clearanceDraft, setClearanceDraft] = useState<string>('');
  const [mateAnchorId, setMateAnchorId] = useState<string>('');
  const [matesModalOpen, setMatesModalOpen] = useState<boolean>(false);

  const [shelfCopies, setShelfCopies] = useState(3);
  const [shelfSpanMm, setShelfSpanMm] = useState(1100);
  const [arrAxis, setArrAxis] = useState<'x' | 'y' | 'z'>('x');
  const [arrCount, setArrCount] = useState<number>(4);
  const [arrMode, setArrMode] = useState<'gap' | 'span'>('gap');
  const [arrValMm, setArrValMm] = useState<number>(60);
  const [arrDir, setArrDir] = useState<1 | -1>(1);
  const [arrGroup, setArrGroup] = useState<boolean>(true);
  const [cladOrient, setCladOrient] = useState<'horizontal' | 'vertical'>('horizontal');
  const [cladBoardW, setCladBoardW] = useState<number>(120);
  const [cladThick, setCladThick] = useState<number>(18);
  const [cladGap, setCladGap] = useState<number>(3);
  const [cladMat, setCladMat] = useState<MaterialId>('spruce_plank');
  const [cladSide, setCladSide] = useState<1 | -1>(1);
  const [newJoinKind, setNewJoinKind] = useState<CarpentryJoineryKind>('half_lap');
  const [newJoinEnd, setNewJoinEnd] = useState<'start' | 'end'>('start');
  const [newJoinLen, setNewJoinLen] = useState<number>(50);
  const [newJoinDepth, setNewJoinDepth] = useState<number>(22);
  const [newCutShape, setNewCutShape] = useState<PartCutout['shape']>('arch');
  const [newCutArchStyle, setNewCutArchStyle] = useState<ArchCutoutStyle>('semicircle');
  const [newCutOpenEdge, setNewCutOpenEdge] = useState<CutoutOpenEdge>('bottom');
  const [newCutW, setNewCutW] = useState(320);
  const [newCutH, setNewCutH] = useState(420);
  const [newCutArchRise, setNewCutArchRise] = useState(160);
  const [newCutDia, setNewCutDia] = useState(60);
  const [newCutX, setNewCutX] = useState(0);
  const [newCutY, setNewCutY] = useState(0);
  const [grpW, setGrpW] = useState<number | null>(null);
  const [grpH, setGrpH] = useState<number | null>(null);
  const [grpD, setGrpD] = useState<number | null>(null);
  const [lastGroupId, setLastGroupId] = useState<string | undefined>(undefined);
  const [lastPartId, setLastPartId] = useState<string | undefined>(undefined);
  const [posExpanded, setPosExpanded] = useState<boolean>(false);
  const [edgeExpanded, setEdgeExpanded] = useState<boolean>(false);
  const [matCategoryFilter, setMatCategoryFilter] = useState<'all' | MaterialCategory>('all');
  const [applyMatToGroup, setApplyMatToGroup] = useState<boolean>(false);
  const [rawSingleBoardMode, setRawSingleBoardMode] = useState<boolean>(false);

  const filteredMaterialCatalog = useMemo(() => {
    void materialsVersion;
    if (matCategoryFilter === 'all') return MATERIAL_CATALOG;
    return MATERIAL_CATALOG.filter((m) => m.category === matCategoryFilter);
  }, [matCategoryFilter, materialsVersion]);

  if (part?.groupId !== lastGroupId) {
    setLastGroupId(part?.groupId);
    setGrpW(null);
    setGrpH(null);
    setGrpD(null);
    setRawSingleBoardMode(false);
  }
  if (part?.id !== lastPartId) {
    setLastPartId(part?.id);
    setEditingClearanceDir(null);
  }

  const swatches = useMemo(() => {
    void materialsVersion;
    const map: Partial<Record<MaterialId, string>> = {};
    for (const m of MATERIAL_CATALOG) {
      map[m.id] = getMaterialSwatchDataUrl(m.id, customTextures);
    }
    return map;
  }, [customTextures, materialsVersion]);

  const sawAngles = useMemo(() => (part ? computeSawCutAngles(part) : []), [part]);

  const partWeightKg = useMemo(() => {
    void materialsVersion;
    return part ? computePartWeightKg(part) : 0;
  }, [part, materialsVersion]);

  const selectedTotalWeightKg = useMemo(() => {
    void materialsVersion;
    if (selectedParts.length <= 1) return partWeightKg;
    return computeProjectWeightSummary(selectedParts).totalWeightKg;
  }, [selectedParts, partWeightKg, materialsVersion]);

  const partFlapRec = useMemo(() => {
    if (!part || part.kind !== 'door' || part.hingeSide !== 'top') return null;
    return computeProjectWeightSummary([part]).flapRecommendations[0] ?? null;
  }, [part]);

  if (!open || !part) return null;

  const showUnifiedCabinetInspector = Boolean(
    parametricCabinetConfig &&
      parametricCabinetGroupId &&
      onUpdateParametricCabinet &&
      !rawSingleBoardMode
  );
  const showUnifiedTimberInspector = Boolean(
    !showUnifiedCabinetInspector &&
      parametricTimberConfig &&
      parametricTimberGroupId &&
      onUpdateParametricTimber &&
      !rawSingleBoardMode
  );
  const showUnifiedRoofInspector = Boolean(
    !showUnifiedCabinetInspector &&
      !showUnifiedTimberInspector &&
      parametricRoofConfig &&
      parametricRoofGroupId &&
      onUpdateParametricRoof &&
      !rawSingleBoardMode
  );
  const showAnyUnifiedInspector =
    showUnifiedCabinetInspector || showUnifiedTimberInspector || showUnifiedRoofInspector;
  const isMultiSelected = !showAnyUnifiedInspector && selectedParts.length >= 2;
  const showBatchView = isMultiSelected && batchMode;
  const selectedIds = selectedParts.map((p) => p.id);
  const selectedDoors = selectedParts.filter((p) => p.kind === 'door');
  const anySelectedInGroup = selectedParts.some((p) => Boolean(p.groupId));

  // Quick-select counts across project
  const allDoorsCount = allParts.filter((p) => p.kind === 'door').length;
  const sameMaterialCount = allParts.filter((p) => p.materialId === part.materialId).length;
  const sameGroupCount = part.groupId
    ? allParts.filter((p) => p.groupId === part.groupId).length
    : 0;

  // Shared values in batch mode
  const sharedMaterialId = selectedParts.every((p) => p.materialId === selectedParts[0].materialId)
    ? selectedParts[0].materialId
    : null;
  const sharedFinish = selectedParts.every(
    (p) => (p.surfaceFinish ?? 'matte') === (selectedParts[0].surfaceFinish ?? 'matte')
  )
    ? (selectedParts[0].surfaceFinish ?? 'matte')
    : null;
  const sharedEbThickness = selectedParts.every(
    (p) => (p.edgeBanding?.thicknessMm ?? 0) === (selectedParts[0].edgeBanding?.thicknessMm ?? 0)
  )
    ? (selectedParts[0].edgeBanding?.thicknessMm ?? 0)
    : null;

  const eb = part.edgeBanding;

  const edgeSideThicknesses = {
    top: getEdgeThicknessMm(eb, 'top'),
    bottom: getEdgeThicknessMm(eb, 'bottom'),
    left: getEdgeThicknessMm(eb, 'left'),
    right: getEdgeThicknessMm(eb, 'right'),
  };
  const distinctActiveEbThicknesses = Array.from(
    new Set(Object.values(edgeSideThicknesses).filter((v) => v > 0))
  ).sort((a, b) => a - b);
  const edgeSummaryBadge =
    distinctActiveEbThicknesses.length === 0
      ? 'Brak'
      : distinctActiveEbThicknesses.map((v) => `${v}`).join(' / ') + ' mm';

  const setEdgeThickness = (thicknessMm: EdgeBandingThickness) => {
    if (thicknessMm === 0) {
      onUpdatePart(part.id, { edgeBanding: undefined });
      return;
    }
    const prev = part.edgeBanding;
    const anyPrev = Boolean(prev?.top || prev?.bottom || prev?.left || prev?.right);
    onUpdatePart(part.id, {
      edgeBanding: {
        thicknessMm,
        top: anyPrev ? Boolean(prev?.top) : true,
        bottom: anyPrev ? Boolean(prev?.bottom) : false,
        left: anyPrev ? Boolean(prev?.left) : false,
        right: anyPrev ? Boolean(prev?.right) : false,
        topThicknessMm: undefined,
        bottomThicknessMm: undefined,
        leftThicknessMm: undefined,
        rightThicknessMm: undefined,
      },
    });
  };

  const setSingleEdgeThickness = (
    side: 'top' | 'bottom' | 'left' | 'right',
    th: EdgeBandingThickness
  ) => {
    const cur = part.edgeBanding;
    const nextSides: Record<'top' | 'bottom' | 'left' | 'right', EdgeBandingThickness> = {
      top: getEdgeThicknessMm(cur, 'top'),
      bottom: getEdgeThicknessMm(cur, 'bottom'),
      left: getEdgeThicknessMm(cur, 'left'),
      right: getEdgeThicknessMm(cur, 'right'),
    };
    nextSides[side] = th;
    const activeVals = Object.values(nextSides).filter((v) => v > 0);
    if (activeVals.length === 0) {
      onUpdatePart(part.id, { edgeBanding: undefined });
      return;
    }
    const baseTh = Math.max(...activeVals) as EdgeBandingThickness;
    onUpdatePart(part.id, {
      edgeBanding: {
        thicknessMm: baseTh,
        top: nextSides.top > 0,
        bottom: nextSides.bottom > 0,
        left: nextSides.left > 0,
        right: nextSides.right > 0,
        topThicknessMm: nextSides.top,
        bottomThicknessMm: nextSides.bottom,
        leftThicknessMm: nextSides.left,
        rightThicknessMm: nextSides.right,
      },
    });
  };

  const applyBatchEdgeThickness = (thicknessMm: EdgeBandingThickness) => {
    if (thicknessMm === 0) {
      onBatchUpdateParts(selectedIds, { edgeBanding: undefined });
      return;
    }
    onBatchUpdateParts(selectedIds, (p) => ({
      edgeBanding: {
        thicknessMm,
        top: p.edgeBanding?.top ?? true,
        bottom: p.edgeBanding?.bottom ?? false,
        left: p.edgeBanding?.left ?? false,
        right: p.edgeBanding?.right ?? false,
      },
    }));
  };

  const applyBatchEdgePreset = (preset: 'front_only' | 'all_four') => {
    const th: EdgeBandingThickness =
      sharedEbThickness && sharedEbThickness > 0 ? sharedEbThickness : 0.8;
    onBatchUpdateParts(selectedIds, {
      edgeBanding:
        preset === 'all_four'
          ? { thicknessMm: th, top: true, bottom: true, left: true, right: true }
          : { thicknessMm: th, top: true, bottom: false, left: false, right: false },
    });
  };

  const applyBatchThickness = (th: number) => {
    onBatchUpdateParts(selectedIds, (p) => {
      if (p.width <= p.height && p.width <= p.depth) return { width: th };
      if (p.height <= p.width && p.height <= p.depth) return { height: th };
      return { depth: th };
    });
  };

  const handleTextureUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onSetCustomTexture(part.materialId, reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const snapToFloor = () => {
    const bounds = getPartWorldBoundsMm(part);
    const deltaY = -bounds.min[1];
    onUpdatePart(part.id, {
      position: [part.position[0], Math.round(part.position[1] + deltaY), part.position[2]],
    });
  };

  const rotateY90 = () => {
    const nextY = (part.rotation[1] + 90) % 360;
    onUpdatePart(part.id, {
      rotation: [part.rotation[0], nextY, part.rotation[2]],
    });
  };

  const hasSafetyAlerts =
    isColliding ||
    Boolean(doorSwingCollision) ||
    Boolean(drawerPulloutCollision) ||
    countertopBridgeIssues.length > 0 ||
    Boolean(shelfDeflection) ||
    Boolean(timberDeflection);

  const machiningCount =
    (part.cutouts?.length ?? 0) +
    (part.dadoGroove?.enabled ? 1 : 0) +
    (part.ledGroove?.enabled ? 1 : 0) +
    (part.cornerRadiusMm ? 1 : 0);

  const hardwareCount =
    partFasteners.length +
    (part.hingeSide && part.hingeSide !== 'none' ? part.hingeCount ?? 2 : 0) +
    (part.drawerSlideType && part.drawerSlideType !== 'none' ? 1 : 0) +
    (part.system32ShelfHoles ? 1 : 0);

  return (
    <>
      <div
        className="sm:hidden fixed inset-0 z-30 bg-black/50 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="studio-sheet animate-studio-sheet fixed inset-x-0 bottom-0 sm:inset-x-auto sm:top-[62px] sm:right-3.5 sm:bottom-20 z-40 flex max-h-[84dvh] sm:max-h-[calc(100dvh-146px)] sm:w-[min(356px,calc(100vw-24px))] flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl text-zinc-100">
        {/* Mobile grab handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="h-1 w-10 rounded-full bg-white/20" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-white truncate">
              {showUnifiedCabinetInspector && parametricCabinetConfig
                ? parametricCabinetConfig.name
                : showUnifiedTimberInspector && parametricTimberConfig
                  ? parametricTimberConfig.name
                  : showUnifiedRoofInspector && parametricRoofConfig
                    ? `Dach ${parametricRoofConfig.roofType === 'gable' ? 'dwuspadowy' : parametricRoofConfig.roofType === 'shed' ? 'jednospadowy' : 'płaski'}`
                    : showBatchView
                      ? `Edycja grupowa (${selectedParts.length} elem.)`
                      : 'Właściwości elementu'}
            </h2>
            <p className="text-[11px] text-zinc-400 font-mono-num truncate">
              {showUnifiedCabinetInspector && parametricCabinetConfig
                ? `${parametricCabinetConfig.widthMm} × ${parametricCabinetConfig.heightMm} × ${parametricCabinetConfig.depthMm} mm · ~${selectedTotalWeightKg.toFixed(1)} kg`
                : showUnifiedTimberInspector && parametricTimberConfig
                  ? `${parametricTimberConfig.widthMm} × ${parametricTimberConfig.wallHeightMm} × ${parametricTimberConfig.depthMm} mm · ~${selectedTotalWeightKg.toFixed(1)} kg`
                  : showUnifiedRoofInspector && parametricRoofConfig
                    ? `${parametricRoofConfig.widthMm} × ${parametricRoofConfig.depthMm} mm · ${parametricRoofConfig.pitchDeg}° · ~${selectedTotalWeightKg.toFixed(1)} kg`
                    : showBatchView
                      ? `Łącznie ~${selectedTotalWeightKg.toFixed(1)} kg · zmiana dla wszystkich`
                      : `${part.width} × ${part.height} × ${part.depth} mm · ${partWeightKg.toFixed(1)} kg`}
            </p>
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                showAnyUnifiedInspector || showBatchView
                  ? onBatchUpdateParts(selectedIds, { hidden: !selectedParts.every((p) => p.hidden) })
                  : onUpdatePart(part.id, { hidden: !part.hidden })
              }
              className={`flex h-8 w-8 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                part.hidden
                  ? 'bg-amber-500/15 text-amber-300'
                  : 'text-zinc-400 hover:bg-white/[0.08] hover:text-white'
              }`}
              title={part.hidden ? 'Pokaż w 3D' : 'Ukryj w 3D'}
              aria-label="Przełącz widoczność"
            >
              {part.hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() =>
                showAnyUnifiedInspector || showBatchView
                  ? onBatchUpdateParts(selectedIds, { locked: !selectedParts.every((p) => p.locked) })
                  : onUpdatePart(part.id, { locked: !part.locked })
              }
              className={`flex h-8 w-8 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                part.locked
                  ? 'bg-sky-500/15 text-sky-300'
                  : 'text-zinc-400 hover:bg-white/[0.08] hover:text-white'
              }`}
              title={part.locked ? 'Odblokuj ruch' : 'Zablokuj ruch'}
              aria-label="Przełącz blokadę ruchu"
            >
              {part.locked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-xl text-zinc-400 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
              aria-label="Zamknij panel właściwości"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Dedicated Unified Parametric Inspector (Cabinet / Timber / Standalone Roof) */}
        {showUnifiedCabinetInspector && parametricCabinetConfig && parametricCabinetGroupId && onUpdateParametricCabinet ? (
          <CabinetInspectorContent
            config={parametricCabinetConfig}
            groupId={parametricCabinetGroupId}
            materialsVersion={materialsVersion}
            swatches={swatches}
            uiMode={uiMode}
            totalParametricCabinets={totalParametricCabinets}
            onUpdateCabinet={onUpdateParametricCabinet}
            onApplyGlobalParams={onApplyGlobalCabinetParams}
            onSaveAsTemplate={onSaveCabinetAsTemplate}
            onOpenFullBuilder={onOpenParametricEditor}
            onDuplicateCabinet={() => onDuplicatePart(part.id)}
            onDeleteCabinet={() => onDeletePart(part.id)}
            onSwitchToSinglePartMode={() => {
              setRawSingleBoardMode(true);
              setBatchMode(false);
            }}
          />
        ) : showUnifiedTimberInspector && parametricTimberConfig && parametricTimberGroupId && onUpdateParametricTimber ? (
          <TimberInspectorContent
            mode="timber"
            groupId={parametricTimberGroupId}
            timberConfig={parametricTimberConfig}
            materialsVersion={materialsVersion}
            swatches={swatches}
            uiMode={uiMode}
            timberAudits={groupTimberAudits}
            onUpdateTimber={onUpdateParametricTimber}
            onDuplicateGroup={() => onDuplicatePart(part.id)}
            onDeleteGroup={() => onDeletePart(part.id)}
            onSwitchToSinglePartMode={() => {
              setRawSingleBoardMode(true);
              setBatchMode(false);
            }}
          />
        ) : showUnifiedRoofInspector && parametricRoofConfig && parametricRoofGroupId && onUpdateParametricRoof ? (
          <TimberInspectorContent
            mode="roof"
            groupId={parametricRoofGroupId}
            roofConfig={parametricRoofConfig}
            materialsVersion={materialsVersion}
            swatches={swatches}
            uiMode={uiMode}
            timberAudits={groupTimberAudits}
            onUpdateRoof={onUpdateParametricRoof}
            onRefitRoofToWalls={onRefitStandaloneRoof}
            onDuplicateGroup={() => onDuplicatePart(part.id)}
            onDeleteGroup={() => onDeletePart(part.id)}
            onSwitchToSinglePartMode={() => {
              setRawSingleBoardMode(true);
              setBatchMode(false);
            }}
          />
        ) : (
        <>
        {rawSingleBoardMode && (parametricCabinetConfig || parametricTimberConfig || parametricRoofConfig) && (
          <div className="flex items-center justify-between gap-2 border-b border-sky-500/30 bg-sky-500/10 px-3.5 py-2">
            <span className="text-[11px] font-medium text-sky-200 truncate">
              Tryb pojedynczego elementu (CNC)
            </span>
            <button
              type="button"
              onClick={() => setRawSingleBoardMode(false)}
              className="rounded-lg bg-sky-500/20 border border-sky-400/40 px-2 py-0.5 text-[11px] font-semibold text-sky-100 hover:bg-sky-500/30 whitespace-nowrap cursor-pointer"
            >
              {parametricCabinetConfig
                ? '← Wróć do szafki'
                : parametricTimberConfig
                  ? '← Wróć do konstrukcji'
                  : '← Wróć do dachu'}
            </button>
          </div>
        )}

        {/* Multi-Select Mode Switcher (when 2+ parts are selected) */}
        {isMultiSelected && (
          <div className="flex items-center gap-1 border-b border-zinc-800/90 bg-zinc-950/60 px-3 py-1.5">
            <button
              type="button"
              onClick={() => setBatchMode(true)}
              className={`flex-1 min-h-[32px] rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                batchMode
                  ? 'bg-amber-500 text-zinc-950'
                  : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
              }`}
            >
              Cała grupa ({selectedParts.length})
            </button>
            <button
              type="button"
              onClick={() => setBatchMode(false)}
              className={`flex-1 min-h-[32px] rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap truncate px-2 cursor-pointer ${
                !batchMode
                  ? 'bg-zinc-800 text-white font-semibold'
                  : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
              }`}
            >
              1 płyta: {part.name}
            </button>
          </div>
        )}

        {/* Clean 4-Tab Commercial Architecture: Wymiary | Materiał | Obróbki | Okucia */}
        {!showBatchView && (
          <div className="grid grid-cols-4 gap-1 border-b border-zinc-800 px-3 py-2 bg-[#141518]">
            {(
              [
                { id: 'dimensions' as const, label: 'Wymiary' },
                { id: 'material' as const, label: 'Materiał' },
                {
                  id: 'machining' as const,
                  label: machiningCount > 0 ? `Obróbki (${machiningCount})` : 'Obróbki',
                },
                {
                  id: 'hardware' as const,
                  label: hardwareCount > 0 ? `Okucia (${hardwareCount})` : 'Okucia',
                },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[34px] rounded-lg px-1 text-[11px] font-medium transition-colors whitespace-nowrap truncate cursor-pointer ${
                    active
                      ? 'bg-amber-500 text-zinc-950 font-semibold'
                      : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Scrollable Body */}
        <div className="cad-scroll flex-1 overflow-y-auto px-4 py-3.5 space-y-4">
          {/* Persistent Critical Safety Alerts (Always Visible Above Tabs) */}
          {!showBatchView && hasSafetyAlerts && (
            <div className="space-y-2">
              {isColliding && (
                <div className="flex items-start gap-2 rounded-xl border border-red-500/50 bg-red-950/50 px-3 py-2 text-[11px] text-red-200">
                  <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                  <span>
                    <strong className="font-semibold">Kolizja płyt!</strong> Ten element nachodzi na sąsiednią płytę — przesuń go z włączonym Magnesem.
                  </span>
                </div>
              )}

              {doorSwingCollision && (
                <div className="rounded-xl border border-amber-500/50 bg-amber-950/40 px-3 py-2 space-y-1 text-[11px] text-amber-100">
                  <div className="flex items-center gap-1.5 font-semibold text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>Kolizja otwierania frontu przy {doorSwingCollision.hitAngleDeg}°!</span>
                  </div>
                  <div>
                    Uderza o: <strong>{doorSwingCollision.hitLabel}</strong>
                  </div>
                  <div className="text-[10px] text-amber-200/90 leading-snug">
                    {doorSwingCollision.recommendation}
                  </div>
                </div>
              )}

              {drawerPulloutCollision && (
                <div className="rounded-xl border border-amber-500/50 bg-amber-950/40 px-3 py-2 space-y-1 text-[11px] text-amber-100">
                  <div className="flex items-center gap-1.5 font-semibold text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      Kolizja wysuwu szuflady (max {drawerPulloutCollision.hitDistanceMm}/
                      {drawerPulloutCollision.pulloutMm} mm)!
                    </span>
                  </div>
                  <div>
                    Blokuje: <strong>{drawerPulloutCollision.hitLabel}</strong>
                  </div>
                  <div className="text-[10px] text-amber-200/90 leading-snug">
                    {drawerPulloutCollision.recommendation}
                  </div>
                </div>
              )}

              {countertopBridgeIssues.map((iss, idx) => (
                <div
                  key={`br_${idx}`}
                  className={`rounded-xl border px-3 py-2 space-y-0.5 text-[11px] ${
                    iss.status === 'critical'
                      ? 'border-red-500/50 bg-red-950/45 text-red-100'
                      : 'border-amber-500/45 bg-amber-950/35 text-amber-100'
                  }`}
                >
                  <div className="font-semibold">
                    Mostek blatu za cienki ({Math.min(iss.frontBridgeMm, iss.backBridgeMm)} mm &lt; 50 mm)!
                  </div>
                  <div className="text-[10px] opacity-90 leading-snug">{iss.message}</div>
                </div>
              ))}

              {shelfDeflection && (
                <div
                  className={`rounded-xl border px-3 py-2 space-y-1 text-[11px] ${
                    shelfDeflection.status === 'critical'
                      ? 'border-red-500/50 bg-red-950/45 text-red-100'
                      : shelfDeflection.status === 'warning'
                        ? 'border-amber-500/45 bg-amber-950/35 text-amber-100'
                        : 'border-emerald-500/35 bg-emerald-950/25 text-emerald-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-semibold">
                    <span>
                      Test ugięcia półki (
                      {shelfDeflection.status === 'critical'
                        ? 'RYZYKO!'
                        : shelfDeflection.status === 'warning'
                          ? 'Uwaga'
                          : 'Sztywna'}
                      )
                    </span>
                    <span className="font-mono-num">~{shelfDeflection.deflectionMm} mm</span>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] opacity-85 font-mono-num">
                    <span>Rozpiętość: {shelfDeflection.maxUnsupportedSpanMm} mm</span>
                    <span>Udźwig bezp.: ~{shelfDeflection.safeMaxLoadKg} kg</span>
                  </div>
                  <div className="text-[10px] leading-snug opacity-90">
                    {shelfDeflection.recommendation}
                  </div>
                </div>
              )}

              {timberDeflection && (
                <div
                  className={`rounded-xl border px-3 py-2 space-y-1 text-[11px] ${
                    timberDeflection.status === 'critical' || timberDeflection.thrustWarning
                      ? 'border-red-500/50 bg-red-950/45 text-red-100'
                      : timberDeflection.status === 'warning'
                        ? 'border-amber-500/45 bg-amber-950/35 text-amber-100'
                        : 'border-emerald-500/35 bg-emerald-950/25 text-emerald-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-semibold">
                    <span>
                      Analiza Eurokod 5 —{' '}
                      {timberDeflection.memberKind === 'post'
                        ? 'Słup (wyboczenie)'
                        : timberDeflection.memberKind === 'rafter'
                          ? 'Krokiew'
                          : timberDeflection.memberKind === 'joist'
                            ? 'Legar'
                            : 'Belka'}{' '}
                      (
                      {timberDeflection.status === 'critical'
                        ? 'PRZEKROCZENIE!'
                        : timberDeflection.status === 'warning'
                          ? 'Uwaga'
                          : 'OK'}
                      )
                    </span>
                    <span className="font-mono-num">
                      {timberDeflection.memberKind === 'post'
                        ? `${timberDeflection.bucklingUtilizationPct ?? 0}%`
                        : `${timberDeflection.deflectionMm}/${timberDeflection.limitWarnMm} mm`}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] opacity-90 font-mono-num">
                    <span>
                      Przekrój: {timberDeflection.sectionWidthMm}×{timberDeflection.sectionHeightMm} mm
                    </span>
                    <span>
                      {timberDeflection.memberKind === 'post' ? 'Wys.:' : 'Rozpiętość:'}{' '}
                      {timberDeflection.spanMm} mm
                    </span>
                    {timberDeflection.memberKind === 'post' ? (
                      <span>Smukłość λ={timberDeflection.slendernessRatio ?? 0}</span>
                    ) : (
                      <>
                        <span>SGN zgin.: {timberDeflection.bendingUtilizationPct ?? 0}%</span>
                        <span>ścin.: {timberDeflection.shearUtilizationPct ?? 0}%</span>
                        {timberDeflection.snowZone && (
                          <span>Strefa śnieg. {timberDeflection.snowZone}</span>
                        )}
                      </>
                    )}
                  </div>
                  {timberDeflection.thrustWarning && (
                    <div className="rounded-lg border border-red-400/35 bg-red-950/55 px-2 py-1 text-[10px] text-red-200 leading-snug">
                      ⚠ {timberDeflection.thrustWarning}
                    </div>
                  )}
                  <div className="text-[10px] leading-snug opacity-90">
                    {timberDeflection.recommendation}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ===============================================================
              BATCH EDIT VIEW (2+ selected parts)
          =============================================================== */}
          {showBatchView && (
            <div className="space-y-4">
              {/* Quick Parametric Re-edit + Group Actions */}
              <div className="space-y-2">
                {hasParametricConfig && onOpenParametricEditor && (
                  <button
                    type="button"
                    onClick={onOpenParametricEditor}
                    className="flex w-full min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-emerald-500/50 bg-emerald-500/15 px-3 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 transition-colors cursor-pointer"
                  >
                    <LayoutPanelTop className="h-3.5 w-3.5 shrink-0" />
                    <span>Edytuj szafkę w kreatorze parametrycznym</span>
                  </button>
                )}

                <div className="grid grid-cols-2 gap-1.5">
                  {onGroupSelected && (
                    <button
                      type="button"
                      onClick={onGroupSelected}
                      className="flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-sky-500/45 bg-sky-500/15 px-2 text-xs font-medium text-sky-200 hover:bg-sky-500/25 cursor-pointer"
                    >
                      <Group className="h-3.5 w-3.5" />
                      <span>Połącz w grupę</span>
                    </button>
                  )}
                  {anySelectedInGroup && onUngroupSelected && (
                    <button
                      type="button"
                      onClick={onUngroupSelected}
                      className="flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                    >
                      <Ungroup className="h-3.5 w-3.5" />
                      <span>Rozgrupuj</span>
                    </button>
                  )}
                </div>
                {onLinkComponent && (
                  <button
                    type="button"
                    onClick={onLinkComponent}
                    className="flex w-full min-h-[34px] items-center justify-center gap-1.5 rounded-lg border border-violet-500/45 bg-violet-500/15 px-2.5 text-[11px] font-semibold text-violet-200 hover:bg-violet-500/25 transition-colors cursor-pointer"
                    title="Powiąż zaznaczone elementy jako instancje jednego komponentu CAD — zmiana wymiaru, materiału, złączy lub otworów w jednej automatycznie zaktualizuje pozostałe"
                  >
                    <Link2 className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                    <span>Powiąż jako Komponent ({selectedParts.length} instancji)</span>
                  </button>
                )}
              </div>

              {/* Batch Material Swatches */}
              <div className="space-y-2 border-t border-zinc-800/80 pt-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-zinc-200">
                    Materiał dla {selectedParts.length} płyt
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      onBatchUpdateParts(selectedIds, (p) => ({ grainRotated: !p.grainRotated }))
                    }
                    className="text-[11px] font-medium text-amber-400 hover:text-amber-300 cursor-pointer"
                  >
                    Obróć usłojenie 90°
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {MATERIAL_CATALOG.map((mat) => {
                    const active = sharedMaterialId === mat.id;
                    return (
                      <button
                        key={mat.id}
                        type="button"
                        onClick={() => onBatchUpdateParts(selectedIds, { materialId: mat.id })}
                        className={`flex items-center gap-2 rounded-lg border p-1.5 text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-amber-500 bg-amber-500/10 text-white'
                            : 'border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        <img
                          src={swatches[mat.id]}
                          alt={mat.name}
                          referrerPolicy="no-referrer"
                          className="h-7 w-7 rounded-md object-cover border border-white/10 shrink-0"
                        />
                        <span className="text-[11px] font-medium leading-tight truncate">
                          {mat.shortName}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Batch PBR Finish */}
                <div className="space-y-1 pt-1">
                  <span className="text-[11px] text-zinc-400">Wykończenie lakiernicze (PBR)</span>
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-zinc-900 p-1 border border-zinc-800">
                    {(
                      [
                        { id: 'matte', label: 'Mat' },
                        { id: 'satin', label: 'Satyna' },
                        { id: 'gloss', label: 'Połysk' },
                      ] as { id: SurfaceFinish; label: string }[]
                    ).map((fin) => (
                      <button
                        key={fin.id}
                        type="button"
                        onClick={() =>
                          onBatchUpdateParts(selectedIds, { surfaceFinish: fin.id })
                        }
                        className={`rounded-md py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                          sharedFinish === fin.id
                            ? 'bg-amber-500 text-zinc-950 font-semibold'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {fin.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Batch Board Thickness */}
              <div className="space-y-2 border-t border-zinc-800/80 pt-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-zinc-200">Grubość płyty (mm)</h3>
                  <span className="text-[10px] text-zinc-500">Najcieńszy wymiar każdej płyty</span>
                </div>
                <div className="grid grid-cols-6 gap-1">
                  {THICKNESS_PRESETS.map((th) => (
                    <button
                      key={th}
                      type="button"
                      onClick={() => applyBatchThickness(th)}
                      className="rounded-md border border-zinc-800 bg-zinc-900 py-1.5 text-[11px] font-mono-num text-zinc-200 hover:border-amber-500/60 hover:text-amber-300 transition-colors cursor-pointer"
                    >
                      {th}
                    </button>
                  ))}
                </div>
              </div>

              {/* Batch ABS/PCV Edge Banding */}
              <div className="space-y-2 border-t border-zinc-800/80 pt-3">
                <h3 className="text-xs font-semibold text-zinc-200">
                  Okleina krawędzi (ABS/PCV)
                </h3>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-zinc-900 p-1 border border-zinc-800">
                  {(
                    [
                      { v: 0 as EdgeBandingThickness, label: 'Brak' },
                      { v: 0.8 as EdgeBandingThickness, label: '0.8 mm' },
                      { v: 2 as EdgeBandingThickness, label: '2 mm ABS' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.v}
                      type="button"
                      onClick={() => applyBatchEdgeThickness(opt.v)}
                      className={`rounded-md py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                        sharedEbThickness === opt.v
                          ? 'bg-amber-500 text-zinc-950 font-semibold'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyBatchEdgePreset('front_only')}
                    className="rounded-lg border border-zinc-800 bg-zinc-900 py-1.5 text-[11px] font-medium text-zinc-300 hover:border-amber-500/60 hover:text-amber-200 cursor-pointer"
                  >
                    Tylko przód (L1)
                  </button>
                  <button
                    type="button"
                    onClick={() => applyBatchEdgePreset('all_four')}
                    className="rounded-lg border border-zinc-800 bg-zinc-900 py-1.5 text-[11px] font-medium text-zinc-300 hover:border-amber-500/60 hover:text-amber-200 cursor-pointer"
                  >
                    Wszystkie 4 boki
                  </button>
                </div>
              </div>

              {/* Batch Door/Front Controls (when any selected part is a door) */}
              {selectedDoors.length > 0 && (
                <div className="space-y-2 border-t border-zinc-800/80 pt-3">
                  <h3 className="text-xs font-semibold text-zinc-200">
                    Fronty w zaznaczeniu ({selectedDoors.length})
                  </h3>
                  <div className="space-y-1">
                    <span className="text-[11px] text-zinc-400">System otwierania</span>
                    <div className="grid grid-cols-4 gap-1 rounded-lg bg-zinc-900 p-1 border border-zinc-800">
                      {(
                        [
                          { id: 'bar', label: 'Reling' },
                          { id: 'tip_on', label: 'Tip-On' },
                          { id: 'gola_j', label: 'Gola J' },
                          { id: 'chamfer_45', label: 'Ukos 45°' },
                        ] as { id: HandleStyle; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            onBatchUpdateParts(
                              selectedDoors.map((d) => d.id),
                              { handleStyle: opt.id }
                            )
                          }
                          className="rounded-md py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-amber-500 hover:text-zinc-950 transition-colors cursor-pointer"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="block">
                    <span className="text-[11px] text-zinc-400">Prowadnice szuflad</span>
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        if (!e.target.value) return;
                        onBatchUpdateParts(
                          selectedDoors.map((d) => d.id),
                          { drawerSlideType: e.target.value as DrawerSlideType }
                        );
                      }}
                      className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-xs text-white focus:border-amber-500 focus:outline-none"
                    >
                      <option value="">Wybierz, aby ustawić na frontach…</option>
                      <option value="none">Brak</option>
                      <option value="ball_26mm">Kulkowe (−26 mm)</option>
                      <option value="undermount_blum">Dolny montaż Blum/GTV</option>
                      <option value="tandembox_metabox">Tandembox / Metabox (metalowe)</option>
                    </select>
                  </label>
                </div>
              )}

              {/* Quick Selection Helpers */}
              <div className="space-y-1.5 border-t border-zinc-800/80 pt-3">
                <span className="text-[11px] font-medium text-zinc-400">Zaznacz podobne w projekcie</span>
                <div className="flex flex-wrap gap-1.5">
                  {allDoorsCount > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onSelectPartIds(allParts.filter((p) => p.kind === 'door').map((p) => p.id))
                      }
                      className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-300 hover:border-amber-500/60 hover:text-amber-200 cursor-pointer"
                    >
                      Wszystkie fronty ({allDoorsCount})
                    </button>
                  )}
                  {sameMaterialCount >= 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        onSelectPartIds(
                          allParts
                            .filter((p) => p.materialId === part.materialId)
                            .map((p) => p.id)
                        )
                      }
                      className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-300 hover:border-amber-500/60 hover:text-amber-200 cursor-pointer"
                    >
                      Ten sam materiał ({sameMaterialCount})
                    </button>
                  )}
                  {part.groupId && sameGroupCount >= 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        onSelectPartIds(
                          allParts.filter((p) => p.groupId === part.groupId).map((p) => p.id)
                        )
                      }
                      className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-300 hover:border-amber-500/60 hover:text-amber-200 cursor-pointer"
                    >
                      Cała grupa ({sameGroupCount})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onSelectPartIds(allParts.filter((p) => !p.hidden).map((p) => p.id))
                    }
                    className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-300 hover:border-amber-500/60 hover:text-amber-200 cursor-pointer"
                  >
                    Wszystko ({allParts.filter((p) => !p.hidden).length})
                  </button>
                </div>
              </div>

              {/* Group / Multi-Selection CAD Actions: Mirror, P2P Move, Roof Trim, Joinery, Array */}
              <div className="space-y-3 border-t border-zinc-800/80 pt-3">
                <h3 className="text-xs font-semibold text-zinc-200">
                  Operacje CAD na zaznaczeniu ({selectedParts.length} elem.)
                </h3>
                <div className="grid grid-cols-2 gap-1.5">
                  {onMirrorGroup && (
                    <>
                      <button
                        type="button"
                        onClick={() => onMirrorGroup('x', true)}
                        className="flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 text-[11px] font-medium text-zinc-200 hover:border-amber-500/50 hover:text-amber-200 cursor-pointer"
                      >
                        <FlipHorizontal2 className="h-3.5 w-3.5 text-amber-400" />
                        <span>Lustro X (kopia)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onMirrorGroup('z', true)}
                        className="flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 text-[11px] font-medium text-zinc-200 hover:border-amber-500/50 hover:text-amber-200 cursor-pointer"
                      >
                        <FlipHorizontal2 className="h-3.5 w-3.5 text-sky-400" />
                        <span>Lustro Z (kopia)</span>
                      </button>
                    </>
                  )}
                  {onStartP2PMove && (
                    <button
                      type="button"
                      onClick={onStartP2PMove}
                      className="flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/12 px-2 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/22 cursor-pointer"
                    >
                      <span>Przesuń pkt→pkt</span>
                    </button>
                  )}
                  {onStartRoofTrimPick && (
                    <button
                      type="button"
                      onClick={onStartRoofTrimPick}
                      className="flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/12 px-2 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/22 cursor-pointer"
                    >
                      <span>Przytnij do dachu</span>
                    </button>
                  )}
                </div>

                {selectedParts.length === 2 && onApplyCarpentryJoinery && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-950/15 p-2.5 space-y-2">
                    <div className="text-[11px] font-semibold text-amber-200">
                      Połączenie ciesielskie i złącza 3D (2 zaznaczone)
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => onApplyCarpentryJoinery('half_lap')}
                        className="min-h-[32px] rounded-lg border border-amber-500/40 bg-zinc-900 px-2 text-[11px] font-medium text-amber-200 hover:bg-amber-500/20 cursor-pointer"
                      >
                        Nakładka (Half-Lap)
                      </button>
                      <button
                        type="button"
                        onClick={() => onApplyCarpentryJoinery('mortise_tenon')}
                        className="min-h-[32px] rounded-lg border border-amber-500/40 bg-zinc-900 px-2 text-[11px] font-medium text-amber-200 hover:bg-amber-500/20 cursor-pointer"
                      >
                        Czop + Gniazdo
                      </button>
                      <button
                        type="button"
                        onClick={() => onApplyCarpentryJoinery('angle_bracket_90')}
                        className="min-h-[32px] rounded-lg border border-emerald-500/40 bg-zinc-900 px-2 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/20 cursor-pointer"
                      >
                        + Kątownik 90°
                      </button>
                      <button
                        type="button"
                        onClick={() => onApplyCarpentryJoinery('joist_hanger')}
                        className="min-h-[32px] rounded-lg border border-emerald-500/40 bg-zinc-900 px-2 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/20 cursor-pointer"
                      >
                        + Wieszak belki
                      </button>
                      <button
                        type="button"
                        onClick={() => onApplyCarpentryJoinery('nail_plate')}
                        className="col-span-2 min-h-[32px] rounded-lg border border-emerald-500/40 bg-zinc-900 px-2 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/20 cursor-pointer"
                      >
                        + Płytka łącznikowa perforowana
                      </button>
                    </div>
                  </div>
                )}

                {onLinearArray && (
                  <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5 space-y-2">
                    <div className="text-[11px] font-semibold text-zinc-200">
                      Szyk liniowy (powiel całą grupę / zestaw)
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {(['x', 'y', 'z'] as const).map((ax) => (
                        <button
                          key={ax}
                          type="button"
                          onClick={() => setArrAxis(ax)}
                          className={`min-h-[28px] rounded-md text-[11px] font-mono-num uppercase font-semibold cursor-pointer ${
                            arrAxis === ax ? 'bg-amber-500 text-zinc-950' : 'bg-zinc-950 text-zinc-400 border border-zinc-800'
                          }`}
                        >
                          Oś {ax}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <label>
                        <span className="text-[10px] text-zinc-400">Liczba szt. (łącznie)</span>
                        <NumericInput
                          min={2}
                          max={40}
                          step={1}
                          value={arrCount}
                          onChange={setArrCount}
                          className="mt-0.5 w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs font-mono-num text-white"
                        />
                      </label>
                      <label>
                        <span className="text-[10px] text-zinc-400">
                          {arrMode === 'gap' ? 'Przerwa [mm]' : 'Rozpiętość [mm]'}
                        </span>
                        <NumericInput
                          min={0}
                          max={6000}
                          step={10}
                          value={arrValMm}
                          onChange={setArrValMm}
                          className="mt-0.5 w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs font-mono-num text-white"
                        />
                      </label>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onLinearArray({
                          axis: arrAxis,
                          count: arrCount,
                          mode: arrMode,
                          gapOrSpanMm: arrValMm,
                          direction: arrDir,
                          groupResult: arrGroup,
                        })
                      }
                      className="w-full min-h-[34px] rounded-lg bg-amber-500 text-xs font-semibold text-zinc-950 hover:bg-amber-400 cursor-pointer"
                    >
                      Utwórz szyk ({arrCount}×)
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ===============================================================
              TAB 1: WYMIARY (Dimensions, Clearances, Position, Group & Smart Resize)
          =============================================================== */}
          {!showBatchView && activeTab === 'dimensions' && (
            <div className="space-y-4">
              {/* Quick Parametric Re-Edit Banner if this part belongs to a parametric cabinet */}
              {hasParametricConfig && onOpenParametricEditor && (
                <button
                  type="button"
                  onClick={onOpenParametricEditor}
                  className="flex w-full min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-emerald-500/50 bg-emerald-500/15 px-3 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 transition-colors cursor-pointer"
                >
                  <LayoutPanelTop className="h-3.5 w-3.5 shrink-0" />
                  <span>Edytuj całą szafkę w kreatorze</span>
                </button>
              )}

              {/* Linked CAD Component / Instance Status Banner */}
              {part.componentDefId && (() => {
                const siblingIds = allParts
                  .filter((p) => p.componentDefId === part.componentDefId)
                  .map((p) => p.id);
                if (siblingIds.length < 2) return null;
                return (
                  <div className="rounded-xl border border-violet-500/40 bg-violet-950/25 px-3 py-2 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-[11px] font-semibold text-violet-200">
                        <Link2 className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                        <span>Komponent CAD ({siblingIds.length} instancji)</span>
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onSelectPartIds(siblingIds)}
                          className="rounded-md border border-violet-500/40 bg-violet-500/15 px-2 py-0.5 text-[10px] font-medium text-violet-200 hover:bg-violet-500/25 cursor-pointer"
                        >
                          Zaznacz wszystkie
                        </button>
                        {onUnlinkComponent && (
                          <button
                            type="button"
                            onClick={() => onUnlinkComponent(part.id)}
                            className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] font-medium text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                            title="Odłącz ten element, aby był unikalną kopią"
                          >
                            Odłącz
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-[10px] text-violet-300/80 leading-snug">
                      Zmiany wymiarów, materiału, okleiny, złączy i otworów synchronizują się ze wszystkimi instancjami (pozycja i obrót pozostają niezależne).
                    </p>
                  </div>
                );
              })()}

              {/* Universal Smart Fit-to-Target / Surface / Cavity Tool */}
              {(onFitPartToSpace || onStartFitTargetPick) && part.kind !== 'appliance' && (
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/25 px-3 py-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300">
                      <Sparkles className="h-3.5 w-3.5 shrink-0" />
                      <span>Dopasuj element do celu</span>
                    </span>
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] text-zinc-400">Luz:</span>
                      {[0, 1, 2].map((mm) => (
                        <button
                          key={mm}
                          type="button"
                          onClick={() => setFitClearanceMm(mm)}
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-mono-num font-semibold cursor-pointer transition-colors ${
                            fitClearanceMm === mm
                              ? 'bg-emerald-500 text-zinc-950'
                              : 'bg-zinc-900 text-zinc-400 hover:text-white'
                          }`}
                        >
                          {mm}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Mode selector: Whole Wall Surface vs Inside Cavity vs Attach Only */}
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-zinc-950/80 p-0.5 border border-zinc-800">
                    {(
                      [
                        { id: 'surface_cover', label: 'Okładzina (zewn.)' },
                        { id: 'inner_cavity', label: 'Wypełnij lukę' },
                        { id: 'attach_only', label: 'Przyklej' },
                      ] as { id: FitTargetMode; label: string }[]
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setFitMode(m.id)}
                        className={`rounded-md py-1 text-[10px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                          fitMode === m.id
                            ? 'bg-emerald-500 text-zinc-950 font-semibold'
                            : 'text-zinc-300 hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {/* Primary action: Pick ANY target on 3D screen regardless of position */}
                  {onStartFitTargetPick && (
                    <button
                      type="button"
                      onClick={() => {
                        onStartFitTargetPick(part.id, fitMode, fitScope, fitClearanceMm);
                        onClose();
                      }}
                      className="flex w-full min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 transition-colors cursor-pointer"
                    >
                      <Crosshair className="h-3.5 w-3.5 shrink-0" />
                      <span>Wskaż cel na ekranie 3D</span>
                    </button>
                  )}
                  {onStartRegionSelect && (
                    <button
                      type="button"
                      onClick={() => {
                        onStartRegionSelect();
                        onClose();
                      }}
                      className="flex w-full min-h-[36px] items-center justify-center gap-1.5 rounded-xl border border-emerald-400/50 bg-emerald-500/15 px-3 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 transition-colors cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5 shrink-0" />
                      <span>Zaznacz obszar 3D (2 narożniki A→B)</span>
                    </button>
                  )}

                  {/* Quick Scope + Flip Side */}
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1 rounded-lg bg-zinc-950/70 p-0.5 border border-zinc-800">
                      <button
                        type="button"
                        onClick={() => setFitScope('group')}
                        className={`rounded px-2 py-0.5 text-[10px] font-medium cursor-pointer ${
                          fitScope === 'group'
                            ? 'bg-sky-500 text-zinc-950 font-semibold'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        Cała grupa / ściana
                      </button>
                      <button
                        type="button"
                        onClick={() => setFitScope('part')}
                        className={`rounded px-2 py-0.5 text-[10px] font-medium cursor-pointer ${
                          fitScope === 'part'
                            ? 'bg-sky-500 text-zinc-950 font-semibold'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        1 elem.
                      </button>
                    </div>
                    {canFlipLastFitSide && onFlipLastFitSide && (
                      <button
                        type="button"
                        onClick={onFlipLastFitSide}
                        className="rounded-lg border border-sky-400/40 bg-sky-500/15 px-2 py-1 text-[10px] font-semibold text-sky-200 hover:bg-sky-500/25 whitespace-nowrap cursor-pointer"
                      >
                        Druga strona
                      </button>
                    )}
                  </div>

                  {/* Direct pick from project list (works even for occluded/far parts) */}
                  {onFitPartToTarget && allParts.length > 1 && (
                    <select
                      aria-label="Wybierz docelowy element lub grupę z listy"
                      value=""
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (!raw) return;
                        const [scopeTag, targetId] = raw.split('::');
                        onFitPartToTarget(
                          part.id,
                          targetId,
                          fitMode,
                          scopeTag === 'group' ? 'group' : 'part',
                          fitClearanceMm
                        );
                      }}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] text-zinc-200 focus:border-emerald-500 focus:outline-none cursor-pointer"
                    >
                      <option value="">Lub wybierz cel z listy elementów...</option>
                      {(() => {
                        const seenGroups = new Set<string>();
                        const groupOpts: Array<{ id: string; label: string }> = [];
                        for (const p of allParts) {
                          if (p.hidden || p.id === part.id || !p.groupId) continue;
                          if (seenGroups.has(p.groupId)) continue;
                          seenGroups.add(p.groupId);
                          const cnt = allParts.filter(
                            (x) => !x.hidden && x.id !== part.id && x.groupId === p.groupId
                          ).length;
                          if (cnt >= 1) {
                            groupOpts.push({
                              id: p.id,
                              label: `Grupa: ${p.name} (${cnt} elem.)`,
                            });
                          }
                        }
                        return (
                          <>
                            {groupOpts.length > 0 && (
                              <optgroup label="Grupy / Ściany">
                                {groupOpts.map((g) => (
                                  <option key={`g_${g.id}`} value={`group::${g.id}`}>
                                    {g.label}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            <optgroup label="Pojedyncze elementy">
                              {allParts
                                .filter((p) => !p.hidden && p.id !== part.id && p.kind !== 'appliance')
                                .map((p) => (
                                  <option key={`p_${p.id}`} value={`part::${p.id}`}>
                                    {p.name} ({p.width}×{p.height}×{p.depth})
                                  </option>
                                ))}
                            </optgroup>
                          </>
                        );
                      })()}
                    </select>
                  )}

                  {/* Instant auto-fit nearby buttons */}
                  <div className="grid grid-cols-2 gap-1">
                    {onFitPartToAdjacentSurface && (
                      <button
                        type="button"
                        onClick={() => onFitPartToAdjacentSurface(part.id, fitClearanceMm)}
                        className="rounded-lg border border-emerald-500/35 bg-emerald-500/12 py-1.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/20 cursor-pointer"
                      >
                        Auto: Okładzina (zewn.)
                      </button>
                    )}
                    {onFitPartToSpace && (
                      <button
                        type="button"
                        onClick={() => onFitPartToSpace(part.id, 'auto', fitClearanceMm)}
                        className="rounded-lg border border-emerald-500/35 bg-emerald-500/12 py-1.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/20 cursor-pointer"
                      >
                        Auto: Wypełnij lukę
                      </button>
                    )}
                  </div>

                  {onFitPartToSpace && (
                    <div className="grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        onClick={() => onFitPartToSpace(part.id, 'x', fitClearanceMm)}
                        className="rounded-lg border border-zinc-800 bg-zinc-900/90 py-1 text-[10px] font-medium text-zinc-300 hover:border-emerald-500/40 hover:text-emerald-200 cursor-pointer"
                      >
                        Rozciągnij X
                      </button>
                      <button
                        type="button"
                        onClick={() => onFitPartToSpace(part.id, 'y', fitClearanceMm)}
                        className="rounded-lg border border-zinc-800 bg-zinc-900/90 py-1 text-[10px] font-medium text-zinc-300 hover:border-emerald-500/40 hover:text-emerald-200 cursor-pointer"
                      >
                        Rozciągnij Y
                      </button>
                      <button
                        type="button"
                        onClick={() => onFitPartToSpace(part.id, 'z', fitClearanceMm)}
                        className="rounded-lg border border-zinc-800 bg-zinc-900/90 py-1 text-[10px] font-medium text-zinc-300 hover:border-emerald-500/40 hover:text-emerald-200 cursor-pointer"
                      >
                        Rozciągnij Z
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Interactive Clearances (Click to edit exact mm or snap 0 mm) */}
              {clearances.length > 0 && (
                <div className="rounded-xl border border-sky-500/30 bg-sky-950/30 px-3 py-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="flex items-center gap-1.5 font-semibold text-sky-300">
                      <Ruler className="h-3.5 w-3.5" />
                      <span>Prześwity w świetle</span>
                    </span>
                    {onSetClearanceDistance && (
                      <span className="text-[10px] text-sky-300/70">Kliknij, aby wpisać mm</span>
                    )}
                  </div>
                  <div className="space-y-1">
                    {clearances.map((c) => {
                      const isEditingThis = editingClearanceDir === c.direction;
                      return (
                        <div key={c.direction}>
                          {isEditingThis && onSetClearanceDistance ? (
                            <form
                              onSubmit={(ev) => {
                                ev.preventDefault();
                                const parsed = Number(clearanceDraft);
                                if (!Number.isNaN(parsed) && parsed >= 0) {
                                  onSetClearanceDistance(
                                    part.id,
                                    c,
                                    Math.max(0, Math.min(5000, Math.round(parsed)))
                                  );
                                }
                                setEditingClearanceDir(null);
                              }}
                              className="flex items-center gap-1 rounded-lg bg-zinc-950/90 p-1 border border-sky-500/60"
                            >
                              <span className="text-[11px] font-mono-num text-sky-300 pl-1">
                                {CLEARANCE_ARROWS[c.direction]}
                              </span>
                              <input
                                type="text"
                                inputMode="numeric"
                                autoComplete="off"
                                autoFocus
                                value={clearanceDraft}
                                onChange={(e) => setClearanceDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Backspace' || e.key === 'Delete') {
                                    e.stopPropagation();
                                  } else if (e.key === 'Escape') {
                                    setEditingClearanceDir(null);
                                  }
                                }}
                                className="w-16 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-xs font-mono-num text-white focus:border-sky-400 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  onSetClearanceDistance(part.id, c, 0);
                                  setEditingClearanceDir(null);
                                }}
                                className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-mono-num text-zinc-200 hover:bg-zinc-700 cursor-pointer"
                                title="Dosuń na styk (0 mm)"
                              >
                                0
                              </button>
                              <button
                                type="submit"
                                className="flex h-6 w-6 items-center justify-center rounded bg-sky-500 text-zinc-950 hover:bg-sky-400 cursor-pointer ml-auto shrink-0"
                                aria-label="Zastosuj prześwit"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                            </form>
                          ) : (
                            <button
                              type="button"
                              disabled={!onSetClearanceDistance}
                              onClick={() => {
                                if (!onSetClearanceDistance) return;
                                setEditingClearanceDir(c.direction);
                                setClearanceDraft(String(c.distanceMm));
                              }}
                              className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-[11px] hover:bg-sky-500/15 transition-colors cursor-pointer disabled:cursor-default"
                              title={`Do: ${c.targetName}`}
                            >
                              <span className="font-mono-num font-semibold text-sky-100">
                                {CLEARANCE_ARROWS[c.direction]} {c.distanceMm} mm
                              </span>
                              <span className="text-[10px] text-sky-300/75 truncate">
                                {c.targetName}
                              </span>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {sawAngles.length > 0 && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-950/25 px-3 py-2 space-y-1">
                  <div className="text-[11px] font-semibold text-amber-300">
                    Kąty cięcia na piłę
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-mono-num text-amber-100/90">
                    {sawAngles.map((a, idx) => (
                      <span key={`${a.label}_${idx}`}>
                        {a.label}: {a.interiorDeg}° (ukos {a.sawMiterDeg}°)
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Name & Geometry Kind */}
              <div className="space-y-2.5">
                <label className="block">
                  <span className="text-xs font-medium text-zinc-300">Nazwa elementu</span>
                  <input
                    type="text"
                    value={part.name}
                    onChange={(e) => onUpdatePart(part.id, { name: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-zinc-300">Typ geometrii</span>
                  <select
                    value={part.kind}
                    onChange={(e) => {
                      const nextKind = e.target.value as PartKind;
                      const patch: Partial<FurniturePart> = { kind: nextKind };
                      if (nextKind === 'sloped' && !part.slopeTopRight && !part.slopeTopLeft) {
                        patch.slopeTopRight = Math.min(250, Math.round(part.height * 0.3));
                      }
                      if (nextKind === 'door' && !part.handleSide) {
                        patch.handleSide = 'right';
                      }
                      onUpdatePart(part.id, patch);
                    }}
                    className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none cursor-pointer"
                  >
                    {(Object.keys(PART_KIND_LABELS) as PartKind[]).map((k) => (
                      <option key={k} value={k}>
                        {PART_KIND_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </label>

                {(part.kind === 'custom' || part.kind === 'panel' || part.kind === 'sloped') && (
                  <button
                    type="button"
                    onClick={() => onEditPartShape(part)}
                    className="flex w-full min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/12 px-3 text-xs font-medium text-amber-300 hover:bg-amber-500/20 transition-colors cursor-pointer"
                  >
                    <PenTool className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {part.kind === 'custom'
                        ? `Edytuj kształt 2D (${part.customPolygon?.length ?? 0} pkt)`
                        : 'Przerób kształt w szkicowniku 2D'}
                    </span>
                  </button>
                )}

                {part.kind === 'custom' && part.archBeam && (
                  <div className="rounded-xl border border-sky-500/35 bg-sky-500/8 p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-sky-300">
                        Kantówka w łuku (stały przekrój)
                      </span>
                      <span className="text-[11px] font-mono-num text-sky-200/90">
                        {Math.round(part.archBeam.beamWidthMm)} × {Math.round(part.depth)} mm
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-1">
                      {(
                        [
                          { id: 'semicircle', label: 'Półokrągły' },
                          { id: 'segmental', label: 'Spłaszczony' },
                          { id: 'gothic', label: 'Ostrołuk' },
                          { id: 'elliptical', label: 'Eliptyczny' },
                        ] as { id: ArchCutoutStyle; label: string }[]
                      ).map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => {
                            const nextStyle = st.id;
                            const bw = part.archBeam!.beamWidthMm;
                            onUpdatePart(part.id, {
                              archBeam: { beamWidthMm: bw, style: nextStyle },
                              customPolygon: buildArchBeamPolygon2D(
                                part.width,
                                part.height,
                                bw,
                                nextStyle,
                                32
                              ),
                            });
                          }}
                          className={`min-h-[30px] rounded-md border text-[10px] font-medium cursor-pointer transition-colors ${
                            part.archBeam!.style === st.id
                              ? 'border-sky-400 bg-sky-500/25 text-sky-100 font-semibold'
                              : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-zinc-300">Szer. kantówki (mm)</span>
                        <div className="flex items-center gap-1">
                          {[40, 50, 60, 80].map((bw) => (
                            <button
                              key={bw}
                              type="button"
                              onClick={() => {
                                const style = part.archBeam!.style;
                                onUpdatePart(part.id, {
                                  depth: bw,
                                  archBeam: { beamWidthMm: bw, style },
                                  customPolygon: buildArchBeamPolygon2D(
                                    part.width,
                                    part.height,
                                    bw,
                                    style,
                                    32
                                  ),
                                });
                              }}
                              className={`min-h-[26px] rounded-md px-1.5 text-[11px] font-mono-num cursor-pointer ${
                                Math.round(part.archBeam!.beamWidthMm) === bw
                                  ? 'bg-sky-400 text-zinc-950 font-semibold'
                                  : 'bg-zinc-900 text-zinc-400 border border-zinc-800 hover:text-white'
                              }`}
                            >
                              {bw}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <NumericInput
                          min={15}
                          max={250}
                          step={5}
                          value={part.archBeam.beamWidthMm}
                          onChange={(nextBw) => {
                            const bw = Math.max(15, Math.min(250, Math.round(nextBw)));
                            const style = part.archBeam!.style;
                            onUpdatePart(part.id, {
                              archBeam: { beamWidthMm: bw, style },
                              customPolygon: buildArchBeamPolygon2D(
                                part.width,
                                part.height,
                                bw,
                                style,
                                32
                              ),
                            });
                          }}
                          className="w-20 min-h-[32px] rounded-lg border border-zinc-700 bg-zinc-900 px-2 text-xs font-mono-num text-white"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const bw = Math.max(15, Math.min(250, Math.round(part.archBeam!.beamWidthMm)));
                            onUpdatePart(part.id, { depth: bw });
                          }}
                          className="flex-1 min-h-[32px] rounded-lg border border-zinc-700 bg-zinc-900 px-2 text-[11px] font-medium text-zinc-200 hover:border-sky-400/60 hover:text-sky-200 cursor-pointer whitespace-nowrap"
                          title="Ustaw głębokość (Z) taką samą jak szerokość kantówki"
                        >
                          Wyrównaj głęb. = {Math.round(part.archBeam.beamWidthMm)} mm
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Dimensions (mm) */}
              <div className="space-y-2.5 border-t border-zinc-800/80 pt-3.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-zinc-200">Wymiary (mm)</h3>
                  <span className="text-[11px] text-zinc-500 font-mono-num">
                    {(part.kind === 'custom' && part.customPolygon && part.customPolygon.length >= 3
                      ? computePolygonAreaM2(part.customPolygon, part.width, part.height)
                      : (part.width * part.height) / 1_000_000
                    ).toFixed(2)}{' '}
                    m²
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <NumberStepper
                    label="Szer. (X)"
                    value={part.width}
                    step={10}
                    min={12}
                    max={4000}
                    onChange={(width) => onUpdatePart(part.id, { width })}
                  />
                  <NumberStepper
                    label="Wys. (Y)"
                    value={part.height}
                    step={10}
                    min={6}
                    max={3200}
                    onChange={(height) => onUpdatePart(part.id, { height })}
                  />
                  <NumberStepper
                    label="Głęb. (Z)"
                    value={part.depth}
                    step={2}
                    min={4}
                    max={2000}
                    onChange={(depth) => onUpdatePart(part.id, { depth })}
                  />
                </div>

                <div className="flex items-center gap-1 flex-wrap pt-0.5">
                  <span className="text-[11px] text-zinc-500 mr-1">Grubość płyty:</span>
                  {THICKNESS_PRESETS.map((th) => (
                    <button
                      key={th}
                      type="button"
                      onClick={() => {
                        if (part.width <= part.height && part.width <= part.depth) {
                          onUpdatePart(part.id, { width: th });
                        } else if (part.height <= part.width && part.height <= part.depth) {
                          onUpdatePart(part.id, { height: th });
                        } else {
                          onUpdatePart(part.id, { depth: th });
                        }
                      }}
                      className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-mono-num text-zinc-300 hover:border-amber-500/60 hover:text-amber-300 transition-colors cursor-pointer"
                    >
                      {th}
                    </button>
                  ))}
                </div>
              </div>

              {/* Sloped Cut Parameters */}
              {part.kind === 'sloped' && (
                <div className="space-y-2.5 border-t border-zinc-800/80 pt-3.5">
                  <h3 className="text-xs font-semibold text-amber-300">
                    Skosy i ścięcia narożników (mm)
                  </h3>
                  <div className="grid grid-cols-2 gap-2">
                    <NumberStepper
                      label="Góra-Lewo"
                      value={part.slopeTopLeft ?? 0}
                      step={20}
                      min={0}
                      max={Math.max(0, part.height - 30)}
                      onChange={(slopeTopLeft) => onUpdatePart(part.id, { slopeTopLeft })}
                    />
                    <NumberStepper
                      label="Góra-Prawo"
                      value={part.slopeTopRight ?? 0}
                      step={20}
                      min={0}
                      max={Math.max(0, part.height - 30)}
                      onChange={(slopeTopRight) => onUpdatePart(part.id, { slopeTopRight })}
                    />
                    <NumberStepper
                      label="Dół-Lewo"
                      value={part.slopeBottomLeft ?? 0}
                      step={20}
                      min={0}
                      max={Math.max(0, part.height - 30)}
                      onChange={(slopeBottomLeft) => onUpdatePart(part.id, { slopeBottomLeft })}
                    />
                    <NumberStepper
                      label="Dół-Prawo"
                      value={part.slopeBottomRight ?? 0}
                      step={20}
                      min={0}
                      max={Math.max(0, part.height - 30)}
                      onChange={(slopeBottomRight) => onUpdatePart(part.id, { slopeBottomRight })}
                    />
                  </div>
                </div>
              )}

              {/* Angled Miter Cuts for Structural Beams / Rafters / Profiles (-45° .. +45°) */}
              {part.kind === 'profile' && (
                <div className="space-y-2.5 border-t border-zinc-800/80 pt-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-amber-300">
                      Zaciosy końców belki (cięcie skośne)
                    </h3>
                    {((part.beamCutStartDeg ?? 0) !== 0 || (part.beamCutEndDeg ?? 0) !== 0) && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdatePart(part.id, {
                            beamCutStartDeg: 0,
                            beamCutEndDeg: 0,
                          })
                        }
                        className="text-[10px] font-medium text-zinc-400 hover:text-amber-300 cursor-pointer"
                      >
                        Reset 0°
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <NumberStepper
                      label="Start (°)"
                      value={part.beamCutStartDeg ?? 0}
                      step={5}
                      min={-60}
                      max={60}
                      onChange={(deg) =>
                        onUpdatePart(part.id, {
                          beamCutStartDeg: Math.max(-60, Math.min(60, deg)),
                        })
                      }
                    />
                    <NumberStepper
                      label="Koniec (°)"
                      value={part.beamCutEndDeg ?? 0}
                      step={5}
                      min={-60}
                      max={60}
                      onChange={(deg) =>
                        onUpdatePart(part.id, {
                          beamCutEndDeg: Math.max(-60, Math.min(60, deg)),
                        })
                      }
                    />
                  </div>
                  <div className="flex items-center gap-1 flex-wrap">
                    <span className="text-[10px] text-zinc-500 mr-0.5">Ustaw oba:</span>
                    {[
                      { label: '90° prosto', s: 0, e: 0 },
                      { label: '45° rama', s: 45, e: 45 },
                      { label: '30° krokiew', s: 30, e: -30 },
                      { label: '22.5°', s: 22.5, e: 22.5 },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() =>
                          onUpdatePart(part.id, {
                            beamCutStartDeg: preset.s,
                            beamCutEndDeg: preset.e,
                          })
                        }
                        className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-[10px] font-medium text-zinc-300 hover:border-amber-500/60 hover:text-amber-300 cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  {((part.beamCutStartDeg ?? 0) !== 0 || (part.beamCutEndDeg ?? 0) !== 0) && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 px-2.5 py-1.5 text-[10px] text-amber-200 font-mono-num">
                      Piła ukośnica: start {(part.beamCutStartDeg ?? 0).toFixed(1)}° · koniec{' '}
                      {(part.beamCutEndDeg ?? 0).toFixed(1)}° (widoczne na Liście Cięcia)
                    </div>
                  )}
                </div>
              )}

              {/* Quick Position Actions + Collapsible XYZ / Rotation Accordion */}
              <div className="space-y-2 border-t border-zinc-800/80 pt-3.5">
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={snapToFloor}
                    className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                  >
                    <ArrowDownToLine className="h-3.5 w-3.5 text-amber-400" />
                    <span>Do podłogi</span>
                  </button>
                  <button
                    type="button"
                    onClick={rotateY90}
                    className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                  >
                    <RotateCw className="h-3.5 w-3.5 text-amber-400" />
                    <span>Obróć 90°</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setPosExpanded((v) => !v)}
                  className="flex w-full items-center justify-between rounded-lg px-1 py-1.5 text-left text-xs font-semibold text-zinc-300 hover:text-white cursor-pointer"
                >
                  <span>Dokładna pozycja XYZ i kąty obrotu</span>
                  <span className="flex items-center gap-1 text-[10px] font-mono-num text-zinc-500">
                    {part.position[0]}, {part.position[1]}, {part.position[2]}
                    {posExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                    )}
                  </span>
                </button>

                {posExpanded && (
                  <div className="space-y-2.5 pt-1">
                    <div className="grid grid-cols-3 gap-2">
                      <NumberStepper
                        label="Poz. X"
                        value={part.position[0]}
                        step={10}
                        onChange={(x) =>
                          onUpdatePart(part.id, { position: [x, part.position[1], part.position[2]] })
                        }
                      />
                      <NumberStepper
                        label="Poz. Y"
                        value={part.position[1]}
                        step={10}
                        min={5}
                        onChange={(y) =>
                          onUpdatePart(part.id, { position: [part.position[0], y, part.position[2]] })
                        }
                      />
                      <NumberStepper
                        label="Poz. Z"
                        value={part.position[2]}
                        step={10}
                        onChange={(z) =>
                          onUpdatePart(part.id, { position: [part.position[0], part.position[1], z] })
                        }
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <NumberStepper
                        label="Obrót X"
                        value={part.rotation[0]}
                        step={5}
                        unit="°"
                        onChange={(rx) =>
                          onUpdatePart(part.id, { rotation: [rx, part.rotation[1], part.rotation[2]] })
                        }
                      />
                      <NumberStepper
                        label="Obrót Y"
                        value={part.rotation[1]}
                        step={15}
                        unit="°"
                        onChange={(ry) =>
                          onUpdatePart(part.id, { rotation: [part.rotation[0], ry, part.rotation[2]] })
                        }
                      />
                      <NumberStepper
                        label="Obrót Z"
                        value={part.rotation[2]}
                        step={5}
                        unit="°"
                        onChange={(rz) =>
                          onUpdatePart(part.id, { rotation: [part.rotation[0], part.rotation[1], rz] })
                        }
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Group Assignment & Smart Resize */}
              <div className="space-y-2 border-t border-zinc-800/80 pt-3.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300">
                    <FolderKanban className="h-3.5 w-3.5 text-amber-400" />
                    Grupa elementów (ruch razem)
                  </span>
                  {part.groupId && (
                    <button
                      type="button"
                      onClick={() => onUpdatePart(part.id, { groupId: undefined })}
                      className="text-[10px] text-zinc-400 hover:text-red-300 cursor-pointer"
                    >
                      Odepnij
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  placeholder="np. Korpus lewy, Szuflada 1"
                  value={part.groupId ?? ''}
                  onChange={(e) =>
                    onUpdatePart(part.id, {
                      groupId: e.target.value.trim() ? e.target.value : undefined,
                    })
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-white placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
                />

                {part.groupId && groupBounds && groupBounds.count >= 2 && (
                  <div className="mt-2 rounded-xl border border-amber-500/35 bg-amber-950/20 p-2.5 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-amber-300">
                        Smart Resize grupy ({groupBounds.count} elem.)
                      </span>
                      <span className="text-[10px] text-zinc-400">Grubości płyt bez zmian</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <label>
                        <span className="text-[10px] text-zinc-400">Szer. S</span>
                        <NumericInput
                          min={150}
                          max={4000}
                          step={20}
                          value={grpW ?? groupBounds.width}
                          onChange={(val) => setGrpW(val)}
                          className="mt-0.5 w-full rounded border border-zinc-700 bg-zinc-950 px-1.5 py-1 text-center text-xs font-mono-num text-white focus:border-amber-500 focus:outline-none"
                        />
                      </label>
                      <label>
                        <span className="text-[10px] text-zinc-400">Wys. W</span>
                        <NumericInput
                          min={150}
                          max={3000}
                          step={20}
                          value={grpH ?? groupBounds.height}
                          onChange={(val) => setGrpH(val)}
                          className="mt-0.5 w-full rounded border border-zinc-700 bg-zinc-950 px-1.5 py-1 text-center text-xs font-mono-num text-white focus:border-amber-500 focus:outline-none"
                        />
                      </label>
                      <label>
                        <span className="text-[10px] text-zinc-400">Głęb. G</span>
                        <NumericInput
                          min={150}
                          max={1500}
                          step={10}
                          value={grpD ?? groupBounds.depth}
                          onChange={(val) => setGrpD(val)}
                          className="mt-0.5 w-full rounded border border-zinc-700 bg-zinc-950 px-1.5 py-1 text-center text-xs font-mono-num text-white focus:border-amber-500 focus:outline-none"
                        />
                      </label>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onSmartResizeGroup(
                          part.groupId!,
                          grpW ?? groupBounds.width,
                          grpH ?? groupBounds.height,
                          grpD ?? groupBounds.depth
                        );
                        setGrpW(null);
                        setGrpH(null);
                        setGrpD(null);
                      }}
                      className="w-full rounded-lg bg-amber-500 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 cursor-pointer"
                    >
                      Przeskaluj cały korpus i wkręty
                    </button>
                  </div>
                )}

                {/* Quick Batch Selection Helper */}
                <div className="pt-1 space-y-1.5">
                  <span className="text-[10px] text-zinc-500">Szybkie zaznaczenie do edycji grupowej</span>
                  <div className="flex flex-wrap gap-1.5">
                    {allDoorsCount >= 2 && (
                      <button
                        type="button"
                        onClick={() => {
                          setBatchMode(true);
                          onSelectPartIds(
                            allParts.filter((p) => p.kind === 'door').map((p) => p.id)
                          );
                        }}
                        className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 hover:border-amber-500/60 hover:text-amber-200 cursor-pointer"
                      >
                        Wszystkie fronty ({allDoorsCount})
                      </button>
                    )}
                    {part.groupId && sameGroupCount >= 2 && (
                      <button
                        type="button"
                        onClick={() => {
                          setBatchMode(true);
                          onSelectPartIds(
                            allParts.filter((p) => p.groupId === part.groupId).map((p) => p.id)
                          );
                        }}
                        className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 hover:border-amber-500/60 hover:text-amber-200 cursor-pointer"
                      >
                        Cała grupa ({sameGroupCount})
                      </button>
                    )}
                    {sameMaterialCount >= 2 && (
                      <button
                        type="button"
                        onClick={() => {
                          setBatchMode(true);
                          onSelectPartIds(
                            allParts
                              .filter((p) => p.materialId === part.materialId)
                              .map((p) => p.id)
                          );
                        }}
                        className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 hover:border-amber-500/60 hover:text-amber-200 cursor-pointer"
                      >
                        Ten sam materiał ({sameMaterialCount})
                      </button>
                    )}
                  </div>
                </div>

                {/* Stock Cutting Mode (Auto / 2D Sheet / 1D Linear Bar) */}
                <div className="space-y-1.5 border-t border-zinc-800/80 pt-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-zinc-300">Tryb rozkroju</span>
                    <span className="text-[10px] text-zinc-500">Arkusz 2D vs Sztanga 1D</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-zinc-900 p-1 border border-zinc-800">
                    {(
                      [
                        { id: 'auto', label: 'Auto' },
                        { id: 'sheet', label: 'Płyta 2D' },
                        { id: 'linear', label: 'Sztanga 1D' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          onUpdatePart(part.id, {
                            stockMode: m.id === 'auto' ? undefined : m.id,
                          })
                        }
                        className={`min-h-[28px] rounded-md text-[11px] font-medium cursor-pointer ${
                          (part.stockMode ?? 'auto') === m.id
                            ? 'bg-amber-500 text-zinc-950 font-semibold'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Linear Array Generator (Szyk liniowy: sztachety, krokwie, lamele, szczeble) */}
                {onLinearArray && (
                  <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-zinc-200">
                        Szyk liniowy (lamele, krokwie, słupki)
                      </span>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => setArrMode('gap')}
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium cursor-pointer ${
                            arrMode === 'gap' ? 'bg-sky-500 text-zinc-950 font-semibold' : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          Przerwa
                        </button>
                        <button
                          type="button"
                          onClick={() => setArrMode('span')}
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium cursor-pointer ${
                            arrMode === 'span' ? 'bg-sky-500 text-zinc-950 font-semibold' : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          Rozpiętość
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-5 gap-1">
                      {(['x', 'y', 'z'] as const).map((ax) => (
                        <button
                          key={ax}
                          type="button"
                          onClick={() => setArrAxis(ax)}
                          className={`min-h-[28px] rounded-md text-[11px] font-mono-num uppercase font-semibold cursor-pointer ${
                            arrAxis === ax ? 'bg-amber-500 text-zinc-950' : 'bg-zinc-950 text-zinc-400 border border-zinc-800'
                          }`}
                        >
                          {ax}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setArrDir(1)}
                        className={`min-h-[28px] rounded-md text-[11px] font-mono-num cursor-pointer ${
                          arrDir === 1 ? 'bg-zinc-700 text-white font-semibold' : 'bg-zinc-950 text-zinc-400 border border-zinc-800'
                        }`}
                      >
                        +
                      </button>
                      <button
                        type="button"
                        onClick={() => setArrDir(-1)}
                        className={`min-h-[28px] rounded-md text-[11px] font-mono-num cursor-pointer ${
                          arrDir === -1 ? 'bg-zinc-700 text-white font-semibold' : 'bg-zinc-950 text-zinc-400 border border-zinc-800'
                        }`}
                      >
                        −
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <label>
                        <span className="text-[10px] text-zinc-400">Łącznie szt.</span>
                        <NumericInput
                          min={2}
                          max={40}
                          step={1}
                          value={arrCount}
                          onChange={setArrCount}
                          className="mt-0.5 w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs font-mono-num text-white"
                        />
                      </label>
                      <label>
                        <span className="text-[10px] text-zinc-400">
                          {arrMode === 'gap' ? 'Przerwa [mm]' : 'Cały zakres [mm]'}
                        </span>
                        <NumericInput
                          min={0}
                          max={6000}
                          step={10}
                          value={arrValMm}
                          onChange={setArrValMm}
                          className="mt-0.5 w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs font-mono-num text-white"
                        />
                      </label>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={arrGroup}
                          onChange={(e) => setArrGroup(e.target.checked)}
                          className="h-3.5 w-3.5 accent-amber-500"
                        />
                        <span>Połącz w grupę</span>
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          onLinearArray({
                            axis: arrAxis,
                            count: arrCount,
                            mode: arrMode,
                            gapOrSpanMm: arrValMm,
                            direction: arrDir,
                            groupResult: arrGroup,
                          })
                        }
                        className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 cursor-pointer"
                      >
                        Powiel ({arrCount}×)
                      </button>
                    </div>
                  </div>
                )}

                {/* Automatic Wall Cladding / Slats Generator */}
                {onGenerateWallCladding && part.kind !== 'appliance' && (
                  <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5 space-y-2">
                    <div className="text-xs font-semibold text-zinc-200">
                      Obicie deskami / lamelami tej powierzchni
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={() => setCladOrient('horizontal')}
                        className={`min-h-[28px] rounded-md text-[11px] font-medium cursor-pointer ${
                          cladOrient === 'horizontal'
                            ? 'bg-sky-500 text-zinc-950 font-semibold'
                            : 'bg-zinc-950 text-zinc-400 border border-zinc-800'
                        }`}
                      >
                        Deski poziomo
                      </button>
                      <button
                        type="button"
                        onClick={() => setCladOrient('vertical')}
                        className={`min-h-[28px] rounded-md text-[11px] font-medium cursor-pointer ${
                          cladOrient === 'vertical'
                            ? 'bg-sky-500 text-zinc-950 font-semibold'
                            : 'bg-zinc-950 text-zinc-400 border border-zinc-800'
                        }`}
                      >
                        Lamele pionowo
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <label>
                        <span className="text-[10px] text-zinc-400">Szer. deski</span>
                        <NumericInput
                          min={20}
                          max={300}
                          step={10}
                          value={cladBoardW}
                          onChange={setCladBoardW}
                          className="mt-0.5 w-full rounded-md border border-zinc-800 bg-zinc-950 px-1.5 py-1 text-xs font-mono-num text-white"
                        />
                      </label>
                      <label>
                        <span className="text-[10px] text-zinc-400">Grub. [mm]</span>
                        <NumericInput
                          min={8}
                          max={40}
                          step={2}
                          value={cladThick}
                          onChange={setCladThick}
                          className="mt-0.5 w-full rounded-md border border-zinc-800 bg-zinc-950 px-1.5 py-1 text-xs font-mono-num text-white"
                        />
                      </label>
                      <label>
                        <span className="text-[10px] text-zinc-400">Szpara [mm]</span>
                        <NumericInput
                          min={0}
                          max={80}
                          step={1}
                          value={cladGap}
                          onChange={setCladGap}
                          className="mt-0.5 w-full rounded-md border border-zinc-800 bg-zinc-950 px-1.5 py-1 text-xs font-mono-num text-white"
                        />
                      </label>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={cladMat}
                        onChange={(e) => setCladMat(e.target.value as MaterialId)}
                        className="flex-1 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] text-white"
                      >
                        {MATERIAL_CATALOG.filter(
                          (m) =>
                            m.category === 'Budowa i ogród' ||
                            m.category === 'Płyty konstrukcyjne' ||
                            m.category === 'Płyty meblowe'
                        ).map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.shortName}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => setCladSide((s) => (s === 1 ? -1 : 1))}
                        className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-[10px] font-mono-num text-zinc-300 cursor-pointer"
                        title="Zmień stronę obicia"
                      >
                        Strona {cladSide > 0 ? '+' : '−'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onGenerateWallCladding(part.id, {
                            orientation: cladOrient,
                            boardWidthMm: cladBoardW,
                            thicknessMm: cladThick,
                            gapMm: cladGap,
                            materialId: cladMat,
                            side: cladSide,
                          })
                        }
                        className="rounded-lg bg-emerald-500 px-2.5 py-1 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 cursor-pointer"
                      >
                        Obij
                      </button>
                    </div>
                  </div>
                )}

                {/* Quick CAD Precision Actions: P2P Move + Trim to Roof Plane */}
                {(onStartP2PMove || onStartRoofTrimPick) && (
                  <div className="grid grid-cols-2 gap-1.5">
                    {onStartP2PMove && (
                      <button
                        type="button"
                        onClick={onStartP2PMove}
                        className="min-h-[34px] rounded-lg border border-sky-500/40 bg-sky-500/12 px-2 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/22 cursor-pointer"
                      >
                        Przesuń pkt→pkt
                      </button>
                    )}
                    {onStartRoofTrimPick && (
                      <button
                        type="button"
                        onClick={onStartRoofTrimPick}
                        className="min-h-[34px] rounded-lg border border-amber-500/40 bg-amber-500/12 px-2 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/22 cursor-pointer"
                      >
                        Przytnij do dachu
                      </button>
                    )}
                  </div>
                )}

                {/* Parametric Geometric Constraints (Mates) */}
                {onAddConstraints && onDeleteConstraint && allParts.length > 1 && (() => {
                  const otherParts = allParts.filter((p) => p.id !== part.id);
                  const resolvedAnchorId =
                    mateAnchorId && otherParts.some((p) => p.id === mateAnchorId)
                      ? mateAnchorId
                      : (otherParts[0]?.id ?? '');
                  const anchorPart = otherParts.find((p) => p.id === resolvedAnchorId) ?? null;
                  const partNameMap = new Map(allParts.map((p) => [p.id, p.name]));
                  const partConstraints = constraints.filter(
                    (c) => c.targetPartId === part.id || c.anchorPartId === part.id
                  );

                  return (
                    <div className="rounded-xl border border-white/[0.08] bg-zinc-900/70 p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-200">
                          <Link2 className="h-3.5 w-3.5 text-amber-400" />
                          <span>Więzy parametryczne (Mates)</span>
                        </span>
                        <div className="flex items-center gap-1.5">
                          {partConstraints.length > 0 && (
                            <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-mono-num font-semibold text-amber-300">
                              {partConstraints.length}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => setMatesModalOpen(true)}
                            className="rounded-md border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-200 hover:bg-sky-500/25 cursor-pointer"
                            title="Otwórz pełny edytor więzów parametrycznych (Styk, Rozpięcie, Przepisy 1-klik)"
                          >
                            Edytor PRO
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <select
                          aria-label="Element odniesienia dla więzu"
                          value={resolvedAnchorId}
                          onChange={(e) => setMateAnchorId(e.target.value)}
                          className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-[11px] text-zinc-200 focus:border-amber-500 focus:outline-none"
                        >
                          {otherParts.map((op) => (
                            <option key={op.id} value={op.id}>
                              Względem: {op.name}
                            </option>
                          ))}
                        </select>

                        {anchorPart && (
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                onAddConstraints([
                                  {
                                    id: `cstr_top_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                                    kind: 'rest_on_top',
                                    targetPartId: part.id,
                                    anchorPartId: anchorPart.id,
                                    offsetMm: 0,
                                    enabled: true,
                                  },
                                ])
                              }
                              className="min-h-[32px] rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-2 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/22 cursor-pointer"
                              title="Ten element zawsze leży na górnej powierzchni wybranego elementu"
                            >
                              Na wierzchu
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onAddConstraints(buildInsetEdgeConstraints(part, anchorPart))
                              }
                              className="min-h-[32px] rounded-lg border border-amber-500/35 bg-amber-500/12 px-2 text-[11px] font-medium text-amber-200 hover:bg-amber-500/22 cursor-pointer"
                              title="Zachowaj obecne odsunięcie krawędzi X i Z nawet przy zmianie rozmiaru blatu / ramy"
                            >
                              Odstęp krawędzi
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onAddConstraints([
                                  {
                                    id: `cstr_ax_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                                    kind: 'align_center',
                                    targetPartId: part.id,
                                    anchorPartId: anchorPart.id,
                                    axis: 'x',
                                    offsetMm: 0,
                                    enabled: true,
                                  },
                                ])
                              }
                              className="min-h-[30px] rounded-lg border border-white/[0.1] bg-white/[0.04] px-2 text-[11px] text-zinc-200 hover:bg-white/[0.1] cursor-pointer"
                            >
                              Wspólna oś X
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onAddConstraints([
                                  {
                                    id: `cstr_az_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                                    kind: 'align_center',
                                    targetPartId: part.id,
                                    anchorPartId: anchorPart.id,
                                    axis: 'z',
                                    offsetMm: 0,
                                    enabled: true,
                                  },
                                ])
                              }
                              className="min-h-[30px] rounded-lg border border-white/[0.1] bg-white/[0.04] px-2 text-[11px] text-zinc-200 hover:bg-white/[0.1] cursor-pointer"
                            >
                              Wspólna oś Z
                            </button>
                          </div>
                        )}
                      </div>

                      {partConstraints.length > 0 && (
                        <div className="space-y-1 pt-1 border-t border-white/[0.07]">
                          {partConstraints.map((c) => {
                            const isTarget = c.targetPartId === part.id;
                            const desc = isTarget
                              ? formatConstraintSummary(c, partNameMap)
                              : `Steruje: ${partNameMap.get(c.targetPartId) ?? 'Element'}`;
                            return (
                              <div
                                key={c.id}
                                className="flex items-center justify-between gap-1.5 rounded-lg bg-zinc-950/90 px-2 py-1 text-[10px]"
                              >
                                <span
                                  className={`truncate ${
                                    isTarget ? 'text-zinc-200' : 'text-sky-300'
                                  }`}
                                  title={desc}
                                >
                                  {desc}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onDeleteConstraint(c.id)}
                                  className="text-zinc-500 hover:text-red-400 p-0.5 cursor-pointer shrink-0"
                                  aria-label="Usuń więz"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {/* ===============================================================
              TAB 2: MATERIAŁ (Swatches, Finish, Texture Upload, Edge Banding, Door Hardware)
          =============================================================== */}
          {!showBatchView && activeTab === 'material' && (
            <div className="space-y-4">
              {/* Material Texture Swatches */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-zinc-200">Materiał i tekstura</h3>
                  <button
                    type="button"
                    onClick={() => onUpdatePart(part.id, { grainRotated: !part.grainRotated })}
                    className="text-[11px] font-medium text-amber-400 hover:text-amber-300 cursor-pointer"
                  >
                    Obróć usłojenie 90°
                  </button>
                </div>

                {part.groupId && sameGroupCount >= 2 && (
                  <label className="flex items-center justify-between gap-2 rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-1.5 text-[11px] text-sky-200 cursor-pointer select-none">
                    <span>Zmień materiał dla całej grupy ({sameGroupCount})</span>
                    <input
                      type="checkbox"
                      checked={applyMatToGroup}
                      onChange={(e) => setApplyMatToGroup(e.target.checked)}
                      className="h-4 w-4 accent-amber-500"
                    />
                  </label>
                )}

                <div className="flex items-center gap-1 overflow-x-auto cad-scroll pb-0.5">
                  {(
                    [
                      { id: 'all', label: 'Wszystkie' },
                      { id: 'Płyty meblowe', label: 'Meblowe' },
                      { id: 'Płyty konstrukcyjne', label: 'OSB/Sklejka' },
                      { id: 'Budowa i ogród', label: 'Kantówki' },
                      { id: 'Izolacja i dach', label: 'Izolacja' },
                      { id: 'Stal i szkło', label: 'Stal/Szkło' },
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setMatCategoryFilter(cat.id)}
                      className={`rounded-md px-2 py-1 text-[10px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        matCategoryFilter === cat.id
                          ? 'bg-amber-500 text-zinc-950 font-semibold'
                          : 'border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {filteredMaterialCatalog.map((mat) => {
                    const active = part.materialId === mat.id;
                    return (
                      <button
                        key={mat.id}
                        type="button"
                        onClick={() => {
                          if (applyMatToGroup && part.groupId) {
                            const groupIds = allParts
                              .filter((p) => p.groupId === part.groupId)
                              .map((p) => p.id);
                            onBatchUpdateParts(groupIds, { materialId: mat.id });
                          } else {
                            onUpdatePart(part.id, { materialId: mat.id });
                          }
                        }}
                        className={`flex items-center gap-2 rounded-lg border p-1.5 text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-amber-500 bg-amber-500/10 text-white'
                            : 'border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        <img
                          src={swatches[mat.id]}
                          alt={mat.name}
                          referrerPolicy="no-referrer"
                          className="h-7 w-7 rounded-md object-cover border border-white/10 shrink-0"
                        />
                        <span className="text-[11px] font-medium leading-tight truncate">
                          {mat.shortName}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Surface Finish */}
                <div className="space-y-1.5 pt-1">
                  <span className="text-[11px] text-zinc-400">Wykończenie lakiernicze (PBR)</span>
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-zinc-900 p-1 border border-zinc-800">
                    {(
                      [
                        { id: 'matte', label: 'Mat' },
                        { id: 'satin', label: 'Satyna' },
                        { id: 'gloss', label: 'Połysk' },
                      ] as { id: SurfaceFinish; label: string }[]
                    ).map((fin) => (
                      <button
                        key={fin.id}
                        type="button"
                        onClick={() => onUpdatePart(part.id, { surfaceFinish: fin.id })}
                        className={`rounded-md py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                          (part.surfaceFinish ?? 'matte') === fin.id
                            ? 'bg-amber-500 text-zinc-950 font-semibold'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {fin.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Upload custom texture */}
                <div className="flex items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => textureFileRef.current?.click()}
                    className="flex flex-1 min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-[11px] font-medium text-zinc-200 hover:border-amber-500/60 hover:text-amber-300 transition-colors cursor-pointer"
                  >
                    <ImagePlus className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                    <span className="truncate">Wgraj własne zdjęcie tekstury</span>
                  </button>
                  {customTextures[part.materialId] && (
                    <button
                      type="button"
                      onClick={() => onSetCustomTexture(part.materialId, null)}
                      className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white cursor-pointer shrink-0"
                      title="Przywróć domyślną teksturę"
                      aria-label="Przywróć domyślną teksturę"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <input
                    ref={textureFileRef}
                    type="file"
                    accept="image/*"
                    onChange={handleTextureUpload}
                    className="hidden"
                  />
                </div>
              </div>

              {/* Collapsible Edge Banding (Okleina ABS/PCV — niezależna grubość na krawędź) */}
              <div className="space-y-2.5 border-t border-zinc-800/80 pt-3">
                <button
                  type="button"
                  onClick={() => setEdgeExpanded((v) => !v)}
                  className="flex w-full items-center justify-between text-left cursor-pointer"
                >
                  <span className="text-xs font-semibold text-zinc-200">
                    Okleina krawędzi (ABS/PCV)
                  </span>
                  <span className="flex items-center gap-1 text-[10px] font-mono-num text-zinc-400">
                    {edgeSummaryBadge}
                    {edgeExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                  </span>
                </button>
                {edgeExpanded && (
                  <>
                    <div className="grid grid-cols-3 gap-1 rounded-lg bg-zinc-900 p-1 border border-zinc-800">
                      {(
                        [
                          { v: 0 as EdgeBandingThickness, label: 'Brak' },
                          { v: 0.8 as EdgeBandingThickness, label: 'Jednolita 0.8' },
                          { v: 2 as EdgeBandingThickness, label: 'Jednolita 2 mm' },
                        ] as const
                      ).map((opt) => {
                        const activeUniform =
                          opt.v === 0
                            ? distinctActiveEbThicknesses.length === 0
                            : distinctActiveEbThicknesses.length === 1 &&
                              distinctActiveEbThicknesses[0] === opt.v;
                        return (
                          <button
                            key={opt.v}
                            type="button"
                            onClick={() => setEdgeThickness(opt.v)}
                            className={`rounded-md py-1.5 text-[10px] font-medium transition-colors cursor-pointer ${
                              activeUniform
                                ? 'bg-amber-500 text-zinc-950 font-semibold'
                                : 'text-zinc-400 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="space-y-1.5">
                      {(
                        [
                          { side: 'top' as const, label: 'L1 Przód' },
                          { side: 'bottom' as const, label: 'L2 Tył' },
                          { side: 'left' as const, label: 'S1 Lewa' },
                          { side: 'right' as const, label: 'S2 Prawa' },
                        ] as const
                      ).map(({ side, label }) => {
                        const sideTh = edgeSideThicknesses[side];
                        return (
                          <div
                            key={side}
                            className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/60 px-2.5 py-1"
                          >
                            <span className="text-[10px] font-medium text-zinc-300">{label}</span>
                            <div className="grid grid-cols-3 gap-1">
                              {(
                                [
                                  { v: 0 as EdgeBandingThickness, text: '—' },
                                  { v: 0.8 as EdgeBandingThickness, text: '0.8' },
                                  { v: 2 as EdgeBandingThickness, text: '2 mm' },
                                ] as const
                              ).map((opt) => (
                                <button
                                  key={opt.v}
                                  type="button"
                                  onClick={() => setSingleEdgeThickness(side, opt.v)}
                                  className={`min-w-[38px] rounded border py-0.5 px-1 text-[10px] font-mono-num transition-colors cursor-pointer ${
                                    sideTh === opt.v
                                      ? opt.v === 2
                                        ? 'border-sky-400 bg-sky-500/20 text-sky-200 font-semibold'
                                        : opt.v === 0.8
                                          ? 'border-amber-500 bg-amber-500/20 text-amber-200 font-semibold'
                                          : 'border-zinc-600 bg-zinc-800 text-zinc-200 font-semibold'
                                      : 'border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-zinc-200'
                                  }`}
                                >
                                  {opt.text}
                                </button>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

            </div>
          )}

          {/* ===============================================================
              TAB 3: OBRÓBKI (CNC Machining, Cutouts, Mirror, Shelves)
          =============================================================== */}
          {!showBatchView && activeTab === 'machining' && (
            <div className="space-y-4">
              {/* Board Machining: Rounded Corners, Dado Groove, LED, System 32, Miter, Cutouts */}
              <div className="space-y-3">
                <h3 className="text-xs font-semibold text-zinc-200">
                  Obróbki płyty (wycięcia, nut, zaokrąglenia)
                </h3>

                <div className="grid grid-cols-2 gap-2">
                  <NumberStepper
                    label="Zaokrąglenie R"
                    value={part.cornerRadiusMm ?? 0}
                    step={5}
                    min={0}
                    max={200}
                    onChange={(r) =>
                      onUpdatePart(part.id, { cornerRadiusMm: r > 0 ? r : undefined })
                    }
                  />
                  <div className="flex flex-col justify-between">
                    <span className="text-[11px] text-zinc-400">Nut pod plecy HDF</span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdatePart(part.id, {
                          dadoGroove: part.dadoGroove?.enabled
                            ? undefined
                            : { enabled: true, edge: 'back', insetMm: 16, widthMm: 4, depthMm: 8 },
                        })
                      }
                      className={`h-9 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                        part.dadoGroove?.enabled
                          ? 'border-amber-500 bg-amber-500/15 text-amber-300 font-semibold'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
                      }`}
                    >
                      {part.dadoGroove?.enabled ? 'Nut 4×8 mm (Wł.)' : 'Brak nutu'}
                    </button>
                  </div>
                </div>

                {/* Recessed Aluminum LED Strip Groove */}
                <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-zinc-200">
                      Frez pod profil LED (10×8 mm)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdatePart(part.id, {
                          ledGroove: part.ledGroove?.enabled
                            ? undefined
                            : { enabled: true, edge: 'front', insetMm: 45, widthMm: 10, depthMm: 8 },
                        })
                      }
                      className={`rounded-md border px-2 py-1 text-[10px] font-semibold cursor-pointer ${
                        part.ledGroove?.enabled
                          ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                          : 'border-zinc-700 bg-zinc-900 text-zinc-400 hover:text-white'
                      }`}
                    >
                      {part.ledGroove?.enabled ? 'Włączony (3D + CNC)' : 'Włącz frez LED'}
                    </button>
                  </div>
                  {part.ledGroove?.enabled && (
                    <div className="grid grid-cols-3 gap-1.5">
                      <label>
                        <span className="text-[10px] text-zinc-500">Krawędź</span>
                        <select
                          value={part.ledGroove.edge}
                          onChange={(e) =>
                            onUpdatePart(part.id, {
                              ledGroove: {
                                ...part.ledGroove!,
                                edge: e.target.value as 'front' | 'back' | 'left' | 'right',
                              },
                            })
                          }
                          className="w-full rounded border border-zinc-800 bg-zinc-950 px-1.5 py-1 text-[11px] text-white"
                        >
                          <option value="front">Przód</option>
                          <option value="back">Tył</option>
                          <option value="left">Lewa</option>
                          <option value="right">Prawa</option>
                        </select>
                      </label>
                      <label>
                        <span className="text-[10px] text-zinc-500">Odsunięcie</span>
                        <NumericInput
                          min={15}
                          max={300}
                          step={5}
                          value={part.ledGroove.insetMm}
                          onChange={(val) =>
                            onUpdatePart(part.id, {
                              ledGroove: {
                                ...part.ledGroove!,
                                insetMm: val,
                              },
                            })
                          }
                          className="w-full rounded border border-zinc-800 bg-zinc-950 px-1.5 py-1 text-[11px] font-mono-num text-white focus:border-amber-500 focus:outline-none"
                        />
                      </label>
                      <label>
                        <span className="text-[10px] text-zinc-500">Szer. [mm]</span>
                        <NumericInput
                          min={8}
                          max={20}
                          step={2}
                          value={part.ledGroove.widthMm}
                          onChange={(val) =>
                            onUpdatePart(part.id, {
                              ledGroove: {
                                ...part.ledGroove!,
                                widthMm: val,
                              },
                            })
                          }
                          className="w-full rounded border border-zinc-800 bg-zinc-950 px-1.5 py-1 text-[11px] font-mono-num text-white focus:border-amber-500 focus:outline-none"
                        />
                      </label>
                    </div>
                  )}
                </div>

                {/* 45-degree Miter Edges */}
                <div className="space-y-1.5">
                  <span className="text-[11px] text-zinc-400">Zacinanie krawędzi 45° (gerung)</span>
                  <div className="grid grid-cols-4 gap-1">
                    {(
                      [
                        { k: 'left' as const, label: 'Lewa' },
                        { k: 'right' as const, label: 'Prawa' },
                        { k: 'top' as const, label: 'Góra' },
                        { k: 'bottom' as const, label: 'Dół' },
                      ] as const
                    ).map(({ k, label }) => {
                      const on = Boolean(part.miter45?.[k]);
                      return (
                        <button
                          key={k}
                          type="button"
                          onClick={() =>
                            onUpdatePart(part.id, {
                              miter45: { ...part.miter45, [k]: !on },
                            })
                          }
                          className={`rounded-md border py-1 text-[10px] font-medium cursor-pointer ${
                            on
                              ? 'border-amber-500 bg-amber-500/15 text-amber-300 font-semibold'
                              : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
                          }`}
                        >
                          {label} 45°
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Parametric Cutouts, Arches & Open-Edge Doorways */}
                <div className="space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-900/50 p-2.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium text-zinc-200">
                      Wycięcia i otwory łukowe ({part.cutouts?.length ?? 0})
                    </span>
                  </div>

                  {/* Shape selector: Arch, Rect, Oval, Circle */}
                  <div className="grid grid-cols-4 gap-1 rounded-lg bg-zinc-950 p-0.5 border border-zinc-800">
                    {(
                      [
                        { id: 'arch', label: 'Łuk' },
                        { id: 'rect', label: 'Prostokąt' },
                        { id: 'oval', label: 'Owal' },
                        { id: 'circle', label: 'Otwór Ø' },
                      ] as { id: PartCutout['shape']; label: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setNewCutShape(opt.id);
                          if (opt.id === 'arch') {
                            setNewCutOpenEdge('bottom');
                          } else {
                            setNewCutOpenEdge('none');
                          }
                        }}
                        className={`rounded-md py-1 text-[10px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                          newCutShape === opt.id
                            ? 'bg-amber-500 text-zinc-950 font-semibold'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {/* Arch curve style selector */}
                  {newCutShape === 'arch' && (
                    <div className="space-y-1.5">
                      <span className="text-[10px] text-zinc-400">Rodzaj łuku</span>
                      <div className="grid grid-cols-4 gap-1">
                        {(
                          [
                            { id: 'semicircle', label: 'Półokrągły' },
                            { id: 'segmental', label: 'Spłaszczony' },
                            { id: 'gothic', label: 'Ostrołuk' },
                            { id: 'elliptical', label: 'Eliptyczny' },
                          ] as { id: ArchCutoutStyle; label: string }[]
                        ).map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => {
                              setNewCutArchStyle(st.id);
                              const suggested =
                                st.id === 'semicircle'
                                  ? Math.round(newCutW / 2)
                                  : st.id === 'segmental'
                                    ? Math.round(newCutW * 0.24)
                                    : st.id === 'gothic'
                                      ? Math.round(newCutW * 0.58)
                                      : Math.round(newCutW * 0.34);
                              setNewCutArchRise(Math.min(newCutH, Math.max(20, suggested)));
                            }}
                            className={`rounded-md border py-1 text-[10px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                              newCutArchStyle === st.id
                                ? 'border-amber-400/70 bg-amber-500/20 text-amber-200 font-semibold'
                                : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white'
                            }`}
                          >
                            {st.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Edge attachment: open from bottom/top/left/right edge vs closed inside */}
                  <div className="space-y-1">
                    <span className="text-[10px] text-zinc-400">Położenie wycięcia</span>
                    <div className="grid grid-cols-5 gap-1">
                      {(
                        [
                          { id: 'bottom', label: 'Od dołu' },
                          { id: 'none', label: 'Środek' },
                          { id: 'top', label: 'Od góry' },
                          { id: 'left', label: 'Lewo' },
                          { id: 'right', label: 'Prawo' },
                        ] as { id: CutoutOpenEdge; label: string }[]
                      ).map((ed) => (
                        <button
                          key={ed.id}
                          type="button"
                          onClick={() => setNewCutOpenEdge(ed.id)}
                          className={`rounded-md border py-1 text-[10px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                            newCutOpenEdge === ed.id
                              ? 'border-sky-400/70 bg-sky-500/20 text-sky-200 font-semibold'
                              : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white'
                          }`}
                        >
                          {ed.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {newCutShape === 'circle' ? (
                    <div className="grid grid-cols-3 gap-1.5">
                      <label>
                        <span className="text-[10px] text-zinc-500">Średnica Ø</span>
                        <NumericInput
                          min={12}
                          max={2000}
                          step={5}
                          value={newCutDia}
                          onChange={(val) => setNewCutDia(val)}
                          className="w-full rounded border border-zinc-800 bg-zinc-950 px-1.5 py-1 text-[11px] font-mono-num text-white focus:border-amber-500 focus:outline-none"
                        />
                      </label>
                      <label>
                        <span className="text-[10px] text-zinc-500">Przes. X</span>
                        <NumericInput
                          step={10}
                          value={newCutX}
                          onChange={(val) => setNewCutX(val)}
                          className="w-full rounded border border-zinc-800 bg-zinc-950 px-1.5 py-1 text-[11px] font-mono-num text-white focus:border-amber-500 focus:outline-none"
                        />
                      </label>
                      <label>
                        <span className="text-[10px] text-zinc-500">Przes. Y</span>
                        <NumericInput
                          step={10}
                          value={newCutY}
                          onChange={(val) => setNewCutY(val)}
                          className="w-full rounded border border-zinc-800 bg-zinc-950 px-1.5 py-1 text-[11px] font-mono-num text-white focus:border-amber-500 focus:outline-none"
                        />
                      </label>
                    </div>
                  ) : (
                    <div className={`grid gap-1.5 ${newCutShape === 'arch' ? 'grid-cols-4' : 'grid-cols-4'}`}>
                      <label>
                        <span className="text-[10px] text-zinc-500">Szer.</span>
                        <NumericInput
                          min={20}
                          max={3000}
                          step={10}
                          value={newCutW}
                          onChange={(val) => {
                            setNewCutW(val);
                            if (newCutShape === 'arch' && newCutArchStyle === 'semicircle') {
                              setNewCutArchRise(Math.round(val / 2));
                            }
                          }}
                          className="w-full rounded border border-zinc-800 bg-zinc-950 px-1.5 py-1 text-[11px] font-mono-num text-white focus:border-amber-500 focus:outline-none"
                        />
                      </label>
                      <label>
                        <span className="text-[10px] text-zinc-500">Wys.</span>
                        <NumericInput
                          min={20}
                          max={3000}
                          step={10}
                          value={newCutH}
                          onChange={(val) => setNewCutH(val)}
                          className="w-full rounded border border-zinc-800 bg-zinc-950 px-1.5 py-1 text-[11px] font-mono-num text-white focus:border-amber-500 focus:outline-none"
                        />
                      </label>
                      {newCutShape === 'arch' ? (
                        <label>
                          <span className="text-[10px] text-zinc-500">Strzałka</span>
                          <NumericInput
                            min={15}
                            max={1500}
                            step={10}
                            value={newCutArchRise}
                            onChange={(val) => setNewCutArchRise(val)}
                            className="w-full rounded border border-zinc-800 bg-zinc-950 px-1.5 py-1 text-[11px] font-mono-num text-white focus:border-amber-500 focus:outline-none"
                          />
                        </label>
                      ) : (
                        <label>
                          <span className="text-[10px] text-zinc-500">Przes. Y</span>
                          <NumericInput
                            step={10}
                            value={newCutY}
                            onChange={(val) => setNewCutY(val)}
                            className="w-full rounded border border-zinc-800 bg-zinc-950 px-1.5 py-1 text-[11px] font-mono-num text-white focus:border-amber-500 focus:outline-none"
                          />
                        </label>
                      )}
                      <label>
                        <span className="text-[10px] text-zinc-500">
                          {newCutOpenEdge === 'left' || newCutOpenEdge === 'right' ? 'Przes. Y' : 'Przes. X'}
                        </span>
                        <NumericInput
                          step={10}
                          value={newCutOpenEdge === 'left' || newCutOpenEdge === 'right' ? newCutY : newCutX}
                          onChange={(val) =>
                            newCutOpenEdge === 'left' || newCutOpenEdge === 'right'
                              ? setNewCutY(val)
                              : setNewCutX(val)
                          }
                          className="w-full rounded border border-zinc-800 bg-zinc-950 px-1.5 py-1 text-[11px] font-mono-num text-white focus:border-amber-500 focus:outline-none"
                        />
                      </label>
                    </div>
                  )}

                  {/* Quick 1-click doghouse/portal arched entrance helper */}
                  {newCutShape === 'arch' && (
                    <button
                      type="button"
                      onClick={() => {
                        const dims = [part.width, part.height, part.depth].sort((a, b) => a - b);
                        const faceW = part.width <= part.height && part.width <= part.depth ? part.depth : part.width;
                        const faceH = part.height <= part.width && part.height <= part.depth ? part.depth : part.height;
                        const autoW = Math.max(80, Math.round((Math.max(dims[1], faceW) * 0.48) / 10) * 10);
                        const autoH = Math.max(100, Math.round((Math.max(dims[1], faceH) * 0.68) / 10) * 10);
                        const autoRise =
                          newCutArchStyle === 'semicircle'
                            ? Math.round(autoW / 2)
                            : newCutArchStyle === 'segmental'
                              ? Math.round(autoW * 0.24)
                              : newCutArchStyle === 'gothic'
                                ? Math.round(autoW * 0.58)
                                : Math.round(autoW * 0.34);
                        setNewCutW(autoW);
                        setNewCutH(autoH);
                        setNewCutArchRise(Math.min(autoH - 10, autoRise));
                        setNewCutOpenEdge('bottom');
                        setNewCutX(0);
                        setNewCutY(0);
                      }}
                      className="w-full rounded-lg border border-sky-500/35 bg-sky-500/10 py-1 text-[10px] font-semibold text-sky-200 hover:bg-sky-500/20 cursor-pointer"
                    >
                      Dobierz wymiary wejścia do tej płyty (środek, od dołu)
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const archNames: Record<ArchCutoutStyle, string> = {
                        semicircle: 'Łuk półokrągły',
                        segmental: 'Łuk spłaszczony',
                        gothic: 'Ostrołuk',
                        elliptical: 'Łuk eliptyczny',
                      };
                      const edgeLabels: Record<CutoutOpenEdge, string> = {
                        none: '',
                        bottom: ' (od dołu)',
                        top: ' (od góry)',
                        left: ' (lewo)',
                        right: ' (prawo)',
                      };
                      const nextCut: PartCutout = {
                        id: `cut_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                        shape: newCutShape,
                        xMm: newCutX,
                        yMm: newCutY,
                        widthMm: newCutShape === 'circle' ? newCutDia : Math.max(20, newCutW),
                        heightMm: newCutShape === 'circle' ? newCutDia : Math.max(20, newCutH),
                        diameterMm: newCutShape === 'circle' ? Math.max(12, newCutDia) : undefined,
                        archStyle: newCutShape === 'arch' ? newCutArchStyle : undefined,
                        archRiseMm: newCutShape === 'arch' ? Math.max(15, newCutArchRise) : undefined,
                        openEdge: newCutOpenEdge !== 'none' ? newCutOpenEdge : undefined,
                        label:
                          newCutShape === 'circle'
                            ? `Otwór Ø${newCutDia}${edgeLabels[newCutOpenEdge]}`
                            : newCutShape === 'arch'
                              ? `${archNames[newCutArchStyle]} ${newCutW}×${newCutH}${edgeLabels[newCutOpenEdge]}`
                              : newCutShape === 'oval'
                                ? `Owal ${newCutW}×${newCutH}${edgeLabels[newCutOpenEdge]}`
                                : `Wycięcie ${newCutW}×${newCutH}${edgeLabels[newCutOpenEdge]}`,
                      };
                      onUpdatePart(part.id, {
                        cutouts: [...(part.cutouts ?? []), nextCut],
                      });
                    }}
                    className="w-full rounded-lg border border-amber-500/40 bg-amber-500/15 py-1.5 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/25 cursor-pointer"
                  >
                    + Wytnij {newCutShape === 'arch' ? 'łuk' : newCutShape === 'oval' ? 'owal' : 'otwór'} w płycie 3D
                  </button>

                  {part.cutouts && part.cutouts.length > 0 && (
                    <div className="space-y-1 pt-1">
                      {part.cutouts.map((c) => {
                        const edgeTag =
                          c.openEdge && c.openEdge !== 'none'
                            ? c.openEdge === 'bottom'
                              ? 'od dołu'
                              : c.openEdge === 'top'
                                ? 'od góry'
                                : c.openEdge === 'left'
                                  ? 'lewo'
                                  : 'prawo'
                            : `${c.xMm}, ${c.yMm}`;
                        return (
                          <div
                            key={c.id}
                            className="flex items-center justify-between gap-2 rounded-md bg-zinc-950 px-2 py-1 text-[11px]"
                          >
                            <span className="font-mono-num text-zinc-300 truncate">
                              {c.label ||
                                (c.shape === 'circle'
                                  ? `Ø${c.diameterMm ?? c.widthMm} mm`
                                  : c.shape === 'arch'
                                    ? `Łuk ${c.widthMm}×${c.heightMm} mm`
                                    : `${c.widthMm}×${c.heightMm} mm`)}{' '}
                              <span className="text-zinc-500">({edgeTag})</span>
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdatePart(part.id, {
                                  cutouts: part.cutouts?.filter((x) => x.id !== c.id),
                                })
                              }
                              className="text-zinc-500 hover:text-red-400 p-0.5 cursor-pointer shrink-0"
                              aria-label="Usuń wycięcie"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {part.kind === 'countertop' && (onSyncApplianceCutouts || onMergeCountertops) && (
                    <div className="space-y-1.5 border-t border-zinc-800/80 pt-2">
                      {onSyncApplianceCutouts && (
                        <button
                          type="button"
                          onClick={onSyncApplianceCutouts}
                          className="w-full rounded-lg border border-sky-500/40 bg-sky-500/15 py-1.5 text-[11px] font-medium text-sky-300 hover:bg-sky-500/25 cursor-pointer"
                        >
                          Auto-wytnij otwory pod zlew / indukcję
                        </button>
                      )}
                      {onMergeCountertops && countertopCount >= 2 && (
                        <button
                          type="button"
                          onClick={onMergeCountertops}
                          className="w-full rounded-lg border border-emerald-500/40 bg-emerald-500/15 py-1.5 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                        >
                          Połącz sąsiednie blaty w 1 ciągły blat
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Branded Industrial Hardware Catalog PRO (Blum / Hettich / Simpson / Rothoblaas) */}
              {(() => {
                const activeCatalogHw = getCatalogHardwareBySku(part.catalogHardwareSku);
                const suggestedHw = getSuggestedHardwareForPart(part);
                return (
                  <div className="space-y-2 border-t border-zinc-800/80 pt-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-sky-200">
                        Katalog okuć PRO (Blum / Hettich / Simpson)
                      </h3>
                      {activeCatalogHw && (
                        <button
                          type="button"
                          onClick={() => onUpdatePart(part.id, { catalogHardwareSku: undefined })}
                          className="text-[10px] text-zinc-400 hover:text-red-300 cursor-pointer"
                        >
                          Wyczyść
                        </button>
                      )}
                    </div>
                    <select
                      aria-label="Katalog okuć przemysłowych SKU"
                      value={part.catalogHardwareSku ?? ''}
                      onChange={(e) =>
                        onUpdatePart(part.id, {
                          catalogHardwareSku: e.target.value || undefined,
                        })
                      }
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-[11px] text-zinc-100 focus:border-sky-500 focus:outline-none"
                    >
                      <option value="">— Brak przypisanego okucia katalogowego —</option>
                      {suggestedHw.length > 0 && (
                        <optgroup label="Polecane dla tego elementu">
                          {suggestedHw.map((item) => (
                            <option key={`sug_${item.sku}`} value={item.sku}>
                              {item.brand} {item.sku} — {item.name} ({item.pricePln} zł)
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <optgroup label="Pełny katalog (15 systemów)">
                        {PRO_HARDWARE_CATALOG.map((item) => (
                          <option key={item.sku} value={item.sku}>
                            {item.brand} {item.sku} — {item.name} ({item.pricePln} zł)
                          </option>
                        ))}
                      </optgroup>
                    </select>
                    {activeCatalogHw && (
                      <div className="rounded-xl border border-sky-500/30 bg-sky-950/20 p-2.5 space-y-1 text-[11px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white">
                            {activeCatalogHw.brand} · {activeCatalogHw.sku}
                          </span>
                          <span className="font-mono-num text-emerald-300 font-semibold">
                            {activeCatalogHw.pricePln} zł / {activeCatalogHw.unitLabel}
                          </span>
                        </div>
                        <div className="text-[10px] text-zinc-300">
                          {activeCatalogHw.clearanceRuleSummary}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[10px] font-mono-num text-sky-300">
                          {activeCatalogHw.loadRating && (
                            <span>Nośność: {activeCatalogHw.loadRating}</span>
                          )}
                          {activeCatalogHw.drillingPattern.length > 0 && (
                            <span>Wiercenia CNC: {activeCatalogHw.drillingPattern.length} otw. (auto)</span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Carpentry Timber Joinery Editor (3D CSG Half-Lap, Tenon, Mortise, Dovetail, Birdsmouth) */}
              <div className="space-y-2.5 border-t border-zinc-800/80 pt-3.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-amber-200">
                    Połączenia ciesielskie 3D CSG (czop / gniazdo / jaskółczy)
                  </h3>
                  {(part.joinery?.length ?? 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => onUpdatePart(part.id, { joinery: undefined })}
                      className="text-[10px] text-zinc-400 hover:text-red-300 cursor-pointer"
                    >
                      Wyczyść ({part.joinery?.length})
                    </button>
                  )}
                </div>

                {(part.joinery?.length ?? 0) > 0 && (
                  <div className="space-y-1">
                    {part.joinery!.map((j) => (
                      <div
                        key={j.id}
                        className="flex items-center justify-between rounded-lg border border-amber-500/30 bg-amber-950/20 px-2.5 py-1.5 text-[11px]"
                      >
                        <span className="text-zinc-200 font-mono-num">
                          {j.kind === 'half_lap'
                            ? 'Nakładka'
                            : j.kind === 'tenon'
                              ? 'Czop 3D'
                              : j.kind === 'mortise'
                                ? 'Gniazdo 3D'
                                : j.kind === 'dovetail_tenon'
                                  ? 'Czop jaskółczy'
                                  : j.kind === 'birdsmouth'
                                    ? 'Zacios krokwiowy'
                                    : 'Gniazdo jaskółcze'}{' '}
                          ({j.end === 'start' ? 'pocz.' : 'koniec'} · {j.lengthMm}×{j.depthMm} mm)
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdatePart(part.id, {
                              joinery: (part.joinery ?? []).filter((x) => x.id !== j.id),
                            })
                          }
                          className="text-zinc-400 hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5 space-y-2">
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        { id: 'half_lap', label: 'Nakładka' },
                        { id: 'tenon', label: 'Czop 3D' },
                        { id: 'mortise', label: 'Gniazdo 3D' },
                        { id: 'dovetail_notch', label: 'Gniazdo jaskółcze' },
                        { id: 'dovetail_tenon', label: 'Czop jaskółczy' },
                        { id: 'birdsmouth', label: 'Zacios krokwiowy' },
                      ] as Array<{ id: CarpentryJoineryKind; label: string }>
                    ).map((jk) => (
                      <button
                        key={jk.id}
                        type="button"
                        onClick={() => setNewJoinKind(jk.id)}
                        className={`min-h-[28px] rounded-md text-[11px] font-medium cursor-pointer ${
                          newJoinKind === jk.id
                            ? 'bg-amber-500 text-zinc-950 font-semibold'
                            : 'bg-zinc-950 text-zinc-400 border border-zinc-800'
                        }`}
                      >
                        {jk.label}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <label>
                      <span className="text-[10px] text-zinc-400">Koniec</span>
                      <select
                        value={newJoinEnd}
                        onChange={(e) => setNewJoinEnd(e.target.value as 'start' | 'end')}
                        className="mt-0.5 w-full rounded-md border border-zinc-800 bg-zinc-950 px-1.5 py-1 text-[11px] text-white"
                      >
                        <option value="start">Początek</option>
                        <option value="end">Koniec</option>
                      </select>
                    </label>
                    <label>
                      <span className="text-[10px] text-zinc-400">Dł. [mm]</span>
                      <NumericInput
                        min={15}
                        max={250}
                        step={5}
                        value={newJoinLen}
                        onChange={setNewJoinLen}
                        className="mt-0.5 w-full rounded-md border border-zinc-800 bg-zinc-950 px-1.5 py-1 text-xs font-mono-num text-white"
                      />
                    </label>
                    <label>
                      <span className="text-[10px] text-zinc-400">Głęb. [mm]</span>
                      <NumericInput
                        min={5}
                        max={120}
                        step={2}
                        value={newJoinDepth}
                        onChange={setNewJoinDepth}
                        className="mt-0.5 w-full rounded-md border border-zinc-800 bg-zinc-950 px-1.5 py-1 text-xs font-mono-num text-white"
                      />
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const op: CarpentryJoineryOp = {
                        id: `jn_${Date.now().toString(36)}`,
                        kind: newJoinKind,
                        end: newJoinEnd,
                        face: 'front',
                        lengthMm: newJoinLen,
                        depthMm: newJoinDepth,
                      };
                      onUpdatePart(part.id, {
                        joinery: [...(part.joinery ?? []), op],
                      });
                    }}
                    className="w-full min-h-[32px] rounded-lg border border-amber-500/50 bg-amber-500/15 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 cursor-pointer"
                  >
                    + Dodaj obróbkę ciesielską 3D
                  </button>
                </div>
              </div>

              {/* Mirror & Even Shelves */}
              <div className="space-y-3 border-t border-zinc-800/80 pt-3.5">
                <h3 className="text-xs font-semibold text-zinc-200">Narzędzia stolarskie</h3>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onMirrorPart(part.id, false)}
                    className="flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2 text-[11px] font-medium text-zinc-200 hover:border-amber-500/50 hover:text-amber-300 cursor-pointer"
                  >
                    <FlipHorizontal2 className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                    <span>Odbij lustrzanie</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onMirrorPart(part.id, true)}
                    className="flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2 text-[11px] font-medium text-zinc-200 hover:border-amber-500/50 hover:text-amber-300 cursor-pointer"
                  >
                    <Copy className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                    <span>Duplikuj lustro</span>
                  </button>
                </div>

                <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5 space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300">
                    <Layers className="h-3.5 w-3.5 text-amber-400" />
                    <span>Rozłóż półki równo w pionie</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <label className="flex-1">
                      <span className="text-[10px] text-zinc-500">Nowych półek</span>
                      <NumericInput
                        min={1}
                        max={8}
                        step={1}
                        value={shelfCopies}
                        onChange={(val) => setShelfCopies(val)}
                        className="mt-0.5 w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-center text-xs font-mono-num text-white focus:border-amber-500 focus:outline-none"
                      />
                    </label>
                    <label className="flex-1">
                      <span className="text-[10px] text-zinc-500">Zakres (mm)</span>
                      <NumericInput
                        min={150}
                        max={2800}
                        step={50}
                        value={shelfSpanMm}
                        onChange={(val) => setShelfSpanMm(val)}
                        className="mt-0.5 w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-center text-xs font-mono-num text-white focus:border-amber-500 focus:outline-none"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => onDistributeShelves(part.id, shelfCopies, shelfSpanMm)}
                      className="mt-3.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 cursor-pointer shrink-0"
                    >
                      Rozłóż
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ===============================================================
              TAB 4: OKUCIA (Hinges, Handles, Drawer Slides, System 32, Fasteners)
          =============================================================== */}
          {!showBatchView && activeTab === 'hardware' && (
            <div className="space-y-4">
              {/* Front Hardware: Handle, Hinges Ø35, Drawer Slides */}
              {part.kind === 'door' ? (
                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-zinc-200">
                    Front: uchwyt, zawiasy i prowadnice
                  </h3>
                  <div className="grid grid-cols-4 gap-1 rounded-lg bg-zinc-900 p-1 border border-zinc-800">
                    {(
                      [
                        { id: 'left', label: 'Lewy' },
                        { id: 'right', label: 'Prawy' },
                        { id: 'top', label: 'Góra' },
                        { id: 'none', label: 'Brak' },
                      ] as { id: HandleSide; label: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdatePart(part.id, { handleSide: opt.id })}
                        className={`rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          (part.handleSide ?? 'right') === opt.id
                            ? 'bg-amber-500 text-zinc-950 font-semibold'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="text-[11px] text-zinc-400">Zawiasy puszkowe Ø35</span>
                      <select
                        value={part.hingeSide ?? 'none'}
                        onChange={(e) => {
                          const hs = e.target.value as HandleSide;
                          onUpdatePart(part.id, {
                            hingeSide: hs,
                            hingeCount: hs === 'none' ? undefined : part.hingeCount ?? 2,
                          });
                        }}
                        className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-xs text-white focus:border-amber-500 focus:outline-none"
                      >
                        <option value="none">Brak (szuflada/stały)</option>
                        <option value="left">Lewa krawędź</option>
                        <option value="right">Prawa krawędź</option>
                        <option value="top">Góra (klapa)</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[11px] text-zinc-400">Prowadnice szuflady</span>
                      <select
                        value={part.drawerSlideType ?? 'none'}
                        onChange={(e) =>
                          onUpdatePart(part.id, {
                            drawerSlideType: e.target.value as DrawerSlideType,
                          })
                        }
                        className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-xs text-white focus:border-amber-500 focus:outline-none"
                      >
                        <option value="none">Brak</option>
                        <option value="ball_26mm">Kulkowe (−26 mm)</option>
                        <option value="undermount_blum">Dolny montaż Blum/GTV</option>
                        <option value="tandembox_metabox">Tandembox / Metabox (metalowe)</option>
                      </select>
                    </label>
                  </div>

                  <div className="space-y-1">
                    <span className="text-[11px] text-zinc-400">System otwierania frontu</span>
                    <div className="grid grid-cols-4 gap-1 rounded-lg bg-zinc-900 p-1 border border-zinc-800">
                      {(
                        [
                          { id: 'bar', label: 'Reling' },
                          { id: 'tip_on', label: 'Tip-On' },
                          { id: 'gola_j', label: 'Gola J' },
                          { id: 'chamfer_45', label: 'Ukos 45°' },
                        ] as { id: HandleStyle; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdatePart(part.id, { handleStyle: opt.id })}
                          className={`rounded-md py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                            (part.handleStyle ?? 'bar') === opt.id
                              ? 'bg-amber-500 text-zinc-950 font-semibold'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {partFlapRec && (
                    <div className="rounded-lg border border-violet-500/35 bg-violet-950/25 px-2.5 py-2 text-[11px] space-y-0.5">
                      <div className="flex items-center justify-between font-semibold text-violet-200">
                        <span>Dobór podnośnika klapy</span>
                        <span className="font-mono-num">LF {partFlapRec.powerFactorLF}</span>
                      </div>
                      <div className="text-[10px] text-zinc-300">
                        {partFlapRec.recommendedLift} ({partFlapRec.weightKg} kg)
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/50 px-3 py-2.5 text-[11px] text-zinc-400">
                  Okucia frontowe (zawiasy Ø35, uchwyty, prowadnice) dostępne są dla elementów typu{' '}
                  <span className="text-zinc-200 font-medium">Front / Drzwi</span>.
                </div>
              )}

              {/* System 32 Shelf-Pin Drilling Rows */}
              {part.kind === 'panel' && part.height >= 400 && part.width <= 45 && (
                <label className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 py-2 cursor-pointer">
                  <div>
                    <div className="text-[11px] font-medium text-zinc-200">
                      System 32 (rzędy otworów Ø5 co 32 mm)
                    </div>
                    <div className="text-[10px] text-zinc-500">
                      Automatyczna mapa nawiertów pod podpórki półek (37 mm od krawędzi)
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(part.system32ShelfHoles)}
                    onChange={(e) =>
                      onUpdatePart(part.id, { system32ShelfHoles: e.target.checked })
                    }
                    className="h-4 w-4 accent-amber-500 shrink-0"
                  />
                </label>
              )}

              {/* Attached Fasteners with Physical Audit */}
              <div className="space-y-2 border-t border-zinc-800/80 pt-3.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-zinc-200">
                    Wkręty i łączniki w elemencie ({partFasteners.length})
                  </h3>
                  {partFasteners.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onClearPartFasteners(part.id)}
                      className="text-[11px] text-red-400 hover:text-red-300 cursor-pointer"
                    >
                      Usuń wszystkie
                    </button>
                  )}
                </div>
                {partFasteners.length === 0 ? (
                  <p className="text-[11px] text-zinc-500">
                    Wybierz narzędzie „Wkręty” na dolnym pasku i kliknij płytę w 3D, aby dodać konfirmaty, mimośrody lub wkręty ciesielskie.
                  </p>
                ) : (
                  <div className="space-y-1 max-h-56 overflow-y-auto cad-scroll">
                    {partFasteners.map((f, idx) => {
                      const audit = fastenerAuditMap.get(f.id);
                      const statusBadge =
                        audit?.status === 'ok' ? (
                          <span
                            title={audit.reason}
                            className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300 shrink-0"
                          >
                            OK
                          </span>
                        ) : audit?.status === 'through' ? (
                          <span
                            title={audit.reason}
                            className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-red-300 shrink-0"
                          >
                            Przelot!
                          </span>
                        ) : audit?.status === 'air' ? (
                          <span
                            title={audit.reason}
                            className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 shrink-0"
                          >
                            W powietrzu
                          </span>
                        ) : null;
                      return (
                        <div
                          key={f.id}
                          className="flex items-center justify-between gap-1.5 rounded-lg bg-zinc-900/90 px-2.5 py-1.5 text-[11px]"
                        >
                          <span className="text-zinc-300 truncate">
                            #{idx + 1} · {SCREW_MAP[f.type].shortName}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            {statusBadge}
                            <button
                              type="button"
                              onClick={() => onDeleteFastener(f.id)}
                              className="text-zinc-500 hover:text-red-400 p-1 cursor-pointer"
                              aria-label="Usuń wkręt"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center gap-2 border-t border-zinc-800 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={() => onDuplicatePart(part.id)}
            className="flex flex-1 min-h-[44px] sm:min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 text-xs font-medium text-zinc-100 hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>{isMultiSelected ? `Duplikuj (${selectedParts.length})` : 'Duplikuj'}</span>
          </button>
          <button
            type="button"
            onClick={() => onDeletePart(part.id)}
            className="flex min-h-[44px] sm:min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-red-600/20 px-4 text-xs font-medium text-red-300 hover:bg-red-600/35 transition-colors cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{isMultiSelected ? `Usuń (${selectedParts.length})` : 'Usuń'}</span>
          </button>
        </div>
        </>
        )}
      </aside>
      {onAddConstraints && onDeleteConstraint && matesModalOpen && (
        <Suspense fallback={null}>
          <ParametricMatesModal
            open={matesModalOpen}
            parts={allParts}
            constraints={constraints}
            initialTargetPartId={part?.id ?? null}
            onAddConstraints={onAddConstraints}
            onUpdateConstraint={onUpdateConstraint}
            onDeleteConstraint={onDeleteConstraint}
            onClose={() => setMatesModalOpen(false)}
          />
        </Suspense>
      )}
    </>
  );
});
InspectorDrawer.displayName = 'InspectorDrawer';
