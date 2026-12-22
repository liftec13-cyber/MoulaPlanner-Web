export const LIMIT = 65536;
const bad = (message) => {
  throw Error(message);
};
const text = (value, max, label) => {
  const s = value.trim().normalize('NFC');
  if (!s || s.length > max || /[\u0000-\u001f\u007f]/u.test(s)) bad(label);
  return s;
};
export function parseDiscord(raw) {
  if (typeof raw !== 'string' || new TextEncoder().encode(raw).length > LIMIT)
    bad('Export limité à 64 Ko.');
  const lines = raw
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\\([*_\[\]<>])/g, '$1')
    .split('\n');
  let player = '',
    pending = null;
  const rows = [];
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n].trim();
    if (!line) continue;
    const who = /^__\s*\*\*(.+?):\*\*\s*__$/.exec(line);
    if (who) {
      if (pending) bad('Lien d’objet manquant avant la ligne ' + (n + 1) + '.');
      player = text(who[1], 128, 'Nom de joueur invalide.');
      continue;
    }
    const item = /^Item:\s*\*\*(.*?)\*\*\s*-\s*Response:\s*\*\*\*(.+?)\*\*\*\s*$/.exec(line);
    if (item) {
      if (!player || pending) bad('Export incomplet à la ligne ' + (n + 1) + '.');
      const name = /\[([^\[\]]+)\]/.exec(item[1]);
      if (!name) bad('Nom d’objet manquant à la ligne ' + (n + 1) + '.');
      const embedded = /\|Hitem:([0-9]+)/i.exec(item[1]);
      pending = {
        recipientName: player,
        itemName: text(name[1], 256, 'Nom d’objet invalide.'),
        reason: text(item[2], 128, 'Raison invalide.'),
        embedded: embedded ? Number(embedded[1]) : null,
      };
      continue;
    }
    const link =
      /^-\s*View Item:\s*<https:\/\/(?:www\.)?wowhead\.com\/forever\/item=([0-9]+)(?:[/?#][^<>\s]*)?>\s*$/i.exec(
        line,
      );
    if (link && pending) {
      const itemId = Number(link[1]);
      if (
        !Number.isSafeInteger(itemId) ||
        itemId < 1 ||
        itemId > 2147483647 ||
        (pending.embedded !== null && pending.embedded !== itemId)
      )
        bad('Identifiant d’objet incohérent à la ligne ' + (n + 1) + '.');
      const { embedded, ...row } = pending;
      rows.push({ ...row, itemId, disenchant: /^disenchant$/i.test(row.reason) });
      pending = null;
      if (rows.length > 1000) bad('Maximum 1 000 objets par export.');
      continue;
    }
    bad('Ligne ' + (n + 1) + ' non reconnue. Colle uniquement l’export Discord RCLootCouncil.');
  }
  if (pending || !rows.length)
    bad(pending ? 'Lien d’objet manquant à la fin de l’export.' : 'Aucune attribution reconnue.');
  return rows;
}
export function compositionLabel(format, name) {
  if (![10, 20, 40].includes(format)) bad('Format de composition invalide.');
  const m = /^(?:RAID\s*(?:(?:10|20|40)\s*)?)?([A-Z])$/i.exec(String(name).trim());
  return 'RAID ' + format + ' ' + (m ? m[1].toUpperCase() : String(name).trim());
}
export const rowKey = (r) =>
  JSON.stringify([
    r.recipientName.normalize('NFC').toLowerCase(),
    r.itemId,
    r.reason.normalize('NFC').toLowerCase(),
  ]);
export const importIdentity = (rows) =>
  rows
    .map((r) => ({
      recipientName: r.recipientName,
      itemName: r.itemName,
      itemId: r.itemId,
      reason: r.reason,
      disenchant: r.disenchant,
    }))
    .sort((a, b) => {
      const x = JSON.stringify([a.recipientName, a.itemId, a.reason, a.itemName]),
        y = JSON.stringify([b.recipientName, b.itemId, b.reason, b.itemName]);
      return x < y ? -1 : x > y ? 1 : 0;
    });
