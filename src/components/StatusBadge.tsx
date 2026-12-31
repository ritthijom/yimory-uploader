import { ORDER_STATUS_META, type OrderStatus } from '../types/domain';

interface StatusBadgeProps {
  status: OrderStatus;
  compact?: boolean;
  className?: string;
}

export function StatusBadge({ status, compact = false, className = '' }: StatusBadgeProps) {
  const meta = ORDER_STATUS_META[status] ?? {
    label: status,
    shortLabel: status,
    badgeClass: 'bg-[#F0F1F2] text-[#515962] border-[#DFE2E5]',
  };

  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border font-semibold leading-none ${
        compact ? 'px-2.5 py-1 text-[11.5px]' : 'px-3 py-1 text-xs'
      } ${meta.badgeClass} ${className}`}
    >
      {compact ? meta.shortLabel : meta.label}
    </span>
  );
}
