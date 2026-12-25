# Lekka motion spec (Phase 8a: Motion and richness)

What developers build motion from. This extends [design.md §6](design.md#6-motion)
and replaces its easing tokens where noted; design.md §6 defers to this
file. The motion has an interactive
prototype (a standalone HTML file, kept outside the repo). Tokens go in
`src/ui/tokens.css` and helpers in one small module, `src/ui/motion.ts`.

BRIEF §1 still overrides everything here. Fast entry comes first, and no
animation may delay, drop or reorder a key press. BRIEF §7.1 also applies:
nothing on the Transactions screen moves after first paint unless a touch
caused it.

## 1. Principles

1. **Motion answers a touch. It never asks for attention.** Every animation
   starts from something the user just did: a press, a tap, a drag or a save.
   Lekka has no idle loops, no motion on launch or resume, no reveal-on-scroll
   and no attention pulses. On Transactions this is absolute.
2. **Input is never queued behind motion.** State changes at once and the
   animation only shows it. Anything in flight is interruptible: a new press
   cancels it, or retargets it from wherever it has got to. An animation
   never blocks pointer events.
3. **Physical, not decorative.** Things move from where they came from and
   settle with a spring. Released drags carry their velocity into the spring.
   Overshoot is small: 3% for presses, 7% at most for a "pop", and none for
   sheets or anything carrying money.
4. **Numbers change visibly.** When a figure changes because of something
   the user did (a save, a period switch, a delete or undo), only the digits
   that changed roll vertically. The direction shows whether the value went
   up or down. Tabular figures mean nothing around them moves.
5. **Cheap by construction.** Only `transform` and `opacity` animate in hot
   paths, which means presses, tab switches, sheets and charts. Layout
   animation is allowed only for a single expanding or collapsing block on a
   screen that is not Transactions. Glass is never animated in size or blur.
   Under `prefers-reduced-motion`, everything that moves becomes a short
   fade or nothing.

## 2. Tokens

Add these to `tokens.css`. Durations and the existing cubic-bezier tokens stay
(`--dur-press/fast/base/slow/fade`, `--ease-out/in/in-out`). The two old
spring tokens become fallbacks for the `linear()` springs.

### 2.1 Springs (CSS `linear()`)

The curves are generated from a damped spring with SwiftUI-style parameters:
*response* is the period of the undamped spring, and *ζ* is the damping
fraction. Each spring is sampled and simplified to fewer than 22 stops. Every
spring has a matching duration token: a `linear()` curve has a fixed length,
so the duration *is* the spring's settle time to within 0.2%. Most of the
visible motion ends in the first 55–60% of that time.

| Token | Response / ζ | Settle | Overshoot | Use |
| --- | --- | --- | --- | --- |
| `--spring-snappy` + `--spring-snappy-dur` | 0.28 s / 0.74 | 350ms | 3.2% | Key and chip release, tab icon, chevrons, drag bubble |
| `--spring-soft` + `--spring-soft-dur` | 0.36 s / 0.88 | 450ms | 0.3% | Tab pill, segmented thumb, chart morph, digit roll, row move |
| `--spring-pop` + `--spring-pop-dur` | 0.34 s / 0.64 | 540ms | 7.3% | Chip select, "✓ Saved", ₹0 rise, Undo banner in |
| `--spring-sheet` + `--spring-sheet-dur` | 0.40 s / 0.92 | 410ms | 0% | Sheet present and snap without velocity |

```css
:root {
  /* Fallbacks first (pre-17.2 Safari); replaced below where linear() works. */
  --spring-snappy: cubic-bezier(.34,1.3,.64,1);   --spring-snappy-dur: 300ms;
  --spring-soft:   cubic-bezier(.25,1.1,.5,1);    --spring-soft-dur:   360ms;
  --spring-pop:    cubic-bezier(.34,1.56,.64,1);  --spring-pop-dur:    420ms;
  --spring-sheet:  cubic-bezier(.22,1,.36,1);     --spring-sheet-dur:  400ms;
  --stagger: 16ms;          /* per item; at most 10 items staggered (160ms) */
  --dur-enter: 220ms;       /* screen content arriving on tab switch */
  --dur-roll: var(--spring-soft-dur);
}
@supports (transition-timing-function: linear(0, 1)) {
  :root {
    --spring-snappy: linear(0, 0.007 1.5%, 0.025 3%, 0.058 4.8%, 0.108 6.8%, 0.215 10.3%, 0.562 20.5%, 0.659 23.8%, 0.743 27%, 0.81 30%, 0.87 33.3%, 0.918 36.5%, 0.956 39.8%, 0.986 43.3%, 1.009 47.3%, 1.023 51.5%, 1.03 56.3%, 1.03 64.3%, 1);
    --spring-snappy-dur: 350ms;
    --spring-soft: linear(0, 0.005 1.3%, 0.021 2.8%, 0.051 4.5%, 0.09 6.3%, 0.18 9.5%, 0.5 20%, 0.593 23.5%, 0.67 26.8%, 0.735 30%, 0.795 33.5%, 0.844 37%, 0.884 40.5%, 0.921 44.8%, 0.951 49.5%, 0.973 54.8%, 0.988 60.5%, 1.002 75%, 1);
    --spring-soft-dur: 450ms;
    --spring-pop: linear(0, 0.007 1.3%, 0.028 2.5%, 0.067 4%, 0.118 5.5%, 0.233 8.3%, 0.506 14%, 0.629 16.8%, 0.739 19.5%, 0.825 22%, 0.897 24.5%, 0.955 27%, 1.003 29.8%, 1.037 32.5%, 1.065 36.8%, 1.073 41.8%, 1.063 47%, 1.017 61.3%, 1.001 69.5%, 0.995 81.3%, 1);
    --spring-pop-dur: 540ms;
    --spring-sheet: linear(0, 0.006 1.8%, 0.022 3.5%, 0.051 5.5%, 0.092 7.8%, 0.175 11.5%, 0.474 23.8%, 0.56 27.8%, 0.632 31.5%, 0.744 38.5%, 0.83 45.8%, 0.873 50.5%, 0.907 55.5%, 0.936 61%, 0.957 66.8%, 0.986 80.3%, 1);
    --spring-sheet-dur: 410ms;
  }
}
@media (prefers-reduced-motion: reduce) {
  :root { --spring-snappy: linear; --spring-soft: linear; --spring-pop: linear;
          --spring-sheet: linear; --spring-snappy-dur: 1ms; --spring-soft-dur: 1ms;
          --spring-pop-dur: 1ms; --spring-sheet-dur: 1ms; --stagger: 0ms;
          --dur-enter: var(--dur-fade); }
}
```

- `--ease-spring` becomes an alias of `--spring-pop`, and `--ease-spring-soft`
  an alias of `--spring-soft`. Every use of either must also switch its
  duration to the matching `-dur` token. Keeping the old 240/360ms duration
  would cut the spring short, and it would end on a visible jump.
- **Drag release springs with velocity** cannot be done in CSS, because
  `linear()` always starts at rest. Sheets and the chart bubble use the JS
  spring in `motion.ts` (§4.2), with the same response and ζ as
  `--spring-sheet` and `--spring-snappy`.
- Exits stay `--dur-fast` + `--ease-in`. A spring is for arriving, not for
  leaving.

### 2.2 Reduced motion

- The tokens collapse as shown above. Each moment in §3 also names its own
  reduced variant, which is a `--dur-fade` opacity change or nothing.
  Opacity fades are kept, because they convey state without movement.
- Components read the preference in JS through one helper,
  `reducedMotion()` (a cached `matchMedia` that listens for changes). They
  never read it inline in a hot path.
- Playwright runs the suite with `reducedMotion: 'reduce'`, so timing tests
  are deterministic. One smoke spec runs with motion on and checks that no
  key press is lost during a save reset.

## 3. Catalogue of moments

Each moment lists where it happens, what triggers it, what moves, and how
long it takes. Each also has a reduced variant (RM), a technique, a cost and
risk, and a priority:

- **P1**: Phase 8a must ship it.
- **P2**: nice to have, in Phase 8a if time allows.
- **P3**: later.

### 3.1 Transactions (touch response only)

**T1. Key press and release** (P1)
- Where: keypad keys and ✓.
- Trigger: `pointerdown` presses the key; `pointerup` or `pointercancel`
  releases it.
- What moves (owner, 2026-12-25): on press, the digit or glyph grows to
  `scale(1.35)` (✓ also goes to `--accent-pressed`), with no fill. On
  release it springs back to 1. A typed digit also makes the whole amount in
  the tile settle from `scale(1.09)`.
- Timing: press uses `--dur-press` `--ease-out`, held at least 90ms. Release
  uses `--spring-pop`. The amount settles over 260ms, ease-out.
- RM: a fill tint only, with no scale; the amount does not move.
- Technique: a CSS `transition` on the key's face (never the key, whose box
  is the hit area) keyed off a `data-pressed` attribute, which
  the existing `pointerdown` handler already sets. The digit is applied in
  the same handler, before any style change. The amount uses one WAAPI
  transform, cancelled by the next digit.
