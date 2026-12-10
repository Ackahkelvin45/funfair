import { db } from '@/lib/db';
import { ticketsPdf } from '@/lib/ticket-image';

// The buyer's tickets as a PDF. The reference is the secret, same as the order page.
export async function GET(_: Request, { params }: { params: Promise<{ reference: string }> }) {
  const { reference } = await params;
  const order = await db.order.findUnique({ where: { reference }, include: { batch: true, tickets: { orderBy: { number: 'asc' } } } });
  if (order?.status !== 'PAID' || !order.tickets.length) return new Response('Not found', { status: 404 });
  const pdf = await ticketsPdf(order.tickets, order.batch.priceMinor);
  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="kids-fun-party-tickets.pdf"`,
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
}
