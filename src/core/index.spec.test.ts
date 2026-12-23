// The index re-exports the whole contract (docs/core-api.md §1).
import { describe, expect, it } from 'vitest';
import * as core from './index';

describe('src/core/index.ts re-exports', () => {
  it.each([
    'PERIOD_TYPES', 'FREQUENCIES', 'EMPTY_DATASET', 'defaultSettings',
    'momentOf', 'fixedClock', 'systemClock',
    'spendingPortion', 'savingsPortion', 'roundRupees', 'formatMoney', 'rupeesToPaise', 'parseDecimalToPaise',
    'significantDecimals', 'multiplyDecimalToRupees', 'rescaleAmount',
    'isLocalDate', 'toLocalDate', 'ymd', 'fromYmd', 'epochDay', 'fromEpochDay', 'addDays', 'diffDays',
    'daysInclusive', 'isoWeekday', 'isLeapYear', 'daysInMonth', 'addMonthsClamped', 'minDate', 'maxDate',
    'localDateTimeInZone',
    'periodContaining', 'prevPeriod', 'nextPeriod', 'periodFromKey', 'periodKey', 'periodDays', 'periodContains',
    'periodsBetween', 'periodsPerYear', 'periodWeight', 'fractionRemaining', 'periodPosition',
    'occurrenceDate', 'occurrencesBetween', 'countOccurrences', 'activeDays', 'contributionMode',
    'occurrencesPerYear', 'nominalShare', 'seriesContribution',
    'buildIndex', 'entriesBetween', 'tagOf',
    'figuresForPeriod', 'figuresForRange', 'tagFigures', 'ZERO_FIGURES',
    'averages', 'tagAverage', 'project', 'projectTag', 'direction', 'insights', 'chartPoints',
    'historySummaries', 'historyCard',
    'emojiForName', 'seedTags', 'compareTags', 'chipTags', 'archivedTags', 'normalizeTagName', 'findTagByName',
    'canDeleteTag',
    'newEntry', 'newSeries', 'newTag', 'editEntry', 'editSeries', 'editTag', 'softDelete', 'restoreDeleted',
    'archiveTag', 'unarchiveTag', 'reorderTags', 'splitSeries', 'upsert',
    'canonicalJson', 'mergeDatasets', 'pickRecord',
    'BACKUP_SCHEMA_VERSION', 'backupFileName', 'serializeBackup', 'parseBackup', 'replaceFromBackup',
    'csvField', 'transactionsCsv', 'tagsCsv', 'csvFileNames',
  ])('%s', (name) => {
    expect((core as Record<string, unknown>)[name]).toBeDefined();
  });

  it('systemClock reads a plausible local reading (the only real-clock function)', () => {
    const m = core.momentOf(core.systemClock());
    expect(core.isLocalDate(m.today)).toBe(true);
    expect(m.dayFraction).toBeGreaterThanOrEqual(0);
    expect(m.dayFraction).toBeLessThan(1);
    expect(Number.isInteger(m.now)).toBe(true);
  });
});
