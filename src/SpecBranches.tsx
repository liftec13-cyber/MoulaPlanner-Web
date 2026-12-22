import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { CLASSES, CLASS_COLORS, specFile, specs } from './domain.ts';
import { asset } from './config.ts';
import type { Player } from './types.ts';
const label = (cls: string) => cls[0] + cls.slice(1).toLowerCase();
export function SpecBranches({
  player,
  choose,
}: {
  player: Player;
  choose: (cls: string, spec: string) => void;
}) {
  const [branch, setBranch] = useState('current');
  const pointerButton = useRef<Element | null>(null);
  const genuineClick = (event: MouseEvent<HTMLButtonElement>) => {
    const allowed = event.detail === 0 || pointerButton.current === event.currentTarget;
    pointerButton.current = null;
    return allowed;
  };
  const hover = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelHover = () => {
    if (hover.current) clearTimeout(hover.current);
    hover.current = null;
  };
  useEffect(() => cancelHover, []);
  const selectedClass = branch === 'current' ? player.class : branch;
  const branches = [
    { key: 'current', name: 'Spec', cls: player.class },
    ...CLASSES.map((cls) => ({ key: cls, name: label(cls), cls })),
  ];
  return (
    <div
      className="spec-branches"
      onPointerDownCapture={(event) => {
        pointerButton.current = (event.target as Element).closest('button');
      }}
    >
      <div className="spec-class-list">
        {branches.map((b) => (
          <button
            key={b.key}
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={branch === b.key}
            className={branch === b.key ? 'active' : ''}
            disabled={!b.cls}
            onPointerEnter={(event) => {
              if (
                event.pointerType !== 'mouse' ||
                !matchMedia('(hover: hover) and (pointer: fine)').matches
              )
                return;
              cancelHover();
              hover.current = setTimeout(() => setBranch(b.key), 140);
            }}
            onPointerLeave={cancelHover}
            onClick={(event) => {
              if (genuineClick(event)) {
                cancelHover();
                setBranch(b.key);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') {
                e.preventDefault();
                setBranch(b.key);
                const panel = e.currentTarget.closest('.spec-branches');
                requestAnimationFrame(() =>
                  panel?.querySelector<HTMLButtonElement>('[role="menuitemradio"]')?.focus(),
                );
              }
            }}
          >
            <span className="spec-branch-label" style={{ color: CLASS_COLORS[b.cls || ''] }}>
              {b.name}
            </span>
            <span aria-hidden="true">›</span>
          </button>
        ))}
      </div>
      <div
        className="spec-branch-options"
        role="menu"
        aria-label={`${selectedClass ? label(selectedClass) : 'Current'} specializations`}
      >
        {specs(selectedClass).map((s) => (
          <button
            type="button"
            role="menuitemradio"
            key={s.name}
            aria-checked={player.class === selectedClass && player.spec === s.name}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                e.currentTarget
                  .closest('.spec-branches')
                  ?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')
                  ?.focus();
              }
            }}
            onClick={(event) => {
              if (genuineClick(event) && selectedClass) choose(selectedClass, s.name);
            }}
          >
            <img src={asset(specFile(selectedClass, s.name))} alt="" />
            {s.name}
            <span>{player.class === selectedClass && player.spec === s.name ? '✓' : ''}</span>
          </button>
        ))}
        {!selectedClass && <p>Choose a class.</p>}
      </div>
    </div>
  );
}
