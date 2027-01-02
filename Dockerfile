# DomusArca as an image. Build it yourself: docker build -t domusarca . ; run it with docker-compose.yml.

# The digest keeps the base the same until Dependabot moves it.
FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html tsconfig.json vite.config.ts ./
COPY public public
COPY shared shared
COPY server server
COPY src src
# The manual, for the search of the Workbench.
COPY pages/manual.html pages/manual.html
COPY pages/de/handbuch.html pages/de/handbuch.html
# Changes with every build, so it stands after the packages: they stay in the cache.
ARG APP_VERSION=""
RUN APP_VERSION="$APP_VERSION" npm run build \
  && npm prune --omit=dev --no-audit --no-fund \
  && find server shared -name '*.test.ts' -delete

# Node.js on Alpine, upgraded and checked by basis-app for the whole family. Dependabot brings each new one:
# https://github.com/motom001/basis-app/blob/main/docs/guides/licenses.md
FROM ghcr.io/motom001/basis-app-node:26@sha256:9b8a04870c8fdbbd76c45570794ddfd139f1a2104a514aa77ab04663c84e5d77
# Who this app is, for apps that show containers. The id never changes:
# https://github.com/motom001/basis-app/blob/main/docs/guides/container-labels.md
LABEL de.basis-app.schema="1" \
      de.basis-app.id="domusarca" \
      org.opencontainers.image.title="DomusArca" \
      org.opencontainers.image.description="A household budget app that runs at home" \
      org.opencontainers.image.source="https://github.com/motom001/domusarca" \
      org.opencontainers.image.licenses="Apache-2.0"
ENV NODE_ENV=production DOMUSARCA_PORT=3000 DOMUSARCA_DATA_DIR=/data
WORKDIR /app
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/package.json ./
COPY --from=build /app/public public
COPY --from=build /app/shared shared
COPY --from=build /app/server server
COPY --from=build /app/pages pages
COPY --from=build /app/dist dist
RUN mkdir -p /data && chown node:node /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD ["sh", "-c", "wget -q -O /dev/null \"http://127.0.0.1:${DOMUSARCA_PORT:-3000}/api/status\" || exit 1"]
# Starts as root only to hand over the data folder; launch.ts drops root before the app is loaded.
CMD ["node", "server/launch.ts"]
