# UI/UX Plan: Flowpad (Prompt by Prompt)

**Version:** 0.1 (Draft) · **Date:** November 7, 2026 · **Based on:** PRD v0.2, LLD (repo copy), PLAN v0.1, `CLAUDE.md`

Save as `docs/UI-PLAN.md`. This is a new track. It does not replace `docs/PLAN.md`.

---

## 1. Goal and Principles

Make the product look and feel clean and modern, in a light and a dark theme, without touching how the editor works inside.

**What changes:** visual design, layout, theme, homepage, login and logout, dashboard, settings, editor chrome (toolbar, panels, menus, dialogs), shape corner and arrowhead controls, shortcuts help, images, empty, error and loading states, accessibility.

**What does NOT change:** element schema, `commit()` flow, sync rules, WS messages, HTTP endpoints, security rules, product rules. If a UI task seems to need one of these, stop and ask (the only planned exception is U6.3, listed below).

**Principles**

1. **Tokens first.** Every color, size and shadow comes from one token file. No hex colors inside components.
2. **Canvas data never changes for a theme.** Dark mode only changes how colors are _drawn_. Stored element colors, JSON, SVG, PNG and thumbnails stay exactly as they are.
3. **The canvas is the hero.** Chrome is small, floating and quiet. It never covers drawing space more than needed.
4. **Same pieces everywhere.** One Button, one Modal, one Menu, one Toast. Built once in U2, reused in every screen.
5. **Accessible by default.** Contrast checked by a unit test, keyboard reachable, visible focus, `prefers-reduced-motion` respected.
6. **Small slices.** One task, one commit, checked by eye in both themes.

---

## 2. Decisions to Confirm Before U0

Defaults are my recommendation. Say "go with defaults" or change any row. The agent records the final answers in `docs/UI-AUDIT.md` (U0.1).

| #   | Question                                                | Recommended default                                                                                                                                          | Why                                                                                                                             |
| --- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Product name and logo                                   | **Flowpad**, one constant `APP_NAME` in `apps/web/shared/brand.ts`, a simple SVG wordmark plus icon                                                          | Renaming later is one line                                                                                                      |
| D2  | Styling approach                                        | Keep whatever the repo uses today (the audit finds out). CSS variables are the contract either way. If nothing is set up yet: CSS Modules plus CSS variables | Zero runtime cost, works with SSR and Next 16                                                                                   |
| D3  | Where the theme preference is stored                    | A plain cookie `theme` (`light`, `dark` or `system`), not localStorage                                                                                       | `CLAUDE.md` forbids localStorage except guest canvas data; a cookie also avoids a flash on load                                 |
| D4  | Default theme                                           | `system` (follows the OS)                                                                                                                                    | Least surprise                                                                                                                  |
| D5  | How dark mode colors canvas drawings                    | Render-time color mapping that matches Excalidraw's dark look (invert 93% plus hue-rotate 180°, done as pure math), data untouched                           | Black strokes become light, colors keep their hue, imported files with any color still look right                               |
| D6  | UI font                                                 | Inter through `next/font` (self-hosted). Canvas fonts stay the system stacks in `fonts.ts`                                                                   | Canvas text measurement must not change                                                                                         |
| D7  | Icon set                                                | `lucide-react` for UI icons (check what `ToolIcon` already uses; keep its tool icons if they are custom)                                                     | Consistent, tree-shakable                                                                                                       |
| D8  | Brand accent                                            | **Teal** (starting values in section 4.1). No purple, violet or indigo anywhere in the UI                                                                    | Calm and modern, strong contrast in both themes. Swapping to another non-purple hue later means changing only the accent tokens |
| D9  | Theme saved to the account (follows you across devices) | **No** in this track (cookie only)                                                                                                                           | Needs a DB column and an endpoint; can come later                                                                               |
| D10 | Mobile editing                                          | Layout adapts for tablets and phones (U6.6). Touch pinch zoom is not part of this track (PRD ED-24 is P2)                                                    | Keeps the track focused                                                                                                         |

---

## 3. Rules That Must Not Break

These already exist in `CLAUDE.md` and the LLD. Every prompt below repeats the key ones, because the agent forgets.

- All element changes go through `commit(changed, { history: true })`. UI never edits elements any other way.
- UI floating over the canvas carries `data-ui-overlay`, sits outside the canvas container, and overlay buttons do not keep focus after a mouse click (`onMouseDown` preventDefault) so Space cannot press them.
- Keyboard shortcuts are defined only in `SHORTCUTS` (`apps/web/features/editor/lib/shortcuts.ts`). Nothing fires while typing or while a modal is open (`isModalOpen`).
- Tool names only in `TOOLS`. Style changes only through `applyStyle` (via `applyStylePatch`). Panel choices only in `style-options.ts`.
- Theme colors used from code live in `apps/web/shared/theme.ts`. No hard-coded colors in components.
- Exports (PNG, SVG, JSON) and thumbnails always use the light theme.
- Never put tokens or user data in localStorage.
- `/` and `/draw` never load the session. `/` must not load Konva or the editor.
- Route protection lives in `features/auth/lib/route-rules.ts`; a new protected page must be added there with tests.
- Names are rendered as text only (`sanitizeDisplayName`). Never log prompts, tokens or tickets.
- Performance target stays 60 fps with 1,000 elements. Measure on the production build after any change that touches rendering.
- Strict TypeScript, no `any` without a comment, no default exports except Next pages and layouts, unit tests next to the code, `pnpm typecheck && pnpm lint && pnpm test` before done.

**New rules this track adds to `CLAUDE.md`** (U0.2 writes them):

U1. Colors in UI come only from CSS variables in `tokens.css` or from `getCanvasTheme()`. No hex or rgb literals in components (a lint guard enforces it, with an allow-list for the token, palette and theme files).
U2. Element colors are data. A theme only maps them at draw time with `themeColor(color, theme)`. Exports, SVG, thumbnails and JSON never go through it.
U3. Element renderers get the theme from `RenderThemeContext` (default `light`). They never read the DOM. Export and thumbnail code always provides `light`.
U4. The theme preference is the cookie `theme`. Never localStorage.
U5. Use the primitives in `shared/ui/`. Every icon-only button has an `aria-label`.

---

## 4. Design Language (starting values)

The agent finalizes these in U0.2. The contrast unit test decides if a value is allowed.

### 4.1 Color tokens

| Token                            | Light     | Dark      |
| -------------------------------- | --------- | --------- |
| `--bg-app`                       | `#f7f7f8` | `#0e0e11` |
| `--bg-surface` (cards, panels)   | `#ffffff` | `#18181b` |
| `--bg-elevated` (menus, dialogs) | `#ffffff` | `#1f1f23` |
| `--bg-subtle` (hover, inputs)    | `#f1f1f3` | `#27272a` |
| `--bg-canvas`                    | `#ffffff` | `#121212` |
| `--border`                       | `#e4e4e7` | `#2e2e33` |
| `--border-input` (needs 3:1)     | `#8a8a93` | `#71717a` |
| `--text`                         | `#18181b` | `#fafafa` |
| `--text-muted`                   | `#52525b` | `#a1a1aa` |
| `--text-faint`                   | `#63636d` | `#8b8b95` |
| `--accent`                       | `#0f766e` | `#2dd4bf` |
| `--accent-hover`                 | `#115e59` | `#5eead4` |
| `--accent-text` (text on accent) | `#ffffff` | `#042f2e` |
| `--accent-subtle` (selected bg)  | `#f0fdfa` | `#0d2e2b` |
| `--danger`                       | `#dc2626` | `#f87171` |
| `--success`                      | `#15803d` | `#4ade80` |
| `--warning`                      | `#b45309` | `#fbbf24` |
| `--focus-ring`                   | `#0f766e` | `#5eead4` |

