# Implementation Plan: Excalidraw Clone (AI-Assisted, Phase by Phase)

**l****oc****Version:** 0.1 (Draft) · **Date:** October 13, 2026 · **Based on:** PRD v0.2 and LLD v0.1

**UI track:** the UI and UX work (theme, primitives, landing, auth, dashboard, settings, editor chrome, images, states, accessibility) is planned separately in [`UI-PLAN.md`](UI-PLAN.md) (tasks U0 to U9), next to the phases below; `CLAUDE.md` "Current phase" says where it stands.

## 1. Goal and Assumptions

Ship v1 fast without losing quality by building in thin, shippable phases, doing the riskiest work early, and using an AI coding assistant (for example Claude Code) with strict guardrails.

**Assumptions** (change these and the dates move):

- 1 to 2 developers, each using an AI coding assistant for most of the code.
- Estimates are working days per phase for **one developer** with AI help. Treat them as ranges, not promises. A second developer can take the parallel work listed in some phases.
- Hosting is decided later (PRD). Nothing blocks on it until Phase 6.

## 2. How Work Is Prioritized

1. **PRD priority first.** P0 before P1 before P2.
2. **Then risk.** Hard, uncertain work goes early so surprises appear while there is time to react. The three big risks are Konva interactions (transform, arrow binding, text overlay), SVG output matching the canvas, and sync convergence between users.
3. **Then dependencies.** Element model and editor, then export, then accounts and cloud save, then collaboration, then AI.
4. **Always shippable.** Every phase ends with something you can demo.

AI comes after collaboration because it is cheap (3 to 5 days) and easier on a stable editor. If you need an AI demo earlier, Phase 5 can move before Phase 4 with no rework, because generated elements enter through the same `commit()` path as any other edit.

## 3. Plan at a Glance

| Phase                          | Goal                                | Estimate (1 dev) | Milestone                      |
| ------------------------------ | ----------------------------------- | ---------------- | ------------------------------ |
| 0. Foundation                  | Skeleton, CI, schemas, AI context   | 2 to 3 days      | Repo runs end to end           |
| 1. Core editor (guest)         | All drawing tools, local autosave   | 10 to 14 days    | M1a: working whiteboard        |
| 2. Export and import           | PNG, JSON, SVG                      | 3 to 4 days      | M1: shippable guest whiteboard |
| 3. Auth, dashboard, cloud save | Accounts and saved canvases         | 6 to 8 days      | M2: cloud saving               |
| 4. Collaboration               | Share links, roles, live cursors    | 5 to 7 days      | M3: collaboration beta         |
| 5. AI text-to-diagram          | Prompt to diagram                   | 3 to 5 days      | M4: AI beta                    |
| 6. Polish and launch           | Hardening, account deletion, deploy | 5 to 7 days      | M5: v1.0                       |

**Total:** about 34 to 48 working days. That is roughly 7 to 10 weeks for one developer, or 5 to 7 weeks with two.

## 4. AI-Assisted Workflow (applies to every phase)

### 4.1 Set up the AI first (Phase 0)

- Create a root `CLAUDE.md` (or the equivalent for your tool) with: stack and folder layout, the commands to run (`pnpm dev`, `pnpm typecheck`, `pnpm lint`, `pnpm test`), coding rules and a never-do list.
- Put the PRD and LLD in `/docs` as markdown and link them from `CLAUDE.md`, so the AI reads the real contracts instead of guessing.
- Rules to write down: all element changes go through `commit()`; Konva nodes never hold state; every input is validated with a zod schema from `common`; every canvas route uses `requireRole`; never store tokens in localStorage; never log prompts.
- Update `CLAUDE.md` whenever a decision changes.

### 4.2 The loop for every task

1. **Plan:** ask for a short plan first and check it against the LLD section.
2. **Small slices:** one task is one thin vertical slice and one commit. Avoid prompts like _build the whole editor_.
3. **Tests first for pure logic:** for code in `common` (merge rule, geometry, SVG serializer, layout), have the AI write the tests, then the code.
4. **Machine checks:** typecheck, lint and unit tests must pass before you read the diff.
5. **Human review:** read every diff using the checklist in 4.4.
6. **Browser check:** for canvas and real-time work, run it and try it by hand. Unit tests cannot catch a bad feel or a flicker.
7. **Fresh-eyes review:** ask a second AI session to review the diff against the LLD before merging.

