export type Language = 'en' | 'tr';

export type PrimaryLayerId =
  | 'nwell'
  | 'ndiff'
  | 'pdiff'
  | 'ntap'
  | 'ptap'
  | 'poly'
  | 'contact'
  | 'metal1'
  | 'via1'
  | 'metal2'
  | 'via2'
  | 'metal3'
  | 'via3'
  | 'metal4'
  | 'via4'
  | 'metal5'
  | 'via5'
  | 'metal6';

export type SecondaryLayerId =
  | 'dnwell'
  | 'hv_ox'
  | 'res_high'
  | 'res_xhigh'
  | 'mim_cap';

export type TertiaryLayerId = 'passiv' | 'prbndry' | 'ind_mk';

export type BuiltinLayerId = PrimaryLayerId | SecondaryLayerId | TertiaryLayerId;

/** Open-ended LayerId supporting all built-in 3-tier foundry layers plus arbitrary custom PDK/KLayout (.lyp) layers */
export type LayerId = BuiltinLayerId | (string & {});

export type TechLayerTier = 'primary' | 'secondary' | 'tertiary' | 'custom';

export type TechLayerRole =
  | 'well'
  | 'diff'
  | 'tap'
  | 'poly'
  | 'contact'
  | 'metal'
  | 'via'
  | 'implant'
  | 'res_marker'
  | 'cap_dielectric'
  | 'passivation'
  | 'boundary'
  | 'auxiliary'
  | 'custom';

export interface Rect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface LayoutPassiveMeta {
  kind: 'res' | 'cap';
  topology: 'poly_res' | 'diff_res' | 'nwell_res' | 'mim' | 'mom';
  /** Nominal SPICE engineering value string (e.g. "2k", "200f", "15.4f") */
  valueText: string;
  /** Nominal SI numeric value (Ohms for resistor, Farads for capacitor) */
  valueSi: number;
  pdkModel?: string;
  sheetResOhmPerSq?: number;
  contactResOhm?: number;
  areaCapFfPerUm2?: number;
  perimCapFfPerUm?: number;
  role?: 'body' | 'top' | 'bot' | 'finger';
}

export type PCellKind =
  | 'mosfet'
  | 'diff_pair'
  | 'current_mirror'
  | 'guard_ring'
  | 'substrate_tap'
  | 'mim_cap'
  | 'mom_cap'
  | 'poly_res';

export interface MosfetPCellParams {
  kind: 'mosfet';
  mosType: 'nmos' | 'pmos';
  wPerFingerLambda: number;
  lLambda: number;
  fingers: number;
  dummyGates: boolean;
  routeSdMetal: boolean;
  guardRing: boolean;
  instanceTag?: string;
  gateLabel?: string;
  drainLabel?: string;
  sourceLabel?: string;
  /** Optional explicit PDK MOSFET model / .subckt name (e.g. core vs IO / LVT / HVT variant) */
  pdkModelName?: string;
}

export interface DiffPairPCellParams {
  kind: 'diff_pair';
  mosType: 'nmos' | 'pmos';
  wPerFingerLambda: number;
  lLambda: number;
  pattern: 'abba' | 'quad_2d';
  dummyGates: boolean;
  guardRing: boolean;
  pdkModelName?: string;
}

export interface CurrentMirrorPCellParams {
  kind: 'current_mirror';
  mosType: 'nmos' | 'pmos';
  wPerFingerLambda: number;
  lLambda: number;
  refFingers: number;
  outFingers: number;
  diodeConnected: boolean;
  dummyGates: boolean;
  guardRing: boolean;
  pdkModelName?: string;
}

export interface GuardRingPCellParams {
  kind: 'guard_ring';
  tapType: 'ptap' | 'ntap';
  innerWidthLambda: number;
  innerHeightLambda: number;
  ringWidthLambda: number;
}

