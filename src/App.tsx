import { UnregisteredMembers } from './UnregisteredMembers.tsx';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { planner as p } from './planner.ts';
import { DEFAULT_PUBLICATION_MESSAGE, PUBLICATION_MESSAGE_LIMIT } from './publication-message.ts';
import { CalendarEvent } from './CalendarEvent.tsx';
import { Archives } from './Archives.tsx';
import { LogsAnalytics } from './LogsAnalytics.tsx';
import { initialTouchMode, useTouchPlayer } from './touch.ts';
import { SpecBranches } from './SpecBranches.tsx';
import { usePlayerDrag, type PlayerDrag } from './player-drag.ts';
import { Modal } from './Modal.tsx';
import { asset } from './config.ts';
import {
  CLASS_COLORS,
  STATUS_COLORS,
  channelName,
  makeCopy,
  orderedCompositions,
  movable,
  parisParts,
  reserve,
  specFile,
  trace,
} from './domain.ts';
import { createDocument, modifyDocument, type EventForm } from './commands.ts';
const publishPng: typeof import('./publish.ts').publishPng = (...args) =>
  import('./publish.ts').then((m) => m.publishPng(...args));
import type { Composition, Format, Json, Player, RaidEvent } from './types.ts';
export function Icon({ name, ...props }: { name: string; className?: string }) {
  return <img src={asset('Icons/' + name)} alt="" {...props} />;
}
function SpecIcon({ player }: { player: Player }) {
  return (
    <img
      className="spec-icon"
      draggable={false}
      src={asset(specFile(player.class, player.spec))}
      alt={player.spec || player.class || 'Unknown specialization'}
    />
  );
}
function Name({ player }: { player: Player }) {
  return (
    <span className="player-name" style={{ color: CLASS_COLORS[player.class || ''] || '#b4bbc6' }}>
      {player.name}
    </span>
  );
}
function Trace({ comp }: { comp: Composition }) {
  return (
    <div className="spec-trace">
      {trace(comp, p.detail?.players || []).map((t) => (
        <span key={t.player.id}>
          <Name player={t.player} />
          <img src={asset(specFile(t.beforeClass, t.before))} alt={t.before} />
          <span className="trace-arrow">→</span>
          <img src={asset(specFile(t.afterClass, t.after))} alt={t.after} />
        </span>
      ))}
    </div>
  );
}
export default function App() {
  useSyncExternalStore(p.subscribe, p.snapshot);
  const [touchMode, setTouchMode] = useState(initialTouchMode);
  const [section, setSection] = useState('event'),
    [tab, setTab] = useState('calendar'),
    [format, setFormat] = useState<Format>(20),
    [publish, setPublish] = useState(false),
    [form, setForm] = useState<'new' | RaidEvent | null>(null),
    [context, setContext] = useState<Json | null>(null),
    [archive, setArchive] = useState<RaidEvent | null>(null),
    [phase, setPhase] = useState(''),
    [menu, setMenu] = useState<{ player: Player; x: number; y: number } | null>(null),
    [eventMenu, setEventMenu] = useState<string | null>(null),
    [picked, setPicked] = useState<string | null>(null),
    [pendingPanel, setPendingPanel] = useState(false),
    [view, setView] = useState('list'),
    [expanded, setExpanded] = useState<string | null>(null);
  const calendarCache = useRef({
    owner: '',
    details: new Map<string, NonNullable<typeof p.detail>>(),
  });
  if (calendarCache.current.owner !== (p.user?.id || ''))
    calendarCache.current = { owner: p.user?.id || '', details: new Map() };
  if (p.detail) calendarCache.current.details.set(p.detail.eventId, p.detail);
  useEffect(() => {
    setExpanded((current) => (current && current !== p.selected ? null : current));
  }, [p.selected]);
  const act = (fn: () => unknown) => {
    try {
      Promise.resolve(fn()).catch((e) => {
        p.error = p.message(e);
        p.emit();
      });
    } catch (e) {
      p.error = p.message(e);
      p.emit();
    }
  };
  const drag = usePlayerDrag({
    enabled: !touchMode,
    context: `${p.user?.id || ''}|${p.detail?.eventId || ''}|${format}|${section}|${tab}`,
    canEdit: () => p.can('compositions.manage'),
    onDrop: (id, target) => {
      if (target.eventId !== p.detail?.eventId || target.format !== format) return;
      act(() => {
        p.move(id, target.format, target.compositionId, target.group, target.slot);
        setPicked(null);
      });
    },
  });
  useEffect(() => p.start(), []);
  useEffect(() => {
    p.setArchivesActive(section === 'archives' && p.phase === 'ready');
  }, [section, p.phase]);
  useEffect(() => {
    const listener = (e: BeforeUnloadEvent) => {
      if (
        Object.keys(p.drafts).length ||
        p.ops.length ||
        Object.values(p.noteDrafts).some((d) => d.dirty)
      ) {
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', listener);
    return () => window.removeEventListener('beforeunload', listener);
  }, []);
  const openForm = (event: 'new' | RaidEvent) =>
    act(async () => {
      const c = await p.context();
      setContext(c);
      setForm(event);
      setEventMenu(null);
    });
  const openArchive = (event: RaidEvent) =>
    act(async () => {
      const c = await p.context();
      setContext(c);
      setPhase('');
      setArchive(event);
      setEventMenu(null);
    });
  const openSpecs = (
    player: Player,
    e: { clientX: number; clientY: number; preventDefault: () => void },
  ) => {
    e.preventDefault();
    if (p.can('compositions.manage'))
      setMenu({
        player,
        x: Math.max(8, Math.min(e.clientX, window.innerWidth - 400)),
        y: Math.max(8, Math.min(e.clientY, window.innerHeight - 440)),
      });
  };
  const toggleEvent = (event: RaidEvent) => {
    setEventMenu(null);
    setExpanded((current) => (current === event.id ? null : event.id));
    if (expanded !== event.id && (p.selected !== event.id || (!p.detail && !p.loading)))
      act(() => p.select(event.id));
  };
  const renderEvent = (event: RaidEvent, month = false) => (
    <CalendarEvent
      key={event.id}
      event={event}
      month={month}
      detail={
        p.detail?.eventId === event.id
          ? p.detail
          : calendarCache.current.details.get(event.id) || null
      }
      expanded={expanded === event.id}
      loading={p.selected === event.id && p.loading}
      onToggle={() => toggleEvent(event)}
      onComps={() => {
        setTab('comps');
        if (p.selected !== event.id) act(() => p.select(event.id));
      }}
      actions={
        <div className="event-actions">
          <button
            aria-label={'Event actions ' + event.title}
            onClick={() => setEventMenu(eventMenu === event.id ? null : event.id)}
          >
            ⋮
          </button>
          {eventMenu === event.id && (
            <div className="dropdown">
              <button onClick={() => openForm(event)} disabled={!p.can('events.manage')}>
                Edit Event
              </button>
              <button onClick={() => openArchive(event)} disabled={!p.can('events.archive')}>
                Archive Event
              </button>
              <button
                className="danger-text"
                disabled={!p.can('events.delete')}
                onClick={() =>
                  act(async () => {
                    await p.context();
                    if (
                      confirm(`Delete “${event.title}”? This also deletes its Raid-Helper event.`)
                    )
                      await p.submitEvent('DELETE_EVENT', null, event);
                    setEventMenu(null);
                  })
                }
              >
                Delete Event
              </button>
            </div>
          )}
        </div>
      }
    />
  );
  const selected = p.events.find((e) => e.id === p.selected);
  const conflicted =
    p.ops.some((o) => ['CONFLICT', 'FAILED'].includes(o.state)) ||
    Object.values(p.drafts).some((d) => d.conflict);
  const waiting = p.cooldown > Date.now(),
    pending = p.ops.length + Object.keys(p.drafts).length;
  if (p.phase !== 'ready')
    return (
      <main className="login-page">
        <div className="login-card">
          <img className="login-signet" src={asset('Brand/MoulaPLogo2')} alt="" />
          <div className="wordmark-text login-wordmark" aria-label="MoulaPlanner">
            Moul<span>a</span>Planne<span>r</span>
          </div>
          <div className="eyebrow">EVENT & COMPS</div>
          <h1>
            {p.phase === 'denied'
              ? 'Staff access required'
              : p.phase === 'loading'
                ? 'Checking your access…'
                : 'Your raids. Your compositions.'}
          </h1>
          <p>
            {p.phase === 'denied'
              ? 'This space is reserved for the guild staff. Your permissions are verified by the server.'
              : p.phase === 'configuration'
                ? 'The connection settings must be completed before this application can be used.'
                : 'Manage events and raid compositions with your Discord account.'}
          </p>
          {p.phase !== 'configuration' && p.phase !== 'loading' && p.phase !== 'waiting' && (
            <button
              className="primary discord"
              onClick={() => act(() => (p.phase === 'denied' ? p.logout() : p.login()))}
            >
              {p.phase === 'denied' ? 'Use another Discord account' : 'Sign in with Discord'}
            </button>
          )}
          {p.error && (
            <p role="alert" className="error-text">
              {p.error}
            </p>
          )}
          {p.phase === 'waiting' && (
            <p role="status">
              The server requested a pause until {new Date(p.cooldown).toLocaleTimeString()}. Your
              pending changes are retained. The connection will resume automatically.
            </p>
          )}
          <footer>GOOP GOOP · Guild staff</footer>
        </div>
      </main>
    );
  return (
    <div className={'app-shell' + (touchMode ? ' touch-mode' : '')}>
      <header className="topbar">
        <div className="brand">
          <img src={asset('Brand/MoulaPLogo2')} alt="" />
          <span className="wordmark-text" aria-label="MoulaPlanner">
            Moul<span>a</span>Planne<span>r</span>
          </span>
        </div>
        <nav className="top-section" aria-label="Main pages">
          <button
            className={section === 'event' ? 'active' : ''}
            onClick={() => setSection('event')}
          >
            <Icon name="newspaper" /> Event
          </button>
          <button
            disabled={!p.can('archives.read')}
            className={section === 'archives' ? 'active' : ''}
            onClick={() => setSection('archives')}
          >
            <Icon name="inbox" /> Archives
          </button>
          <button
            disabled={!p.can('events.read')}
            className={section === 'logs' ? 'active' : ''}
            onClick={() => setSection('logs')}
          >
            <Icon name="chart-bar-decreasing" /> Logs Analytics
          </button>
        </nav>
        <div className="account-controls">
          <button
            className={'mobile-mode-button' + (touchMode ? ' selected' : '')}
            aria-pressed={touchMode}
            onClick={() => {
              const next = !touchMode;
              setTouchMode(next);
              setPicked(null);
              setMenu(null);
              try {
                localStorage.setItem('moula-web:touch-mode:1', next ? 'on' : 'off');
              } catch {
                /* Optional preference. */
              }
            }}
          >
            MOBILE
          </button>
          <div className="account">
            <strong>
              {p.user?.user_metadata.custom_claims?.global_name ||
                p.user?.user_metadata.full_name ||
                p.user?.user_metadata.name ||
                'Discord'}
            </strong>
            <span>Connected</span>
          </div>
        </div>
        <button onClick={() => act(() => p.logout())}>Sign out</button>
        <button
          className={
            'sync ' + (conflicted ? 'bad' : waiting ? 'wait' : pending ? 'pending' : 'good')
          }
          onClick={() => setPendingPanel(true)}
          aria-label="Synchronization details"
        >
          <Icon name={pending ? 'hourglass' : 'check'} />
          {conflicted ? 'REVIEW' : waiting ? 'WAIT' : pending ? 'SYNC…' : 'SYNC'}
        </button>
      </header>
      {section === 'event' && (
        <nav className="subnav">
          <button className={tab === 'calendar' ? 'active' : ''} onClick={() => setTab('calendar')}>
            <Icon name="clipboard-list" />
            Calendar
          </button>
          <button className={tab === 'comps' ? 'active' : ''} onClick={() => setTab('comps')}>
            <Icon name="swords" />
            Comps
          </button>
          <span className="web-label">WEB</span>
        </nav>
      )}
      {p.error && (
        <div className="banner error" role="alert">
          <Icon name="triangle-alert" />
          <span>
            {p.error}
            {waiting && ` Retry in ${Math.max(1, Math.ceil((p.cooldown - Date.now()) / 1000))} s.`}
          </span>
          <button disabled={waiting} onClick={() => p.retry()}>
            Retry
          </button>
          <button
            aria-label="Dismiss message"
            onClick={() => {
              p.error = '';
              p.emit();
            }}
          >
            ×
          </button>
        </div>
      )}
      {p.notice && (
        <div className="banner notice" role="status">
          {p.notice}
          <button
            aria-label="Dismiss notification"
            onClick={() => {
              p.notice = '';
              p.emit();
            }}
          >
            ×
          </button>
        </div>
      )}
      {section === 'logs' ? (
        <LogsAnalytics
          owner={p.user?.id || ''}
          canRead={p.can('events.read')}
          canManage={p.can('events.manage')}
        />
      ) : section === 'archives' ? (
        <Archives act={act} />
      ) : tab === 'calendar' ? (
        <main className="calendar">
          <div className="calendar-toolbar">
            <div className="segmented">
              <button className={view === 'list' ? 'selected' : ''} onClick={() => setView('list')}>
                ☷ LIST
              </button>
              <button
                className={view === 'month' ? 'selected' : ''}
                onClick={() => setView('month')}
              >
                ▦ MONTH
              </button>
            </div>
            <span className="subtle">Central data · Europe/Paris</span>
            <button
              className="primary"
              disabled={!p.can('events.create')}
              onClick={() => openForm('new')}
            >
              + NEW EVENT
            </button>
          </div>
          {view === 'month' ? (
            <>
              <MonthCalendar onSelect={toggleEvent} expandedId={expanded} />
              {expanded &&
                p.events
                  .filter((event) => event.id === expanded)
                  .map((event) => renderEvent(event, true))}
            </>
          ) : p.events.length === 0 ? (
            <div className="empty-state">
              <Icon name="clipboard-list" />
              <h2>No events to display</h2>
              <p>
                {p.loading
                  ? 'Loading events…'
                  : 'The next refresh will retrieve the guild calendar.'}
              </p>
            </div>
          ) : (
            <div className="event-list">{p.events.map((event) => renderEvent(event))}</div>
          )}
        </main>
      ) : (
        <main className="comps-page">
          <div className="comps-toolbar">
            <select
              aria-label="Event"
              value={p.selected}
              onChange={(e) => act(() => p.select(e.target.value))}
            >
              {p.events.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.startsAt
                    ? new Date(e.startsAt).toLocaleString('fr-FR', {
                        timeZone: 'Europe/Paris',
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })
                    : ''}{' '}
                  · {e.title}
                </option>
              ))}
            </select>
            <div className="format-buttons">
              {([40, 20, 10] as Format[]).map((f) => (
                <button
                  key={f}
                  className={f === format ? 'selected' : ''}
                  onClick={() => {
                    setFormat(f);
                    setPicked(null);
                  }}
                >
                  RAID {f}
                </button>
              ))}
              <CompositionActions
                key={p.selected + ':' + format}
                format={format}
                act={act}
                onChanged={() => setPicked(null)}
              />
              <button className="primary" disabled={!p.detail} onClick={() => setPublish(true)}>
                Publish
              </button>
            </div>
          </div>
          {touchMode && p.detail && (
            <div className="mobile-guide" role="status">
              {picked ? (
                <>
                  Selected:{' '}
                  <strong>{p.detail.players.find((player) => player.id === picked)?.name}</strong>.
                  Tap a destination slot to place or swap. Tap the selected player again to cancel.
                </>
              ) : (
                <>Tap a player, then tap a slot. Long-press a player to change specialization.</>
              )}
            </div>
          )}
          {p.loading && !p.detail ? (
            <div className="empty-state">Loading the selected event…</div>
          ) : p.detail ? (
            <div className="comps-layout">
              <section className={'raid-grid format-' + format}>
                {orderedCompositions(p.detail.compositions, format).map((comp) => (
                  <RaidCard
                    key={comp.id}
                    comp={comp}
                    drag={drag}
                    touchMode={touchMode}
                    picked={picked}
                    setPicked={setPicked}
                    openSpecs={openSpecs}
                    act={act}
                  />
                ))}
                {!p.detail.compositions.some((c) => c.format === format) && (
                  <div className="empty-state">
                    <Icon name="users-round" />
                    <h2>No RAID {format} composition</h2>
                    <p>Add a raid, then move players from the reserve.</p>
                    <button
                      disabled={!p.can('compositions.manage')}
                      onClick={() => act(() => p.addComposition(format))}
                    >
                      + Add RAID A
                    </button>
                  </div>
                )}
              </section>
              <Reserve
                drag={drag}
                touchMode={touchMode}
                format={format}
                openSpecs={openSpecs}
                picked={picked}
                setPicked={setPicked}
                act={act}
              />
            </div>
          ) : (
            <div className="empty-state">Select an event to prepare its compositions.</div>
          )}
        </main>
      )}
      <footer className="app-footer">
        <span>
          {waiting
            ? 'Server request limit · changes retained'
            : conflicted
              ? 'Review required · draft retained'
              : pending
                ? 'Changes saved locally · awaiting server confirmation'
                : 'Central data loaded · automatic refresh every 30 seconds'}
        </span>
        <span>MoulaPlanner Web</span>
      </footer>
      {menu && (
        <>
          <div className="menu-backdrop" onClick={() => setMenu(null)} />
          <div
            className="spec-menu"
            role="menu"
            style={{ left: menu.x, top: menu.y }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setMenu(null);
            }}
          >
            <div className="menu-title">
              <Name player={menu.player} />
            </div>
            <SpecBranches
              player={menu.player}
              choose={(cls, spec) =>
                act(async () => {
                  setMenu(null);
                  await p.changeSpec(menu.player, spec, cls);
                })
              }
            />
          </div>
        </>
      )}
      {form && context && (
        <EventDialog
          event={form === 'new' ? null : form}
          context={context}
          onClose={() => setForm(null)}
          act={act}
        />
      )}
      {archive && context && (
        <Modal title="Archive Event" onClose={() => setArchive(null)}>
          <p>
            Archive <strong>{archive.title}</strong>? Compositions and registrations will be frozen.
            The Raid-Helper event is preserved.
          </p>
          <label>
            Phase
            <select
              aria-label="Archive phase"
              value={phase}
              onChange={(e) => setPhase(e.target.value)}
            >
              <option value="">Select a phase</option>
              {context.catalogue?.phases
                ?.filter((x: Json) => x.active)
                .map((x: Json) => (
                  <option value={x.id} key={x.id}>
                    {x.name}
                  </option>
                ))}
            </select>
          </label>
          <div className="dialog-actions">
            <button onClick={() => setArchive(null)}>Cancel</button>
            <button
              className="primary"
              disabled={!phase}
              onClick={() =>
                act(async () => {
                  await p.archive(archive, phase);
                  setArchive(null);
                })
              }
            >
              Confirm Archive
            </button>
          </div>
        </Modal>
      )}
      {publish && selected && p.detail && (
        <Publish event={selected} format={format} onClose={() => setPublish(false)} act={act} />
      )}
      {pendingPanel && (
        <Modal title="Synchronization" onClose={() => setPendingPanel(false)}>
          <p>
            {waiting
              ? 'The server requested a pause. The application will resume after the indicated delay.'
              : pending
                ? 'Your changes are saved in this browser until the server confirms them.'
                : 'No changes are waiting for confirmation.'}
          </p>
          {p.ops.map((o) => (
            <div className="operation" key={o.operationId}>
              <b>
                {o.kind.toUpperCase()} · {o.state}
              </b>
              <small>{o.reason || o.operationId}</small>
            </div>
          ))}
          {Object.entries(p.drafts).map(([id, d]) => (
            <div className="operation" key={id}>
              <b>COMPS · {d.conflict ? 'REVIEW REQUIRED' : 'DRAFT'}</b>
              <small>{d.conflict || p.events.find((e) => e.id === id)?.title || id}</small>
              {d.conflict && (
                <button
                  onClick={() => {
                    if (
                      confirm(
                        'Discard this local draft and use the latest server version? Export it first if you need to keep it.',
                      )
                    )
                      act(() => p.discardDraft(id));
                  }}
                >
                  Discard local draft
                </button>
              )}
            </div>
          ))}
          <div className="dialog-actions">
            {pending > 0 && (
              <button
                onClick={() => {
                  const blob = new Blob([p.exportPending()], { type: 'application/json' }),
                    url = URL.createObjectURL(blob),
                    a = document.createElement('a');
                  a.href = url;
                  a.download = 'MoulaPlanner-pending.json';
                  a.click();
                  URL.revokeObjectURL(url);
                }}
              >
                Export pending work
              </button>
            )}
            <button disabled={waiting} onClick={() => p.retry()}>
              Retry connection
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
type Act = (fn: () => unknown) => void;
type OpenSpecs = (
  p: Player,
  e: { clientX: number; clientY: number; preventDefault: () => void },
) => void;
function RaidCard({
  drag,
  touchMode,
  comp,
  picked,
  setPicked,
  openSpecs,
  act,
}: {
  drag: PlayerDrag;
  touchMode: boolean;
  comp: Composition;
  picked: string | null;
  setPicked: (v: string | null) => void;
  openSpecs: OpenSpecs;
  act: Act;
}) {
  const touch = useTouchPlayer(touchMode, openSpecs);
  const detail = p.detail!,
    players = detail.players,
    placed = comp.slots
      .map((s) => players.find((p) => p.id === s.registrationId))
      .filter(Boolean) as Player[];
  const count = (role: string) => placed.filter((p) => p.role === role).length;
  const paladins = placed.filter((p) => p.class === 'PALADIN').length;
  const buffs = [
    ['PRIEST', 'fortitude'],
    ['MAGE', 'intellect'],
    ['WARLOCK', 'shadow'],
    ['DRUID', 'wild'],
    ['SHAMAN', 'windfury'],
    ['WARRIOR', 'shout'],
  ];
  return (
    <article className="raid-card" aria-label={comp.name}>
      <div className="raid-heading">
        <b>{comp.name}</b>
        <strong>
          {comp.slots.length} / {comp.format}
        </strong>
        <span className="role-counts">
          <img src={asset('Roles/tank')} alt="Tank" />
          {count('TANK')}
          <img src={asset('Roles/healer')} alt="Heal" />
          {count('HEAL')}
          <img src={asset('Roles/melee-dps')} alt="DPS" />
          {placed.filter((p) => p.role.startsWith('DPS')).length}
        </span>
      </div>
      <div className="raid-meta">
        <div className="raid-buffs">
          {buffs.map(([cls, icon]) => (
            <img
              key={icon}
              className={placed.some((p) => p.class === cls) ? '' : 'missing'}
              src={asset('Effects/' + icon)}
              alt={icon}
            />
          ))}
          <img
            className={paladins ? '' : 'missing'}
            src={asset('Effects/kings')}
            alt="Blessing of Kings"
          />
          <span>{paladins}</span>
        </div>
        <div className="copy-paste">
          <button
            disabled={!comp.slots.length}
            onClick={() => {
              p.copy = makeCopy(
                comp,
                players,
                p.events.find((e) => e.id === p.selected)?.title || '',
              );
              p.notice = comp.name + ' copied locally.';
              p.emit();
            }}
          >
            Copy
          </button>
          <button
            disabled={!p.copy || !p.can('compositions.manage')}
            onClick={() => {
              if (
                confirm(
                  `Replace ${comp.name} with the copied composition? Players who are not signed up will be skipped.`,
                )
              )
                act(() => p.paste(p.copy!, comp));
            }}
          >
            Paste
          </button>
        </div>
      </div>
      <div className="group-grid">
        {Array.from({ length: comp.format / 5 }, (_, g) => {
          const group = g + 1;
          return (
            <div className="group" key={group}>
              <div className="group-heading">
                <span>GROUP {group}</span>
                <span>{comp.slots.filter((s) => s.group === group).length} / 5</span>
              </div>
              {Array.from({ length: 5 }, (_, i) => {
                const slot = i + 1,
                  row = comp.slots.find((s) => s.group === group && s.slot === slot),
                  player = players.find((p) => p.id === row?.registrationId);
                return (
                  <div
                    key={slot}
                    role="button"
                    tabIndex={0}
                    aria-label={`${comp.name} group ${group} slot ${slot}${player ? ' ' + player.name : ''}`}
                    className={'player-slot ' + (picked === player?.id ? 'picked' : '')}
                    draggable={false}
                    data-player-drop="slot"
                    data-drop-event={detail.eventId}
                    data-drop-format={comp.format}
                    data-drop-composition={comp.id}
                    data-drop-group={group}
                    data-drop-slot={slot}
                    data-drag-event={detail.eventId}
                    data-drag-format={comp.format}
                    onPointerDown={(e) => {
                      touch.start(e, player);
                      drag.start(e, player);
                    }}
                    onPointerMove={(e) => {
                      touch.move(e);
                      drag.move(e);
                    }}
                    onPointerUp={(e) => {
                      touch.end();
                      drag.end(e);
                    }}
                    onPointerCancel={(e) => {
                      touch.cancel();
                      drag.cancel(e);
                    }}
                    onLostPointerCapture={drag.cancel}
                    onDragStart={(e) => e.preventDefault()}
                    onContextMenu={(e) => {
                      if (player) openSpecs(player, e);
                    }}
                    onClick={(e) => {
                      if (drag.consumeClick(e) || touch.consume()) return;
                      if (touchMode && player?.id === picked) {
                        setPicked(null);
                        return;
                      }
                      if (picked) {
                        act(() => p.move(picked, comp.format, comp.id, group, slot));
                        setPicked(null);
                      } else if (player) setPicked(player.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        e.currentTarget.click();
                      }
                      if (player && e.shiftKey && e.key === 'F10') {
                        const r = e.currentTarget.getBoundingClientRect();
                        openSpecs(player, {
                          clientX: r.left,
                          clientY: r.bottom,
                          preventDefault: () => e.preventDefault(),
                        });
                      }
                    }}
                  >
                    {player ? (
                      <>
                        <SpecIcon player={player} />
                        <Name player={player} />
                        {player.status !== 'REGISTERED' && (
                          <small style={{ color: STATUS_COLORS[player.status] }}>
                            [{player.status}]
                          </small>
                        )}
                      </>
                    ) : (
                      <span className="empty-slot">Empty Slot</span>
                    )}
                  </div>
                );
              })}
              <button
                className="clear-group"
                aria-label={`Clear ${comp.name} group ${group}`}
                disabled={!p.can('compositions.manage')}
                onClick={() =>
                  act(() =>
                    p.stage(
                      detail.compositions.map((c) =>
                        c.id === comp.id
                          ? { ...c, slots: c.slots.filter((s) => s.group !== group) }
                          : c,
                      ),
                    ),
                  )
                }
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
      {trace(comp, players).length > 0 && <Trace comp={comp} />}
    </article>
  );
}
function CompositionActions({
  format,
  act,
  onChanged,
}: {
  format: Format;
  act: Act;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const raids = orderedCompositions(p.detail?.compositions || [], format);
  const enabled = !!p.detail && p.can('compositions.manage');
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  return (
    <div
      className="composition-actions"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          close();
        }
      }}
    >
      <button
        ref={button}
        aria-label="Manage raid compositions"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={!enabled}
        onClick={() => setOpen(!open)}
      >
        +
      </button>
      {open && (
        <>
          <div className="composition-menu-shade" onClick={close} />
          <div className="composition-menu" role="menu" aria-label="Raid compositions">
            <button
              role="menuitem"
              disabled={!enabled || raids.length >= 26}
              onClick={() =>
                act(() => {
                  p.addComposition(format);
                  onChanged();
                  close();
                })
              }
            >
              Create composition
            </button>
            {raids.length > 0 && <hr />}
            {raids.map((comp) => (
              <button
                key={comp.id}
                role="menuitem"
                className="danger-text"
                disabled={!enabled}
                onClick={() => {
                  close();
                  if (
                    confirm(
                      `Remove ${comp.name} (RAID ${format})? Its ${comp.slots.length} placed players will return to the reserve. Their event sign-ups are preserved.`,
                    )
                  )
                    act(() => {
                      p.removeComposition(comp.id);
                      onChanged();
                    });
                }}
              >
                Remove {comp.name}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
function Reserve({
  drag,
  touchMode,
  format,
  openSpecs,
  picked,
  setPicked,
  act,
}: {
  drag: PlayerDrag;
  format: Format;
  openSpecs: OpenSpecs;
  picked: string | null;
  setPicked: (v: string | null) => void;
  act: Act;
  touchMode: boolean;
}) {
  const touch = useTouchPlayer(touchMode, openSpecs);
  const [search, setSearch] = useState(''),
    [sort, setSort] = useState('Role');
  const players = reserve(p.detail!, format)
    .filter((p) => p.name.toLowerCase().includes(search.toLowerCase()))
    .sort(
      (a, b) =>
        (sort === 'Role'
          ? a.category.localeCompare(b.category)
          : sort === 'Class'
            ? (a.class || '').localeCompare(b.class || '')
            : 0) || a.name.localeCompare(b.name),
    );
  let group = '';
  return (
    <aside
      className={'reserve' + (sort === 'Non inscrits' ? ' reserve-reminders' : '')}
      data-player-drop={sort === 'Non inscrits' ? undefined : 'reserve'}
      data-drop-event={p.detail!.eventId}
      data-drop-format={format}
    >
      <h3>
        {sort === 'Non inscrits' ? (
          'NON INSCRITS'
        ) : (
          <>
            RESERVE <span>{reserve(p.detail!, format).length}</span>
          </>
        )}
      </h3>
      <div className="reserve-search">
        <Icon name="search" />
        <input
          aria-label="Search reserve"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <div className="reserve-sort">
        {['Role', 'Class', 'Non inscrits'].map((s) => (
          <button
            key={s}
            className={sort === s ? 'active' : ''}
            onClick={() => {
              setSort(s);
              if (s === 'Non inscrits') setPicked(null);
            }}
          >
            {s}
          </button>
        ))}
      </div>
      {picked && sort !== 'Non inscrits' && (
        <button
          className="return-reserve"
          onClick={() =>
            act(() => {
              p.move(picked, format, null);
              setPicked(null);
            })
          }
        >
          Move selected player to reserve
        </button>
      )}
      {sort === 'Non inscrits' ? (
        <UnregisteredMembers
          key={p.detail!.eventId + ':' + p.user?.id}
          eventId={p.detail!.eventId}
          search={search}
        />
      ) : (
        <>
          <div className="reserve-players">
            {players.map((player) => {
              const heading =
                sort === 'Role'
                  ? player.category
                  : sort === 'Class'
                    ? player.class || 'UNKNOWN'
                    : '';
              const show = heading !== group;
              group = heading;
              return (
                <div key={player.id}>
                  {show && heading && <div className="reserve-category">{heading}</div>}
                  <div
                    className={'reserve-player ' + (picked === player.id ? 'picked' : '')}
                    role="button"
                    tabIndex={0}
                    draggable={false}
                    data-drag-event={p.detail!.eventId}
                    data-drag-format={format}
                    onPointerDown={(e) => {
                      touch.start(e, player);
                      drag.start(e, player);
                    }}
                    onPointerMove={(e) => {
                      touch.move(e);
                      drag.move(e);
                    }}
                    onPointerUp={(e) => {
                      touch.end();
                      drag.end(e);
                    }}
                    onPointerCancel={(e) => {
                      touch.cancel();
                      drag.cancel(e);
                    }}
                    onLostPointerCapture={drag.cancel}
                    onDragStart={(e) => e.preventDefault()}
                    onClick={(e) => {
                      if (drag.consumeClick(e) || touch.consume()) return;
                      if (movable(player)) setPicked(picked === player.id ? null : player.id);
                    }}
                    onContextMenu={(e) => openSpecs(player, e)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.click();
                      if (e.shiftKey && e.key === 'F10') {
                        const r = e.currentTarget.getBoundingClientRect();
                        openSpecs(player, {
                          clientX: r.left,
                          clientY: r.bottom,
                          preventDefault: () => e.preventDefault(),
                        });
                      }
                    }}
                  >
                    <SpecIcon player={player} />
                    <Name player={player} />
                    {player.status !== 'REGISTERED' && (
                      <small style={{ color: STATUS_COLORS[player.status] }}>
                        [{player.status}]
                      </small>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </aside>
  );
}
function EventDialog({
  event,
  context,
  onClose,
  act,
}: {
  event: RaidEvent | null;
  context: Json;
  onClose: () => void;
  act: Act;
}) {
  const base = event ? context.events?.find((e: Json) => e.eventId === event.id)?.modify : null;
  const parts = base?.startsAt ? parisParts(base.startsAt) : parisParts(new Date().toISOString());
  const day = `${parts.year}-${parts.month}-${parts.day}`;
  const [f, setF] = useState<EventForm>({
      title: base?.title || '',
      description: base?.description || '',
      date: day,
      time: base ? `${parts.hour}:${parts.minute}` : '20:40',
      channel: channelName(day),
      message: '@Officiers @Goopeur\n**GOOP GOOP**\nINSCRIVEZ-VOUS !\nCordialement',
      raidIds: base?.raidSnapshots?.map((r: Json) => r.id) || [],
    }),
    [customChannel, setCustomChannel] = useState(false),
    [confirming, setConfirming] = useState(false),
    [submitting, setSubmitting] = useState(false),
    [error, setError] = useState('');
  const raids =
    context.catalogue?.raids?.filter(
      (r: Json) => r.active && r.publishable && r.templateId === 'wowforever2',
    ) || [];
  const update = (key: keyof EventForm, value: any) => {
    setF((old) => ({
      ...old,
      [key]: value,
      ...(key === 'date' && !customChannel ? { channel: channelName(value) } : {}),
    }));
    setConfirming(false);
  };
  const submit = async () => {
    setError('');
    try {
      const doc = event ? modifyDocument(f, base, context) : createDocument(f, context);
      if (!confirming) {
        setConfirming(true);
        return;
      }
      setSubmitting(true);
      await p.submitEvent(event ? 'MODIFY_EVENT' : 'CREATE_EVENT', doc, event);
      onClose();
    } catch (e) {
      setError(p.message(e));
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <Modal title={event ? 'Edit Event' : 'Create Event'} onClose={onClose} wide>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          act(submit);
        }}
      >
        <div className="event-form">
          <section>
            <label>
              Event Name *
              <input
                aria-label="Event Name"
                required
                maxLength={256}
                value={f.title}
                onChange={(e) => update('title', e.target.value)}
              />
            </label>
            <fieldset>
              <legend>Raids / Instances *</legend>
              <div className="raid-choices">
                {raids.map((r: Json) => (
                  <label key={r.id}>
                    <input
                      type="checkbox"
                      checked={f.raidIds.includes(r.id)}
                      onChange={(e) =>
                        update(
                          'raidIds',
                          e.target.checked
                            ? [...f.raidIds, r.id]
                            : f.raidIds.filter((id) => id !== r.id),
                        )
                      }
                    />
                    {r.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="two-fields">
              <label>
                Date *
                <input
                  aria-label="Date"
                  required
                  type="date"
                  value={f.date}
                  onChange={(e) => update('date', e.target.value)}
                />
              </label>
              <label>
                Time · Paris
                <input
                  aria-label="Time Paris"
                  required
                  type="time"
                  value={f.time}
                  onChange={(e) => update('time', e.target.value)}
                />
              </label>
            </div>
            <label>
              Sign-ups<strong className="unlimited">Unlimited</strong>
            </label>
            <label>
              Description — optional
              <textarea
                rows={4}
                maxLength={16384}
                value={f.description}
                onChange={(e) => update('description', e.target.value)}
              />
            </label>
            {!event && (
              <label>
                New Discord channel *
                <div className="channel-field">
                  <span>🗓️</span>
                  <input
                    aria-label="New Discord channel"
                    required
                    maxLength={90}
                    value={f.channel}
                    onChange={(e) => {
                      setCustomChannel(true);
                      update('channel', e.target.value);
                    }}
                  />
                </div>
              </label>
            )}
          </section>
          <aside>
            <div className="next-panel">
              <h2>What Happens Next</h2>
              <div className="event-preview">
                <small>EVENT PREVIEW</small>
                <p>
                  {f.date} · {f.time} · Europe/Paris
                  <br />
                  <strong>{f.title || 'Event Name'}</strong>
                  <br />
                  Unlimited sign-ups
                  <br />
                  {!event && '🗓️' + f.channel}
                </p>
              </div>
              <ol>
                <li>
                  <b>Confirm publication</b>
                  <span>Review the event, message and time.</span>
                </li>
                <li>
                  <b>{event ? 'Raid-Helper updates' : 'Channel and Raid-Helper publication'}</b>
                  <span>
                    {event
                      ? 'The existing event is updated.'
                      : 'Create the channel in Raids, then publish the event.'}
                  </span>
                </li>
                <li>
                  <b>Calendar updates</b>
                  <span>Wait for the central confirmation.</span>
                </li>
              </ol>
            </div>
            {!event && (
              <label className="bot-message">
                Discord Message BOT
                <textarea
                  aria-label="Discord Message BOT"
                  rows={5}
                  maxLength={2000}
                  value={f.message}
                  onChange={(e) => update('message', e.target.value)}
                />
                <small>{f.message.length} / 2,000 · GROSSE MOULA</small>
              </label>
            )}
          </aside>
        </div>
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        {confirming && (
          <p className="confirmation">
            Confirm the publication of “{f.title}” on {f.date} at {f.time} Paris?
            {!event &&
              ' This creates a real Discord channel, a Raid-Helper event and sends the message above.'}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button
            className="primary"
            disabled={
              submitting || (event && !base) || !(event ? context.canModify : context.canCreate)
            }
            type="submit"
          >
            {submitting
              ? 'Saving request…'
              : confirming
                ? 'Confirm publication'
                : event
                  ? 'Save Changes'
                  : 'Create & Publish'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
function Publish({
  event,
  format,
  onClose,
  act,
}: {
  event: RaidEvent;
  format: Format;
  onClose: () => void;
  act: Act;
}) {
  const date = event.startsAt
    ? new Date(event.startsAt).toLocaleString('fr-FR', {
        timeZone: 'Europe/Paris',
        dateStyle: 'short',
        timeStyle: 'short',
      })
    : '';
  const [title, setTitle] = useState(`${date} · ${event.title} · RAID ${format}`),
    [messageText, setMessageText] = useState(DEFAULT_PUBLICATION_MESSAGE),
    [sending, setSending] = useState(false),
    [sent, setSent] = useState(false),
    [message, setMessage] = useState('');
  const comps = orderedCompositions(p.detail!.compositions, format),
    players = p.detail!.players;
  const remaining = reserve(p.detail!, format);
  const send = async (destination: 'OFF' | 'EVENT') => {
    if (sent) return;
    if (p.ops.length || Object.keys(p.drafts).length)
      throw Error('Wait for your composition changes to be confirmed before publishing');
    if (
      !confirm(
        `Publish this image and the message below in ${destination === 'OFF' ? 'the officers channel' : 'the selected event channel'}?\n\n${messageText}`,
      )
    )
      return;
    setSending(true);
    try {
      const result = await publishPng(
        { event, comps, players, remaining, title, note: '', messageText, format },
        destination,
      );
      setMessage(result);
      setSent(true);
    } catch (e) {
      setMessage(p.message(e));
    } finally {
      setSending(false);
    }
  };
  return (
    <Modal title={`Publish · RAID ${format}`} onClose={onClose} wide>
      <p className="muted">
        L’image publiée sera générée depuis la dernière composition confirmée au serveur. Les
        révisions utilisées seront conservées.
      </p>
      <div className="publish-actions">
        <input
          aria-label="Publication title"
          value={title}
          maxLength={256}
          onChange={(e) => setTitle(e.target.value)}
        />
        <button
          className="primary"
          disabled={sending || sent || !event.channelId}
          onClick={() => act(() => send('EVENT'))}
        >
          Publish Channel
        </button>
        <button
          className="primary"
          disabled={sending || sent}
          onClick={() => act(() => send('OFF'))}
        >
          Publish Off
        </button>
      </div>
      <div className="publish-grid">
        {comps.map((c) => (
          <article className="publish-raid" key={c.id}>
            <h3>{c.name}</h3>
            <div className="group-grid">
              {Array.from({ length: format / 5 }, (_, g) => (
                <div className="publish-group" key={g}>
                  <div>GROUP {g + 1}</div>
                  {Array.from({ length: 5 }, (_, s) => {
                    const slot = c.slots.find((x) => x.group === g + 1 && x.slot === s + 1),
                      player = players.find((p) => p.id === slot?.registrationId);
                    return (
                      <div className="publish-player" key={s}>
                        {player && (
                          <>
                            <SpecIcon player={player} />
                            <Name player={player} />
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
            {trace(c, players).length > 0 && <Trace comp={c} />}
          </article>
        ))}
      </div>
      <div className="publish-reserves">
        {['REGISTERED', 'BENCH', 'TENTATIVE', 'LATE', 'ABSENT', 'UNKNOWN'].map((status) => {
          const list = remaining.filter((p) => p.status === status);
          return (
            list.length > 0 && (
              <div key={status}>
                <b style={{ color: STATUS_COLORS[status] }}>
                  {status === 'REGISTERED' ? 'BENCH' : status}
                </b>
                {list.map((player, i) => (
                  <span key={player.id}>
                    {i > 0 && <span className="separator"> - </span>}
                    <Name player={player} />
                    {status === 'BENCH' && <small> [BENCH]</small>}
                  </span>
                ))}
              </div>
            )
          );
        })}
      </div>
      <label className="publish-message">
        Discord Message BOT
        <textarea
          className="publish-note"
          aria-label="Discord Message BOT"
          rows={5}
          value={messageText}
          maxLength={PUBLICATION_MESSAGE_LIMIT}
          readOnly={sending || sent}
          onChange={(e) => setMessageText(e.target.value)}
        />
        <small>{messageText.length} / 2,000 · GROSSE MOULA · Published below the image</small>
      </label>
      {message && <p role="status">{message}</p>}
      <div className="dialog-actions">
        <button
          onClick={() =>
            act(async () => {
              const blob = await publishPng(
                { event, comps, players, remaining, title, note: '', messageText, format },
                'DOWNLOAD',
              );
              setMessage(blob);
            })
          }
        >
          Save image
        </button>
      </div>
    </Modal>
  );
}

function MonthCalendar({
  onSelect,
  expandedId,
}: {
  onSelect: (e: RaidEvent) => void;
  expandedId: string | null;
}) {
  const first = p.events.find((e) => e.startsAt)?.startsAt || new Date().toISOString();
  const initial = parisParts(first);
  const [month, setMonth] = useState(`${initial.year}-${initial.month}`);
  const [year, m] = month.split('-').map(Number);
  const offset = (new Date(Date.UTC(year, m - 1, 1)).getUTCDay() + 6) % 7,
    days = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const shift = (n: number) => {
    const d = new Date(Date.UTC(year, m - 1 + n, 1));
    setMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  };
  return (
    <section className="month-calendar">
      <header>
        <button aria-label="Previous month" onClick={() => shift(-1)}>
          <Icon name="chevron-left" />
        </button>
        <h2>
          {new Date(Date.UTC(year, m - 1, 15)).toLocaleDateString('en-GB', {
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
          })}
        </h2>
        <button aria-label="Next month" onClick={() => shift(1)}>
          <Icon name="chevron-right" />
        </button>
      </header>
      <div className="month-grid">
        {['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'].map((d) => (
          <div className="weekday" key={d}>
            {d}
          </div>
        ))}
        {Array.from({ length: Math.ceil((offset + days) / 7) * 7 }, (_, i) => {
          const day = i - offset + 1;
          if (day < 1 || day > days) return <div className="month-day outside" key={i} />;
          const date = `${month}-${String(day).padStart(2, '0')}`;
          return (
            <div className="month-day" key={i}>
              <b>{day}</b>
              {p.events
                .filter((e) => {
                  if (!e.startsAt) return false;
                  const d = parisParts(e.startsAt);
                  return `${d.year}-${d.month}-${d.day}` === date;
                })
                .map((e) => (
                  <button
                    key={e.id}
                    onClick={() => onSelect(e)}
                    aria-expanded={expandedId === e.id}
                    aria-controls={'event-signups-' + e.id}
                  >
                    {e.startsAt &&
                      `${parisParts(e.startsAt).hour}:${parisParts(e.startsAt).minute}`}
                    <strong>{e.title}</strong>
                  </button>
                ))}
            </div>
          );
        })}
      </div>
    </section>
  );
}
