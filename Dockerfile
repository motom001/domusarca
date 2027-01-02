# DomusArca as an image. Build it yourself: docker build -t domusarca . ; run it with docker-compose.yml.

# The digest keeps the base the same until Dependabot moves it.
FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS base

FROM base AS build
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

FROM base
LABEL org.opencontainers.image.title="DomusArca" \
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
# Alpine packages fresh at every build. DomusArca runs only node; the package managers of the base image would
# bring their own dependencies with known holes.
RUN apk upgrade --no-cache \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
     /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg \
  && mkdir -p /data && chown node:node /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD ["sh", "-c", "wget -q -O /dev/null \"http://127.0.0.1:${DOMUSARCA_PORT:-3000}/api/status\" || exit 1"]
# Starts as root only to hand over the data folder; launch.ts drops root before the app is loaded.
CMD ["node", "server/launch.ts"]
