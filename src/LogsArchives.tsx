import { useEffect, useRef, useState } from 'react';
import { planner as p } from './planner.ts';
import { GUILD } from './config.ts';
import { UUID } from './domain.ts';
import { ApiError } from './api.ts';
import { Modal } from './Modal.tsx';
import { LogsResults } from './LogsResults.tsx';
import {
  validateAnalyticsJob,
  type AnalyticsInput,
  type AnalyticsJob,
  type AnalyticsOutput,
} from './logs-domain.ts';
import type { ArchivedRaid } from './archives.ts';
export interface SavedAnalysis {
  id: string;
  eventId: string;
  sourceJobId: string;
  archiveRevision: string;
  savedAt: string;
  input: AnalyticsInput;
  title: string;
  engineVersion: string;
  participantCount: number;
  output?: AnalyticsOutput;
}
const date = (v: string) =>
  new Date(v).toLocaleString('fr-FR', {
    timeZone: 'Europe/Paris',
    dateStyle: 'short',
    timeStyle: 'short',
  });
export function archiveAnalysisResponse(value: unknown, eventId: string) {
  const d = value as {
    schema: number;
    guildId: string;
    eventId: string;
    analyses?: SavedAnalysis[];
    entry?: SavedAnalysis;
  };
  if (!d || d.schema !== 1 || d.guildId !== GUILD || d.eventId !== eventId || !UUID.test(eventId))
    throw Error('Le rattachement à l’archive n’a pas pu être vérifié.');
  const rows = d.analyses ?? (d.entry ? [d.entry] : null);
  if (!Array.isArray(rows) || rows.length > 32)
    throw Error('La liste des analyses archivées est invalide.');
  for (const r of rows) {
    if (
      !r ||
      !UUID.test(r.id) ||
      !UUID.test(r.sourceJobId) ||
      r.eventId !== eventId ||
      !/^[1-9][0-9]{0,17}$/.test(r.archiveRevision) ||
      !Number.isFinite(Date.parse(r.savedAt)) ||
      typeof r.title !== 'string' ||
      r.title.length > 400 ||
      typeof r.engineVersion !== 'string' ||
      !Number.isInteger(r.participantCount) ||
      !r.input ||
      !/^[A-Za-z0-9]{16}$/.test(r.input.report)
    )
      throw Error('L’analyse sauvegardée est invalide.');
    if (r.output)
      validateAnalyticsJob(
        {
          schema: 1,
          guildId: GUILD,
          id: r.sourceJobId,
          status: 'DONE',
          input: r.input,
          progress: { phase: 'done', label: 'Archived', done: 0, total: 0 },
          retryAt: 0,
          output: r.output,
        },
        GUILD,
        r.sourceJobId,
      );
  }
  return d;
}
function message(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === 'ARCHIVE_CHANGED')
      return 'L’archive a changé. La liste a été actualisée ; vérifie ton choix avant de confirmer.';
    if (error.code === 'ANALYSIS_EXPIRED')
      return 'Le cache de cette analyse a expiré. Relance l’analyse avant de la rattacher.';
    if (error.code === 'ANALYSIS_NOT_READY')
      return 'L’analyse doit être terminée avant son rattachement.';
    if (error.code === 'ARCHIVE_NOT_FOUND')
      return 'Cet événement n’est plus disponible dans les archives.';
    if (error.code === 'ARCHIVE_ANALYTICS_LIMIT')
      return 'Cette archive contient déjà 32 analyses sauvegardées.';
    if (error.status === 401 || error.status === 403)
      return 'L’accès staff aux archives doit être confirmé.';
    return 'Le serveur n’a pas confirmé la demande. Tu peux réessayer ; une même analyse ne sera pas ajoutée deux fois.';
  }
  return error instanceof Error ? error.message : 'La demande n’a pas pu être vérifiée.';
}
export function AddAnalyticsToArchive({
  job,
  onClose,
  onSaved,
}: {
  job: AnalyticsJob;
  onClose: () => void;
  onSaved: (title: string) => void;
}) {
  const owner = p.user?.id,
    activeOwner = useRef(owner);
  activeOwner.current = owner;
  const [archives, setArchives] = useState<ArchivedRaid[]>([]),
    [eventId, setEventId] = useState(''),
    [loading, setLoading] = useState(true),
    [saving, setSaving] = useState(false),
    [error, setError] = useState('');
  const mounted = useRef(true);
  useEffect(() => {
    let active = true;
    mounted.current = true;
    const update = () => {
      if (!active || p.user?.id !== owner) return;
      setArchives(p.archives);
      setLoading(p.archivesLoading || p.archivesBusy);
      if (!p.archives.length && p.archivesError) setError(p.archivesError);
    };
    const unsubscribe = p.subscribe(update);
    void p
      .refreshArchives(true)
      .catch((e) => {
        if (active) setError(message(e));
      })
      .finally(update);
    update();
    return () => {
      active = false;
      mounted.current = false;
      unsubscribe();
    };
  }, [owner]);
  async function save() {
    const selected = archives.find((a) => a.id === eventId);
    if (
      !selected ||
      saving ||
      job.status !== 'DONE' ||
      !p.can('events.manage') ||
      !p.can('archives.read')
    )
      return;
    setSaving(true);
    setError('');
    const expectedOwner = owner;
    try {
      const response = archiveAnalysisResponse(
        await p.api.edge('moula-logs-analytics', {
          action: 'ARCHIVE_ADD',
          eventId,
          id: job.id,
          revision: selected.revision,
        }),
        eventId,
      );
      if (!response.entry) throw Error('La sauvegarde n’a pas pu être confirmée.');
      if (mounted.current && activeOwner.current === expectedOwner) onSaved(selected.title);
    } catch (e) {
      if (mounted.current && activeOwner.current === expectedOwner) {
        setError(message(e));
        if (e instanceof ApiError && e.code === 'ARCHIVE_CHANGED') {
          await p.refreshArchives(true);
          if (mounted.current && activeOwner.current === expectedOwner) setArchives(p.archives);
        }
      }
    } finally {
      if (mounted.current && activeOwner.current === expectedOwner) setSaving(false);
    }
  }
  return (
    <Modal title="Add to Archives event" onClose={onClose}>
      <p>
        Conserver une copie durable de <strong>{job.output?.title}</strong>, avec les filtres et
        résultats de cette analyse. Les autres membres du staff la retrouveront dans l’archive
        choisie.
      </p>
      <label>
        Événement archivé
        <select
          aria-label="Événement archivé pour les logs"
          value={eventId}
          onChange={(e) => setEventId(e.target.value)}
          disabled={loading || saving}
        >
          <option value="">
            {loading ? 'Chargement des archives…' : 'Choisir un événement archivé'}
          </option>
          {archives.map((a) => (
            <option value={a.id} key={a.id}>
              {a.title} · {a.startsAt ? date(a.startsAt) : 'Date non renseignée'} ·{' '}
              {a.phases.map((p) => p.name).join(' / ')}
            </option>
          ))}
        </select>
      </label>
      {!loading && !archives.length && <p>Aucun événement archivé disponible.</p>}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <button onClick={onClose} disabled={saving}>
          Cancel
        </button>
        <button
          className="primary"
          disabled={loading || saving || !eventId || !p.can('events.manage')}
          onClick={() => void save()}
        >
          {saving ? 'Sauvegarde…' : 'Add to Archives event'}
        </button>
      </div>
    </Modal>
  );
}
export function ArchivedLogsAnalytics({ raid }: { raid: ArchivedRaid }) {
  const owner = p.user?.id,
    activeOwner = useRef(owner);
  activeOwner.current = owner;
  const [entries, setEntries] = useState<SavedAnalysis[]>([]),
    [selected, setSelected] = useState(''),
    [result, setResult] = useState<SavedAnalysis | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState('');
  const cache = useRef(new Map<string, SavedAnalysis>());
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setEntries([]);
    setSelected('');
    setResult(null);
    cache.current.clear();
    void p.api
      .edge('moula-logs-analytics', { action: 'ARCHIVE_LIST', eventId: raid.id }, true)
      .then((value) => {
        const d = archiveAnalysisResponse(value, raid.id);
        if (active && activeOwner.current === owner) {
          setEntries(d.analyses || []);
          setSelected(d.analyses?.[0]?.id || '');
        }
      })
      .catch((e) => {
        if (active) setError(message(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [raid.id, owner]);
  useEffect(() => {
    if (!selected) return;
    const saved = cache.current.get(selected);
    if (saved) {
      setResult(saved);
      return;
    }
    let active = true;
    setLoading(true);
    setResult(null);
    setError('');
    void p.api
      .edge('moula-logs-analytics', { action: 'ARCHIVE_GET', eventId: raid.id, id: selected }, true)
      .then((value) => {
        const d = archiveAnalysisResponse(value, raid.id);
        if (!d.entry?.output || d.entry.id !== selected)
          throw Error('Le résultat sauvegardé est incomplet.');
        if (active && activeOwner.current === owner) {
          cache.current.set(selected, d.entry);
          setResult(d.entry);
        }
      })
      .catch((e) => {
        if (active) setError(message(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selected, raid.id, owner]);
  return (
    <section className="logs-archive-viewer" aria-label="Logs Analytics de l’archive">
      <div className="logs-archive-toolbar">
        <label>
          Analyse sauvegardée
          <select
            aria-label="Analyse sauvegardée"
            value={selected}
            disabled={!entries.length}
            onChange={(e) => setSelected(e.target.value)}
          >
            {entries.length ? (
              entries.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title} ·{' '}
                  {e.input.mode === 'bosses'
                    ? 'Boss'
                    : e.input.mode === 'trash'
                      ? 'Trash'
                      : 'Boss + trash'}{' '}
                  · {date(e.savedAt)}
                </option>
              ))
            ) : (
              <option value="">Aucune analyse sauvegardée</option>
            )}
          </select>
        </label>
        {result && (
          <span>
            Copie sauvegardée le {date(result.savedAt)} · combat {result.input.fight} ·{' '}
            {result.input.noWipes ? 'sans wipes' : 'wipes inclus'} · {result.engineVersion}
          </span>
        )}
      </div>
      {loading && <p role="status">Lecture de l’analyse sauvegardée…</p>}
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
      {!loading && !error && !entries.length && (
        <p className="subtle">
          Aucune analyse rattachée. Ouvre Logs Analytics, termine une analyse puis utilise « Add to
          Archives event ».
        </p>
      )}
      {result?.output && <LogsResults key={result.id} output={result.output} />}
    </section>
  );
}
