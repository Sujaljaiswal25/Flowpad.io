# Roadmap

Where the project stands and what comes next. **Update this file in the same change that finishes, adds or drops a task.** Requirements are in [PRD.md](PRD.md), design in [LLD.md](LLD.md).

Code comments cite task IDs (`task 4.6`, `U6.3`); the [task index](#task-index) below keeps them traceable.

## Status

| Phase                          | Status                                                                   |
| ------------------------------ | ------------------------------------------------------------------------ |
| 0. Foundation                  | Done                                                                     |
| 1. Core editor (guest)         | Done (1.1 to 1.13, 1.14b images). Other 1.14 extras moved to the backlog |
| 2. Export and import           | Done (2.1 to 2.5). 2.6 in the backlog                                    |
| 3. Auth, dashboard, cloud save | Done (3.1 to 3.7). 3.8, 3.9 in the backlog                               |
| 4. Collaboration               | Done (4.1 to 4.8, 4.10a, 4.10b). 4.9 after v1                            |
| 5. AI text-to-diagram          | 5.1 to 5.6 done. **5.7 is next.** 5.8 after v1                           |
| UI track (U0 to U9)            | Done                                                                     |
| 6. Polish and launch           | 6.5 started: Docker Compose deploy in `deploy/` (backups still open)     |

## Next Up

In order:

1. **5.7 Prompt test set.** A script runs about 15 prompts (CI/CD, login flow, ER diagram and more) against the real endpoint and reports the success rate. Target: at least 85% valid diagrams on the first try (PRD section 8). Use it to pick the final Gemini model (LLD 13) and to tune the system prompt one change at a time.
2. **Phase 6: polish and launch.**

| #   | Task                                                                                                    | Done when                              |
| --- | ------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| 6.1 | Account deletion: `DELETE /users/me` (LLD 5.6), a Danger zone card in settings, WS notify, privacy page | Everything of the user is gone at once |
| 6.2 | Performance pass on the 1,000-element scene (production build)                                          | About 60 fps on target hardware        |
| 6.3 | Remaining error, empty and loading states (most were done in U8); error reporting                       | No blank screens on failure            |
| 6.4 | Security pass: CORS, `Origin`, cookie flags, CSP, size limits, log review (LLD 10)                      | LLD 10 fully checked                   |
| 6.5 | Choose hosting, deploy, set env, back up the database; resolve every `TODO(hosting)`                    | Public URL works end to end            |
| 6.6 | Release checklist and a manual two-browser test script                                                  | Run before every release               |
| 6.9 | Analytics events for the PRD success metrics                                                            | Metrics visible                        |

6.7 (accessibility) was done in U9 and 6.8 (shortcuts help) in U6.5.

## Known Gaps

Fix these when you work nearby, or give them their own task:

- **Dark theme contrast:** 4 of 10 presence colours are under 3:1 on the dark canvas, and the dark cursor outline equals the background (LLD 7.4). PRD ED-22 stays open until fixed.
- **Canvas font (TODO(fonts)):** the canvas Sans stack starts with `Inter`, the same name as the UI web font, so canvas text can measure and render with the web font (LLD 8.7).
- **Editor layout from 768 to about 1010 px:** the centered desktop toolbar and the header overlap.
- **`apps/web/scripts/measure-theme.ts`** still looks for the old theme toggle; run it with `--no-switch`.
- **Code markers:** search for `TODO(hosting)` and `TODO(hardening)` (summary in LLD 13).

## Backlog (not in v1)

Each item needs a small design decision before work starts.

| Item                                        | PRD                      | Decide first                                                                     |
| ------------------------------------------- | ------------------------ | -------------------------------------------------------------------------------- |
| Lock and unlock UI                          | ED-10                    | Locked elements cannot be selected (LLD 8.5 item 7). How does a user unlock one? |
| Align and distribute                        | ED-11                    | Where the buttons live (style panel Actions, for 2 or more selected?)            |
| Snapping and grid                           | ED-12                    | Snap to elements, grid, or both? A toggle for the grid?                          |
| OAuth and password reset (3.8)              | AUTH-5, AUTH-6           | Email service and provider setup                                                 |
| Move a guest canvas into the account (3.9)  | -                        | Optional idea                                                                    |
| Embed scene data in PNG and SVG (2.6)       | EXP-7                    | -                                                                                |
| Follow-up prompts, more diagram types (5.8) | AI-6, AI-7               | Which element labels to send to Gemini (PRD 5.7)                                 |
| Follow mode, comments (4.9)                 | COL-8, COL-9             | -                                                                                |
| Hand-drawn style, frames, library, touch    | ED-2, ED-4, ED-23, ED-24 | -                                                                                |

**Cut line if time runs short:** all P2 items first, then OAuth and password reset, then image extras, then AI follow-ups. **Never cut:** merge rule tests, the convergence test, auth and role checks, the daily AI limit, hard delete on account deletion, the security pass.

## Task Index

One line per finished task, for looking up IDs cited in code. Details are in the LLD section shown.

**Phase 0:** 0.1 monorepo · 0.2 CLAUDE.md and docs · 0.3 TypeScript, ESLint, Prettier, pre-commit · 0.4 Vitest and CI · 0.5 Prisma schema (LLD 4) · 0.6 element schema and merge rule (LLD 3) · 0.7 env validation (LLD 11)

**Phase 1:** 1.1 store, `commit()`, SyncAdapter, LocalAdapter (7.2) · 1.2 stage, layers, pan and zoom (8.2, 8.3) · 1.3 renderers (8.4) · 1.4 draw tools, toolbar, shortcuts (8.5 item 1) · 1.5 select, move, delete (8.5 items 3, 4) · 1.6 resize and rotate (8.5 item 5) · 1.7 style panel (3.1, 7.2) · 1.8 undo and redo (8.9) · 1.9 clipboard, duplicate, layer order, groups (3.1) · 1.10 text editing (8.7) · 1.11 arrow binding (8.6) · 1.12 freedraw and eraser (8.5 items 2, 6) · 1.13 culling and performance (8.8) · 1.14b images (8.10)

**Phase 2:** 2.1 JSON export and import · 2.2 PNG · 2.3 SVG serializer · 2.4 export dialog · 2.5 copy as PNG (all LLD 9)

**Phase 3:** 3.1 HTTP base (5.1) · 3.2 auth (5.2) · 3.3 auth pages and route protection (7.1) · 3.4 canvas routes and dashboard (5.3) · 3.5 WS rooms and saving (6.5) · 3.6 WsAdapter (6.7, 7.2) · 3.7 thumbnails (5.3)

**Phase 4:** 4.1 presence · 4.2 cursors (6.4) · 4.3 share links and join (5.3, 7.1) · 4.4 read-only viewers (7.3) · 4.5 members (5.3, 6.8) · 4.6 conflict handling (8.9) · 4.7 reconnect hardening (6.7) · 4.8 convergence test (12) · 4.10a laser pointer, local · 4.10b laser pointer, shared (8.5 item 8)

**Phase 5:** 5.1 Gemini client · 5.2 layout and conversion · 5.3 daily counter · 5.4 generate endpoint · 5.5 prompt panel (7.2) · 5.6 insert as one undo step (all LLD 5.5)

**UI track** (all LLD 7.4 unless noted): U0 audit, tokens, colour guard, screenshot script · U1 theme system and canvas dark mode · U2 UI primitives and `/dev/ui` · U3.1 landing page · U3.2 privacy page (7.1) · U4 sign in and sign up · U5.1 app shell and user menu · U5.2 dashboard · U5.3 settings (7.1) · U6.1 toolbar, zoom and undo controls · U6.2 style panel · U6.3 corners and arrowheads (3.1) · U6.4 header, main menu, share and members dialogs (7.2) · U6.5 shortcuts help (8.5 item 1) · U6.6 phone layout (7.2) · U6.7 context menu (8.5 item 1) · U7 image UI (8.10) · U8 toasts, error pages, loading, motion, icons · U9 accessibility pass
