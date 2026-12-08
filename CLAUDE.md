# CLAUDE.md

Project: **Excalidraw clone** with real-time collaboration and AI text-to-diagram.
Monorepo with a Next.js frontend, an HTTP server and a WebSocket server. Canvas rendering uses Konva.js.

Read these before big changes (they are the source of truth):

- `docs/PRD.md` (what we build and why)
- `docs/LLD.md` (how we build it: schema, endpoints, WS messages, Konva approach)
- `docs/PLAN.md` (phases and task order)

If code and docs disagree, stop and ask. If a decision changes, update the doc and this file in the same change.

## Stack

- TypeScript everywhere (strict). pnpm workspaces + Turborepo.
- `apps/web`: Next.js (App Router), react-konva, Zustand.
- `apps/http-server`: Express REST API.
- `apps/ws-server`: `ws` WebSocket server plus a small internal HTTP listener.
- `packages/common`: zod schemas, element types, merge rule, geometry helpers, SVG serializer. Pure TS, no Node or DOM APIs.
- `packages/db`: Prisma 7 schema, config (`prisma7.config.ts`), migrations and a singleton PrismaClient using the `@prisma/adapter-pg` driver adapter (PostgreSQL). Stay on Prisma 7; do not use pre-7 patterns (`prisma-client-js`, `url` in the schema).
- `packages/config`: shared tsconfig, eslint and prettier presets.
- Lint includes `eslint-plugin-jsx-a11y` (recommended, web app); disable a rule only on one line with a reason.
- Tests: Vitest. Unit tests everywhere; http-server also has a small set of integration tests (`*.int.test.ts`) against a separate test database. Lint: ESLint + Prettier.
- AI: Google Gemini API, model from `GEMINI_MODEL` env var (`gemini-3.5-flash`).

## Folder layout

Tests sit next to the code as `*.test.ts` in `apps/web` and `packages/`. In `apps/http-server` and `apps/ws-server` they live in `tests/` beside `src/`: `tests/unit/` mirrors the `src/` path (`src/rooms/room.ts` -> `tests/unit/rooms/room.*.test.ts`), `tests/integration/` holds `*.int.test.ts` (http-server), `tests/fixtures/` holds shared test helpers. Only `src/` is built (`tsconfig.build.json`); `tsconfig.json` type-checks `src` and `tests`. A feature's tests import only their own `src/features/<name>/` (ESLint).

