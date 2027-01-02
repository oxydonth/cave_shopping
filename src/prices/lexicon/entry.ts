// How the entries are written: words separated by spaces, phrases by "|".
// A head names the product at the end of a word; only the listed prefixes may
// stand before it in the same word.
import type { LexiconEntry } from '../../domain/types.ts';

interface Rest {
  prefixes?: string;
  phrases?: string;
  refuse?: string;
  needs?: string;
  complements?: string;
  loose?: true;
  alsoWith?: LexiconEntry['alsoWith'];
  pieceGrams?: Record<string, number>;
}

const words = (text = '') => text.split(/\s+/).filter(Boolean);
const phrases = (text = '') => text.split('|').filter(Boolean);

export function entry(
  id: string,
  state: LexiconEntry['state'],
  sold: string,
  heads: string,
  rest: Rest = {},
): LexiconEntry {
  return {
    id,
    heads: words(heads),
    prefixes: words(rest.prefixes),
    ...(rest.phrases ? { phrases: phrases(rest.phrases) } : {}),
    ...(rest.refuse ? { refuse: words(rest.refuse) } : {}),
    ...(rest.needs ? { needs: words(rest.needs) } : {}),
    ...(rest.complements ? { complements: phrases(rest.complements) } : {}),
    ...(rest.loose ? { loose: true as const } : {}),
    ...(rest.alsoWith ? { alsoWith: rest.alsoWith } : {}),
    ...(rest.pieceGrams ? { pieceGrams: rest.pieceGrams } : {}),
    state,
    sold: words(sold) as LexiconEntry['sold'],
  };
}
