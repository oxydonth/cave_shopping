import { useSyncExternalStore } from 'react';

export type Lang = 'en' | 'de' | 'fa';

const KEY = 'cave_shopping:lang';
// The languages whose texts are released: only these are picked from the phone, so
// that English text is never announced or formatted as another language. Step 1 of
// WP14 takes this list from released.ts.
const FROM_PHONE: readonly Lang[] = ['en'];

let current: Lang | undefined;
const listeners = new Set<() => void>();

const isLang = (value: unknown): value is Lang => value === 'en' || value === 'de' || value === 'fa';

/** Storage can be missing (Node, workers) or blocked, which throws. */
function stored(): Lang | undefined {
  try {
    const value = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    return isLang(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function fromPhone(): Lang | undefined {
  // Node has `navigator.languages` too; only a page follows it.
  if (typeof document === 'undefined') return undefined;
  for (const tag of navigator.languages) {
    const base = tag.split('-')[0]!.toLowerCase();
    const match = FROM_PHONE.find((lang) => lang === base);
    if (match) return match;
  }
  return undefined;
}

export function getLang(): Lang {
  return (current ??= stored() ?? fromPhone() ?? 'en');
}

export function setLang(lang: Lang): void {
  current = lang;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, lang);
  } catch {
    // The choice then lasts until the app is closed.
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLang(): Lang {
  return useSyncExternalStore(subscribe, getLang, getLang);
}

/** Keeps a name in its own direction inside a sentence of another. */
export function isolate(s: string): string {
  return `\u2068${s}\u2069`;
}
