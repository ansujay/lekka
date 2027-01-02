# Decisions

Clarifications to [BRIEF.md](../BRIEF.md) agreed with the owner on 2026-12-23.
They are settled: do not change them without asking the owner.

1. **Fortnights (2W).** Fortnights are fixed pairs of Monday-start weeks
   counted from the first Monday of the year. A year with 53 Monday-weeks ends
   with a one-week stub fortnight. Shares are pro-rated by its days
   (7/14 of a fortnight). Days before the first Monday of a year (for example
   1–3 Jan 2027) belong to the previous year's last fortnight.
2. **Shares use a fixed 365.** Shares use exactly the formula in the brief
   (§6.2). Leap days are not special-cased. Daily shares over a month need
   not add up to the exact monthly amount.
3. **Averages.**
   - An average covers every complete period of the type, starting with the
     period that holds the earliest record across all data. That first,
     partial period is included.
   - Per-tag averages use the same starting period.
   - With no complete previous period:
     - The comparison sentence is hidden.
     - The direction arrow is neutral.
     - The projection equals the actual figure (the variable average is
       treated as 0).
4. **Future-dated one-offs.** One-offs dated later in the current period
   count in "spending so far" and "income so far".
5. **Budget card.** The headline is the actual under/over figure, and the
   Transactions header always equals it. The sentence gives the projection.
   The icon shows the direction against the average.
6. **History search.** Card totals follow the search: they total only the
   entries that match.
7. **Import grouping.** Candidate rows are grouped by amount rounded to the
   paisa, not by the exact amount string. Exported spread amounts are not
   exact multiples (for example 41.5833789… is not 499/12).
8. **Import savings split.** The review screen offers an optional savings %
   per active income series. It defaults to 0 and can be skipped. One-off
   incomes get no field.
9. **Import tolerance.** Imported monthly totals may differ from the old app
   by up to ±₹1 because of rounding. Y view counts yearly items on their
   start anniversaries, which may differ from the old app in partial years.
10. **Merge.**
    - Records merge last-write-wins on `updatedAt`.
    - On equal `updatedAt`, a deleted record wins; otherwise the
      lexicographically higher serialised record wins, which is
      deterministic.
    - Settings are per device: Merge leaves them alone, and only Replace
      restores them.
    - A restore into a device with no data at all (the first-run screen, or
      after Delete all) has nothing to merge with, so it is carried out as a
      Replace and brings the backup's settings too. The device keeps its own
      device id. No Merge/Replace choice is shown there.
11. **Start fresh** seeds these tags, in this order, with emoji from the
    common-names table.
    - Expense: Food, Groceries, Home, Travel, Transport, Gift, Education,
      Family, Clothes, Entertainment, Utilities, Tax, Insurance, Investment,
      Health, EMI, Miscellaneous.
    - Income: Salary, Bonus, Gift.
12. **Navigation is never remembered.** A cold start always opens
    Transactions in expense mode. Resuming an app that is still loaded keeps
    whatever it was showing.
13. **Snapshots.**
    - Daily snapshots: one per day on which data changed, keeping the last 30.
    - Pre-import, pre-restore and pre-migration snapshots are kept
      separately: the last 10, which do not count toward the 30.
    - Settings lists both kinds.
14. **Derived money.** Stored amounts are integer paise. Derived figures
    (shares, averages, projections) are carried at full precision as numbers
    of paise and rounded only for display, as the brief's "keep full
    precision" requires.
15. **"From a Date Onward" defaults to the next due date** (2026-12-23).
    When an amount or frequency change on a repeating item is applied "From
    a Date Onward" in Edit Transaction, the default date is the series' next
    due date: the first occurrence on or after today (today, if an occurrence
    falls today), kept after the start and not after the End Date. If the
    series has no occurrence left, it falls back to today. Today is one tap
    away through a "Today" button next to the date. This overrides the
    brief's "(default today)" (BRIEF §7.5) with the owner's approval. Why:
    with today as the default, a monthly item due on the 1st and edited on
    the 23rd is counted twice that month.