- Cost: compositor only.
- Risk: none. The digit reaches the tile in the same frame as the press.

**T2. Chip press** (P1)
- Where: tag chips and Edit Tags.
- Trigger: a press.
- What moves (owner, 2026-12-25): the chip grows to `scale(1.09)`, like the
  keypad digits, and springs back with `--spring-pop`. A quick tap is held
  for 110ms so it shows; a scroll lets go at once.
- RM: a `--fill` overlay only.
- Technique: CSS, as in T1.
- Cost: compositor only.
- Risk: the strip clips at 4px above and below a chip; 1.09 needs under 2px.
  Do not animate the chip's `width`.

**T3. Chip select** (P1)
- Where: chips, with `submitOnTag` off.
- What moves: a `scale` of 1 → 1.06 → 1 using `--spring-pop`, while the fill
  and inset border change at once.
- RM: no scale.
- Technique: a CSS `@keyframes` animation (existing `tx-pop`) retimed to
  `--spring-pop-dur`. A `linear()` spring cannot drive a there-and-back
  pulse, so the curve lives in the keyframes: an ease-out swell to 1.06 at
  30%, a dip to 0.995 at 62%, then a settle.

**T4. Save moment** (P1). This is the signature moment.
- Trigger: the save is accepted (the in-memory store is updated). It does
  not wait for IndexedDB, as now.
