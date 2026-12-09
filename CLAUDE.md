# CLAUDE.md

**Flowpad**: an Excalidraw-style whiteboard with real-time collaboration and AI text-to-diagram. A pnpm + Turborepo monorepo: Next.js web app (Konva canvas), Express HTTP API, `ws` WebSocket server, and shared TypeScript packages. Strict TypeScript everywhere.

## Docs

| Doc                                | Holds                                                    | Read it when                           |
| ---------------------------------- | -------------------------------------------------------- | -------------------------------------- |
| [docs/PRD.md](docs/PRD.md)         | Product requirements with IDs (`ED-13`, `COL-11`)        | Changing user-facing behavior          |
| [docs/LLD.md](docs/LLD.md)         | Technical design: contracts, protocols, editor internals | Before changing the area (table below) |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Status, next tasks, known gaps, backlog, task index      | Starting or finishing a task           |
| [README.md](README.md)             | Setup for humans                                         |                                        |

| Working on                                                           | Read LLD section |
| -------------------------------------------------------------------- | ---------------- |
| Element schema, style fields, merge rule, AI spec                    | 3                |
| Database                                                             | 4                |
| HTTP API, auth, errors, AI flow                                      | 5                |
| WebSocket protocol, rooms, saving, reconnect                         | 6                |
| Routes, client state and sync, viewers, theme and UI system          | 7                |
| Canvas rendering, tools, binding, text, performance, history, images | 8                |
| Export and import                                                    | 9                |
| Security, env vars, tests                                            | 10, 11, 12       |

The LLD is long: grep for the heading (`### 8.6`) and read that section only. If the code and the docs disagree, stop and ask.

## Commands

```sh
pnpm dev                 # all apps (web :3000, http :4000/api/v1, ws :8080/ws)
pnpm typecheck && pnpm lint && pnpm test   # must pass before a task is done
pnpm docs:check          # docs still match the code (also in CI)
pnpm test:integration    # http-server against the test DB (docker compose up -d postgres-test)
pnpm test:convergence    # multi-client sync test (--seed N, --seeds, --clients, --no-chaos, --scenario)
pnpm format              # prettier --write
docker compose up -d     # PostgreSQL 18 on host port 5434
pnpm db:migrate          # prisma migrate dev (--name <name> for a new migration)
pnpm db:generate         # prisma generate (turbo also runs it before build, typecheck, lint, test)
```

A husky pre-commit hook runs lint-staged (ESLint `--fix` with zero warnings, Prettier).

## Repo Map

- `apps/web/app/`: Next.js routes only; thin pages and layouts that render a feature component.
- `apps/web/features/`: one folder per feature (`editor`, `workspace`, `collaboration`, `export`, `ai`, `dashboard`, `auth` ...), each with `components/`, `hooks/`, `lib/` (pure, tested), and where needed `store/`, `sync/`.
- `apps/web/features/editor/`: canvas, tools, the Zustand store (`store/editor-store.ts`), pure editor logic (`lib/`).
- `apps/web/shared/`: code used by many features; never imports `features/`. UI primitives in `shared/ui/` (helpers in `ui/lib/`); every design token in `shared/styles/tokens.css`.
- `apps/web/proxy.ts`: route protection (cookie presence only; rules in `features/auth/lib/route-rules.ts`).
- `apps/web/scripts/`: dev measurement scripts (not part of tests).
- `apps/http-server/src/features/`: one folder per feature, a route file (path, middleware, thin handler) plus a `*Service` (logic, Prisma). Features never import each other.
- `apps/http-server/src/platform/`: shared server code (errors, logger, auth and HTTP middleware, WS notifier); never imports features.
- `apps/ws-server/src/`: `server.ts` (upgrade, auth), `connection.ts`, `rooms/`, `limits/`, `internal/`, `store/`. Sync test harness in `apps/ws-server/convergence/`.
- `packages/common/src/`: pure TS shared by all apps, no Node or DOM: `elements/`, `geometry/`, `editing/`, `sync/`, `io/`, `ai/`, `api/`.
- `packages/db/`: Prisma 7 schema, migrations, `getPrisma()`. `packages/config/`: shared tsconfig, ESLint and Prettier presets.
- `deploy/`: production Docker Compose for one server (Caddy, the three apps, PostgreSQL); the root `Dockerfile` builds every image. Steps in `deploy/README.md`.

