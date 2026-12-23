# Core implementation notes

Companion to [core-api.md](core-api.md), which is frozen and binding. This file
records how the Phase 2 implementation reads the places where the contract is
silent, ambiguous or impossible to express exactly in TypeScript. Nothing here
changes a signature in a way that breaks a caller written against the contract.

The contract was revised once at the Phase 2 gate review (its "Revisions"
table, R1–R12). Most readings below were adopted into it as written. Four
changed, and the code was changed to match: notes 4, 6, 7 and 22 are marked.

## Implementation notes

Every worked example in §16.1–§16.7 reproduces to the stated six decimals. No
contradiction between the contract, BRIEF.md and decisions.md was found.

### Types and signatures

1. **Patches can remove fields under `exactOptionalPropertyTypes`.** The
   contract says `editEntry` / `editSeries` take `Partial<Omit<…Input, 'kind'>>`
   and that "a key present with value `undefined` removes that optional field".
   With `exactOptionalPropertyTypes` on (tsconfig.base.json),
   `Partial<{ memo?: string }>` does not accept `{ memo: undefined }`, so callers
   could not remove a memo at all. The implementation widens the inputs:
   `EntryInput.memo` / `savingsPct`, `SeriesInput.endDate` and
   `splitSeries`'s `changes` accept `| undefined`, and the patch parameters use
   an exported `Patch<T> = { [K in keyof T]?: T[K] | undefined }`. Every call
   that type-checks against the contract's signatures still type-checks.
   `undefined` for a required field (`tagId`, `amountMinor`, `date`,
   `frequency`, `startDate`) is ignored, not applied.
