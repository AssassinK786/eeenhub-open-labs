export type PolarizationMode = 'TMz' | 'TEz';
export type BoundaryType = 'CPML' | 'PEC' | 'PMC';
export type WaveformType = 'cw' | 'gaussian' | 'ricker' | 'modulated';
export type FieldQuantity = 'Ez' | 'E_mag' | 'H_mag' | 'Poynting' | 'Intensity' | 'dB';
export type ColormapId = 'rdbu' | 'turbo' | 'inferno' | 'viridis' | 'plasma';
export type ThemeMode = 'dark' | 'light';
export type LangMode = 'en' | 'tr';

export type EditorTool =
  | 'select'
  | 'rect'
  | 'circle'
  | 'ring'
  | 'port'
  | 'probe'
  | 'measure';

export type MaterialId =
  | 'air'
  | 'pec'
  | 'copper'
  | 'fr4'
  | 'ro4003c'
  | 'rt5880'
  | 'alumina'
  | 'silicon'
  | 'glass'
  | 'water'
  | 'absorber';

export interface EmMaterial {
  id: MaterialId;
  name: string;
  nameTr: string;
  shortLabel: string;
  epsR: number;
  muR: number;
  sigma: number;      // S/m conductivity
  tanDelta: number;   // loss tangent at reference microwave freq
  isPec: boolean;
  color: string;      // CSS fill color
  stroke: string;     // CSS outline color
  color3D: string;    // 3D viewport metallic/dielectric color
  alpha3D: number;
  role: 'metal' | 'substrate' | 'dielectric' | 'absorber';
  description: string;
  descriptionTr: string;
}

export interface Point2D {
  x: number; // mm
  y: number; // mm
}

export interface EmShape {
  id: string;
  name: string;
  type: 'rect' | 'circle' | 'ring' | 'polygon';
  materialId: MaterialId;
  // Rect fields (mm)
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  // Circle / Ring fields (mm)
  cx?: number;
  cy?: number;
  r?: number;
  innerR?: number;
  gapAngleDeg?: number;  // Split-Ring Resonator gap center angle
  gapWidthDeg?: number;  // Split-Ring Resonator gap angular width
  // Polygon fields (mm)
  points?: Point2D[];
  // Optional overrides
  customEpsR?: number;
  customSigma?: number;
  // 3D stackup extrusion (mm)
  zBottomMm?: number;
  zTopMm?: number;
  visible?: boolean;
  locked?: boolean;
}

export interface EmPort {
  id: string;
  name: string;
  kind: 'line' | 'point';
  x1: number; // mm
  y1: number; // mm
  x2: number; // mm
  y2: number; // mm
  active: boolean;       // true = driven source; false = passive load/monitor port
  portNumber: number;    // 1 = Port 1 (TX), 2 = Port 2 (RX), etc.
  z0: number;            // Reference impedance (Ohms)
  amplitude: number;
  phaseDeg: number;      // Progressive phase for phased arrays
  waveform: WaveformType;
  modeProfile?: 'uniform' | 'sin_te10' | 'gaussian';
  /** Which field component to excite in TEz mode ('Ey' for vertical dipoles/Yagi/bowtie, 'Ex' for horizontal, default 'Ez'/'Hz') */
  feedField?: 'Ez' | 'Ex' | 'Ey';
}

export interface EmProbe {
  id: string;
  name: string;
  x: number; // mm
  y: number; // mm
  color: string;
}

export interface NtffBox {
  enabled: boolean;
  x: number; // mm
  y: number; // mm
  w: number; // mm
  h: number; // mm
}

export interface SubstrateStackup {
  enabled: boolean;
  materialId: MaterialId;
  thicknessMm: number;
  copperThicknessUm: number;
  hasGroundPlane: boolean;
}

export interface SimDomain {
  widthMm: number;
  heightMm: number;
  nx: number;
  ny: number;
  pmlCells: number;
  boundary: BoundaryType;
  polarization: PolarizationMode;
  freqGHz: number;
  fMinGHz: number;
  fMaxGHz: number;
  courant: number;
}

