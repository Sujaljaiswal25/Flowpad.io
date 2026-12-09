# Flowpad

Whiteboard with real-time collaboration and AI text-to-diagram. Monorepo with a Next.js
frontend (`apps/web`), an Express API (`apps/http-server`) and a WebSocket server
(`apps/ws-server`).

| Doc                                | What it covers                                   |
| ---------------------------------- | ------------------------------------------------ |
| [docs/PRD.md](docs/PRD.md)         | What we build and why                            |
| [docs/LLD.md](docs/LLD.md)         | How it is built                                  |
| [docs/ROADMAP.md](docs/ROADMAP.md) | What is done and what comes next                 |
| [CLAUDE.md](CLAUDE.md)             | Conventions and rules (for AI agents and humans) |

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

   One `.env` at the repo root is used by every app. Replace the two `replace-me`
   secrets (the command to generate them is in the file) and, for AI features, set
   `GEMINI_API_KEY`. The servers refuse to start and list what is wrong if a variable is
   missing or invalid. All variables are described in `docs/LLD.md` section 11.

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

   Note: `next dev` prints every request path to the terminal, including share links
   (`/join/<token>`). Treat dev terminal output as secret if you open real share links, and
   do not paste it into issues. The API servers never log the token; `next start` (production)
   does not print request paths.

## Deploy

One server with Docker Compose (Caddy for HTTPS, the three apps and PostgreSQL): see
[deploy/README.md](deploy/README.md).

## Other commands

```sh
pnpm build
pnpm typecheck
pnpm lint
pnpm test
pnpm docs:check
pnpm format
```
