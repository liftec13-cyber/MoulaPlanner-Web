import { memo, useState } from 'react';
import { asset } from './config.ts';
import { CLASS_COLORS } from './domain.ts';
import { gearIssueCombatSummary, type GearIssuesOutput } from './logs-domain.ts';
const slots: Record<number, string> = {
  0: 'Head',
  1: 'Neck',
  2: 'Shoulder',
  4: 'Chest',
  6: 'Legs',
  7: 'Feet',
  8: 'Wrist',
  9: 'Hands',
  14: 'Back',
  15: 'Main hand',
  16: 'Off hand',
  17: 'Ranged',
};
const symbols = { missing: '✖', bad: '⚠', undead: '☠', good: '✓' };
export const LogsGearIssues = memo(function LogsGearIssues({
  gear,
  search,
}: {
  gear?: GearIssuesOutput;
  search: string;
}) {
  const [showClean, setShowClean] = useState(true),
    [showGood, setShowGood] = useState(false);
  if (!gear)
    return (
      <div className="logs-empty">
        <h2>Gear Issues</h2>
        <p>
          Ce résultat a été calculé avant l’ajout du contrôle d’équipement. Relance l’analyse avec
          le bouton Analyser.
        </p>
      </div>
    );
  if (gear.provenance === 'combat-summary' && !gear.combats?.length)
    return (
      <div className="logs-empty">
        Gear Issues contrôle uniquement les combats de boss. Aucun boss n’est présent dans le
        périmètre de cette analyse.
      </div>
    );
  const all = gear.players,
    query = search.trim().toLocaleLowerCase();
  const players = all.filter(
    (p) =>
      (showClean || !p.available || p.issues.length > 0) &&
      (!query || p.name.toLocaleLowerCase().includes(query)),
  );
  const affected = all.filter((p) => p.issues.length > 0).length,
    unknown = all.filter((p) => !p.available).length;
  return (
    <section className="logs-gear" aria-label="Contrôle des équipements">
      <div className="logs-gear-options">
        <label>
          <input
            type="checkbox"
            checked={showClean}
            onChange={(e) => setShowClean(e.target.checked)}
          />{' '}
          Afficher les joueurs sans problème
        </label>
        <label>
          <input
            type="checkbox"
            checked={showGood}
            onChange={(e) => setShowGood(e.target.checked)}
          />{' '}
          Afficher les enchantements conformes
        </label>
      </div>
      <div className="logs-gear-overview">
        <strong>
          {affected} joueur{affected > 1 ? 's' : ''} avec un problème
        </strong>
        <span>
          {all.reduce((n, p) => n + p.issues.length, 0)} problème
          {all.reduce((n, p) => n + p.issues.length, 0) > 1 ? 's' : ''} · {all.length} joueurs
          contrôlés · Boss uniquement{unknown ? ` · équipement indisponible pour ${unknown}` : ''}
        </span>
      </div>
      <div className="logs-gear-list">
        {players.map((p) => (
          <article className="logs-gear-player" key={p.id}>
            <div className="logs-gear-identity">
              <strong style={{ color: CLASS_COLORS[p.class.toUpperCase()] || '#c5cfdd' }}>
                <img src={asset('Classes/' + p.class.toLowerCase())} alt="" />
                {p.name}
              </strong>
              <small>
                {!p.available
                  ? 'Données indisponibles'
                  : p.issues.length
                    ? `${p.issues.length} problème${p.issues.length > 1 ? 's' : ''}`
                    : 'Aucun problème détecté'}
              </small>
            </div>
            <div className="logs-gear-issues">
              {[...p.issues, ...(showGood ? p.good : [])].map((issue, i) => (
                <div
                  className={'logs-gear-issue logs-gear-' + issue.kind}
                  key={i}
                  title={`Item ${issue.itemId} · ${slots[issue.slot] || 'Slot ' + issue.slot}${issue.enchant ? '\nEnchant ' + issue.enchant + (issue.enchantName ? ' : ' + issue.enchantName : '') : ''}${gearIssueCombatSummary(issue, gear.combats).details ? '\n' + gearIssueCombatSummary(issue, gear.combats).details : ''}`}
                >
                  <span aria-hidden="true">{symbols[issue.kind]}</span>
                  <div>
                    <strong>{issue.item}</strong>
                    <small>
                      {slots[issue.slot] || 'Slot ' + issue.slot} · {issue.reason}
                    </small>
                    <small className="logs-gear-combats">
                      <span>⚔ {gearIssueCombatSummary(issue, gear.combats).text}</span>
                    </small>
                  </div>
                </div>
              ))}
              {!p.available ? (
                <span className="logs-gear-unknown">
                  Warcraft Logs ne fournit pas l’équipement de ce joueur. Aucun verdict n’est
                  affiché.
                </span>
              ) : !p.issues.length && !showGood ? (
                <span className="logs-gear-clean">
                  ✓ Aucun problème détecté parmi les règles contrôlées.
                </span>
              ) : null}
            </div>
          </article>
        ))}
        {!players.length && (
          <div className="logs-empty">Aucun joueur ne correspond aux filtres.</div>
        )}
      </div>
      <div className="logs-gear-legend">
        <span>✖ Enchantement manquant</span>
        <span>⚠ Enchantement insuffisant</span>
        <span>☠ Bonus contre les morts-vivants sur Faerlina / Maexxna</span>
        <span>✓ Enchantement absent de la liste des insuffisants</span>
        <span>
          Règles CLA 0.9.4 · configuration {gear.configVersion} · combats de boss sélectionnés
          uniquement
        </span>
      </div>
    </section>
  );
});
