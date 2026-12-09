export type BuiltInMaterialId =
  | 'osb3'
  | 'oak_craft'
  | 'walnut'
  | 'birch_plywood'
  | 'white_matte'
  | 'anthracite_matte'
  | 'hdf_white'
  | 'hdf_black'
  | 'concrete_top'
  | 'steel_black'
  | 'steel_galv'
  | 'glass_clear'
  | 'pine_timber'
  | 'spruce_plank'
  | 'larch_impregnated'
  | 'styrofoam_eps'
  | 'mineral_wool'
  | 'roof_shingle'
  | 'mdf_raw_18'
  | 'white_16_drawer'
  | 'oak_36_thick'
  | 'countertop_4100_600'
  | 'countertop_4100_920';

export type MaterialId = BuiltInMaterialId | (string & {});

export type PartKind =
  | 'panel'
  | 'sloped'
  | 'profile'
  | 'door'
  | 'countertop'
  | 'custom'
  | 'appliance';

export type ApplianceCategory = 'kitchen' | 'bathroom' | 'wardrobe' | 'living';

export type ApplianceModel =
  | 'wardrobe_rod'
  | 'induction_hob'
  | 'kitchen_sink'
  | 'builtin_oven'
  | 'wire_cargo'
  | 'fridge_freezer'
  | 'dishwasher_60'
  | 'range_hood'
  | 'microwave_builtin'
  | 'wc_geberit'
  | 'wc_low_cistern'
  | 'wc_high_cistern'
  | 'bathroom_sink'
  | 'shower_cabin'
  | 'bathtub_170'
  | 'washing_machine'
  | 'tumble_dryer'
  | 'towel_radiator'
  | 'led_mirror'
  | 'bed_double'
  | 'bed_single'
  | 'dressing_bench'
  | 'tv_65'
  | 'sofa_3seat'
  | 'office_chair'
  | 'desk_monitor_set'
  | 'coffee_table';

export type AlignMode =
  | 'left'
  | 'right'
  | 'centerX'
  | 'bottom'
  | 'top'
  | 'front'
  | 'back';

export type ScrewType =
  | 'wood_4x45'
  | 'confirmat_7x50'
  | 'minifix_15'
  | 'bolt_m8'
  | 'dowel_8x35';

export type HandleSide = 'left' | 'right' | 'top' | 'none';

export type HandleStyle = 'bar' | 'tip_on' | 'gola_j' | 'chamfer_45';

export type HandlePitchMm = 96 | 128 | 160 | 192 | 320;

export type DrawerStackPattern = 'equal' | 'kitchen_1_2_2' | 'kitchen_1_1_2' | 'top_cutlery';

/** Polish snow load zones per PN-EN 1991-1-3 (charakterystyczne obciążenie śniegiem gruntu sk [kN/m²]) */
export type SnowLoadZone = 1 | 2 | 3 | 4 | 5;

export const SNOW_ZONE_LOAD_KN_M2: Record<SnowLoadZone, number> = {
  1: 0.7,
  2: 0.9,
  3: 1.2,
  4: 1.6,
  5: 2.0,
};

export const SNOW_ZONE_LABELS: Record<SnowLoadZone, string> = {
  1: 'Strefa I (0,7 kN/m² — zachód PL)',
  2: 'Strefa II (0,9 kN/m² — centrum PL)',
  3: 'Strefa III (1,2 kN/m² — wschód / północ PL)',
  4: 'Strefa IV (1,6 kN/m² — Suwalszczyzna / podgórze)',
  5: 'Strefa V (2,0 kN/m² — tereny górskie)',
};

export type SurfaceFinish = 'matte' | 'satin' | 'gloss';

export type DrawerSlideType = 'none' | 'ball_26mm' | 'undermount_blum' | 'tandembox_metabox';

export type EditorTool = 'select' | 'move' | 'rotate' | 'resize' | 'screw' | 'measure';

export type CameraPreset = 'iso' | 'front' | 'back' | 'left' | 'right' | 'side' | 'top' | 'bottom';

export type StudioLighting = 'daylight' | 'studio' | 'warm' | 'photoreal';

export type SceneBackdropTheme = 'studio_light' | 'workshop_dark' | 'blueprint_sketch';

export type MaterialCategory =
  | 'Płyty konstrukcyjne'
  | 'Płyty meblowe'
  | 'Blaty'
  | 'Budowa i ogród'
  | 'Izolacja i dach'
  | 'Stal i szkło';

export interface MaterialMeta {
  id: MaterialId;
  name: string;
  shortName: string;
  category: MaterialCategory;
  defaultThicknessMm: number;
  sheetWidthMm: number;
  sheetHeightMm: number;
  pricePerM2Pln: number;
  swatchFallbackHex: string;
  isCustom?: boolean;
  grainDirectional?: boolean;
  /** Standard stock bar length for linear profiles (e.g. 6000 mm steel, 4000 mm timber) */
  barLengthMm?: number;
  /** Available commercial lengths (mm) for 1D optimization, e.g. [3000, 4000, 5000, 6000] */
  commercialBarLengthsMm?: number[];
  /** Price per linear meter (PLN/mb) for 1D linear profile cutting (steel / fixed-section) */
  pricePerLinearMPln?: number;
  /** Volume-based price per cubic meter (PLN/m³) for structural timber C24/KVH (scales automatically with cross-section) */
  pricePerM3Pln?: number;
}

export interface BuiltInMaterialOverride {
  pricePerM2Pln?: number;
  sheetWidthMm?: number;
  sheetHeightMm?: number;
  defaultThicknessMm?: number;
  barLengthMm?: number;
  pricePerLinearMPln?: number;
  pricePerM3Pln?: number;
}

export interface MaterialsCatalogConfig {
  customMaterials: MaterialMeta[];
  builtInOverrides: Partial<Record<BuiltInMaterialId, BuiltInMaterialOverride>>;
}

export interface ScrewMeta {
  id: ScrewType;
  name: string;
  shortName: string;
  diameterMm: number;
  lengthMm: number;
  usage: string;
  colorHex: string;
}

export type EdgeBandingThickness = 0 | 0.8 | 2;

export interface EdgeBandingConfig {
  thicknessMm: EdgeBandingThickness;
  /** Front / Top / Left / Right edges (L1, L2, W1, W2) */
  top?: boolean;
  bottom?: boolean;
  left?: boolean;
  right?: boolean;
  /** Optional independent per-edge ABS thickness (overrides thicknessMm for that specific edge, e.g. 2 mm front + 0.8 mm rear) */
  topThicknessMm?: EdgeBandingThickness;
  bottomThicknessMm?: EdgeBandingThickness;
  leftThicknessMm?: EdgeBandingThickness;
  rightThicknessMm?: EdgeBandingThickness;
}

/** Resolves effective ABS edge-banding thickness (0, 0.8, or 2 mm) on a single edge, supporting per-edge overrides */
export function getEdgeThicknessMm(
  eb: EdgeBandingConfig | undefined,
  edge: 'top' | 'bottom' | 'left' | 'right'
): EdgeBandingThickness {
  if (!eb) return 0;
  const override =
    edge === 'top'
      ? eb.topThicknessMm
      : edge === 'bottom'
      ? eb.bottomThicknessMm
      : edge === 'left'
      ? eb.leftThicknessMm
      : eb.rightThicknessMm;
  if (override !== undefined) return override;
  const enabled =
    edge === 'top'
      ? eb.top
      : edge === 'bottom'
      ? eb.bottom
      : edge === 'left'
      ? eb.left
      : eb.right;
  return enabled ? eb.thicknessMm : 0;
}

export type ArchCutoutStyle = 'semicircle' | 'segmental' | 'gothic' | 'elliptical';

export type CutoutOpenEdge = 'none' | 'bottom' | 'top' | 'left' | 'right';

export type FitTargetMode = 'surface_cover' | 'inner_cavity' | 'attach_only';

export type FitTargetScope = 'group' | 'part';

/** Internal or edge-open cutout (arch doorway, sink, hob, grommet, oval, window) relative to board face center */
export interface PartCutout {
  id: string;
  shape: 'rect' | 'circle' | 'arch' | 'oval';
  /** Offset along the board's primary X/width span from center (mm) */
  xMm: number;
  /** Offset along the board's primary Y/depth span from center (mm) */
  yMm: number;
  /** Width for rectangular/arch/oval cutout (mm) */
  widthMm: number;
  /** Total height for rectangular/arch/oval cutout (mm) */
  heightMm: number;
  /** Diameter for circular cutout (mm) */
  diameterMm?: number;
  /** Arch curve profile when shape === 'arch' */
  archStyle?: ArchCutoutStyle;
  /** Arch rise height (mm) from spring line to apex for segmental/gothic/elliptical arches */
  archRiseMm?: number;
  /** Whether the cutout opens out to a board edge (e.g. 'bottom' for arched doghouse doorway) */
  openEdge?: CutoutOpenEdge;
  label?: string;
}

