# Arbeitsregeln für DomusArca

[English](AGENTS.md) · **Deutsch**

Hier gelten die [Regeln der Familie](https://github.com/motom001/basis-app/blob/main/AGENTS.de.md): Sprache, Commits und Pull Requests, Issues, persönliche Daten, CI, Betrieb. Diese Datei ergänzt nur, was für DomusArca besonders ist.

- **Was jede App hat,** bleibt: der Arbeitsbereich neben der Werkbank (nenne ihn, wie es passt, mindestens zwei Spalten), Mein Konto als Fenster, Bild oder Initialen beim Namen, die Suche über die Werkbank, Passkeys, die Kachel „Version“, die zu den Versionen führt ([Regeln](https://github.com/motom001/basis-app/blob/main/AGENTS.de.md#was-jede-app-hat)).
- **Personas:** [docs/personas.de.md](docs/personas.de.md), mit dem üblichen Gebrauch, für den wir bauen und prüfen. Jedes Issue nennt eine.
- **Zielbild und Konzept bleiben intern.** Sie stehen nie in diesem Repository, seinen Issues, seinen Pull Requests oder auf GitHub Pages.
- **Prüfen vor einem Pull Request:** `npm run check`.
- **Einstellungen** aus der Umgebung beginnen mit `DOMUSARCA_`; keine ist nötig (`server/settings.ts`).
- **Versionen** zählen wie in den [Regeln](https://github.com/motom001/basis-app/blob/main/AGENTS.de.md#releases), durch den wöchentlichen Release-PR (`.github/workflows/release.yml`); niemand erhöht sie von Hand.
- **Was mehr als eine App braucht,** kommt als Paket in basis-app, nicht in dieses Repository.
