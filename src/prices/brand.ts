// For a reader whose shop gives brand and product in one line and writes the
// brand in capitals. Without the split almost nothing is certain (match.ts).

// capitals, or a mark or digit between them; at least two capital letters
const CAPITALS = /^(?=(?:.*\p{Lu}){2})[^\p{Ll}]+$/u;
// written in capitals and no brand: the matcher reads these
const NOT_A_BRAND = /^(BIO|TK|XXL|XL)$/;

/** The words in capitals in front of the product. A title all in capitals stays whole. */
export function splitBrand(line: string): { brand?: string; title: string } {
  const words = line.split(/\s+/).filter(Boolean);
  let end = 0;
  while (end < words.length && CAPITALS.test(words[end]!) && !NOT_A_BRAND.test(words[end]!)) end++;
  if (end === 0 || end === words.length) return { title: words.join(' ') };
  return { brand: words.slice(0, end).join(' '), title: words.slice(end).join(' ') };
}