/** Back/bottom dado groove (nut / wpust pod plecy HDF) */
export interface DadoGrooveConfig {
  enabled: boolean;
  edge: 'back' | 'bottom' | 'top';
  /** Distance from outer edge to groove center (mm), e.g. 16 mm */
  insetMm: number;
  /** Groove width (mm), e.g. 4 mm for 3–4 mm HDF */
  widthMm: number;
  /** Groove depth (mm), e.g. 8–10 mm */
  depthMm: number;
}

/** Recessed aluminum LED strip groove (frez pod profil LED np. 10×8 mm) */
export interface LedGrooveConfig {
  enabled: boolean;
  edge: 'front' | 'back' | 'left' | 'right';
  /** Distance from edge to LED groove center (mm), e.g. 45 mm */
  insetMm: number;
  /** Channel width (mm), e.g. 10 or 12 mm */
  widthMm: number;
  /** Channel depth (mm), e.g. 8 mm */
  depthMm: number;
}

/** Workshop offcut / scrap board remnant available for 2D nesting before buying fresh sheets */
export interface OffcutRemnant {
  id: string;
  materialId: MaterialId;
  thicknessMm: number;
  /** Length along grain (mm) */
  lengthMm: number;
  /** Width across grain (mm) */
  widthMm: number;
  quantity: number;
  label?: string;
}

/** 45-degree miter chamfer edges (zacinanie na 45° / gerung) */
export interface MiterEdgesConfig {
  left?: boolean;
  right?: boolean;
  top?: boolean;
  bottom?: boolean;
}

export type CarpentryJoineryKind =
  | 'half_lap'
  | 'mortise'
  | 'tenon'
  | 'dovetail_notch'
  | 'dovetail_tenon'
  | 'birdsmouth';

export interface CarpentryJoineryOp {
  id: string;
  kind: CarpentryJoineryKind;
  /** Position along the longest beam axis: start (-), end (+), or middle (offsetMm from center) */
  end: 'start' | 'end' | 'middle';
  /** Face from which the notch/mortise is milled */
  face: 'front' | 'back' | 'top' | 'bottom';
  /** Length of notch/tenon along the beam's long axis (mm) */
  lengthMm: number;
  /** Depth of notch/mortise/shoulder (mm) */
  depthMm: number;
  /** Width of mortise/tenon pocket across beam width (mm) */
  widthMm?: number;
  /** Offset from beam center along long axis when end === 'middle' (mm) */
  offsetMm?: number;
  label?: string;
}

export type TimberConnectorKind =
  | 'angle_bracket_90'
  | 'joist_hanger'
  | 'nail_plate'
  | 'carriage_bolt_m10';

export interface SectionPlaneState {
  enabled: boolean;
  axis: 'x' | 'y' | 'z';
  /** Slice coordinate in world mm along active axis */
  offsetMm: number;
  invert: boolean;
}

export type Region3DPlacement = 'front' | 'inside' | 'back';

export type Region3DShapeMode = 'rect' | 'polygon';

export interface Region3DSelection {
  /** 'rect' for 2-corner rectangle, 'polygon' for arbitrary N-vertex contour (e.g. U-shape around opening) */
  mode?: Region3DShapeMode;
  /** First snapped 3D corner in mm */
  pointA: [number, number, number];
  /** Second snapped 3D corner in mm */
  pointB: [number, number, number];
  /** Ordered 3D world vertices in mm when mode === 'polygon' */
  polygonPointsMm?: [number, number, number][];
  /** Ordered local 2D vertices in mm (centered on bounding box, matching customPolygon convention) */
  polygon2DMm?: [number, number][];
  /** True planar surface area in m² */
  areaM2?: number;
  /** Inferred normal / thickness axis of the selected area ('x' | 'y' | 'z') */
  planeAxis: 'x' | 'y' | 'z';
  /** Outward face normal direction (+1 or -1) along planeAxis facing the user */
  outwardSign: 1 | -1;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  /** Primary planar width in mm */
  spanUMm: number;
  /** Primary planar height in mm */
  spanVMm: number;
  /** Span along planeAxis (e.g. frame depth if front-to-back corners were picked) */
  depthSpanMm: number;
  hitPartIdA?: string;
  hitPartIdB?: string;
}

export interface FurniturePart {
  id: string;
  name: string;
  kind: PartKind;
  materialId: MaterialId;
  /** Width in mm (local X axis) */
  width: number;
  /** Height in mm (local Y axis) */
  height: number;
  /** Depth / Thickness in mm (local Z axis) */
  depth: number;
  /** Center position in mm (world X, Y, Z; floor is Y = 0) */
  position: [number, number, number];
  /** Euler rotation in degrees [rx, ry, rz] (UI display & backwards-compatible serialization) */
  rotation: [number, number, number];
  /** Optional canonical unit quaternion [qx, qy, qz, qw] eliminating Euler XYZ gimbal lock at pitch = ±90° */
  orientationQuat?: [number, number, number, number];
  /** Top-left corner vertical drop in mm (for sloped panels) */
  slopeTopLeft?: number;
  /** Top-right corner vertical drop in mm (for sloped panels) */
  slopeTopRight?: number;
  /** Bottom-left corner vertical lift in mm (for sloped panels) */
  slopeBottomLeft?: number;
  /** Bottom-right corner vertical lift in mm (for sloped panels) */
  slopeBottomRight?: number;
  /** Angled saw miter cut at start end of timber/steel profile or roof deck (-60..60 deg) */
  beamCutStartDeg?: number;
  /** Angled saw miter cut at far end of timber/steel profile or roof deck (-60..60 deg) */
  beamCutEndDeg?: number;
  /** Optional local axis sliced by beamCutStartDeg / beamCutEndDeg; defaults to longest axis for profiles or tilt axis for sloped panels */
  beamCutAxis?: 'x' | 'y' | 'z';
  /** Handle placement for cabinet doors/drawers */
  handleSide?: HandleSide;
  /** Front opening style: classic bar handle, handleless Tip-On, Gola J-profile, or 45° chamfer pull */
  handleStyle?: HandleStyle;
  /** Center-to-center screw pitch for bar handles (96 / 128 / 160 / 192 / 320 mm) */
  handlePitchMm?: HandlePitchMm;
  /** Handle mounting orientation on front face */
  handleOrientation?: 'vertical' | 'horizontal';
  /** Rotate texture grain 90 degrees */
  grainRotated?: boolean;
  /** Custom 2D polygon vertices [xMm, yMm] centered around (0, 0) for kind === 'custom' */
  customPolygon?: [number, number][];
  /** Optional interior 2D hole rings [xMm, yMm][] in the same coordinate space as customPolygon (e.g. window openings inside an insulation sheet) */
  customHoles?: [number, number][][];
  /** Parametric hollow curved timber arch beam (keeps constant beamWidthMm cross-section when resized) */
  archBeam?: {
    beamWidthMm: number;
    style: ArchCutoutStyle;
  };
  /** Optional edge banding (okleina ABS/PCV) for cut list & sizing */
  edgeBanding?: EdgeBandingConfig;
  /** Optional group name/id so grouped parts move & smart-resize together */
  groupId?: string;
  /** Optional shared Component Definition ID — editing dimensions/material/joinery/holes propagates to all linked instances */
  componentDefId?: string;
  /** Surface lacquer finish for Studio PBR rendering */
  surfaceFinish?: SurfaceFinish;
  /** Rounded corners fillet radius in mm (R) */
  cornerRadiusMm?: number;
  /** Internal rectangular or circular cutouts (sink, hob, cable grommet, pipes) */
  cutouts?: PartCutout[];
  /** Dado groove (nut pod plecy HDF) */
  dadoGroove?: DadoGrooveConfig;
  /** Recessed aluminum LED strip channel groove (frez pod profil LED) */
  ledGroove?: LedGrooveConfig;
  /** 45-degree mitered edges (gerung) */
  miter45?: MiterEdgesConfig;
  /** Cabinet door hinge side & count (Ø35 mm cup hinges) */
  hingeSide?: HandleSide;
  hingeCount?: number;
  /** Drawer slide hardware specification (counted on drawer front/box) */
  drawerSlideType?: DrawerSlideType;
  /** Nominal commercial drawer slide length NL in mm (250, 270, 300, 350, 400, 450, 500, 550) */
  drawerNominalLengthMm?: number;
  /** Optional hardware role tag for BOM counting & nesting exclusion */
  hardwareTag?:
    | 'leg'
    | 'drawer_front'
    | 'drawer_box'
    | 'tandembox_side'
    | 'gola_profile'
    | 'wall_hanger'
    | 'plinth_clip'
    | 'door_overlay'
    | 'door_inset'
    | 'sliding_door'
    | 'flap_door'
    | 'wall_filler'
    | 'timber_connector'
    | 'post_anchor'
    | 'vent_grille'
    | 'countertop_bolt'
    | 'h_profile_hdf';
  /** Shared ID linking drawer/door fronts that must be nested contiguously for continuous wood grain */
  grainMatchGroupId?: string;
  /** Ordering rank (0, 1, 2... from bottom to top or left to right) inside grainMatchGroupId */
  grainMatchOrder?: number;
  /** Structural carpentry joinery notches (half-lap, mortise, tenon, dovetail) */
  joinery?: CarpentryJoineryOp[];
  /** Galvanized structural timber connector type (when hardwareTag === 'timber_connector') */
  connectorKind?: TimberConnectorKind;
  /** Nesting stock classification override: auto-detect, 2D sheet, or 1D linear bar */
  stockMode?: 'auto' | 'sheet' | 'linear';
  /** Enable dual System 32 (Ø5 mm every 32 mm, 37 mm inset) adjustable shelf-pin drilling rows */
  system32ShelfHoles?: boolean;
  /** Horizontal slide direction and travel (mm) for sliding wardrobe doors */
  slidingDirection?: 'left' | 'right';
  slidingTravelMm?: number;
  /** Procedural 3D interior accessory or kitchen appliance model (when kind === 'appliance') */
  applianceModel?: ApplianceModel;
  /** Optional unit price in PLN for appliance/interior accessory BOM */
  appliancePricePln?: number;
  /** Optional manufacturer catalog hardware SKU (Blum, Hettich, Simpson Strong-Tie, Rothoblaas) */
  catalogHardwareSku?: string;
  /** Outliner visibility toggle (when true, hidden from 3D viewport & raycasting) */
  hidden?: boolean;
  /** Outliner lock toggle (when true, cannot be moved, rotated, or resized) */
  locked?: boolean;
}