export interface PhasedArrayConfig {
  enabled: boolean;
  steeringDeg: number;   // -60 to +60 deg
  spacingLambda: number; // e.g. 0.5
  elementPortIds: string[];
}

export type PresetCategory = 'iot' | 'emc' | 'antenna' | 'waveguide' | 'optics';

export interface LabAction {
  label: string;
  labelTr: string;
  actionType:
    | 'setFreq'
    | 'setSteering'
    | 'setField'
    | 'runVna'
    | 'open3d'
    | 'run3d'
    | 'openCalc'
    | 'openSweep'
    | 'setShapeVisible';
  value?: number | string;
  shapeId?: string;
  visible?: boolean;
}

export interface LabQuiz {
  question: string;
  questionTr: string;
  options: string[];
  optionsTr: string[];
  correctIdx: number;
  explanation: string;
  explanationTr: string;
}

export interface LabGuide {
  formulas: Array<{ label: string; expr: string }>;
  theoryEn: string;
  theoryTr: string;
  experiments: Array<{
    titleEn: string;
    titleTr: string;
    descEn: string;
    descTr: string;
    action?: LabAction;
  }>;
  quiz: LabQuiz;
}

export interface EmPreset {
  id: string;
  category: PresetCategory;
  title: string;
  titleTr: string;
  badge: string;
  summary: string;
  summaryTr: string;
  learningGoal: string;
  learningGoalTr: string;
  domain: SimDomain;
  stackup: SubstrateStackup;
  shapes: EmShape[];
  ports: EmPort[];
  probes: EmProbe[];
  ntffBox: NtffBox;
  phasedArray?: PhasedArrayConfig;
  defaultField?: FieldQuantity;
  defaultColormap?: ColormapId;
  labGuide: LabGuide;
}

export interface VnaSweepResult {
  freqsGHz: number[];
  s11Db: number[];
  s11PhaseDeg: number[];
  s11Re: number[];
  s11Im: number[];
  s21Db: number[];
  s21PhaseDeg: number[];
  s21Re: number[];
  s21Im: number[];
  vswr: number[];
  zInRe: number[];
  zInIm: number[];
  resonantFreqGHz: number | null;
  minS11Db: number;
  bw10DbMHz: number;
  maxS21Db: number | null;
  hasPort2: boolean;
  z0: number;
  source: 'fdtd2d' | 'fdtd3d';
  stepsRun: number;
  elapsedMs: number;
}

export interface RadiationPatternResult {
  freqGHz: number;
  anglesDeg: number[];
  ePlaneDb: number[];
  ePlaneLinear: number[];
  hPlaneDb: number[];
  hPlaneLinear: number[];
  directivityDbi: number;
  realizedGainDbi: number;
  efficiencyPct: number;
  hpbwDeg: number;
  mainLobeDeg: number;
  sllDb: number;
  fbRatioDb: number;
  grid3D: {
    nTheta: number;
    nPhi: number;
    gainLinear: Float32Array;
    maxDbi: number;
  };
}

export interface ProbeHistory {
  probeId: string;
  name: string;
  color: string;
  timesNs: number[];
  values: number[];
}

export interface Fdtd3DResult {
  nx: number;
  ny: number;
  nz: number;
  dxMm: number;
  dyMm: number;
  dzMm: number;
  steps: number;
  elapsedMs: number;
  freqGHz: number;
  // Mid-plane and copper-plane field slices (|E| normalized + signed Ez)
  sliceXYCopper: Float32Array; // nx * ny
  sliceXZMid: Float32Array;    // nx * nz
  sliceYZMid: Float32Array;    // ny * nz
  maxField: number;
  vna: VnaSweepResult;
  radiation: RadiationPatternResult;
}

export interface SweepStepResult {
  paramValue: number;
  resonantFreqGHz: number | null;
  minS11Db: number;
  bw10DbMHz: number;
  s11AtTargetDb: number;
  s21AtTargetDb: number | null;
  freqsGHz: number[];
  s11Db: number[];
  s21Db: number[];
}
