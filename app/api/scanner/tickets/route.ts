import { getUser } from '@/lib/auth';
import { db } from '@/lib/db';

// GET ?since=ISO → tickets changed since then (all of them without `since`), for offline checking.
export async function GET(req: Request) {
  if (!(await getUser())) return Response.json({ error: 'Not logged in' }, { status: 401 });
  const since = new URL(req.url).searchParams.get('since');
  const now = new Date();
  const tickets = await db.ticket.findMany({
    where: since ? { updatedAt: { gt: new Date(since) } } : {},
    select: { id: true, name: true, usedAt: true, inside: true },
  });
  return Response.json({ now: now.toISOString(), full: !since, tickets });
}
