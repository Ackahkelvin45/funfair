'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { randomBytes } from 'node:crypto';
import { db } from '@/lib/db';
import { newCode } from '@/lib/codes';
import { sendTickets, siteUrl } from '@/lib/notify';
import { confirmOrder, CURRENCY, markPaid, paystack, releaseStale, reserve } from '@/lib/orders';
import { clientIp, limited, record } from '@/lib/limit';
import { endSession, hashPassword, requireUser, startSession, verifyPassword } from '@/lib/auth';

type FormState = { error?: string; ok?: string } | undefined;
const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const username = str(form, 'username');
  const password = str(form, 'password');
  if (!username || !password) return { error: 'Enter username and password' };
  // Only failed logins count: 10 per 15 min per IP and per username
  const keys = [`login-ip:${await clientIp()}`, `login-user:${username.toLowerCase()}`];
  if (await limited(keys, 10, 15)) return { error: 'Too many failed attempts. Wait 15 minutes and try again.' };

  // First ever login creates the admin account
  if ((await db.user.count()) === 0) {
    if (password.length < 8) return { error: 'Password must be at least 8 characters' };
    const admin = await db.user.create({ data: { username, passwordHash: hashPassword(password), role: 'ADMIN' } });
    await startSession(admin.id);
    redirect('/dashboard');
  }

  const user = await db.user.findUnique({ where: { username } });
  if (!user || !verifyPassword(password, user.passwordHash)) {
    await record(keys);
    return { error: 'Wrong username or password' };
  }
  await startSession(user.id);
  redirect(user.role === 'ADMIN' ? '/dashboard' : '/scan');
}

export async function logout() {
  await endSession();
  redirect('/login');
}

export async function createBatch(_: FormState, form: FormData): Promise<FormState> {
  await requireUser('ADMIN');
  const name = str(form, 'name');
  const quantity = Number(form.get('quantity'));
  const price = Number(form.get('price'));
  if (!name) return { error: 'Batch name is required' };
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000) return { error: 'Quantity must be 1–10,000' };
  if (!Number.isFinite(price) || price < 0) return { error: 'Enter a valid price (0 for free)' };

  // All or nothing: a half-made batch is never left behind
  const batch = await db.$transaction(async (tx) => {
    const b = await tx.batch.create({ data: { name, quantity, priceMinor: Math.round(price * 100) } });
    for (let start = 1; start <= quantity; start += 1000) {
      const numbers = Array.from({ length: Math.min(1000, quantity - start + 1) }, (_, i) => start + i);
      await tx.ticket.createMany({ data: numbers.map((n) => ({ id: newCode(), number: n, name: `${name} #${n}`, batchId: b.id })) });
    }
    return b;
  }, { timeout: 60_000 });

  revalidatePath('/tickets');
  redirect(`/tickets/${batch.id}?created=1`);
}

export async function deleteBatch(form: FormData) {
  await requireUser('ADMIN');
  await db.batch.delete({ where: { id: str(form, 'id') } }); // tickets cascade
  revalidatePath('/tickets');
  redirect('/tickets');
}

export async function createUser(_: FormState, form: FormData): Promise<FormState> {
  await requireUser('ADMIN');
  const username = str(form, 'username');
  const password = str(form, 'password');
  const role = str(form, 'role');
  if (!username) return { error: 'Username is required' };
  if (password.length < 8) return { error: 'Password must be at least 8 characters' };
  if (role !== 'ADMIN' && role !== 'SCANNER') return { error: 'Invalid role' };
  if (await db.user.findUnique({ where: { username } })) return { error: 'Username already taken' };

  await db.user.create({ data: { username, passwordHash: hashPassword(password), role } });
  revalidatePath('/users');
  return { ok: `Created ${role.toLowerCase()} ${username}` };
}

export async function deleteUser(form: FormData) {
  const me = await requireUser('ADMIN');
  const id = str(form, 'id');
  if (id === me.id) return; // can't delete yourself
  await db.user.delete({ where: { id } });
  revalidatePath('/users');
}

export async function toggleSale(form: FormData) {
  await requireUser('ADMIN');
  const id = str(form, 'id');
  const batch = await db.batch.findUniqueOrThrow({ where: { id } });
  await db.batch.update({ where: { id }, data: { onSale: !batch.onSale } });
  revalidatePath('/tickets');
  revalidatePath('/');
}

/** Public: reserves tickets, then sends the buyer to Paystack to pay. */
type CheckoutState = { error?: string; accessCode?: string; reference?: string } | undefined;

