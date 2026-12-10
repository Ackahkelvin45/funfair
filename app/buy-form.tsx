'use client';

import { useActionState, useState } from 'react';
import { startCheckout } from './actions';
import { Icon } from './icons';

type TicketType = { id: string; name: string; priceMinor: number; left: number };

export function BuyForm({ types, currency }: { types: TicketType[]; currency: string }) {
  const [state, action, pending] = useActionState(startCheckout, undefined);
  const [typeId, setTypeId] = useState(types.find((t) => t.left > 0)?.id ?? '');
  const [qty, setQty] = useState(1);
  const fmt = new Intl.NumberFormat(undefined, { style: 'currency', currency });
  const type = types.find((t) => t.id === typeId);
  const max = Math.min(10, type?.left ?? 1);
  const total = (type?.priceMinor ?? 0) * Math.min(qty, max);

  return (
    <form action={action} className="buy">
      <div className="buy-types">
        {types.map((t) => (
          <label key={t.id} className={`buy-type${t.id === typeId ? ' picked' : ''}${t.left ? '' : ' sold-out'}`}>
            <input type="radio" name="batchId" value={t.id} checked={t.id === typeId} disabled={!t.left}
              onChange={() => { setTypeId(t.id); setQty(1); }} />
            <b>{t.name}</b>
            <span className="buy-price">{t.priceMinor ? fmt.format(t.priceMinor / 100) : 'Free'}</span>
            <small>{t.left ? (t.left <= 20 ? `Only ${t.left} left` : 'Available') : 'Sold out'}</small>
          </label>
        ))}
      </div>

      <div className="buy-qty">
        <span>Tickets</span>
        <button type="button" className="qty-btn" aria-label="Fewer" onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={qty <= 1}>−</button>
        <input name="quantity" type="number" inputMode="numeric" min={1} max={max} value={Math.min(qty, max)}
          onChange={(e) => setQty(Math.max(1, Math.min(max, Number(e.target.value) || 1)))} aria-label="Number of tickets" />
        <button type="button" className="qty-btn" aria-label="More" onClick={() => setQty((q) => Math.min(max, q + 1))} disabled={qty >= max}>+</button>
      </div>

      <label>Full name<input name="name" required autoComplete="name" placeholder="Ama Mensah" /></label>
      <label>Email<input name="email" type="email" required autoComplete="email" placeholder="you@example.com" /></label>
      <label>Phone<input name="phone" type="tel" required autoComplete="tel" placeholder="024 000 0000" /></label>

      <button className="buy-pay" disabled={pending || !type}>
        {pending ? 'Please wait…' : <><Icon name="lock" size={18} />{total ? `Pay ${fmt.format(total / 100)}` : 'Get tickets'}</>}
      </button>
      {state?.error && <p className="error">{state.error}</p>}
      <p className="buy-note"><Icon name="shield" size={16} />Pay with mobile money or card, secured by Paystack. Your QR tickets appear right after payment.</p>
    </form>
  );
}
