/**
 * ============================================================================
 * CLEANROOM FAB TIME-MACHINE — STEP-BY-STEP CMOS FABRICATION ANIMATION
 * ============================================================================
 * Takes the user's ACTUAL drawn CMOS layout and animates how a real
 * semiconductor foundry builds it from a bare silicon wafer up through
 * N-Well implantation, Active STI, Gate Oxide & Polysilicon UV lithography,
 * Self-Aligned S/D Implant, Tungsten Contact Plugs, Metal 1..M6 Damascene +
 * CMP polishing, and final Passivation!
 *
 * Dual synchronized 60 FPS live viewports:
 *   1. Crisp 2.5D Isometric Die Stage with animated cleanroom process FX
 *      (UV scanner sweep, ion-implant beam rain, CVD glow, CMP polish wave)
 *   2. Synchronized live Side Cross-Section slice building vertically in lockstep
 * ============================================================================
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Cpu,
  Factory,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { Language, LayerId, LayoutBox, TechFile } from '../types/vlsi';
import {
  getSortedPhysicalLayers,
  resolvePhysicalLayer,
  ResolvedPhysicalLayer,
} from '../engine/pdkStackResolver';
import { JedecOutlineSvg } from './JedecOutlineSvg';

export interface FabProcessModalProps {
  lang: Language;
  cellName: string;
  boxes: LayoutBox[];
  tech: TechFile;
  onOpenFullChip?: () => void;
  onClose: () => void;
}

type FabFxKind =
  | 'mask_set'
  | 'optical_stepper'
  | 'wafer'
  | 'implant'
  | 'uv_litho'
  | 'oxide_cvd'
  | 'metal_cmp'
  | 'passivation'
  | 'dicing'
  | 'wirebond'
  | 'packaging';

interface FabStepSpec {
  id: string;
  stepNum: number;
  shortEn: string;
  shortTr: string;
  titleEn: string;
  titleTr: string;
  processTagEn: string;
  processTagTr: string;
  descEn: string;
  descTr: string;
  analogyEn: string;
  analogyTr: string;
  layersAdded: LayerId[];
  fx: FabFxKind;
  accent: string;
  tempLabel: string;
  /** Optional real-foundry tape-out / DFM subtlety (Dummy Metal Fill, OPC, Antenna, Seal Ring, Latch-up) */
  dfmBadge?: string;
  dfmTitleEn?: string;
  dfmTitleTr?: string;
  dfmNoteEn?: string;
  dfmNoteTr?: string;
}

/**
 * Dynamically synthesizes a true, foundry-accurate fabrication recipe for ANY
 * built-in or user-imported Open-PDK (Sky130A, GF180MCU, IHP SG13G2, FreePDK45,
 * ASAP7, custom 400-layer KLayout .lyp / LEF / Magic .tech).
 * Guarantees 100% of drawn physical layers appear in exact thermal & vertical order!
 */
