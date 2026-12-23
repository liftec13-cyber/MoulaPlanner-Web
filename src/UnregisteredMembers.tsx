import { useEffect, useRef, useState } from 'react';
import { planner as p } from './planner.ts';
import {
  readUnregistered,
  sendReminder,
  deliveryLabel,
  reminderError,
  type ReminderList,
  type ReminderReceipt,
} from './reminders.ts';
export function UnregisteredMembers({ eventId, search }: { eventId: string; search: string }) {
  const owner = p.user?.id || '',
    stamp = useRef(0),
    working = useRef(false),
    op = useRef(crypto.randomUUID());
  const [list, setList] = useState<ReminderList | null>(null),
    [checked, setChecked] = useState(new Set<string>()),
    [receipts, setReceipts] = useState<Record<string, ReminderReceipt>>({}),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [status, setStatus] = useState('');
  useEffect(() => {
    const generation = ++stamp.current;
    op.current = crypto.randomUUID();
    working.current = false;
    setList(null);
    setChecked(new Set());
    setReceipts({});
    setBusy(false);
    setLoading(true);
    setStatus('');
    const load = async () => {
      if (working.current || document.hidden) return;
      try {
        const data = await readUnregistered(p.api, owner, eventId);
        if (stamp.current !== generation) return;
        setList(data);
        setChecked(
          (old) => new Set([...old].filter((id) => data.members.some((m) => m.id === id))),
        );
        setStatus('');
      } catch (e) {
        if (stamp.current === generation) setStatus(reminderError(e));
      } finally {
        if (stamp.current === generation) setLoading(false);
      }
    };
    void load();
    const timer = setInterval(() => void load(), 30000);
    return () => {
      clearInterval(timer);
      stamp.current++;
      working.current = false;
    };
  }, [owner, eventId]);
  const send = async () => {
    if (working.current || !list?.canSend || !p.can('events.manage') || !checked.size) return;
    const generation = stamp.current,
      ids = [...checked];
    working.current = true;
    setBusy(true);
    setStatus('Envoi des rappels…');
    try {
      for (let i = 0; i < ids.length; i++) {
        if (stamp.current !== generation) break;
        if (i > 0) await new Promise((resolve) => setTimeout(resolve, 2100));
        if (stamp.current !== generation) break;
        const result = await sendReminder(p.api, owner, eventId, op.current, ids[i]);
        if (stamp.current !== generation) break;
        setReceipts((old) => ({ ...old, [ids[i]]: result }));
        setChecked((old) => {
          const next = new Set(old);
          next.delete(ids[i]);
          return next;
        });
        setStatus(`${i + 1} / ${ids.length} traité(s)`);
      }
    } catch (e) {
      if (stamp.current === generation) setStatus(reminderError(e));
    } finally {
      if (stamp.current === generation) {
        working.current = false;
        setBusy(false);
      }
    }
  };
  const members = (list?.members || []).filter((m) =>
    m.name.toLocaleLowerCase('fr').includes(search.toLocaleLowerCase('fr')),
  );
  return (
    <section className="unregistered-members" aria-label="Non inscrits">
      <div className="unregistered-summary">
        {list
          ? `${list.members.length} non inscrit(s) · Officiers / Membres`
          : loading
            ? 'Vérification des inscriptions…'
            : 'Non inscrits'}
      </div>
      <div className="unregistered-list">
        {members.map((m) => (
          <label key={m.id} className="unregistered-member" title={m.name}>
            <input
              type="checkbox"
              aria-label={`Rappeler ${m.name}`}
              checked={checked.has(m.id)}
              disabled={busy || !!receipts[m.id]}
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
            {receipts[m.id] && (
              <small className={'delivery-' + receipts[m.id].state.toLowerCase()}>
                {deliveryLabel(receipts[m.id].state, receipts[m.id].reason)}
              </small>
            )}
          </label>
        ))}
      </div>
      {list && members.length === 0 && <p className="muted">Aucun membre sans réponse.</p>}
      <div className="reminders-footer">
        <p role="status">
          {status || `${checked.size} sélectionné(s) · MP avec le GIF et le lien de l’événement`}
        </p>
        <button
          className="accent"
          disabled={
            loading || busy || !list?.canSend || !p.can('events.manage') || checked.size === 0
          }
          onClick={() => void send()}
        >
          SEND MP{busy ? '…' : ''}
        </button>
      </div>
    </section>
  );
}
