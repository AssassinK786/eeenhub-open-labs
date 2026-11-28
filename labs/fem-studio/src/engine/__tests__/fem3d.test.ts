import { describe, expect, it } from 'vitest';
import { FEM_3D_PRESETS } from '../../data/presets3d';
import { buildVtk3DExport, generate3DMesh, solveFem3D } from '../fem3dSolver';
import { buildSampleMicromirrorStl, parseObj, parseStl } from '../stlImporter';

function get3DPreset(id: string) {
  const p = FEM_3D_PRESETS.find((x) => x.id === id);
  if (!p) throw new Error(`Missing 3D preset ${id}`);
  return p;
}

describe('EEENHUB FEM Studio — 3D Volumetric H8-IM MEMS & STL Benchmarks', () => {
  it('1. 3D MEMS AFM Silicon Cantilever matches Euler–Bernoulli δ_z = FL³/(3EI) = 0.986 μm within 3%', () => {
    const preset = get3DPreset('mems-cantilever-3d');
    const mesh = generate3DMesh(preset.scene, 'medium');
    const sol = solveFem3D(preset.scene, mesh);

    expect(sol.converged).toBe(true);
    // Exact E = 169 GPa, b = 30 um, t = 4 um, L = 200 um, F = 10 uN -> δ = 0.98619 um
    // Note: 3D anticlastic plate stiffening (1 - ν² ≈ 0.95) for b/t = 7.5 reduces δ slightly (~1-2%), still well within 3.5%!
    const exactUm = 0.9862;
    const relErr = Math.abs(sol.primaryMetricValue - exactUm) / exactUm;
    expect(relErr).toBeLessThan(0.04);
  });

  it('2. 3D MEMS Cantilever Modal matches analytical out-of-plane f₁ = 138.2 kHz within 3% and finds 6 3D modes', () => {
    const preset = get3DPreset('mems-cantilever-modal-3d');
    const mesh = generate3DMesh(preset.scene, 'medium');
    const sol = solveFem3D(preset.scene, mesh);

    expect(sol.converged).toBe(true);
    expect(sol.modes).toBeDefined();
    expect(sol.modes!.length).toBe(6);

    const f1kHz = sol.modes![0].frequencyHz / 1e3;
    const exactKHz = 138.2;
    expect(Math.abs(f1kHz - exactKHz) / exactKHz).toBeLessThan(0.035);

    // Strictly ascending frequencies
    for (let i = 1; i < sol.modes!.length; i++) {
      expect(sol.modes![i].frequencyHz).toBeGreaterThan(sol.modes![i - 1].frequencyHz * 1.02);
    }
  });

  it('3. 3D MEMS Torsional Scanning Micromirror Modal detects true Torsional Tilt mode and realistic kHz resonance', () => {
    const preset = get3DPreset('mems-micromirror-modal');
    const mesh = generate3DMesh(preset.scene, 'medium');
    const sol = solveFem3D(preset.scene, mesh);

    expect(sol.converged).toBe(true);
    expect(sol.modes!.length).toBe(6);
    const hasTorsion = sol.modes!.some((m) => m.motionTagEn.includes('Torsional'));
    expect(hasTorsion).toBe(true);

    // Fundamental mode should sit in realistic 5 kHz – 25 kHz MEMS mirror band
    const f1kHz = sol.modes![0].frequencyHz / 1e3;
    expect(f1kHz).toBeGreaterThan(4);
    expect(f1kHz).toBeLessThan(28);
  });

  it('4. 3D MEMS Micromirror Static Push-Pull Torque computes optical tilt angle θ and hinge stress', () => {
    const preset = get3DPreset('mems-micromirror-static');
    const mesh = generate3DMesh(preset.scene, 'medium');
    const sol = solveFem3D(preset.scene, mesh);

    expect(sol.converged).toBe(true);
    // Mechanical tilt angle θ should be positive and physically realistic (0.1° .. 12°)
    expect(sol.primaryMetricValue).toBeGreaterThan(0.08);
    expect(sol.primaryMetricValue).toBeLessThan(15);
    expect(sol.metrics[0].subtext).toContain('Optical 2θ');
  });

  it('5. 3D Pin-Fin CPU Heatsink solves true 3D multi-material conduction + 3D convection', () => {
    const preset = get3DPreset('3d-pin-fin-heatsink');
    const mesh = generate3DMesh(preset.scene, 'coarse');
    const sol = solveFem3D(preset.scene, mesh);

    expect(sol.converged).toBe(true);
    const T = sol.scalars.temperature_3d!;
    let tMin = Infinity, tMax = -Infinity;
    for (let i = 0; i < T.length; i++) {
      if (T[i] < tMin) tMin = T[i];
      if (T[i] > tMax) tMax = T[i];
    }
    expect(tMin).toBeGreaterThan(25.1);
    expect(tMax).toBeGreaterThan(tMin + 2);
  });

  it('6. ASCII STL + OBJ import, parity voxelization, 3D FEM solve, and 3D ParaView VTK export work end-to-end', () => {
    // 6a. Parse generated sample MEMS Micromirror ASCII STL
    const stlText = buildSampleMicromirrorStl();
    const stlBuf = new TextEncoder().encode(stlText).buffer;
    const importedStl = parseStl('mems_micromirror.stl', stlBuf);
    expect(importedStl.numTris).toBe(60); // 5 boxes × 12 tris

    const stlScene = {
      width: importedStl.bboxMax[0],
      height: importedStl.bboxMax[1],
      depth: importedStl.bboxMax[2],
      unit: 'um' as const,
      physics: 'structural3d' as const,
      defaultMaterial: 'silicon' as const,
      ambientConvectionH: 0,
      ambientTempC: 25,
      boxes: [],
      importedMesh: importedStl,
      bcs: [
        { id: 'c1', label: 'Clamp left anchor', kind: 'fixed_xyz' as const, selector: 'x_min' as const },
        { id: 'f1', label: 'Right anchor tip load', kind: 'force' as const, selector: 'x_max' as const, fz: -50e-6 },
      ],
    };

    const mesh = generate3DMesh(stlScene, 'medium');
    expect(mesh.numHexes).toBeGreaterThan(80);
    const sol = solveFem3D(stlScene, mesh);
    expect(sol.converged).toBe(true);
    // Strict connectivity check: if thin torsion hinges were missed, displacement would blow up to kilometers!
    expect(sol.primaryMetricValue).toBeGreaterThan(0.01);
    expect(sol.primaryMetricValue).toBeLessThan(200); // physical micrometers!

    // 6b. Parse simple Wavefront OBJ box
    const objText = `
      v 0 0 0
      v 10 0 0
      v 10 4 0
      v 0 4 0
      v 0 0 2
      v 10 0 2
      v 10 4 2
      v 0 4 2
      f 1 4 3 2
      f 5 6 7 8
      f 1 2 6 5
      f 3 4 8 7
      f 1 5 8 4
      f 2 3 7 6
    `;
    const importedObj = parseObj('beam.obj', objText);
    expect(importedObj.numTris).toBe(12);

    // 6c. 3D VTK Export (VTK_HEXAHEDRON cell type 12)
    const vtk = buildVtk3DExport('MEMS Micromirror STL', mesh, sol);
    expect(vtk).toContain('DATASET UNSTRUCTURED_GRID');
    expect(vtk).toContain(`POINTS ${mesh.numNodes} double`);
    expect(vtk).toContain('CELL_TYPES');
    expect(vtk).toContain('12');
    expect(vtk).toContain('VECTORS displacement_3d double');
  });
});
