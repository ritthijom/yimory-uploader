export const PENDING_PAYMENT_STATUS = 'PENDING_PAYMENT';

export function resolveEffectiveOrderStatus<
  T extends { status: string; field_values?: Record<string, string> | null },
>(order: T): string {
  if (order.field_values?.status_override === PENDING_PAYMENT_STATUS) {
    return PENDING_PAYMENT_STATUS;
  }
  return order.status;
}

export function applyEffectiveStatusToOrder<
  T extends { status: string; field_values?: Record<string, string> | null },
>(order: T): T {
  return {
    ...order,
    status: resolveEffectiveOrderStatus(order),
  };
}
