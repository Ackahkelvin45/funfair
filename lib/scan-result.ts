// Shared by the server (lib/checkin.ts) and the offline scanner in the browser: no server imports here.
export type Direction = 'IN' | 'OUT';
export type ScanResult = {
  result: 'VALID' | 'USED' | 'INVALID' | 'EXITED' | 'NOT_INSIDE';
  direction: Direction;
  code: string;
  name?: string;
  usedAt?: string; // first entry
  inside?: boolean; // where the ticket is after this scan
};

/** Results that let the scan through (green / blue); everything else is a refusal. */
export const isOk = (r: ScanResult['result']) => r === 'VALID' || r === 'EXITED';

/** Short badge text for a scan result (CSS classes use the raw result). */
export const RESULT_LABEL: Record<ScanResult['result'], string> = {
  VALID: 'In', USED: 'Already in', INVALID: 'Invalid', EXITED: 'Out', NOT_INSIDE: 'Not inside',
};
