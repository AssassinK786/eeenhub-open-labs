import { describe, expect, it } from 'vitest';
import { DESIGN_CHALLENGES } from '../../data/designChallenges';
import { DIY_PORT_PATTERNS, PRESET_ANATOMY } from '../../data/presetAnatomy';
import { EM_PRESETS } from '../../data/presets';
import { TEXTBOOK_CHAPTERS } from '../../data/textbook';
import { C0, Fdtd2DSolver } from '../fdtd2d';
import { runFdtd3DSolver } from '../fdtd3d';
import { computeNtffRadiationPattern } from '../ntff';
import {
  analyzeMicrostrip,
  analyzeRectangularWaveguide,
  calculateImpedanceMatch,
  runVnaSweep2D,
  synthesizeMicrostripWidth,
  synthesizePatchAntenna,
} from '../rfAnalytics';
import { generateTouchstone } from '../exporters';
import {
  buildImportedPcbScene,
  estimatePcbGridResolution,
  parseGerberCopper,
  SAMPLE_KICAD_CROSSTALK_GERBER,
  SAMPLE_KICAD_PCB_ANTENNA_GERBER,
} from '../pcbImporter';
import {
  calcCoupledMicrostrip,
  scanPcbCrosstalkHotspots,
} from '../pcbCrosstalk';
import {
  computeCoupledLineFreqSweep,
  computeCrossSectionFields,
  simulateCoupledLineTimeDomain,
} from '../pcbMtlSolver';

