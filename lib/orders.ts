import { db } from './db';
import { sendTickets } from './notify';

export const CURRENCY = process.env.CURRENCY || 'GHS';
// ponytail: unpaid checkouts hold their tickets this long; a spammer could hold stock for 30 min, add rate limiting if that happens
const HOLD_MINUTES = 30;

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

/** Calls the Paystack API. Returns `data` on success, null on any failure. */
export async function paystack(path: string, body?: object) {
  const key = process.env.PAYSTACK_SECRET_KEY;
  if (!key) throw new Error('PAYSTACK_SECRET_KEY is not set');
  const res = await fetch(`https://api.paystack.co${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
    cache: 'no-store',
  });
  const json = await res.json().catch(() => null);
  return res.ok && json?.status ? json.data : null;
}

/** Gives `n` free tickets of a batch to an order. Two buyers can't grab the same ticket. Returns how many it got. */
export async function reserve(tx: Tx, batchId: string, orderId: string, n: number) {
  return tx.$executeRaw`
    UPDATE "Ticket" SET "orderId" = ${orderId}, "updatedAt" = now()
    WHERE id IN (
      SELECT id FROM "Ticket" WHERE "batchId" = ${batchId} AND "orderId" IS NULL AND "usedAt" IS NULL
      ORDER BY number LIMIT ${n} FOR UPDATE SKIP LOCKED
    )`;
}

/** Unpaid checkouts older than HOLD_MINUTES give their tickets back. */
export async function releaseStale() {
  const cutoff = new Date(Date.now() - HOLD_MINUTES * 60_000);
  // Flip status first: confirmOrder flips EXPIRED → PAID, so tickets of an order paid meanwhile are never released
  await db.order.updateMany({ where: { status: 'PENDING', createdAt: { lt: cutoff } }, data: { status: 'EXPIRED' } });
  await db.ticket.updateMany({ where: { order: { status: 'EXPIRED' } }, data: { orderId: null } });
}

/** Marks an order paid and makes sure it holds all its tickets. Safe to call twice. */
export async function markPaid(orderId: string) {
  const flipped = await db.order.updateMany({
    where: { id: orderId, status: { in: ['PENDING', 'EXPIRED'] } },
    data: { status: 'PAID', paidAt: new Date() },
  });
  if (!flipped.count) return; // already handled

  const order = await db.order.findUniqueOrThrow({ where: { id: orderId } });
  try {
    await db.$transaction(async (tx) => {
      const need = order.quantity - (await tx.ticket.count({ where: { orderId } }));
      // Paid after the hold expired: grab tickets again
      if (need > 0 && (await reserve(tx, order.batchId, orderId, need)) < need) throw new Error('SOLD_OUT');
      await tx.ticket.updateMany({ where: { orderId }, data: { name: order.name } }); // scanner shows the buyer's name
    });
  } catch (e) {
    if ((e as Error).message !== 'SOLD_OUT') throw e;
    await db.order.update({ where: { id: orderId }, data: { status: 'REFUND' } });
    await db.ticket.updateMany({ where: { orderId }, data: { orderId: null } });
    return;
  }
  await sendTickets(orderId); // runs once per order: only the call that flipped it to PAID gets here
}

/** Asks Paystack whether the order was paid, and marks it paid if so. */
export async function confirmOrder(reference: string) {
  const order = await db.order.findUnique({ where: { reference } });
  if (!order || order.status === 'PAID' || order.status === 'REFUND') return;
  const tx = await paystack(`/transaction/verify/${encodeURIComponent(reference)}`);
  // Check the amount too: never trust a payment for less than the order
  if (tx?.status === 'success' && tx.amount === order.amountMinor && tx.currency === CURRENCY) await markPaid(order.id);
}
