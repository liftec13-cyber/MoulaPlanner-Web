import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Planner } from '../src/planner.ts';
import { Api } from '../src/api.ts';
import { digest, normalizePlayer, normalizeComposition } from '../src/domain.ts';
import { EVENT, OWNER, user, permissions, basis, registrations, compositions } from './fixtures.ts';
const memory = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => memory.set(k, v),
    removeItem: (k: string) => memory.delete(k),
  },
});
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
function fixture() {
  const p = new Planner();
  const players = registrations.map((r) =>
    normalizePlayer(r, new Map(registrations.map((r) => [r.discord_user_id, r.name]))),
  );
  const initial = {
    eventId: EVENT,
    players,
    compositions: compositions.map(normalizeComposition),
    basis: structuredClone(basis),
    token: 'fixture',
    bindingsVersion: 1,
  };
  Object.assign(p, {
    phase: 'ready',
    user: structuredClone(user),
    access: { permissions },
    accessAt: Date.now(),
    writeLease: true,
    selected: EVENT,
    detail: structuredClone(initial),
  });
  const read = deferred<typeof initial>(),
    write = deferred<boolean>();
  let blockFirst = false,
    badActor = false;
  const commands: any[] = [];
  p.api = {
    pauseUntil: 0,
    detail: async () => read.promise,
    rpc: async (name: string, body: any) => {
      assert.equal(name, 'event_comps_apply_v1');
      const op = structuredClone(body.op),
        c = op.command;
      commands.push(op);
      if (blockFirst && commands.length === 1) await write.promise;
      return {
        status: 'ACK',
        actor: badActor ? '00000000-0000-4000-8000-000000000000' : OWNER,
        guildId: '1549887981014360166',
        compositionId: c.compositionId,
        operationId: op.operationId,
        operationKind: c.kind,
        requestDigest: await digest(op),
        intentHash: c.intentHash,
        clientRevision: c.clientRevision,
        revision: String(Number(op.expectedRevision) + 1),
        sourceBasis: structuredClone(basis),
      };
    },
  } as unknown as Api;
  const stop = () => {
    p.disposed = true;
    if (p.worker) clearTimeout(p.worker);
    read.resolve(structuredClone(initial));
    write.resolve(true);
  };
  return {
    p,
    players,
    initial,
    read,
    write,
    commands,
    stop,
    block: () => {
      blockFirst = true;
    },
    bad: (value: boolean) => {
      badActor = value;
    },
  };
}
test('staging a move clears obsolete loading and a late read cannot overwrite it', async () => {
  const f = fixture();
  try {
    const reading = f.p.refreshDetail();
    assert.equal(f.p.loading, true);
    const id = f.players[2].id,
      target = f.initial.compositions[0];
    f.p.move(id, target.format, target.id, 2, 1);
    assert.equal(f.p.loading, false);
    f.read.resolve(structuredClone(f.initial));
    await reading;
    assert.equal(f.p.detail?.compositions[0].slots.find((s) => s.registrationId === id)?.group, 2);
  } finally {
    f.stop();
  }
});
test('successive composition writes finish while a background detail read remains blocked', async () => {
  const f = fixture();
  try {
    const reading = f.p.refreshDetail();
    const id = f.players[2].id,
      target = f.initial.compositions[0];
    f.p.move(id, target.format, target.id, 2, 1);
    await f.p.process();
    assert.equal(f.commands.length, 1);
    assert.equal(f.p.busy, false);
    f.p.move(id, target.format, target.id, 2, 2);
    await f.p.process();
    assert.equal(f.commands.length, 2);
    assert.equal(f.p.ops.length, 0);
    assert.equal(
      f.commands[1].expectedRevision,
      String(Number(f.commands[0].expectedRevision) + 1),
    );
    assert.equal(f.p.detail?.compositions[0].slots.find((s) => s.registrationId === id)?.slot, 2);
    f.read.resolve(structuredClone(f.initial));
    await reading;
    assert.equal(f.p.detail?.compositions[0].slots.find((s) => s.registrationId === id)?.slot, 2);
  } finally {
    f.stop();
  }
});
test('a newer move during an in-flight write survives the older central ACK', async () => {
  const f = fixture();
  try {
    f.block();
    const id = f.players[2].id,
      target = f.initial.compositions[0];
    f.p.move(id, target.format, target.id, 2, 1);
    const first = f.p.process();
    while (!f.commands.length) await new Promise((r) => setTimeout(r, 1));
    f.p.move(id, target.format, target.id, 2, 2);
    f.write.resolve(true);
    await first;
    assert.equal(f.p.detail?.compositions[0].slots.find((s) => s.registrationId === id)?.slot, 2);
    await f.p.process();
    assert.equal(f.commands.length, 2);
    assert.equal(f.p.ops.length, 0);
    assert.equal(f.commands[1].command.slots.find((s: any) => s.registrationId === id).slot, 2);
  } finally {
    f.stop();
  }
});
test('unverified acknowledgement preserves the exact durable operation for retry', async () => {
  const f = fixture();
  try {
    f.bad(true);
    const target = f.initial.compositions[0];
    f.p.move(f.players[2].id, target.format, target.id, 2, 1);
    await f.p.process();
    assert.equal(f.p.ops.length, 1);
    assert.equal(f.p.ops[0].state, 'PENDING');
    assert.ok(f.p.drafts[EVENT]);
    f.bad(false);
    await f.p.process();
    assert.equal(f.commands.length, 2);
    assert.deepEqual(f.commands[0], f.commands[1]);
    assert.equal(f.p.ops.length, 0);
  } finally {
    f.stop();
  }
});