**Palette rule:** the whole UI is neutral grays plus one teal accent (green, amber and red only for success, warning and danger). No purple family colors (violet, indigo, lavender, magenta-leaning blues) in tokens, landing art, illustrations or the logo. To change the accent later, edit only the five `--accent*` tokens and `--focus-ring`; nothing else depends on the hue.

### 4.2 Everything else

| Area           | Values                                                                                                                                                            |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Type scale     | 12, 13, 14 (body), 16, 20, 24, 32, 48. Weights 400, 500, 600. Line height 1.5 body, 1.2 headings. Mono stack for keyboard hints                                   |
| Spacing        | 4 px grid: 4, 8, 12, 16, 24, 32, 48, 64                                                                                                                           |
| Radius         | 6 (inputs, small buttons), 8 (buttons), 12 (cards, panels), 16 (dialogs), 999 (pills)                                                                             |
| Shadow         | `sm` (subtle border-like), `md` (floating panels), `lg` (menus, dialogs). Dark theme uses darker, lower-spread shadows plus a 1 px border                         |
| Motion         | 120 ms (hover, press), 180 ms (menus, dialogs), ease-out. Nothing animates on the canvas itself. `prefers-reduced-motion`: no transforms, opacity only or nothing |
| Z-index layers | canvas 0, overlay UI 10, header 20, menus and popovers 30, modal 40, toast 50, tooltip 60 (tokens, never raw numbers)                                             |
| Hit targets    | At least 32 px on desktop, 44 px on touch layouts                                                                                                                 |
| Focus          | 2 px ring with 2 px offset, `:focus-visible` only                                                                                                                 |

### 4.3 How the canvas gets dark mode

- `getCanvasTheme(theme)` in `shared/theme.ts` returns: canvas background, grid dot color, selection color, selection box fill, binding highlight, transformer anchor colors, eraser preview, cursor outline, arrow-label background.
- `themeColor(color, theme)` is a pure function. Light returns the color unchanged. Dark applies the CSS filter math `invert(93%) hue-rotate(180deg)` to the color (so `#1e1e1e` becomes about `#e2e2e2`, `#ffffff` about `#121212`). `transparent` stays `transparent`. Opacity is not touched. Unparseable input is returned as is. Results are cached in a small map.
- `RenderThemeContext` tells the renderers which theme to draw. `Canvas` provides the user's resolved theme. `ExportStage`, the thumbnail maker and the SVG export always provide `light`.
- Gotcha already in the code: `CANVAS_BACKGROUND` is used behind arrow labels by both the canvas and export. In dark mode the canvas label background is the dark canvas color, in export it stays white. This is why export must provide `light` explicitly.
- Style panel swatches show the _mapped_ color (what you will see), while the stored value stays the original.

---

## 5. Plan at a Glance

Estimates are working days for one developer with an AI agent. Ranges, not promises.

| Phase                                     | Goal                                                                               | Estimate    | Result                                |
| ----------------------------------------- | ---------------------------------------------------------------------------------- | ----------- | ------------------------------------- |
| U0 Audit and foundation                   | Know what exists, tokens, rules, screenshot script                                 | 1 to 2 days | Tokens in place, baseline screenshots |
| U1 Theme system                           | Light, dark, system everywhere including the canvas                                | 2 to 3 days | Theme toggle works app-wide           |
| U2 UI primitives                          | Button, Menu, Modal, Toast and friends                                             | 2 days      | Component gallery                     |
| U3 Homepage                               | Landing page and privacy page                                                      | 2 to 3 days | Public face of the product            |
| U4 Auth screens                           | Sign in and sign up                                                                | 1 to 2 days | Modern login                          |
| U5 App shell, dashboard, settings, logout | Navigation, user menu, canvas list                                                 | 2 to 3 days | Signed-in experience                  |
| U6 Editor chrome                          | Toolbar, style panel, corners and arrowheads, header, shortcuts dialog, responsive | 4 to 6 days | New editor look                       |
| U7 Images                                 | Paste, drop, insert, copy, export                                                  | 2 to 3 days | Image support                         |
| U8 States and feedback                    | Toasts, errors, empty and loading, motion                                          | 1 to 2 days | No rough edges                        |
| U9 Accessibility, QA, docs                | Audit both themes, update docs                                                     | 1 to 2 days | Ready for Phase 6                     |

**Total:** about 19 to 29 working days.

### Where it fits in the main plan

You are in Phase 5 (5.1 and 5.2 done). Recommended order:

1. **U0, U1, U2 now** (about 5 to 7 days). These make the base everything else sits on.
2. **Then Phase 5.3 to 5.7.** Build the AI prompt panel (5.5) with the new primitives, not the old styles.
3. **Then U3 to U9.**
4. **Then Phase 6.** The account deletion screen (6.1) and error states (6.3) use the new primitives. Items in Phase 6 that this track already covers: shortcuts help dialog (6.8) and most of 6.3 (U8).

If you would rather finish the AI server work first, 5.3 and 5.4 are server-only and do not conflict with U0 to U2.

---

## 6. Workflow for Every Task

Same loop as before:

1. Paste the prompt. The agent shows its **plan first**.
2. You paste the plan to me. I reply with a verdict, answers, a ready-to-paste reply block, a by-hand check list, the commit command.
3. The agent builds. Final report under N lines.
4. You check by hand (list under each task) and commit.

**Visual QA checklist (run on every UI task)**

- [ ] Light theme and dark theme both look right.
- [ ] Desktop width (1440) and phone width (390). Nothing overflows sideways.
- [ ] Tab through everything: order makes sense, focus ring visible.
- [ ] Mouse press on overlay buttons does not steal canvas focus. Space still pans.
- [ ] Reduced motion on: no animations.
- [ ] No hard-coded colors added (`git diff` search for `#` and `rgb(`).
- [ ] Console has no errors or warnings.
- [ ] Canvas tasks: draw, move, undo, refresh still work. `pnpm typecheck && pnpm lint && pnpm test` green.

**Start of every fresh agent session** (paste first):

```
Read CLAUDE.md, docs/LLD.md (sections 7, 8, 9 and 10) and docs/UI-PLAN.md.
We are working on the UI track (UI-PLAN.md), not on Phase 5 tasks.
Rules that apply to every task: colors only from tokens.css or getCanvasTheme (no hex in components);
element colors are data and only mapped at draw time; exports and thumbnails always light;
overlay UI carries data-ui-overlay and does not keep focus on mouse click;
shortcuts only in SHORTCUTS; elements only change through commit(); theme preference is a cookie,
never localStorage; every icon-only button has an aria-label.
Do only the task I give you. Do not refactor unrelated code. Show me the plan first.
```

---

## 7. U0: Audit and Foundation (1 to 2 days)

### U0.1 Audit (no code changes)

