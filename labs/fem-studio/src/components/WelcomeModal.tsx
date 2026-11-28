import React from 'react';
import {
  ArrowRight,
  BookOpen,
  Cpu,
  ExternalLink,
  Flame,
  Github,
  Magnet,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { Language } from '../types/fem';

interface WelcomeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPickPreset: (presetId: string) => void;
  onOpenTextbook: (chapterIdx?: number) => void;
  isLight: boolean;
  lang: Language;
}

const GITHUB_REPO_URL = 'https://github.com/baykalsarioglu/eeenhub-open-labs';

export const WelcomeModal: React.FC<WelcomeModalProps> = ({
  isOpen,
  onClose,
  onPickPreset,
  onOpenTextbook,
  isLight,
  lang,
}) => {
  if (!isOpen) return null;

  const tracks = [
    {
      id: '__3d_mems__',
      icon: Cpu,
      color: 'text-emerald-400',
      title: lang === 'tr' ? '3B MEMS Mikro Ayna, Konsol & .STL/.OBJ' : '3D MEMS Micromirror, Cantilever & .STL/.OBJ',
      desc: lang === 'tr'
        ? 'Gerçek 3B H8-IM çözücüyle burulmalı mikro ayna modları, AFM kiriş, 3B kesit ve .STL/.OBJ içe aktarma.'
        : 'True 3D H8-IM volumetric solver for torsional micromirrors, AFM cantilevers, 3D clip plane & .STL/.OBJ import.',
    },
    {
      id: 'kirsch-plate-hole',
      icon: Wrench,
      color: 'text-sky-400',
      title: lang === 'tr' ? 'Yapısal P2 FEM · Kirsch Delikli Plaka' : 'Structural P2 FEM · Kirsch Plate with Hole',
      desc: lang === 'tr'
        ? '6 düğümlü P2 kuadratik elemanlarla Kt ≈ 3.18 gerilme yığılması, adaptif ağ ve güvenlik katsayısı.'
        : '6-node P2 quadratic elasticity solving classic Kt ≈ 3.18 stress concentration, adaptive mesh & safety factor.',
    },
    {
      id: 'ic-heatsink-fins',
      icon: Flame,
      color: 'text-amber-400',
      title: lang === 'tr' ? 'Güç Yongası + 5 Kanatlı Soğutucu & Joule' : 'Power IC 5-Fin Heatsink & Coupled Joule',
      desc: lang === 'tr'
        ? '25 W silisyum yonga, bakır yayıcı, kanat konveksiyonu ve 2 yönlü σ(T) bakır sigorta ısınması.'
        : '25 W silicon die, copper spreader, Robin convective cooling fins & 2-way coupled σ(T) copper fuse heating.',
    },
    {
      id: 'c-core-inductor',
      icon: Magnet,
      color: 'text-purple-400',
      title: lang === 'tr' ? 'Hava Boşluklu C-Çekirdek & Mu-Metal Zırh' : 'Gapped C-Core Inductor & Mu-Metal Shield',
      desc: lang === 'tr'
        ? 'μr = 2000 silisli çelik çekirdek, hava boşluğu akı saçaklanması, indüktans L′ ve sabit mıknatıs zırhlama.'
        : 'μr = 2000 silicon-steel core, air-gap flux fringing, inductance L′ & NdFeB permanent magnet shielding.',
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
              ? 'bg-gradient-to-br from-slate-50 via-sky-50/70 to-emerald-50/60 border-slate-200'
              : 'bg-gradient-to-br from-slate-900 via-slate-950 to-sky-950/50 border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-4">
              {/* Bold Geometric EEENHUB FEM Emblem */}
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-sky-500 via-cyan-500 to-emerald-500 p-[2px] shadow-lg shadow-sky-500/25 flex-shrink-0">
                <div className="w-full h-full rounded-[14px] bg-slate-950 flex items-center justify-center">
                  <svg viewBox="0 0 40 40" className="w-9 h-9">
                    <polygon points="6,32 20,6 34,32" fill="rgba(56,189,248,0.18)" stroke="#38bdf8" strokeWidth="2.2" />
                    <line x1="20" y1="6" x2="20" y2="32" stroke="#34d399" strokeWidth="1.6" />
                    <line x1="13" y1="19" x2="27" y2="19" stroke="#34d399" strokeWidth="1.6" />
                    <circle cx="20" cy="6" r="2.8" fill="#38bdf8" />
                    <circle cx="6" cy="32" r="2.8" fill="#38bdf8" />
                    <circle cx="34" cy="32" r="2.8" fill="#38bdf8" />
                    <circle cx="20" cy="19" r="2.6" fill="#f59e0b" />
                  </svg>
                </div>
              </div>
              <div>
                <div className="text-[10px] font-mono font-bold uppercase tracking-[0.22em] text-sky-400">
                  EEENHUB OPEN WEB LABS · ISTANBUL BILGI UNIVERSITY
                </div>
                <div className="flex items-baseline gap-2.5 mt-0.5">
                  <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
                    FEM STUDIO
                  </h1>
                  <span className="px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/40 text-sky-400 font-mono text-xs font-extrabold">
                    v1.0.0
                  </span>
                </div>
                <p className="text-xs opacity-80 mt-0.5 font-medium">
                  {lang === 'tr'
                    ? '2B Delaunay P1/P2 & 3B H8-IM Çoklu Fizik + WebGL2 GPU + .STL/.OBJ Sonlu Elemanlar Laboratuvarı'
                    : '2D Delaunay P1/P2 & 3D H8-IM Multiphysics + WebGL2 GPU + .STL/.OBJ Finite Element Lab'}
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
                  ? 'Gerçekçi ve profesyonel seviyede fiziksel sonuçlar üretmeyi hedefliyoruz; ancak bu araç yapay zekâ destekli açık kaynaklı (Apache-2.0) bir eğitim ve ön-tasarım simülatörüdür. Üretim, yapısal güvenlik, termal veya yüksek gerilim kararları almadan önce sonuçları lütfen kendiniz test edin ve alan uzmanları / sertifikalı yazılımlarla doğrulayın. Mühendisler projeyi GitHub üzerinden çatallayıp (fork) kendi sorumluluklarında geliştirebilir.'
                  : 'We strive for genuine physics-accurate, professional-grade results, yet this is an AI-assisted open-source (Apache-2.0) educational and preliminary exploration tool. Before relying on any simulation for fabrication, structural safety, thermal qualification, or compliance, please independently test and verify results with domain experts and certified workflows. Engineers are welcome to fork and extend it on GitHub.'}
              </p>
            </div>
          </div>

          {/* 4 Quick-Start Multiphysics Tracks */}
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

          {/* FEM 101 Interactive Textbook Banner */}
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenTextbook(0);
            }}
            className={`w-full text-left p-3 rounded-xl border transition flex items-center justify-between gap-3 cursor-pointer ${
              isLight
                ? 'bg-gradient-to-r from-rose-50 via-sky-50 to-emerald-50 border-sky-300 hover:border-sky-500'
                : 'bg-gradient-to-r from-[#8c1515]/25 via-sky-950/40 to-emerald-950/35 border-sky-600/50 hover:border-sky-400'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-rose-600 text-white flex items-center justify-center flex-shrink-0">
                <BookOpen className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="font-extrabold text-xs">
                  {lang === 'tr'
                    ? 'FEM 101 → Çoklu Fizik Etkileşimli Ders Kitabı (8 Bölüm, EN/TR)'
                    : 'FEM 101 → Multiphysics Interactive Textbook (8 Chapters, EN/TR)'}
                </div>
                <p className="text-[11px] opacity-75 truncate">
                  {lang === 'tr'
                    ? 'Zayıf form ve Delaunay ağından 50 Ω mikroşerit, ısı kanatçıkları, Kirsch Kt=3 ve 3B modal analize.'
                    : 'From weak forms & Delaunay meshes to 50 Ω microstrips, heatsink fins, Kirsch Kt=3 & 3D modal analysis.'}
                </p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-sky-400 flex-shrink-0" />
          </button>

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
              {lang === 'tr' ? 'Anladım, Çalışma Alanına Gir' : 'Acknowledge & Enter FEM Studio'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
