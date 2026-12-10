import { db } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { money } from '@/lib/format';
import { RESULT_LABEL, type ScanResult } from '@/lib/scan-result';
import { AutoRefresh } from '@/app/auto-refresh';
import { Icon, type IconName } from '@/app/icons';

export const dynamic = 'force-dynamic';

const BUCKET_MIN = 5; // chart bar width in minutes
const WINDOW_MIN = 120; // chart covers the last 2 hours

export default async function Live() {
  await requireUser('ADMIN');
  const now = new Date();
  const windowStart = new Date(now.getTime() - WINDOW_MIN * 60_000);
  const last15 = new Date(now.getTime() - 15 * 60_000);

  const [generated, entered, inside, byResult, recentEntries, entries15, batches, insideByBatch, byUser, users, feed] = await Promise.all([
    db.ticket.count(),
    db.ticket.count({ where: { usedAt: { not: null } } }),
    db.ticket.count({ where: { inside: true } }),
    db.scan.groupBy({ by: ['result'], _count: true }),
    // every successful entry scan, re-entries included
    db.scan.findMany({ where: { result: 'VALID', scannedAt: { gte: windowStart } }, select: { scannedAt: true } }),
    db.scan.count({ where: { result: 'VALID', scannedAt: { gte: last15 } } }),
    db.batch.findMany({
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, quantity: true, priceMinor: true, _count: { select: { tickets: { where: { usedAt: { not: null } } } } } },
    }),
    db.ticket.groupBy({ by: ['batchId'], where: { inside: true }, _count: true }),
    db.scan.groupBy({ by: ['userId', 'result'], _count: true, _max: { scannedAt: true } }),
    db.user.findMany({ select: { id: true, username: true } }),
    db.scan.findMany({ orderBy: { scannedAt: 'desc' }, take: 12, include: { ticket: { select: { name: true } }, user: { select: { username: true } } } }),
  ]);

  const count = (r: string) => byResult.find((x) => x.result === r)?._count ?? 0;
  const [valid, used, invalid, exited, notInside] = [count('VALID'), count('USED'), count('INVALID'), count('EXITED'), count('NOT_INSIDE')];
  const failed = used + invalid + notInside;
  const pct = generated ? Math.round((inside / generated) * 100) : 0;
  const insideOf = (batchId: string) => insideByBatch.find((x) => x.batchId === batchId)?._count ?? 0;
  const valueIn = batches.reduce((s, b) => s + b.priceMinor * b._count.tickets, 0);

  // Entries per 5-minute bucket over the last 2 hours
  const buckets = Array.from({ length: WINDOW_MIN / BUCKET_MIN }, (_, i) => ({ start: new Date(windowStart.getTime() + i * BUCKET_MIN * 60_000), n: 0 }));
  for (const t of recentEntries) {
    const i = Math.floor((t.scannedAt.getTime() - windowStart.getTime()) / (BUCKET_MIN * 60_000));
    if (buckets[i]) buckets[i].n++;
  }
  const busiest = Math.max(0, ...buckets.map((b) => b.n));
  const peak = Math.max(1, busiest); // avoid dividing by 0
  const time = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  // Per-scanner activity
  const scanners = users
    .map((u) => {
      const rows = byUser.filter((r) => r.userId === u.id);
      const ok = rows.filter((r) => r.result === 'VALID' || r.result === 'EXITED').reduce((s, r) => s + r._count, 0);
      const total = rows.reduce((s, r) => s + r._count, 0);
      const last = rows.reduce<Date | null>((m, r) => (r._max.scannedAt && (!m || r._max.scannedAt > m) ? r._max.scannedAt : m), null);
      return { name: u.username, ok, denied: total - ok, total, last };
    })
    .filter((s) => s.total > 0)
    .sort((a, b) => b.total - a.total);

  const tiles: { label: string; value: string; sub: string; icon: IconName; color: string }[] = [
    { label: 'People inside now', value: inside.toLocaleString(), sub: `${pct}% of tickets`, icon: 'door', color: 'green' },
    { label: 'Arrived', value: entered.toLocaleString(), sub: `of ${generated.toLocaleString()} tickets · ${(generated - entered).toLocaleString()} not yet`, icon: 'ticket', color: 'blue' },
    { label: 'Exits', value: exited.toLocaleString(), sub: `${Math.max(0, valid - entered).toLocaleString()} came back in`, icon: 'logout', color: 'slate' },
    { label: 'Failed scans', value: failed.toLocaleString(), sub: `${used.toLocaleString()} already in · ${invalid.toLocaleString()} invalid · ${notInside.toLocaleString()} not inside`, icon: 'xCircle', color: 'red' },
    { label: 'Entry rate', value: `${(entries15 / 15).toFixed(1)}/min`, sub: `${entries15.toLocaleString()} in the last 15 min`, icon: 'activity', color: 'amber' },
    { label: 'Value admitted', value: money(valueIn), sub: 'ticket price × people arrived', icon: 'wallet', color: 'green' },
  ];

  return (
    <>
      <AutoRefresh active ms={3000} />
      <div className="page-head batch-head">
        <div>
          <h1>Live monitor</h1>
          <p className="muted">Updates every 3 seconds. Scans made offline appear once the scanner reconnects.</p>
        </div>
        <span className="live-pill"><span className="live-dot" />LIVE · {now.toLocaleTimeString()}</span>
      </div>

      <div className="stats live-stats">
        {tiles.map((t) => (
          <div className={`stat ${t.color}`} key={t.label}>
            <span className="icon"><Icon name={t.icon} size={22} /></span>
            <div><span>{t.label}</span><b>{t.value}</b><small className="muted">{t.sub}</small></div>
          </div>
        ))}
      </div>

      <div className="card">
        <div className="chart-head">
          <h2>Entries per {BUCKET_MIN} minutes <span className="muted" style={{ fontSize: '.8rem', fontWeight: 400 }}>incl. re-entries</span></h2>
          <span className="muted">Last 2 hours · busiest {busiest}</span>
        </div>
        <div className="chart" role="img" aria-label={`Entries per ${BUCKET_MIN} minutes over the last 2 hours, busiest ${busiest}`}>
          {buckets.map((b, i) => (
            <div className="bar-slot" key={i} data-tip={`${time(b.start)}: ${b.n} ${b.n === 1 ? 'entry' : 'entries'}`}>
              <div className="bar" style={{ height: b.n ? `${Math.max(3, (b.n / peak) * 100)}%` : 0 }} />
            </div>
          ))}
        </div>
        <div className="chart-axis">
          {buckets.filter((_, i) => i % 6 === 0).map((b) => <span key={b.start.getTime()}>{time(b.start)}</span>)}
          <span>now</span>
        </div>
      </div>

      <div className="grid live-grid">
        <div className="card">
          <h2>Live feed</h2>
          {feed.length === 0 ? <p className="muted">Waiting for the first scan…</p> : (
            <ul className="history feed">
              {feed.map((s) => (
                <li key={s.id}>
                  <span className={`badge ${s.result}`}>{RESULT_LABEL[s.result as ScanResult['result']]}</span>
                  <span className="grow">{s.ticket?.name ?? <code>{s.code}</code>}</span>
                  <small className="muted feed-meta">{s.user?.username ?? '—'} · {s.scannedAt.toLocaleTimeString()}</small>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <div className="card">
            <h2>Inside by batch</h2>
            {batches.length === 0 ? <p className="muted">No batches yet.</p> : batches.map((b) => {
              const now = insideOf(b.id);
              const p = b.quantity ? Math.round((now / b.quantity) * 100) : 0;
              return (
                <div className="batch-row" key={b.id}>
                  <div className="batch-row-top"><b>{b.name}</b><span className="muted">{now.toLocaleString()} inside · {b._count.tickets.toLocaleString()} arrived / {b.quantity.toLocaleString()}</span></div>
                  <div className="progress"><div style={{ width: `${p}%` }} /></div>
                </div>
              );
            })}
          </div>

          <div className="card">
            <h2>Scanners</h2>
            {scanners.length === 0 ? <p className="muted">No scans yet.</p> : (
              <table>
                <thead><tr><th>User</th><th>OK</th><th>Denied</th><th>Last</th></tr></thead>
                <tbody>
                  {scanners.map((s) => (
                    <tr key={s.name}>
                      <td className="wrap"><b>{s.name}</b></td>
                      <td>{s.ok.toLocaleString()}</td>
                      <td>{s.denied.toLocaleString()}</td>
                      <td className="muted">{s.last ? time(s.last) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
