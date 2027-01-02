// One category page of Aldi Nord's range: the prices the shop publishes itself. Only
// the price that holds outside offers and seasons is taken. Pure.
import type { ShopPrice } from '../../src/domain/types.ts';
import { drainedGrams, isDeal, readBase } from './aldi.ts';
import { findHints, readFat } from './hints.ts';
import {
  cleanText,
  decodeText,
  idOf,
  isObject,
  list,
  MOST_PAGE,
  object,
  parseData,
  ReadError,
  textBudget,
  textOf,
  type Json,
} from './offer.ts';
import { resolvePack, type Base, type Pack } from './pack.ts';

export type RangeProduct = Omit<ShopPrice, 'id' | 'chain' | 'seenOn'>;

export interface RangeResult {
  products: RangeProduct[];
  seen: number; // article numbers on the page
  seasonal: number; // goods of a season
  offerOnly: number; // an offer or a few days only, without the price that holds otherwise
  noPrice: number;
  noPack: number; // of the products
  baseChecked: number; // the printed base price could be checked against the text's pack
  baseAgreed: number;
  badItems: number; // also what the page counts and does not carry
}

// the real pages hold some 130 products at most
const MOST_HITS = 1_000;
// a price that holds for fewer days is not the usual one
const FEWEST_DAYS = 28;
const SEASON = /wintersortiment|sommersortiment|weihnacht|ostern|silvester/i;

export const readRange = (html: string): RangeResult => read(html, hits);

/** A single product's page, for what stands on no category page. */
export const readProductPage = (html: string): RangeResult => read(html, product);

function read(html: string, find: (html: string, result: RangeResult) => unknown[]): RangeResult {
  const result: RangeResult = {
    products: [],
    seen: 0,
    seasonal: 0,
    offerOnly: 0,
    noPrice: 0,
    noPack: 0,
    baseChecked: 0,
    baseAgreed: 0,
    badItems: 0,
  };
  const count = textBudget();
  const done = new Set<string>();
  for (const hit of find(html, result)) {
    const articleNo = isObject(hit) ? idOf(hit.objectID) : '';
    if (!isObject(hit) || !/^[A-Za-z0-9-]{1,20}$/.test(articleNo)) {
      result.badItems++;
      continue;
    }
    if (done.has(articleNo) || hit.isAvailable !== true || hit.isRecall === true) continue;
    done.add(articleNo);
    result.seen++;
    if (isSeasonal(hit)) {
      result.seasonal++;
      continue;
    }

    const current = isObject(hit.currentPrice) ? hit.currentPrice : {};
    const promotions = Array.isArray(hit.promotionPrices) ? hit.promotionPrices : [];
    const offer = promotions.length > 0 || hit.isComingSoon === true || isShortOrLabelled(current);
    const shown = cents(current.priceValue);
    // "UVP" and other labels mean a price that is not the shop's own
    const strike = isObject(current.strikePrice) ? current.strikePrice : {};
    const old = strike.strikePriceLabel || current.strikePriceLabel ? null : cents(strike.strikePriceValue);
    if (offer && (old === null || shown === null || old <= shown)) {
      result.offerOnly++;
      continue;
    }
    const priceCents = offer ? old! : shown;
    if (priceCents === null || shown === null) {
      result.noPrice++;
      continue;
    }

    const name = cleanText(hit.name) ?? '';
    const maker = cleanText(hit.brandName) ?? '';
    // "BIO" and "GUT BIO" stand where the maker does and say that it is organic
    const organic = /^(gut )?bio$/i.test(maker);
    const title = organic && name && !/(?<!\p{L})bio(?!\p{L})/iu.test(name) ? `Bio ${name}` : name;
    const brand = organic ? '' : maker;
    const packText = cleanText(hit.salesUnit) ?? '';
    if (!title || isDeal(current.priceTagLabels)) {
      result.badItems++;
      continue;
    }
    const drained = hit.isDrainedWeight === true ? drainedGrams(hit) : undefined;
    // the base price belongs to the price shown, also where the older one is taken
    const base = readBase(current.basePrice);
    const size = resolvePack({
      text: packText,
      priceCents: shown,
      packCount: 1,
      base,
      ...(drained ? { drainedGrams: drained } : {}),
    });
    const short = decodeText(hit.shortDescription);
    const long = decodeText(hit.longDescription);
    count(short);
    count(long);
    const hints = new Set(findHints([title, short ?? '', long ?? '', packText]));
    if (hit.isFreezing === true) hints.add('frozen');
    const fat = short === null || long === null ? undefined : readFat(title, [brand, short, long]);
    if (!drained && size.compared) {
      result.baseChecked++;
      if (size.agreed) result.baseAgreed++;
    }
    // the shop's drained weight needs no proof; where the text gives no weight, the price per kg does
    const pack = drained
      ? grams(drained)
      : ((drained === null ? null : size.pack) ?? (namesWeight(packText) ? null : weighed(shown, base)));
    if (!pack) result.noPack++;
    result.products.push({
      articleNo,
      title,
      ...(brand ? { brand } : {}),
      priceCents,
      pack,
      packCount: 1,
      packText,
      hints: [...hints].sort(),
      ...(fat === undefined ? {} : { fatPercent: fat }),
    });
  }
  return result;
}