```
Task U0.1: UI audit. Do NOT change code.

Audit apps/web and write docs/UI-AUDIT.md (max 120 lines):
1. How is the UI styled today (Tailwind, CSS modules, global CSS, inline styles)? Which packages are used for icons and fonts?
2. A table of every component under features/, shared/ui/ and app/ pages: file, what it is, how it is styled, number of hard-coded color literals, what it needs for the new design (restyle, rebuild, keep).
3. Every place that uses constants from shared/theme.ts (CANVAS_BACKGROUND, SELECTION_COLOR, SELECTION_BOX_FILL, ERASE_PREVIEW_OPACITY) and every other color literal in Konva code (transformer, handles, cursors, binding highlight, grid, text editor overlay).
4. List duplicated button/input/dialog styles that should become shared primitives.
5. Check which parts of the editor chrome exist today and where they sit (toolbar, style panel, zoom controls, undo/redo buttons, main menu, header). Say if undo/redo buttons exist.
6. Does the repo have eslint-plugin-jsx-a11y?
7. List every purple-family color in the app today (violet, indigo, lavender, purple-ish blues): in CSS, in shared/theme.ts (SELECTION_COLOR and friends), in the Konva handles and highlights, in the presence palette (colorForUser) and in the style palette. For the style palette (colors users DRAW with) and the presence palette (collaborator colors), do not change them yet; just list them so I can decide.
8. Propose answers to decisions D1 to D10 in docs/UI-PLAN.md section 2 based on what you find (keep my defaults unless the repo says otherwise).

No code changes in this task. Show me the plan first. Final report under 20 lines.
```

**Check by hand:** read `docs/UI-AUDIT.md`. Paste the decisions part to me.
**Commit:** `docs: ui audit`

### U0.2 Tokens, base styles, brand constant, rules

```
Task U0.2: design tokens and foundation. Use docs/UI-PLAN.md sections 3 and 4 and the answers to D1 to D10 in docs/UI-AUDIT.md.

1. Create the token file (apps/web/shared/styles/tokens.css or the place the audit chose) with CSS variables for the color tokens in UI-PLAN 4.1, plus type scale, spacing, radius, shadow, motion durations, z-index layers (4.2). Light values under [data-theme="light"], dark values under [data-theme="dark"], and color-scheme set for each. Light is the fallback when no data-theme is set.
2. Base styles: reset, body background and text from tokens, :focus-visible ring using --focus-ring, ::selection color, subtle scrollbars, a prefers-reduced-motion rule that removes transitions and animations.
3. Load Inter with next/font (self-hosted) for UI text. Do NOT change the canvas font stacks (fonts.ts).
4. apps/web/shared/brand.ts: export const APP_NAME = "Flowpad" (and tagline constant). Replace hard-coded product names in titles and metadata with it, nothing else.
5. Unit test (Vitest, in apps/web/shared/ui/lib/): read tokens.css from disk, parse the variables for both themes, and assert with contrastRatio from common: text, text-muted, text-faint on bg-surface and bg-subtle >= 4.5; accent-text on accent >= 4.5; danger, success and warning on bg-surface >= 4.5; border-input on bg-surface >= 3; focus-ring on bg-surface and bg-app >= 3. If a value in UI-PLAN 4.1 fails, fix the value and tell me. Also assert the palette rule: parse the hue of --accent, --accent-hover, --accent-subtle and --focus-ring in both themes and fail if any hue falls between 235 and 335 degrees (blue-violet to magenta, the purple family); grays with very low saturation are exempt. Break one token on purpose to prove each test fails, then restore it.
6. Lint guard: add an ESLint rule (no-restricted-syntax on string literals matching hex or rgb/hsl colors) for apps/web/features/**/components, apps/web/shared/ui and apps/web/app, with an allow-list for tokens, shared/theme.ts, style-options.ts palette and the dev-only files. Existing violations: do NOT fix them now; list them in a warning-free way (for example an eslint override file with the current offenders, to be removed in U1.3). The guard must fail on a NEW violation.
7. Add the new rules U1 to U5 from UI-PLAN section 3 to CLAUDE.md, and a "UI track" paragraph under "Current phase" (U0 in progress).

Do not restyle any component yet. Show me the plan first. Final report under 25 lines.
```

**Check by hand:** `pnpm dev` still looks the same as before. Inter loads (DevTools Network, no request to Google Fonts). `pnpm test` shows the new contrast test.
**Commit:** `feat(ui): design tokens, base styles, brand constant`

### U0.3 Screenshot script (baseline)

```
Task U0.3: UI screenshot script (development only, like scripts/svg-parity.ts).

Create apps/web/scripts/ui-shots.ts using playwright-core with the installed Chrome (no browser downloads). It needs pnpm dev running. It should:
- sign up a throwaway user through the API, create a canvas with a few elements (rectangles, an arrow, text) through the WS or the editor so the dashboard thumbnail is not empty if easy, otherwise leave it empty;
- visit /, /signin, /signup, /draw, /dashboard, /canvas/<id> (and /settings once it exists, skip if 404);
- for each: light and dark (set the cookie "theme" before loading; before U1 the dark shot will look the same, that is fine) at 1440x900 and 390x844;
- save PNGs to apps/web/ui-shots/<theme>/<width>/<page>.png (add the folder to .gitignore);
- accept flags --pages and --themes to limit the run.
Not part of pnpm test or CI. Document the command in the script header.

Run it once now to produce the BEFORE shots. Show me the plan first. Final report under 12 lines.
```

**Check by hand:** open the folder, look at a few images.
**Commit:** `chore(ui): screenshot script`

---

## 8. U1: Theme System (2 to 3 days)

### U1.1 Theme provider, cookie, no flash, toggle

```
Task U1.1: theme preference, provider and toggle. Rules: UI-PLAN 3 (U4: cookie, never localStorage).

1. apps/web/shared/ui/lib/theme-cookie.ts (pure, tested): Theme = "light" | "dark" | "system"; parseThemeCookie(string | undefined) falls back to "system" for anything invalid; serializeThemeCookie (name "theme", path "/", SameSite=Lax, max-age 1 year, Secure in production, NOT httpOnly); resolveTheme(preference, systemPrefersDark).
2. No flash on load: a tiny static inline script in the <head> of app/layout.tsx that reads document.cookie, resolves the theme (with matchMedia for "system") and sets data-theme on <html> BEFORE paint. suppressHydrationWarning on <html>. Do not read cookies() on the server for this (it would make every page dynamic). Tell me if you see a reason that does not work. Note for later: if a Content-Security-Policy is added in Phase 6, this script needs a nonce.
3. ThemeProvider + useTheme() returning { preference, resolved, setPreference }. "system" listens to the matchMedia change event and cleans up. setPreference writes the cookie, updates data-theme and updates <meta name="theme-color">.
4. ThemeToggle component with two variants: "segmented" (Light, System, Dark as a radio group with icons) and "icon" (a button that opens a small menu or cycles; keyboard accessible, aria-label). Put the provider in the root layout so it also works on /, /draw, /signin, /signup. Do not place the toggle anywhere yet except a temporary one in the editor main menu so I can test.
5. Only background and text colors may transition on theme change (150 ms), never "transition: all", and none with reduced motion.

Tests first for the pure parts. Show me the plan first. Final report under 20 lines.
```

**Check by hand:** change theme, refresh: no white flash in dark. Set OS to dark with `system`: follows it live. DevTools Application shows cookie `theme`, localStorage has nothing new.
**Commit:** `feat(ui): theme provider and cookie`

### U1.2 Canvas theme (renderers, grid, selection, text editor)