16. **Landscape phone is designed for** (2026-12-23). The owner confirmed on
    an iPhone that the installed app rotates (iOS ignores the manifest's
    `"orientation": "portrait"`, and a web app has no way to lock it), and
    that in landscape the keypad's last row could not be reached. At short
    landscape heights (under 500px) the tab bar becomes a rail at the
    leading edge and Transactions takes two columns (tile, note and chips;
    keypad), with no scrolling. Why a rail and not a compact bottom bar:
    a bottom bar costs 72px of a 375–430px height on every screen, while
    the width beside the safe-area inset is spare. The four tabs stay one
    tap away; the sidebar was not used because its 248px is too wide for a
    667px screen (docs/design.md §7).
17. **Wording follows Apple's HIG capitalisation; "Note" and "Repeating"**
    (2026-12-24). The owner overrode the brief's wording. Title-style
    capitalisation (every word capitalised except articles, coordinating
    conjunctions and prepositions of four letters or fewer, unless first or
    last) is used for button labels, sheet and screen titles, menu items,
    tab titles, segmented items, list row labels, section headings and form
    field labels: "Delete All Data", "Back Up Now", "Restore from Backup",
    "Expense Tags". Sentence-style is used for messages, descriptions,
    footers, placeholders, alert body text and status announcements ("Add a
    note", "Backup saved."). The entry field is "Note" everywhere in the UI,
    so Edit Transaction's "Memo" (BRIEF §7.5) is now "Note", and the History
    filter says "Repeating" like the rest of the app: "View Non-Repeating"
    and "View Repeating" (BRIEF's "View Non-Recurring"). Only UI text
    changed: CSV column headers, backup keys, data field names (`memo`,
    `nonRecurring`) and import parsing are unchanged, and the Delete All
    Data sheet still asks for the word "delete". BRIEF.md is left as
    written; this entry takes precedence over its wording.
18. **Expenses are indigo; red means "watch out"** (2026-12-24). The owner
    found the red expense tile and amounts too alarming for the mode used
    most ("not all expenses are bad"). Expenses take the accent indigo
    (`--expense` = `--accent`), income stays green, and vermilion moves to a
    new `--danger` token used only for over budget, destructive actions,
    warnings and errors. Meaning is still never carried by colour alone:
    amounts keep their − / + sign and the tile its "Expense" / "Income" label.
    In the same pass the entry tile was inset to 32px each side, allowed up
    to 1.6 × `--tile-h`, the note was kept 16px above the chips (spare
    height goes above the tile), and the tile's `₹` was raised to 0.8em.
19. **Expense chips fill column by column** (2026-12-24). The chips used to
    put the first half of the tag list in row 1 and the rest in row 2, so the
    tags visible without scrolling were 1–4 and n/2+1 onwards, and that split
    moved whenever a tag was added or archived. Now tag 1 is top-left, tag 2
    under it, tag 3 beside tag 1, and so on: the owner orders tags by how
    often they are used and the most-used are always one tap away.
20. **Tab bar labels always show** (2026-12-24). The tab bar no longer
    shrinks to icons when a screen is scrolled down; the owner preferred the
    labels visible at all times.
21. **A chevron means a push: Settings pushes real pages** (2026-12-24).
    The owner found the Settings rows inconsistent ("a bit jarring"): every
    row with a › did something different. Expense Tags and Income Tags
    opened a sheet, Import from Nudget a full-screen flow with Cancel,
    Device Diagnostics left the app for `diag.html` (with no way back in the
    installed app), and Restore from Backup opened a file picker. On iOS a
    chevron promises a pushed page with "‹ Back" and an edge swipe, so the
    owner approved making that true and dropping the chevron everywhere
    else:
    - Expense Tags, Income Tags and Device Diagnostics are pages pushed
      inside the Settings tab, with "‹ Settings", an edge swipe back,
      Escape, and a re-tap of the Settings tab to pop (design.md §8.16,
      motion.md N6, N7). The tag editor is shared with the Tags sheet,
      which Edit Tags on Transactions still opens (a modal task from the
      entry screen). The diagnostics run in the app; `diag.html` stays as
      a standalone fallback for when the app cannot start.
    - Restore from Backup… and Import from Nudget… are action rows (accent
      text, no chevron), ending in "…" because a further choice follows.
      The import keeps its full-screen modal flow with Cancel: a multi-step
      task that can be abandoned is modal in the HIG, not a push. The
      import's Time Zone row (it opens a sheet) loses its chevron too and
      shows its value in accent. The welcome screen's choices take the same
      wording.
    Why: one meaning per affordance is what makes the app feel native; the
    pushed pages also give Diagnostics a way back and keep Settings' place.
22. **About Lekka, and version 1.0.0** (2026-12-24). The owner called the app
    v1 and may share it with friends, so Settings › About gained a pushed
    page, About Lekka, written for a first-time user: getting started, how
    the numbers work, and where the data lives. The welcome screen also says
    to add Lekka to the Home Screen before entering anything, because Safari
    and the Home Screen app keep separate data. Both Home Screen tips are
    hidden once the app runs from the Home Screen. Keep the page in step
    with the app when behaviour it describes changes.
23. **⌫ and ✓ are a matching pair** (2026-12-24). The keypad's ✓ was a 50px
    circle beside a 22px outline ⌫, and the owner found them inconsistent.
    Both are now solid shapes about 28px wide, centred on the 0's line, and
    both dim when there is nothing to delete or save. The ✓ need not be the
    loudest key: with Submit Expense When Tagged on, tapping a tag saves.
24. **Settings shows storage protection only when it is missing**
    (2026-12-25). The owner found the "Persistent Storage" row unclear, and
    "Last Backup" repeated the value on Back Up Now, so both rows are gone
    (BRIEF §7.6 lists them). The last-backup date stays on Back Up Now. If the
    browser has not granted persistent storage, a line under Data says that
    this device may clear the data and to back up regularly. The Snapshots
    note says when they are taken: before the first change of a day, so a day
    without changes has none.
25. **Typing feels livelier** (2026-12-25). The owner found typing in Nudget
    more fun: numerals grow as you type. After trying versions on the phone,
    they chose both: the digit on the key grows under the finger, and the
    amount swells slightly with each digit. The grey fill behind a pressed
    key is gone. The digit still registers and shows on touch-down.
26. **Saving has a "gulp"** (2026-12-25). After trying five versions on the
    phone, the owner chose the quiet one: on a save the amount tile dips and
    springs back while the amount shrinks away, and the tag that is tapped
    grows slightly under the finger, as the keypad digits do. Nothing flies
    across the screen. Typing the next amount ends it at once.
27. **Snapshots is its own page** (2026-12-25). BRIEF §7.6 lists the
    snapshots in Settings' Data section. With 30 daily ones and 10 others
    kept (#13), they would push everything below them far down, so Settings
    now has one Snapshots row with the latest one's day, and the list with
    Restore is on a pushed page.
28. **Data tasks are on Manage Data** (2026-12-25). BRIEF §7.6 lists Back Up
    Now, Restore from Backup, Export CSV, Import from Nudget and Delete All
    Data in Settings' Data section. The owner moved them to a pushed page;
    its row in Settings shows the last backup's day. When a backup is due,
    the card at the top of Settings still has its own Back Up Now, and an
    empty device still offers Restore first, on the Welcome screen.
29. **Colour themes** (2026-12-25, version 1.1). BRIEF §7.6 has System, Light
    and Dark only. The owner added seven colour themes, each with light and
    dark: Lekka (the default), Nudget, Filter Coffee, Mysore Silk, Monsoon,
    KGF and Ink. Nudget uses the original app's tile, page and text colours,
    including white text on its dark-mode tiles, below our 4.5:1 rule. KGF
    follows the films' grade: amber-sepia, desaturated, crushed blacks, warm
    highlights, high contrast. The choice is a setting (`palette`), so
    backups carry it. The schema version stays 1: a missing or unknown theme
    means Lekka and never stops a restore.
30. **App icon: gold coin, symmetric L** (2026-12-25, version 1.1). The coin
    was white and read as a dot; it is now gold. The L's arms are equal, so
    the coin sits on its diagonal with the same gap on both sides. Installed
    apps keep the icon they were added with.
31. **Update button** (2026-12-25, version 1.1.1). Settings › About offers
    Update when a new version is waiting, instead of asking to close and
    reopen. Nothing switches without the tap or a relaunch. Pending saves
    finish before the reload; an amount typed but not saved is named in the
    row first. The switch is refused while another Lekka window is open
    (its files would be removed), and after 5 seconds without an answer the
    row asks to close and reopen.
32. **"Added" time on a transaction** (2026-12-26, version 1.1.3). Edit
    Transaction shows when a one-off entry was added (`createdAt`, which for
    Nudget imports is the time in the export). It is not editable, and
    repeating items have none.
33. **Location: test first** (2026-12-26). The owner wants each entry to
    record where it was made, with no popup after the first permission. It is
    not documented whether iOS remembers the permission for a Home Screen
    app, so Device Diagnostics has a temporary test that logs whether iOS
    asked, never the place. Remove it once the question is settled. The
    feature is not built. If it is,
    Location on an entry opens that spot in Apple Maps (no embedded map).
    The owner accepts that the tap shares that one place with Apple, an
    exception to "no network calls with user data" for this feature only.
34. **Graphite, and fewer themes on offer** (2026-12-28, version 1.1.5).
    Graphite has the colours of the Bear app, read from the owner's own
    screens: red `#d24145` in light, blue `#4fa6e4` in dark, both on the
    expense tile, with a graphite income tile. The red is kept exact although
    it is 4.2:1 on a card, below our 4.5:1 rule, so in light only the tab bar
    and icons use it; words that act are graphite (`--action`), and only a
    destructive one is red. Settings offers five themes, in this order: Lekka,
    Nudget, Graphite, Ink, Filter Coffee. Mysore Silk, Monsoon and KGF are
    hidden, not removed: a device or backup that has one keeps it until
    another theme is chosen.
35. **Save Location** (2027-01-01, version 1.2). Settles #33. Without help iOS
    asked again within a day or so; after the owner allowed the site in
    Safari's Website Settings, the Home Screen app went 39 hours without a
    popup (one long gap, so not proven). Built as a setting, off by default.
    It has its own page, so the Settings list grows by one row. Turning it on
    asks for permission there and then, and on Safari shows that one-time step
    under the switch.
    The entry is saved first and the place added after (`entry.place`, rounded
    to about a metre); entry never waits for it or mentions it. Only one-off
    entries for today get one, and a fix that took over a minute is dropped.
    Location in Edit Transaction is a link to Google Maps with the coordinates
    only (the owner agreed to Google in place of Apple, #33: one documented
    link that drops a pin on every platform). Backups and snapshots carry places; CSV does not. The schema version
    stays 1: a missing or damaged place never stops a restore. A place can be
    removed in Edit Transaction, not changed. While any are
    saved, Manage Data offers Remove Saved Locations…: a snapshot, then every
    place goes in one transaction (these entries then win a later merge). Left out on purpose: a map screen, place
    names, History icons, search by place and tag suggestions. Restoring with Replace brings the
    setting too, so a new device asks for permission at its first entry. The location
    test is gone from Device Diagnostics.
36. **Graphite by default, and a graphite icon** (2027-01-01, version 1.2.1).
    Graphite is the theme of anyone who has not chosen one, and comes first in
    Settings; the order is Graphite, Nudget, Ink, Filter Coffee. Lekka is
    hidden like the others in #34: a device or backup where it was chosen keeps
    it until another is. An older backup with no theme in it now opens in
    Graphite. The icon is graphite with the same white L and gold coin, and the
    launch images match the new default. Installed apps keep the icon they were
    added with. The owner also likes a red one: About shows it in light mode
    (`icon-red.svg`), and `node scripts/make-icons.mjs red` would make it the
    app's icon.
37. **Control Centre shortcut, in About and the README** (2027-01-02, version
    1.2.3). `webapp://ansujay.github.io/lekka/` in a shortcut opens the Home
    Screen app with its data; the owner uses it daily. Apple does not document
    the scheme, so both places say it may stop working and what to do then.
