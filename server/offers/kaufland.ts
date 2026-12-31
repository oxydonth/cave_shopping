// The offers page of one Kaufland branch and its list of article numbers. Pure.
import type { DateStr, Offer } from '../../src/domain/types.ts';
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
  overlaps,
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
import { parseBase, resolvePack } from './pack.ts';
import { addDays } from '../../src/domain/dates.ts';

const CHAIN = 'kaufland';
const MOST_PRICE = 20; // characters of a price as text
// the real pages have some 1000 entries, their lists some 600
const MOST_ENTRIES = 5_000;
const MOST_LISTED = 20_000;
const MOST_DAYS = 50; // entries of one article in the list

interface Entry {
  data: Json;
  read: string; // the fields that a repeat must not change
  sections: string[];
  differs: boolean; // the page says two things about one offer
}

export function readKaufland(html: string, branchList: string | null, today: DateStr): ReadResult {
  const result = emptyResult();
  const { monday, sunday } = calendarWeek(today);
  const inList = readList(branchList);
  const found: Found[] = [];
  let thisWeek = 0;
  let listed = 0;

  const { offers: onPage, emptyFood, dropped } = entries(html);
  result.emptyFood = emptyFood;
  result.badItems = dropped;
  const count = textBudget();

  for (const { data, sections, differs } of onPage) {
    result.seen++;
    const brandOrTitle = cleanText(data.title) ?? '';
    const subtitle = cleanText(data.subtitle);
    // a subtitle that is too long leaves no title: the brand is not the product
    const title = subtitle === null ? '' : subtitle || brandOrTitle;
    const brand = subtitle ? brandOrTitle : '';
    const packText = cleanText(data.unit) ?? '';
    const base = parseBase(textOf(data.basePrice));
    if (!isFood(CHAIN, sections, { title: `${brand} ${title}`, packText, base })) continue;
    result.food++;

    const klNr = idOf(data.klNr);
    const from = data.salesFrom;
    if (differs || !klNr || !title || !isDate(from)) {
      result.badItems++;
      continue;
    }
    const assumed = data.salesTo === undefined || data.salesTo === '';
    const to = assumed ? assumedEnd(from, data.dateTo) : data.salesTo;
    if (!isDate(to)) {
      result.badItems++;
      continue;
    }
    if (to < monday) continue; // over before this week

    const matches = inList?.get(klNr)?.some((days) => overlaps(days.from, days.to, from, to)) ?? false;
    if (inList && overlaps(from, to, monday, sunday)) {
      thisWeek++;
      if (matches) listed++;
    }
    if (inList && !matches) continue; // the branch does not have it

    const description = decodeText(data.detailDescription);
    count(description);
    const detail = description ?? '';
    // a description that is left out could say otherwise about the fat
    const fat = description === null ? undefined : readFat(title, [brand, detail]);
    const common = {
      chain: CHAIN,
      title,
      ...(brand ? { brand } : {}),
      packText,
      articleNo: klNr.replaceAll('_', '-'),
      hints: findHints([brandOrTitle, subtitle ?? '', detail, packText]),
      ...(fat === undefined ? {} : { fatPercent: fat }),
      validFrom: from,
      validTo: to,
      validToAssumed: assumed,
    };
    const offers = priced(data);
    if (offers === 'unread') {
      result.unreadDeals++;
      continue;
    }
    if (offers === 'bad') {
      result.badItems++;
      continue;
    }
    if (offers.unreadCard) result.unreadDeals++;
    if (offers.prices.length === 0 && !offers.unreadCard) result.noPrice++;

    for (const { priceCents, usual, basePrice, condition, packCount } of offers.prices) {
      const drained = drainedGrams(textOf(data.basePrice));
      const size = resolvePack({
        text: packText,
        priceCents,
        packCount,
        base: parseBase(basePrice),
        ...(drained ? { drainedGrams: drained } : {}),
      });
      const offer = {
        id: offerId(CHAIN, common.articleNo, from, condition),
        ...common,
        priceCents,
        usualCents: usual !== null && usual > priceCents ? usual : null,
        // "Abtropfgewicht" in a spelling not read: the weight of the text is the wrong one
        pack: drained === null ? null : size.pack,
        packCount,
        condition,
      };
      if (isSound(offer)) found.push({ offer, compared: size.compared, agreed: size.agreed });
      else result.badItems++;
    }
  }

  if (inList && thisWeek > 0) result.branchMatched = listed / thisWeek;
  addOffers(result, found);
  return result;
}

// Without an end date: the other end that the entry states, at most the Saturday of
// the start week, and without it only the first day. Never later than the page says.
function assumedEnd(from: DateStr, dateTo: unknown): DateStr {
  if (!isDate(dateTo) || dateTo < from) return from;
  const saturday = addDays(calendarWeek(from).monday, 5);
  const end = dateTo < saturday ? dateTo : saturday;
  return end > from ? end : from;
}

