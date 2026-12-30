export function summarise(
  runs: {
    event: string;
    sha: string;
    jobs: { name: string; conclusion: string; startedAt: string; completedAt: string }[];
  }[],
): {
  rows: { name: string; runs: number; median: number; slowest: number }[];
  problems: string[];
};
