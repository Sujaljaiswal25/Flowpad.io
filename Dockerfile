# syntax=docker/dockerfile:1
#
# Production images, one target per service (deploy/compose.yml builds them):
#   web          Next.js standalone server              port 3000
#   http-server  Express API                            port 4000
#   ws-server    WebSocket server (+ internal listener) port 8080 (+ 8081, never public)
#   migrate      runs `prisma migrate deploy` once, then exits
#
# Debian (glibc), not Alpine: @node-rs/argon2 ships a prebuilt glibc binary, and an Alpine
# image would need its own install (LLD 5.2).
#
# web needs its public URLs at BUILD time (Next.js inlines NEXT_PUBLIC_*):
#   docker build --target web \
#     --build-arg NEXT_PUBLIC_API_URL=https://example.com/api/v1 \
#     --build-arg NEXT_PUBLIC_WS_URL=wss://example.com/ws .

ARG NODE_IMAGE=node:24-bookworm-slim

# ---------- base: Node and pnpm (the version in package.json "packageManager") ----------
FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    HUSKY=0 \
    TURBO_TELEMETRY_DISABLED=1 \
    NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo

# ---------- manifests: only what pnpm install reads, so source edits keep installs cached ----------
# Add a line here when a new workspace package is created.
FROM base AS manifests
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/web/package.json apps/web/
COPY apps/http-server/package.json apps/http-server/
COPY apps/ws-server/package.json apps/ws-server/
COPY packages/common/package.json packages/common/
COPY packages/config/package.json packages/config/
COPY packages/db/package.json packages/db/
RUN corepack install

# ---------- build: every dependency plus the sources ----------
FROM manifests AS build
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile
COPY . .

FROM build AS build-servers
# Turbo builds the dependencies first: prisma generate, @repo/common, @repo/db.
RUN pnpm turbo run build --filter=http-server --filter=ws-server

FROM build AS build-web
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_WS_URL
RUN test -n "$NEXT_PUBLIC_API_URL" && test -n "$NEXT_PUBLIC_WS_URL" \
    || { echo "Set the NEXT_PUBLIC_API_URL and NEXT_PUBLIC_WS_URL build args." >&2; exit 1; }
# Loose env mode: turbo passes the build args through to next build.
RUN pnpm turbo run build --filter=web --env-mode=loose \
    && mkdir -p apps/web/public

# ---------- web ----------
FROM ${NODE_IMAGE} AS web
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000
WORKDIR /repo
COPY --from=build-web --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build-web --chown=node:node /repo/apps/web/.next/static apps/web/.next/static
COPY --from=build-web --chown=node:node /repo/apps/web/public apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]

# ---------- http-server: production dependencies only, plus the built code ----------
# Packages named one by one: "http-server..." would also select devDependency workspace
# packages (@repo/config and its ESLint and TypeScript tooling).
FROM manifests AS http-server
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --ignore-scripts \
      --filter http-server --filter @repo/common --filter @repo/db
COPY --from=build-servers /repo/packages/common/dist packages/common/dist
COPY --from=build-servers /repo/packages/db/dist packages/db/dist
COPY --from=build-servers /repo/apps/http-server/dist apps/http-server/dist
ENV NODE_ENV=production
WORKDIR /repo/apps/http-server
USER node
EXPOSE 4000
CMD ["node", "dist/index.js"]

# ---------- ws-server ----------
FROM manifests AS ws-server
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --ignore-scripts \
      --filter ws-server --filter @repo/common --filter @repo/db
COPY --from=build-servers /repo/packages/common/dist packages/common/dist
COPY --from=build-servers /repo/packages/db/dist packages/db/dist
COPY --from=build-servers /repo/apps/ws-server/dist apps/ws-server/dist
ENV NODE_ENV=production
WORKDIR /repo/apps/ws-server
USER node
EXPOSE 8080
CMD ["node", "dist/index.js"]

# ---------- migrate: the Prisma CLI and the migrations (needs DATABASE_URL) ----------
FROM manifests AS migrate
# Prisma's schema engine is a native binary that needs OpenSSL to pick the right build.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts --filter "@repo/db"
COPY packages/db/prisma packages/db/prisma
COPY packages/db/prisma7.config.ts packages/db/
WORKDIR /repo/packages/db
# pnpm-workspace.yaml blocks the install script that downloads the schema engine, and the
# CLI would fetch it on first use, so fetch it now (as root): the container runs as node.
RUN node_modules/.bin/prisma version
USER node
CMD ["node_modules/.bin/prisma", "migrate", "deploy", "--config", "prisma7.config.ts"]
