# Technical Design (LLD): Excalidraw Clone

**Version:** 0.1 (Draft) · **Date:** October 13, 2026 · **Based on:** PRD v0.2

## 1. Purpose and Scope

This document turns the PRD into an implementable design for three apps in one monorepo: a Next.js frontend, an HTTP server and a WebSocket server. It covers shared data contracts, the Prisma schema, HTTP endpoints, WebSocket messages, the Konva rendering approach, export, security and testing.

**Decisions inherited from the PRD**

- Real-time sync is element-level last-write-wins using `version` and `versionNonce`.
- PostgreSQL with Prisma 7 (driver adapter `@prisma/adapter-pg`). All deletes are hard deletes (no trash). AI prompts are never stored.
- AI text-to-diagram uses the Gemini API (`gemini-3.5-flash`), for signed-in users only, 15 prompts per day.
- Guests get a plain local canvas. Saving, AI, collaboration and opening a shared link need an account.
- Clean shapes only in v1. Link-based sharing only. Own SVG serializer. Unit tests only.

**Assumptions made in this document** (each is easy to swap): Express for the HTTP server, `ws` for WebSocket, Zustand for client state, `react-konva` for rendering, `@dagrejs/dagre` for auto-layout, Vitest for tests, argon2id for password hashing.

## 2. Monorepo Layout

```
/apps
  /web           Next.js (App Router) + react-konva
  /http-server   Express REST API
  /ws-server     ws server + small internal HTTP endpoint
/packages
  /common        zod schemas, element types, merge rules, geometry helpers, SVG serializer
  /db            Prisma 7 schema, config, generated client, migrations
  /config        shared tsconfig, eslint and prettier presets
```

- Turborepo with pnpm workspaces. Pipeline order: `db generate`, then `build`, then `test`.
- `common` is pure TypeScript with no Node or DOM dependency, so it runs in all three apps and in unit tests.
- `db` exports one PrismaClient (a singleton, built with the `@prisma/adapter-pg` driver adapter) used by both servers. They share the same PostgreSQL database.

## 3. Shared Contracts (packages/common)

### 3.1 Canvas element

```ts
type ElementType =
  "rectangle" | "diamond" | "ellipse" | "line" | "arrow" | "freedraw" | "text" | "image";

interface Binding {
  elementId: string;
  anchor: [number, number];
} // 0..1 inside the bound element's box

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
- Stored `width` and `height` are always non-negative. Tools normalize the box when drawing (task 1.4); for lines and arrows, `points` are relative to `x, y` and the box is their bounding box.
- Text inside a shape is a field on the shape (`text`), not a separate element. Arrow labels are drawn at the arrow midpoint. This avoids container binding (PRD ED-14).
- `text` is at most `MAX_TEXT_LENGTH` (5,000) characters, enforced by the schema and by the editing textarea (`maxLength`, and the store caps what is typed).
- Every local change sets `version += 1`, a new random `versionNonce`, and `updatedAt = Date.now()`.
- Deleting sets `isDeleted: true` (tombstone). The WS server prunes tombstones older than 30 days when it saves, by their client-set `updatedAt` (a future `updatedAt` counts as now). Accepted for v1: a client whose clock is far behind can get a tombstone pruned early.
- Size limits (`ELEMENT_LIMITS`): numbers (coordinates, sizes, angle, stroke width, roundness, zIndex, font size, points) within +-10,000,000 and finite; ids and `groupIds` entries 1 to 64 characters; colors up to 64; `fontFamily` up to 200; up to 50 `groupIds`; up to 5,000 `points`; image `src` up to 500,000 characters. `src` must also pass `checkImageDataUri` (`elements/image.ts`): exactly `data:image/(png|jpeg|webp|gif);base64,`, the first 24 base64 characters (padding cut off) decode to that type's signature (PNG `89 50 4E 47 0D 0A 1A 0A`, JPEG `FF D8 FF`, GIF `GIF87a`/`GIF89a`, WebP `RIFF....WEBP`), and the whole payload is strict base64 (whole quads, padding only at the end). The check is pure and linear in the length (no DOM, `atob` or `Buffer`) and never decodes more than those 24 characters. `version` is a safe integer from 1, `versionNonce` a safe integer, `updatedAt` 0 to `MAX_SAFE_INTEGER`. Elements outside them fail the schema (dropped on import and on load).
- **Images (`src`), where each check runs:**
  - **Schema, whole `src`** (`checkImageDataUri`, everywhere: WS messages, room load, guest load, paste, import): no URLs (`http:`, `javascript:`), no SVG or other types, no mismatched signature, no body that is not base64, nothing over 500,000 characters.
  - **Checked again** wherever a `src` is inserted, decoded or serialized (insert, `imageCache`, SVG export): defense in depth.
  - **The WS server** never decodes the image. Valid base64 can still hold a damaged file, which is a placeholder on the canvas (8.10).
  - **Where a bad `src` is dropped:** on import, room load, guest load and paste only that element is dropped, like any invalid element; the others load. In a WS message it makes the whole message a `VALIDATION_ERROR`, like any invalid element there (6.2).
  - **Tests:** `scene-file.test.ts`, `server.test.ts`, `room-manager.test.ts`.
- New elements get `zIndex = max + 1`. Reordering sets a value between two neighbours, so only one element changes.
- **Layer order** (`editing/z-order.ts`, PRD ED-9): `bringToFront`, `sendToBack`, `bringForward`, `sendBackward` move the selection as **one block** that keeps its own order; forward/backward jump past the next unselected element (another group counts as one unit, so a move never lands between its members), and the selection is grown to whole groups. Only moved elements change: they get fractional values between their new neighbours (front: `max + 1…`, back: `min − 1…`). If the step between new values would be under `1e-6`, every live element is renumbered `1..n` in the new order (rare; one commit). Tombstones are ignored.
- **Groups** (`editing/groups.ts`, PRD ED-6): `groupIds` is ordered innermost first, outermost last and never contains duplicates. `groupElements` (two or more live elements) appends one new outermost id; `ungroupElements` removes the outermost id. `expandToGroups` grows ids to every member of their outermost groups, never including locked or deleted members.
- **Paste and duplicate** (`editing/paste.ts`, PRD ED-7): `pasteElements(elements, offset, existing)` gives new ids and new group ids (one old group maps to one new group), moves by `offset`, sets `version: 1` with a new nonce, stacks the copies above `existing` in their original order, remaps arrow bindings to pasted elements and drops the others, and skips tombstones.
- **Clipboard:** text/plain JSON `{ type: "excalclone-clipboard", version: 1, elements }` through the native `copy`, `cut` and `paste` events (keyboard and Edit menu, no permission prompts). A paste whose text is not ours but that carries files inserts them as images (8.10); our JSON always wins. A copy whose JSON would be over 5 MB (images make this reachable) writes nothing and shows "Selection is too large to copy"; a cut then deletes nothing. The system clipboard is preferred; an in-memory copy is used only when an event has no `clipboardData`. Foreign text, unknown versions and text over 5 MB are ignored; elements are validated one by one and capped at 1,000 per paste (phase 3: the WsAdapter splits a paste into messages of at most 200 elements). Events are ignored while a text field or UI overlay control has focus. Each paste of the same content lands another 10 screen px away; a new copy resets the offset. Ctrl/Cmd+D duplicates the selection 10 screen px away.
- Helpers in `common` (`elements/element-factory.ts`): `createElement(input, existing?)` fills defaults (id from `nanoid`, stroke `#1e1e1e`, fill `transparent`, `strokeWidth` 2, `strokeStyle` solid, `opacity` 100, `angle` 0, `roundness` null, `groupIds` [], `locked` false, `isDeleted` false, `version` 1, random `versionNonce`, `updatedAt` now, `zIndex = nextZIndex(existing)`). `bumpElement(el)` returns a copy with `version + 1`, a new nonce (always different from the old one) and `updatedAt = Date.now()`. `nextZIndex(elements)` is max + 1 (1 when empty), counting tombstones because undo can restore them.

**Schema** (`canvasElementSchema` in `common`, a zod discriminated union on `type`). Every type has the shared fields above; the optional fields allowed per type are:

| Type                              | Optional fields                                                          |
| --------------------------------- | ------------------------------------------------------------------------ |
| `rectangle`, `diamond`, `ellipse` | text fields (`text`, `fontSize`, `fontFamily`, `textAlign`)              |
| `text`                            | text fields                                                              |
| `line`                            | `points`, `startBinding`, `endBinding`, `startArrowhead`, `endArrowhead` |
| `arrow`                           | the `line` fields plus text fields (arrow label)                         |
| `freedraw`                        | `points`                                                                 |
| `image`                           | `src`                                                                    |

Unknown fields are stripped. Validation also enforces `opacity` 0..100, binding `anchor` 0..1, integer `version` and `versionNonce`, and finite numbers.

**Style changes** (`elements/style.ts` in `common`, PRD ED-15, ED-16 and ED-17) go only through `applyStyle(elements, patch)`. It touches only the 11 style fields, and each only where it means something:

| Field                                 | Applies to                                                     |
| ------------------------------------- | -------------------------------------------------------------- |
| `strokeColor`                         | every type except `image`                                      |
| `strokeWidth`, `strokeStyle`          | `rectangle`, `diamond`, `ellipse`, `line`, `arrow`, `freedraw` |
| `opacity`                             | every type                                                     |
| `fillColor`                           | `rectangle`, `diamond`, `ellipse`                              |
| `fontSize`, `fontFamily`, `textAlign` | `rectangle`, `diamond`, `ellipse`, `text`, `arrow` (label)     |
| `roundness`                           | `rectangle`                                                    |
| `startArrowhead`, `endArrowhead`      | `arrow` (never `line`)                                         |

- Patch values are validated: colors are non-empty (only `fillColor` may be `"transparent"`), `strokeWidth` > 0, `opacity` 0..100, `fontSize` ≥ 8 (`MIN_FONT_SIZE`, shared with the Transformer), `strokeStyle` and `textAlign` from their enums, `roundness` null or a finite number from 0 to `ELEMENT_LIMITS.maxCoordinate`, heads `"arrow"`, `"triangle"` or null. Unknown keys and invalid values are ignored.
- A missing arrowhead equals `null` (no head), so setting None on an arrow without that head changes nothing.
- **Corners and arrowheads in the panel (UI task U6.3):** the controls use string ids, mapped in `features/editor/lib/style.ts`: Sharp (`roundness: null`), Rounded (12, `ROUNDED_RADIUS`), Pill (`PILL_ROUNDNESS` = `ELEMENT_LIMITS.maxCoordinate`, which Konva, the SVG export and the geometry clamp to half the shorter side, so the ends stay half circles at any legal size); None (`null`), Arrow (open), Triangle (filled). A stored radius shows as Sharp when null or 0, Pill at the pill value and Rounded otherwise. Corners show and "Mixed" is computed over rectangles only, arrowheads over arrows only. `currentStyle` holds all three: only the rectangle tool uses `roundness`, only the arrow tool the heads (default: no start head, an open end head).
- `applyStyle` returns copies of only the elements that change (versions untouched; `commit` bumps them) and skips tombstones.
- When `fontSize` changes on a `text` element, `applyStyle` (pure, no measurement) scales its width and height by the font-size ratio (default size 20), keeping the top-left. The web store then **re-measures** text elements whose `fontSize` or `fontFamily` changed with the real measurement (`fitTextElement`, LLD 8.7), keeping the `textAlign` edge. Shapes holding text keep their size (the text re-wraps).

### 3.2 Merge rule (used by client and server)

```ts
export function shouldAccept(local: CanvasElement | undefined, incoming: CanvasElement): boolean {
  if (!local) return true;
  if (incoming.version !== local.version) return incoming.version > local.version;
  return incoming.versionNonce < local.versionNonce; // deterministic tie-break
}
```

`mergeElements` applies a batch with this rule. It is pure (the input map is not changed) and replaces the loop in 6.6:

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

The result is the same in any arrival order. The only exception is two updates with the same `version` and the same `versionNonce`, where the first one is kept; random nonces make this practically impossible.

### 3.3 DiagramSpec (what Gemini must return)

```ts
interface DiagramSpec {
  direction: "TB" | "LR";
  nodes: { id: string; label: string; shape: "rectangle" | "diamond" | "ellipse" }[]; // max 40, label max 60 chars
  edges: { from: string; to: string; label?: string }[]; // max 80
}
```

A spec needs at least 1 node.

`diagramSpecSchema` also limits edge labels to 60 characters, requires unique node ids, and requires every edge's `from` and `to` to match a node id. Its error messages name the bad id, so they are useful when appended to the retry (5.5).

All request bodies, responses and WebSocket messages are zod schemas in `common`. Both sides import them and use `z.infer` types.

## 4. Database Design (Prisma 7)

The project uses **Prisma 7**. Compared with older Prisma versions:

- The generator is `prisma-client` (not `prisma-client-js`) and writes a TypeScript client to `packages/db/src/generated/prisma`. It is gitignored and created by `pnpm db:generate`, which Turborepo runs before `build`, `typecheck`, `lint` and `test`.
- The schema has no `url`. The connection URL for the CLI (migrate, studio) lives in `packages/db/prisma7.config.ts`, which reads `DATABASE_URL`.
- At runtime, `PrismaClient` is created with the `@prisma/adapter-pg` driver adapter and `DATABASE_URL`.

```prisma
generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}

datasource db {
  provider = "postgresql"
}

enum Role {
  OWNER
  EDITOR
  VIEWER
}

model User {
  id           String   @id @default(cuid())
  name         String
  email        String   @unique
  passwordHash String
  avatar       String?
  createdAt    DateTime @default(now())

  canvases    Canvas[]
  memberships CanvasMember[]
  usage       UsageCounter[]
}

model Canvas {
  id        String   @id @default(cuid())
  title     String   @default("Untitled")
  ownerId   String
  elements  Json     @default("[]")
  thumbnail String?
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  owner      User           @relation(fields: [ownerId], references: [id], onDelete: Cascade)
  members    CanvasMember[]
  shareLinks ShareLink[]

  @@index([ownerId])
}

model CanvasMember {
  canvasId String
  userId   String
  role     Role
  joinedAt DateTime @default(now())

  canvas Canvas @relation(fields: [canvasId], references: [id], onDelete: Cascade)
  user   User   @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([canvasId, userId])
  @@index([userId])
}

model ShareLink {
  id        String    @id @default(cuid())
  canvasId  String
  role      Role      // EDITOR or VIEWER only, enforced in code
  token     String    @unique
  expiresAt DateTime?
  createdAt DateTime  @default(now())

  canvas Canvas @relation(fields: [canvasId], references: [id], onDelete: Cascade)

  @@unique([canvasId, role])   // at most one link per role per canvas
}

model UsageCounter {
  userId        String
  date          DateTime @db.Date   // UTC day
  aiPromptCount Int      @default(0)

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([userId, date])
}
```

**Design notes**

- **Hard delete via cascade.** Deleting a user removes owned canvases, their members and links, the user's memberships and usage rows. There are no soft-delete fields.
- **The owner is also a `CanvasMember`** with role `OWNER`, created in the same transaction as the canvas. Listing a user's canvases is then a single query on `CanvasMember`.
- **Elements live in one JSON column.** The WS server keeps the live scene in memory and writes the whole array on save. This is simple and fine for v1 (a 1,000 element canvas is roughly under 1 MB). If it hurts later, move to one row per element.
- **Share links replace the PRD's Invite entity** and add a role per link. "Link access off" simply means no `ShareLink` rows exist. Joining through a link creates a `CanvasMember` row, so revoking a link stops new joins but does not remove people who already joined (the owner removes them from the members list). A removed user can rejoin only while a share link is on (joining through it creates the membership again); with every link off, a removal is final.
- Tokens are 32 random bytes, base64url. The link is `WEB_ORIGIN/join/<token>`.
- **At most one link per role per canvas** (so at most 2), enforced by the `@@unique([canvasId, role])` index (it also serves lookups by `canvasId`). The migration `share_link_role_unique` first deletes duplicates, keeping the newest link per canvas and role (latest `createdAt`, then highest `id`); deleted links behave as revoked, so nobody loses membership. TODO(hardening): prune expired links (they cannot be joined and are replaced on the next create).
- **Local database.** `docker-compose.yml` at the repo root runs PostgreSQL 18 with a named volume, on host port `5434` (so it does not clash with a locally installed PostgreSQL on `5432`). Migrations live in `packages/db/prisma/migrations`; the first one is `init`.

## 5. HTTP Server

### 5.1 Structure and middleware

```
src/
  index.ts            reads config, builds the logger, listens; closes the server on SIGTERM/SIGINT
  app.ts              createApp({ webOrigin, logger, authRateLimiter? }): no env, no listen (tests use it)
  features/<feature>/ one folder per feature (health, auth, canvases, members, sharing, ai):
                      the route file (path, middleware, handler) and its *Service (logic and
                      Prisma calls); features never import each other
  platform/           shared by every feature, never imports one: app-error, logger,
                      prisma-error, ws-notifier; auth/ (jwt, session-cookie, requireAuth,
                      requireRole(minRole), membership: createFindRole); http/ (errorHandler,
                      notFound, originCheck, validate(schema, source), rateLimit, noStore)
```