export interface Fastener {
  id: string;
  partId: string;
  type: ScrewType;
  /** Position in parent part's local space (mm) */
  localPosition: [number, number, number];
  /** Outward surface normal in parent part's local space */
  localNormal: [number, number, number];
  /** Optional mating board ID this fastener connects into (enables live joint sync!) */
  targetPartId?: string;
  /** Contact axis along which the joint sits */
  jointAxis?: 'x' | 'y' | 'z';
  /** Normalized 0..1 parametric offset along the contact patch's long span */
  jointParamU?: number;
}

export interface MeasureSegment {
  id: string;
  startMm: [number, number, number];
  endMm: [number, number, number];
}

export interface QuoteSettings {
  companyName: string;
  companyNip?: string;
  companyPhone?: string;
  companyEmail?: string;
  companyLogoDataUrl?: string;
  clientName: string;
  deliveryLeadDays?: number;
  offerValidDays?: number;
  hideMarginOnClientOffer?: boolean;
  cuttingPricePerMbPln: number;
  edgeBandingPricePerMbPln: number;
  /** Technological waste allowance (%) for edgebanding machine lead-in/lead-out (default 15%) */
  edgeBandingWastePct?: number;
  hingePricePln: number;
  /** Legacy fallback slide pair price */
  slidePairPricePln: number;
  /** Ball-bearing side slide 26/45 mm (PLN/pair) */
  slideBallPricePln?: number;
  /** Blum Movento / Tandem undermount slide (PLN/pair) */
  slideUndermountPricePln?: number;
  /** Full Blum Tandembox / Merivobox metal drawer kit (PLN/set) */
  slideTandemboxPricePln?: number;
  handlePricePln: number;
  legPricePln: number;
  /** Adjustable plastic kitchen plinth leg H100/H150 (PLN/pc) */
  adjustableLegPricePln?: number;
  /** Wall cabinet hanger bracket pair Camar/Libra/Blum (PLN/pair) */
  wallHangerPairPricePln?: number;
  /** Galvanized wall hanging rail (PLN/mb) */
  mountingRailPerMPln?: number;
  fastenerPricePln: number;
  flapLiftPricePln?: number;
  connectorPricePln?: number;
  /** CNC / workshop cutout fee (sink, hob, vent grille, grommet) in PLN/cutout */
  cutoutPricePln?: number;
  /** Dado groove (nut HDF) milling rate in PLN/mb */
  dadoGroovePerMPln?: number;
  /** Recessed aluminum LED channel milling rate in PLN/mb */
  ledGroovePerMPln?: number;
  /** CNC System 32 / multi-bore machining fee per bored board in PLN/board */
  cncDrillingPerBoardPln?: number;
  /** Countertop miter joint with tension bolts (śruby rzymskie) in PLN/joint */
  countertopMiterJointPricePln?: number;
  /** Galvanized steel H/U timber post anchor base (PLN/pc) */
  postAnchorPricePln?: number;
  /** Plinth ventilation grille 200 cm² for built-in fridge/oven (PLN/pc) */
  ventGrillePricePln?: number;
  /** Silicone plinth floor sealing strip (PLN/mb) */
  plinthSealPerMPln?: number;
  /** Countertop tension bolt "śruba rzymska" M6/M8 (PLN/pc, 3 pcs per L-joint) */
  countertopBoltPricePln?: number;
  /** Adjustable shelf support pin Ø5 mm (podpórka półki, PLN/pc) */
  shelfPinPricePln?: number;
  /** PVC/ALU H-profile connector strip for split 3 mm HDF backs (listwa łącząca H, PLN/mb) */
  hdfHProfilePerMPln?: number;
  /** Snap-on plinth mounting clip for kitchen legs (klips cokołowy, PLN/pc) */
  plinthClipPricePln?: number;
  /** Small 3.5×16 mm Euro/wood mounting screws for hinges, slides, hangers (wkręty drobne, PLN/pc) */
  smallScrewPricePln?: number;
  /** Workshop assembly & machining hours (robocizna warsztatowa) */
  laborHours: number;
  /** Workshop hourly rate (PLN/h) */
  laborRatePln: number;
  /** On-site client installation hours (montaż u klienta) */
  installationHours?: number;
  /** On-site installation hourly rate (PLN/h) */
  installationRatePln?: number;
  /** Delivery & transport fee (transport i wniesienie, PLN) */
  transportCostPln?: number;
  marginPercent: number;
  vatPercent: 8 | 23;
  notes: string;
}

export const DEFAULT_QUOTE_SETTINGS: QuoteSettings = {
  companyName: 'Moja Pracownia Stolarska',
  companyNip: '',
  companyPhone: '',
  companyEmail: '',
  companyLogoDataUrl: '',
  clientName: 'Klient indywidualny',
  deliveryLeadDays: 14,
  offerValidDays: 14,
  hideMarginOnClientOffer: true,
  cuttingPricePerMbPln: 3.5,
  edgeBandingPricePerMbPln: 7.5,
  edgeBandingWastePct: 15,
  hingePricePln: 18,
  slidePairPricePln: 85,
  slideBallPricePln: 28,
  slideUndermountPricePln: 160,
  slideTandemboxPricePln: 240,
  handlePricePln: 24,
  legPricePln: 8,
  adjustableLegPricePln: 4.5,
  wallHangerPairPricePln: 26,
  mountingRailPerMPln: 22,
  fastenerPricePln: 0.45,
  flapLiftPricePln: 145,
  connectorPricePln: 9.5,
  cutoutPricePln: 45,
  dadoGroovePerMPln: 8,
  ledGroovePerMPln: 18,
  cncDrillingPerBoardPln: 12,
  countertopMiterJointPricePln: 120,
  postAnchorPricePln: 34,
  ventGrillePricePln: 28,
  plinthSealPerMPln: 9,
  countertopBoltPricePln: 6.5,
  shelfPinPricePln: 0.35,
  hdfHProfilePerMPln: 8.5,
  plinthClipPricePln: 2.2,
  smallScrewPricePln: 0.12,
  laborHours: 8,
  laborRatePln: 110,
  installationHours: 0,
  installationRatePln: 140,
  transportCostPln: 0,
  marginPercent: 20,
  vatPercent: 23,
  notes: 'Cena obejmuje materiał, rozkrój, okleinowanie ABS (+15% zapas), obróbki CNC, okucia oraz montaż próbny na warsztacie.',
};

export type RoomObstacleType = 'socket' | 'pipe' | 'radiator' | 'window';

export interface RoomObstacle {
  id: string;
  type: RoomObstacleType;
  label: string;
  wall: 'back' | 'left' | 'right';
  /** Horizontal offset along the wall from its left/back edge (mm) */
  offsetMm: number;
  /** Height of obstacle bottom from floor (mm) */
  elevationMm: number;
  widthMm: number;
  heightMm: number;
  /** Protrusion out from wall into the room (mm) */
  depthMm: number;
}

export interface RoomVertex {
  id: string;
  /** World X coordinate in mm */
  xMm: number;
  /** World Z coordinate in mm */
  zMm: number;
}

export type RoomOpeningType =
  | 'door_single'
  | 'door_double'
  | 'window'
  | 'window_balcony'
  | 'arch';

