/* ============================================================================
   EEENHUB EM Studio — Per-Preset Visual Anatomy & Port Placement Guides (24/24)
   Answers the 4 core student & engineer questions for EVERY single preset:
     1. Why is it shaped like this (and not a triangle/pentagon/random shape)?
     2. Why are the Ports (P1, P2...) placed at those exact spots?
     3. Why are the Probes (⊕) placed where they are?
     4. If I draw my own antenna/circuit, where should I put the Port?
   ============================================================================ */

export interface PresetAnatomyGuide {
  whyShapeEn: string;
  whyShapeTr: string;
  whyPortsEn: string;
  whyPortsTr: string;
  whyProbesEn: string;
  whyProbesTr: string;
  diyPortRuleEn: string;
  diyPortRuleTr: string;
}

export const PRESET_ANATOMY: Record<string, PresetAnatomyGuide> = {
  'esp32-ifa-24ghz': {
    whyShapeEn:
      'At 2.45 GHz, a straight quarter-wave wire sticks out ~30 mm. Engineers bend it 90° into an "L" to fit on a PCB edge, then add a shorting leg to GND on the left to create an Inverted-F (IFA). That extra leg tunes impedance to 50 Ω for free without external inductors! The clear keepout gap beside the copper arm is the window where waves escape into air.',
    whyShapeTr:
      '2.45 GHz\'te düz bir çubuk anten PCB\'den ~30 mm dışarı fırlar. Yer kazanmak için 90° büküp "L" yaparlar; sonra sol ucunu GND\'ye kısa devre ederek Ters-F (IFA) şeklini verirler. Bu ekstra bacak hiçbir bobin/kapasitör takmadan empedansı bedavaya 50 Ω yapar! İnce kol ile GND arasındaki boşluk (keepout) dalganın havaya nefes aldığı penceredir.',
    whyPortsEn:
      'Port P1 sits in the tiny 1–2 mm gap between the big GND plane and the 50 Ω feed stub — right where the ESP32 RF pin drives oscillating current into the F-arm against the GND return.',
    whyPortsTr:
      'Port P1, büyük GND düzlemi ile 50 Ω besleme bacağı arasındaki ince 1–2 mm boşluğa konmuştur — tam olarak ESP32 çipinin RF pininin akımı kola ittiği yerdir.',
    whyProbesEn:
      'Green "Wi-Fi Forward (+x)" sits straight ahead to measure useful main-beam range; Blue "Side Lobe (+y)" checks how much energy spills sideways.',
    whyProbesTr:
      'Yeşil "Wi-Fi Forward (+x)" ana yayın yönündeki menzili, Mavi "Side Lobe (+y)" ise yana kaçan yan lob (side lobe) enerjisini karşılaştırmak için oradadır.',
    diyPortRuleEn:
      'For any PCB monopole / L / F antenna: draw a GND rectangle, leave a 1.5–3 mm feed gap, draw your radiating arm, and place P1 across that tiny gap touching GND on one side and the arm on the other.',
    diyPortRuleTr:
      'Kendi PCB monopol / L / F antenini çizerken: büyük bir GND dikdörtgeni çiz, 1.5–3 mm boşluk bırakıp anten kolunu çiz, Port P1\'i tam o küçük boşluğun ortasına koy.',
  },

  'lora-868mhz-meander': {
    whyShapeEn:
      'At 868 MHz, a quarter-wave wire is 86 mm long — way too big for a compact IoT tracker! Folding the copper trace back and forth like an accordion ("meander") packs the full electrical length into a small PCB corner, trading a little bandwidth for huge size savings.',
    whyShapeTr:
      '868 MHz\'te çeyrek dalga boyu tam 86 mm\'dir — küçük bir IoT kartına sığmaz! Bakır izi akordeon gibi zikzak (meander) katlayarak aynı elektriksel uzunluğu küçücük bir köşeye sığdırırlar.',
    whyPortsEn:
      'Port P1 sits right at the narrow gap where the transceiver (SX1262) feed leg exits the MCU ground plane into the meandering arm.',
    whyPortsTr:
      'Port P1, LoRa çipinin çıkış bacağının GND düzleminden çıkıp zikzak anten koluna girdiği küçük besleme aralığındadır.',
    whyProbesEn:
      '"Forward Range (+x)" and "Back Direction (−x)" sit far on opposite sides so you can check whether the antenna radiates evenly in both directions (omnidirectional).',
    whyProbesTr:
      '"Forward (+x)" ve "Back (−x)" probları iki zıt uzağa konmuştur; böylece antenin her yöne eşit (tümyönlü) yayıp yaymadığını ölçersiniz.',
    diyPortRuleEn:
      'Always feed a meander antenna at the base stem between the ground plane and the very first bend — never in the middle of the zig-zags.',
    diyPortRuleTr:
      'Zikzak (meander) antenlerde Port P1 her zaman GND ile ilk kıvrım arasındaki giriş sapına konur; kıvrımların ortasına değil.',
  },

  'gsm-lte-dualband': {
    whyShapeEn:
      'One antenna must work at TWO frequencies (900 MHz + 1800 MHz). So it splits into two copper branches like a tuning fork: the LONG folded arm resonates at 900 MHz (longer wavelength), and the SHORT arm resonates at 1800 MHz (half the wavelength)!',
    whyShapeTr:
      'Tek antenin İKİ ayrı frekansta (900 MHz + 1800 MHz) çalışması gerekir. Çatal gibi iki kola ayrılır: UZUN katlı kol 900 MHz\'de (uzun dalga), KISA kol ise 1800 MHz\'de (yarı dalga) rezonansa girer!',
    whyPortsEn:
      'Port P1 feeds the shared stem between the modem GND plane and the fork junction so one single 50 Ω RF pin excites BOTH frequency branches simultaneously.',
    whyPortsTr:
      'Port P1, GND ile iki kolun birleştiği ortak köke konmuştur; böylece tek bir 50 Ω modem pini her iki frekans kolunu aynı anda besler.',
    whyProbesEn:
      '"Tower Direction (+x)" and "Broadside (+y)" monitor whether both cellular bands radiate cleanly without being blocked by the battery.',
    whyProbesTr:
      '"Tower Direction (+x)" ve "Broadside (+y)" probları baz istasyonu ve yan yönlerdeki sinyal gücünü (pil yaklaştırılınca ne kadar düştüğünü) ölçer.',
    diyPortRuleEn:
      'For dual-band antennas, join both length-tuned branches at a single common feed stem and place P1 between GND and that stem.',
    diyPortRuleTr:
      'Çift bantlı antende uzun ve kısa kolları tek bir giriş kökünde birleştirip Port P1\'i GND ile o kök arasına koyun.',
  },

  'gps-l1-ceramic-patch': {
    whyShapeEn:
      'A 1.575 GHz patch on ordinary FR-4 would be ~45 mm wide — huge for a smartwatch! Using high-permittivity ceramic (Alumina εr = 9.8) slows the wave by √9.8 ≈ 3.1×, shrinking the square copper patch down to a tiny ~30 mm ceramic puck.',
    whyShapeTr:
      '1.575 GHz GPS patch anteni normal FR-4\'te ~45 mm olurdu (akıllı saate sığmaz!). Yüksek dielektrikli seramik (εr = 9.8) dalgayı √9.8 ≈ 3.1 kat yavaşlatarak kare bakır yamayı minik bir seramik bloğa küçültür.',
    whyPortsEn:
      'Port P1 sits at the outer edge of the 50 Ω feed strip entering the square copper patch, driving the half-wave standing field across the ceramic cavity.',
    whyPortsTr:
      'Port P1, kare bakır yamaya giren 50 Ω besleme çizgisinin ucundadır; böylece seramik içindeki yarım dalga rezonansını temizce uyarır.',
    whyProbesEn:
      'Probes outside the ceramic edge monitor the radiated GPS wave escaping from the open patch edges.',
    whyProbesTr:
      'Seramik dışındaki problar, bakır yamanın açık kenarlarından havaya taşan GPS ışımasını ölçer.',
    diyPortRuleEn:
      'On any ceramic or FR-4 patch: connect a thin 50 Ω microstrip feed line to one edge of the patch and place P1 across the outer end of that feed line.',
    diyPortRuleTr:
      'Kendi patch antenini çizerken bakır dikdörtgenin bir kenarına ince bir 50 Ω besleme şeridi bağla ve Port P1\'i o şeridin dış ucuna enine koy.',
  },

  'uwb-5g-bowtie': {
    whyShapeEn:
      'HERE is your triangle answer! Unlike a rectangular patch (narrow single frequency), a Bowtie uses TWO opposing triangles. Because its width grows smoothly from the tiny apex to the wide outer edge, short wavelengths resonate near the center and long wavelengths near the outer edges — giving massive 3–10 GHz ultra-wideband coverage!',
    whyShapeTr:
      'İşte "neden üçgen değil?" sorusunun canlı cevabı: Bu anten ÜÇGENDİR! Papyon (Bowtie) iki karşıt üçgenden oluşur. Genişliği ortadan kenara sürekli büyüdüğü için kısa dalgalar ortada, uzun dalgalar dış kenarlarda rezonansa girer — tek antenle 3–10 GHz gibi dev bir bantta çalışır!',
    whyPortsEn:
      'Port P1 sits right in the narrow feed gap between the tips of the two triangles, pushing positive charge onto one triangle while pulling it from the other.',
    whyPortsTr:
      'Port P1 tam iki üçgenin sivri uçları arasındaki dar boşluktadır — bir üçgene (+) yük iterken diğerinden (−) çekerek geniş bantlı ışıma başlatır.',
    whyProbesEn:
      'Broadside probes measure the clean ultra-wideband wave radiating perpendicular to the bowtie arms.',
    whyProbesTr:
      'Yanlardaki problar papyon kollarına dik yönde yayılan geniş bantlı dalganın şiddetini ölçer.',
    diyPortRuleEn:
      'For any symmetric dipole or triangular bowtie: leave a 1–3 mm gap right between the two halves and place P1 spanning that center gap.',
    diyPortRuleTr:
      'Simetrik dipol veya üçgen papyon (bowtie) anten çizerken iki parçanın tam ortasında 1–3 mm boşluk bırakıp Port P1\'i o araya koyun.',
  },

  'nfc-rfid-spiral-coil': {
    whyShapeEn:
      'NFC / RFID does NOT use far-field radio waves — it works like an air-core transformer via near-field magnetic coupling! Winding the copper into concentric spiral loops concentrates the magnetic field (Hz) perpendicular to the PCB so an NFC card held nearby picks up strong induced voltage.',
    whyShapeTr:
      'NFC / RFID uzak radyo dalgası değil, yakın-alan manyetik kuplajla (hava çekirdekli trafo gibi) çalışır! Bakırı spiral sarmal yapmak PCB\'ye dik manyetik alanı (Hz) yoğunlaştırır ve yaklaştırılan karta güçlü voltaj indükler.',
    whyPortsEn:
      'Port P1 feeds the outer entry of the spiral coil so RF current circulates around every turn in the same direction to reinforce the magnetic field.',
    whyPortsTr:
      'Port P1 spiral bobinin dış giriş ucundadır; böylece akım tüm turlarda aynı yönde dönerek merkezdeki manyetik alanı güçlendirir.',
    whyProbesEn:
      'The center and outer probes measure magnetic field strength inside the coil loop — showing how placing a metal shield/phone case right against it kills the field.',
    whyProbesTr:
      'Merkezdeki ve dıştaki problar bobinin manyetik alanını ölçer; yakına metal kılıf/kapak getirildiğinde manyetik alanın nasıl çöktüğünü gösterir.',
    diyPortRuleEn:
      'For planar spiral coils, place P1 across the outer feed terminals of the coil in TEz (magnetic) polarization.',
    diyPortRuleTr:
      'Spiral bobinlerde TEz (manyetik) modunu seçip Port P1\'i sarmalın dış giriş uçlarına koyun.',
  },

  'si-emc-crosstalk': {
    whyShapeEn:
      'Two parallel copper microstrip traces represent a fast clock line (top) running right beside a sensitive sensor trace (bottom) on a 1.6 mm FR-4 PCB. When their spacing is narrow, mutual capacitance (Cm) and inductance (Lm) let energy jump across the gap!',
    whyShapeTr:
      'Üstteki bakır iz hızlı bir saat/SPI hattını, alttaki iz ise hemen yanından geçen hassas bir sensör hattını temsil eder. Araları çok yakın olunca elektrik ve manyetik alanlar boşluktan atlayıp yan hatta parazit (crosstalk) üretir.',
    whyPortsEn:
      'Port P1 (red) launches the signal into the left end of the top Aggressor trace; Port P2 (blue) sits on the bottom Victim trace so S₂₁ directly measures crosstalk leakage!',
    whyPortsTr:
      'Port P1 (kırmızı) üstteki aktif hatta sinyal verir; Port P2 (mavi) alttaki komşu hatta bağlıdır — böylece VNA\'daki S₂₁ doğrudan komşu hatta sızan paraziti ölçer!',
    whyProbesEn:
      'Probes along the Victim line monitor near-end and far-end coupled voltage in time (Scope tab) before and after turning on the grounded Guard Trace.',
    whyProbesTr:
      'Alttaki iz üzerindeki problar, araya topraklı Guard Trace koymadan önce ve sonra sızan dalganın genliğini canlı takip eder.',
    diyPortRuleEn:
      'To test crosstalk between ANY two traces you draw: put active P1 (TX) on Trace A and passive P2 (RX) on Trace B — then read S₂₁!',
    diyPortRuleTr:
      'Kendi çizdiğiniz iki iz arasındaki crosstalk\'u ölçmek için: aktif P1\'i (TX) 1. izin ucuna, pasif P2\'yi (RX) 2. izin ucuna koyun ve S₂₁\'i okuyun!',
  },

  'si-emc-split-ground': {
    whyShapeEn:
      'A high-speed trace crosses a narrow cut (split) between Digital GND and Analog GND. High-frequency return current wants to flow directly under the trace — when it hits the slot, it must detour around the gap, turning the slot into an accidental slot antenna that sprays EMI!',
    whyShapeTr:
      'Hızlı bir sinyal izi, Dijital GND ile Analog GND arasındaki yarığın (split) üzerinden geçiyor. Yüksek frekanslı dönüş akımı yarıktan geçemeyip etrafından dolaşmak zorunda kalır ve yarık istenmeyen bir EMI antenine dönüşür!',
    whyPortsEn:
      'Port P1 drives the signal trace from the left while Port P2 receives it on the right; the broken return path shows up both in degraded S₁₁/S₂₁ and strong radiated EMI.',
    whyPortsTr:
      'Port P1 sinyali soldan gönderir, Port P2 sağdan alır; alttaki kopuk dönüş yolu hem empedansı bozar hem yarıktan dışarı gürültü fışkırtır.',
    whyProbesEn:
      'The EMI probe sits right outside the slot edge to measure radiated electromagnetic interference — watch it plummet when you click "+ Close GND Bridge!"',
    whyProbesTr:
      'EMI probu tam yarığın dış kenarındadır — "+ GND Köprüsünü Kapat" dendiğinde dışarı kaçan radyasyonun nasıl bir anda kesildiğini ölçer.',
    diyPortRuleEn:
      'Put P1 at the start of the signal trace and P2 at the load end; place a ⊕ Probe outside the board edge to sniff radiated EMI.',
    diyPortRuleTr:
      'P1\'i sinyal hattının başına, P2\'yi sonuna koyun; dışarı sızan EMI radyasyonunu görmek için kart kenarının dışına bir ⊕ Prob bırakın.',
  },

  'si-emc-open-stub': {
    whyShapeEn:
      'A dangling T-branch ("open stub") hangs off a main microstrip line. At the frequency where the stub length equals λg / 4, the wave bounces off the open tip and comes back 180° out of phase — cancelling the signal and creating a deep bandstop notch!',
    whyShapeTr:
      'Ana iletim hattından sarkan boşta bir T-dalı (open stub) vardır. Dalın boyu tam çeyrek dalga boyuna (λg / 4) eşit olan frekansta açık uçtan dönen dalga ana sinyali 180° ters fazda söndürür — keskin bir çentik (notch) filtre oluşur!',
    whyPortsEn:
      'Port P1 sits at the left end of the main transmission line and Port P2 at the right end, so S₂₁ clearly shows the deep notch dip where the stub blocks transmission.',
    whyPortsTr:
      'Port P1 ana hattın sol girişinde, Port P2 sağ çıkışındadır; böylece S₂₁ grafiğinde stub\'ın hangi frekansı kestiğini keskin bir çukur olarak görürsünüz.',
    whyProbesEn:
      'Probes on the stub tip and output line verify that at the notch frequency energy gets trapped in the stub instead of reaching the output.',
    whyProbesTr:
      'Dal ucundaki ve çıkıştaki problar, kesim frekansında enerjinin çıkışa gitmek yerine stub içinde hapsolduğunu gösterir.',
    diyPortRuleEn:
      'For any 2-port filter or transmission line: place P1 across the input strip and P2 across the output strip.',
    diyPortRuleTr:
      '2-portlu her filtre ve iletim hattında Port P1 giriş şeridini, Port P2 çıkış şeridini enine kesecek şekilde konur.',
  },

  'patch-24ghz-fr4': {
    whyShapeEn:
      'A rectangular copper plate sits above a bottom GND plane separated by 1.6 mm FR-4. It acts like an open microwave resonator: length L ≈ λg / 2 (~29 mm at 2.45 GHz) sets the resonant frequency! The two small inset notches near the feed let the 50 Ω line tap slightly inside the patch where input impedance drops from ~200 Ω down to exactly 50 Ω.',
    whyShapeTr:
      '1.6 mm FR-4 üzerinde duran dikdörtgen bakır plaka bir rezonatör gibi çalışır: uzunluğu L ≈ λg / 2 (~29 mm @ 2.45 GHz) frekansı belirler! Besleme yanındaki iki küçük çentik (inset) çok önemlidir — kenarda ~200 Ω olan empedansı biraz içeri girerek tam 50 Ω\'a düşürür!',
    whyPortsEn:
      'Port P1 spans the outer start of the 50 Ω microstrip feed line (not on the patch itself!) so waves travel cleanly down the 50 Ω feed into the inset match point.',
    whyPortsTr:
      'Port P1 doğrudan yamanın ortasında değil, ona bağlı 50 Ω besleme çizgisinin dış başlangıcındadır — böylece dalga 50 Ω hattan içeri temizce girer.',
    whyProbesEn:
      'The probe at the far radiating edge measures the strong standing-wave fringe electric field escaping into air.',
    whyProbesTr:
      'Karşı kenardaki prob, yamanın açık ucundan dışarı taşan güçlü rezonans elektrik alanını izler.',
    diyPortRuleEn:
      'Always connect a 50 Ω microstrip feed line to your rectangular patch and place Port P1 across the far end of that feed line — NOT floating in the middle of the rectangle!',
    diyPortRuleTr:
      'Kendi dikdörtgen patch antenini çizdiğinde kenarına ince bir 50 Ω besleme şeridi ekle ve Port P1\'i o şeridin ucuna enine koy — dikdörtgenin ortasına rastgele koyma!',
  },

  'patch-58ghz-rogers': {
    whyShapeEn:
      'Same exact physics as the 2.45 GHz Patch, just scaled down for 5.8 GHz FPV drones / Wi-Fi 5! Because 5.8 GHz has less than half the wavelength of 2.45 GHz, the copper patch shrinks to less than half the size, and low-loss Rogers RO4003C substrate (εr = 3.55) prevents dielectric heat loss at high GHz.',
    whyShapeTr:
      '2.45 GHz Patch ile birebir aynı fizik, sadece 5.8 GHz drone / Wi-Fi için küçültülmüş! Frekans 2.4 kat büyüdüğü için dalga boyu ve bakır yama yarıdan fazla küçülür; yüksek frekansta kayıp olmasın diye düşük kayıplı RO4003C taban kullanılır.',
    whyPortsEn:
      'Port P1 sits across the left end of the 50 Ω feed line entering the inset-notched 5.8 GHz patch.',
    whyPortsTr:
      'Port P1, çentikli 5.8 GHz yamasına giren 50 Ω besleme çizgisinin sol ucunu enine keser.',
    whyProbesEn:
      'The "Far Edge Probe" sits past the opposite radiating edge to monitor peak resonant field amplitude.',
    whyProbesTr:
      '"Far Edge Probe" karşı ışıma kenarının hemen dışındadır ve rezonans tepe alanını ölçer.',
    diyPortRuleEn:
      'Want a different frequency? Keep the feed-line + inset-notch layout and scale patch length L inversely with frequency (L ∝ 1/f₀)!',
    diyPortRuleTr:
      'Farklı frekans için aynı besleme + çentik yapısını koruyup sadece yama uzunluğu L\'yi frekansla ters orantılı (L ∝ 1/f₀) küçült/büyüt!',
  },

  'dipole-halfwave': {
    whyShapeEn:
      'The simplest, purest antenna in physics: two collinear metal rods whose total tip-to-tip length is λ₀ / 2 (~60 mm at 2.4 GHz). Electrons slosh back and forth along the rod in perfect half-sine rhythm, creating a textbook donut-shaped radiation pattern — strongest sideways (broadside), ZERO off the tips (axial null)!',
    whyShapeTr:
      'Fizikteki en saf ve temel anten: toplam boyu tam yarım dalga boyu (λ₀ / 2) olan iki düz metal çubuk. Elektronlar çubuk boyunca yarım sinüs gibi ileri-geri sallanır; yanlara maksimum dalga yayar, çubuğun uç yönlerinde ise SIFIR ışıma yapar!',
    whyPortsEn:
      'Port P1 sits directly in the tiny center gap between the top and bottom arms, pushing current symmetrically into both halves (73 Ω natural match to 50 Ω!).',
    whyPortsTr:
      'Port P1 tam üst ve alt çubuğun ortasındaki küçük boşluktadır — iki kola simetrik akım basar (doğal empedansı ~73 Ω olup 50 Ω\'a çok yakındır).',
    whyProbesEn:
      'One probe sits broadside (+x, maximum signal) and one sits off the tip (+y, axial null) — proving the donut radiation pattern live!',
    whyProbesTr:
      'Bir prob yan tarafta (maksimum sinyal), diğer prob çubuk ucunda (sıfır / null) durarak dipolün simit şeklindeki ışıma desenini canlı kanıtlar!',
    diyPortRuleEn:
      'For ANY wire/rod dipole: draw two equal arms separated by a small 2–4 mm gap and place P1 right inside that center gap.',
    diyPortRuleTr:
      'Kendi dipol antenini çizerken iki eşit kol çiz, ortada 2–4 mm boşluk bırak ve Port P1\'i tam o orta boşluğa yerleştir.',
  },

  'yagi-uda-3el': {
    whyShapeEn:
      'Classic TV / rooftop directional antenna! Only the middle rod is wired to the radio. Behind it sits a slightly LONGER metal bar (Reflector, bounces waves forward like a mirror), and in front sit slightly SHORTER bars (Directors, pull & focus the wave forward like an optical lens)!',
    whyShapeTr:
      'Klasik çatı/TV yönlü anteni! Sadece ortadaki çubuk kabloya bağlıdır. Arkasındaki biraz UZUN çubuk (Yansıtıcı / Reflector) dalgayı ayna gibi öne iter; önündeki biraz KISA çubuklar (Yönlendirici / Director) ise mercek gibi dalgayı tek bir yöne odaklar!',
    whyPortsEn:
      'Port P1 connects ONLY to the center gap of the Driven Element — the Reflector and Directors are completely unpowered ("parasitic") metal rods excited purely by the wave!',
    whyPortsTr:
      'Port P1 YALNIZCA ortadaki Sürülen Elemanın (Driven) orta boşluğuna bağlıdır — arkadaki ve öndeki çubuklara kablo bağlanmaz, havadan uyarılırlar!',
    whyProbesEn:
      'Probes in front (+x) and behind (−x) compare forward main-lobe strength vs backward leakage (Front-to-Back Ratio).',
    whyProbesTr:
      'Öndeki (+x) ve arkadaki (−x) problar ana lob kazancını arkaya kaçan sızıntıyla (Ön/Arka Oranı) karşılaştırır.',
    diyPortRuleEn:
      'In parasitic arrays (Yagi), put P1 only on the single driven dipole; add a ~5% longer bar behind it and ~5–10% shorter bars ahead of it.',
    diyPortRuleTr:
      'Yagi dizisinde Port P1 sadece sürülen dipolün ortasına konur; arkasına %5 uzun yansıtıcı, önüne %5–10 kısa yönlendirici çubuklar dizilir.',
  },

  'phased-array-4el': {
    whyShapeEn:
      'How 5G towers and modern radars steer a beam WITHOUT moving parts! Four identical antenna ports stand half a wavelength (λ/2) apart in front of a metal ground reflector. By delaying the phase Δφ between neighbors, their circular ripples interfere constructively in ONE chosen angle and cancel everywhere else!',
    whyShapeTr:
      '5G baz istasyonları ve modern radarlar hiç hareketli parça olmadan ışını nasıl çevirir? Yan yana yarım dalga (λ/2) aralıklı 4 anten, aralarına faz gecikmesi Δφ verilince dairesel dalgaları sadece seçilen açıda üst üste binip tek bir odaklanmış huzme oluşturur!',
    whyPortsEn:
      'All FOUR Ports (P1, P2, P3, P4) are active red transmitters spaced λ/2 apart; changing their phase Δφ tilts the main beam from −55° to +55°.',
    whyPortsTr:
      'DÖRT portun tamamı (P1–P4) aktif kırmızı vericidir ve λ/2 aralıkla dizilidir; aralarındaki faz farkı Δφ değiştikçe ana huzme −55° ile +55° arası döner.',
    whyProbesEn:
      'Angular probes check how beam energy swings away from broadside toward the steered direction (and expose side lobes!).',
    whyProbesTr:
      'Farklı açılardaki problar huzmenin yön değiştirmesini ve yanlara kaçan side lobe\'ları ölçer.',
    diyPortRuleEn:
      'To build a phased array, place N active TX ports spaced λ₀ / 2 apart and assign progressive phases 0°, Δφ, 2Δφ, 3Δφ.',
    diyPortRuleTr:
      'Faz dizisi kurmak için λ₀ / 2 aralıkla aktif TX portları yerleştirin ve Model panelinden fazlarını 0°, Δφ, 2Δφ... olarak ayarlayın.',
  },

  'horn-xband-10ghz': {
    whyShapeEn:
      'If a rectangular waveguide just ends abruptly into open air, its impedance jumps suddenly and waves reflect back. Flaring the metal walls gradually outward like a megaphone ("Pyramidal Horn") smoothly transitions the wave from the pipe into 377 Ω free space — giving ultra-clean matching (S₁₁ < −20 dB) and high gain!',
    whyShapeTr:
      'Bir dalga kılavuzu havaya aniden açılırsa empedans sıçramasından dolayı dalga geri teper. Metal duvarları megafon gibi yumuşakça dışa açmak (Piramidal Horn) dalgayı borudan 377 Ω açık havaya pürüzsüzce geçirir — hem S₁₁ < −20 dB olur hem güçlü yönlü ışıma yapar!',
    whyPortsEn:
      'Port P1 sits inside the narrow WR-90 throat on the left with a TE10 half-sine profile, launching a guided waveguide mode that flares out of the aperture.',
    whyPortsTr:
      'Port P1 sol taraftaki dar WR-90 boğazının içindedir ve TE10 modunda dalgayı megafon ağzına doğru gönderir.',
    whyProbesEn:
      'The forward probe sits ahead of the flared mouth to measure the focused directional microwave beam.',
    whyProbesTr:
      'Ağzın önündeki prob, megafondan çıkan odaklanmış yönlü mikrodalga demetini ölçer.',
    diyPortRuleEn:
      'Place P1 across the narrow straight waveguide throat before the flare begins, spanning wall-to-wall.',
    diyPortRuleTr:
      'Horn antenlerde Port P1, genişleme başlamadan önceki dar düz kılavuz boğazını duvar-duvara kesecek şekilde yerleştirilir.',
  },

  'wr90-waveguide-cutoff': {
    whyShapeEn:
      'Two parallel solid metal walls form a standard X-Band WR-90 hollow pipe (inner width a = 22.86 mm). Because electric field must drop to zero on both metal walls, only waves whose half-wavelength fits inside (λ₀ / 2 < a → f > 6.56 GHz) can travel through!',
    whyShapeTr:
      'İki paralel kalın metal duvar, standart X-Band WR-90 borusunu (iç genişlik a = 22.86 mm) oluşturur. Elektrik alan metal duvarlarda sıfır olmak zorunda olduğu için sadece yarım dalga boyu içeri sığan yüksek frekanslar (f > 6.56 GHz) geçebilir!',
    whyPortsEn:
      'Port P1 spans wall-to-wall at the left entrance (TX) and Port P2 spans wall-to-wall at the right exit (RX) to measure exact transmission S₂₁ across the pipe.',
    whyPortsTr:
      'Port P1 sol girişi, Port P2 sağ çıkışı duvar-duvara keser; böylece VNA\'daki S₂₁ borudan yüzde kaç güç geçtiğini birebir ölçer.',
    whyProbesEn:
      '"Near Input" and "Near Output" sit inside the channel so you can watch the wave propagate strongly at 10 GHz vs decay to zero at 5 GHz (Scope tab)!',
    whyProbesTr:
      '"Near Input" ve "Near Output" probları borunun içindedir; 10 GHz\'te dalganın çıkışa ulaştığını, 5 GHz\'te ise yolda söndüğünü Scope sekmesinde canlı kanıtlar!',
    diyPortRuleEn:
      'For ANY metal waveguide, draw Port P1 & P2 as straight vertical lines touching almost from top inner metal wall to bottom inner metal wall.',
    diyPortRuleTr:
      'Her dalga kılavuzunda Port P1 ve P2, üst iç duvardan alt iç duvara kadar kanalı dikey kesecek şekilde çizilir.',
  },

  'quarter-wave-transformer': {
    whyShapeEn:
      'When a wave hits a high-dielectric block (εr = 9), it reflects like light off glass. Putting a thin matching layer of thickness λ/4 with geometric-mean permittivity εm = √(1 × 9) = 3.0 in front causes the two reflections to cancel 180° out of phase — anti-reflection coating physics!',
    whyShapeTr:
      'Dalga yüksek dielektrikli bloğa (εr = 9) çarpınca camdan yansıyan ışık gibi geri döner. Önüne tam çeyrek dalga (λ/4) kalınlığında ve εm = √(1×9) = 3.0 olan ara katman koyunca iki yansıma ters fazda birbirini yok eder — kamera merceği yansıma önleyici kaplamasıyla aynı fizik!',
    whyPortsEn:
      'Port P1 launches the incident wave from the left air section; Port P2 sits inside/past the load block to measure transmitted power S₂₁.',
    whyPortsTr:
      'Port P1 dalgayı sol taraftaki hava bölümünden gönderir; Port P2 yükün arkasından geçen gücü (S₂₁) ölçer.',
    whyProbesEn:
      'Probes before and after the matching slab let you compare standing-wave ripple with and without the λ/4 layer.',
    whyProbesTr:
      'Eşleme katmanından önceki ve sonraki problar, λ/4 katmanı varken ve yokken geri yansıma farkını izler.',
    diyPortRuleEn:
      'Place P1 at least λ/2 upstream from your dielectric interface so reflections settle cleanly, and P2 downstream inside the load region.',
    diyPortRuleTr:
      'Dielektrik arayüz deneylerinde Port P1\'i arayüzden en az λ/2 geriye, Port P2\'yi yükün arkasına yerleştirin.',
  },

  'power-splitter-y': {
    whyShapeEn:
      'A symmetric metal Y-junction splits one incoming waveguide channel into two equal output branches — with a sharp central metal wedge to divide the wave smoothly with minimal reflection, sending 50% (−3 dB) of the power into each arm!',
    whyShapeTr:
      'Simetrik metal Y-çatalı tek bir giriş kanalını iki eşit çıkış koluna ayırır; ortadaki sivri metal kama dalgayı geri teptirmeden ikiye böler — her iki kola enerjinin yarısı (%50 / −3 dB) gider!',
    whyPortsEn:
      'Port P1 feeds the left trunk; Port P2 (and the symmetric second branch) monitors the split −3 dB output.',
    whyPortsTr:
      'Port P1 sol ana gövdeyi besler; Port P2 çıkış koluna ulaşan −3 dB\'lik bölünmüş gücü ölçer.',
    whyProbesEn:
      'Symmetric probes in both the upper and lower branches confirm that both arms receive equal amplitude and identical phase.',
    whyProbesTr:
      'Üst ve alt kollardaki simetrik problar, her iki kolun da eşit genlik ve aynı fazda güç aldığını doğrular.',
    diyPortRuleEn:
      'Put P1 on the common input trunk and place RX ports/probes symmetrically at equal distances down each output branch.',
    diyPortRuleTr:
      'Güç bölücülerde P1 ortak giriş gövdesine, alıcı port/problar ise her iki çıkış koluna eşit mesafede simetrik yerleştirilir.',
  },

  'iris-bandpass-filter': {
    whyShapeEn:
      'Two pairs of metal fins ("irises") pinch the waveguide like partial mirrors, forming a resonant cavity between them (Fabry–Pérot resonator). Only the exact frequency whose half-wavelength fits between the two irises resonates and passes through; all other frequencies bounce back!',
    whyShapeTr:
      'Kılavuzun içindeki iki çift metal çıkıntı (iris), yarı geçirgen aynalar gibi davranıp aralarında bir rezonans odası (Fabry–Pérot kavitesi) oluşturur. Sadece iki iris arasına yarım dalga boyu tam sığan frekans geçer; diğer tüm frekanslar geri yansır!',
    whyPortsEn:
      'Port P1 sits upstream of Iris 1 and Port P2 sits downstream of Iris 2 so VNA S₂₁ plots the sharp bandpass filter peak.',
    whyPortsTr:
      'Port P1 ilk irisin önünde, Port P2 ikinci irisin arkasındadır; böylece VNA\'daki S₂₁ keskin bant-geçiren filtre tepesini çizer.',
    whyProbesEn:
      '"Cavity Center" shows massive standing-wave energy building up inside the resonator at resonance, while "Output Port" shows clean passband transmission.',
    whyProbesTr:
      '"Cavity Center" probu rezonans anında iki iris arasında biriken dev enerjiyi, "Output Port" ise filtreden geçen temiz sinyali gösterir.',
    diyPortRuleEn:
      'Place P1 and P2 inside the straight waveguide sections outside the first and last iris (at least λ/4 away from the irises).',
    diyPortRuleTr:
      'Kılavuz filtrelerinde P1 ve P2, ilk ve son iristen en az λ/4 dışarıdaki düz boru bölümlerine yerleştirilir.',
  },

  'waveguide-mitered-bend': {
    whyShapeEn:
      'A sharp 90° square waveguide corner bounces waves backward. Slicing off the outer corner at 45° ("mitered bend") turns it into a flat mirror that reflects the horizontal wave cleanly 90° upward with almost zero VSWR!',
    whyShapeTr:
      'Keskin 90° dik köşeli bir dalga kılavuzu dalgayı geri teptirir. Dış köşeyi 45° pahlayarak (miter) düz bir ayna haline getirince yatay gelen dalga neredeyse sıfır yansımayla 90° yukarı döner!',
    whyPortsEn:
      'Port P1 spans vertically across the horizontal input channel; Port P2 spans horizontally across the vertical exit channel.',
    whyPortsTr:
      'Port P1 yatay giriş kanalını dikey keser; Port P2 ise 90° dönmüş dikey çıkış kanalını yatay keser.',
    whyProbesEn:
      'The vertical output probe confirms clean wave arrival around the 90° corner.',
    whyProbesTr:
      'Çıkıştaki prob, dalganın 90° köşeyi kayıpsız döndüğünü doğrular.',
    diyPortRuleEn:
      'Always orient each waveguide port perpendicular to the direction the wave travels in that branch.',
    diyPortRuleTr:
      'Dalga kılavuzu dirseklerinde her portu, o kolda dalganın ilerleme yönüne dik olacak şekilde çizin.',
  },

  'dielectric-lens': {
    whyShapeEn:
      'A convex glass/dielectric lens is thicker in the center than at the edges. Because EM waves travel slower inside a dielectric (v = c₀/√εr), the center of a flat plane wave gets delayed more than the edges — bending the wavefront inward to a razor-sharp bright focal point (Snell\'s Law)!',
    whyShapeTr:
      'Dışbükey dielektrik mercek ortada kalın, kenarlarda incedir. EM dalgaları dielektrik içinde yavaşladığı için (v = c₀/√εr) düz gelen dalganın ortası kenarlarından daha çok gecikir — dalga cephesi içe bükülüp parlak bir odak noktasında toplanır (Snell Yasası)!',
    whyPortsEn:
      'Port P1 is a tall vertical Gaussian beam launcher on the left creating a wide flat wavefront; Port P2 sits right at the predicted focal point.',
    whyPortsTr:
      'Port P1 solda uzun dikey bir düzlem-dalga kaynağıdır; Port P2 ise tam beklenen odak noktasında ölçüm alır.',
    whyProbesEn:
      'Compare "Focal Point" (on-axis) vs "Off-Axis Reference" (shifted vertically) in the Scope tab to quantify how strongly the lens concentrates energy!',
    whyProbesTr:
      'Scope sekmesinde "Focal Point" (odak) ile "Off-Axis" (kenar) problarını kıyaslayarak merceğin enerjiyi kaç kat yoğunlaştırdığını görebilirsiniz!',
    diyPortRuleEn:
      'For optical lenses/prisms, draw a long vertical line Port P1 on the left to launch a wide beam, and put a ⊕ Probe where you expect the focus.',
    diyPortRuleTr:
      'Optik mercek/prizma deneylerinde geniş dalga üretmek için sola uzun dikey bir Port P1 çizin, odak noktasına ⊕ Prob koyun.',
  },

  'srr-metamaterial': {
    whyShapeEn:
      'Two nested C-shaped Split-Ring Resonators (copper rings with opposite tiny gaps) act like microscopic LC circuits! The copper loop is an inductor L and the tiny slit is a capacitor C — at their LC resonance frequency, they trap the wave and block transmission, creating an artificial negative-permeability metamaterial notch!',
    whyShapeTr:
      'İç içe iki C-şekilli Split-Ring (yarıklı halka) mikroskobik bir LC devresi gibi davranır! Bakır halka bobin (L), küçük yarık ise kapasitör (C) olur — tam LC rezonans frekansında dalgayı hapsedip geçişi kesen yapay bir metamalzeme oluşur!',
    whyPortsEn:
      'Port P1 launches a TEz magnetic wave from the left so the magnetic field threads right through the copper rings; Port P2 measures the transmitted notch on the right.',
    whyPortsTr:
      'Port P1 soldan TEz (manyetik) dalga göndererek halkaların içinden manyetik akı geçirir; Port P2 sağda oluşan keskin geçirmeme çukurunu (S₂₁) ölçer.',
    whyProbesEn:
      '"Split-Ring Gap" sits inside the tiny C-slit to catch intense resonant fields while "Transmitted Wave" checks downstream attenuation.',
    whyProbesTr:
      '"Split-Ring Gap" yarığın içindeki yoğun rezonans alanını, "Transmitted Wave" ise arkaya geçen zayıflamış dalgayı izler.',
    diyPortRuleEn:
      'In metamaterial transmission tests, place wide plane-wave Port P1 before the unit cell and Port P2 behind it in TEz mode.',
    diyPortRuleTr:
      'Metamalzeme geçiş deneylerinde hücrenin önüne geniş Port P1, arkasına Port P2 koyup TEz modunu kullanın.',
  },

  'photonic-crystal-bend': {
    whyShapeEn:
      'A periodic grid of high-index Silicon rods creates a "photonic bandgap" — waves at 14.8 GHz cannot enter the rod lattice at all! By removing ONE row and ONE column of rods (a 90° defect channel), light gets trapped inside the empty corridor and turns a sharp 90° corner with ZERO metal mirrors!',
    whyShapeTr:
      'Düzenli dizilmiş Silisyum çubuklar 14.8 GHz için "fotonik yasak bant" oluşturur — dalga çubukların arasına hiç giremez! Sadece bir satır ve bir sütun çubuğu çıkararak açılan 90° boş koridorda dalga hiç metal ayna olmadan keskin 90° viraj döner!',
    whyPortsEn:
      'Port P1 injects light directly into the left defect corridor entrance; Port P2 sits at the top vertical defect exit.',
    whyPortsTr:
      'Port P1 ışığı soldaki boş koridorun ağzına verir; Port P2 ise yukarı dönen çıkış koridorunun ucunda ölçer.',
    whyProbesEn:
      '"90° Corner Channel" and "Top Channel Output" verify that light bends cleanly around the corner instead of leaking into the lattice.',
    whyProbesTr:
      '"90° Corner" ve "Top Output" probları dalganın kristal içine kaçmadan 90° virajı temizce döndüğünü gösterir.',
    diyPortRuleEn:
      'Keep Port P1 narrow — matching the width of the missing-rod defect channel — so you excite only the guided corridor mode.',
    diyPortRuleTr:
      'Fotonik kristal koridorlarında Port P1\'i tam koridor genişliğinde dar tutun ki enerji sadece kanala girsin.',
  },

  'double-slit-diffraction': {
    whyShapeEn:
      'Thomas Young\'s legendary interference experiment in live Maxwell FDTD! A flat wave hits a solid metal wall with TWO narrow slits. Each slit acts like a fresh circular wave source; on the far right, where wave crests meet crests you get bright fringes (m = 0, ±1), and where crests meet troughs you get dark destructive nulls!',
    whyShapeTr:
      'Thomas Young\'ın meşhur çift yarık deneyi canlı Maxwell FDTD ile! Düz gelen dalga metal duvardaki İKİ dar yarıktan geçip iki yeni dairesel kaynağa dönüşür; sağda tepeler tepelerle buluşunca parlak girişim saçakları (m = 0), tepeler çukurlarla buluşunca karanlık sıfır çizgileri (null) oluşur!',
    whyPortsEn:
      'Port P1 is a tall vertical line source on the left launching a uniform plane wave equally illuminating both slits.',
    whyPortsTr:
      'Port P1 sol tarafta iki yarığı da eşit aydınlatan uzun dikey bir düzlem dalga kaynağıdır.',
    whyProbesEn:
      '"m=0 Central Maximum" sits straight ahead (constructive peak) while "First Destructive Null" sits at the cancellation angle — compare them live in Scope!',
    whyProbesTr:
      '"m=0 Central Maximum" tam ortadaki yapıcı girişim tepesinde, "First Destructive Null" ise yıkıcı sönümleme açısındadır — Scope sekmesinde farkı net görürsünüz!',
    diyPortRuleEn:
      'For diffraction/slit experiments, use a wide uniform vertical line Port P1 on the left and place multiple ⊕ Probes along a screen line on the right.',
    diyPortRuleTr:
      'Kırınım/girişim deneylerinde sola uzun dikey bir Port P1 koyun, sağdaki perde hattı boyunca birden fazla ⊕ Prob dizip genlikleri kıyaslayın.',
  },
};

