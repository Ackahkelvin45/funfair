import Link from 'next/link';
import { db } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { money } from '@/lib/format';
import { createBatch } from '../actions';
import { ActionForm } from '../action-form';
import { Icon } from '../icons';
import { DownloadZip } from './download-zip';

export const dynamic = 'force-dynamic';

export default async function Tickets() {
  await requireUser('ADMIN');
  const batches = await db.batch.findMany({
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { tickets: { where: { inside: true } } } } },
  });

  return (
    <>
      <div className="page-head">
        <h1>Tickets</h1>
        <p className="muted">Generate tickets in batches. Each batch downloads as a ZIP: one QR code PNG per ticket, named by its code, plus a spreadsheet.</p>
      </div>

      <div className="card">
        <h2>Generate a batch</h2>
        <ActionForm action={createBatch} submit={<><Icon name="plus" size={18} />Generate</>} className="row">
          <label className="grow">Batch name<input name="name" required placeholder="e.g. Regular, VIP, Kids" /></label>
          <label>Number of tickets<input name="quantity" type="number" min={1} max={10000} defaultValue={100} required style={{ width: 160 }} /></label>
          <label>Price per ticket ({process.env.CURRENCY || 'GHS'})<input name="price" type="number" min={0} step="0.01" defaultValue="0.00" required style={{ width: 160 }} /></label>
        </ActionForm>
      </div>

      {batches.length === 0 ? (
        <div className="card empty"><Icon name="ticket" size={44} /><p>No batches yet. Generate your first one above.</p></div>
      ) : (
        <div className="batch-list">
          {batches.map((b) => (
            <div className="card batch" key={b.id}>
              <div className="batch-info">
                <Link href={`/tickets/${b.id}`} className="batch-name">{b.name}</Link>
                <div className="batch-meta">
                  <span><Icon name="ticket" size={16} />{b.quantity.toLocaleString()} tickets</span>
                  <span><Icon name="tag" size={16} />{money(b.priceMinor)} each</span>
                  <span><Icon name="door" size={16} />{b._count.tickets.toLocaleString()} inside</span>
                  <span className="muted">{b.createdAt.toLocaleDateString()}</span>
                </div>
              </div>
              <div className="batch-actions"><DownloadZip batchId={b.id} quantity={b.quantity} /></div>
              <Link href={`/tickets/${b.id}`} className="btn-light">View<Icon name="arrowRight" size={16} /></Link>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
