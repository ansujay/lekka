# Lekka — implementation brief

Lekka is a personal expense and income tracker, built as an installable web
app. It replaces an iOS app (Nudget) that its owner has used daily since 2020
and that is no longer updated. This brief is the full specification agreed
with the owner. Read all of it before writing code.

There is one user. The bar is taste, usability and speed, not feature count.

## 1. Ground rules

- **Entering an expense is the most frequent operation and must be the
  fastest thing in the app.** Typical use is: open the app, type an amount,
  tap a tag, close the app, several times a day. Every design and engineering
  trade-off defers to this. Section 7.1 sets the concrete requirements.
- **Match the functionality, not the look.** Lekka has its own name, visual
  design and wording. Do not copy Nudget's branding, artwork or colours.
- **This repository is public** (GitHub Pages on a free account). Never commit
  real financial data, real exports, backups, or anything derived from them.
  All fixtures are synthetic. `.gitignore` already blocks the obvious files.
- **No server, no analytics, no network calls with user data.** The hosted
  site is static files only. All data stays in the browser on each device.
- **Decisions in this brief are settled.** If one looks wrong once you are in
  the code, raise it with the owner; do not silently change it.
- **Section 13 lists facts to verify before relying on them.** Do that first.

## 2. Scope

In scope:

- Quick entry of expenses and incomes, one-off or repeating
- Tags (categories) with emoji, reorder, rename, archive
- History with period, grouping and repeating/non-repeating filters, search
- Insights with projections, averages and bar charts
- Backup, restore with merge, CSV export
- One-time import of the owner's Nudget export
- Installable, offline-capable, light and dark, phone and laptop layouts

Out of scope for the first version (do not build, but do not block):

- Sync through an iCloud folder, or any native shell
- Home Screen widgets, notifications
- Multiple currencies
- App lock, decimal entry, confetti, alternate app icons

## 3. Platform and stack

- **React + TypeScript (strict) + Vite**, built to static files.
- **Installable web app**: manifest, service worker (precache the app shell,
  offline-first), `display: standalone`.
- **Hosting**: GitHub Pages, deployed by a GitHub Actions workflow on push to
  `main`. The site is served from a sub-path (`/lekka/`); set Vite `base` and
  the service worker scope accordingly.
- **Storage**: IndexedDB. The whole dataset is small (about 5,500 entries
  after import, growing by roughly 1,000 a year), so load it into memory at
  start and compute views with memoised selectors.
- **Charts**: hand-written SVG. They are simple bar charts; no chart library.
- **Dependencies**: keep them few. Verify each package exists and is
  maintained, pin exact versions, commit the lock file, run `npm audit`.
- **Code standards**: no `any`, no `innerHTML`/`dangerouslySetInnerHTML` with
  data, no `eval`. Add a Content-Security-Policy meta tag that disallows
  remote scripts and connections. Conventional Commits; feature branches after
  the initial scaffold.
- **Target browsers**: current Safari on iOS (installed to the Home Screen)
  and current Safari and Chrome on macOS. iPhone Home Screen use is primary.

## 4. Design direction

The owner's complaint about the old app is that it feels dated. Lekka should
look current on today's iOS and at home on a Mac.

- **Phone navigation**: a floating, capsule-shaped tab bar inset from the
  screen edges, translucent with background blur, above the home indicator.
  Content scrolls beneath it. It shrinks out of the way on scroll down.
- **Wide screens**: the same four destinations in a sidebar. Do not stretch
  the phone layout. The Transactions screen should use the extra width, for
  example entry on one side and today's entries on the other.
- **Tabs**: Transactions, Insights, History, Settings.
- **Material**: build the translucent "glass" surface as one shared style so
  it can be tuned in one place. A web app cannot reproduce the system's real
  refraction; aim for modern and native-adjacent, not pixel-identical.
- **Sheets**: bottom sheets with rounded corners and a grabber, snapping to
  half and full height, dismissible by drag. On wide screens use a centred
  dialog or popover.
- **Titles**: large titles that collapse on scroll.
- **Type**: system font stack (`-apple-system`, `system-ui`). Tabular figures
  for amounts.
- **Colour**: light and dark themes following the system by default, with a
  manual override. Semantic colours for expense, income, under budget and
  over budget. Do not rely on colour alone to convey meaning.