**Tests** sit next to the code as `*.test.ts` in `apps/web` and `packages/`. In the two servers they live in `tests/unit/` (mirroring `src/`), `tests/integration/` (`*.int.test.ts`, http-server only) and `tests/fixtures/`.

**Where new code goes:**

- Pure logic used by more than one app: `packages/common`, tests first. Pure editor logic: `apps/web/features/editor/lib/`.
- New UI: compose the primitives in `shared/ui/`. New shared primitive: `shared/ui/`, shown in `/dev/ui`.
- New HTTP endpoint: `apps/http-server/src/features/<feature>/`, request and response schemas in `packages/common/src/api/`.
- New WS message: `packages/common/src/sync/ws-messages.ts`, LLD 6, tests on both sides.
- New env variable: the app's config schema, `.env.example`, LLD 11, `turbo.json` `dev.passThroughEnv`.
- New protected page: `features/auth/lib/route-rules.ts` and the proxy matcher, with tests.
- New keyboard shortcut: `SHORTCUTS` plus its group in `GROUP_OF_ACTION` (typecheck fails otherwise).

## Product Rules (decided; do not change without asking)

- Guests: local canvas only (localStorage). No AI, no cloud save, no collaboration, cannot open share links.
- Signed-in users: cloud save, collaboration, AI (15 prompts per day, reset at 00:00 UTC).
- Sharing is by link only (no email invites). Opening a link needs an account.
- Clean shapes only (no hand-drawn style).
- All deletes are **hard deletes**: no trash, no soft-delete columns. Account deletion removes everything at once (Prisma cascade).
- AI prompts are **never stored and never logged**. Only the prompt text goes to Gemini.

## Rules

Code comments cite these by number (`rule 18`, `rule U1`). Never renumber; retire a number instead of reusing it.

**Core editing**

1. Element data is the single source of truth; Konva nodes are derived and hold no state. Elements change only through `commit(changed, { history: true })`: it bumps versions relative to the **stored** copy (`bumpElement`), sends to the `SyncAdapter`, records one undo entry and adds the recomputed bound arrows to the same commit. Deletes are tombstones (`isDeleted: true`), never removed from arrays.
2. Undo and redo create new versions (never rewind). Continuous gestures (move, slider drag, Alt-drag duplicate) wrap their commits in `beginHistoryGroup` / `endHistoryGroup`, so they are one undo step and a cancelled gesture records nothing.
3. Every element being dragged, transformed or edited (plus the arrows bound to it) is in `activeIds` until the gesture ends; `busy()` blocks undo, paste and other actions meanwhile.
4. Data and WS messages use scene coordinates (`screenToScene` only at the edge); zoom and pan pointers are container-relative. Drafts and previews (draft, move offset, endpoint edit, bound arrows, text) are drawn from local state and never committed; a move commits every 50 ms at start + total distance.
5. Pure logic goes in `packages/common` (or `features/editor/lib`) with tests written first, including rotated cases. Break the code on purpose to prove the tests catch it.

**Export and import**

6. Export renders ALL live elements: no culling, no tombstones, zIndex order. Selection-only export uses the selection grown to whole groups.
7. PNG and SVG use the same geometry helpers as the canvas. `packages/common` has no DOM: text measurement, wrapping and font metrics are passed in. SVG text baselines follow Konva's math (`fontMetrics`), never `dominant-baseline`. Check renderer or serializer changes with `scripts/svg-parity.ts`.
8. SVG output is safe for untrusted input: XML-escape all text and attributes; sanitize colors and font families.
9. Imported files are untrusted: size limit, `parseScene`, drop invalid elements, new ids via `pasteElements`, and Replace or Add as ONE commit with ONE history entry.
10. Export and import run in the browser only (no server endpoints) and work for guests. Exports and thumbnails always use the light theme.

**Auth and persistence**

