/**
 * Generates webOS icons (80x80 icon.png, 130x130 largeIcon.png) without
 * any image dependencies. Pure PNG encoder + supersampled vector drawing.
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'public');
mkdirSync(outDir, { recursive: true });

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const name = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])), 0);
  return Buffer.concat([len, name, data, crc]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const mix = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.max(0, Math.min(1, v));

function insidePolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function drawIcon(size, ss = 4) {
  const w = size * ss;
  const h = size * ss;
  const buffer = Buffer.alloc(w * h * 4);

  const radius = 0.22 * w;
  const planeMain = [
    [0.17, 0.52],
    [0.835, 0.22],
    [0.455, 0.605],
  ];
  const planeBody = [
    [0.455, 0.605],
    [0.835, 0.22],
    [0.545, 0.835],
  ];
  const planeTail = [
    [0.455, 0.605],
    [0.41, 0.80],
    [0.525, 0.695],
  ];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const nx = (x + 0.5) / w;
      const ny = (y + 0.5) / h;

      // rounded square mask
      const dx = Math.max(Math.abs(x + 0.5 - w / 2) - (w / 2 - radius), 0);
      const dy = Math.max(Math.abs(y + 0.5 - h / 2) - (h / 2 - radius), 0);
      const corner = dx * dx + dy * dy;
      let alpha = 1;
      if (corner > radius * radius) {
        alpha = 0;
      } else if (corner > (radius - 2.2 * ss) * (radius - 2.2 * ss)) {
        alpha = clamp01((radius - Math.sqrt(corner)) / (2.2 * ss));
      }
      if (alpha <= 0) continue;

      // diagonal gradient + soft top-left highlight
      const t = clamp01((nx + ny) / 2);
      let r = mix(62, 18, t);
      let g = mix(196, 124, t);
      let b = mix(246, 196, t);
      const glow = clamp01(1 - Math.hypot(nx - 0.26, ny - 0.2) / 0.62);
      r = mix(r, 255, glow * 0.12);
      g = mix(g, 255, glow * 0.12);
      b = mix(b, 255, glow * 0.12);

      // white paper plane
      if (insidePolygon(nx, ny, planeMain)) {
        r = 255;
        g = 255;
        b = 255;
      } else if (insidePolygon(nx, ny, planeBody)) {
        r = 226;
        g = 246;
        b = 255;
      } else if (insidePolygon(nx, ny, planeTail)) {
        r = 255;
        g = 255;
        b = 255;
      }

      const o = (y * w + x) * 4;
      buffer[o] = Math.round(r);
      buffer[o + 1] = Math.round(g);
      buffer[o + 2] = Math.round(b);
      buffer[o + 3] = Math.round(alpha * 255);
    }
  }

  // box-filter downscale
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const o = ((y * ss + sy) * w + (x * ss + sx)) * 4;
          const pa = buffer[o + 3] / 255;
          r += buffer[o] * pa;
          g += buffer[o + 1] * pa;
          b += buffer[o + 2] * pa;
          a += pa;
        }
      }
      const o = (y * size + x) * 4;
      if (a > 0) {
        out[o] = Math.round(r / a);
        out[o + 1] = Math.round(g / a);
        out[o + 2] = Math.round(b / a);
      }
      out[o + 3] = Math.round((a / (ss * ss)) * 255);
    }
  }
  return out;
}

for (const [name, size] of [
  ['icon.png', 80],
  ['largeIcon.png', 130],
]) {
  const png = encodePng(size, size, drawIcon(size));
  writeFileSync(resolve(outDir, name), png);
  console.log(`[icons] ${name} (${size}x${size})`);
}
