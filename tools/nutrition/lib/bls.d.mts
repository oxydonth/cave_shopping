export interface BlsFood {
  code: string;
  de: string;
  en: string;
  traces: string[];
  values: Record<string, number | null>;
}
export interface Archive {
  sha256: string;
  foods: Map<string, BlsFood>;
}
export const ARCHIVE_SHA256: string;
export const FOOD_COUNT: number;
export const BLS_VERSION: string;
export const COLUMNS: string[];
export function parseHeader(cells: Map<string, unknown>): {
  code: string;
  de: string;
  en: string;
  values: Record<string, string>;
};
export function parseCell(raw: unknown, address?: string): { value: number | null; trace: boolean };
export function sha256(buffer: Uint8Array): string;
export function readFoods(
  path: string,
  options?: { hash?: string; count?: number; chunkSize?: number },
): Promise<Archive>;
