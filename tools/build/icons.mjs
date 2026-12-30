// Draws the app icons: `node tools/build/icons.mjs`. The files are committed.
// Only IHDR, IDAT and IEND chunks, so the privacy check's image rule passes.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const GREEN = [0x2f, 0x5d, 0x46];
const LIGHT = [0xf4, 0xf1, 0xe8];

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

function png(size, colour) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB
  const rows = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      rows.set(colour((x + 0.5) / size, (y + 0.5) / size), y * (size * 3 + 1) + 1 + x * 3);
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** A cave mouth, inside the middle 60 percent, so that a mask never cuts it. */
function cave(x, y) {
  const dx = x - 0.5;
  const arch = (radius) =>
    y <= 0.72 && (y >= 0.52 ? Math.abs(dx) <= radius : Math.hypot(dx, y - 0.52) <= radius);
  return arch(0.26) && !arch(0.13) ? LIGHT : GREEN;
}

const folder = fileURLToPath(new URL('../../public/icons/', import.meta.url));
mkdirSync(folder, { recursive: true });
for (const [name, size] of [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['maskable-512.png', 512],
  ['apple-touch-icon.png', 180],
]) {
  writeFileSync(folder + name, png(size, cave));
}
