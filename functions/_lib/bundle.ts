export function parseBundleChildren(fieldValues?: Record<string, string> | null): string[] {
  const raw = fieldValues?._bundle_children;
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
    }
  } catch {
    // ignore invalid json
  }
  return [];
}

export function getBundleId(order: {
  order_code: string;
  field_values?: Record<string, string> | null;
}): string | null {
  const id = order.field_values?._bundle_id?.trim();
  return id || null;
}

export function isBundleChild(order: {
  field_values?: Record<string, string> | null;
}): boolean {
  return order.field_values?._bundle_role === 'child';
}

export function getBundleItemIndex(order: {
  field_values?: Record<string, string> | null;
}): number {
  const n = parseInt(order.field_values?._bundle_index ?? '1', 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

export function sanitizeFolderSegment(input: string): string {
  const ascii = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  return ascii || 'item';
}
