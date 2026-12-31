# DomusArca

[English](README.md) · **Deutsch**

<img src="public/logo.svg" alt="" width="96" height="96" />

Ein Haushaltsbuch, das zu Hause läuft.

**Handbuch mit Bildern:** <https://motom001.github.io/domusarca/de/handbuch.html>

**Stand:** Die erste Version ist zum Ausprobieren da. Lerne sie mit dem erfundenen Beispiel oder einer Kopie deiner Zahlen kennen, bevor du dich auf sie verlässt. Sie ist aus den Paketen der [basis-app](https://github.com/motom001/basis-app/blob/main/README.de.md) gebaut.

## Auf deinem Server

Du brauchst Docker, zum Beispiel auf einem NAS (amd64 oder arm64). Zu bauen gibt es nichts.

1. Lege einen Ordner für DomusArca an, darin einen leeren Ordner `data`, und lege die [`docker-compose.yml`](docker-compose.yml) neben `data`. Ist Port 8090 belegt, ändere ihn dort.
2. Starte mit `docker compose up -d`, oder lege in der Docker-App deines NAS aus diesem Ordner ein Projekt an.
3. Das erste Konto und sein Passwort stehen im Protokoll (`docker compose logs domusarca`). Das Passwort erscheint nur nach dem ersten Start; ändere es unter _Mein Konto_.
4. Öffne `http://<dein Server>:8090`. Die Adresse `localhost:3000` im Protokoll gilt nur innerhalb des Containers.

Hast du das Passwort nicht notiert und noch nichts eingetragen, stoppe den Container, leere `data` und starte neu.

**Aktualisieren:** `docker compose pull`, dann `docker compose up -d`. Deine Daten bleiben in `data`. Willst du zu einer früheren Version zurück, spiele auch eine Kopie von `data` von vor dem Update ein.

**Sichern:** `docker compose stop`, den ganzen Ordner `data` auf ein anderes Gerät kopieren, `docker compose start`. Zum Wiederherstellen stoppen, die Kopie an die Stelle von `data` legen und starten. DomusArca hebt außerdem 14 Tage lang jeden Tag eine Kopie der Bücher in `data/backups` auf; sie liegt auf derselben Platte und enthält keine Konten der Menschen.

Der Container gibt gleich nach dem Start die Root-Rechte ab und kann nur in `data` schreiben. Das Tag `next` enthält immer den neuesten Stand; jeder Bau hat außerdem ein eigenes Tag (`sha-…`).

Passkeys und der Zugriff von außen brauchen https: Stelle einen Reverse Proxy davor und trage seine Adresse als `DOMUSARCA_PUBLIC_URL` ein.

## Ausprobieren

```sh
npm install
npm run dev
```

Im Terminal stehen die Adresse und das erste Konto (`admin@example.org` mit einem Passwort, das nur einmal gezeigt wird). Öffne das Beispiel, um dich in einem erfundenen Haushalt umzusehen. Um neu anzufangen, lösche den Ordner `.data`.

## Ohne Docker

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
| `server/imports/`   | Der Umzug aus Actual                                                       |
| `src/`              | Die Seite im Browser, das Buch selbst in `src/book/`                       |
| `public/`           | Das Logo und die Symbole daraus                                            |
| `pages/`            | Die Webseite auf GitHub Pages: <https://motom001.github.io/domusarca/>     |

## API

Alles, was die Seite tut, geht über `/api/v1`, und auch Skripte dürfen sie benutzen. Lege unter _Mein Konto → API-Schlüssel_ einen Schlüssel an und schicke ihn mit:

```sh
curl -H "Authorization: Bearer bas_key_…" http://localhost:3000/api/v1/books
```

`/api/v1/openapi.json` beschreibt jede Adresse und jedes Feld. Beträge sind ganze Cent, unter null für Geld, das hinausgeht.

## Deine Zahlen mitnehmen

Unter _Buch einrichten → Name und Daten_ bekommst du alles aus dem Buch als eine JSON-Datei und die Buchungen als Tabelle (CSV) für Excel und andere Tabellenprogramme. Aus der JSON-Datei wird wieder ein neues Buch, auf demselben Server oder einem anderen: Wähle dort oder auf der Seite, auf der Bücher beginnen, _Buch zurückholen_. Mitglieder und die Liste der Änderungen stehen nicht darin, deshalb ersetzt sie nicht die Sicherung von `data`.

## Umzug aus Actual

Öffne in Actual _Settings → Export data_ (Daten exportieren) und wähle die ZIP-Datei unter _Haushaltsbuch → Dateien einlesen_. Die Seite zeigt zuerst, was mitkäme. Konten, Kategorien, Aufteilungen, Umbuchungen, Termine und Budgets kommen mit, und am Ende wird der Stand jedes Kontos verglichen. Actual selbst bleibt unberührt. Ein späterer Export ergänzt nur, was neu ist.

Auf der Kommandozeile, auf dem Rechner mit dem Datenordner (im Container: die Datei in `data` legen und `docker compose exec domusarca node server/migrate.ts /data/export.zip` eingeben):

```sh
node server/migrate.ts export.zip --look   # sagt nur, was mitkäme
node server/migrate.ts export.zip
```

Über die API legt `POST /api/v1/imports/actual` ein neues Buch an, und `POST /api/v1/books/{book}/imports/actual` ergänzt ein vorhandenes.

## Releases

Jeden Montag erhöht ein Pull Request die Version aus den Commits seit dem letzten Release (`.github/workflows/release.yml`, [Regeln](https://github.com/motom001/basis-app/blob/main/AGENTS.de.md#releases)); Actions → Release → Run workflow macht es sofort. Dafür braucht es das Secret `RELEASE_TOKEN`: ein Fine-grained Token nur für dieses Repository, mit Contents und Pull requests auf **Read and write**.

## Lizenz

[Apache-2.0](LICENSE)
