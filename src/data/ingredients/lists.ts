// The fixed lists of WP2 without any food data, so that the check can be bundled
// without the ingredients. Ids are stored in private settings and plans: they are
// never renamed or removed.
import type { Avoid, Id } from '../../domain/types.ts';

/** In walking order through a shop. */
export const AISLES = [
  { id: 'produce', de: 'Obst und Gemüse', en: 'Fruit and vegetables' },
  { id: 'bakery', de: 'Brot und Backwaren', en: 'Bread and rolls' },
  { id: 'meat', de: 'Fleisch und Wurst', en: 'Meat and sausages' },
  { id: 'fish', de: 'Fisch', en: 'Fish' },
  { id: 'dairy', de: 'Kühlregal', en: 'Chilled and dairy' },
  { id: 'grains', de: 'Reis, Nudeln und Hülsenfrüchte', en: 'Rice, pasta and pulses' },
  { id: 'cans', de: 'Konserven und Gläser', en: 'Cans and jars' },
  { id: 'baking', de: 'Backzutaten', en: 'Baking' },
  { id: 'breakfast', de: 'Frühstück und Aufstriche', en: 'Breakfast and spreads' },
  { id: 'nuts', de: 'Nüsse, Saaten und Trockenfrüchte', en: 'Nuts, seeds and dried fruit' },
  { id: 'oils', de: 'Öl, Essig und Saucen', en: 'Oil, vinegar and sauces' },
  { id: 'spices', de: 'Gewürze', en: 'Spices' },
  { id: 'frozen', de: 'Tiefkühlware', en: 'Frozen' },
  { id: 'drinks', de: 'Getränke', en: 'Drinks' },
  { id: 'speciality', de: 'Spezialitäten', en: 'Speciality foods' },
] as const satisfies readonly { id: string; de: string; en: string }[];

export type Aisle = (typeof AISLES)[number]['id'];

/** What a person means by one food. Which ids belong to one is each ingredient's `family`. */
export const FAMILIES: { id: string; de: string; en: string }[] = [
  { id: 'onion', de: 'Zwiebeln', en: 'Onions' },
  { id: 'tomato', de: 'Tomaten', en: 'Tomatoes' },
  { id: 'potato', de: 'Kartoffeln', en: 'Potatoes' },
  { id: 'green-beans', de: 'Grüne Bohnen', en: 'Green beans' },
  { id: 'broad-beans', de: 'Dicke Bohnen', en: 'Broad beans' },
  { id: 'spinach', de: 'Spinat', en: 'Spinach' },
  { id: 'red-cabbage', de: 'Rotkohl', en: 'Red cabbage' },
  { id: 'chilli', de: 'Chili', en: 'Chilli' },
  { id: 'dill', de: 'Dill', en: 'Dill' },
  { id: 'mint', de: 'Minze', en: 'Mint' },
  { id: 'apple', de: 'Äpfel', en: 'Apples' },
  { id: 'kidney-beans', de: 'Kidneybohnen', en: 'Kidney beans' },
  { id: 'white-beans', de: 'Weiße Bohnen', en: 'White beans' },
  { id: 'chickpeas', de: 'Kichererbsen', en: 'Chickpeas' },
  { id: 'lentils', de: 'Linsen', en: 'Lentils' },
  { id: 'rice', de: 'Reis', en: 'Rice' },
  { id: 'pasta', de: 'Nudeln', en: 'Pasta' },
  { id: 'flatbread', de: 'Fladenbrot', en: 'Flatbread' },
  { id: 'almonds', de: 'Mandeln', en: 'Almonds' },
  { id: 'sesame', de: 'Sesam', en: 'Sesame' },
  { id: 'milk', de: 'Milch', en: 'Milk' },
  { id: 'yoghurt', de: 'Joghurt', en: 'Yoghurt' },
  { id: 'beef', de: 'Rindfleisch', en: 'Beef' },
  { id: 'lamb', de: 'Lammfleisch', en: 'Lamb' },
  { id: 'chicken', de: 'Hähnchen', en: 'Chicken' },
  { id: 'salmon', de: 'Lachs', en: 'Salmon' },
  { id: 'celery', de: 'Sellerie', en: 'Celery and celeriac' },
];

/** For the screen where someone excludes alcohol: the vinegar to offer, and foods that contain some. */
export const VINEGAR: { itself: Avoid['what'][]; contains: Id[] } = {
  itself: [{ ingredientId: 'wine-vinegar' }],
  contains: ['mustard', 'mayonnaise', 'gherkins', 'capers', 'red-cabbage-jar'],
};
