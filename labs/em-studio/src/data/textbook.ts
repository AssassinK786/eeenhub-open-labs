/* ============================================================================
   EEENHUB EM & RF Studio — Friendly EM 101 → Pro Interactive Textbook (EN / TR)
   Designed from absolute ZERO so any student can understand electromagnetics
   step by step, with everyday analogies, 1-click live 101 sandboxes, short
   visual steps, and an optional expandable "Show the Math" drawer!
   ============================================================================ */

export type TextbookDiagramId =
  | 'em101-ripple'
  | 'em101-mirror-glass'
  | 'gnd-ports'
  | 's-params-smith'
  | 'iot-ifa-keepout'
  | 'patch-3d-lobe'
  | 'waveguide-phased'
  | 'cad-workflow';

export interface TextbookStep {
  titleEn: string;
  titleTr: string;
  bodyEn: string;
  bodyTr: string;
}

export interface TextbookFormula {
  labelEn: string;
  labelTr: string;
  expr: string;
  noteEn: string;
  noteTr: string;
}

export interface TextbookLabLink {
  presetId: string; // preset ID, or '__em101_ripple__' | '__em101_mirror__' | '__blank_pcb__' | '__pcb_import__' | '__rf_calc__'
  titleEn: string;
  titleTr: string;
  descEn: string;
  descTr: string;
  badge: string;
}

export interface TextbookChapter {
  id: string;
  number: number;
  levelEn: string;
  levelTr: string;
  readMins: number;
  titleEn: string;
  titleTr: string;
  subtitleEn: string;
  subtitleTr: string;
  analogyTitleEn: string;
  analogyTitleTr: string;
  analogyEn: string;
  analogyTr: string;
  diagramId: TextbookDiagramId;
  diagramCaptionEn: string;
  diagramCaptionTr: string;
  steps: TextbookStep[];
  keyTakeawayEn: string;
  keyTakeawayTr: string;
  formulas: TextbookFormula[];
  labs: TextbookLabLink[];
  quiz: {
    questionEn: string;
    questionTr: string;
    optionsEn: string[];
    optionsTr: string[];
    correctIdx: number;
    explanationEn: string;
    explanationTr: string;
  };
}

