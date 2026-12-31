// What the watch script writes down, as the service reads it. No database here.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { statusReader } from '../app/status.ts';

const folder = mkdtempSync(path.join(tmpdir(), 'caveshop-status-'));
afterAll(() => rmSync(folder, { recursive: true }));
const file = path.join(folder, 'status.json');

const NOW = Date.parse('2027-01-04T12:00:00.000Z');
const GIB = 1024 ** 3;
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toJSON();
const written = (content: unknown) => {
  writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  return statusReader(file, () => NOW)();
};
const unknown = (since: string) => ({ full: false, notices: [{ code: 'statusOld', since }] });

describe('the status file', () => {
  it('blocks below 1 GiB and passes its notices on', () => {
    const notices = [{ code: 'spaceLow', since: at(60) }];
    expect(written({ at: at(1), freeBytes: GIB - 1, notices })).toEqual({ full: true, notices });
    expect(written({ at: at(1), freeBytes: GIB, notices: [] })).toEqual({ full: false, notices: [] });
  });

  it('leaves out codes it does not know and passes one card for each', () => {
    const notices = [
      { code: 'updateOld', since: at(90) },
      { code: 'somethingElse', since: at(90) },
      { code: 'updateOld', since: at(60) },
      null,
      { code: 'dataShrunk' },
    ];
    expect(written({ at: at(1), freeBytes: GIB, notices }).notices).toEqual([
      { code: 'updateOld', since: at(60) },
      { code: 'dataShrunk', since: at(1) },
    ]);
  });

  it('blocks nothing and says only statusOld when the file cannot be trusted', () => {
    const full = { freeBytes: 0, notices: [{ code: 'spaceLow', since: at(60) }] };
    expect(written({ at: at(16), ...full })).toEqual(unknown(at(16)));
    for (const content of ['{', 'null', '[]', full, { at: 'soon', ...full }]) {
      expect(written(content)).toEqual(unknown(at(0)));
    }
    expect(statusReader(path.join(folder, 'none'), () => NOW)()).toEqual(unknown(at(0)));
    expect(statusReader(undefined, () => NOW)()).toEqual(unknown(at(0)));
    expect(written({ at: at(15), ...full }).full).toBe(true);
  });

  it('is read at most every 30 seconds', () => {
    let time = NOW;
    writeFileSync(file, JSON.stringify({ at: at(0), freeBytes: GIB, notices: [] }));
    const read = statusReader(file, () => time);
    expect(read().full).toBe(false);
    writeFileSync(file, JSON.stringify({ at: at(0), freeBytes: 0, notices: [] }));
    time += 29_000;
    expect(read().full).toBe(false);
    time += 1_000;
    expect(read().full).toBe(true);
  });
});
