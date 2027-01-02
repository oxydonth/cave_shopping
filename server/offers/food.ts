// Which offers are food. When unsure, keep: an extra offer matches no ingredient,
// a lost one is invisible.
import { parsePack, type Base } from './pack.ts';

export interface FoodItem {
  title: string; // brand and product
  packText: string;
  base: Base | null; // printed price per kg or litre
}

const MOST = 500; // a longer name or text is not looked at

const KAUFLAND_FOOD = /^(01a?|0[2-8])_/;
const KAUFLAND_OTHER = /^(09|1[0-2])_|feuerwerk|pyroland|_nf/i;
const ALDI_FOOD = /obst|fleisch|fisch|wochen(?:end)?-angebote|tiefgekühlt|haltbare|snacks|getränke/i;
// other sections of Penny, such as "Top Angebote", hold both
const PENNY_FOOD =
  /obst|gemüse|kühlregal|milprima|süßigkeiten|fleisch|wurst|getränke|food|naturgut|tiefkühl/i;
const PENNY_OTHER = /drogerie|wohnen|sport|pflanzen|feuerwerk|partyspaß|^kochen & backen/i;

// cleaning agents, cosmetics, pet food, plants, flowers, candles and fuel, matched against single words
const NOT_FOOD = new RegExp(
  '(?:reiniger|waschmittel|waschpulver|spülmittel|weichspüler|klarspüler|spültabs|entkalker|fleckentferner|' +
    'lufterfrischer|shampoo|duschgel|duschbad|deospray|deodorant|zahncreme|zahnpasta|zahnbürste|mundspülung|' +
    'haarspray|haarfarbe|bodylotion|hautcreme|handcreme|gesichtscreme|sonnencreme|seife|parfum|nagellack|' +
    'mascara|windeln?|tampons|slipeinlagen|katzenfutter|hundefutter|katzensnacks?|hundesnacks?|katzenstreu|' +
    'trockenfutter|nassfutter|tierfutter|vogelfutter|tiernahrung|pflanzen?|blumenzwiebeln|blumenstrauß|' +
    'tulpenstrauß|rosenstrauß|orchideen?|kalanchoe|chrysanthemen?|amaryllis|hyazinthen?|primeln?|kerzen?|' +
    'teelichter|grablichter?|briketts?|brennholz|kaminholz|holzkohle|grillkohle|anzünder|zündhölzer)$' +
    '|^(?:deo|blumen|tulpen|rosen)$|^(?:rasier|geschirrspül)',
  'u',
);

/** Whether a section of this name holds food by its name alone. */
export const isFoodSection = (chain: string, name: string): boolean =>
  name.length <= MOST &&
  (chain === 'kaufland' ? KAUFLAND_FOOD : chain === 'penny' ? PENNY_FOOD : ALDI_FOOD).test(name);

export function isFood(chain: string, sections: string[], item: FoodItem): boolean {
  const words =
    (item.title.length > MOST ? '' : item.title)
      .normalize('NFKC')
      .toLowerCase()
      .match(/\p{L}+/gu) ?? [];
  if (words.some((word) => NOT_FOOD.test(word))) return false;
  if (chain === 'kaufland' || chain === 'penny') {
    if (sections.some((name) => isFoodSection(chain, name))) return true;
    const other = chain === 'kaufland' ? KAUFLAND_OTHER : PENNY_OTHER;
    if (sections.some((name) => other.test(name))) return false;
    // only in promotion, next-week or mixed sections: something weighed, poured or counted
    const unit = parsePack(item.packText)?.unit;
    return (
      unit === 'g' ||
      unit === 'ml' ||
      item.base !== null ||
      (item.packText.length <= MOST && /^je stück$/i.test(item.packText.trim()))
    );
  }
  return sections.some((title) => ALDI_FOOD.test(title)) || item.base !== null;
}
