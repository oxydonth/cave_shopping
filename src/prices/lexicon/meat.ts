// Most raw meat is found by cut and animal (match.ts); these entries name the
// rest and make every food reachable by one word.
import { entry as e } from './entry.ts';

export const meat = [
  e('beef-mince', 'chilled', 'g', 'rinderhackfleisch rinderhack'),
  e('mixed-mince', 'chilled', 'g', 'mischhackfleisch', {
    phrases: 'gemischtes hackfleisch|hackfleisch gemischt',
  }),
  e('lamb-mince', 'chilled', 'g', 'lammhackfleisch lammhack'),
  e('beef-stewing', 'chilled', 'g', 'rindergulasch'),
  e('beef-roulade', 'chilled', 'g', 'rinderroulade rinderrouladen'),
  e('lamb-shoulder', 'chilled', 'g', 'lammschulter'),
  e('lamb-shank', 'chilled', 'g', 'lammhaxe lammhaxen lammstelze'),
  e('pork-shoulder', 'chilled', 'g', 'schweineschulter'),
  e('pork-loin', 'chilled', 'g', 'schweinelachs lachsbraten'),
  e('pork-neck', 'chilled', 'g', 'schweinenacken'),
  e('kassler', 'chilled', 'g', 'kassler kasseler', {
    phrases: 'kasseler nacken|kassler nacken|kasseler lachs|kassler lachs',
  }),
  e('bacon', 'chilled', 'g', 'speck speckwürfel schinkenwürfel bacon', {
    prefixes: 'bauch frühstücks delikatess schinken',
    complements: 'in scheiben',
  }),
  e('ham-cooked', 'chilled', 'g', 'kochschinken', {
    phrases: 'gekochter schinken',
    complements: 'in scheiben|vom schwein',
  }),
  e('bratwurst', 'chilled', 'g piece', 'bratwurst bratwürste bratwürstchen', {
    prefixes: 'rostbrat grill thüringer',
  }),
  e('wiener-sausage', 'chilled', 'g piece', 'wiener wienerle', { phrases: 'wiener würstchen' }),
  e('salami', 'chilled', 'g', 'salami', { prefixes: 'delikatess', complements: 'in scheiben|vom schwein' }),
  e('pork-tenderloin', 'chilled', 'g', 'schweinefilet schweinelende'),
  e('pork-leg-roast', 'chilled', 'g', 'nussbraten', {
    phrases: 'schweinebraten aus der nuss',
    complements: 'vom schwein',
  }),
  e('beef-rump', 'chilled', 'g', 'hüftsteak hüftsteaks rinderhüfte', { prefixes: 'rinder' }),
  e('chicken-breast', 'chilled', 'g', 'hähnchenbrustfilet hähnchenbrust hähnchenfilet hähnchenbrustfilets'),
  e('chicken-breast-sliced', 'chilled', 'g', 'hähnchenaufschnitt', {
    phrases: 'hähnchenbrust aufschnitt|hähnchenbrustaufschnitt',
  }),
  e('chicken-thigh', 'chilled', 'g', 'hähnchenoberschenkelfilet hähnchenschenkelfilet'),
  e('chicken-whole', 'chilled', 'g piece', 'brathähnchen hähnchen suppenhähnchen', {
    phrases: 'ganzes hähnchen',
  }),
  e('turkey-breast', 'chilled', 'g', 'putenbrustfilet putenbrust putenfilet'),
];
