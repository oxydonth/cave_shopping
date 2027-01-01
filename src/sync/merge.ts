// The rule of private.merge_row, on the phone: group by group, the higher stamp
// wins. Fixed columns never change.
import { newer } from './stamp.ts';
import { groupsOf, isTableName } from './tables.ts';

/** A row as the phone stores it: the columns in camelCase. */
export interface StoredRow {
  id: string;
  deleted: boolean;
  stamps: Record<string, string>;
  [column: string]: unknown;
}

/**
 * `base` with every group of `other` that carries a higher stamp. Returns `base`
 * itself when nothing advances.
 *
 * With the server's row as `base` and the phone's as `other`, columns and tables
 * that this version of the app does not know stay as the server sent them.
 *
 * A column that a row lacks, as one of an older app, means null: whoever reads a row
 * must not tell the two apart, as which of them a merge leaves depends on its order.
 */
export function mergeRow(table: string, base: StoredRow | undefined, other: StoredRow): StoredRow {
  // A table from a newer version of the app: never edited here.
  if (!base || !isTableName(table)) return other;
  let merged: StoredRow | null = null;
  for (const [group, columns] of Object.entries(groupsOf(table))) {
    const stamp = other.stamps[group];
    if (!newer(stamp, base.stamps[group])) continue;
    merged ??= { ...base, stamps: { ...base.stamps } };
    merged.stamps[group] = stamp!;
    for (const column of columns) merged[column] = other[column] ?? (column === 'deleted' ? false : null);
  }
  return merged ?? base;
}
