import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Box,
  Boxes,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  Cpu,
  Layers,
  Microscope,
  Play,
  ShieldCheck,
  Sun,
  Waypoints,
  X,
} from 'lucide-react';
import { Language } from '../types/vlsi';

export type WorkflowGuideId = 'cpu_asm' | 'sch_lvs' | 'mixed_macro' | 'fab_3d';

interface WorkflowStepAction {
  id:
    | 'open_rtl'
    | 'open_sim'
    | 'start_replay'
    | 'open_3d_walk'
    | 'open_schematic'
    | 'open_lvs'
    | 'open_drc'
    | 'open_litho'
    | 'open_microscope';
  labelEn: string;
  labelTr: string;
  primary?: boolean;
}

interface WorkflowStepDef {
  titleEn: string;
  titleTr: string;
  bodyEn: string;
  bodyTr: string;
  hintEn?: string;
  hintTr?: string;
  actions?: WorkflowStepAction[];
}

interface WorkflowGuideDef {
  id: WorkflowGuideId;
  shortEn: string;
  shortTr: string;
  titleEn: string;
  titleTr: string;
  steps: WorkflowStepDef[];
}

export const WORKFLOW_GUIDES: WorkflowGuideDef[] = [
  {
    id: 'cpu_asm',
    shortEn: 'CPU → Assembly',
    shortTr: 'CPU → Assembly',
    titleEn: 'Verilog CPU → GDSII → Assembly on Silicon',
    titleTr: 'Verilog CPU → GDSII → Silikonda Assembly',
    steps: [
      {
        titleEn: 'Open RTL → GDSII Studio',
        titleTr: 'RTL → GDSII Stüdyosunu Aç',
        bodyEn:
          'Click "RTL" in the top toolbar (or Generate → RTL / Boolean → GDSII) to launch the full-screen Yosys 0.57 WASM + ABC synthesizer.',
        bodyTr:
          'Tam ekran Yosys 0.57 WASM + ABC sentezleyiciyi başlatmak için üst çubuktaki "RTL" butonuna (veya Üret → RTL / Boolean → GDSII menüsüne) tıklayın.',
        actions: [
          {
            id: 'open_rtl',
            labelEn: 'RTL / Boolean → GDSII',
            labelTr: 'RTL / Boolean → GDSII',
            primary: true,
          },
        ],
      },
      {
        titleEn: 'Pick 4-Bit Harvard RISC CPU & Synthesize',
        titleTr: '4-Bit Harvard RISC CPU Seç ve Sentezle',
        bodyEn:
          'Select "4-Bit Harvard RISC CPU (1,088 MOS)" (or paste your own Verilog), click "Download (~10.8 MB) & Synthesize" (or "Synthesize (Ctrl+Enter)"), then compare "Topo" vs. "Annealing", "Flipped Rail", and "OTC M2–5" live.',
        bodyTr:
          '"4-Bit Harvard RISC CPU (1.088 MOS)" örneğini seçin (veya kendi Verilog kodunuzu yazın), "İndir (~10.8 MB) & Sentezle" (veya "Sentezle (Ctrl+Enter)") butonuna basın; ardından "Topo" / "Annealing", "Ters Ortak Ray" ve "OTC M2–5" seçeneklerini canlı kıyaslayın.',
        hintEn: 'Tip: "Annealing" + "Flipped Rail" + "OTC M2–5" shrinks CPU die area up to ~82% via Manhattan M4/M5 stacking.',
        hintTr: 'İpucu: "Annealing" + "Ters Ortak Ray" + "OTC M2–5", Manhattan M4/M5 katmanlamasıyla CPU alanını ~%82’ye kadar küçültür.',
        actions: [
          {
            id: 'open_rtl',
            labelEn: 'RTL / Boolean → GDSII',
            labelTr: 'RTL / Boolean → GDSII',
          },
        ],
      },
      {
        titleEn: 'Place 1,088 MOSFETs on Canvas',
        titleTr: '1.088 MOSFET’i Tuvale Yerleştir',
        bodyEn:
          'Click "Replace Canvas (Top Cell)" to place the 0-DRC Sky130A CPU mask layout. Export binary GDSII anytime via File → Export GDSII (.gds).',
        bodyTr:
          '0 DRC Sky130A CPU maske çizimini yerleştirmek için "Tuvali Değiştir (Ana Hücre)" butonuna tıklayın. İstediğiniz an Dosya → GDSII İndir (.gds) ile gerçek .gds indirebilirsiniz.',
      },
      {
        titleEn: 'Run Assembly on BSIM4.8 Transistors',
        titleTr: 'BSIM4.8 Transistörlerde Assembly Koş',
        bodyEn:
          'Open the "Sim" tab (.TRAN), expand "CPU Assembly Program (BSIM4 PWL)" (or "Bus / Vector Program (SPICE PWL)" for custom Verilog), edit LDI / ADD / SUB / XOR, and click "Run Program (BSIM4)".',
        bodyTr:
          '"Sim" sekmesini (.TRAN) açın, "CPU Assembly Programı (BSIM4 PWL)" (özel Verilog için "Veri Yolu / Vektör Programı (SPICE PWL)") çekmecesinde komutları düzenleyin ve "Programı Çalıştır (BSIM4)" butonuna basın.',
        hintEn: 'Physics test: Clock T = 8 ns (125 MHz) passes 7/7 cycles; 4 ns (250 MHz) hits Sky130A setup-time f_max.',
        hintTr: 'Fizik testi: Saat T = 8 ns (125 MHz) 7/7 çevrim geçer; 4 ns (250 MHz) Sky130A setup-time sınırına takılır.',
        actions: [
          {
            id: 'open_sim',
            labelEn: 'Open Sim Tab',
            labelTr: 'Sim Sekmesini Aç',
            primary: true,
          },
        ],
      },
      {
        titleEn: 'Replay on Silicon & Silicon Explorer 3D',
        titleTr: 'Silikonda İzle & Silikon Keşfi 3B',
        bodyEn:
          'Click any row in "Transistor-Verified Execution" or hit "Replay on Silicon" to animate live voltages on Metal 1–3 — or open 3D → "Silicon Explorer 3D".',
        bodyTr:
          '"Transistör Seviyesi Çalışma İzi" tablosundan bir satıra tıklayın ya da "Silikonda İzle" ile Metal 1–3 voltaj akışını izleyin — veya 3B → "Silikon Keşfi 3B" görünümüne geçin.',
        actions: [
          {
            id: 'start_replay',
            labelEn: 'Replay on Silicon',
            labelTr: 'Silikonda Oynat',
            primary: true,
          },
          {
            id: 'open_3d_walk',
            labelEn: 'Silicon Explorer 3D',
            labelTr: 'Silikon Keşfi 3B',
          },
        ],
      },
    ],
  },
  {
    id: 'sch_lvs',
    shortEn: 'Schematic → LVS',
    shortTr: 'Şema → LVS',
    titleEn: 'Schematic → Layout (SDL) → LVS & SPICE',
    titleTr: 'Şema → Serim (SDL) → LVS & SPICE',
    steps: [
      {
        titleEn: 'Open Schematic Composer',
        titleTr: 'Şema Editörünü Aç',
        bodyEn:
          'Click "Schematic" in the toolbar to draw MOSFETs, Poly resistors, MIM/MOM capacitors, or load a circuit template with live ERC checking.',
        bodyTr:
          'MOSFET, Poly direnç, MIM/MOM kapasitör çizmek veya canlı ERC kontrolüyle hazır şablon yüklemek için üst çubuktan "Şema" butonuna tıklayın.',
        actions: [
          {
            id: 'open_schematic',
            labelEn: 'Schematic',
            labelTr: 'Şema',
            primary: true,
          },
        ],
      },
      {
        titleEn: 'Push Schematic to Layout',
        titleTr: 'Şemayı Layout’a Aktar',
        bodyEn:
          'Use "Sync Changes to Layout (ECO — Keep Routing)" or "Rebuild & Auto-Route Full Layout (Replaces)" to generate 0-DRC masks with live ratsnest guides.',
        bodyTr:
          '0 DRC maske üretmek için "Değişiklikleri Layout’a Senkronla (ECO)" veya "Tüm Layout’u Sıfırdan Kur & Otomatik Bağla" butonunu kullanın.',
      },
      {
        titleEn: 'Verify DRC & LVS Clean',
        titleTr: 'DRC & LVS Temizliğini Doğrula',
        bodyEn:
          'Open the "LVS" and "DRC" tabs to verify 0 DRC violations and 100% topology, pin, and W/L match against your Golden Reference (SPICE).',
        bodyTr:
          '0 DRC ihlali ile Altın Referans (SPICE) şemanıza %100 topoloji, pin ve W/L eşleşmesini görmek için "LVS" ve "DRC" sekmelerini açın.',
        actions: [
          {
            id: 'open_lvs',
            labelEn: 'Open LVS Tab',
            labelTr: 'LVS Sekmesini Aç',
            primary: true,
          },
          {
            id: 'open_drc',
            labelEn: 'DRC Rules',
            labelTr: 'DRC Kuralları',
          },
        ],
      },
      {
        titleEn: 'Simulate in Sim (.TRAN / .AC / .NOISE)',
        titleTr: 'Sim’de Koş (.TRAN / .AC / .NOISE)',
        bodyEn:
          'Switch to the "Sim" tab to run BSIM4.8 post-layout parasitics (AD/AS/PD/PS + Cpar) across .TRAN, .DC, .AC, PVT corners, and 2-port RF Smith Chart.',
        bodyTr:
          'Çıkarılan parazitiklerle (AD/AS/PD/PS + Cpar) .TRAN, .DC, .AC, PVT köşeleri ve 2-port RF Smith Abağı çalıştırmak için "Sim" sekmesine geçin.',
        actions: [
          {
            id: 'open_sim',
            labelEn: 'Open Sim Tab',
            labelTr: 'Sim Sekmesini Aç',
            primary: true,
          },
        ],
      },
    ],
  },
  {
    id: 'mixed_macro',
    shortEn: 'Macro Re-Spin',
    shortTr: 'Makro ECO',
    titleEn: 'Mixed-Signal Hard Macro & In-Place ECO',
    titleTr: 'Mixed-Signal Hard Macro & Yerinde ECO',
    steps: [
      {
        titleEn: 'Insert Verilog Block as Hard Macro',
        titleTr: 'Verilog Bloğunu Hard Macro Ekle',
        bodyEn:
          'Click "RTL" in the top toolbar (or Generate → RTL / Boolean → GDSII), synthesize any Verilog module, and click "Insert as Hard Macro (Keep Chip)" to place it beside your existing layout.',
        bodyTr:
          'Üst çubuktaki "RTL" butonuna (veya Üret → RTL / Boolean → GDSII) tıklayın, bir Verilog modülünü sentezleyip "Çipe Hard Macro (Subcircuit) Ekle" ile mevcut devrenizin yanına yerleştirin.',
        actions: [
          {
            id: 'open_rtl',
            labelEn: 'RTL / Boolean → GDSII',
            labelTr: 'RTL / Boolean → GDSII',
            primary: true,
          },
        ],
      },
      {
        titleEn: 'Route Clean External Module Pins',
        titleTr: 'Yalnızca Dış Modül Pinlerini Bağla',
        bodyEn:
          'Hard macros expose only external Verilog I/O + VDD/GND pins — route them with "Wire" (W) or inspect the single-block symbol in "Schematic".',
        bodyTr:
          'Hard makrolar yalnızca dış Verilog G/Ç + VDD/GND pinlerini açar; "Yol" (W) aracıyla bağlayın veya "Şema" içinde tek blok sembolü olarak inceleyin.',
        actions: [
          {
            id: 'open_schematic',
            labelEn: 'Schematic',
            labelTr: 'Şema',
          },
        ],
      },
      {
        titleEn: 'Update Macro In-Place (Keep Chip Fixed)',
        titleTr: 'Makroyu Yerinde Güncelle (Çipin Kalanı Sabit)',
        bodyEn:
          'Click the "RTL" button on the macro (or in the left "Hierarchy" panel), edit your Verilog, and press "Update Macro In-Place (Keep Chip Fixed)".',
        bodyTr:
          'Makro üzerindeki (veya sol "Hiyerarşi" panelindeki) "RTL" butonuna tıklayın, Verilog’u düzenleyin ve "Makroyu Yerinde Güncelle (Çipin Kalanı Sabit)" butonuna basın.',
      },
      {
        titleEn: 'Verify Unified .subckt SPICE & LVS',
        titleTr: 'Bütünleşik .subckt SPICE & LVS Doğrula',
        bodyEn:
          'Inspect post-order .subckt + X-instance netlists in "SPICE" and verify clean topology across the mixed-signal chip in "LVS".',
        bodyTr:
          '"SPICE" sekmesinde post-order .subckt + X-örneği netlistini görün ve "LVS" sekmesinde tüm mixed-signal çip eşleşmesini doğrulayın.',
        actions: [
          {
            id: 'open_lvs',
            labelEn: 'Open LVS Tab',
            labelTr: 'LVS Sekmesini Aç',
            primary: true,
          },
        ],
      },
    ],
  },
  {
    id: 'fab_3d',
    shortEn: 'Sign-Off & 3D',
    shortTr: 'Sign-Off & 3B',
    titleEn: 'Foundry Sign-Off, 193nm Litho & 3D Silicon',
    titleTr: 'Dökümhane Sign-Off, 193nm Litografi & 3B',
    steps: [
      {
        titleEn: 'Inspect DRC → Sign-Off & Dummy Fill',
        titleTr: 'DRC → Sign-Off & Dummy Fill İncele',
        bodyEn:
          'Open DRC → "Sign-Off" to inspect well-tap Latch-Up distance heatmaps and generate 1-click M1–M6 CMP dummy metal fill.',
        bodyTr:
          'Kuyu-tap Latch-Up ısı haritasını incelemek ve 1 tıkla M1–M6 CMP dummy metal dolgusu eklemek için DRC → "Sign-Off" sekmesini açın.',
        actions: [
          {
            id: 'open_drc',
            labelEn: 'DRC / Sign-Off',
            labelTr: 'DRC / Sign-Off',
            primary: true,
          },
        ],
      },
      {
        titleEn: 'Simulate 193nm Litho & OPC',
        titleTr: '193nm Litografi & OPC Simüle Et',
        bodyEn:
          'Open Lab → "193nm Litho & OPC" to run FFT optical diffraction, inspect bridging/pinching, and apply Model-Based OPC serifs.',
        bodyTr:
          'FFT optik kırınımı çalıştırıp köprülenme/daralmayı görmek ve Model Tabanlı OPC uygulamak için Lab → "193nm Litografi & OPC" açın.',
        actions: [
          {
            id: 'open_litho',
            labelEn: '193nm Litho & OPC',
            labelTr: '193nm Litografi & OPC',
            primary: true,
          },
        ],
      },
      {
        titleEn: 'Inspect Microscope & FIB-SEM',
        titleTr: 'Mikroskop & FIB-SEM İncele',
        bodyEn:
          'Open Lab → "Microscope & FIB-SEM" for physically shaded optical decap die photography and electron-beam SEM cross-sections.',
        bodyTr:
          'Tasarımınızın optik çip fotoğrafı ve elektron demetli FIB-SEM kesiti için Lab → "Mikroskop & FIB-SEM" penceresini açın.',
        actions: [
          {
            id: 'open_microscope',
            labelEn: 'Microscope & FIB-SEM',
            labelTr: 'Mikroskop & FIB-SEM',
            primary: true,
          },
        ],
      },
      {
        titleEn: 'Fly Over Your Chip in Silicon Explorer 3D',
        titleTr: 'Silikon Keşfi 3B’de Çipinin Üstünden Uç',
        bodyEn:
          'Open 3D → "Silicon Explorer 3D" to switch between 3RD / ISO / 1ST cameras and inspect live voltages across N-Well, Poly, and M1–M5.',
        bodyTr:
          '3RD / ISO / 1ST kameraları arasında geçip N-Well, Poly ve M1–M5 katmanlarını canlı voltajlarla incelemek için 3B → "Silikon Keşfi 3B" açın.',
        actions: [
          {
            id: 'open_3d_walk',
            labelEn: 'Silicon Explorer 3D',
            labelTr: 'Silikon Keşfi 3B',
            primary: true,
          },
        ],
      },
    ],
  },
];

