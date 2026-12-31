import type { Finding, Id, Ingredient } from '../../src/domain/types.ts';

export type BuildFinding = Omit<Finding, 'rule'> & { rule: string };
export interface BuildInput {
  seeds: unknown[];
  matches: Record<Id, unknown>;
  extract: unknown;
  ranges: Record<Id, unknown>;
  lock: Record<Id, unknown> | null;
  aliases: Record<Id, string[]>;
  accepted: { shared?: Record<string, Id[]>; familyExceptions?: unknown[] };
  ids?: readonly Id[];
  families?: { id: string; de: string; en: string }[];
  vinegar?: { itself: ({ ingredientId: Id } | { family: string })[]; contains: Id[] };
}
export interface BuildResult {
  ingredients: Ingredient[];
  sources: Record<Id, Record<string, unknown> & { otherKcal: number }>;
  findings: BuildFinding[];
  failed: BuildFinding[];
  report: { assumedZero: [Id, string[]][]; blocked: [Id, string[]][] };
}
export function build(input: BuildInput): BuildResult;
export function formatJson(value: unknown, path: string): Promise<string>;
export function withVersions<S, M>(
  seeds: S[],
  matches: Record<Id, M>,
): { seeds: S[]; matches: Record<Id, M> };
export function readInput(dir: string): Promise<Omit<BuildInput, 'aliases'>>;
export function run(
  input: BuildInput,
  outDir: string,
  options?: { check?: boolean },
): Promise<BuildResult & { stale: string[] }>;
