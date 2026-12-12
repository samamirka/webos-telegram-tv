/**
 * Runs before every other module: GramJS uses the Node `Buffer` global.
 * Imported first in src/main.ts so it is evaluated before the Telegram code.
 */
import { Buffer } from 'buffer';

interface GlobalShim {
  Buffer?: typeof Buffer;
  global?: typeof globalThis;
  process?: { env: Record<string, string | undefined>; browser?: boolean };
}

const g = globalThis as unknown as GlobalShim;

if (typeof g.Buffer === 'undefined') {
  g.Buffer = Buffer;
}
if (typeof g.global === 'undefined') {
  g.global = globalThis;
}
if (typeof g.process === 'undefined') {
  g.process = { env: {}, browser: true };
}