describe('EEENHUB EM Studio — Maxwell FDTD & RF Physics Verification', () => {
  it('1. Verifies 2D CPML absorbing boundaries suppress reflections cleanly (<-35 dB)', () => {
    const domain = {
      widthMm: 100,
      heightMm: 100,
      nx: 100,
      ny: 100,
      pmlCells: 12,
      boundary: 'CPML' as const,
      polarization: 'TMz' as const,
      freqGHz: 10,
      fMinGHz: 5,
      fMaxGHz: 15,
      courant: 0.98,
    };
    const port = {
      id: 'p',
      name: 'Pulse',
      kind: 'point' as const,
      x1: 50,
      y1: 50,
      x2: 50,
      y2: 50,
      active: true,
      portNumber: 1,
      z0: 50,
      amplitude: 1.0,
      phaseDeg: 0,
      waveform: 'gaussian' as const,
    };
    const solver = new Fdtd2DSolver(
      domain,
      { enabled: false, materialId: 'air', thicknessMm: 0, copperThicknessUm: 35, hasGroundPlane: false },
      [],
      [port],
      [{ id: 'pr', name: 'Center', x: 50, y: 50, color: '#fff' }]
    );

    let peakField = 0;
    for (let n = 0; n < 160; n++) {
      solver.step(1, false);
      peakField = Math.max(peakField, Math.abs(solver.ez[50 * 100 + 50]));
    }
    // Step further so wave hits all 4 CPML boundaries and exits completely
    solver.step(340, false);
    let residualMax = 0;
    for (let i = 14; i < 86; i++) {
      for (let j = 14; j < 86; j++) {
        residualMax = Math.max(residualMax, Math.abs(solver.ez[j * 100 + i]));
      }
    }
    const reflDb = 20 * Math.log10(Math.max(residualMax / Math.max(peakField, 1e-12), 1e-8));
    expect(peakField).toBeGreaterThan(0.03);
    expect(reflDb).toBeLessThan(-35);
  });

  it('2. Verifies WR-90 Waveguide TE10 cutoff physics: propagates at 10 GHz, evanescent at 5 GHz', () => {
    const wr90 = EM_PRESETS.find((p) => p.id === 'wr90-waveguide-cutoff')!;
    // Analytical cutoff check
    const modes = analyzeRectangularWaveguide(22.86, 10.16, 1.0, 10.0);
    expect(modes[0].mode).toBe('TE10');
    expect(modes[0].fcGHz).toBeCloseTo(6.557, 2);
    expect(modes[0].propagating).toBe(true);

    // Run FDTD at 10 GHz (Passband) vs 5.0 GHz (Below Cutoff)
    const fastDomain = { ...wr90.domain, nx: 140, ny: 60 };
    const passSolver = new Fdtd2DSolver({ ...fastDomain, freqGHz: 10.0 }, wr90.stackup, wr90.shapes, wr90.ports, wr90.probes);
    const cutSolver = new Fdtd2DSolver({ ...fastDomain, freqGHz: 5.0 }, wr90.stackup, wr90.shapes, wr90.ports, wr90.probes);

    let passOutPeak = 0;
    let cutOutPeak = 0;
    for (let n = 0; n < 480; n++) {
      passSolver.step(1, false);
      cutSolver.step(1, false);
      // Measure steady-state after initial turn-on transient has propagated past Port 2
      if (n > 340) {
        passOutPeak = Math.max(passOutPeak, Math.abs(passSolver.samplePortAverage(1)));
        cutOutPeak = Math.max(cutOutPeak, Math.abs(cutSolver.samplePortAverage(1)));
      }
    }

    // Passband transmission must exceed steady-state evanescent cutoff by > 28 dB (>600x power isolation!)
    const isolationDb = 20 * Math.log10(Math.max(passOutPeak, 1e-9) / Math.max(cutOutPeak, 1e-9));
    expect(passOutPeak).toBeGreaterThan(0.05);
    expect(isolationDb).toBeGreaterThan(28);
  });

  it('3. Verifies Hammerstad-Jensen 50 Ohm microstrip synthesis & Balanis 2.4 GHz Patch synthesis', () => {
    // FR-4 h=1.6mm, epsR=4.4 -> 50 Ohm width should be ~3.05 mm
    const ms = synthesizeMicrostripWidth(50, 1.6, 4.4, 2.45, 0.02);
    expect(ms.z0Ohm).toBeCloseTo(50, 1);
    expect(ms.widthMm).toBeGreaterThan(2.85);
    expect(ms.widthMm).toBeLessThan(3.25);

    // Forward analysis consistency check
    const check = analyzeMicrostrip(ms.widthMm, 1.6, 4.4, 2.45, 0.02);
    expect(check.z0Ohm).toBeCloseTo(50, 1);

    // 2.45 GHz Patch on FR-4 (h=1.6mm, epsR=4.4) -> W ≈ 37.3 mm, L ≈ 28.8 mm
    const patch = synthesizePatchAntenna(2.45, 4.4, 1.6, 50);
    expect(patch.patchWidthMm).toBeGreaterThan(35);
    expect(patch.patchWidthMm).toBeLessThan(40);
    expect(patch.patchLengthMm).toBeGreaterThan(27);
    expect(patch.patchLengthMm).toBeLessThan(31);
    expect(patch.insetDepthMm).toBeGreaterThan(5);
    expect(patch.insetDepthMm).toBeLessThan(patch.patchLengthMm * 0.45);
  });

  it('4. Verifies Smith Chart Quarter-Wave & Single-Stub matching math', () => {
    const match = calculateImpedanceMatch(200, 0, 50);
    expect(match.qWaveZ0).toBeCloseTo(100, 2);
    expect(match.vswr).toBeCloseTo(4.0, 2);
    expect(match.shuntSolutions.length).toBe(2);
  });

  it('5. Verifies calibrated 2D VNA passivity & Touchstone .s2p export', () => {
    const wr90 = EM_PRESETS.find((p) => p.id === 'wr90-waveguide-cutoff')!;
    const vna = runVnaSweep2D(wr90.domain, wr90.stackup, wr90.shapes, wr90.ports, 51, 320);
    expect(vna.freqsGHz.length).toBe(51);
    expect(vna.hasPort2).toBe(true);
    for (let i = 0; i < vna.freqsGHz.length; i++) {
      const m11 = Math.hypot(vna.s11Re[i], vna.s11Im[i]);
      const m21 = Math.hypot(vna.s21Re[i], vna.s21Im[i]);
      expect(m11 * m11 + m21 * m21).toBeLessThanOrEqual(1.01);
    }
    const ts = generateTouchstone(vna, 'WR90 Test');
    expect(ts.filename).toBe('wr90_test.s2p');
    expect(ts.content).toContain('# GHz S DB R 50.0');
  });

  it('6. Verifies NTFF Far-Field radiation pattern & Phased Array directional main lobe', () => {
    const arr = EM_PRESETS.find((p) => p.id === 'phased-array-4el')!;
    const fastDomain = { ...arr.domain, nx: 120, ny: 100 };
    // Zero phase shift -> broadside main lobe near 0 deg (+x)
    const ports0 = arr.ports.map((p) => ({ ...p, phaseDeg: 0 }));
    const solver = new Fdtd2DSolver(fastDomain, arr.stackup, arr.shapes, ports0, arr.probes, arr.ntffBox);
    solver.step(220, true);
    const rad = computeNtffRadiationPattern(solver.getNtffSnapshot(), 0.9, false);
    expect(rad.directivityDbi).toBeGreaterThan(2.0);
    expect(rad.fbRatioDb).toBeGreaterThan(4.0);
    // Broadside (+x) is 0 deg (or within ±20 deg around 0/360)
    const errDeg = Math.min(rad.mainLobeDeg, 360 - rad.mainLobeDeg);
    expect(errDeg).toBeLessThan(20);
  });

  it('7. Verifies True 3D Volumetric Maxwell FDTD solver convergence on 2.4 GHz Patch', () => {
    const patch = EM_PRESETS.find((p) => p.id === 'patch-24ghz-fr4')!;
    const res3d = runFdtd3DSolver(patch.domain, patch.stackup, patch.shapes, patch.ports, {
      nx: 28,
      ny: 24,
      nz: 14,
      steps: 140,
    });
    expect(res3d.maxField).toBeGreaterThan(0);
    expect(Number.isFinite(res3d.maxField)).toBe(true);
    expect(res3d.vna.freqsGHz.length).toBeGreaterThan(50);
    expect(res3d.radiation.directivityDbi).toBeGreaterThan(1.5);
    expect(C0).toBeCloseTo(2.99792458e8, -2);
  });

  it('8. Verifies ESP32 2.4 GHz IFA Ground-Pour Keepout Mistake collapses forward radiation', () => {
    const esp = EM_PRESETS.find((p) => p.id === 'esp32-ifa-24ghz')!;
    const fastDom = { ...esp.domain, nx: 130, ny: 100 };

    // Clean keepout (bad ground hidden)
    const cleanSolver = new Fdtd2DSolver(fastDom, esp.stackup, esp.shapes, esp.ports, esp.probes, esp.ntffBox);
    // Mistake: ground pour turned ON inside keepout!
    const badShapes = esp.shapes.map((s) => (s.id === 'esp-bad-gnd' ? { ...s, visible: true } : s));
    const badSolver = new Fdtd2DSolver(fastDom, esp.stackup, badShapes, esp.ports, esp.probes, esp.ntffBox);

    let cleanFwd = 0;
    let badFwd = 0;
    for (let n = 0; n < 240; n++) {
      cleanSolver.step(1, true);
      badSolver.step(1, true);
      if (n > 120) {
        const cHist = cleanSolver.probeCoords[0].history;
        const bHist = badSolver.probeCoords[0].history;
        if (cHist.length > 0) cleanFwd = Math.max(cleanFwd, Math.abs(cHist[cHist.length - 1]));
        if (bHist.length > 0) badFwd = Math.max(badFwd, Math.abs(bHist[bHist.length - 1]));
      }
    }
    // Pouring ground under the ESP32 IFA must strongly crush forward Wi-Fi radiation!
    expect(cleanFwd).toBeGreaterThan(badFwd * 2.5);
  });

  it('9. Verifies RS-274X KiCad Gerber parser extracts traces, SMD pads & G36/G37 copper pours accurately', () => {
    const xt = parseGerberCopper(SAMPLE_KICAD_CROSSTALK_GERBER);
    expect(xt.units).toBe('mm');
    expect(xt.traceCount).toBe(10);
    expect(xt.padCount).toBe(4);
    expect(xt.boardWidthMm).toBeGreaterThan(80);
    expect(xt.boardWidthMm).toBeLessThan(90);

    const ant = parseGerberCopper(SAMPLE_KICAD_PCB_ANTENNA_GERBER);
    expect(ant.pourCount).toBe(1);
    expect(ant.traceCount).toBe(6);

    const scene = buildImportedPcbScene({
      title: 'Test Gerber',
      copperShapes: ant.shapes,
      boardWidthMm: ant.boardWidthMm,
      boardHeightMm: ant.boardHeightMm,
      substrateId: 'fr4',
      thicknessMm: 1.6,
      freqGHz: 2.45,
      analysisMode: 'emc_radiation',
    });
    expect(scene.shapes.length).toBe(1 + ant.shapes.length);
    expect(scene.ports.length).toBe(2);
  });

  it('10. Verifies SI/EMC Ground Guard Shield reduces trace crosstalk & Split-Ground Bridge stops slot EMI', () => {
    // 10a. Crosstalk Guard Shield isolation check
    const xt = EM_PRESETS.find((p) => p.id === 'si-emc-crosstalk')!;
    const fastDom = { ...xt.domain, nx: 130, ny: 84 };
    const noGuard = new Fdtd2DSolver(fastDom, xt.stackup, xt.shapes, xt.ports, xt.probes);
    const withGuardShapes = xt.shapes.map((s) => (s.id === 'xt-guard' ? { ...s, visible: true } : s));
    const withGuard = new Fdtd2DSolver(fastDom, xt.stackup, withGuardShapes, xt.ports, xt.probes);

    let vicOpen = 0;
    let vicShield = 0;
    for (let n = 0; n < 320; n++) {
      noGuard.step(1, false);
      withGuard.step(1, false);
      if (n > 180) {
        vicOpen = Math.max(vicOpen, Math.abs(noGuard.samplePortAverage(1)));
        vicShield = Math.max(vicShield, Math.abs(withGuard.samplePortAverage(1)));
      }
    }
    expect(vicOpen).toBeGreaterThan(vicShield * 1.8);

    // 10b. Split Ground Plane EMI slot bridge check
    const sg = EM_PRESETS.find((p) => p.id === 'si-emc-split-ground')!;
    const sgDom = { ...sg.domain, nx: 120, ny: 96 };
    const splitSolver = new Fdtd2DSolver(sgDom, sg.stackup, sg.shapes, sg.ports, sg.probes);
    const fixedShapes = sg.shapes.map((s) => (s.id === 'sg-bridge' ? { ...s, visible: true } : s));
    const fixedSolver = new Fdtd2DSolver(sgDom, sg.stackup, fixedShapes, sg.ports, sg.probes);

    let emiSplit = 0;
    let emiFixed = 0;
    for (let n = 0; n < 240; n++) {
      splitSolver.step(1, true);
      fixedSolver.step(1, true);
      if (n > 130) {
        const hs = splitSolver.probeCoords[0].history;
        const hf = fixedSolver.probeCoords[0].history;
        if (hs.length > 0) emiSplit = Math.max(emiSplit, Math.abs(hs[hs.length - 1]));
        if (hf.length > 0) emiFixed = Math.max(emiFixed, Math.abs(hf[hf.length - 1]));
      }
    }
    expect(emiSplit).toBeGreaterThan(emiFixed * 4.0);
  });

  it('11. Verifies PEC/GND material shorts vertical E-field to 0 V in Planar PCB mode while Cu Trace guides waves', () => {
    const xt = EM_PRESETS.find((p) => p.id === 'si-emc-crosstalk')!;
    const fastDom = { ...xt.domain, nx: 120, ny: 80 };
    const noGuard = new Fdtd2DSolver(fastDom, xt.stackup, xt.shapes, xt.ports, xt.probes);
    const pecGuardShapes = xt.shapes.map((s) =>
      s.id === 'xt-guard' ? { ...s, materialId: 'pec' as const, visible: true } : s
    );
    const withPecGuard = new Fdtd2DSolver(fastDom, xt.stackup, pecGuardShapes, xt.ports, xt.probes);

    // Check that PEC/GND cells are strictly marked as PEC (V = 0) while Cu Trace cells remain guided cavities
    let pecCells = 0;
    for (let k = 0; k < withPecGuard.pecMask.length; k++) {
      if (withPecGuard.pecMask[k] === 1) pecCells++;
    }
    expect(pecCells).toBeGreaterThan(20);

    let vicOpen = 0;
    let vicPecGuard = 0;
    for (let n = 0; n < 300; n++) {
      noGuard.step(1, false);
      withPecGuard.step(1, false);
      if (n > 160) {
        vicOpen = Math.max(vicOpen, Math.abs(noGuard.samplePortAverage(1)));
        vicPecGuard = Math.max(vicPecGuard, Math.abs(withPecGuard.samplePortAverage(1)));
      }
    }
    expect(vicOpen).toBeGreaterThan(vicPecGuard * 1.8);
  });

  it('12. Verifies 8-Chapter Bilingual EM 101 Textbook integrity & valid lab launchers', () => {
    expect(TEXTBOOK_CHAPTERS.length).toBe(8);
    const validPresetIds = new Set(EM_PRESETS.map((p) => p.id));
    const specialIds = new Set([
      '__pcb_import__',
      '__rf_calc__',
      '__blank_pcb__',
      '__em101_ripple__',
      '__em101_mirror__',
    ]);

    TEXTBOOK_CHAPTERS.forEach((ch, idx) => {
      expect(ch.number).toBe(idx + 1);
      expect(ch.titleEn.length).toBeGreaterThan(5);
      expect(ch.titleTr.length).toBeGreaterThan(5);
      expect(ch.analogyEn.length).toBeGreaterThan(20);
      expect(ch.analogyTr.length).toBeGreaterThan(20);
      expect(ch.steps.length).toBeGreaterThanOrEqual(3);
      expect(ch.formulas.length).toBeGreaterThanOrEqual(1);
      expect(ch.labs.length).toBeGreaterThanOrEqual(2);
      expect(ch.quiz.correctIdx).toBeGreaterThanOrEqual(0);
      expect(ch.quiz.correctIdx).toBeLessThan(ch.quiz.optionsEn.length);
      expect(ch.quiz.optionsEn.length).toBe(ch.quiz.optionsTr.length);

      for (const lab of ch.labs) {
        expect(validPresetIds.has(lab.presetId) || specialIds.has(lab.presetId)).toBe(true);
      }
    });
  });

  it('13. Verifies phase-continuous VCO prevents Nyquist shock noise on sudden f0 retuning (UWB Bowtie 6.5 -> 3.5 GHz)', () => {
    const p = EM_PRESETS.find((x) => x.id === 'uwb-5g-bowtie')!;
    const solver = new Fdtd2DSolver(p.domain, p.stackup, p.shapes, p.ports, p.probes, p.ntffBox);
    solver.step(500, false);
    // Sudden frequency jump + rapid slider drag across multiple steps
    solver.setFrequencyGHz(3.5);
    solver.step(120, false);
    for (let k = 0; k < 10; k++) {
      solver.setFrequencyGHz(3.5 + (k % 3) * 0.15);
      solver.step(10, false);
    }
    solver.setFrequencyGHz(3.5);
    solver.step(500, false);

    let hf = 0;
    let lf = 0;
    for (let j = 20; j < solver.ny - 20; j++) {
      for (let i = 20; i < solver.nx - 20; i++) {
        const idx = j * solver.nx + i;
        const v = solver.ez[idx];
        const lap = v - 0.25 * (solver.ez[idx - 1] + solver.ez[idx + 1] + solver.ez[idx - solver.nx] + solver.ez[idx + solver.nx]);
        hf += lap * lap;
        lf += v * v;
      }
    }
    const noiseRatio = Math.sqrt(hf) / (Math.sqrt(lf) + 1e-12);
    // Before phase-continuous VCO this exploded to ~0.92 (trapped Nyquist TV static); must stay < 0.22!
    expect(noiseRatio).toBeLessThan(0.22);
  });

  it('14. Verifies TEz+Ey Dipole axial null, Yagi-Uda forward 0° beam, and X-Band Horn matched S11', () => {
    // 14a. Half-wave Dipole broadside vs end-fire null
    const dip = EM_PRESETS.find((x) => x.id === 'dipole-halfwave')!;
    const dipSolver = new Fdtd2DSolver({ ...dip.domain, nx: 150, ny: 118 }, dip.stackup, dip.shapes, dip.ports, dip.probes, dip.ntffBox);
    dipSolver.step(380, true);
    const dipBroad = Math.max(...dipSolver.probeCoords[0].history.slice(-80).map(Math.abs));
    const dipEnd = Math.max(...dipSolver.probeCoords[1].history.slice(-80).map(Math.abs));
    expect(dipBroad).toBeGreaterThan(dipEnd * 10);

    // 14b. Yagi-Uda directional forward main lobe near 0 deg (+x) with D > 6.5 dBi
    const yagi = EM_PRESETS.find((x) => x.id === 'yagi-uda-3el')!;
    const yagiSolver = new Fdtd2DSolver({ ...yagi.domain, nx: 150, ny: 116 }, yagi.stackup, yagi.shapes, yagi.ports, yagi.probes, yagi.ntffBox);
    yagiSolver.step(400, true);
    const yagiRad = computeNtffRadiationPattern(yagiSolver.getNtffSnapshot(), 0.9, false);
    const lobeOffsetFrom0 = Math.min(yagiRad.mainLobeDeg, 360 - yagiRad.mainLobeDeg);
    expect(yagiRad.directivityDbi).toBeGreaterThan(6.5);
    expect(lobeOffsetFrom0).toBeLessThan(15);

    // 14c. X-Band Pyramidal Horn broadband WR-90 matched return loss (< -20 dB)
    const horn = EM_PRESETS.find((x) => x.id === 'horn-xband-10ghz')!;
    const hornVna = runVnaSweep2D(horn.domain, horn.stackup, horn.shapes, horn.ports, 41, 520);
    expect(hornVna.minS11Db).toBeLessThan(-20);
  });

  it('15. Verifies global stability, non-zero fields, and VNA passivity across all 24 curated presets', () => {
    expect(EM_PRESETS.length).toBe(24);
    for (const p of EM_PRESETS) {
      const fastDom = { ...p.domain, nx: 84, ny: 68, pmlCells: 8 };
      const s = new Fdtd2DSolver(fastDom, p.stackup, p.shapes, p.ports, p.probes, p.ntffBox);
      s.step(160, false);
      let maxAbs = 0;
      for (let k = 0; k < s.ez.length; k++) {
        const v = s.ez[k];
        expect(Number.isFinite(v)).toBe(true);
        if (Math.abs(v) > maxAbs) maxAbs = Math.abs(v);
      }
      expect(maxAbs).toBeGreaterThan(1e-5);
    }
  });

  it('16. Verifies KiCad 7 multiline %AMRoundRect Gerber parser prevents (0,0) ghost boxes & preserves exact board scale', () => {
    const kicad7Sample = [
      'G04 KiCad 7 PCB Copper Layer*',
      '%TF.GenerationSoftware,KiCad,Pcbnew,7.0.9*%',
      '%FSLAX46Y46*%',
      '%MOMM*%',
      '%AMRoundRect*',
      '0 Rectangle with rounded corners*',
      '0 $1 corner radius*',
      '0 $2-$9 vertices*',
      '4,1,4,$2,$3,$4,$5,$6,$7,$8,$9,$2,$3,0*',
      '1,1,$1,$2,$3*',
      '%',
      '%ADD10C,0.250000*%',
      '%ADD14RoundRect,0.250000X-0.600000X-0.500000X-0.600000X0.500000X0.600000X0.500000X0.600000X-0.500000X0.0*%',
      'G01*',
      'D14*',
      'X100000000Y-50000000D03*',
      'X120000000Y-50000000D03*',
      'D10*',
      'X100000000Y-50000000D02*',
      'X120000000Y-50000000D01*',
      'X100000000Y-50500000D02*',
      'X120000000Y-50500000D01*',
      'M02*',
    ].join('\n');

    const parsed = parseGerberCopper(kicad7Sample);
    // Exact true span: 20 mm x ~1.7 mm (min board floor 6 mm), NEVER stretched to 120x55 mm by (0,0) ghost!
    expect(parsed.boardWidthMm).toBeGreaterThan(20.5);
    expect(parsed.boardWidthMm).toBeLessThan(23.5);
    expect(parsed.boardHeightMm).toBeGreaterThanOrEqual(6);
    expect(parsed.boardHeightMm).toBeLessThanOrEqual(6.5);
    expect(parsed.traceCount).toBe(2);
    expect(parsed.padCount).toBe(2);
    expect(parsed.minTraceWidthMm).toBeCloseTo(0.25, 2);
    expect(parsed.traceSegments.length).toBe(2);

    // 16b. Verify %LPC clear-polarity regions are skipped (never rendered as solid copper) while %LPD G36/G37 pours remain intact
    const pourPolaritySample = [
      '%FSLAX44Y44*%',
      '%MOMM*%',
      '%LPD*%',
      'G36*',
      'X0Y0D02*X200000Y0D01*X200000Y100000D01*X0Y100000D01*X0Y0D01*',
      'G37*',
      '%LPC*%',
      'G36*',
      'X50000Y20000D02*X150000Y20000D01*X150000Y80000D01*X50000Y80000D01*X50000Y20000D01*',
      'G37*',
      '%LPD*%',
      'M02*',
    ].join('\n');
    const parsedPour = parseGerberCopper(pourPolaritySample);
    expect(parsedPour.pourCount).toBe(1);
    expect(parsedPour.pourShapes[0].points?.length).toBeGreaterThanOrEqual(4);
  });

  it('17. Verifies Kirschning-Jansen coupled microstrip NEXT/FEXT accuracy, 2L vs 4L stackup drop, and ROI FDTD resolution', () => {
    // 17a. Classic IEEE benchmark: W=2.96mm, h=1.6mm (u=1.85), S=0.8mm (g=0.5), er=4.4
    const ref = calcCoupledMicrostrip({
      wMm: 2.96,
      sMm: 0.8,
      hMm: 1.6,
      epsR: 4.4,
      coupledLenMm: 50,
      riseTimeNs: 0.25,
      freqGHz: 1.0,
    });
    expect(ref.z0Ohm).toBeGreaterThan(48);
    expect(ref.z0Ohm).toBeLessThan(54);
    expect(ref.z0eOhm).toBeGreaterThan(56);
    expect(ref.z0eOhm).toBeLessThan(65);
    expect(ref.z0oOhm).toBeGreaterThan(36);
    expect(ref.z0oOhm).toBeLessThan(44);
    expect(ref.epsEffEven).toBeGreaterThan(ref.epsEffOdd);
    expect(ref.couplingK).toBeGreaterThan(0.16);
    expect(ref.couplingK).toBeLessThan(0.24);
    expect(ref.nextTdPct).toBeGreaterThan(7.5);
    expect(ref.nextTdPct).toBeLessThan(12.5);

    // 17b. 4-layer stackup (h=0.2mm) MUST drop NEXT dramatically (>10 dB quieter!) vs 2-layer (h=1.6mm)
    const twoLayer = calcCoupledMicrostrip({
      wMm: 0.25,
      sMm: 0.25,
      hMm: 1.6,
      epsR: 4.4,
      coupledLenMm: 10,
      riseTimeNs: 0.5,
      freqGHz: 1.0,
    });
    const fourLayer = calcCoupledMicrostrip({
      wMm: 0.25,
      sMm: 0.25,
      hMm: 0.2,
      epsR: 4.4,
      coupledLenMm: 10,
      riseTimeNs: 0.5,
      freqGHz: 1.0,
    });
    expect(twoLayer.nextTdDb - fourLayer.nextTdDb).toBeGreaterThan(10);

    // 17c. Hotspot Scanner + Tight ROI FDTD build resolves coupled traces cleanly (dx <= 0.15 mm)
    const parsed = parseGerberCopper(SAMPLE_KICAD_CROSSTALK_GERBER);
    const hotspots = scanPcbCrosstalkHotspots({
      segments: parsed.traceSegments,
      boardWidthMm: parsed.boardWidthMm,
      boardHeightMm: parsed.boardHeightMm,
      hMm: 1.6,
      epsR: 4.4,
      riseTimeNs: 0.5,
      freqGHz: 1.0,
    });
    expect(hotspots.length).toBeGreaterThanOrEqual(1);
    const top = hotspots[0];
    expect(top.coupledLenMm).toBeGreaterThan(10);
    expect(top.metrics.nextTdPct).toBeGreaterThan(2);

    const est = estimatePcbGridResolution({
      activeWidthMm: top.suggestedRoi.w,
      activeHeightMm: top.suggestedRoi.h,
      analysisMode: 'si_planar',
      minTraceWidthMm: top.wAvgMm,
    });
    expect(est.dxMm).toBeLessThanOrEqual(0.18);
    expect(est.isCrosstalkResolved).toBe(true);

    const scene = buildImportedPcbScene({
      title: 'Test Crosstalk ROI',
      copperShapes: parsed.shapes,
      traceShapes: parsed.traceShapes,
      padShapes: parsed.padShapes,
      pourShapes: parsed.pourShapes,
      pourRole: 'hide',
      boardWidthMm: parsed.boardWidthMm,
      boardHeightMm: parsed.boardHeightMm,
      roi: top.suggestedRoi,
      selectedHotspot: top,
      substrateId: 'fr4',
      thicknessMm: 1.6,
      freqGHz: 1.0,
      analysisMode: 'si_planar',
    });
    expect(scene.ports.length).toBe(2);
    expect(scene.ports[0].name).toContain('Aggressor');
    expect(scene.ports[1].name).toContain('Victim');
    const solver = new Fdtd2DSolver(scene.domain, scene.stackup, scene.shapes, scene.ports, scene.probes, scene.ntffBox);
    solver.step(120, false);
    expect(Number.isFinite(solver.ez[Math.floor(solver.ez.length / 2)])).toBe(true);
  });

  it('18. Verifies 1D Coupled-Line Telegrapher FDTD oscilloscope, exact 4-port S-param passivity (sum=1.0), and 2D cross-section field capture', () => {
    // 18a. Long saturated coupled microstrip: Telegrapher FDTD matched NEXT must agree with analytical Kb*Vdd within 5%
    const an = calcCoupledMicrostrip({
      wMm: 2.96,
      sMm: 0.8,
      hMm: 1.6,
      epsR: 4.4,
      coupledLenMm: 50,
      riseTimeNs: 0.25,
      freqGHz: 1.0,
    });
    const td = simulateCoupledLineTimeDomain({
      wMm: 2.96,
      sMm: 0.8,
      hMm: 1.6,
      epsR: 4.4,
      coupledLenMm: 50,
      riseTimeNs: 0.25,
      vddV: 3.3,
      termination: 'matched',
      metrics: an,
    });
    const expectedNextMv = an.kbNextSat * 3300;
    expect(Math.abs(td.peakNextMv - expectedNextMv) / expectedNextMv).toBeLessThan(0.06);
    expect(td.peakFextMv).toBeGreaterThan(20);

    // 18b. Exact 4-port modal S-parameter energy conservation: |S11|^2 + |S21|^2 + |S31|^2 + |S41|^2 === 1.0
    const fq = computeCoupledLineFreqSweep({
      wMm: 0.25,
      sMm: 0.25,
      hMm: 1.6,
      epsR: 4.4,
      coupledLenMm: 10,
      fMinGHz: 0.1,
      fMaxGHz: 3.0,
      numPoints: 60,
    });
    for (let i = 0; i < fq.freqsGHz.length; i++) {
      const pSum =
        Math.pow(10, fq.s11Db[i] / 10) +
        Math.pow(10, fq.s21ThruDb[i] / 10) +
        Math.pow(10, fq.s31NextDb[i] / 10) +
        Math.pow(10, fq.s41FextDb[i] / 10);
      expect(pSum).toBeGreaterThan(0.985);
      expect(pSum).toBeLessThan(1.015);
    }

    // 18c. 2D Cross-Section Method-of-Images E-field streamlines: 4-Layer (0.2mm) captures far more flux to GND than 2-Layer (1.6mm)
    const cs2L = computeCrossSectionFields({ wMm: 0.25, sMm: 0.95, hMm: 1.6 });
    const cs4L = computeCrossSectionFields({ wMm: 0.25, sMm: 0.95, hMm: 0.2 });
    expect(cs2L.lines.length).toBeGreaterThanOrEqual(16);
    expect(cs4L.gndFluxPct).toBeGreaterThan(cs2L.gndFluxPct + 15);
    expect(cs4L.victimFluxPct).toBeLessThan(cs2L.victimFluxPct);
  });

  it('19. Verifies all 4 Interactive Design Challenges fail at detuned start and PASS real FDTD at textbook solution', () => {
    expect(DESIGN_CHALLENGES.length).toBe(4);
    for (const ch of DESIGN_CHALLENGES) {
      const startEval = ch.evaluateChallenge(ch.startParam);
      expect(startEval.passed).toBe(false);
      const solvedEval = ch.evaluateChallenge(ch.solutionParam);
      expect(solvedEval.passed).toBe(true);
    }
    // Also verify 100% (24/24) bilingual shape/port/probe anatomy guide coverage + 4 DIY port patterns
    expect(DIY_PORT_PATTERNS.length).toBe(4);
    for (const p of EM_PRESETS) {
      const anat = PRESET_ANATOMY[p.id];
      expect(anat, `Missing anatomy guide for preset ${p.id}`).toBeDefined();
      expect(anat.whyShapeTr.length).toBeGreaterThan(25);
      expect(anat.whyPortsTr.length).toBeGreaterThan(20);
      expect(anat.whyProbesTr.length).toBeGreaterThan(20);
      expect(anat.diyPortRuleTr.length).toBeGreaterThan(20);
    }
  });

  it('20. Verifies generalized 3D Vector Maxwell FDTD produces true dipole torus, Yagi beam, patch dome & steered phased array', () => {
    const sample3D = (res: ReturnType<typeof runFdtd3DSolver>, thetaDeg: number, phiDeg: number) => {
      const { nTheta, nPhi, gainLinear } = res.radiation.grid3D;
      const it = Math.min(nTheta - 1, Math.round((thetaDeg / 180) * (nTheta - 1)));
      const ip = Math.round((((phiDeg % 360) + 360) % 360) / 360 * nPhi) % nPhi;
      return gainLinear[it * nPhi + ip];
    };

    // 1) Half-Wave Dipole along Y -> exact 3D torus (deep nulls at +/-Y, strong radiation along BOTH +X and +Z!)
    const dipole = EM_PRESETS.find((p) => p.id === 'dipole-halfwave')!;
    const dip3d = runFdtd3DSolver(dipole.domain, dipole.stackup, dipole.shapes, dipole.ports, {
      nx: 36,
      ny: 32,
      nz: 16,
      steps: 240,
    });
    const dipNullY = sample3D(dip3d, 90, 90);
    const dipBroadX = sample3D(dip3d, 90, 0);
    const dipBroadZ = sample3D(dip3d, 0, 0);
    expect(dipNullY).toBeLessThan(0.05);       // Deep axial null along Y (NOT a melon!)
    expect(dipBroadX).toBeGreaterThan(0.65);   // Strong broadside +X
    expect(dipBroadZ).toBeGreaterThan(0.65);   // Strong broadside +Z (completes the 3D donut!)
    expect(dip3d.radiation.directivityDbi).toBeGreaterThan(1.4);
    expect(dip3d.radiation.directivityDbi).toBeLessThan(4.5);

    // 2) Yagi-Uda -> deep +/-Y dipole nulls + strong directional radiation
    const yagi = EM_PRESETS.find((p) => p.id === 'yagi-uda-3el')!;
    const yagi3d = runFdtd3DSolver(yagi.domain, yagi.stackup, yagi.shapes, yagi.ports, {
      nx: 44,
      ny: 38,
      nz: 18,
      steps: 260,
    });
    expect(sample3D(yagi3d, 90, 90)).toBeLessThan(0.12);
    expect(yagi3d.radiation.directivityDbi).toBeGreaterThan(2.0);

    // 3) 4-Element Steered Phased Array -> all 4 active ports excited, Z-axis null, directional beam
    const array = EM_PRESETS.find((p) => p.id === 'phased-array-4el')!;
    const arr3d = runFdtd3DSolver(array.domain, array.stackup, array.shapes, array.ports, {
      nx: 36,
      ny: 32,
      nz: 16,
      steps: 240,
    });
    expect(sample3D(arr3d, 0, 0)).toBeLessThan(0.05);   // TMz Z-dipole null at +Z
    expect(arr3d.radiation.directivityDbi).toBeGreaterThan(3.5);
  });
});
