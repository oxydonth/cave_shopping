import type { Ingredient } from '../../../src/domain/types.ts';

type Result = { per100g: Ingredient['per100g']; otherKcal: number; assumedZero?: string[] };
export function fromBls(values: Record<string, number | null>): Result & { missing?: string[] };
export function fromOther(row: Record<string, unknown>): Result;