11. The session is one JWT in an httpOnly cookie named `token`. Never put tokens or user data in localStorage. The WS ticket is a separate 60 s JWT (`typ: 'ws'`, one-time `jti`).
12. Every request, response, WS message and import schema lives in `packages/common` and both sides import it. Changing one means updating `common`, the LLD and the tests together.
13. HTTP errors use `AppError` and the LLD 5.4 shape. Every canvas route uses `requireAuth` then `requireRole(minRole)`; a non-member gets 404, not 403. Never skip a role check or loosen CORS to make something work.
14. Signed-in canvases are saved ONLY by the WS server rooms (debounced flush). The HTTP server never writes elements.
15. `WsAdapter` is the only code that talks to the WebSocket. The editor uses `commit()` and the `SyncAdapter`; remote updates go through `applyRemoteElements`. Merging uses only `shouldAccept` / `mergeElements` from `common`; never re-implement them.
16. Log with pino. Never log passwords, tokens, cookies or prompt text. Log errors by name and code, not by message (Prisma messages can quote values).

**Collaboration**

17. The server is the source of truth for roles. The client `canEdit` flag is UX plus defense in depth (`commit()` refuses for a VIEWER). Never rely on hidden buttons.
18. Remote updates never call `commit()`, never bump versions and never go back into the outgoing queue. While an element is in `activeIds`, remote changes to it are held back and local commits bump above the held copy; a remote deletion wins over a local gesture; undo and redo skip elements someone else changed. Full rules: LLD 8.9. Pure logic: `sync/conflict.ts`.
19. Secrets in URLs (share tokens, the WS ticket) are never logged and never sent in a Referer header. The join page removes the token from the URL before any call.
20. The WS internal listener needs the shared secret, binds to loopback by default, and its failures never fail the HTTP request that triggered them.
21. Presence colors come only from `colorForUser`. Presence lives in the store's `collaborators`, never in `elements`. Names are rendered as text only, through `sanitizeDisplayName`.
22. Cursors (and the laser flag on them) never touch `commit()`, history, the element queue or `elements`: out through `sendCursor`, in through `remoteCursors`, drawn only in the overlay layer. Cursor timers stop when there are no cursors and on unmount.

**AI**

23. AI prompts are never stored and never logged, and AI messages never quote the prompt. Only the prompt text is sent to Gemini.
24. The Gemini call lives only in `apps/http-server` (`features/ai/geminiClient.ts`). The API key never reaches the client or a log.
25. Never store or log model output. pino redaction keeps the generate route's request body out of logs.
26. The daily-limit slot is reserved BEFORE the Gemini call and refunded exactly once on EVERY failure path.
27. AI output always passes `DiagramSpec` validation before layout. Never trust model coordinates.
28. Generated elements enter the scene only through the store's `insertGenerated`: ONE `commit(..., { history: true })`, never `applyRemoteElements`. A refused insert keeps the diagram in the panel, so no prompt is spent twice.

**Images**

29. Every image insert (toolbar, menu, drop, paste) goes through `insertImageFiles` then the store's `insertImages`, which re-checks everything at commit time and makes ONE commit. Never create image elements anywhere else.
30. Image caps count live images only: 20 signed in, 5 for guests (`maxImages`), client-side only. Paste, duplicate, Alt-drag and import that would exceed the cap are refused whole (`exceedsImageCap`). Inserts re-encode to at most 300,000 characters; the schema allows 500,000.
31. A `src` is untrusted: the element schema runs `checkImageDataUri`, and anything that inserts, decodes or serializes a `src` checks it again. Never fetch a URL from a `src`.
32. Decoded bitmaps live only in `imageCache` (a module cache keyed by `src`), never in component state. An oversized image element is sent alone by `chunkElements`.

**UI**

- U1. UI colors come only from CSS variables in `shared/styles/tokens.css` or from `getCanvasTheme()` (`shared/theme.ts`). No hex or rgb literals in components (ESLint and `no-color-literals.test.ts` enforce it, with an allow-list).
- U2. Element colors are data. A theme only maps them at draw time with `themeColor(color, theme)`. Exports, SVG, thumbnails and JSON never go through it.
- U3. Element renderers get the theme from `RenderThemeContext` (default `light`) and never read the DOM. Export and thumbnail code always provides `light`.
- U4. The theme preference is the cookie `theme`. Never localStorage.
- U5. Build UI from the primitives in `shared/ui/`. Every icon-only button has an `aria-label`. Overlay UI on the canvas carries `data-ui-overlay`, sits outside the canvas container and does not keep focus after a mouse click.

## One Place for Each Thing

Never define these anywhere else:

