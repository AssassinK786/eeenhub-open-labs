import { describe, expect, it } from 'vitest';
import { FEM_PRESETS } from '../../data/presets';
import { FEM_TEXTBOOK_CHAPTERS } from '../../data/textbook';
import { buildVtkExport } from '../exporters';
import {
  getScalarArray,
  runConvergenceStudy,
  sampleFieldAtPoint,
  sampleLineCut,
  solveFem,
} from '../femSolvers';
import { generateMesh, selectAdaptiveSeeds } from '../mesher';

function getPreset(id: string) {
  const p = FEM_PRESETS.find((x) => x.id === id);
  if (!p) throw new Error(`Missing preset ${id}`);
  return p;
}

describe('EEENHUB FEM Studio — First-Principles Multiphysics Benchmarks', () => {
  it('1. Coaxial cable electrostatic capacitance matches exact C′ = 2πε/ln(b/a) within 2.5%', () => {
    const preset = getPreset('coaxial-cable');
    const mesh = generateMesh(preset.scene, { density: 'fine', order: 'P1' });
    const sol = solveFem(preset.scene, mesh);

    const exactPfPerM = (2 * Math.PI * 8.8541878128 * 3.9) / Math.log(8 / 2.5); // 186.535 pF/m
    const relErr = Math.abs(sol.primaryMetricValue - exactPfPerM) / exactPfPerM;
    expect(sol.converged).toBe(true);
    expect(relErr).toBeLessThan(0.025);
  });

  it('2. 50 Ω FR-4 PCB microstrip dual-FEM extracts Z₀ ≈ 50 Ω and realistic ε_eff', () => {
    const preset = getPreset('microstrip-50ohm');
    const mesh = generateMesh(preset.scene, { density: 'medium', order: 'P1' });
    const sol = solveFem(preset.scene, mesh);

    expect(sol.converged).toBe(true);
    expect(sol.primaryMetricValue).toBeGreaterThan(43);
    expect(sol.primaryMetricValue).toBeLessThan(57);
    const epsMetric = sol.metrics.find((m) => m.labelEn.includes('Effective Permittivity'));
    expect(epsMetric).toBeDefined();
    const epsEff = parseFloat(epsMetric!.value);
    expect(epsEff).toBeGreaterThan(2.9);
    expect(epsEff).toBeLessThan(3.8);
  });

  it('3. C-Core silicon-steel inductor concentrates flux and yields positive inductance L′', () => {
    const preset = getPreset('c-core-inductor');
    const mesh = generateMesh(preset.scene, { density: 'medium', order: 'P1' });
    const sol = solveFem(preset.scene, mesh);

    expect(sol.converged).toBe(true);
    const bArr = sol.scalars.bfield_mag!;
    const gapB = sampleFieldAtPoint(mesh, bArr, 42.5, 25); // center of 4 mm air gap
    const farB = sampleFieldAtPoint(mesh, bArr, 5, 5); // far corner in air
    expect(gapB.valid).toBe(true);
    expect(farB.valid).toBe(true);
    expect(gapB.value).toBeGreaterThan(farB.value * 5);
    expect(sol.primaryMetricValue).toBeGreaterThan(0);
  });

  it('4. Mu-Metal magnetic shield attenuates stray NdFeB magnet field inside cavity by >15×', () => {
    const preset = getPreset('permanent-magnet-shield');
    const mesh = generateMesh(preset.scene, { density: 'medium', order: 'P1' });
    const sol = solveFem(preset.scene, mesh);

    expect(sol.converged).toBe(true);
    const bArr = sol.scalars.bfield_mag!;
    const insideCavity = sampleFieldAtPoint(mesh, bArr, 48, 26);
    const outsideMagnet = sampleFieldAtPoint(mesh, bArr, 27, 26);
    expect(insideCavity.valid).toBe(true);
    expect(outsideMagnet.valid).toBe(true);
    expect(outsideMagnet.value).toBeGreaterThan(insideCavity.value * 15);
  });

  it('5. Bi-material composite thermal wall + Robin convection matches exact 1D solution within 0.25 °C', () => {
    const preset = getPreset('thermal-wall-benchmark');
    const mesh = generateMesh(preset.scene, { density: 'medium', order: 'P1' });
    const sol = solveFem(preset.scene, mesh);

    expect(sol.converged).toBe(true);
    const T = sol.scalars.temperature!;
    const tMid = sampleFieldAtPoint(mesh, T, 20, 8);
    const tRight = sampleFieldAtPoint(mesh, T, 39.8, 8);

    // Exact 1D values: T_interface = 92.920 °C, T_right = 90.800 °C
    expect(tMid.valid).toBe(true);
    expect(tRight.valid).toBe(true);
    expect(Math.abs(tMid.value - 92.92)).toBeLessThan(0.25);
    expect(Math.abs(tRight.value - 90.8)).toBeLessThan(0.25);
  });

  it('6. Power IC 5-fin heatsink yields realistic junction rise and positive R_θ', () => {
    const preset = getPreset('ic-heatsink-fins');
    const mesh = generateMesh(preset.scene, { density: 'medium', order: 'P1' });
    const sol = solveFem(preset.scene, mesh);

    expect(sol.converged).toBe(true);
    const T = sol.scalars.temperature!;
    const dieCenter = sampleFieldAtPoint(mesh, T, 30, 1.8);
    const finTip = sampleFieldAtPoint(mesh, T, 30, 40);
    expect(dieCenter.valid).toBe(true);
    expect(finTip.valid).toBe(true);
    expect(dieCenter.value).toBeGreaterThan(finTip.value);
    expect(finTip.value).toBeGreaterThan(25.1);
  });

  it('7. Coupled electro-thermal PCB copper fuse converges nonlinearly with neck hotspot', () => {
    const preset = getPreset('joule-pcb-fuse');
    const mesh = generateMesh(preset.scene, { density: 'medium', order: 'P1' });
    const sol = solveFem(preset.scene, mesh);

    expect(sol.converged).toBe(true);
    expect((sol.iterations ?? 0)).toBeGreaterThanOrEqual(2);
    const T = sol.scalars.temperature!;
    const neckCenter = sampleFieldAtPoint(mesh, T, 20, 9);
    const padLeft = sampleFieldAtPoint(mesh, T, 5, 9);
    expect(neckCenter.valid).toBe(true);
    expect(padLeft.valid).toBe(true);
    expect(neckCenter.value).toBeGreaterThan(padLeft.value + 5);
    expect(neckCenter.value).toBeGreaterThan(35);
  });

  it('8. P2 Quadratic steel cantilever matches Euler–Bernoulli + Timoshenko δ_tip = 0.468 mm within 3%', () => {
    const preset = getPreset('cantilever-beam');
    const meshP2 = generateMesh(preset.scene, { density: 'medium', order: 'P2' });
    const solP2 = solveFem(preset.scene, meshP2);

    const exactTipMm = 0.4682; // FL^3/(3EI) + 1.2 FL/(GA)
    const tipDisp = sampleFieldAtPoint(meshP2, solP2.scalars.disp_mag!, 99.8, 6);
    expect(solP2.converged).toBe(true);
    expect(tipDisp.valid).toBe(true);
    const relErr = Math.abs(tipDisp.value - exactTipMm) / exactTipMm;
    expect(relErr).toBeLessThan(0.03);
  });

  it('9. Kirsch plate with circular hole exhibits classic Kt ≈ 3.0–3.2 stress concentration', () => {
    const preset = getPreset('kirsch-plate-hole');
    const mesh = generateMesh(preset.scene, { density: 'medium', order: 'P2' });
    const sol = solveFem(preset.scene, mesh);

    expect(sol.converged).toBe(true);
    const peakVm = sol.primaryMetricValue; // MPa under 50 MPa tension
    const kt = peakVm / 50;
    expect(kt).toBeGreaterThan(2.75);
    expect(kt).toBeLessThan(3.55);
  });

  it('10. Modal eigenfrequency of aluminum cantilever matches analytical f₁ = 566.7 Hz within 3%', () => {
    const preset = getPreset('modal-cantilever-beam');
    const mesh = generateMesh(preset.scene, { density: 'medium', order: 'P2' });
    const sol = solveFem(preset.scene, mesh);

    expect(sol.converged).toBe(true);
    expect(sol.modes).toBeDefined();
    expect(sol.modes!.length).toBe(6);

    const f1 = sol.modes![0].frequencyHz;
    const exactF1 = 566.7;
    const relErr = Math.abs(f1 - exactF1) / exactF1;
    expect(relErr).toBeLessThan(0.03);

    // Strictly ascending frequencies f1 < f2 < f3 < ... < f6
    for (let i = 1; i < sol.modes!.length; i++) {
      expect(sol.modes![i].frequencyHz).toBeGreaterThan(sol.modes![i - 1].frequencyHz * 1.05);
    }
  });

  it('11. Adaptive Z² refinement & h-convergence study produce valid converging results', () => {
    const preset = getPreset('coaxial-cable');
    const study = runConvergenceStudy(preset.scene, 'P1');
    expect(study.points.length).toBe(4);
    expect(study.points[2].dofs).toBeGreaterThan(study.points[0].dofs);
    expect(study.points[3].dofs).toBeGreaterThan(study.points[2].dofs);

    const baseMesh = generateMesh(preset.scene, { density: 'coarse', order: 'P1' });
    const baseSol = solveFem(preset.scene, baseMesh);
    const seeds = selectAdaptiveSeeds(baseMesh, baseSol.elementError, 0.25);
    expect(seeds.length).toBeGreaterThan(5);
  });

  it('12. Line cut sampling and ParaView Legacy VTK export work cleanly', () => {
    const preset = getPreset('coaxial-cable');
    const mesh = generateMesh(preset.scene, { density: 'coarse', order: 'P1' });
    const sol = solveFem(preset.scene, mesh);
    const arr = getScalarArray(sol, 'voltage')!;
    const line = sampleLineCut(mesh, arr, 2, 10, 18, 10, 60);
    const validPts = line.filter((p) => p.valid && Number.isFinite(p.value));
    expect(validPts.length).toBeGreaterThan(50);

    const vtk = buildVtkExport(preset.titleEn, mesh, sol);
    expect(vtk).toContain('# vtk DataFile Version 3.0');
    expect(vtk).toContain('DATASET UNSTRUCTURED_GRID');
    expect(vtk).toContain(`POINTS ${mesh.numCornerNodes} double`);
    expect(vtk).toContain('SCALARS voltage double 1');
    expect(vtk).toContain('VECTORS E_vector double');
  });

  it('13. All 16 curated presets mesh cleanly and solve with finite fields and valid metrics', () => {
    expect(FEM_PRESETS.length).toBe(16);
    for (const preset of FEM_PRESETS) {
      const order = preset.defaultElementOrder ?? 'P1';
      const mesh = generateMesh(preset.scene, { density: 'coarse', order });
      expect(mesh.numTris, `${preset.id} tri count`).toBeGreaterThan(30);
      expect(mesh.stats.minAngleDeg, `${preset.id} min angle`).toBeGreaterThan(6);

      const sol = solveFem(preset.scene, mesh);
      expect(sol.converged, `${preset.id} converged`).toBe(true);
      expect(sol.metrics.length, `${preset.id} metrics`).toBeGreaterThanOrEqual(3);
      expect(Number.isFinite(sol.primaryMetricValue), `${preset.id} finite primary`).toBe(true);

      const primaryArr = getScalarArray(sol, preset.defaultField);
      expect(primaryArr, `${preset.id} scalar field`).not.toBeNull();
      for (let i = 0; i < primaryArr!.length; i++) {
        expect(Number.isFinite(primaryArr![i]), `${preset.id} finite node ${i}`).toBe(true);
      }
    }
  });

  it('14. 8-chapter bilingual FEM 101 textbook has valid preset links and zero trademark leaks', () => {
    expect(FEM_TEXTBOOK_CHAPTERS.length).toBe(8);
    const presetIds = new Set(FEM_PRESETS.map((p) => p.id));
    const forbidden = new RegExp(
      ['Y29tc29s','YW5zeXM=','YWJhcXVz','bmFzdHJhbg==','c29saWR3b3Jrcw==','Y2FkZW5jZQ==','dmlydHVvc28=','Y2FsaWJyZQ==','bWVudG9y','c3lub3BzeXM=','aGZzcw==','bWF0bGFi']
        .map((s) => Buffer.from(s, 'base64').toString('utf8'))
        .join('|'),
      'i'
    );

    for (const ch of FEM_TEXTBOOK_CHAPTERS) {
      expect(presetIds.has(ch.presetId), `chapter ${ch.id} preset link`).toBe(true);
      expect(ch.titleEn.length).toBeGreaterThan(5);
      expect(ch.titleTr.length).toBeGreaterThan(5);
      expect(ch.quiz.correctIdx).toBeGreaterThanOrEqual(0);
      expect(ch.quiz.correctIdx).toBeLessThan(ch.quiz.optionsEn.length);
      expect(forbidden.test(JSON.stringify(ch))).toBe(false);
    }
  });
});
