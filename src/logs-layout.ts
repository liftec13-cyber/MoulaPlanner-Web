import type { AnalyticsCell, AnalyticsColumn, AnalyticsView } from './logs-domain.ts';
export type VisiblePlayer = { index: number; column: AnalyticsColumn };
export function visiblePlayers(view: AnalyticsView, search: string): VisiblePlayer[] {
  const query = search.trim().toLocaleLowerCase();
  return view.columns.flatMap((column, index) =>
    column.type === 'player' && (!query || column.name?.toLocaleLowerCase().includes(query))
      ? [{ index, column }]
      : [],
  );
}
export function playerGroups(players: VisiblePlayer[]) {
  const groups: { className: string; players: VisiblePlayer[] }[] = [];
  for (const player of players) {
    let group = groups.find((g) => g.className === player.column.class);
    if (!group) {
      group = { className: player.column.class, players: [] };
      groups.push(group);
    }
    group.players.push(player);
  }
  return groups;
}
export function cellText(value: AnalyticsCell | undefined): string {
  return value == null ? '' : typeof value === 'object' ? value.text : String(value);
}
export function castRows(
  view: AnalyticsView,
  section: AnalyticsView['sections'][number],
  className: string,
) {
  const classIndex = view.columns.findIndex((c) => c.type === 'class' && c.class === className);
  return section.rows.flatMap((row, index) => {
    const label = row.label || cellText(row.cells[classIndex]);
    // The class column carries spell names; retain every named spell, including zero uses.
    if (!label) return [];
    return [{ ...row, label, index }];
  });
}

/** Values are the original quantities, never inferred from CSS or placeholder dashes. */
export function cellHasUse(value: AnalyticsCell | undefined): boolean {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0;
  if (value && typeof value === 'object' && typeof value.value === 'number')
    return Number.isFinite(value.value) && value.value > 0;
  const text = cellText(value).trim();
  if (!text || /^[—–-]+$/.test(text)) return false;
  if (/^\d+:\d+(?::\d+)?$/.test(text)) return text.split(':').some((n) => Number(n) > 0);
  const match = text.match(/^[-+]?\d+(?:[.,]\d+)?/);
  return !!match && Number(match[0].replace(',', '.')) > 0;
}
