import { memo, useState } from 'react';
import { LogsMatrix } from './LogsMatrix.tsx';
import { LogsGearIssues } from './LogsGearIssues.tsx';
import type { AnalyticsOutput } from './logs-domain.ts';
import './logs.css';
export const LogsResults = memo(function LogsResults({ output }: { output: AnalyticsOutput }) {
  const [role, setRole] = useState('General'),
    [casts, setCasts] = useState(false),
    [section, setSection] = useState(''),
    [search, setSearch] = useState('');
  const view = output.views.find(
    (v) => v.role === role && v.casts === (role !== 'General' && casts),
  );
  const visibleSection = view?.sections.find((s) => s.id === section) || view?.sections[0];
  return (
    <section className="logs-results" aria-label="Résultats de l’analyse">
      <div className="logs-report-heading">
        <div>
          <span className="logs-result-status">ANALYSE TERMINÉE</span>
          <h2>{output.title}</h2>
          <p>
            {output.participantCount} joueur{output.participantCount > 1 ? 's' : ''}
            <i /> {Math.floor(output.raidDuration / 3600000)} h{' '}
            {Math.floor(output.raidDuration / 60000) % 60} min
          </p>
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
      <div className="logs-workspace-toolbar">
        <div className="logs-role-tabs" role="tablist" aria-label="Rôles">
          {['General', 'Caster', 'Healer', 'Physical', 'Tank', 'Gear Issues'].map((r) => (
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
                {r === 'Gear Issues'
                  ? output.gearIssues?.players.length || 0
                  : output.views
                      .find((v) => v.role === r && !v.casts)
                      ?.columns.filter((c) => c.type === 'player').length || 0}
              </small>
            </button>
          ))}
        </div>
        <div className="logs-table-controls">
          {role !== 'General' && role !== 'Gear Issues' && (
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
          {role !== 'Gear Issues' && (
            <label className="logs-section-select">
              <span>Tableau</span>
              <select
                aria-label="Tableau"
                value={visibleSection?.id || ''}
                onChange={(e) => setSection(e.target.value)}
              >
                {view?.sections.map((s) => (
                  <option value={s.id} key={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          <input
            aria-label="Rechercher un joueur dans les logs"
            placeholder="Rechercher un joueur…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>
      {role === 'Gear Issues' ? (
        <LogsGearIssues gear={output.gearIssues} search={search} />
      ) : view && visibleSection ? (
        <LogsMatrix
          key={view.id + ':' + visibleSection.id}
          view={view}
          section={visibleSection}
          search={search}
        />
      ) : (
        <div className="logs-empty">Aucun joueur ne correspond à cette sélection.</div>
      )}
    </section>
  );
});