### 4.3 What to delegate and what to check closely

| Delegate (normal review)                                            | Write or review very closely                                             |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Boilerplate, config, Prisma migrations, zod schemas                 | Auth, JWT, cookies, password handling                                    |
| CRUD routes and dashboard UI                                        | Permission checks (HTTP roles and WebSocket roles)                       |
| Geometry helpers, SVG serializer, dagre conversion, and their tests | Merge logic and reconnect behavior                                       |
| Toolbar, panels, dialogs, shortcuts                                 | Konva drag, transform and arrow-binding handlers (verify in the browser) |
| Test data, seed scripts, README                                     | Gemini system prompt, output validation, anything touching secrets       |

### 4.4 Review checklist for every PR

- Does it match the LLD (types, endpoint shape, message format)?
- Are inputs validated with the shared zod schema?
- Is the role checked on the server, not only hidden in the UI?
- Is there any secret, token or prompt text in code, logs or localStorage?
- Are there tests for the logic, and are typecheck, lint and tests green?
- Tried in the browser (for canvas work) with no console errors?

### 4.5 Example prompts

```
Implement shouldAccept and mergeElements in packages/common following LLD section 3.2.
Write Vitest tests first: higher version wins, nonce tie-break, tombstones, and the same
result in any arrival order. Touch only packages/common. Run pnpm test and fix failures.
```

```
Implement the rectangle and ellipse renderers in apps/web with react-konva following LLD 8.4.
Elements come from the Zustand store. Memoize each element by id and version.
Do not add new state. Show me the plan before writing code.
```

```
Review this diff against LLD sections 6.3 to 6.6. List any place where a VIEWER could change
a canvas, or where a message is not validated. Do not edit files.
```

### 4.6 Pitfalls to avoid

- AI can invent Konva or Next.js APIs, or use old versions. Pin versions and check the official docs when something looks off.
- Keep context small. Point to the exact LLD section and files instead of pasting everything.
- Do not let one prompt rewrite many files. Commit often so a bad change is easy to undo.
- Watch for security shortcuts: open CORS, tokens in localStorage, skipped role checks.
- For parallel AI sessions, give each its own git worktree and its own package.

## 5. Phase 0: Foundation (2 to 3 days)

**Goal:** a skeleton that builds, tests and runs all three apps, with the AI already set up.

| #   | Task                                                                                                                                | Priority | Done when                                           |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------- |
| 0.1 | Monorepo: pnpm and Turborepo, `apps/web`, `apps/http-server`, `apps/ws-server`, `packages/common`, `packages/db`, `packages/config` | P0       | `pnpm dev` starts all three apps                    |
| 0.2 | `CLAUDE.md` and `/docs` with the PRD and LLD                                                                                        | P0       | AI can answer questions about the LLD from the repo |
| 0.3 | Strict TypeScript, ESLint, Prettier, pre-commit hook                                                                                | P0       | Bad code is blocked at commit                       |
| 0.4 | Vitest in `common`, GitHub Actions: install, typecheck, lint, test                                                                  | P0       | CI is green on a pull request                       |
| 0.5 | `packages/db`: Prisma schema from LLD section 4, Postgres in Docker Compose, first migration                                        | P0       | Migration applies to a clean database               |
| 0.6 | `packages/common`: element type, zod schemas, `shouldAccept` with tests, `DiagramSpec`                                              | P0       | Merge tests pass                                    |
| 0.7 | `.env.example` and env validation with zod at server start                                                                          | P0       | Server refuses to start with a missing variable     |

**AI tip:** let the AI scaffold most of this, but read the Prisma schema and zod schemas yourself, because every later phase depends on them.

## 6. Phase 1: Core Editor, Guest Mode (10 to 14 days)

**Goal:** a full local whiteboard at `/draw` with no backend. This is the largest phase and the heart of the product. Work in three slices so you can test as you go.

**Slice 1A: canvas basics (about 5 days)**

| #   | Task                                                                                       | Priority | Done when                                    |
| --- | ------------------------------------------------------------------------------------------ | -------- | -------------------------------------------- |
| 1.1 | Zustand store, `commit()`, `SyncAdapter` interface, `LocalAdapter` (localStorage autosave) | P0       | Refresh keeps the drawing                    |
| 1.2 | Stage, three layers, pan and zoom (ED-18)                                                  | P0       | Zoom keeps the point under the pointer fixed |
| 1.3 | Renderers: rectangle, ellipse, diamond, line, arrow, text (LLD 8.4)                        | P0       | Each type renders from element data          |
| 1.4 | Draw tools with draft element, toolbar, keyboard shortcuts (ED-1, ED-20)                   | P0       | Every tool draws and returns to select       |
| 1.5 | Select, move, delete, selection box, Shift-click (ED-5, ED-8)                              | P0       | Multi-select and drag work                   |

