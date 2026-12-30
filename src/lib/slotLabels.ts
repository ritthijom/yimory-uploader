import type { ProductSlot } from '../types/domain';

export const SLOT_LABEL_FIELD_PREFIX = 'slot_label_';

export interface SlotLabelPreset {
  id: string;
  label: string;
  description: string;
  /** Array of 12 labels (or null to reset to product defaults) */
  labels: string[] | null;
}

export const TWELVE_SLOT_LABEL_PRESETS: SlotLabelPreset[] = [
  {
    id: 'default',
    label: 'แรกเกิด – 11 เดือน (ค่าเริ่มต้น)',
    description: 'Newborn, 1 month … 11 months',
    labels: null,
  },
  {
    id: 'age_1_2_en',
    label: '1 – 2 ขวบ (EN)',
    description: '1 year, 13 months … 23 months',
    labels: [
      '1 year',
      '13 months',
      '14 months',
      '15 months',
      '16 months',
      '17 months',
      '18 months',
      '19 months',
      '20 months',
      '21 months',
      '22 months',
      '23 months',
    ],
  },
  {
    id: 'age_1_2_th',
    label: '1 – 2 ขวบ (ไทย)',
    description: '1 ขวบ, 1 ขวบ 1 ด. … 1 ขวบ 11 ด.',
    labels: [
      '1 ขวบ',
      '1 ขวบ 1 ด.',
      '1 ขวบ 2 ด.',
      '1 ขวบ 3 ด.',
      '1 ขวบ 4 ด.',
      '1 ขวบ 5 ด.',
      '1 ขวบ 6 ด.',
      '1 ขวบ 7 ด.',
      '1 ขวบ 8 ด.',
      '1 ขวบ 9 ด.',
      '1 ขวบ 10 ด.',
      '1 ขวบ 11 ด.',
    ],
  },
  {
    id: 'months_jan_dec',
    label: 'Jan – Dec (12 เดือน)',
    description: 'Jan, Feb, Mar … Dec',
    labels: [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ],
  },
];

export function getSlotLabelFieldKey(slotKey: string): string {
  return `${SLOT_LABEL_FIELD_PREFIX}${slotKey}`;
}

export function isCenterHeroSlot(slot: ProductSlot): boolean {
  if (slot.slot_key === 'center_hero') return true;
  if (!slot.grid_area) return false;
  return (
    slot.grid_area.rowEnd - slot.grid_area.rowStart > 1 ||
    slot.grid_area.colEnd - slot.grid_area.colStart > 1
  );
}

/**
 * Returns the slots whose bottom caption/month label can be edited by the customer
 * (e.g., the 12 outer photo slots of frame-12m or 12 slots of frame-clock-12m).
 */
export function getEditableLabelSlots(slots: ProductSlot[]): ProductSlot[] {
  return [...slots]
    .filter((s) => !isCenterHeroSlot(s))
    .sort((a, b) => a.sort_order - b.sort_order);
}

export function getResolvedSlotLabel(
  slot: Pick<ProductSlot, 'slot_key' | 'label_display'>,
  fieldValues?: Record<string, string> | null,
): string {
  const custom = fieldValues?.[getSlotLabelFieldKey(slot.slot_key)]?.trim();
  return custom || slot.label_display;
}

export function getModifiedSlotLabels(
  slots: ProductSlot[],
  fieldValues?: Record<string, string> | null,
): { slot: ProductSlot; defaultLabel: string; customLabel: string }[] {
  const result: { slot: ProductSlot; defaultLabel: string; customLabel: string }[] = [];
  for (const slot of getEditableLabelSlots(slots)) {
    const custom = fieldValues?.[getSlotLabelFieldKey(slot.slot_key)]?.trim();
    if (custom && custom !== slot.label_display) {
      result.push({
        slot,
        defaultLabel: slot.label_display,
        customLabel: custom,
      });
    }
  }
  return result;
}
