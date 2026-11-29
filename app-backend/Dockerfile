# VOJAĜO app container: web app and /api/* on Node (api/router.js via the D1/R2 shims).
#
# Build context is the repository root (api/, db/ and the site sources live outside this
# folder): the CI builds it with `docker buildx build -f app-backend/Dockerfile .`
# (ES-ADR-018), locally use docker-compose.build.yml.
#
# Two stages: public/ is a build result (npm run build, scripts/build-site.mjs) and not in
# git. The first stage builds it; the second takes only the result, not the dev tools.
FROM node:22-slim AS site-builder
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci
COPY src ./src
COPY scripts ./scripts
# Everything that goes into the images, only so the build can show the source fingerprint
# (scripts/source-fingerprint.mjs, ES-ADR-016); nothing of it is used for the site itself.
COPY api ./api
COPY db ./db
COPY app-backend ./app-backend
COPY tracker-backend ./tracker-backend
COPY docker-compose.yml ./
# The map tile key is not part of the image: the server writes it into the page at runtime
# from its CARTO_API_KEY variable (app-backend/src/static.js, ES-ADR-018 point 6).
# Build number and commit for More → Status → App ("Build 142 · a1b2c3d"); the CI passes
# them (ES-ADR-018). The image has no .git; without values the app shows a content hash.
ARG BUILD_NUMBER=""
ARG BUILD_COMMIT=""
ENV BUILD_NUMBER=${BUILD_NUMBER} BUILD_COMMIT=${BUILD_COMMIT}
RUN npm run build

# Verzeichnistiefe im Image bewusst identisch zum lokalen Checkout gehalten
# (/app/api, /app/app-backend/src, ...) — server.js/d1-shim.js verwenden
# relative Pfade wie im Repo (../../api/router.js, ../../db/schema.sql), die
# so ohne Sonderfälle/Environment-Overrides auch im Container stimmen.
#
# node:22-slim (Debian, glibc) — wie tracker-backend/Dockerfile, aus
# demselben Grund: better-sqlite3 bringt fertig kompilierte Binärdateien nur
# für glibc-Linux mit.
FROM node:22-slim

WORKDIR /app
COPY app-backend/package.json app-backend/package-lock.json ./app-backend/
# --ignore-scripts: better-sqlite3 ships prebuilt binaries for linux-x64; without the flag
# npm ci runs node-gyp, which needs Python and a compiler that node:22-slim does not have
# (failed deploy 2026-11-28).
RUN cd app-backend && npm ci --omit=dev --ignore-scripts

COPY db ./db
COPY api ./api
COPY --from=site-builder /build/public ./public
COPY app-backend/src ./app-backend/src

# Die Datenbank (geteilt mit dem ingest-Container) und die Fotos liegen in
# einem Volume, nicht im Image.
# Run as the unprivileged "node" user from the base image (SEC-9). A new volume takes
# this ownership; an existing one needs a one-time chown (app-backend/README.md).
RUN mkdir -p /data/fotos && chown -R node:node /data
USER node
VOLUME ["/data"]
ENV APP_DB_PATH=/data/vojago.db
ENV APP_PHOTOS_PATH=/data/fotos

EXPOSE 8080

CMD ["node", "app-backend/src/server.js"]
