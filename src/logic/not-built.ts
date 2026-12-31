/** Stands in for a function whose signature is fixed but whose build step has not come yet. */
export function notBuilt(name: string): never {
  throw new Error(`${name} is not built yet (docs/plans/WP-4.md, section 8)`);
}