```
.env.example              every env variable (copy to .env at the root)
docker-compose.yml        PostgreSQL 18 on host port 5434
turbo.json                tasks: db:generate, build, typecheck, lint, test, dev
.github/workflows/ci.yml  install, typecheck, lint, test
.husky/pre-commit         lint-staged
apps/
  web/                    Next.js App Router
    app/                  routes: / (landing, static: features/landing, no session, no Konva),
                          /privacy (static, public, not in the proxy matcher)
                          and /draw (guest, no session); dev/ui (UiGallery,
                          404 unless IS_DEV); (auth)/signin,
                          (auth)/signup; (app)/layout.tsx (SessionProvider + SessionGate),
                          (app)/(shell)/layout.tsx (AppShell) with (shell)/dashboard, (shell)/settings, (app)/canvas/[id] (CanvasEditorPage),
                          (app)/join/[token] (JoinPage), (app)/join (redirects to dashboard);
                          not-found, error and global-error (U8: ErrorScreen, digest only, nothing logged;
                          global-error has its own html and theme script), icons/light.svg + icons/dark.svg
                          (favicons, force-static) and apple-icon.tsx (180 px PNG at build time)
    proxy.ts              Next 16 proxy (formerly middleware): cookie-presence check only,
                          Referrer-Policy no-referrer on /join, /signin, /signup
    features/landing/     components/: LandingNav (the only client part: skip link, section links,
                          phone Menu, ThemeToggle), Hero, HeroVisual (public/landing/hero.svg read at
                          build time, placeholder when missing, dark filter), FeatureGrid, HowItWorks,
                          CollabTeaser (CSS-only cursors), CtaBand, LandingFooter, PrivacyContent; lib/:
                          copy.ts (all landing text), privacy-copy.ts (all /privacy text, each claim
                          checked against the code; PRIVACY_LAST_UPDATED), svg-size.ts, teaser-colors.ts, anchors.ts
    features/auth/        components/: SessionProvider (useSession, rejectSession for any 401), SessionGate,
                          AuthShell (U4: logo, theme toggle, decorative brand panel from 1024 px),
                          SigninForm (expired notice), SignupForm, TextField, PasswordField (Show/Hide);
                          hooks/use-auth-form.ts (validation, double-submit guard, focus);
                          lib/: route-rules.ts (proxy rules, PROXY_MATCHER, referrerPolicyFor, signinUrl
                          with { expired } for the loop guard only), safe-next-path.ts, auth-links.ts
                          (authSwitchHref, isSessionExpired, urlWithoutReason), form-errors.ts,
                          session-guard.ts (loop guard), sign-out-result.ts (SignOutResult)
    features/shell/       components/: AppShell (top bar: logo -> /dashboard, UserMenu), UserMenu
                          (Avatar + sanitized name, Dashboard, Theme radio row, Sign out; optional
                          beforeSignOut -> confirm Modal, Settings link); hooks/use-sign-out.ts
                          (useSignOut: one at a time, error toast; used by UserMenu and settings),
                          hooks/use-account-menu.tsx (useAccountMenu: the Sign out menu entry plus its
                          unsaved-changes confirm and toast; used by UserMenu and, through
                          CanvasSession, the editor main menu); lib/sign-out.ts (signOutNeedsConfirm,
                          signOutMessage)
    features/settings/    components/SettingsPage (U5.3: Profile read-only, Appearance ThemeToggle,
                          Session sign out; Danger zone comes in 6.1)
    features/dashboard/   components/: Dashboard (U5.2: search, All/Owned/Shared, sort, grid/list,
                          skeletons, empty states, focus after removal), CanvasCard (grid card or list
                          row; stretched title Link, options Menu: Rename/Delete for owners, Leave
                          canvas otherwise), ConfirmCanvasDialog -> DeleteCanvasDialog, LeaveCanvasDialog,
                          EmptyIllustration; hooks/: use-canvases.ts (list, refetch, optimistic rename,
                          delete, leave), use-now.ts; lib/: relative-time.ts (formatEdited), rename.ts
                          (createRenameSession), canvas-filter.ts (visibleCanvases, emptyStateFor,
                          focusAfterRemoval, listIsCapped), view-cookie.ts (cookie "dashboard-view")
    features/collaboration/  components/: CanvasEditorPage (GET /canvases/:id, 404/401/retry) -> CanvasSession
                          (WsAdapter, notices, fatal stops, beforeunload; account menu entries via
                          useAccountMenu -> EditorLoader account) -> EditorLoader with
                          CanvasHeader (U6.4 floating pill: back icon, title, SaveStatus, PresenceList: avatars,
                          current user first, max 5 then +N; Share button for the OWNER ->
                          ShareDialog (shared Modal, one switch per role, then MembersList: role select,
                          Remove with confirm); MembersDialog for non-owners (read-only list, Leave)) + ThumbnailUploader
                          (local commits -> PUT thumbnail) ; CanvasProblem (panels);
                          JoinPage (replaceState to /join before the call, router.replace);
                          lib/: members.ts (sortMembers, optimistic, memberName, createLeaveGuard,
                          fatalOutcome), share-links.ts (expiry choices, describeExpiry, copyText, error and
                          join failure mapping, dialog texts);
                          sync/: ws-adapter.ts (WsAdapter, chunkElements, reconnectDelay),
                          status-label.ts (labels, delayed "Saving…")
    features/workspace/   Editor (root is a `main` "Drawing canvas"; the header renders after the toolbar for tab order), CanvasContextMenu + context-menu-entries.ts (U6.7: right-click menu, a sibling of the canvas
                          container, owns its ExportDialog), CanvasLoading (U8: full-viewport --bg-canvas, spinner, "Loading canvas…"),
                          EditorLoader (dynamic, ssr: false; props: adapter?, header?, account?) -> Editor
                          (client only; mounts the editable UI only after the first load) -> Canvas;
                          GuestHeader (/draw: SaveStatus "Saved in this browser" / "Could not save in
                          this browser", the AI sign-in hint, Sign in; no session or auth imports)
    features/editor/      components/: Canvas
                          (Stage + 3 Layers, dot grid) + ZoomControls; TextEditor (textarea);
                          RemoteCursors and LaserTrails (inside the overlay layer that Canvas renders);
                          ShortcutsDialog + HelpButton (U6.5: the help built from SHORTCUTS,
                          bottom-right "?" button);
                          SceneLayer, InteractionLayer (SelectionOverlay, SelectionTransformer
                          or EndpointHandles, edit preview, draft); ReadOnlyHint (viewer "View only" hint); Toolbar +
                          ToolIcon; StylePanel (U6.2: floating collapsible card; collapsed flag in
                          StylePanel) with PanelSection / PanelField, ColorField (swatches + hex
                          Popover), OpacitySlider, style-icons;
                          hooks/: use-container-size,
                          use-wheel, use-pan, use-shortcuts, use-draw-tool (also freedraw),
                          use-eraser-tool, use-laser-tool (laser pointer), use-select-tool,
                          use-text-tool (text tool, double-click, saving); use-cursor-broadcast;
                          use-image-picker (toolbar and menu file picker), use-help-shortcut (the ? key), use-shortcuts-help (open state, focus on close),
                          use-sheet-escape (Escape closes the phone style sheet first);
                          handle-guard.ts; use-visible-ids (culled scene ids)
    features/export/components/  MainMenu (U6.4: Menu primitive, entries from lib/main-menu-entries.ts;
                          save/open JSON, Ctrl/Cmd+S/O, Insert image..., Export image..., Copy as PNG,
                          Keyboard shortcuts (onShowShortcuts), Theme row, account part or Sign in / Sign up; focusMainMenuTrigger),
                          ImportDialog, ExportDialog + ExportPreview (PNG
                          or SVG, live SVG preview); ExportStage (off-screen export stage)
    shared/ui/            primitives (U2, tokens only): Button (variants, sizes, loading, href ->
                          Link, aria-disabled), IconButton (aria-label required, pressed, tooltip),
                          Tooltip (500 ms, portal, never on touch), Menu (role=menu, placement, radio rows,
                          portal, flips/clamps; point mode `at`/`onClose` for the context menu), Popover (non-modal role=dialog, portal, data-ui-overlay,
                          Escape closes only it, focus back to the trigger), TextField (label, hint, error, trailing slot),
                          Select (native), Switch (role=switch), SegmentedControl (radios), Kbd,
                          Badge, Avatar, Spinner, Skeleton, SaveStatus (dot + role=status text), theme-menu-entry.tsx
                          (themeMenuEntry: the Theme menuitemradio row), Logo (mark + APP_NAME); StatusMessage (feeds the shared
                          queue, renders nothing, same API; info: true for neutral notices), ToastViewport (U8: the one toast
                          area, root layout, bottom center, always-mounted polite region), ErrorScreen, Modal (shared focus trap, Escape, scrolling body,
                          footer); ThemeProvider, ThemeToggle. keepCanvasFocus = data-ui-overlay
                          plus mousedown preventDefault
    shared/ui/lib/        menu-nav.ts (nextMenuIndex), menu-select.ts (runMenuSelection: close, then
                          the action in the same tick; focus back to the trigger only after keyboard use),
                          save-status.ts (saveStatusTone, guestSaveStatus), toast-queue.ts (one toast at a time,
                          sharedToastQueue), floating-position.ts (flip and clamp), overlay.ts
                          (overlayProps, cx), use-hydrated.ts, media-query.ts + use-media-query.ts
                          (COMPACT_MAX_WIDTH = 767, useCompactLayout: the editor's one breakpoint; the CSS repeats it and
                          compact-breakpoint.test.ts checks every editor CSS file), theme-cookie.ts,
                          theme-switching.ts, tokens.test.ts
    features/devtools/components/  DevTools (IS_DEV and /draw?devtools only: insert 1,000 elements
                          dense/spread, clear scene), UiGallery (/dev/ui)
    features/editor/lib/images/  image insert (LLD 8.10): load-image.ts (loadImageFile: signature,
                          createImageBitmap, downscale/re-encode to ~300,000 chars), image-cache.ts
                          (imageCache: decoded bitmaps keyed by src), insert-images.ts (placement,
                          messages, filesFrom), insert-image-files.ts (insertImageFiles), encode-plan.ts;
                          features/editor/hooks/use-image-drop.ts, features/editor/components/elements/ImageShape.tsx
    features/editor/components/elements/  ElementNode (memo) / ElementShape (unmemoized, for the
                          draft), shapes.tsx (one renderer per type), ShapeText, ArrowLabel
    features/editor/lib/  pure helpers: wheel.ts, grid.ts, shortcuts.ts (SHORTCUTS map, shortcutAllowed, shortcutKeysFor),
                          shortcut-groups.ts (shortcutGroups: help rows, GROUP_OF_ACTION, GESTURES), platform-keys.ts
                          (isMacPlatform, platformKeys), help-focus.ts (restoreFocus), toolbar-scroll.ts
                          (scrollLeftToReveal: the active tool stays in view in the scrolling phone toolbar),
                          read-only-ui.ts (viewer UI rules: effectiveRole, toolbarTools,
                          handlesShown, canvasCursor),
                          clipboard.ts (format, parse, ClipboardMemory), clipboard-actions.ts (copyText, cutText,
                          pasteContent: what copy, cut and paste DO, shared; clipboardMemoryFor), native-clipboard.ts
                          (the Ctrl/Cmd+C/X/V handlers: focus guard, memory only without clipboardData),
                          clipboard-commands.ts (the context menu's copy, cut, paste through the async Clipboard API,
                          in-app fallback, "Nothing to paste"), context-target.ts (contextMenuKind, contextMenuBlocked), fonts.ts (re-exports
                          the font stacks from common), text-measure.ts (the only text
                          measurement: measureText, wrapText, fontMetrics), text-edit.ts (hit, fit, applyTextEdit; re-exports the
                          layouts from common), binding-preview.ts
                          (live bound-arrow preview), insert-diagram.ts (AI insert: placeDiagram,
                          insertViewport, MAX_GENERATED_ELEMENTS), alt-guard.ts
                          (keeps an Alt canvas gesture from opening the browser menu),
                          pointer.ts, draw-tool.ts (start/update/finish draft),
                          eraser.ts (eraserSamples, erasableAlong), laser-trail.ts (createLaserTrails,
                          laserSegments, smoothLaserPoints, followRemoteCursors, LASER_* constants,
                          laserClock), laser-loop.ts (createLaserLoop:
                          frames only while a trail is visible), reduced-motion.ts (prefersReducedMotion),
                          culling.ts (viewBounds,
                          createCuller; renderBounds is in common), scene-selectors.ts (per-element store
                          selectors, sceneOrder, selectHasContent), frame-coalescer.ts, stress-scene.ts (dev),
                          selection.ts (topmostHit, idsInBox, click rules),
                          transform.ts (elementFromNodeTransform, transformer settings),
                          style.ts (getCommonStyle, MIXED, styleTarget), style-panel-view.ts
                          (stylePanelView: flat, shallow-compared panel state), custom-color.ts
                          (parseCustomColor, isColorChecked), selection-actions.ts (canGroup,
                          canUngroup), style-options.ts
                          (palette, widths, sizes, fonts: the only place for these choices),
                          presence-view.ts (presenceView, initials by grapheme, MAX_AVATARS),
                          cursor-expiry.ts (sweepCursors, clampCursorPoint), cursor-sweeper.ts,
                          cursor-label.ts,
                          element-props.ts (element -> Konva props, z-order, memo compare),
                          import-scene.ts (readSceneFile, addOffset, replaceViewport)
    features/devtools/lib/  measure-cursors.ts (dev)
    features/export/lib/  download.ts (exportFileName, downloadBlob), png.ts (exportPng), svg.ts
                          (exportSvg),
                          limits.ts (canvas size limits, fitExportScale), export-elements.ts
                          (elementsToExport), export-options.ts (dialog options, session
                          memory, outputSize, PREVIEW_MAX_ELEMENTS), copy-png.ts (Copy as PNG:
                          clipboard support, gesture-safe write order, TypeError retry)
    shared/lib/           throttle.ts, after-paint.ts
    shared/config.ts      NEXT_PUBLIC_* env
    shared/api/api.ts     typed API client (createApi, ApiError, NETWORK_ERROR_MESSAGE);
                          shared/api/api-client.ts is the app instance
    features/thumbnail/lib/  thumbnail-scheduler.ts (10 s idle, 30 s interval), signature.ts
                          (sceneSignature), make-thumbnail.ts (320 px PNG, JPEG fallback),
                          editor-idle.ts, measure-thumbnails.ts (dev)
    shared/env-mode.ts    IS_DEV (NODE_ENV only)
    shared/brand-icons.ts favicon, apple-icon and theme-color colours (copies of tokens.css, checked by
                          brand-icons.test.ts; on the colour-lint allow-list), brandIconSvg
    shared/theme.ts       canvas colors: getCanvasTheme(theme) (background, grid dot, selection,
                          handles, binding highlight, cursor outline, own laser trail, arrow-label box,
                          image placeholder), EXPORT_BACKGROUND (always light), JPEG_MATTE (data),
                          ERASE_PREVIEW_OPACITY
    features/editor/store/  editor-store.ts (Zustand + commit + tool lock + draft, selection,
                          move, transform, endpoint edit, eraser and delete actions),
                          insertGenerated (AI insert, viewSize from EditorBody),
                          editor-store-context.tsx, tools.ts (TOOLS, TOOLBAR_TOOLS,
                          VIEWER_TOOLS); canEdit / canEditRole: viewers are read-only (LLD 7.3)
    shared/sync/          sync-adapter.ts (interface, SyncSink), frame-batcher.ts (remote/batch
                          updates once per frame), cursor-batcher.ts (remote cursors once per frame)
    features/editor/sync/ local-adapter.ts (guest localStorage), sync-sink.ts (createSyncSink)
    scripts/              measure-commit.ts (dev: times commit() in the 1,000-element scene),
                          measure-svg.ts (dev: times elementsToSvg), svg-parity.ts (dev: PNG
                          vs SVG pixel parity; needs pnpm dev and Chrome; run with npx tsx),
                          measure-thumbnail.ts (dev: thumbnail time and leaks, needs pnpm dev),
                          measure-cursors.ts (dev: fps with 20 simulated cursors, needs pnpm dev)
  http-server/src/        index.ts (listen, SIGTERM/SIGINT), app.ts (createApp(options), no env, wires
                          services and routers), config.ts (env);
                          features/ (one folder per feature; a route file is path, middleware and a
                          thin handler; logic and Prisma calls are in the *Service; features never
                          import each other): health/; auth/ (auth.ts routes, authService.ts:
                          signup, signin with the dummy verify, findUser; password.ts argon2id);
                          canvases/ (canvases.ts, canvasService.ts, thumbnail.ts
                          checkThumbnailDataUrl); members/ (members.ts, membersService.ts: list,
                          changeRole, remove, WS notify after the commit); sharing/ (shareLinks.ts
                          owner routes, share.ts join, shareLinkService.ts, share-token.ts);
                          ai/ (ai.ts GET /ai/usage, aiGenerate.ts POST /canvases/:id/ai/generate,
                          usageService.ts (reserve, refund, getUsage), aiService.ts (reserve ->
                          Gemini -> layout -> response schema, one refund in finally),
                          geminiClient.ts (prompt -> validated DiagramSpec, 20 s shared deadline,
                          one retry, AI_* errors), systemInstruction.ts (the only system prompt));
                          platform/ (shared, never imports features/): app-error.ts, logger.ts
                          (REDACT_PATHS, redactRequest for share token URLs), prisma-error.ts
                          (prismaErrorCode, isEmailTakenError, isForeignKeyError), ws-notifier.ts
                          (internal calls to the WS server, 2 s, never fails a request); auth/
                          (jwt.ts session + ws ticket, session-cookie.ts, require-auth.ts,
                          require-role.ts, membership.ts: createFindRole, the one role query);
                          http/ (error-handler, not-found, validate, origin-check, rate-limit (IP
                          auth limit, IP share join limit, per-user limit), no-store)
  http-server/tests/      unit/ (mirrors src/), integration/ (*.int.test.ts, one database, files
                          run one at a time), fixtures/ (test-app.ts buildTestApp; integration/:
                          test DB guard, global-setup, setup, context; test-env.ts reads
                          TEST_DATABASE_URL)
  ws-server/src/          index.ts (wiring, SIGTERM/SIGINT), server.ts (createWsServer: noServer upgrade,
                          Origin 403, ticket, heartbeat), connection.ts (per-socket queue, join,
                          limits), shutdown.ts (createShutdown), clock.ts (injected Clock),
                          listen.ts (listenOnPort: bound port for both listeners),
                          logger.ts (redactQuery, errorForLog), socket-sender.ts (bufferedAmount
                          check), auth/ticket.ts (verifier + one-time jti), limits/rate-limiter.ts
                          (token bucket, violations), rooms/ (scene.ts: applyElementsUpdate, caps,
                          pruneExpiredTombstones; flush-scheduler.ts; room.ts (clients, presence:
                          users once per user, user_joined / user_left, cursor relay); room-manager.ts: changeRole, removeUser, deleteCanvas,
                          startMembershipRecheck), internal/ (internal-server.ts: the internal listener,
                          secret.ts: secretsEqual), store/ (types.ts RoomStore, prisma-store.ts)
  ws-server/              tests/unit/ (mirrors src/), tests/fixtures/ (fakes, tickets, elements);
                          scripts/smoke.ts (dev only, needs pnpm dev);
                          convergence/ (pnpm test:convergence: real store + WsAdapter clients
                          behind chaos proxies, invariants, traces; LLD 12; its *.test.ts files,
                          e.g. images.e2e.test.ts, run in pnpm test)
packages/
  common/src/             index.ts (barrel; not diagram-layout), env.ts, fake-measure.ts (fakeMeasure,
                          fakeWrapText, fakeFontMetrics for tests);
                          elements/ (element.ts: schema, ELEMENT_LIMITS; element-factory.ts:
                          createElement, bumpElement, nextZIndex; style.ts: applyStyle,
                          styleFieldApplies, MIN_FONT_SIZE; fonts.ts: FONT_STACKS, TEXT_LINE_HEIGHT;
                          text-layout.ts: MeasureText, shapeTextLayout, arrowLabelLayout, hasTextFields;
                          image.ts: checkImageDataUri (schema), placeImage(s), image caps, exceedsImageCap);
                          geometry/ (geometry.ts: getElementCenter, getDiamondPoints,
                          getContainerTextBox, getPolylineMidpoint, getArrowheadPoints; bounds.ts:
                          getElementBounds, boxesIntersect, getSelectionBounds; hit-test.ts:
                          pointInElement; rounded-rect.ts: clampedCornerRadius, nearestOnRoundedRect,
                          insideRoundedRect (hit-test and binding); render-bounds.ts: renderBounds, getExportBounds,
                          exportPixelSize; viewport.ts: screenToScene, sceneToScreen, zoomAtPoint,
                          stepZoom; binding.ts: nearestOutlinePoint, anchors, findBindingTarget,
                          recomputeBoundArrows, unbindMovedArrows);
                          editing/ (draw.ts: boxFromDrag, snapAngle, linearFromPoints, isTooSmall;
                          freedraw.ts: simplifyPoints, normalizeFreedraw, shouldAddFreedrawPoint;
                          linear-edit.ts: moveLinearPoint, withScenePoints; groups.ts: group,
                          ungroup, expandToGroups with includeLocked; z-order.ts:
                          front/back/forward/backward; paste.ts: pasteElements; history.ts:
                          pushEntry, undo, redo, groups);
                          sync/ (merge.ts: shouldAccept, mergeElements; conflict.ts: classifyRemote,
                          keepHeld, bumpBase, changedBySomeoneElse; ws-messages.ts: client/server
                          message unions, parseClientMessage, WS_CLOSE, canvas caps,
                          WS_MAX_ROOM_USERS, CURSOR_COORD_LIMIT; presence.ts: PRESENCE_COLORS,
                          colorForUser, contrastRatio, readableTextColor, sanitizeDisplayName);
                          io/ (scene-file.ts: serializeScene, parseScene; svg/: elements-to-svg.ts,
                          escape.ts: escapeXml, sanitizeColor, sanitizeFontFamily; tension-path.ts:
                          Konva tension);
                          ai/ (diagram-spec.ts; diagram-layout.ts: specToElements with dagre,
                          estimateTextSize; imported as @repo/common/diagram-layout, not from the
                          index);
                          api/ (api-schemas.ts: ERROR_STATUS, apiErrorSchema, toValidationDetails,
                          roles and hasRole, canvas request/response schemas, isCanvasId, share link
                          schemas, isShareToken; members.ts: member schemas, checkRoleChange,
                          checkRemoval, internal bodies; share-links.ts: decideJoin, isLinkExpired,
                          checkShareExpiry; jwt-claims.ts: claim names, HS256, tolerance)
  db/                     prisma/schema.prisma, prisma/migrations/, prisma7.config.ts,
                          src/client.ts (getPrisma), src/generated/ (gitignored)
  config/                 tsconfig/, eslint/ (base, node, next), prettier.config.js
docs/                     PRD.md, LLD.md, PLAN.md
```

