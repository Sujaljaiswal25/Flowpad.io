# Technical Design (LLD)

How the system is built: data contracts, database, HTTP API, WebSocket protocol, editor internals, export, security, configuration and tests. Product scope is in [PRD.md](PRD.md); status and next work in [ROADMAP.md](ROADMAP.md).

Code comments cite this file by section number (`LLD 8.9`, `LLD 8.5 item 3`). **Never renumber sections or the numbered items in 8.5.** Add new material inside the matching section, or as a new section at the end. `pnpm docs:check` fails when code cites a section that does not exist.

## 1. Purpose and Scope

Decisions this design builds on (PRD section 11):

- Real-time sync is element-level last-write-wins, using `version` and `versionNonce`.
- PostgreSQL with Prisma 7. All deletes are hard deletes. AI prompts are never stored.
- AI text-to-diagram uses Gemini, for signed-in users only, 15 prompts per day.
- Guests get a local-only canvas. Saving, AI, collaboration and opening share links need an account.
- Clean shapes only. Link-based sharing only. Our own SVG serializer.

Main libraries: Express 5 (HTTP), `ws` (WebSocket), Zustand (client state), `react-konva` (rendering), `@dagrejs/dagre` (auto-layout), `jose` (JWT), `@node-rs/argon2` (passwords), pino (logs), zod (validation), Vitest (tests).

## 2. Monorepo Layout

```
apps/web           Next.js (App Router) + react-konva
apps/http-server   Express REST API
apps/ws-server     WebSocket server + a small internal HTTP listener
packages/common    zod schemas, element types, merge rule, geometry, editing logic, SVG serializer
packages/db        Prisma 7 schema, migrations, PrismaClient factory
packages/config    shared tsconfig, ESLint and Prettier presets
```

- Turborepo runs `db:generate` before `build`, `typecheck`, `lint` and `test`.
- `common` is pure TypeScript with no Node or DOM APIs, so it runs in all three apps and in unit tests.
- `db` exports `getPrisma(url)`: one PrismaClient built with the `@prisma/adapter-pg` driver adapter. Both servers share one database.

Folder conventions inside each app are in `CLAUDE.md` (Repo map).

## 3. Shared Contracts (packages/common)

All request bodies, responses, WebSocket messages and imported files are validated with zod schemas from `common`. Both sides import them and use `z.infer` types.

### 3.1 Canvas element

```ts
type ElementType =
  "rectangle" | "diamond" | "ellipse" | "line" | "arrow" | "freedraw" | "text" | "image";

interface Binding {
  elementId: string;
  anchor: [number, number]; // 0..1 inside the bound element's box
}

interface CanvasElement {
  id: string;
  type: ElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number; // radians, around the box center
  strokeColor: string;
  fillColor: string;
  strokeWidth: number;
  strokeStyle: "solid" | "dashed" | "dotted";
  opacity: number; // 0..100
  roundness: number | null; // corner radius for rectangle
  groupIds: string[];
  zIndex: number; // fractional allowed
  locked: boolean;
  // text (text elements, text inside shapes, arrow labels)
  text?: string;
  fontSize?: number;
  fontFamily?: string;
  textAlign?: "left" | "center" | "right";
  // line, arrow, freedraw: points are relative to x,y
  points?: [number, number][];
  startBinding?: Binding | null;
  endBinding?: Binding | null;
  startArrowhead?: "arrow" | "triangle" | null;
  endArrowhead?: "arrow" | "triangle" | null;
  src?: string; // image: base64 data URI of a PNG, JPEG, WebP or GIF (8.10)
  // sync metadata
  version: number;
  versionNonce: number;
  isDeleted: boolean;
  updatedAt: number;
}
```

**Rules**

- `x, y` is the top-left of the unrotated box. Rotation is around the center.
- `width` and `height` are never negative (tools normalize the box). For lines, arrows and freedraw, `points` are relative to `x, y` and the box is their bounding box.
- Text inside a shape is the shape's `text` field, not a separate element. Arrow labels are drawn at the arrow midpoint (PRD ED-14). `text` is at most `MAX_TEXT_LENGTH` (5,000) characters, enforced by the schema and the textarea.
- Every local change sets `version += 1`, a new random `versionNonce` and `updatedAt = Date.now()` (`bumpElement`).
- Deleting sets `isDeleted: true` (a tombstone). The WS server prunes tombstones older than 30 days when it saves, by their `updatedAt` (a future `updatedAt` counts as now; a client with a clock far behind can get a tombstone pruned early, accepted for v1).
- New elements get `zIndex = max + 1`. Reordering sets a value between two neighbours, so only moved elements change.
- **Limits** (`ELEMENT_LIMITS`): numbers finite and within ±10,000,000; ids and `groupIds` entries 1 to 64 characters; colors up to 64; `fontFamily` up to 200; up to 50 `groupIds`; up to 5,000 `points`; image `src` up to 500,000 characters. `version` is a safe integer from 1, `versionNonce` a safe integer, `updatedAt` from 0 to `MAX_SAFE_INTEGER`. Elements outside the limits fail the schema and are dropped on import and on load.
- **Image `src`** must pass `checkImageDataUri` (`elements/image.ts`): exactly `data:image/(png|jpeg|webp|gif);base64,`, the first 24 base64 characters decode to that type's file signature (PNG `89 50 4E 47 0D 0A 1A 0A`, JPEG `FF D8 FF`, GIF `GIF87a`/`GIF89a`, WebP `RIFF....WEBP`), and the payload is strict base64. The check is pure, linear in length, and never decodes more than those 24 characters.
  - It runs inside the schema, so everywhere: WS messages, room load, guest load, paste and import. It runs again wherever a `src` is inserted, decoded or serialized (insert, `imageCache`, SVG export).
  - On import, room load, guest load and paste a bad `src` drops only that element. In a WS message it makes the whole message a `VALIDATION_ERROR` (6.2).
  - The WS server never decodes images. A valid header with a damaged body shows as a placeholder (8.10).
- **Layer order** (`editing/z-order.ts`, PRD ED-9): front, back, forward and backward move the selection as one block that keeps its own order. Forward and backward jump past the next unselected unit (a group counts as one unit), and the selection grows to whole groups. Moved elements get fractional values between their new neighbours. If the gap would drop under `1e-6`, every live element is renumbered `1..n` in one commit. Tombstones are ignored.
- **Groups** (`editing/groups.ts`, PRD ED-6): `groupIds` is ordered innermost first, without duplicates. Grouping (two or more live elements) appends one new outermost id; ungrouping removes the outermost id. `expandToGroups` grows ids to every member of their outermost groups, never including locked or deleted members unless `includeLocked` is set.
- **Paste and duplicate** (`editing/paste.ts`, PRD ED-7): `pasteElements(elements, offset, existing)` gives new ids and new group ids (one old group maps to one new group), moves by `offset`, sets `version: 1` with a new nonce, stacks the copies above `existing` in their original order, remaps arrow bindings to pasted elements and drops the others, and skips tombstones.
- **Clipboard:** text/plain JSON `{ type: "excalclone-clipboard", version: 1, elements }` through the native `copy`, `cut` and `paste` events (no permission prompts).
  - Our JSON always wins. Otherwise pasted image files are inserted (8.10). Foreign text, unknown versions and text over 5 MB are ignored.
  - A copy whose JSON would be over 5 MB writes nothing and shows "Selection is too large to copy"; a cut then deletes nothing.
  - The system clipboard is used; an in-memory copy only when an event has no `clipboardData`.
  - Elements are validated one by one and capped at 1,000 per paste.
  - Events are ignored while a text field or overlay control has focus.
  - Each paste of the same content lands 10 screen px further away; a new copy resets the offset. Ctrl/Cmd+D duplicates the selection 10 screen px away.
- **Factories** (`elements/element-factory.ts`): `createElement(input, existing?)` fills defaults (id from `nanoid`, stroke `#1e1e1e`, fill `transparent`, `strokeWidth` 2, solid, `opacity` 100, `angle` 0, `roundness` null, no groups, unlocked, not deleted, `version` 1, random nonce, `updatedAt` now, `zIndex = nextZIndex(existing)`). `bumpElement(el)` returns a copy with `version + 1`, a different nonce and `updatedAt` now. `nextZIndex` is max + 1 (1 when empty) and counts tombstones, because undo can restore them.

**Schema** (`canvasElementSchema`, a zod discriminated union on `type`). Every type has the shared fields; the optional fields allowed per type are:

| Type                              | Optional fields                                                          |
| --------------------------------- | ------------------------------------------------------------------------ |
| `rectangle`, `diamond`, `ellipse` | text fields (`text`, `fontSize`, `fontFamily`, `textAlign`)              |
| `text`                            | text fields                                                              |
| `line`                            | `points`, `startBinding`, `endBinding`, `startArrowhead`, `endArrowhead` |
| `arrow`                           | the `line` fields plus text fields (arrow label)                         |
| `freedraw`                        | `points`                                                                 |
| `image`                           | `src`                                                                    |

Unknown fields are stripped. Validation also enforces `opacity` 0..100, binding `anchor` 0..1, integer `version` and `versionNonce`, and finite numbers.

**Style changes** (`elements/style.ts`, PRD ED-15 to ED-17) go only through `applyStyle(elements, patch)`. It touches only these 11 fields, each only where it applies:

| Field                                 | Applies to                                                     |
| ------------------------------------- | -------------------------------------------------------------- |
| `strokeColor`                         | every type except `image`                                      |
| `strokeWidth`, `strokeStyle`          | `rectangle`, `diamond`, `ellipse`, `line`, `arrow`, `freedraw` |
| `opacity`                             | every type                                                     |
| `fillColor`                           | `rectangle`, `diamond`, `ellipse`                              |
| `fontSize`, `fontFamily`, `textAlign` | `rectangle`, `diamond`, `ellipse`, `text`, `arrow` (label)     |
| `roundness`                           | `rectangle`                                                    |
| `startArrowhead`, `endArrowhead`      | `arrow` (never `line`)                                         |

- Patch values are validated; unknown keys and invalid values are ignored. Colors are non-empty (only `fillColor` may be `"transparent"`), `strokeWidth` > 0, `opacity` 0..100, `fontSize` ≥ 8 (`MIN_FONT_SIZE`, shared with the Transformer), enums for `strokeStyle` and `textAlign`, `roundness` null or 0 to `ELEMENT_LIMITS.maxCoordinate`, heads `"arrow"`, `"triangle"` or null.
- A missing arrowhead equals `null` (no head).
- `applyStyle` returns copies of only the elements that change (versions untouched; `commit` bumps them) and skips tombstones.
- When `fontSize` changes on a `text` element, `applyStyle` scales its box by the font-size ratio (keeping the top-left). The web store then re-measures text elements whose `fontSize` or `fontFamily` changed (`fitTextElement`, 8.7). Shapes holding text keep their size; the text re-wraps.
- **Panel controls** use string ids, mapped to stored values in `features/editor/lib/style.ts` (never null as a control value). Corners: Sharp (`roundness: null`), Rounded (12, `ROUNDED_RADIUS`), Pill (`PILL_ROUNDNESS` = `ELEMENT_LIMITS.maxCoordinate`, which Konva, SVG export and geometry clamp to half the shorter side). A stored radius shows as Sharp when null or 0, Pill at the pill value, Rounded otherwise. Arrowheads: None (`null`), Arrow (open), Triangle (filled). The arrow tool's default is no start head and an open end head.

### 3.2 Merge rule (used by client and server)

```ts
export function shouldAccept(local: CanvasElement | undefined, incoming: CanvasElement): boolean {
  if (!local) return true;
  if (incoming.version !== local.version) return incoming.version > local.version;
  return incoming.versionNonce < local.versionNonce; // deterministic tie-break
}
```

`mergeElements` applies a batch with this rule. It is pure (the input map is not changed):

```ts
export function mergeElements(
  current: ReadonlyMap<string, CanvasElement>,
  incoming: readonly CanvasElement[],
): {
  elements: Map<string, CanvasElement>; // new map with accepted elements applied
  accepted: CanvasElement[]; // incoming elements that won (broadcast to others)
  rejected: CanvasElement[]; // local elements that beat a stale incoming one (sent back)
};
```

The result is the same in any arrival order. The only exception is two updates with the same `version` and `versionNonce` (the first is kept), which random nonces make practically impossible.

### 3.3 DiagramSpec (what Gemini must return)

```ts
interface DiagramSpec {
  direction: "TB" | "LR";
  nodes: { id: string; label: string; shape: "rectangle" | "diamond" | "ellipse" }[]; // 1 to 40, label max 60 chars
  edges: { from: string; to: string; label?: string }[]; // max 80, label max 60 chars
}
```

`diagramSpecSchema` also requires unique node ids and every edge's `from` and `to` to match a node id. Its error messages name the bad id, so they are useful when appended to the retry (5.5).

## 4. Database (Prisma 7)

The exact schema is `packages/db/prisma/schema.prisma`; migrations are in `packages/db/prisma/migrations`.

Prisma 7 differs from older versions; do not use pre-7 patterns:

- The generator is `prisma-client` (not `prisma-client-js`). It writes a TypeScript client to `packages/db/src/generated/prisma` (gitignored, created by `pnpm db:generate`).
- The schema has no `url`. The CLI (migrate, studio) reads `DATABASE_URL` in `packages/db/prisma7.config.ts`.
- At runtime `PrismaClient` is built with the `@prisma/adapter-pg` driver adapter.

| Model          | Fields                                                                                                     | Keys and indexes                     |
| -------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `User`         | `id` (cuid), `name`, `email` (unique), `passwordHash`, `avatar?`, `createdAt`                              |                                      |
| `Canvas`       | `id`, `title` (default `"Untitled"`), `ownerId`, `elements` (Json, default `[]`), `thumbnail?`, timestamps | index on `ownerId`                   |
| `CanvasMember` | `canvasId`, `userId`, `role` (`OWNER`, `EDITOR`, `VIEWER`), `joinedAt`                                     | key (`canvasId`, `userId`); `userId` |
| `ShareLink`    | `id`, `canvasId`, `role` (`EDITOR` or `VIEWER`, enforced in code), `token` (unique), `expiresAt?`          | unique (`canvasId`, `role`)          |
| `UsageCounter` | `userId`, `date` (the UTC day), `aiPromptCount`                                                            | key (`userId`, `date`)               |

**Design notes**

