import {
  ColormapId,
  EngineeringMetric,
  LengthUnit,
  MaterialId,
} from './fem';

export type Physics3DMode = 'structural3d' | 'modal3d' | 'thermal3d';

export type Field3DKey =
  | 'von_mises_3d'
  | 'disp_mag_3d'
  | 'disp_z_3d'
  | 'mode_disp_3d'
  | 'temperature_3d';

export type FaceSelector3D =
  | 'x_min'
  | 'x_max'
  | 'x_both'
  | 'y_min'
  | 'y_max'
  | 'y_both'
  | 'z_min'
  | 'z_max'
  | 'custom_box';

export interface Box3DRegion {
  id: string;
  label: string;
  role: 'solid' | 'void';
  material: MaterialId;
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  /** Optional thermal power in Watts distributed over this solid region */
  heatPowerW?: number;
}

export interface BoundaryCondition3D {
  id: string;
  label: string;
  kind: 'fixed_xyz' | 'force' | 'torque_tilt' | 'fixed_temp' | 'heat_flux';
  selector: FaceSelector3D;
  /** Optional bounding box filter (in scene display units) when selector === 'custom_box' */
  box?: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number };
  fx?: number; // Newtons
  fy?: number; // Newtons
  fz?: number; // Newtons
  tempC?: number; // °C
  heatFluxWPerM2?: number;
}

export interface ImportedTriMesh3D {
  name: string;
  format: 'stl' | 'obj';
  /** Flat vertex coordinates in original file units (length = numTris * 9) */
  positions: Float32Array;
  numTris: number;
  bboxMin: [number, number, number];
  bboxMax: [number, number, number];
}

export interface Fem3DScene {
  width: number;  // X span in display units
  height: number; // Y span in display units
  depth: number;  // Z span in display units
  unit: LengthUnit;
  physics: Physics3DMode;
  /** Material used for imported STL/OBJ voxels */
  defaultMaterial: MaterialId;
  /** Convective cooling h (W/m²K) on exposed exterior 3D faces (thermal3d) */
  ambientConvectionH: number;
  ambientTempC: number;
  insulateBottomZ?: boolean;
  /** Explicit parametric 3D box solids (used by built-in MEMS & engineering presets) */
  boxes: Box3DRegion[];
  /** Optional imported STL/OBJ triangle soup (voxelized cleanly into H8-IM hexes) */
  importedMesh?: ImportedTriMesh3D;
  bcs: BoundaryCondition3D[];
  /** Optional mirror plate box for computing exact optical mechanical tilt angle θ (mrad/deg) */
  tiltProbeBox?: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; axis: 'x' | 'y' };
  analyticalNoteEn?: string;
  analyticalNoteTr?: string;
}

export interface Fem3DPreset {
  id: string;
  badgeEn: string;
  badgeTr: string;
  titleEn: string;
  titleTr: string;
  descriptionEn: string;
  descriptionTr: string;
  defaultField: Field3DKey;
  defaultColormap: ColormapId;
  defaultResolution: 'coarse' | 'medium' | 'fine';
  scene: Fem3DScene;
}

/**
 * Conforming 8-node Hexahedral (H8-IM) 3D Finite Element Mesh.
 * Nodes store physical SI coordinates in meters; each hex has 8 corner node indices:
 *   0:(0,0,0), 1:(1,0,0), 2:(1,1,0), 3:(0,1,0),
 *   4:(0,0,1), 5:(1,0,1), 6:(1,1,1), 7:(0,1,1)
 */
export interface Fem3DMesh {
  numNodes: number;
  numHexes: number;
  x: Float64Array;
  y: Float64Array;
  z: Float64Array;
  unitScale: number;
  /** Length = numHexes * 8 */
  hexNodes: Int32Array;
  hexMaterial: MaterialId[];
  hexRegionId: (string | null)[];
  /** Exterior exposed quad faces (each face belongs to exactly 1 active hex) for fast WebGL & convection */
  surfaceQuads: Array<{
    n0: number;
    n1: number;
    n2: number;
    n3: number;
    hexIdx: number;
    nx: number;
    ny: number;
    nz: number;
    areaM2: number;
  }>;
  bboxMinM: [number, number, number];
  bboxMaxM: [number, number, number];
  meshTimeMs: number;
}

export interface Modal3DEigenmode {
  modeIndex: number;
  frequencyHz: number;
  omega: number;
  /** Descriptive classification (e.g. 'Torsional Tilt', 'Out-of-Plane Bending', 'Piston / Axial') */
  motionTagEn: string;
  motionTagTr: string;
  ux: Float64Array;
  uy: Float64Array;
  uz: Float64Array;
  umag: Float64Array;
}

export interface Fem3DSolution {
  physics: Physics3DMode;
  dofs: number;
  solveTimeMs: number;
  solverUsed: string;
  converged: boolean;
  scalars: Partial<Record<Field3DKey, Float64Array>>;
  ux?: Float64Array;
  uy?: Float64Array;
  uz?: Float64Array;
  autoDeformScale?: number;
  modes?: Modal3DEigenmode[];
  metrics: EngineeringMetric[];
  primaryMetricValue: number;
  primaryMetricLabel: string;
  primaryMetricUnit: string;
}