## Commands

```
pnpm dev            # start all apps
pnpm build
pnpm typecheck
pnpm lint
pnpm test           # run before saying a task is done
pnpm test:integration  # http-server against the test database (docker compose up -d postgres-test)
pnpm test:convergence  # real-time sync convergence, 200 seeds (--seed N, --seeds, --clients, --no-chaos)
pnpm format         # prettier --write on the whole repo
pnpm format:check   # prettier --check (for CI)
```

Shared tsconfig, ESLint and Prettier presets live in `packages/config`. A husky pre-commit hook runs lint-staged: ESLint (`--fix`, zero warnings) and Prettier on staged files.

Database (PostgreSQL 18 in Docker on host port 5434, see `docker-compose.yml`; the integration test database `postgres-test` is on 5435, in tmpfs):

```
docker compose up -d
pnpm db:generate    # prisma generate (turbo also runs it before build/typecheck/lint/test)
pnpm db:migrate     # prisma migrate dev; add --name <name> for a new migration
pnpm db:studio      # prisma studio
```

A task is not done until `pnpm typecheck`, `pnpm lint` and `pnpm test` pass.

## Product rules (decided, do not change without asking)

- Guests: plain local canvas only (localStorage). No AI, no cloud save, no collaboration, cannot open share links.
- Signed-in users: cloud save, collaboration, AI (15 prompts per day, resets 00:00 UTC).
- Sharing is link-based only (no email invites in v1). Opening a link requires an account.
- Clean shapes only in v1 (no hand-drawn style).
- All deletes are **hard deletes**. No trash, no soft-delete columns. Account deletion removes everything at once (Prisma cascade).
- AI prompts are **never stored and never logged**. Only prompt text goes to Gemini.