```
Task U1.2: dark mode for the canvas. Read UI-PLAN 4.3 and LLD 8.2, 8.4, 8.7 first. Rules U2 and U3.

1. apps/web/shared/theme.ts: add getCanvasTheme(theme) per UI-PLAN 4.3. Keep CANVAS_BACKGROUND as the LIGHT constant used by export (consider renaming to EXPORT_BACKGROUND if cleaner, update all users).
2. themeColor(color, theme) as a pure function in apps/web/features/editor/lib/theme-color.ts: light = identity; dark = invert(93%) then hue-rotate(180deg) done as matrix math on RGB; transparent stays transparent; supports hex (3, 4, 6, 8 digits), rgb() and rgba() as the schema allows; unknown input returned unchanged; small cache. Tests FIRST: #1e1e1e becomes a light gray (about #e2e2e2), #ffffff a very dark gray, transparent unchanged, a pure red stays red-ish (hue within a tolerance), alpha preserved, idempotence is NOT expected, invalid input unchanged. Break the math on purpose to prove the tests fail.
3. RenderThemeContext (default "light"). Canvas provides the resolved theme from useTheme(). ExportStage, the thumbnail maker (features/thumbnail/lib) and the SVG export call provide "light" explicitly, and the SVG labelBackground option gets the light constant. No renderer reads the DOM.
4. Renderers (features/editor/lib/element-props.ts, shapes.tsx, ShapeText, ArrowLabel) draw stroke, fill and text through themeColor. Arrow label background comes from the render theme. elementNodePropsEqual includes the theme so a theme change re-renders the scene once.
5. Canvas chrome: container background and the CSS dot grid use tokens; selection outline, selection box fill, Transformer anchors and border, endpoint handles, binding highlight, eraser preview and remote cursor outlines use getCanvasTheme. The text editing textarea uses the mapped text color and the arrow-label background where it had one.
6. Style panel swatches display the mapped color (what the user will see) while the stored value stays the original; the "selected" check compares stored values.
7. Guest /draw and signed-in canvas both work. Remote presence colors are unchanged.
8. Measure: on the production build with the dense 1,000-element scene, report fps for pan and drag in light and dark, and the time to switch theme.

Do NOT change stored element data, the element schema, JSON export, SVG serializer output or PNG export. Show me the plan first. Final report under 25 lines.
```

**Check by hand:** draw every tool in light, toggle dark. Default black strokes turn light, colored shapes stay readable, arrow labels still cut the line with the dark background, text editing looks right, selection and handles are visible. Export PNG and SVG while in dark: still light. Dashboard thumbnail still light. Save JSON in light and dark: identical files. Refresh keeps everything. Two browsers with different themes see the same data.
**Commit:** `feat(ui): dark theme for the canvas`

### U1.3 Tokenize the existing chrome (mechanical)

```
Task U1.3: replace hard-coded colors in all existing UI components with the CSS variables from tokens.css. This is MECHANICAL: no layout changes, no new components, no behavior changes.

- Use docs/UI-AUDIT.md for the list of offenders. Map each literal to the closest token (surface, subtle, border, text, muted, accent, danger...). When nothing fits, tell me instead of inventing a token.
- Remove the temporary offender list from the ESLint override added in U0.2. The lint guard must now pass with no override.
- In light theme the app must look almost the same as before (compare with the BEFORE shots from U0.3). In dark theme every screen must be readable. It is fine if it is not pretty yet; U2 to U6 redesign the pieces.
- Run scripts/ui-shots.ts for both themes and tell me which screens still look broken.

Show me the plan first. Final report under 20 lines.
```

**Check by hand:** go through `/`, `/draw`, `/signin`, `/dashboard`, `/canvas/<id>`, all dialogs (export, import, share, members, delete) in dark.
**Commit:** `refactor(ui): use design tokens in existing components`

---

## 9. U2: UI Primitives (2 days)

```
Task U2: shared UI primitives in apps/web/shared/ui/. Rules: UI-PLAN 3 (U1, U5), tokens only, no hex.

Build these, each small, typed, accessible, themed by tokens:
- Button (variants: primary, secondary, ghost, danger; sizes sm, md, lg; loading state with spinner and disabled; full-width option; renders as button or Link via asChild-like prop kept simple).
- IconButton (aria-label REQUIRED by the type; optional tooltip; sizes; pressed state with aria-pressed).
- TextField (restyle the existing features/auth/components/TextField and keep its API so auth forms keep working; label, hint, error with aria-describedby, optional trailing slot for the password toggle).
- Switch (role="switch"), SegmentedControl (radiogroup semantics, arrow keys), Select (a styled native <select>, no custom listbox).
- Menu (button plus menu with role="menu", arrow keys, Home/End, Escape closes and returns focus, click outside closes, items can be links, buttons, separators, danger items; used by user menu, main menu, card options).
- Tooltip (500 ms delay, shows shortcut hints with Kbd, hidden on touch, aria-describedby, never traps focus).
- Kbd, Avatar (initials by grapheme using the existing presence-view helper; name rendered as text only), Badge, Spinner, Skeleton.
- Toast: restyle StatusMessage (role="status", success 2.5 s, error 6 s or dismiss) and add a small queue so two messages never overlap. Keep the existing API working.
- Modal: restyle the shared Modal but keep ALL behavior (focus trap, Escape, focus return, scrolling body with fixed title and footer, backdrop carries data-ui-overlay, isModalOpen). Existing dialogs (Export, Import, Share, Members, Delete) must keep working unchanged.
- Overlay-capable components (Tooltip trigger, IconButton, Menu button) accept a keepCanvasFocus prop that adds onMouseDown preventDefault and data-ui-overlay for use over the canvas.
- A dev-only gallery page /dev/ui (404 in production, guarded by IS_DEV) showing every component in all states with the ThemeToggle on top.

Pure logic (menu keyboard navigation, toast queue) goes in shared/ui/lib/ with tests first. Do not replace usages in screens yet, except Modal. Show me the plan first. Final report under 25 lines.
```

**Check by hand:** open `/dev/ui` in both themes. Keyboard through Menu (arrows, Escape, focus returns). Open every existing dialog: same behavior, new look. Tab order and focus ring on all primitives.
**Commit:** `feat(ui): shared ui primitives`

---

## 10. U3: Homepage (2 to 3 days)

### U3.1 Landing page

```
Task U3.1: homepage at / (app/page.tsx). Read LLD 7.1. The page must be static, must NOT load Konva, the editor or the session, and works with both themes. Use the ui primitives and tokens.

Sections:
1. Sticky nav: logo (APP_NAME), links "Features" and "How it works" (anchor links), on the right ThemeToggle (icon), "Sign in" (ghost), "Start drawing" (primary, goes to /draw). On phones the links collapse into a Menu.
2. Hero: a short headline and one-line subheading about drawing diagrams together and generating them from a prompt; two buttons: "Start drawing" (/draw) and "Create free account" (/signup); small line under them: "No account needed to start. Sign in to save, share and use AI."
3. Hero visual: a real diagram made with the product itself. I will supply the file: public/landing/hero.svg (exported from the app as SVG). Render it with <img> with width and height set. In dark theme apply the same look as the canvas dark mode with a CSS filter (invert(0.93) hue-rotate(180deg)) on the img. If the file is missing, use a placeholder box and tell me.
4. Features grid (6 cards with icons): Infinite canvas and all the drawing tools; AI text to diagram ("create CI/CD flow diagram" as an example prompt chip); Real-time collaboration with live cursors; Share by link with Viewer or Editor roles; Export to PNG, SVG and JSON; Keyboard shortcuts for everything.
5. How it works: three steps (Describe, Edit, Share) with short text.
6. Collaboration teaser: CSS-only animated cursors with names (respect prefers-reduced-motion: static when on).
7. Final call to action band and a footer: product name, links to /privacy, /signin, /signup, /draw. No fake testimonials, fake numbers or fake company logos.

Quality bar: responsive from 360 px to 1440 px and wider; metadata (title, description, Open Graph and Twitter tags, favicon, theme-color); next/image or sized <img>, no layout shift; only one font family; Lighthouse on the production build: performance >= 90, accessibility >= 95 (report numbers); semantic landmarks (header, main, footer), one h1; all interactive elements keyboard reachable. Copy: write short, plain, honest copy and list it in the final report so I can edit it.

Show me the plan first. Final report under 25 lines.
```

