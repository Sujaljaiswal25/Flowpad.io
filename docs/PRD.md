# Product Requirements (PRD)

What we build and why. How it is built is in [LLD.md](LLD.md); what is done and what comes next is in [ROADMAP.md](ROADMAP.md).

Requirement IDs (`ED-13`, `COL-11` ...) are cited in code comments. **Never renumber or reuse an ID**; add new ones at the end of their table.

## 1. Overview

Flowpad is a web whiteboard in the style of Excalidraw. Users draw shapes, write text, connect elements with arrows and organise ideas on an infinite canvas. Two things set it apart: an **AI bot that turns a text prompt into a diagram** (for example "create CI/CD flow diagram") and **real-time collaboration** on the same canvas. v1 ships clean shapes; a hand-drawn style may come later.

## 2. Goals and Non-Goals

**Goals**

- A fast, simple canvas for sketching diagrams, flows and wireframes.
- Generate a first-draft diagram from a text prompt, then edit it by hand.
- Several people edit the same canvas at once, with live cursors.
- Save and export work as PNG, SVG and JSON.

**Non-goals for v1**

- Native mobile apps (the web app adapts to tablets and phones).
- Offline-first editing with full conflict resolution.
- Voice or video chat.
- Enterprise features: SSO, audit logs, billing.
- Importing files from other tools (Figma, Miro, Lucidchart).

## 3. Target Users

| Persona                   | Need                                                            |
| ------------------------- | --------------------------------------------------------------- |
| **Developer / Architect** | Quickly sketch system designs, CI/CD pipelines and ER diagrams. |
| **Student / Teacher**     | Draw explanations and share them in a live session.             |
| **Product / Design team** | Brainstorm, make flows and wireframes together.                 |
| **Casual user**           | Just open a canvas and draw, with no learning curve.            |

## 4. Architecture Summary

A monorepo with three apps: a **Next.js** frontend (canvas rendered with **Konva.js**), an **HTTP server** (REST API: auth, canvases, sharing, AI) and a **WebSocket server** (real-time sync, presence, persistence), plus shared packages for types, schemas and the database. Details: LLD sections 2 to 8.

## 5. Feature Requirements

Priority: **P0** = must have for launch, **P1** = should have, **P2** = nice to have.

### 5.1 Authentication

Users need an account to save canvases and collaborate.

| ID     | Requirement                                                                                                     | Priority |
| ------ | --------------------------------------------------------------------------------------------------------------- | -------- |
| AUTH-1 | Sign up with email and password (validated; password hashed with argon2id).                                     | P0       |
| AUTH-2 | Sign in and sign out; the session lives in an httpOnly cookie.                                                  | P0       |
| AUTH-3 | Protected pages (dashboard, settings, canvas, join) redirect signed-out users to sign in.                       | P0       |
| AUTH-4 | WebSocket connections are authenticated before they can join a canvas.                                          | P0       |
| AUTH-5 | OAuth sign-in (Google, GitHub).                                                                                 | P1       |
| AUTH-6 | Forgot / reset password by email.                                                                               | P1       |
| AUTH-7 | Guest mode: draw without an account (nothing saved to the cloud, no AI); saving and collaboration need sign-in. | P1       |

Acceptance:

- A new user can register and land on their dashboard within a few clicks.
- An unauthenticated request to a protected API returns `401`.
- A WebSocket connection with a missing or invalid token is closed immediately.

### 5.2 Text to Diagram (AI)

Signed-in users type a prompt in a panel and the bot places an editable diagram on the canvas. Guests get the plain canvas. The server asks Gemini for structured JSON (nodes, edges), validates it, lays it out automatically (never trusting model coordinates) and returns canvas elements; the client inserts them as one undoable action and centres the view on them.

| ID   | Requirement                                                                                                  | Priority |
| ---- | ------------------------------------------------------------------------------------------------------------ | -------- |
| AI-1 | Prompt input panel with a send button and a loading state. Guests see a "sign in to use AI" message instead. | P0       |
| AI-2 | Generate flowcharts and process flows (rectangles, diamonds, ellipses, arrows with labels).                  | P0       |
| AI-3 | Output is validated against a schema; invalid output shows a friendly error and a retry option.              | P0       |
| AI-4 | Generated elements are normal elements: fully editable, movable and deletable.                               | P0       |
| AI-5 | Inserting a generated diagram is a single undo step.                                                         | P0       |
| AI-6 | Follow-up prompts that modify the existing diagram ("add a testing stage after build").                      | P1       |
| AI-7 | More diagram types: architecture, sequence, ER, mind map.                                                    | P1       |
| AI-9 | Daily limit of 15 AI prompts per signed-in user (5.6).                                                       | P0       |

