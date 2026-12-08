/* ============================================================================
   EEENHUB VLSI Studio — Friendly VLSI 101 → Tape-Out Interactive Textbook
   Matches EM Studio's beloved beginner-first interactive textbook experience:
   Everyday Analogy -> Wide Illustrated Figure + Caption -> 1-Click Launch Lab
   Cards (with safe confirmation & book stays open!) -> Bite-Sized Numbered
   Step Cards -> Key Takeaway -> Collapsible Math Drawer -> Quick Check Quiz.
   ============================================================================ */

import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FlaskConical,
  HelpCircle,
  Lightbulb,
  Maximize2,
  PanelLeft,
  PanelRight,
  Play,
  ShieldCheck,
  Sigma,
  X,
  XCircle,
} from 'lucide-react';
import { Language } from '../types/vlsi';
import {
  VLSI_TEXTBOOK_CHAPTERS,
  VlsiChapterDiagramId,
  VlsiTextbookAction,
} from '../data/vlsiTextbook';

export type TextbookViewMode = 'dock-left' | 'dock-right' | 'modal';

interface VlsiTextbookModalProps {
  lang: Language;
  viewMode: TextbookViewMode;
  onChangeViewMode: (mode: TextbookViewMode) => void;
  onClose: () => void;
  onExecuteAction: (action: VlsiTextbookAction) => void;
  justLaunchedActionId?: string | null;
}

const PROGRESS_STORAGE_KEY = 'vlsi_studio_textbook_completed_v2';

// ============================================================================
// WIDE CRISP VECTOR TEXTBOOK FIGURES (viewBox 640x195 — ZERO OVERLAP IN EN/TR)
// ============================================================================

