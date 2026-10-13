# Excalidraw Clone

Whiteboard with real-time collaboration and AI text-to-diagram. Monorepo with a Next.js
frontend (`apps/web`), an Express API (`apps/http-server`) and a WebSocket server
(`apps/ws-server`). See `docs/` for the PRD, LLD and plan.

## Requirements

- Node.js 24 or newer
- pnpm 11.25.0 (`corepack enable` picks it up from `package.json`)
- Docker, for PostgreSQL

## Setup

1. **Install dependencies**

   ```sh
   pnpm install
   ```

2. **Environment variables**

   ```sh
   cp .env.example .env
   ```

   Not available yet: `.env.example` comes in task 0.7. Until then the servers need no
   variables and use the default ports (`HTTP_PORT=4000`, `WS_PORT=8080`). The full list
   is in `docs/LLD.md` section 11.

3. **Start PostgreSQL**

   ```sh
   docker compose up -d
   ```

   Not available yet: `docker-compose.yml` comes in task 0.5.

4. **Run database migrations**

   ```sh
   pnpm db:migrate
   ```

   Not available yet: Prisma and the `db:*` scripts come in task 0.5.

5. **Start all apps**

   ```sh
   pnpm dev
   ```

   | App | URL |
   | --- | --- |
   | web | http://localhost:3000 |
   | http-server | http://localhost:4000/api/v1/health |
   | ws-server | ws://localhost:8080/ws |

## Other commands

```sh
pnpm build
pnpm typecheck
pnpm lint
pnpm test
pnpm format
```
