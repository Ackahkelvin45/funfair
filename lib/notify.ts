import { db } from './db';
import { EVENT } from './event';
import { money } from './format';
import { ticketsPdf } from './ticket-image';

// Public address of the site, for links in messages. Vercel fills in VERCEL_PROJECT_PRODUCTION_URL.
export const siteUrl = () =>
  process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:3000');

/** mNotify wants local numbers: +233241234567 / 233241234567 → 0241234567 */
export const localPhone = (p: string) => p.replace(/^\+?233/, '0');

/** Sends the buyer their ticket link by SMS (mNotify) and email (Resend). Never throws: the tickets page works either way. */
export async function sendTickets(orderId: string) {
  const order = await db.order.findUnique({ where: { id: orderId }, include: { batch: true, tickets: { orderBy: { number: 'asc' } } } });
  if (!order || order.status !== 'PAID') return;
  const link = `${siteUrl()}/order/${order.reference}`;
  const n = order.tickets.length;

  const qrs = [{ filename: 'kids-fun-party-tickets.pdf', content: (await ticketsPdf(order.tickets, order.batch.priceMinor)).toString('base64') }];
  const results = await Promise.allSettled([
    sendSms(order.phone, `${EVENT.name}: payment received. Ticket code${n === 1 ? '' : 's'}: ${order.tickets.map((t) => t.id).join(', ')}. QR tickets: ${link} Keep this private: anyone with the link or codes can enter. ${EVENT.date}, ${EVENT.venue}.`),
    sendEmail(order.email, `Your ${EVENT.name} tickets`, emailHtml(order.name, n, order.batch.name, money(order.amountMinor), link), qrs),
  ]);
  for (const r of results) if (r.status === 'rejected') console.error('sendTickets', order.reference, r.reason);
  // For the admin "Resend" button: true = sent, string = why not
  const [sms, email] = results.map((r): true | string => (r.status === 'fulfilled' ? true : String((r.reason as Error)?.message ?? r.reason)));
  return { sms, email };
}

async function sendSms(phone: string, message: string) {
  const key = process.env.MNOTIFY_API_KEY, sender = process.env.MNOTIFY_SENDER;
  if (!key || !sender) throw new Error('SMS skipped: MNOTIFY_API_KEY or MNOTIFY_SENDER not set');
  const res = await fetch(`https://api.mnotify.com/api/sms/quick?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipient: [localPhone(phone)], sender, message, is_schedule: false, schedule_date: '' }),
  });
  const json = await res.json().catch(() => null);
  // Only status fields: the full response echoes the buyer's phone number into the logs.
  if (json?.status !== 'success') throw new Error(`mNotify: ${res.status} ${json?.code ?? ''} ${json?.message ?? ''}`);
}

async function sendEmail(to: string, subject: string, html: string, attachments: { filename: string; content: string }[]) {
  const key = process.env.RESEND_API_KEY, from = process.env.EMAIL_FROM;
  if (!key || !from) throw new Error('Email skipped: RESEND_API_KEY or EMAIL_FROM not set');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject, html, attachments }),
  });
  if (!res.ok) throw new Error(`Resend: ${res.status} ${await res.text()}`);
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function emailHtml(name: string, n: number, type: string, paid: string, link: string) {
  return `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#121826">
  <div style="background:#13206b;color:#fff;padding:24px;border-radius:14px 14px 0 0"><h1 style="margin:0;font-size:22px">${esc(EVENT.name)}</h1></div>
  <div style="border:1px solid #e8ebf2;border-top:0;padding:24px;border-radius:0 0 14px 14px">
    <p>Hi ${esc(name.split(' ')[0])}, you're going!</p>
    <p><b>${n} × ${esc(type)}</b> · ${esc(paid)} paid<br>${esc(EVENT.date)}, ${esc(EVENT.time)}<br>${esc(EVENT.venue)}</p>
    <p><a href="${link}" style="display:inline-block;background:#d9ad48;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:bold">View your tickets</a></p>
    <p style="color:#6b7280;font-size:14px">Your ticket${n === 1 ? ' is' : 's are'} also attached as a PDF. Show ${n === 1 ? 'it' : 'them'} at the gate; each code lets one person in.</p>
  </div></div>`;
}
