import Link from 'next/link';
import type { Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { money } from '@/lib/format';
import { paystack, releaseStale } from '@/lib/orders';
import { resendTickets, verifyPayment } from '@/app/actions';
import { ActionForm } from '@/app/action-form';
import { Icon } from '@/app/icons';

export const dynamic = 'force-dynamic';

const FILTERS = { all: 'All', PAID: 'Paid', PENDING: 'Pending', EXPIRED: 'Not completed', REFUND: 'Refund' } as const;
type Filter = keyof typeof FILTERS;
const LABEL: Record<string, string> = { PAID: 'Paid', PENDING: 'Pending', EXPIRED: 'Not completed', REFUND: 'Needs refund' };
const PER_PAGE = 50;
const when = (d: Date | string | null | undefined) => (d ? new Date(d).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

export default async function Payments({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; page?: string; view?: string }> }) {
  await requireUser('ADMIN');
  await releaseStale();
  const sp = await searchParams;
  const filter: Filter = sp.status && sp.status in FILTERS ? (sp.status as Filter) : 'all';
  const q = sp.q?.trim() ?? '';
  const page = Math.max(1, Number(sp.page) || 1);

  const search: Prisma.OrderWhereInput = q
    ? { OR: ['name', 'email', 'phone', 'reference'].map((f) => ({ [f]: { contains: q, mode: 'insensitive' } })) }
    : {};
  const where: Prisma.OrderWhereInput = { ...search, ...(filter !== 'all' && { status: filter }) };

  const [orders, total, byStatus, paid] = await Promise.all([
    db.order.findMany({ where, include: { batch: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, skip: (page - 1) * PER_PAGE, take: PER_PAGE }),
    db.order.count({ where }),
    db.order.groupBy({ by: ['status'], where: search, _count: true }),
    db.order.aggregate({ where: { status: 'PAID' }, _sum: { amountMinor: true, quantity: true }, _count: true }),
  ]);
  const counts = Object.fromEntries(byStatus.map((s) => [s.status, s._count])) as Record<string, number>;
  counts.all = byStatus.reduce((n, s) => n + s._count, 0);
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));

  // Keeps the current filter/search in every link
  const href = (p: { status?: string; page?: number; view?: string }) => {
    const u = new URLSearchParams();
    const status = p.status ?? filter;
    if (status !== 'all') u.set('status', status);
    if (q) u.set('q', q);
    if ((p.page ?? 1) > 1) u.set('page', String(p.page));
    if (p.view) u.set('view', p.view);
    return `/payments${u.size ? `?${u}` : ''}`;
  };

  return (
    <>
      <div className="page-head">
        <h1>Payments</h1>
        <p className="muted">Every online order. Open one to verify it with Paystack or resend its tickets.</p>
      </div>

      <div className="stats">
        <div className="stat green"><span className="icon"><Icon name="wallet" size={22} /></span><div><b>{money(paid._sum.amountMinor ?? 0)}</b><span>Collected</span></div></div>
        <div className="stat blue"><span className="icon"><Icon name="checkCircle" size={22} /></span><div><b>{paid._count.toLocaleString()}</b><span>Paid orders · {(paid._sum.quantity ?? 0).toLocaleString()} tickets</span></div></div>
        <div className="stat amber"><span className="icon"><Icon name="clock" size={22} /></span><div><b>{(counts.PENDING ?? 0).toLocaleString()}</b><span>Pending now</span></div></div>
        <div className="stat red"><span className="icon"><Icon name="alert" size={22} /></span><div><b>{(counts.REFUND ?? 0).toLocaleString()}</b><span>Need refund</span></div></div>
      </div>

      <div className="toolbar">
        <div className="tabs">
          {(Object.keys(FILTERS) as Filter[]).map((f) => (
            <Link key={f} href={href({ status: f })} className={f === filter ? 'active' : ''}>{FILTERS[f]} <span>{counts[f] ?? 0}</span></Link>
          ))}
        </div>
        <form className="pay-search">
          {filter !== 'all' && <input type="hidden" name="status" value={filter} />}
          <input name="q" defaultValue={q} placeholder="Name, email, phone or reference" aria-label="Search orders" />
          <button>Search</button>
        </form>
      </div>

      {orders.length === 0 ? (
        <div className="card empty"><Icon name="wallet" size={44} /><p>{q ? 'No orders match that search.' : 'No orders here yet.'}</p></div>
      ) : (
        <div className="card">
          <table>
            <thead><tr><th>Buyer</th><th>Tickets</th><th>Amount</th><th>Status</th><th>Date</th><th></th></tr></thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <td><b>{o.name}</b><br /><small className="muted">{o.email} · {o.phone}</small></td>
                  <td>{o.quantity} × {o.batch.name}</td>
                  <td className="nowrap">{money(o.amountMinor)}</td>
                  <td><span className={`badge pay-${o.status}`}>{LABEL[o.status] ?? o.status}</span></td>
                  <td className="muted nowrap">{when(o.createdAt)}</td>
                  <td style={{ textAlign: 'right' }}><Link className="btn-light" href={href({ page, view: o.reference })} scroll={false}>Details</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
          {pages > 1 && (
            <div className="pager">
              {page > 1 && <Link href={href({ page: page - 1 })}>Previous</Link>}
              <span className="muted">Page {page} of {pages}</span>
              {page < pages && <Link href={href({ page: page + 1 })}>Next</Link>}
            </div>
          )}
        </div>
      )}

      {sp.view && <OrderModal reference={sp.view} close={href({ page })} />}
    </>
  );
}

