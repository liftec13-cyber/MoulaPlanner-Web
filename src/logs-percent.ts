import type { AnalyticsCell } from './logs-domain.ts';
export type PercentQuality = 'good' | 'medium' | 'bad' | 'neutral';
export interface PercentContext {
  label: string;
  section: string;
  role?: string;
  playerClass?: string;
  location?: 'label' | 'value';
  sampleSize?: number;
}
export interface PercentAssessment {
  quality: PercentQuality;
  explanation: string;
}
export interface PercentPart {
  text: string;
  assessment?: PercentAssessment;
}
type Policy = {
  direction: 'higher' | 'lower';
  good: number;
  medium: number;
  description: string;
  sample?: 'events' | 'casts';
};
const neutral = (explanation: string): PercentAssessment => ({ quality: 'neutral', explanation });
function policy(context: PercentContext): Policy | PercentAssessment {
  const name = context.label.trim().toLowerCase();
  if (context.section === 'damageTaken' || /relative active.*(?:single target|aoe)/.test(name))
    return neutral('Répartition de l’activité ou des dégâts : aucun objectif de qualité unique.');
  if (/critical (?:outgoing|heals done)|(?:dodge|parry|blocked|miss|immune) incoming/.test(name))
    return neutral(
      'Ce taux dépend de la classe, de l’équipement et des attaques reçues ; aucun seuil universel.',
    );
  if (/flurry uptime|deep wounds uptime/.test(name))
    return neutral(
      'Uptime d’un effet déclenché : il dépend des talents et du critique ; aucune cible universelle.',
    );
  if (
    /battle shout uptime on you/.test(name) &&
    !['physical', 'tank'].includes(context.role?.toLowerCase() || '') &&
    !['WARRIOR', 'ROGUE', 'HUNTER'].includes(context.playerClass?.toUpperCase() || '')
  )
    return neutral(
      'Buff de puissance d’attaque : aucun objectif de couverture défini pour un rôle lanceur de sorts ou soigneur.',
    );
  if (/uptime/.test(name))
    return {
      direction: 'higher',
      good: 90,
      medium: 70,
      description: 'Uptime : bon dès 90 %, moyen de 70 à moins de 90 %, à améliorer sous 70 %.',
    };
  if (/overheal/.test(name))
    return {
      direction: 'lower',
      good: 20,
      medium: 40,
      sample: 'casts',
      description:
        'Repère de sursoin : bon jusqu’à 20 %, moyen jusqu’à 40 %, élevé au-delà. À interpréter selon le combat.',
    };
  if (/estimated active.*total|^active % from warcraftlogs/.test(name))
    return {
      direction: 'higher',
      good: 90,
      medium: 70,
      description:
        'Repère d’activité totale : bon dès 90 %, moyen dès 70 %. Les mécaniques du combat restent à prendre en compte.',
    };
  if (/(?:critical|crushing blow) incoming/.test(name))
    return {
      direction: 'lower',
      good: 0,
      medium: 1,
      sample: 'events',
      description:
        'Critiques / coups écrasants reçus : objectif 0 %, moyen jusqu’à 1 %, défavorable au-delà, avec au moins 100 événements estimés.',
    };
  if (/resist outgoing/.test(name))
    return {
      direction: 'lower',
      good: 3,
      medium: 8,
      sample: 'events',
      description:
        'Repère de résistances : bon jusqu’à 3 %, moyen jusqu’à 8 %, élevé au-delà, avec au moins 100 événements estimés. Ce repère ne détermine pas un cap de toucher.',
    };
  if (/miss outgoing/.test(name)) {
    const caster =
      context.role?.toLowerCase() === 'caster' ||
      ['MAGE', 'WARLOCK'].includes(context.playerClass?.toUpperCase() || '');
    const mixed = ['WARRIOR', 'ROGUE', 'HUNTER'].includes(context.playerClass?.toUpperCase() || '');
    if (caster && !mixed)
      return {
        direction: 'lower',
        good: 3,
        medium: 8,
        sample: 'events',
        description:
          'Repère de ratés pour les lanceurs de sorts : bon jusqu’à 3 %, moyen jusqu’à 8 %, élevé au-delà, avec au moins 100 événements estimés.',
      };
    return neutral(
      'Les coups blancs et les techniques peuvent avoir des chances de rater différentes ; aucun cap n’est déduit de ce taux global.',
    );
  }
  return neutral(
    'Pourcentage informatif : aucun seuil de qualité fiable défini pour cet indicateur.',
  );
}
function assess(
  value: number,
  context: PercentContext,
  index: number,
  count: number | null,
): PercentAssessment {
  if (!Number.isFinite(value) || value < 0 || value > 100)
    return neutral('Valeur hors de l’intervalle 0–100 % ; aucune appréciation.');
  if (value === 0 && context.location === 'label' && /overall:/i.test(context.label))
    return neutral(
      'Effet non observé : spécialisation, talent ou attribution non établi ; aucune appréciation.',
    );
  const rule = policy(context);
  if ('quality' in rule) return rule;
  if (index > 0)
    return neutral('Pourcentage de contexte secondaire ; seule la mesure principale est évaluée.');
  if (rule.sample === 'casts' && count !== null && count < 5)
    return neutral(
      'Moins de cinq utilisations : échantillon trop faible pour apprécier le sursoin.',
    );
  if (
    rule.sample === 'events' &&
    (context.sampleSize ?? (count !== null && value > 0 ? (count * 100) / value : 0)) < 100
  )
    return neutral(
      'Le rapport ne permet pas de vérifier au moins 100 événements ; échantillon insuffisant pour apprécier ce taux.',
    );
  const quality =
    rule.direction === 'higher'
      ? value >= rule.good
        ? 'good'
        : value >= rule.medium
          ? 'medium'
          : 'bad'
      : value <= rule.good
        ? 'good'
        : value <= rule.medium
          ? 'medium'
          : 'bad';
  const label = { good: 'Bon', medium: 'Moyen', bad: 'À améliorer' }[quality];
  return { quality, explanation: label + ' — ' + rule.description };
}
/** Only displayed numeric percentages are decorated. Original quantities, links and filters stay authoritative. */
export function percentageParts(text: string, context: PercentContext): PercentPart[] {
  const parts: PercentPart[] = [],
    regex = /[+−-]?\d+(?:[.,]\d+)?\s*%/g;
  const leading = text.match(/^\s*(\d+(?:[.,]\d+)?)\s*\(/),
    count = leading ? Number(leading[1].replace(',', '.')) : null;
  let cursor = 0,
    index = 0;
  for (const match of text.matchAll(regex)) {
    if (match.index! > cursor) parts.push({ text: text.slice(cursor, match.index) });
    const value = Number(match[0].replace('%', '').trim().replace('−', '-').replace(',', '.'));
    parts.push({ text: match[0], assessment: assess(value, context, index++, count) });
    cursor = match.index! + match[0].length;
  }
  if (cursor < text.length || !parts.length) parts.push({ text: text.slice(cursor) });
  return parts;
}
export function percentageText(value: AnalyticsCell): string {
  return value == null ? '' : typeof value === 'object' ? value.text : String(value);
}

/** These rows share the displayed denominator of incoming melee results. */
export function incomingSampleSize(
  rows: { label: string; cells: AnalyticsCell[] }[],
  column: number,
): number | undefined {
  const estimates = rows.flatMap((row) => {
    if (!/incoming.*melee hits/i.test(row.label)) return [];
    const m = percentageText(row.cells[column]).match(
      /^\s*(\d+)\s*\(\s*(\d+(?:[.,]\d+)?)\s*%\s*\)/,
    );
    if (!m) return [];
    const count = Number(m[1]),
      percent = Number(m[2].replace(',', '.'));
    return count > 0 && percent > 0 && percent <= 100 ? [(count * 100) / percent] : [];
  });
  return estimates.length ? Math.min(...estimates) : undefined;
}
