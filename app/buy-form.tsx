'use client';

import { startTransition, useActionState, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Script from 'next/script';
import { startCheckout } from './actions';
import { Icon } from './icons';

declare global {
  interface Window {
    PaystackPop: new () => {
      resumeTransaction(code: string, cb: { onSuccess: () => void; onCancel: () => void; onError: () => void }): void;
    };
  }
}

type TicketType = { id: string; name: string; priceMinor: number; left: number };

export function BuyForm({ types, currency }: { types: TicketType[]; currency: string }) {
  const [state, action, pending] = useActionState(startCheckout, undefined);
  const [cancelled, setCancelled] = useState(false);
  const router = useRouter();

  // Server reserved the tickets and started the transaction: open Paystack's popup on this page.
  useEffect(() => {
    if (!state?.accessCode) return;
    const ref = state.reference;
    setCancelled(false);
    new window.PaystackPop().resumeTransaction(state.accessCode, {
      onSuccess: () => router.push(`/order/${ref}`),
      onCancel: () => setCancelled(true),
      onError: () => setCancelled(true),
    });
  }, [state, router]);
  const [typeId, setTypeId] = useState(types.find((t) => t.left > 0)?.id ?? '');
  const [qty, setQty] = useState(1);
  const fmt = new Intl.NumberFormat(undefined, { style: 'currency', currency });
  const type = types.find((t) => t.id === typeId);
  const max = Math.min(10, type?.left ?? 1);
  const total = (type?.priceMinor ?? 0) * Math.min(qty, max);

  // onSubmit instead of action= so React doesn't clear the fields; a cancelled popup keeps them.
  return (
    <form className="buy" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); startTransition(() => action(fd)); }}>
      <Script src="https://js.paystack.co/v2/inline.js" strategy="afterInteractive" />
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
      {cancelled && (
        <p className="error">
          Payment was not completed. Approved it on your phone? <a href={`/order/${state?.reference}`}>Check your order</a> before paying again.
        </p>
      )}
      <p className="buy-note"><Icon name="shield" size={16} />Pay with mobile money or card, secured by Paystack. Your QR tickets appear right after payment.</p>
    </form>
  );
}
