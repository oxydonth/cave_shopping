import { describe, expect, it } from 'vitest';
import { aldiPage, aldiProduct, branchList, kauflandOffer, kauflandPage } from './pages.ts';

const between = (html: string, start: string, after: string) => {
  const from = html.indexOf(after, html.indexOf(start)) + after.length;
  return html.slice(from, html.indexOf('</script>', from));
};

describe('invented pages', () => {
  it('hold the Kaufland data in one script block', () => {
    const offer = kauflandOffer({ detailDescription: 'Text mit </script> darin' });
    const html = kauflandPage([{ name: '01_Fleisch', offers: [offer] }]);
    const data = JSON.parse(between(html, 'window.SSR[', '] = '));
    expect(data.props.offerData.cycles[0].categories[0].offers).toEqual([offer]);
    expect(JSON.parse(branchList([offer]))).toEqual([
      { dateFrom: offer.salesFrom, dateTo: offer.salesTo, klNr: offer.klNr },
    ]);
  });

  it('hold the Aldi data as a string inside the data block', () => {
    const product = aldiProduct({ strikePrice: 2 });
    const html = aldiPage('next', [
      {
        startDate: '2030-03-04',
        endDate: '2030-03-09',
        sections: [{ title: 'Getränke', products: [product] }],
      },
    ]);
    const [name, { req, res }] = JSON.parse(
      JSON.parse(between(html, 'id="__NEXT_DATA__"', '>')).props.pageProps.apiData,
    )[0];
    expect([name, req.week]).toEqual(['OFFER_GET', 'next']);
    expect(res.categories[0]).toMatchObject({ startDate: '2030-03-04', endDate: '2030-03-09' });
    expect(res.categories[0].content[0].productIds).toEqual([product.objectID]);
    expect(res.algoliaDataMap[product.objectID].promotionPrices[0].strikePrice.strikePriceValue).toBe(2);
  });

  it('can be made as large as a real page', () => {
    expect(kauflandPage([], 3_000_000).length).toBeGreaterThan(3_000_000);
  });
});