- **Hard delete via cascade.** Every relation cascades. Deleting a user removes their owned canvases (with members and links), their memberships and their usage rows. There are no soft-delete fields.
- **The owner is also a `CanvasMember`** with role `OWNER`, created in the same transaction as the canvas, so listing a user's canvases is one query on `CanvasMember`.
- **Elements live in one JSON column.** The WS server keeps the live scene in memory and writes the whole array on save. Fine for v1 (a 1,000-element canvas is under about 1 MB); move to one row per element if it hurts.
- **Share links** (the PRD's "invites"): one role per link. "Link access off" means no `ShareLink` rows. Joining creates a `CanvasMember` row, so revoking a link stops new joins but keeps people who already joined (the owner removes them). A removed user can rejoin only while a link is on.
- Share tokens are 32 random bytes, base64url. The link is `WEB_ORIGIN/join/<token>`.
- **At most one link per role per canvas**, enforced by the unique index (which also serves lookups by `canvasId`). TODO(hardening): prune expired links.
- **Local database:** `docker-compose.yml` runs PostgreSQL 18 on host port 5434 (to avoid a local install on 5432), and the integration test database `postgres-test` on 5435 in tmpfs.

## 5. HTTP Server

### 5.1 Structure and middleware

```
src/
  index.ts            reads config, builds the logger, listens; closes on SIGTERM/SIGINT
  app.ts              createApp(options): no env, no listen (tests use it)
  config.ts           the only reader of process.env
  features/<feature>/ health, auth, canvases, members, sharing, ai: a route file (path, middleware,
                      thin handler) and its *Service (logic and Prisma calls); features never import each other
  platform/           shared by every feature, never imports one: app-error, logger, prisma-error,
                      ws-notifier; auth/ (jwt, session-cookie, requireAuth, requireRole, membership);
                      http/ (errorHandler, notFound, originCheck, validate, rateLimit, noStore)
```

- **Middleware order:** pino-http, helmet, CORS (only `WEB_ORIGIN`, normalized with `new URL(...).origin`, with credentials, exposing `Retry-After`), origin check, auth rate limits, `express.json()` (1 MB), cookie-parser, routes, not found, error handler. Express 5 forwards rejected async handlers to the error handler, so there is no async wrapper.
- `requireAuth` reads the JWT cookie and sets `req.user`.
- `requireRole(min)` loads the caller's `CanvasMember` row, compares roles (OWNER > EDITOR > VIEWER, `hasRole` in `common`) and sets `req.membership`. A non-member gets `404`, not `403`, so canvas ids cannot be probed; a malformed `:id` (`isCanvasId`) gets the same `404` without a database read. It runs before body validation, so a non-member never learns whether a body was valid.
- `validate(schema, 'body' | 'params' | 'query')` returns `400 VALIDATION_ERROR` with `details: { issues: [{ path, message }] }` (never the submitted values). Express 5 `req.query` is read-only, so parsed query values go to `res.locals.query`. A non-JSON body is not parsed and fails the schema.
- **Error handler:** `AppError(code, status, message, details?)` is sent as 5.4. Body-parser errors become `PAYLOAD_TOO_LARGE` or `VALIDATION_ERROR`. Anything else is logged and sent as `INTERNAL` with a generic message (never the message or stack).
- **Rate limits** (all `429 RATE_LIMITED` with `Retry-After`; in-memory stores, reset on restart):
  - `signup` and `signin`: 10 per minute per IP together.
  - `ws-ticket`: 60 per minute per session user (so many users behind one NAT can all reconnect). `me` and `signout`: 120 per minute per session user (`signout` without a valid session is keyed by IP).
  - A per-IP backstop of 300 per minute over every `/auth` path.
  - `trust proxy` comes from `TRUST_PROXY` (section 11). Unset means off: the IP key is the socket address and `X-Forwarded-For` is ignored. Behind a reverse proxy it must be the hop count (`deploy/compose.yml` sets `1` for Caddy), or every client shares the proxy's key.
- **Logging:** pino and pino-http. Request and response bodies are never logged. Redacted paths: `req.headers.cookie`, `req.headers.authorization`, `res.headers["set-cookie"]`, `password`, `token`, `*.password`, `*.token`, and, as a safety net for AI prompts, `req.body`, `prompt`, `*.prompt`. The request serializer (`redactRequest`) rewrites any URL containing `/share/` (or `/share%2F`, any case) to `/share/[REDACTED]` and drops its `query` and `params`, so a share token never reaches a log line.

### 5.2 Authentication

- Passwords: argon2id, 8 to 128 characters, via `@node-rs/argon2` (prebuilt binaries, no compiler). Parameters are explicit in `features/auth/password.ts` (19 MiB, 2 passes, 1 lane: the OWASP minimum); the hash stores them, so raising them later keeps old hashes valid. An Alpine image must run `pnpm install` itself (never copy a glibc `node_modules`).
- Emails are trimmed and lowercased by the shared schema. Sign-up has no "exists?" query: the unique index decides, and only Prisma `P2002` on the email becomes `EMAIL_TAKEN` (this also covers two racing sign-ups). Any other database error is `INTERNAL`, logged by name and code only (Prisma messages can quote values).
- Sign-in returns the same `401 "Invalid email or password"` for an unknown email and a wrong password, and runs one argon2 verify against a dummy hash for an unknown email, so timing reveals nothing.
- **Session:** one JWT (HS256; `sub`, `iat`, `exp`) valid for 7 days, in an httpOnly cookie named `token` (`Secure` in production, `SameSite=Lax`, path `/`). No refresh token. TODO(hardening): no sliding renewal, so a session ends 7 days after sign-in even while active.
- **JWTs** (`jose`): HS256 only, `JWT_SECRET` at least 32 characters, 5 s clock tolerance, `sub` required. A session has no `typ`; a WS ticket has `typ: 'ws'` and a random UUID `jti`. Each verifier rejects the other kind. Claim names, algorithm and tolerance live in `api/jwt-claims.ts`.
- `requireAuth` only verifies the cookie (no database read). An invalid or expired `token` cookie is cleared before answering 401, so the web proxy (which only checks that the cookie exists) cannot loop. `GET /auth/me` is the one place a session is checked against the database: a deleted user gets 401 and a cleared cookie.
- Auth form messages live in `AUTH_MESSAGES` (`api/api-schemas.ts`), shared by forms and server. They never quote the submitted value.
- All `/auth/*` responses send `Cache-Control: no-store`.
- **WebSocket auth:** browsers cannot set headers on a WebSocket, and the API and WS may be on different origins. So the client calls `POST /auth/ws-ticket` (a 60 s JWT with `typ: 'ws'`) and connects to `/ws?ticket=...`.

### 5.3 Endpoints

Base path `/api/v1`. "Min role" is the lowest canvas role allowed.

| Method and path                            | Auth | Min role       | Body and response                                                                   |
| ------------------------------------------ | ---- | -------------- | ----------------------------------------------------------------------------------- |
| `POST /auth/signup`                        | no   | -              | `{name, email, password}` returns 201 `{user}` and sets cookie                      |
| `POST /auth/signin`                        | no   | -              | `{email, password}` returns `{user}` and sets cookie                                |
| `POST /auth/signout`                       | no   | -              | returns 204 and clears cookie (also with an expired or missing session)             |
| `GET /auth/me`                             | yes  | -              | returns `{user}`                                                                    |
| `POST /auth/ws-ticket`                     | yes  | -              | returns `{ticket}` (60 s)                                                           |
| `DELETE /users/me`                         | yes  | -              | `{password}` returns 204. **Not built yet** (5.6)                                   |
| `POST /canvases`                           | yes  | -              | `{title?}` returns 201 `{canvas}`                                                   |
| `GET /canvases`                            | yes  | -              | returns `{canvases: [{id, title, thumbnail, role, updatedAt}]}`                     |
| `GET /canvases/:id`                        | yes  | VIEWER         | returns `{canvas, role}` (canvas includes elements)                                 |
| `PATCH /canvases/:id`                      | yes  | OWNER          | `{title}` returns `{canvas}`                                                        |
| `PUT /canvases/:id/thumbnail`              | yes  | EDITOR         | `{dataUrl}` (max 100 KB, or null) returns 204                                       |
| `DELETE /canvases/:id`                     | yes  | OWNER          | returns 204. Hard delete, then notifies the WS server                               |
| `GET /canvases/:id/members`                | yes  | VIEWER         | returns `{members: [{userId, name, avatar, role}]}`                                 |
| `PATCH /canvases/:id/members/:userId`      | yes  | OWNER          | `{role: EDITOR or VIEWER}` returns `{member}`                                       |
| `DELETE /canvases/:id/members/:userId`     | yes  | OWNER, or self | returns 204 (remove a member, or leave)                                             |
| `POST /canvases/:id/share-links`           | yes  | OWNER          | `{role, expiresAt?, reset?}` returns 201 or 200 `{id, token, url, role, expiresAt}` |
| `GET /canvases/:id/share-links`            | yes  | OWNER          | returns `{links}`                                                                   |
| `DELETE /canvases/:id/share-links/:linkId` | yes  | OWNER          | returns 204 (revokes the link)                                                      |
| `POST /share/:token/join`                  | yes  | -              | returns `{canvasId, role}`. Creates or upgrades a membership, never downgrades      |
| `GET /ai/usage`                            | yes  | -              | returns `{used, limit, resetsAt}`                                                   |
| `POST /canvases/:id/ai/generate`           | yes  | EDITOR         | `{prompt}` (1 to 500 chars) returns `{elements, usage}`                             |

**Canvases**

- `POST /canvases` and `PATCH /canvases/:id` return `{canvas}` without elements; only `GET /canvases/:id` includes them, typed `unknown[]` so the client validates each with `canvasElementSchema` (one bad stored element cannot break the response).
- Titles are trimmed, 1 to 100 characters. `GET /canvases` returns at most 200 (`CANVAS_LIST_LIMIT`), newest `updatedAt` first, never elements.
- Create is one nested write (Canvas plus the OWNER member). A valid session whose user was deleted gets 401 and nothing is written. TODO(hardening): a per-user write limit on create.

**Thumbnails**

- Body `{ dataUrl: string | null }` (`null` clears it). Only `data:image/png;base64,` or `data:image/jpeg;base64,` with strict base64, at most 100 KB (`THUMBNAIL_MAX_LENGTH`), and the decoded bytes must start with that type's signature. Anything else is `400 VALIDATION_ERROR` without the value.
- The write never changes `updatedAt` (a thumbnail is not an edit): it is one parameterized raw `UPDATE`, because Prisma's `@updatedAt` would bump it. Rate limit: 10 per minute per user.
- Client (`features/thumbnail/`): driven by the store's `localCommits` counter (local commits only). About 10 s after the last local commit and at most every 30 s, for owners and editors, while the tab is visible, the adapter is online and no gesture, text edit or dialog is open (checked again inside `requestIdleCallback`). It uploads only when the scene signature (sorted live `id:version:versionNonce`) changed. 320 px on the longer side, light theme, white background: PNG, then JPEG 0.75 and 0.5 if over 100 KB. A thumbnail that takes over 200 ms raises the idle delay to 30 s. 403 or 404 stops it; other failures are silent and retried on the next commit.

**Share links**

- `role` is `EDITOR` or `VIEWER`. `expiresAt` is an ISO date in the future, at most 365 days ahead, or null (never expires).
- Create is idempotent: a live link for the role is returned unchanged with 200. A new link, `reset: true` or a replaced expired link returns 201; reset and expired-replace issue a new token in one upsert on the unique index (the row id stays). Two concurrent first creates end with one link.
- Per-user limit on POST: 20 per minute. All share routes send `Cache-Control: no-store`. `DELETE` with a malformed, unknown or other canvas's link id returns 404.
- **Join:** IP limit 30 per minute on `/share/*`, then `requireAuth` (so a signed-out caller cannot probe tokens). Unknown, malformed, revoked and expired tokens all get the identical `410 INVALID_LINK`; expiry uses the server clock. `decideJoin` (`common`) decides: a new member gets the link's role; an existing one is only upgraded (a conditional update that matches lower roles); an OWNER stays OWNER. A canvas deleted during the join gives `INVALID_LINK`; a deleted session user gives 401.
- An unauthenticated join returns 401, and the frontend sends the user to sign in and back to `/join/:token`.

**Members** (rules in `api/members.ts`, routes in `features/members/members.ts`, logic in `membersService.ts`)

- `GET` (any member) returns exactly `{userId, name, avatar, role}` per member in join order, never an email.
- `PATCH` (OWNER): `role` is `EDITOR` or `VIEWER` (`OWNER` is 400). A malformed or non-member target is 404; the owner as target is 403 (`checkRoleChange`). An unchanged role returns 200 and notifies nobody. The update is one statement whose `WHERE` excludes OWNER rows.
- `DELETE` (`checkRemoval`): the OWNER removes anyone but themselves; any other member removes only themselves (leave); the owner cannot leave (403, "Delete the canvas instead"). One `deleteMany` that never matches an OWNER. The removed member's next request for the canvas is 404.
- After each committed change (role changed, member removed or left, canvas deleted) the service calls `platform/ws-notifier.ts` (6.8) without awaiting it.

### 5.4 Error format

All errors use `{ "error": { "code": "...", "message": "...", "details": {} } }`. Codes and statuses live in `ERROR_STATUS` (`api/api-schemas.ts`).

| Code                  | Status | When                                                                    |
| --------------------- | ------ | ----------------------------------------------------------------------- |
| `VALIDATION_ERROR`    | 400    | Body or params fail the schema                                          |
| `UNAUTHENTICATED`     | 401    | Missing or invalid cookie or ticket                                     |
| `FORBIDDEN`           | 403    | Role too low (for example a viewer editing)                             |
| `NOT_FOUND`           | 404    | Missing resource, or the user is not a member                           |
| `EMAIL_TAKEN`         | 409    | Sign-up with an existing email                                          |
| `INVALID_LINK`        | 410    | Share link unknown, malformed, revoked or expired (identical response)  |
| `PAYLOAD_TOO_LARGE`   | 413    | Request body over 1 MB                                                  |
| `DAILY_LIMIT_REACHED` | 429    | 15 AI prompts used today. Message: "You have reached your daily limit." |
| `RATE_LIMITED`        | 429    | Rate limit hit                                                          |
| `INTERNAL`            | 500    | Unexpected error. Generic message; details are only logged              |
| `AI_FAILED`           | 502    | Gemini failed, timed out or returned invalid output twice               |
| `AI_BUSY`             | 503    | Gemini 429 or 503 (overloaded). Message: "AI is busy, try again later"  |
| `AI_UNAVAILABLE`      | 503    | AI not configured (no `GEMINI_API_KEY`), bad key or bad model name      |

### 5.5 AI generation flow

Code: `features/ai/` in the HTTP server (`aiService.ts`, `geminiClient.ts`, `usageService.ts`, `systemInstruction.ts`, the only system prompt).

1. Route chain: `requireAuth`, `requireRole(EDITOR)`, a per-user limit (10 per minute), then prompt validation. All responses are `no-store`.
2. **Reserve a slot.** In one transaction, upsert today's `UsageCounter` with `aiPromptCount + 1`. Above `AI_DAILY_LIMIT`, undo it and return `429 DAILY_LIMIT_REACHED`.
3. **Call Gemini** (`GEMINI_MODEL`) with the system instruction and structured JSON output using the `DiagramSpec` schema. Google rejects large `maxItems` on arrays of objects, so the schema sent to Gemini omits `maxItems` and zod enforces the limits. A 20 s timeout is shared by the first call and the retry.
4. **Validate** with zod. If invalid, retry once with the validation error appended. Still invalid or failed: `502 AI_FAILED`. A Gemini 429 or 503 (first call or retry): `503 AI_BUSY`. Missing key, bad key or bad model name: `503 AI_UNAVAILABLE` (the server still starts without a key). A failed call logs `{ model, status, googleStatus }` only, never the error message.
5. **Auto-layout** with dagre. Node size is estimated as `chars × fontSize × 0.6` (labels wrap at 240 px) plus padding, sized so the label fits the shape's text box (a diamond needs 2×, an ellipse 1.41×), at least 120 × 60. Direction comes from the spec (`TB` default, `LR` for pipelines). `nodesep` 50, `ranksep` 70.
6. **Convert to elements** (`specToElements`, `ai/diagram-layout.ts` in `common`, imported as `@repo/common/diagram-layout`). Nodes become shapes with `text`. Edges become arrows bound at both ends, with points from dagre snapped onto the shape outlines (`bindingFromPoint`, `getAnchorPoint`) so `recomputeBoundArrows` changes nothing; `endArrowhead` is `arrow`; an edge label becomes the arrow's `text`. Self-loops are skipped; of duplicate edges only the first is kept. New ids, increasing `zIndex` (shapes, then arrows), `version: 1`, the diagram starting at (0, 0).
7. **Return** `{elements, usage: {used, limit}}`. The server never writes the elements to the canvas. The client inserts them with the store's `insertGenerated`:
   - Refused for a viewer, during a gesture (`busy()`), before the first load, and before the canvas size (`viewSize`) is known.
   - Each element is validated again with `canvasElementSchema` (invalid ones dropped and counted), at most 1,000 (`MAX_GENERATED_ELEMENTS`), never past the scene's 5,000 live elements.
   - Copies come from `pasteElements`, moved so the diagram's center is the view center, in ONE commit with ONE history entry. They are selected, the tool returns to select, and the view (not in history, never sent) centers the diagram, or fits it (zoom 0.1 to 1, 40 px margin) when it is too big.
   - A refused insert keeps the result in the panel with an Insert button, so no prompt is spent twice.
8. **Failures and refund.** Everything after the reserve (Gemini, layout, parsing with `aiGenerateResponseSchema`) runs in one `try`, and the slot is refunded exactly once, in `finally`, for the day the reserve returned. Only `AI_FAILED`, `AI_BUSY`, `AI_UNAVAILABLE` and `DAILY_LIMIT_REACHED` reach the client as they are; any other error becomes `AI_FAILED`, logged as `{ errorName }` only. A failed refund is logged the same way and never changes the response.

The prompt is never stored and never logged. Only the prompt text goes to Gemini.

Known behavior: a client that disconnects mid-request cancels nothing; a successful call still spends the slot. TODO(hardening): pass an `AbortSignal` from `res.on("close")` into the Gemini call.

### 5.6 Account deletion

**Designed, not built yet** (ROADMAP task 6.1):

1. Verify the password.
2. Collect the user's owned canvas ids and membership canvas ids.
3. `prisma.user.delete` (cascade does the rest).
4. Notify the WS server: `canvas-deleted` for owned canvases, `members-changed` with `removed` for the others.
5. Clear the cookie.

## 6. WebSocket Server

### 6.1 Connection

- Endpoint `/ws?ticket=<jwt>`: an HTTP server with `ws` in `noServer` mode, upgrading only on `/ws` (anything else is HTTP 404).
- `Origin`, if present, must equal the normalized `WEB_ORIGIN` (`null` never matches), otherwise HTTP 403 before the upgrade. A missing `Origin` is allowed (non-browser tools).
- The ticket is verified before the upgrade: HS256, expiry (5 s tolerance), `typ: 'ws'`, `sub`, and a one-time `jti` kept in memory until expiry. A bad, expired or reused ticket is still upgraded and then closed with `4401`, so the browser sees the code (a refused upgrade only shows as 1006).
- The client must send `join_room` within 10 s (else `4408`). Role and name are read from `CanvasMember` at join time, never trusted from the client. A non-member and a missing canvas both get `4404` after the same query, so canvas ids cannot be probed.
- Each connection's messages are handled one at a time, in arrival order (a `join_room` finishes, room load included, before the next message). Rate limits (6.7) apply on arrival.
- Heartbeat: a ping every 30 s; connections that miss a pong are terminated. `maxPayload` is 512 KB.
- The request URL is never logged (it holds the ticket): logs carry the path only, and every logged string has its query string redacted (`redactQuery`).

### 6.2 Message envelope

Every message is JSON `{ "type": string, "payload": object }`, validated with a zod discriminated union from `common` (`sync/ws-messages.ts`). Invalid messages get an `error` message. Elements are always sent as arrays of full element objects (only the changed ones), never as diffs.

### 6.3 Client to server

| Type              | Payload                       | Rule                                                                                                                                           |
| ----------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `join_room`       | `{canvasId}`                  | Must be a member. One room per connection (another join gets `ALREADY_IN_ROOM`)                                                                |
| `leave_room`      | `{}`                          | Leaves the room; the server closes the connection with `1000`                                                                                  |
| `elements_update` | `{elements: CanvasElement[]}` | EDITOR or OWNER only. At most 200 elements per message                                                                                         |
| `cursor_move`     | `{x, y, laser?}`              | Scene coordinates. Allowed for viewers. Client sends about 20 per second. `laser: true` while the laser pointer is down (COL-11), else omitted |
| `cursor_leave`    | `{}`                          | The pointer left the canvas (pointerleave, window blur, touch lift)                                                                            |

### 6.4 Server to client

| Type              | Payload                             | When                                                                                                                                     |
| ----------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `room_state`      | `{canvasId, role, elements, users}` | Reply to `join_room` (full scene). `users`: everyone online, one entry per user, at most `WS_MAX_ROOM_USERS` (200)                       |
| `elements_update` | `{from, elements}`                  | Other users' accepted changes. `from` is a user id, or `server` when it corrects a stale sender                                          |
| `cursor_update`   | `{userId, x, y, laser?}`            | Another user's pointer. `laser: true` only while that user's laser pointer is down                                                       |
| `user_joined`     | `{userId, name, color}`             | To the others, on a user's first connection in the room                                                                                  |
| `user_left`       | `{userId}`                          | To the others, when a user's last connection leaves                                                                                      |
| `cursor_left`     | `{userId}`                          | That user's pointer left the canvas, or one of their tabs closed while another stays                                                     |
| `saved`           | `{at, ack}`                         | After each successful save, per connection. `ack`: this connection's `elements_update` messages applied before the flush began           |
| `role_changed`    | `{role}`                            | The owner changed this user's role (`EDITOR` or `VIEWER`), to each of their connections. Later messages are checked against the new role |
| `error`           | `{code, message}`                   | Validation, permission or limit problems                                                                                                 |

```json
{ "type": "join_room", "payload": { "canvasId": "cm9x1abc" } }

{ "type": "room_state", "payload": { "canvasId": "cm9x1abc", "role": "EDITOR",
  "elements": [ { "id": "e1", "type": "rectangle", "version": 3, "versionNonce": 884213 } ],
  "users": [ { "userId": "u1", "name": "Asha", "color": "#e8590c" } ] } }

{ "type": "error", "payload": { "code": "FORBIDDEN", "message": "Viewers cannot edit" } }
```

**Presence (PRD COL-5).** A user counts once however many tabs they have. `room_state.users` lists each user once in the order they first joined (the joiner included), cut to 200; later users still arrive through `user_joined`. `name` comes from the database (never an email). `color` is `colorForUser(userId)` (`sync/presence.ts`: 10 colors, each at least 4.5:1 with white text, a stable hash of the id), so the client computes its own color the same way. The client keeps presence per connection in the store's `collaborators`, apart from `elements`: `room_state` replaces it, a dropped connection clears it.

**Cursors (PRD COL-4).** `cursor_move` and `cursor_leave` from a joined connection become `cursor_update` (plus `laser: true` only when the sender's `laser` is exactly `true`) and `cursor_left` for every connection of the other users, never the sender's own tabs. Before the join they are ignored. They share a bucket of 30 per second; over it they are dropped silently (not a violation). Coordinates beyond `CURSOR_COORD_LIMIT` (±10,000,000) are dropped; the client clamps to the same range. Cursors are never stored and never mark the room dirty. Bandwidth is about 100 bytes per message (fine for small v1 rooms; TODO(hardening) in `ws-adapter.ts`: a lower rate in large rooms).

**Close codes** (`WS_CLOSE`): `1000` after `leave_room`; `1001` server shutting down (reconnect); `1011` internal error (room load failed); `1013` too far behind on broadcasts (send buffer over about 24 MB; reconnect and re-sync); `4401` bad, expired or reused ticket; `4403` removed from the canvas; `4404` canvas not found, deleted, or not a member; `4408` no `join_room` in time; `4429` too many violations.

**Error codes** (`error.code`, `wsErrorCodeSchema`): `VALIDATION_ERROR` (not JSON or fails the schema), `FORBIDDEN` (viewer edit), `CANVAS_FULL`, `RATE_LIMITED`, `ALREADY_IN_ROOM`, `NOT_IN_ROOM` (`elements_update` before joining), `REMOVED` (removed or left; the `4403` close follows and the client stops without re-syncing), `INTERNAL`.

**The "saved" rule (client).** The WsAdapter keeps three counters per connection, reset on every join: `sent` (its `elements_update` messages), `dropped` (errors `RATE_LIMITED`, `FORBIDDEN`, `CANVAS_FULL`, `VALIDATION_ERROR`, one per dropped update) and `lastAck` (from `saved`). The status is **saved** only when nothing is queued and `lastAck === sent - dropped`. Because one connection's messages and replies are ordered, the status can show "saving" too long but never "saved" too early. Messages from an older connection are ignored.

### 6.5 Rooms and persistence

```ts
interface Room {
  canvasId: string;
  elements: Map<string, CanvasElement>; // live scene
  clients: Map<WebSocket, { userId: string; name: string; color: string; role: Role }>;
  dirty: boolean;
  flushTimer?: NodeJS.Timeout;
}
```

1. **First join:** load `Canvas.elements` into a new room. Concurrent first joins share one load. A failed load is not kept and never flushed. Stored elements that fail the schema are dropped (only their count is logged).
2. **Edit:** merge (6.6), mark dirty, schedule a flush. Every processed `elements_update` counts toward `ack` and marks the room dirty, even when all its elements were stale, so the sender still gets `saved`.
3. **Flush:** 2 s after the last change, at most 10 s apart. It snapshots the scene (after pruning old tombstones) and each connection's ack count when it starts; flushes never overlap. Writes the whole array with `updateMany` and an explicit `updatedAt`, then sends `saved`. A failed flush keeps the room dirty and retries with backoff (1, 2, 4 ... 30 s). If the canvas no longer exists, the clients are closed with `4404` and the room is dropped.
4. **An editor leaves:** when an OWNER or EDITOR connection leaves a room that stays open with unsaved changes, the room flushes at once (that tab no longer holds the changes).
5. **Last client leaves:** flush, then drop the room after 30 s empty (a join cancels the timer). An empty room whose flush keeps failing is kept until it saves.
6. **Shutdown (SIGTERM/SIGINT):** stop accepting, flush all dirty rooms (at most 10 s), close sockets with `1001`, exit. A second signal exits at once.
7. **Caps** (`sync/ws-messages.ts`): at most 5,000 live elements, 10,000 stored (live plus tombstones) and about 20 MB serialized per canvas. At the stored cap the oldest tombstones are pruned first (never one accepted in the same message). A message that would still break a cap is refused whole with `CANVAS_FULL`. 20 images take 6.0 MB at the 300,000-character insert target and 10.0 MB at the 500,000 maximum, both under 20 MB.

- Broadcasts check each receiver's `bufferedAmount` first; a receiver over the limit is closed with `1013`. Direct replies (such as `room_state`) are not limited.
- **Known limit: a kill without SIGTERM** (`kill -9`, OOM, crash) loses what the room accepted after its last flush (at most 2 s, 10 s under steady edits), but only when no connected editor still holds those changes: after the restart every editor rejoins and resends what the reloaded room does not have (6.7). It can still lose changes whose author's connection died silently within that window while only viewers stayed. Nothing acknowledged by `saved` is ever lost. Removing the rest needs a write-ahead log or a shorter debounce; neither is in v1.
- **Run ONE WS instance** (logged at startup): two instances would each hold a copy of a canvas and overwrite each other's saves. Scaling out needs Redis pub/sub and a room owner per canvas.

### 6.6 Handling `elements_update`

```ts
for (const incoming of msg.payload.elements) {
  const local = room.elements.get(incoming.id);
  if (shouldAccept(local, incoming)) {
    room.elements.set(incoming.id, incoming);
    accepted.push(incoming);
  } else {
    rejected.push(local!); // sender is stale
  }
}
if (accepted.length) {
  broadcastExcept(sender, {
    type: "elements_update",
    payload: { from: userId, elements: accepted },
  });
  markDirty(room);
}
if (rejected.length)
  send(sender, { type: "elements_update", payload: { from: "server", elements: rejected } });
```

The sender's role is checked first (read when the message is handled, so an edit queued behind a downgrade is refused): a `VIEWER` gets `error FORBIDDEN` and the message is dropped. The sender never receives an echo of accepted changes.

### 6.7 Limits and reconnection

**Server limits (per connection):** `elements_update` uses a token bucket (burst 50, refilled at 30 per second); a message over it gets `RATE_LIMITED` and counts as a violation. Invalid messages and refused viewer edits are violations too. More than 3 violations in 10 s closes with `4429`. Cursor messages over 30 per second are dropped silently.

**Client (`WsAdapter`, `features/collaboration/sync/ws-adapter.ts`):**

- **Reconnect backoff:** 1, 2, 4, 8, 15, 15 ... s, each times a random 0.8 to 1.2, never above 15 s (`reconnectDelay`), reset after a join. Each attempt fetches a new ticket. A ticket request without an answer in 10 s, and a socket without `room_state` 15 s after it opened, are abandoned and retried.
- **Offline edits** are kept in a map by element id (latest wins), up to 5,000 ids with a notice; anything beyond is still resent by the merge after reconnect.
- **Network and sleep:** `offline` drops the socket at once (status offline, edits kept). `online` reconnects at once, even when the socket still looks open (after a sleep it can be dead without a close event); so does the tab becoming visible after 60 s or more hidden (`STALE_AFTER_HIDDEN_MS`). Forced reconnects happen at most once per second (`MIN_FORCED_RECONNECT_GAP_MS`) and never before a 429's wait is over. TODO(hardening): full jitter for large rooms.
- **Ticket request:** network error or timeout: offline, retry with backoff. `401`: go to sign in (the session loop guard; TODO(hardening): unsent edits are lost here). `429`: wait `Retry-After` (else 30 s) plus 0 to 20% jitter.
- **Close codes:** `4401` gets one immediate retry with a new ticket per page load, then sign in. `4403`: "You no longer have access to this canvas". `4404` while in the room: "This canvas was deleted by the owner". `4404` in answer to a (re)join: "This canvas isn't available anymore. It may have been deleted, or your access may have been removed." (the server answers both cases alike). All of these stop for good, with a Back to dashboard link (the owner's own tab goes straight to the dashboard). Anything else (1001, 1006, 1011, 1013, 4408, 4429) reconnects with backoff.
- **After reconnect:** send `join_room`, merge `room_state` with `shouldAccept` through `applyRemoteElements` (`activeIds` are skipped), then resend every local element the server copy does not beat (`shouldAccept(server, local)`). This also covers a server restart.
- **Refused changes:** `RATE_LIMITED` reconnects at once and merges as above. `CANVAS_FULL`, `FORBIDDEN` and `VALIDATION_ERROR` show a notice and reconnect with the **server copy winning** (`replaceElements`; the queue is dropped), so a refused change is not resent forever.
- **Role changes (`role_changed`):** the adapter sets the store role at once. A downgrade to `VIEWER` drops the unsent queue and reconnects with the server copy winning, with the notice "You can now only view this canvas." (plus "Your unsaved text was discarded." if a text edit was open). An upgrade only sets the role ("You can now edit this canvas."). Viewers never send: the store does not commit for them (7.3), and `sendElements` with role `VIEWER` drops everything. Server side, `RoomManager.changeRole` sets the role on every connection of that user (never for an OWNER; a no-op when unchanged).
- **Sending:** pending changes flush at most every 50 ms, in messages of at most 200 elements and about 450 KB (`chunkElements`). One oversized element goes alone, still under 512 KB (the largest valid element, an image at the 500,000-character maximum, is about 500.4 KB; checked by `convergence/images.e2e.test.ts`). At flush time a pending copy that a newer remote copy already beat is not sent. Nothing is sent before `room_state`. The queue is also flushed on `pagehide` and when the tab is hidden.

Dev check: `npx tsx scripts/smoke.ts` in `apps/ws-server` (needs `pnpm dev`) signs up a throwaway user, joins a new canvas, sends one element, waits for `saved`, then removes a member and expects `4403`.

### 6.8 Internal endpoints (HTTP server to WS server)

A small plain `node:http` listener (`internal/internal-server.ts`) on `WS_INTERNAL_HOST:WS_INTERNAL_PORT` (host `127.0.0.1` by default; a non-loopback host logs a warning). Protected by the header `x-internal-secret`, compared in constant time (`secretsEqual`). `POST` with `application/json` only; the secret is checked first (`401`), unknown path or method `404`, other content types `415`, bodies over 4 KB `413`, schema failures `400` (`internalMembersChangedSchema`, `internalCanvasDeletedSchema` in `common`), more than 8 requests at once `503`. No CORS headers; WebSocket upgrades dropped. It logs ids only.

| Endpoint                         | Body                                  | Effect                                                                                   |
| -------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------- |
| `POST /internal/members-changed` | `{canvasId, userId, role?, removed?}` | Role change sends `role_changed`. Removal sends `error REMOVED`, then closes with `4403` |
| `POST /internal/canvas-deleted`  | `{canvasId}`                          | Closes all clients with `4404` and drops the room without saving                         |

- The HTTP server calls these after its database change commits (`platform/ws-notifier.ts`: 2 s timeout, never awaited by the route, failures logged by path, ids and status only, never the secret).
- **The database is the truth at join; the notifier is an optimization.** A lost call never grants access, because every join re-reads `CanvasMember`.
- Nothing changes an OWNER: the schema refuses `role: OWNER` and rooms skip OWNER connections. After a removal the room ignores role changes for that user until they join again.
- **Re-check:** every 5 minutes (`MEMBERSHIP_RECHECK_MS`) each room compares its connected users with the database: a membership that is gone closes their connections (`REMOVED`, `4403`); a different role is applied as `role_changed`. This covers lost notifications.
- Replace with Redis pub/sub when scaling out.

## 7. Frontend (Next.js)

### 7.1 Routes

| Route                | Purpose                                                       | Access    |
| -------------------- | ------------------------------------------------------------- | --------- |
| `/`                  | Landing page (static)                                         | Public    |
| `/draw`              | Guest canvas (local only, no AI)                              | Public    |
| `/privacy`           | Plain-language privacy page (static)                          | Public    |
| `/signin`, `/signup` | Auth screens                                                  | Public    |
| `/dashboard`         | List, search, create, rename, delete and leave canvases       | Signed in |
| `/settings`          | Profile (read-only), theme, sign out                          | Signed in |
| `/canvas/[id]`       | Collaborative editor with AI panel                            | Signed in |
| `/join/[token]`      | Calls `POST /share/:token/join`, then redirects to the canvas | Signed in |
| `/dev/ui`            | Gallery of UI primitives (404 unless development)             | Dev only  |

Pages in `app/` are thin; each renders a component from `features/<name>/`.

**Public pages**

- **Landing** (`features/landing`): statically prerendered; never loads the session, the editor or Konva (only `LandingNav` is a client component). All text is in `features/landing/lib/copy.ts`. The hero image is an optional file, `apps/web/public/landing/hero.svg` (not in the repo yet; an SVG exported from the app, always light; dark theme applies the canvas look `invert(0.93) hue-rotate(180deg)`). Without it a placeholder keeps the layout. TODO(hosting): no `og:image` until the public URL is known.
- **Privacy** (`PrivacyContent`): static, public and outside the proxy matcher. All text is in `features/landing/lib/privacy-copy.ts` with `PRIVACY_LAST_UPDATED`. Every claim is checked against the code and must change with it (open before launch: account deletion, follow-up prompts, Gemini tier, contact, log retention).

**Route protection** is `apps/web/proxy.ts` (Next.js 16 renamed `middleware` to `proxy`; Node.js runtime). It is UX only; the API enforces everything. Rules are in `features/auth/lib/route-rules.ts`; a new protected page is added there and to the matcher, with tests.

- It only checks that the `token` cookie exists and never calls the API. The matcher lists only `/dashboard`, `/settings`, `/canvas`, `/join` (and below), `/signin` and `/signup`.
- No cookie on a protected route: redirect to `/signin?next=<path and query>`. A cookie on `/signin` or `/signup`: redirect to `/dashboard`. Pages it lets through get `Cache-Control: no-store`. It sends `Referrer-Policy: no-referrer` on `/join/*`, `/signin` and `/signup` (their `next` can hold a share token).
- After sign-in the app goes to `next` only if `safeNextPath` accepts it (a same-origin path starting with a single `/`; no `//`, backslashes, control characters, percent-encoded escapes, over 2,048 characters, or `/signin`/`/signup`), else `/dashboard`.
- TODO(hosting): the proxy sees the API's cookie only because both share a host in development. On different hosts, serve the API under the web origin (a rewrite of `/api/v1/*`) or set a shared cookie `Domain`.

**Session**

- `SessionProvider` (GET `/auth/me` once) is loaded only in `app/(app)/layout.tsx`, never on `/` or `/draw`. The user is kept in memory only, never in `localStorage`. Signed-in content renders only after `/auth/me` succeeds; a page restored from the back/forward cache re-checks it.
- **Loop guard** (`features/auth/lib/session-guard.ts`): a 401 from `/auth/me` means the cookie the proxy saw is stale. The client calls `/auth/signout` once and redirects to `/signin` at most once per page load, adding `&reason=expired`. The sign-in page shows "Your session expired. Please sign in again." only for that value, then removes `reason` from the URL.
- **Sign out** (`useSignOut`, `features/shell/hooks/use-sign-out.ts`, shared by the user menu and settings): one call at a time; `ok` goes to `/signin`, `network` or `failed` shows an error toast, `rejected` (401) runs the loop guard. In the editor it first asks for confirmation when changes are unsaved (`signOutNeedsConfirm`, the `beforeunload` rule).

**Signed-in pages**

- **App shell** (`features/shell`, route group `app/(app)/(shell)/`): a top bar with the logo and `UserMenu` (Dashboard, Settings, a Theme row, Sign out). The editor and join pages are outside the group.
- **Dashboard** (`features/dashboard`): works on the list `GET /canvases` returned (at 200 a line says search covers only those). Search, the All / Owned / Shared filter and sort are in memory; grid or list view is the cookie `dashboard-view` (never localStorage). Owners can Rename and Delete; others can Leave canvas. Delete and Leave wait for the server; then focus moves to the next card, else the previous, else New canvas.
- **Settings** (`features/settings`): Profile (read-only name and email), Appearance (`ThemeToggle`), Session (Sign out). The Danger zone card (account deletion) comes with task 6.1.
- **Join** (`features/collaboration/components/JoinPage.tsx`): before any network call it replaces the URL with `/join`, keeping the token only in memory (never in storage); on success `router.replace('/canvas/<id>')` replaces the same history entry, so Back never retries the token. `INVALID_LINK` shows a friendly page; other failures offer Retry; a 401 sends the user to sign in once with `next=/join/<token>`. The join fetch uses `referrerPolicy: "no-referrer"`. Note: `next dev` prints request paths (including tokens) to the terminal.

### 7.2 Client state and sync

- **Zustand store** (`features/editor/store/editor-store.ts`) holds: `elements` (Map by id), `selectedIds`, `tool`, `viewport {x, y, scale}`, `draft`, `activeIds` (elements being dragged or edited locally), `currentStyle` (for new elements), history stacks, `role`/`canEdit`, presence (`collaborators`) and `remoteCursors`. Tool names come only from `TOOLS` (`features/editor/store/tools.ts`).
- **`commit(changed)`** bumps every element already in the store relative to the **stored** version (a stale input copy cannot lower it), stores new elements as created (`version: 1`), writes a new `Map`, then calls `adapter.sendElements`. Deleted elements stay in the Map as tombstones. With `{ history: true }` it also records an undo entry (8.9) and adds recomputed bound arrows (8.6).
- **SyncAdapter** (`shared/sync/sync-adapter.ts`) hides where changes go: `load(): Promise<CanvasElement[]>`, `sendElements(elements)`, `status`, `subscribeStatus(listener)`, `dispose()` (flushes pending work), and optional `attach(sink)`. The sink is the store (`applyRemoteElements`, `getElements`, `replaceElements`, `setRole`), so an adapter can apply remote changes but never commit. The editor never talks to the WebSocket directly.
- **LocalAdapter** (guests, `features/editor/sync/local-adapter.ts`): stores `{ version: 1, elements }` under `excalclone:guest-scene`. Load validates each element and ignores invalid data. Autosave is debounced 500 ms and also runs on tab hide, `pagehide` and `dispose()`. Tombstones are not saved. If storage cannot be written the status is `offline`; on `QuotaExceededError` a toast says "Browser storage is full. Sign in to save bigger canvases or remove an image." (once until a save succeeds). The guest path never imports session, auth or shell code (`guest-isolation.test.ts`).
- **WsAdapter** (signed in; the only code that talks to the WebSocket; rules in 6.7): `load()` resolves with the first `room_state`. The store is created with `waitForLoad`: commits are ignored and the canvas is not mounted until that scene arrives, so an empty local scene can never overwrite the server copy. `load()` after `dispose()` connects again (React StrictMode mounts twice), and only one socket is ever live. `dispose()` sends what is queued, closes with 1000 and cancels every timer. Status: `connecting`, `saving`, `saved` or `offline`. The page warns on `beforeunload` while changes are unconfirmed.
- **Remote and batch updates** go through `FrameBatcher` (`shared/sync/frame-batcher.ts`: one copy per id, the one `shouldAccept` prefers) into the store's `applyRemoteElements`, at most once per animation frame. Winners are stored as given (no bump, no history, not sent back), elements in `activeIds` are held back (8.9). Remote updates never call `commit` and never recompute bound arrows.
- **Role:** the role from `room_state` and `role_changed` goes into the store; the page's GET role is only a placeholder before the first `room_state` (`effectiveRole`).
- **Cursors:** the canvas sends its pointer through the store's `sendCursor` (scene point, or null on pointerleave, window blur or touch lift) straight to the adapter, never through `commit`, history or the element queue. The WsAdapter sends at most one `cursor_move` per 50 ms, only while joined; a change of the laser flag is sent at once (`Throttle.runNow`). Incoming `cursor_update` goes through a per-frame `CursorBatcher` into `remoteCursors` (`userId -> {x, y, lastSeen, stale, laser?}`), so cursor traffic never re-renders the scene. `cursor_left` and `user_left` remove a cursor; a dropped connection clears all. A cursor silent for 10 s fades out (300 ms) and is removed by `createCursorSweeper`, whose interval runs only while cursors exist. Names are drawn through `sanitizeDisplayName`.
- **Style panel** (`StylePanel`): shown when something is selected or a draw tool is active. Fields show only where they apply. With a selection, a change goes to every selected element in one `commit` and also sets `currentStyle`; with no selection it only sets `currentStyle`. Differing values show "Mixed". The opacity slider commits at most every 50 ms and once at the end (one history group). Palette, widths (1, 2, 4), font sizes (16, 20, 28, 36) and fonts (Sans, Serif, Mono) live only in `features/editor/lib/style-options.ts`. Swatches are drawn with `themeColor` but compared and stored as the original color (`isColorChecked`). "More colors" opens a Popover accepting `#rgb` or `#rrggbb` (`parseCustomColor`), stored lowercase. The panel reads one flat, shallow-compared `stylePanelView`, so commits that change no style value do not re-render it.
- **Canvas page** (`/canvas/[id]`, `features/collaboration/components/CanvasEditorPage.tsx`): GET `/canvases/:id` first (404: not found panel, 401: sign in, other: Retry), then `CanvasSession` mounts the editor (`EditorLoader`) on a WsAdapter.
- **Header** (`CanvasHeader`, a floating pill top right): back to dashboard, title, `SaveStatus` ("Saving…" only after 500 ms, "All changes saved", "Offline - changes will sync when you reconnect"; the header's only `role=status` region), `PresenceList` (current user first, at most 5 avatars then +N), a "View only" badge for viewers, the AI toggle, and Share (owner) or Members (others). Offline shows as a warning pill under the header.
- **Guest header** (`GuestHeader`, `/draw`): "Saved in this browser" or "Could not save in this browser", a "Sign in to use AI" link and Sign in.
- **Main menu** (`MainMenu`, entries from `mainMenuEntries`): Open file and Insert image (editors only), Save to file, Export image, Copy as PNG, Keyboard shortcuts, the Theme row, then account entries (signed in) or Sign in / Sign up (guests). Actions run synchronously inside the click (`runMenuSelection`), so file pickers and Copy as PNG keep the user gesture. Actions that read the scene save an open text edit first. The account entries reach the editor through one prop (`EditorLoader account`), built by `useAccountMenu` (`features/shell`).
- **Share dialog** (`ShareDialog`, owner only; the server checks again): one switch per role (on creates, off revokes), an expiry choice (never, 1, 7 or 30 days), the link with Copy, Reset link, and the note "People who already joined keep access until you remove them." Under it `MembersList`: role select, Remove with a confirmation that names the person (optimistic with rollback). Non-owners get `MembersDialog`: the list read-only and Leave canvas. Names are text only.
- **AI panel** (`features/ai/components/AiPanel.tsx`, rules in `features/ai/lib/ai-panel.ts`): shown only when the **store** role is OWNER or EDITOR (a downgrade unmounts it and drops anything in flight). Closing hides it and keeps it mounted, so a request in flight survives. One request at a time; Ctrl/Cmd+Enter sends; the textarea is a typing target (no canvas shortcuts). The prompt lives only in component state (and a ref for Retry), never in the store, storage or a log. Usage ("12 of 15 left") comes from `GET /ai/usage` on mount, from each response, and again after errors. `DAILY_LIMIT_REACHED` shows "You have reached your daily limit. Resets at HH:MM." with input disabled until `resetsAt`. `AI_FAILED`, `AI_BUSY` and network errors offer Retry. Guests see only "Sign in to use AI".
- **Phone layout** (under 768 px; `COMPACT_MAX_WIDTH` = 767 in `shared/ui/lib/media-query.ts`, read by `useCompactLayout()`; the CSS repeats it and `compact-breakpoint.test.ts` checks every editor CSS file): the canvas container is never touched; only the floating chrome rearranges. The toolbar is a scrolling pill at the bottom (`scrollLeftToReveal` keeps the active tool visible), zoom and undo sit above it, the header shrinks, the `?` button hides, the style panel becomes a bottom sheet (closed by Close, selection loss or Escape via `useSheetEscape`), and controls are at least 44 px. Layout variables on `.root` of `Editor.module.css` (`--ed-top/right/bottom/left`, safe-area insets) place everything; `/draw` and `/canvas/[id]` set `viewport-fit=cover`. Known gap: from 768 to about 1010 px the desktop toolbar and header overlap.
- **Toasts:** one area, `ToastViewport` in the root layout (bottom center, above dialogs). Every `StatusMessage` pushes to the shared queue (`toast-queue.ts`: one visible, at most 3 waiting, one per source); success and info hide after 2.5 s, errors after 6 s (with Dismiss). The polite `role="status"` region is always mounted and nothing is announced twice. Conflict and "View only" notices use the neutral info tone (the "View only" hint at most every 3 s, one conflict notice per gesture).
- **Loading and errors:** `CanvasLoading` (full viewport in `--bg-canvas`, "Loading canvas…") shows while the canvas is fetched, while editor code loads and until the first scene, so dark theme never flashes white. `not-found`, `error` and `global-error` show the logo, one sentence and a way back; never the message or stack (at most Next's digest); nothing is logged yet. `global-error` brings its own `<html>`, theme script and `globals.css`.

### 7.3 Read-only viewers (PRD COL-2)

The server refuses viewer edits (6.6); the client never offers one.

- **Store:** `setRole` sets `role` and `canEdit` together (`canEditRole`: OWNER, EDITOR and guests with role `null` edit; VIEWER does not). For a viewer `commit()` changes and sends nothing, and every action that changes elements does nothing: delete, paste, cut, duplicate, Alt-drag, group, layer order, style, text editing, import (`readOnly`), image insert (`readOnly`), eraser, drawing, move, transform, endpoint edit, undo and redo. `selectTool` accepts only `selection`, `hand` and `laser` (`VIEWER_TOOLS`). A test classifies every store action as "edit" or "read-only" and fails on an unclassified one.
- **Downgrade to VIEWER:** `setRole` drops any draft, move, transform, endpoint edit, eraser drag, history group and open text edit without committing, clears `activeIds` and puts a draw tool back to select. The thumbnail uploader drops its pending upload. An upgrade brings the tools back.
- **Viewers can:** pan, zoom, select (outline only, no Transformer or handles), use the laser pointer, copy, see presence and cursors, export (PNG, SVG, Copy as PNG) and save to file (JSON). They already see the whole scene, so this is by design. Open file and Insert image are hidden and Ctrl/Cmd+O is ignored.
- **UI** (`features/editor/lib/read-only-ui.ts`): the toolbar renders only select, hand and laser; no style panel; the cursor is only `default`, `grab`, `grabbing` or `crosshair`; a "View only" badge in the header. `shortcutAllowed(action, canEdit)` keeps select, hand, laser, Escape, Space, copy and save; other editing shortcuts, cut and paste show the "View only" hint (`noteReadOnly`).

### 7.4 Theme, design system and accessibility

**Principles**

1. **Tokens first.** Every UI color, size, radius, shadow, duration and z-index is a CSS variable in `shared/styles/tokens.css` (light and dark sets). No color literals in components (rule U1).
2. **Canvas data never changes for a theme.** Dark mode only changes how colors are drawn. Stored colors, JSON, SVG, PNG and thumbnails are identical in both themes (rule U2).
3. **The canvas is the hero.** Chrome is small, floating and quiet.
4. **Same pieces everywhere.** Screens are built from the primitives in `shared/ui/` (rule U5).
5. **Accessible by default.** Contrast checked by unit tests, keyboard reachable, visible focus, reduced motion respected.

**Brand and palette:** product name `APP_NAME` ("Flowpad") in `shared/brand.ts`. Data formats keep their old names (`excalclone-*` files, the JSON `type`, the `excalclone:guest-scene` key). The UI is neutral grays plus one teal accent; green, amber and red only for success, warning and danger. **No purple-family colors** (violet, indigo, lavender, magenta-leaning blue) in tokens, art or the logo; `tokens.test.ts` checks hues. To change the accent, edit only the `--accent*` tokens and `--focus-ring`. Styling is CSS Modules plus CSS variables (no Tailwind). UI font: Inter via `next/font`. UI icons: `lucide-react`; tool icons are custom `ToolIcon` SVGs.

**Token names** (values live only in `tokens.css`): backgrounds `--bg-app`, `--bg-surface` (cards, panels), `--bg-elevated` (menus, dialogs), `--bg-subtle` (hover, inputs), `--bg-canvas`; `--border`, `--border-input` (3:1); text `--text`, `--text-muted`, `--text-faint`; `--accent`, `--accent-hover`, `--accent-text`, `--accent-subtle`; `--danger`, `--success`, `--warning`; `--focus-ring`; plus spacing (4 px grid), radius, shadow, `--duration-*` and `--z-*` layers (canvas, overlay UI, header, menus, modal, toast, tooltip; never raw z-index numbers). Hit targets: at least 32 px on desktop, 44 px on touch layouts. Focus: a 2 px ring with 2 px offset on `:focus-visible`.

**Theme preference:** light, dark or system (default), stored in the cookie `theme`, never localStorage (rule U4); not saved to the account. The root layout reads the cookie on the server and an inline script resolves `system` before paint, so there is no flash. `ThemeProvider` (`shared/ui`) sets `data-theme` on `<html>`, follows the OS while on `system`, and keeps every `theme-color` meta in step. Toggles: the segmented `ThemeToggle` (landing, auth, settings) and the Theme `menuitemradio` row (user menu, editor main menu).

**Canvas dark mode:**

- `getCanvasTheme(theme)` (`shared/theme.ts`) returns the canvas colors: background, grid dot, selection and binding highlight, selection box fill, handle colors, cursor outline, own laser trail, arrow-label box, image placeholder (values in 8.2). `EXPORT_BACKGROUND` (always light) and `JPEG_MATTE` (data, never themed) live there too.
- `themeColor(color, theme)` (`features/editor/lib/theme-color.ts`) is pure: light returns the color unchanged; dark applies the math of `invert(93%) hue-rotate(180deg)` (so `#1e1e1e` becomes about `#e2e2e2`). `transparent` and unparseable input pass through; opacity is untouched; results are cached. Image pixels are never recolored.
- Renderers get the theme from `RenderThemeContext` (`features/editor/lib/render-theme.ts`, default light) and never read the DOM (rule U3). `Canvas` provides the user's theme; export, SVG and thumbnail code always provide `light`.

**Primitives** (`shared/ui/`): Button (variants, sizes, loading, `href` renders a Link), IconButton (`aria-label` required), Tooltip (500 ms, never on touch), Menu (`role=menu`, radio rows, flips and clamps; point mode for the context menu), Popover (non-modal), Modal (focus trap, Escape, scrolling body), TextField, Select (native), Switch, SegmentedControl, Kbd, Badge, Avatar, Spinner, Skeleton, SaveStatus, StatusMessage and ToastViewport, ErrorScreen, Logo, ThemeProvider, ThemeToggle. Pure helpers are in `shared/ui/lib/` with tests. The `/dev/ui` gallery shows them all.

**Editor chrome** floats over the canvas: it carries `data-ui-overlay`, sits outside the canvas container, and keeps canvas focus on a mouse press (`keepCanvasFocus`), so Space still pans. Explicit `--z-*` layers.

**Motion:** menus, popovers and tooltips fade and slide 8 px from their trigger side; dialogs fade and rise 12 px; toasts fade; buttons scale to 0.97 while pressed (120 ms). Opening only; nothing on the canvas animates. With `prefers-reduced-motion` all of it is off (`reduced-motion.test.ts`).

**Icons:** favicons `/icons/light.svg` and `/icons/dark.svg` by color scheme, a 180 px apple-touch-icon built at build time, `theme-color` per scheme. Their colors are copies of tokens in `shared/brand-icons.ts`, checked by `brand-icons.test.ts`.

**Accessibility:**

- `eslint-plugin-jsx-a11y` (flat `recommended`) runs in the shared Next.js ESLint config; any disable is line-level with a reason.
- Public pages have banner, `main`, navigation and footer landmarks and one `h1`. The editor screen is one `main` labelled "Drawing canvas". Tab order follows the screen: main menu, toolbar, header, then zoom, undo and help (the header renders after the toolbar in the DOM for this).
- `Modal` traps focus, closes on Escape and returns focus to its opener; menus and popovers return focus to their trigger after keyboard use; the AI panel returns focus to its button on a keyboard close.
- Contrast is unit-tested: token pairs in both themes (`tokens.test.ts`); canvas selection, handles, binding highlight and laser trail at least 3:1 on both canvas backgrounds, cursor label text at least 4.5:1 (`theme.test.ts`).
- **Open gap:** 4 of the 10 presence colors (red, grape, violet, gray) are under 3:1 on the dark canvas, and the dark cursor outline equals the background, so those cursors look faint in dark mode (PRD ED-22 stays open).

**Checking UI changes:** both themes; 1440 px and 390 px wide (nothing overflows sideways); tab through everything; a mouse press on overlay buttons does not steal canvas focus; reduced motion on; no console errors. `apps/web/scripts/ui-shots.ts` takes screenshots of every page in both themes and sizes (`--pages gallery` for `/dev/ui`).

## 8. Konva Rendering Approach

### 8.1 Principle

Element data is the single source of truth. Konva nodes are derived from it and never hold state of their own. This keeps sync, export, history and AI generation independent of Konva.

Konva needs the browser canvas, so the editor is loaded with `dynamic(() => import(...), { ssr: false })` from a small Client Component (`EditorLoader`), because `ssr: false` only works in Client Components. No `canvas` alias is needed: in Konva 10 `canvas` is an optional peer and the Node backends are separate entry points the browser build never imports. Next 16 builds with Turbopack and fails on a `webpack` config; if an alias is ever needed, use `turbopack.resolveAlias`. Versions are pinned: `konva` 10.8.0, `react-konva` 19.2.7 (19.3 needs React 19.3).

### 8.2 Layers

| Layer             | Contains                                                | Notes                                                                                                                                                                                                                   |
| ----------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scene layer       | Committed elements inside the viewport (culled, 8.8)    | `listening={false}` (selection uses geometry hit-testing). Each element re-renders only when its `id`, `version` or `versionNonce` (or move offset, preview, `hideText`, `faded`) changed                               |
| Interaction layer | The `draft` element, the Transformer, the selection box | Redrawn on pointer moves without touching the scene layer                                                                                                                                                               |
| Overlay layer     | Laser trails, remote cursors, guides                    | `listening={false}`; rendered by `Canvas` (layer name `overlay`). Remote cursors: an arrow in the user's color with a name label (`readableTextColor`), scaled by `1 / zoom`; only users in `collaborators` and in view |

The dot grid is a CSS background on the container (scaled with zoom), not Konva nodes.

**Per-theme canvas values** (`getCanvasTheme`; background and grid dot equal `--bg-canvas` and `--canvas-grid-dot`, checked by `theme.test.ts`):

| Value                        | Light                      | Dark                      |
| ---------------------------- | -------------------------- | ------------------------- |
| Canvas background            | `#ffffff`                  | `#121212`                 |
| Grid dot                     | `#d0d4dc`                  | `#34343a`                 |
| Selection, binding highlight | `#0f766e`                  | `#2dd4bf`                 |
| Selection box fill           | `rgba(15, 118, 110, 0.08)` | `rgba(45, 212, 191, 0.1)` |
| Handle and anchor fill       | `#ffffff`                  | `#121212`                 |
| Handle and anchor stroke     | `#0f766e`                  | `#2dd4bf`                 |
| Remote cursor outline        | `#ffffff`                  | `#121212`                 |
| Laser trail (own)            | `#e03131`                  | `#ff6b6b`                 |
| Arrow label box              | canvas background          | canvas background         |
| Image placeholder fill       | `#f1f3f5`                  | `#27272a`                 |
| Image placeholder stroke     | `#ced4da`                  | `#3f3f46`                 |

### 8.3 Viewport and coordinates

- The Stage is not draggable. Pan and zoom write `viewport` to the store; the Stage reads it.
- `screenToScene(p) = ((p.x - vp.x) / vp.scale, (p.y - vp.y) / vp.scale)`. All element data and WebSocket cursor positions use scene coordinates; convert only at the edge.
- Pointer positions for zoom and pan are **container-relative** (`clientX - rect.left`, `clientY - rect.top` with the container's `getBoundingClientRect()`), never page or window coordinates.
- Zoom keeps the point under the pointer fixed (`newX = pointer.x - sceneX * newScale`). Scale is clamped to 0.1 to 10. Ctrl/Cmd + wheel (and trackpad pinch) zooms by `exp(-deltaY * 0.002)` with `deltaY` capped at ±100; the wheel listener is non-passive so the page never zooms or scrolls.
- Pan: Space plus drag, middle mouse, or the hand tool (`H`; `V` returns to select). Wheel without Ctrl/Cmd pans (Shift + wheel pans sideways).
- Zoom controls (bottom-left): `−`, a percentage that resets to 100%, `+`. Buttons step 10% (`stepZoom`) around the container center and disable at the limits.
- The dot grid uses a 20-unit spacing that doubles when dots would be closer than 8 px on screen. The Stage follows the container size through a `ResizeObserver`.

### 8.4 Element to Konva mapping

Each element is a `Konva.Group` at the box center with `offsetX = width/2`, `offsetY = height/2` and `rotation = angle` (radians × 180/π), so rotation works around the center. Opacity (`/ 100`) is set on the Group so text fades with its shape.

| Element   | Konva nodes inside the group                                                                                                                                                    |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| rectangle | `Rect` (cornerRadius from `roundness`; Konva clamps it to half the shorter side) plus optional `Text`                                                                           |
| ellipse   | `Ellipse` (radii from width and height) plus optional `Text`                                                                                                                    |
| diamond   | closed `Line` through the 4 edge midpoints plus optional `Text`                                                                                                                 |
| line      | `Line` from `points`                                                                                                                                                            |
| arrow     | `Line` plus arrowhead `Line`s, optional label `Text` at the midpoint                                                                                                            |
| freedraw  | `Line` from `points` with `tension: 0.4`, round caps and joins                                                                                                                  |
| text      | `Text` with `wrap: 'none'`                                                                                                                                                      |
| image     | `Image` from the decoded bitmap in `imageCache` (8.10), stretched to the box (only `opacity` applies); a placeholder `Rect` while decoding; crossed out when it cannot be shown |

- Style maps directly: `stroke`, `fill` (`"transparent"` draws no fill, so only the outline is hit), `strokeWidth`, `dash` (dashed `[8, 6]`, dotted `[2, 6]`). Lines and arrows get `hitStrokeWidth: 12`.
- **Text** uses `strokeColor`, `fontSize` (default 20), `fontFamily` (a stack from `elements/fonts.ts`, default Sans) and line height 1.25 (`TEXT_LINE_HEIGHT`). Text inside a shape word-wraps at the width of `getContainerTextBox` (the rectangle minus 8 px padding, or the inscribed rectangle of an ellipse `w·√½` or diamond `w/2`), aligns by `textAlign` (default center) and is **centered vertically using its measured height** (`shapeTextLayout`). The Konva `Text` has no fixed height, so text taller than the shape overflows evenly and is **never clipped**. Text elements use `wrap: 'none'` and `textAlign` (default left).
- **Arrows** are a `Line` plus heads from `getArrowheadPoints` (not `Konva.Arrow`): `"arrow"` is an open chevron, `"triangle"` a closed head filled with the stroke color; size `max(20, 6·strokeWidth)`, ±30°. A missing head means no head.
- **Arrow labels** are centered on `getPolylineMidpoint`, measured with `arrowLabelLayout`, over a box (4 px padding) in the render theme's canvas background, so the label cuts the line. A label is only clickable where it overlaps the line.
- The scene layer draws elements sorted by `zIndex` (then `id`), skipping tombstones. Elements marked by the eraser are drawn at `ERASE_PREVIEW_OPACITY` (0.3) of their opacity (`faded`).
- Element colors are mapped only at draw time with `themeColor` from `RenderThemeContext` (7.4).

### 8.5 Tools and interaction

A small state machine in the store handles pointer events on the Stage. Pointer-downs that start on UI overlays (`data-ui-overlay`) never start a draft, selection or box; a pan (Space, middle mouse, hand tool) never draws; non-primary buttons are ignored by the tools.

1. **Draw tools** (rectangle, ellipse, diamond, line, arrow, freedraw): `pointerdown` creates `draft` at the scene point, `pointermove` updates it, `pointerup` commits it (`version: 1`).
   - Pointer capture keeps a drag working outside the canvas. The draft is created by `createElement` in `currentStyle` above everything (rectangles take `roundness`; arrows take both heads explicitly; lines no heads). Boxes are normalized (`boxFromDrag`); lines and arrows store two points (`linearFromPoints`).
   - Shift keeps rectangles, ellipses and diamonds square and snaps lines and arrows to 15° (`snapAngle`). Pressing or releasing Shift or Ctrl/Cmd updates the draft without moving the pointer.
   - **Arrows bind** (8.6): an arrow started within 10 screen px of a shape outline starts bound; while drawing, the end snaps onto a highlighted outline and binds (binding beats the Shift snap). Ctrl/Cmd disables binding. Lines never bind.
   - The draft renders only in the interaction layer (unmemoized) and is never sent before it is committed.
   - A result under **3 px on screen** is a click: the draft is discarded and the tool stays.
   - After a commit an unlocked tool returns to select and selects the new element; a locked tool stays. Freedraw and the eraser always stay active and leave the selection alone.
   - Escape, `pointercancel` and window blur cancel the draft. While drawing, only Escape works as a shortcut.
   - **Tool lock:** a toolbar click selects a tool and clears the lock; a double-click selects and locks it; `Q` toggles the lock; Escape returns to select and unlocks.
   - **Shortcuts** (all in `SHORTCUTS`, `features/editor/lib/shortcuts.ts`, matched by `event.key` case-insensitively): V select, H hand, R rectangle, D diamond, O ellipse, A arrow, L line, P freedraw, T text, E eraser, K laser, Q lock, Escape, Space (hold to pan), `?` help, plus Ctrl/Cmd combinations (undo, redo, copy, cut, paste, duplicate, save, open). Single-key shortcuts never fire with Ctrl, Cmd or Alt held. Nothing fires while typing in a field or while a modal is open (`isModalOpen`), and `preventDefault` runs only when a shortcut acts. Never `preventDefault` Ctrl/Cmd+C/X/V on keydown (the browser would not fire the clipboard events). Export has no shortcut (Ctrl/Cmd+Shift+E opens Firefox's Network Monitor).
   - **Shortcuts help** (`ShortcutsDialog`): built from `SHORTCUTS` by `shortcutGroups(canEdit)` (`features/editor/lib/shortcut-groups.ts`): groups Tools, Edit, View and File through the exhaustive `GROUP_OF_ACTION` record (a new action type without a group fails typecheck), filtered by `shortcutAllowed`, plus pointer gestures (`GESTURES`). Keys show as Mac symbols on a Mac (`platformKeys`). Opens from `?` (Shift is not a guard; Ctrl, Cmd, Alt, typing, a modal, key repeat or a gesture block it), the main menu and a bottom-right button.
   - **Context menu** (`CanvasContextMenu`, the `Menu` primitive in point mode): listens for `contextmenu` on the canvas container only. A right-click over a selected element opens the selection menu (Copy, Cut, Paste; Duplicate, Delete; Group, Ungroup; layer order), elsewhere the canvas menu (Paste, Export image). Viewers get Copy and Export image only. Items call the same store actions as the shortcuts. Copy, Cut and Paste use the shared `clipboard-actions.ts` (same limits) through the async Clipboard API (`clipboard-commands.ts`), falling back to the in-app copy; "Nothing to paste" when nothing is usable. It does nothing while the store is busy or the primary button is held (`contextMenuBlocked`). On close, focus goes to the canvas.
2. **Freedraw** (`editing/freedraw.ts`, `draw-tool.ts`): points are relative to the press point. A point closer than 1.5 screen px (`FREEDRAW_MIN_DISTANCE_PX / scale`) is skipped; a stroke stops at 5,000 raw points (`MAX_FREEDRAW_POINTS`). On pointerup the path is simplified with Ramer-Douglas-Peucker (1 screen px, `simplifyPoints`), normalized (`normalizeFreedraw`) and committed as one undo step. A click draws no dot. A single selected stroke uses the Transformer, which scales its points.
3. **Select tool:** click uses **geometry hit-testing** (`pointInElement` in `common`), not Konva hit detection; it is pure, testable, works for culled elements, and the eraser and `textEditHit` reuse it.
   - The top-most selectable element wins (`topmostHit`: a cheap `getElementBounds` check, then `pointInElement`). Tolerance: 6 screen px plus half the stroke width.
   - Rectangle, ellipse, diamond: the inside counts only when filled or holding text; otherwise only the outline. Lines, arrows, freedraw: distance to the path. Text and images: their box.
   - A rectangle with `roundness > 0` is tested against its **drawn** rounded outline (`geometry/rounded-rect.ts`, shared with binding), so the empty corner outside the curve never hits.
   - Without Shift, pressing an unselected element selects only it; pressing a selected one keeps the selection so all of it can be dragged; a click without drag on one member of a multi-selection selects only that one. Shift toggles.
   - **Groups:** a click selects the clicked element's whole outermost group (never locked or deleted members); Shift toggles the whole group; box selection grows to whole groups.
   - Pressing empty space clears the selection (unless Shift) and starts a selection box (`selectionBox`); elements whose rotated bounds intersect it are selected.
   - Locked and deleted elements are never selected. Escape clears the selection. The hover cursor is `move` over a selectable element (at most one hit test per frame).
   - Selected elements get a 1 px outline (padded 4 px, rotated); several get a dashed box around all of them.
   - Delete and Backspace commit tombstones for the selection and clear `selectedIds`, `activeIds` and the move state; ignored while typing and during a move.
4. **Move:** a press becomes a move after 3 px on screen, so a click never moves anything.
   - The store holds a local `move` state (never sent): ids, start positions, original copies (for undo), the total distance and the part already committed. Positions are committed every 50 ms (so collaborators see live movement) and at the end; a committed position is always **start + total distance** (no drift). The scene layer draws the not-yet-committed part as `moveOffset`.
   - `beginMove` adds the ids and the arrows bound to them to `activeIds`; `endMove` (pointerup, pointercancel, blur) commits the final position and clears them. An arrow moved without its bound shapes loses those bindings.
   - Escape reverts to the start positions; if anything was committed, the revert is committed as new versions. Escape works whatever modifiers are held.
   - **Alt-drag duplicate** (select tool only; PRD ED-7): Alt is read at pointerdown. Past the move threshold, `beginMove(ids, { duplicate: true })` copies the selection with `pasteElements` (locked elements never copied), commits and selects the copies, and moves them; creation and move share one history group, so the gesture is **one undo step**. Escape tombstones the copies inside the same group (so nothing is recorded) and reselects the originals. The cursor is `copy` while dragging copies or hovering with Alt.
   - **Alt and the browser menu:** on Windows and Linux a lone Alt press focuses the browser menu. `AltGuard` (`alt-guard.ts`) is armed by an Alt pointer-down on the canvas with the select tool and cancels the Alt keydown and the next keyup. Only it may `preventDefault` Alt key events, and only while armed; it never acts while a text field or overlay control has focus.
5. **Resize and rotate:** one `Konva.Transformer` on the selected nodes, in the interaction layer, only with the select tool and not during a move. Anchors keep their size at any zoom. Pointer events over anchors and handles belong to Konva; the tools ignore them (`isOverHandle`).
   - **Konva nodes never keep scale.** On `transformend`, `elementFromNodeTransform` converts: `width = w · scaleX`, `height = h · scaleY`, `x = node.x − width/2`, `y = node.y − height/2`, `angle = rotation · π/180` (normalized to [0, 2π)). Text scales `fontSize` (uniform, minimum 8); lines and arrows scale their points. Scale is reset to 1 and the result committed in the same tick (`flushSync`).
   - Shift keeps the ratio and snaps rotation to 15°. A single text or image element has corner anchors only and keeps its ratio; a multi-selection with text or images scales uniformly, as does any multi-selection with an element whose angle is not a multiple of 90° (the data has no skew). `flipEnabled` is off. A box never shrinks below 4 px on screen.
   - **Lines and arrows alone** use two endpoint handles instead (`moveLinearPoint`: rotation folded into the points, angle 0). Previewed while dragging, committed on release. Shift snaps the dragged end to 15°. For arrows the dragged end binds like when drawing; released elsewhere, that end's binding is cleared.
   - During a transform or endpoint drag the ids (and bound arrows) are in `activeIds`. Escape cancels without committing (nodes restored from data). Collaborators see a resize when it ends.
6. **Eraser** (`eraser.ts`, `use-eraser-tool.ts`): hits use `pointInElement` with the select tolerance; each pointer segment is sampled at most half the tolerance apart (`eraserSamples`), so a fast drag cannot skip a thin element. Transparent shapes are erased by their outline only. Locked elements are skipped; one group member marks the whole group. Marked ids are drawn faded and nothing is sent until `pointerup`, when all of them become tombstones in **one** commit and one undo step (bound arrows lose that binding in the same commit). Escape, `pointercancel` and blur erase nothing. The eraser stays active after use.
7. **Locked elements** cannot be selected (hit-testing skips them). `groupProps` still sets `listening = !locked`.
8. **Laser pointer** (PRD COL-11; `laser-trail.ts`, `laser-loop.ts`, `use-laser-tool.ts`, `LaserTrails.tsx`): `K` or the toolbar. Dragging draws a trail; each point lives `LASER_DECAY_MS` (1,000 ms) and the width shrinks from `LASER_WIDTH_PX` (5 screen px) at the pointer to nothing at the oldest point.
   - **Never an element:** no `commit`, history, adapter, `activeIds`, export or thumbnail; `busy()` ignores it. Trails live in one `createLaserTrails` object created by `Canvas` (outside the store, since they change every frame). Points are scene coordinates; widths are screen px. At most `LASER_MAX_POINTS` (1,000) per stroke. Times use `laserClock`.
   - **Drawing:** one custom Konva `Shape` in the overlay layer. `createLaserLoop` redraws only the overlay layer, once per frame, only while something is visible, and stops for good on unmount. No React state or store update per frame.
   - **Gestures:** a primary-button press (not on an overlay) starts a stroke; release, `pointercancel`, blur and any tool change end it. The tool stays active. Viewers have it (`VIEWER_TOOLS`).
   - **Reduced motion:** a stroke keeps full width while drawn and disappears at once `LASER_DECAY_MS` after it ends.
   - **Shared:** the tool sets the store's `laserActive`; cursor messages carry it (6.3, 7.2). `LaserTrails` follows `remoteCursors` with `followRemoteCursors`: a cursor with `laser` adds a point, the first one without it ends the stroke, a cursor that goes away ends it. Others' trails use their presence color and are smoothed with a Catmull-Rom curve (`smoothLaserPoints`); the own trail is not smoothed. Points that arrive in the same frame are lost (the `CursorBatcher` keeps one per user per frame).

### 8.6 Arrow binding

PRD ED-13. Pure functions in `packages/common/src/geometry/binding.ts`; the store wires them into `commit`.

- **Bindable shapes:** live, unlocked rectangles, ellipses and diamonds (`isBindable`). Only arrows bind (never lines). An arrow bound to a shape that is locked later stays bound and keeps following it.
- **Outline geometry** (`nearestOutlinePoint`): computed in the shape's unrotated frame. Rectangle: nearest point on the edges (with `roundness`, on the rounded corners). Ellipse: iterative nearest point. Diamond: nearest point on its 4 sides.
- **Anchor:** `bindingFromPoint` stores `{ elementId, anchor }`, the nearest outline point divided by the box size (0..1). `getAnchorPoint` turns it back into a scene point, rotation included, so an anchor stays on the outline when the shape moves, resizes or rotates. **Known limit:** corner radii do not scale with the box, so after a resize an anchor near a rounded corner can end up a few px off the outline (up to 14 px for a pill under a non-uniform resize; `binding.test.ts`). Fix (anchors relative to the outline) is open.
- **Finding a target** (`findBindingTarget`): shapes whose outline is within `BINDING_DISTANCE_PX` (10 screen px) of the pointer; the nearest outline wins, ties go to the top-most. Releasing deep inside a shape does not bind. `endpointBinding` refuses to bind both ends to the same point of one shape.
- **Drawing and endpoint edits:** the dragged end snaps onto the target outline while the shape is highlighted (`BindingHighlight`), so the preview equals the result. Ctrl/Cmd disables binding; **never use Alt for it**. Release near an outline binds; release elsewhere clears that end's binding.
- **Following** (`recomputeBoundArrows(allElements, changedIds)`): every live arrow bound to a changed element moves its bound ends to `getAnchorPoint` and rebuilds its box (`withScenePoints`); middle points stay. A binding to a deleted shape is cleared (the arrow stays where it is); a binding to a shape not yet in the scene is left alone. Only arrows that actually change are returned.
- **In `commit` only:** `commit` adds the recomputed arrows to the **same** commit (one store update, one send, versions bumped once, same undo entry). This covers moves, transforms, deletes, undo, redo, paste and duplicates. **Never move bound arrows anywhere else.** Remote updates arrive with their arrows already moved by the sender and are never recomputed (rule 18). Known limit (`TODO(hardening)` in the store): when two people move a shape and its bound arrow at the same moment, the arrow can stay off its anchor until the next move.
- **Moving arrows:** an arrow moved or transformed without its bound shapes loses those bindings (`unbindMovedArrows`); moved with them it keeps them.
- **Live preview** (`binding-preview.ts`): during a drag the scene layer runs the same recompute on the shapes shifted by `moveOffset` and draws those arrows from preview data. During a Transformer resize or rotate the nodes are converted with `elementFromNodeTransform` at most once per frame (only when some arrow is bound).

### 8.7 Text editing

Konva has no text input, so a plain `<textarea>` (`TextEditor.tsx`) is placed over the hidden text node inside the canvas container (so wheel and middle-button pan still reach the canvas). It carries `data-ui-overlay` and `data-text-editor`.

- **Opening** (`use-text-tool.ts`): only through the store's `editText(id)` / `createText(point)`. The text tool click and a select-tool double-click hit-test with `textEditHit` (the normal hit, except the inside of a transparent shape counts). A text element, shape or arrow under the pointer is edited; empty canvas creates a new text element (`newTextElement`). Locked and deleted elements are never edited. Ignored during any other gesture.
- **State** (store `textEdit: { id, isNew, element, text }`, local only): the id is in `activeIds` and selected; `busy()` includes it. A **new** text element lives only in `textEdit` until saved, so collaborators never see empty text. Style changes while typing show at once.
- **Overlay** (`textOverlayLayout`, pure): the textarea matches the element's text box through the viewport transform, with the same font stack, line height, color (`themeColor`), opacity, alignment and rotation as Konva, and no padding, border or scrollbars. It re-measures on every input and follows pan and zoom. While editing, Konva hides the text (`hideText`) and the Transformer and handles.
- **Keys:** Enter inserts a newline. Escape, Ctrl/Cmd+Enter and blur save. Enter and Escape are ignored during IME composition. Canvas shortcuts, clipboard handling and the Alt guard ignore the textarea; its own undo stays native.
- **Saving** (`endTextEdit` only, then `applyTextEdit`): text is capped at 5,000 characters. Blank text deletes a text element and removes the `text` of a shape or arrow; **new** blank text is discarded (no commit). A text element is resized to fit (`fitTextElement`), keeping the point on its top edge at the `textAlign` position fixed, also when rotated. Shapes keep their size; arrows keep their points. One `commit(…, { history: true })`, one undo step; unchanged text commits nothing. A second save does nothing. An element deleted while edited is not brought back.
- **Other saves:** a pointer-down on the canvas outside the textarea saves and does nothing else. `pagehide` and tab hide save an open edit, with listeners on `window` in the **capture phase** so they run before the LocalAdapter flushes. Unmounting the editor saves before `adapter.dispose()`.
- **Measurement** (`text-measure.ts`, the only place that measures text): two reusable `Konva.Text` probes with line height 1.25 and padding 0, so sizes match what Konva draws. Pure code takes a `MeasureText` parameter; unit tests pass `fakeMeasure` (`common`, re-exported by `shared/test/fake-measure.ts`) because Konva cannot measure in Node.
- **Fonts:** one set of font stacks (`FONT_STACKS`, `TEXT_LINE_HEIGHT` in `elements/fonts.ts`, re-exported by the web `fonts.ts`) is used by Konva rendering, measurement, the textarea, PNG and SVG export. If web fonts are added to the canvas, re-measure after `document.fonts.ready`. **Known issue, TODO(fonts):** the Sans stack starts with `Inter`, the same family name as the UI web font from `next/font`, so canvas text can measure and render with the web font (SVG parity risk). Fix in its own task.
- **Known limits:** textarea wrapping and Konva word wrap can differ by a word in rare cases; no per-character styling.

### 8.8 Performance (target 60 fps with 1,000 elements)

- **Culling** (`culling.ts`, `use-visible-ids.ts`): the scene layer renders only elements whose **drawn** bounds (`renderBounds` in `geometry/render-bounds.ts`, shared with export: stroke, arrowheads, overflowing text, arrow labels) meet the visible box plus 10% of the screen per side. Recomputed at most once per frame on pan and zoom. Selected, moving, transformed and edited elements and their bound arrows are always rendered. The id list keeps its identity while unchanged.
- **Culled nodes are destroyed and recreated**, so expensive per-element state (decoded images, measurements) lives in module caches keyed by element or `src` (e.g. `imageCache`), never in component state. Export renders everything.
- **Per-element subscriptions** (`scene-selectors.ts`): selectors return primitives or stable references, so a commit of one element re-renders only that node. Element nodes are `React.memo` with `elementNodePropsEqual` on `id`, `version` **and** `versionNonce` (two clients can produce the same version with different nonces).
- `perfectDrawEnabled={false}` on every shape; `listening={false}` on the scene and overlay layers. Redraws go through `batchDraw`. Never `findOne` per id for many nodes (the Transformer finds its nodes in one pass).
- **Pointer input is coalesced** to one store update per frame for moves and pans (`frame-coalescer.ts`); remote and batch updates are applied once per frame (`FrameBatcher`, 7.2).
- **Measuring:** DevTools (development only, `/draw?devtools`) inserts 1,000 elements, dense or spread (`stress-scene.ts`). `apps/web/scripts/measure-commit.ts` times `commit()` (target under about 5 ms). Measure fps on the production build (`next build` + `next start`).
- **Known limits** (fixes deferred until needed): all 1,000 elements visible at once runs at about 22 fps with 4× CPU throttling (fix: cache the scene as a bitmap while panning); undo after moving 300 elements takes about 0.3 s, mostly the Transformer re-measuring nodes.

### 8.9 History and remote edits

- **Local history:** each user action stores `{before, after}` (max 100 entries). Undo re-applies `before` as **new versions** (`version + 1`, new nonce), so undo syncs like any edit and never rewinds other people's work. Redo does the same with `after`.
  - Pure module `editing/history.ts`: `pushEntry` (clears redo, keeps 100), `undo`, `redo`. An element missing from `before` was created by the action, so undo tombstones it; redo mirrors this.
  - Entries are recorded only by `commit(changed, { history: true })`, built from the **final** set of committed elements (including bound arrows commit adds itself), with the stored copies as `before`.
  - **History groups** (`beginHistoryGroup` / `endHistoryGroup`): continuous actions (a move with its throttled commits, an opacity slider drag, Alt-drag duplicate) merge into ONE entry. On closing, elements whose content did not change are dropped, and an entry that changed nothing is not recorded, so an Escape-reverted move leaves no undo step.
  - After undo or redo the selection is the entry's visible elements. Undo and redo are ignored during a gesture, while a group is open and while typing in a field.
  - Shortcuts: Ctrl/Cmd+Z undo; Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y redo.
  - History is **in memory only**: cleared on refresh, not shared.
- **Undo never overwrites someone else's change.** Undo and redo take `lastLocal` (id → version, nonce and isDeleted of the copy this user's last local commit produced; updated by every `commit`, including undo, redo and import, never by remote applies) and **skip every element whose current version or nonce differs**, except when both copies are tombstones. The rest of the entry applies; an entry with nothing left is dropped. Either way the user sees "Some changes could not be undone because someone else changed them" ("redone" for redo). An element deleted by someone else is never brought back.
- **Remote updates during a gesture** (`classifyRemote`, `keepHeld`, `bumpBase` in `sync/conflict.ts`): for elements in `activeIds` (dragged, transformed, endpoint-edited, typed in, or arrows following a moving shape) the store holds back the latest remote copy (the merge winner), and every local commit of that id bumps above it, so the release wins deterministically instead of by the nonce tie-break. When the gesture lets go of an id it did not commit (cancel, a release without movement, an arrow that only followed), the held copy goes through the normal merge; a cancelled move whose throttled commits already beat it commits the held content as a new version. Held copies are cleared after release, on `replaceElements`, on a downgrade to viewer and on `dispose`.
- **A remote deletion wins over a local gesture.** A winning tombstone for an element in `activeIds` applies at once; the gesture lets go of it (it is never resurrected by the release), its undo step leaves it out, and a gesture with nothing left ends. A text edit is discarded. One notice per gesture (`ConflictNotice`). A plain concurrent edit that never saw the tombstone can still beat it (3.2); the convergence test counts these, they are not failures.
- **Batch actions:** AI insert, paste, duplicate, every layer-order change, group, ungroup and import are one history entry each. A cut is one entry (the delete).

### 8.10 Images (PRD ED-3)

- **Insert sources:** the toolbar "Insert image" button and main menu "Insert image..." (one shared picker, `use-image-picker.ts`, several files allowed, hidden for viewers, no shortcut), drag and drop onto the canvas (centered on the drop point; files dropped elsewhere on the page are refused so the browser never opens them), and paste of image files when the clipboard text is not ours. All go through `insertImageFiles` (`features/editor/lib/images/insert-image-files.ts`).
- **Flow:** `canInsertImages()` first (refused for a viewer, during a gesture, before the first load, or at the cap), so refused files are never decoded. Only as many files as there are free slots are read, one at a time. Then the store's `insertImages(images, center)` checks **everything again** (read-only, busy, loaded, image cap, scene cap, `checkImageDataUri`, positive size), because reading was asynchronous. All images of one insert are ONE `commit(…, { history: true })`, at version 1, stacked on top and selected. Messages (`insert-images.ts`) say how many were skipped and why.
- **Caps** (`elements/image.ts`): live images only. 20 per signed-in canvas (`MAX_IMAGES_PER_CANVAS`), 5 on a guest canvas (`MAX_IMAGES_PER_GUEST_CANVAS`; localStorage holds about 5 MB). The Editor passes the cap to the store as `maxImages`. Paste, duplicate, Alt-drag and JSON import are refused **as a whole** when they would go over it (`exceedsImageCap`). The caps are client-side only; the server relies on its byte and element caps (6.5).
- **Placement** (`placeImage`, `placeImages`): centered on the point, scaled down (never up) so the longer side is at most `min(800, 60% of the shorter view side)` scene units; several images cascade by 20 screen px. Images get `strokeWidth: 0`.
- **Loading** (`load-image.ts`): files over 25 MB are refused before decoding; the type comes from the file signature (PNG, JPEG, WebP, GIF only). Decoded with `createImageBitmap(file, { imageOrientation: "from-image" })`; over 50 megapixels is refused. PNG and WebP that already fit `IMAGE_SRC_TARGET_LENGTH` (300,000 characters) and 2048 px are kept as they are. Everything else is drawn at most 2048 px on the longer side and re-encoded until it fits (PNG for PNG and GIF sources, then WebP, then JPEG on white). Animated GIFs keep the first frame only.
- **Rendering** (`ImageShape.tsx`): reads `imageCache` (`image-cache.ts`, a module cache keyed by `src`) through `useSyncExternalStore`, so only the image node re-renders when its decode finishes. The cache decodes only a `src` that passes `checkImageDataUri` (a remote element can never make the client fetch a URL), decodes each `src` once, and keeps at most 40 idle bitmaps. Hit-testing treats an image like a filled rectangle. The Transformer keeps its ratio.
- **Known limits:** a decoded 2048 px bitmap takes about 16 MB, so 20 large images can use a few hundred MB. A damaged image (valid header, broken body) is a crossed-out placeholder, left out of PNG export but still written to SVG (the serializer cannot decode).

## 9. Export and Import

All export and import runs in the browser; there are no export endpoints, and everything works for guests. Exports and thumbnails always use the light theme.

**PNG** (`features/export/lib/png.ts`, PRD EXP-1). `exportPng(scene, { scale: 1 | 2 | 3, background, padding, selectionOnly })` waits for `document.fonts.ready` and for every image to decode (`imageCache.ensureDecoded`; images that fail are left out), then mounts `ExportStage` in a React root on a detached container: one non-listening layer, an optional background rect, and every chosen element through the editor's own renderers, in zIndex order, without tombstones or culling. It calls `stage.toBlob({ pixelRatio: scale })` and always unmounts (also after an error or a 10 s timeout). Cursors, the Transformer and selection UI never appear.

- **What is exported** (`elementsToExport`): all live elements, or with "Selected elements only" the selection grown to whole groups, locked members included.
- **Size:** bounds are `getExportBounds(elements, padding, measure)` (the union of `renderBounds` plus padding). The output size is `exportPixelSize(bounds, scale)`, the one size function (SVG reuses it); it does not depend on the screen's devicePixelRatio.
- **Canvas limits** (`features/export/lib/limits.ts`): at most 16,384 px per side and 50 million pixels. `fitExportScale` lowers the scale (3 → 2 → 1) and the dialog says so; if 1× is too big it is a clear error. Mobile Safari's limit is lower; a failed `toBlob` is reported as a friendly error.
- **Theme:** `ExportStage` renders with the theme `"light"` (stored colors, never mapped) and `EXPORT_BACKGROUND`. In a transparent export, arrow-label boxes stay white.
- File names: `excalclone-<date>.png`, `.svg` or `.json`.

**JSON** (`io/scene-file.ts`). `serializeScene` builds `{ type: 'excalclone', version: 1, source: 'excalclone', exportedAt, elements, appState: { viewBackgroundColor: '#ffffff' } }` from the live elements in zIndex order. Save is Ctrl/Cmd+S or the main menu (also during a gesture; an open text edit is saved first).

- `parseScene(text)` returns `{ elements, dropped, error? }`. The whole file is rejected (short user-facing `error`, nothing changes) when it is over 10 MB (also checked on `File.size` before reading), not JSON, has another type marker, an unknown version, more than 20,000 raw entries or more than 5,000 live elements. Each element is validated on its own; invalid elements (including out-of-range numbers and bad image `src`) are dropped and counted. Tombstones are skipped.
- **Open** (Ctrl/Cmd+O, ignored during gestures) reads and parses once, then asks "Replace canvas" or "Add to canvas", with a note when elements were dropped. Both give the imported elements new ids through `pasteElements` and are ONE commit with ONE undo step (store `importScene`). Replace tombstones every live element in the same commit, keeps the file's coordinates and pans to the content when none is visible. Add centers the content on the view, selects it, and is refused past 5,000 live elements.
- **Known limit:** 20 images at the 500,000-character maximum make a 10.0 MB file, so such a canvas plus more than about 475 KB of other elements saves a file that Open refuses. At the 300,000-character insert target it is 6.0 MB.

**SVG** (own serializer, PRD EXP-4). The pure function `elementsToSvg(elements, { padding, background, scale, labelBackground? }, { measureText, wrapText, fontMetrics })` in `io/svg/elements-to-svg.ts` has no DOM: the web app passes the Konva-based measurement (`features/export/lib/svg.ts`); tests pass `fakeMeasure`, `fakeWrapText` and `fakeFontMetrics`. It skips tombstones, images with a bad `src` and elements with non-finite numbers, sorts by zIndex then id, and takes the `viewBox` from `getExportBounds` and the size from `exportPixelSize`. Each element is a `<g transform="translate(x y) rotate(deg w/2 h/2)">` built from the same helpers as the Konva renderers (`getDiamondPoints`, `getArrowheadPoints`, `shapeTextLayout`, `arrowLabelLayout`, `getContainerTextBox`, `getPolylineMidpoint`).

| Element     | SVG output                                                                                                                                                         |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| rectangle   | `<rect>` with `rx` = `roundness` clamped to half the shorter side                                                                                                  |
| ellipse     | `<ellipse>`                                                                                                                                                        |
| diamond     | `<polygon>` from `getDiamondPoints`, round joins                                                                                                                   |
| line        | `<polyline>`, round caps and joins                                                                                                                                 |
| freedraw    | `<path>` from `io/svg/tension-path.ts`, which reproduces Konva 10.8's line tension math (tension 0.4)                                                              |
| arrow       | line `<path>` plus explicit heads (`"triangle"` a filled `<polygon>`, `"arrow"` an open `<polyline>`; no `<marker>`), then the label                               |
| arrow label | a `labelBackground` `<rect>` (`EXPORT_BACKGROUND`) and the text centered at `getPolylineMidpoint`                                                                  |
| text        | `<text xml:space="preserve">` with one `<tspan>` per line, each with explicit `x` and `y`, line height 1.25, `text-anchor` from `textAlign`                        |
| shape text  | lines from `wrapText` at the `shapeTextLayout` width, centered on the shape; **never clipped**                                                                     |
| image       | `<image href width height preserveAspectRatio="none">` with `opacity` on the `<image>`; only a `src` passing `checkImageDataUri`, else skipped (and not in bounds) |

- **Text baseline:** Konva draws each line on its alphabetic baseline at the line center plus `(ascent - descent) / 2`, so the SVG places each `tspan` the same way using `fontMetrics`. Never use `dominant-baseline` (browsers use different baselines for it).
- **Style:** `stroke-dasharray` `8 6` (dashed) and `2 6` (dotted); a transparent fill is `fill="none"`. Opacity is `fill-opacity` and `stroke-opacity` on the group (matching Konva), not group `opacity`.
- **Untrusted input:** every text node and attribute goes through `escapeXml` (which also strips characters invalid in XML 1.0). `sanitizeColor` allows only hex, `rgb[a]()`/`hsl[a]()` with plain numbers, `transparent` and a short list of names. `sanitizeFontFamily` keeps letters, digits, spaces, commas, hyphens and underscores.
- **Fonts** are the canvas stacks, not embedded. Other viewers may substitute fonts.
- **Parity check** (`apps/web/scripts/svg-parity.ts`, development only, needs `pnpm dev` and Chrome; run with `npx tsx`): exports a fixture with every element type as PNG and SVG through the app, rasterizes the SVG and reports differing pixels with a diff image. Run it after any renderer or serializer change. Last result: 0.009% of pixels differ. `scripts/measure-svg.ts` times the serializer (about 15 ms for 1,000 elements).

**Export dialog** (`ExportDialog.tsx`, `ExportPreview.tsx`, `features/export/lib/export-options.ts`, PRD EXP-6). Opened only from the main menu (no shortcut). Controls: format PNG or SVG, scale 1×/2×/3× (PNG only), background on or off, padding 0/8/16/32, "Selected elements only". A polite size line shows the output size (the same numbers the export uses) and, for SVG, the file size. The live preview is the 1× SVG in an `<img>` from a blob URL (never inserted as HTML), debounced 150 ms, stale results dropped, blob URLs always revoked; above `PREVIEW_MAX_ELEMENTS` (3,000) it is skipped. Options are remembered in memory for the session (never localStorage); "Selected elements only" resets on open. The dialog is a `Modal`: focus trapped, Escape returns focus to the menu button, and canvas shortcuts and clipboard events are ignored while any modal is open.

**Copy as PNG** (`features/export/lib/copy-png.ts`, PRD EXP-5): "Copy PNG" in the dialog and "Copy as PNG" in the main menu use the same `exportPng`, capped at 2× (`COPY_MAX_SCALE`). It uses the Async Clipboard API, and the order inside the click is fixed for Safari, with nothing awaited before `write()`: (1) save an open text edit, (2) start `exportPng`, (3) call `navigator.clipboard.write([new ClipboardItem({ "image/png": promise })])`. A `TypeError` (no promise support) is retried once with the finished blob. Errors are friendly and suggest Export PNG.

**Canvas focus:** a press on the canvas takes focus back from overlay controls (`use-canvas-focus.ts`), because the native clipboard events are ignored while an overlay control has focus.

## 10. Security and Limits

| Area               | Rule                                                                                                                                                                                                                                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CORS               | HTTP server allows only `WEB_ORIGIN`, with credentials                                                                                                                                                                                                                                      |
| CSRF               | `SameSite=Lax` cookie, JSON content type required, `Origin` checked on all non-GET requests                                                                                                                                                                                                 |
| Cross-site hosting | TODO(hosting): on different sites the cookie needs `SameSite=None; Secure`; on different hosts the web proxy cannot see the cookie (7.1). Preferred: serve the API under the web origin                                                                                                     |
| Authorization      | Every canvas route uses `requireRole`. Every WS message re-checks the connection's role; connections are re-checked against the database every 5 minutes (6.8)                                                                                                                              |
| Input              | zod validation everywhere. HTTP body 1 MB, WS payload 512 KB, 200 elements per message, 5,000 live / 10,000 stored / about 20 MB per canvas, per-element limits (3.1)                                                                                                                       |
| Rate limits        | Per IP: signup and signin (10/min), share joins (30/min), all `/auth` (300/min). Per user: `ws-ticket` (60/min), `me` and `signout` (120/min), thumbnails (10/min), share link create (20/min), AI generate (10/min), 15 AI prompts per day. WS limits (6.7). Every 429 sends `Retry-After` |
| Logging            | pino. Never log passwords, tokens, cookies, tickets, share tokens or prompt text (5.1, 6.1)                                                                                                                                                                                                 |
| Secrets            | Only in environment variables, never in the repo                                                                                                                                                                                                                                            |
| Secrets in URLs    | Share tokens and WS tickets are never logged and never sent in a Referer header (7.1)                                                                                                                                                                                                       |

- **Origin check:** on every request except GET, HEAD and OPTIONS, a present `Origin` must equal `WEB_ORIGIN` (`Origin: null` included), otherwise `403 FORBIDDEN`. A missing `Origin` is allowed for non-browser tools (browsers send it on cross-origin non-GET requests, and the Lax cookie is not sent on cross-site POSTs anyway).
- **Internal listener** (6.8): its port must never be reachable from outside the host (loopback by default; firewall it otherwise). The shared secret is the second layer.
- **Tokens never in localStorage.** Guest canvas data is the only allowed localStorage use.

## 11. Environment Variables

| Variable                                    | Used by  | Purpose                                              |
| ------------------------------------------- | -------- | ---------------------------------------------------- |
| `HTTP_PORT`                                 | http     | HTTP server port (default `4000`)                    |
| `WS_PORT`                                   | ws       | Public WebSocket port (default `8080`)               |
| `DATABASE_URL`                              | http, ws | PostgreSQL connection                                |
| `JWT_SECRET`                                | http, ws | Signs and verifies session and ticket JWTs           |
| `WEB_ORIGIN`                                | http, ws | Allowed origin and share link base                   |
| `INTERNAL_SECRET`                           | http, ws | Protects the internal endpoints                      |
| `WS_INTERNAL_URL`                           | http     | Where the HTTP server calls the WS internal listener |
| `WS_INTERNAL_PORT`                          | ws       | Internal listener port                               |
| `WS_INTERNAL_HOST`                          | ws       | Internal listener bind address (default `127.0.0.1`) |
| `GEMINI_API_KEY`                            | http     | Gemini key (optional: without it AI answers 503)     |
| `GEMINI_MODEL`                              | http     | Default `gemini-3.5-flash`                           |
| `AI_DAILY_LIMIT`                            | http     | `15`                                                 |
| `TRUST_PROXY`                               | http     | Reverse proxy hops in front (optional; unset is off) |
| `TEST_DATABASE_URL`                         | tests    | Integration test database (optional, see below)      |
| `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL` | web      | Server addresses                                     |

- **One `.env` at the repo root**, documented by `.env.example`. Servers load it with Node's `--env-file-if-exists`, the web app with `@next/env` in `next.config.js`, the Prisma CLI with dotenv in `prisma7.config.ts`. In production, variables come from the host.
- **Validation at start:** each server's `src/config.ts` is the only file that reads `process.env`. It validates its variables with `parseEnv` and `envFields` from `common`, prints every problem (never the values) and exits with code 1. All variables are required except the two public ports, `WS_INTERNAL_HOST`, `GEMINI_MODEL`, `GEMINI_API_KEY` and `TRUST_PROXY`. Rules: ports 1 to 65535; `DATABASE_URL` a `postgres(ql)://` URL; secrets at least 32 characters; `WEB_ORIGIN` and `WS_INTERNAL_URL` http(s) URLs; `AI_DAILY_LIMIT` and `TRUST_PROXY` positive integers. `NODE_ENV` (`development`, `test`, `production`) is set by tooling.
- **Web uses only `NEXT_PUBLIC_*`**, read in `apps/web/shared/config.ts` as `process.env.NEXT_PUBLIC_X` (so Next.js inlines them). `apps/web/shared/env-mode.ts` reads only `NODE_ENV` (as `IS_DEV`). ESLint blocks any other use.
- `packages/db` never reads `process.env`; servers call `getPrisma(config.DATABASE_URL)`.
- `TEST_DATABASE_URL` is read only by `apps/http-server/tests/fixtures/integration/test-env.ts`. It defaults to the docker-compose `postgres-test` service (port 5435). The setup refuses any database whose name does not end in `_test` or that is on the dev port 5434, because it empties every table.
- **Adding a variable:** the config schema, `.env.example`, this table, and `turbo.json` `dev.passThroughEnv`.

## 12. Testing

| Kind                     | Where                                                                                                  | Run                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------ | ----------------------- |
| Unit tests (Vitest)      | Next to the code in `apps/web` and `packages/`; in `tests/unit/` (mirroring `src/`) in the two servers | `pnpm test`             |
| HTTP integration tests   | `apps/http-server/tests/integration/*.int.test.ts`, against the `postgres-test` database               | `pnpm test:integration` |
| Sync convergence harness | `apps/ws-server/convergence/` (its `*.test.ts` files run in `pnpm test`)                               | `pnpm test:convergence` |
| Manual                   | Canvas and real-time behavior in two browser windows before each release                               | by hand                 |

Unit tests cover what is easy to break and cheap to test: schemas, the merge rule (order independence), conflict handling, AI conversion and layout, the SVG serializer per element type, geometry (rotated cases), permissions and role checks, the daily limit (reserve, refund, UTC reset), history (new versions, never overwriting others), contrast and color rules, and route rules. Pure logic is written test-first; break the code on purpose to prove a test catches it.

**Convergence test** (`pnpm test:convergence`; flags `--seed N`, `--seeds`, `--clients`, `--no-chaos`). Each seed starts a real ws-server with an in-memory store and N clients (default 4) running the **real** editor store and WsAdapter over real sockets, each behind a chaos proxy (delays, dropped connections, paused clients, server restarts). A seeded schedule drives create, move, resize, restyle, reorder, delete, undo, redo, paste, text edits and bound arrows, with gestures that overlap other clients' edits and deletes. Chaos also covers role changes (notified or lost), removals, failing saves, graceful and abrupt restarts and deleted canvases. After everything settles it checks: identical scenes; the persisted scene equals them; no deleted element came back (allowed exceptions are counted); versions never go down; documented errors only; no lost writes; "saved" never early; viewer edits never persisted; a removed user closes within 4 s; rule 18 holds; message and flush budgets. A failing seed writes a trace and is re-run five times. Two bugs it found (F1: a release did not bump above a held-back remote version; F2: a remote deletion was lost to a local gesture) are fixed and kept as unit tests in `editor-store.conflicts.test.ts`.

**Reconnect scenarios** (`convergence/scenarios.ts`; `pnpm test:convergence --scenario <name>`, `fast` or `all`, about 4 minutes): `long-offline`, `restart`, `revoked-offline`, `deleted-offline`, `storm` (50 clients, network blip, SIGKILL and restart), `rejected` (CANVAS_FULL, RATE_LIMITED, FORBIDDEN), `join-leave` and `join-leave-long` (no leaked rooms, timers, sockets or listeners), `sleep-wake`. Each runs the same checks plus its own, with pass thresholds fixed in the file. Exemptions are narrow and unit-tested in `convergence/invariants.test.ts`.

**CI** (`.github/workflows/ci.yml`): typecheck, lint, test and `pnpm docs:check`; the integration tests against Postgres; and the convergence job (`--seeds 10`, then `--scenario fast`), which uploads traces on failure. Run all 200 seeds and `--scenario all` locally after sync changes.

## 13. Open Items

- **Gemini model:** the default is `gemini-3.5-flash`. `gemini-3.8-flash` hung (60 s+) on the free tier in testing; retest and pick the final model with the prompt test set (task 5.7).
- **Text width on the server:** AI layout estimates text size (0.6 × font size per character). If boxes look wrong, move layout to the client where Konva measures real text.
- **Whole-array saves:** fine for v1; plan a per-element table if canvases grow large.
- **Single WS instance:** scaling out needs Redis pub/sub.
- **Hosting:** `deploy/` holds a one-server Docker Compose setup (`deploy/README.md`): Caddy serves the web app, `/api/v1` and `/ws` from one origin, which settles the cookie and proxy-check questions of 7.1 and 10 for that setup. Still open: the public URL for `og:image` (`TODO(hosting)`) and automated database backups.
- **Hardening:** search the code for `TODO(hardening)`: session renewal, unsent edits on a 401, reconnect jitter, AI request cancellation, expired link pruning, canvas create rate limit, concurrent arrow moves.