export function buildDynamicFabSteps(
  physicalLayers: ResolvedPhysicalLayer[],
  tech: TechFile
): FabStepSpec[] {
  const steps: FabStepSpec[] = [];
  const byGroup = (g: ResolvedPhysicalLayer['stageGroup']) =>
    physicalLayers.filter((rl) => rl.stageGroup === g);
  const labelList = (arr: ResolvedPhysicalLayer[]) =>
    arr.map((r) => r.pdkLabel.replace(/\s*\([^)]*\)/g, '').trim()).join(', ');
  const shortPdkToken = (rl: ResolvedPhysicalLayer, fallback: string, maxLen = 9): string => {
    const cleaned = rl.pdkLabel.replace(/\s*\([^)]*\)/g, '').trim();
    if (!cleaned || cleaned.length > maxLen) return fallback;
    return cleaned;
  };

  const maskCount = Math.max(1, physicalLayers.length);

  // 0A. Step 1: GDSII Tape-Out -> Photomask Set Decomposition (Chrome-on-Quartz Reticles!)
  steps.push({
    id: 'mask_set',
    stepNum: 0,
    shortEn: 'Mask Set',
    shortTr: 'Maskeler',
    titleEn: `GDSII Tape-Out — ${maskCount} Photomask Reticle Separation`,
    titleTr: `GDSII Tape-Out — ${maskCount} Fotomaskeye Ayrıştırma`,
    processTagEn: `E-BEAM MASK WRITER · ${maskCount} QUARTZ RETICLES`,
    processTagTr: `E-BEAM MASKE YAZICI · ${maskCount} KUVARS MASKE`,
    descEn: `Before a single silicon wafer enters the cleanroom, your finished GDSII layout is split into ${maskCount} individual physical layer masks (${tech.name}). An electron-beam writer etches each layer’s exact geometry as dark Chrome patterns onto ultra-flat fused-quartz glass plates (reticles) at 4× scale!`,
    descTr: `Tek bir silisyum wafer bile temiz odaya girmeden önce, bitmiş GDSII tasarımınız ${tech.name} prosesine ait ${maskCount} ayrı fiziksel katman maskesine ayrılır. Elektron demeti (e-beam) yazıcısı her katmanın geometrisini 4× ölçekte ultra düz kuvars cam plakalar üzerine koyu krom desen olarak işler!`,
    analogyEn: 'Just like color-separating a poster into individual silkscreen stencils (Cyan, Magenta, Yellow, Black) before printing — one precision quartz stencil per silicon layer!',
    analogyTr: 'Renkli bir afişi matbaada basmadan önce her rengin ayrı şablon kalıbına ayrılması gibidir — her silisyum katmanı için ayrı bir kuvars fotomaske hazırlanır!',
    layersAdded: [],
    fx: 'mask_set',
    accent: '#38bdf8',
    tempLabel: '22 °C',
    dfmBadge: 'OPC & MASK BIAS',
    dfmTitleEn: 'Real Fab Subtlety: Optical Proximity Correction (OPC)',
    dfmTitleTr: 'Gerçek Üretim İnceliği: Optik Yakınlık Düzeltmesi (OPC)',
    dfmNoteEn: 'At 130 nm and below, UV light diffraction rounds corners and shortens Poly line ends. Before e-beam mask writing, foundries automatically add tiny sub-wavelength serifs and "hammerheads" (OPC) onto the quartz masks so the printed silicon matches your drawn rectangles!',
    dfmNoteTr: '130 nm ve altında UV ışığın kırınımı köşeleri yuvarlatır ve Poly uçlarını kısaltır. E-beam maske yazımından önce fabrikalar kuvars maskeye dalga boyu altı çıkıntılar/çekiç başları (OPC) ekleyerek silikona basılan şeklin çiziminizle birebir çıkmasını sağlar!',
  });

  // 0B. Step 2: Optical Projection Lithography Stepper (193nm DUV Laser -> Condenser -> 4x Reticle -> Reduction Lens -> Wafer!)
  steps.push({
    id: 'optical_stepper',
    stepNum: 0,
    shortEn: 'DUV Optics',
    shortTr: 'Optik Kurulum',
    titleEn: 'Optical Projection Lithography Stepper (4× DUV)',
    titleTr: 'Optik Projeksiyon Litografi Sistemi (4× DUV)',
    processTagEn: '193nm ArF LASER · 4:1 REDUCTION OPTICS',
    processTagTr: '193nm ArF LAZER · 4:1 KÜÇÜLTME OPTİĞİ',
    descEn: 'To print each mask onto silicon, deep-UV excimer laser light (193 nm) passes through condenser lenses, shines through your 4× Chrome-on-Quartz reticle, and is shrunk 4:1 by a multi-element high-NA projection lens onto photoresist coating the silicon wafer — stepping die by die across the disc!',
    descTr: 'Her maskeyi silisyuma aktarmak için 193 nm derin-UV eksimer lazer ışığı yoğunlaştırıcı merceklerden geçer, 4× ölçekli krom-kuvars maskenizi aydınlatır ve yüksek-NA küçültme mercekleriyle 4:1 küçültülerek wafer üzerindeki fotoreziste basılır — adım adım tüm plakaya tekrarlanır!',
    analogyEn: 'A reverse movie projector running at nanometer precision: instead of enlarging film onto a cinema screen, it shrinks your glass mask 4× down onto a silicon wafer!',
    analogyTr: 'Ters çalışan ultra hassas bir sinema projektörü gibidir: görüntüyü perdeye büyütmek yerine cam maskenizi 4 kat küçülterek silisyum plakaya odaklar!',
    layersAdded: [],
    fx: 'optical_stepper',
    accent: '#a855f7',
    tempLabel: '22 °C',
  });

  // 1. Bare Silicon Wafer
  steps.push({
    id: 'wafer',
    stepNum: 0,
    shortEn: 'Wafer',
    shortTr: 'Wafer',
    titleEn: 'Bare P-Type Silicon Wafer',
    titleTr: 'Çıplak P-Tipi Silisyum Plaka (Wafer)',
    processTagEn: `SUBSTRATE · ${tech.name.toUpperCase()}`,
    processTagTr: `TABAN · ${tech.name.toUpperCase()}`,
    descEn: 'Everything starts with a mirror-polished disc of ultra-pure single-crystal silicon sliced from a cylindrical crystal ingot.',
    descTr: 'Her şey silindirik tek-kristal silisyum külçeden kesilip ayna gibi parlatılmış ultra saf bir silisyum diskle (wafer) başlar.',
    analogyEn: 'Think of this as the solid foundation plot before building a microscopic skyscraper.',
    analogyTr: 'Bunu mikroskobik bir gökdelen dikmeden önceki dümdüz temel arsası gibi düşünebilirsiniz.',
    layersAdded: [],
    fx: 'wafer',
    accent: '#64748b',
    tempLabel: '25 °C',
  });

  // 2. Optional Deep N-Well (Triple-Well Isolation)
  const deepWells = byGroup('deep_well');
  if (deepWells.length > 0) {
    const names = labelList(deepWells);
    steps.push({
      id: 'deep_well',
      stepNum: 0,
      shortEn: 'Deep Well',
      shortTr: 'Derin Kuyu',
      titleEn: `Deep N-Well Buried Isolation (${names})`,
      titleTr: `Derin N-Well Gömülü Yalıtım (${names})`,
      processTagEn: 'HIGH-ENERGY IMPLANT · 1.5 MeV P⁺',
      processTagTr: 'YÜKSEK ENERJİ EKİMİ · 1.5 MeV P⁺',
      descEn: `Mega-electron-volt Phosphorus ions punch deep beneath the surface (${names}) to form a buried electrical shield isolating noisy digital blocks from sensitive analog/RF circuits.`,
      descTr: `Mega-elektron-volt enerjili Fosfor iyonları silisyumun derinliklerine işleyerek (${names}) hassas analog/RF devreleri gürültülü dijital tabandan yalıtan gömülü bir zırh kurar.`,
      analogyEn: 'Like burying a waterproof underground bunker beneath a building so nearby subway vibrations never reach it.',
      analogyTr: 'Binanın altına yalıtımlı derin bir temel havuzu kurup komşu titreşimlerin içeri sızmasını önlemek gibidir.',
      layersAdded: deepWells.map((r) => r.id),
      fx: 'implant',
      accent: deepWells[0].def.color || '#14b8a6',
      tempLabel: '1100 °C',
    });
  }

  // 3. Wells (N-Well / P-Well)
  const wells = byGroup('well');
  const actives = byGroup('active');
  const hasPdiff = actives.some((r) => r.semMaterial === 'pdiff');
  if (wells.length > 0 || hasPdiff) {
    const names = wells.length > 0 ? labelList(wells) : 'N-Well';
    steps.push({
      id: 'wells',
      stepNum: 0,
      shortEn: wells[0] ? shortPdkToken(wells[0], 'N-Well') : 'N-Well',
      shortTr: wells[0] ? shortPdkToken(wells[0], 'N-Well') : 'N-Well',
      titleEn: `Well Ion Implantation & Thermal Drive-In (${names})`,
      titleTr: `Kuyu İyon İmplantasyonu & Isıl Difüzyon (${names})`,
      processTagEn: 'ION IMPLANT · 100 keV P⁺ / B⁺',
      processTagTr: 'İYON EKİMİ · 100 keV P⁺ / B⁺',
      descEn: `A particle accelerator shoots dopant ions through masked openings (${names}), carving N-type silicon pockets where PMOS transistors will sit.`,
      descTr: `Bir parçacık hızlandırıcı maske açıklıklarından katkı iyonları fırlatır (${names}); böylece PMOS transistörlerin oturacağı kuyular oluşur.`,
      analogyEn: 'Like spraying microscopic doping "fertilizer" into selected garden beds.',
      analogyTr: 'Bahçenin sadece belirli parsellerine mikroskobik katkı atomu ekmek gibidir.',
      layersAdded: wells.map((r) => r.id),
      fx: 'implant',
      accent: wells[0]?.def.color || '#10b981',
      tempLabel: '1050 °C',
      dfmBadge: 'LATCH-UP GUARD RINGS',
      dfmTitleEn: 'Real Fab Subtlety: Substrate Taps & Guard Rings',
      dfmTitleTr: 'Gerçek Üretim İnceliği: Kuyu Bağlantıları & Koruma Halkaları',
      dfmNoteEn: 'Bulk CMOS hides a parasitic PNP + NPN thyristor (SCR) between N-Well and P-Substrate. Foundries enforce strict maximum Well-Tap spacing and double N+/P+ guard rings around I/O & noisy digital blocks so voltage spikes never trigger destructive latch-up.',
      dfmNoteTr: 'CMOS içinde N-Well ile P-Taban arasında parazitik bir PNP+NPN tristör (SCR) gizlidir. Fabrikalar voltaj sıçramalarının yıkıcı latch-up tetiklememesi için sık N-Tap/P-Tap yerleşimi ve I/O ile dijital bloklar etrafında çift koruma halkası zorunlu kılar.',
    });
  }

  // 4. Active Silicon Islands & STI Glass Isolation
  if (actives.length > 0) {
    const names = labelList(actives);
    steps.push({
      id: 'active',
      stepNum: 0,
      shortEn: 'Active/STI',
      shortTr: 'Aktif/STI',
      titleEn: `Active Silicon Islands & STI Isolation (${names})`,
      titleTr: `Aktif Silisyum Adaları & STI Cam Yalıtımı (${names})`,
      processTagEn: 'SHALLOW TRENCH ISOLATION',
      processTagTr: 'SIĞ HENDEK YALITIMI (STI)',
      descEn: `Everywhere outside the active masks (${names}) is etched and filled with insulating SiO₂ glass trenches so neighboring transistors stay electrically isolated.`,
      descTr: `Aktif bölgelerin (${names}) dışı kazınıp yalıtkan SiO₂ cam hendeklerle doldurulur; böylece komşu transistörler birbirine karışmaz.`,
      analogyEn: 'Like digging glass moats around each house so electricity never leaks to the neighbor.',
      analogyTr: 'Elektriğin komşuya sızmaması için her transistörün etrafına cam hendek kazmak gibidir.',
      layersAdded: actives.map((r) => r.id),
      fx: 'oxide_cvd',
      accent: '#22c55e',
      tempLabel: '850 °C',
    });
  }

  // 5. Optional High-Voltage Thick Gate Oxide (hv_ox / dualgate / thickox)
  const hvOxides = byGroup('hv_oxide');
  if (hvOxides.length > 0) {
    const names = labelList(hvOxides);
    steps.push({
      id: 'hv_oxide',
      stepNum: 0,
      shortEn: 'HV Oxide',
      shortTr: 'HV Oksit',
      titleEn: `Dual-Gate Thick Oxide Growth (${names})`,
      titleTr: `Çift-Kapı Kalın HV Oksit Büyütme (${names})`,
      processTagEn: 'THERMAL OXIDATION · 12–15 nm SiO₂',
      processTagTr: 'ISIL OKSİTLENME · 12–15 nm SiO₂',
      descEn: `High-voltage / I/O transistors marked with ${names} grow an extra-thick SiO₂ insulating gate glass so 3.3V–5V signals never punch through and destroy the gate.`,
      descTr: `${names} ile işaretli yüksek voltajlı / I/O transistörlerde ekstra kalın SiO₂ kapı camı büyütülür; böylece 3.3V–5V sinyaller kapıyı delip bozmaz.`,
      analogyEn: 'Putting armored double-pane glass on exterior windows facing a storm while interior rooms use thin glass.',
      analogyTr: 'Dış fırtınaya bakan pencerelere kalın zırhlı çift cam, iç odalara ise ince cam takmak gibidir.',
      layersAdded: hvOxides.map((r) => r.id),
      fx: 'oxide_cvd',
      accent: hvOxides[0].def.color || '#38bdf8',
      tempLabel: '920 °C',
    });
  }

  // 6. Polysilicon Gate UV Lithography
  const polys = byGroup('poly');
  if (polys.length > 0) {
    const names = labelList(polys);
    steps.push({
      id: 'poly',
      stepNum: 0,
      shortEn: 'Poly Gate',
      shortTr: 'Poly Kapı',
      titleEn: `Gate Oxide & Polysilicon UV Lithography (${names})`,
      titleTr: `Kapı Oksidi & Poly Kapı UV Litografisi (${names})`,
      processTagEn: '193nm DUV LITHO + PLASMA ETCH',
      processTagTr: '193nm UV LİTOGRAFİ + AŞINDIRMA',
      descEn: `Ultra-thin insulating gate oxide grows in a furnace, followed by Polysilicon (${names}) patterned with deep-UV light. Wherever Poly crosses Active, a MOSFET transistor is born!`,
      descTr: `Fırında ultra ince kapı oksidi büyütülür, üstüne UV ışıkla Polisilikon (${names}) basılır. Poly’nin Aktif bölgeyi kestiği her yerde bir MOSFET doğar!`,
      analogyEn: 'This bridge is the microscopic valve handle that switches each transistor ON or OFF.',
      analogyTr: 'Bu köprü, her transistörü AÇIP KAPATAN mikroskobik vana koludur.',
      layersAdded: polys.map((r) => r.id),
      fx: 'uv_litho',
      accent: polys[0].def.color || '#f43f5e',
      tempLabel: '900 °C',
      dfmBadge: 'DUMMY POLY & ANTENNA',
      dfmTitleEn: 'Real Fab Subtlety: Dummy Poly Gates & Plasma Antenna Rules',
      dfmTitleTr: 'Gerçek Üretim İnceliği: Dummy Poly Kapılar & Anten Kuralı',
      dfmNoteEn: 'Analog designers flank differential pairs & current mirrors with electrically OFF Dummy Poly fingers so outer transistors see identical optical & plasma-etch neighbors. Also, long floating metal tied to a tiny Poly gate acts like a plasma antenna during etching and can blow out gate oxide — fixed with Metal Jumping or Antenna Diodes!',
      dfmNoteTr: 'Analog tasarımcılar fark yükselteçleri ve akım aynalarının iki dış kenarına kapalı Dummy Poly parmakları koyar; böylece dış transistörler de aynı optik/aşındırma komşuluğunu görür. Ayrıca uzun metal yolların küçük Poly kapılara doğrudan bağlanması plazma aşındırmada "Anten Etkisi" ile kapı oksidini delebilir — üst metale atlama veya Anten Diyotu ile çözülür!',
    });
  }

  // 7. Self-Aligned Source/Drain Implant (when transistors are present)
  if (actives.length > 0 || polys.length > 0) {
    steps.push({
      id: 'sd_implant',
      stepNum: 0,
      shortEn: 'S/D Implant',
      shortTr: 'S/D Ekimi',
      titleEn: 'Self-Aligned Source/Drain Implant & Spacers',
      titleTr: 'Kendinden Hizalı Source/Drain İyon Ekimi',
      processTagEn: 'SELF-ALIGNED ION SHOWER',
      processTagTr: 'KENDİNDEN HİZALI İYON YAĞMURU',
      descEn: 'High-dose ions rain across the wafer — the Poly gate acts like an umbrella shielding the channel underneath, so Source & Drain regions align automatically with zero error!',
      descTr: 'Tüm plakaya yoğun iyon yağmuru yağdırılır — Poly kapı şemsiye gibi altındaki kanalı korur, böylece Source ve Drain bölgeleri sıfır kaymayla otomatik hizalanır!',
      analogyEn: 'Spray-painting over a bridge leaves the road underneath untouched — nature’s cleverest alignment trick!',
      analogyTr: 'Bir köprünün üstünden sprey boya sıkınca köprünün altının boyanmaması gibi kusursuz bir hizalama hilesidir!',
      layersAdded: [],
      fx: 'implant',
      accent: '#f59e0b',
      tempLabel: '1000 °C',
    });
  }

  // 8. Optional Salicide-Block Precision Poly Resistor Mask (res_high, res_xhigh, rpm, urpm, salblock)
  const salblocks = byGroup('res_salblock');
  if (salblocks.length > 0) {
    const names = labelList(salblocks);
    steps.push({
      id: 'res_salblock',
      stepNum: 0,
      shortEn: 'Poly Res',
      shortTr: 'Poly Direnç',
      titleEn: `Salicide-Block High-R Poly Resistors (${names})`,
      titleTr: `Salisid-Blok Hassas Poly Dirençler (${names})`,
      processTagEn: 'Si₃N₄ SALICIDE BLOCK · HIGH-R POLY',
      processTagTr: 'Si₃N₄ SALİSİD BLOĞU · YÜKSEK DİRENÇ',
      descEn: `A nitride cap (${names}) shields selected Poly strips from metallic silicide formation — raising sheet resistance 50–100× to fabricate accurate on-chip analog resistors!`,
      descTr: `Bir nitrür kalkanı (${names}) seçilen Poly şeritlerini metalik silisid kaplamadan koruyarak yüzey direncini 50–100 kat artırır — böylece çip içi hassas analog dirençler üretilir!`,
      analogyEn: 'Masking tape over a strip of wood before metallic chrome plating so that strip stays resistive.',
      analogyTr: 'Krom kaplamadan önce belirli bir şeridi maskeleme bandıyla kapatıp direncini yüksek bırakmak gibidir.',
      layersAdded: salblocks.map((r) => r.id),
      fx: 'oxide_cvd',
      accent: salblocks[0].def.color || '#c084fc',
      tempLabel: '720 °C',
    });
  }

  // 9. Optional Custom Uploaded FEOL Masks
  const customFeol = byGroup('custom_feol');
  if (customFeol.length > 0) {
    const names = labelList(customFeol);
    steps.push({
      id: 'custom_feol',
      stepNum: 0,
      shortEn: 'PDK FEOL',
      shortTr: 'PDK FEOL',
      titleEn: `Custom PDK Front-End Masks (${names})`,
      titleTr: `Özel PDK Ön-Uç Maskeleri (${names})`,
      processTagEn: `CUSTOM PDK FEOL · ${tech.name.toUpperCase()}`,
      processTagTr: `ÖZEL PDK FEOL · ${tech.name.toUpperCase()}`,
      descEn: `Process-specific front-end layers from ${tech.name} (${names}) are patterned before back-end metallization begins.`,
      descTr: `${tech.name} prosesine özgü ön-uç katmanları (${names}), üst metal katmanlarına geçmeden önce silisyum yüzeyine işlenir.`,
      analogyEn: 'Specialty architectural fittings installed on the ground floor before pouring the upper stories.',
      analogyTr: 'Üst katlara çıkmadan önce zemin kata eklenen özel proses donanımları gibidir.',
      layersAdded: customFeol.map((r) => r.id),
      fx: 'uv_litho',
      accent: customFeol[0].def.color || '#38bdf8',
      tempLabel: '680 °C',
    });
  }

  // 10. Contacts (contact, licon, mcon)
  const contacts = byGroup('contact');
  if (contacts.length > 0) {
    const names = labelList(contacts);
    steps.push({
      id: 'contact',
      stepNum: 0,
      shortEn: shortPdkToken(contacts[0], 'Contacts', 8),
      shortTr: shortPdkToken(contacts[0], 'Kontaklar', 8),
      titleEn: `ILD Glass & Tungsten Contact Plugs (${names})`,
      titleTr: `Yalıtkan Cam (ILD) & Tungsten Kontaklar (${names})`,
      processTagEn: 'PLASMA ETCH + TUNGSTEN CVD',
      processTagTr: 'PLAZMA DELME + TUNGSTEN DOLGU',
      descEn: `Thick insulating SiO₂ buries the transistors safely; plasma drills tiny vertical elevator shafts (${names}) down to Poly & S/D and fills them with solid Tungsten (W) plugs.`,
      descTr: `Kalın SiO₂ cam katmanı transistörleri örter; plazma ile dikey asansör kuyuları (${names}) delinip içleri iletken Tungsten (W) sütunlarla doldurulur.`,
      analogyEn: 'Vertical elevator shafts rising from the ground-floor transistors up to the wiring skyways.',
      analogyTr: 'Zemin kattaki transistörlerden yukarıdaki metal yollara çıkan dikey asansör şaftlarıdır.',
      layersAdded: contacts.map((r) => r.id),
      fx: 'oxide_cvd',
      accent: '#e2e8f0',
      tempLabel: '420 °C',
    });
  }

  // 11. Optional Local Interconnect (Sky130 li1)
  const localInt = byGroup('local_interconnect');
  if (localInt.length > 0) {
    const names = labelList(localInt);
    steps.push({
      id: 'local_interconnect',
      stepNum: 0,
      shortEn: shortPdkToken(localInt[0], 'Local Int', 9),
      shortTr: shortPdkToken(localInt[0], 'Local Int', 9),
      titleEn: `Local Interconnect Routing (${names})`,
      titleTr: `Yerel Ara Bağlantı Katmanı (${names})`,
      processTagEn: 'TiN LOCAL INTERCONNECT · DAMASCENE',
      processTagTr: 'TiN YEREL ARA BAĞLANTI',
      descEn: `An ultra-compact TiN local interconnect level (${names}) wires tight standard-cell connections right underneath Metal 1 without burning Metal 1 routing tracks.`,
      descTr: `Ultra kompakt TiN yerel ara bağlantı katmanı (${names}), Metal 1 yollarını işgal etmeden hücre içi kısa bağlantıları hemen alt katta kurar.`,
      analogyEn: 'Private indoor hallways connecting adjacent rooms before stepping out onto the main street.',
      analogyTr: 'Ana caddeye çıkmadan bitişik odaları doğrudan birbirine bağlayan iç koridorlar gibidir.',
      layersAdded: localInt.map((r) => r.id),
      fx: 'metal_cmp',
      accent: localInt[0].def.color || '#38bdf8',
      tempLabel: '400 °C',
    });
  }

  // 12. Dynamic BEOL Metal Tiers (M1..M12, TopMetal1/2, Via1..11, TopVia1/2) + Interleaved MIM Cap & RF Inductors!
  const beolTiers = byGroup('metal_tier');
  const mimCaps = byGroup('mim_cap');
  const inductors = byGroup('inductor');
  const levelsSet = new Set<number>();
  for (const r of beolTiers) {
    if (r.metalLevel > 0) levelsSet.add(r.metalLevel);
  }
  const sortedLevels = Array.from(levelsSet).sort((a, b) => a - b);

  // Build ordered BEOL milestones (individual step per metal up to 5 metals; smart grouping if >5 metals!)
  type TierBucket = { levels: number[]; layers: ResolvedPhysicalLayer[]; maxLevel: number };
  const buckets: TierBucket[] = [];
  if (sortedLevels.length <= 5) {
    for (const lvl of sortedLevels) {
      const layers = beolTiers.filter((r) => r.metalLevel === lvl);
      buckets.push({ levels: [lvl], layers, maxLevel: lvl });
    }
  } else {
    // Individual steps for bottom 3 metals, grouped middle global metals, dedicated top RF/Power metal step!
    for (let i = 0; i < 3; i++) {
      const lvl = sortedLevels[i];
      buckets.push({ levels: [lvl], layers: beolTiers.filter((r) => r.metalLevel === lvl), maxLevel: lvl });
    }
    const midLevels = sortedLevels.slice(3, sortedLevels.length - 1);
    if (midLevels.length > 0) {
      buckets.push({
        levels: midLevels,
        layers: beolTiers.filter((r) => midLevels.includes(r.metalLevel)),
        maxLevel: midLevels[midLevels.length - 1],
      });
    }
    const topLvl = sortedLevels[sortedLevels.length - 1];
    buckets.push({
      levels: [topLvl],
      layers: beolTiers.filter((r) => r.metalLevel === topLvl),
      maxLevel: topLvl,
    });
  }

  let mimInserted = false;
  const mimTargetLevel = mimCaps[0]?.metalLevel ?? 3;
  const pushMimStep = () => {
    if (mimInserted || mimCaps.length === 0) return;
    mimInserted = true;
    const names = labelList(mimCaps);
    steps.push({
      id: 'mim_cap',
      stepNum: 0,
      shortEn: 'MIM Cap',
      shortTr: 'MIM Kap.',
      titleEn: `MIM Capacitor High-k Dielectric (${names})`,
      titleTr: `MIM Kapasitör Yüksek-k Dielektrik (${names})`,
      processTagEn: 'Al₂O₃ / Si₃N₄ · PRECISION MIM CAP',
      processTagTr: 'Al₂O₃ / Si₃N₄ · HASSAS MIM KAPASİTÖR',
      descEn: `An ultra-uniform nanometer dielectric film (${names}) is sandwiched between two upper metal plates — creating a high-Q, low-parasitic parallel-plate capacitor right above the transistors!`,
      descTr: `İki üst metal plaka arasına nanometre hassasiyetinde dielektrik film (${names}) sandviçlenir — böylece transistörlerin tam üzerinde yüksek kaliteli, düşük parazitikli paralel plaka kapasitör üretilir!`,
      analogyEn: 'Two flat aluminum trays separated by a razor-thin sheet of wax paper storing electrical charge.',
      analogyTr: 'Aralarında mikroskobik incelikte yalıtkan film bulunan iki düz metal tepsi arasında elektrik yükü depolamak gibidir.',
      layersAdded: mimCaps.map((r) => r.id),
      fx: 'oxide_cvd',
      accent: mimCaps[0].def.color || '#2dd4bf',
      tempLabel: '360 °C',
    });
  };

  for (const bucket of buckets) {
    const metalsInBucket = bucket.layers.filter((r) => !r.isViaOrContact);
    const viasInBucket = bucket.layers.filter((r) => r.isViaOrContact);
    const primaryMetal = metalsInBucket[metalsInBucket.length - 1] ?? bucket.layers[0];
    const isFirstMetal = bucket.levels.length === 1 && bucket.levels[0] === 1;
    const isGrouped = bucket.levels.length > 1;
    const cleanMetalName = primaryMetal.pdkLabel.replace(/\s*\([^)]*\)/g, '').trim();
    const shortTag = isGrouped
      ? `M${bucket.levels[0]}–M${bucket.levels[bucket.levels.length - 1]}`
      : viasInBucket.length > 0 && metalsInBucket.length > 0
      ? `${shortPdkToken(viasInBucket[0], `V${viasInBucket[0].viaLevel}`, 5).replace(/\s+/g, '')}+${shortPdkToken(metalsInBucket[0], `M${metalsInBucket[0].metalLevel}`, 8).replace(/\s+/g, '')}`
      : shortPdkToken(primaryMetal, `Metal ${bucket.levels[0]}`, 10);
    const names = labelList(bucket.layers);

    steps.push({
      id: isGrouped ? `metals_${bucket.levels[0]}_${bucket.maxLevel}` : `metal_${bucket.levels[0]}`,
      stepNum: 0,
      shortEn: shortTag,
      shortTr: shortTag,
      titleEn: isFirstMetal
        ? `Metal 1 Interconnect & CMP Polish (${names})`
        : isGrouped
        ? `Upper Global Metal Stack (${names})`
        : `${viasInBucket.length > 0 ? 'Vias & ' : ''}${cleanMetalName} Interconnect & CMP (${names})`,
      titleTr: isFirstMetal
        ? `Metal 1 Yolları & CMP Parlatma (${names})`
        : isGrouped
        ? `Üst Global Metal Yığını (${names})`
        : `${viasInBucket.length > 0 ? 'Via & ' : ''}${cleanMetalName} Katmanı & CMP (${names})`,
      processTagEn: isFirstMetal
        ? 'DAMASCENE METAL 1 + CMP POLISH'
        : `BEOL LEVEL ${bucket.levels[0]}${isGrouped ? `–${bucket.maxLevel}` : ''} · DAMASCENE + CMP`,
      processTagTr: isFirstMetal
        ? 'METAL 1 KAPLAMA + CMP DÜZLEŞTİRME'
        : `BEOL KAT ${bucket.levels[0]}${isGrouped ? `–${bucket.maxLevel}` : ''} · METAL + CMP`,
      descEn: isFirstMetal
        ? `Metal 1 (${names}) fills carved trenches to wire transistors into logic gates and power rails, then a spinning Chemical-Mechanical Polisher (CMP) buffs the wafer mirror-flat!`
        : `Another SiO₂ glass blanket is deposited, vertical vias punch upward, and ${names} routes crossing signals, clocks & power highways cleanly overhead without shorting lower floors!`,
      descTr: isFirstMetal
        ? `Metal 1 (${names}) kanalları doldurarak transistörleri kapılara ve güç hatlarına bağlar; ardından dönen CMP parlatıcı yüzeyi ayna gibi düzleştirir!`
        : `Üstüne yeni bir yalıtkan cam tabakası atılır, dikey via’lar yukarı çıkar ve ${names} kesişen sinyalleri, saat ve güç hatlarını alt katlara değmeden üst geçitten taşır!`,
      analogyEn: isFirstMetal
        ? 'Paving the first-floor electrical streets and sanding the concrete mirror-flat before building floor 2.'
        : 'Building elevated highway overpasses so multiple electrical signals can cross in 3D without colliding.',
      analogyTr: isFirstMetal
        ? 'Birinci katın elektrik caddelerini döküp 2. kata çıkmadan önce zemini zımparayla dümdüz etmek gibidir.'
        : 'Kabloların birbirine çarpmadan 3 boyutlu kesişmesi için üst geçit otoyol köprüleri inşa etmek gibidir.',
      layersAdded: bucket.layers.map((r) => r.id),
      fx: 'metal_cmp',
      accent: primaryMetal.def.color || '#06b6d4',
      tempLabel: '350 °C',
      dfmBadge: 'MANDATORY DUMMY METAL FILL',
      dfmTitleEn: 'Real Fab Subtlety: Forced Dummy Metal Fill & No-Fill Layers!',
      dfmTitleTr: 'Gerçek Üretim İnceliği: Zorunlu Dummy Metal & No-Fill Katmanları!',
      dfmNoteEn: 'Foundries enforce strict local pattern density (typically 20%–70% Metal coverage per 100×100 µm window). If empty space is left bare, the spinning CMP pad unevenly dishes/erodes soft copper and oxide, ruining upper-layer flatness! So designers MUST tile floating Dummy Metal squares everywhere — except inside special Fill-Exclusion ("No-Fill") blocker masks placed over RF inductors, MIM caps, and high-Z analog nodes.',
      dfmNoteTr: 'Fabrikalar her 100×100 µm pencerede %20–%70 metal yoğunluğu zorunlu tutar. Boş alan bırakılırsa dönen CMP parlatıcı yumuşak bakır ve oksidi çanaklaştırarak (dishing/erosion) üst katların düzlüğünü bozar! Bu yüzden boşluklara zorla yüzer Dummy Metal karoları döşenir; ancak RF bobin, MIM kapasitör ve hassas analog düğümlerin üstüne parazitik kapasite/kayıp olmaması için özel "No-Fill" (dolgu yasak) katmanı çizilir.',
    });

    if (!mimInserted && mimCaps.length > 0 && bucket.maxLevel >= mimTargetLevel) {
      pushMimStep();
    }
  }
  // If MIM cap exists even without upper metals drawn up to capLevel, still give it its step!
  pushMimStep();

  // 13. Optional RF Spiral Inductor Thick Top Metal (ind_mk)
  if (inductors.length > 0) {
    const names = labelList(inductors);
    steps.push({
      id: 'inductor',
      stepNum: 0,
      shortEn: 'RF Coil',
      shortTr: 'RF Bobin',
      titleEn: `Ultra-Thick RF Top-Metal Inductor (${names})`,
      titleTr: `Ultra-Kalın RF Üst-Metal Bobin (${names})`,
      processTagEn: 'THICK Cu/Al RF SPIRAL · HIGH-Q',
      processTagTr: 'KALIN Cu/Al RF SPİRAL · YÜKSEK-Q',
      descEn: `An extra-thick top metal spiral (${names}) high above the lossy silicon substrate minimizes skin-effect resistance for GHz RF oscillators and LNAs.`,
      descTr: `Kayıplı silisyum tabandan olabildiğince yüksekte üretilen ekstra kalın üst metal spiral (${names}), GHz frekanslı RF osilatör ve LNA devrelerinde yüksek Q sağlar.`,
      analogyEn: 'Placing a thick copper radio antenna on the rooftop far away from ground interference.',
      analogyTr: 'Parazitten uzak kalması için kalın bakır bir radyo bobinini binanın en üst çatısına yerleştirmek gibidir.',
      layersAdded: inductors.map((r) => r.id),
      fx: 'metal_cmp',
      accent: inductors[0].def.color || '#f59e0b',
      tempLabel: '340 °C',
    });
  }

  // 14. Optional Custom Uploaded BEOL Masks
  const customBeol = byGroup('custom_beol');
  if (customBeol.length > 0) {
    const names = labelList(customBeol);
    steps.push({
      id: 'custom_beol',
      stepNum: 0,
      shortEn: 'PDK BEOL',
      shortTr: 'PDK BEOL',
      titleEn: `Custom PDK Back-End Layers (${names})`,
      titleTr: `Özel PDK Arka-Uç Katmanları (${names})`,
      processTagEn: `CUSTOM PDK BEOL · ${tech.name.toUpperCase()}`,
      processTagTr: `ÖZEL PDK BEOL · ${tech.name.toUpperCase()}`,
      descEn: `Process-specific upper back-end layers from ${tech.name} (${names}) complete the interconnect stack before final passivation.`,
      descTr: `${tech.name} prosesine özgü üst arka-uç katmanları (${names}), son koruyucu pasivasyon öncesinde bağlantı yığınını tamamlar.`,
      analogyEn: 'Specialty upper-deck routing and shielding layers unique to this foundry’s recipe.',
      analogyTr: 'Bu fabrikanın proses reçetesine özgü üst kat koruma ve bağlantı donanımlarıdır.',
      layersAdded: customBeol.map((r) => r.id),
      fx: 'metal_cmp',
      accent: customBeol[0].def.color || '#a855f7',
      tempLabel: '350 °C',
    });
  }

  // 15. Passivation Armor Glass (attaches any drawn `passiv` pad-opening mask!)
  const passivs = byGroup('passivation');
  steps.push({
    id: 'passivation',
    stepNum: 0,
    shortEn: 'Passivation',
    shortTr: 'Pasivasyon',
    titleEn: passivs.length > 0 ? `Passivation Armor & Pad Windows (${labelList(passivs)})` : 'Passivation Armor Glass (Si₃N₄)',
    titleTr: passivs.length > 0 ? `Pasivasyon Zırhı & Pad Pencereleri (${labelList(passivs)})` : 'Pasivasyon Koruma Zırhı (Si₃N₄)',
    processTagEn: 'FINAL Si₃N₄ SEAL · WAFER COMPLETE',
    processTagTr: 'SON Si₃N₄ KORUMA · WAFER TAMAM',
    descEn: 'A rock-hard Silicon Nitride (Si₃N₄) protective glass seals your finished circuit against moisture and scratches — leaving only outer bond pads exposed.',
    descTr: 'Çok sert Silisyum Nitrür (Si₃N₄) koruma zırhı bitmiş devrenizi nem ve çiziklere karşı mühürler — sadece altın tel bağlanacak dış pad’ler açık bırakılır.',
    analogyEn: 'Clear protective lacquer over a finished painting before cutting it out of the sheet.',
    analogyTr: 'Biten bir tablonun üstüne koruyucu vernik atmak gibidir; artık kesilmeye hazır!',
    layersAdded: passivs.map((r) => r.id),
    fx: 'passivation',
    accent: '#34d399',
    tempLabel: '380 °C',
  });

  // 16. Backend: 300mm Wafer Dicing (Diamond Saw)
  steps.push({
    id: 'dicing',
    stepNum: 0,
    shortEn: 'Wafer Cut',
    shortTr: 'Wafer Kesimi',
    titleEn: 'Wafer Dicing — Diamond Saw Singulation',
    titleTr: 'Wafer Kesimi — Elmas Testere ile Çip Ayırma',
    processTagEn: '300mm WAFER · 40,000 RPM DIAMOND SAW',
    processTagTr: '300mm WAFER · ELMAS TESTERE KESİMİ',
    descEn: 'A real fab never prints just one chip — it prints hundreds of identical copies of your circuit side by side on a round silicon wafer! A razor-thin diamond saw slices along the scribe streets to separate one individual silicon die.',
    descTr: 'Bir fabrika tek bir çip basmaz — yuvarlak bir silisyum plaka (wafer) üzerine devrenizden yüzlerce kopyayı yan yana basar! Şimdi 40.000 RPM dönen elmas testere, kesim sokaklarından geçerek her bir çipi (die) tek tek ayırır.',
    analogyEn: 'Like baking a whole round tray of brownies and slicing along the grid lines to lift out one neat square!',
    analogyTr: 'Kocaman yuvarlak bir tepsi baklava pişirip çizgilerden bıçakla keserek tek bir dilimi çıkarmak gibidir!',
    layersAdded: [],
    fx: 'dicing',
    accent: '#38bdf8',
    tempLabel: '25 °C',
    dfmBadge: 'DIE SEAL RING',
    dfmTitleEn: 'Real Fab Subtlety: Mandatory Crack-Stop Seal Ring',
    dfmTitleTr: 'Gerçek Üretim İnceliği: Zorunlu Çatlak Önleyici Seal Ring',
    dfmNoteEn: 'Before tape-out approval, every real silicon die must be surrounded by a continuous stacked-metal + slotted-via Seal Ring just inside the scribe street. It acts like an armored moat stopping microscopic cracks and moisture from the 40,000 RPM diamond saw from reaching your active transistors!',
    dfmNoteTr: 'Tape-out onayı için her gerçek çipin kesim sokağının hemen içine tüm metallerden ve sürekli via şeritlerinden oluşan kapalı bir "Seal Ring" zırhı konur. Bu halka, 40.000 RPM elmas testerenin oluşturabileceği mikro çatlakların ve nemin aktif devrenize yürümesini engeller!',
  });

  // 17. Backend: Copper Leadframe & 25 µm Gold Wirebonding
  steps.push({
    id: 'wirebond',
    stepNum: 0,
    shortEn: 'Wirebond',
    shortTr: 'Altın Tel',
    titleEn: 'Die Attach & 25 µm Gold Wirebonding',
    titleTr: 'Zarı Yapıştırma & 25 µm Altın Tel Bağlama',
    processTagEn: 'COPPER LEADFRAME · Au WIREBONDING',
    processTagTr: 'BAKIR TABAN · ALTIN TEL BAĞLAMA',
    descEn: 'Your freshly diced silicon die is glued onto a copper leadframe paddle, then an ultrasonic bonder stitches 25 µm gold wires (3× thinner than human hair!) connecting tiny die pads out to millimeter-scale package pins.',
    descTr: 'Kesilen silisyum zar bakır bir taşıyıcıya (leadframe) yapıştırılır; ardından ultrasonik makine insan saçından 3 kat ince (25 µm) saf altın tellerle mikroskobik pad’leri dıştaki metal bacaklara diker.',
    analogyEn: 'A robotic sewing machine stitching golden micro-bridges so your silicon city can talk to the outside world.',
    analogyTr: 'Mikroskobik çip şehrinizin dış dünyayla konuşabilmesi için altın köprüler diken robotik dikiş makinesi gibidir.',
    layersAdded: [],
    fx: 'wirebond',
    accent: '#fbbf24',
    tempLabel: '180 °C',
  });

  // 18. Backend: Black Epoxy Molding & Laser Marking
  steps.push({
    id: 'packaging',
    stepNum: 0,
    shortEn: 'Package',
    shortTr: 'Paketleme',
    titleEn: 'Black Epoxy Molding & Laser Marking (Done!)',
    titleTr: 'Siyah Epoksi Kalıplama & Lazer Baskı (Bitti!)',
    processTagEn: 'QFN EPOXY MOLD · LASER MARK · PCB READY',
    processTagTr: 'QFN EPOKSİ KALIP · LAZER BASKI · HAZIR',
    descEn: 'Molten black epoxy resin encapsulates the fragile silicon die and gold wires into a rock-hard IC package, shielding it from light, shock, and moisture — then a laser engraves the chip name on top. Ready to solder onto a PCB!',
    descTr: 'Erimiş siyah epoksi reçine hassas silisyum zarı ve altın telleri taş gibi sert bir gövdeye hapsedip ışık, darbe ve nemden korur; son olarak lazerle üstüne çipin adı yazılır. Artık PCB’ye lehimlenmeye hazır!',
    analogyEn: 'Sealing a delicate watch movement inside a rugged black case and laser-engraving your brand on the lid!',
    analogyTr: 'Hassas bir saat mekanizmasını zırhlı siyah bir kasaya kapatıp kapağına markanızı lazerle kazımak gibidir!',
    layersAdded: [],
    fx: 'packaging',
    accent: '#f97316',
    tempLabel: '175 °C',
  });

  return steps.map((st, idx) => ({ ...st, stepNum: idx + 1 }));
}

