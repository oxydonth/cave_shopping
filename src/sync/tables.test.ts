import { describe, expect, it } from 'vitest';
import { SYNC_FIELDS } from './map.ts';
import { sampleRows } from './sample.ts';
import { columnsOf, defOf, FIELDS, snake, TABLE_NAMES, TABLES } from './tables.ts';

describe('tables', () => {
  it('put every column into the fixed ones or exactly one group', () => {
    for (const table of TABLE_NAMES) {
      const columns = columnsOf(table);
      expect(new Set(columns).size, table).toBe(columns.length);
      expect(defOf(table).groups.life, table).toBeUndefined();
      for (const column of columns) {
        expect(['id', 'deleted', 'stamps', 'seq', 'householdId', 'updatedAt'], table).not.toContain(column);
      }
    }
  });

  it('spell columns so that the database name gives back the same column', () => {
    for (const column of TABLE_NAMES.flatMap(columnsOf)) {
      const name = snake(column);
      expect(name).toMatch(/^[a-z][a-z0-9]*(_[a-z][a-z0-9]*)*$/);
      expect(name.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase())).toBe(column);
    }
  });

  it('have one position each, and owner rows a person', () => {
    expect(new Set(TABLE_NAMES.map((t) => defOf(t).position)).size).toBe(TABLE_NAMES.length);
    for (const table of TABLE_NAMES) {
      const def = defOf(table);
      if (def.owner) expect(def.fixed, table).toContain('personId');
      if (def.read !== 'household') expect(def.owner, table).toBe(true);
      const { id } = TABLES[table];
      for (const column of typeof id === 'function' || !id ? [] : (id as readonly string[])) {
        expect(columnsOf(table), table).toContain(column);
      }
    }
  });

  it('feed a field of SyncData that is built from them', () => {
    for (const table of TABLE_NAMES) expect(SYNC_FIELDS[FIELDS[table]].from, table).toContain(table);
  });

  it('give no derived id to rows the server makes: it has ids of its own', () => {
    for (const table of TABLE_NAMES) {
      if (TABLES[table].writer === 'server') expect(TABLES[table].id, table).toBeNull();
    }
  });

  it('have a sample row with every column', () => {
    for (const { table, patch } of sampleRows()) {
      expect(Object.keys(patch).sort(), table).toEqual([...columnsOf(table)].sort());
    }
  });
});
