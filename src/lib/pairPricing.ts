import type { PairPricingConfig, Product, ProductLayoutConfig } from '../types/domain';

/**
 * YIMORY Unlimited Pairs (4x6 White Minimal Frame & custom unlimited-pair products)
 * Default tiered "ยิ่งซื้อเยอะ ยิ่งประหยัด" pricing:
 *  - 1 pair (2 frames): 99 THB
 *  - 2 pairs (4 frames): 189 THB (+90)
 *  - k >= 3 pairs: 189 + (k - 2) * 80 THB (+80 per pair)
 * Admin can override firstPairPrice / secondPairPrice / extraPairStep per product in layout_config.pairPricing.
 */

export const FRAME_4X6_SLUG = 'frame-4x6-pair';
export const FRAME_4X6_LAYOUT_TYPE = 'unlimited_pairs';

export const DEFAULT_PAIR_PRICING: PairPricingConfig = {
  firstPairPrice: 99,
  secondPairPrice: 189,
  extraPairStep: 80,
};

export interface PairTierRow {
  pairs: number;
  frames: number;
  normalPrice: number;
  promoPrice: number;
  savings: number;
  pricePerFrame: number;
}

export interface Frame4x6PricingSummary {
  photoCount: number;
  completedPairs: number;
  billablePairs: number;
  billableFrames: number;
  isOdd: boolean;
  normalPrice: number;
  promoPrice: number;
  savings: number;
  pricePerFrame: number;
  nextPairs: number;
  nextFrames: number;
  nextPromoPrice: number;
  nextDelta: number;
  nextTotalSavings: number;
  nextPricePerFrame: number;
}

export function resolveProductPairPricing(
  productOrConfig?:
    | { layout_config?: ProductLayoutConfig | null }
    | Partial<PairPricingConfig>
    | null,
): PairPricingConfig {
  const raw =
    productOrConfig && 'layout_config' in productOrConfig
      ? productOrConfig.layout_config?.pairPricing
      : (productOrConfig as Partial<PairPricingConfig> | null | undefined);

  const first =
    typeof raw?.firstPairPrice === 'number' && Number.isFinite(raw.firstPairPrice) && raw.firstPairPrice >= 0
      ? Math.round(raw.firstPairPrice)
      : DEFAULT_PAIR_PRICING.firstPairPrice;
  const second =
    typeof raw?.secondPairPrice === 'number' && Number.isFinite(raw.secondPairPrice) && raw.secondPairPrice >= 0
      ? Math.round(raw.secondPairPrice)
      : DEFAULT_PAIR_PRICING.secondPairPrice;
  const step =
    typeof raw?.extraPairStep === 'number' && Number.isFinite(raw.extraPairStep) && raw.extraPairStep >= 0
      ? Math.round(raw.extraPairStep)
      : DEFAULT_PAIR_PRICING.extraPairStep;

  return {
    firstPairPrice: first,
    secondPairPrice: second,
    extraPairStep: step,
  };
}

export function resolveProductBasePrice(
  product?: Pick<Product, 'slug' | 'layout_type' | 'layout_config'> | null,
): number {
  if (!product) return 450;
  const configured = product.layout_config?.basePrice;
  if (typeof configured === 'number' && Number.isFinite(configured) && configured >= 0) {
    return Math.round(configured);
  }
  if (isUnlimitedPairProduct(product)) {
    return resolveProductPairPricing(product).firstPairPrice;
  }
  if (product.slug === 'frame-clock-12m') return 590;
  if (product.slug === 'frame-pet-1slot') return 390;
  return 450;
}

export function getPairNormalPrice(
  pairs: number,
  config?: Partial<PairPricingConfig> | { layout_config?: ProductLayoutConfig | null } | null,
): number {
  if (pairs <= 0) return 0;
  const cfg = resolveProductPairPricing(config);
  return pairs * cfg.firstPairPrice;
}

export function getPairPromoPrice(
  pairs: number,
  config?: Partial<PairPricingConfig> | { layout_config?: ProductLayoutConfig | null } | null,
): number {
  if (pairs <= 0) return 0;
  const cfg = resolveProductPairPricing(config);
  if (pairs === 1) return cfg.firstPairPrice;
  if (pairs === 2) return cfg.secondPairPrice;
  return cfg.secondPairPrice + (pairs - 2) * cfg.extraPairStep;
}

export function getPairSavings(
  pairs: number,
  config?: Partial<PairPricingConfig> | { layout_config?: ProductLayoutConfig | null } | null,
): number {
  return Math.max(0, getPairNormalPrice(pairs, config) - getPairPromoPrice(pairs, config));
}

export function buildPairPricingTable(
  maxPairs = 20,
  config?: Partial<PairPricingConfig> | { layout_config?: ProductLayoutConfig | null } | null,
): PairTierRow[] {
  const rows: PairTierRow[] = [];
  for (let pairs = 1; pairs <= maxPairs; pairs++) {
    const frames = pairs * 2;
    const normalPrice = getPairNormalPrice(pairs, config);
    const promoPrice = getPairPromoPrice(pairs, config);
    rows.push({
      pairs,
      frames,
      normalPrice,
      promoPrice,
      savings: Math.max(0, normalPrice - promoPrice),
      pricePerFrame: promoPrice / frames,
    });
  }
  return rows;
}

export function calculateFrame4x6Summary(
  photoCount: number,
  config?: Partial<PairPricingConfig> | { layout_config?: ProductLayoutConfig | null } | null,
): Frame4x6PricingSummary {
  const count = Math.max(0, Math.floor(photoCount));
  const completedPairs = Math.floor(count / 2);
  const billablePairs = count === 0 ? 1 : Math.ceil(count / 2);
  const billableFrames = billablePairs * 2;
  const isOdd = count > 0 && count % 2 === 1;

  const normalPrice = getPairNormalPrice(billablePairs, config);
  const promoPrice = getPairPromoPrice(billablePairs, config);
  const savings = Math.max(0, normalPrice - promoPrice);
  const pricePerFrame = promoPrice / billableFrames;

  const nextPairs = billablePairs + 1;
  const nextFrames = nextPairs * 2;
  const nextPromoPrice = getPairPromoPrice(nextPairs, config);
  const nextDelta = Math.max(0, nextPromoPrice - promoPrice);
  const nextTotalSavings = getPairSavings(nextPairs, config);
  const nextPricePerFrame = nextPromoPrice / nextFrames;

  return {
    photoCount: count,
    completedPairs,
    billablePairs,
    billableFrames,
    isOdd,
    normalPrice,
    promoPrice,
    savings,
    pricePerFrame,
    nextPairs,
    nextFrames,
    nextPromoPrice,
    nextDelta,
    nextTotalSavings,
    nextPricePerFrame,
  };
}

export function isUnlimitedPairProduct(product?: {
  slug?: string;
  layout_type?: string;
} | null): boolean {
  if (!product) return false;
  return product.layout_type === FRAME_4X6_LAYOUT_TYPE || product.slug === FRAME_4X6_SLUG;
}
