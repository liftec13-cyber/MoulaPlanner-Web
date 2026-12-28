import { useEffect, useRef, useState } from 'react';
import { planner as p } from './planner.ts';
import {
  readUnregistered,
  sendReminder,
  prepareReminders,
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
    working = useRef(false),
    op = useRef(crypto.randomUUID()),
    readBusy = useRef(false),
    nextRead = useRef(0),
    reload = useRef<(force?: boolean) => Promise<void>>(async () => {});
  const [list, setList] = useState<ReminderList | null>(null),
    [checked, setChecked] = useState(new Set<string>()),
    [receipts, setReceipts] = useState<Record<string, ReminderReceipt | DeliveryRecord>>({}),
    [serverBatch, setServerBatch] = useState<DeliveryBatch | null>(null),
    [localBatch, setLocalBatch] = useState<{ operationId: string; ids: string[] } | null>(null),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [status, setStatus] = useState(''),
    [lastSentAt, setLastSentAt] = useState<string | null>(null),
    [fresh, setFresh] = useState(false),
    [retryAt, setRetryAt] = useState(0),
    [now, setNow] = useState(Date.now());
  useEffect(() => {
    const generation = ++stamp.current;
    op.current = crypto.randomUUID();
    working.current = false;
    setList(null);
    setChecked(new Set());
    setReceipts({});
    setServerBatch(null);
    setLocalBatch(null);
    setBusy(false);
    setLoading(true);
    setStatus('');
    setLastSentAt(null);
    setFresh(false);
    setRetryAt(0);
    readBusy.current = false;
    nextRead.current = 0;
    const load = async (force = false) => {
      if (working.current || readBusy.current || document.hidden) return;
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
        setLocalBatch(null);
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
      working.current = false;
      readBusy.current = false;
      reload.current = async () => {};
    };
  }, [owner, eventId]);
  const send = async () => {
    if (working.current || !fresh || !list?.canSend || !p.can('events.manage') || !checked.size)
      return;
    const generation = stamp.current,
      ids = [...checked];
    working.current = true;
    setBusy(true);
    setStatus('Envoi des rappels…');
    try {
      const prepared = await prepareReminders(p.api, owner, eventId, op.current, ids);
      if (stamp.current !== generation) return;
      setReceipts(Object.fromEntries(prepared.deliveries.map((r) => [r.recipientId, r])));
      setServerBatch(prepared.batch);
      setLocalBatch({ operationId: op.current, ids });
      for (let i = 0; i < ids.length; i++) {
        if (stamp.current !== generation) break;
        if (i > 0) await new Promise((resolve) => setTimeout(resolve, 2100));
        if (stamp.current !== generation) break;
        let result: ReminderReceipt;
        for (let attempt = 0; ; attempt++) {
          try {
            result = await sendReminder(p.api, owner, eventId, op.current, ids[i]);
            break;
          } catch (e) {
            const err = e as { status?: number; retryAt?: number };
            const wait = (err.retryAt || 0) - Date.now();
            if (err.status !== 429 || attempt >= 2 || wait <= 0 || wait > 60000) throw e;
            setRetryAt(err.retryAt!);
            setStatus('En pause · reprise du lot après le délai Discord');
            while (Date.now() < err.retryAt!) {
              await new Promise((r) => setTimeout(r, 250));
              if (stamp.current !== generation) return;
            }
            setRetryAt(0);
          }
        }
        if (stamp.current !== generation) break;
        setReceipts((old) => ({ ...old, [ids[i]]: result }));
        if (result.state === 'SENT') setLastSentAt((old) => latestReminderSent(old, result.sentAt));
        setChecked((old) => {
          const next = new Set(old);
          next.delete(ids[i]);
          return next;
        });
        setStatus(`${i + 1} / ${ids.length} traité(s)`);
      }
      if (stamp.current === generation) op.current = crypto.randomUUID();
    } catch (e) {
      if (stamp.current === generation) {
        setFresh(false);
        setStatus('Lot interrompu. ' + reminderError(e));
        const at = (e as { retryAt?: number }).retryAt || 0;
        setRetryAt(at);
        if (at > Date.now()) nextRead.current = at;
      }
    } finally {
      if (stamp.current === generation) {
        working.current = false;
        setBusy(false);
      }
    }
  };
  const batch = localBatch
    ? batchFor(localBatch.operationId, localBatch.ids, receipts)
    : serverBatch;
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
