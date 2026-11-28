/* ============================================================================
   EEENHUB EM Studio — 15 Curated University-Grade EM, RF & Photonics Presets
   Every preset uses genuine SI/mm dimensions from Maxwell's equations,
   plus an embedded bilingual Interactive Lab Guide & Concept Quiz!
   ============================================================================ */

import { EmPreset, EmShape, Point2D } from '../types/em';

function makePlanoConvexLens(
  cx: number,
  cy: number,
  heightMm: number,
  thicknessMm: number,
  segments = 18
): Point2D[] {
  const pts: Point2D[] = [];
  const halfH = heightMm / 2;
  // Flat back on left, smooth curved convex surface on right
  pts.push({ x: cx - thicknessMm * 0.4, y: cy - halfH });
  for (let i = 0; i <= segments; i++) {
    const t = -1 + (2 * i) / segments; // -1..+1
    const y = cy + t * halfH;
    const bulge = Math.sqrt(Math.max(0, 1 - t * t));
    const x = cx - thicknessMm * 0.4 + thicknessMm * (0.18 + 0.82 * bulge);
    pts.push({ x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) });
  }
  pts.push({ x: cx - thicknessMm * 0.4, y: cy + halfH });
  return pts;
}

function makePhotonicCrystalRods(): EmShape[] {
  const rods: EmShape[] = [];
  const a = 7.5; // lattice constant (mm) -> photonic bandgap near 15 GHz for Si rods r=0.2*a
  const r = 1.6;
  const cols = 13;
  const rows = 11;
  const startX = 24;
  const startY = 14;
  let id = 1;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      // Carve a sharp 90-degree line-defect waveguide: horizontal along row=5 (col<=6), then UP along col=6 (row<=5)
      const isHorizontalChannel = row === 5 && col <= 6;
      const isVerticalChannel = col === 6 && row <= 5;
      if (isHorizontalChannel || isVerticalChannel) continue;
      rods.push({
        id: `pc-rod-${id++}`,
        name: `Si Rod (${col},${row})`,
        type: 'circle',
        materialId: 'silicon',
        cx: Number((startX + col * a).toFixed(2)),
        cy: Number((startY + row * a).toFixed(2)),
        r,
      });
    }
  }
  return rods;
}

