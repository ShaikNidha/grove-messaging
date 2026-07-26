# Build context = ./backend
FROM node:20-bookworm-slim AS build
WORKDIR /app
# bcrypt is a native module — needs a toolchain to build
RUN apt-get update && apt-get install -y python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json ./
RUN npm install
COPY tsconfig.json tsconfig.build.json drizzle.config.ts ./
COPY src ./src
COPY scripts ./scripts
COPY drizzle ./drizzle
RUN npm run build

FROM node:20-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/drizzle ./drizzle
RUN mkdir -p /data/uploads
EXPOSE 3000
# migrate-then-start
CMD ["sh", "-c", "node dist/src/db/migrate.js && node dist/src/index.js"]
