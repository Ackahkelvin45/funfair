import Image from 'next/image';
import Link from 'next/link';
import flyer from '@/asserts/img/image.png';
import { db } from '@/lib/db';
import { EVENT } from '@/lib/event';
import { CURRENCY, releaseStale } from '@/lib/orders';
import { BuyForm } from './buy-form';
import { Icon } from './icons';

export const dynamic = 'force-dynamic';
const MAP_LINK = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(EVENT.mapQuery)}`;

export const metadata = { title: `${EVENT.name} · Tickets` };

export default async function Home() {
  await releaseStale();
  const batches = await db.batch.findMany({
    where: { onSale: true },
    orderBy: { priceMinor: 'asc' },
    include: { _count: { select: { tickets: { where: { orderId: null, usedAt: null } } } } },
  });
  const types = batches.map((b) => ({ id: b.id, name: b.name, priceMinor: b.priceMinor, left: b._count.tickets }));

  return (
    <div className="site">
      <header className="site-nav">
        <div className="brand"><span className="brand-logo"><Icon name="ticket" /></span>{EVENT.name}</div>
        <a href="#tickets" className="btn gold">Buy tickets</a>
      </header>

      <section className="hero">
        <div className="hero-inner">
          <span className="hero-kicker">{EVENT.date}</span>
          <h1>{EVENT.name}</h1>
          <p>{EVENT.tagline}</p>
          <div className="hero-facts">
            <span><Icon name="calendar" size={18} />{EVENT.time}</span>
            <a href="#location"><Icon name="mapPin" size={18} />{EVENT.venue}</a>
          </div>
          <a href="#tickets" className="btn gold big">Get your tickets<Icon name="arrowRight" size={18} /></a>
        </div>
        <Image src={flyer} alt={`${EVENT.name} flyer: ${EVENT.date}, ${EVENT.time}, ${EVENT.venue}`} className="hero-flyer" priority placeholder="blur" sizes="(min-width: 700px) 420px, 100vw" />
      </section>

      <section className="site-section">
        <h2>What&apos;s on</h2>
        <p className="lead">{EVENT.about}</p>
        <ul className="activities">
          {EVENT.activities.map((a) => <li key={a}><Icon name="check" size={16} />{a}</li>)}
        </ul>
      </section>

      <section className="site-section" id="location">
        <h2>Location</h2>
        <iframe className="map" title={`Map of ${EVENT.venue}`} loading="lazy" referrerPolicy="no-referrer-when-downgrade"
          src={`https://www.google.com/maps?q=${encodeURIComponent(EVENT.mapQuery)}&output=embed`} />
        <a href={MAP_LINK} target="_blank" rel="noopener" className="btn map-btn"><Icon name="mapPin" size={18} />Open in Google Maps</a>
      </section>

      <section className="site-section buy-section" id="tickets">
        <div>
          <h2>Tickets</h2>
          <ol className="steps">
            <li><b>Choose</b> your ticket type and how many.</li>
            <li><b>Pay</b> with mobile money or card.</li>
            <li><b>Get your QR codes</b> instantly. Show them at the gate.</li>
          </ol>
        </div>
        <div className="card buy-card">
          {types.length ? <BuyForm types={types} currency={CURRENCY} /> : <p className="muted">Tickets aren&apos;t on sale yet. Check back soon.</p>}
        </div>
      </section>

      <footer className="site-foot">
        <div className="foot-inner">
          <div className="foot-brand">
            <div className="brand"><span className="brand-logo"><Icon name="ticket" /></span>{EVENT.name}</div>
            <p>{EVENT.tagline}</p>
            <a href="#tickets" className="btn gold">Buy tickets</a>
          </div>
          <ul className="foot-info">
            <li><Icon name="calendar" size={18} /><span>{EVENT.date}<br />{EVENT.time}</span></li>
            <li><Icon name="mapPin" size={18} /><a href={MAP_LINK} target="_blank" rel="noopener">{EVENT.venue}</a></li>
            <li><Icon name="phone" size={18} /><span>{EVENT.contact.map((c) => <a key={c} href={`tel:${c}`}>{c}</a>)}</span></li>
          </ul>
        </div>
        <div className="foot-bottom">
          <span>Hosted by {EVENT.host}</span>
          <Link href="/login" className="staff-link">Staff login</Link>
        </div>
      </footer>
    </div>
  );
}
