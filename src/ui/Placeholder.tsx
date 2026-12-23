/** Inset grouped rows used by the empty-shell screens so scrolling can be seen. */
export function PlaceholderRows({ count, label }: { readonly count: number; readonly label: string }) {
  return (
    <ul className="group" aria-label={label}>
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="group__row">
          <span>{label}</span>
          <span className="group__value">{i + 1}</span>
        </li>
      ))}
    </ul>
  );
}
