// Invented pages in the shape of the shops' pages, for tests. Every brand,
// article, number and date is made up; nothing here was copied from a shop.

export interface KauflandOffer {
  offerId: string;
  klNr: string;
  title: string; // the brand, or the product where there is none
  subtitle?: string;
  price: number; // euros
  unit: string;
  basePrice?: string;
  formattedOldPrice?: string;
  detailDescription?: string;
  salesFrom: string;
  salesTo: string;
  dateTo?: string;
  bonusbuy?: boolean;
  loyaltyFormattedPrice?: string;
  loyaltyFormattedOldPrice?: string;
  loyaltyBasePrice?: string;
  bbyMessage?: string[];
}
export interface KauflandSection {
  name: string;
  offers: KauflandOffer[];
}

export function kauflandOffer(changes: Partial<KauflandOffer> = {}): KauflandOffer {
  return {
    offerId: 'TEST-1',
    klNr: '00000001',
    title: 'Musterhof',
    subtitle: 'Testjoghurt',
    price: 1,
    unit: 'je 500-g-Becher',
    basePrice: '(1 kg = 2.00)',
    salesFrom: '2030-03-04',
    salesTo: '2030-03-09',
    ...changes,
  };
}

/** `filler` adds that many characters of markup, for checks of the page size. */
export function kauflandPage(sections: KauflandSection[], filler = 0): string {
  const data = { component: 'OfferTemplate', props: { offerData: { cycles: [{ categories: sections }] } } };
  return page(
    `<script>window.SSR = window.SSR || {}; window.SSR['00000000-0000-0000-0000-000000000000'] = ${embed(data)}</script>`,
    filler,
  );
}

/** The branch list: article numbers with their days, without prices. */
export function branchList(offers: KauflandOffer[]): string {
  return JSON.stringify(offers.map((o) => ({ dateFrom: o.salesFrom, dateTo: o.salesTo, klNr: o.klNr })));
}

export interface AldiProduct {
  objectID: string;
  brandName: string;
  name: string;
  salesUnit: string;
  price: number; // euros
  strikePrice?: number;
  strikePriceLabel?: string;
  basePrice?: { basePriceValue: number; basePriceScale: string }[];
  validFrom: string;
  validUntil: string;
  shortDescription?: string;
  longDescription?: string;
  isAvailable?: boolean;
  isRecall?: boolean;
  isFreezing?: boolean;
  isDrainedWeight?: boolean;
  drainedWeightValue?: number;
  drainedWeightUnit?: string;
}
export interface AldiDay {
  startDate: string;
  endDate: string;
  sections: { title: string; products: AldiProduct[] }[];
}

export function aldiProduct(changes: Partial<AldiProduct> = {}): AldiProduct {
  return {
    objectID: '10000000001',
    brandName: 'Beispielgut',
    name: 'Testquark',
    salesUnit: '500-g-Becher',
    price: 1,
    basePrice: [{ basePriceValue: 2, basePriceScale: 'kg' }],
    validFrom: '2030-03-04',
    validUntil: '2030-03-09',
    ...changes,
  };
}

export function aldiPage(week: 'current' | 'next', days: AldiDay[], filler = 0): string {
  const products = days.flatMap((day) => day.sections.flatMap((section) => section.products));
  const res = {
    algoliaDataMap: Object.fromEntries(products.map((product) => [product.objectID, aldiEntry(product)])),
    categories: days.map(({ startDate, endDate, sections }) => ({
      title: `Aktion ${startDate}`,
      startDate, // a day has the dates, its blocks do not
      endDate,
      content: sections.map((section) => ({
        title: section.title,
        type: 'category',
        productIds: section.products.map((product) => product.objectID),
      })),
    })),
  };
  const apiData = JSON.stringify([['OFFER_GET', { req: { locale: 'de', week }, res }]]);
  const data = { props: { pageProps: { apiData } } };
  return page(`<script id="__NEXT_DATA__" type="application/json">${embed(data)}</script>`, filler);
}

function aldiEntry(p: AldiProduct) {
  const { price, strikePrice, strikePriceLabel, basePrice, validFrom, validUntil, ...rest } = p;
  return {
    isAvailable: true,
    isRecall: false,
    isFreezing: false,
    ...rest,
    currentPrice: { priceValue: price, basePrice },
    promotionPrices: [
      {
        priceValue: price,
        basePrice,
        validFromLocalDate: validFrom,
        validUntilLocalDate: validUntil,
        // the label stands inside the crossed-out price
        ...(strikePrice === undefined
          ? {}
          : {
              strikePrice: {
                strikePriceValue: strikePrice,
                ...(strikePriceLabel === undefined ? {} : { strikePriceLabel }),
              },
            }),
      },
    ],
  };
}

