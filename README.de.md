# DomusArca

[English](README.md) · **Deutsch**

<img src="public/logo.svg" alt="" width="96" height="96" />

Ein Haushaltsbuch, das zu Hause läuft.

**Stand:** gerade begonnen. Bisher ist das hier das Grundgerüst der [basis-app](https://github.com/motom001/basis-app/blob/main/README.de.md) mit Anmeldung, Einstellungen und ausgedachten Notizen; ein Haushaltsbuch steckt noch nicht darin.

## Ausprobieren

```sh
npm install
npm run dev
```

Im Terminal stehen die Adresse und das erste Konto (`admin@example.org` mit einem Passwort, das nur einmal gezeigt wird). Die Notizen sind ausgedacht. Um neu anzufangen, lösche den Ordner `.data`.

## Für den Betrieb

```sh
npm run build
npm start
```

Jede Einstellung ist freiwillig und kommt aus der Umgebung, mit `DOMUSARCA_` davor (`DOMUSARCA_PORT=8080 npm start`):

| Einstellung   | Vorgabe                 | Was es ist                                                  |
| ------------- | ----------------------- | ----------------------------------------------------------- |
| `PORT`        | `3000`                  | Der Port                                                    |
| `DATA_DIR`    | `.data`                 | Datenbank und Server-Schlüssel; beide zusammen sichern      |
| `PUBLIC_URL`  | `http://localhost:PORT` | Die Adresse für die Menschen, etwa die deines Reverse Proxy |
| `ADMIN_EMAIL` | `admin@example.org`     | Das erste Konto, beim ersten Start angelegt                 |
| `TRUST_PROXY` | `auto`                  | Wessen `X-Forwarded-For` zählt                              |
| `DEMO`        | aus                     | `1` beginnt mit ausgedachten Notizen                        |

## Was ist wo

| Ordner    | Inhalt                                                                 |
| --------- | ---------------------------------------------------------------------- |
| `shared/` | Name, Bereiche, Texte auf Deutsch und Englisch, was eine Notiz ist     |
| `server/` | Konten, Werkbank und die Notizen, zusammengesetzt in `app.ts`          |
| `src/`    | Die Seite im Browser                                                   |
| `public/` | Das Logo und die Symbole daraus                                        |
| `pages/`  | Die Webseite auf GitHub Pages: <https://motom001.github.io/domusarca/> |

Die Notizen sind ein Beispiel aus dem Grundgerüst und machen dem ersten echten Teil der App Platz.

## Releases

Jeden Montag erhöht ein Pull Request die Version aus den Commits seit dem letzten Release (`.github/workflows/release.yml`, [Regeln](https://github.com/motom001/basis-app/blob/main/AGENTS.de.md#releases)); Actions → Release → Run workflow macht es sofort. Dafür braucht es das Secret `RELEASE_TOKEN`: ein Fine-grained Token nur für dieses Repository, mit Contents und Pull requests auf **Read and write**.

## Lizenz

[Apache-2.0](LICENSE)
