# DomusArca

[English](README.md) · **Deutsch**

<img src="public/logo.svg" alt="" width="96" height="96" />

Ein Haushaltsbuch, das zu Hause läuft.

**Stand:** Die erste Version entsteht gerade ([Meilenstein](https://github.com/motom001/domusarca/milestone/1)). Sie ist aus den Paketen der [basis-app](https://github.com/motom001/basis-app/blob/main/README.de.md) gebaut.

## Ausprobieren

```sh
npm install
npm run dev
```

Im Terminal stehen die Adresse und das erste Konto (`admin@example.org` mit einem Passwort, das nur einmal gezeigt wird). Öffne das Beispiel, um dich in einem erfundenen Haushalt umzusehen. Um neu anzufangen, lösche den Ordner `.data`.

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

## Was ist wo

| Ordner              | Inhalt                                                                     |
| ------------------- | -------------------------------------------------------------------------- |
| `shared/`           | Woraus ein Buch besteht, Geld und Tage, die Texte auf Deutsch und Englisch |
| `server/`           | Konten und Werkbank, zusammengesetzt in `app.ts`                           |
| `server/household/` | Die Bücher: Datenbank, API und alles, was berechnet wird                   |
| `src/`              | Die Seite im Browser, das Buch selbst in `src/book/`                       |
| `public/`           | Das Logo und die Symbole daraus                                            |
| `pages/`            | Die Webseite auf GitHub Pages: <https://motom001.github.io/domusarca/>     |

## API

Alles, was die Seite tut, geht über `/api/v1`, und auch Skripte dürfen sie benutzen. Lege unter _Mein Konto → API-Schlüssel_ einen Schlüssel an und schicke ihn mit:

```sh
curl -H "Authorization: Bearer bas_key_…" http://localhost:3000/api/v1/books
```

`/api/v1/openapi.json` beschreibt jede Adresse und jedes Feld. Beträge sind ganze Cent, unter null für Geld, das hinausgeht.

## Releases

Jeden Montag erhöht ein Pull Request die Version aus den Commits seit dem letzten Release (`.github/workflows/release.yml`, [Regeln](https://github.com/motom001/basis-app/blob/main/AGENTS.de.md#releases)); Actions → Release → Run workflow macht es sofort. Dafür braucht es das Secret `RELEASE_TOKEN`: ein Fine-grained Token nur für dieses Repository, mit Contents und Pull requests auf **Read and write**.

## Lizenz

[Apache-2.0](LICENSE)
