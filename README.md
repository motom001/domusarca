# DomusArca

**English** · [Deutsch](README.de.md)

<img src="public/logo.svg" alt="" width="96" height="96" />

A household budget app that runs at home.

**Manual, with pictures:** <https://motom001.github.io/domusarca/manual.html>

**Status:** the first version is ready to try. Get to know it with the made-up example or a copy of your figures before you rely on it. It is made with the packages of [basis-app](https://github.com/motom001/basis-app).

## On your server

You need Docker, for example on a NAS (amd64 or arm64). There is nothing to build.

1. Make a folder for DomusArca with an empty folder `data` in it, and put [`docker-compose.yml`](docker-compose.yml) beside `data`. If port 8090 is taken, change it there.
2. Start it with `docker compose up -d`, or make a project from this folder in the Docker app of your NAS.
3. Read the first account and its password in the log (`docker compose logs domusarca`). The password is shown only after the first start; change it under _My account_.
4. Open `http://<your server>:8090`. The address `localhost:3000` in the log counts only inside the container.

If you did not note the password and have entered nothing yet, stop the container, empty `data` and start again.

**Update:** `docker compose pull`, then `docker compose up -d`. Your data stays in `data`. To go back to an earlier version, bring back a copy of `data` from before the update too.

**Back up:** `docker compose stop`, copy the whole folder `data` to another device, `docker compose start`. To restore, stop, put the copy in place of `data`, and start. DomusArca also keeps a daily copy of the books for 14 days in `data/backups`; those lie on the same disk and hold no accounts of people.

The container gives up root right after the start and can write only to `data`. The tag `next` always holds the newest state; every build also has a tag of its own (`sha-…`).

Passkeys and access from outside need https: put a reverse proxy in front and set `DOMUSARCA_PUBLIC_URL` to its address.

## Try it

```sh
npm install
npm run dev
```

The terminal shows the address and the first account (`admin@example.org` with a password that is shown only once). Open the example to look around in a made-up household. To start over, delete the folder `.data`.

## Without Docker

```sh
npm run build
npm start
```

Every setting is optional and comes from the environment, with `DOMUSARCA_` in front (`DOMUSARCA_PORT=8080 npm start`):

| Setting       | Default                 | What it is                                         |
| ------------- | ----------------------- | -------------------------------------------------- |
| `PORT`        | `3000`                  | The port                                           |
| `DATA_DIR`    | `.data`                 | Database and server key; back up both together     |
| `PUBLIC_URL`  | `http://localhost:PORT` | The address people use, such as your reverse proxy |
| `ADMIN_EMAIL` | `admin@example.org`     | The first account, made on the first start         |
| `TRUST_PROXY` | `auto`                  | Whose `X-Forwarded-For` counts                     |

## Where is what

| Folder              | Content                                                                 |
| ------------------- | ----------------------------------------------------------------------- |
| `shared/`           | What a book is made of, money and days, the texts in English and German |
| `server/`           | Accounts and Workbench, put together in `app.ts`                        |
| `server/household/` | The books: database, API, everything that is worked out                 |
| `server/imports/`   | The move from Actual                                                    |
| `src/`              | The page in the browser, the book itself in `src/book/`                 |
| `public/`           | The logo and the icons made from it                                     |
| `pages/`            | The website on GitHub Pages: <https://motom001.github.io/domusarca/>    |

## API

Everything the page does goes through `/api/v1`, and scripts may use it too. Create a key under _My account → API keys_ and send it along:

```sh
curl -H "Authorization: Bearer bas_key_…" http://localhost:3000/api/v1/books
```

`/api/v1/openapi.json` describes every address and field. Amounts are whole cents, less than zero for money that goes out.

## Taking your figures along

Under _Set up the book → Name and data_ you get everything in the book as one JSON file, and the bookings as a table (CSV) for Excel and other spreadsheets. The JSON file makes a new book again, on the same server or another one: choose _Bring a book back_ there or on the page where books begin. It holds no members and no history of changes, so it does not replace the backup of `data`.

## Moving over from Actual

In Actual, open _Settings → Export data_ and choose the ZIP file under _Household book → Read in files_. The page first shows what would come. Accounts, categories, splits, transfers, schedules and budgets come along, and at the end the balance of each account is compared. Actual itself is not touched. A later export adds only what is new.

On the command line, on the machine with the data folder (in the container, put the file into `data` and write `docker compose exec domusarca node server/migrate.ts /data/export.zip`):

```sh
node server/migrate.ts export.zip --look   # only says what would come
node server/migrate.ts export.zip
```

Through the API, `POST /api/v1/imports/actual` makes a new book and `POST /api/v1/books/{book}/imports/actual` adds to one.

## Releases

Every Monday a pull request raises the version from the commits since the last release (`.github/workflows/release.yml`, [rules](https://github.com/motom001/basis-app/blob/main/AGENTS.md#releases)); Actions → Release → Run workflow does it at once. It needs the secret `RELEASE_TOKEN`: a fine-grained token for this repository only, with Contents and Pull requests **Read and write**.

## Licence

[Apache-2.0](LICENSE)
