// Tags sheet (BRIEF 7.2), opened from Edit Tags on Transactions: the tag
// editor (TagsBody) in a sheet. Settings pushes the same editor as a page.
import type { Kind } from '../../core/types';
import { Sheet } from '../../ui/Sheet';
import { TagsBody } from './TagsBody';

export function TagsSheet({
  open,
  kind,
  onClose,
}: {
  readonly open: boolean;
  readonly kind: Kind;
  readonly onClose: () => void;
}) {
  return (
    <Sheet open={open} title={kind === 'expense' ? 'Expense Tags' : 'Income Tags'} detents={['half', 'full']} initialDetent="full" onClose={onClose}>
      <TagsBody kind={kind} />
    </Sheet>
  );
}
