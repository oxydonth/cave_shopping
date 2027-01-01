import type source from './messages.ts';

export default {
  'ui.start.title': 'Willkommen',
  'ui.start.signInText':
    'Melde dich mit dem Namen und dem Passwort an, die du bekommen hast. Dafür ist der Server zu Hause nötig.',
  'ui.start.signInOffline': 'Kein Internet. Zum Anmelden ist der Server zu Hause nötig.',
  'ui.start.signInUnreachable':
    'Der Server zu Hause ist nicht erreichbar. Prüfe, ob die App für das private Netz an ist.',
  'ui.start.name': 'Name zum Anmelden',
  'ui.start.signIn': 'Anmelden',
  'ui.start.wrong': 'Name oder Passwort stimmt nicht.',
  'ui.start.signInAgain': 'Bitte neu anmelden',
  'ui.start.signInAgainText': 'Nichts geht verloren: Alles auf diesem Handy bleibt.',
  'ui.start.phone': 'Ist das dein Handy?',
  'ui.start.phoneText': 'Es wird mit dem Konto {name} verbunden.',
  'ui.start.phoneYes': 'Ja, das ist mein Handy',
  'ui.start.phoneNo': 'Nein, zurück',
  'ui.start.waiting': 'Einen Moment',
  'ui.start.waitingText': 'Was schon da ist, wird geholt …',
  'ui.start.waitSlow': 'Der Server zu Hause braucht lange für die Antwort. Die App wartet weiter.',
  'ui.start.waitOffline':
    'Kein Internet. Der erste Start braucht den Server zu Hause; es geht von selbst weiter.',
  'ui.start.waitUnreachable':
    'Der Server zu Hause ist nicht erreichbar. Prüfe, ob die App für das private Netz an ist. Es geht von selbst weiter.',
  'ui.start.people': 'Wer isst hier?',
  'ui.start.otherPhone':
    'Wird gerade ein anderes Handy eingerichtet? Warte, bis dort „Abgeglichen“ steht; dann musst du hier nichts eintippen.',
  'ui.start.firstName': 'Erste Person',
  'ui.start.secondName': 'Zweite Person',
  'ui.start.sameName': 'Bitte zwei verschiedene Namen nehmen.',
  'ui.start.namesText': 'Vornamen oder Spitznamen reichen. Du kannst sie später ändern.',
  'ui.start.who': 'Ich bin …',
  'ui.start.whoText':
    'Dieses Handy zeigt dann deine Portionen zuerst. Bitte wähle sorgfältig: Ändern kann es nur, wer den Server betreut.',
  'ui.start.whoChoose': 'Wähle, wer du bist',
  'ui.start.whoNext': 'Ich bin {name}',
  'ui.start.taken':
    'Ein anderes Handy gehört schon zu {name}. Wenn das falsch ist, kann es berichtigen, wer den Server betreut.',
  'ui.start.next': 'Weiter',
  'ui.start.skip': 'Später',
  'ui.start.progress': '{step} von {all}',
  'ui.start.targetMe': '{name}, wie viel isst du?',
  'ui.start.foods': 'Was ihr nicht mögt',
  'ui.start.foodsText': 'Tippe an, was jemand nicht möchte. Das geht auch später, Gericht für Gericht.',
  'ui.start.foodsWho': 'Für',
  'ui.start.pots': 'Eure Töpfe',
  'ui.start.shopping': 'Wann kauft ihr ein?',
  'ui.start.freezer': 'Wie viel Platz ist im Gefrierfach?',
  'ui.start.home': 'Was ist zu Hause?',
  'ui.start.homeText':
    'Was du einträgst, wird zuerst verbraucht und nicht noch einmal gekauft. Das geht auch später unter Vorrat.',
  'ui.start.homeEnter': 'Lebensmittel eintragen',
  'ui.start.ready': 'Fertig',
  'ui.start.readyText': 'Ihr könnt jetzt eure erste Woche planen.',
  'ui.start.notReady': 'Fast fertig',
  'ui.start.notReadyText':
    'Eine Woche lässt sich planen, sobald beide ein Ziel haben und die Fragen zu Allergien beantwortet sind.',
  'ui.start.answer': 'Jetzt beantworten',
  'ui.start.build': 'Zur ersten Woche',
  'ui.start.toWeek': 'Zur Woche',
  'ui.start.rulesCheck': 'Bitte noch einmal prüfen',
  'ui.start.later': 'Alles lässt sich später unter Mehr, Einstellungen ändern.',
} satisfies Record<keyof typeof source, string>;