- Middleware order: pino-http, helmet, CORS (only `WEB_ORIGIN`, normalized once with `new URL(...).origin`, with credentials, exposing `Retry-After` so the WS adapter can read a 429's wait), origin check, auth rate limits, `express.json` (1 MB), cookie-parser, routes, not found, error handler. Express 5 forwards rejected async handlers to the error handler, so no async wrapper.
- `requireAuth` reads the JWT cookie and sets `req.user`.
- `requireRole(min)` loads the user's `CanvasMember` row and compares roles (OWNER > EDITOR > VIEWER, `hasRole` in `common`) and sets `req.membership`. A non-member gets `404`, not `403`, so canvas ids cannot be probed; a malformed `:id` (not a cuid, `isCanvasId`) gets the same `404` without a database read. It runs before body validation, so a non-member never learns whether a body was valid.
- `validate(schema, 'body' | 'params' | 'query')` parses with the shared zod schema and returns `400 VALIDATION_ERROR` with `details: { issues: [{ path, message }] }` (never the submitted values). Express 5 `req.query` is read-only, so parsed query values go to `res.locals.query`. JSON is enforced implicitly: a non-JSON body is not parsed and fails the schema.
- Error handler: `AppError(code, status, message, details?)` is sent as 5.4. Body-parser errors become `PAYLOAD_TOO_LARGE` (over 1 MB) or `VALIDATION_ERROR`. Anything else (including non-Error throws) is logged and sent as `INTERNAL` with a generic message, never the message or stack. If headers were already sent, the error goes to Express.
- Auth rate limits (task 4.7), all `429 RATE_LIMITED` with `Retry-After`:
  - `signup` and `signin`: strict, 10 per minute per IP together (password guessing).
  - `ws-ticket`: 60 per minute **per session user** (after `requireAuth`), so 50 people behind one NAT can all (re)connect at once while one user hammering is limited. `me` and `signout`: 120 per minute per session user (`signout` needs no session: without a valid one it is keyed by IP).
  - A per-IP backstop of 300 per minute over every `/auth` path (unknown ones included).

  The stores are in memory: they reset on restart and are not shared between instances. `trust proxy` is off, so the IP key is the socket address. TODO(hosting): set `trust proxy` to the proxy hop count when hosting is decided (behind a proxy every client would share one IP key, and 300 per minute is then a whole-site limit).

- Logging: pino and pino-http. Request bodies are never logged. Redacted paths: `req.headers.cookie`, `req.headers.authorization`, `res.headers["set-cookie"]`, `password`, `token`, `*.password`, `*.token`, and as a safety net for AI prompts `req.body`, `prompt`, `*.prompt`. The pino-http request serializer (`redactRequest`) also rewrites any URL containing `/share/` (or `/share%2F`, any case) to `/share/[REDACTED]` and drops that request's `query` and `params`, so a share token never reaches a log line. Response bodies are never logged (share link responses hold tokens).

### 5.2 Authentication

- Passwords are hashed with argon2id (8 to 128 characters). Library: `@node-rs/argon2`, which ships a prebuilt binary per platform as optional dependencies (no install script, no compiler). pnpm installs only the one matching the machine: `linux-x64-gnu` on CI and glibc distros, `linux-x64-musl` (or `arm64-musl`) on Alpine, picked by the lockfile's `libc` field. An Alpine image must run `pnpm install` itself (never copy `node_modules` from a glibc build). Parameters are explicit in `features/auth/password.ts` (memory 19 MiB, 2 passes, 1 lane, the OWASP minimum); the PHC string stores them, so raising them later keeps old hashes valid.
- Emails are trimmed and lowercased by the shared schema, so `A@B.com` and `a@b.com` are the same account. Sign-up has no "exists?" query: the unique index decides, and only Prisma `P2002` on the email constraint becomes `EMAIL_TAKEN` (this also covers two sign-ups racing). Any other database error is `INTERNAL`, logged by name and code only (Prisma messages can quote values).
- Sign-in returns the same `401 "Invalid email or password"` for an unknown email and a wrong password. An unknown email still runs one argon2 verify against a dummy hash, so timing does not reveal whether the email exists.
- Session is one JWT (HS256, payload `sub`, `iat`, `exp`) valid for 7 days, stored in an httpOnly cookie named `token` (`Secure` in production, `SameSite=Lax`, path `/`). No refresh token in v1. If needed later, add a `tokenVersion` column on `User` to revoke sessions. TODO(hardening): no sliding renewal: a session ends 7 days after sign-in even while the user is active (a WS reconnect then gets 401 and goes to sign-in, losing unsent edits, 6.7).
- JWTs (`jose`): HS256 only (alg `none` and other algorithms are rejected), `JWT_SECRET` at least 32 characters, 5 second clock tolerance, `sub` required. A session has no `typ`; a WS ticket has `typ: 'ws'` and a random UUID `jti`. Each verifier rejects the other kind.
- `requireAuth` only verifies the cookie (no database read). If a `token` cookie is present but invalid or expired, it clears it (same options as when set) before answering 401, so the web proxy, which only checks that the cookie exists, cannot loop. `GET /auth/me` is the one place session validity is checked against the database: if the user no longer exists it returns 401 and clears the cookie.
- Validation messages for the auth forms live in `AUTH_MESSAGES` (`packages/common/src/api/api-schemas.ts`), shared by the forms and the server. They never quote the submitted value. Sign-in failures keep the generic `Invalid email or password`.
- All `/auth/*` responses (errors and 404s included) send `Cache-Control: no-store`.
- WebSocket auth: browsers cannot set headers on a WebSocket, and the API and WS may sit on different origins. So the client calls `POST /auth/ws-ticket`, which returns a JWT valid for 60 seconds with `typ: 'ws'`. The client connects to `/ws?ticket=...`.

### 5.3 Endpoints

Base path `/api/v1`. "Min role" is the lowest canvas role allowed.

| Method and path                            | Auth | Min role       | Body and response                                                                   |
| ------------------------------------------ | ---- | -------------- | ----------------------------------------------------------------------------------- |
| `POST /auth/signup`                        | no   | -              | `{name, email, password}` returns 201 `{user}` and sets cookie                      |
| `POST /auth/signin`                        | no   | -              | `{email, password}` returns `{user}` and sets cookie                                |
| `POST /auth/signout`                       | no   | -              | returns 204 and clears cookie (also with an expired or missing session)             |
| `GET /auth/me`                             | yes  | -              | returns `{user}`                                                                    |
| `POST /auth/ws-ticket`                     | yes  | -              | returns `{ticket}` (60 s)                                                           |
| `DELETE /users/me`                         | yes  | -              | `{password}` returns 204. Hard deletes the account (5.6)                            |
| `POST /canvases`                           | yes  | -              | `{title?}` returns 201 `{canvas}`                                                   |
| `GET /canvases`                            | yes  | -              | returns `{canvases: [{id, title, thumbnail, role, updatedAt}]}`                     |
| `GET /canvases/:id`                        | yes  | VIEWER         | returns `{canvas, role}` (canvas includes elements)                                 |
| `PATCH /canvases/:id`                      | yes  | OWNER          | `{title}` returns `{canvas}`                                                        |
| `PUT /canvases/:id/thumbnail`              | yes  | EDITOR         | `{dataUrl}` (max 100 KB) returns 204                                                |
| `DELETE /canvases/:id`                     | yes  | OWNER          | returns 204. Hard delete, then notifies WS server                                   |
| `GET /canvases/:id/members`                | yes  | VIEWER         | returns `{members: [{userId, name, avatar, role}]}`                                 |
| `PATCH /canvases/:id/members/:userId`      | yes  | OWNER          | `{role: EDITOR or VIEWER}` returns `{member}`                                       |
| `DELETE /canvases/:id/members/:userId`     | yes  | OWNER, or self | returns 204 (removes member, or leave)                                              |
| `POST /canvases/:id/share-links`           | yes  | OWNER          | `{role, expiresAt?, reset?}` returns 201 or 200 `{id, token, url, role, expiresAt}` |
| `GET /canvases/:id/share-links`            | yes  | OWNER          | returns `{links}`                                                                   |
| `DELETE /canvases/:id/share-links/:linkId` | yes  | OWNER          | returns 204 (revokes link)                                                          |
| `POST /share/:token/join`                  | yes  | -              | returns `{canvasId, role}`. Creates membership, or upgrades it, never downgrades    |
| `GET /ai/usage`                            | yes  | -              | returns `{used, limit, resetsAt}`                                                   |
| `POST /canvases/:id/ai/generate`           | yes  | EDITOR         | `{prompt}` (1 to 500 chars) returns `{elements, usage}`                             |

An unauthenticated call to `/share/:token/join` returns 401, and the frontend sends the user to sign in and back to `/join/:token`.

Share links (task 4.3):

- `role` is `EDITOR` or `VIEWER` (never `OWNER`). `expiresAt` is an ISO date or null (never); the server checks it is in the future and at most 365 days ahead (400 otherwise).
- Create is idempotent: if the role already has a live link it is returned unchanged with 200 (a different `expiresAt` is ignored). A new link, a reset or a replaced expired link returns 201. `reset: true` and an expired existing link issue a new token (and expiry) in ONE upsert on the unique index, so a failure never leaves the role without a link; the row id stays the same. Two concurrent first creates end with one link (the loser reads the winner on `P2002`).
- Per-user rate limit on POST: 20 per minute. GET and DELETE are not limited. All share routes send `Cache-Control: no-store`.
- `GET` returns `{links: [...]}` with the same shape. `DELETE` with a malformed id, an unknown id or another canvas's link id returns 404. Revoking stops new joins only; members stay (section 4).
- Join: IP rate limit 30 per minute on `/share/*` (its own budget), then `requireAuth`, so a signed-out caller cannot probe tokens. Unknown, malformed, revoked and expired tokens all get the identical `410 INVALID_LINK`. Expiry uses the server clock: a link is dead from the instant `expiresAt` is reached. The decision is `decideJoin` in `common`: a new member gets the link's role; an existing one is upgraded with a conditional update that only matches lower roles, never downgraded; an OWNER stays OWNER. Returns the caller's resulting role. If the canvas is deleted during the join (foreign key failure), the answer is `INVALID_LINK`, not 500; if the session's user was deleted it is 401.

Members (task 4.5, rules in `common/api/members.ts`, routes in `features/members/members.ts`, logic in `membersService.ts`):

- `GET` (any member) returns exactly `{userId, name, avatar, role}` per member, in join order: never an email.
- `PATCH` (OWNER): the body's `role` is `EDITOR` or `VIEWER` (`OWNER` is `400`). A malformed or non-member target is `404`, the owner as target `403` (`checkRoleChange`; also for the owner's own row). An unchanged role returns `200` with the member and notifies nobody. The update is ONE statement whose `WHERE` also excludes `OWNER` rows.
- `DELETE` (any member, then `checkRemoval`): the OWNER removes anyone but themselves; any other member removes only themselves (leave); the owner cannot leave (`403`, "Delete the canvas instead"). One `deleteMany` that never matches an OWNER. A removed member's next request for the canvas is `404`.
- After each committed change (role changed, member removed or left, canvas deleted) the service (`membersService`; `canvases.ts` for a deleted canvas) calls `platform/ws-notifier.ts` (6.8) without awaiting it.
- Client: the owner's Share dialog lists members under the links (role select, Remove with a confirmation that names the person, optimistic with rollback, "Removed <name>" in a polite status line). Others open "Members" in the header: the list read-only and "Leave canvas" (confirm, then the dashboard, with no 4403 panel). Names are text only, through `sanitizeDisplayName`. A removed user gets the 4403 panel; a deleted canvas sends the owner's own tabs to the dashboard and shows the others "This canvas was deleted by the owner."

Canvas routes (task 3.4):

- `POST /canvases` and `PATCH /canvases/:id` return `{canvas}` **without** elements (`id, title, thumbnail, createdAt, updatedAt`); only `GET /canvases/:id` includes them. There, `elements` is `unknown[]` in the response schema and the client validates each one with `canvasElementSchema` when it loads the scene, so one bad stored element cannot break the response.
- Titles are trimmed, 1 to 100 characters. A missing title on create uses the database default `"Untitled"`.
- `GET /canvases` returns at most 200 canvases (`CANVAS_LIST_LIMIT`), newest `updatedAt` first, and never elements.
- Create is one nested write (Canvas plus the OWNER `CanvasMember`), so one transaction. A valid session whose user was deleted gets 401 and nothing is written.
- TODO(hardening): a per-user write rate limit on `POST /canvases` (phase 6).

Thumbnails (task 3.7):

