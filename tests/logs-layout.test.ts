import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visiblePlayers, playerGroups, castRows, cellHasUse } from '../src/logs-layout.ts';
import type { AnalyticsView } from '../src/logs-domain.ts';
const view: AnalyticsView = {
  id: 'Caster-casts',
  role: 'Caster',
  casts: true,
  columns: [
    { type: 'class', class: 'Mage' },
    { type: 'player', class: 'Mage', name: 'Synthetic Alpha' },
    { type: 'class', class: 'Warlock' },
    { type: 'player', class: 'Warlock', name: 'Synthetic Beta' },
  ],
  sections: [
    {
      id: 'singleTargetCasts',
      title: 'Single target',
      rows: [
        { label: '', cells: ['Frostbolt', 0, 'Shadow Bolt', 4] },
        { label: '', cells: ['Fireball', '', '', ''] },
        { label: '', cells: ['', '', '', ''] },
      ],
    },
  ],
};
test('compact matrices retain source indices without blank class columns and filter names case-insensitively', () => {
  assert.deepEqual(
    visiblePlayers(view, '').map((p) => p.index),
    [1, 3],
  );
  assert.deepEqual(
    visiblePlayers(view, 'ALPHA').map((p) => p.index),
    [1],
  );
  assert.deepEqual(
    playerGroups(visiblePlayers(view, '')).map((g) => g.className),
    ['Mage', 'Warlock'],
  );
});
test('class panels retain their spell names and zero-use spells but remove padding', () => {
  assert.deepEqual(
    castRows(view, view.sections[0], 'Mage').map((r) => [r.label, r.cells[1]]),
    [
      ['Frostbolt', 0],
      ['Fireball', ''],
    ],
  );
  assert.deepEqual(
    castRows(view, view.sections[0], 'Warlock').map((r) => r.label),
    ['Shadow Bolt'],
  );
});

test('row filters distinguish real use from dashes and zero without dropping engineering or uptime text', () => {
  for (const cell of ['', '—', '-', 0, '0', '0%', '0 (ø0)', { text: '—', value: 0 }])
    assert.equal(cellHasUse(cell), false);
  for (const cell of [2, '6 (ø8)', '9.5%', '0:45', { text: '2 uses', value: 2 }])
    assert.equal(cellHasUse(cell), true);
});
