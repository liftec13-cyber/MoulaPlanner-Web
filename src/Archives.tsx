import { ArchivedLogsAnalytics } from './LogsArchives.tsx';
import { useEffect, useState } from 'react';
import { planner as p } from './planner.ts';
import { asset } from './config.ts';
import { CLASS_COLORS, STATUS_COLORS, canonical, specFile } from './domain.ts';
import {
  archivePhases,
  archivedReserve,
  type ArchivedRaid,
  type FrozenComposition,
} from './archives.ts';
import { Modal } from './Modal.tsx';
import type { Json, Player, Format } from './types.ts';
type Act = (fn: () => unknown) => void;
const icons = {
  register: 'clipboard-list',
  comps: 'users-round',
  loot: 'inbox',
  note: 'square-pen',
  logs: 'chart-bar-decreasing',
};
const statuses = ['REGISTERED', 'BENCH', 'TENTATIVE', 'LATE', 'ABSENT', 'UNREGISTERED', 'UNKNOWN'];
const label = (s: string) => (s === 'UNREGISTERED' ? 'Withdrawn' : s[0] + s.slice(1).toLowerCase());
const date = (v: string | null) =>
  v
    ? new Date(v).toLocaleString('en-GB', {
        timeZone: 'UTC',
        dateStyle: 'short',
        timeStyle: 'short',
      }) + ' UTC'
    : 'Date unavailable';
