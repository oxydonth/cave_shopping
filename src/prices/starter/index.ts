import type { StarterPrice } from '../../domain/types.ts';
import assumed from './assumed.json' with { type: 'json' };

export const starterPrices = assumed as StarterPrice[];
