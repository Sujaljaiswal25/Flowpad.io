# PRD: Excalidraw Clone (Collaborative Whiteboard with AI Text-to-Diagram)

**Version:** 0.2 (Draft) · **Date:** October 12, 2026 · **Status:** For review

## 1. Overview

We are building a web-based whiteboard similar to Excalidraw, with clean shapes in v1 and a hand-drawn style planned for later. Users can draw shapes, write text, connect elements with arrows, and organise ideas on an infinite canvas. Two things set our product apart: an **AI bot that turns a text prompt into a diagram** (for example, "create CI/CD flow diagram"), and **real-time collaboration** on the same canvas.

The project is a **monorepo** with three apps: a **Next.js frontend**, an **HTTP server** (REST API) and a **WebSocket server** (real-time sync). The canvas is rendered with **Konva.js**.

## 2. Goals and Non-Goals

### Goals

- Give users a fast, simple canvas for sketching diagrams, flows and wireframes.
- Let users generate a first-draft diagram from a text prompt and then edit it by hand.
- Let multiple people edit the same canvas at the same time, with live cursors.
- Let users save and export their work as PNG, SVG and JSON.
- Keep the architecture clean: a shared monorepo with shared types between all three apps.

### Non-Goals (for v1)

- Native mobile apps (the web app should work on tablets, but there is no separate app).
- Offline-first editing with full conflict resolution.
- Voice or video chat inside the workspace.
- Enterprise features such as SSO, audit logs and billing.
- Importing files from other tools (Figma, Miro, Lucidchart).

## 3. Target Users

| Persona                   | Need                                                            |
| ------------------------- | --------------------------------------------------------------- |
| **Developer / Architect** | Quickly sketch system designs, CI/CD pipelines and ER diagrams. |
| **Student / Teacher**     | Draw explanations and share them in a live session.             |
| **Product / Design team** | Brainstorm, make flows and wireframes together.                 |
| **Casual user**           | Just open a canvas and draw, with no learning curve.            |

## 4. Architecture Summary

### 4.1 Monorepo structure (proposed)

```
/apps
  /web          -> Next.js frontend (UI, Konva canvas)
  /http-server  -> REST API (auth, canvases, AI, export metadata)
  /ws-server    -> WebSocket server (real-time collaboration)
/packages
  /common       -> shared types, zod schemas, constants
  /db           -> database client and schema
  /ui           -> shared UI components
  /config       -> eslint, tsconfig, tailwind presets
```

### 4.2 Responsibilities

| Component            | Responsibility                                                                                                             |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **Next.js (web)**    | Pages, auth screens, dashboard, canvas editor, toolbar, export, AI prompt panel.                                           |
| **HTTP server**      | Sign up and sign in, JWT issue and verify, canvas CRUD, invites and permissions, AI generation endpoint, canvas snapshots. |
| **WebSocket server** | Rooms per canvas, broadcasting element changes, cursor presence, join and leave events, persisting updates.                |
| **Konva.js**         | Rendering shapes, hit detection, drag, resize, rotate, selection and transforms on the client.                             |

### 4.3 Stack (decided)

TypeScript everywhere; a package manager and build tool for the monorepo (Turborepo with pnpm is a good fit); PostgreSQL with Prisma 7 as the ORM; the `ws` library for the WebSocket server; zod for shared validation; the Google Gemini API (free-tier key) for text-to-diagram.

## 5. Feature Requirements

Priority key: **P0** = must have for launch, **P1** = should have, **P2** = nice to have.

### 5.1 Feature 1: Authentication

**Summary:** Users must have an account to save canvases and collaborate.

| ID     | Requirement                                                                                                                    | Priority |
| ------ | ------------------------------------------------------------------------------------------------------------------------------ | -------- |
| AUTH-1 | Sign up with email and password (validated, password hashed with bcrypt or argon2).                                            | P0       |
| AUTH-2 | Sign in and sign out; session via JWT (access token, optionally refresh token in an httpOnly cookie).                          | P0       |
| AUTH-3 | Protected routes in Next.js (dashboard, canvas) via middleware.                                                                | P0       |
| AUTH-4 | WebSocket connections must be authenticated with the token during the handshake.                                               | P0       |
| AUTH-5 | OAuth sign-in (Google, GitHub).                                                                                                | P1       |
| AUTH-6 | Forgot / reset password by email.                                                                                              | P1       |
| AUTH-7 | Guest mode: draw without an account (nothing is saved to the cloud; AI is unavailable); saving and collaboration need sign-in. | P1       |

