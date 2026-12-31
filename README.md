# DomusArca

**English** · [Deutsch](README.de.md)

<img src="public/logo.svg" alt="" width="96" height="96" />

A household budget app that runs at home.

**Status:** the first version is being built ([milestone](https://github.com/motom001/domusarca/milestone/1)). It is made with the packages of [basis-app](https://github.com/motom001/basis-app).

## Try it

```sh
npm install
npm run dev
```

The terminal shows the address and the first account (`admin@example.org` with a password that is shown only once). Open the example to look around in a made-up household. To start over, delete the folder `.data`.

## For people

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
| `src/`              | The page in the browser, the book itself in `src/book/`                 |
| `public/`           | The logo and the icons made from it                                     |
| `pages/`            | The website on GitHub Pages: <https://motom001.github.io/domusarca/>    |

## API

Everything the page does goes through `/api/v1`, and scripts may use it too. Create a key under _My account → API keys_ and send it along:

```sh
curl -H "Authorization: Bearer bas_key_…" http://localhost:3000/api/v1/books
```

`/api/v1/openapi.json` describes every address and field. Amounts are whole cents, less than zero for money that goes out.

## Releases

Every Monday a pull request raises the version from the commits since the last release (`.github/workflows/release.yml`, [rules](https://github.com/motom001/basis-app/blob/main/AGENTS.md#releases)); Actions → Release → Run workflow does it at once. It needs the secret `RELEASE_TOKEN`: a fine-grained token for this repository only, with Contents and Pull requests **Read and write**.

## Licence

[Apache-2.0](LICENSE)
