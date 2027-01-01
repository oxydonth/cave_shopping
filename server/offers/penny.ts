// The offers page of Penny: one OfferCatalog per section in JSON-LD blocks, this
// week and the next. The page is read without a chosen store. Pure.
import { createHash } from 'node:crypto';
import type { DateStr, Offer } from '../../src/domain/types.ts';
import { splitBrand } from '../../src/prices/brand.ts';
import { isFood, isFoodSection } from './food.ts';
import { findHints, readFat } from './hints.ts';
import {
  addOffers,
  calendarWeek,
  cleanText,
  emptyResult,
  isDate,
  isObject,
  isSound,
  list,
  MOST,
  MOST_PAGE,
  offerId,
  parseData,
  ReadError,
  textOf,
  type Found,
  type Json,
  type ReadResult,
} from './offer.ts';
import { parseBase, resolvePack } from './pack.ts';

const CHAIN = 'penny';
// the saved page has some 400 offers
const MOST_ENTRIES = 5_000;
const MOST_ADDRESS = 300; // characters of a product's address
const MOST_PRICE = 20; // characters of a price as text

interface Entry {
  product: Json;
  offer: Json;
  slug: string;
  read: string; // what a repeat must not change
  sections: string[];
  differs: boolean;
}

export function readPenny(html: string, today: DateStr): ReadResult {
  const result = emptyResult();
  const { monday } = calendarWeek(today);
  const { offers, emptyFood, dropped } = entries(html);
  result.emptyFood = emptyFood;
  result.badItems = dropped;
  const found: Found[] = [];

  for (const { product, offer, slug, sections, differs } of offers) {
    result.seen++;
    // soft hyphens would part a word for the matcher
    const name = (cleanText(product.name) ?? '').replaceAll('\u00ad', '');
    const printed = cleanText(product.description);
    const packText = printed ?? '';
    const { brand, title } = splitBrand(name);
    // "(1 l = 3.19)" is the base price; "1 I" stands for "1 l"
    const size = packText
      .split('(', 1)[0]!
      .replace(/(\d ?)I(?![\p{L}])/u, '$1l')
      .trim();
    const base = parseBase(packText);
    if (!isFood(CHAIN, sections, { title: name, packText: size, base })) continue;
    result.food++;

    const from = offer.validFrom;
    if (differs || !slug || !title || printed === null || !isDate(from)) {
      result.badItems++;
      continue;
    }
    // the earlier of the two ends that the page states
    const end = [offer.validThrough, offer.priceValidUntil].filter(isDate).sort()[0];
    const to = end ?? from;
    if (to < monday) continue; // over before this week

    const condition = conditionOf(offer.description);
    if (condition === null || isDeal(size)) {
      result.unreadDeals++;
      continue;
    }
    const price = priceOf(offer.price);
    if (price === 0) {
      result.noPrice++;
      continue;
    }
    if (price === null || offer.priceCurrency !== 'EUR') {
      result.badItems++;
      continue;
    }

    const pack = resolvePack({ text: size, priceCents: price, packCount: 1, base });
    const fat = readFat(title, [brand ?? '']);
    const articleNo = `p${createHash('sha1').update(slug).digest('hex').slice(0, 16)}`;
    const read = {
      id: offerId(CHAIN, articleNo, from, condition),
      chain: CHAIN,
      title,
      ...(brand ? { brand } : {}),
      priceCents: price,
      usualCents: null, // the page gives no former price
      // a drained weight is not read, and the weight printed beside it is the wrong one
      pack: /abtropf/i.test(packText) ? null : pack.pack,
      packCount: 1,
      packText,
      articleNo,
      hints: findHints([name, packText]),
      ...(fat === undefined ? {} : { fatPercent: fat }),
      validFrom: from,
      validTo: to,
      validToAssumed: end === undefined,
      condition,
    };
    if (isSound(read)) found.push({ offer: read, compared: pack.compared, agreed: pack.agreed });
    else result.badItems++;
  }

  addOffers(result, found);
  return result;
}

// null: a condition that is not known, so the price is not taken
function conditionOf(value: unknown): Offer['condition'] | null {
  if (value === undefined || value === null || value === '') return 'none';
  const text = cleanText(value);
  return text !== null && /^nur mit (der )?(penny[ -])?app$/i.test(text) ? 'app' : null;
}

// no such text was seen; one that appears is not priced as a single pack
const isDeal = (size: string) => /\d\s*(?:für|\+)\s*\d|gratis|nimm \d|\bab \d+ /i.test(size);

// 0: no price; null: one that cannot be read
function priceOf(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return 0;
  const text = typeof value === 'number' ? String(value) : textOf(value);
  if (text.length > MOST_PRICE || !/^\d+(?:\.\d\d?)?$/.test(text)) return null;
  return Math.round(Number(text) * 100);
}

/** The last part of a product's address, which stays the same in every section. */
function slugOf(value: unknown): string {
  const address = textOf(value);
  if (address.length > MOST_ADDRESS) return '';
  const path = address.split(/[?#]/, 1)[0]!.split('/');
  return path.filter(Boolean).at(-1) ?? '';
}

function* blocks(html: string): Generator<unknown> {
  for (let at = 0; ;) {
    const marker = html.indexOf('type="application/ld+json"', at);
    if (marker < 0) return;
    const start = html.indexOf('>', marker);
    const end = start < 0 ? -1 : html.indexOf('</script>', start);
    if (end < 0) throw new ReadError('noData');
    yield parseData(html.slice(start + 1, end));
    at = end;
  }
}

/** The offers of all catalogs, one per product, first day and condition. */
function entries(html: string): { offers: Iterable<Entry>; emptyFood: number; dropped: number } {
  if (html.length > MOST_PAGE) throw new ReadError('noData');
  const byKey = new Map<string, Entry>();
  let catalogs = 0;
  let count = 0;
  let emptyFood = 0;
  let dropped = 0; // section names that are too long, and entries without a product
  for (const block of blocks(html)) {
    const graph = isObject(block) && Array.isArray(block['@graph']) ? block['@graph'] : [];
    for (const node of graph) {
      if (!isObject(node) || node['@type'] !== 'OfferCatalog') continue;
      catalogs++;
      let section = textOf(node.name);
      if (section.length > MOST.line) {
        section = '';
        dropped++;
      }
      const items = list(node.itemListElement);
      if (items.length === 0 && isFoodSection(CHAIN, section)) emptyFood++;
      if ((count += items.length) > MOST_ENTRIES) throw new ReadError('noData');
      for (const element of items) {
        const product = isObject(element) && isObject(element.item) ? element.item : null;
        if (!product || !isObject(product.offers)) {
          dropped++;
          continue;
        }
        const offer = product.offers;
        const slug = slugOf(product.url ?? product['@id']);
        const key = `${slug}|${textOf(offer.validFrom).slice(0, 10)}|${conditionOf(offer.description)}`;
        const read = JSON.stringify([
          product.name,
          product.description,
          offer.price,
          offer.priceCurrency,
          offer.validThrough,
          offer.priceValidUntil,
        ]);
        const known = byKey.get(key);
        if (!known) byKey.set(key, { product, offer, slug, read, sections: [section], differs: false });
        else {
          known.sections.push(section);
          known.differs ||= known.read !== read;
        }
      }
    }
  }
  if (catalogs === 0) throw new ReadError('noData');
  return { offers: byKey.values(), emptyFood, dropped };
}
