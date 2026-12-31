/** The words of the household book: English first, then German, side by side so none is forgotten. */
const WORDS = {
  "book.loading": ["Loading …", "Wird geladen …"],
  "book.close": ["Close", "Schließen"],
  "book.undo": ["Undo", "Rückgängig"],
  "book.views": ["Pages of the book", "Seiten des Haushaltsbuchs"],
  "book.views.search": ["Find a page", "Seite finden"],
  "book.views.nothing": ["Nothing found.", "Nichts gefunden."],
  "book.views.clear": ["Clear the search", "Suche leeren"],
  "book.choose": ["Open book", "Geöffnetes Buch"],
  "book.another": ["Start another book …", "Weiteres Buch anlegen …"],
  "book.example.note": [
    "This household is made up. Try whatever you like.",
    "Dieser Haushalt ist erfunden. Probier aus, was du magst.",
  ],
  "book.example.foot": ["All figures are made up.", "Alle Zahlen sind erfunden."],
  "book.view.overview": ["Overview", "Überblick"],
  "book.view.bookings": ["Bookings", "Buchungen"],
  "book.view.pots": ["Pots", "Töpfe"],
  "book.view.outlook": ["Outlook", "Ausblick"],
  "book.view.plans": ["Planned payments", "Feste Zahlungen"],
  "book.view.ways": ["Compare ways", "Wege vergleichen"],
  "book.view.wealth": ["What we have", "Was wir haben"],
  "book.view.import": ["Read in files", "Dateien einlesen"],
  "book.view.settings": ["Set up the book", "Buch einrichten"],

  "book.start.title": ["Welcome to your household book", "Willkommen in deinem Haushaltsbuch"],
  "book.start.lead": [
    "It runs on your own server, and what you enter stays there.",
    "Es läuft auf deinem eigenen Server, und was du einträgst, bleibt dort.",
  ],
  "book.start.example": ["Look around first", "Erst einmal umsehen"],
  "book.start.example.lead": [
    "A made-up household with more than a year of bookings. You can change everything and remove it later.",
    "Ein erfundener Haushalt mit mehr als einem Jahr Buchungen. Du kannst alles ändern und ihn später löschen.",
  ],
  "book.start.example.go": ["Open the example", "Beispiel öffnen"],
  "book.start.example.name": ["Example household", "Beispielhaushalt"],
  "book.start.own": ["Start your own book", "Eigenes Buch anlegen"],
  "book.start.own.lead": [
    "With the usual categories, a current account and cash. You can change all of it.",
    "Mit üblichen Kategorien, einem Girokonto und Bargeld. Alles davon kannst du ändern.",
  ],
  "book.start.own.go": ["Create the book", "Buch anlegen"],
  "book.start.name": ["Name", "Name"],
  "book.start.name.usual": ["Our household", "Unser Haushalt"],
  "book.start.back": ["Back to the book", "Zurück zum Buch"],

  "book.free": ["Still available until {day}", "Noch verfügbar bis {day}"],
  "book.free.balance": ["In your everyday accounts", "Auf den Alltagskonten"],
  "book.free.dues": ["Planned until then", "Bis dahin geplant"],
  "book.free.pots": ["Set aside in pots until then", "Bis dahin in Töpfen vorgesehen"],
  "book.free.income": [
    "Next income: {name}, {day}, {amount}",
    "Nächster Eingang: {name}, {day}, {amount}",
  ],
  "book.free.no-income": [
    "No income is planned yet, so this counts to the end of the month.",
    "Noch ist kein Eingang geplant, deshalb rechnet das bis zum Monatsende.",
  ],
  "book.overview.empty": ["This book has no accounts yet.", "Dieses Buch hat noch keine Konten."],
  "book.low.below": [
    "On {day} the everyday accounts are likely to be at {amount}, within the overdraft.",
    "Am {day} stehen die Alltagskonten voraussichtlich bei {amount}, innerhalb des Dispos.",
  ],
  "book.low.beyond": [
    "On {day} the everyday accounts are likely to be at {amount}. That is more than the overdraft covers.",
    "Am {day} stehen die Alltagskonten voraussichtlich bei {amount}. Das ist mehr, als der Dispo abdeckt.",
  ],
  "book.dues": ["Coming up", "Das kommt noch"],
  "book.dues.none": ["Nothing planned until then.", "Bis dahin ist nichts geplant."],
  "book.overdue": ["not booked yet", "noch nicht gebucht"],
  "book.estimated": ["estimated", "geschätzt"],
  "book.accounts": ["Accounts", "Konten"],
  "book.volatile": ["goes up and down", "schwankt"],
  "book.as-of": ["As of {day}.", "Stand {day}."],
  "book.last": ["Newest booking: {day}.", "Neueste Buchung: {day}."],

  "book.done.transactions.add": ["Booking added", "Buchung eingetragen"],
  "book.done.transactions.change": ["Booking changed", "Buchung geändert"],
  "book.done.transactions.remove": ["Booking removed", "Buchung gelöscht"],
  "book.done.transactions.categorise": ["Categories set", "Kategorien zugeordnet"],
  "book.done.transactions.pair": ["Joined as a transfer", "Als Umbuchung verbunden"],
  "book.done.accounts.add": ["Account added", "Konto angelegt"],
  "book.done.accounts.change": ["Account changed", "Konto geändert"],
  "book.done.accounts.remove": ["Account removed", "Konto gelöscht"],
  "book.done.accounts.balance": ["Balance corrected", "Kontostand berichtigt"],
  "book.done.groups.add": ["Group added", "Gruppe angelegt"],
  "book.done.groups.change": ["Group changed", "Gruppe geändert"],
  "book.done.groups.remove": ["Group removed", "Gruppe gelöscht"],
  "book.done.categories.add": ["Category added", "Kategorie angelegt"],
  "book.done.categories.change": ["Category changed", "Kategorie geändert"],
  "book.done.categories.remove": ["Category removed", "Kategorie gelöscht"],
  "book.done.categories.merge": ["Categories merged", "Kategorien zusammengelegt"],
  "book.done.pots.add": ["Pot added", "Topf angelegt"],
  "book.done.pots.change": ["Pot changed", "Topf geändert"],
  "book.done.pots.month": ["Amount changed for the month", "Betrag für den Monat geändert"],
  "book.done.pots.remove": ["Pot removed", "Topf gelöscht"],
  "book.done.plans.add": ["Payment planned", "Zahlung geplant"],
  "book.done.plans.change": ["Planned payment changed", "Feste Zahlung geändert"],
  "book.done.plans.remove": ["Planned payment removed", "Feste Zahlung gelöscht"],
  "book.done.ways.add": ["Comparison saved", "Vergleich gespeichert"],
  "book.done.ways.change": ["Comparison changed", "Vergleich geändert"],
  "book.done.ways.remove": ["Comparison removed", "Vergleich gelöscht"],

  "book.error.other": [
    "That did not work. Please try again.",
    "Das hat nicht geklappt. Bitte versuche es noch einmal.",
  ],
  "book.error.missing": ["Something is still missing.", "Da fehlt noch etwas."],
  "book.error.invalid": ["Please check what you entered.", "Bitte prüfe deine Eingabe."],
  "book.error.invalid.amount": ["Please enter an amount.", "Bitte gib einen Betrag ein."],
  "book.error.invalid.date": ["Please choose a day.", "Bitte wähle einen Tag."],
  "book.error.invalid.name": ["Please enter a name.", "Bitte gib einen Namen ein."],
  "book.error.unknown-field": ["Please check what you entered.", "Bitte prüfe deine Eingabe."],
  "book.error.not-found": ["That is no longer there.", "Das gibt es nicht mehr."],
  "book.error.in-use": [
    "That is still in use and cannot be removed.",
    "Das wird noch gebraucht und lässt sich nicht löschen.",
  ],
  "book.error.changed-since": [
    "Something was changed again since, so this cannot be taken back.",
    "Seitdem wurde etwas davon noch einmal geändert, deshalb geht das nicht mehr zurück.",
  ],
  "book.error.read-only": [
    "You may look at this book, not change it.",
    "Du darfst dieses Buch ansehen, aber nicht ändern.",
  ],
  "book.error.owner-only": [
    "Only the owner of the book can do that.",
    "Das kann nur, wem das Buch gehört.",
  ],
  "book.error.last-owner": [
    "A book needs at least one owner.",
    "Ein Buch muss mindestens einer Person gehören.",
  ],
  "book.error.confirm": ["The name does not match.", "Der Name stimmt nicht überein."],
  "book.error.same-account": [
    "Please choose two different accounts.",
    "Bitte wähle zwei verschiedene Konten.",
  ],
  "book.error.end-before-start": ["The end is before the start.", "Das Ende liegt vor dem Anfang."],
  "book.error.split-empty": [
    "Please add at least one part.",
    "Bitte trage mindestens einen Teil ein.",
  ],
  "book.error.split-rests": [
    "Only one part can take the rest.",
    "Nur ein Teil kann den Rest bekommen.",
  ],
  "book.error.split-sum": [
    "The parts do not add up to the amount.",
    "Die Teile ergeben zusammen nicht den Betrag.",
  ],
  "book.error.transfer-parts": [
    "A transfer has no categories.",
    "Eine Umbuchung hat keine Kategorien.",
  ],
  "book.error.no-pair": [
    "These two bookings do not fit together.",
    "Diese beiden Buchungen passen nicht zusammen.",
  ],
  "book.error.too-large": ["That is too large.", "Das ist zu groß."],
} as const satisfies Record<string, readonly [en: string, de: string]>;

type Key = keyof typeof WORDS;
const pick = (at: 0 | 1) =>
  Object.fromEntries(Object.entries(WORDS).map(([key, both]) => [key, both[at]])) as Record<
    Key,
    string
  >;
export const BOOK_TEXTS = { en: pick(0), de: pick(1) };