const ChapterDiagram: React.FC<{ diagramId: VlsiChapterDiagramId; lang: Language }> = ({
  diagramId,
  lang,
}) => {
  switch (diagramId) {
    case 'cmos_switch':
      return (
        <svg viewBox="0 0 640 196" className="w-full h-auto block rounded-lg bg-[#0b1020]">
          {/* Left: CMOS Inverter Switch Analogy */}
          <text x="155" y="22" textAnchor="middle" fill="#38bdf8" fontSize="10.5" fontWeight="700" fontFamily="monospace">
            {lang === 'tr' ? '1. CMOS TAHTEREVALLİ ANAHTAR' : '1. CMOS SEE-SAW SWITCHES'}
          </text>
          {/* VDD rail */}
          <text x="155" y="42" textAnchor="middle" fill="#fca5a5" fontSize="10" fontFamily="monospace" fontWeight="700">
            VDD (1.8 V)
          </text>
          <line x1="108" y1="48" x2="202" y2="48" stroke="#f87171" strokeWidth="2.8" />
          <line x1="155" y1="48" x2="155" y2="60" stroke="#f87171" strokeWidth="2.2" />
          {/* PMOS */}
          <rect x="115" y="60" width="80" height="28" rx="6" fill="#7c2d12" stroke="#fb923c" strokeWidth="1.8" />
          <text x="155" y="78" textAnchor="middle" fill="#fed7aa" fontSize="11" fontWeight="800" fontFamily="monospace">
            PMOS ↑
          </text>
          {/* Output node */}
          <line x1="155" y1="88" x2="155" y2="120" stroke="#38bdf8" strokeWidth="2.6" />
          <line x1="155" y1="104" x2="238" y2="104" stroke="#38bdf8" strokeWidth="2.6" />
          <circle cx="155" cy="104" r="4.5" fill="#38bdf8" stroke="#ffffff" strokeWidth="1.2" />
          <text x="246" y="108" fill="#38bdf8" fontSize="12" fontFamily="monospace" fontWeight="800">
            OUT
          </text>
          {/* NMOS */}
          <rect x="115" y="120" width="80" height="28" rx="6" fill="#064e3b" stroke="#34d399" strokeWidth="1.8" />
          <text x="155" y="138" textAnchor="middle" fill="#a7f3d0" fontSize="11" fontWeight="800" fontFamily="monospace">
            NMOS ↓
          </text>
          {/* GND */}
          <line x1="155" y1="148" x2="155" y2="164" stroke="#94a3b8" strokeWidth="2.2" />
          <line x1="125" y1="164" x2="185" y2="164" stroke="#94a3b8" strokeWidth="2.8" />
          <text x="155" y="182" textAnchor="middle" fill="#cbd5e1" fontSize="10" fontFamily="monospace">
            GND (0 V)
          </text>
          {/* Input IN connected to both gates */}
          <line x1="56" y1="104" x2="90" y2="104" stroke="#fbbf24" strokeWidth="2.4" />
          <line x1="90" y1="74" x2="90" y2="134" stroke="#fbbf24" strokeWidth="2.4" />
          <line x1="90" y1="74" x2="115" y2="74" stroke="#fbbf24" strokeWidth="2.4" />
          <line x1="90" y1="134" x2="115" y2="134" stroke="#fbbf24" strokeWidth="2.4" />
          <circle cx="90" cy="104" r="3.5" fill="#fbbf24" />
          <text x="38" y="108" textAnchor="middle" fill="#fbbf24" fontSize="12" fontFamily="monospace" fontWeight="800">
            IN
          </text>

          {/* Divider */}
          <line x1="312" y1="14" x2="312" y2="184" stroke="#475569" strokeOpacity="0.45" strokeDasharray="4 4" />

          {/* Right: MOSFET Physical Cross-Section */}
          <text x="476" y="22" textAnchor="middle" fill="#f97316" fontSize="10.5" fontWeight="700" fontFamily="monospace">
            {lang === 'tr' ? '2. FİZİKSEL NMOS SİLİKON KESİTİ' : '2. PHYSICAL NMOS SILICON CROSS-SECTION'}
          </text>
          {/* P-Substrate */}
          <rect x="336" y="106" width="280" height="66" rx="5" fill="#1e293b" stroke="#475569" strokeWidth="1.4" />
          <text x="476" y="160" textAnchor="middle" fill="#94a3b8" fontSize="10.5" fontFamily="monospace">
            P-Silicon Substrate (Body)
          </text>
          {/* Source N+ & Drain N+ */}
          <rect x="348" y="106" width="60" height="30" rx="4" fill="#059669" stroke="#34d399" strokeWidth="1.5" />
          <text x="378" y="125" textAnchor="middle" fill="#ecfdf5" fontSize="10.5" fontWeight="800" fontFamily="monospace">
            S (N+)
          </text>
          <rect x="544" y="106" width="60" height="30" rx="4" fill="#059669" stroke="#34d399" strokeWidth="1.5" />
          <text x="574" y="125" textAnchor="middle" fill="#ecfdf5" fontSize="10.5" fontWeight="800" fontFamily="monospace">
            D (N+)
          </text>
          {/* Channel */}
          <rect x="408" y="108" width="136" height="10" rx="2" fill="#38bdf8" fillOpacity="0.7" />
          <text x="476" y="135" textAnchor="middle" fill="#7dd3fc" fontSize="10" fontWeight="700" fontFamily="monospace">
            {lang === 'tr' ? 'e⁻ Kanalı (L = 150 nm)' : 'e⁻ Channel (L = 150 nm)'}
          </text>
          {/* Gate Oxide */}
          <rect x="416" y="92" width="120" height="12" fill="#67e8f9" fillOpacity="0.45" stroke="#22d3ee" strokeWidth="1.4" />
          {/* Poly Gate */}
          <rect x="424" y="58" width="104" height="32" rx="4" fill="#dc2626" stroke="#f87171" strokeWidth="1.6" />
          <text x="476" y="78" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="800" fontFamily="monospace">
            Gate (Poly)
          </text>
          <text x="476" y="48" textAnchor="middle" fill="#67e8f9" fontSize="9.5" fontWeight="700" fontFamily="monospace">
            {lang === 'tr' ? 'Cam İnceliğinde SiO₂ (4.1 nm)' : 'Glass-Thin SiO₂ Insulator (4.1 nm)'}
          </text>
          <text x="476" y="187" textAnchor="middle" fill="#94a3b8" fontSize="9.5" fontFamily="monospace">
            {lang === 'tr' ? 'Gate voltajı kanalı temassız AÇAR / KAPATIR' : 'Gate voltage switches the channel ON / OFF touchlessly'}
          </text>
        </svg>
      );

    case 'silicon_masks':
      return (
        <svg viewBox="0 0 640 196" className="w-full h-auto block rounded-lg bg-[#0b1020]">
          <text x="162" y="22" textAnchor="middle" fill="#38bdf8" fontSize="10.5" fontWeight="700" fontFamily="monospace">
            {lang === 'tr' ? '1. KUŞBAKIŞI MASKE KESİŞİMİ = MOSFET' : '1. TOP-DOWN MASK OVERLAP = MOSFET'}
          </text>
          <rect x="26" y="38" width="270" height="62" rx="5" fill="#92400e" fillOpacity="0.28" stroke="#f59e0b" strokeDasharray="5 3" strokeWidth="1.5" />
          <text x="36" y="53" fill="#fbbf24" fontSize="9.5" fontWeight="700" fontFamily="monospace">N-WELL</text>
          <rect x="64" y="58" width="150" height="30" rx="3" fill="#d97706" fillOpacity="0.72" stroke="#fbbf24" strokeWidth="1.4" />
          <text x="256" y="77" textAnchor="middle" fill="#fde68a" fontSize="10.5" fontWeight="800" fontFamily="monospace">PMOS</text>
          <rect x="64" y="118" width="150" height="28" rx="3" fill="#059669" fillOpacity="0.78" stroke="#34d399" strokeWidth="1.4" />
          <text x="256" y="136" textAnchor="middle" fill="#a7f3d0" fontSize="10.5" fontWeight="800" fontFamily="monospace">NMOS</text>
          <rect x="128" y="46" width="22" height="114" rx="3" fill="#dc2626" fillOpacity="0.9" stroke="#fca5a5" strokeWidth="1.5" />
          <text x="139" y="176" textAnchor="middle" fill="#fca5a5" fontSize="9.5" fontWeight="700" fontFamily="monospace">
            POLY GATE (Crosses Both!)
          </text>
          {[78, 186].map((x) => (
            <React.Fragment key={x}>
              <rect x={x} y="67" width="12" height="12" fill="#e2e8f0" stroke="#0f172a" strokeWidth="1.4" />
              <rect x={x} y="126" width="12" height="12" fill="#e2e8f0" stroke="#0f172a" strokeWidth="1.4" />
            </React.Fragment>
          ))}

          <line x1="316" y1="14" x2="316" y2="184" stroke="#475569" strokeOpacity="0.45" strokeDasharray="4 4" />

          <text x="478" y="22" textAnchor="middle" fill="#a855f7" fontSize="10.5" fontWeight="700" fontFamily="monospace">
            {lang === 'tr' ? '2. KALIN GÜÇ HATLARI & AUTO-VIA' : '2. WIDE POWER BUSES & AUTO-VIA'}
          </text>
          <rect x="342" y="44" width="272" height="32" rx="4" fill="#0284c7" fillOpacity="0.72" stroke="#38bdf8" strokeWidth="1.8" />
          <text x="478" y="64" textAnchor="middle" fill="#e0f2fe" fontSize="11" fontFamily="monospace" fontWeight="800">
            VDD Power Rail (Auto-Inherit up to 256λ!)
          </text>
          <rect x="342" y="96" width="132" height="16" rx="2" fill="#0284c7" stroke="#38bdf8" strokeWidth="1.4" />
          <rect x="462" y="97" width="14" height="14" fill="#facc15" stroke="#0f172a" strokeWidth="1.4" />
          <rect x="462" y="96" width="152" height="16" rx="2" fill="#7c3aed" fillOpacity="0.72" stroke="#c4b5fd" strokeWidth="1.4" />
          <text x="404" y="130" textAnchor="middle" fill="#38bdf8" fontSize="9.5" fontFamily="monospace">Metal 1 (3λ)</text>
          <text x="538" y="130" textAnchor="middle" fill="#c4b5fd" fontSize="9.5" fontFamily="monospace">Via12 → Metal 2</text>
          <rect x="348" y="146" width="260" height="30" rx="6" fill="#1e293b" stroke="#475569" />
          <text x="478" y="165" textAnchor="middle" fill="#fbbf24" fontSize="10" fontFamily="monospace" fontWeight="800">
            Shift+Scroll · [ / ] · PgUp / PgDn
          </text>
        </svg>
      );

    case 'drc_lvs':
      return (
        <svg viewBox="0 0 640 196" className="w-full h-auto block rounded-lg bg-[#0b1020]">
          <text x="160" y="22" textAnchor="middle" fill="#f59e0b" fontSize="10.5" fontWeight="700" fontFamily="monospace">
            {lang === 'tr' ? '1. DRC: ÜRETİM MESAFE KURALI' : '1. DRC: FOUNDRY SPACING RULE'}
          </text>
          {/* Fail */}
          <rect x="36" y="46" width="64" height="40" rx="3" fill="#0284c7" stroke="#38bdf8" strokeWidth="1.5" />
          <rect x="106" y="46" width="64" height="40" rx="3" fill="#0284c7" stroke="#38bdf8" strokeWidth="1.5" />
          <rect x="99" y="42" width="8" height="48" fill="#ef4444" fillOpacity="0.65" stroke="#f87171" strokeWidth="1.2" />
          <text x="234" y="62" textAnchor="middle" fill="#f87171" fontSize="11" fontWeight="800" fontFamily="monospace">
            DRC FAIL ✕
          </text>
          <text x="234" y="78" textAnchor="middle" fill="#fca5a5" fontSize="9.5" fontFamily="monospace">
            gap &lt; 3λ (Short!)
          </text>
          {/* Pass */}
          <rect x="36" y="112" width="64" height="40" rx="3" fill="#0284c7" stroke="#38bdf8" strokeWidth="1.5" />
          <rect x="128" y="112" width="64" height="40" rx="3" fill="#0284c7" stroke="#38bdf8" strokeWidth="1.5" />
          <line x1="100" y1="132" x2="128" y2="132" stroke="#34d399" strokeWidth="2" />
          <text x="242" y="128" textAnchor="middle" fill="#34d399" fontSize="11" fontWeight="800" fontFamily="monospace">
            DRC PASS ✓
          </text>
          <text x="242" y="144" textAnchor="middle" fill="#a7f3d0" fontSize="9.5" fontFamily="monospace">
            gap ≥ 3λ (Clean)
          </text>

          <line x1="316" y1="14" x2="316" y2="184" stroke="#475569" strokeOpacity="0.45" strokeDasharray="4 4" />

          <text x="478" y="22" textAnchor="middle" fill="#10b981" fontSize="10.5" fontWeight="700" fontFamily="monospace">
            {lang === 'tr' ? '2. LVS: ŞEMATİK = SİLİKON EŞLEŞMESİ' : '2. LVS: SCHEMATIC = SILICON PROOF'}
          </text>
          <rect x="342" y="48" width="110" height="72" rx="8" fill="#1e1b4b" stroke="#818cf8" strokeWidth="1.6" />
          <text x="397" y="78" textAnchor="middle" fill="#e0e7ff" fontSize="11" fontWeight="800" fontFamily="monospace">
            {lang === 'tr' ? 'Şematik' : 'Schematic'}
          </text>
          <text x="397" y="98" textAnchor="middle" fill="#a5b4fc" fontSize="9.5" fontFamily="monospace">
            M1, M2, Nets
          </text>
          <text x="478" y="92" textAnchor="middle" fill="#fbbf24" fontSize="22" fontWeight="800">
            ⇄
          </text>
          <rect x="504" y="48" width="110" height="72" rx="8" fill="#064e3b" stroke="#34d399" strokeWidth="1.6" />
          <text x="559" y="78" textAnchor="middle" fill="#d1fae5" fontSize="11" fontWeight="800" fontFamily="monospace">
            {lang === 'tr' ? '2B Serim' : '2D Layout'}
          </text>
          <text x="559" y="98" textAnchor="middle" fill="#a7f3d0" fontSize="9.5" fontFamily="monospace">
            Extracted Netlist
          </text>
          <rect x="378" y="138" width="200" height="32" rx="8" fill="#065f46" stroke="#34d399" strokeWidth="1.5" />
          <text x="478" y="159" textAnchor="middle" fill="#ecfdf5" fontSize="11" fontWeight="800" fontFamily="monospace">
            LVS MATCH CLEAN ✓
          </text>
        </svg>
      );

    case 'digital_sram':
      return (
        <svg viewBox="0 0 640 196" className="w-full h-auto block rounded-lg bg-[#0b1020]">
          <text x="160" y="22" textAnchor="middle" fill="#38bdf8" fontSize="10.5" fontWeight="700" fontFamily="monospace">
            {lang === 'tr' ? '1. YAYILIM GECİKMESİ (t_pd)' : '1. PROPAGATION DELAY (t_pd)'}
          </text>
          <polyline points="28,84 82,84 96,48 194,48 208,84 288,84" fill="none" stroke="#38bdf8" strokeWidth="2.5" />
          <text x="34" y="60" fill="#38bdf8" fontSize="10" fontFamily="monospace" fontWeight="800">IN</text>
          <polyline points="28,118 106,118 128,158 228,158 250,118 288,118" fill="none" stroke="#34d399" strokeWidth="2.5" />
          <text x="34" y="150" fill="#34d399" fontSize="10" fontFamily="monospace" fontWeight="800">OUT</text>
          <line x1="89" y1="66" x2="89" y2="140" stroke="#fbbf24" strokeDasharray="3 2" strokeWidth="1.5" />
          <line x1="117" y1="66" x2="117" y2="140" stroke="#fbbf24" strokeDasharray="3 2" strokeWidth="1.5" />
          <text x="198" y="106" textAnchor="middle" fill="#fbbf24" fontSize="10.5" fontFamily="monospace" fontWeight="800">
            ← t_pd ≈ 0.69·R·C
          </text>

          <line x1="316" y1="14" x2="316" y2="184" stroke="#475569" strokeOpacity="0.45" strokeDasharray="4 4" />

          <text x="478" y="22" textAnchor="middle" fill="#10b981" fontSize="10.5" fontWeight="700" fontFamily="monospace">
            {lang === 'tr' ? '2. 6T SRAM ÇAPRAZ BAĞLI BELLEK' : '2. 6T SRAM CROSS-COUPLED LATCH'}
          </text>
          <rect x="416" y="48" width="124" height="36" rx="7" fill="#1e3a8a" stroke="#60a5fa" strokeWidth="1.6" />
          <text x="478" y="71" textAnchor="middle" fill="#dbeafe" fontSize="11" fontWeight="800" fontFamily="monospace">
            INV 1 → Q
          </text>
          <rect x="416" y="114" width="124" height="36" rx="7" fill="#064e3b" stroke="#34d399" strokeWidth="1.6" />
          <text x="478" y="137" textAnchor="middle" fill="#d1fae5" fontSize="11" fontWeight="800" fontFamily="monospace">
            QB ← INV 2
          </text>
          <path d="M540,66 L568,66 L568,132 L540,132" fill="none" stroke="#38bdf8" strokeWidth="2.2" />
          <path d="M416,132 L388,132 L388,66 L416,66" fill="none" stroke="#34d399" strokeWidth="2.2" />
          <line x1="344" y1="98" x2="388" y2="98" stroke="#fbbf24" strokeWidth="2.2" />
          <line x1="568" y1="98" x2="612" y2="98" stroke="#fbbf24" strokeWidth="2.2" />
          <text x="356" y="90" textAnchor="middle" fill="#fbbf24" fontSize="10" fontFamily="monospace" fontWeight="700">BL</text>
          <text x="600" y="90" textAnchor="middle" fill="#fbbf24" fontSize="10" fontFamily="monospace" fontWeight="700">BLB</text>
          <text x="478" y="176" textAnchor="middle" fill="#94a3b8" fontSize="9.5" fontFamily="monospace">
            {lang === 'tr' ? 'Pozitif geri besleme 1 bit veriyi kilitler' : 'Positive feedback locks 1 bit while VDD is ON'}
          </text>
        </svg>
      );

    case 'analog_opamp':
      return (
        <svg viewBox="0 0 640 196" className="w-full h-auto block rounded-lg bg-[#0b1020]">
          <text x="320" y="22" textAnchor="middle" fill="#38bdf8" fontSize="11" fontWeight="700" fontFamily="monospace">
            {lang === 'tr' ? 'İKİ KATLI MİLLER CMOS OP-AMP MİMARİSİ' : 'TWO-STAGE MILLER CMOS OP-AMP ARCHITECTURE'}
          </text>
          {/* Inputs */}
          <line x1="28" y1="88" x2="82" y2="88" stroke="#38bdf8" strokeWidth="2.4" />
          <line x1="28" y1="126" x2="82" y2="126" stroke="#f472b6" strokeWidth="2.4" />
          <text x="50" y="81" textAnchor="middle" fill="#38bdf8" fontSize="10" fontFamily="monospace" fontWeight="800">VIP (+)</text>
          <text x="50" y="119" textAnchor="middle" fill="#f472b6" fontSize="10" fontFamily="monospace" fontWeight="800">VIN (−)</text>

          {/* Stage 1 */}
          <rect x="82" y="64" width="176" height="84" rx="10" fill="#1e1b4b" stroke="#818cf8" strokeWidth="1.8" />
          <text x="170" y="92" textAnchor="middle" fill="#e0e7ff" fontSize="12" fontWeight="800" fontFamily="monospace">
            {lang === 'tr' ? '1. Kat: 5T OTA' : 'Stage 1: 5T OTA'}
          </text>
          <text x="170" y="112" textAnchor="middle" fill="#a5b4fc" fontSize="10" fontFamily="monospace">
            Diff Pair + PMOS Load
          </text>
          <text x="170" y="132" textAnchor="middle" fill="#34d399" fontSize="10.5" fontWeight="800" fontFamily="monospace">
            Gain ≈ +37 dB
          </text>

          {/* V1 Node */}
          <line x1="258" y1="106" x2="366" y2="106" stroke="#38bdf8" strokeWidth="2.6" />
          <circle cx="308" cy="106" r="4" fill="#38bdf8" />
          <text x="308" y="124" textAnchor="middle" fill="#38bdf8" fontSize="10" fontWeight="700" fontFamily="monospace">
            V1
          </text>

          {/* Stage 2 */}
          <rect x="366" y="64" width="176" height="84" rx="10" fill="#064e3b" stroke="#34d399" strokeWidth="1.8" />
          <text x="454" y="92" textAnchor="middle" fill="#ecfdf5" fontSize="12" fontWeight="800" fontFamily="monospace">
            {lang === 'tr' ? '2. Kat: CS Kat' : 'Stage 2: CS Amp'}
          </text>
          <text x="454" y="112" textAnchor="middle" fill="#a7f3d0" fontSize="10" fontFamily="monospace">
            Common-Source Stage
          </text>
          <text x="454" y="132" textAnchor="middle" fill="#fbbf24" fontSize="10.5" fontWeight="800" fontFamily="monospace">
            Total DC &gt; 65 dB
          </text>

          {/* Output */}
          <line x1="542" y1="106" x2="612" y2="106" stroke="#34d399" strokeWidth="2.8" />
          <circle cx="578" cy="106" r="4" fill="#34d399" />
          <text x="598" y="98" textAnchor="middle" fill="#34d399" fontSize="11" fontWeight="800" fontFamily="monospace">
            VOUT
          </text>

          {/* Miller Feedback Bridge */}
          <path d="M308,106 L308,44 L388,44" fill="none" stroke="#fbbf24" strokeWidth="2" />
          <rect x="388" y="34" width="58" height="20" rx="4" fill="#451a03" stroke="#fbbf24" strokeWidth="1.4" />
          <text x="417" y="48" textAnchor="middle" fill="#fde68a" fontSize="9.5" fontWeight="800" fontFamily="monospace">R_Z</text>
          <line x1="446" y1="44" x2="466" y2="44" stroke="#fbbf24" strokeWidth="2" />
          <rect x="466" y="34" width="58" height="20" rx="4" fill="#0c4a6e" stroke="#38bdf8" strokeWidth="1.4" />
          <text x="495" y="48" textAnchor="middle" fill="#bae6fd" fontSize="9.5" fontWeight="800" fontFamily="monospace">C_C</text>
          <path d="M524,44 L578,44 L578,106" fill="none" stroke="#fbbf24" strokeWidth="2" />

          <text x="320" y="176" textAnchor="middle" fill="#fbbf24" fontSize="10" fontFamily="monospace" fontWeight="700">
            {lang === 'tr'
              ? 'Miller C_C + R_Z kutupları ayırır → Faz Payı ≥ 60° (Salınımsız Kararlılık!)'
              : 'Miller C_C + R_Z splits poles → Phase Margin ≥ 60° (Zero Ringing!)'}
          </text>
        </svg>
      );

    case 'pvt_pex_mc':
      return (
        <svg viewBox="0 0 640 196" className="w-full h-auto block rounded-lg bg-[#0b1020]">
          <text x="160" y="22" textAnchor="middle" fill="#f43f5e" fontSize="10.5" fontWeight="700" fontFamily="monospace">
            {lang === 'tr' ? '1. 5-KÖŞE PVT ZARFI (FF / TT / SS)' : '1. 5-CORNER PVT MATRIX (FF / TT / SS)'}
          </text>
          <line x1="42" y1="154" x2="282" y2="154" stroke="#475569" strokeWidth="1.4" />
          <line x1="42" y1="42" x2="42" y2="154" stroke="#475569" strokeWidth="1.4" />
          <path d="M46,52 C110,52 122,148 274,148" fill="none" stroke="#38bdf8" strokeWidth="2.2" />
          <path d="M46,52 C142,52 154,148 274,148" fill="none" stroke="#34d399" strokeWidth="2.6" />
          <path d="M46,52 C174,52 186,148 274,148" fill="none" stroke="#fb7185" strokeWidth="2.2" />
          <text x="90" y="106" fill="#38bdf8" fontSize="10.5" fontFamily="monospace" fontWeight="800">FF</text>
          <text x="150" y="94" fill="#34d399" fontSize="10.5" fontFamily="monospace" fontWeight="800">TT</text>
          <text x="200" y="114" fill="#fb7185" fontSize="10.5" fontFamily="monospace" fontWeight="800">SS</text>
          <text x="160" y="176" textAnchor="middle" fill="#94a3b8" fontSize="9.5" fontFamily="monospace">
            {lang === 'tr' ? 'Proses · ±%10 VDD · −40°C..125°C' : 'Process · ±10% VDD · −40°C..125°C'}
          </text>

          <line x1="316" y1="14" x2="316" y2="184" stroke="#475569" strokeOpacity="0.45" strokeDasharray="4 4" />

          <text x="478" y="22" textAnchor="middle" fill="#a78bfa" fontSize="10.5" fontWeight="700" fontFamily="monospace">
            {lang === 'tr' ? '2. PELGROM MONTE CARLO (V_OS)' : '2. PELGROM MONTE CARLO (V_OS)'}
          </text>
          {[18, 38, 66, 94, 104, 92, 62, 34, 16].map((h, i) => (
            <rect
              key={i}
              x={354 + i * 28}
              y={152 - h}
              width="22"
              height={h}
              rx="3"
              fill="#8b5cf6"
              fillOpacity="0.65"
              stroke="#a78bfa"
              strokeWidth="1.2"
            />
          ))}
          <path d="M348,150 C402,144 432,46 478,46 C524,46 554,144 608,150" fill="none" stroke="#34d399" strokeWidth="2.4" />
          <line x1="478" y1="40" x2="478" y2="152" stroke="#fbbf24" strokeDasharray="4 3" strokeWidth="1.5" />
          <text x="478" y="176" textAnchor="middle" fill="#fbbf24" fontSize="10" fontWeight="800" fontFamily="monospace">
            σ(ΔV_th) = A_VT / √(W · L)
          </text>
        </svg>
      );

    case 'rf_noise':
      return (
        <svg viewBox="0 0 640 196" className="w-full h-auto block rounded-lg bg-[#0b1020]">
          {/* Left: Smith Chart */}
          <text x="148" y="22" textAnchor="middle" fill="#fbbf24" fontSize="10.5" fontWeight="700" fontFamily="monospace">
            {lang === 'tr' ? '1. SMITH DİYAGRAMI (S₁₁)' : '1. SMITH CHART (S₁₁)'}
          </text>
          <circle cx="148" cy="106" r="64" fill="#070d1a" stroke="#475569" strokeWidth="1.6" />
          <line x1="84" y1="106" x2="212" y2="106" stroke="#334155" strokeWidth="1.1" />
          <circle cx="180" cy="106" r="32" fill="none" stroke="#334155" strokeWidth="1.1" />
          <path d="M210,108 Q202,150 162,156 Q126,156 120,122" fill="none" stroke="#fbbf24" strokeWidth="2.6" />
          <circle cx="162" cy="156" r="4.5" fill="#fbbf24" stroke="#ffffff" strokeWidth="1.3" />
          <text x="148" y="185" textAnchor="middle" fill="#fbbf24" fontSize="9.5" fontFamily="monospace">
            f ↑ clockwise (−jX Cap)
          </text>

          <line x1="274" y1="14" x2="274" y2="184" stroke="#475569" strokeOpacity="0.45" strokeDasharray="4 4" />

          {/* Right: Log-Log 1/f + Thermal Noise PSD */}
          <text x="458" y="22" textAnchor="middle" fill="#2dd4bf" fontSize="10.5" fontWeight="700" fontFamily="monospace">
            {lang === 'tr' ? '2. ADJOINT-MNA GÜRÜLTÜ SPEKTRUMU (nV/√Hz)' : '2. ADJOINT-MNA NOISE SPECTRUM (nV/√Hz)'}
          </text>
          <line x1="304" y1="154" x2="612" y2="154" stroke="#475569" strokeWidth="1.4" />
          <line x1="304" y1="42" x2="304" y2="154" stroke="#475569" strokeWidth="1.4" />
          {/* 1/f slope */}
          <line x1="312" y1="50" x2="478" y2="142" stroke="#e879f9" strokeWidth="1.8" strokeDasharray="4 3" />
          {/* Thermal floor */}
          <line x1="312" y1="120" x2="604" y2="120" stroke="#34d399" strokeWidth="1.8" strokeDasharray="4 3" />
          {/* Total PSD */}
          <path d="M312,50 Q404,114 454,118 L604,120" fill="none" stroke="#38bdf8" strokeWidth="2.8" />
          {/* Flicker corner f_c */}
          <line x1="438" y1="44" x2="438" y2="154" stroke="#fbbf24" strokeDasharray="4 3" strokeWidth="1.6" />
          <text x="446" y="60" fill="#fbbf24" fontSize="10" fontFamily="monospace" fontWeight="800">
            f_c (1/f corner)
          </text>
          <text x="334" y="102" fill="#e879f9" fontSize="10" fontWeight="800" fontFamily="monospace">1/f</text>
          <text x="536" y="112" textAnchor="middle" fill="#34d399" fontSize="10" fontWeight="700" fontFamily="monospace">
            4k_BTγ / g_m
          </text>
          <text x="458" y="176" textAnchor="middle" fill="#94a3b8" fontSize="9.5" fontFamily="monospace">
            10 Hz ────────────── Frequency ────────────── 10 GHz
          </text>
        </svg>
      );

    case 'soc_tapeout':
      return (
        <svg viewBox="0 0 640 196" className="w-full h-auto block rounded-lg bg-[#0b1020]">
          <text x="320" y="22" textAnchor="middle" fill="#fbbf24" fontSize="11" fontWeight="700" fontFamily="monospace">
            {lang === 'tr'
              ? 'TAM ÇİP: 4-BIT RISC ALU → GÜÇ HALKASI → ESD PAD → QFN'
              : 'FULL CHIP: 4-BIT RISC ALU → POWER RING → ESD PADS → QFN'}
          </text>
          <rect x="190" y="38" width="260" height="134" rx="8" fill="#0f172a" stroke="#f59e0b" strokeWidth="2.2" />
          {[214, 266, 318, 370].map((x) => (
            <React.Fragment key={x}>
              <rect x={x} y="44" width="32" height="14" rx="2" fill="#d97706" stroke="#fde68a" strokeWidth="1.2" />
              <rect x={x} y="152" width="32" height="14" rx="2" fill="#d97706" stroke="#fde68a" strokeWidth="1.2" />
            </React.Fragment>
          ))}
          <rect x="216" y="66" width="208" height="78" rx="5" fill="none" stroke="#38bdf8" strokeWidth="2.8" strokeDasharray="6 3" />
          <rect x="234" y="76" width="172" height="58" rx="6" fill="#1e1b4b" stroke="#818cf8" strokeWidth="1.8" />
          <text x="320" y="102" textAnchor="middle" fill="#e0e7ff" fontSize="12" fontWeight="800" fontFamily="monospace">
            4-Bit RISC ALU
          </text>
          <text x="320" y="120" textAnchor="middle" fill="#a5b4fc" fontSize="9.5" fontFamily="monospace">
            Hierarchical Sub-Cells
          </text>
          {/* Gold Wirebonds */}
          {[72, 105, 138].map((y, idx) => (
            <React.Fragment key={y}>
              <path d={`M190,${y} Q136,${y} 88,${y + (idx - 1) * 16}`} fill="none" stroke="#fbbf24" strokeWidth="2.2" />
              <path d={`M450,${y} Q504,${y} 552,${y + (idx - 1) * 16}`} fill="none" stroke="#fbbf24" strokeWidth="2.2" />
            </React.Fragment>
          ))}
          <text x="88" y="48" textAnchor="middle" fill="#fde68a" fontSize="10" fontWeight="700" fontFamily="monospace">Gold</text>
          <text x="88" y="172" textAnchor="middle" fill="#fde68a" fontSize="10" fontWeight="700" fontFamily="monospace">Wirebonds</text>
          <text x="552" y="48" textAnchor="middle" fill="#34d399" fontSize="10" fontWeight="700" fontFamily="monospace">Binary GDSII</text>
          <text x="552" y="172" textAnchor="middle" fill="#34d399" fontSize="10" fontWeight="700" fontFamily="monospace">.gds Ready ✓</text>
        </svg>
      );
  }
};

