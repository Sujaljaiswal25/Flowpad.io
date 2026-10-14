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
   cp packages/db/.env.example packages/db/.env
   ```

   This sets `DATABASE_URL` for the database below. The servers need no other variables
   yet and use the default ports (`HTTP_PORT=4000`, `WS_PORT=8080`). A root `.env.example`
   comes in task 0.7. The full list is in `docs/LLD.md` section 11.

3. **Start PostgreSQL**

   ```sh
   docker compose up -d
   ```

   PostgreSQL 18 on host port 5434 (5432 is often taken by a local install), with data in a
   named volume.

4. **Run database migrations**

   ```sh
   pnpm db:migrate
   ```

   Uses Prisma 7. `pnpm db:studio` opens Prisma Studio to browse the data.

5. **Start all apps**

   ```sh
   pnpm dev
   ```

   | App         | URL                                 |
   | ----------- | ----------------------------------- |
   | web         | http://localhost:3000               |
   | http-server | http://localhost:4000/api/v1/health |
   | ws-server   | ws://localhost:8080/ws              |

## Other commands

```sh
pnpm build
pnpm typecheck
pnpm lint
pnpm test
pnpm format
```
