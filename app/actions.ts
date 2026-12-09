'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { newCode } from '@/lib/codes';
import { endSession, hashPassword, requireUser, startSession, verifyPassword } from '@/lib/auth';

type FormState = { error?: string; ok?: string } | undefined;
const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const username = str(form, 'username');
  const password = str(form, 'password');
  if (!username || !password) return { error: 'Enter username and password' };

  // First ever login creates the admin account
  if ((await db.user.count()) === 0) {
    if (password.length < 8) return { error: 'Password must be at least 8 characters' };
    const admin = await db.user.create({ data: { username, passwordHash: hashPassword(password), role: 'ADMIN' } });
    await startSession(admin.id);
    redirect('/');
  }

  const user = await db.user.findUnique({ where: { username } });
  if (!user || !verifyPassword(password, user.passwordHash)) return { error: 'Wrong username or password' };
  await startSession(user.id);
  redirect(user.role === 'ADMIN' ? '/' : '/scan');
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