export interface RoomOpening {
  id: string;
  type: RoomOpeningType;
  label: string;
  /** Index of wall segment floorPoints[wallIndex] -> floorPoints[(wallIndex+1)%n] */
  wallIndex: number;
  /** Distance along wall from start vertex to opening start edge (mm) */
  offsetMm: number;
  /** Opening clear width (mm) */
  widthMm: number;
  /** Opening clear height (mm) */
  heightMm: number;
  /** Sill height from floor (mm): 0 for doors/balcony/arch, ~850-900 for windows */
  sillHeightMm: number;
  /** For hinged doors: opens into the room (true) or outward (false) */
  swingInward?: boolean;
  /** For single doors: hinge side looking from inside the room */
  hingeSide?: 'left' | 'right';
}

export type RoomWallObstacleType =
  | 'socket'
  | 'switch'
  | 'radiator'
  | 'pipe'
  | 'vent'
  | 'wc_geberit'
  | 'wc_low_cistern'
  | 'wc_high_cistern';

export interface RoomWallObstacle {
  id: string;
  type: RoomWallObstacleType;
  label: string;
  /** Index of wall segment floorPoints[wallIndex] -> floorPoints[(wallIndex+1)%n] */
  wallIndex: number;
  /** Distance along wall from start vertex to obstacle left edge (mm) */
  offsetMm: number;
  /** Height of obstacle bottom from floor (mm) */
  elevationMm: number;
  widthMm: number;
  heightMm: number;
  /** Protrusion into room from inner wall surface (mm) */
  depthMm: number;
}

export type RoomWallFinish =
  | 'white_plaster'
  | 'warm_alabaster'
  | 'warm_greige'
  | 'light_concrete'
  | 'sage_plaster'
  | 'anthracite_accent';

export type RoomFloorFinish =
  | 'oak_parquet'
  | 'herringbone_oak'
  | 'concrete_screed'
  | 'ceramic_tile'
  | 'dark_walnut';

export type RoomCutawayMode = 'smart_cutaway' | 'solid' | 'translucent';

export interface RoomStyle {
  wallFinish: RoomWallFinish;
  floorFinish: RoomFloorFinish;
  showBaseboards: boolean;
  baseboardHeightMm: number;
  wallCutawayMode: RoomCutawayMode;
}

export const DEFAULT_ROOM_STYLE: RoomStyle = {
  wallFinish: 'warm_alabaster',
  floorFinish: 'oak_parquet',
  showBaseboards: true,
  baseboardHeightMm: 80,
  wallCutawayMode: 'smart_cutaway',
};

export interface RoomSlopedCeiling {
  enabled: boolean;
  side: 'left' | 'right';
  /** Knee wall height where slope starts (mm), e.g. 1350 mm */
  kneeWallHeightMm: number;
  /** Horizontal run of the ceiling slope into the room (mm) */
  slopeWidthMm: number;
}

export interface RoomWallSlope {
  /** Polygon wall segment index where the knee wall sits */
  wallIndex: number;
  /** Knee wall height along this wall (mm), e.g. 1200 mm */
  kneeWallHeightMm: number;
  /** Horizontal run of the roof slope inward from this wall (mm), e.g. 1600 mm */
  slopeDepthMm: number;
}

export interface RoomConfig {
  enabled: boolean;
  /** Total room / alcove width (X, centered around 0, mm) — synced with polygon bounds */
  widthMm: number;
  /** Ceiling height (Y from floor, mm) */
  heightMm: number;
  /** Distance from back wall to front of room (mm) — synced with polygon bounds */
  depthMm: number;
  /** World Z coordinate of the inner face of the back wall (mm), default -320 */
  backWallZMm: number;
  showBackWall: boolean;
  showLeftWall: boolean;
  showRightWall: boolean;
  showCeiling: boolean;
  slopedCeiling: RoomSlopedCeiling;
  /** Per-wall roof slopes attached to any polygon wall segment(s) */
  wallSlopes?: RoomWallSlope[];
  /** Legacy rectangular wall obstacles (kept for backward compatibility) */
  obstacles: RoomObstacle[];
  /** Custom 2D architectural floorplan polygon vertices in world (xMm, zMm) */
  floorPoints?: RoomVertex[];
  /** Architectural wall thickness (mm), default 120 */
  wallThicknessMm?: number;
  /** Optional wall segment indices manually hidden in 3D */
  hiddenWallIndices?: number[];
  /** Doors, windows, balcony doors, and open passages placed on polygon walls */
  openings?: RoomOpening[];
  /** Radiators, sockets, pipes, switches, vents mounted on polygon walls */
  wallObstacles?: RoomWallObstacle[];
  /** Visual architectural finish & 3D cutaway display style */
  style?: RoomStyle;
}

export const DEFAULT_ROOM_CONFIG: RoomConfig = {
  enabled: false,
  widthMm: 3400,
  heightMm: 2600,
  depthMm: 2800,
  backWallZMm: -340,
  showBackWall: true,
  showLeftWall: true,
  showRightWall: true,
  showCeiling: false,
  slopedCeiling: {
    enabled: false,
    side: 'right',
    kneeWallHeightMm: 1350,
    slopeWidthMm: 1600,
  },
  obstacles: [],
  floorPoints: [
    { id: 'v_0', xMm: -1700, zMm: -340 },
    { id: 'v_1', xMm: 1700, zMm: -340 },
    { id: 'v_2', xMm: 1700, zMm: 2460 },
    { id: 'v_3', xMm: -1700, zMm: 2460 },
  ],
  wallThicknessMm: 120,
  hiddenWallIndices: [],
  openings: [],
  wallObstacles: [],
  style: { ...DEFAULT_ROOM_STYLE },
};

export type CabinetPresetId =
  | 'base_kitchen'
  | 'corner_l'
  | 'wall_corner_l'
  | 'drawer_chest'
  | 'wall_cabinet'
  | 'wardrobe'
  | 'sliding_wardrobe'
  | 'tv_console'
  | 'steel_rack'
  | 'oven_tower'
  | 'sink_cabinet'
  | 'dishwasher_bay'
  | 'tall_pantry'
  | 'fridge_tower'
  | 'kitchen_island';

export type CabinetPlacementMode = 'auto' | 'right' | 'left' | 'back_wall' | 'center';

export type ResizeAnchorMode = 'left' | 'center' | 'right';

export interface ParametricCabinetConfig {
  name: string;
  preset: CabinetPresetId;
  widthMm: number;
  heightMm: number;
  depthMm: number;
  boardThicknessMm: number;
  /** Floor clearance / plinth height (0 = sitting flat on floor, e.g. 100mm for kitchen legs/plinth) */
  plinthHeightMm: number;
  /** Elevation from floor (e.g. 1400mm for hanging wall cabinet) */
  elevationYmm: number;
  plinthStyle: 'plinth_board' | 'legs' | 'kitchen_legs' | 'none';
  /** Full top deck vs 2 upper stretchers (trawersy) for kitchen base cabinets */
  topType: 'full_panel' | 'stretchers';
  /** Internal vertical dividers (0, 1, or 2 bays) */
  verticalDividers: 0 | 1 | 2;
  shelfCount: number;
  drawerCount: number;
  /** Drawer front height distribution pattern (equal vs asymmetric kitchen stacks) */
  drawerStackPattern?: DrawerStackPattern;
  doorMode: 'none' | 'single_left' | 'single_right' | 'double' | 'flap_up';
  frontType: 'overlay' | 'inset';
  frontGapMm: number;
  handleStyle: HandleStyle;
  /** Bar handle screw pitch in mm (96 / 128 / 160 / 192 / 320) for CNC drilling maps */
  handlePitchMm?: HandlePitchMm;
  backType: 'hdf_grooved' | 'hdf_nailed' | 'none';
  slideType: DrawerSlideType;
  /** Optional wall filler strip (blenda przyścienna) for flush installation against uneven walls */
  wallFillerSide: 'none' | 'left' | 'right' | 'both';
  wallFillerWidthMm: number;
  /** Enable System 32 shelf-pin Ø5 drilling rows on vertical walls */
  system32Holes: boolean;
  /** Blind panel width for L-corner blind kitchen cabinet */
  cornerBlindWidthMm?: number;
  /** Include oval chrome wardrobe hanging rod inside upper bay */
  addWardrobeRod?: boolean;
  /** Include recessed 10×8 mm LED aluminum strip groove in bottom deck (wall cabinets) or sides */
  addLedGroove?: boolean;
  corpusMaterialId: MaterialId;
  frontMaterialId: MaterialId;
  frontFinish: SurfaceFinish;
  addCountertop: boolean;
  countertopMaterialId: MaterialId;
  autoFasteners: boolean;
  fastenerType: ScrewType;
  /** Corpus joinery assembly style: sides through (boki zewnętrzne), bottom through (dno pod bokami — standard kuchenny na nóżkach), or both decks through (wieńce nakładane) */
  corpusConstruction?: 'sides_through' | 'bottom_through' | 'decks_through';
  /** Material used for wooden drawer boxes (16 mm white chipboard, corpus decor, or 16 mm birch plywood) */
  drawerBoxMaterial?: 'white_16' | 'corpus_16' | 'birch_plywood_16';
  /** Add middle Gola C-profile aluminum channel (30 mm gap + CNC side notches) between drawer rows when handleStyle === 'gola_j' */
  golaMiddleProfile?: boolean;
  /** Group drawer fronts for continuous wood-grain matching (ciągłość usłojenia) during 2D sheet nesting */
  continuousFrontGrain?: boolean;
  /** Persistent Y-axis rotation in world degrees so rotated cabinets never snap back to 0° on rebuild */
  rotationYDeg?: number;
  /** Which horizontal edge stays fixed when widthMm changes ('left' | 'center' | 'right') */
  resizeAnchor?: ResizeAnchorMode;
  /** When true, resizing widthMm cascades/shifts aligned neighboring cabinets along the row */
  cascadeNeighbors?: boolean;
}

