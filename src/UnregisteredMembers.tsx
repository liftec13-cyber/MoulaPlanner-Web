import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { planner as p } from './planner.ts';
import { reminderBatches, completedRecipient } from './reminder-batches.ts';
import {
  readUnregistered,
  deliveryHistoryLabel,
  batchFor,
  batchLabel,
  type DeliveryRecord,
  type DeliveryBatch,
  reminderError,
  reminderSendLabel,
  latestReminderSent,
  type ReminderList,
  type ReminderReceipt,
} from './reminders.ts';
export function UnregisteredMembers({ eventId, search }: { eventId: string; search: string }) {
  const owner = p.user?.id || '',
    stamp = useRef(0),
    readBusy = useRef(false),
    nextRead = useRef(0),
    reload = useRef<(force?: boolean) => Promise<void>>(async () => {});
  const batchVersion = useSyncExternalStore(reminderBatches.subscribe, reminderBatches.snapshot),
    job = reminderBatches.get(owner, eventId);
  const [list, setList] = useState<ReminderList | null>(() => job?.list || null),
    [checked, setChecked] = useState(new Set<string>()),
    [storedReceipts, setReceipts] = useState<Record<string, ReminderReceipt | DeliveryRecord>>({}),
    [serverBatch, setServerBatch] = useState<DeliveryBatch | null>(null),
    [loading, setLoading] = useState(!job?.list),
    [readStatus, setStatus] = useState(''),
    [storedSentAt, setLastSentAt] = useState<string | null>(null),
    [fresh, setFresh] = useState(false),
    [readRetryAt, setRetryAt] = useState(0),
    [now, setNow] = useState(Date.now());
  const busy = !!job?.running,
    receipts = { ...storedReceipts, ...job?.receipts },
    lastSentAt = latestReminderSent(storedSentAt, job?.lastSentAt),
    retryAt = Math.max(readRetryAt, job?.retryAt || 0),
    status = readStatus || job?.status || '';
  useEffect(() => {
    const generation = ++stamp.current,
      remembered = reminderBatches.get(owner, eventId);
    setList(remembered?.list || null);
    setChecked(new Set(remembered?.ids.filter((id) => !completedRecipient(remembered, id)) || []));
    setReceipts({});
    setServerBatch(null);
    setLoading(!remembered?.list);
    setStatus('');
    setLastSentAt(null);
    setFresh(false);
    setRetryAt(0);
    readBusy.current = false;
    nextRead.current = 0;
    const load = async (force = false) => {
      if (reminderBatches.get(owner, eventId)?.running || readBusy.current || document.hidden)
        return;
      readBusy.current = true;
      nextRead.current = Date.now() + 30000;
      setLoading(true);
      setStatus('Vérification des inscriptions…');
      try {
        const data = await readUnregistered(p.api, owner, eventId, force);
        if (stamp.current !== generation) return;
        setList(data);
        setReceipts(Object.fromEntries((data.deliveries || []).map((r) => [r.recipientId, r])));
        setServerBatch(data.batch || null);
        reminderBatches.observe(owner, eventId, data);
        setLastSentAt((old) => latestReminderSent(old, data.lastSentAt));
        setFresh(true);
        setRetryAt(0);
        setChecked(
          (old) => new Set([...old].filter((id) => data.members.some((m) => m.id === id))),
        );
        setStatus('');
      } catch (e) {
        if (stamp.current === generation) {
          setFresh(false);
          setStatus(reminderError(e));
          const at = (e as { retryAt?: number }).retryAt || 0;
          setRetryAt(at);
          if (at > Date.now()) nextRead.current = at;
        }
      } finally {
        if (stamp.current === generation) {
          readBusy.current = false;
          setLoading(false);
        }
      }
    };
    reload.current = load;
    void load();
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= nextRead.current) void load();
    }, 1000);
    return () => {
      clearInterval(timer);
      stamp.current++;
      readBusy.current = false;
      reload.current = async () => {};
      // The explicit batch belongs to the page session, not this sidebar.
    };
  }, [owner, eventId]);
  useEffect(() => {
    const current = reminderBatches.get(owner, eventId);
    if (!current) return;
    setChecked((old) => {
      const remaining = [...old].filter((id) => !completedRecipient(current, id));
      return remaining.length === old.size ? old : new Set(remaining);
    });
  }, [batchVersion, owner, eventId]);
  const send = async () => {
    if (busy || !fresh || !list?.canSend || !p.can('events.manage') || !checked.size) return;
    const epoch = p.epoch,
      apiGeneration = p.api.generation;
    setStatus('');
    try {
      await reminderBatches.start({
        api: p.api,
        owner,
        eventId,
        ids: [...checked],
        list,
        allowed: () =>
          p.user?.id === owner &&
          p.selected === eventId &&
          p.epoch === epoch &&
          p.api.generation === apiGeneration &&
          p.can('events.manage'),
        watch: p.subscribe,
      });
    } catch (e) {
      setStatus(reminderError(e));
    }
  };
  const batch = job ? batchFor(job.operationId, job.ids, receipts) : serverBatch;
  const members = (list?.members || []).filter((m) =>
    m.name.toLocaleLowerCase('fr').includes(search.toLocaleLowerCase('fr')),
  );
  return (
    <section className="unregistered-members" aria-label="Non inscrits">
      <div className="unregistered-summary">
        <span>
          {list
            ? `${list.members.length} non inscrit(s) · Officiers / Goopeur`
            : loading
              ? 'Vérification des inscriptions…'
              : 'Non inscrits'}
        </span>
        <button
          className="reminders-refresh"
          disabled={loading || busy || retryAt > now}
          onClick={() => void reload.current(true)}
        >
          Refresh
        </button>
      </div>
      <div className="unregistered-list">
        {members.map((m) => (
          <label key={m.id} className="unregistered-member" title={m.name}>
            <input
              type="checkbox"
              aria-label={`Rappeler ${m.name}`}
              checked={checked.has(m.id)}
              disabled={busy}
              onChange={(e) =>
                setChecked((old) => {
                  const next = new Set(old);
                  if (e.target.checked) next.add(m.id);
                  else next.delete(m.id);
                  return next;
                })
              }
            />
            <span>{m.name}</span>
            <small className={'delivery-' + (receipts[m.id]?.state.toLowerCase() || 'pending')}>
              {receipts[m.id] ? deliveryHistoryLabel(receipts[m.id]) : 'Pas d’envoi enregistré'}
            </small>
          </label>
        ))}
      </div>
      {!list && !loading && <p className="muted">Liste indisponible. Clique sur Refresh.</p>}
      {list && members.length === 0 && <p className="muted">Aucun membre sans réponse.</p>}
      <div className="reminders-footer">
        {batch && (
          <p className="reminder-batch" aria-label="Bilan du dernier lot">
            {batchLabel(batch)}
          </p>
        )}
        <p role="status">
          {retryAt > now
            ? `${busy ? 'Envoi' : 'Lecture'} en pause · reprise dans ${Math.max(1, Math.ceil((retryAt - now) / 1000))} s.`
            : status || `${checked.size} sélectionné(s) · MP avec le GIF et le lien de l’événement`}
        </p>
        <p className="reminder-last-sent" aria-label="Dernier MP envoyé">
          {reminderSendLabel(lastSentAt)}
        </p>
        <button
          className="accent"
          disabled={
            loading ||
            busy ||
            !fresh ||
            !list?.canSend ||
            !p.can('events.manage') ||
            checked.size === 0
          }
          onClick={() => void send()}
        >
          SEND MP{busy ? '…' : ''}
        </button>
      </div>
    </section>
  );
}
