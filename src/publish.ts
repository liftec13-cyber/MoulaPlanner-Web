import { planner } from './planner.ts';
import { ApiError } from './api.ts';
import { normalizePublicationMessage } from './publication-message.ts';
import { asset } from './config.ts';
import { CLASS_COLORS, STATUS_COLORS, orderedCompositions, specFile, trace } from './domain.ts';
import type { Composition, Format, Player, RaidEvent } from './types.ts';
interface Snapshot {
  event: RaidEvent;
  comps: Composition[];
  players: Player[];
  remaining: Player[];
  title: string;
  note: string;
  messageText?: string;
  format: Format;
}
const images = new Map<string, HTMLImageElement>();
async function load(path: string) {
  if (images.has(path)) return images.get(path)!;
  const image = new Image();
  image.src = asset(path);
  await image.decode();
  images.set(path, image);
  return image;
}
export async function renderPng(s: Snapshot) {
  s = { ...s, comps: orderedCompositions(s.comps, s.format) };
  await document.fonts.ready;
  await Promise.all(s.players.map((p) => load(specFile(p.class, p.spec))));
  await Promise.all(
    s.comps.flatMap((c) => trace(c, s.players).map((t) => load(specFile(t.beforeClass, t.before)))),
  );
  const width = 1000,
    pad = 14,
    gap = 12,
    columns = s.format === 40 ? 1 : 2,
    cardWidth = (width - pad * 2 - gap * (columns - 1)) / columns,
    groupsColumns = s.format === 40 ? 4 : 2,
    groupRows = Math.ceil(s.format / 5 / groupsColumns),
    groupHeight = 152;
  const cardHeights = s.comps.map(
      (c) =>
        44 +
        groupRows * (groupHeight + 9) +
        (trace(c, s.players).length ? Math.ceil(trace(c, s.players).length / 2) * 25 : 0) +
        10,
    ),
    rows = Array.from({ length: Math.ceil(s.comps.length / columns) }, (_, r) =>
      Math.max(...cardHeights.slice(r * columns, (r + 1) * columns)),
    );
  const footerLines: string[][] = [];
  for (const status of ['REGISTERED', 'BENCH', 'TENTATIVE', 'LATE', 'ABSENT', 'UNKNOWN']) {
    const group = s.remaining.filter((p) => p.status === status);
    if (group.length) footerLines.push([status, ...group.map((p) => p.id)]);
  }
  const measure = document.createElement('canvas').getContext('2d')!;
  const footerRows: {
    status: string | null;
    entries: { player: Player; x: number; name: string }[];
  }[] = [];
  for (const [status, ...ids] of footerLines) {
    const label = status === 'REGISTERED' ? 'BENCH' : status;
    measure.font = '600 13px Inter';
    let x = pad + measure.measureText(label).width + 25;
    let row: (typeof footerRows)[number] = { status, entries: [] };
    for (const id of ids) {
      const player = s.players.find((p) => p.id === id)!;
      const name = player.name + (status === 'BENCH' ? ' [BENCH]' : '');
      measure.font = '400 14px Inter';
      const w = measure.measureText(name).width;
      if (x + w > width - pad - 10 && row.entries.length) {
        footerRows.push(row);
        row = { status: null, entries: [] };
        x = pad + 9;
      }
      row.entries.push({ player, x, name });
      x += w + 20;
    }
    footerRows.push(row);
  }
  const footerHeight = footerRows.length * 25 + 16;
  measure.font = '400 15px Inter';
  const noteLines: string[] = [];
  if (s.note) {
    for (const paragraph of ('Note : ' + s.note).split('\n')) {
      let line = '';
      for (const char of paragraph) {
        if (measure.measureText(line + char).width > width - pad * 2 - 18) {
          noteLines.push(line);
          line = '';
        }
        line += char;
      }
      noteLines.push(line);
    }
  }
  const height =
    70 +
    rows.reduce((a, b) => a + b + gap, 0) +
    footerHeight +
    (noteLines.length ? noteLines.length * 23 + 24 : 0) +
    pad;
  const scale = Math.min(2.2, 4096 / width, 4096 / height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.fillStyle = '#0b0e13';
  ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = 'middle';
  const text = (
    value: string,
    x: number,
    y: number,
    color = '#eef0f3',
    size = 16,
    bold = false,
    max?: number,
  ) => {
    ctx.fillStyle = color;
    ctx.font = `${bold ? '600' : '400'} ${size}px Inter`;
    if (max) {
      while (ctx.measureText(value).width > max && value.length > 1)
        value = value.slice(0, -2) + '…';
    }
    ctx.fillText(value, x, y);
  };
  const border = (x: number, y: number, w: number, h: number) => {
    ctx.strokeStyle = '#36404d';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w, h);
  };
  text(s.title, pad, 29, '#eef0f3', 18, true, width - pad * 2);
  let y = 65;
  for (let row = 0; row < rows.length; row++) {
    for (let col = 0; col < columns; col++) {
      const index = row * columns + col,
        c = s.comps[index];
      if (!c) continue;
      const x = pad + col * (cardWidth + gap);
      border(x, y, cardWidth, rows[row]);
      text(c.name, x + 10, y + 19, '#eef0f3', 19, true);
      ctx.fillStyle = '#f02d4b';
      ctx.fillRect(x + 10, y + 34, cardWidth - 20, 2);
      const groupW = (cardWidth - 20 - (groupsColumns - 1) * 9) / groupsColumns;
      for (let group = 1; group <= s.format / 5; group++) {
        const gx = x + 10 + ((group - 1) % groupsColumns) * (groupW + 9),
          gy = y + 44 + Math.floor((group - 1) / groupsColumns) * (groupHeight + 9);
        border(gx, gy, groupW, groupHeight);
        ctx.fillStyle = '#222833';
        ctx.fillRect(gx + 1, gy + 1, groupW - 1, 24);
        text('GROUP ' + group, gx + 8, gy + 13, '#b4bbc6', 12);
        for (let slot = 1; slot <= 5; slot++) {
          const r = c.slots.find((r) => r.group === group && r.slot === slot),
            p = s.players.find((p) => p.id === r?.registrationId);
          if (!p) continue;
          const py = gy + 39 + (slot - 1) * 25;
          ctx.drawImage(images.get(specFile(p.class, p.spec))!, gx + 7, py - 10, 20, 20);
          text(
            p.name,
            gx + 34,
            py,
            CLASS_COLORS[p.class || ''] || '#b4bbc6',
            16,
            false,
            groupW - 40,
          );
        }
      }
      const changes = trace(c, s.players);
      let tx = x + 10,
        ty = y + 44 + groupRows * (groupHeight + 9) + 9;
      for (const t of changes) {
        const nameWidth = Math.min(150, ctx.measureText(t.player.name).width);
        if (tx + nameWidth + 62 > x + cardWidth - 10) {
          tx = x + 10;
          ty += 25;
        }
        text(t.player.name, tx, ty, CLASS_COLORS[t.player.class || ''], 13, false, 150);
        tx += nameWidth + 7;
        ctx.drawImage(images.get(specFile(t.beforeClass, t.before))!, tx, ty - 9, 18, 18);
        text('→', tx + 22, ty, '#b4bbc6', 15);
        ctx.drawImage(images.get(specFile(t.afterClass, t.after))!, tx + 40, ty - 9, 18, 18);
        tx += 70;
      }
    }
    y += rows[row] + gap;
  }
  border(pad, y, width - pad * 2, footerHeight);
  let fy = y + 16;
  for (const row of footerRows) {
    if (row.status)
      text(
        row.status === 'REGISTERED' ? 'BENCH' : row.status,
        pad + 9,
        fy,
        STATUS_COLORS[row.status] || '#eef0f3',
        13,
        true,
      );
    for (const entry of row.entries)
      text(entry.name, entry.x, fy, CLASS_COLORS[entry.player.class || ''] || '#b4bbc6', 14);
    fy += 25;
  }
  y += footerHeight + 10;
  if (noteLines.length) {
    border(pad, y, width - pad * 2, noteLines.length * 23 + 18);
    noteLines.forEach((line, i) => text(line, pad + 9, y + 18 + i * 23, '#eef0f3', 15));
  }
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(Error('Image capture failed'))), 'image/png'),
  );
  if (blob.size > 4 * 1024 * 1024) throw Error('The publication image is too large');
  return blob;
}
export async function publishPng(
  s: Snapshot,
  destination: 'OFF' | 'EVENT' | 'DOWNLOAD',
): Promise<string> {
  if (destination === 'DOWNLOAD') {
    const blob = await renderPng(structuredClone(s));
    const url = URL.createObjectURL(blob),
      a = document.createElement('a');
    a.href = url;
    a.download = 'MoulaPlanner-' + s.format + '.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return 'Image saved.';
  }
  await planner.rights();
  if (!planner.user) throw Error('Sign in before publishing');
  if (planner.ops.length || Object.keys(planner.drafts).length)
    throw Error('Wait for central confirmation before publishing');
  const owner = planner.user.id;
  const expectedChannelId = destination === 'EVENT' ? s.event.channelId : '1549887982423777358';
  if (!expectedChannelId) throw Error('This event has no confirmed Discord channel');
  const messageText = normalizePublicationMessage(s.messageText || '');
  const sha = async (text: string) =>
    Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))),
    )
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('');
  const messageSha256 = await sha(messageText);
  const intent = {
    eventId: s.event.id,
    format: s.format,
    destination,
    expectedChannelId,
    title: s.title,
    messageText,
    revisions: s.comps.map((c) => [c.id, c.revision]).sort(),
  };
  const key = `moula-web:publish:4:${owner}:${await sha(JSON.stringify(intent))}`;
  const prior = JSON.parse(localStorage.getItem(key) || 'null');
  if (prior?.state === 'ACK')
    throw Error(
      'This publication is already confirmed. Check Discord before sending another copy.',
    );
  const operationId = prior?.operationId || crypto.randomUUID();
  localStorage.setItem(
    key,
    JSON.stringify({ operationId, eventId: s.event.id, state: 'PENDING', createdAt: Date.now() }),
  );
  try {
    const r = await planner.api.edge('moula-comps-publish', {
      schema: 4,
      operationId,
      eventId: s.event.id,
      format: s.format,
      destination,
      expectedChannelId,
      title: s.title,
      messageText,
      client: 'WEB',
    });
    if (
      planner.user?.id !== owner ||
      r.schema !== 4 ||
      r.status !== 'ACK' ||
      r.operationId !== operationId ||
      r.channelId !== expectedChannelId ||
      r.messageSha256 !== messageSha256 ||
      !/^[1-9][0-9]{14,19}$/.test(r.messageId || '') ||
      !/^[a-f0-9]{64}$/.test(r.pngSha256 || '') ||
      !/^[a-f0-9]{64}$/.test(r.snapshotSha256 || '') ||
      !Array.isArray(r.revisions) ||
      r.revisions.length < 1 ||
      r.revisions.length > 26 ||
      new Set(r.revisions.map((v: { id: string }) => v.id)).size !== r.revisions.length ||
      r.revisions.some(
        (v: { id: string; name: string; revision: string }) =>
          !/^[a-f0-9-]{36}$/.test(v.id) ||
          typeof v.name !== 'string' ||
          !/^[0-9]+$/.test(v.revision),
      ) ||
      !Number.isFinite(Date.parse(r.confirmedAt)) ||
      r.renderer !== 'MOULA_SERVER_PNG_1'
    )
      throw Error('Publication not confirmed. Check Discord before sending again.');
    localStorage.setItem(key, JSON.stringify({ ...r, eventId: s.event.id, state: 'ACK' }));
    return (
      'Published · ' +
      r.revisions
        .map((v: { name: string; revision: string }) => `${v.name} r${v.revision}`)
        .join(' · ')
    );
  } catch (e) {
    if (e instanceof ApiError && [400, 401, 403, 404, 409, 413, 426, 429].includes(e.status))
      localStorage.removeItem(key);
    throw e;
  }
}
