import React from 'react';
import {
  ArrowRight,
  BookOpen,
  Compass,
  ExternalLink,
  Github,
  GraduationCap,
  Radio,
  ShieldAlert,
  Sparkles,
  Waves,
} from 'lucide-react';
import { LangMode, ThemeMode } from '../types/em';

interface WelcomeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPickPreset: (presetId: string) => void;
  onOpenTextbook: (chapterIdx?: number) => void;
  onOpenDesignStudio?: () => void;
  theme: ThemeMode;
  lang: LangMode;
}

const GITHUB_REPO_URL = 'https://github.com/baykalsarioglu/eeenhub-open-labs';

export const WelcomeModal: React.FC<WelcomeModalProps> = ({
  isOpen,
  onClose,
  onPickPreset,
  onOpenTextbook,
  onOpenDesignStudio,
  theme,
  lang,
}) => {
  if (!isOpen) return null;
  const isLight = theme === 'light';

  const tracks = [
    {
      id: 'patch-24ghz-fr4',
      icon: Radio,
      color: 'text-sky-400',
      title: lang === 'tr' ? '2.4 GHz Patch Anten + 3B FDTD' : '2.4 GHz Patch Antenna + 3D FDTD',
      desc: lang === 'tr'
        ? 'Gerçek S₁₁, Smith Chart, 3B ışıma lobu ve Balanis sentezleyici ile anten mühendisliği.'
        : 'Real S₁₁, Smith Chart, 3D radiation lobe, and true 3D volumetric Maxwell solver.',
    },
    {
      id: 'wr90-waveguide-cutoff',
      icon: Waves,
      color: 'text-amber-400',
      title: lang === 'tr' ? 'WR-90 Dalga Kılavuzu (TE10 Kesim)' : 'WR-90 Waveguide (TE10 Cutoff)',
      desc: lang === 'tr'
        ? 'Frekansı 6.56 GHz altına düşürüp dalganın sönümlenmesini ve S₂₁ basamağını canlı görün.'
        : 'Slide frequency below 6.56 GHz to witness evanescent cutoff and sharp 2-port S₂₁ roll-off.',
    },
    {
      id: 'phased-array-4el',
      icon: Compass,
      color: 'text-emerald-400',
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-md p-4">
      <div
        className={`w-full max-w-[740px] max-h-[92vh] overflow-y-auto rounded-2xl border shadow-2xl ${
          isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700/90 text-slate-100'
        }`}
      >
        {/* Unified EEENHUB Bold Branded Splash Header */}
        <div
          className={`px-6 py-5 border-b relative overflow-hidden ${
            isLight
              ? 'bg-gradient-to-br from-slate-50 via-sky-50/70 to-indigo-50/60 border-slate-200'
              : 'bg-gradient-to-br from-slate-900 via-slate-950 to-indigo-950/50 border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-4">
              {/* Bold Geometric EEENHUB EM Emblem */}
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-sky-500 via-indigo-500 to-rose-500 p-[2px] shadow-lg shadow-sky-500/25 flex-shrink-0">
                <div className="w-full h-full rounded-[14px] bg-slate-950 flex items-center justify-center">
                  <svg viewBox="0 0 40 40" className="w-9 h-9">
                    <path d="M5,20 Q12.5,6 20,20 T35,20" fill="none" stroke="#38bdf8" strokeWidth="2.6" strokeLinecap="round" />
                    <path d="M5,20 Q12.5,34 20,20 T35,20" fill="none" stroke="#f43f5e" strokeWidth="1.9" strokeLinecap="round" strokeDasharray="2.5 2.5" />
                    <circle cx="20" cy="20" r="3.1" fill="#fbbf24" />
                    <circle cx="5" cy="20" r="2.2" fill="#38bdf8" />
                    <circle cx="35" cy="20" r="2.2" fill="#38bdf8" />
                  </svg>
                </div>
              </div>
              <div>
                <div className="text-[10px] font-mono font-bold uppercase tracking-[0.22em] text-sky-400">
                  EEENHUB OPEN WEB LABS · ISTANBUL BILGI UNIVERSITY
                </div>
                <div className="flex items-baseline gap-2.5 mt-0.5">
                  <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
                    EM STUDIO
                  </h1>
                  <span className="px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/40 text-sky-400 font-mono text-xs font-extrabold">
                    v1.3.0
                  </span>
                </div>
                <p className="text-xs opacity-80 mt-0.5 font-medium">
                  {lang === 'tr'
                    ? '2B/3B Tam-Dalga Maxwell FDTD · WebGL2 GPU · 50 Ω VNA, Smith Chart & Gerber PCB Laboratuvarı'
                    : '2D/3D Full-Wave Maxwell FDTD · WebGL2 GPU · 50 Ω VNA, Smith Chart & Gerber PCB Lab'}
                </p>
              </div>
            </div>

            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-bold flex items-center gap-1.5 transition ${
                isLight
                  ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-800'
                  : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200'
              }`}
            >
              <Github className="w-3.5 h-3.5" />
              GitHub (Apache-2.0)
              <ExternalLink className="w-3 h-3 opacity-60" />
            </a>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {/* Mandatory Clear Educational & Independent Verification Disclaimer */}
          <div
            className={`p-3.5 rounded-xl border flex items-start gap-3 ${
              isLight
                ? 'bg-amber-50 border-amber-300 text-amber-950'
                : 'bg-amber-950/30 border-amber-500/45 text-amber-100'
            }`}
          >
            <ShieldAlert className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
            <div className="text-[11.5px] leading-relaxed space-y-1">
              <div className="font-extrabold uppercase tracking-wider text-[10.5px] text-amber-400">
                {lang === 'tr'
                  ? 'Eğitim Amaçlı Açık Simülatör · Lütfen Sonuçları Kendiniz Doğrulayın'
                  : 'Educational Open Simulator · Please Independently Verify Results'}
              </div>
              <p className="opacity-90">
                {lang === 'tr'
                  ? 'Gerçekçi ve profesyonel seviyede fiziksel sonuçlar üretmeyi hedefliyoruz; ancak bu araç yapay zekâ destekli açık kaynaklı (Apache-2.0) bir eğitim ve ön-tasarım simülatörüdür. PCB/anten üretimi veya FCC/CE EMC uyumluluk kararları almadan önce sonuçları lütfen kendiniz test edin ve laboratuvar ölçümleri / alan uzmanlarıyla doğrulayın. Mühendisler projeyi GitHub üzerinden çatallayıp (fork) kendi sorumluluklarında geliştirebilir.'
                  : 'We strive for genuine physics-accurate, professional-grade results, yet this is an AI-assisted open-source (Apache-2.0) educational and preliminary exploration tool. Before relying on any simulation for PCB/antenna fabrication or FCC/CE RF/EMC compliance, please independently test and verify results with hardware measurements and domain experts. Engineers are welcome to fork and extend it on GitHub.'}
              </p>
            </div>
          </div>

          {/* 4 Quick-Start EM Tracks */}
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
                  className={`text-left p-3 rounded-xl border transition group cursor-pointer ${
                    isLight
                      ? 'bg-slate-50 hover:bg-sky-50 border-slate-200 hover:border-sky-300'
                      : 'bg-slate-900/75 hover:bg-slate-800 border-slate-800 hover:border-sky-500/50'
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

          {/* Guided Learning Paths: Design Labs + EM 101 Interactive Textbook */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {onOpenDesignStudio && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenDesignStudio();
                }}
                className={`text-left p-3 rounded-xl border transition flex items-center justify-between gap-2.5 cursor-pointer ${
                  isLight
                    ? 'bg-gradient-to-r from-indigo-50 to-sky-50 border-indigo-300 hover:border-indigo-500'
                    : 'bg-gradient-to-r from-indigo-950/60 to-sky-950/40 border-indigo-500/50 hover:border-indigo-400'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center flex-shrink-0">
                    <GraduationCap className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-extrabold text-xs">
                      {lang === 'tr' ? 'Tasarım Görevleri (4 Lab)' : 'Interactive Design Labs (4)'}
                    </div>
                    <p className="text-[10.5px] opacity-75 leading-snug">
                      {lang === 'tr'
                        ? 'Örneği anla, sonra kendi antenini/kılavuzunu tasarla & FDTD ile test et!'
                        : 'Learn from a live example, then design & verify with real FDTD!'}
                    </p>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-indigo-400 flex-shrink-0" />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenTextbook(0);
              }}
              className={`text-left p-3 rounded-xl border transition flex items-center justify-between gap-2.5 cursor-pointer ${
                isLight
                  ? 'bg-gradient-to-r from-rose-50 to-amber-50 border-rose-300 hover:border-rose-500'
                  : 'bg-gradient-to-r from-[#8c1515]/30 to-rose-950/40 border-rose-500/50 hover:border-rose-400'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-rose-600 text-white flex items-center justify-center flex-shrink-0">
                  <BookOpen className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="font-extrabold text-xs">
                    {lang === 'tr' ? 'EM 101 Ders Kitabı (8 Blm)' : 'EM 101 Textbook (8 Ch.)'}
                  </div>
                  <p className="text-[10.5px] opacity-75 leading-snug">
                    {lang === 'tr'
                      ? 'Sıfırdan dalga fiziği, VSWR, Smith Chart ve canlı PCB deneyleri.'
                      : 'Start from zero: waves, VSWR, Smith Chart & live PCB labs.'}
                  </p>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-rose-400 flex-shrink-0" />
            </button>
          </div>

          {/* Bottom Acknowledge & Enter Action Bar */}
          <div className="flex items-center justify-between pt-2 border-t border-slate-500/20 gap-3 flex-wrap">
            <div className="text-[10.5px] font-mono opacity-70">
              EEENHUB Open Web Labs · Istanbul Bilgi University · Apache-2.0
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-extrabold text-xs flex items-center gap-1.5 shadow-md shadow-sky-600/20 cursor-pointer transition"
            >
              {lang === 'tr' ? 'Anladım, Çalışma Alanına Gir' : 'Acknowledge & Enter EM Studio'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
