import type { ReactNode } from 'react';
import { asset } from './config.ts';
import { CLASS_COLORS, STATUS_COLORS, parisParts, specFile } from './domain.ts';
import type { EventDetail, Player, RaidEvent } from './types.ts';

const statuses = ['REGISTERED', 'TENTATIVE', 'LATE', 'BENCH', 'ABSENT'] as const;
const labels = {
  REGISTERED: 'Registered',
  TENTATIVE: 'Tentative',
  LATE: 'Late',
  BENCH: 'Bench',
  ABSENT: 'Absent',
};
function PlayerName({ player }: { player: Player }) {
  return (
    <div
      className="calendar-player"
      title={`${player.name} · ${player.spec || 'Unknown specialization'}`}
    >
      <img
        className="spec-icon"
        src={asset(specFile(player.class, player.spec))}
        alt={player.spec || 'Unknown specialization'}
      />
      <span style={{ color: CLASS_COLORS[player.class || ''] || '#b4bbc6' }}>{player.name}</span>
    </div>
  );
}
function role(player: Player) {
  return player.role === 'TANK'
    ? 'Tank'
    : ['HEAL', 'HEALER'].includes(player.role)
      ? 'Heal'
      : ['DPS', 'DPS_MELEE', 'DPS_RANGED'].includes(player.role)
        ? 'DPS'
        : 'Unknown';
}
export function CalendarEvent({
  event,
  detail,
  expanded,
  loading,
  onToggle,
  onComps,
  actions,
  month = false,
}: {
  event: RaidEvent;
  detail: EventDetail | null;
  expanded: boolean;
  loading: boolean;
  onToggle: () => void;
  onComps: () => void;
  actions: ReactNode;
  month?: boolean;
}) {
  const date = event.startsAt ? parisParts(event.startsAt) : null;
  const players =
    detail?.eventId === event.id ? detail.players.filter((p) => p.status !== 'UNREGISTERED') : null;
  const registered = players?.filter((p) => p.status === 'REGISTERED') || [];
  const counts = players
    ? [players.length, ...statuses.map((s) => players.filter((p) => p.status === s).length)]
    : null;
  const regionId = 'event-signups-' + event.id;
  return (
    <article
      className={'event-row' + (month ? ' month-selected-event' : '')}
      aria-label={event.title}
    >
      <div className="date-block">
        <b>{date?.day || '—'}</b>
        <span>
          {date
            ? new Date(event.startsAt!).toLocaleDateString('en-GB', {
                month: 'short',
                year: 'numeric',
                timeZone: 'Europe/Paris',
              })
            : 'DATE UNKNOWN'}
        </span>
      </div>
      <div className="event-shell">
        <div
          className="event-card"
          onClick={(e) => {
            if (!(e.target as HTMLElement).closest('button')) onToggle();
          }}
        >
          <div className="event-art">
            <img src={asset('Icons/swords')} alt="" />
          </div>
          <button
            className="event-main"
            onClick={onToggle}
            aria-expanded={expanded}
            aria-controls={regionId}
          >
            <h2>{event.title}</h2>
            <span>
              {date ? `${date.hour}:${date.minute}` : 'Time not recorded'}{' '}
              <span className="event-zone">· Paris</span>
            </span>
          </button>
          <div className="event-signups" aria-label="Registration counts">
            {['All', ...statuses.map((s) => labels[s])].map((label, i) => (
              <span
                className="signup-count"
                key={label}
                title={label + ': ' + (counts?.[i] ?? 'open event to load')}
                aria-label={label + ': ' + (counts?.[i] ?? 'not loaded')}
              >
                <i style={{ background: i === 0 ? '#b4bbc6' : STATUS_COLORS[statuses[i - 1]] }} />
                <b>{counts?.[i] ?? '—'}</b>
              </span>
            ))}
          </div>
          <div className="calendar-actions">
            <button className="open-comps" onClick={onComps}>
              COMPS <img src={asset('Icons/chevron-right')} alt="" />
            </button>
            <button
              className="expand-event"
              aria-label={(expanded ? 'Collapse ' : 'Expand ') + event.title}
              aria-expanded={expanded}
              aria-controls={regionId}
              onClick={onToggle}
            >
              <img src={asset(expanded ? 'Icons/chevron-up' : 'Icons/chevron-down')} alt="" />
            </button>
            {actions}
          </div>
        </div>
        {expanded && (
          <section
            className="calendar-detail"
            id={regionId}
            aria-label={'Sign-ups ' + event.title}
            aria-busy={loading}
          >
            {!players ? (
              <p className="subtle" role="status">
                {loading
                  ? 'Loading sign-ups…'
                  : 'Sign-ups could not be loaded. Close and reopen the event to retry.'}
              </p>
            ) : (
              <>
                <div className="calendar-players-panel">
                  <header>
                    <h3>{event.title}</h3>
                    <div className="calendar-role-summary">
                      {(['Tank', 'Heal', 'DPS'] as const).map((name, i) => (
                        <span key={name}>
                          <img src={asset('Roles/' + ['tank', 'healer', 'melee-dps'][i])} alt="" />
                          {name} {registered.filter((p) => role(p) === name).length}
                        </span>
                      ))}
                    </div>
                  </header>
                  <div className="calendar-role-columns">
                    {(['Tank', 'Heal', 'DPS', 'Unknown'] as const).map((name) => {
                      const list = (name === 'Unknown' ? players : registered).filter(
                        (p) =>
                          role(p) === name && (p.status === 'REGISTERED' || p.status === 'UNKNOWN'),
                      );
                      return (
                        (name !== 'Unknown' || list.length > 0) && (
                          <section
                            key={name}
                            className={'calendar-role role-' + name.toLowerCase()}
                            aria-label={name + ' sign-ups'}
                          >
                            <h4>
                              {name} ({list.length})
                            </h4>
                            <div>
                              {list.map((player) => (
                                <PlayerName key={player.id} player={player} />
                              ))}
                            </div>
                          </section>
                        )
                      );
                    })}
                  </div>
                  <div className="calendar-secondary-statuses">
                    {statuses.slice(1).map((status) => {
                      const list = players.filter((p) => p.status === status);
                      return (
                        <section key={status} aria-label={labels[status] + ' sign-ups'}>
                          <h4 style={{ color: STATUS_COLORS[status] }}>
                            {labels[status]} ({list.length})
                          </h4>
                          {list.map((player) => (
                            <PlayerName key={player.id} player={player} />
                          ))}
                        </section>
                      );
                    })}
                  </div>
                  {players.length === 0 && <p className="subtle">No sign-ups for this event.</p>}
                </div>
                <aside className="calendar-description">
                  <h3>Description</h3>
                  <p>{event.description || 'No description.'}</p>
                </aside>
              </>
            )}
          </section>
        )}
      </div>
    </article>
  );
}