2. **Extra exports.** `index.ts` re-exports whole modules, so a few internal
   helpers are visible: `epochDayFromYmd`, `isoWeekdayOfEpochDay`,
   `PERIOD_RANK`, `lowerBound` / `upperBound`, `compileSeries` /
   `compilePeriod` / `contributionOf` / `occurrenceCountOf` /
   `isOccurrenceMode` with their `SeriesCalc` / `PeriodCalc` types,
   `indexCalc` / `seriesCalcs` (a per-index cache held in a `WeakMap`; the
   `DatasetIndex` shape itself is exactly the contract's), and `Patch`. UI code
   should not depend on them.
3. **Nudget import (§14)** was built in Phase 7 under `src/core/import/` and
   its contract finalised in core-api.md §14 (R13). Readings taken there:
   a lone midnight-1st row before the newest month is a plain one-off (the
   brief's "midnight row that does not repeat"), not flagged; rows with an
   empty tag are kept under "Untagged" rather than dropped, so totals still
   match the old app; the review's monthly totals cover the import alone,
   not data already in the app; tags are matched by name when the review is
   planned, not again at commit.
   Known limits after the R14 review: quarterly cannot be told from yearly
   (the user corrects it); a repeating item with rows in only one month is a
   one-off (flagged only in the reference month); a memo edited in the old
   app splits a series; a zone whose midnight on the 1st does not exist (a
   DST gap) leaves that month's row a one-off; negative amounts are skipped
   and reported; the import cannot be repeated or topped up without
   restoring the pre-import snapshot. None of these changes a past month's
   total except the skipped negative rows.

### Dates and clock

4. `fromYmd`, and therefore `addMonthsClamped` and `periodContaining`, throw
   `RangeError` for years outside 1900–2999, the same range `isLocalDate`
   accepts, so every `LocalDate` core returns is valid. *Revised (R1):*
   `fromEpochDay` / `addDays` now range-check too, and `periodsBetween` no
   longer computes the period after the last one it returns.
5. `fixedClock` clamps `dayFraction` into `[0, 1)`. `momentOf` re-reads at most
   three times if `today()` keeps changing.

### Money

6. *Revised (R4): the limit is now 13 integer digits, which always fit.*
   `parseDecimalToPaise`: "more than 15 integer digits" is counted after
   leading zeros are removed (`'0000000000000001'` is ₹1). It also returns
   `null` when the paise value would exceed `Number.MAX_SAFE_INTEGER` (a
   15-digit rupee amount can, after × 100), so a returned value is always a safe
   integer. `multiplyDecimalToRupees` does the same.
7. `rescaleAmount` is exact (BigInt over the rational `occurrencesPerYear`).
   *Revised (R10):* an unchanged frequency returns the amount unrounded.

### Figures, averages, insights

8. `byTag` order (unspecified) is first appearance in the index: entries in
   index order, then series by id.
9. `tagFigures` / `tagAverage` with `kind` omitted return the first element with
   that tag id (with valid data there is only one).
10. Highlights: tag order for tie-breaks uses `tagOf`, so an unknown tag id
    sorts last. A candidate whose rounded change is 0 is skipped before it can
    win either highlight.
11. `chartPoints` with `maxBars < 1` still returns the current period.

### History

12. `historySummaries`: when `periodContaining(type, ix.earliestDate)` is
    after `newest` (the only data is a series that starts after both today and
    the latest one-off), the range is empty and the result is `[]`. This is
    the literal reading of §11.2 and matches §17 question 4 (no future periods
    for repeating items).
13. Card totals are summed in one canonical order (entries in index order,
    then each series' contribution as one term, series by id), shared by
    `historyCard` and `historySummaries`. So invariant 6 holds bit-for-bit and
    invariant 2 holds exactly, since `figuresForPeriod` uses the same order.

### Tags and edits

14. `newTag` and `editTag` store `normalizeTagName(name)` (trimmed, internal
    whitespace runs collapsed) and throw `RangeError` if it is empty. `editTag`
    with `emoji: ''` removes the emoji (the contract's "never `''`").
15. `archiveTag` / `unarchiveTag` return the same object when the tag is already
    in the requested state, as `softDelete` / `restoreDeleted` do.
16. `reorderTags` considers only live (not soft-deleted) tags of the kind.
    Unknown, other-kind or repeated ids in `orderedIds` are ignored. Unlisted
    tags follow in `compareTags` order.
17. `splitSeries` checks `from <= startDate` ("All occurrences") before the
    `from > endDate` `RangeError`. In that case `edited` has the bumped
    `updatedAt`.
18. `newEntry` / `newSeries` / edits throw `RangeError` for an amount that is
    not a safe integer >= 1 or a savings % that is not an integer 0–100
    (arguments a correct caller never produces).

### Merge

19. `MergeCounts` are relative to local and count only ids present in
    `incoming`: `added` (new to local), `updated` (incoming won and differs),
    `unchanged` (local kept, or incoming identical). Ids only in local are not
    counted.
20. If one input holds the same id twice (invalid, but possible in a
    hand-edited file), the copies are first reduced with `pickRecord`. This
    keeps merge idempotent, commutative and associative on any input.

### Backup

21. `parseBackup` stops at the first file-level problem (`notJson`,
    `notLekka`, `newerVersion`, `badVersion`); otherwise it reports every record
    problem, up to 50.
22. Lenient rules: `savingsPct` on an expense is dropped without being
    validated; a tag's `order` may be any safe integer (including negative);
    `currencySymbol` is any string. *Revised (R10):* memos are trimmed only; tag
    names are normalised with `normalizeTagName`, as in `ops.ts`. A required field that is `null` is
    `badType`.
23. Settings are serialised with keys in the `Settings` interface order;
    records via `canonicalJson`.

### CSV

24. `csvField` applies the formula guard (`'` before a leading `=`, `+`, `-`,
    `@`, tab or CR) to every value it is given, so `csvField('=SUM(A1)')`
    returns `'=SUM(A1)` as §16.7 lists. The numeric columns (`amount`, `order`)
    are written without `csvField`, so a negative stored `order` is not
    prefixed. The guard runs before quoting.

### Performance

25. Range functions pre-parse each series into integers once per index
    (`indexCalc`, cached in a `WeakMap`) and each period once, so the
    (period × series) loop is plain arithmetic; per-tag sums use typed arrays
    indexed by a per-index (kind, tag) slot. `seriesContribution` uses the same
    fast path, so the single-period and range functions are bit-identical.
