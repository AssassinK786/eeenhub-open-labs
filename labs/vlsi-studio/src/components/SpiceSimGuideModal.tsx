import React, { useEffect, useState } from 'react';
import { ArrowRight, BookOpen, HelpCircle, Lightbulb, X } from 'lucide-react';
import { Language } from '../types/vlsi';
import type { SpiceAnalysisMode } from './SpiceSimTab';

type GuideSectionId = SpiceAnalysisMode | 'sources';

interface GuideParamRow {
  symbol: string;
  nameEn: string;
  nameTr: string;
  descEn: string;
  descTr: string;
}

interface GuideEntry {
  id: GuideSectionId;
  shortLabel: string;
  accent: string;
  titleEn: string;
  titleTr: string;
  whatEn: string;
  whatTr: string;
  formula: string;
  params: GuideParamRow[];
  tipEn: string;
  tipTr: string;
}

const GUIDE_ENTRIES: GuideEntry[] = [
  {
    id: 'tran',
    shortLabel: '.TRAN',
    accent: 'text-sky-300 border-sky-500/40 bg-sky-950/40',
    titleEn: 'Transient Time-Domain Simulation (.TRAN)',
    titleTr: 'Zaman Domeni Geçici Analiz (.TRAN)',
    whatEn:
      'Simulates how every voltage V(t) and supply current I(t) evolves over real time (ps–µs) when inputs switch or oscillate. Use it to measure propagation delay, rise/fall edges, Miller capacitive overshoot, slew rate, and dynamic power.',
    whatTr:
      'Girişler anahtarlandığında veya salındığında tüm düğüm voltajlarının V(t) ve besleme akımının I(t) gerçek zamanda (ps–µs) nasıl değiştiğini çözer. Gecikme, yükselme/düşme süresi, Miller aşımı, slew rate ve dinamik güç ölçümü için kullanılır.',
    formula: 'C · dV/dt + I_MOS(V_gs, V_ds) = 0  |  tpd = (tpHL + tpLH) / 2',
    params: [
      {
        symbol: 'T_stop',
        nameEn: 'Stop Time',
        nameTr: 'Bitiş Süresi',
        descEn: 'Total simulation window length (ns). Increase to observe multiple clock cycles or slow analog settling.',
        descTr: 'Toplam simülasyon penceresi (ns). Çoklu saat çevrimi veya yavaş analog oturma için artırılır.',
      },
      {
        symbol: 'T_start',
        nameEn: 'Start Save Time',
        nameTr: 'Kayıt Başlangıcı',
        descEn: 'Solves from t = 0 but starts plotting at T_start — great for skipping initial startup transients.',
        descTr: 't = 0’dan çözer ancak grafiği T_start’tan itibaren çizer; ilk başlangıç geçicisini atlamak için idealdir.',
      },
      {
        symbol: 'Step Δt',
        nameEn: 'Max Time Step',
        nameTr: 'Adım Boyutu (Δt)',
        descEn: 'Maximum time resolution (ps). Smaller Δt captures sharp edges and Miller overshoot accurately.',
        descTr: 'Maksimum zaman çözünürlüğü (ps). Küçük Δt keskin kenarları ve Miller aşımını net yakalar.',
      },
      {
        symbol: 'C_load',
        nameEn: 'Output Load Cap',
        nameTr: 'Çıkış Yük Kapasitesi',
        descEn: 'External capacitive load (fF) modeling the next logic gate or bondpad fan-out.',
        descTr: 'Sonraki kapı veya pad yükünü modelleyen harici çıkış kapasitesi (fF).',
      },
      {
        symbol: 'Trap / Gear',
        nameEn: 'Integration Method',
        nameTr: 'Entegrasyon Yöntemi',
        descEn: 'Trapezoidal (2nd-order) preserves fast ringing accurately; Gear/Backward Euler damps stiff numerical noise.',
        descTr: 'Trapezoidal (2. derece) hızlı çınlamayı korur; Gear/Backward Euler sert (stiff) devreleri kararlı çözer.',
      },
    ],
    tipEn: 'Rule of thumb: Keep Step Δt ≤ Edge TR / 5 so fast switching transitions and Miller glitches are never under-sampled.',
    tipTr: 'Pratik kural: Keskin kenarların ve Miller sıçramalarının kaçmaması için Adım Δt ≤ Kenar TR / 5 tutun.',
  },
  {
    id: 'sources',
    shortLabel: 'Sources',
    accent: 'text-emerald-300 border-emerald-500/40 bg-emerald-950/40',
    titleEn: 'SPICE Signal Sources (PULSE · SIN · STEP · PWL · DC)',
    titleTr: 'SPICE Sinyal Kaynakları (PULSE · SIN · STEP · PWL · DC)',
    whatEn:
      'Every input pin can be driven by a standard SPICE voltage or current waveform. Click the small slider icon next to any driven pin to customize all standard SPICE parameters.',
    whatTr:
      'Her giriş pini standart bir SPICE voltaj veya akım kaynağıyla sürülebilir. Herhangi bir kaynağın yanındaki ayar ikonuna tıklayarak tüm standart SPICE parametrelerini değiştirebilirsiniz.',
    formula: 'PULSE(V1 V2 TD TR TF PW PER)  |  SIN(VO VA FREQ TD THETA PHI)',
    params: [
      {
        symbol: 'V1 / V2',
        nameEn: 'Low / High Voltage',
        nameTr: 'Alt / Üst Voltaj',
        descEn: 'Initial (V1) and pulsed (V2) voltage levels in Volts (default 0 V to VDD).',
        descTr: 'Başlangıç (V1) ve darbe tepesi (V2) voltaj seviyeleri (varsayılan 0 V – VDD).',
      },
      {
        symbol: 'TD',
        nameEn: 'Initial Delay',
        nameTr: 'Başlangıç Gecikmesi',
        descEn: 'Wait time (ns) before the first rising/falling transition starts.',
        descTr: 'İlk yükselen/düşen kenar başlamadan önceki bekleme süresi (ns).',
      },
      {
        symbol: 'TR / TF',
        nameEn: 'Rise / Fall Time',
        nameTr: 'Yükselme / Düşme Süresi',
        descEn: 'Transition slew durations (ps) for the rising (V1→V2) and falling (V2→V1) edges independently.',
        descTr: 'Yükselen (V1→V2) ve düşen (V2→V1) kenar süreleri (ps) — ayrı ayrı ayarlanabilir.',
      },
      {
        symbol: 'PW & PER',
        nameEn: 'Pulse Width & Period',
        nameTr: 'Darbe Genişliği & Periyot',
        descEn: 'PW is how long the pulse stays at V2 (sets Duty Cycle = PW / PER); PER is the full cycle repeat time.',
        descTr: 'PW sinyalin V2’de kalma süresidir (Doluluk Oranı = PW / PER); PER tam çevrim tekrar süresidir.',
      },
      {
        symbol: 'PWL',
        nameEn: 'Piecewise Linear',
        nameTr: 'Parçalı Doğrusal (PWL)',
        descEn: 'Arbitrary waveform defined as time–voltage pairs, e.g. "0n 0, 0.5n 0, 0.52n 1.8, 1.5n 1.8, 1.52n 0".',
        descTr: 'Zaman–voltaj çiftleriyle serbest dalga şekli, örn. "0n 0, 0.5n 0, 0.52n 1.8, 1.5n 1.8, 1.52n 0".',
      },
      {
        symbol: 'VO/VA/f/φ/θ',
        nameEn: 'Sine Wave Params',
        nameTr: 'Sinüs Parametreleri',
        descEn: 'DC offset VO (V), peak amplitude VA (mV), frequency (MHz), phase φ (°), delay TD (ns), and damping θ (1/µs).',
        descTr: 'DC ofset VO (V), tepe genliği VA (mV), frekans (MHz), faz φ (°), gecikme TD (ns) ve sönüm θ (1/µs).',
      },
    ],
    tipEn: 'In analog Op-Amp transient tests, keep SIN amplitude small (5–20 mV) around V_CM = VDD/2 to inspect linear small-signal gain, or use a large step to measure Slew Rate.',
    tipTr: 'Analog Op-Amp geçici analizinde doğrusal kazanç için küçük sinüs (5–20 mV, V_CM = VDD/2), Slew Rate için büyük basamak kullanın.',
  },
  {
    id: 'dc',
    shortLabel: '.DC',
    accent: 'text-amber-300 border-amber-500/40 bg-amber-950/40',
    titleEn: 'DC Transfer Characteristic Sweep (.DC)',
    titleTr: 'DC Transfer Karakteristiği Taraması (.DC)',
    whatEn:
      'Sweeps one input voltage slowly from V_start to V_stop while solving steady-state DC equilibrium at every step. Reveals the Voltage Transfer Curve (VTC), switching threshold V_M, noise margins, and static crowbar current.',
    whatTr:
      'Seçilen giriş voltajını V_start’tan V_stop’a adım adım tarayarak her noktada kararlı DC dengeyi çözer. Voltaj Transfer Eğrisi (VTC), anahtarlama eşiği V_M, gürültü marjları ve statik akımı gösterir.',
    formula: 'V_out(V_in)  |  V_M: V_out = V_in  |  NM_L = V_IL - V_OL,  NM_H = V_OH - V_IH',
    params: [
      {
        symbol: 'V_start / V_stop',
        nameEn: 'Sweep Bounds (V)',
        nameTr: 'Tarama Aralığı (V)',
        descEn: 'Start and end voltages for the sweep. Narrowing around V_M zooms into ultra-steep Op-Amp/Inverter transitions.',
        descTr: 'Başlangıç ve bitiş voltajları. V_M etrafında daraltmak yüksek kazançlı geçiş bölgesine yakınlaştırır.',
      },
      {
        symbol: 'V_step',
        nameEn: 'Voltage Step (mV)',
        nameTr: 'Voltaj Adımı (mV)',
        descEn: 'Increment between DC points (e.g. 2 mV for sharp gain peaks, 20 mV for full-rail sweeps).',
        descTr: 'DC noktaları arası adım (keskin kazanç tepeleri için 2 mV, tam aralık için 20 mV).',
      },
      {
        symbol: 'V_M',
        nameEn: 'Switching Threshold',
        nameTr: 'Anahtarlama Eşiği',
        descEn: 'Point where V_out = V_in. Ideally VDD/2 for symmetric CMOS noise margins.',
        descTr: 'V_out = V_in noktası. Simetrik gürültü marjı için ideal olarak VDD/2 hedeflenir.',
      },
      {
        symbol: 'NM_L / NM_H',
        nameEn: 'Noise Margins',
        nameTr: 'Gürültü Marjları',
        descEn: 'Maximum input noise voltage tolerated before a logic 0 or 1 is misread.',
        descTr: 'Lojik 0 veya 1’in bozulmadan tolere edebileceği maksimum gürültü genliği.',
      },
    ],
    tipEn: 'If V_M is below VDD/2 on an inverter, the NMOS is stronger than the PMOS — widen PMOS (typically W_p ≈ 2–2.5 × W_n) to re-center V_M.',
    tipTr: 'Bir eviricide V_M < VDD/2 ise NMOS daha güçlüdür; V_M’yi merkeze çekmek için PMOS genişliğini (genelde W_p ≈ 2–2.5 × W_n) artırın.',
  },
  {
    id: 'ac',
    shortLabel: '.AC',
    accent: 'text-fuchsia-300 border-fuchsia-500/40 bg-fuchsia-950/40',
    titleEn: 'Small-Signal Frequency Response (.AC Bode)',
    titleTr: 'Küçük Sinyal Frekans Yanıtı (.AC Bode)',
    whatEn:
      'Linearizes all MOSFETs at their DC operating point and sweeps a small sinusoidal signal across frequency (Hz to GHz) to plot Gain (dB) and Phase (°). Essential for amplifiers, filters, and feedback stability.',
    whatTr:
      'Tüm MOSFET’leri DC çalışma noktasında doğrusallaştırır ve frekans boyunca (Hz–GHz) Kazanç (dB) ve Faz (°) Bode eğrilerini çıkarır. Yükselteç, filtre ve geri besleme kararlılığı için temeldir.',
    formula: 'H(jω) = V_out(jω) / V_in(jω)  |  |H|_dB = 20·log10|H|  |  PM = 180° + ∠H(f_UGBW)',
    params: [
      {
        symbol: 'f_start / f_stop',
        nameEn: 'Frequency Range',
        nameTr: 'Frekans Aralığı',
        descEn: 'Logarithmic sweep limits (e.g. 10 Hz to 10 GHz) covering low-frequency dominant poles up to GHz roll-off.',
        descTr: 'Logaritmik tarama sınırları (örn. 10 Hz – 10 GHz); baskın kutuptan GHz kesimine kadar kapsar.',
      },
      {
        symbol: 'Pts/Dec',
        nameEn: 'Points per Decade',
        nameTr: 'Dekad Başına Nokta',
        descEn: 'Frequency resolution per 10× decade (10–30 pts/dec for smooth Bode curves & sharp resonances).',
        descTr: 'Her 10× frekans aralığındaki örnek sayısı (pürüzsüz Bode ve keskin rezonans için 10–30).',
      },
      {
        symbol: 'A_v0 & f_-3dB',
        nameEn: 'DC Gain & Bandwidth',
        nameTr: 'DC Kazanç & Bant Genişliği',
        descEn: 'Low-frequency voltage gain (dB) and -3 dB dominant-pole cutoff frequency.',
        descTr: 'Düşük frekans voltaj kazancı (dB) ve kazancın 3 dB düştüğü kesim frekansı.',
      },
      {
        symbol: 'UGBW & PM',
        nameEn: 'Unity-Gain BW & Phase Margin',
        nameTr: 'Birim Kazanç & Faz Marjı',
        descEn: 'Frequency where gain hits 0 dB (1 V/V) and remaining phase safety before -180° oscillation.',
        descTr: 'Kazancın 0 dB’ye indiği frekans ve -180° salınım sınırına kalan güvenlik açısı.',
      },
    ],
    tipEn: 'For closed-loop Op-Amp stability without overshoot/ringing, design for Phase Margin ≥ 60° (at least ≥ 45° minimum).',
    tipTr: 'Geri beslemeli Op-Amp’te çınlamasız kararlılık için Faz Marjı ≥ 60° (en az ≥ 45°) hedeflenir.',
  },
  {
    id: 'sparam',
    shortLabel: 'S-Param',
    accent: 'text-cyan-300 border-cyan-500/40 bg-cyan-950/40',
    titleEn: '2-Port RF S-Parameters & Smith Chart (.SP)',
    titleTr: '2-Port RF S-Parametreleri & Smith Diyagramı (.SP)',
    whatEn:
      'At high frequencies (MHz–100 GHz), open/short measurements fail, so RF engineers measure traveling power waves relative to a reference impedance Z_0 (usually 50 Ω). S-parameters show how much power is reflected vs. transmitted.',
    whatTr:
      'Yüksek frekanslarda (MHz–100 GHz) açık/kısa devre ölçümleri bozulduğu için RF mühendisleri Z_0 (genellikle 50 Ω) referansına göre yansıyan ve iletilen güç dalgalarını ölçer.',
    formula: 'S_11 = b_1/a_1 (Return Loss)  |  S_21 = b_2/a_1 (Forward Gain)  |  Γ = (Z - Z_0)/(Z + Z_0)',
    params: [
      {
        symbol: 'S11 / S22',
        nameEn: 'Input / Output Reflection',
        nameTr: 'Giriş / Çıkış Yansıması',
        descEn: 'How well each port matches Z_0. Lower dB is better: S11 < -10 dB means >90% power enters the circuit.',
        descTr: 'Portların Z_0’a empedans uyumu. Daha düşük dB iyidir: S11 < -10 dB güce >%90 aktarım demektir.',
      },
      {
        symbol: 'S21 / S12',
        nameEn: 'Forward Gain / Reverse Isolation',
        nameTr: 'İleri Kazanç / Ters İzolasyon',
        descEn: 'S21 (dB) is forward power gain from Port 1→2; S12 (dB) is unwanted leakage back from Output→Input.',
        descTr: 'S21 (dB) Port 1→2 güç kazancıdır; S12 (dB) çıkıştan girişe istenmeyen geri sızıntıdır.',
      },
      {
        symbol: 'Z0 (Ω)',
        nameEn: 'Reference Impedance',
        nameTr: 'Referans Empedans',
        descEn: 'System transmission-line impedance (50 Ω standard RF, 75 Ω video/CATV, 100 Ω differential).',
        descTr: 'İletim hattı referans empedansı (RF standart 50 Ω, video 75 Ω, diferansiyel 100 Ω).',
      },
      {
        symbol: 'Smith Chart',
        nameEn: 'Complex Reflection Plane',
        nameTr: 'Smith Diyagramı',
        descEn: 'Center = exact Z_0 match (S11 = 0). Upper half = inductive (+jX); lower half = capacitive (-jX).',
        descTr: 'Merkez = tam Z_0 uyumu (S11 = 0). Üst yarı = endüktif (+jX); alt yarı = kapasitif (-jX).',
      },
      {
        symbol: 'K, μ, f_T, f_max',
        nameEn: 'Stability & Speed FOMs',
        nameTr: 'Kararlılık & Hız Metrikleri',
        descEn: 'Rollett K > 1 & |Δ| < 1 (or μ > 1) guarantees unconditional stability; f_T/f_max mark max transistor RF speed.',
        descTr: 'Rollett K > 1 ve |Δ| < 1 (veya μ > 1) koşulsuz kararlılığı; f_T/f_max maksimum RF hızını gösterir.',
      },
    ],
    tipEn: 'A pure CMOS MOSFET gate looks capacitive (bottom half of Smith Chart) with S11 ≈ 0 dB at low GHz until an inductive matching network pulls it toward the 50 Ω center!',
    tipTr: 'Saf bir CMOS MOSFET kapısı kapasitif görünür (Smith alt yarısı, S11 ≈ 0 dB); girişe endüktif uyum ağı eklendikçe 50 Ω merkeze yaklaşır.',
  },
  {
    id: 'zparam',
    shortLabel: 'Z-Param',
    accent: 'text-indigo-300 border-indigo-500/40 bg-indigo-950/40',
    titleEn: '2-Port Open-Circuit Impedance Matrix Z(jω)',
    titleTr: '2-Port Açık-Devre Empedans Matrisi Z(jω)',
    whatEn:
      'Computes the complex 2×2 impedance matrix Z = R + jX directly linking port voltages to port currents (V = Z·I). Ideal for checking input/output impedance (Z11, Z22) and transimpedance (Z21) across frequency.',
    whatTr:
      'Port voltajlarını akımlara bağlayan karmaşık 2×2 empedans matrisini (V = Z·I) hesaplar. Frekans boyunca giriş/çıkış empedansı (Z11, Z22) ve transimpedansı (Z21) görmek için idealdir.',
    formula: 'V_1 = Z_11·I_1 + Z_12·I_2  |  V_2 = Z_21·I_1 + Z_22·I_2  |  Z = Z_0(I+S)(I-S)^-1',
    params: [
      {
        symbol: 'Z11 / Z22',
        nameEn: 'Input / Output Impedance',
        nameTr: 'Giriş / Çıkış Empedansı',
        descEn: 'Driving-point complex impedance (Re = resistance Ω, Im = reactance Ω) seen looking into Port 1 or Port 2.',
        descTr: 'Port 1 veya Port 2’den bakıldığında görülen karmaşık empedans (Re = direnç, Im = reaktans).',
      },
      {
        symbol: 'Z21 / Z12',
        nameEn: 'Forward / Reverse Transfer Z',
        nameTr: 'İleri / Ters Transfer Empedansı',
        descEn: 'Open-circuit transimpedance (V_out / I_in) and reverse coupling impedance.',
        descTr: 'Açık devre transimpedans (V_çıkış / I_giriş) ve ters kuplaj empedansı.',
      },
      {
        symbol: 'f_start / f_stop',
        nameEn: 'Sweep Frequency Band',
        nameTr: 'Frekans Tarama Bandı',
        descEn: 'Logarithmic frequency span (e.g. 1 MHz – 100 GHz) to see capacitive 1/(ωC) impedance drop.',
        descTr: 'Kapasitif 1/(ωC) empedans düşüşünü görmek için logaritmik frekans aralığı.',
      },
    ],
    tipEn: 'Notice how |Z11| drops at -20 dB/decade on a MOSFET gate because Z_in ≈ 1 / (jω·C_gg)!',
    tipTr: 'MOSFET kapısında Z_giriş ≈ 1 / (jω·C_gg) olduğu için |Z11|’in her dekadda -20 dB düştüğünü gözlemleyin.',
  },
  {
    id: 'noise',
    shortLabel: '.NOISE',
    accent: 'text-teal-300 border-teal-500/40 bg-teal-950/40',
    titleEn: 'Electronic Noise & IEEE Noise Figure (.NOISE)',
    titleTr: 'Elektronik Gürültü & IEEE Gürültü Figürü (.NOISE)',
    whatEn:
      'Computes the tiny random thermal (4kTR) and oxide-trap 1/f flicker fluctuations generated by every MOSFET and resistor, referred to both output and input. Determines the smallest signal your amplifier/sensor can detect.',
    whatTr:
      'Her MOSFET ve direncin ürettiği rastgele termal (4kTR) ve oksit-tuzak 1/f flicker gürültülerini hem çıkışa hem girişe indirgeyerek hesaplar. Yükseltecin algılayabileceği en küçük sinyali belirler.',
    formula: 'S_i,th = 4kTγg_m  |  S_i,1/f = K_F·g_m²/(C_ox·W·L·f)  |  NF = 10·log10(1 + S_ckt/S_Rs)',
    params: [
      {
        symbol: 'v_n,in (nV/√Hz)',
        nameEn: 'Input-Referred Noise PSD',
        nameTr: 'Girişe İndirgenmiş Gürültü',
        descEn: 'Equivalent noise voltage at the input — lets you compare circuits directly against your sensor signal (µV).',
        descTr: 'Girişteki eşdeğer gürültü voltajı — devreyi doğrudan sensör sinyal seviyenizle kıyaslamanızı sağlar.',
      },
      {
        symbol: '1/f Corner (f_c)',
        nameEn: 'Flicker Corner Frequency',
        nameTr: '1/f Köşe Frekansı',
        descEn: 'Frequency where low-frequency 1/f flicker noise equals the flat white thermal noise floor.',
        descTr: 'Düşük frekanslı 1/f gürültüsünün düz termal gürültü tabanına eşitlendiği frekans.',
      },
      {
        symbol: 'NF (dB)',
        nameEn: 'IEEE Noise Figure',
        nameTr: 'IEEE Gürültü Figürü',
        descEn: 'SNR degradation added by the circuit compared to an ideal noiseless block driven by R_s at 290 K (0 dB = ideal).',
        descTr: 'Devrenin 290 K’deki R_s kaynağına kıyasla SNR’yi kaç dB düşürdüğü (0 dB = ideal gürültüsüz).',
      },
      {
        symbol: 'RMS (µVrms)',
        nameEn: 'Integrated Total Noise',
        nameTr: 'Toplam Entegre RMS Gürültü',
        descEn: 'Square-root of noise PSD integrated across the swept bandwidth — actual RMS noise seen on a scope.',
        descTr: 'Tarama bandı boyunca gürültü spektrumunun integrali — osiloskopta görülen gerçek RMS gürültü.',
      },
      {
        symbol: 'R_s & Temp',
        nameEn: 'Source Resistance & Temp',
        nameTr: 'Kaynak Direnci & Sıcaklık',
        descEn: 'Driving source impedance R_s (Ω) sets the thermal reference floor √(4kTR_s); higher T (°C) raises thermal noise.',
        descTr: 'Kaynak direnci R_s (Ω) termal referans tabanını √(4kTR_s) belirler; sıcaklık T (°C) arttıkça termal gürültü artar.',
      },
    ],
    tipEn: 'To lower 1/f flicker noise, increase MOSFET gate area (W × L) or use PMOS input pairs. To lower white thermal noise, increase input-stage g_m (more bias current).',
    tipTr: '1/f gürültüsünü azaltmak için MOSFET kapı alanını (W × L) büyütün veya PMOS giriş çifti kullanın; termal gürültüyü düşürmek için g_m’yi artırın.',
  },
  {
    id: 'pvt',
    shortLabel: 'PVT',
    accent: 'text-rose-300 border-rose-500/40 bg-rose-950/40',
    titleEn: '5-Corner Process, Voltage & Temperature (PVT)',
    titleTr: '5-Köşe Süreç, Voltaj ve Sıcaklık Analizi (PVT)',
    whatEn:
      'Tests your circuit across manufacturing extremes — Fast/Slow silicon wafers, ±VDD supply droop, and cold/hot die temperature (-40°C to +125°C) — to verify sign-off robustness before tape-out.',
    whatTr:
      'Devrenizi üretim uç koşullarında — Hızlı/Yavaş silisyum köşeleri, ±VDD besleme sapması ve -40°C/+125°C sıcaklık — test ederek üretim öncesi dayanıklılığı doğrular.',
    formula: 'Corners: TT (Typical), FF (Fast-Fast), SS (Slow-Slow), SF, FS',
    params: [
      {
        symbol: 'FF / SS',
        nameEn: 'Fast / Slow Silicon',
        nameTr: 'Hızlı / Yavaş Köşeler',
        descEn: 'FF = lowest V_th, highest speed & leakage power; SS = highest V_th, worst-case slow delay.',
        descTr: 'FF = en düşük V_th, maksimum hız ve kaçak güç; SS = en yüksek V_th, en kötü durum gecikmesi.',
      },
      {
        symbol: 'FS / SF',
        nameEn: 'Skewed Corners',
        nameTr: 'Çapraz (Skew) Köşeler',
        descEn: 'Fast NMOS + Slow PMOS (FS) or vice versa (SF) — stresses switching threshold V_M symmetry.',
        descTr: 'Hızlı NMOS + Yavaş PMOS (FS) veya tersi (SF) — anahtarlama eşiği V_M simetrisini zorlar.',
      },
      {
        symbol: 'Temp & ±VDD',
        nameEn: 'Environment Margin',
        nameTr: 'Sıcaklık & Besleme Toleransı',
        descEn: 'Hot temperature lowers carrier mobility; -10% VDD severely slows down SS delay.',
        descTr: 'Yüksek sıcaklık taşıyıcı mobilitesini düşürür; -%10 VDD özellikle SS köşesinde gecikmeyi artırır.',
      },
    ],
    tipEn: 'Always check SS at low VDD & hot temperature for timing closure, and FF at high VDD for peak power/overshoot.',
    tipTr: 'Zamanlama kapanışı için SS (düşük VDD, yüksek sıcaklık), maksimum güç/aşım için FF (yüksek VDD) köşesini kontrol edin.',
  },
  {
    id: 'mc',
    shortLabel: '.MC',
    accent: 'text-violet-300 border-violet-500/40 bg-violet-950/40',
    titleEn: 'Monte Carlo Pelgrom Mismatch Analysis (.MC)',
    titleTr: 'Monte Carlo Pelgrom Uyumsuzluk Analizi (.MC)',
    whatEn:
      'Runs N randomized statistical trials injecting physical Pelgrom threshold-voltage (σ_Vth) and geometry mismatch into every individual MOSFET to predict random offset voltage, V_M spread, and manufacturing yield.',
    whatTr:
      'Her transistöre fiziksel Pelgrom eşik voltajı (σ_Vth) ve boyut sapması ekleyerek N adet rastgele deneme yapar; rastgele ofset voltajını, V_M dağılımını ve üretim verimini (yield) öngörür.',
    formula: 'σ(ΔV_th) = A_VT / √(W · L)   [Pelgrom’s Law]',
    params: [
      {
        symbol: 'N (Samples)',
        nameEn: 'Monte Carlo Trials',
        nameTr: 'Örnek Sayısı (N)',
        descEn: 'Number of randomized circuit copies simulated (100–500 gives tighter σ confidence intervals).',
        descTr: 'Simüle edilen rastgele devre kopyası sayısı (100–500 daha keskin σ tahmini verir).',
      },
      {
        symbol: 'μ & σ',
        nameEn: 'Mean & Std Deviation',
        nameTr: 'Ortalama & Standart Sapma',
        descEn: 'Center value (μ) and 1σ random spread across wafers. 3σ covers 99.7% of manufactured chips.',
        descTr: 'Merkez değer (μ) ve 1σ rastgele yayılım. 3σ üretilen çiplerin %99.7’sini kapsar.',
      },
    ],
    tipEn: 'By Pelgrom’s Law, doubling both W and L (4× area) cuts random offset σ_Vth cleanly in half!',
    tipTr: 'Pelgrom yasasına göre hem W hem L’yi 2 katına çıkarmak (4× alan) rastgele ofset σ_Vth’yi tam yarıya indirir!',
  },
  {
    id: 'op',
    shortLabel: '.OP',
    accent: 'text-emerald-300 border-emerald-500/40 bg-emerald-950/40',
    titleEn: 'DC Operating Point & MOSFET Regions (.OP)',
    titleTr: 'DC Çalışma Noktası & MOSFET Bölgeleri (.OP)',
    whatEn:
      'Finds the exact static DC voltage at every node and prints each MOSFET’s operating region (CUTOFF, LINEAR/TRIODE, SATURATION, SUBTHRESHOLD), drain current I_D, V_gs, V_ds, V_th, g_m, and r_o.',
    whatTr:
      'Tüm düğümlerin kararlı DC voltajlarını bulur ve her MOSFET’in çalışma bölgesini (KESİM, LİNEER, DOYUM, EŞİK-ALTI), akımını I_D, V_gs, V_ds, V_th, g_m ve r_o değerlerini listeler.',
    formula: 'Saturation: V_gs > V_th  &  V_ds ≥ V_ov = V_gs - V_th',
    params: [
      {
        symbol: 'SAT / LIN / OFF',
        nameEn: 'MOSFET Region',
        nameTr: 'MOSFET Bölgesi',
        descEn: 'Analog amplifiers need SATURATION (active current source); switches operate between CUTOFF and LINEAR.',
        descTr: 'Analog yükselteçler DOYUM (SAT) ister; dijital anahtarlar KESİM (OFF) ve LİNEER (LIN) arasında çalışır.',
      },
      {
        symbol: 'g_m & r_o',
        nameEn: 'Transconductance & Output R',
        nameTr: 'Geçiş İletkenliği & Çıkış Direnci',
        descEn: 'Small-signal voltage gain of a single transistor is bounded by its intrinsic gain g_m · r_o.',
        descTr: 'Tek bir transistörün küçük sinyal kazanç sınırı içsel kazanç g_m · r_o ile belirlenir.',
      },
    ],
    tipEn: 'Toggle "OP" in the top bar to project live DC node voltages and SAT/LIN/OFF badges directly onto your 2D silicon layout!',
    tipTr: 'Üst çubuktaki "OP" butonunu açarak canlı DC düğüm voltajlarını ve SAT/LIN/OFF etiketlerini doğrudan 2B serimin üstünde görebilirsiniz!',
  },
  {
    id: 'gmid',
    shortLabel: 'gm/Id',
    accent: 'text-emerald-300 border-emerald-500/40 bg-emerald-950/40',
    titleEn: 'gm/Id Analog Sizing Methodology Lab',
    titleTr: 'gm/Id Analog Boyutlandırma Laboratuvarı',
    whatEn:
      'Standalone PDK characterization lab plotting transconductance efficiency (g_m/I_D) against intrinsic gain (g_m·r_o), transit frequency (f_T), and current density (I_D/W) — the modern industry standard replacing hand square-law equations.',
    whatTr:
      'Transistörün akım verimliliğini (g_m/I_D) içsel kazanç (g_m·r_o), geçiş frekansı (f_T) ve akım yoğunluğu (I_D/W) ile çizen bağımsız PDK karakterizasyon laboratuvarıdır; modern analog tasarımın temel yöntemidir.',
    formula: 'g_m / I_D  [V⁻¹]  →  W = I_D / (I_D / W)  |  A_v = (g_m/I_D) · I_D · r_o',
    params: [
      {
        symbol: 'g_m / I_D',
        nameEn: 'Inversion Efficiency (V⁻¹)',
        nameTr: 'Evirme Verimliliği (V⁻¹)',
        descEn: 'High (~18–25 V⁻¹) = Weak Inversion (max power efficiency & gain); Low (~6–10 V⁻¹) = Strong Inversion (max speed f_T).',
        descTr: 'Yüksek (~18–25 V⁻¹) = Zayıf Evirme (maksimum güç verimi/kazanç); Düşük (~6–10 V⁻¹) = Güçlü Evirme (maksimum hız f_T).',
      },
      {
        symbol: 'g_m · r_o & f_T',
        nameEn: 'Gain vs. Speed Trade-Off',
        nameTr: 'Kazanç – Hız Ödünleşimi',
        descEn: 'Longer channel L boosts intrinsic gain g_m·r_o but reduces transit speed f_T.',
        descTr: 'Uzun kanal L içsel kazancı (g_m·r_o) artırır ancak geçiş frekansı f_T’yi düşürür.',
      },
    ],
    tipEn: 'Sweet spot for most CMOS Op-Amp input pairs: Moderate Inversion around g_m/I_D ≈ 12–16 V⁻¹ balances high gain, low noise, and solid bandwidth.',
    tipTr: 'Çoğu CMOS Op-Amp giriş çifti için ideal nokta g_m/I_D ≈ 12–16 V⁻¹ (Orta Evirme) bölgesidir: kazanç, gürültü ve hız dengesini sağlar.',
  },
];