export interface MomCapPCellParams {
  kind: 'mom_cap';
  fingers: number;
  fingerLengthLambda: number;
  metalLevels: 1 | 2 | 3;
}

export interface PolyResPCellParams {
  kind: 'poly_res';
  strips: number;
  stripLengthLambda: number;
  stripWidthLambda: number;
  dummyStrips: boolean;
  sheetResOverrideOhmPerSq?: number;
  contactResOhm?: number;
  pdkModelName?: string;
}

export interface MimCapPCellParams {
  kind: 'mim_cap';
  widthLambda: number;
  lengthLambda: number;
  areaCapFfPerUm2: number;
  perimCapFfPerUm: number;
  pdkModelName?: string;
}

export interface SubstrateTapPCellParams {
  kind: 'substrate_tap';
  tapType: 'ptap' | 'ntap';
  cols: number;
  rows: number;
}

export type AnyPCellParams =
  | MosfetPCellParams
  | DiffPairPCellParams
  | CurrentMirrorPCellParams
  | GuardRingPCellParams
  | SubstrateTapPCellParams
  | MomCapPCellParams
  | MimCapPCellParams
  | PolyResPCellParams;

export interface LayoutBox extends Rect {
  id: string;
  layer: LayerId;
  /** Optional subcircuit/cell instance group identifier */
  groupId?: string;
  /** Optional human-readable subcircuit instance name (e.g. "U1:CMOS_INVERTER") */
  groupName?: string;
  /** True for resistive polysilicon body strips (prevents extractor shorting R terminals) */
  isResistorBody?: boolean;
  /** Optional physical passive device metadata (Poly Resistor, MIM Cap, MOM Cap PCells) */
  passiveMeta?: LayoutPassiveMeta;
  /** Optional live Parametric Cell (PCell) DNA so grouped PCells (e.g. SDL devices) can be edited in place! */
  pcellParams?: AnyPCellParams;
  /** Optional explicit PDK MOSFET/device model tag on gate poly boxes for per-transistor multi-Vt / Core+IO binding */
  pdkModelName?: string;
}

export interface LayoutLabel {
  id: string;
  text: string;
  x: number;
  y: number;
  layer: LayerId;
  /** Optional subcircuit/cell instance group identifier */
  groupId?: string;
  groupName?: string;
}

export interface SubcircuitCell {
  id: string;
  name: string;
  enTitle: string;
  trTitle: string;
  category: 'builtin' | 'custom' | 'imported';
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  /** Optional nested hierarchical child instances */
  instances?: CellInstance[];
  /** Optional live Parametric Cell (PCell) parameters for post-placement re-parameterization */
  pcellParams?: AnyPCellParams;
}

