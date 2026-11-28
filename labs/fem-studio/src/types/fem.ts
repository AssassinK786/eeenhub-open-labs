export type Language = 'en' | 'tr';

export type PhysicsMode =
  | 'electrostatics'
  | 'magnetostatics'
  | 'thermal'
  | 'coupled_joule'
  | 'structural'
  | 'modal';

export type ColormapId = 'turbo' | 'viridis' | 'inferno' | 'plasma' | 'rdbu';

export type LengthUnit = 'm' | 'cm' | 'mm' | 'um';

export const UNIT_TO_METERS: Record<LengthUnit, number> = {
  m: 1,
  cm: 1e-2,
  mm: 1e-3,
  um: 1e-6,
};

export type DomainMode = 'full_box' | 'shapes_only';

export type ElementOrder = 'P1' | 'P2';

export type MeshDensity = 'coarse' | 'medium' | 'fine' | 'ultra';

export type StructuralModel = 'plane_stress' | 'plane_strain';

export type MaterialId =
  | 'air'
  | 'copper'
  | 'aluminum'
  | 'silicon'
  | 'sio2'
  | 'fr4'
  | 'steel'
  | 'silicon_steel'
  | 'mumetal'
  | 'polysilicon'
  | 'gold'
  | 'water';

export interface MaterialDef {
  id: MaterialId;
  nameEn: string;
  nameTr: string;
  category: 'dielectric' | 'conductor' | 'magnetic' | 'structural' | 'semiconductor';
  color: string;
  strokeColor: string;
  /** Relative permittivity εr */
  epsR: number;
  /** Relative permeability μr */
  muR: number;
  /** Electrical conductivity σ at 20°C (S/m) */
  sigma: number;
  /** Temperature coefficient of resistivity αT (1/K) */
  alphaTemp: number;
  /** Thermal conductivity k (W/(m·K)) */
  thermalK: number;
  /** Mass density ρ (kg/m³) */
  density: number;
  /** Specific heat capacity cp (J/(kg·K)) */
  cp: number;
  /** Young's modulus E (Pa) */
  youngsModulus: number;
  /** Poisson's ratio ν */
  poissonRatio: number;
  /** Tensile yield strength σy (Pa) */
  yieldStrength: number;
}

export type CadShapeKind = 'rect' | 'circle' | 'polygon';

/**
 * Shape roles in the CAD geometry:
 * - 'solid': physical material domain (later shapes override earlier ones on overlap)
 * - 'hole': subtractive void cutout removed completely from the FEM mesh
 * - 'bc_zone': non-material region applying boundary/load conditions to nodes/edges inside it
 */
export type CadShapeRole = 'solid' | 'hole' | 'bc_zone';

export type StructuralConstraint = 'none' | 'fixed_xy' | 'roller_x' | 'roller_y';

export interface Point2D {
  x: number;
  y: number;
}

export interface CadShape {
  id: string;
  label: string;
  kind: CadShapeKind;
  role: CadShapeRole;
  material: MaterialId;
  // Geometry in scene display units (origin at bottom-left: x right, y up)
  x?: number; // rect bottom-left x
  y?: number; // rect bottom-left y
  w?: number; // rect width
  h?: number; // rect height
  cx?: number; // circle center x
  cy?: number; // circle center y
  r?: number; // circle radius
  points?: Point2D[]; // polygon vertices (CCW)

  // Optional local mesh target size override (in scene units)
  meshSize?: number;

  // Electrostatics / Joule Conduction BC & source
  fixedVoltage?: number; // Volts (Dirichlet V)
  chargeDensity?: number; // C/m³ (volumetric ρv)

  // Magnetostatics BC & sources
  fixedAz?: number; // Wb/m (Dirichlet Az)
  currentDensityJz?: number; // A/m² (out-of-plane current density)
  magnetizationMx?: number; // A/m (permanent magnet M_x)
  magnetizationMy?: number; // A/m (permanent magnet M_y)

  // Thermal BC & sources
  fixedTempC?: number; // °C (Dirichlet T)
  heatPowerW?: number; // Total thermal power in Watts distributed over shape volume
  heatGenWPerM3?: number; // Direct volumetric heat generation Q (W/m³)
  convectionH?: number; // W/(m²·K) on edges inside/touching bc_zone
  convectionTinf?: number; // °C ambient temperature
  heatFluxWPerM2?: number; // Incoming heat flux q_n (W/m²) on boundary edges

