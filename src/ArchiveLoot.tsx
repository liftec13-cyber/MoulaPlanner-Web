import { useEffect, useRef, useState } from 'react';
import { planner as p } from './planner.ts';
import { ApiError } from './api.ts';
import { asset } from './config.ts';
import { CLASS_COLORS, canonical, digest } from './domain.ts';
import {
  parseDiscord,
  compositionLabel,
  rowKey,
  importIdentity,
  verifyLoot,
  type RCLootRow,
} from './rcloot.ts';
import type { ArchivedRaid } from './archives.ts';
import type { Json } from './types.ts';
import { Modal } from './Modal.tsx';
const endpoint = '/functions/v1/moula-archive-loot';
const itemUrl = (id: number) => 'https://www.wowhead.com/forever/item=' + id;
const iconCache = new Map<number, Promise<string>>();
function ItemIcon({ id }: { id: number }) {
  const [src, setSrc] = useState(asset('Icons/inbox'));
  useEffect(() => {
    let alive = true;
    if (!iconCache.has(id)) {
      if (iconCache.size >= 128) iconCache.delete(iconCache.keys().next().value!);
      iconCache.set(
        id,
        fetch('https://nether.wowhead.com/forever/tooltip/item/' + id, {
          credentials: 'omit',
          redirect: 'error',
          signal: AbortSignal.timeout(6000),
        })
          .then(async (r) => {
            if (!r.ok || Number(r.headers.get('content-length') || 0) > 65536) throw Error();
            const raw = await r.text();
            if (raw.length > 65536) throw Error();
            const v = JSON.parse(raw);
            if (!/^[a-z0-9_-]{1,100}$/.test(v.icon || '')) throw Error();
            return 'https://wow.zamimg.com/images/wow/icons/small/' + v.icon + '.jpg';
          })
          .catch(() => asset('Icons/inbox')),
      );
    }
    void iconCache.get(id)!.then((v) => {
      if (alive) setSrc(v);
    });
    return () => {
      alive = false;
    };
  }, [id]);
  return (
    <img className="rc-item-icon" alt="" src={src} onError={() => setSrc(asset('Icons/inbox'))} />
  );
}
function Item({ row }: { row: RCLootRow }) {
  return (
    <a
      className="rc-item"
      href={itemUrl(row.itemId)}
      target="_blank"
      rel="noopener noreferrer"
      title={row.itemName + ' · Item ' + row.itemId}
    >
      <ItemIcon id={row.itemId} />
      <span>{row.itemName}</span>
    </a>
  );
}
function Awards({ rows, raid }: { rows: RCLootRow[]; raid: ArchivedRaid }) {
  const regular = rows.filter((r) => !r.disenchant),
    de = rows.filter((r) => r.disenchant);
  const color = (r: RCLootRow) => {
    if (r.classCode) return CLASS_COLORS[r.classCode];
    const matches = raid.participants.filter(
      (x) =>
        x.name.trim().normalize('NFC').toLowerCase() ===
        r.recipientName.normalize('NFC').toLowerCase(),
    );
    return matches.length === 1 && matches[0].class ? CLASS_COLORS[matches[0].class] : undefined;
  };
  return (
    <>
      {regular.length > 0 && (
        <table className="rc-awards">
          <thead>
            <tr>
              <th>JOUEUR</th>
              <th>ITEM</th>
              <th>REASON</th>
            </tr>
          </thead>
          <tbody>
            {regular.map((r, i) => (
              <tr key={r.id || i}>
                <td style={{ color: color(r) }}>{r.recipientName}</td>
                <td>
                  <Item row={r} />
                </td>
                <td>
                  <span
                    className={
                      /^(Mainspec\/Need|Mainspec|Need)$/i.test(r.reason)
                        ? 'rc-reason need'
                        : 'rc-reason'
                    }
                  >
                    {r.reason}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {de.length > 0 && (
        <div className="rc-disenchant">
          <strong>DISENCHANT · {de.length}</strong>
          <div>
            {de.map((r, i) => (
              <span key={r.id || i} title={'Reçu par ' + r.recipientName}>
                <Item row={r} />
              </span>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
function errorMessage(e: unknown) {
  if (e instanceof ApiError) {
    const messages: Record<string, string> = {
      ARCHIVE_CHANGED: 'L’archive a changé. Vérifie la composition avant de confirmer à nouveau.',
      COMPOSITION_NOT_FOUND: 'Cette composition n’appartient plus à l’archive.',
      ARCHIVE_NOT_FOUND: 'Cette archive n’est plus disponible.',
      ARCHIVE_LOOT_LIMIT: 'Cette archive a atteint sa limite de 1 000 objets importés.',
      INVALID_DISCORD_EXPORT: 'L’export Discord est incomplet ou invalide.',
      OPERATION_CHANGED: 'Cette demande ne correspond plus au texte envoyé.',
    };
    return (
      messages[e.code] ||
      (e.status === 401 || e.status === 403
        ? 'L’accès staff doit être confirmé.'
        : e.status === 429
          ? 'Le service demande une pause ; le texte reste conservé.'
          : 'Le serveur n’a pas confirmé la demande. Le texte est conservé ; réessaie sans modifier l’export.')
    );
  }
  return e instanceof Error ? e.message : 'Import non confirmé.';
}
export function ArchiveLoot({ raid }: { raid: ArchivedRaid }) {
  const owner = p.user?.id || '',
    activeOwner = useRef(owner);
  activeOwner.current = owner;
  const [data, setData] = useState<Json | null>(null),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [importing, setImporting] = useState(false);
  const current = useRef<Json | null>(null),
    running = useRef(false),
    mounted = useRef(true);
  const apply = (d: Json) => {
    if (d.unchanged) {
      if (!current.current || current.current.revision !== d.revision)
        throw Error('La version Loot doit être rechargée.');
      d = { ...current.current, ...d };
    }
    current.current = d;
    setData(d);
  };
  useEffect(() => {
    let alive = true;
    mounted.current = true;
    const read = async () => {
      if (
        running.current ||
        !alive ||
        !document.visibilityState ||
        document.visibilityState === 'hidden'
      )
        return;
      running.current = true;
      try {
        const id = crypto.randomUUID(),
          raw = await p.api.call(
            endpoint,
            {
              action: 'READ',
              eventId: raid.id,
              requestId: id,
              knownRevision: current.current?.revision || null,
            },
            true,
          );
        const d = await verifyLoot(raw, owner, raid.id, id, 'READ');
        if (alive && p.user?.id === owner) {
          apply(d);
          setError('');
        }
      } catch (e) {
        if (alive && p.user?.id === owner) {
          setError(errorMessage(e));
          if (e instanceof ApiError && [401, 403].includes(e.status)) {
            current.current = null;
            setData(null);
          }
        }
      } finally {
        running.current = false;
      }
    };
    const initialRead = setTimeout(() => void read(), 0);
    const timer = setInterval(() => void read(), 30000);
    return () => {
      alive = false;
      mounted.current = false;
      clearTimeout(initialRead);
      clearInterval(timer);
    };
  }, [owner, raid.id]);
  const rows = (data?.batches || []).flatMap((b: Json) =>
    b.awards.map((r: RCLootRow) => ({ ...r, compositionId: b.compositionId, batchId: b.id })),
  ) as RCLootRow[];
  const comps = [...raid.compositions].sort(
    (a, b) => a.format - b.format || a.name.localeCompare(b.name),
  );
  const canImport =
    !!data?.canImport && Date.parse(data.expiresAt) > Date.now() && p.can('events.manage');
  return (
    <section className="rc-loot">
      <div className="rc-loot-heading">
        <h3>Loot</h3>
        <button className="primary" disabled={!canImport} onClick={() => setImporting(true)}>
          Importer RCLootCouncil
        </button>
      </div>
      {error && (
        <p className="subtle" role="status">
          {error}
        </p>
      )}
      {notice && (
        <p className="rc-notice" role="status">
          {notice}
        </p>
      )}
      {comps.map((c, i) => {
        const list = rows.filter((r) => r.compositionId === c.id),
          de = list.filter((r) => r.disenchant).length;
        return (
          <details className="rc-raid" key={c.id} open={i === 0}>
            <summary>
              <strong>{compositionLabel(c.format, c.name)}</strong>
              <span>
                {list.length
                  ? `${list.length} objets · ${list.length - de} attributions · ${de} désenchantés`
                  : 'Aucun import'}
              </span>
            </summary>
            <div className="rc-raid-body">
              {list.length ? (
                <Awards rows={list} raid={raid} />
              ) : (
                <p className="subtle">Aucune attribution importée pour cette composition.</p>
              )}
            </div>
          </details>
        );
      })}
      {!comps.length && (
        <p className="subtle">Aucune composition enregistrée dans cette archive.</p>
      )}
      {raid.loot.length > 0 && (
        <details className="rc-raid">
          <summary>
            <strong>Historique conservé</strong>
            <span>{raid.loot.length} attributions</span>
          </summary>
          <div className="rc-raid-body">
            <p className="subtle">
              Attributions présentes dans le snapshot d’origine. Elles restent inchangées.
            </p>
            <Awards
              rows={raid.loot.map((l) => ({
                id: l.id,
                recipientName: l.recipientName || 'Non enregistré',
                itemId: l.itemId,
                itemName: l.itemName || 'Item ' + l.itemId,
                reason: l.reason || 'Non enregistrée',
                classCode: l.classCode,
                disenchant: /^disenchant$/i.test(l.reason || ''),
              }))}
              raid={raid}
            />
          </div>
        </details>
      )}
      {importing && data && (
        <LootImport
          raid={raid}
          data={data}
          existing={rows}
          onClose={() => setImporting(false)}
          onSaved={(d) => {
            if (!mounted.current || p.user?.id !== owner) return;
            apply(d);
            setNotice(
              d.receipt.duplicate
                ? 'Cet export était déjà importé : aucun doublon ajouté.'
                : d.receipt.added + ' attributions ajoutées ; les précédentes sont conservées.',
            );
            setError('');
            setImporting(false);
          }}
        />
      )}
    </section>
  );
}
function LootImport({
  raid,
  data,
  existing,
  onClose,
  onSaved,
}: {
  raid: ArchivedRaid;
  data: Json;
  existing: RCLootRow[];
  onClose: () => void;
  onSaved: (d: Json) => void;
}) {
  const owner = p.user!.id,
    key = 'moula.archiveLoot.' + owner + '.' + raid.id;
  const load = () => {
    try {
      return JSON.parse(localStorage.getItem(key) || '{}');
    } catch {
      return {};
    }
  };
  const initial = useRef(load()),
    [text, setText] = useState<string>(typeof initial.current.text === 'string' ? initial.current.text : ''),
    [comp, setComp] = useState<string>(typeof initial.current.comp === 'string' ? initial.current.comp : ''),
    [preview, setPreview] = useState<RCLootRow[] | null>(null),
    [error, setError] = useState(''),
    [saving, setSaving] = useState(false),
    [storageReady, setStorageReady] = useState(true),
    [op, setOp] = useState<string>(typeof initial.current.op === 'string' ? initial.current.op : '');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify({ text, comp, op }));
      setStorageReady(true);
    } catch {
      setStorageReady(false);
      setError('La conservation locale du texte est indisponible. L’import reste désactivé.');
    }
  }, [text, comp, op, key]);
  const options = [...raid.compositions].sort((a,b)=>a.format-b.format||a.name.localeCompare(b.name)).filter((c) =>
    data.compositions.some((r: Json) => r.id === c.id && r.format === c.format),
  );
  const overlap =
    preview?.filter((r) =>
      existing.some((x) => x.compositionId === comp && rowKey(x) === rowKey(r)),
    ).length || 0;
  const check = () => {
    try {
      if (!options.some((c) => c.id === comp)) throw Error('Choisis une composition.');
      setPreview(parseDiscord(text));
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const save = async () => {
    if (saving || !storageReady || !preview || p.user?.id !== owner) return;
    setSaving(true);
    let operation = op || crypto.randomUUID();
    try {
      const body = {
        action: 'IMPORT',
        eventId: raid.id,
        compositionId: comp,
        archiveRevision: data.archiveRevision,
        requestId: operation,
        exportText: text,
      };
      localStorage.setItem(key, JSON.stringify({ text, comp, op: operation }));
      setOp(operation);
      const expected = await digest(importIdentity(preview)),
        raw = await p.api.call(endpoint, body),
        d = await verifyLoot(raw, owner, raid.id, operation, 'IMPORT');
      if (d.receipt.sourceHash !== expected)
        throw Error('La confirmation ne correspond pas à l’export envoyé.');
      if (alive.current && p.user?.id === owner) {
        localStorage.removeItem(key);
        onSaved(d);
      }
    } catch (e) {
      if (alive.current && p.user?.id === owner) setError(errorMessage(e));
    } finally {
      if (alive.current) setSaving(false);
    }
  };
  return (
    <Modal
      title="Importer RCLootCouncil"
      wide
      onClose={() => {
        if (!saving) onClose();
      }}
    >
      <div className="rc-import">
        <label>
          Composition
          <select
              aria-label="Composition"
            value={comp}
            disabled={saving || !!preview}
            onChange={(e) => {
              setComp(e.target.value);
              setOp('');
            }}
          >
            <option value="">Choisir une composition</option>
            {options.map((c) => (
              <option key={c.id} value={c.id}>
                {compositionLabel(c.format, c.name)}
              </option>
            ))}
          </select>
        </label>
        {!preview ? (
          <label>
            Coller l’export Discord
            <textarea
              rows={10}
              maxLength={65536}
              value={text}
              disabled={saving}
              onChange={(e) => {
                setText(e.target.value);
                setOp('');
              }}
              placeholder="__ **Joueur:** __&#10;Item: **[Objet]** - Response: ***Mainspec/Need***&#10; - View Item: <https://www.wowhead.com/forever/item=123>"
            />
          </label>
        ) : (
          <>
            <p>
              {preview.length} objets reconnus · {preview.filter((r) => !r.disenchant).length}{' '}
              attributions · {preview.filter((r) => r.disenchant).length} désenchantés
            </p>
            <Awards rows={preview} raid={raid} />
            {overlap > 0 && (
              <p className="rc-overlap">
                {overlap} lignes ressemblent à des attributions déjà présentes. Vérifie qu’il s’agit
                de nouveaux loots : elles seront ajoutées. Un export complet identique n’est jamais
                ajouté deux fois.
              </p>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <footer>
          {preview && (
            <button disabled={saving} onClick={() => setPreview(null)}>
              Retour au texte
            </button>
          )}
          <button disabled={saving} onClick={onClose}>
            Annuler
          </button>
          {preview ? (
            <button
              className="primary"
              disabled={saving || !storageReady || !data.canImport || Date.parse(data.expiresAt) <= Date.now()}
              onClick={() => void save()}
            >
              {saving
                ? 'Import en cours…'
                : 'Importer dans ' +
                  compositionLabel(
                    options.find((c) => c.id === comp)!.format,
                    options.find((c) => c.id === comp)!.name,
                  )}
            </button>
          ) : (
            <button className="primary" onClick={check} disabled={!storageReady || !text.trim() || !comp}>
              Vérifier
            </button>
          )}
        </footer>
      </div>
    </Modal>
  );
}