export const EM_PRESETS: EmPreset[] = [
  /* ------------------------------------------------------------------------
     1. ESP32 2.4 GHz PCB INVERTED-F ANTENNA (IFA) + GROUND KEEPOUT LAB
     ------------------------------------------------------------------------ */
  {
    id: 'esp32-ifa-24ghz',
    category: 'iot',
    title: 'ESP32 2.4 GHz PCB Inverted-F Antenna (IFA)',
    titleTr: 'ESP32 2.4 GHz PCB Inverted-F Anten (Keepout Deneyi)',
    badge: 'ESP32 · Wi-Fi / BLE PCB',
    summary: 'Real-world ESP32-WROOM style 2.4 GHz PCB Inverted-F antenna on FR-4. Toggle a beginner ground-pour mistake under the antenna and watch radiation collapse!',
    summaryTr: 'Gerçek ESP32-WROOM tarzı FR-4 üzerinde 2.4 GHz PCB Inverted-F anteni. Anten altına yanlışlıkla ground döküp ışımanın nasıl öldüğünü canlı izleyin!',
    learningGoal: 'Understand why ESP32/BLE modules require a copper-free keepout zone and how the IFA shorting stub matches 50 Ω.',
    learningGoalTr: 'ESP32/BLE modüllerinde anten altında neden bakır boşluk (keepout) bırakıldığını ve kısa devre bacağının 50 Ω uyumunu kavrayın.',
    domain: {
      widthMm: 180,
      heightMm: 140,
      nx: 225,
      ny: 175,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TEz',
      freqGHz: 2.45,
      fMinGHz: 1.7,
      fMaxGHz: 3.3,
      courant: 0.98,
    },
    stackup: {
      enabled: false,
      materialId: 'fr4',
      thicknessMm: 1.6,
      copperThicknessUm: 35,
      hasGroundPlane: false,
    },
    shapes: [
      // Full ESP32 FR-4 PCB carrier (left main board + right antenna keepout overhang)
      { id: 'esp-fr4', name: 'ESP32 FR-4 PCB (1.6 mm)', type: 'rect', materialId: 'fr4', x: 34, y: 42, w: 66, h: 56 },
      // Main Board Ground Plane & RF Shield Can (left side only, stops at x=80 -> keepout x=80..100!)
      { id: 'esp-gnd', name: 'PCB Ground Plane & Shield', type: 'rect', materialId: 'copper', x: 36, y: 44, w: 44, h: 52 },
      // Iconic Inverted-F Antenna (IFA) geometry inside the keepout zone (x=80..98)
      { id: 'esp-short', name: 'IFA Shorting Stub (to GND)', type: 'rect', materialId: 'copper', x: 80, y: 50, w: 12, h: 2.4 },
      { id: 'esp-feed', name: 'IFA 50 Ω Feed Stub', type: 'rect', materialId: 'copper', x: 82.5, y: 57, w: 9.5, h: 2.4 },
      { id: 'esp-arm', name: 'IFA Radiating Arm (λg/4 ≈ 32mm)', type: 'rect', materialId: 'copper', x: 92, y: 50, w: 2.6, h: 35 },
      { id: 'esp-tip', name: 'IFA Capacitive End-Hook', type: 'rect', materialId: 'copper', x: 84, y: 82.6, w: 10.6, h: 2.4 },
      // Toggleable Beginner Mistake: Copper ground pour accidentally left under the keepout zone!
      {
        id: 'esp-bad-gnd',
        name: '⚠ MISTAKE: Ground Pour in Keepout!',
        type: 'rect',
        materialId: 'pec',
        x: 80.5,
        y: 44,
        w: 19,
        h: 52,
        visible: false,
      },
      // Toggleable Hand / Finger proximity near ESP32 antenna
      {
        id: 'esp-hand',
        name: 'Human Finger / Hand (εr=42, σ=1.2)',
        type: 'circle',
        materialId: 'water',
        cx: 120,
        cy: 70,
        r: 14,
        visible: false,
      },
    ],
    ports: [
      { id: 'p1', name: 'ESP32 RF Pin (50 Ω Feed)', kind: 'line', x1: 81.2, y1: 56.8, x2: 81.2, y2: 59.6, active: true, portNumber: 1, z0: 50, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform', feedField: 'Ex' },
    ],
    probes: [
      { id: 'pr-front', name: 'Wi-Fi Forward (+x)', x: 148, y: 70, color: '#22c55e' },
      { id: 'pr-side', name: 'Side Lobe (+y)', x: 90, y: 118, color: '#38bdf8' },
    ],
    ntffBox: { enabled: true, x: 24, y: 26, w: 108, h: 88 },
    defaultField: 'Ez',
    defaultColormap: 'rdbu',
    labGuide: {
      formulas: [
        { label: 'Quarter-Wave Arm', expr: 'L_IFA ≈ λ₀ / (4 √ε_eff) ≈ 24–31 mm @ 2.45 GHz' },
        { label: 'Keepout Clearance', expr: 'NO copper ground under IFA (min 15 mm clearance!)' },
      ],
      theoryEn:
        'An ESP32 PCB Inverted-F Antenna (IFA) is a bent quarter-wave monopole above the board ground edge. The extra shorting arm adds shunt inductance to cancel capacitive reactance and bring input impedance straight to 50 Ω. Its #1 PCB layout rule: NEVER pour ground copper under the antenna keepout zone!',
      theoryTr:
        'ESP32 PCB Inverted-F Anteni (IFA), devre kartının toprak kenarından çıkan bükülmüş bir çeyrek dalga antendir. Kısa devre bacağı 50 Ω empedans uyumu sağlar. 1 numaralı PCB kuralı: Antenin altındaki keepout bölgesine ASLA bakır ground pour dökmeyin!',
      experiments: [
        {
          titleEn: '1. ⚠️ Beginner Mistake: Pour Ground Under Antenna!',
          titleTr: '1. ⚠️ Yeni Başlayan Hatası: Anten Altına Ground Dök!',
          descEn: 'Accidentally fill the keepout zone with copper ground pour — watch radiation collapse and energy bounce straight back!',
          descTr: 'Keepout bölgesini yanlışlıkla bakır ground ile doldurun — ışımanın nasıl anında öldüğünü ve enerjinin geri döndüğünü görün!',
          action: { label: 'Pour Bad Ground!', labelTr: 'Hatalı Ground Dök!', actionType: 'setShapeVisible', shapeId: 'esp-bad-gnd', visible: true },
        },
        {
          titleEn: '2. ✓ Fix PCB: Clear Ground Keepout Zone',
          titleTr: '2. ✓ PCB’yi Düzelt: Keepout Bölgesini Temizle',
          descEn: 'Remove the copper pour under the IFA so 2.45 GHz Wi-Fi / BLE waves radiate freely again.',
          descTr: 'IFA altındaki bakır dolguyu kaldırıp 2.45 GHz Wi-Fi / BLE dalgalarının yeniden güçlü yayılmasını izleyin.',
          action: { label: 'Restore Clean Keepout', labelTr: 'Keepout’u Temizle', actionType: 'setShapeVisible', shapeId: 'esp-bad-gnd', visible: false },
        },
        {
          titleEn: '3. Touch Test: Bring Human Finger Near ESP32',
          titleTr: '3. El Yaklaştırma Testi (Doku Soğurması / SAR)',
          descEn: 'Place a bio-tissue finger (εr = 42, σ = 1.2 S/m) 15 mm from the antenna and watch body absorption warp the beam!',
          descTr: 'Antenin 15 mm yakınına insan parmağı fantomu (εr = 42, σ = 1.2 S/m) koyup vücut soğurmasının dalgayı nasıl bozduğunu görün!',
          action: { label: 'Add Finger Near Antenna', labelTr: 'Parmak Yaklaştır', actionType: 'setShapeVisible', shapeId: 'esp-hand', visible: true },
        },
        {
          titleEn: '4. Remove Finger & Measure VNA S₁₁',
          titleTr: '4. Parmağı Çek & VNA S₁₁ Ölç',
          descEn: 'Clear the finger phantom and inspect the clean 2.45 GHz return loss on the VNA.',
          descTr: 'Parmak fantomunu kaldırıp temiz 2.45 GHz VNA dönüş kaybını inceleyin.',
          action: { label: 'Remove Finger', labelTr: 'Parmağı Kaldır', actionType: 'setShapeVisible', shapeId: 'esp-hand', visible: false },
        },
      ],
      quiz: {
        question: 'Why does Espressif’s ESP32 hardware design guide strictly forbid placing a ground plane directly underneath the PCB IFA antenna?',
        questionTr: 'ESP32 donanım tasarım kılavuzu PCB IFA antenin hemen altına neden kesinlikle ground plane koyulmasını yasaklar?',
        options: [
          'It makes the PCB heavier',
          'Image currents in the nearby ground cancel radiation & short-circuit the antenna impedance',
          'It increases Wi-Fi range by 2×',
          'Solder mask does not stick to ground',
        ],
        optionsTr: [
          'PCB’yi ağırlaştırdığı için',
          'Çok yakındaki toprak düzlemindeki zıt yönlü ayna akımları ışımayı sönümler ve empedansı bozar',
          'Wi-Fi menzilini 2 kat artırdığı için',
          'Lehim maskesi tutmadığı için',
        ],
        correctIdx: 1,
        explanation: 'A parallel conductor only ~1.6 mm below an IFA carries opposite-phase image currents that cancel far-field radiation and collapse radiation resistance.',
        explanationTr: 'IFA’nın yalnızca 1.6 mm altındaki toprak bakırı ters fazlı ayna akımı oluşturarak uzak alan ışımasını söndürür ve anten direncini öldürür.',
      },
    },
  },

  /* ------------------------------------------------------------------------
     2. LoRa 868 MHz COMPACT PCB MEANDER ANTENNA + HAND/CASE DETUNING LAB
     ------------------------------------------------------------------------ */
  {
    id: 'lora-868mhz-meander',
    category: 'iot',
    title: 'LoRa 868 MHz PCB Meander Antenna (IoT)',
    titleTr: 'LoRa 868 MHz Kompakt PCB Meander Anten (IoT)',
    badge: '868 MHz · Long-Range IoT',
    summary: 'Folded quarter-wave LoRa 868 MHz PCB meander antenna (λ₀ = 345 mm compressed onto a small IoT board) with live enclosure & hand detuning experiments!',
    summaryTr: 'Küçük bir IoT kartına sığdırılmış katlamalı 868 MHz LoRa meander PCB anteni (λ₀ = 345 mm) — plastik kutu ve el yaklaştırma (detuning) testiyle!',
    learningGoal: 'See how meandering shrinks an 86 mm λ/4 wire onto a tiny PCB and how enclosures/hands detune sub-GHz antennas.',
    learningGoalTr: '86 mm’lik λ/4 telin meander katlamayla küçük bir PCB’ye nasıl sığdırıldığını ve kutu/el etkisinin frekansı nasıl kaydırdığını görün.',
    domain: {
      widthMm: 460,
      heightMm: 360,
      nx: 230,
      ny: 180,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TEz',
      freqGHz: 0.868, // Europe/Turkey ISM LoRa band: lambda0 = 345.4 mm!
      fMinGHz: 0.60,
      fMaxGHz: 1.25,
      courant: 0.98,
    },
    stackup: {
      enabled: false,
      materialId: 'fr4',
      thicknessMm: 1.6,
      copperThicknessUm: 35,
      hasGroundPlane: false,
    },
    shapes: [
      // IoT Node FR-4 Board
      { id: 'lora-fr4', name: 'LoRa Node FR-4 PCB', type: 'rect', materialId: 'fr4', x: 110, y: 120, w: 145, h: 120 },
      // MCU + SX1262 Radio Ground Plane (left portion)
      { id: 'lora-gnd', name: 'MCU / SX1262 Ground Plane', type: 'rect', materialId: 'copper', x: 114, y: 126, w: 72, h: 108 },
      // Folded 868 MHz Meander Trace (total copper path ≈ 88 mm ≈ λg/4!)
      { id: 'lora-m1', name: 'Meander Feed Leg', type: 'rect', materialId: 'copper', x: 192, y: 176, w: 16, h: 5 },
      { id: 'lora-m2', name: 'Meander Segment 1 (Up)', type: 'rect', materialId: 'copper', x: 203, y: 140, w: 5, h: 41 },
      { id: 'lora-m3', name: 'Meander Top Turn 1', type: 'rect', materialId: 'copper', x: 203, y: 140, w: 18, h: 5 },
      { id: 'lora-m4', name: 'Meander Segment 2 (Down)', type: 'rect', materialId: 'copper', x: 216, y: 140, w: 5, h: 80 },
      { id: 'lora-m5', name: 'Meander Bottom Turn', type: 'rect', materialId: 'copper', x: 216, y: 215, w: 18, h: 5 },
      { id: 'lora-m6', name: 'Meander Segment 3 (Up)', type: 'rect', materialId: 'copper', x: 229, y: 140, w: 5, h: 80 },
      { id: 'lora-m7', name: 'Meander End Tip', type: 'rect', materialId: 'copper', x: 229, y: 140, w: 16, h: 5 },
      // Toggleable ABS/Dielectric Weatherproof IoT Enclosure Wall right next to antenna
      {
        id: 'lora-case',
        name: 'Dielectric Plastic Case Wall (εr=3.9)',
        type: 'rect',
        materialId: 'glass',
        x: 256,
        y: 112,
        w: 16,
        h: 136,
        visible: false,
      },
      // Toggleable Hand / Body Phantom holding the LoRa tracker
      {
        id: 'lora-hand',
        name: 'Human Hand Phantom (εr=42, σ=1.2)',
        type: 'circle',
        materialId: 'water',
        cx: 295,
        cy: 180,
        r: 36,
        visible: false,
      },
    ],
    ports: [
      { id: 'p1', name: 'SX1262 50 Ω RF Out', kind: 'line', x1: 189, y1: 175, x2: 189, y2: 182, active: true, portNumber: 1, z0: 50, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform', feedField: 'Ex' },
    ],
    probes: [
      { id: 'pr-rx1', name: 'Forward Range (+x)', x: 385, y: 180, color: '#22c55e' },
      { id: 'pr-rx2', name: 'Back Direction (−x)', x: 65, y: 180, color: '#f59e0b' },
    ],
    ntffBox: { enabled: true, x: 82, y: 72, w: 250, h: 216 },
    defaultField: 'Ez',
    defaultColormap: 'rdbu',
    labGuide: {
      formulas: [
        { label: '868 MHz Wavelength', expr: 'λ₀ = c / 868 MHz = 345.4 mm  (λ/4 = 86.3 mm!)' },
        { label: 'Meander Trade-off', expr: 'Compact footprint ↔ Higher Q (narrower bandwidth)' },
      ],
      theoryEn:
        'At 868 MHz (LoRa ISM band in Europe & Turkey), a straight quarter-wave whip is 8.6 cm long — too big for a sensor node! Folding the copper trace back and forth into a meander squeezes ~λg/4 into a compact PCB corner, though opposing currents narrow bandwidth and increase sensitivity to nearby enclosures or hands.',
      theoryTr:
        '868 MHz LoRa bandında düz bir çeyrek dalga tel 8.6 cm uzunluğundadır — küçük bir sensör kutusuna sığmaz! Bakır izi zikzak (meander) katlamak anteni PCB köşesine sığdırır; ancak yakın plastik kutu veya el temasına karşı frekans kaymasına (detuning) daha duyarlı hale getirir.',
      experiments: [
        {
          titleEn: '1. Put LoRa Node Inside Plastic Case (Dielectric Loading)',
          titleTr: '1. Sensörü Plastik Kutuya Koy (Dielektrik Yükleme)',
          descEn: 'Add a dielectric enclosure wall right next to the meander and run VNA to see dielectric detuning.',
          descTr: 'Meander antenin dibine plastik kutu duvarı ekleyip dielektrik yüklemenin etkisini gözlemleyin.',
          action: { label: 'Add Plastic Case', labelTr: 'Plastik Kutu Ekle', actionType: 'setShapeVisible', shapeId: 'lora-case', visible: true },
        },
        {
          titleEn: '2. Hold LoRa Tracker in Hand (Body Loss)',
          titleTr: '2. LoRa Cihazını Ele Al (İnsan Eli Soğurması)',
          descEn: 'Place a human hand phantom next to the antenna — watch forward 868 MHz field strength drop due to tissue absorption!',
          descTr: 'Anten yanına insan eli fantomu ekleyin — doku soğurması nedeniyle ileri yönlü 868 MHz dalgasının zayıflamasını izleyin!',
          action: { label: 'Hold in Hand (Tissue)', labelTr: 'Ele Al (Doku Etkisi)', actionType: 'setShapeVisible', shapeId: 'lora-hand', visible: true },
        },
        {
          titleEn: '3. Switch to 915 MHz (US LoRa Band)',
          titleTr: '3. 915 MHz (ABD LoRa Bandı) Test Et',
          descEn: 'Shift operating frequency from 868 MHz to 915 MHz and compare impedance match on VNA.',
          descTr: 'Çalışma frekansını 868 MHz’den 915 MHz’e alıp VNA uyumunu karşılaştırın.',
          action: { label: 'Set 915 MHz (0.915 GHz)', labelTr: '915 MHz Yap', actionType: 'setFreq', value: 0.915 },
        },
        {
          titleEn: '4. Measure Broadband VNA S₁₁ (600–1250 MHz)',
          titleTr: '4. Geniş Bant VNA S₁₁ Ölç (600–1250 MHz)',
          descEn: 'Inspect the sub-GHz impedance match and Smith Chart trajectory.',
          descTr: 'Sub-GHz empedans uyumunu ve Smith Chart yörüngesini inceleyin.',
          action: { label: 'Run VNA Sweep', labelTr: 'VNA Taraması Çalıştır', actionType: 'runVna' },
        },
      ],
      quiz: {
        question: 'When you enclose a compact 868 MHz LoRa PCB meander antenna inside a tight plastic housing (εr ≈ 3–4), its resonant frequency typically:',
        questionTr: 'Kompakt bir 868 MHz LoRa PCB meander antenini sıkı bir plastik kutunun (εr ≈ 3–4) içine koyduğunuzda rezonans frekansı genellikle nasıl değişir?',
        options: [
          'Shifts DOWN (e.g., from 868 MHz toward 800–830 MHz)',
          'Shifts UP above 1 GHz',
          'Never changes because plastic is non-metallic',
          'Converts the antenna into a laser',
        ],
        optionsTr: [
          'AŞAĞI kayar (ör. 868 MHz’den 800–830 MHz’e doğru)',
          '1 GHz üzerine yukarı kayar',
          'Plastik metal olmadığı için hiç değişmez',
          'Anteni lazere dönüştürür',
        ],
        correctIdx: 0,
        explanation: 'Higher εr increases effective capacitance around the radiating trace, slowing waves and shifting f₀ downward — RF engineers intentionally tune bare PCBs slightly high (~890 MHz) so the final case pulls them right onto 868 MHz!',
        explanationTr: 'Yüksek εr anten etrafındaki etkin kapasitansı artırarak f₀’ı aşağı çeker — bu yüzden RF mühendisleri çıplak kartı biraz yüksek (~890 MHz) ayarlar ki kutuya girince tam 868 MHz’e otursun!',
      },
    },
  },

  /* ------------------------------------------------------------------------
     3. GSM / 4G LTE DUAL-BAND PCB MONOPOLE (900 / 1800 MHz — SIM800 / Quectel)
     ------------------------------------------------------------------------ */
  {
    id: 'gsm-lte-dualband',
    category: 'iot',
    title: 'GSM / 4G LTE Dual-Band PCB Antenna (900 / 1800 MHz)',
    titleTr: 'GSM / 4G LTE Çift Bant PCB Anten (900 / 1800 MHz)',
    badge: 'GSM / LTE · SIM800 / NB-IoT',
    summary: 'Dual-branch cellular PCB monopole used in GSM/LTE/NB-IoT trackers: long arm resonates at 900 MHz (Band 8), short branch at 1800 MHz (DCS / LTE B3).',
    summaryTr: 'SIM800/Quectel/NB-IoT cihazlarındaki çift kollu hücresel PCB anteni: uzun kol 900 MHz, kısa kol 1800 MHz LTE bandında çalışır.',
    learningGoal: 'Understand dual-band multi-branch monopole design and why LiPo batteries near cellular antennas degrade signal.',
    learningGoalTr: 'Çift bantlı çok kollu monopol tasarımını ve LiPo pil/metal ekranın GSM sinyaline etkisini gözlemleyin.',
    domain: {
      widthMm: 420,
      heightMm: 320,
      nx: 224,
      ny: 172,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TEz',
      freqGHz: 1.8, // Default 1800 MHz DCS/LTE Band 3 (switchable to 0.90 GHz GSM 900 in 1 click!)
      fMinGHz: 0.7,
      fMaxGHz: 2.4,
      courant: 0.98,
    },
    stackup: { enabled: false, materialId: 'fr4', thicknessMm: 1.6, copperThicknessUm: 35, hasGroundPlane: false },
    shapes: [
      { id: 'gsm-fr4', name: 'Cellular Modem FR-4 PCB', type: 'rect', materialId: 'fr4', x: 90, y: 100, w: 160, h: 120 },
      { id: 'gsm-gnd', name: 'Modem Ground Plane (SIM/MCU)', type: 'rect', materialId: 'copper', x: 94, y: 104, w: 74, h: 112 },
      // Common feed stem
      { id: 'gsm-feed', name: '50 Ω Cellular Feed Stem', type: 'rect', materialId: 'copper', x: 174, y: 158, w: 18, h: 5 },
      // High-band branch (1800 MHz: L ≈ 38 mm)
      { id: 'gsm-hb1', name: '1800 MHz LTE Branch (Short Arm)', type: 'rect', materialId: 'copper', x: 187, y: 122, w: 5, h: 40 },
      { id: 'gsm-hb2', name: '1800 MHz End Tip', type: 'rect', materialId: 'copper', x: 187, y: 122, w: 24, h: 5 },
      // Low-band meandered branch (900 MHz: L ≈ 82 mm)
      { id: 'gsm-lb1', name: '900 MHz GSM Branch (Long Arm)', type: 'rect', materialId: 'copper', x: 187, y: 162, w: 5, h: 46 },
      { id: 'gsm-lb2', name: '900 MHz Lower Run', type: 'rect', materialId: 'copper', x: 187, y: 204, w: 46, h: 5 },
      { id: 'gsm-lb3', name: '900 MHz Vertical Fold', type: 'rect', materialId: 'copper', x: 228, y: 146, w: 5, h: 63 },
      { id: 'gsm-lb4', name: '900 MHz Top Hook', type: 'rect', materialId: 'copper', x: 214, y: 146, w: 19, h: 5 },
      // Toggleable Mistake: Metallic LiPo battery pouch placed right beside cellular antenna!
      {
        id: 'gsm-battery',
        name: '⚠ Metal LiPo Battery Pack (Blocking!)',
        type: 'rect',
        materialId: 'pec',
        x: 256,
        y: 112,
        w: 36,
        h: 96,
        visible: false,
      },
    ],
    ports: [
      { id: 'p1', name: 'GSM/LTE 50 Ω RF Port', kind: 'line', x1: 171, y1: 157, x2: 171, y2: 164, active: true, portNumber: 1, z0: 50, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform', feedField: 'Ex' },
    ],
    probes: [
      { id: 'pr-cell-f', name: 'Tower Direction (+x)', x: 350, y: 160, color: '#22c55e' },
      { id: 'pr-cell-s', name: 'Broadside (+y)', x: 205, y: 270, color: '#38bdf8' },
    ],
    ntffBox: { enabled: true, x: 70, y: 66, w: 236, h: 188 },
    defaultField: 'Ez',
    defaultColormap: 'rdbu',
    labGuide: {
      formulas: [
        { label: 'GSM 900 MHz Band 8', expr: 'λ₀ = 333 mm → Long Branch ≈ λ_g / 4' },
        { label: 'DCS / LTE 1800 MHz B3', expr: 'λ₀ = 167 mm → Short Branch ≈ λ_g / 4' },
      ],
      theoryEn:
        'Cellular IoT modems (SIM800, Quectel BG95/EC25) must cover both low-band (850/900 MHz) and mid-band (1800/2100 MHz) from a single 50 Ω coax/PCB feed. Splitting the trace into two asymmetric branches creates two distinct quarter-wave resonances!',
      theoryTr:
        'Hücresel IoT modemleri (SIM800, Quectel BG95/EC25) tek bir 50 Ω çıkıştan hem 900 MHz hem 1800 MHz bandını kapsamalıdır. Bakır izi biri uzun biri kısa iki kola bölmek tek antende çift rezonans yaratır!',
      experiments: [
        {
          titleEn: '1. Switch to GSM 900 MHz Low Band (0.90 GHz)',
          titleTr: '1. GSM 900 MHz Alt Bandına Geç (0.90 GHz)',
          descEn: 'Watch the much longer 333 mm wavelength radiate from the long folded branch.',
          descTr: '333 mm dalga boylu GSM 900 dalgasının uzun koldan yayılımını izleyin.',
          action: { label: 'Tune 900 MHz', labelTr: '900 MHz Yap', actionType: 'setFreq', value: 0.90 },
        },
        {
          titleEn: '2. Switch to LTE 1800 MHz Mid Band (1.80 GHz)',
          titleTr: '2. LTE 1800 MHz Bandına Geç (1.80 GHz)',
          descEn: 'Observe wavelength cut in half as the shorter upper branch takes over!',
          descTr: 'Dalga boyunun yarıya inmesini ve kısa üst kolun aktifleşmesini görün!',
          action: { label: 'Tune 1800 MHz', labelTr: '1800 MHz Yap', actionType: 'setFreq', value: 1.80 },
        },
        {
          titleEn: '3. ⚠️ Place Metallic LiPo Battery Next to Antenna',
          titleTr: '3. ⚠️ Anten Yanına Metal LiPo Pil Koy!',
          descEn: 'Foil-wrapped LiPo cells act as a metal mirror! Watch the battery shadow block the cell-tower beam.',
          descTr: 'Alüminyum folyo kaplı LiPo piller ayna gibi yansıtır! Pilin baz istasyonu yönünü nasıl gölgelediğini görün.',
          action: { label: 'Add LiPo Battery', labelTr: 'LiPo Pil Ekle', actionType: 'setShapeVisible', shapeId: 'gsm-battery', visible: true },
        },
        {
          titleEn: '4. Remove Battery & Run Dual-Band VNA (0.7–2.4 GHz)',
          titleTr: '4. Pili Kaldır & Çift Bant VNA Çalıştır',
          descEn: 'Remove the metal obstruction and inspect broadband cellular S₁₁.',
          descTr: 'Pili kaldırıp geniş bant hücresel S₁₁ eğrisini inceleyin.',
          action: { label: 'Remove Battery', labelTr: 'Pili Kaldır', actionType: 'setShapeVisible', shapeId: 'gsm-battery', visible: false },
        },
      ],
      quiz: {
        question: 'Why does a dual-band 900 / 1800 MHz GSM PCB antenna have two copper branches of very different lengths?',
        questionTr: '900 / 1800 MHz çift bantlı GSM PCB anteninde neden biri uzun biri kısa iki farklı bakır kol bulunur?',
        options: [
          'One is for DC power and one is for ground',
          'Each branch provides a separate λ/4 resonance for its respective frequency band',
          'It is purely decorative',
          'To double the DC resistance',
        ],
        optionsTr: [
          'Biri DC besleme diğeri toprak içindir',
          'Her kol kendi frekans bandı için ayrı bir λ/4 rezonansı oluşturur',
          'Sadece görsel tasarım içindir',
          'DC direnci iki katına çıkarmak içindir',
        ],
        correctIdx: 1,
        explanation: '900 MHz has twice the wavelength of 1800 MHz, so the longer branch resonates near 900 MHz while the shorter branch resonates near 1800 MHz.',
        explanationTr: '900 MHz’in dalga boyu 1800 MHz’in iki katıdır; uzun kol 900 MHz’de, kısa kol 1800 MHz’de rezonansa girer.',
      },
    },
  },

  /* ------------------------------------------------------------------------
     4. GPS / GNSS L1 1.575 GHz CERAMIC PATCH ANTENNA (u-blox Module)
     ------------------------------------------------------------------------ */
  {
    id: 'gps-l1-ceramic-patch',
    category: 'iot',
    title: 'GPS / GNSS L1 1.575 GHz Ceramic Patch (u-blox)',
    titleTr: 'GPS / GNSS L1 1.575 GHz Seramik Patch (u-blox)',
    badge: '1.575 GHz · Ceramic εr=9.8',
    summary: 'Compact high-permittivity Alumina/Ceramic GPS L1 patch antenna with truncated corners for Right-Hand Circular Polarization (RHCP) satellite reception.',
    summaryTr: 'Uydu haberleşmesi için yüksek εr=9.8 seramik üzerinde küçültülmüş, dairesel polarizasyonlu (RHCP) kesik köşeli GPS L1 patch anteni.',
    learningGoal: 'See how high-εr ceramic shrinks a 190 mm wavelength GPS antenna down to a tiny 28 mm square puck!',
    learningGoalTr: 'Yüksek εr seramiğin 190 mm dalga boylu GPS antenini nasıl ~28 mm’lik küçük bir kareye küçülttüğünü görün!',
    domain: {
      widthMm: 140,
      heightMm: 120,
      nx: 220,
      ny: 188,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TMz',
      freqGHz: 1.575, // GPS L1 / Galileo E1!
      fMinGHz: 1.15,
      fMaxGHz: 2.05,
      courant: 0.98,
    },
    stackup: {
      enabled: true,
      materialId: 'alumina',
      thicknessMm: 4.0,
      copperThicknessUm: 35,
      hasGroundPlane: true,
    },
    shapes: [
      { id: 'gps-cer', name: 'High-εr Ceramic Puck (εr=9.8, 4mm)', type: 'rect', materialId: 'alumina', x: 42, y: 32, w: 56, h: 56, zBottomMm: 0, zTopMm: 4.0 },
      // Truncated-corner square RHCP GPS patch (chamfered top-right & bottom-left corners perturb TM10/TM01 by 90 deg!)
      {
        id: 'gps-patch',
        name: 'RHCP Truncated-Corner Patch (30×30 mm)',
        type: 'polygon',
        materialId: 'copper',
        points: [
          { x: 55, y: 45 },
          { x: 80, y: 45 },
          { x: 85, y: 50 },
          { x: 85, y: 75 },
          { x: 60, y: 75 },
          { x: 55, y: 70 },
        ],
        zBottomMm: 4.0,
        zTopMm: 4.035,
      },
      { id: 'gps-feed', name: 'Coaxial Probe Feed Pad', type: 'rect', materialId: 'copper', x: 34, y: 58.5, w: 26, h: 3.0, zBottomMm: 4.0, zTopMm: 4.035 },
    ],
    ports: [
      { id: 'p1', name: 'GPS LNA 50 Ω Feed', kind: 'line', x1: 36, y1: 58.5, x2: 36, y2: 61.5, active: true, portNumber: 1, z0: 50, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform' },
    ],
    probes: [
      { id: 'pr-gps1', name: 'X-Slot Edge', x: 96, y: 60, color: '#38bdf8' },
      { id: 'pr-gps2', name: 'Y-Slot Edge', x: 70, y: 24, color: '#f59e0b' },
    ],
    ntffBox: { enabled: true, x: 24, y: 18, w: 92, h: 84 },
    defaultField: 'Ez',
    defaultColormap: 'rdbu',
    labGuide: {
      formulas: [
        { label: 'Ceramic Shrinkage', expr: 'L ≈ λ₀ / (2 √ε_r) = 190.3 / (2 × 3.13) ≈ 30.4 mm' },
        { label: 'RHCP Perturbation', expr: 'Corner chamfer splits TM₁₀ & TM₀₁ by 90° phase!' },
      ],
      theoryEn:
        'A standard FR-4 patch at 1.575 GHz would be a giant 46×58 mm square! Using dense ceramic (εr = 9.8–20) shrinks the antenna by √εr so it fits inside a drone or smartwatch. Chamfering two opposite corners excites two orthogonal modes 90° out of phase, producing Right-Hand Circular Polarization (RHCP) for GPS satellites!',
      theoryTr:
        '1.575 GHz GPS frekansında FR-4 patch çok büyük olurdu (~55 mm). Yüksek dielektrikli seramik (εr = 9.8) anteni √εr oranında küçülterek drone ve saat içine sığdırır. İki karşılıklı köşenin pahlanması 90° faz farklı iki mod uyararak GPS uyduları için dairesel polarizasyon (RHCP) üretir!',
      experiments: [
        {
          titleEn: '1. Run 3D Volumetric FDTD (Skyward Hemisphere Lobe)',
          titleTr: '1. 3B Hacimsel FDTD Çalıştır (Gökyüzüne Bakan Lob)',
          descEn: 'GPS patches point straight upward (+Z) toward satellites while rejecting ground reflections.',
          descTr: 'GPS patch anteninin gökyüzüne (+Z) odaklanan yarım-küresel ışıma lobunu 3B olarak inceleyin.',
          action: { label: 'Run 3D Solver', labelTr: '3B Çözücüyü Çalıştır', actionType: 'run3d' },
        },
        {
          titleEn: '2. Measure GPS L1 Resonance (1.575 GHz)',
          titleTr: '2. GPS L1 Rezonansını Ölç (1.575 GHz)',
          descEn: 'Inspect narrowband high-Q ceramic patch bandwidth on the VNA.',
          descTr: 'Yüksek-Q seramik patch antenin dar bantlı S₁₁ eğrisini VNA’da inceleyin.',
          action: { label: 'Run VNA Sweep', labelTr: 'VNA Taraması', actionType: 'runVna' },
        },
      ],
      quiz: {
        question: 'Why do commercial GPS ceramic patch antennas have two diagonally clipped (chamfered) corners?',
        questionTr: 'Ticari GPS seramik patch antenlerinin iki çapraz köşesi neden kesik (pahlı) yapılır?',
        options: [
          'To save copper cost',
          'To generate circular polarization (RHCP) matching GPS satellites',
          'To fit inside round screws',
          'To block 5G signals',
        ],
        optionsTr: [
          'Bakır maliyetinden tasarruf için',
          'GPS uydularıyla uyumlu dairesel polarizasyon (RHCP) üretmek için',
          'Vida deliğine uyması için',
          '5G sinyallerini engellemek için',
        ],
        correctIdx: 1,
        explanation: 'GPS satellites transmit RHCP signals so receiver orientation does not cause polarization fade; corner truncation creates the 90° quadrature phase shift needed for circular polarization.',
        explanationTr: 'GPS uyduları cihazın açısına bağlı sinyal kaybını önlemek için dairesel polarizasyon (RHCP) kullanır; köşe pahı gerekli 90° faz farkını üretir.',
      },
    },
  },

  /* ------------------------------------------------------------------------
     5. UWB / 5G SUB-6 GHz WIDEBAND BOWTIE PCB ANTENNA (3.1–10.6 GHz)
     ------------------------------------------------------------------------ */
  {
    id: 'uwb-5g-bowtie',
    category: 'iot',
    title: 'UWB / 5G Sub-6 Wideband Bowtie Antenna (3–10 GHz)',
    titleTr: 'UWB / 5G Sub-6 Geniş Bant Papyon Anten (3–10 GHz)',
    badge: '3.1–10.6 GHz · UWB / 5G',
    summary: 'Ultra-wideband flared PCB bowtie antenna (DW1000 / 5G n77–n79 / GPR) maintaining smooth impedance match across >7 GHz of continuous bandwidth!',
    summaryTr: 'DW1000 UWB konumlandırma ve 5G n77–n79 için 7 GHz’den fazla kesintisiz bant genişliği sunan papyon (bowtie) PCB anteni.',
    learningGoal: 'Compare wideband flared-angle geometry against narrowband resonant dipoles and patches.',
    learningGoalTr: 'Geniş açılı papyon geometrisinin dar bantlı dipol/patch antenlere kıyasla nasıl devasa bant genişliği sağladığını görün.',
    domain: {
      widthMm: 150,
      heightMm: 120,
      nx: 225,
      ny: 180,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TEz',
      freqGHz: 6.5, // UWB Channel 5!
      fMinGHz: 3.0,
      fMaxGHz: 10.5,
      courant: 0.98,
    },
    stackup: { enabled: false, materialId: 'ro4003c', thicknessMm: 0.813, copperThicknessUm: 35, hasGroundPlane: false },
    shapes: [
      { id: 'uwb-sub', name: 'Rogers RO4003C UWB Board', type: 'rect', materialId: 'ro4003c', x: 52, y: 26, w: 46, h: 68 },
      // Upper triangular flared bowtie wing
      {
        id: 'uwb-top',
        name: 'Upper Bowtie Wing (Copper)',
        type: 'polygon',
        materialId: 'copper',
        points: [
          { x: 73, y: 58.2 },
          { x: 77, y: 58.2 },
          { x: 92, y: 32 },
          { x: 58, y: 32 },
        ],
      },
      // Lower triangular flared bowtie wing
      {
        id: 'uwb-bot',
        name: 'Lower Bowtie Wing (Copper)',
        type: 'polygon',
        materialId: 'copper',
        points: [
          { x: 73, y: 61.8 },
          { x: 77, y: 61.8 },
          { x: 92, y: 88 },
          { x: 58, y: 88 },
        ],
      },
    ],
    ports: [
      { id: 'p1', name: 'UWB Differential Feed Gap', kind: 'line', x1: 73.5, y1: 60.0, x2: 76.5, y2: 60.0, active: true, portNumber: 1, z0: 50, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform', feedField: 'Ey' },
    ],
    probes: [
      { id: 'pr-uwb', name: 'UWB Far-Field (+x)', x: 126, y: 60, color: '#38bdf8' },
    ],
    ntffBox: { enabled: true, x: 38, y: 16, w: 74, h: 88 },
    defaultField: 'Ez',
    defaultColormap: 'rdbu',
    labGuide: {
      formulas: [
        { label: 'Self-Complementary Principle', expr: 'Flare angle θ sets frequency-independent impedance!' },
        { label: 'UWB Range Resolution', expr: 'ΔR = c / (2 · BW) ≈ 3 cm for 5 GHz BW' },
      ],
      theoryEn:
        'Ultra-Wideband (UWB) indoor centimeter-level tracking (Apple AirTag, Qorvo DW3000) and 5G mid-band radios need gigahertz of bandwidth so nanosecond pulses don’t ring. Flaring a thin wire dipole into wide triangular bowtie wings makes impedance nearly constant across 3–10 GHz!',
      theoryTr:
        'Santimetre hassasiyetli UWB konumlandırma (AirTag, DW3000) ve 5G radyolar nanosaniyelik darbeleri bozmadan iletmek için GHz seviyesinde bant genişliği ister. İnce dipolü üçgen papyon kanatlara açmak 3–10 GHz boyunca kararlı empedans sağlar!',
      experiments: [
        {
          titleEn: '1. Test 5G n78 Band (3.5 GHz)',
          titleTr: '1. 5G n78 Bandını Test Et (3.5 GHz)',
          descEn: 'Observe clean broadside radiation at 3.5 GHz 5G mid-band.',
          descTr: '3.5 GHz 5G orta bandında temiz geniş açılı ışımayı izleyin.',
          action: { label: 'Set 3.5 GHz (5G)', labelTr: '3.5 GHz (5G)', actionType: 'setFreq', value: 3.5 },
        },
        {
          titleEn: '2. Jump to UWB Channel 9 (8.0 GHz)',
          titleTr: '2. UWB Kanal 9’a Geç (8.0 GHz)',
          descEn: 'Jump more than 2× higher in frequency — the bowtie STILL radiates cleanly without changing size!',
          descTr: 'Frekansı 2 kattan fazla artırın — papyon anten boyutu değişmeden ışımaya devam eder!',
          action: { label: 'Set 8.0 GHz (UWB)', labelTr: '8.0 GHz (UWB)', actionType: 'setFreq', value: 8.0 },
        },
        {
          titleEn: '3. Sweep Full 3–10.5 GHz Bandwidth on VNA',
          titleTr: '3. 3–10.5 GHz Tam Bandı VNA’da Tara',
          descEn: 'Verify broad impedance match across the entire UWB spectrum.',
          descTr: 'Tüm UWB spektrumu boyunca geniş bant empedans uyumunu VNA’da görün.',
          action: { label: 'Run Wideband VNA', labelTr: 'Geniş Bant VNA', actionType: 'runVna' },
        },
      ],
      quiz: {
        question: 'Why does a bowtie antenna achieve a much wider impedance bandwidth than a thin cylindrical wire dipole?',
        questionTr: 'Papyon (bowtie) anten ince bir tel dipole kıyasla neden çok daha geniş empedans bant genişliğine sahiptir?',
        options: [
          'It uses higher voltage',
          'Flared triangular geometry approximates a frequency-independent biconical structure',
          'It operates only at DC',
          'It has zero length',
        ],
        optionsTr: [
          'Daha yüksek voltaj kullandığı için',
          'Üçgen açılan geometri frekanstan bağımsız bikonik yapıya yaklaştığı için',
          'Yalnızca DC’de çalıştığı için',
          'Uzunluğu sıfır olduğu için',
        ],
        correctIdx: 1,
        explanation: 'A structure defined primarily by angles (flare angle) rather than a single fixed length exhibits broad, frequency-independent impedance behavior.',
        explanationTr: 'Tek bir sabit uzunluk yerine açılarla tanımlanan yapılar (bikonik / papyon) geniş bantlı, frekanstan bağımsız empedans karakteristiği gösterir.',
      },
    },
  },

  /* ------------------------------------------------------------------------
     6. NFC / RFID PLANAR SPIRAL COIL & METAL SHIELD EDDY-CURRENT LAB
     ------------------------------------------------------------------------ */
  {
    id: 'nfc-rfid-spiral-coil',
    category: 'iot',
    title: 'NFC / RFID Planar Spiral Coil (Metal Shield Lab)',
    titleTr: 'NFC / RFID Düzlemsel Spiral Bobin (Metal Kılıf Deneyi)',
    badge: 'NFC / RFID · MFRC522 / Magnetic',
    summary: 'Multi-turn PCB planar spiral coil excited in magnetic TEz mode — see how placing a metal phone case/battery behind the coil kills magnetic flux via eddy currents!',
    summaryTr: 'MFRC522/PN532 kartlarındaki düzlemsel spiral PCB bobini (TEz manyetik mod) — arkaya metal telefon kılıfı koyunca girdap akımlarının manyetik alanı nasıl öldürdüğünü görün!',
    learningGoal: 'Understand near-field inductive coupling (Hz flux) and why smartphones need ferrite sheets behind NFC coils.',
    learningGoalTr: 'Yakın alan endüktif kuplajı ve akıllı telefonlarda NFC bobini ile pil arasına neden ferrit tabaka konulduğunu anlayın.',
    domain: {
      widthMm: 120,
      heightMm: 96,
      nx: 210,
      ny: 168,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TEz', // Magnetic flux Hz normal to PCB coil plane!
      freqGHz: 2.5,        // Scaled microwave inductive demonstration (exact quasi-static/resonant coil physics!)
      fMinGHz: 1.0,
      fMaxGHz: 5.0,
      courant: 0.98,
    },
    stackup: { enabled: false, materialId: 'fr4', thicknessMm: 1.6, copperThicknessUm: 35, hasGroundPlane: false },
    shapes: [
      { id: 'nfc-fr4', name: 'NFC Reader FR-4 Board', type: 'rect', materialId: 'fr4', x: 32, y: 20, w: 56, h: 56 },
      // Concentric multi-turn split coil rings representing PCB NFC spiral inductor
      { id: 'nfc-t1', name: 'Outer Spiral Turn (Copper)', type: 'ring', materialId: 'copper', cx: 60, cy: 48, r: 22, innerR: 19.5, gapAngleDeg: 180, gapWidthDeg: 14 },
      { id: 'nfc-t2', name: 'Middle Spiral Turn (Copper)', type: 'ring', materialId: 'copper', cx: 60, cy: 48, r: 16.5, innerR: 14.0, gapAngleDeg: 180, gapWidthDeg: 18 },
      { id: 'nfc-t3', name: 'Inner Spiral Turn (Copper)', type: 'ring', materialId: 'copper', cx: 60, cy: 48, r: 11.0, innerR: 8.8, gapAngleDeg: 180, gapWidthDeg: 22 },
      // Toggleable Mistake: Solid metal phone backplate placed right over/behind the NFC coil!
      {
        id: 'nfc-metal',
        name: '⚠ Metal Phone Case / Battery Shield!',
        type: 'rect',
        materialId: 'pec',
        x: 34,
        y: 22,
        w: 52,
        h: 52,
        visible: false,
      },
    ],
    ports: [
      { id: 'p1', name: 'NFC Coil Drive (Tx)', kind: 'line', x1: 38, y1: 45, x2: 49, y2: 51, active: true, portNumber: 1, z0: 50, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform' },
      { id: 'p2', name: 'NFC Tag Pickup Probe', kind: 'point', x1: 60, y1: 48, x2: 60, y2: 48, active: false, portNumber: 2, z0: 50, amplitude: 0, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform' },
    ],
    probes: [
      { id: 'pr-core', name: 'Coil Center Flux (Hz)', x: 60, y: 48, color: '#a855f7' },
      { id: 'pr-tag', name: 'Card Read Zone', x: 96, y: 48, color: '#22c55e' },
    ],
    ntffBox: { enabled: true, x: 20, y: 12, w: 80, h: 72 },
    defaultField: 'Ez',
    defaultColormap: 'rdbu',
    labGuide: {
      formulas: [
        { label: 'LC Resonance (13.56 MHz)', expr: 'f₀ = 1 / (2π √(L_coil · C_tune))' },
        { label: 'Lenz / Eddy Cancellation', expr: 'Metal plate induces opposing B_eddy ≈ −B_coil!' },
      ],
      theoryEn:
        'NFC readers (MFRC522, PN532, payment terminals) communicate via magnetic flux (Hz) through a multi-turn spiral PCB coil. When placed directly on a metal surface or phone battery without a ferrite absorber sheet, Lenz’s Law induces eddy currents that cancel the magnetic field and prevent card reads!',
      theoryTr:
        'NFC okuyucular (MFRC522, PN532, temassız kartlar) çok sarımlı spiral PCB bobininden geçen manyetik akı (Hz) ile haberleşir. Bobin ferrit tabaka olmadan doğrudan metal kasa veya pil üzerine yapıştırılırsa Lenz Yasası gereği oluşan girdap akımları manyetik alanı sönümler ve kart okunamaz!',
      experiments: [
        {
          titleEn: '1. ⚠️ Stick Metal Plate Behind NFC Coil!',
          titleTr: '1. ⚠️ Bobinin Arkasına Metal Kılıf / Pil Yapıştır!',
          descEn: 'Watch eddy currents screen the magnetic flux (Hz) and collapse the Tag Pickup signal.',
          descTr: 'Metal plakanın girdap akımlarıyla manyetik alanı nasıl kestiğini ve okuma bölgesini söndürdüğünü görün.',
          action: { label: 'Add Metal Plate!', labelTr: 'Metal Plaka Ekle!', actionType: 'setShapeVisible', shapeId: 'nfc-metal', visible: true },
        },
        {
          titleEn: '2. ✓ Remove Metal Shield (Restore Magnetic Flux)',
          titleTr: '2. ✓ Metali Kaldır (Manyetik Akıyı Geri Getir)',
          descEn: 'Clear the metal plate so intense magnetic flux returns through the spiral coil center.',
          descTr: 'Metali kaldırıp bobin merkezindeki güçlü manyetik akının geri dönüşünü izleyin.',
          action: { label: 'Remove Metal Plate', labelTr: 'Metali Kaldır', actionType: 'setShapeVisible', shapeId: 'nfc-metal', visible: false },
        },
      ],
      quiz: {
        question: 'Why do smartphone manufacturers place a thin black ferrite sheet between the NFC spiral coil and the lithium battery?',
        questionTr: 'Akıllı telefon üreticileri NFC spiral bobini ile lityum pil arasına neden ince siyah bir ferrit tabaka yerleştirir?',
        options: [
          'For extra glue strength',
          'To guide magnetic flux and stop eddy-current cancellation in the metal battery',
          'To increase screen brightness',
          'To act as a Wi-Fi amplifier',
        ],
        optionsTr: [
          'Daha güçlü yapıştırmak için',
          'Manyetik akıyı yönlendirip metal pilde oluşacak girdap akımı sönümlemesini önlemek için',
          'Ekran parlaklığını artırmak için',
          'Wi-Fi güçlendirici olarak',
        ],
        correctIdx: 1,
        explanation: 'High-permeability, low-conductivity ferrite redirects magnetic field lines away from the metallic battery foil so eddy currents cannot cancel the NFC field.',
        explanationTr: 'Yüksek manyetik geçirgenlikli, yalıtkan ferrit tabaka manyetik alan çizgilerini metal pilden uzaklaştırarak girdap akımlarını engeller.',
      },
    },
  },

  /* ------------------------------------------------------------------------
     7. SI / EMC LAB: HIGH-SPEED PCB CROSSTALK (AGGRESSOR -> VICTIM & GUARD TRACE)
     ------------------------------------------------------------------------ */
  {
    id: 'si-emc-crosstalk',
    category: 'emc',
    title: 'PCB Crosstalk / Coupling (Aggressor → Victim & Guard Trace)',
    titleTr: 'PCB Crosstalk / Hat Kuplajı (3W Kuralı & Guard Trace)',
    badge: 'SI / EMC · Coupling S21',
    summary: 'Watch electromagnetic energy jump from a high-speed Aggressor clock trace onto a nearby Victim sensor trace — then drop a Ground Guard Trace between them to kill coupling!',
    summaryTr: 'Hızlı Aggressor saat hattından yanındaki hassas Victim hattına sızan kuplajı izleyin — araya Ground Guard Trace koyup kuplajın nasıl kesildiğini canlı görün!',
    learningGoal: 'Master PCB crosstalk physics (mutual C_m & L_m), the 3W spacing rule, and grounded guard-trace isolation.',
    learningGoalTr: 'PCB crosstalk fiziğini (karşılıklı kapasitans/endüktans), 3W aralığını ve topraklı guard trace ekranlamasını kavrayın.',
    domain: {
      widthMm: 140,
      heightMm: 90,
      nx: 224,
      ny: 144,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TMz',
      freqGHz: 4.5,
      fMinGHz: 1.5,
      fMaxGHz: 8.0,
      courant: 0.98,
    },
    stackup: { enabled: true, materialId: 'fr4', thicknessMm: 1.6, copperThicknessUm: 35, hasGroundPlane: true },
    shapes: [
      { id: 'xt-fr4', name: '4-Layer FR-4 PCB Core', type: 'rect', materialId: 'fr4', x: 16, y: 14, w: 108, h: 62, zBottomMm: 0, zTopMm: 1.6 },
      // Aggressor high-speed trace (upper)
      { id: 'xt-agg-l', name: 'Aggressor Input Leg', type: 'rect', materialId: 'copper', x: 18, y: 26, w: 22, h: 3.2, zBottomMm: 1.6, zTopMm: 1.635 },
      { id: 'xt-agg-c', name: 'Aggressor Coupled Run (TX)', type: 'rect', materialId: 'copper', x: 38, y: 37, w: 64, h: 3.2, zBottomMm: 1.6, zTopMm: 1.635 },
      { id: 'xt-agg-j1', name: 'Aggressor Bend 1', type: 'rect', materialId: 'copper', x: 37, y: 26, w: 3.2, h: 14.2, zBottomMm: 1.6, zTopMm: 1.635 },
      { id: 'xt-agg-j2', name: 'Aggressor Bend 2', type: 'rect', materialId: 'copper', x: 100, y: 26, w: 3.2, h: 14.2, zBottomMm: 1.6, zTopMm: 1.635 },
      { id: 'xt-agg-r', name: 'Aggressor Output Load', type: 'rect', materialId: 'copper', x: 100, y: 26, w: 22, h: 3.2, zBottomMm: 1.6, zTopMm: 1.635 },
      // Victim parallel trace (closely spaced 4.8 mm away -> heavy EM coupling!)
      { id: 'xt-vic-l', name: 'Victim Near-End (NEXT)', type: 'rect', materialId: 'copper', x: 18, y: 60, w: 22, h: 3.2, zBottomMm: 1.6, zTopMm: 1.635 },
      { id: 'xt-vic-c', name: 'Victim Parallel Run (RX)', type: 'rect', materialId: 'copper', x: 38, y: 49, w: 64, h: 3.2, zBottomMm: 1.6, zTopMm: 1.635 },
      { id: 'xt-vic-j1', name: 'Victim Bend 1', type: 'rect', materialId: 'copper', x: 37, y: 49, w: 3.2, h: 14.2, zBottomMm: 1.6, zTopMm: 1.635 },
      { id: 'xt-vic-j2', name: 'Victim Bend 2', type: 'rect', materialId: 'copper', x: 100, y: 49, w: 3.2, h: 14.2, zBottomMm: 1.6, zTopMm: 1.635 },
      { id: 'xt-vic-r', name: 'Victim Far-End (FEXT)', type: 'rect', materialId: 'copper', x: 100, y: 60, w: 22, h: 3.2, zBottomMm: 1.6, zTopMm: 1.635 },
      // Toggleable Grounded Guard Shield Wall between Aggressor & Victim!
      {
        id: 'xt-guard',
        name: '✓ Grounded Guard Shield (Absorber/Via Fence)',
        type: 'rect',
        materialId: 'absorber',
        customSigma: 18.0,
        x: 34,
        y: 43.2,
        w: 72,
        h: 2.8,
        visible: false,
      },
    ],
    ports: [
      { id: 'p1', name: 'Port 1 (Aggressor Clock TX)', kind: 'line', x1: 20, y1: 26, x2: 20, y2: 29.2, active: true, portNumber: 1, z0: 50, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform' },
      { id: 'p2', name: 'Port 2 (Victim FEXT Coupling)', kind: 'line', x1: 118, y1: 60, x2: 118, y2: 63.2, active: false, portNumber: 2, z0: 50, amplitude: 0, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform' },
    ],
    probes: [
      { id: 'pr-agg', name: 'Aggressor Out', x: 116, y: 27.6, color: '#38bdf8' },
      { id: 'pr-vic', name: 'Victim Coupled Noise', x: 116, y: 61.6, color: '#ef4444' },
    ],
    ntffBox: { enabled: true, x: 12, y: 10, w: 116, h: 70 },
    defaultField: 'Ez',
    defaultColormap: 'rdbu',
    labGuide: {
      formulas: [
        { label: 'Crosstalk Isolation', expr: 'Coupling (dB) = 20 log₁₀(|S₂₁|) — lower is cleaner!' },
        { label: 'PCB 3W Rule', expr: 'Center-to-center spacing ≥ 3 × Trace Width cuts coupling ~70%' },
      ],
      theoryEn:
        'When a fast clock/RF Aggressor trace runs parallel to a sensitive analog/ADC Victim trace, electric and magnetic fields jump across the dielectric gap, inducing unwanted noise (crosstalk). Adding a via-stitched Ground Guard Trace intercepts those fringing fields before they reach the victim!',
      theoryTr:
        'Yüksek hızlı bir saat/RF hattı (Aggressor) hassas bir analog/sensör hattına (Victim) paralel gittiğinde elektromanyetik alan boşluktan atlayarak gürültü (crosstalk) indükler. Araya via dikişli Ground Guard Trace koymak bu alanları yakalayarak kuplajı keser!',
      experiments: [
        {
          titleEn: '1. ✓ Insert Ground Guard Trace Shield',
          titleTr: '1. ✓ Araya Ground Guard Trace Kalkanı Ekle',
          descEn: 'Place a via-stitched grounded shield wall right between Aggressor and Victim — watch Victim noise & S₂₁ drop sharply!',
          descTr: 'Aggressor ile Victim arasına topraklı kalkan koyun — Victim gürültüsünün ve S₂₁ kuplajının düştüğünü anında görün!',
          action: { label: 'Add Guard Shield', labelTr: 'Guard Kalkanı Ekle', actionType: 'setShapeVisible', shapeId: 'xt-guard', visible: true },
        },
        {
          titleEn: '2. Switch to Near-Field EMC dB Heatmap',
          titleTr: '2. Yakın-Alan EMC dB Isı Haritasını Aç',
          descEn: 'Inspect coupling hot-spots just like a lab near-field EMC scanner probe.',
          descTr: 'Tıpkı laboratuvar yakın-alan EMC probu gibi sıcak noktaları dB ölçeğinde tarayın.',
          action: { label: 'EMC dB Scanner', labelTr: 'EMC dB Tarayıcı', actionType: 'setField', value: 'dB' },
        },
        {
          titleEn: '3. Measure Broadband Crosstalk S₂₁ (1.5–8 GHz)',
          titleTr: '3. Geniş Bant Crosstalk S₂₁ Ölç (1.5–8 GHz)',
          descEn: 'Compare VNA S₂₁ before and after enabling the Ground Guard Shield.',
          descTr: 'Guard kalkanı açık ve kapalıyken VNA S₂₁ kuplaj eğrilerini karşılaştırın.',
          action: { label: 'Measure Coupling S₂₁', labelTr: 'S₂₁ Kuplajı Ölç', actionType: 'runVna' },
        },
      ],
      quiz: {
        question: 'Which PCB layout change is the fastest way to reduce crosstalk between two parallel high-speed traces?',
        questionTr: 'İki paralel yüksek hızlı PCB yolu arasındaki crosstalk (kuplaj) gürültüsünü azaltmanın en etkili yolu hangisidir?',
        options: [
          'Move the traces closer together',
          'Increase trace spacing (3W rule) and/or add a via-stitched Ground Guard Trace',
          'Remove the reference ground plane',
          'Make the parallel run 3× longer',
        ],
        optionsTr: [
          'Yolları birbirine daha fazla yaklaştırmak',
          'Yol aralığını artırmak (3W kuralı) ve/veya araya via dikişli Ground Guard Trace koymak',
          'Referans toprak düzlemini kaldırmak',
          'Paralel giden uzunluğu 3 kat artırmak',
        ],
        correctIdx: 1,
        explanation: 'Widening separation reduces mutual capacitance & inductance rapidly (~1/d²), and a grounded guard fence diverts electric flux to ground.',
        explanationTr: 'Mesafeyi artırmak karşılıklı kapasitans/endüktansı hızla düşürür; topraklı guard hattı ise saçaklanma alanını toprağa çeker.',
      },
    },
  },

  /* ------------------------------------------------------------------------
     8. SI / EMC LAB: SPLIT GROUND PLANE EMI SLOT RADIATION!
     ------------------------------------------------------------------------ */
  {
    id: 'si-emc-split-ground',
    category: 'emc',
    title: 'Split Ground Plane EMI Slot Radiation (EMC Fail!)',
    titleTr: 'Bölünmüş Ground Düzlemi EMI Yarık Emisyonu (EMC Hatası!)',
    badge: 'EMC Failure · Slot Radiator',
    summary: 'Classic FCC/CE EMC failure: a high-speed clock trace crossing a split between Analog & Digital ground planes excites a radiating Slot Antenna!',
    summaryTr: 'Klasik FCC/CE EMC testi kalma sebebi: Analog ve Dijital ground arasındaki yarıktan geçen hızlı saat yolu dev bir EMI yarık antenine dönüşür!',
    learningGoal: 'See why high-speed return currents MUST NEVER cross a split in the ground plane — and how a stitching bridge stops EMI.',
    learningGoalTr: 'Yüksek hızlı dönüş akımlarının neden asla ground yarığından geçmemesi gerektiğini ve köprüleme çözümünü görün.',
    domain: {
      widthMm: 160,
      heightMm: 130,
      nx: 224,
      ny: 182,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TMz',
      freqGHz: 3.6,
      fMinGHz: 1.5,
      fMaxGHz: 6.0,
      courant: 0.98,
    },
    stackup: { enabled: false, materialId: 'fr4', thicknessMm: 1.6, copperThicknessUm: 35, hasGroundPlane: false },
    shapes: [
      { id: 'sg-fr4', name: 'PCB Board Outline', type: 'rect', materialId: 'fr4', x: 30, y: 22, w: 100, h: 86 },
      // Digital Ground Plane (Left Half)
      { id: 'sg-dgnd', name: 'Digital GND Plane (Left)', type: 'rect', materialId: 'copper', x: 32, y: 24, w: 45, h: 82 },
      // Analog Ground Plane (Right Half — 6 mm SPLIT GAP at x=77..83!!)
      { id: 'sg-agnd', name: 'Analog GND Plane (Right)', type: 'rect', materialId: 'copper', x: 83, y: 24, w: 45, h: 82 },
      // Toggleable Fix: Continuous Unified Ground Stitching Bridge closing the split!
      {
        id: 'sg-bridge',
        name: '✓ FIX: Unified Ground Bridge (Closes EMI Slot!)',
        type: 'rect',
        materialId: 'copper',
        x: 76.5,
        y: 24,
        w: 7.0,
        h: 82,
        visible: false,
      },
    ],
    ports: [
      // Signal crossing directly across the split gap excites the slot voltage!
      { id: 'p1', name: 'Clock Trace Crossing Split (EMI Source)', kind: 'line', x1: 77.5, y1: 63, x2: 82.5, y2: 67, active: true, portNumber: 1, z0: 50, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform' },
    ],
    probes: [
      { id: 'pr-emi-top', name: 'Radiated EMI Top (+y)', x: 80, y: 12, color: '#ef4444' },
      { id: 'pr-emi-bot', name: 'Radiated EMI Bottom (−y)', x: 80, y: 118, color: '#f59e0b' },
    ],
    ntffBox: { enabled: true, x: 18, y: 12, w: 124, h: 106 },
    defaultField: 'Ez',
    defaultColormap: 'rdbu',
    labGuide: {
      formulas: [
        { label: 'Slot Antenna Resonance', expr: 'f_slot ≈ c / (2 L_slot √ε_eff) — splits radiate like dipoles!' },
        { label: 'Golden EMC Rule', expr: 'NEVER route high-speed clocks/SPI/USB over a ground split!' },
      ],
      theoryEn:
        'Many engineers mistakenly slice their PCB ground plane into separate "AGND" and "DGND" islands and run an SPI or clock line across the gap. At high frequencies, return current flows directly under the trace — forcing it to detour around the slot turns the gap into a powerful Slot Antenna that fails radiated EMC testing!',
      theoryTr:
        'Birçok tasarımcı kartın toprağını "AGND" ve "DGND" diye ikiye bölüp üstünden SPI/saat hattı geçirir. Yüksek frekansta dönüş akımı yarığın etrafından dolaşmak zorunda kaldığı için bu yarık güçlü bir EMI Yarık Antenine dönüşür ve cihaz EMC testinden kalır!',
      experiments: [
        {
          titleEn: '1. ✓ Unify Ground Plane (Close the EMI Slot!)',
          titleTr: '1. ✓ Ground Düzlemini Birleştir (EMI Yarığını Kapat!)',
          descEn: 'Bridge the split ground plane — watch the radiated EMI waves emerging top and bottom collapse instantly!',
          descTr: 'Bölünmüş ground yarığını tek parça köprüyle kapatın — yukarı ve aşağı yayılan EMI emisyonunun anında kesildiğini görün!',
          action: { label: 'Close Split (Fix EMI!)', labelTr: 'Yarığı Kapat (EMC Düzelt!)', actionType: 'setShapeVisible', shapeId: 'sg-bridge', visible: true },
        },
        {
          titleEn: '2. View Near-Field EMC Radiation Hot-Spot',
          titleTr: '2. Yakın-Alan EMI Sıcak Nokta Haritasını Gör',
          descEn: 'Switch to Intensity view to see bright radiated emission energy blasting out of both ends of the split.',
          descTr: 'Yoğunluk görünümünde yarığın iki ucundan fışkıran EMI emisyon sıcak noktalarını inceleyin.',
          action: { label: 'Show EMI Intensity', labelTr: 'EMI Yoğunluğunu Göster', actionType: 'setField', value: 'Intensity' },
        },
      ],
      quiz: {
        question: 'Why does routing a fast digital clock signal across a gap in the ground plane cause severe radiated EMI?',
        questionTr: 'Hızlı bir dijital saat sinyalini toprak düzlemindeki bir yarığın üzerinden geçirmek neden yüksek ışıyan EMI emisyonuna yol açar?',
        options: [
          'It lowers the board temperature',
          'Return current is forced around the gap, creating a large current loop / radiating slot antenna',
          'Ground copper absorbs DC voltage',
          'It turns FR-4 into steel',
        ],
        optionsTr: [
          'Kart sıcaklığını düşürdüğü için',
          'Dönüş akımı yarığın etrafından dolaşmaya zorlanarak büyük akım halkası ve yarık anteni oluşturduğu için',
          'Toprak bakırı DC voltajı soğurduğu için',
          'FR-4’ü çeliğe dönüştürdüğü için',
        ],
        correctIdx: 1,
        explanation: 'High-frequency return current wants the minimum-inductance path directly under the trace; breaking that path creates a large loop inductance and slot voltage that radiates strongly.',
        explanationTr: 'Yüksek frekanslı dönüş akımı yolun hemen altından dönmek ister; bu yol kesilince oluşan büyük döngü ve yarık voltajı güçlü biçimde EMI yayar.',
      },
    },
  },

  /* ------------------------------------------------------------------------
     9. SI / EMC LAB: OPEN-STUB SIGNAL INTEGRITY REFLECTION & NOTCH!
     ------------------------------------------------------------------------ */
  {
    id: 'si-emc-open-stub',
    category: 'emc',
    title: 'Open-Stub PCB Reflection & Signal Integrity Notch',
    titleTr: 'Açık Uçlu Yol (Stub) Yansıması ve Sinyal Bütünlüğü Çukuru',
    badge: 'SI · Quarter-Wave Stub',
    summary: 'An accidental unterminated T-branch stub on a high-speed 50 Ω PCB trace reflects signals and creates a deep S₂₁ notch whenever L_stub = λg/4!',
    summaryTr: 'Yüksek hızlı 50 Ω hatta bırakılan sonlandırılmamış T-dalı (stub), L_stub = λg/4 frekansında sinyali kısa devre edip yansıtarak keskin S₂₁ çukuru açar!',
    learningGoal: 'Understand stub ringing/notches in high-speed DDR/PCIe/RF lines — and how stub removal restores clean transmission.',
    learningGoalTr: 'DDR/SPI/RF hatlarındaki açık stub çınlamasını ve stub kaldırılınca S₂₁ sinyal kalitesinin nasıl düzeldiğini görün.',
    domain: {
      widthMm: 140,
      heightMm: 92,
      nx: 224,
      ny: 148,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TMz',
      freqGHz: 2.5, // In FR-4 (eps=4.4), lambda_g/4 ≈ 14.3 mm!
      fMinGHz: 1.0,
      fMaxGHz: 5.0,
      courant: 0.98,
    },
    stackup: { enabled: true, materialId: 'fr4', thicknessMm: 1.6, copperThicknessUm: 35, hasGroundPlane: true },
    shapes: [
      { id: 'st-fr4', name: 'FR-4 PCB Substrate', type: 'rect', materialId: 'fr4', x: 16, y: 14, w: 108, h: 64, zBottomMm: 0, zTopMm: 1.6 },
      { id: 'st-main', name: '50 Ω Main High-Speed Trace', type: 'rect', materialId: 'copper', x: 18, y: 52, w: 104, h: 3.4, zBottomMm: 1.6, zTopMm: 1.635 },
      // Accidental open-ended vertical T-stub (L = 16 mm -> deep quarter-wave notch near ~2.2 GHz!)
      { id: 'st-stub', name: '⚠ Unterminated Open Stub (16 mm)', type: 'rect', materialId: 'copper', x: 68, y: 36, w: 3.4, h: 16.5, zBottomMm: 1.6, zTopMm: 1.635, visible: true },
    ],
    ports: [
      { id: 'p1', name: 'Port 1 (Driver TX)', kind: 'line', x1: 20, y1: 52, x2: 20, y2: 55.4, active: true, portNumber: 1, z0: 50, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform' },
      { id: 'p2', name: 'Port 2 (Receiver RX)', kind: 'line', x1: 118, y1: 52, x2: 118, y2: 55.4, active: false, portNumber: 2, z0: 50, amplitude: 0, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform' },
    ],
    probes: [
      { id: 'pr-tip', name: 'Stub Open Tip', x: 69.7, y: 34, color: '#ef4444' },
      { id: 'pr-rx', name: 'Receiver Input', x: 115, y: 53.7, color: '#22c55e' },
    ],
    ntffBox: { enabled: true, x: 12, y: 10, w: 116, h: 72 },
    defaultField: 'Ez',
    defaultColormap: 'rdbu',
    labGuide: {
      formulas: [
        { label: 'Quarter-Wave Notch', expr: 'f_notch = c / (4 L_stub √ε_eff) — Open turns into Short!' },
        { label: 'Input Impedance of Open Stub', expr: 'Z_stub = −j Z₀ cot(β L) → 0 Ω at L = λ/4' },
      ],
      theoryEn:
        'An open-circuited stub branching off a high-speed bus looks harmless at DC — but at the frequency where its length reaches λ/4, transmission-line impedance inversion turns the open tip into a dead short circuit right on the main bus, reflecting the signal and radiating EMI!',
      theoryTr:
        'Hızlı bir veri yolundan ayrılan açık uçlu kısa dal (stub) DC’de zararsız görünür; ancak uzunluğu λ/4’e ulaştığı frekansta açık uç ana hat üzerinde tam bir kısa devreye dönüşerek sinyali geri yansıtır ve EMI yayar!',
      experiments: [
        {
          titleEn: '1. ✓ Remove Open Stub (Clean 50 Ω Line!)',
          titleTr: '1. ✓ Açık Stub’ı Kaldır (Temiz 50 Ω Hat!)',
          descEn: 'Toggle off the unterminated stub and compare S₂₁ & S₁₁ on the VNA — reflections vanish!',
          descTr: 'Sonlandırılmamış stub’ı kapatıp VNA’da S₂₁ ve S₁₁’i karşılaştırın — yansıma çukuru kaybolur!',
          action: { label: 'Toggle Open Stub', labelTr: 'Stub Aç / Kapat', actionType: 'setShapeVisible', shapeId: 'st-stub', visible: true },
        },
        {
          titleEn: '2. Measure Quarter-Wave S₂₁ Notch on VNA',
          titleTr: '2. VNA’da Çeyrek Dalga S₂₁ Çukurunu Ölç',
          descEn: 'Run a 1–5 GHz VNA sweep to spot the stub notch frequency.',
          descTr: '1–5 GHz VNA taraması yaparak stub çukur frekansını tespit edin.',
          action: { label: 'Run 2-Port VNA', labelTr: '2-Port VNA Çalıştır', actionType: 'runVna' },
        },
      ],
      quiz: {
        question: 'At the frequency where an open-circuited PCB stub has electrical length λ/4, what impedance does it present to the main transmission line?',
        questionTr: 'Açık uçlu bir PCB stub uzunluğu λ/4 olduğunda ana iletim hattına nasıl bir empedans gösterir?',
        options: ['Infinite open circuit', 'Near-zero short circuit (killing S₂₁!)', 'Pure 50 Ω match', 'Pure 1 kΩ resistor'],
        optionsTr: ['Sonsuz açık devre', 'Sıfıra yakın kısa devre (S₂₁ sinyalini öldürür!)', 'Tam 50 Ω uyum', 'Saf 1 kΩ direnç'],
        correctIdx: 1,
        explanation: 'Z_in = −j Z₀ cot(π/2) = 0 Ω! A quarter-wave section inverts an open circuit into a short circuit, creating a sharp signal-integrity notch.',
        explanationTr: 'Z_in = −j Z₀ cot(π/2) = 0 Ω! Çeyrek dalga hattı açık devreyi kısa devreye çevirerek keskin bir sinyal kaybı çukuru oluşturur.',
      },
    },
  },

  /* ------------------------------------------------------------------------
     10. 2.4 GHz INSET-FED MICROSTRIP PATCH ANTENNA (FR-4)
     ------------------------------------------------------------------------ */
  {
    id: 'patch-24ghz-fr4',
    category: 'antenna',
    title: '2.4 GHz Inset-Fed Patch Antenna (FR-4)',
    titleTr: '2.4 GHz Girintili Mikroşerit Patch Anten (FR-4)',
    badge: '2.4 GHz · Wi-Fi / BLE',
    summary: 'Classic 50 Ω inset-fed rectangular microstrip patch on 1.6 mm FR-4 (εr = 4.4) with real 2D & 3D FDTD radiation.',
    summaryTr: '1.6 mm FR-4 (εr = 4.4) üzerinde 50 Ω girintili beslemeli klasik mikroşerit patch anten; gerçek 2B ve 3B FDTD analizi.',
    learningGoal: 'Understand TM10 cavity resonance, fringing fields, inset impedance matching, and broadside radiation.',
    learningGoalTr: 'TM10 kavite rezonansı, kenar saçaklanma alanları, girintili empedans uyumlama ve geniş yüzey ışıması.',
    domain: {
      widthMm: 140,
      heightMm: 110,
      nx: 220,
      ny: 170,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TMz',
      freqGHz: 2.45,
      fMinGHz: 1.8,
      fMaxGHz: 3.2,
      courant: 0.98,
    },
    stackup: {
      enabled: true,
      materialId: 'fr4',
      thicknessMm: 1.6,
      copperThicknessUm: 35,
      hasGroundPlane: true,
    },
    shapes: [
      { id: 'sub-fr4', name: 'FR-4 Substrate (1.6 mm)', type: 'rect', materialId: 'fr4', x: 24, y: 18, w: 92, h: 74, zBottomMm: 0, zTopMm: 1.6 },
      { id: 'patch-cu', name: 'Radiating Patch (29.2×38.0 mm)', type: 'rect', materialId: 'copper', x: 64, y: 36, w: 29.2, h: 38.0, zBottomMm: 1.6, zTopMm: 1.635 },
      { id: 'notch-t', name: 'Inset Slot (Upper)', type: 'rect', materialId: 'fr4', x: 63.8, y: 51.8, w: 9.0, h: 1.7, zBottomMm: 1.6, zTopMm: 1.635 },
      { id: 'notch-b', name: 'Inset Slot (Lower)', type: 'rect', materialId: 'fr4', x: 63.8, y: 56.5, w: 9.0, h: 1.7, zBottomMm: 1.6, zTopMm: 1.635 },
      { id: 'feed-50', name: '50 Ω Microstrip Feed (W=3.0 mm)', type: 'rect', materialId: 'copper', x: 26, y: 53.5, w: 47.0, h: 3.0, zBottomMm: 1.6, zTopMm: 1.635 },
    ],
    ports: [
      { id: 'p1', name: 'Port 1 (50 Ω SMA)', kind: 'line', x1: 27, y1: 53.5, x2: 27, y2: 56.5, active: true, portNumber: 1, z0: 50, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform' },
    ],
    probes: [
      { id: 'pr1', name: 'Radiating Edge', x: 96, y: 42, color: '#38bdf8' },
      { id: 'pr2', name: 'Far-Field Axis', x: 118, y: 68, color: '#f59e0b' },
    ],
    ntffBox: { enabled: true, x: 18, y: 12, w: 104, h: 86 },
    defaultField: 'Ez',
    defaultColormap: 'rdbu',
    labGuide: {
      formulas: [
        { label: 'Patch Length', expr: 'L ≈ c / (2 f₀ √ε_eff) − 2ΔL' },
        { label: 'Inset Depth', expr: 'R_in(y₀) = R_edge · cos²(π y₀ / L) = 50 Ω' },
        { label: 'Free-Space λ₀', expr: 'λ₀ = c / 2.45 GHz ≈ 122.4 mm' },
      ],
      theoryEn:
        'A rectangular patch acts as a half-wavelength open-ended resonant cavity (TM10 mode). Electromagnetic energy radiates predominantly from the fringing electric fields at the two opposite radiating slots along the length L. Because the edge impedance is high (~230 Ω), an inset feed of depth y₀ steps the input impedance down to 50 Ω.',
      theoryTr:
        'Dikdörtgen patch anten, yarım dalga boylu açık uçlu bir rezonans kavitesi (TM10 modu) gibi davranır. Elektromanyetik enerji ağırlıklı olarak L uzunluğunun iki ucundaki saçaklanma (fringing) alanlarından ışır. Kenar empedansı yüksek (~230 Ω) olduğundan y₀ derinliğindeki girintili besleme ile 50 Ω uyumu sağlanır.',
      experiments: [
        {
          titleEn: '1. Measure S₁₁ & Smith Chart Match',
          titleTr: '1. S₁₁ ve Smith Chart Uyumunu Ölç',
          descEn: 'Run a calibrated VNA sweep from 1.8 to 3.2 GHz to observe the reflection dip and input impedance trajectory.',
          descTr: '1.8–3.2 GHz arası kalibre VNA taraması çalıştırarak yansıma çukurunu ve giriş empedansını inceleyin.',
          action: { label: 'Run VNA Sweep', labelTr: 'VNA Taramasını Başlat', actionType: 'runVna' },
        },
        {
          titleEn: '2. Solve True 3D Volumetric Maxwell FDTD',
          titleTr: '2. Gerçek 3B Hacimsel Maxwell FDTD Çöz',
          descEn: 'Open the 3D Viewport and run the 3D Yee-grid solver to see the actual copper-plane TM10 standing wave & 3D radiation lobe.',
          descTr: '3B Görünümü açıp gerçek 3B FDTD çözücüyü çalıştırarak bakır düzlemindeki TM10 duran dalgasını ve 3B ışıma lobunu görün.',
          action: { label: 'Run 3D Solver', labelTr: '3B Çözücüyü Çalıştır', actionType: 'run3d' },
        },
        {
          titleEn: '3. Sweep Patch Length L to Tune Resonance',
          titleTr: '3. Rezonansı Ayarlamak İçin Patch Uzunluğunu Tara',
          descEn: 'Run a parametric sweep over patch length to watch the resonant frequency shift inversely with L.',
          descTr: 'Patch uzunluğu üzerinde parametrik tarama yaparak rezonans frekansının L ile ters orantılı kayışını gözlemleyin.',
          action: { label: 'Open Parametric Sweep', labelTr: 'Parametrik Taramayı Aç', actionType: 'openSweep' },
        },
      ],
      quiz: {
        question: 'If you increase the physical patch length L by 10%, what happens to the resonant frequency f₀?',
        questionTr: 'Patch antenin fiziksel uzunluğu L %10 artırılırsa rezonans frekansı f₀ nasıl değişir?',
        options: ['Increases by ~10%', 'Decreases by ~9%', 'Stays unchanged (depends only on W)', 'Doubles'],
        optionsTr: ['Yaklaşık %10 artar', 'Yaklaşık %9 azalır', 'Değişmez (yalnızca W belirler)', 'İki katına çıkar'],
        correctIdx: 1,
        explanation: 'Since L_eff ≈ λ_g / 2 = c / (2 f₀ √ε_eff), resonant frequency is inversely proportional to length L.',
        explanationTr: 'L_eff ≈ λ_g / 2 = c / (2 f₀ √ε_eff) olduğundan rezonans frekansı L uzunluğu ile ters orantılıdır.',
      },
    },
  },

  /* ------------------------------------------------------------------------
     2. 5.8 GHz ROGERS RO4003C PATCH ANTENNA
     ------------------------------------------------------------------------ */
  {
    id: 'patch-58ghz-rogers',
    category: 'antenna',
    title: '5.8 GHz Low-Loss Patch (Rogers RO4003C)',
    titleTr: '5.8 GHz Düşük Kayıplı Patch (Rogers RO4003C)',
    badge: '5.8 GHz · ISM / Drone',
    summary: 'Compact 5.8 GHz patch antenna on low-loss Rogers RO4003C (εr = 3.55, h = 0.813 mm, tanδ = 0.0027) for FPV & 5GHz Wi-Fi.',
    summaryTr: 'Düşük kayıplı Rogers RO4003C (εr = 3.55, h = 0.813 mm) üzerinde kompakt 5.8 GHz ISM bandı patch anten.',
    learningGoal: 'Compare high-frequency Rogers substrates (low tanδ) against standard FR-4.',
    learningGoalTr: 'Yüksek frekansta düşük kayıplı Rogers alttaş ile standart FR-4 farkını karşılaştırın.',
    domain: {
      widthMm: 80,
      heightMm: 64,
      nx: 220,
      ny: 176,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TMz',
      freqGHz: 5.8,
      fMinGHz: 4.5,
      fMaxGHz: 7.2,
      courant: 0.98,
    },
    stackup: {
      enabled: true,
      materialId: 'ro4003c',
      thicknessMm: 0.813,
      copperThicknessUm: 35,
      hasGroundPlane: true,
    },
    shapes: [
      { id: 'sub-ro', name: 'Rogers RO4003C (0.813 mm)', type: 'rect', materialId: 'ro4003c', x: 14, y: 10, w: 52, h: 44, zBottomMm: 0, zTopMm: 0.813 },
      { id: 'patch-58', name: '5.8 GHz Patch (13.3×17.1 mm)', type: 'rect', materialId: 'copper', x: 37, y: 23.45, w: 13.3, h: 17.1, zBottomMm: 0.813, zTopMm: 0.848 },
      { id: 'n-top', name: 'Inset Notch Upper', type: 'rect', materialId: 'ro4003c', x: 36.8, y: 30.2, w: 4.1, h: 0.9, zBottomMm: 0.813, zTopMm: 0.848 },
      { id: 'n-bot', name: 'Inset Notch Lower', type: 'rect', materialId: 'ro4003c', x: 36.8, y: 32.9, w: 4.1, h: 0.9, zBottomMm: 0.813, zTopMm: 0.848 },
      { id: 'feed-58', name: '50 Ω Microstrip Feed (W=1.8 mm)', type: 'rect', materialId: 'copper', x: 15, y: 31.1, w: 26.1, h: 1.8, zBottomMm: 0.813, zTopMm: 0.848 },
    ],
    ports: [
      { id: 'p1', name: 'Port 1 (50 Ω Feed)', kind: 'line', x1: 16, y1: 31.1, x2: 16, y2: 32.9, active: true, portNumber: 1, z0: 50, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform' },
    ],
    probes: [
      { id: 'pr1', name: 'Far Edge Probe', x: 64, y: 32, color: '#fbbf24' },
    ],
    ntffBox: { enabled: true, x: 10, y: 7, w: 60, h: 50 },
    defaultField: 'Ez',
    defaultColormap: 'rdbu',
    labGuide: {
      formulas: [
        { label: 'Dielectric Loss', expr: 'α_d = 27.3 · (ε_r / √ε_eff) · ((ε_eff − 1)/(ε_r − 1)) · tanδ / λ₀' },
        { label: '5.8 GHz λ₀', expr: 'λ₀ = 51.7 mm  →  L_patch ≈ 13.3 mm' },
      ],
      theoryEn:
        'At 5.8 GHz, ordinary FR-4 exhibits high dielectric loss (tanδ ≈ 0.02) and unpredictable permittivity. Switching to Rogers RO4003C (tanδ = 0.0027) cuts dielectric attenuation by ~7×, dramatically improving radiation efficiency and gain.',
      theoryTr:
        '5.8 GHz frekansında standart FR-4 yüksek dielektrik kaybı (tanδ ≈ 0.02) gösterir. Rogers RO4003C (tanδ = 0.0027) alttaşa geçmek dielektrik kayıplarını ~7 kat azaltarak ışıma verimini ve kazancı belirgin biçimde artırır.',
      experiments: [
        {
          titleEn: '1. Launch 3D Radiation & Stackup View',
          titleTr: '1. 3B Işıma ve Katman Görünümünü Aç',
          descEn: 'Inspect the thinner 0.813 mm Rogers laminate stackup and compute the 3D hemispherical radiation lobe.',
          descTr: '0.813 mm ince Rogers laminat yapısını inceleyip 3B yarım-küresel ışıma lobunu hesaplayın.',
          action: { label: 'Run 3D Full-Wave', labelTr: '3B Tam Dalga Çalıştır', actionType: 'run3d' },
        },
        {
          titleEn: '2. Synthesize Custom Frequency Patch',
          titleTr: '2. Özel Frekans İçin Patch Sentezle',
          descEn: 'Open the RF Synthesizer to auto-generate a patch for 10 GHz X-Band or 2.4 GHz on RT/duroid 5880.',
          descTr: 'RF Sentezleyiciyi açarak 10 GHz veya RT/duroid 5880 için tek tıkla yeni patch oluşturun.',
          action: { label: 'Open RF Synthesizer', labelTr: 'RF Sentezleyiciyi Aç', actionType: 'openCalc' },
        },
      ],
      quiz: {
        question: 'Why is Rogers RO4003C preferred over FR-4 for 5.8–24 GHz antennas?',
        questionTr: '5.8–24 GHz antenlerde FR-4 yerine neden Rogers RO4003C tercih edilir?',
        options: ['Higher loss tangent', '~7× lower loss tangent & stable εr', 'Higher copper resistance', 'It blocks RF waves'],
        optionsTr: ['Daha yüksek kayıp tanjantı', 'Yaklaşık 7 kat daha düşük kayıp tanjantı ve kararlı εr', 'Daha yüksek bakır direnci', 'RF dalgalarını engellemesi'],
        correctIdx: 1,
        explanation: 'Lower tanδ (0.0027 vs 0.02) reduces heat dissipation inside the substrate, keeping antenna efficiency high above 5 GHz.',
        explanationTr: 'Düşük tanδ (0.0027 vs 0.02) alttaş içindeki ısı kaybını azaltır ve 5 GHz üzerinde yüksek anten verimi sağlar.',
      },
    },
  },

  /* ------------------------------------------------------------------------
     3. HALF-WAVE DIPOLE ANTENNA (2.4 GHz)
     ------------------------------------------------------------------------ */
  {
    id: 'dipole-halfwave',
    category: 'antenna',
    title: 'Half-Wave Dipole Antenna (2.4 GHz)',
    titleTr: 'Yarım Dalga Dipol Anten (2.4 GHz)',
    badge: 'λ/2 · Reference Antenna',
    summary: 'Center-fed λ/2 metallic dipole in free space demonstrating textbook figure-8 E-plane radiation & 2.15 dBi directivity.',
    summaryTr: 'Serbest uzayda merkezden beslemeli λ/2 metal dipol; klasik 8-şekilli ışıma örüntüsü ve 2.15 dBi yönlülük.',
    learningGoal: 'Observe standing-wave radiation nulls along the dipole axis and peak broadside radiation.',
    learningGoalTr: 'Dipol ekseni boyunca ışıma sıfırlarını (null) ve dik yönde maksimum ışıma loblarını gözlemleyin.',
    domain: {
      widthMm: 280,
      heightMm: 220,
      nx: 220,
      ny: 172,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TEz',
      freqGHz: 2.4,
      fMinGHz: 1.2,
      fMaxGHz: 3.8,
      courant: 0.98,
    },
    stackup: { enabled: false, materialId: 'air', thicknessMm: 0, copperThicknessUm: 35, hasGroundPlane: false },
    shapes: [
      { id: 'dip-top', name: 'Upper Dipole Arm (29.5 mm)', type: 'rect', materialId: 'pec', x: 138.2, y: 78.5, w: 3.6, h: 29.5 },
      { id: 'dip-bot', name: 'Lower Dipole Arm (29.5 mm)', type: 'rect', materialId: 'pec', x: 138.2, y: 112.0, w: 3.6, h: 29.5 },
    ],
    ports: [
      { id: 'p1', name: 'Center Feed Gap', kind: 'line', x1: 138.5, y1: 110.0, x2: 141.5, y2: 110.0, active: true, portNumber: 1, z0: 73, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform', feedField: 'Ey' },
    ],
    probes: [
      { id: 'pr-broad', name: 'Broadside (0°)', x: 215, y: 110, color: '#38bdf8' },
      { id: 'pr-end', name: 'End-Fire (90°)', x: 140, y: 38, color: '#f43f5e' },
    ],
    ntffBox: { enabled: true, x: 75, y: 45, w: 130, h: 130 },
    defaultField: 'Ez',
    defaultColormap: 'rdbu',
    labGuide: {
      formulas: [
        { label: 'Resonant Length', expr: 'L ≈ 0.48 · λ₀ = 0.48 × 125 mm ≈ 60 mm' },
        { label: 'Input Impedance', expr: 'Z_in ≈ 73 + j42.5 Ω (exact λ/2) → 73 Ω at 0.48 λ' },
        { label: 'Directivity', expr: 'D = 1.64 (2.15 dBi)' },
      ],
      theoryEn:
        'The half-wave dipole is the fundamental benchmark of antenna engineering. Because total length is ~λ/2, current peaks at the center feed gap and drops to zero at both tips, radiating symmetrically in the broadside plane.',
      theoryTr:
        'Yarım dalga dipol, anten mühendisliğinin temel referansıdır. Toplam uzunluk ~λ/2 olduğundan akım besleme noktasında maksimum, uçlarda sıfır olur ve dik düzlemde simetrik ışıma yapar.',
      experiments: [
        {
          titleEn: '1. Inspect NTFF Polar Radiation Pattern',
          titleTr: '1. NTFF Kutupsal Işıma Örüntüsünü İncele',
          descEn: 'Switch the right dock to the Radiation tab after ~150 steps to inspect the far-field polar cut and directivity.',
          descTr: '~150 adım sonra sağ panelde Işıma sekmesine geçip uzak alan kutupsal grafiğini ve yönlülüğü inceleyin.',
          action: { label: 'Open 3D Lobe View', labelTr: '3B Işıma Lobunu Aç', actionType: 'open3d' },
        },
        {
          titleEn: '2. Run Broadband VNA Impedance Sweep',
          titleTr: '2. Geniş Bant VNA Empedans Taraması',
          descEn: 'Measure S₁₁ from 1.2–3.8 GHz and locate the fundamental λ/2 resonance on the Smith Chart.',
          descTr: '1.2–3.8 GHz arası S₁₁ ölçerek temel λ/2 rezonansını Smith Chart üzerinde görün.',
          action: { label: 'Run VNA Sweep', labelTr: 'VNA Taramasını Başlat', actionType: 'runVna' },
        },
      ],
      quiz: {
        question: 'What is the theoretical directivity of an ideal lossless half-wave dipole in free space?',
        questionTr: 'Serbest uzayda ideal kayıpsız bir yarım dalga dipolün teorik yönlülüğü nedir?',
        options: ['0 dBi (isotropic)', '2.15 dBi', '6.0 dBi', '12.0 dBi'],
        optionsTr: ['0 dBi (izotropik)', '2.15 dBi', '6.0 dBi', '12.0 dBi'],
        correctIdx: 1,
        explanation: 'A half-wave dipole concentrates power away from its axis, yielding D = 1.64 = 10 log₁₀(1.64) = 2.15 dBi.',
        explanationTr: 'Yarım dalga dipol ekseni boyunca ışıma yapmadığı için gücü dik düzleme odaklar: D = 1.64 = 2.15 dBi.',
      },
    },
  },

  /* ------------------------------------------------------------------------
     4. 3-ELEMENT YAGI-UDA DIRECTIONAL ANTENNA
     ------------------------------------------------------------------------ */
  {
    id: 'yagi-uda-3el',
    category: 'antenna',
    title: '3-Element Yagi-Uda Directional Antenna',
    titleTr: '3 Elemanlı Yagi-Uda Yönlü Anten',
    badge: 'High-Gain · Parasitic Array',
    summary: 'Reflector + driven element + parasitic director producing a strong forward directional beam with high Front-to-Back ratio.',
    summaryTr: 'Yansıtıcı + sürülen eleman + yönlendirici ile yüksek ön-arka oranına sahip tek yönlü yüksek kazançlı anten.',
    learningGoal: 'See how passive parasitic conductors reshape omnidirectional waves into a focused end-fire beam.',
    learningGoalTr: 'Pasif parazitik iletkenlerin dalgayı nasıl tek yönde odaklanmış bir huzmeye dönüştürdüğünü gözlemleyin.',
    domain: {
      widthMm: 260,
      heightMm: 200,
      nx: 220,
      ny: 170,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TEz',
      freqGHz: 3.0,
      fMinGHz: 2.0,
      fMaxGHz: 4.2,
      courant: 0.98,
    },
    stackup: { enabled: false, materialId: 'air', thicknessMm: 0, copperThicknessUm: 35, hasGroundPlane: false },
    shapes: [
      // Reflector (inductive ~0.52 λ placed −0.22 λ behind driven element)
      { id: 'yagi-ref', name: 'Reflector (0.52 λ)', type: 'rect', materialId: 'pec', x: 76, y: 74, w: 3.0, h: 52 },
      // Driven dipole arms (centered at x=98)
      { id: 'yagi-d1', name: 'Driven Element (Upper)', type: 'rect', materialId: 'pec', x: 98, y: 78, w: 3.0, h: 20.5 },
      { id: 'yagi-d2', name: 'Driven Element (Lower)', type: 'rect', materialId: 'pec', x: 98, y: 101.5, w: 3.0, h: 20.5 },
      // Capacitive directors guiding forward end-fire wave along +x (0°)
      { id: 'yagi-dir1', name: 'Director 1 (0.32 λ)', type: 'rect', materialId: 'pec', x: 120, y: 84, w: 3.0, h: 32 },
      { id: 'yagi-dir2', name: 'Director 2 (0.30 λ)', type: 'rect', materialId: 'pec', x: 144, y: 85, w: 3.0, h: 30 },
    ],
    ports: [
      { id: 'p1', name: 'Driven Feed Point', kind: 'line', x1: 98, y1: 100, x2: 101, y2: 100, active: true, portNumber: 1, z0: 50, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform', feedField: 'Ey' },
    ],
    probes: [
      { id: 'pr-fwd', name: 'Forward Beam (+x)', x: 210, y: 100, color: '#22c55e' },
      { id: 'pr-bwd', name: 'Back Lobe (-x)', x: 32, y: 100, color: '#ef4444' },
    ],
    ntffBox: { enabled: true, x: 48, y: 40, w: 140, h: 120 },
    defaultField: 'Ez',
    defaultColormap: 'rdbu',
    labGuide: {
      formulas: [
        { label: 'Reflector', expr: 'L_ref ≈ 0.55 λ (inductive) at −0.22 λ' },
        { label: 'Directors', expr: 'L_dir ≈ 0.42 λ (capacitive) at +0.22 λ' },
      ],
      theoryEn:
        'Only ONE element in a Yagi-Uda antenna is connected to the feed! Mutual electromagnetic coupling induces currents in the longer reflector (lagging phase → cancels backward wave) and shorter directors (leading phase → reinforces forward wave).',
      theoryTr:
        'Yagi-Uda antende yalnızca TEK bir eleman kaynağa bağlıdır! Karşılıklı kuplaj ile daha uzun yansıtıcı (geri dalgayı söndürür) ve daha kısa yönlendiriciler (ileri dalgayı güçlendirir) üzerinde akım indüklenir.',
      experiments: [
        {
          titleEn: '1. Compare Forward vs Back Probe Amplitudes',
          titleTr: '1. İleri ve Geri Prob Genliklerini Karşılaştır',
          descEn: 'Switch field view to Poynting Power Flux |S| to immediately see energy beaming cleanly to the right (+x).',
          descTr: 'Alan görünümünü Poynting Güç Akısı |S| moduna alarak enerjinin sağa (+x) odaklandığını görün.',
          action: { label: 'Show Poynting |S|', labelTr: 'Poynting |S| Göster', actionType: 'setField', value: 'Poynting' },
        },
        {
          titleEn: '2. View 3D Directional Radiation Beam',
          titleTr: '2. 3B Yönlü Işıma Huzmesini Gör',
          descEn: 'Inspect the asymmetric forward main lobe and Front-to-Back (F/B) ratio in the 3D Viewport.',
          descTr: '3B Görünümde ileri ana lobu ve Ön/Arka (F/B) oranını inceleyin.',
          action: { label: 'Open 3D Viewport', labelTr: '3B Görünümü Aç', actionType: 'open3d' },
        },
      ],
      quiz: {
        question: 'In a Yagi-Uda antenna, how does the length of a Director compare to the Driven element?',
        questionTr: 'Yagi-Uda antende yönlendirici (director) elemanın uzunluğu sürülen elemana göre nasıldır?',
        options: ['Longer than the driven element', 'Shorter than the driven element', 'Exactly double the driven element', 'Must be connected by a coax cable'],
        optionsTr: ['Sürülen elemandan daha uzundur', 'Sürülen elemandan daha kısadır', 'Sürülen elemanın iki katıdır', 'Koaksiyel kabloyla bağlanmalıdır'],
        correctIdx: 1,
        explanation: 'Directors are ~5–10% shorter (capacitive impedance), giving them a leading phase that guides the wave forward.',
        explanationTr: 'Yönlendiriciler ~%5–10 daha kısadır (kapasitif empedans), bu faz farkı dalgayı ileri yönde yönlendirir.',
      },
    },
  },

  /* ------------------------------------------------------------------------
     5. 4-ELEMENT STEERABLE PHASED ARRAY (5G / RADAR BEAM STEERING!)
     ------------------------------------------------------------------------ */
  {
    id: 'phased-array-4el',
    category: 'antenna',
    title: '4-Element Steerable Phased Array (5G / Radar)',
    titleTr: '4 Elemanlı Faz Dizili Anten (5G / Radar Huzme Yönlendirme)',
    badge: 'Live Beam Steering!',
    summary: 'Electronically steer a focused RF beam from −50° to +50° in real time with zero moving parts using progressive phase shift Δφ.',
    summaryTr: 'Hiçbir hareketli parça olmadan faz kayması Δφ ile odaklanmış RF huzmesini −50° ile +50° arasında canlı yönlendirin.',
    learningGoal: 'Master Array Factor physics: θ₀ = arcsin(Δφ · λ / (2π d)) and grating lobe limits.',
    learningGoalTr: 'Dizi Faktörü fiziği: θ₀ = arcsin(Δφ · λ / (2π d)) ve elektronik huzme yönlendirme.',
    domain: {
      widthMm: 220,
      heightMm: 180,
      nx: 220,
      ny: 180,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TMz',
      freqGHz: 6.0, // lambda = 50 mm -> d = lambda/2 = 25 mm!
      fMinGHz: 4.5,
      fMaxGHz: 7.5,
      courant: 0.98,
    },
    stackup: { enabled: false, materialId: 'air', thicknessMm: 0, copperThicknessUm: 35, hasGroundPlane: false },
    shapes: [
      // Metallic backing ground reflector behind array so beam steers purely into +x hemisphere!
      { id: 'arr-gnd', name: 'Ground Reflector Plate (λ/4 behind)', type: 'rect', materialId: 'pec', x: 34, y: 26, w: 4, h: 128 },
    ],
    ports: [
      { id: 'arr-1', name: 'Element 1', kind: 'point', x1: 46.5, y1: 52.5, x2: 46.5, y2: 52.5, active: true, portNumber: 1, z0: 50, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform' },
      { id: 'arr-2', name: 'Element 2', kind: 'point', x1: 46.5, y1: 77.5, x2: 46.5, y2: 77.5, active: true, portNumber: 2, z0: 50, amplitude: 1.0, phaseDeg: 60, waveform: 'cw', modeProfile: 'uniform' },
      { id: 'arr-3', name: 'Element 3', kind: 'point', x1: 46.5, y1: 102.5, x2: 46.5, y2: 102.5, active: true, portNumber: 3, z0: 50, amplitude: 1.0, phaseDeg: 120, waveform: 'cw', modeProfile: 'uniform' },
      { id: 'arr-4', name: 'Element 4', kind: 'point', x1: 46.5, y1: 127.5, x2: 46.5, y2: 127.5, active: true, portNumber: 4, z0: 50, amplitude: 1.0, phaseDeg: 180, waveform: 'cw', modeProfile: 'uniform' },
    ],
    probes: [
      { id: 'pr-0', name: 'Broadside (0°)', x: 175, y: 90, color: '#38bdf8' },
      { id: 'pr-steer', name: 'Steered (+30°)', x: 165, y: 40, color: '#f59e0b' },
    ],
    ntffBox: { enabled: true, x: 24, y: 18, w: 110, h: 144 },
    phasedArray: {
      enabled: true,
      steeringDeg: 20,
      spacingLambda: 0.5,
      elementPortIds: ['arr-1', 'arr-2', 'arr-3', 'arr-4'],
    },
    defaultField: 'Ez',
    defaultColormap: 'rdbu',
    labGuide: {
      formulas: [
        { label: 'Progressive Phase', expr: 'Δφ = −k₀ d sin(θ₀) = −360° · (d/λ) · sin(θ₀)' },
        { label: 'Array Factor', expr: 'AF(θ) = sin(N ψ / 2) / (N sin(ψ / 2))' },
        { label: 'Grating Lobe Limit', expr: 'd ≤ λ / 2 prevents spurious secondary beams' },
      ],
      theoryEn:
        '5G base stations, Starlink terminals, and AESA radars steer beams in microseconds without rotating a dish. By spacing N = 4 elements by d = λ/2 (25 mm at 6 GHz) and applying a progressive phase shift Δφ, wavefronts interfere constructively exclusively along angle θ₀.',
      theoryTr:
        '5G baz istasyonları, uydu terminalleri ve AESA radarlar çanağı döndürmeden mikrosaniyeler içinde huzme yönlendirir. d = λ/2 (6 GHz’de 25 mm) aralıklı 4 elemana kademeli Δφ faz kayması uygulandığında dalga cepheleri yalnızca θ₀ açısında yapıcı girişim oluşturur.',
      experiments: [
        {
          titleEn: '1. Steer Beam to 0° (Broadside)',
          titleTr: '1. Huzmeyi 0° (Dik) Yönlendir',
          descEn: 'Set Δφ = 0° so all 4 elements fire in phase and aim straight ahead.',
          descTr: 'Δφ = 0° yaparak tüm 4 elemanın eş fazlı düz ileri ışımasını izleyin.',
          action: { label: 'Steer to 0°', labelTr: '0° Yönlendir', actionType: 'setSteering', value: 0 },
        },
        {
          titleEn: '2. Steer Beam to +35° Electronically',
          titleTr: '2. Huzmeyi +35° Elektronik Yönlendir',
          descEn: 'Watch the planar wavefront tilt upward live in Maxwell FDTD and check the updated Polar Pattern!',
          descTr: 'Düzlem dalga cephesinin canlı olarak yukarı eğildiğini ve Kutupsal Örüntünün kaydığını izleyin!',
          action: { label: 'Steer to +35°', labelTr: '+35° Yönlendir', actionType: 'setSteering', value: 35 },
        },
        {
          titleEn: '3. Steer Beam to −35° (Opposite Quadrant)',
          titleTr: '3. Huzmeyi −35° Yönlendir',
          descEn: 'Reverse the progressive phase gradient to sweep the radar beam downward.',
          descTr: 'Faz gradyanını ters çevirerek radar huzmesini aşağı tarayın.',
          action: { label: 'Steer to −35°', labelTr: '−35° Yönlendir', actionType: 'setSteering', value: -35 },
        },
      ],
      quiz: {
        question: 'For d = λ/2 element spacing, what progressive phase shift Δφ steers the main beam to θ₀ = 30°?',
        questionTr: 'd = λ/2 eleman aralığı için ana huzmeyi θ₀ = 30° açısına yönlendirmek üzere Δφ kaç derece olmalıdır?',
        options: ['30°', '60°', '90°', '180°'],
        optionsTr: ['30°', '60°', '90°', '180°'],
        correctIdx: 2,
        explanation: '|Δφ| = 360° × (0.5) × sin(30°) = 180° × 0.5 = 90° between adjacent elements.',
        explanationTr: '|Δφ| = 360° × (0.5) × sin(30°) = 180° × 0.5 = 90° faz farkı gerekir.',
      },
    },
  },

  /* ------------------------------------------------------------------------
     6. X-BAND PYRAMIDAL HORN ANTENNA (10 GHz)
     ------------------------------------------------------------------------ */
  {
    id: 'horn-xband-10ghz',
    category: 'antenna',
    title: 'X-Band Pyramidal Horn Antenna (10 GHz)',
    titleTr: 'X-Band Piramidal Horn Anten (10 GHz)',
    badge: '10 GHz · Aperture Antenna',
    summary: 'WR-90 waveguide flared smoothly into a high-directivity aperture horn matching waveguide impedance to free space.',
    summaryTr: 'WR-90 dalga kılavuzunun serbest uzaya yumuşak empedans geçişi yapan yüksek yönlülüklü horn anten.',
    learningGoal: 'Understand smooth impedance tapering from guided TE10 wave to free-space beam.',
    learningGoalTr: 'Kılavuzlanmış TE10 dalgasından serbest uzay huzmesine yumuşak empedans geçişini kavrayın.',
    domain: {
      widthMm: 180,
      heightMm: 130,
      nx: 240,
      ny: 174,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TMz',
      freqGHz: 10.0,
      fMinGHz: 7.0,
      fMaxGHz: 13.0,
      courant: 0.98,
    },
    stackup: { enabled: false, materialId: 'air', thicknessMm: 0, copperThicknessUm: 35, hasGroundPlane: false },
    shapes: [
      // Upper WR-90 feed wall (extends cleanly into left CPML matched feed) + flared horn blade
      {
        id: 'horn-top',
        name: 'Upper Horn Wall (PEC)',
        type: 'polygon',
        materialId: 'pec',
        points: [
          { x: 0, y: 50 },
          { x: 54, y: 50 },
          { x: 96, y: 26 },
          { x: 98, y: 29.5 },
          { x: 55, y: 53.5 },
          { x: 0, y: 53.5 },
        ],
      },
      // Lower WR-90 feed wall + flared horn blade
      {
        id: 'horn-bot',
        name: 'Lower Horn Wall (PEC)',
        type: 'polygon',
        materialId: 'pec',
        points: [
          { x: 0, y: 76.5 },
          { x: 55, y: 76.5 },
          { x: 98, y: 100.5 },
          { x: 96, y: 104 },
          { x: 54, y: 80 },
          { x: 0, y: 80 },
        ],
      },
    ],
    ports: [
      { id: 'p1', name: 'WR-90 TE10 Feed', kind: 'line', x1: 28, y1: 54, x2: 28, y2: 76, active: true, portNumber: 1, z0: 50, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'sin_te10' },
    ],
    probes: [
      { id: 'pr-ap', name: 'Aperture Center', x: 98, y: 65, color: '#38bdf8' },
      { id: 'pr-far', name: 'Main Lobe Axis', x: 155, y: 65, color: '#22c55e' },
    ],
    ntffBox: { enabled: true, x: 46, y: 18, w: 68, h: 94 },
    defaultField: 'Ez',
    defaultColormap: 'rdbu',
    labGuide: {
      formulas: [
        { label: 'Aperture Gain', expr: 'G = η_a · (4π A_phys) / λ₀²' },
        { label: 'WR-90 Feed Width', expr: 'a = 22.86 mm → f_c(TE10) = 6.56 GHz' },
      ],
      theoryEn:
        'An abrupt open-ended waveguide suffers large reflections due to impedance mismatch with free space. Flaring the metallic walls gradually matches the wave impedance while widening the radiating aperture, narrowing the beamwidth and boosting directivity.',
      theoryTr:
        'Açık uçlu bir dalga kılavuzu serbest uzayla empedans uyumsuzluğu yüzünden yüksek yansıma yapar. Metal duvarların kademeli açılması hem empedans uyumu sağlar hem de açıklığı genişleterek yüksek yönlülük üretir.',
      experiments: [
        {
          titleEn: '1. Inspect Broadband X-Band Return Loss (7–13 GHz)',
          titleTr: '1. Geniş Bant X-Band Geri Dönüş Kaybını Ölç (7–13 GHz)',
          descEn: 'Horn antennas are famous for wide impedance bandwidth — verify S₁₁ across the entire X-Band.',
          descTr: 'Horn antenler geniş bantlı yapılarıyla bilinir — tüm X-Band boyunca S₁₁ eğrisini inceleyin.',
          action: { label: 'Run VNA Sweep', labelTr: 'VNA Taramasını Başlat', actionType: 'runVna' },
        },
        {
          titleEn: '2. View Power Flux Beam Collimation',
          titleTr: '2. Güç Akısı Huzme Odaklanmasını İzle',
          descEn: 'Switch to RMS Intensity |E| to see clean spherical-to-collimated wavefront expansion.',
          descTr: 'RMS Yoğunluk |E| moduna geçerek dalga cephesinin açıklıktan çıkışını izleyin.',
          action: { label: 'Show Intensity |E|', labelTr: 'Yoğunluk |E| Göster', actionType: 'setField', value: 'Intensity' },
        },
      ],
      quiz: {
        question: 'Why does a horn antenna have a much narrower beamwidth than an open waveguide?',
        questionTr: 'Horn antenin huzme genişliği neden açık dalga kılavuzuna göre çok daha dardır?',
        options: ['Higher resistance', 'Larger electrical radiating aperture (A/λ²)', 'Lower frequency', 'Dielectric heating'],
        optionsTr: ['Daha yüksek direnç', 'Daha büyük elektriksel ışıma açıklığı (A/λ²)', 'Daha düşük frekans', 'Dielektrik ısınma'],
        correctIdx: 1,
        explanation: 'By Fourier diffraction physics, beamwidth scales inversely with aperture size (HPBW ≈ λ / D).',
        explanationTr: 'Kırınım fiziğine göre huzme genişliği açıklık boyutuyla ters orantılıdır (HPBW ≈ λ / D).',
      },
    },
  },

  /* ------------------------------------------------------------------------
     7. WR-90 RECTANGULAR WAVEGUIDE — TE10 CUTOFF EXPERIMENT!
     ------------------------------------------------------------------------ */
  {
    id: 'wr90-waveguide-cutoff',
    category: 'waveguide',
    title: 'WR-90 Waveguide (TE10 Cutoff Lab)',
    titleTr: 'WR-90 Dikdörtgen Dalga Kılavuzu (TE10 Kesim Deneyi)',
    badge: 'fc = 6.56 GHz · Classic Lab',
    summary: 'Standard X-Band WR-90 waveguide (a = 22.86 mm). Slide frequency above & below fc = 6.56 GHz to witness propagating vs evanescent waves!',
    summaryTr: 'Standart X-Band WR-90 kılavuzu (a = 22.86 mm). Frekansı fc = 6.56 GHz altına/üstüne çekip yayılan ve sönümlenen (evanescent) dalgayı canlı izleyin!',
    learningGoal: 'Experience waveguide dispersion and high-pass TE10 cutoff directly from Maxwell’s equations.',
    learningGoalTr: 'Dalga kılavuzu dispersiyonunu ve yüksek geçiren TE10 kesim frekansını doğrudan Maxwell denklemlerinden gözlemleyin.',
    domain: {
      widthMm: 130,
      heightMm: 52,
      nx: 230,
      ny: 92,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TMz',
      freqGHz: 10.0,
      fMinGHz: 4.5,
      fMaxGHz: 12.5,
      courant: 0.98,
    },
    stackup: { enabled: false, materialId: 'air', thicknessMm: 0, copperThicknessUm: 35, hasGroundPlane: false },
    shapes: [
      // Exact WR-90 internal aperture height: y=14.57 to y=37.43 -> a = 22.86 mm (walls extend into CPML)
      { id: 'wg-top', name: 'WR-90 Upper PEC Wall', type: 'rect', materialId: 'pec', x: 0, y: 0, w: 130, h: 14.57 },
      { id: 'wg-bot', name: 'WR-90 Lower PEC Wall', type: 'rect', materialId: 'pec', x: 0, y: 37.43, w: 130, h: 14.57 },
    ],
    ports: [
      { id: 'p1', name: 'Port 1 (TE10 Input)', kind: 'line', x1: 22, y1: 15.0, x2: 22, y2: 37.0, active: true, portNumber: 1, z0: 50, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'sin_te10' },
      { id: 'p2', name: 'Port 2 (Output Monitor)', kind: 'line', x1: 106, y1: 15.0, x2: 106, y2: 37.0, active: false, portNumber: 2, z0: 50, amplitude: 0, phaseDeg: 0, waveform: 'cw', modeProfile: 'sin_te10' },
    ],
    probes: [
      { id: 'pr-in', name: 'Near Input (x=35mm)', x: 35, y: 26, color: '#38bdf8' },
      { id: 'pr-out', name: 'Near Output (x=100mm)', x: 100, y: 26, color: '#22c55e' },
    ],
    ntffBox: { enabled: false, x: 18, y: 12, w: 94, h: 28 },
    defaultField: 'Ez',
    defaultColormap: 'rdbu',
    labGuide: {
      formulas: [
        { label: 'TE10 Cutoff', expr: 'f_c = c / (2a) = 299.8 / (2 × 22.86) = 6.557 GHz' },
        { label: 'Guide Wavelength', expr: 'λ_g = λ₀ / √(1 − (f_c / f)²)' },
        { label: 'Below Cutoff', expr: 'E(x) ∝ exp(−α x),  α = (2π/c)√(f_c² − f²)' },
      ],
      theoryEn:
        'A hollow metallic waveguide acts as a sharp high-pass filter! Because tangential E must vanish on both walls separated by a = 22.86 mm, at least half a wavelength must fit across the guide. Below 6.56 GHz, no propagating solution exists and fields decay exponentially.',
      theoryTr:
        'İçi boş metal dalga kılavuzu keskin bir yüksek geçiren filtre gibi davranır! a = 22.86 mm aralıklı duvarlarda teğetsel elektrik alan sıfır olmak zorunda olduğundan en az yarım dalga sığmalıdır. 6.56 GHz altında dalga yayılamaz ve üstel olarak sönümlenir.',
      experiments: [
        {
          titleEn: '1. Drop Frequency Below Cutoff (5.2 GHz)',
          titleTr: '1. Frekansı Kesim Altına Düşür (5.2 GHz)',
          descEn: 'Watch the wave immediately freeze near Port 1 and decay exponentially — zero energy reaches Port 2!',
          descTr: 'Dalganın Port 1 yakınında donup üstel olarak sönümlendiğini ve Port 2’ye hiç ulaşmadığını izleyin!',
          action: { label: 'Set 5.2 GHz (Cutoff!)', labelTr: '5.2 GHz Yap (Kesim!)', actionType: 'setFreq', value: 5.2 },
        },
        {
          titleEn: '2. Return to X-Band Passband (10.0 GHz)',
          titleTr: '2. X-Band Geçiş Bandına Dön (10.0 GHz)',
          descEn: 'Notice clean sinusoidal TE10 crests marching effortlessly down the guide with λ_g ≈ 39.7 mm.',
          descTr: 'λ_g ≈ 39.7 mm ile temiz TE10 dalga tepelerinin kılavuz boyunca zahmetsizce ilerlediğini görün.',
          action: { label: 'Set 10.0 GHz (Passband)', labelTr: '10.0 GHz Yap (Geçiş)', actionType: 'setFreq', value: 10.0 },
        },
        {
          titleEn: '3. Measure S₂₁ High-Pass Cutoff Cliff',
          titleTr: '3. S₂₁ Yüksek Geçiren Kesim Basamağını Ölç',
          descEn: 'Run a 2-port VNA sweep from 4.5 to 12.5 GHz and spot the sharp S₂₁ jump right at 6.56 GHz!',
          descTr: '4.5–12.5 GHz arası 2-port VNA çalıştırıp tam 6.56 GHz’deki keskin S₂₁ geçişini görün!',
          action: { label: 'Run 2-Port VNA', labelTr: '2-Port VNA Çalıştır', actionType: 'runVna' },
        },
      ],
      quiz: {
        question: 'At 10 GHz in a WR-90 waveguide (fc = 6.56 GHz), how does the guide wavelength λg compare to free-space λ₀ (30 mm)?',
        questionTr: 'WR-90 dalga kılavuzunda (fc = 6.56 GHz) 10 GHz frekansındaki kılavuz dalga boyu λg, serbest uzay λ₀ (30 mm) ile karşılaştırıldığında nasıldır?',
        options: ['Shorter than 30 mm', 'Equal to 30 mm', 'Longer than 30 mm (~39.7 mm)', 'Zero'],
        optionsTr: ['30 mm’den kısadır', '30 mm’ye eşittir', '30 mm’den uzundur (~39.7 mm)', 'Sıfırdır'],
        correctIdx: 2,
        explanation: 'Because √(1 − (fc/f)²) < 1, guide wavelength λg = λ₀ / √(1 − (fc/f)²) is ALWAYS longer than free-space λ₀ (phase velocity exceeds c, while group velocity stays below c).',
        explanationTr: '√(1 − (fc/f)²) < 1 olduğu için kılavuz dalga boyu λg her zaman serbest uzay dalga boyundan uzundur (~39.7 mm).',
      },
    },
  },

  /* ------------------------------------------------------------------------
     8. QUARTER-WAVE DIELECTRIC IMPEDANCE TRANSFORMER (ANTI-REFLECTION)
     ------------------------------------------------------------------------ */
  {
    id: 'quarter-wave-transformer',
    category: 'waveguide',
    title: 'Quarter-Wave Impedance Transformer (λ/4)',
    titleTr: 'Çeyrek Dalga Empedans Transformatörü (λ/4)',
    badge: 'Impedance Matching · S11 Null',
    summary: 'Eliminate reflections into a high-index Silicon/Alumina slab (εr = 9.0) using a λ/4 matching layer of ε_m = √(ε₁ ε₂) = 3.0!',
    summaryTr: 'Yüksek indisli dielektrik bloğa (εr = 9.0) giriş yansımalarını ε_m = √(ε₁ ε₂) = 3.0 çeyrek dalga katmanıyla sıfırlayın!',
    learningGoal: 'Observe destructive interference of interface reflections and the classic S₁₁ matching notch.',
    learningGoalTr: 'Arayüz yansımalarının yıkıcı girişimini ve klasik S₁₁ empedans uyum çukurunu gözlemleyin.',
    domain: {
      widthMm: 140,
      heightMm: 62,
      nx: 230,
      ny: 102,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TMz',
      freqGHz: 6.0, // lambda0 = 50 mm; in eps_m=3.0 -> lambda_m = 28.87 mm -> lambda_m/4 = 7.22 mm!
      fMinGHz: 2.5,
      fMaxGHz: 10.0,
      courant: 0.98,
    },
    stackup: { enabled: false, materialId: 'air', thicknessMm: 0, copperThicknessUm: 35, hasGroundPlane: false },
    shapes: [
      // Parallel waveguide walls extending cleanly into CPML for zero exterior leakage
      { id: 'qw-top', name: 'Upper Guide Wall', type: 'rect', materialId: 'pec', x: 0, y: 0, w: 140, h: 15 },
      { id: 'qw-bot', name: 'Lower Guide Wall', type: 'rect', materialId: 'pec', x: 0, y: 47, w: 140, h: 15 },
      // Quarter-wave matching slab: eps_m = sqrt(1 * 9.8) ≈ 3.13, thickness = λ_m / 4 ≈ 7.06 mm at 6 GHz!
      { id: 'qw-match', name: 'λ/4 Matching Layer (εr=3.13, L=7.1mm)', type: 'rect', materialId: 'ro4003c', customEpsR: 3.13, customSigma: 0, x: 64, y: 15, w: 7.1, h: 32 },
      // High-permittivity load region (Alumina εr = 9.8)
      { id: 'qw-load', name: 'Alumina Load Slab (εr=9.8)', type: 'rect', materialId: 'alumina', x: 71.1, y: 15, w: 68.9, h: 32 },
    ],
    ports: [
      { id: 'p1', name: 'Port 1 (Input)', kind: 'line', x1: 24, y1: 15.5, x2: 24, y2: 46.5, active: true, portNumber: 1, z0: 50, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'sin_te10' },
      { id: 'p2', name: 'Port 2 (Inside Load)', kind: 'line', x1: 112, y1: 15.5, x2: 112, y2: 46.5, active: false, portNumber: 2, z0: 50, amplitude: 0, phaseDeg: 0, waveform: 'cw', modeProfile: 'sin_te10' },
    ],
    probes: [
      { id: 'pr-ref', name: 'Input Section', x: 42, y: 31, color: '#38bdf8' },
      { id: 'pr-tr', name: 'Transmitted (Alumina)', x: 96, y: 31, color: '#10b981' },
    ],
    ntffBox: { enabled: false, x: 16, y: 14, w: 108, h: 34 },
    defaultField: 'Ez',
    defaultColormap: 'rdbu',
    labGuide: {
      formulas: [
        { label: 'Matching Impedance', expr: 'Z_m = √(Z₁ · Z₂)  ⇒  ε_m = √(ε₁ · ε₂) = √9.8 ≈ 3.13' },
        { label: 'Quarter-Wave Length', expr: 'L_m = λ₀ / (4 √ε_m) ≈ 7.1 mm @ 6 GHz' },
      ],
      theoryEn:
        'A quarter-wave transformer is both the foundation of RF impedance matching and optical anti-reflection lens coatings! Reflections from the front and back interfaces of the λ/4 slab have equal amplitude and 180° opposite phase, canceling completely at f₀.',
      theoryTr:
        'Çeyrek dalga transformatörü hem RF empedans uyumlamanın hem de optik yansıma önleyici kaplamaların temelidir! λ/4 katmanının ön ve arka yüzeylerinden dönen yansımalar eşit genlikli ve 180° ters fazlı olduğundan f₀ frekansında birbirini sıfırlar.',
      experiments: [
        {
          titleEn: '1. Observe Wavelength Compression in Alumina',
          titleTr: '1. Alümina İçinde Dalga Boyu Sıkışmasını İzle',
          descEn: 'Watch the wave crests compress by √9.8 ≈ 3.13× as they enter the Alumina slab on the right!',
          descTr: 'Dalga tepelerinin sağdaki Alümina bloğuna girerken √9.8 ≈ 3.13 kat sıkıştığını gözlemleyin!',
          action: { label: 'Run VNA S11 / S21', labelTr: 'VNA S11 / S21 Çalıştır', actionType: 'runVna' },
        },
        {
          titleEn: '2. Try Stub & λ/4 Smith Matching Calculator',
          titleTr: '2. Stub ve λ/4 Smith Uyumlama Hesaplayıcıyı Aç',
          descEn: 'Compute exact quarter-wave and single-stub matching networks for any complex load Z_L.',
          descTr: 'Herhangi bir karmaşık Z_L yükü için çeyrek dalga ve tek-stub uyumlama ağını hesaplayın.',
          action: { label: 'Open RF Calculator', labelTr: 'RF Hesaplayıcıyı Aç', actionType: 'openCalc' },
        },
      ],
      quiz: {
        question: 'What characteristic impedance Z_m matches a 50 Ω transmission line to a 200 Ω resistive load?',
        questionTr: '50 Ω bir iletim hattını 200 Ω saf dirençli bir yüke uyumlamak için λ/4 hattının empedansı kaç Ω olmalıdır?',
        options: ['75 Ω', '100 Ω', '125 Ω', '150 Ω'],
        optionsTr: ['75 Ω', '100 Ω', '125 Ω', '150 Ω'],
        correctIdx: 1,
        explanation: 'Z_m = √(Z₀ · R_L) = √(50 × 200) = √10000 = 100 Ω.',
        explanationTr: 'Z_m = √(Z₀ · R_L) = √(50 × 200) = √10000 = 100 Ω.',
      },
    },
  },

  /* ------------------------------------------------------------------------
     9. WAVEGUIDE T-JUNCTION / POWER SPLITTER (WILKINSON CONCEPT)
     ------------------------------------------------------------------------ */
  {
    id: 'power-splitter-y',
    category: 'waveguide',
    title: 'Equal 3-dB Power Divider (Y-Splitter)',
    titleTr: 'Eşit 3-dB Güç Bölücü (Y-Splitter)',
    badge: '−3 dB Split · 3-Port Network',
    summary: 'Symmetric 1-to-2 microwave waveguide power divider splitting incident RF power evenly (−3 dB) into upper and lower output branches.',
    summaryTr: 'Giriş RF gücünü üst ve alt çıkış kollarına simetrik olarak eşit (−3 dB) bölen 1→2 mikrodalga güç bölücü.',
    learningGoal: 'Visualize equal phase & amplitude power division and septum matching.',
    learningGoalTr: 'Eş fazlı ve eşit genlikli 3-dB güç bölünmesini ve ayırıcı kama uyumunu inceleyin.',
    domain: {
      widthMm: 150,
      heightMm: 110,
      nx: 220,
      ny: 162,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TMz',
      freqGHz: 10.0,
      fMinGHz: 7.0,
      fMaxGHz: 13.0,
      courant: 0.98,
    },
    stackup: { enabled: false, materialId: 'air', thicknessMm: 0, copperThicknessUm: 35, hasGroundPlane: false },
    shapes: [
      // Outer upper wall bending upward into Branch 2
      {
        id: 'sp-top',
        name: 'Upper Outer Wall',
        type: 'polygon',
        materialId: 'pec',
        points: [
          { x: 10, y: 40 },
          { x: 56, y: 40 },
          { x: 84, y: 18 },
          { x: 140, y: 18 },
          { x: 140, y: 22 },
          { x: 86, y: 22 },
          { x: 58, y: 44 },
          { x: 10, y: 44 },
        ],
      },
      // Outer lower wall bending downward into Branch 3
      {
        id: 'sp-bot',
        name: 'Lower Outer Wall',
        type: 'polygon',
        materialId: 'pec',
        points: [
          { x: 10, y: 66 },
          { x: 58, y: 66 },
          { x: 86, y: 88 },
          { x: 140, y: 88 },
          { x: 140, y: 92 },
          { x: 84, y: 92 },
          { x: 56, y: 70 },
          { x: 10, y: 70 },
        ],
      },
      // Central triangular matching septum splitting power cleanly
      {
        id: 'sp-wedge',
        name: 'Center Matching Septum',
        type: 'polygon',
        materialId: 'pec',
        points: [
          { x: 64, y: 55 },
          { x: 92, y: 43 },
          { x: 140, y: 43 },
          { x: 140, y: 67 },
          { x: 92, y: 67 },
        ],
      },
    ],
    ports: [
      { id: 'p1', name: 'Port 1 (Input)', kind: 'line', x1: 22, y1: 44.5, x2: 22, y2: 65.5, active: true, portNumber: 1, z0: 50, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'sin_te10' },
      { id: 'p2', name: 'Port 2 (Upper Output)', kind: 'line', x1: 126, y1: 22.5, x2: 126, y2: 42.5, active: false, portNumber: 2, z0: 50, amplitude: 0, phaseDeg: 0, waveform: 'cw', modeProfile: 'sin_te10' },
    ],
    probes: [
      { id: 'pr-top', name: 'Branch 1 (Upper)', x: 120, y: 32.5, color: '#22c55e' },
      { id: 'pr-bot', name: 'Branch 2 (Lower)', x: 120, y: 77.5, color: '#a855f7' },
    ],
    ntffBox: { enabled: false, x: 16, y: 14, w: 118, h: 82 },
    defaultField: 'Ez',
    defaultColormap: 'rdbu',
    labGuide: {
      formulas: [
        { label: 'Equal Split', expr: '|S₂₁| = |S₃₁| = 1 / √2 = −3.01 dB' },
        { label: 'Power Conservation', expr: '|S₁₁|² + |S₂₁|² + |S₃₁|² ≤ 1' },
      ],
      theoryEn:
        'A symmetric 3-port power divider splits input RF power into two equal-amplitude, in-phase outputs. Notice in the Time Probes oscilloscope that the green (Upper) and purple (Lower) traces overlap identically!',
      theoryTr:
        'Simetrik 3 portlu güç bölücü, giriş RF gücünü eşit genlikli ve eş fazlı iki çıkışa böler. Zaman Probları osiloskobunda üst (yeşil) ve alt (mor) kolların üst üste çakıştığını görebilirsiniz!',
      experiments: [
        {
          titleEn: '1. Verify −3 dB Transmission on VNA',
          titleTr: '1. VNA’da −3 dB Geçişi Doğrula',
          descEn: 'Run VNA sweep to confirm S₂₁ sits near −3 dB across the X-Band passband.',
          descTr: 'X-Band geçiş bandında S₂₁ değerinin −3 dB civarında olduğunu VNA ile doğrulayın.',
          action: { label: 'Run VNA Sweep', labelTr: 'VNA Taramasını Başlat', actionType: 'runVna' },
        },
      ],
      quiz: {
        question: 'In an ideal lossless matched equal 2-way power divider, what is |S₂₁| in dB?',
        questionTr: 'İdeal kayıpsız ve uyumlanmış 2 yollu eşit güç bölücüde |S₂₁| kaç dB’dir?',
        options: ['0 dB', '−3.01 dB', '−6.02 dB', '−10 dB'],
        optionsTr: ['0 dB', '−3.01 dB', '−6.02 dB', '−10 dB'],
        correctIdx: 1,
        explanation: 'Half the power goes to each output: 10 log₁₀(1/2) = −3.01 dB (amplitude = 1/√2).',
        explanationTr: 'Gücün yarısı her kola gider: 10 log₁₀(1/2) = −3.01 dB.',
      },
    },
  },

  /* ------------------------------------------------------------------------
     10. IRIS-COUPLED WAVEGUIDE BANDPASS FILTER CAVITY
     ------------------------------------------------------------------------ */
  {
    id: 'iris-bandpass-filter',
    category: 'waveguide',
    title: 'Waveguide Iris Bandpass Cavity Filter',
    titleTr: 'Dalga Kılavuzu İris Bant Geçiren Kavite Filtre',
    badge: 'Microwave Filter · Resonator',
    summary: 'Dual-iris Fabry-Pérot microwave resonant cavity inside a WR-90 guide creating sharp resonant passband transmission peaks.',
    summaryTr: 'WR-90 kılavuzu içinde çift irisli Fabry-Pérot mikrodalga rezonans kavitesi ile keskin bant geçiren filtre.',
    learningGoal: 'See resonant standing-wave buildup inside a cavity and high-Q S₂₁ transmission peaks.',
    learningGoalTr: 'Kavite içinde rezonant duran dalga yükselmesini ve yüksek-Q S₂₁ geçiş tepelerini gözlemleyin.',
    domain: {
      widthMm: 140,
      heightMm: 52,
      nx: 232,
      ny: 88,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TMz',
      freqGHz: 9.8,
      fMinGHz: 7.0,
      fMaxGHz: 13.0,
      courant: 0.98,
    },
    stackup: { enabled: false, materialId: 'air', thicknessMm: 0, copperThicknessUm: 35, hasGroundPlane: false },
    shapes: [
      { id: 'flt-top', name: 'Upper Wall', type: 'rect', materialId: 'pec', x: 0, y: 0, w: 140, h: 14.57 },
      { id: 'flt-bot', name: 'Lower Wall', type: 'rect', materialId: 'pec', x: 0, y: 37.43, w: 140, h: 14.57 },
      // Left Inductive Iris (x=54)
      { id: 'iris-l1', name: 'Iris 1 Upper', type: 'rect', materialId: 'pec', x: 54, y: 14.5, w: 2.5, h: 6.5 },
      { id: 'iris-l2', name: 'Iris 1 Lower', type: 'rect', materialId: 'pec', x: 54, y: 31.0, w: 2.5, h: 6.5 },
      // Right Inductive Iris (x=76 -> cavity length ~19.5 mm ≈ λ_g/2 at ~9.8 GHz!)
      { id: 'iris-r1', name: 'Iris 2 Upper', type: 'rect', materialId: 'pec', x: 76, y: 14.5, w: 2.5, h: 6.5 },
      { id: 'iris-r2', name: 'Iris 2 Lower', type: 'rect', materialId: 'pec', x: 76, y: 31.0, w: 2.5, h: 6.5 },
    ],
    ports: [
      { id: 'p1', name: 'Port 1 (Input)', kind: 'line', x1: 22, y1: 15, x2: 22, y2: 37, active: true, portNumber: 1, z0: 50, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'sin_te10' },
      { id: 'p2', name: 'Port 2 (Filtered Output)', kind: 'line', x1: 114, y1: 15, x2: 114, y2: 37, active: false, portNumber: 2, z0: 50, amplitude: 0, phaseDeg: 0, waveform: 'cw', modeProfile: 'sin_te10' },
    ],
    probes: [
      { id: 'pr-cav', name: 'Cavity Center', x: 66, y: 26, color: '#f59e0b' },
      { id: 'pr-out', name: 'Output Port', x: 108, y: 26, color: '#10b981' },
    ],
    ntffBox: { enabled: false, x: 18, y: 12, w: 100, h: 28 },
    defaultField: 'Ez',
    defaultColormap: 'rdbu',
    labGuide: {
      formulas: [
        { label: 'Cavity Resonance', expr: 'L_cav = p · (λ_g / 2),  p = 1, 2, ...' },
        { label: 'Loaded Q-Factor', expr: 'Q_L = f₀ / Δf_3dB' },
      ],
      theoryEn:
        'Narrow metallic irises act as shunt inductors inside a waveguide, partially reflecting waves to form a resonant cavity. At the cavity eigenfrequency (L_cav ≈ λ_g/2), constructive tunneling yields nearly full transmission (S₂₁ peak) while off-resonance frequencies are strongly rejected.',
      theoryTr:
        'Dar metal irisler dalga kılavuzu içinde paralel endüktans gibi davranarak rezonans kavitesi oluşturur. Kavite özfrekansında (L_cav ≈ λ_g/2) yapıcı tünelleme ile yüksek geçiş (S₂₁ tepesi) sağlanır, diğer frekanslar bastırılır.',
      experiments: [
        {
          titleEn: '1. Plot Bandpass S₂₁ & S₁₁ Response',
          titleTr: '1. Bant Geçiren S₂₁ ve S₁₁ Grafiğini Çiz',
          descEn: 'Run the VNA sweep from 7 to 13 GHz to locate the narrowband resonant transmission peak.',
          descTr: '7–13 GHz arası VNA taraması yaparak dar bantlı rezonans geçiş tepesini bulun.',
          action: { label: 'Run VNA Sweep', labelTr: 'VNA Taramasını Başlat', actionType: 'runVna' },
        },
        {
          titleEn: '2. Observe Stopband Rejection at 7.6 GHz',
          titleTr: '2. 7.6 GHz Durdurma Bandı Bastırmasını İzle',
          descEn: 'Shift off resonance and watch the irises bounce energy back toward Port 1.',
          descTr: 'Rezonans dışına çıkıp irislerin enerjiyi Port 1’e geri yansıtmasını izleyin.',
          action: { label: 'Set 7.6 GHz (Stopband)', labelTr: '7.6 GHz Yap (Durdurma)', actionType: 'setFreq', value: 7.6 },
        },
      ],
      quiz: {
        question: 'Making the metallic iris apertures narrower (smaller gap) generally causes the filter Q-factor to:',
        questionTr: 'Metal iris açıklıklarını daraltmak filtre Q faktörünü genellikle nasıl etkiler?',
        options: ['Decrease (wider bandwidth)', 'Increase (narrower, sharper passband)', 'Eliminate resonance', 'Shift cutoff below DC'],
        optionsTr: ['Azaltır (daha geniş bant)', 'Artırır (daha dar ve keskin geçiş bandı)', 'Rezonansı yok eder', 'Kesimi DC altına taşır'],
        correctIdx: 1,
        explanation: 'Smaller coupling apertures trap energy inside the cavity longer, raising loaded Q and narrowing bandwidth.',
        explanationTr: 'Daha dar kuplaj açıklıkları enerjiyi kavitede daha uzun süre hapsederek Q faktörünü artırır ve bandı daraltır.',
      },
    },
  },

  /* ------------------------------------------------------------------------
     11. 90° MITERED WAVEGUIDE BEND
     ------------------------------------------------------------------------ */
  {
    id: 'waveguide-mitered-bend',
    category: 'waveguide',
    title: '90° Mitered Waveguide Bend',
    titleTr: '90° Pahlı (Mitered) Dalga Kılavuzu Dirseği',
    badge: 'Low-VSWR Corner · X-Band',
    summary: '45° chamfered (mitered) corner mirror inside a 90° WR-90 bend that minimizes corner reflections across X-Band.',
    summaryTr: '90° WR-90 dirsekte köşe yansımalarını en aza indiren 45° pahlı (mitered) ayna geometrisi.',
    learningGoal: 'See why RF engineers miter 90° corners instead of using sharp square bends.',
    learningGoalTr: 'RF mühendislerinin keskin 90° köşe yerine neden 45° pahlı dirsek kullandığını canlı görün.',
    domain: {
      widthMm: 115,
      heightMm: 105,
      nx: 200,
      ny: 184,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TMz',
      freqGHz: 10.0,
      fMinGHz: 7.5,
      fMaxGHz: 12.5,
      courant: 0.98,
    },
    stackup: { enabled: false, materialId: 'air', thicknessMm: 0, copperThicknessUm: 35, hasGroundPlane: false },
    shapes: [
      // Top horizontal wall -> turns up at inner corner (x=66, y=58)
      { id: 'mb-in-h', name: 'Inner Horizontal Wall', type: 'rect', materialId: 'pec', x: 8, y: 54, w: 60, h: 4 },
      { id: 'mb-in-v', name: 'Inner Vertical Wall', type: 'rect', materialId: 'pec', x: 64, y: 10, w: 4, h: 48 },
      // Bottom horizontal wall -> 45 deg miter -> right outer vertical wall
      {
        id: 'mb-outer',
        name: 'Outer Mitered Corner Wall',
        type: 'polygon',
        materialId: 'pec',
        points: [
          { x: 8, y: 80.86 },
          { x: 75, y: 80.86 },
          { x: 90.86, y: 65 },
          { x: 90.86, y: 10 },
          { x: 94.86, y: 10 },
          { x: 94.86, y: 67 },
          { x: 77, y: 84.86 },
          { x: 8, y: 84.86 },
        ],
      },
    ],
    ports: [
      { id: 'p1', name: 'Port 1 (Horizontal In)', kind: 'line', x1: 20, y1: 58.5, x2: 20, y2: 80.3, active: true, portNumber: 1, z0: 50, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'sin_te10' },
      { id: 'p2', name: 'Port 2 (Vertical Out)', kind: 'line', x1: 68.5, y1: 20, x2: 90.3, y2: 20, active: false, portNumber: 2, z0: 50, amplitude: 0, phaseDeg: 0, waveform: 'cw', modeProfile: 'sin_te10' },
    ],
    probes: [
      { id: 'pr-out', name: 'Vertical Output', x: 79.4, y: 26, color: '#22c55e' },
    ],
    ntffBox: { enabled: false, x: 16, y: 14, w: 80, h: 72 },
    defaultField: 'Ez',
    defaultColormap: 'rdbu',
    labGuide: {
      formulas: [
        { label: 'Optimal Miter Cut', expr: 'd_miter ≈ 0.56 · a (cancels corner shunt capacitance)' },
      ],
      theoryEn:
        'A sharp 90° bend adds excess corner volume (shunt capacitance) that reflects microwave power back to the source. Cutting a 45° miter turns the outer corner into a matched mirror that smoothly guides TE10 waves around the turn.',
      theoryTr:
        'Keskin 90° köşeler fazladan kapasitif hacim oluşturarak mikrodalga gücünü kaynağa geri yansıtır. 45° pah kesmek dış köşeyi uyumlanmış bir aynaya çevirir ve TE10 dalgasını kayıpsız döndürür.',
      experiments: [
        {
          titleEn: '1. Verify Low S₁₁ & High S₂₁ Around the Bend',
          titleTr: '1. Dirsekte Düşük S₁₁ ve Yüksek S₂₁ Doğrula',
          descEn: 'Run a 2-port VNA sweep to measure corner reflection loss across X-Band.',
          descTr: 'X-Band boyunca köşe yansımasını ölçmek için 2-port VNA çalıştırın.',
          action: { label: 'Run 2-Port VNA', labelTr: '2-Port VNA Çalıştır', actionType: 'runVna' },
        },
      ],
      quiz: {
        question: 'What electrical discontinuity does a 45° miter cancel in a 90° microwave bend?',
        questionTr: '90° mikrodalga dirsekte 45° pah hangi elektriksel süreksizliği dengeler?',
        options: ['DC short circuit', 'Excess corner shunt capacitance', 'Thermal drift', 'Skin depth'],
        optionsTr: ['DC kısa devre', 'Köşedeki fazla paralel kapasitans', 'Termal kayma', 'Deri etkisi'],
        correctIdx: 1,
        explanation: 'Removing the outer corner metal/area removes excess electric field storage (shunt capacitance), lowering VSWR.',
        explanationTr: 'Dış köşe alanının kesilmesi fazla elektrik alan depolanmasını (paralel kapasitansı) azaltarak VSWR’yi düşürür.',
      },
    },
  },

  /* ------------------------------------------------------------------------
     12. DIELECTRIC PLANO-CONVEX MICROWAVE / OPTICAL LENS
     ------------------------------------------------------------------------ */
  {
    id: 'dielectric-lens',
    category: 'optics',
    title: 'Dielectric Plano-Convex Focusing Lens',
    titleTr: 'Dielektrik Plano-Konveks Odaklama Lensi',
    badge: 'Snell Refraction · Focal Spot',
    summary: 'Full-wave Maxwell simulation of a glass/ceramic lens (εr = 3.9, n ≈ 1.97) bending a plane wave into a diffraction-limited hot focal spot!',
    summaryTr: 'Dielektrik bir merceğin (εr = 3.9, n ≈ 1.97) düzlem dalgayı kırınım sınırında parlak bir odak noktasına toplaması.',
    learningGoal: 'Bridge ray optics (Snell’s Law) with full-wave Maxwell diffraction and wavelength compression.',
    learningGoalTr: 'Işın optiği (Snell Yasası) ile tam dalga Maxwell kırınımı ve dalga boyu sıkışmasını birleştirin.',
    domain: {
      widthMm: 180,
      heightMm: 130,
      nx: 240,
      ny: 174,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TMz',
      freqGHz: 18.0, // lambda0 = 16.7 mm -> lens height ~ 5.5 lambda! Crisp focus!
      fMinGHz: 12.0,
      fMaxGHz: 24.0,
      courant: 0.98,
    },
    stackup: { enabled: false, materialId: 'air', thicknessMm: 0, copperThicknessUm: 35, hasGroundPlane: false },
    shapes: [
      {
        id: 'lens-glass',
        name: 'Dielectric Convex Lens (εr = 3.9, n = 1.97)',
        type: 'polygon',
        materialId: 'glass',
        points: makePlanoConvexLens(62, 65, 86, 22, 20),
      },
    ],
    ports: [
      { id: 'p1', name: 'Collimated Plane-Wave Source', kind: 'line', x1: 22, y1: 22, x2: 22, y2: 108, active: true, portNumber: 1, z0: 377, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'gaussian' },
      { id: 'p2', name: 'Focal Spot Monitor', kind: 'point', x1: 122, y1: 65, x2: 122, y2: 65, active: false, portNumber: 2, z0: 377, amplitude: 0, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform' },
    ],
    probes: [
      { id: 'pr-focus', name: 'Focal Point', x: 122, y: 65, color: '#f59e0b' },
      { id: 'pr-off', name: 'Off-Axis Reference', x: 122, y: 30, color: '#64748b' },
    ],
    ntffBox: { enabled: true, x: 16, y: 14, w: 146, h: 102 },
    defaultField: 'Intensity',
    defaultColormap: 'inferno',
    labGuide: {
      formulas: [
        { label: 'Refractive Index', expr: 'n = √(ε_r μ_r) = √3.9 ≈ 1.975' },
        { label: 'Lensmaker Focal Length', expr: '1 / f ≈ (n − 1) / R_curve' },
        { label: 'Wave Speed in Lens', expr: 'v = c / n ≈ 0.506 c' },
      ],
      theoryEn:
        'Because electromagnetic waves slow down by n = √ε_r inside the thicker center of the lens while edges travel faster in air, the flat wavefront curves inward and collapses into an intense focal spot!',
      theoryTr:
        'Elektromanyetik dalgalar merceğin kalın merkezinde n = √ε_r oranında yavaşlarken kenarlar havada daha hızlı ilerler; böylece düzlem dalga cephesi içe bükülerek yoğun bir odak noktasına toplanır!',
      experiments: [
        {
          titleEn: '1. Switch to Signed Ez Wavefronts',
          titleTr: '1. İşaretli Ez Dalga Cephelerini İzle',
          descEn: 'Watch flat vertical crests curve dramatically inside the lens and converge onto the focal point!',
          descTr: 'Düz dikey dalga tepelerinin mercek içinde bükülüp odak noktasında toplanmasını izleyin!',
          action: { label: 'Show Signed Ez', labelTr: 'İşaretli Ez Göster', actionType: 'setField', value: 'Ez' },
        },
        {
          titleEn: '2. View Intensity Hot-Spot (Inferno)',
          titleTr: '2. Odak Noktası Yoğunluğunu İzle',
          descEn: 'Switch to time-averaged RMS Intensity |E| to measure the bright focal spot and diffraction Airy waist.',
          descTr: 'Zaman ortalamalı |E| yoğunluk haritasında parlak odak noktasını inceleyin.',
          action: { label: 'Show Intensity |E|', labelTr: 'Yoğunluk |E| Göster', actionType: 'setField', value: 'Intensity' },
        },
      ],
      quiz: {
        question: 'Why does the center of a convex lens delay the electromagnetic wavefront more than the edges?',
        questionTr: 'Konveks merceğin merkezi dalga cephesini kenarlara göre neden daha fazla geciktirir?',
        options: ['The center is metallic', 'The center is thicker and wave speed is v = c / √εr < c', 'Frequency increases at the center', 'Gravity bends the wave'],
        optionsTr: ['Merkez metaliktir', 'Merkez daha kalındır ve içeride dalga hızı v = c / √εr < c olur', 'Merkezde frekans artar', 'Yerçekimi dalgayı büker'],
        correctIdx: 1,
        explanation: 'Greater optical path length n·d through the thicker center delays the central phase, curving the wavefront inward.',
        explanationTr: 'Kalın merkezdeki daha büyük n·d optik yolu merkez fazını geciktirerek dalga cephesini odak noktasına büker.',
      },
    },
  },

  /* ------------------------------------------------------------------------
     13. SPLIT-RING RESONATOR (SRR) METAMATERIAL CELL
     ------------------------------------------------------------------------ */
  {
    id: 'srr-metamaterial',
    category: 'optics',
    title: 'Split-Ring Resonator (SRR) Metamaterial',
    titleTr: 'Yarık Halkalı Rezonatör (SRR) Metamalzeme',
    badge: 'Negative-μ · Metamaterial',
    summary: 'Nested copper split-ring resonator excited in TEz magnetic mode — observe strong LC magnetic resonance and a sharp S₂₁ stopband dip!',
    summaryTr: 'TEz manyetik modda uyarılan iç içe yarık bakır halka (SRR) — güçlü LC manyetik rezonans ve keskin S₂₁ çukuru!',
    learningGoal: 'Discover sub-wavelength LC resonance behind Pendry metamaterials and cloaking.',
    learningGoalTr: 'Pendry metamalzemelerinin arkasındaki dalga boyu altı LC manyetik rezonansını keşfedin.',
    domain: {
      widthMm: 100,
      heightMm: 64,
      nx: 220,
      ny: 140,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TEz', // Magnetic field Hz perpendicular to the rings -> drives circulating LC ring current!
      freqGHz: 6.5,
      fMinGHz: 2.5,
      fMaxGHz: 11.0,
      courant: 0.98,
    },
    stackup: { enabled: false, materialId: 'air', thicknessMm: 0, copperThicknessUm: 35, hasGroundPlane: false },
    shapes: [
      { id: 'srr-sub', name: 'RO4003C Carrier Card', type: 'rect', materialId: 'ro4003c', x: 34, y: 16, w: 32, h: 32 },
      { id: 'srr-outer', name: 'Outer Split Ring (Copper)', type: 'ring', materialId: 'copper', cx: 50, cy: 32, r: 12.5, innerR: 9.8, gapAngleDeg: 0, gapWidthDeg: 22 },
      { id: 'srr-inner', name: 'Inner Split Ring (180° Opposed)', type: 'ring', materialId: 'copper', cx: 50, cy: 32, r: 8.2, innerR: 5.8, gapAngleDeg: 180, gapWidthDeg: 26 },
    ],
    ports: [
      { id: 'p1', name: 'Port 1 (TEz Incident Wave)', kind: 'line', x1: 18, y1: 12, x2: 18, y2: 52, active: true, portNumber: 1, z0: 377, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'gaussian' },
      { id: 'p2', name: 'Port 2 (Transmission Probe)', kind: 'line', x1: 82, y1: 12, x2: 82, y2: 52, active: false, portNumber: 2, z0: 377, amplitude: 0, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform' },
    ],
    probes: [
      { id: 'pr-gap', name: 'Split-Ring Gap', x: 61, y: 32, color: '#f43f5e' },
      { id: 'pr-tr', name: 'Transmitted Wave', x: 82, y: 44, color: '#22c55e' },
    ],
    ntffBox: { enabled: true, x: 24, y: 10, w: 52, h: 44 },
    defaultField: 'Ez',
    defaultColormap: 'rdbu',
    labGuide: {
      formulas: [
        { label: 'Magnetic LC Resonance', expr: 'f_m = 1 / (2π √(L_ring · C_gap))' },
        { label: 'Effective Permeability', expr: 'μ_eff(ω) = 1 − F ω² / (ω² − ω_m² + jωΓ)' },
      ],
      theoryEn:
        'A Split-Ring Resonator behaves like a tiny sub-wavelength LC circuit driven by the time-varying magnetic field Hz (TEz mode). Near resonance f_m, strong circulating currents oppose the incident magnetic field, creating an effective negative permeability (μ_eff < 0) and a sharp transmission dip!',
      theoryTr:
        'Yarık Halkalı Rezonatör (SRR), zamanla değişen Hz manyetik alanı (TEz modu) tarafından sürülen minyatür bir LC devresi gibi çalışır. Rezonans frekansı f_m civarında halka akımları etkin negatif manyetik geçirgenlik (μ_eff < 0) ve keskin bir iletim çukuru oluşturur!',
      experiments: [
        {
          titleEn: '1. Find the Magnetic Stopband Dip on VNA',
          titleTr: '1. VNA’da Manyetik Rezonans Çukurunu Bul',
          descEn: 'Run a 2.5–11 GHz VNA sweep to reveal the resonant S₂₁ transmission notch.',
          descTr: '2.5–11 GHz arası VNA taraması ile rezonans S₂₁ çukurunu ortaya çıkarın.',
          action: { label: 'Run 2-Port VNA', labelTr: '2-Port VNA Çalıştır', actionType: 'runVna' },
        },
        {
          titleEn: '2. Inspect Intense Gap Electric Energy',
          titleTr: '2. Yarık Aralığındaki Alan Yoğunlaşmasını İzle',
          descEn: 'Switch to Intensity view to see energy strongly trapped inside the ring splits.',
          descTr: 'Yoğunluk görünümüne geçerek enerjinin halka yarıklarında hapsolmasını izleyin.',
          action: { label: 'Show Intensity', labelTr: 'Yoğunluk Göster', actionType: 'setField', value: 'Intensity' },
        },
      ],
      quiz: {
        question: 'In a Split-Ring Resonator (SRR), what electrical circuit component is primarily formed by the narrow split gap?',
        questionTr: 'Yarık Halkalı Rezonatörde (SRR) halka üzerindeki dar yarık temel olarak hangi devre elemanını oluşturur?',
        options: ['A resistor', 'A capacitor (C_gap) resonating with the ring inductance', 'A diode', 'A battery'],
        optionsTr: ['Direnç', 'Halka endüktansıyla rezonansa giren kapasitör (C_gap)', 'Diyot', 'Pil'],
        correctIdx: 1,
        explanation: 'The split gap prevents DC shorting and creates high-field capacitance C_gap that resonates with loop inductance L_ring.',
        explanationTr: 'Yarık, halka endüktansı L_ring ile LC rezonansı kuran yüksek alanlı bir C_gap kapasitesi oluşturur.',
      },
    },
  },

  /* ------------------------------------------------------------------------
     14. 2D PHOTONIC CRYSTAL 90° WAVEGUIDE BEND
     ------------------------------------------------------------------------ */
  {
    id: 'photonic-crystal-bend',
    category: 'optics',
    title: '2D Photonic Crystal 90° Waveguide Bend',
    titleTr: '2B Fotonik Kristal 90° Dalga Kılavuzu',
    badge: 'Photonic Bandgap · Si Rods',
    summary: 'Periodic Silicon rod lattice (εr = 11.9) forbids wave propagation in its photonic bandgap, guiding EM waves around a sharp 90° corner with NO metal walls!',
    summaryTr: 'Periyodik Silisyum çubuk örgüsü (εr = 11.9) fotonik bant aralığı sayesinde metal duvar OLMADAN dalgayı keskin 90° köşeden döndürür!',
    learningGoal: 'Witness photonic bandgap confinement — the optical analogue of semiconductor bandgaps.',
    learningGoalTr: 'Yarı iletken bant aralığının optik karşılığı olan fotonik bant aralığı hapsetmesini gözlemleyin.',
    domain: {
      widthMm: 140,
      heightMm: 104,
      nx: 230,
      ny: 170,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TMz',
      freqGHz: 14.8, // Normalized frequency a/lambda = 7.5 / 20.27 ≈ 0.37 (right inside the TM bandgap 0.30–0.44!)
      fMinGHz: 9.0,
      fMaxGHz: 20.0,
      courant: 0.98,
    },
    stackup: { enabled: false, materialId: 'air', thicknessMm: 0, copperThicknessUm: 35, hasGroundPlane: false },
    shapes: makePhotonicCrystalRods(),
    ports: [
      { id: 'p1', name: 'Port 1 (Defect Channel In)', kind: 'line', x1: 18, y1: 48, x2: 18, y2: 55, active: true, portNumber: 1, z0: 377, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'gaussian' },
      { id: 'p2', name: 'Port 2 (90° Bent Out)', kind: 'line', x1: 65, y1: 10, x2: 73, y2: 10, active: false, portNumber: 2, z0: 377, amplitude: 0, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform' },
    ],
    probes: [
      { id: 'pr-bend', name: '90° Corner Channel', x: 69, y: 51.5, color: '#a78bfa' },
      { id: 'pr-out', name: 'Top Channel Output', x: 69, y: 18, color: '#22c55e' },
    ],
    ntffBox: { enabled: false, x: 16, y: 10, w: 108, h: 84 },
    defaultField: 'Ez',
    defaultColormap: 'rdbu',
    labGuide: {
      formulas: [
        { label: 'TM Photonic Bandgap', expr: '0.30 < a / λ₀ < 0.44  (Si rods, r = 0.21a)' },
        { label: 'Lattice Constant', expr: 'a = 7.5 mm → Bandgap: 12.0 – 17.6 GHz' },
      ],
      theoryEn:
        'A periodic array of high-index Silicon rods (εr = 11.9) creates a complete TM photonic bandgap via Bragg scattering: waves between 12 and 17.6 GHz cannot enter the crystal! Removing a line of rods carves an ultra-sharp, lossless dielectric waveguide.',
      theoryTr:
        'Yüksek indisli Silisyum çubukların (εr = 11.9) periyodik dizilimi Bragg saçılmasıyla bir fotonik bant aralığı oluşturur: 12–17.6 GHz dalgaları kristale giremez! Bir sıra çubuk çıkarıldığında metal duvar olmadan keskin 90° kılavuz elde edilir.',
      experiments: [
        {
          titleEn: '1. Watch Wave Leak Out Outside the Bandgap (10.5 GHz)',
          titleTr: '1. Bant Aralığı Dışında Sızıntıyı İzle (10.5 GHz)',
          descEn: 'Drop frequency below the bandgap — the crystal turns transparent and the wave leaks everywhere!',
          descTr: 'Frekansı bant aralığının altına indirince kristalin şeffaflaşıp dalgayı sızdırdığını izleyin!',
          action: { label: 'Set 10.5 GHz (Leak!)', labelTr: '10.5 GHz Yap (Sızıntı!)', actionType: 'setFreq', value: 10.5 },
        },
        {
          titleEn: '2. Restore Bandgap Guiding (14.8 GHz)',
          titleTr: '2. Bant Aralığı Kılavuzlamasına Dön (14.8 GHz)',
          descEn: 'Return to 14.8 GHz and watch the wave snap tightly into the 90° defect bend!',
          descTr: '14.8 GHz’e dönünce dalganın keskin 90° kanal içine kilitlenmesini izleyin!',
          action: { label: 'Set 14.8 GHz (Guided)', labelTr: '14.8 GHz Yap (Kılavuzlu)', actionType: 'setFreq', value: 14.8 },
        },
      ],
      quiz: {
        question: 'What physical mechanism prevents waves inside the photonic bandgap from leaking into the Silicon rod lattice?',
        questionTr: 'Fotonik bant aralığındaki dalgaların Silisyum çubuk örgüsüne sızmasını hangi fiziksel mekanizma engeller?',
        options: ['Ohmic heating', 'Periodic Bragg destructive interference', 'Total metallic shielding', 'Magnetic saturation'],
        optionsTr: ['Omik ısınma', 'Periyodik Bragg yıkıcı girişimi', 'Metalik ekranlama', 'Manyetik doyma'],
        correctIdx: 1,
        explanation: 'Multiple reflections from the periodic dielectric lattice interfere destructively in all crystal directions, blocking propagation.',
        explanationTr: 'Periyodik dielektrik örgüden gelen çoklu yansımalar tüm kristal yönlerinde yıkıcı girişim oluşturarak yayılmayı engeller.',
      },
    },
  },

  /* ------------------------------------------------------------------------
     15. YOUNG'S DOUBLE-SLIT INTERFERENCE & DIFFRACTION
     ------------------------------------------------------------------------ */
  {
    id: 'double-slit-diffraction',
    category: 'optics',
    title: "Young's Double-Slit Interference & Diffraction",
    titleTr: 'Young Çift Yarık Girişim ve Kırınım Deneyi',
    badge: 'Wave Physics · Fringes',
    summary: 'Classic double-slit metallic screen demonstrating Huygens wavelets, constructive/destructive interference fringes, and angular lobe spacing.',
    summaryTr: 'Huygens dalgacıklarını, yapıcı/yıkıcı girişim saçaklarını ve kırınım açısını canlı gösteren klasik çift yarık deneyi.',
    learningGoal: 'Connect Maxwell’s equations directly to wave diffraction and interference fringes.',
    learningGoalTr: 'Maxwell denklemlerini doğrudan dalga kırınımı ve girişim saçaklarıyla ilişkilendirin.',
    domain: {
      widthMm: 160,
      heightMm: 120,
      nx: 230,
      ny: 172,
      pmlCells: 12,
      boundary: 'CPML',
      polarization: 'TMz',
      freqGHz: 20.0, // lambda0 = 15 mm; slit separation d = 30 mm = 2*lambda!
      fMinGHz: 14.0,
      fMaxGHz: 26.0,
      courant: 0.98,
    },
    stackup: { enabled: false, materialId: 'air', thicknessMm: 0, copperThicknessUm: 35, hasGroundPlane: false },
    shapes: [
      // Metallic baffle with two 6 mm slits centered at y=45 and y=75 (separation d = 30 mm = 2 lambda)
      { id: 'slit-top', name: 'Upper PEC Barrier', type: 'rect', materialId: 'pec', x: 52, y: 10, w: 3.5, h: 32 },
      { id: 'slit-mid', name: 'Center PEC Baffle', type: 'rect', materialId: 'pec', x: 52, y: 48, w: 3.5, h: 24 },
      { id: 'slit-bot', name: 'Lower PEC Barrier', type: 'rect', materialId: 'pec', x: 52, y: 78, w: 3.5, h: 32 },
    ],
    ports: [
      { id: 'p1', name: 'Plane Wave Incident Source', kind: 'line', x1: 24, y1: 18, x2: 24, y2: 102, active: true, portNumber: 1, z0: 377, amplitude: 1.0, phaseDeg: 0, waveform: 'cw', modeProfile: 'uniform' },
    ],
    probes: [
      { id: 'pr-m0', name: 'm=0 Central Maximum', x: 132, y: 60, color: '#22c55e' },
      { id: 'pr-null', name: 'First Destructive Null', x: 132, y: 40, color: '#ef4444' },
    ],
    ntffBox: { enabled: true, x: 46, y: 14, w: 96, h: 92 },
    defaultField: 'Intensity',
    defaultColormap: 'turbo',
    labGuide: {
      formulas: [
        { label: 'Constructive Maxima', expr: 'd · sin(θ_m) = m · λ₀  (m = 0, ±1, ±2)' },
        { label: 'Destructive Minima', expr: 'd · sin(θ) = (m + ½) · λ₀' },
      ],
      theoryEn:
        'Each narrow slit acts as a coherent cylindrical Huygens source. Behind the screen, the two waves overlap to form distinct bright constructive interference beams (at 0°, ±30°) separated by completely dark cancellation lanes!',
      theoryTr:
        'Her dar yarık eş evreli bir Huygens dalgacık kaynağı gibi davranır. Perde arkasında iki dalga üst üste binerek 0° ve ±30° açılarında parlak yapıcı girişim huzmeleri ve karanlık sönümleme çizgileri oluşturur!',
      experiments: [
        {
          titleEn: '1. Inspect Interference Fringes in Turbo Intensity',
          titleTr: '1. Girişim Saçaklarını Turbo Yoğunlukta İzle',
          descEn: 'Observe the bright central m=0 beam and symmetric m=±1 side beams emerging cleanly from the two slits.',
          descTr: 'İki yarıktan çıkan parlak merkez (m=0) ve simetrik (m=±1) yan girişim saçaklarını izleyin.',
          action: { label: 'Show Signed Ez', labelTr: 'İşaretli Ez Göster', actionType: 'setField', value: 'Ez' },
        },
      ],
      quiz: {
        question: 'With slit spacing d = 2λ₀ (30 mm at 20 GHz), at what angle θ does the first constructive side fringe (m = 1) appear?',
        questionTr: 'Yarık aralığı d = 2λ₀ (20 GHz’de 30 mm) olduğunda ilk yapıcı yan saçak (m = 1) hangi açıda oluşur?',
        options: ['15°', '30°', '45°', '60°'],
        optionsTr: ['15°', '30°', '45°', '60°'],
        correctIdx: 1,
        explanation: 'sin(θ₁) = λ₀ / d = 1 / 2 = 0.5 ⇒ θ₁ = arcsin(0.5) = 30°.',
        explanationTr: 'sin(θ₁) = λ₀ / d = 1 / 2 = 0.5 ⇒ θ₁ = 30°.',
      },
    },
  },
];
