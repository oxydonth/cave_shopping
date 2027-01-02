// One of Aldi Nord's two offer pages: this week or the preview. Pure.
import type { DateStr } from '../../src/domain/types.ts';
import { isFood, isFoodSection } from './food.ts';
import { findHints, readFat } from './hints.ts';
import {
  addOffers,
  calendarWeek,
  cleanText,
  decodeText,
  emptyResult,
  isDate,
  isObject,
  isSound,
  list,
  object,
  offerId,
  parseData,
  ReadError,
  textOf,
  textBudget,
  idOf,
  MOST,
  MOST_PAGE,
  type Found,
  type Json,
  type ReadResult,
} from './offer.ts';
import { resolvePack, type Base, type Pack } from './pack.ts';

const CHAIN = 'aldi-nord';
// the real pages place some 300 products
const MOST_PLACES = 5_000;

interface Product {
  title: string;
  brand: string;
  packText: string;
  promotion: Json;
  // null: without a price that is read
  sale: {
    priceCents: number;
    usual: number | null;
    pack: Pack | null;
    compared: boolean;
    agreed: boolean;
    hints: string[];
    fat: number | undefined;
  } | null;
}

interface Place {
  id: string;
  section: string;
  start: unknown; // the dates of the day the section stands on
  end: unknown;
}

export function readAldi(html: string, week: 'current' | 'next', today: DateStr): ReadResult {
  const { products, places, blocks, dropped } = entries(html, week);
  const result = emptyResult();
  result.badItems = dropped;
  result.emptyFood = blocks.filter(
    (block) => isFoodSection(CHAIN, block.title) && !block.ids.some((id) => isObject(products[id])),
  ).length;
  const { monday } = calendarWeek(today);
  const found: Found[] = [];
  const seen = new Set<string>();

  // a product can stand on several days; on one day it has one offer
  const sections = new Map<string, string[]>();
  for (const { id, section } of places) {
    const known = sections.get(id);
    if (known) known.push(section);
    else sections.set(id, [section]);
  }
  const count = textBudget();
  // a product is read once, however often it is placed
  const read = new Map<string, Product | null>();
  const days = new Set<string>();

  function readProduct(id: string): Product | null {
    const data = products[id];
    // blocks name products that do not exist
    if (!isObject(data) || data.isRecall === true || data.isAvailable !== true) return null;
    seen.add(id);
    const title = cleanText(data.name) ?? '';
    const brand = cleanText(data.brandName) ?? '';
    const packText = cleanText(data.salesUnit) ?? '';
    const promotions = Array.isArray(data.promotionPrices) ? data.promotionPrices : [];
    const promotion = isObject(promotions[0]) ? promotions[0] : {};
    const current = isObject(data.currentPrice) ? data.currentPrice : {};
    const base = readBase(promotion.basePrice ?? current.basePrice);
    if (!isFood(CHAIN, sections.get(id)!, { title: `${brand} ${title}`, packText, base })) return null;
    result.food++;
    const product = { title, brand, packText, promotion };

    const raw = promotion.priceValue;
    // two promotions would need a rule to choose between them
    if (promotions.length > 1 || raw === undefined || raw === null || raw === 0) {
      result.noPrice++;
      return { ...product, sale: null };
    }
    if (isDeal(promotion.priceTagLabels)) {
      result.unreadDeals++;
      return { ...product, sale: null };
    }
    const priceCents = typeof raw === 'number' ? Math.round(raw * 100) : NaN;
    const drained = data.isDrainedWeight === true ? drainedGrams(data) : undefined;
    const size = resolvePack({
      text: packText,
      priceCents,
      packCount: 1,
      base,
      ...(drained ? { drainedGrams: drained } : {}),
    });
    const short = decodeText(data.shortDescription);
    const long = decodeText(data.longDescription);
    count(short);
    count(long);
    const hints = new Set(findHints([title, short ?? '', long ?? '', packText]));
    if (data.isFreezing === true) hints.add('frozen');
    // a description that is left out could say otherwise about the fat
    const fat = short === null || long === null ? undefined : readFat(title, [brand, short, long]);
    const sale = {
      priceCents,
      usual: usualCents(promotion),
      // a drained weight that is not one number of grams: the pack is not known
      pack: drained === null ? null : size.pack,
      compared: size.compared,
      agreed: size.agreed,
      hints: [...hints].sort(),
      fat,
    };
    return { ...product, sale };
  }

  for (const place of places) {
    // a second section of the same day gives the same offer
    const key = JSON.stringify([place.id, place.start, place.end]);
    if (days.has(key)) continue;
    days.add(key);
    let product = read.get(place.id);
    if (product === undefined) read.set(place.id, (product = readProduct(place.id)));
    if (!product) continue;
    const { title, brand, packText, sale } = product;

    const dates = readDates(product.promotion, place);
    if (!title || dates === null) {
      result.badItems++;
      continue;
    }
    if (dates.to < monday || !sale) continue; // over before this week, or without a price

    const { priceCents, usual, fat } = sale;
    const articleNo = place.id;
    const offer = {
      id: offerId(CHAIN, articleNo, dates.from, 'none'),
      chain: CHAIN,
      title,
      ...(brand ? { brand } : {}),
      priceCents,
      usualCents: usual !== null && usual > priceCents ? usual : null,
      pack: sale.pack,
      packCount: 1,
      packText,
      articleNo,
      hints: sale.hints,
      ...(fat === undefined ? {} : { fatPercent: fat }),
      validFrom: dates.from,
      validTo: dates.to,
      validToAssumed: dates.assumed,
      condition: 'none' as const,
    };
    if (isSound(offer)) found.push({ offer, compared: sale.compared, agreed: sale.agreed });
    else result.badItems++;
  }

  result.seen = seen.size;
  addOffers(result, found);
  return result;
}