export interface OrthoTransform {
  /** Exact integer 2x2 orthogonal matrix [[a, b], [c, d]] + translation (tx, ty) */
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

export interface CellInstance {
  id: string;
  /** References CellDefinition.id in cellLibrary */
  cellId: string;
  /** Human-readable instance name (e.g. "I_INV_0", "X1") */
  name: string;
  /** Placement origin in parent coordinates (lambda) */
  x: number;
  y: number;
  flipX?: boolean;
  flipY?: boolean;
  rot90?: 0 | 1 | 2 | 3; // clockwise 90° steps
  /** Optional AREF array dimensions (omitted or 1x1 = single SREF) */
  cols?: number;
  rows?: number;
  /** Origin-to-origin array pitch in lambda */
  pitchX?: number;
  pitchY?: number;
  /** How internal signal labels expand into the flattened netlist */
  labelMode?: SubcircuitLabelMode;
  /** When true (e.g. hierarchical SDL blocks), prefix VDD/GND labels too so unrouted or remapped rails never collide */
  prefixPowerLabels?: boolean;
  /** Optional logical group identifier so multiple cells + wires move together as one unit */
  groupId?: string;
  /** Optional human-readable group label (e.g. "U1:GROUP") */
  groupName?: string;
}

export interface RtlPlaceAndRouteOptions {
  placement?: 'topological' | 'barycenter' | 'annealing';
  rowCount?: 'auto' | 1 | 2 | 4 | 6 | 8;
  rowStyle?: 'standard' | 'flipped_shared';
  routing?: 'left_edge' | 'dedicated' | 'over_the_cell';
}

export interface RtlMacroMeta {
  /** Original Verilog / Boolean RTL source used to synthesize this Hard Macro */
  sourceVerilog: string;
  /** Synthesis engine used ('yosys' WASM or 'builtin' offline Boolean) */
  engine: 'yosys' | 'builtin';
  /** Yosys version tag when synthesized via Yosys WASM */
  yosysVersion?: string;
  /** Synthesized external input port names */
  primaryInputs: string[];
  /** Synthesized external output port names */
  primaryOutputs: string[];
  /** Saved Place & Route strategy so Macro Re-Spin preserves physical design choices */
  prOptions?: RtlPlaceAndRouteOptions;
}

export interface CellDefinition {
  id: string;
  name: string;
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  instances: CellInstance[];
  /** Optional live Parametric Cell (PCell) parameters — enables live editing of placed PCell instances! */
  pcellParams?: AnyPCellParams;
  /** Optional RTL synthesis metadata — enables In-Place Macro Re-Spin (ECO) while keeping the rest of the chip fixed! */
  rtlMeta?: RtlMacroMeta;
}

export interface EditContextFrame {
  instanceId: string;
  instanceName: string;
  cellId: string;
  cellName: string;
  arrayCol: number;
  arrayRow: number;
  /** Transform from this cell's local coordinates to its immediate parent's coordinates */
  localToParent: OrthoTransform;
  /** Cumulative transform from this cell's local coordinates to TOP world coordinates */
  worldTransform: OrthoTransform;
}

export type HierarchyDisplayMode = 'expanded' | 'bbox';

export interface PersistentRuler {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface CrossSectionCut {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export type AlignMode = 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom';
export type DistributeAxis = 'horizontal' | 'vertical';
export type SubcircuitLabelMode = 'prefix' | 'keep' | 'none';

export interface SmartGuideLine {
  axis: 'x' | 'y';
  coord: number;
  kind: 'edge' | 'center';
  spanStart: number;
  spanEnd: number;
}

export type LayerPattern =
  | 'well'
  | 'solid'
  | 'diag-right'
  | 'diag-left'
  | 'cross'
  | 'dots'
  | 'contact-cut'
  | 'via-cut';

export interface TechLayerDef {
  id: LayerId;
  name: string;
  enName: string;
  trName: string;
  magicAliases: string[];
  color: string;
  borderColor: string;
  pattern: LayerPattern;
  opacity: number;
  /** Area capacitance to substrate in aF/um^2 */
  areaCapAfPerUm2: number;
  /** Perimeter (fringe) capacitance in aF/um */
  perimCapAfPerUm: number;
  /** Sheet resistance in Ohm/square */
  sheetResOhmPerSq: number;
  minWidthLambda: number;
  minSpacingLambda: number;
  shortcut: string;
  zOrder: number;
  /** Foundry layer hierarchy tier: Core CMOS (primary), Device/Implant Masks (secondary), Sign-off/Packaging (tertiary), or user/PDK-added (custom) */
  tier?: TechLayerTier;
  /** Semantic physical role used by extractor, 3D stack, and GDSII mapping */
  role?: TechLayerRole;
  /** Authentic foundry PDK layer name (e.g. "rpm.drawing", "capm.drawing", "SalBlock", "DUALGATE") */
  pdkLayerName?: string;
  /** Authentic GDSII stream layer number (e.g. 86 for Sky130 rpm, 89 for capm) */
  gdsLayer?: number;
  /** Authentic GDSII stream datatype number (e.g. 20 for drawing, 44 for capm/via) */
  gdsDatatype?: number;
  /** Optional GDSII implant mask layer number paired with a shared active/diffusion layer */
  implantGdsLayer?: number;
  /** Optional GDSII implant mask datatype paired with a shared active/diffusion layer */
  implantGdsDatatype?: number;
  /** Optional GDSII text/pin/label stream layer paired with this conducting layer (e.g. M1_CAD.TEXT or met1.label) */
  textGdsLayer?: number;
  /** Optional GDSII text/pin/label stream datatype paired with this conducting layer */
  textGdsDatatype?: number;
  /** Foundry layer purpose (e.g. "drawing", "pin", "label", "fill", "blockage", "boundary") */
  purpose?: string;
  /** True for non-drawing auxiliary foundry layers (.pin, .label, .text, .fill, .opc, .obs, .nofill) preserved for GDSII & search without cluttering the core palette */
  isAuxiliary?: boolean;
  /** Optional display packet name from a standard .tf techDisplays() table for display.drf color/stipple binding */
  drfPacketName?: string;
  enDescription: string;
  description: string;
}

export type PdkEcosystemId =
  | 'oa-techfile'
  | 'svrf-rules'
  | 'rul-rules'
  | 'klayout'
  | 'tech-lef'
  | 'magic'
  | 'spice-models'
  | 'generic-pdk';

export interface PdkIntakeFileEntry {
  name: string;
  role: 'stack' | 'drf' | 'drc' | 'spice';
  formatLabel: string;
  detailEn: string;
  detailTr: string;
}

export interface PdkIntakeSkippedEntry {
  name: string;
  category: 'binary' | 'doc' | 'encrypted' | 'alternate-variant' | 'unsupported' | 'oversized';
  reasonEn: string;
  reasonTr: string;
}

export interface PdkIntakeGuidanceItem {
  severity: 'info' | 'warning';
  code: string;
  msgEn: string;
  msgTr: string;
}

export interface PdkBundleIntakeReport {
  ecosystem: PdkEcosystemId;
  ecosystemLabelEn: string;
  ecosystemLabelTr: string;
  totalInputFiles: number;
  usedFiles: PdkIntakeFileEntry[];
  skippedFiles: PdkIntakeSkippedEntry[];
  guidance: PdkIntakeGuidanceItem[];
  ready: {
    layers: boolean;
    colors: boolean;
    drc: boolean;
    spice: boolean;
  };
}

export interface TechImportResult {
  tech: TechFile;
  format:
    | 'klayout-lyp'
    | 'klayout-lyt'
    | 'tech-lef'
    | 'stream-layermap'
    | 'sexp-tf'
    | 'display-drf'
    | 'svrf-drc'
    | 'rul-drc'
    | 'magic-tech'
    | 'spice-model'
    | 'pdk-bundle'
    | 'json';
  matchedCoreCount: number;
  addedDrawingCount: number;
  addedAuxiliaryCount: number;
  updatedRulesCount: number;
  summaryEn: string;
  summaryTr: string;
  intakeReport?: PdkBundleIntakeReport;
}

export interface DrcRuleSet {
  polyOverhangDiffLambda: number;
  diffOverhangPolyLambda: number;
  nwellEnclosurePdiffLambda: number;
  nwellSpacingNdiffLambda: number;
  contactMinSizeLambda: number;
  contactMaxSizeLambda: number;
  contactEnclosureDiffLambda: number;
  contactEnclosurePolyLambda: number;
  contactEnclosureMetal1Lambda: number;
  via1SizeLambda: number;
  via1EnclosureMetal1Lambda: number;
  via1EnclosureMetal2Lambda: number;
  ndiffToPdiffSpacingLambda: number;
  polyToDiffSpacingLambda: number;
}

export interface SpiceModelCard {
  modelName: string;
  type: 'NMOS' | 'PMOS';
  level: number;
  vto: number;
  kp: string;
  gamma: number;
  phi: number;
  lambda: number;
  tox: string;
  cj: string;
  cjsw: string;
  cgso: string;
  cgdo: string;
}

export interface PdkSpiceSourceFile {
  /** Normalized virtual filename or relative path inside the PDK bundle (e.g. "toplevel.lib", "models/mos.l", "models.scs") */
  path: string;
  /** Raw SPICE or Spectre model file contents */
  content: string;
}

export interface TechFile {
  id: string;
  name: string;
  processNode: string;
  /** Lambda in micrometers (um). E.g. 0.075 means 1 lambda = 0.075 um (SkyWater 130nm educational deck) */
  lambdaUm: number;
  /** Number of metal interconnect layers supported by this process (e.g. 6 for IHP/FreePDK45/SCMOS180, 5 for Sky130/GF180, 4 for SCMOS350, 3 for SCMOS500) */
  maxMetalLayers?: number;
  defaultVdd?: number;
  prmFileName?: string;
  /** True when a user explicitly uploaded/imported a custom SPICE PDK deck (.lib/.prm/.spice/.scs) */
  isCustom?: boolean;
  /** Provenance of active geometric DRC rules so layer-only imported stacks (.tf/.layermap/.lyp) can disclose generic-λ fallback rules */
  drcRuleSource?: 'builtin-preset' | 'imported-pdk' | 'generic-fallback' | 'user-edited';
  /** Optional verbatim SPICE .MODEL cards from a .prm / .mod / .lib file (e.g. sky130.prm BSIM3v3) */
  rawSpiceModels?: string;
  /** Optional multi-file SPICE / Spectre PDK deck bundle mounted into ngspice MEMFS for cross-file .lib / .include resolution */
  spiceDeckFiles?: PdkSpiceSourceFile[];
  /** Optional user-selected .lib / section corner name (e.g. "tt", "tt_mm", "core_tt") overriding auto corner detection */
  selectedSpiceCornerSection?: string;
  /** Optional user-selected NMOS .model or .subckt device name from an uploaded PDK deck */
  selectedNmosModel?: string;
  /** Optional user-selected PMOS .model or .subckt device name from an uploaded PDK deck */
  selectedPmosModel?: string;
  enDescription: string;
  description: string;
  layers: Record<LayerId, TechLayerDef>;
  drcRules: DrcRuleSet;
  models: {
    nmos: SpiceModelCard;
    pmos: SpiceModelCard;
  };
}

export interface ExtractedMosfet {
  id: string;
  type: 'nmos' | 'pmos';
  modelName: string;
  drainNet: string;
  gateNet: string;
  sourceNet: string;
  bulkNet: string;
  wLambda: number;
  lLambda: number;
  wUm: number;
  lUm: number;
  adLambda2: number;
  asLambda2: number;
  pdLambda: number;
  psLambda: number;
  adUm2: number;
  asUm2: number;
  pdUm: number;
  psUm: number;
  channelBbox: Rect;
  warnings: string[];
}

export interface NetGeometryTile extends Rect {
  layer: LayerId;
}

export interface ExtractedNet {
  id: string;
  name: string;
  /** Original raw label if this physical island was disambiguated from a duplicated label (e.g. "IN" for "IN#2") */
  originalLabel?: string;
  isGround: boolean;
  isSupply: boolean;
  isLabeled: boolean;
  totalCapFf: number;
  layerBreakdown: Partial<
    Record<
      LayerId,
      {
        areaLambda2: number;
        perimLambda: number;
        capFf: number;
      }
    >
  >;
  tiles: NetGeometryTile[];
  connectedTerminals: string[];
}

export interface SplitNetIsland {
  netId: string;
  netName: string;
  cx: number;
  cy: number;
  bbox: Rect;
}

export interface SplitNetIssue {
  /** Base label shared across multiple physically disconnected islands (e.g. "IN", "OUT", "VDD") */
  label: string;
  isPowerRail: boolean;
  islands: SplitNetIsland[];
}

export interface ShortedLabelIssue {
  /** Extracted physical net id (e.g. "net-4" or grid root key) */
  netId: string;
  /** Winning display net name assigned to the physical conductor (e.g. "VDD", "0", "IN") */
  netName: string;
  /** Distinct conflicting primary port/pin labels physically shorted on this same conductor (e.g. ["VDD", "IN"]) */
  labels: string[];
  /** True when supply (VDD) and ground (GND/VSS) are shorted together */
  isPowerShort: boolean;
  /** Tight bounding box around the conflicting pin labels for on-canvas error highlighting */
  bbox: Rect;
  /** Coordinates of each conflicting pin label */
  labelPoints: Array<{ label: string; x: number; y: number }>;
}

export interface DrcViolation {
  id: string;
  ruleCode: string;
  title: string;
  message: string;
  severity: 'error' | 'warning';
  bbox: Rect;
}

export interface PassiveTerminalAnchor {
  x: number;
  y: number;
  layer: LayerId;
  netId?: string;
}

export interface ExtractedPassive {
  id: string;
  kind: 'res' | 'cap';
  topology: 'poly_res' | 'diff_res' | 'nwell_res' | 'mim' | 'mom';
  netA: string;
  netB: string;
  /** Physical layout coordinates & layer of Terminal A (for accurate LVS & Ratsnest flylines) */
  pinA?: PassiveTerminalAnchor;
  /** Physical layout coordinates & layer of Terminal B (for accurate LVS & Ratsnest flylines) */
  pinB?: PassiveTerminalAnchor;
  /** Formatted SPICE engineering value string (e.g. "2k", "200f", "15.4f") */
  valueText: string;
  /** Physical value in SI units (Ohms for res, Farads for cap) */
  valueSi: number;
  pdkModel?: string;
  /** Optional drawn physical width & length (µm) for geometry-driven PDK passive .subckt / .model binding */
  wUm?: number;
  lUm?: number;
  bbox: Rect;
  groupId?: string;
  groupName?: string;
}

export interface ExtractionResult {
  mosfets: ExtractedMosfet[];
  passives?: ExtractedPassive[];
  nets: ExtractedNet[];
  drcViolations: DrcViolation[];
  /** Physically disconnected conductor islands sharing the exact same port/net label (OPEN / Split-Net) */
  splitNets?: SplitNetIssue[];
  /** Distinct port/pin labels physically shorted onto the exact same continuous conductor (SHORT / Multi-Label) */
  shortedLabels?: ShortedLabelIssue[];
}

export interface SpiceExportOptions {
  cellName: string;
  asSubckt: boolean;
  /** Emit Layout SREF/AREF hierarchy as genuine `.subckt ... .ends` definitions + `X...` instances (default true) */
  preserveHierarchy?: boolean;
  includeAreaPerim: boolean;
  includeParasiticCaps: boolean;
  minParasiticCapFf: number;
  includeModelCards: boolean;
  useIncludeDirective: boolean;
  includeTestbench: boolean;
  vddVoltage: number;
  useScaleOption: boolean;
}

export interface LayoutProject {
  version: string;
  cellName: string;
  techId: string;
  customTech?: TechFile;
  boxes: LayoutBox[];
  labels: LayoutLabel[];
  /** Optional true hierarchical instances & cell definitions (v1.5.0+) */
  instances?: CellInstance[];
  cellLibrary?: Record<string, CellDefinition>;
  /** Full-project workspace metadata & state (v1.9.1+, backward-compatible optional fields) */
  projectId?: string;
  projectName?: string;
  updatedAt?: number;
  currentExampleId?: string;
  refNetlistText?: string;
  spiceOptions?: SpiceExportOptions;
  /** Optional persisted Schematic Composer sheet + subcell library */
  schematicDraft?: unknown;
}
