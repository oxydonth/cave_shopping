import type source from './messages.ts';

// The rules only; the food selector is step 2g.
export default {
  'ui.foods.rules':
    'Damit fallen ganze Gerichte weg. Das ist keine Garantie bei Allergien: Prüfe immer die Packung.',
  'ui.foods.rulesList': 'Allergien und Regeln',
  'ui.foods.notSaved': 'Das wurde nicht gespeichert. Versuche es noch einmal.',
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
