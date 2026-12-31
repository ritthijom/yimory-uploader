import type { Product, ProductFeaturesConfig, ProductField } from '../types/domain';

export interface ResolvedProductFeatures {
  allowText: boolean;
  allowBackgroundColor: boolean;
  allowDecoration: boolean;
  allowDateField: boolean;
  allowEditSlotLabels: boolean;
  allowCustomerNote: boolean;
}

/**
 * Default feature flags for a layout type (used when creating a new product in Admin
 * or resolving products whose layout_config.features hasn't been explicitly saved yet).
 */
export function getDefaultFeaturesForLayout(
  layoutType: string,
  opts?: {
    hasBgToneVariantOrField?: boolean;
    hasDecorationField?: boolean;
    hasDateField?: boolean;
  },
): ResolvedProductFeatures {
  const isRing = layoutType === 'grid_ring';
  const isClock = layoutType === 'clock_ring';
  const isUnlimited = layoutType === 'unlimited_pairs';

  return {
    allowText: !isUnlimited,
    allowBackgroundColor: Boolean(isRing || isClock || opts?.hasBgToneVariantOrField),
    allowDecoration: Boolean(isRing || opts?.hasDecorationField),
    allowDateField: Boolean(isRing || isClock || opts?.hasDateField),
    allowEditSlotLabels: Boolean(isRing || isClock),
    allowCustomerNote: true,
  };
}

/**
 * Resolves effective customization features for a product, merging explicit Admin overrides
 * (`product.layout_config.features`) on top of sensible layout-aware defaults.
 */
export function resolveProductFeatures(
  product?: Pick<Product, 'layout_type' | 'layout_config' | 'variants'> | null,
  fields?: ProductField[] | null,
): ResolvedProductFeatures {
  if (!product) {
    return {
      allowText: true,
      allowBackgroundColor: false,
      allowDecoration: false,
      allowDateField: false,
      allowEditSlotLabels: false,
      allowCustomerNote: true,
    };
  }

  const hasBgVariant = (product.variants ?? []).some((v) => v.key === 'bg_tone');
  const hasBgField = (fields ?? []).some((f) => f.field_key === 'bg_tone');
  const hasDeco = Boolean(
    product.layout_config?.centerHeaderDecorationField ||
      (fields ?? []).some((f) => f.field_key === 'name_decoration'),
  );
  const hasDate = Boolean(
    product.layout_config?.centerFooterDateField ||
      (fields ?? []).some((f) => f.field_key === 'milestone_date' || f.field_key.includes('date')),
  );

  const defaults = getDefaultFeaturesForLayout(product.layout_type, {
    hasBgToneVariantOrField: hasBgVariant || hasBgField,
    hasDecorationField: hasDeco,
    hasDateField: hasDate,
  });

  const saved: ProductFeaturesConfig = product.layout_config?.features ?? {};
  return {
    allowText: typeof saved.allowText === 'boolean' ? saved.allowText : defaults.allowText,
    allowBackgroundColor:
      typeof saved.allowBackgroundColor === 'boolean'
        ? saved.allowBackgroundColor
        : defaults.allowBackgroundColor,
    allowDecoration:
      typeof saved.allowDecoration === 'boolean'
        ? saved.allowDecoration
        : defaults.allowDecoration,
    allowDateField:
      typeof saved.allowDateField === 'boolean' ? saved.allowDateField : defaults.allowDateField,
    allowEditSlotLabels:
      typeof saved.allowEditSlotLabels === 'boolean'
        ? saved.allowEditSlotLabels
        : defaults.allowEditSlotLabels,
    allowCustomerNote:
      typeof saved.allowCustomerNote === 'boolean'
        ? saved.allowCustomerNote
        : defaults.allowCustomerNote,
  };
}
