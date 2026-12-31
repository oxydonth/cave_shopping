// All display formatting, in the language of getLang().
import type { DateStr } from '../domain/types.ts';
import { ambiguity } from './digits.ts';
import { getLang, type Lang } from './lang.ts';

export * from './digits.ts';

// en-GB, since en-DE mixes "€1.29" with "1,5". Persian keeps the Gregorian
// calendar: offers, use-by dates and the planned week are Gregorian.
const LOCALES: Record<Lang, string> = {
  en: 'en-GB',
  de: 'de-DE',
  fa: 'fa-IR-u-ca-gregory-nu-arabext',
};

type Unit = 'gram' | 'kilogram' | 'milliliter' | 'liter' | 'minute' | 'kilocalorie';

// Persian takes its unit words from Intl, which has none for kilocalories.
const UNITS: Record<'en' | 'de', Record<Unit, string>> = {
  en: { gram: 'g', kilogram: 'kg', milliliter: 'ml', liter: 'l', minute: 'min', kilocalorie: 'kcal' },
  de: { gram: 'g', kilogram: 'kg', milliliter: 'ml', liter: 'l', minute: 'Min.', kilocalorie: 'kcal' },
};

const numbers = (options: Intl.NumberFormatOptions) =>
  new Intl.NumberFormat(LOCALES[getLang()], { signDisplay: 'negative', ...options });

/** At most three decimals unless `maxDecimals` says otherwise. */
export function formatNumber(n: number, o?: { maxDecimals?: number; signed?: boolean }): string {
  return numbers({
    maximumFractionDigits: o?.maxDecimals,
    signDisplay: o?.signed ? 'exceptZero' : 'negative',
  }).format(n);
}

/** For the value of a number field: no grouping, and `parseNumber` reads it back. */
export function formatForInput(n: number): string {
  const format = numbers({ useGrouping: false, maximumFractionDigits: 6 });
  const text = format.format(n);
  // "1,125" would be asked about; "1,1250" is clear.
  return ambiguity(text) ? text + format.format(0) : text;
}

export function formatMoney(cents: number, o?: { signed?: boolean }): string {
  return numbers({
    style: 'currency',
    currency: 'EUR',
    signDisplay: o?.signed ? 'exceptZero' : 'negative',
  }).format(cents / 100);
}

const DATES = {
  long: { day: 'numeric', month: 'long', year: 'numeric' }, // 31 December 2026
  day: { day: 'numeric', month: 'long' }, // 31 December
  weekday: { weekday: 'long' }, // Thursday
  weekdayNarrow: { weekday: 'narrow' }, // T
  month: { month: 'long', year: 'numeric' }, // December 2026
} satisfies Record<string, Intl.DateTimeFormatOptions>;

export function formatDate(d: DateStr, style: keyof typeof DATES): string {
  // A YYYY-MM-DD string is read as midnight UTC, and shown in UTC.
  return new Intl.DateTimeFormat(LOCALES[getLang()], { ...DATES[style], timeZone: 'UTC' }).format(
    new Date(d),
  );
}

/** Hours and minutes of an ISO instant, in Europe/Berlin. */
export function formatTime(instant: string): string {
  return new Intl.DateTimeFormat(LOCALES[getLang()], {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Europe/Berlin',
  }).format(new Date(instant));
}

function measure(n: number, unit: Unit, options: Intl.NumberFormatOptions = {}): string {
  const lang = getLang();
  if (lang === 'fa' && unit !== 'kilocalorie') {
    return numbers({ ...options, style: 'unit', unit }).format(n);
  }
  // A no-break space keeps number and unit on one line.
  return `${numbers(options).format(n)}\u00a0${UNITS[lang === 'fa' ? 'en' : lang][unit]}`;
}

/** Whole small units, or from 1000 on the large one if asked for. */
function amount(n: number, small: Unit, large: Unit | undefined): string {
  const whole = Math.round(n);
  return large && Math.abs(whole) >= 1000
    ? measure(whole / 1000, large, { maximumFractionDigits: 3 })
    : measure(whole, small, { useGrouping: 'min2' });
}

const UNDER: Record<Lang, string> = { en: 'under', de: 'unter', fa: 'کمتر از' };

/** Small spices do not show as "0 g": "under 1 g", and up to 5 g in half grams. */
export function formatWeight(grams: number, o?: { kg?: boolean }): string {
  if (grams > 0 && grams < 1) return `${UNDER[getLang()]}\u00a0${measure(1, 'gram')}`;
  if (grams >= 1 && grams <= 5) return measure(Math.round(grams * 2) / 2, 'gram');
  return amount(grams, 'gram', o?.kg ? 'kilogram' : undefined);
}

export function formatVolume(ml: number, o?: { l?: boolean }): string {
  return amount(ml, 'milliliter', o?.l ? 'liter' : undefined);
}

export function formatPack(count: number, grams: number): string {
  return `${formatNumber(count)}\u00a0× ${formatWeight(grams, { kg: true })}`;
}

export function formatKilograms(kg: number, maxDecimals = 1): string {
  return measure(kg, 'kilogram', { maximumFractionDigits: maxDecimals });
}

export function formatMinutes(n: number): string {
  return measure(n, 'minute', { maximumFractionDigits: 0 });
}

export function formatKcal(kcal: number): string {
  return measure(kcal, 'kilocalorie', { maximumFractionDigits: 0 });
}

/** 0.25 is 25%. */
export function formatPercent(ratio: number): string {
  return numbers({ style: 'percent' }).format(ratio);
}
