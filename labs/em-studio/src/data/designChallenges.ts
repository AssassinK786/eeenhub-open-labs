/* ============================================================================
   EEENHUB EM Studio — Guided Interactive Design Challenges (Tutorials)
   "First Understand Why With a Live Example -> Then Design Your Own & Verify
    With Real Full-Wave Maxwell FDTD + VNA!"
   Covers 4 core EM domains:
     1. Antenna Design      (5.8 GHz Microstrip Patch Resonance)
     2. Waveguide Cutoff    (14 GHz Pass / 9 GHz Block Ku-Band Waveguide)
     3. Optics & Lens       (18 GHz Dielectric Lens Focal Concentration)
     4. PCB SI / EMC        (4.5 GHz Grounded Guard Shield Crosstalk Suppression)
   ============================================================================ */

import { EM_PRESETS } from './presets';
import { C0, Fdtd2DSolver } from '../engine/fdtd2d';
import { runVnaSweep2D } from '../engine/rfAnalytics';
import {
  EmPort,
  EmProbe,
  EmShape,
  NtffBox,
  SimDomain,
  SubstrateStackup,
} from '../types/em';

export interface DesignSceneBundle {
  title: string;
  domain: SimDomain;
  stackup: SubstrateStackup;
  shapes: EmShape[];
  ports: EmPort[];
  probes: EmProbe[];
  ntffBox: NtffBox;
  defaultField?: 'Ez' | 'E_mag' | 'Poynting';
}

export interface ChallengeCheckItem {
  labelEn: string;
  labelTr: string;
  actualText: string;
  targetText: string;
  passed: boolean;
}

export interface ChallengeEvalResult {
  passed: boolean;
  checks: ChallengeCheckItem[];
  summaryEn: string;
  summaryTr: string;
}

export interface DesignChallengeDef {
  id: 'antenna-58ghz' | 'waveguide-14ghz' | 'optics-lens-18ghz' | 'pcb-crosstalk-shield';
  domainTagEn: string;
  domainTagTr: string;
  shortTabEn: string;
  shortTabTr: string;
  titleEn: string;
  titleTr: string;
  whyTitleEn: string;
  whyTitleTr: string;
  whyBodyEn: string;
  whyBodyTr: string;
  formulaText: string;
  formulaNoteEn: string;
  formulaNoteTr: string;
  missionGoalEn: string;
  missionGoalTr: string;
  paramLabelEn: string;
  paramLabelTr: string;
  paramUnit: string;
  paramMin: number;
  paramMax: number;
  paramStep: number;
  startParam: number;
  solutionParam: number;
  hintEn: string;
  hintTr: string;
  buildExampleScene: () => DesignSceneBundle;
  buildChallengeScene: (paramVal: number) => DesignSceneBundle;
  evaluateChallenge: (paramVal: number) => ChallengeEvalResult;
}

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

function nearestFreqIdx(freqs: number[], targetGHz: number): number {
  let best = 0;
  let bestErr = Infinity;
  for (let i = 0; i < freqs.length; i++) {
    const err = Math.abs(freqs[i] - targetGHz);
    if (err < bestErr) {
      bestErr = err;
      best = i;
    }
  }
  return best;
}

