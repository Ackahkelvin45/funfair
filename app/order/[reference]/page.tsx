import Link from 'next/link';
import QRCode from 'qrcode';
import { db } from '@/lib/db';
import { EVENT } from '@/lib/event';
import { confirmOrder } from '@/lib/orders';
import { money } from '@/lib/format';
import { AutoRefresh } from '@/app/auto-refresh';
import { Icon } from '@/app/icons';

export const dynamic = 'force-dynamic';
export const metadata = { robots: 'noindex' };

// Paystack sends the buyer here after paying. The reference in the URL is secret: this page is their ticket.
export default async function Order({ params }: { params: Promise<{ reference: string }> }) {
  const { reference } = await params;
  await confirmOrder(reference).catch(console.error);
  const order = await getOrder(reference);

  return (
    <div className="site">
      <header className="site-nav">
        <Link href="/" className="brand"><span className="brand-logo"><Icon name="ticket" /></span>{EVENT.name}</Link>
      </header>
      <main className="order">{order ? <Body order={order} /> : <Message icon="xCircle" title="Order not found" text="Check the link and try again." />}</main>
    </div>
  );
}

const getOrder = (reference: string) =>
  db.order.findUnique({ where: { reference }, include: { batch: true, tickets: { orderBy: { number: 'asc' } } } });
type FullOrder = NonNullable<Awaited<ReturnType<typeof getOrder>>>;

async function Body({ order }: { order: FullOrder }) {
  if (order.status === 'PENDING') {
    return (
      <>
        <AutoRefresh active ms={4000} />
        <Message icon="clock" title="Waiting for your payment" text="If you approved a mobile money prompt, this page updates by itself in a few seconds." />
        <p className="center"><Link href="/#tickets" className="btn-light">Start again</Link></p>
      </>
    );
  }
  if (order.status === 'EXPIRED') {
    return (
      <>
        <Message icon="xCircle" title="Payment not completed" text="Your tickets were not reserved any more. You can buy again." />
        <p className="center"><Link href="/#tickets" className="btn">Buy tickets</Link></p>
      </>
    );
  }
  if (order.status === 'REFUND') {
    return <Message icon="alert" title="Sold out" text={`Your payment came through after the tickets sold out. We'll refund ${money(order.amountMinor)}. Questions? Call ${EVENT.contact.join(' or ')}.`} />;
  }

  const qrs = await Promise.all(order.tickets.map((t) => QRCode.toDataURL(t.id, { width: 480, margin: 2, color: { dark: '#13206b' } })));
  return (
    <>
      <div className="order-head">
        <span className="order-ok"><Icon name="checkCircle" size={30} /></span>
        <h1>You&apos;re going, {order.name.split(' ')[0]}!</h1>
        <p className="muted">{order.quantity} × {order.batch.name} · {money(order.amountMinor)} paid · {EVENT.date}, {EVENT.venue}</p>
        <p className="order-tip"><Icon name="alert" size={18} />Download the PDF or save this page. Each code lets one person in.</p>
        <a href={`/order/${order.reference}/pdf`} className="btn gold order-pdf" download><Icon name="download" size={20} />Download tickets (PDF)</a>
      </div>
      <div className="order-tickets">
        {order.tickets.map((t, i) => (
          <div className="order-ticket" key={t.id}>
            <img src={qrs[i]} alt={`QR code for ticket ${t.id}`} />
            <b>{order.batch.name} · {i + 1} of {order.tickets.length}</b>
            <code>{t.id}</code>
            <a href={qrs[i]} download={`${t.id}.png`} className="btn-light"><Icon name="download" size={16} />Save</a>
          </div>
        ))}
      </div>
    </>
  );
}

function Message({ icon, title, text }: { icon: 'clock' | 'xCircle' | 'alert'; title: string; text: string }) {
  return (
    <div className="card order-msg">
      <Icon name={icon} size={40} />
      <h1>{title}</h1>
      <p className="muted">{text}</p>
    </div>
  );
}
