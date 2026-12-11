import { Language } from '../types/vlsi';

export interface VerificationRuleGuide {
  id: string;
  badge: string;
  titleEn: string;
  titleTr: string;
  whatEn: string;
  whatTr: string;
  whyEn: string;
  whyTr: string;
  fixEn: string;
  fixTr: string;
}

export const VERIFICATION_GUIDES: Record<string, VerificationRuleGuide> = {
  latchup_ptap: {
    id: 'latchup_ptap',
    badge: 'Foundry LU.2 · Latch-Up',
    titleEn: 'Substrate P-Tap Latch-Up Rule (NMOS)',
    titleTr: 'Alttaş P-Tap Latch-Up Kuralı (NMOS)',
    whatEn:
      'Every NMOS transistor sits in the P-type silicon substrate and must have a contacted P-Tap (substrate tie to GND) within the foundry maximum radius (e.g. 15µm in Sky130A, 10µm in FreePDK45, 20µm in GF180/SCMOS).',
    whatTr:
      'Her NMOS transistör P-tipi silisyum alttaş içinde yer alır ve dökümhane sınır mesafesi içinde (Sky130A’da 15µm, FreePDK45’te 10µm, GF180/SCMOS’ta 20µm) kontaklı bir P-Tap (GND alttaş bağı) bulunması zorunludur.',
    whyEn:
      'Far from a P-Tap, substrate resistance R_sub grows large. Switching noise can forward-bias the parasitic PNPN thyristor between PMOS N-Well and NMOS P-Sub, triggering a destructive VDD-to-GND short circuit (Latch-Up) that permanently burns the chip.',
    whyTr:
      'P-Tap uzaklaştıkça alttaş direnci (R_sub) büyür. Anahtarlama gürültüsü, PMOS N-Kuyusu ile NMOS alttaş arasındaki parazitik PNPN tristörü tetikleyip VDD’den GND’ye kalıcı kısa devre (Latch-Up) oluşturarak çipi yakabilir.',
    fixEn:
      'Move the NMOS block closer to an existing P-Tap, drop a P-Tap cell (+ PDK → Well/Sub Tap) nearby wired to GND, or double-click the PCell and enable Guard Ring.',
    fixTr:
      'NMOS bloğunu mevcut P-Tap’e yaklaştırın, yanına GND’ye bağlı bir P-Tap (+ PDK → Sub Tap) koyun veya PCell’e çift tıklayıp Guard Ring (Koruma Halkası) seçeneğini açın.',
  },

  latchup_ntap: {
    id: 'latchup_ntap',
    badge: 'Foundry LU.3 · Floating Well',
    titleEn: 'N-Well N-Tap & Floating Well Rule (PMOS)',
    titleTr: 'N-Kuyu N-Tap ve Yüzen Kuyu Kuralı (PMOS)',
    whatEn:
      'Every PMOS sits inside an N-Well pocket. That EXACT connected N-Well island must contain a contacted N-Tap tied to VDD within the foundry tap-distance limit.',
    whatTr:
      'Her PMOS bir N-Kuyu (N-Well) cebi içindedir. O PMOS’un bulunduğu aynı N-Kuyu adası içinde, dökümhane mesafe sınırı dahilinde VDD’ye bağlı kontaklı bir N-Tap bulunmalıdır.',
    whyEn:
      'An N-Tap inside a different, disconnected N-Well cannot bias an isolated pocket! A floating N-Well has an undefined bulk voltage, shifts threshold voltage V_th unpredictably, and causes immediate Latch-Up.',
    whyTr:
      'Başka, kopuk bir N-Kuyu içindeki N-Tap, izole kalmış bir N-Kuyuyu besleyemez! Yüzen (floating) N-Kuyunun gövde gerilimi belirsiz kalır, eşik gerilimi (V_th) kayar ve anında Latch-Up oluşur.',
    fixEn:
      'Place a contacted N-Tap inside this PMOS N-Well wired to VDD, merge this N-Well with a nearby VDD-tied N-Well, or enable Guard Ring on the PMOS PCell.',
    fixTr:
      'Bu PMOS N-Kuyusu içine VDD’ye bağlı kontaklı bir N-Tap yerleştirin, bu N-Kuyuyu yakındaki N-Tap’li N-Kuyu ile birleştirin veya PMOS PCell’de Guard Ring’i açın.',
  },

  density_cmp: {
    id: 'density_cmp',
    badge: 'CMP DFM · 20%–80%',
    titleEn: 'CMP Metal Density & Dummy Metal Fill',
    titleTr: 'CMP Metal Yoğunluğu ve Dummy Metal Dolgu',
    whatEn:
      'Foundries require every used metal layer (M1–M6) to cover roughly 20%–80% of the die area so the surface stays uniformly flat.',
    whatTr:
      'Dökümhaneler, kullanılan her metal katmanının (M1–M6) çip alanının yaklaşık %20–%80’ini kaplamasını ister; böylece yüzey her yerde eşit düzlükte kalır.',
    whyEn:
      'During fabrication, Chemical-Mechanical Polishing (CMP) grinds each layer flat like fine sandpaper. In sparse regions (< 20% metal), soft oxide polishes away too fast (dishing/erosion), causing broken vias and lithography defocus. Above 80%, metal smears and shorts.',
    whyTr:
      'Üretimde Kimyasal-Mekanik Parlatma (CMP) her katmanı zımpara gibi düzleştirir. Metalin seyrek olduğu (< %20) boş alanlarda yumuşak oksit fazla aşınır (dishing/erozyon) ve üstteki via’lar kopar, odak bozulur. %80 üstünde ise metal sıvanıp kısa devre yapar.',
    fixEn:
      'Pack blocks more compactly or click the layer’s "+ Fill M1/M2…" (or "Fill All Low Layers") button to insert isolated DRC-clean floating Dummy Metal checkerboard tiles.',
    fixTr:
      'Blokları birbirine daha sıkı yerleştirin ya da ilgili katmanın "+ Dolgu M1/M2…" (veya "Tüm Eksik Katmanları Doldur") butonuna tıklayarak elektriksel olarak izole, DRC-temiz Dummy Metal karoları ekleyin.',
  },

  antenna_par: {
    id: 'antenna_par',
    badge: 'Plasma PAR · ≤ 400:1',
    titleEn: 'Process Antenna Ratio (Plasma Gate Damage)',
    titleTr: 'Proses Anten Oranı (Plazma Kapı Hasarı)',
    whatEn:
      'Measures the area of a metal wire connected to a MOSFET gate divided by the tiny gate-oxide area (Metal Area / Gate Area).',
    whatTr:
      'Bir MOSFET kapısına bağlı metal tel alanının, incecik kapı oksidi alanına oranını (Metal Alanı / Kapı Alanı) ölçer.',
    whyEn:
      'During plasma etching in the fab, long metal traces act like lightning-rod antennas collecting high electric charge. Before upper metals connect a discharging diffusion diode, that charge punches straight through the ~2–3nm gate oxide and permanently destroys the transistor.',
    whyTr:
      'Üretimdeki plazma aşındırma sırasında uzun metal hatlar paratoner (anten) gibi yüksek elektrik yükü toplar. Üst katmanlar tamamlanmadan bu yük ~2–3nm kalınlığındaki kapı oksidini delip transistörü kalıcı olarak bozar.',
    fixEn:
      'Break long metal runs near the gate with a short Metal Jumper (via up one metal layer and back down) so the long wire is isolated during lower-metal etch, or attach a reverse-biased Antenna Diode.',
    fixTr:
      'Kapıya yakın noktada uzun metal hattı bir üst metal katmanına kısa köprü (Metal Jumper) ile bölün veya kapı hattına ters kutuplu bir Anten Diyodu bağlayın.',
  },

  erc_floating_island: {
    id: 'erc_floating_island',
    badge: 'Layout / Sch ERC',
    titleEn: 'Unconnected / Unpowered Floating Circuit Island',
    titleTr: 'Bağlantısız / Beslemesiz Yüzen Devre Adası',
    whatEn:
      'A group of MOSFETs (such as a newly dropped Current Mirror or Diff Pair) has NO electrical connection to VDD or GND (0).',
    whatTr:
      'Bir grup MOSFET (örneğin yeni koyduğunuz bir Current Mirror veya Diff Pair) henüz VDD veya GND (0) besleme hatlarına hiçbir yoldan bağlı değil.',
    whyEn:
      'Geometry DRC checks shapes (width/spacing), not whether your circuit is actually powered! A floating subcircuit has undefined DC node voltages, cannot conduct current, and causes singular-matrix / convergence warnings in SPICE.',
    whyTr:
      'Geometri DRC yalnızca şekil kurallarına (genişlik/boşluk) bakar; devrenin gerçekten beslenip beslenmediğine bakmaz! Yüzen bir devre adasının DC gerilimleri belirsizdir, akım akıtamaz ve SPICE simülasyonunda yakınsama hatasına yol açar.',
    fixEn:
      'Use the Wire tool (W) to connect the block’s source/supply rail (e.g. SRC → GND or VDD) and route its signal pins (IREF, IOUT, INP, INN) to the rest of your circuit.',
    fixTr:
      'Kablo (W) aracıyla bloğun kaynak/besleme hattını (örn. SRC → GND veya VDD) ve sinyal pinlerini (IREF, IOUT, INP, INN) ana devrenize bağlayın.',
  },

  erc_untied_tap: {
    id: 'erc_untied_tap',
    badge: 'Layout ERC · Well Tie',
    titleEn: 'Substrate Tap / Guard Ring Not Wired to Rail',
    titleTr: 'Alttaş Tap / Koruma Halkası Beslemeye Bağlı Değil',
    whatEn:
      'A contacted P-Tap / N-Tap or Guard Ring exists in silicon, but its Metal1 ring is sitting on a local/floating net instead of GND (for P-Tap) or VDD (for N-Tap).',
    whatTr:
      'Silisyumda kontaklı bir P-Tap / N-Tap veya Koruma Halkası (Guard Ring) var, ancak üstündeki Metal1 halka henüz GND’ye (P-Tap için) veya VDD’ye (N-Tap için) bağlanmamış.',
    whyEn:
      'A guard ring or substrate tap only clamps substrate voltage and stops Latch-Up when electrically tied to a low-impedance supply rail (GND/VDD). Left floating, it cannot sink substrate current.',
    whyTr:
      'Bir koruma halkası veya alttaş tap’i, ancak düşük empedanslı bir besleme hattına (GND/VDD) elektriksel olarak bağlandığında alttaş gerilimini sabitleyip Latch-Up’ı önler. Boşta kalırsa koruma sağlamaz.',
    fixEn:
      'Draw a Metal1 trace from the P-Tap / Guard Ring to your GND rail (or from an N-Tap / N-Well Guard Ring to VDD).',
    fixTr:
      'P-Tap / Koruma Halkasından GND hattına (N-Tap / N-Kuyu Halkasından ise VDD hattına) bir Metal1 yolu çekin.',
  },

  split_net: {
    id: 'split_net',
    badge: 'Connectivity DRC',
    titleEn: 'Split-Net (Same Label on Disconnected Islands)',
    titleTr: 'Bölünmüş Ağ / Split-Net (Aynı Etiket Kopuk İki Hatta)',
    whatEn:
      'Two physically separate metal/poly conductors carry the exact same net label (for example two disconnected wires both labeled "GND" or "IN").',
    whatTr:
      'Fiziksel olarak birbirine değmeyen iki ayrı metal/poly hattına aynı etiket verilmiş (örneğin birbirine bağlanmamış iki ayrı "GND" veya "IN" etiketi).',
    whyEn:
      'In real silicon, typing the same text label twice does NOT magically wire them together! The foundry manufactures two open-circuited pieces of metal — only physical Metal + Contact/Via connects nets.',
    whyTr:
      'Gerçek silisyumda iki ayrı yere aynı etiketi yazmak onları sihirli biçimde birbirine bağlamaz! Dökümhane bunları kopuk (açık devre) iki parça olarak üretir — bağlantıyı yalnızca fiziksel Metal + Contact/Via sağlar.',
    fixEn:
      'Route a physical metal wire (following the dashed guide line) between the two islands, OR give the second island its own distinct label name.',
    fixTr:
      'Kesikli rehber çizgiyi takip ederek iki adayı fiziksel metal yolla birbirine bağlayın VEYA ikinci adaya farklı bir etiket ismi verin.',
  },

  short_circuit: {
    id: 'short_circuit',
    badge: 'Hard DRC · Short',
    titleEn: 'Short Circuit Between Two Different Nets',
    titleTr: 'İki Farklı Ağ Arasında Kısa Devre (Short)',
    whatEn:
      'Two conductors with different net labels (for example VDD and GND, or IN and OUT) physically touch or overlap on the same conductive layer or through a via.',
    whatTr:
      'Farklı etiketlere sahip iki iletken (örneğin VDD ile GND veya IN ile OUT) aynı iletken katmanda veya bir via üzerinden fiziksel olarak birbirine değiyor.',
    whyEn:
      'A direct short fuses the two nodes into one electrical node — shorting VDD to GND destroys the chip with massive crowbar current, and shorting two signals corrupts logic/analog operation.',
    whyTr:
      'Doğrudan temas iki düğümü tek bir elektriksel düğüme dönüştürür — VDD–GND kısa devresi çipi yüksek akımla yakar, sinyal kısa devresi ise devrenin çalışmasını tamamen bozar.',
    fixEn:
      'Separate the overlapping shapes, cross over on a different metal layer (e.g. jump to M2 with Via1), or remove the accidental duplicate label.',
    fixTr:
      'Çakışan şekilleri ayırın, geçişi farklı bir metal katmanından yapın (örn. Via1 ile M2’ye atlayın) veya yanlışlıkla konulan fazla etiketi silin.',
  },

  mask_width: {
    id: 'mask_width',
    badge: 'Mask Geometry DRC',
    titleEn: 'Minimum Width Violation',
    titleTr: 'Minimum Genişlik (Min Width) İhlali',
    whatEn:
      'A drawn polygon on this mask layer is narrower than the PDK’s minimum printable width.',
    whatTr:
      'Bu katmanda çizilen şekil, seçili PDK’nın fotolitografi ile güvenilir basabileceği minimum genişlikten daha ince.',
    whyEn:
      'Features thinner than the photolithography resolution limit suffer diffraction necking and snap open (broken wire or broken transistor gate) during wafer etching.',
    whyTr:
      'Fotolitografi çözünürlük sınırının altındaki ince çizgiler aşındırma sırasında incelip kopar (açık devre metal veya kopuk transistör kapısı oluşur).',
    fixEn:
      'Widen the box to at least the layer’s minimum width shown in the left panel, or click the green "Fix" button to auto-repair it.',
    fixTr:
      'Şekli sol panelde görünen minimum genişliğe kadar büyütün veya yeşil "Düzelt / Fix" butonuna basıp otomatik onarın.',
  },

  mask_spacing: {
    id: 'mask_spacing',
    badge: 'Mask Geometry DRC',
    titleEn: 'Minimum Spacing Violation',
    titleTr: 'Minimum Boşluk (Min Spacing) İhlali',
    whatEn:
      'Two separate shapes on the same (or interacting) layer are closer than the minimum foundry separation.',
    whatTr:
      'Aynı (veya etkileşen) katmandaki iki ayrı şekil, dökümhanenin izin verdiği minimum aralıktan daha yakın.',
    whyEn:
      'Optical proximity diffraction blurs closely spaced shapes together, causing accidental metal bridges (shorts) or punch-through leakage between diffusions/wells.',
    whyTr:
      'Optik kırınım (difraksiyon) yüzünden birbirine çok yakın şekiller üretimde birbirine kaynaşır; metal kısa devreleri veya difüzyonlar arası kaçak akım (punch-through) oluşur.',
    fixEn:
      'Move the shapes apart by at least the required λ spacing (check the live DRC halo) or click "Fix" to nudge them apart cleanly.',
    fixTr:
      'Şekilleri gereken λ boşluğu kadar birbirinden uzaklaştırın veya "Düzelt / Fix" butonuyla otomatik ayırın.',
  },

  mask_overhang: {
    id: 'mask_overhang',
    badge: 'Transistor DRC',
    titleEn: 'Poly Gate / Diffusion Overhang Violation',
    titleTr: 'Poly Kapı / Difüzyon Taşma (Overhang) İhlali',
    whatEn:
      'Polysilicon must extend past active diffusion on both ends of a MOSFET channel, and active diffusion must extend past both sides of the poly gate.',
    whatTr:
      'Polysilicon kapı, aktif difüzyonun her iki ucundan dışarı taşmalı; aktif difüzyon da kapının iki yanında yeterli Source/Drain payı bırakmalıdır.',
    whyEn:
      'If poly stops too close to the diffusion edge, mask misalignment leaves a conductive gap around the gate that permanently shorts Source to Drain (an always-ON leaking transistor).',
    whyTr:
      'Poly difüzyon kenarında yeterince taşmazsa maske hizalama hatasında Source ile Drain kapının etrafından kısa devre olur (hiç kapanmayan, sürekli akım sızdıran transistör).',
    fixEn:
      'Extend the poly gate ends past the diffusion edge (or widen the S/D diffusion) — or click "Fix" for instant repair.',
    fixTr:
      'Poly uçlarını difüzyondan dışarı uzatın (veya Source/Drain difüzyonunu genişletin) — ya da "Düzelt / Fix" ile anında onarın.',
  },

  mask_well: {
    id: 'mask_well',
    badge: 'Well DRC',
    titleEn: 'N-Well Enclosure / PMOS Placement Rule',
    titleTr: 'N-Kuyu (N-Well) Kuşatma / PMOS Kuralı',
    whatEn:
      'Every P+ active diffusion (PMOS) must be completely enclosed inside an N-Well with sufficient margin around all 4 sides.',
    whatTr:
      'Her P+ aktif difüzyon (PMOS), dört kenardan yeterli güvenlik payı ile tamamen bir N-Kuyu (N-Well) içinde yer almalıdır.',
    whyEn:
      'P+ diffusion outside an N-Well lands directly in the P-substrate (shorting PMOS terminals to substrate, no transistor forms!). Tight enclosure causes depletion punch-through to the well wall.',
    whyTr:
      'N-Kuyu dışına taşan P+ difüzyon doğrudan P-alttaşa değer ve PMOS transistör oluşmaz! Yetersiz kuşatma payı ise kuyu duvarına tükenme bölgesi sızıntısı (punch-through) yapar.',
    fixEn:
      'Draw or expand an N-Well rectangle enclosing the P+ diffusion on all sides by at least the PDK margin, or click "Fix".',
    fixTr:
      'P+ difüzyonu dört yandan gereken PDK payı kadar saran bir N-Well çizin/genişletin veya "Düzelt / Fix" kullanın.',
  },

  mask_contact_via: {
    id: 'mask_contact_via',
    badge: 'Contact / Via DRC',
    titleEn: 'Contact / Via Enclosure & Placement Rule',
    titleTr: 'Contact / Via Kuşatma ve Yerleşim Kuralı',
    whatEn:
      'Contacts and Vias must meet exact square size, sit surrounded by both lower and upper conductive layers, and NEVER sit directly on top of a MOSFET gate channel.',
    whatTr:
      'Contact ve Via kesimleri tam kare boyutta olmalı, hem alt hem üst iletken katman tarafından sarılmalı ve ASLA doğrudan MOSFET kapı kanalı üzerine konulmamalıdır.',
    whyEn:
      'An unenclosed or misaligned via lands partially in oxide (high resistance or open circuit). A contact directly over a gate channel spikes straight through the thin gate oxide and shorts the gate to the channel!',
    whyTr:
      'Yeterince sarılmamış bir via oksit kenarına düşüp yüksek direnç veya açık devre yapar. Doğrudan kapı kanalının üstüne konan contact ise ince kapı oksidini delip kapıyı kanala kısa devre eder!',
    fixEn:
      'Expand the surrounding Metal/Poly/Diff pad around the Contact/Via, or route poly off the diffusion before placing a poly contact.',
    fixTr:
      'Contact/Via etrafındaki Metal/Poly/Diff pedini büyütün; poly kontağını mutlaka difüzyon dışına çıkardığınız poly uzantısına koyun.',
  },

  mask_special: {
    id: 'mask_special',
    badge: 'Advanced Process DRC',
    titleEn: 'Triple-Well / HV Oxide / MIM / Passivation Rule',
    titleTr: 'Üçlü Kuyu / Yüksek Voltaj / MIM / Pasivasyon Kuralı',
    whatEn:
      'Special process layers (Deep N-Well isolation rings, High-Voltage thick oxide, Salicide Block, MIM top/bottom plates, Passivation pad openings) enforce strict overlap and ring rules.',
    whatTr:
      'Özel proses katmanları (Derin N-Kuyu halkası, Yüksek Voltaj kalın oksit, Salicide Block, MIM plakaları, Pasivasyon pad penceresi) katı halka ve örtüşme kuralları gerektirir.',
    whyEn:
      'An unringed Deep N-Well leaks to the substrate; partial HV oxide causes instant gate breakdown at 3.3V/5V; missing MIM plates or passivation over-etch ruins the fabricated die.',
    whyTr:
      'N-Kuyu halkası olmayan Derin N-Kuyu alttaşa sızar; kısmi HV oksit 3.3V/5V altında anında delinir; eksik MIM plakası veya yanlış pasivasyon penceresi üretilen çipi kullanılamaz kılar.',
    fixEn:
      'Check the exact rule message and enclose the target layer cleanly on all sides according to the active PDK rules.',
    fixTr:
      'Kural mesajındaki mesafe/halka gereksinimine göre ilgili özel katmanı dört yandan temizce kuşatın.',
  },

  schematic_erc: {
    id: 'schematic_erc',
    badge: 'Schematic ERC',
    titleEn: 'Schematic Electrical Rule Check (ERC)',
    titleTr: 'Şematik Elektriksel Kural Kontrolü (ERC)',
    whatEn:
      'Checks your schematic wiring for electrical bugs before simulation or layout: floating unconnected pins, unpowered floating islands (no path to VDD/GND), VDD–GND shorts, conflicting net labels, and duplicate component names.',
    whatTr:
      'Simülasyon ve layout öncesinde şemanızdaki elektriksel hataları denetler: boşta kalmış pinler, beslemesiz yüzen devre adaları (VDD/GND yolu olmayan bloklar), VDD–GND kısa devreleri, çakışan ağ etiketleri ve mükerrer eleman isimleri.',
    whyEn:
      'A floating MOSFET gate charges unpredictably, an unpowered island cannot run DC/AC SPICE operating points cleanly, and duplicate SPICE names (two M1s) make netlists invalid.',
    whyTr:
      'Boşta kalan bir MOSFET kapısı rastgele yüklenir, beslemesiz bir devre adası SPICE’ta kararlı DC/AC çalışma noktası bulamaz ve aynı isimli iki eleman (iki tane M1) geçersiz SPICE netlist üretir.',
    fixEn:
      'Wire every pin to a net/port/rail, give floating PCell blocks a path to VDD/GND (e.g. connect SRC to GND), resolve any conflicting labels, and keep component names unique.',
    fixTr:
      'Her pini bir tel/port/beslemeye bağlayın, yüzen PCell bloklarını VDD/GND hatlarına (örn. SRC → GND) bağlayın, çakışan etiketleri tekilleştirin ve eleman isimlerini benzersiz tutun.',
  },
};

