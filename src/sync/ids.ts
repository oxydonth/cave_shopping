// Ids of private rows. A derived id is a UUID version 5 of the table and the
// columns that name the row, so two phones creating the same thing offline make
// one row. The household is left out, so an export fits a new server.
import type { Id } from '../domain/types.ts';
import { TABLES, type TableName } from './tables.ts';

const NAMESPACE = 'b7a1f3c2-5d94-4c8e-9a10-6f2e8b4d7c31';

/** SHA-1, needed here without waiting: the browser's own is asynchronous. */
function sha1(data: Uint8Array): Uint8Array {
  const blocks = ((data.length + 8) >> 6) + 1;
  const view = new DataView(new ArrayBuffer(blocks * 64));
  data.forEach((byte, i) => view.setUint8(i, byte));
  view.setUint8(data.length, 0x80);
  view.setUint32(blocks * 64 - 8, Math.floor(data.length / 0x20000000));
  view.setUint32(blocks * 64 - 4, (data.length << 3) >>> 0);
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const w = new Uint32Array(80);
  const rotate = (x: number, n: number) => ((x << n) | (x >>> (32 - n))) >>> 0;
  for (let block = 0; block < blocks; block++) {
    for (let i = 0; i < 80; i++) {
      w[i] =
        i < 16
          ? view.getUint32(block * 64 + i * 4)
          : rotate(w[i - 3]! ^ w[i - 8]! ^ w[i - 14]! ^ w[i - 16]!, 1);
    }
    let [a, b, c, d, e] = h as [number, number, number, number, number];
    for (let i = 0; i < 80; i++) {
      const [f, k] =
        i < 20
          ? [(b & c) | (~b & d), 0x5a827999]
          : i < 40
            ? [b ^ c ^ d, 0x6ed9eba1]
            : i < 60
              ? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc]
              : [b ^ c ^ d, 0xca62c1d6];
      const next = (rotate(a, 5) + f + e + k + w[i]!) >>> 0;
      [e, d, c, b, a] = [d, c, rotate(b, 30), a, next];
    }
    [a, b, c, d, e].forEach((x, i) => (h[i] = (h[i]! + x) >>> 0));
  }
  const out = new DataView(new ArrayBuffer(20));
  h.forEach((x, i) => out.setUint32(i * 4, x));
  return new Uint8Array(out.buffer);
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const asUuid = (h: string) =>
  `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;

export function uuidV5(namespace: string, name: string): string {
  const space = Uint8Array.from(namespace.replaceAll('-', '').match(/../g)!, (pair) => parseInt(pair, 16));
  const text = new TextEncoder().encode(name);
  const data = new Uint8Array(space.length + text.length);
  data.set(space);
  data.set(text, space.length);
  const out = sha1(data).slice(0, 16);
  out[6] = (out[6]! & 0x0f) | 0x50;
  out[8] = (out[8]! & 0x3f) | 0x80;
  return asUuid(hex(out));
}

export function randomId(): Id {
  return crypto.randomUUID();
}

/** The columns that name a row of this table, or null where the id is random. */
export function idColumns(table: TableName, fixed: object): readonly string[] | null {
  const { id } = TABLES[table];
  return typeof id === 'function' ? id(fixed as Record<string, unknown>) : id;
}

/** The derived id of a row, the same on every phone. */
export function rowId(table: TableName, fixed: object): Id {
  const columns = idColumns(table, fixed);
  if (!columns) throw new Error(`${table}: this row has a random id`);
  const values = columns.map((column) => {
    const value = (fixed as Record<string, unknown>)[column];
    if (value === undefined) throw new Error(`${table}: ${column} is needed for the id`);
    return value;
  });
  return uuidV5(NAMESPACE, JSON.stringify([table, ...values]));
}
