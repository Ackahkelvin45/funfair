/** Typed or scanned codes: ignore case, spaces and dashes. Shared by server and the offline scanner. */
export const normalizeCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 64);
