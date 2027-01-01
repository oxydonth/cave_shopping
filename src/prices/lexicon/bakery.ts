import { entry as e } from './entry.ts';

export const bakery = [
  e('mixed-rye-bread', 'fresh', 'g piece', 'roggenmischbrot mischbrot bauernbrot'),
  e('wholemeal-bread', 'fresh', 'g piece', 'vollkornbrot', { prefixes: 'roggen weizen dinkel' }),
  e('toast-bread', 'fresh', 'g piece', 'toastbrot toast buttertoast', {
    refuse: 'buttertoast vollkorntoast',
    prefixes: 'weizen sandwich',
  }),
  e('wheat-roll', 'fresh', 'g piece', 'brötchen weizenbrötchen', { prefixes: 'weizen aufback' }),
  e('flatbread', 'fresh', 'g piece', 'fladenbrot', { pieceGrams: {} }),
  e('lavash', 'fresh', 'g piece', 'lavasch lavash'),
];
