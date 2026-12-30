import { formatNumber } from './format.ts';
import { getLang, isolate, type Lang } from './lang.ts';

export type Params = Record<string, string | number>;
export type Dictionary = Partial<Record<string, string>>;

/** English is complete; a key another language lacks is shown in English. */
export function createTranslator(english: Dictionary, others: Partial<Record<Lang, Dictionary>>) {
  const find = (key: string) => others[getLang()]?.[key] ?? english[key];

  const fill = (text: string, params: Params = {}) =>
    text.replace(/\{(\w+)\}/g, (mark, name: string) => {
      const value = params[name];
      if (value === undefined) return mark;
      return typeof value === 'number' ? formatNumber(value) : isolate(value);
    });

  return {
    t: (key: string, params?: Params) => fill(find(key) ?? key, params),
    tn: (base: string, count: number, params?: Params) => {
      const form = new Intl.PluralRules(getLang()).select(count);
      const text = find(`${base}.${form}`) ?? find(`${base}.other`) ?? base;
      return fill(text, { count, ...params });
    },
  };
}