## Architecture rules

- Element data is the single source of truth. Konva nodes are derived from it and never hold state.
- All element changes go through `commit(changedElements)` in the web store. It updates the store, pushes history, then hands changes to the `SyncAdapter` (`LocalAdapter` for guests, `WsAdapter` for signed-in users). The editor never talks to the WebSocket directly.
- Every local change sets `version += 1`, a new random `versionNonce`, and `updatedAt` (`bumpElement` in `common`). `commit` bumps relative to the **stored** version, never the version on the input copy. New elements (not yet in the store) are committed as created by `createElement`, at `version: 1`.
- Deletes are tombstones (`isDeleted: true`) for sync. Do not remove elements from arrays on delete.
- Merge rule is `shouldAccept` in `packages/common` and is used by both client and server. Do not re-implement it.
- Undo and redo create **new versions** (never rewind versions) so they sync normally. Record undo steps only with `commit(changed, { history: true })`: the entry is built inside `commit` from the FINAL set of committed elements (including anything commit adds itself, e.g. bound arrows in task 1.11). Continuous actions (drag, slider) wrap their commits in `beginHistoryGroup` / `endHistoryGroup` so they are one step; no-op steps are dropped. History is in memory only (cleared on refresh).
- Coordinates in data and in WS messages are **scene coordinates**. Convert with `screenToScene` only at the edge.
- Shared zod schemas in `packages/common` validate every HTTP body, every WS message, and every imported JSON file. Types come from `z.infer`.
- Text inside shapes is a `text` field on the shape, not a separate element. `text` is capped at `MAX_TEXT_LENGTH` (5,000) in the schema and the textarea.

