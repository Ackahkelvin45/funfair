import { getUser } from '@/lib/auth';
import { checkIn, type ScanResult } from '@/lib/checkin';

type Upload = { scanId: string; code: string; scannedAt: string; direction?: 'IN' | 'OUT' };

// POST [{ scanId, code, scannedAt, direction }] → one result per scan, in order. Used for live and queued offline scans.
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return Response.json({ error: 'Not logged in' }, { status: 401 });

  const scans = (await req.json().catch(() => null)) as Upload[] | null;
  if (!Array.isArray(scans) || scans.length > 1000) return Response.json({ error: 'Bad request' }, { status: 400 });

  const now = Date.now();
  const results: ScanResult[] = [];
  for (const s of scans) {
    if (typeof s?.code !== 'string' || typeof s.scanId !== 'string' || !/^[\w-]{8,64}$/.test(s.scanId) || (s.direction && s.direction !== 'IN' && s.direction !== 'OUT')) {
      return Response.json({ error: 'Bad scan' }, { status: 400 });
    }
    const t = Date.parse(s.scannedAt);
    // Trust the device clock only within reason (no future dates, nothing older than a week)
    const at = new Date(Number.isFinite(t) && t <= now && t > now - 7 * 864e5 ? t : now);
    results.push(await checkIn(s.code, user.id, at, s.scanId, s.direction ?? 'IN')); // sequential so order = scan order
  }
  return Response.json({ results });
}