- What moves:
  - The tile "gulps" (owner, 2026-12-25): `scale` 1 → 0.94 → 1.02 → 1 over
    520ms. Skipped if the next amount is already being typed.
  - The old numeral shrinks to 0.7 and fades over `--dur-fast` `--ease-in`.
  - "₹0" rises from 8px below with `--spring-pop` after a 150ms delay.
  - The tile label swaps to "✓ Saved", slides 6px, and holds for 900ms.
  - The saving chip's fill flashes to `--accent-tint` and back over
    `--dur-base`.
  - The header figure rolls (moment T5).
- RM: the numeral crossfades over `--dur-fade` and the label swaps with a
  fade; the tile stays still.
- Technique: the existing CSS classes, and one WAAPI transform for the gulp.
  A key press during the reset cancels it, removes the classes and shows the new digit in that same frame. This
  already happens; keep it.
- Cost: compositor only.
- Risk: the delayed "₹0" must use `animation-fill-mode: backwards`, so it is
  invisible during its delay rather than visible at its end position.

**T5. Header figure roll** (P1)
- Where: the Transactions header ("₹12,340 under budget this month").
- Trigger: a save, an edit that changes this month, or the first fill after
  the skeleton. The first fill is not a roll: it stays the opacity swap
  already specified.
- What moves: only the digit slots that changed roll vertically.
  - If the value rose, the digits roll up: the new digit enters from below
    and the old one leaves upward (the convention of SwiftUI's
    `numericText`). If it fell, they roll down.
  - Travel is 0.6em with opacity 0 → 1, using `--spring-soft`.
  - The rightmost changed digit leads, and each slot further left starts
    `--stagger` later (at most 6 slots).
  - If the character count changes (₹10,050 → ₹9,870), the new width
    applies at once and the digits roll inside it. The words after the
    figure jump horizontally, as they do today; the line is left-aligned
    and only the fixed ⋯ sits after it.
  - If "under" flips to "over", the word crossfades over `--dur-fade`.
- RM: the whole figure crossfades over `--dur-fade`.
- Technique: `rollNumber(el, from, to)` in `motion.ts` (§4.1).
- Cost: WAAPI on about 10 spans, compositor only.
- Risk: VoiceOver must read the final value only. Put
  `aria-hidden="true"` on the animated spans and the full text on a
  visually hidden sibling.

**T6. Income / expense flip** (existing, P1 retune)
- What moves: the background and numeral colours crossfade over
  `--dur-base` `--ease-in-out`. The label slides 6px.
- RM: a fade.
- Nothing else changes.

**T7. Wide: new row in Today list** (P1, wide only)
- What moves: the new row enters from `translateY(-8px)` with opacity 0
  using `--spring-soft`. Rows below are moved by FLIP, from their old offset
  to 0 using `--spring-soft`.
- RM: the new row fades in over `--dur-fade` and the others jump.
- Technique: WAAPI FLIP in `useLayoutEffect`. Measure the top of the visible
  rows before the commit and after it, then animate the delta (the
  `flipList` helper).
- Cost: compositor only.
- Risk: limit FLIP to visible rows (at most 20).

**T8. Long-press ⌫ clear** (P2)
- What moves: the tile digits roll out as in T4, but downward and without
  "✓ Saved".
- RM: a fade.
- Technique: CSS classes.

### 3.2 Navigation

**N1. Tab switch, phone** (P1)
- Trigger: a tab tap. The screen changes in the same frame.
- What moves:
  - The pill slides with `--spring-soft` (transform; existing).
  - The incoming screen's content fades in (0 → 1) over `--dur-enter`
    `--ease-out`, while moving `translateX(±12px) → 0` with `--spring-soft`.
    The sign follows the direction from the old tab index to the new one.
  - The outgoing screen is not animated. It unmounts at once, so two
    screens never exist together and none of the extra cost of a cross-fade
    applies.
  - **Into Transactions** there is opacity only, from 0.6 to 1 over 120ms.
    No transform, so the keypad is under the thumb on the first frame and
    keys work at once (opacity does not affect hit testing).
  - The active icon pops: `scale(.86) → 1` with `--spring-snappy`.
