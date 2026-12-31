// privacy: sample-data
// Invented weight series for the tests: two generators written independently of
// each other, so that the rules are not tuned to the habits of one.
import { rng } from '../domain/random.ts';

export type Pattern = 'daily' | 'some' | 'gappy';
export interface SeriesOptions {
  kg: number;
  rate: number; // true change in % of the starting weight per week
  days: number;
  pattern: Pattern;
  rough: boolean; // more scatter, always a monthly rhythm and a holiday
}
export interface Reading {
  day: number;
  kg: number;
}
export type Generator = (seed: number, options: SeriesOptions) => Reading[];

const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
const tenth = (kg: number) => Math.round(kg * 10) / 10;

/** Autoregressive scatter, a smooth weekly and monthly wave, a holiday that fades. */
export const first: Generator = (seed, { kg, rate, days, pattern, rough }) => {
  const r = rng(seed);
  const sd = rough ? 0.78 : 0.54;
  const phase = r() * 28;
  const monthly = rough ? 0.5 : r() < 0.5 ? 0.4 : 0;
  const holiday = rough || r() < 0.5 ? 30 + Math.floor(r() * 130) : -999;
  const gap = pattern === 'gappy' ? 40 + Math.floor(r() * 80) : -999;
  const offset = Math.floor(r() * 7);
  const out: Reading[] = [];
  let x = 0;
  for (let day = 0; day < days; day++) {
    x = 0.37 * x + Math.sqrt(1 - 0.37 ** 2) * sd * gauss(r);
    let v = (rate * day) / 7 + x;
    v += 0.175 * Math.cos((2 * Math.PI * ((day + offset) % 7)) / 7);
    v += monthly * Math.sin((2 * Math.PI * (day + phase)) / 28);
    if (day >= holiday)
      v += 1.35 * Math.min(1, (day - holiday + 1) / 7) * Math.exp(-Math.max(0, day - holiday - 7) / 14);
    if (r() < 0.01) v += 1.2;
    const often = pattern === 'daily' ? 0.93 : pattern === 'some' ? 0.5 : 0.6;
    if (r() < often && !(day >= gap && day < gap + 16)) out.push({ day, kg: tenth(kg * (1 + v / 100)) });
  }
  return out;
};

/** Carried-over water, heavy weekends, a short monthly step, weighing in streaks. */
export const second: Generator = (seed, { kg, rate, days, pattern, rough }) => {
  const r = rng(seed ^ 0x5bd1e995);
  const sd = rough ? 0.78 : 0.54;
  const flat = () => (r() + r() + r() + r() - 2) * Math.sqrt(3);
  const weekend = Math.floor(r() * 7);
  const month = Math.floor(r() * 28);
  const step = rough || r() < 0.5 ? 0.6 : 0;
  const holiday = rough || r() < 0.5 ? 35 + Math.floor(r() * 120) : -999;
  const gap = pattern === 'gappy' ? 30 + Math.floor(r() * 100) : -999;
  const out: Reading[] = [];
  let water = flat();
  let weighing = true;
  for (let day = 0; day < days; day++) {
    const before = water;
    water = flat();
    let v = (rate * day) / 7 + (sd * (water + 0.45 * before)) / Math.sqrt(1 + 0.45 ** 2);
    const inWeek = (day + weekend) % 7;
    v += inWeek < 2 ? 0.25 : inWeek === 2 ? 0.1 : -0.15;
    if ((day + month) % 28 < 6) v += step - (step * 6) / 28;
    const since = day - holiday;
    if (since >= 0) v += 1.35 * (since < 10 ? since / 10 : Math.max(0, 1 - (since - 10) / 30));
    if (r() < 0.01) v += r() < 0.5 ? 1.5 : -1.5;
    const stay = pattern === 'daily' ? 0.95 : pattern === 'some' ? 0.6 : 0.75;
    const start = pattern === 'daily' ? 0.8 : pattern === 'some' ? 0.4 : 0.5;
    weighing = r() < (weighing ? stay : start);
    if (weighing && !(day >= gap && day < gap + 16)) out.push({ day, kg: tenth(kg * (1 + v / 100)) });
  }
  return out;
};

export const illness = (series: Reading[], from: number): Reading[] =>
  series.map((p) => {
    const k = p.day - from;
    const share = k < 0 ? 0 : k < 10 ? (-3 * k) / 10 : -3 * Math.exp(-(k - 10) / 12);
    return { ...p, kg: tenth(p.kg * (1 + share / 100)) };
  });

export const newScale = (series: Reading[], from: number, by: number): Reading[] =>
  series.map((p) => (p.day >= from ? { ...p, kg: tenth(p.kg + by) } : p));
