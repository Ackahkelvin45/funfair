import { getUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { money } from '@/lib/format';

// GET → the batch's ticket codes, for building the ZIP in the admin's browser.
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  if (user?.role !== 'ADMIN') return Response.json({ error: 'Forbidden' }, { status: 403 });

  const { id } = await params;
  const batch = await db.batch.findUnique({
    where: { id },
    include: { tickets: { select: { id: true, number: true, name: true }, orderBy: { number: 'asc' } } },
  });
  if (!batch) return Response.json({ error: 'Not found' }, { status: 404 });
  return Response.json({ name: batch.name, price: money(batch.priceMinor), tickets: batch.tickets });
}
