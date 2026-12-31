// An invented archive in the shape of the BLS download. No value in it is real.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { COLUMNS, sha256 } from '../lib/bls.mjs';

export function zip(files: Record<string, string | Buffer>): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(content));
    const bytes = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt16LE(bytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(Buffer.byteLength(content), 24);
    central.writeUInt16LE(bytes.length, 28);
    central.writeUInt32LE(offset, 42);
    parts.push(local, bytes, data);
    directory.push(central, bytes);
    offset += local.length + bytes.length + data.length;
  }
  const size = directory.reduce((n, part) => n + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...directory, end]);
}

export type Cell = string | number | null;
export interface Food {
  code: string;
  de: string;
  en: string;
  values: Record<string, Cell>;
}

const letters = (n: number): string =>
  (n >= 26 ? letters(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + (n % 26));
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const unit = (name: string) => (name === 'ENERCC' ? 'kcal/100g' : 'g/100g');

/** Header and three columns per nutrient, as the real file has them. */
export function table(foods: Food[], nutrients: string[] = COLUMNS): Cell[][] {
  const header = ['BLS Code', 'Lebensmittelbezeichnung', 'Food name'].concat(
    nutrients.flatMap((n) => [`${n} Name [${unit(n)}]`, `${n} Datenherkunft`, `${n} Referenz`]),
  );
  return [header].concat(
    foods.map((f) =>
      [f.code, f.de, f.en].concat(
        nutrients.flatMap((n) => [(f.values[n] ?? '-') as string, 'invented', 'none']),
      ),
    ),
  );
}

export function workbook(cells: Cell[][], { inline = false } = {}): Buffer {
  const strings: string[] = [];
  const shared = (s: string) => {
    const at = strings.indexOf(s);
    return at >= 0 ? at : strings.push(s) - 1;
  };
  const rows = cells.map((row, r) => {
    const xml = row.map((value, c) => {
      const at = `r="${letters(c)}${r + 1}"`;
      if (value === null) return `<c ${at}/>`;
      if (typeof value === 'number') return `<c ${at}><v>${value}</v></c>`;
      if (inline) return `<c ${at} t="inlineStr"><is><t>${escape(value)}</t></is></c>`;
      return `<c ${at} s="1" t="s"><v>${shared(value)}</v></c>`;
    });
    return `<row r="${r + 1}">${xml.join('')}</row>`;
  });
  return zip({
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${rows.join('')}</sheetData></worksheet>`,
    'xl/sharedStrings.xml': `<sst>${strings.map((s) => `<si><t>${escape(s)}</t></si>`).join('')}</sst>`,
  });
}

/** Writes the outer archive to a temporary folder; returns path and hash. */
export function archive(book: Buffer, folder = 'BLS_4_0_2025_DE') {
  const content = zip({ [`${folder}/BLS_4_0_Daten_2025_DE.xlsx`]: book, [`${folder}/readme.txt`]: 'x' });
  const path = join(mkdtempSync(join(tmpdir(), 'bls-')), 'invented.zip');
  writeFileSync(path, content);
  return { path, hash: sha256(content) };
}