function pageProps(html: string): Json {
  if (html.length > MOST_PAGE) throw new ReadError('noData');
  const marker = html.indexOf('id="__NEXT_DATA__"');
  const start = marker < 0 ? -1 : html.indexOf('>', marker);
  const end = start < 0 ? -1 : html.indexOf('</script>', start);
  if (end < 0) throw new ReadError('noData');
  const data = object(parseData(html.slice(start + 1, end)));
  return object(object(data.props).pageProps);
}

function product(html: string): unknown[] {
  const calls = list(parseData(textOf(pageProps(html).apiData)));
  const entry = calls.find((e) => Array.isArray(e) && e[0] === 'PRODUCT_DETAIL_GET');
  const found = list(object(object(list(entry)[1]).res).products);
  if (found.length > 1) throw new ReadError('noData');
  return found;
}

function hits(html: string, result: RangeResult): unknown[] {
  const state = object(pageProps(html).algoliaState);
  const found: unknown[] = [];
  for (const index of Object.values(object(state.initialResults))) {
    const first = object(list(object(index).results)[0]);
    const page = list(first.hits);
    if (found.length + page.length > MOST_HITS) throw new ReadError('noData');
    for (const hit of page) found.push(hit);
    const named = typeof first.nbHits === 'number' ? first.nbHits : page.length;
    result.badItems += Math.max(0, Math.min(MOST_HITS, Math.round(named) - page.length));
  }
  return found;
}

function isSeasonal(hit: Json): boolean {
  const levels = isObject(hit.hierarchicalCategories) ? Object.values(hit.hierarchicalCategories) : [];
  const ids = Array.isArray(hit.categoryIDs) ? hit.categoryIDs : [];
  return [...levels.flat(), ...ids].some((name) => SEASON.test(textOf(name).slice(0, 200)));
}

function isShortOrLabelled(current: Json): boolean {
  const labels = isObject(current.priceTagLabels) ? current.priceTagLabels : {};
  if (textOf(labels.promoText1) || textOf(labels.promoText2)) return true;
  const { validFrom, validUntil } = current;
  return (
    typeof validFrom === 'number' &&
    typeof validUntil === 'number' &&
    validUntil - validFrom < FEWEST_DAYS * 86_400
  );
}

const grams = (amount: number): Pack => ({ amount, unit: 'g', loose: false });

// What the text says about the content is believed or nothing is. A volume of a jar or
// tin is what it holds with the liquid, so there the price per kg may weigh.
const WEIGHT = /\d[\s-]*(?:kg|g)(?![\p{L}])/iu;
const VOLUME = /\d[\s-]*(?:ml|cl|l|liter)(?![\p{L}])/iu;
const TIN = /(?:glas|dose)(?![\p{L}])/iu;
const namesWeight = (text: string) => WEIGHT.test(text) || (VOLUME.test(text) && !TIN.test(text));

/** What the price weighs, by the one price per kg beside it; of a tin that is what is drained. */
function weighed(priceCents: number, base: Base | null): Pack | null {
  if (base?.unit !== 'g' || base.low !== base.high) return null;
  const amount = (priceCents / base.low) * 10;
  if (!(amount >= 5 && amount <= 50_000)) return null;
  return grams(amount < 50 ? Math.round(amount * 2) / 2 : Math.round(amount / 5) * 5);
}

// null: none, or none a shop asks
function cents(value: unknown): number | null {
  if (typeof value !== 'number') return null;
  const result = Math.round(value * 100);
  return result >= 1 && result <= 50_000 ? result : null;
}