export async function startCheckout(_: CheckoutState, form: FormData): Promise<CheckoutState> {
  const batchId = str(form, 'batchId');
  const quantity = Number(form.get('quantity'));
  const name = str(form, 'name');
  const email = str(form, 'email').toLowerCase();
  const phone = str(form, 'phone').replace(/[^\d+]/g, '');
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) return { error: 'Choose 1–10 tickets' };
  if (!name) return { error: 'Enter your name' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Enter a valid email' };
  if (!/^\+?\d{9,15}$/.test(phone)) return { error: 'Enter a valid phone number' };

  const batch = await db.batch.findFirst({ where: { id: batchId, onSale: true } });
  if (!batch) return { error: 'Choose a ticket type' };

  // Stops one buyer or bot holding all the stock with unpaid checkouts (holds last 30 min).
  // ponytail: IP limit is loose because mobile networks share IPs (CGNAT); tighten if a bot shows up
  const ip = `checkout-ip:${await clientIp()}`;
  const buyer = [`checkout-phone:${phone.replace(/^\+?233/, '0')}`, `checkout-email:${email}`];
  if ((await limited([ip], 20, 30)) || (await limited(buyer, 5, 30))) {
    return { error: 'Too many checkouts started. Please wait a few minutes and try again.' };
  }
  await record([ip, ...buyer]);

  await releaseStale();
  const reference = randomBytes(16).toString('hex'); // also the secret link to the tickets
  const amountMinor = batch.priceMinor * quantity;
  try {
    await db.$transaction(async (tx) => {
      const order = await tx.order.create({ data: { reference, name, email, phone, quantity, amountMinor, batchId } });
      if ((await reserve(tx, batchId, order.id, quantity)) < quantity) throw new Error('SOLD_OUT');
    });
  } catch (e) {
    if ((e as Error).message !== 'SOLD_OUT') throw e;
    const left = await db.ticket.count({ where: { batchId, orderId: null, usedAt: null } });
    return { error: left ? `Only ${left} ${batch.name} ticket${left === 1 ? '' : 's'} left` : `${batch.name} is sold out` };
  }

  if (amountMinor === 0) {
    const order = await db.order.findUniqueOrThrow({ where: { reference } });
    await markPaid(order.id);
    redirect(`/order/${reference}`);
  }

  let checkout: { authorization_url: string; access_code: string } | null = null;
  try {
    checkout = await paystack('/transaction/initialize', {
      email, amount: amountMinor, currency: CURRENCY, reference,
      callback_url: `${siteUrl()}/order/${reference}`,
      channels: ['mobile_money', 'card'], // first one is what the popup opens on
      metadata: { name, phone, quantity, ticket_type: batch.name },
    });
  } catch (e) {
    console.error(e);
  }
  if (!checkout) {
    // Expire, don't delete: if Paystack did start it (e.g. we timed out), a late payment still finds its order
    await db.order.update({ where: { reference }, data: { status: 'EXPIRED' } });
    await db.ticket.updateMany({ where: { order: { reference } }, data: { orderId: null } });
    return { error: "Payment couldn't start. Please try again." };
  }
  // The browser opens Paystack's popup with this; callback_url stays as a fallback.
  return { accessCode: checkout.access_code, reference };
}

/** Admin: ask Paystack about an order now, and mark it paid if the money arrived. */
export async function verifyPayment(_: FormState, form: FormData): Promise<FormState> {
  await requireUser('ADMIN');
  const reference = str(form, 'reference');
  const before = await db.order.findUnique({ where: { reference } });
  if (!before) return { error: 'Order not found.' };
  try {
    await confirmOrder(reference);
  } catch (e) {
    console.error(e);
    return { error: "Couldn't reach Paystack. Try again." };
  }
  const after = await db.order.findUniqueOrThrow({ where: { reference } });
  revalidatePath('/payments');
  if (after.status === 'REFUND') return { error: 'Paid, but the tickets sold out. Refund this buyer from the Paystack dashboard.' };
  if (after.status !== 'PAID') return { error: 'Paystack has no successful payment for this order.' };
  return { ok: before.status === 'PAID' ? 'Verified: this order is paid.' : 'Payment confirmed. Tickets assigned and sent.' };
}

/** Admin: send a paid order's tickets again by SMS and email. */
export async function resendTickets(_: FormState, form: FormData): Promise<FormState> {
  await requireUser('ADMIN');
  const order = await db.order.findUnique({ where: { reference: str(form, 'reference') } });
  if (order?.status !== 'PAID') return { error: 'Only paid orders have tickets to send.' };
  const r = await sendTickets(order.id);
  if (!r) return { error: 'Nothing sent.' };
  const line = (what: string, v: true | string) => (v === true ? `${what} sent` : `${what} failed (${v})`);
  const msg = `${line('Email', r.email)}. ${line('SMS', r.sms)}.`;
  return r.email === true || r.sms === true ? { ok: msg } : { error: msg };
}
