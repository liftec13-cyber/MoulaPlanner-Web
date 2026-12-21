import { memo, useMemo, useState, type CSSProperties } from 'react';
import { asset } from './config.ts';
import { rowTone } from './logs-colors.ts';
import {
  percentageParts,
  percentageText,
  incomingSampleSize,
  type PercentContext,
} from './logs-percent.ts';
import { CLASS_COLORS } from './domain.ts';
import type { AnalyticsCell, AnalyticsView } from './logs-domain.ts';
import {
  visiblePlayers,
  playerGroups,
  castRows,
  cellText,
  cellHasUse,
  type VisiblePlayer,
} from './logs-layout.ts';
const color = (name: string) => CLASS_COLORS[name.toUpperCase()] || '#bec9d7';
function PercentText({ text, context }: { text: string; context: PercentContext }) {
  return (
    <>
      {percentageParts(text, context).map((part, i) =>
        part.assessment ? (
          <span
            key={i}
            className={'logs-percent logs-percent-' + part.assessment.quality}
            title={part.assessment.explanation}
          >
            {part.text}
          </span>
        ) : (
          part.text
        ),
      )}
    </>
  );
}
function Cell({ value, context }: { value: AnalyticsCell; context: PercentContext }) {
  if (typeof value === 'string' || typeof value === 'number')
    return (
      <>
        {value === '' ? (
          <span className="logs-zero">—</span>
        ) : (
          <PercentText text={percentageText(value)} context={context} />
        )}
      </>
    );
  if (!value || typeof value.text !== 'string') return <span className="logs-zero">—</span>;
  let link: string | null = null;
  if (value.url)
    try {
      const u = new URL(value.url);
      if (
        u.protocol === 'https:' &&
        ['forever.warcraftlogs.com', 'vanilla.warcraftlogs.com'].includes(u.hostname)
      )
        link = u.href;
    } catch {
      /* Unverified links stay plain text. */
    }
  return link ? (
    <a href={link} target="_blank" rel="noreferrer">
      <PercentText text={value.text} context={context} />
    </a>
  ) : (
    <PercentText text={value.text} context={context} />
  );
}
function Matrix({
  players,
  rows,
  grouped = true,
  label,
  activeRow,
  onFilter,
  filtered = false,
  sectionId,
  spellClass,
  role,
}: {
  players: VisiblePlayer[];
  rows: (AnalyticsView['sections'][number]['rows'][number] & { index?: number })[];
  grouped?: boolean;
  label: string;
  activeRow?: number;
  onFilter: (row: number) => void;
  filtered?: boolean;
  sectionId: string;
  spellClass?: string;
  role: string;
}) {
  const groups = playerGroups(players);
  const samples = new Map(players.map((p) => [p.index, incomingSampleSize(rows, p.index)]));
  return (
    <div
      className={'logs-matrix-wrap' + (!grouped ? ' logs-matrix-class-wrap' : '')}
      tabIndex={0}
      role="region"
      aria-label={label}
    >
      <table
        className={'logs-matrix' + (!grouped ? ' logs-matrix-single' : '')}
        style={{
          minWidth: 190 + players.length * (filtered ? 105 : grouped ? 72 : 105),
          ...(filtered ? { width: 190 + players.length * 105 } : {}),
        }}
      >
        <colgroup>
          <col style={{ width: 190 }} />
          {players.map((p) => (
            <col key={p.index} />
          ))}
        </colgroup>
        <thead>
          {grouped && (
            <tr className="logs-group-row">
              <th scope="col" rowSpan={2} className="logs-metric-heading">
                Indicateur<small>{rows.length} lignes</small>
              </th>
              {groups.map((g) => (
                <th
                  key={g.className}
                  scope="colgroup"
                  colSpan={g.players.length}
                  style={{ '--logs-class-color': color(g.className) } as CSSProperties}
                >
                  {g.className}
                  <small>{g.players.length}</small>
                </th>
              ))}
            </tr>
          )}
          <tr className="logs-name-row">
            {!grouped && (
              <th scope="col" className="logs-metric-heading">
                Sort / indicateur
              </th>
            )}
            {players.map(({ index, column: c }) => (
              <th
                scope="col"
                key={index}
                title={c.name}
                className="logs-player-heading"
                style={
                  { color: color(c.class), '--logs-class-color': color(c.class) } as CSSProperties
                }
              >
                <img src={asset('Classes/' + c.class.toLowerCase())} alt="" />
                <span>{c.name}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr
              key={r}
              className={
                'logs-tone-' +
                rowTone(row.label, sectionId, spellClass) +
                ' ' +
                (/^(total |# of deaths|relative active|estimated active)/i.test(row.label)
                  ? 'logs-total-row'
                  : '') +
                (activeRow === (row.index ?? r) ? ' logs-filter-row' : '')
              }
            >
              <th scope="row" title={row.label}>
                <button
                  className="logs-row-filter"
                  aria-pressed={activeRow === (row.index ?? r)}
                  onClick={() => onFilter(row.index ?? r)}
                  title="Afficher les joueurs avec une utilisation ou une valeur positive ; recliquer pour réafficher tout le monde."
                >
                  <PercentText
                    text={row.label || 'Part relative'}
                    context={{ label: row.label, section: sectionId, role, location: 'label' }}
                  />
                </button>
              </th>
              {players.map((p) => (
                <td
                  key={p.index}
                  className={cellText(row.cells[p.index]) !== '' ? 'logs-has-value' : ''}
                >
                  <Cell
                    value={row.cells[p.index]}
                    context={{
                      label: row.label,
                      section: sectionId,
                      role: p.column.role || role,
                      playerClass: p.column.class,
                      location: 'value',
                      sampleSize: /incoming.*melee hits/i.test(row.label)
                        ? samples.get(p.index)
                        : undefined,
                    }}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export const LogsMatrix = memo(function LogsMatrix({
  view,
  section,
  search,
}: {
  view: AnalyticsView;
  section: AnalyticsView['sections'][number];
  search: string;
}) {
  const [filter, setFilter] = useState<{ row: number; className?: string } | null>(null);
  const allPlayers = useMemo(() => visiblePlayers(view, search), [view, search]);
  const players = useMemo(
    () =>
      filter
        ? allPlayers.filter(
            (p) =>
              (!filter.className || p.column.class === filter.className) &&
              cellHasUse(section.rows[filter.row]?.cells[p.index]),
          )
        : allPlayers,
    [allPlayers, filter, section],
  );
  const groups = useMemo(() => playerGroups(players), [players]);
  const filterLabel = filter
    ? section.rows[filter.row]?.label ||
      cellText(
        section.rows[filter.row]?.cells[
          view.columns.findIndex((c) => c.type === 'class' && c.class === filter.className)
        ],
      )
    : '';
  const toggle = (row: number, className?: string) =>
    setFilter((old) =>
      old?.row === row && old.className === className ? null : { row, className },
    );
  if (!allPlayers.length && !filter)
    return <div className="logs-empty">Aucun joueur ne correspond à cette sélection.</div>;
  const specific =
    view.casts &&
    ['singleTargetCasts', 'aoeCasts', 'classCooldowns'].includes(section.id) &&
    view.columns.some((c) => c.type === 'class');
  return (
    <div className="logs-data-area">
      <div className="logs-data-caption">
        <strong>{section.title}</strong>
        <span>
          {players.length} joueur{players.length > 1 ? 's' : ''} ·{' '}
          {filter
            ? 'Filtre : ' + filterLabel + ' · recliquer sur la ligne pour tout afficher'
            : specific
              ? 'Sorts regroupés par classe'
              : 'Cliquer sur un indicateur pour filtrer les joueurs'}
        </span>
      </div>
      {specific ? (
        <div className="logs-cast-panels">
          {(filter && !groups.length
            ? playerGroups(allPlayers.filter((p) => p.column.class === filter.className))
            : groups
          ).map((g) => {
            const rows = castRows(view, section, g.className);
            return (
              <section
                className="logs-class-panel"
                key={g.className}
                style={{ '--logs-class-color': color(g.className) } as CSSProperties}
              >
                <header>
                  <img src={asset('Classes/' + g.className.toLowerCase())} alt="" />
                  <strong>{g.className}</strong>
                  <span>
                    {g.players.length} joueur{g.players.length > 1 ? 's' : ''}
                  </span>
                </header>
                {rows.length ? (
                  <Matrix
                    players={players.filter((p) => p.column.class === g.className)}
                    rows={rows}
                    grouped={false}
                    sectionId={section.id}
                    spellClass={g.className}
                    role={view.role}
                    filtered={!!filter}
                    activeRow={filter?.className === g.className ? filter.row : undefined}
                    onFilter={(row) => toggle(row, g.className)}
                    label={g.className + ' · ' + section.title}
                  />
                ) : (
                  <p className="logs-no-metrics">Aucun sort suivi pour cette classe.</p>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <Matrix
          players={groups.flatMap((g) => g.players)}
          filtered={!!filter}
          activeRow={filter?.row}
          onFilter={(row) => toggle(row)}
          rows={section.rows}
          sectionId={section.id}
          role={view.role}
          label={section.title}
        />
      )}
    </div>
  );
});