Acceptance:

- "create CI/CD flow diagram" produces a connected diagram of 5 to 12 nodes with no overlaps.
- All arrows are attached to the right nodes and stay attached when a node moves.
- The user sees a diagram or a clear error within about 15 seconds.

### 5.3 Export and Save to File

| ID    | Requirement                                                                                                       | Priority |
| ----- | ----------------------------------------------------------------------------------------------------------------- | -------- |
| EXP-1 | **PNG export:** whole canvas or selection, with scale (1×, 2×, 3×), background on or off, and padding.            | P0       |
| EXP-2 | **JSON export:** full scene as a downloadable `.json` file with a `version` field for future migrations.          | P0       |
| EXP-3 | **JSON import:** load a previously exported file onto a canvas, with validation.                                  | P0       |
| EXP-4 | **SVG export:** vector output of the scene or selection, built with our own serializer (Konva has no SVG export). | P0       |
| EXP-5 | Copy to clipboard as PNG.                                                                                         | P1       |
| EXP-6 | Export dialog with a live preview.                                                                                | P1       |
| EXP-7 | Embed scene data inside exported PNG or SVG so it can be re-imported.                                             | P2       |

### 5.4 Editor

**Drawing tools**

| ID   | Requirement                                                                                            | Priority |
| ---- | ------------------------------------------------------------------------------------------------------ | -------- |
| ED-1 | Tools: selection, hand (pan), rectangle, diamond, ellipse, line, arrow, freehand pencil, text, eraser. | P0       |
| ED-2 | Hand-drawn (sketchy) look as an optional style.                                                        | P2       |
| ED-3 | Image insert (upload, drop or paste).                                                                  | P1       |
| ED-4 | Frames or sections to group content.                                                                   | P2       |

**Element manipulation**

| ID    | Requirement                                                      | Priority |
| ----- | ---------------------------------------------------------------- | -------- |
| ED-5  | Select (click, shift-click, drag-box), move, resize, rotate.     | P0       |
| ED-6  | Multi-select with group and ungroup.                             | P0       |
| ED-7  | Duplicate (Ctrl/Cmd+D, Alt-drag), copy, cut, paste.              | P0       |
| ED-8  | Delete with the Delete or Backspace key.                         | P0       |
| ED-9  | Layer ordering: bring to front, send to back, forward, backward. | P0       |
| ED-10 | Lock and unlock elements.                                        | P1       |
| ED-11 | Align and distribute multiple elements.                          | P1       |
| ED-12 | Snapping to other elements and an optional grid.                 | P1       |

**Connectors and text**

| ID    | Requirement                                                     | Priority |
| ----- | --------------------------------------------------------------- | -------- |
| ED-13 | Arrows can bind to shapes and follow them when the shapes move. | P0       |
| ED-14 | Text inside shapes (double-click to edit) and labels on arrows. | P0       |

**Styling**

| ID    | Requirement                                                                              | Priority |
| ----- | ---------------------------------------------------------------------------------------- | -------- |
| ED-15 | Stroke colour, fill colour, stroke width, stroke style (solid, dashed, dotted), opacity. | P0       |
| ED-16 | Text options: font family, size, alignment.                                              | P0       |
| ED-17 | Rounded corners and arrowhead options.                                                   | P1       |

**Canvas and productivity**

| ID    | Requirement                                                                                       | Priority |
| ----- | ------------------------------------------------------------------------------------------------- | -------- |
| ED-18 | Infinite canvas with pan (space-drag, middle mouse, hand tool) and zoom (scroll, pinch, buttons). | P0       |
| ED-19 | Undo and redo (Ctrl/Cmd+Z, Shift+Z) with a sensible history.                                      | P0       |
| ED-20 | Keyboard shortcuts for all main tools, with a shortcuts help dialog.                              | P0       |
| ED-21 | Autosave (debounced) with a visible "saved" status.                                               | P0       |
| ED-22 | Dark and light theme.                                                                             | P1       |
| ED-23 | Library of reusable shapes or templates.                                                          | P2       |
| ED-24 | Touch and stylus support (pinch zoom, pressure for freehand).                                     | P2       |