export const SIGN_OFF_SECTION_GUIDES = {
  latchup: VERIFICATION_GUIDES.latchup_ptap,
  density: VERIFICATION_GUIDES.density_cmp,
  antenna: VERIFICATION_GUIDES.antenna_par,
  erc: VERIFICATION_GUIDES.erc_floating_island,
} as const;

export const GLOSSARY_GUIDE_LIST: VerificationRuleGuide[] = [
  VERIFICATION_GUIDES.latchup_ptap,
  VERIFICATION_GUIDES.latchup_ntap,
  VERIFICATION_GUIDES.density_cmp,
  VERIFICATION_GUIDES.antenna_par,
  VERIFICATION_GUIDES.erc_floating_island,
  VERIFICATION_GUIDES.erc_untied_tap,
  VERIFICATION_GUIDES.split_net,
  VERIFICATION_GUIDES.short_circuit,
  VERIFICATION_GUIDES.mask_width,
  VERIFICATION_GUIDES.mask_spacing,
  VERIFICATION_GUIDES.mask_overhang,
  VERIFICATION_GUIDES.mask_well,
  VERIFICATION_GUIDES.mask_contact_via,
];

/**
 * Resolves ANY DRC, Sign-Off, or Layout ERC ruleCode into a beginner-friendly
 * bilingual physics explanation (What · Why it fails · How to fix).
 */
