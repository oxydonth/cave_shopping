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
  type Found,
  type Json,
  type ReadResult,
} from './offer.ts';
import { resolvePack, type Base } from './pack.ts';

const CHAIN = 'aldi-nord';
// the real pages place some 300 products
const MOST_PLACES = 5_000;

interface Place {
  id: string;
  section: string;
  start: unknown; // the dates of the day the section stands on
  end: unknown;
}

export function readAldi(html: string, week: 'current' | 'next', today: DateStr): ReadResult {
  const { products, places, blocks } = entries(html, week);
  const result = emptyResult();
  result.emptyFood = blocks.filter(
    (block) => isFoodSection(CHAIN, block.title) && !block.ids.some((id) => isObject(products[id])),
  ).length;
  const { monday } = calendarWeek(today);
  const found: Found[] = [];
  const seen = new Set<string>();
  const counted = new Set<string>();

  // a product can stand on several days; on one day it has one offer
  const sections = new Map<string, string[]>();
  for (const { id, section } of places) {
    const known = sections.get(id);
    if (known) known.push(section);
    else sections.set(id, [section]);
  }
  // the texts of a product are read once, however often it is placed
  const words = new Map<string, { hints: string[]; fat: number | undefined }>();
  const days = new Set<string>();

  for (const place of places) {
    // a second section of the same day gives the same offer
    const key = JSON.stringify([place.id, place.start, place.end]);
    if (days.has(key)) continue;
    days.add(key);
    const data = products[place.id];
    // blocks name products that do not exist
    if (!isObject(data) || data.isRecall === true || data.isAvailable !== true) continue;
    const title = cleanText(data.name);
    const brand = cleanText(data.brandName);
    const packText = cleanText(data.salesUnit);
    const promotions = Array.isArray(data.promotionPrices) ? data.promotionPrices : [];
    const promotion = isObject(promotions[0]) ? promotions[0] : {};
    const current = isObject(data.currentPrice) ? data.currentPrice : {};
    const base = readBase(promotion.basePrice ?? current.basePrice);
    const first = !seen.has(place.id);
    seen.add(place.id);
    if (!isFood(CHAIN, sections.get(place.id)!, { title: `${brand} ${title}`, packText, base })) continue;
    if (!counted.has(place.id)) result.food++;
    counted.add(place.id);

    const dates = readDates(promotion, place);
    if (!title || dates === null) {
      result.badItems++;
      continue;
    }
    if (dates.to < monday) continue; // over before this week

    const raw = promotion.priceValue;
    // two promotions would need a rule to choose between them
    if (promotions.length > 1 || raw === undefined || raw === null || raw === 0) {
      if (first) result.noPrice++;
      continue;
    }
    if (isDeal(promotion.priceTagLabels)) {
      if (first) result.unreadDeals++;
      continue;
    }
    const priceCents = typeof raw === 'number' ? Math.round(raw * 100) : NaN;
    const usual = usualCents(promotion);

    const drained = data.isDrainedWeight === true ? drainedGrams(data) : undefined;
    const size = resolvePack({
      text: packText,
      priceCents,
      packCount: 1,
      base,
      ...(drained ? { drainedGrams: drained } : {}),
    });
    let read = words.get(place.id);
    if (!read) {
      const short = decodeText(data.shortDescription);
      const long = decodeText(data.longDescription);
      const hints = new Set(findHints([title, short, long, packText]));
      if (data.isFreezing === true) hints.add('frozen');
      read = { hints: [...hints].sort(), fat: readFat(title, [brand, short, long]) };
      words.set(place.id, read);
    }
    const { fat } = read;
    const articleNo = place.id;
    const offer = {
      id: offerId(CHAIN, articleNo, dates.from, 'none'),
      chain: CHAIN,
      title,
      ...(brand ? { brand } : {}),
      priceCents,
      usualCents: usual !== null && usual > priceCents ? usual : null,
      // a drained weight that is not one number of grams: the pack is not known
      pack: drained === null ? null : size.pack,
      packCount: 1,
      packText,
      articleNo,
      hints: read.hints,
      ...(fat === undefined ? {} : { fatPercent: fat }),
      validFrom: dates.from,
      validTo: dates.to,
      validToAssumed: dates.assumed,
      condition: 'none' as const,
    };
    if (isSound(offer)) found.push({ offer, compared: size.compared, agreed: size.agreed });
    else result.badItems++;
  }

  result.seen = seen.size;
  addOffers(result, found);
  return result;
}

function entries(
  html: string,
  week: 'current' | 'next',
): { products: Json; places: Place[]; blocks: { title: string; ids: string[] }[] } {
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
  for (const day of list(res.categories)) {
    const { content, startDate: first, endDate: last } = object(day);
    for (const block of list(content)) {
      const { title, productIds } = object(block);
      const ids = (Array.isArray(productIds) ? productIds : []).map(textOf); // banners have none
      blocks.push({ title: textOf(title), ids });
      if (places.length + ids.length > MOST_PLACES) throw new ReadError('noData');
      for (const id of ids) places.push({ id, section: textOf(title), start: first, end: last });
    }
  }
  return { products: object(res.algoliaDataMap), places, blocks };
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
function isDeal(labels: unknown): boolean {
  if (!isObject(labels)) return false;
  return Object.values(labels).some((value) => {
    const text = textOf(value);
    // too long to be a label as known: not understood
    if (text.length > 200) return true;
    return /\d\s*(?:für|\+)\s*\d|gratis|nimm \d|kaufe|\bab \d+ (?:st|stück|packg|fl)|\bapp\b|\bkarte\b/i.test(
      text,
    );
  });
}

// null: drained, but not one weight in grams, such as "g, 550 g oder 615 g"
function drainedGrams(data: Json): number | null {
  const value = data.drainedWeightValue;
  return data.drainedWeightUnit === 'g' && typeof value === 'number' && value >= 1 ? value : null;
}

/** The printed price per kg or litre; several varieties give a range. */
function readBase(value: unknown): Base | null {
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