**Check by hand:** both themes, 390 and 1440 wide, keyboard only, reduced motion. "Start drawing" opens `/draw`. View source: no editor code on `/`.
**Commit:** `feat(ui): homepage`

### U3.2 Privacy page (PRD 5.7 requires the Gemini notice in the UI)

```
Task U3.2: a short static page /privacy using the same nav and footer as the homepage. Plain language, accurate to the product:
- Guest drawings stay in your browser (localStorage) and the server stores nothing about guests.
- Signed-in canvases are stored until you delete them; deleting a canvas or your account removes the data permanently, no trash.
- AI: the prompt text (and, for follow-ups later, labels of involved elements) is sent to Google Gemini; prompts are not stored by us; do not put confidential information in prompts; free-tier terms can differ from paid terms (Google may use free-tier content to improve its products).
- Cookies: one httpOnly session cookie and a theme cookie.
- No analytics wording yet (Phase 6.9 decides). No legal claims like GDPR compliance.
Add "/privacy" as a public route (not in the proxy matcher). Show me the plan first. Final report under 10 lines.
```

**Check by hand:** the page matches `docs/PRD.md` section 5.7.
**Commit:** `feat(ui): privacy page`

---

## 11. U4: Sign In and Sign Up (1 to 2 days)

```
Task U4: redesign /signin and /signup. Keep ALL behavior of the existing forms (use-auth-form.ts: validation, double-submit guard, focus on first error, safeNextPath, loop guard). Only presentation and small UX additions. Do not touch the API or proxy.ts rules.

Layout: centered card on phones; from the lg breakpoint two columns: the form on one side, a brand panel on the other (logo, one sentence, the same hero diagram art as the homepage with the dark-mode filter). ThemeToggle (icon) in a corner and a link back to the homepage via the logo.

Details:
- Use TextField, Button, Toast primitives.
- Password field has a Show/Hide button (aria-pressed, aria-label) that does not break autocomplete; keep autocomplete attributes (email, current-password, new-password, name).
- Field errors use AUTH_MESSAGES from common and never quote the submitted value. Sign-in failure keeps the generic "Invalid email or password". Top-level error area is role="alert".
- Show the length rule as a hint under the password on sign up ("8 to 128 characters"). No strength meter, no fake claims.
- Submit button shows a spinner and stays disabled while pending. Enter submits.
- Link between sign in and sign up that preserves the next parameter (only through safeNextPath).
- A quiet "Continue as guest" link to /draw.
- If the loop guard sent the user here because the session expired, show an info notice "Your session expired. Please sign in again." using a harmless query flag (for example ?reason=expired) that is ignored if it has any other value.
- Do NOT add OAuth buttons or a "Forgot password" link (not built, no dead placeholders).
- Referrer-Policy behavior on /signin and /signup stays.

Show me the plan first. Final report under 20 lines.
```

**Check by hand:** both themes, 390 and 1440. Wrong password shows the generic message. Sign up with a taken email. `next` param round trip from a protected page and from `/join/<token>`. Password manager still fills. Keyboard only.
**Commit:** `feat(ui): sign in and sign up redesign`

---

## 12. U5: App Shell, Dashboard, Settings, Logout (2 to 3 days)

### U5.1 App shell and user menu (logout)

```
Task U5.1: app shell for signed-in pages in app/(app)/layout.tsx (SessionProvider and SessionGate stay as they are).

- Top bar for dashboard and settings pages: logo (links to /dashboard), a slot for page actions, and a user Menu button showing the Avatar (initials) and name (text only, via sanitizeDisplayName). The editor page keeps its own header (U6.4).
- User menu items: Dashboard, Settings, a Theme row (SegmentedControl: Light, System, Dark), a separator, Sign out.
- Sign out: call POST /auth/signout through the typed api client, clear the in-memory session, then router.replace("/signin"). Guard against double clicks. If the request fails with a network error, show an error toast and stay (do not pretend you are signed out). A 401 or expired session just goes to /signin through the existing loop guard rules.
- Reuse the same menu in the editor header later (U6.4): export it as a component UserMenu that takes no props except an optional "beforeSignOut" check.
- Unsaved changes: when used inside the editor, if the sync status is "saving" or "offline" with unconfirmed changes, Sign out first asks for confirmation ("You have changes that are not saved yet. Sign out anyway?"). Wire only the hook now (beforeSignOut), U6.4 uses it.
- Add the /settings route to the protected routes in features/auth/lib/route-rules.ts and PROXY_MATCHER with tests.

Show me the plan first. Final report under 20 lines.
```

**Check by hand:** sign out from the dashboard: back at `/signin`, back button does not show protected content, `token` cookie gone. Theme row changes theme. Keyboard-only through the menu. Phone width.
**Commit:** `feat(ui): app shell, user menu and sign out`

### U5.2 Dashboard

```
Task U5.2: redesign /dashboard. Keep the existing hooks and behavior (use-canvases.ts: list, refetch, optimistic rename, delete; createRenameSession; DeleteCanvasDialog). API unchanged: GET /canvases returns id, title, thumbnail, role, updatedAt only.

- Header: "Your canvases" title and a primary "New canvas" button (existing create-then-open behavior).
- Controls: search box (filters titles on the client, the list is max 200), tabs All, Owned by me, Shared with me (filter by role), a sort Select (Last edited, Name A to Z), and a Grid/List SegmentedControl. Remember the grid/list choice in a plain cookie "dashboard-view" (not localStorage) using the same small cookie helper pattern as the theme cookie.
- Card (grid): thumbnail area at the existing 320 x 200 ratio on a light background with a subtle border (thumbnails are always light PNGs, accepted in dark theme), dotted placeholder when none, title (one line, ellipsis), "Edited 3 hours ago" (existing formatEdited), a role Badge for Editor and Viewer, an options Menu (Rename and Delete for owners only; for non-owners "Leave canvas" using the existing self-removal endpoint with a confirm dialog). The whole card is a link; the menu button must not trigger navigation.
- List mode: a compact row with a small thumbnail, title, role, edited time, options.
- Inline rename keeps its current rules (Enter saves, Escape cancels, 1 to 100 characters).
- States: skeleton cards while loading; empty state with a simple SVG illustration and "Create your first canvas"; empty search result state with a clear-search button; error state with Retry; "No shared canvases yet. Open a share link to join one." on the Shared tab.
- Delete dialog uses the danger Button and names the canvas. Hard delete wording: "This permanently deletes the canvas for everyone. This cannot be undone."

Show me the plan first. Final report under 25 lines.
```

**Check by hand:** with 0, 1 and 30+ canvases; rename, delete, leave; search and tabs; both themes; 390 wide; keyboard only (card link, menu, dialog focus return).
**Commit:** `feat(ui): dashboard redesign`

### U5.3 Settings page

```
Task U5.3: /settings page inside the app shell.
Sections (cards): Profile (name and email shown read-only), Appearance (the Theme SegmentedControl, the same cookie logic), Session (a Sign out button).
Leave NO "Delete account" UI. Phase 6.1 adds a Danger zone card with password confirmation; leave a short code comment at the place where it will go.
Show me the plan first. Final report under 10 lines.
```

**Check by hand:** reachable from the user menu, protected when signed out, both themes.
**Commit:** `feat(ui): settings page`

---

## 13. U6: Editor Chrome (4 to 6 days)

### Layout spec (desktop)