- **Motion**: quick and physical. Respect `prefers-reduced-motion`.
- **Touch**: targets at least 44pt, `touch-action: manipulation` on the
  keypad, no text selection on controls, inputs at 16px or larger so iOS does
  not zoom, safe-area insets everywhere (`viewport-fit=cover`).
- **Keyboard (laptop)**: digits type into the amount, Enter saves, Escape
  closes sheets, and tags are reachable without the mouse.
- **Money format**: `₹` with Indian digit grouping (`₹5,48,622`), via
  `Intl.NumberFormat('en-IN')`. Whole rupees are displayed everywhere.

## 5. Data model

All amounts are integers in minor units (paise). Never use floats for money.
Dates are local calendar dates (`YYYY-MM-DD`), not timestamps; "today" is the
device's local date.

```
Tag      { id, name, emoji?, kind: 'expense' | 'income', order,
           archivedAt?, updatedAt, deletedAt? }

Entry    { id, kind, tagId, amountMinor, date, createdAt, memo?,
           savingsPct?,            // income only, 0–100, default 0
           updatedAt, deletedAt? } // a one-off transaction

Series   { id, kind, tagId, amountMinor, memo?,
           frequency: 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly',
           startDate, endDate?,    // inclusive; no endDate means ongoing
           savingsPct?,            // income only
           updatedAt, deletedAt? } // a repeating transaction

Settings { currencySymbol, theme: 'system' | 'light' | 'dark',
           submitOnTag: boolean,   // default true
           historyGrouping, historyView, lastBackupAt, deviceId }
```

- **Name and emoji are separate fields on a tag.** Entries and series refer
  to a tag by id, so renaming a tag or changing its emoji needs no rewrite.
- **A repeating transaction is one `Series` record.** Its per-period amounts
  are computed, never stored as rows.
- **Deletes are soft** (`deletedAt`), which gives undo and correct merging.
- **Every record carries `updatedAt`**; merging is last-write-wins per record
  by id (section 10).
- **Ids** come from `crypto.randomUUID()`.

Keep all of this, and the calculations in section 6, in a pure TypeScript
module with no React or storage imports, covered by unit tests.

## 6. Calculations

These rules were worked out from the old app's real figures and reproduce
them. They drive the Transactions header, Insights and History.

### 6.1 Periods

Six period types, all calendar-aligned:

| Key | Period | Per year |
| --- | --- | --- |
| D | Local day | 365 |
| W | Week, Monday start | 365/7 |
| 2W | Fortnight: fixed pairs of weeks counted from the first Monday-week of the year | 365/14 |
| M | Calendar month | 12 |
| 3M | Calendar quarter (Jan–Mar, Apr–Jun, …) | 4 |
| Y | Calendar year | 1 |

### 6.2 Spreading repeating items

How a repeating item counts toward a period depends on whether the period is
shorter than the item's repeat interval. Order of lengths: day < week <
fortnight < month < quarter < year.

**Period at least as long as the interval: count the actual occurrences.**
A monthly item in a month, quarter or year; a yearly item in a year; a weekly
item in a week or anything longer. The item contributes its full amount once
for each occurrence dated inside the period, including occurrences later in
the current period that are not yet due. A year therefore holds twelve
separate occurrences of a monthly item.

Occurrences fall on the series' start date and then every interval after it,
up to the end date. A monthly, quarterly or yearly item that started on the
29th–31st falls on the last day of shorter months.

**Period shorter than the interval: spread a proportional share.** A monthly
item in a day, week or fortnight; a yearly item in a month or quarter. This
keeps short periods comparable: a salary does not make one day hugely under
budget and the rest over.

```
share(series, periodType) =
    amount × occurrencesPerYear(series.frequency) / periodsPerYear(periodType)
```

`occurrencesPerYear`: daily 365, weekly 365/7, monthly 12, quarterly 4,
yearly 1. So a yearly ₹499 item contributes ₹41.58 to each month, and a
monthly ₹60,000 income gives a day a budget of 60,000 × 12 / 365 = ₹1,972.60.
If a series starts or ends inside such a period, multiply its share by the
fraction of that period's days on which it is active.

Keep full precision through the calculation and round only for display.

Below, "a series' contribution" to a period means whichever of these applies.