**Acceptance criteria:**

- A new user can register and land on their dashboard within a few clicks.
- An unauthenticated request to a protected API returns `401`.
- A WebSocket connection with a missing or invalid token is closed immediately.

### 5.2 Feature 2: Text to Diagram (AI Bot)

**Summary:** AI is available to signed-in users only; guests get the plain canvas. A signed-in user types a prompt such as "create CI/CD flow diagram" in a chat-style panel, and the bot places a diagram on the canvas.

**How it works (proposed pipeline):**

1. The user sends a prompt from the AI panel to the HTTP server.
2. The server calls the Gemini API with a strict system prompt and asks for **structured JSON only**: a list of nodes (id, label, shape type), edges (from, to, label) and optional groups.
3. The server validates the JSON with a shared zod schema, and retries once if it is invalid.
4. An **auto-layout step** (for example dagre or ELK) computes x and y positions so nothing overlaps.
5. The result is converted into our canvas element format and returned to the client.
6. The client inserts the elements on the canvas as one undoable action, then centres the view on them.

| ID   | Requirement                                                                                                  | Priority |
| ---- | ------------------------------------------------------------------------------------------------------------ | -------- |
| AI-1 | Prompt input panel with a send button and a loading state. Guests see a "sign in to use AI" message instead. | P0       |
| AI-2 | Generate flowcharts and process flows (rectangles, diamonds, ellipses, arrows with labels).                  | P0       |
| AI-3 | Output is validated against a schema; invalid output shows a friendly error and a retry option.              | P0       |
| AI-4 | Generated elements are normal elements: fully editable, movable and deletable.                               | P0       |
| AI-5 | Inserting a generated diagram is a single undo step.                                                         | P0       |
| AI-6 | Follow-up prompts that modify the existing diagram ("add a testing stage after build").                      | P1       |
| AI-7 | Support more diagram types: architecture, sequence, ER, mind map.                                            | P1       |
| AI-9 | Daily limit of 15 AI prompts per signed-in user; section 5.6 covers what happens at the limit.               | P0       |

**Acceptance criteria:**

- Prompt "create CI/CD flow diagram" produces a connected diagram of 5 to 12 nodes (for example commit, build, test, security scan, deploy to staging, deploy to production) with no overlapping nodes.
- All arrows are attached to the right nodes and stay attached when a node is moved.
- The user always sees either a diagram or a clear error within a reasonable time (target: under 15 seconds for a typical prompt).

### 5.3 Feature 3: Export and Save to File (PNG, SVG, JSON)

| ID    | Requirement                                                                                                                | Priority |
| ----- | -------------------------------------------------------------------------------------------------------------------------- | -------- |
| EXP-1 | **PNG export:** whole canvas or current selection, with options for scale (1x, 2x, 3x), background on or off, and padding. | P0       |
| EXP-2 | **JSON export:** full scene (elements, app state, version) as a downloadable `.json` file.                                 | P0       |
| EXP-3 | **JSON import:** load a previously exported file onto a canvas, with schema validation.                                    | P0       |
| EXP-4 | **SVG export:** vector output of the scene or selection, built with our own serializer.                                    | P0       |
| EXP-5 | Copy to clipboard as PNG.                                                                                                  | P1       |
| EXP-6 | Export dialog with a live preview.                                                                                         | P1       |
| EXP-7 | Embed scene data inside the exported PNG or SVG so it can be re-imported.                                                  | P2       |

**Notes:**

- Konva supports PNG export directly (`toDataURL` / `toBlob`) but **has no built-in SVG export**. We need our own serializer that maps each element type (rectangle, ellipse, diamond, line, arrow, text, freehand) to SVG markup (decided: we build it ourselves). This is a known technical risk (see section 11).
- The JSON format must carry a `version` field so we can migrate older files later.

### 5.4 Feature 4: Full Editor Features

The editor is the core of the product, so this is the largest feature.

**Drawing tools**

