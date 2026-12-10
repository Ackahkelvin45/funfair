import { createHmac, timingSafeEqual } from 'node:crypto';
import { confirmOrder } from '@/lib/orders';

// Paystack calls this when a payment succeeds, even if the buyer closed the page.
// Set it in Paystack → Settings → API Keys & Webhooks: https://<your-site>/api/paystack/webhook
export async function POST(req: Request) {
  const body = await req.text();
  const sig = req.headers.get('x-paystack-signature') ?? '';
  const expected = createHmac('sha512', process.env.PAYSTACK_SECRET_KEY ?? '').update(body).digest('hex');
  if (!process.env.PAYSTACK_SECRET_KEY || sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return new Response('bad signature', { status: 401 });
  }
  const event = JSON.parse(body);
  // confirmOrder re-checks the payment with Paystack, so the body's amount is never trusted on its own
  if (event.event === 'charge.success') await confirmOrder(String(event.data?.reference ?? ''));
  return new Response('ok');
}