```
┌──────────────────────────────────────────────────────────────────────────┐
│ [☰ Menu]          [ V H R D O A L P T E | lock ]      [back · title · ●saved · avatars · Share] │
│ [Style panel]                                                            │
│  (left, floating,                       CANVAS                           │
│   collapsible)                                                           │
│                                                                          │
│ [− 100% +] [↶ ↷]            [ AI prompt bar, Phase 5.5 ]            [ ? ] │
└──────────────────────────────────────────────────────────────────────────┘
```

- Everything floating is `data-ui-overlay`, outside the canvas container.
- Tablet and phone (under 768 px): toolbar moves to the bottom and scrolls sideways; the style panel becomes a bottom sheet opened by one button; header shrinks (title truncates, presence collapses to "+N"); zoom and undo/redo sit above the toolbar. Hit targets 44 px.
- Viewers only get Select and Hand, no style panel, no undo/redo (existing rules in `features/editor/lib/read-only-ui.ts` stay the single source).
- Guests (`/draw`) get the same chrome with "Sign in" in place of Share and presence, and a "Saved in this browser" status.

### U6.1 Layout shell, toolbar, tooltips, zoom, undo and redo

```
Task U6.1: editor layout shell and toolbar. Read LLD 7.2, 7.3, 8.3 and 8.5 (shortcuts and tool lock) and the "Layout spec" in docs/UI-PLAN.md section 13.

- Restyle Toolbar and ToolIcon: a floating rounded pill at top center, icon buttons 36 px, active tool with --accent-subtle background and accent icon, tool lock as a separate toggle button with aria-pressed. Keep TOOLBAR_TOOLS order, TOOLS names and the double-click-to-lock behavior.
- Tooltips on every tool show the name and the shortcut taken from SHORTCUTS (never typed again). Tiny letter hint on each button optional.
- ZoomControls restyled as a bottom-left pill (minus, percentage reset, plus). Add Undo and Redo IconButtons next to it for editors only, disabled when nothing to undo or redo (read the store; do not change history logic). They call the same actions the shortcuts call. Hidden for viewers.
- Everything is data-ui-overlay with keepCanvasFocus behavior. After clicking a button, Space must still pan.
- Do not change pointer, tool or store logic. No new shortcuts in this task.

Show me the plan first. Final report under 20 lines.
```

**Check by hand:** every tool still draws; Q and double-click lock; Space pans after clicking toolbar buttons; tooltips show correct keys; viewer sees only Select and Hand; both themes.
**Commit:** `feat(ui): editor toolbar, zoom and undo controls`

### U6.2 Style panel

```
Task U6.2: restyle the StylePanel. Read LLD 3.1 (style table) and 7.2 (style panel rules). Behavior must stay identical: fields show only where they apply, "Mixed" when the selection differs, changes apply to the whole selection in one commit and set currentStyle, opacity slider commits at most every 50 ms and once at the end.

- A floating card on the left, with titled sections: Stroke (color), Background (color), Stroke width, Stroke style, Opacity, Text (font, size, align), Layers (front, back, forward, backward buttons that already exist as actions), Actions (duplicate, delete, group, ungroup if they exist as actions).
- Color swatches: a compact row of palette swatches (palette stays in style-options.ts) plus a "more" popover with a custom hex input validated by the same rules as applyStyle (hex only). Swatches show the mapped color for the current theme (themeColor) but store and compare the original. Transparent background has its own checkered swatch.
- Stroke width and stroke style as icon SegmentedControls; opacity as a slider with the value; font family as a SegmentedControl or Select; font size options from style-options.ts; text align as three icon buttons.
- Collapsible: a header button collapses the panel to a small handle; the collapsed state is in memory only.
- aria labels on every icon-only control; radiogroup semantics for single choice.
- Do not add new style fields in this task (corners and arrowheads are U6.3).

Show me the plan first. Final report under 20 lines.
```

**Check by hand:** select mixed shapes (shows "Mixed"), change color (undo is one step), opacity slider drag (one undo step), text options only for text and shapes with text, custom hex rejects bad input, dark theme swatches look right, keyboard through every control.
**Commit:** `feat(ui): style panel redesign`

### U6.3 Shape corners and arrowheads (the one planned data-rule change)

This task is the only one that touches shared logic. It extends `applyStyle` from 8 style fields to 11. Fields `roundness`, `startArrowhead` and `endArrowhead` already exist in the element schema, the renderers, the SVG serializer and binding geometry, so there is no schema change.

```
Task U6.3: corner and arrowhead controls (PRD ED-17). Read LLD 3.1 (Style changes), 8.4 (arrows and cornerRadius), 8.6 (rounded outline geometry) and 9 (SVG rectangle rx, arrowheads). Tests first.

Scope:
- Corners: rectangles only (the schema only allows roundness there). A "Corners" control with three choices: Sharp (roundness null), Rounded (a fixed radius, propose 12), Pill (a very large radius, which Konva and the SVG serializer already clamp to half the shorter side, so it scales perfectly with resizes; propose 9999 and confirm it stays within ELEMENT_LIMITS and renders identically in canvas, PNG and SVG). Tell me if you recommend other values.
- Arrowheads: arrows only. Two controls, Start and End, each with None, Arrow (open) and Triangle (filled), with small icons that show the shape. Lines never get heads (unchanged).
- Extend applyStyle in packages/common/src/style.ts: the patch may now also contain roundness (applies to rectangle only), startArrowhead and endArrowhead (apply to arrow only), validated (roundness null or finite >= 0 within limits; heads from the enum or null). Unknown keys and invalid values are still ignored. Update styleFieldApplies, the LLD 3.1 table and the text "only the 8 style fields" (now 11), the CLAUDE.md style rule, and the unit tests (every type, invalid values, tombstones skipped, no version bump).
- currentStyle gets the three fields so new rectangles use the chosen corners and new arrows the chosen heads. The arrow tool still sets endArrowhead "arrow" explicitly when currentStyle has no choice. Panel choices live in style-options.ts.
- Panel shows Corners only when the selection contains a rectangle, Arrowheads only when it contains an arrow; "Mixed" when the selection differs. One commit and one undo step per change.
- Rounded corners and arrow anchors: a bound arrow anchored on a rounded corner may drift a few px after a resize with the fixed radius (known limit in LLD 8.6). Pill is NOT exempt: a stadium does not scale like a box, so a pill drifts too under non-uniform resizes (only uniform resizes keep it on the outline; measured numbers in LLD 8.6). Do not fix the limit now; just verify binding still follows moves for all three choices.
- Verify with apps/web/scripts/svg-parity.ts: extend the fixture with the three corner choices and all head combinations and report the pixel difference (must stay at the same low level as before).
- Collaboration: nothing special, these are normal commits.

Show me the plan first. Final report under 25 lines.
```

**Check by hand:** draw a rectangle, switch Sharp, Rounded, Pill; resize a pill (stays a pill); arrow with start and end heads in every combination; bind an arrow to a rounded rectangle and move the shape; export PNG and SVG and compare; undo each change in one step; two browsers see the same corners.
**Commit:** `feat(editor): corner and arrowhead controls`

### U6.4 Header, menus, share dialog, presence

