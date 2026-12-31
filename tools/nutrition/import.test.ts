import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { archivePath, candidates, makeExtract } from './extract.mjs';
import { ARCHIVE_SHA256, COLUMNS, parseCell, parseHeader, readFoods } from './lib/bls.mjs';
import { fromBls, fromOther } from './lib/energy.mjs';
import { checkAnswers, checkFolder, makeBatches, writeBatches } from './match.mjs';
import { unpack, unzip } from './lib/xlsx.mjs';
import { archive, table, workbook, zip, type Cell, type Food } from './test/workbook.ts';

const food = (code: string, de: string, values: Record<string, Cell> = {}): Food => ({
  code,
  de,
  en: `${de} (en)`,
  values: {
    ENERCC: 172,
    PROT625: 8,
    FAT: 4,
    CHO: 24,
    FIBT: 2,
    ALC: 0,
    OA: 0,
    POLYL: 0,
    OLSAC: 0,
    WATER: 60,
    ASH: 1,
    ...values,
  },
});
const foods = [food('T100000', 'Erfundene Möhre roh'), food('T200000', 'Käse & Co <neu>')];

const read = async (
  cells: Cell[][],
  options: { count?: number; inline?: boolean; folder?: string; chunkSize?: number } = {},
) => {
  const { path, hash } = archive(workbook(cells, options), options.folder);
  return readFoods(path, { hash, count: options.count ?? cells.length - 1, chunkSize: options.chunkSize });
};

