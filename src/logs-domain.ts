export interface AnalyticsInput {
  report: string;
  mode: 'bosses' | 'trash' | 'all';
  fight: string;
  noWipes: boolean;
  zoneVisit: number | null;
}
export type AnalyticsCell = string | number | { text: string; value?: number; url?: string };
export interface AnalyticsColumn {
  type: 'player' | 'class';
  id?: number;
  name?: string;
  class: string;
  role?: string;
}
export interface AnalyticsView {
  id: string;
  role: string;
  casts: boolean;
  columns: AnalyticsColumn[];
  sections: { id: string; title: string; rows: { label: string; cells: AnalyticsCell[] }[] }[];
}
export interface GearCombat {
  id: number;
  bossId: number;
  name: string;
  kind: 'boss';
  attempt: number;
  startsAt: number | null;
}
export function gearCombatLabel(combat: GearCombat) {
  return `${combat.name} · Essai ${combat.attempt}`;
}

export interface GearIssue {
  kind: 'missing' | 'bad' | 'undead' | 'good';
  itemId: number;
  slot: number;
  item: string;
  enchant: string | null;
  enchantName: string;
  reason: string;
  boss?: string;
  combatIds?: number[];
}
export function gearIssueCombatSummary(issue: GearIssue, combats: GearCombat[] = []) {
  const wanted = new Set(issue.combatIds || []);
  const found = combats.filter((c) => wanted.has(c.id));
  const bosses = new Set(found.map((c) => c.bossId));
  const details = found.map(gearCombatLabel).join('\n');
  if (bosses.size > 1) return { text: `${bosses.size} boss`, details };
  if (found.length > 1) return { text: `${found[0].name} · ${found.length} essais`, details };
  if (found.length === 1) return { text: gearCombatLabel(found[0]), details };
  return {
    text: issue.boss ? `${issue.boss} · Ancien relevé` : 'Combat non renseigné · Ancienne analyse',
    details: '',
  };
}
export interface GearIssuesOutput {
  schema: 1;
  rulesVersion: string;
  configVersion: string;
  provenance?: 'combat-summary';
  scope?: 'bosses';
  combats?: GearCombat[];
  players: {
    id: number;
    name: string;
    class: string;
    available: boolean;
    checkedCombatIds?: number[];
    issues: GearIssue[];
    good: GearIssue[];
  }[];
}
export interface AnalyticsOutput {
  schema: 1;
  engineVersion: string;
  gearIssues?: GearIssuesOutput;
  report: string;
  title: string;
  raidDuration: number;
  participantCount: number;
  views: AnalyticsView[];
  warnings: string[];
  visits: { index: number; label: string }[];
  fights: { id: number; name: string; boss: number; kill?: boolean }[];
}
export interface AnalyticsJob {
  schema: 1;
  guildId: string;
  id: string;
  status: 'QUEUED' | 'RUNNING' | 'WAITING' | 'DONE' | 'FAILED';
  input: AnalyticsInput;
  progress: { phase: string; label: string; done: number; total: number };
  retryAt: number;
  error?: string;
  output?: AnalyticsOutput;
}
export function reportReference(value: string) {
  const text = value.trim();
  if (/^[A-Za-z0-9]{16}$/.test(text)) return { code: text, fight: 'all' };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw Error('Colle le lien du rapport Warcraft Logs Forever.');
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    !(
      /^(?:[a-z]{2}\.)?forever\.warcraftlogs\.com$/.test(url.hostname) ||
      url.hostname === 'www.warcraftlogs.com'
    )
  )
    throw Error('Utilise un lien Warcraft Logs Forever.');
  const match = url.pathname.match(/^\/reports\/([A-Za-z0-9]{16})\/?$/);
  if (!match) throw Error('Le lien du rapport est incomplet.');
  const hint =
    url.searchParams.get('fight') || new URLSearchParams(url.hash.slice(1)).get('fight') || 'all';
  return {
    code: match[1],
    fight: hint === 'last' || /^[1-9][0-9]{0,4}$/.test(hint) ? hint : 'all',
  };
}
export function validateAnalyticsJob(
  value: unknown,
  guild: string,
  expected?: string,
): AnalyticsJob {
  const d = value as AnalyticsJob;
  if (
    !d ||
    d.schema !== 1 ||
    d.guildId !== guild ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(d.id) ||
    (expected && d.id !== expected) ||
    !['QUEUED', 'RUNNING', 'WAITING', 'DONE', 'FAILED'].includes(d.status) ||
    !d.input ||
    !d.progress ||
    !Number.isFinite(d.retryAt) ||
    typeof d.progress.label !== 'string'
  )
    throw Error('La réponse de l’analyse n’a pas pu être vérifiée.');
  if (d.status === 'DONE') {
    const o = d.output;
    if (
      !o ||
      o.schema !== 1 ||
      o.report !== d.input.report ||
      typeof o.title !== 'string' ||
      !Number.isFinite(o.raidDuration) ||
      !Number.isInteger(o.participantCount) ||
      !Array.isArray(o.views) ||
      o.views.length !== 9 ||
      !Array.isArray(o.warnings) ||
      o.warnings.length > 128 ||
      o.warnings.some((w) => typeof w !== 'string') ||
      !Array.isArray(o.visits) ||
      !Array.isArray(o.fights)
    )
      throw Error('Le résultat de l’analyse est incomplet.');
    if (o.gearIssues) {
      const g = o.gearIssues;
      const combatIds = new Set((Array.isArray(g.combats) ? g.combats : []).map((c) => c?.id));
      const validIds = (ids: unknown) =>
        Array.isArray(ids) &&
        ids.length <= 4000 &&
        new Set(ids).size === ids.length &&
        ids.every((id) => Number.isInteger(id) && combatIds.has(id));
      if (
        (g.provenance !== undefined && g.provenance !== 'combat-summary') ||
        (g.provenance === 'combat-summary' && !Array.isArray(g.combats)) ||
        (g.combats !== undefined &&
          (!Array.isArray(g.combats) ||
            g.combats.length > 4000 ||
            combatIds.size !== g.combats.length ||
            g.combats.some(
              (c) =>
                !c ||
                !Number.isInteger(c.id) ||
                c.id < 1 ||
                !Number.isInteger(c.bossId) ||
                c.bossId < 1 ||
                typeof c.name !== 'string' ||
                c.name.length > 400 ||
                c.kind !== 'boss' ||
                !Number.isInteger(c.attempt) ||
                c.attempt < 1 ||
                (c.startsAt !== null && (!Number.isFinite(c.startsAt) || c.startsAt <= 0)),
            )))
      )
        throw Error('Les combats du contrôle des équipements sont invalides.');
      if (
        g.schema !== 1 ||
        typeof g.rulesVersion !== 'string' ||
        typeof g.configVersion !== 'string' ||
        !Array.isArray(g.players) ||
        g.players.length > 100 ||
        g.players.some(
          (p) =>
            !Number.isInteger(p.id) ||
            typeof p.name !== 'string' ||
            p.name.length > 400 ||
            typeof p.class !== 'string' ||
            typeof p.available !== 'boolean' ||
            (p.checkedCombatIds !== undefined && !validIds(p.checkedCombatIds)) ||
            ![p.issues, p.good].every(
              (items) =>
                Array.isArray(items) &&
                items.length <= 256 &&
                items.every(
                  (i) =>
                    ['missing', 'bad', 'undead', 'good'].includes(i.kind) &&
                    Number.isFinite(i.itemId) &&
                    Number.isFinite(i.slot) &&
                    typeof i.item === 'string' &&
                    typeof i.reason === 'string' &&
                    typeof i.enchantName === 'string' &&
                    (i.enchant === null || typeof i.enchant === 'string') &&
                    (i.boss === undefined || typeof i.boss === 'string') &&
                    (i.combatIds === undefined
                      ? g.provenance !== 'combat-summary'
                      : validIds(i.combatIds) && i.combatIds.length > 0),
                ),
            ),
        )
      )
        throw Error('Le contrôle des équipements est incomplet.');
    }
    for (const v of o.views)
      if (
        !v ||
        !Array.isArray(v.columns) ||
        v.columns.length > 120 ||
        !Array.isArray(v.sections) ||
        v.sections.length > 16 ||
        v.sections.some(
          (s) =>
            !Array.isArray(s.rows) ||
            s.rows.length > 512 ||
            s.rows.some(
              (r) =>
                typeof r.label !== 'string' ||
                !Array.isArray(r.cells) ||
                r.cells.length !== v.columns.length,
            ),
        )
      )
        throw Error('Les tableaux de l’analyse sont invalides.');
  }
  return d;
}