export interface PortPlacementPattern {
  id: 'dipole' | 'patch' | 'ifa' | 'waveguide';
  titleEn: string;
  titleTr: string;
  ruleEn: string;
  ruleTr: string;
}

export const DIY_PORT_PATTERNS: PortPlacementPattern[] = [
  {
    id: 'dipole',
    titleEn: '1. Dipole / Bowtie (2 Arms)',
    titleTr: '1. Dipol / Üçgen Papyon (2 Kol)',
    ruleEn: 'Leave a 1–3 mm gap in the exact middle between the two arms. Place P1 inside that center gap.',
    ruleTr: 'İki kolun tam ortasında 1–3 mm boşluk bırakın. Port P1\'i o orta boşluğa yerleştirin.',
  },
  {
    id: 'patch',
    titleEn: '2. Patch / Microstrip (Over GND)',
    titleTr: '2. Patch / Dikdörtgen (Altı GND)',
    ruleEn: 'Connect a thin 50 Ω feed strip to the patch edge. Place P1 across the OUTER end of that strip.',
    ruleTr: 'Dikdörtgenin kenarına ince bir 50 Ω besleme çizgisi ekleyin. Port P1\'i o şeridin DIŞ ucuna enine koyun.',
  },
  {
    id: 'ifa',
    titleEn: '3. PCB Monopole / L / F (Side GND)',
    titleTr: '3. PCB Monopol / L / F (Yan GND)',
    ruleEn: 'Draw a GND block, leave a 1.5–3 mm feed gap, draw your arm, and put P1 across that tiny gap.',
    ruleTr: 'GND bloğu çizip 1.5–3 mm boşlukla kolu çizin; Port P1\'i tam GND ile kol arasındaki o küçük boşluğa koyun.',
  },
  {
    id: 'waveguide',
    titleEn: '4. Waveguide / Filter (2-Port Pipe)',
    titleTr: '4. Dalga Kılavuzu / Filtre (2-Port)',
    ruleEn: 'Place P1 across the input mouth (wall-to-wall) and P2 across the exit mouth to measure S₂₁.',
    ruleTr: 'P1\'i giriş ağzına, P2\'yi çıkış ağzına duvar-duvara dikey yerleştirip S₂₁ geçişini ölçün.',
  },
];