Acceptance:

- All P0 tools work with mouse and keyboard, and the canvas stays smooth with 1,000 elements on a typical laptop.
- Undo and redo correctly reverse every user action, including grouped actions such as pasting several elements.
- Refreshing the page never loses saved work.

### 5.5 Collaboration

Users invite others to a canvas and work on it together in real time.

| ID     | Requirement                                                                                                                                                                               | Priority |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| COL-1  | Invite people by shareable link (no email invites in v1). Opening a link requires an account; guests are sent to sign in first.                                                           | P0       |
| COL-2  | Roles: **Owner**, **Editor**, **Viewer**. Viewers cannot change anything; enforced on the server, not just in the UI.                                                                     | P0       |
| COL-3  | Real-time sync of element create, update and delete across all connected users.                                                                                                           | P0       |
| COL-4  | Live cursors with the user's name and colour.                                                                                                                                             | P0       |
| COL-5  | Presence list showing who is online in the canvas.                                                                                                                                        | P0       |
| COL-6  | Conflict handling when two users edit the same element at once.                                                                                                                           | P0       |
| COL-7  | Reconnection: after a dropped connection the client reconnects and syncs missed changes.                                                                                                  | P0       |
| COL-8  | Follow mode (follow another user's viewport).                                                                                                                                             | P2       |
| COL-9  | Comments pinned on the canvas.                                                                                                                                                            | P2       |
| COL-10 | Link-sharing settings: off, view only, or can edit. The owner can revoke access at any time.                                                                                              | P0       |
| COL-11 | Laser pointer (`K`): a trail that fades about 1 s after it is drawn. Never saved, never in undo or export. Guests and viewers can use it; others see it in the pointer's presence colour. | P1       |

Acceptance:

- A change by one user appears for the others within a few hundred milliseconds.
- Two users editing at once always end with the same canvas once both are idle.
- A removed user is disconnected and cannot reconnect.

### 5.6 Usage Limits

| User type      | AI prompts per day   | Counted by |
| -------------- | -------------------- | ---------- |
| Signed-in user | 15                   | User ID    |
| Guest          | 0 (AI needs sign-in) | -          |

- At the limit the API returns `429` and the UI shows "You have reached your daily limit." The prompt box stays disabled until the counter resets at 00:00 UTC.
- Limits are configuration values, not hard-coded.
- No cap on the number of canvases in v1. Drawing, editing, export and collaboration are not limited.

### 5.7 Privacy and Data

| Area                | Rule                                                                                                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Account deletion    | Users can delete their account in settings. Profile, owned canvases and memberships are permanently deleted at once (no recovery). Canvases owned by others stay; the user is removed from them. |
| Deleted canvases    | Permanently deleted at once. No trash.                                                                                                                                                           |
| Canvas retention    | Kept until the owner deletes them.                                                                                                                                                               |
| Guest data          | Stays in the browser only. The server stores nothing about guests.                                                                                                                               |
| Data sent to Gemini | Only the prompt text (and, for future follow-up prompts, the labels of the elements involved). No name, email or other personal data.                                                            |
| AI prompts          | Never stored or logged. The generated diagram is saved as normal canvas elements.                                                                                                                |
| Third-party notice  | The UI states that prompts are processed by Google Gemini and should not contain confidential information. Check Google's free-tier data terms before launch.                                    |
| Security basics     | Passwords hashed, tokens in httpOnly cookies, prompt text kept out of logs.                                                                                                                      |

## 6. Key Technical Choices

### 6.1 Element data

Each canvas element is a plain JSON object, independent of Konva, so the same data can be saved, exported, synced and generated by AI. Deleted elements are kept as tombstones (`isDeleted: true`) so sync does not lose deletions; database rows are always hard-deleted. Schema: LLD 3.1.

### 6.2 Stored data

Users, canvases (elements in one JSON column), canvas members with roles, share links (one per role), and a daily AI usage counter. Schema: LLD 4.

### 6.3 Real-time sync strategy

**Element-level last-write-wins.** Each element carries `version` and `versionNonce`; the higher version wins and the nonce breaks ties. This is simple, fits a plain WebSocket server, and is how Excalidraw works. A CRDT (for example Yjs) would merge better and allow offline editing, but adds complexity; not for v1. Rules: LLD 3.2 and 8.9.

## 7. Non-Functional Requirements

| Area                | Requirement                                                                                                                        |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **Performance**     | Smooth pan and zoom at 60 fps with up to 1,000 elements.                                                                           |
| **Latency**         | Collaboration updates reach other users in under about 300 ms on a normal connection.                                              |
| **Security**        | Hashed passwords, JWT validation on both servers, role checks on every write, input validation, rate limits, CORS, secure cookies. |
| **Reliability**     | Debounced autosave from the WebSocket server, so a server restart does not lose acknowledged work.                                 |
| **Scalability**     | The WebSocket server can later scale horizontally (for example Redis pub/sub).                                                     |
| **Accessibility**   | Keyboard-reachable UI, visible focus, good colour contrast in both themes, reduced motion respected.                               |
| **Browser support** | Latest Chrome, Edge, Firefox and Safari.                                                                                           |
| **Code quality**    | Shared types, strict TypeScript, linting, CI for typecheck, lint and tests.                                                        |

**Testing:** unit tests for logic that is easy to break (schemas, merge rules, AI conversion and layout, SVG output, role checks, the daily limit), HTTP integration tests against a test database, and an automated multi-client sync convergence test. No browser end-to-end tests in v1: the canvas and real-time sync are checked by hand in two browser windows before each release. Details: LLD 12.

## 8. Success Metrics

| Metric                                                      | Target (first 3 months after launch)              |
| ----------------------------------------------------------- | ------------------------------------------------- |
| Sign-up to first canvas created                             | At least 70% of new users                         |
| AI generation success rate (valid diagram on the first try) | At least 85%                                      |
| Share of canvases with 2 or more collaborators              | At least 20%                                      |
| Median real-time update latency                             | Under 300 ms                                      |
| Export usage                                                | At least 30% of active users export at least once |
| Crash-free editor sessions                                  | At least 99%                                      |

## 9. Dependencies

- A Google Gemini API key (free tier) and model name, set by environment variables. Free-tier quotas may cap total daily generations.
- A PostgreSQL database.
- An email service, only for password reset (not in v1).
- Hosting for three apps (to be decided). The WebSocket server needs a host that supports long-lived connections.

## 10. Risks

| Risk                                      | Mitigation                                                                            |
| ----------------------------------------- | ------------------------------------------------------------------------------------- |
| The LLM returns invalid or poor diagrams. | Structured JSON output, schema validation, one retry, auto-layout, a prompt test set. |
| AI cost and abuse.                        | Per-user daily limit and rate limit, prompt length cap.                               |
| Sync conflicts make canvases diverge.     | One shared merge rule, full resync on reconnect, an automated convergence test.       |
| WebSocket server crash loses work.        | Debounced saves, flush on shutdown, clients resend unsaved changes after reconnect.   |

## 11. Decisions

All product questions are decided except hosting.

| #   | Question         | Decision                                                                                                               |
| --- | ---------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 1   | Sync approach    | Element-level last-write-wins (`version` + `versionNonce`), section 6.3.                                               |
| 2   | Database and ORM | PostgreSQL with Prisma 7.                                                                                              |
| 3   | LLM provider     | Google Gemini on a free-tier key; model set by environment variable (default `gemini-3.5-flash`).                      |
| 4   | Hand-drawn look  | Not in v1. Clean shapes only.                                                                                          |
| 5   | Guest users      | Guests can draw without signing up. AI, saving and collaboration need sign-in; opening a shared link needs an account. |
| 6   | Sharing          | Link-based only; email invites later.                                                                                  |
| 7   | Usage limits     | 15 AI prompts per day for signed-in users; guests have no AI. No canvas cap in v1.                                     |
| 8   | SVG export       | Our own serializer.                                                                                                    |
| 9   | Privacy and data | Section 5.7: hard delete on account deletion, no trash, no stored AI prompts.                                          |
| 10  | Deployment       | Platform to be decided.                                                                                                |
| 11  | Testing          | Unit, integration and sync convergence tests; no browser end-to-end tests in v1 (section 7).                           |
| 12  | Product name     | Flowpad. File formats keep the `excalclone` names.                                                                     |

## 12. Out of Scope for v1 (Future Ideas)

- Version history with restore points.
- Comments and mentions.
- Templates gallery and shape libraries.
- Public embed (iframe) of a canvas.
- AI actions beyond generation: "clean up layout", "explain this diagram", "convert to Mermaid".
- Teams and workspaces with billing.
