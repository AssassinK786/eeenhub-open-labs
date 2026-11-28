/* ============================================================================
   EEENHUB EM & RF Studio — Friendly EM 101 → Pro Interactive Textbook Modal
   - Beginner-first flow: Everyday Analogy -> Illustrated Figure -> 1-Click Live
     101 Sandbox -> Short Numbered Steps -> Key Takeaway -> Collapsible Math
     Drawer (Optional) -> Friendly Self-Check Quiz
   - Full EN / TR bilingual support & 100% Layer-Safe Theme compatibility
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
  FlaskConical,
  HelpCircle,
  Lightbulb,
  Maximize2,
  PanelRight,
  Play,
  ShieldCheck,
  Sigma,
  X,
  XCircle,
} from 'lucide-react';
import { TEXTBOOK_CHAPTERS, TextbookDiagramId } from '../data/textbook';
import { LangMode, ThemeMode } from '../types/em';

const PROGRESS_STORAGE_KEY = 'eeenhub-em-textbook-done-v2';

interface TextbookModalProps {
  isOpen: boolean;
  mode: 'docked' | 'full';
  chapterIdx: number;
  onChangeChapter: (idx: number) => void;
  onToggleMode: () => void;
  onClose: () => void;
  onLaunchLab: (presetId: string) => void;
  theme: ThemeMode;
  lang: LangMode;
}

/* ============================================================================
   CUSTOM VECTOR TEXTBOOK DIAGRAMS (1 crystal-clear SVG per chapter!)
   ============================================================================ */