interface DynamicIsoVisual {
  zBase: number;
  zHeight: number;
  top: string;
  left: string;
  right: string;
}

interface DynamicXsecBand {
  yTop: number;
  h: number;
  col: string;
}

export const FabProcessModal: React.FC<FabProcessModalProps> = ({
  lang,
  cellName,
  boxes,
  tech,
  onOpenFullChip,
  onClose,
}) => {
  // Dynamically resolve EVERY drawn physical layer for the active PDK (built-in or 400+ layer uploaded PDK!)
  const physicalLayers = useMemo<ResolvedPhysicalLayer[]>(
    () => getSortedPhysicalLayers(boxes, tech),
    [boxes, tech]
  );

  const resolvedMap = useMemo(() => {
    const m = new Map<LayerId, ResolvedPhysicalLayer>();
    for (const rl of physicalLayers) m.set(rl.id, rl);
    return m;
  }, [physicalLayers]);

  // Synthesize the true cleanroom process recipe for the active PDK & layout!
  const activeSteps = useMemo<FabStepSpec[]>(
    () => buildDynamicFabSteps(physicalLayers, tech),
    [physicalLayers, tech]
  );

  // Auto-scaled 2.5D Isometric & Side Cross-Section elevation geometry for ANY stack height (1M..12M+ & TopMetal2!)
  const stackGeometry = useMemo(() => {
    let maxNonPassivWorldY = 5.2;
    for (const rl of physicalLayers) {
      if (rl.stageGroup !== 'passivation' && rl.worldY2 > maxNonPassivWorldY) {
        maxNonPassivWorldY = rl.worldY2;
      }
    }
    // Scale 0..maxNonPassivWorldY into crisp 0..146 isometric Z units (zero clipping even on 10-metal stacks!)
    const isoScaleZ = 146 / Math.max(5.8, maxNonPassivWorldY + 0.4);
    const isoMap = new Map<LayerId, DynamicIsoVisual>();
    let maxIsoTopZ = 38;

    const XH = 132;
    const subY = XH - 34; // 98px
    const availXsecH = subY - 18; // 80px above substrate
    const xsecMap = new Map<LayerId, DynamicXsecBand>();

    for (const rl of physicalLayers) {
      if (rl.stageGroup === 'deep_well') {
        isoMap.set(rl.id, { zBase: 0, zHeight: 2.2, top: rl.isoTop, left: rl.isoLeft, right: rl.isoRight });
        xsecMap.set(rl.id, { yTop: subY, h: 28, col: rl.isoTop });
        continue;
      }
      if (rl.stageGroup === 'well') {
        isoMap.set(rl.id, { zBase: 0.4, zHeight: 3.0, top: rl.isoTop, left: rl.isoLeft, right: rl.isoRight });
        xsecMap.set(rl.id, { yTop: subY, h: 19, col: rl.isoTop });
        continue;
      }
      if (rl.stageGroup === 'active') {
        isoMap.set(rl.id, { zBase: 2.2, zHeight: 6.2, top: rl.isoTop, left: rl.isoLeft, right: rl.isoRight });
        xsecMap.set(rl.id, { yTop: subY, h: 10, col: rl.def.color });
        continue;
      }
      if (rl.stageGroup === 'passivation') {
        // Defer until after maxIsoTopZ is finalized
        continue;
      }

      const z0 = Math.max(6, rl.worldY1 * isoScaleZ);
      const rawZh = Math.max(3.6, (rl.worldY2 - rl.worldY1) * isoScaleZ);
      const z1 = z0 + rawZh;
      if (z1 > maxIsoTopZ) maxIsoTopZ = z1;
      isoMap.set(rl.id, {
        zBase: z0,
        zHeight: rawZh,
        top: rl.isoTop,
        left: rl.isoLeft,
        right: rl.isoRight,
      });

      // Synchronized Side Cross-Section band mapped cleanly into [subY .. 18]
      const yBotPx = subY - (Math.max(0, rl.worldY1) / Math.max(5.8, maxNonPassivWorldY + 0.4)) * availXsecH;
      const yTopPx = subY - (Math.max(0, rl.worldY2) / Math.max(5.8, maxNonPassivWorldY + 0.4)) * availXsecH;
      const bandH = Math.max(4.5, yBotPx - yTopPx);
      xsecMap.set(rl.id, {
        yTop: Math.max(14, yBotPx - bandH),
        h: bandH,
        col: rl.isViaOrContact ? '#e2e8f0' : rl.def.color,
      });
    }

    // Place any drawn passivation layer crisply above the highest fabricated metal
    for (const rl of physicalLayers) {
      if (rl.stageGroup !== 'passivation') continue;
      isoMap.set(rl.id, {
        zBase: maxIsoTopZ + 2,
        zHeight: 4.5,
        top: rl.isoTop,
        left: rl.isoLeft,
        right: rl.isoRight,
      });
      xsecMap.set(rl.id, {
        yTop: 12,
        h: 7,
        col: 'rgba(52, 211, 153, 0.48)',
      });
    }

    return { isoMap, xsecMap, maxIsoTopZ };
  }, [physicalLayers]);

  const [stepIdx, setStepIdx] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [speed, setSpeed] = useState<0.75 | 1 | 1.6>(1);

  // Clamp stepIdx cleanly if circuit or PDK changes
  useEffect(() => {
    setStepIdx((prev) => Math.min(prev, Math.max(0, activeSteps.length - 1)));
  }, [activeSteps.length]);

  const isoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const xsecCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stepProgressRef = useRef<number>(0); // 0..1 progress within current fab step

  // Compute physical bounds of the user's layout
  const bounds = useMemo(() => {
    if (boxes.length === 0) return { minX: 0, maxX: 28, minY: 0, maxY: 28, cx: 14, cy: 14, span: 28 };
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const b of boxes) {
      minX = Math.min(minX, b.x1, b.x2);
      maxX = Math.max(maxX, b.x1, b.x2);
      minY = Math.min(minY, b.y1, b.y2);
      maxY = Math.max(maxY, b.y1, b.y2);
    }
    return {
      minX, maxX, minY, maxY,
      cx: (minX + maxX) * 0.5,
      cy: (minY + maxY) * 0.5,
      span: Math.max(16, maxX - minX, maxY - minY),
    };
  }, [boxes]);

  // Pick richest horizontal Y slice for synchronized side cross-section using semantic PDK roles
  const sliceY = useMemo(() => {
    if (boxes.length === 0) return 14;
    let bestY = bounds.cy;
    let bestScore = -1;
    const h = Math.max(4, bounds.maxY - bounds.minY);
    for (let s = 14; s <= 86; s += 2) {
      const y = bounds.minY + (s / 100) * h;
      const hit = new Set<LayerId>();
      for (const b of boxes) {
        if (y >= Math.min(b.y1, b.y2) && y <= Math.max(b.y1, b.y2)) hit.add(b.layer);
      }
      let score = hit.size;
      for (const lid of hit) {
        const rl = resolvedMap.get(lid) ?? resolvePhysicalLayer(lid, tech);
        if (!rl.isPhysical) continue;
        if (rl.isViaOrContact && rl.viaLevel === 0) score += 5;
        else if (rl.isViaOrContact) score += 2;
        if (rl.stageGroup === 'poly') score += 4;
        if (rl.stageGroup === 'active') score += 3;
        if (rl.role === 'metal') score += 3;
        if (rl.stageGroup === 'mim_cap' || rl.stageGroup === 'res_salblock' || rl.stageGroup === 'hv_oxide') score += 3;
      }
      if (score > bestScore) {
        bestScore = score;
        bestY = y;
      }
    }
    return bestY;
  }, [boxes, bounds, resolvedMap, tech]);

  // Reset per-step animation progress when user manually switches steps
  const selectStep = (nextIdx: number, pausePlayback = true) => {
    const clamped = Math.max(0, Math.min(activeSteps.length - 1, nextIdx));
    stepProgressRef.current = 0;
    setStepIdx(clamped);
    if (pausePlayback) setIsPlaying(false);
  };

  // Precompute which step introduces each layer
  const layerIntroStep = useMemo(() => {
    const map = new Map<LayerId, number>();
    activeSteps.forEach((st, idx) => {
      for (const l of st.layersAdded) map.set(l, idx);
    });
    return map;
  }, [activeSteps]);

  // Live refs for zero-jank 60 FPS animation loop
  const stateRef = useRef({ stepIdx, isPlaying, speed, activeSteps });
  stateRef.current = { stepIdx, isPlaying, speed, activeSteps };

  // Main 60 FPS Dual Viewport Render Loop (Isometric Die + Synchronized Cross-Section!)
  useEffect(() => {
    const isoCanvas = isoCanvasRef.current;
    const xsecCanvas = xsecCanvasRef.current;
    if (!isoCanvas || !xsecCanvas) return;

    let rafId = 0;
    let lastNow = performance.now();
    let elapsed = 0;

    const easeOutCubic = (t: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastNow) / 1000));
      lastNow = now;
      elapsed += dt;

      const { stepIdx: curIdx, isPlaying: playing, speed: spd, activeSteps: steps } = stateRef.current;
      const curStep = steps[curIdx] ?? steps[0];

      // Advance within-step animation (takes ~2.35s / speed per step)
      const stepDuration = 2.45 / spd;
      if (playing) {
        stepProgressRef.current += dt / stepDuration;
        if (stepProgressRef.current >= 1) {
          if (curIdx < steps.length - 1) {
            stepProgressRef.current = 0;
            setStepIdx(curIdx + 1);
          } else {
            stepProgressRef.current = 1;
            setIsPlaying(false);
          }
        }
      } else {
        // When manually stepped, still play out the entrance animation smoothly to 1.0!
        stepProgressRef.current = Math.min(1, stepProgressRef.current + dt / 1.15);
      }

      const prog = Math.min(1, stepProgressRef.current);

      // ================================================================
      // 1. RENDER 2.5D ISOMETRIC SILICON WAFER FABRICATION STAGE
      // ================================================================
      const W = 820;
      const H = 425;
      if (isoCanvas.width !== W || isoCanvas.height !== H) {
        isoCanvas.width = W;
        isoCanvas.height = H;
      }
      const ctx = isoCanvas.getContext('2d');
      if (ctx) {
        // Cleanroom dark studio backdrop
        const bg = ctx.createRadialGradient(W * 0.5, H * 0.48, 40, W * 0.5, H * 0.5, W * 0.65);
        bg.addColorStop(0, '#0c1c36');
        bg.addColorStop(0.6, '#060f20');
        bg.addColorStop(1, '#02060f');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);

        // Isometric projection mapping (lx, ly, z) -> (sx, sy)
        const isoScale = Math.min(340 / bounds.span, 11.5);
        const zScale = 0.92;
        const originX = W * 0.5;
        const originY = H * 0.58;
        const proj = (lx: number, ly: number, z: number) => {
          const dx = lx - bounds.cx;
          const dy = -(ly - bounds.cy); // +lambda Y toward upper-left
          return {
            sx: originX + (dx - dy) * 0.866 * isoScale,
            sy: originY + (dx + dy) * 0.44 * isoScale - z * zScale,
          };
        };

        // Helper to draw a crisp 3-face isometric prism
        const drawIsoPrism = (
          x1: number, y1: number, x2: number, y2: number,
          z0: number, z1: number,
          topCol: string, leftCol: string, rightCol: string,
          alpha = 1
        ) => {
          if (z1 <= z0 + 0.05) return;
          const p00t = proj(x1, y2, z1); // top-back
          const p10t = proj(x2, y2, z1); // top-right
          const p11t = proj(x2, y1, z1); // top-front
          const p01t = proj(x1, y1, z1); // top-left

          const p10b = proj(x2, y2, z0);
          const p11b = proj(x2, y1, z0);
          const p01b = proj(x1, y1, z0);

          ctx.save();
          ctx.globalAlpha = alpha;

          // Left-front face (y = y1)
          ctx.fillStyle = leftCol;
          ctx.beginPath();
          ctx.moveTo(p01t.sx, p01t.sy);
          ctx.lineTo(p11t.sx, p11t.sy);
          ctx.lineTo(p11b.sx, p11b.sy);
          ctx.lineTo(p01b.sx, p01b.sy);
          ctx.closePath();
          ctx.fill();

          // Right-front face (x = x2)
          ctx.fillStyle = rightCol;
          ctx.beginPath();
          ctx.moveTo(p11t.sx, p11t.sy);
          ctx.lineTo(p10t.sx, p10t.sy);
          ctx.lineTo(p10b.sx, p10b.sy);
          ctx.lineTo(p11b.sx, p11b.sy);
          ctx.closePath();
          ctx.fill();

          // Top face
          ctx.fillStyle = topCol;
          ctx.beginPath();
          ctx.moveTo(p00t.sx, p00t.sy);
          ctx.lineTo(p10t.sx, p10t.sy);
          ctx.lineTo(p11t.sx, p11t.sy);
          ctx.lineTo(p01t.sx, p01t.sy);
          ctx.closePath();
          ctx.fill();

          ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
          ctx.lineWidth = 0.7;
          ctx.stroke();
          ctx.restore();
        };

        const isSpecialStage =
          curStep.fx === 'mask_set' ||
          curStep.fx === 'optical_stepper' ||
          curStep.fx === 'dicing' ||
          curStep.fx === 'wirebond' ||
          curStep.fx === 'packaging';

        if (curStep.fx === 'mask_set') {
          // ==============================================================
          // FRONTEND INTRO A: GDSII -> REAL CHROME-ON-QUARTZ PHOTOMASK STACK!
          // ==============================================================
          const maskList = physicalLayers.length > 0 ? physicalLayers : [];
          const shownMasks = maskList.slice(0, 7);
          const count = Math.max(1, shownMasks.length);
          const explodeT = easeOutCubic(Math.min(1, Math.max(0, (prog - 0.08) / 0.72)));

          const mOriginX = W * 0.44;
          const mOriginY = H * 0.74;
          const mScale = Math.min(220 / bounds.span, 7.2);
          const mProj = (lx: number, ly: number, z: number) => {
            const dx = lx - bounds.cx;
            const dy = -(ly - bounds.cy);
            return {
              sx: mOriginX + (dx - dy) * 0.866 * mScale,
              sy: mOriginY + (dx + dy) * 0.36 * mScale - z,
            };
          };

          const padM = Math.max(3, bounds.span * 0.14);
          const mx1 = bounds.minX - padM;
          const mx2 = bounds.maxX + padM;
          const my1 = bounds.minY - padM;
          const my2 = bounds.maxY + padM;

          // 1. Faint unified GDSII blueprint base pad underneath
          const b00 = mProj(mx1, my2, 0);
          const b10 = mProj(mx2, my2, 0);
          const b11 = mProj(mx2, my1, 0);
          const b01 = mProj(mx1, my1, 0);
          ctx.save();
          ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(b00.sx, b00.sy);
          ctx.lineTo(b10.sx, b10.sy);
          ctx.lineTo(b11.sx, b11.sy);
          ctx.lineTo(b01.sx, b01.sy);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();

          // 2. Vertical laser alignment guides tying all separated reticles together!
          const topZ = (count - 1) * (245 / Math.max(4, count)) * explodeT + 22;
          ctx.save();
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
          ctx.setLineDash([3, 3]);
          ctx.lineWidth = 0.9;
          for (const [cxM, cyM] of [
            [mx1, my1],
            [mx2, my1],
            [mx2, my2],
            [mx1, my2],
          ]) {
            const pBot = mProj(cxM, cyM, 0);
            const pTop = mProj(cxM, cyM, topZ);
            ctx.beginPath();
            ctx.moveTo(pBot.sx, pBot.sy);
            ctx.lineTo(pTop.sx, pTop.sy);
            ctx.stroke();
          }
          ctx.setLineDash([]);
          ctx.restore();

          // 3. Draw each individual Chrome-on-Quartz Reticle plate with the user's REAL layer boxes!
          const zStep = count > 1 ? Math.min(44, 242 / (count - 1)) : 0;
          const activeHighlightIdx = Math.floor((elapsed * 0.95) % count);

          for (let mi = 0; mi < shownMasks.length; mi++) {
            const rl = shownMasks[mi];
            const zPlate = 14 + mi * zStep * explodeT;
            const isHi = mi === activeHighlightIdx;

            const q00 = mProj(mx1, my2, zPlate);
            const q10 = mProj(mx2, my2, zPlate);
            const q11 = mProj(mx2, my1, zPlate);
            const q01 = mProj(mx1, my1, zPlate);

            // Translucent Fused-Silica Quartz Plate
            ctx.save();
            ctx.fillStyle = isHi ? 'rgba(186, 230, 253, 0.24)' : 'rgba(148, 163, 184, 0.13)';
            ctx.strokeStyle = isHi ? rl.def.color : 'rgba(148, 163, 184, 0.48)';
            ctx.lineWidth = isHi ? 1.8 : 1.0;
            ctx.beginPath();
            ctx.moveTo(q00.sx, q00.sy);
            ctx.lineTo(q10.sx, q10.sy);
            ctx.lineTo(q11.sx, q11.sy);
            ctx.lineTo(q01.sx, q01.sy);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // Corner alignment fiducials (+) on the quartz plate
            ctx.strokeStyle = isHi ? '#fde047' : 'rgba(226, 232, 240, 0.45)';
            ctx.lineWidth = 0.9;
            for (const cPt of [q00, q10, q11, q01]) {
              ctx.beginPath();
              ctx.moveTo(cPt.sx - 3, cPt.sy);
              ctx.lineTo(cPt.sx + 3, cPt.sy);
              ctx.moveTo(cPt.sx, cPt.sy - 2);
              ctx.lineTo(cPt.sx, cPt.sy + 2);
              ctx.stroke();
            }

            // Render user's ACTUAL boxes for this mask as dark opaque Chrome patterns (+ color edge tint!)
            const layerBoxes = boxes.filter((b) => b.layer === rl.id);
            for (const b of layerBoxes) {
              const pA = mProj(Math.min(b.x1, b.x2), Math.max(b.y1, b.y2), zPlate + 0.6);
              const pB = mProj(Math.max(b.x1, b.x2), Math.max(b.y1, b.y2), zPlate + 0.6);
              const pC = mProj(Math.max(b.x1, b.x2), Math.min(b.y1, b.y2), zPlate + 0.6);
              const pD = mProj(Math.min(b.x1, b.x2), Math.min(b.y1, b.y2), zPlate + 0.6);
              ctx.fillStyle = isHi ? 'rgba(15, 23, 42, 0.90)' : 'rgba(15, 23, 42, 0.72)';
              ctx.strokeStyle = rl.def.color;
              ctx.lineWidth = isHi ? 1.15 : 0.7;
              ctx.beginPath();
              ctx.moveTo(pA.sx, pA.sy);
              ctx.lineTo(pB.sx, pB.sy);
              ctx.lineTo(pC.sx, pC.sy);
              ctx.lineTo(pD.sx, pD.sy);
              ctx.closePath();
              ctx.fill();
              ctx.stroke();
            }

            // Right-hand leader line + crisp Reticle Label Tag (Mask #1 .. #N)
            const tagX = W - 210;
            const tagY = q10.sy;
            ctx.strokeStyle = isHi ? rl.def.color : 'rgba(148, 163, 184, 0.35)';
            ctx.lineWidth = isHi ? 1.3 : 0.8;
            ctx.beginPath();
            ctx.moveTo(q10.sx + 4, q10.sy);
            ctx.lineTo(tagX - 6, tagY);
            ctx.stroke();

            ctx.fillStyle = isHi ? 'rgba(15, 23, 42, 0.94)' : 'rgba(15, 23, 42, 0.72)';
            ctx.strokeStyle = isHi ? rl.def.color : 'rgba(71, 85, 105, 0.55)';
            ctx.lineWidth = isHi ? 1.3 : 0.8;
            ctx.beginPath();
            ctx.roundRect(tagX - 4, tagY - 10, 198, 20, 5);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = rl.def.color;
            ctx.beginPath();
            ctx.arc(tagX + 6, tagY, 3.2, 0, Math.PI * 2);
            ctx.fill();

            ctx.font = 'bold 9.5px ui-monospace, Menlo, monospace';
            ctx.fillStyle = isHi ? '#ffffff' : '#cbd5e1';
            const cleanLbl = rl.pdkLabel.replace(/\s*\([^)]*\)/g, '').slice(0, 13);
            const gdsStr = rl.gdsTag ? ` (${rl.gdsTag})` : '';
            ctx.fillText(`M#${mi + 1} ${cleanLbl}${gdsStr}`, tagX + 14, tagY + 3.5);
            ctx.restore();
          }

          if (maskList.length > shownMasks.length) {
            ctx.save();
            ctx.font = 'bold 9.5px ui-monospace, Menlo, monospace';
            ctx.fillStyle = '#94a3b8';
            ctx.fillText(
              lang === 'en'
                ? `+ ${maskList.length - shownMasks.length} more upper BEOL masks (shown in filmstrip below)`
                : `+ ${maskList.length - shownMasks.length} üst BEOL maskesi daha (alttaki şeritte)`,
              W - 355,
              H - 14
            );
            ctx.restore();
          }
        } else if (curStep.fx === 'optical_stepper') {
          // ==============================================================
          // FRONTEND INTRO B: 193nm DUV OPTICAL PROJECTION LITHOGRAPHY STEPPER!
          // ==============================================================
          const colX = 315;
          // Cycle smoothly across user's key real masks (Poly, Active, Metal 1, ...)
          const keyMasks = physicalLayers.filter(
            (r) => r.stageGroup === 'poly' || r.stageGroup === 'active' || r.role === 'metal'
          );
          const reticlePool = keyMasks.length > 0 ? keyMasks : physicalLayers;
          const activeReticle = reticlePool[Math.floor((elapsed * 0.55) % Math.max(1, reticlePool.length))];
          const reticleBoxes = activeReticle
            ? boxes.filter((b) => b.layer === activeReticle.id)
            : boxes.slice(0, 12);

          // 1. 193nm ArF Excimer UV Laser Source Housing (Top)
          ctx.save();
          ctx.fillStyle = '#1e1b4b';
          ctx.strokeStyle = '#a855f7';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.roundRect(colX - 58, 66, 116, 26, 7);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#e9d5ff';
          ctx.font = 'bold 10px ui-monospace, Menlo, monospace';
          ctx.textAlign = 'center';
          ctx.fillText('193 nm ArF LASER', colX, 82);
          ctx.textAlign = 'left';

          // Diverging UV cone: Laser -> Condenser Lens
          const uvTopGrad = ctx.createLinearGradient(colX, 92, colX, 124);
          uvTopGrad.addColorStop(0, 'rgba(216, 180, 254, 0.72)');
          uvTopGrad.addColorStop(1, 'rgba(168, 85, 247, 0.25)');
          ctx.fillStyle = uvTopGrad;
          ctx.beginPath();
          ctx.moveTo(colX - 18, 92);
          ctx.lineTo(colX + 18, 92);
          ctx.lineTo(colX + 86, 120);
          ctx.lineTo(colX - 86, 120);
          ctx.closePath();
          ctx.fill();

          // Animated UV wavefront pulses descending!
          for (let wv = 0; wv < 4; wv++) {
            const wt = (elapsed * 1.15 + wv * 0.25) % 1;
            const wy = 94 + wt * 24;
            const wh = 18 + wt * 64;
            ctx.strokeStyle = `rgba(233, 213, 255, ${(Math.sin(wt * Math.PI) * 0.75).toFixed(2)})`;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(colX - wh, wy);
            ctx.lineTo(colX + wh, wy);
            ctx.stroke();
          }

          // 2. Condenser Illumination Quartz Lens
          ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.ellipse(colX, 124, 92, 11, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          // Collimated UV Beam: Condenser -> 4x Reticle Mask
          ctx.fillStyle = 'rgba(168, 85, 247, 0.20)';
          ctx.fillRect(colX - 84, 134, 168, 42);

          // 3. 4x Chrome-on-Quartz Reticle Stage holding USER'S ACTUAL MASK PATTERN!
          const retW = 176;
          const retH = 22;
          const retY = 174;
          ctx.fillStyle = 'rgba(186, 230, 253, 0.26)';
          ctx.strokeStyle = '#7dd3fc';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(colX - retW * 0.5, retY, retW, retH, 3);
          ctx.fill();
          ctx.stroke();

          // Project actual chrome bars from the user's real mask onto the reticle cross-section!
          const xMinM = bounds.minX;
          const xSpanM = Math.max(4, bounds.maxX - bounds.minX);
          const chromeIntervals: Array<{ a: number; b: number }> = [];
          for (const b of reticleBoxes) {
            const x1 = colX - 78 + ((Math.min(b.x1, b.x2) - xMinM) / xSpanM) * 156;
            const x2 = colX - 78 + ((Math.max(b.x1, b.x2) - xMinM) / xSpanM) * 156;
            if (x2 - x1 > 1.5) chromeIntervals.push({ a: x1, b: x2 });
          }
          // Draw opaque dark Chrome pattern right on the underside of the quartz reticle
          ctx.fillStyle = '#0f172a';
          ctx.strokeStyle = activeReticle?.def.color ?? '#f43f5e';
          ctx.lineWidth = 0.8;
          for (const iv of chromeIntervals) {
            ctx.fillRect(iv.a, retY + retH - 6, Math.max(3, iv.b - iv.a), 6);
            ctx.strokeRect(iv.a, retY + retH - 6, Math.max(3, iv.b - iv.a), 6);
          }

          // Patterned UV rays passing ONLY through clear quartz gaps -> into 4x Reduction Objective Lens!
          const rayCount = 14;
          for (let ri = 0; ri < rayCount; ri++) {
            const rxTop = colX - 74 + (ri / (rayCount - 1)) * 148;
            const blocked = chromeIntervals.some((iv) => rxTop >= iv.a + 1 && rxTop <= iv.b - 1);
            if (blocked) continue;
            const rxMid = colX + (rxTop - colX) * 0.88;
            const rxWafer = colX + (rxTop - colX) * 0.24; // 4:1 optical reduction!
            ctx.strokeStyle = 'rgba(217, 70, 239, 0.58)';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(rxTop, retY + retH);
            ctx.lineTo(rxMid, 240);
            ctx.lineTo(rxWafer, 344);
            ctx.stroke();
          }

          // 4. Multi-Element 4x Reduction Projection Objective Lens Barrel (NA 0.85)
          const lensY = 232;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
          ctx.strokeStyle = '#64748b';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.roundRect(colX - 96, lensY, 192, 54, 10);
          ctx.fill();
          ctx.stroke();
          // Two inner high-NA fused-silica lens elements
          for (const ly of [lensY + 15, lensY + 39]) {
            ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.ellipse(colX, ly, 82, 8.5, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          // Focused 4:1 Reduction Cone below lens barrel
          const coneGrad = ctx.createLinearGradient(colX, lensY + 54, colX, 346);
          coneGrad.addColorStop(0, 'rgba(217, 70, 239, 0.34)');
          coneGrad.addColorStop(1, 'rgba(244, 114, 182, 0.72)');
          ctx.fillStyle = coneGrad;
          ctx.beginPath();
          ctx.moveTo(colX - 66, lensY + 54);
          ctx.lineTo(colX + 66, lensY + 54);
          ctx.lineTo(colX + 20, 346);
          ctx.lineTo(colX - 20, 346);
          ctx.closePath();
          ctx.fill();

          // 5. Precision X-Y Stepper Chuck + Photoresist-Coated 300mm Silicon Wafer!
          const stepShiftX = Math.sin(elapsed * 1.1) * 18;
          const waferY = 352;
          // Metal Stepper Stage Chuck
          ctx.fillStyle = '#0f172a';
          ctx.strokeStyle = '#475569';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.roundRect(colX - 154 + stepShiftX, waferY + 10, 308, 20, 5);
          ctx.fill();
          ctx.stroke();

          // Tilted Circular Silicon Wafer Disc + Purple Photoresist Coating
          ctx.fillStyle = '#1e293b';
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.ellipse(colX + stepShiftX, waferY, 134, 24, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = 'rgba(168, 85, 247, 0.30)';
          ctx.beginPath();
          ctx.ellipse(colX + stepShiftX, waferY - 2, 128, 20, 0, 0, Math.PI * 2);
          ctx.fill();

          // Glowing 4:1 reduced Die Exposure Spot directly under optical axis!
          ctx.fillStyle = 'rgba(244, 114, 182, 0.85)';
          ctx.shadowColor = '#f472b6';
          ctx.shadowBlur = 16;
          ctx.fillRect(colX - 20, waferY - 7, 40, 10);
          ctx.shadowBlur = 0;
          ctx.strokeStyle = '#fde047';
          ctx.lineWidth = 1.3;
          ctx.strokeRect(colX - 20, waferY - 7, 40, 10);

          // 6. Clean Right-Side Technical Engineering Callouts!
          const callouts: Array<{ y: number; fromX: number; title: string; sub: string; col: string }> = [
            {
              y: 79,
              fromX: colX + 62,
              title: lang === 'en' ? '1. DUV Excimer Laser' : '1. DUV Eksimer Lazer',
              sub: 'λ = 193 nm ArF',
              col: '#c084fc',
            },
            {
              y: 124,
              fromX: colX + 95,
              title: lang === 'en' ? '2. Condenser Optics' : '2. Yoğunlaştırıcı Mercek',
              sub: lang === 'en' ? 'Uniform UV illumination' : 'Homojen UV aydınlatma',
              col: '#38bdf8',
            },
            {
              y: 185,
              fromX: colX + 92,
              title: lang === 'en' ? '3. 4× Photomask Reticle' : '3. 4× Fotomaske (Reticle)',
              sub: activeReticle
                ? `${activeReticle.pdkLabel.replace(/\s*\([^)]*\)/g, '').slice(0, 18)}`
                : cellName,
              col: activeReticle?.def.color ?? '#f43f5e',
            },
            {
              y: 259,
              fromX: colX + 100,
              title: lang === 'en' ? '4. 4× Reduction Lens' : '4. 4× Küçültme Merceği',
              sub: lang === 'en' ? 'High-NA 0.85 Projection' : 'Yüksek-NA 0.85 Projeksiyon',
              col: '#38bdf8',
            },
            {
              y: 352,
              fromX: colX + 148,
              title: lang === 'en' ? '5. Photoresist + Wafer' : '5. Fotorezist + Silisyum Wafer',
              sub: lang === 'en' ? 'Step & Repeat X-Y Stage' : 'Adım-Adım (Stepper) Tabla',
              col: '#fbbf24',
            },
          ];

          for (const co of callouts) {
            const boxX = 508;
            ctx.strokeStyle = `${co.col}88`;
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.moveTo(co.fromX, co.y);
            ctx.lineTo(boxX - 6, co.y);
            ctx.stroke();

            ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
            ctx.strokeStyle = `${co.col}77`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(boxX, co.y - 17, 294, 34, 7);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = co.col;
            ctx.font = 'bold 10.5px sans-serif';
            ctx.fillText(co.title, boxX + 10, co.y - 2);
            ctx.fillStyle = '#cbd5e1';
            ctx.font = '10px ui-monospace, Menlo, monospace';
            ctx.fillText(co.sub, boxX + 10, co.y + 12);
          }
          ctx.restore();
        } else if (curStep.fx === 'dicing') {
          // ==============================================================
          // BACKEND STEP A: 300mm CIRCULAR SILICON WAFER + DIAMOND SAW DICING!
          // ==============================================================
          const wCx = W * 0.5;
          const wCy = H * 0.54;
          const rxW = 248;
          const ryW = 136;

          // Subtle shadow & wafer thickness rim (tilted elliptical 300mm wafer!)
          ctx.save();
          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.ellipse(wCx, wCy + 10, rxW, ryW, 0, 0, Math.PI * 2);
          ctx.fill();

          const waferGrad = ctx.createRadialGradient(wCx - 60, wCy - 40, 20, wCx, wCy, rxW);
          waferGrad.addColorStop(0, '#334155');
          waferGrad.addColorStop(0.55, '#1e293b');
          waferGrad.addColorStop(1, '#0f172a');
          ctx.fillStyle = waferGrad;
          ctx.strokeStyle = '#64748b';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(wCx, wCy, rxW, ryW, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          // Clip to wafer top surface and tile hundreds of identical circuit dies across the circular wafer!
          ctx.save();
          ctx.beginPath();
          ctx.ellipse(wCx, wCy, rxW - 4, ryW - 3, 0, 0, Math.PI * 2);
          ctx.clip();

          const dieStep = 38;
          for (let gx = -5; gx <= 5; gx++) {
            for (let gy = -5; gy <= 5; gy++) {
              const isCenter = gx === 0 && gy === 0;
              const isoX = wCx + (gx - gy) * dieStep * 0.88;
              const isoY = wCy + (gx + gy) * dieStep * 0.46;
              const lift = isCenter ? easeOutCubic(Math.max(0, (prog - 0.58) / 0.42)) * 22 : 0;
              const hw = dieStep * 0.42;
              const hh = dieStep * 0.22;
              const cyD = isoY - lift;

              // Draw miniature die diamond
              ctx.fillStyle = isCenter ? '#0e7490' : '#164e63';
              ctx.strokeStyle = isCenter ? '#fbbf24' : 'rgba(56, 189, 248, 0.35)';
              ctx.lineWidth = isCenter ? 2.2 : 0.9;
              ctx.beginPath();
              ctx.moveTo(isoX, cyD - hh);
              ctx.lineTo(isoX + hw, cyD);
              ctx.lineTo(isoX, cyD + hh);
              ctx.lineTo(isoX - hw, cyD);
              ctx.closePath();
              ctx.fill();
              ctx.stroke();

              // Miniature metal/poly circuit pattern shimmer inside each die
              ctx.fillStyle = isCenter ? 'rgba(250, 204, 21, 0.72)' : 'rgba(56, 189, 248, 0.28)';
              ctx.fillRect(isoX - hw * 0.36, cyD - 2, hw * 0.72, 2.2);
              ctx.fillStyle = isCenter ? 'rgba(244, 63, 94, 0.85)' : 'rgba(244, 63, 94, 0.32)';
              ctx.fillRect(isoX - 2, cyD - hh * 0.45, 4, hh * 0.9);
            }
          }

          // Animated Diamond Saw Laser/Blade slicing along X & Y scribe streets!
          const cutXFrac = Math.min(1, prog / 0.45);
          const cutYFrac = Math.max(0, Math.min(1, (prog - 0.32) / 0.45));
          ctx.strokeStyle = '#38bdf8';
          ctx.shadowColor = '#38bdf8';
          ctx.shadowBlur = 10;
          ctx.lineWidth = 1.6;
          for (let k = -3; k <= 3; k++) {
            // Scribe lines along axis A
            const pA0x = wCx + (k - 0.5 - 5) * dieStep * 0.88;
            const pA0y = wCy + (k - 0.5 + 5) * dieStep * 0.46;
            const pA1x = wCx + (k - 0.5 + 5) * dieStep * 0.88;
            const pA1y = wCy + (k - 0.5 - 5) * dieStep * 0.46;
            ctx.globalAlpha = 0.68;
            ctx.beginPath();
            ctx.moveTo(pA0x, pA0y);
            ctx.lineTo(pA0x + (pA1x - pA0x) * cutXFrac, pA0y + (pA1y - pA0y) * cutXFrac);
            ctx.stroke();

            // Scribe lines along axis B
            if (cutYFrac > 0.01) {
              const pB0x = wCx + (-5 - (k - 0.5)) * dieStep * 0.88;
              const pB0y = wCy + (-5 + (k - 0.5)) * dieStep * 0.46;
              const pB1x = wCx + (5 - (k - 0.5)) * dieStep * 0.88;
              const pB1y = wCy + (5 + (k - 0.5)) * dieStep * 0.46;
              ctx.beginPath();
              ctx.moveTo(pB0x, pB0y);
              ctx.lineTo(pB0x + (pB1x - pB0x) * cutYFrac, pB0y + (pB1y - pB0y) * cutYFrac);
              ctx.stroke();
            }
          }
          ctx.restore();

          // Callout tag on the singulated center die lifting free!
          if (prog > 0.55) {
            const liftAmt = easeOutCubic((prog - 0.55) / 0.45) * 22;
            ctx.fillStyle = 'rgba(2, 12, 27, 0.92)';
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.roundRect(wCx - 74, wCy - liftAmt - 48, 148, 22, 6);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#fde68a';
            ctx.font = 'bold 10.5px monospace';
            ctx.textAlign = 'center';
            ctx.fillText(
              lang === 'en' ? `★ YOUR DIE (${cellName})` : `★ SİZİN ÇİP (${cellName})`,
              wCx,
              wCy - liftAmt - 33
            );
            ctx.textAlign = 'left';
          }
          ctx.restore();
        } else if (curStep.fx === 'wirebond' || curStep.fx === 'packaging') {
          // ==============================================================
          // BACKEND STEPS B & C: COPPER LEADFRAME + 25µm GOLD WIREBONDS + BLACK EPOXY MOLDING!
          // ==============================================================
          const isPkg = curStep.fx === 'packaging';
          const pkgScale = 8.4;
          const pOriginX = W * 0.5;
          const pOriginY = H * 0.58;
          const pProj = (x: number, y: number, z: number) => ({
            sx: pOriginX + (x - y) * 0.866 * pkgScale,
            sy: pOriginY + (x + y) * 0.45 * pkgScale - z * 0.95,
          });
          const drawPkgPrism = (
            x1: number, y1: number, x2: number, y2: number, z0: number, z1: number,
            topCol: string, leftCol: string, rightCol: string, alpha = 1
          ) => {
            // In pProj(x, y, z): sx ~ (x - y), sy ~ (x + y), so:
            //   Back = (x1, y1), Right = (x2, y1), Front = (x2, y2), Left = (x1, y2)
            //   Visible side walls are Front-Left (Left -> Front, y = y2) and Front-Right (Front -> Right, x = x2)!
            const pBackT = pProj(x1, y1, z1);
            const pRightT = pProj(x2, y1, z1);
            const pFrontT = pProj(x2, y2, z1);
            const pLeftT = pProj(x1, y2, z1);

            const pRightB = pProj(x2, y1, z0);
            const pFrontB = pProj(x2, y2, z0);
            const pLeftB = pProj(x1, y2, z0);

            ctx.save();
            ctx.globalAlpha = alpha;
            // Visible Front-Left face (y = y2)
            ctx.fillStyle = leftCol;
            ctx.beginPath();
            ctx.moveTo(pLeftT.sx, pLeftT.sy);
            ctx.lineTo(pFrontT.sx, pFrontT.sy);
            ctx.lineTo(pFrontB.sx, pFrontB.sy);
            ctx.lineTo(pLeftB.sx, pLeftB.sy);
            ctx.closePath();
            ctx.fill();

            // Visible Front-Right face (x = x2)
            ctx.fillStyle = rightCol;
            ctx.beginPath();
            ctx.moveTo(pFrontT.sx, pFrontT.sy);
            ctx.lineTo(pRightT.sx, pRightT.sy);
            ctx.lineTo(pRightB.sx, pRightB.sy);
            ctx.lineTo(pFrontB.sx, pFrontB.sy);
            ctx.closePath();
            ctx.fill();

            // Top face
            ctx.fillStyle = topCol;
            ctx.beginPath();
            ctx.moveTo(pBackT.sx, pBackT.sy);
            ctx.lineTo(pRightT.sx, pRightT.sy);
            ctx.lineTo(pFrontT.sx, pFrontT.sy);
            ctx.lineTo(pLeftT.sx, pLeftT.sy);
            ctx.closePath();
            ctx.fill();

            ctx.strokeStyle = 'rgba(255,255,255,0.16)';
            ctx.lineWidth = 0.7;
            ctx.stroke();
            ctx.restore();
          };

          // 1. Silver QFN/IC Leadframe Perimeter Pins (Painter's Order: Back sides first, then Front sides!)
          const pinCoords: Array<{ px: number; py: number; dx: number; dy: number }> = [];
          const pinPositions = [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5].map((i) => i * 4.2);
          // Back-Right (-Y) and Back-Left (-X) pins (behind die & mold)
          for (const pos of pinPositions) {
            drawPkgPrism(pos - 1.1, -18.2, pos + 1.1, -13.2, 0, 5, '#e2e8f0', '#94a3b8', '#64748b');
            drawPkgPrism(-18.2, pos - 1.1, -13.2, pos + 1.1, 0, 5, '#e2e8f0', '#94a3b8', '#64748b');
            pinCoords.push(
              { px: pos, py: -14.2, dx: pos * 0.58, dy: -7.6 },
              { px: -14.2, py: pos, dx: -7.6, dy: pos * 0.58 }
            );
          }

          // 2. Gleaming Copper Die-Attach Paddle in Center
          drawPkgPrism(-10.5, -10.5, 10.5, 10.5, 0, 4, '#d97706', '#b45309', '#78350f');

          // 3. Front-Left (+Y) and Front-Right (+X) leadframe pins (in front of paddle, underneath mold)
          for (const pos of pinPositions) {
            drawPkgPrism(pos - 1.1, 13.2, pos + 1.1, 18.2, 0, 5, '#e2e8f0', '#94a3b8', '#64748b');
            drawPkgPrism(13.2, pos - 1.1, 18.2, pos + 1.1, 0, 5, '#e2e8f0', '#94a3b8', '#64748b');
            pinCoords.push(
              { px: pos, py: 14.2, dx: pos * 0.58, dy: 7.6 },
              { px: 14.2, py: pos, dx: 7.6, dy: pos * 0.58 }
            );
          }

          // 3. Singulated Silicon Die Sitting on Copper Paddle (drops cleanly into place on wirebond start!)
          const dieDrop = isPkg ? 0 : (1 - easeOutCubic(Math.min(1, prog * 3.2))) * 48;
          drawPkgPrism(-8.4, -8.4, 8.4, 8.4, 4 + dieDrop, 11 + dieDrop, '#0e7490', '#155e75', '#083344');

          // Miniature glowing silicon circuit artwork inside the die
          const dCenter = pProj(0, 0, 11.4 + dieDrop);
          ctx.save();
          ctx.fillStyle = 'rgba(56, 189, 248, 0.65)';
          ctx.fillRect(dCenter.sx - 28, dCenter.sy - 8, 56, 4);
          ctx.fillRect(dCenter.sx - 28, dCenter.sy + 5, 56, 4);
          ctx.fillStyle = 'rgba(244, 63, 94, 0.85)';
          ctx.fillRect(dCenter.sx - 3, dCenter.sy - 14, 6, 28);
          ctx.restore();

          // 4. Stitched 25 µm Gold Parabolic Wirebond Arcs (animated sequentially in wirebond step!)
          const wireReveal = isPkg ? 1 : Math.max(0, (prog - 0.22) / 0.72);
          const totalWires = pinCoords.length;
          const drawnCount = Math.floor(wireReveal * totalWires);
          ctx.save();
          for (let wi = 0; wi < totalWires; wi++) {
            if (wi > drawnCount) break;
            const localT = wi < drawnCount ? 1 : Math.min(1, wireReveal * totalWires - drawnCount);
            const pc = pinCoords[wi];
            const p0 = pProj(pc.dx, pc.dy, 11.2 + dieDrop);
            const p1 = pProj(pc.px, pc.py, 5.2);
            const ctrl = pProj((pc.dx + pc.px) * 0.5, (pc.dy + pc.py) * 0.5, 29);

            // Pad gold ball on die
            ctx.fillStyle = '#fde047';
            ctx.beginPath();
            ctx.arc(p0.sx, p0.sy, 2.1, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 1.65;
            ctx.beginPath();
            ctx.moveTo(p0.sx, p0.sy);
            const segs = 10;
            for (let s = 1; s <= segs; s++) {
              const u = (s / segs) * localT;
              const bx = (1 - u) * (1 - u) * p0.sx + 2 * (1 - u) * u * ctrl.sx + u * u * p1.sx;
              const by = (1 - u) * (1 - u) * p0.sy + 2 * (1 - u) * u * ctrl.sy + u * u * p1.sy;
              ctx.lineTo(bx, by);
            }
            ctx.stroke();

            // Thermosonic spark flash at active bonding needle tip!
            if (wi === drawnCount && !isPkg && localT < 0.98) {
              const u = localT;
              const sx = (1 - u) * (1 - u) * p0.sx + 2 * (1 - u) * u * ctrl.sx + u * u * p1.sx;
              const sy = (1 - u) * (1 - u) * p0.sy + 2 * (1 - u) * u * ctrl.sy + u * u * p1.sy;
              ctx.fillStyle = '#ffffff';
              ctx.shadowColor = '#fde047';
              ctx.shadowBlur = 14;
              ctx.beginPath();
              ctx.arc(sx, sy, 4.2, 0, Math.PI * 2);
              ctx.fill();
              ctx.shadowBlur = 0;
            }
          }
          ctx.restore();

          // 5. Final Step: Black Epoxy Molding Resin Encapsulation + Flush Front QFN Leads + Laser Marking Sweep!
          if (isPkg) {
            const moldGrow = easeOutCubic(Math.min(1, prog / 0.56));
            const moldAlpha = 0.28 + 0.70 * moldGrow;
            drawPkgPrism(
              -17.6, -17.6, 17.6, 17.6,
              1.5, 3 + 29 * moldGrow,
              '#181c24', '#0f131a', '#090c11',
              moldAlpha
            );
            // Flush exposed QFN silver terminals seated cleanly along BOTH visible front-bottom rims (y=+17.6 & x=+17.6)!
            for (const pos of pinPositions) {
              drawPkgPrism(pos - 1.1, 17.5, pos + 1.1, 18.2, 0, 4.4, '#cbd5e1', '#e2e8f0', '#94a3b8', 0.96);
              drawPkgPrism(17.5, pos - 1.1, 18.2, pos + 1.1, 0, 4.4, '#cbd5e1', '#94a3b8', '#cbd5e1', 0.96);
            }

            // Pin-1 circular dimple + Laser-Etched "EEENHUB" & Cell Name across top lid!
            if (prog > 0.52) {
              const laserFrac = easeOutCubic(Math.min(1, (prog - 0.52) / 0.42));
              const topCenter = pProj(0, 0, 32.5);
              const pin1Pt = pProj(-12.5, -12.5, 32.5);

              // Pin-1 laser dot
              ctx.save();
              ctx.fillStyle = '#334155';
              ctx.strokeStyle = '#64748b';
              ctx.lineWidth = 1.2;
              ctx.beginPath();
              ctx.ellipse(pin1Pt.sx, pin1Pt.sy, 6.5, 3.8, 0, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();

              // Isometric laser-engraved typography
              ctx.translate(topCenter.sx, topCenter.sy);
              ctx.rotate(-0.46);
              ctx.scale(1.0, 0.58);
              ctx.globalAlpha = laserFrac;
              ctx.textAlign = 'center';
              ctx.fillStyle = '#e2e8f0';
              ctx.font = 'bold 26px monospace';
              ctx.fillText('EEENHUB', 0, -6);
              ctx.fillStyle = '#94a3b8';
              ctx.font = 'bold 14px monospace';
              ctx.fillText(cellName.slice(0, 14).toUpperCase(), 0, 18);
              ctx.restore();

              // Glowing cyan/emerald marking laser beam while engraving!
              if (laserFrac < 0.98) {
                const lx = topCenter.sx - 68 + laserFrac * 136;
                const ly = topCenter.sy + Math.sin(elapsed * 42) * 14;
                ctx.save();
                ctx.strokeStyle = '#34d399';
                ctx.shadowColor = '#34d399';
                ctx.shadowBlur = 16;
                ctx.lineWidth = 2.4;
                ctx.beginPath();
                ctx.moveTo(W * 0.5, 10);
                ctx.lineTo(lx, ly);
                ctx.stroke();
                ctx.fillStyle = '#ffffff';
                ctx.beginPath();
                ctx.arc(lx, ly, 4, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
              }
            }
          }
        }

        if (!isSpecialStage) {
          // 1A. Bare Single-Crystal Silicon Wafer Slab Foundation
          const padW = Math.max(4, bounds.span * 0.16);
          const wMinX = bounds.minX - padW;
          const wMaxX = bounds.maxX + padW;
          const wMinY = bounds.minY - padW;
          const wMaxY = bounds.maxY + padW;
          const waferRise = curStep.id === 'wafer' ? easeOutCubic(Math.min(1, prog * 1.4)) : 1;
          drawIsoPrism(
            wMinX, wMinY, wMaxX, wMaxY,
            -20 * waferRise, 0,
            '#1e293b', '#0f172a', '#090e1a',
            0.96
          );

          // Subtle silicon crystal lattice grid on wafer top
          ctx.save();
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.10)';
          ctx.lineWidth = 0.8;
          const stepG = Math.max(4, Math.round(bounds.span / 8));
          for (let gx = Math.ceil(wMinX / stepG) * stepG; gx <= wMaxX; gx += stepG) {
            const a = proj(gx, wMinY, 0.2);
            const b = proj(gx, wMaxY, 0.2);
            ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
          }
          for (let gy = Math.ceil(wMinY / stepG) * stepG; gy <= wMaxY; gy += stepG) {
            const a = proj(wMinX, gy, 0.2);
            const b = proj(wMaxX, gy, 0.2);
            ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
          }
          ctx.restore();

          // 1B. Draw Every CMOS Layer Fabricated Up To `curIdx` (100% dynamic PDK stack order & auto-scaled elevation!)
          const activeLayerSet = new Set(curStep.layersAdded);
          for (const rl of physicalLayers) {
            const layer = rl.id;
            const intro = layerIntroStep.get(layer);
            if (intro === undefined || intro > curIdx) continue;
            const style = stackGeometry.isoMap.get(layer);
            if (!style) continue;

            const isCurrentLayer = activeLayerSet.has(layer);
            const growFrac = isCurrentLayer ? easeOutCubic(Math.min(1, Math.max(0.02, (prog - 0.08) / 0.72))) : 1;

            const layerBoxes = boxes
              .filter((b) => b.layer === layer)
              .sort((a, b) => (a.x1 + a.x2 - (a.y1 + a.y2)) - (b.x1 + b.x2 - (b.y1 + b.y2)));

            for (const b of layerBoxes) {
              const x1 = Math.min(b.x1, b.x2), x2 = Math.max(b.x1, b.x2);
              const y1 = Math.min(b.y1, b.y2), y2 = Math.max(b.y1, b.y2);
              const zTop = style.zBase + style.zHeight * growFrac;
              drawIsoPrism(
                x1, y1, x2, y2,
                style.zBase, zTop,
                style.top, style.left, style.right,
                isCurrentLayer ? 0.55 + 0.45 * growFrac : 0.94
              );
            }
          }

          // 1C. Dramatic Live Cleanroom Process FX Overlay!
          if (curStep.fx === 'uv_litho') {
            const sweepT = (prog * 1.15) % 1;
            const sweepX = wMinX + sweepT * (wMaxX - wMinX);
            const zUv = curStep.layersAdded.reduce((mx, lid) => {
              const st = stackGeometry.isoMap.get(lid);
              return st ? Math.max(mx, st.zBase + st.zHeight + 4) : mx;
            }, 18);
            const a = proj(sweepX, wMinY, zUv);
            const b = proj(sweepX, wMaxY, zUv);
            ctx.save();
            const uvGrad = ctx.createLinearGradient(0, 10, 0, Math.max(a.sy, b.sy));
            uvGrad.addColorStop(0, 'rgba(192, 132, 252, 0.0)');
            uvGrad.addColorStop(0.55, 'rgba(168, 85, 247, 0.28)');
            uvGrad.addColorStop(1, 'rgba(244, 114, 182, 0.75)');
            ctx.fillStyle = uvGrad;
            ctx.beginPath();
            ctx.moveTo(a.sx, 10);
            ctx.lineTo(b.sx, 10);
            ctx.lineTo(b.sx, b.sy);
            ctx.lineTo(a.sx, a.sy);
            ctx.closePath();
            ctx.fill();

            ctx.strokeStyle = '#f5d0fe';
            ctx.lineWidth = 2.5;
            ctx.shadowColor = '#e879f9';
            ctx.shadowBlur = 14;
            ctx.beginPath();
            ctx.moveTo(a.sx, a.sy);
            ctx.lineTo(b.sx, b.sy);
            ctx.stroke();
            ctx.restore();
          } else if (curStep.fx === 'implant') {
            ctx.save();
            const ionCol = curStep.id === 'wells' || curStep.id === 'deep_well' ? '#34d399' : '#fbbf24';
            ctx.strokeStyle = ionCol;
            ctx.lineWidth = 1.8;
            for (let i = 0; i < 36; i++) {
              const fx = ((i * 73) % 97) / 97;
              const fy = ((i * 41) % 89) / 89;
              const lx = wMinX + fx * (wMaxX - wMinX);
              const ly = wMinY + fy * (wMaxY - wMinY);
              const drop = (elapsed * 2.2 + i * 0.19) % 1;
              const zTop = 165 * (1 - drop);
              const pTop = proj(lx, ly, zTop + 26);
              const pBot = proj(lx, ly, Math.max(4, zTop));
              ctx.globalAlpha = Math.sin(drop * Math.PI) * 0.85;
              ctx.beginPath();
              ctx.moveTo(pTop.sx, pTop.sy);
              ctx.lineTo(pBot.sx, pBot.sy);
              ctx.stroke();
            }
            ctx.restore();
          } else if (curStep.fx === 'metal_cmp') {
            const zPol = curStep.layersAdded.reduce((mx, lid) => {
              const st = stackGeometry.isoMap.get(lid);
              return st ? Math.max(mx, st.zBase + st.zHeight + 2) : mx;
            }, 42);
            const zBaseFill = Math.max(8, zPol - 7);

            // Subtle Floating Dummy Metal CMP Density Fill Tiles around open wafer perimeter!
            // Visually illustrates why foundries enforce 20%-70% local metal density so CMP stays flat.
            const tilePitch = Math.max(3.5, bounds.span * 0.11);
            const tileW = tilePitch * 0.52;
            const fillFade = easeOutCubic(Math.min(1, prog * 1.35)) * 0.42;
            if (fillFade > 0.04) {
              for (let gx = wMinX + 0.8; gx <= wMaxX - tileW - 0.8; gx += tilePitch) {
                for (let gy = wMinY + 0.8; gy <= wMaxY - tileW - 0.8; gy += tilePitch) {
                  // Only place dummy metal tiles in the empty open margin outside active circuit geometry!
                  const inCore =
                    gx + tileW > bounds.minX - 1.2 &&
                    gx < bounds.maxX + 1.2 &&
                    gy + tileW > bounds.minY - 1.2 &&
                    gy < bounds.maxY + 1.2;
                  if (inCore) continue;
                  drawIsoPrism(
                    gx, gy, gx + tileW, gy + tileW,
                    zBaseFill, zBaseFill + 2.4,
                    curStep.accent, '#334155', '#1e293b',
                    fillFade
                  );
                }
              }
            }

            const sweep = (prog * 1.1) % 1;
            const sx = wMinX + sweep * (wMaxX - wMinX);
            const pA = proj(sx, wMinY, zPol);
            const pB = proj(sx, wMaxY, zPol);
            ctx.save();
            ctx.strokeStyle = 'rgba(224, 242, 254, 0.92)';
            ctx.lineWidth = 4;
            ctx.shadowColor = curStep.accent;
            ctx.shadowBlur = 18;
            ctx.beginPath();
            ctx.moveTo(pA.sx, pA.sy);
            ctx.lineTo(pB.sx, pB.sy);
            ctx.stroke();
            ctx.restore();
          } else if (curStep.fx === 'passivation') {
            const sealAlpha = 0.14 + 0.08 * Math.sin(elapsed * 3.5);
            const zMax = Math.min(162, stackGeometry.maxIsoTopZ + 7);
            drawIsoPrism(
              wMinX + 1, wMinY + 1, wMaxX - 1, wMaxY - 1,
              zMax - 4, zMax,
              `rgba(52, 211, 153, ${sealAlpha.toFixed(3)})`,
              'rgba(16, 185, 129, 0.16)',
              'rgba(6, 182, 212, 0.14)',
              1
            );
          }
        }

        // Top-Left Cleanroom Process Telemetry Stamp on Canvas (auto-sized width so long titles never clip!)
        ctx.save();
        const tagLine = `STEP ${curStep.stepNum}/${steps.length} · ${lang === 'en' ? curStep.processTagEn : curStep.processTagTr}`;
        const titleLine = lang === 'en' ? curStep.titleEn : curStep.titleTr;
        ctx.font = 'bold 10px monospace';
        const tagW = ctx.measureText(tagLine).width;
        ctx.font = 'bold 12px sans-serif';
        const titleW = ctx.measureText(titleLine).width;
        const badgeW = Math.min(W - 148, Math.max(260, Math.max(tagW, titleW) + 26));
        ctx.fillStyle = 'rgba(2, 10, 24, 0.84)';
        ctx.strokeStyle = `${curStep.accent}88`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(14, 14, badgeW, 44, 10);
        ctx.fill();
        ctx.stroke();
        ctx.font = 'bold 10px monospace';
        ctx.fillStyle = curStep.accent;
        ctx.fillText(tagLine, 24, 31);
        ctx.font = 'bold 12px sans-serif';
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(titleLine, 24, 49);

        // Furnace / Chamber Temperature Pill Top-Right
        ctx.fillStyle = 'rgba(2, 10, 24, 0.84)';
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
        ctx.beginPath();
        ctx.roundRect(W - 116, 14, 102, 26, 8);
        ctx.fill();
        ctx.stroke();
        ctx.font = 'bold 11px monospace';
        ctx.fillStyle = '#fbbf24';
        ctx.textAlign = 'center';
        ctx.fillText(`🔥 ${curStep.tempLabel}`, W - 65, 31);
        ctx.restore();
      }

      // ================================================================
      // 2. RENDER SYNCHRONIZED LIVE SIDE CROSS-SECTION STRIP
      // ================================================================
      const XW = 820;
      const XH = 132;
      if (xsecCanvas.width !== XW || xsecCanvas.height !== XH) {
        xsecCanvas.width = XW;
        xsecCanvas.height = XH;
      }
      const xctx = xsecCanvas.getContext('2d');
      if (xctx) {
        xctx.fillStyle = '#050b16';
        xctx.fillRect(0, 0, XW, XH);

        if (curStep.fx === 'mask_set') {
          // Synchronized Bottom Strip: Complete Top-Down Chrome-on-Quartz Reticle Filmstrip for ALL PDK Masks!
          const list = physicalLayers.slice(0, 10);
          const cnt = Math.max(1, list.length);
          const cardGap = 8;
          const cardW = Math.min(92, Math.floor((XW - 28 - cardGap * (cnt - 1)) / cnt));
          const cardH = 88;
          const startX = Math.max(14, (XW - (cardW * cnt + cardGap * (cnt - 1))) * 0.5);
          const spanX = Math.max(4, bounds.maxX - bounds.minX);
          const spanY = Math.max(4, bounds.maxY - bounds.minY);
          const hiIdx = Math.floor((elapsed * 0.95) % Math.max(1, Math.min(7, list.length)));

          for (let i = 0; i < list.length; i++) {
            const rl = list[i];
            const cxCard = startX + i * (cardW + cardGap);
            const cyCard = 12;
            const isHi = i === hiIdx;

            xctx.fillStyle = isHi ? 'rgba(56, 189, 248, 0.18)' : 'rgba(15, 23, 42, 0.92)';
            xctx.strokeStyle = isHi ? rl.def.color : 'rgba(71, 85, 105, 0.65)';
            xctx.lineWidth = isHi ? 1.5 : 0.9;
            xctx.beginPath();
            xctx.roundRect(cxCard, cyCard, cardW, cardH, 6);
            xctx.fill();
            xctx.stroke();

            // Miniature quartz window + real drawn chrome shapes for this layer!
            const padIn = 7;
            const winW = cardW - padIn * 2;
            const winH = 54;
            xctx.fillStyle = 'rgba(186, 230, 253, 0.12)';
            xctx.fillRect(cxCard + padIn, cyCard + 6, winW, winH);
            const lBoxes = boxes.filter((b) => b.layer === rl.id);
            xctx.fillStyle = rl.def.color;
            for (const b of lBoxes) {
              const bx1 = cxCard + padIn + ((Math.min(b.x1, b.x2) - bounds.minX) / spanX) * winW;
              const bx2 = cxCard + padIn + ((Math.max(b.x1, b.x2) - bounds.minX) / spanX) * winW;
              const by1 = cyCard + 6 + (1 - (Math.max(b.y1, b.y2) - bounds.minY) / spanY) * winH;
              const by2 = cyCard + 6 + (1 - (Math.min(b.y1, b.y2) - bounds.minY) / spanY) * winH;
              xctx.fillRect(bx1, by1, Math.max(1.8, bx2 - bx1), Math.max(1.8, by2 - by1));
            }

            xctx.font = 'bold 8.5px ui-monospace, Menlo, monospace';
            xctx.fillStyle = isHi ? '#ffffff' : '#cbd5e1';
            xctx.textAlign = 'center';
            const shortNm = rl.pdkLabel
              .replace(/\.drawing/gi, '')
              .replace(/\s*\([^)]*\)/g, '')
              .replace(/Contact Cut/i, 'Contact')
              .trim()
              .slice(0, 9);
            xctx.fillText(`#${i + 1} ${shortNm}`, cxCard + cardW * 0.5, cyCard + 72);
            if (rl.gdsTag) {
              xctx.font = '7.5px ui-monospace, Menlo, monospace';
              xctx.fillStyle = '#94a3b8';
              xctx.fillText(rl.gdsTag, cxCard + cardW * 0.5, cyCard + 83);
            }
          }
          xctx.textAlign = 'left';
          xctx.font = 'bold 9.5px monospace';
          xctx.fillStyle = '#94a3b8';
          xctx.fillText(
            lang === 'en'
              ? `PHOTOMASK RETICLE SET (${physicalLayers.length} PHYSICAL MASKS · ${tech.name})`
              : `FOTOMASKE TAKIMI (${physicalLayers.length} FİZİKSEL MASKE · ${tech.name})`,
            14,
            XH - 8
          );
        } else if (curStep.fx === 'optical_stepper') {
          // Synchronized Bottom Strip: 4-Stage Photoresist Pattern Transfer Process!
          const stages = [
            { en: '1. Spin-Coat Resist', tr: '1. Fotorezist Kaplama' },
            { en: '2. DUV Expose via Mask', tr: '2. Maskeden UV Pozlama' },
            { en: '3. Develop Pattern', tr: '3. Banyo (Develop)' },
            { en: '4. Etch & Strip Resist', tr: '4. Aşındır & Temizle' },
          ];
          const activeStage = Math.min(3, Math.floor(prog * 4));
          const panelW = 186;
          const gap = 14;
          const sx0 = (XW - (panelW * 4 + gap * 3)) * 0.5;

          for (let s = 0; s < 4; s++) {
            const px = sx0 + s * (panelW + gap);
            const py = 12;
            const isAct = s === activeStage;
            xctx.fillStyle = isAct ? 'rgba(168, 85, 247, 0.14)' : 'rgba(15, 23, 42, 0.85)';
            xctx.strokeStyle = isAct ? '#c084fc' : 'rgba(71, 85, 105, 0.55)';
            xctx.lineWidth = isAct ? 1.4 : 0.9;
            xctx.beginPath();
            xctx.roundRect(px, py, panelW, 92, 7);
            xctx.fill();
            xctx.stroke();

            const baseY = py + 76;
            // Silicon Substrate
            xctx.fillStyle = '#1e293b';
            xctx.fillRect(px + 14, baseY, panelW - 28, 10);

            // Target Layer (Poly/Metal/Oxide film)
            if (s < 3) {
              xctx.fillStyle = '#38bdf8';
              xctx.fillRect(px + 14, baseY - 12, panelW - 28, 12);
            } else {
              // Etched permanent silicon features!
              xctx.fillStyle = '#38bdf8';
              xctx.fillRect(px + 34, baseY - 12, 34, 12);
              xctx.fillRect(px + 114, baseY - 12, 38, 12);
            }

            // Photoresist Layer
            if (s === 0 || s === 1) {
              xctx.fillStyle = '#a855f7';
              xctx.fillRect(px + 14, baseY - 24, panelW - 28, 12);
              if (s === 1) {
                // Chrome mask bar above + UV rays!
                xctx.fillStyle = 'rgba(186, 230, 253, 0.25)';
                xctx.fillRect(px + 14, py + 24, panelW - 28, 5);
                xctx.fillStyle = '#0f172a';
                xctx.fillRect(px + 34, py + 28, 34, 4);
                xctx.fillRect(px + 114, py + 28, 38, 4);
                xctx.fillStyle = 'rgba(244, 114, 182, 0.35)';
                xctx.fillRect(px + 14, py + 32, 20, baseY - 24 - (py + 32));
                xctx.fillRect(px + 68, py + 32, 46, baseY - 24 - (py + 32));
                xctx.fillRect(px + 152, py + 32, 20, baseY - 24 - (py + 32));
              }
            } else if (s === 2) {
              // Developed resist stencil remaining only under chrome islands
              xctx.fillStyle = '#a855f7';
              xctx.fillRect(px + 34, baseY - 24, 34, 12);
              xctx.fillRect(px + 114, baseY - 24, 38, 12);
            }

            xctx.font = 'bold 9.5px ui-monospace, Menlo, monospace';
            xctx.fillStyle = isAct ? '#f5d0fe' : '#cbd5e1';
            xctx.textAlign = 'center';
            xctx.fillText(lang === 'en' ? stages[s].en : stages[s].tr, px + panelW * 0.5, py + 14);
          }
          xctx.textAlign = 'left';
          xctx.font = 'bold 9.5px monospace';
          xctx.fillStyle = '#94a3b8';
          xctx.fillText(
            lang === 'en'
              ? 'PHOTOLITHOGRAPHY PATTERN TRANSFER CYCLE (REPEATED FOR EVERY MASK LAYER)'
              : 'FOTOLİTOGRAFİ DESEN AKTARIM DÖNGÜSÜ (HER MASKE KATMANI İÇİN TEKRARLANIR)',
            14,
            XH - 8
          );
        } else if (curStep.fx === 'dicing') {
          // Synchronized Side Cross-Section: Multiple identical dies on blue UV dicing tape + spinning saw kerfs!
          const tapeY = XH - 28;
          xctx.fillStyle = '#1d4ed8';
          xctx.fillRect(30, tapeY, XW - 60, 8);
          const sawDepth = easeOutCubic(Math.min(1, prog / 0.72));
          for (let d = 0; d < 5; d++) {
            const dx = 66 + d * 142;
            const isCenter = d === 2;
            const liftY = isCenter ? easeOutCubic(Math.max(0, (prog - 0.65) / 0.35)) * 18 : 0;
            const dieTop = tapeY - 38 - liftY;
            // Silicon die body + metal circuit cap
            xctx.fillStyle = isCenter ? '#334155' : '#1e293b';
            xctx.fillRect(dx, dieTop, 118, 38);
            xctx.fillStyle = isCenter ? '#38bdf8' : '#0e7490';
            xctx.fillRect(dx + 4, dieTop, 110, 6);
            if (isCenter) {
              xctx.strokeStyle = '#fbbf24';
              xctx.lineWidth = 1.6;
              xctx.strokeRect(dx, dieTop, 118, 38);
            }
            // Diamond saw blade descending into scribe kerf between dies!
            if (d < 4) {
              const kx = dx + 130;
              xctx.strokeStyle = '#38bdf8';
              xctx.lineWidth = 3;
              xctx.beginPath();
              xctx.moveTo(kx, 10);
              xctx.lineTo(kx, 10 + (tapeY - 12) * sawDepth);
              xctx.stroke();
            }
          }
          xctx.font = 'bold 10px monospace';
          xctx.fillStyle = '#94a3b8';
          xctx.fillText(
            lang === 'en'
              ? 'SIDE CROSS-SECTION: DIAMOND SAW SLICING SCRIBE STREETS ON BLUE UV DICING TAPE'
              : 'YAN KESİT: MAVİ UV KESİM BANDI ÜZERİNDE ELMAS TESTERENİN ÇİPLERİ AYIRMASI',
            14,
            XH - 7
          );
        } else if (curStep.fx === 'wirebond' || curStep.fx === 'packaging') {
          // Synchronized Side Cross-Section: Copper Paddle + Silicon Die + Gold Wirebond Loops + Black Epoxy Mold!
          const isPkg = curStep.fx === 'packaging';
          const baseY = XH - 26;
          // Left & Right Silver QFN Leads
          xctx.fillStyle = '#cbd5e1';
          xctx.fillRect(150, baseY - 10, 86, 10);
          xctx.fillRect(XW - 236, baseY - 10, 86, 10);
          // Central Copper Die-Attach Paddle
          xctx.fillStyle = '#d97706';
          xctx.fillRect(290, baseY - 10, XW - 580, 10);
          // Silicon Die Mounted on Paddle
          xctx.fillStyle = '#0e7490';
          xctx.fillRect(320, baseY - 34, XW - 640, 24);
          xctx.fillStyle = '#38bdf8';
          xctx.fillRect(326, baseY - 36, XW - 652, 4);

          // Parabolic Gold Wirebond Loops (Left & Right)
          const wbT = isPkg ? 1 : easeOutCubic(Math.min(1, prog * 1.4));
          xctx.save();
          xctx.strokeStyle = '#fbbf24';
          xctx.lineWidth = 2.4;
          xctx.beginPath();
          xctx.moveTo(336, baseY - 35);
          xctx.quadraticCurveTo(275, baseY - 76 * wbT, 198, baseY - 10);
          xctx.stroke();
          xctx.beginPath();
          xctx.moveTo(XW - 336, baseY - 35);
          xctx.quadraticCurveTo(XW - 275, baseY - 76 * wbT, XW - 198, baseY - 10);
          xctx.stroke();
          xctx.restore();

          // Black Epoxy Molding Compound encapsulating the package on the final step!
          if (isPkg) {
            const mAlpha = 0.25 + 0.58 * easeOutCubic(Math.min(1, prog / 0.6));
            xctx.fillStyle = `rgba(17, 24, 39, ${mAlpha.toFixed(2)})`;
            xctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
            xctx.lineWidth = 1.4;
            xctx.beginPath();
            xctx.roundRect(145, 16, XW - 290, baseY - 16, [8, 8, 2, 2]);
            xctx.fill();
            xctx.stroke();
          }

          xctx.font = 'bold 10px monospace';
          xctx.fillStyle = '#94a3b8';
          xctx.fillText(
            isPkg
              ? lang === 'en'
                ? 'SIDE CROSS-SECTION: BLACK EPOXY PACKAGE SEALING DIE + 25µm GOLD WIREBONDS + LEADFRAME'
                : 'YAN KESİT: SİYAH EPOKSİ PAKET İÇİNDE SİLİSYUM ZAR + 25µm ALTIN TELLER + METAL BACAKLAR'
              : lang === 'en'
              ? 'SIDE CROSS-SECTION: SILICON DIE ON COPPER PADDLE + 25µm GOLD WIREBONDS TO METAL LEADS'
              : 'YAN KESİT: BAKIR TABANDA SİLİSYUM ZAR + DIŞ METAL BACAKLARA UZANAN 25µm ALTIN TELLER',
            14,
            XH - 7
          );
        } else {
          const subY = XH - 34;
          // Single-crystal p-Si Substrate
          xctx.fillStyle = '#1e293b';
          xctx.fillRect(0, subY, XW, XH - subY);
          xctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
          xctx.beginPath(); xctx.moveTo(0, subY); xctx.lineTo(XW, subY); xctx.stroke();

          // Subtle ILD glass fill rising smoothly with the highest fabricated BEOL layer!
          let highestActiveXsecY = subY;
          for (const rl of physicalLayers) {
            const intro = layerIntroStep.get(rl.id);
            const xb = stackGeometry.xsecMap.get(rl.id);
            if (intro === undefined || intro > curIdx || !xb || rl.stageGroup === 'passivation') continue;
            if (xb.yTop < highestActiveXsecY) highestActiveXsecY = xb.yTop;
          }
          if (highestActiveXsecY < subY - 18) {
            const ildTop = Math.max(14, highestActiveXsecY - 4);
            xctx.fillStyle = 'rgba(51, 65, 85, 0.34)';
            xctx.fillRect(0, ildTop, XW, subY - ildTop);
          }

          const spanX = Math.max(12, bounds.maxX - bounds.minX + 6);
          const minXRef = bounds.minX - 3;
          const mapX = (lx: number) => 24 + ((lx - minXRef) / spanX) * (XW - 48);

          for (const rl of physicalLayers) {
            const layer = rl.id;
            const intro = layerIntroStep.get(layer);
            const xb = stackGeometry.xsecMap.get(layer);
            if (intro === undefined || intro > curIdx || !xb) continue;
            const isCur = curStep.layersAdded.includes(layer);
            const f = isCur ? easeOutCubic(Math.min(1, Math.max(0.05, (prog - 0.08) / 0.72))) : 1;

            for (const b of boxes) {
              if (b.layer !== layer) continue;
              const by1 = Math.min(b.y1, b.y2), by2 = Math.max(b.y1, b.y2);
              if (sliceY < by1 || sliceY > by2) continue;
              const x1 = mapX(Math.min(b.x1, b.x2));
              const x2 = mapX(Math.max(b.x1, b.x2));
              const drawH = xb.h * f;
              const drawY = xb.yTop >= subY ? xb.yTop : xb.yTop + (xb.h - drawH);
              xctx.fillStyle = xb.col;
              xctx.fillRect(x1, drawY, Math.max(3, x2 - x1), drawH);
            }
          }

          if (curStep.id === 'passivation') {
            xctx.fillStyle = 'rgba(52, 211, 153, 0.35)';
            xctx.fillRect(0, 12, XW, 7);
          }

          xctx.font = 'bold 10px monospace';
          xctx.fillStyle = '#94a3b8';
          xctx.fillText(
            lang === 'en'
              ? `LIVE SIDE CROSS-SECTION (Y = ${sliceY.toFixed(1)}λ) · ${tech.name} · p-Si SUBSTRATE`
              : `CANLI YAN KESİT (Y = ${sliceY.toFixed(1)}λ) · ${tech.name} · p-Si TABAN`,
            14,
            XH - 10
          );
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [boxes, bounds, sliceY, layerIntroStep, physicalLayers, stackGeometry, tech.name, lang]);

  const currentStep = activeSteps[stepIdx] ?? activeSteps[0];

  return (
    <div
      data-testid="fab-process-modal"
      className="fixed inset-0 z-[92] bg-slate-950/88 backdrop-blur-md flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl max-h-[94dvh] rounded-2xl bg-slate-900 border border-amber-400/40 shadow-[0_24px_75px_rgba(0,0,0,0.82)] flex flex-col overflow-hidden text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header (Always locks Close button cleanly at top-right on 390px phones!) */}
        <div className="px-3 sm:px-4 py-2.5 sm:py-3 border-b border-slate-800 bg-gradient-to-r from-amber-950/60 via-slate-900 to-cyan-950/55 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-br from-amber-400 via-orange-500 to-cyan-400 text-slate-950 flex items-center justify-center shadow-lg shrink-0">
              <Factory className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <h2 className="text-xs sm:text-base font-extrabold text-white tracking-tight leading-tight">
                  {lang === 'en'
                    ? 'Cleanroom Fab Time-Machine'
                    : 'Temiz Oda Fabrika Zaman Makinesi'}
                </h2>
                <span className="px-1.5 sm:px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/45 text-[9.5px] sm:text-[10px] font-mono font-bold text-amber-200 shrink-0">
                  {activeSteps.length} {lang === 'en' ? 'STEPS' : 'ADIM'}
                </span>
              </div>
              <p className="hidden sm:block text-[11px] text-slate-400 truncate">
                {lang === 'en'
                  ? `Watch your actual ${cellName} layout (${tech.name}) go from Photomasks & DUV Optics through bare silicon to JEDEC packaging!`
                  : `${cellName} devrenizin (${tech.name}) Fotomaskeler ve DUV Optikten başlayıp silisyum ve JEDEC paketlemeye kadar üretimini canlı izleyin!`}
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="fab-process-close-btn"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-600/80 text-slate-300 hover:text-white transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Clickable Interactive Fabrication Step Timeline Bar */}
        <div className="px-4 py-2 border-b border-slate-800 bg-slate-950/80 flex items-center gap-1.5 overflow-x-auto">
          {activeSteps.map((st, idx) => {
            const done = idx < stepIdx;
            const active = idx === stepIdx;
            return (
              <button
                key={st.id}
                type="button"
                data-testid={`fab-step-btn-${st.id}`}
                onClick={() => selectStep(idx, true)}
                className={`px-2.5 py-1.5 rounded-lg font-mono text-[10.5px] font-bold border transition whitespace-nowrap flex items-center gap-1.5 cursor-pointer shrink-0 ${
                  active
                    ? 'bg-slate-800 text-white shadow'
                    : done
                    ? 'bg-slate-900/90 border-slate-700/80 text-slate-300 hover:text-white'
                    : 'bg-slate-950 border-slate-800/80 text-slate-500 hover:text-slate-300'
                }`}
                style={active ? { borderColor: st.accent, boxShadow: `0 0 12px ${st.accent}35` } : undefined}
              >
                <span
                  className="w-4 h-4 rounded-full text-[9px] flex items-center justify-center font-black shrink-0"
                  style={{
                    backgroundColor: active || done ? st.accent : '#1e293b',
                    color: active || done ? '#020617' : '#94a3b8',
                  }}
                >
                  {st.stepNum}
                </span>
                <span>{lang === 'en' ? st.shortEn : st.shortTr}</span>
              </button>
            );
          })}
        </div>

        {/* Main Workspace: Left Dual Stage (Isometric + Side Cross-Section) + Right Tane-Tane Story Card */}
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-y-auto lg:overflow-hidden">
          {/* Left Dual Live Stage */}
          <div className="flex-1 bg-slate-950 p-3 sm:p-4 flex flex-col items-center justify-center gap-2.5 min-h-[340px]">
            <div className="w-full max-w-[820px] rounded-2xl overflow-hidden border border-slate-700/80 shadow-2xl bg-slate-950">
              <canvas
                ref={isoCanvasRef}
                data-testid="fab-iso-canvas"
                className="w-full aspect-[820/425] block"
              />
              <div className="border-t border-slate-800">
                <canvas
                  ref={xsecCanvasRef}
                  data-testid="fab-xsec-canvas"
                  className="w-full aspect-[820/132] block"
                />
              </div>
            </div>

            {/* Playback Transport Bar */}
            <div className="w-full max-w-[820px] flex items-center justify-between gap-2 flex-wrap px-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="fab-play-toggle-btn"
                  onClick={() => {
                    if (!isPlaying && stepIdx >= activeSteps.length - 1) {
                      stepProgressRef.current = 0;
                      setStepIdx(0);
                    }
                    setIsPlaying((v) => !v);
                  }}
                  className="px-3.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs flex items-center gap-1.5 shadow cursor-pointer transition"
                >
                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>
                    {isPlaying
                      ? lang === 'en'
                        ? 'Pause'
                        : 'Duraklat'
                      : stepIdx >= activeSteps.length - 1
                      ? lang === 'en'
                        ? 'Replay Fab'
                        : 'Baştan Oynat'
                      : lang === 'en'
                      ? 'Play Auto-Fab'
                      : 'Üretimi Oynat'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => selectStep(stepIdx - 1, true)}
                  disabled={stepIdx === 0}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-slate-200 cursor-pointer"
                  title={lang === 'en' ? 'Previous step' : 'Önceki adım'}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  data-testid="fab-next-btn"
                  onClick={() => selectStep(stepIdx + 1, true)}
                  disabled={stepIdx >= activeSteps.length - 1}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-slate-200 cursor-pointer"
                  title={lang === 'en' ? 'Next step' : 'Sonraki adım'}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stepProgressRef.current = 0;
                    setStepIdx(0);
                    setIsPlaying(true);
                  }}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 cursor-pointer"
                  title={lang === 'en' ? 'Restart from bare wafer' : 'Çıplak wafer’dan başlat'}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Speed Selector */}
              <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 p-0.5 rounded-lg font-mono text-[10.5px]">
                {([0.75, 1, 1.6] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSpeed(s)}
                    className={`px-2 py-1 rounded-md font-bold cursor-pointer transition ${
                      speed === s ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {s === 0.75 ? '0.75×' : s === 1 ? '1×' : '1.6×'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Beginner-Friendly Step-by-Step Narration Card */}
          <aside className="w-full lg:w-[325px] bg-slate-900 border-t lg:border-t-0 lg:border-l border-slate-800 p-4 flex flex-col gap-3.5 lg:overflow-y-auto shrink-0 text-xs">
            <div
              className="p-3.5 rounded-2xl bg-slate-950/90 border space-y-2.5"
              style={{ borderColor: `${currentStep.accent}66` }}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className="px-2 py-0.5 rounded-full font-mono text-[10px] font-extrabold"
                  style={{ backgroundColor: `${currentStep.accent}22`, color: currentStep.accent }}
                >
                  {lang === 'en' ? `STEP ${currentStep.stepNum} OF ${activeSteps.length}` : `ADIM ${currentStep.stepNum} / ${activeSteps.length}`}
                </span>
                <span className="font-mono text-[10px] text-amber-300">{currentStep.tempLabel}</span>
              </div>

              <h3 className="text-sm font-extrabold text-white leading-snug">
                {lang === 'en' ? currentStep.titleEn : currentStep.titleTr}
              </h3>

              {currentStep.layersAdded.length > 0 && (
                <div className="flex flex-wrap gap-1" data-testid="fab-step-pdk-layers">
                  {currentStep.layersAdded.map((lid) => {
                    const rl = resolvedMap.get(lid) ?? resolvePhysicalLayer(lid, tech);
                    return (
                      <span
                        key={lid}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700/80 font-mono text-[10px] text-slate-200"
                        title={rl.gdsTag ? `${rl.pdkLabel} (GDS ${rl.gdsTag})` : rl.pdkLabel}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: rl.def.color }}
                        />
                        <span>{rl.pdkLabel}</span>
                        {rl.gdsTag && <span className="text-[9px] text-slate-500">{rl.gdsTag}</span>}
                      </span>
                    );
                  })}
                </div>
              )}

              <p className="text-slate-200 leading-relaxed">
                {lang === 'en' ? currentStep.descEn : currentStep.descTr}
              </p>

              <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 flex items-start gap-2">
                <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                <p className="text-[11px] text-amber-100/90 leading-snug">
                  <b>{lang === 'en' ? 'Everyday Analogy: ' : 'Günlük Hayat Benzetmesi: '}</b>
                  {lang === 'en' ? currentStep.analogyEn : currentStep.analogyTr}
                </p>
              </div>
            </div>

            {/* Real-World Foundry DFM & Tape-Out Subtlety Card (Dummy Metal Fill, OPC, Antenna, Seal Ring, Latch-up!) */}
            {currentStep.dfmNoteEn && currentStep.id !== 'packaging' && (
              <div
                data-testid="fab-dfm-note-card"
                className="p-3 rounded-xl bg-cyan-950/35 border border-cyan-500/40 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[9.5px] font-mono font-extrabold uppercase tracking-wider text-cyan-300">
                    {lang === 'en' ? 'Foundry Tape-Out Note' : 'Gerçek Fabrika / DFM Notu'}
                  </span>
                  {currentStep.dfmBadge && (
                    <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 text-[8.5px] font-mono font-bold text-cyan-200">
                      {currentStep.dfmBadge}
                    </span>
                  )}
                </div>
                <div className="text-[11.5px] font-bold text-white leading-snug">
                  {lang === 'en' ? currentStep.dfmTitleEn : currentStep.dfmTitleTr}
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  {lang === 'en' ? currentStep.dfmNoteEn : currentStep.dfmNoteTr}
                </p>
              </div>
            )}

            {/* Grand Finale Precision JEDEC CAD Package Outline + Direct 3D Package Jump (on Packaging step!) */}
            {currentStep.id === 'packaging' ? (
              <div className="shrink-0 rounded-xl overflow-hidden border border-amber-400/50 bg-slate-950/90 shadow-lg">
                <div className="relative aspect-[16/10] bg-slate-950 overflow-hidden">
                  <JedecOutlineSvg
                    family="qfn"
                    name="QFN-32 (5×5 mm)"
                    jedecCode="JEDEC MO-220"
                    pinCount={32}
                    bodyWmm={5.0}
                    bodyHmm={5.0}
                    bodyTmm={0.85}
                    leadSpanXmm={5.0}
                    leadSpanYmm={5.0}
                    pitchMm={0.5}
                    paddleWmm={3.1}
                    paddleHmm={3.1}
                    cellName={cellName}
                    lang={lang}
                  />
                </div>
                {onOpenFullChip && (
                  <div className="p-2.5">
                    <button
                      type="button"
                      data-testid="fab-open-fullchip-btn"
                      onClick={() => {
                        onClose();
                        onOpenFullChip();
                      }}
                      className="w-full py-2 px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer shadow"
                    >
                      <Cpu className="w-3.5 h-3.5" />
                      <span>
                        {lang === 'en'
                          ? 'Inspect 3D JEDEC Package & PCB →'
                          : '3B JEDEC Paket & PCB’yi İncele →'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              /* Why Order Matters in a Fab */
              <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2">
                <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400">
                  {lang === 'en' ? 'Why Order Matters in a Fab' : 'Fabrikada Sıralama Neden Kritiktir?'}
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  {lang === 'en'
                    ? 'Hot steps (900–1050 °C Wells, Oxide & Poly) MUST happen first — because Copper & Aluminum metals melt at ~660 °C! After Passivation, the round wafer is diced by diamond saw, wirebonded with 25 µm gold, and sealed in black epoxy.'
                    : 'Yüksek sıcaklıklı adımlar (900–1050 °C Kuyu, Oksit ve Poly) MUTLAKA önce yapılır — çünkü metaller ~660 °C’de erir! Pasivasyon sonrası yuvarlak wafer elmas testereyle kesilir, 25 µm altın tellerle bağlanıp siyah epoksiyle paketlenir.'}
                </p>
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
};