**Slice 1B: editing power (about 4 days)**

| #   | Task                                                                              | Priority | Done when                                |
| --- | --------------------------------------------------------------------------------- | -------- | ---------------------------------------- |
| 1.6 | Transformer: resize and rotate, single and multi-select (ED-5)                    | P0       | Scale resets to 1 and data stays correct |
| 1.7 | Style panel: colors, stroke width and style, opacity, text options (ED-15, ED-16) | P0       | Changes apply to the whole selection     |
| 1.8 | Undo and redo as new versions (ED-19)                                             | P0       | 100 steps undo and redo cleanly          |
| 1.9 | Copy, cut, paste, duplicate, layer order, group and ungroup (ED-6, ED-7, ED-9)    | P0       | Pasted items get new ids                 |

**Slice 1C: the hard parts (about 4 days)**

| #    | Task                                                                                                                                     | Priority | Done when                                    |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------- |
| 1.10 | Text editing overlay, text inside shapes, arrow labels (ED-14)                                                                           | P0       | Double-click edits text and resizes the box  |
| 1.11 | Arrow binding to shapes (ED-13)                                                                                                          | P0       | Arrows follow shapes when they move          |
| 1.12 | Freedraw and eraser (ED-1)                                                                                                               | P0       | Smooth strokes with simplified points        |
| 1.13 | Viewport culling, memoization, 1,000-element test scene                                                                                  | P0       | About 60 fps pan and drag on a normal laptop |
| 1.14 | Lock, align and distribute, snapping, image insert, dark theme, rounded corners and arrowheads (ED-3, ED-10, ED-11, ED-12, ED-17, ED-22) | P1       | Each works; cut first if time is short       |

**AI tips:** put pure geometry (bounds, hit tests, nearest outline point, arrow endpoint recompute) in `common` and have the AI write it test-first. For Konva handlers, build one tool at a time and check each in the browser. When something looks wrong, describe it or paste a screenshot, and give the exact LLD section.

**Parallel work (2nd dev):** the toolbar, style panel and shortcuts dialog while the first dev does the stage and renderers.

**Exit check (M1a):** draw a 30-element diagram with all tools, undo and redo it, refresh, and nothing is lost.

## 7. Phase 2: Export and Import (3 to 4 days)

**Goal:** users can save their work as files. After this phase the guest whiteboard is shippable (M1).

| #   | Task                                                                                    | Priority | Done when                                     |
| --- | --------------------------------------------------------------------------------------- | -------- | --------------------------------------------- |
| 2.1 | JSON export and import with zod validation and a Replace or Add dialog (EXP-2, EXP-3)   | P0       | Round trip gives an identical scene           |
| 2.2 | PNG export from an off-screen stage: scale, background, padding, selection only (EXP-1) | P0       | No cursors or handles in the image            |
| 2.3 | SVG serializer in `common` with one snapshot test per element type (EXP-4)              | P0       | SVG opens in a browser and matches the canvas |
| 2.4 | Export dialog with live preview (EXP-6)                                                 | P1       | Preview updates with options                  |
| 2.5 | Copy PNG to clipboard (EXP-5)                                                           | P1       | Paste works in another app                    |
| 2.6 | Embed scene data in PNG and SVG (EXP-7)                                                 | P2       | Re-import from the image works                |

**AI tip:** the SVG serializer is a great delegation target because it is pure and testable. Generate a sample scene with every element type, export it, and compare the SVG and PNG side by side.

**Exit check (M1):** export a complex scene to all three formats and import the JSON again. Optionally put this build on any free host as an early demo.

## 8. Phase 3: Auth, Dashboard, Cloud Save (6 to 8 days)

**Goal:** signed-in users have accounts and canvases that save to the database.

