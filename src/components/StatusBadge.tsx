import { ORDER_STATUS_META, type OrderStatus } from '../types/domain';

interface StatusBadgeProps {
  status: OrderStatus;
}

export function StatusBadge({ status }: StatusBadgeProps) {
  const meta = ORDER_STATUS_META[status] ?? {
    label: status,
    badgeClass: 'bg-stone-100 text-stone-700 border-stone-200',
  };

  return (
    <span
      className={`inline-flex items-center rounded-full border px-3 py-1 text-xs sm:text-sm font-medium ${meta.badgeClass}`}
    >
      {meta.label}
    </span>
  );
}
