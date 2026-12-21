import { useEffect, useMemo, useRef, useState } from 'react';
import { planner as p } from './planner.ts';
import { ApiError } from './api.ts';
import { GUILD, asset } from './config.ts';
import { CLASS_COLORS } from './domain.ts';
import {
  reportReference,
  validateAnalyticsJob,
  type AnalyticsCell,
  type AnalyticsInput,
  type AnalyticsJob,
} from './logs-domain.ts';
import './logs.css';
import { LogsConnection } from './LogsConnection.tsx';
const running = (job: AnalyticsJob | null) =>
  !!job && ['QUEUED', 'RUNNING', 'WAITING'].includes(job.status);
function message(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === 'WCL_NOT_CONFIGURED')
      return 'La connexion Warcraft Logs doit être configurée côté serveur.';
    if (error.code === 'WCL_ACCESS_DENIED')
      return 'Warcraft Logs a refusé la connexion. Les identifiants serveur doivent être vérifiés.';
    if (error.code === 'WCL_REPORT_UNAVAILABLE' || error.code === 'WCL_REPORT_NOT_FOUND')
      return 'Ce rapport Warcraft Logs est introuvable ou inaccessible.';
    if (error.status === 401 || error.status === 403)
      return 'L’accès staff doit être confirmé. Reconnecte-toi si nécessaire.';
    if (error.status === 429) return 'Une pause a été demandée. La progression est conservée.';
    if (error.code === 'NO_MATCHING_FIGHTS')
      return 'Aucun combat ne correspond aux filtres choisis.';
    return 'L’analyse ne peut pas continuer pour le moment. Le lien et la progression sont conservés.';
  }
  return error instanceof Error ? error.message : 'L’analyse est indisponible.';
}
function Cell({ value }: { value: AnalyticsCell }) {
  if (typeof value === 'string' || typeof value === 'number')
    return <>{value === '' ? '—' : value}</>;
  if (!value || typeof value.text !== 'string') return <>—</>;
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
      /* Unverified links remain plain text. */
    }
  return link ? (
    <a href={link} target="_blank" rel="noreferrer">
      {value.text}
    </a>
  ) : (
    <>{value.text}</>
  );
}
export function LogsAnalytics() {
  const owner = p.user?.id || '',
    scope = 'moula-web:logs:1:' + owner;
  const [report, setReport] = useState(''),
    [mode, setMode] = useState<AnalyticsInput['mode']>('bosses'),
    [fight, setFight] = useState('all'),
    [noWipes, setNoWipes] = useState(false),
    [zoneVisit, setZoneVisit] = useState<number | null>(null);
  const [job, setJob] = useState<AnalyticsJob | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [role, setRole] = useState('General'),
    [casts, setCasts] = useState(false),
    [section, setSection] = useState(''),
    [search, setSearch] = useState(''),
    [tick, setTick] = useState(0);
  const fightTouched = useRef(false),
    activeOwner = useRef(owner);
  activeOwner.current = owner;
  const call = async (action: string, fields: Record<string, unknown>) =>
    validateAnalyticsJob(
      await p.api.edge('moula-logs-analytics', { action, ...fields }, action === 'GET'),
      GUILD,
      typeof fields.id === 'string' ? fields.id : undefined,
    );
  useEffect(() => {
    let active = true;
    setJob(null);
    setError('');
    setReport('');
    try {
      const saved = JSON.parse(localStorage.getItem(scope) || '{}');
      if (saved.input) {
        const r = reportReference(saved.input.report);
        setReport('https://forever.warcraftlogs.com/reports/' + r.code);
        setMode(
          ['bosses', 'trash', 'all'].includes(saved.input.mode) ? saved.input.mode : 'bosses',
        );
        setFight(
          /^(all|last|[1-9][0-9]{0,4})$/.test(saved.input.fight) ? saved.input.fight : 'all',
        );
        setNoWipes(saved.input.noWipes === true);
        setZoneVisit(Number.isInteger(saved.input.zoneVisit) ? saved.input.zoneVisit : null);
      }
      if (/^[a-f0-9-]{36}$/.test(saved.id || ''))
        void call('GET', { id: saved.id })
          .then((d) => {
            if (active) setJob(d);
          })
          .catch((e) => {
            if (active) setError(message(e));
          });
    } catch {
      /* Optional local form cache never authorizes a request. */
    }
    return () => {
      active = false;
    };
  }, [owner]);
  useEffect(() => {
    if (!job) return;
    try {
      localStorage.setItem(scope, JSON.stringify({ id: job.id, input: job.input }));
    } catch {
      /* The central job remains durable. */
    }
  }, [job, scope]);
  useEffect(() => {
    if (!job || !running(job)) return;
    const id = job.id,
      capturedOwner = owner;
    let active = true,
      timer: ReturnType<typeof setTimeout>,
      failures = 0;
    let next = job;
    const run = async () => {
      if (!active || activeOwner.current !== capturedOwner) return;
      const wait = Math.max(
        next.retryAt - Date.now(),
        p.api.retryAt('/functions/v1/moula-logs-analytics', {}) - Date.now(),
      );
      if (wait > 0) {
        timer = setTimeout(() => void run(), Math.min(wait + 100, 86400000));
        return;
      }
      try {
        const d = await call('PUMP', { id });
        if (!active || activeOwner.current !== capturedOwner) return;
        next = d;
        setJob(d);
        setError('');
        failures = 0;
        if (running(d))
          timer = setTimeout(() => void run(), Math.max(2000, d.retryAt - Date.now() + 100));
      } catch (e) {
        if (!active) return;
        setError(message(e));
        failures++;
        if (failures < 5)
          timer = setTimeout(
            () => void run(),
            Math.max(
              e instanceof ApiError ? e.retryAt - Date.now() + 100 : 0,
              Math.min(30000, 2000 * 2 ** failures),
            ),
          );
        else
          setJob({
            ...next,
            status: 'FAILED',
            error: 'La progression est conservée ; relance l’analyse pour reprendre.',
          });
      }
    };
    timer = setTimeout(() => void run(), Math.max(400, job.retryAt - Date.now() + 100));
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [owner, job?.id, job?.status]);
  useEffect(() => {
    if (!running(job)) return;
    const timer = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, [job?.status]);
  void tick;
  async function analyse() {
    if (busy || running(job)) return;
    try {
      const r = reportReference(report);
      if (!/^(all|last|[1-9][0-9]{0,4})$/.test(fight))
        throw Error('Combat : utilise all, last ou le numéro du combat.');
      const input: AnalyticsInput = {
        report: r.code,
        mode,
        fight,
        noWipes: mode === 'trash' ? false : noWipes,
        zoneVisit,
      };
      try {
        localStorage.setItem(scope, JSON.stringify({ input, id: job?.id }));
      } catch {
        /* Optional form cache. */
      }
      setBusy(true);
      setError('');
      const expectedOwner = owner;
      const d = await call('START', { input });
      if (activeOwner.current !== expectedOwner) return;
      setJob(d);
      setRole('General');
      setCasts(false);
      setSection('');
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  const output = job?.status === 'DONE' ? job.output : null;
  const view = output?.views.find(
    (v) => v.role === role && v.casts === (role !== 'General' && casts),
  );
  const visibleSection = view?.sections.find((s) => s.id === section) || view?.sections[0];
  const columnIndices = useMemo(() => {
    if (!view) return [];
    const wanted = view.columns
      .map((c, i) => ({ c, i }))
      .filter(
        ({ c }) =>
          c.type === 'player' &&
          (!search || c.name?.toLocaleLowerCase().includes(search.toLocaleLowerCase())),
      );
    return view.columns
      .map((c, i) => ({ c, i }))
      .filter(({ c, i }) =>
        c.type === 'player'
          ? wanted.some((x) => x.i === i)
          : wanted.some((x) => x.c.class === c.class),
      )
      .map((x) => x.i);
  }, [view, search]);
  const pause = Math.max(0, Math.ceil(((job?.retryAt || 0) - Date.now()) / 1000));
  return (
    <main className="logs-page">
      <div className="logs-heading">
        <div>
          <h1>Logs Analytics</h1>
          <p>Consommables, activité et statistiques du raid.</p>
        </div>
        <img src={asset('Icons/chart-bar-decreasing')} alt="" />
      </div>
      <section className="logs-form" aria-label="Analyse Warcraft Logs">
        <label className="logs-report">
          Rapport Warcraft Logs
          <input
            value={report}
            placeholder="https://forever.warcraftlogs.com/reports/…"
            onChange={(e) => {
              setReport(e.target.value);
              try {
                const r = reportReference(e.target.value);
                if (!fightTouched.current) setFight(r.fight);
              } catch {
                /* Wait for a complete URL. */
              }
            }}
            onBlur={() => {
              try {
                setReport(
                  'https://forever.warcraftlogs.com/reports/' + reportReference(report).code,
                );
              } catch {
                /* Incomplete input remains editable. */
              }
            }}
          />
        </label>
        <label>
          Périmètre
          <select
            value={mode}
            onChange={(e) => {
              setMode(e.target.value as AnalyticsInput['mode']);
              if (e.target.value === 'trash') setNoWipes(false);
            }}
          >
            <option value="bosses">Boss uniquement</option>
            <option value="all">Boss + trash</option>
            <option value="trash">Trash uniquement</option>
          </select>
        </label>
        <label>
          Combat
          <input
            value={fight}
            onChange={(e) => {
              fightTouched.current = true;
              setFight(e.target.value.trim());
            }}
            title="all : tous ; last : dernier ; ou un numéro de combat"
          />
        </label>
        <button
          className="primary logs-analyse"
          disabled={busy || running(job) || !p.can('events.read')}
          onClick={() => void analyse()}
        >
          {busy ? 'Connexion…' : running(job) ? 'Analyse en cours…' : 'Analyser'}
        </button>
        <div className="logs-options">
          <label>
            <input
              type="checkbox"
              checked={noWipes}
              disabled={mode === 'trash'}
              onChange={(e) => setNoWipes(e.target.checked)}
            />{' '}
            Exclure les wipes
          </label>
          {output?.visits.length ? (
            <label>
              Zone
              <select
                value={zoneVisit ?? ''}
                onChange={(e) =>
                  setZoneVisit(e.target.value === '' ? null : Number(e.target.value))
                }
              >
                <option value="">Toutes les zones</option>
                {output.visits.map((v) => (
                  <option key={v.index} value={v.index}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <span>
            Combat : all, last ou numéro. Les analyses terminées sont réutilisées si le rapport n’a
            pas changé.
          </span>
        </div>
      </section>
      <LogsConnection />
      {error && (
        <div className="logs-error" role="alert">
          {error}
        </div>
      )}
      {job && running(job) && (
        <section className="logs-progress" role="status">
          <span className="logs-pulse" />
          <div>
            <strong>
              {pause
                ? `Pause demandée par Warcraft Logs · reprise dans ${pause} s`
                : job.progress.label}
            </strong>
            <p>
              {job.progress.total ? `${job.progress.done} / ${job.progress.total} joueurs · ` : ''}
              Tu peux changer d’onglet ; l’analyse reprendra à ton retour.
            </p>
          </div>
        </section>
      )}
      {job?.status === 'FAILED' && !error && (
        <div className="logs-error" role="alert">
          {job.error || 'L’analyse a été interrompue. La progression est conservée.'}
        </div>
      )}
      {output ? (
        <section className="logs-results" aria-label="Résultats de l’analyse">
          <div className="logs-report-heading">
            <div>
              <h2>{output.title}</h2>
              <span>
                {output.participantCount} joueurs · {Math.floor(output.raidDuration / 3600000)} h{' '}
                {Math.floor(output.raidDuration / 60000) % 60} min
              </span>
            </div>
            <a
              href={'https://forever.warcraftlogs.com/reports/' + output.report}
              target="_blank"
              rel="noreferrer"
            >
              Voir sur Warcraft Logs ↗
            </a>
          </div>
          {output.warnings.length > 0 && (
            <div className="logs-warning" role="status">
              Certaines mesures sont incomplètes ({output.warnings.length}). Les valeurs absentes
              restent signalées par un tiret.
            </div>
          )}
          <div className="logs-role-tabs" role="tablist" aria-label="Rôles">
            {['General', 'Caster', 'Healer', 'Physical', 'Tank'].map((r) => (
              <button
                key={r}
                role="tab"
                aria-selected={role === r}
                className={role === r ? 'selected' : ''}
                onClick={() => {
                  setRole(r);
                  setSection('');
                }}
              >
                {r}
                <small>
                  {output.views
                    .find((v) => v.role === r && !v.casts)
                    ?.columns.filter((c) => c.type === 'player').length || 0}
                </small>
              </button>
            ))}
          </div>
          <div className="logs-table-controls">
            {role !== 'General' && (
              <label className="logs-casts">
                <input
                  type="checkbox"
                  checked={casts}
                  onChange={(e) => {
                    setCasts(e.target.checked);
                    setSection('');
                  }}
                />{' '}
                Sorts / activité
              </label>
            )}
            <label>
              Tableau
              <select value={visibleSection?.id || ''} onChange={(e) => setSection(e.target.value)}>
                {view?.sections.map((s) => (
                  <option value={s.id} key={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </label>
            <input
              aria-label="Rechercher un joueur dans les logs"
              placeholder="Rechercher un joueur…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {view &&
          visibleSection &&
          columnIndices.some((i) => view.columns[i].type === 'player') ? (
            <div className="logs-grid-wrap">
              <table className="logs-grid">
                <thead>
                  <tr>
                    <th scope="col">{visibleSection.title}</th>
                    {columnIndices.map((i) => {
                      const c = view.columns[i];
                      return (
                        <th
                          key={i}
                          scope="col"
                          className={c.type === 'class' ? 'logs-class-column' : ''}
                          style={{ color: CLASS_COLORS[c.class.toUpperCase()] || '#e4e9ef' }}
                        >
                          {c.type === 'player' ? (
                            <>
                              <img src={asset('Classes/' + c.class.toLowerCase())} alt={c.class} />
                              {c.name}
                            </>
                          ) : (
                            c.class
                          )}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {visibleSection.rows.map((row, r) => (
                    <tr key={r}>
                      <th scope="row">{row.label || 'Part relative'}</th>
                      {columnIndices.map((i) => (
                        <td
                          key={i}
                          className={view.columns[i].type === 'class' ? 'logs-class-column' : ''}
                        >
                          <Cell value={row.cells[i]} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="logs-empty">Aucun joueur ne correspond à cette sélection.</div>
          )}
        </section>
      ) : (
        !running(job) && (
          <div className="logs-empty">
            <img src={asset('Icons/chart-bar-decreasing')} alt="" />
            <h2>Analyser un raid</h2>
            <p>
              Colle le lien du rapport pour retrouver les consommables, sorts, cooldowns, dégâts
              évitables et statistiques par rôle.
            </p>
          </div>
        )
      )}
    </main>
  );
}