| ID   | Requirement                                                                                            | Priority |
| ---- | ------------------------------------------------------------------------------------------------------ | -------- |
| ED-1 | Tools: selection, hand (pan), rectangle, diamond, ellipse, line, arrow, freehand pencil, text, eraser. | P0       |
| ED-2 | Hand-drawn (sketchy) look as an optional style; v1 ships with clean shapes only.                       | P2       |
| ED-3 | Image insert (upload or paste). **Status: done** (1.14b, U7; checked in U9).                           | P1       |
| ED-4 | Frames or sections to group content.                                                                   | P2       |

**Element manipulation**

| ID    | Requirement                                                      | Priority |
| ----- | ---------------------------------------------------------------- | -------- |
| ED-5  | Select (click, shift-click, drag-box), move, resize, rotate.     | P0       |
| ED-6  | Multi-select with group and ungroup.                             | P0       |
| ED-7  | Duplicate (Ctrl/Cmd+D, alt-drag), copy, cut, paste.              | P0       |
| ED-8  | Delete with the Delete or Backspace key.                         | P0       |
| ED-9  | Layer ordering: bring to front, send to back, forward, backward. | P0       |
| ED-10 | Lock and unlock elements.                                        | P1       |
| ED-11 | Align and distribute multiple elements.                          | P1       |
| ED-12 | Snapping to other elements and an optional grid.                 | P1       |

**Connectors**

| ID    | Requirement                                                     | Priority |
| ----- | --------------------------------------------------------------- | -------- |
| ED-13 | Arrows can bind to shapes and follow them when the shapes move. | P0       |
| ED-14 | Text inside shapes (double-click to edit) and labels on arrows. | P0       |

**Styling**

| ID    | Requirement                                                                              | Priority |
| ----- | ---------------------------------------------------------------------------------------- | -------- |
| ED-15 | Stroke colour, fill colour, stroke width, stroke style (solid, dashed, dotted), opacity. | P0       |
| ED-16 | Text options: font family, size, alignment.                                              | P0       |
| ED-17 | Rounded corners and arrowhead options. **Status: done** (U6.3; checked in U9).           | P1       |

**Canvas and productivity**

| ID    | Requirement                                                                                                                         | Priority |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------- | -------- |
| ED-18 | Infinite canvas with pan (space-drag, middle mouse, hand tool) and zoom (scroll, pinch, buttons).                                   | P0       |
| ED-19 | Undo and redo (Ctrl/Cmd+Z, Shift+Z) with a sensible history.                                                                        | P0       |
| ED-20 | Keyboard shortcuts for all main tools, with a shortcuts help dialog. **Status: done** (U6.5; keyboard pass in U9).                  | P0       |
| ED-21 | Autosave to the backend (debounced) with a visible "saved" status.                                                                  | P0       |
| ED-22 | Dark and light theme. **Status: open** (built in U1; U9 found 4 of 10 remote cursor colours under 3:1 on the dark canvas, LLD 7.4). | P1       |
| ED-23 | Library of reusable shapes or templates.                                                                                            | P2       |
| ED-24 | Touch and stylus support (pinch zoom, pressure for freehand).                                                                       | P2       |

**Acceptance criteria:**

- All P0 tools work with mouse and keyboard, and the canvas stays smooth with at least 1,000 elements on a typical laptop.
- Undo and redo correctly reverse every user action, including grouped actions such as pasting several elements.
- Refreshing the page never loses saved work.

### 5.5 Feature 5: Collaborative Workspace

**Summary:** Users can invite others to a canvas and work on it together in real time.

