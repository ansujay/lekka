export type TabId = 'transactions' | 'insights' | 'history' | 'settings';

export interface TabDef {
  readonly id: TabId;
  readonly label: string;
}

export const TABS: readonly TabDef[] = [
  { id: 'transactions', label: 'Transactions' },
  { id: 'insights', label: 'Insights' },
  { id: 'history', label: 'History' },
  { id: 'settings', label: 'Settings' },
];

/** Cold start always opens Transactions (docs/decisions.md #12). */
export const INITIAL_TAB: TabId = 'transactions';
