import React, { useEffect, useRef, useState } from 'react';

export type SmoothPresenceVariant = 'modal' | 'fullscreen' | 'popover';

interface SmoothPresenceProps {
  open: boolean;
  variant?: SmoothPresenceVariant;
  /** Exit animation duration in ms (automatically 0ms when reduced-motion or ui-motion=off) */
  durationMs?: number;
  render: () => React.ReactNode;
}

function isMotionDisabled(): boolean {
  if (typeof document === 'undefined') return true;
  return (
    document.documentElement.getAttribute('data-ui-motion') === 'off' ||
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );
}

/**
 * Zero-layout-overhead (`display: contents`) velvet exit choreographer for modals,
 * full-screen studios, and floating popovers. Keeps the last rendered tree alive for
 * ~170ms with `pointer-events: none` so closing glides away cleanly instead of snapping.
 */
export const SmoothPresence: React.FC<SmoothPresenceProps> = ({
  open,
  variant = 'modal',
  durationMs,
  render,
}) => {
  const exitMs = durationMs ?? (variant === 'popover' ? 140 : 180);
  const [rendered, setRendered] = useState<boolean>(open);
  const [exiting, setExiting] = useState<boolean>(false);
  const lastNodeRef = useRef<React.ReactNode>(null);

  if (open) {
    lastNodeRef.current = render();
  }

  useEffect(() => {
    if (open) {
      setRendered(true);
      setExiting(false);
      return;
    }
    if (!rendered) return;
    if (isMotionDisabled() || exitMs <= 0) {
      setExiting(false);
      setRendered(false);
      lastNodeRef.current = null;
      return;
    }
    setExiting(true);
    const t = window.setTimeout(() => {
      setExiting(false);
      setRendered(false);
      lastNodeRef.current = null;
    }, exitMs);
    return () => window.clearTimeout(t);
  }, [open, rendered, exitMs]);

  if (!open && !rendered) return null;

  const exitClass = exiting
    ? variant === 'fullscreen'
      ? 'vlsi-exit-fullscreen'
      : variant === 'popover'
        ? 'vlsi-exit-popover'
        : 'vlsi-exit-modal'
    : '';

  return <div className={`contents ${exitClass}`}>{open ? lastNodeRef.current : lastNodeRef.current}</div>;
};
