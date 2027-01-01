// Shared types of the pure core (docs/core-api.md §2).

/** A local calendar date, exactly `YYYY-MM-DD`, always a real date. */
export type LocalDate = string & { readonly __brand: 'LocalDate' };

/** Milliseconds since the Unix epoch (UTC). Always an integer. */
export type EpochMs = number;

/** A STORED amount: a positive safe integer number of paise (₹1 = 100). */
export type Paise = number;

/**
 * A DERIVED amount in paise: any finite number, may be fractional or negative.
 * Never rounded inside core (decisions #14).
 */
export type Money = number;

export type Kind = 'expense' | 'income';
export type Frequency = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly';
export type PeriodType = 'D' | 'W' | '2W' | 'M' | '3M' | 'Y';

export const PERIOD_TYPES: readonly PeriodType[] = Object.freeze(['D', 'W', '2W', 'M', '3M', 'Y'] as const);
export const FREQUENCIES: readonly Frequency[] = Object.freeze([
  'daily',
  'weekly',
  'monthly',
  'quarterly',
  'yearly',
] as const);

/** The colour themes, in the order Settings shows them. */
export const PALETTES = Object.freeze(['lekka', 'nudget', 'coffee', 'silk', 'monsoon', 'kgf', 'ink', 'graphite'] as const);
export type Palette = (typeof PALETTES)[number];
/** The theme of someone who never chose one (decisions #36). index.html has it too, for the first paint. */
export const DEFAULT_PALETTE: Palette = 'graphite';

export type Result<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly errors: readonly E[] };

export interface Tag {
  readonly id: string;
  readonly name: string;
  readonly emoji?: string;
  readonly kind: Kind;
  readonly order: number;
  readonly archivedAt?: EpochMs;
  readonly updatedAt: EpochMs;
  readonly deletedAt?: EpochMs;
}

/** Where an entry was added (decisions #35). Degrees, and the radius of certainty in metres. */
export interface Place {
  readonly lat: number;
  readonly lng: number;
  readonly acc: number;
}

export interface Entry {
  readonly id: string;
  readonly kind: Kind;
  readonly tagId: string;
  readonly amountMinor: Paise;
  readonly date: LocalDate;
  readonly createdAt: EpochMs;
  /** Only on one-off entries added for today with Save Location on. */
  readonly place?: Place;
  readonly memo?: string;
  readonly savingsPct?: number;
  readonly updatedAt: EpochMs;
  readonly deletedAt?: EpochMs;
}

export interface Series {
  readonly id: string;
  readonly kind: Kind;
  readonly tagId: string;
  readonly amountMinor: Paise;
  readonly memo?: string;
  readonly frequency: Frequency;
  readonly startDate: LocalDate;
  readonly endDate?: LocalDate;
  readonly savingsPct?: number;
  readonly updatedAt: EpochMs;
  readonly deletedAt?: EpochMs;
}

export type HistoryGrouping = 'date' | 'tag';
export type HistoryView = 'all' | 'nonRecurring' | 'recurring';

export interface Settings {
  readonly currencySymbol: string;
  readonly theme: 'system' | 'light' | 'dark';
  /** The colour theme. Absent (never chosen): DEFAULT_PALETTE. */
  readonly palette?: Palette;
  readonly submitOnTag: boolean;
  /** Save Location. Absent: off. */
  readonly saveLocation?: boolean;
  readonly historyGrouping: HistoryGrouping;
  readonly historyView: HistoryView;
  readonly lastBackupAt: EpochMs | null;
  readonly deviceId: string;
}

/** The three synced collections. Includes soft-deleted records. Any order. */
export interface Dataset {
  readonly tags: readonly Tag[];
  readonly entries: readonly Entry[];
  readonly series: readonly Series[];
}

export const EMPTY_DATASET: Dataset = Object.freeze({
  tags: Object.freeze([]) as readonly Tag[],
  entries: Object.freeze([]) as readonly Entry[],
  series: Object.freeze([]) as readonly Series[],
});

export function defaultSettings(deviceId: string): Settings {
  return {
    currencySymbol: '₹',
    theme: 'system',
    submitOnTag: true,
    historyGrouping: 'date',
    historyView: 'all',
    lastBackupAt: null,
    deviceId,
  };
}
