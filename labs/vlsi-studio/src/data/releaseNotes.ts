import pkg from '../../package.json';

/** Single source of truth: automatically synced from package.json */
export const APP_VERSION: string = pkg.version;
export const SEEN_VERSION_STORAGE_KEY = 'vlsi-studio-seen-version';

export interface ReleaseHighlight {
  tagEn: string;
  tagTr: string;
  titleEn: string;
  titleTr: string;
  detailEn: string;
  detailTr: string;
  /** Optional 1-click example loader id */
  tryExampleId?: string;
  tryLabelEn?: string;
  tryLabelTr?: string;
}

export interface ReleaseEntry {
  version: string;
  dateEn: string;
  dateTr: string;
  headlineEn: string;
  headlineTr: string;
  highlights: ReleaseHighlight[];
}

export const RELEASE_NOTES: ReleaseEntry[] = [
  {
    version: '1.9.8',
    dateEn: 'Latest Release',
    dateTr: 'Son Sürüm',
    headlineEn:
      'Real Multi-Variant PDK Components (Per-Transistor Core/IO/LVT/HVT & PDK Passive .subckt Sim), Zero-Config PDK Folder Drop, ngspice-46 Model Sanitizer, Direct .gds.zip & 100× Faster 50k Full-Chip Extraction',
    headlineTr:
      'Gerçek Çok Varyantlı PDK Elemanları (Transistör Bazında Core/IO/LVT/HVT & PDK Pasif .subckt Sim), Tek Tıkla PDK Klasör Yükleme, ngspice-46 Model Uyumluluğu, Doğrudan .gds.zip & 100× Hızlı 50k Çıkarım',
    highlights: [
      {
        tagEn: 'PDK Components',
        tagTr: 'PDK Elemanları',
        titleEn: 'Per-Transistor Multi-Vt / Core+IO PDK Library & Real PDK Resistor / MIM Cap Simulation',
        titleTr: 'Transistör Bazında Çoklu Vt / Core+IO PDK Kütüphanesi & Gerçek PDK Direnç / MIM Cap Simülasyonu',
        detailEn:
          'Browse and stamp every discovered MOSFET variant (1.8V core, 3.3V IO, LVT, RVT, HVT) plus real PDK resistor and MIM capacitor models directly from + PDK, Schematic Composer, or Circuit → MOSFETs. Mix multiple device variants and passive subcircuits in a single ngspice-46 run with automatic multi-library corner routing.',
        detailTr:
          'Yüklenen PDK’daki tüm NMOS/PMOS varyantlarını (1.8V core, 3.3V IO, LVT, RVT, HVT) ve gerçek PDK direnç/MIM kapasitör modellerini doğrudan + PDK menüsünden, Şematik’ten veya Devre → MOSFETs listesinden seçip yerleştirin; aynı ngspice-46 simülasyonunda birden fazla transistör varyantı ve pasif .subckt birlikte koşsun.',
      },
      {
        tagEn: 'Pro PDK Folder',
        tagTr: 'PDK Klasör Yükleme',
        titleEn: 'Whole-Folder PDK Drop, SVRF/.rul DRC Parsers & Visual PDK Intake Report Card',
        titleTr: 'Tüm PDK Klasörünü Bırakma, SVRF/.rul DRC Ayrıştırıcı & Görsel PDK Uyum Raporu',
        detailEn:
          'Drop an entire PDK directory or pick via Select PDK Folder: VLSI Studio recursively filters docs/binaries, auto-deduplicates multi-variant stacks (highest M7–M12 metal stack & native SPICE priority), parses SVRF (.cal/.drc) and .rul DRC decks, wires single-active + dual-implant (DIFF + NPLUS/PPLUS) layers without collisions, and displays a collapsible PDK Intake Report Card.',
        detailTr:
          'Tüm PDK klasörünü sürükleyip bırakın veya Select PDK Folder ile seçin: doküman ve ikili dosyalar otomatik ayıklanır, en yüksek metal yığını (M7–M12) ve yerel SPICE modelleri otomatik seçilir, SVRF (.cal/.drc) ve .rul DRC kuralları ile tek aktif + çift implant (DIFF + NPLUS/PPLUS) katmanları çakışmasız bağlanır ve görsel PDK Uyum Raporu sunulur.',
      },
      {
        tagEn: 'ngspice-46 Core',
        tagTr: 'ngspice-46 Çekirdeği',
        titleEn: 'Clean-Room ngspice-46 BSIM3/BSIM4 Sanitizer, O(N) .scs Transpiler & 4/5/6-Port Subckts',
        titleTr: 'ngspice-46 BSIM3/BSIM4 Parametre Uyumluluğu, O(N) .scs Dönüştürücü & 4/5/6-Pin Subckt',
        detailEn:
          'Exact open-source ngspice-46 parameter allowlists (LEVEL 1/2/3/8/14/49/54) eliminate WASM strtod aborts, smart device-anchored .lib entrypoint routing prevents passive decks from hijacking MOSFET corners, partial .prot/.unprot stripping preserves plaintext models, spaced continuations & reserved subckt params are normalized, and 5/6-terminal RF/triple-well subckts bias cleanly.',
        detailTr:
          'Açık kaynak ngspice-46 parametre izin listeleri WASM strtod çökmelerini önler; akıllı .lib giriş noktası seçimi pasif kütüphanelerin köşe seçimini devralmasını engeller; kısmi .prot/.unprot ayıklama, + devam satırı birleştirme ve 5/6 pinli RF/triple-well .subckt öngerilimi sayesinde BSIM3/BSIM4 kütüphaneleri yerel tarayıcıda doğrudan yakınsar.',
      },
      {
        tagEn: '50k Full-Chip',
        tagTr: '50k Tam-Çip Hızı',
        titleEn: 'Direct .gds.zip Support, 100× Faster 50k Spatial Extraction & Clickable LOD / DRC Guidance',
        titleTr: 'Doğrudan .gds.zip Desteği, 100× Hızlı 50k Uzamsal Çıkarım & Tıklanabilir LOD / DRC Rehberi',
        detailEn:
          'Open .gds.zip archives natively with zero dependencies, extract 50,000-polygon chips in milliseconds via integer-keyed 2D SpatialRectGrid + O(V²) Prim MST + lazy 120 KB SPICE preview, inspect clickable LOD N ? popovers and 1-click Circuit → MOSFET zoom, and get merged-polygon MIN_WIDTH DRC + S/D diode antenna relief.',
        detailTr:
          'Harici kütüphanesiz doğrudan .gds.zip açın; 2B SpatialRectGrid uzamsal indeks, O(V²) Prim MST ve 120 KB özet SPICE önizleme ile 50.000 poligonluk çipleri milisaniyeler içinde çıkarın; tıklanabilir LOD N ? bilgi kartı, Devre → MOSFET tek tık odaklanma ve birleşik çokgen MIN_WIDTH DRC + S/D diyot anten rahatlamasından yararlanın.',
      },
    ],
  },
  {
    version: '1.9.7',
    dateEn: 'v1.9.7',
    dateTr: 'v1.9.7',
    headlineEn:
      '70–100+ MB Streaming Web-Worker GDSII (.gds / .gds.gz), Clean-Room Multi-File PDK Stack (.tf / display.drf / .layermap / .scs / .lib), Full-Chip Pad-Preserving Render (77× Faster Sign-Off) & Live % Progress Bars Everywhere',
    headlineTr:
      '70–100+ MB Akışlı Web-Worker GDSII (.gds / .gds.gz), Çok Dosyalı Clean-Room PDK Yükleyici (.tf / display.drf / .layermap / .scs / .lib), Pad Koruyucu Tam-Çip Çizim (77× Hızlı Sign-Off) & Her Yüklemede Canlı % İlerleme Çubukları',
    highlights: [
      {
        tagEn: '70+ MB GDSII',
        tagTr: '70+ MB GDSII',
        titleEn: 'Streaming Web-Worker GDSII / .gds.gz Engine with Pad-Preserving Full-Chip Import & Export',
        titleTr: 'Pad Koruyucu Tam-Çip İçe/Dışa Aktarımlı Web-Worker GDSII / .gds.gz Motoru',
        detailEn:
          'Open and export multi-million-shape tape-out dies (70–100+ MB .gds and gzip-compressed .gds.gz) off the main thread in milliseconds with compact Int32 storage, O(unique_cells) DAG inspection, fair water-filling + log-area structural priority (preserving every bond pad, power ring, ESD macro, and core cell), automatic visual styling for unmapped GDS layers, and an active-PDK layer mismatch banner.',
        detailTr:
          'Milyonlarca poligonluk gerçek çip dosyalarını (70–100+ MB .gds ve sıkıştırılmış .gds.gz) ana iş parçacığını dondurmadan milisaniyeler içinde açın ve dışa aktarın: kompakt Int32 bellek, adil hücre kotası + alan-öncelikli seçim (tüm bond pad, güç halkası ve makrolar korunur), eşleşmeyen GDS katmanları için otomatik görsel katman boyama ve aktif PDK katman uyumsuzluk uyarısı.',
      },
      {
        tagEn: 'Multi-File PDK',
        tagTr: 'Çok Dosyalı PDK',
        titleEn: 'Clean-Room Multi-File PDK Importer (.tf + display.drf + .layermap + .lib / .l / .scs)',
        titleTr: 'Çok Dosyalı Clean-Room PDK İçe Aktarıcı (.tf + display.drf + .layermap + .lib / .l / .scs)',
        detailEn:
          'Select or drag-and-drop multiple open/custom PDK files together in browser memory: S-expression technology files paired with display.drf colors, stream layer maps, and nested .lib/.l/.inc/.scs BSIM3/BSIM4/PSP103 corner decks mounted directly into ngspice-46 with zero server uploads.',
        detailTr:
          'Birden fazla PDK dosyasını tarayıcı belleğinde tek seferde birleştirin: .tf teknoloji dosyalarıyla eşleştirilen display.drf renkleri, katman haritaları ve iç içe .lib/.l/.inc/.scs BSIM3/BSIM4/PSP103 köşe modelleri doğrudan yerel ngspice-46 içine yüklenir.',
      },
      {
        tagEn: 'Zero-Freeze UX',
        tagTr: 'Donmasız Akış',
        titleEn: 'Instant Startup Recovery, 77× Faster Large-Die Sign-Off & Mandatory Live % Progress Bars',
        titleTr: 'Anında Açılış, 77× Hızlı Büyük Çip Sign-Off & Her Büyük Yüklemede Canlı % Çubuğu',
        detailEn:
          'Fixed low-zoom frustum culling on millimeter-scale dies, eliminated the 5.5 s CMP tile stall (72 ms), added deferred instant boot for >4,000-shape saved chips with 1-click Load Chip, and wired non-blocking % progress bars across GDS/PDK/JSON/Magic open, replace, restore, and export.',
        detailTr:
          'Milimetre ölçekli çiplerde düşük yakınlaştırma kırpılması ve 5.5 sn süren CMP yoğunluk takılması (72 ms) giderildi; >4.000 şekilli kayıtlı çipler için anında açılış + tek tık Load Chip ve tüm GDS/PDK/proje açma, geri yükleme ve dışa aktarma adımlarına canlı % ilerleme çubuğu eklendi.',
      },
    ],
  },
  {
    version: '1.9.6',
    dateEn: 'v1.9.6',
    dateTr: 'v1.9.6',
    headlineEn:
      'Live 3D SPICE Replay inside 3D Silicon Explorer (60 FPS GPU Voltage Texture + 3D Channel, Metal & Vertical Via Current Streams) and Multi-File Verilog & `include RTL → GDSII Support',
    headlineTr:
      '3B Silikon Gezgini İçinde Canlı SPICE Tekrarı (60 FPS GPU Gerilim Dokusu + 3B Kanal, Metal & Dikey Via Akım Akışları) ve Çoklu Dosya Verilog & `include RTL → GDSII Desteği',
    highlights: [
      {
        tagEn: '3D SPICE Replay',
        tagTr: '3B SPICE Tekrarı',
        titleEn: 'Walk Inside Live BSIM4.8 .TRAN Waveforms & 3D Current Streams at 60 FPS',
        titleTr: 'Canlı BSIM4.8 .TRAN Dalgaları ve 3B Akım Akışları İçinde 60 FPS Gezin',
        detailEn:
          'Launch 3D Walk directly from Replay SPICE on Silicon (or press P / click SPICE Live inside 3D Silicon Explorer). A zero-rebuild WebGL2 GPU texture updates every M1–M6 metal bridge, poly gate, diffusion, and tungsten via at 60 FPS while glowing 3D carrier streams flow across conducting MOSFET channels, active traces, and vertical via shafts—with live standing-wire V(t), I_DD(t), and Assembly CPU cycle telemetry.',
        detailTr:
          'Silikonda SPICE Tekrarı çubuğundan tek tıkla 3B Gez’e geçin (veya 3B Silikon Gezgini içinde P / Canlı SPICE’a basın). Sıfır geometri yeniden kurulumlu WebGL2 GPU dokusu tüm M1–M6 köprülerini, poly kapıları ve viaları 60 FPS renklendirirken iletimdeki MOSFET kanallarında, metal yollarda ve dikey via sütunlarında 3B akım parçacıkları akar; bastığınız hattın anlık V(t) gerilimi, I_DD(t) ve CPU Assembly komutu canlı izlenir.',
      },
      {
        tagEn: 'Multi-File RTL',
        tagTr: 'Çoklu Dosya RTL',
        titleEn: 'Multi-File Verilog / SystemVerilog Projects, `include Resolution & Auto Testbench Filtering',
        titleTr: 'Çoklu Dosya Verilog / SystemVerilog Projeleri, `include Çözümleyici & Otomatik Testbench Eleme',
        detailEn:
          'Open or drag-and-drop multiple .v, .sv, and .vh files directly into RTL → GDSII Studio with monochrome CAD file tabs, comment-aware missing `include pre-flight detection with 1-click quick-add, cross-file `define macro ordering, automatic standalone testbench skipping (including task-bearing testbenches), and a built-in Multi-File ALU (`include) preset verified across all 7 PDKs.',
        detailTr:
          'RTL → GDSII Stüdyosu’nda birden fazla .v, .sv ve .vh dosyasını çoklu seçin veya sürükle-bırak açın: sade CAD dosya sekmeleri, eksik `include dosyaları için tek tık hızlı ekleme, çapraz dosya `define makro sıralaması, 0-portlu testbench’lerin otomatik elenmesi ve 7 PDK’nın tamamında 0 DRC + LVS Clean doğrulanan hazır Çoklu Dosya ALU (`include) örneği.',
      },
    ],
  },
  {
    version: '1.9.5',
    dateEn: 'v1.9.5',
    dateTr: 'v1.9.5',
    headlineEn:
      'Projects Workspace (IndexedDB Auto-Save, Ctrl+S Local Disk Sync & Browser-Native Dropbox / Google Drive OAuth2), Full-Screen RTL → GDSII Studio with Verilog Auto-Sanitizer, Analog Sense Live X-Ray & Zero-Flash CAD Polish',
    headlineTr:
      'Projeler Çalışma Alanı (IndexedDB Otomatik Kayıt, Ctrl+S Yerel Disk & Tarayıcı İçi Dropbox / Google Drive OAuth2), Tam Ekran RTL → GDSII Stüdyosu + Verilog Otomatik Temizleyici, Analog Sense Canlı X-Ray & Sade CAD Arayüzü',
    highlights: [
      {
        tagEn: 'Projects & Cloud',
        tagTr: 'Proje & Bulut',
        titleEn: 'Multi-Project Workspace, IndexedDB Auto-Save, Ctrl+S Disk Sync & Dropbox / Google Drive OAuth2',
        titleTr: 'Çoklu Proje Yöneticisi, IndexedDB Otomatik Kayıt, Ctrl+S Disk & Dropbox / Google Drive OAuth2',
        detailEn:
          'Never lose layout or schematic progress on refresh: every edit auto-saves locally to IndexedDB with vector silicon thumbnails and seamless F5 session recovery (Layout + Schematic + Subcells/RTL + LVS + SPICE). Bind a .vlsi.json file in any local Drive, Dropbox, OneDrive, or Git folder for direct in-place Ctrl+S writes, drag-and-drop project/GDS files onto the canvas, or connect Dropbox (OAuth2 PKCE App Folder) / Google Drive (drive.file) directly from the browser for bidirectional sync.',
        detailTr:
          'Sayfa yenilense bile tek bir çizim kaybolmaz: her değişiklik vektör silikon önizlemeleriyle tarayıcıdaki IndexedDB’ye otomatik kaydedilir ve F5 sonrası kaldığı yerden açılır (Layout + Şema + Alt Hücre/RTL + LVS + SPICE). Masaüstü Drive/Dropbox/OneDrive/Git klasöründeki bir .vlsi.json dosyasını bağlayarak Ctrl+S ile doğrudan üzerine yazın, sürükle-bırak açın veya doğrudan tarayıcıdan Dropbox (OAuth2 PKCE) / Google Drive (drive.file) ile çift yönlü senkronlayın.',
      },
      {
        tagEn: 'RTL Studio & Lint',
        tagTr: 'RTL Stüdyo & Lint',
        titleEn: 'Full-Screen RTL → GDSII IDE Workbench, Top-Bar RTL Access & Non-Synthesizable Verilog Sanitizer',
        titleTr: 'Tam Ekran RTL → GDSII Stüdyosu, Üst Çubuk RTL Erişimi & Sentezlenemeyen Verilog Temizleyici',
        detailEn:
          'Promoted RTL → GDSII to a dedicated full-screen IDE with line-numbered Verilog editing, .v file upload, 1-click top-bar RTL & Guide access, and an intelligent pre-synthesis sanitizer (RTL Lint tab) that automatically strips simulation-only `timescale, $display/$monitor/$finish, initial blocks, #delays (preserving #(parameter ...)), and 0-port testbenches while warning on non-synthesizable constructs.',
        detailTr:
          'RTL → GDSII artık satır numaralı Verilog editörü, .v dosya yükleme, üst çubuktan tek tıkla RTL & Rehber erişimi ve akıllı ön-sentez temizleyici (RTL Lint sekmesi) ile tam ekran bir stüdyo: simülasyona özel `timescale, $display/$finish, initial, #gecikme (parametre #(W=2) korunarak) ve 0-portlu testbench blokları otomatik yoksayılır.',
      },
      {
        tagEn: 'Analog Sense X-Ray',
        tagTr: 'Analog Sense X-Ray',
        titleEn: 'Live Analog Layout X-Ray (Common-Centroid Symmetry, Vos, Sakurai–Tamaru C_c PEX & Dummy-Poly STI)',
        titleTr: 'Canlı Analog Serim X-Ray (Common-Centroid Simetri, Vos, Sakurai–Tamaru C_c PEX & Dummy-Poly STI)',
        detailEn:
          'Toggle Analog Sense (Shift+A or Modes) to visualize differential-pair / current-mirror common-centroid axes, thermal-gradient offset estimates (Vos), inter-net 2D/3D coupling capacitance arcs (with real C_c injection into BSIM4.8 post-layout PEX), STI/LOD outer-edge dummy-poly audits, and live transistor operating-region badges directly on the mask layout.',
        detailTr:
          'Analog Sense (Shift+A veya Modlar) ile diferansiyel çift / akım aynası ağırlık merkezi simetrisi, tahmini ofset (Vos), iletkenler arası Sakurai–Tamaru kuplaj kapasitesi yayları (BSIM4.8 PEX’e gerçek C_c enjeksiyonuyla), STI/LOD kenar dummy-poly denetimi ve canlı transistör çalışma bölgesi etiketleri doğrudan maske üzerinde görüntülenir.',
      },
      {
        tagEn: 'Precision CAD Polish',
        tagTr: 'Sade CAD Deneyimi',
        titleEn: 'Zero-Flash Minimalist Launch Splash, Velvet Modal Choreography & Monochrome Desktop CAD Menus',
        titleTr: 'Sıfır-Flaş Minimalist Açılış Ekranı, Yumuşak Pencere Geçişleri & Sade Monokrom CAD Menüleri',
        detailEn:
          'Added a serene pure-vector obsidian launch splash (~6 KB, zero boot flash, replayable in Settings), smooth open/close modal choreography across every studio window, a distilled single-focus Welcome & Educational Notice dialog (zero stacked startup toasts), monochrome File/Generate menus with keyboard shortcuts, and 3-tier Schematic LOD.',
        detailTr:
          'Sıfır flaşlı saf vektör açılış ekranı (~6 KB, Ayarlar’dan tekrar izlenebilir), tüm pencerelerde yumuşak açılış/kapanış geçişleri, tek odaklı sadeleştirilmiş Welcome/Eğitim uyarısı (üst üste binen bildirimler kaldırıldı), kısayollu monokrom Dosya/Üret menüleri ve 3 kademeli Şema LOD eklendi.',
      },
    ],
  },
  {
    version: '1.9.0',
    dateEn: 'Previous Release',
    dateTr: 'Önceki Sürüm',
    headlineEn:
      'Advanced Place & Route (Simulated Annealing & Flipped Shared-Rail), 1,088-MOSFET CPU Assembly on Real BSIM4.8 Silicon, Replay on Silicon, Graphite Desktop EDA Redesign & Step-by-Step Workflow Guides',
    headlineTr:
      'Gelişmiş Yerleştirme & Yönlendirme (Simulated Annealing & Flipped Shared-Rail), 1.088 MOSFET’li CPU’da Gerçek BSIM4.8 Assembly, Silikonda Canlı Oynatma, Grafit Masaüstü EDA Arayüzü & Adım Adım Rehberler',
    highlights: [
      {
        tagEn: 'Assembly on BSIM4',
        tagTr: 'BSIM4 Assembly',
        titleEn: 'Run Real Assembly & Bus Vector Programs on 1,088+ Synthesized BSIM4.8 MOSFETs',
        titleTr: '1.088+ Sentezlenmiş BSIM4.8 MOSFET Üzerinde Gerçek Assembly & Bus Vektörleri',
        detailEn:
          'Synthesize the built-in 294-cell / 1,088-MOSFET 4-Bit Harvard RISC CPU (or any custom Verilog-2005 design), write Assembly (RST, LDI, MOVB, ADD, SUB, AND, XOR, NOP, JZ) or universal bus vectors compiled to setup/hold-safe SPICE PWL stimuli, inspect transistor-verified cycle traces (PC, ACC, REG_B, CF, ZF), probe real Sky130A setup-time f_max limits (8 ns vs. 4 ns), and animate live register voltages directly on Metal 1–3 via Replay on Silicon.',
        detailTr:
          '294 hücre / 1.088 MOSFET’li 4-Bit Harvard RISC CPU (veya kendi Verilog-2005 tasarımınız) sentezleyip Assembly (RST, LDI, MOVB, ADD, SUB, AND, XOR, NOP, JZ) veya evrensel veri yolu vektörlerini setup/hold korumalı SPICE PWL sinyallerine derleyin; transistör doğrulamalı çalışma izini (PC, ACC, REG_B, CF, ZF) ve gerçek Sky130A setup-time sınırını (8 ns vs. 4 ns) inceleyip Silikonda Oynat ile Metal 1–3 üzerinde canlı izleyin.',
      },
      {
        tagEn: 'Advanced P&R',
        tagTr: 'Gelişmiş P&R',
        titleEn: 'Simulated Annealing, Flipped Shared-Rail, Over-the-Cell Manhattan (M2–M5) Router & Design Reports',
        titleTr: 'Simulated Annealing, Ters Ortak Ray, Hücre Üstü Manhattan (M2–M5) Yönlendirici & Tasarım Raporu',
        detailEn:
          'Switch live (<10 ms) between Topological, Barycenter, and Simulated Annealing placement, Standard vs. ASIC Flipped Shared-Rail alternating rows, and Left-Edge (M2/M3), Dedicated, or PDK-aware Over-the-Cell Manhattan HVHV (M2–M5) routing (up to -82% die area & -57% HPWL on the 1,088-MOS CPU with an educational Manhattan & inter-layer coupling trade-off guide) — plus printable/PDF & Markdown RTL Design Reports, deep 0.02× zoom-out, O(1) fast 3D Silicon Explorer, and lag-free 1,088-MOSFET SPICE.',
        detailTr:
          'Yosys’i yeniden çalıştırmadan (<10 ms) Topological, Barycenter ve Simulated Annealing yerleşimi, Standart vs. ASIC Ters Ortak Ray satırları ile Left-Edge (M2/M3), Ayrı Ray veya PDK-duyarlı Hücre Üstü Manhattan (M2–M5) yönlendirmeyi canlı kıyaslayın (1.088 MOS CPU’da -%82 alan & -%57 HPWL, Manhattan ve kuplaj uyarısıyla); ayrıca yazdırılabilir/PDF & Markdown RTL Tasarım Raporu, 0.02× derin zoom-out ve hızlı 3B Silikon Keşfi eklendi.',
      },
      {
        tagEn: 'Graphite EDA & Guides',
        tagTr: 'Grafit EDA & Rehber',
        titleEn: 'Graphite Desktop Workstation UI, 5-Tab Inspector, Lazy Schematic (-193 KB) & Step-by-Step Guides',
        titleTr: 'Grafit Masaüstü EDA Arayüzü, 5 Sekmeli Panel, Lazy Şema (-193 KB) & Adım Adım Rehberler',
        detailEn:
          'Replaced blue-tinted web surfaces with a calm matte Graphite/Carbon workstation theme so CMOS mask layers pop cleanly, unified the right inspector into 5 spacious flush tabs (SPICE, LVS, Circuit, DRC, Sim) with collapsible SPICE options, lazy-loaded Schematic Composer (-193 KB initial JS), added a non-intrusive interactive Workflow Guide (Guide button & Welcome quick-start), and kept 1-click Modes access.',
        detailTr:
          'Varsayılan arayüz CMOS maske katmanlarını öne çıkaran mat Grafit/Karbon masaüstü EDA paletine geçirildi; sağ panel 5 ferah sekmeye (SPICE, LVS, Circuit, DRC, Sim) ve katlanabilir SPICE ayarlarına sadeleştirildi; Şema Editörü isteğe bağlı yüklenecek şekilde bölündü (-193 KB ilk JS) ve tüm ana akışları sırayla gösteren etkileşimli Rehber (Guide) paneli eklendi.',
      },
      {
        tagEn: 'Substrate ERC',
        tagTr: 'Alttaş ERC',
        titleEn: 'Guard-Ring & Substrate Soft-Connect DRC/ERC (Catches Silent VDD–GND Wafer Shorts)',
        titleTr: 'Koruma Halkası & P-Substrat Soft-Connect DRC/ERC (Sessiz VDD–GND Kısa Devre Koruması)',
        detailEn:
          'Detects classic real-silicon tape-out failures that standard RC post-layout extractors miss: P-Tap wired to VDD across the shared conductive P-Substrate (SUBSTRATE.VDD_GND_SHORT), active signals shorted to GND via P-Tap (SUBSTRATE.SOFT_SHORT), N-Tap tied to GND causing forward-biased well latch-up (WELL.NTAP_TIED_TO_GND), plus geometric N-Tap-outside-N-Well and P-Tap-inside-N-Well polarity errors — while respecting Triple-Well isolated Deep N-Well P-Wells.',
        detailTr:
          'Klasik RC post-layout simülasyonlarının kaçırabildiği ölümcül gerçek çip hatalarını yakalar: ortak P-Substrat üzerinden VDD’ye bağlı P-Tap (SUBSTRATE.VDD_GND_SHORT), P-Tap üzerinden GND’ye kısa devre olan sinyaller (SUBSTRATE.SOFT_SHORT), GND’ye bağlı N-Tap / ileri yönlü kuyu latch-up’ı (WELL.NTAP_TIED_TO_GND), N-Well dışında N-Tap ve N-Well içinde P-Tap polarite hataları — Triple-Well izole Deep N-Well P-Kuyularına saygı duyarak.',
      },
    ],
  },
  {
    version: '1.8.4',
    dateEn: 'Previous Release',
    dateTr: 'Önceki Sürüm',
    headlineEn:
      'Real Yosys 0.57 WASM Verilog-to-GDSII Synthesis, Mixed-Signal Hard Macros, Incremental Macro Re-Spin (ECO) & SPICE Period/DC Persistence',
    headlineTr:
      'Gerçek Yosys 0.57 WASM Verilog→GDSII Sentezi, Mixed-Signal Hard Macro, Yerinde Makro Güncelleme (ECO) & SPICE Periyot/DC Kalıcılığı',
    highlights: [
      {
        tagEn: 'Yosys 0.57 WASM',
        tagTr: 'Yosys 0.57 WASM',
        titleEn: 'Lazy-Loaded Open-Source Yosys + ABC Synthesis for Combinational & Sequential Verilog',
        titleTr: 'Kombinasyonel & Ardışıl Verilog için İsteğe Bağlı Açık Kaynak Yosys + ABC Sentezi',
        detailEn:
          'Integrated ISC-licensed Yosys 0.57 WASM + ABC in a self-hosted, on-demand Web Worker with an explicit one-time ~10.8 MB download disclosure, live progress & cancel controls, instant 0 MB offline Boolean fallback, multi-row standard-cell P&R with Left-Edge M2 track packing and M3 vertical spines, gate-level Verilog (.v) & Yosys stat inspection, and 0-DRC / LVS-clean GDSII export.',
        detailTr:
          'ISC lisanslı Yosys 0.57 WASM + ABC motoru, tek seferlik ~10,8 MB indirme uyarısı, canlı % ilerleme/iptal ve 0 MB çevrimdışı Boolean modu ile isteğe bağlı Web Worker olarak eklendi; çok satırlı P&R, Left-Edge M2 kanal paketleme, M3 omurga, kapı seviyesi Verilog (.v) & stat günlüğü ve 0 DRC / LVS temiz GDSII çıktısı sunuyor.',
      },
      {
        tagEn: 'Hard Macro & ECO',
        tagTr: 'Hard Macro & ECO',
        titleEn: 'Mixed-Signal Hard Macro Insertion, Clean Module-Only Pins & In-Place Macro Re-Spin',
        titleTr: 'Mixed-Signal Hard Macro Ekleme, Temiz Modül Pinleri & Yerinde Makro Güncelleme',
        detailEn:
          'Insert synthesized Verilog blocks directly alongside existing analog/CMOS circuits as origin-anchored SREF Hard Macros with external-only Verilog I/O + VDD/GND pins (clean 6-pin schematic blocks and .subckt headers), edit 2 lines of Verilog via the on-canvas Edit RTL button, and update only that macro in place while keeping the rest of the chip pinned. Also fixed SPICE Period/T_stop retention when adding DC biases or switching right-panel tabs.',
        detailTr:
          'Sentezlenen Verilog blokları mevcut analog/CMOS devrelerin yanına yalnızca modül portlarını açan SREF Hard Macro olarak eklenebilir (temiz şematik bloklar ve .subckt başlıkları); tuvaldeki Edit RTL butonu ile Verilog düzenlenip çipin kalanı sabit kalarak yalnızca o makro yerinde güncellenebilir. Ayrıca DC bias değişimi ve sekme geçişlerinde SPICE Periyot/T_stop kalıcılığı düzeltildi.',
      },
    ],
  },
  {
    version: '1.8.3',
    dateEn: 'Previous Release',
    dateTr: 'Önceki Sürüm',
    headlineEn:
      'True Hierarchical SPICE .subckt / X-Instance Extraction, Hierarchical SDL Layout & Multi-Level LVS Equivalence',
    headlineTr:
      'Gerçek Hiyerarşik SPICE .subckt / X-Örneği Çıkarımı, Hiyerarşik SDL Serimi & Çok Katmanlı LVS Eşdeğerliği',
    highlights: [
      {
        tagEn: 'Hierarchical .subckt',
        tagTr: 'Hiyerarşik .subckt',
        titleEn: 'Post-Order SPICE .subckt / X-Instance Export & Recursive Hierarchical LVS',
        titleTr: 'Post-Order SPICE .subckt / X-Örneği Dışa Aktarımı & Özyinelemeli Hiyerarşik LVS',
        detailEn:
          'Upgraded the hierarchy, schematic, and SPICE engines so multi-level SREF/subcell layouts and block schematics emit true post-order .subckt definitions with X-instances, strict internal net scoping without sibling shorts, hierarchical Schematic-Driven Layout (SDL) placement, and full LVS + ngspice-46 BSIM4 equivalence.',
        detailTr:
          'Hiyerarşi, şema ve SPICE motorları çok katmanlı SREF/alt-hücre tasarımlarından gerçek post-order .subckt tanımları ve X-örnekleri üretecek şekilde yükseltildi; kardeş düğüm çakışması olmadan katı iç ağ izolasyonu, hiyerarşik SDL serimi ve tam LVS + ngspice-46 BSIM4 eşdeğerliği eklendi.',
      },
    ],
  },
  {
    version: '1.8.2',
    dateEn: 'Previous Release',
    dateTr: 'Önceki Sürüm',
    headlineEn:
      'Precision EDA Instrument UI Overhaul, IBM Plex Sans + JetBrains Mono Typography, Instant Synchronous Theme Switching, 43% Lighter Initial Load & Full Modal Polish',
    headlineTr:
      'Hassas EDA Enstrüman Arayüz Yenilemesi, IBM Plex Sans + JetBrains Mono Tipografi, Anlık Senkron Tema Geçişi, %43 Daha Hafif İlk Yükleme & Tüm Modallarda Bütünleşik Cila',
    highlights: [
      {
        tagEn: 'Instrument UI',
        tagTr: 'Enstrüman Arayüzü',
        titleEn: 'IBM Plex Sans + JetBrains Mono Typography, Tabular Numerals & Calm CAD Chrome',
        titleTr: 'IBM Plex Sans + JetBrains Mono Tipografi, Sabit Genişlikli Sayılar & Sade CAD Şeridi',
        detailEn:
          'Upgraded typography across the entire studio to IBM Plex Sans + JetBrains Mono with universal tabular-nums so coordinates, zoom readouts, MOSFET W/L ratios, and SPICE telemetry never jitter. Unified top toolbars, floating glass canvas HUD capsules, flush hairline inspector tabs, 3-cell Active PDK spec strip, active mask swatch in the status footer, and all 15 studio modals (Pro SPICE Scope, Schematic Composer, 3D Stack, Fab Time-Machine, Litho/OPC, Microscope, JEDEC Package, PCells, RTL→GDSII, Textbook) under one cohesive precision-instrument visual language.',
        detailTr:
          'Tüm stüdyo tipografisi tam Türkçe destekli IBM Plex Sans + JetBrains Mono ve tabular-nums ile yenilendi; imleç koordinatları, zoom ve SPICE okumaları artık hiç titremeden hizalanıyor. Üst araç çubuğu, tuval HUD kapsülleri, düz alt-çizgili sekmeler, 3 bölmeli Aktif PDK şeridi, alt çubuk katman göstergesi ve tüm 15 modal (Pro SPICE Osiloskop, Şema Editörü, 3B, Fabrika, Litografi, Mikroskop, JEDEC Paket, PCell, RTL→GDSII, Ders Kitabı) tek bir tutarlı enstrüman tasarım dilinde birleştirildi.',
      },
      {
        tagEn: 'Instant Themes',
        tagTr: 'Anlık Temalar',
        titleEn: 'Single-Frame Synchronous Dark ↔ Light Paper Switching & Complete Daylight Contrast',
        titleTr: 'Tek Karede Senkron Koyu ↔ Aydınlık Kağıt Geçişi & Tam Sınıf Projektörü Kontrastı',
        detailEn:
          'Added synchronous single-frame theme switching (zero dark/light color transition lag), completed WCAG AA contrast tokens across all 12 themes (including Industrial Paper Light, Sakura Blush & Lavender Atelier) while strictly preserving physical CMOS mask colors, redesigned the Schematic Composer component palette, and tuned 1280px laptop, 1440px desktop, and 390px mobile headers for zero clipping or overlap.',
        detailTr:
          'Koyu ↔ Aydınlık tema geçişi tek karede anlık ve gecikmesiz çalışacak şekilde güncellendi; fiziksel CMOS maske renkleri korunarak tüm 12 temada (Aydınlık Kağıt, Sakura, Lavender dahil) WCAG AA kontrast tokenları tamamlandı, Şema Editörü bileşen paleti yenilendi ve 1280px / 1440px / 390px ekranlarda sıfır taşma sağlandı.',
      },
      {
        tagEn: '43% Lighter Load',
        tagTr: '%43 Daha Hafif',
        titleEn: 'On-Demand Modal Code-Splitting (-43% Initial JS) & Full Dialog Accessibility',
        titleTr: 'İsteğe Bağlı Modal Parçalama (-%43 İlk JS) & Tam Klavye/Modal Erişilebilirliği',
        detailEn:
          'Code-split 16 heavy studio modals and the SPICE workbench on demand — cutting the initial main JS bundle by 43% (750 KB → 436 KB gzipped) and trimming CSS size by 19 KB — alongside universal modal dialog ARIA attributes, keyboard focus-visible rings, and motion-preference support.',
        detailTr:
          '16 büyük stüdyo modalı ve SPICE simülatörü isteğe bağlı yüklenecek şekilde bölünerek ilk JS açılış paketi %43 küçültüldü (750 KB → 436 KB gzip) ve CSS 19 KB hafifletildi; tüm modallara erişilebilirlik ARIA öznitelikleri ve klavye odak halkaları eklendi.',
      },
    ],
  },
  {
    version: '1.8.1',
    dateEn: 'Previous Release',
    dateTr: 'Önceki Sürüm',
    headlineEn:
      '60 FPS 3-Tier LOD Rendering Engine, Precomputed O(N) Geometry Cache, Clean CMP Dummy-Fill Net Isolation & 3D Silicon Explorer Mobile Gamepad Overhaul',
    headlineTr:
      '60 FPS 3 Katmanlı LOD Çizim Motoru, Ön-Hesaplamalı O(N) Geometri Önbelleği, Temiz CMP Dummy-Fill Ağ İzolasyonu & 3B Silisyum Gezgini Mobil Oyun Kumandası',
    highlights: [
      {
        tagEn: '60 FPS LOD Engine',
        tagTr: '60 FPS LOD Motoru',
        titleEn: 'Automatic 3-Tier Level-of-Detail (LOD 0 / 1 / 2) & O(N) Precomputed Edge Cache',
        titleTr: 'Otomatik 3 Katmanlı Detay Seviyesi (LOD 0 / 1 / 2) & O(N) Kenar Önbelleği',
        detailEn:
          'Replaced per-frame O(N²) edge-merging, per-frame hierarchy flattening, and per-frame CanvasPattern GPU allocations with a precomputed O(N) edge cache, WeakMap hatch pattern cache, zero-allocation viewport frustum culling, Macro Cell LOD proxies, adaptive major grid scaling, and O(1) batched multi-selection — keeping pan, zoom, and 900+ shape selection buttery smooth at 60 FPS even with 1,800+ CMP dummy tiles.',
        detailTr:
          'Her karede çalışan O(N²) kenar birleştirme, hiyerarşi düzleştirme ve CanvasPattern GPU tahsisleri yerine ön-hesaplamalı O(N) kenar önbelleği, WeakMap tarama deseni önbelleği, görünüm alanı kırpması, Makro Hücre LOD, adaptif ızgara ve O(1) toplu seçim eklendi — 1.800+ CMP dummy karoda bile akıcı 60 FPS pan/zoom.',
      },
      {
        tagEn: 'Clean Dummy Fill',
        tagTr: 'Temiz Dummy Fill',
        titleEn: 'Isolated Floating CMP Dummy-Fill Nets & O(N) Spatial DRC / Sign-Off',
        titleTr: 'İzole Yüzen CMP Dummy-Fill Düğümleri & O(N) Uzamsal DRC / Sign-Off',
        detailEn:
          'Clean, unlabeled floating CMP dummy-fill tiles no longer bloat the extracted electrical netlist (e.g., 1,800 M1+M2 dummy tiles keep net count clean instead of adding 1,800 bogus nets), while preserving full short-circuit detection if any dummy tile touches active metal/vias, plus O(N) spatial-hashed DRC spacing, CMP density sweep-line, and dummy fill generation.',
        detailTr:
          'Temiz ve etiketsiz yüzen CMP dummy-fill karoları artık elektriksel düğüm (Net) listesini şişirmez; buna karşın aktif metal/via ile temas eden olası kısa devreleri yakalamaya devam eder. DRC boşluk kontrolü, CMP yoğunluk hesabı ve dummy-fill üretimi O(N) uzamsal ızgaraya taşındı.',
      },
      {
        tagEn: '3D Mobile Explorer',
        tagTr: '3B Mobil Gezgin',
        titleEn: 'Zero-Overlap 100dvh Mobile HUD, 360° Analog Thumbstick & Multi-Touch Orbit',
        titleTr: 'Çakışmasız 100dvh Mobil Arayüz, 360° Analog Kumanda & Çoklu Dokunma',
        detailEn:
          'Rebuilt the 3D Silicon Explorer mobile overlay with a clean 2-row 100dvh HUD, 360° virtual analog thumbstick, multi-touch drag-to-orbit, 2-finger pinch-zoom, tap-to-flip port beacons, and hold-to-Jetpack / Down / Grapple / Flip action buttons across portrait and landscape phones.',
        detailTr:
          '3B Silisyum Gezgini mobil arayüzü 2 satırlı çakışmasız 100dvh HUD, 360° sanal analog kol, çoklu dokunmatik kamera çevirme, iki parmak yakınlaştırma ve basılı tutarak Jetpack / İniş / Kanca / Voltaj Çevirme kontrolleriyle yenilendi.',
      },
    ],
  },
  {
    version: '1.8.0',
    dateEn: 'Previous Release',
    dateTr: 'Önceki Sürüm',
    headlineEn:
      '3D Silicon Walk Explorer, Replay SPICE on Silicon (BSIM4 Branch Currents), Cleanroom Fab / DUV Litho / SEM Studio, Hierarchical Block Schematics, Live PDK PCells, Internet SPICE Import & Foundry Latch-Up / ERC Guides',
    headlineTr:
      '3B Silisyum Gezgini, Silisyum Üzerinde Canlı SPICE (BSIM4 Akımları), Temiz Oda Fab / DUV Litografi / SEM Stüdyosu, Hiyerarşik Blok Şemalar, Canlı PDK PCell, İnternet SPICE İçe Aktarma & Dökümhane Latch-Up / ERC Rehberi',
    highlights: [
      {
        tagEn: '3D Silicon Walk',
        tagTr: '3B Silisyum Gezgini',
        titleEn: 'First/Third-Person Jetpack Silicon Walk with Live Voltage Flipping & Spark Flow',
        titleTr: 'Canlı Voltaj Çevirme ve Kıvılcım Akışlı Birinci/Üçüncü Şahıs 3B Silisyum Gezgini',
        detailEn:
          'Shrink down onto your live 3D CMOS wafer, walk or jetpack across real-fab procedural silicon & metal canyons, click glowing port beacons to flip pin voltages (0V ↔ VDD) with shockwave rings, watch live golden current sparks race along HIGH metal traces, inspect any node or MOSFET live in place, and spawn safely on even the largest multi-hundred-transistor dies.',
        detailTr:
          'Canlı 3B CMOS yonganızın içine inin; gerçek üretim dokulu silisyum ve metal kanyonlarda yürüyün veya jetpack ile uçun, parlayan pin işaretçilerine tıklayıp gerilimleri (0V ↔ VDD) şok dalgalarıyla değiştirin, HIGH hatlarda akan canlı altın kıvılcımları izleyin ve tüm düğümleri/transistörleri anında inceleyin.',
        tryExampleId: 'miller_opamp_2stg',
        tryLabelEn: 'Try on Miller Op-Amp',
        tryLabelTr: 'Miller Op-Amp ile Dene',
      },
      {
        tagEn: 'Replay on Silicon',
        tagTr: 'Silisyumda SPICE',
        titleEn: 'Replay Real ngspice-46 BSIM4.8.2 Branch Currents & Carriers Directly on the Mask',
        titleTr: 'Gerçek ngspice-46 BSIM4.8.2 Dal Akımları ve Taşıyıcıları Doğrudan Maskede Oynatın',
        detailEn:
          'Scrub any .TRAN simulation directly over the 2D silicon layout with exact Kirchhoff branch-current parity (0.01% KCL accuracy against ngspice-46 BSIM4.8.2), Manhattan trace particle flow, MOSFET channel pinch-off & carrier visualization, capacitor E-field pulsing, and zero-phantom-current guards on switched CMOS gates.',
        detailTr:
          'Herhangi bir .TRAN simülasyonunu gerçek ngspice-46 BSIM4.8.2 ile %0,01 KCL uyumlu dal akımları, Manhattan metal parçacık akışı, MOSFET kanal sıkışması (pinch-off) ve kapasitör elektrik alan nabzıyla doğrudan 2B maske üzerinde kare kare oynatın.',
      },
      {
        tagEn: 'Fab · Litho · SEM',
        tagTr: 'Fab · Lito · SEM',
        titleEn: 'Cleanroom Fab Animator, DUV Optical Lithography Sim, Die SEM Microscope & JEDEC Package',
        titleTr: 'Temiz Oda Fab Animatörü, DUV Optik Litografi, Çip SEM Mikroskobu & JEDEC Paket Stüdyosu',
        detailEn:
          'Watch your exact circuit fabricated step-by-step across any open PDK stack (deposition, lithography, etch, implant, CMP), simulate 2D DUV optical diffraction aerial images and resist contours, inspect realistic optical/SEM wafer die photomicrographs, and export JEDEC package wirebond blueprints.',
        detailTr:
          'Kendi devrenizin seçili açık PDK yığınında adım adım (biriktirme, litografi, aşındırma, iyon ekimi, CMP) üretimini izleyin; 2B DUV optik kırınım ve rezist kontür simülasyonu, gerçekçi optik/SEM mikroskop görüntüsü ve JEDEC paket bağlama çizimleri oluşturun.',
      },
      {
        tagEn: 'Hierarchical Sch & PCells',
        tagTr: 'Hiyerarşik Şema & PCell',
        titleEn: 'Enterable Hierarchical Block Schematics, Live Parametric PCells & 1-Click Sync ECO',
        titleTr: 'İçine Girilebilir Hiyerarşik Blok Şemalar, Canlı Parametrik PCell & Tek Tık Sync ECO',
        detailEn:
          'Create and nest enterable schematic subcell blocks (IC, gate, op-amp symbols) with master propagation, Fork Master, and Hierarchical Layout SREF → Block Schematic reconstruction. Double-click any placed PCell (MOSFET, ABBA/Quad Diff Pair, Current Mirror, Guard Ring, Well Tap, Poly Res, MIM/MOM Cap) to edit fingers, W/L & guard rings live with instance-scoped pins (:SRC/:IREF/:IOUT) and 1st-click LVS-clean Sync ECO.',
        detailTr:
          'İçine girilebilir hiyerarşik şema blokları (IC, kapı, op-amp sembolleri) oluşturun, ana hücre düzenlemelerini tüm kopyalara anında yansıtın ve Layout SREF hücrelerinden doğrudan blok şeması kurun. Yerleştirdiğiniz her PCell’e çift tıklayıp parmak sayısı, W/L ve Guard Ring ayarlarını canlı düzenleyin; çakışmasız :SRC/:IREF/:IOUT pinleriyle ilk tıkta LVS temiz Sync ECO yapın.',
      },
      {
        tagEn: 'Internet SPICE & Scope',
        tagTr: 'İnternet SPICE & Scope',
        titleEn: 'Internet .cir/.sp/.subckt Importer, Always-Visible .AC DC Bias Workbench & Mouse Zoom Scope',
        titleTr: 'İnternet .cir/.sp/.subckt İçe Aktarma, Her Zaman Görünür .AC DC Bias & Fareyle Zoom Osiloskop',
        detailEn:
          'Import real-world .cir/.sp/.subckt netlists (nested .subckt, + continuations, nf=, bidirectional VDD/GND current sources) with automatic DC bias extraction, always-visible .AC operating-point bias controls, smooth mouse-wheel/drag-box/pinch zoom & pan across all plots (.TRAN/.DC/.AC/S/Z/.NOISE), and smart Unplaced Schematic Labels Quick-Stamp in the Layout Label tool.',
        detailTr:
          'İnternetten indirilen gerçek .cir/.sp/.subckt dosyalarını (iç içe .subckt, + devam satırları, nf=, çift yönlü VDD/GND akım kaynakları) otomatik DC bias çıkarımıyla içe aktarın; tüm grafiklerde (.TRAN/.DC/.AC/S/Z/.NOISE) fare tekerleği/kutu seçimiyle yakınlaştırıp kaydırın ve Layout Etiket aracında eksik şema etiketlerini tek tıkla yerleştirin.',
      },
      {
        tagEn: 'Foundry Sign-Off & Guides',
        tagTr: 'Sign-Off & Rehberler',
        titleEn: 'Same-Well Latch-Up, Layout/Sch ERC, Multi-Layer M1–M6 Dummy Fill & Interactive (?) Rule Guides',
        titleTr: 'Aynı-Kuyu Latch-Up, Layout/Şema ERC, Çok Katmanlı M1–M6 Dummy Fill & İnteraktif (?) Kural Rehberi',
        detailEn:
          'Upgraded physical verification with true Same-Well contacted N-Tap & Deep-N-Well Latch-Up detection (live red canvas halos for floating N-Wells and out-of-range P-Taps), Layout & Schematic Floating-Island / Untied-Tap ERC, per-layer (+ Fill M1/M2/…) & 1-click Auto-Fill Low Layers CMP Dummy Metal Fill, unmistakable PASS/WARN/FAIL badges, and bilingual (?) plain-language physics guides explaining what every rule means, why silicon fails, and how to fix it (10,031 automated verification checks across 10 suites).',
        detailTr:
          'Fiziksel doğrulama; aynı N-Kuyu içinde kontaklı N-Tap (yüzen N-Kuyu tespiti) ve P-Tap Latch-Up mesafe kontrolü (tuval üzerinde anlık kırmızı uyarı haloları), Layout & Şematik Yüzen Ada / Bağsız Tap ERC, katman bazlı (+ Dolgu M1/M2/…) ve tek tık tüm eksik katmanları dolduran CMP Dummy Metal Fill, net TEMİZ/UYARI/HATA rozetleri ve her kuralın yanında (?) fizik rehberiyle güçlendirildi (10 test paketinde 10.031 otomatik kontrol).',
      },
    ],
  },
  {
    version: '1.7.3',
    dateEn: 'Previous Release',
    dateTr: 'Önceki Sürüm',
    headlineEn:
      'Magnetic Smart Pin & Whole-Net Surface Routing with Auto-Via, Exact-Width Wire Continue, 1-Click New Blank Circuit & Fullscreen Pro Scope Stimulus Bench',
    headlineTr:
      'Manyetik Akıllı Pin & Tüm-Net Metal Yüzey Yönlendirme (Auto-Via), Aynı-Genişlik Wire Continue, Tek Tık Yeni Boş Devre & Pro Scope Kaynak Kontrolü',
    highlights: [
      {
        tagEn: 'Smart Routing',
        tagTr: 'Akıllı Çizim',
        titleEn: 'Magnetic Smart Pin Assist, Whole-Net Metal Surface Snapping & Zero-DRC Auto-Via Staircases',
        titleTr: 'Manyetik Akıllı Pin Asistanı, Tüm-Net Metal Yüzey Kilidi & Sıfır-DRC Otomatik Via Merdiveni',
        detailEn:
          'Wire routing now illuminates open SREF/AREF subcell ports, passive PCell terminals, and bare MOSFET pins, and snaps anywhere along a compatible net’s wide metal rails or MIM capacitor plates — automatically generating PDK-exact Zero-DRC Contact/Via staircases (M1→Via1→Via2→M3/M4), guarding intermediate metal layers against punching through underlying nets, preventing unintended net shorts, offering 1-click Quick-Stitch on placement/drag, and preserving exact-width Wire Continue on existing buses (Tab to accept, Alt to freehand bypass, Magnet: ON/OFF toggle).',
        detailTr:
          'Hat çizimi artık açık SREF/AREF alt-hücre portlarını, pasif PCell uçlarını ve çıplak MOSFET pinlerini vurgular; uyumlu bir netin geniş metal barasının veya MIM kapasitör plakasının herhangi bir noktasına manyetik olarak kilitlenip PDK uyumlu Sıfır-DRC Contact/Via merdiveni (M1→Via1→Via2→M3/M4) otomatik ekler. Ara katman kısa-devre koruması, yanlış net kısa-devre kalkanı, yerleştirme/sürükleme anında tek tık Quick-Stitch önerisi ve mevcut baralarda aynı genişlikte Wire Continue önceliği birlikte çalışır (Tab: kabul, Alt: serbest çizim, Magnet: AÇIK/KAPALI).',
      },
      {
        tagEn: 'Pro Scope & SPICE',
        tagTr: 'Pro Scope & SPICE',
        titleEn: 'Smart Prefixed Port Classification, Per-Pin Hi-Z (Off) Control & Fullscreen Pro Scope Stimulus Bench',
        titleTr: 'Akıllı Ön-Ekli Port Sınıflandırma, Pin Bazlı Hi-Z (Kapalı) Kontrolü & Tam Ekran Pro Scope Kaynak Paneli',
        detailEn:
          'Fixed prefixed passive node classification so terminals like R1:OUT and C1:OUT are automatically recognized as outputs [OUT] instead of forced driven inputs, keeping unknown labeled passive nodes cleanly Hi-Z. Added 1-click × / None (Hi-Z Probe) un-drive on every pin, and brought full Stimulus, Timing & Bench controls (Pulse / Step u(t) / Fall Step, T_stop up to 100ns, Clock Period up to 20ns, Edge tr/tf, Step Δt, and per-pin Driven Sources with SIN/DC/IDC/Hi-Z) directly inside the fullscreen Pro Scope modal.',
        detailTr:
          'R1:OUT ve C1:OUT gibi cihaz ön-ekli pasif düğümler artık zorla giriş kaynağı yapılmak yerine otomatik [OUT] çıkış olarak tanınır; bilinmeyen etiketli pasif düğümler Hi-Z kalır. Her sürülen pine tek tık × / Kapalı (Hi-Z / Sadece Prob) seçeneği ve tam ekran Pro Scope sağ paneline eksiksiz Kaynak, Zamanlama ve Yük kontrolleri (Darbe / Basamak u(t) / Düşen Basamak, T_stop 100ns, Saat Periyodu 20ns, Kenar tr/tf, Adım Δt ve pin bazlı SIN/DC/IDC/Hi-Z sürücüleri) eklendi.',
      },
      {
        tagEn: 'Lab Modes',
        tagTr: 'Stüdyo Modları',
        titleEn: 'New Procedural Canvas Modes: Neon Grid (⇧N) & Storm & Leaves (⇧R) — Zero Bloat (~3 KB gzip)',
        titleTr: 'Yeni Prosedürel Stüdyo Modları: Neon Izgara (⇧N) & Yağmur ve Fırtına (⇧R) — Sıfır Şişme (~3 KB)',
        detailEn:
          'Added two ultra-lightweight 100% procedural Canvas2D modes right beside Da Vinci Codex in the unified Modes menu: Neon Grid (Shift+N) transforms any CMOS layout into an electric cyan & solar-orange holographic laser-grid with animated optical trace pulses, while Storm & Leaves (Shift+R) layers gentle slanted rain, surface ripples, occasional branching sky lightning, and wind-swept autumn leaves freely over any mode at 60 FPS (0 external assets, 0% CPU when off/hidden).',
        detailTr:
          'Modlar menüsünde Da Vinci Codex’in hemen altına sıfır harici görsel/ses içeren iki ultra-hafif prosedürel Canvas2D modu eklendi: Neon Izgara (Shift+N) canlı CMOS tasarımını elektrik camgöbeği ve turuncu holografik lazer ızgarasına ve hat üstü ışık darbelerine dönüştürür; Yağmur & Fırtına (Shift+R) ise hafif eğik yağmur, su halkaları, arada çakan gökyüzü şimşekleri ve rüzgârla uçuşan yaprakları dilediğiniz modun üzerine 60 FPS’de (kapalıyken %0 CPU) ekler.',
      },
      {
        tagEn: 'Workflow & LVS',
        tagTr: 'İş Akışı & LVS',
        titleEn: '1-Click New Blank Circuit, Mirrored Passive Ratsnest Fix & 7,043 Verified Physics/Geometry Tests',
        titleTr: 'Tek Tık Yeni Boş Devre, Aynalanmış Pasif Ratsnest Düzeltmesi & 7.043 Doğrulanmış Test',
        detailEn:
          'Added a prominent 1-click New Blank Circuit button directly beside the circuit switcher, at the top of the File menu, and in the mobile drawer (with safe overwrite confirmation). Fixed mirrored/rotated passive Ratsnest flylines (R1:IN / R1:OUT) so guide lines always follow the true terminal after flipping, and expanded automated verification to 7,043 passing checks across all 4 suites.',
        detailTr:
          'Üst sol devre seçicisinin hemen yanına, Dosya menüsünün en başına ve mobil menüye güvenli onaylı tek tık Yeni Boş Devre butonu eklendi. Aynalanmış veya döndürülmüş direnç/kapasitörlerde (R1:IN / R1:OUT) Ratsnest rehber çizgisinin doğru ucu takip etmesi düzeltildi ve 4 paketteki otomatik test sayısı 7.043’e çıkarıldı.',
      },
    ],
  },
  {
    version: '1.7.2',
    dateEn: 'Previous Release',
    dateTr: 'Önceki Sürüm',
    headlineEn:
      'True BSIM4.8.2 (ngspice-46 + KLU) Pro SPICE Default, Standalone gm/Id PDK Lab, Redesigned 2-Row Engineer SPICE Workspace & Fullscreen Pro Oscilloscope',
    headlineTr:
      'Varsayılan Gerçek BSIM4.8.2 (ngspice-46 + KLU) Pro SPICE Motoru, Bağımsız gm/Id PDK Laboratuvarı, Sakin 2-Satırlı SPICE Paneli & Tam Ekran Pro Osiloskop',
    highlights: [
      {
        tagEn: 'Pro SPICE',
        tagTr: 'Pro SPICE',
        titleEn: 'Built-In BSIM4.8.2 (ngspice-46 + KLU) Web-Worker Engine + Native Open-PDK Deck Runner',
        titleTr: 'Yerleşik BSIM4.8.2 (ngspice-46 + KLU) Web-Worker Motoru + Açık-PDK Model Kartı Desteği',
        detailEn:
          'Upgraded the default SPICE solver to real ngspice-46 + KLU running BSIM4.8.2 compact models in a non-blocking, lazy-loaded Web Worker (0 KB on initial layout load; cached ~2.47 MB gzipped on first Sim click) across all 9 circuit modes (.TRAN, .DC, .AC, .OP, S-Param, Z-Param, .NOISE, PVT, .MC), with 1-click Quick Preview fallback and direct support for uploaded open-PDK SPICE decks.',
        detailTr:
          'Varsayılan SPICE motoru, arayüzü dondurmayan ve yalnızca Sim sekmesine tıklandığında yüklenip tarayıcıda önbelleklenen gerçek ngspice-46 + KLU · BSIM4.8.2 Web Worker çözücüsüne yükseltildi (9 devre modunun tamamında + yüklenen açık-PDK SPICE dosyalarıyla uyumlu; istenirse tek tıkla Hızlı Önizleme motoruna geçilebilir).',
      },
      {
        tagEn: 'Scope & UX',
        tagTr: 'Osiloskop & UX',
        titleEn: 'Calm 2-Row SPICE Header, Direct CSV/.cir Export, Fullscreen Pro Scope & .AC Dual Cursors',
        titleTr: 'Sade 2-Satırlı SPICE Başlığı, Doğrudan CSV/.cir İndirme, Tam Ekran Pro Osiloskop & .AC İmleçleri',
        detailEn:
          'Rebuilt the SPICE inspector around a plot-first 2-row engineer workflow with Engine/Corner/Temp popover, direct Row-2 CSV and .cir buttons, full-bleed Desktop & Mobile Pro Oscilloscope modal with live solving progress banner, interactive .AC Bode hover crosshair + dual C1/C2 delta/slope cursors (dB/dec), and selectable Input/Output/Differential ports + custom pin drivers across every mode.',
        detailTr:
          'SPICE paneli grafiği en üste alan 2 satırlı sade bir mühendis düzenine kavuştu: Motor/Köşe/Sıcaklık menüsü, 2. satırda doğrudan CSV ve .cir indirme butonları, canlı çözüm göstergeli tam ekran Masaüstü/Mobil Pro Osiloskop penceresi, .AC Bode canlı imleç + çift C1/C2 eğim (dB/dec) ölçümü ve tüm modlarda seçilebilir Giriş/Çıkış/Diferansiyel portlar + özel pin sürücüleri eklendi.',
      },
      {
        tagEn: 'PDK Device Lab',
        tagTr: 'PDK Cihaz Labı',
        titleEn: 'Standalone gm/Id & IV Analog Sizing Lab + Signed-Vgs Deep-Triode .OP & Floating-Junk Immunity',
        titleTr: 'Bağımsız gm/Id & IV Boyutlandırma Labı + İşaretli-Vgs .OP Bölge Motoru & Yüzen-Katman Bağışıklığı',
        detailEn:
          'Added a dedicated PDK Device Lab (gm/Id, gm·ro, fT, Id/W sizing across Sky130A, GF180MCU, IHP SG13G2 & FreePDK45), automatic pruning of unconnected floating layout islands (zero spurious startup transients), exact signed-Vgs deep-triode (LINEAR) vs. reverse-biased CUT-OFF classification for series stacks & transmission gates, PSRR/VDD-sweep safety, and a permanent 8-suite Adversarial SPICE Physics Audit (6,997 automated tests).',
        detailTr:
          'Sky130A, GF180MCU, IHP SG13G2 ve FreePDK45 üzerinde çalışan bağımsız gm/Id & IV boyutlandırma laboratuvarı, bağlantısız yüzen layout adalarının simülasyonu bozmasını önleyen akıllı budama, seri transistörler ve iletim kapıları için kesin işaretli-Vgs / derin-triyot .OP sınıflandırması, PSRR/VDD süpürme güvenliği ve 6.997 testlik Adversarial SPICE Fizik Denetim Paketi eklendi.',
      },
    ],
  },
  {
    version: '1.7.0',
    dateEn: 'Previous Release',
    dateTr: 'Önceki Sürüm',
    headlineEn:
      'Unified Lab Modes (Zen · Shannon 1937 · Arcade FX), Mobile-First Overhaul, 3× HiDPI PNG/SVG Exports, 3D Triple-Well Stack & Foundry Special-Mask DRC',
    headlineTr:
      'Birleşik Stüdyo Modları (Zen · Shannon 1937 · Arcade FX), Tam Mobil Yenileme, 3× HiDPI PNG/SVG İndirme, 3B Üçlü-Kuyu & Özel Maske DRC',
    highlights: [
      {
        tagEn: 'Lab Modes',
        tagTr: 'Stüdyo Modları',
        titleEn: 'Unified Modes Menu — Zen Canvas (Z), Shannon Switch View (1937) & 60 FPS Arcade Lab FX',
        titleTr: 'Birleşik Modlar Menüsü — Zen Tuvali (Z), Shannon Anahtar Görünümü (1937) & 60 FPS Arcade Lab FX',
        detailEn:
          'All interactive studio views now live under one clean Modes menu: distraction-free Silicon Atelier Zen Mode, Shannon Switch View turning every MOSFET into a live mechanical relay switch (Shift+S), and an optional 60 FPS overlay Arcade Lab FX engine with closed-gate-obeying Charge Critters, drop-on-release dust puffs, local channel +PMOS/+NMOS callouts, short-circuit sparks, DRC/LVS confetti, and tactile WebAudio synth (6 independent switches).',
        detailTr:
          'Tüm etkileşimli görünümler tek bir temiz Modlar menüsünde birleşti: saf tuval Zen Modu, her MOSFET’i canlı 1937 mekanik anahtara dönüştüren Shannon Görünümü (Shift+S) ve kapalı kapıdan geçmeyen Yürüyen Karakterler, bırakma anı dumanı, tam transistör kanalında çıkan +PMOS/+NMOS bildirimleri, kısa devre kıvılcımı, konfeti ve dokunsal ses içeren 60 FPS Arcade Lab Efektleri (6 bağımsız anahtar).',
      },
      {
        tagEn: 'Mobile-First',
        tagTr: 'Mobil Deneyim',
        titleEn: 'Responsive 100dvh Layout, Touch Wire Routing, Guaranteed Delete Bar & Mobile SPICE Sheet',
        titleTr: '100dvh Mobil Kabuk, Dokunmatik Kablo Çizimi, Garantili Silme Çubuğu & Mobil SPICE Paneli',
        detailEn:
          'Redesigned for portrait & landscape phones with dynamic viewport safe areas, a dedicated Mobile Selection Action Bar with guaranteed Delete, 1-stroke touch drag-to-wire routing + compact Wire HUD, a 2-stage Mobile SPICE bottom/right sheet with touch waveform scrubbing, and a compact 2×3 Mobile Modes menu.',
        detailTr:
          'Dikey ve yatay telefonlar için dinamik 100dvh/safe-area düzeni, silme butonunu her zaman görünür tutan Mobil Seçim Çubuğu, tek parmak sürükle-çiz dokunmatik kablo yönlendirme, 2 kademeli Mobil SPICE alt/yan çekmecesi ve kaydırmasız 2×3 Mobil Modlar menüsü eklendi.',
      },
      {
        tagEn: 'Schematic & Export',
        tagTr: 'Şema & Çıktı',
        titleEn: 'Stub-Free Orthogonal Wire Sliding, Luminous Monolithic Net Probe & 3× HiDPI PNG/SVG Exports',
        titleTr: 'Çapaksız Dik Kablo Sürükleme, Parlak Tek Parça Net Probe & 3× HiDPI PNG/SVG Dışa Aktarım',
        detailEn:
          'Schematic Composer wire dragging now slides collinear T-junction trunks cleanly with zero dead stubs and Kirchhoff-exact solder dots; Layout Probe highlights entire nets in seamless electric gold (zero Hanan tile seams); and every Schematic & Layout SVG export now includes a crisp 3× HiDPI PNG download.',
        detailTr:
          'Şema Editöründe kablo sürükleme artık çapak ve hayalet nokta bırakmadan tüm T-bağlantıyı pürüzsüz kaydırır; Layout Probe ağı tek parça parlak altın konturla vurgular; tüm Şema ve Layout SVG indirme noktalarına baskıya hazır 3× HiDPI PNG seçeneği eklendi.',
      },
      {
        tagEn: '3D & Foundry DRC',
        tagTr: '3B & Özel Maske DRC',
        titleEn: 'True 3D Triple-Well (Deep N-Well), Thick HV Oxide, MIM & SalBlock Voxels + Inter-Layer DRC',
        titleTr: 'Gerçek 3B Derin N-Kuyu (DNW), Kalın HV Oksit, MIM & SalBlock Katmanları + Katmanlar Arası DRC',
        detailEn:
          'Detailed 3D Silicon view now physically carves buried Deep N-Well (DNW) + Isolated P-Well pockets, thickens gate oxide under HV-Ox masks, and renders Salicide-Block, MIM CAPM dielectric, RF Inductor, and Passivation Pad layers — backed by authentic inter-layer DRC checks (DNW N-Well bias ring, DNW enclosure, HV gate enclosure, no contact inside SalBlock, MIM plate sandwich & Passivation metal enclosure) plus dynamic Metal 3/4 SDL routing.',
        detailTr:
          'Detaylı 3B Silikon görünümü artık gömülü Derin N-Kuyu (DNW) + İzole P-Kuyu ceplerini, kalınlaştırılmış HV kapı oksidini, Salicide-Blok, MIM CAPM dielektrik, RF İndüktör ve Pasivasyon katmanlarını fiziksel olarak işler; DNW N-Well halkası, DNW kuşatması, HV kapı kuşatması, SalBlock içi kontak yasağı, MIM plaka ve Pasivasyon metal kuşatma DRC kuralları ile dinamik Metal 3/4 SDL yönlendirmesi eklendi.',
      },
    ],
  },
  {
    version: '1.6.7',
    dateEn: 'Previous Release',
    dateTr: 'Önceki Sürüm',
    headlineEn: 'Pro Open-PDK Multi-Tier Layer Architecture (400+ Layers, .lyp/.tlef/.layermap/.tf) & Flicker-Free Silicon Atelier Zen Mode',
    headlineTr: 'Pro Açık-PDK Çok Kademeli Katman Mimarisi (400+ Katman, .lyp/.tlef/.layermap/.tf) & Kırpışmasız Silikon Atölyesi Zen Modu',
    highlights: [
      {
        tagEn: 'Pro PDK Stack',
        tagTr: 'Pro PDK Mimarisi',
        titleEn: '3-Tier Foundry Masks + Universal .lyp / .lyt / .tlef / .layermap / .tf / .tech / BSIM4 Importer',
        titleTr: '3 Kademeli Dökümhane Maskeleri + Evrensel .lyp / .lyt / .tlef / .layermap / .tf / .tech / BSIM4 Okuyucu',
        detailEn:
          'Added authentic Secondary & Tertiary masks (Deep N-Well, Thick Gate Oxide HV, Salicide Block / High-R, XHigh-R Poly, MIM Dielectric CAPM, Passivation/Pad, PRBoundary, RF Inductor/Block) with real mask-driven SPICE extraction, lossless binary GDSII round-trip, and instant search across 400+ imported open-PDK layers (tested on real IHP SG13G2, Sky130A, GF180MCU, FreePDK45, ASAP7 & GT2N decks).',
        detailTr:
          'Gerçek İkincil & Üçüncül dökümhane maskeleri (Deep N-Well, Kalın Oksit HV, SalBlock/Yüksek-R, Çok Yüksek-R Poly, MIM Dielektrik CAPM, Pasivasyon/Pad, PRBoundary, RF İndüktör/Blok), maske tabanlı gerçek SPICE çıkarımı, kayıpsız ikili GDSII akışı ve 400+ katmanlı açık-PDK dosyalarında anlık katman/GDS araması eklendi (gerçek IHP SG13G2, Sky130A, GF180MCU, FreePDK45, ASAP7 ve GT2N dosyalarıyla test edildi).',
      },
      {
        tagEn: 'Silicon Atelier',
        tagTr: 'Silikon Atölyesi',
        titleEn: 'Choreographed Flicker-Free Zen Mode Entrance, Mobile Auto-Zen & Eye-Level Discovery',
        titleTr: 'Kırpışmasız Koreografili Zen Modu Girişi, Mobil Otomatik Zen & Göz Hizası Tanıtım',
        detailEn:
          'Entering Zen Mode (Z) now smoothly dissolves all 4 engineering panels while keeping the circuit dead-center with atomic useLayoutEffect repaint (zero canvas flicker), blooms left-edge silicon paint beads in a staggered watercolor cascade, reveals a fleeting "ZEN · Silicon Atelier" whisper, and launches full-screen Zen automatically on mobile viewports.',
        detailTr:
          'Zen Moduna (Z) geçerken 4 panel sisli yumuşak geçişle çekilir, devre atomik useLayoutEffect çizimiyle kırpışmadan merkezde kalır, sol boya boncukları tek tek çiçeklenir, hafif "ZEN · Silikon Atölyesi" fısıltısı belirip sönerek yerini saf tuvale bırakır; mobil cihazlarda otomatik tam ekran Zen ile açılır.',
      },
    ],
  },
  {
    version: '1.6.5',
    dateEn: 'Previous Release',
    dateTr: 'Önceki Sürüm',
    headlineEn: 'Artisan Zen Mode (Z) & Studio Atelier Color Themes (Rosé Velvet, Sakura Blush, Lavender Atelier)',
    headlineTr: 'Sanatçı Zen Modu (Z) & Stüdyo Atölye Renk Temaları (Gül Kadife, Sakura Pembe, Lavanta Atölye)',
    highlights: [
      {
        tagEn: 'Zen Mode',
        tagTr: 'Zen Modu',
        titleEn: 'Distraction-Free Full-Canvas Artisan Layout Mode (Shortcut: Z)',
        titleTr: 'Tam Ekran Saf Silikon Çizim Tuvali — Zen Modu (Kısayol: Z)',
        detailEn:
          'Press Z or click the Zen feather button in the top bar to collapse all toolbars, sidebars, and inspectors into a serene 100% edge-to-edge silicon drafting canvas with a floating left-edge tactile layer swatch palette, a whisper-quiet top-center icon dock, and a minimal live DRC indicator pill.',
        detailTr:
          'Z tuşuna veya üst bardaki Zen tüy ikonuna basarak tüm panelleri gizleyin; solda dokunsal katman renk boncukları, üst ortada fısıltı ikon çubuğu ve sağ üstte sade canlı DRC göstergesiyle %100 tam ekran saf çizim alanına geçin.',
      },
      {
        tagEn: 'Atelier Themes',
        tagTr: 'Atölye Temaları',
        titleEn: '3 New Layer-Safe Studio Atelier Themes (12 Total Themes)',
        titleTr: '3 Yeni Katman-Dostu Stüdyo Atölye Teması (Toplam 12 Tema)',
        detailEn:
          'Added Rosé Velvet (dark plum-rose), Sakura Blush (airy cherry-blossom porcelain light), and Lavender Atelier (soft wisteria porcelain light) to Settings & Appearance — completing a 12-theme palette with smart Dark/Light quick-toggle memory and guaranteed CMOS mask-layer contrast.',
        detailTr:
          'Ayarlar ve Görünüm ekranına Gül Kadife (koyu mürdüm-gül), Sakura Pembe (ferah kiraz çiçeği açık) ve Lavanta Atölye (yumuşak lavanta porselen açık) temaları eklendi — akıllı Koyu/Aydınlık geçiş hafızası ve garantili CMOS katman kontrastıyla toplam 12 tema.',
      },
    ],
  },
  {
    version: '1.6.4',
    dateEn: 'Previous Release',
    dateTr: 'Önceki Sürüm',
    headlineEn: 'Unified LVS/Ratsnest Passive ECO, Passive-Safe Merge, Overwrite Guards & Rock-Solid Rotation/Flip',
    headlineTr: 'Birleşik LVS/Ratsnest Pasif ECO, Güvenli Merge, Proje Koruma Onayları & Sorunsuz Döndürme/Aynalama',
    highlights: [
      {
        tagEn: 'LVS & Passives',
        tagTr: 'LVS & Pasifler',
        titleEn: 'Unified LVS ↔ Ratsnest Flylines & Full Passive (R/C) Bidirectional ECO',
        titleTr: 'Birleşik LVS ↔ Ratsnest Kılavuzları & Tam Pasif (R/C) Çift Yönlü ECO',
        detailEn:
          'Ratsnest flylines and LVS now share the exact same canonical MOSFET + R/C passive topology solver across all 7 PDKs: flylines never vanish while LVS still expects a connection, passive-only and mixed MOS+R+C circuits round-trip cleanly between Schematic Composer and Layout, and non-destructive ECO adds/updates/removes resistors and capacitors without breaking existing routing.',
        detailTr:
          'Ratsnest kılavuz çizgileri ile LVS artık 7 PDK’nın tamamında aynı MOSFET + R/C pasif topoloji çözücüsünü paylaşır: LVS bir bağlantı isterken kılavuz çizgileri kaybolmaz, pasif ve karışık MOS+R+C devreler Şematik ile Layout arasında hatasız gider gelir ve ECO senkronizasyonu mevcut bağlantıları bozmadan direnç/kapasitör ekler, günceller veya siler.',
      },
      {
        tagEn: 'Editing Safety',
        tagTr: 'Düzenleme Güvenliği',
        titleEn: 'Passive-Safe Merge (M) & Project Overwrite Confirmation Guards',
        titleTr: 'Pasif Korumalı Merge (M) & Proje Üzerine Yazma Onay Kalkanı',
        detailEn:
          'Merge Same-Layer (M) now respects device group boundaries, resistor bodies, and MIM/MOM passive metadata so selecting a resistor or whole circuit and pressing Merge never collapses passives or creates false shorts. Every destructive replace action across SPICE→Layout, Schematic templates, Blank Sheet, RTL→GDS, and file imports now prompts for confirmation with a safe ECO Sync option.',
        detailTr:
          'Aynı Katmanı Birleştir (M) artık eleman grup sınırlarını, direnç gövdelerini ve MIM/MOM pasif üstverilerini korur; direnç veya tüm devre seçilip Merge basıldığında sahte kısa devre oluşmaz. SPICE→Layout, Şematik şablonları, Boş Sayfa, RTL→GDS ve dosya içe aktarmalarının tamamı mevcut projeyi silmeden önce güvenli ECO seçeneğiyle onay ister.',
      },
      {
        tagEn: 'UX & Shortcuts',
        tagTr: 'UX & Kısayollar',
        titleEn: 'Zero-Snap-Back Mid-Drag Rotation (R), Exact D4 World-Space Flip (H) & Shortcut Isolation',
        titleTr: 'Sürüklerken Geri Atmayan Döndürme (R), Tam Dünya-Ekseni Aynalama (H) & Kısayol İzolasyonu',
        detailEn:
          'Fixed rotation snap-back on mouse move for both flat grouped devices and hierarchical PCell SREFs (including mid-drag R/H in both Layout and Schematic Composer), aligned rotated ghost-to-stamp SREF placement, fixed D4 world-space Horizontal/Vertical Flip on 90°/270° rotated SREFs, and moved LayoutCanvas editing hotkeys to capture-phase so R/W never collide with Via 3 / Metal 3 layer keys or bleed behind open modals.',
        detailTr:
          'Hem düz/gruplu elemanlarda hem de hiyerarşik PCell SREF’lerde (Layout ve Şematik sürükleme anı dahil) R sonrası fare hareketinde eski açıya dönme hatası giderildi; döndürülmüş PCell hayalet yerleşimi hizalandı, 90°/270° dönük SREF’lerde H/Shift+V dünya eksenine sabitlendi ve R/W kısayollarının Via 3 / Metal 3 katmanlarıyla veya açık modallarla çakışması engellendi.',
      },
      {
        tagEn: 'Verification',
        tagTr: 'Doğrulama',
        titleEn: '5,920-Assertion Automated Workflow & Chaotic Beginner-User Fuzzer Suite',
        titleTr: '5.920 Kontrollü Otomatik Akış & Kaotik Kullanıcı Fuzz Test Paketi',
        detailEn:
          'Added permanent automated regression suites (npm run verify:all) spanning multi-PDK circuits, 1,500 stochastic chaotic beginner actions (add/delete/merge/undo/short/recover), and exhaustive D4 SREF transform checks — verified at 5,920/5,920 passing.',
        detailTr:
          'Tüm PDK devrelerini, 1.500 rastgele kaotik kullanıcı adımını (ekle/sil/birleştir/geri al/kısa devre/toparlama) ve tüm D4 SREF döndürme-aynalama kombinasyonlarını doğrulayan kalıcı test paketleri (npm run verify:all) eklendi — 5.920/5.920 geçti.',
      },
    ],
  },
  {
    version: '1.6.3',
    dateEn: 'Previous Release',
    dateTr: 'Önceki Sürüm',
    headlineEn: 'Hard Shorted-Pin / Multi-Label Conflict Detection in ERC/DRC & LVS (NET_SHORT)',
    headlineTr: 'ERC/DRC & LVS İçin Kesin Çoklu Pin/Etiket Kısa Devre Algılama (SHORT.LABEL & NET_SHORT)',
    highlights: [
      {
        tagEn: 'LVS & ERC',
        tagTr: 'LVS & ERC',
        titleEn: 'Strict Multi-Label Short Detection (VDD ↔ IN, IN ↔ OUT, A ↔ B) on Continuous Conductors',
        titleTr: 'Aynı İletken Üzerindeki Farklı Pin Etiketleri İçin Kesin Kısa Devre Hatası',
        detailEn:
          'Placing two or more distinct port/pin labels (e.g. VDD + IN, IN + OUT, or VDD + GND) anywhere on the same physically connected conductor island now immediately raises a hard SHORT.LABEL (or SHORT.VDD_GND) DRC/ERC error boxed directly on the conflicting pins, fails LVS with NET_SHORT, and flags every involved net red in the LVS net summary table — while still allowing valid multi-point power pinning (e.g. two VDD pins on the same VDD rail) and hierarchical subcell pins.',
        detailTr:
          'Fiziksel olarak birleşik aynı iletken ada üzerinde iki veya daha fazla farklı port/pin etiketi (örn. VDD + IN, IN + OUT veya VDD + GND) bulunduğunda artık doğrudan çakışan pinleri çerçeveleyen kesin SHORT.LABEL (veya SHORT.VDD_GND) DRC/ERC hatası veriliyor, LVS NET_SHORT ile başarısız oluyor ve ilgili düğümler LVS tablosunda kırmızı işaretleniyor — aynı güç rayında birden fazla VDD pini veya hiyerarşik alt-hücre pinleri ise yanlış alarm üretmiyor.',
      },
    ],
  },
  {
    version: '1.6.2',
    dateEn: 'Previous Release',
    dateTr: 'Önceki Sürüm',
    headlineEn: 'True Physical Split-Net Extraction, LVS Open-Net Detection & Flylines, In-Place ECO Multiplier Sync & Smart Array Labels',
    headlineTr: 'Gerçek Fiziksel Bölünmüş-Düğüm Çıkarımı, LVS Kopuk Ağ + Kılavuz Çizgileri, Yerinde ECO Çarpan Senkronu & Akıllı Dizi Etiketleri',
    highlights: [
      {
        tagEn: 'LVS & Extractor',
        tagTr: 'LVS & Çıkarıcı',
        titleEn: 'Zero Virtual-Connect: Physical Split-Net Disambiguation, LVS NET_OPEN & Auto Open-Net Flylines',
        titleTr: 'Sıfır Sanal Bağlantı: Fiziksel Bölünmüş-Düğüm Ayrışımı, LVS NET_OPEN & Otomatik Kopuk Ağ Kılavuzu',
        detailEn:
          'Physically disconnected conductor islands carrying duplicate labels (e.g. unwired arrayed IN/OUT ports) are now deterministically disambiguated (IN, IN#2..IN#N) with strict physical root terminal tracking, flagged as SPLIT-NET ERC warnings and hard LVS NET_OPEN failures, and guided on-canvas with automatic MST Open-Net Ratsnest Flylines.',
        detailTr:
          'Fiziksel olarak birbirine değmeyen ancak aynı etiketi taşıyan iletken adaları (örn. bağlanmamış dizi IN/OUT portları) artık sanal olarak birleştirilmiyor; kararlı biçimde IN, IN#2..IN#N olarak ayrılıyor, SPLIT-NET ERC uyarısı ve LVS NET_OPEN hatası üretiyor ve tuvalde otomatik Kopuk Ağ Kılavuz Çizgileriyle gösteriliyor.',
      },
      {
        tagEn: 'Schematic ECO',
        tagTr: 'Şematik ECO',
        titleEn: 'Topology-Aware In-Place Multiplier Sync & Smart Array Signal Auto-Numbering',
        titleTr: 'Topoloji Duyarlı Yerinde Çarpan Güncelleme & Akıllı Dizi Otomatik Numaralama',
        detailEn:
          'Layout → Schematic ECO now matches existing schematic MOSFETs by exact electrical topology and updates parallel finger multipliers (m=1→N) in-place instead of creating duplicate twin symbols. The Array Duplicate dialog adds a Signal Labels selector defaulting to Auto-Number (IN_2, OUT_2…) while keeping VDD/GND rails shared.',
        detailTr:
          'Layout → Şematik ECO artık mevcut MOSFET’leri birebir elektriksel topolojiyle eşleyip ikiz sembol eklemek yerine parmak çarpanını (m=1→N) yerinde günceller. Dizi Çoğaltma penceresi de VDD/GND güç raylarını ortak tutup sinyal portlarını otomatik numaralayan (IN_2, OUT_2…) seçenekle güçlendirildi.',
      },
    ],
  },
  {
    version: '1.6.1',
    dateEn: 'Previous Release',
    dateTr: 'Önceki Sürüm',
    headlineEn: 'Pro Trapezoidal SPICE .TRAN + Miller Cgd, Unit Step u(t), Time Progress, Light Paper Theme & Unified EEENHUB Splash',
    headlineTr: 'Pro Trapezoidal SPICE .TRAN + Miller Cgd, Birim Basamak u(t), İlerleme Çubuğu, Açık Kağıt Tema & Birleşik EEENHUB Açılış',
    highlights: [
      {
        tagEn: 'Pro SPICE',
        tagTr: 'Pro SPICE',
        titleEn: '2nd-Order Trapezoidal .TRAN, True Miller Cgd/Cgs Feedthrough & Unit Step u(t)',
        titleTr: '2. Derece Trapezoidal .TRAN, Gerçek Miller Cgd/Cgs Kuplajı & Birim Basamak u(t)',
        detailEn:
          'Upgraded the transient solver with 2nd-order Trapezoidal integration (switchable vs Backward Euler), explicit floating MOSFET Gate-Drain (Cgd) and Gate-Source (Cgs) Miller overlap coupling that reveals authentic overshoot/undershoot spikes, 1-click Unit Step u(t) / Fall Step / Pulse modes, explicit T_stop / Δt (1–25 ps) / Edge (5–200 ps) controls, live time-progress feedback, and an explicit on-demand Run Sim workflow so layout editing stays 60 FPS lag-free.',
        detailTr:
          'Geçici hal çözücü 2. derece Trapezoidal integrasyon (BE ile seçilebilir), gerçek aşım/alt-aşım tepeciklerini gösteren yüzer MOSFET Gate-Drain (Cgd) & Gate-Source (Cgs) Miller kuplajı, tek tık Birim Basamak u(t) / Düşen Basamak / Darbe modları, açık T_stop / Δt (1–25 ps) / Eğim (5–200 ps) ayarları, canlı zaman-ilerleme çubuğu ve serim düzenlerken yavaşlamayı sıfırlayan isteğe bağlı "Simüle Et" (Run Sim) akışıyla yükseltildi.',
      },
      {
        tagEn: 'Light Theme',
        tagTr: 'Açık Tema',
        titleEn: 'Industrial Paper (Light) Theme Synced Across VLSI, EM & FEM Studios',
        titleTr: 'VLSI, EM & FEM Studio Arasında Senkron Aydınlık Kağıt Teması',
        detailEn:
          'Added the 9th shared EEENHUB Suite theme (Industrial Paper Light) with 1-click Sun/Moon header toggle and automatic cross-lab theme synchronization while keeping CMOS physical layers crisp and unmistakable.',
        detailTr:
          'Üst çubukta tek tık Güneş/Ay geçişli ve 3 EEENHUB laboratuvarı arasında senkron 9. tema (Aydınlık Stüdyo Kağıdı) eklendi; CMOS katman renkleri yüksek kontrastla korunur.',
      },
      {
        tagEn: 'Suite Sync',
        tagTr: 'Suite Senkron',
        titleEn: 'Unified EEENHUB Branded Splash Gate, Disclaimer & Direct GitHub Access',
        titleTr: 'Birleşik EEENHUB Açılış Ekranı, Eğitim Sorumluluk Notu & GitHub Bağlantısı',
        detailEn:
          'Aligned all three EEENHUB Open Web Labs (VLSI Studio v1.6.1, EM Studio v1.2.1, FEM Studio v1.0.0) with a unified bold entry gate, clear educational verification disclaimer, shared footer credit, and clickable Apache-2.0 GitHub link.',
        detailTr:
          'Üç EEENHUB Açık Web Laboratuvarı (VLSI Studio v1.6.1, EM Studio v1.2.1, FEM Studio v1.0.0) birleşik cesur açılış ekranı, şeffaf eğitim doğrulama uyarısı, ortak alt bilgi ve tıklanabilir Apache-2.0 GitHub bağlantısıyla senkronize edildi.',
      },
    ],
  },
  {
    version: '1.6.0',
    dateEn: 'Previous Release',
    dateTr: 'Önceki Sürüm',
    headlineEn: '2-Port S/Z-Parameters & Smith Chart, Adjoint-MNA .NOISE, VLSI 101 Side-by-Side Textbook & Live Wire Width Control',
    headlineTr: '2-Port S/Z-Parametre & Smith Diyagramı, Adjoint-MNA .NOISE, VLSI 101 Ders Kitabı & Canlı Yol Genişliği Kontrolü',
    highlights: [
      {
        tagEn: 'RF & Noise',
        tagTr: 'RF & Gürültü',
        titleEn: 'Professional 2-Port S-Parameter, Smith Chart, Z-Parameter & Adjoint-MNA .NOISE Engine',
        titleTr: 'Profesyonel 2-Port S-Parametre, Smith Diyagramı, Z-Parametre & Adjoint-MNA .NOISE Motoru',
        detailEn:
          'Genuine complex small-signal MNA extraction linearized at exact DC .OP: S11/S21/S12/S22 with Smith Chart, Rollett K & μ stability, MSG/MAG, f_T/f_max, Touchstone .s2p export, Z11..Z22 impedance matrix, and Adjoint-MNA .NOISE (Thermal + 1/f Flicker + Poly Gate Rg + PEX Wire Noise, IEEE Noise Figure & Per-Device % Breakdown).',
        detailTr:
          'Gerçek DC .OP noktasında doğrusallaştırılmış karmaşık MNA çözümü: S11/S21/S12/S22, Smith Diyagramı, Rollett K & μ kararlılık, f_T/f_max, Touchstone .s2p indirme, Z11..Z22 empedans matrisi ve Adjoint-MNA .NOISE (Termal + 1/f + Poly Gate Rg + Hat Gürültüsü, IEEE NF ve Eleman Bazlı % Dağılım).',
        tryExampleId: 'miller_opamp_2stg',
        tryLabelEn: 'Test RF & .NOISE on Miller Op-Amp',
        tryLabelTr: 'Miller Op-Amp’ta RF & .NOISE Dene',
      },
      {
        tagEn: 'Textbook',
        tagTr: 'Ders Kitabı',
        titleEn: 'Interactive VLSI 101 → Tape-Out Side-by-Side Textbook (8 Bilingual Chapters)',
        titleTr: 'Etkileşimli VLSI 101 → Tape-Out Yan Yana Ders Kitabı (8 Bölüm, EN/TR)',
        detailEn:
          'Learn from "What is a MOSFET?" to full-chip GDSII tape-out with everyday analogies, custom vector diagrams, 1-click live circuit launchers that keep the book docked side-by-side (Left, Right, or Expanded), optional university equations, and self-check quizzes.',
        detailTr:
          '"MOSFET Nedir?"den tam-çip GDSII tape-out’a kadar günlük benzetmeler, özel vektör diyagramlar, kitabı kapatmadan devreyi açan 1-tık deney butonları (Sola/Sağa sabitlenebilir), isteğe bağlı üniversite denklemleri ve bölüm testleri.',
      },
      {
        tagEn: 'Routing UX',
        tagTr: 'Çizim UX',
        titleEn: 'Full-Width Bus Inherit (up to 64λ), Shift+Scroll Live Wire Width & Draggable Schematic Wires',
        titleTr: 'Kalın Hat Genişliği Devralma (64λ), Shift+Scroll Canlı Genişlik & Sürüklenebilir Şematik Telleri',
        detailEn:
          'Starting a wire on wide power rails now inherits the full bus width up to 64λ; adjust wire width live in Wire or Select mode using Shift+Mouse Wheel, [ / ], or quick presets (Min/2×/4×/Rail). In the Schematic Editor, grab any horizontal or vertical wire segment and slide it smoothly while keeping all pins & T-junctions glued!',
        detailTr:
          'Kalın güç baralarından yol çekerken genişlik 64λ’ya kadar otomatik devralınır; Shift+Fare Tekerleği, [ / ] tuşları veya Min/2×/4×/Rail düğmeleriyle genişliği anında değiştirin. Şematik Editöründe dikey/yatay telleri bağlantılar kopmadan sağa-sola / yukarı-aşağı sürükleyin!',
      },
    ],
  },
  {
    version: '1.5.4',
    dateEn: 'Previous Release',
    dateTr: 'Önceki Sürüm',
    headlineEn: 'Unified Multi-Unit Grouping (Ctrl+G), 120 FPS Big-Chip Drag, FR-4 PCB Eval Board & 3D Labels ON/OFF',
    headlineTr: 'Çoklu-Ünite Gruplama (Ctrl+G), 120 FPS Büyük Çip Taşıma, FR-4 PCB Kartı & 3B Etiket AÇ/KAPAT',
    highlights: [
      {
        tagEn: 'Grouping',
        tagTr: 'Gruplama',
        titleEn: 'Unified Multi-Unit Grouping (Cells + Wires + Ports) & 120 FPS Big-Chip Dragging',
        titleTr: 'Birleşik Çoklu-Ünite Gruplama (Hücre + Yol + Port) & 120 FPS Büyük Çip Taşıma',
        detailEn:
          'Marquee select, Ctrl+A, Group (Ctrl+G), Ungroup (Ctrl+Shift+G), Make Subcell, and Copy/Paste now include hierarchical subcell instances alongside routing shapes & ports — clicking any unit moves the entire group together smoothly, with 120 FPS ghost-wireframe preview on large chips.',
        detailTr:
          'Seçim kutusu, Ctrl+A, Grupla (Ctrl+G), Grubu Çöz (Ctrl+Shift+G), Alt Hücre Yap ve Kopyala/Yapıştır artık hiyerarşik alt hücreleri, yolları ve portları birlikte kapsar. Gruplanmış devrede tek bir birime tıklayıp tüm devreyi 120 FPS hayalet çerçeveyle kasmadan taşıyabilirsiniz.',
        tryExampleId: 'alu4_risc_core',
        tryLabelEn: 'Try Grouping 4-Bit ALU',
        tryLabelTr: '4-Bit ALU’da Gruplamayı Dene',
      },
      {
        tagEn: 'PCB Board',
        tagTr: 'PCB Kartı',
        titleEn: 'Transistor → Silicon Die → JEDEC Package → 4-Layer FR-4 PCB Eval Board',
        titleTr: 'Transistör → Silisyum Zar → JEDEC Paket → 4-Katman FR-4 PCB Değerlendirme Kartı',
        detailEn:
          'Inside Full Chip, switch to "PCB Eval Board" to view your packaged IC soldered onto a 4-layer FR-4 board with X-Ray die cutaway, 4 solder-mask colors, 45° copper traces, 50Ω SMA probe, USB-C + LDO + glowing LED & clickable J1/J2 pin headers.',
        detailTr:
          'Tam Çip penceresindeki yeni "PCB Kartı" sekmesiyle çipinizi 4 katmanlı FR-4 değerlendirme kartında (X-Ray zar penceresi, 4 lehim maskesi rengi, 45° bakır yollar, 50Ω SMA prob, USB-C + LDO + LED ve tıklanabilir J1/J2 pinler) inceleyin.',
      },
      {
        tagEn: '3D View',
        tagTr: '3B Görünüm',
        titleEn: '1-Click "Labels: ON / OFF" in 3D Silicon View, 3D JEDEC Package & PCB',
        titleTr: '3B Silisyum, 3B JEDEC Paket & PCB’de Tek Tıkla "Etiket: AÇIK / KAPALI"',
        detailEn:
          'Cleanly hide or restore all floating 3D port flags, MOSFET channel badges, tox / Cj / xj callouts, JEDEC mm dimension bars, and PCB silkscreen labels with a single top-bar toggle.',
        detailTr:
          '3B Silisyum sahnesindeki tüm port bayrakları, MOSFET rozetleri, tox / Cj / xj etiketleri, 3B paket mm ölçüleri ve PCB yazılarını üst bardaki tek düğmeyle gizleyip açın.',
      },
    ],
  },
  {
    version: '1.5.3',
    dateEn: 'Previous Release',
    dateTr: 'Önceki Sürüm',
    headlineEn: 'Full-MNA Analog SPICE (SIN/DC/IDC & Miller CC), Node Probe Picker, Auto-Tidy & Print-Ready SVG',
    headlineTr: 'Tam MNA Analog SPICE (SIN/DC/IDC & Miller CC), Pin Prob Seçici, Oto-Düzen & Baskı SVG',
    highlights: [
      {
        tagEn: 'Analog SPICE',
        tagTr: 'Analog SPICE',
        titleEn: 'Full-Matrix MNA Analog Solver: SIN/DC/IDC, Unity-Gain Feedback & Live Miller C_C / R_Z',
        titleTr: 'Tam Matrisli MNA Analog Çözücü: SİNÜS/DC/IDC, Birim-Kazanç Tampon & Canlı Miller C_C / R_Z',
        detailEn:
          'Simulate 5T OTAs, 2-Stage Miller Op-Amps & Current Mirrors with true sinusoidal stimuli (SIN), analog DC bias (VBIAS/VCM), DC current sources (IDC), unity-gain feedback, Auto-Y scope scaling, and live Miller pole-splitting Phase Margin in .AC Bode.',
        detailTr:
          '5T OTA, 2-Katlı Miller Op-Amp ve Akım Aynalarını gerçek sinüs (SİNÜS), analog DC öngerilim (VBIAS/VCM), akım kaynağı (IDC), birim kazançlı geri besleme, Auto-Y osiloskop ölçekleme ve .AC Bode üzerinde canlı Miller faz payı analiziyle simüle edin.',
        tryExampleId: 'miller_opamp_2stg',
        tryLabelEn: 'Try 2-Stage Miller Op-Amp',
        tryLabelTr: '2-Katlı Miller Op-Amp’i Dene',
      },
      {
        tagEn: 'Probes',
        tagTr: 'Problar',
        titleEn: 'Interactive Pin & Internal Node Probe Picker (.TRAN, .DC & .AC)',
        titleTr: 'Etkileşimli Pin & İç Düğüm Prob Seçici (.TRAN, .DC & .AC)',
        detailEn:
          'Click "+ Add Pin / Node" above the oscilloscope to search and add any output, input, internal node (V1, TAIL, C1, Q...) or power rail, and choose any X/Y probe pair in .DC Sweep and .AC Bode.',
        detailTr:
          'Osiloskop üzerindeki "+ Pin / Düğüm Ekle" ile tüm çıkış, giriş, iç düğüm (V1, TAIL, C1, Q...) ve güç hatlarını arayıp grafiğe ekleyin; .DC ve .AC analizlerinde istediğiniz giriş/çıkış probunu seçin.',
      },
      {
        tagEn: 'Schematics',
        tagTr: 'Şematik',
        titleEn: 'Hierarchical Big-Chip Views, Topology-Aware Auto-Tidy & Black-on-White IEEE SVG Export',
        titleTr: 'Büyük Çip Blok/Kapı Şemaları, Topoloji Odaklı Oto-Düzen & Siyah-Beyaz IEEE SVG Çıktısı',
        detailEn:
          'Big chips (ALU4, 16-Pad SoC) now show clean Block, IEEE Gate, and Grouped-MOS views. Schematic Composer adds 1-click Auto-Tidy (mirroring Current Mirrors, Diff Pairs, OTAs & SRAMs) and auto-cropped black-on-white publication SVG export.',
        detailTr:
          'Büyük çipler (ALU4, 16-Pad SoC) artık temiz Blok, IEEE Kapı ve Gruplu MOS görünümleriyle açılır. Şema Editörü’ne karşılıklı analog aynalama yapan Oto-Düzen (Auto-Tidy) ve makale/rapor için otomatik kırpılmış siyah-beyaz SVG çıktısı eklendi.',
        tryExampleId: 'alu4_risc_core',
        tryLabelEn: 'Inspect 4-Bit ALU Schematic',
        tryLabelTr: '4-Bit ALU Şemasını İncele',
      },
    ],
  },
  {
    version: '1.5.2',
    dateEn: 'Previous Release',
    dateTr: 'Önceki Sürüm',
    headlineEn: '8 Layer-Safe Developer Themes, Canvas Contrast Guard & Academic/Pro Sign-Off Reports',
    headlineTr: '8 Katman-Dostu Geliştirici Teması, Tuval Kontrast Koruması & Akademik/Pro Sign-Off Raporları',
    highlights: [
      {
        tagEn: 'Themes',
        tagTr: 'Temalar',
        titleEn: '8 Studio & Developer IDE Themes in Settings (⚙️)',
        titleTr: 'Ayarlar’da (⚙️) 8 Stüdyo & Geliştirici IDE Teması',
        detailEn:
          'Switch live between Midnight Obsidian, Cosmic Nebula, Tokyo Night, Dracula, Catppuccin Mocha, Monokai Pro, Nord & Gruvbox — with protected CMOS layer colors and independent Pitch Black / Light Drafting Paper (Projector) canvas modes.',
        detailTr:
          'Gece Obsidyen, Kozmik Nebula, Tokyo Night, Dracula, Catppuccin Mocha, Monokai Pro, Nord ve Gruvbox temaları — CMOS katman renklerini koruyan özel tuval kontrastı ve Projektör (Açık Kağıt) moduyla.',
      },
      {
        tagEn: 'Wire Routing',
        tagTr: 'Yol Çizimi',
        titleEn: 'Live Wire Alignment Guides & Pin-Snap Crosshairs (Layout + Schematic)',
        titleTr: 'Canlı Kablo Hizalama Kılavuzları & Hedef Nişangahı (Layout + Şema)',
        detailEn:
          'Wire Mode (W) now projects full-viewport crosshairs, glowing center-to-center & flush-edge alignment lasers to contacts/vias/ports, and live pin-snap rings in both Layout and Schematic.',
        detailTr:
          'Kablo/Yol Modu (W) artık hem Layout’ta hem Şemada tam ekran hizalama nişangahı, kontak/via/port merkez ve kenar lazerleri ile canlı pin yakalama halkaları gösterir.',
      },
      {
        tagEn: 'Sign-Off',
        tagTr: 'Raporlama',
        titleEn: 'Customizable Academic & Professional Sign-Off Reports',
        titleTr: 'Özelleştirilebilir Akademik & Profesyonel Sign-Off Raporları',
        detailEn:
          'Enter Instructor/Professor or Technical Reviewer names, University or Company headers, engineering notes, custom PDF accent palette, selectable report sections, and dual signature/approval blocks.',
        detailTr:
          'Ders hocası / teknik onaylayan adı, üniversite veya şirket başlığı, mühendislik notları, seçilebilir rapor bölümleri, PDF vurgu rengi ve çift imza onay bloğu.',
      },
    ],
  },
  {
    version: '1.5.1',
    dateEn: 'Previous Release',
    dateTr: 'Önceki Sürüm',
    headlineEn: 'RISC CPU ALU Core, 16-Pad Full-Chip Pad-Ring, Textbook Analog ICs & Schematic Stretch',
    headlineTr: 'RISC CPU ALU Çekirdeği, 16-Padli Tam Çip Pad-Ring, Ders Kitabı Analog Devreleri & Esnek Şema Kabloları',
    highlights: [
      {
        tagEn: 'Full Chip',
        tagTr: 'Tam Çip',
        titleEn: '16-Pad Perimeter Pad-Ring ASIC (0 DRC · LVS Clean)',
        titleTr: '16-Padli Çevresel Pad-Ring ASIC (0 DRC · LVS Temiz)',
        detailEn:
          'Authentic foundry die with 16 M1–M5 bond pads, 4 corner power-ring cells, dual VDD/GND rings, dual-diode ESD clamps, and a live hierarchical 2-bit RISC ALU core.',
        detailTr:
          '16 adet M1–M5 bond pad, 4 köşe güç halkası hücresi, çift VDD/GND halkaları, çift diyotlu ESD koruma kelepçeleri ve ortada canlı hiyerarşik 2-bit RISC ALU çekirdeği.',
        tryExampleId: 'soc_pad_ring_chip',
        tryLabelEn: 'Load Pad-Ring Chip',
        tryLabelTr: 'Pad-Ring Çipi Aç',
      },
      {
        tagEn: 'CPU Core',
        tagTr: 'CPU Çekirdeği',
        titleEn: 'Open-Source 4-Bit RISC CPU ALU Core (90 Gates · 338 MOS)',
        titleTr: 'Açık Kaynak 4-Bit RISC CPU ALU Çekirdeği (90 Kapı · 338 MOS)',
        detailEn:
          '5-row hierarchical standard-cell macro supporting ADD, AND, OR, XOR + COUT & ZERO flags — Edit-in-Place any gate and run live binary simulation directly on silicon.',
        detailTr:
          'ADD, AND, OR, XOR + COUT ve ZERO bayraklarını destekleyen 5 satırlı hiyerarşik standart hücre makrosu — canlı silisyum simülasyonu ve yerinde düzenleme hazır.',
        tryExampleId: 'alu4_risc_core',
        tryLabelEn: 'Load 4-Bit ALU',
        tryLabelTr: '4-Bit ALU Aç',
      },
      {
        tagEn: 'Analog & SRAM',
        tagTr: 'Analog & Bellek',
        titleEn: 'Textbook Razavi Analog ICs & 6T CMOS SRAM Bitcell',
        titleTr: 'Razavi Ders Kitabı Analog Devreleri & 6T CMOS SRAM',
        detailEn:
          'Two-Stage Miller CMOS Op-Amp (with physical Sky130 MIM Cc + High-R Poly Rz), 5T Diff-Pair OTA, Matched 1:2 Current Mirror, and symmetric 6T SRAM bitcell.',
        detailTr:
          'İki Katlı Miller CMOS Op-Amp (fiziksel Sky130 MIM Cc + Poly Rz ile), 5T Diferansiyel OTA, Eşleşik 1:2 Akım Aynası ve simetrik 6T SRAM hücresi.',
        tryExampleId: 'miller_opamp_2stg',
        tryLabelEn: 'Load Miller Op-Amp',
        tryLabelTr: 'Miller Op-Amp Aç',
      },
      {
        tagEn: 'Schematic',
        tagTr: 'Şema Editörü',
        titleEn: 'Orthogonal Wire Stretch (Rubber-Band) & Auto-Fit',
        titleTr: 'Dik Açılı Esnek Kablo Takibi (Stretch) & Otomatik Sığdırma',
        detailEn:
          'Dragging ports or devices now rubber-bands connected wires orthogonally while keeping T-junctions intact, plus auto-fit on open and a new 2-Stage Miller Op-Amp template.',
        detailTr:
          'Port veya elemanları sürüklerken bağlı kablolar T-kavşakları kopmadan 90° dik açıyla birlikte esner; şemalar açılışta ekrana otomatik sığar.',
      },
    ],
  },
  {
    version: '1.5.0',
    dateEn: 'Previous Release',
    dateTr: 'Önceki Sürüm',
    headlineEn: 'Full Schematic Composer, Real PDK Passives, RTL→GDS & JEDEC Packages',
    headlineTr: 'Tam Ekran Şema Editörü, Gerçek PDK Pasifleri, RTL→GDS & JEDEC Paketler',
    highlights: [
      {
        tagEn: 'Schematic',
        tagTr: 'Şema',
        titleEn: 'Full-Screen Schematic Composer & Non-Destructive ECO Sync',
        titleTr: 'Tam Ekran Şema Editörü & Mevcut Routing Koruyan ECO Senkronizasyon',
        detailEn:
          'Draw schematics with live ERC & SPICE extraction, append new devices without erasing routed wires, and verify R/C passives with ratsnest flylines in LVS.',
        detailTr:
          'Canlı ERC ve SPICE çıkaran şema editörü, mevcut yolları silmeden yeni eleman ekleme (ECO) ve pasif direnç/kapasitör LVS + kılavuz çizgi doğrulaması.',
      },
      {
        tagEn: 'PDK & RTL',
        tagTr: 'PDK & RTL',
        titleEn: 'Authentic Sky130 / GF180 / IHP Passives, RTL→GDS & 6 JEDEC Packages',
        titleTr: 'Gerçek Sky130 / GF180 / IHP Pasifleri, RTL→GDS & 6 JEDEC Paket',
        detailEn:
          'Analytical PDK resistor/MIM capacitor solvers, Verilog-to-GDS standard-cell synthesizer, 1-Click DRC Auto-Fix, and true-mm QFN/SOIC/DIP/TQFP package viewer.',
        detailTr:
          'Analitik PDK direnç/MIM kapasitör çözücüleri, Verilog→GDS sentezleyici, Tek-Tık DRC Oto-Düzeltme ve gerçek mm ölçekli 6 JEDEC çip paketi.',
      },
    ],
  },
];
