// The Bundeslebensmittelschlüssel 4.0 as published: one ZIP holding the data
// workbook. Values are per 100 g edible part.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { rows, sharedStrings, unpack, unzip } from './xlsx.mjs';

/** The file that was reviewed. Another one stops the import. */
export const ARCHIVE_SHA256 = '12b7a6ba62807ec9b301eb276f897dc85f99b2292311618dec3749a12d984c91';
export const FOOD_COUNT = 7140;
export const BLS_VERSION = '4.0';

export const COLUMNS = [
  'ENERCC',
  'PROT625',
  'FAT',
  'CHO',
  'FIBT',
  'ALC',
  'OA',
  'POLYL',
  'OLSAC',
  'WATER',
  'ASH',
];
const UNITS = { ENERCC: 'kcal/100g' };
const NAMES = { code: 'BLS Code', de: 'Lebensmittelbezeichnung', en: 'Food name' };
const TRACES = new Set(['TR', '<LOQ', '<LOD', '<LOD or <LOQ']);

/** `cells` is column to header text; returns which column holds what. */
export function parseHeader(cells) {
  const headers = [...cells];
  const find = (what, test) => {
    const found = headers.filter(([, text]) => test(String(text)));
    if (found.length !== 1) throw new Error(`${found.length === 0 ? 'missing' : 'repeated'} column: ${what}`);
    return found[0];
  };
  const layout = { values: {} };
  for (const [key, text] of Object.entries(NAMES)) layout[key] = find(text, (t) => t === text)[0];
  for (const name of COLUMNS) {
    const [column, text] = find(name, (t) => t.split(/\s/)[0] === name && !/Datenherkunft|Referenz/.test(t));
    const unit = UNITS[name] ?? 'g/100g';
    if (!text.endsWith(`[${unit}]`)) throw new Error(`column ${name} is not in ${unit}`);
    layout.values[name] = column;
  }
  return layout;
}

/** A nutrient cell. `value: null` means no data, which is not zero. */
export function parseCell(raw, address = '?') {
  if (raw === null || raw === undefined || raw === '' || raw === '-') return { value: null, trace: false };
  if (typeof raw === 'number' && Number.isFinite(raw)) return { value: raw, trace: false };
  if (typeof raw === 'string') {
    if (/^\d+(,\d+)?$/.test(raw)) return { value: Number(raw.replace(',', '.')), trace: false };
    if (TRACES.has(raw)) return { value: 0, trace: true };
  }
  throw new Error(`unknown value in cell ${address}: ${JSON.stringify(raw)}`);
}

export const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');

/** All foods of the archive, by code. The options are for tests with an invented file. */
export async function readFoods(path, { hash = ARCHIVE_SHA256, count = FOOD_COUNT, chunkSize } = {}) {
  const archive = readFileSync(path);
  const found = sha256(archive);
  if (found !== hash) throw new Error(`the archive's SHA-256 is ${found}, not the reviewed one`);
  const outer = unzip(archive);
  // By the end of the path: the folder's name may change.
  const names = [...outer.keys()].filter((n) => /(^|\/)BLS_[^/]*_Daten_[^/]*\.xlsx$/.test(n));
  if (names.length !== 1) throw new Error(`expected one data workbook, found ${names.length}`);
  const book = unzip(unpack(outer.get(names[0])));
  const sheet = book.get('xl/worksheets/sheet1.xml');
  if (!sheet) throw new Error('the workbook has no first sheet');
  const strings = book.has('xl/sharedStrings.xml')
    ? sharedStrings(unpack(book.get('xl/sharedStrings.xml')).toString('utf8'))
    : [];

  let layout;
  const foods = new Map();
  for await (const row of rows(sheet, strings, { chunkSize })) {
    if (!layout) {
      layout = parseHeader(new Map([...row].map(([column, cell]) => [column, cell.value])));
      continue;
    }
    const text = (column) => String(row.get(column)?.value ?? '');
    const code = text(layout.code);
    if (code === '') continue;
    if (foods.has(code)) throw new Error(`code twice: ${code}`);
    const food = { code, de: text(layout.de), en: text(layout.en), traces: [], values: {} };
    for (const name of COLUMNS) {
      const cell = row.get(layout.values[name]);
      const { value, trace } = parseCell(cell?.value ?? null, cell?.address);
      food.values[name] = value;
      if (trace) food.traces.push(name);
    }
    foods.set(code, food);
  }
  if (foods.size !== count) throw new Error(`${foods.size} foods, expected ${count}`);
  return { sha256: found, foods };
}