// ============================================================================
// MAIN TEXTBOOK COMPONENT (EM STUDIO QUALITY — DOCK LEFT / DOCK RIGHT / FULL)
// ============================================================================

export const VlsiTextbookModal: React.FC<VlsiTextbookModalProps> = ({
  lang,
  viewMode,
  onChangeViewMode,
  onClose,
  onExecuteAction,
  justLaunchedActionId,
}) => {
  const [chapterIdx, setChapterIdx] = useState<number>(0);
  const [showMath, setShowMath] = useState<boolean>(false);
  const [pickedQuizOpt, setPickedQuizOpt] = useState<Record<string, number>>({});
  const [completedIds, setCompletedIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(PROGRESS_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setShowMath(false);
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
  }, [chapterIdx]);

  const markComplete = (id: string, done: boolean) => {
    setCompletedIds((prev) => {
      const next = done ? Array.from(new Set([...prev, id])) : prev.filter((x) => x !== id);
      try {
        localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const isDocked = viewMode !== 'modal';
  const chapter = VLSI_TEXTBOOK_CHAPTERS[chapterIdx] ?? VLSI_TEXTBOOK_CHAPTERS[0];
  const isDone = completedIds.includes(chapter.id);
  const pickedOpt = pickedQuizOpt[chapter.id] ?? null;
  const options = lang === 'tr' ? chapter.quiz.optionsTr : chapter.quiz.optionsEn;
  const pctDone = Math.round((completedIds.length / VLSI_TEXTBOOK_CHAPTERS.length) * 100);

  const innerContent = (
    <div
      className={
        isDocked
          ? 'flex flex-col h-full min-h-0 overflow-hidden bg-slate-950 text-slate-100'
          : 'w-full max-w-[1080px] h-[92dvh] sm:h-[88dvh] rounded-xl border border-slate-700 shadow-2xl flex flex-col overflow-hidden bg-slate-950 text-slate-100 vlsi-safe-bottom'
      }
    >
      {/* Top Header (EM Studio style with progress bar + Dock Left/Right/Expand switcher) */}
      <div
        className={`${
          isDocked ? 'px-3 py-2' : 'px-5 py-3'
        } border-b border-slate-800 flex items-center justify-between gap-2 shrink-0 bg-gradient-to-r from-rose-950/35 via-slate-900 to-sky-950/35`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`${
              isDocked ? 'w-6 h-6' : 'w-8 h-8'
            } rounded-lg bg-sky-600/20 border border-sky-500/40 flex items-center justify-center shrink-0`}
          >
            <BookOpen className={`${isDocked ? 'w-3.5 h-3.5' : 'w-4 h-4'} text-sky-400`} />
          </div>
          <div className="min-w-0">
            {!isDocked && (
              <div className="text-[10px] font-mono uppercase tracking-widest font-bold text-sky-400">
                EEENHUB VLSI 101 → Tape-Out · Step-by-Step Interactive Guide
              </div>
            )}
            <h2 className={`font-extrabold truncate ${isDocked ? 'text-xs' : 'text-sm sm:text-base'}`}>
              {lang === 'tr'
                ? isDocked
                  ? 'VLSI 101 Ders Kitabı'
                  : 'Sıfırdan Adım Adım VLSI, CMOS & RFIC Ders Kitabı'
                : isDocked
                ? 'VLSI 101 Textbook'
                : 'Zero-to-Pro Step-by-Step VLSI, CMOS & RFIC Textbook'}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Progress bar */}
          <div className="flex items-center gap-1.5 text-[10.5px] font-mono">
            <span className="opacity-75">
              {completedIds.length}/{VLSI_TEXTBOOK_CHAPTERS.length}
            </span>
            <div className={`${isDocked ? 'w-10' : 'w-20'} h-1.5 rounded-full overflow-hidden bg-slate-800`}>
              <div className="h-full bg-emerald-500 transition-all" style={{ width: `${pctDone}%` }} />
            </div>
          </div>

          {isDocked && (
            <button
              type="button"
              onClick={() =>
                onChangeViewMode(viewMode === 'dock-left' ? 'dock-right' : 'dock-left')
              }
              className="px-1.5 py-1 rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 text-[10px] font-semibold inline-flex items-center gap-1 transition"
              title={
                viewMode === 'dock-left'
                  ? lang === 'tr'
                    ? 'Sağa Yasla (Katman Paletini Göster)'
                    : 'Dock Right (Show Layer Palette)'
                  : lang === 'tr'
                  ? 'Sola Yasla (SPICE + Kitap Birlikte)'
                  : 'Dock Left (Show SPICE + Book Together)'
              }
            >
              {viewMode === 'dock-left' ? (
                <PanelRight className="w-3 h-3 text-amber-400" />
              ) : (
                <PanelLeft className="w-3 h-3 text-amber-400" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => onChangeViewMode(isDocked ? 'modal' : 'dock-left')}
            className="px-2 py-1 rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 text-[10.5px] font-semibold inline-flex items-center gap-1 transition"
            title={
              isDocked
                ? lang === 'tr'
                  ? 'Tam Ekran Okuma Moduna Geç'
                  : 'Expand to Full-Screen Reader'
                : lang === 'tr'
                ? 'Canlı Deney İçin Yan Panele Sabitle'
                : 'Dock Side-by-Side With Live Layout'
            }
          >
            {isDocked ? (
              <>
                <Maximize2 className="w-3 h-3 text-sky-400" />
                <span className="hidden sm:inline">{lang === 'tr' ? 'Büyüt' : 'Expand'}</span>
              </>
            ) : (
              <>
                <PanelLeft className="w-3.5 h-3.5 text-sky-400" />
                <span>{lang === 'tr' ? 'Yan Panelde Oku' : 'Dock Side-by-Side'}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-slate-500/20 text-slate-300 hover:text-white"
            title={lang === 'tr' ? 'Kapat' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Compact 01..08 Equal-Width Chapter Strip in Docked Mode (identical to EM Studio!) */}
      {isDocked && (
        <div className="px-2.5 py-1.5 border-b border-slate-800 bg-slate-900/90 flex items-center gap-1 shrink-0">
          {VLSI_TEXTBOOK_CHAPTERS.map((ch, idx) => {
            const active = idx === chapterIdx;
            const done = completedIds.includes(ch.id);
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => setChapterIdx(idx)}
                title={`${ch.number}. ${lang === 'tr' ? ch.titleTr : ch.titleEn}`}
                className={`flex-1 py-1 rounded font-mono text-[10.5px] font-extrabold transition flex items-center justify-center gap-0.5 ${
                  active
                    ? 'bg-sky-600 text-white shadow-sm'
                    : done
                    ? 'bg-emerald-950/70 text-emerald-400 border border-emerald-700/50 hover:bg-emerald-900/60'
                    : 'bg-slate-950 text-slate-400 border border-slate-800 hover:text-slate-200'
                }`}
              >
                {done && !active ? <CheckCircle2 className="w-3 h-3" /> : `0${ch.number}`}
              </button>
            );
          })}
        </div>
      )}

      {/* Main Content Area: Full Mode has Left 268px TOC Sidebar; Docked Mode uses full width */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {!isDocked && (
          <aside className="w-[248px] sm:w-[272px] border-r border-slate-800 bg-slate-900/80 flex flex-col shrink-0 overflow-y-auto p-2.5 gap-1.5">
            <div className="px-2 py-1 text-[10px] font-mono uppercase tracking-wider font-bold opacity-60">
              {lang === 'tr' ? 'Adım Adım 8 Bölüm' : '8 Easy Chapters'}
            </div>
            {VLSI_TEXTBOOK_CHAPTERS.map((ch, idx) => {
              const active = idx === chapterIdx;
              const done = completedIds.includes(ch.id);
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setChapterIdx(idx)}
                  className={`w-full text-left p-2.5 rounded-lg border transition flex items-start gap-2.5 ${
                    active
                      ? 'bg-sky-950/60 border-sky-500/70 shadow-sm'
                      : 'bg-slate-900/50 hover:bg-slate-800 border-slate-800'
                  }`}
                >
                  <div
                    className={`w-6 h-6 rounded-md font-mono text-[11px] font-extrabold flex items-center justify-center shrink-0 mt-0.5 ${
                      done
                        ? 'bg-emerald-600 text-white'
                        : active
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {done ? <CheckCircle2 className="w-3.5 h-3.5" /> : `0${ch.number}`}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1 text-[9.5px] font-mono opacity-65">
                      <span className="truncate">{lang === 'tr' ? ch.levelTagTr : ch.levelTagEn}</span>
                      <span>{ch.readMins}m</span>
                    </div>
                    <div className="font-bold text-[11.5px] leading-snug mt-0.5 line-clamp-2">
                      {lang === 'tr' ? ch.titleTr : ch.titleEn}
                    </div>
                  </div>
                </button>
              );
            })}
          </aside>
        )}

        {/* Friendly Scrollable Reader (Exact EM Studio 8-section hierarchy!) */}
        <div
          ref={scrollBodyRef}
          className={`flex-1 overflow-y-auto ${isDocked ? 'p-3.5 space-y-3.5' : 'p-5 sm:p-7 space-y-5'}`}
        >
          {/* 1. Chapter Hero */}
          <div className="space-y-1">
            <div className="flex items-center flex-wrap gap-1.5 text-[10.5px] font-mono">
              <span className="px-2 py-0.5 rounded bg-sky-600/20 text-sky-400 font-bold border border-sky-500/30">
                {lang === 'tr' ? `BÖLÜM 0${chapter.number}` : `CHAPTER 0${chapter.number}`}
              </span>
              <span className="opacity-70">{lang === 'tr' ? chapter.levelTagTr : chapter.levelTagEn}</span>
              <span className="opacity-40">·</span>
              <span className="inline-flex items-center gap-1 opacity-70">
                <Clock className="w-3 h-3" />
                {chapter.readMins} {lang === 'tr' ? 'dk' : 'min'}
              </span>
              {isDone && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-bold">
                  <CheckCircle2 className="w-3 h-3" />
                  {lang === 'tr' ? 'Tamamlandı' : 'Done'}
                </span>
              )}
            </div>
            <h3 className={`${isDocked ? 'text-base' : 'text-xl sm:text-2xl'} font-extrabold tracking-tight leading-snug`}>
              {lang === 'tr' ? chapter.titleTr : chapter.titleEn}
            </h3>
            <p className={`${isDocked ? 'text-xs' : 'text-sm'} opacity-75 leading-relaxed`}>
              {lang === 'tr' ? chapter.subtitleTr : chapter.subtitleEn}
            </p>
          </div>

          {/* 2. Plain-Language Everyday Analogy Spotlight */}
          <div className={`${isDocked ? 'p-3' : 'p-4'} rounded-xl border border-amber-500/40 bg-amber-950/25 text-amber-50 flex items-start gap-2.5`}>
            <div className="w-7 h-7 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center shrink-0 mt-0.5">
              <Lightbulb className="w-3.5 h-3.5 text-amber-400" />
            </div>
            <div className="space-y-0.5">
              <div className="text-[10px] font-mono uppercase tracking-wider font-bold text-amber-400">
                {lang === 'tr' ? 'En Basit Anlatımla' : 'In Plain Words'} —{' '}
                {lang === 'tr' ? chapter.analogyTitleTr : chapter.analogyTitleEn}
              </div>
              <p className={`${isDocked ? 'text-[12px]' : 'text-[13px]'} leading-relaxed opacity-90`}>
                {lang === 'tr' ? chapter.analogyTr : chapter.analogyEn}
              </p>
            </div>
          </div>

          {/* 3. Crisp Illustrated Figure + Textbook Caption */}
          <figure className={`rounded-xl border border-slate-800 bg-slate-900/70 ${isDocked ? 'p-2' : 'p-3'}`}>
            <ChapterDiagram diagramId={chapter.diagramId} lang={lang} />
            <figcaption className="mt-1.5 text-[11px] opacity-75 leading-relaxed px-1">
              <span className="font-mono font-bold text-sky-400 mr-1">
                {lang === 'tr' ? `Şekil ${chapter.number}.1:` : `Figure ${chapter.number}.1:`}
              </span>
              {lang === 'tr' ? chapter.diagramCaptionTr : chapter.diagramCaptionEn}
            </figcaption>
          </figure>

          {/* 4. Prominent 1-Click Live Lab Sandbox Cards (EM Studio Style! Confirm-protected & Book stays open!) */}
          <div className={`rounded-xl border border-sky-600/50 bg-sky-950/30 ${isDocked ? 'p-3' : 'p-4'} space-y-2`}>
            <div className="flex items-center justify-between gap-1.5 text-[10px] font-mono uppercase tracking-wider font-bold text-sky-400">
              <span className="inline-flex items-center gap-1.5">
                <FlaskConical className="w-3.5 h-3.5" />
                {lang === 'tr'
                  ? 'Hemen Canlı Dene (Kitap Açık Kalır!)'
                  : 'Try It Live (Textbook Stays Open!)'}
              </span>
            </div>
            <div className={`grid grid-cols-1 ${isDocked ? '' : 'sm:grid-cols-2'} gap-2`}>
              {chapter.actions.map((act) => {
                const isExternal = Boolean(act.externalHref);
                const launched = justLaunchedActionId === act.id;
                if (isExternal && act.externalHref) {
                  return (
                    <a
                      key={act.id}
                      href={act.externalHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-left p-2.5 rounded-lg border transition group flex flex-col justify-between gap-1 bg-rose-950/35 hover:bg-rose-950/60 border-rose-500/40 hover:border-rose-400 shadow-sm"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300">
                          {act.badge}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-600 group-hover:bg-rose-500 text-white text-[10px] font-bold transition">
                          <ExternalLink className="w-2.5 h-2.5" />
                          {lang === 'tr' ? 'Yeni Sekme' : 'Open Lab'}
                        </span>
                      </div>
                      <div className="font-bold text-[11.5px] leading-snug text-white">
                        {lang === 'tr' ? act.labelTr : act.labelEn}
                      </div>
                      <p className="text-[10.5px] text-rose-100/80 leading-relaxed">
                        {lang === 'tr' ? act.descTr : act.descEn}
                      </p>
                    </a>
                  );
                }
                return (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => onExecuteAction(act)}
                    className={`text-left p-2.5 rounded-lg border transition group flex flex-col justify-between gap-1 ${
                      launched
                        ? 'border-emerald-500 bg-emerald-950/45'
                        : 'bg-slate-950/85 hover:bg-sky-950/60 border-slate-800 hover:border-sky-400 shadow-sm'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400">
                        {act.badge}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-white text-[10px] font-bold transition ${
                          launched ? 'bg-emerald-600' : 'bg-sky-600 group-hover:bg-sky-500'
                        }`}
                      >
                        {launched ? <CheckCircle2 className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5" />}
                        {launched
                          ? lang === 'tr'
                            ? 'Yüklendi!'
                            : 'Loaded!'
                          : lang === 'tr'
                          ? 'Başlat'
                          : 'Launch'}
                      </span>
                    </div>
                    <div className="font-bold text-[11.5px] leading-snug text-white">
                      {lang === 'tr' ? act.labelTr : act.labelEn}
                    </div>
                    <p className="text-[10.5px] text-slate-300/80 leading-relaxed">
                      {lang === 'tr' ? act.descTr : act.descEn}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 5. Bite-Sized Numbered Step-by-Step Guide Cards */}
          <div className="space-y-2">
            <div className="text-[10px] font-mono uppercase tracking-wider font-bold opacity-65">
              {lang === 'tr' ? 'Adım Adım Ne Yapmalısın?' : 'Step-by-Step Guide'}
            </div>
            {chapter.steps.map((st, idx) => (
              <div
                key={idx}
                className={`${isDocked ? 'p-2.5' : 'p-3.5'} rounded-xl border border-slate-800 bg-slate-900/60 flex items-start gap-2.5`}
              >
                <div className="w-5 h-5 rounded-full bg-sky-600 text-white font-mono text-[11px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                  {idx + 1}
                </div>
                <div className="space-y-0.5">
                  <div className="font-bold text-[12px] leading-snug text-white">
                    {lang === 'tr' ? st.titleTr : st.titleEn}
                  </div>
                  <p className="text-[11.5px] text-slate-300 leading-relaxed">
                    {lang === 'tr' ? st.bodyTr : st.bodyEn}
                  </p>
                </div>
              </div>
            ))}
          </div>

          {/* 5B. Optional Real-Foundry Tape-Out & DFM Survival Notes (Dummy Metal Fill, No-Fill, OPC, Antenna, Seal Ring!) */}
          {chapter.foundryRealities && chapter.foundryRealities.length > 0 && (
            <div className="space-y-2" data-testid="textbook-foundry-realities">
              <div className="text-[10px] font-mono uppercase tracking-wider font-bold text-cyan-400">
                {lang === 'tr'
                  ? 'Gerçek Fabrika & Tape-Out İncelikleri (DFM)'
                  : 'Real Foundry & Tape-Out Subtleties (DFM)'}
              </div>
              <div className="grid grid-cols-1 gap-2">
                {chapter.foundryRealities.map((item, idx) => (
                  <div
                    key={idx}
                    className={`${isDocked ? 'p-2.5' : 'p-3.5'} rounded-xl border border-cyan-500/35 bg-cyan-950/20 space-y-1`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-bold text-[12px] text-white leading-snug">
                        {lang === 'tr' ? item.titleTr : item.titleEn}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 font-mono text-[9px] font-bold text-cyan-200 shrink-0">
                        {item.badge}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      {lang === 'tr' ? item.bodyTr : item.bodyEn}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 6. One-Sentence Key Takeaway */}
          <div className="p-3 rounded-xl border border-emerald-500/45 bg-emerald-950/30 flex items-start gap-2.5 text-[11.5px] leading-relaxed text-emerald-50">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-extrabold text-emerald-300 mr-1">
                {lang === 'tr' ? 'Tek Cümlelik Özet:' : 'Key Takeaway:'}
              </span>
              {lang === 'tr' ? chapter.keyTakeawayTr : chapter.keyTakeawayEn}
            </div>
          </div>

          {/* 7. Optional Collapsible University Equations Drawer */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowMath((v) => !v)}
              className="w-full px-3 py-2 flex items-center justify-between text-xs font-semibold hover:bg-slate-500/10 transition"
            >
              <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] opacity-85">
                <Sigma className="w-3.5 h-3.5 text-sky-400" />
                {lang === 'tr' ? 'Formülleri Göster (İsteğe Bağlı)' : 'Show University Equations (Optional)'}
              </span>
              {showMath ? <ChevronUp className="w-3.5 h-3.5 opacity-60" /> : <ChevronDown className="w-3.5 h-3.5 opacity-60" />}
            </button>
            {showMath && (
              <div className="px-3 pb-3 pt-1 space-y-2 border-t border-slate-800">
                {chapter.formulas.map((f, i) => (
                  <div key={i} className="p-2.5 rounded-lg border border-slate-800 bg-slate-950/85">
                    <div className="text-[10px] font-semibold text-slate-300">
                      {lang === 'tr' ? f.labelTr : f.labelEn}
                    </div>
                    <div className="font-mono text-[11.5px] font-bold text-sky-400 mt-0.5 overflow-x-auto">
                      {f.equation}
                    </div>
                    <div className="text-[10.5px] text-slate-400 mt-0.5 leading-relaxed">
                      {lang === 'tr' ? f.meaningTr : f.meaningEn}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 8. Friendly Quick Check Quiz */}
          <div className={`rounded-xl border border-slate-800 bg-slate-900/70 ${isDocked ? 'p-3' : 'p-4'} space-y-2`}>
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider font-bold text-emerald-400">
              <HelpCircle className="w-3.5 h-3.5" />
              {lang === 'tr' ? `Bölüm ${chapter.number} Hızlı Kontrol` : `Chapter ${chapter.number} Quick Check`}
            </div>
            <p className="font-bold text-[12px] leading-snug text-white">
              {lang === 'tr' ? chapter.quiz.questionTr : chapter.quiz.questionEn}
            </p>
            <div className="grid grid-cols-1 gap-1.5">
              {options.map((opt, idx) => {
                const isPicked = pickedOpt === idx;
                const isCorrect = idx === chapter.quiz.correctIdx;
                let cls = 'bg-slate-950/70 hover:bg-slate-800 border-slate-800 text-slate-200';
                if (pickedOpt !== null) {
                  if (isCorrect) {
                    cls = 'bg-emerald-950/60 border-emerald-500 text-emerald-200 font-semibold';
                  } else if (isPicked && !isCorrect) {
                    cls = 'bg-red-950/60 border-red-500 text-red-200';
                  }
                }
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setPickedQuizOpt((prev) => ({ ...prev, [chapter.id]: idx }));
                      if (idx === chapter.quiz.correctIdx) {
                        markComplete(chapter.id, true);
                      }
                    }}
                    className={`text-left px-2.5 py-2 rounded-lg border text-[11.5px] flex items-center justify-between gap-2 transition ${cls}`}
                  >
                    <span>{opt}</span>
                    {pickedOpt !== null && isCorrect && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    )}
                    {pickedOpt !== null && isPicked && !isCorrect && (
                      <XCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
            {pickedOpt !== null && (
              <div
                className={`p-2.5 rounded-lg text-[11.5px] leading-relaxed border ${
                  pickedOpt === chapter.quiz.correctIdx
                    ? 'bg-emerald-950/40 border-emerald-700 text-emerald-200'
                    : 'bg-amber-950/40 border-amber-700 text-amber-200'
                }`}
              >
                {lang === 'tr' ? chapter.quiz.explainTr : chapter.quiz.explainEn}
              </div>
            )}
          </div>

          <p className="text-[10px] opacity-55 leading-relaxed pt-1 border-t border-slate-800">
            {lang === 'tr'
              ? 'EEENHUB Açık VLSI Mühendislik Ders Kitabı — Eğitim ve tasarım amaçlıdır.'
              : 'EEENHUB Open VLSI Engineering Textbook — For education and IC design learning.'}
          </p>
        </div>
      </div>

      {/* Sticky Chapter Footer Navigation (EM Studio exact style!) */}
      <div
        className={`${
          isDocked ? 'px-3 py-2' : 'px-5 py-2.5'
        } border-t border-slate-800 bg-slate-900 flex items-center justify-between gap-1.5 shrink-0 text-[11.5px]`}
      >
        <button
          type="button"
          disabled={chapterIdx === 0}
          onClick={() => setChapterIdx((i) => Math.max(0, i - 1))}
          className="px-2.5 py-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 font-semibold inline-flex items-center gap-1 disabled:opacity-35 transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          {lang === 'tr' ? 'Önceki' : 'Prev'}
        </button>

        <button
          type="button"
          onClick={() => markComplete(chapter.id, !isDone)}
          className={`px-2.5 py-1 rounded-lg border font-semibold inline-flex items-center gap-1 transition ${
            isDone
              ? 'bg-emerald-600/20 border-emerald-500/60 text-emerald-400'
              : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          {isDone ? (lang === 'tr' ? 'Bitti' : 'Done') : lang === 'tr' ? 'Bitir' : 'Complete'}
        </button>

        {chapterIdx < VLSI_TEXTBOOK_CHAPTERS.length - 1 ? (
          <button
            type="button"
            onClick={() => setChapterIdx((i) => Math.min(VLSI_TEXTBOOK_CHAPTERS.length - 1, i + 1))}
            className="px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold inline-flex items-center gap-1 shadow-sm transition"
          >
            {lang === 'tr' ? `Bölüm ${chapterIdx + 2}` : `Ch ${chapterIdx + 2}`}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold inline-flex items-center gap-1 shadow-sm transition"
          >
            {lang === 'tr' ? 'Kapat' : 'Done'}
            <CheckCircle2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );

  if (isDocked) {
    return (
      <aside
        className={`${
          viewMode === 'dock-left'
            ? 'w-[390px] xl:w-[415px] border-r'
            : 'w-[425px] xl:w-[450px] border-l'
        } border-slate-800 flex flex-col shrink-0 z-20 shadow-2xl h-full min-h-0`}
      >
        {innerContent}
      </aside>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
      {innerContent}
    </div>
  );
};