export interface SpiceSimGuideModalProps {
  lang: Language;
  initialMode: SpiceAnalysisMode;
  onSelectMode?: (mode: SpiceAnalysisMode) => void;
  onClose: () => void;
}

export const SpiceSimGuideModal: React.FC<SpiceSimGuideModalProps> = ({
  lang,
  initialMode,
  onSelectMode,
  onClose,
}) => {
  const [activeId, setActiveId] = useState<GuideSectionId>(initialMode);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const entry = GUIDE_ENTRIES.find((g) => g.id === activeId) ?? GUIDE_ENTRIES[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="SPICE Simulator Guide"
      data-testid="spice-guide-modal"
      className="fixed inset-0 z-[120] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[86vh] flex flex-col rounded-2xl bg-slate-950 border border-slate-700/90 shadow-2xl overflow-hidden text-slate-200">
        {/* Compact Calm Header */}
        <div className="px-4 py-3 bg-slate-900/95 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-sky-500/15 border border-sky-400/35 flex items-center justify-center text-sky-300 shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-xs sm:text-sm font-extrabold text-white truncate">
                {lang === 'en'
                  ? 'SPICE & RF Simulation Pocket Guide'
                  : 'SPICE & RF Simülasyon Cep Rehberi'}
              </h3>
              <p className="text-[10px] text-slate-400 truncate">
                {lang === 'en'
                  ? 'What each analysis measures & what every parameter means'
                  : 'Her simülasyonun ne ölçtüğü ve tüm parametrelerin anlamı'}
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="spice-guide-close"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer"
            aria-label={lang === 'en' ? 'Close Guide' : 'Rehberi Kapat'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Pill Switcher */}
        <div className="px-3 py-2 bg-slate-900/60 border-b border-slate-800 flex flex-wrap gap-1 shrink-0">
          {GUIDE_ENTRIES.map((item) => {
            const isActive = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`spice-guide-tab-${item.id}`}
                onClick={() => setActiveId(item.id)}
                className={`px-2 py-1 rounded-md font-mono text-[10.5px] font-bold border transition cursor-pointer ${
                  isActive
                    ? `${item.accent} ring-1 ring-current/40 shadow-sm`
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white hover:border-slate-600'
                }`}
              >
                {item.id === 'sources'
                  ? lang === 'en'
                    ? 'Sources'
                    : 'Kaynaklar'
                  : item.shortLabel}
              </button>
            );
          })}
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
          {/* Title & Intuition */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-extrabold text-white">
                {lang === 'en' ? entry.titleEn : entry.titleTr}
              </h4>
              {entry.id !== 'sources' && entry.id !== initialMode && onSelectMode && (
                <button
                  type="button"
                  onClick={() => {
                    onSelectMode(entry.id as SpiceAnalysisMode);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-600/25 hover:bg-sky-600/40 border border-sky-400/50 text-sky-200 text-[10px] font-bold shrink-0 cursor-pointer"
                >
                  <span>{lang === 'en' ? 'Open Tab' : 'Sekmeye Geç'}</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {lang === 'en' ? entry.whatEn : entry.whatTr}
            </p>
            <div className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 font-mono text-[10.5px] text-cyan-300 overflow-x-auto">
              {entry.formula}
            </div>
          </div>

          {/* Parameter & Metric Dictionary */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <HelpCircle className="w-3.5 h-3.5 text-sky-400" />
              <span>
                {lang === 'en'
                  ? 'Key Parameters & Readouts'
                  : 'Temel Parametreler ve Ölçümler'}
              </span>
            </div>
            <div className="divide-y divide-slate-800/90 rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden">
              {entry.params.map((p) => (
                <div key={p.symbol} className="p-2.5 flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-3">
                  <div className="sm:w-36 shrink-0">
                    <span className="inline-block px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 font-mono font-bold text-[10.5px] text-amber-300">
                      {p.symbol}
                    </span>
                    <div className="text-[10px] font-semibold text-slate-400 mt-0.5">
                      {lang === 'en' ? p.nameEn : p.nameTr}
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-snug flex-1">
                    {lang === 'en' ? p.descEn : p.descTr}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Practical Engineer's Tip */}
          <div className="p-3 rounded-xl bg-amber-950/35 border border-amber-500/35 flex items-start gap-2.5">
            <Lightbulb className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <div className="text-[11px] text-amber-100/95 leading-relaxed">
              <strong className="text-amber-300 mr-1">
                {lang === 'en' ? 'Design Tip:' : 'Mühendis İpucu:'}
              </strong>
              {lang === 'en' ? entry.tipEn : entry.tipTr}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
