/**
 * Minimal Node-compatible crypto shim backed by @noble/hashes.
 * GramJS only needs randomBytes(), createHash(sha1|sha256|sha512) and
 * pbkdf2Sync(..., 'sha512') for the 2FA SRP flow.
 */
import { Buffer } from 'buffer';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { sha1 } from '@noble/hashes/legacy.js';
import { pbkdf2 } from '@noble/hashes/pbkdf2.js';

type HashName = 'sha1' | 'sha256' | 'sha512';

const hashers: Record<HashName, (data: Uint8Array) => Uint8Array> = {
  sha1: (data) => sha1(data),
  sha256: (data) => sha256(data),
  sha512: (data) => sha512(data),
};

// Noble's PBKDF2 requires the wrapped hash function itself (not our byte wrapper).
const rawHashes = { sha1, sha256, sha512 };

const toBytes = (value: string | Uint8Array | ArrayBuffer): Uint8Array => {
  if (typeof value === 'string') return new TextEncoder().encode(value);
  if (value instanceof Uint8Array) return value;
  return new Uint8Array(value);
};

class Hash {
  private chunks: Uint8Array[] = [];
  private finished = false;

  constructor(private readonly algo: HashName) {}

  update(data: string | Uint8Array | ArrayBuffer): this {
    if (this.finished) throw new Error('Hash already finalized');
    this.chunks.push(toBytes(data));
    return this;
  }

  digest(encoding?: 'hex' | 'base64' | 'latin1' | 'binary'): Buffer | string {
    if (this.finished) throw new Error('Hash already finalized');
    this.finished = true;
    const total = this.chunks.reduce((n, c) => n + c.length, 0);
    const joined = new Uint8Array(total);
    let offset = 0;
    for (const chunk of this.chunks) {
      joined.set(chunk, offset);
      offset += chunk.length;
    }
    const result = Buffer.from(hashers[this.algo](joined));
    return encoding ? result.toString(encoding) : result;
  }
}

export function createHash(algo: string): Hash {
  const key = algo.toLowerCase().replace('-', '') as HashName;
  if (!hashers[key]) throw new Error(`Unsupported hash algorithm: ${algo}`);
  return new Hash(key);
}

export function randomBytes(size: number): Buffer {
  const bytes = new Uint8Array(size);
  const webCrypto = (globalThis as { crypto?: Crypto }).crypto;
  if (webCrypto?.getRandomValues) {
    webCrypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < size; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Buffer.from(bytes);
}

export function pbkdf2Sync(
  password: string | Uint8Array,
  salt: string | Uint8Array,
  iterations: number,
  keylen: number,
  digest: string,
): Buffer {
  const key = digest.toLowerCase().replace('-', '') as HashName;
  const hashFn = rawHashes[key];
  if (!hashFn) throw new Error(`Unsupported PBKDF2 digest: ${digest}`);
  const out = pbkdf2(hashFn, toBytes(password), toBytes(salt), {
    c: iterations,
    dkLen: keylen,
  });
  return Buffer.from(out);
}

export default {
  createHash,
  randomBytes,
  pbkdf2Sync,
};
