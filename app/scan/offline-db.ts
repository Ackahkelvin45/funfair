// On-device copy of the tickets + a queue of scans made offline (IndexedDB).
import type { ScanResult } from '@/lib/scan-result';

export type LocalTicket = { id: string; name: string; usedAt: string | null; inside: boolean };
export type QueuedScan = { scanId: string; code: string; scannedAt: string; direction: 'IN' | 'OUT' };

let dbp: Promise<IDBDatabase> | undefined;
function open() {
  return (dbp ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('funfair-scanner', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('tickets', { keyPath: 'id' });
      r.result.createObjectStore('outbox', { keyPath: 'scanId' });
      r.result.createObjectStore('meta');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }));
}

const req = <T,>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

/** Run `fn` in one transaction and resolve once it has committed. */
async function tx<T>(stores: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => Promise<T> | T) {
  const t = (await open()).transaction(stores, mode);
  const done = new Promise<void>((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
  const out = await fn(t);
  await done;
  return out;
}

export const counts = () =>
  tx(['tickets', 'outbox'], 'readonly', async (t) => ({
    tickets: await req(t.objectStore('tickets').count()),
    pending: await req(t.objectStore('outbox').count()),
  }));

export const getMeta = <T,>(key: string) => tx(['meta'], 'readonly', (t) => req(t.objectStore('meta').get(key)) as Promise<T | undefined>);
export const setMeta = (key: string, value: unknown) => tx(['meta'], 'readwrite', (t) => { t.objectStore('meta').put(value, key); });

/** Store tickets from the server. `full` replaces everything (drops deleted batches). */
export const saveTickets = (tickets: LocalTicket[], full: boolean) =>
  tx(['tickets'], 'readwrite', (t) => {
    const s = t.objectStore('tickets');
    if (full) s.clear();
    for (const x of tickets) s.put(x);
  });

/** Check a ticket in or out on the device and queue the scan for upload, all in one transaction. Mirrors lib/checkin.ts. */
export const checkOffline = (scan: QueuedScan) =>
  tx(['tickets', 'outbox'], 'readwrite', async (t): Promise<ScanResult> => {
    const store = t.objectStore('tickets');
    const { code, direction } = scan;
    t.objectStore('outbox').put(scan);
    const ticket = (await req(store.get(code))) as LocalTicket | undefined;
    if (!ticket) return { result: 'INVALID', direction, code };
    const base = { direction, code, name: ticket.name, usedAt: ticket.usedAt ?? undefined };
    if (direction === 'IN') {
      if (ticket.inside) return { ...base, result: 'USED', inside: true };
      const usedAt = ticket.usedAt ?? scan.scannedAt;
      store.put({ ...ticket, inside: true, usedAt });
      return { ...base, result: 'VALID', usedAt, inside: true };
    }
    if (!ticket.inside) return { ...base, result: 'NOT_INSIDE', inside: false };
    store.put({ ...ticket, inside: false });
    return { ...base, result: 'EXITED', inside: false };
  });

export const queued = () => tx(['outbox'], 'readonly', (t) => req(t.objectStore('outbox').getAll()) as Promise<QueuedScan[]>);

/** Apply server answers to the local copy and drop the uploaded scans from the queue. */
export const applyResults = (results: ScanResult[], uploaded: string[] = []) =>
  tx(['tickets', 'outbox'], 'readwrite', async (t) => {
    const store = t.objectStore('tickets');
    for (const r of results) {
      if (!r.name) continue;
      const cur = (await req(store.get(r.code))) as LocalTicket | undefined;
      store.put({ id: r.code, name: r.name, usedAt: r.usedAt ?? cur?.usedAt ?? null, inside: r.inside ?? cur?.inside ?? false });
    }
    for (const id of uploaded) t.objectStore('outbox').delete(id);
  });
