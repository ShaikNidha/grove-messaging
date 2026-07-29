# Build context = repo root (see docker-compose.yml), NOT ./backend.
# This is deliberate: package-lock.json lives at the workspace root, and `npm ci` needs
# it in the context. A per-package context can only run `npm install`, which re-resolves
# every ^range at build time and makes the image non-reproducible.

# A registry read can drop mid-install (observed: ECONNRESET on a green commit).
# npm's default is 2 retries; the install is the only network-dependent step in the
# build, so it is worth making it stubborn rather than re-running the whole job.
FROM node:20-bookworm-slim AS npmbase
ENV NPM_CONFIG_FETCH_RETRIES=5 \
    NPM_CONFIG_FETCH_RETRY_MINTIMEOUT=2000 \
    NPM_CONFIG_FETCH_RETRY_MAXTIMEOUT=120000

# ---- runtime dependencies only (no devDependencies) ----
FROM npmbase AS proddeps
WORKDIR /app
# bcrypt is a native module — needs a toolchain to build
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/
RUN npm ci --omit=dev --workspace backend --include-workspace-root

# ---- build (needs devDependencies for tsc) ----
FROM npmbase AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/
RUN npm ci --workspace backend --include-workspace-root
COPY backend/tsconfig.json backend/tsconfig.build.json backend/drizzle.config.ts ./backend/
COPY backend/src ./backend/src
COPY backend/scripts ./backend/scripts
# tsconfig has rootDir "." and includes src + scripts, so this emits
# backend/dist/src/** and backend/dist/scripts/**.
RUN npm -w backend run build

# ---- runtime ----
FROM node:20-bookworm-slim AS runtime
ENV NODE_ENV=production
# Copy the whole workspace layout so npm's hoisted root node_modules resolves exactly
# as it did at install time. Only the prod-deps tree comes across — no devDependencies.
COPY --from=proddeps /app /app
COPY --from=build /app/backend/dist /app/backend/dist
COPY backend/drizzle /app/backend/drizzle
# A fresh named volume inherits the mount point's ownership, so chown before USER
# is what lets the non-root process write attachments to /data/uploads.
RUN mkdir -p /data/uploads && chown -R node:node /data/uploads
USER node
WORKDIR /app/backend
EXPOSE 3000
# migrate-then-start. `migrationsFolder: './drizzle'` is CWD-relative, which is why
# WORKDIR is the package directory and not /app.
CMD ["sh", "-c", "node dist/src/db/migrate.js && node dist/src/index.js"]