export type TimberRoofType = 'gable' | 'shed' | 'flat' | 'none';
export type TimberCladdingStyle = 'none' | 'panel' | 'vertical_boards' | 'horizontal_boards';
export type TimberInsulationType = 'none' | 'styrofoam_eps' | 'mineral_wool';

export interface TimberStructureConfig {
  name: string;
  widthMm: number;
  depthMm: number;
  wallHeightMm: number;
  postSizeMm: number;
  frameMaterial: MaterialId;
  roofType: TimberRoofType;
  roofPitchDeg: number;
  overhangMm: number;
  rafterSpacingMm: number;
  roofMaterial: MaterialId;
  /** Separate waterproofing roof layer (e.g. 4 mm bituminous shingle on top of OSB/plank deck) */
  roofCovering?: 'none' | 'roof_shingle';
  addFloor: boolean;
  /** Pressure-treated larch floor joists lifting OSB/plank floor off damp ground */
  addFloorJoists?: boolean;
  floorMaterial: MaterialId;
  /** Galvanized steel H-anchors under corner posts when structure has no floor deck */
  addPostAnchors?: boolean;
  /** 45° carpentry wind knee braces (miecze / zastrzały) under top wall plates */
  addKneeBraces?: boolean;
  /** Horizontal gable collar ties (jętki dachowe) stiffening opposing rafters */
  addCollarTies?: boolean;
  /** Counter-battens 25×50 + roof battens 40×50 @ 350 mm on sloped roof planes */
  addRoofBattens?: boolean;
  /** Polish PN-EN 1991-1-3 snow load zone (1..5) for Eurocode 5 structural checks */
  snowZone?: SnowLoadZone;
  insulation: TimberInsulationType;
  claddingStyle: TimberCladdingStyle;
  claddingMaterial: MaterialId;
  claddingThicknessMm: number;
  claddingBoardWidthMm: number;
  addArchEntrance: boolean;
  archWidthMm: number;
  archHeightMm: number;
  archStyle: ArchCutoutStyle;
  addCornerBrackets: boolean;
  autoFasteners: boolean;
  /** Persistent Y-axis rotation in degrees */
  rotationYDeg?: number;
}

export type StandaloneRoofType = 'gable' | 'shed' | 'flat';
export type RoofRidgeAxis = 'z' | 'x';
export type ShedSlopeDirection = 'back' | 'front' | 'left' | 'right';

export interface StandaloneRoofConfig {
  roofType: StandaloneRoofType;
  widthMm: number;
  depthMm: number;
  centerXMm: number;
  centerZMm: number;
  baseYMm: number;
  pitchDeg: number;
  overhangEaveMm: number;
  overhangGableMm: number;
  ridgeAxis: RoofRidgeAxis;
  shedSlopeDir: ShedSlopeDirection;
  includeRafters: boolean;
  rafterWidthMm: number;
  rafterHeightMm: number;
  rafterSpacingMm: number;
  rafterMaterial: MaterialId;
  includeDeck: boolean;
  deckThicknessMm: number;
  deckMaterial: MaterialId;
  includeGables: boolean;
  gableThicknessMm: number;
  gableMaterial: MaterialId;
  includeBirdsmouth?: boolean;
  includeEaveBlocking?: boolean;
  includeFascia?: boolean;
  includeRidgeCap?: boolean;
  includeCollarTies?: boolean;
  includeRoofCovering?: boolean;
  /** Counter-battens 25×50 + roof battens 40×50 @ 350 mm on sloped roof planes */
  includeRoofBattens?: boolean;
  /** Polish PN-EN 1991-1-3 snow load zone (1..5) for Eurocode 5 structural checks */
  snowZone?: SnowLoadZone;
  autoFasteners?: boolean;
  groupRoof: boolean;
  /** Persistent extra Y-axis rotation in degrees */
  rotationYDeg?: number;
}

export type PartConstraintKind =
  | 'rest_on_top'
  | 'face_offset'
  | 'align_center'
  | 'span_between'
  | 'coaxial'
  | 'parallel_angle';

export type PartConstraintEdge =
  | 'minX'
  | 'maxX'
  | 'minY'
  | 'maxY'
  | 'minZ'
  | 'maxZ';

export interface PartConstraint {
  id: string;
  kind: PartConstraintKind;
  /** The driven/dependent part that automatically follows anchor changes */
  targetPartId: string;
  /** The driving/anchor part */
  anchorPartId: string;
  /** Optional second anchor part (used by span_between) */
  secondaryAnchorPartId?: string;
  /** Axis used by align_center, span_between, coaxial, or parallel_angle */
  axis?: 'x' | 'y' | 'z';
  /** Face/edge on anchor used by face_offset */
  anchorEdge?: PartConstraintEdge;
  /** Face/edge on target used by face_offset */
  targetEdge?: PartConstraintEdge;
  /** Signed millimeter offset (targetEdge - anchorEdge = offsetMm) */
  offsetMm?: number;
  /** Optional relative angle offset in degrees (used by parallel_angle) */
  angleOffsetDeg?: number;
  /** Optional safe arithmetic formula overriding offsetMm using project globalParams (e.g. "(H - 3*T)/2") */
  formula?: string;
  enabled?: boolean;
  label?: string;
}

export type CncToolKind = 'drill' | 'hinge_borer' | 'endmill' | 'saw_groover';

export interface CncToolDefinition {
  id: string;
  /** Machine magazine slot / T-code number (e.g. 1 -> T01, 101 -> T101) */
  toolNumber: number;
  name: string;
  kind: CncToolKind;
  diameterMm: number;
  maxDepthMm: number;
  rpm: number;
  feedMmMin: number;
  plungeMmMin: number;
  stepdownMm: number;
}

export interface FurnitureProject {
  id: string;
  name: string;
  parts: FurniturePart[];
  fasteners: Fastener[];
  room?: RoomConfig;
  /** Parametric geometric constraints / mates between parts */
  constraints?: PartConstraint[];
  /** Global parametric CAD variables used by constraint formulas (e.g. { H: 720, T: 18 }) */
  globalParams?: Record<string, number>;
  /** Custom CNC machine tool magazine configuration */
  cncToolMagazine?: CncToolDefinition[];
  /** Saved parametric generator configurations keyed by groupId so cabinets can be re-edited later */
  cabinetConfigs?: Record<string, ParametricCabinetConfig>;
  /** Saved parametric timber structure configurations keyed by groupId for live re-editing */
  timberConfigs?: Record<string, TimberStructureConfig>;
  /** Saved parametric standalone roof configurations keyed by groupId for live re-editing */
  roofConfigs?: Record<string, StandaloneRoofConfig>;
  updatedAt?: number;
}

