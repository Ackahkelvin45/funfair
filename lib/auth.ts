import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { db } from './db';

export type Role = 'ADMIN' | 'SCANNER';
const COOKIE = 'session';
const MAX_AGE = 60 * 60 * 24 * 7; // 7 days

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}

export function verifyPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(Buffer.from(hash, 'hex'), scryptSync(password, salt, 64));
}

function sign(data: string) {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error('AUTH_SECRET is not set. Add it to the environment variables (openssl rand -hex 32) and redeploy.');
  return createHmac('sha256', secret).update(data).digest('hex');
}

export async function startSession(userId: string) {
  const data = `${userId}.${Date.now() + MAX_AGE * 1000}`;
  (await cookies()).set(COOKIE, `${data}.${sign(data)}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: MAX_AGE,
    path: '/',
  });
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
}

export async function getUser() {
  const value = (await cookies()).get(COOKIE)?.value;
  if (!value) return null;
  const [userId, exp, sig] = value.split('.');
  const expected = sign(`${userId}.${exp}`);
  if (!sig || sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  if (Number(exp) < Date.now()) return null;
  // Lookup each request so deleted users are logged out immediately
  return db.user.findUnique({ where: { id: userId }, select: { id: true, username: true, role: true } });
}

/** Use in every page and server action. Redirects if not logged in or wrong role. */
export async function requireUser(role?: Role) {
  const user = await getUser();
  if (!user) redirect('/login');
  if (role && user.role !== role) redirect('/scan');
  return user;
}