### 6.3 Figures for a period

- **Income** = contributions of all income series + one-off incomes dated in
  the period.
- **Budget (allotted)** = income after each item's savings split is removed
  (`amount × (100 − savingsPct) / 100`).
- **Spending** = contributions of all expense series + one-off expenses dated
  in the period. For the current period this already includes the whole
  period's repeating expenses, not a to-date portion.
- **Variable spending** = the one-off expenses only.
- **Under/over budget** = budget − spending.
- **Savings** = income − spending (the explicitly saved split plus whatever
  is unspent).

The Transactions header shows the month's under/over figure and must always
equal the Insights Budget card in M view.

### 6.4 Averages and projections

- **Average** of a measure = its mean over all previous complete periods of
  the same type, from the period containing the earliest record onward.
- **Projected spending** for the current period =
  spending so far + (average variable spending per period) × (fraction of the
  period still remaining, by the clock). It therefore moves through the day.
- **Per-tag projection** uses the same formula with that tag's figures.
- **Projected income** = income so far (no extrapolation).
- **Projected budget and savings** follow from projected income and spending.

Recompute time-dependent figures when the app regains focus and at least once
a minute while visible.

## 7. Screens

### 7.1 Transactions (entry)

The default tab, and the app always opens here in expense mode.

Speed of entry is the top requirement of the whole app:

- **An expense takes the amount digits plus one tap on a tag.** No extra
  taps, confirmations, focus steps or screens in between.
- **The keypad and tags are usable as soon as the screen paints**, within a
  second of launch. Do not wait for the full dataset, Insights figures or the
  service worker; only tags and settings are needed. If the header figure is
  not ready, show a placeholder of the same size and fill it in.
- **Nothing on this screen moves after first paint.** No layout shift, no
  late-arriving banners pushing the keypad, no prompts on launch. Backup
  reminders and similar notices appear elsewhere or wait until after a save.
- **Key presses register instantly and are never dropped**, including rapid
  typing and a tag tap immediately after the last digit.
- **The save is written durably before the tile resets**, but the write must
  not delay the next key press.
- **The app is ready for the next entry straight after a save**, so several
  expenses can be entered back to back.
- **The keypad and the first row of tags are within thumb reach** on a phone
  held in one hand.

Measure this in the Playwright suite (time from navigation to a saved entry)
and treat a regression as a bug.

- **Header**: "₹X under budget this month" or "₹X over budget this month",
  with a ⋯ button.
- **Amount tile**: large, showing the amount being typed, starting at ₹0.
  Tapping the tile flips between expense mode and income mode, with clearly
  different colours. Income mode labels the tile "Income" and, only when the
  savings split is above 0, shows "₹X after N% saved".
- **Memo**: optional single-line field under the tile.
- **Tag chips**: name and emoji, in tag order. Expense mode lays them out in
  two rows that scroll horizontally together; income mode uses one row. The
  last chip, with a dashed outline, is "Edit Tags". Archived tags are hidden.
- **Keypad**: custom buttons 0–9, backspace and a tick. No decimal key. Do
  not use the system keyboard for amounts.
- **Saving**: with `submitOnTag` on (default), tapping a tag saves at once.
  With it off, tapping a tag selects it and the tick saves. An amount of 0
  does not save.
- **After a save**: the tile resets to ₹0 with a brief animation, memo
  clears, date and repeat return to today and Never, and the screen stays put.
  No dialog or toast. The mode (expense or income) stays as it was.
- **⋯ sheet**: Date (default today, date only) and Repeat (Never, Daily,
  Weekly, Monthly, Quarterly, Yearly). In income mode it also has a "Budget"
  section above them with two boxes, Spending Money and Savings, showing the
  amount and percentage of each and letting the user adjust the split.
  Choosing a Repeat other than Never creates a `Series` starting on the
  chosen date with no end date.

### 7.2 Tags sheet

Opened from "Edit Tags"; manages the tags of the current mode.

- Field at the top to add a tag.
- Each row: emoji button (opens the system emoji keyboard, one emoji, may be
  empty), name (tap to rename), drag handle to reorder.
- **Archive, not delete**: removing a tag archives it. It disappears from the
  chips but past entries keep it and it still shows in History and Insights.
