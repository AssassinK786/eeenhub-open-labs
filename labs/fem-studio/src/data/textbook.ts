import { FemTextbookChapter } from '../types/fem';

export const FEM_TEXTBOOK_CHAPTERS: FemTextbookChapter[] = [
  {
    id: 'ch1-weak-form',
    number: 1,
    titleEn: 'From PDEs to the Weak Form & Galerkin FEM',
    titleTr: 'Kısmi Diferansiyel Denklemlerden Zayıf Forma ve Galerkin FEM',
    subtitleEn: 'Why engineers discretize space into finite elements',
    subtitleTr: 'Mühendisler uzayı neden sonlu elemanlara böler?',
    readTimeMin: 6,
    presetId: 'coaxial-cable',
    diagramKey: 'weak_form',
    equations: [
      {
        latex: '-∇·(κ ∇u) = f   in Ω',
        labelEn: 'Strong-form elliptic conservation law',
        labelTr: 'Güçlü form eliptik korunum denklemi',
      },
      {
        latex: '∫_Ω κ ∇w · ∇u dA = ∫_Ω w f dA + ∫_Γ w (κ ∂u/∂n) ds',
        labelEn: 'Weak (variational) form via integration by parts',
        labelTr: 'Kısmi integrasyonla zayıf (varyasyonel) form',
      },
      {
        latex: 'K u = b,    K_ij = ∫_Ω κ ∇N_i · ∇N_j dA',
        labelEn: 'Symmetric positive-definite global stiffness system',
        labelTr: 'Simetrik pozitif tanımlı global rijitlik sistemi',
      },
    ],
    sections: [
      {
        headingEn: '1.1 Why Exact Formulas Break Down in Real Geometry',
        headingTr: '1.1 Gerçek Geometrilerde Analitik Formüller Neden Yetmez?',
        bodyEn: [
          'Analytical textbooks solve Maxwell, Fourier, and Navier equations on idealized infinite planes, spheres, and cylinders. Real engineering parts—microstrip traces with fringing corners, finned CPU heatsinks, gapped transformer cores, and perforated aircraft brackets—have irregular boundaries and abrupt material jumps.',
          'The Finite Element Method (FEM) solves this universally: split any domain Ω into simple triangles, approximate the unknown field u(x,y) by piecewise polynomial basis functions N_i(x,y), and enforce energy conservation in integral ("weak") form.',
        ],
        bodyTr: [
          'Ders kitaplarındaki analitik çözümler sonsuz düzlemler, küreler ve silindirler gibi ideal geometriler için geçerlidir. Gerçek mühendislik parçalarında—saçaklanmalı mikroşerit hatlarda, kanatlı soğutucularda, hava boşluklu trafolarda ve delikli braketlerde—düzensiz sınırlar ve keskin malzeme geçişleri bulunur.',
          'Sonlu Elemanlar Yöntemi (FEM) bu sorunu evrensel olarak çözer: herhangi bir Ω bölgesini üçgenlere böl, bilinmeyen u(x,y) alanını parçalı polinom taban fonksiyonlarıyla (N_i) ifade et ve enerji korunumunu integral ("zayıf") formda sağla.',
        ],
      },
      {
        headingEn: '1.2 Essential vs. Natural Boundary Conditions',
        headingTr: '1.2 Esas (Dirichlet) ve Doğal (Neumann) Sınır Koşulları',
        bodyEn: [
          'Integration by parts lowers the derivative order from 2 to 1 and reveals a boundary flux integral ∫ w (κ ∂u/∂n) ds. Fixed values (Dirichlet: fixed voltage V, fixed temperature T, or clamped wall u = 0) are enforced explicitly on nodes; zero-flux (insulated / free traction) walls drop out naturally with zero code!',
        ],
        bodyTr: [
          'Kısmi integrasyon türev mertebesini 2’den 1’e indirir ve sınır akı integralini ∫ w (κ ∂u/∂n) ds ortaya çıkarır. Sabit değerler (Dirichlet: sabit V, sabit T, ankastre u = 0) düğümlere doğrudan atanır; sıfır akılı (yalıtımlı / serbest) sınırlar ise hiçbir ek terim gerekmeden "doğal" olarak sağlanır!',
        ],
      },
    ],
    experimentStepsEn: [
      'Launch the Coaxial Cable preset and inspect the Mesh Wireframe overlay.',
      'Compare the FEM Capacitance C′ against the exact analytical formula 2πε/ln(b/a) = 186.54 pF/m.',
      'Open h-Convergence in the top bar to watch the error shrink monotonically as DOFs grow.',
    ],
    experimentStepsTr: [
      'Koaksiyel Kablo deneyini başlatın ve Ağ (Mesh) katmanını açın.',
      'FEM kapasitansı C′ değerini tam analitik 2πε/ln(b/a) = 186.54 pF/m sonucuyla karşılaştırın.',
      'Üst çubuktan h-Yakınsama penceresini açıp serbestlik derecesi (DOF) arttıkça hatanın nasıl azaldığını izleyin.',
    ],
    quiz: {
      questionEn: 'What does integration by parts accomplish when deriving the FEM weak form?',
      questionTr: 'FEM zayıf formunu türetirken kısmi integrasyon ne sağlar?',
      optionsEn: [
        'It doubles the number of derivatives required on basis functions.',
        'It lowers derivative order to 1st derivatives, produces a symmetric stiffness matrix, and exposes natural flux boundary terms.',
        'It eliminates the need for a mesh.',
      ],
      optionsTr: [
        'Taban fonksiyonlarından istenen türev mertebesini iki katına çıkarır.',
        'Türev mertebesini 1’e indirir, simetrik rijitlik matrisi üretir ve doğal akı sınır terimlerini ortaya çıkarır.',
        'Ağ (mesh) oluşturma gereksinimini ortadan kaldırır.',
      ],
      correctIdx: 1,
      explanationEn:
        'Lowering the second derivative to symmetric first-derivative products ∇w·∇u lets continuous piecewise-linear (P1) and quadratic (P2) triangles assemble a symmetric positive-definite matrix K.',
      explanationTr:
        'İkinci türevin simetrik birinci türev çarpımına (∇w·∇u) inmesi, sürekli P1 ve P2 üçgen elemanlarla simetrik pozitif tanımlı K matrisi kurmayı sağlar.',
    },
  },
  {
    id: 'ch2-delaunay',
    number: 2,
    titleEn: 'Delaunay Triangulation, P1 vs. P2 & Adaptive Mesh',
    titleTr: 'Delaunay Üçgenleme, P1/P2 Elemanlar ve Adaptif Ağ',
    subtitleEn: 'Mesh quality, circumcircle property & Zienkiewicz–Zhu refinement',
    subtitleTr: 'Ağ kalitesi, çevrel çember kuralı ve Zienkiewicz–Zhu sıklaştırması',
    readTimeMin: 6,
    presetId: 'kirsch-plate-hole',
    diagramKey: 'delaunay',
    equations: [
      {
        latex: 'q_T = 4√3 · A / (a² + b² + c²) ∈ (0, 1]',
        labelEn: 'Normalized equilateral triangle quality metric',
        labelTr: 'Normalize eşkenar üçgen kalite ölçütü',
      },
      {
        latex: 'η_e = √A_e · ‖g_e − g*_e‖',
        labelEn: 'Zienkiewicz–Zhu (Z²) gradient recovery error estimator',
        labelTr: 'Zienkiewicz–Zhu (Z²) gradyan farkı hata kestiricisi',
      },
    ],
    sections: [
      {
        headingEn: '2.1 Why Thin Sliver Triangles Ruin FEM Accuracy',
        headingTr: '2.1 Çok Dar (Sliver) Üçgenler FEM Doğruluğunu Neden Bozar?',
        bodyEn: [
          'The interpolation error of finite elements depends inversely on sin(θ_max) and the condition number of K blows up if triangles become needle-thin. Bowyer–Watson Delaunay triangulation maximizes the minimum interior angle across all triangulations of a point set, naturally avoiding skinny slivers.',
          'FEM Studio also runs constrained boundary-edge recovery and interface-pinned Laplacian smoothing so circles, holes, and material interfaces conform with zero staircasing.',
        ],
        bodyTr: [
          'Sonlu eleman interpolasyon hatası üçgen açılarına bağlıdır; iğne gibi ince üçgenler rijitlik matrisinin koşul sayısını patlatır. Bowyer–Watson Delaunay üçgenlemesi tüm olası ağlar arasında en küçük iç açıyı maksimize ederek kötü şekilli üçgenleri engeller.',
          'FEM Studio ayrıca sınır kenarı kurtarma ve arayüz sabitlemeli Laplacian yumuşatma uygular; böylece dairesel delikler ve malzeme sınırları merdiven etkisi olmadan pürüzsüz modellenir.',
        ],
      },
      {
        headingEn: '2.2 P1 Linear vs. P2 Quadratic Elements & Adaptive Refinement',
        headingTr: '2.2 P1 Doğrusal vs. P2 Kuadratik Elemanlar ve Adaptif Sıklaştırma',
        bodyEn: [
          'P1 triangles (3 corner nodes) have constant gradient inside each triangle—fast and accurate for electrostatics and thermal conduction. P2 triangles (6 nodes: 3 corners + 3 edge midpoints) represent quadratic fields and linear strain inside every triangle, completely eliminating shear locking in bending beams!',
          'Rather than refining uniformly everywhere, Adaptive Z² Refinement measures the jump between raw element gradients and smooth nodal averages, automatically adding points right around stress concentrations, sharp electrodes, and thermal hotspots.',
        ],
        bodyTr: [
          'P1 üçgenleri (3 köşe düğüm) eleman içinde sabit gradyan üretir; elektrostatik ve ısı iletimi için çok hızlıdır. P2 üçgenleri (6 düğüm: 3 köşe + 3 kenar orta noktası) eleman içinde doğrusal gerinim sunar ve eğilen kirişlerdeki kayma kilitlenmesini tamamen yok eder!',
          'Adaptif Z² Sıklaştırma ise her yeri eşit bölmek yerine yalnızca gradyan sıçramasının yüksek olduğu delik kenarlarına, keskin köşelere ve sıcak noktalara yeni düğümler ekler.',
        ],
      },
    ],
    experimentStepsEn: [
      'Launch the Kirsch Plate with Circular Hole and turn ON the Mesh overlay.',
      'Click "Adaptive Refine" once or twice and observe new triangles clustering automatically around the hole poles where stress peaks.',
      'Toggle Element Order between P1 and P2 and note the sharper accuracy of P2 quadratic triangles.',
    ],
    experimentStepsTr: [
      'Dairesel Delikli Kirsch Plakası deneyini açın ve Ağ (Mesh) görünümünü etkinleştirin.',
      '"Adaptif Sıklaştır" düğmesine 1-2 kez tıklayın ve yeni üçgenlerin gerilmenin tepe yaptığı delik kutuplarında nasıl yoğunlaştığını gözlemleyin.',
      'Eleman derecesini P1 ve P2 arasında değiştirip P2 kuadratik doğruluğundaki farkı inceleyin.',
    ],
    quiz: {
      questionEn: 'Why does the Delaunay triangulation criterion improve FEM conditioning?',
      questionTr: 'Delaunay üçgenleme kriteri FEM matris koşullanmasını neden iyileştirir?',
      optionsEn: [
        'It forces every triangle to have a 90° right angle.',
        'It maximizes the minimum angle across all triangles, preventing skinny slivers with poor Jacobians.',
        'It only works on rectangular grids.',
      ],
      optionsTr: [
        'Her üçgeni 90° dik üçgen olmaya zorlar.',
        'Tüm üçgenlerde en küçük iç açıyı maksimize ederek bozuk Jakobiyenli dar üçgenleri önler.',
        'Yalnızca dikdörtgen ızgaralarda çalışır.',
      ],
      correctIdx: 1,
      explanationEn:
        'Maximizing the minimum angle keeps element aspect ratios close to equilateral (q ≈ 1), preserving low matrix condition numbers and accurate gradient recovery.',
      explanationTr:
        'Minimum açıyı maksimize etmek üçgenleri eşkenara (q ≈ 1) yakın tutar; böylece matris koşul sayısı düşük ve gradyan hassasiyeti yüksek kalır.',
    },
  },
  {
    id: 'ch3-electrostatics',
    number: 3,
    titleEn: 'Electrostatics, Fringing Capacitance & Microstrip Z₀',
    titleTr: 'Elektrostatik, Saçaklanma Kapasitansı ve Mikroşerit Z₀',
    subtitleEn: 'Poisson/Laplace equation, stored energy & quasi-TEM RF lines',
    subtitleTr: 'Poisson/Laplace denklemi, depolanan enerji ve yarı-TEM RF hatları',
    readTimeMin: 6,
    presetId: 'microstrip-50ohm',
    diagramKey: 'electrostatics',
    equations: [
      {
        latex: '-∇·(ε₀ ε_r ∇V) = ρ_v,    E = -∇V',
        labelEn: 'Gauss law in potential form',
        labelTr: 'Potansiyel formda Gauss yasası',
      },
      {
        latex: "W_e = ½ ∫ ε |E|² dA   ⇒   C' = 2 W_e / ΔV²",
        labelEn: 'Energy method for exact capacitance extraction',
        labelTr: 'Tam kapasitans çıkarımı için enerji yöntemi',
      },
      {
        latex: "ε_eff = C' / C₀',    Z₀ = 1 / (c₀ √(C' · C₀'))",
        labelEn: 'Quasi-TEM transmission line impedance',
        labelTr: 'Yarı-TEM iletim hattı karakteristik empedansı',
      },
    ],
    sections: [
      {
        headingEn: '3.1 Energy Method vs. Surface Charge Integration',
        headingTr: '3.1 Enerji Yöntemi vs. Yüzey Yükü İntegrali',
        bodyEn: [
          'Computing capacitance by integrating normal flux D·n around sharp conductor corners is numerically sensitive. Integrating the total stored volume energy W_e = ½ ∫ ε |∇V|² dA over the entire mesh is variationally super-convergent—its error is O(h²), twice as accurate as local field probes!',
        ],
        bodyTr: [
          'Keskin iletken köşeleri etrafında yüzey yükü D·n integre etmek sayısal olarak hassastır. Tüm ağ boyunca toplam depolanan enerjiyi W_e = ½ ∫ ε |∇V|² dA integre etmek ise varyasyonel olarak süper-yakınsaktır; hatası O(h²) mertebesinde çok daha düşüktür!',
        ],
      },
      {
        headingEn: '3.2 Extracting 50 Ω PCB Microstrip Impedance',
        headingTr: '3.2 50 Ω PCB Mikroşerit Empedansı Çıkarımı',
        bodyEn: [
          'Because a microstrip electric field travels partly in FR-4 (εr = 4.4) and partly in Air (εr = 1), its effective permittivity ε_eff sits between 1 and 4.4. Solving the exact same mesh twice—once with FR-4 (C′) and once with all dielectrics replaced by vacuum (C₀′)—instantly gives exact ε_eff = C′/C₀′ and Z₀ = 1 / (c₀ √(C′C₀′)).',
        ],
        bodyTr: [
          'Bir mikroşerit hattında elektrik alanı kısmen FR-4 (εr = 4.4) kısmen hava (εr = 1) içinde ilerler; dolayısıyla etkin dielektrik sabiti ε_eff bu iki değer arasındadır. Aynı ağı iki kez çözerek—bir kez FR-4 ile (C′), bir kez vakumla (C₀′)—tam ε_eff ve Z₀ anında hesaplanır.',
        ],
      },
    ],
    experimentStepsEn: [
      'Launch the 50 Ω PCB Microstrip Line preset and check the extracted Z₀ and ε_eff in the right inspector.',
      'Select the copper signal trace on the canvas and widen or narrow its width W to watch Z₀ decrease (wider trace) or increase (narrower trace) in real time!',
      'Switch to the |E| Electric Field display and Vector Arrows to visualize fringing fields at the trace edges.',
    ],
    experimentStepsTr: [
      '50 Ω PCB Mikroşerit Hattı deneyini başlatın ve sağ paneldeki Z₀ ile ε_eff değerlerini kontrol edin.',
      'Tuvalde bakır sinyal yolunu seçip genişliğini W artırın veya azaltın; Z₀ empedansının canlı olarak nasıl değiştiğini görün!',
      '|E| Elektrik Alanı ve Vektör Okları görünümüne geçerek yol kenarlarındaki saçaklanma alanlarını inceleyin.',
    ],
    quiz: {
      questionEn: 'If you make a PCB microstrip copper trace wider (larger W/h), how does Z₀ change?',
      questionTr: 'Bir PCB mikroşerit bakır yolunu genişletirseniz (W/h artarsa) Z₀ nasıl değişir?',
      optionsEn: [
        'Capacitance C′ increases, so characteristic impedance Z₀ decreases.',
        'Capacitance C′ decreases, so Z₀ increases.',
        'Z₀ stays constant because FR-4 permittivity did not change.',
      ],
      optionsTr: [
        'Kapasitans C′ artar, dolayısıyla karakteristik empedans Z₀ azalır.',
        'Kapasitans C′ azalır, dolayısıyla Z₀ artar.',
        'FR-4 değişmediği için Z₀ sabit kalır.',
      ],
      correctIdx: 0,
      explanationEn:
        'A wider trace forms a larger capacitor against the ground plane (higher C′ and C₀′), lowering Z₀ = 1/(c₀√(C′C₀′)).',
      explanationTr:
        'Daha geniş bakır yol toprak düzlemine karşı daha büyük kapasitans oluşturur; bu da Z₀ = 1/(c₀√(C′C₀′)) değerini düşürür.',
    },
  },
  {
    id: 'ch4-magnetostatics',
    number: 4,
    titleEn: '2D Magnetostatics: Vector Potential, Air Gaps & Shielding',
    titleTr: '2B Manyetostatik: Vektör Potansiyel, Hava Boşluğu ve Zırhlama',
    subtitleEn: 'Magnetic flux lines Az, silicon-steel cores & permanent magnets',
    subtitleTr: 'Manyetik akı çizgileri Az, silisli çelik çekirdekler ve sabit mıknatıslar',
    readTimeMin: 6,
    presetId: 'c-core-inductor',
    diagramKey: 'magnetostatics',
    equations: [
      {
        latex: 'B = ∇×(A_z ẑ) = (∂A_z/∂y, -∂A_z/∂x)',
        labelEn: '2D magnetic vector potential guarantees ∇·B = 0',
        labelTr: '2B vektör potansiyeli ∇·B = 0 koşulunu otomatik sağlar',
      },
      {
        latex: '-∇·((1/μ) ∇A_z) = J_z + (∇×M)_z',
        labelEn: 'Ampère law with coils and permanent magnets',
        labelTr: 'Bobinli ve sabit mıknatıslı Ampère yasası',
      },
      {
        latex: "W_m = ½ ∫ (1/μ) |B|² dA   ⇒   L' = 2 W_m / I²",
        labelEn: 'Stored magnetic energy & inductance per meter',
        labelTr: 'Depolanan manyetik enerji ve birim uzunluk indüktansı',
      },
    ],
    sections: [
      {
        headingEn: '4.1 Why Iso-Contours of A_z ARE Magnetic Flux Lines',
        headingTr: '4.1 A_z Eşyükselti Eğrileri Neden Doğrudan Manyetik Akı Çizgileridir?',
        bodyEn: [
          'Because B = (∂A_z/∂y, −∂A_z/∂x), we always have B · ∇A_z = 0! That means the magnetic flux density vector B is everywhere tangent to curves of constant A_z, and the magnetic flux per unit depth between two contours is simply Φ′ = A_z2 − A_z1.',
        ],
        bodyTr: [
          'B = (∂A_z/∂y, −∂A_z/∂x) olduğundan her noktada B · ∇A_z = 0 sağlanır! Bu nedenle B vektörü sabit A_z eğrilerine daima teğettir ve iki eğri arasındaki birim derinlik akısı doğrudan Φ′ = A_z2 − A_z1 farkına eşittir.',
        ],
      },
      {
        headingEn: '4.2 Where Does an Inductor Actually Store Energy?',
        headingTr: '4.2 Bir İndüktör Enerjisini Gerçekte Nerede Depolar?',
        bodyEn: [
          'Magnetic energy density is w_m = |B|² / (2 μ₀ μ_r). Because B is nearly continuous across the core-to-air-gap interface while μ_r drops from 2000 in silicon steel to 1 in air, the energy density inside the tiny air gap is 2000× higher than inside the iron core! That is why power inductors use precision air gaps to store high energy without saturating.',
        ],
        bodyTr: [
          'Manyetik enerji yoğunluğu w_m = |B|² / (2 μ₀ μ_r) formülündedir. Çekirdekten hava boşluğuna geçerken B yaklaşık sabit kalır fakat μ_r değeri 2000’den 1’e düşer; dolayısıyla küçük hava boşluğundaki enerji yoğunluğu demir çekirdeğin 2000 katıdır! Güç indüktörlerinin doymadan yüksek enerji depolamak için hassas hava boşluğu kullanma nedeni budur.',
        ],
      },
    ],
    experimentStepsEn: [
      'Launch the Gapped C-Core Inductor and enable Contour Lines + Vector Arrows.',
      'Look closely at the 4 mm air gap on the right leg: notice the fringing flux lines bulging slightly outside the gap.',
      'Try switching to the NdFeB Magnet & Mu-Metal Shield preset and drag a Line Cut across the shielded cavity to measure the attenuation factor.',
    ],
    experimentStepsTr: [
      'Hava Boşluklu C-Çekirdek İndüktör deneyini başlatıp Kontur Çizgileri ve Vektör Oklarını açın.',
      'Sağ bacaktaki 4 mm hava boşluğunda manyetik akının hafifçe dışarı saçaklanmasını gözlemleyin.',
      'NdFeB Mıknatıs ve Mu-Metal Zırh deneyine geçip zırhlı boşluk boyunca Kesit Çizgisi (A─B) çekerek sönümleme oranını ölçün.',
    ],
    quiz: {
      questionEn: 'In a gapped high-μr power inductor, where is the majority of the magnetic energy stored?',
      questionTr: 'Hava boşluklu yüksek-μr bir güç indüktöründe manyetik enerjinin büyük kısmı nerede depolanır?',
      optionsEn: [
        'Inside the copper coil windings.',
        'Inside the low-permeability air gap, because w_m = B²/(2μ) scales inversely with μr.',
        'Uniformly distributed across the outer air boundary.',
      ],
      optionsTr: [
        'Bakır bobin sargılarının içinde.',
        'Düşük geçirgenlikli hava boşluğunda; çünkü w_m = B²/(2μ) ifadesi μr ile ters orantılıdır.',
        'Dış hava sınırına düzgün yayılmış halde.',
      ],
      correctIdx: 1,
      explanationEn:
        'With μ_r = 1 in the gap versus μ_r = 2000 in silicon steel at similar B, the air gap stores ~2000× more energy per unit volume.',
      explanationTr:
        'Benzer B değerinde hava boşluğunda μ_r = 1, silisli çelikte μ_r = 2000 olduğundan birim hacimdeki enerji hava boşluğunda ~2000 kat fazladır.',
    },
  },
  {
    id: 'ch5-thermal',
    number: 5,
    titleEn: 'Heat Conduction, Convective Fins & Thermal Resistance',
    titleTr: 'Isı İletimi, Soğutucu Kanatlar ve Termal Direnç',
    subtitleEn: 'Fourier law, Robin boundary condition & IC package cooling',
    subtitleTr: 'Fourier yasası, Robin sınır koşulu ve güç yongası soğutması',
    readTimeMin: 6,
    presetId: 'ic-heatsink-fins',
    diagramKey: 'thermal',
    equations: [
      {
        latex: '-∇·(k ∇T) = Q,    q = -k ∇T',
        labelEn: 'Steady-state Fourier heat conduction',
        labelTr: 'Kararlı hal Fourier ısı iletim denklemi',
      },
      {
        latex: '-k ∂T/∂n = h (T - T_∞)   on Γ_conv',
        labelEn: 'Newton cooling / Robin convective boundary condition',
        labelTr: 'Newton soğuma / Robin konveksiyon sınır koşulu',
      },
      {
        latex: 'R_θ = (T_max - T_∞) / P_in   [°C/W]',
        labelEn: 'Junction-to-ambient thermal resistance',
        labelTr: 'Jonksiyon-ortam termal direnci',
      },
    ],
    sections: [
      {
        headingEn: '5.1 Why Copper Spreaders Pair with Aluminum Fins',
        headingTr: '5.1 Bakır Yayıcılar Neden Alüminyum Kanatlarla Birlikte Kullanılır?',
        bodyEn: [
          'A compact 14 mm silicon die generates intense localized heat flux (25 W over a tiny footprint). Placing a high-conductivity copper spreader (k = 401 W/mK) directly above the die rapidly widens the thermal path before passing heat into lightweight extruded aluminum fins (k = 167 W/mK), which maximize convective surface area.',
        ],
        bodyTr: [
          'Küçük bir 14 mm silisyum yonga dar bir alanda yüksek ısı akısı (25 W) üretir. Doğrudan yonganın üstüne yerleştirilen yüksek iletkenlikli bakır yayıcı (k = 401 W/mK), ısıyı yatayda hızla genişleterek konveksiyon yüzey alanını büyüten hafif alüminyum kanatlara (k = 167 W/mK) aktarır.',
        ],
      },
      {
        headingEn: '5.2 How Robin Convection Enters the Stiffness Matrix',
        headingTr: '5.2 Robin Konveksiyonu Rijitlik Matrisine Nasıl Girer?',
        bodyEn: [
          'Unlike Dirichlet boundaries that clamp temperature to a constant, a convective boundary adds a 1D boundary mass matrix ∫ h N_i N_j ds to the left-hand matrix K and ∫ h T_∞ N_i ds to the right-hand vector b. FEM automatically guarantees exact global energy balance: total power generated equals total heat convected into air!',
        ],
        bodyTr: [
          'Sıcaklığı sabitleyen Dirichlet sınırlarının aksine konveksiyon sınırı sol taraftaki K matrisine ∫ h N_i N_j ds sınır kütle matrisini ve sağ taraftaki b vektörüne ∫ h T_∞ N_i ds terimini ekler. FEM, üretilen toplam gücün havaya atılan toplam ısıya eşit olmasını otomatik garantiler!',
        ],
      },
    ],
    experimentStepsEn: [
      'Launch the Power IC + 5-Fin Heatsink lab and inspect T_max and R_θ (°C/W).',
      'Increase Ambient Convection h from 55 W/m²K (forced fan) to 120 W/m²K (high-airflow duct) or lower it to 12 W/m²K (natural passive cooling) in the left panel.',
      'Open the 3D Surface Viewer to inspect the thermal temperature mountain rising from the cool fin tips down to the hot silicon die.',
    ],
    experimentStepsTr: [
      'Güç Yongası + 5 Kanatlı Soğutucu deneyini başlatın ve T_max ile R_θ (°C/W) değerlerini okuyun.',
      'Sol panelden Ortam Konveksiyon katsayısı h değerini 12 W/m²K (doğal soğutma) ve 120 W/m²K (güçlü fan) olarak değiştirip farkı görün.',
      '3B Yüzey Görünümünü açarak kanat uçlarından sıcak silisyum yongaya yükselen sıcaklık profilini inceleyin.',
    ],
    quiz: {
      questionEn: 'In a multi-material wall with constant heat flux q = −k ∂T/∂x, which layer has the steeper temperature gradient |∂T/∂x|?',
      questionTr: 'Sabit ısı akılı (q = −k ∂T/∂x) çok katmanlı bir duvarda hangi katmanda sıcaklık eğimi |∂T/∂x| daha diktir?',
      optionsEn: [
        'The layer with higher thermal conductivity k.',
        'The layer with lower thermal conductivity k.',
        'Both layers always have the exact same slope.',
      ],
      optionsTr: [
        'Isıl iletkenliği k daha yüksek olan katmanda.',
        'Isıl iletkenliği k daha düşük olan katmanda.',
        'İki katmanda da eğim daima aynıdır.',
      ],
      correctIdx: 1,
      explanationEn:
        'Since |q| = k |∂T/∂x| is continuous across the interface, a lower-k material (like Steel k=50 vs Aluminum k=167) must have a steeper temperature drop.',
      explanationTr:
        'Arayüzde |q| = k |∂T/∂x| sürekli olduğundan, daha düşük k değerine sahip malzemede (ör. Çelik k=50 vs Alüminyum k=167) sıcaklık daha dik düşer.',
    },
  },
  {
    id: 'ch6-joule',
    number: 6,
    titleEn: 'Coupled Electro-Thermal Multiphysics (Joule Heating)',
    titleTr: 'Eşleşik Elektro-Termal Çoklu Fizik (Joule Isınması)',
    subtitleEn: 'Nonlinear σ(T) feedback, current crowding & PCB fuse design',
    subtitleTr: 'Doğrusal-olmayan σ(T) geri beslemesi, akım yığılması ve sigorta tasarımı',
    readTimeMin: 6,
    presetId: 'joule-pcb-fuse',
    diagramKey: 'joule',
    equations: [
      {
        latex: '-∇·(σ(T) ∇V) = 0,    J = -σ(T) ∇V',
        labelEn: 'Temperature-dependent DC conduction',
        labelTr: 'Sıcaklığa bağlı DC akım iletimi',
      },
      {
        latex: 'σ(T) = σ₀ / [1 + α_T (T - 20°C)]',
        labelEn: 'Metallic positive temperature coefficient (Cu: α ≈ 0.00393 /K)',
        labelTr: 'Metallerin pozitif sıcaklık katsayısı (Cu: α ≈ 0.00393 /K)',
      },
      {
        latex: '-∇·(k ∇T) = Q_Joule = σ(T) |∇V|²',
        labelEn: '2-way volumetric Joule heating source',
        labelTr: '2 yönlü hacimsel Joule ısı kaynağı',
      },
    ],
    sections: [
      {
        headingEn: '6.1 True Two-Way Multiphysics Coupling',
        headingTr: '6.1 Gerçek İki Yönlü Çoklu Fizik Eşleşmesi',
        bodyEn: [
          'In copper interconnects, fuses, and power busbars, electric current generates heat Q = J²/σ, raising temperature T. As copper warms up, its electrical resistivity increases by ~0.39% per °C, which in turn alters the voltage distribution, total current I, and local Joule heat! FEM Studio iterates the coupled electric-thermal PDE pair until both V(x,y) and T(x,y) converge simultaneously.',
        ],
        bodyTr: [
          'Bakır PCB yollarında, sigortalarda ve güç baralarında elektrik akımı Q = J²/σ ısısı üreterek sıcaklığı artırır. Bakır ısındıkça özdirenci her °C başına ~%0.39 artar; bu da gerilim dağılımını, toplam akımı ve yerel Joule ısısını geri etkiler! FEM Studio, hem V(x,y) hem T(x,y) aynı anda yakınsayana dek iki PDE’yi dönüşümlü çözer.',
        ],
      },
    ],
    experimentStepsEn: [
      'Launch the PCB Copper Fuse Link preset and check Hotspot T_max, Total DC Current I, and hot resistance R(T).',
      'Switch field views between Temperature T, Electric Potential V, Current Density |J|, and Joule Heat Q.',
      'Then open the 90° Busbar Corner Crowding lab to see how sharp inner 90° bends spike |J|—and why high-current PCBs use 45° miters or curved traces!',
    ],
    experimentStepsTr: [
      'PCB Bakır Sigorta Köprüsü deneyini başlatıp Sıcak Nokta T_max, Toplam DC Akım I ve sıcak direnç R(T) değerlerini okuyun.',
      'Sıcaklık T, Potansiyel V, Akım Yoğunluğu |J| ve Joule Isısı Q görünümleri arasında geçiş yapın.',
      'Ardından 90° Bara Köşe Yığılması deneyini açıp keskin iç köşelerin |J| değerini nasıl zıplattığını inceleyin!',
    ],
    quiz: {
      questionEn: 'At constant voltage ΔV across a copper fuse, what happens to the total current I as the copper heats up?',
      questionTr: 'Bir bakır sigorta uçlarında sabit ΔV gerilimi varken bakır ısındıkça toplam akım I nasıl değişir?',
      optionsEn: [
        'Current I increases sharply because copper becomes superconducting.',
        'Current I decreases slightly because copper resistivity rises with temperature (positive α_T).',
        'Current I never depends on temperature.',
      ],
      optionsTr: [
        'Bakır süperiletkenleştiği için akım hızla artar.',
        'Bakırın özdirenci sıcaklıkla arttığı için (pozitif α_T) akım hafifçe azalır.',
        'Akım sıcaklıktan hiçbir zaman etkilenmez.',
      ],
      correctIdx: 1,
      explanationEn:
        'Metals have positive α_T ≈ +0.0039/K, so heating increases R(T) and self-limits current at fixed voltage (whereas at fixed current I, heating causes positive thermal runaway P = I²R(T)!).',
      explanationTr:
        'Metallerin pozitif α_T ≈ +0.0039/K katsayısı nedeniyle ısınma R(T) direncini artırarak sabit gerilimde akımı sınırlar (sabit akımda ise P = I²R(T) ısıl kaçışa yol açar!).',
    },
  },
  {
    id: 'ch7-structural',
    number: 7,
    titleEn: '2D Elasticity, Von Mises Stress & Stress Concentrations',
    titleTr: '2B Elastisite, Von Mises Gerilmesi ve Gerilme Yığılmaları',
    subtitleEn: 'Plane stress/strain, P2 LST stiffness & Kirsch hole K_t = 3',
    subtitleTr: 'Düzlem gerilme/gerinim, P2 LST rijitliği ve Kirsch K_t = 3',
    readTimeMin: 7,
    presetId: 'cantilever-beam',
    diagramKey: 'structural',
    equations: [
      {
        latex: 'K_e = t ∫_e Bᵀ D B dA,    ε = B u,    σ = D ε',
        labelEn: '2D linear elasticity element stiffness matrix',
        labelTr: '2B doğrusal elastisite eleman rijitlik matrisi',
      },
      {
        latex: 'σ_vm = √(σ_xx² − σ_xx σ_yy + σ_yy² + 3 τ_xy²)',
        labelEn: 'Von Mises equivalent yield criterion (ductile metals)',
        labelTr: 'Sünek metaller için Von Mises eşdeğer akma kriteri',
      },
      {
        latex: 'SF = σ_yield / σ_vm,max,    δ_beam = F L³ / (3 E I)',
        labelEn: 'Safety factor & Euler–Bernoulli beam benchmark',
        labelTr: 'Güvenlik katsayısı ve Euler–Bernoulli kiriş doğrulaması',
      },
    ],
    sections: [
      {
        headingEn: '7.1 Why P2 Quadratic Elements Eliminate Shear Locking',
        headingTr: '7.1 P2 Kuadratik Elemanlar Kayma Kilitlenmesini Neden Çözer?',
        bodyEn: [
          'A linear 3-node triangle (P1 CST) forces strain to be constant across the entire triangle. When a thin beam bends, the true bending strain varies linearly from tension at the top to compression at the bottom. P1 triangles resist this with parasitic shear stiffness ("shear locking").',
          'Upgrading each triangle with 3 mid-edge nodes (P2 LST, 6 nodes = 12 DOFs) lets strain vary linearly inside every element, matching Euler–Bernoulli beam theory to ~1% even on modest meshes!',
        ],
        bodyTr: [
          'Doğrusal 3 düğümlü üçgen (P1 CST), eleman içinde sabit gerinim zorlar. İnce bir kiriş eğilirken gerçek gerinim üstte çekmeden altta basmaya doğrusal değişir; P1 elemanlar buna yapay kayma sertliğiyle direnir ("kayma kilitlenmesi").',
          'Her üçgene 3 kenar orta düğümü eklemek (P2 LST, 6 düğüm = 12 DOF), eleman içinde doğrusal gerinime izin vererek orta yoğunluklu ağlarda bile Euler–Bernoulli teorisini ~%1 doğrulukla yakalar!',
        ],
      },
    ],
    experimentStepsEn: [
      'Launch the Steel Cantilever Beam preset and enable Deformed Mesh in the toolbar.',
      'Compare Max Displacement |u|_max against the analytical 0.468 mm and toggle P1 vs. P2 to witness shear locking firsthand!',
      'Next, launch the Kirsch Plate with Circular Hole and draw a vertical Line Cut from the hole top pole upward to watch σ_vm decay smoothly from ~3× σ₀ back to 50 MPa.',
    ],
    experimentStepsTr: [
      'Çelik Konsol Kiriş deneyini başlatın ve araç çubuğundan Deforme Ağ görünümünü açın.',
      'Maksimum yer değiştirme |u|_max değerini 0.468 mm teorik değeriyle kıyaslayın; P1 ve P2 arasında geçiş yaparak kayma kilitlenmesini bizzat gözlemleyin!',
      'Sonra Kirsch Dairesel Delikli Plaka deneyini açıp delik üst kutbundan yukarı Kesit Çizgisi (A─B) çekerek gerilmenin ~3× σ₀ değerinden 50 MPa’a düşüşünü izleyin.',
    ],
    quiz: {
      questionEn: 'In the Kirsch problem of a wide plate with a circular hole under uniform uniaxial tension σ₀, what is the theoretical stress concentration factor K_t at the hole poles?',
      questionTr: 'Tek eksenli σ₀ çekmesi altındaki geniş bir plakada dairesel delik kutuplarındaki teorik gerilme yığılma katsayısı K_t nedir?',
      optionsEn: ['K_t = 1.5', 'K_t = 3.0', 'K_t = 10.0'],
      optionsTr: ['K_t = 1.5', 'K_t = 3.0', 'K_t = 10.0'],
      correctIdx: 1,
      explanationEn:
        'Kirsch’s exact elasticity solution gives σ_θθ = σ₀(1 + 2 cos 2θ) on the hole rim, peaking at 3σ₀ at θ = ±90° and going into −σ₀ compression at θ = 0°, 180°!',
      explanationTr:
        'Kirsch’in tam elastisite çözümü delik çevresinde σ_θθ = σ₀(1 + 2 cos 2θ) verir; θ = ±90° kutuplarında 3σ₀ tepe yapar, θ = 0° ve 180° noktalarında ise −σ₀ basmaya geçer!',
    },
  },
  {
    id: 'ch8-modal',
    number: 8,
    titleEn: 'Structural Dynamics & Modal Eigenfrequency Analysis',
    titleTr: 'Yapısal Dinamik ve Modal Özfrekans Analizi',
    subtitleEn: 'Generalized eigenproblem Kφ = ω²Mφ & MEMS resonators',
    subtitleTr: 'Genelleştirilmiş özdeğer Kφ = ω²Mφ ve MEMS rezonatörler',
    readTimeMin: 6,
    presetId: 'modal-cantilever-beam',
    diagramKey: 'modal',
    equations: [
      {
        latex: 'M ü + K u = 0   ⇒   K φ_k = ω_k² M φ_k',
        labelEn: 'Undamped free-vibration generalized eigenproblem',
        labelTr: 'Sönümsüz serbest titreşim genelleştirilmiş özdeğer problemi',
      },
      {
        latex: 'f_k = ω_k / (2π),    M_e = ρ t ∫_e Nᵀ N dA',
        labelEn: 'Natural frequencies & consistent element mass matrix',
        labelTr: 'Doğal frekanslar ve tutarlı eleman kütle matrisi',
      },
      {
        latex: 'f₁ = (1.875² / 2π L²) √(E h² / 12 ρ)',
        labelEn: 'Cantilever fundamental bending frequency',
        labelTr: 'Konsol kiriş temel eğilme özfrekansı',
      },
    ],
    sections: [
      {
        headingEn: '8.1 Predicting Resonance Before Hardware Fails (or Designing MEMS Oscillators)',
        headingTr: '8.1 Rezonans Hasarını Önlemek ve MEMS Osilatör Tasarlamak',
        bodyEn: [
          'Every elastic structure has discrete natural vibration frequencies f₁ < f₂ < f₃ ... where even tiny periodic forces excite massive resonant amplitudes. In bridges, wings, and PCBs, engineers push f₁ safely above operating vibrations; in silicon MEMS gyroscopes and RF crystal oscillators, engineers intentionally tune f₁ to exact kHz or MHz targets!',
          'FEM Studio assembles the exact 6-point Gauss consistent mass matrix M and runs Shift-Invert Subspace Iteration using a single reusable Banded LDLᵀ factorization of K to extract the lowest 6 eigenmodes in milliseconds.',
        ],
        bodyTr: [
          'Her elastik yapının küçük periyodik kuvvetlerle bile devasa rezonans genliklerine ulaştığı ayrık doğal frekansları (f₁ < f₂ < f₃ ...) vardır. Köprü, kanat ve PCB tasarımında f₁ çalışma frekansının üzerine itilir; silisyum MEMS jiroskop ve osilatörlerde ise f₁ tam kHz/MHz hedeflerine ayarlanır!',
          'FEM Studio, 6 noktalı Gauss tutarlı kütle matrisi M’yi kurar ve K matrisinin tek bir bantlı LDLᵀ çarpanlarına ayrışımıyla Kaydırmalı-Ters Altuzay İterasyonu çalıştırarak ilk 6 özmodu milisaniyeler içinde bulur.',
        ],
      },
    ],
    experimentStepsEn: [
      'Launch the Cantilever Beam Natural Vibration Modes preset and verify Mode 1 f₁ ≈ 567 Hz against Euler–Bernoulli theory.',
      'Click through Modes 1 to 6 in the right inspector and watch the live harmonic vibration animation (notice bending nodes and the pure axial stretch mode!).',
      'Open the 3D Viewer while Mode 2 or Mode 3 is animating, then launch the MEMS Silicon Proof-Mass Resonator to explore kHz–MHz micro-resonators!',
    ],
    experimentStepsTr: [
      'Konsol Kiriş Doğal Titreşim Modları deneyini başlatın ve Mod 1 f₁ ≈ 567 Hz değerini Euler–Bernoulli teorisiyle doğrulayın.',
      'Sağ panelde Mod 1’den Mod 6’ya kadar tıklayarak canlı harmonik titreşim animasyonunu izleyin (eğilme düğüm noktalarını ve eksenel uzama modunu fark edin!).',
      'Mod 2 veya 3 oynarken 3B Görünümü açın, ardından MEMS Silisyum Mikro Rezonatör deneyini başlatarak kHz–MHz modlarını keşfedin!',
    ],
    quiz: {
      questionEn: 'If you double the thickness h of a cantilever beam (keeping length L and material constant), how does its fundamental bending frequency f₁ change?',
      questionTr: 'Bir konsol kirişin kalınlığını h iki katına çıkarırsanız (uzunluk L ve malzeme sabit) temel eğilme frekansı f₁ nasıl değişir?',
      optionsEn: [
        'f₁ drops by half.',
        'f₁ doubles (f₁ ∝ h / L²).',
        'f₁ stays unchanged because mass and stiffness cancel out.',
      ],
      optionsTr: [
        'f₁ yarıya düşer.',
        'f₁ iki katına çıkar (f₁ ∝ h / L²).',
        'Kütle ve rijitlik birbirini götürdüğü için f₁ değişmez.',
      ],
      correctIdx: 1,
      explanationEn:
        'Bending stiffness scales with I ∝ h³ while mass scales linearly with h, so √(K/M) ∝ √(h³/h) = h — doubling beam height doubles f₁!',
      explanationTr:
        'Eğilme rijitliği I ∝ h³ ile artarken kütle h ile doğrusal artar; dolayısıyla √(K/M) ∝ √(h³/h) = h olur — kalınlığı 2 katına çıkarmak f₁ frekansını 2 katına çıkarır!',
    },
  },
];
