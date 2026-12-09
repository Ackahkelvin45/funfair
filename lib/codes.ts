import { randomInt } from 'node:crypto';

// No 0/O/1/I/L so codes are easy to read and type at the gate
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** 10 random chars ≈ 49 bits: unguessable for an event, short enough to type. */
export const newCode = () => Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