## HTTP and WebSocket rules

- Base path `/api/v1`. Error shape: `{ "error": { "code", "message", "details?" } }` using the codes in LLD 5.4.
- Every canvas route uses `requireAuth` then `requireRole(minRole)`. A non-member gets `404`, not `403`.
- Roles on the server are the truth. Hiding buttons in the UI is not a permission check.
- WS auth: client gets a 60 second ticket from `POST /auth/ws-ticket`, connects with `/ws?ticket=...`, then sends `join_room`. Role is read from the database at join time.
- WS limits: payload 512 KB, 200 elements per message, 5,000 live / 10,000 stored / about 20 MB per canvas, `elements_update` token bucket (burst 50, 30 per second), cursors over 30 per second dropped, more than 3 violations in 10 s closes `4429`. Close and error codes only from `WS_CLOSE` / `wsErrorCodeSchema` (LLD 6.4).
- WS server: run ONE instance (rooms are in memory). Rooms, flushes and limits take an injected `Clock` and `RoomStore`; never touch the database or timers directly there. Never log the upgrade URL or a ticket (path only; `redactQuery` covers errors).
- Cookies: httpOnly session cookie named `token`. Never put tokens in localStorage.

## Konva and frontend rules

- Load the editor with `dynamic(..., { ssr: false })` from a Client Component (`EditorLoader`). No `canvas` alias is needed: with Konva 10, `canvas` is an optional peer and the Node backends are separate entry points (`konva/canvas-backend`, `konva/skia-backend`) that the browser build never imports (verified: `next build` passes and no Node canvas code is bundled). Never add a `webpack` config: Next 16 builds with Turbopack and fails on it; use `turbopack.resolveAlias` if an alias is ever needed.
- Pointer positions for zoom and pan are **container-relative** (`toContainerPoint(event, container.getBoundingClientRect())`), never page or window coordinates.
- Konva versions: `konva` 10.8.0, `react-konva` 19.2.7 (react-konva 19.3 needs React 19.3).
- Tool names live only in `TOOLS` (`apps/web/features/editor/store/tools.ts`); the toolbar order is `TOOLBAR_TOOLS`.
- Alt-drag duplicate (select tool only) is `beginMove(ids, { duplicate: true })`: copies via `pasteElements`, created inside the move's history group, so creation plus the drag is one undo step and Escape (tombstones, no history) leaves nothing. Escape always cancels, whatever modifiers are held. Only `AltGuard` may `preventDefault` Alt key events, and only while a canvas Alt gesture is armed.
- Clipboard format: text/plain JSON `{ type: "excalclone-clipboard", version: 1, elements }`, via the native copy/cut/paste events (`use-clipboard.ts`, `features/editor/lib/clipboard.ts`); our JSON wins, otherwise pasted image files are inserted; a copy over 5 MB shows "Selection is too large to copy" (and a cut deletes nothing); never `preventDefault` Ctrl/Cmd+C/X/V on keydown, or the browser will not fire those events. They are ignored while an overlay control has focus, so a press on the canvas takes focus back from overlay controls (`use-canvas-focus.ts`). The canvas context menu (U6.7) cannot use those events, so it calls the same shared functions (`clipboard-actions.ts`: copyText, cutText, pasteContent, with the same limits) through the async Clipboard API (`clipboard-commands.ts`; the overlay-focus guard and "memory only without clipboardData" stay in `native-clipboard.ts`). Copy as PNG uses the Async Clipboard API with a fixed order inside the click (save text, start `exportPng`, `write()` with a Promise of the blob) for Safari; see LLD 9.
- Images (LLD 8.10): see the image rules 29 to 32 below. PNG export awaits `ensureDecoded`. Animated GIFs keep the first frame only.
- Every keyboard shortcut is defined only in `SHORTCUTS` (`apps/web/features/editor/lib/shortcuts.ts`), matched by `event.key` case-insensitively. Single-key shortcuts never fire with Ctrl, Cmd or Alt held; only `mod` entries (undo, redo) use Ctrl/Cmd. Nothing fires while typing in a text field or while a modal dialog is open (`isModalOpen`), and `preventDefault` only when the shortcut acts. Export has no shortcut (Ctrl/Cmd+Shift+E clashes with Firefox's Network Monitor). `?` opens the shortcuts help (`help` action, matched by `event.key` whatever Shift does; blocked only by Ctrl, Cmd, Alt, typing, a modal, key repeat or a gesture; allowed for viewers); a new `SHORTCUTS` action type needs its group in `GROUP_OF_ACTION` (`shortcut-groups.ts`), or typecheck and the help test fail.
- UI floating over the canvas (toolbar, zoom controls, panels) must carry `data-ui-overlay` and sit outside the canvas container; pointer-downs on it never start a draft. The one exception is the text editing textarea: it is inside the container (so wheel and middle-button pan reach the canvas) and carries `data-ui-overlay` plus `data-text-editor`. Overlay buttons must not keep focus after a mouse click (`onMouseDown` preventDefault) so Space cannot press them.
- The draft renders only in the interaction layer and goes through `commit` only on pointer-up (LLD 8.5).
- Freedraw and eraser (LLD 8.5 items 2 and 6) stay active after use. Freedraw distances are screen px divided by the zoom (skip 1.5 px, simplify 1 px, at most 5,000 raw points); a click draws no dot. The eraser reuses `pointInElement` (transparent shapes by outline only), skips locked elements, takes whole groups, previews with `faded` and erases everything in ONE commit on pointerup; Escape, pointercancel and blur erase nothing.
- Arrow binding (LLD 8.6): bound arrows follow their shapes only through `commit` (`recomputeBoundArrows`, same commit, same undo step, versions bumped once); never move bound arrows anywhere else. Remote updates are never recomputed: they arrive with their arrows already moved by the sender (rule 18; a shape and its arrow moved by two people at once can leave the arrow detached until the next move, `TODO(hardening)`). Arrows moved or transformed without their shapes lose those bindings (`unbindMovedArrows`). Ctrl/Cmd disables binding while dragging an arrow end; never use Alt for it. Previews use `binding-preview.ts` with the same recompute.
- Text editing (LLD 8.7): open with the store's `editText(id)` / `createText(point)`, save only with `endTextEdit()` (one undo step; a second call is a no-op; new blank text is discarded). Text is measured only in `text-measure.ts` (Konva); pure code takes a `MeasureText` parameter and unit tests pass `fakeMeasure` (`common`, re-exported by `shared/test/fake-measure.ts`). Font stacks and the line height come only from `elements/fonts.ts` in `common` (re-exported by the web `fonts.ts`), for Konva, measurement, the textarea, PNG and SVG export alike; if web fonts are ever added, re-measure after `document.fonts.ready`. Shape text is never clipped (no fixed Konva height, no SVG clip).
- Style changes go only through `applyStyle` (via the store's `applyStylePatch`): it touches only the 11 style fields and only where they apply (LLD 3.1; `roundness` on rectangles, `startArrowhead` / `endArrowhead` on arrows, never lines; a missing head equals null). Panel choices (palette, widths, sizes, fonts, corners, arrowheads) live only in `style-options.ts` (font values come from `fonts.ts`); corner and arrowhead controls use string ids mapped to stored values in `lib/style.ts`, never null as a control value.
- Hit-testing a rectangle with `roundness > 0` follows its drawn rounded outline (`geometry/rounded-rect.ts`, shared with binding); selection, the eraser and `textEditHit` all go through `pointInElement`.
- Resize and rotate (LLD 8.5 item 5): Konva nodes never keep scale. On transformend convert with `elementFromNodeTransform`, reset scale to 1 and commit in the same tick. Single lines and arrows use endpoint handles, not the Transformer. Pointer events over Transformer anchors or handles belong to Konva (`isOverHandle`).
- Selection uses geometry hit-testing (`pointInElement`, `topmostHit`), not Konva hit detection. Moves keep a local `move` state; committed positions are always start + total distance, throttled to 50 ms; the scene layer draws the uncommitted part as an offset (LLD 8.5 item 4).
- Three layers: scene (committed elements), interaction (draft, transformer, selection box), overlay (laser trails, remote cursors, guides, `listening={false}`; rendered by `Canvas`, name `overlay`).
- Laser pointer (PRD COL-11, LLD 8.5 item 8): never an element, never through `commit`, history or `activeIds`. Trails live in the `createLaserTrails` object from `Canvas`, never in the store; they are drawn by one Konva `Shape` and a frame loop that runs only while a trail is visible. Viewers may use it (`VIEWER_TOOLS`). It is shared only through the cursor messages (`laser` flag, store `laserActive` set by the laser tool); other users' trails come only from `remoteCursors` (`followRemoteCursors`), in their presence colour.
- Memoize each element component (`React.memo` with `elementNodePropsEqual`) on `id`, `version` **and** `versionNonce`: two clients can produce the same version with different nonces. Render only elements inside the viewport (culling).
- Performance (LLD 8.8): the scene layer is `listening={false}` and culled (`renderBounds` includes stroke, arrowheads and overflowing text; selected, moving and edited elements are always rendered). Scene elements subscribe per id through `scene-selectors.ts`; selectors must return primitives or stable references. Culled nodes are recreated, so expensive per-element state (decoded images, measurements) lives in module caches, never in component state; exports render everything. Moves and pans reach the store once per animation frame (`frame-coalescer.ts`); remote/batch updates go through `FrameBatcher` -> `applyRemoteElements`. Never `findOne` per id for many nodes. Measure fps on the production build.
- Theme colors used from code live in `apps/web/shared/theme.ts`: `getCanvasTheme(theme)` for the canvas (also the arrow-label box), `EXPORT_BACKGROUND` for PNG, SVG and thumbnails (always light), `JPEG_MATTE` for image re-encoding (data, never themed). Element colors are mapped only at draw time with `themeColor`; image pixels are never recolored. Never hard-code colors in components.
- Elements being dragged or edited locally (`activeIds`) ignore remote updates until released.
- Target: 60 fps with 1,000 elements.
- PNG export uses an off-screen Konva stage. SVG export uses our own serializer in `packages/common`, with shared geometry helpers so it matches the canvas.

## Code style

- Strict TypeScript. No `any` unless commented why. No default exports except Next.js pages and layouts.
- Small files and small functions. Pure logic goes in `packages/common` with tests.
- No top-level side effects in features/ or shared/. If one is needed, add it to sideEffects.
- Validate env vars with zod at server start. Never read `process.env` outside a config module: `apps/http-server/src/config.ts`, `apps/ws-server/src/config.ts`, `apps/web/shared/config.ts` (only `NEXT_PUBLIC_*`), and `apps/web/shared/env-mode.ts` (only `process.env.NODE_ENV`, exported as `IS_DEV` for development-only UI). Use `parseEnv` and `envFields` from `common`. Packages get values passed in (e.g. `getPrisma(config.DATABASE_URL)`). One `.env` at the repo root; ESLint enforces all of this. New variable: add it to the config schema, `.env.example`, LLD section 11 and `turbo.json` `dev.passThroughEnv`.
- No secrets in the repo. Keep `.env.example` up to date.
- Logging with `pino`. Never log passwords, tokens or prompt text.

## How to work

1. Make a short plan first and wait for approval on anything bigger than one file.
2. Work in small slices. One task, one commit.
3. For logic in `packages/common`, write the tests first.
4. Touch only the files the task needs. Do not reformat or refactor unrelated code.
5. Run `pnpm typecheck && pnpm lint && pnpm test` before finishing.
6. For canvas or real-time work, tell me what to check by hand in the browser.
7. If an API or library behavior is uncertain (Konva, Next.js, Prisma, Gemini), check the official docs and the pinned version instead of guessing.

## Never do

- Never skip a role check or loosen CORS to make something work.
- Never store tokens or user data in localStorage (guest canvas data is the only allowed use).
- Never add soft delete, trash, or prompt history.
- Never change the element schema or WS message formats without updating `common`, LLD and tests together.
- Never commit `.env` files or API keys.

## Current phase

Phase 5: AI text-to-diagram (see `docs/PLAN.md` section 10). Update this section as tasks finish.

- Done: Phase 0, Phase 1 (tasks 1.1 to 1.13, plus Alt-drag duplicate), Phase 2 (2.1 to 2.5), Phase 3 (3.1 to 3.7), Phase 4 (4.1 to 4.8), 1.14b image insert, paste and export (finished in I.7: end-to-end sync test, malicious `src` tests, caps checked), 5.1 Gemini client, 5.2 layout and conversion.
- Committed: 5.3 daily counter and 5.4 generate endpoint (`3fecfd5`), 5.5 prompt panel (`7edc984`), 5.6 insert as one undo step (`69d6b11`).
- Skipped for now: the other 1.14 optional P1 extras (dark theme, lock, align, snapping, rounded corners and arrowheads UI; image insert is done as 1.14b), 2.6 embed scene data in PNG and SVG, 3.8 OAuth and password reset, 3.9 moving a guest canvas into the account.
- Now: 5.7 prompt test set (not started).
- Added out of phase (PLAN 4.10, PRD COL-11): 4.10a laser pointer, local (done); 4.10b shared laser over the cursor messages (done).
- Not in this phase: 5.8 follow-up prompts and more diagram types (after v1), follow mode and comments (after v1), polish and launch (phase 6).

UI track (`docs/UI-PLAN.md`, a separate track next to `docs/PLAN.md`): U0 (audit `docs/UI-AUDIT.md` with decisions D1 to D10, tokens, base styles, guards, screenshot script), U1 (theme cookie and provider, canvas dark mode, tokenized chrome) and U2 done: shared UI primitives in `shared/ui/` with a dev gallery at `/dev/ui` (`scripts/ui-shots.ts --pages gallery`). Screens adopt the primitives from U3 on; only Modal and StatusMessage were restyled in place. U3.1 and U3.2 done: landing page at `/` and privacy page at `/privacy` (`features/landing`). U4 done: sign in and sign up redesign (`AuthShell`). U5.1 done: app shell and user menu (`features/shell`, route group `(app)/(shell)`). U5.2 done: dashboard redesign. U5.3 done: settings page (`/settings` protected in the route rules and proxy matcher, Settings item in the user menu). U6.1 to U6.3 done: editor toolbar, zoom and undo controls (U6.1); style panel redesign, Popover primitive in `shared/ui` (U6.2); corner and arrowhead controls, `applyStyle` now 11 fields, rounded-outline hit-testing (U6.3). U6.4 done: editor header pill, main menu on the Menu primitive (with the account entries), guest header, share and members dialogs and problem panels on the primitives. U6.5 done: keyboard shortcuts dialog (`ShortcutsDialog`, opened by `?`, the main menu item and a bottom-right button; Mac symbols; viewers see only what they can use). U6.6 done: responsive editor layout under 768 px (toolbar scrolling at the bottom, zoom and undo above it, style panel as a bottom sheet, shrunk header, 44 px targets, safe-area insets through the `--ed-*` variables of `Editor.module.css`, `viewport-fit=cover` on `/draw` and `/canvas/[id]` only). Known gap: from 768 to about 1010 px the desktop toolbar and the header overlap (open question). U6.7 done: canvas context menu (right-click on a selected element: selection menu; elsewhere: canvas menu; the tools still ignore right-click). U7 done: toolbar "Insert image" button, full `src` check in the element schema, image cap on paste, duplicate, Alt-drag and import, guest storage-full toast, crossed-out broken image (the rest came with 1.14b). U8 done: one toast area (`ToastViewport` in the root layout, all `StatusMessage`s feed it; conflict and View-only notices use the neutral info tone), not-found, error and global-error pages, `CanvasLoading`, offline status as a warning pill under the header, opening motion for menus, popovers, tooltips, dialogs and toasts plus a 120 ms button press (all off with reduced motion, `reduced-motion.test.ts`), light and dark favicons, apple-touch-icon and theme-color per scheme. TODO(fonts): the canvas font stack starts with `Inter`, the same name as the UI web font from next/font, so canvas text can measure and render with the web font (text measurement and SVG parity risk, 0.8 % in the U7 parity run); fix in its own task. U9 done: `eslint-plugin-jsx-a11y` (flat recommended, in `packages/config/eslint/next.js`; line-level disables with a reason only), keyboard pass on every screen and dialog (editor header now after the toolbar in the DOM, editor root is a `main`, AI panel returns focus to its button on a keyboard close), cursor label contrast tests, Lighthouse and fps re-measured, docs synced (LLD 7.4 and 8.2). Open from U9: 4 of 10 presence colours are under 3:1 on the dark canvas and the dark cursor outline equals the background (LLD 7.4; PRD ED-22 stays open until fixed); `scripts/measure-theme.ts` theme-switch timing still looks for the old toggle (use `--no-switch`).

Patterns every change must follow:

1. Elements change only through `commit(changed, { history: true })`; it bumps versions, sends to the adapter, records one undo entry and adds the recomputed bound arrows (`recomputeBoundArrows`) to the same commit. Never move bound arrows anywhere else.
2. Continuous gestures (move, slider drag, Alt-drag duplicate) wrap their commits in `beginHistoryGroup` / `endHistoryGroup`, so they are one undo step and a cancelled gesture records nothing.
3. Every element being dragged, transformed or edited (plus the arrows bound to it) is in `activeIds` until the gesture ends; `busy()` blocks undo, paste and other actions meanwhile.
4. During a move only the not-yet-committed `moveOffset` is rendered (commits every 50 ms, final position = start + total distance); previews (draft, endpoint edit, bound arrows, text) are drawn from local state, never committed.
5. Pure logic goes in `packages/common` (or `apps/web/features/editor/lib`) with tests written first, including rotated cases; break the code on purpose to prove the tests catch it.

Export rules (phase 2):

6. Export renders ALL live elements: no culling, no tombstones, zIndex order. Selection-only export uses the selected elements.
7. PNG and SVG must use the same geometry helpers as the canvas renderers, so they match. `packages/common` has no DOM: text measurement, wrapping and font metrics are injected. SVG text baselines follow Konva's math (`fontMetrics`), never `dominant-baseline`. Check renderer or serializer changes with `scripts/svg-parity.ts`.
8. SVG output is untrusted-input safe: XML-escape all text and attributes, sanitize colors and font families.
9. Imported files (JSON, and later PNG or SVG) are untrusted: size limit, validate with `parseScene`, drop invalid elements, give imported elements new ids via `pasteElements`, and apply Replace or Add as ONE commit with ONE history entry.
10. Export and import run in the browser only. No server endpoints, and they work for guests.

Auth and persistence rules (phase 3):

11. The session is one JWT in an httpOnly cookie named `token`. Never put tokens in localStorage. The WS ticket is a separate 60 second JWT (`typ: 'ws'`, one-time `jti`).
12. All request, response and WS message schemas live in `packages/common` and both sides import them.
13. HTTP errors always use `AppError` and the LLD 5.4 shape. Every canvas route uses `requireAuth` and `requireRole`. A non-member gets 404.
14. Signed-in canvases are saved ONLY by the WS server rooms (debounced flush). The HTTP server never writes elements.
15. `WsAdapter` is the only code that talks to the WebSocket. The editor uses `commit()` and `SyncAdapter`. Remote updates go through `applyRemoteElements`.
16. Deletes are hard deletes (Prisma cascade). Never log passwords, tokens or prompt text.

Collaboration rules (phase 4):

17. The server is the source of truth for roles. The client `canEdit` flag is UX plus defense in depth (`commit()` refuses to change anything for a VIEWER). Never rely on hidden buttons.
18. Remote updates never call `commit()`, never bump versions and never go back into the outgoing queue. While an element is in `activeIds`, remote changes to it are held back: the store keeps the latest held copy (the merge winner) per id, and every local commit of that id bumps above it, so the release wins deterministically. When the gesture lets go of an id without committing it (cancel, a no-op release, an arrow that only followed a moving shape), the held copy goes through the normal merge; a cancel whose throttled commits already beat it restores the held content as a new version. Held copies are cleared after the release, on `replaceElements`, on a downgrade to viewer and on `dispose`. A remote deletion wins over a local gesture: the tombstone applies at once, the gesture lets go of the element (never resurrected by its release), a text edit is discarded, one notice per gesture. Undo and redo skip every element whose current version/nonce differs from `lastLocal` (the copy this user's last local commit produced, updated by every `commit` including undo, redo and import, never by remote applies), except when both are tombstones; skipped elements get the notice "Some changes could not be undone because someone else changed them", and an entry with nothing left is dropped. Pure logic: `sync/conflict.ts` in `common`.
19. Secrets in URLs (share tokens, the WS ticket) are never logged and never sent in a Referer header. The join page removes the token from the URL after use.
20. The internal listener on the WS server needs the shared secret, binds to loopback by default, and its failures never fail the HTTP request that triggered them.
21. Presence colors come only from `colorForUser` (`common`); the client draws only palette colors. Presence lives in the store's `collaborators`, never in `elements`, and is not a live region (only the group label changes). Names are rendered as text only.
22. Cursors never touch `commit()`, history, the element queue or `elements`: they go out through the store's `sendCursor` and come in through `remoteCursors` (per-frame batcher), drawn only in the overlay layer. The laser flag rides on them; a change of it is sent at once (`Throttle.runNow`). Names are drawn through `sanitizeDisplayName`. Any interval or timer that runs for cursors stops when there are none and on unmount.

AI rules (phase 5):

23. AI prompts are never stored and never logged; only the prompt text is sent to Gemini.
24. The Gemini call lives only in `apps/http-server` (`ai/geminiClient.ts`). The API key never reaches the client or any log.
25. Never store or log prompts or model output. Extend pino redaction so a request body for the generate route is never logged.
26. The daily-limit slot is reserved BEFORE the Gemini call and refunded on EVERY failure path (invalid output twice, timeout, 502, 503, any thrown error).
27. AI output always passes `DiagramSpec` validation before layout. Never trust model coordinates.
28. Generated elements enter the scene only through `commit(..., { history: true })` as ONE history entry, never through `applyRemoteElements`: the store's `insertGenerated` (re-validates, caps at 1,000, `placeDiagram` via `pasteElements`, selects them, view change outside history). A refused insert keeps the diagram in the panel (`createGeneratedHolder`) for the Insert button, so no prompt is spent twice.

Image rules (task 1.14b, LLD 3.1 and 8.10):

29. Every image insert (toolbar, menu, drop, paste; one or many files) goes through `insertImageFiles` -> store `insertImages`. That re-checks read-only, busy, loaded and the cap at commit time and makes ONE `commit(…, { history: true })`. Never create image elements anywhere else.
30. Caps count live images only: 20 signed in, 5 for guests (`maxImages`). They are client-side only. Every other way of adding image elements (paste, duplicate, Alt-drag, JSON import) is refused as a whole through `exceedsImageCap`. Insert re-encodes to at most 300,000 characters (`IMAGE_SRC_TARGET_LENGTH`). The schema allows 500,000. 20 images stay under the 20 MB canvas cap and the 10 MB scene file (6.0 MB at the target, 10.0 MB at the maximum). The server relies on its byte and element caps.
31. A `src` is untrusted. The element schema runs the full `checkImageDataUri` (length, prefix, signature, strict base64), so a bad `src` fails the WS message and is dropped on room load, guest load, paste and import. Anything that inserts, decodes or serializes a `src` checks it again. Never fetch a URL from a `src`.
32. Decoded bitmaps live only in `imageCache` (a module cache keyed by `src`), never in component state. One image element can be bigger than `MAX_MESSAGE_BYTES`, so `chunkElements` sends it alone, still under 512 KB (`convergence/images.e2e.test.ts`).

UI rules (UI track, `docs/UI-PLAN.md` section 3):

U1. Colors in UI come only from CSS variables in `apps/web/shared/styles/tokens.css` or from `getCanvasTheme()` (`shared/theme.ts`). No hex or rgb literals in components (a lint guard enforces it, with an allow-list for the token, palette and theme files; CSS is guarded by `shared/styles/no-color-literals.test.ts`).
U2. Element colors are data. A theme only maps them at draw time with `themeColor(color, theme)`. Exports, SVG, thumbnails and JSON never go through it.
U3. Element renderers get the theme from `RenderThemeContext` (default `light`). They never read the DOM. Export and thumbnail code always provides `light`.
U4. The theme preference is the cookie `theme`. Never localStorage.
U5. Use the primitives in `shared/ui/`. Every icon-only button has an `aria-label`.
