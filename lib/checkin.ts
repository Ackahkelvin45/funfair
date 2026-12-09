import { db } from './db';
import { normalizeCode } from './normalize';

import type { Direction, ScanResult } from './scan-result';
export type { Direction, ScanResult } from './scan-result';

/**
 * The single place a ticket is checked in or out. `at` is when the scan happened (offline scans
 * upload later); `scanId` comes from the scanner so a retried upload returns the first answer.
 * Entry is allowed whenever the ticket isn't inside, so people can leave and come back.
 */
export async function checkIn(rawCode: string, userId: string, at = new Date(), scanId?: string, direction: Direction = 'IN'): Promise<ScanResult> {
  const code = normalizeCode(rawCode);

  if (scanId) {
    const prior = await db.scan.findUnique({ where: { id: scanId }, include: { ticket: true } });
    if (prior) {
      return {
        result: prior.result as ScanResult['result'], direction: prior.direction as Direction, code,
        name: prior.ticket?.name, usedAt: prior.ticket?.usedAt?.toISOString(), inside: prior.ticket?.inside,
      };
    }
  }

  const ticket = code ? await db.ticket.findUnique({ where: { id: code } }) : null;
  let out: ScanResult;
  if (!ticket) {
    out = { result: 'INVALID', direction, code };
  } else {
    // Atomic flips: only one scan can move a ticket in (or out), even with several scanners at once
    const { count } = await db.ticket.updateMany({ where: { id: code, inside: direction === 'OUT' }, data: { inside: direction === 'IN' } });
    if (count === 1 && direction === 'IN') await db.ticket.updateMany({ where: { id: code, usedAt: null }, data: { usedAt: at } });
    const now = (await db.ticket.findUnique({ where: { id: code } }))!;
    const result = direction === 'IN' ? (count ? 'VALID' : 'USED') : count ? 'EXITED' : 'NOT_INSIDE';
    out = { result, direction, code, name: ticket.name, usedAt: now.usedAt?.toISOString(), inside: now.inside };
  }

  await db.scan.create({
    data: { ...(scanId && { id: scanId }), code: code.slice(0, 64), direction, result: out.result, ticketId: ticket?.id, userId, scannedAt: at },
  });
  return out;
}
