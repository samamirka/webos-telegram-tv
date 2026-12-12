import { createHash, pbkdf2Sync, randomBytes } from '../src/shims/crypto.ts';
import { createHash as nodeHash, pbkdf2Sync as nodePbkdf2 } from 'node:crypto';

const inputs = ['', 'abc', 'Привет, webOS!', 'x'.repeat(1000)];
let failed = 0;

for (const input of inputs) {
  for (const alg of ['sha1', 'sha256', 'sha512']) {
    const a = createHash(alg).update(input).digest('hex');
    const b = nodeHash(alg).update(input, 'utf8').digest('hex');
    if (a !== b) {
      failed++;
      console.error('HASH MISMATCH', alg, JSON.stringify(input.slice(0, 20)), a, b);
    }
  }
}

// incremental updates
const inc = createHash('sha256');
inc.update('Привет, ');
inc.update('webOS!');
if (inc.digest('hex') !== nodeHash('sha256').update('Привет, webOS!', 'utf8').digest('hex')) {
  failed++;
  console.error('INCREMENTAL MISMATCH');
}

for (const iterations of [1, 1000, 100000]) {
  const a = pbkdf2Sync('password', 'salt', iterations, 64, 'sha512').toString('hex');
  const b = nodePbkdf2('password', 'salt', iterations, 64, 'sha512').toString('hex');
  if (a !== b) {
    failed++;
    console.error('PBKDF2 MISMATCH', iterations);
  }
}

const rand = randomBytes(32);
if (rand.length !== 32 || rand.every((b) => b === 0)) {
  failed++;
  console.error('RANDOM BYTES MISMATCH');
}

console.log(failed ? `FAILED: ${failed}` : 'crypto shim OK');
process.exit(failed ? 1 : 0);