export const TEXTBOOK_CHAPTERS: TextbookChapter[] = [
  /* ==========================================================================
     CHAPTER 1 — WHAT IS THIS? EM 101: WATCH ONE WAVE TRAVEL
     ========================================================================== */
  {
    id: 'ch1-what-is-this',
    number: 1,
    levelEn: 'EM 101 · Start Here',
    levelTr: 'EM 101 · Buradan Başla',
    readMins: 2,
    titleEn: 'What Is This? Watch Your First Electromagnetic Wave',
    titleTr: 'Bu Ekran Nedir? İlk Elektromanyetik Dalganı İzle',
    subtitleEn: 'No math needed yet! Learn what the moving red and blue ripples are and how Wi-Fi, 5G, and light really travel.',
    subtitleTr: 'Henüz hiç matematik yok! Ekranda hareket eden kırmızı-mavi dalgaların ne olduğunu ve Wi-Fi, 5G ile ışığın nasıl yayıldığını öğren.',
    analogyTitleEn: 'Think of Dropping a Pebble in a Pond',
    analogyTitleTr: 'Durgun Suya Taş Atmak Gibi Düşün',
    analogyEn:
      'When you tap water with your finger, circular ripples spread outward. When a circuit pushes electrons back and forth very fast in a wire, invisible electric and magnetic ripples fly outward at the speed of light! EM Studio paints those invisible ripples so your eyes can see them.',
    analogyTr:
      'Parmağını suya değdirdiğinde etrafa dairesel su dalgaları yayılır. Bir devre de bir teldeki elektronları çok hızlı ileri-geri salladığında, etrafa ışık hızıyla görünmez elektrik ve manyetik dalgalar (Wi-Fi, radyo, 5G) yayılır! EM Studio bu görünmez dalgaları gözünle görebilmen için boyar.',
    diagramId: 'em101-ripple',
    diagramCaptionEn: 'Red rings = positive wave peak (+), Blue rings = negative wave valley (−). The distance from one red ring to the next red ring is one Wavelength (λ).',
    diagramCaptionTr: 'Kırmızı halkalar = dalga tepesi (+), Mavi halkalar = dalga çukuru (−). Bir kırmızı tepeden diğer kırmızı tepeye olan mesafe bir Dalga Boyudur (λ).',
    steps: [
      {
        titleEn: 'Step 1 — Read the Colors on Screen',
        titleTr: 'Adım 1 — Ekrandaki Renkleri Oku',
        bodyEn:
          'Red/Orange means the electric wave is pushing UP (+). Blue means it is pushing DOWN (−). Dark background means zero field (calm water). That is all the animation is!',
        bodyTr:
          'Kırmızı/Turuncu elektrik alanın YUKARI (+) ittiğini, Mavi AŞAĞI (−) çektiğini gösterir. Koyu zemin ise sakin su (alan sıfır) demektir. Tüm animasyon bu kadar basit!',
      },
      {
        titleEn: 'Step 2 — Launch the Simple Pond-Ripple Demo',
        titleTr: 'Adım 2 — Basit "Su Dalgası" (EM 101) Deneyini Aç',
        bodyEn:
          'Click the "EM 101: Single Wave in Open Space" button below. You will see just ONE glowing red transmitter dot sending smooth circles outward in empty air.',
        bodyTr:
          'Aşağıdaki "EM 101: Boş Uzayda Tek Dalga" butonuna tıkla. Ekranda sadece TEK bir parlayan kırmızı verici nokta ve etrafına yayılan tertemiz halkalar göreceksin.',
      },
      {
        titleEn: 'Step 3 — Slide Frequency (f₀) Up and Down!',
        titleTr: 'Adım 3 — Üstteki Frekans (f₀) Sürgüsünü Oynat!',
        bodyEn:
          'Drag the f₀ slider at the top of the screen to the right (higher frequency = shaking faster). Watch the red and blue rings squeeze closer together! Higher frequency ALWAYS means a shorter wavelength.',
        bodyTr:
          'Ekranın üstündeki f₀ sürgüsünü sağa kaydır (daha yüksek frekans = daha hızlı sallama). Kırmızı ve mavi halkaların birbirine yaklaştığını göreceksin! Yüksek frekans DAİMA daha kısa dalga boyu demektir.',
      },
    ],
    keyTakeawayEn:
      'Wi-Fi (2.4 GHz), 5G, GPS, X-rays, and visible light are all the EXACT SAME wave — just shaken at different speeds (frequencies)!',
    keyTakeawayTr:
      'Wi-Fi (2.4 GHz), 5G, GPS, röntgen ve gördüğümüz ışık aslında BİREBİR AYNI dalgadır — tek farkı ne kadar hızlı sallandığıdır (frekans)!',
    formulas: [
      {
        labelEn: 'Wavelength (Distance Between Two Red Peaks)',
        labelTr: 'Dalga Boyu (İki Kırmızı Tepe Arası Mesafe)',
        expr: 'λ₀ = c / f    (c ≈ 300,000 km/s)',
        noteEn: 'At 2.4 GHz (Wi-Fi), one full wave is 12.5 cm long. At 10 GHz (Radar), it is only 3 cm!',
        noteTr: '2.4 GHz Wi-Fi dalgasının boyu 12.5 cm’dir. 10 GHz radarda ise sadece 3 cm’ye düşer!',
      },
    ],
    labs: [
      {
        presetId: '__em101_ripple__',
        titleEn: 'Launch EM 101: Single Wave in Open Air',
        titleTr: 'EM 101 Başlat: Boş Uzayda Tek Dalga',
        descEn: 'Just one transmitter dot making clean ripples. Slide f₀ and measure 1 wavelength with the Ruler (M)!',
        descTr: 'Sadece tek bir verici nokta ve temiz dalgalar. f₀ sürgüsünü oynat ve Cetvel (M) ile 1 dalga boyunu ölç!',
        badge: 'EM 101 · Start',
      },
      {
        presetId: 'double-slit-diffraction',
        titleEn: 'Bonus: Two Waves Meeting (Double-Slit)',
        titleTr: 'Bonus: İki Dalganın Karşılaşması (Çift Yarık)',
        descEn: 'See what happens when two ripples cross — they add up in some lines and cancel out in others!',
        descTr: 'İki dalga üst üste binince bazı yönlerde güçlenir, bazı yönlerde birbirini yok eder — canlı gör!',
        badge: 'Wave Fun',
      },
    ],
    quiz: {
      questionEn: 'If you slide the frequency f₀ HIGHER (shake the transmitter faster), what happens to the distance between two red wave peaks on screen?',
      questionTr: 'Frekans sürgüsünü (f₀) YUKARI çekersen (vericiyi daha hızlı sallarsan), ekrandaki iki kırmızı dalga tepesi arasındaki mesafeye ne olur?',
      optionsEn: [
        'The peaks get CLOSER together (shorter wavelength)',
        'The peaks move FARTHER apart (longer wavelength)',
        'Nothing changes at all',
      ],
      optionsTr: [
        'Tepeler BİRBİRİNE YAKLAŞIR (dalga boyu kısalır)',
        'Tepeler birbirinden uzaklaşır (dalga boyu uzar)',
        'Hiçbir şey değişmez',
      ],
      correctIdx: 0,
      explanationEn:
        'You got it! Faster shaking packs more waves into the same space, so wavelength λ shrinks. That is why 5G/Wi-Fi antennas are tiny while FM radio antennas on cars are tall!',
      explanationTr:
        'Harika! Daha hızlı sallayınca aynı mesafeye daha çok dalga sığar, yani dalga boyu kısalır. Bu yüzden telefon antenleri minicikken FM radyo antenleri uzundur!',
    },
  },

  /* ==========================================================================
     CHAPTER 2 — METAL MIRRORS & SLOW GLASS (HOW MATERIALS CONTROL WAVES)
     ========================================================================== */
  {
    id: 'ch2-materials-101',
    number: 2,
    levelEn: 'EM 101 · Materials',
    levelTr: 'EM 101 · Malzemeler',
    readMins: 3,
    titleEn: 'Metal Mirrors, Slow Glass & Absorbing Sponges',
    titleTr: 'Metal Aynalar, Dalga Yavaşlatan Cam ve RF Süngeri',
    subtitleEn: 'Every EM device in the world — from mirrors to lenses to PCB antennas — is built from just 3 simple material behaviors.',
    subtitleTr: 'Aynalardan merceklere, PCB antenlerinden telefon kılıflarına kadar her şey sadece 3 basit malzeme davranışıyla çalışır.',
    analogyTitleEn: 'Waves Act Like Runners on Different Floors',
    analogyTitleTr: 'Dalgalar Farklı Zeminlerde Koşan Sporcular Gibidir',
    analogyEn:
      'Air is a smooth track (full speed). Plastic, glass, or a green FR-4 PCB board is like running in ankle-deep water — the wave slows down and takes shorter steps! Metal (Copper / PEC) is a solid brick wall — the wave cannot enter and bounces right back. Carbon absorber or a human hand acts like thick mud — it drains the wave’s energy!',
    analogyTr:
      'Hava düz bir koşu pisti gibidir (tam hız). Plastik, cam veya yeşil FR-4 PCB kartı ise sığ suda koşmak gibidir — dalga yavaşlar ve adımları kısalır! Metal (Bakır/PEC) tuğla duvardır — dalga içeri giremez, aynadan gibi geri seker. Karbon soğurucu veya insan eli ise çamur gibidir — dalganın enerjisini emer!',
    diagramId: 'em101-mirror-glass',
    diagramCaptionEn: 'Top: Metal (PEC) bounces waves back like a mirror (creates a shadow behind it). Bottom: Glass/FR-4 slows waves down, bending and shrinking their wavelength.',
    diagramCaptionTr: 'Üst: Metal (PEC) dalgayı ayna gibi geri yansıtır (arkasında gölge bırakır). Alt: Cam/FR-4 dalgayı yavaşlatır, büker ve dalga boyunu kısaltır.',
    steps: [
      {
        titleEn: 'Step 1 — Launch the Mirror & Glass 101 Sandbox',
        titleTr: 'Adım 1 — "Ayna & Cam" EM 101 Deneyini Başlat',
        bodyEn:
          'Click the button below to load one transmitter with a Metal Mirror on top and a Glass/FR-4 Block on the bottom. Watch both effects side by side!',
        bodyTr:
          'Aşağıdaki butona basıp tek bir vericinin karşısına üstte bir Metal Ayna, altta bir Cam/FR-4 Bloğu koyan deneyi aç. İki etkiyi yan yana canlı izle!',
      },
      {
        titleEn: 'Step 2 — Drag Objects Live With Your Mouse!',
        titleTr: 'Adım 2 — Nesneleri Farenle Canlı Sürükle!',
        bodyEn:
          'Make sure the Select arrow tool (V) is picked on the far left. Grab the orange Metal Wall or blue Glass Block and drag it around while the simulation is running — watch the shadow and refracted waves move in real time!',
        bodyTr:
          'En solda Ok (V) aracı seçiliyken turuncu Metal Duvarı veya mavi Cam Bloğu tutup simülasyon çalışırken sürükle — gölgenin ve kırılan dalgaların anında hareket ettiğini gör!',
      },
      {
        titleEn: 'Step 3 — Why Does a PCB Shrink an Antenna?',
        titleTr: 'Adım 3 — PCB Kartı Anteni Neden Küçültür?',
        bodyEn:
          'A green FR-4 PCB has dielectric constant εr = 4.4. Because waves travel ~2× slower inside FR-4 than in air, an antenna etched on FR-4 only needs to be half as big!',
        bodyTr:
          'Yeşil FR-4 PCB’nin dielektrik sabiti εr = 4.4’tür. Dalga FR-4 içinde havadakinden ~2 kat yavaş ilerlediği için PCB üstündeki anten de yarı boyuta küçülebilir!',
      },
    ],
    keyTakeawayEn:
      'Metal = Mirror/Shield · Dielectric (FR-4/Glass, εr > 1) = Slows & Shrinks Waves · Lossy Material (Tissue/Absorber) = Soaks Up Energy.',
    keyTakeawayTr:
      'Metal = Ayna/Kalkan · Dielektrik (FR-4/Cam, εr > 1) = Dalgayı Yavaşlatır ve Küçültür · Kayıplı Malzeme (İnsan Eli/Soğurucu) = Enerjiyi Emer.',
    formulas: [
      {
        labelEn: 'Wave Speed & Wavelength Inside a Material',
        labelTr: 'Malzeme İçinde Dalga Hızı ve Dalga Boyu',
        expr: 'v = c / √εr      |      λ_inside = λ₀ / √εr',
        noteEn: 'Air: εr = 1.0 · FR-4 PCB: εr = 4.4 (2.1× smaller) · Silicon: εr = 11.9 (3.45× smaller).',
        noteTr: 'Hava: εr = 1.0 · FR-4 PCB: εr = 4.4 (2.1× küçük) · Silisyum: εr = 11.9 (3.45× küçük).',
      },
    ],
    labs: [
      {
        presetId: '__em101_mirror__',
        titleEn: 'Launch EM 101: Metal Mirror & Glass Block',
        titleTr: 'EM 101 Başlat: Metal Ayna ve Cam Blok',
        descEn: 'Drag the metal mirror and glass block live to feel reflection, shadowing, and slowing!',
        descTr: 'Metal aynayı ve cam bloğu canlı sürükleyip yansıma, gölgeleme ve yavaşlamayı hisset!',
        badge: 'EM 101 · Drag',
      },
      {
        presetId: 'dielectric-lens',
        titleEn: 'See It Focus: Microwave Glass Lens',
        titleTr: 'Odaklamayı Gör: Mikrodalga Mercek',
        descEn: 'Curving glass slows the center of a flat wave more than the edges — focusing radio waves to one bright spot!',
        descTr: 'Kavisli cam düz dalganın ortasını daha çok yavaşlatır — radyo dalgaları tek noktada odaklanır!',
        badge: 'Lens',
      },
    ],
    quiz: {
      questionEn: 'You put a solid sheet of metal (like an elevator door or aluminum foil) right in front of a Wi-Fi transmitter. What happens to the wave?',
      questionTr: 'Bir Wi-Fi vericisinin tam önüne katı bir metal levha (asansör kapısı veya alüminyum folyo gibi) koyarsan dalgaya ne olur?',
      optionsEn: [
        'It bounces back (reflects) and leaves a dark shadow behind the metal',
        'It passes straight through the metal faster than light',
        'It turns into sound waves',
      ],
      optionsTr: [
        'Geri seker (yansır) ve metalin arkasında karanlık bir sinyal gölgesi oluşur',
        'Metalin içinden ışık hızından hızlı geçer',
        'Ses dalgasına dönüşür',
      ],
      correctIdx: 0,
      explanationEn:
        'Exactly! Free electrons in metal immediately cancel the incoming electric field, bouncing the wave right back. That is why Wi-Fi drops in metal elevators AND why RF engineers build metal shields!',
      explanationTr:
        'Aynen! Metaldeki serbest elektronlar gelen dalgayı anında geri yansıtır. Asansörde telefonun çekmemesinin de, RF devrelerin metal kutuyla ekranlanmasının da sebebi budur!',
    },
  },

  /* ==========================================================================
     CHAPTER 3 — PORTS, WIRES & GND EXPLAINED SIMPLY
     ========================================================================== */
  {
    id: 'ch3-gnd-ports',
    number: 3,
    levelEn: 'EM 101 · Circuits → EM',
    levelTr: 'EM 101 · Devreden EM’e',
    readMins: 3,
    titleEn: 'Where Is GND? Understanding Copper Traces, Vias & Ports',
    titleTr: 'GND Pini Nerede? Bakır İz, Via ve Port Mantığı',
    subtitleEn: 'Coming from Arduino, KiCad, or SPICE? Here is how a "pin" and "GND" work when frequencies reach GHz.',
    subtitleTr: 'Arduino, KiCad veya SPICE’tan geliyorsan: frekans GHz’e çıktığında "pin" ve "GND" nasıl çalışır?',
    analogyTitleEn: 'GND Is Not a Symbol — It Is a Physical Metal Floor',
    analogyTitleTr: 'GND Bir Üçgen Sembol Değil — Fiziksel Metal Zemindir',
    analogyEn:
      'In basic electronics, you draw a little triangle called "GND" and forget about it. In real high-speed PCBs, electricity always needs a physical metal floor underneath to return home! Think of a PCB like a two-story highway: the signal drives along the top Copper strip, while the return current flows directly underneath on the solid metal GND floor.',
    analogyTr:
      'Temel elektronikte küçük bir "GND" üçgeni çizer geçeriz. Gerçek yüksek hızlı PCB’lerde ise sinyalin eve dönmek için fiziksel bir metal zemine ihtiyacı vardır! PCB’yi iki katlı bir otoyol gibi düşün: sinyal üstteki Bakır şeritte giderken, dönüş akımı tam altındaki kesintisiz metal GND zemininden geri akar.',
    diagramId: 'gnd-ports',
    diagramCaptionEn: 'Left (Planar PCB): Top "Cu Trace" carries the signal above the Bottom GND floor; a "PEC/GND" pin punches straight down to GND (0 V). Right (ESP32/IoT): Metal GND pour sits beside an open Keepout window.',
    diagramCaptionTr: 'Sol (Planar PCB): Üstteki "Cu Trace" sinyali taşır, alt zemin GND’dir; "PEC/GND" pini doğrudan alt GND’ye (0 V) bağlanır. Sağ (ESP32/IoT): Kart GND dolgusu antenin yanında durur.',
    steps: [
      {
        titleEn: 'Step 1 — How to Make Something GND in EM Studio',
        titleTr: 'Adım 1 — EM Studio’da Bir Yeri Nasıl GND Yaparsın?',
        bodyEn:
          'Open the left "Model Tree" tab. You have two simple controls: (A) Turn ON "Planar PCB (Bottom GND)" to put a full copper GND sheet under the whole board. (B) Pick "PEC/GND" from the material palette and draw a dot/bar anywhere you want a grounded via-pin or shield wall (forces V = 0 V)!',
        bodyTr:
          'Sol panelden "Model & Malzeme" sekmesini aç. İki basit kontrolün var: (A) "Planar PCB (Alt GND)" kutusunu açarsan tüm kartın altı otomatik GND olur. (B) Malzeme paletinden "PEC/GND" seçip nereye daire/çubuk çizersen orası doğrudan GND’ye kısa devre (via/kalkan, V = 0 V) olur!',
      },
      {
        titleEn: 'Step 2 — How to Add a Transmitter (TX) or Receiver (RX) Pin',
        titleTr: 'Adım 2 — Verici (TX) veya Alıcı (RX) Pini Nasıl Eklenir?',
        bodyEn:
          'Pick the Port tool (lightning icon, key P) on the far left and click on a copper trace. Then look in "Model Tree → Ports & RF Feeds": click the colored pill to toggle any port between RED "TX Driven Source" (sends waves) and CYAN "RX / 50 Ω Load" (listens to waves)!',
        bodyTr:
          'En soldan Port aracını (şimşek ikonu, P tuşu) seç ve bir bakır yolun üzerine tıkla. Sonra "Model & Malzeme → Portlar & Besleme" kartından renkli butona basarak portu KIRMIZI "TX Kaynak" (dalga gönderen) veya MAVİ "RX / 50 Ω Yük" (dalga dinleyen) yap!',
      },
      {
        titleEn: 'Step 3 — Why Is There a Dashed Box Around the Edge?',
        titleTr: 'Adım 3 — Ekran Kenarındaki Kesikli Çerçeve (CPML) Nedir?',
        bodyEn:
          'That dashed frame is an invisible sponge wall (CPML). It swallows outgoing waves so they fly away forever instead of bouncing off your monitor edge!',
        bodyTr:
          'Kenardaki o kesikli çerçeve görünmez bir sünger duvarıdır (CPML). Dışarı çıkan dalgaları yansıtmadan yutar; böylece sonsuz açık havada deney yapıyormuşsun gibi olur!',
      },
    ],
    keyTakeawayEn:
      'In PCB mode: "Cu Trace" = RF signal wire · "PEC/GND" = Ground via / shield pin (0 V) · "Port TX" = Transmitter · "Port RX" = Receiver / 50 Ω load.',
    keyTakeawayTr:
      'PCB modunda: "Cu Trace" = RF sinyal yolu · "PEC/GND" = GND via / koruma pini (0 V) · "Port TX" = Verici · "Port RX" = Alıcı / 50 Ω yük.',
    formulas: [
      {
        labelEn: 'Ground Metal Boundary Condition',
        labelTr: 'Toprak Metal Sınır Koşulu',
        expr: 'E_tangential = 0    (PCB Via: V = −Ez · h = 0 V)',
        noteEn: 'An ideal grounded metal forces electric voltage along its surface to zero.',
        noteTr: 'İdeal toprak metali, yüzeyindeki elektrik gerilimini sıfır volta sabitler.',
      },
    ],
    labs: [
      {
        presetId: '__blank_pcb__',
        titleEn: 'Try It: Open Blank FR-4 PCB (Bottom GND + P1 Ready)',
        titleTr: 'Hemen Dene: Boş FR-4 PCB Aç (Alt GND + P1 Hazır)',
        descEn: 'See the Model Tree with Bottom GND ON, Cu Trace, PEC/GND, and click TX ↔ RX on Port 1!',
        descTr: 'Alt GND açıkken Cu Trace, PEC/GND paletini gör ve Port 1’i TX ↔ RX değiştirerek dene!',
        badge: 'Try GND',
      },
      {
        presetId: 'si-emc-crosstalk',
        titleEn: 'See a GND Wall in Action: Crosstalk Shield',
        titleTr: 'GND Duvarını İş Başında Gör: Crosstalk Kalkanı',
        descEn: 'Port 1 sends, Port 2 listens — toggle a grounded wall in between and watch noise disappear!',
        descTr: 'Port 1 gönderir, Port 2 dinler — araya toprak duvarı ekleyince gürültünün nasıl kesildiğini gör!',
        badge: 'TX → RX',
      },
    ],
    quiz: {
      questionEn: 'You have a PCB with a copper signal trace and want to punch a grounded via-pin or shield wall that holds V = 0 V right next to it. Which material do you draw with?',
      questionTr: 'PCB’deki bakır sinyal yolunun hemen yanına voltajı 0 V’ta (GND) tutan bir topraklama via pini veya ekranlama duvarı çizmek istiyorsun. Hangi malzemeyi seçmelisin?',
      optionsEn: [
        'PEC/GND (shorts directly to the bottom GND floor)',
        'FR-4 (green fiberglass board)',
        'Air (empty space)',
      ],
      optionsTr: [
        'PEC/GND (doğrudan alt GND zeminine kısa devre yapar)',
        'FR-4 (yeşil fiberglas kart)',
        'Hava (boşluk)',
      ],
      correctIdx: 0,
      explanationEn:
        'Boom! You now speak fluent EM CAD. Draw signal lines with Cu Trace, draw GND vias/shields with PEC/GND, and place TX/RX pins with Port (P)!',
      explanationTr:
        'Süper! Artık EM CAD dilini biliyorsun: Sinyal yolları Cu Trace, topraklama via/kalkanları PEC/GND, verici/alıcı pinleri ise Port (P)!',
    },
  },

  /* ==========================================================================
     CHAPTER 4 — WHY WAVES ECHO BACK: VNA, S11 & SMITH CHART MADE EASY
     ========================================================================== */
  {
    id: 'ch4-vna-easy',
    number: 4,
    levelEn: 'RF Basics · Measuring',
    levelTr: 'RF Temelleri · Ölçüm',
    readMins: 3,
    titleEn: 'How Good Is My Antenna? Reading VNA (S11) & Smith Chart Easily',
    titleTr: 'Antenim Ne Kadar İyi? VNA (S11) ve Smith Diyagramını Kolayca Oku',
    subtitleEn: 'Why engineers look for a deep V-shaped dip below −10 dB — explained with zero intimidation.',
    subtitleTr: 'Mühendisler grafikte neden −10 dB’nin altında derin bir V çukuru arar? En sade haliyle öğren.',
    analogyTitleEn: 'Think of Pushing a Swing or Shouting Into a Tube',
    analogyTitleTr: 'Salıncak İtmek veya Tünelde Bağırmak Gibi Düşün',
    analogyEn:
      'When your transmitter sends RF power into an antenna, you want ALL the energy to fly out into the air — NOT bounce back into the chip! S11 simply measures "how much bounced back as an echo". A deep negative number (like −15 dB) means almost zero echo: your antenna is happily radiating!',
    analogyTr:
      'Vericin antene RF gücü gönderdiğinde, enerjinin TAMAMININ havaya yayılmasını istersin — çipe geri sekmesini değil! S11 kısaca "ne kadarı yankı yapıp geri döndü?" sorusunun cevabıdır. Derin negatif bir sayı (ör. −15 dB), neredeyse hiç yankı olmadığını ve antenin harika çalıştığını gösterir!',
    diagramId: 's-params-smith',
    diagramCaptionEn: 'S11 = Echo bouncing back into Port 1 (lower is better!). S21 = Signal successfully reaching Port 2. Smith Chart bullseye = perfect 50 Ω match.',
    diagramCaptionTr: 'S11 = Port 1’e geri seken yankı (ne kadar düşükse o kadar iyi!). S21 = Port 2’ye ulaşan sinyal. Smith Diyagramının tam ortası = kusursuz 50 Ω uyum!',
    steps: [
      {
        titleEn: 'Step 1 — Memorize the 3-Color S11 Traffic Light',
        titleTr: 'Adım 1 — 3 Renkli S11 Trafik Işığını Aklında Tut',
        bodyEn:
          '🔴 0 to −3 dB = Bad (energy bounces straight back, antenna is deaf!). 🟡 −10 dB = Good Pass (90% of power gets delivered — industry standard!). 🟢 −20 dB = Awesome (99% of power delivered!).',
        bodyTr:
          '🔴 0 ile −3 dB arası = Kötü (enerji geri sekiyor, anten çalışmıyor!). 🟡 −10 dB = Geçer Not (%90 güç iletildi — endüstri standardı!). 🟢 −20 dB = Harika (%99 güç iletildi!).',
      },
      {
        titleEn: 'Step 2 — Click the "VNA" Button & Click the Dip!',
        titleTr: 'Adım 2 — Üstten "VNA"ya Bas ve Grafikteki Çukura Tıkla!',
        bodyEn:
          'Click the blue VNA button in the top bar. Look at the right-hand plot for the lowest downward V-dip — that frequency is your antenna’s sweet spot (resonance). Pro trick: click ANY point on that VNA graph to instantly tune the live simulation to that frequency!',
        bodyTr:
          'Üst bardaki VNA butonuna bas. Sağdaki grafikte aşağı inen en derin V çukurunu bul — işte anteninin en verimli çalıştığı frekans (rezonans) orası! İpucu: VNA grafiğinde herhangi bir yere tıklarsan canlı simülasyon anında o frekansa geçer!',
      },
      {
        titleEn: 'Step 3 — The Smith Chart Is Just a Dartboard!',
        titleTr: 'Adım 3 — Smith Diyagramı Aslında Bir Hedef Tahtasıdır!',
        bodyEn:
          'Do not fear the circles on the Smith Chart! Just look at the exact center dot (50 Ω). The closer the orange dot sits to the center bullseye, the better your match. Above the middle line = too inductive; below = too capacitive.',
        bodyTr:
          'Smith Diyagramındaki çemberlerden hiç korkma! Sadece tam ortadaki hedef noktasına (50 Ω) bak. Turuncu nokta merkeze ne kadar yakınsa uyumun o kadar mükemmeldir. Orta çizginin üstü = fazla endüktif; altı = fazla kapasitif.',
      },
    ],
    keyTakeawayEn:
      'Good Antenna Goal: S11 dips below −10 dB (VSWR < 2.0) at your target frequency, and the Smith Chart dot lands near the center 50 Ω bullseye!',
    keyTakeawayTr:
      'İyi Anten Hedefi: Hedef frekansta S11’in −10 dB altına inmesi (VSWR < 2.0) ve Smith noktasının tam ortadaki 50 Ω hedefine oturmasıdır!',
    formulas: [
      {
        labelEn: 'Reflection Coefficient Γ, S11 (dB) & VSWR',
        labelTr: 'Yansıma Katsayısı Γ, S11 (dB) ve VSWR',
        expr: 'Γ = (Z_in − 50) / (Z_in + 50)  |  S11 = 20·log₁₀|Γ|  |  VSWR = (1+|Γ|)/(1−|Γ|)',
        noteEn: 'Reflected power % = |Γ|² × 100. At S11 = −10 dB, |Γ|² = 0.10 → 10% reflected, 90% delivered.',
        noteTr: 'Yansıyan güç % = |Γ|² × 100. S11 = −10 dB iken %10 yansır, %90 antene geçer.',
      },
    ],
    labs: [
      {
        presetId: 'quarter-wave-transformer',
        titleEn: 'Try It: Quarter-Wave Impedance Matcher',
        titleTr: 'Hemen Dene: Çeyrek Dalga Empedans Uyumlaştırıcı',
        descEn: 'Click VNA and watch how a simple λ/4 copper bridge erases reflection right at the center frequency!',
        descTr: 'VNA’ya bas ve basit bir λ/4 köprüsünün merkez frekansta yankıyı nasıl sıfırladığını gör!',
        badge: 'S11 Dip',
      },
      {
        presetId: '__rf_calc__',
        titleEn: 'Open RF & Smith Matching Calculator',
        titleTr: 'RF ve Smith Uyum Hesaplayıcısını Aç',
        descEn: 'Type any mismatched impedance and let EM Studio calculate the exact matching stub for you.',
        descTr: 'Herhangi bir uyumsuz empedans gir; EM Studio senin için tam uyum hattını hesaplasın.',
        badge: 'Calculator',
      },
    ],
    quiz: {
      questionEn: 'You test two antennas on the VNA at 2.45 GHz. Antenna A has S11 = −2 dB, and Antenna B has S11 = −18 dB. Which antenna is much better matched?',
      questionTr: '2.45 GHz’de iki anteni VNA ile ölçtün: Anten A’da S11 = −2 dB, Anten B’de S11 = −18 dB çıktı. Hangisi çok daha iyi çalışıyor?',
      optionsEn: [
        'Antenna B (−18 dB means ~98% of power radiates out!)',
        'Antenna A (−2 dB is closer to zero)',
        'They perform identically',
      ],
      optionsTr: [
        'Anten B (−18 dB demek gücün ~%98’i havaya yayılıyor!)',
        'Anten A (−2 dB sıfıra daha yakın)',
        'İkisi de aynı performansı verir',
      ],
      correctIdx: 0,
      explanationEn:
        'Nailed it! With S11, MORE NEGATIVE = LESS ECHO = BETTER! At −2 dB most power bounces straight back, whereas −18 dB delivers over 98% of your transmitter’s power.',
      explanationTr:
        'Aynen öyle! S11’de NE KADAR NEGATİFSE O KADAR AZ YANKI = O KADAR İYİ! −2 dB’de gücün çoğu geri sekerken −18 dB’de %98’den fazlası yayılır.',
    },
  },

  /* ==========================================================================
     CHAPTER 5 — REAL IOT & ESP32 / LORA / GSM PCB ANTENNAS
     ========================================================================== */
  {
    id: 'ch5-iot-antennas',
    number: 5,
    levelEn: 'Real Hardware · IoT',
    levelTr: 'Gerçek Donanım · IoT',
    readMins: 4,
    titleEn: 'How Real ESP32, LoRa & GSM PCB Antennas Work (And Why They Fail!)',
    titleTr: 'Gerçek ESP32, LoRa & GSM PCB Antenleri Nasıl Çalışır (Ve Neden Bozulur)?',
    subtitleEn: 'Why an antenna rings like a guitar string — plus the #1 PCB mistake that kills Wi-Fi range.',
    subtitleTr: 'Bir anten neden gitar teli gibi rezonansa girer — ve Wi-Fi menzilini öldüren 1 numaralı PCB hatası.',
    analogyTitleEn: 'An Antenna Is a Guitar String for Radio Waves',
    analogyTitleTr: 'Anten, Radyo Dalgaları İçin Bir Gitar Telidir',
    analogyEn:
      'A guitar string only rings loudly at the note matching its length. An antenna works the exact same way: cut a copper strip to half a wavelength (λ/2, like a Dipole) or a quarter wavelength above a board edge (λ/4, like ESP32 Wi-Fi or LoRa), and radio energy sings out effortlessly!',
    analogyTr:
      'Bir gitar teli sadece boyuna uygun notada gür öter. Anten de birebir aynıdır: bakır bir şeridi yarım dalga (λ/2, Dipol) veya kart kenarından çeyrek dalga (λ/4, ESP32 Wi-Fi veya LoRa) uzunluğunda kesersen radyo dalgası kolayca dışarı yayılır!',
    diagramId: 'iot-ifa-keepout',
    diagramCaptionEn: 'Left: Leaving the copper Keepout empty lets the ESP32 antenna radiate freely. Right: Accidentally pouring GND copper underneath creates a mirror current that kills the wave!',
    diagramCaptionTr: 'Sol: Anten altını bakırsız (Keepout) bırakınca ESP32 özgürce ışır. Sağ: Yanlışlıkla altına GND dökünce oluşan ayna akımı dalgayı öldürür!',
    steps: [
      {
        titleEn: 'Step 1 — Break an ESP32 Antenna On Purpose!',
        titleTr: 'Adım 1 — Bir ESP32 Antenini Bilerek Boz ve İzle!',
        bodyEn:
          'Launch the ESP32 2.4 GHz lab below. Look at the bright waves shooting right. Now click the "Add Bad GND Pour" button at the bottom-right of the canvas — watch the Wi-Fi wave immediately collapse! Never pour copper under a PCB antenna.',
        bodyTr:
          'Aşağıdan ESP32 2.4 GHz deneyini aç. Sağa doğru fırlayan parlak dalgaları gör. Şimdi ekranın sağ altındaki "Anten Altına GND Dök (Hata)" butonuna bas — Wi-Fi dalgasının anında nasıl öldüğünü izle! Anten altına asla bakır dökülmez.',
      },
      {
        titleEn: 'Step 2 — Hold a LoRa 868 MHz Board in Your Hand',
        titleTr: 'Adım 2 — 868 MHz LoRa Kartını Eline Al veya Kutuya Koy',
        bodyEn:
          'Because 868 MHz waves are huge (34.5 cm!), LoRa PCB antennas fold into a zig-zag (meander). Try toggling the "Plastic Case" or "Human Hand" button in the LoRa lab — plastic shifts the tuning down, and your watery hand absorbs energy!',
        bodyTr:
          '868 MHz dalgası çok uzun (34.5 cm!) olduğu için LoRa PCB anteni zikzak (meander) katlanır. LoRa deneyinde "Plastik Kutu" ve "İnsan Eli" butonlarını dene — plastik frekansı aşağı kaydırır, sulu insan dokusu ise sinyali emer!',
      },
      {
        titleEn: 'Step 3 — Watch Out for Batteries Near GSM / LTE Antennas',
        titleTr: 'Adım 3 — GSM / LTE Antenlerinin Yanındaki Pillere Dikkat',
        bodyEn:
          'In the GSM/4G LTE lab, toggle the metal LiPo battery next to the dual-band antenna to see how a big metallic pouch blocks and detunes cellular signals.',
        bodyTr:
          'GSM/4G LTE deneyinde çift bantlı antenin yanına metal LiPo pili ekleyip büyük bir metal kütlenin hücresel sinyali nasıl gölgelediğini gör.',
      },
    ],
    keyTakeawayEn:
      'Golden IoT Layout Rule: Keep ALL copper, traces, screws, and batteries OUT of the antenna keepout zone, and always test with the real plastic enclosure!',
    keyTakeawayTr:
      'Altın IoT PCB Kuralı: Antenin keepout bölgesini TÜM katmanlarda bakırdan, vidadan ve pilden temiz tut; son testi mutlaka gerçek plastik kutuyla yap!',
    formulas: [
      {
        labelEn: 'Quarter-Wave PCB Antenna Length & Enclosure Shift',
        labelTr: 'Çeyrek Dalga PCB Anten Boyu ve Kutu Frekans Kayması',
        expr: 'L_arm ≈ λ₀ / (4 · √ε_eff)     |     f_case = f₀ / √(ε_new / ε_old)',
        noteEn: 'At 2.4 GHz on FR-4, an ESP32 IFA arm is ~22–26 mm long; putting it in ABS plastic pulls f₀ lower.',
        noteTr: '2.4 GHz FR-4 üzerinde ESP32 IFA kolu ~22–26 mm’dir; ABS plastik kutu f₀’ı aşağı çeker.',
      },
    ],
    labs: [
      {
        presetId: 'esp32-ifa-24ghz',
        titleEn: 'Lab: ESP32 2.4 GHz Antenna (Break & Fix Keepout)',
        titleTr: 'Deney: ESP32 2.4 GHz Anten (Keepout Hatası Testi)',
        descEn: 'Toggle the beginner ground-pour mistake and finger touch test live!',
        descTr: 'Anten altına GND dökme hatasını ve parmak dokunuşunu canlı dene!',
        badge: 'ESP32',
      },
      {
        presetId: 'lora-868mhz-meander',
        titleEn: 'Lab: LoRa 868 MHz Meander (Plastic Case + Hand)',
        titleTr: 'Deney: LoRa 868 MHz Meander (Plastik Kutu + El)',
        descEn: 'See why enclosures detune IoT sensors and how body loss shrinks range.',
        descTr: 'Plastik kutu ve insan elinin LoRa menziline etkisini canlı incele.',
        badge: 'LoRa',
      },
      {
        presetId: 'dipole-halfwave',
        titleEn: 'Classic 101: Textbook Half-Wave Dipole',
        titleTr: 'Klasik 101: Ders Kitabı Yarım Dalga Dipolü',
        descEn: 'The simplest antenna in history — two copper rods totaling λ/2!',
        descTr: 'Tarihteki en basit anten — toplamı λ/2 olan iki bakır çubuk!',
        badge: 'Dipole',
      },
    ],
    quiz: {
      questionEn: 'Why did our ESP32 Wi-Fi antenna stop radiating when we poured bottom-layer copper GND directly underneath it?',
      questionTr: 'ESP32 Wi-Fi anteninin hemen altına bakır GND döktüğümüzde ışıma neden neredeyse tamamen durdu?',
      optionsEn: [
        'Metal right beneath the antenna creates an opposite mirror current that cancels the radiated wave',
        'Copper makes the FR-4 board too heavy',
        'Wi-Fi frequencies cannot travel in air',
      ],
      optionsTr: [
        'Antenin hemen altındaki metal ters yönlü ayna akımı üretir ve yayılan dalgayı iptal eder',
        'Bakır, FR-4 kartı fazla ağırlaştırır',
        'Wi-Fi frekansları havada ilerleyemez',
      ],
      correctIdx: 0,
      explanationEn:
        'Exactly right! Always draw a "Keepout Zone" in KiCad/EasyEDA under your ESP32, BLE, or LoRa PCB antenna so auto-pour never fills it with copper!',
      explanationTr:
        'Tam isabet! KiCad/EasyEDA’da ESP32, BLE veya LoRa anteninin altına her zaman "Keepout Zone" çiz ki otomatik GND doldurma orayı kapatmasın!',
    },
  },

  /* ==========================================================================
     CHAPTER 6 — FOCUSING WAVES: GAIN, PATCH ANTENNAS & 3D BALLOONS
     ========================================================================== */
  {
    id: 'ch6-gain-3d',
    number: 6,
    levelEn: 'Antennas · 3D Patterns',
    levelTr: 'Antenler · 3B Işıma',
    readMins: 4,
    titleEn: 'Lightbulb vs Flashlight: Antenna Gain, Patches & 3D Lobes',
    titleTr: 'Ampul vs El Feneri: Anten Kazancı, Patch ve 3B Işıma Balonları',
    subtitleEn: 'What "dBi Gain" really means, how flat Patch antennas aim upward, and how 5G towers steer beams without motors.',
    subtitleTr: '"dBi Kazanç" gerçekte ne demek, düz Patch antenler nasıl yukarı bakar ve 5G kuleleri motorsuz nasıl huzme çevirir?',
    analogyTitleEn: 'An Antenna Does NOT Create Energy — It Shapes a Flashlight Beam!',
    analogyTitleTr: 'Anten Enerji Üretmez — Sadece Işığı El Feneri Gibi Odaklar!',
    analogyEn:
      'A bare lightbulb shines weakly in every direction (0 dBi). Put a shiny reflector behind it to make a flashlight: same battery, same watts, yet the spot straight ahead becomes 5× brighter! That focusing power is called Directivity / Gain (dBi), and the glowing 3D balloon shows which directions are bright and which are dark.',
    analogyTr:
      'Çıplak bir ampul her yöne zayıf ışık saçar (0 dBi). Arkasına ayna koyup el feneri yaptığında pil aynı, watt aynı olduğu halde önündeki nokta 5 kat parlak olur! İşte bu odaklama gücüne Yönlendiricilik / Kazanç (dBi) denir; 3B ışıma balonu da sinyalin hangi yöne güçlü, hangi yöne zayıf gittiğini gösterir.',
    diagramId: 'patch-3d-lobe',
    diagramCaptionEn: 'A flat microstrip Patch sits above a metal GND mirror, aiming all its radio energy straight UP (+Z) in a smooth dome — perfect for GPS, Wi-Fi panels, and satellites!',
    diagramCaptionTr: 'Düz mikroşerit Patch anten, altındaki metal GND aynası sayesinde tüm enerjisini yukarı (+Z) doğru düzgün bir kubbe şeklinde gönderir — GPS ve uydular için idealdir!',
    steps: [
      {
        titleEn: 'Step 1 — Inspect a 3D Radiation Dome Live',
        titleTr: 'Adım 1 — Canlı 3B Işıma Kubbesini İncele',
        bodyEn:
          'Launch the 2.4 GHz Patch lab below, click "3D" in the top bar, and press "Run True 3D FDTD Solver". Drag with your mouse to orbit the smooth glowing 3D balloon rising straight off the copper patch!',
        bodyTr:
          'Aşağıdan 2.4 GHz Patch deneyini aç, üstten "3B"ye tıkla ve "Gerçek 3B FDTD Çalıştır" butonuna bas. Farenle döndürerek bakır patch’in üzerinden yukarı yükselen düzgün 3B ışıma kubbesini incele!',
      },
      {
        titleEn: 'Step 2 — Steer a 5G Beam Electronically!',
        titleTr: 'Adım 2 — 5G Huzmesini Elektronik Olarak Çevir!',
        bodyEn:
          'Launch the 4-Element Phased Array lab and slide the bottom "Beam Steer" bar left and right (−50° to +50°). Nothing physically moves — just tiny time delays between 4 ports tilt the whole radio spotlight in microseconds!',
        bodyTr:
          '4 Elemanlı Faz Dizili Anten deneyini aç ve alttaki "Beam Steer" sürgüsünü sağa sola kaydır (−50°..+50°). Hiçbir mekanik parça dönmeden sadece 4 port arasındaki ufak zaman gecikmeleri tüm huzmeyi mikrosaniyelerde çevirir!',
      },
      {
        titleEn: 'Step 3 — Compare Cheap FR-4 vs Pro Rogers Laminate',
        titleTr: 'Adım 3 — Ucuz FR-4 ile Profesyonel Rogers Kartı Karşılaştır',
        bodyEn:
          'At 5.8 GHz, ordinary green FR-4 soaks up heat (high loss tanδ = 0.02). Low-loss Rogers RO4003C (tanδ = 0.0027) wastes ~7× less energy as heat — giving stronger Gain!',
        bodyTr:
          '5.8 GHz’de standart yeşil FR-4 sinyalin bir kısmını ısıya çevirir (tanδ = 0.02). Düşük kayıplı Rogers RO4003C (tanδ = 0.0027) ise ~7 kat daha az ısı kaybıyla daha yüksek kazanç verir!',
      },
    ],
    keyTakeawayEn:
      'Higher dBi = Narrower, farther-reaching flashlight beam. Patch = smooth upward dome · Yagi = forward pointer · Phased Array = electronically steerable spotlight!',
    keyTakeawayTr:
      'Yüksek dBi = Daha dar ama daha uzağa giden el feneri huzmesi. Patch = yukarı bakan kubbe · Yagi = ileri ok · Faz Dizisi = elektronik dönen projektör!',
    formulas: [
      {
        labelEn: 'Balanis Patch Length & Phased Array Beam Angle',
        labelTr: 'Balanis Patch Boyu ve Faz Dizisi Yönlendirme Açısı',
        expr: 'L ≈ c / (2·f₀·√ε_eff) − 2ΔL     |     Δφ = −(2π·d / λ₀) · sin(θ₀)',
        noteEn: 'Gain combines focusing shape (Directivity D), efficiency η, and S11 match: G = η·(1 − |S11|²)·D.',
        noteTr: 'Gerçek kazanç odaklama (D), malzeme verimi (η) ve S11 uyumunun çarpımıdır: G = η·(1 − |S11|²)·D.',
      },
    ],
    labs: [
      {
        presetId: 'patch-24ghz-fr4',
        titleEn: 'Lab: 2.4 GHz Patch Antenna + True 3D Dome',
        titleTr: 'Deney: 2.4 GHz Patch Anten + Gerçek 3B Kubbe',
        descEn: 'Open 3D view and run the full 6-component 3D Maxwell solver on a real PCB patch!',
        descTr: '3B görünümü aç ve gerçek bir PCB patch üzerinde 6 bileşenli 3B Maxwell çözücüyü çalıştır!',
        badge: '3D Dome',
      },
      {
        presetId: 'phased-array-4el',
        titleEn: 'Lab: 5G / Radar Steerable Phased Array',
        titleTr: 'Deney: 5G / Radar Huzme Yönlendirme (Phased Array)',
        descEn: 'Drag the live Beam Steer slider and watch the focused beam sweep smoothly across space!',
        descTr: 'Canlı Huzme Sürgüsünü kaydır ve odaklanmış dalga demetinin uzayı taramasını izle!',
        badge: '5G Beam',
      },
    ],
    quiz: {
      questionEn: 'If you replace a bare dipole (2 dBi) with a directional patch or Yagi antenna (8 dBi) using the exact same transmitter battery, where does the extra signal strength come from?',
      questionTr: 'Aynı verici ve aynı pille basit bir dipol (2 dBi) yerine yönlü bir patch veya Yagi anten (8 dBi) taktığında hedef yöndeki ekstra sinyal gücü nereden gelir?',
      optionsEn: [
        'It focuses the SAME power into a narrower direction — just like a flashlight reflector',
        'The copper antenna generates extra free electricity from thin air',
        'It doubles the battery voltage',
      ],
      optionsTr: [
        'AYNI gücü tıpkı bir el feneri aynası gibi daha dar bir yöne odaklamasından',
        'Bakır anten havadan bedava ekstra elektrik üretir',
        'Pil voltajını iki katına çıkarır',
      ],
      correctIdx: 0,
      explanationEn:
        'Spot on! Passive antennas never amplify total power — they trade coverage in unused directions (like behind the board) to shine much farther in the direction you want!',
      explanationTr:
        'Mükemmel! Pasif antenler asla ekstra güç üretmez — arkada veya yanlarda boşa gidecek enerjiyi toplayıp istediğin yöne çok daha uzağa gönderirler!',
    },
  },

  /* ==========================================================================
     CHAPTER 7 — WAVEGUIDES & REAL PCB NOISE (CROSSTALK, EMI & GERBER)
     ========================================================================== */
  {
    id: 'ch7-waveguide-emc',
    number: 7,
    levelEn: 'Pipes & Real PCBs',
    levelTr: 'Kılavuz & Gerçek PCB',
    readMins: 4,
    titleEn: 'Wave Pipes (Cutoff) & Debugging Hidden PCB Noise (SI / EMC)',
    titleTr: 'Dalga Boruları (Kesim Frekansı) ve PCB Gürültü Avı (Crosstalk / EMI)',
    subtitleEn: 'Why waves get stuck in narrow metal pipes, why close PCB wires whisper noise to each other, and how to test your own KiCad PCB!',
    subtitleTr: 'Dalgalar dar metal borudan neden geçemez, yakın PCB yolları birbirine nasıl gürültü bulaştırır ve kendi KiCad PCB’ni nasıl test edersin?',
    analogyTitleEn: 'Big Sofas Through Narrow Doors & Neighbors Through Thin Walls',
    analogyTitleTr: 'Dar Kapıdan Geçmeyen Koltuk ve İnce Duvarlı Komşular',
    analogyEn:
      '1) A hollow metal pipe (Waveguide) is like a doorway: if half a wave is wider than the pipe, the wave literally cannot fit through and dies instantly! 2) On a PCB, two fast digital wires running side by side are like neighbors sharing a paper-thin wall — the noisy "Aggressor" line leaks signal into the quiet "Victim" line (Crosstalk). Putting a grounded metal wall between them soundproofs the wall!',
    analogyTr:
      '1) İçi boş metal boru (Dalga Kılavuzu) dar bir kapı gibidir: yarım dalga boyu borudan genişse dalga içeri sığmaz ve anında söner! 2) PCB’de yan yana koşan iki hızlı yol ise ince duvarlı iki komşu gibidir — gürültülü "Saldırgan" yol sessiz "Kurban" yola sinyal sızdırır (Crosstalk). Araya topraklı metal duvar koymak ses yalıtımı yapar!',
    diagramId: 'waveguide-phased',
    diagramCaptionEn: 'Left: Below cutoff frequency fc = 6.56 GHz, waves cannot fit inside WR-90 and fade to zero. Right: On PCBs, via-stitched GND guard walls block crosstalk, while split GND slots radiate EMI!',
    diagramCaptionTr: 'Sol: Kesim frekansı fc = 6.56 GHz altında dalga WR-90’a sığmaz ve söner. Sağ: PCB’de topraklı duvar kuplajı keser; yarık GND üzerinden geçen yol ise EMI saçar!',
    steps: [
      {
        titleEn: 'Step 1 — Slam the Invisible Door on a Wave (WR-90)',
        titleTr: 'Adım 1 — Dalganın Yüzüne Görünmez Kapıyı Kapat (WR-90)',
        bodyEn:
          'Open the WR-90 Waveguide lab. At 10 GHz, waves cruise straight to Port 2. Slowly slide f₀ down below 6.56 GHz — watch the wave freeze and vanish inside an empty air pipe!',
        bodyTr:
          'WR-90 Dalga Kılavuzu deneyini aç. 10 GHz’de dalga Port 2’ye rahatça ulaşır. Şimdi f₀ sürgüsünü 6.56 GHz altına indir — tamamen boş hava borusunda dalganın anında donup sönmesini izle!',
      },
      {
        titleEn: 'Step 2 — Silence PCB Crosstalk With One Click',
        titleTr: 'Adım 2 — Tek Tıkla PCB Crosstalk (Kuplaj) Gürültüsünü Sustur',
        bodyEn:
          'Open the PCB Crosstalk lab. See energy jumping from the top Aggressor trace to the bottom Victim trace. Click "Add Ground Guard Shield" — crosstalk plunges by ~15 dB immediately!',
        bodyTr:
          'PCB Crosstalk deneyini aç. Üstteki Saldırgan yoldan alttaki Kurban yola sıçrayan dalgayı gör. "Toprak Koruma Duvarı Ekle" butonuna bas — kuplaj anında ~15 dB düşer!',
      },
      {
        titleEn: 'Step 3 — Drop Your Own KiCad / EasyEDA Gerber Board!',
        titleTr: 'Adım 3 — Kendi KiCad / EasyEDA Gerber Kartını Yükle!',
        bodyEn:
          'Click the teal "PCB" button in the top bar. Drag-and-drop any .gtl/.gbr Gerber file (or try the 2 built-in KiCad samples), click where you want Port 1 & Port 2, and simulate your actual board right in the browser (100% private, never uploaded)!',
        bodyTr:
          'Üst bardaki turkuaz "PCB" butonuna tıkla. Kendi .gtl/.gbr Gerber dosyanı sürükle-bırak (veya 2 hazır KiCad örneğini dene), Port 1 ve Port 2’yi tıkla ve gerçek kartını tamamen kendi tarayıcında test et!',
      },
    ],
    keyTakeawayEn:
      'Keep fast traces spaced apart (≥ 3× trace width), add grounded via-guards between sensitive lines, and NEVER route fast clocks across a split in the ground plane!',
    keyTakeawayTr:
      'Hızlı yolları birbirinden uzak tut (≥ 3× yol genişliği), hassas hatlar arasına GND via duvarı koy ve hızlı yolları ASLA toprak düzlemi yarığının üstünden geçirme!',
    formulas: [
      {
        labelEn: 'WR-90 Cutoff Frequency & Digital Edge Knee Frequency',
        labelTr: 'WR-90 Kesim Frekansı ve Dijital Kenar Frekansı',
        expr: 'f_c = c / (2 · a) = 6.56 GHz      |      f_knee ≈ 0.5 / t_rise',
        noteEn: 'Even a slow 10 MHz clock with sharp 0.2 ns edges creates 2.5 GHz EMI harmonics!',
        noteTr: 'Sadece 10 MHz’lik bir saat bile 0.2 ns keskin kenara sahipse 2.5 GHz’e kadar EMI gürültüsü üretir!',
      },
    ],
    labs: [
      {
        presetId: 'wr90-waveguide-cutoff',
        titleEn: 'Lab: WR-90 Waveguide (Slide Below 6.56 GHz!)',
        titleTr: 'Deney: WR-90 Dalga Kılavuzu (6.56 GHz Altını Dene!)',
        descEn: 'Witness sharp TE10 high-pass cutoff live with your own eyes.',
        descTr: 'TE10 kesim frekansını sürgüyü kaydırarak kendi gözünle gör.',
        badge: 'Waveguide',
      },
      {
        presetId: 'si-emc-split-ground',
        titleEn: 'Lab: Split Ground Plane EMI Slot Radiator',
        titleTr: 'Deney: Yarık GND Düzlemi EMI Yayılımı',
        descEn: 'Watch a ground gap turn into a noisy EMI antenna — then bridge it shut!',
        descTr: 'Toprak yarığının nasıl EMI vericisine dönüştüğünü gör ve köprüleyerek söndür!',
        badge: 'EMC / EMI',
      },
      {
        presetId: '__pcb_import__',
        titleEn: 'Tool: Import KiCad / EasyEDA PCB Gerber',
        titleTr: 'Araç: KiCad / EasyEDA Gerber PCB Yükleyici',
        descEn: 'Drop your own .gtl/.gbr copper layer or click a built-in KiCad sample.',
        descTr: 'Kendi .gtl/.gbr dosyanı yükle veya hazır KiCad örnekleriyle hemen başla.',
        badge: 'Gerber',
      },
    ],
    quiz: {
      questionEn: 'Two fast traces on your PCB are leaking noise into each other (Crosstalk). What is the most effective layout fix?',
      questionTr: 'PCB’ndeki iki hızlı sinyal yolu birbirine gürültü sızdırıyor (Crosstalk). En etkili yerleşim çözümü nedir?',
      optionsEn: [
        'Space them farther apart (3W rule) and place a grounded PEC/via guard wall between them',
        'Route them even closer together right across a split in the ground plane',
        'Paint the board a different color',
      ],
      optionsTr: [
        'Aralarını açmak (3W kuralı) ve ortaya alt GND’ye bağlı koruma duvarı (via guard) koymak',
        'Yolları iyice yaklaştırıp toprak yarığının üzerinden geçirmek',
        'Kartın lehim maskesi rengini değiştirmek',
      ],
      correctIdx: 0,
      explanationEn:
        'Awesome! Spacing reduces capacitive/inductive coupling dramatically, and a grounded via guard captures stray fields before they reach the victim trace!',
      explanationTr:
        'Harika! Mesafeyi açmak kuplajı ciddi oranda düşürür; ortaya koyulan topraklı via duvarı da kaçak alanları kurban yola ulaşmadan yakalar!',
    },
  },

  /* ==========================================================================
     CHAPTER 8 — YOUR FIRST CUSTOM BUILD FROM SCRATCH (5-MINUTE PROJECT)
     ========================================================================== */
  {
    id: 'ch8-build-your-own',
    number: 8,
    levelEn: 'Hands-On Project',
    levelTr: 'Uygulamalı Proje',
    readMins: 3,
    titleEn: 'Your First 5-Minute Project: Draw, Tune & Export a Lab Report',
    titleTr: 'İlk 5 Dakikalık Projen: Çiz, Optimize Et ve PDF Rapor Al',
    subtitleEn: 'Put everything together! Build your own structure on a blank FR-4 board and export real engineering files.',
    subtitleTr: 'Öğrendiğin her şeyi birleştir! Boş bir FR-4 kartta kendi tasarımını yap ve gerçek mühendislik raporu çıkar.',
    analogyTitleEn: 'You Have a Complete $50,000 RF Lab Right Inside Your Browser',
    analogyTitleTr: 'Tarayıcının İçinde Eksiksiz Bir RF Laboratuvarın Var',
    analogyEn:
      'Now that you understand waves, metal mirrors, GND floors, Ports, S11 dips, and radiation domes, follow these 4 quick steps to design something from scratch — or use the 1-click RF Synthesizer to generate an antenna at any frequency you dream up!',
    analogyTr:
      'Artık dalgaları, metal aynaları, GND zeminini, portları, S11 çukurlarını ve 3B lobları biliyorsun. Aşağıdaki 4 basit adımla sıfırdan kendi tasarımını yap — ya da tek tıkla RF Sentezleyici ile istediğin frekansta anten üret!',
    diagramId: 'cad-workflow',
    diagramCaptionEn: 'The simple 6-step RF workflow: Pick Board → Draw Cu & GND → Place P1/P2 → Check VNA → Auto-Optimize Sweep → Export PDF / Touchstone .s2p!',
    diagramCaptionTr: '6 adımlı sade RF iş akışı: Kartı Seç → Cu & GND Çiz → P1/P2 Koy → VNA Ölç → Otomatik Tarama → PDF / Touchstone .s2p İndir!',
    steps: [
      {
        titleEn: 'Step 1 — Open the Blank FR-4 Starter Board',
        titleTr: 'Adım 1 — Boş FR-4 Başlangıç Kartını Aç',
        bodyEn:
          'Click "Launch Blank FR-4 PCB Sandbox" below. It gives you a clean 1.6 mm FR-4 board, Bottom GND ON, and a ready-made 50 Ω starter feed line with Port 1.',
        bodyTr:
          'Aşağıdan "Boş FR-4 Başlangıç Kartı Aç" butonuna tıkla. Alt GND’si açık, 1.6 mm FR-4 kart ve hazır 50 Ω Port 1 besleme hattıyla temiz bir çalışma alanı açılır.',
      },
      {
        titleEn: 'Step 2 — Draw a Patch, Stub, or GND Shield (Keys R, C, P)',
        titleTr: 'Adım 2 — Bir Patch, Stub veya GND Duvarı Çiz (R, C, P Tuşları)',
        bodyEn:
          'Pick "Cu Trace" in the left Model Tree, press R, and drag a rectangle connected to the starter feed line! Want a GND via-pin? Pick "PEC/GND", press C, and draw a small circle!',
        bodyTr:
          'Sol panelden "Cu Trace" seç, R tuşuna bas ve başlangıç hattının ucuna bir dikdörtgen çiz! Bir GND via pini mi eklemek istiyorsun? "PEC/GND" seç, C’ye bas ve küçük bir daire koy!',
      },
      {
        titleEn: 'Step 3 — Measure VNA & Let Parametric Sweep Tune It',
        titleTr: 'Adım 3 — VNA ile Ölç ve Parametrik Tarama ile Ayarla',
        bodyEn:
          'Click "VNA" to see your S11 curve and Smith Chart. Then click the green "Sweep" button to let EM Studio automatically test 5–9 different widths or lengths and pick the deepest S11 match for you!',
        bodyTr:
          '"VNA"ya basıp S11 ve Smith grafiğini gör. Sonra yeşil "Tarama (Sweep)" aracıyla EM Studio’nun senin yerine 5–9 farklı boy/en deneyip en derin S11 uyumunu otomatik bulmasını izle!',
      },
      {
        titleEn: 'Step 4 — Download Your Lab Report & Real RF Files',
        titleTr: 'Adım 4 — Laboratuvar Raporunu ve RF Dosyalarını İndir',
        bodyEn:
          'Click the Report icon in the top bar to generate a printable PDF Lab Report (for homework or thesis), Touchstone .s1p/.s2p data, or a 1:1 mm SVG PCB mask!',
        bodyTr:
          'Üst bardaki Rapor ikonuyla ödev/tez için yazdırılabilir PDF Laboratuvar Raporu, Touchstone .s1p/.s2p verisi veya 1:1 mm SVG PCB maskesi indir!',
      },
    ],
    keyTakeawayEn:
      'Shortcuts: Space = Play/Pause · V = Select/Drag · R = Box · C = Circle/Via · P = Port · B = Probe · M = Ruler (mm & λ₀) · Ctrl+Z = Undo.',
    keyTakeawayTr:
      'Kısayollar: Boşluk = Başlat/Duraklat · V = Seç/Taşı · R = Kutu · C = Daire/Via · P = Port · B = Prob · M = Cetvel (mm & λ₀) · Ctrl+Z = Geri Al.',
    formulas: [
      {
        labelEn: 'Handy 50 Ω Microstrip Width Rule of Thumb',
        labelTr: 'Pratik 50 Ω Mikroşerit Yol Genişliği Kuralı',
        expr: '1.6 mm FR-4 → W_50Ω ≈ 3.05 mm     |     0.8 mm FR-4 → W_50Ω ≈ 1.5 mm',
        noteEn: 'Quick memory trick: on FR-4, a 50 Ω trace is roughly 1.9× wider than the board thickness!',
        noteTr: 'Akılda tutması kolay kural: FR-4 üzerinde 50 Ω yol genişliği kart kalınlığının yaklaşık 1.9 katıdır!',
      },
    ],
    labs: [
      {
        presetId: '__blank_pcb__',
        titleEn: 'Launch Blank FR-4 PCB Sandbox (50 Ω Starter)',
        titleTr: 'Boş FR-4 Çalışma Kartı Aç (50 Ω Başlangıç)',
        descEn: 'Clean board with Bottom GND ON & starter Port 1 — draw your own RF creation right now!',
        descTr: 'Alt GND açık ve Port 1 hazır temiz kart — hemen kendi RF tasarımını çiz!',
        badge: 'Build Now',
      },
      {
        presetId: '__rf_calc__',
        titleEn: '1-Click Auto-Design: RF Patch Synthesizer',
        titleTr: 'Tek Tıkla Tasarım: RF Patch Sentezleyici',
        descEn: 'Pick any frequency (e.g. 2.4, 5.8, or 10 GHz) and generate a full ready-to-run patch antenna!',
        descTr: 'İstediğin frekansı seç (ör. 2.4, 5.8 veya 10 GHz) ve çalışmaya hazır patch anten oluştur!',
        badge: 'Auto-Build',
      },
    ],
    quiz: {
      questionEn: 'You built a two-port PCB filter on the blank FR-4 board (Port 1 at input, Port 2 at output). How should Port 1 and Port 2 be set in "Model Tree → Ports" to measure S11 and S21?',
      questionTr: 'Boş FR-4 kartta iki portlu bir filtre çizdin (girişte Port 1, çıkışta Port 2). S11 ve S21 ölçmek için "Model & Malzeme → Portlar" içinde Port 1 ve Port 2 nasıl ayarlanmalı?',
      optionsEn: [
        'Port 1 = TX Driven Source (Red), Port 2 = RX / 50 Ω Load (Cyan)',
        'Both Port 1 and Port 2 turned OFF',
        'Delete Port 2 before running VNA',
      ],
      optionsTr: [
        'Port 1 = TX Kaynak (Kırmızı), Port 2 = RX / 50 Ω Yük (Mavi)',
        'İkisini de kapalı bırak',
        'VNA’dan önce Port 2’yi sil',
      ],
      correctIdx: 0,
      explanationEn:
        'Congratulations — you finished the entire EM 101 → Pro Textbook! Port 1 drives the wave (measuring S11) while Port 2 listens into a 50 Ω load (measuring S21). Happy engineering!',
      explanationTr:
        'Tebrikler — tüm EM 101 → Pro Ders Kitabını tamamladın! Port 1 dalgayı sürer (S11 ölçer), Port 2 ise 50 Ω yükte dinler (S21 ölçer). Başarılar!',
    },
  },
];