| ID     | Requirement                                                                                                                                                                                                                                                      | Priority |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| COL-1  | Create a canvas and invite people by shareable link (email invites come after v1); opening a link requires an account, so guests are sent to sign in first.                                                                                                      | P0       |
| COL-2  | Roles: **Owner**, **Editor**, **Viewer**. Viewers cannot change anything; this is enforced on the server, not just in the UI.                                                                                                                                    | P0       |
| COL-3  | Real-time sync of element create, update and delete across all connected users.                                                                                                                                                                                  | P0       |
| COL-4  | Live cursors with the user's name and colour.                                                                                                                                                                                                                    | P0       |
| COL-5  | Presence list showing who is online in the canvas.                                                                                                                                                                                                               | P0       |
| COL-6  | Conflict handling when two users edit the same element at once (see 6.3).                                                                                                                                                                                        | P0       |
| COL-7  | Reconnection: if the connection drops, the client reconnects and syncs missed changes.                                                                                                                                                                           | P0       |
| COL-8  | Follow mode (follow another user's viewport).                                                                                                                                                                                                                    | P2       |
| COL-9  | Comments pinned on the canvas.                                                                                                                                                                                                                                   | P2       |
| COL-11 | Laser pointer (`K`): a trail that fades out about 1 s after it is drawn, for pointing during a call or presentation. Never saved, never in undo or export. Guests and viewers can use it; in a shared canvas the others see it in the pointer's presence colour. | P1       |
| COL-10 | Link-sharing settings: off, view only, or can edit. Owner can revoke access at any time.                                                                                                                                                                         | P0       |

**Acceptance criteria:**

- A change made by one user appears for the others within a few hundred milliseconds on a normal connection.
- Two users editing at once never end up with different canvases after both are idle (eventual consistency).
- A removed user is disconnected and cannot reconnect.

### 5.6 Usage Limits

Signed-in users get 15 AI prompts per day. Guests cannot use AI. At the limit, new prompts are blocked and a clear message is shown.

| User type      | AI prompts per day   | How it is counted |
| -------------- | -------------------- | ----------------- |
| Signed-in user | 15                   | By user ID        |
| Guest          | 0 (AI needs sign-in) | Not applicable    |

- At the limit, the API returns `429` and the UI shows "You have reached your daily limit." The prompt box stays disabled until the counter resets.
- The counter resets every day at 00:00 UTC (default, easy to change).
- Limits are config values, not hard-coded, so they can change without a release.
- There is no cap on the number of canvases in v1. Drawing, editing, export and collaboration are not limited.
- Guests cannot use AI, so nothing is counted for them.

### 5.7 Privacy and Data

The defaults below keep users in control of their data and store only what the product needs.

| Area                | Rule                                                                                                                                                                                                                                                                  |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Account deletion    | Users can delete their account in settings. Their profile, owned canvases and memberships are permanently deleted at once (hard delete, no recovery). Canvases owned by others are untouched; the user is only removed from them.                                     |
| Deleted canvases    | Permanently deleted at once. There is no trash.                                                                                                                                                                                                                       |
| Canvas retention    | Kept until the owner deletes them.                                                                                                                                                                                                                                    |
| Guest data          | Stays in the browser only. The server stores nothing about guests.                                                                                                                                                                                                    |
| Data sent to Gemini | Only the prompt text and, for follow-up prompts, the labels of the elements involved. No name, email or other personal data.                                                                                                                                          |
| AI prompts          | Not stored. A prompt is used only to make the request to Gemini and is then discarded. The generated diagram is saved as normal canvas elements.                                                                                                                      |
| Third-party notice  | The UI states that prompts are processed by Google Gemini and should not contain confidential information. Free-tier data terms can differ from paid terms (Google may use free-tier content to improve its products), so check Google's current terms before launch. |
| Security basics     | Passwords hashed, tokens in httpOnly cookies, prompt text kept out of application logs.                                                                                                                                                                               |

## 6. Key Technical Design Points

### 6.1 Element data model

Each canvas element is a plain JSON object, independent of Konva, so the same data can be saved, exported, synced and generated by AI:

```
{
  id, type, x, y, width, height, angle,
  strokeColor, fillColor, strokeWidth, strokeStyle, opacity,
  text?, fontSize?, fontFamily?, points?,
  startBinding?, endBinding?,
  groupIds[], zIndex, locked,
  version, versionNonce, isDeleted, updatedAt
}
```

Konva nodes are created from this data (one-way: data to render). Deleted elements are kept as `isDeleted: true` (soft delete) so sync does not lose deletions.

### 6.2 Database entities (high level)

| Entity           | Main fields                                                                               |
| ---------------- | ----------------------------------------------------------------------------------------- |
| **User**         | id, name, email, passwordHash, avatar, createdAt                                          |
| **Canvas**       | id, title, ownerId, scene (JSON) or elements, thumbnail, linkAccess, createdAt, updatedAt |
| **CanvasMember** | canvasId, userId, role (OWNER / EDITOR / VIEWER)                                          |
| **Invite**       | id, canvasId, role, token, expiresAt (link-based; email field added later)                |
| **UsageCounter** | userId, date, aiPromptCount                                                               |

### 6.3 Real-time sync strategy

Decision: Option A for v1. Option B stays here for reference:

- **Option A (chosen for v1): element-level last-write-wins.** Each element carries `version` and `versionNonce`. When updates arrive, the higher version wins and the nonce breaks ties. This is how Excalidraw works, is simple, and fits a plain WebSocket server.
- **Option B: CRDT (for example Yjs).** Better merge behaviour and offline support, but adds complexity and changes how the WebSocket server and persistence work.

### 6.4 WebSocket events (draft)

| Direction        | Event                       | Purpose                                    |
| ---------------- | --------------------------- | ------------------------------------------ |
| Client to server | `join_room`                 | Join a canvas room (token and canvasId).   |
| Client to server | `leave_room`                | Leave the room.                            |
| Client to server | `elements_update`           | Send created, changed or deleted elements. |
| Client to server | `cursor_move`               | Send pointer position (throttled).         |
| Server to client | `room_state`                | Full scene and the list of users on join.  |
| Server to client | `elements_update`           | Broadcast other users' changes.            |
| Server to client | `cursor_update`             | Other users' cursors.                      |
| Server to client | `user_joined` / `user_left` | Presence updates.                          |
| Server to client | `error`                     | Permission or validation error.            |

The WebSocket server must validate every message against the shared zod schemas and check the user's role before accepting changes.

### 6.5 HTTP API (draft)

| Method and path                                        | Purpose                               |
| ------------------------------------------------------ | ------------------------------------- |
| `POST /auth/signup`, `POST /auth/signin`               | Register and log in.                  |
| `GET /auth/me`                                         | Current user.                         |
| `POST /canvases`, `GET /canvases`, `GET /canvases/:id` | Create, list and fetch canvases.      |
| `PATCH /canvases/:id`, `DELETE /canvases/:id`          | Rename, update and delete.            |
| `POST /canvases/:id/invite`                            | Generate a share link (view or edit). |
| `PATCH /canvases/:id/members/:userId`                  | Change role or remove a member.       |
| `POST /canvases/:id/ai/generate`                       | Text-to-diagram.                      |

## 7. Non-Functional Requirements

| Area                | Requirement                                                                                                                              |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **Performance**     | Smooth pan and zoom at 60 fps with up to 1,000 elements. Use Konva layers wisely and avoid re-rendering the whole stage on every change. |
| **Latency**         | Collaboration updates delivered to other users in under about 300 ms on a normal connection.                                             |
| **Security**        | Hashed passwords, JWT validation on both servers, role checks on every write, input validation, rate limiting, CORS and secure cookies.  |
| **Reliability**     | Autosave plus a periodic snapshot from the WebSocket server so a server restart does not lose work.                                      |
| **Scalability**     | The WebSocket server should be designed so it can later scale horizontally (for example Redis pub/sub between instances).                |
| **Accessibility**   | Keyboard-reachable toolbar, visible focus states, good colour contrast.                                                                  |
| **Browser support** | Latest Chrome, Edge, Firefox and Safari.                                                                                                 |
| **Code quality**    | Shared types in `/packages/common`, strict TypeScript, linting, and CI for lint, typecheck and tests.                                    |

### 7.1 Testing

Version 1 uses light unit testing and no end-to-end tests.

- Use a unit test runner such as Vitest, run in CI on every pull request.
- Cover logic that is easy to break and cheap to test: shared zod schemas, AI JSON validation and conversion to elements, auto-layout output, the SVG serializer for each element type, version and versionNonce merge rules, role checks and the daily-limit counter.
- Skip UI and end-to-end tests for now. Test the canvas and real-time sync by hand with two browser windows before each release.

## 8. Success Metrics

| Metric                                                      | Target (first 3 months after launch)              |
| ----------------------------------------------------------- | ------------------------------------------------- |
| Sign-up to first canvas created                             | At least 70% of new users                         |
| AI generation success rate (valid diagram on the first try) | At least 85%                                      |
| Share of canvases with 2 or more collaborators              | At least 20%                                      |
| Median realtime update latency                              | Under 300 ms                                      |
| Export usage                                                | At least 30% of active users export at least once |
| Crash-free editor sessions                                  | At least 99%                                      |

## 9. Release Plan

| Phase                           | Scope                                                                                               | Outcome                                  |
| ------------------------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| **Phase 0: Setup**              | Monorepo, shared packages, CI, database schema, base Next.js app.                                   | Project skeleton running.                |
| **Phase 1: Auth + Core Editor** | Auth, dashboard, canvas with core tools, selection and transform, styling, undo and redo, autosave. | Single-user whiteboard (internal alpha). |
| **Phase 2: Export**             | PNG, JSON export and import, then SVG.                                                              | Users can save work to a file.           |
| **Phase 3: Collaboration**      | WebSocket rooms, live sync, cursors, presence, invites and roles.                                   | Multi-user canvas (beta).                |
| **Phase 4: AI Text-to-Diagram** | Prompt panel, LLM pipeline, schema validation, auto-layout, insert as editable elements.            | AI feature (beta).                       |
| **Phase 5: Polish and Launch**  | Performance, accessibility, P1 features, docs, monitoring.                                          | Public launch (v1.0).                    |

If the team wants the AI feature earlier (it is the main differentiator), Phase 4 can run in parallel with Phase 3, since it only depends on the element data model from Phase 1.

## 10. Dependencies

- A Google Gemini API key (free tier) with the model gemini-3.5-flash, kept in an environment variable so it can be swapped, used for text-to-diagram; free-tier quotas may cap total daily generations.
- A PostgreSQL database (managed or self-hosted).
- An email service for password reset (email invites are out of v1).
- Hosting (platform to be decided later) for three deployable apps (frontend, HTTP server, WebSocket server). Note that the WebSocket server needs a host that supports long-lived connections.

## 11. Risks and Mitigations

| Risk                                                | Impact                              | Mitigation                                                                                                   |
| --------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Konva has no native SVG export.                     | EXP-4 takes more effort.            | Build a custom element-to-SVG serializer early and test it against every element type.                       |
| Konva performance with many elements.               | Laggy canvas.                       | Layer splitting, caching, only rendering visible elements, and a performance budget in testing.              |
| LLM returns invalid or messy diagrams.              | Poor AI experience.                 | Structured JSON output, schema validation, retry, auto-layout instead of trusting AI coordinates.            |
| Sync conflicts and race conditions.                 | Canvases diverge between users.     | Versioned elements, soft deletes, full-state resync on reconnect, and tests with simulated multiple clients. |
| Arrow binding and text editing are tricky in Konva. | Editor feels worse than Excalidraw. | Prototype these two early in Phase 1.                                                                        |
| AI cost and abuse.                                  | Unexpected bills.                   | Per-user rate limits, prompt length caps and usage tracking.                                                 |
| WebSocket server loses data on crash.               | Lost work.                          | Frequent debounced persistence and periodic snapshots.                                                       |

## 12. Decisions

All questions are decided. Only the hosting platform stays open, and we will pick it later.

| #   | Question         | Decision                                                                                                                                                     |
| --- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Sync approach    | Option A: element-level last-write-wins (version + versionNonce).                                                                                            |
| 2   | Database and ORM | PostgreSQL with Prisma 7.                                                                                                                                    |
| 3   | LLM provider     | Google Gemini API on a free-tier key, model gemini-3.5-flash (set by environment variable).                                                                  |
| 4   | Hand-drawn look  | Not in v1. Start with clean shapes.                                                                                                                          |
| 5   | Guest users      | Yes. Guests can draw without signing up. AI, saving and collaboration need sign-in, and opening a shared link needs an account.                              |
| 6   | Sharing          | Link-based sharing only for now; email invites later.                                                                                                        |
| 7   | Usage limits     | 15 AI prompts per day for signed-in users; guests have no AI. At the limit the user sees a "daily limit reached" message (section 5.6). No canvas cap in v1. |
| 8   | SVG export       | Our own serializer.                                                                                                                                          |
| 9   | Privacy and data | Defaults set in section 5.7: hard delete on account deletion, no trash, no stored AI prompts.                                                                |
| 10  | Deployment       | Platform to be decided later.                                                                                                                                |
| 11  | Testing          | Light unit tests only; no end-to-end tests in v1 (section 7.1).                                                                                              |

## 13. Out of Scope for v1 (Future Ideas)

- Version history with restore points.
- Comments and mentions.
- Templates gallery and shape libraries.
- Public embed (iframe) of a canvas.
- AI actions beyond generation: "clean up layout", "explain this diagram", "convert to Mermaid".
- Teams and workspaces with billing.
