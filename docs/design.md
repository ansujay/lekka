# Lekka design spec

What developers build the UI from. Tokens live in
[`src/ui/tokens.css`](../src/ui/tokens.css) and the one shared material in
[`src/ui/glass.css`](../src/ui/glass.css). Use the tokens; do not hard-code a
colour, radius, duration or font size in a component. If a value is missing,
add a token and note it here.

Lekka has its own look. Nothing here comes from the old app's branding,
colours or artwork.

## 1. Principles

1. **The entry screen comes first.** Amount and one tag tap. Anything that
   slows, moves or covers the keypad and the tags is wrong, however nice it
   looks.
2. **Quiet chrome, loud numbers.** Neutral surfaces, one accent, and the money
   set large in rounded tabular figures. Colour is for meaning (expense,
   income, under, over), not decoration.
3. **Native-adjacent, not imitation.** Floating glass tab bar, large titles,
   inset grouped lists, capsule buttons, sheets with detents. These are the
   current iOS and macOS patterns. We do not copy system artwork.
4. **Never colour alone.** Every semantic colour comes with a sign (+ / −), a
   word (under / over, Expense / Income) or an icon shape (arrow direction).
5. **Physical, brief motion.** Things move from where they came from, settle
   with a slight spring, and finish in under 400 ms. Under reduced motion they
   fade.