export const MATERIAL_CATALOG: MaterialMeta[] = [
  {
    id: 'osb3',
    name: 'Płyta OSB-3',
    shortName: 'OSB-3',
    category: 'Płyty konstrukcyjne',
    defaultThicknessMm: 18,
    sheetWidthMm: 2500,
    sheetHeightMm: 1250,
    pricePerM2Pln: 42,
    swatchFallbackHex: '#C59B5F',
  },
  {
    id: 'birch_plywood',
    name: 'Sklejka Brzozowa',
    shortName: 'Sklejka',
    category: 'Płyty konstrukcyjne',
    defaultThicknessMm: 18,
    sheetWidthMm: 2500,
    sheetHeightMm: 1250,
    pricePerM2Pln: 115,
    swatchFallbackHex: '#E0C79E',
  },
  {
    id: 'oak_craft',
    name: 'Dąb Craft Złoty',
    shortName: 'Dąb Craft',
    category: 'Płyty meblowe',
    defaultThicknessMm: 18,
    sheetWidthMm: 2800,
    sheetHeightMm: 2070,
    pricePerM2Pln: 78,
    swatchFallbackHex: '#B6834D',
  },
  {
    id: 'walnut',
    name: 'Orzech Ciemny',
    shortName: 'Orzech',
    category: 'Płyty meblowe',
    defaultThicknessMm: 18,
    sheetWidthMm: 2800,
    sheetHeightMm: 2070,
    pricePerM2Pln: 89,
    swatchFallbackHex: '#5D4032',
  },
  {
    id: 'white_matte',
    name: 'Płyta Biały Mat',
    shortName: 'Biały Mat',
    category: 'Płyty meblowe',
    defaultThicknessMm: 18,
    sheetWidthMm: 2800,
    sheetHeightMm: 2070,
    pricePerM2Pln: 58,
    swatchFallbackHex: '#F3F2EE',
  },
  {
    id: 'anthracite_matte',
    name: 'Płyta Antracyt Mat',
    shortName: 'Antracyt',
    category: 'Płyty meblowe',
    defaultThicknessMm: 18,
    sheetWidthMm: 2800,
    sheetHeightMm: 2070,
    pricePerM2Pln: 68,
    swatchFallbackHex: '#35383E',
  },
  {
    id: 'hdf_white',
    name: 'Płyta HDF Biała 3 mm',
    shortName: 'HDF Biały 3mm',
    category: 'Płyty meblowe',
    defaultThicknessMm: 3,
    sheetWidthMm: 2800,
    sheetHeightMm: 2070,
    pricePerM2Pln: 24,
    swatchFallbackHex: '#F0EFEA',
  },
  {
    id: 'hdf_black',
    name: 'Płyta HDF Czarna 3 mm',
    shortName: 'HDF Czarny 3mm',
    category: 'Płyty meblowe',
    defaultThicknessMm: 3,
    sheetWidthMm: 2800,
    sheetHeightMm: 2070,
    pricePerM2Pln: 26,
    swatchFallbackHex: '#2C2E33',
  },
  {
    id: 'white_16_drawer',
    name: 'Płyta Biała 16 mm (szuflady)',
    shortName: 'Biała 16 mm',
    category: 'Płyty meblowe',
    defaultThicknessMm: 16,
    sheetWidthMm: 2800,
    sheetHeightMm: 2070,
    pricePerM2Pln: 49,
    swatchFallbackHex: '#F3F2EE',
  },
  {
    id: 'mdf_raw_18',
    name: 'MDF Surowy 18 mm (pod lakier)',
    shortName: 'MDF 18 mm',
    category: 'Płyty konstrukcyjne',
    defaultThicknessMm: 18,
    sheetWidthMm: 2800,
    sheetHeightMm: 2070,
    pricePerM2Pln: 52,
    swatchFallbackHex: '#C9AE8B',
  },
  {
    id: 'oak_36_thick',
    name: 'Płyta Pogrubiana 36 mm Dąb',
    shortName: 'Dąb 36 mm',
    category: 'Płyty meblowe',
    defaultThicknessMm: 36,
    sheetWidthMm: 2800,
    sheetHeightMm: 2070,
    pricePerM2Pln: 152,
    swatchFallbackHex: '#B6834D',
    grainDirectional: true,
  },
  {
    id: 'concrete_top',
    name: 'Blat Beton Architektoniczny',
    shortName: 'Beton Blat',
    category: 'Blaty',
    defaultThicknessMm: 38,
    sheetWidthMm: 3050,
    sheetHeightMm: 600,
    pricePerM2Pln: 210,
    swatchFallbackHex: '#9A9C9A',
  },
  {
    id: 'countertop_4100_600',
    name: 'Blat Kuchenny 4100×600 Dąb (38 mm)',
    shortName: 'Blat 4100×600',
    category: 'Blaty',
    defaultThicknessMm: 38,
    sheetWidthMm: 4100,
    sheetHeightMm: 600,
    pricePerM2Pln: 185,
    swatchFallbackHex: '#B6834D',
    grainDirectional: true,
  },
  {
    id: 'countertop_4100_920',
    name: 'Blat Wyspowy 4100×920 Beton (38 mm)',
    shortName: 'Blat 4100×920',
    category: 'Blaty',
    defaultThicknessMm: 38,
    sheetWidthMm: 4100,
    sheetHeightMm: 920,
    pricePerM2Pln: 215,
    swatchFallbackHex: '#9A9C9A',
  },
  {
    id: 'steel_black',
    name: 'Stal Czarna Proszkowa',
    shortName: 'Stal Czarna',
    category: 'Stal i szkło',
    defaultThicknessMm: 30,
    sheetWidthMm: 2000,
    sheetHeightMm: 1000,
    pricePerM2Pln: 140,
    swatchFallbackHex: '#25272B',
    barLengthMm: 6000,
    pricePerLinearMPln: 32,
  },
  {
    id: 'steel_galv',
    name: 'Stal Ocynkowana',
    shortName: 'Stal Ocynk',
    category: 'Stal i szkło',
    defaultThicknessMm: 30,
    sheetWidthMm: 2000,
    sheetHeightMm: 1000,
    pricePerM2Pln: 125,
    swatchFallbackHex: '#ADB4BC',
    barLengthMm: 6000,
    pricePerLinearMPln: 28,
  },
  {
    id: 'glass_clear',
    name: 'Szkło Hartowane',
    shortName: 'Szkło',
    category: 'Stal i szkło',
    defaultThicknessMm: 6,
    sheetWidthMm: 2000,
    sheetHeightMm: 1000,
    pricePerM2Pln: 195,
    swatchFallbackHex: '#BFD6D8',
  },
  // ==================== BUDOWA I OGRÓD (KANTÓWKI, DESKI, IZOLACJA, DACH) ====================
  {
    id: 'pine_timber',
    name: 'Kantówka sosnowa C24',
    shortName: 'Kantówka C24',
    category: 'Budowa i ogród',
    defaultThicknessMm: 50,
    sheetWidthMm: 4000,
    sheetHeightMm: 100,
    pricePerM2Pln: 95,
    swatchFallbackHex: '#DAB57E',
    grainDirectional: true,
    barLengthMm: 4000,
    commercialBarLengthsMm: [3000, 4000, 5000, 6000],
    pricePerLinearMPln: 14,
    pricePerM3Pln: 1650,
  },
  {
    id: 'spruce_plank',
    name: 'Deska elewacyjna / Boazeria',
    shortName: 'Deska / Boaz.',
    category: 'Budowa i ogród',
    defaultThicknessMm: 19,
    sheetWidthMm: 4000,
    sheetHeightMm: 145,
    pricePerM2Pln: 68,
    swatchFallbackHex: '#CCA068',
    grainDirectional: true,
    barLengthMm: 4000,
    commercialBarLengthsMm: [3000, 4000, 5000],
    pricePerLinearMPln: 11,
    pricePerM3Pln: 1450,
  },
  {
    id: 'larch_impregnated',
    name: 'Drewno impregnowane (modrzew)',
    shortName: 'Impregnowane',
    category: 'Budowa i ogród',
    defaultThicknessMm: 28,
    sheetWidthMm: 4000,
    sheetHeightMm: 140,
    pricePerM2Pln: 115,
    swatchFallbackHex: '#9C6D3E',
    grainDirectional: true,
    barLengthMm: 4000,
    commercialBarLengthsMm: [3000, 4000, 5000, 6000],
    pricePerLinearMPln: 19,
    pricePerM3Pln: 2350,
  },
  {
    id: 'styrofoam_eps',
    name: 'Styropian EPS 50 mm',
    shortName: 'Styropian EPS',
    category: 'Izolacja i dach',
    defaultThicknessMm: 50,
    sheetWidthMm: 1000,
    sheetHeightMm: 500,
    pricePerM2Pln: 26,
    swatchFallbackHex: '#F2F4F7',
  },
  {
    id: 'mineral_wool',
    name: 'Wełna mineralna 50 mm',
    shortName: 'Wełna min.',
    category: 'Izolacja i dach',
    defaultThicknessMm: 50,
    sheetWidthMm: 1200,
    sheetHeightMm: 600,
    pricePerM2Pln: 28,
    swatchFallbackHex: '#D8B85C',
  },
  {
    id: 'roof_shingle',
    name: 'Papa / Gont bitumiczny',
    shortName: 'Papa / Gont',
    category: 'Izolacja i dach',
    defaultThicknessMm: 4,
    sheetWidthMm: 1000,
    sheetHeightMm: 1000,
    pricePerM2Pln: 39,
    swatchFallbackHex: '#2E3136',
  },
];

export const DEFAULT_MATERIAL_CATALOG: MaterialMeta[] = MATERIAL_CATALOG.map((m) => ({
  ...m,
  grainDirectional:
    m.grainDirectional ??
    (m.id === 'oak_craft' ||
      m.id === 'oak_36_thick' ||
      m.id === 'countertop_4100_600' ||
      m.id === 'walnut' ||
      m.id === 'pine_timber' ||
      m.id === 'spruce_plank' ||
      m.id === 'larch_impregnated'),
}));

export const MATERIAL_MAP: Record<string, MaterialMeta> = MATERIAL_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<string, MaterialMeta>
);

