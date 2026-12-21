import test from 'node:test';
import assert from 'node:assert/strict';
import { percentageParts, incomingSampleSize, type PercentContext } from '../src/logs-percent.ts';
const context = (label: string, extra: Partial<PercentContext> = {}): PercentContext => ({
  label,
  section: 'statsAndMisc',
  role: 'Caster',
  playerClass: 'Mage',
  ...extra,
});
const quality = (text: string, label: string, extra: Partial<PercentContext> = {}) =>
  percentageParts(text, context(label, extra))
    .filter((p) => p.assessment)
    .map((p) => p.assessment!.quality);
test('uptime grades both boundaries and preserves localized original text', () => {
  for (const [v, q] of [
    [0, 'bad'],
    [69.9, 'bad'],
    [70, 'medium'],
    [89.9, 'medium'],
    [90, 'good'],
    [100, 'good'],
  ] as const)
    assert.deepEqual(quality(v + '%', 'temporary enchant uptime'), [q]);
  const text = 'Uptime : 89,5 %';
  assert.equal(
    percentageParts(text, context('uptime'))
      .map((p) => p.text)
      .join(''),
    text,
  );
  assert.deepEqual(quality(text, 'uptime'), ['medium']);
});
test('overheal reverses the direction and leaves tiny cast samples ungraded', () => {
  assert.deepEqual(quality('8 (20%)', 'Healing Touch (overheal%)'), ['good']);
  assert.deepEqual(quality('8 (40%)', 'Healing Touch (overheal%)'), ['medium']);
  assert.deepEqual(quality('8 (40.1%)', 'Healing Touch (overheal%)'), ['bad']);
  assert.deepEqual(quality('2 (100%)', 'Healing Touch (overheal%)'), ['neutral']);
});
test('critical and crushing incoming use event evidence, including zero with a verified denominator', () => {
  assert.deepEqual(quality('1 (0.5%)', 'Critical incoming (Melee hits)'), ['medium']);
  assert.deepEqual(quality('20 (2%)', 'Crushing Blow incoming (Melee hits)'), ['bad']);
  assert.deepEqual(quality('2 (25%)', 'Critical incoming (Melee hits)'), ['neutral']);
  assert.deepEqual(quality('0 (0%)', 'Critical incoming (Melee hits)'), ['neutral']);
  assert.deepEqual(quality('0 (0%)', 'Critical incoming (Melee hits)', { sampleSize: 1000 }), [
    'good',
  ]);
});
test('melee result rows supply only their own player denominator', () => {
  const rows = [
    { label: 'Blocked incoming (Melee hits)', cells: ['500 (50%)', '2 (50%)'] },
    { label: 'Dodge incoming (Melee hits)', cells: ['200 (20%)', '1 (25%)'] },
    { label: 'Critical outgoing', cells: ['9000 (1%)', '9000 (1%)'] },
  ];
  assert.equal(incomingSampleSize(rows, 0), 1000);
  assert.equal(incomingSampleSize(rows, 1), 4);
  assert.equal(
    incomingSampleSize([{ label: 'Critical outgoing', cells: ['9 (3%)'] }], 0),
    undefined,
  );
});
test('outgoing misses are contextual and small samples do not receive a red grade', () => {
  assert.deepEqual(quality('9 (3%)', 'Miss outgoing'), ['good']);
  assert.deepEqual(quality('24 (8%)', 'Miss outgoing'), ['medium']);
  assert.deepEqual(quality('27 (9%)', 'Miss outgoing'), ['bad']);
  assert.deepEqual(quality('1 (50%)', 'Miss outgoing'), ['neutral']);
  assert.deepEqual(
    quality('27 (9%)', 'Miss outgoing', { role: 'Physical', playerClass: 'Rogue' }),
    ['neutral'],
  );
  assert.deepEqual(quality('27 (9%)', 'Miss outgoing', { role: 'Tank', playerClass: 'Warrior' }), [
    'neutral',
  ]);
  assert.deepEqual(quality('27 (9%)', 'Resist outgoing'), ['bad']);
});
test('ratios, crit and avoidance have no invented universal targets', () => {
  for (const label of [
    'relative active % on single target',
    'relative active % on aoe',
    'Critical outgoing',
    'Critical heals done',
    'Blocked incoming (Melee hits)',
    'Dodge incoming (Melee hits)',
    'Parry incoming (Melee hits)',
    'Miss incoming (Melee hits)',
    'Unknown metric',
  ])
    assert.deepEqual(quality('50 (99%)', label), ['neutral'], label);
  assert.deepEqual(quality('99%', '', { section: 'damageTaken' }), ['neutral']);
});
test('overall activity grades only the main percentage, not the secondary trash context', () => {
  assert.deepEqual(quality('95% (86%)', 'active % from WarcraftLogs (trash %)'), [
    'good',
    'neutral',
  ]);
  assert.deepEqual(quality('70%', 'estimated active % total (fixed cast times)'), ['medium']);
  assert.deepEqual(quality('40%', 'estimated active % total (fixed cast times)'), ['bad']);
});
test('counts, missing values, invalid percentages and original strings remain intact', () => {
  for (const text of ['17', '—', '0', 'uptime%', 'Healing Touch (overheal%)']) {
    const parts = percentageParts(text, context('uptime'));
    assert.equal(parts.map((p) => p.text).join(''), text);
    assert.equal(
      parts.some((p) => p.assessment),
      false,
    );
  }
  assert.deepEqual(quality('101%', 'uptime'), ['neutral']);
  assert.deepEqual(quality('-1%', 'uptime'), ['neutral']);
  const text = '24 (8%)';
  const parts = percentageParts(text, context('Miss outgoing'));
  assert.equal(parts.map((p) => p.text).join(''), text);
  assert.equal(parts[0].text, '24 (');
  assert.equal(parts[1].text, '8%');
  assert.match(parts[1].assessment!.explanation, /jusqu’à 8/);
});
test('numeric percentage in an uptime label uses the same policy as the cells', () => {
  assert.deepEqual(
    quality('Faerie Fire (uptime% - overall: 88%)', 'Faerie Fire (uptime% - overall: 88%)', {
      location: 'label',
    }),
    ['medium'],
  );
});

test('irrelevant attack-power buffs and crit-triggered uptime do not become false performance grades', () => {
  assert.deepEqual(quality('50%', 'Battle Shout uptime on you%'), ['neutral']);
  assert.deepEqual(
    quality('95%', 'Battle Shout uptime on you%', { role: 'Physical', playerClass: 'Rogue' }),
    ['good'],
  );
  assert.deepEqual(
    quality('50%', 'Battle Shout uptime on you%', { role: 'Tank', playerClass: 'Warrior' }),
    ['bad'],
  );
  assert.deepEqual(quality('30%', 'Hamstring (Flurry uptime total%)'), ['neutral']);
  assert.deepEqual(quality('10%', 'Melee (Deep Wounds uptime total%)'), ['neutral']);
});
test('an unobserved talent effect and a Unicode negative percentage stay neutral', () => {
  assert.deepEqual(
    quality(
      'Faerie Fire (Feral) (uptime% - overall: 0%)',
      'Faerie Fire (Feral) (uptime% - overall: 0%)',
      { location: 'label' },
    ),
    ['neutral'],
  );
  assert.deepEqual(quality('−1%', 'uptime'), ['neutral']);
});