```
Task U6.4: restyle the editor header and menus. Read LLD 7.2 (header and status label) and 7.3 (viewer UI).

- Header cluster at top right as a floating pill: back to dashboard (icon), title (truncates, owner can rename if that already exists, otherwise unchanged), status label with a colored dot (saved green, saving amber, offline gray; text and role="status" exactly as today including the 500 ms delay for "Saving…"), PresenceList avatars (max 5 then +N, current user first, all text-only names), View only Badge for viewers, Share button for the owner.
- MainMenu (top left, Menu primitive): Open, Save to file, Export image, Copy as PNG, separator, Theme row, Keyboard shortcuts (opens U6.5 dialog; add a disabled-free placeholder item only after U6.5 exists, so skip it now), separator, Back to dashboard, and for signed-in users the UserMenu items (Settings, Sign out with the beforeSignOut unsaved-changes check from U5.1). For guests on /draw: Sign in and Sign up items instead, and the status shows "Saved in this browser".
- Restyle ShareDialog and MembersDialog (and MembersList, role selects, Remove confirmation, Copy button and its live region) with the primitives. Keep every rule in LLD 7.1 and 5.3 (one switch per role, expiry choice, Reset link, edit-link warning, "People who already joined keep access until you remove them.", confirm names the person, optimistic with rollback).
- CanvasProblem panels (not found, removed, deleted, retry) restyled with the Button primitive; texts unchanged.
- Do not change any WS, sync or permission logic.

Show me the plan first. Final report under 20 lines.
```

**Check by hand:** owner, editor, viewer and guest views (need two accounts). Share dialog end to end. Removed user panel. Status label for saved, saving and offline (kill the WS server). Sign out from the editor while offline asks for confirmation. Both themes.
**Commit:** `feat(ui): editor header, menus and share dialogs`

### U6.5 Shortcuts help dialog (PRD ED-20; moved here from Phase 6.8)

```
Task U6.5: keyboard shortcuts help dialog. Read apps/web/features/editor/lib/shortcuts.ts and LLD 8.5 (shortcuts).

- Build the dialog (Modal primitive) from the SHORTCUTS map, grouped: Tools, Edit (undo, redo, copy, paste, duplicate, delete, group...), View (zoom, pan, Space), File (save, open). Show Cmd and Option symbols on Mac and Ctrl and Alt elsewhere. Use Kbd.
- Viewers see only the shortcuts that shortcutAllowed lets them use.
- Open with the "?" key (add it to SHORTCUTS properly, matched by event.key, never while typing or while a modal is open), from the MainMenu item "Keyboard shortcuts", and from a small "?" IconButton at the bottom right.
- Tests: a unit test that fails when a SHORTCUTS entry is not assigned to a group (so nobody can add a shortcut and forget the help), and a test for the platform symbol mapping.
- Also list the pointer gestures that are not in SHORTCUTS (as plain rows): Space or middle mouse to pan, Ctrl or Cmd plus wheel to zoom, Shift while drawing for square or 15 degrees, Alt-drag to duplicate, Ctrl or Cmd to disable arrow binding, double-click to edit text or lock a tool.

Show me the plan first. Final report under 15 lines.
```

**Check by hand:** `?` opens it, Escape closes and focus returns, nothing fires while typing in a text box, viewer sees a short list.
**Commit:** `feat(ui): keyboard shortcuts dialog`

### U6.6 Responsive layout for tablet and phone

```
Task U6.6: responsive editor layout (see the layout spec in docs/UI-PLAN.md section 13). No gesture work: do NOT add touch pinch zoom or stylus pressure in this task.

- Under 768 px: toolbar moves to the bottom as a horizontally scrollable pill; the style panel becomes a bottom sheet opened by one button (and closes on selection loss or Escape); the header shrinks (title truncates, presence shows +N, Share becomes an icon); zoom and undo/redo sit just above the toolbar; hit targets 44 px.
- Use CSS and a small useMediaQuery hook with no layout effects that cause a flash; do not unmount the canvas on resize.
- Verify that wheel, pointer capture and the text overlay still work with the new layout. Safe-area insets respected (env(safe-area-inset-*)).
- Test at 390x844, 768x1024 and 1440x900 using ui-shots.ts.

Show me the plan first. Final report under 15 lines.
```

**Check by hand:** Chrome device toolbar for a phone and a tablet; draw with the mouse emulating touch, open and close the bottom sheet, rotate the device view.
**Commit:** `feat(ui): responsive editor layout`

### U6.7 Right-click context menu (P1, optional)

```
Task U6.7 (optional P1): canvas context menu using the Menu primitive. Right-click is currently ignored by the select tool; keep that for everything except opening the menu.
Items for a selection: Copy, Cut, Paste, Duplicate, Delete, Group, Ungroup, Bring to front, Bring forward, Send backward, Send to back. On empty canvas: Paste, Select all (only if that action exists), Export image. Every item calls the SAME store action the shortcut or button already calls, is disabled when it does not apply, and shows its shortcut from SHORTCUTS. Viewers get Copy and Export only. Esc and outside click close it. The menu is data-ui-overlay, never starts a draft or box select, and does nothing while a gesture or modal is active.
Show me the plan first. Final report under 15 lines.
```

**Check by hand:** right-click on shapes, groups, empty space; viewer; during a drag (menu must not open).
**Commit:** `feat(ui): canvas context menu`

---

## 14. U7: Images (2 to 3 days)

This revives the image part of skipped task 1.14 (PRD ED-3, P1). You want: copy an image, import an image, paste an image. Images are already inserted, rendered and exported since task 1.14b (LLD 8.10); in dark mode their pixels are never recolored, only the placeholder box follows the theme (U1.2).

```
Task U7: image support on the canvas (PRD ED-3). Read LLD 3.1 (image src limit 500,000 characters), 8.4 (image row), 8.8 (culled nodes are recreated: decoded images must live in a module cache keyed by src), 9 (export), 6.7 (WS message and chunk sizes), 5.2/9 (untrusted input). Tests first for pure logic.

Ways to add an image: paste from the clipboard (image files or screenshots, in the native paste event, alongside the existing excalclone-clipboard JSON handling), drag and drop a file onto the canvas, "Insert image" in the main menu and a toolbar button (a hidden file input, accept png, jpeg, webp, gif), and copy/cut/paste of image ELEMENTS between canvases (already covered by the clipboard JSON; verify it works with src).
Behavior:
- Accept only png, jpeg, webp, gif (check the file signature bytes, not just the type; NEVER accept SVG files as images). Reject others with a toast.
- The element src must fit 500,000 characters. Before creating the element, downscale and re-encode on the client with a canvas (max side about 1600 px; try WebP or JPEG at decreasing quality, keep PNG/WebP alpha where present) until it fits; if it still does not fit, refuse with a clear message and do not create anything.
- Insert at the viewport center (paste, button) or at the drop point, sized to fit about 60% of the visible area at most, aspect ratio kept, selected after insert, ONE commit with ONE undo step, through the normal commit path. Viewers cannot insert.
- Renderer: Konva Image from src, decoded once and cached outside components (keyed by src), placeholder while decoding, broken-image placeholder on failure. Resize with the Transformer keeps the aspect ratio (corner anchors only, like single text).
- Schema: tighten image src validation in packages/common (must match data:image/(png|jpeg|webp|gif);base64 with valid base64 characters only). Update element.ts, LLD 3.1 and tests together; imported JSON and WS messages use the same schema, so bad src is dropped.
- PNG export: wait for all images to decode before toBlob. SVG export: embed as <image href="data:..."> using the sanitized data URI only; remove the TODO(images) skip. Thumbnails also wait for decoding or skip images safely. Fix the "images not supported yet" notes in LLD and CLAUDE.md.
- Copy as PNG of a selection that includes images works.
- Guests: LocalAdapter stores in localStorage which has a small quota; when a write fails the status already becomes offline. Show a clear message ("Browser storage is full. Sign in to save bigger canvases or remove an image."). Do not store images anywhere else.
- Collaboration: an image element is one element up to ~500 KB; check chunkElements handles it alone under the 512 KB WS payload and report the measured size of the largest allowed message. The 5,000-live-element and about 20 MB per canvas caps still apply and give CANVAS_FULL as today.
- Parity check: add an image to scripts/svg-parity.ts and report the pixel difference.

Show me the plan first. Final report under 25 lines.
```