- RM: the pill jumps and content fades over `--dur-fade`. Into Transactions
  there is no animation.
- Technique: WAAPI on the screen's root element in `useLayoutEffect`,
  keyed on the tab. If a lazy screen shows its Suspense fallback first, the
  animation runs when the real screen mounts. It runs once, never twice.
- Cost: compositor only.
- Risk: low.
- Why not the View Transitions API: see §5.

**N2. Sidebar selection, wide** (P2)
- What moves: the selected fill (`--accent-tint`) is one absolutely placed
  element. It slides vertically between items with `--spring-soft`, like the
  pill. Content enters as in N1, but with `translateY(6px)` in place of X.
- RM: the fill jumps.
- Technique: CSS transform.

**N3. Large title collapse** (P1, a refinement of the existing behaviour)
- The large title still scrolls away with the content.
- The compact bar's glass fades in over `--dur-fade`. The inline title fades
  and rises 4px using `--spring-soft`, as it crosses the sentinel.
- RM: a fade only (as now).
- Technique: CSS on a class that the existing IntersectionObserver sets.
- Cost: opacity on the bar.
- Risk: never animate `backdrop-filter`. Toggle the bar's opacity with the
  glass applied all the time, or crossfade a glass layer.

**N4. Large title pull stretch** (P2)
- What moves: when the user pulls down past the top (iOS rubber-band,
  `scrollTop < 0`), the large title scales up to 1.06 from its left edge in
  proportion to the pull, which is iOS's own behaviour.
- RM: none.
- Technique: a `scroll` listener batched by rAF, writing a transform. It
  sits in the large title's own scroll handler.
- Cost: one transform per frame while pulling.

