/**
 * EEENHUB VLSI Studio — Interactive VLSI 101 → Tape-Out Textbook
 *
 * Mirrors EM Studio's beloved beginner-first interactive textbook flow:
 * Everyday Analogy -> Wide Illustrated Figure + Caption -> 1-Click Live Lab Cards
 * (with safe confirm-before-replace & book stays open!) -> Bite-Sized Numbered Steps ->
 * Key Takeaway -> Optional Collapsible Math -> Self-Check Quiz.
 */

import { SpiceAnalysisMode } from '../components/SpiceSimTab';

export type VlsiChapterDiagramId =
  | 'cmos_switch'
  | 'silicon_masks'
  | 'drc_lvs'
  | 'digital_sram'
  | 'analog_opamp'
  | 'pvt_pex_mc'
  | 'rf_noise'
  | 'soc_tapeout';

export interface VlsiTextbookAction {
  id: string;
  badge: string;
  labelEn: string;
  labelTr: string;
  descEn: string;
  descTr: string;
  exampleId?: string;
  rightTab?: 'spice' | 'schematic' | 'lvs' | 'mosfets' | 'nets' | 'drc' | 'sim';
  spiceMode?: SpiceAnalysisMode;
  tool?: 'draw' | 'wire' | 'select' | 'probe' | 'label';
  open3d?: boolean;
  openSchematicEditor?: boolean;
  openChipPackage?: boolean;
  preferredDockSide?: 'left' | 'right';
  /** Optional companion web-lab URL (opens in new tab without resetting active layout) */
  externalHref?: string;
}

export interface VlsiTextbookStep {
  titleEn: string;
  titleTr: string;
  bodyEn: string;
  bodyTr: string;
}

export interface VlsiTextbookFormula {
  labelEn: string;
  labelTr: string;
  equation: string;
  meaningEn: string;
  meaningTr: string;
}

export interface VlsiTextbookQuiz {
  questionEn: string;
  questionTr: string;
  optionsEn: string[];
  optionsTr: string[];
  correctIdx: number;
  explainEn: string;
  explainTr: string;
}

export interface VlsiFoundryReality {
  badge: string;
  titleEn: string;
  titleTr: string;
  bodyEn: string;
  bodyTr: string;
}

export interface VlsiTextbookChapter {
  id: string;
  number: number;
  readMins: number;
  level: '101' | 'core' | 'analog' | 'pro';
  levelTagEn: string;
  levelTagTr: string;
  titleEn: string;
  titleTr: string;
  subtitleEn: string;
  subtitleTr: string;
  diagramId: VlsiChapterDiagramId;
  diagramCaptionEn: string;
  diagramCaptionTr: string;
  analogyTitleEn: string;
  analogyTitleTr: string;
  analogyEn: string;
  analogyTr: string;
  steps: VlsiTextbookStep[];
  /** Optional real-foundry tape-out & DFM subtleties (Dummy Metal Fill, No-Fill, OPC, Antenna, Seal Ring, Latch-up) */
  foundryRealities?: VlsiFoundryReality[];
  keyTakeawayEn: string;
  keyTakeawayTr: string;
  actions: VlsiTextbookAction[];
  formulas: VlsiTextbookFormula[];
  quiz: VlsiTextbookQuiz;
}

