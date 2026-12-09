import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  AlertTriangle,
  Box,
  Camera,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Crosshair,
  FlipHorizontal2,
  Focus,
  Hammer,
  Home,
  LayoutPanelTop,
  PenTool,
  Plus,
  RefreshCw,
  RotateCw,
  Save,
  Scissors,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Undo2,
  X,
} from 'lucide-react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  auth,
  ensureFirestoreNetworkEnabled,
  googleProvider,
  isFirestoreOfflineError,
} from './firebase';
import {
  deleteCloudProject,
  deleteCloudTemplate,
  ensureWorkspaceProfile,
  fetchCloudSettings,
  fetchCloudTemplates,
  sanitizeFirestoreId,
  saveCloudProject,
  saveCloudTemplate,
  saveCloudWorkspaceSettings,
  seedStarterTemplatesToCloud,
  subscribeCloudProjects,
} from './engine/cloudSync';
import {
  AlignMode,
  ArchCutoutStyle,
  CameraPreset,
  CncToolDefinition,
  DEFAULT_ROOM_CONFIG,
  EditorTool,
  Fastener,
  FitTargetMode,
  FitTargetScope,
  FurniturePart,
  FurnitureProject,
  getMaterialMeta,
  MaterialId,
  MaterialsCatalogConfig,
  MeasureSegment,
  ParametricCabinetConfig,
  PartConstraint,
  QuoteSettings,
  Region3DPlacement,
  Region3DSelection,
  Region3DShapeMode,
  SceneBackdropTheme,
  SCREW_MAP,
  ScrewType,
  SectionPlaneState,
  SNOW_ZONE_LOAD_KN_M2,
  type SnowLoadZone,
  StandaloneRoofConfig,
  StudioLighting,
  syncCatalogMaterials,
  TimberStructureConfig,
} from './types/furniture';
import {
  buildAssemblyPlan,
  type AssemblyGranularity,
} from './engine/assembly';
import {
  FURNITURE_TEMPLATES,
  type FurnitureTemplateMeta,
} from './data/templates';
import {
  autoDetectJointFasteners,
  getProjectDimensionsMm,
} from './engine/geometry';
import {
  alignSelectedParts,
  analyzeCountertopCutouts,
  analyzeDoorSwingCollisions,
  analyzeDrawerPulloutCollisions,
  analyzeFasteners,
  analyzeShelfDeflection,
  analyzeTimberMemberDeflection,
  applyCarpentryJoinery,
  auditRoomClearances,
  bindFastenerToJoint,
  buildArchBeamBetweenPosts,
  buildCornerBracketForPair,
  buildRegion3DFromCorners,
  buildRegion3DFromPolygon,
  type CavityAlternative,
  computeJointZones,
  computePairGapSummary,
  computePartClearances,
  createEvenShelfArray,
  createPartForRegion3D,
  detectInnerCavityOfParts,
  detectWallArchOpeningForBoard,
  distributeSelectedParts,
  fitExistingPartToRegion3D,
  fitPartToAdjacentSurface,
  fitPartToSurroundingSpace,
  fitPartToTarget,
  getPartWorldBox,
  groupSelectedParts,
  joinSelectedParts,
  linkPartsAsComponent,
  mergeCountertopsForRow,
  mergePlinthsForRow,
  mirrorPartX,
  propagateComponentEdit,
  resolveDuplicatedGroupIdMap,
  mirrorPartsGroup,
  punchCutoutFromRegion3D,
  syncApplianceCutoutsOnCountertops,
  syncFastenersWithParts,
  ungroupSelectedParts,
  unlinkPartFromComponent,
  type CarpentryJoinMode,
  type CarpentryJoineryActionMode,
  type ClearanceGuide,
  type FitSpaceAxisMode,
} from './engine/carpentry';
import {
  createLinearArrayOfParts,
  generateWallCladding,
  rebuildStandaloneRoofInPlace,
  rebuildTimberStructureInPlace,
  refitStandaloneRoofToWalls,
  trimPartsToRoofPlane,
} from './engine/timber';
import type { Export3DFormat } from './engine/export3D';
import {
  applyGlobalCabinetParams,
  buildParametricCabinet,
  computeSmartCabinetPlacement,
  getGroupBoundingSizeMm,
  hashGroupId,
  mirrorCabinetConfig,
  normalizeYawDeg,
  rebuildParametricCabinetInPlace,
  smartResizeGroup,
} from './engine/parametric';
import {
  compressTextureDataUrl,
  decodeShareProjectFromHash,
  loadMaterialsConfig,
  loadProjectStore,
  loadQuoteSettings,
  loadSavedCustomTextures,
  persistCustomTexture,
  saveMaterialsConfig,
  saveProjectStore,
  saveQuoteSettings,
  type ProjectStoreState,
  type SharedClientPayload,
} from './engine/storage';
import { Viewport3D, Viewport3DHandle } from './components/Viewport3D';
import {
  BottomDock,
  type SelectionScope,
  type UiMode,
} from './components/BottomDock';
import {
  PrecisionNudgePad,
  type QuickOrientationPreset,
  type SnapNeighborDir,
} from './components/PrecisionNudgePad';
import { InspectorDrawer } from './components/InspectorDrawer';
import type { GlobalCabinetParamsPatch } from './components/CabinetInspectorContent';
import type { LeftDrawerMode } from './components/PartsTemplatesDrawer';
import { ContextMenu, type ContextMenuTarget } from './components/ContextMenu';
import { ViewCube } from './components/ViewCube';
import { PWAInstallButton, PWAStatusOverlays } from './components/PWAControls';
import type { CloudSyncStatus } from './components/CloudAccountModal';
import type { DiagnosticCategory } from './components/DiagnosticsModal';
import {
  type StructuralAuditIssue,
  type StructureProfile,
} from './engine/autoConstructor';
import {
  Region3DActionPanel,
  type Region3DPhase,
} from './components/Region3DActionPanel';
import type { SpacingLayoutConfig } from './components/SpacingLayoutModal';
import { ToastBanner } from './components/ToastBanner';
import { useEditorStore } from './store/useEditorStore';

// Code-split heavy modals, drawers & overlays so initial JS parse stays lean and fast
const AddPartDrawer = lazy(() =>
  import('./components/AddPartDrawer').then((m) => ({ default: m.AddPartDrawer }))
);
const CabinetBuilderModal = lazy(() =>
  import('./components/CabinetBuilderModal').then((m) => ({ default: m.CabinetBuilderModal }))
);
const MaterialsManagerModal = lazy(() =>
  import('./components/MaterialsManagerModal').then((m) => ({ default: m.MaterialsManagerModal }))
);
const PartsTemplatesDrawer = lazy(() =>
  import('./components/PartsTemplatesDrawer').then((m) => ({ default: m.PartsTemplatesDrawer }))
);
const CommandPaletteModal = lazy(() =>
  import('./components/CommandPaletteModal').then((m) => ({ default: m.CommandPaletteModal }))
);
const CutListModal = lazy(() =>
  import('./components/CutListModal').then((m) => ({ default: m.CutListModal }))
);
const ShapeSketchModal = lazy(() =>
  import('./components/ShapeSketchModal').then((m) => ({ default: m.ShapeSketchModal }))
);
const RoomSettingsModal = lazy(() =>
  import('./components/RoomSettingsModal').then((m) => ({ default: m.RoomSettingsModal }))
);
const Room3DInspectorPanel = lazy(() =>
  import('./components/Room3DInspectorPanel').then((m) => ({ default: m.Room3DInspectorPanel }))
);
const StartWorkspaceModal = lazy(() =>
  import('./components/StartWorkspaceModal').then((m) => ({ default: m.StartWorkspaceModal }))
);
const ShortcutsHelpModal = lazy(() =>
  import('./components/ShortcutsHelpModal').then((m) => ({ default: m.ShortcutsHelpModal }))
);
const CloudAccountModal = lazy(() =>
  import('./components/CloudAccountModal').then((m) => ({ default: m.CloudAccountModal }))
);
const Plan2DOverlay = lazy(() =>
  import('./components/Plan2DOverlay').then((m) => ({ default: m.Plan2DOverlay }))
);
const TimberStructureModal = lazy(() =>
  import('./components/TimberStructureModal').then((m) => ({ default: m.TimberStructureModal }))
);
const DiagnosticsModal = lazy(() =>
  import('./components/DiagnosticsModal').then((m) => ({ default: m.DiagnosticsModal }))
);
const ClientShareViewer = lazy(() =>
  import('./components/ClientShareViewer').then((m) => ({ default: m.ClientShareViewer }))
);
const SaveProjectModal = lazy(() =>
  import('./components/SaveProjectModal').then((m) => ({ default: m.SaveProjectModal }))
);
const SpacingLayoutModal = lazy(() =>
  import('./components/SpacingLayoutModal').then((m) => ({ default: m.SpacingLayoutModal }))
);
import {
  CadVcbOverlay,
  parseVcbInput,
  type VcbLastAction,
} from './components/CadVcbOverlay';
import {
  applyProjectDelta,
  computeProjectDelta,
  describeProjectDelta,
  type ProjectDeltaEntry,
} from './engine/historyDelta';
import {
  pruneOrphanConstraints,
  solvePartConstraints,
} from './engine/constraints';
import { useCadWorkerAnalysis } from './hooks/useCadWorker';
import { usePWAUpdate } from './hooks/usePWAUpdate';

const SNAP_STEPS = [10, 5, 25, 0];

function pruneOrphanedParametricConfigs(
  parts: FurniturePart[],
  cabinetConfigs?: Record<string, ParametricCabinetConfig>,
  timberConfigs?: Record<string, TimberStructureConfig>,
  roofConfigs?: Record<string, StandaloneRoofConfig>
): {
  cabinetConfigs?: Record<string, ParametricCabinetConfig>;
  timberConfigs?: Record<string, TimberStructureConfig>;
  roofConfigs?: Record<string, StandaloneRoofConfig>;
} {
  const activeGroups = new Set<string>();
  for (const p of parts) {
    if (p.groupId) activeGroups.add(p.groupId);
  }
  const pruneMap = <T,>(map?: Record<string, T>): Record<string, T> | undefined => {
    if (!map) return undefined;
    const next: Record<string, T> = {};
    let count = 0;
    for (const [gid, cfg] of Object.entries(map)) {
      if (activeGroups.has(gid)) {
        next[gid] = cfg;
        count++;
      }
    }
    return count > 0 ? next : undefined;
  };
  return {
    cabinetConfigs: pruneMap(cabinetConfigs),
    timberConfigs: pruneMap(timberConfigs),
    roofConfigs: pruneMap(roofConfigs),
  };
}
const LIGHTING_ORDER: StudioLighting[] = ['daylight', 'studio', 'warm', 'photoreal'];
const THEME_ORDER: SceneBackdropTheme[] = ['studio_light', 'workshop_dark', 'blueprint_sketch'];
const SKIP_START_MODAL_KEY = 'stolarz3d_skip_start_modal';
const UI_MODE_STORAGE_KEY = 'stolarz3d_ui_mode';

function createDefaultProject(): FurnitureProject {
  return {
    id: 'proj_initial',
    name: 'Nowy projekt',
    parts: [],
    fasteners: [],
    updatedAt: Date.now(),
  };
}

