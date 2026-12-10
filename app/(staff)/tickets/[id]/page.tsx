import Link from 'next/link';
import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import { db } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { money } from '@/lib/format';
import { deleteBatch } from '@/app/actions';
import { Icon } from '@/app/icons';
import { DownloadZip } from '../download-zip';

export const dynamic = 'force-dynamic';

const PAGE = 48;
const FILTERS = { all: 'All', unused: 'Not arrived', inside: 'Inside', left: 'Left' } as const;
type Filter = keyof typeof FILTERS;

export default async function BatchPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string; page?: string; created?: string }>;
}) {
  await requireUser('ADMIN');
  const { id } = await params;
  const sp = await searchParams;
  const filter: Filter = sp.status && sp.status in FILTERS ? (sp.status as Filter) : 'all';
  const page = Math.max(1, Number(sp.page) || 1);

  const batch = await db.batch.findUnique({ where: { id } });
  if (!batch) notFound();

  const WHERE = { all: {}, unused: { usedAt: null }, inside: { inside: true }, left: { inside: false, usedAt: { not: null } } } as const;
  const where = { batchId: id, ...WHERE[filter] };
  const [total, entered, insideNow, matching, tickets] = await Promise.all([
    db.ticket.count({ where: { batchId: id } }),
    db.ticket.count({ where: { batchId: id, usedAt: { not: null } } }),
    db.ticket.count({ where: { batchId: id, inside: true } }),
    db.ticket.count({ where }),
    db.ticket.findMany({ where, orderBy: { number: 'asc' }, skip: (page - 1) * PAGE, take: PAGE }),
  ]);
  const counts: Record<Filter, number> = { all: total, unused: total - entered, inside: insideNow, left: entered - insideNow };
  const pages = Math.max(1, Math.ceil(matching / PAGE));
  const qrs = await Promise.all(tickets.map((t) => QRCode.toDataURL(t.id, { width: 240, margin: 1, color: { dark: '#13206b' } })));
  const href = (f: Filter, p = 1) => `/tickets/${id}?${new URLSearchParams({ ...(f !== 'all' && { status: f }), ...(p > 1 && { page: String(p) }) })}`;

  return (
    <>
      <Link href="/tickets" className="back noprint"><Icon name="arrowLeft" size={16} />All batches</Link>
      <div className="page-head batch-head">
        <div>
          <h1>{batch.name}</h1>
          <p className="muted">
            {batch.quantity.toLocaleString()} tickets · {money(batch.priceMinor)} each · total value {money(batch.priceMinor * batch.quantity)}
          </p>
        </div>
        <form action={deleteBatch} className="noprint">
          <input type="hidden" name="id" value={batch.id} />
          <button className="danger"><Icon name="trash" size={16} />Delete batch</button>
        </form>
      </div>

      <div className="card noprint zip-card">
        {sp.created && <p className="ok"><Icon name="checkCircle" size={18} /> Created {batch.quantity.toLocaleString()} tickets.</p>}
        <p className="muted">Download one QR code PNG per ticket (named by its code) plus a spreadsheet. The ZIP is built on this device.</p>
        <DownloadZip batchId={batch.id} quantity={batch.quantity} />
      </div>

      <div className="toolbar noprint">
        <div className="tabs">
          {(Object.keys(FILTERS) as Filter[]).map((f) => (
            <Link key={f} href={href(f)} className={f === filter ? 'active' : ''}>{FILTERS[f]} <span>{counts[f]}</span></Link>
          ))}
        </div>
        <span className="muted">Page {page} of {pages}</span>
      </div>

      {tickets.length === 0 ? (
        <div className="card empty"><Icon name="ticket" size={44} /><p>No tickets here yet.</p></div>
      ) : (
        <div className="ticket-grid">
          {tickets.map((t, i) => (
            <div className="ticket" key={t.id}>
              <div className="ticket-qr"><img src={qrs[i]} alt={`QR for ${t.name}`} /></div>
              <div className="ticket-body">
                <div className="ticket-top">
                  <b>{t.name}</b>
                  {t.inside ? <span className="badge VALID">Inside</span> : t.usedAt ? <span className="badge EXITED">Left</span> : <span className="badge UNUSED">Not arrived</span>}
                </div>
                <span className="price">{money(batch.priceMinor)}</span>
                <code>{t.id}</code>
                {t.usedAt && <small className="muted">First entered {t.usedAt.toLocaleString()}</small>}
                <div className="ticket-actions noprint">
                  <a className="btn-light" href={qrs[i]} download={`${t.name.replace(/\W+/g, '-')}.png`}><Icon name="download" size={16} />PNG</a>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {pages > 1 && (
        <div className="pager noprint">
          {page > 1 ? <Link className="btn-light" href={href(filter, page - 1)}><Icon name="arrowLeft" size={16} />Previous</Link> : <span />}
          {page < pages && <Link className="btn-light" href={href(filter, page + 1)}>Next<Icon name="arrowRight" size={16} /></Link>}
        </div>
      )}
    </>
  );
}
