import Link from 'next/link';
import { db } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { Icon, type IconName } from '@/app/icons';
import { money } from '@/lib/format';
import { RESULT_LABEL, type ScanResult } from '@/lib/scan-result';

export const dynamic = 'force-dynamic';

export default async function Dashboard() {
  const user = await requireUser('ADMIN');
  const [created, entered, inside, totalScans, denied, recent, batches, online] = await Promise.all([
    db.ticket.count(),
    db.ticket.count({ where: { usedAt: { not: null } } }),
    db.ticket.count({ where: { inside: true } }),
    db.scan.count(),
    db.scan.count({ where: { result: { notIn: ['VALID', 'EXITED'] } } }),
    db.scan.findMany({ orderBy: { scannedAt: 'desc' }, take: 10, include: { ticket: true, user: true } }),
    db.batch.findMany({ select: { priceMinor: true, quantity: true } }),
    db.order.aggregate({ where: { status: 'PAID' }, _sum: { quantity: true, amountMinor: true } }),
  ]);
  const value = batches.reduce((sum, b) => sum + b.priceMinor * b.quantity, 0);
  const pct = created ? Math.round((entered / created) * 100) : 0;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  const stats = [
    { label: 'Tickets created', n: created, icon: 'ticket', color: 'blue' },
    { label: 'Inside now', n: inside, icon: 'door', color: 'green' },
    { label: 'Arrived', n: entered, icon: 'checkCircle', color: 'green' },
    { label: 'Not yet entered', n: created - entered, icon: 'clock', color: 'slate' },
    { label: 'Denied scans', n: denied, icon: 'xCircle', color: 'red' },
    { label: 'Total scans', n: totalScans, icon: 'scan', color: 'amber' },
    { label: 'Ticket value', n: value, money: true, icon: 'wallet', color: 'green' },
    { label: 'Sold online', n: online._sum.quantity ?? 0, icon: 'ticket', color: 'blue' },
    { label: 'Paid online', n: online._sum.amountMinor ?? 0, money: true, icon: 'wallet', color: 'amber' },
  ] satisfies { label: string; n: number; icon: IconName; color: string; money?: boolean }[];

  return (
    <>
      <section className="banner">
        <div>
          <h1>{greeting}, {user.username}</h1>
          <p>Here&apos;s how your event is going.</p>
        </div>
        <span className="pill">{new Date().toLocaleDateString(undefined, { dateStyle: 'long' })}</span>
      </section>

      <div className="stats">
        {stats.map((s) => (
          <div className={`stat ${s.color}`} key={s.label}>
            <span className="icon"><Icon name={s.icon} size={22} /></span>
            <div><b>{'money' in s ? money(s.n) : s.n.toLocaleString()}</b><span>{s.label}</span></div>
          </div>
        ))}
      </div>

      <div className="grid">
        <div className="card">
          <h2>Recent scans</h2>
          {recent.length === 0 ? <p className="muted">No scans yet.</p> : (
            <table>
              <thead><tr><th>Time</th><th>Result</th><th>Ticket</th><th>Scanned by</th></tr></thead>
              <tbody>
                {recent.map((s) => (
                  <tr key={s.id}>
                    <td>{s.scannedAt.toLocaleTimeString()}<br /><small className="muted">{s.scannedAt.toLocaleDateString()}</small></td>
                    <td><span className={`badge ${s.result}`}>{RESULT_LABEL[s.result as ScanResult['result']]}</span></td>
                    <td>{s.ticket?.name ?? <code>{s.code.slice(0, 24)}</code>}</td>
                    <td>{s.user?.username ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div>
          <div className="card">
            <h2>Attendance</h2>
            <b style={{ fontSize: '2rem' }}>{pct}%</b>
            <div className="progress"><div style={{ width: `${pct}%` }} /></div>
            <span className="muted">{entered.toLocaleString()} of {created.toLocaleString()} tickets used</span>
          </div>
          <div className="card quick">
            <h2>Quick actions</h2>
            <Link href="/tickets"><span className="qa"><Icon name="ticket" />Generate tickets</span><Icon name="arrowRight" size={18} /></Link>
            <Link href="/scan"><span className="qa"><Icon name="scan" />Open scanner</span><Icon name="arrowRight" size={18} /></Link>
            <Link href="/users"><span className="qa"><Icon name="users" />Manage users</span><Icon name="arrowRight" size={18} /></Link>
          </div>
        </div>
      </div>
    </>
  );
}
