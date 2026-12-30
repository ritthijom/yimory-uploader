/**
 * YIMORY 4x6 White Minimal Frame (Sold in Pairs — Unlimited Photos)
 * Tiered "ยิ่งซื้อเยอะ ยิ่งประหยัด" pricing engine:
 *  - 1 pair (2 frames): 99 THB (normal 99, save 0)
 *  - 2 pairs (4 frames): 189 THB (normal 198, save 9, delta +90)
 *  - 3 pairs (6 frames): 269 THB (normal 297, save 28, delta +80)
 *  - k >= 3 pairs (2k frames): 189 + (k - 2) * 80 THB (delta +80 per pair, save 19 more per pair!)
 */

export const FRAME_4X6_SLUG = 'frame-4x6-pair';
export const FRAME_4X6_LAYOUT_TYPE = 'unlimited_pairs';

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

export function getPairNormalPrice(pairs: number): number {
  if (pairs <= 0) return 0;
  return pairs * 99;
}

export function getPairPromoPrice(pairs: number): number {
  if (pairs <= 0) return 0;
  if (pairs === 1) return 99;
  if (pairs === 2) return 189;
  return 189 + (pairs - 2) * 80;
}

export function getPairSavings(pairs: number): number {
  return Math.max(0, getPairNormalPrice(pairs) - getPairPromoPrice(pairs));
}

export function buildPairPricingTable(maxPairs = 20): PairTierRow[] {
  const rows: PairTierRow[] = [];
  for (let pairs = 1; pairs <= maxPairs; pairs++) {
    const frames = pairs * 2;
    const normalPrice = getPairNormalPrice(pairs);
    const promoPrice = getPairPromoPrice(pairs);
    rows.push({
      pairs,
      frames,
      normalPrice,
      promoPrice,
      savings: normalPrice - promoPrice,
      pricePerFrame: promoPrice / frames,
    });
  }
  return rows;
}

export function calculateFrame4x6Summary(photoCount: number): Frame4x6PricingSummary {
  const count = Math.max(0, Math.floor(photoCount));
  const completedPairs = Math.floor(count / 2);
  const billablePairs = count === 0 ? 1 : Math.ceil(count / 2);
  const billableFrames = billablePairs * 2;
  const isOdd = count > 0 && count % 2 === 1;

  const normalPrice = getPairNormalPrice(billablePairs);
  const promoPrice = getPairPromoPrice(billablePairs);
  const savings = normalPrice - promoPrice;
  const pricePerFrame = promoPrice / billableFrames;

  const nextPairs = billablePairs + 1;
  const nextFrames = nextPairs * 2;
  const nextPromoPrice = getPairPromoPrice(nextPairs);
  const nextDelta = nextPromoPrice - promoPrice;
  const nextTotalSavings = getPairSavings(nextPairs);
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
