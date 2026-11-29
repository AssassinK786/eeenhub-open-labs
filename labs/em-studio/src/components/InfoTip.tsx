import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle } from 'lucide-react';
import { ThemeMode } from '../types/em';

interface InfoTipProps {
  text: string;
  title?: string;
  theme?: ThemeMode;
  className?: string;
}

/**
 * Instant, viewport-clamped plain-language tooltip with a friendly '?' trigger.
 * Portaled directly into document.body so it NEVER clips inside overflow-hidden containers,
 * stacking contexts, modals, or sidebars, and never inherits parent text-transform (uppercase).
 */
export const InfoTip: React.FC<InfoTipProps> = ({ text, title, theme = 'dark', className = '' }) => {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; below: boolean }>({
    top: 0,
    left: 0,
    below: false,
  });
  const btnRef = useRef<HTMLButtonElement | null>(null);

  const updatePos = () => {
    const el = btnRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const tipW = 264;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const rawLeft = r.left + r.width * 0.5 - tipW * 0.5;
    const clampedLeft = Math.max(12, Math.min(vw - tipW - 12, rawLeft));
    const below = r.top < 155;
    const top = below ? r.bottom + 8 : r.top - 8;
    setPos({ top, left: clampedLeft, below });
  };

  useEffect(() => {
    if (!open) return;
    updatePos();
    const onScrollOrResize = () => updatePos();
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open]);

  const isLight = theme === 'light';

  return (
    <span className={`inline-flex items-center align-middle ${className}`}>
      <button
        ref={btnRef}
        type="button"
        aria-label={title || 'Info'}
        onMouseEnter={() => {
          updatePos();
          setOpen(true);
        }}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => {
          updatePos();
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onClick={(e) => {
          e.stopPropagation();
          updatePos();
          setOpen((v) => !v);
        }}
        className={`inline-flex items-center justify-center w-4 h-4 rounded-full transition cursor-help ${
          isLight
            ? 'text-slate-400 hover:text-sky-600 hover:bg-sky-100'
            : 'text-slate-400 hover:text-sky-300 hover:bg-slate-800'
        }`}
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            style={{
              position: 'fixed',
              top: pos.top,
              left: pos.left,
              width: 264,
              transform: pos.below ? 'translateY(0)' : 'translateY(-100%)',
              zIndex: 9999,
            }}
            className={`pointer-events-none rounded-lg border px-3 py-2 shadow-2xl text-[11.5px] leading-relaxed font-sans font-normal normal-case tracking-normal text-left whitespace-normal ${
              isLight
                ? 'bg-slate-900 border-slate-700 text-slate-100'
                : 'bg-slate-900 border-sky-500/50 text-slate-100'
            }`}
          >
            {title && <div className="font-bold text-sky-300 mb-0.5 text-[11.5px]">{title}</div>}
            <div>{text}</div>
          </div>,
          document.body
        )}
    </span>
  );
};
