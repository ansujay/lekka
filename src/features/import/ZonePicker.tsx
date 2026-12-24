// The time zone the old app ran in (BRIEF §9.1: timestamps are UTC, read in
// a zone chosen here; default the device's). A row showing the zone that
// opens a searchable list in a sheet. It opens a sheet, not a page, so it has
// no chevron (docs/design.md 8.12): the value is accent, as a tappable value.
import { useId, useMemo, useState } from 'react';
import { Sheet } from '../../ui/Sheet';
import { Check } from '../../ui/icons';
import { useClock } from '../../state/react';
import { allTimeZones, deviceTimeZone, filterZones, formatOffset, zoneLabel, zoneOffsetMinutes } from './importView';

/** Most rows rendered at once; searching narrows the rest. */
const SHOWN = 80;

export function offsetText(tz: string, at: number): string {
  const o = zoneOffsetMinutes(tz, at);
  return o === null ? '' : formatOffset(o);
}

export function ZoneRow({ tz, onChange, disabled }: { readonly tz: string; readonly onChange: (tz: string) => void; readonly disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const now = useClock().now();
  return (
    <>
      <ul className="group">
        <li className="group__row group__row--action">
          <button
            type="button"
            className="row-action import-zone"
            disabled={disabled}
            onClick={() => setOpen(true)}
            aria-haspopup="dialog"
            data-testid="import-zone"
          >
            <span className="import-zone__label">Time Zone</span>
            <span className="row-action__trail">
              <span className="row-action__value">
                {zoneLabel(tz)} <span className="import-zone__offset">{offsetText(tz, now)}</span>
              </span>
            </span>
          </button>
        </li>
      </ul>
      <ZoneSheet
        open={open}
        value={tz}
        onClose={() => setOpen(false)}
        onPick={(z) => {
          setOpen(false);
          if (z !== tz) onChange(z);
        }}
      />
    </>
  );
}

function ZoneSheet({
  open,
  value,
  onClose,
  onPick,
}: {
  readonly open: boolean;
  readonly value: string;
  readonly onClose: () => void;
  readonly onPick: (tz: string) => void;
}) {
  const [query, setQuery] = useState('');
  const device = useMemo(() => deviceTimeZone(), []);
  const zones = useMemo(() => (open ? allTimeZones([device, value]) : []), [open, device, value]);
  const now = useClock().now();
  const id = useId();
  const hits = useMemo(() => {
    const list = filterZones(zones, query);
    // The device's zone and the current choice lead an unfiltered list.
    if (query.trim() === '') {
      const lead = [...new Set([value, device])];
      return [...lead, ...list.filter((z) => !lead.includes(z))];
    }
    return list;
  }, [zones, query, value, device]);
  const shown = hits.slice(0, SHOWN);

  return (
    <Sheet
      open={open}
      title="Time Zone"
      onClose={() => {
        setQuery('');
        onClose();
      }}
      initialDetent="full"
    >
      <p className="sheet-text sheet-text--secondary">
        The zone your phone was in when you used Nudget. Repeating items were stamped at midnight there.
      </p>
      <label className="sr-only" htmlFor={id}>
        Search Time Zones
      </label>
      <input
        id={id}
        className="text-input text-input--quiet import-zone__search"
        type="search"
        placeholder="Search, e.g. Kolkata"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && shown[0]) onPick(shown[0]);
        }}
      />
      <ul className="group import-zone__list" aria-label="Time Zones">
        {shown.map((z) => (
          <li key={z} className="group__row group__row--action">
            <button
              type="button"
              className="row-action import-zone__option"
              aria-current={z === value ? 'true' : undefined}
              onClick={() => onPick(z)}
            >
              <span>
                {zoneLabel(z)}
                {z === device && <span className="import-zone__hint"> · this device</span>}
              </span>
              <span className="row-action__value">
                {offsetText(z, now)}
                {z === value && (
                  <span className="import-zone__check" role="img" aria-label="selected">
                    <Check size={16} />
                  </span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {hits.length === 0 && <p className="group-footer">No time zone matches “{query}”.</p>}
      {hits.length > SHOWN && (
        <p className="group-footer">
          {(hits.length - SHOWN).toLocaleString('en-IN')} more: type to narrow the list.
        </p>
      )}
    </Sheet>
  );
}
