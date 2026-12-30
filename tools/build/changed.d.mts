export function needed(job: string, files: string[]): boolean;
export function decide(job: string, env: Record<string, string | undefined>, diff: () => string): boolean;