function Person({ player, icon = true }: { player: Player; icon?: boolean }) {
  return (
    <span
      className="archived-person"
      title={`${player.name}${player.spec ? ' · ' + player.spec : ''}`}
    >
      {icon && (
        <img
          src={asset(specFile(player.class, player.spec))}
          alt={player.spec || player.class || 'Unknown specialization'}
        />
      )}
      <span style={{ color: CLASS_COLORS[player.class || ''] || '#b4bbc6' }}>{player.name}</span>
    </span>
  );
}
function Register({ raid }: { raid: ArchivedRaid }) {
  const [byClass, setByClass] = useState(false);
  if (!raid.registerRecorded)
    return <p className="subtle">Registrations were not recorded in this historical snapshot.</p>;
  return (
    <section className="archive-register">
      <header>
        <p className="subtle">Frozen registrations · {raid.participants.length} Players</p>
        <button
          aria-pressed={byClass}
          className={byClass ? 'selected' : ''}
          onClick={() => setByClass(!byClass)}
        >
          Class
        </button>
      </header>
      {statuses.map((status) => {
        const list = raid.participants
          .filter((p) => p.status === status)
          .sort(
            (a, b) =>
              (byClass ? (a.class || '~').localeCompare(b.class || '~') : 0) ||
              a.name.localeCompare(b.name),
          );
        return (
          list.length > 0 && (
            <section key={status} aria-label={label(status) + ' registrations'}>
              <h3 style={{ color: STATUS_COLORS[status] || '#949dac' }}>
                {label(status)} ({list.length})
              </h3>
              <div className="archive-register-grid">
                {list.map((player) => (
                  <div key={player.id}>
                    <Person player={player} icon={status === 'REGISTERED'} />
                  </div>
                ))}
              </div>
            </section>
          )
        );
      })}
      {!raid.participants.length && <p>No registrations in the frozen snapshot.</p>}
    </section>
  );
}
function FrozenRaid({ comp }: { comp: FrozenComposition }) {
  const [open, setOpen] = useState(true);
  return (
    <article className="archive-comp" aria-label={`${comp.name} RAID ${comp.format}`}>
      <button className="archive-comp-heading" aria-expanded={open} onClick={() => setOpen(!open)}>
        <img src={asset('Icons/' + (open ? 'chevron-up' : 'chevron-down'))} alt="" />
        {comp.name} · {comp.slots.length} / {comp.format} Players
      </button>
      {open &&
        (comp.slots.length ? (
          <div className={'archive-groups format-' + comp.format}>
            {Array.from({ length: comp.format / 5 }, (_, i) => (
              <section key={i}>
                <h4>G{i + 1}</h4>
                {comp.slots
                  .filter((s) => s.group === i + 1)
                  .sort((a, b) => a.slot - b.slot)
                  .map((s) => (
                    <Person player={s.player} key={s.player.id} />
                  ))}
              </section>
            ))}
          </div>
        ) : (
          <p className="subtle">Composition was empty at archive time.</p>
        ))}
    </article>
  );
}
function Comps({ raid }: { raid: ArchivedRaid }) {
  const formats = ([10, 20, 40] as Format[])
    .filter((f) => raid.compositions.some((c) => c.format === f))
    .sort(
      (a, b) =>
        Number(raid.compositions.some((c) => c.format === b && c.slots.length > 0)) -
          Number(raid.compositions.some((c) => c.format === a && c.slots.length > 0)) || a - b,
    );
  return (
    <div className="archive-comps">
      {formats.map((format) => {
        const remaining = archivedReserve(raid, format);
        return (
          <section key={format} aria-label={'Archived RAID ' + format}>
            <h3>RAID {format}</h3>
            <div className="archive-raid-grid">
              {raid.compositions
                .filter((c) => c.format === format)
                .sort(
                  (a, b) =>
                    a.name.localeCompare(b.name, 'en', { numeric: true }) ||
                    a.id.localeCompare(b.id),
                )
                .map((c) => (
                  <FrozenRaid key={c.id} comp={c} />
                ))}
            </div>
            {raid.registerRecorded && remaining.length > 0 && (
              <section className="archive-reserve">
                <h4>Reserve · {remaining.length} Players</h4>
                <div className="archive-register-grid">
                  {remaining.map((player) => (
                    <Person key={player.id} player={player} />
                  ))}
                </div>
              </section>
            )}
          </section>
        );
      })}
      {!formats.length && <p className="subtle">No composition available in this archive.</p>}
    </div>
  );
}
function Loot({ raid }: { raid: ArchivedRaid }) {
  if (!raid.loot.length)
    return <p className="subtle">No loot attribution was recorded in this archive.</p>;
  return (
    <section className="archive-loot">
      <div className="archive-loot-scroll">
        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th>Player</th>
              <th>Raid / Group</th>
              <th>Boss</th>
            </tr>
          </thead>
          <tbody>
            {raid.loot.map((l) => (
              <tr key={l.id}>
                <td
                  style={{
                    color:
                      ['#949dac', '#ffffff', '#1eff00', '#0070dd', '#a335ee', '#ff8000'][
                        l.quality
                      ] || '#eef0f3',
                  }}
                  title={`Item ${l.itemId}${l.awardedAt ? ' · ' + date(l.awardedAt) : ''}`}
                >
                  {l.itemName || `Item ${l.itemId}`}
                </td>
                <td style={{ color: CLASS_COLORS[l.classCode] || '#b4bbc6' }}>
                  {l.recipientName || 'Not recorded'}
                </td>
                <td>{[l.raidName, l.groupName].filter(Boolean).join(' · ') || 'Not recorded'}</td>
                <td>{l.bossName || 'Not recorded'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
function StaffNote({ raid, act }: { raid: ArchivedRaid; act: Act }) {
  const n = p.archiveAuthority(raid.id)?.staffNote;
  const d =
    p.noteDrafts[raid.id] ||
    (n
      ? {
          text: n.text,
          revision: String(n.revision),
          archiveRevision: String(n.archiveRevision),
          dirty: false,
        }
      : null);
  const [confirmed, setConfirmed] = useState('');
  useEffect(() => {
    p.archiveNotesActive = true;
    act(() => p.refreshArchiveStaff());
    return () => {
      p.archiveNotesActive = false;
    };
  }, [raid.id]);
  useEffect(() => {
    if (n && d?.dirty && d.text === n.text)
      p.saveNoteDraft(raid.id, {
        text: n.text,
        revision: String(n.revision),
        archiveRevision: String(n.archiveRevision),
        dirty: false,
      });
  }, [n?.revision, n?.archiveRevision, d?.text]);
  if (!n || !d)
    return (
      <p className="subtle" role="status">
        {p.archiveStaffError ||
          'Waiting for current signed Staff Note permissions. Any saved draft is preserved.'}
        {p.archiveStaffError
          ? ' Archives and logs remain available. Your note draft is preserved.'
          : ''}
      </p>
    );
  const pending = p.ops.some(
      (o) => o.kind === 'archive' && o.eventId === raid.id && o.state !== 'CONFLICT',
    ),
    dirty = d.dirty && d.text !== n.text;
  const changed =
    d.revision !== String(n.revision) || d.archiveRevision !== String(n.archiveRevision);
  const currentKey = n.revision + '/' + n.archiveRevision;
  const writable =
    n.canWrite === true &&
    p.archiveAuthority(raid.id)?.archive?.canEdit === true &&
    p.can('events.manage');
  return (
    <section className="archive-note">
      <p className="subtle">Shared note · visible and editable by staff only</p>
      <textarea
        aria-label="Staff Note"
        rows={10}
        value={d.text}
        readOnly={!writable || pending}
        maxLength={4096}
        onChange={(e) => {
          setConfirmed('');
          p.saveNoteDraft(raid.id, { ...d, text: e.target.value, dirty: true });
        }}
      />
      <div className="archive-note-footer">
        <button
          className="primary"
          disabled={!writable || pending || !dirty}
          onClick={() =>
            act(async () => {
              if (changed && confirmed !== currentKey) {
                setConfirmed(currentKey);
                return;
              }
              await p.archiveAction(raid.id, 'STAFF_NOTE', String(n.revision), {
                archiveRevision: String(n.archiveRevision),
                noteText: d.text,
              });
            })
          }
        >
          {changed && confirmed === currentKey ? 'Confirm Save' : 'Save Note'}
        </button>
        <span className="subtle">
          {new TextEncoder().encode(d.text).length} / 4096 bytes · Revision {n.revision}
        </span>
      </div>
      {pending && <p role="status">Pending central confirmation. Your text is preserved.</p>}
      {changed && dirty && (
        <div className="archive-note-conflict" role="status">
          <p>
            The central version changed. Review it before confirming replacement with your text.
          </p>
          <label>
            Current central note
            <textarea readOnly rows={5} value={n.text} />
          </label>
        </div>
      )}
    </section>
  );
}
function EditArchive({
  raid,
  onClose,
  act,
}: {
  raid: ArchivedRaid;
  onClose: () => void;
  act: Act;
}) {
  const initialStart = raid.startsAt?.slice(0, 16) || '',
    initialEnd = raid.endsAt?.slice(0, 16) || '';
  const phases = (p.lifecycle?.catalogue?.phases || []).filter((x: Json) => x.active);
  const initialPhase =
    raid.phases.length === 1 && phases.some((x: Json) => x.id === raid.phases[0].id)
      ? raid.phases[0].id
      : '';
  const [title, setTitle] = useState(raid.title),
    [description, setDescription] = useState(raid.description),
    [start, setStart] = useState(initialStart),
    [end, setEnd] = useState(initialEnd),
    [phase, setPhase] = useState(initialPhase),
    [saving, setSaving] = useState(false),
    [error, setError] = useState('');
  const stamp = (value: string, initial: string, original: string | null) =>
    value === initial
      ? original
      : value
        ? new Date(value + 'Z').toISOString().replace('.000Z', 'Z')
        : null;
  return (
    <Modal title="Edit Archive" onClose={onClose}>
      <label>
        Event Name
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={256} />
      </label>
      <label>
        Phase
        <select
          aria-label="Archive edit phase"
          value={phase}
          onChange={(e) => setPhase(e.target.value)}
        >
          <option value="">Keep current phase</option>
          {phases.map((x: Json) => (
            <option value={x.id} key={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Start · UTC
        <input
          aria-label="Archive start UTC"
          type="datetime-local"
          value={start}
          onChange={(e) => setStart(e.target.value)}
        />
      </label>
      <label>
        End · UTC (optional)
        <input
          aria-label="Archive end UTC"
          type="datetime-local"
          value={end}
          onChange={(e) => setEnd(e.target.value)}
        />
      </label>
      <label>
        Description
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} />
      </label>
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <button onClick={onClose}>Cancel</button>
        <button
          className="primary"
          disabled={saving}
          onClick={() =>
            act(async () => {
              setSaving(true);
              setError('');
              try {
                const metadata = {
                  title: title.trim(),
                  description,
                  startsAt: stamp(start, initialStart, raid.startsAt),
                  endsAt: stamp(end, initialEnd, raid.endsAt),
                };
                if (
                  !metadata.title ||
                  new TextEncoder().encode(metadata.title).length > 256 ||
                  /[\x00-\x1f|]/.test(metadata.title) ||
                  new TextEncoder().encode(description).length > 4096
                )
                  throw Error('Use a title up to 256 bytes and a description up to 4096 bytes.');
                if (
                  metadata.startsAt &&
                  metadata.endsAt &&
                  Date.parse(metadata.endsAt) < Date.parse(metadata.startsAt)
                )
                  throw Error('End must be after start.');
                await p.archiveAction(raid.id, 'EDIT_ARCHIVE', raid.revision, {
                  metadataJson: canonical(metadata),
                  ...(phase && phase !== initialPhase ? { phaseId: phase } : {}),
                });
                onClose();
              } catch (e) {
                setError(p.message(e));
              } finally {
                setSaving(false);
              }
            })
          }
        >
          Save
        </button>
      </div>
    </Modal>
  );
}
export function Archives({ act }: { act: Act }) {
  const phases = archivePhases(p.archives, p.lifecycle?.catalogue || null);
  const [phase, setPhase] = useState(''),
    [selected, setSelected] = useState(''),
    [mode, setMode] = useState<keyof typeof icons>('register'),
    [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null),
    [editing, setEditing] = useState<ArchivedRaid | null>(null);
  useEffect(() => {
    if (!phases.some((x) => x.id === phase))
      setPhase(p.archives[0]?.phases[0]?.id || phases[0]?.id || '');
  }, [phases.map((x) => x.id).join('|'), phase]);
  const visible = p.archives.filter((r) => r.phases.some((ph) => ph.id === phase));
  useEffect(() => {
    if (!visible.some((r) => r.id === selected)) setSelected(visible[0]?.id || '');
  }, [visible.map((r) => r.id).join('|'), selected]);
  const raid = visible.find((r) => r.id === selected),
    menuRaid = p.archives.find((r) => r.id === menu?.id),
    authority = menuRaid && p.archiveAuthority(menuRaid.id);
  return (
    <main className="archives-page">
      <nav className="archive-phase-tabs" aria-label="Archive phases">
        {phases.map((ph) => (
          <button
            key={ph.id}
            className={phase === ph.id ? 'selected' : ''}
            onClick={() => {
              setPhase(ph.id);
              setMenu(null);
            }}
          >
            {ph.name}
          </button>
        ))}
      </nav>
      {p.archivesError && (
        <p role="alert" className="error-text">
          {p.archivesError}
          {p.archives.length > 0 ? ' · Previously verified archives are retained.' : ''}
        </p>
      )}
      {p.archivesLoading && (
        <p className="subtle" role="status">
          Updating verified archives…
        </p>
      )}
      <div className="archives-layout">
        <aside className="archive-list" aria-label="Archived events">
          {visible.map((r) => (
            <button
              key={r.id}
              className={r.id === selected ? 'selected' : ''}
              aria-label={'Archive ' + r.title}
              onClick={() => {
                setSelected(r.id);
                setMenu(null);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                if (!p.can('archives.read')) return;
                setSelected(r.id);
                setMenu({
                  id: r.id,
                  x: Math.min(e.clientX, innerWidth - 190),
                  y: Math.min(e.clientY, innerHeight - 100),
                });
                act(() => p.refreshArchiveStaff());
              }}
            >
              <strong>{r.title}</strong>
              <small>{date(r.startsAt)}</small>
              <small>{r.compositions.length} Comps</small>
              <img src={asset('Icons/chevron-right')} alt="" />
            </button>
          ))}
        </aside>
        <section className="archive-detail">
          {raid ? (
            <>
              <header>
                <h1>{raid.title}</h1>
                <p>{date(raid.startsAt)}</p>
                <span className="archive-badge">Archived · frozen snapshot</span>
              </header>
              <div className="archive-metrics">
                <span>
                  <img src={asset('Icons/shield')} alt="" />
                  <small>Phase</small>
                  <b>
                    {raid.phases
                      .map((ph) => phases.find((x) => x.id === ph.id)?.name || ph.name)
                      .join(' / ')}
                  </b>
                </span>
                <span>
                  <img src={asset('Icons/hourglass')} alt="" />
                  <small>Duration</small>
                  <b>
                    {raid.duration === null
                      ? 'Not recorded'
                      : `${Math.floor(raid.duration / 3600)}h ${Math.floor((raid.duration % 3600) / 60)}m`}
                  </b>
                </span>
                <span>
                  <img src={asset('Icons/users-round')} alt="" />
                  <small>Attendance</small>
                  <b>{raid.attendance === null ? 'Not recorded' : raid.attendance + ' Players'}</b>
                </span>
                <span>
                  <img src={asset('Icons/inbox')} alt="" />
                  <small>Compositions</small>
                  <b>{raid.compositions.length} Comps</b>
                </span>
              </div>
              <nav className="archive-content-tabs">
                {(['register', 'comps', 'loot', 'note', 'logs'] as const).map((tab) => (
                  <button
                    key={tab}
                    className={mode === tab ? 'selected' : ''}
                    onClick={() => setMode(tab)}
                  >
                    <img src={asset('Icons/' + icons[tab])} alt="" />
                    {tab === 'logs'
                      ? 'Logs Analytics'
                      : tab === 'note'
                        ? 'Staff Note'
                        : tab[0].toUpperCase() + tab.slice(1)}
                  </button>
                ))}
              </nav>
              {mode === 'register' ? (
                <Register key={raid.id} raid={raid} />
              ) : mode === 'comps' ? (
                <Comps key={raid.id} raid={raid} />
              ) : mode === 'loot' ? (
                <Loot key={raid.id} raid={raid} />
              ) : mode === 'logs' ? (
                <ArchivedLogsAnalytics key={raid.id} raid={raid} />
              ) : (
                <StaffNote key={raid.id} raid={raid} act={act} />
              )}
            </>
          ) : (
            <p className="subtle">
              {p.archivesLoading
                ? 'Loading archives…'
                : phases.length
                  ? 'No archived events in this phase.'
                  : 'No archives to display.'}
            </p>
          )}
        </section>
      </div>
      {menu && menuRaid && (
        <>
          <div className="context-backdrop" onClick={() => setMenu(null)} />
          <div className="spec-menu archive-menu" role="menu" style={{ left: menu.x, top: menu.y }}>
            <button
              role="menuitem"
              disabled={!p.can('events.manage') || authority?.archive?.canEdit !== true}
              onClick={() => {
                setEditing(menuRaid);
                setMenu(null);
              }}
            >
              Edit
            </button>
            <button
              role="menuitem"
              className="danger-text"
              disabled={!p.can('events.delete') || authority?.archive?.canDelete !== true}
              onClick={() =>
                act(async () => {
                  setMenu(null);
                  if (
                    confirm(
                      `Delete “${menuRaid.title}” from shared archives? Frozen loot and audit history are retained. The Raid-Helper event is preserved.`,
                    )
                  )
                    await p.archiveAction(menuRaid.id, 'DELETE_ARCHIVE', menuRaid.revision);
                })
              }
            >
              Delete
            </button>
          </div>
        </>
      )}
      {editing && <EditArchive raid={editing} onClose={() => setEditing(null)} act={act} />}
    </main>
  );
}