/** The offers of the data block, one per offer id, with all its sections. */
function entries(html: string): { offers: Iterable<Entry>; emptyFood: number; dropped: number } {
  if (html.length > MOST_PAGE) throw new ReadError('noData');
  const marker = html.indexOf('window.SSR[');
  const start = marker < 0 ? -1 : html.indexOf('] = ', marker);
  const end = start < 0 ? -1 : html.indexOf('</script>', start);
  if (end < 0) throw new ReadError('noData');
  const data = object(
    parseData(
      html
        .slice(start + 4, end)
        .trim()
        .replace(/;$/, ''),
    ),
  );
  const offerData = object(object(data.props).offerData);

  const byId = new Map<string, Entry>();
  let emptyFood = 0;
  let count = 0;
  let dropped = 0; // section names that are too long
  for (const cycle of list(offerData.cycles)) {
    for (const category of list(object(cycle).categories)) {
      let name = textOf(object(category).name);
      if (name.length > MOST.line) {
        name = '';
        dropped++;
      }
      const items = list(object(category).offers);
      if (items.length === 0 && isFoodSection(CHAIN, name)) emptyFood++;
      if ((count += items.length) > MOST_ENTRIES) throw new ReadError('noData');
      for (const item of items) {
        const offer = isObject(item) ? item : {};
        const key = idOf(offer.offerId) || `${idOf(offer.klNr)}|${idOf(offer.salesFrom)}`;
        const known = byId.get(key);
        if (!known) byId.set(key, { data: offer, read: readFields(offer), sections: [name], differs: false });
        else {
          known.sections.push(name);
          known.differs ||= known.read !== readFields(offer);
        }
      }
    }
  }
  return { offers: byId.values(), emptyFood, dropped };
}

// the fields that a repeat of an offer must not change
const READ = [
  'klNr',
  'title',
  'subtitle',
  'unit',
  'price',
  'basePrice',
  'formattedOldPrice',
  'salesFrom',
  'salesTo',
  'loyaltyFormattedPrice',
  'loyaltyFormattedOldPrice',
  'bbyMessage',
  'bonusbuy',
];
const readFields = (offer: Json) => JSON.stringify(READ.map((field) => offer[field]));

/** Article numbers with their days, or null where the list cannot be read. */
function readList(text: string | null): Map<string, { from: string; to: string }[]> | null {
  if (text === null || text.length > MOST_PAGE) return null;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const found = new Map<string, { from: string; to: string }[]>();
  if (Array.isArray(data) && data.length > MOST_LISTED) return null;
  for (const item of Array.isArray(data) ? data : []) {
    if (!isObject(item) || !idOf(item.klNr) || !isDate(item.dateFrom) || !isDate(item.dateTo)) continue;
    const days = found.get(idOf(item.klNr)) ?? [];
    if (days.length === MOST_DAYS) return null;
    days.push({ from: item.dateFrom, to: item.dateTo });
    found.set(idOf(item.klNr), days);
  }
  return found.size > 0 ? found : null;
}

interface Price {
  priceCents: number;
  usual: number | null;
  basePrice: string;
  condition: Offer['condition'];
  packCount: number;
}

// a crossed-out price of the shop itself is a plain number; "UVP" or anything else is not taken
function plainCents(value: unknown): number | null {
  if (textOf(value).length > MOST_PRICE) return null;
  const text = textOf(value).trim();
  return /^\d+(?:[.,]\d\d?)?$/.test(text) ? Math.round(Number(text.replace(',', '.')) * 100) : null;
}

function priced(data: Json): { prices: Price[]; unreadCard: boolean } | 'unread' | 'bad' {
  const raw = data.price ?? 0;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) return 'bad';
  const price = Math.round(raw * 100);
  const basePrice = textOf(data.basePrice);
  const usual = plainCents(data.formattedOldPrice);
  const card = data.loyaltyFormattedPrice;
  const hasCard = card !== undefined && card !== null && card !== '';
  const cardText = textOf(card);

  const message = data.bbyMessage;
  if (message !== undefined && message !== null && !(Array.isArray(message) && message.length === 0)) {
    const packCount = dealCount(message, price);
    // a deal together with a card price: which one the deal belongs to is not said
    if (packCount === null || hasCard) return 'unread';
    const deal = { priceCents: price, usual, basePrice, condition: 'multiBuy' as const, packCount };
    return { prices: [deal], unreadCard: false };
  }

  // "bonusbuy" marks card prices and deals: without either the price may be a total
  if (data.bonusbuy === true && !hasCard) return 'unread';

  const prices: Price[] = [];
  if (price > 0) prices.push({ priceCents: price, usual, basePrice, condition: 'none', packCount: 1 });
  if (!hasCard) return { prices, unreadCard: false };
  const read = cardText.length > MOST_PRICE ? null : /^(\d+[.,]\d\d) ?\*?$/.exec(cardText.trim());
  const cardCents = read ? Math.round(Number(read[1]!.replace(',', '.')) * 100) : null;
  if (cardCents === null || (price > 0 && cardCents >= price)) return { prices, unreadCard: true };
  prices.push({
    priceCents: cardCents,
    usual: plainCents(data.loyaltyFormattedOldPrice),
    basePrice: textOf(data.loyaltyBasePrice),
    condition: 'card',
    packCount: 1,
  });
  return { prices, unreadCard: false };
}

/** ["4 Stück", "entspr. pro Becher 0.75"]: how many packs the price is for, if both lines agree. */
function dealCount(message: unknown, price: number): number | null {
  if (!Array.isArray(message) || message.length !== 2) return null;
  const [what = '', each = ''] = message.map((line) => cleanText(line) ?? '');
  const many = /^(\d+) Stück$/.exec(what);
  const free = /^(\d+) ?\+ ?(\d+) gratis$/i.exec(what);
  const count = many ? Number(many[1]) : free ? Number(free[1]) + Number(free[2]) : 0;
  const one = /^entspr\. pro [^\d]+ (\d+[.,]\d\d)$/.exec(each);
  if (count < 2 || !one) return null;
  const stated = Math.round(Number(one[1]!.replace(',', '.')) * 100);
  return Math.abs(price / count - stated) <= 1 ? count : null;
}

// undefined: none stated; null: stated in a way that is not read
function drainedGrams(basePrice: string): number | null | undefined {
  if (basePrice.length > MOST.line) return null;
  if (!/abtropf/i.test(basePrice)) return undefined;
  const read = /Abtropfgewicht (\d+) ?g(?![\p{L}])/u.exec(basePrice);
  return read ? Number(read[1]) : null;
}
