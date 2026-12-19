import { useEffect, useRef, type PointerEvent } from 'react';
import type { Player } from './types.ts';
export function initialTouchMode() {
  try {
    const saved = localStorage.getItem('moula-web:touch-mode:1');
    if (saved === 'on' || saved === 'off') return saved === 'on';
  } catch {
    /* View preference is optional. */
  }
  return matchMedia('(pointer: coarse)').matches;
}
export function useTouchPlayer(
  enabled: boolean,
  open: (p: Player, e: { clientX: number; clientY: number; preventDefault: () => void }) => void,
) {
  const gesture = useRef<{
    timer: ReturnType<typeof setTimeout> | null;
    x: number;
    y: number;
    held: boolean;
  } | null>(null);
  const stop = () => {
    if (gesture.current?.timer) {
      clearTimeout(gesture.current.timer);
      gesture.current.timer = null;
    }
  };
  useEffect(
    () => () => {
      stop();
      gesture.current = null;
    },
    [enabled],
  );
  return {
    start(e: PointerEvent<HTMLElement>, player: Player | undefined) {
      if (!enabled || e.pointerType !== 'touch') return;
      stop();
      gesture.current = null;
      if (!player) return;
      const g = {
        timer: null as ReturnType<typeof setTimeout> | null,
        x: e.clientX,
        y: e.clientY,
        held: false,
      };
      gesture.current = g;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* Synthetic or cancelled pointer. */
      }
      g.timer = setTimeout(() => {
        g.held = true;
        open(player, { clientX: g.x, clientY: g.y, preventDefault: () => {} });
      }, 550);
    },
    move(e: PointerEvent<HTMLElement>) {
      const g = gesture.current;
      if (g && Math.hypot(e.clientX - g.x, e.clientY - g.y) > 12) stop();
    },
    end: stop,
    cancel() {
      stop();
      gesture.current = null;
    },
    consume() {
      const held = gesture.current?.held || false;
      stop();
      gesture.current = null;
      return held;
    },
  };
}