**Check by hand:** paste a screenshot, drag a photo, insert a PNG with transparency, a 10 MB photo (gets shrunk), a fake file renamed to .png (rejected), an SVG file (rejected). Resize keeps ratio, undo is one step, refresh keeps it, a second browser sees it, export PNG and SVG show it, copy and paste an image between two canvases, dark theme shows photos unchanged (note: the dark filter must NOT recolor images; if it does, `themeColor` must not apply to image pixels).
**Commit:** `feat(editor): image support`

---

## 15. U8: States, Feedback and Motion (1 to 2 days)

```
Task U8: states, feedback and motion polish. This also covers most of Phase 6.3 (error, empty and loading states).

1. Unify notices: restyle ConflictNotice, ReadOnlyHint, the polite "You can now only view this canvas" style messages, and StatusMessage into the Toast system. Keep every rule from the LLD (polite live regions, ReadOnlyHint at most every 3 s, one conflict notice per gesture, texts unchanged). Only one toast area, bottom center, above the future AI bar position.
2. app/not-found.tsx, app/error.tsx and app/global-error.tsx with the brand and a way back; never show raw error messages or stacks.
3. Loading: a canvas-page loading state (while GET /canvases/:id and until the first room_state) with a spinner and "Loading canvas…"; dashboard skeletons exist from U5.2; route transitions do not flash white in dark theme.
4. Offline: keep the status label from the header; make "Offline - changes will sync when you reconnect" visually distinct. No new network logic.
5. Motion: menus and dialogs fade and scale 8 to 12 px over 120 to 180 ms; button press 120 ms; no animation on canvas objects; everything respects prefers-reduced-motion; no layout shift.
6. Favicon set (light and dark variants via media query), apple-touch-icon, theme-color per theme.

Show me the plan first. Final report under 20 lines.
```

**Check by hand:** visit a wrong URL; break an API call (stop the HTTP server) on dashboard and canvas pages; throttle the network; toggle OS reduced motion; check favicon in light and dark browser themes.
**Commit:** `feat(ui): feedback states, errors, motion and icons`

---

## 16. U9: Accessibility, QA and Docs (1 to 2 days)

```
Task U9: accessibility and QA pass for the whole UI track.

1. Add eslint-plugin-jsx-a11y (recommended rules) if it is not there; fix what it finds in apps/web (no rule disabling without a comment).
2. Keyboard pass on every screen (/, /privacy, /signin, /signup, /dashboard, /settings, editor, every dialog): logical order, no traps except modals (which trap and return focus), visible focus. List what you fixed.
3. Contrast: the unit test from U0.2 passes for both themes; also check text over the dark canvas for remote cursor name labels (readableTextColor) and selection UI visibility; list any failure.
4. Screen reader basics: landmarks on public pages, labels on all icon buttons, live regions unchanged, dialogs have aria-labelledby, menus have correct roles, images have alt text or empty alt where decorative.
5. Zoom to 200% and a 320 px wide window: no clipped text or sideways scroll on public, auth and dashboard pages.
6. Run Lighthouse on the production build for /, /signin, /dashboard (report performance and accessibility).
7. Run scripts/ui-shots.ts for both themes and both sizes, and give me the folder path for final review.
8. Re-measure editor fps on the dense 1,000-element scene in production, both themes (target stays about 60 fps).
9. Docs sync: update LLD (7.x theme and chrome, 8.2 per-theme canvas values, 9 export is always light, 3.1 style fields now 11, image notes), CLAUDE.md (folder layout for shared/ui and shared/ui/lib, UI rules U1 to U5, "Current phase"), PRD status for ED-3, ED-17, ED-20, ED-22 (mark done), and add a UI section to PLAN.md or link UI-PLAN.md from it. Remove obsolete TODO(images) notes.

Show me the plan first. Final report under 30 lines.
```

**Check by hand:** unplug the mouse for ten minutes and use the whole app. Do the Visual QA checklist from section 6 one last time.
**Commit:** `chore(ui): accessibility pass and docs sync`

---

## 17. Skipped Editor Extras (revive later, each needs a small design choice)

These were skipped in task 1.14. They are not part of this track. Tell me when you want one and I will write its prompt.

| Extra                           | PRD            | Question to decide first                                                                                                                                 |
| ------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lock and unlock elements        | ED-10          | Locked elements can never be selected (LLD 8.5 item 7). How does the user unlock one? Suggested: a lock indicator on hover plus "Unlock all" in the menu |
| Align and distribute            | ED-11          | Where do the buttons live (style panel Actions section, shown for 2 or more selected)?                                                                   |
| Snapping and grid               | ED-12          | Snap to elements, grid, or both? A View menu toggle for the grid? (Grid dots exist as CSS only today)                                                    |
| Follow mode and comments        | COL-8, COL-9   | After v1                                                                                                                                                 |
| OAuth and password reset        | AUTH-5, AUTH-6 | Needs an email service and provider setup; adds buttons and a forgot link to U4 screens                                                                  |
| Embed scene data in PNG and SVG | EXP-7          | P2                                                                                                                                                       |

---

## 18. Definition of Done for the UI Track

- Every screen works and looks right in light and dark, on desktop and phone widths.
- The theme preference is the cookie `theme`; no flash on load; system mode follows the OS.
- No hex or rgb literals in components (lint guard passes with no override).
- Exports, SVG, thumbnails and JSON are identical in light and dark.
- Contrast unit test passes for both themes; Lighthouse accessibility is at least 95 on public pages.
- Editor stays at about 60 fps on the dense 1,000-element scene in both themes.
- Docs and `CLAUDE.md` match the code.
- `pnpm typecheck && pnpm lint && pnpm test` pass; the Phase 4 convergence run is not affected (UI work must not touch sync code; if `pnpm test:convergence --seeds 10` fails after any task, stop and tell me).

## 19. Risks and Mitigations

| Risk                                                     | Mitigation                                                                                                   |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Dark mode color mapping looks wrong for some colors      | `themeColor` is pure and unit tested; fallback is identity; compare against the old palette swatches in U1.2 |
| Renderers read the wrong theme in export                 | Theme only via `RenderThemeContext`; export always provides `light`; manual check in U1.2                    |
| Theme change slows the 1,000-element scene               | Memo compare includes the theme (one re-render), fps measured in U1.2 and U9                                 |
| Flash of the wrong theme on load                         | Blocking inline script in `<head>` reading the cookie (U1.1)                                                 |
| AI agent hard-codes colors or invents components         | Lint guard (U0.2), primitives (U2), rules in `CLAUDE.md`                                                     |
| UI work breaks canvas focus or shortcuts                 | `data-ui-overlay` and `keepCanvasFocus` on every overlay control; visual QA checklist                        |
| `applyStyle` change (U6.3) breaks sync or SVG parity     | Tests first, parity script extended, one task only                                                           |
| Image support bloats canvases or opens an injection hole | Signature checks, no SVG files, client re-encode to under 500 KB, schema regex, caps unchanged               |
| Landing page becomes heavy                               | `/` stays static with no editor code; Lighthouse targets in U3.1                                             |
| Scope creep                                              | Extras stay in section 17; new ideas go to a post-v1 list                                                    |

## 20. First Three Sessions

- **Session 1:** U0.1, U0.2, U0.3. Then confirm D1 to D10.
- **Session 2 (fresh):** U1.1, U1.2, U1.3.
- **Session 3 (fresh):** U2. Then go back to Phase 5.3 to 5.7, and build the AI prompt panel with the new primitives.
