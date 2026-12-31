# DomusArca

**English** · [Deutsch](README.de.md)

<img src="public/logo.svg" alt="" width="96" height="96" />

A household budget app that runs at home.

**Status:** just started. So far this is the scaffold of [basis-app](https://github.com/motom001/basis-app) with sign-in, settings and made-up notes; there is no budget in it yet.

## Try it

```sh
npm install
npm run dev
```

The terminal shows the address and the first account (`admin@example.org` with a password that is shown only once). The notes are made up. To start over, delete the folder `.data`.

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
| `DEMO`        | off                     | `1` starts with made-up notes                      |

## Where is what

| Folder    | Content                                                              |
| --------- | -------------------------------------------------------------------- |
| `shared/` | Name, areas, texts in English and German, what a note is             |
| `server/` | Accounts, Workbench and the notes, put together in `app.ts`          |
| `src/`    | The page in the browser                                              |
| `public/` | The logo and the icons made from it                                  |
| `pages/`  | The website on GitHub Pages: <https://motom001.github.io/domusarca/> |

The notes are an example from the scaffold and make way for the first real part of the app.

## Releases

Every Monday a pull request raises the version from the commits since the last release (`.github/workflows/release.yml`, [rules](https://github.com/motom001/basis-app/blob/main/AGENTS.md#releases)); Actions → Release → Run workflow does it at once. It needs the secret `RELEASE_TOKEN`: a fine-grained token for this repository only, with Contents and Pull requests **Read and write**.

## Licence

[Apache-2.0](LICENSE)