| #   | Task                                                                                           | Priority | Done when                                    |
| --- | ---------------------------------------------------------------------------------------------- | -------- | -------------------------------------------- |
| 3.1 | HTTP base: middleware, error format, `validate`, rate limit                                    | P0       | Errors follow LLD 5.4                        |
| 3.2 | Signup, signin, signout, me, JWT cookie, argon2id (AUTH-1, AUTH-2)                             | P0       | Cookie is httpOnly and bad logins return 401 |
| 3.3 | Auth pages and Next.js route protection (AUTH-3)                                               | P0       | Protected pages redirect to sign in          |
| 3.4 | Canvas create, list, get, rename, delete endpoints, plus dashboard UI                          | P0       | Delete is a hard delete                      |
| 3.5 | WS server: ticket auth, `join_room`, room load, merge, debounced save, `saved` (AUTH-4, ED-21) | P0       | Edits survive a server restart               |
| 3.6 | `WsAdapter`: connect, send and receive, status label, reconnect and resend                     | P0       | Kill the WS server and the client recovers   |
| 3.7 | Thumbnail upload for the dashboard                                                             | P1       | Cards show a preview                         |
| 3.8 | OAuth sign-in and password reset (AUTH-5, AUTH-6)                                              | P1       | Do after v1 if time is tight                 |
| 3.9 | Move a guest canvas into the account after first sign-in                                       | P2       | Optional idea, not in the PRD                |

**AI tip:** have the AI write the auth and permission code, then do a line-by-line review yourself. Ask a second session to attack it: find any route reachable without the right role.

**Parallel work (2nd dev):** auth pages and dashboard UI while the first dev builds the WS server.

**Exit check (M2):** sign up, create a canvas, draw, close the tab, reopen on another browser, and see the same drawing.

## 9. Phase 4: Collaboration (5 to 7 days)

**Goal:** several signed-in users edit one canvas at the same time.

| #     | Task                                                                                                  | Priority | Done when                                       |
| ----- | ----------------------------------------------------------------------------------------------------- | -------- | ----------------------------------------------- |
| 4.1   | Presence messages and online list (COL-5)                                                             | P0       | Join and leave show up live                     |
| 4.2   | Live cursors with name and color (COL-4)                                                              | P0       | Smooth at about 20 updates per second           |
| 4.3   | Share links: create, list, revoke, and the `/join/[token]` flow (COL-1, COL-10)                       | P0       | Link needs an account; revoked links return 410 |
| 4.4   | Roles: viewer read-only in the UI and on the server (COL-2)                                           | P0       | A viewer's edit message is rejected             |
| 4.5   | Members list, change role, remove, plus internal notify endpoints (COL-2)                             | P0       | Removed user is disconnected at once            |
| 4.6   | Conflict polish: `activeIds`, server corrections, throttled live drag (COL-6)                         | P0       | No flicker when two users drag                  |
| 4.7   | Reconnect hardening (COL-7)                                                                           | P0       | Offline edits merge after reconnect             |
| 4.8   | **Convergence test script:** N simulated clients make random edits and all end with the same scene    | P0       | Script passes over many runs                    |
| 4.9   | Follow mode and comments (COL-8, COL-9)                                                               | P2       | After v1                                        |
| 4.10a | Laser pointer, local (COL-11): tool `K`, fading trail in the overlay layer, viewers too               | P1       | Trail fades in 1 s; nothing committed           |
| 4.10b | Laser pointer, shared (COL-11): `laser` flag on the cursor messages, remote trails in presence colour | P1       | A second user sees the trail live               |

**AI tip:** task 4.8 is the best quality investment in the whole plan. Have the AI write the script, then run it hundreds of times. It finds sync bugs that manual testing never will.

**Exit check (M3):** two people on two machines draw together, one goes offline and returns, and both screens match.

## 10. Phase 5: AI Text-to-Diagram (3 to 5 days)

**Goal:** signed-in users type a prompt and get an editable diagram.

| #   | Task                                                                                                        | Priority | Done when                                    |
| --- | ----------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------- |
| 5.1 | Gemini client: structured JSON output, 20 second timeout, one retry (AI-3)                                  | P0       | Invalid output triggers a retry              |
| 5.2 | dagre layout and conversion to elements, with unit tests (AI-2)                                             | P0       | No overlapping nodes, arrows bound correctly |
| 5.3 | Daily counter: reserve, refund on failure, `/ai/usage`, 429 message (AI-9)                                  | P0       | The 16th prompt is blocked                   |
| 5.4 | `POST /canvases/:id/ai/generate` (EDITOR or above)                                                          | P0       | Viewers get 403                              |
| 5.5 | Prompt panel: loading, error and limit states; guests see a sign-in message (AI-1)                          | P0       | Matches the PRD wording                      |
| 5.6 | Insert as one undo step and center the view (AI-4, AI-5)                                                    | P0       | One undo removes the whole diagram           |
| 5.7 | **Prompt test set:** 15 prompts (CI/CD, login flow, ER, and more) run by a script that reports success rate | P0       | Success rate at or above 85%                 |
| 5.8 | Follow-up prompts and more diagram types (AI-6, AI-7)                                                       | P1       | After v1 if time is short                    |