const ChapterDiagram: React.FC<{ diagramId: TextbookDiagramId; isLight: boolean; lang: LangMode }> = ({
  diagramId,
  isLight,
  lang,
}) => {
  const bg = isLight ? '#f8fafc' : '#0b1020';
  const strokeMain = isLight ? '#334155' : '#94a3b8';
  const textMain = isLight ? '#0f172a' : '#e2e8f0';
  const textMuted = isLight ? '#475569' : '#94a3b8';

  /* Chapter 1: EM 101 Pond Ripple (Red = + Peak, Blue = - Valley, λ distance) */
  if (diagramId === 'em101-ripple') {
    return (
      <svg viewBox="0 0 680 212" className="w-full h-auto block rounded-lg" style={{ background: bg }}>
        {/* Left: Concentric ripple source */}
        <text x="170" y="22" textAnchor="middle" fill="#38bdf8" fontSize="10.5" fontWeight="700" fontFamily="monospace">
          {lang === 'tr' ? '1. TEK VERİCİDEN YAYILAN DALGALAR' : '1. RIPPLES FROM ONE TRANSMITTER'}
        </text>
        <g transform="translate(170, 114)">
          <circle r="72" fill="none" stroke="#ef4444" strokeOpacity="0.45" strokeWidth="5" />
          <circle r="58" fill="none" stroke="#0ea5e9" strokeOpacity="0.60" strokeWidth="5" />
          <circle r="44" fill="none" stroke="#ef4444" strokeOpacity="0.78" strokeWidth="5.5" />
          <circle r="30" fill="none" stroke="#0ea5e9" strokeOpacity="0.88" strokeWidth="5.5" />
          <circle r="16" fill="none" stroke="#ef4444" strokeWidth="5" />
          <circle r="7" fill="#ffffff" stroke="#ef4444" strokeWidth="2.5" />
          <text x="0" y="3" textAnchor="middle" fill="#b91c1c" fontSize="7.5" fontWeight="800" fontFamily="monospace">
            TX
          </text>
        </g>
        <text x="170" y="203" textAnchor="middle" fill={textMuted} fontSize="9.5" fontFamily="monospace">
          {lang === 'tr' ? 'Kırmızı = Tepe (+) · Mavi = Çukur (−)' : 'Red = Peak (+) · Blue = Valley (−)'}
        </text>

        {/* Divider */}
        <line x1="340" y1="14" x2="340" y2="198" stroke={strokeMain} strokeOpacity="0.35" strokeDasharray="4 4" />

        {/* Right: Low Frequency vs High Frequency Wavelength comparison (zero overlap!) */}
        <text x="510" y="22" textAnchor="middle" fill="#f97316" fontSize="10.5" fontWeight="700" fontFamily="monospace">
          {lang === 'tr' ? '2. FREKANS ARTTIKÇA DALGA KISALIR' : '2. HIGHER FREQUENCY = SHORTER WAVE'}
        </text>

        {/* Row 1: Slow wave (Long lambda) */}
        <text x="364" y="45" fill="#38bdf8" fontSize="9.5" fontWeight="700" fontFamily="monospace">
          {lang === 'tr' ? 'Düşük f₀ (Yavaş) → Uzun λ' : 'Low f₀ (Slow) → Long λ'}
        </text>
        <path
          d="M 366 76 Q 402 48 438 76 T 510 76 T 582 76 T 654 76"
          fill="none"
          stroke="#38bdf8"
          strokeWidth="2.6"
        />
        <line x1="402" y1="98" x2="546" y2="98" stroke="#fbbf24" strokeWidth="1.6" />
        <line x1="402" y1="93" x2="402" y2="103" stroke="#fbbf24" strokeWidth="1.6" />
        <line x1="546" y1="93" x2="546" y2="103" stroke="#fbbf24" strokeWidth="1.6" />
        <text x="474" y="111" textAnchor="middle" fill="#fbbf24" fontSize="9" fontWeight="800" fontFamily="monospace">
          1 λ (Long)
        </text>

        {/* Row 2: Fast wave (Short lambda) */}
        <text x="364" y="133" fill="#f97316" fontSize="9.5" fontWeight="700" fontFamily="monospace">
          {lang === 'tr' ? 'Yüksek f₀ (Hızlı) → Kısa λ' : 'High f₀ (Fast) → Short λ'}
        </text>
        <path
          d="M 366 158 Q 384 134 402 158 T 438 158 T 474 158 T 510 158 T 546 158 T 582 158 T 618 158 T 654 158"
          fill="none"
          stroke="#f97316"
          strokeWidth="2.6"
        />
        <line x1="384" y1="178" x2="456" y2="178" stroke="#10b981" strokeWidth="1.6" />
        <line x1="384" y1="173" x2="384" y2="183" stroke="#10b981" strokeWidth="1.6" />
        <line x1="456" y1="173" x2="456" y2="183" stroke="#10b981" strokeWidth="1.6" />
        <text x="420" y="191" textAnchor="middle" fill="#10b981" fontSize="9" fontWeight="800" fontFamily="monospace">
          1 λ (Short)
        </text>
        <text x="510" y="206" textAnchor="middle" fill={textMuted} fontSize="9" fontFamily="monospace">
          {lang === 'tr' ? 'Üstteki f₀ sürgüsünü oynatıp canlı gör!' : 'Slide f₀ at the top to see this live!'}
        </text>
      </svg>
    );
  }

  /* Chapter 2: EM 101 Metal Mirror (Reflects) vs Glass / FR-4 (Slows & Shrinks) */
  if (diagramId === 'em101-mirror-glass') {
    return (
      <svg viewBox="0 0 680 198" className="w-full h-auto block rounded-lg" style={{ background: bg }}>
        {/* Left: Metal Mirror */}
        <text x="170" y="22" textAnchor="middle" fill="#f59e0b" fontSize="10.5" fontWeight="700" fontFamily="monospace">
          {lang === 'tr' ? '1. METAL (PEC / BAKIR) = AYNA & KALKAN' : '1. METAL (PEC / COPPER) = MIRROR & SHIELD'}
        </text>
        {/* Incoming arrows */}
        {[72, 104, 136].map((y) => (
          <g key={y}>
            <line x1="30" y1={y} x2="152" y2={y} stroke="#38bdf8" strokeWidth="2.2" />
            <polygon points={`156,${y} 148,${y - 4} 148,${y + 4}`} fill="#38bdf8" />
          </g>
        ))}
        {/* Bounced arrows */}
        <line x1="150" y1="88" x2="46" y2="88" stroke="#f97316" strokeWidth="2" strokeDasharray="4 3" />
        <polygon points="42,88 50,84 50,92" fill="#f97316" />
        <text x="92" y="54" textAnchor="middle" fill="#f97316" fontSize="9" fontWeight="700" fontFamily="monospace">
          {lang === 'tr' ? '← Yansır (Bounces Back)' : '← Bounces Back!'}
        </text>
        {/* Solid Metal Wall */}
        <rect x="164" y="42" width="22" height="122" rx="3" fill="#d97706" stroke="#fbbf24" strokeWidth="1.6" />
        <text x="175" y="106" textAnchor="middle" fill="#ffffff" fontSize="8.5" fontWeight="800" fontFamily="monospace" transform="rotate(-90 175 106)">
          METAL WALL
        </text>
        {/* Dark Shadow behind metal */}
        <rect x="192" y="48" width="124" height="110" rx="4" fill="#0f172a" fillOpacity="0.55" stroke={strokeMain} strokeOpacity="0.3" strokeDasharray="4 3" />
        <text x="254" y="100" textAnchor="middle" fill={textMuted} fontSize="10" fontWeight="700" fontFamily="monospace">
          {lang === 'tr' ? 'SİNYAL GÖLGESİ' : 'QUIET SHADOW'}
        </text>
        <text x="254" y="116" textAnchor="middle" fill={textMuted} fontSize="8.5" fontFamily="monospace">
          (No wave enters)
        </text>

        <line x1="340" y1="14" x2="340" y2="184" stroke={strokeMain} strokeOpacity="0.35" strokeDasharray="4 4" />

        {/* Right: Glass / FR-4 Slowing & Shrinking */}
        <text x="510" y="22" textAnchor="middle" fill="#10b981" fontSize="10.5" fontWeight="700" fontFamily="monospace">
          {lang === 'tr' ? '2. CAM / FR-4 (εr > 1) = YAVAŞLATIR & KÜÇÜLTÜR' : '2. GLASS / FR-4 (εr > 1) = SLOWS & SHRINKS'}
        </text>
        <rect x="360" y="44" width="110" height="118" fill="#64748b" fillOpacity="0.08" stroke={strokeMain} strokeOpacity="0.3" />
        <rect x="470" y="44" width="186" height="118" fill="#10b981" fillOpacity="0.24" stroke="#10b981" strokeWidth="1.5" />
        <text x="415" y="60" textAnchor="middle" fill={textMain} fontSize="9.5" fontWeight="700" fontFamily="monospace">
          Air (Fast)
        </text>
        <text x="563" y="60" textAnchor="middle" fill="#10b981" fontSize="9.5" fontWeight="700" fontFamily="monospace">
          FR-4 / Glass (Slow!)
        </text>
        <path
          d="M 366 108 Q 392 70 418 108 T 470 108 Q 483 74 496 108 T 522 108 T 548 108 T 574 108 T 600 108 T 626 108 T 652 108"
          fill="none"
          stroke="#f97316"
          strokeWidth="2.6"
        />
        <text x="510" y="185" textAnchor="middle" fill={textMuted} fontSize="8.8" fontFamily="monospace">
          {lang === 'tr' ? 'FR-4 içinde λ ~2× kısalır → PCB anteni yarı boy!' : 'In FR-4, λ shrinks ~2× → half-size PCB antenna!'}
        </text>
      </svg>
    );
  }

  /* Chapter 3: GND & Ports */
  if (diagramId === 'gnd-ports') {
    return (
      <svg viewBox="0 0 680 212" className="w-full h-auto block rounded-lg" style={{ background: bg }}>
        <text x="172" y="22" textAnchor="middle" fill="#38bdf8" fontSize="10" fontWeight="700" fontFamily="monospace">
          {lang === 'tr' ? '1. PLANAR PCB (Bakır İz + Alt GND + PEC Via)' : '1. PLANAR PCB (Cu Trace + Bottom GND + PEC Via)'}
        </text>
        <rect x="20" y="92" width="304" height="44" rx="4" fill="#10b981" fillOpacity="0.24" stroke="#10b981" strokeWidth="1.5" />
        <rect x="20" y="136" width="304" height="15" rx="2" fill="#f59e0b" fillOpacity="0.88" stroke="#fbbf24" strokeWidth="1.2" />
        <text x="172" y="147" textAnchor="middle" fill="#1e1b08" fontSize="9.5" fontWeight="800" fontFamily="monospace">
          BOTTOM GND PLANE (V = 0 V Floor)
        </text>
        <rect x="44" y="76" width="160" height="16" rx="2" fill="#ea580c" stroke="#fb923c" strokeWidth="1.5" />
        <text x="124" y="88" textAnchor="middle" fill="#ffffff" fontSize="9.5" fontWeight="700" fontFamily="monospace">
          Cu Trace (RF Signal)
        </text>
        {[106, 192].map((x) => (
          <g key={x}>
            <line x1={x} y1="95" x2={x} y2="132" stroke="#38bdf8" strokeWidth="1.4" />
            <polygon points={`${x},134 ${x - 3},128 ${x + 3},128`} fill="#38bdf8" />
          </g>
        ))}
        <text x="150" y="112" textAnchor="middle" fill="#10b981" fontSize="9.5" fontWeight="700" fontFamily="monospace">
          FR-4 / Rogers
        </text>
        <text x="150" y="125" textAnchor="middle" fill="#10b981" fontSize="8.5" fontFamily="monospace">
          (εr=4.4, h=1.6mm)
        </text>
        <line x1="68" y1="92" x2="68" y2="136" stroke="#ef4444" strokeWidth="3" strokeDasharray="4 2" />
        <circle cx="68" cy="114" r="11" fill="#ef4444" stroke="#ffffff" strokeWidth="1.5" />
        <text x="68" y="118" textAnchor="middle" fill="#ffffff" fontSize="9.5" fontWeight="800" fontFamily="monospace">
          P1
        </text>
        <text x="68" y="61" textAnchor="middle" fill="#f87171" fontSize="9" fontWeight="700" fontFamily="monospace">
          Port 1 (TX 50 Ω)
        </text>
        <line x1="68" y1="65" x2="68" y2="75" stroke="#f87171" strokeWidth="1.2" />
        <rect x="256" y="76" width="28" height="60" rx="2" fill="#d97706" stroke="#fde047" strokeWidth="1.8" />
        <text x="270" y="109" textAnchor="middle" fill="#ffffff" fontSize="8.5" fontWeight="800" fontFamily="monospace">
          VIA
        </text>
        <text x="270" y="61" textAnchor="middle" fill="#fbbf24" fontSize="9" fontWeight="700" fontFamily="monospace">
          PEC/GND (V=0)
        </text>
        <line x1="270" y1="65" x2="270" y2="75" stroke="#fbbf24" strokeWidth="1.2" />
        <text x="172" y="174" textAnchor="middle" fill={textMuted} fontSize="9" fontFamily="monospace">
          {lang === 'tr' ? 'Cu Trace = sinyal · PEC/GND = alt GND’ye via' : 'Cu Trace = signal · PEC/GND = via to GND'}
        </text>
        <line x1="340" y1="14" x2="340" y2="196" stroke={strokeMain} strokeOpacity="0.35" strokeDasharray="4 4" />
        <text x="510" y="22" textAnchor="middle" fill="#a855f7" fontSize="10" fontWeight="700" fontFamily="monospace">
          {lang === 'tr' ? '2. SERBEST UZAY / IOT (Kart GND + Keepout)' : '2. FREE-SPACE / IOT (GND Pour + Keepout)'}
        </text>
        <rect x="364" y="48" width="292" height="104" rx="6" fill="#10b981" fillOpacity="0.18" stroke="#10b981" strokeWidth="1.5" />
        <rect x="372" y="56" width="132" height="88" rx="3" fill="#ea580c" fillOpacity="0.82" stroke="#fb923c" strokeWidth="1.5" />
        <text x="438" y="96" textAnchor="middle" fill="#ffffff" fontSize="10" fontWeight="800" fontFamily="monospace">
          BOARD GND POUR
        </text>
        <text x="438" y="112" textAnchor="middle" fill="#fed7aa" fontSize="8.5" fontFamily="monospace">
          (MCU / Shield / Cu)
        </text>
        <rect x="514" y="56" width="134" height="88" rx="3" fill="none" stroke="#38bdf8" strokeWidth="1.3" strokeDasharray="5 3" />
        <text x="581" y="138" textAnchor="middle" fill="#38bdf8" fontSize="8.5" fontWeight="700" fontFamily="monospace">
          KEEPOUT (NO GND!)
        </text>
        <rect x="504" y="66" width="94" height="8" fill="#fb923c" />
        <rect x="590" y="66" width="8" height="48" fill="#fb923c" />
        <rect x="526" y="74" width="8" height="22" fill="#fb923c" />
        <circle cx="517" cy="96" r="10" fill="#ef4444" stroke="#ffffff" strokeWidth="1.5" />
        <text x="517" y="100" textAnchor="middle" fill="#ffffff" fontSize="9" fontWeight="800" fontFamily="monospace">
          P1
        </text>
        <text x="510" y="174" textAnchor="middle" fill={textMuted} fontSize="9" fontFamily="monospace">
          {lang === 'tr' ? 'P1 besleme aralığını sürer · Kısa kol GND’ye gider' : 'P1 excites feed gap · Shorting leg ties to GND'}
        </text>
      </svg>
    );
  }

  /* Chapter 4: S11 / S21 & Smith Chart */
  if (diagramId === 's-params-smith') {
    return (
      <svg viewBox="0 0 680 195" className="w-full h-auto block rounded-lg" style={{ background: bg }}>
        <text x="190" y="22" textAnchor="middle" fill="#38bdf8" fontSize="10.5" fontWeight="700" fontFamily="monospace">
          {lang === 'tr' ? 'VNA: S11 (Yankı) & S21 (Geçen Sinyal)' : 'VNA: S11 (Echo) & S21 (Passed Signal)'}
        </text>
        <rect x="128" y="62" width="128" height="68" rx="8" fill="#6366f1" fillOpacity="0.22" stroke="#818cf8" strokeWidth="1.8" />
        <text x="192" y="93" textAnchor="middle" fill={textMain} fontSize="11" fontWeight="800" fontFamily="monospace">
          ANTENNA / PCB
        </text>
        <text x="192" y="110" textAnchor="middle" fill={textMuted} fontSize="9" fontFamily="monospace">
          Your Circuit (DUT)
        </text>
        <line x1="28" y1="84" x2="120" y2="84" stroke="#38bdf8" strokeWidth="2.4" />
        <polygon points="124,84 115,79 115,89" fill="#38bdf8" />
        <text x="74" y="76" textAnchor="middle" fill="#38bdf8" fontSize="9.5" fontWeight="700" fontFamily="monospace">
          TX In (P1)
        </text>
        <line x1="120" y1="110" x2="32" y2="110" stroke="#f97316" strokeWidth="2.4" />
        <polygon points="28,110 37,105 37,115" fill="#f97316" />
        <text x="74" y="126" textAnchor="middle" fill="#f97316" fontSize="9.5" fontWeight="700" fontFamily="monospace">
          Echo = S₁₁
        </text>
        <line x1="262" y1="96" x2="350" y2="96" stroke="#10b981" strokeWidth="2.4" />
        <polygon points="354,96 345,91 345,101" fill="#10b981" />
        <text x="308" y="86" textAnchor="middle" fill="#10b981" fontSize="9.5" fontWeight="700" fontFamily="monospace">
          Through = S₂₁
        </text>
        <text x="308" y="114" textAnchor="middle" fill={textMuted} fontSize="9" fontFamily="monospace">
          RX 50 Ω (P2)
        </text>
        <text x="190" y="168" textAnchor="middle" fill="#10b981" fontSize="10" fontWeight="700" fontFamily="monospace">
          S₁₁ ≤ −10 dB → ≥ 90% Power Accepted!
        </text>

        <text x="530" y="22" textAnchor="middle" fill="#a855f7" fontSize="10.5" fontWeight="700" fontFamily="monospace">
          {lang === 'tr' ? 'SMITH HEDEF TAHTASI (50 Ω)' : 'SMITH CHART DARTBOARD (50 Ω)'}
        </text>
        <g transform="translate(530, 108)">
          <circle r="70" fill="none" stroke={strokeMain} strokeWidth="1.5" />
          <circle cx="35" cy="0" r="35" fill="none" stroke={strokeMain} strokeOpacity="0.4" strokeWidth="1" />
          <line x1="-70" y1="0" x2="70" y2="0" stroke={strokeMain} strokeOpacity="0.55" strokeWidth="1" />
          <circle r="24" fill="#10b981" fillOpacity="0.14" stroke="#10b981" strokeWidth="1.2" strokeDasharray="3 2" />
          <circle cx="0" cy="0" r="5" fill="#10b981" stroke="#ffffff" strokeWidth="1.3" />
          <text x="0" y="-38" textAnchor="middle" fill="#38bdf8" fontSize="9" fontWeight="700" fontFamily="monospace">
            +jX (Inductive)
          </text>
          <text x="0" y="46" textAnchor="middle" fill="#f97316" fontSize="9" fontWeight="700" fontFamily="monospace">
            −jX (Capacitive)
          </text>
          <text x="9" y="-9" fill="#10b981" fontSize="9" fontWeight="800" fontFamily="monospace">
            50 Ω Goal
          </text>
        </g>
      </svg>
    );
  }

  /* Chapter 5: ESP32 IFA Keepout */
  if (diagramId === 'iot-ifa-keepout') {
    return (
      <svg viewBox="0 0 680 195" className="w-full h-auto block rounded-lg" style={{ background: bg }}>
        <text x="170" y="22" textAnchor="middle" fill="#10b981" fontSize="10.5" fontWeight="700" fontFamily="monospace">
          {lang === 'tr' ? '✓ DOĞRU: Temiz Keepout (Güçlü Işıma)' : '✓ GOOD: Clean Keepout (Strong Signal)'}
        </text>
        <rect x="26" y="40" width="286" height="126" rx="6" fill="#10b981" fillOpacity="0.18" stroke="#10b981" strokeWidth="1.5" />
        <rect x="34" y="48" width="128" height="110" rx="3" fill="#ea580c" fillOpacity="0.82" stroke="#fb923c" strokeWidth="1.4" />
        <text x="98" y="106" textAnchor="middle" fill="#ffffff" fontSize="10" fontWeight="800" fontFamily="monospace">
          ESP32 / GND
        </text>
        <rect x="162" y="64" width="106" height="9" fill="#fb923c" />
        <rect x="259" y="64" width="9" height="60" fill="#fb923c" />
        <rect x="190" y="73" width="9" height="30" fill="#fb923c" />
        <circle cx="194" cy="108" r="7" fill="#ef4444" stroke="#ffffff" strokeWidth="1.3" />
        <text x="194" y="111" textAnchor="middle" fill="#fff" fontSize="7.5" fontWeight="800">
          RF
        </text>
        <path d="M 278 72 Q 294 96 278 122" fill="none" stroke="#38bdf8" strokeWidth="2.2" />
        <path d="M 290 62 Q 312 96 290 132" fill="none" stroke="#38bdf8" strokeOpacity="0.65" strokeWidth="2" />
        <text x="234" y="152" textAnchor="middle" fill="#38bdf8" fontSize="8.5" fontWeight="700" fontFamily="monospace">
          COPPER-FREE KEEPOUT
        </text>

        <text x="510" y="22" textAnchor="middle" fill="#ef4444" fontSize="10.5" fontWeight="700" fontFamily="monospace">
          {lang === 'tr' ? '✕ HATA: Anten Altına GND (Işıma Ölür!)' : '✕ MISTAKE: GND Under Antenna (Dead!)'}
        </text>
        <rect x="364" y="40" width="286" height="126" rx="6" fill="#10b981" fillOpacity="0.18" stroke="#ef4444" strokeWidth="1.5" />
        <rect x="372" y="48" width="270" height="110" rx="3" fill="#dc2626" fillOpacity="0.32" stroke="#ef4444" strokeWidth="1.4" strokeDasharray="4 3" />
        <rect x="372" y="48" width="128" height="110" rx="3" fill="#ea580c" fillOpacity="0.78" />
        <rect x="500" y="64" width="106" height="9" fill="#fb923c" />
        <rect x="597" y="64" width="9" height="60" fill="#fb923c" />
        <rect x="528" y="73" width="9" height="30" fill="#fb923c" />
        <text x="572" y="148" textAnchor="middle" fill="#fca5a5" fontSize="9" fontWeight="800" fontFamily="monospace">
          CANCELING IMAGE CURRENT!
        </text>
        <text x="340" y="185" textAnchor="middle" fill={textMuted} fontSize="9.5" fontFamily="monospace">
          {lang === 'tr' ? 'Anten altındaki bakır zıt ayna akımı üretir → Wi-Fi menzili çöker!' : 'Copper under an IFA induces an opposite mirror current → range collapses!'}
        </text>
      </svg>
    );
  }

  /* Chapter 6: Lightbulb vs Flashlight (Patch + 3D Dome) */
  if (diagramId === 'patch-3d-lobe') {
    return (
      <svg viewBox="0 0 680 195" className="w-full h-auto block rounded-lg" style={{ background: bg }}>
        {/* Left: Lightbulb / Dipole (Omni) */}
        <text x="166" y="22" textAnchor="middle" fill="#38bdf8" fontSize="10" fontWeight="700" fontFamily="monospace">
          {lang === 'tr' ? 'AMPUL / DİPOL (Her Yöne Eşit · ~2 dBi)' : 'LIGHTBULB / DIPOLE (All Around · ~2 dBi)'}
        </text>
        <g transform="translate(166, 108)">
          <circle r="54" fill="#38bdf8" fillOpacity="0.16" stroke="#38bdf8" strokeWidth="2" strokeDasharray="4 3" />
          <line x1="0" y1="-32" x2="0" y2="32" stroke="#fb923c" strokeWidth="6" strokeLinecap="round" />
          <circle r="6" fill="#ef4444" stroke="#ffffff" strokeWidth="1.5" />
          <text x="0" y="74" textAnchor="middle" fill={textMuted} fontSize="9" fontFamily="monospace">
            {lang === 'tr' ? 'Geniş kapsama, kısa menzil' : 'Wide coverage, shorter reach'}
          </text>
        </g>

        <line x1="336" y1="14" x2="336" y2="184" stroke={strokeMain} strokeOpacity="0.35" strokeDasharray="4 4" />

        {/* Right: Flashlight / Patch Dome (+Z Directional) */}
        <text x="508" y="22" textAnchor="middle" fill="#f97316" fontSize="10" fontWeight="700" fontFamily="monospace">
          {lang === 'tr' ? 'EL FENERİ / PATCH (Yukarı Odaklı · ~7 dBi)' : 'FLASHLIGHT / PATCH (Focused Up · ~7 dBi)'}
        </text>
        <path
          d="M 432 138 C 432 46, 584 46, 584 138 Z"
          fill="#f97316"
          fillOpacity="0.30"
          stroke="#fb923c"
          strokeWidth="2"
        />
        <text x="508" y="64" textAnchor="middle" fill="#fbbf24" fontSize="9.5" fontWeight="800" fontFamily="monospace">
          +Z Focused Beam!
        </text>
        <rect x="404" y="138" width="208" height="14" fill="#10b981" fillOpacity="0.35" stroke="#10b981" />
        <rect x="404" y="152" width="208" height="8" fill="#f59e0b" />
        <rect x="466" y="133" width="84" height="5" fill="#ea580c" />
        <text x="508" y="182" textAnchor="middle" fill={textMuted} fontSize="9" fontFamily="monospace">
          {lang === 'tr' ? 'Alt GND aynası enerjiyi yukarı (+Z) odaklar' : 'Bottom GND mirror focuses power straight up (+Z)'}
        </text>
      </svg>
    );
  }

  /* Chapter 7: Waveguide Cutoff + PCB Crosstalk Guard */
  if (diagramId === 'waveguide-phased') {
    return (
      <svg viewBox="0 0 680 195" className="w-full h-auto block rounded-lg" style={{ background: bg }}>
        <text x="166" y="22" textAnchor="middle" fill="#f59e0b" fontSize="10" fontWeight="700" fontFamily="monospace">
          {lang === 'tr' ? '1. WR-90 KESİM (fc = 6.56 GHz Altı Geçmez!)' : '1. WR-90 CUTOFF (Blocked Below 6.56 GHz!)'}
        </text>
        <rect x="26" y="48" width="280" height="12" fill="#d97706" />
        <rect x="26" y="136" width="280" height="12" fill="#d97706" />
        <path
          d="M 40 98 Q 54 64 68 98 T 96 98 T 124 98 T 152 98 L 296 98"
          fill="none"
          stroke="#ef4444"
          strokeWidth="2.5"
        />
        <text x="166" y="80" textAnchor="middle" fill="#f87171" fontSize="9" fontWeight="700" fontFamily="monospace">
          f &lt; 6.56 GHz → Blocked!
        </text>
        <text x="166" y="124" textAnchor="middle" fill="#10b981" fontSize="9" fontWeight="700" fontFamily="monospace">
          f &gt; 6.56 GHz → Passes Cleanly
        </text>

        <line x1="336" y1="14" x2="336" y2="184" stroke={strokeMain} strokeOpacity="0.35" strokeDasharray="4 4" />

        <text x="508" y="22" textAnchor="middle" fill="#10b981" fontSize="10" fontWeight="700" fontFamily="monospace">
          {lang === 'tr' ? '2. PCB CROSSTALK & TOPRAK KORUMA DUVARI' : '2. PCB CROSSTALK & GND GUARD WALL'}
        </text>
        <rect x="358" y="42" width="298" height="122" rx="6" fill="#10b981" fillOpacity="0.16" stroke="#10b981" strokeWidth="1.4" />
        <rect x="376" y="58" width="262" height="14" rx="2" fill="#ef4444" fillOpacity="0.88" />
        <text x="507" y="69" textAnchor="middle" fill="#fff" fontSize="9" fontWeight="800" fontFamily="monospace">
          AGGRESSOR TRACE (P1 TX)
        </text>
        <rect x="396" y="96" width="222" height="12" rx="2" fill="#f59e0b" stroke="#fde047" strokeWidth="1.3" strokeDasharray="5 2" />
        <text x="507" y="105" textAnchor="middle" fill="#1c1917" fontSize="8.5" fontWeight="800" fontFamily="monospace">
          GND VIA-GUARD WALL (S21 −15 dB!)
        </text>
        <rect x="376" y="132" width="262" height="14" rx="2" fill="#0ea5e9" fillOpacity="0.88" />
        <text x="507" y="143" textAnchor="middle" fill="#fff" fontSize="9" fontWeight="800" fontFamily="monospace">
          VICTIM TRACE (P2 RX Monitor)
        </text>
      </svg>
    );
  }

  /* Chapter 8: 6-Step Workflow */
  const steps = [
    { n: '1', t: lang === 'tr' ? 'Kart Seç' : 'Board', c: '#10b981' },
    { n: '2', t: lang === 'tr' ? 'Cu & GND' : 'Draw CAD', c: '#ea580c' },
    { n: '3', t: lang === 'tr' ? 'P1 / P2' : 'TX/RX Port', c: '#ef4444' },
    { n: '4', t: 'VNA / Smith', c: '#0ea5e9' },
    { n: '5', t: lang === 'tr' ? 'Tarama' : 'Sweep', c: '#a855f7' },
    { n: '6', t: '.s2p / PDF', c: '#f59e0b' },
  ];
  return (
    <svg viewBox="0 0 680 155" className="w-full h-auto block rounded-lg" style={{ background: bg }}>
      <text x="340" y="24" textAnchor="middle" fill="#38bdf8" fontSize="10.5" fontWeight="700" fontFamily="monospace">
        {lang === 'tr' ? '5 DAKİKADA KENDİ RF TASARIMIN' : 'YOUR 5-MINUTE RF DESIGN WORKFLOW'}
      </text>
      {steps.map((st, idx) => {
        const x = 22 + idx * 108;
        return (
          <g key={st.n}>
            <rect x={x} y="48" width="90" height="66" rx="8" fill={st.c} fillOpacity="0.18" stroke={st.c} strokeWidth="1.8" />
            <circle cx={x + 45} cy="69" r="12" fill={st.c} />
            <text x={x + 45} y="73" textAnchor="middle" fill="#ffffff" fontSize="10.5" fontWeight="800" fontFamily="monospace">
              {st.n}
            </text>
            <text x={x + 45} y="100" textAnchor="middle" fill={textMain} fontSize="10" fontWeight="700" fontFamily="monospace">
              {st.t}
            </text>
            {idx < steps.length - 1 && (
              <g>
                <line x1={x + 92} y1="81" x2={x + 104} y2="81" stroke={strokeMain} strokeWidth="2" />
                <polygon points={`${x + 107},81 ${x + 100},77 ${x + 100},85`} fill={strokeMain} />
              </g>
            )}
          </g>
        );
      })}
      <text x="340" y="140" textAnchor="middle" fill={textMuted} fontSize="9.5" fontFamily="monospace">
        {lang === 'tr' ? 'Kurulum yok · %100 Ücretsiz · Her Öğrenci İçin Açık Mühendislik' : 'Zero install · 100% Free · Open Engineering for Every Student'}
      </text>
    </svg>
  );
};

