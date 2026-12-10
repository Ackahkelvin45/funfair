import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import QRCode from 'qrcode';
import { EVENT } from './event';

// The printed ticket design ("New Tickets" PDF), drawn as a PNG for emails. Fonts ship in asserts/fonts.
const font = (f: string) => readFileSync(join(process.cwd(), 'asserts/fonts', f));
const FONTS = [
  { name: 'Archivo', data: font('Archivo-Medium.ttf'), weight: 500 as const },
  { name: 'Archivo', data: font('Archivo-Bold.ttf'), weight: 700 as const },
  { name: 'Archivo', data: font('Archivo-ExtraBold.ttf'), weight: 800 as const },
];
const NAVY = '#173a7a', BLUE = '#1a73d1', RED = '#ef4136', GREEN = '#169443', YELLOW = '#fdd63a';
export const TICKET_W = 1200, TICKET_H = 460;

const dot = (color: string, style: object) => (
  <div style={{ position: 'absolute', width: 18, height: 18, borderRadius: 9, background: color, ...style }} />
);

/** One ticket as a PNG. `number` is its position in the batch (FF-2026-0001); the QR holds the code the scanner checks. */
export async function ticketPng(code: string, number: number, priceMinor: number) {
  const qr = await QRCode.toDataURL(code, { width: 400, margin: 1 });
  const price = priceMinor ? `GH₵${(priceMinor / 100).toLocaleString('en', { maximumFractionDigits: 2 })}` : 'FREE';
  const img = new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', fontFamily: 'Archivo', background: '#fff', padding: 10 }}>
        {/* Main part */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', position: 'relative', background: '#fdfaf0', borderTop: `4px solid ${NAVY}`, borderBottom: `4px solid ${NAVY}`, borderLeft: `4px solid ${NAVY}`, borderRadius: '30px 0 0 30px', padding: '38px 40px 30px 46px' }}>
          {dot(GREEN, { left: 400, top: 40 })}
          {dot(RED, { right: 40, top: 40 })}
          {dot(YELLOW, { left: 66, bottom: 10 })}
          {dot(BLUE, { right: 40, bottom: 10 })}
          <div style={{ color: NAVY, fontSize: 25, fontWeight: 700 }}>SMALL TICKET · BIG FUN</div>
          <div style={{ display: 'flex', gap: 20, fontSize: 72, fontWeight: 800, marginTop: 6 }}>
            <span style={{ color: BLUE }}>KYEBI</span>
            <span style={{ color: RED }}>KIDS</span>
            <span style={{ color: GREEN }}>FUNFAIR</span>
          </div>
          <div style={{ color: NAVY, fontSize: 38, fontWeight: 700, marginTop: 4 }}>ENTRY TICKET</div>
          <div style={{ color: NAVY, fontSize: 24, fontWeight: 500, marginTop: 14 }}>{`${EVENT.date} · ${EVENT.time} · ${EVENT.venue}`}</div>
          <div style={{ display: 'flex', alignItems: 'center', marginTop: 'auto' }}>
            <div style={{ color: NAVY, fontSize: 28, fontWeight: 500, width: 290 }}>Play  •  Ride  •  Enjoy</div>
            {/* Ferris wheel */}
            <svg width="70" height="70" viewBox="0 0 70 70" style={{ marginLeft: 20 }}>
              <circle cx="35" cy="35" r="31" fill="none" stroke={BLUE} strokeWidth="5" />
              <path d="M35 4v62M4 35h62M13 13l44 44M57 13 13 57" stroke={BLUE} strokeWidth="4" />
            </svg>
            {/* Tent */}
            <svg width="76" height="64" viewBox="0 0 76 64" style={{ marginLeft: 150 }}>
              <path d="M38 0 0 64h38z" fill={RED} />
              <path d="M38 0l38 64H38z" fill={YELLOW} />
            </svg>
            <div style={{ marginLeft: 'auto', background: GREEN, color: '#fff', fontSize: 44, fontWeight: 800, padding: '10px 26px', borderRadius: 22 }}>{price}</div>
          </div>
        </div>
        {/* Stub */}
        <div style={{ width: 300, display: 'flex', flexDirection: 'column', alignItems: 'center', background: YELLOW, borderLeft: `5px dashed ${NAVY}`, padding: '26px 0 22px', color: NAVY }}>
          <div style={{ fontSize: 24, fontWeight: 700 }}>TICKET ID</div>
          <div style={{ fontSize: 32, fontWeight: 800 }}>{`FF-2026-${String(number).padStart(4, '0')}`}</div>
          <div style={{ display: 'flex', background: '#fff', padding: 10, marginTop: 14 }}>
            <img src={qr} width={190} height={190} alt="" />
          </div>
          <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: 3, marginTop: 8 }}>{code}</div>
          <div style={{ fontSize: 21, fontWeight: 800, marginTop: 'auto' }}>ONE ENTRY ONLY</div>
        </div>
      </div>
    ),
    { width: TICKET_W, height: TICKET_H, fonts: FONTS },
  );
  return Buffer.from(await img.arrayBuffer());
}

/** All of an order's tickets as one A4 PDF, three designed tickets per page. */
export async function ticketsPdf(tickets: { id: string; number: number }[], priceMinor: number) {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setTitle(`${EVENT.name} tickets`);
  const W = 595, H = 842, M = 40, PER_PAGE = 3;
  const w = W - 2 * M, h = (w * TICKET_H) / TICKET_W, gap = (H - 2 * M - PER_PAGE * h) / (PER_PAGE - 1);
  let page;
  for (const [i, t] of tickets.entries()) {
    if (i % PER_PAGE === 0) page = doc.addPage([W, H]);
    const png = await doc.embedPng(await ticketPng(t.id, t.number, priceMinor));
    page!.drawImage(png, { x: M, y: H - M - h - (i % PER_PAGE) * (h + gap), width: w, height: h });
  }
  return Buffer.from(await doc.save());
}
