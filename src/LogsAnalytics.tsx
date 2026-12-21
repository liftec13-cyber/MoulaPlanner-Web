import { memo, useEffect, useRef, useState } from 'react';
import { planner as p } from './planner.ts';
import { ApiError } from './api.ts';
import { GUILD, asset } from './config.ts';
import { LogsResults } from './LogsResults.tsx';
import { AddAnalyticsToArchive } from './LogsArchives.tsx';
import {
  reportReference,
  validateAnalyticsJob,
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
export const LogsAnalytics = memo(function LogsAnalytics({
  owner,
  canRead,
  canManage,
}: {
  owner: string;
  canRead: boolean;
  canManage: boolean;
}) {
  const scope = 'moula-web:logs:1:' + owner;
  const [report, setReport] = useState(''),
    [mode, setMode] = useState<AnalyticsInput['mode']>('bosses'),
    [fight, setFight] = useState('all'),
    [noWipes, setNoWipes] = useState(false),
    [zoneVisit, setZoneVisit] = useState<number | null>(null);
  const [job, setJob] = useState<AnalyticsJob | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [tick, setTick] = useState(0);
  const [addingToArchive, setAddingToArchive] = useState(false),
    [archiveNotice, setArchiveNotice] = useState('');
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
    setAddingToArchive(false);
    setArchiveNotice('');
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
      setArchiveNotice('');
      setError('');
      const expectedOwner = owner;
      const d = await call('START', { input });
      if (activeOwner.current !== expectedOwner) return;
      setJob(d);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  const output = job?.status === 'DONE' ? job.output : null;
  const pause = Math.max(0, Math.ceil(((job?.retryAt || 0) - Date.now()) / 1000));
  return (
    <main className={'logs-page' + (output ? ' logs-has-result' : '')}>
      <div className="logs-heading">
        <div>
          <p className="logs-eyebrow">WARCRAFT LOGS</p>
          <h1>Logs Analytics</h1>
        </div>
        <div className="logs-heading-actions">
          <button
            disabled={!output || !canManage || !p.can('archives.read')}
            onClick={() => setAddingToArchive(true)}
          >
            Add to Archives event
          </button>
          <div className="logs-connection-shell">
            <LogsConnection canManage={canManage} />
          </div>
        </div>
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
                /* Wait for a complete report URL. */
              }
            }}
            onBlur={() => {
              try {
                setReport(
                  'https://forever.warcraftlogs.com/reports/' + reportReference(report).code,
                );
              } catch {
                /* Keep incomplete input editable. */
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
          disabled={busy || running(job) || !canRead}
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
          <span>Combat : all, last ou numéro · Reprise automatique de l’analyse interrompue.</span>
        </div>
      </section>
      {archiveNotice && (
        <p role="status" className="logs-archive-notice">
          {archiveNotice}
        </p>
      )}
      {addingToArchive && job?.status === 'DONE' && (
        <AddAnalyticsToArchive
          job={job}
          onClose={() => setAddingToArchive(false)}
          onSaved={(title) => {
            setArchiveNotice('Analyse sauvegardée dans « ' + title + ' ».');
            setAddingToArchive(false);
          }}
        />
      )}
      {error && (
        <div className="logs-error" role="alert">
          {error}
        </div>
      )}
      {job && running(job) && (
        <section className="logs-progress" role="status">
          <div className="logs-progress-top">
            <span className="logs-pulse" />
            <strong>
              {pause
                ? `Pause demandée par Warcraft Logs · reprise dans ${pause} s`
                : job.progress.label}
            </strong>
            {job.progress.total > 0 && (
              <b>
                {job.progress.done} / {job.progress.total} joueurs
              </b>
            )}
          </div>
          {job.progress.phase === 'players' ? (
            <progress
              value={job.progress.done}
              max={Math.max(1, job.progress.total)}
              aria-label="Joueurs analysés"
            />
          ) : (
            <progress aria-label="Collecte des données" />
          )}
          <p>Tu peux changer d’onglet ; l’analyse reprendra à ton retour.</p>
        </section>
      )}
      {job?.status === 'FAILED' && !error && (
        <div className="logs-error" role="alert">
          {job.error || 'L’analyse a été interrompue. La progression est conservée.'}
        </div>
      )}
      {output ? (
        <LogsResults key={job?.id} output={output} />
      ) : (
        !running(job) && (
          <div className="logs-empty">
            <div className="logs-empty-icon">
              <img src={asset('Icons/chart-bar-decreasing')} alt="" />
            </div>
            <h2>Lire le raid, comprendre les écarts.</h2>
            <p>
              Consommables, activité, cooldowns et dégâts évitables : colle un rapport pour comparer
              les joueurs dans les tableaux de chaque rôle.
            </p>
          </div>
        )
      )}
    </main>
  );
});