- Tool names, toolbar order, viewer tools: `TOOLS`, `TOOLBAR_TOOLS`, `VIEWER_TOOLS` in `features/editor/store/tools.ts`.
- Keyboard shortcuts: `SHORTCUTS` in `features/editor/lib/shortcuts.ts`.
- Style changes: `applyStyle` (through the store's `applyStylePatch`). Panel choices (palette, widths, fonts): `features/editor/lib/style-options.ts`.
- Text measurement: `features/editor/lib/text-measure.ts`. Font stacks and line height: `elements/fonts.ts` in `common`.
- Canvas colors per theme: `getCanvasTheme` in `shared/theme.ts`. UI colors: `shared/styles/tokens.css`.
- HTTP error codes: `ERROR_STATUS` in `api/api-schemas.ts`. WS close and error codes: `WS_CLOSE`, `wsErrorCodeSchema` in `sync/ws-messages.ts`.
- Gemini system prompt: `features/ai/systemInstruction.ts`.
- Reading `process.env`: each server's `src/config.ts`, `apps/web/shared/config.ts` (`NEXT_PUBLIC_*` only), `apps/web/shared/env-mode.ts` (`NODE_ENV` only).

## Framework Gotchas

- Load the editor with `dynamic(..., { ssr: false })` from a Client Component (`EditorLoader`).
- Next.js 16 builds with Turbopack: never add a `webpack` config (use `turbopack.resolveAlias`). `middleware` is now `proxy` (`apps/web/proxy.ts`).
- Prisma 7: generator `prisma-client`, no `url` in the schema (it is in `prisma7.config.ts`), runtime driver adapter `@prisma/adapter-pg`. Never use pre-7 patterns.
- Pinned: `konva` 10.8.0 and `react-konva` 19.2.7 (react-konva 19.3 needs React 19.3).
- Express 5: rejected async handlers reach the error handler without a wrapper; `req.query` is read-only.
- Turborepo: see the managed block in `AGENTS.md` (read the docs of the installed version).
- When an API's behavior is uncertain (Konva, Next.js, Prisma, Gemini), check the official docs for the pinned version instead of guessing.

## Code Style

- Strict TypeScript. No `any` without a comment saying why. No default exports except Next.js pages and layouts.
- Small files and small functions.
- No top-level side effects in `features/` or `shared/` (if one is needed, add it to `sideEffects`).
- Env vars are validated with zod at start (`parseEnv`, `envFields` from `common`). Packages get values passed in (`getPrisma(config.DATABASE_URL)`). One `.env` at the repo root. ESLint enforces this.
- No secrets in the repo; keep `.env.example` current.
- `eslint-plugin-jsx-a11y` is on: disable a rule only on one line, with a reason.
- Comments cite docs by stable ID: `LLD 8.9`, `PRD ED-13`, `rule 18`, `task 4.6`.

## How to Work

1. Read the LLD section for the area. Make a short plan first and wait for approval on anything bigger than one file.
2. Work in small slices: one task, one commit.
3. Write tests first for pure logic in `packages/common`.
4. Touch only the files the task needs. Do not reformat or refactor unrelated code.
5. Done means `pnpm typecheck && pnpm lint && pnpm test` and `pnpm docs:check` pass, and the docs are updated (below).
6. Canvas or real-time work: list what to check by hand in the browser. Sync changes: also run `pnpm test:convergence`.
7. UI work: check both themes, 1440 px and 390 px wide, keyboard-only use, and reduced motion (LLD 7.4).

## Keeping Docs Current

Update docs in the **same change** as the code. Docs record decisions, contracts and rules; they do not list every file (the code does that).

| When you change                                          | Update                                              |
| -------------------------------------------------------- | --------------------------------------------------- |
| Element schema, WS message, API body, error code         | `common` + tests + LLD 3, 5 or 6                    |
| Behavior described in an LLD section                     | That section                                        |
| An env variable                                          | Config schema, `.env.example`, LLD 11, `turbo.json` |
| User-facing scope or a requirement                       | PRD (new IDs at the end; never reuse one)           |
| A task: finished, started, added or dropped; a known gap | ROADMAP                                             |
| A rule, a convention, the repo layout or a command       | This file                                           |

- Never renumber LLD sections, the items in LLD 8.5, PRD IDs or the rules above: code cites them.
- Keep this file short (under about 250 lines). Details belong in the LLD.
- `pnpm docs:check` (`scripts/check-docs.mjs`, runs in CI) fails when a doc names a file that does not exist, a link is broken, or code cites an LLD section, PRD ID or rule number that does not exist.