  // Structural / Modal BCs & Loads
  constraint?: StructuralConstraint;
  /** Total force applied across boundary edges inside bc_zone (Newtons) */
  forceFx?: number;
  forceFy?: number;
  /** Surface traction stress applied on boundary edges inside bc_zone (Pa) */
  tractionTx?: number;
  tractionTy?: number;
  /** Body force density (N/m³), e.g., gravity -ρg */
  bodyForceX?: number;
  bodyForceY?: number;
}

export interface EdgeBC {
  type: 'natural' | 'dirichlet' | 'robin' | 'flux';
  value?: number; // V, Az, T(°C), or flux
  h?: number; // Robin convection h (W/(m²·K))
  tInf?: number; // Robin ambient T∞ (°C)
}

export interface DomainBoundaryBCs {
  left: EdgeBC;
  right: EdgeBC;
  top: EdgeBC;
  bottom: EdgeBC;
}

export interface LineProbe {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface FemScene {
  width: number;
  height: number;
  unit: LengthUnit;
  /** Out-of-plane thickness in meters (used for structural stiffness, thermal power, Joule current) */
  thicknessM: number;
  physics: PhysicsMode;
  domainMode: DomainMode;
  backgroundMaterial: MaterialId;
  structuralModel: StructuralModel;
  /** Optional ambient convection automatically applied to exposed exterior edges (Thermal / Joule) */
  ambientConvectionH: number; // W/(m²·K), 0 = adiabatic
  ambientTempC: number; // °C
  /** Optional thin-film top/bottom face convective cooling (h_top+bottom) for 2D planar PCBs/traces */
  planarFaceConvectionH?: number;
  /** Outer box BCs (used in full_box mode or edges touching the outer bounding box) */
  domainBC: DomainBoundaryBCs;
  /** Exclude bottom edge from ambient convection (e.g. insulated heatsink mounting base) */
  insulateBottomEdge?: boolean;
  /** Special microstrip mode: also compute vacuum capacitance for exact Z0 & ε_eff */
  computeMicrostripZ0?: boolean;
  /** Reference voltage ΔV for capacitance or Joule resistance reporting */
  referenceDeltaV?: number;
  /** Reference coil current I (A) for inductance reporting */
  referenceCurrentA?: number;
  /** Analytical reference formula benchmark note shown in UI */
  analyticalNoteEn?: string;
  analyticalNoteTr?: string;
  analyticalRefValue?: number;
  analyticalRefLabel?: string;
  analyticalRefUnit?: string;
  shapes: CadShape[];
  defaultProbe?: LineProbe;
}

export interface FemPreset {
  id: string;
  category: 'electrostatics' | 'magnetostatics' | 'thermal' | 'structural';
  badgeEn: string;
  badgeTr: string;
  titleEn: string;
  titleTr: string;
  subtitleEn: string;
  subtitleTr: string;
  descriptionEn: string;
  descriptionTr: string;
  scene: FemScene;
  defaultField: FieldDisplayKey;
  defaultColormap: ColormapId;
  defaultMeshDensity?: MeshDensity;
  defaultElementOrder?: ElementOrder;
}

export type FieldDisplayKey =
  | 'voltage'
  | 'efield_mag'
  | 'az'
  | 'bfield_mag'
  | 'temperature'
  | 'heat_flux'
  | 'current_density'
  | 'joule_heat'
  | 'von_mises'
  | 'disp_mag'
  | 'sigma_xx'
  | 'sigma_yy'
  | 'mode_disp';

export interface FemMesh {
  /** Number of P1 corner vertices */
  numCornerNodes: number;
  /** Total nodes (equals numCornerNodes for P1, or corner + edge midpoints for P2) */
  numNodes: number;
  /** Vertex coordinates in meters (length = numNodes) */
  x: Float64Array;
  y: Float64Array;
  /** Display-unit scale factor (meters per display unit) */
  unitScale: number;
  /** Element order used for matrix assembly */
  order: ElementOrder;
  /** Number of triangles */
  numTris: number;
  /** Triangle corner node indices (length = numTris * 3, CCW oriented) */
  triCorners: Int32Array;
  /** Triangle P2 midside node indices (length = numTris * 3: m01, m12, m20; empty if P1) */
  triMidNodes: Int32Array;
  /** Element area in m² (length = numTris) */
  triArea: Float64Array;
  /** Material ID per triangle (length = numTris) */
  triMaterial: MaterialId[];
  /** Originating solid shape ID per triangle (or null for background) */
  triShapeId: (string | null)[];
  /** Exterior boundary edges (edges belonging to only 1 triangle) */
  boundaryEdges: Array<{
    n0: number;
    n1: number;
    mid?: number; // P2 midpoint node if order === 'P2'
    triIdx: number;
    nx: number; // outward unit normal x
    ny: number; // outward unit normal y
    lengthM: number;
  }>;
  /** Mesh quality statistics */
  stats: {
    numNodes: number;
    numCornerNodes: number;
    numTris: number;
    minAngleDeg: number;
    meanQuality: number;
    minQuality: number;
    meshTimeMs: number;
    refinementLevel: number;
  };
}

export interface ModalEigenmode {
  modeIndex: number; // 1-based (1..6)
  frequencyHz: number;
  omega: number;
  /** Normalized mode shape displacements at corner nodes (max |u| = 1) */
  ux: Float64Array;
  uy: Float64Array;
  umag: Float64Array;
}

export interface EngineeringMetric {
  labelEn: string;
  labelTr: string;
  value: string;
  unit: string;
  accent?: 'sky' | 'emerald' | 'amber' | 'rose' | 'violet';
  subtext?: string;
}

export interface FemSolution {
  physics: PhysicsMode;
  order: ElementOrder;
  dofs: number;
  solveTimeMs: number;
  solverUsed: string;
  converged: boolean;
  iterations?: number;