async function OrderModal({ reference, close }: { reference: string; close: string }) {
  const order = await db.order.findUnique({
    where: { reference },
    include: { batch: true, tickets: { orderBy: { number: 'asc' } } },
  });
  // Live from Paystack: what really happened to the money
  let ps: Record<string, any> | null = null; // eslint-disable-line @typescript-eslint/no-explicit-any
  let psError = '';
  if (order && order.amountMinor > 0) {
    try {
      ps = await paystack(`/transaction/verify/${encodeURIComponent(reference)}`);
      if (!ps) psError = 'Paystack has no transaction for this order (the buyer never opened the payment window).';
    } catch {
      psError = "Couldn't reach Paystack.";
    }
  }
  const auth = ps?.authorization ?? {};

  return (
    <div className="modal-wrap">
      <Link href={close} className="modal-backdrop" aria-label="Close" scroll={false} />
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="order-title">
        {!order ? (
          <>
            <div className="modal-head"><h2 id="order-title">Order not found</h2><Link href={close} className="modal-x" aria-label="Close" scroll={false}><Icon name="x" /></Link></div>
            <p className="muted">No order has the reference <code>{reference}</code>.</p>
          </>
        ) : (
          <>
            <div className="modal-head">
              <div>
                <span className={`badge pay-${order.status}`}>{LABEL[order.status] ?? order.status}</span>
                <h2 id="order-title">{order.name}</h2>
                <p className="muted">{order.quantity} × {order.batch.name} · <b>{money(order.amountMinor)}</b></p>
              </div>
              <Link href={close} className="modal-x" aria-label="Close" scroll={false}><Icon name="x" /></Link>
            </div>

            {order.status === 'REFUND' && (
              <p className="error">This buyer paid after the tickets sold out. Refund them from the Paystack dashboard (Transactions → this reference → Refund).</p>
            )}

            <div className="modal-actions">
              <ActionForm action={verifyPayment} submit={<><Icon name="refresh" size={18} />Verify with Paystack</>}>
                <input type="hidden" name="reference" value={order.reference} />
              </ActionForm>
              {order.status === 'PAID' && (
                <ActionForm action={resendTickets} submit={<><Icon name="arrowRight" size={18} />Resend tickets</>}>
                  <input type="hidden" name="reference" value={order.reference} />
                </ActionForm>
              )}
              {order.status === 'PAID' && <a className="btn" href={`/order/${order.reference}`} target="_blank" rel="noopener"><Icon name="ticket" size={18} />Buyer&apos;s ticket page</a>}
            </div>

            <div className="detail-grid">
              <section>
                <h3>Buyer</h3>
                <dl>
                  <dt>Name</dt><dd>{order.name}</dd>
                  <dt>Email</dt><dd><a href={`mailto:${order.email}`}>{order.email}</a></dd>
                  <dt>Phone</dt><dd><a href={`tel:${order.phone}`}>{order.phone}</a></dd>
                </dl>
              </section>
              <section>
                <h3>Order</h3>
                <dl>
                  <dt>Reference</dt><dd><code>{order.reference}</code></dd>
                  <dt>Ticket type</dt><dd>{order.batch.name} · {money(order.batch.priceMinor)} each</dd>
                  <dt>Started</dt><dd>{when(order.createdAt)}</dd>
                  <dt>Paid</dt><dd>{when(order.paidAt)}</dd>
                </dl>
              </section>
              <section className="wide">
                <h3>Paystack</h3>
                {order.amountMinor === 0 ? (
                  <p className="muted">Free order: no payment.</p>
                ) : psError ? (
                  <p className="muted">{psError}</p>
                ) : ps && (
                  <dl>
                    <dt>Status</dt><dd><b>{ps.status}</b>{ps.gateway_response && <> · {ps.gateway_response}</>}</dd>
                    <dt>Amount</dt><dd>{money(ps.amount)}{ps.amount !== order.amountMinor && <b className="text-red"> (order is {money(order.amountMinor)})</b>}</dd>
                    <dt>Paystack fees</dt><dd>{ps.fees != null ? money(ps.fees) : '—'}</dd>
                    <dt>Method</dt><dd>{[ps.channel?.replace('_', ' '), auth.bank, auth.brand, auth.last4 && `•••• ${auth.last4}`].filter(Boolean).join(' · ') || '—'}</dd>
                    <dt>Paid at</dt><dd>{when(ps.paid_at)}</dd>
                    <dt>Customer</dt><dd>{ps.customer?.email ?? '—'}</dd>
                    <dt>Mode</dt><dd>{ps.domain === 'live' ? 'Live' : 'Test'}</dd>
                  </dl>
                )}
              </section>
              <section className="wide">
                <h3>Tickets ({order.tickets.length})</h3>
                {order.tickets.length === 0 ? (
                  <p className="muted">No tickets held by this order.</p>
                ) : (
                  <ul className="detail-tickets">
                    {order.tickets.map((t) => (
                      <li key={t.id}>
                        <code>{t.id}</code>
                        <span className={`badge ${t.inside ? 'VALID' : t.usedAt ? 'EXITED' : 'UNUSED'}`}>{t.inside ? 'Inside' : t.usedAt ? 'Left' : 'Not arrived'}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
