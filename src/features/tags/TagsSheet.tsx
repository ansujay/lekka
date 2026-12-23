// TEMP — replaced by phase-4/sheets. A stand-in so the entry screen builds
// before the real Tags sheet (BRIEF §7.2) is merged; take the other branch's
// version of this file on merge.
import { Sheet } from '../../ui/Sheet';

export function TagsSheet({
  open,
  kind,
  onClose,
}: {
  readonly open: boolean;
  readonly kind: 'expense' | 'income';
  readonly onClose: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={kind === 'expense' ? 'Expense Tags' : 'Income Tags'}>
      <p>Tag editing arrives with the Tags sheet.</p>
    </Sheet>
  );
}