  /** Corner-node scalar fields (length = mesh.numCornerNodes) */
  scalars: Partial<Record<FieldDisplayKey, Float64Array>>;
  /** Per-triangle error indicator for adaptive mesh refinement (length = mesh.numTris) */
  elementError: Float64Array;

  /** Optional corner-node vector field for quiver arrows */
  vectorField?: {
    label: string;
    unit: string;
    vx: Float64Array;
    vy: Float64Array;
  };

  /** Structural displacement fields at corner nodes (in meters) */
  ux?: Float64Array;
  uy?: Float64Array;
  /** Auto-computed pleasant deformation display magnification scale */
  autoDeformScale?: number;

  /** Modal vibration eigenmodes (for physics === 'modal') */
  modes?: ModalEigenmode[];

  /** Key computed engineering metrics for right inspector */
  metrics: EngineeringMetric[];
  /** Primary numeric benchmark value for convergence study & automated testing */
  primaryMetricValue: number;
  primaryMetricLabel: string;
  primaryMetricUnit: string;
}

export interface LineSamplePoint {
  s: number; // distance along line in display units
  x: number;
  y: number;
  value: number;
  valid: boolean;
}

export interface ConvergencePoint {
  label: string;
  dofs: number;
  numTris: number;
  metricValue: number;
  solveMs: number;
  relativeChangePct?: number;
}

export type CanvasTool =
  | 'select'
  | 'pan'
  | 'rect'
  | 'circle'
  | 'hole_circle'
  | 'hole_rect'
  | 'line_probe'
  | 'point_probe';

export interface FemTextbookQuiz {
  questionEn: string;
  questionTr: string;
  optionsEn: string[];
  optionsTr: string[];
  correctIdx: number;
  explanationEn: string;
  explanationTr: string;
}

export interface FemTextbookChapter {
  id: string;
  number: number;
  titleEn: string;
  titleTr: string;
  subtitleEn: string;
  subtitleTr: string;
  readTimeMin: number;
  presetId: string;
  diagramKey:
    | 'weak_form'
    | 'delaunay'
    | 'electrostatics'
    | 'magnetostatics'
    | 'thermal'
    | 'joule'
    | 'structural'
    | 'modal';
  equations: { latex: string; labelEn: string; labelTr: string }[];
  sections: {
    headingEn: string;
    headingTr: string;
    bodyEn: string[];
    bodyTr: string[];
  }[];
  experimentStepsEn: string[];
  experimentStepsTr: string[];
  quiz: FemTextbookQuiz;
}
