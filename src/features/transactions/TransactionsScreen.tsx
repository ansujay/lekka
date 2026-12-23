/** Placeholder. Phase 4 builds the entry screen here (amount tile, tags,
 *  keypad). Fixed layout: this screen never scrolls. */
export function TransactionsScreen() {
  return (
    <section className="screen screen--fixed" aria-labelledby="transactions-title">
      <h1 id="transactions-title" className="sr-only">
        Transactions
      </h1>
      <div className="empty-state">
        <p className="empty-state__title">Transactions</p>
        <p className="empty-state__text">Quick entry arrives in a later phase.</p>
      </div>
    </section>
  );
}
