// Stand-in until WP14's early pull request.
import { getLang, type Lang } from './lang.ts';

const locales: Record<Lang, string> = { en: 'en-GB', de: 'de-DE', fa: 'fa-IR-u-nu-arabext' };

export function formatNumber(n: number, o?: { maxDecimals?: number; signed?: boolean }): string {
  return new Intl.NumberFormat(locales[getLang()], {
    maximumFractionDigits: o?.maxDecimals,
    signDisplay: o?.signed ? 'exceptZero' : 'auto',
  }).format(n);
}
