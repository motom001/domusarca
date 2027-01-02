# DomusArca

[English](README.md) · **Deutsch**

[![Release](https://img.shields.io/github/v/release/motom001/domusarca?label=Release)](https://github.com/motom001/domusarca/releases/latest)
[![Lizenz](https://img.shields.io/badge/Lizenz-Apache--2.0-blue)](LICENSE)
[![Projekt unterstützen](https://img.shields.io/badge/Unterst%C3%BCtzen-GitHub_Sponsors-ea4aaa?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/motom001)

<img src="public/logo.svg" alt="" width="96" height="96" />

DomusArca ist ein Haushaltsbuch für Familien und Alleinstehende, das zu Hause läuft und zeigt, was noch frei ist und wohin eure Pläne führen.

Bilder, Handbuch und die ersten Schritte: **[Webseite](https://motom001.github.io/domusarca/de/)** und **[Handbuch](https://motom001.github.io/domusarca/de/handbuch.html)**. Hier ist der technische Teil.

**Stand:** Die erste Version ist zum Ausprobieren da. Lerne sie mit dem erfundenen Beispiel oder einer Kopie deiner Zahlen kennen, bevor du dich auf sie verlässt. Sie ist aus den Paketen der [basis-app](https://github.com/motom001/basis-app/blob/main/README.de.md) gebaut.

## Auf deinem Server

Es gibt zwei Wege, und zu bauen gibt es nichts: mit Docker, zum Beispiel auf einem NAS, oder [mit apt](#mit-apt-auf-debian-oder-ubuntu) auf Debian oder Ubuntu. Beide laufen auf amd64 und arm64.

### Mit Docker

1. Lege einen Ordner für DomusArca an, darin einen leeren Ordner `data`, und lege die [`docker-compose.yml`](docker-compose.yml) neben `data`. Ist Port 8090 belegt, ändere ihn dort.
2. Starte mit `docker compose up -d`, oder lege in der Docker-App deines NAS aus diesem Ordner ein Projekt an.
3. Öffne `http://<dein Server>:8090` und richte DomusArca ein: Sprache, dein Konto, fertig. Mach das gleich nach dem Start, denn wer die frische App zuerst öffnet, richtet sie ein.

**Aktualisieren:** `docker compose pull`, dann `docker compose up -d`. Deine Daten bleiben in `data`. Willst du zu einer früheren Version zurück, spiele auch eine Kopie von `data` von vor dem Update ein.

**Sichern:** `docker compose stop`, den ganzen Ordner `data` auf ein anderes Gerät kopieren, `docker compose start`. Zum Wiederherstellen stoppen, die Kopie an die Stelle von `data` legen und starten. DomusArca hebt außerdem 14 Tage lang jeden Tag eine Kopie der Bücher in `data/backups` auf; sie liegt auf derselben Platte und enthält keine Konten der Menschen.

Der Container gibt gleich nach dem Start die Root-Rechte ab und kann nur in `data` schreiben. Das Tag `next` enthält immer den neuesten Stand; jeder Bau hat außerdem ein eigenes Tag (`sha-…`).

### Mit apt, auf Debian oder Ubuntu

Für Debian 13, Ubuntu 24.04 oder neuer, auch auf einem Raspberry Pi mit 64-Bit-System:

```sh
sudo curl -fsSLo /etc/apt/sources.list.d/basis-app.sources https://apt.basis-app.de/basis-app.sources
sudo apt update
sudo apt install domusarca
```

Vor `apt update` kannst du [den Fingerabdruck des Schlüssels vergleichen](https://apt.basis-app.de/#key). Öffne danach `http://<dein Server>:8090` und richte DomusArca gleich nach der Installation ein.

| Ort                            | Was es ist                                                                          |
| ------------------------------ | ----------------------------------------------------------------------------------- |
| `/var/lib/domusarca`           | Die Daten; was oben über `data` steht, gilt für diesen Ordner                       |
| `/etc/domusarca/domusarca.env` | Deine Einstellungen, etwa `DOMUSARCA_PORT=8095`; ein Update lässt sie, wie sie sind |
| Dienst `domusarca`             | Startet mit dem Rechner: `systemctl status domusarca`, `journalctl -u domusarca`    |

Nach einer Änderung der Einstellungen: `sudo systemctl restart domusarca`.

**Aktualisieren:** `sudo apt update`, dann `sudo apt upgrade`.

**Sichern,** und die Datei sorgfältig auf einem anderen Gerät aufbewahren, denn sie enthält alles:

```sh
sudo systemctl stop domusarca
sudo tar -C /var/lib -czf domusarca.tar.gz domusarca
sudo systemctl start domusarca
```

Zum Wiederherstellen:

```sh
sudo systemctl stop domusarca
sudo mv /var/lib/domusarca /var/lib/domusarca.old
sudo tar -C /var/lib -xzf domusarca.tar.gz
sudo systemctl start domusarca
```

**Entfernen:** `sudo apt remove domusarca`. Deine Daten bleiben in `/var/lib/domusarca`, auch mit `apt purge`; wer sie nicht mehr will, löscht den Ordner.

### Zugriff von außen

Passkeys und der Zugriff von außen brauchen https: Stelle einen Reverse Proxy davor und trage seine Adresse als `DOMUSARCA_PUBLIC_URL` ein.

## Ausprobieren

```sh
npm install
npm run dev
```

Im Terminal steht die Adresse. Öffne sie, richte dein Konto ein und öffne dann das Beispiel, um dich in einem erfundenen Haushalt umzusehen. Um neu anzufangen, lösche den Ordner `.data`.

## Aus dem Quellcode

```sh
npm run build
npm start
```

Jede Einstellung ist freiwillig und kommt aus der Umgebung, mit `DOMUSARCA_` davor (`DOMUSARCA_PORT=8080 npm start`):

| Einstellung   | Vorgabe                 | Was es ist                                                             |
| ------------- | ----------------------- | ---------------------------------------------------------------------- |
| `PORT`        | `3000`                  | Der Port                                                               |
| `DATA_DIR`    | `.data`                 | Datenbank und Server-Schlüssel; beide zusammen sichern                 |
| `PUBLIC_URL`  | `http://localhost:PORT` | Die Adresse für die Menschen, etwa die deines Reverse Proxy            |
| `TRUST_PROXY` | `auto`                  | Wessen `X-Forwarded-For` zählt                                         |
| `LOG_LEVEL`   | `info`                  | Wie viel das Protokoll erzählt, bis ein Admin es in der Werkbank wählt |

## Was ist wo

| Ordner              | Inhalt                                                                     |
| ------------------- | -------------------------------------------------------------------------- |
| `shared/`           | Woraus ein Buch besteht, Geld und Tage, die Texte auf Deutsch und Englisch |
| `server/`           | Konten und Werkbank, zusammengesetzt in `app.ts`                           |
| `server/household/` | Die Bücher: Datenbank, API und alles, was berechnet wird                   |
| `server/imports/`   | Der Umzug aus Actual                                                       |
| `src/`              | Die Seite im Browser, das Buch selbst in `src/book/`                       |
| `public/`           | Das Logo und die Symbole daraus                                            |
| `docs/`             | Für wen DomusArca da ist: die Personas und der übliche Gebrauch            |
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