/** Maps legacy/aliased material IDs (e.g. spruce_c24 -> pine_timber) to canonical catalog IDs */
export function normalizeMaterialId(id: MaterialId): MaterialId {
  if (id === 'spruce_c24' || id === 'pine_wood') return 'pine_timber';
  if (id === 'larch_wood') return 'larch_impregnated';
  return id;
}

/** Safe material metadata lookup (handles built-in, legacy timber aliases, custom warehouse boards, and unknown fallbacks) */
export function getMaterialMeta(id: MaterialId): MaterialMeta {
  const normalized = normalizeMaterialId(id);
  return MATERIAL_MAP[normalized] ?? MATERIAL_MAP['osb3'];
}

/** Synchronizes in-place MATERIAL_CATALOG and MATERIAL_MAP with user warehouse overrides & custom boards */
export function syncCatalogMaterials(config: MaterialsCatalogConfig): void {
  const rebuilt: MaterialMeta[] = DEFAULT_MATERIAL_CATALOG.map((base) => {
    const ov = config.builtInOverrides[base.id as BuiltInMaterialId];
    return ov
      ? {
          ...base,
          pricePerM2Pln: ov.pricePerM2Pln ?? base.pricePerM2Pln,
          sheetWidthMm: ov.sheetWidthMm ?? base.sheetWidthMm,
          sheetHeightMm: ov.sheetHeightMm ?? base.sheetHeightMm,
          defaultThicknessMm: ov.defaultThicknessMm ?? base.defaultThicknessMm,
          barLengthMm: ov.barLengthMm ?? base.barLengthMm,
          pricePerLinearMPln: ov.pricePerLinearMPln ?? base.pricePerLinearMPln,
          pricePerM3Pln: ov.pricePerM3Pln ?? base.pricePerM3Pln,
        }
      : { ...base };
  });

  for (const cm of config.customMaterials) {
    rebuilt.push({ ...cm, isCustom: true });
  }

  MATERIAL_CATALOG.length = 0;
  MATERIAL_CATALOG.push(...rebuilt);

  for (const key of Object.keys(MATERIAL_MAP)) {
    delete MATERIAL_MAP[key];
  }
  for (const item of rebuilt) {
    MATERIAL_MAP[item.id] = item;
  }
}

export interface ApplianceMeta {
  id: ApplianceModel;
  category: ApplianceCategory;
  name: string;
  desc: string;
  mountHint: string;
  width: number;
  height: number;
  depth: number;
  defaultY: number;
  defaultPricePln: number;
  slidesOut?: boolean;
  tags?: string[];
}

export const APPLIANCE_CATALOG: ApplianceMeta[] = [
  // ==================== KUCHNIA (AGD & WYPOSAŻENIE) ====================
  {
    id: 'fridge_freezer',
    category: 'kitchen',
    name: 'Lodówka wolnostojąca No-Frost',
    desc: 'Stal szczotkowana inox, 2 skrzydła, wyświetlacz LED',
    mountHint: 'Wolnostojąca',
    width: 600,
    height: 1860,
    depth: 650,
    defaultY: 930,
    defaultPricePln: 2690,
    tags: ['chłodziarka', 'zamrażarka', 'inox', 'agd'],
  },
  {
    id: 'induction_hob',
    category: 'kitchen',
    name: 'Płyta indukcyjna 60 cm',
    desc: 'Szkło ceramiczne, 4 pola grzewcze, sterowanie dotykowe',
    mountHint: 'W blat',
    width: 590,
    height: 45,
    depth: 520,
    defaultY: 855,
    defaultPricePln: 1450,
    tags: ['indukcja', 'kuchenka', 'palniki', 'blat'],
  },
  {
    id: 'kitchen_sink',
    category: 'kitchen',
    name: 'Zlewozmywak z baterią',
    desc: 'Komora stalowa 1-komorowa + wysoka bateria łukowa',
    mountHint: 'W blat',
    width: 580,
    height: 210,
    depth: 480,
    defaultY: 790,
    defaultPricePln: 890,
    tags: ['zlew', 'kran', 'bateria', 'woda'],
  },
  {
    id: 'builtin_oven',
    category: 'kitchen',
    name: 'Piekarnik do zabudowy 60',
    desc: 'Front czarne szkło + stal, pokrętła i zegar LED',
    mountHint: 'Zabudowa 60',
    width: 595,
    height: 595,
    depth: 550,
    defaultY: 500,
    defaultPricePln: 1850,
    tags: ['piec', 'słupek', 'agd'],
  },
  {
    id: 'dishwasher_60',
    category: 'kitchen',
    name: 'Zmywarka 60 cm',
    desc: 'Panel sterowania, wyświetlacz czasu i cofnięty cokół',
    mountHint: 'Pod blat / wolnostojąca',
    width: 598,
    height: 845,
    depth: 600,
    defaultY: 423,
    defaultPricePln: 1990,
    tags: ['zmywanie', 'agd', '60'],
  },
  {
    id: 'range_hood',
    category: 'kitchen',
    name: 'Okap kominowy 60 cm',
    desc: 'Komin ze stali inox, filtry tłuszczu i 2 punkty LED',
    mountHint: 'Na ścianę',
    width: 600,
    height: 760,
    depth: 480,
    defaultY: 1880,
    defaultPricePln: 980,
    tags: ['pochłaniacz', 'wyciąg', 'wentylacja'],
  },
  {
    id: 'microwave_builtin',
    category: 'kitchen',
    name: 'Mikrofalówka do zabudowy',
    desc: 'Czarne szkło z ramką i panelem dotykowym',
    mountHint: 'Zabudowa 60',
    width: 595,
    height: 385,
    depth: 390,
    defaultY: 1380,
    defaultPricePln: 1190,
    tags: ['mikrofala', 'słupek', 'agd'],
  },
  {
    id: 'wire_cargo',
    category: 'kitchen',
    name: 'Kosz cargo wysuwany',
    desc: '2 poziomy chromowane, wysuwa się razem z suwakiem Otwórz',
    mountHint: 'Wnętrze szafki',
    width: 360,
    height: 520,
    depth: 460,
    defaultY: 420,
    defaultPricePln: 340,
    slidesOut: true,
    tags: ['koszyk', 'szafka', 'wysuwany'],
  },

  // ==================== ŁAZIENKA (SANITARIATY & PRALNIA) ====================
  {
    id: 'wc_geberit',
    category: 'bathroom',
    name: 'WC podtynkowe (Geberit)',
    desc: 'Zabudowa stelaża, przycisk dwudzielny i miska wisząca',
    mountHint: 'Przy ścianie',
    width: 500,
    height: 1200,
    depth: 720,
    defaultY: 600,
    defaultPricePln: 1950,
    tags: ['toaleta', 'kibel', 'stelaż', 'miska', 'sanitariat'],
  },
  {
    id: 'wc_low_cistern',
    category: 'bathroom',
    name: 'Muszla WC dolnopłukowa (kompakt)',
    desc: 'Klasyczny kompakt stojący ze spłuczką ceramiczną',
    mountHint: 'Stojąca',
    width: 380,
    height: 790,
    depth: 650,
    defaultY: 395,
    defaultPricePln: 790,
    tags: ['toaleta', 'kompakt', 'dolnopłuk', 'muszla'],
  },
  {
    id: 'wc_high_cistern',
    category: 'bathroom',
    name: 'Muszla WC górnopłukowa',
    desc: 'Muszla stojąca + wysoka spłuczka z chromowaną rurą',
    mountHint: 'Stojąca + ściana',
    width: 380,
    height: 2050,
    depth: 580,
    defaultY: 1025,
    defaultPricePln: 980,
    tags: ['toaleta', 'górnopłuk', 'retro', 'spłuczka'],
  },
  {
    id: 'bathroom_sink',
    category: 'bathroom',
    name: 'Umywalka nablatowa z baterią',
    desc: 'Ceramiczna misa z korkiem klik-klak i baterią sztorcową',
    mountHint: 'Na blat / szafkę',
    width: 520,
    height: 260,
    depth: 410,
    defaultY: 960,
    defaultPricePln: 680,
    tags: ['umywalka', 'zlew', 'bateria', 'ceramika'],
  },
  {
    id: 'shower_cabin',
    category: 'bathroom',
    name: 'Kabina prysznicowa Walk-In 90×90',
    desc: 'Niski brodzik z odpływem, szkło hartowane i deszczownica',
    mountHint: 'Narożna',
    width: 900,
    height: 2050,
    depth: 900,
    defaultY: 1025,
    defaultPricePln: 2250,
    tags: ['prysznic', 'brodzik', 'natrysk', 'deszczownica'],
  },
  {
    id: 'bathtub_170',
    category: 'bathroom',
    name: 'Wanna prostokątna 170×75',
    desc: 'Akrylowa wanna z wyprofilowanym wnętrzem i baterią',
    mountHint: 'Stojąca / przy ścianie',
    width: 1700,
    height: 580,
    depth: 750,
    defaultY: 290,
    defaultPricePln: 1690,
    tags: ['wanna', 'kąpiel', 'akryl'],
  },
  {
    id: 'washing_machine',
    category: 'bathroom',
    name: 'Pralka 60 cm (ładowana od frontu)',
    desc: 'Przeszklony bulaj z bębnem inox, szuflada i pokrętło',
    mountHint: 'Wolnostojąca',
    width: 600,
    height: 850,
    depth: 560,
    defaultY: 425,
    defaultPricePln: 1890,
    tags: ['pranie', 'pralnia', 'agd'],
  },
  {
    id: 'tumble_dryer',
    category: 'bathroom',
    name: 'Suszarka bębnowa 60 cm',
    desc: 'Dopasowana wymiarem do ustawienia w słupku na pralce',
    mountHint: 'Wolnostojąca / słupek',
    width: 600,
    height: 850,
    depth: 600,
    defaultY: 425,
    defaultPricePln: 2290,
    tags: ['suszenie', 'pralnia', 'słupek', 'agd'],
  },
  {
    id: 'towel_radiator',
    category: 'bathroom',
    name: 'Grzejnik łazienkowy drabinkowy',
    desc: 'Antracytowa drabinka 50×120 cm z zaworami dolnymi',
    mountHint: 'Na ścianę',
    width: 500,
    height: 1200,
    depth: 95,
    defaultY: 1350,
    defaultPricePln: 590,
    tags: ['kaloryfer', 'grzejnik', 'drabinka', 'ręczniki'],
  },
  {
    id: 'led_mirror',
    category: 'bathroom',
    name: 'Lustro łazienkowe LED 80×70',
    desc: 'Bezramowa tafla lustrzana z ciepłym podświetleniem tylnym',
    mountHint: 'Na ścianę',
    width: 800,
    height: 700,
    depth: 35,
    defaultY: 1520,
    defaultPricePln: 490,
    tags: ['lustro', 'światło', 'led', 'nad umywalkę'],
  },

  // ==================== GARDEROBA I SYPIALNIA ====================
  {
    id: 'wardrobe_rod',
    category: 'wardrobe',
    name: 'Drążek na wieszaki (chrom)',
    desc: 'Owalny drążek z rozetami bocznymi i 3 wieszakami',
    mountHint: 'Wnętrze szafy',
    width: 764,
    height: 35,
    depth: 35,
    defaultY: 1650,
    defaultPricePln: 65,
    tags: ['szafa', 'wieszak', 'ubrania'],
  },
  {
    id: 'bed_double',
    category: 'wardrobe',
    name: 'Łóżko dwuosobowe 160×200',
    desc: 'Tapicerowany zagłówek, materac, 2 poduszki i narzuta',
    mountHint: 'Stojące',
    width: 1680,
    height: 950,
    depth: 2120,
    defaultY: 475,
    defaultPricePln: 2850,
    tags: ['sypialnia', 'materac', 'małżeńskie'],
  },
  {
    id: 'bed_single',
    category: 'wardrobe',
    name: 'Łóżko jednoosobowe 90×200',
    desc: 'Kompaktowe łóżko z zagłówkiem, materacem i poduszką',
    mountHint: 'Stojące',
    width: 980,
    height: 880,
    depth: 2100,
    defaultY: 440,
    defaultPricePln: 1590,
    tags: ['sypialnia', 'pokój dziecięcy', 'materac'],
  },
  {
    id: 'dressing_bench',
    category: 'wardrobe',
    name: 'Ławka / Pufa do garderoby',
    desc: 'Stalowa podstawa loft + tapicerowane siedzisko',
    mountHint: 'Stojąca',
    width: 900,
    height: 450,
    depth: 380,
    defaultY: 225,
    defaultPricePln: 480,
    tags: ['przedpokój', 'siedzisko', 'pufa', 'garderoba'],
  },

  // ==================== SALON I BIURO ====================
  {
    id: 'tv_65',
    category: 'living',
    name: 'Telewizor 65" OLED / QLED',
    desc: 'Ultracienka ramka, szklana matryca i metalowa podstawa',
    mountHint: 'Na szafkę RTV / ścianę',
    width: 1450,
    height: 860,
    depth: 240,
    defaultY: 950,
    defaultPricePln: 4990,
    tags: ['tv', 'ekran', 'rtv', 'kino'],
  },
  {
    id: 'sofa_3seat',
    category: 'living',
    name: 'Sofa 3-osobowa (210 cm)',
    desc: 'Nowoczesna kanapa z 3 poduchami na dębowych nóżkach',
    mountHint: 'Stojąca',
    width: 2100,
    height: 820,
    depth: 920,
    defaultY: 410,
    defaultPricePln: 3690,
    tags: ['kanapa', 'wypoczynek', 'salon'],
  },
  {
    id: 'office_chair',
    category: 'living',
    name: 'Fotel biurowy ergonomiczny',
    desc: 'Podstawa na kółkach, wyprofilowane oparcie i podłokietniki',
    mountHint: 'Stojący',
    width: 640,
    height: 1120,
    depth: 640,
    defaultY: 560,
    defaultPricePln: 990,
    tags: ['krzesło', 'biurko', 'praca', 'gabinet'],
  },
  {
    id: 'desk_monitor_set',
    category: 'living',
    name: 'Monitor 27" + klawiatura i mysz',
    desc: 'Cienkoramkowy ekran na stopce + zestaw bezprzewodowy',
    mountHint: 'Na biurko',
    width: 620,
    height: 450,
    depth: 260,
    defaultY: 975,
    defaultPricePln: 1350,
    tags: ['komputer', 'biurko', 'ekran', 'praca'],
  },
  {
    id: 'coffee_table',
    category: 'living',
    name: 'Stolik kawowy okrągły Ø80',
    desc: 'Okrągły blat dębowy + czarna stalowa podstawa',
    mountHint: 'Stojący',
    width: 800,
    height: 420,
    depth: 800,
    defaultY: 210,
    defaultPricePln: 640,
    tags: ['ława', 'stolik', 'salon'],
  },
];

