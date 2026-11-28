import type { Area } from '@m100/shared';
import trefoil from '../../../../design-system/assets/Logo Trefoil Adidas.svg?url';
import { CountBadge } from './CountBadge';
import { cx } from './cx';

export function AreaButton({
  area,
  label,
  count,
  selected,
  disabled,
  onClick,
}: {
  area: Pick<Area, 'id' | 'name'>;
  label?: string;
  count?: number;
  selected?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cx('m100-area-button', selected && 'is-selected')}
      aria-label={label ?? `${area.id} ${area.name}`}
      aria-pressed={!!selected}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="m100-area-button__code">{area.id}</span>
      <span>{area.name}</span>
      <CountBadge value={count} />
    </button>
  );
}

/** The same grid serves the current catalogue and an old cached catalogue during the switch. */
export function AreaGrid({
  areas,
  selectedId,
  counts,
  disabled,
  onSelect,
  labelOf,
}: {
  areas: readonly Area[];
  selectedId: string | null;
  counts: Partial<Record<string, number>>;
  disabled: boolean;
  onSelect: (id: string) => void;
  labelOf?: (area: Area) => string;
}) {
  return (
    <div className={cx('m100-area-grid', disabled && 'is-disabled')}>
      <span
        aria-hidden="true"
        className="m100-area-grid__logo"
        style={{ maskImage: `url("${trefoil}")`, WebkitMaskImage: `url("${trefoil}")` }}
      />
      <div className="m100-area-grid__buttons" role="group" aria-label="Pilih area sepatu">
        {areas.map((area) => (
          <AreaButton
            key={area.id}
            area={area}
            label={labelOf?.(area)}
            selected={area.id === selectedId}
            count={counts[area.id]}
            disabled={disabled}
            onClick={() => onSelect(area.id)}
          />
        ))}
      </div>
    </div>
  );
}