- `PUT /canvases/:id/thumbnail` (EDITOR) takes `{ dataUrl: string | null }`; `null` clears it (an empty scene). Only exactly `data:image/png;base64,` or `data:image/jpeg;base64,` followed by strict base64, no other parameters (a `charset` is rejected), at most 100 KB for the whole data URL (`THUMBNAIL_MAX_LENGTH`, the route's own limit, not just the 1 MB body limit), and the decoded bytes must start with the PNG or JPEG signature of the stated type. Anything else is `400 VALIDATION_ERROR` without the value. Malformed id, non-member and viewer get 404, 404 and 403 as on every canvas route.
- The write never changes `updatedAt` (a thumbnail is not an edit: the dashboard order and "Edited ..." stay): it is one parameterized raw `UPDATE` (Prisma's `@updatedAt` would bump it, even with `updateMany`). Renames still do.
- Per-user rate limit: 10 thumbnail writes per minute (keyed on the user id, in memory). Deleting the canvas removes its thumbnail with the row.
- The stored value is only ever a checked PNG or JPEG data URL, shown on the dashboard as `<img>` (`loading="lazy"`, `decoding="async"`, 320 x 200 box, empty `alt`), falling back to the dotted placeholder.
- Client (`components/canvas/ThumbnailUploader.tsx`, `lib/thumbnail/`): driven by the store's `localCommits` counter, bumped only by local `commit` (never by remote updates). About 10 s after the last local commit and at most once every 30 s, owners and editors only, while the tab is visible, the adapter is not offline and no gesture, text edit or dialog is open (checked again inside `requestIdleCallback`). The exact signature (sorted live `id:version:versionNonce`) is computed only then; unchanged means no upload. 320 px on the longer side (`fitToMaxSide`), light theme, white background, padding 8: PNG, then JPEG 0.75 and 0.5 if over 100 KB. A thumbnail that takes over 200 ms raises the idle delay to 30 s (the dense 1,000-element scene takes about 0.6 s in the dev build). 403 or 404 stops it; every other failure is silent and the next local commit tries again. `scripts/measure-thumbnail.ts` (dev, Chrome) times it and checks that 20 in a row leave no Konva stage, canvas or DOM node behind.

### 5.4 Error format

All errors use `{ "error": { "code": "...", "message": "...", "details": {} } }`.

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
| `RATE_LIMITED`        | 429    | IP rate limit hit                                                       |
| `INTERNAL`            | 500    | Unexpected error. Generic message; the details are only logged          |
| `AI_FAILED`           | 502    | Gemini failed, timed out or returned invalid output twice               |
| `AI_BUSY`             | 503    | Gemini 429 or 503 (overloaded). Message: "AI is busy, try again later"  |
| `AI_UNAVAILABLE`      | 503    | AI not configured (no `GEMINI_API_KEY`), bad key or bad model name      |

The codes and statuses live in `ERROR_STATUS` (`packages/common/src/api/api-schemas.ts`).

### 5.5 AI generation flow

1. `requireAuth`, `requireRole(EDITOR)`, validate the prompt.
2. **Reserve a slot.** In one transaction, upsert today's `UsageCounter` row with `aiPromptCount + 1`. If the new count is above `AI_DAILY_LIMIT`, undo it and return `429 DAILY_LIMIT_REACHED`.
3. Call Gemini (`GEMINI_MODEL`) with a system instruction ("return only a diagram spec") and structured JSON output using the `DiagramSpec` schema. Google rejects large `maxItems` on arrays of objects with `400 INVALID_ARGUMENT`, so the schema sent to Gemini omits `maxItems` and zod enforces the node and edge limits (the system instruction states them too). Timeout 20 seconds, shared by the first call and the retry.
4. Validate with zod. If invalid, retry once with the validation error appended. If still invalid or the call fails, give the slot back and return `502 AI_FAILED`. A Gemini 429 (rate limit) or 503 (overloaded), on the first call or the retry, returns `503 AI_BUSY`. A missing key, bad key or bad model name returns `503 AI_UNAVAILABLE` (the server log says which, without the prompt). A failed call logs `{ model, status, googleStatus }`: `googleStatus` is Google's error status (e.g. `INVALID_ARGUMENT`) or `UNPARSED`, never the error message.
5. **Auto-layout** with dagre. Node size is estimated as `chars x fontSize x 0.6` (labels wrap at 240 px) plus padding, sized so the label fits the shape's text box (a diamond needs 2x, an ellipse 1.41x), at least 120 x 60. Measurement is injectable. Direction comes from the spec (`TB` default, `LR` for pipelines). `nodesep` 50, `ranksep` 70.
6. **Convert to elements.** Each node becomes a shape with `text`. Each edge becomes an arrow with `startBinding` and `endBinding` and points taken from dagre's edge points (made relative to the arrow's x,y). Arrow ends are snapped from dagre's box points to the shape outline (`bindingFromPoint`, then `getAnchorPoint`), so `recomputeBoundArrows` changes nothing; `endArrowhead` is `arrow`, and an edge label becomes the arrow's `text`. Self-loops are skipped and of duplicate edges only the first is kept. Elements get new ids, increasing `zIndex` (shapes, then arrows), and `version: 1`; the whole diagram starts at (0, 0). Code: `specToElements` in `common` (`ai/diagram-layout.ts`).
7. Return `{elements, usage: {used, limit}}`. The client inserts them at the viewport center as one history entry and syncs them like any other edit (task 5.6, store `insertGenerated`): refused for a viewer, during a gesture (`busy()`), before the first load and before the canvas size (`viewSize`, set by the editor) is known; every element is checked again with `canvasElementSchema` (invalid ones dropped and counted), at most 1,000 (`MAX_GENERATED_ELEMENTS`), and the scene's 5,000 live elements are never exceeded. The copies come from `pasteElements` (new ids, version 1, above the existing zIndex) moved so the diagram's bounds center is the view center; shapes and arrows move together, so commit's recompute leaves the bindings unchanged. After the ONE commit the copies are selected, the tool returns to select, and the view (not in history, never sent) centers the diagram at the same zoom, or fits it (zoom 0.1 to 1, 40 px margin) when it does not fit on screen. A refused insert keeps the result in the panel with an Insert button, so the user can try again without spending another prompt; a second click while an insert runs does nothing.
8. Failures (code: `features/ai/aiService.ts`). The route chain is `requireAuth`, `requireRole(EDITOR)`, a per-user limit (10 per minute, `RATE_LIMITED`), then body validation; all responses are `no-store`. Everything after the reserve (Gemini, layout, parsing the answer with `aiGenerateResponseSchema`) runs inside one `try`, and the slot is refunded exactly once, in the `finally`, for the day the reserve returned. Only `AI_FAILED`, `AI_BUSY`, `AI_UNAVAILABLE` and `DAILY_LIMIT_REACHED` reach the client as they are; any other error becomes `AI_FAILED` with the fixed message, logged as `{ errorName }` only. A failed refund is logged the same way and never changes the response. Without `GEMINI_API_KEY` the server still starts and every call answers `503 AI_UNAVAILABLE` (refunded). The server never writes the elements to the canvas.

**Known behavior: client disconnects mid-request.** Nothing is cancelled. A successful Gemini call still spends the slot and the result is lost; a failed call refunds it once. pino-http logs the request as `request aborted` with `statusCode` 200 when the socket closes, and does not log the response sent afterwards. TODO(hardening): pass an `AbortSignal` from `res.on("close")` into the Gemini call, so a disconnect stops it and refunds the slot.

The prompt is never stored and never logged. Only the prompt text goes to Gemini.

### 5.6 Account deletion

1. Verify the password.
2. Collect the user's owned canvas ids and membership canvas ids.
3. `prisma.user.delete` (cascade does the rest).
4. Notify the WS server: `canvas-deleted` for owned canvases, `members-changed` with `removed` for the others.
5. Clear the cookie.

## 6. WebSocket Server

### 6.1 Connection

- Endpoint `/ws?ticket=<jwt>`: an HTTP server with `ws` in `noServer` mode, upgrading only on `/ws` (anything else gets HTTP 404).
- `Origin`: if present it must equal the normalized `WEB_ORIGIN` (`new URL(...).origin`; `null` never matches), otherwise HTTP 403 **before** the upgrade. A missing `Origin` is allowed (non-browser tools), as in section 10.
- The ticket is verified before the upgrade: HS256, expiry (5 s tolerance), `typ: 'ws'`, `sub`, and a one-time `jti` kept in memory until the ticket expires. A bad, expired or reused ticket is still upgraded and then closed with `4401`, so the browser sees the code (a refused upgrade only shows as 1006). The claim names, algorithm and tolerance live in `common` (`api/jwt-claims.ts`); each server keeps its own sign or verify code.
- After connecting, the client must send `join_room` within 10 seconds (else `4408`). Role and name are read from `CanvasMember` at join time (not trusted from the client). A non-member and a missing canvas both get `4404` after the same membership query, so canvas ids cannot be probed (the membership row is gone with the canvas).
- Each connection's messages are handled one at a time, in arrival order: a `join_room` finishes (including the room load) before the next message is looked at. Rate limits (6.7) apply on arrival.
- Heartbeat: server pings every 30 seconds and terminates connections that miss a pong. `maxPayload` is 512 KB.
- The request URL is never logged (the ticket is in its query): logs carry the path only, and every logged string (messages, stacks, `ws` library errors) has its query string redacted.

### 6.2 Message envelope

Every message is JSON `{ "type": string, "payload": object }`, validated with a zod discriminated union from `common`. Invalid messages get an `error` message. Elements are always sent as arrays of full element objects (only the changed ones), never as diffs.

### 6.3 Client to server

| Type              | Payload                       | Rule                                                                                                                                                                                         |
| ----------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `join_room`       | `{canvasId}`                  | Must be a member. One room per connection (another join gets `ALREADY_IN_ROOM`)                                                                                                              |
| `leave_room`      | `{}`                          | Leaves the room and the server closes the connection with `1000`                                                                                                                             |
| `elements_update` | `{elements: CanvasElement[]}` | EDITOR or OWNER only. Max 200 elements per message                                                                                                                                           |
| `cursor_move`     | `{x, y, laser?}`              | Scene coordinates. Allowed for viewers. Client throttles to about 20 per second. `laser: true` while the laser pointer is down (COL-11; left out otherwise); a change of it goes out at once |
| `cursor_leave`    | `{}`                          | The pointer left the canvas (pointerleave, window blur, touch lift)                                                                                                                          |

### 6.4 Server to client

| Type              | Payload                             | When                                                                                                                                                       |
| ----------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `room_state`      | `{canvasId, role, elements, users}` | Reply to `join_room` (full scene). `users`: everyone online, one entry per user, at most `WS_MAX_ROOM_USERS` (200)                                         |
| `elements_update` | `{from, elements}`                  | Other users' accepted changes. `from` is a user id, or `server` when it corrects a stale sender                                                            |
| `cursor_update`   | `{userId, x, y, laser?}`            | Another user's pointer. `laser: true` only while that user's laser pointer is down (COL-11)                                                                |
| `user_joined`     | `{userId, name, color}`             | Presence: to the others, on a user's first connection in the room                                                                                          |
| `user_left`       | `{userId}`                          | Presence: to the others, when a user's last connection leaves                                                                                              |
| `cursor_left`     | `{userId}`                          | That user's pointer left the canvas (`cursor_leave`), or one of their tabs closed while another stays                                                      |
| `saved`           | `{at, ack}`                         | After each successful save, per connection. `ack`: this connection's `elements_update` messages applied before the flush began. Drives "All changes saved" |
| `role_changed`    | `{role}`                            | Owner changed this user's role (`EDITOR` or `VIEWER`), to each of that user's connections. Every later message is checked against the new role             |
| `error`           | `{code, message}`                   | Validation, permission or limit problems                                                                                                                   |

**Examples**

```json
{ "type": "join_room", "payload": { "canvasId": "cm9x1abc" } }

{ "type": "room_state", "payload": { "canvasId": "cm9x1abc", "role": "EDITOR",
  "elements": [ { "id": "e1", "type": "rectangle", "version": 3, "versionNonce": 884213 } ],
  "users": [ { "userId": "u1", "name": "Asha", "color": "#e8590c" } ] } }

{ "type": "error", "payload": { "code": "FORBIDDEN", "message": "Viewers cannot edit" } }
```

**Presence (COL-5).** A user counts once however many connections (tabs) they have: `room_state.users` lists each user once, in the order they first joined, the joining user included. The list is cut to the first `WS_MAX_ROOM_USERS` (200; the schema rejects more) so `room_state` stays small; later users still arrive through `user_joined`. `user_joined` goes to the other connections only when the user was not in the room yet; `user_left` only when their last connection leaves (close or `leave_room`). `name` is read from the database at join time (never an email); `color` is `colorForUser(userId)` from `common` (`sync/presence.ts`: 10 colors, each at least 4.5:1 with white text, a stable FNV-1a hash of the id), so the client computes the same color for itself. The client keeps the list per connection: `room_state` replaces it, a dropped connection clears it (only the current user is shown, from the session), and the next `room_state` rebuilds it. It lives in the store as `collaborators`, apart from `elements`, so presence changes never re-render the scene.

**Cursors (COL-4).** `cursor_move` and `cursor_leave` from a **joined** connection become `cursor_update {userId, x, y}` (plus `laser: true` when the sender's `laser` is exactly `true`; anything else relays no flag) and `cursor_left {userId}` for every connection of the **other** users: never the sender, nor the sender's own other tabs (they would draw the user's own cursor). Viewers may send them. Before the join they are ignored silently. Both share the cursor bucket (30 per second); over it they are dropped silently, never a violation. Coordinates beyond `CURSOR_COORD_LIMIT` (±10,000,000 scene units) are dropped silently too (the schema only requires finite numbers), and the client clamps to the same range before drawing. Nothing is sent when no other user is in the room. Cursors go through `sendBroadcast` (the slow-client rule applies), are never stored, and never mark the room dirty. When one of a user's tabs closes while another stays, the others get `cursor_left` (the closed tab's pointer); the last one gives `user_left`, which removes the cursor too.

**Cursor bandwidth.** A `cursor_move` is about 58 bytes of JSON, a `cursor_update` about 97 (a cuid `userId`). At 20 per second per moving user, each client receives `20 x (N - 1) x ~100 B`: about 2 KB/s with 2 users, 18 KB/s with 10, 99 KB/s with 50; the server sends N times that (about 181 KB/s for 10 users, 4.9 MB/s for 50). The laser flag adds 13 bytes (`,"laser":true`) to a message while the laser is down, and each press or release costs at most one extra message (the rate stays 20 per second). Fine for the small rooms of v1; a lower rate in large rooms is a `TODO(hardening)` in `ws-adapter.ts`, next to the `TODO` for follow mode (the viewport is not sent).

**Close codes** (`WS_CLOSE`): `1000` after `leave_room`, `1001` server shutting down (reconnect), `1011` internal error (room load failed), `1013` too far behind on broadcasts (send buffer over about 24 MB; reconnect and re-sync), `4401` bad, expired or reused ticket, `4403` removed from the canvas (phase 4), `4404` canvas not found, deleted, or not a member (at join), `4408` no `join_room` in time, `4429` too many violations.

**The "saved" rule (client).** `saved {at}` alone cannot tell a client whether its latest change is stored, so the WsAdapter keeps three per-connection counters, reset on every join: `sent` (its `elements_update` messages), `dropped` (errors `RATE_LIMITED`, `FORBIDDEN`, `CANVAS_FULL`, `VALIDATION_ERROR`, each for exactly one dropped update) and `lastAck` (from `saved`). The status is **saved** only when nothing is queued and `lastAck === sent - dropped`. The server handles one connection's messages in order and its replies arrive in order, so equality means every sent message was either stored or refused (and known): it can show "saving" too long, never "saved" too early. Messages from an older connection are ignored.

**Error codes** (`error.code`): `VALIDATION_ERROR` (not JSON or fails the schema), `FORBIDDEN` (viewer edit), `CANVAS_FULL`, `RATE_LIMITED`, `ALREADY_IN_ROOM`, `NOT_IN_ROOM` (`elements_update` before joining), `REMOVED` (removed from the canvas or left; the `4403` close follows, and the client stops at once without re-syncing), `INTERNAL`. A message dropped with `FORBIDDEN`, `CANVAS_FULL` or `RATE_LIMITED` does **not** count toward `ack`; the client re-syncs (task 3.6).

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

1. **First join:** load `Canvas.elements` from the database into a new `Room`.
2. **Edit:** merge (6.6), mark `dirty`, schedule a flush.
3. **Flush:** debounce 2 seconds after the last change, at most 10 seconds between flushes. Writes the whole elements array, prunes old tombstones, then sends `saved` to the room.
4. **Last client leaves:** flush, then drop the room after 30 seconds of being empty.
5. **Shutdown (SIGTERM/SIGINT):** stop accepting, flush all dirty rooms (at most 10 seconds), close the sockets with `1001`, exit. A second signal exits at once.
6. **Caps** (`sync/ws-messages.ts`): at most 5,000 live elements, 10,000 stored (live plus tombstones) and about 20 MB serialized per canvas. When the stored cap is hit, the oldest tombstones are pruned first (never one accepted in the same message). A message that would still break a cap (and makes it worse) is refused as a whole with `CANVAS_FULL`. Images and the byte cap: one image element is about `src` length + 341 bytes, so 20 images (the client cap, 8.10) take 6.0 MB at the 300,000-character insert target and 10.0 MB at the 500,000 schema maximum, both under 20 MB (`image.test.ts`).

Details:

- Concurrent first joins share **one** load. A failed load is not kept (the next join loads again) and is never flushed. Stored elements that fail the schema are dropped (only their count is logged). A join cancels the room's 30 second drop timer.
- A flush snapshots the scene (after pruning old tombstones) and each connection's ack count when it **starts**; changes during the flush keep the room dirty for the next one. Flushes never overlap. It writes with `updateMany` and sets `updatedAt` explicitly. A failed flush keeps the room dirty and retries with backoff (1, 2, 4 ... up to 30 seconds), logged by error name and code only. If the canvas no longer exists, the room's clients are closed with `4404` and the room is dropped. An empty room whose flush keeps failing is kept until it saves.
- Every processed `elements_update` counts toward `ack` and marks the room dirty, even when all its elements were stale, so the sender still gets a `saved`.
- Broadcasts check each receiver's `bufferedAmount` first; a receiver over the limit is closed with `1013` instead of being sent more. Direct replies (such as `room_state`) are not limited.
- **An editor leaves:** when an OWNER or EDITOR connection leaves a room that stays open and has unsaved changes, the room flushes at once instead of after the debounce (its tab no longer holds those changes, and the viewers left cannot resend them). A viewer leaving changes nothing.
- **Known limit: a kill without SIGTERM** (`kill -9`, OOM, a crashed host) loses what the room accepted after its last flush, at most the 2 s debounce (10 s under steady edits), but **only when no connected editor still holds it**. After the restart every client rejoins with a new ticket, the room reloads from the database, and each editor resends every local element the reloaded copy does not beat (6.7), so its own unflushed changes and the ones it received from others come back. A clean leave of the author (tab closed, `leave_room`) flushes at once (above), and so does an empty room. What can still be lost: changes whose author's connection died without a close reaching the server (network gone, machine asleep, then the tab closed or never back) within that window, while only viewers, or nobody who had received them, stayed in the room; the server only notices such a connection through its 30 s heartbeat. Measured by the `restart` scenario (12): the author closes the tab with a viewer still in the room and the process is killed 200 ms later: 0 lost; the author's network dies first, then the tab closes: 2 of 2 to 2 of 6 elements lost; a graceful restart (SIGTERM path): 0. Nothing acknowledged by a `saved` is ever lost (checked across restarts). Removing the rest needs a write-ahead log or a much shorter debounce; neither is in v1.

v1 runs as a **single** WS instance (logged at startup): two instances would each hold their own copy of a canvas and overwrite each other's saves. Scaling out later needs Redis pub/sub between instances and a room owner per canvas.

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

Sender permission is checked first: a `VIEWER` gets `error FORBIDDEN` and the message is dropped. The sender never receives an echo of accepted changes.

### 6.7 Limits and reconnection

- Per connection: `elements_update` through a token bucket (burst 50, refilled at 30 per second); a message over it gets `error RATE_LIMITED` and counts as a violation. Cursor messages above 30 per second are dropped silently (not a violation). Invalid messages (`VALIDATION_ERROR`) and refused viewer edits (`FORBIDDEN`) are violations too. More than 3 violations in 10 seconds closes with `4429`.
- Dev check: `npx tsx scripts/smoke.ts` in `apps/ws-server` (needs `pnpm dev`) signs up a throwaway user, gets a real ticket, joins a new canvas, sends one element and waits for `saved`. Not part of the test suite.
- **Client reconnect:** exponential backoff 1, 2, 4, 8, 15, 15 ... s, each times a random factor 0.8 to 1.2, never above 15 s (`reconnectDelay`), reset after a join. Each attempt fetches a new ticket. While offline, local edits are kept in a map by element id (latest wins), at most 5,000 ids with a notice; anything beyond is still resent by the merge below.
- **Network and sleep (task 4.7):** `offline` drops the socket at once (status offline, every edit kept). `online` reconnects at once, also when the socket still looks open (after a sleep it can be dead without a close event) and when a ticket request or handshake from the old network is still pending; so does the tab becoming visible after being hidden for 60 s or more (`STALE_AFTER_HIDDEN_MS`; the server's 30 s heartbeat has dropped a sleeping client by then). A pending backoff timer is cancelled. TODO(hardening): full jitter (random 0 to the backoff) in large rooms: with +-20% up to about 40% of 50 clients dropped together still land in one 100 ms window (storm scenario). These forced reconnects happen at most once per second (`MIN_FORCED_RECONNECT_GAP_MS`, so a flapping network does not open a socket per event) and never before a 429's wait is over. A ticket request that has not answered in 10 s and a socket without `room_state` 15 s after it was created are abandoned and retried with backoff.
- **Ticket request:** network error or timeout -> `offline`, retry with backoff; `401` -> sign in (the session's loop guard; unsent local edits go with the page: TODO(hardening) offer a JSON download of the scene before going to sign-in); `429` -> wait the server's `Retry-After` (else 30 s) plus 0 to 20% jitter, so rate-limited clients do not come back together; not a session problem. `ws-ticket` is limited per user (60/min, 5.1), so users behind one IP do not share a budget.
- **Close codes:** `4401` -> one immediate retry with a new ticket (a valid session can meet a stale ticket), at most once per page load, then sign in. `4403` -> "You no longer have access to this canvas". `4404` while in the room -> "This canvas was deleted by the owner". `4404` in answer to a (re)join -> "This canvas isn't available anymore. It may have been deleted, or your access may have been removed." (the server answers a deleted canvas and a non-member alike, 6.1, so the client cannot tell them apart; a member removed or a canvas deleted while the client was offline ends here). All of them stop and never retry; the panel keeps a Back to dashboard link (the owner's own tab goes to the dashboard). Revoking a share link changes nothing for people who already joined (4): their rejoin succeeds. Anything else (1001, 1006, 1011, 1013, 4408, 4429) -> reconnect with backoff.
- **After reconnect:** the client sends `join_room`, receives `room_state`, merges it with `shouldAccept` (through `applyRemoteElements`, so `activeIds` are skipped), then resends every local element the server copy does not beat (`shouldAccept(server, local)`: newer, or unknown to the server). This also covers a server restart.
- **Refused changes re-sync:** `RATE_LIMITED` reconnects at once and merges as above. `CANVAS_FULL`, `FORBIDDEN` and `VALIDATION_ERROR` show a notice and reconnect at once with the **server copy winning** (`replaceElements`; the queue is dropped), so a refused change is not resent forever. Viewers never send: the store does not commit for them (7.3), and `sendElements` while the role is `VIEWER` drops everything and puts back the server copy it knows (defense in depth).
- **Role changes (`role_changed`, task 4.4):** the adapter sets the store role at once. A downgrade to `VIEWER` drops the unsent queue and reconnects with the **server copy winning** (a fresh `room_state` also covers changes of ours the server took before the downgrade; refusals of messages still in flight arrive on the old, ignored socket), with the polite notice "You can now only view this canvas." (plus "Your unsaved text was discarded." when a text edit was open). An upgrade only sets the role ("You can now edit this canvas."). A role found changed in a later `room_state` (reconnect) gets the same notice. Server side, `RoomManager.changeRole(canvasId, userId, role)` sets the role on every connection of that user and sends `role_changed` (checked against the shared schema): only `EDITOR` or `VIEWER`, never for an OWNER, a no-op for an unchanged role or a user not in the room, and it never throws for a closed connection. The `elements_update` check reads the connection's role when the message is handled, so an edit queued behind other messages after the downgrade is refused. Task 4.5 calls it from `/internal/members-changed`.
- **Sending:** pending changes are flushed at most every 50 ms, in messages of at most 200 elements and about 450 KB (`chunkElements`; one oversized element goes alone, still under 512 KB: the largest valid element, an image at the 500,000-character `src` maximum, is about 500.4 KB, a frame of about 500.5 KB). Checked end to end by `convergence/images.e2e.test.ts` (in `pnpm test`). It uses the real store, `WsAdapter` and server:
  - client A sends a maximum-size image with three shapes in one flush;
  - the image goes alone, every frame is under 512 KB, and the server saves everything;
  - client B receives the image byte for byte;
  - a new server on the same store restores it in `room_state`. At flush time each pending copy is checked against the store: if a newer copy (a remote update) is there, the stale one is not sent. Nothing is sent before `room_state`; the queue is also flushed on `pagehide` and when the tab is hidden (no `sendBeacon`).

### 6.8 Internal endpoints (HTTP server to WS server)

A small HTTP listener (`internal/internal-server.ts`) on `WS_INTERNAL_HOST:WS_INTERNAL_PORT` (host `127.0.0.1` by default; a non-loopback host logs a warning at startup), protected by the header `x-internal-secret` (compared in constant time: `secretsEqual` hashes both values, then `timingSafeEqual`). Plain `node:http`: `POST` with `application/json` only, the secret checked first (`401`), unknown path or method `404`, other content types `415`, bodies over 4 KB `413`, schema failures `400` (the bodies are `internalMembersChangedSchema` and `internalCanvasDeletedSchema` in `common`: `role` is `EDITOR` or `VIEWER`, exactly one of `role` or `removed: true`), at most 8 requests at once (`503`), generic JSON error bodies, no CORS headers, WebSocket upgrades dropped. It logs ids only (never the body, headers or secret).

| Endpoint                         | Body                                  | Effect                                                                                   |
| -------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------- |
| `POST /internal/members-changed` | `{canvasId, userId, role?, removed?}` | Role change sends `role_changed`. Removal sends `error REMOVED`, then closes with `4403` |
| `POST /internal/canvas-deleted`  | `{canvasId}`                          | Closes all clients with `4404` and drops the room without saving                         |

The HTTP server calls these after its database change commits (`lib/ws-notifier.ts`: 2 s timeout, never awaited by the route, failures logged by path, ids and status or error name only, never the secret). **The database is the truth at join; the notifier is an optimization**: a lost call never grants access, because every join re-reads `CanvasMember`. Also:

- No request changes an OWNER: the schema refuses `role: OWNER` and the rooms skip OWNER connections for a role change or a removal.
- After a removal the room ignores role changes for that user (stale or racing the close) until they join again.
- `canvas-deleted` closes the room's clients with `4404` and drops the room without a flush.
- **Re-check:** every 5 minutes (`MEMBERSHIP_RECHECK_MS`) each room compares its connected users with the database: a membership that is gone closes their connections (`REMOVED`, `4403`), a different role is applied as a `role_changed`. This covers lost notifications. A failed query is logged and retried next round.
- Dev check: `scripts/smoke.ts` also removes a connected member and expects `4403` within about 1 s, then a refused reconnect (`4404`).

Replace with Redis pub/sub when scaling out.

## 7. Frontend (Next.js)

### 7.1 Routes

| Route                | Purpose                                                       | Access    |
| -------------------- | ------------------------------------------------------------- | --------- |
| `/`                  | Landing page (static; see below)                              | Public    |
| `/draw`              | Guest canvas (local only, no AI)                              | Public    |
| `/privacy`           | Plain-language privacy page (static; see below)               | Public    |
| `/signin`, `/signup` | Auth screens                                                  | Public    |
| `/dashboard`         | List, search, create, rename, delete and leave canvases       | Signed in |
| `/settings`          | Profile (read-only), theme, sign out                          | Signed in |
| `/canvas/[id]`       | Collaborative editor with AI panel                            | Signed in |
| `/join/[token]`      | Calls `POST /share/:token/join`, then redirects to the canvas | Signed in |

Landing page (`app/page.tsx`, `features/landing/`, UI task U3.1): statically prerendered; it never loads the session, the editor or Konva (only `LandingNav` is a client component: skip link, section anchor links that fold into a Menu under 720 px, ThemeToggle, Sign in, Start drawing). Sections: hero (the only h1, "Start drawing" -> `/draw`, "Create free account" -> `/signup`), hero diagram, six feature cards, three steps, a collaboration teaser with CSS-only cursors (presence colors, transform-only, static with reduced motion, `aria-hidden`), a call to action band and a footer. The hero diagram is `public/landing/hero.svg` (an SVG exported from the app, always light), read at build time for its size; dark theme applies the canvas look `invert(0.93) hue-rotate(180deg)` to the image; without the file a placeholder card keeps the layout. All text is in `features/landing/lib/copy.ts`. Metadata: title, description, Open Graph and Twitter (`summary`); no `og:image` until the public site URL is known (TODO(hosting)); `theme-color` is kept by `ThemeProvider` at runtime.

Privacy page (`app/privacy/page.tsx`, `PrivacyContent`, UI task U3.2): static, public and outside the proxy matcher, with the landing nav (its section links are `/#features` and `/#how-it-works`) and footer (which links to it). Sections: guests, account and canvases, sharing, AI (Gemini), cookies, technical logs. All text is in `features/landing/lib/privacy-copy.ts` with `PRIVACY_LAST_UPDATED`; every claim is checked against the code and must change with it (open TODOs: account deletion 6.1, follow-ups 5.8, Gemini tier, contact and log retention before launch).

Join page (`components/join/JoinPage.tsx`, task 4.3): before any network call it calls `history.replaceState` to `/join`, keeping the token only in memory (never `localStorage` or `sessionStorage`); on success `router.replace('/canvas/<id>')` replaces that same history entry, so Back never returns to a page that retries the token. `/join` alone redirects to the dashboard. `INVALID_LINK` shows a friendly page with a link to the dashboard; other failures offer Retry; a 401 puts the token back for the single sign-in redirect (`next=/join/<token>`). The proxy sends `Referrer-Policy: no-referrer` on `/join/*`, `/signin` and `/signup` (their `next` can hold the token), the page sets the same `referrer` metadata, and the join fetch uses `referrerPolicy: "no-referrer"`. `next dev` prints request paths (including `/join/<token>`) to the terminal; see the README.

Share dialog (`components/canvas/ShareDialog.tsx`): opened from the "Share" button in the canvas header (shown to the OWNER only; the server checks again, and a 403 or 404 shows "Only the owner of this canvas can manage share links."). One row per role with a switch (on creates, off revokes), an expiry choice (never, 1, 7 or 30 days) used when creating or resetting, the link in a read-only field that selects itself on focus, a Copy button (polite live region "Copied", a visible message if the clipboard fails), "Reset link", the expiry date, a warning that the edit link gives edit access to the whole canvas, and the note "People who already joined keep access until you remove them."
**Look (U6.4):** built from the primitives: the shared `Switch` per role (disabled while its request is pending), a `Select` with a visible label for the expiry, `Button`s for Copy, Reset link and Done; the read-only URL field keeps select-on-focus and uses tokens. The members list (`MembersList`, also in `MembersDialog` for non-owners) uses `Avatar` (presence colors, decorative next to the name), a `Select` with the visually hidden label "Role for <name>", a `Badge` for roles that cannot be edited, and `Button`s for Remove (confirm names the person, danger button), Leave canvas, Cancel and Retry. Behavior, texts and live regions are unchanged (optimistic with rollback).

Route protection is `apps/web/proxy.ts` (Next.js 16 renamed `middleware` to `proxy`; it runs on the Node.js runtime). It is for UX only; the API server enforces everything.

- It only checks that the `token` cookie exists and never calls the API. The matcher lists only `/dashboard`, `/settings`, `/canvas`, `/join` (and below), `/signin` and `/signup`, so `/`, `/draw`, `_next` and static files never run it. Rules are in `lib/auth/route-rules.ts`.
- No cookie on a protected route: redirect to `/signin?next=<path and query, URL-encoded>`. A cookie on `/signin` or `/signup`: redirect to `/dashboard`. Pages it lets through get `Cache-Control: no-store`.
- After sign-in or sign-up the app goes to `next` only if `safeNextPath` accepts it (a same-origin path starting with a single `/`; no `//`, backslashes, control characters, percent-encoded escapes, values over 2,048 characters, or `/signin` / `/signup`), otherwise `/dashboard`. It is applied on the server page and again right before `router.replace`.
- **App shell** (UI task U5.1): `/dashboard` sits in the route group `app/(app)/(shell)/` (URL unchanged), whose layout adds a top bar: the logo (links to `/dashboard`) and `UserMenu` (Avatar and the name through `sanitizeDisplayName`, only the Avatar under 640 px; Dashboard, Settings, a Theme row of `menuitemradio` items that keeps the menu open, Sign out). The editor and join pages are outside the group. Sign out: `SessionProvider.signOut()` calls `POST /auth/signout` once at a time and returns `ok` (session cleared, `router.replace("/signin")`), `network` or `failed` (an error toast, still signed in) or `rejected` (a 401: `rejectSession()`, the loop guard). `UserMenu` takes an optional `beforeSignOut` (true = unsaved changes; the editor will pass `signOutNeedsConfirm(status, hasUnsavedChanges)`, the `beforeunload` rule) and then asks "You have changes that are not saved yet. Sign out anyway?" first. The sign-out rules live in `useSignOut` (`features/shell/hooks/use-sign-out.ts`), shared with the settings page.
- **Settings** (UI task U5.3, `features/settings`, in the same shell): three cards. Profile shows the Avatar, the name through `sanitizeDisplayName` and the email under "Signed in as" as plain text (both wrap, never in the title or a log). Appearance is the segmented `ThemeToggle` (the `theme` cookie). Session has a Sign out button with the same rules as the menu (no `beforeSignOut`: nothing unsaved there). No account deletion yet: Phase 6.1 adds a Danger zone card.
- **Dashboard** (UI task U5.2, `features/dashboard`): everything works on the list `GET /canvases` returned (at most `CANVAS_LIST_LIMIT` = 200; at exactly 200 a line says "Showing your 200 most recent canvases. Search covers these only."). Search (titles, case-insensitive), All / Owned by me / Shared with me (a radio group filtering by role) and sort (Last edited, Name A to Z) live in memory only; grid or list is the plain cookie `dashboard-view` (never localStorage). A polite status line gives the result count after a 300 ms pause. Cards and rows: thumbnail on the always-light `--paper` tokens, title link stretched over the card, "Edited ...", a role Badge for Editor and Viewer, an options Menu outside the link (owners: Rename, Delete; others: Leave canvas through `DELETE /canvases/:id/members/<own id>`, a 404 also removes the card). Delete and Leave wait for the server; afterwards focus moves to the next card, else the previous one, else New canvas. States: skeletons, error with Retry, no canvases, no search results, nothing owned, "No shared canvases yet. Open a share link to join one."
- The session (`SessionProvider`, GET `/auth/me` once) is loaded only in `app/(app)/layout.tsx`, never on `/` or `/draw`. The user is kept in memory only, never in `localStorage`. A page restored from the back/forward cache re-checks the session. Signed-in content renders only after `/auth/me` succeeds.
- Loop guard: a 401 from `/auth/me` on a signed-in page means the cookie the proxy saw is stale. The server clears it (5.2); the client also calls `/auth/signout` once and redirects to `/signin` at most once per page load (`lib/auth/session-guard.ts`). The loop guard adds `&reason=expired` (`signinUrl(path, { expired: true })`; the proxy never does): the sign-in page shows "Your session expired. Please sign in again." (`role=status`) only for that exact value, then removes `reason` from the URL with `history.replaceState` (`next` stays). The sign-in/sign-up switch link keeps `next` (through `safeNextPath`) and never carries `reason`.
- TODO(hosting): the proxy can see the cookie only because the API and the web app share a host in development (`localhost`; cookies ignore ports). If production puts them on different hosts, the API's host-only cookie never reaches the web origin and every protected page redirects to `/signin`. Fix then: serve the API under the web origin (a Next.js rewrite of `/api/v1/*`, which also makes the cookie first-party), or set a cookie `Domain` shared by both hosts.

### 7.2 Client state and sync

- **Zustand store** holds: `elements` (Map by id), `selectedIds`, `tool`, `viewport {x, y, scale}`, `draft` (element being drawn), `activeIds` (elements being dragged or edited locally), `currentStyle` (style for newly drawn elements), history stacks, and presence (`collaborators`: user id -> `{name, color}`, filled by the `WsAdapter` through `SyncSink.setCollaborators`). Tool names come from one constant, `TOOLS`.
- **Style panel** (left side): shown when something is selected or a draw tool is active. Fields show only where they apply to the selection (or the tool's type); font controls show for text elements and shapes or arrows holding text. With a selection, a change goes to every selected element in one `commit` (only the ones that change) **and** sets that field of `currentStyle`; with no selection it only sets `currentStyle`, which new elements use. Fields where the selection differs show "Mixed" with no option checked. The opacity slider commits at most every 50 ms while moving and once more at the end (pointerup, pointercancel, blur, or a keyboard change). Palette, widths (1, 2, 4), font sizes (16, 20, 28, 36) and fonts (Sans, Serif, Mono) live in `apps/web/features/editor/lib/style-options.ts`. **Look (U6.2):** a floating card on the left (`StylePanel`), below the main menu row and above the zoom/undo pill, with its own scroll on short windows. Sections, each a `PanelSection`: Stroke (color), Background (color), Stroke width and Stroke style (icon `SegmentedControl`s), Corners (rectangles: Sharp, Rounded, Pill) and Arrowheads (arrows: Start and End, each None, Arrow, Triangle) as icon `SegmentedControl`s (U6.3, 3.1), Opacity (slider with value), Text (font family, size, align), and, with a selection only, Layers (front, forward, backward, back: `reorderSelected`) and Actions (duplicate, delete, group, ungroup: the same store actions as the shortcuts; tooltips show the key from `SHORTCUTS` or none; Group and Ungroup are disabled when they cannot act, `canGroup` / `canUngroup`; Delete is refused while the store is busy, like the shortcut). Color swatches are a radiogroup drawn with `themeColor` for the current theme, while the stored and compared value stays the original (`isColorChecked`: trimmed, case-insensitive, `#abc` = `#aabbcc`, transparent only equals transparent; a stored color outside the palette shows as an extra checked swatch). "More colors" opens a `Popover` with a custom hex input: only `#rgb` or `#rrggbb` (`parseCustomColor`, then the `applyStyle` rules), stored lowercase `#rrggbb`, applied through `applyStylePatch` (one commit, sets `currentStyle`); Escape in the popover closes only the popover. A header button collapses the card to a small handle; the flag is component state in `StylePanel` (mounted for editors even while hidden), so it survives selection changes and resets on reload. The panel reads one flat, shallow-compared `stylePanelView`, so commits that change no style value do not re-render it.
- **`commit(changed)`** bumps every element that is already in the store relative to the **stored** version (a stale input copy cannot lower it), stores new elements as created (`version: 1`), writes a new `Map` to the store, then calls `adapter.sendElements` with the stored versions. Deleted elements stay in the Map as tombstones.
- A **SyncAdapter** interface hides where changes go: `LocalAdapter` (guest: autosave to `localStorage`, no network) and `WsAdapter` (signed in: sends `elements_update` and `cursor_move`, applies remote messages, exposes a status of `connecting`, `saving`, `saved` or `offline`). **Cursors:** the canvas sends its pointer through the store's `sendCursor` (scene point, or null on pointerleave, window blur or a touch lift) straight to the adapter, never through `commit`, history or the element queue. Moves count over the canvas, also while drawing or dragging (pointer capture), not over overlay UI; a wheel pan or zoom re-sends the last pointer position. The `WsAdapter` sends at most one `cursor_move` per 50 ms (first at once, then the latest point) and only while joined; `LocalAdapter` does nothing. The laser pointer (8.5 item 8) rides on the same messages: the store's `sendCursor(point)` calls `adapter.sendCursor(point, laser)` with the store's `laserActive` (set only by the laser tool, never with a leave), and a change of `laserActive` re-sends the last pointer. A change of the flag is a stroke boundary, so the adapter sends it at once (`Throttle.runNow`: a pending point is dropped and the 50 ms interval starts again from it); a `cursor_leave` or a dropped connection resets it. Incoming `cursor_update` goes through a per-frame `CursorBatcher` into the store's `remoteCursors` (`userId -> {x, y, lastSeen, stale, laser?}`; `laser` is present, `true`, only on a cursor that carried it), apart from `elements`, so cursor traffic never re-renders the scene layer. `cursor_left` and `user_left` remove a cursor at once, a dropped connection clears them all. A cursor silent for 10 s fades out (300 ms, instant with `prefers-reduced-motion`) and is then removed by `createCursorSweeper`, whose interval runs only while cursors exist and stops on unmount. Names are drawn sanitized (`sanitizeDisplayName`: no control characters or bidi overrides).
- Interface: `load(): Promise<CanvasElement[]>`, `sendElements(elements)`, `status`, `subscribeStatus(listener)`, `dispose()` (flushes pending work), and optional `attach(sink)`: the store as a `SyncSink` (`applyRemoteElements`, `getElements`, `replaceElements`, `setRole`), so an adapter can apply remote changes but never commit.
- **WsAdapter** (`lib/sync/ws-adapter.ts`, the only code that talks to the WebSocket; LLD 6.7 for the rules): `load()` resolves with the first `room_state` (the live room is the source of truth). The editor store is created with `waitForLoad`: commits are ignored and the canvas is not mounted until that first scene is hydrated, so an empty local scene can never be drawn on and sent over the server copy. `load()` after `dispose()` connects again (React StrictMode mounts twice): a ticket fetched for a disposed connection is dropped, so only one socket is ever live. `dispose()` sends what is queued, closes with 1000 and cancels every timer. The page warns on `beforeunload` while the status is `saving` or `offline` with unconfirmed changes.
- **/canvas/[id]** (`components/canvas/`): GET `/canvases/:id` first (404 -> not found panel, 401 -> sign in, other errors -> Retry; panels use the `Button` primitive), then the editor on a WsAdapter with a header (top right: back to dashboard, title, status label with `role=status`; "Saving…" only after 500 ms, "All changes saved", "Offline - changes will sync when you reconnect").
- **Header and main menu (UI task U6.4):** the header is a floating pill at the top right (`CanvasHeader`): an icon link back to the dashboard, the title (truncates; no rename), `SaveStatus` (a dot plus the text; the dot follows the **delayed** status from `createDelayedStatus` via `saveStatusTone`: saved green, saving amber, offline and connecting gray; the dot is `aria-hidden`, the text is the header's only `role=status` region), `PresenceList` (not a live region), a "View only" `Badge` for viewers, the AI toggle, and Share (owner) or Members (others). Every control keeps canvas focus on a mouse press. At 390 px the title truncates and nothing overflows sideways (the phone layout is U6.6). **Main menu** (top left, `MainMenu` on the `Menu` primitive, entries from the pure `mainMenuEntries`): Open file and Insert image (editors only), Save to file (JSON), Export image, Copy as PNG (disabled on an empty canvas), the Theme row (`themeMenuEntry`, `menuitemradio` items shared with the user menu), then for signed-in users Back to dashboard, Settings and Sign out, for guests Sign in and Sign up. Shortcut hints come from `SHORTCUTS` (`shortcutKeysFor`). Actions run synchronously inside the click (`runMenuSelection`: close, then the action in the same tick), so Open file and Insert image call `input.click()` within the gesture (the hidden inputs live outside the menu content) and Copy as PNG keeps the order of section 9. Actions that read the scene save an open text edit first; Sign out saves it before its unsaved-changes check (`signOutNeedsConfirm(adapter.status, adapter.hasUnsavedChanges())`, the beforeunload rule; confirm in a `Modal` with a danger button). After mouse use focus stays on the canvas (Space pans, Ctrl/Cmd+C/V work); a keyboard close returns it to the menu button. The account entries reach the editor through one prop (`EditorLoader account`), built by `useAccountMenu` (`features/shell`) in `CanvasSession`.
- **Guest header (/draw, U6.4):** `GuestHeader` at the top right: `SaveStatus` "Saved in this browser" (green), or "Could not save in this browser" (amber text and dot, still `role=status`) when the LocalAdapter is offline (localStorage cannot be written), the "Sign in to use AI" link and a Sign in button, in place of Share and presence. When the write fails because the quota is used up (`QuotaExceededError`), a toast also says "Browser storage is full. Sign in to save bigger canvases or remove an image." (`subscribeStorageFull`: once, then not again until a save succeeds). The guest path never imports session, auth or shell code (`guest-isolation.test.ts`). The role from `room_state` and `role_changed` goes into the store (`role`, `canEdit`); the header shows the store role once it is there (`effectiveRole`: the page's GET role is only a placeholder before the first `room_state`, and can never override it). `/draw` stays on `LocalAdapter`.
- **Phone layout (UI task U6.6):** under 768 px (`COMPACT_MAX_WIDTH` = 767 in `shared/ui/lib/media-query.ts`; `useCompactLayout()` reads it with `useSyncExternalStore`, so there is no flash; the CSS modules repeat the number and `compact-breakpoint.test.ts` fails on a mismatch) the floating chrome rearranges, and the canvas container is never touched (it fills the page; the chrome are siblings), so wheel, pointer capture and the text overlay behave as on desktop. The toolbar is a pill at the bottom that scrolls sideways (`scrollLeftToReveal` keeps the active tool in view); the zoom and undo cluster sits above it; the header shrinks (the title truncates first, presence is you plus "+N", AI and Share are 44 px icon buttons whose text stays in the DOM as the accessible name, a saved status is only its dot with a title and the text kept for screen readers); the `?` button is hidden (a phone has no keyboard; the menu item remains). The style panel is a bottom sheet (same `StyleSections`) opened by a round button above the toolbar: no scrim, the canvas stays usable, it covers the toolbar and cluster while open, and it closes on Close, on selection loss and on Escape (`useSheetEscape`: a capture listener closes the sheet first and leaves the selection; a text field, popover, menu, dialog or canvas gesture keeps its own Escape). Controls are at least 44 px. Layout variables on `.root` of `Editor.module.css` (`--ed-top/right/bottom/left`: 16 px or the safe-area inset, `--stack-bottom`) place everything, and `--toast-bottom` is set on `<html>` while the editor is shown (`html:has(.root)`: the toast area lives in the root layout, outside the editor); the editor routes `/draw` and `/canvas/[id]` (only those) export `viewport-fit=cover`. The desktop style panel's `max-height` comes from the viewport and its body scrolls. Known gap: between 768 and about 1010 px the centered desktop toolbar and the header overlap. Controls still under 44 px under 768 px are the shared `Menu` items (32 px, theme radios 28 px) and the `Modal` dialogs (Export, Share, shortcuts: buttons 32 to 36 px, small radios).
- **AI panel** (`components/canvas/AiPanel.tsx`, rules in `lib/ai/ai-panel.ts`, task 5.5): an "AI" button in the header toggles a floating card (closed by default; closing hides it with CSS and keeps it mounted, so a request in flight and its result survive). Shown only when the **store** role is OWNER or EDITOR, never from the page's GET role; a downgrade to VIEWER unmounts it and drops anything in flight. One request at a time ("Generating...", double submit ignored), Ctrl/Cmd+Enter sends, and the textarea is a typing target, so canvas shortcuts never fire from it. The prompt lives only in component state (cleared on success, kept after an error) and, for Retry, in a ref: never in the store, `localStorage` or a log. Usage ("12 of 15 left") comes from `GET /ai/usage` on mount, from the generate response on success, and is fetched again after every error. `DAILY_LIMIT_REACHED` sets the limit state from its details and shows "You have reached your daily limit. Resets at HH:MM." with the textarea and Send disabled; while limited, usage is fetched again at `resetsAt` and when the tab becomes visible. AI_FAILED, AI_BUSY and network errors offer Retry, which resends the last prompt. The result stays in memory and `onGenerated(elements)` is called once (task 5.6 inserts them). Guests on `/draw` only see "Sign in to use AI", and no AI request is made.

- **Toasts (UI task U8):** one toast area, `ToastViewport` in the root layout: fixed at the bottom center (`--toast-bottom`, above the phone toolbar and zoom cluster in the editor), above dialogs (`--z-toast`). Every `StatusMessage` (same API: `status`, `onDismiss`) only pushes to the shared pure queue (`toast-queue.ts`: one visible toast, at most 3 waiting, a source has at most one toast); the viewport shows the first and runs its timer (success and info 2.5 s, error 6 s; errors have Dismiss). Tones: success, info (neutral: `ConflictNotice`, `ReadOnlyHint` "View only", the collaboration info notices) and error. The polite `role="status"` region is always mounted; a toast that times out with nothing after it fades out as an `aria-hidden` copy outside the region, so it is never announced twice. The area takes no pointer events; toasts do and carry `data-ui-overlay`; nothing in it takes focus on a mouse click. The texts and the rules (ReadOnlyHint at most every 3 s, one conflict notice per gesture) are unchanged.
- **Loading, offline, errors (U8):** `CanvasLoading` (full viewport in `--bg-canvas`, spinner, "Loading canvas…") is shown while `/canvas/[id]` fetches the canvas, while the editor code loads (`dynamic` `loading`) and until the first scene load, so dark theme never flashes white. An offline signed-in canvas shows its unchanged status text as a warning pill with an icon on its own row under the header (all widths: in the header the sentence would reach the toolbar). `not-found`, `error` and `global-error` show the logo, one sentence and a way back; never the message or stack, at most Next's digest as "Reference"; nothing is logged (Phase 6 adds reporting). `global-error` brings its own `<html>`, the theme script (Phase 6 CSP: same hash or nonce as the layout's) and `globals.css`.
- **Motion (U8):** menus, popovers and tooltips fade and slide 8 px from the trigger side with a slight scale (`--duration-base`, tooltips `--duration-fast`), only after they are placed (`data-side`); placement measures layout sizes (`layoutSize`), so the transform never moves them, and `left`/`top` place them. Dialogs: the panel only fades and rises 12 px (never the backdrop or the focus-trap elements). Toasts fade in, and fade out only when nothing replaces them. Buttons and icon buttons scale to 0.97 while pressed (120 ms). Opening only; nothing on the canvas animates; with reduced motion every one of these is off (`reduced-motion.test.ts`).
- **Icons (U8):** favicons `/icons/light.svg` and `/icons/dark.svg` by `prefers-color-scheme`, a 180 px apple-touch-icon (`app/apple-icon.tsx`, light, built at build time), `theme-color` per scheme in `viewport`; `ThemeProvider` sets every `theme-color` meta to the applied theme's `--bg-app`. The colours are copies of tokens.css in `shared/brand-icons.ts` (`brand-icons.test.ts`).

### 7.3 Read-only viewers (PRD COL-2, task 4.4)

The server refuses viewer edits (6.6); the client never offers one.

- **Store:** `setRole` sets `role` and `canEdit` (`canEditRole`: OWNER, EDITOR and guests with role `null` edit; VIEWER does not) in the same update, so they never disagree. For a viewer `commit()` returns without changing anything or sending, and every action that changes elements does nothing: delete, paste, cut, duplicate and Alt-drag, group and ungroup, layer order, style changes, text editing (a double-click opens no editor), import (Replace and Add return `readOnly`), image insert (`insertImages` and `canInsertImages` return `readOnly`; a drop or paste shows the "View only" hint), eraser, drawing, move, transform, endpoint edit, undo and redo. `selectTool` / `lockTool` accept only `selection`, `hand` and `laser` (`VIEWER_TOOLS`; the laser pointer changes nothing, 8.5 item 8). A test lists every store action as "edit" or "read-only" and fails on an unclassified one. The first-load rule (`waitForLoad`) still applies before any role.
- **Downgrade to VIEWER:** `setRole` drops any draft, move, transform, endpoint edit, eraser drag, history group and open text edit (discarded, reported for the notice) without committing, clears `activeIds` and puts a draw tool back to select. The Transformer, unmounted mid-transform, restores its nodes. The thumbnail uploader drops its pending upload (`cancelPending`). An upgrade brings the tools back.
- **Viewers can:** pan, zoom, select (outline only: the Transformer and endpoint handles are never mounted), point with the laser pointer (`K`), copy (Ctrl/Cmd+C), see presence and cursors, and export (PNG, SVG, Copy as PNG, the export dialog) and **save to file (JSON): by design in v1**, they can already see the whole scene. Open file and Insert image are hidden and Ctrl/Cmd+O ignored. A remote deletion still clears their selection (for everyone).
- **UI** (`lib/canvas/read-only-ui.ts`): the toolbar renders only select, hand and laser (the others are not in the DOM, so not focusable); no style panel (there are no undo or redo buttons); the cursor is only `default`, `grab`, `grabbing` or, with the laser, `crosshair`; a "View only" `Badge` in the header; the main menu hides Open file and Insert image (Save, Export and Copy as PNG stay). `shortcutAllowed(action, canEdit)` keeps select, hand, laser, Escape, Space, copy and save for viewers; any other editing shortcut, and cut or paste (stopped at keydown, and refused in the clipboard events without touching the clipboard), shows a polite "View only" hint at most every 3 s (`noteReadOnly`).
- **LocalAdapter** stores `{ version: 1, elements }` under `excalclone:guest-scene`. Load validates each element with `canvasElementSchema` and ignores invalid data. Autosave is debounced by 500 ms and also runs at once on `visibilitychange` (hidden), `pagehide` and `dispose()`. Tombstones are not saved locally, since a guest scene never syncs. If storage cannot be written, the status is `offline`.
- The editor never talks to the WebSocket directly. It calls `commit(changedElements)`, which updates the store, pushes history, and hands the changes to the adapter.
- **Remote and batch updates** go through a `FrameBatcher` (`lib/sync/frame-batcher.ts`: one copy per id, the one `shouldAccept` prefers) into the store's `applyRemoteElements` at most once per animation frame: winners are stored as given (no bump, no history, not sent back) in one store update, and elements in `activeIds` are skipped. The WsAdapter feeds it. Remote updates never call `commit`, never recompute bound arrows, never push history and are never sent back.

### 7.4 Theme, chrome and accessibility (UI track, `docs/UI-PLAN.md`)

- **Theme:** the preference (light, dark or system) is the cookie `theme`, never localStorage. The root layout reads it on the server and an inline script resolves `system` before paint, so there is no flash; `ThemeProvider` (`shared/ui`) applies `data-theme` on `<html>`, follows the system setting while on `system`, and keeps every `theme-color` meta in step. UI colors come only from the CSS variables in `shared/styles/tokens.css` (light and dark sets); code that draws the canvas takes its colors from `getCanvasTheme(theme)` (`shared/theme.ts`, values in 8.2). The toggle is the segmented `ThemeToggle` (landing, auth, settings) and the Theme `menuitemradio` row (user menu, editor main menu).
- **Chrome:** every screen is built from the primitives in `shared/ui/` (Button, IconButton with a required `aria-label`, Tooltip, Menu, Popover, Modal, TextField, Select, Switch, SegmentedControl, Badge, Avatar, Spinner, Skeleton, SaveStatus, ToastViewport, ErrorScreen). Editor chrome floats over the canvas (`data-ui-overlay`, explicit `--z-*` layers), described in 7.2 (header, main menu, style panel, phone layout, toasts, motion).
- **Accessibility (U9):** `eslint-plugin-jsx-a11y` (flat `recommended`) runs in the shared Next.js ESLint config; any disable is line-level with a reason. Public pages have a banner, a `main`, navigation and a footer landmark and one `h1`; the editor screen (`/draw`, `/canvas/[id]`) is one `main` labelled "Drawing canvas". Tab order follows the screen: in the editor the main menu (top left), the toolbar, the header (top right), then the zoom, undo and help controls (the header is rendered after the toolbar in the DOM for this). `Modal` traps focus, closes on Escape and returns focus to its opener; menus and popovers return focus to their trigger after keyboard use; the AI panel is non-modal and returns focus to the AI button when closed from the keyboard. Focus rings use `--focus-ring`. Contrast is checked by unit tests: token pairs in both themes (`tokens.test.ts`), canvas selection, handles, binding highlight and the laser trail at least 3:1 on both canvas backgrounds and cursor label text at least 4.5:1 on its tag (`theme.test.ts`). Open: 4 of the 10 presence colours (red, grape, violet, gray) are under 3:1 on the dark canvas `#121212` and the dark cursor outline equals the background, so those cursors are faint in dark mode (label text stays readable).

## 8. Konva Rendering Approach

### 8.1 Principle

Element data is the single source of truth. Konva nodes are derived from it and never hold state of their own. This keeps sync, export, history and AI generation independent of Konva.

Konva needs the browser canvas, so the editor component is loaded with `dynamic(() => import('./Editor'), { ssr: false })` from a small Client Component (`EditorLoader`), because `ssr: false` only works in Client Components. No `canvas` alias is needed: in Konva 10 (`konva` 10.8.0, `react-konva` 19.2.7) `canvas` is an optional peer and the Node backends are separate entry points that the browser build never imports. Next 16 builds with Turbopack and fails on a `webpack` config, so an alias, if ever needed, goes in `turbopack.resolveAlias`.

### 8.2 Layers

| Layer             | Contains                                                | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scene layer       | Committed elements inside the viewport (culled, 8.8)    | `listening={false}` (no hit graph; selection is geometry hit-testing). Each element subscribes to its own data and re-renders only if its `id`, `version` or `versionNonce` (or its move offset, preview, `hideText`, `faded`) changed                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Interaction layer | The `draft` element, the Transformer, the selection box | Redrawn on every pointer move without touching the scene layer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Overlay layer     | Laser trails, remote cursors, snap guides               | `listening={false}` so it never steals events. Rendered by `Canvas` (layer name `overlay`). Laser trails (`LaserTrails`, 8.5 item 8): one custom `Shape` under the cursors, drawn from the trails object (never the store; other users' trails are fed into it from `remoteCursors` and drawn in their presence color) and redrawn once per animation frame only while a trail is visible. Remote cursors (`RemoteCursors`): an arrow in the user's color with a name label (text color from `readableTextColor`), scaled by `1 / zoom` so they keep their size on screen; only users in `collaborators` and inside the view are drawn (no edge indicators), no smoothing |

The dot grid is a CSS background on the container (scaled with zoom), not Konva nodes.

**Per-theme canvas values** (`getCanvasTheme`, `shared/theme.ts`; the background and grid dot equal `--bg-canvas` and `--canvas-grid-dot` in tokens.css, checked by `theme.test.ts`):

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

Element colors are data: renderers map them only at draw time with `themeColor(color, theme)` from `RenderThemeContext` (default light); image pixels are never recolored. Exports and thumbnails always render light (9).

### 8.3 Viewport and coordinates

- The Stage is not draggable. Pan and zoom write `viewport` to the store, and the Stage reads `x`, `y`, `scaleX`, `scaleY` from it.
- `screenToScene(p) = ((p.x - vp.x) / vp.scale, (p.y - vp.y) / vp.scale)`. All element data and WebSocket cursor positions use scene coordinates.
- Zoom keeps the point under the pointer fixed: `newX = pointer.x - sceneX * newScale`. Scale is clamped to 0.1 to 10.
- Pan: Space plus drag, middle mouse, or the hand tool (`H`; `V` returns to selection). Wheel zooms with Ctrl or Cmd, otherwise pans (Shift + wheel pans horizontally).
- All pointer positions used for zoom and pan are **container-relative**: `clientX - rect.left`, `clientY - rect.top` with `rect = container.getBoundingClientRect()`.
- Ctrl/Cmd + wheel (and trackpad pinch) zooms by `exp(-deltaY * 0.002)` with `deltaY` capped at ±100, about 1.22x per mouse notch. The wheel listener is non-passive so the browser never zooms or scrolls the page.
- Zoom controls (bottom-left): `−`, a percentage label that resets to 100% (tooltip "Reset zoom"), and `+`. Buttons step in 10% increments (`stepZoom`) around the container center and disable at the limits. Clicking them does not leave focus on the button, so Space cannot press it again. Tool shortcuts never fire with Ctrl, Cmd or Alt held (Ctrl/Cmd+V is paste).
- The CSS dot grid uses a 20 unit scene spacing; when dots would be closer than 8 px on screen the spacing doubles.
- The Stage size follows the container through a `ResizeObserver` (window resize included). In development, the Next.js indicator is moved to the bottom-right so it does not cover the zoom controls.

### 8.4 Element to Konva mapping

Each element is a `Konva.Group` placed at the box center with `offsetX = width/2`, `offsetY = height/2` and `rotation = angle`, so rotation works around the center.

| Element   | Konva nodes inside the group                                                                                                                                                                                                           |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| rectangle | `Rect` (cornerRadius from `roundness`) plus optional `Text`                                                                                                                                                                            |
| ellipse   | `Ellipse` (radii from width and height) plus optional `Text`                                                                                                                                                                           |
| diamond   | closed `Line` through the 4 edge midpoints plus optional `Text`                                                                                                                                                                        |
| line      | `Line` from `points`                                                                                                                                                                                                                   |
| arrow     | `Arrow` or `Line` plus arrowhead shapes, optional label `Text` at the midpoint                                                                                                                                                         |
| freedraw  | `Line` from `points` with `tension: 0.4`, round caps and joins                                                                                                                                                                         |
| text      | `Text` with `wrap: 'none'`                                                                                                                                                                                                             |
| image     | `Image` from the decoded bitmap in `imageCache` (8.10), stretched to the box (no stroke, only `opacity`); a placeholder `Rect` while decoding; crossed out when the `src` fails `checkImageDataUri` or does not decode (never fetched) |

Style fields map directly: `stroke`, `fill`, `strokeWidth`, `dash` (dashed `[8, 6]`, dotted `[2, 6]`), `opacity / 100`. Lines and arrows get `hitStrokeWidth: 12` so they are easy to click.

Rendering details:

- Rotation: `angle` (radians) times `180 / π` for Konva's degrees. Opacity is set on the Group so text fades with its shape. The whole scene layer is `listening={false}` (8.8); `groupProps` still sets `listening = !locked`.
- `fillColor: "transparent"` draws no fill, so only the outline is hit (selection may revisit this).
- `cornerRadius` is `roundness`; Konva clamps it to half the shorter side.
- Text uses `strokeColor`, `fontSize` (default 20), `fontFamily` (a font stack from `elements/fonts.ts`, default the Sans stack) and a fixed line height of 1.25 (`TEXT_LINE_HEIGHT`). Text inside a shape is word-wrapped at the width of `getContainerTextBox` (the rectangle minus 8 px padding, or the inscribed rectangle of an ellipse `w·√½` or diamond `w/2`), aligned by `textAlign` (default center) and **centered vertically on the shape's center using its measured height** (`shapeTextLayout`). The Konva `Text` has no fixed height, because Konva drops lines that do not fit a fixed height: text taller than the shape overflows evenly above and below and is **never clipped**. Text elements use `wrap: 'none'` and `textAlign` (default left).
- Arrows are a `Line` plus arrowhead `Line`s from `getArrowheadPoints` (not `Konva.Arrow`, which only draws filled triangles): `"arrow"` is an open chevron, `"triangle"` a closed head filled with the stroke color; size `max(20, 6·strokeWidth)` (20 px at the default widths), ±30°. A missing `startArrowhead` or `endArrowhead` means **no head**; tools set them explicitly (the arrow tool sets `endArrowhead: "arrow"`).
- The arrow label is centered on `getPolylineMidpoint` (halfway along the length), measured with `measureText` (`arrowLabelLayout`), over a rectangle (4 px padding) in the canvas background color of the render theme (`getCanvasTheme(theme).arrowLabelBackground`; export renders light, so `EXPORT_BACKGROUND`), so it cuts the line. A label is only clickable where it overlaps the line (hit-testing has no measurement).
- The scene layer draws elements sorted by `zIndex` (then `id`), skipping tombstones. Elements marked by the eraser are drawn at `ERASE_PREVIEW_OPACITY` (0.3, `theme.ts`) of their opacity (`faded`, part of the memo comparison).

### 8.5 Tools and interaction

A small state machine in the store handles pointer events on the Stage:

1. **Draw tools** (rectangle, ellipse, diamond, line, arrow, freedraw): `pointerdown` creates `draft` at the scene point, `pointermove` updates it (Shift keeps ratio or snaps angle), `pointerup` commits it (`version: 1`) and returns to the selection tool unless the tool is locked.
   - Pointer positions are container-relative and converted with `screenToScene`. Pointer capture keeps a drag working outside the canvas. Pointer-downs that start on UI overlays (elements marked `data-ui-overlay`: toolbar, zoom controls, dev tools) never start a draft, and a pan (Space, middle mouse, hand tool) never draws.
   - The draft is created by `createElement` in `currentStyle` with `zIndex` above everything; rectangles take `roundness` from it; arrows always get both heads explicitly from it (by default no start head and `endArrowhead: "arrow"`), lines no heads. Rectangle, diamond and ellipse use a normalized box (`boxFromDrag`); line and arrow store two points relative to `x, y` with `width`/`height` = the points' bounding box (`linearFromPoints`).
   - Shift keeps rectangles, ellipses and diamonds square and snaps lines and arrows to 15 degrees (`snapAngle`). Pressing or releasing Shift (or Ctrl/Cmd) updates the draft without moving the pointer.
   - **Arrows bind** (LLD 8.6): an arrow started within 10 screen px of a shape outline starts on it, bound; while drawing, the end snaps onto a highlighted outline within 10 screen px and binds (binding beats the Shift snap). Ctrl/Cmd held disables binding. Lines never bind.
   - The draft is rendered in the interaction layer only (unmemoized, since it changes without a new version) and is never sent to the adapter before it is committed.
   - A result under **3 px on screen** (`max(w, h) · scale < 3`) is a click: the draft is discarded and the tool stays active.
   - After a commit an unlocked tool returns to select and the new element becomes the selection; a locked tool stays active and the selection is unchanged. **Exception:** freedraw (and the eraser, item 6) always stay active, like a locked tool, and leave the selection unchanged.
   - Escape, `pointercancel` and window blur cancel the draft. While drawing, only Escape works as a shortcut.
   - **Tool lock:** a toolbar click selects a tool and clears the lock; a double-click selects and locks it; `Q` toggles the lock; Escape returns to select and unlocks. (This is unrelated to locked elements in item 7.)
   - **Shortcuts** (all defined in `apps/web/features/editor/lib/shortcuts.ts` as `SHORTCUTS`): V select, H hand, R rectangle, D diamond, O ellipse, A arrow, L line, P freedraw, T text, E eraser, K laser pointer, Q lock, Escape, Space (hold to pan), `?` shortcuts help. The single-key ones never fire with Ctrl, Cmd or Alt held.
   - **Context menu** (UI task U6.7, `CanvasContextMenu` in `features/workspace`, the `Menu` primitive in point mode): the tools still ignore every non-primary button, so right-click never selects, draws or box-selects; the menu only listens for `contextmenu` on the canvas container (the text editor and overlay controls keep the browser's menu). `contextMenuKind` hit-tests like the select tool: a click over a selected element opens the **selection menu** (Copy, Cut, Paste; Duplicate, Delete; Group, Ungroup; Bring to front, Bring forward, Send backward, Send to back), anywhere else the **canvas menu** (Paste, Export image; there is no select-all action, so no Select all). Viewers get Copy (selection menu) and Export image only; Paste is hidden for viewers and always enabled for editors. It does nothing while the store is busy or the primary button is held (`contextMenuBlocked`); a press outside the text editor ends a text edit first (the existing rule), then the menu opens. Items call the actions the shortcuts and the style panel call (`duplicateSelected`, `deleteSelected`, `groupSelected`, `ungroupSelected`, `reorderSelected`), disabled with `canGroup`/`canUngroup` and while busy, with hints from `SHORTCUTS`. Copy, Cut and Paste use the shared `clipboard-actions.ts` (the same 5 MB, per-element validation, 1,000 element and image limits as the shortcuts) through the async Clipboard API (`read()`, then `readText()`; `writeText()`): a refusal falls back to the in-app copy and says so, a clipboard with nothing usable shows "Nothing to paste". On open the menu itself has focus (no item highlighted; arrows, Home, End, Escape work); it closes on Escape, an item, an outside press, wheel, window blur, resize or a modal opening, and focus then goes to the canvas, never to an overlay control. A second right-click repositions it.
   - **Shortcuts help** (UI task U6.5, `ShortcutsDialog` on the `Modal`): built from `SHORTCUTS` by the pure `shortcutGroups(canEdit)` (`lib/shortcut-groups.ts`): groups Tools, Edit, View and File through the exhaustive `GROUP_OF_ACTION` record, entries filtered by `shortcutAllowed` (a viewer sees V, H, K, Esc, Space, Copy, Save and `?`), rows with the same label merged (Delete and Backspace, both redo keys; a test counts every entry by key combination), plus plain rows for the pointer gestures that are not in `SHORTCUTS` (`GESTURES`: Shift+click, box select, Shift while drawing, double-click to edit text or keep a tool, Alt-drag, Ctrl/Cmd to turn off binding, middle mouse pan, Ctrl/Cmd+wheel zoom, Shift+wheel pan sideways; viewers keep only the ones that change nothing). Keys show as Cmd, Option and Shift symbols on a Mac and Ctrl, Alt and Shift elsewhere (`platformKeys`, `isMacPlatform(navigator.userAgentData?.platform ?? navigator.platform)`); `SHORTCUTS` itself keeps the neutral "Ctrl/Cmd" display (tooltips are unchanged). It opens from `?` (`useHelpShortcut`: matched by `event.key`, Shift is not a guard because most layouts need it; Ctrl, Cmd, Alt, a typing target, an open modal, key repeat and a canvas gesture block it; `preventDefault` only when it acts), from the main menu item "Keyboard shortcuts" and from a bottom-right "?" button. State and focus live in `useShortcutsHelp`: after keyboard use (a click with detail 0, Enter in the menu, the `?` key) focus returns to the opener; after mouse use no overlay control keeps focus (the canvas has it), so Space never presses a button (`restoreFocus`).
2. **Freedraw** (`editing/freedraw.ts` in `common`, `draw-tool.ts`): the draft starts with one point at the press; while drawing, points are relative to that origin.
   - A pointer point closer than **1.5 screen px** (`FREEDRAW_MIN_DISTANCE_PX / scale`) to the previous one is skipped (`shouldAddFreedrawPoint`). A stroke stops collecting after `MAX_FREEDRAW_POINTS` (5,000) raw points. Shift does nothing.
   - On pointerup the path is simplified with Ramer-Douglas-Peucker (`simplifyPoints`, tolerance **1 screen px**, `FREEDRAW_SIMPLIFY_PX / scale`) and normalized (`normalizeFreedraw`: `x, y, width, height` = the points' bounding box, points relative to it), then committed with history (one undo step).
   - **A click draws no dot:** a stroke under 3 px on screen is discarded like any draft.
   - A single selected stroke uses the Transformer; `elementFromNodeTransform` scales its points, so the data matches what is drawn.
3. **Select tool:** click uses **geometry hit-testing** (`pointInElement` in `common`), not Konva hit detection: it is pure and testable, works for culled elements, and the eraser reuses it. Shift-click toggles. Dragging empty space draws a selection box, tested against each element's rotated bounding box.
   - The top-most selectable element under the pointer wins (`topmostHit`: top to bottom, a cheap `getElementBounds` pre-check, then `pointInElement`). The tolerance is 6 px on screen (`6 / scale` scene units), plus half the stroke width.
   - Rectangle, ellipse and diamond: the inside is clickable only when filled or holding text; otherwise only the outline is. Lines, arrows and freedraw: distance to the path. Text: its box.
   - A rectangle with `roundness > 0` is tested against its **drawn** rounded outline (radius clamped to half the shorter side, as Konva draws it; `geometry/rounded-rect.ts`, the same geometry as binding, 8.6): the outline band is the distance to the rounded outline, the inside is a real point-in-rounded-rectangle test, so the empty box corner outside the curve never hits. Sharp rectangles keep the plain box test. Selection, the eraser and `textEditHit` all use `pointInElement`, so they agree.
   - Without Shift, pressing an unselected element selects only it; pressing a selected one keeps the selection so all of it can be dragged. Shift toggles. A click (no drag) on one element of a multi-selection selects only that element.
   - **Groups:** a click selects the clicked element's whole outermost group (never its locked or deleted members), Shift-click toggles the whole group, and box selection grows to whole groups. A partly selected group counts as unselected. Selecting inside a group (double-click) comes later.
   - Pressing empty space clears the selection (unless Shift) and starts a selection box (`selectionBox` in the store, drawn in the interaction layer). Every selectable element whose rotated bounds intersect the box is selected; with Shift the box adds to the selection.
   - Locked and deleted elements are never selected. Right-clicks and pointer-downs on UI overlays never select or start a box.
   - Escape clears the selection (and cancels a draft or box). The hover cursor is `move` over a selectable element, with at most one hit test per animation frame.
   - Selected elements get a thin outline (1 px at any zoom, padded 4 px on screen, rotated with the element); several selected also get a dashed rectangle around all of them.
   - Delete and Backspace commit tombstones for the selection and clear `selectedIds`, `activeIds` and the move state. They are ignored while typing in an input and during a move.
4. **Move:** during `dragmove` only the Konva node moves. Position changes are committed to the store throttled to every 50 ms (so collaborators see live movement) and once more on `dragend`.
   - A press becomes a move after 3 px on screen, so a click never moves anything.
   - Implementation: the store holds a local `move` state (never sent): ids, start positions, copies of the originals (for the undo entry), the total distance and the part already committed. Committed positions are always **start + total distance** (no drift). The scene layer draws moving elements shifted by the not-yet-committed part (`moveOffset`), and the memo comparison includes that offset, so only moving nodes redraw between commits.
   - `beginMove` adds the ids, and the arrows bound to them, to `activeIds`; `endMove` (pointerup, pointercancel or window blur) commits the final position and clears them. Bound arrows follow (LLD 8.6). An arrow moved without its bound shapes loses those bindings (moved by itself: both).
   - Escape during a move reverts to the start positions. If anything was already committed, the revert is committed as new versions (versions never rewind). Escape works whatever modifiers are held.
   - **Alt-drag duplicate** (PRD ED-7, select tool only): Alt (Option on macOS) is read at pointerdown; pressing it later does nothing. An unselected element is selected first (with its group). Once the press passes the 3 px move threshold, `beginMove(ids, { duplicate: true })` copies the selected elements with `pasteElements` (offset 0: new ids, consistent group mapping, bindings remapped or dropped, on top; locked elements are never copied), commits them, selects them and moves them with the normal move logic (offset rendering, 50 ms commits, `activeIds`). Creation and moves happen inside the move's history group, so the whole gesture is **one undo step** and undoing it removes the duplicates. Alt+click without a drag duplicates nothing. Escape commits the duplicates as tombstones inside the same group (created and deleted in one group is dropped), so no history is recorded, and the selection returns to the originals; pointercancel and window blur finish normally. The cursor is `copy` while dragging duplicates and while hovering a selectable element with Alt held (updated on Alt keydown and keyup). Copied arrows are bound to the copied shapes (`pasteElements` remaps bindings), so they follow the dragged duplicates.
   - **Alt and the browser menu:** on Windows and Linux a lone Alt press and release focuses the browser menu (Chrome/Edge menu button, Firefox menu bar). An `AltGuard` is armed by an Alt pointer-down on the canvas with the select tool, and cancels the Alt keydown and the next Alt keyup. A pointer-down without Alt, window blur, or that keyup disarms it. It never acts while a text field or UI overlay control has focus, so Alt keeps its normal meaning everywhere else.
5. **Resize and rotate:** one `Konva.Transformer` attached to the selected nodes. On `transformend`, read the node's scale and rotation, convert them to new `width`, `height`, `angle`, reset scale to 1, then commit. Multi-select applies the same transform to every element.
   - The Transformer lives in the interaction layer, only with the select tool and not during a move. It positions itself in screen coordinates, so anchors and border keep their size at any zoom; Konva sets resize/rotate cursors on the anchors. The interaction layer listens, but only the Transformer and endpoint handles can be hit; the select and draw tools ignore pointerdown, pointermove and pointerup over them (`isOverHandle`).
   - **Conversion** (`elementFromNodeTransform`): the Group's offset is half its size, so the node origin is the element **center**. After a transform: `width = w · scaleX`, `height = h · scaleY`, `x = node.x − width/2`, `y = node.y − height/2`, `angle = rotation · π/180` (normalized to [0, 2π)). Text scales `fontSize` (uniform, minimum 8) instead of stretching; lines and arrows scale their points. The node's scale (and skew) is reset to 1 and the result committed in the same tick (`flushSync`), as one commit; the Transformer is re-measured after every commit (`forceUpdate`).
   - Shift keeps the aspect ratio and snaps rotation to 15° (Konva's built-in Shift behavior with `keepRatio: false`). A single text or image element has corner anchors only and always keeps its ratio; a multi-selection holding text or an image always scales uniformly. `flipEnabled` is off. A resize never makes the box smaller than 4 px on screen (`boundBoxFunc`); a side that is already thinner (horizontal lines) may stay so.
   - **Multi-select:** the Transformer box is axis-aligned and Konva applies the same world transform to every node, so each node gets its own new center, scale and rotation. Uneven scaling of an element whose angle is not a multiple of 90° would skew it (the data has no skew), so in that case, and when text is included, scaling is forced uniform. Lines and arrows in a multi-selection scale and rotate with the group.
   - **Lines and arrows alone** do not use the Transformer: two endpoint handles edit `points[]` (`moveLinearPoint`: the rotation is folded into the points, `angle` becomes 0, the box is the points' bounding box). The line is previewed in the interaction layer while dragging and committed on dragend; Shift snaps the dragged end to 15° around the other end. For arrows the dragged end binds like when drawing (highlight, snap onto the outline, binding beats Shift, Ctrl/Cmd disables it); released elsewhere, that end's binding is cleared and the other end keeps its binding.
   - During a transform or an endpoint drag the ids (for a transform also the arrows bound to them) are in `activeIds` and copies are saved for the undo entry. Arrows transformed without their bound shapes lose those bindings. Escape cancels both without committing (the Transformer is stopped and the nodes restored from data). Delete is ignored meanwhile.
   - Collaborators see a resize when it ends (only moves commit every 50 ms).
6. **Eraser** (`eraser.ts`, `use-eraser-tool.ts`): deleting elements the pointer passes over, committed as tombstones on `pointerup`.
   - Hits use `pointInElement` with the select tool's tolerance (6 screen px plus half the stroke). Each pointer segment is sampled in steps of at most **half the tolerance** (`eraserSamples`), so a fast drag cannot skip a thin element. **Transparent shapes are erased by their outline only** (same rule as selection); filled shapes and shapes holding text by their inside too.
   - Locked and deleted elements are skipped. Erasing one member of a group marks the whole group (`expandToGroups`, never its locked members).
   - While dragging, the store's local `erase` state holds the marked ids; they are drawn faded (8.4) and nothing is sent. On `pointerup` all of them become tombstones in **one** commit with **one** undo step; arrows bound to an erased shape lose that binding in the same commit (undo restores it). Erased ids leave the selection.
   - Escape, `pointercancel` and window blur cancel the drag: nothing is erased. While dragging, only Escape works as a shortcut and `busy()` blocks undo, paste and the like. The eraser stays active after use.
7. **Locked elements** cannot be selected (geometry hit-testing skips them). The scene layer does not listen at all; `groupProps` still sets `listening = !locked`.
8. **Laser pointer** (PRD COL-11; `lib/laser-trail.ts`, `lib/laser-loop.ts`, `hooks/use-laser-tool.ts`, `components/LaserTrails.tsx`): `K` or the toolbar. Dragging draws a trail that fades out: every point lives `LASER_DECAY_MS` (1,000 ms), and each segment is as wide as the mean of its two ends, `LASER_WIDTH_PX` (5 screen px) at the pointer down to nothing at the oldest point, so the trail thins out behind the pointer. Own trail color: `getCanvasTheme().laser` (8.2).
   - **Never an element:** no `commit`, history, adapter, `activeIds`, export or thumbnail, and `busy()` ignores it. The trails live in one `createLaserTrails` object created by `Canvas` (outside the store, since they change every frame), keyed by `LOCAL_LASER_KEY` for this user. Points are scene coordinates (the trail stays on the drawing when the view pans); widths are screen px, divided by the zoom at draw time. Points closer than 1 screen px are skipped and a stroke keeps at most `LASER_MAX_POINTS` (1,000), dropping the oldest. All laser times use `laserClock` (`performance.now()`).
   - **Drawing:** one custom Konva `Shape` in the overlay layer draws round-capped segments (a dot for a lone point). `createLaserLoop` redraws only the overlay layer, once per animation frame while something is visible; it stops by itself once everything has faded (after drawing that empty frame) and for good on unmount. No React state or store update per frame.
   - **Gestures:** pointerdown with the primary button (not on an overlay) starts a stroke; letting go, `pointercancel`, window blur and any other tool (a shortcut, Escape, a downgrade) end it, and it then fades. The tool stays active after use. A pan (Space, middle mouse) never draws. The cursor is `crosshair`. Viewers have it (`VIEWER_TOOLS`), and a downgrade keeps it.
   - **Reduced motion:** a stroke begun with `prefers-reduced-motion` keeps all its points at full width while the pointer is down and disappears at once `LASER_DECAY_MS` after it ends (no shrinking tail).
   - **Shared (task 4.10b):** the laser tool sets the store's `laserActive` on pointerdown and clears it when the stroke stops, and the cursor messages carry it (`laser`, 6.3 and 7.2), so viewers' lasers reach the others too. `LaserTrails` follows `remoteCursors` with `followRemoteCursors` (keyed by user id): a cursor with `laser` adds a point; the first one without it adds its point (the last laser points may have been throttled away) and ends the stroke; a cursor that goes away (`cursor_left`, `user_left`, a dropped connection) ends it; a cursor only marked stale by the sweeper adds nothing. Others' trails are drawn in their presence color (`collaborators`; a user not in it is not drawn, like their cursor) and fade like the own trail, on this client's clock. They arrive about 20 times per second, so they are smoothed at draw time with a uniform Catmull-Rom curve through every received point (`smoothLaserPoints`, `LASER_SMOOTH_STEPS` = 4 pieces between two points, the time interpolated too); the own trail is never smoothed. Limits: the `CursorBatcher` keeps one point per user per frame, so points that arrive in the same frame (network bunching) are lost; in the rare case that a release and the next press land in one frame, the two strokes are joined. Reduced motion follows this client's setting for remote strokes too.

### 8.6 Arrow binding

PRD ED-13. Pure functions in `packages/common/src/geometry/binding.ts`; the store wires them into `commit`.

- **Bindable shapes:** live, unlocked rectangles, ellipses and diamonds (`isBindable`). Text, images, lines, arrows and freedraw never bind; only arrows bind (lines never do). An arrow already bound to a shape that is locked later stays bound and keeps following it.
- **Outline geometry** (`nearestOutlinePoint(element, point)` → `{ point, distance }`): computed in the shape's unrotated frame (`sceneToLocal` / `localToScene`), so rotation is handled. Rectangle: nearest point on the edges (inside: the nearest edge); with `roundness` it follows the rounded corners (the radius is clamped to half the shorter side, as Konva draws it). Ellipse: iterative nearest point (exact to about 1e-6, checked against the normal direction). Diamond: nearest point on its 4 sides.
- **Anchor:** `bindingFromPoint(element, point)` stores `{ elementId, anchor }`, the nearest outline point divided by the box size (0..1, clamped; a zero-size side gives 0.5). `getAnchorPoint(element, anchor)` turns it back into a scene point, rotation included. Because rectangles, ellipses and diamonds scale with their box, an anchor stays on the outline when the shape moves, resizes or rotates. **Exception (known limit):** the corner radius does not scale like the box, so after a resize an anchor on or near a rounded corner can end up off the outline. Measured on a 200 x 100 shape (largest distance over anchors all around, `binding.test.ts`): Rounded (12) 2.2 px at 400 x 100, 5.0 px at 400 x 200, 2.5 px at 100 x 50. A **pill** is only safe under uniform resizes (its stadium scales with the box: 0 px); a non-uniform resize lengthens the straight sides while the radius stays half the shorter side, so it drifts more: 9.2 px at 400 x 100, 14.0 px at 200 x 300. Sharp corners and moves stay on the outline. A fix (anchors relative to the outline, not the box) is open.
- **Finding a target** (`findBindingTarget`): shapes whose outline is within `BINDING_DISTANCE_PX` = 10 screen px (`10 / scale` scene units) of the pointer; the nearest outline wins, ties go to the top-most. Releasing inside a large shape far from its outline does **not** bind (a possible later improvement). `endpointBinding` also refuses to bind both ends of an arrow to the same shape at the same point (closer than 3 screen px).
- **Drawing and endpoint edits:** the dragged end snaps onto the target's outline while the shape is highlighted (`BindingHighlight`: the shape's outline in the selection color, 3 px at any zoom, in the interaction layer, never hit), so the preview equals the result. Binding beats the Shift 15° snap. Ctrl/Cmd held disables binding (Alt is never used for this). Release near an outline stores the binding; release elsewhere clears that end's binding.
- **Following** (`recomputeBoundArrows(allElements, changedIds)`, one pass over the elements): for every live arrow bound to a changed element (or changed itself), each bound end moves to `getAnchorPoint` of its shape and the box is rebuilt from the points (`withScenePoints`: rotation folded in, angle 0); middle points stay. A binding to a **deleted** shape is cleared and the arrow stays where it is; a binding to a shape not in the scene (not arrived yet) is left alone. Locked arrows follow too. Only arrows that actually change are returned.
- **In `commit`:** after storing the changed elements, `commit` adds the recomputed arrows to the **same** commit: one store update, one adapter send, versions bumped once relative to the stored version (so they sync), and the same undo entry. This covers moves, transforms, deletes (bindings cleared, the arrow stays; undo brings them back), undo/redo, paste and duplicates. **Local commits only:** remote updates arrive with their arrows already moved by the sender and must not be recomputed (rule 18). Known limitation (`TODO(hardening)` in the store): when two people move a shape and its bound arrow at the same moment, each sender's commit carries its own recompute and the merge keeps one copy per element, so the arrow can stay detached from the anchor until the next move of either.
- **Moving arrows:** an arrow moved or transformed without its bound shapes loses those bindings (`unbindMovedArrows`); moved together with them it keeps them.
- **Live preview:** during a drag, the scene layer runs the same recompute on the shapes shifted by the not-yet-committed move offset, for the arrows bound to them (found at `beginMove`), and draws those arrows from preview data (unmemoized). During a Transformer resize or rotate, the transformed nodes are converted with the same `elementFromNodeTransform` as the commit, at most once per animation frame (only when some arrow is bound), and the bound arrows are previewed the same way. Arrows inside the transformed selection are left to the Transformer.

### 8.7 Text editing

Konva has no text input of its own; its documentation (Editable Text) places an HTML `<textarea>` over the hidden text node. We do the same with a plain textarea in the canvas container (`TextEditor.tsx`), not `react-konva-utils`.

- **Opening** (`use-text-tool.ts`): the text tool (`T`) click and a select-tool **double-click** both hit-test with `textEditHit`: the normal top-most hit, except that the inside of a rectangle, ellipse or diamond counts even when transparent. A text element, shape or arrow under the pointer is edited (its whole text); a line, freedraw or image does nothing on double-click (the text tool creates new text there instead); empty canvas creates a new text element (`newTextElement`: current style, left edge at the click, first line vertically centered on it). Locked and deleted elements are never edited. Opening is ignored during any other gesture.
- **State** (store `textEdit: { id, isNew, element, text }`, local only): the id is in `activeIds` (remote edits wait) and selected; `busy()` includes it, so undo, redo, paste, duplicate, layer order and groups wait. A **new** text element lives only in `textEdit` until it is saved, so collaborators never see empty text. Style panel changes while typing apply to the stored element (existing) or to `textEdit.element` (new) and show at once.
- **Overlay** (`textOverlayLayout`, pure): the textarea box is the element's text box in scene coordinates through the viewport transform (container-relative screen px); font size times the zoom; the same font stack, line height 1.25, color, opacity and alignment as Konva; no padding, border, margin, resize or scrollbars. Rotation is CSS `rotate(angle rad)` around the element's center (`transform-origin` inside the textarea). Text elements and labels use `white-space: pre` and get extra width on the side away from the alignment edge (`CARET_SLACK_EM` = 0.5 em) so the caret never scrolls; shape text uses `pre-wrap` at the text box width and re-centers vertically. Arrow labels sit on the canvas background color of the render theme, and the text uses the same mapped color as Konva (`themeColor`). The overlay re-measures on every input, so a text element grows while typing exactly as it will be saved, and it follows pan and zoom while open. While editing, Konva hides the text: a text element is not drawn, a shape or arrow is drawn without its text (`hideText` is part of the memo comparison); the Transformer, handles and selection outlines are hidden.
- **Keys:** Enter inserts a newline. Escape, Ctrl/Cmd+Enter and blur save (Escape does not reach the canvas shortcuts). Enter and Escape are ignored while an IME composition is active (`isComposing` or keyCode 229). Canvas shortcuts, clipboard handling and the Alt guard ignore the textarea (it is a typing target and marked `data-ui-overlay`); its own undo (Ctrl+Z) stays native.
- **Saving** (`endTextEdit`, then `applyTextEdit`, pure): the text is capped at 5,000 characters. Blank text (empty or whitespace only) deletes a text element and removes the `text` field of a shape or arrow; **new** blank text is discarded (no commit, no history). A text element is resized to fit with `fitTextElement`: the point on its top edge at the `textAlign` position (left edge, center, right edge) stays fixed in the scene, also when rotated. A shape keeps its size (the text wraps inside, centered); an arrow keeps its points. The result goes through `commit(…, { history: true })` as **one undo step**; unchanged text commits nothing. The element is selected afterwards (nothing if deleted) and an unlocked text tool returns to select. A second save does nothing, so Escape followed by the blur it causes saves once. An element deleted while it was edited is not brought back.
- **When else it saves:** a pointer-down on the canvas outside the textarea saves and does nothing else (no selection, no box, no new text); the middle button still pans and the wheel still pans and zooms with the editor open. `pagehide` and `visibilitychange` → hidden save an open edit; their listeners are on `window` in the **capture phase** so they run before the LocalAdapter's own listeners flush the scene. Unmounting the editor saves before `adapter.dispose()`.
- **Measurement** (`text-measure.ts`, the only place that measures text): two reusable `Konva.Text` probes (no wrap; word wrap at a width) with line height 1.25 and padding 0, so measured sizes match what Konva draws. Height is the number of lines (at least one) times `fontSize · 1.25`. Pure code takes a `MeasureText` parameter; the store gets Konva's by default and a fake in unit tests (Konva cannot measure in Node).
- **Fonts:** one set of font stacks (`apps/web/lib/canvas/fonts.ts`: `FONT_STACKS`, `DEFAULT_FONT_STACK`, `TEXT_LINE_HEIGHT`) is used verbatim by Konva rendering, Konva measurement, the textarea CSS and (later) the SVG export. Only system fonts are used now. If web fonts are added, text must be **re-measured after `document.fonts.ready`**, otherwise sizes measured with a fallback font stay wrong.
- **Known limits:** textarea wrapping and Konva word wrap can differ by a word in rare cases (very long words, unusual spaces); Konva has no per-character styling.

### 8.8 Performance (target 60 fps with 1,000 elements)

- **Culling** (`culling.ts`, `use-visible-ids.ts`): the scene layer renders only elements whose **drawn** bounds (`renderBounds` in `common`, `geometry/render-bounds.ts`, shared with export; text measurement is passed in: rotated box plus half the stroke width, arrowheads, shape text overflowing above or below, arrow labels with their padding; cached per element object) meet the visible scene box plus a margin of 10% of the screen per side (`CULL_MARGIN`). It is recomputed at most once per animation frame on pan and zoom, and at once when elements, the selection or a gesture change. Selected, moving, transformed and edited elements and the arrows bound to them are always rendered (the Transformer and previews need their nodes). The id list keeps its identity while unchanged, so the layer does not re-render.
- **Culling is on-screen only:** PNG and SVG export render every element. Culled nodes are destroyed and recreated when they come back, so expensive per-element state (decoded images, measured text) must live outside components (module caches keyed by element or `src`, e.g. `imageCache`, 8.10), never in component state.
- **Images:**
  - **Decoding:** each `src` is decoded once, off the render path (`createImageBitmap`). A culled image that comes back draws from the cache at once, and decoding wakes only its own node (`useSyncExternalStore`), never the layer.
  - **Memory, not fps, is the limit:** the cache keeps at most 40 idle bitmaps, and 20 bitmaps of 2048 px take a few hundred MB (8.10).
- **Per-element subscriptions** (`scene-selectors.ts`): each scene element subscribes to its own data with selectors that return primitives or stable references (element object, move offset numbers, `hidden`, `hideText`, `faded`, bound-arrow preview from a one-entry cache), so a commit of one element re-renders only that node. Element nodes are `React.memo` on `id`, `version`, `versionNonce` and those props.
- `perfectDrawEnabled={false}` on every shape; `listening={false}` on the scene and overlay layers and on everything non-interactive in the interaction layer. Redraws go through react-konva's `batchDraw` (no direct `draw()` calls).
- **Pointer input is coalesced** to one store update per animation frame for moves and pans (`frame-coalescer.ts`); the last value is flushed before the gesture ends. The Transformer finds its nodes with one pass over the scene layer's children (never `findOne` per id).
- Remote and batch updates are applied once per animation frame (7.2, `FrameBatcher`).
- Interaction layer separation means dragging or drawing redraws only a few nodes.
- **Measuring:** DevTools (development only, not in production bundles; shown only with `?devtools` in the URL, e.g. `/draw?devtools`) inserts 1,000 elements, "dense" (3,000 x 2,000, a few hundred on screen) or "spread" (20,000 x 20,000), from `stress-scene.ts`. `apps/web/scripts/measure-commit.ts` times `commit()` in that scene (target under about 5 ms). Measure fps on the production build (`next build` + `next start`).
- **Known performance limits** (production build, measured in task 1.13). Both fixes are deferred until real usage shows a need:
  - All 1,000 elements visible at once (zoomed out): about 22 fps at 4x CPU throttling, because Konva redraws every element each frame. Possible fix: cache the scene layer as a bitmap while panning or zooming.
  - Undo after moving 300 elements: about 0.3 s at normal speed, mostly the Transformer re-measuring 300 nodes. Possible fix: a lighter Transformer (one bounding box, no per-node measuring) for big selections.

### 8.9 History and remote edits

- **Local history:** each user action stores `{before: CanvasElement[], after: CanvasElement[]}` (max 100). Undo re-applies `before` as **new versions** (`version + 1`, new nonce), so undo syncs like any other edit and never rewinds other people's work. Redo does the same with `after`.
  - Pure module `editing/history.ts` in `common`: `pushEntry` (clears the redo stack, keeps 100), `undo` and `redo` (return the elements to commit as new versions of the current ones). An element missing from `before` was created by the action, so undo marks it `isDeleted: true`; redo mirrors this with `after`. Undo and redo take `lastLocal` (id -> version, nonce and isDeleted of the copy this user's last local commit produced; the store updates it in every `commit`, including undo, redo and import, and never on remote applies) and **skip every element whose current version or nonce differs** (someone else changed it), except when both copies are tombstones (my delete lost the tie-break to a concurrent one). The rest of the entry is applied and only that part moves to the other stack; an entry with nothing left is dropped. Either way the store shows "Some changes could not be undone because someone else changed them" ("redone" for redo).
  - Entries are recorded by `commit(changed, { history: true })`, built from the **final** set of committed elements (including anything commit adds itself, such as bound arrows), with the stored copies as `before`.
  - **History groups** (`beginHistoryGroup` / `endHistoryGroup`): continuous actions merge their commits into ONE entry (first before, latest after per element). A move (all its throttled commits) and an opacity slider drag are one group each; drawing, a transform, an endpoint edit, a delete, an eraser drag and a style change are a single commit. On closing, elements whose content did not change (all fields except `version`, `versionNonce`, `updatedAt`; points compared by value) are dropped, and an entry that changed nothing is not recorded, so an Escape-reverted move leaves no undo step.
  - After undo or redo the selection is the entry's elements that are visible; if none, it is cleared.
  - Undo and redo are ignored during a gesture (draft, move, transform, endpoint edit), while a history group is open, and while typing in a text field (the field keeps its own undo).
  - Shortcuts: Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y redo, matched by `event.key` case-insensitively; `preventDefault` only when something was undone or redone.
  - History lives **in memory only**: it is cleared on refresh and is not shared with collaborators.
  - Undo and redo skip an element that is deleted now although the entry left it alive: a collaborator (or a reconnect merge) deleted it, so it is never brought back.
- **Remote updates** go through `shouldAccept` (`classifyRemote` in `common/sync/conflict.ts`). For elements in `activeIds` (being dragged, transformed, endpoint-edited or typed in; bound arrows that follow a moving shape) the store holds the latest remote copy back (`keepHeld`, the merge winner) and every local commit bumps above it (`bumpBase`), so the release wins deterministically instead of by the nonce tie-break. When the gesture lets go of an id it did not commit (cancel, a release without movement, an arrow that only followed), the held copy goes through the normal merge; a cancelled move whose throttled commits already beat it commits the held content as a new version instead of the start position (no undo step). Held copies are cleared after the release, on `replaceElements`, on a downgrade to viewer and on `dispose`.
- **A remote deletion wins over a local gesture.** A winning tombstone for an element in `activeIds` applies at once; the move, transform, endpoint edit or text edit lets go of it (an arrow bound only to a deleted moving shape stops following, in the same batch), its undo step leaves it out, and a gesture with nothing left ends. A text edit is discarded. One notice per gesture (`ConflictNotice`). A tombstone my gesture's commits already beat is stale and changes nothing. An eraser drag drops remotely deleted elements. A plain concurrent edit that never saw the tombstone can still beat it (3.2): counted by the convergence test, not a failure.
- **Live drag by others** applies per frame through the FrameBatcher. Store cost on the dense 1,000-element scene (`scripts/measure-remote.ts`): 1,000 remote updates in one frame 2.0 ms median, 50 tombstones ending part of a 300-shape move 3.5 ms p95.
- **AI insert and paste** produce one history entry for the whole batch. So do duplicate, every layer-order change, group and ungroup. A cut is one entry (the delete; copying records nothing).

### 8.10 Images (PRD ED-3, task 1.14b)

- **Insert sources:** the toolbar's "Insert image" button and the main menu "Insert image..." (one shared file picker, `use-image-picker.ts`; several files allowed; hidden for viewers; an action, not a tool, with no shortcut), drag and drop onto the canvas (centered on the drop point; files dropped anywhere else on the page are refused so the browser never opens them), and paste of image files from `clipboardData` (`files`, else file items) when the clipboard text is not ours (view center). No keyboard shortcut. All go through `insertImageFiles` (`features/editor/lib/images/insert-image-files.ts`).
- **Flow:** `canInsertImages()` first (refused for a viewer, during a gesture (`busy`), before the first load or at the cap), so refused files are never decoded. Only as many files as there are free slots are read, one at a time. Then `insertImages(images, center)` checks **everything again** (read-only, busy, loaded, cap, scene cap, `checkImageDataUri`, positive finite size), because the files were read asynchronously. All images of one insert are **ONE `commit(…, { history: true })`**, one undo step, at version 1, stacked above everything and selected; the tool goes back to select. Messages (`insert-images.ts`) say how many were skipped at the cap and why files failed; a single file shows its error as is. Drop and paste show them in the store notice area (`showNotice`), the toolbar and the menu in an error toast (`StatusMessage`).
- **Caps** (`elements/image.ts` in `common`): live images only (tombstones do not count). 20 per signed-in canvas (`MAX_IMAGES_PER_CANVAS`: 6.0 MB at the 300,000-character insert target, 10.0 MB at the 500,000 schema maximum, both under the 20 MB canvas cap; 6.5 and 9), 5 on a guest canvas (`MAX_IMAGES_PER_GUEST_CANVAS`: localStorage holds about 5 MB; the message suggests signing in). The Editor passes the cap to the store as `maxImages` (state `imageCap`). The cap also covers copies: paste, duplicate, Alt-drag duplicate and JSON import are refused **as a whole** (no half-pasted groups) when they would go over it (`exceedsImageCap`; Replace counts only the file), with a message naming both limits. A refused Alt-drag opens no history group and moves nothing. Elements without images are never refused. The cap is client-side only; the server relies on its byte and element caps.
- **Placement** (`placeImage`, `placeImages`): centered on the point, scaled down (never up) so the longer side is at most `min(800, 60% of the shorter view side at the current zoom)` scene units, aspect ratio kept; several images are cascaded by 20 screen px. Images get `strokeWidth: 0`, and `renderBounds` adds no stroke for images. Only `opacity` applies to them (3.1).
- **Loading** (`load-image.ts`): files over 25 MB are refused before decoding; the type comes from the file signature, not its name or MIME type (only PNG, JPEG, WebP, GIF). Decoded with `createImageBitmap(file, { imageOrientation: "from-image" })` (EXIF orientation applied); over 50 megapixels is refused before anything is drawn. PNG and WebP that already fit (`IMAGE_SRC_TARGET_LENGTH`, 300,000 characters; the schema allows 500,000) and are at most 2048 px are kept byte for byte. Everything else is drawn at most 2048 px on the longer side and re-encoded until it fits: per size step (1, 0.75, 0.5, 0.35, 0.25) PNG first for PNG and GIF sources, then WebP 0.9/0.8/0.7, then JPEG 0.85/0.7 drawn on white (so transparency does not turn black); WebP is skipped once the browser returns another type for it. JPEG is always redrawn (orientation). Errors are friendly ("Only PNG, JPEG, WebP and GIF images can be inserted.", too large, damaged, cannot be made small enough).
- **Animated GIFs show the first frame only:** a GIF is always re-encoded at insert (to a still PNG, WebP or JPEG), and `createImageBitmap` decodes only the first frame anyway.
- **Rendering** (`ImageShape.tsx`): reads `imageCache` (`image-cache.ts`, a module cache keyed by `src`) through `useSyncExternalStore`, so only the image node re-renders when its decode finishes and `ElementNode`'s memo (`id`, `version`, `versionNonce`) is unchanged; a culled node that comes back draws at once. The cache decodes only a `src` that passes `checkImageDataUri` (a remote element can never make the client fetch a URL), decodes each `src` once, and keeps at most 40 idle entries (the oldest unused bitmaps are closed). Selection hit-testing treats an image like a filled rectangle (inside its rotated box plus tolerance). The Transformer keeps the ratio (8.5 item 5).
- **Known limits:** a decoded 2048 px bitmap takes about 16 MB, so 20 large images can use a few hundred MB of memory. A broken image (valid header, damaged body) is a crossed-out placeholder on the canvas (per-theme placeholder colors, 8.2) and left out of PNG exports, but still written to SVG (the serializer cannot decode).

## 9. Export and Import

All export runs on the client, so no export endpoints exist.

**PNG** (`lib/export/png.ts`, PRD EXP-1). `exportPng(scene, { scale: 1 | 2 | 3, background, padding, selectionOnly })` waits for `document.fonts.ready` and for every image to decode (`imageCache.ensureDecoded`; images that fail are left out of the export and its bounds), then mounts `ExportStage` (react-konva) in a React root on a detached container that is never attached to the page: one non-listening layer in scene coordinates (shifted so the bounds start at 0), an optional background rect, and every chosen element through the editor's own `ElementShape` renderers, in zIndex order, tombstones skipped, no culling. It calls `stage.toBlob({ pixelRatio: scale })` and always unmounts the root (which destroys the stage), also after an error or a 10 s timeout. Cursors, the Transformer, selection UI and the viewport never appear.

- **What is exported** (`elementsToExport`): all live elements, or with "Selected elements only" the selection grown to whole groups, locked members included (`expandToGroups(..., { includeLocked: true })`). The option is disabled without a selection; export is disabled on an empty canvas.
- **Size:** bounds are `getExportBounds(elements, padding, measure)` (`common`): the union of `renderBounds` plus padding. The output is `exportPixelSize(bounds, scale)` = ceil(bounds size, padding included) × scale, the ONE size function (SVG reuses it); it does not depend on the screen's devicePixelRatio.
- **Canvas limits** (`lib/export/limits.ts`): at most 16,384 px per side and 50 million pixels. `fitExportScale` lowers the scale (3 → 2 → 1) and the dialog says so; if even 1× is too big it returns a clear error. These are safe for desktop browsers; mobile Safari's limit is lower (about 16.7 million pixels), so a large export can still fail there, and a null or empty `toBlob` result is reported as a friendly error.
- **Theme:** exports always use the light theme, whatever the app shows: `ExportStage` renders with the render theme `"light"` (stored element colors, never mapped) and `EXPORT_BACKGROUND` for the background. Arrow labels sit on an `EXPORT_BACKGROUND` box that hides the line under them, so in a transparent export that box stays white. Thumbnails go through `exportPng`, so they are light too.
- **UI:** the export dialog (below). Export shows "Exporting..." (one frame is yielded so it paints), is disabled while running and ignores double clicks; the file is `excalclone-YYYY-MM-DD-HHmm.png` or `.svg`.

**JSON** (`io/scene-file.ts` in `common`). `serializeScene` builds `{ type: 'excalclone', version: 1, source: 'excalclone', exportedAt, elements, appState: { viewBackgroundColor: '#ffffff' } }` from the live elements in zIndex order; the main menu (top left) saves it as `excalclone-YYYY-MM-DD-HHmm.json` (Ctrl/Cmd+S, which also works during a gesture and saves open text first).

- `parseScene(text)` returns `{ elements, dropped, error? }`. The file is rejected (short user-facing `error`, nothing changes) when it is over 10 MB (checked on `File.size` before reading too), not JSON, has another type marker, an unknown version, more than 20,000 raw entries (checked before validating) or more than 5,000 live elements. Each element is validated on its own with `canvasElementSchema`. These are dropped and counted:
  - invalid elements;
  - elements with `x`, `y`, `width`, `height` or points beyond ±10 million;
  - images whose `src` fails `checkImageDataUri` (part of the schema, 3.1). Covered cases: URLs, `javascript:`, SVG and HTML data URIs, a mismatched signature, a body that is not base64, over 500,000 characters.

  Tombstones are skipped.

- **Images and the 10 MB file limit** (`image.test.ts`; the file is saved indented, about 3.8 KB more for 20 images):
  - 20 images at the 300,000-character insert target: a 6.0 MB file (57% of 10 MiB).
  - 20 images at the 500,000 schema maximum: 10.0 MB, which leaves about 475 KB for everything else.
  - Known limit: such a canvas (only reachable with images not made by our insert) plus more than about 475 KB of other elements saves a file that Open refuses as too large.
- Open (Ctrl/Cmd+O, ignored during gestures) shows "Loading..." while the file is read and parsed once, then a dialog: "Replace canvas" or "Add to canvas", with a note when elements were dropped. Both give the imported elements new ids through `pasteElements` (groups and bindings remapped) and are ONE commit with ONE undo step (store `importScene`). Replace tombstones every live element in that commit, keeps the file's coordinates and pans (same zoom) to center the content only when none of it is visible. Add centers the content on the view, selects it, and is refused when live plus imported elements would exceed 5,000. If the canvas became busy, the dialog shows a message instead of importing.

**SVG (own serializer, PRD EXP-4).** A pure function `elementsToSvg(elements, { padding, background: string | null, scale, labelBackground? }, { measureText, wrapText, fontMetrics }): string` in `common` (`io/svg/elements-to-svg.ts`), with no DOM: the web app passes the Konva-based measurement from `text-measure.ts` (`lib/export/svg.ts`, `exportSvg`), tests pass `fakeMeasure`, `fakeWrapText` and `fakeFontMetrics`. It skips tombstones, images whose `src` fails `checkImageDataUri`, and elements with non-finite numbers, sorts by zIndex then id, takes the `viewBox` from `getExportBounds` (rounded up to whole pixels like the PNG) and `width`/`height` from `exportPixelSize(bounds, scale)`, and adds a background `<rect>` only when `background` is given. Output is minimal: no ids. Each element is a `<g transform="translate(x y) rotate(deg w/2 h/2)">` with the same shapes as its Konva renderer in local coordinates, built from the same helpers (`getDiamondPoints`, `getArrowheadPoints`, `shapeTextLayout`, `arrowLabelLayout`, `getContainerTextBox`, `getPolylineMidpoint`).

| Element     | SVG output                                                                                                                                                                                                                                                             |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| rectangle   | `<rect>` with `rx` = `roundness` clamped to 0..half the shorter side (as Konva's `_cornerRadii`)                                                                                                                                                                       |
| ellipse     | `<ellipse>`                                                                                                                                                                                                                                                            |
| diamond     | `<polygon>` from `getDiamondPoints`, round joins                                                                                                                                                                                                                       |
| line        | `<polyline>`, round caps and joins                                                                                                                                                                                                                                     |
| freedraw    | `<path>` from `io/svg/tension-path.ts`: Konva 10.8's Line tension math (`getControlPoints`/`expandPoints`: a quadratic, cubics, a quadratic; tension 0.4; a straight line under 3 points)                                                                              |
| arrow       | line `<path>` plus explicit heads from `getArrowheadPoints` (`"triangle"` a `<polygon>` filled with the stroke color, `"arrow"` an open `<polyline>`; no dash, no `<marker>`), then the label                                                                          |
| arrow label | a `labelBackground` `<rect>` (the web app passes `EXPORT_BACKGROUND`, as `ArrowLabel` does in the light render theme) with `ARROW_LABEL_PADDING`, and the text centered at `getPolylineMidpoint`                                                                       |
| text        | `<text xml:space="preserve">` with one `<tspan>` per line, each with explicit `x` and `y` (no `dy`), line height 1.25, `text-anchor` from `textAlign` (within the width, or the longest line when there is none)                                                       |
| shape text  | lines from `wrapText` at the `shapeTextLayout` width, centered on the shape; **never clipped** (no `clipPath`): overflowing text extends above and below as on the canvas                                                                                              |
| image       | `<image href width height preserveAspectRatio="none">` (stretched like Konva) with `opacity` on the `<image>` itself (fill/stroke-opacity do not apply to images); only a src passing `checkImageDataUri`, else the element is skipped and takes no room in the bounds |

- **Text baseline:** Konva 10 draws each line on its alphabetic baseline at the line center plus `(ascent - descent) / 2` (canvas `fontBoundingBox` of "M"), so the SVG places every `tspan` `y` the same way using `fontMetrics`. `dominant-baseline="central"` is not equivalent: browsers use the font's ideographic baselines for it (Segoe UI has them), which moved text by about a pixel.
- **Style:** `stroke-dasharray` `8 6` (dashed) and `2 6` (dotted); a `"transparent"` fill is `fill="none"`. Opacity is `fill-opacity` and `stroke-opacity` on the group (inherited, applied per fill and per stroke like Konva's `globalAlpha` with `perfectDrawEnabled` off); group `opacity` would composite differently where shapes overlap.
- **Untrusted input:** every text node and attribute value goes through `escapeXml`, which also strips characters invalid in XML 1.0 (C0 controls except tab, LF and CR; lone surrogates; U+FFFE and U+FFFF). `sanitizeColor` allows only hex colors, `rgb[a]()`/`hsl[a]()` with plain numbers, `transparent` and a short list of names (anything else falls back to the default); `sanitizeFontFamily` keeps letters, digits, spaces, commas, hyphens and underscores (quotes removed).
- **Fonts and other viewers:** fonts use the same stacks as the canvas (`FONT_STACKS`, in `common`) and are not embedded in v1. Other browsers and editors (Inkscape, Illustrator, Figma) may substitute fonts and place text slightly differently; Firefox renders the parity fixture within 0.4% of Chrome.
- **UI:** in the export dialog the scale control is hidden for SVG (always 1; `exportSvg` keeps the option for the parity script). Exports always use light theme colors.
- **Parity check** (`apps/web/scripts/svg-parity.ts`, development only, not in `pnpm test` or CI; uses `playwright-core` with the installed Chrome, no browser downloads): exports a fixture with every element type (an image included: a generated gradient PNG, stretched, rotated, at 70% opacity; rotation, wrapping, overflow, a bound arrow on a rotated shape, Unicode and emoji, negative coordinates) as PNG and SVG through the app, rasterizes the SVG at the PNG size, and reports the share of differing pixels and the largest connected differing region, saving a diff image. Result at task 2.3: 0.009% of pixels, largest region 21 px at 2x (single glyphs placed a sub-pixel apart by the two text rasterizers). `scripts/measure-svg.ts` times the serializer: about 15 ms for the dense 1,000-element scene.

**Export dialog** (`ExportDialog.tsx`, `ExportPreview.tsx`, `lib/export/export-options.ts`, PRD EXP-6). Opened only from the main menu ("Export image..."): there is **no keyboard shortcut**, because Ctrl/Cmd+Shift+E opens Firefox's Network Monitor and the other obvious keys clash too (Ctrl+Shift+S: Firefox Screenshots, Edge web capture).

- **Controls** (labelled; radio groups for format, scale and padding): format PNG or SVG; scale 1×/2×/3× (PNG only); background on or off; padding 0, 8, 16 or 32; "Selected elements only" (disabled without a selection). An empty canvas shows "Nothing to export" with every control and Export disabled and no preview.
- **Size line** (a polite `aria-live` region): the output size in pixels from `outputSize` (the same `getExportBounds` / `exportPixelSize` / `fitExportScale` numbers the export uses, so a PNG scale that will be lowered, or an image too large even at 1×, shows before exporting); for SVG also the exact file size (the preview's bytes). After an export the dialog stays open and shows "Saved <name> · <size>".
- **Live preview:** the SVG at 1× (`sceneSvg`, the same text the SVG file gets) in an `<img>` from a blob URL, never inserted as HTML (an `<img>` runs no scripts), on a checkerboard so transparency shows, under a "Preview" caption. It depends only on the elements, background and padding (format and scale do not re-render it), is debounced 150 ms, drops stale results with a request counter, and revokes every blob URL when replaced or when the dialog closes, also mid-render. Above `PREVIEW_MAX_ELEMENTS` (3,000) it shows "Preview skipped (N elements)"; measured in task 2.4: 3,000 dense elements serialize in about 40 ms (Node, fake measurement) and export as SVG in about 100 ms in Chrome.
- **Options** are remembered in memory for the session (format, scale, background, padding; never localStorage); "Selected elements only" is off whenever the dialog opens.
- **Modal behaviour** (`Modal`, shared with import): focus starts on Export and is trapped, Escape and Close return focus to the menu button, the body scrolls on short windows while the title and the buttons stay visible, the backdrop carries `data-ui-overlay` and keeps focus (pointer presses never draw or select), and canvas shortcuts and clipboard events are ignored while any modal is open (`isModalOpen`).

**Copy as PNG** (`lib/export/copy-png.ts`, PRD EXP-5): "Copy PNG" in the export dialog (its current options) and "Copy as PNG" in the main menu (the selection grown to whole groups if there is one, else everything, with the session's scale, background and padding). Both use the same `exportPng` as the download, capped at 2× (`COPY_MAX_SCALE`; the message says so when it lowers the scale; the download is unchanged). Ctrl/Cmd+C still copies elements; there is no new shortcut.

- **Async Clipboard API:** `navigator.clipboard.write([new ClipboardItem({ "image/png": promise })])`, secure contexts only. Firefox and Safari need transient user activation (no `clipboard-write` permission); Chromium needs activation or that permission. WebKit treats the gesture as spent after an `await`, so the order inside the click is fixed and nothing is awaited before `write()`: (1) an open text edit is saved, (2) `exportPng` starts, (3) `write()` is called with a Promise of the blob. If `write()` throws or rejects with a `TypeError` (a browser that does not accept promise values), it is retried once with the finished blob.
- **Errors** are friendly and suggest Export PNG: not a secure page, no `clipboard.write` / `ClipboardItem` / `image/png` support (`ClipboardItem.supports` where available), blocked (`NotAllowedError`), or the export's own error (too large). No raw exceptions.
- **Feedback:** the dialog shows "Copied to clipboard" (or "Copied at 2× (copies are at most 2×)") in its live region and "Copying..." while busy (one export or copy at a time; double clicks ignored). The menu shows a toast (`StatusMessage`, shown by the one `ToastViewport`, 7.2), outside the menu so it stays after the menu closes: success hides after 2.5 s, errors after 6 s or when dismissed. With the background off the dialog hints "Some apps show transparent areas as black or white."
- **Focus:** a press on the canvas takes focus back from an overlay control outside it (`use-canvas-focus.ts`): the tools `preventDefault` their pointerdown, which also keeps focus where it was, and the native copy/paste events are ignored while an overlay control has focus, so after a dialog returned focus to the menu button Ctrl/Cmd+C/V stayed dead until another click (fixed in task 2.5).

## 10. Security and Limits

| Area               | Rule                                                                                                                                                                                                                                                                                                                 |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CORS               | HTTP server allows only `WEB_ORIGIN`, with credentials                                                                                                                                                                                                                                                               |
| CSRF               | `SameSite=Lax` cookie, JSON content-type required, `Origin` header checked on all non-GET requests (see below)                                                                                                                                                                                                       |
| Cross-site hosting | TODO(hosting): if web and API end up on different sites, cookie needs `SameSite=None; Secure`; on different hosts the web proxy cannot see the API's cookie (7.1). Preferred: serve the API under the web origin                                                                                                     |
| Authorization      | Every canvas route uses `requireRole`. Every WS message re-checks the role stored on the connection; connections are re-checked against the database every 5 minutes (6.8)                                                                                                                                           |
| Input              | zod validation everywhere. HTTP body 1 MB, WS payload 512 KB, 200 elements per message, 5,000 live / 10,000 stored / about 20 MB per canvas, per-element limits (3.1)                                                                                                                                                |
| Rate limits        | Per IP: signup and signin (10/min), share joins (30/min), a backstop on all `/auth` (300/min). Per user: `ws-ticket` (60/min), `me` and `signout` (120/min), thumbnails (10/min), share link create or reset (20/min). 15 AI prompts per user per day. WS per-connection limits (6.7). Every 429 sends `Retry-After` |
| Logging            | `pino`. Never log passwords, tokens or prompt text                                                                                                                                                                                                                                                                   |
| Secrets            | Only in environment variables, never in the repo                                                                                                                                                                                                                                                                     |

- Origin check: on every request except GET, HEAD and OPTIONS, an `Origin` header that is present must equal `WEB_ORIGIN` (`Origin: null` included), otherwise `403 FORBIDDEN`. A missing `Origin` is allowed for non-browser tools: browsers send `Origin` on cross-origin non-GET requests, and the `SameSite=Lax` cookie is not sent on cross-site POSTs anyway.
- Internal listener (6.8): its port must never be reachable from outside the host (loopback bind by default, firewall it otherwise). The shared secret is only the second layer.
- `trust proxy` is off. TODO(hosting): set it to the proxy hop count when hosting is decided, or every client behind the proxy shares one rate limit key.

## 11. Environment Variables

| Variable                                    | Used by  | Purpose                                               |
| ------------------------------------------- | -------- | ----------------------------------------------------- |
| `HTTP_PORT`                                 | http     | Port for the HTTP server (default `4000`)             |
| `WS_PORT`                                   | ws       | Port for the public WebSocket server (default `8080`) |
| `DATABASE_URL`                              | http, ws | PostgreSQL connection                                 |
| `JWT_SECRET`                                | http, ws | Sign and verify session and ticket JWTs               |
| `WEB_ORIGIN`                                | http, ws | Allowed origin and share link base                    |
| `INTERNAL_SECRET`                           | http, ws | Protects internal endpoints                           |
| `WS_INTERNAL_URL`                           | http     | Where the HTTP server calls the WS internal endpoint  |
| `WS_INTERNAL_PORT`                          | ws       | Port for the internal listener                        |
| `WS_INTERNAL_HOST`                          | ws       | Bind address of the internal listener (`127.0.0.1`)   |
| `GEMINI_API_KEY`                            | http     | Free-tier Gemini key (optional: without it AI is off) |
| `GEMINI_MODEL`                              | http     | Default `gemini-3.5-flash`                            |
| `AI_DAILY_LIMIT`                            | http     | `15`                                                  |
| `TEST_DATABASE_URL`                         | tests    | Integration test database (optional, see below)       |
| `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL` | web      | Server addresses                                      |

- **One `.env` at the repo root**, documented by `.env.example`. The servers load it with Node's `--env-file-if-exists`, the web app with `@next/env` in `next.config.js`, and the Prisma CLI with dotenv in `prisma7.config.ts`. In production, variables come from the host.
- **Validation at start.** Each server's `src/config.ts` is the only file that reads `process.env`. It validates its own variables (the "Used by" column) with `parseEnv` and the `envFields` validators from `common`. On failure it prints every problem (never the values) and exits with code 1. All variables are required except the two public ports, `WS_INTERNAL_HOST`, `GEMINI_MODEL` and `GEMINI_API_KEY`. Without `GEMINI_API_KEY` the server starts and AI routes return `503 AI_UNAVAILABLE`.
- Rules: ports 1-65535, `DATABASE_URL` a `postgres(ql)://` URL, `JWT_SECRET` and `INTERNAL_SECRET` at least 32 characters, `WEB_ORIGIN` and `WS_INTERNAL_URL` http(s) URLs, `AI_DAILY_LIMIT` a positive integer.
- The servers also accept `NODE_ENV` (`development`, `test` or `production`, default `development`). It is set by tooling, so it is not in `.env.example`.
- **Web uses only `NEXT_PUBLIC_*`**, read in `apps/web/lib/config.ts` as `process.env.NEXT_PUBLIC_X` so Next.js can inline them. ESLint blocks any other variable in the web app.
- `packages/db` never reads `process.env`. Servers call `getPrisma(config.DATABASE_URL)`.
- `TEST_DATABASE_URL` is read only by `apps/http-server/tests/fixtures/integration/test-env.ts`. It defaults to the docker-compose `postgres-test` service (`localhost:5435/excalidraw_test`, tmpfs). The integration setup refuses any database whose name does not end in `_test` or that is on the dev port 5434, because it empties every table.

## 12. Testing Plan (unit tests with Vitest)

| Area             | What is tested                                                                                  |
| ---------------- | ----------------------------------------------------------------------------------------------- |
| `common` schemas | Valid and invalid elements, DiagramSpec, WS messages, API bodies                                |
| Merge rule       | Higher version wins, nonce tie-break, tombstones, order independence (same result in any order) |
| AI conversion    | DiagramSpec to elements, no overlapping nodes after layout, arrows bound to the right nodes     |
| SVG serializer   | One snapshot per element type, rotation, dashed style, text escaping, bounds and padding        |
| Geometry helpers | Rotated bounding boxes, nearest outline point, arrow endpoint recompute                         |
| Permissions      | `requireRole` ordering, WS role checks for viewers                                              |
| Daily limit      | Reserve, refund on failure, reset on a new UTC day                                              |
| History          | Undo creates new versions and does not touch other users' changes                               |

Canvas rendering is checked by hand with two browser windows before each release.

**Convergence test (task 4.8, `apps/ws-server/convergence/`, `pnpm test:convergence`; not part of `pnpm test`).** Each seed starts a real ws-server on a random port with an in-memory store, and N clients (default 4) running the REAL editor store and WsAdapter (imported from `apps/web`; both run in Node as they are, only `reconnectDelay` was made injectable) over real `ws` sockets. Each client sits behind a chaos proxy that delays messages (order kept), drops connections, pauses the client (both directions held), and survives server restarts. A seeded schedule (one PRNG stream per client plus one for chaos) drives create, move, resize, restyle, reorder, delete, undo, redo, paste, text edit sessions and bound arrows through the store's own actions, with gestures that span time while other clients edit and delete the same "hot" element. Chaos also covers role changes (notified, or lost so the 5-minute re-check, shortened to 300 ms, catches them), a removed member, failing saves that recover, graceful and abrupt server restarts, and a deleted canvas (the 4404 path). After the activity, everything settles (all clients saved, proxies quiet) and the checks run: identical canonical scenes; persisted scene equals them; no deleted element came back (own undo and plain concurrent edits allowed by 3.2 and 8.9, counted); versions never go down outside documented server-wins resets; documented errors only; no lost writes; "saved" is never early; viewer-authored copies never persisted outside the re-check window; a removed user closes within 4 s; rule 18 (a gesture's release bumps above what it held back); a message and flush budget. A failing seed writes a trace (actions, messages, role changes, chaos, timestamps) to a temp folder, is re-run five times ("reproduces k/5"), and the run exits non-zero. A machine-readable summary is written next to the traces. Interleavings come from real sockets, so `--seed N` replays the schedule, not the exact timing. Known bugs are listed in `docs/convergence-findings.md`. CI: the `convergence` job runs `--seeds 10` (task 4.6); on failure it prints the failing seeds and uploads the trace folder as an artifact.

**Reconnect scenarios (task 4.7, `convergence/scenarios.ts`).** `pnpm test:convergence --scenario <name>`, or `fast`, or `all` (every one, about 4 minutes). Each runs on the same world and ends with the same settle and every check above; it only replaces the random chaos loop, adds checks of its own, and has pass thresholds fixed before its first run (printed next to the actual numbers). Scenarios: `long-offline` (6.5 s without network while editing: refused, then black-holed), `restart` (abrupt and graceful restarts with the production 2 s flush, then the 6.5 known-limit measurement: a tab close loses 0 (threshold), a dead network is measured), `revoked-offline` and `deleted-offline` (removed, downgraded, link revoked or canvas deleted while offline), `storm` (50 clients with the production backoff and timeouts, the server in a child process for its own memory numbers: a network blip for everyone with failing ticket requests, then a SIGKILL and a restart 3 s later), `rejected` (a tiny scene cap and update bucket: CANVAS_FULL, RATE_LIMITED, FORBIDDEN), `join-leave` and `join-leave-long` (60 and 600 page loads; rooms, timers, sockets and listeners return to zero; heap growth per cycle), `sleep-wake` (a frozen socket in a hidden tab woken up, and a network flapping 10 times). Checks added for every run: a copy is never sent twice on one connection; a copy refused with CANVAS_FULL or FORBIDDEN and not taken by the server is never sent again; persisted versions never go down across flushes and restarts; a stopped client never asks for a ticket or connects again; a scenario's expected stop happens with exactly that reason; after a canvas deletion, a client that had a `room_state` on the connection the 4404 closed must stop with "deleted by the owner" and only one whose 4404 answered a rejoin with the neutral text. Exemptions stay narrow (unit-tested in `convergence/invariants.test.ts`): a client stopped by a 401 is exempt from "no lost writes" only for copies it never delivered to the server (made offline, or after the stop); every copy it sent is checked. Tickets are one-time in the harness, as in production. CI runs `--scenario fast` (rejected, join-leave, sleep-wake: about 30 s) after the seeds.

## 13. Suggested Build Order

1. **Setup:** monorepo, `common`, `db` with first migration, CI running tests.
2. **Auth and dashboard:** signup, signin, `/auth/me`, canvas CRUD, protected routes.
3. **Core editor (guest mode first):** Stage, layers, viewport, tools, selection and transform, styling, history, `LocalAdapter`.
4. **Export:** JSON, PNG, then the SVG serializer.
5. **WS server and sync:** rooms, merge, persistence, `WsAdapter`, cursors, presence, reconnect.
6. **Sharing:** share links, join flow, members list, internal notify endpoints.
7. **AI:** Gemini call, layout, conversion, prompt panel, daily limit.
8. **Polish:** performance pass (culling, batching), shortcuts dialog, dark theme, account deletion.

## 14. Open Items

- **Text width on the server:** the layout uses an estimate (0.6 x font size per character). If boxes look too tight or wide, move layout to the client where Konva can measure real text.
- **Whole-array saves:** fine for v1, but plan a per-element table if canvases grow large.
- **Single WS instance:** horizontal scaling needs Redis. Not needed for v1.
- **Hosting:** undecided, and it affects cookie settings (section 10).
- **Gemini model ID:** confirm `gemini-3.5-flash` in Google AI Studio before the first AI call.
- **Final Gemini model:** `gemini-3.8-flash` hung (60 s+) on the free tier in testing; retest and pick the final model in task 5.7.