export const ASSEMBLY_STEPS: Array<{ step: number; title: string; desc: string }> = [
  { step: 1, title: 'Korpus główny', desc: 'Skręcenie boków, wieńców, przegród i stelaża nośnego' },
  { step: 2, title: 'Podstawa i plecy', desc: 'Montaż nóżek/cokołu oraz wbicie lub wsunięcie pleców HDF' },
  { step: 3, title: 'Wnętrze, półki i szuflady', desc: 'Osadzenie półek, prowadnic, szuflad, cargo i drążków' },
  { step: 4, title: 'Fronty i drzwiczki', desc: 'Zawieszenie frontów na zawiasach Ø35 i przykręcenie frontów szuflad' },
  { step: 5, title: 'Blat i AGD', desc: 'Osadzenie blatu roboczego, zlewu, płyty grzewczej i piekarnika' },
];

export const SCREW_CATALOG: ScrewMeta[] = [
  {
    id: 'wood_4x45',
    name: 'Wkręt do drewna 4×45 mm',
    shortName: 'Wkręt 4×45',
    diameterMm: 4,
    lengthMm: 45,
    usage: 'Płyty OSB, sklejka, drewno',
    colorHex: '#D4A84B',
  },
  {
    id: 'confirmat_7x50',
    name: 'Konfirmat 7×50 mm',
    shortName: 'Konfirmat 7×50',
    diameterMm: 7,
    lengthMm: 50,
    usage: 'Korpusy z płyt meblowych 18 mm',
    colorHex: '#C5CBD3',
  },
  {
    id: 'minifix_15',
    name: 'Mimośród Minifix Ø15 + trzpień 34 mm',
    shortName: 'Minifix Ø15',
    diameterMm: 15,
    lengthMm: 42,
    usage: 'Niewidoczne złącza meblowe bez łbów na boku',
    colorHex: '#A7B1BC',
  },
  {
    id: 'bolt_m8',
    name: 'Śruba zamkowa / M8×55',
    shortName: 'Śruba M8',
    diameterMm: 8,
    lengthMm: 55,
    usage: 'Regały stalowe i profile magazynowe',
    colorHex: '#6E7580',
  },
  {
    id: 'dowel_8x35',
    name: 'Kołek bukowy 8×35 mm',
    shortName: 'Kołek 8×35',
    diameterMm: 8,
    lengthMm: 35,
    usage: 'Połączenia niewidoczne w płytach',
    colorHex: '#C89E6C',
  },
];

export const SCREW_MAP: Record<ScrewType, ScrewMeta> = SCREW_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<ScrewType, ScrewMeta>
);

export const PART_KIND_LABELS: Record<PartKind, string> = {
  panel: 'Płyta prostokątna',
  sloped: 'Płyta ze skosem',
  profile: 'Profil / Belka',
  door: 'Front z uchwytem',
  countertop: 'Blat kuchenny',
  custom: 'Własny kształt (2D)',
  appliance: 'Wnętrze / AGD 3D',
};
