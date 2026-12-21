import { useEffect, useRef, useState } from 'react';
import { planner as p } from './planner.ts';
import { ApiError } from './api.ts';
import { GUILD } from './config.ts';
type Connection = {
  schema: 1;
  guildId: string;
  configured: boolean;
  revision: number;
  updatedAt: string | null;
  canWrite: boolean;
};
function verified(value: unknown): Connection {
  const c = value as Connection;
  if (
    !c ||
    c.schema !== 1 ||
    c.guildId !== GUILD ||
    typeof c.configured !== 'boolean' ||
    !Number.isSafeInteger(c.revision) ||
    c.revision < 0 ||
    typeof c.canWrite !== 'boolean'
  )
    throw Error('Connexion non vérifiée.');
  return c;
}
export function LogsConnection({ canManage }: { canManage: boolean }) {
  const owner = p.user?.id || '',
    activeOwner = useRef(owner);
  activeOwner.current = owner;
  const [config, setConfig] = useState<Connection | null>(null),
    [clientId, setClientId] = useState(''),
    [secret, setSecret] = useState(''),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState('');
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    let active = true;
    setConfig(null);
    setClientId('');
    setSecret('');
    setNotice('');
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    const read = async () => {
      try {
        attempts++;
        const value = verified(
          await p.api.edge('moula-logs-analytics', { action: 'CONFIG' }, true),
        );
        if (active) {
          setConfig(value);
          setNotice('');
        }
      } catch (e) {
        if (!active) return;
        const retryable =
          e instanceof ApiError && (e.status === 429 || e.status === 0 || e.status >= 500);
        if (retryable && attempts < 4) {
          setNotice('Vérification différée ; reprise automatique en cours.');
          const pause = Math.max(
            e.retryAt,
            p.api.retryAt('/functions/v1/moula-logs-analytics', { action: 'CONFIG' }),
          );
          timer = setTimeout(
            () => void read(),
            Math.max(1000 * 2 ** attempts, pause - Date.now() + 100),
          );
        } else {
          setNotice('État de la connexion indisponible. Rouvre cet onglet pour réessayer.');
        }
      }
    };
    void read();
    return () => {
      active = false;
      clearTimeout(timer);
      mounted.current = false;
    };
  }, [owner]);
  async function save() {
    if (busy || !config?.canWrite || !canManage) return;
    setBusy(true);
    setNotice('');
    const expectedOwner = owner;
    try {
      const value = verified(
        await p.api.edge('moula-logs-analytics', {
          action: 'CONFIGURE',
          clientId: clientId.trim(),
          clientSecret: secret.trim(),
          revision: config.revision,
        }),
      );
      if (!mounted.current || activeOwner.current !== expectedOwner) return;
      setConfig(value);
      setClientId('');
      setSecret('');
      setNotice('Connexion vérifiée et enregistrée pour la guilde.');
    } catch (e) {
      if (!mounted.current || activeOwner.current !== expectedOwner) return;
      setSecret('');
      if (e instanceof ApiError && e.code === 'CONFIG_CHANGED') {
        setNotice(
          'La connexion a été modifiée par un autre membre du staff. Vérifie son état avant de remplacer les identifiants.',
        );
        try {
          const c = verified(await p.api.edge('moula-logs-analytics', { action: 'CONFIG' }, true));
          if (mounted.current && activeOwner.current === expectedOwner) setConfig(c);
        } catch {
          /* Keep the original revision: a later overwrite will still be refused. */
        }
      } else
        setNotice(
          e instanceof ApiError && e.code === 'WCL_ACCESS_DENIED'
            ? 'Identifiants refusés par Warcraft Logs. La connexion précédente est conservée.'
            : 'Enregistrement non confirmé. La clé saisie a été effacée ; vérifie la connexion avant de réessayer.',
        );
    } finally {
      if (mounted.current && activeOwner.current === expectedOwner) setBusy(false);
    }
  }
  return (
    <details className="logs-connection">
      <summary>
        Connexion Warcraft Logs{' '}
        <span>
          {config?.configured
            ? 'Configurée'
            : config
              ? 'À configurer'
              : notice.startsWith('État')
                ? 'Indisponible'
                : 'Vérification…'}
        </span>
      </summary>
      <div className="logs-connection-body">
        <p>
          Identifiants API v2 partagés pour la guilde. Ils restent masqués et ne sont jamais
          réaffichés après l’enregistrement.
        </p>
        <div className="logs-credentials">
          <label>
            Client ID
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              disabled={busy || !config?.canWrite || !canManage}
              maxLength={256}
            />
          </label>
          <label>
            Client Secret
            <input
              type="password"
              autoComplete="new-password"
              spellCheck={false}
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              disabled={busy || !config?.canWrite || !canManage}
              maxLength={512}
            />
          </label>
          <button
            className="primary"
            disabled={
              busy ||
              !config?.canWrite ||
              !canManage ||
              clientId.trim().length < 8 ||
              secret.trim().length < 8
            }
            onClick={() => void save()}
          >
            {busy ? 'Vérification…' : 'Vérifier et enregistrer'}
          </button>
        </div>
        <p>
          <a href="https://www.warcraftlogs.com/api/clients/" target="_blank" rel="noreferrer">
            Créer ou retrouver les identifiants Warcraft Logs ↗
          </a>{' '}
          · L’ancienne clé unique de la feuille n’est pas compatible avec l’API v2.
        </p>
        {config && !config.canWrite && (
          <p>Le remplacement est réservé au staff disposant du droit de gérer les événements.</p>
        )}
        {notice && <p role="status">{notice}</p>}
      </div>
    </details>
  );
}
