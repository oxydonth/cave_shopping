// A reader for the little of ZIP and XLSX that the nutrition table needs, with
// node:zlib only: stored and deflated entries, shared and inline strings.
import { StringDecoder } from 'node:string_decoder';
import { createInflateRaw, inflateRawSync } from 'node:zlib';

const END = 0x06054b50;
const CENTRAL = 0x02014b50;
const ZIP64 = 0xffffffff;

/** The entries of a ZIP file, still packed. */
export function unzip(buffer) {
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== END) end--;
  if (end < 0) throw new Error('not a ZIP file');
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  if (count === 0xffff || at === ZIP64) throw new Error('ZIP64 is not supported');
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (buffer.readUInt32LE(at) !== CENTRAL) throw new Error('broken ZIP directory');
    const flags = buffer.readUInt16LE(at + 8);
    const method = buffer.readUInt16LE(at + 10);
    const size = buffer.readUInt32LE(at + 20);
    const unpacked = buffer.readUInt32LE(at + 24);
    const [nameLength, extraLength, commentLength] = [28, 30, 32].map((o) => buffer.readUInt16LE(at + o));
    const offset = buffer.readUInt32LE(at + 42);
    const name = buffer.toString('utf8', at + 46, at + 46 + nameLength);
    if (flags & 1) throw new Error(`encrypted ZIP entry: ${name}`);
    if ([size, unpacked, offset].includes(ZIP64)) throw new Error('ZIP64 is not supported');
    if (method !== 0 && method !== 8) throw new Error(`unknown ZIP compression ${method}: ${name}`);
    const start = offset + 30 + buffer.readUInt16LE(offset + 26) + buffer.readUInt16LE(offset + 28);
    entries.set(name, { method, data: buffer.subarray(start, start + size) });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

export const unpack = (entry) => (entry.method === 0 ? entry.data : inflateRawSync(entry.data));

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeXml(text) {
  return text
    .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, name) => {
      if (name[0] !== '#') return NAMED[name.toLowerCase()];
      return String.fromCodePoint(name[1] === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1)));
    })
    .replace(/_x([0-9A-F]{4})_/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

// All <t> of a string item, without the phonetic hints.
const textOf = (xml) =>
  decodeXml(
    [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
      .map((m) => m[1])
      .join(''),
  );

export function sharedStrings(xml) {
  return [...xml.matchAll(/<si\s*\/>|<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1] ?? ''));
}

function cellsOf(row, strings) {
  const cells = new Map();
  for (const [, attributes, inner = ''] of row.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const address = /(?:^|\s)r="([A-Z]+)(\d+)"/.exec(attributes);
    if (!address) throw new Error('a cell without an address');
    const [, column, line] = address;
    const type = /(?:^|\s)t="(\w+)"/.exec(attributes)?.[1] ?? 'n';
    const raw = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
    let value;
    if (type === 'inlineStr') value = textOf(inner);
    else if (raw === undefined || raw.trim() === '') value = null;
    else if (type === 's') {
      value = strings[Number(raw)];
      if (value === undefined) throw new Error(`missing shared string in ${column}${line}`);
    } else if (type === 'n') value = Number(raw);
    else if (type === 'b')
      value = raw.trim() === '1'; // not a number: parseCell refuses it
    else value = decodeXml(raw);
    cells.set(column, { address: `${column}${line}`, value });
  }
  return cells;
}

/** The rows of a sheet, one at a time, as column letter to `{ address, value }`. */
export async function* rows(entry, strings, { chunkSize } = {}) {
  let chunks = [entry.data];
  if (entry.method === 8) {
    chunks = createInflateRaw(chunkSize ? { chunkSize } : {});
    chunks.end(entry.data);
  }
  const decoder = new StringDecoder('utf8'); // keeps a letter that two chunks share
  let buffer = '';
  for await (const chunk of chunks) {
    buffer += decoder.write(chunk);
    let done = 0;
    for (let end = buffer.indexOf('</row>'); end >= 0; end = buffer.indexOf('</row>', done)) {
      yield cellsOf(buffer.slice(done, end), strings);
      done = end + '</row>'.length;
    }
    buffer = buffer.slice(done);
  }
}