- **Archived section** at the bottom, collapsed, with Restore.
- **Permanent delete** is offered only for a tag with no entries or series.

### 7.3 Insights

- **Period selector**: D, W, 2W, M, 3M, Y. Everything below follows it,
  including wording ("by end of day / week / fortnight / month / quarter /
  year").
- **Four summary cards**: Budget, Spending, Income, Savings. Each has an
  icon with an arrow showing direction against the average, a headline figure
  and a sentence, for example: "You are projected to spend ₹X by end of
  month. Up from an average of ₹Y."
- **Three highlight cards**, each naming one expense tag:
  - Most Spendy: highest variable spending this period, with its share of
    variable spending.
  - Biggest Drop: largest fall against the tag's own average.
  - Biggest Jump: largest rise against the tag's own average.
  Use each tag's total for the period (repeating contributions included) for Drop
  and Jump.
- **One card per expense tag with activity**, in tag order: amount so far,
  projection, comparison with its average.
- **Tap a card to expand it in place** and show a bar chart; tap again to
  collapse. Cards expand independently.
- **Charts**: one bar per period of the selected type, as many recent periods
  as fit the width, no horizontal scrolling. Labels match the type: dates for
  D, week start dates for W and 2W, month initials for M, "Q4 '26" for 3M,
  the year for Y. With few periods, keep bars a sensible width; do not
  stretch them.
  - Budget chart: bar height is the under/over amount, coloured by which.
  - Other charts: a dashed line at the average; the current period's bar has
    a lighter tip showing the projection above the actual.
  - Dragging across the bars highlights one and shows its value.

### 7.4 History

- **Header**: title, a round filter button, the period selector and a search
  field (matches memo and tag name).
- **Filter menu**, two independent choices, remembered between launches:
  - Group by Date, or Group by Tag
  - View All, View Non-Recurring, or View Recurring
- **One card per period**, newest first, continuing back through all data.
  The title matches the period ("December", "Oct – Dec 2026", "2026"). The
  header shows income (+) and spending (−) totals for exactly the entries the
  current view includes, using the section 6 figures, so History and Insights
  always agree.
- **Group by Date**: date dividers, newest first, skipping empty days. Each
  row shows the tag's emoji and name, the memo on a second line if present,
  and the amount, coloured by expense or income.
- **Group by Tag**: one row per tag with its total and "N% of spending" or
  "N% of earnings" (percentages of the totals currently shown). Income tags
  first, then expense tags, each sorted by amount. A chevron expands the tag
  in place to list its entries (date, memo, amount). Several can be open.
- **Repeating items in History** follow the two cases of section 6.2, so the
  listed rows always add up to the card's totals:
  - *Period at least as long as the interval*: every occurrence is its own
    row, on its own date, at its full amount, marked as repeating. Do not
    combine them. In Y view a monthly item is twelve rows across the year; in
    M view it is one row on its day.
  - *Period shorter than the interval*: the series appears once in the card
    as its share for that period, showing the real amount and frequency on
    the second line (for example "₹499 yearly"). In Group by Date these share
    rows sit in a single collapsed "Repeating" row at the top of the card
    (count and total) that expands in place, so that D view is not buried
    under a share row for every monthly item.
- **Tap a row** to open Edit Transaction. No swipe actions.
- Virtualise the list; scrolling through years of data must stay smooth.

### 7.5 Edit Transaction

A sheet with Close and Save. One layout, four variants:

- **One-off**: Tag (with a clear button; tapping opens a tag picker), Memo,
  Date, Amount, Delete.
- **Repeating**: Tag, Memo, Start Date, End Date (default None), Repeats,
  Amount, Delete. This edits the series; there is no per-occurrence edit.
- **Income** variants add the Budget split (Spending Money and Savings).

Behaviour:

- A one-off cannot be turned into a repeating item here, nor the reverse.
- **Stopping a series** is done by setting End Date.
- **Changing amount or frequency on a series that started before today**
  asks: "All occurrences" or "From a date onward" (default today). The second
  sets the existing series' end date to the day before and creates a new
  series from that date with the new values, copying tag, memo and savings
  split. Tag and memo edits apply to the whole series without asking.
- **Delete (one-off)**: immediate, with an Undo banner for a few seconds.
- **Delete (series)**: asks for confirmation, explains that it removes the
  item from all past periods, and offers setting an End Date instead.
- **Close with unsaved changes** asks before discarding.

### 7.6 Settings

- **Data**: Back up now, Restore from backup, Export CSV, Import from Nudget,
  last-backup date, whether persistent storage is granted, the list of
  internal snapshots with Restore, and Delete all data (typed confirmation,
  offers a backup first).
- **Appearance**: theme (System, Light, Dark), currency symbol (default ₹).
- **Entry**: Submit expense when tagged (default on).
- **About**: version and build date.

## 8. Data safety

The owner's requirement: data must not be lost once the app is on the Home
Screen. A web app cannot guarantee that absolutely, so the design makes loss
unlikely and always recoverable.

- **Request persistent storage** (`navigator.storage.persist()`) on first
  launch and show the result in Settings.
- **Write every change immediately** in an IndexedDB transaction with strict
  durability. No deferred or batched saves for user edits.
- **App updates never touch data.** Any schema migration takes a snapshot
  first, is covered by tests against old-format fixtures, and must be
  reversible.
- **Internal snapshots**: one per day on which data changed, keeping the last
  30, stored compressed in a separate object store. These protect against
  bugs and mistaken bulk edits, not against the browser clearing storage.
- **Off-device backup is a first-class flow.** "Back up now" produces one
  JSON file and opens the share sheet (`navigator.share` with a file) so it
  can be saved to Files or iCloud Drive in a tap; fall back to a download.
  Show "last backed up N days ago" and prompt after 7 days or 50 new entries,
  whichever comes first.
- **First run always offers three choices**: Restore from backup, Import from
  Nudget, Start fresh. If the browser has cleared storage the app cannot tell,
  so the restore option must be prominent on every empty start.
- **Tell the user once, at install time**, what only a backup protects
  against: removing the Home Screen icon, losing or replacing the phone, and
  a change of the app's web address. Also that Safari and the installed app
  keep separate data on iOS.

## 9. Import from Nudget

A one-time import of two files the old app exports: an expenses file and an
incomes file. The rules below come from inspecting the owner's real export.
Write them as general rules; nothing may be keyed to particular memos, tags
or amounts.

### 9.1 File format

```
DATE, COST, TAG, MEMO                       (expenses header)
START DATE, AMOUNT, TAG, MEMO               (incomes header)
2026-03-14 08:21:35 +0000,280,Food ,
2026-02-28 18:30:00 +0000,2000,Home  ,Broadband
2026-02-28 18:30:00 +0000,41.583378904109589041095890410958904109,Fun ,Streaming
2026-03-02 11:05:10 +0000,1500,Gift ,Flowers, card and wrapping
```

- UTF-8. The header has spaces after commas; data rows do not.
- **Not valid CSV**: memos containing commas are not quoted. Split on the
  first three commas only; the rest is the memo.
- **Timestamps are UTC.** Convert to a local date in a timezone chosen in the
  import screen (default: the device's).
- **Tags** have had their emoji stripped, leaving trailing spaces and stray
  invisible characters (such as U+FE0F). Normalise to the trimmed name.
- **Amounts** are decimal strings, sometimes with around 40 decimal places.
  Parse without floating point and round to the paisa.
- There is no column marking repeating items and none for the savings split.

### 9.2 Rebuilding repeating series

The old app writes every repeating item as one row per month, stamped at
local midnight on the 1st, whatever its real due day or frequency. Yearly and
quarterly items are written as a monthly share.

- **Candidate rows**: time of day is exactly local midnight.
- **Group** candidates by kind, tag, memo and exact amount string. A group
  with rows in consecutive months is a series: start date is its first month,
  frequency monthly. A gap ends one series and starts another. A change of
  amount is naturally a new series.
- **End date**: none if the series reaches the newest month in the file;
  otherwise the last day of its last month.
- **A midnight row that does not repeat** stays a one-off entry.
- **Spread items**: a series whose exported amount has more than two decimal
  places was non-monthly. Pre-fill it as yearly with amount = monthly × 12,
  rounded to the rupee. Quarterly cannot be told apart from yearly, so the
  user corrects those in review.
- **Anything that fits none of these patterns** is imported as one-off
  entries and flagged in review.

### 9.3 Review before committing

Nothing is written until the user confirms a review screen showing:

- Counts of entries, series and tags found, and the date range.
- The detected series, active ones first, each with editable frequency,
  amount, start and end. Changing frequency rescales the amount (yearly ₹360
  to quarterly shows ₹90).
- The tags to be created, ordered by how often they are used, with an emoji
  pre-filled from a general table of common category names and editable.
- Monthly income and spending totals for the last several months, so the
  user can compare against the old app before committing.

Because a yearly item is spread across months, a correctly imported dataset
reproduces the old app's monthly totals whether that item is stored as yearly
or as its monthly equivalent. Use that as the acceptance test for the
importer.

The export loses each item's real due date: everything is stamped the 1st,
and a yearly item's due month is unknown. Imported series therefore start on
the 1st of their first month. The user can correct the due date of an active
series afterwards with "From a date onward" in Edit Transaction, which keeps
earlier history intact.

The import is committed in one transaction, after taking a snapshot. Running
it twice must not duplicate data: derive stable ids from row content, or
detect and refuse a repeat.

## 10. Backup, restore and export

- **Backup file**: `lekka-backup-YYYY-MM-DD.json` containing a schema
  version, export time, device id, and all tags, entries, series and settings,
  including soft-deleted records.
- **Restore** offers Merge (default) or Replace everything. Merge is
  last-write-wins per record by id using `updatedAt`; soft-deletes win over
  older edits. Moving a backup phone → laptop → phone must never duplicate or
  lose records. Take a snapshot before either.
- **CSV export**: two files, transactions (date, kind, amount, tag name,
  memo, repeating flag, frequency) and tags (name, emoji, kind, order,
  archived). Quote fields properly. Emoji is its own column.

## 11. Quality bar

- **Speed**: interactive entry screen within 1 second of a warm launch on a
  recent iPhone; every tap responds within 100 ms; 60 fps scrolling and
  animation. Keep the initial JavaScript small (target under 150 KB gzipped).
- **Offline**: every feature works with no network after first load.
- **Accessibility**: labelled controls for VoiceOver, sufficient contrast in
  both themes, text that respects the user's font size, reduced motion.
- **Tests**:
  - Unit tests for all of sections 5, 6, 9.2 and the merge in section 10,
    with a fixed clock injected (no dependence on the real date or time).
  - Synthetic import fixtures that reproduce every quirk in 9.1.
  - A small Playwright suite for the main flows: add expense, add repeating
    income, edit a series from a date onward, backup then merge-restore,
    import and review.
- **No real data in tests, screenshots, commit messages or issue text.**

## 12. Build order

Each phase ends deployed to GitHub Pages and usable on the phone.

1. **Scaffold**: Vite, strict TypeScript, lint, tests, CI, Pages deploy,
   installable empty shell with the tab bar and sidebar, both themes.
2. **Core module**: data model, periods, spreading, figures, averages,
   projections, merge. Fully unit-tested before any screen depends on it.
3. **Storage and safety**: IndexedDB layer, snapshots, backup and restore,
   first-run choices.
4. **Transactions and Tags**: entry in both modes, the ⋯ sheet, tag sheet.
5. **History and Edit Transaction**.
6. **Insights and charts**.
7. **Nudget import with review**. The owner will then import real data on
   their own device and compare monthly totals with the old app.
8. **Polish**: wide-screen layout, keyboard use, accessibility, performance,
   motion, CSV export.

## 13. Verify before relying on it

These were stated from memory during planning. Confirm each against current
documentation or on a real device before building on it, and tell the owner
if any is wrong.

- `navigator.storage.persist()` behaviour for a Home Screen web app on iOS,
  and whether installed web apps are exempt from Safari's clearing of script
  storage after seven days without use.
- `navigator.share` with a file from an installed web app on iOS, and that
  the share sheet offers "Save to Files".
- IndexedDB transaction durability options in Safari.
- `backdrop-filter` performance on the tab bar while content scrolls beneath.
- Haptics: iOS Safari has no vibration API. The old app gave a tick while
  dragging across chart bars; add this only if a reliable method exists.
- Storage is per origin, and all GitHub Pages project sites of one account
  share an origin. Name the database distinctly, and confirm what happens to
  an installed web app's data if the repository is renamed.