export const VLSI_TEXTBOOK_CHAPTERS: VlsiTextbookChapter[] = [
  // =========================================================================
  // CHAPTER 1 — VLSI 101: WHAT IS A MICROCHIP & CMOS TRANSISTOR?
  // =========================================================================
  {
    id: 'vlsi-101',
    number: 1,
    readMins: 3,
    level: '101',
    levelTagEn: 'VLSI 101 · Start Here',
    levelTagTr: 'VLSI 101 · İlk Adım',
    titleEn: 'What Is a Microchip & CMOS Transistor?',
    titleTr: 'Mikroçip ve CMOS Transistör Nedir?',
    subtitleEn: 'Start from absolute zero: how two tiny voltage-controlled switches build every computer.',
    subtitleTr: 'Sıfırdan başlayın: iki minik voltaj anahtarı nasıl tüm bilgisayarları oluşturur?',
    diagramId: 'cmos_switch',
    diagramCaptionEn:
      'Left: Complementary PMOS (pull-up to VDD) + NMOS (pull-down to GND) see-saw switch. Right: Physical NMOS cross-section showing Gate, thin SiO₂ insulator, and conducting e⁻ channel.',
    diagramCaptionTr:
      'Sol: Tamamlayıcı PMOS (VDD’ye çeken) + NMOS (GND’ye çeken) tahterevalli anahtar. Sağ: Gate, ince SiO₂ yalıtkanı ve elektron kanalını gösteren fiziksel NMOS kesiti.',
    analogyTitleEn: 'A Touchless Microscopic Light Switch',
    analogyTitleTr: 'Temassız Mikroskobik Işık Anahtarı',
    analogyEn:
      'A MOSFET transistor is an ultra-fast water valve with NO moving parts. Putting voltage on its Gate creates an electric field through a glass-thin oxide film, switching the silicon channel underneath ON or OFF in picoseconds. A CMOS Inverter pairs one pull-up switch (PMOS → VDD) with one pull-down switch (NMOS → GND) like a see-saw: when one closes, the other opens — so almost zero idle power is wasted!',
    analogyTr:
      'Bir MOSFET transistörü hareketli parçası olmayan ultra hızlı bir su vanası gibidir. Gate ucuna voltaj uyguladığınızda, cam inceliğindeki oksitten geçen elektrik alanı alttaki silikon kanalı pikosaniyeler içinde AÇAR veya KAPATIR. CMOS Evirici, VDD’ye bağlı bir yukarı-çekici (PMOS) ile GND’ye bağlı aşağı-çekici (NMOS) anahtarı tahterevalli gibi eşler: biri açılınca diğeri kapanır ve bekleme gücü neredeyse SIFIR olur!',
    actions: [
      {
        id: 'ch1-inv-tran',
        badge: 'VLSI 101',
        labelEn: 'CMOS Inverter + .TRAN Oscilloscope',
        labelTr: 'CMOS Inverter + .TRAN Osiloskop',
        descEn: 'Loads the classic 2-transistor NOT gate and opens live IN vs OUT voltage waveforms.',
        descTr: 'Klasik 2 transistörlü NOT kapısını yükler ve canlı IN/OUT dalga şekillerini açar.',
        exampleId: 'cmos_inverter',
        rightTab: 'sim',
        spiceMode: 'tran',
      },
      {
        id: 'ch1-inv-3d',
        badge: '3D SILICON',
        labelEn: 'Inspect Real 3D Silicon Stack',
        labelTr: '3B Silikon Katmanlarını İncele',
        descEn: 'Opens the CMOS Inverter in interactive 3D so you can rotate wells, oxide, poly & metal.',
        descTr: 'CMOS Inverter’ı etkileşimli 3B görünümde açarak kuyu, oksit, poly ve metali çevirip görün.',
        exampleId: 'cmos_inverter',
        open3d: true,
      },
    ],
    steps: [
      {
        titleEn: 'Launch the CMOS Inverter above',
        titleTr: 'Yukarıdan CMOS Inverter’ı başlatın',
        bodyEn: 'Confirm the canvas reset prompt — the Inverter loads in the center while this book stays right beside it!',
        bodyTr: 'Çizim değişim onayını verin — Inverter ortada açılırken bu ders kitabı hemen yanında açık kalır!',
      },
      {
        titleEn: 'Spot the PMOS (top) and NMOS (bottom)',
        titleTr: 'Üstteki PMOS ve alttaki NMOS’u tanıyın',
        bodyEn: 'Inside the top yellow N-Well box sits the PMOS (pulls OUT up to 1.8 V). Below it sits the green NMOS (pulls OUT down to 0 V).',
        bodyTr: 'Üstteki sarı N-Well kutusunun içinde PMOS (OUT’u 1.8 V’a çeker), altta yeşil N+ bölgesinde NMOS (OUT’u 0 V’a çeker) bulunur.',
      },
      {
        titleEn: 'Watch the .TRAN waveforms flip cleanly',
        titleTr: '.TRAN dalga şekillerinde evirmeyi izleyin',
        bodyEn: 'On the right SPICE oscilloscope, whenever IN rises to 1.8 V, OUT drops cleanly to 0 V — and I(VDD) spikes ONLY during transitions!',
        bodyTr: 'Sağdaki SPICE osiloskobunda IN 1.8 V olduğunda OUT’un 0 V’a indiğini ve I(VDD) akımının YALNIZCA geçiş anında sıçradığını görün!',
      },
    ],
    keyTakeawayEn:
      'Because PMOS and NMOS never conduct simultaneously in steady state, static CMOS logic wastes almost ZERO idle power — making modern billion-transistor chips possible.',
    keyTakeawayTr:
      'Kararlı durumda PMOS ve NMOS asla aynı anda iletimde olmadığı için statik CMOS neredeyse SIFIR bekleme gücü harcar; modern milyar transistörlü çiplerin sırrı budur.',
    formulas: [
      {
        labelEn: 'MOSFET Saturation Drain Current (Level-1)',
        labelTr: 'MOSFET Doyum Akımı (Seviye-1)',
        equation: 'I_D = (1/2) · μ · C_ox · (W/L) · (V_GS − V_th)² · (1 + λ·V_DS)',
        meaningEn: 'Wider channel (W) carries more current; shorter gate length (L) switches faster.',
        meaningTr: 'Daha geniş kanal (W) daha fazla akım taşır; daha kısa kapı uzunluğu (L) anahtarı hızlandırır.',
      },
      {
        labelEn: 'Gate Oxide Capacitance per Unit Area',
        labelTr: 'Birim Alan Kapı Oksit Kapasitansı',
        equation: 'C_ox = ε_ox / t_ox   (ε_ox = 3.9 · ε_0)',
        meaningEn: 'Thinner silicon dioxide (t_ox ≈ 4.1 nm in 180 nm CMOS) gives stronger electrostatic gate control.',
        meaningTr: 'Daha ince silikon dioksit (180 nm’de ~4.1 nm), kapının kanal üzerindeki elektrik alan kontrolünü güçlendirir.',
      },
    ],
    quiz: {
      questionEn: 'Why does a CMOS Inverter draw almost zero static DC current when IN is steady at 0 V or 1.8 V?',
      questionTr: 'Bir CMOS Evirici, IN girişi sabit 0 V veya 1.8 V iken neden neredeyse sıfır statik DC akım çeker?',
      optionsEn: [
        'Because VDD automatically disconnects itself',
        'Because one of the two complementary switches is always OFF, cutting any direct VDD → GND path',
        'Because silicon wires have infinite resistance',
      ],
      optionsTr: [
        'Çünkü VDD kaynağı otomatik kapanır',
        'Çünkü tamamlayıcı iki anahtardan biri daima KAPALI kalır ve VDD → GND akım yolunu keser',
        'Çünkü silikon yolların direnci sonsuzdur',
      ],
      correctIdx: 1,
      explainEn: 'Spot on! Only one switch conducts at steady logic 0 or 1, leaving no DC path from VDD to GND.',
      explainTr: 'Tam isabet! Sabit 0 veya 1 durumunda yalnızca tek anahtar iletimdedir; VDD’den GND’ye DC yol yoktur.',
    },
  },

  // =========================================================================
  // CHAPTER 2 — LAYOUT 101: READING & DRAWING SILICON MASKS
  // =========================================================================
  {
    id: 'layout-101',
    number: 2,
    readMins: 4,
    level: '101',
    levelTagEn: 'Layout 101 · Drawing',
    levelTagTr: 'Serim 101 · Çizim',
    titleEn: 'Reading & Drawing Silicon Masks',
    titleTr: 'Silikon Maskelerini Okuma ve Çizme',
    subtitleEn: 'Colors are real photolithography masks. Master layers, Auto-Vias, and live wire width control.',
    subtitleTr: 'Renkler gerçek fotolitografi maskeleridir. Katmanlar, Otomatik Via ve canlı yol genişliği kontrolü.',
    diagramId: 'silicon_masks',
    diagramCaptionEn:
      'Left: Crossing red Polysilicon over Diffusion creates MOSFETs automatically. Right: Wide power buses vs signal routes with Auto-Via elevators and live Shift+Scroll width resizing.',
    diagramCaptionTr:
      'Sol: Kırmızı Polysilicon’un Difüzyon üzerinden geçmesi otomatik MOSFET oluşturur. Sağ: Kalın güç baraları, Auto-Via asansörleri ve Shift+Scroll ile canlı genişlik ayarı.',
    analogyTitleEn: 'Stacked Transparent Blueprints of a Skyscraper',
    analogyTitleTr: 'Gökdelenin Üst Üste Şeffaf Mimari Planları',
    analogyEn:
      'An IC layout is a top-down view of 10+ stacked material layers. N-Wells sit in the basement, Diffusion (N+ / P+) forms the rooms, red Polysilicon bridges crossing Diffusion automatically carve MOSFET gates, and vertical Contacts/Vias act like elevators connecting up to Metal1, Metal2, and Metal3 wiring highways!',
    analogyTr:
      'Tümdevre serimi (layout), üst üste binmiş 10’dan fazla malzeme katmanının kuşbakışı planıdır. Altta N-Well kuyusu, üzerinde N+/P+ Difüzyon odaları bulunur; kırmızı Polysilicon şeridi Difüzyon üzerinden geçtiği anda kendiliğinden MOSFET kapısını oluşturur. Contact ve Via delikleri ise Metal1/2/3 otoyollarına çıkan asansörlerdir!',
    actions: [
      {
        id: 'ch2-wire-practice',
        badge: 'WIRE (W)',
        labelEn: 'Practice Wire Tool & Live Width',
        labelTr: 'Wire Aracı & Canlı Genişlik Dene',
        descEn: 'Opens Inverter in Wire mode and docks this book on the Right so the Left Layer Palette is open!',
        descTr: 'Inverter’ı Yol (W) modunda açar ve sol Katman Paletini görebilmeniz için kitabı sağa yaslar!',
        exampleId: 'cmos_inverter',
        tool: 'wire',
        preferredDockSide: 'right',
      },
      {
        id: 'ch2-single-nmos',
        badge: 'ANATOMY',
        labelEn: 'Inspect Single NMOS Transistor',
        labelTr: 'Tek NMOS Anatomisini İncele',
        descEn: 'Clean isolated NMOS transistor showing Gate, Source, Drain, Contacts & Bulk Tap.',
        descTr: 'Gate, Source, Drain, Contact ve Bulk Tap yapısını tek bir temiz NMOS üzerinde inceleyin.',
        exampleId: 'single_nmos',
        tool: 'probe',
        preferredDockSide: 'right',
      },
    ],
    steps: [
      {
        titleEn: 'Tap a wide power rail in Wire (W) mode',
        titleTr: 'Yol (W) modunda kalın güç hattına tıklayın',
        bodyEn: 'Click any edge of a wide Metal1 rail or large metal block — the wire automatically inherits its FULL face width (up to 256λ) and stays flush with the edge!',
        bodyTr: 'Kalın bir Metal1 barasının veya büyük bir metal bloğun kenarına tıklayın — yol otomatik olarak o kenarın TAM genişliğini (256λ’ya kadar) devralır ve hizalı devam eder!',
      },
      {
        titleEn: 'Resize width live with Shift + Scroll or [ / ]',
        titleTr: 'Shift + Tekerlek veya [ / ] ile anında genişletin',
        bodyEn: 'Hold Shift + Mouse Wheel (or press [ / ] or click Min / 2× / 4× / Rail) to grow/shrink widths live in both Wire mode and Select mode.',
        bodyTr: 'Hem Wire çiziminde hem Select (V) modunda Shift + Fare Tekerleği (veya [ / ] ya da Min/2×/4×/Rail) ile genişliği canlı değiştirin.',
      },
      {
        titleEn: 'Climb metal layers with PgUp / PgDn',
        titleTr: 'PgUp / PgDn ile otomatik Via atarak kat çıkın',
        bodyEn: 'Press PageUp while routing on Metal1 to automatically drop a DRC-clean Via12 elevator and continue on Metal2!',
        bodyTr: 'Metal1 çizerken PageUp’a bastığınızda otomatik olarak DRC’ye uygun Via12 bırakılır ve Metal2’den devam edilir!',
      },
    ],
    keyTakeawayEn:
      'Poly over N-Diff makes NMOS; Poly over P-Diff (inside N-Well) makes PMOS — and wide VDD/GND rails prevent IR voltage drop and electromigration failure.',
    keyTakeawayTr:
      'Poly + N-Diff kesişimi NMOS, N-Well içinde Poly + P-Diff kesişimi PMOS oluşturur; kalın VDD/GND baraları ise direnç düşümünü ve elektromigrasyon arızasını önler.',
    formulas: [
      {
        labelEn: 'Interconnect Resistance from Sheet Resistance',
        labelTr: 'Metal / Poly Hat Direnci',
        equation: 'R_wire = R_□ · (L / W)',
        meaningEn: 'Doubling wire width W cuts wire resistance and IR droop in half.',
        meaningTr: 'Yol genişliğini (W) iki katına çıkarmak direnci ve gerilim düşümünü yarıya indirir.',
      },
      {
        labelEn: 'Electromigration Current Limit',
        labelTr: 'Elektromigrasyon Akım Sınırı',
        equation: 'I_max = J_max · W · t_metal',
        meaningEn: 'High-current power buses must be wide so electron wind never wears away metal atoms.',
        meaningTr: 'Yüksek akımlı güç hatları, elektron rüzgarının metal atomlarını aşındırmaması için geniş çizilir.',
      },
    ],
    quiz: {
      questionEn: 'Which physical layer overlap automatically creates an NMOS transistor on silicon?',
      questionTr: 'Silikon yongada hangi iki katmanın üst üste gelmesi otomatik olarak NMOS transistör oluşturur?',
      optionsEn: [
        'Metal1 crossing Metal2',
        'Polysilicon crossing N+ Diffusion (outside N-Well)',
        'N-Well overlapping a P-Tap',
      ],
      optionsTr: [
        'Metal1 ile Metal2 kesişimi',
        'N-Well dışındaki N+ Difüzyon üzerinden Polysilicon geçmesi',
        'N-Well ile P-Tap çakışması',
      ],
      correctIdx: 1,
      explainEn: 'Correct! Polysilicon over N+ Diffusion forms a self-aligned NMOS gate channel automatically.',
      explainTr: 'Doğru! Polysilicon şeridinin N+ Difüzyon üzerinden geçtiği yerde kendi-hizalı NMOS kanalı oluşur.',
    },
  },

  // =========================================================================
  // CHAPTER 3 — FOUNDRY RULES: DRC, SCHEMATIC & LVS VERIFICATION
  // =========================================================================
  {
    id: 'drc-lvs',
    number: 3,
    readMins: 4,
    level: 'core',
    levelTagEn: 'Verification · DRC & LVS',
    levelTagTr: 'Doğrulama · DRC & LVS',
    titleEn: 'Foundry Rules: DRC, Schematic & LVS',
    titleTr: 'Üretim Kuralları: DRC, Şematik ve LVS',
    subtitleEn: 'How factories catch microscopic shorts, broken vias, and swapped wires before tape-out.',
    subtitleTr: 'Fabrikalar üretime geçmeden önce kısa devre, kopuk via ve yanlış bağlantıları nasıl yakalar?',
    diagramId: 'drc_lvs',
    diagramCaptionEn:
      'Left: DRC enforces lithography width, spacing & enclosure limits. Right: LVS proves your extracted silicon connectivity matches the reference schematic 1-to-1.',
    diagramCaptionTr:
      'Sol: DRC fotolitografi genişlik, aralık ve sarma kurallarını denetler. Sağ: LVS silikondan çıkarılan bağlantının referans şematikle birebir eşleştiğini kanıtlar.',
    analogyTitleEn: 'Building Code (DRC) vs. Architectural Blueprint Audit (LVS)',
    analogyTitleTr: 'İmar Yönetmeliği (DRC) vs. Proje Kontrolü (LVS)',
    analogyEn:
      'DRC (Design Rule Check) is the factory’s building code — verifying no wire is too thin to print or too close to a neighbor. LVS (Layout-vs-Schematic) compares the finished building’s rooms and plumbing against the architect’s schematic to guarantee you never accidentally swapped a pin or dropped a wire!',
    analogyTr:
      'DRC (Tasarım Kuralı Kontrolü), fabrikanın imar yönetmeliğidir — hiçbir hattın basılamayacak kadar ince veya komşusuna kısa devre yapacak kadar yakın olmadığını denetler. LVS ise bitmiş yapının tesisatını mimari şematikle karşılaştırarak yanlış bağlantı veya eksik tel kalmadığını kanıtlar!',
    actions: [
      {
        id: 'ch3-sch-editor',
        badge: 'SCHEMATIC',
        labelEn: 'Open Interactive Schematic Composer',
        labelTr: 'Etkileşimli Şematik Editörü Aç',
        descEn: 'Grab any vertical/horizontal wire segment and slide it left/right or up/down while pins stay glued!',
        descTr: 'Herhangi bir dikey/yatay tel parçasını tutup sağa/sola veya yukarı/aşağı bağlantılar kopmadan sürükleyin!',
        exampleId: 'cmos_inverter',
        openSchematicEditor: true,
      },
      {
        id: 'ch3-nand-drc',
        badge: 'DRC + LVS',
        labelEn: 'Inspect Live DRC & LVS on NAND2',
        labelTr: 'NAND2 Üzerinde DRC & LVS İncele',
        descEn: 'Loads the 4-transistor NAND2 gate and opens the real-time Foundry DRC & Auto-Fix inspector.',
        descTr: '4 transistörlü NAND2 kapısını yükler ve canlı Foundry DRC & Oto-Düzeltme panelini açar.',
        exampleId: 'cmos_nand2',
        rightTab: 'drc',
      },
    ],
    steps: [
      {
        titleEn: 'Drag schematic wires directly in Schematic Composer',
        titleTr: 'Şematik Editöründe telleri doğrudan sürükleyin',
        bodyEn: 'Hover any vertical segment (↔ cursor) or horizontal segment (↕ cursor) and drag it — pinned endpoints automatically insert clean orthogonal jogs!',
        bodyTr: 'Herhangi bir dikey (↔) veya yatay (↕) telin üzerine gelip sürükleyin — bağlı pinler otomatik temiz dik dirsek oluşturarak kopmadan kalır!',
      },
      {
        titleEn: 'Audit DRC rules & test 1-click Auto-Fix',
        titleTr: 'DRC kurallarını inceleyin & Oto-Düzeltmeyi görün',
        bodyEn: 'Switch to the DRC tab on the right: every rule (Min Width, Spacing, Contact Enclosure, Well Tap) updates live as you edit.',
        bodyTr: 'Sağdaki DRC sekmesinde Min Genişlik, Aralık, Kontak Çevresi ve Well Tap kurallarının çizimle eşzamanlı güncellendiğini görün.',
      },
      {
        titleEn: 'Verify LVS Clean ✓ match',
        titleTr: 'LVS Temiz ✓ eşleşmesini doğrulayın',
        bodyEn: 'Open the LVS tab to see graph isomorphism matching every extracted MOSFET W/L and net against your golden schematic.',
        bodyTr: 'LVS sekmesini açarak özütlenen her MOSFET’in W/L boyutlarının ve düğümlerinin referans şematikle eşleştiğini doğrulayın.',
      },
    ],
    keyTakeawayEn:
      '0 DRC errors only proves the fab can manufacture your shapes — you ALWAYS need LVS + SPICE to prove the chip implements the right circuit!',
    keyTakeawayTr:
      '0 DRC hatası yalnızca fabrikanın şekilleri basabileceğini kanıtlar — devrenin doğru bağlandığını ve çalıştığını kanıtlamak için LVS + SPICE şarttır!',
    formulas: [
      {
        labelEn: 'Rayleigh Lithographic Resolution Limit',
        labelTr: 'Rayleigh Fotolitografi Çözünürlük Sınırı',
        equation: 'CD_min = k_1 · (λ_light / NA)',
        meaningEn: 'Optical diffraction sets the minimum printable wire width and spacing on silicon wafers.',
        meaningTr: 'Işık kırınımı, silikon üzerine kopmadan veya birleşmeden basılabilecek en küçük boyutu belirler.',
      },
    ],
    quiz: {
      questionEn: 'If a layout passes DRC with 0 errors, does that guarantee the circuit works correctly?',
      questionTr: 'Bir çizimin 0 DRC hatası ile geçmesi devrenin doğru çalışacağını garanti eder mi?',
      optionsEn: [
        'Yes — 0 DRC errors means the logic is automatically valid',
        'No — DRC only checks manufacturing geometry; LVS and SPICE verify connectivity and electrical performance',
        'Yes, whenever VDD is on Metal1',
      ],
      optionsTr: [
        'Evet — 0 DRC hatası mantığın da doğru olduğu anlamına gelir',
        'Hayır — DRC yalnızca üretim geometrisini denetler; bağlantı ve çalışma için LVS ve SPICE gerekir',
        'Evet, VDD Metal1’de olduğu sürece yeterlidir',
      ],
      correctIdx: 1,
      explainEn: 'Exactly right! DRC = "printable?", LVS = "wired right?", SPICE = "fast & accurate enough?".',
      explainTr: 'Kesinlikle! DRC = "basılabilir mi?", LVS = "doğru bağlandı mı?", SPICE = "yeterince hızlı ve doğru mu?" sorularını yanıtlar.',
    },
  },

  // =========================================================================
  // CHAPTER 4 — DIGITAL CMOS: LOGIC GATES, DELAY, POWER & 6T SRAM
  // =========================================================================
  {
    id: 'digital-cmos',
    number: 4,
    readMins: 5,
    level: 'core',
    levelTagEn: 'Digital IC · Speed & Memory',
    levelTagTr: 'Sayısal IC · Hız & Bellek',
    titleEn: 'Digital CMOS: Logic Gates, Delay & 6T SRAM',
    titleTr: 'Sayısal CMOS: Mantık Kapıları, Gecikme & 6T SRAM',
    subtitleEn: 'Pull-up/pull-down duality, propagation delay, V_DD² dynamic power, and 6T memory bitcells.',
    subtitleTr: 'Seri-paralel ikilik kuralı, yayılım gecikmesi, V_DD² dinamik güç ve 6T SRAM bellek hücresi.',
    diagramId: 'digital_sram',
    diagramCaptionEn:
      'Left: Output capacitance creates propagation delay t_pd ≈ 0.69·R·C between IN and OUT. Right: 6T SRAM locks two inverters nose-to-tail to store 1 bit indefinitely.',
    diagramCaptionTr:
      'Sol: Çıkış kapasitansı IN ve OUT arasında t_pd ≈ 0.69·R·C gecikmesi yaratır. Sağ: 6T SRAM iki eviriciyi baş-kuyruk kilitleyerek 1 bit veriyi kalıcı saklar.',
    analogyTitleEn: 'Filling a Bucket Through Series vs. Parallel Hoses',
    analogyTitleTr: 'Seri ve Paralel Hortumlarla Kova Doldurmak',
    analogyEn:
      'Every logic output drives capacitance — like a small bucket filling to 1.8 V or draining to 0 V. Putting two NMOS switches in series (NAND2) doubles hose resistance so we widen them; putting two PMOS in parallel pulls up if EITHER input is low. Meanwhile, 6T SRAM locks two inverters in a feedback loop so they hold a 0 or 1 as long as power stays on!',
    analogyTr:
      'Her mantık kapısı bir kapasitansı (kovayı) 1.8 V’a doldurur veya 0 V’a boşaltır. İki NMOS’u seri bağlamak (NAND2) direnci iki katına çıkardığı için onları genişletiriz; paralel iki PMOS ise herhangi bir giriş 0 olduğunda çıkışı yukarı çeker. 6T SRAM ise iki eviriciyi döngüye kilitleyerek elektrik kesilmedikçe 1 bit veriyi saklar!',
    actions: [
      {
        id: 'ch4-nand2',
        badge: 'NAND2',
        labelEn: 'NAND2 Timing & Truth Table (.TRAN)',
        labelTr: 'NAND2 Zamanlama & Doğruluk (.TRAN)',
        descEn: 'Measure tpHL, tpLH, rise/fall times & energy/cycle on a 4-transistor CMOS NAND2 gate.',
        descTr: '4 transistörlü CMOS NAND2 kapısında tpHL, tpLH, yükseliş/düşüş süresi ve enerji/çevrim ölçün.',
        exampleId: 'cmos_nand2',
        rightTab: 'sim',
        spiceMode: 'tran',
      },
      {
        id: 'ch4-sram',
        badge: '6T SRAM',
        labelEn: '6-Transistor SRAM Memory Cell',
        labelTr: '6-Transistörlü SRAM Bellek Hücresi',
        descEn: 'Explore the symmetric cross-coupled bitcell used in every CPU L1/L2/L3 cache.',
        descTr: 'Her işlemcinin L1/L2/L3 önbelleğinde kullanılan simetrik çapraz bağlı SRAM hücresini inceleyin.',
        exampleId: 'sram_6t',
        rightTab: 'sim',
        spiceMode: 'dc',
      },
      {
        id: 'ch4-ring',
        badge: 'RING OSC',
        labelEn: '3-Stage CMOS Ring Oscillator',
        labelTr: '3-Katlı CMOS Halka Osilatör',
        descEn: 'Watch an odd loop of 3 inverters self-oscillate at f = 1 / (6 · t_pd)!',
        descTr: '3 eviricilik kapalı döngünün f = 1 / (6 · t_pd) frekansında kendi kendine salınımını izleyin!',
        exampleId: 'hier_ring_osc3',
        rightTab: 'sim',
        spiceMode: 'tran',
      },
    ],
    steps: [
      {
        titleEn: 'Inspect NAND2 timing in .TRAN',
        titleTr: 'NAND2 zamanlamasını .TRAN’da inceleyin',
        bodyEn: 'Confirm that Y drops to 0 V ONLY when both A = 1 and B = 1, and read tpHL, tpLH & Energy (fJ) from the SPICE cards.',
        bodyTr: 'Y çıkışının YALNIZCA A = 1 ve B = 1 olduğunda 0 V’a indiğini doğrulayıp tpHL, tpLH ve Enerji (fJ) değerlerini okuyun.',
      },
      {
        titleEn: 'Load 6T SRAM & check its symmetry',
        titleTr: '6T SRAM’i yükleyip simetrisini inceleyin',
        bodyEn: 'Notice the mirrored left/right inverter pair plus two NMOS access transistors controlled by Wordline (WL).',
        bodyTr: 'Aynalanmış sol/sağ evirici çiftini ve Wordline (WL) ile kontrol edilen iki erişim NMOS transistörünü görün.',
      },
      {
        titleEn: 'Run the 3-Stage Ring Oscillator',
        titleTr: '3-Katlı Halka Osilatörü çalıştırın',
        bodyEn: 'Because 3 inversions in a loop can never settle at a stable DC state, the circuit generates a free-running GHz clock!',
        bodyTr: 'Döngüdeki 3 evirici hiçbir sabit DC duruma yerleşemediği için devre kendi kendine GHz saat sinyali üretir!',
      },
    ],
    keyTakeawayEn:
      'PMOS holes move ~2–3× slower than NMOS electrons, so widening PMOS balances speed — and dynamic power scales quadratically with V_DD².',
    keyTakeawayTr:
      'PMOS boşlukları NMOS elektronlarından ~2–3 kat yavaş olduğu için PMOS genişletilerek hız dengelenir; dinamik güç ise V_DD² ile büyür.',
    formulas: [
      {
        labelEn: 'CMOS Propagation Delay',
        labelTr: 'CMOS Yayılım Gecikmesi',
        equation: 't_pd ≈ 0.69 · R_on · (C_int + C_par + C_load)',
        meaningEn: 'Total delay equals transistor on-resistance times intrinsic + layout wire PEX + load capacitance.',
        meaningTr: 'Gecikme, iletim direnci ile transistör + serim parazit + yük kapasitansları toplamının çarpımıdır.',
      },
      {
        labelEn: 'Dynamic Switching Power',
        labelTr: 'Dinamik Anahtarlama Gücü',
        equation: 'P_dyn = α · C_tot · V_DD² · f_clk',
        meaningEn: 'Dropping supply voltage by just 20% cuts dynamic switching power by 36%!',
        meaningTr: 'Besleme voltajını yalnızca %20 düşürmek dinamik anahtarlama gücünü %36 azaltır!',
      },
    ],
    quiz: {
      questionEn: 'Why is the PMOS transistor in a symmetric CMOS inverter drawn ~2× wider than the NMOS?',
      questionTr: 'Simetrik bir CMOS eviricide PMOS transistör neden genellikle NMOS’tan ~2 kat geniş çizilir?',
      optionsEn: [
        'For purely cosmetic symmetry',
        'To compensate for lower hole mobility (μ_p < μ_n) so pull-up and pull-down speeds match',
        'Because PMOS cannot conduct DC current otherwise',
      ],
      optionsTr: [
        'Yalnızca görsel simetri için',
        'Düşük boşluk hareketliliğini (μ_p < μ_n) telafi edip yükseliş ve düşüş hızlarını eşitlemek için',
        'Aksi halde PMOS hiç akım iletemediği için',
      ],
      correctIdx: 1,
      explainEn: 'Bullseye! Widening W_p compensates for lower hole mobility, centering V_M ≈ VDD/2 and equalizing rise/fall times.',
      explainTr: 'Tam isabet! W_p’yi büyütmek düşük boşluk hareketliliğini dengeler, V_M ≈ VDD/2 merkezini ve eşit hızı sağlar.',
    },
  },

  // =========================================================================
  // CHAPTER 5 — ANALOG IC: CURRENT MIRRORS, DIFF PAIRS & MILLER OP-AMPS
  // =========================================================================
  {
    id: 'analog-ic',
    number: 5,
    readMins: 5,
    level: 'analog',
    levelTagEn: 'Analog IC · Razavi Classics',
    levelTagTr: 'Analog IC · Razavi Klasikleri',
    titleEn: 'Analog ICs: Mirrors, Diff Pairs & Miller Op-Amps',
    titleTr: 'Analog IC: Akım Aynaları, Fark Çifti & Miller Op-Amp',
    subtitleEn: 'Biasing in Saturation, gm·ro voltage gain, and Miller pole-splitting frequency compensation.',
    subtitleTr: 'Doyumda kutuplama, gm·ro gerilim kazancı ve Miller kutup-ayırma frekans kompanzasyonu.',
    diagramId: 'analog_opamp',
    diagramCaptionEn:
      'Two-Stage Miller CMOS Op-Amp: Stage 1 (5T Differential Pair OTA) provides ~37 dB gain, Stage 2 (Common-Source) pushes total DC gain > 65 dB, and C_C + R_Z stabilize Phase Margin ≥ 60°.',
    diagramCaptionTr:
      'İki Katlı Miller CMOS Op-Amp: 1. Kat (5T Fark OTA) ~37 dB kazanç verir, 2. Kat (Common-Source) toplam DC kazancı > 65 dB’ye çıkarır; C_C + R_Z Faz Payını ≥ 60° yapar.',
    analogyTitleEn: 'From Binary Light Switch to Precision Studio Amplifier',
    analogyTitleTr: 'Aç/Kapa Anahtardan Hassas Stüdyo Amplifikatörüne',
    analogyEn:
      'Analog transistors never slam fully OFF or ON — they balance gently in Saturation so a 1 mV audio or sensor whisper at the gate becomes a clean 100 mV copy at the output! A Current Mirror photocopies a reference current accurately across the chip, and a Differential Pair amplifies ONLY the difference (VIP − VIN) while rejecting power-supply hum.',
    analogyTr:
      'Analog transistörler tamamen açılıp kapanmaz; Doyum (Saturation) bölgesinde dengede tutularak kapıdaki 1 mV’luk fısıltıyı çıkışta tertemiz 100 mV’a yükseltirler! Akım Aynası referans akımı hassas oranla kopyalar; Fark Çifti ise yalnızca (VIP − VIN) farkını büyütüp besleme gürültüsünü bastırır.',
    actions: [
      {
        id: 'ch5-mirror',
        badge: '1:2 MIRROR',
        labelEn: '1:2 Matched Current Mirror (.TRAN)',
        labelTr: '1:2 Eşleşmiş Akım Aynası (.TRAN)',
        descEn: 'Verify live I_OUT ≈ 2× I_REF ratio and slide the pull-up load resistor R_L.',
        descTr: 'Canlı I_OUT ≈ 2× I_REF oranını doğrulayın ve R_L yük direncini sürgüyle değiştirin.',
        exampleId: 'current_mirror_1to2',
        rightTab: 'sim',
        spiceMode: 'tran',
      },
      {
        id: 'ch5-ota',
        badge: '5T OTA',
        labelEn: '5T Differential Pair OTA (.AC Bode)',
        labelTr: '5T Fark Çifti OTA (.AC Bode)',
        descEn: 'Inspect single-stage ~37 dB DC gain, bandwidth, and Pre vs Post-Layout PEX roll-off.',
        descTr: 'Tek katlı ~37 dB DC kazancı, bant genişliğini ve Pre/Post-Layout PEX farkını inceleyin.',
        exampleId: 'ota_5t_diff',
        rightTab: 'sim',
        spiceMode: 'ac',
      },
      {
        id: 'ch5-miller',
        badge: '68 dB OP-AMP',
        labelEn: '2-Stage Miller Op-Amp (.AC Phase Margin)',
        labelTr: '2-Katlı Miller Op-Amp (.AC Faz Payı)',
        descEn: 'Watch >65 dB DC gain and tune live Miller C_C & nulling R_Z sliders to stabilize Phase Margin!',
        descTr: '>65 dB DC kazancı görün ve canlı Miller C_C / R_Z sürgüleriyle Faz Payını dengeleyin!',
        exampleId: 'miller_opamp_2stg',
        rightTab: 'sim',
        spiceMode: 'ac',
      },
    ],
    steps: [
      {
        titleEn: 'Verify the 1:2 Current Mirror ratio',
        titleTr: '1:2 Akım Aynası oranını doğrulayın',
        bodyEn: 'Launch the Current Mirror and check the live SPICE banner: two parallel output fingers copy 2.0× the reference current!',
        bodyTr: 'Akım Aynasını başlatın ve canlı SPICE kutusunda iki paralel çıkış parmağının referans akımı tam 2.0× kopyaladığını görün!',
      },
      {
        titleEn: 'Compare 5T OTA vs 2-Stage Miller Op-Amp in .AC',
        titleTr: '.AC Bode’da 5T OTA ile Miller Op-Amp’ı kıyaslayın',
        bodyEn: 'Notice how cascading Stage 2 jumps DC gain from ~37 dB to ~68 dB while Miller C_C splits the poles cleanly.',
        bodyTr: '2. kat eklendiğinde DC kazancın ~37 dB’den ~68 dB’ye sıçradığını ve Miller C_C’nin kutupları nasıl ayırdığını izleyin.',
      },
      {
        titleEn: 'Test Unity-Gain Buffer stability in .TRAN',
        titleTr: '.TRAN’da Birim Kazanç Tampon kararlılığını deneyin',
        bodyEn: 'Switch to .TRAN on the Miller Op-Amp and toggle "Unity-Gain Buffer (VOUT→VIN)" to see clean voltage following without ringing!',
        bodyTr: 'Miller Op-Amp’ta .TRAN sekmesine geçip "Birim Kazanç Tampon" düğmesini açın ve çınlamasız sinyal takibini görün!',
      },
    ],
    keyTakeawayEn:
      'Target Phase Margin ≥ 60° at the Unity-Gain Bandwidth (UGBW) using Miller C_C and nulling resistor R_Z = 1/g_m2 so closed-loop feedback never oscillates.',
    keyTakeawayTr:
      'Kapalı çevrim geri beslemenin salınıma girmemesi için Miller C_C ve sıfır iptal direnci R_Z = 1/g_m2 ile UGBW’de Faz Payını ≥ 60° hedefleyin.',
    formulas: [
      {
        labelEn: 'Intrinsic Small-Signal Gain',
        labelTr: 'Küçük Sinyal Gerilim Kazancı',
        equation: 'A_v0 = −g_m · (r_on ∥ r_op),    g_m = √(2 · μ · C_ox · (W/L) · I_D)',
        meaningEn: 'Increasing bias current or W/L raises transconductance g_m; longer L boosts output resistance r_o.',
        meaningTr: 'Kutuplama akımı veya W/L artınca g_m büyür; daha uzun kanal L ise çıkış direnci r_o’yu yükseltir.',
      },
      {
        labelEn: 'Miller Pole-Splitting & Nulling Resistor',
        labelTr: 'Miller Kutup Ayrılması ve R_Z',
        equation: 'ω_p1 ≈ 1 / (R_1 · g_m2 · R_2 · C_C),    R_Z = 1 / g_m2',
        meaningEn: 'C_C separates the two poles while R_Z cancels the phase-degrading right-half-plane zero.',
        meaningTr: 'C_C iki kutbu birbirinden uzaklaştırır; R_Z ise fazı bozan sağ-yarı-düzlem sıfırını yok eder.',
      },
    ],
    quiz: {
      questionEn: 'Why do designers add Miller capacitor C_C across Stage 2 of a Two-Stage Op-Amp?',
      questionTr: 'İki Katlı bir Op-Amp’ta 2. kat üzerine neden Miller kompanzasyon kapasitansı C_C eklenir?',
      optionsEn: [
        'To double DC power consumption',
        'To split the dominant and non-dominant poles apart, raising Phase Margin for stable feedback',
        'To block DC supply voltage from reaching VDD',
      ],
      optionsTr: [
        'DC güç tüketimini ikiye katlamak için',
        'Baskın ve ikinci kutupları ayırıp Faz Payını yükselterek kararlı geri besleme sağlamak için',
        'VDD beslemesini kesmek için',
      ],
      correctIdx: 1,
      explainEn: 'Spot on! Without Miller pole-splitting, two high-impedance stages accumulate 180° lag before 0 dB and oscillate.',
      explainTr: 'Harika! Miller kutup ayrılması olmadan iki yüksek empedanslı kat 0 dB’den önce 180° faz kaydırır ve salınıma girer.',
    },
  },

  // =========================================================================
  // CHAPTER 6 — SPICE SIGN-OFF: PEX, PVT CORNERS & MONTE CARLO
  // =========================================================================
  {
    id: 'spice-pvt-mc',
    number: 6,
    readMins: 5,
    level: 'analog',
    levelTagEn: 'Sign-Off · Yield & Corners',
    levelTagTr: 'Sign-Off · Köşe & Verim',
    titleEn: 'SPICE Sign-Off: PEX, PVT Corners & Monte Carlo',
    titleTr: 'SPICE Doğrulama: Parazit (PEX), PVT Köşeleri & Monte Carlo',
    subtitleEn: 'Guaranteeing silicon yield across −40 °C to +125 °C, wafer corners, and atomic mismatch.',
    subtitleTr: '−40 °C ile +125 °C arasında, üretim köşelerinde ve atomik uyumsuzluklarda çip verimini garantilemek.',
    diagramId: 'pvt_pex_mc',
    diagramCaptionEn:
      'Left: 5-Corner PVT Matrix (FF/TT/SS/SF/FS + ±10% VDD + Temp) bounds worst-case speed and power. Right: Pelgrom Monte Carlo simulates hundreds of wafers to measure input offset σ(V_OS).',
    diagramCaptionTr:
      'Sol: 5-Köşe PVT Matrisi en yavaş ve en yüksek güç sınırlarını çıkarır. Sağ: Pelgrom Monte Carlo yüzlerce çip üreterek giriş ofseti dağılımını σ(V_OS) hesaplar.',
    analogyTitleEn: 'Crash-Testing a Car in Blizzard, Desert & Factory Tolerance',
    analogyTitleTr: 'Otomobili Karda, Çölde ve Fabrika Toleranslarında Test Etmek',
    analogyEn:
      'Textbook schematics pretend every transistor is an exact clone at 27 °C with weightless wires. Real silicon suffers interconnect RC parasitics (PEX), faster/slower factory lots (FF vs SS), supply droop (±10% VDD), extreme temperatures, and random dopant atom variations between neighbor transistors (Pelgrom Mismatch)!',
    analogyTr:
      'Kağıt üzerindeki şematikler tüm transistörlerin 27 °C’de ikiz ve hatların parazitsiz olduğunu varsayar. Gerçek silikonda ise hat kapasitans/direnci (PEX), hızlı/yavaş fabrika partileri (FF/SS), ±%10 besleme sapması, sıcaklık uçları ve yan yana iki transistörde atomik sapmalar (Pelgrom) vardır!',
    actions: [
      {
        id: 'ch6-pvt',
        badge: '5-CORNER PVT',
        labelEn: '5-Corner PVT Matrix (Inverter)',
        labelTr: '5-Köşe PVT Matrisi (Inverter)',
        descEn: 'Compare TT, FF, SS, SF, FS switching thresholds, propagation delay & power across temp/VDD.',
        descTr: 'TT, FF, SS, SF, FS köşelerinde eşik voltajı V_M, gecikme t_pd ve güç değişimini karşılaştırın.',
        exampleId: 'cmos_inverter',
        rightTab: 'sim',
        spiceMode: 'pvt',
      },
      {
        id: 'ch6-mc',
        badge: 'MONTE CARLO',
        labelEn: 'Pelgrom Monte Carlo & C_cc (5T OTA)',
        labelTr: 'Pelgrom Monte Carlo & C_cc (5T OTA)',
        descEn: 'Run N=100..500 statistical mismatch trials + inspect coupled lateral wire capacitance C_cc.',
        descTr: 'N=100..500 istatistiksel uyumsuzluk deneyi çalıştırın ve yan kuplaj kapasitansı C_cc’yi görün.',
        exampleId: 'ota_5t_diff',
        rightTab: 'sim',
        spiceMode: 'mc',
      },
      {
        id: 'ch6-dc',
        badge: '.DC VTC',
        labelEn: 'DC Transfer Curve & Noise Margins',
        labelTr: 'DC VTC Eğrisi & Gürültü Marjları',
        descEn: 'Read exact NML, NMH, switching point V_M and peak inverter voltage gain.',
        descTr: 'Kesin NML, NMH gürültü marjlarını, anahtarlama noktası V_M’i ve tepe kazancı ölçün.',
        exampleId: 'cmos_inverter',
        rightTab: 'sim',
        spiceMode: 'dc',
      },
    ],
    steps: [
      {
        titleEn: 'Stress-test all 5 PVT corners',
        titleTr: '5 PVT köşesinde stres testi yapın',
        bodyEn: 'Launch PVT above and notice SS + low VDD gives worst-case delay while FF + high VDD draws peak power.',
        bodyTr: 'PVT’yi başlatın; SS + düşük VDD’nin en yavaş köşeyi, FF + yüksek VDD’nin en yüksek gücü verdiğini görün.',
      },
      {
        titleEn: 'Run Pelgrom Monte Carlo (.MC) on 5T OTA',
        titleTr: '5T OTA üzerinde Monte Carlo (.MC) çalıştırın',
        bodyEn: 'Examine the Gaussian V_OS histogram and check the Coupled PEX table for aggressor-victim crosstalk capacitances (C_cc).',
        bodyTr: 'Gauss V_OS ofset histogramını ve alttaki Kuplaj PEX tablosundaki hatlar arası C_cc değerlerini inceleyin.',
      },
    ],
    keyTakeawayEn:
      'Pelgrom’s Law proves random mismatch shrinks as 1/√(W·L) — cutting offset σ in half requires 4× larger gate area plus Common-Centroid matching.',
    keyTakeawayTr:
      'Pelgrom Yasasına göre rastgele uyumsuzluk 1/√(W·L) ile azalır — ofset σ’yı yarıya indirmek 4× kapı alanı ve Common-Centroid yerleşim gerektirir.',
    formulas: [
      {
        labelEn: 'Pelgrom’s Mismatch Law',
        labelTr: 'Pelgrom Uyumsuzluk Yasası',
        equation: 'σ(ΔV_th) = A_VT / √(W · L)',
        meaningEn: 'Random atomic dopant fluctuations average out over larger gate areas (W·L).',
        meaningTr: 'Rastgele atomik katkı dalgalanmaları daha büyük kapı alanlarında (W·L) birbirini dengeler.',
      },
      {
        labelEn: 'Digital Noise Margins',
        labelTr: 'Sayısal Gürültü Marjları',
        equation: 'NM_L = V_IL − V_OL,    NM_H = V_OH − V_IH',
        meaningEn: 'Maximum unwanted voltage spike a gate input tolerates before flipping falsely.',
        meaningTr: 'Bir kapı girişinin yanlış tetiklenmeden dayanabileceği maksimum gürültü genliğidir.',
      },
    ],
    quiz: {
      questionEn: 'To cut threshold mismatch σ(ΔV_th) in half, how much larger must gate area (W·L) be?',
      questionTr: 'Eşik uyumsuzluğunu σ(ΔV_th) yarıya indirmek için kapı alanı (W·L) kaç kat büyütülmelidir?',
      optionsEn: ['2× larger', '4× larger', 'Half as large'],
      optionsTr: ['2 kat büyük', '4 kat büyük', 'Yarı yarıya küçük'],
      correctIdx: 1,
      explainEn: 'Correct! Since σ ∝ 1/√(W·L), cutting σ by 2× requires √4 = 2 → 4× the silicon gate area!',
      explainTr: 'Doğru! σ ∝ 1/√(W·L) olduğundan σ’yı yarıya indirmek için 4 kat kapı alanı gerekir!',
    },
  },

  // =========================================================================
  // CHAPTER 7 — RFIC & NOISE: S-PARAMS, SMITH CHART, Z-PARAMS & .NOISE
  // =========================================================================
  {
    id: 'rf-noise',
    number: 7,
    readMins: 6,
    level: 'pro',
    levelTagEn: 'RFIC & Noise · Pro Lab',
    levelTagTr: 'RFIC & Gürültü · Pro Lab',
    titleEn: 'RFIC & Noise: S-Params, Smith Chart, Z-Params & .NOISE',
    titleTr: 'RFIC & Gürültü: S-Parametre, Smith, Z-Parametre & .NOISE',
    subtitleEn: 'True 2-port complex MNA scattering/impedance matrices and Adjoint-MNA thermal + 1/f noise.',
    subtitleTr: 'Gerçek 2-port karmaşık MNA saçılma/empedans matrisleri ve Adjoint-MNA termal + 1/f gürültü.',
    diagramId: 'rf_noise',
    diagramCaptionEn:
      'Left: Capacitive MOSFET gate S₁₁ sweeps clockwise inside the Smith Chart as frequency rises. Right: Log-log noise PSD transitions from 1/f flicker slope across corner f_c onto the flat 4k_BTγ/g_m thermal floor.',
    diagramCaptionTr:
      'Sol: Kapasitif MOSFET kapısı S₁₁ frekans arttıkça Smith çemberinde saat yönünde ilerler. Sağ: Log-log gürültü PSD eğrisi f_c köşe frekansından geçerek 1/f eğiminden düz termal tabana iner.',
    analogyTitleEn: 'Wave Echoes in a Canyon (S-Params) & Whispering Over Static (.NOISE)',
    analogyTitleTr: 'Kanyondaki Yankılar (S-Parametre) ve Arka Plan Hışırtısı (.NOISE)',
    analogyEn:
      'At GHz speeds, circuits behave like wave pipes: S₁₁ measures how much wave bounces back (reflection), S₂₁ measures forward power gain, and the Smith Chart acts as an impedance compass. Meanwhile, thermal electron jitter (4kTγgm) creates flat white hiss and silicon-oxide interface traps add low-frequency 1/f rumble that sets your chip’s Noise Figure (NF)!',
    analogyTr:
      'GHz hızlarda devreler dalga borusu gibi davranır: S₁₁ geri yansıyan dalgayı, S₂₁ ileri güç kazancını ölçer ve Smith Diyagramı empedans pusulası görevi görür. Aynı anda elektronların ısıl titreşimi (4kTγgm) düz beyaz hışırtı, oksit arayüz tuzakları ise düşük frekanslı 1/f gürültüsü üreterek çipin Gürültü Faktörünü (NF) belirler!',
    actions: [
      {
        id: 'ch7-sparam',
        badge: 'S-PARAM + SMITH',
        labelEn: '2-Port S-Params & Smith Chart (5T OTA)',
        labelTr: '2-Port S-Parametre & Smith (5T OTA)',
        descEn: 'Full MNA S11/S21/S12/S22, Smith Chart, Rollett K & μ, f_T/f_max, and Touchstone .s2p export!',
        descTr: 'Gerçek MNA S11/S21/S12/S22, Smith Diyagramı, Rollett K & μ, f_T/f_max ve Touchstone .s2p!',
        exampleId: 'ota_5t_diff',
        rightTab: 'sim',
        spiceMode: 'sparam',
      },
      {
        id: 'ch7-zparam',
        badge: 'Z-MATRIX',
        labelEn: 'Open-Circuit Z-Parameters (Current Mirror)',
        labelTr: 'Açık-Devre Z-Parametreleri (Akım Aynası)',
        descEn: 'Read exact Z11 ≈ 1/g_m input impedance and Z22 ≈ R_L ∥ r_o output impedance across frequency.',
        descTr: 'Diyot bağlı Z11 ≈ 1/g_m giriş empedansı ile Z22 ≈ R_L ∥ r_o çıkış empedansını inceleyin.',
        exampleId: 'current_mirror_1to2',
        rightTab: 'sim',
        spiceMode: 'zparam',
      },
      {
        id: 'ch7-noise',
        badge: 'ADJOINT .NOISE',
        labelEn: 'Adjoint-MNA .NOISE & Device Breakdown (Op-Amp)',
        labelTr: 'Adjoint-MNA .NOISE & Eleman Dağılımı (Op-Amp)',
        descEn: 'Thermal + 1/f PSD, corner f_c, IEEE Noise Figure, temp slider & per-MOSFET % noise table!',
        descTr: 'Termal + 1/f PSD, f_c köşesi, IEEE NF, sıcaklık sürgüsü ve transistör bazlı % gürültü tablosu!',
        exampleId: 'miller_opamp_2stg',
        rightTab: 'sim',
        spiceMode: 'noise',
      },
      {
        id: 'ch7-em-studio',
        badge: 'EM STUDIO ↗',
        labelEn: 'Explore Waves, Antennas & 50 Ω VNA in EM Studio',
        labelTr: 'EM Studio’da Dalga, Anten & 50 Ω VNA Keşfet',
        descEn: 'Want to see S₁₁, S₂₁ and the Smith Chart on real 2D/3D electromagnetic waves, waveguides & PCB antennas? Opens companion EEENHUB EM Studio in a new tab!',
        descTr: 'S₁₁, S₂₁ ve Smith Diyagramını gerçek 2B/3B elektromanyetik dalgalar, dalga kılavuzları ve PCB antenleri üzerinde canlı görmek için kardeş EEENHUB EM Studio’yu yeni sekmede açın!',
        externalHref: '../em/',
      },
    ],
    steps: [
      {
        titleEn: 'Explore S-Params & Smith Chart on 5T OTA',
        titleTr: '5T OTA üzerinde S-Parametre & Smith’i keşfedin',
        bodyEn: 'Hover across frequency to watch S₁₁ & S₂₂ sweep live on the Smith Chart, toggle Z₀ (50 Ω → 1 kΩ), and export a real .s2p Touchstone file.',
        bodyTr: 'Frekans üzerinde gezinip Smith çemberinde S₁₁ & S₂₂’yi izleyin, Z₀’ı (50 Ω → 1 kΩ) değiştirin ve gerçek .s2p indirin.',
      },
      {
        titleEn: 'Inspect Z11 / Z22 Phase in Z-Param',
        titleTr: 'Z-Param’da Z11 / Z22 empedans fazını okuyun',
        bodyEn: 'A capacitive MOSFET gate sits near −90° phase while a resistive diode-connected mirror input sits near 0°!',
        bodyTr: 'Kapasitif MOSFET kapısının −90° fazda, diyot bağlı akım aynası girişinin ise 0° (dirençsel) fazda olduğunu görün!',
      },
      {
        titleEn: 'Slide Temperature & click MOSFETs in .NOISE',
        titleTr: '.NOISE’ta Sıcaklığı kaydırın & MOSFET’lere tıklayın',
        bodyEn: 'Drag Temp from −40 °C to +125 °C to see thermal noise rise, and click M1/M3 in the Per-Device table to highlight the dominant noise sources on the silicon layout!',
        bodyTr: 'Sıcaklığı −40 °C’den +125 °C’ye kaydırarak termal tabanın yükselişini izleyin; alttaki tabloda M1/M3’e tıklayıp baskın gürültü kaynaklarını 2B çizimde aydınlatın!',
      },
    ],
    keyTakeawayEn:
      'Higher g_m reduces white thermal noise, larger gate area (W·L) reduces 1/f flicker noise & lowers f_c, and PMOS has ~5× lower 1/f noise than NMOS.',
    keyTakeawayTr:
      'Yüksek g_m beyaz termal gürültüyü azaltır; büyük kapı alanı (W·L) 1/f kırpışma gürültüsünü ve f_c’yi düşürür; PMOS ise NMOS’tan ~5 kat daha sessizdir.',
    formulas: [
      {
        labelEn: '2-Port S ↔ Z Transform & Rollett Stability K',
        labelTr: '2-Port S ↔ Z Dönüşümü ve Rollett Kararlılık K',
        equation: 'S = (Z − Z₀I)(Z + Z₀I)⁻¹,    K = (1 − |S₁₁|² − |S₂₂|² + |Δ|²) / (2|S₁₂S₂₁|)',
        meaningEn: 'Unconditionally stable across all passive source/load terminations whenever K > 1 and |Δ| < 1 (μ > 1).',
        meaningTr: 'K > 1 ve |Δ| < 1 (eşdeğer μ > 1) sağlandığında devre tüm pasif yüklerde koşulsuz kararlıdır.',
      },
      {
        labelEn: 'MOSFET Input-Referred Noise & IEEE Noise Figure',
        labelTr: 'MOSFET Giriş Gürültüsü ve IEEE Gürültü Faktörü',
        equation: 'v²_n,in(f) = 4k_BTγ / g_m + K_F / (C_ox·W·L·f),    NF = 10·log₁₀(1 + S_ckt / S_Rs,290K)',
        meaningEn: 'Exact Adjoint-MNA propagates every device’s thermal, 1/f, poly gate R_g, and layout wire noise independently.',
        meaningTr: 'Tam Adjoint-MNA her elemanın termal, 1/f, poly gate R_g ve hat gürültüsünü çıkışa bağımsız olarak taşır.',
      },
    ],
    quiz: {
      questionEn: 'Which design choice lowers a MOSFET’s 1/f flicker noise AND pushes corner frequency f_c down?',
      questionTr: 'Hangi tasarım seçimi bir MOSFET’in 1/f kırpışma gürültüsünü azaltır ve köşe frekansı f_c’yi aşağı çeker?',
      optionsEn: [
        'Shrinking W and L to minimum size',
        'Increasing gate area (W · L) — and using PMOS input devices where suitable',
        'Heating the chip to +125 °C',
      ],
      optionsTr: [
        'W ve L boyutlarını en aza indirmek',
        'Kapı alanını (W · L) büyütmek — ve uygun yerlerde PMOS giriş transistörü kullanmak',
        'Çipi +125 °C’ye ısıtmak',
      ],
      correctIdx: 1,
      explainEn: 'Nailed it! 1/f noise scales inversely with gate area W·L, and PMOS exhibits ~5× lower K_F than NMOS.',
      explainTr: 'Mükemmel! 1/f gürültüsü W·L kapı alanıyla ters orantılıdır ve PMOS, NMOS’tan ~5 kat daha düşük K_F’ye sahiptir.',
    },
  },

  // =========================================================================
  // CHAPTER 8 — FULL-CHIP INTEGRATION: HIERARCHY, RISC ALU & GDSII TAPE-OUT
  // =========================================================================
  {
    id: 'tapeout-soc',
    number: 8,
    readMins: 5,
    level: 'pro',
    levelTagEn: 'Tape-Out · Full Chip',
    levelTagTr: 'Tape-Out · Tam Çip',
    titleEn: 'Full-Chip Integration: Hierarchy, RISC ALU & Tape-Out',
    titleTr: 'Tam Çip Entegrasyonu: Hiyerarşi, RISC ALU & GDSII Tape-Out',
    subtitleEn: 'From standard cells to a 4-bit CPU ALU, ESD pad-ring, binary GDSII (.gds), and QFN package.',
    subtitleTr: 'Standart hücrelerden 4-bit CPU ALU’ya, ESD pad halkasına, ikili GDSII (.gds) ve QFN pakete yolculuk.',
    diagramId: 'soc_tapeout',
    diagramCaptionEn:
      'Full-Chip Silicon Die: Hierarchical 4-bit RISC ALU core surrounded by wide VDD/GND Power Rings, ESD Bond Pads, Gold Wirebonds, and QFN package leads.',
    diagramCaptionTr:
      'Tam Çip Silikon Zarı: Kalın VDD/GND Güç Halkaları, ESD Bond Pad’ler, Altın Teller ve QFN paket bacaklarıyla çevrili hiyerarşik 4-bit RISC ALU çekirdeği.',
    analogyTitleEn: 'From Reusable LEGO Bricks to a Sealed Silicon Fortress',
    analogyTitleTr: 'LEGO Bloklarından Mühürlü Silikon Kaleye',
    analogyEn:
      'Nobody draws a billion-transistor processor box by box! Engineers build reusable sub-cells (Inverter → Full Adder → 4-Bit RISC CPU ALU), surround the core with wide metal Power Rings and lightning-rod ESD Bond Pads, seal the masks into binary GDSII (.gds), and bond gold wires inside a real JEDEC IC package!',
    analogyTr:
      'Kimse milyar transistörlü bir işlemciyi tek tek kutu çizerek yapmaz! Mühendisler yeniden kullanılabilir alt hücreler (Inverter → Full Adder → 4-Bit RISC ALU) tasarlar; çekirdeği kalın Güç Halkaları ve yıldırımsavar ESD Bond Pad’lerle çevreleyip ikili GDSII (.gds) olarak fabrikaya yollar ve altın tellerle JEDEC paketine bağlar!',
    actions: [
      {
        id: 'ch8-alu4',
        badge: '4-BIT CPU ALU',
        labelEn: '4-Bit RISC CPU ALU Core',
        labelTr: '4-Bit RISC CPU ALU Çekirdeği',
        descEn: 'Explore hierarchical multi-cell CPU arithmetic logic (ADD / SUB / AND / XOR) in real silicon!',
        descTr: 'Gerçek silikonda hiyerarşik çok hücreli 4-bit CPU aritmetik mantık birimini (ADD/SUB/AND/XOR) keşfedin!',
        exampleId: 'alu4_risc_core',
        rightTab: 'mosfets',
      },
      {
        id: 'ch8-soc',
        badge: 'PAD-RING SoC',
        labelEn: 'Full-Chip Pad-Ring SoC',
        labelTr: 'Tam-Çip Pad-Ring SoC',
        descEn: 'Inspect top-level ESD bond pads, perimeter VDD/GND power rings, and core-to-pad routing.',
        descTr: 'Üst seviye ESD bond pedlerini, çevre VDD/GND güç halkalarını ve çekirdek bağlantılarını inceleyin.',
        exampleId: 'soc_pad_ring_chip',
        rightTab: 'drc',
      },
      {
        id: 'ch8-pkg',
        badge: 'JEDEC + PCB',
        labelEn: 'Full-Chip JEDEC Package & FR-4 PCB',
        labelTr: 'JEDEC Paket & 4-Katman FR-4 PCB',
        descEn: 'View your silicon die bonded with gold wires inside QFN / SOIC / DIP and on a 4-layer FR-4 PCB!',
        descTr: 'Çipinizi altın tellerle QFN / SOIC / DIP paketi içinde ve 4 katmanlı FR-4 PCB kartında görün!',
        exampleId: 'soc_pad_ring_chip',
        openChipPackage: true,
      },
    ],
    steps: [
      {
        titleEn: 'Inspect the 4-Bit RISC ALU Hierarchy',
        titleTr: '4-Bit RISC ALU Hiyerarşisini inceleyin',
        bodyEn: 'Launch the ALU Core and click subcells on the canvas — notice how clean modular instances assemble a real processor datapath.',
        bodyTr: 'ALU Çekirdeğini başlatın ve modüler alt hücrelerin gerçek bir işlemci veri yolunu nasıl oluşturduğunu görün.',
      },
      {
        titleEn: 'Inspect ESD Pads & JEDEC Wirebonds',
        titleTr: 'ESD Pedlerini & Altın Telleri inceleyin',
        bodyEn: 'Launch the JEDEC Package view to switch between QFN, SOIC, DIP, and the 4-Layer FR-4 Evaluation Board.',
        bodyTr: 'JEDEC Paket görünümünü açarak QFN, SOIC, DIP paketleri ve 4-Katmanlı FR-4 Değerlendirme Kartı arasında geçiş yapın.',
      },
      {
        titleEn: 'Export binary GDSII (.gds) for Tape-Out!',
        titleTr: 'Tape-Out için ikili GDSII (.gds) indirin!',
        bodyEn: 'Open File → Export GDSII (.gds) to download an industry-standard binary layout ready for KLayout, Magic, or open-source shuttles!',
        bodyTr: 'Dosya → GDSII İndir (.gds) ile KLayout, Magic veya açık kaynaklı üretim servislerine hazır gerçek üretim dosyanızı indirin!',
      },
    ],
    foundryRealities: [
      {
        badge: 'CMP DUMMY FILL',
        titleEn: 'Mandatory Dummy Metal & Poly Fill (20%–70% Density Rule)',
        titleTr: 'Zorunlu Dummy Metal & Poly Dolgu (%20–%70 Yoğunluk Kuralı)',
        bodyEn: 'Real foundries reject sparse layouts! Because spinning Chemical-Mechanical Polishing (CMP) pads unevenly dish and erode empty dielectric areas, every metal and poly layer must meet strict local density windows (typically 20%–70% per 100×100 µm tile) by filling empty silicon with electrically floating Dummy Metal squares.',
        bodyTr: 'Gerçek fabrikalar boşluklu çizimleri reddeder! Dönen CMP parlatma pedi boş kalan alanlarda bakır ve oksidi eşitsiz aşındırıp çanaklaştırdığı (dishing/erosion) için her metal ve poly katmanında lokal %20–%70 yoğunluk şartı vardır; boş alanlara zorla yüzer Dummy Metal karoları döşenir.',
      },
      {
        badge: 'NO-FILL BLOCKERS',
        titleEn: 'Special Fill-Exclusion ("No-Fill") Layers for RF & Analog',
        titleTr: 'RF & Hassas Analog İçin Özel "No-Fill" (Dolgu Yasak) Katmanları',
        bodyEn: 'Auto-generated dummy metal squares add parasitic capacitance and induce eddy currents under spiral inductors! Designers draw special non-physical blocker masks (e.g. met1.nofill, ind_mk) over RF inductors, MIM capacitors, and high-impedance op-amp nodes so the foundry fill script leaves those zones clear.',
        bodyTr: 'Otomatik döşenen dummy metaller parazitik kapasite ekler ve RF bobinlerin altında girdap akımı (eddy current) kaybı yaratır! Tasarımcılar RF bobin, MIM kapasitör ve yüksek empedanslı op-amp düğümlerinin üstüne özel "No-Fill" yasak katmanı çizerek dolgu betiğinin buralara girmesini engeller.',
      },
      {
        badge: 'DUMMY POLY & OPC',
        titleEn: 'Analog Dummy Poly Fingers & Optical Proximity Correction',
        titleTr: 'Analog Dummy Poly Parmakları & Optik Yakınlık Düzeltmesi (OPC)',
        bodyEn: 'Outside fingers of a differential pair or current mirror etch slightly differently from center fingers (etch loading + diffraction). Analog engineers place electrically OFF Dummy Poly gates on both flanks so every active transistor sees identical neighbors, while mask shops add sub-wavelength OPC serifs before writing the quartz reticles.',
        bodyTr: 'Fark yükselteci veya akım aynasının dış kenarındaki transistörler, ortadakilere göre plazma aşındırmadan ve ışık kırınımından farklı etkilenir. Analog tasarımcılar iki dış yana kapalı Dummy Poly parmakları koyar; maske atölyesi de kuvars maskeye dalga boyu altı OPC çıkıntıları ekler.',
      },
      {
        badge: 'ANTENNA RULE',
        titleEn: 'Plasma Etch Antenna Rules & Protection Diodes',
        titleTr: 'Plazma Aşındırma Anten Kuralları & Anten Diyotları',
        bodyEn: 'During plasma etching of a long metal trace wired straight to a tiny MOSFET Poly gate, charge accumulates like a radio antenna and can puncture the nanometer-thin gate oxide! Foundries enforce strict Metal-Area / Gate-Area ratios — solved by brief "Metal Jumping" near the gate or adding a small reverse-biased Antenna Diode.',
        bodyTr: 'Küçük bir MOSFET Poly kapısına doğrudan bağlı uzun bir metal hat, plazma aşındırma sırasında radyo anteni gibi yük toplayıp nanometre inceliğindeki kapı oksidini delebilir! Fabrikalar katı Metal-Alanı / Kapı-Alanı oranları uygular — kapı yakınında üst metale zıplayarak (Metal Jumping) veya küçük bir Anten Diyotu ekleyerek çözülür.',
      },
      {
        badge: 'LATCH-UP & SEAL RING',
        titleEn: 'Latch-Up Guard Rings & Mandatory Die Crack-Stop Seal Ring',
        titleTr: 'Latch-Up Koruma Halkaları & Zorunlu Çip Kenar Zırhı (Seal Ring)',
        bodyEn: 'Frequent N-Tap / P-Tap ties and double guard rings suppress destructive CMOS SCR latch-up inside the bulk wafer. Around the entire outer die edge, foundries also mandate a continuous stacked-metal + slotted-via Seal Ring so the 40,000 RPM diamond dicing saw never sends micro-cracks or humidity into the active circuits.',
        bodyTr: 'Sık N-Tap/P-Tap bağlantıları ve çift koruma halkaları CMOS içindeki yıkıcı SCR latch-up riskini bastırır. Ayrıca çipin en dış çevresine tüm metallerden ve sürekli via şeritlerinden oluşan bir Seal Ring zırhı konur; böylece elmas testere kesiminde oluşan mikro çatlaklar ve nem devreye ulaşamaz.',
      },
    ],
    keyTakeawayEn:
      'Tape-out sign-off requires ALL pillars working together: DRC = 0, LVS = Clean, PVT + Monte Carlo + S/Z/.NOISE verified, ESD pad-ring intact, and clean GDSII export!',
    keyTakeawayTr:
      'Tape-out onayı tüm katmanların birlikte temiz çıkmasını gerektirir: DRC = 0, LVS = Temiz, PVT + Monte Carlo + S/Z/.NOISE doğrulanmış, ESD korumalı ve temiz GDSII!',
    formulas: [
      {
        labelEn: 'Power-Ring IR Supply Droop',
        labelTr: 'Güç Halkası IR Gerilim Düşümü',
        equation: 'ΔV_IR = I_peak · R_ring,    R_ring = R_□ · (L_ring / W_ring)',
        meaningEn: 'Wide top-metal rings (Metal3–Metal6) keep dynamic supply droop safely below 5% of V_DD.',
        meaningTr: 'Kalın üst metal halkalar (Metal3–Metal6) ani akım darbelerinde besleme düşümünü %5’in altında tutar.',
      },
    ],
    quiz: {
      questionEn: 'Why must every real microchip place giant ESD clamping diodes at its outer I/O Bond Pads?',
      questionTr: 'Her gerçek mikroçipin dış I/O Bond Pad’lerinde neden dev ESD koruma diyotları bulunur?',
      optionsEn: [
        'To make the silicon emit visible light',
        'To safely shunt kilovolt static electricity away before it punctures the 4 nm MOSFET gate oxide',
        'To intentionally slow down clock signals',
      ],
      optionsTr: [
        'Silikonun görünür ışık yayması için',
        'Kilovolt seviyesindeki statik elektrik darbelerini 4 nm kapı oksidini delmeden güvenle VDD/GND’ye boşaltmak için',
        'Saat sinyallerini bilerek yavaşlatmak için',
      ],
      correctIdx: 1,
      explainEn: 'Congratulations — you completed the entire VLSI 101 → Tape-Out textbook! Gate oxide breaks down around ~6–10 V, so ESD armor is mandatory.',
      explainTr: 'Tebrikler — VLSI 101 → Tape-Out ders kitabının tamamını bitirdiniz! Kapı oksidi ~6–10 V’ta delindiği için ESD zırhı vazgeçilmezdir.',
    },
  },
];
