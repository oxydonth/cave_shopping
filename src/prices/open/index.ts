// Prices others reported to Open Prices, summed up per food by tools/open-prices. ODbL 1.0.
import type { OpenPrice } from '../../domain/types.ts';
import data from './open-prices.json' with { type: 'json' };

export const openPrices = data.foods as OpenPrice[];
