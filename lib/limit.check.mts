import 'dotenv/config';
import assert from 'node:assert';
import { db } from './db.ts';
import { limited, record } from './limit.ts';

const key = `test:${Date.now()}`;
for (let i = 0; i < 3; i++) { assert.equal(await limited([key], 3, 15), false); await record([key]); }
assert.equal(await limited([key], 3, 15), true, 'blocks at max');
assert.equal(await limited([`${key}-other`], 3, 15), false, 'other keys unaffected');
await db.attempt.deleteMany({ where: { key } });
console.log('limit ok');
process.exit(0);
