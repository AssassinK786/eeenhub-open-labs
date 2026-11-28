import React from 'react';
import { ArrowRight, BookOpen, Compass, Radio, Sparkles, Waves, X } from 'lucide-react';
import { LangMode, ThemeMode } from '../types/em';

interface WelcomeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPickPreset: (presetId: string) => void;
  onOpenTextbook: (chapterIdx?: number) => void;
  theme: ThemeMode;
  lang: LangMode;
}

export const WelcomeModal: React.FC<WelcomeModalProps> = ({
  isOpen,
  onClose,
  onPickPreset,
  onOpenTextbook,
  theme,
  lang,
}) => {
  if (!isOpen) return null;
  const isLight = theme === 'light';

  const tracks = [
    {
      id: 'patch-24ghz-fr4',
      icon: Radio,
      color: 'text-sky-500',
      title: lang === 'tr' ? '2.4 GHz Patch Anten + 3B FDTD' : '2.4 GHz Patch Antenna + 3D FDTD',
      desc: lang === 'tr'
        ? 'Gerçek S₁₁, Smith Chart, 3B ışıma lobu ve Balanis sentezleyici ile anten mühendisliği.'
        : 'Real S₁₁, Smith Chart, 3D radiation lobe, and true 3D volumetric Maxwell solver.',
    },
    {
      id: 'wr90-waveguide-cutoff',
      icon: Waves,
      color: 'text-amber-500',
      title: lang === 'tr' ? 'WR-90 Dalga Kılavuzu (TE10 Kesim)' : 'WR-90 Waveguide (TE10 Cutoff)',
      desc: lang === 'tr'
        ? 'Frekansı 6.56 GHz altına düşürüp dalganın sönümlenmesini ve S₂₁ basamağını canlı görün.'
        : 'Slide frequency below 6.56 GHz to witness evanescent cutoff and sharp 2-port S₂₁ roll-off.',
    },
    {
      id: 'phased-array-4el',
      icon: Compass,
      color: 'text-emerald-500',
      title: lang === 'tr' ? '5G / Radar Faz Dizili Anten' : '5G / Radar Steerable Phased Array',
      desc: lang === 'tr'
        ? 'Faz kaydırıcı Δφ sürgüsüyle RF huzmesini −55° ile +55° arasında canlı yönlendirin.'
        : 'Steer a focused microwave beam electronically from −55° to +55° live in Maxwell FDTD.',
    },
    {
      id: 'photonic-crystal-bend',
      icon: Sparkles,
      color: 'text-purple-400',
      title: lang === 'tr' ? 'Fotonik Kristal 90° Kılavuz & Lens' : 'Photonic Crystal 90° Bend & Metamaterials',
      desc: lang === 'tr'
        ? 'Metal duvar olmadan Silisyum çubuklarla 90° bükülen fotonik dalgaları ve SRR rezonansını keşfedin.'
        : 'Explore Silicon photonic bandgap guiding around sharp 90° bends and Split-Ring Resonators.',
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div
        className={`w-full max-w-[680px] rounded-xl border shadow-2xl overflow-hidden ${
          isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-slate-100'
        }`}
      >
        <div className="px-5 py-4 border-b border-slate-500/20 flex items-start justify-between bg-gradient-to-r from-[#8c1515]/15 via-sky-600/10 to-indigo-600/10">
          <div>
            <div className="text-[10.5px] font-mono uppercase tracking-widest font-bold text-sky-500 mb-1">
              EEENHUB Open Engineering Suite · Istanbul Bilgi University
            </div>
            <h2 className="text-lg font-extrabold tracking-tight">
              {lang === 'tr' ? 'EM & RF Studio v1.2 — Açık Tam-Dalga Elektromanyetik Lab' : 'EM & RF Studio v1.2 — Open Full-Wave Electromagnetics Lab'}
            </h2>
            <p className="text-xs opacity-80 mt-1 max-w-xl">
              {lang === 'tr'
                ? 'Her öğrenci için tamamen ücretsiz, kurulumsuz, tarayıcıda çalışan gerçek 2B/3B Maxwell FDTD çözücü, VNA (S₁₁/S₂₁), Smith Chart, Gerber PCB yükleyici ve 8 Bölümlü Etkileşimli Ders Kitabı.'
                : 'Free, zero-install, browser-native 2D/3D Full-Wave Maxwell FDTD solver, calibrated VNA (S₁₁/S₂₁), interactive Smith Chart, Gerber PCB Importer, and 8-Chapter Interactive Textbook.'}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded hover:bg-slate-500/20 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {tracks.map((tr) => {
              const Icon = tr.icon;
              return (
                <button
                  key={tr.id}
                  type="button"
                  onClick={() => {
                    onPickPreset(tr.id);
                    onClose();
                  }}
                  className={`text-left p-3 rounded-lg border transition group cursor-pointer ${
                    isLight
                      ? 'bg-slate-50 hover:bg-sky-50 border-slate-200 hover:border-sky-300'
                      : 'bg-slate-900/70 hover:bg-slate-800 border-slate-800 hover:border-sky-500/50'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <Icon className={`w-4 h-4 ${tr.color}`} />
                    <ArrowRight className="w-3.5 h-3.5 opacity-40 group-hover:opacity-100 group-hover:translate-x-0.5 transition" />
                  </div>
                  <div className="font-bold text-xs mb-0.5">{tr.title}</div>
                  <p className="text-[11px] opacity-75 leading-relaxed">{tr.desc}</p>
                </button>
              );
            })}
          </div>

          {/* Featured 8-Chapter Textbook Banner */}
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenTextbook(0);
            }}
            className={`w-full text-left p-3.5 rounded-xl border transition flex items-center justify-between gap-3 cursor-pointer ${
              isLight
                ? 'bg-gradient-to-r from-rose-50 via-sky-50 to-indigo-50 border-sky-300 hover:border-sky-500'
                : 'bg-gradient-to-r from-[#8c1515]/25 via-sky-950/40 to-indigo-950/40 border-sky-600/50 hover:border-sky-400'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-rose-600 text-white flex items-center justify-center flex-shrink-0 shadow-sm">
                <BookOpen className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <div className="font-extrabold text-xs sm:text-[13px]">
                  {lang === 'tr'
                    ? 'Sıfırdan Başla: EM 101 → Pro Etkileşimli Ders Kitabı (8 Kolay Bölüm)'
                    : 'Start From Zero: EM 101 → Pro Interactive Textbook (8 Easy Chapters)'}
                </div>
                <p className="text-[11px] opacity-75 mt-0.5 truncate">
                  {lang === 'tr'
                    ? 'Bölüm 1 ("Bu kırmızı-mavi dalgalar nedir?") ile başlayıp adım adım GND, VNA ve PCB antenine ulaşın.'
                    : 'Starts with Chapter 1 ("What are these red & blue ripples?") and guides you step by step to antennas & PCBs.'}
                </p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-sky-400 flex-shrink-0" />
          </button>

          <div className="flex items-center justify-between pt-2 border-t border-slate-500/20 text-[11px] gap-2 flex-wrap">
            <span className="opacity-70 font-mono">24 Built-in Labs · 8-Ch Textbook · Gerber PCB · 3D FDTD</span>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-semibold cursor-pointer"
            >
              {lang === 'tr' ? 'Çalışma Alanına Başla' : 'Enter Workbench'}
            </button>
          </div>

          <p className="text-[10px] opacity-55 leading-relaxed">
            {lang === 'tr'
              ? 'Eğitim ve ön tasarım amaçlıdır; FCC/CE EMC sertifikasyonu yerine geçmez. Adı geçen standart ve ürün adları ilgili sahiplerine aittir.'
              : 'For educational & preliminary design use only; not a substitute for FCC/CE EMC compliance certification. Referenced standard/product names belong to their respective owners.'}
          </p>
        </div>
      </div>
    </div>
  );
};