**AI tip:** the system prompt is the main lever on quality. Treat it like code: keep it in one file, change it in small steps, and re-run the prompt test set after each change. Confirm the model ID `gemini-3.8-flash` in Google AI Studio before the first call.

**Exit check (M4):** the prompt create CI/CD flow diagram gives 5 to 12 connected nodes in under 15 seconds, and every shape can be edited.

## 11. Phase 6: Polish and Launch (5 to 7 days)

**Goal:** safe, smooth and deployed.

| #   | Task                                                                                               | Priority | Done when                                   |
| --- | -------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------- |
| 6.1 | Account deletion: `DELETE /users/me`, settings page, WS notify                                     | P0       | Everything of the user is gone at once      |
| 6.2 | Performance pass on the 1,000-element scene                                                        | P0       | About 60 fps on target hardware             |
| 6.3 | Error, empty and loading states, toasts, daily limit message                                       | P0       | No blank screens on failure                 |
| 6.4 | Security pass: CORS, `Origin` check, cookie flags, size limits, log review                         | P0       | LLD section 10 fully checked                |
| 6.5 | Choose hosting (the WS server needs long-lived connections), deploy, set env, back up the database | P0       | Public URL works end to end                 |
| 6.6 | Release checklist and a manual two-browser test script                                             | P0       | Run before every release                    |
| 6.7 | Accessibility basics: keyboard use, focus, contrast                                                | P1       | Toolbar fully keyboard-reachable            |
| 6.8 | Shortcuts help dialog, README, updated `CLAUDE.md`                                                 | P1       | New developer can start in under 30 minutes |
| 6.9 | Analytics events for the PRD success metrics                                                       | P1       | Metrics visible                             |

**Exit check (M5):** run the full release checklist on the deployed app.

## 12. Definition of Done (every task)

- Matches the PRD and LLD, or the doc is updated in the same change.
- Typecheck, lint and unit tests pass in CI.
- Logic in `common` has unit tests.
- Inputs are validated and roles are checked on the server.
- Tried by hand in the browser, with no console errors.
- Reviewed by a human (and by a second AI session for sensitive code).

## 13. Cut Line (if time runs short)

Cut in this order and keep the product working at every step:

1. All P2 items.
2. OAuth, password reset, follow mode, comments, embedding scene data in images.
3. Image insert, snapping, align and distribute, dark theme.
4. AI follow-up prompts and extra diagram types.

**Never cut:** merge rule tests, the convergence test, auth and role checks, the daily AI limit, hard delete on account deletion, the security pass.

## 14. Risks and Mitigations

| Risk                                                                     | Mitigation                                                                                      |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Konva transform, arrow binding and text overlay take longer than planned | Do them in Slice 1C early, with a small spike first. Keep geometry logic in `common` with tests |
| AI-written code drifts from the design or hides bugs                     | `CLAUDE.md` rules, small slices, CI gates, human review, second-session review                  |
| Sync bugs appear late                                                    | Convergence test script from Phase 4, and the same merge function on client and server          |
| SVG output differs from the canvas                                       | Shared geometry helpers and a side-by-side check in Phase 2                                     |
| Gemini free tier is slow, limited or returns bad JSON                    | Schema validation, one retry, refund on failure, prompt test set, clear error messages          |
| Scope creep                                                              | Stick to the cut line and move new ideas to a post-v1 list                                      |

## 15. First Three Days

- **Day 1:** create the monorepo, `CLAUDE.md` and `/docs`, set up lint, typecheck and CI.
- **Day 2:** Prisma schema and migration, `common` element and zod schemas, `shouldAccept` with tests, env validation.
- **Day 3:** Next.js `/draw` page with the Stage, viewport pan and zoom, store and `commit()`, and the first renderer (rectangle) drawn with the rectangle tool.
