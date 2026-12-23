// Types for scripts/gen-nudget-fixture.mjs (imported by the import tests).
export interface NudgetFixtureOptions {
  readonly rows?: number;
  readonly seed?: number;
  readonly startYear?: number;
  readonly startMonth?: number;
  readonly months?: number;
  readonly tzOffsetMinutes?: number;
}
export function generateNudgetFixture(opts?: NudgetFixtureOptions): {
  expenses: string;
  incomes: string;
  rowCount: number;
};