6. **Apple's wording rules.** Title-style capitalisation for button labels,
   sheet and screen titles, menu items, tabs, segmented items, list row
   labels, section headings and field labels ("Back Up Now", "Restore from
   Backup"); sentence-style for messages, descriptions, footers,
   placeholders, alert text and announcements ("Add a note"). The field is
   "Note" and the term is "Repeating" everywhere (docs/decisions.md 17).

## 2. Colour

One accent: **indigo**, which expenses share: spending is ordinary, not an
alarm. Semantics: **green** for income and under budget, **vermilion**
(`--danger`) only for over budget, destructive actions, warnings and errors,
so red always means "watch out". Values are in `tokens.css`.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--bg` | `#F2F2F6` | `#0A0A0C` | Page background (grouped) |
| `--surface` | `#FFFFFF` | `#1C1C1F` | Cards, list groups, keys, chips, sheets |
| `--surface-2` | `#E9E9EE` | `#2A2A2E` | Fills inside a surface, pressed keys, emoji wells |
| `--sheet` | `#F2F2F6` | `#1C1C1F` | Sheet and dialog body (grouped) |
| `--sheet-group` | `#FFFFFF` | `#2A2A2E` | Groups, fields and boxes inside a sheet (`.sheet` maps `--surface` to it) |
| `--sheet-fill` | `#E9E9EE` | `#38383D` | `--surface-2` inside a sheet |
| `--label-1` | `#0E0E12` | `#F4F4F6` | Primary text, amounts |
| `--label-2` | `#55555F` | `#A6A6B0` | Secondary text, memos, captions |
| `--label-3` | `#65656F` | `#94949E` | Tertiary: placeholders, hints, dashed chip outline |
| `--label-4` | 30% grey | 25% grey | Disabled glyphs only, never text a user must read |
| `--separator` | `rgb(60 60 70 / .2)` | `rgb(255 255 255 / .14)` | Hairlines (0.5px on 2x+ screens, else 1px) |
| `--fill` | `rgb(118 118 128 / .12)` | `rgb(118 118 128 / .24)` | Segmented track, round icon buttons |
| `--accent` | `#4646D2` | `#A0A0FF` | Links, selected state, primary button, focus ring |
| `--accent-tint` | `#E5E5F9` | `#393950` | Secondary button, selected chip fill |
| `--on-accent` | `#FFFFFF` | `#0E0E12` | Text on an accent fill (dark text in dark mode) |
| `--expense` | `#4646D2` | `#A0A0FF` | Expense amounts, expense tile numeral (= accent) |
| `--expense-tint` | `#E5E5F9` | `#393950` | Expense tile background (= accent tint) |
| `--danger` | `#C2352A` | `#FF7D6E` | Over budget, destructive buttons, warnings, errors |
| `--danger-tint` | `#F9EBEA` | `#402C2C` | Destructive button and strong-warning background |
| `--income` | `#167645` | `#3FD68C` | Income amounts, income tile numeral |
| `--income-tint` | `#E8F1EC` | `#223A30` | Income tile background |
| `--under` / `--over` | = income / = danger | same | Budget figures and Budget chart bars |

Non-colour cue for each semantic:

| Meaning | Cue besides colour |
| --- | --- |
| Expense | Amount prefixed `−` in lists; tile labelled "Expense" with a minus glyph |
| Income | Amount prefixed `+`; tile labelled "Income" with a plus glyph |
| Under budget | The word "under"; Budget chart bar above the zero line |
| Over budget | The word "over"; Budget chart bar below the zero line |
| Above / below average | Arrow icon pointing up / down; flat dash when neutral |
| Projection | Lighter bar tip **plus** a 1px dashed top edge on the tip |
| Repeating | Repeat glyph (a loop with two arrowheads) after the tag name, with visually hidden text "repeating" |

Appearance: `:root` holds light values. Dark values apply under
`prefers-color-scheme: dark` unless `<html data-theme="light">`, and always
under `<html data-theme="dark">`. Settings → Appearance writes `data-theme`
(removed for System). Also set `<meta name="theme-color">` per scheme to
`--bg`, and `apple-mobile-web-app-status-bar-style` to `default`: the
installed app's status bar takes the page background and its text follows
the system scheme. Screens still pad the top with `--safe-t`.

### 2.1 Contrast (WCAG 2.x, computed)

Target: AA, 4.5:1 for all text including small labels, 3:1 for non-text
indicators. Computed ratios:

| Text on | Light `--bg` | Light `--surface` | Light `--surface-2` | Dark `--bg` | Dark `--surface` | Dark `--surface-2` |
| --- | --- | --- | --- | --- | --- | --- |
| `--label-1` | 17.3 | 19.3 | 15.9 | 18.0 | 15.5 | 13.0 |
| `--label-2` | 6.6 | 7.4 | 6.1 | 8.2 | 7.1 | 5.9 |
| `--label-3` | 5.2 | 5.8 | 4.8 | 6.6 | 5.7 | 4.8 |
| `--accent` | 6.1 | 6.9 | 5.7 | 8.5 | 7.3 | 6.1 |
| `--expense` (= `--accent`) | 6.1 | 6.9 | 5.7 | 8.5 | 7.3 | 6.1 |
| `--danger` | 4.9 | 5.5 | 4.5 | 7.9 | 6.8 | 5.7 |
| `--income` | 5.1 | 5.7 | 4.7 | 10.6 | 9.1 | 7.6 |

| Other pairs | Light | Dark |
| --- | --- | --- |
| `--on-accent` on `--accent` | 6.9 | 8.2 |
| `--accent` on `--accent-tint` | 5.5 | 4.8 |
| `--expense` on `--expense-tint` (tile) | 5.5 | 4.8 |
| `--income` on `--income-tint` (tile) | 4.9 | 6.5 |
| `--label-2` on expense / income tint | 6.4 / 6.4 | 5.4 / 5.1 |
| Focus ring (`--accent`) vs `--bg` | 6.1 | 8.5 |
| `--label-2` on glass over `--bg` | 7.0 | 7.0 |

Notes:

- Light `--danger` on `--surface-2` is 4.5, the minimum: do not put danger
  text on `--surface-2` at small sizes.
- Light keys and chips (`--surface` on `--bg`) are only 1.1:1 as shapes; they
  carry a hairline or `--shadow-key`, and their labels pass. This matches the
  system keyboard.
- Glass is tuned for the usual case (the page background under it). With a
  dark object directly beneath light glass, `--label-2` drops to about 4.2.
  Inactive tab labels are therefore 500 weight, and `prefers-contrast: more`
  makes glass opaque.
- `prefers-contrast: more` also swaps separators to `--separator-strong` and
  `--label-3` to `--label-2`.

### 2.2 Colour themes

`<html data-palette>` picks a theme (decisions #29): Graphite (the
default), Nudget, Ink, Filter Coffee, and four that Settings does not offer
(decisions #34, #36): Lekka (the values above), Mysore Silk, Monsoon, KGF. Each has light and
dark colours, chosen as above. A theme changes colours only, never layout,
shape or type.

- `scripts/make-themes.mjs` holds the colours and writes `src/ui/themes.css`.
  `themes.test.ts` checks that the file is current and every pair in 2.1.
- Components use the tokens, so they need nothing per theme. The amount tile
  has its own (`--tile-e`, `--tile-i` and their `-ink`; `--tile-sub`,
  `--tile-faint`), because Nudget and light KGF have solid tiles; the chips
  have `--chip-bg` and `--chip-edge`, because Nudget outlines them.
- `--action` colours words that act (row actions, plain and secondary buttons).
  It is the accent, except in light Graphite, where it is graphite.
- Two exceptions to 4.5:1. Light Graphite's red is 4.2:1 on a card (tab bar and
  icons). The other is Nudget's white on its dark-mode tiles
  (2.0:1 and 2.5:1), kept as the original app at the owner's request.
- Settings → Appearance shows the themes in a row under System / Light /
  Dark. A preview is the theme's page with its expense and income tiles.
- After a change `theme.ts` adds a page-coloured strip at the top edge for two
  frames. iOS 26 ignores `theme-color` in an installed app, and rereads the
  status bar's colour only when a fixed element there comes or goes.
- The launch image and app icon have the default theme's colours whatever theme
  is chosen: iOS fixes them at install. `index.html` names the default too, for
  the first paint.

## 3. Type

System stack (`--font-sans`: `-apple-system`, `system-ui`, …). Amounts and
keypad digits use `--font-rounded` (`ui-rounded`, which is SF Pro Rounded on
Apple devices, falling back to the system font). All amounts use
`font-variant-numeric: tabular-nums`.

**Dynamic Type.** On iOS only, `html` takes `font: -apple-system-body`, so
`1rem` is the user's body size (17px at the default setting). Elsewhere `1rem`
is the browser size (16px). macOS is excluded because its body size is 13px
(the `@supports … (-webkit-touch-callout: none)` test in `tokens.css`). All
text sizes are in rem. Fixed-height controls on the entry screen cap their
text with `min()` so larger text never moves the keypad (section 8.5).

| Token | rem | at 17px | Weight | Use |
| --- | --- | --- | --- | --- |
| `--fs-large-title` | 2 | 34 | 700 | Large screen titles |
| `--fs-title-1` | 1.65 | 28 | 700 | Wide-screen titles, Insights headlines on wide |
| `--fs-title-2` | 1.3 | 22 | 600 | Card headline figures |
| `--fs-title-3` | 1.18 | 20 | 600 | History card titles, sidebar app name |
| `--fs-body` | 1 | 17 | 400 (600 for headline) | Rows, buttons, collapsed title |
| `--fs-callout` | 0.94 | 16 | 400 | Insight sentences on wide |
| `--fs-subhead` | 0.88 | 15 | 400 / 500 | Memos, chip labels, Transactions header |
| `--fs-footnote` | 0.76 | 13 | 400 / 600 | Date dividers, captions, tile label, segments |
| `--fs-caption` | 0.7 | 12 | 500 | Chart labels, tab labels (capped at 12px) |
| `--fs-input` | max(16px, 1rem) | | | Every `<input>`: never below 16px (iOS zoom) |

Line height: `--lh-body` 1.35, `--lh-tight` 1.2 for titles and figures.

## 4. Spacing, radii, elevation

Spacing is a 4px scale in px (layout must not grow with text size):
`--sp-1` 4, `--sp-2` 8, `--sp-3` 12, `--sp-4` 16, `--sp-5` 20, `--sp-6` 24,
`--sp-8` 32, `--sp-10` 40. Page gutter `--gutter` 16px plus the safe-area
inset on that side. Between cards 12px; inside cards 16px.

Radii: `--r-xs` 6 (chart bubbles, skeletons), `--r-sm` 10 (sidebar items,
memo), `--r-md` 14 (keys, popovers, split boxes), `--r-lg` 20 (cards, grouped
lists, dialog), `--r-xl` 24 (amount tile), `--r-sheet` 28 (sheet top
corners), `--r-full` (chips, buttons, tab bar, segmented control). Nested
shapes are concentric: inner radius = outer radius − padding.

Elevation, light theme (dark relies on surface lightness; shadows are
removed except under glass and dialogs):

- Level 0: page (`--bg`).
- Level 1: cards and lists, `--surface` + `--shadow-1` (barely there).
- Keys: `--surface` + `--shadow-key` (1px bottom edge, like a key cap).
- Level 2: glass (tab bar, nav bar, banner, popovers), `--glass-shadow`.
- Level 3: sheets and dialogs, `--shadow-3` over `--scrim`.

## 5. Glass material

One class, `.glass`, in `glass.css`. Colours come from the `--glass-*`
tokens; blur and saturation are **literal values in `glass.css`**, repeated
under the dark-theme selectors, because from Safari 18.2
`-webkit-backdrop-filter` ignores custom properties. Always write both
`backdrop-filter` and `-webkit-backdrop-filter` with the same literal value.

| | Light | Dark |
| --- | --- | --- |
| Tint (`--glass-bg`) | `rgb(250 250 252 / .78)` | `rgb(36 36 40 / .72)` |
| Blur (literal) | 22px | 26px |
| Saturate (literal) | 180% | 150% |
| Inner top edge (`--glass-edge`) | `rgb(255 255 255 / .7)` 0.5px | `rgb(255 255 255 / .1)` |
| Hairline (`--glass-hairline`) | `rgb(0 0 0 / .08)` | `rgb(0 0 0 / .4)` |
| Opaque fallback (`--glass-solid`) | `#F9F9FB` | `#242428` |

- The opaque fallback is the default; the blur is added only inside
  `@supports (backdrop-filter)`.
- `prefers-reduced-transparency: reduce` and `prefers-contrast: more` force
  the opaque fallback.
- Use glass only on small floating chrome: tab bar, compact nav bar, Undo
  banner, popovers. Not on sheets, cards or the sidebar. If scrolling under
  the tab bar drops frames on a device (BRIEF §13), lower the blur to 16px
  in `glass.css` before anything else.
- `.glass--flat` removes the shadow and keeps only a bottom hairline (for
  the compact nav bar).

## 6. Motion

**[motion.md](motion.md) is the source of truth for motion**: the spring
tokens and their durations, every animated moment (T1–T8, N1–N7, S1–S5,
I1–I6, H1–H6, A1–A6) with its reduced-motion variant, the `motion.ts`
helpers, and what never animates. Where this section and motion.md differ,
motion.md wins. What follows is a summary.

| Token | Value | Use |
| --- | --- | --- |
| `--dur-press` | 80ms | Key and chip press-in |
| `--dur-fast` | 160ms | Label fades, exits |
| `--dur-base` | 240ms | Colour changes, row collapse, scrim |
| `--dur-slow` | 360ms | Kept for compatibility; springs carry their own durations |
| `--dur-fade` | 160ms | Opacity-only fades; kept under reduced motion |
| `--ease-out` | `cubic-bezier(.22,1,.36,1)` | Entrances that are not springs |
| `--ease-in` | `cubic-bezier(.4,0,1,1)` | Exits |
| `--ease-in-out` | `cubic-bezier(.65,0,.35,1)` | Crossfades, colour changes |
| `--spring-snappy` + `-dur` | `linear()`, 350ms, 3% overshoot | Key and chip release, chevrons, icons, chart bubble |
| `--spring-soft` + `-dur` | `linear()`, 450ms, no visible overshoot | Tab pill, segmented thumb, digit roll, chart morph, expand |
| `--spring-pop` + `-dur` | `linear()`, 540ms, 7% overshoot | Chip select, "✓ Saved", ₹0 rise, Undo banner |
| `--spring-sheet` + `-dur` | `linear()`, 410ms, no overshoot | Sheet present and snap |

`--ease-spring` and `--ease-spring-soft` remain as aliases of `--spring-pop`
and `--spring-soft`. A spring is always paired with its own `-dur` token,
because a `linear()` curve cut short ends on a jump.

Rules (detail in motion.md §1, §4.4 and §6):

- Motion answers a touch; nothing moves because time passed, and nothing on
  Transactions moves at launch or resume.
- Animate `transform` and `opacity` only (the tab bar height change and the
  single expanding block on Insights and History are the exceptions).
- Exits are faster than entrances (`--dur-fast` + `--ease-in`).
- Drag-driven motion (sheets, chart scrub) follows the finger 1:1; a release
  springs on with the release velocity.
- **Reduced motion**: the springs collapse to 1ms linear; every moment that
  moves something becomes a `--dur-fade` crossfade or nothing.
- No haptics: iOS Safari has no vibration API, so none are specified
  (including chart scrubbing).

## 7. Layout and breakpoints

- **Phone** (default): one column, floating tab bar.
- **Wide**: `@media (min-width: 900px) and (min-height: 500px)`. Sidebar
  replaces the tab bar. 900px keeps narrow windows on the phone layout, and
  the height test keeps a landscape phone (up to 932 × 430) off the sidebar.
  Media queries cannot read custom properties, so repeat this literal.
- **Compact height**: `@media (max-height: 700px)` swaps the entry tokens
  (`--key-h`, `--chip-h`, `--tile-h`, `--tile-num`, `--memo-h`, gaps) to
  their small values. Already in `tokens.css`.
- **Landscape phone**: `@media (orientation: landscape) and (max-height:
  499.98px)` (disjoint from Wide). The manifest sets no orientation (iOS
  rotates an installed web app whatever it says), so landscape is designed
  for:
  - The tab bar becomes a **rail**: the same glass capsule, standing at the
    leading edge (`--rail-x` = safe-left + 8px, `--rail-w` 60px, 4 × 52px
    tabs, vertically centred between the safe areas), icons only (the names
    stay as accessible names). The whole height goes to the content.
    Scrolling screens pad their leading edge by `--rail-clear` and their
    bottom by safe-bottom + 24px (`--tab-clear`). The Undo banner sits just
    above the home indicator.
  - Transactions takes two columns and never scrolls (section 8.5).
- Rotation changes CSS only: the entry draft lives in the entry store, so
  the typed amount, note, mode and selected tag survive it.
- **Launch images**: a plain screen in `--bg` (light and dark, both
  orientations, each current iPhone size), from `scripts/make-splash.mjs`
  into `public/splash/` and the marked block in `index.html`, so a cold
  start shows the app's colour instead of a white flash. They are left out
  of the service worker's precache (iOS reads them at install).
- **No page bounce** (owner, 2026-12-24): nothing ever pans the document
  sideways: `html` and `body` have `overscroll-behavior-x: none` and `body`
  has `overflow-x: clip`. The fixed Transactions screen (marked
  `data-fixed-screen`) never moves at all: while it is shown,
  `html:has([data-fixed-screen])` and its `body` get
  `overscroll-behavior: none`, so a swipe does not rubber-band it. The
  scrolling tabs (History, Insights, Settings) keep iOS's normal vertical
  rubber-band, as native lists do, and the large title stretches when pulled
  down (§8.3). Inner scrollers contain their own overscroll.
- **No zoom** (owner, 2026-12-24): `html { touch-action: pan-x pan-y }`
  allows panning only, so pinch and double-tap do not zoom the app. Narrower
  rules (sheet handle and tag handle `none`, chart and chips `pan-y`) still
  apply, since an element's effective touch-action is the intersection with
  its ancestors'. iOS Safari also starts a pinch through its non-standard
  `gesturestart`/`gesturechange` events; `main.tsx` cancels them once at
  startup (`passive: false`). Dynamic Type and the browser's text size are
  still honoured. The sheet's keyboard logic still ignores a zoomed visual
  viewport, as a guard.
- Content width on wide: lists and Insights max 720px centred; Settings
  640px; Transactions per section 8.14.

## 8. Components

Dimensions are CSS px (= iOS points).

### 8.1 Floating tab bar (phone)

- **`position: fixed`** (never `sticky`: iOS 26 mispositions sticky bars),
  `bottom: var(--tab-bottom)` = max(12px, safe-area bottom − 10px) (24px on
  a 34px-inset iPhone, clearing the home indicator), `left`/`right:
  var(--tab-inset)` = max(16px, safe-left + 12px). Max width 480px, centred.
- Height `--tab-h` 62px, radius `--r-full`, `.glass`.
- Four equal tabs, in order: Transactions, Insights, History, Settings. Each
  tab is a button the full height of the bar (about 88px wide on a 393px
  phone). Icon 28px (drawn about 22–24px; owner, 2026-12-24) above label (`--fs-caption` capped
  `min(0.7rem, 12px)`), 2px gap.
- Inactive: icon and label `--label-2`, label 500. Active: icon (filled
  variant) and label `--accent`, label 600, plus a pill behind the tab:
  inset 4px from the bar, radius full, `--fill-selected`. The pill slides
  between tabs (translateX, `--dur-slow`, `--ease-spring-soft`).
- **Labels always show**: the bar keeps its full height and its labels on
  every screen, whatever the scroll (the owner chose this over compacting
  on scroll, decisions.md #20). Scroll containers keep
  `padding-bottom: var(--tab-clear)` so nothing hides under it.
- **Each tab keeps its place** for the session (memory only; a cold start
  opens Transactions at the top): switching away and back restores the
  scroll offset, and screens keep their open state
  (History's period, search and open groups, with its measured row heights
  so the offset lands on the same rows; Insights' period and open cards).
  The offset is put back before the screen's first paint, so a screen shows
  its read-later parts at their last known size from that frame (Settings'
  storage warning and snapshot list are kept in memory, then read again),
  not a placeholder that grows under the restored offset.
- **Re-tapping the active tab** pops a page pushed in it to the tab's root
  (Settings, §8.16); at the root it scrolls to the top (smooth; instant
  under reduced motion), as on iOS. A page pushed in Settings is part of the
  tab's place: switching tabs and back finds it still open (memory only; a
  cold start opens Transactions with nothing pushed).
- **Badge** (`.nav-badge`, e.g. backup due on Settings): 9px `--over` dot
  on the icon's top-right corner, ringed 2px in `--glass-solid`; absolutely
  placed so nothing moves. In the sidebar an 8px dot after the label. The
  tab's accessible name carries the meaning ("Settings, backup due").
- Semantics: `<nav aria-label="Main">`, `aria-current="page"` on the active
  tab; labels stay in the accessibility tree when visually hidden.
- Icons (`src/ui/icons.tsx`; 24 grid, 28px in the bar and rail, 20px in the
  sidebar, `currentColor`, stroke 1.75, round
  caps and joins). Selected = a solid shape with the detail knocked out,
  reaching the same outer edge as the outline (one evenodd path, no masks),
  so nothing shrinks or jumps on selection:
  - **Transactions**: circle r=9 with a plus (8.25–15.75 both ways).
    Selected: disc r=9.9, plus knocked out.
  - **Insights**: three rounded bars, low, high, mid (bottoms at 20.6).
    Selected: solid 6-unit bars.
  - **History**: clock face drawn counter-clockwise from 9 o'clock round to
    10:30, ending at a right-angle arrowhead tangent to the arc; hands to 12
    and 4. Selected: ring and arrow unchanged plus a solid face r=6.9 with
    the hands knocked out.
  - **Settings**: a six-tooth gear (tip r=9, root r=6.6) with a hub r=2.75.
    Selected: solid gear, hub knocked out.

### 8.2 Sidebar (wide)

- Fixed left column `--sidebar-w` 248px, full height, `--bg` with a right
  hairline.
- Top: "Lekka" `--fs-title-3` 700 at 16px padding; in a standalone macOS
  window start 52px from the top to clear the window controls.
- Items: 36px tall (pointer input), 8px side margin, radius `--r-sm`, icon
  20px + label `--fs-body`. Hover `--fill`. Selected: `--accent-tint` fill,
  `--accent` icon and label. Hover and selected fills
  span the column. Keyboard: arrows move, Enter activates. No ⌘1–⌘4: the
  browser uses them for its own tabs (owner, 2026-12-26).

### 8.3 Large title and collapsed title

- Screens other than Transactions open with a large title:
  `--fs-large-title` 700, `--lh-tight`, left aligned at the gutter, in the
  row below a 44px action row (`--safe-t` + 44px); 8px below it. Trailing
  actions (round buttons, 36px visual / 44px hit) sit right aligned in the
  action row.
- On scroll, the large title scrolls away with the content (no resizing). A
  fixed compact bar (`--nav-h` 44px + `--safe-t`) sits on top: transparent
  at rest; once the large title passes under it (IntersectionObserver on a
  sentinel), the bar becomes `.glass.glass--flat` and an inline title
  (`--fs-body` 600, centred) fades in over `--dur-fade`.
- History's collapsed bar names the period on screen instead of "History":
  the card under the bar's bottom edge, fed from the virtual list, always
  with its year ("December 2026", "14 – 20 Dec 2026", "Mon 21 Dec 2026").
  Back at the top it reads "History" again. The bar is `aria-hidden` (the
  h1 names the screen), so the changing text is never announced.
- Pulled down past the top (iOS rubber-band on the scrolling tabs, §7), the
  large title grows from its left edge in proportion to the pull, up to
  1.06; not under reduced motion.
- Wide: no compact bar; title `--fs-title-1` 700 in a 52px header row.

### 8.4 Bottom sheet (phone) and dialog (wide)

Sheet:

- Background `--sheet` (opaque, grouped: light it is the page grey, dark the
  elevated `#1C1C1F`). Inside a sheet `--surface` and `--surface-2` are
  remapped to `--sheet-group` / `--sheet-fill`, so groups, fields and boxes
  stand off the body in both themes. `--shadow-3`, over `--scrim`.
- **Detents** (decided in Phase 4): the panel is laid out once at full height
  and a detent is a translateY, so it is full width with top corners
  `--r-sheet` 28px at both detents. Half: 50% of the viewport visible (min
  360px). Full: top at `--safe-t` + 10px. Content pads `--safe-b` at the
  bottom. (The earlier floating, inset half detent would need the panel to
  change size while dragging; not worth the jank risk on iOS.)
- **Grabber**: 36×5px, radius 3, `--label-3` at 50% opacity, centred, 6px
  from the top. The 44px strip around it is a drag handle; so is any
  mostly vertical (|dy| > |dx|) downward drag that starts while the content
  is scrolled to the top. A touch that starts on a control owning its own
  drag (`[data-sheet-nodrag]`, e.g. a tag's reorder handle, or
  `input[type="range"]`) never moves the sheet.
- **Keyboard** (iOS): while a sheet is open, `--kb` on `.sheet-root` holds
  the keyboard's height (layout viewport minus visual viewport; 0 with no
  keyboard or while pinch-zoomed) and is added to the body's bottom padding.
  A field focused under the keyboard is scrolled into the visible part of
  the body; the panel's detent and transform are not touched. After a field
  loses focus any pan iOS left behind is undone (`scrollTo(0, 0)`, the body
  being pinned).
- **Header row**: 52px: leading Close / Cancel (Plain button), centred title
  `--fs-body` 600, trailing Save / Done (Plain, 600). The ⋯ sheet has only
  a trailing Done.
- **Drag**: follows the finger 1:1; past the full detent it rubber-bands at
  0.3×. On release: downward velocity over 800px/s, or more than 40% of its
  height below the lowest detent, dismisses; otherwise it snaps to the
  nearest detent (`--dur-slow`, `--ease-spring-soft`). Dismiss uses
  `--dur-base` `--ease-in`. A dirty form asks before discarding (BRIEF
  §7.5) and snaps back if kept.
- Open: slides up (`--dur-slow`, `--ease-spring-soft`), scrim fades in.
  Reduced motion: both fade.
- Initial detent: Tags and Edit Transaction full. A `fit` sheet is as tall
  as its header and content, capped at full (then its body scrolls): the ⋯
  sheet, the questions asked over Edit Transaction (Discard Changes?, Delete
  Repeating Item?, Apply Change), Restore Backup, Restore Snapshot and
  Delete All Data. So the primary button sits just above the home indicator,
  with no empty panel under it.
- `Sheet` props (Phase 5): `closeLabel` (default "Close") and an optional
  trailing `action` ({ label, onClick, disabled }) for Save. Every way of
  closing (Close, Escape, scrim, drag) calls `onClose`; an owner with unsaved
  changes keeps the sheet open there and asks, and a drag-dismiss snaps back.
- `role="dialog"`, `aria-modal="true"`, labelled by its title; focus moves
  in on open, is trapped, and returns to the trigger on close; Escape
  closes.

Dialog (wide): centred, width min(560px, 100vw − 48px), max-height 80vh
(content scrolls inside), radius `--r-lg`, `--shadow-3` over `--scrim`, same
header row, no grabber. Opens from scale .96 + opacity 0 over `--dur-base`
`--ease-out`.

Popovers (History filter menu, Repeat choices, tag picker on wide): `.glass`,
radius `--r-md`, min-width 220px, rows 44px, anchored to the trigger, fade +
scale .96 from the anchor over `--dur-fast`. The History filter menu sits
over a transparent full-screen backdrop (tab bar included): a tap outside
only closes the menu and never reaches what is beneath, and the page cannot
scroll while it is open. Rows show `--fill` when pressed; hover fills only
under `(hover: hover)`.

### 8.5 Transactions screen (phone)

Fixed layout, `height: 100dvh`, no page scrolling, nothing positioned by
content that loads late. Top to bottom:

1. **Header** (44px, at `--safe-t`): sentence left, ⋯ button right.
2. **Spacer** (flex: 1).
3. **Amount tile** (at least `--tile-h`, at most 1.6 × `--tile-h`), inset
   2 × `--gutter` (32px) each side, past the chips and keys.
4. 8px, **Note** field (`--memo-h`).
5. 16px (`--sp-4`), fixed: the note stays with the tags below it.
6. 12px, **Chip rows** (2 × `--chip-h` + `--chip-gap`). Income mode shows one
   row and keeps the second row's height empty, so the keypad stays put.
7. 12px, **Keypad** (4 × `--key-h` + 3 × `--key-gap`).
8. 12px, **Tab bar** (`--tab-h`), at `--tab-bottom`.

Spare height goes to the tile first (flex 3 against the top spacer's 1,
up to its cap), the rest to the spacer above the tile, so the tile, note,
chips and keypad stay together low on the screen, without a band of empty
space between the note and the chips. The table below
is the minimum layout, before that spare height is shared out.

Vertical budget (y in px from the top of the screen). The keys were made
smaller (64 → 58, 52 → 48) so the keypad sits lower; the rows above it in
this table are from before that, and the 30px (16px compact) it frees goes
to the tile and the spacers:

| Element | iPhone 15/16, 393×852 (insets 59 / 34) | iPhone SE, 375×667 (insets 20 / 0) |
| --- | --- | --- |
| Status bar / safe top | 0–59 | 0–20 |
| Header 44 | 59–103 | 20–64 |
| Spacer | 103–198 (95) | 64–117 (53) |
| Amount tile | 198–310 (112) | 117–205 (88) |
| Gap | 8 | 8 |
| Note | 318–362 (44) | 213–253 (40) |
| Gap | 12 | 12 |
| Chip row 1 / row 2 | 374–414 / 422–462 (40, gap 8) | 265–301 / 309–345 (36, gap 8) |
| Gap | 12 | 12 |
| Keypad | 504–754 (4 × 58 + 3 × 6) | 371–581 (4 × 48 + 3 × 6) |
| Gap | 12 | 12 |
| Tab bar | 766–828 (62) | 593–655 (62) |
| Below bar | 24 (home indicator) | 12 |

The chip rows and keypad sit in the lower 56% of the screen, the
comfortable one-thumb zone; the tile is a short stretch. Only the header and
⋯ are at the top. The tile and the two spacers are the only flexible parts,
so another screen height changes only them, and nothing moves after first
paint.

**Header.** `--fs-subhead` 500 (capped 17px), `--label-2`, one line, ellipsis.
The figure is tabular; when it changes the whole sentence is replaced with an
opacity fade, so its length changing is not a shift of anything else (the
line is left aligned and nothing sits after it but the fixed ⋯). No width is
reserved: a gap after a short figure would read as a bug. The figure is
`--label-1` tabular, and the word "under" / "over" is in `--under` / `--over`
("**₹12,340** under budget this month"). Until the figure is ready, a
skeleton of the same box (`--fill`, radius `--r-xs`, 1em × 14ch) holds the
place; the swap is opacity only. ⋯ button: 36px circle `--fill`, glyph
`--label-1`, 44px hit area, `aria-label="Date and Repeat"`.

**Amount tile.** Inset at twice the gutter, height from `--tile-h` up to
1.6 × `--tile-h` (fixed at `--tile-h` on wide screens), radius `--r-xl`. The
numeral sits at the tile's true centre: 36px above it is balanced by the
18px sub line and an 18px space below. A short tile gives up the space below
first, so there the numeral sits a little low, clear of the label. The
whole tile is a button: `aria-label="Expense, ₹280. Switch to income"`.

- Expense mode: background `--expense-tint`, numeral `--expense`. Label
  "− Expense" top-left (12px in), `--fs-footnote` 600 `--label-2`, capped
  `min(0.76rem, 15px)`. Top-right a 16px swap glyph (two opposed arrows)
  in `--label-3` hinting the tap.
- Income mode: background `--income-tint`, numeral `--income`, label
  "+ Income". When the savings split is above 0, a line under the numeral
  reads "₹X after N% saved", `--fs-footnote` `--label-2`. Its 18px line is
  reserved in both modes so the numeral never jumps.
- Numeral: `--font-rounded`, 600, tabular, centred; the `₹` at 0.8em in
  `--label-2`. Size `--tile-num` (56px; 46px compact) in px, so Dynamic Type
  cannot overflow the fixed tile. Steps down by length: up to 6 characters
  full size, 7–9 at 0.85×, 10 or more at 0.72×. Shows "₹0" in `--label-3`
  until the first digit. Each typed digit shows at once and the amount
  settles from 1.09× (1.03× from 10 characters, which nearly fill the tile)
  over 260ms; deleting does not (motion.md T1).
- Mode flip (owner, 2026-12-24): the tile turns over like a card, 420ms. It
  turns edge-on (`rotateY` 90°, ease-in, 38%) still in the old mode's
  colours, then swings round in the new mode's with a slight overshoot.
  Income turns one way, expense back the other. The label is hidden until
  the turn passes edge-on, then slides in 6px. Never on first paint or on
  coming back to the tab. Reduced motion: the colours crossfade over
  `--dur-base` `--ease-in-out`, no turn. No size change.
- **Save reset** (the "gulp", owner, 2026-12-25; decisions #26): the moment
  the save is accepted, the tile dips to 0.94× and springs back over 520ms,
  the old numeral shrinks to 0.7× and fades (`--dur-fast`, `--ease-in`),
  "₹0" rises from 8px below (`--spring-pop`, starting 150ms late so the two
  numerals barely cross), and the tile label reads "✓ Saved" for
  900ms before returning. A key press during the animation cancels it and
  shows the new digit at once. Reduced motion: a `--dur-fade` crossfade. An
  `aria-live="polite"` region announces "Saved ₹280, Food". No toast.

**Note.** Single-line input at the gutter, height `--memo-h`, radius
`--r-sm`, no border and no background: centred text under the tile, with
`--fill` behind it only while focused. Placeholder "Add a note" in
`--label-3`, `clamp(16px, 1rem, 20px)`: never below 16px (iOS zoom), and
capped at 20px inside the fixed layout (section 9). Never focused
automatically. Enter blurs it.

**Chip rows.** One horizontal scroller holding two flex rows that scroll
together (`overflow-x: auto`, padding-inline and `scroll-padding-inline`
16px, scrollbar hidden, `overscroll-behavior-x: contain`). Expense tags fill
the two rows column by column in tag order: tag 1 top-left, tag 2 under it,
tag 3 beside tag 1, and so on, with Edit Tags in the next slot. The top of
the tag list is therefore always what shows without scrolling, and adding or
archiving a tag never moves the others between rows (decisions.md #19).
Arrow keys follow the layout: Right / Left move two along the list, Down /
Up switch rows. Income mode: one row. On wide screens chips wrap instead, in
list order (`order` on each chip), and Right / Left move one along. On touch (`pointer: coarse`) each chip's hit area
is 44px tall without changing its look: an invisible `::before` reaching
(44 − `--chip-h`) / 2 above and below, which the strip's 4px slack and the
44px row pitch (`--chip-h` + `--chip-gap`, 40 + 8 or 36 + 8) hold without
neighbouring rows overlapping. The chip's hairline is an inset shadow (Edit
Tags: an inset dashed outline), so the chip has no border to offset that
area.

**Keypad.** Grid of 3 columns × 4 rows, gap `--key-gap`, at the gutter:
`1 2 3 / 4 5 6 / 7 8 9 / ⌫ 0 ✓`. Key width on 393px: (361 − 12) / 3 ≈ 116px.

**Landscape phone** (section 7). A grid with no page scrolling, padded by
the safe areas (at least 8px top, 12px bottom, 16px trailing) and by
`--rail-clear` at the leading edge:

| Left column (flexible) | Right column (`min(44%, 340px)`) |
| --- | --- |
| Header (44), ⋯ at its end | Keypad, the full height: 4 rows of `minmax(36px, 1fr)` |
| Amount tile (takes the spare height) | |
| Note (`--memo-h`) | |
| Chip rows (2 × `--chip-h` + `--chip-gap`), scrolling sideways, fading out at the keypad side | |

Rows are 8px apart, columns 20px. Keys come out 86px tall at 852×393 (insets
59 / 21) and 84px at 667×375, so every key is well over 44px and clear of
the rail and the home indicator. All sizes come from the viewport, so
nothing moves after first paint.

### 8.6 Keypad key

- Height `--key-h` (58; 48 compact), radius `--r-md`, **no fill, no
  shadow**: plain digits on the background, so the 3×4 grid reads as a keypad
  by itself and the chips above are the only pills. The whole cell is the hit
  area. Digit `--font-rounded`, `min(1.85rem, 31px)`, 500, `--label-1`,
  tabular.
- `touch-action: manipulation`, `user-select: none` (and `-webkit-`),
  `-webkit-touch-callout: none`.
- Act on `pointerdown` so rapid presses are never lost; keep `<button>`s so
  keyboard and VoiceOver work (handle `click` only when `event.detail === 0`).
- Pressed (owner, 2026-12-25; decisions #25): what is on the key grows to
  1.35× over `--dur-press` and springs back with `--spring-pop`; no fill
  behind it. The key's own box never changes. A quick tap is held for 90ms so
  the growth shows. Reduced motion: a `--fill` cell instead, no growth.
- ⌫ and ✓ are a pair of solid shapes (owner, 2026-12-24; decisions #23),
  centred on the 0's line and in their columns: the hit area is still the
  whole cell, and they press like the digits.
- ⌫: a solid backspace glyph, 28 × 23px, `--label-1` with the × cut out,
  `aria-label="Delete Digit"`; long press (500ms) clears to 0. With nothing
  typed it is `--label-4` and `aria-disabled="true"`.
- ✓: a 28px `--accent` circle with an `--on-accent` check,
  `aria-label="Save"`. On press the circle turns `--accent-pressed`. When it
  cannot save (amount 0, or no tag selected with submitOnTag off) the circle
  is `--label-4` with a `--bg` check and `aria-disabled="true"`, and keeps
  its place.

### 8.7 Tag chip

- Height `--chip-h` (40; 36 compact), radius full, padding 0 14px, 6px between
  emoji and name, min width 44px. `--surface`, 0.5px `--separator` hairline
  (an inset shadow, so the chip has no border), `--shadow-1`. On touch the
  hit area is 44px tall (section 8.5, Chip rows).
- Emoji 1.1em; name `--fs-subhead` 500 `--label-1`, capped
  `min(0.88rem, 17px)` so rows keep their height. No emoji: name only.
- Pressed: grows to 1.09× over `--dur-press` and springs back, like the keys
  (motion.md T2). Reduced motion: a `--fill` tint instead.
- **Selected** (only with submitOnTag off): `--accent-tint` fill, 1.5px
  `--accent` border, name `--accent` 600, and a 14px check glyph in place of
  the emoji (shape cue). `aria-pressed="true"`. Pops with `--ease-spring`
  over `--dur-fast`.
- **Edit Tags**: transparent, 1.5px **dashed** `--label-3` edge (an inset
  outline; the focus ring replaces it while focused), pencil
  glyph + "Edit Tags" in `--label-2`. Always last.
- With submitOnTag on, a chip saves: accessible name "Save as Food". It
  flashes `--accent-tint` over `--dur-base` on save.

### 8.8 Summary and insight cards

- Card: `--surface`, radius `--r-lg`, padding 16, `--shadow-1`. A card that
  expands is a button with `aria-expanded`.
- **Summary cards** (Budget, Spending, Income, Savings): 2 × 2 grid, gap 12,
  on phone; four across on wide, and 2 × 2 there too while a card is open.
  Closed cards are all one height, whatever their sentences' lengths; while a
  card is open, only cards in the same row match. An open card spans the full row,
  and so does its row partner (cards pair 1+2 and 3+4), collapsed: the grid
  never leaves a half-empty row and the reading order never changes (dense
  packing was rejected because it moves cards). A full-width card uses the
  `--fs-subhead` sentence. Top
  row: 28px circle well with an arrow (up, down, or flat dash when neutral),
  then the card name `--fs-footnote` 600 `--label-2`, chevron trailing.
  Headline `--font-rounded` `--fs-title-2` 600 tabular (`--fs-title-1` on
  wide). Sentence `--label-2`, `--fs-footnote` in a half-width card on phone,
  `--fs-subhead` when open or on wide: the headline must always lead.
  - Arrow shape = direction against the average; well tint and arrow colour
    = whether that is good: `--under-tint` + `--under` (spending down,
    income or savings up), `--over-tint` + `--over` (the reverse), `--fill`
    + `--label-3` when neutral. Shape carries meaning; tint only reinforces.
  - Budget headline: amount in `--label-1`, then the word "under" / "over"
    at 0.72em 600 in `--under` / `--over`.
- **Highlight cards** (Most Spendy, Biggest Drop, Biggest Jump): one grouped
  card of three rows on phone and wide (three across clipped the figures at
  720px): 36px emoji well, label `--fs-footnote` `--label-2` above tag name
  `--fs-body` 600, figure trailing (`--font-rounded` 600) over its detail
  `--fs-footnote` `--label-2`. Hairlines inset 64px to the text.
- **Tag cards**: emoji well, then a first line of name (600) with the
  amount so far trailing (`--font-rounded` 600 `--label-1`, not
  `--expense`: every card is spending, so red would only add alarm) and the
  chevron, and a full-width second line with projection and comparison in
  `--fs-subhead` `--label-2`. Chevron rotates 90° when open. Expanding
  animates `grid-template-rows: 0fr → 1fr` over `--dur-base` with the
  content fading in; under reduced motion the height snaps and the content
  fades over `--dur-fade`. The chart is 160px.
- **Charts** (SVG): bar width min(28px, slot − 6px), top corners radius 4,
  `--accent`; the current bar's projection tip is the bar's colour at
  `--projection-alpha` fill, outlined 1.25px dashed (3 on, 2 off) in the
  bar's colour, so it reads as "projected" in dark too (a fill alone sank
  into the dark surface). Scrubbing dims the whole bar group, so a dimmed
  tip keeps its contrast with its bar. When the projection is smaller than the actual
  (Savings that the rest of the period is projected to spend), the bar keeps
  its true height and the part above the projection is washed lighter
  (`--surface` at 55% over the bar), a 1.25px dashed edge marking the projection:
  the same "lighter = not yet certain" reading as a growing tip, with no new
  mark to learn. A projection that crosses zero starts its tip at the zero
  line. Average: 1px dashed `--label-3` line (4 on, 3 off), not labelled in
  the plot (an in-plot "avg" collided with the first bar). Instead a key
  line under the axis labels, right-aligned, `min(--fs-caption, 12px)` 500
  `--label-2`: "‒ ‒ Avg ₹84,167" and, when a tip is shown, a dashed tip
  swatch "Projected". 24px, only when there is something to key. Budget chart:
  zero line `--separator-strong`; under bars up in `--under`, over bars down
  in `--over`; **no average line** (the zero line is its reference, and a
  dashed average across signed bars reads as a second baseline). No other
  gridlines or y-axis. Labels `min(--fs-caption, 12px)` 500 `--label-3`,
  the current period `--label-1` 600. Scrubbing dims other bars to 40% and
  writes the value in a readout line above the plot (`--fs-footnote` 600
  `--label-1`, "July 2026: ₹1,10,292, projected …"); with nothing selected
  it holds the hint "Touch and drag across the bars" in 400 `--label-3`. A
  fixed line, not a bubble over the bar, so the finger never covers it and
  the layout never shifts. Charts are
  `role="img"` with a summary `aria-label`; arrow keys step through bars
  when focused. The focus ring shows only for keyboard focus: a tap or
  click marks the chart `data-pointer` until blur (Chrome reported a tapped
  SVG as `:focus-visible`).

### 8.9 History list rows

- One card per period: `--surface`, radius `--r-lg`. Card header 56px:
  title `--fs-title-3` 600 left; totals right in `--fs-subhead` tabular,
  "+₹X" `--income` over "−₹Y" `--expense`.
- Date divider: 40px, `--fs-footnote` 600 `--label-2`, sentence case
  ("Mon 21 Dec"), centred between two `--separator` hairlines that run to
  the row insets, so days read at a glance.
- Row: min-height 52px (one line) or 64px (with memo); padding 0 16px; grows
  with text size, never clips.
  - Leading 32px emoji well, `--surface-2`, radius 8, emoji 1.1rem.
  - Name `--fs-body`; memo `--fs-subhead` `--label-2`, one line, ellipsis.
  - Trailing amount `--fs-body` 500 tabular with sign: `−₹280` in
    `--expense`, `+₹60,000` in `--income`.
  - Repeating: the repeat glyph (0.82em, `--label-2`) after the name; share rows read "₹499 yearly" on
    the second line.
  - Separator: none between entry rows (the date dividers separate days);
    group and nested rows keep a hairline inset 60px. Pressed: `--fill` background, shown after 70ms so a
    scroll that starts on a row does not flash it (also Settings action rows and Insights card heads); release
    clears it at once. Rows are buttons opening Edit
    Transaction.
- **Repeating group row** (Group by Date, shorter periods): same row with a
  repeat-glyph well, "Repeating · N", the total, and a rotating chevron; expands in
  place.
- **Group by Tag row**: emoji well, name, "N% of spending" second line,
  total trailing, chevron; expanded entries indent 16px and show
  date · memo and amount.
- **Virtualised** (Phase 5): each card is cut into absolutely placed slices
  (header, divider, row, group row, foot), so card corners are drawn by the
  first and last slice (`.hi--head`, `.hi--gap`). The page itself scrolls.
- **Header** (Phase 5): the round filter button sits in the action row
  (`LargeTitle` `trailing`), fixed on phone; under it the period selector and
  a search field (radius `--r-sm`, 44px): only a glyph and the
  placeholder on the background until it is focused or holds a query, then
  `--fill`. A filter other than View
  All fills the round button with `--accent`. The search field shows focus
  as a 1.5px inset `--focus-ring` in its own shape, not the 3px outer ring;
  its clear button is a `--label-3` circled cross (not WebKit's blue).
- Slices are absolutely placed, so each draws a 1px `--surface` shadow
  below itself to cover sub-pixel seams (visible in dark).
- The filter menu uses the thicker material: `--glass-solid` at 92%, since
  at the bar's 72–78% the rows beneath stayed legible through it.

### 8.10 Buttons

All capsule (`--r-full`), `--fs-body` 600, `user-select: none`.

| Variant | Fill | Text | Height |
| --- | --- | --- | --- |
| Primary | `--accent` | `--on-accent` | 50 (large) or 44 |
| Secondary | `--accent-tint` | `--accent` | 50 or 44 |
| Plain | none | `--accent` | 44 hit |
| Destructive | `--expense-tint` | `--expense` | 50 or 44 |
| Round icon | `--fill`, 36px circle | `--label-1` | 44 hit |

Pressed: Plain at opacity .6 (also the other text buttons: tag Archive /
Restore / Delete, Archived toggle, a button value pill, an unselected
segment); others `filter: brightness(.94)` (dark 1.15) and scale .98.
Disabled: opacity .4 and `aria-disabled`. Focus (every control but text
fields): `outline: 3px solid var(--focus-ring); outline-offset: 2px` on
`:focus-visible` only; a menu field (`<select>`) shows it only when the
keyboard was used last, because iOS matches `:focus-visible` on a tapped one.
`:hover` styles sit inside `@media (hover: hover)`,
because iOS keeps `:hover` after a tap. The body sets `-webkit-touch-callout: none`
(no link preview or callout on a long press); text fields keep their menu.

### 8.11 Segmented period selector

- Track 36px tall, radius full, `--fill`, padding 2px; 4px of transparent
  margin above and below give a 44px hit area. Full width at the gutter on
  phone; 360px on wide.
- Six equal segments: D, W, 2W, M, 3M, Y in `--fs-footnote` 600
  `--label-1`.
- Thumb: `--thumb` (light `#FFFFFF`, dark `#636366`; `--surface-2` would
  sit darker than the track), radius full, `--shadow-1`,
  slides with `--ease-spring-soft` over `--dur-base` (transform only).
- `role="radiogroup"`; segments `role="radio"` with full names as labels
  ("Fortnight", "Quarter"); arrow keys move.

### 8.12 Form rows in sheets

- Inset grouped list: `--surface` groups on the sheet's `--bg` body, radius
  `--r-lg`, margin 0 16px, 24px between groups. Optional group header
  `--fs-footnote` `--label-2`, 16px left, 6px above the group.
- Row: min-height 48px, padding 0 16px, label `--fs-body` left, value right
  in `--label-2` or a control. Separators inset 16px.
- **A chevron means a push, and nothing else** (owner, 2026-12-24;
  decisions #21). Rows that push a page (§8.16: Settings › Expense Tags,
  Income Tags, Snapshots, Manage Data, Save Location, About Lekka, Device Diagnostics) are disclosure rows (`.row-action--nav`):
  label in `--label-1`, an optional value ("Latest: Today"), and a trailing chevron (`Chevron`, about 12px tall)
  in `--label-3`. Every other tappable row is an action row: `--accent`
  text, no chevron, whether it acts at once (Back Up Now, Export CSV) or
  starts something modal: a file picker (Restore from Backup…), the
  full-screen import flow with its Cancel (Import from Nudget…), or a sheet.
  An ellipsis ends the label only where a further choice follows before
  anything happens (HIG): "Restore from Backup…", "Import from Nudget…",
  "Delete All Data…" (centred `--danger` text). The welcome screen's
  choices are worded the same way ("Restore from Backup…", "Import from
  Nudget…", "Start Fresh").
- A row that shows a value and opens a sheet to change it (the import's
  Time Zone row) has no chevron either: the label stays `--label-1` and the
  value is `--accent`, marking it as the thing to tap.
- Inputs in rows: borderless, values right aligned, `--fs-input`. Amounts
  use `inputmode="numeric"` and tabular figures.
- Text fields (everywhere) draw no focus ring: the caret is `--accent` and
  the field shows its own quiet cue while focused: a `--fill` background on
  borderless fields (note, memo, search, tag names, currency symbol), an
  `--accent` border on a boxed `.text-input`, an `--accent` 1.5px inset
  hairline on a value pill. Free-text fields that are not prose (search,
  the delete confirmation) turn off autocapitalise and autocorrect.
- Toggle: 51×31, track `--fill` off / `--accent` on, white 27px knob
  (`--knob`) with a shadow; the whole row toggles it (`role="switch"`).
- Date: native `<input type="date">` shown as a value pill (`--fill`, radius
  8, padding 6px 10px).
- In the ⋯ sheet the whole Date and Repeat row is the target: a tap anywhere
  on it opens its control (`showPicker()`, else focus), and the pill itself
  is 44px tall to the touch through a transparent 5px border (the fill stops
  inside it), so it looks as before.
- Repeat: a native `<select>` (Never, Daily, Weekly, Monthly, Quarterly,
  Yearly), dressed as the value pill with an up/down chevron (`.select-pill`).
  iOS opens its own menu anchored to it, which is the system version of the
  popover we designed, and it is the most accessible option. Decided in
  Phase 4.
- Budget split (income): two boxes side by side, `--surface` (the sheet
  group colour), radius `--r-lg`, padding 12 / 16: "Spending Money" /
  "Savings" each led by an 8px dot (`--accent` / `--income`), amount
  `--fs-title-3` tabular, percentage `--fs-subhead` `--label-2`; under them
  − / + round buttons around a 1%-step slider: 6px track, savings
  `--income` from the left up to the thumb, spending `--accent` after it,
  28px white knob with a shadow.
- Location (a one-off entry that has a place): last row of the Date and
  Amount group, `--action` "Google Maps" and an up-right arrow (leaves the app), then the
  same × as Tag, "Remove Location", which takes effect on Save. When the place is known only to
  500 m or worse, the "Added" line goes on "Location is approximate, within
  3 km."
- Delete is a separate group: one centred `--expense` text row.
- Choice sheets (Apply Change): radio options are grouped rows, padding
  12 / 16, the sub-line under the title, a hairline between options inset
  to the text (16 + 22 + 12).

### 8.13 Undo banner

- `.glass` capsule, 48px tall, padding 0 8px 0 20px, max-width 420px,
  centred. Phone: `position: fixed`, `bottom: calc(var(--tab-bottom) +
  var(--tab-h) + 8px)`. Wide: bottom-right, 24px in from the window edges,
  max-width 360px; centred it covered the Transactions keypad's Save key.
- Message `--fs-subhead` 500 `--label-1` ("Transaction deleted"); trailing
  Plain "Undo" (600, 44px hit).
- In: rise 16px + fade, `--dur-base` `--ease-spring`. Out after 5s or on a
  swipe down, `--dur-fast` `--ease-in`. Hover or focus pauses the timer.
- `role="status"`, `aria-live="polite"`; ⌘Z also undoes while it shows.
- Only ever follows a user action; never part of a first paint.

### 8.14 Transactions on wide screens

- The content area has a 52px header row (budget sentence, ⋯ button), then
  two columns, gap 24, max total 1040px, centred, 24px padding:
  - **Entry** (left, 400px; `clamp(320px, 56%, 400px)`, so between 900 and
    ~1080px wide it gives way to Today): one `--surface` card, radius `--r-lg`, padding
    16, holding the amount tile, memo, chips and the keypad with keys 56px
    tall. Chips wrap at pointer size (34px tall, 12px padding, 6px gaps);
    their area takes the card's spare height (set by the window, never by
    the tags) and scrolls inside if they do not all fit, with an 18px fade
    at the bottom edge so cut-off chips read as scrollable. 17 tags + Edit
    Tags fit at 1280×800.
  - **Today** (right, flexible, may shrink to what is left): "Today" `--fs-title-3` 600 with
    today's + / − totals trailing, then a grouped list of today's entries in
    History row style, newest first. A new save slides in at the top over
    `--dur-base`. Empty: "Nothing yet today" in `--label-3`.
- Keyboard: digits and Backspace edit the amount anywhere on the screen
  unless a text field has focus; Enter saves (when a tag is selected, or the
  last-focused chip); Tab moves through tile, memo, chip group, then the
  Today list (the keypad keys are not Tab stops here, since the keyboard
  already types digits anywhere; VoiceOver still reaches them); arrow keys
  move within the chip group and Enter / Space saves (or selects) the
  focused chip; typing a letter in the chip group jumps to the first tag
  starting with it; Escape clears the amount, or closes an open sheet.

### 8.15 Icons

- One family in `src/ui/icons.tsx`: original paths on a 24 grid,
  `currentColor`, round caps and joins, `aria-hidden="true"` and
  `focusable="false"` (the control around a glyph carries its name). No text
  characters as icons: their look comes from a fallback font.
- **Stroke rule** (on-screen line about 1.25–1.75px): 22px and up 1.75;
  18–21px 2; 14–17px 2.25; under 14px 2.5. Checks a step heavier: 3 on
  the 19px check in the ✓ key's circle, else 2.5 (14px chip, 16px menu / import / "Saved",
  34px import-done mark). The 10px cross in the 22px clear circle is 3.
- Glyphs: tab icons (8.1); More (filled dots); Backspace (solid, 3 corner
  radii, softened nose, × cut out); Check; Swap (both shafts 4.5–19.5); Pencil (with a
  ferrule line); Up/down chevrons; Chevron (one right chevron for History
  rows 12px, Insights cards, import rows and Settings rows 14px, rotated 90°
  when open); ChevronBack (the pushed page's back button: 15 tall on the 24
  grid, stroke 2, a step heavier to sit with the 17px label, as iOS's);
  Filter; Search; trend arrow and dash; Repeat (a loop with two arrowheads:
  0.82em after a name, 20px in the Repeating well); Cross; Plus / Minus
  (20px, stepper buttons); Info and Warning (18px, before import warning
  titles, `--accent` / `--expense`); Tag outline (18px, `--label-3`, a tag
  without an emoji).
- Signs in text stay text: "+ Income" / "− Expense", signed amounts, "·".
- App icon (`scripts/make-icons.mjs`): a white L (16 thick, round ends, arms
  of 52) and a gold coin (#ffc94a, r=12, on the L's diagonal, its top and
  right edges level with the L's), centred on a vertical gradient #43494d → #23282a; maskable variant drawn at 0.78.

### 8.16 Pushed pages (Settings)

The iOS navigation-stack pattern, inside the Settings tab
(`src/features/settings/SettingsStack.tsx`, `stack.css`; motion N6, N7):

- **What pushes**: a chevron row. Settings › Expense Tags and Income Tags
  (the tag editor, the same `TagsBody` as the Tags sheet; Edit Tags on
  Transactions still opens it as a sheet, a modal task from the entry
  screen), Snapshots (`SnapshotsPage`: up to 40 rows, too many for the root;
  its row shows when the latest was taken), Manage Data (`DataPage`: Back Up Now,
  Restore, Export, Import, Remove Saved Locations while there are any, Delete
  All Data; its row shows the last backup's day), Save Location
  (`LocationPage`: the switch, and the Safari steps while it is on; its row
  shows On or Off), About Lekka (static help for a first-time user, `AboutPage`) and
  Device Diagnostics (the device checklist, `src/diag/checks.ts`,
  lazily loaded; `diag.html` keeps a standalone copy for when the app cannot
  start).
- **Bar** (phone): fixed, `--safe-t` + `--nav-h` (44px), the same height as
  the compact bar. Leading: a Plain back button, `ChevronBack` (24px, stroke
  2) and "Settings" in `--accent` `--fs-body`, 44px tall, 8px from the
  leading edge (plus the safe area); its accessible name is "Back to
  Settings". Centred: the page title, `--fs-body` 600, an `h1` (focus moves
  to it on push). Transparent at rest; once content scrolls under it, it
  turns `.glass.glass--flat` over `--dur-fade` (iOS's scroll-edge look).
  Wide: the bar is the page's 52px header row in the content column, the
  title `--fs-title-3` 700.
- **Content**: a `.screen` like any other, on `--bg`; the page scrolls the
  document as every screen does. The tab bar keeps its labels.
  It starts at the top.
- **Pop**: the back button; Escape (also mid-push or mid-swipe; not while
  a sheet or alert is open; a name being edited takes the first Escape);
  tapping the Settings tab again; or the edge swipe below. Focus returns to the row that pushed. The root comes
  back at the offset it was left at.
- **Edge swipe**: a horizontal drag that starts within 24px of the leading
  edge of the content area follows the finger 1:1: the page moves with it,
  the root comes in from a third of the way out beneath it, and its dim
  thins. Released past a third of the width, or flicked right faster than
  500px/s, it pops; otherwise it springs back. A move that is mostly
  vertical first is left to scroll; a touch that starts on a control owning
  its drag (a tag's reorder handle, `[data-sheet-nodrag]`) is the
  control's. The page layer is `touch-action: pan-y`: nothing pans
  sideways there anyway (§7), and it keeps a sideways move from being the
  browser's, so the swipe can hold it. The global no-zoom and no-sideways-
  bounce rules (§7) are unchanged.
- **Layers**: whichever page the document's scroll offset does not belong
  to is frozen: a fixed layer over the content area (`left: 0`; on wide
  `--sidebar-w`) showing its content at the offset it was left at. While a
  page is shown the root is frozen and hidden under it (kept laid out, so
  its title bar is right when it comes back); during a push, pop or swipe
  both are frozen and a spacer holds the document's height, so nothing
  scrolls and the tab bar keeps its state. The page casts a soft shadow on
  its leading edge while it moves; the root dims under it (black 10%, dark
  35%).
- **State**: which page is pushed lives in memory (`src/state/subpage.ts`)
  for the session, like every tab's place (§8.1).
- Semantics: the page is a `region` labelled by its `h1`. The root is
  `inert` whenever a page is up or moving (push, page, swipe, pop), and
  `visibility: hidden` once the page has settled over it; it is live again
  only when the pop has finished. The page is `inert` while it pops.
- Edits are kept: popping (any way) first blurs a field being edited on the
  page, so a tag name being typed is committed; a tag row that goes away
  with a name still in draft (a tab switch) commits it too, unless the tag
  has meanwhile been archived or deleted, or the name is empty, unchanged
  or another tag's (then nothing is written; there is no row left to show
  an error in).

## 9. Accessibility checklist

- Every control is a real `<button>`, `<a>` or input with a visible or
  `aria-label` name; decorative icons are `aria-hidden`.
- Text sizes in rem. Rows grow with text; the fixed entry controls cap
  their text and keep full accessible names.
- Contrast per section 2.1; `prefers-contrast: more` strengthens lines and
  removes glass.
- `prefers-reduced-motion` per section 6; `prefers-reduced-transparency` per
  section 5.
- Touch targets at least 44 × 44, including round buttons and segments.
- Focus is visible (`:focus-visible` ring; text fields use their focus fill
  or border, section 8.12), trapped in sheets and dialogs, and restored on
  close.