function entries(
  html: string,
  week: 'current' | 'next',
): { products: Json; places: Place[]; blocks: { title: string; ids: string[] }[]; dropped: number } {
  if (html.length > MOST_PAGE) throw new ReadError('noData');
  const marker = html.indexOf('id="__NEXT_DATA__"');
  const start = marker < 0 ? -1 : html.indexOf('>', marker);
  const end = start < 0 ? -1 : html.indexOf('</script>', start);
  if (end < 0) throw new ReadError('noData');
  const data = object(parseData(html.slice(start + 1, end)));
  const apiData = object(object(data.props).pageProps).apiData;
  const entry = list(parseData(textOf(apiData))).find((e) => Array.isArray(e) && e[0] === 'OFFER_GET');
  const answer = object(list(entry)[1]);
  if (object(answer.req).week !== week) throw new ReadError('wrongWeek');
  const res = object(answer.res);

  const places: Place[] = [];
  const blocks: { title: string; ids: string[] }[] = [];
  let dropped = 0; // section names and article numbers that are too long
  for (const day of list(res.categories)) {
    const { content, startDate, endDate } = object(day);
    const first = isDate(startDate) ? startDate : undefined;
    const last = isDate(endDate) ? endDate : undefined;
    for (const block of list(content)) {
      const { title, productIds } = object(block);
      const named = (Array.isArray(productIds) ? productIds : []).map(textOf); // banners have none
      if (places.length + named.length > MOST_PLACES) throw new ReadError('noData');
      const ids = named.map(idOf);
      dropped += ids.filter((id, i) => id !== named[i]).length;
      let section = textOf(title);
      if (section.length > MOST.line) {
        section = '';
        dropped++;
      }
      blocks.push({ title: section, ids });
      for (const id of ids) places.push({ id, section, start: first, end: last });
    }
  }
  return { products: object(res.algoliaDataMap), places, blocks, dropped };
}

// The later start and the earlier end of product and section: they often disagree,
// and nothing says which is right.
function readDates(promotion: Json, day: Place): { from: DateStr; to: DateStr; assumed: boolean } | null {
  const starts = [promotion.validFromLocalDate, day.start].filter(isDate).sort();
  const from = starts.at(-1);
  if (!from) return null;
  const ends = [promotion.validUntilLocalDate, day.end].filter(isDate).sort();
  // with one of the two ends missing the other may be days too late: only the first day is certain
  if (ends.length < 2) return { from, to: from, assumed: true };
  return { from, to: ends[0]!, assumed: false };
}

// a crossed-out price counts only without a label: "UVP" and others are not the shop's own
function usualCents(promotion: Json): number | null {
  const strike = promotion.strikePrice;
  if (!isObject(strike) || strike.strikePriceLabel || promotion.strikePriceLabel) return null;
  const value = strike.strikePriceValue;
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 100) : null;
}

// no such deal was seen; one that appears is not read, so it is not priced as a single pack
export function isDeal(labels: unknown): boolean {
  if (!isObject(labels)) return false;
  return Object.values(labels).some((value) => {
    const text = textOf(value);
    // too long to be a label as known: not understood
    if (text.length > MOST.line) return true;
    return /\d\s*(?:für|\+)\s*\d|gratis|nimm \d|kaufe|\bab \d+ (?:st|stück|packg|fl)|\bapp\b|\bkarte\b/i.test(
      text,
    );
  });
}

// null: drained, but not one weight in grams, such as "g, 550 g oder 615 g"
export function drainedGrams(data: Json): number | null {
  const value = data.drainedWeightValue;
  return data.drainedWeightUnit === 'g' && typeof value === 'number' && value >= 1 ? value : null;
}

/** The printed price per kg or litre; several varieties give a range. */
export function readBase(value: unknown): Base | null {
  const found: { unit: Base['unit']; price: number }[] = [];
  for (const entry of Array.isArray(value) ? value : []) {
    if (!isObject(entry) || typeof entry.basePriceValue !== 'number' || !(entry.basePriceValue > 0)) continue;
    const scale = textOf(entry.basePriceScale);
    if (scale === 'kg' || scale === 'kg (ATG)') found.push({ unit: 'g', price: entry.basePriceValue });
    else if (scale === 'Liter' || scale === 'l') found.push({ unit: 'ml', price: entry.basePriceValue });
  }
  const unit = found[0]?.unit;
  if (!unit || found.some((f) => f.unit !== unit)) return null;
  const prices = found.map((f) => f.price);
  return { unit, low: Math.min(...prices), high: Math.max(...prices) };
}
