import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';
import { movable } from './domain.ts';
import type { Format, Player } from './types.ts';

export interface PlayerDestination {
  eventId: string;
  format: Format;
  compositionId: string | null;
  group?: number;
  slot?: number;
}
interface Gesture {
  pointer: number;
  source: HTMLElement;
  player: string;
  context: string;
  x: number;
  y: number;
  currentX: number;
  currentY: number;
  active: boolean;
  preview?: HTMLElement;
  target?: HTMLElement;
  cursor: string;
  frame?: number;
}

function destination(element: HTMLElement | undefined): PlayerDestination | null {
  if (!element) return null;
  const d = element.dataset;
  const format = Number(d.dropFormat) as Format;
  if (!d.dropEvent || ![10, 20, 40].includes(format)) return null;
  if (d.playerDrop === 'reserve') return { eventId: d.dropEvent, format, compositionId: null };
  const group = Number(d.dropGroup),
    slot = Number(d.dropSlot);
  if (
    d.playerDrop !== 'slot' ||
    !d.dropComposition ||
    !Number.isInteger(group) ||
    !Number.isInteger(slot) ||
    group < 1 ||
    group > format / 5 ||
    slot < 1 ||
    slot > 5
  )
    return null;
  return { eventId: d.dropEvent, format, compositionId: d.dropComposition, group, slot };
}

/** Mouse dragging never relies on the browser's native HTML drag session/DataTransfer. */
export function usePlayerDrag(options: {
  enabled: boolean;
  context: string;
  canEdit: () => boolean;
  onDrop: (id: string, target: PlayerDestination) => void;
}) {
  const latest = useRef(options);
  latest.current = options;
  const gesture = useRef<Gesture | null>(null);
  const click = useRef<{ source: HTMLElement; until: number } | null>(null);
  const reset = () => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    if (g.frame) cancelAnimationFrame(g.frame);
    g.preview?.remove();
    delete g.source.dataset.dragSource;
    if (g.target) delete g.target.dataset.dropActive;
    if (g.active) document.body.style.cursor = g.cursor;
    if (g.source.hasPointerCapture(g.pointer)) g.source.releasePointerCapture(g.pointer);
  };
  const hit = (g: Gesture) => {
    const target = document
      .elementFromPoint(g.currentX, g.currentY)
      ?.closest<HTMLElement>('[data-player-drop]');
    const valid =
      target &&
      destination(target) &&
      target.dataset.dropEvent === g.source.dataset.dragEvent &&
      target.dataset.dropFormat === g.source.dataset.dragFormat
        ? target
        : undefined;
    if (g.target !== valid) {
      if (g.target) delete g.target.dataset.dropActive;
      g.target = valid;
      if (valid) valid.dataset.dropActive = 'true';
    }
    if (g.preview)
      g.preview.style.transform = `translate(${g.currentX + 14}px,${g.currentY + 14}px)`;
  };
  useEffect(() => {
    const cancel = () => {
      const g = gesture.current;
      if (g?.active) click.current = { source: g.source, until: Date.now() + 500 };
      reset();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && gesture.current) {
        e.preventDefault();
        cancel();
      }
    };
    const hidden = () => {
      if (document.hidden) cancel();
    };
    window.addEventListener('blur', cancel);
    document.addEventListener('keydown', escape, true);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('blur', cancel);
      document.removeEventListener('keydown', escape, true);
      document.removeEventListener('visibilitychange', hidden);
      reset();
    };
  }, [options.context, options.enabled]);
  return {
    start(e: PointerEvent<HTMLElement>, player: Player | undefined) {
      click.current = null;
      if (
        !latest.current.enabled ||
        e.pointerType !== 'mouse' ||
        e.button !== 0 ||
        !player ||
        !movable(player) ||
        !latest.current.canEdit()
      )
        return;
      reset();
      const source = e.currentTarget;
      gesture.current = {
        pointer: e.pointerId,
        source,
        player: player.id,
        context: latest.current.context,
        x: e.clientX,
        y: e.clientY,
        currentX: e.clientX,
        currentY: e.clientY,
        active: false,
        cursor: document.body.style.cursor,
      };
      source.setPointerCapture(e.pointerId);
    },
    move(e: PointerEvent<HTMLElement>) {
      const g = gesture.current;
      if (!g || g.pointer !== e.pointerId) return;
      g.currentX = e.clientX;
      g.currentY = e.clientY;
      if (!g.active && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5) return;
      e.preventDefault();
      if (!g.active) {
        g.active = true;
        g.source.dataset.dragSource = 'true';
        document.body.style.cursor = 'grabbing';
        const preview = g.source.cloneNode(true) as HTMLElement;
        preview.removeAttribute('id');
        preview.removeAttribute('role');
        preview.removeAttribute('tabindex');
        preview.removeAttribute('data-player-drop');
        delete preview.dataset.dragSource;
        preview.setAttribute('aria-hidden', 'true');
        preview.classList.add('player-drag-preview');
        preview.style.width =
          Math.min(230, Math.max(130, g.source.getBoundingClientRect().width)) + 'px';
        document.body.append(preview);
        g.preview = preview;
        const scroll = () => {
          if (gesture.current !== g) return;
          const dy = g.currentY < 45 ? -10 : g.currentY > innerHeight - 45 ? 10 : 0;
          if (
            dy &&
            g.currentX >= 0 &&
            g.currentX <= innerWidth &&
            g.currentY >= 0 &&
            g.currentY <= innerHeight
          ) {
            window.scrollBy(0, dy);
            hit(g);
          }
          g.frame = requestAnimationFrame(scroll);
        };
        g.frame = requestAnimationFrame(scroll);
      }
      hit(g);
    },
    end(e: PointerEvent<HTMLElement>) {
      const g = gesture.current;
      if (!g || g.pointer !== e.pointerId) return;
      g.currentX = e.clientX;
      g.currentY = e.clientY;
      if (g.active) hit(g);
      const target = destination(g.target);
      const current = latest.current;
      const apply =
        g.active &&
        current.enabled &&
        current.canEdit() &&
        g.context === current.context &&
        target &&
        g.source.closest('[data-player-drop]') !== g.target;
      if (g.active) {
        e.preventDefault();
        click.current = { source: g.source, until: Date.now() + 500 };
      }
      reset();
      if (apply && target) current.onDrop(g.player, target);
    },
    cancel(e: PointerEvent<HTMLElement>) {
      const g = gesture.current;
      if (g?.pointer !== e.pointerId) return;
      if (g.active) click.current = { source: g.source, until: Date.now() + 500 };
      reset();
    },
    consumeClick(e: MouseEvent<HTMLElement>) {
      const block = click.current;
      click.current = null;
      return !!block && block.source === e.currentTarget && Date.now() <= block.until;
    },
  };
}
export type PlayerDrag = ReturnType<typeof usePlayerDrag>;
