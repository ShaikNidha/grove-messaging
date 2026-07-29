# Build context = repo root (see docker-compose.yml), NOT ./frontend.
# Same reason as the backend image: package-lock.json lives at the workspace root and
# `npm ci` needs it in the context to install the exact resolved tree.

FROM node:20-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY frontend/package.json ./frontend/
RUN npm ci --workspace frontend --include-workspace-root
COPY frontend/ ./frontend/
# `tsc -b && vite build` — emits frontend/dist
RUN npm -w frontend run build

FROM nginx:1.27-alpine AS runtime
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
# nginx's master process needs root to bind :80 and to write its pidfile; its worker
# processes already drop to the unprivileged `nginx` user. Running the master as
# non-root means moving to port 8080, which changes nginx.conf and the compose port
# contract — out of scope here, and tracked separately.
EXPOSE 80