export const TextbookModal: React.FC<TextbookModalProps> = ({
  isOpen,
  mode,
  chapterIdx,
  onChangeChapter,
  onToggleMode,
  onClose,
  onLaunchLab,
  theme,
  lang,
}) => {
  const [showMath, setShowMath] = useState(false);
  const [justLaunchedId, setJustLaunchedId] = useState<string | null>(null);
  const [completedIds, setCompletedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(PROGRESS_STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
      /* ignore */
    }
    return [];
  });
  const [pickedQuizOpt, setPickedQuizOpt] = useState<Record<string, number>>({});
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

  if (!isOpen) return null;

  const isLight = theme === 'light';
  const isDocked = mode === 'docked';
  const chapter = TEXTBOOK_CHAPTERS[chapterIdx] || TEXTBOOK_CHAPTERS[0];
  const isDone = completedIds.includes(chapter.id);
  const pickedOpt = pickedQuizOpt[chapter.id] ?? null;
  const options = lang === 'tr' ? chapter.quiz.optionsTr : chapter.quiz.optionsEn;
  const pctDone = Math.round((completedIds.length / TEXTBOOK_CHAPTERS.length) * 100);

  const handleLaunchClick = (presetId: string) => {
    onLaunchLab(presetId);
    setJustLaunchedId(presetId);
    setTimeout(() => setJustLaunchedId((cur) => (cur === presetId ? null : cur)), 1800);
    // If opened in full-screen modal, dock side-by-side automatically so the student can read while experimenting!
    if (!isDocked) {
      onToggleMode();
    }
  };

  const innerContent = (
    <div
      className={
        isDocked
          ? `flex flex-col h-full min-h-0 overflow-hidden ${
              isLight ? 'bg-white text-slate-900' : 'bg-slate-950 text-slate-100'
            }`
          : `w-full max-w-[1060px] h-[88vh] rounded-xl border shadow-2xl flex flex-col overflow-hidden ${
              isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-slate-100'
            }`
      }
    >
      {/* Top Header */}
      <div
        className={`${isDocked ? 'px-3 py-2' : 'px-5 py-3'} border-b flex items-center justify-between gap-2 flex-shrink-0 ${
          isLight
            ? 'bg-gradient-to-r from-sky-50 via-white to-indigo-50 border-slate-200'
            : 'bg-gradient-to-r from-[#8c1515]/20 via-slate-900 to-sky-950/30 border-slate-800'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className={`${isDocked ? 'w-6 h-6' : 'w-8 h-8'} rounded-lg bg-sky-600/20 border border-sky-500/40 flex items-center justify-center flex-shrink-0`}>
            <BookOpen className={`${isDocked ? 'w-3.5 h-3.5' : 'w-4 h-4'} text-sky-400`} />
          </div>
          <div className="min-w-0">
            {!isDocked && (
              <div className="text-[10px] font-mono uppercase tracking-widest font-bold text-sky-500">
                EEENHUB EM 101 → Pro · Step-by-Step Interactive Guide
              </div>
            )}
            <h2 className={`font-extrabold truncate ${isDocked ? 'text-xs' : 'text-sm sm:text-base'}`}>
              {lang === 'tr'
                ? isDocked
                  ? 'EM 101 Ders Kitabı'
                  : 'Sıfırdan Adım Adım Elektromanyetik & RF Ders Kitabı'
                : isDocked
                ? 'EM 101 Textbook'
                : 'Zero-to-Pro Step-by-Step Electromagnetics & RF Textbook'}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-shrink-0">
          <div className="flex items-center gap-1.5 text-[10.5px] font-mono">
            <span className="opacity-70">
              {completedIds.length}/{TEXTBOOK_CHAPTERS.length}
            </span>
            <div className={`${isDocked ? 'w-10' : 'w-20'} h-1.5 rounded-full overflow-hidden ${isLight ? 'bg-slate-200' : 'bg-slate-800'}`}>
              <div className="h-full bg-emerald-500 transition-all" style={{ width: `${pctDone}%` }} />
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleMode}
            className={`px-2 py-1 rounded border text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition ${
              isLight ? 'bg-white hover:bg-slate-100 border-slate-300' : 'bg-slate-800 hover:bg-slate-700 border-slate-700'
            }`}
            title={
              isDocked
                ? lang === 'tr'
                  ? 'Tam Ekran Okuma Moduna Geç'
                  : 'Expand to Full-Screen Reader'
                : lang === 'tr'
                ? 'Canlı Deney İçin Yan Panele Sabitle'
                : 'Dock Side-by-Side With Live Simulation'
            }
          >
            {isDocked ? (
              <>
                <Maximize2 className="w-3 h-3 text-sky-400" />
                <span className="hidden sm:inline">{lang === 'tr' ? 'Büyüt' : 'Expand'}</span>
              </>
            ) : (
              <>
                <PanelRight className="w-3.5 h-3.5 text-sky-400" />
                <span>{lang === 'tr' ? 'Yan Panelde Oku' : 'Dock Side-by-Side'}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-slate-500/20 cursor-pointer"
            title={lang === 'tr' ? 'Kapat' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Compact Chapter Number Strip in Docked Side-by-Side Mode */}
      {isDocked && (
        <div
          className={`px-2.5 py-1.5 border-b flex items-center gap-1 flex-shrink-0 ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/90 border-slate-800'
          }`}
        >
          {TEXTBOOK_CHAPTERS.map((ch, idx) => {
            const active = idx === chapterIdx;
            const done = completedIds.includes(ch.id);
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => onChangeChapter(idx)}
                title={`${ch.number}. ${lang === 'tr' ? ch.titleTr : ch.titleEn}`}
                className={`flex-1 py-1 rounded font-mono text-[10.5px] font-extrabold transition cursor-pointer flex items-center justify-center gap-0.5 ${
                  active
                    ? 'bg-sky-600 text-white shadow-sm'
                    : done
                    ? isLight
                      ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                      : 'bg-emerald-950/70 text-emerald-400 border border-emerald-700/50 hover:bg-emerald-900/60'
                    : isLight
                    ? 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                    : 'bg-slate-950 text-slate-400 border border-slate-800 hover:text-slate-200'
                }`}
              >
                {done && !active ? <CheckCircle2 className="w-3 h-3" /> : `0${ch.number}`}
              </button>
            );
          })}
        </div>
      )}

      {/* Main Layout: Full Mode has Left TOC Sidebar; Docked Mode uses full width for reading */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {!isDocked && (
          <aside
            className={`w-[244px] sm:w-[268px] border-r flex flex-col flex-shrink-0 overflow-y-auto p-2.5 gap-1.5 ${
              isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/80 border-slate-800'
            }`}
          >
            <div className="px-2 py-1 text-[10px] font-mono uppercase tracking-wider font-bold opacity-60">
              {lang === 'tr' ? 'Adım Adım 8 Bölüm' : '8 Easy Chapters'}
            </div>
            {TEXTBOOK_CHAPTERS.map((ch, idx) => {
              const active = idx === chapterIdx;
              const done = completedIds.includes(ch.id);
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => onChangeChapter(idx)}
                  className={`w-full text-left p-2.5 rounded-lg border transition cursor-pointer flex items-start gap-2.5 ${
                    active
                      ? isLight
                        ? 'bg-sky-50 border-sky-400 shadow-sm'
                        : 'bg-sky-950/60 border-sky-500/70 shadow-sm'
                      : isLight
                      ? 'bg-white hover:bg-slate-100 border-slate-200'
                      : 'bg-slate-900/50 hover:bg-slate-800 border-slate-800'
                  }`}
                >
                  <div
                    className={`w-6 h-6 rounded-md font-mono text-[11px] font-extrabold flex items-center justify-center flex-shrink-0 mt-0.5 ${
                      done
                        ? 'bg-emerald-600 text-white'
                        : active
                        ? 'bg-sky-600 text-white'
                        : isLight
                        ? 'bg-slate-200 text-slate-700'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {done ? <CheckCircle2 className="w-3.5 h-3.5" /> : `0${ch.number}`}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1 text-[9.5px] font-mono opacity-65">
                      <span className="truncate">{lang === 'tr' ? ch.levelTr : ch.levelEn}</span>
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

        {/* Friendly Scrollable Reader */}
        <div ref={scrollBodyRef} className={`flex-1 overflow-y-auto ${isDocked ? 'p-3.5 space-y-3.5' : 'p-5 sm:p-7 space-y-5'}`}>
          {/* 1. Chapter Hero */}
          <div className="space-y-1">
            <div className="flex items-center flex-wrap gap-1.5 text-[10.5px] font-mono">
              <span className="px-2 py-0.5 rounded bg-sky-600/20 text-sky-400 font-bold border border-sky-500/30">
                {lang === 'tr' ? `BÖLÜM 0${chapter.number}` : `CHAPTER 0${chapter.number}`}
              </span>
              <span className="opacity-70">{lang === 'tr' ? chapter.levelTr : chapter.levelEn}</span>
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
          <div
            className={`${isDocked ? 'p-3' : 'p-4'} rounded-xl border flex items-start gap-2.5 ${
              isLight
                ? 'bg-amber-50/70 border-amber-300 text-amber-950'
                : 'bg-amber-950/25 border-amber-500/40 text-amber-50'
            }`}
          >
            <div className="w-7 h-7 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center flex-shrink-0 mt-0.5">
              <Lightbulb className="w-3.5 h-3.5 text-amber-400" />
            </div>
            <div className="space-y-0.5">
              <div className="text-[10px] font-mono uppercase tracking-wider font-bold text-amber-500">
                {lang === 'tr' ? 'En Basit Anlatımla' : 'In Plain Words'} —{' '}
                {lang === 'tr' ? chapter.analogyTitleTr : chapter.analogyTitleEn}
              </div>
              <p className={`${isDocked ? 'text-[12px]' : 'text-[13px]'} leading-relaxed opacity-90`}>
                {lang === 'tr' ? chapter.analogyTr : chapter.analogyEn}
              </p>
            </div>
          </div>

          {/* 3. Crisp Illustrated Figure */}
          <figure
            className={`rounded-xl border ${isDocked ? 'p-2' : 'p-3'} ${
              isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/70 border-slate-800'
            }`}
          >
            <ChapterDiagram diagramId={chapter.diagramId} isLight={isLight} lang={lang} />
            <figcaption className="mt-1.5 text-[11px] opacity-75 leading-relaxed px-1">
              <span className="font-mono font-bold text-sky-500 mr-1">
                {lang === 'tr' ? `Şekil ${chapter.number}.1:` : `Figure ${chapter.number}.1:`}
              </span>
              {lang === 'tr' ? chapter.diagramCaptionTr : chapter.diagramCaptionEn}
            </figcaption>
          </figure>

          {/* 4. Prominent 1-Click "Try It Live Right Now!" Sandbox Cards (KEEPS BOOK OPEN!) */}
          <div
            className={`rounded-xl border ${isDocked ? 'p-3' : 'p-4'} space-y-2 ${
              isLight ? 'bg-sky-50/70 border-sky-300' : 'bg-sky-950/30 border-sky-600/50'
            }`}
          >
            <div className="flex items-center justify-between gap-1.5 text-[10px] font-mono uppercase tracking-wider font-bold text-sky-500">
              <span className="inline-flex items-center gap-1.5">
                <FlaskConical className="w-3.5 h-3.5" />
                {lang === 'tr'
                  ? 'Hemen Canlı Dene (Kitap Açık Kalır!)'
                  : 'Try It Live (Textbook Stays Open!)'}
              </span>
            </div>
            <div className={`grid grid-cols-1 ${isDocked ? '' : 'sm:grid-cols-2'} gap-2`}>
              {chapter.labs.map((lab) => {
                const launched = justLaunchedId === lab.presetId;
                return (
                  <button
                    key={lab.presetId + lab.badge}
                    type="button"
                    onClick={() => handleLaunchClick(lab.presetId)}
                    className={`text-left p-2.5 rounded-lg border transition group cursor-pointer flex flex-col justify-between gap-1 ${
                      launched
                        ? 'border-emerald-500 bg-emerald-950/40'
                        : isLight
                        ? 'bg-white hover:bg-sky-50 border-slate-200 hover:border-sky-500 shadow-sm'
                        : 'bg-slate-950/80 hover:bg-sky-950/60 border-slate-800 hover:border-sky-400 shadow-sm'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400">
                        {lab.badge}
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
                    <div className="font-bold text-[11.5px] leading-snug">
                      {lang === 'tr' ? lab.titleTr : lab.titleEn}
                    </div>
                    <p className="text-[10.5px] opacity-75 leading-relaxed">
                      {lang === 'tr' ? lab.descTr : lab.descEn}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 5. Bite-Sized Numbered Step-by-Step Guide */}
          <div className="space-y-2">
            <div className="text-[10px] font-mono uppercase tracking-wider font-bold opacity-65">
              {lang === 'tr' ? 'Adım Adım Ne Yapmalısın?' : 'Step-by-Step Guide'}
            </div>
            {chapter.steps.map((st, idx) => (
              <div
                key={idx}
                className={`${isDocked ? 'p-2.5' : 'p-3.5'} rounded-xl border flex items-start gap-2.5 ${
                  isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/60 border-slate-800'
                }`}
              >
                <div className="w-5 h-5 rounded-full bg-sky-600 text-white font-mono text-[11px] font-extrabold flex items-center justify-center flex-shrink-0 mt-0.5">
                  {idx + 1}
                </div>
                <div className="space-y-0.5">
                  <div className="font-bold text-[12px] leading-snug">
                    {lang === 'tr' ? st.titleTr : st.titleEn}
                  </div>
                  <p className="text-[11.5px] opacity-85 leading-relaxed">
                    {lang === 'tr' ? st.bodyTr : st.bodyEn}
                  </p>
                </div>
              </div>
            ))}
          </div>

          {/* 6. One-Sentence Key Takeaway */}
          <div
            className="p-3 rounded-xl border flex items-start gap-2.5 text-[11.5px] leading-relaxed"
            style={
              isLight
                ? { backgroundColor: '#ecfdf5', borderColor: '#6ee7b7', color: '#064e3b' }
                : { backgroundColor: 'rgba(6, 78, 59, 0.28)', borderColor: 'rgba(16, 185, 129, 0.45)' }
            }
          >
            <ShieldCheck className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5" />
            <div>
              <span className="font-extrabold mr-1">
                {lang === 'tr' ? 'Tek Cümlelik Özet:' : 'Key Takeaway:'}
              </span>
              {lang === 'tr' ? chapter.keyTakeawayTr : chapter.keyTakeawayEn}
            </div>
          </div>

          {/* 7. Optional Collapsible "Show the Math" Drawer */}
          <div
            className={`rounded-xl border overflow-hidden ${
              isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/50 border-slate-800'
            }`}
          >
            <button
              type="button"
              onClick={() => setShowMath((v) => !v)}
              className="w-full px-3 py-2 flex items-center justify-between text-xs font-semibold cursor-pointer hover:bg-slate-500/10 transition"
            >
              <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] opacity-80">
                <Sigma className="w-3.5 h-3.5 text-sky-400" />
                {lang === 'tr' ? 'Formülleri Göster (İsteğe Bağlı)' : 'Show University Equations (Optional)'}
              </span>
              {showMath ? <ChevronUp className="w-3.5 h-3.5 opacity-60" /> : <ChevronDown className="w-3.5 h-3.5 opacity-60" />}
            </button>
            {showMath && (
              <div className="px-3 pb-3 pt-1 space-y-2 border-t border-slate-500/15">
                {chapter.formulas.map((f, i) => (
                  <div
                    key={i}
                    className={`p-2 rounded-lg border ${
                      isLight ? 'bg-white border-slate-200' : 'bg-slate-950/80 border-slate-800'
                    }`}
                  >
                    <div className="text-[10px] font-semibold opacity-75">
                      {lang === 'tr' ? f.labelTr : f.labelEn}
                    </div>
                    <div className="font-mono text-[11.5px] font-bold text-sky-400 mt-0.5">{f.expr}</div>
                    <div className="text-[10.5px] opacity-75 mt-0.5 leading-relaxed">
                      {lang === 'tr' ? f.noteTr : f.noteEn}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 8. Friendly Quick Check Question */}
          <div
            className={`rounded-xl border ${isDocked ? 'p-3' : 'p-4'} space-y-2 ${
              isLight ? 'bg-white border-slate-200' : 'bg-slate-900/70 border-slate-800'
            }`}
          >
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider font-bold text-emerald-500">
              <HelpCircle className="w-3.5 h-3.5" />
              {lang === 'tr'
                ? `Bölüm ${chapter.number} Hızlı Kontrol`
                : `Chapter ${chapter.number} Quick Check`}
            </div>
            <p className="font-bold text-[12px] leading-snug">
              {lang === 'tr' ? chapter.quiz.questionTr : chapter.quiz.questionEn}
            </p>
            <div className="grid grid-cols-1 gap-1.5">
              {options.map((opt, idx) => {
                const isPicked = pickedOpt === idx;
                const isCorrect = idx === chapter.quiz.correctIdx;
                let cls = isLight
                  ? 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-800'
                  : 'bg-slate-950/60 hover:bg-slate-800 border-slate-800 text-slate-200';
                if (pickedOpt !== null) {
                  if (isCorrect) {
                    cls = isLight
                      ? 'bg-emerald-50 border-emerald-400 text-emerald-900 font-semibold'
                      : 'bg-emerald-950/60 border-emerald-500 text-emerald-200 font-semibold';
                  } else if (isPicked && !isCorrect) {
                    cls = isLight
                      ? 'bg-red-50 border-red-400 text-red-900'
                      : 'bg-red-950/60 border-red-500 text-red-200';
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
                    className={`text-left px-2.5 py-1.5 rounded-lg border text-[11.5px] flex items-center justify-between gap-2 transition cursor-pointer ${cls}`}
                  >
                    <span>{opt}</span>
                    {pickedOpt !== null && isCorrect && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                    )}
                    {pickedOpt !== null && isPicked && !isCorrect && (
                      <XCircle className="w-3.5 h-3.5 text-red-500 flex-shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
            {pickedOpt !== null && (
              <div
                className={`p-2.5 rounded-lg text-[11.5px] leading-relaxed border ${
                  pickedOpt === chapter.quiz.correctIdx
                    ? isLight
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                      : 'bg-emerald-950/40 border-emerald-700 text-emerald-200'
                    : isLight
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-amber-950/40 border-amber-700 text-amber-200'
                }`}
              >
                {lang === 'tr' ? chapter.quiz.explanationTr : chapter.quiz.explanationEn}
              </div>
            )}
          </div>

          <p className="text-[10px] opacity-55 leading-relaxed pt-1 border-t border-slate-500/15">
            {lang === 'tr'
              ? 'EEENHUB Açık Mühendislik Ders Kitabı — Eğitim amaçlıdır; FCC/CE sertifikasyonu yerine geçmez.'
              : 'EEENHUB Open Engineering Textbook — For educational use; not a substitute for FCC/CE compliance certification.'}
          </p>
        </div>
      </div>

      {/* Sticky Chapter Footer Navigation */}
      <div
        className={`${isDocked ? 'px-3 py-2' : 'px-5 py-2.5'} border-t flex items-center justify-between gap-1.5 flex-shrink-0 text-[11.5px] ${
          isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-slate-800'
        }`}
      >
        <button
          type="button"
          disabled={chapterIdx === 0}
          onClick={() => onChangeChapter(Math.max(0, chapterIdx - 1))}
          className={`px-2.5 py-1 rounded-lg border font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-35 ${
            isLight ? 'bg-white hover:bg-slate-100 border-slate-300' : 'bg-slate-800 hover:bg-slate-700 border-slate-700'
          }`}
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          {lang === 'tr' ? 'Önceki' : 'Prev'}
        </button>

        <button
          type="button"
          onClick={() => markComplete(chapter.id, !isDone)}
          className={`px-2.5 py-1 rounded-lg border font-semibold inline-flex items-center gap-1 cursor-pointer transition ${
            isDone
              ? 'bg-emerald-600/20 border-emerald-500/60 text-emerald-400'
              : isLight
              ? 'bg-white hover:bg-slate-100 border-slate-300'
              : 'bg-slate-800 hover:bg-slate-700 border-slate-700'
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          {isDone ? (lang === 'tr' ? 'Bitti' : 'Done') : lang === 'tr' ? 'Bitir' : 'Complete'}
        </button>

        {chapterIdx < TEXTBOOK_CHAPTERS.length - 1 ? (
          <button
            type="button"
            onClick={() => onChangeChapter(Math.min(TEXTBOOK_CHAPTERS.length - 1, chapterIdx + 1))}
            className="px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold inline-flex items-center gap-1 cursor-pointer shadow-sm"
          >
            {lang === 'tr' ? `Bölüm ${chapterIdx + 2}` : `Ch ${chapterIdx + 2}`}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold inline-flex items-center gap-1 cursor-pointer shadow-sm"
          >
            {lang === 'tr' ? 'Kapat' : 'Done'}
            <CheckCircle2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );

  if (isDocked) {
    return innerContent;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
      {innerContent}
    </div>
  );
};
