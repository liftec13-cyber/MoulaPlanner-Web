import type { Operation } from './types.ts';
const prefix = 'moula-web:outbox:1:';
export function readOutbox(owner: string): Operation[] {
  try {
    const value = JSON.parse(localStorage.getItem(prefix + owner) || '[]');
    if (!Array.isArray(value) || value.length > 64) return [];
    return value
      .filter(
        (o: Operation) =>
          o &&
          typeof o.operationId === 'string' &&
          o.body &&
          ['comps', 'spec', 'event', 'archive'].includes(o.kind),
      )
      .map((o) => ({ ...o, state: o.state === 'SENDING' ? 'PENDING' : o.state }));
  } catch {
    return [];
  }
}
export function writeOutbox(owner: string, operations: Operation[]) {
  if (operations.length > 64) throw Error('Too many pending changes');
  localStorage.setItem(prefix + owner, JSON.stringify(operations));
}
export function deviceId() {
  const key = 'moula-web:device:1';
  let v = localStorage.getItem(key);
  if (!v || !/^[0-9a-f-]{36}$/.test(v)) {
    v = crypto.randomUUID();
    localStorage.setItem(key, v);
  }
  return v;
}