export function resolveVerificationGuide(
  ruleCode: string,
  message = ''
): VerificationRuleGuide {
  const rc = (ruleCode || '').trim().toUpperCase();
  const msg = (message || '').toUpperCase();

  if (rc.startsWith('LATCHUP.NTAP') || rc.startsWith('LU.NTAP')) {
    return VERIFICATION_GUIDES.latchup_ntap;
  }
  if (rc.startsWith('LATCHUP.PTAP') || rc.startsWith('LU.PTAP') || rc.includes('LATCHUP')) {
    return VERIFICATION_GUIDES.latchup_ptap;
  }
  if (rc.startsWith('DENSITY')) {
    return VERIFICATION_GUIDES.density_cmp;
  }
  if (rc.startsWith('ANTENNA')) {
    return VERIFICATION_GUIDES.antenna_par;
  }
  if (rc === 'ERC.FLOATING_ISLAND') {
    return VERIFICATION_GUIDES.erc_floating_island;
  }
  if (rc === 'ERC.PTAP_NOT_TIED' || rc === 'ERC.NTAP_NOT_TIED' || rc.startsWith('ERC.')) {
    return VERIFICATION_GUIDES.erc_untied_tap;
  }
  if (rc.includes('SPLIT')) {
    return VERIFICATION_GUIDES.split_net;
  }
  if (rc.includes('SHORT')) {
    return VERIFICATION_GUIDES.short_circuit;
  }
  if (rc.includes('WIDTH')) {
    return VERIFICATION_GUIDES.mask_width;
  }
  if (rc.includes('SPACE')) {
    return VERIFICATION_GUIDES.mask_spacing;
  }
  if (rc.includes('OVERHANG')) {
    return VERIFICATION_GUIDES.mask_overhang;
  }
  if (
    rc.includes('DNW') ||
    rc.includes('HVOX') ||
    rc.includes('SALBLOCK') ||
    rc.includes('MIM') ||
    rc.includes('PASSIV')
  ) {
    return VERIFICATION_GUIDES.mask_special;
  }
  if (rc.includes('WELL') || rc.includes('PMOS_NWELL')) {
    return VERIFICATION_GUIDES.mask_well;
  }
  if (rc.includes('CONTACT') || rc.includes('VIA') || rc.includes('STACK') || rc.includes('ENC.CONTACT')) {
    return VERIFICATION_GUIDES.mask_contact_via;
  }
  if (msg.includes('N-WELL') || msg.includes('NTAP')) {
    return VERIFICATION_GUIDES.latchup_ntap;
  }
  return VERIFICATION_GUIDES.mask_width;
}

export function getGuideText(
  g: VerificationRuleGuide,
  lang: Language
): { title: string; what: string; why: string; fix: string } {
  return lang === 'en'
    ? { title: g.titleEn, what: g.whatEn, why: g.whyEn, fix: g.fixEn }
    : { title: g.titleTr, what: g.whatTr, why: g.whyTr, fix: g.fixTr };
}
