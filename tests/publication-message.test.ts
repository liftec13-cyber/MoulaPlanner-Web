import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PUBLICATION_MESSAGE,
  normalizePublicationMessage,
} from '../src/publication-message.ts';
test('publication bot message starts with the requested two role names', () =>
  assert.equal(DEFAULT_PUBLICATION_MESSAGE, '@Officiers @Membres Compos raid'));
test('publication text preserves ten lines, whitespace and markdown with canonical LF', () => {
  const lines = Array.from({ length: 10 }, (_, i) => 'Ligne ' + i);
  assert.equal(normalizePublicationMessage(lines.join('\r\n')), lines.join('\n'));
  assert.equal(
    normalizePublicationMessage(' **Compos raid**\n@Membres '),
    ' **Compos raid**\n@Membres ',
  );
});
test('publication message allows empty text, accents, emoji and exactly 2000 UTF-16 units', () => {
  assert.equal(normalizePublicationMessage(''), '');
  assert.equal(normalizePublicationMessage('Préparez 🎄'), 'Préparez 🎄');
  assert.equal(normalizePublicationMessage('x'.repeat(2000)).length, 2000);
});
test('publication message rejects capacity overflow, control characters and malformed Unicode', () => {
  for (const s of ['x'.repeat(2001), 'a\0b', 'a\u0085b', '\ud800', '\udc00'])
    assert.throws(() => normalizePublicationMessage(s));
});
