import type source from './messages.ts';

// The rules only; the food selector is step 2g.
export default {
  'ui.foods.rules':
    'Damit fallen ganze Gerichte weg. Das ist keine Garantie bei Allergien: Prüfe immer die Packung.',
  'ui.foods.rulesList': 'Allergien und Regeln',
  'ui.foods.notSaved': 'Das wurde nicht gespeichert. Versuche es noch einmal.',
  'ui.foods.thisWeek': 'Diese Woche',
  'ui.foods.thisWeekNone':
    'Jedes geplante Gericht passt noch zu dem, was ihr esst. Für die neuen Einstellungen plant die Woche neu.',
  'ui.foods.thisWeekSome':
    'Diese geplanten Gerichte passen nicht mehr. Tippe eines an, um es zu tauschen, oder plane die Woche auf der Wochenseite neu.',
  'ui.foods.toWeek': 'Zur Woche',
  'ui.foods.notFor': 'Achtung: nicht für {name} ({what})',
  'ui.foods.leaveOut': 'Achtung: für {name} weglassen: {what}',
  'ui.foods.hiddenBy': '{name} hat dieses Gericht ausgeblendet',
  'ui.foods.otherRecipe': 'Achtung: mit einer anderen Fassung dieses Rezepts geplant. Prüfe die Produkte.',
  'ui.foods.checkPack': '{what}: auf der Packung nachsehen, was zur Laktose steht',
  'ui.foods.boughtOrdinary': 'Für dieses Gericht mit Laktose gekauft: {food}',
  'ui.foods.gotFree': 'Doch laktosefrei bekommen',
  'ui.foods.gotFreeDone': 'Wieder laktosefrei geplant: {food}',
  'ui.foods.affected': 'Diese Gerichte passen nicht mehr',
  'ui.foods.affectedSwap': 'Tauschen',
  'ui.foods.affectedCooked': 'Schon gekocht',
  'ui.foods.label.nuts': 'Nüsse',
  'ui.foods.labelDetail.nuts': 'auch Erdnüsse; nicht Sesam und andere Saaten',
  'ui.foods.label.lactose': 'Milch',
  'ui.foods.labelDetail.lactose': 'und alles daraus, etwa Butter und Käse',
  'ui.foods.label.gluten': 'Gluten',
  'ui.foods.labelDetail.gluten': 'Weizen, Roggen, Gerste und auch Hafer',
  'ui.foods.label.egg': 'Ei',
  'ui.foods.label.fish': 'Fisch',
  'ui.foods.labelDetail.fish': 'und Meeresfrüchte',
  'ui.foods.label.pork': 'Schweinefleisch',
  'ui.foods.label.meat': 'Fleisch',
  'ui.foods.label.alcohol': 'Alkohol',
  'ui.foods.labelDetail.alcohol': 'Getränke und Essen, in dem sie stecken',
  'ui.foods.vinegar': 'Auch Essig meiden?',
  'ui.foods.vinegarText': 'Essig zählt nicht als Alkohol. Kreuze an, was auch wegfallen soll.',
  'ui.foods.vinegarContains': 'Hier ist Essig drin:',
  'ui.foods.vinegarAvoid': 'Angekreuztes meiden',
  'ui.foods.vinegarKeep': 'Nein, behalten',
} satisfies Partial<Record<keyof typeof source, string>>;