export default function App() {
  const viewportRef = useRef<Viewport3DHandle | null>(null);
  const pwa = usePWAUpdate();

  const [projectStore, setProjectStore] = useState<ProjectStoreState>(() => {
    const loaded = loadProjectStore(createDefaultProject);
    let showStart = true;
    try {
      showStart = window.localStorage.getItem(SKIP_START_MODAL_KEY) !== '1';
    } catch {
      showStart = true;
    }
    if (!showStart) return loaded;

    // Keep the 3D canvas completely clean behind the startup modal until the user picks an action
    const existingBlank = loaded.projects.find(
      (p) => p.parts.length === 0 && !p.room?.enabled
    );
    if (existingBlank) {
      return { ...loaded, activeProjectId: existingBlank.id };
    }
    const freshBlank: FurnitureProject = {
      id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: 'Nowy projekt',
      parts: [],
      fasteners: [],
      updatedAt: Date.now(),
    };
    return {
      activeProjectId: freshBlank.id,
      projects: [freshBlank, ...loaded.projects],
    };
  });
  const [historyPast, setHistoryPast] = useState<ProjectDeltaEntry[]>([]);
  const [historyFuture, setHistoryFuture] = useState<ProjectDeltaEntry[]>([]);
  const [vcbBuffer, setVcbBuffer] = useState<string>('');
  const [vcbLastAction, setVcbLastAction] = useState<VcbLastAction | null>(null);

  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [selectedPartIds, setSelectedPartIds] = useState<string[]>([]);
  const [selectedFastenerId, setSelectedFastenerId] = useState<string | null>(null);

  const [tool, setTool] = useState<EditorTool>('move');
  const [activeScrewType, setActiveScrewType] = useState<ScrewType>('wood_4x45');
  const [screwJointsOnly, setScrewJointsOnly] = useState<boolean>(true);
  const [snapIdx, setSnapIdx] = useState<number>(0);
  const [magneticSnap, setMagneticSnap] = useState<boolean>(true);
  const [showDimensions, setShowDimensions] = useState<boolean>(true);
  const [xrayMode, setXrayMode] = useState<boolean>(false);
  const [showFasteners, setShowFasteners] = useState<boolean>(true);
  const [ledUnderCabinet, setLedUnderCabinet] = useState<boolean>(false);
  const [measurements, setMeasurements] = useState<MeasureSegment[]>([]);
  const [quoteSettings, setQuoteSettings] = useState<QuoteSettings>(() => loadQuoteSettings());
  const [materialsConfig, setMaterialsConfig] = useState<MaterialsCatalogConfig>(() => {
    const cfg = loadMaterialsConfig();
    syncCatalogMaterials(cfg);
    return cfg;
  });
  const [materialsVersion, setMaterialsVersion] = useState<number>(0);
  const [explodedAmount, setExplodedAmount] = useState<number>(0);
  const [openAmount, setOpenAmount] = useState<number>(0);
  const [assemblyStep, setAssemblyStep] = useState<number>(0);
  const [assemblyGranularity, setAssemblyGranularity] =
    useState<AssemblyGranularity>('grouped');
  const [lighting, setLighting] = useState<StudioLighting>('daylight');
  const [customTextures, setCustomTextures] = useState<Partial<Record<MaterialId, string>>>({});

  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(false);
  const [addPartOpen, setAddPartOpen] = useState<boolean>(false);
  const [cabinetBuilderOpen, setCabinetBuilderOpen] = useState<boolean>(false);
  const [editingCabinetGroupId, setEditingCabinetGroupId] = useState<string | null>(null);
  const [materialsModalOpen, setMaterialsModalOpen] = useState<boolean>(false);
  const [roomModalOpen, setRoomModalOpen] = useState<boolean>(false);
  const [roomEditMode, setRoomEditMode] = useState<boolean>(false);
  const [selectedRoomWallIndex, setSelectedRoomWallIndex] = useState<number | null>(null);
  const [selectedRoomSlopeWallIndex, setSelectedRoomSlopeWallIndex] = useState<number | null>(null);
  const [selectedLegacySlope, setSelectedLegacySlope] = useState<boolean>(false);
  const [sketchOpen, setSketchOpen] = useState<boolean>(false);
  const [sketchEditingPart, setSketchEditingPart] = useState<FurniturePart | null>(null);
  const [leftDrawerMode, setLeftDrawerMode] = useState<LeftDrawerMode>(null);
  const [cutListOpen, setCutListOpen] = useState<boolean>(false);
  const [skipStartModal, setSkipStartModal] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SKIP_START_MODAL_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [startModalOpen, setStartModalOpen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SKIP_START_MODAL_KEY) !== '1';
    } catch {
      return true;
    }
  });
  const [contextMenu, setContextMenu] = useState<ContextMenuTarget | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState<boolean>(false);
  const [saveProjectModalOpen, setSaveProjectModalOpen] = useState<boolean>(false);
  const [spacingModalOpen, setSpacingModalOpen] = useState<boolean>(false);
  const [diagnosticsInitialTab, setDiagnosticsInitialTab] =
    useState<DiagnosticCategory>('all');
  const [structureProfile, setStructureProfile] =
    useState<StructureProfile>('auto');
  const [snowZone, setSnowZone] = useState<SnowLoadZone>(3);
  const [autoConstructorOverlay, setAutoConstructorOverlay] =
    useState<boolean>(false);
  const [previewingConstructorIssue, setPreviewingConstructorIssue] =
    useState<StructuralAuditIssue | null>(null);
  const [createMenuOpen, setCreateMenuOpen] = useState<boolean>(false);
  const createMenuRef = useRef<HTMLDivElement | null>(null);
  const [multiSelectMode, setMultiSelectMode] = useState<boolean>(false);
  const [uiMode, setUiMode] = useState<UiMode>(() => {
    try {
      const saved = window.localStorage.getItem(UI_MODE_STORAGE_KEY);
      return saved === 'expert' ? 'expert' : 'simple';
    } catch {
      return 'simple';
    }
  });
  const [selectionScope, setSelectionScope] = useState<SelectionScope>('group');
  const [activeGroupEditId, setActiveGroupEditId] = useState<string | null>(null);
  const [nudgePadOpen, setNudgePadOpen] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<'3d' | 'plan2d'>('3d');
  const [sceneTheme, setSceneTheme] = useState<SceneBackdropTheme>('studio_light');
  const [cameraProjection, setCameraProjection] = useState<'perspective' | 'orthographic'>('perspective');
  const [presentationMode, setPresentationMode] = useState<boolean>(false);
  const [presentationAutoOrbit, setPresentationAutoOrbit] = useState<boolean>(true);
  const [fitPickState, setFitPickState] = useState<{
    sourcePartId: string;
    mode: FitTargetMode;
    scope: FitTargetScope;
    clearanceMm: number;
  } | null>(null);
  const [lastFitAction, setLastFitAction] = useState<{
    sourcePartId: string;
    targetPartId: string;
    mode: FitTargetMode;
    scope: FitTargetScope;
    faceNormal: [number, number, number];
    clearanceMm: number;
  } | null>(null);
  const [cavityCycleState, setCavityCycleState] = useState<{
    partId: string;
    activeIndex: number;
    options: CavityAlternative[];
  } | null>(null);
  const [sectionPlane, setSectionPlane] = useState<SectionPlaneState>({
    enabled: false,
    axis: 'z',
    offsetMm: 0,
    invert: false,
  });
  const [p2pMoveState, setP2PMoveState] = useState<{
    partIds: string[];
    anchorMm: [number, number, number] | null;
  } | null>(null);
  const [roofTrimPickIds, setRoofTrimPickIds] = useState<string[] | null>(null);
  const [regionState, setRegionState] = useState<{
    phase: Region3DPhase;
    shapeMode: Region3DShapeMode;
    pointA: [number, number, number] | null;
    normalA: [number, number, number] | null;
    hitPartIdA?: string;
    polyPoints: [number, number, number][];
    polyNormals: ([number, number, number] | null)[];
    polyHitPartIds: (string | undefined)[];
    region: Region3DSelection | null;
    preselectedPartId: string | null;
    pickPartOptions?: {
      placement: Region3DPlacement;
      keepOwnThickness: boolean;
      thicknessMm: number;
      clearanceMm: number;
    };
  }>({
    phase: 'idle',
    shapeMode: 'rect',
    pointA: null,
    normalA: null,
    polyPoints: [],
    polyNormals: [],
    polyHitPartIds: [],
    region: null,
    preselectedPartId: null,
  });
  const [timberModalOpen, setTimberModalOpen] = useState<boolean>(false);
  const [clientSharePayload, setClientSharePayload] = useState<SharedClientPayload | null>(null);
  const [isClientPreviewFromEditor, setIsClientPreviewFromEditor] = useState<boolean>(false);

  // Decode read-only Client 3D Share URL (#share=...) on mount and hashchange
  useEffect(() => {
    let cancelled = false;
    const checkHash = async () => {
      if (!window.location.hash.includes('#share=')) return;
      const decoded = await decodeShareProjectFromHash(window.location.hash);
      if (!cancelled && decoded) {
        setClientSharePayload(decoded);
        setIsClientPreviewFromEditor(false);
        setStartModalOpen(false);
      }
    };
    void checkHash();
    const onHashChange = () => {
      void checkHash();
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      cancelled = true;
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  // Firebase Cloud Auth & Real-Time Sync State
  const [cloudModalOpen, setCloudModalOpen] = useState<boolean>(false);
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudAuthReady, setCloudAuthReady] = useState<boolean>(false);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>('signed_out');
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [cloudProjectsCount, setCloudProjectsCount] = useState<number>(0);
  const [cloudTemplates, setCloudTemplates] = useState<FurnitureTemplateMeta[]>([]);
  const [localCustomTemplates, setLocalCustomTemplates] = useState<FurnitureTemplateMeta[]>(() => {
    try {
      const raw = window.localStorage.getItem('stolarz3d_custom_templates_v1');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as FurnitureTemplateMeta[]) : [];
    } catch {
      return [];
    }
  });
  const [editingTemplate, setEditingTemplate] = useState<{
    id: string;
    config: ParametricCabinetConfig;
  } | null>(null);
  const [cloudTemplatesLoading, setCloudTemplatesLoading] = useState<boolean>(false);
  const [cloudTemplatesError, setCloudTemplatesError] = useState<string | null>(null);
  const [cloudReconnectNonce, setCloudReconnectNonce] = useState<number>(0);
  const [lastCloudSyncedAt, setLastCloudSyncedAt] = useState<number | null>(null);

  const cloudKnownIdsRef = useRef<Set<string>>(new Set());
  const cloudSyncedProjectStampRef = useRef<Map<string, number>>(new Map());
  const cloudSettingsStampRef = useRef<number>(0);
  const cloudInitialMergeDoneRef = useRef<boolean>(false);
  const cloudProfileReadyRef = useRef<boolean>(false);
  const cloudTemplatesSeededRef = useRef<boolean>(false);
  const projectStoreRef = useRef<ProjectStoreState>(projectStore);
  projectStoreRef.current = projectStore;
  const materialsConfigRef = useRef<MaterialsCatalogConfig>(materialsConfig);
  materialsConfigRef.current = materialsConfig;
  const quoteSettingsRef = useRef<QuoteSettings>(quoteSettings);
  quoteSettingsRef.current = quoteSettings;

  const handleChangeUiMode = useCallback((next: UiMode) => {
    setUiMode(next);
    try {
      window.localStorage.setItem(UI_MODE_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const showToast = useCallback((msg: string) => {
    useEditorStore.getState().showToast(msg, 2800);
  }, []);

  const project = useMemo(() => {
    return (
      projectStore.projects.find((p) => p.id === projectStore.activeProjectId) ??
      projectStore.projects[0]
    );
  }, [projectStore]);

  // Load persisted custom textures from IndexedDB on startup
  useEffect(() => {
    let active = true;
    loadSavedCustomTextures().then((saved) => {
      if (active && Object.keys(saved).length > 0) {
        setCustomTextures(saved);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Auto-save multi-project store & commercial quote settings locally (surface quota errors!)
  const storageQuotaWarnedRef = useRef(false);
  useEffect(() => {
    const ok = saveProjectStore(projectStore);
    if (!ok && !storageQuotaWarnedRef.current) {
      storageQuotaWarnedRef.current = true;
      showToast(
        'Brak miejsca w pamięci przeglądarki (limit ~5 MB) — zapisz projekt w chmurze lub wyeksportuj kopię JSON.'
      );
    } else if (ok) {
      storageQuotaWarnedRef.current = false;
    }
  }, [projectStore, showToast]);

  useEffect(() => {
    saveQuoteSettings(quoteSettings);
  }, [quoteSettings]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        'stolarz3d_custom_templates_v1',
        JSON.stringify(localCustomTemplates)
      );
    } catch {
      // ignore localStorage quota errors
    }
  }, [localCustomTemplates]);

  const formatCloudError = useCallback((err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err);
    const lower = raw.toLowerCase();
    if (raw.includes('Quota exceeded')) {
      return 'Przekroczono dzienny darmowy limit odczytów/zapisów Firebase (Spark). Limit odnowi się jutro.';
    }
    if (
      isFirestoreOfflineError(err) ||
      lower.includes('client is offline') ||
      lower.includes('unavailable') ||
      lower.includes('network-request-failed') ||
      lower.includes('fetching auth token failed') ||
      lower.includes('currently offline')
    ) {
      return 'Chwilowy brak połączenia z bazą Firebase (tryb offline). Aplikacja połączy się automatycznie po odzyskaniu sieci.';
    }
    return raw;
  }, []);

  // Listen to Firebase Authentication state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setCloudUser(user);
      setCloudAuthReady(true);
      if (!user) {
        cloudKnownIdsRef.current = new Set();
        cloudSyncedProjectStampRef.current = new Map();
        cloudSettingsStampRef.current = 0;
        cloudInitialMergeDoneRef.current = false;
        cloudProfileReadyRef.current = false;
        cloudTemplatesSeededRef.current = false;
        setCloudProjectsCount(0);
        setCloudTemplates([]);
        setCloudTemplatesLoading(false);
        setCloudTemplatesError(null);
        setCloudSyncStatus('signed_out');
        setCloudSyncError(null);
      }
    });
    return () => unsub();
  }, []);

  // Subscribe to Firestore projects, settings & templates when signed in
  useEffect(() => {
    if (!cloudAuthReady || !cloudUser) return;

    let cancelled = false;
    let unsubProjects: (() => void) | null = null;

    const uid = cloudUser.uid;
    setCloudSyncStatus('connecting');
    setCloudSyncError(null);
    setCloudTemplatesLoading(true);
    setCloudTemplatesError(null);
    cloudInitialMergeDoneRef.current = false;
    cloudProfileReadyRef.current = false;
    cloudTemplatesSeededRef.current = false;

    void (async () => {
      try {
        await ensureWorkspaceProfile(cloudUser);
        if (cancelled) return;
        cloudProfileReadyRef.current = true;

        unsubProjects = subscribeCloudProjects(
          uid,
          (cloudProjects, cloudIds) => {
            if (cancelled) return;
            cloudKnownIdsRef.current = cloudIds;
            setCloudProjectsCount(cloudProjects.length);
            setLastCloudSyncedAt(Date.now());
            setCloudSyncStatus('synced');
            setCloudSyncError(null);

            const prevSyncedStamps = new Map(cloudSyncedProjectStampRef.current);
            for (const cp of cloudProjects) {
              cloudSyncedProjectStampRef.current.set(cp.id, cp.updatedAt ?? 0);
            }

            const localNow = projectStoreRef.current.projects;
            const toUploadOnFirstSync: FurnitureProject[] = [];

            if (!cloudInitialMergeDoneRef.current) {
              cloudInitialMergeDoneRef.current = true;
              const cloudById = new Map(cloudProjects.map((p) => [p.id, p]));
              for (const lp of localNow) {
                const safeId = sanitizeFirestoreId(lp.id);
                const hasContent =
                  lp.parts.length > 0 ||
                  Boolean(lp.room?.enabled) ||
                  lp.name !== 'Nowy projekt';
                const cloudMatch = cloudById.get(safeId);
                const localTs = lp.updatedAt ?? 0;
                const cloudTs = cloudMatch?.updatedAt ?? 0;
                if (hasContent && (!cloudMatch || localTs > cloudTs + 1500)) {
                  toUploadOnFirstSync.push({ ...lp, id: safeId, updatedAt: localTs || Date.now() });
                }
              }
            }

            let conflictBackupName: string | null = null;
            setProjectStore((prev) => {
              const mergedMap = new Map<string, FurnitureProject>();
              for (const lp of prev.projects) {
                const safeId = sanitizeFirestoreId(lp.id);
                mergedMap.set(safeId, safeId === lp.id ? lp : { ...lp, id: safeId });
              }
              let changed = false;
              for (const cp of cloudProjects) {
                const existingLocal = mergedMap.get(cp.id);
                const cloudTs = cp.updatedAt ?? 0;
                const localTs = existingLocal?.updatedAt ?? 0;
                if (!existingLocal) {
                  mergedMap.set(cp.id, cp);
                  changed = true;
                } else if (cloudTs > localTs) {
                  // Protect unsaved local edits made since last confirmed cloud sync on active project
                  const prevConfirmedStamp = prevSyncedStamps.get(cp.id) ?? 0;
                  const hasUnsavedLocalDraft =
                    existingLocal.id === sanitizeFirestoreId(prev.activeProjectId) &&
                    localTs > prevConfirmedStamp + 1500 &&
                    existingLocal.parts.length > 0 &&
                    JSON.stringify(existingLocal.parts) !== JSON.stringify(cp.parts);
                  if (hasUnsavedLocalDraft) {
                    const backupId = sanitizeFirestoreId(
                      `${cp.id}_local_${Date.now().toString(36)}`
                    );
                    const backupName = `${existingLocal.name.slice(0, 58)} (kopia lokalna)`;
                    mergedMap.set(backupId, {
                      ...existingLocal,
                      id: backupId,
                      name: backupName,
                      updatedAt: Date.now(),
                    });
                    conflictBackupName = backupName;
                  }
                  mergedMap.set(cp.id, cp);
                  changed = true;
                }
              }
              if (!changed && prev.projects.length === mergedMap.size) {
                return prev;
              }
              const mergedList = Array.from(mergedMap.values()).sort(
                (a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)
              );
              const safeActiveId = sanitizeFirestoreId(prev.activeProjectId);
              const activeId = mergedList.some((p) => p.id === safeActiveId)
                ? safeActiveId
                : mergedList[0]?.id ?? prev.activeProjectId;
              return { activeProjectId: activeId, projects: mergedList };
            });

            if (conflictBackupName) {
              showToast(
                `Wykryto nowszą wersję w chmurze — Twoje lokalne zmiany zachowano jako „${conflictBackupName}”.`
              );
            }

            if (toUploadOnFirstSync.length > 0) {
              setCloudSyncStatus('syncing');
              void Promise.all(
                toUploadOnFirstSync.map(async (proj) => {
                  const savedId = await saveCloudProject(uid, proj, cloudKnownIdsRef.current);
                  cloudSyncedProjectStampRef.current.set(savedId, proj.updatedAt ?? Date.now());
                })
              )
                .then(() => {
                  if (!cancelled) {
                    setCloudSyncStatus('synced');
                    setLastCloudSyncedAt(Date.now());
                  }
                })
                .catch((err) => {
                  if (!cancelled) {
                    setCloudSyncStatus('error');
                    setCloudSyncError(formatCloudError(err));
                  }
                });
            }
          },
          (err) => {
            if (cancelled) return;
            setCloudSyncStatus('error');
            setCloudSyncError(formatCloudError(err));
          }
        );

        // Quota-efficient one-time load for workspace settings & templates (avoids 2 extra persistent watch streams)
        void fetchCloudSettings(uid)
          .then((remote) => {
            if (cancelled) return;
            if (!remote) {
              const localMat = materialsConfigRef.current;
              const hasCustom =
                localMat.customMaterials.length > 0 ||
                Object.keys(localMat.builtInOverrides || {}).length > 0;
              if (hasCustom) {
                const ts = Date.now();
                cloudSettingsStampRef.current = ts;
                void saveCloudWorkspaceSettings(uid, localMat, quoteSettingsRef.current, ts).catch(
                  (err) => {
                    if (!cancelled) {
                      setCloudSyncStatus('error');
                      setCloudSyncError(formatCloudError(err));
                    }
                  }
                );
              }
              return;
            }

            if (remote.clientUpdatedAt > cloudSettingsStampRef.current) {
              cloudSettingsStampRef.current = remote.clientUpdatedAt;
              syncCatalogMaterials(remote.materialsConfig);
              saveMaterialsConfig(remote.materialsConfig);
              setMaterialsConfig(remote.materialsConfig);
              setMaterialsVersion((v) => v + 1);
              setQuoteSettings(remote.quoteSettings);
            }
          })
          .catch((err) => {
            if (!cancelled) {
              setCloudSyncStatus('error');
              setCloudSyncError(formatCloudError(err));
            }
          });

        void fetchCloudTemplates(uid)
          .then(async (tpls) => {
            if (cancelled) return;
            setCloudTemplatesError(null);
            if (tpls.length === 0 && !cloudTemplatesSeededRef.current) {
              cloudTemplatesSeededRef.current = true;
              setCloudTemplatesLoading(true);
              await seedStarterTemplatesToCloud(uid, FURNITURE_TEMPLATES);
              if (cancelled) return;
              const seeded = await fetchCloudTemplates(uid);
              if (cancelled) return;
              setCloudTemplates(seeded);
              setCloudTemplatesLoading(false);
              return;
            }
            setCloudTemplates(tpls);
            setCloudTemplatesLoading(false);
          })
          .catch((err) => {
            if (!cancelled) {
              const msg = formatCloudError(err);
              setCloudTemplatesLoading(false);
              setCloudTemplatesError(msg);
              setCloudSyncStatus('error');
              setCloudSyncError(msg);
            }
          });
      } catch (err) {
        if (!cancelled) {
          const msg = formatCloudError(err);
          setCloudTemplatesLoading(false);
          setCloudTemplatesError(msg);
          setCloudSyncStatus('error');
          setCloudSyncError(msg);
        }
      }
    })();

    return () => {
      cancelled = true;
      unsubProjects?.();
    };
  }, [cloudAuthReady, cloudUser, cloudReconnectNonce, formatCloudError]);

  // Auto-reconnect Firestore cleanly when device regains network, returns to foreground,
  // or after a transient auth-token/network glitch while tab stays open
  useEffect(() => {
    if (!cloudUser) return;
    const isTransientOfflineMsg =
      Boolean(cloudSyncError) && cloudSyncError!.includes('tryb offline');

    const handleReconnect = () => {
      if (document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (cloudSyncStatus === 'error') {
        void ensureFirestoreNetworkEnabled();
        setCloudReconnectNonce((n) => n + 1);
      }
    };

    window.addEventListener('online', handleReconnect);
    document.addEventListener('visibilitychange', handleReconnect);

    let retryTimer: number | null = null;
    if (cloudSyncStatus === 'error' && isTransientOfflineMsg) {
      const delayMs = Math.min(30_000, 6_000 + Math.min(cloudReconnectNonce, 4) * 6_000);
      retryTimer = window.setTimeout(() => {
        if (
          document.visibilityState !== 'hidden' &&
          (typeof navigator === 'undefined' || navigator.onLine !== false)
        ) {
          void ensureFirestoreNetworkEnabled();
          setCloudReconnectNonce((n) => n + 1);
        }
      }, delayMs);
    }

    return () => {
      window.removeEventListener('online', handleReconnect);
      document.removeEventListener('visibilitychange', handleReconnect);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
  }, [cloudUser, cloudSyncStatus, cloudSyncError, cloudReconnectNonce]);

  // Debounced background auto-save of the active project to Firestore
  useEffect(() => {
    if (!cloudUser || !cloudProfileReadyRef.current) return;
    const safeId = sanitizeFirestoreId(project.id);
    const projUpdatedAt = project.updatedAt ?? 0;
    const lastSynced = cloudSyncedProjectStampRef.current.get(safeId) ?? 0;
    if (projUpdatedAt <= lastSynced) return;
    const isEmptyTransient =
      project.parts.length === 0 &&
      !project.room?.enabled &&
      project.name === 'Nowy projekt' &&
      !cloudKnownIdsRef.current.has(safeId);
    if (isEmptyTransient) return;

    const uid = cloudUser.uid;
    const snapshot = project;
    const timer = window.setTimeout(() => {
      setCloudSyncStatus('syncing');
      void saveCloudProject(uid, snapshot, cloudKnownIdsRef.current)
        .then((savedId) => {
          cloudSyncedProjectStampRef.current.set(savedId, snapshot.updatedAt ?? Date.now());
          setCloudSyncStatus('synced');
          setLastCloudSyncedAt(Date.now());
          setCloudSyncError(null);
        })
        .catch((err) => {
          setCloudSyncStatus('error');
          setCloudSyncError(formatCloudError(err));
        });
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [cloudUser, project, formatCloudError]);

  // Debounced auto-save of quoteSettings to Firestore when signed in
  const quoteHydratedRef = useRef(false);
  useEffect(() => {
    if (!quoteHydratedRef.current) {
      quoteHydratedRef.current = true;
      return;
    }
    if (!cloudUser || !cloudProfileReadyRef.current) return;
    const uid = cloudUser.uid;
    const ts = Date.now();
    const timer = window.setTimeout(() => {
      cloudSettingsStampRef.current = ts;
      void saveCloudWorkspaceSettings(uid, materialsConfigRef.current, quoteSettings, ts)
        .then(() => setLastCloudSyncedAt(Date.now()))
        .catch((err) => {
          setCloudSyncStatus('error');
          setCloudSyncError(formatCloudError(err));
        });
    }, 800);
    return () => window.clearTimeout(timer);
  }, [cloudUser, quoteSettings, formatCloudError]);

  const handleCloudSignInGoogle = useCallback(async () => {
    setCloudSyncError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      showToast('Zalogowano przez Google — uruchamiam synchronizację');
    } catch (err) {
      const msg = formatCloudError(err);
      setCloudSyncStatus('error');
      setCloudSyncError(msg);
      showToast('Nie udało się zalogować — sprawdź ustawienia konsoli Firebase');
    }
  }, [formatCloudError, showToast]);

  const handleCloudSignOut = useCallback(async () => {
    try {
      await signOut(auth);
      showToast('Wylogowano z chmury (projekty pozostają lokalnie)');
    } catch (err) {
      setCloudSyncError(formatCloudError(err));
    }
  }, [formatCloudError, showToast]);

  const handleCloudForceUploadAll = useCallback(async () => {
    if (!cloudUser) return;
    const uid = cloudUser.uid;
    setCloudSyncStatus('syncing');
    setCloudSyncError(null);
    try {
      await ensureWorkspaceProfile(cloudUser);
      cloudProfileReadyRef.current = true;
      const toUpload = projectStoreRef.current.projects.filter(
        (p) =>
          p.parts.length > 0 ||
          Boolean(p.room?.enabled) ||
          p.name !== 'Nowy projekt' ||
          projectStoreRef.current.projects.length === 1
      );
      for (const proj of toUpload) {
        const savedId = await saveCloudProject(uid, proj, cloudKnownIdsRef.current);
        cloudSyncedProjectStampRef.current.set(savedId, proj.updatedAt ?? Date.now());
      }
      const ts = Date.now();
      cloudSettingsStampRef.current = ts;
      await saveCloudWorkspaceSettings(
        uid,
        materialsConfigRef.current,
        quoteSettingsRef.current,
        ts
      );
      setCloudSyncStatus('synced');
      setLastCloudSyncedAt(Date.now());
      if (cloudTemplatesError) {
        setCloudReconnectNonce((n) => n + 1);
      }
      showToast(`Zapisano ${toUpload.length} proj. i katalog materiałów w chmurze`);
    } catch (err) {
      setCloudSyncStatus('error');
      setCloudSyncError(formatCloudError(err));
      showToast('Błąd zapisu do Firebase — sprawdź szczegóły w panelu Chmury');
    }
  }, [cloudUser, cloudTemplatesError, formatCloudError, showToast]);

  const handleCloudRetrySync = useCallback(() => {
    if (!cloudUser) return;
    setCloudSyncError(null);
    setCloudTemplatesError(null);
    void ensureFirestoreNetworkEnabled();
    setCloudReconnectNonce((n) => n + 1);
    showToast('Ponawianie połączenia z bazą Firestore...');
  }, [cloudUser, showToast]);

  const handleSaveCurrentAsTemplate = useCallback(async () => {
    if (project.parts.length === 0) return;
    const dims = getProjectDimensionsMm(project.parts);
    const tpl: FurnitureTemplateMeta = {
      id: `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name: project.name.trim() || 'Własny szablon 3D',
      subtitle: `${dims.width} × ${dims.height} × ${dims.depth} mm · ${project.parts.length} elem.`,
      category: 'Domowe',
      project: structuredClone(project),
    };
    setLocalCustomTemplates((prev) => [tpl, ...prev.filter((t) => t.id !== tpl.id)]);
    if (!cloudUser) {
      showToast(`Zapisano szablon „${tpl.name}” (lokalnie — zaloguj się, aby zsynchronizować)`);
      return;
    }
    try {
      await ensureWorkspaceProfile(cloudUser);
      cloudProfileReadyRef.current = true;
      const savedId = await saveCloudTemplate(cloudUser.uid, tpl);
      const savedTpl: FurnitureTemplateMeta = { ...tpl, id: savedId };
      setCloudTemplates((prev) =>
        [savedTpl, ...prev.filter((t) => t.id !== savedId)].sort((a, b) =>
          a.name.localeCompare(b.name, 'pl')
        )
      );
      setLastCloudSyncedAt(Date.now());
      showToast(`Zapisano szablon „${tpl.name}” w Firestore`);
    } catch (err) {
      setCloudSyncStatus('error');
      setCloudSyncError(formatCloudError(err));
      showToast(`Zapisano szablon „${tpl.name}” lokalnie (błąd synchronizacji Firestore)`);
    }
  }, [cloudUser, project, formatCloudError, showToast]);

  const handleSaveCabinetAsTemplate = useCallback(
    async (cfg: ParametricCabinetConfig, existingTemplateId?: string) => {
      const cleanCfg = structuredClone(cfg);
      const { parts, fasteners, groupId } = buildParametricCabinet(cleanCfg, 0, 0);
      const category: FurnitureTemplateMeta['category'] =
        cleanCfg.preset === 'steel_rack'
          ? 'Warsztat'
          : cleanCfg.preset === 'base_kitchen' ||
              cleanCfg.preset === 'wall_cabinet' ||
              cleanCfg.preset === 'corner_l' ||
              cleanCfg.preset === 'oven_tower' ||
              cleanCfg.preset === 'sink_cabinet' ||
              cleanCfg.preset === 'dishwasher_bay'
            ? 'Kuchenne'
            : 'Domowe';

      const tplId =
        existingTemplateId ?? `tpl_cab_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
      const tplName = cleanCfg.name.trim() || 'Własna szafka';
      const tpl: FurnitureTemplateMeta = {
        id: tplId,
        name: tplName,
        subtitle: `${cleanCfg.widthMm} × ${cleanCfg.heightMm} × ${cleanCfg.depthMm} mm · edytowalna szafka`,
        category,
        project: {
          id: `proj_${tplId}`,
          name: tplName,
          parts,
          fasteners,
          cabinetConfigs: {
            [groupId]: cleanCfg,
          },
          updatedAt: Date.now(),
        },
      };

      setLocalCustomTemplates((prev) => [tpl, ...prev.filter((t) => t.id !== tpl.id)]);

      if (cloudUser) {
        try {
          await ensureWorkspaceProfile(cloudUser);
          cloudProfileReadyRef.current = true;
          const savedId = await saveCloudTemplate(cloudUser.uid, tpl);
          const savedTpl: FurnitureTemplateMeta = { ...tpl, id: savedId };
          setCloudTemplates((prev) =>
            [savedTpl, ...prev.filter((t) => t.id !== savedId)].sort((a, b) =>
              a.name.localeCompare(b.name, 'pl')
            )
          );
          setLastCloudSyncedAt(Date.now());
          showToast(
            existingTemplateId
              ? `Zaktualizowano szablon szafki „${tplName}”`
              : `Zapisano szafkę „${tplName}” jako edytowalny szablon`
          );
          return;
        } catch (err) {
          setCloudSyncStatus('error');
          setCloudSyncError(formatCloudError(err));
        }
      }
      showToast(
        existingTemplateId
          ? `Zaktualizowano szablon „${tplName}”`
          : `Zapisano szafkę „${tplName}” w Twoich szablonach`
      );
    },
    [cloudUser, formatCloudError, showToast]
  );

  const handleDeleteCloudTemplate = useCallback(
    async (templateId: string) => {
      setLocalCustomTemplates((prev) => prev.filter((t) => t.id !== templateId));
      setCloudTemplates((prev) => prev.filter((t) => t.id !== templateId));
      if (!cloudUser) {
        showToast('Usunięto szablon');
        return;
      }
      try {
        await deleteCloudTemplate(cloudUser.uid, templateId);
        setLastCloudSyncedAt(Date.now());
        showToast('Usunięto szablon z Firestore');
      } catch (err) {
        setCloudSyncStatus('error');
        setCloudSyncError(formatCloudError(err));
        showToast('Błąd usuwania szablonu z Firestore');
      }
    },
    [cloudUser, formatCloudError, showToast]
  );

  const handleRestoreStarterTemplates = useCallback(async () => {
    if (!cloudUser) return;
    setCloudTemplatesLoading(true);
    try {
      await ensureWorkspaceProfile(cloudUser);
      cloudProfileReadyRef.current = true;
      await seedStarterTemplatesToCloud(cloudUser.uid, FURNITURE_TEMPLATES);
      const refreshed = await fetchCloudTemplates(cloudUser.uid);
      setCloudTemplates(refreshed);
      setCloudTemplatesLoading(false);
      setLastCloudSyncedAt(Date.now());
      showToast('Załadowano szablony startowe do Firestore');
    } catch (err) {
      setCloudTemplatesLoading(false);
      setCloudSyncStatus('error');
      setCloudSyncError(formatCloudError(err));
      showToast('Nie udało się wgrać szablonów do Firestore — sprawdź reguły w panelu Chmury');
    }
  }, [cloudUser, formatCloudError, showToast]);

  const setActiveProjectDirect = useCallback((nextProject: FurnitureProject) => {
    setProjectStore((store) => ({
      ...store,
      projects: store.projects.map((p) =>
        p.id === store.activeProjectId
          ? { ...nextProject, id: p.id, updatedAt: Date.now() }
          : p
      ),
    }));
  }, []);

  const commitProject = useCallback(
    (updater: (prev: FurnitureProject) => FurnitureProject, label?: string) => {
      setProjectStore((store) => {
        const current =
          store.projects.find((p) => p.id === store.activeProjectId) ?? store.projects[0];
        const rawNext = updater(current);
        const prunedConstraints = pruneOrphanConstraints(rawNext.parts, rawNext.constraints);
        let solvedParts = rawNext.parts;
        let solvedFasteners = rawNext.fasteners;
        if (prunedConstraints && prunedConstraints.length > 0) {
          const solved = solvePartConstraints(
            rawNext.parts,
            prunedConstraints,
            12,
            rawNext.globalParams
          );
          if (solved.changedPartIds.size > 0) {
            solvedParts = solved.parts;
            const synced = syncFastenersWithParts(
              rawNext.parts,
              solvedParts,
              rawNext.fasteners,
              solved.changedPartIds
            );
            solvedFasteners = synced.fasteners;
          }
        }
        const next: FurnitureProject = {
          ...rawNext,
          parts: solvedParts,
          fasteners: solvedFasteners,
          constraints: prunedConstraints,
          id: current.id,
          updatedAt: Date.now(),
        };
        const delta = computeProjectDelta(current, next, label);
        if (!delta) return store;
        setHistoryPast((past) => [...past.slice(-59), delta]);
        setHistoryFuture([]);
        return {
          ...store,
          projects: store.projects.map((p) => (p.id === current.id ? next : p)),
        };
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    if (historyPast.length === 0) return;
    const delta = historyPast[historyPast.length - 1];
    setHistoryPast((past) => past.slice(0, -1));
    setHistoryFuture((fut) => [delta, ...fut.slice(0, 59)]);
    setProjectStore((store) => {
      const current =
        store.projects.find((p) => p.id === store.activeProjectId) ?? store.projects[0];
      const restored = applyProjectDelta(current, delta, 'undo');
      return {
        ...store,
        projects: store.projects.map((p) => (p.id === current.id ? restored : p)),
      };
    });
  }, [historyPast]);

  const handleRedo = useCallback(() => {
    if (historyFuture.length === 0) return;
    const delta = historyFuture[0];
    setHistoryFuture((fut) => fut.slice(1));
    setHistoryPast((past) => [...past.slice(-59), delta]);
    setProjectStore((store) => {
      const current =
        store.projects.find((p) => p.id === store.activeProjectId) ?? store.projects[0];
      const reapplied = applyProjectDelta(current, delta, 'redo');
      return {
        ...store,
        projects: store.projects.map((p) => (p.id === current.id ? reapplied : p)),
      };
    });
  }, [historyFuture]);

  // Multi-project management handlers
  const handleSwitchProject = useCallback(
    (id: string) => {
      if (id === projectStore.activeProjectId) return;
      setProjectStore((store) => ({ ...store, activeProjectId: id }));
      setHistoryPast([]);
      setHistoryFuture([]);
      setSelectedPartId(null);
      setSelectedPartIds([]);
      setSelectedFastenerId(null);
      setActiveGroupEditId(null);
      setNudgePadOpen(false);
      setContextMenu(null);
      setInspectorOpen(false);
      setExplodedAmount(0);
      setTimeout(() => viewportRef.current?.focusAll(), 40);
      const target = projectStore.projects.find((p) => p.id === id);
      if (target) showToast(`Przełączono na: ${target.name}`);
    },
    [projectStore.activeProjectId, projectStore.projects, showToast]
  );

  const handleCreateNewProject = useCallback(() => {
    const newProj: FurnitureProject = {
      id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: `Mój projekt #${projectStore.projects.length + 1}`,
      parts: [],
      fasteners: [],
      updatedAt: Date.now(),
    };
    setProjectStore((store) => ({
      activeProjectId: newProj.id,
      projects: [newProj, ...store.projects],
    }));
    setHistoryPast([]);
    setHistoryFuture([]);
    setSelectedPartId(null);
    setSelectedPartIds([]);
    setSelectedFastenerId(null);
    setActiveGroupEditId(null);
    setNudgePadOpen(false);
    setContextMenu(null);
    setInspectorOpen(false);
    setExplodedAmount(0);
    setLeftDrawerMode(null);
    showToast(`Utworzono: ${newProj.name}`);
  }, [projectStore.projects.length, showToast]);

  // Ensures a clean empty project when starting a new workflow from the startup launcher
  const ensureCleanProjectForStart = useCallback(
    (defaultName: string) => {
      const hasExistingContent = project.parts.length > 0 || Boolean(project.room?.enabled);
      if (hasExistingContent) {
        const newProj: FurnitureProject = {
          id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: `${defaultName} #${projectStore.projects.length + 1}`,
          parts: [],
          fasteners: [],
          updatedAt: Date.now(),
        };
        setProjectStore((store) => ({
          activeProjectId: newProj.id,
          projects: [newProj, ...store.projects],
        }));
      }
      setHistoryPast([]);
      setHistoryFuture([]);
      setSelectedPartId(null);
      setSelectedPartIds([]);
      setSelectedFastenerId(null);
      setActiveGroupEditId(null);
      setNudgePadOpen(false);
      setContextMenu(null);
      setInspectorOpen(false);
      setExplodedAmount(0);
      setLeftDrawerMode(null);
    },
    [project.parts.length, project.room?.enabled, projectStore.projects.length]
  );

  const handleToggleSkipStartModal = useCallback((skip: boolean) => {
    setSkipStartModal(skip);
    try {
      window.localStorage.setItem(SKIP_START_MODAL_KEY, skip ? '1' : '0');
    } catch {
      // Ignore private browsing storage errors
    }
  }, []);

  const handleDuplicateProject = useCallback(
    (id: string) => {
      const src = projectStore.projects.find((p) => p.id === id);
      if (!src) return;
      const copy: FurnitureProject = {
        ...structuredClone(src),
        id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: `${src.name} (kopia)`,
        updatedAt: Date.now(),
      };
      setProjectStore((store) => ({
        activeProjectId: copy.id,
        projects: [copy, ...store.projects],
      }));
      setHistoryPast([]);
      setHistoryFuture([]);
      setSelectedPartId(null);
      setSelectedPartIds([]);
      setSelectedFastenerId(null);
      setActiveGroupEditId(null);
      setNudgePadOpen(false);
      setContextMenu(null);
      showToast(`Zduplikowano: ${copy.name}`);
    },
    [projectStore.projects, showToast]
  );

  const handleRenameProject = useCallback(
    (id: string, name: string) => {
      const trimmed = name.trim().slice(0, 80);
      if (!trimmed) return;
      const now = Date.now();
      const target = projectStoreRef.current.projects.find((p) => p.id === id);
      setProjectStore((store) => ({
        ...store,
        projects: store.projects.map((p) =>
          p.id === id ? { ...p, name: trimmed, updatedAt: now } : p
        ),
      }));
      if (
        cloudUser &&
        cloudProfileReadyRef.current &&
        target &&
        id !== projectStoreRef.current.activeProjectId
      ) {
        const updated = { ...target, name: trimmed, updatedAt: now };
        void saveCloudProject(cloudUser.uid, updated, cloudKnownIdsRef.current)
          .then((savedId) => {
            cloudSyncedProjectStampRef.current.set(savedId, now);
            setLastCloudSyncedAt(Date.now());
          })
          .catch((err) => {
            setCloudSyncStatus('error');
            setCloudSyncError(formatCloudError(err));
          });
      }
    },
    [cloudUser, formatCloudError]
  );

  const handleSaveProjectRename = useCallback(
    (newName: string) => {
      const trimmed = newName.trim().slice(0, 80);
      if (!trimmed) return;
      handleRenameProject(projectStoreRef.current.activeProjectId, trimmed);
      showToast(
        cloudUser
          ? `Zapisano projekt „${trimmed}” (lokalnie + chmura)`
          : `Zapisano projekt „${trimmed}”`
      );
    },
    [handleRenameProject, showToast, cloudUser]
  );

  const handleSaveProjectAsCopy = useCallback(
    (newName: string) => {
      const trimmed = newName.trim().slice(0, 80);
      if (!trimmed) return;
      const src = projectStoreRef.current.projects.find(
        (p) => p.id === projectStoreRef.current.activeProjectId
      );
      if (!src) return;
      const now = Date.now();
      const copy: FurnitureProject = {
        ...structuredClone(src),
        id: `proj_${now}_${Math.random().toString(36).slice(2, 6)}`,
        name: trimmed,
        updatedAt: now,
      };
      setProjectStore((store) => ({
        activeProjectId: copy.id,
        projects: [copy, ...store.projects],
      }));
      setHistoryPast([]);
      setHistoryFuture([]);
      setSelectedPartId(null);
      setSelectedPartIds([]);
      setSelectedFastenerId(null);
      setActiveGroupEditId(null);
      setNudgePadOpen(false);
      setContextMenu(null);
      showToast(
        cloudUser
          ? `Zapisano jako nowy projekt „${trimmed}” (lokalnie + chmura)`
          : `Zapisano jako nowy projekt „${trimmed}”`
      );
    },
    [showToast, cloudUser]
  );

  const handleApplySpacingLayout = useCallback(
    (cfg: SpacingLayoutConfig) => {
      const currentParts = project.parts;
      const selectedList =
        selectedPartIds.length > 0
          ? currentParts.filter((p) => selectedPartIds.includes(p.id))
          : selectedPartId
            ? currentParts.filter((p) => p.id === selectedPartId)
            : [];
      if (selectedList.length === 0) {
        showToast('Najpierw zaznacz element (np. nogę stołu), który chcesz rozstawić.');
        return;
      }

      const templatePart = selectedList[0];
      const firstBox = getPartWorldBox(templatePart);
      const partW = Math.max(10, Math.round(firstBox.maxX - firstBox.minX));
      const partD = Math.max(10, Math.round(firstBox.maxZ - firstBox.minZ));

      const cols =
        cfg.mode === 'rect_4'
          ? 2
          : cfg.mode === 'grid'
            ? Math.max(2, Math.min(8, Math.round(cfg.cols)))
            : cfg.rowAxis === 'x'
              ? Math.max(2, Math.min(12, Math.round(cfg.rowCount)))
              : 1;
      const rows =
        cfg.mode === 'rect_4'
          ? 2
          : cfg.mode === 'grid'
            ? Math.max(2, Math.min(8, Math.round(cfg.rows)))
            : cfg.rowAxis === 'z'
              ? Math.max(2, Math.min(12, Math.round(cfg.rowCount)))
              : 1;
      const totalSlots = cols * rows;

      const computePitch = (inputMm: number, count: number, elemSize: number) => {
        if (count <= 1) return 0;
        if (cfg.measureRef === 'outer') {
          const outer = Math.max(count * elemSize, inputMm);
          return (outer - elemSize) / (count - 1);
        }
        if (cfg.measureRef === 'clear') {
          return Math.max(0, inputMm) + elemSize;
        }
        return Math.max(elemSize, inputMm);
      };

      const pitchX = computePitch(
        cfg.mode === 'row_1d' ? cfg.rowSpacingMm : cfg.spanXMm,
        cols,
        partW
      );
      const pitchZ = computePitch(
        cfg.mode === 'row_1d' ? cfg.rowSpacingMm : cfg.spanZMm,
        rows,
        partD
      );

      // Keep the layout centered on the centroid of the current selection
      const boxCx = (b: ReturnType<typeof getPartWorldBox>) => (b.minX + b.maxX) * 0.5;
      const boxCz = (b: ReturnType<typeof getPartWorldBox>) => (b.minZ + b.maxZ) * 0.5;
      let sumCx = 0;
      let sumCz = 0;
      for (const p of selectedList) {
        const b = getPartWorldBox(p);
        sumCx += boxCx(b);
        sumCz += boxCz(b);
      }
      const anchorCx = sumCx / selectedList.length;
      const anchorCz = sumCz / selectedList.length;

      const totalPitchX = pitchX * (cols - 1);
      const totalPitchZ = pitchZ * (rows - 1);
      const startX = anchorCx - totalPitchX / 2;
      const startZ = anchorCz - totalPitchZ / 2;

      const targetCoords: Array<[number, number]> = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          targetCoords.push([
            Math.round((startX + c * pitchX) * 10) / 10,
            Math.round((startZ + r * pitchZ) * 10) / 10,
          ]);
        }
      }

      const newGroupId = cfg.groupTogether
        ? `grp_layout_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
        : undefined;

      const isRepositioningExisting =
        selectedList.length > 1 && selectedList.length === totalSlots;

      let nextParts: FurniturePart[];
      let nextSelectedIds: string[];

      if (isRepositioningExisting) {
        // Sort existing parts by row (Z) then column (X) so legs don't cross awkwardly
        const sortedExisting = [...selectedList].sort((a, b) => {
          const ba = getPartWorldBox(a);
          const bb = getPartWorldBox(b);
          if (Math.abs(boxCz(ba) - boxCz(bb)) > partD * 0.6) return boxCz(ba) - boxCz(bb);
          return boxCx(ba) - boxCx(bb);
        });

        const posById = new Map<string, [number, number, number]>();
        sortedExisting.forEach((p, idx) => {
          const [tx, tz] = targetCoords[idx];
          const b = getPartWorldBox(p);
          const dx = tx - boxCx(b);
          const dz = tz - boxCz(b);
          const nextY = cfg.alignYToFirst ? templatePart.position[1] : p.position[1];
          posById.set(p.id, [
            Math.round((p.position[0] + dx) * 10) / 10,
            Math.round(nextY * 10) / 10,
            Math.round((p.position[2] + dz) * 10) / 10,
          ]);
        });

        nextParts = currentParts.map((p) => {
          const updatedPos = posById.get(p.id);
          if (!updatedPos) return p;
          return {
            ...p,
            position: updatedPos,
            groupId: newGroupId ?? p.groupId,
          };
        });
        nextSelectedIds = sortedExisting.map((p) => p.id);
      } else {
        // Keep the first selected part at slot 0 and clone remaining slots cleanly
        const baseName = templatePart.name.replace(/\s+#\d+$/, '');
        const firstCx = boxCx(firstBox);
        const firstCz = boxCz(firstBox);
        const [x0, z0] = targetCoords[0];
        const dx0 = x0 - firstCx;
        const dz0 = z0 - firstCz;

        const createdParts: FurniturePart[] = [];
        for (let i = 1; i < targetCoords.length; i++) {
          const [tx, tz] = targetCoords[i];
          const dx = tx - firstCx;
          const dz = tz - firstCz;
          const cloneId = `part_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`;
          createdParts.push({
            ...structuredClone(templatePart),
            id: cloneId,
            name: `${baseName} #${i + 1}`,
            position: [
              Math.round((templatePart.position[0] + dx) * 10) / 10,
              Math.round(templatePart.position[1] * 10) / 10,
              Math.round((templatePart.position[2] + dz) * 10) / 10,
            ],
            groupId: newGroupId ?? undefined,
          });
        }

        nextParts = [
          ...currentParts.map((p) =>
            p.id === templatePart.id
              ? {
                  ...p,
                  position: [
                    Math.round((p.position[0] + dx0) * 10) / 10,
                    Math.round(p.position[1] * 10) / 10,
                    Math.round((p.position[2] + dz0) * 10) / 10,
                  ] as [number, number, number],
                  groupId: newGroupId ?? p.groupId,
                }
              : p
          ),
          ...createdParts,
        ];
        nextSelectedIds = [templatePart.id, ...createdParts.map((p) => p.id)];
      }

      const outerX = Math.round(totalPitchX + partW);
      const outerZ = Math.round(totalPitchZ + partD);
      const changedIds = new Set(nextSelectedIds);
      commitProject((prev) => ({
        ...prev,
        parts: nextParts,
        fasteners: syncFastenersWithParts(prev.parts, nextParts, prev.fasteners, changedIds).fasteners,
      }));
      setSelectedPartId(nextSelectedIds[0] ?? null);
      setSelectedPartIds(nextSelectedIds);
      setSelectedFastenerId(null);
      setSpacingModalOpen(false);
      showToast(
        cfg.mode === 'row_1d'
          ? `Rozstawiono ${totalSlots} elem. w rzędzie (co ${Math.round(cfg.rowAxis === 'x' ? pitchX : pitchZ)} mm w osiach)`
          : `Rozstawiono ${totalSlots} elem. idealnie na ${outerX} × ${outerZ} mm (zewnętrzny)`
      );
    },
    [project.parts, selectedPartIds, selectedPartId, commitProject, showToast]
  );

  const handleDeleteProject = useCallback(
    (id: string) => {
      if (projectStoreRef.current.projects.length <= 1) return;
      setProjectStore((store) => {
        if (store.projects.length <= 1) return store;
        const remaining = store.projects.filter((p) => p.id !== id);
        const nextActive =
          store.activeProjectId === id ? remaining[0].id : store.activeProjectId;
        return { activeProjectId: nextActive, projects: remaining };
      });
      if (cloudUser && cloudProfileReadyRef.current) {
        const safeId = sanitizeFirestoreId(id);
        cloudKnownIdsRef.current.delete(safeId);
        cloudSyncedProjectStampRef.current.delete(safeId);
        void deleteCloudProject(cloudUser.uid, safeId).catch((err) => {
          setCloudSyncStatus('error');
          setCloudSyncError(formatCloudError(err));
        });
      }
      setHistoryPast([]);
      setHistoryFuture([]);
      setSelectedPartId(null);
      setSelectedPartIds([]);
      setSelectedFastenerId(null);
      setActiveGroupEditId(null);
      setNudgePadOpen(false);
      setContextMenu(null);
      setInspectorOpen(false);
      showToast('Usunięto projekt');
    },
    [cloudUser, formatCloudError, showToast]
  );

  const handleSelectPart = useCallback(
    (id: string | null, additive = false) => {
      setSelectedFastenerId(null);
      if (!id) {
        setSelectedPartId(null);
        setSelectedPartIds([]);
        setActiveGroupEditId(null);
        setMultiSelectMode(false);
        setInspectorOpen(false);
        setNudgePadOpen(false);
        return;
      }
      const clicked = project.parts.find((p) => p.id === id);
      if (additive || multiSelectMode) {
        const toggleIds =
          clicked?.groupId &&
          clicked.groupId !== activeGroupEditId &&
          selectionScope === 'group'
            ? project.parts
                .filter((p) => p.groupId === clicked.groupId && !p.hidden)
                .map((p) => p.id)
            : [id];
        const finalToggle = toggleIds.length > 0 ? toggleIds : [id];
        setSelectedPartIds((prev) => {
          const allPresent = finalToggle.every((tid) => prev.includes(tid));
          const toggleSet = new Set(finalToggle);
          const next = allPresent
            ? prev.filter((x) => !toggleSet.has(x))
            : [...prev, ...finalToggle.filter((tid) => !prev.includes(tid))];
          setSelectedPartId(next.length > 0 ? next[next.length - 1] : null);
          return next;
        });
        return;
      }

      // Commercial CAD selection: parametric entities (cabinets, timber structures, roofs) are 1 unified object unless in Expert single-board mode
      const isParametricEntity = Boolean(
        clicked?.groupId &&
          (project.cabinetConfigs?.[clicked.groupId] ||
            project.timberConfigs?.[clicked.groupId] ||
            project.roofConfigs?.[clicked.groupId])
      );
      const shouldSelectWholeGroup =
        Boolean(clicked?.groupId) &&
        clicked?.groupId !== activeGroupEditId &&
        (selectionScope === 'group' || (isParametricEntity && uiMode === 'simple'));

      if (shouldSelectWholeGroup && clicked?.groupId) {
        const groupMembers = project.parts
          .filter((p) => p.groupId === clicked.groupId && !p.hidden)
          .map((p) => p.id);
        setActiveGroupEditId(null);
        setSelectedPartId(id);
        setSelectedPartIds(groupMembers.length > 0 ? groupMembers : [id]);
        return;
      }

      if (activeGroupEditId && clicked?.groupId !== activeGroupEditId) {
        setActiveGroupEditId(null);
      }
      setSelectedPartId(id);
      setSelectedPartIds([id]);
    },
    [
      multiSelectMode,
      project.parts,
      project.cabinetConfigs,
      project.timberConfigs,
      project.roofConfigs,
      selectionScope,
      uiMode,
      activeGroupEditId,
    ]
  );

  const handleDoubleClickPart = useCallback(
    (id: string) => {
      const clicked = project.parts.find((p) => p.id === id);
      if (!clicked) return;
      // Double-clicking a parametric entity opens its dedicated parametric inspector directly
      if (
        clicked.groupId &&
        (project.cabinetConfigs?.[clicked.groupId] ||
          project.timberConfigs?.[clicked.groupId] ||
          project.roofConfigs?.[clicked.groupId])
      ) {
        const members = project.parts
          .filter((p) => p.groupId === clicked.groupId && !p.hidden)
          .map((p) => p.id);
        setActiveGroupEditId(null);
        setSelectedPartId(members[0] ?? id);
        setSelectedPartIds(members.length > 0 ? members : [id]);
        setInspectorOpen(true);
        return;
      }
      if (clicked.groupId && selectionScope === 'group' && activeGroupEditId !== clicked.groupId) {
        setActiveGroupEditId(clicked.groupId);
        setSelectedPartId(id);
        setSelectedPartIds([id]);
        showToast('Edycja pojedynczej płyty w grupie (kliknij tło, aby wyjść)');
      }
    },
    [
      project.parts,
      project.cabinetConfigs,
      project.timberConfigs,
      project.roofConfigs,
      selectionScope,
      activeGroupEditId,
      showToast,
    ]
  );

  const handleSelectGroup = useCallback(
    (groupId: string) => {
      const members = project.parts.filter((p) => p.groupId === groupId);
      if (members.length === 0) return;
      setSelectedFastenerId(null);
      setActiveGroupEditId(null);
      setSelectedPartId(members[0].id);
      setSelectedPartIds(members.map((p) => p.id));
    },
    [project.parts]
  );

  const handleTogglePartsHidden = useCallback(
    (ids: string[], hidden: boolean) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      commitProject((prev) => ({
        ...prev,
        parts: prev.parts.map((p) => (idSet.has(p.id) ? { ...p, hidden } : p)),
      }));
      if (hidden && selectedPartId && idSet.has(selectedPartId)) {
        setSelectedPartId(null);
        setSelectedPartIds([]);
        setNudgePadOpen(false);
      }
      showToast(hidden ? `Ukryto (${ids.length})` : `Pokazano (${ids.length})`);
    },
    [commitProject, selectedPartId, showToast]
  );

  const handleTogglePartsLocked = useCallback(
    (ids: string[], locked: boolean) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      commitProject((prev) => ({
        ...prev,
        parts: prev.parts.map((p) => (idSet.has(p.id) ? { ...p, locked } : p)),
      }));
      showToast(locked ? `Zablokowano ruch (${ids.length})` : `Odblokowano (${ids.length})`);
    },
    [commitProject, showToast]
  );

  const handleSelectFastener = useCallback((id: string | null) => {
    setSelectedFastenerId(id);
    if (id) {
      setSelectedPartId(null);
      setSelectedPartIds([]);
      setInspectorOpen(false);
      setNudgePadOpen(false);
    }
  }, []);

  // Group + Multiselect aware 3D transform with LIVE relational fastener synchronization & lock respect
  const handleTransformPart = useCallback(
    (
      id: string,
      position: [number, number, number],
      rotation: [number, number, number]
    ) => {
      // Record SketchUp-style VCB baseline so the user can type an exact distance/angle + Enter immediately after drag
      const prevTarget = project.parts.find((p) => p.id === id);
      if (prevTarget && !prevTarget.locked) {
        const dx = position[0] - prevTarget.position[0];
        const dy = position[1] - prevTarget.position[1];
        const dz = position[2] - prevTarget.position[2];
        const dist = Math.hypot(dx, dy, dz);
        const drx = rotation[0] - prevTarget.rotation[0];
        const dry = rotation[1] - prevTarget.rotation[1];
        const drz = rotation[2] - prevTarget.rotation[2];
        const rotMag = Math.max(Math.abs(drx), Math.abs(dry), Math.abs(drz));

        const multiIds = selectedPartIds.includes(id) ? selectedPartIds : [id];
        const affectedParts = project.parts.filter(
          (p) => multiIds.includes(p.id) && !p.locked
        );
        const startPositions: Record<string, [number, number, number]> = {};
        const startRotations: Record<string, [number, number, number]> = {};
        for (const p of affectedParts) {
          startPositions[p.id] = [...p.position];
          startRotations[p.id] = [...p.rotation];
        }

        if (rotMag > 0.1 && dist < 1) {
          const rotAxis =
            Math.abs(dry) >= Math.abs(drx) && Math.abs(dry) >= Math.abs(drz)
              ? 'Oś Y'
              : Math.abs(drx) >= Math.abs(drz)
                ? 'Oś X'
                : 'Oś Z';
          setVcbLastAction({
            kind: 'rotate',
            partIds: affectedParts.map((p) => p.id),
            startPositions,
            startRotations,
            unitDir: [0, 1, 0],
            axisLabel: rotAxis,
            lastValue: Math.round(
              (rotAxis === 'Oś Y' ? dry : rotAxis === 'Oś X' ? drx : drz) * 10
            ) / 10,
            timestamp: Date.now(),
          });
        } else if (dist > 0.2) {
          const ux = dx / dist;
          const uy = dy / dist;
          const uz = dz / dist;
          const ax = Math.abs(ux);
          const ay = Math.abs(uy);
          const az = Math.abs(uz);
          const axisLabel =
            ax > 0.94
              ? ux >= 0
                ? 'Oś +X'
                : 'Oś -X'
              : ay > 0.94
                ? uy >= 0
                  ? 'Oś +Y'
                  : 'Oś -Y'
                : az > 0.94
                  ? uz >= 0
                    ? 'Oś +Z'
                    : 'Oś -Z'
                  : 'Wektor XYZ';
          setVcbLastAction({
            kind: 'move',
            partIds: affectedParts.map((p) => p.id),
            startPositions,
            startRotations,
            unitDir: [ux, uy, uz],
            axisLabel,
            lastValue: Math.round(dist * 10) / 10,
            timestamp: Date.now(),
          });
        }
      }

      commitProject((prev) => {
        const target = prev.parts.find((p) => p.id === id);
        if (!target || target.locked) return prev;
        const dx = position[0] - target.position[0];
        const dy = position[1] - target.position[1];
        const dz = position[2] - target.position[2];
        const multiSet = new Set(selectedPartIds.includes(id) ? selectedPartIds : [id]);
        const changedIds = new Set<string>([id]);

        const nextParts = prev.parts.map((p) => {
          if (p.id === id) {
            return { ...p, position, rotation };
          }
          const shouldCoMove = multiSet.has(p.id) && !p.locked;
          if (shouldCoMove && (dx !== 0 || dy !== 0 || dz !== 0)) {
            changedIds.add(p.id);
            return {
              ...p,
              position: [
                Math.round((p.position[0] + dx) * 10) / 10,
                Math.max(10, Math.round((p.position[1] + dy) * 10) / 10),
                Math.round((p.position[2] + dz) * 10) / 10,
              ] as [number, number, number],
            };
          }
          return p;
        });

        const synced = syncFastenersWithParts(
          prev.parts,
          nextParts,
          prev.fasteners,
          changedIds
        );

        return {
          ...prev,
          parts: nextParts,
          fasteners: synced.fasteners,
        };
      });
    },
    [commitProject, project.parts, selectedPartIds]
  );

  // Atomic batch 3D transform (whole cabinet / multi-selection rigid-body rotation & translation)
  const handleBatchTransformParts = useCallback(
    (
      updates: Array<{
        id: string;
        position: [number, number, number];
        rotation: [number, number, number];
      }>,
      parametricYawUpdate?: { groupId: string; deltaDeg: number }
    ) => {
      if (updates.length === 0) return;
      const firstUpdate = updates[0];
      const firstPrev = project.parts.find((p) => p.id === firstUpdate.id);
      if (firstPrev && !firstPrev.locked) {
        const dx = firstUpdate.position[0] - firstPrev.position[0];
        const dy = firstUpdate.position[1] - firstPrev.position[1];
        const dz = firstUpdate.position[2] - firstPrev.position[2];
        const dist = Math.hypot(dx, dy, dz);
        const startPositions: Record<string, [number, number, number]> = {};
        const startRotations: Record<string, [number, number, number]> = {};
        const affectedIds: string[] = [];
        const updateSet = new Set(updates.map((u) => u.id));
        for (const p of project.parts) {
          if (updateSet.has(p.id) && !p.locked) {
            affectedIds.push(p.id);
            startPositions[p.id] = [...p.position];
            startRotations[p.id] = [...p.rotation];
          }
        }
        if (parametricYawUpdate && Math.abs(parametricYawUpdate.deltaDeg) > 0.1) {
          setVcbLastAction({
            kind: 'rotate',
            partIds: affectedIds,
            startPositions,
            startRotations,
            unitDir: [0, 1, 0],
            axisLabel: 'Oś Y',
            lastValue: Math.round(parametricYawUpdate.deltaDeg * 10) / 10,
            timestamp: Date.now(),
          });
        } else if (dist > 0.2) {
          const ux = dx / dist;
          const uy = dy / dist;
          const uz = dz / dist;
          const axisLabel =
            Math.abs(ux) > 0.94
              ? ux >= 0
                ? 'Oś +X'
                : 'Oś -X'
              : Math.abs(uy) > 0.94
                ? uy >= 0
                  ? 'Oś +Y'
                  : 'Oś -Y'
                : Math.abs(uz) > 0.94
                  ? uz >= 0
                    ? 'Oś +Z'
                    : 'Oś -Z'
                  : 'Wektor XYZ';
          setVcbLastAction({
            kind: 'move',
            partIds: affectedIds,
            startPositions,
            startRotations,
            unitDir: [ux, uy, uz],
            axisLabel,
            lastValue: Math.round(dist * 10) / 10,
            timestamp: Date.now(),
          });
        }
      }

      commitProject((prev) => {
        const updateMap = new Map(updates.map((u) => [u.id, u]));
        const changedIds = new Set<string>();
        const nextParts = prev.parts.map((p) => {
          const u = updateMap.get(p.id);
          if (!u || p.locked) return p;
          changedIds.add(p.id);
          return {
            ...p,
            position: u.position,
            rotation: u.rotation,
          };
        });
        if (changedIds.size === 0) return prev;
        const synced = syncFastenersWithParts(
          prev.parts,
          nextParts,
          prev.fasteners,
          changedIds
        );

        let nextCabinetConfigs = prev.cabinetConfigs;
        let nextTimberConfigs = prev.timberConfigs;
        let nextRoofConfigs = prev.roofConfigs;

        if (parametricYawUpdate) {
          const { groupId, deltaDeg } = parametricYawUpdate;
          if (prev.cabinetConfigs?.[groupId]) {
            const cfg = prev.cabinetConfigs[groupId];
            nextCabinetConfigs = {
              ...prev.cabinetConfigs,
              [groupId]: {
                ...cfg,
                rotationYDeg: normalizeYawDeg((cfg.rotationYDeg ?? 0) + deltaDeg),
              },
            };
          } else if (prev.timberConfigs?.[groupId]) {
            const cfg = prev.timberConfigs[groupId];
            nextTimberConfigs = {
              ...prev.timberConfigs,
              [groupId]: {
                ...cfg,
                rotationYDeg: normalizeYawDeg((cfg.rotationYDeg ?? 0) + deltaDeg),
              },
            };
          } else if (prev.roofConfigs?.[groupId]) {
            const cfg = prev.roofConfigs[groupId];
            nextRoofConfigs = {
              ...prev.roofConfigs,
              [groupId]: {
                ...cfg,
                rotationYDeg: normalizeYawDeg((cfg.rotationYDeg ?? 0) + deltaDeg),
              },
            };
          }
        }

        return {
          ...prev,
          parts: nextParts,
          fasteners: synced.fasteners,
          cabinetConfigs: nextCabinetConfigs,
          timberConfigs: nextTimberConfigs,
          roofConfigs: nextRoofConfigs,
        };
      });
    },
    [commitProject, project.parts]
  );

  // Parametric Constraints (Mates) handlers
  const handleAddConstraints = useCallback(
    (newConstraints: PartConstraint[]) => {
      if (newConstraints.length === 0) return;
      commitProject(
        (prev) => ({
          ...prev,
          constraints: [...(prev.constraints ?? []), ...newConstraints],
        }),
        `Dodano więzy (${newConstraints.length})`
      );
      showToast(
        newConstraints.length === 1
          ? 'Dodano więz parametryczny i dopasowano element.'
          : `Dodano ${newConstraints.length} więzy parametryczne.`
      );
    },
    [commitProject, showToast]
  );

  const handleUpdateConstraint = useCallback(
    (constraintId: string, patch: Partial<PartConstraint>) => {
      commitProject(
        (prev) => ({
          ...prev,
          constraints: (prev.constraints ?? []).map((c) =>
            c.id === constraintId ? { ...c, ...patch } : c
          ),
        }),
        'Zaktualizowano więz'
      );
    },
    [commitProject]
  );

  const handleDeleteConstraint = useCallback(
    (constraintId: string) => {
      commitProject(
        (prev) => ({
          ...prev,
          constraints: (prev.constraints ?? []).filter((c) => c.id !== constraintId),
        }),
        'Usunięto więz'
      );
      showToast('Usunięto więz parametryczny.');
    },
    [commitProject, showToast]
  );

  const handleUpdateCncToolMagazine = useCallback(
    (tools: CncToolDefinition[]) => {
      commitProject(
        (prev) => ({
          ...prev,
          cncToolMagazine: tools,
        }),
        'Zaktualizowano magazyn narzędzi CNC'
      );
    },
    [commitProject]
  );

  // SketchUp/AutoCAD-style live VCB (Value Control Box) submit handler
  const handleSubmitVcb = useCallback(() => {
    const parsed = parseVcbInput(vcbBuffer);
    if (!parsed) {
      showToast('Nieprawidłowy wpis VCB (np. 1400, y200 lub 1400;0;800)');
      setVcbBuffer('');
      return;
    }

    const activeIds =
      selectedPartIds.length > 0
        ? selectedPartIds
        : selectedPartId
          ? [selectedPartId]
          : [];
    if (activeIds.length === 0) {
      setVcbBuffer('');
      return;
    }

    const useBaseline =
      vcbLastAction !== null &&
      Date.now() - vcbLastAction.timestamp < 120_000 &&
      activeIds.every((id) => Boolean(vcbLastAction.startPositions[id]));

    const isRotateMode =
      parsed.kind !== 'vector' &&
      ((useBaseline && vcbLastAction?.kind === 'rotate' && tool !== 'move') ||
        (tool === 'rotate' && (!useBaseline || vcbLastAction?.kind !== 'move')));

    let toastMsg = '';

    commitProject((prev) => {
      const activeSet = new Set(activeIds);
      const changedIds = new Set<string>();

      const nextParts = prev.parts.map((p) => {
        if (!activeSet.has(p.id) || p.locked) return p;
        changedIds.add(p.id);

        if (isRotateMode) {
          const baseRot: [number, number, number] =
            useBaseline && vcbLastAction?.startRotations[p.id]
              ? vcbLastAction.startRotations[p.id]
              : p.rotation;
          const nextRot: [number, number, number] = [...baseRot];
          if (parsed.kind === 'axis') {
            const idx = parsed.axis === 'x' ? 0 : parsed.axis === 'y' ? 1 : 2;
            nextRot[idx] = Math.round((baseRot[idx] + parsed.value) * 10) / 10;
            toastMsg = `VCB: obrót ${parsed.value}° (Oś ${parsed.axis.toUpperCase()})`;
          } else if (parsed.kind === 'scalar') {
            const idx =
              useBaseline && vcbLastAction?.axisLabel === 'Oś X'
                ? 0
                : useBaseline && vcbLastAction?.axisLabel === 'Oś Z'
                  ? 2
                  : 1;
            nextRot[idx] = Math.round((baseRot[idx] + parsed.value) * 10) / 10;
            toastMsg = `VCB: obrót ${parsed.value}° (${idx === 0 ? 'Oś X' : idx === 2 ? 'Oś Z' : 'Oś Y'})`;
          }
          return { ...p, rotation: nextRot };
        }

        const basePos: [number, number, number] =
          useBaseline && vcbLastAction?.startPositions[p.id]
            ? vcbLastAction.startPositions[p.id]
            : p.position;

        let dx = 0;
        let dy = 0;
        let dz = 0;
        if (parsed.kind === 'vector') {
          dx = parsed.dx;
          dy = parsed.dy;
          dz = parsed.dz;
          toastMsg = `VCB: przesunięto o (${dx}; ${dy}; ${dz}) mm`;
        } else if (parsed.kind === 'axis') {
          if (parsed.axis === 'x') dx = parsed.value;
          else if (parsed.axis === 'y') dy = parsed.value;
          else dz = parsed.value;
          toastMsg = `VCB: przesunięto o ${parsed.value} mm (Oś ${parsed.axis.toUpperCase()})`;
        } else {
          const dir: [number, number, number] =
            useBaseline && vcbLastAction ? vcbLastAction.unitDir : [1, 0, 0];
          dx = dir[0] * parsed.value;
          dy = dir[1] * parsed.value;
          dz = dir[2] * parsed.value;
          toastMsg = `VCB: przesunięto o ${parsed.value} mm (${useBaseline && vcbLastAction ? vcbLastAction.axisLabel : 'Oś +X'})`;
        }

        return {
          ...p,
          position: [
            Math.round((basePos[0] + dx) * 10) / 10,
            Math.max(10, Math.round((basePos[1] + dy) * 10) / 10),
            Math.round((basePos[2] + dz) * 10) / 10,
          ] as [number, number, number],
        };
      });

      if (changedIds.size === 0) return prev;
      const synced = syncFastenersWithParts(
        prev.parts,
        nextParts,
        prev.fasteners,
        changedIds
      );
      return {
        ...prev,
        parts: nextParts,
        fasteners: synced.fasteners,
      };
    }, toastMsg || 'Wpis VCB');

    setVcbBuffer('');
    if (toastMsg) showToast(toastMsg);
  }, [
    vcbBuffer,
    selectedPartIds,
    selectedPartId,
    vcbLastAction,
    tool,
    commitProject,
    showToast,
  ]);

  // Alt + Drag instant clone-and-place
  const handleCloneTransformPart = useCallback(
    (
      id: string,
      position: [number, number, number],
      rotation: [number, number, number]
    ) => {
      const src = project.parts.find((p) => p.id === id);
      if (!src) return;
      const newId = `part_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const isFromParametric = Boolean(
        src.groupId &&
          (project.cabinetConfigs?.[src.groupId] ||
            project.timberConfigs?.[src.groupId] ||
            project.roofConfigs?.[src.groupId])
      );
      const copy: FurniturePart = {
        ...structuredClone(src),
        id: newId,
        groupId: isFromParametric ? undefined : src.groupId,
        name: `${src.name} (kopia)`,
        position,
        rotation,
      };
      commitProject((prev) => ({
        ...prev,
        parts: [...prev.parts, copy],
      }));
      setSelectedPartId(newId);
      setSelectedPartIds([newId]);
      showToast(`Sklonowano (Alt+przeciągnij): ${copy.name}`);
    },
    [
      project.parts,
      project.cabinetConfigs,
      project.timberConfigs,
      project.roofConfigs,
      commitProject,
      showToast,
    ]
  );

  const handleUpdatePart = useCallback(
    (id: string, patch: Partial<FurniturePart>) => {
      let syncedSiblings = 0;
      commitProject((prev) => {
        const prevPart = prev.parts.find((p) => p.id === id);
        let nextParts = prev.parts.map((p) => (p.id === id ? { ...p, ...patch } : p));
        const nextPart = nextParts.find((p) => p.id === id);
        const affectedIds = new Set<string>([id]);

        if (nextPart?.componentDefId) {
          const prop = propagateComponentEdit(nextParts, id, prevPart, nextPart);
          if (prop.propagatedCount > 0) {
            nextParts = prop.parts;
            syncedSiblings = prop.propagatedCount;
            nextParts.forEach((p) => {
              if (p.componentDefId === nextPart.componentDefId) affectedIds.add(p.id);
            });
          }
        }

        const affectsGeometry =
          patch.width !== undefined ||
          patch.height !== undefined ||
          patch.depth !== undefined ||
          patch.position !== undefined ||
          patch.rotation !== undefined ||
          patch.customPolygon !== undefined;
        const synced = affectsGeometry
          ? syncFastenersWithParts(prev.parts, nextParts, prev.fasteners, affectedIds)
          : { fasteners: prev.fasteners };
        return {
          ...prev,
          parts: nextParts,
          fasteners: synced.fasteners,
        };
      });
      if (syncedSiblings > 0) {
        showToast(`Komponent: zaktualizowano ${syncedSiblings + 1} powiązane instancje`);
      }
    },
    [commitProject, showToast]
  );

  const handleBatchUpdateParts = useCallback(
    (
      ids: string[],
      updater: Partial<FurniturePart> | ((p: FurniturePart) => Partial<FurniturePart>)
    ) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      commitProject((prev) => {
        let affectsGeometry = false;
        const nextParts = prev.parts.map((p) => {
          if (!idSet.has(p.id)) return p;
          const patch = typeof updater === 'function' ? updater(p) : updater;
          if (
            patch.width !== undefined ||
            patch.height !== undefined ||
            patch.depth !== undefined ||
            patch.position !== undefined ||
            patch.rotation !== undefined ||
            patch.customPolygon !== undefined
          ) {
            affectsGeometry = true;
          }
          return { ...p, ...patch };
        });
        const synced = affectsGeometry
          ? syncFastenersWithParts(prev.parts, nextParts, prev.fasteners, idSet)
          : { fasteners: prev.fasteners };
        return {
          ...prev,
          parts: nextParts,
          fasteners: synced.fasteners,
        };
      });
      showToast(`Zaktualizowano ${ids.length} zaznaczonych elementów`);
    },
    [commitProject, showToast]
  );

  const handleResizePart = useCallback(
    (
      id: string,
      dims: { width: number; height: number; depth: number },
      position: [number, number, number]
    ) => {
      commitProject((prev) => {
        const target = prev.parts.find((p) => p.id === id);
        if (!target || target.locked) return prev;
        const nextParts = prev.parts.map((p) =>
          p.id === id
            ? {
                ...p,
                width: dims.width,
                height: dims.height,
                depth: dims.depth,
                position,
              }
            : p
        );
        const synced = syncFastenersWithParts(
          prev.parts,
          nextParts,
          prev.fasteners,
          new Set([id])
        );
        return {
          ...prev,
          parts: nextParts,
          fasteners: synced.fasteners,
        };
      });
    },
    [commitProject]
  );

  const handleInsertCabinet = useCallback(
    (
      newParts: FurniturePart[],
      newFasteners: Fastener[],
      groupName: string,
      config: ParametricCabinetConfig
    ) => {
      commitProject((prev) => ({
        ...prev,
        parts: [...prev.parts, ...newParts],
        fasteners: [...prev.fasteners, ...newFasteners],
        cabinetConfigs: {
          ...(prev.cabinetConfigs ?? {}),
          [groupName]: structuredClone(config),
        },
      }));
      const ids = newParts.map((p) => p.id);
      setSelectedPartIds(ids);
      setSelectedPartId(ids[0] ?? null);
      setSelectedFastenerId(null);
      setExplodedAmount(0);
      setShowFasteners(true);
      setTimeout(() => viewportRef.current?.focusAll(), 45);
      showToast(
        `Wstawiono moduł: ${groupName} (${newParts.length} płyt, ${newFasteners.length} łączników)`
      );
    },
    [commitProject, showToast]
  );

  const handleUpdateParametricCabinet = useCallback(
    (groupId: string, nextCfg: ParametricCabinetConfig) => {
      commitProject((prev) => {
        const prevCfg = prev.cabinetConfigs?.[groupId];
        const rebuilt = rebuildParametricCabinetInPlace(
          prev.parts,
          prev.fasteners,
          groupId,
          nextCfg,
          prevCfg
        );
        const newIds = rebuilt.newPartIds;
        const shiftedCount = rebuilt.shiftedNeighborsCount;
        queueMicrotask(() => {
          if (newIds.length > 0) {
            const survivedSet = new Set(newIds);
            setSelectedPartIds((curr) => {
              if (curr.length === 1 && survivedSet.has(curr[0])) return curr;
              return newIds;
            });
            setSelectedPartId((curr) => (curr && survivedSet.has(curr) ? curr : newIds[0]));
          }
          if (shiftedCount > 0) {
            showToast(
              `Przesunięto ${shiftedCount} ${
                shiftedCount === 1 ? 'sąsiednią szafkę' : 'sąsiednie szafki'
              } w ciągu`
            );
          }
        });
        return {
          ...prev,
          parts: rebuilt.parts,
          fasteners: rebuilt.fasteners,
          cabinetConfigs: {
            ...(prev.cabinetConfigs ?? {}),
            [groupId]: structuredClone(rebuilt.syncedConfig),
          },
        };
      });
      setEditingCabinetGroupId(null);
    },
    [commitProject, showToast]
  );

  const handleApplyGlobalCabinetParams = useCallback(
    (patch: GlobalCabinetParamsPatch) => {
      commitProject((prev) => {
        if (!prev.cabinetConfigs || Object.keys(prev.cabinetConfigs).length === 0) {
          return prev;
        }
        const res = applyGlobalCabinetParams(
          prev.parts,
          prev.fasteners,
          prev.cabinetConfigs,
          patch
        );
        if (res.updatedCount === 0) return prev;
        queueMicrotask(() => {
          showToast(
            `Zsynchronizowano parametry w ${res.updatedCount} ${
              res.updatedCount === 1 ? 'szafce' : 'szafkach'
            }`
          );
        });
        return {
          ...prev,
          parts: res.parts,
          fasteners: res.fasteners,
          cabinetConfigs: res.cabinetConfigs,
        };
      });
    },
    [commitProject, showToast]
  );

  const handleUpdateParametricTimber = useCallback(
    (groupId: string, nextCfg: TimberStructureConfig) => {
      commitProject((prev) => {
        const prevCfg = prev.timberConfigs?.[groupId];
        const rebuilt = rebuildTimberStructureInPlace(
          prev.parts,
          prev.fasteners,
          groupId,
          nextCfg,
          prevCfg
        );
        const newIds = rebuilt.newPartIds;
        queueMicrotask(() => {
          if (newIds.length > 0) {
            const survivedSet = new Set(newIds);
            setSelectedPartIds((curr) =>
              curr.length === 1 && survivedSet.has(curr[0]) ? curr : newIds
            );
            setSelectedPartId((curr) => (curr && survivedSet.has(curr) ? curr : newIds[0]));
          }
        });
        return {
          ...prev,
          parts: rebuilt.parts,
          fasteners: rebuilt.fasteners,
          timberConfigs: {
            ...(prev.timberConfigs ?? {}),
            [groupId]: structuredClone(rebuilt.syncedConfig),
          },
        };
      });
    },
    [commitProject]
  );

  const handleUpdateParametricRoof = useCallback(
    (groupId: string, nextCfg: StandaloneRoofConfig) => {
      commitProject((prev) => {
        const prevCfg = prev.roofConfigs?.[groupId];
        const rebuilt = rebuildStandaloneRoofInPlace(
          prev.parts,
          prev.fasteners,
          groupId,
          nextCfg,
          prevCfg
        );
        const newIds = rebuilt.newPartIds;
        queueMicrotask(() => {
          if (newIds.length > 0) {
            const survivedSet = new Set(newIds);
            setSelectedPartIds((curr) =>
              curr.length === 1 && survivedSet.has(curr[0]) ? curr : newIds
            );
            setSelectedPartId((curr) => (curr && survivedSet.has(curr) ? curr : newIds[0]));
          }
        });
        return {
          ...prev,
          parts: rebuilt.parts,
          fasteners: rebuilt.fasteners,
          roofConfigs: {
            ...(prev.roofConfigs ?? {}),
            [groupId]: structuredClone(rebuilt.syncedConfig),
          },
        };
      });
    },
    [commitProject]
  );

  const handleRefitStandaloneRoof = useCallback(
    (groupId: string) => {
      commitProject((prev) => {
        const prevCfg = prev.roofConfigs?.[groupId];
        if (!prevCfg) return prev;
        const res = refitStandaloneRoofToWalls(prev.parts, prev.fasteners, groupId, prevCfg);
        queueMicrotask(() => {
          if (!res.fitted) {
            showToast('Nie znaleziono ścian ani konstrukcji pod dachem do dopasowania');
            return;
          }
          if (res.newPartIds.length > 0) {
            setSelectedPartIds(res.newPartIds);
            setSelectedPartId(res.newPartIds[0]);
          }
          showToast(
            `Dopasowano dach do ścian (${res.syncedConfig.widthMm} × ${res.syncedConfig.depthMm} mm, Y=${res.syncedConfig.baseYMm} mm)`
          );
        });
        if (!res.fitted) return prev;
        return {
          ...prev,
          parts: res.parts,
          fasteners: res.fasteners,
          roofConfigs: {
            ...(prev.roofConfigs ?? {}),
            [groupId]: structuredClone(res.syncedConfig),
          },
        };
      });
    },
    [commitProject, showToast]
  );

  const handleInsertCabinetTemplate = useCallback(
    (cfg: ParametricCabinetConfig) => {
      const cleanCfg = structuredClone(cfg);
      const placement = computeSmartCabinetPlacement(
        cleanCfg,
        project.parts,
        selectedPartId,
        project.room,
        'auto'
      );
      const { parts, fasteners, groupId } = buildParametricCabinet(
        cleanCfg,
        placement.offsetXmm,
        placement.offsetZmm
      );
      handleInsertCabinet(parts, fasteners, groupId, cleanCfg);
    },
    [project.parts, project.room, selectedPartId, handleInsertCabinet]
  );

  const handleEditCabinetTemplate = useCallback(
    (templateId: string, cfg: ParametricCabinetConfig) => {
      setEditingCabinetGroupId(null);
      setEditingTemplate({ id: templateId, config: structuredClone(cfg) });
      setCabinetBuilderOpen(true);
    },
    []
  );

  const handleOpenParametricEditorForPart = useCallback(
    (partId?: string | null) => {
      const targetId = partId ?? selectedPartId;
      if (!targetId) return;
      const target = project.parts.find((p) => p.id === targetId);
      if (!target?.groupId || !project.cabinetConfigs?.[target.groupId]) return;
      setEditingTemplate(null);
      setEditingCabinetGroupId(target.groupId);
      setCabinetBuilderOpen(true);
    },
    [project.parts, project.cabinetConfigs, selectedPartId]
  );

  const handleSetClearanceDistance = useCallback(
    (partId: string, guide: ClearanceGuide, targetDistanceMm: number) => {
      const target = project.parts.find((p) => p.id === partId);
      if (!target) return;
      const clampedTarget = Math.max(0, Math.min(5000, Math.round(targetDistanceMm)));
      let dx = 0;
      let dy = 0;
      let dz = 0;
      if (guide.direction === 'left') dx = clampedTarget - guide.distanceMm;
      else if (guide.direction === 'right') dx = guide.distanceMm - clampedTarget;
      else if (guide.direction === 'down') dy = clampedTarget - guide.distanceMm;
      else if (guide.direction === 'up') dy = guide.distanceMm - clampedTarget;
      else if (guide.direction === 'back') dz = clampedTarget - guide.distanceMm;

      if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05 && Math.abs(dz) < 0.05) {
        showToast(`Prześwit już wynosi ${clampedTarget} mm`);
        return;
      }

      const nextPos: [number, number, number] = [
        Math.round((target.position[0] + dx) * 10) / 10,
        Math.max(5, Math.round((target.position[1] + dy) * 10) / 10),
        Math.round((target.position[2] + dz) * 10) / 10,
      ];

      if (guide.isSameGroup) {
        handleUpdatePart(partId, { position: nextPos });
      } else {
        handleTransformPart(partId, nextPos, target.rotation);
      }
      showToast(`Ustawiono prześwit: ${clampedTarget} mm (${guide.targetName})`);
    },
    [project.parts, handleUpdatePart, handleTransformPart, showToast]
  );

  const handleSmartResizeGroup = useCallback(
    (groupId: string, widthMm: number, heightMm: number, depthMm: number) => {
      commitProject((prev) => {
        const existingCfg = prev.cabinetConfigs?.[groupId];
        if (existingCfg) {
          const rebuilt = rebuildParametricCabinetInPlace(
            prev.parts,
            prev.fasteners,
            groupId,
            { ...structuredClone(existingCfg), widthMm, heightMm, depthMm },
            existingCfg
          );
          const newIds = rebuilt.newPartIds;
          queueMicrotask(() => {
            if (newIds.length > 0) {
              setSelectedPartIds(newIds);
              setSelectedPartId(newIds[0]);
            }
          });
          return {
            ...prev,
            parts: rebuilt.parts,
            fasteners: rebuilt.fasteners,
            cabinetConfigs: {
              ...(prev.cabinetConfigs ?? {}),
              [groupId]: structuredClone(rebuilt.syncedConfig),
            },
          };
        }

        const existingTimber = prev.timberConfigs?.[groupId];
        if (existingTimber) {
          const prevBounds = getGroupBoundingSizeMm(prev.parts, groupId);
          const deltaH = prevBounds ? heightMm - prevBounds.height : 0;
          const nextWallH = Math.max(250, Math.round(existingTimber.wallHeightMm + deltaH));
          const rebuilt = rebuildTimberStructureInPlace(
            prev.parts,
            prev.fasteners,
            groupId,
            {
              ...structuredClone(existingTimber),
              widthMm,
              depthMm,
              wallHeightMm: nextWallH,
            },
            existingTimber
          );
          const newIds = rebuilt.newPartIds;
          queueMicrotask(() => {
            if (newIds.length > 0) {
              setSelectedPartIds(newIds);
              setSelectedPartId(newIds[0]);
            }
          });
          return {
            ...prev,
            parts: rebuilt.parts,
            fasteners: rebuilt.fasteners,
            timberConfigs: {
              ...(prev.timberConfigs ?? {}),
              [groupId]: structuredClone(rebuilt.syncedConfig),
            },
          };
        }

        const resized = smartResizeGroup(
          prev.parts,
          prev.fasteners,
          groupId,
          widthMm,
          heightMm,
          depthMm
        );
        return {
          ...prev,
          parts: resized.parts,
          fasteners: resized.fasteners,
        };
      });
      showToast(`Przeskalowano grupę na ${widthMm} × ${heightMm} × ${depthMm} mm`);
    },
    [commitProject, showToast]
  );

  const handleAddMeasurement = useCallback(
    (seg: MeasureSegment) => {
      setMeasurements((prev) => [...prev, seg]);
      const d = Math.round(
        Math.hypot(
          seg.endMm[0] - seg.startMm[0],
          seg.endMm[1] - seg.startMm[1],
          seg.endMm[2] - seg.startMm[2]
        )
      );
      showToast(`Pomiar 3D: ${d} mm`);
    },
    [showToast]
  );

  const handleAddPart = useCallback(
    (blueprint: Omit<FurniturePart, 'id'>) => {
      const newId = `part_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const newPart: FurniturePart = {
        ...blueprint,
        id: newId,
      };
      commitProject((prev) => ({
        ...prev,
        parts: [...prev.parts, newPart],
      }));
      setSelectedPartId(newId);
      setSelectedPartIds([newId]);
      setSelectedFastenerId(null);
      setTool('move');
      setExplodedAmount(0);
      setInspectorOpen(true);
      showToast(`Dodano: ${newPart.name}`);
    },
    [commitProject, showToast]
  );

  const handleAddPartsGroup = useCallback(
    (blueprints: Omit<FurniturePart, 'id'>[], toastLabel: string) => {
      if (blueprints.length === 0) return;
      const baseTs = Date.now();
      const newParts: FurniturePart[] = blueprints.map((bp, idx) => ({
        ...bp,
        id: `part_${baseTs}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
      }));
      const newIds = newParts.map((p) => p.id);
      commitProject((prev) => ({
        ...prev,
        parts: [...prev.parts, ...newParts],
      }));
      setSelectedPartId(newIds[0]);
      setSelectedPartIds(newIds);
      setSelectedFastenerId(null);
      setActiveGroupEditId(null);
      setMultiSelectMode(false);
      setTool('move');
      setExplodedAmount(0);
      showToast(toastLabel);
    },
    [commitProject, showToast]
  );

  const handleFitPartToSpace = useCallback(
    (partId: string, axes: FitSpaceAxisMode = 'auto', clearanceMm = 0) => {
      const res = fitPartToSurroundingSpace(partId, project.parts, {
        axes,
        clearanceMm,
        room: project.room,
        alignThinAxis: true,
      });
      if (!res.fitted || !res.patch) {
        showToast(res.message);
        return;
      }
      commitProject((prev) => {
        const nextParts = prev.parts.map((p) =>
          p.id === partId ? { ...p, ...res.patch } : p
        );
        const synced = syncFastenersWithParts(
          prev.parts,
          nextParts,
          prev.fasteners,
          new Set([partId])
        );
        return {
          ...prev,
          parts: nextParts,
          fasteners: synced.fasteners,
        };
      });
      setLastFitAction(null);
      if (res.cavityAlternatives && res.cavityAlternatives.length > 1) {
        setCavityCycleState({
          partId,
          activeIndex: 0,
          options: res.cavityAlternatives,
        });
      } else {
        setCavityCycleState(null);
      }
      showToast(res.message);
    },
    [commitProject, project.parts, project.room, showToast]
  );

  const handleCycleCavityAlternative = useCallback(() => {
    if (!cavityCycleState || cavityCycleState.options.length < 2) return;
    const nextIdx = (cavityCycleState.activeIndex + 1) % cavityCycleState.options.length;
    const chosen = cavityCycleState.options[nextIdx];
    const targetId = cavityCycleState.partId;
    commitProject((prev) => {
      const nextParts = prev.parts.map((p) =>
        p.id === targetId ? { ...p, ...chosen.patch } : p
      );
      const synced = syncFastenersWithParts(
        prev.parts,
        nextParts,
        prev.fasteners,
        new Set([targetId])
      );
      return {
        ...prev,
        parts: nextParts,
        fasteners: synced.fasteners,
      };
    });
    setCavityCycleState({
      ...cavityCycleState,
      activeIndex: nextIdx,
    });
    showToast(
      `Luka ${nextIdx + 1}/${cavityCycleState.options.length}: ${chosen.label} (${chosen.worldSize.width} × ${chosen.worldSize.height} × ${chosen.worldSize.depth} mm)`
    );
  }, [cavityCycleState, commitProject, showToast]);

  const applyFitToTarget = useCallback(
    (
      sourcePartId: string,
      targetPartId: string,
      mode: FitTargetMode,
      scope: FitTargetScope,
      clearanceMm: number,
      faceNormal?: [number, number, number],
      flipSide = false
    ) => {
      const res = fitPartToTarget(sourcePartId, targetPartId, project.parts, {
        mode,
        scope,
        clearanceMm,
        faceNormal,
        flipSide,
      });
      if (!res.fitted || !res.patch) {
        showToast(res.message);
        return;
      }
      commitProject((prev) => {
        const nextParts = prev.parts.map((p) =>
          p.id === sourcePartId ? { ...p, ...res.patch } : p
        );
        const synced = syncFastenersWithParts(
          prev.parts,
          nextParts,
          prev.fasteners,
          new Set([sourcePartId])
        );
        return {
          ...prev,
          parts: nextParts,
          fasteners: synced.fasteners,
        };
      });
      if (mode !== 'inner_cavity' && res.resolvedAxis && res.resolvedSign) {
        const resolvedNormal: [number, number, number] = [
          res.resolvedAxis === 'x' ? res.resolvedSign : 0,
          res.resolvedAxis === 'y' ? res.resolvedSign : 0,
          res.resolvedAxis === 'z' ? res.resolvedSign : 0,
        ];
        setLastFitAction({
          sourcePartId,
          targetPartId,
          mode,
          scope,
          faceNormal: resolvedNormal,
          clearanceMm,
        });
        setCavityCycleState(null);
      } else {
        setLastFitAction(null);
        if (res.cavityAlternatives && res.cavityAlternatives.length > 1) {
          setCavityCycleState({
            partId: sourcePartId,
            activeIndex: 0,
            options: res.cavityAlternatives,
          });
        } else {
          setCavityCycleState(null);
        }
      }
      setFitPickState(null);
      showToast(res.message);
    },
    [commitProject, project.parts, showToast]
  );

  const handleStartFitTargetPick = useCallback(
    (
      partId: string,
      mode: FitTargetMode = 'surface_cover',
      scope: FitTargetScope = 'group',
      clearanceMm = 0
    ) => {
      const src = project.parts.find((p) => p.id === partId);
      if (!src) return;
      if (src.kind === 'appliance') {
        showToast('Urządzenia AGD mają stałe wymiary katalogowe.');
        return;
      }
      setViewMode('3d');
      setRoomEditMode(false);
      setContextMenu(null);
      setInspectorOpen(false);
      setLeftDrawerMode(null);
      setFitPickState({ sourcePartId: partId, mode, scope, clearanceMm });
      showToast('Kliknij ścianę, ramę lub element docelowy na ekranie 3D');
    },
    [project.parts, showToast]
  );

  const handlePickFitTarget = useCallback(
    (targetPartId: string, faceNormal: [number, number, number]) => {
      if (!fitPickState) return;
      applyFitToTarget(
        fitPickState.sourcePartId,
        targetPartId,
        fitPickState.mode,
        fitPickState.scope,
        fitPickState.clearanceMm,
        faceNormal,
        false
      );
    },
    [applyFitToTarget, fitPickState]
  );

  const handleFitPartToTargetDirect = useCallback(
    (
      partId: string,
      targetPartId: string,
      mode: FitTargetMode,
      scope: FitTargetScope,
      clearanceMm: number
    ) => {
      applyFitToTarget(partId, targetPartId, mode, scope, clearanceMm);
    },
    [applyFitToTarget]
  );

  const handleFitPartToAdjacentSurface = useCallback(
    (partId: string, clearanceMm = 0) => {
      const res = fitPartToAdjacentSurface(partId, project.parts, clearanceMm);
      if (!res.fitted || !res.patch) {
        showToast(res.message);
        return;
      }
      commitProject((prev) => {
        const nextParts = prev.parts.map((p) =>
          p.id === partId ? { ...p, ...res.patch } : p
        );
        const synced = syncFastenersWithParts(
          prev.parts,
          nextParts,
          prev.fasteners,
          new Set([partId])
        );
        return {
          ...prev,
          parts: nextParts,
          fasteners: synced.fasteners,
        };
      });
      if (res.targetPartIds?.[0] && res.resolvedAxis && res.resolvedSign) {
        const resolvedNormal: [number, number, number] = [
          res.resolvedAxis === 'x' ? res.resolvedSign : 0,
          res.resolvedAxis === 'y' ? res.resolvedSign : 0,
          res.resolvedAxis === 'z' ? res.resolvedSign : 0,
        ];
        setLastFitAction({
          sourcePartId: partId,
          targetPartId: res.targetPartIds[0],
          mode: 'surface_cover',
          scope: 'group',
          faceNormal: resolvedNormal,
          clearanceMm,
        });
      }
      showToast(res.message);
    },
    [commitProject, project.parts, showToast]
  );

  const handleFlipLastFitSide = useCallback(() => {
    if (!lastFitAction) return;
    const flippedNormal: [number, number, number] = [
      -lastFitAction.faceNormal[0],
      -lastFitAction.faceNormal[1],
      -lastFitAction.faceNormal[2],
    ];
    applyFitToTarget(
      lastFitAction.sourcePartId,
      lastFitAction.targetPartId,
      lastFitAction.mode,
      lastFitAction.scope,
      lastFitAction.clearanceMm,
      flippedNormal,
      false
    );
  }, [applyFitToTarget, lastFitAction]);

  const handleFillSelectedCavity = useCallback(
    (materialId: MaterialId) => {
      const selParts = project.parts.filter((p) => selectedPartIds.includes(p.id));
      const cavity = detectInnerCavityOfParts(selParts);
      if (!cavity) {
        showToast('Nie wykryto zamkniętej luki w zaznaczonych elementach');
        return;
      }
      const meta = getMaterialMeta(materialId);
      // Match frame thickness for insulation/infill or clamp to sensible board thickness for thin panels
      const useFrameThickness =
        materialId === 'styrofoam_eps' ||
        materialId === 'mineral_wool' ||
        cavity.frameThicknessMm <= 60;
      const thick = useFrameThickness
        ? cavity.frameThicknessMm
        : Math.min(cavity.frameThicknessMm, meta.defaultThicknessMm);

      const width = cavity.plane === 'zy' ? thick : cavity.width;
      const height = cavity.plane === 'xz' ? thick : cavity.height;
      const depth = cavity.plane === 'xy' ? thick : cavity.depth;

      const sharedGroupIds = new Set(selParts.map((p) => p.groupId).filter(Boolean));
      const inheritedGroupId =
        sharedGroupIds.size === 1 && !project.cabinetConfigs?.[Array.from(sharedGroupIds)[0]!]
          ? Array.from(sharedGroupIds)[0]
          : undefined;

      const newId = `part_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const newPart: FurniturePart = {
        id: newId,
        name: `Wypełnienie (${meta.shortName})`,
        kind: 'panel',
        materialId,
        width: Math.max(10, Math.round(width)),
        height: Math.max(10, Math.round(height)),
        depth: Math.max(10, Math.round(depth)),
        position: cavity.position,
        rotation: [0, 0, 0],
        groupId: inheritedGroupId,
      };
      commitProject((prev) => ({
        ...prev,
        parts: [...prev.parts, newPart],
      }));
      setSelectedPartId(newId);
      setSelectedPartIds([newId]);
      setActiveGroupEditId(inheritedGroupId ?? null);
      setMultiSelectMode(false);
      showToast(
        `Wypełniono lukę: ${meta.shortName} (${newPart.width}×${newPart.height}×${newPart.depth} mm)`
      );
    },
    [commitProject, project.cabinetConfigs, project.parts, selectedPartIds, showToast]
  );

  const handleDuplicatePart = useCallback(
    (id: string) => {
      const idsToCopy =
        selectedPartIds.length > 1 && selectedPartIds.includes(id)
          ? selectedPartIds
          : [id];

      commitProject((prev) => {
        const srcParts = idsToCopy
          .map((srcId) => prev.parts.find((p) => p.id === srcId))
          .filter((p): p is FurniturePart => Boolean(p));
        if (srcParts.length === 0) return prev;

        // Detect if user is duplicating whole group(s) (parametric OR regular custom/wall groups)
        const parametricGroupIds = new Set<string>([
          ...Object.keys(prev.cabinetConfigs ?? {}),
          ...Object.keys(prev.timberConfigs ?? {}),
          ...Object.keys(prev.roofConfigs ?? {}),
        ]);

        const srcGroupId = srcParts[0]?.groupId;
        const allSameGroup =
          Boolean(srcGroupId) && srcParts.every((p) => p.groupId === srcGroupId);
        const totalInSrcGroup = allSameGroup
          ? prev.parts.filter((p) => p.groupId === srcGroupId).length
          : 0;
        const isWholeGroup = allSameGroup && srcParts.length === totalInSrcGroup;

        const srcCabinetCfg =
          isWholeGroup && srcGroupId ? prev.cabinetConfigs?.[srcGroupId] : undefined;
        const srcTimberCfg =
          isWholeGroup && srcGroupId ? prev.timberConfigs?.[srcGroupId] : undefined;
        const srcRoofCfg =
          isWholeGroup && srcGroupId ? prev.roofConfigs?.[srcGroupId] : undefined;
        const isWholeParametricGroup = Boolean(srcCabinetCfg || srcTimberCfg || srcRoofCfg);

        const suffix = Math.random().toString(36).slice(2, 5);
        const groupIdRemap = resolveDuplicatedGroupIdMap(
          srcParts,
          prev.parts,
          parametricGroupIds,
          suffix
        );
        const newGroupId = srcGroupId ? groupIdRemap.get(srcGroupId) : undefined;
        const oldHash = srcGroupId ? hashGroupId(srcGroupId) : '';
        const newHash = newGroupId ? hashGroupId(newGroupId) : '';

        const idMap = new Map<string, string>();
        const copies: FurniturePart[] = [];
        const offsetX = 60;
        const offsetZ = 60;

        for (let i = 0; i < srcParts.length; i++) {
          const src = srcParts[i];
          const remappedGroupId = src.groupId ? groupIdRemap.get(src.groupId) : undefined;
          let newId = `part_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`;
          if (isWholeParametricGroup && newGroupId && oldHash && newHash) {
            for (const prefix of ['p_', 't_', 'r_'] as const) {
              const oldPref = `${prefix}${oldHash}__`;
              if (src.id.startsWith(oldPref)) {
                newId = `${prefix}${newHash}__${src.id.slice(oldPref.length)}`;
                break;
              }
            }
          }
          idMap.set(src.id, newId);

          copies.push({
            ...structuredClone(src),
            id: newId,
            // CRITICAL: Never reuse the original src.groupId — whole groups get a brand-new unique groupId,
            // and single/partial copies become independent ungrouped elements!
            groupId: remappedGroupId,
            name: remappedGroupId ? src.name : `${src.name} (kopia)`,
            position: [src.position[0] + offsetX, src.position[1], src.position[2] + offsetZ],
          });
        }

        // Duplicate internal fasteners whenever duplicating whole groups or multi-part assemblies
        const copiedFasteners: Fastener[] = [];
        if (copies.length > 1 || isWholeParametricGroup) {
          for (let i = 0; i < prev.fasteners.length; i++) {
            const f = prev.fasteners[i];
            const mappedPartId = idMap.get(f.partId);
            if (!mappedPartId) continue;
            if (f.targetPartId && !idMap.has(f.targetPartId)) continue;
            copiedFasteners.push({
              ...structuredClone(f),
              id: `f_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`,
              partId: mappedPartId,
              targetPartId: f.targetPartId ? idMap.get(f.targetPartId) : undefined,
            });
          }
        }

        const nextCabinetConfigs =
          srcCabinetCfg && newGroupId
            ? {
                ...(prev.cabinetConfigs ?? {}),
                [newGroupId]: {
                  ...structuredClone(srcCabinetCfg),
                  name: `${srcCabinetCfg.name} (kopia)`,
                },
              }
            : prev.cabinetConfigs;

        const nextTimberConfigs =
          srcTimberCfg && newGroupId
            ? {
                ...(prev.timberConfigs ?? {}),
                [newGroupId]: {
                  ...structuredClone(srcTimberCfg),
                  name: `${srcTimberCfg.name} (kopia)`,
                },
              }
            : prev.timberConfigs;

        const nextRoofConfigs =
          srcRoofCfg && newGroupId
            ? {
                ...(prev.roofConfigs ?? {}),
                [newGroupId]: {
                  ...structuredClone(srcRoofCfg),
                  centerXMm: srcRoofCfg.centerXMm + offsetX,
                  centerZMm: srcRoofCfg.centerZMm + offsetZ,
                },
              }
            : prev.roofConfigs;

        const newIds = copies.map((c) => c.id);
        const toastMsg = srcCabinetCfg
          ? `Zduplikowano szafkę parametryczną: ${srcCabinetCfg.name}`
          : srcTimberCfg
            ? `Zduplikowano konstrukcję: ${srcTimberCfg.name}`
            : srcRoofCfg
              ? 'Zduplikowano dach parametryczny'
              : isWholeGroup && newGroupId
                ? `Zduplikowano grupę jako osobną kopię (${copies.length} elem.)`
                : copies.length > 1
                  ? `Zduplikowano ${copies.length} elementów`
                  : 'Zduplikowano element';

        queueMicrotask(() => {
          setSelectedPartIds(newIds);
          setSelectedPartId(newIds[0] ?? null);
          showToast(toastMsg);
        });

        return {
          ...prev,
          parts: [...prev.parts, ...copies],
          fasteners: [...prev.fasteners, ...copiedFasteners],
          cabinetConfigs: nextCabinetConfigs,
          timberConfigs: nextTimberConfigs,
          roofConfigs: nextRoofConfigs,
        };
      });
    },
    [selectedPartIds, commitProject, showToast]
  );

  const handleMirrorPart = useCallback(
    (id: string, asDuplicate: boolean) => {
      const src = project.parts.find((p) => p.id === id);
      if (!src) return;
      const mirrored = mirrorPartX(src, 0, asDuplicate);
      if (asDuplicate) {
        commitProject((prev) => ({
          ...prev,
          parts: [...prev.parts, mirrored],
        }));
        setSelectedPartId(mirrored.id);
        setSelectedPartIds([mirrored.id]);
        showToast('Utworzono lustrzaną kopię elementu');
      } else {
        commitProject((prev) => {
          const nextParts = prev.parts.map((p) => (p.id === id ? mirrored : p));
          const synced = syncFastenersWithParts(
            prev.parts,
            nextParts,
            prev.fasteners,
            new Set([id])
          );
          return {
            ...prev,
            parts: nextParts,
            fasteners: synced.fasteners,
          };
        });
        showToast('Odbito element lustrzanie');
      }
    },
    [project.parts, commitProject, showToast]
  );

  const handleDistributeShelves = useCallback(
    (id: string, count: number, spanHeightMm: number) => {
      const src = project.parts.find((p) => p.id === id);
      if (!src) return;
      const { newParts, clearanceMm } = createEvenShelfArray(src, count, spanHeightMm);
      commitProject((prev) => ({
        ...prev,
        parts: [...prev.parts, ...newParts],
      }));
      showToast(`Dodano ${newParts.length} półek · prześwit w świetle: ${clearanceMm} mm`);
    },
    [project.parts, commitProject, showToast]
  );

  const handleDeleteParts = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const toRemove = new Set(ids);
      commitProject((prev) => {
        const nextParts = prev.parts.filter((p) => !toRemove.has(p.id));
        const pruned = pruneOrphanedParametricConfigs(
          nextParts,
          prev.cabinetConfigs,
          prev.timberConfigs,
          prev.roofConfigs
        );
        return {
          ...prev,
          parts: nextParts,
          fasteners: prev.fasteners.filter(
            (f) => !toRemove.has(f.partId) && !(f.targetPartId && toRemove.has(f.targetPartId))
          ),
          cabinetConfigs: pruned.cabinetConfigs,
          timberConfigs: pruned.timberConfigs,
          roofConfigs: pruned.roofConfigs,
        };
      });
      if (selectedPartId && toRemove.has(selectedPartId)) {
        setSelectedPartId(null);
        setSelectedPartIds([]);
        setInspectorOpen(false);
        setNudgePadOpen(false);
      }
      showToast(
        toRemove.size > 1 ? `Usunięto ${toRemove.size} elementów` : 'Usunięto element'
      );
    },
    [commitProject, selectedPartId, showToast]
  );

  const handleDeletePart = useCallback(
    (id: string) => {
      const ids =
        selectedPartIds.length > 1 && selectedPartIds.includes(id)
          ? selectedPartIds
          : [id];
      handleDeleteParts(ids);
    },
    [selectedPartIds, handleDeleteParts]
  );

  const handlePlaceFastener = useCallback(
    (
      partId: string,
      localPosition: [number, number, number],
      localNormal: [number, number, number],
      overrideType?: ScrewType,
      targetPartId?: string
    ) => {
      const usedType = overrideType ?? activeScrewType;
      commitProject((prev) => {
        const rawF: Fastener = {
          id: `f_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          partId,
          type: usedType,
          localPosition,
          localNormal,
          targetPartId,
        };
        const bound = bindFastenerToJoint(rawF, prev.parts);
        return {
          ...prev,
          fasteners: [...prev.fasteners, bound],
        };
      });
      setShowFasteners(true);
      if (overrideType && overrideType !== activeScrewType) {
        showToast(`Dobrano ${SCREW_MAP[overrideType].shortName}, aby idealnie złapał drugą płytę`);
      }
    },
    [activeScrewType, commitProject, showToast]
  );

  const handleDeleteFastener = useCallback(
    (id: string) => {
      commitProject((prev) => ({
        ...prev,
        fasteners: prev.fasteners.filter((f) => f.id !== id),
      }));
      if (selectedFastenerId === id) {
        setSelectedFastenerId(null);
      }
    },
    [commitProject, selectedFastenerId]
  );

  const handleClearPartFasteners = useCallback(
    (partId: string) => {
      commitProject((prev) => ({
        ...prev,
        fasteners: prev.fasteners.filter((f) => f.partId !== partId),
      }));
    },
    [commitProject]
  );

  const handleAutoFasteners = useCallback(
    (filterPartId?: string) => {
      const detected = autoDetectJointFasteners(
        project.parts,
        project.fasteners,
        activeScrewType,
        filterPartId
      );
      if (detected.length === 0) {
        showToast('Nie znaleziono nowych połączeń stykających się płyt');
        return;
      }
      commitProject((prev) => ({
        ...prev,
        fasteners: [...prev.fasteners, ...detected],
      }));
      setShowFasteners(true);
      showToast(
        filterPartId
          ? `Wkręcono ${detected.length} łączników w styki tej płyty`
          : `Dodano automatycznie ${detected.length} łączników na stykach`
      );
    },
    [project.parts, project.fasteners, activeScrewType, commitProject, showToast]
  );

  const handleNudgeSelected = useCallback(
    (dx: number, dy: number, dz: number) => {
      if (!selectedPartId) return;
      const target = project.parts.find((p) => p.id === selectedPartId);
      if (!target) return;
      if (target.locked) {
        showToast('Element jest zablokowany — odblokuj, aby przesunąć');
        return;
      }
      handleTransformPart(
        target.id,
        [
          Math.round((target.position[0] + dx) * 10) / 10,
          Math.max(10, Math.round((target.position[1] + dy) * 10) / 10),
          Math.round((target.position[2] + dz) * 10) / 10,
        ],
        target.rotation
      );
    },
    [selectedPartId, project.parts, handleTransformPart, showToast]
  );

  // Group-aware 3-axis quaternion rotation around shared 3D center (works for whole cabinets AND single kantówki!)
  const handleRotateSelectedAxis = useCallback(
    (axis: 'x' | 'y' | 'z', deltaDeg: number, explicitPartId?: string) => {
      const anchorId = explicitPartId ?? selectedPartId;
      if (!anchorId) return;
      const ids =
        selectedPartIds.length > 1 && selectedPartIds.includes(anchorId)
          ? selectedPartIds
          : [anchorId];
      const targets = project.parts.filter((p) => ids.includes(p.id) && !p.locked);
      if (targets.length === 0) {
        showToast('Element jest zablokowany — odblokuj, aby obrócić');
        return;
      }

      const axisVec =
        axis === 'x'
          ? new THREE.Vector3(1, 0, 0)
          : axis === 'y'
            ? new THREE.Vector3(0, 1, 0)
            : new THREE.Vector3(0, 0, 1);
      const qDelta = new THREE.Quaternion().setFromAxisAngle(
        axisVec,
        THREE.MathUtils.degToRad(deltaDeg)
      );

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const p of targets) {
        const b = getPartWorldBox(p);
        minX = Math.min(minX, b.minX);
        maxX = Math.max(maxX, b.maxX);
        minY = Math.min(minY, b.minY);
        maxY = Math.max(maxY, b.maxY);
        minZ = Math.min(minZ, b.minZ);
        maxZ = Math.max(maxZ, b.maxZ);
      }
      const center = new THREE.Vector3(
        (minX + maxX) / 2,
        (minY + maxY) / 2,
        (minZ + maxZ) / 2
      );

      const normalizeDeg = (rad: number) => {
        let deg = THREE.MathUtils.radToDeg(rad);
        deg = ((deg % 360) + 360) % 360;
        if (deg > 180) deg -= 360;
        const r = Math.round(deg * 10) / 10;
        return Math.abs(r - Math.round(r)) < 0.08 ? Math.round(r) : r;
      };

      const rawUpdates = targets.map((p) => {
        const rel = new THREE.Vector3(
          p.position[0] - center.x,
          p.position[1] - center.y,
          p.position[2] - center.z
        ).applyQuaternion(qDelta);

        const qCurr = new THREE.Quaternion().setFromEuler(
          new THREE.Euler(
            THREE.MathUtils.degToRad(p.rotation[0]),
            THREE.MathUtils.degToRad(p.rotation[1]),
            THREE.MathUtils.degToRad(p.rotation[2]),
            'XYZ'
          )
        );
        const qNext = qDelta.clone().multiply(qCurr);
        const eNext = new THREE.Euler().setFromQuaternion(qNext, 'XYZ');

        return {
          id: p.id,
          position: [
            Math.round((center.x + rel.x) * 10) / 10,
            Math.round((center.y + rel.y) * 10) / 10,
            Math.round((center.z + rel.z) * 10) / 10,
          ] as [number, number, number],
          rotation: [
            normalizeDeg(eNext.x),
            normalizeDeg(eNext.y),
            normalizeDeg(eNext.z),
          ] as [number, number, number],
        };
      });

      // Floor safety: lift cleanly if tilting/rotating pushes any corner below Y = 0
      let minAfterY = Infinity;
      for (const u of rawUpdates) {
        const orig = targets.find((t) => t.id === u.id);
        if (!orig) continue;
        const box = getPartWorldBox({ ...orig, position: u.position, rotation: u.rotation });
        minAfterY = Math.min(minAfterY, box.minY);
      }
      const floorLift = Number.isFinite(minAfterY) && minAfterY < 0 ? -minAfterY : 0;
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

      // Persist Y-axis rotation on parametric config when rotating an entire parametric group
      let yawUpdate: { groupId: string; deltaDeg: number } | undefined;
      if (axis === 'y' && targets.length > 0) {
        const gid = targets[0]?.groupId;
        if (
          gid &&
          targets.every((t) => t.groupId === gid) &&
          (project.cabinetConfigs?.[gid] ||
            project.timberConfigs?.[gid] ||
            project.roofConfigs?.[gid])
        ) {
          const totalInGroup = project.parts.filter((p) => p.groupId === gid).length;
          if (targets.length === totalInGroup) {
            yawUpdate = { groupId: gid, deltaDeg };
          }
        }
      }

      handleBatchTransformParts(finalUpdates, yawUpdate);
      const signStr = deltaDeg > 0 ? `+${deltaDeg}°` : `${deltaDeg}°`;
      const axisUpper = axis.toUpperCase();
      showToast(
        targets.length > 1
          ? `Obrócono całość (${targets.length} elem.) o ${signStr} (${axisUpper})`
          : `Obrócono element o ${signStr} (${axisUpper})`
      );
    },
    [
      selectedPartId,
      selectedPartIds,
      project.parts,
      project.cabinetConfigs,
      project.timberConfigs,
      project.roofConfigs,
      handleBatchTransformParts,
      showToast,
    ]
  );

  // Group-aware 90-degree Y rotation around shared XZ center
  const handleRotate90Y = useCallback(
    (partId: string) => {
      handleRotateSelectedAxis('y', 90, partId);
    },
    [handleRotateSelectedAxis]
  );

  // 1-tap orientation presets for kantówki / beams / boards (Pion 0°, Poziom X ↔, Poziom Z ↕)
  const handleQuickOrientation = useCallback(
    (preset: QuickOrientationPreset) => {
      if (!selectedPartId) return;
      const ids =
        selectedPartIds.length > 1 && selectedPartIds.includes(selectedPartId)
          ? selectedPartIds
          : [selectedPartId];
      const targets = project.parts.filter((p) => ids.includes(p.id) && !p.locked);
      if (targets.length === 0) {
        showToast('Element jest zablokowany — odblokuj, aby zmienić ułożenie');
        return;
      }

      const targetRot: [number, number, number] =
        preset === 'upright'
          ? [0, 0, 0]
          : preset === 'flat_x'
            ? [0, 0, 90]
            : [90, 0, 0];

      const updates = targets.map((p) => {
        const beforeBox = getPartWorldBox(p);
        const afterBox = getPartWorldBox({ ...p, rotation: targetRot });
        // Keep the bottom resting cleanly at the same height (or floor if negative)
        const liftY =
          beforeBox.minY <= 2
            ? -afterBox.minY
            : afterBox.minY < 0
              ? -afterBox.minY
              : 0;
        return {
          id: p.id,
          position: [
            p.position[0],
            Math.round((p.position[1] + liftY) * 10) / 10,
            p.position[2],
          ] as [number, number, number],
          rotation: targetRot,
        };
      });

      handleBatchTransformParts(updates);
      showToast(
        preset === 'upright'
          ? 'Ustawiono pionowo (0°)'
          : preset === 'flat_x'
            ? 'Położono poziomo wzdłuż osi X (↔)'
            : 'Położono poziomo wzdłuż osi Z (↕)'
      );
    },
    [selectedPartId, selectedPartIds, project.parts, handleBatchTransformParts, showToast]
  );

  // 1-tap Magnetic Flush Snap ("Dosuń na styk" — 0 mm gap to nearest element or room wall!)
  const handleSnapSelectedToNeighbor = useCallback(
    (dir: SnapNeighborDir) => {
      if (!selectedPartId) return;
      const ids =
        selectedPartIds.length > 1 && selectedPartIds.includes(selectedPartId)
          ? selectedPartIds
          : [selectedPartId];
      const targets = project.parts.filter((p) => ids.includes(p.id) && !p.locked);
      if (targets.length === 0) {
        showToast('Element jest zablokowany — odblokuj, aby dosunąć');
        return;
      }
      const targetIdSet = new Set(targets.map((p) => p.id));

      let selMinX = Infinity;
      let selMaxX = -Infinity;
      let selMinY = Infinity;
      let selMaxY = -Infinity;
      let selMinZ = Infinity;
      let selMaxZ = -Infinity;
      for (const p of targets) {
        const b = getPartWorldBox(p);
        selMinX = Math.min(selMinX, b.minX);
        selMaxX = Math.max(selMaxX, b.maxX);
        selMinY = Math.min(selMinY, b.minY);
        selMaxY = Math.max(selMaxY, b.maxY);
        selMinZ = Math.min(selMinZ, b.minZ);
        selMaxZ = Math.max(selMaxZ, b.maxZ);
      }

      const others = project.parts
        .filter((p) => !targetIdSet.has(p.id) && !p.hidden)
        .map((p) => ({ part: p, box: getPartWorldBox(p) }));

      const overlap1D = (a1: number, a2: number, b1: number, b2: number, tol = 25) =>
        Math.min(a2, b2) - Math.max(a1, b1) > -tol;

      let bestDelta: number | null = null;
      let bestDist = Infinity;
      let bestLabel = '';

      const considerCandidate = (delta: number, label: string, aligned: boolean) => {
        const dist = Math.abs(delta);
        if (dist < 0.2) return; // already flush
        // Strongly prefer neighbors that overlap in perpendicular axes
        const weightedDist = aligned ? dist : dist + 10000;
        if (weightedDist < bestDist) {
          bestDist = weightedDist;
          bestDelta = delta;
          bestLabel = label;
        }
      };

      const room = project.room;
      const roomHalfW = room?.enabled ? room.widthMm / 2 : 0;
      const roomBackZ = room?.enabled ? -room.depthMm / 2 : 0;
      const roomFrontZ = room?.enabled ? room.depthMm / 2 : 0;

      if (dir === 'left') {
        for (const { part, box } of others) {
          if (box.maxX <= selMinX + 2) {
            const aligned =
              overlap1D(selMinY, selMaxY, box.minY, box.maxY) &&
              overlap1D(selMinZ, selMaxZ, box.minZ, box.maxZ);
            considerCandidate(box.maxX - selMinX, part.name, aligned);
          }
        }
        if (room?.enabled && -roomHalfW <= selMinX + 2) {
          considerCandidate(-roomHalfW - selMinX, 'ściany lewej', true);
        }
      } else if (dir === 'right') {
        for (const { part, box } of others) {
          if (box.minX >= selMaxX - 2) {
            const aligned =
              overlap1D(selMinY, selMaxY, box.minY, box.maxY) &&
              overlap1D(selMinZ, selMaxZ, box.minZ, box.maxZ);
            considerCandidate(box.minX - selMaxX, part.name, aligned);
          }
        }
        if (room?.enabled && roomHalfW >= selMaxX - 2) {
          considerCandidate(roomHalfW - selMaxX, 'ściany prawej', true);
        }
      } else if (dir === 'back') {
        for (const { part, box } of others) {
          if (box.maxZ <= selMinZ + 2) {
            const aligned =
              overlap1D(selMinX, selMaxX, box.minX, box.maxX) &&
              overlap1D(selMinY, selMaxY, box.minY, box.maxY);
            considerCandidate(box.maxZ - selMinZ, part.name, aligned);
          }
        }
        if (room?.enabled && roomBackZ <= selMinZ + 2) {
          considerCandidate(roomBackZ - selMinZ, 'ściany tylnej', true);
        }
      } else if (dir === 'front') {
        for (const { part, box } of others) {
          if (box.minZ >= selMaxZ - 2) {
            const aligned =
              overlap1D(selMinX, selMaxX, box.minX, box.maxX) &&
              overlap1D(selMinY, selMaxY, box.minY, box.maxY);
            considerCandidate(box.minZ - selMaxZ, part.name, aligned);
          }
        }
        if (room?.enabled && roomFrontZ >= selMaxZ - 2) {
          considerCandidate(roomFrontZ - selMaxZ, 'przodu pokoju', false);
        }
      } else if (dir === 'down') {
        for (const { part, box } of others) {
          if (box.maxY <= selMinY + 2) {
            const aligned =
              overlap1D(selMinX, selMaxX, box.minX, box.maxX) &&
              overlap1D(selMinZ, selMaxZ, box.minZ, box.maxZ);
            considerCandidate(box.maxY - selMinY, part.name, aligned);
          }
        }
        if (selMinY > 0.2) {
          considerCandidate(-selMinY, 'podłogi (Y = 0)', true);
        }
      } else if (dir === 'up') {
        for (const { part, box } of others) {
          if (box.minY >= selMaxY - 2) {
            const aligned =
              overlap1D(selMinX, selMaxX, box.minX, box.maxX) &&
              overlap1D(selMinZ, selMaxZ, box.minZ, box.maxZ);
            considerCandidate(box.minY - selMaxY, part.name, aligned);
          }
        }
        if (room?.enabled && room.heightMm >= selMaxY - 2) {
          considerCandidate(room.heightMm - selMaxY, 'sufitu', true);
        }
      }

      if (bestDelta === null) {
        showToast('Brak elementu w tym kierunku — element już przylega lub brak przeszkody');
        return;
      }

      const dx = dir === 'left' || dir === 'right' ? bestDelta : 0;
      const dy = dir === 'down' || dir === 'up' ? bestDelta : 0;
      const dz = dir === 'back' || dir === 'front' ? bestDelta : 0;

      const updates = targets.map((p) => ({
        id: p.id,
        position: [
          Math.round((p.position[0] + dx) * 10) / 10,
          Math.round((p.position[1] + dy) * 10) / 10,
          Math.round((p.position[2] + dz) * 10) / 10,
        ] as [number, number, number],
        rotation: p.rotation,
      }));
      handleBatchTransformParts(updates);
      showToast(`Dosunięto na styk do: ${bestLabel}`);
    },
    [selectedPartId, selectedPartIds, project.parts, project.room, handleBatchTransformParts, showToast]
  );

  const handleDropToFloor = useCallback(
    (partId: string) => {
      const target = project.parts.find((p) => p.id === partId);
      if (!target || target.locked) return;
      const ids =
        selectedPartIds.length > 1 && selectedPartIds.includes(partId)
          ? selectedPartIds
          : [partId];
      const targets = project.parts.filter((p) => ids.includes(p.id));
      let minY = Infinity;
      for (const p of targets) {
        minY = Math.min(minY, getPartWorldBox(p).minY);
      }
      if (!Number.isFinite(minY)) return;
      const nextY = Math.round((target.position[1] - minY) * 10) / 10;
      handleTransformPart(
        partId,
        [target.position[0], nextY, target.position[2]],
        target.rotation
      );
      showToast(
        targets.length > 1
          ? 'Postawiono całą grupę na podłodze (Y = 0)'
          : 'Postawiono element na podłodze (Y = 0)'
      );
    },
    [project.parts, selectedPartIds, handleTransformPart, showToast]
  );

  const handleLoadTemplate = useCallback(
    (tplProject: FurnitureProject) => {
      commitProject(() => structuredClone(tplProject));
      setSelectedPartId(null);
      setSelectedPartIds([]);
      setSelectedFastenerId(null);
      setContextMenu(null);
      setInspectorOpen(false);
      setExplodedAmount(0);
      setTimeout(() => viewportRef.current?.focusAll(), 40);
      showToast(`Wczytano szablon: ${tplProject.name}`);
    },
    [commitProject, showToast]
  );

  const handleSetCustomTexture = useCallback(
    async (id: MaterialId, rawDataUrl: string | null) => {
      const processedUrl = rawDataUrl ? await compressTextureDataUrl(rawDataUrl, 1024, 0.86) : null;
      setCustomTextures((prev) => {
        const next = { ...prev };
        if (processedUrl) next[id] = processedUrl;
        else delete next[id];
        return next;
      });
      await persistCustomTexture(id, processedUrl);
      showToast(
        processedUrl
          ? 'Zapisano własną teksturę (pamięć lokalna)'
          : 'Przywrócono domyślną teksturę'
      );
    },
    [showToast]
  );

  const handleToggleCameraProjection = useCallback(() => {
    setCameraProjection((prev) => {
      const next = prev === 'perspective' ? 'orthographic' : 'perspective';
      showToast(
        next === 'orthographic'
          ? 'Rzut ortograficzny CAD (bez zbiegu perspektywy)'
          : 'Rzut perspektywiczny 3D'
      );
      return next;
    });
  }, [showToast]);

  const handleSnapshot = useCallback(() => {
    const dataUrl = viewportRef.current?.captureSnapshot();
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${project.name.toLowerCase().replace(/\s+/g, '_')}_3d.png`;
    a.click();
    showToast('Zapisano wizualizację 3D (PNG)');
  }, [project.name, showToast]);

  const handleSnapshot4K = useCallback(() => {
    const dataUrl = viewportRef.current?.captureSnapshot({ highRes: true });
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${project.name.toLowerCase().replace(/\s+/g, '_')}_4k_studio.png`;
    a.click();
    showToast('Zapisano render Studio 4K (PNG)');
  }, [project.name, showToast]);

  const handleChangeMaterialsConfig = useCallback(
    (next: MaterialsCatalogConfig) => {
      syncCatalogMaterials(next);
      saveMaterialsConfig(next);
      setMaterialsConfig(next);
      setMaterialsVersion((v) => v + 1);
      if (cloudUser && cloudProfileReadyRef.current) {
        const ts = Date.now();
        cloudSettingsStampRef.current = ts;
        setCloudSyncStatus('syncing');
        void saveCloudWorkspaceSettings(cloudUser.uid, next, quoteSettingsRef.current, ts)
          .then(() => {
            setCloudSyncStatus('synced');
            setLastCloudSyncedAt(Date.now());
          })
          .catch((err) => {
            setCloudSyncStatus('error');
            setCloudSyncError(formatCloudError(err));
          });
      }
      showToast('Zapisano katalog płyt i cennik z hurtowni');
    },
    [cloudUser, formatCloudError, showToast]
  );

  const handleAlignSelected = useCallback(
    (mode: AlignMode) => {
      if (selectedPartIds.length < 2) return;
      commitProject((prev) => {
        const res = alignSelectedParts(prev.parts, prev.fasteners, selectedPartIds, mode);
        return { ...prev, parts: res.parts, fasteners: res.fasteners };
      });
      showToast('Wyrównano zaznaczone elementy');
    },
    [commitProject, selectedPartIds, showToast]
  );

  const handleDistributeSelected = useCallback(
    (axis: 'x' | 'y' | 'z') => {
      if (selectedPartIds.length < 3) return;
      commitProject((prev) => {
        const res = distributeSelectedParts(prev.parts, prev.fasteners, selectedPartIds, axis);
        return { ...prev, parts: res.parts, fasteners: res.fasteners };
      });
      showToast(`Rozmieszczono równomiernie w osi ${axis.toUpperCase()}`);
    },
    [commitProject, selectedPartIds, showToast]
  );

  const handleJoinSelected = useCallback(
    (mode: CarpentryJoinMode) => {
      if (selectedPartIds.length < 2) return;
      let summary = '';
      commitProject((prev) => {
        const res = joinSelectedParts(prev.parts, prev.fasteners, selectedPartIds, mode);
        summary = res.summary;
        return { ...prev, parts: res.parts, fasteners: res.fasteners };
      });
      if (summary) showToast(summary);
    },
    [commitProject, selectedPartIds, showToast]
  );

  const handleAddCornerBracket = useCallback(() => {
    if (selectedPartIds.length < 2) return;
    const res = buildCornerBracketForPair(project.parts, selectedPartIds);
    if (!res) {
      showToast('Zaznacz 2 sąsiadujące elementy, aby wstawić kątownik ciesielski');
      return;
    }
    handleAddPart(res.bracket);
    showToast(res.summary);
  }, [handleAddPart, project.parts, selectedPartIds, showToast]);

  const handleInsertTimberStructure = useCallback(
    (
      newParts: FurniturePart[],
      newFasteners: Fastener[],
      label: string,
      parametricMeta?: {
        groupId?: string;
        timberConfig?: TimberStructureConfig;
        roofConfig?: StandaloneRoofConfig;
      }
    ) => {
      if (newParts.length === 0) return;
      commitProject((prev) => ({
        ...prev,
        parts: [...prev.parts, ...newParts],
        fasteners: [...prev.fasteners, ...newFasteners],
        timberConfigs:
          parametricMeta?.groupId && parametricMeta.timberConfig
            ? {
                ...(prev.timberConfigs ?? {}),
                [parametricMeta.groupId]: structuredClone(parametricMeta.timberConfig),
              }
            : prev.timberConfigs,
        roofConfigs:
          parametricMeta?.groupId && parametricMeta.roofConfig
            ? {
                ...(prev.roofConfigs ?? {}),
                [parametricMeta.groupId]: structuredClone(parametricMeta.roofConfig),
              }
            : prev.roofConfigs,
      }));
      const ids = newParts.map((p) => p.id);
      setSelectedPartIds(ids);
      setSelectedPartId(ids[0] ?? null);
      setSelectedFastenerId(null);
      setActiveGroupEditId(null);
      setTimberModalOpen(false);
      setTimeout(() => viewportRef.current?.focusAll(), 45);
      showToast(`Wstawiono konstrukcję: ${label} (${newParts.length} elem.)`);
    },
    [commitProject, showToast]
  );

  const handleLinearArray = useCallback(
    (options: {
      axis: 'x' | 'y' | 'z';
      count: number;
      mode: 'gap' | 'span';
      gapOrSpanMm: number;
      direction: 1 | -1;
      groupResult: boolean;
    }) => {
      const ids =
        selectedPartIds.length > 0 ? selectedPartIds : selectedPartId ? [selectedPartId] : [];
      const srcParts = project.parts.filter((p) => ids.includes(p.id));
      if (srcParts.length === 0) return;
      const res = createLinearArrayOfParts(srcParts, project.fasteners, {
        axis: options.axis,
        count: options.count,
        mode: options.mode,
        gapMm: options.gapOrSpanMm,
        totalSpanMm: options.gapOrSpanMm,
        direction: options.direction,
        groupTogether: options.groupResult,
      });
      if (res.newParts.length === 0) {
        showToast(res.message);
        return;
      }
      const srcIdSet = new Set(ids);
      commitProject((prev) => ({
        ...prev,
        parts: [
          ...prev.parts.map((p) =>
            options.groupResult && res.groupId && srcIdSet.has(p.id)
              ? { ...p, groupId: res.groupId }
              : p
          ),
          ...res.newParts,
        ],
        fasteners: [...prev.fasteners, ...res.newFasteners],
      }));
      const nextIds = [...ids, ...res.newParts.map((p) => p.id)];
      setSelectedPartIds(nextIds);
      setSelectedPartId(nextIds[0] ?? null);
      showToast(res.message);
    },
    [commitProject, project.fasteners, project.parts, selectedPartId, selectedPartIds, showToast]
  );

  const handleGenerateWallCladding = useCallback(
    (
      partId: string,
      options: {
        orientation: 'horizontal' | 'vertical';
        boardWidthMm: number;
        thicknessMm: number;
        gapMm: number;
        materialId: MaterialId;
        side: 1 | -1;
      }
    ) => {
      const targetPart = project.parts.find((p) => p.id === partId);
      if (!targetPart) return;
      const boards = generateWallCladding(targetPart, {
        orientation: options.orientation,
        boardWidthMm: options.boardWidthMm,
        thicknessMm: options.thicknessMm,
        gapMm: options.gapMm,
        materialId: options.materialId,
        faceSign: options.side,
      });
      if (boards.length === 0) {
        showToast('Nie udało się wygenerować poszycia na tym elemencie');
        return;
      }
      commitProject((prev) => ({
        ...prev,
        parts: [...prev.parts, ...boards],
      }));
      const ids = boards.map((b) => b.id);
      setSelectedPartIds(ids);
      setSelectedPartId(ids[0] ?? null);
      showToast(`Dodano obicie: ${boards.length} desek / lameli`);
    },
    [commitProject, project.parts, showToast]
  );

  const handleMirrorSelectedGroup = useCallback(
    (axis: 'x' | 'z', asDuplicate: boolean) => {
      const ids =
        selectedPartIds.length > 0 ? selectedPartIds : selectedPartId ? [selectedPartId] : [];
      if (ids.length === 0) {
        showToast('Zaznacz element lub grupę do odbicia lustrzanego');
        return;
      }
      commitProject((prev) => {
        const srcTargets = prev.parts.filter((p) => ids.includes(p.id) && !p.locked);
        const srcGroupId = srcTargets[0]?.groupId;
        const isWholeGroup =
          Boolean(srcGroupId) &&
          srcTargets.every((p) => p.groupId === srcGroupId) &&
          srcTargets.length === prev.parts.filter((p) => p.groupId === srcGroupId).length;

        const next = mirrorPartsGroup(ids, prev.parts, prev.fasteners, axis, asDuplicate);

        let nextCabinetConfigs = prev.cabinetConfigs;
        let nextTimberConfigs = prev.timberConfigs;
        let nextRoofConfigs = prev.roofConfigs;

        if (isWholeGroup && srcGroupId) {
          const mirroredGid = asDuplicate
            ? next.parts.find((p) => next.selectedIds.includes(p.id))?.groupId
            : srcGroupId;

          const srcCab = prev.cabinetConfigs?.[srcGroupId];
          if (srcCab && mirroredGid) {
            const mirroredCab = mirrorCabinetConfig(srcCab, axis);
            if (asDuplicate) {
              mirroredCab.name = `${srcCab.name} (lustro)`;
            }
            nextCabinetConfigs = {
              ...(prev.cabinetConfigs ?? {}),
              [mirroredGid]: mirroredCab,
            };
          }

          const srcTimber = prev.timberConfigs?.[srcGroupId];
          if (srcTimber && asDuplicate && mirroredGid) {
            nextTimberConfigs = {
              ...(prev.timberConfigs ?? {}),
              [mirroredGid]: {
                ...structuredClone(srcTimber),
                name: `${srcTimber.name} (lustro)`,
              },
            };
          }

          const srcRoof = prev.roofConfigs?.[srcGroupId];
          if (srcRoof && asDuplicate && mirroredGid) {
            nextRoofConfigs = {
              ...(prev.roofConfigs ?? {}),
              [mirroredGid]: structuredClone(srcRoof),
            };
          }
        }

        const selIds = next.selectedIds;
        const msg = next.message;
        queueMicrotask(() => {
          if (selIds.length > 0) {
            setSelectedPartIds(selIds);
            setSelectedPartId(selIds[0]);
          }
          showToast(msg);
        });

        return {
          ...prev,
          parts: next.parts,
          fasteners: next.fasteners,
          cabinetConfigs: nextCabinetConfigs,
          timberConfigs: nextTimberConfigs,
          roofConfigs: nextRoofConfigs,
        };
      });
    },
    [commitProject, selectedPartId, selectedPartIds, showToast]
  );

  const handleApplyCarpentryJoinery = useCallback(
    (mode: CarpentryJoineryActionMode) => {
      const ids =
        selectedPartIds.length > 0 ? selectedPartIds : selectedPartId ? [selectedPartId] : [];
      if (ids.length < 2) {
        showToast('Zaznacz 2 stykające się kantówki / belki, aby wykonać złącze');
        return;
      }
      const res = applyCarpentryJoinery(ids, project.parts, mode);
      if (res.patches.size === 0 && res.addedParts.length === 0) {
        showToast(res.message);
        return;
      }
      commitProject((prev) => {
        const applied = applyCarpentryJoinery(ids, prev.parts, mode);
        const nextParts = prev.parts.map((p) => {
          const patch = applied.patches.get(p.id);
          return patch ? { ...p, ...patch } : p;
        });
        return {
          ...prev,
          parts: [...nextParts, ...applied.addedParts],
        };
      });
      if (res.addedParts.length > 0) {
        setSelectedPartId(res.addedParts[0].id);
        setSelectedPartIds([res.addedParts[0].id]);
      }
      showToast(res.message);
    },
    [commitProject, project.parts, selectedPartId, selectedPartIds, showToast]
  );

  const handleStartP2PMove = useCallback(() => {
    const ids =
      selectedPartIds.length > 0 ? selectedPartIds : selectedPartId ? [selectedPartId] : [];
    if (ids.length === 0) {
      showToast('Najpierw zaznacz element lub grupę do przesunięcia pkt→pkt');
      return;
    }
    setFitPickState(null);
    setRoofTrimPickIds(null);
    setRegionState((curr) => ({
      ...curr,
      phase: 'idle',
      pointA: null,
      normalA: null,
      polyPoints: [],
      polyNormals: [],
      polyHitPartIds: [],
      region: null,
      preselectedPartId: null,
    }));
    setInspectorOpen(false);
    setP2PMoveState({ partIds: ids, anchorMm: null });
    showToast('Tryb Pkt→Pkt: kliknij punkt bazowy A (OSNAP narożnika / krawędzi)');
  }, [selectedPartId, selectedPartIds, showToast]);

  const handlePickP2PPoint = useCallback(
    (worldMm: [number, number, number]) => {
      if (!p2pMoveState) return;
      if (!p2pMoveState.anchorMm) {
        setP2PMoveState({ ...p2pMoveState, anchorMm: worldMm });
        showToast('Punkt bazowy A zapisany — teraz kliknij punkt docelowy B w 3D');
        return;
      }
      const [ax, ay, az] = p2pMoveState.anchorMm;
      const dx = Math.round((worldMm[0] - ax) * 10) / 10;
      const dy = Math.round((worldMm[1] - ay) * 10) / 10;
      const dz = Math.round((worldMm[2] - az) * 10) / 10;
      const movedSet = new Set(p2pMoveState.partIds);
      commitProject((prev) => {
        const nextParts = prev.parts.map((p) => {
          if (!movedSet.has(p.id) || p.locked) return p;
          return {
            ...p,
            position: [
              Math.round((p.position[0] + dx) * 10) / 10,
              Math.round((p.position[1] + dy) * 10) / 10,
              Math.round((p.position[2] + dz) * 10) / 10,
            ] as [number, number, number],
          };
        });
        const synced = syncFastenersWithParts(prev.parts, nextParts, prev.fasteners, movedSet);
        return { ...prev, parts: nextParts, fasteners: synced.fasteners };
      });
      setP2PMoveState(null);
      showToast(`Przesunięto pkt→pkt (ΔX ${dx}, ΔY ${dy}, ΔZ ${dz} mm)`);
    },
    [commitProject, p2pMoveState, showToast]
  );

  const handleStartRoofTrimPick = useCallback(() => {
    const ids =
      selectedPartIds.length > 0 ? selectedPartIds : selectedPartId ? [selectedPartId] : [];
    if (ids.length === 0) {
      showToast('Zaznacz pionowe słupki, ściany lub deski do przycięcia pod dach');
      return;
    }
    setFitPickState(null);
    setP2PMoveState(null);
    setRegionState((curr) => ({
      ...curr,
      phase: 'idle',
      pointA: null,
      normalA: null,
      polyPoints: [],
      polyNormals: [],
      polyHitPartIds: [],
      region: null,
      preselectedPartId: null,
    }));
    setInspectorOpen(false);
    setRoofTrimPickIds(ids);
    showToast('Kliknij pochyłą połać dachu lub krokiew, do której przyciąć elementy');
  }, [selectedPartId, selectedPartIds, showToast]);

  const handlePickRoofTrimPart = useCallback(
    (roofPartId: string) => {
      if (!roofTrimPickIds || roofTrimPickIds.length === 0) return;
      const res = trimPartsToRoofPlane(roofTrimPickIds, roofPartId, project.parts);
      if (res.trimmedCount === 0) {
        showToast(res.message);
        return;
      }
      commitProject((prev) => {
        const applied = trimPartsToRoofPlane(roofTrimPickIds, roofPartId, prev.parts);
        return {
          ...prev,
          parts: prev.parts.map((p) => {
            const patch = applied.patches.get(p.id);
            return patch ? { ...p, ...patch } : p;
          }),
        };
      });
      setRoofTrimPickIds(null);
      showToast(res.message);
    },
    [commitProject, project.parts, roofTrimPickIds, showToast]
  );

  const handleCloseRegionSelect = useCallback(() => {
    setRegionState((curr) => ({
      ...curr,
      phase: 'idle',
      pointA: null,
      normalA: null,
      hitPartIdA: undefined,
      polyPoints: [],
      polyNormals: [],
      polyHitPartIds: [],
      region: null,
      preselectedPartId: null,
    }));
  }, []);

  const handleStartRegionSelect = useCallback(() => {
    setFitPickState(null);
    setP2PMoveState(null);
    setRoofTrimPickIds(null);
    setInspectorOpen(false);
    setNudgePadOpen(false);
    setViewMode('3d');
    setRegionState((curr) => ({
      ...curr,
      phase: curr.shapeMode === 'polygon' ? 'pick_poly' : 'pick_a',
      pointA: null,
      normalA: null,
      hitPartIdA: undefined,
      polyPoints: [],
      polyNormals: [],
      polyHitPartIds: [],
      region: null,
      preselectedPartId: selectedPartId,
    }));
  }, [selectedPartId]);

  const handleChangeRegionShapeMode = useCallback((mode: Region3DShapeMode) => {
    setRegionState((curr) => ({
      ...curr,
      shapeMode: mode,
      phase: mode === 'polygon' ? 'pick_poly' : 'pick_a',
      pointA: null,
      normalA: null,
      hitPartIdA: undefined,
      polyPoints: [],
      polyNormals: [],
      polyHitPartIds: [],
      region: null,
    }));
  }, []);

  const handlePickRegionCorner = useCallback(
    (
      worldMm: [number, number, number],
      worldNormal: [number, number, number] | null,
      hitPartId?: string
    ) => {
      setRegionState((curr) => {
        if (curr.phase === 'pick_a') {
          return {
            ...curr,
            phase: 'pick_b',
            pointA: worldMm,
            normalA: worldNormal,
            hitPartIdA: hitPartId,
            region: null,
          };
        }
        if (curr.phase === 'pick_b' && curr.pointA) {
          const built = buildRegion3DFromCorners(
            curr.pointA,
            worldMm,
            curr.normalA,
            worldNormal,
            curr.hitPartIdA,
            hitPartId
          );
          if (!built) {
            showToast('Zaznaczony obszar jest za mały — wskaż przeciwległy narożnik');
            return curr;
          }
          return {
            ...curr,
            phase: 'ready',
            region: built,
          };
        }
        return curr;
      });
    },
    [showToast]
  );

  const handlePickRegionPolyVertex = useCallback(
    (
      worldMm: [number, number, number],
      worldNormal: [number, number, number] | null,
      hitPartId?: string
    ) => {
      setRegionState((curr) => {
        if (curr.phase !== 'pick_poly') return curr;
        const last = curr.polyPoints[curr.polyPoints.length - 1];
        if (
          last &&
          Math.hypot(worldMm[0] - last[0], worldMm[1] - last[1], worldMm[2] - last[2]) < 5
        ) {
          return curr;
        }
        return {
          ...curr,
          polyPoints: [...curr.polyPoints, worldMm],
          polyNormals: [...curr.polyNormals, worldNormal],
          polyHitPartIds: [...curr.polyHitPartIds, hitPartId],
        };
      });
    },
    []
  );

  const handleUndoRegionPolyPoint = useCallback(() => {
    setRegionState((curr) => {
      if (curr.phase !== 'pick_poly' || curr.polyPoints.length === 0) return curr;
      return {
        ...curr,
        polyPoints: curr.polyPoints.slice(0, -1),
        polyNormals: curr.polyNormals.slice(0, -1),
        polyHitPartIds: curr.polyHitPartIds.slice(0, -1),
      };
    });
  }, []);

  const handleCloseRegionPoly = useCallback(() => {
    setRegionState((curr) => {
      if (curr.phase !== 'pick_poly') return curr;
      const built = buildRegion3DFromPolygon(
        curr.polyPoints,
        curr.polyNormals,
        curr.polyHitPartIds
      );
      if (!built) {
        showToast('Obrys wymaga min. 3 punktów na jednej płaszczyźnie');
        return curr;
      }
      return {
        ...curr,
        phase: 'ready',
        region: built,
      };
    });
  }, [showToast]);

  const handleAddArchBetweenPosts = useCallback(() => {
    const activeIds =
      selectedPartIds.length >= 2
        ? selectedPartIds.slice(0, 2)
        : [];
    if (activeIds.length < 2) {
      showToast('Zaznacz 2 słupki (lewy i prawy), aby wstawić między nimi łuk z kantówki.');
      return;
    }
    const partA = project.parts.find((p) => p.id === activeIds[0]);
    const partB = project.parts.find((p) => p.id === activeIds[1]);
    if (!partA || !partB) return;

    const { part: archPart, message } = buildArchBeamBetweenPosts(partA, partB, 'semicircle');
    if (!archPart) {
      showToast(message);
      return;
    }
    commitProject((prev) => ({
      ...prev,
      parts: [...prev.parts, archPart],
    }));
    setSelectedFastenerId(null);
    setSelectedPartId(archPart.id);
    setSelectedPartIds([archPart.id]);
    showToast(message);
  }, [commitProject, project.parts, selectedPartIds, showToast]);

  const handleFillRegionWithMaterial = useCallback(
    (options: {
      materialId: MaterialId;
      thicknessMm: number;
      placement: Region3DPlacement;
      clearanceMm: number;
      asArchBeam?: boolean;
      archStyle?: ArchCutoutStyle;
      archBeamWidthMm?: number;
    }) => {
      if (!regionState.region) return;
      const newPart = createPartForRegion3D(regionState.region, options);
      commitProject((prev) => ({
        ...prev,
        parts: [...prev.parts, newPart],
      }));
      setSelectedFastenerId(null);
      setSelectedPartId(newPart.id);
      setSelectedPartIds([newPart.id]);
      handleCloseRegionSelect();
      showToast(
        options.asArchBeam
          ? `Wstawiono „${newPart.name}” (${newPart.width} × ${newPart.height} mm, przekrój ${newPart.archBeam?.beamWidthMm ?? options.thicknessMm}×${newPart.depth} mm)`
          : `Wstawiono „${newPart.name}” (${regionState.region.spanUMm} × ${regionState.region.spanVMm} × ${options.thicknessMm} mm)`
      );
    },
    [commitProject, handleCloseRegionSelect, regionState.region, showToast]
  );

  const handleFitExistingPartToRegion = useCallback(
    (
      partId: string,
      options: {
        placement: Region3DPlacement;
        keepOwnThickness: boolean;
        thicknessMm: number;
        clearanceMm: number;
      }
    ) => {
      if (!regionState.region) return;
      const targetPart = project.parts.find((p) => p.id === partId);
      if (!targetPart) return;
      if (targetPart.locked) {
        showToast('Wybrana formatka jest zablokowana — najpierw ją odblokuj');
        return;
      }
      const res = fitExistingPartToRegion3D(targetPart, regionState.region, options);
      const movedSet = new Set([partId]);
      commitProject((prev) => {
        const nextParts = prev.parts.map((p) =>
          p.id === partId ? { ...p, ...res.patch } : p
        );
        const synced = syncFastenersWithParts(prev.parts, nextParts, prev.fasteners, movedSet);
        return { ...prev, parts: nextParts, fasteners: synced.fasteners };
      });
      setSelectedFastenerId(null);
      setSelectedPartId(partId);
      setSelectedPartIds([partId]);
      handleCloseRegionSelect();
      showToast(res.message);
    },
    [commitProject, handleCloseRegionSelect, project.parts, regionState.region, showToast]
  );

  const handlePickRegionExistingPart = useCallback(
    (partId: string) => {
      const opts = regionState.pickPartOptions ?? {
        placement: 'front' as Region3DPlacement,
        keepOwnThickness: true,
        thicknessMm: 18,
        clearanceMm: 0,
      };
      handleFitExistingPartToRegion(partId, opts);
    },
    [handleFitExistingPartToRegion, regionState.pickPartOptions]
  );

  const handlePunchRegionCutout = useCallback(
    (
      targetPartId: string,
      options: {
        shape: 'rect' | 'arch';
        archStyle: ArchCutoutStyle;
      }
    ) => {
      if (!regionState.region) return;
      const targetPart = project.parts.find((p) => p.id === targetPartId);
      if (!targetPart) return;
      if (targetPart.locked) {
        showToast('Wybrana płyta jest zablokowana — najpierw ją odblokuj');
        return;
      }
      const res = punchCutoutFromRegion3D(targetPart, regionState.region, options);
      if (!res.patch) {
        showToast(res.message);
        return;
      }
      commitProject((prev) => ({
        ...prev,
        parts: prev.parts.map((p) =>
          p.id === targetPartId ? { ...p, ...res.patch } : p
        ),
      }));
      setSelectedFastenerId(null);
      setSelectedPartId(targetPartId);
      setSelectedPartIds([targetPartId]);
      handleCloseRegionSelect();
      showToast(res.message);
    },
    [commitProject, handleCloseRegionSelect, project.parts, regionState.region, showToast]
  );

  const handleToggleSectionPlane = useCallback(() => {
    setSectionPlane((prev) => {
      if (prev.enabled) {
        showToast('Wyłączono przekrój 3D na żywo');
        return { ...prev, enabled: false };
      }
      // Center initial cut plane on the middle of visible parts along active axis
      const visible = project.parts.filter((p) => !p.hidden);
      let mid = 0;
      if (visible.length > 0) {
        let minV = Infinity;
        let maxV = -Infinity;
        for (const p of visible) {
          const b = getPartWorldBox(p);
          const lo = prev.axis === 'x' ? b.minX : prev.axis === 'y' ? b.minY : b.minZ;
          const hi = prev.axis === 'x' ? b.maxX : prev.axis === 'y' ? b.maxY : b.maxZ;
          if (lo < minV) minV = lo;
          if (hi > maxV) maxV = hi;
        }
        if (Number.isFinite(minV) && Number.isFinite(maxV)) {
          mid = Math.round((minV + maxV) / 2);
        }
      }
      showToast('Włączono przekrój 3D na żywo — przesuń suwak, aby zajrzeć do środka');
      return { ...prev, enabled: true, offsetMm: mid };
    });
  }, [project.parts, showToast]);

  const handleOpenClientPreview = useCallback(() => {
    setCutListOpen(false);
    setClientSharePayload({
      project: {
        id: project.id,
        name: project.name,
        parts: project.parts.filter((p) => !p.hidden),
        fasteners: project.fasteners,
        room: project.room?.enabled ? project.room : undefined,
      },
      companyName: quoteSettings.companyName,
      companyPhone: quoteSettings.companyPhone,
      companyEmail: quoteSettings.companyEmail,
      clientName: quoteSettings.clientName,
    });
    setIsClientPreviewFromEditor(true);
  }, [project, quoteSettings]);

  const handleOpenSharedCopyInEditor = useCallback(
    (sharedProj: FurnitureProject) => {
      const copyProj: FurnitureProject = {
        ...structuredClone(sharedProj),
        id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: `${sharedProj.name} (kopia)`,
        updatedAt: Date.now(),
      };
      setProjectStore((store) => ({
        activeProjectId: copyProj.id,
        projects: [copyProj, ...store.projects],
      }));
      setHistoryPast([]);
      setHistoryFuture([]);
      setSelectedPartId(null);
      setSelectedPartIds([]);
      setSelectedFastenerId(null);
      setClientSharePayload(null);
      setIsClientPreviewFromEditor(false);
      try {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      } catch {
        // ignore sandbox history restriction
      }
      setTimeout(() => viewportRef.current?.focusAll(), 50);
      showToast(`Otwarto edytowalną kopię: ${copyProj.name}`);
    },
    [showToast]
  );

  const handleCycleSceneTheme = useCallback(() => {
    setSceneTheme((curr) => {
      const next = THEME_ORDER[(THEME_ORDER.indexOf(curr) + 1) % THEME_ORDER.length];
      const label =
        next === 'studio_light'
          ? 'Jasne Studio'
          : next === 'workshop_dark'
            ? 'Ciemny Warsztat'
            : 'Szkic Architektoniczny';
      showToast(`Tło sceny: ${label}`);
      return next;
    });
  }, [showToast]);

  const handleToggleViewMode = useCallback(() => {
    setViewMode((curr) => {
      const next = curr === '3d' ? 'plan2d' : '3d';
      showToast(next === 'plan2d' ? 'Rzut z góry Plan 2D (przeciągaj elementy X/Z)' : 'Widok 3D');
      return next;
    });
  }, [showToast]);

  const handleExport3D = useCallback(
    async (format: Export3DFormat) => {
      try {
        const { exportProjectTo3D } = await import('./engine/export3D');
        await exportProjectTo3D(project, format);
        showToast(`Wyeksportowano model 3D (.${format.toUpperCase()})`);
      } catch (err) {
        console.error('3D export failed:', err);
        showToast(`Nie udało się wyeksportować pliku .${format.toUpperCase()}`);
      }
    },
    [project, showToast]
  );

  const handleToggleMultiSelectMode = useCallback(() => {
    setMultiSelectMode((prev) => {
      const next = !prev;
      showToast(
        next
          ? 'Zaznaczanie wielu włączone — kliknij kolejne elementy, aby je połączyć lub dodać do grupy'
          : 'Wyłączono zaznaczanie wielu elementów'
      );
      return next;
    });
  }, [showToast]);

  const handleSelectAllParts = useCallback(() => {
    const visible = project.parts.filter((p) => !p.hidden);
    if (visible.length === 0) {
      showToast('Brak widocznych elementów do zaznaczenia');
      return;
    }
    const unlocked = visible.filter((p) => !p.locked);
    const target = unlocked.length > 0 ? unlocked : visible;
    const ids = target.map((p) => p.id);
    setSelectedFastenerId(null);
    setActiveGroupEditId(null);
    setSelectedPartIds(ids);
    setSelectedPartId(ids[0] ?? null);
    showToast(`Zaznaczono wszystko (${ids.length} elem.)`);
  }, [project.parts, showToast]);

  const handleGroupSelected = useCallback(() => {
    if (selectedPartIds.length < 2) return;
    const parametricGroupIds = new Set([
      ...Object.keys(project.cabinetConfigs ?? {}),
      ...Object.keys(project.timberConfigs ?? {}),
      ...Object.keys(project.roofConfigs ?? {}),
    ]);
    const preview = groupSelectedParts(project.parts, selectedPartIds, parametricGroupIds);
    commitProject((prev) => ({
      ...prev,
      parts: groupSelectedParts(
        prev.parts,
        selectedPartIds,
        new Set([
          ...Object.keys(prev.cabinetConfigs ?? {}),
          ...Object.keys(prev.timberConfigs ?? {}),
          ...Object.keys(prev.roofConfigs ?? {}),
        ])
      ).parts,
    }));
    const mergedIds = preview.parts
      .filter((p) => p.groupId === preview.groupId && !p.hidden)
      .map((p) => p.id);
    if (mergedIds.length > 0) {
      setSelectedPartIds(mergedIds);
      setSelectedPartId(mergedIds[0]);
    }
    setActiveGroupEditId(null);
    setMultiSelectMode(false);
    showToast(
      preview.addedToExisting
        ? `Dodano do grupy (łącznie ${preview.totalInGroup} elem.)`
        : `Połączono ${preview.totalInGroup} elementy w jedną grupę`
    );
  }, [
    commitProject,
    project.cabinetConfigs,
    project.timberConfigs,
    project.roofConfigs,
    project.parts,
    selectedPartIds,
    showToast,
  ]);

  const handleUngroupSelected = useCallback(() => {
    if (selectedPartIds.length === 0) return;
    commitProject((prev) => {
      const nextParts = ungroupSelectedParts(prev.parts, selectedPartIds);
      const pruned = pruneOrphanedParametricConfigs(
        nextParts,
        prev.cabinetConfigs,
        prev.timberConfigs,
        prev.roofConfigs
      );
      return {
        ...prev,
        parts: nextParts,
        cabinetConfigs: pruned.cabinetConfigs,
        timberConfigs: pruned.timberConfigs,
        roofConfigs: pruned.roofConfigs,
      };
    });
    showToast('Rozgrupowano wybrane elementy');
  }, [commitProject, selectedPartIds, showToast]);

  const handleLinkComponentInstances = useCallback(() => {
    if (selectedPartIds.length < 2) {
      showToast('Zaznacz min. 2 elementy, aby powiązać je jako instancje komponentu');
      return;
    }
    let linkedCount = 0;
    commitProject((prev) => {
      const res = linkPartsAsComponent(prev.parts, selectedPartIds);
      linkedCount = res.linkedCount;
      return { ...prev, parts: res.parts };
    }, 'Powiąż komponent (instancje)');
    if (linkedCount >= 2) {
      showToast(`Powiązano ${linkedCount} instancji komponentu — edycja jednej aktualizuje wszystkie`);
    }
  }, [commitProject, selectedPartIds, showToast]);

  const handleUnlinkComponentInstance = useCallback(
    (partId: string) => {
      commitProject(
        (prev) => ({ ...prev, parts: unlinkPartFromComponent(prev.parts, partId) }),
        'Odłącz instancję komponentu'
      );
      showToast('Odłączono element od komponentu (teraz jest unikalny)');
    },
    [commitProject, showToast]
  );

  const anyModalOpen =
    sketchOpen ||
    cutListOpen ||
    addPartOpen ||
    cabinetBuilderOpen ||
    timberModalOpen ||
    diagnosticsOpen ||
    saveProjectModalOpen ||
    spacingModalOpen ||
    materialsModalOpen ||
    roomModalOpen ||
    shortcutsOpen ||
    commandPaletteOpen ||
    cloudModalOpen ||
    Boolean(clientSharePayload);

  // Dismiss top-right creation split menu on outside click or Escape
  useEffect(() => {
    if (!createMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        createMenuRef.current &&
        e.target instanceof Node &&
        !createMenuRef.current.contains(e.target)
      ) {
        setCreateMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCreateMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [createMenuOpen]);

  // Isolated Keyboard shortcuts for fast desktop CAD workflow
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((open) => !open);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        setSaveProjectModalOpen(true);
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      if (e.key === 'Escape') {
        if (regionState.phase !== 'idle') {
          if (regionState.phase === 'pick_part') {
            setRegionState((curr) => ({ ...curr, phase: 'ready' }));
          } else {
            handleCloseRegionSelect();
            showToast('Anulowano zaznaczanie Obszaru 3D');
          }
          return;
        }
        if (p2pMoveState) {
          setP2PMoveState(null);
          showToast('Anulowano przesuwanie punkt → punkt');
          return;
        }
        if (roofTrimPickIds) {
          setRoofTrimPickIds(null);
          showToast('Anulowano przycinanie pod dach');
          return;
        }
        if (fitPickState) {
          setFitPickState(null);
          showToast('Anulowano wybór celu dopasowania');
          return;
        }
        if (clientSharePayload && isClientPreviewFromEditor) {
          setClientSharePayload(null);
          setIsClientPreviewFromEditor(false);
          return;
        }
        if (previewingConstructorIssue) {
          setPreviewingConstructorIssue(null);
          showToast('Zamknięto podgląd poprawki Auto-Konstruktora');
          return;
        }
        if (saveProjectModalOpen) {
          setSaveProjectModalOpen(false);
          return;
        }
        if (spacingModalOpen) {
          setSpacingModalOpen(false);
          return;
        }
        if (diagnosticsOpen) {
          setDiagnosticsOpen(false);
          return;
        }
        if (timberModalOpen) {
          setTimberModalOpen(false);
          return;
        }
        if (commandPaletteOpen) {
          setCommandPaletteOpen(false);
          return;
        }
        if (presentationMode) {
          setPresentationMode(false);
          return;
        }
        if (viewMode === 'plan2d') {
          setViewMode('3d');
          return;
        }
        if (cloudModalOpen) {
          setCloudModalOpen(false);
          return;
        }
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (roomModalOpen) {
          setRoomModalOpen(false);
          return;
        }
        if (materialsModalOpen) {
          setMaterialsModalOpen(false);
          return;
        }
        if (cabinetBuilderOpen) {
          setCabinetBuilderOpen(false);
          setEditingCabinetGroupId(null);
          return;
        }
        if (sketchOpen) {
          setSketchOpen(false);
          setSketchEditingPart(null);
          return;
        }
        if (cutListOpen) {
          setCutListOpen(false);
          return;
        }
        if (addPartOpen) {
          setAddPartOpen(false);
          return;
        }
        if (contextMenu) {
          setContextMenu(null);
          return;
        }
        if (assemblyStep > 0) {
          setAssemblyStep(0);
          return;
        }
        if (
          roomEditMode ||
          selectedRoomWallIndex !== null ||
          selectedRoomSlopeWallIndex !== null ||
          selectedLegacySlope
        ) {
          setRoomEditMode(false);
          setSelectedRoomWallIndex(null);
          setSelectedRoomSlopeWallIndex(null);
          setSelectedLegacySlope(false);
          return;
        }
        if (vcbBuffer.length > 0) {
          setVcbBuffer('');
          return;
        }
        setSelectedPartId(null);
        setSelectedPartIds([]);
        setSelectedFastenerId(null);
        setActiveGroupEditId(null);
        setNudgePadOpen(false);
        setInspectorOpen(false);
        setLeftDrawerMode(null);
        return;
      }

      // Block 3D scene shortcuts & destructive Delete while any modal is open
      if (anyModalOpen) return;

      // SketchUp/AutoCAD-style live VCB keyboard capture when a part is selected in 3D view
      if (
        viewMode === '3d' &&
        !presentationMode &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        regionState.phase === 'idle'
      ) {
        if (vcbBuffer.length > 0) {
          if (e.key === 'Enter') {
            e.preventDefault();
            handleSubmitVcb();
            return;
          }
          if (e.key === 'Backspace') {
            e.preventDefault();
            setVcbBuffer((b) => b.slice(0, -1));
            return;
          }
          if (/^[0-9.,;\-\sxyzXYZ]$/.test(e.key)) {
            e.preventDefault();
            setVcbBuffer((b) => (b.length < 28 ? b + e.key : b));
            return;
          }
        } else if (selectedPartId) {
          if (/^[0-9]$/.test(e.key)) {
            e.preventDefault();
            setVcbBuffer(e.key);
            return;
          }
          if (e.key === 'y' || e.key === 'Y' || e.key === 'z' || e.key === 'Z') {
            e.preventDefault();
            setVcbBuffer(e.key.toLowerCase());
            return;
          }
          if (e.shiftKey && (e.key === 'X' || e.key === 'x')) {
            e.preventDefault();
            setVcbBuffer('x');
            return;
          }
          if (
            e.key === '-' &&
            (tool === 'move' || tool === 'rotate' || vcbLastAction !== null)
          ) {
            e.preventDefault();
            setVcbBuffer('-');
            return;
          }
        }
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        handleSelectAllParts();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        if (selectedPartId) {
          e.preventDefault();
          handleDuplicatePart(selectedPartId);
        }
        return;
      }

      // Arrow keys: smooth 3D camera orbit (Left/Right/Up/Down) when viewing model,
      // or precision 1 mm / 10 mm nudging when a part is selected
      if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown'
      ) {
        if (viewMode === '3d' && (!selectedPartId || presentationMode || e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          const azStep = e.shiftKey ? 6 : 18;
          const polStep = e.shiftKey ? 5 : 14;
          if (e.key === 'ArrowLeft') viewportRef.current?.orbitByAngles(-azStep, 0);
          else if (e.key === 'ArrowRight') viewportRef.current?.orbitByAngles(azStep, 0);
          else if (e.key === 'ArrowUp') viewportRef.current?.orbitByAngles(0, -polStep);
          else if (e.key === 'ArrowDown') viewportRef.current?.orbitByAngles(0, polStep);
          return;
        }
        if (selectedPartId && !presentationMode) {
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          if (e.key === 'ArrowLeft') handleNudgeSelected(-step, 0, 0);
          else if (e.key === 'ArrowRight') handleNudgeSelected(step, 0, 0);
          else if (e.key === 'ArrowUp') {
            if (e.altKey) handleNudgeSelected(0, 0, -step);
            else handleNudgeSelected(0, step, 0);
          } else if (e.key === 'ArrowDown') {
            if (e.altKey) handleNudgeSelected(0, 0, step);
            else handleNudgeSelected(0, -step, 0);
          }
          return;
        }
      }

      if (viewMode === '3d' && !e.ctrlKey && !e.metaKey) {
        if (e.key === '+' || e.key === '=') {
          e.preventDefault();
          viewportRef.current?.zoomByFactor(0.84);
          return;
        }
        if (e.key === '-' || e.key === '_') {
          e.preventDefault();
          viewportRef.current?.zoomByFactor(1.18);
          return;
        }
      }

      switch (e.key.toLowerCase()) {
        case 'v':
          setTool('select');
          break;
        case 'g':
          setTool('move');
          break;
        case 'r':
          setTool('rotate');
          break;
        case 's':
          setTool('resize');
          break;
        case 'w':
          setTool('screw');
          break;
        case 't':
          setTool('measure');
          break;
        case 'l':
          setLedUnderCabinet((v) => !v);
          break;
        case 'o':
          setOpenAmount((v) => (v > 0.1 ? 0 : 1));
          break;
        case 'm':
          setMagneticSnap((m) => !m);
          break;
        case 'd':
          setShowDimensions((d) => !d);
          break;
        case 'f':
          if (selectedPartId) viewportRef.current?.focusPart(selectedPartId);
          else viewportRef.current?.focusAll();
          break;
        case 'h':
          setDockCollapsed((c) => !c);
          break;
        case 'x':
          setXrayMode((x) => !x);
          break;
        case 'p':
          handleToggleCameraProjection();
          break;
        case '?':
          setShortcutsOpen((s) => !s);
          break;
        case 'enter':
          if (regionState.phase === 'pick_poly' && regionState.polyPoints.length >= 3) {
            e.preventDefault();
            handleCloseRegionPoly();
          }
          break;
        case 'delete':
        case 'backspace':
          if (regionState.phase === 'pick_poly') {
            e.preventDefault();
            handleUndoRegionPolyPoint();
          } else if (selectedFastenerId) {
            handleDeleteFastener(selectedFastenerId);
          } else if (selectedPartId) {
            handleDeletePart(selectedPartId);
          }
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    anyModalOpen,
    presentationMode,
    viewMode,
    commandPaletteOpen,
    diagnosticsOpen,
    saveProjectModalOpen,
    spacingModalOpen,
    previewingConstructorIssue,
    cloudModalOpen,
    shortcutsOpen,
    roomModalOpen,
    materialsModalOpen,
    cabinetBuilderOpen,
    sketchOpen,
    cutListOpen,
    addPartOpen,
    contextMenu,
    assemblyStep,
    handleUndo,
    handleRedo,
    handleSelectAllParts,
    handleDuplicatePart,
    handleNudgeSelected,
    handleToggleCameraProjection,
    selectedPartId,
    selectedFastenerId,
    roomEditMode,
    selectedRoomWallIndex,
    selectedRoomSlopeWallIndex,
    selectedLegacySlope,
    handleDeletePart,
    handleDeleteFastener,
    fitPickState,
    p2pMoveState,
    roofTrimPickIds,
    regionState.phase,
    regionState.polyPoints.length,
    handleCloseRegionSelect,
    handleUndoRegionPolyPoint,
    handleCloseRegionPoly,
    timberModalOpen,
    clientSharePayload,
    isClientPreviewFromEditor,
    showToast,
    vcbBuffer,
    vcbLastAction,
    handleSubmitVcb,
    tool,
  ]);

  useEffect(() => {
    if (!selectedPartId) {
      setVcbBuffer('');
      setVcbLastAction(null);
    }
  }, [selectedPartId]);

  useEffect(() => {
    if (fitPickState && !project.parts.some((p) => p.id === fitPickState.sourcePartId)) {
      setFitPickState(null);
    }
    if (lastFitAction && !project.parts.some((p) => p.id === lastFitAction.sourcePartId)) {
      setLastFitAction(null);
    }
  }, [fitPickState, lastFitAction, project.parts]);

  const selectedPart = useMemo(
    () => project.parts.find((p) => p.id === selectedPartId) ?? null,
    [project.parts, selectedPartId]
  );

  const detectedArchCutoutForSelected = useMemo(() => {
    if (!selectedPart || selectedPartIds.length !== 1) return null;
    if (
      selectedPart.kind !== 'panel' &&
      selectedPart.kind !== 'sloped' &&
      selectedPart.kind !== 'door'
    ) {
      return null;
    }
    if (selectedPart.archBeam || selectedPart.connectorKind) return null;
    return detectWallArchOpeningForBoard(selectedPart, project.parts);
  }, [project.parts, selectedPart, selectedPartIds.length]);

  const detectedArchCutoutForFitBar = useMemo(() => {
    if (!lastFitAction || !selectedPart || selectedPart.id !== lastFitAction.sourcePartId) {
      return null;
    }
    return detectedArchCutoutForSelected;
  }, [detectedArchCutoutForSelected, lastFitAction, selectedPart]);

  const handleApplyDetectedArchCutout = useCallback(() => {
    if (!selectedPart || !detectedArchCutoutForSelected) return;
    const { cutout, archName, coversBottomSill } = detectedArchCutoutForSelected;
    commitProject((prev) => ({
      ...prev,
      parts: prev.parts.map((p) => {
        if (p.id !== selectedPart.id) return p;
        // Replace any existing arch cutout cleanly so re-syncing never stacks duplicates
        const nonArchCutouts = (p.cutouts ?? []).filter((c) => c.shape !== 'arch');
        return {
          ...p,
          cutouts: [...nonArchCutouts, cutout],
        };
      }),
    }));
    showToast(
      `Wycięto wejście łukowe dopasowane do „${archName}” (${cutout.widthMm} × ${cutout.heightMm} mm${
        coversBottomSill ? ', zakryto podwalinę' : ''
      })`
    );
  }, [commitProject, detectedArchCutoutForSelected, selectedPart, showToast]);

  const selectedParts = useMemo(() => {
    const idSet = new Set(selectedPartIds);
    return project.parts.filter((p) => idSet.has(p.id));
  }, [project.parts, selectedPartIds]);

  const selectedHasParametricConfig = Boolean(
    selectedPart?.groupId && project.cabinetConfigs?.[selectedPart.groupId]
  );

  const selectedSingleCabinet = useMemo(() => {
    if (selectedParts.length === 0) return null;
    const firstGroupId = selectedParts[0]?.groupId;
    if (!firstGroupId || activeGroupEditId === firstGroupId) return null;
    const cfg = project.cabinetConfigs?.[firstGroupId];
    if (!cfg) return null;
    const allSameCabinet = selectedParts.every((p) => p.groupId === firstGroupId);
    return allSameCabinet ? { groupId: firstGroupId, config: cfg } : null;
  }, [selectedParts, project.cabinetConfigs, activeGroupEditId]);

  const selectedSingleTimber = useMemo(() => {
    if (selectedParts.length === 0) return null;
    const firstGroupId = selectedParts[0]?.groupId;
    if (!firstGroupId || activeGroupEditId === firstGroupId) return null;
    const cfg = project.timberConfigs?.[firstGroupId];
    if (!cfg) return null;
    const allSameGroup = selectedParts.every((p) => p.groupId === firstGroupId);
    return allSameGroup ? { groupId: firstGroupId, config: cfg } : null;
  }, [selectedParts, project.timberConfigs, activeGroupEditId]);

  const selectedSingleRoof = useMemo(() => {
    if (selectedParts.length === 0) return null;
    const firstGroupId = selectedParts[0]?.groupId;
    if (!firstGroupId || activeGroupEditId === firstGroupId) return null;
    const cfg = project.roofConfigs?.[firstGroupId];
    if (!cfg) return null;
    const allSameGroup = selectedParts.every((p) => p.groupId === firstGroupId);
    return allSameGroup ? { groupId: firstGroupId, config: cfg } : null;
  }, [selectedParts, project.roofConfigs, activeGroupEditId]);

  const totalParametricCabinets = useMemo(() => {
    if (!project.cabinetConfigs) return 0;
    const activeGroups = new Set(project.parts.map((p) => p.groupId).filter(Boolean));
    let count = 0;
    for (const gid of Object.keys(project.cabinetConfigs)) {
      if (activeGroups.has(gid)) count++;
    }
    return count;
  }, [project.cabinetConfigs, project.parts]);

  const mergedTemplates = useMemo(() => {
    const map = new Map<string, FurnitureTemplateMeta>();
    for (const tpl of localCustomTemplates) {
      map.set(tpl.id, tpl);
    }
    for (const tpl of cloudTemplates) {
      map.set(tpl.id, tpl);
    }
    return Array.from(map.values());
  }, [cloudTemplates, localCustomTemplates]);

  const savedCabinetTemplates = useMemo(() => {
    const out: Array<{ id: string; name: string; config: ParametricCabinetConfig }> = [];
    for (const tpl of mergedTemplates) {
      const configs = Object.values(tpl.project.cabinetConfigs ?? {});
      if (configs.length === 1) {
        out.push({ id: tpl.id, name: tpl.name, config: configs[0] });
      }
    }
    return out;
  }, [mergedTemplates]);

  const latestMeasurementLabel = useMemo(() => {
    if (measurements.length === 0) return null;
    const seg = measurements[measurements.length - 1];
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
    const cm = `${(total / 10).toFixed(1).replace('.', ',')} cm`;
    const activeAxes = (dx > 0 ? 1 : 0) + (dy > 0 ? 1 : 0) + (dz > 0 ? 1 : 0);
    return activeAxes > 1
      ? `${total.toLocaleString('pl-PL')} mm (${cm} · ΔX ${dx} · ΔY ${dy} · ΔZ ${dz})`
      : `${total.toLocaleString('pl-PL')} mm (${cm})`;
  }, [measurements]);

  const contextMenuCanEditParametric = useMemo(() => {
    if (!contextMenu || contextMenu.kind !== 'part') return false;
    const p = project.parts.find((x) => x.id === contextMenu.partId);
    return Boolean(p?.groupId && project.cabinetConfigs?.[p.groupId]);
  }, [contextMenu, project.parts, project.cabinetConfigs]);

  const editingCabinetProp = useMemo(() => {
    if (!editingCabinetGroupId) return null;
    const cfg = project.cabinetConfigs?.[editingCabinetGroupId];
    return cfg ? { groupId: editingCabinetGroupId, config: cfg } : null;
  }, [editingCabinetGroupId, project.cabinetConfigs]);

  const selectedPartFasteners = useMemo(
    () =>
      selectedPartId
        ? project.fasteners.filter((f) => f.partId === selectedPartId)
        : [],
    [project.fasteners, selectedPartId]
  );

  const selectedFastener = useMemo(
    () => project.fasteners.find((f) => f.id === selectedFastenerId) ?? null,
    [project.fasteners, selectedFastenerId]
  );

  const fastenerCountsByPart = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const f of project.fasteners) {
      counts[f.partId] = (counts[f.partId] ?? 0) + 1;
    }
    return counts;
  }, [project.fasteners]);

  const overallDims = useMemo(
    () => getProjectDimensionsMm(project.parts),
    [project.parts]
  );

  // Real-time carpentry diagnostics offloaded to dedicated CAD Web Worker (15-axis SAT + Spatial Hash + Auto-Konstruktor)
  const { collisionReport, autoConstructorAudit } = useCadWorkerAnalysis({
    parts: project.parts,
    fastenersCount: project.fasteners.length,
    requestedProfile: structureProfile,
    snowZone,
    cabinetConfigs: project.cabinetConfigs,
    timberConfigs: project.timberConfigs,
    roofConfigs: project.roofConfigs,
  });

  const fastenerAuditMap = useMemo(
    () => analyzeFasteners(project.parts, project.fasteners),
    [project.parts, project.fasteners]
  );

  const faultyFastenerCount = useMemo(() => {
    let n = 0;
    fastenerAuditMap.forEach((a) => {
      if (a.status === 'through' || a.status === 'air') n++;
    });
    return n;
  }, [fastenerAuditMap]);

  const shelfDeflectionMap = useMemo(
    () => analyzeShelfDeflection(project.parts),
    [project.parts]
  );

  const timberDeflectionMap = useMemo(
    () =>
      analyzeTimberMemberDeflection(
        project.parts,
        SNOW_ZONE_LOAD_KN_M2[snowZone],
        project.timberConfigs,
        project.roofConfigs
      ),
    [project.parts, snowZone, project.timberConfigs, project.roofConfigs]
  );

  const criticalSagCount = useMemo(() => {
    let n = 0;
    shelfDeflectionMap.forEach((a) => {
      if (a.status === 'critical') n++;
    });
    return n;
  }, [shelfDeflectionMap]);

  const criticalTimberCount = useMemo(() => {
    let n = 0;
    timberDeflectionMap.forEach((a) => {
      if (a.status === 'critical' || Boolean(a.thrustWarning)) n++;
    });
    return n;
  }, [timberDeflectionMap]);

  const roomIssues = useMemo(
    () => auditRoomClearances(project.parts, project.room),
    [project.parts, project.room]
  );

  const doorSwingCollisions = useMemo(
    () => analyzeDoorSwingCollisions(project.parts, project.room),
    [project.parts, project.room]
  );

  const drawerPulloutCollisions = useMemo(
    () => analyzeDrawerPulloutCollisions(project.parts, project.room),
    [project.parts, project.room]
  );

  const countertopBridgeIssues = useMemo(
    () => analyzeCountertopCutouts(project.parts),
    [project.parts]
  );

  const autoConstructorIssueCount =
    autoConstructorAudit.criticalCount + autoConstructorAudit.warningCount;

  const autoConstructorMarkers = useMemo(() => {
    if (previewingConstructorIssue?.markerBox) {
      return [previewingConstructorIssue.markerBox];
    }
    return autoConstructorAudit.issues
      .map((i) => i.markerBox)
      .filter((b): b is NonNullable<typeof b> => Boolean(b));
  }, [autoConstructorAudit.issues, previewingConstructorIssue]);

  const previewAutoFixParts = useMemo(
    () =>
      previewingConstructorIssue?.fix?.kind === 'add_parts'
        ? previewingConstructorIssue.fix.parts
        : [],
    [previewingConstructorIssue]
  );

  const handleApplyConstructorFix = useCallback(
    (issue: StructuralAuditIssue) => {
      const fix = issue.fix;
      if (!fix) return;
      if (fix.kind === 'add_parts') {
        const now = Date.now();
        const created: FurniturePart[] = fix.parts.map((spec, idx) => ({
          ...spec,
          id: `ac_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        }));
        commitProject((prev) => ({
          ...prev,
          parts: [...prev.parts, ...created],
        }));
        if (created.length > 0) {
          setSelectedPartId(created[0].id);
          setSelectedPartIds(created.map((p) => p.id));
          setSelectedFastenerId(null);
        }
        setPreviewingConstructorIssue(null);
        showToast(`Auto-Konstruktor: ${fix.label} (${created.length} elem.)`);
      } else if (fix.kind === 'move_parts') {
        const moveMap = new Map(fix.updates.map((u) => [u.partId, u.position]));
        commitProject((prev) => ({
          ...prev,
          parts: prev.parts.map((p) => {
            const nextPos = moveMap.get(p.id);
            return nextPos ? { ...p, position: nextPos } : p;
          }),
        }));
        setPreviewingConstructorIssue(null);
        showToast(`Auto-Konstruktor: ${fix.label}`);
      }
    },
    [commitProject, showToast]
  );

  const handleApplyAllConstructorFixes = useCallback(() => {
    const fixable = autoConstructorAudit.issues.filter((i) => Boolean(i.fix));
    if (fixable.length === 0) return;

    const now = Date.now();
    const moveMap = new Map<string, [number, number, number]>();
    const addedParts: FurniturePart[] = [];
    const addedBoxes: ReturnType<typeof getPartWorldBox>[] = [];

    for (const issue of fixable) {
      const fix = issue.fix!;
      if (fix.kind === 'move_parts') {
        for (const u of fix.updates) {
          if (!moveMap.has(u.partId)) moveMap.set(u.partId, u.position);
        }
      } else if (fix.kind === 'add_parts') {
        for (const spec of fix.parts) {
          const candidate: FurniturePart = {
            ...spec,
            id: `ac_${now}_${addedParts.length}_${Math.random().toString(36).slice(2, 6)}`,
          };
          const box = getPartWorldBox(candidate);
          // Prevent overlapping between two auto-generated additions (e.g., adjacent corner backers)
          const overlapsAdded = addedBoxes.some(
            (b) =>
              Math.min(b.maxX, box.maxX) - Math.max(b.minX, box.minX) > 4 &&
              Math.min(b.maxY, box.maxY) - Math.max(b.minY, box.minY) > 4 &&
              Math.min(b.maxZ, box.maxZ) - Math.max(b.minZ, box.minZ) > 4
          );
          if (!overlapsAdded) {
            addedParts.push(candidate);
            addedBoxes.push(box);
          }
        }
      }
    }

    if (addedParts.length === 0 && moveMap.size === 0) return;

    commitProject((prev) => ({
      ...prev,
      parts: [
        ...prev.parts.map((p) => {
          const nextPos = moveMap.get(p.id);
          return nextPos ? { ...p, position: nextPos } : p;
        }),
        ...addedParts,
      ],
    }));
    if (addedParts.length > 0) {
      setSelectedPartId(addedParts[0].id);
      setSelectedPartIds(addedParts.map((p) => p.id));
    }
    setPreviewingConstructorIssue(null);
    showToast(
      `Auto-Konstruktor naprawił projekt: +${addedParts.length} elem.${
        moveMap.size > 0 ? `, przesunięto ${moveMap.size}` : ''
      }`
    );
  }, [autoConstructorAudit.issues, commitProject, showToast]);

  const handlePreviewConstructorFix = useCallback(
    (issue: StructuralAuditIssue) => {
      setPreviewingConstructorIssue(issue);
      setAutoConstructorOverlay(true);
      if (issue.focusPointMm) {
        viewportRef.current?.focusPoint(issue.focusPointMm, 850);
      } else if (issue.partId) {
        viewportRef.current?.focusPart(issue.partId);
      }
      showToast(
        'Podgląd 3D poprawki (zielony szkic) — zatwierdź na górnym pasku lub Esc'
      );
    },
    [showToast]
  );

  const totalDiagnosticsCount = useMemo(
    () =>
      autoConstructorIssueCount +
      collisionReport.pairs.length +
      faultyFastenerCount +
      criticalSagCount +
      criticalTimberCount +
      roomIssues.length +
      doorSwingCollisions.length +
      drawerPulloutCollisions.length +
      countertopBridgeIssues.length,
    [
      autoConstructorIssueCount,
      collisionReport.pairs.length,
      faultyFastenerCount,
      criticalSagCount,
      criticalTimberCount,
      roomIssues.length,
      doorSwingCollisions.length,
      drawerPulloutCollisions.length,
      countertopBridgeIssues.length,
    ]
  );

  const undoActionLabel = useMemo(() => {
    if (historyPast.length === 0) return null;
    return describeProjectDelta(historyPast[historyPast.length - 1]);
  }, [historyPast]);

  const redoActionLabel = useMemo(() => {
    if (historyFuture.length === 0) return null;
    return describeProjectDelta(historyFuture[0]);
  }, [historyFuture]);

  const countertopCount = useMemo(
    () => project.parts.filter((p) => p.kind === 'countertop').length,
    [project.parts]
  );

  const handleMergeCountertops = useCallback(() => {
    let mergedCount = 0;
    let mergedPlinths = 0;
    let needsMiterJoint = false;
    let euroJointCount = 0;
    commitProject((prev) => {
      const res = mergeCountertopsForRow(prev.parts);
      mergedCount = res.mergedCount;
      needsMiterJoint = res.needsMiterJoint;
      euroJointCount = res.euroJointCount;
      const plinthRes = mergePlinthsForRow(res.parts);
      mergedPlinths = plinthRes.mergedCount;
      if (mergedCount === 0 && mergedPlinths === 0 && euroJointCount === 0) return prev;
      const syncedParts = syncApplianceCutoutsOnCountertops(plinthRes.parts).parts;
      return { ...prev, parts: syncedParts };
    });
    if (mergedCount > 0 || mergedPlinths > 0 || euroJointCount > 0) {
      const plinthNote = mergedPlinths > 0 ? ` + ciągły cokół (${mergedPlinths} odc.)` : '';
      const euroNote =
        euroJointCount > 0
          ? ` + dopasowano ${euroJointCount} narożnik(i) L/U (śruby rzymskie)`
          : '';
      showToast(
        mergedCount > 0
          ? needsMiterJoint
            ? `Połączono ${mergedCount} blaty w ciąg${euroNote}${plinthNote}`
            : `Połączono ${mergedCount} sąsiednie blaty w 1 ciągły blat${euroNote}${plinthNote}`
          : euroJointCount > 0
            ? `Dopasowano ${euroJointCount} narożnik(i) blatów L/U na eurozłącze (śruby rzymskie)${plinthNote}`
            : `Połączono ${mergedPlinths} odcinki cokołu kuchennego w 1 listwę ciągłą`
      );
    } else {
      showToast('Brak sąsiadujących blatów lub cokołów tej samej wysokości do połączenia');
    }
  }, [commitProject, showToast]);

  const handleSyncApplianceCutouts = useCallback(() => {
    let syncedCount = 0;
    commitProject((prev) => {
      const res = syncApplianceCutoutsOnCountertops(prev.parts);
      syncedCount = res.cutoutsSynced;
      if (syncedCount === 0) return prev;
      return { ...prev, parts: res.parts };
    });
    if (syncedCount > 0) {
      showToast(`Zsynchronizowano ${syncedCount} otwór(ów) w blacie pod zlew / indukcję`);
    } else {
      showToast('Brak zlewu lub płyty indukcyjnej nad blatem do wycięcia');
    }
  }, [commitProject, showToast]);

  const selectedClearances = useMemo(
    () => (selectedPart ? computePartClearances(selectedPart, project.parts, project.room) : []),
    [selectedPart, project.parts, project.room]
  );

  const jointZones = useMemo(
    () => computeJointZones(project.parts, activeScrewType),
    [project.parts, activeScrewType]
  );

  const selectedGroupBounds = useMemo(() => {
    if (!selectedPart?.groupId) return null;
    return getGroupBoundingSizeMm(project.parts, selectedPart.groupId);
  }, [selectedPart, project.parts]);

  const selectedCanUngroup = useMemo(
    () =>
      selectedPartIds.length > 0 &&
      project.parts.some((p) => selectedPartIds.includes(p.id) && Boolean(p.groupId)),
    [project.parts, selectedPartIds]
  );

  // True ONLY when all selected parts belong to the exact same single group (no extra ungrouped or second-group parts mixed in)
  const selectedIsSingleWholeGroup = useMemo(() => {
    if (selectedPartIds.length < 2) return false;
    const sel = project.parts.filter((p) => selectedPartIds.includes(p.id));
    if (sel.length < 2) return false;
    const firstG = sel[0].groupId;
    if (!firstG) return false;
    return sel.every((p) => p.groupId === firstG);
  }, [project.parts, selectedPartIds]);

  const canGroupSelected = useMemo(
    () =>
      selectedPartIds.length >= 2 &&
      !selectedSingleCabinet &&
      !selectedIsSingleWholeGroup,
    [selectedIsSingleWholeGroup, selectedPartIds.length, selectedSingleCabinet]
  );

  const addingToExistingGroup = useMemo(
    () => canGroupSelected && selectedCanUngroup,
    [canGroupSelected, selectedCanUngroup]
  );

  const selectedPairGapLabel = useMemo(() => {
    if (selectedPartIds.length !== 2 || selectedIsSingleWholeGroup) return null;
    const a = project.parts.find((p) => p.id === selectedPartIds[0]);
    const b = project.parts.find((p) => p.id === selectedPartIds[1]);
    if (!a || !b) return null;
    return computePairGapSummary(a, b).label;
  }, [project.parts, selectedIsSingleWholeGroup, selectedPartIds]);

  const detectedSelectedCavity = useMemo(() => {
    if (selectedPartIds.length < 2 || selectedSingleCabinet) return null;
    const sel = project.parts.filter((p) => selectedPartIds.includes(p.id));
    return detectInnerCavityOfParts(sel);
  }, [project.parts, selectedPartIds, selectedSingleCabinet]);

  const detectedCavityLabel = useMemo(() => {
    if (!detectedSelectedCavity) return null;
    if (detectedSelectedCavity.plane === 'xy') {
      return `${detectedSelectedCavity.width}×${detectedSelectedCavity.height}`;
    }
    if (detectedSelectedCavity.plane === 'zy') {
      return `${detectedSelectedCavity.depth}×${detectedSelectedCavity.height}`;
    }
    return `${detectedSelectedCavity.width}×${detectedSelectedCavity.depth}`;
  }, [detectedSelectedCavity]);

  const assemblyPlan = useMemo(
    () =>
      buildAssemblyPlan(
        project.parts,
        project.fasteners,
        assemblyGranularity
      ),
    [project.parts, project.fasteners, assemblyGranularity]
  );

  const clampedAssemblyStep =
    assemblyStep > 0 && assemblyPlan.steps.length > 0
      ? Math.min(assemblyStep, assemblyPlan.steps.length)
      : 0;

  const activeAssemblyStepPlan =
    clampedAssemblyStep > 0
      ? assemblyPlan.steps[clampedAssemblyStep - 1] ?? assemblyPlan.steps[0] ?? null
      : null;

  const snapMm = SNAP_STEPS[snapIdx];

  return (
    <div
      className={`relative h-[100dvh] w-screen overflow-hidden ${
        sceneTheme === 'workshop_dark' ? 'bg-[#161A22]' : 'bg-[#EAECEF]'
      }`}
    >
      {/* Atelier Studio 3-Zone Top Bar (hidden cleanly in Presentation Mode) */}
      {!presentationMode && (
      <header className="fixed top-0 inset-x-0 z-30 flex h-12 md:h-[52px] max-w-full items-center justify-between gap-2 lg:gap-4 border-b border-white/[0.08] bg-[#101216]/94 backdrop-blur-xl px-2.5 sm:px-4 text-zinc-100">
        {/* Zone 1: Clean Geometric Brand Wordmark (opens Start Launcher) */}
        <button
          type="button"
          onClick={() => setStartModalOpen(true)}
          className="group flex items-center gap-2 text-sm sm:text-[15px] font-semibold tracking-tight text-white hover:text-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          title="Ekran startowy — pomieszczenie, nowy mebel, szkic lub szablon"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400 border border-amber-400/25 group-hover:bg-amber-500/25 transition-colors shrink-0">
            <svg
              width="15"
              height="15"
              viewBox="0 0 20 20"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M3 4.5L10 2L17 4.5V15.5L10 18L3 15.5V4.5Z"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
              <path
                d="M10 2V18M3 4.5L10 7.5L17 4.5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span>Stolarz 3D</span>
        </button>

        {/* Zone 2: Clean Hairline Text Navigation (Desktop) */}
        <nav className="hidden md:flex flex-1 min-w-0 h-full items-center justify-center gap-4 lg:gap-6 overflow-x-auto cad-scroll text-xs font-medium text-zinc-400">
          {(
            [
              {
                id: 'projects' as const,
                label: 'Projekty',
                count: projectStore.projects.length,
                active: leftDrawerMode === 'projects',
                onClick: () =>
                  setLeftDrawerMode((m) => (m === 'projects' ? null : 'projects')),
              },
              {
                id: 'templates' as const,
                label: 'Szablony',
                active: leftDrawerMode === 'templates',
                onClick: () =>
                  setLeftDrawerMode((m) => (m === 'templates' ? null : 'templates')),
              },
              {
                id: 'parts' as const,
                label: 'Scena',
                count: project.parts.length,
                active: leftDrawerMode === 'parts',
                onClick: () =>
                  setLeftDrawerMode((m) => (m === 'parts' ? null : 'parts')),
              },
              {
                id: 'materials' as const,
                label: 'Materiały',
                active: materialsModalOpen,
                onClick: () => setMaterialsModalOpen(true),
              },
              {
                id: 'cutlist' as const,
                label: 'Rozkrój',
                active: cutListOpen,
                onClick: () => setCutListOpen(true),
              },
              {
                id: 'constructor' as const,
                label: 'Konstruktor',
                count:
                  totalDiagnosticsCount > 0 ? totalDiagnosticsCount : undefined,
                active: diagnosticsOpen || autoConstructorOverlay,
                onClick: () => {
                  setDiagnosticsInitialTab('constructor');
                  setDiagnosticsOpen(true);
                },
              },
            ]
          ).map((navItem) => (
            <button
              key={navItem.id}
              type="button"
              onClick={navItem.onClick}
              className={`relative flex h-full items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                navItem.active ? 'text-white' : 'hover:text-zinc-100'
              }`}
            >
              <span>{navItem.label}</span>
              {typeof navItem.count === 'number' && (
                <span className="text-[11px] font-mono-num text-zinc-400">
                  {navItem.count}
                </span>
              )}
              {navItem.active && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 inset-x-0 h-[2px] rounded-full bg-amber-400"
                />
              )}
            </button>
          ))}
        </nav>

        {/* Zone 3: Quiet Neutral Utilities + Single Primary Brass Split CTA */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {/* Quick Command Palette Trigger (Ctrl+K) */}
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            className="hidden sm:flex min-h-[34px] items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.04] px-2.5 text-xs text-zinc-300 hover:bg-white/[0.08] hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Szybkie polecenia i wyszukiwarka (Ctrl+K)"
            aria-label="Otwórz szybkie polecenia (Ctrl+K)"
          >
            <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            <span className="hidden xl:inline">Szukaj...</span>
            <kbd className="hidden lg:inline rounded bg-white/[0.08] px-1 py-0.5 text-[10px] font-mono-num text-zinc-400">
              ⌘K
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => setSaveProjectModalOpen(true)}
            className="flex min-h-[34px] items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.04] px-2 sm:px-2.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.09] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Zapisz projekt pod własną nazwą lub jako kopię (Ctrl+S)"
            aria-label="Zapisz projekt pod własną nazwą (Ctrl+S)"
          >
            <Save className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span className="hidden sm:inline">Zapisz</span>
          </button>

          <button
            type="button"
            onClick={() => setCloudModalOpen(true)}
            className={`flex min-h-[34px] items-center gap-1.5 rounded-xl border px-2 sm:px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              cloudSyncStatus === 'error'
                ? 'border-red-500/40 bg-red-500/15 text-red-200 hover:bg-red-500/25'
                : cloudUser
                  ? 'border-white/[0.09] bg-white/[0.05] text-zinc-200 hover:bg-white/[0.1]'
                  : 'border-white/[0.08] bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09] hover:text-white'
            }`}
            title={
              cloudUser
                ? `Chmura Firebase: ${cloudUser.email || 'zalogowano'}`
                : 'Zaloguj się przez Google, aby zapisywać projekty i materiały w chmurze Firebase'
            }
          >
            {cloudSyncStatus === 'syncing' || cloudSyncStatus === 'connecting' ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-amber-400 shrink-0" />
            ) : cloudUser ? (
              <Cloud className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
            ) : (
              <CloudOff className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            )}
            <span className="hidden sm:inline">
              {cloudUser ? 'Chmura' : 'Zaloguj'}
            </span>
          </button>

          <PWAInstallButton
            needRefresh={pwa.needRefresh}
            checkStatus={pwa.checkStatus}
            onApplyUpdate={() => void pwa.applyUpdate()}
            onCheckForUpdate={() => void pwa.checkForUpdate()}
          />

          <button
            type="button"
            onClick={() => setRoomModalOpen(true)}
            className={`flex min-h-[34px] items-center gap-1.5 rounded-xl border px-2 sm:px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              project.room?.enabled
                ? 'border-sky-400/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
                : 'border-white/[0.08] bg-white/[0.04] text-zinc-200 hover:bg-white/[0.09] hover:text-white'
            }`}
            title="Konfigurator pomieszczenia 2D/3D: rysowanie ścian, drzwi, okien, sanitariatów i przeszkód"
          >
            <Home className="h-3.5 w-3.5 shrink-0" />
            <span className="xl:hidden">Rzut 2D</span>
            <span className="hidden xl:inline">Pokój 2D</span>
          </button>

          {project.room?.enabled && viewMode === '3d' && (
            <button
              type="button"
              onClick={() => {
                setRoomEditMode((prev) => {
                  const next = !prev;
                  if (next) {
                    setSelectedPartId(null);
                    setSelectedPartIds([]);
                    setSelectedFastenerId(null);
                    setInspectorOpen(false);
                  } else {
                    setSelectedRoomWallIndex(null);
                    setSelectedRoomSlopeWallIndex(null);
                    setSelectedLegacySlope(false);
                  }
                  return next;
                });
              }}
              className={`flex min-h-[34px] items-center gap-1.5 rounded-xl border px-2 sm:px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                roomEditMode ||
                selectedRoomWallIndex !== null ||
                selectedRoomSlopeWallIndex !== null ||
                selectedLegacySlope
                  ? 'border-amber-400/60 bg-amber-500 text-zinc-950 font-semibold'
                  : 'border-white/[0.08] bg-white/[0.04] text-zinc-200 hover:bg-white/[0.09] hover:text-white'
              }`}
              title="Klikaj i edytuj ściany oraz skosy dachu bezpośrednio w widoku 3D"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Ściany 3D</span>
              <span className="sm:hidden">3D</span>
            </button>
          )}

          {/* Unified Primary Brass Split CTA (+ Dodaj & Quick Creators Menu) */}
          <div ref={createMenuRef} className="relative flex items-center shrink-0">
            <div className="flex items-center rounded-xl bg-amber-500 shadow-[0_2px_12px_rgba(245,158,11,0.28)] overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  setCreateMenuOpen(false);
                  setAddPartOpen(true);
                }}
                className="flex min-h-[34px] items-center gap-1 pl-2.5 pr-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400 transition-colors whitespace-nowrap cursor-pointer"
                title="Dodaj płytę, blat, kantówkę lub sprzęt AGD"
              >
                <Plus className="h-4 w-4 shrink-0" />
                <span>Dodaj</span>
              </button>
              <button
                type="button"
                onClick={() => setCreateMenuOpen((o) => !o)}
                aria-expanded={createMenuOpen}
                aria-label="Więcej kreatorów tworzenia"
                title="Więcej kreatorów: szafka, konstrukcja drewniana, szkic 2D"
                className={`flex min-h-[34px] items-center justify-center border-l border-zinc-950/15 px-2 text-zinc-950 transition-colors cursor-pointer ${
                  createMenuOpen ? 'bg-amber-400' : 'hover:bg-amber-400'
                }`}
              >
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${
                    createMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>

            {createMenuOpen && (
              <div className="studio-sheet animate-studio-pop fixed top-[54px] right-2.5 sm:right-4 z-50 w-[268px] rounded-2xl p-1.5 text-zinc-100">
                <div className="px-2.5 pt-1 pb-1.5 text-[11px] font-medium text-zinc-400">
                  Dodaj do sceny 3D
                </div>
                <div className="flex flex-col gap-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setCreateMenuOpen(false);
                      setAddPartOpen(true);
                    }}
                    className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs text-zinc-100 hover:bg-white/[0.08] transition-colors cursor-pointer"
                  >
                    <Plus className="h-4 w-4 text-amber-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium leading-tight">Element, płyta lub AGD</div>
                      <div className="text-[11px] text-zinc-400 leading-tight mt-0.5">
                        Formatki, kantówki, blaty, piekarniki
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setCreateMenuOpen(false);
                      setEditingCabinetGroupId(null);
                      setCabinetBuilderOpen(true);
                    }}
                    className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs text-zinc-100 hover:bg-white/[0.08] transition-colors cursor-pointer"
                  >
                    <LayoutPanelTop className="h-4 w-4 text-amber-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium leading-tight">Kreator szafki i szuflad</div>
                      <div className="text-[11px] text-zinc-400 leading-tight mt-0.5">
                        Parametryczne szafki kuchenne, szafy, komody
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setCreateMenuOpen(false);
                      setTimberModalOpen(true);
                    }}
                    className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs text-zinc-100 hover:bg-white/[0.08] transition-colors cursor-pointer"
                  >
                    <Hammer className="h-4 w-4 text-amber-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium leading-tight">Konstrukcja drewniana / Dach</div>
                      <div className="text-[11px] text-zinc-400 leading-tight mt-0.5">
                        Wiata, altana, buda, więźba, łaty i pokrycie
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setCreateMenuOpen(false);
                      setSketchEditingPart(null);
                      setSketchOpen(true);
                    }}
                    className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs text-zinc-100 hover:bg-white/[0.08] transition-colors cursor-pointer"
                  >
                    <PenTool className="h-4 w-4 text-zinc-300 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium leading-tight">Własny kształt / szkic 2D</div>
                      <div className="text-[11px] text-zinc-400 leading-tight mt-0.5">
                        Łuki, skosy i niestandardowe formatki CNC
                      </div>
                    </div>
                  </button>

                  <div className="my-1 border-t border-white/[0.08]" />

                  <button
                    type="button"
                    onClick={() => {
                      setCreateMenuOpen(false);
                      setRoomModalOpen(true);
                    }}
                    className="flex min-h-[38px] w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-xs text-zinc-200 hover:bg-white/[0.08] transition-colors cursor-pointer"
                  >
                    <Home className="h-4 w-4 text-sky-400 shrink-0" />
                    <span className="font-medium">Pomieszczenie i ściany 2D</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>
      )}

      {/* Adaptive Architectural Project HUD (light glass on light themes, dark frosted on Workshop Dark) + Unified Diagnostics Trigger */}
      {!presentationMode && viewMode === '3d' && (
      <div className="pointer-events-none fixed top-[58px] md:top-[62px] left-2.5 sm:left-3 md:left-[70px] z-20 flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() => setLeftDrawerMode((m) => (m === 'projects' ? null : 'projects'))}
          className={`pointer-events-auto group flex flex-col items-start rounded-2xl px-2.5 sm:px-3 py-1.5 text-left transition-colors cursor-pointer max-w-[190px] sm:max-w-md ${
            sceneTheme === 'workshop_dark'
              ? 'studio-glass hover:bg-[#1a1e26]/95'
              : 'studio-hud-light hover:bg-white/95'
          }`}
          title="Kliknij, aby zarządzać projektami lub zmienić nazwę"
        >
          <span
            className={`text-xs font-semibold truncate w-full transition-colors ${
              sceneTheme === 'workshop_dark'
                ? 'text-zinc-100 group-hover:text-amber-300'
                : 'text-zinc-900 group-hover:text-amber-700'
            }`}
          >
            {project.name}
          </span>
          {project.parts.length === 0 ? (
            <div
              className={`flex items-center gap-1.5 text-[11px] font-mono-num ${
                sceneTheme === 'workshop_dark' ? 'text-zinc-300' : 'text-zinc-600'
              }`}
            >
              {project.room?.enabled ? (
                <>
                  <span className="truncate">
                    Pokój {project.room.widthMm} × {project.room.depthMm} × {project.room.heightMm} mm
                  </span>
                  <span className="hidden sm:inline" aria-hidden="true">·</span>
                  <span className="hidden sm:inline font-sans">pusto</span>
                </>
              ) : (
                <span className="font-sans truncate">Pusta scena</span>
              )}
            </div>
          ) : (
            <div
              className={`flex items-center gap-1.5 text-[11px] font-mono-num ${
                sceneTheme === 'workshop_dark' ? 'text-zinc-300' : 'text-zinc-600'
              }`}
            >
              <span>
                {overallDims.width} × {overallDims.height} × {overallDims.depth} mm
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-sans">{project.parts.length} elem.</span>
              {project.fasteners.length > 0 && (
                <>
                  <span className="hidden sm:inline" aria-hidden="true">·</span>
                  <span className="hidden sm:inline font-sans">{project.fasteners.length} wkręt.</span>
                </>
              )}
            </div>
          )}
        </button>

        {totalDiagnosticsCount > 0 && (
          <button
            type="button"
            onClick={() => {
              setDiagnosticsInitialTab(
                autoConstructorIssueCount > 0 ? 'constructor' : 'all'
              );
              setDiagnosticsOpen(true);
            }}
            title="Otwórz Auto-Konstruktora i Centrum Diagnostyki Projektu"
            className="pointer-events-auto inline-flex w-fit items-center gap-1.5 rounded-xl border border-red-500/45 bg-red-950/92 backdrop-blur-md px-2.5 sm:px-3 py-1.5 text-[11px] font-medium text-red-100 shadow-lg hover:bg-red-900 transition-colors cursor-pointer max-w-[260px] sm:max-w-lg"
          >
            <AlertTriangle className="h-3.5 w-3.5 text-red-400 shrink-0" />
            <span className="truncate">
              {[
                autoConstructorIssueCount > 0
                  ? `${autoConstructorIssueCount} Konstruktor`
                  : null,
                collisionReport.pairs.length > 0 ? `${collisionReport.pairs.length} kolizji` : null,
                faultyFastenerCount > 0 ? `${faultyFastenerCount} wkręt.` : null,
                criticalSagCount > 0 ? `${criticalSagCount} ugięcie półki` : null,
                criticalTimberCount > 0 ? `${criticalTimberCount} Eurokod 5` : null,
                roomIssues.length > 0 ? `${roomIssues.length} wnęka/skos` : null,
                doorSwingCollisions.length > 0 ? `${doorSwingCollisions.length} front` : null,
                drawerPulloutCollisions.length > 0 ? `${drawerPulloutCollisions.length} szuflada` : null,
                countertopBridgeIssues.length > 0 ? `${countertopBridgeIssues.length} mostek blatu` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <ChevronRight className="h-3.5 w-3.5 text-red-300/80 shrink-0" />
          </button>
        )}
      </div>
      )}

      {/* Live 3D Auto-Konstruktor Fix Ghost Preview Action Bar */}
      {!presentationMode &&
        viewMode === '3d' &&
        !anyModalOpen &&
        previewingConstructorIssue && (
          <div className="studio-sheet animate-studio-pop fixed top-[60px] left-1/2 z-30 -translate-x-1/2 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border-emerald-400/45 px-3.5 py-2.5 text-zinc-100 max-w-[min(680px,calc(100vw-24px))]">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  Podgląd poprawki 3D: {previewingConstructorIssue.title}
                </span>
              </div>
              <div className="text-[11px] text-zinc-300 truncate mt-0.5">
                {previewingConstructorIssue.recommendation}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {previewingConstructorIssue.fix && (
                <button
                  type="button"
                  onClick={() =>
                    handleApplyConstructorFix(previewingConstructorIssue)
                  }
                  className="flex min-h-[36px] items-center gap-1.5 rounded-xl bg-emerald-500 px-3 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  <span>{previewingConstructorIssue.fix.label}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setDiagnosticsInitialTab('constructor');
                  setDiagnosticsOpen(true);
                }}
                className="min-h-[36px] rounded-xl border border-white/[0.1] bg-white/[0.05] px-2.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.1] transition-colors cursor-pointer whitespace-nowrap"
              >
                Raport
              </button>
              <button
                type="button"
                onClick={() => setPreviewingConstructorIssue(null)}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-400 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
                title="Zamknij podgląd (Esc)"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

      {/* Physical Contact-Graph Step-by-Step Workshop Assembly Guide */}
      {!presentationMode && activeAssemblyStepPlan && (
        <div className="studio-glass animate-studio-pop fixed top-[60px] left-1/2 z-30 -translate-x-1/2 w-[min(660px,calc(100vw-24px))] rounded-2xl border-emerald-400/35 px-4 py-3 text-zinc-100">
          {/* Top navigation & granularity row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={clampedAssemblyStep <= 1}
                onClick={() => setAssemblyStep((s) => Math.max(1, s - 1))}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.05] text-zinc-200 hover:bg-white/[0.1] disabled:opacity-30 cursor-pointer"
                aria-label="Poprzedni krok montażu"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              {assemblyPlan.steps.length <= 10 ? (
                assemblyPlan.steps.map((s) => (
                  <button
                    key={s.step}
                    type="button"
                    onClick={() => setAssemblyStep(s.step)}
                    title={`Krok ${s.step}: ${s.title}`}
                    className={`flex h-7 min-w-[26px] px-1 items-center justify-center rounded-lg text-xs font-mono-num font-semibold cursor-pointer transition-colors ${
                      clampedAssemblyStep === s.step
                        ? 'bg-emerald-500 text-zinc-950'
                        : s.step < clampedAssemblyStep
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-white/[0.05] text-zinc-400 hover:text-white'
                    }`}
                  >
                    {s.step}
                  </button>
                ))
              ) : (
                <div className="flex items-center gap-2 px-1.5">
                  <span className="text-xs font-mono-num font-semibold text-emerald-300 whitespace-nowrap">
                    {clampedAssemblyStep} / {assemblyPlan.steps.length}
                  </span>
                  <input
                    type="range"
                    min={1}
                    max={assemblyPlan.steps.length}
                    value={clampedAssemblyStep}
                    onChange={(e) => setAssemblyStep(Number(e.target.value))}
                    className="w-28 sm:w-36 accent-emerald-500 cursor-pointer"
                    aria-label="Suwak kroków montażu"
                  />
                </div>
              )}

              <button
                type="button"
                disabled={clampedAssemblyStep >= assemblyPlan.steps.length}
                onClick={() =>
                  setAssemblyStep((s) =>
                    Math.min(assemblyPlan.steps.length, s + 1)
                  )
                }
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.05] text-zinc-200 hover:bg-white/[0.1] disabled:opacity-30 cursor-pointer"
                aria-label="Następny krok montażu"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center rounded-lg border border-white/[0.08] bg-white/[0.04] p-0.5 text-[10px]">
                <button
                  type="button"
                  onClick={() => {
                    setAssemblyGranularity('grouped');
                    setAssemblyStep(1);
                  }}
                  className={`rounded-md px-2 py-0.5 font-medium cursor-pointer transition-colors ${
                    assemblyGranularity === 'grouped'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Etapy
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAssemblyGranularity('part_by_part');
                    setAssemblyStep(1);
                  }}
                  className={`rounded-md px-2 py-0.5 font-medium cursor-pointer transition-colors ${
                    assemblyGranularity === 'part_by_part'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  1 po 1
                </button>
              </div>
              <span className="hidden sm:inline text-[10px] font-mono-num text-zinc-400">
                {assemblyPlan.totalContacts} styków
              </span>
              <button
                type="button"
                onClick={() => setAssemblyStep(0)}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.08] hover:text-white cursor-pointer shrink-0"
                title="Zakończ przewodnik montażu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Step title & auto-generated carpentry instruction */}
          <div className="mt-2.5 border-t border-white/[0.08] pt-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-emerald-300">
                Krok {activeAssemblyStepPlan.step}/{assemblyPlan.steps.length}:{' '}
                {activeAssemblyStepPlan.title}
              </div>
              {activeAssemblyStepPlan.totalFasteners > 0 && (
                <span className="text-[11px] font-mono-num font-medium text-amber-300">
                  {activeAssemblyStepPlan.fastenerSummary}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] leading-snug text-zinc-300">
              {activeAssemblyStepPlan.instruction}
            </p>

            {/* Per-board contact breakdown */}
            <div className="mt-2 flex max-h-24 flex-col gap-1 overflow-y-auto pr-1 cad-scroll">
              {activeAssemblyStepPlan.items.map((item) => (
                <button
                  key={item.partId}
                  type="button"
                  onClick={() => {
                    handleSelectPart(item.partId, false);
                    viewportRef.current?.focusPart(item.partId);
                  }}
                  className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 rounded-lg border border-white/[0.07] bg-white/[0.04] px-2.5 py-1.5 text-left text-[11px] hover:border-emerald-400/45 hover:bg-white/[0.08] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-1.5 font-medium text-zinc-100">
                    <span className="inline-block h-2 w-2 rounded-full bg-emerald-400 shrink-0" />
                    {item.partName}
                  </span>
                  <span className="text-[10px] text-sky-300 truncate max-w-full sm:max-w-[340px]">
                    {item.attachToNames.length > 0
                      ? `→ do: ${item.attachToNames.slice(0, 2).join(', ')}${
                          item.attachToNames.length > 2
                            ? ` (+${item.attachToNames.length - 2})`
                            : ''
                        }`
                      : '→ element startowy'}
                    {item.fastenerSummary ? ` · ${item.fastenerSummary}` : ''}
                  </span>
                </button>
              ))}
            </div>

            {/* Compact 3D highlight color key */}
            <div className="mt-2 flex items-center gap-3 text-[10px] text-zinc-400">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-xs bg-emerald-400" />
                Montujesz teraz
              </span>
              {activeAssemblyStepPlan.targetBasePartIds.length > 0 && (
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-xs bg-sky-400" />
                  Baza styku ({activeAssemblyStepPlan.targetBasePartIds.length})
                </span>
              )}
              <span className="ml-auto hidden sm:inline text-zinc-500">
                Kolejność wykryta automatycznie ze styków 3D
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Isolated Zustand Toast Notification — zero App/Viewport re-renders on toast updates */}
      <ToastBanner
        suppressed={Boolean(
          fitPickState ||
            p2pMoveState ||
            roofTrimPickIds ||
            regionState.phase === 'pick_a' ||
            regionState.phase === 'pick_b' ||
            regionState.phase === 'pick_poly' ||
            regionState.phase === 'pick_part'
        )}
      />

      {/* Interactive 3D Region Selector HUD (2-Corner Rectangle OR Multi-Vertex Polygon -> Fill / Fit / Cutout) */}
      {!presentationMode && viewMode === '3d' && !anyModalOpen && (
        <Region3DActionPanel
          phase={regionState.phase}
          shapeMode={regionState.shapeMode}
          pointA={regionState.pointA}
          polyPoints={regionState.polyPoints}
          region={regionState.region}
          parts={project.parts}
          preselectedPartId={regionState.preselectedPartId}
          onChangeShapeMode={handleChangeRegionShapeMode}
          onUndoPolyPoint={handleUndoRegionPolyPoint}
          onFinishPoly={handleCloseRegionPoly}
          onResetToPickA={() =>
            setRegionState((curr) => ({
              ...curr,
              phase: curr.shapeMode === 'polygon' ? 'pick_poly' : 'pick_a',
              pointA: null,
              normalA: null,
              hitPartIdA: undefined,
              polyPoints: [],
              polyNormals: [],
              polyHitPartIds: [],
              region: null,
            }))
          }
          onStartPickExistingPart={(opts) =>
            setRegionState((curr) => ({
              ...curr,
              phase: 'pick_part',
              pickPartOptions: opts,
            }))
          }
          onCancelPickExistingPart={() =>
            setRegionState((curr) => ({
              ...curr,
              phase: curr.region ? 'ready' : curr.shapeMode === 'polygon' ? 'pick_poly' : 'pick_a',
            }))
          }
          onFillNewMaterial={handleFillRegionWithMaterial}
          onFitExistingPart={handleFitExistingPartToRegion}
          onPunchCutout={handlePunchRegionCutout}
          onClose={handleCloseRegionSelect}
        />
      )}

      {/* Point-to-Point Precision Move Banner (OSNAP A -> B) */}
      {!presentationMode && viewMode === '3d' && p2pMoveState && (
        <div className="fixed top-[58px] left-1/2 z-40 -translate-x-1/2 w-[calc(100vw-24px)] max-w-[520px] rounded-2xl border border-amber-400/55 bg-[#121419]/96 px-3.5 py-2.5 text-zinc-100 shadow-2xl">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Crosshair className="h-4 w-4 text-amber-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-amber-300 truncate">
                  {!p2pMoveState.anchorMm
                    ? `Krok 1/2: Kliknij punkt bazowy A (${p2pMoveState.partIds.length} elem.)`
                    : 'Krok 2/2: Kliknij punkt docelowy B w 3D (OSNAP)'}
                </div>
                <div className="text-[11px] text-zinc-400 truncate">
                  {!p2pMoveState.anchorMm
                    ? 'Przyciąga do narożników, środków krawędzi i płaszczyzn'
                    : `Punkt A: X ${Math.round(p2pMoveState.anchorMm[0])}, Y ${Math.round(p2pMoveState.anchorMm[1])}, Z ${Math.round(p2pMoveState.anchorMm[2])} mm`}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {p2pMoveState.anchorMm && (
                <button
                  type="button"
                  onClick={() => setP2PMoveState((s) => (s ? { ...s, anchorMm: null } : null))}
                  className="min-h-[36px] rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700 cursor-pointer"
                >
                  Zmień A
                </button>
              )}
              <button
                type="button"
                onClick={() => setP2PMoveState(null)}
                className="flex min-h-[36px] items-center gap-1 rounded-lg border border-white/15 bg-zinc-800 px-2.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                <span>Anuluj</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Roof-Plane Trim Target Pick Banner */}
      {!presentationMode && viewMode === '3d' && roofTrimPickIds && (
        <div className="fixed top-[58px] left-1/2 z-40 -translate-x-1/2 w-[calc(100vw-24px)] max-w-[520px] rounded-2xl border border-amber-400/55 bg-[#121419]/96 px-3.5 py-2.5 text-zinc-100 shadow-2xl">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Scissors className="h-4 w-4 text-amber-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-amber-300 truncate">
                  Przytnij pod dach ({roofTrimPickIds.length} elem.)
                </div>
                <div className="text-[11px] text-zinc-400 truncate">
                  Kliknij pochyłą połać dachową lub krokiew, do której dociąć górne krawędzie
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setRoofTrimPickIds(null)}
              className="flex min-h-[36px] items-center gap-1 rounded-lg border border-white/15 bg-zinc-800 px-2.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700 cursor-pointer shrink-0"
            >
              <X className="h-3.5 w-3.5" />
              <span>Anuluj</span>
            </button>
          </div>
        </div>
      )}

      {/* Live 3D Section Plane Cutting Slider HUD (solid dark, zero backdrop-filter over WebGL) */}
      {!presentationMode && viewMode === '3d' && sectionPlane.enabled && !anyModalOpen && (() => {
        const visible = project.parts.filter((p) => !p.hidden);
        let minBound = -1200;
        let maxBound = 1800;
        if (visible.length > 0) {
          let lo = Infinity;
          let hi = -Infinity;
          for (const p of visible) {
            const b = getPartWorldBox(p);
            const a = sectionPlane.axis === 'x' ? b.minX : sectionPlane.axis === 'y' ? b.minY : b.minZ;
            const c = sectionPlane.axis === 'x' ? b.maxX : sectionPlane.axis === 'y' ? b.maxY : b.maxZ;
            if (a < lo) lo = a;
            if (c > hi) hi = c;
          }
          if (Number.isFinite(lo) && Number.isFinite(hi)) {
            minBound = Math.round(lo - 150);
            maxBound = Math.round(hi + 150);
          }
        }
        return (
          <div className="fixed top-[60px] right-3 sm:right-16 z-30 flex flex-wrap items-center gap-2 rounded-2xl border border-amber-500/50 bg-[#121419]/96 px-3 py-2 text-zinc-100 shadow-2xl max-w-[calc(100vw-24px)]">
            <div className="flex items-center gap-1.5">
              <Scissors className="h-3.5 w-3.5 text-amber-400 shrink-0" />
              <span className="text-[11px] font-semibold text-amber-300">Przekrój 3D</span>
            </div>
            <div className="flex items-center gap-1">
              {(['x', 'y', 'z'] as const).map((ax) => (
                <button
                  key={ax}
                  type="button"
                  onClick={() => {
                    let mid = 0;
                    if (visible.length > 0) {
                      let lo = Infinity;
                      let hi = -Infinity;
                      for (const p of visible) {
                        const b = getPartWorldBox(p);
                        const a = ax === 'x' ? b.minX : ax === 'y' ? b.minY : b.minZ;
                        const c = ax === 'x' ? b.maxX : ax === 'y' ? b.maxY : b.maxZ;
                        if (a < lo) lo = a;
                        if (c > hi) hi = c;
                      }
                      if (Number.isFinite(lo) && Number.isFinite(hi)) mid = Math.round((lo + hi) / 2);
                    }
                    setSectionPlane((s) => ({ ...s, axis: ax, offsetMm: mid }));
                  }}
                  className={`min-h-[32px] min-w-[30px] rounded-lg px-2 text-[11px] font-mono-num font-bold uppercase cursor-pointer ${
                    sectionPlane.axis === ax
                      ? 'bg-amber-500 text-zinc-950'
                      : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                  }`}
                >
                  {ax}
                </button>
              ))}
            </div>
            <input
              type="range"
              min={minBound}
              max={maxBound}
              step={5}
              value={Math.max(minBound, Math.min(maxBound, sectionPlane.offsetMm))}
              onChange={(e) =>
                setSectionPlane((s) => ({ ...s, offsetMm: Number(e.target.value) }))
              }
              className="w-28 sm:w-40 accent-amber-500"
            />
            <span className="text-[11px] font-mono-num text-zinc-200 min-w-[54px] text-right">
              {sectionPlane.offsetMm} mm
            </span>
            <button
              type="button"
              onClick={() => setSectionPlane((s) => ({ ...s, invert: !s.invert }))}
              className={`min-h-[32px] rounded-lg px-2 text-[11px] font-medium cursor-pointer border ${
                sectionPlane.invert
                  ? 'border-sky-400/60 bg-sky-500/20 text-sky-200'
                  : 'border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
              }`}
              title="Odwróć stronę przekroju"
            >
              Odwróć
            </button>
            <button
              type="button"
              onClick={() => setSectionPlane((s) => ({ ...s, enabled: false }))}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white cursor-pointer"
              title="Zamknij przekrój 3D"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })()}

      {/* Interactive 3D Target-Picking Banner (Fit to ANY Wall / Frame / Element on Screen) */}
      {!presentationMode && viewMode === '3d' && fitPickState && (() => {
        const srcPart = project.parts.find((p) => p.id === fitPickState.sourcePartId);
        return (
          <div className="studio-glass animate-studio-pop fixed top-[58px] left-1/2 z-40 -translate-x-1/2 w-[calc(100vw-24px)] max-w-[540px] rounded-2xl border border-amber-400/50 bg-zinc-950/92 p-2.5 text-zinc-100 shadow-2xl">
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2 min-w-0">
                <Crosshair className="h-4 w-4 text-amber-400 shrink-0" />
                <span className="text-xs font-semibold text-amber-300 truncate">
                  Wskaż cel w 3D dla: {srcPart?.name ?? 'elementu'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setFitPickState(null)}
                className="flex h-7 items-center gap-1 rounded-lg border border-white/[0.12] bg-white/[0.06] px-2 text-[11px] font-medium text-zinc-200 hover:bg-white/[0.14] cursor-pointer shrink-0"
              >
                <X className="h-3.5 w-3.5" />
                <span>Anuluj</span>
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex flex-1 min-w-[220px] rounded-xl bg-white/[0.05] p-0.5 border border-white/[0.08]">
                {(
                  [
                    ['surface_cover', 'Okładzina (zewn.)'],
                    ['inner_cavity', 'Wypełnij lukę'],
                    ['attach_only', 'Przyklej'],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() =>
                      setFitPickState((prev) => (prev ? { ...prev, mode: m } : prev))
                    }
                    className={`flex-1 rounded-lg py-1.5 px-2 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      fitPickState.mode === m
                        ? 'bg-amber-500 text-zinc-950'
                        : 'text-zinc-300 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex rounded-xl bg-white/[0.05] p-0.5 border border-white/[0.08]">
                {(
                  [
                    ['group', 'Cała grupa / ściana'],
                    ['part', '1 elem.'],
                  ] as const
                ).map(([sc, label]) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() =>
                      setFitPickState((prev) => (prev ? { ...prev, scope: sc } : prev))
                    }
                    className={`rounded-lg py-1.5 px-2 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      fitPickState.scope === sc
                        ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                        : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* 1-Tap Post-Fit Quick Flip Bar (Swap Front/Back Wall Face without opening Inspector) */}
      {!presentationMode &&
        viewMode === '3d' &&
        !fitPickState &&
        !anyModalOpen &&
        !inspectorOpen &&
        lastFitAction &&
        selectedPartId === lastFitAction.sourcePartId && (
          <div className="animate-studio-pop fixed top-[58px] md:top-[104px] left-2.5 md:left-1/2 z-30 md:-translate-x-1/2 max-w-[calc(100vw-68px)] md:max-w-[calc(100vw-48px)] overflow-x-auto cad-scroll flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-zinc-950/95 px-2 py-1 text-zinc-100 shadow-xl">
            <button
              type="button"
              onClick={handleFlipLastFitSide}
              className="flex items-center gap-1.5 rounded-lg bg-amber-500/20 border border-amber-400/40 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/30 cursor-pointer whitespace-nowrap shrink-0"
            >
              <FlipHorizontal2 className="h-3.5 w-3.5" />
              <span>Druga strona</span>
            </button>
            {lastFitAction.mode === 'surface_cover' && (
              <button
                type="button"
                onClick={() => handleFitPartToSpace(lastFitAction.sourcePartId, 'auto', lastFitAction.clearanceMm)}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/45 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/30 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Box className="h-3.5 w-3.5" />
                <span>Wypełnij lukę</span>
              </button>
            )}
            {detectedArchCutoutForFitBar && (
              <button
                type="button"
                onClick={handleApplyDetectedArchCutout}
                className="flex items-center gap-1.5 rounded-lg bg-sky-500/20 border border-sky-400/45 px-2.5 py-1.5 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/30 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Scissors className="h-3.5 w-3.5" />
                <span>Wytnij wejście</span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                handleStartFitTargetPick(
                  lastFitAction.sourcePartId,
                  lastFitAction.mode,
                  lastFitAction.scope,
                  lastFitAction.clearanceMm
                )
              }
              className="flex items-center gap-1 rounded-lg bg-white/[0.06] border border-white/[0.1] px-2 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-white/[0.12] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Crosshair className="h-3.5 w-3.5 text-sky-300" />
              <span>Inny cel</span>
            </button>
            <button
              type="button"
              onClick={() => setLastFitAction(null)}
              aria-label="Zamknij pasek dopasowania"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100 cursor-pointer shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

      {/* 1-Tap Multi-Cavity Cycle Bar (after CSG "Wypełnij lukę" finds multiple bays in a wall/frame) */}
      {!presentationMode &&
        viewMode === '3d' &&
        !fitPickState &&
        !anyModalOpen &&
        !inspectorOpen &&
        !lastFitAction &&
        cavityCycleState &&
        cavityCycleState.options.length > 1 &&
        selectedPartId === cavityCycleState.partId && (
          <div className="animate-studio-pop fixed top-[58px] md:top-[104px] left-2.5 md:left-1/2 z-30 md:-translate-x-1/2 max-w-[calc(100vw-68px)] md:max-w-[calc(100vw-48px)] overflow-x-auto cad-scroll flex items-center gap-1.5 rounded-xl border border-sky-400/45 bg-zinc-950/95 px-2 py-1 text-zinc-100 shadow-xl">
            <button
              type="button"
              onClick={handleCycleCavityAlternative}
              className="flex items-center gap-1.5 rounded-lg bg-sky-500/20 border border-sky-400/45 px-2.5 py-1.5 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/30 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>
                Następna luka ({cavityCycleState.activeIndex + 1}/{cavityCycleState.options.length})
              </span>
            </button>
            <span className="hidden sm:inline px-1.5 text-[11px] text-zinc-400 whitespace-nowrap shrink-0">
              {cavityCycleState.options[cavityCycleState.activeIndex]?.label}
            </span>
            <button
              type="button"
              onClick={() => setCavityCycleState(null)}
              aria-label="Zamknij przełącznik luk"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100 cursor-pointer shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

      {/* Mobile Always-Accessible Floating Quick Strip: Search, Undo, Focus, Multi-Select */}
      {!presentationMode && viewMode === '3d' && !anyModalOpen && !startModalOpen && (
        <div className="md:hidden studio-glass fixed top-[58px] right-2.5 z-20 flex flex-col gap-1 rounded-2xl p-1">
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            aria-label="Szybkie polecenia i wyszukiwarka"
            title="Szukaj polecenia"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-amber-400 active:bg-white/[0.1]"
          >
            <Search className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleUndo}
            disabled={historyPast.length === 0}
            aria-label="Cofnij ostatnią zmianę"
            title="Cofnij"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-200 active:bg-white/[0.1] disabled:opacity-25"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => viewportRef.current?.focusAll()}
            aria-label="Dopasuj widok kamery do projektu"
            title="Dopasuj widok"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-200 active:bg-white/[0.1]"
          >
            <Focus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setMultiSelectMode((prev) => {
                const next = !prev;
                showToast(
                  next
                    ? 'Tryb zaznaczania wielu płyt włączony — tapnij kolejne elementy'
                    : 'Wyłączono zaznaczanie wielu płyt'
                );
                return next;
              });
            }}
            aria-label="Zaznacz wiele elementów"
            title="Zaznacz wiele"
            className={`relative flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
              multiSelectMode
                ? 'bg-amber-500 text-zinc-950'
                : 'text-zinc-200 active:bg-white/[0.1]'
            }`}
          >
            <CheckSquare className="h-4 w-4" />
            {selectedPartIds.length > 1 && (
              <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-sky-500 px-1 text-[9px] font-bold text-white font-mono-num">
                {selectedPartIds.length}
              </span>
            )}
          </button>
        </div>
      )}

      {/* Mobile Floating Multi-Select Quick Pill (1-tap Select All & Add-to-Group) */}
      {!presentationMode && viewMode === '3d' && multiSelectMode && (
        <div className="md:hidden studio-glass animate-studio-pop fixed top-[116px] left-3 right-[62px] z-20 flex items-center justify-between gap-1.5 rounded-2xl border-amber-400/40 px-2.5 py-1.5 text-zinc-100">
          <span className="text-[11px] font-semibold text-amber-300 truncate font-mono-num">
            Zaznaczono: {selectedPartIds.length}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleSelectAllParts}
              className="rounded-lg border border-sky-400/40 bg-sky-500/15 px-2 py-1 text-[11px] font-semibold text-sky-200 active:bg-sky-500 active:text-zinc-950 whitespace-nowrap"
            >
              Wszystko
            </button>
            {canGroupSelected && (
              <button
                type="button"
                onClick={handleGroupSelected}
                className="rounded-lg bg-amber-500 px-2 py-1 text-[11px] font-semibold text-zinc-950 active:bg-amber-400 whitespace-nowrap"
              >
                {addingToExistingGroup ? 'Dodaj do grupy' : 'Grupuj'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setMultiSelectMode(false)}
              className="rounded-lg border border-white/[0.12] bg-white/[0.06] px-2 py-1 text-[11px] font-medium text-zinc-200"
            >
              OK
            </button>
          </div>
        </div>
      )}

      {/* Calm Empty-Scene Action Dock (gated on select tool so it NEVER collides with BottomDock context bars) */}
      {!presentationMode &&
        viewMode === '3d' &&
        project.parts.length === 0 &&
        !anyModalOpen &&
        !startModalOpen &&
        !leftDrawerMode &&
        tool === 'select' &&
        !selectedFastenerId && (
        <div className="studio-sheet animate-studio-pop fixed bottom-[84px] md:bottom-[96px] left-1/2 z-20 -translate-x-1/2 flex flex-wrap items-center justify-center gap-1.5 rounded-2xl p-1.5 max-w-[calc(100vw-20px)]">
          <button
            type="button"
            onClick={() => {
              setEditingCabinetGroupId(null);
              setEditingTemplate(null);
              setCabinetBuilderOpen(true);
            }}
            className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 transition-colors whitespace-nowrap cursor-pointer"
          >
            <LayoutPanelTop className="h-3.5 w-3.5 shrink-0" />
            <span>Kreator szafki</span>
          </button>
          <button
            type="button"
            onClick={() => setTimberModalOpen(true)}
            className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.05] px-3 text-xs font-medium text-zinc-100 hover:bg-white/[0.1] transition-colors whitespace-nowrap cursor-pointer"
          >
            <Hammer className="h-3.5 w-3.5 text-amber-400 shrink-0" />
            <span>Konstrukcja / Dach</span>
          </button>
          <button
            type="button"
            onClick={() => setAddPartOpen(true)}
            className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.05] px-3 text-xs font-medium text-zinc-100 hover:bg-white/[0.1] transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5 text-amber-400 shrink-0" />
            <span>Płyty i AGD</span>
          </button>
          {!project.room?.enabled && (
            <button
              type="button"
              onClick={() => setRoomModalOpen(true)}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.05] px-3 text-xs font-medium text-zinc-100 hover:bg-white/[0.1] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Home className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              <span>Pokój 2D</span>
            </button>
          )}
        </div>
      )}

      {/* Compact CAD View Compass (Desktop/Tablet) */}
      {!presentationMode && viewMode === '3d' && (
        <ViewCube
          inspectorOpen={inspectorOpen && Boolean(selectedPart)}
          cameraProjection={cameraProjection}
          onToggleProjection={handleToggleCameraProjection}
          onSelectView={(preset) => viewportRef.current?.setCameraPreset(preset)}
          onOrbitStep={(dAz, dPol) => viewportRef.current?.orbitByAngles(dAz, dPol)}
          onFocusAll={() => viewportRef.current?.focusAll()}
        />
      )}

      {/* Full-Viewport Realistic 3D CAD Canvas OR Interactive 2D Architectural Plan */}
      <main className={`relative h-full w-full ${presentationMode ? '' : 'pt-12 md:pt-[52px]'}`}>
        <Viewport3D
          ref={viewportRef}
          parts={project.parts}
          fasteners={project.fasteners}
          room={project.room}
          selectedPartId={selectedPartId}
          selectedPartIds={selectedPartIds}
          selectedFastenerId={selectedFastenerId}
          tool={tool}
          activeScrewType={activeScrewType}
          screwJointsOnly={screwJointsOnly}
          snapMm={snapMm}
          magneticSnap={magneticSnap}
          showDimensions={showDimensions}
          xrayMode={xrayMode}
          showFasteners={showFasteners}
          ledUnderCabinet={ledUnderCabinet}
          measurements={measurements}
          explodedAmount={explodedAmount}
          openAmount={openAmount}
          assemblyStep={clampedAssemblyStep}
          assemblyPlan={clampedAssemblyStep > 0 ? assemblyPlan : null}
          materialsVersion={materialsVersion}
          lighting={lighting}
          sceneTheme={sceneTheme}
          cameraProjection={cameraProjection}
          presentationMode={presentationMode}
          autoOrbit={presentationAutoOrbit}
          customTextures={customTextures}
          collidingPartIds={collisionReport.collidingIds}
          fastenerAuditMap={fastenerAuditMap}
          clearances={selectedClearances}
          jointZones={jointZones}
          isParametricCabinetSelected={Boolean(selectedSingleCabinet)}
          onSelectPart={handleSelectPart}
          onSelectFastener={handleSelectFastener}
          onTransformPart={handleTransformPart}
          onBatchTransformParts={handleBatchTransformParts}
          onCloneTransformPart={handleCloneTransformPart}
          onResizePart={handleResizePart}
          onAddMeasurement={handleAddMeasurement}
          onPlaceFastener={handlePlaceFastener}
          onRejectScrewPlacement={(reason) =>
            showToast(`Wkręt zablokowany: ${reason} (wyłącz „Styki”, aby wymusić)`)
          }
          onContextMenu={setContextMenu}
          onDoubleClickPart={handleDoubleClickPart}
          onSetClearanceDistance={handleSetClearanceDistance}
          roomEditMode={roomEditMode}
          selectedRoomWallIndex={selectedRoomWallIndex}
          selectedRoomSlopeWallIndex={selectedRoomSlopeWallIndex}
          selectedLegacySlope={selectedLegacySlope}
          onSelectRoomWall={(idx) => {
            setSelectedRoomWallIndex(idx);
            if (idx !== null) {
              setInspectorOpen(false);
            }
          }}
          onSelectRoomSlope={(wallIdx, isLegacy) => {
            setSelectedRoomSlopeWallIndex(wallIdx);
            setSelectedLegacySlope(Boolean(isLegacy));
            if (wallIdx !== null || isLegacy) {
              setInspectorOpen(false);
            }
          }}
          fitPickActive={Boolean(fitPickState)}
          fitPickSourcePartId={fitPickState?.sourcePartId ?? null}
          onPickFitTarget={handlePickFitTarget}
          sectionPlane={sectionPlane}
          p2pMoveActive={Boolean(p2pMoveState)}
          p2pAnchorMm={p2pMoveState?.anchorMm ?? null}
          onPickP2PPoint={handlePickP2PPoint}
          roofTrimPickActive={Boolean(roofTrimPickIds)}
          onPickRoofTrimPart={handlePickRoofTrimPart}
          regionSelectPhase={regionState.phase}
          regionPointA={regionState.pointA}
          regionNormalA={regionState.normalA}
          regionPolyPoints={regionState.polyPoints}
          regionPolyNormals={regionState.polyNormals}
          regionSelection={regionState.region}
          onPickRegionCorner={handlePickRegionCorner}
          onPickRegionPolyVertex={handlePickRegionPolyVertex}
          onCloseRegionPoly={handleCloseRegionPoly}
          onPickRegionExistingPart={handlePickRegionExistingPart}
          autoConstructorOverlay={
            autoConstructorOverlay || Boolean(previewingConstructorIssue)
          }
          autoConstructorMarkers={autoConstructorMarkers}
          previewAutoFixParts={previewAutoFixParts}
        />

        {/* Direct 3D Wall & Roof Slope Live Inspector Panel */}
        {!presentationMode &&
          viewMode === '3d' &&
          !anyModalOpen &&
          (roomEditMode ||
            selectedRoomWallIndex !== null ||
            selectedRoomSlopeWallIndex !== null ||
            selectedLegacySlope) && (
            <Suspense fallback={null}>
              <Room3DInspectorPanel
                room={project.room ?? DEFAULT_ROOM_CONFIG}
                parts={project.parts}
                roomEditMode={roomEditMode}
                selectedWallIndex={selectedRoomWallIndex}
                selectedSlopeWallIndex={selectedRoomSlopeWallIndex}
                selectedLegacySlope={selectedLegacySlope}
                onSelectWall={(idx) => setSelectedRoomWallIndex(idx)}
                onSelectSlope={(wallIdx, isLegacy) => {
                  setSelectedRoomSlopeWallIndex(wallIdx);
                  setSelectedLegacySlope(Boolean(isLegacy));
                }}
                onUpdateRoom={(nextRoom, toastMsg) => {
                  commitProject((prev) => ({
                    ...prev,
                    room: nextRoom,
                  }));
                  if (toastMsg) showToast(toastMsg);
                }}
                onOpen2DEditor={() => {
                  setRoomEditMode(false);
                  setSelectedRoomWallIndex(null);
                  setSelectedRoomSlopeWallIndex(null);
                  setSelectedLegacySlope(false);
                  setRoomModalOpen(true);
                }}
                onClose={() => {
                  setRoomEditMode(false);
                  setSelectedRoomWallIndex(null);
                  setSelectedRoomSlopeWallIndex(null);
                  setSelectedLegacySlope(false);
                }}
              />
            </Suspense>
          )}

        {/* Interactive 2D Architectural Top-Down Plan Overlay */}
        {!presentationMode && viewMode === 'plan2d' && (
          <div className="absolute inset-0 top-12 md:top-[52px] z-20">
            <Suspense fallback={null}>
              <Plan2DOverlay
                projectName={project.name}
                parts={project.parts}
                room={project.room}
                selectedPartId={selectedPartId}
                selectedPartIds={selectedPartIds}
                snapMm={snapMm}
                magneticSnap={magneticSnap}
                showDimensions={showDimensions}
                onSelectPart={handleSelectPart}
                onMoveParts2D={handleBatchTransformParts}
                onSwitchTo3D={() => setViewMode('3d')}
              />
            </Suspense>
          </div>
        )}
      </main>

      {/* Clean Minimal Client Presentation Studio Overlay */}
      {presentationMode && (
        <div className="pointer-events-none fixed inset-x-0 bottom-5 z-40 flex justify-center px-3">
          <div className="studio-glass pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 rounded-2xl px-3 py-2 text-zinc-100 max-w-[calc(100vw-24px)] shadow-2xl">
            <div className="flex flex-col pr-2 border-r border-white/[0.1] max-w-[180px]">
              <span className="text-xs font-semibold text-white truncate">{project.name}</span>
              <span className="text-[10px] text-zinc-400 font-mono-num">
                {overallDims.width} × {overallDims.height} × {overallDims.depth} mm
              </span>
            </div>

            <div className="flex items-center gap-0.5">
              {(
                [
                  { id: 'iso' as const, label: 'Iso' },
                  { id: 'front' as const, label: 'Przód' },
                  { id: 'right' as const, label: 'Bok' },
                  { id: 'top' as const, label: 'Góra' },
                ] as const
              ).map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => viewportRef.current?.setCameraPreset(v.id)}
                  className="h-8 rounded-lg px-2 text-[11px] font-medium text-zinc-300 hover:bg-white/[0.1] hover:text-white transition-colors cursor-pointer"
                >
                  {v.label}
                </button>
              ))}
            </div>

            <div className="h-4 w-px bg-white/[0.1]" aria-hidden="true" />

            <button
              type="button"
              onClick={() => setPresentationAutoOrbit((v) => !v)}
              className={`flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                presentationAutoOrbit
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                  : 'text-zinc-300 hover:bg-white/[0.1]'
              }`}
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span>360°</span>
            </button>

            <button
              type="button"
              onClick={handleCycleSceneTheme}
              className="flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-zinc-300 hover:bg-white/[0.1] hover:text-white transition-colors cursor-pointer"
              title="Zmień tło sceny"
            >
              <Sun className="h-3.5 w-3.5 text-amber-400" />
              <span className="hidden sm:inline">
                {sceneTheme === 'workshop_dark'
                  ? 'Ciemne'
                  : sceneTheme === 'blueprint_sketch'
                    ? 'Szkic'
                    : 'Jasne'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleSnapshot}
              className="flex h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.06] px-2.5 text-xs font-medium text-zinc-100 hover:bg-white/[0.14] transition-colors cursor-pointer"
              title="Szybki zrzut ekranu PNG"
            >
              <Camera className="h-3.5 w-3.5 text-amber-400" />
              <span>PNG</span>
            </button>

            <button
              type="button"
              onClick={handleSnapshot4K}
              className="flex h-8 items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 transition-colors cursor-pointer"
              title="Wyrenderuj wizualizację 4K Studio PNG do oferty klienta"
            >
              <Camera className="h-3.5 w-3.5 text-amber-300" />
              <span>Render 4K</span>
            </button>

            <button
              type="button"
              onClick={() => void handleExport3D('glb')}
              className="flex h-8 items-center gap-1 rounded-lg border border-violet-400/35 bg-violet-500/15 px-2.5 text-xs font-medium text-violet-200 hover:bg-violet-500/25 transition-colors cursor-pointer"
            >
              <Box className="h-3.5 w-3.5" />
              <span>GLB</span>
            </button>

            <button
              type="button"
              onClick={() => setPresentationMode(false)}
              className="flex h-8 items-center gap-1 rounded-lg bg-amber-500 px-3 text-xs font-semibold text-zinc-950 hover:bg-amber-400 transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              <span>Zakończ</span>
            </button>
          </div>
        </div>
      )}

      {/* Floating Thumb-Friendly Precision Nudge, Flush-Snap & 3-Axis Rotate Pad (Mobile & Desktop) */}
      <PrecisionNudgePad
        open={!presentationMode && viewMode === '3d' && nudgePadOpen && Boolean(selectedPart) && !anyModalOpen && !inspectorOpen}
        defaultTab={tool === 'rotate' ? 'rotate' : 'move'}
        label={
          selectedSingleCabinet?.config.name ??
          selectedSingleTimber?.config.name ??
          (selectedSingleRoof ? 'Dach parametryczny' : undefined) ??
          selectedPart?.name ??
          ''
        }
        selectedCount={selectedPartIds.length}
        isCabinet={Boolean(selectedSingleCabinet || selectedSingleTimber || selectedSingleRoof)}
        locked={Boolean(selectedPart?.locked)}
        currentRotation={selectedPart?.rotation ?? [0, 0, 0]}
        onNudge={handleNudgeSelected}
        onSnapToNeighbor={handleSnapSelectedToNeighbor}
        onRotateAxis={(axis, deg) => handleRotateSelectedAxis(axis, deg)}
        onQuickOrientation={handleQuickOrientation}
        onRotate90={() => {
          if (selectedPartId) handleRotate90Y(selectedPartId);
        }}
        onDropToFloor={() => {
          if (selectedPartId) handleDropToFloor(selectedPartId);
        }}
        onToggleLock={() => {
          const ids = selectedPartIds.length > 0 ? selectedPartIds : selectedPartId ? [selectedPartId] : [];
          if (ids.length > 0) {
            handleTogglePartsLocked(ids, !Boolean(selectedPart?.locked));
          }
        }}
        onClose={() => setNudgePadOpen(false)}
      />

      {/* SketchUp/AutoCAD-style live VCB (Value Control Box) overlay */}
      {!presentationMode && viewMode === '3d' && !anyModalOpen && (
        <CadVcbOverlay
          buffer={vcbBuffer}
          lastAction={vcbLastAction}
          activeTool={tool}
          hasSelection={Boolean(selectedPartId)}
          onSubmit={handleSubmitVcb}
          onCancel={() => setVcbBuffer('')}
        />
      )}

      {/* Right-Click Commercial CAD Context Menu */}
      <ContextMenu
        menu={contextMenu}
        selectedCount={selectedPartIds.length}
        canGroupSelected={canGroupSelected}
        addingToExistingGroup={addingToExistingGroup}
        selectedCanUngroup={selectedCanUngroup}
        canEditParametricCabinet={contextMenuCanEditParametric}
        onClose={() => setContextMenu(null)}
        onOpenInspector={(id) => {
          const p = project.parts.find((x) => x.id === id);
          if (
            p?.groupId &&
            (project.cabinetConfigs?.[p.groupId] ||
              project.timberConfigs?.[p.groupId] ||
              project.roofConfigs?.[p.groupId])
          ) {
            handleSelectGroup(p.groupId);
          } else {
            setSelectedPartId(id);
            setSelectedPartIds([id]);
          }
          setInspectorOpen(true);
        }}
        onEditParametricCabinet={(id) => handleOpenParametricEditorForPart(id)}
        onEditShape2D={(id) => {
          const p = project.parts.find((x) => x.id === id);
          if (p) {
            setSketchEditingPart(p);
            setSketchOpen(true);
          }
        }}
        onFitToSpace={(id) => handleFitPartToSpace(id, 'auto', 0)}
        onFitToAdjacentSurface={(id) => handleFitPartToAdjacentSurface(id, 0)}
        onStartFitTargetPick={(id) => handleStartFitTargetPick(id, 'surface_cover', 'group', 0)}
        onDuplicate={handleDuplicatePart}
        onMirrorDuplicate={(id) => handleMirrorPart(id, true)}
        onMirrorGroupAxis={handleMirrorSelectedGroup}
        onStartP2PMove={handleStartP2PMove}
        onStartRoofTrimPick={handleStartRoofTrimPick}
        onStartRegionSelect={handleStartRegionSelect}
        onRotate90Y={handleRotate90Y}
        onDropToFloor={handleDropToFloor}
        onAutoFastenPart={(id) => handleAutoFasteners(id)}
        onGroupSelected={handleGroupSelected}
        onUngroupSelected={handleUngroupSelected}
        onDeletePart={handleDeletePart}
        onDeleteFastener={handleDeleteFastener}
        onAddPart={() => setAddPartOpen(true)}
        onSketchNew2D={() => {
          setSketchEditingPart(null);
          setSketchOpen(true);
        }}
        onAutoFastenAll={() => handleAutoFasteners()}
        onSelectAll={handleSelectAllParts}
        onFocusAll={() => viewportRef.current?.focusAll()}
      />

      {/* Commercial CAD Left Tool Rail + Slim View Dock + 3-Tab Mobile Sheet */}
      {!presentationMode && (
      <BottomDock
        collapsed={dockCollapsed}
        onToggleCollapse={() => setDockCollapsed((c) => !c)}
        uiMode={uiMode}
        onChangeUiMode={(mode) => {
          handleChangeUiMode(mode);
          showToast(
            mode === 'expert'
              ? 'Tryb Ekspert: odblokowano wkręty, miarkę 3D, RTG i obróbki CNC'
              : 'Tryb Prosty: uproszczony interfejs projektowania'
          );
        }}
        selectionScope={selectionScope}
        onToggleSelectionScope={() => {
          setSelectionScope((prev) => {
            const next = prev === 'group' ? 'part' : 'group';
            setActiveGroupEditId(null);
            showToast(
              next === 'group'
                ? 'Klik zaznacza całą szafkę / grupę (2× klik = pojedyncza płyta)'
                : 'Klik zaznacza zawsze pojedynczą płytę'
            );
            return next;
          });
        }}
        activeGroupEditLabel={
          activeGroupEditId
            ? project.cabinetConfigs?.[activeGroupEditId]?.name ||
              (activeGroupEditId.startsWith('cab_') ? 'Szafka' : activeGroupEditId)
            : null
        }
        onExitGroupEdit={() => {
          if (activeGroupEditId) {
            handleSelectGroup(activeGroupEditId);
          }
          setActiveGroupEditId(null);
        }}
        selectedInGroup={Boolean(selectedPart?.groupId)}
        onSelectWholeGroup={() => {
          if (selectedPart?.groupId) {
            handleSelectGroup(selectedPart.groupId);
          }
        }}
        onEnterSinglePartEdit={() => {
          if (selectedPart?.groupId) {
            setActiveGroupEditId(selectedPart.groupId);
            setSelectedPartIds([selectedPart.id]);
            showToast(`Edycja pojedynczej płyty: ${selectedPart.name}`);
          }
        }}
        nudgePadOpen={nudgePadOpen}
        onToggleNudgePad={() => setNudgePadOpen((v) => !v)}
        multiSelectMode={multiSelectMode}
        onToggleMultiSelectMode={handleToggleMultiSelectMode}
        tool={tool}
        onChangeTool={(nextTool) => {
          setTool(nextTool);
          if (nextTool === 'screw') {
            setExplodedAmount(0);
          }
        }}
        activeScrewType={activeScrewType}
        onChangeScrewType={setActiveScrewType}
        screwJointsOnly={screwJointsOnly}
        onToggleScrewJointsOnly={() => setScrewJointsOnly((v) => !v)}
        snapMm={snapMm}
        onCycleSnap={() => setSnapIdx((i) => (i + 1) % SNAP_STEPS.length)}
        magneticSnap={magneticSnap}
        onToggleMagneticSnap={() => setMagneticSnap((m) => !m)}
        showDimensions={showDimensions}
        onToggleShowDimensions={() => setShowDimensions((d) => !d)}
        xrayMode={xrayMode}
        onToggleXray={() => setXrayMode((x) => !x)}
        showFasteners={showFasteners}
        onToggleShowFasteners={() => setShowFasteners((s) => !s)}
        ledUnderCabinet={ledUnderCabinet}
        onToggleLedUnderCabinet={() => setLedUnderCabinet((l) => !l)}
        measurementsCount={measurements.length}
        onClearMeasurements={() => {
          setMeasurements([]);
          showToast('Wyczyszczono pomiary 3D');
        }}
        explodedAmount={explodedAmount}
        onChangeExploded={setExplodedAmount}
        openAmount={openAmount}
        onChangeOpenAmount={setOpenAmount}
        assemblyStep={assemblyStep}
        onToggleAssemblyMode={() => setAssemblyStep((s) => (s > 0 ? 0 : 1))}
        lighting={lighting}
        onCycleLighting={() => {
          setLighting((curr) => {
            const idx = LIGHTING_ORDER.indexOf(curr);
            return LIGHTING_ORDER[(idx + 1) % LIGHTING_ORDER.length];
          });
        }}
        onCameraPreset={(preset: CameraPreset) =>
          viewportRef.current?.setCameraPreset(preset)
        }
        onFocusAll={() => viewportRef.current?.focusAll()}
        onAutoFasteners={() => handleAutoFasteners()}
        canUndo={historyPast.length > 0}
        canRedo={historyFuture.length > 0}
        undoLabel={undoActionLabel}
        redoLabel={redoActionLabel}
        onUndo={handleUndo}
        onRedo={handleRedo}
        selectedPartName={selectedPart?.name ?? null}
        selectedCabinetName={selectedSingleCabinet?.config.name ?? null}
        selectedCount={selectedPartIds.length}
        selectedIsSingleWholeGroup={selectedIsSingleWholeGroup}
        canGroupSelected={canGroupSelected}
        addingToExistingGroup={addingToExistingGroup}
        selectedCanUngroup={selectedCanUngroup}
        canEditParametricCabinet={selectedHasParametricConfig}
        pairGapLabel={selectedPairGapLabel}
        canFitToSpace={Boolean(
          selectedPart &&
            selectedPartIds.length === 1 &&
            selectedPart.kind !== 'appliance' &&
            !selectedSingleCabinet
        )}
        onFitToSpace={() => {
          if (selectedPartId) handleFitPartToSpace(selectedPartId, 'auto', 0);
        }}
        onFitToAdjacentSurface={() => {
          if (selectedPartId) handleFitPartToAdjacentSurface(selectedPartId, 0);
        }}
        onStartFitTargetPick={(mode) => {
          if (selectedPartId) handleStartFitTargetPick(selectedPartId, mode, 'group', 0);
        }}
        canCutWallArchOpening={Boolean(detectedArchCutoutForSelected)}
        onCutWallArchOpening={handleApplyDetectedArchCutout}
        detectedCavityLabel={detectedCavityLabel}
        onFillSelectedCavity={handleFillSelectedCavity}
        onSelectAllParts={handleSelectAllParts}
        latestMeasurementLabel={latestMeasurementLabel}
        selectedFastenerLabel={
          selectedFastener ? SCREW_MAP[selectedFastener.type].name : null
        }
        onAlignSelected={handleAlignSelected}
        onJoinSelected={handleJoinSelected}
        onDistributeSelected={handleDistributeSelected}
        onGroupSelected={handleGroupSelected}
        onUngroupSelected={handleUngroupSelected}
        onOpenInspector={() => setInspectorOpen(true)}
        onEditParametricCabinet={() => handleOpenParametricEditorForPart(selectedPartId)}
        onRotateSelected90={() => {
          if (selectedPartId) handleRotate90Y(selectedPartId);
        }}
        onRotateAxis={(axis, deg) => handleRotateSelectedAxis(axis, deg)}
        onQuickOrientation={handleQuickOrientation}
        onDuplicateSelected={() => {
          if (selectedPartId) handleDuplicatePart(selectedPartId);
        }}
        onDropSelectedToFloor={() => {
          if (selectedPartId) handleDropToFloor(selectedPartId);
        }}
        onDeleteSelected={() => {
          if (selectedPartId) handleDeletePart(selectedPartId);
        }}
        onDeleteSelectedFastener={() => {
          if (selectedFastenerId) handleDeleteFastener(selectedFastenerId);
        }}
        onOpenProjects={() => setLeftDrawerMode('projects')}
        onOpenTemplates={() => setLeftDrawerMode('templates')}
        onOpenPartsList={() => setLeftDrawerMode('parts')}
        onOpenMaterials={() => setMaterialsModalOpen(true)}
        onOpenCabinetBuilder={() => {
          setEditingCabinetGroupId(null);
          setCabinetBuilderOpen(true);
        }}
        onOpenCutList={() => setCutListOpen(true)}
        onOpenSketch2D={() => {
          setSketchEditingPart(null);
          setSketchOpen(true);
        }}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        onSnapshot={handleSnapshot}
        viewMode={viewMode}
        onToggleViewMode={handleToggleViewMode}
        sceneTheme={sceneTheme}
        onCycleSceneTheme={handleCycleSceneTheme}
        onEnterPresentation={() => {
          setViewMode('3d');
          setInspectorOpen(false);
          setLeftDrawerMode(null);
          setNudgePadOpen(false);
          setPresentationMode(true);
          showToast('Tryb Prezentacji Klienta — naciśnij Esc, aby wrócić');
        }}
        onAddCornerBracket={handleAddCornerBracket}
        onAddArchBetweenPosts={handleAddArchBetweenPosts}
        sectionPlaneEnabled={sectionPlane.enabled}
        onToggleSectionPlane={handleToggleSectionPlane}
        p2pMoveActive={Boolean(p2pMoveState)}
        onStartP2PMove={handleStartP2PMove}
        onStartRoofTrimPick={handleStartRoofTrimPick}
        regionSelectActive={regionState.phase !== 'idle'}
        onStartRegionSelect={handleStartRegionSelect}
        onOpenTimberBuilder={() => setTimberModalOpen(true)}
        onMirrorSelectedGroup={handleMirrorSelectedGroup}
        onApplyCarpentryJoinery={handleApplyCarpentryJoinery}
        onOpenSpacingLayout={() => {
          if (selectedPartIds.length === 0 && !selectedPartId) {
            showToast('Najpierw zaznacz element (np. stopę lub nogę stołu), który chcesz rozstawić.');
            return;
          }
          setSpacingModalOpen(true);
        }}
      />
      )}

      {/* Contextual On-Demand Scene Outliner, Templates & Projects Drawer */}
      {leftDrawerMode !== null && (
        <Suspense fallback={null}>
          <PartsTemplatesDrawer
            mode={leftDrawerMode}
            projects={projectStore.projects}
            activeProjectId={projectStore.activeProjectId}
            parts={project.parts}
            cabinetConfigs={project.cabinetConfigs}
            selectedPartId={selectedPartId}
            selectedPartIds={selectedPartIds}
            fastenerCountsByPart={fastenerCountsByPart}
            collidingPartIds={collisionReport.collidingIds}
            onClose={() => setLeftDrawerMode(null)}
            onSwitchMode={setLeftDrawerMode}
            onSwitchProject={handleSwitchProject}
            onCreateNewProject={handleCreateNewProject}
            onDuplicateProject={handleDuplicateProject}
            onRenameProject={handleRenameProject}
            onDeleteProject={handleDeleteProject}
            onLoadTemplate={handleLoadTemplate}
            onInsertCabinetTemplate={handleInsertCabinetTemplate}
            onEditCabinetTemplate={handleEditCabinetTemplate}
            templates={mergedTemplates}
            templatesLoading={cloudTemplatesLoading}
            templatesError={cloudTemplatesError}
            isCloudSignedIn={Boolean(cloudUser)}
            canSaveCurrentAsTemplate={project.parts.length > 0}
            onOpenCloud={() => setCloudModalOpen(true)}
            onRetryTemplates={handleCloudRetrySync}
            onSaveCurrentAsTemplate={() => void handleSaveCurrentAsTemplate()}
            onDeleteTemplate={(id) => void handleDeleteCloudTemplate(id)}
            onRestoreStarterTemplates={() => void handleRestoreStarterTemplates()}
            onSelectPart={(id) => {
              const p = project.parts.find((x) => x.id === id);
              if (p?.groupId) {
                setActiveGroupEditId(p.groupId);
              }
              setSelectedPartId(id);
              setSelectedPartIds([id]);
              setSelectedFastenerId(null);
              setInspectorOpen(true);
              if (window.innerWidth < 640) {
                setLeftDrawerMode(null);
              }
            }}
            onSelectGroup={(groupId) => {
              handleSelectGroup(groupId);
              setInspectorOpen(true);
              if (window.innerWidth < 640) {
                setLeftDrawerMode(null);
              }
            }}
            onSelectAllParts={handleSelectAllParts}
            onTogglePartsHidden={handleTogglePartsHidden}
            onTogglePartsLocked={handleTogglePartsLocked}
            onDeletePart={handleDeletePart}
            onDeleteParts={handleDeleteParts}
          />
        </Suspense>
      )}

      <InspectorDrawer
        open={inspectorOpen && Boolean(selectedPart)}
        uiMode={uiMode}
        part={selectedPart}
        selectedParts={selectedParts}
        allParts={project.parts}
        partFasteners={selectedPartFasteners}
        hasParametricConfig={selectedHasParametricConfig}
        parametricCabinetConfig={selectedSingleCabinet?.config ?? null}
        parametricCabinetGroupId={selectedSingleCabinet?.groupId ?? null}
        parametricTimberConfig={selectedSingleTimber?.config ?? null}
        parametricTimberGroupId={selectedSingleTimber?.groupId ?? null}
        parametricRoofConfig={selectedSingleRoof?.config ?? null}
        parametricRoofGroupId={selectedSingleRoof?.groupId ?? null}
        totalParametricCabinets={totalParametricCabinets}
        materialsVersion={materialsVersion}
        customTextures={customTextures}
        isColliding={Boolean(selectedPart && collisionReport.collidingIds.has(selectedPart.id))}
        clearances={selectedClearances}
        fastenerAuditMap={fastenerAuditMap}
        shelfDeflection={selectedPart ? shelfDeflectionMap.get(selectedPart.id) : undefined}
        timberDeflection={selectedPart ? timberDeflectionMap.get(selectedPart.id) : undefined}
        groupTimberAudits={(() => {
          const gId = selectedSingleTimber?.groupId ?? selectedSingleRoof?.groupId;
          if (!gId) return [];
          const out = [];
          for (const p of project.parts) {
            if (p.groupId === gId) {
              const audit = timberDeflectionMap.get(p.id);
              if (audit) out.push(audit);
            }
          }
          return out;
        })()}
        doorSwingCollision={
          selectedPart
            ? doorSwingCollisions.find((c) => c.doorId === selectedPart.id)
            : undefined
        }
        drawerPulloutCollision={
          selectedPart
            ? drawerPulloutCollisions.find((c) => c.drawerId === selectedPart.id)
            : undefined
        }
        countertopBridgeIssues={
          selectedPart
            ? countertopBridgeIssues.filter((i) => i.partId === selectedPart.id)
            : []
        }
        countertopCount={countertopCount}
        groupBounds={selectedGroupBounds}
        onSmartResizeGroup={handleSmartResizeGroup}
        onClose={() => setInspectorOpen(false)}
        onUpdatePart={handleUpdatePart}
        onBatchUpdateParts={handleBatchUpdateParts}
        onSelectPartIds={(ids) => {
          setSelectedPartIds(ids);
          setSelectedPartId(ids[0] ?? null);
          setSelectedFastenerId(null);
        }}
        onSetClearanceDistance={handleSetClearanceDistance}
        onOpenParametricEditor={() => handleOpenParametricEditorForPart(selectedPartId)}
        onUpdateParametricCabinet={handleUpdateParametricCabinet}
        onApplyGlobalCabinetParams={handleApplyGlobalCabinetParams}
        onUpdateParametricTimber={handleUpdateParametricTimber}
        onUpdateParametricRoof={handleUpdateParametricRoof}
        onRefitStandaloneRoof={handleRefitStandaloneRoof}
        onSaveCabinetAsTemplate={(cfg) => void handleSaveCabinetAsTemplate(cfg)}
        onGroupSelected={handleGroupSelected}
        onUngroupSelected={handleUngroupSelected}
        onLinkComponent={handleLinkComponentInstances}
        onUnlinkComponent={handleUnlinkComponentInstance}
        onDuplicatePart={handleDuplicatePart}
        onDeletePart={handleDeletePart}
        onDeleteFastener={handleDeleteFastener}
        onClearPartFasteners={handleClearPartFasteners}
        onSetCustomTexture={handleSetCustomTexture}
        onEditPartShape={(part) => {
          setSketchEditingPart(part);
          setSketchOpen(true);
        }}
        onMirrorPart={handleMirrorPart}
        onDistributeShelves={handleDistributeShelves}
        onFitPartToSpace={handleFitPartToSpace}
        onFitPartToAdjacentSurface={handleFitPartToAdjacentSurface}
        onStartFitTargetPick={handleStartFitTargetPick}
        onFitPartToTarget={handleFitPartToTargetDirect}
        onFlipLastFitSide={handleFlipLastFitSide}
        canFlipLastFitSide={Boolean(
          lastFitAction && selectedPart && lastFitAction.sourcePartId === selectedPart.id
        )}
        onMergeCountertops={handleMergeCountertops}
        onSyncApplianceCutouts={handleSyncApplianceCutouts}
        onLinearArray={handleLinearArray}
        onGenerateWallCladding={handleGenerateWallCladding}
        onMirrorGroup={handleMirrorSelectedGroup}
        onStartP2PMove={handleStartP2PMove}
        onStartRoofTrimPick={handleStartRoofTrimPick}
        onStartRegionSelect={handleStartRegionSelect}
        onApplyCarpentryJoinery={handleApplyCarpentryJoinery}
        constraints={project.constraints}
        onAddConstraints={handleAddConstraints}
        onUpdateConstraint={handleUpdateConstraint}
        onDeleteConstraint={handleDeleteConstraint}
      />

      <Suspense fallback={null}>
        {addPartOpen && (
          <AddPartDrawer
            open={addPartOpen}
            materialsVersion={materialsVersion}
            customTextures={customTextures}
            onClose={() => setAddPartOpen(false)}
            onAddPart={handleAddPart}
            onAddPartsGroup={handleAddPartsGroup}
            onOpenCustomSketch={() => {
              setSketchEditingPart(null);
              setSketchOpen(true);
            }}
            onOpenCabinetBuilder={() => {
              setEditingCabinetGroupId(null);
              setEditingTemplate(null);
              setCabinetBuilderOpen(true);
            }}
            onOpenTimberBuilder={() => setTimberModalOpen(true)}
            onOpenMaterialsManager={() => setMaterialsModalOpen(true)}
          />
        )}

        {materialsModalOpen && (
          <MaterialsManagerModal
            open={materialsModalOpen}
            config={materialsConfig}
            materialsVersion={materialsVersion}
            customTextures={customTextures}
            onClose={() => setMaterialsModalOpen(false)}
            onChangeConfig={handleChangeMaterialsConfig}
            onSetCustomTexture={handleSetCustomTexture}
          />
        )}

        {cabinetBuilderOpen && (
          <CabinetBuilderModal
            open={cabinetBuilderOpen}
            existingParts={project.parts}
            selectedPartId={selectedPartId}
            room={project.room}
            editingCabinet={editingCabinetProp}
            editingTemplate={editingTemplate}
            savedCabinetTemplates={savedCabinetTemplates}
            onClose={() => {
              setCabinetBuilderOpen(false);
              setEditingCabinetGroupId(null);
              setEditingTemplate(null);
            }}
            onInsertCabinet={handleInsertCabinet}
            onUpdateCabinet={handleUpdateParametricCabinet}
            onSaveAsTemplate={(cfg, existingId) => void handleSaveCabinetAsTemplate(cfg, existingId)}
          />
        )}

        {sketchOpen && (
          <ShapeSketchModal
            open={sketchOpen}
            editingPart={sketchEditingPart}
            customTextures={customTextures}
            onClose={() => {
              setSketchOpen(false);
              setSketchEditingPart(null);
            }}
            onSaveNewPart={handleAddPart}
            onUpdateExistingPart={(id, patch) => {
              handleUpdatePart(id, patch);
              showToast('Zaktualizowano kształt 2D');
            }}
          />
        )}

        {roomModalOpen && (
          <RoomSettingsModal
            open={roomModalOpen}
            parts={project.parts}
            room={project.room}
            roomIssues={roomIssues}
            onClose={() => setRoomModalOpen(false)}
            onSaveRoom={(nextRoom, nextParts) => {
              const prevPartsCount = project.parts.length;
              commitProject((prev) => ({
                ...prev,
                room: nextRoom,
                parts: nextParts ?? prev.parts,
              }));
              if (nextParts && nextParts.length > 0 && prevPartsCount === 0) {
                setTimeout(() => viewportRef.current?.focusAll(), 50);
              }
              const appCount = (nextParts ?? project.parts).filter(
                (p) => p.kind === 'appliance'
              ).length;
              showToast(
                nextRoom.enabled
                  ? appCount > 0
                    ? `Zapisano pomieszczenie ${nextRoom.widthMm}×${nextRoom.depthMm} mm (${appCount} szt. wyposażenia 3D)`
                    : `Zapisano pomieszczenie ${nextRoom.widthMm}×${nextRoom.depthMm} mm (wys. ${nextRoom.heightMm} mm)`
                  : 'Wyłączono podgląd pomieszczenia 3D'
              );
            }}
          />
        )}

        {cutListOpen && (
          <CutListModal
            open={cutListOpen}
            project={project}
            materialsVersion={materialsVersion}
            fastenerAuditMap={fastenerAuditMap}
            shelfDeflectionMap={shelfDeflectionMap}
            timberDeflectionMap={timberDeflectionMap}
            roomIssues={roomIssues}
            doorSwingCollisions={doorSwingCollisions}
            drawerPulloutCollisions={drawerPulloutCollisions}
            countertopBridgeIssues={countertopBridgeIssues}
            collisionCount={collisionReport.pairs.length}
            quoteSettings={quoteSettings}
            onChangeQuoteSettings={setQuoteSettings}
            onCaptureSnapshot={() => viewportRef.current?.captureSnapshot() ?? null}
            onOpenClientPreview={handleOpenClientPreview}
            onUpdateCncToolMagazine={handleUpdateCncToolMagazine}
            onClose={() => setCutListOpen(false)}
            onImportProject={(imported) => {
              const importedCopy: FurnitureProject = {
                ...imported,
                id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                updatedAt: Date.now(),
              };
              setProjectStore((store) => ({
                activeProjectId: importedCopy.id,
                projects: [importedCopy, ...store.projects],
              }));
              setHistoryPast([]);
              setHistoryFuture([]);
              setSelectedPartId(null);
              setSelectedPartIds([]);
              setSelectedFastenerId(null);
              setContextMenu(null);
              setExplodedAmount(0);
              setTimeout(() => viewportRef.current?.focusAll(), 40);
              showToast(`Zaimportowano jako nowy projekt: ${importedCopy.name}`);
            }}
            onImportError={(msg) => showToast(msg)}
          />
        )}

        {startModalOpen && (
          <StartWorkspaceModal
            open={startModalOpen}
            projects={projectStore.projects}
            activeProjectId={projectStore.activeProjectId}
            templates={mergedTemplates}
            templatesLoading={cloudTemplatesLoading}
            templatesError={cloudTemplatesError}
            isCloudSignedIn={Boolean(cloudUser)}
            skipOnStartup={skipStartModal}
            onToggleSkipOnStartup={handleToggleSkipStartModal}
            onClose={() => setStartModalOpen(false)}
            onOpenCloud={() => setCloudModalOpen(true)}
            onStartRoom={() => {
              ensureCleanProjectForStart('Projekt pomieszczenia');
              setStartModalOpen(false);
              setRoomModalOpen(true);
            }}
            onStartCabinet={() => {
              ensureCleanProjectForStart('Projekt mebla');
              setStartModalOpen(false);
              setEditingCabinetGroupId(null);
              setCabinetBuilderOpen(true);
            }}
            onStartTimber={() => {
              ensureCleanProjectForStart('Konstrukcja drewniana');
              setStartModalOpen(false);
              setTimberModalOpen(true);
            }}
            onStartSketch={() => {
              ensureCleanProjectForStart('Projekt ze szkicu');
              setStartModalOpen(false);
              setSketchEditingPart(null);
              setSketchOpen(true);
            }}
            onStartAddPart={() => {
              ensureCleanProjectForStart('Własny mebel');
              setStartModalOpen(false);
              setAddPartOpen(true);
            }}
            onStartBlank={() => {
              ensureCleanProjectForStart('Nowy projekt');
              setStartModalOpen(false);
            }}
            onSelectTemplate={(tpl) => {
              setStartModalOpen(false);
              if (project.parts.length > 0 || project.room?.enabled) {
                const tplCopy: FurnitureProject = {
                  ...structuredClone(tpl.project),
                  id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                  updatedAt: Date.now(),
                };
                setProjectStore((store) => ({
                  activeProjectId: tplCopy.id,
                  projects: [tplCopy, ...store.projects],
                }));
                setHistoryPast([]);
                setHistoryFuture([]);
                setSelectedPartId(null);
                setSelectedPartIds([]);
                setSelectedFastenerId(null);
                setContextMenu(null);
                setInspectorOpen(false);
                setExplodedAmount(0);
                setTimeout(() => viewportRef.current?.focusAll(), 40);
                showToast(`Wczytano szablon: ${tpl.project.name}`);
              } else {
                handleLoadTemplate(tpl.project);
              }
            }}
            onResumeProject={(id) => {
              setStartModalOpen(false);
              handleSwitchProject(id);
            }}
          />
        )}

        {shortcutsOpen && (
          <ShortcutsHelpModal
            open={shortcutsOpen}
            onClose={() => setShortcutsOpen(false)}
          />
        )}

        {cloudModalOpen && (
          <CloudAccountModal
            open={cloudModalOpen}
            user={cloudUser}
            authReady={cloudAuthReady}
            syncStatus={cloudSyncStatus}
            syncError={cloudSyncError}
            cloudProjectsCount={cloudProjectsCount}
            cloudTemplatesCount={cloudTemplates.length}
            localProjectsCount={projectStore.projects.length}
            customMaterialsCount={materialsConfig.customMaterials.length}
            lastSyncedAt={lastCloudSyncedAt}
            onClose={() => setCloudModalOpen(false)}
            onSignInGoogle={handleCloudSignInGoogle}
            onSignOut={handleCloudSignOut}
            onForceUploadAll={handleCloudForceUploadAll}
            onRetrySync={handleCloudRetrySync}
          />
        )}

        {commandPaletteOpen && (
          <CommandPaletteModal
            open={commandPaletteOpen}
            onClose={() => setCommandPaletteOpen(false)}
            projects={projectStore.projects}
            activeProjectId={projectStore.activeProjectId}
            parts={project.parts}
            uiMode={uiMode}
            xrayMode={xrayMode}
            ledUnderCabinet={ledUnderCabinet}
            showDimensions={showDimensions}
            magneticSnap={magneticSnap}
            openAmount={openAmount}
            assemblyStep={assemblyStep}
            onOpenRoom={() => setRoomModalOpen(true)}
            onOpenCabinetBuilder={() => {
              setEditingCabinetGroupId(null);
              setCabinetBuilderOpen(true);
            }}
            onOpenTimberBuilder={() => setTimberModalOpen(true)}
            onOpenDiagnostics={() => setDiagnosticsOpen(true)}
            diagnosticsCount={totalDiagnosticsCount}
            onEnableExpertMode={() => handleChangeUiMode('expert')}
            onOpenAddPart={() => setAddPartOpen(true)}
            onOpenSketch2D={() => {
              setSketchEditingPart(null);
              setSketchOpen(true);
            }}
            onOpenCutList={() => setCutListOpen(true)}
            onOpenMaterials={() => setMaterialsModalOpen(true)}
            onOpenProjects={() => setLeftDrawerMode('projects')}
            onOpenTemplates={() => setLeftDrawerMode('templates')}
            onOpenPartsList={() => setLeftDrawerMode('parts')}
            onOpenCloud={() => setCloudModalOpen(true)}
            onOpenShortcuts={() => setShortcutsOpen(true)}
            onOpenStartModal={() => setStartModalOpen(true)}
            onCreateNewProject={handleCreateNewProject}
            onSwitchProject={handleSwitchProject}
            onSelectAndFocusPart={(id) => {
              const p = project.parts.find((x) => x.id === id);
              if (p?.groupId) setActiveGroupEditId(p.groupId);
              setSelectedPartId(id);
              setSelectedPartIds([id]);
              setSelectedFastenerId(null);
              viewportRef.current?.focusPart(id);
            }}
            onChangeTool={(nextTool) => {
              setTool(nextTool);
              if (nextTool === 'screw') setExplodedAmount(0);
            }}
            onCameraPreset={(preset) => viewportRef.current?.setCameraPreset(preset)}
            onFocusAll={() => viewportRef.current?.focusAll()}
            onToggleXray={() => setXrayMode((v) => !v)}
            onToggleLed={() => setLedUnderCabinet((v) => !v)}
            onToggleDimensions={() => setShowDimensions((v) => !v)}
            onToggleMagneticSnap={() => setMagneticSnap((v) => !v)}
            onToggleOpenFronts={() => setOpenAmount((v) => (v > 0.1 ? 0 : 1))}
            onToggleAssembly={() => setAssemblyStep((s) => (s > 0 ? 0 : 1))}
            onToggleUiMode={() =>
              handleChangeUiMode(uiMode === 'expert' ? 'simple' : 'expert')
            }
            onAutoFasteners={() => handleAutoFasteners()}
            onSnapshot={handleSnapshot}
            onOpenSaveProject={() => setSaveProjectModalOpen(true)}
            onOpenSpacingLayout={() => {
              if (selectedPartIds.length === 0 && !selectedPartId) {
                showToast('Najpierw zaznacz element (np. stopę lub nogę stołu), który chcesz rozstawić.');
                return;
              }
              setSpacingModalOpen(true);
            }}
          />
        )}

        {timberModalOpen && (
          <TimberStructureModal
            open={timberModalOpen}
            parts={project.parts}
            selectedPartIds={selectedPartIds}
            onClose={() => setTimberModalOpen(false)}
            onInsertStructure={handleInsertTimberStructure}
          />
        )}

        {diagnosticsOpen && (
          <DiagnosticsModal
            open={diagnosticsOpen}
            initialTab={diagnosticsInitialTab}
            onClose={() => setDiagnosticsOpen(false)}
            parts={project.parts}
            fasteners={project.fasteners}
            collisionReport={collisionReport}
            fastenerAuditMap={fastenerAuditMap}
            shelfDeflectionMap={shelfDeflectionMap}
            timberDeflectionMap={timberDeflectionMap}
            roomIssues={roomIssues}
            doorSwingCollisions={doorSwingCollisions}
            drawerPulloutCollisions={drawerPulloutCollisions}
            countertopBridgeIssues={countertopBridgeIssues}
            autoConstructorAudit={autoConstructorAudit}
            structureProfile={structureProfile}
            onChangeStructureProfile={setStructureProfile}
            snowZone={snowZone}
            onChangeSnowZone={setSnowZone}
            autoConstructorOverlay={autoConstructorOverlay}
            onToggleAutoConstructorOverlay={() =>
              setAutoConstructorOverlay((v) => !v)
            }
            onPreviewConstructorFix={handlePreviewConstructorFix}
            onApplyConstructorFix={handleApplyConstructorFix}
            onApplyAllConstructorFixes={handleApplyAllConstructorFixes}
            onRunAutoFasteners={() => handleAutoFasteners()}
            onFocusPart={(partId, secondaryPartId, focusPointMm) => {
              if (partId) {
                const p = project.parts.find((x) => x.id === partId);
                if (p?.groupId) setActiveGroupEditId(p.groupId);
                setSelectedPartId(partId);
                setSelectedPartIds(
                  secondaryPartId ? [partId, secondaryPartId] : [partId]
                );
                setSelectedFastenerId(null);
                if (focusPointMm) {
                  viewportRef.current?.focusPoint(focusPointMm, 800);
                } else {
                  viewportRef.current?.focusPart(partId);
                }
              } else if (focusPointMm) {
                viewportRef.current?.focusPoint(focusPointMm, 850);
              }
            }}
            onOpenRoom={() => setRoomModalOpen(true)}
            onOpenCutList={() => setCutListOpen(true)}
          />
        )}

        {saveProjectModalOpen && (
          <SaveProjectModal
            open={saveProjectModalOpen}
            currentName={project.name}
            partsCount={project.parts.length}
            isCloudSignedIn={Boolean(cloudUser)}
            onClose={() => setSaveProjectModalOpen(false)}
            onSaveRename={handleSaveProjectRename}
            onSaveAsCopy={handleSaveProjectAsCopy}
          />
        )}

        {spacingModalOpen && (
          <SpacingLayoutModal
            open={spacingModalOpen}
            selectedParts={
              selectedPartIds.length > 0
                ? project.parts.filter((p) => selectedPartIds.includes(p.id))
                : selectedPart
                  ? [selectedPart]
                  : []
            }
            onClose={() => setSpacingModalOpen(false)}
            onApply={handleApplySpacingLayout}
          />
        )}

        {clientSharePayload && (
          <ClientShareViewer
            payload={clientSharePayload}
            isPreviewFromEditor={isClientPreviewFromEditor}
            onExitPreview={() => {
              setClientSharePayload(null);
              setIsClientPreviewFromEditor(false);
            }}
            onOpenCopyInEditor={handleOpenSharedCopyInEditor}
          />
        )}
      </Suspense>

      <PWAStatusOverlays
        needRefresh={pwa.needRefresh}
        offlineReady={pwa.offlineReady}
        isUpdating={pwa.isUpdating}
        isOnline={pwa.isOnline}
        onApplyUpdate={() => void pwa.applyUpdate()}
        onDismissUpdate={pwa.dismissUpdate}
        onDismissOfflineReady={pwa.dismissOfflineReady}
      />
    </div>
  );
}
