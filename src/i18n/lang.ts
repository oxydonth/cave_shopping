// Stand-in until WP14's early pull request.
export type Lang = 'en' | 'de' | 'fa';

export function getLang(): Lang {
  return 'en';
}

export const setLang: (lang: Lang) => void = () => {};

export function useLang(): Lang {
  return getLang();
}

export function isolate(s: string): string {
  return `\u2068${s}\u2069`;
}