export const DESIGN_CHALLENGES: DesignChallengeDef[] = [
  /* ==========================================================================
     1. ANTENNA DESIGN: 5.8 GHz DRONE / WI-FI PATCH ANTENNA
     ========================================================================== */
  {
    id: 'antenna-58ghz',
    domainTagEn: 'Antenna Design',
    domainTagTr: 'Anten Tasarımı',
    shortTabEn: 'Antenna',
    shortTabTr: 'Anten',
    titleEn: 'Design a 5.8 GHz Drone / Wi-Fi Patch Antenna',
    titleTr: '5.8 GHz Drone / Wi-Fi Patch Anteni Tasarla',
    whyTitleEn: 'Why is an antenna a specific length?',
    whyTitleTr: 'Bir anten neden tam belirli bir uzunluktadır?',
    whyBodyEn:
      'Think of a guitar string: a shorter string plays a higher pitch. A microstrip patch antenna works the exact same way — radio waves bounce back and forth along the copper patch and resonate when the patch length L equals half a guided wavelength (λg / 2). Higher frequency = shorter wavelength = smaller antenna!',
    whyBodyTr:
      'Gitar teli gibi düşünün: tel kısaldıkça ses incelir (frekans yükselir). Mikroşerit patch anten de aynen böyle çalışır — dalga bakır yamanın içinde gidip gelir ve yama uzunluğu L tam yarım dalga boyuna (λg / 2) eşit olduğunda rezonansa girip maksimum güç yayar. Yüksek frekans = küçük anten!',
    formulaText: 'L ≈ c₀ / (2 · f₀ · √εeff)',
    formulaNoteEn: 'At 2.45 GHz on FR-4, L ≈ 29 mm. At 5.8 GHz on RO4003C (εr = 3.55), L shrinks to ~18–19 mm.',
    formulaNoteTr: 'FR-4 üzerinde 2.45 GHz için L ≈ 29 mm iken, RO4003C (εr = 3.55) üzerinde 5.8 GHz için L ≈ 18–19 mm olur.',
    missionGoalEn:
      'Your starting patch (L = 27 mm) is too big and resonates down around 4.7 GHz. Tune Patch Length L until real FDTD resonates at 5.80 ± 0.25 GHz with S₁₁ ≤ −18 dB (>98% power delivered)!',
    missionGoalTr:
      'Başlangıçtaki anten (L = 27 mm) 5.8 GHz için çok büyük ve ~4.7 GHz\'de rezonansa giriyor. Gerçek FDTD rezonansını 5.80 ± 0.25 GHz\'e çekip S₁₁ ≤ −18 dB (%98+ güç aktarımı) elde edene kadar Yama Uzunluğu L\'yi küçültün!',
    paramLabelEn: 'Patch Length L',
    paramLabelTr: 'Yama Uzunluğu L',
    paramUnit: 'mm',
    paramMin: 12,
    paramMax: 28,
    paramStep: 0.5,
    startParam: 27.0,
    solutionParam: 18.5,
    hintEn:
      'Free-space λ₀ at 5.8 GHz is 51.7 mm. Inside RO4003C (√εeff ≈ 1.4–1.55 in 2D planar cavity), λg/2 sits right near L = 18.0 – 19.0 mm!',
    hintTr:
      '5.8 GHz\'de boş uzay dalga boyu λ₀ = 51.7 mm\'dir. RO4003C içinde yama uzunluğunu L = 18.0 – 19.0 mm civarına indirdiğinizde S₁₁ çukuru tam 5.80 GHz\'e oturur!',
    buildExampleScene: () => {
      const p = clone(EM_PRESETS.find((x) => x.id === 'patch-24ghz-fr4')!);
      return {
        title: 'Example: 2.45 GHz Patch Antenna (L ≈ 29 mm)',
        domain: p.domain,
        stackup: p.stackup,
        shapes: p.shapes,
        ports: p.ports,
        probes: p.probes,
        ntffBox: p.ntffBox,
        defaultField: 'Ez',
      };
    },
    buildChallengeScene: (L: number) => {
      const p = clone(EM_PRESETS.find((x) => x.id === 'patch-58ghz-rogers')!);
      p.domain.freqGHz = 5.8;
      p.domain.fMinGHz = 3.8;
      p.domain.fMaxGHz = 7.4;
      p.shapes = p.shapes.map((s) => (s.id === 'patch-58' ? { ...s, w: Number(L.toFixed(2)) } : s));
      return {
        title: `Design Lab: 5.8 GHz Patch (L = ${L.toFixed(1)} mm)`,
        domain: p.domain,
        stackup: p.stackup,
        shapes: p.shapes,
        ports: p.ports,
        probes: p.probes,
        ntffBox: p.ntffBox,
        defaultField: 'Ez',
      };
    },
    evaluateChallenge: (L: number) => {
      const sc = DESIGN_CHALLENGES[0].buildChallengeScene(L);
      const v = runVnaSweep2D(sc.domain, sc.stackup, sc.shapes, sc.ports, 55, 700);
      const idx = nearestFreqIdx(v.freqsGHz, 5.8);
      const s11At58 = v.s11Db[idx];
      const vswrAt58 = v.vswr[idx];
      const fRes = v.resonantFreqGHz ?? 0;
      const freqOk = Math.abs(fRes - 5.8) <= 0.25;
      const matchOk = s11At58 <= -18.0;
      const passed = freqOk && matchOk;
      const delivPct = Math.max(0, 100 - Math.pow(10, s11At58 / 10) * 100);
      return {
        passed,
        checks: [
          {
            labelEn: 'Resonant Frequency f₀',
            labelTr: 'Rezonans Frekansı f₀',
            actualText: `${fRes.toFixed(2)} GHz`,
            targetText: '5.55 – 6.05 GHz',
            passed: freqOk,
          },
          {
            labelEn: 'Return Loss S₁₁ @ 5.8 GHz',
            labelTr: 'Geri Yansıma S₁₁ (5.8 GHz)',
            actualText: `${s11At58.toFixed(1)} dB (VSWR ${vswrAt58.toFixed(2)})`,
            targetText: '≤ −18.0 dB',
            passed: matchOk,
          },
        ],
        summaryEn: passed
          ? `Bullseye! Real FDTD confirms resonance at ${fRes.toFixed(2)} GHz with ${delivPct.toFixed(1)}% power delivered (S₁₁ = ${s11At58.toFixed(1)} dB)!`
          : fRes < 5.55
          ? `Resonance (${fRes.toFixed(2)} GHz) is still too LOW — shrink Patch Length L to raise frequency!`
          : fRes > 6.05
          ? `Resonance (${fRes.toFixed(2)} GHz) is too HIGH — increase Patch Length L slightly!`
          : `Frequency is close (${fRes.toFixed(2)} GHz), fine-tune L to deepen S₁₁ below −18 dB.`,
        summaryTr: passed
          ? `Tam isabet! Gerçek FDTD, ${fRes.toFixed(2)} GHz\'de %${delivPct.toFixed(1)} güç aktarımı (S₁₁ = ${s11At58.toFixed(1)} dB) doğruladı!`
          : fRes < 5.55
          ? `Rezonans (${fRes.toFixed(2)} GHz) hâlâ çok DÜŞÜK — frekansı yükseltmek için Yama Uzunluğu L\'yi küçültün!`
          : fRes > 6.05
          ? `Rezonans (${fRes.toFixed(2)} GHz) çok YÜKSEK — frekansı düşürmek için L\'yi biraz artırın!`
          : `Frekans yakın (${fRes.toFixed(2)} GHz), S₁₁\'i −18 dB altına indirmek için L\'ye ince ayar yapın.`,
      };
    },
  },

  /* ==========================================================================
     2. WAVEGUIDE CUTOFF: 14 GHz KU-BAND HIGH-PASS WAVEGUIDE
     ========================================================================== */
  {
    id: 'waveguide-14ghz',
    domainTagEn: 'Waveguide Cutoff',
    domainTagTr: 'Dalga Kılavuzu',
    shortTabEn: 'Waveguide',
    shortTabTr: 'Kılavuz',
    titleEn: 'Design a 14 GHz Ku-Band Satellite Waveguide',
    titleTr: '14 GHz Ku-Band Uydu Dalga Kılavuzu Tasarla',
    whyTitleEn: 'Why does a hollow metal pipe block low frequencies?',
    whyTitleTr: 'İçi boş metal boru düşük frekansları neden geçirmez?',
    whyBodyEn:
      'An electromagnetic wave needs room to "fit" sideways inside a metal pipe — at least half a wavelength wide (a > λ₀ / 2). Below its cutoff frequency fc = c₀ / (2a), the wave cannot propagate and dies out exponentially inside the pipe like trying to push a wide couch through a narrow doorway!',
    whyBodyTr:
      'Elektromanyetik dalganın metal borunun içine sığabilmesi için borunun genişliği en az yarım dalga boyu (a > λ₀ / 2) olmalıdır. Kesim frekansı fc = c₀ / (2a) altındaki dalgalar dar kapıdan geçemeyen büyük bir koltuk gibi boruda ilerleyemez ve anında söner!',
    formulaText: 'fc = c₀ / (2 · a)   [150 GHz·mm / a]',
    formulaNoteEn: 'Standard WR-90 (a = 22.86 mm) has fc = 6.56 GHz. Narrower a raises fc.',
    formulaNoteTr: 'Standart WR-90 (a = 22.86 mm) için fc = 6.56 GHz\'dir. Genişlik a küçüldükçe kesim frekansı fc yükselir.',
    missionGoalEn:
      'Your starting WR-90 pipe (a = 22.86 mm) lets 9 GHz interference leak straight through! Narrow the metal wall gap a so 14 GHz passes cleanly (S₂₁ ≥ −3 dB) while 9 GHz is blocked (S₂₁ ≤ −15 dB)!',
    missionGoalTr:
      'Başlangıçtaki WR-90 borusu (a = 22.86 mm) çok geniş olduğu için 9 GHz paraziti olduğu gibi geçiriyor! Metal duvar aralığı a\'yı öyle daraltın ki 14 GHz geçsin (S₂₁ ≥ −3 dB) ama 9 GHz engellensin (S₂₁ ≤ −15 dB)!',
    paramLabelEn: 'Waveguide Inner Width a',
    paramLabelTr: 'Kılavuz İç Genişliği a',
    paramUnit: 'mm',
    paramMin: 8.0,
    paramMax: 24.0,
    paramStep: 0.5,
    startParam: 22.86,
    solutionParam: 13.0,
    hintEn:
      'We need 9 GHz < fc < 14 GHz. Using a = 150 / fc gives 10.7 mm < a < 16.6 mm — aim right for the middle around a = 12.5 – 14.0 mm (fc ≈ 11–12 GHz)!',
    hintTr:
      '9 GHz < fc < 14 GHz olmalı. a = 150 / fc formülüne göre 10.7 mm < a < 16.6 mm aralığındadır — tam orta nokta olan a = 12.5 – 14.0 mm (fc ≈ 11–12 GHz) harika çalışır!',
    buildExampleScene: () => {
      const p = clone(EM_PRESETS.find((x) => x.id === 'wr90-waveguide-cutoff')!);
      return {
        title: 'Example: WR-90 Waveguide (a = 22.86 mm, fc = 6.56 GHz)',
        domain: p.domain,
        stackup: p.stackup,
        shapes: p.shapes,
        ports: p.ports,
        probes: p.probes,
        ntffBox: p.ntffBox,
        defaultField: 'Ez',
      };
    },
    buildChallengeScene: (aMm: number) => {
      const p = clone(EM_PRESETS.find((x) => x.id === 'wr90-waveguide-cutoff')!);
      p.domain.freqGHz = 14.0;
      p.domain.fMinGHz = 6.0;
      p.domain.fMaxGHz = 18.0;
      p.domain.nx = 180;
      p.domain.ny = 90;
      const cy = p.domain.heightMm * 0.5;
      const topBotY = Number((cy - aMm * 0.5).toFixed(2));
      const botTopY = Number((cy + aMm * 0.5).toFixed(2));
      p.shapes = p.shapes.map((s) =>
        s.id === 'wg-top'
          ? { ...s, y: 0, h: Math.max(2, topBotY) }
          : s.id === 'wg-bot'
          ? { ...s, y: botTopY, h: Math.max(2, p.domain.heightMm - botTopY) }
          : s
      );
      p.ports = p.ports.map((pt) => ({
        ...pt,
        y1: Number((topBotY + 0.5).toFixed(2)),
        y2: Number((botTopY - 0.5).toFixed(2)),
      }));
      const fcGHz = (C0 * 1e-6) / (2 * aMm);
      return {
        title: `Design Lab: Ku-Band WG (a = ${aMm.toFixed(1)} mm, fc = ${fcGHz.toFixed(1)} GHz)`,
        domain: p.domain,
        stackup: p.stackup,
        shapes: p.shapes,
        ports: p.ports,
        probes: p.probes,
        ntffBox: p.ntffBox,
        defaultField: 'Ez',
      };
    },
    evaluateChallenge: (aMm: number) => {
      const sc = DESIGN_CHALLENGES[1].buildChallengeScene(aMm);
      const v = runVnaSweep2D(sc.domain, sc.stackup, sc.shapes, sc.ports, 51, 700);
      const i9 = nearestFreqIdx(v.freqsGHz, 9.0);
      const i14 = nearestFreqIdx(v.freqsGHz, 14.0);
      const s21_9 = v.s21Db[i9];
      const s21_14 = v.s21Db[i14];
      const block9Ok = s21_9 <= -15.0;
      const pass14Ok = s21_14 >= -3.0;
      const passed = block9Ok && pass14Ok;
      const fcGHz = 150 / Math.max(1, aMm);
      return {
        passed,
        checks: [
          {
            labelEn: 'Pass 14 GHz Signal (S₂₁)',
            labelTr: '14 GHz Sinyal Geçişi (S₂₁)',
            actualText: `${s21_14.toFixed(1)} dB`,
            targetText: '≥ −3.0 dB',
            passed: pass14Ok,
          },
          {
            labelEn: 'Block 9 GHz Interference (S₂₁)',
            labelTr: '9 GHz Parazit Engelleme (S₂₁)',
            actualText: `${s21_9.toFixed(1)} dB (fc ≈ ${fcGHz.toFixed(1)} GHz)`,
            targetText: '≤ −15.0 dB',
            passed: block9Ok,
          },
        ],
        summaryEn: passed
          ? `Spot on! With a = ${aMm.toFixed(1)} mm (fc = ${fcGHz.toFixed(1)} GHz), 14 GHz sails through (${s21_14.toFixed(1)} dB) while 9 GHz is crushed (${s21_9.toFixed(1)} dB)!`
          : !block9Ok
          ? `Pipe is still too WIDE (fc = ${fcGHz.toFixed(1)} GHz < 9 GHz) — 9 GHz leaks through! Narrow width a.`
          : `Pipe is TOO NARROW (fc = ${fcGHz.toFixed(1)} GHz > 14 GHz) — you blocked 14 GHz too! Widen width a slightly.`,
        summaryTr: passed
          ? `Mükemmel! a = ${aMm.toFixed(1)} mm (fc = ${fcGHz.toFixed(1)} GHz) ile 14 GHz kayıpsız geçiyor (${s21_14.toFixed(1)} dB) ve 9 GHz tamamen kesiliyor (${s21_9.toFixed(1)} dB)!`
          : !block9Ok
          ? `Kılavuz hâlâ çok GENİŞ (fc = ${fcGHz.toFixed(1)} GHz) — 9 GHz sızıyor! Genişlik a\'yı küçültün.`
          : `Kılavuz fazla DAR (fc = ${fcGHz.toFixed(1)} GHz) — 14 GHz\'i de kestiniz! Genişlik a\'yı biraz artırın.`,
      };
    },
  },

  /* ==========================================================================
     3. OPTICS & LENS: 18 GHz DIELECTRIC LENS FOCUSING (SNELL'S LAW)
     ========================================================================== */
  {
    id: 'optics-lens-18ghz',
    domainTagEn: 'Optics & Focusing',
    domainTagTr: 'Optik & Mercek',
    shortTabEn: 'Optics',
    shortTabTr: 'Optik',
    titleEn: 'Focus an 18 GHz Wave With a Dielectric Lens',
    titleTr: 'Dielektrik Mercekle 18 GHz Dalgasını Odakla',
    whyTitleEn: 'How does glass or plastic bend an electromagnetic wave?',
    whyTitleTr: 'Cam veya plastik bir mercek EM dalgasını nasıl odaklar?',
    whyBodyEn:
      'Inside a dielectric (εr > 1), light and radio waves slow down by a factor of n = √εr. Because a convex lens is thick in the middle and thin at the edges, the center of the wave gets delayed more than the edges — bending the flat wavefront into a curved bowl that converges onto a bright focal spot!',
    whyBodyTr:
      'Dielektrik bir malzemenin (εr > 1) içinde EM dalgası n = √εr oranında yavaşlar. Dışbükey mercek ortada kalın, kenarlarda ince olduğu için dalganın orta kısmı daha çok gecikir; düz dalga cephesi bükülüp bir çanak gibi odak noktasında toplanır!',
    formulaText: 'v = c₀ / √εr  ,   n = √εr  ,   f ≈ R / (n − 1)',
    formulaNoteEn: 'If εr is too low (1.0), the wave does not bend. If εr is too high (5.0+), focus moves in front of the sensor!',
    formulaNoteTr: 'εr çok düşükse (1.0) dalga bükülmez. εr çok yüksekse (5.0+) odak sensörün önüne kayar ve odak bozulur!',
    missionGoalEn:
      'Right now the lens is air (εr = 1.0) — the wave passes straight through unfocused. Tune dielectric constant εr so real FDTD concentrates energy onto the Focal Probe (Focus/Off-Axis ≥ 8.0× AND |E_focus| ≥ 0.92)!',
    missionGoalTr:
      'Şu an mercek hava (εr = 1.0) — dalga bükülmeden geçiyor. Gerçek FDTD odak noktasındaki enerjiyi yoğunlaştırana kadar (Odak/Kenar ≥ 8.0× VE |E_odak| ≥ 0.92) merceğin εr değerini ayarlayın!',
    paramLabelEn: 'Lens Dielectric Constant εr',
    paramLabelTr: 'Mercek Dielektrik Sabiti εr',
    paramUnit: '',
    paramMin: 1.0,
    paramMax: 5.5,
    paramStep: 0.25,
    startParam: 1.0,
    solutionParam: 3.5,
    hintEn:
      'Try glass/ceramic-range permittivities around εr = 2.5 – 4.0 (n ≈ 1.6 – 2.0) — watch the Focal Ratio jump past 20× near εr = 3.5!',
    hintTr:
      'Cam/seramik aralığı olan εr = 2.5 – 4.0 (n ≈ 1.6 – 2.0) değerlerini deneyin — εr = 3.5 civarında odak oranının 25× üzerine fırladığını göreceksiniz!',
    buildExampleScene: () => {
      const p = clone(EM_PRESETS.find((x) => x.id === 'dielectric-lens')!);
      return {
        title: 'Example: 18 GHz Convex Dielectric Lens (εr = 2.25)',
        domain: p.domain,
        stackup: p.stackup,
        shapes: p.shapes,
        ports: p.ports,
        probes: p.probes,
        ntffBox: p.ntffBox,
        defaultField: 'E_mag',
      };
    },
    buildChallengeScene: (epsR: number) => {
      const p = clone(EM_PRESETS.find((x) => x.id === 'dielectric-lens')!);
      p.shapes = p.shapes.map((s) =>
        s.id === 'lens-glass'
          ? {
              ...s,
              customEpsR: Number(epsR.toFixed(2)),
              name: `Tunable Lens (εr = ${epsR.toFixed(2)}, n = ${Math.sqrt(epsR).toFixed(2)})`,
            }
          : s
      );
      return {
        title: `Design Lab: 18 GHz Lens (εr = ${epsR.toFixed(2)}, n = ${Math.sqrt(epsR).toFixed(2)})`,
        domain: p.domain,
        stackup: p.stackup,
        shapes: p.shapes,
        ports: p.ports,
        probes: p.probes,
        ntffBox: p.ntffBox,
        defaultField: 'E_mag',
      };
    },
    evaluateChallenge: (epsR: number) => {
      const sc = DESIGN_CHALLENGES[2].buildChallengeScene(epsR);
      const fastDom = { ...sc.domain, nx: 150, ny: 110 };
      const s = new Fdtd2DSolver(fastDom, sc.stackup, sc.shapes, sc.ports, sc.probes);
      s.step(380, true);
      const fHist = s.probeCoords[0]?.history.slice(-80) ?? [0];
      const oHist = s.probeCoords[1]?.history.slice(-80) ?? [1];
      const focusPeak = Math.max(...fHist.map(Math.abs));
      const offPeak = Math.max(...oHist.map(Math.abs));
      const ratio = focusPeak / (offPeak + 1e-6);
      const ratioOk = ratio >= 8.0;
      const peakOk = focusPeak >= 0.92;
      const passed = ratioOk && peakOk;
      return {
        passed,
        checks: [
          {
            labelEn: 'Focus / Off-Axis Contrast',
            labelTr: 'Odak / Kenar Kontrast Oranı',
            actualText: `${ratio.toFixed(1)}×`,
            targetText: '≥ 8.0×',
            passed: ratioOk,
          },
          {
            labelEn: 'Focal Field Amplitude |E|',
            labelTr: 'Odak Alan Şiddeti |E|',
            actualText: `${focusPeak.toFixed(2)} V/m`,
            targetText: '≥ 0.92 V/m',
            passed: peakOk,
          },
        ],
        summaryEn: passed
          ? `Razor-sharp focus! At εr = ${epsR.toFixed(2)} (n = ${Math.sqrt(epsR).toFixed(2)}), real FDTD concentrates ${ratio.toFixed(1)}× stronger field onto the focal sensor!`
          : epsR < 2.0
          ? `Refraction is too weak (εr = ${epsR.toFixed(2)}) — increase εr to slow the center wave and bend it onto the probe!`
          : `Slightly off optimal focal length — fine-tune εr near 2.5 – 4.0 to land the focal spot squarely on the probe.`,
        summaryTr: passed
          ? `Jilet gibi odak! εr = ${epsR.toFixed(2)} (n = ${Math.sqrt(epsR).toFixed(2)}) ile gerçek FDTD, odak sensöründe ${ratio.toFixed(1)}× daha güçlü alan topladı!`
          : epsR < 2.0
          ? `Kırılma çok zayıf (εr = ${epsR.toFixed(2)}) — dalgayı odak noktasına bükmek için εr değerini artırın!`
          : `Odak noktası sensörden hafif kayık — tam üstüne getirmek için εr değerini 2.5 – 4.0 aralığında ince ayarlayın.`,
      };
    },
  },

  /* ==========================================================================
     4. PCB EMC / CROSSTALK SHIELDING: GUARD TRACE VIA-FENCE
     ========================================================================== */
  {
    id: 'pcb-crosstalk-shield',
    domainTagEn: 'PCB SI / EMC',
    domainTagTr: 'PCB EMC & Crosstalk',
    shortTabEn: 'PCB EMC',
    shortTabTr: 'PCB EMC',
    titleEn: 'Shield a Sensitive PCB Sensor Trace Below −18 dB',
    titleTr: 'Hassas PCB Sensör Hattını −18 dB Altına Ekranla',
    whyTitleEn: 'How does a grounded Guard Trace stop PCB crosstalk?',
    whyTitleTr: 'Topraklı Guard Trace (Ekran İzi) PCB parazitini nasıl keser?',
    whyBodyEn:
      'When a fast clock trace runs beside a quiet analog sensor trace, electric and magnetic fringe fields jump across the gap (crosstalk). Placing a grounded copper guard strip stitched to GND between them acts like a conductive fence: stray fields terminate on the grounded fence instead of hitting the victim trace!',
    whyBodyTr:
      'Hızlı bir clock hattı hassas bir sensör hattının yanından geçerken elektrik ve manyetik alanlar boşluktan atlayıp parazit (crosstalk) üretir. Araya GND\'ye bağlı bir koruma izi (Guard Trace) koyduğunuzda sızan alanlar komşu hatta ulaşmadan bu duvarda toprağa akar!',
    formulaText: 'Isolation (dB) = −20·log₁₀(|S₂₁|)   (−20 dB = %1 güç sızıntısı)',
    formulaNoteEn: 'A short guard leaves open gaps where fields diffract around; full coverage along the parallel run kills coupling.',
    formulaNoteTr: 'Kısa bir ekranın etrafından dalgalar sızmaya devam eder; paralel bölgenin tamamını örten GND ekran kuplajı keser.',
    missionGoalEn:
      'Without a guard trace, −6.7 dB (>21%) of clock energy jumps onto the neighbor trace! Grow the Grounded Guard Shield length between the two traces until real FDTD pushes crosstalk S₂₁(4.5 GHz) ≤ −18.0 dB (<1.6% leakage)!',
    missionGoalTr:
      'Koruma yokken clock enerjisinin %21\'i (−6.7 dB) komşu sensör hattına sıçrıyor! Gerçek FDTD kuplajı S₂₁(4.5 GHz) ≤ −18.0 dB (< %1.6 sızıntı) altına düşene kadar Topraklı Guard Ekran uzunluğunu büyütün!',
    paramLabelEn: 'Guard Shield Length',
    paramLabelTr: 'Topraklı Ekran Uzunluğu',
    paramUnit: 'mm',
    paramMin: 0,
    paramMax: 76,
    paramStep: 4,
    startParam: 0,
    solutionParam: 68,
    hintEn:
      'The parallel coupled run is ~64 mm long. Extending the grounded guard shield past ~48–68 mm covers the entire coupling window and drops S₂₁ below −20 dB!',
    hintTr:
      'Paralel hat bölgesi ~64 mm uzunluğunda. Topraklı ekranı 48–68 mm bandına uzattığınızda tüm kuplaj penceresi kapanır ve S₂₁ −20 dB\'nin altına iner!',
    buildExampleScene: () => {
      const p = clone(EM_PRESETS.find((x) => x.id === 'si-emc-crosstalk')!);
      p.shapes = p.shapes.map((s) => (s.id === 'xt-guard' ? { ...s, visible: true } : s));
      return {
        title: 'Example: Shielded PCB Traces (Guard Trace ON)',
        domain: p.domain,
        stackup: p.stackup,
        shapes: p.shapes,
        ports: p.ports,
        probes: p.probes,
        ntffBox: p.ntffBox,
        defaultField: 'Ez',
      };
    },
    buildChallengeScene: (guardLenMm: number) => {
      const p = clone(EM_PRESETS.find((x) => x.id === 'si-emc-crosstalk')!);
      const len = Math.max(0, Math.min(76, guardLenMm));
      p.shapes = p.shapes.map((s) =>
        s.id === 'xt-guard'
          ? {
              ...s,
              visible: len > 0.5,
              x: Number((70 - len * 0.5).toFixed(2)),
              w: Math.max(2, Number(len.toFixed(2))),
            }
          : s
      );
      return {
        title: `Design Lab: PCB Guard Shield (L = ${len.toFixed(0)} mm)`,
        domain: p.domain,
        stackup: p.stackup,
        shapes: p.shapes,
        ports: p.ports,
        probes: p.probes,
        ntffBox: p.ntffBox,
        defaultField: 'Ez',
      };
    },
    evaluateChallenge: (guardLenMm: number) => {
      const sc = DESIGN_CHALLENGES[3].buildChallengeScene(guardLenMm);
      const v = runVnaSweep2D(sc.domain, sc.stackup, sc.shapes, sc.ports, 41, 600);
      const idx = nearestFreqIdx(v.freqsGHz, 4.5);
      const s21 = v.s21Db[idx];
      const leakPct = Math.pow(10, s21 / 10) * 100;
      const passed = s21 <= -18.0;
      return {
        passed,
        checks: [
          {
            labelEn: 'Crosstalk S₂₁ @ 4.5 GHz',
            labelTr: 'Komşu Hat Paraziti S₂₁ (4.5 GHz)',
            actualText: `${s21.toFixed(1)} dB (${leakPct.toFixed(2)}% leak)`,
            targetText: '≤ −18.0 dB (<1.6%)',
            passed,
          },
        ],
        summaryEn: passed
          ? `Quiet & clean! The ${guardLenMm.toFixed(0)} mm grounded guard shield cut crosstalk down to ${s21.toFixed(1)} dB (${leakPct.toFixed(2)}% power leak)!`
          : `Crosstalk is still ${s21.toFixed(1)} dB (${leakPct.toFixed(1)}% leak) — extend the Guard Shield so it covers the full parallel trace region!`,
        summaryTr: passed
          ? `Tertemiz! ${guardLenMm.toFixed(0)} mm topraklı ekran paraziti ${s21.toFixed(1)} dB seviyesine (%${leakPct.toFixed(2)} sızıntı) düşürdü!`
          : `Parazit hâlâ ${s21.toFixed(1)} dB (%${leakPct.toFixed(1)} sızıntı) — paralel bölgenin tamamını kapatacak şekilde ekran uzunluğunu artırın!`,
      };
    },
  },
];
