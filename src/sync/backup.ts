// The exports: one JSON file for reading and keeping. The household file holds
// nobody's weight, goals, height or notes; those go into one's own file only.
import type { DateStr, Id } from '../domain/types.ts';
import type { StoredTables } from './map.ts';
import { TABLE_NAMES, TABLES, type TableName } from './tables.ts';

/**
 * What only syncing needs. `swapsFor` too: answers about milk can be guessed from it, and a row
 * without it is only worked out anew, where that is still allowed.
 */
const INTERNAL = new Set(['stamps', 'householdId', 'seq', 'updatedAt', 'swapsFor']);

/** A row without `INTERNAL`, also inside the record of a cooking. */
function visible(row: object): Record<string, unknown> {
  const kept = Object.entries(row).filter(([column]) => !INTERNAL.has(column));
  return Object.fromEntries(
    kept.map(([column, value]) => [column, column === 'cooking' && value ? visible(value) : value]),
  );
}

export type ExportKind = 'household' | 'weight';

function chosen(table: TableName, kind: ExportKind): boolean {
  return kind === 'household' ? TABLES[table].read === 'household' : TABLES[table].owner;
}

export function buildExport(tables: StoredTables, kind: ExportKind, me: Id | null, today: DateStr): File {
  const out: Record<string, unknown[]> = {};
  for (const table of TABLE_NAMES) {
    if (!chosen(table, kind)) continue;
    let rows = [...(tables.get(table)?.values() ?? [])];
    if (kind === 'weight') rows = rows.filter((row) => me !== null && row.personId === me);
    out[table] = rows
      .map(visible)
      .map((row) => row as { id: string })
      .sort((a, b) => (a.id < b.id ? -1 : 1));
  }
  // Indented, so that the privacy check finds the kind, also after renaming.
  const text = JSON.stringify({ kind: `cave_shopping/${kind}`, date: today, tables: out }, null, 2);
  return new File([`${text}\n`], `cave-shopping-${kind}-${today}.json`, { type: 'application/json' });
}