describe('the import', () => {
  it('reads shared and inline strings', async () => {
    for (const inline of [false, true]) {
      const { foods: found } = await read(table(foods), { inline });
      expect(found.get('T200000')?.de).toBe('Käse & Co <neu>');
      expect(found.get('T100000')?.values).toEqual(foods[0]!.values);
    }
  });

  it('finds columns by their first word, wherever they stand', async () => {
    const reordered = table(foods, [...COLUMNS].reverse()).map(([code, de, en, ...rest]) => [
      ...rest,
      en!,
      code!,
      de!,
    ]);
    const { foods: found } = await read(reordered);
    expect(found.get('T100000')?.values).toEqual(foods[0]!.values);
  });

  it('stops at a missing column, a wrong unit, an unknown mark, a wrong count and a code twice', async () => {
    const without = COLUMNS.filter((n) => n !== 'OA');
    await expect(read(table(foods, without))).rejects.toThrow('missing column: OA');
    const units = table(foods);
    units[0] = units[0]!.map((h) => (h === 'FAT Name [g/100g]' ? 'FAT Name [mg/100g]' : h));
    await expect(read(units)).rejects.toThrow('not in g/100g');
    await expect(read(table([food('T1', 'x', { FAT: 'n.a.' })]))).rejects.toThrow(/cell J2/);
    await expect(read(table(foods), { count: 3 })).rejects.toThrow('2 foods, expected 3');
    await expect(read(table([foods[0]!, foods[0]!]))).rejects.toThrow('code twice');
  });

  it('accepts only the reviewed archive', async () => {
    const { path } = archive(workbook(table(foods)));
    await expect(readFoods(path, { count: 2 })).rejects.toThrow('not the reviewed one');
    expect(ARCHIVE_SHA256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('finds the workbook in a folder of any name', async () => {
    expect((await read(table(foods), { folder: 'anything/deeper' })).foods.size).toBe(2);
  });

  it('keeps letters that two chunks share', async () => {
    const long = Array.from({ length: 40 }, (_, i) => food(`T${i}`, `${'x'.repeat(i)}${'äöü€'.repeat(30)}`));
    for (const inline of [true, false]) {
      const { foods: found } = await read(table(long), { inline, chunkSize: 64 });
      expect([...found.values()].map((f) => f.de)).toEqual(long.map((f) => f.de));
    }
  });

  it('reads numbers, comma text and the marks', () => {
    expect(parseCell(12.5)).toEqual({ value: 12.5, trace: false });
    expect(parseCell('12,5')).toEqual({ value: 12.5, trace: false });
    for (const mark of ['TR', '<LOQ', '<LOD', '<LOD or <LOQ'])
      expect(parseCell(mark)).toEqual({ value: 0, trace: true });
    for (const none of ['-', '', null]) expect(parseCell(none)).toEqual({ value: null, trace: false });
    for (const bad of ['12.5', '-1', 'x', NaN]) expect(() => parseCell(bad, 'B7')).toThrow('B7');
  });

  it('reads neither an empty value as 0 nor a boolean as 1', async () => {
    const cells = table([food('T1', 'x')]);
    const fat = cells[0]!.findIndex((h) => String(h).startsWith('FAT Name'));
    const column = String.fromCharCode(65 + fat);
    const withCell = async (xml: string) => {
      const book = unzip(workbook(cells, { inline: true }));
      const sheet = unpack(book.get('xl/worksheets/sheet1.xml')!).toString('utf8');
      const changed = sheet.replace(new RegExp(`<c r="${column}2"[^>]*>.*?</c>`), xml);
      const { path, hash } = archive(zip({ 'xl/worksheets/sheet1.xml': changed }));
      return (await readFoods(path, { hash, count: 1 })).foods.get('T1')!.values['FAT'];
    };
    for (const empty of ['<v></v>', '<v> </v>'])
      expect(await withCell(`<c r="${column}2">${empty}</c>`)).toBeNull();
    for (const flag of ['0', '1'])
      await expect(withCell(`<c r="${column}2" t="b"><v>${flag}</v></c>`)).rejects.toThrow(`${column}2`);
  });

  it('never turns no data into 0 for the main nutrients', async () => {
    const { foods: found } = await read(
      table([
        food('T1', 'a', { PROT625: '-', FIBT: null }),
        food('T2', 'b', { FAT: 'TR', ALC: '-', OA: '-', POLYL: '-', OLSAC: '-' }),
      ]),
    );
    expect(fromBls(found.get('T1')!.values)).toEqual({ missing: ['PROT625', 'FIBT'] });
    expect(found.get('T2')!.traces).toEqual(['FAT']);
    const second = fromBls(found.get('T2')!.values);
    expect(second.per100g.fat).toBe(0);
    expect(second.assumedZero).toEqual(['ALC', 'OA', 'POLYL', 'OLSAC']);
  });

  it('takes the header apart itself', () => {
    const header = table(foods)[0]!;
    const layout = parseHeader(new Map(header.map((text, i) => [String(i), text])));
    expect([layout.code, layout.values['ENERCC']]).toEqual(['0', '3']);
  });

  it('refuses encrypted entries', () => {
    const content = zip({ 'a/BLS_4_0_Daten_2025_DE.xlsx': 'x' });
    content.writeUInt16LE(1, content.indexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 8);
    expect(() => unzip(content)).toThrow('encrypted');
  });

  it('refuses an archive inside the repository', () => {
    const inside = fileURLToPath(new URL('./import.test.ts', import.meta.url));
    expect(() => archivePath(inside)).toThrow('inside the repository');
    expect(() => archivePath(undefined)).toThrow('CAVE_BLS_FILE');
    const { path } = archive(workbook(table(foods)));
    expect(archivePath(path)).toContain('invented.zip');
  });

  it('extracts only the matched rows and offers candidates without values', async () => {
    const all = await read(
      table([
        food('G1', 'Möhre roh'),
        food('G2', 'Möhre gekocht'),
        food('G3', 'Möhrensaft'),
        food('X1', 'Möhre roh Eintopf'),
      ]),
    );
    const extract = makeExtract({ carrot: { code: 'G1', cookedCode: 'G2' } }, all);
    expect(Object.keys(extract.foods)).toEqual(['G1', 'G2']);
    expect(extract.attribution).toContain('estimates');
    expect(() => makeExtract({ a: { code: 'G9' } }, all)).toThrow('G9');
    const offered = candidates({ state: 'raw', search: { de: 'Möhre roh', en: 'carrot raw' } }, all.foods);
    expect(offered.map((c) => c.code)).toEqual(['G1', 'G3', 'G2']);
    expect(Object.keys(offered[0]!)).toEqual(['code', 'de', 'en']);
  });
});

describe('the matching batches', () => {
  const seed = (id: string, state: string, de: string, more = {}) => ({
    id,
    name: { de, en: id },
    state,
    search: { de, en: id },
    ...more,
  });
  const seeds = [
    seed('rice', 'dry', 'Reis roh', { cookedFactor: 3 }),
    seed('tea', 'dry', 'Tee', { infusion: true }),
    seed('carrot', 'raw', 'Möhre roh'),
  ];
  const made = async () => {
    const { foods } = await read(
      table([food('G1', 'Möhre roh'), food('C1', 'Reis roh'), food('C2', 'Reis gekocht')]),
    );
    return makeBatches(seeds, foods, ['carrot', 'rice', 'tea'], 1);
  };
  const good = [{ id: 'rice', codes: ['C1'], cookedCode: 'C2', reason: 'raw rice' }];

  it('go by the id list, without values and without the infusion', async () => {
    const batches = await made();
    expect(batches.map((b) => b.map((e) => e.id))).toEqual([['carrot'], ['rice']]);
    const [rice] = batches[1]!;
    expect(rice!.cookedCandidates!.map((c) => c.code)).toEqual(['C2']);
    expect(batches[0]![0]!.cookedCandidates).toBeUndefined();
    for (const c of [...rice!.candidates, ...rice!.cookedCandidates!])
      expect(Object.keys(c)).toEqual(['code', 'de', 'en']);
  });

  it('refuse a code that was not offered, and other faults', async () => {
    const batch = (await made())[1]!;
    const with_ = (change: object) => checkAnswers(batch, [{ ...good[0], ...change }]);
    expect(checkAnswers(batch, good)).toEqual([]);
    expect(with_({ codes: ['G9'] })).toEqual(['rice: G9 was not offered']);
    expect(with_({ cookedCode: 'C1' })).toEqual(['rice: C1 was not offered as cooked']);
    expect(with_({ codes: [] })).toEqual(['rice: no code and not unsure']);
    expect(with_({ codes: [], unsure: true })).toEqual([]);
    expect(with_({ codes: ['C1', 'C1'] })).toEqual(['rice: codes must be up to three different codes']);
    expect(with_({ reason: ' ' })).toEqual(['rice: no reason']);
    expect(with_({ unsure: 'no' })).toEqual(['rice: unsure is not true or false']);
    expect(with_({ kcal: 1 })).toEqual(['rice: unknown field kcal']);
    expect(with_({ id: 'leek' })).toEqual(['leek: not asked', 'rice: no answer']);
    expect(checkAnswers(batch, [...good, ...good])).toEqual(['rice: answered twice']);
    expect(checkAnswers(batch, {})).toEqual(['the answers are not a list']);
  });

  it('checks a folder, and misses no batch without answers', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'match-'));
    try {
      expect(checkFolder(dir)).toEqual(['no batches in the folder']);
      writeBatches(dir, await made());
      writeFileSync(join(dir, 'batch-02.answers.json'), JSON.stringify(good));
      expect(checkFolder(dir)).toEqual(['batch-01.answers.json: missing']);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});

describe('energy', () => {
  it('is calculated from the nutrients, acids and sugar alcohols', () => {
    const made = fromBls({ PROT625: 8, FAT: 4, CHO: 24, FIBT: 2, ALC: 1, OA: 2, POLYL: 5 });
    expect(made.otherKcal).toBe(-2);
    expect(made.per100g.kcal).toBe(173);
  });

  const row = { carbMethod: 'byDifference', protein: 8, fat: 10, carbohydrate: 15, fibre: 6 };

  it('takes fibre out of a carbohydrate by difference', () => {
    expect(fromOther(row).per100g).toMatchObject({ carbs: 9, kcal: 170 });
    expect(fromOther({ ...row, carbMethod: 'available' }).per100g).toMatchObject({ carbs: 15, kcal: 194 });
    expect(fromOther({ ...row, carbohydrate: 2 }).per100g.carbs).toBe(0);
  });

  it('counts the acids another source states', () => {
    const made = fromOther({ ...row, organicAcids: 4 });
    expect(made.otherKcal).toBe(12);
    expect(made.per100g.kcal).toBe(182);
    expect(() => fromOther({ ...row, organicAcids: -1 })).toThrow('organicAcids');
  });

  it('refuses a row without fibre or without carbMethod', () => {
    expect(() => fromOther({ ...row, fibre: undefined })).toThrow('fibre');
    expect(() => fromOther({ ...row, carbMethod: undefined })).toThrow('carbMethod');
  });
});