**N5. Tab bar compact** (removed 2026-12-24)
- The tab bar keeps its height and labels while scrolling (decisions.md #20),
  so there is no compacting animation.

**N6. Push and pop a page in Settings** (P1; owner, 2026-12-24)
- Where: a chevron row in Settings (Expense Tags, Income Tags, Device
  Diagnostics) pushes; "‹ Settings", Escape or tapping the Settings tab
  again pops (design.md §8.16).
- What moves:
  - Push: the page slides in from the trailing edge,
    `translateX(100%) → 0`; the root moves `0 → translateX(−30%)` beneath
    it and a dim over it fades in (black 10%, dark 35%). All three on
    `--spring-sheet` over `--spring-sheet-dur` (no overshoot: nothing
    sideways bounces). The page casts a soft leading-edge shadow while it
    moves.
  - Pop: the same in reverse, on the same spring (the root is arriving, so
    it is not an exit).
  - Interruptible: a pop during the push turns it round from where each
    layer is at that moment.
  - The tab bar does not move.
- RM: the page crossfades in or out over `--dur-fade` (linear) and the root
  stays where it is.
- Technique: WAAPI with `fill: forwards` on the two frozen layers and the
  dim, cancelled once the next state is committed (both layers are fixed
  for the move, so only `transform` and `opacity` change). Focus moves to
  the page's title as the push starts, and back to the row once the pop is
  done.
- Cost: compositor only.

**N7. Interactive pop (edge swipe)** (P1)
- Trigger: a horizontal drag from within 24px of the leading edge of a
  pushed page.
- What moves: the page follows the finger 1:1; the root goes from −30% to 0
  in proportion and its dim thins with it. On release: past a third of the
  width, or a rightward flick over 500px/s (and not a leftward flick), it
  completes; otherwise it returns. Either way a JS spring (`springTo`,
  §4.2, the `--spring-sheet` response and ζ) carries on at the release
  velocity, as a released sheet does (S2).
- RM: dragging still follows the finger (direct manipulation); the release
  completes or returns at once, with no spring.
- Technique: touch events on the page layer (`touchmove` non-passive, as
  the sheet's content drag); the layer is `touch-action: pan-y`, so a
  sideways move stays cancelable. Velocity from the last 100ms of samples.
- Risk: iOS can have a system back swipe of its own from the same edge: in
  a Safari tab, and in a Home Screen web app once it has session history
  (for example after opening `diag.html` and coming back). Then the system's
  swipe may take the gesture, or both may act. Unverified; see the device
  checks in verification.md (pushed pages).
- Robustness: only the finger that started the swipe moves the page
  (`Touch.identifier`; a second finger changes nothing). Its end is heard on
  the document; the end of a touch whose node was removed mid-swipe never
  arrives, so the next touch anywhere settles the swipe, and Escape or the
  Settings tab pop it. A `touchcancel` (the system took the touch) always
  springs back, never completes the pop. A pop asked for during the swipe
  takes over from where the layers are; under RM it fades from there. A
  name being edited is blurred (so committed) before the layers freeze; the
  blur starts the keyboard's dismissal, and whether the layers freeze at
  the page's own offset with the keyboard up is device check 14.

### 3.3 Sheets, banners, popovers

**S1. Sheet present** (P1)
- What moves:
  - The panel moves `translateY(full) → detent` with `--spring-sheet` over
    `--spring-sheet-dur`.
  - The scrim's opacity goes 0 → 1 over `--dur-base` `--ease-out`.
  - The page behind does not scale: a "card stack" effect would mean
    re-rasterising the whole screen.
- RM: the panel sits at its detent and fades in with the scrim over
  `--dur-fade` (as now).
- Technique: CSS transition, as now; only the curve and duration tokens
  change.

**S2. Sheet drag, snap and dismiss** (P1)
- What moves:
  - During the drag, the panel follows the finger 1:1, with a 0.3×
    rubber-band above the full detent (as now). The scrim opacity tracks the
    position: `1 − progress × 0.6` between the lowest detent and the bottom
    of the screen.
  - On release, `settle()` picks the target (as now). The panel then moves
    with a **JS spring with the release velocity** (`springTo` in §4.2,
    using the `--spring-sheet` response and ζ). A flick therefore carries
    on smoothly instead of restarting from rest.
  - Dismiss uses the same spring, aimed at off-screen. It counts as done at
    95% and then unmounts. The scrim fades over `--dur-fast`.
- RM: the panel snaps with no motion; dismiss is a fade over `--dur-fade`.
  Dragging still follows the finger, because that is direct manipulation,
  not animation.
- Technique: rAF that writes `transform` only, and is cancelled by a new
  `pointerdown`. A grab in mid-spring starts from the current value (as
  now, but read from the spring state instead of `getComputedStyle`).
- Cost: one transform per frame.
- Risk: medium, because this replaces the CSS transition on release. Keep
  `sheetMath.settle` unchanged and unit-test `springStep` with a fixed `dt`.

**S3. Wide dialog** (existing, P1 retune)
- What moves: `scale(.96) → 1` and opacity, with `--spring-sheet`. The exit
  is `--dur-fast` `--ease-in`.
- RM: a fade.

**S4. Undo banner** (P1)
- What moves:
  - In: it rises 16px and fades in, using `--spring-pop`, over a 7%
    overshoot travel of 16px.
  - Out: after 5s, on a swipe down, or on Undo. It moves down 12px and
    fades over `--dur-fast` `--ease-in`.
  - A swipe down follows the finger, then dismisses.
- RM: a fade.
- Technique: `@starting-style` (Safari 17.5+) or WAAPI.
- Cost: the banner is glass, so animate only its opacity and transform.
  Never animate its blur.

**S5. Popovers** (existing, P1 retune)
- What moves: from the anchor, `scale(.96) + opacity` with
  `--spring-snappy`. The exit is `--dur-fast`.
- RM: a fade.

### 3.4 Insights

**I1. Period selector thumb** (P1)
- What moves: the thumb slides with `--spring-soft` (transform). The
  selected label's weight change is instant, because a weight change would
  re-wrap.
- While a finger presses the thumb, it scales to .96 with `--dur-press`. It
  is also draggable along the track; on release it snaps to the nearest
  segment with a velocity spring (P2).
- RM: the thumb jumps.
- Technique: CSS transform `translateX(index × 100%)`.

**I2. Headline numbers roll** (P1)
- Where: the summary cards' headlines (Budget, Spending, Income, Savings),
  highlight figures, and tag cards' "so far".
- Trigger: a period change, or a data change while the screen is visible.
- What moves: the changed digits roll (`rollNumber`, as in T5). Cards
  stagger by `--stagger` in reading order, up to 8 figures.
- The sentence under each headline crossfades over `--dur-fade` and never
  rolls, because rolling prose does not read.
- The arrow icon rotates between up and down with `--spring-snappy`
  (rotate 180°, or to 90° for flat).
- RM: crossfades only.
- Technique: `rollNumber`.
- Cost: compositor only, about 60 spans.
- Risk: when an Insights figure changes from one tag to another (Biggest
  Jump changes tag), crossfade the whole row instead of rolling.

**I3. Card expand and collapse** (P1)
- What moves:
  - The card's body animates `grid-template-rows: 0fr → 1fr` over
    `--spring-soft-dur` with `--spring-soft`. Collapse uses `--dur-fast`
    `--ease-in`.
  - The body's content fades in over `--dur-fade`, starting 60ms in, and
    out at once on collapse.
  - The chevron rotates 90° with `--spring-snappy`.
  - The cards below move with the layout.
- RM: no height animation. The content fades in over `--dur-fade`.
- Technique: CSS only. Safari has animated `grid-template-rows` since 16.
- Cost: layout runs every frame for about 450ms. This is acceptable for
  Insights, which has one expanding card at a time and no glass over the
  moving area except the tab bar. On a device, if it drops frames with 12
  or more cards, switch to WAAPI `height` from measured values.
  `interpolate-size` and `calc-size()` are Chromium only, so they are not
  usable.

**I4. Chart bars grow on expand** (P1)
- What moves: each bar rises from the baseline (`translateY(100%) → 0`
  inside its slot) with `--spring-soft`, staggered by `--stagger` from left
  to right, after a 60ms delay once the body opens. The average line fades
  in last. The projection tip rises with its bar.
- RM: the chart fades in over `--dur-fade`.
- Technique: each bar is a full-height rounded `rect` (or a `div`) inside a
  clipped slot, and its height is shown by `translateY((1 − v) × H)`. This
  keeps the rounded top corners true, where `scaleY` would squash them. It
  is all transform; there is no geometry animation.
- Cost: compositor only for HTML bars. SVG `rect` transforms repaint the
  160px SVG each frame, which is cheap at 12 bars.

**I5. Chart morph between periods** (P1)
- What moves: when the period changes with a card open, each bar slot moves
  from its old translate to its new one with `--spring-soft`. The average
  line glides with the same spring. Axis labels crossfade over `--dur-fade`.
  - If the bar count changes (window width differs by period), bars that
    remain morph, and new bars grow as in I4.
  - Under-or-over budget bars that flip side cross zero smoothly, because
    the transform passes through 0.
- RM: bars and labels crossfade over `--dur-fade`.
- Technique: CSS transition on transform. The bars keep stable keys by slot
  index from the right, so the current period is always the last slot.

**I6. Drag highlight follow** (P1)
- What moves:
  - While scrubbing, the highlighted bar is at full opacity and the others
    dim to .4 over `--dur-press`.
  - The value bubble glides horizontally to the new bar with
    `--spring-snappy`, rather than jumping. Its text changes at once.
  - On release, the others return to 1 over `--dur-fast` and the bubble
    fades out.
- RM: the bubble jumps. Dimming is a fade, so it stays.
- Technique: CSS transform on the bubble and opacity on the bars. Pointer
  events are throttled by rAF.
- Cost: compositor only.
- Risk: the bubble must never lag the finger by more than one bar. At the
  `snappy` response this holds below about 8 bars per 100ms.

### 3.5 History

**H1. Delete row collapse** (P1)
- Trigger: Delete in the Edit Transaction sheet (one-off).
- Sequence:
  1. The sheet dismisses (S2).
  2. About 120ms later, while the sheet is still leaving, the row fades and
     moves `translateX(-8px)` over `--dur-fast`, while its height collapses
     to 0 over `--dur-base` `--ease-in-out`.
  3. The card header totals roll (H3).
  4. The Undo banner rises (S4).
- RM: the row fades out over `--dur-fade` and then disappears; the list
  closes up instantly.
- Technique: the data change commits first. History keeps a "leaving" ghost
  of the row at its old index for 240ms and animates it with WAAPI
  (`height` from its measured value to 0, plus opacity). The virtualiser
  must read the ghost's live height. Either it measures with
  ResizeObserver, or it treats the ghost as a fixed item that is removed on
  `finished`.
- Cost: layout for 240ms in a virtualised list of about 30 mounted rows.
  This is acceptable. Do not FLIP: a card's background would end short of
  its own rows during the animation.

**H2. Undo restore** (P1)
- What moves: the row re-enters at its index. Its height expands from 0
  over `--dur-base` `--ease-out`, and it fades in. It then flashes
  `--accent-tint` and back over 600ms, so the eye finds it. The totals roll
  back. The banner leaves.
- If the row is off-screen, scroll it into view first. The scroll is smooth
  unless reduced motion is on.
- RM: a fade-in plus the tint flash. The flash is opacity on an overlay, so
  it is not motion.
- Technique: the same as H1, in reverse.

**H3. Card totals roll** (P1)
- What moves: `rollNumber` on the "+₹X / −₹Y" header totals when data
  changes: delete, undo, edit or save.
- It does not run when scrolling brings a card into view, or when the
  period or filter changes, because those are new content.
- RM: a crossfade.

**H4. List insertions** (P2)
- Trigger: an entry added while History is visible (wide layout, or a
  restore).
- What moves: the new row grows in as in H2, without the flash.
- Batch changes (restore, import) never animate. Only one or two rows
  animate.

**H5. Filter, period or group change** (P1, deliberately small)
- What moves: the list content crossfades, opacity 0 → 1 over `--dur-fade`.
- No row-by-row motion, because thousands of rows are virtualised.
- RM: the same fade.

**H6. Group by Tag and Repeating expand** (P1)
- The same as I3: `grid-template-rows` with a rotating chevron.

### 3.6 App-wide

**A1. Theme switch cross-fade** (P2)
- Where: Settings → Appearance (System / Light / Dark, and the colour themes).
- What moves: the whole page crossfades from the old theme to the new over
  240ms `--ease-in-out`.
- RM: none, an instant switch. A full-screen crossfade is a large change
  even without movement.
- Technique: `document.startViewTransition(() => applyTheme(…))` where
  supported, which is Safari 18+. Use the default root crossfade, retimed in
  `::view-transition-old/new(root)`. Without the API, the switch is
  instant. Glass in the snapshot is flattened for 240ms, which is fine.
- Cost: one snapshot.
- Risk: during the transition the snapshot overlay takes taps. 240ms in
  Settings is acceptable. The system-scheme change (not user-initiated) is
  never animated.

**A2. Glass depth** (P2)
- A static specular top edge on the tab bar, banner and popovers: a 1px
  inset highlight plus a soft linear gradient overlay (white 8–12% at the
  top to 0 at 40%) in a `::before`. In dark mode it is at 6%.
- The tab bar pill gets the same inner highlight, so it reads as a lens on
  the glass. Nothing moves.
- RM: n/a. Under reduced transparency it is removed with the glass.
- Cost: one static gradient; no extra backdrop.

**A3. Scroll-linked tab bar tint** (P3)
- What moves: as content scrolls under it, the bar's tint layer moves from
  0 to `--glass-bg` alpha +0.08, through `animation-timeline: scroll()`
  (Safari 26+, inside `@supports`) on a `::before` overlay's opacity.
- Never on `backdrop-filter`.
- Device check: confirm there is no cost when combined with the blur.

**A4. First-run entrance** (P2)
- Where: the first-run screen only.
- What moves: the mark, the title, the "Start Fresh" and "Import from
  Nudget" buttons, and the footnote rise 12px and fade in, using
  `--spring-soft`, staggered by 50ms. That is a deliberate, slower stagger
  for a one-time moment. The mark goes from `scale(.9)` to 1 with
  `--spring-pop`.
- When first run completes, Transactions appears with no animation, because
  it is the launch screen from then on.
- RM: a single fade over `--dur-fade`.
- Technique: CSS `@keyframes` with `animation-delay: calc(var(--i) *
  50ms)`.

**A5. Chip-row overscroll stretch** (P3, probably never)
- iOS already rubber-bands a horizontal scroller with
  `overscroll-behavior-x: contain`. A fake stretch would fight the native
  one and cost a scroll listener on Transactions, so rely on the native
  bounce.

**A6. Skeleton to value** (existing)
- An opacity swap only. It is never a shimmer: a shimmer is an idle loop
  (principle 1).

## 4. Implementation notes

### 4.1 `rollNumber(el, from, to)`

- Render the formatted string (`formatINR`) as one `<span>` per character
  inside a `display: inline-flex` wrapper with `overflow: clip` vertically.
  Use `overflow: clip`, not `hidden`, so that horizontal overflow stays
  visible.
- Align the characters from the right. For each index where the old and new
  characters differ:
  1. Insert an absolutely positioned copy of the old character, and animate
     it to `translateY(∓0.6em)` and opacity 0 over `--dur-fast`
     `--ease-out`. Ease-out, not the usual exit curve: the old glyph has to
     clear the slot early, or the two glyphs sit on top of each other at
     similar strength and the figure is unreadable mid-roll. At rest the
     copy is invisible, so a finished roll holds no animation.
  2. Animate the new character from `translateY(±0.6em)` and opacity 0 with
     `--spring-soft`.
  3. Read the easing and duration once from computed style. WAAPI accepts
     `linear()` strings in Safari 17.2+.
- Delay = rank from the right × `--stagger`.
- On a new call, call `finish()` on the running animations, so a rapid
  second save rolls from the newest value.
- About 450 bytes gzipped.

### 4.2 `springTo(el, from, to, v0, {response, damping, onUpdate, onDone})`

- A semi-implicit Euler integration of the spring in rAF, with
  `dt = min(1/30, elapsed)`.
- The stiffness k is (2π / response)², and c = 2ζ√k.
- It stops when |x − to| < 0.5px and |v| < 5px/s.
- It returns `cancel()`.
- Velocity comes from the last 80ms of pointer samples, as in Sheet.tsx.
- About 350 bytes gzipped.

### 4.3 Budget

| Item | Ships in | gz |
| --- | --- | --- |
| Tokens + CSS for T1–T6, N1, N3, S1–S5 | main CSS | about 1.2 KB |
| `rollNumber`, `reducedMotion`, `enterScreen` | main JS | about 0.8 KB |
| `springTo` | Sheet chunk (already lazy) | about 0.35 KB |
| `flipList` (wide Today list) | main JS | about 0.3 KB |
| Chart, expand and History CSS and JS | Insights and History chunks | about 1.5 KB |

The initial JS added is about 1.1 KB gz, against a ≤3 KB target. The main JS
bundle is 86.8 KB gz today, against a 150 KB budget.

### 4.4 Rules

- Animate through refs (WAAPI or class toggles), never through React state
  per frame.
- `will-change: transform` goes only on elements that are animating right
  now: sheet panels while open, the tab pill, and the thumb. Remove it
  elsewhere, because each one costs a layer.
- Every JS animation is cancelled on unmount, and is `finish()`ed when a
  newer one targets the same element.
- No `transition: all`. List the properties.
- No animation runs on `visibilitychange` or app resume. If a figure
  changed while the app was hidden, it updates without rolling.

## 5. Browser support relied on

These were checked on 2026-12-23. The target is current Safari (26.x) on
iOS and macOS, plus Chrome on macOS.

| Feature | Safari | Notes |
| --- | --- | --- |
| CSS `linear()` easing | 17.2 (iOS 17.2) | A bug where accelerated (transform and opacity) animations ignored `linear()` points was fixed in Jan 2024 (WebKit 266848). Chrome 113, Firefox 112. |
| View Transitions, same-document | 18.0 | `startViewTransition`, `view-transition-name`. |
| View Transition classes and types, cross-document | 18.2 | Not needed for P1. |
| Scroll-driven animations (`animation-timeline`) | 26.0 | P3 only, inside `@supports`. |
| `@starting-style` | 17.5 | Banner and popover entry. |
| Animating `grid-template-rows` | 16.0 | Expand and collapse. |
| WAAPI (`Element.animate`, `finished`, `getAnimations`) | 13.1 / 14 | Used for rolls, FLIP and enters. |
| `interpolate-size` / `calc-size()` | Not in Safari | Do not use. |
| Vibration / haptics | None | See verification.md §5. No haptics. |

**Why tab switching does not use View Transitions** (decided):

- The transition captures a snapshot. The pseudo-element overlay sits over
  the page and takes hit testing for the transition's whole length, which
  would swallow the first key press after switching to Transactions.
  `::view-transition { pointer-events: none }` is reported to work in
  Chromium but is unverified in WebKit.
- The update callback must flush React synchronously (`flushSync`), and
  lazy screens would snapshot their Suspense fallback.
- Glass is flattened in the snapshot.
- Animating the incoming screen alone with WAAPI looks the same for a
  one-sided fade and slide, and has none of these costs.
- View Transitions are kept for the theme crossfade (A1), and possibly a P3
  shared-element moment (a tag card opening History filtered by that tag).

Sources:

- https://webkit.org/blog/15865/webkit-features-in-safari-18-0/
- https://webkit.org/blog/16301/webkit-features-in-safari-18-2/
- https://webkit.org/blog/17333/webkit-features-in-safari-26-0/
- https://caniuse.com/mdn-css_types_easing-function_linear-function
- https://bugs.webkit.org/show_bug.cgi?id=266848

**Device checks** (add these to `diag.html`):

1. Measure the FPS of I3 with 15 tag cards.
2. Measure the FPS of the sheet release spring while the tab bar blur shows
   behind the scrim.
3. Confirm that a key press 50ms after a tab switch into Transactions
   registers.
4. Theme crossfade: is there a tap-through or a stall in standalone mode?

## 6. What not to animate

- **The Transactions screen at launch or resume.** No entrance, no
  skeleton shimmer, no header roll on the first fill, no chips sliding in.
- **Typed digits, one by one.** They appear instantly: no fade, slide or
  roll per digit, which would make fast typing look laggy. The amount as a
  whole may swell (T1).
- **Layout on Transactions.** No size, position or reflow animation of the
  tile, memo, chips or keypad, ever. A mode flip turns the tile over in
  place (design.md §8.5); nothing else moves.
- **Anything because time passed.** No idle loops, pulses, auto-carousels or
  attention-seeking badges. The backup dot appears without animation.
- **Rows arriving through scrolling.** No reveal-on-scroll or scroll-linked
  parallax in lists.
- **Bulk changes.** Import, restore, merge, filter or period switches in
  History, and long lists: these crossfade at most.
- **`backdrop-filter`.** Do not animate its blur radius or saturation, and
  do not animate the size of a blurred element (the tab bar's height is the
  one existing exception).
- **Money changing colour by animation alone.** Meaning is never carried
  only by motion or colour.
- **Haptics and sound.** There are none.
- **Celebrations.** No confetti, streaks or bounce-ins (the brief rules out
  confetti).
- **System-initiated theme changes, Dynamic Type changes and resizes.**
  These apply instantly.
- **Focus rings.** They appear instantly.