export interface WorkflowGuidePanelProps {
  lang: Language;
  activeGuideId: WorkflowGuideId;
  onChangeGuideId: (id: WorkflowGuideId) => void;
  mosfetCount: number;
  hasReplayReady: boolean;
  isAnyModalOpen: boolean;
  isRtlStudioOpen?: boolean;
  isSchematicOpen?: boolean;
  isMobileViewport?: boolean;
  onAction: (actionId: WorkflowStepAction['id']) => void;
  onClose: () => void;
}

export const WorkflowGuidePanel: React.FC<WorkflowGuidePanelProps> = ({
  lang,
  activeGuideId,
  onChangeGuideId,
  mosfetCount,
  hasReplayReady,
  isAnyModalOpen,
  isRtlStudioOpen = false,
  isSchematicOpen = false,
  isMobileViewport = false,
  onAction,
  onClose,
}) => {
  const [stepIndex, setStepIndex] = useState<number>(0);
  const [isMinimized, setIsMinimized] = useState<boolean>(false);
  const [modalExpanded, setModalExpanded] = useState<boolean>(false);

  const isFullscreenStudioOpen = isRtlStudioOpen || isSchematicOpen;
  const isCenteredModalOpen = isAnyModalOpen && !isFullscreenStudioOpen;

  const prevRtlOpenRef = useRef<boolean>(isRtlStudioOpen);
  const prevSchematicOpenRef = useRef<boolean>(isSchematicOpen);

  // Auto-collapse over centered modals when they open, while still letting users expand on click
  useEffect(() => {
    if (isCenteredModalOpen) {
      setModalExpanded(false);
    }
  }, [isCenteredModalOpen]);

  // Smart step progression when entering/leaving full-screen RTL Studio or Schematic Composer
  useEffect(() => {
    const wasRtlOpen = prevRtlOpenRef.current;
    prevRtlOpenRef.current = isRtlStudioOpen;

    if (isRtlStudioOpen && activeGuideId === 'cpu_asm' && stepIndex === 0) {
      setStepIndex(1);
    } else if (
      wasRtlOpen &&
      !isRtlStudioOpen &&
      activeGuideId === 'cpu_asm' &&
      mosfetCount >= 200 &&
      (stepIndex === 1 || stepIndex === 2)
    ) {
      setStepIndex(3);
    }
  }, [isRtlStudioOpen, activeGuideId, stepIndex, mosfetCount]);

  useEffect(() => {
    const wasSchOpen = prevSchematicOpenRef.current;
    prevSchematicOpenRef.current = isSchematicOpen;

    if (!wasSchOpen && isSchematicOpen && activeGuideId === 'sch_lvs' && stepIndex === 0) {
      setStepIndex(1);
    }
  }, [isSchematicOpen, activeGuideId, stepIndex]);

  const guide = useMemo(
    () => WORKFLOW_GUIDES.find((g) => g.id === activeGuideId) ?? WORKFLOW_GUIDES[0],
    [activeGuideId]
  );

  const safeIdx = Math.min(stepIndex, guide.steps.length - 1);
  const step = guide.steps[safeIdx];

  const handleSelectGuide = (id: WorkflowGuideId) => {
    onChangeGuideId(id);
    setStepIndex(0);
    setIsMinimized(false);
    setModalExpanded(true);
  };

  const handleExpand = () => {
    setIsMinimized(false);
    setModalExpanded(true);
  };

  const handleMinimize = () => {
    if (isCenteredModalOpen) {
      setModalExpanded(false);
    } else {
      setIsMinimized(true);
    }
  };

  const renderActionIcon = (id: WorkflowStepAction['id']) => {
    switch (id) {
      case 'open_rtl':
        return <Boxes className="w-3.5 h-3.5 shrink-0" />;
      case 'open_sim':
        return <Activity className="w-3.5 h-3.5 shrink-0" />;
      case 'start_replay':
        return <Play className="w-3.5 h-3.5 shrink-0" />;
      case 'open_3d_walk':
        return <Box className="w-3.5 h-3.5 shrink-0" />;
      case 'open_schematic':
        return <Waypoints className="w-3.5 h-3.5 shrink-0" />;
      case 'open_lvs':
        return <Layers className="w-3.5 h-3.5 shrink-0" />;
      case 'open_drc':
        return <ShieldCheck className="w-3.5 h-3.5 shrink-0" />;
      case 'open_litho':
        return <Sun className="w-3.5 h-3.5 shrink-0" />;
      case 'open_microscope':
        return <Microscope className="w-3.5 h-3.5 shrink-0" />;
    }
  };

  // Auto-compact over centered modals (clickable to expand anytime); stay freely expandable over full-screen RTL/Schematic studios
  const isCollapsed = isMinimized || (isCenteredModalOpen && !modalExpanded);

  if (isCollapsed) {
    return (
      <div
        role="region"
        aria-label={lang === 'en' ? 'Workflow Guide' : 'Adım Adım Rehber'}
        data-testid="workflow-guide-pill"
        className={`fixed z-[60] max-w-[min(360px,calc(100vw-24px))] flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900/95 border border-slate-700/90 shadow-2xl text-xs text-slate-100 ${
          isRtlStudioOpen
            ? 'bottom-16 right-3'
            : isSchematicOpen
            ? 'bottom-16 left-3'
            : isCenteredModalOpen
            ? 'bottom-3 left-3'
            : isMobileViewport
            ? 'vlsi-bottom-above-dock left-1/2 -translate-x-1/2'
            : 'bottom-9 left-3 md:left-[236px]'
        }`}
      >
        <Compass className="w-3.5 h-3.5 text-sky-400 shrink-0" />
        <button
          type="button"
          data-testid="workflow-guide-expand-btn"
          onClick={handleExpand}
          className="flex items-center gap-1.5 min-w-0 text-left hover:text-white cursor-pointer"
          title={lang === 'en' ? 'Expand step-by-step guide' : 'Adım adım rehberi aç'}
        >
          <span className="font-mono text-[11px] font-semibold text-sky-300 tabular-nums shrink-0">
            {safeIdx + 1}/{guide.steps.length}
          </span>
          <span className="truncate font-semibold text-[11.5px]">
            {lang === 'en' ? step.titleEn : step.titleTr}
          </span>
        </button>
        <button
          type="button"
          onClick={handleExpand}
          className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
          aria-label={lang === 'en' ? 'Expand guide' : 'Rehberi büyüt'}
        >
          <ChevronDown className="w-3.5 h-3.5 rotate-180" />
        </button>
        <button
          type="button"
          onClick={onClose}
          className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
          aria-label={lang === 'en' ? 'Close guide' : 'Rehberi kapat'}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label={lang === 'en' ? 'Step-by-Step Workflow Guide' : 'Adım Adım Çalışma Rehberi'}
      data-testid="workflow-guide-panel"
      className={`fixed z-[60] rounded-xl bg-slate-900/96 border border-slate-700/90 shadow-2xl text-slate-100 overflow-hidden vlsi-popover-in ${
        isMobileViewport
          ? isRtlStudioOpen
            ? 'bottom-24 left-1/2 -translate-x-1/2 w-[min(368px,calc(100vw-16px))] max-h-[48dvh] overflow-y-auto'
            : 'vlsi-bottom-above-dock left-1/2 -translate-x-1/2 w-[min(368px,calc(100vw-16px))] max-h-[56dvh] overflow-y-auto'
          : isRtlStudioOpen
          ? 'bottom-16 right-3 w-[min(368px,calc(100vw-24px))] max-h-[calc(100dvh-136px)] overflow-y-auto'
          : isSchematicOpen
          ? 'bottom-16 left-3 w-[min(368px,calc(100vw-24px))] max-h-[calc(100dvh-136px)] overflow-y-auto'
          : isCenteredModalOpen
          ? 'bottom-3 left-3 w-[min(368px,calc(100vw-24px))] max-h-[calc(100dvh-24px)] overflow-y-auto'
          : 'bottom-9 left-3 md:left-[236px] w-[min(368px,calc(100vw-24px))]'
      }`}
    >
      {/* Header */}
      <div className="px-3 py-2 vlsi-chrome-header border-b border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Compass className="w-4 h-4 text-sky-400 shrink-0" />
          <span className="font-bold text-xs text-white truncate">
            {lang === 'en' ? 'Workflow Guides' : 'Adım Adım Rehberler'}
          </span>
          {activeGuideId === 'cpu_asm' && mosfetCount >= 200 && (
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-mono text-[11px] font-semibold tabular-nums shrink-0 flex items-center gap-1">
              <Cpu className="w-3 h-3" />
              {mosfetCount} MOS
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-testid="workflow-guide-minimize-btn"
            onClick={handleMinimize}
            className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            title={lang === 'en' ? 'Minimize guide' : 'Rehberi küçült'}
            aria-label={lang === 'en' ? 'Minimize guide' : 'Rehberi küçült'}
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            title={lang === 'en' ? 'Close guide' : 'Rehberi kapat'}
            aria-label={lang === 'en' ? 'Close guide' : 'Rehberi kapat'}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Flow Selector Bar (2x2 crisp instrument grid — zero horizontal clipping at any width) */}
      <div className="px-2.5 py-2 border-b border-slate-800 bg-slate-950/60 grid grid-cols-2 gap-1">
        {WORKFLOW_GUIDES.map((g) => {
          const isAct = g.id === activeGuideId;
          return (
            <button
              key={g.id}
              type="button"
              data-testid={`workflow-flow-${g.id}`}
              onClick={() => handleSelectGuide(g.id)}
              className={`px-2 py-1 rounded-md text-[11px] font-semibold text-left truncate border transition cursor-pointer ${
                isAct
                  ? 'bg-slate-800 border-slate-600 text-white'
                  : 'bg-transparent border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`}
            >
              {lang === 'en' ? g.shortEn : g.shortTr}
            </button>
          );
        })}
      </div>

      {/* Stepper Dots + Current Step Card */}
      <div className="p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[11px] font-semibold text-slate-400 truncate">
            {lang === 'en' ? guide.titleEn : guide.titleTr}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {guide.steps.map((_, idx) => {
              const isCur = idx === safeIdx;
              const isPast = idx < safeIdx;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setStepIndex(idx)}
                  aria-label={`${lang === 'en' ? 'Step' : 'Adım'} ${idx + 1}`}
                  className={`w-5 h-5 rounded-md font-mono text-[11px] font-semibold border flex items-center justify-center tabular-nums transition cursor-pointer ${
                    isCur
                      ? 'bg-sky-600 border-sky-400 text-white'
                      : isPast
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                  }`}
                >
                  {isPast ? <Check className="w-3 h-3" /> : idx + 1}
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Step Content */}
        <div className="p-2.5 rounded-lg bg-slate-950/75 border border-slate-800 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-white leading-snug">
              <span className="font-mono text-sky-400 mr-1.5 tabular-nums">
                {safeIdx + 1}.
              </span>
              {lang === 'en' ? step.titleEn : step.titleTr}
            </h3>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            {lang === 'en' ? step.bodyEn : step.bodyTr}
          </p>
          {(step.hintEn || step.hintTr) && (
            <div className="text-[11px] font-mono text-slate-400 pt-1 border-t border-slate-800/80">
              {lang === 'en' ? step.hintEn : step.hintTr}
            </div>
          )}
        </div>

        {/* 1-Click Action Launcher(s) + Prev/Next */}
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            {(step.actions ?? [])
              .filter(
                (act) =>
                  !(act.id === 'open_rtl' && isRtlStudioOpen) &&
                  !(act.id === 'open_schematic' && isSchematicOpen)
              )
              .map((act) => {
              const isReplayWaiting = act.id === 'start_replay' && !hasReplayReady;
              return (
                <button
                  key={act.id}
                  type="button"
                  data-testid={`workflow-action-${act.id}`}
                  onClick={() => onAction(act.id)}
                  title={
                    isReplayWaiting
                      ? lang === 'en'
                        ? 'Run Sim first, then Replay activates automatically'
                        : 'Önce Sim çalıştırın, ardından Silikonda Oynat açılır'
                      : undefined
                  }
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold border transition cursor-pointer ${
                    act.primary
                      ? 'bg-sky-700 hover:bg-sky-600 border-sky-500/60 text-white'
                      : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200 hover:text-white'
                  }`}
                >
                  {renderActionIcon(act.id)}
                  <span>{lang === 'en' ? act.labelEn : act.labelTr}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
              disabled={safeIdx === 0}
              className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-35 disabled:pointer-events-none border border-slate-700 text-slate-200 transition cursor-pointer"
              aria-label={lang === 'en' ? 'Previous step' : 'Önceki adım'}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              data-testid="workflow-next-step-btn"
              onClick={() =>
                setStepIndex((i) => (i + 1 < guide.steps.length ? i + 1 : 0))
              }
              className="flex items-center gap-0.5 px-2 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-100 transition cursor-pointer"
            >
              <span>
                {safeIdx + 1 < guide.steps.length
                  ? lang === 'en'
                    ? 'Next'
                    : 'İleri'
                  : lang === 'en'
                  ? 'Restart'
                  : 'Başa Al'}
              </span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
