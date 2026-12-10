import { headers } from 'next/headers';
import { db } from './db';

const since = (minutes: number) => new Date(Date.now() - minutes * 60_000);

/** The caller's IP. On Vercel the first x-forwarded-for entry is the real client. */
export const clientIp = async () => (await headers()).get('x-forwarded-for')?.split(',')[0].trim() || 'unknown';

/** True if any key already has `max` attempts in the last `minutes`. */
export async function limited(keys: string[], max: number, minutes: number) {
  const counts = await Promise.all(keys.map((key) => db.attempt.count({ where: { key, createdAt: { gte: since(minutes) } } })));
  return counts.some((n) => n >= max);
}

/** Counts one attempt against each key. */
// ponytail: count-then-record isn't atomic, a burst of parallel requests can overshoot by a few; fine for abuse limits
export async function record(keys: string[]) {
  await db.attempt.createMany({ data: keys.map((key) => ({ key })) });
  await db.attempt.deleteMany({ where: { createdAt: { lt: since(24 * 60) } } });
}