// "</script>" inside a text must not end the block
const embed = (data: unknown) => JSON.stringify(data).replace(/</g, '\\u003c');

const page = (script: string, filler: number) =>
  `<!doctype html><html lang="de"><head><title>Testangebote</title></head><body>${'<div></div>'.repeat(
    Math.ceil(filler / 11),
  )}${script}</body></html>`;

export interface PennyProduct {
  name: string; // the brand in capitals in front, where there is one
  description: string;
  url: string;
  price?: string; // euros
  condition?: string; // such as "Nur mit App"
  validFrom: string;
  validThrough?: string;
  priceValidUntil?: string; // as validThrough where not given
}
export interface PennySection {
  name: string;
  products: PennyProduct[];
}

export function pennyProduct(changes: Partial<PennyProduct> = {}): PennyProduct {
  return {
    name: 'MUSTERHOF Testjoghurt',
    description: 'je 500 g (1 kg = 2.00)',
    url: 'https://shop.test/angebote/kuehlregal/testjoghurt',
    price: '1.00',
    validFrom: '2030-03-04',
    validThrough: '2030-03-09',
    ...changes,
  };
}

/** One JSON-LD block per section, as the shop's page has them. */
export function pennyPage(sections: PennySection[], filler = 0): string {
  const blocks = sections.map(({ name, products }) => {
    const itemListElement = products.map((p, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      item: {
        '@type': 'Product',
        name: p.name,
        description: p.description,
        url: p.url,
        offers: {
          '@type': 'Offer',
          price: p.price,
          priceCurrency: 'EUR',
          validFrom: p.validFrom,
          validThrough: p.validThrough,
          priceValidUntil: p.priceValidUntil ?? p.validThrough,
          description: p.condition,
        },
      },
    }));
    const data = {
      '@context': 'https://schema.org',
      '@graph': [{ '@type': 'OfferCatalog', name, itemListElement }],
    };
    return `<script type="application/ld+json">${embed(data)}</script>`;
  });
  return page(blocks.join(''), filler);
}

export interface RangeHit {
  objectID: string;
  name: string;
  brandName?: string;
  salesUnit: string;
  price: number; // euros
  strikePrice?: number;
  strikePriceLabel?: string;
  promoText?: string;
  promoted?: boolean; // with an entry among the promotions
  basePrice?: { basePriceValue: number; basePriceScale: string }[];
  validFrom?: string;
  validUntil?: string;
  categories?: string[];
  categoryIDs?: string[];
  isAvailable?: boolean;
  isRecall?: boolean;
  isDrainedWeight?: boolean;
  drainedWeightValue?: number;
  drainedWeightUnit?: string;
  isComingSoon?: boolean;
  promoText2?: string;
}

export function rangeHit(changes: Partial<RangeHit> = {}): RangeHit {
  return {
    objectID: '2000001',
    name: 'Testquark',
    brandName: 'Beispielgut',
    salesUnit: '500-g-Becher',
    price: 1,
    basePrice: [{ basePriceValue: 2, basePriceScale: 'kg' }],
    ...changes,
  };
}

const entry = (hit: RangeHit) => {
  const { price, strikePrice, strikePriceLabel, promoText, promoText2, promoted, basePrice } = hit;
  const { validFrom = '2030-01-01', validUntil = '2031-12-31', categories, ...rest } = hit;
  const current = {
    priceValue: price,
    basePrice,
    validFrom: Date.parse(validFrom) / 1000,
    validUntil: Date.parse(validUntil) / 1000,
    ...(strikePrice ? { strikePrice: { strikePriceValue: strikePrice, strikePriceLabel } } : {}),
    ...(promoText || promoText2 ? { priceTagLabels: { promoText1: promoText, promoText2 } } : {}),
  };
  return {
    isAvailable: true,
    isRecall: false,
    ...rest,
    currentPrice: current,
    ...(promoted ? { promotionPrices: [current] } : {}),
    hierarchicalCategories: { lvl0: categories ?? ['Milchprodukte'] },
  };
};

const nextPage = (pageProps: object, filler: number) =>
  page(
    `<script id="__NEXT_DATA__" type="application/json">${embed({ props: { pageProps } })}</script>`,
    filler,
  );

export function productPage(hit: RangeHit, filler = 0): string {
  const call = ['PRODUCT_DETAIL_GET', { res: { products: [entry(hit)] } }];
  return nextPage({ apiData: JSON.stringify([call]) }, filler);
}

/** A category page of the range; `named` is how many the page says there are. */
export function rangePage(hits: RangeHit[], filler = 0, named = hits.length): string {
  const entries = hits.map(entry);
  const results = [{ hits: entries, nbHits: named }];
  const algoliaState = { initialResults: { products: { results } } };
  return nextPage({ algoliaState }, filler);
}
