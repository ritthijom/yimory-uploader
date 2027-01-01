export type OrderChannel =
  | 'FB'
  | 'LINE'
  | 'SP'
  | 'TM'
  | 'DIRECT'
  | 'FACEBOOK'
  | 'SHOPEE';

export const ORDER_CHANNEL_OPTIONS: { value: OrderChannel; label: string }[] = [
  { value: 'FB', label: 'FB (Facebook)' },
  { value: 'LINE', label: 'Line (LINE OA)' },
  { value: 'SP', label: 'SP (Shopee)' },
  { value: 'TM', label: 'TM (TikTok / Marketplace)' },
  { value: 'DIRECT', label: 'Direct (สั่งตรง)' },
];

export type OrderStatus =
  | 'PENDING_PAYMENT'
  | 'PENDING_UPLOAD'
  | 'SUBMITTED'
  | 'DRAFTING'
  | 'WAITING_APPROVAL'
  | 'APPROVED'
  | 'PRINTING'
  | 'SHIPPED'
  | 'CANCELLED';

export interface VariantOption {
  value: string;
  label: string;
  colorHex?: string;
  priceDelta?: number;
}

export interface ProductVariantDef {
  key: string;
  label: string;
  default?: string;
  options: VariantOption[];
}

export interface PairPricingConfig {
  firstPairPrice: number;
  secondPairPrice: number;
  extraPairStep: number;
}

export interface ProductFeaturesConfig {
  allowText?: boolean;
  allowBackgroundColor?: boolean;
  allowDecoration?: boolean;
  allowDateField?: boolean;
  allowEditSlotLabels?: boolean;
  allowCustomerNote?: boolean;
}

export interface ProductLayoutConfig {
  cols?: number;
  rows?: number;
  aspectRatio?: string;
  exportOrder?: string;
  skuCode?: string;
  basePrice?: number;
  slotCount?: number;
  pairPricing?: PairPricingConfig;
  features?: ProductFeaturesConfig;
  brandCaption?: string;
  centerHeaderField?: string;
  centerHeaderDecorationField?: string;
  centerFooterTitleField?: string;
  centerFooterQuoteField?: string;
  centerFooterDateField?: string;
}

export interface Product {
  id: string;
  slug: string;
  name: string;
  is_active: boolean;
  layout_type:
    | 'grid_ring'
    | 'clock_ring'
    | 'single_canvas'
    | 'unlimited_pairs'
    | 'calendar'
    | 'grid'
    | string;
  layout_config: ProductLayoutConfig;
  variants: ProductVariantDef[];
  created_at: string;
}

export interface GridArea {
  rowStart: number;
  rowEnd: number;
  colStart: number;
  colEnd: number;
  clockPosition?: number;
}

export interface ProductSlot {
  id: string;
  product_id: string;
  slot_key: string;
  label_display: string;
  slot_type: 'portrait' | 'full_body' | string;
  sort_order: number;
  grid_area: GridArea;
  guide_text: string | null;
  is_required: boolean;
}

export interface ProductField {
  id: string;
  product_id: string;
  field_key: string;
  label_th: string;
  input_type: 'text' | 'select' | 'textarea' | string;
  options: VariantOption[] | null;
  default_value: string | null;
  max_length: number | null;
  is_required: boolean;
  sort_order: number;
}

export interface Order {
  id: string;
  order_code: string;
  channel: OrderChannel;
  external_ref: string | null;
  customer_name: string | null;
  product_id: string;
  selected_variant: Record<string, string>;
  field_values: Record<string, string>;
  customer_note: string | null;
  status: OrderStatus;
  submitted_at: string | null;
  shipped_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrderUpload {
  id: string;
  order_id: string;
  slot_id: string;
  original_key: string;
  thumb_key: string;
  original_filename: string | null;
  renamed_filename: string;
  file_hash: string;
  mime_type: string;
  file_size_bytes: number;
  width: number | null;
  height: number | null;
  uploaded_at: string;
  thumb_url?: string;
}

export type ProofStatus = 'WAITING' | 'REVISION' | 'APPROVED';

export interface OrderProof {
  id: string;
  order_id: string;
  version: number;
  proof_key: string;
  customer_feedback: string | null;
  status: ProofStatus;
  created_at: string;
  proof_url?: string;
}

export interface AdminBundleItemSummary {
  order_code: string;
  product_id: string;
  product_name: string;
  product_slug: string;
  layout_type: string;
  item_index: number;
  item_label?: string | null;
  upload_count: number;
  total_slots: number;
  required_slots: number;
  status: OrderStatus;
}

export interface CustomerOrderPayload {
  order: Order;
  product: Product;
  slots: ProductSlot[];
  fields: ProductField[];
  uploads: OrderUpload[];
  proofs?: OrderProof[];
  /** Multi-item bundle: full payloads for every item in the customer's bundle (item 1, item 2, ...) */
  bundle_items?: CustomerOrderPayload[];
  /** Admin detail view: sibling summaries for quick item-tab switching */
  bundle_siblings?: AdminBundleItemSummary[];
}

export interface AdminOrderListItem extends Order {
  upload_link_path?: string | null;
  products: {
    id: string;
    slug: string;
    name: string;
    layout_type: string;
    layout_config?: ProductLayoutConfig;
  } | null;
  upload_count: number;
  total_slots: number;
  required_slots: number;
  bundle_items?: AdminBundleItemSummary[];
}

export interface ExportFileItem {
  slotId: string;
  slotKey: string;
  labelDisplay: string;
  sortOrder: number;
  renamedFilename: string;
  originalFilename: string | null;
  mimeType: string;
  fileSizeBytes: number;
  width: number | null;
  height: number | null;
  fileHash: string;
  downloadUrl: string;
}

export interface ExportUrlsResponse {
  order: Order;
  product: Product;
  fields: ProductField[];
  files: ExportFileItem[];
  expiresInSeconds: number;
  bundleSections?: Array<{
    itemIndex: number;
    itemLabel?: string | null;
    folderName: string;
    order: Order;
    product: Product;
    fields: ProductField[];
    files: ExportFileItem[];
  }>;
}

export const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; shortLabel: string; badgeClass: string }
> = {
  PENDING_PAYMENT: {
    label: 'รอโอนเงิน',
    shortLabel: 'รอโอนเงิน',
    badgeClass:
      'bg-[#FF5500] text-white border-[#E04800] shadow-[0_2px_10px_rgba(255,85,0,0.36)]',
  },
  PENDING_UPLOAD: {
    label: 'รอส่งรูปภาพ',
    shortLabel: 'รอรูป',
    badgeClass: 'bg-[#FDF3DD] text-[#835611] border-[#F4DFB3]',
  },
  SUBMITTED: {
    label: 'ส่งรูปแล้ว',
    shortLabel: 'ส่งรูปแล้ว',
    badgeClass: 'bg-[#E5F6ED] text-[#146145] border-[#C5E9D6]',
  },
  DRAFTING: {
    label: 'กำลังออกแบบ',
    shortLabel: 'กำลังออกแบบ',
    badgeClass: 'bg-[#FFF1E6] text-[#9A4D16] border-[#F7D7BE]',
  },
  WAITING_APPROVAL: {
    label: 'รอตรวจแบบ',
    shortLabel: 'รอตรวจแบบ',
    badgeClass: 'bg-[#F1EDFC] text-[#624696] border-[#DDD3F6]',
  },
  APPROVED: {
    label: 'ยืนยันแบบแล้ว',
    shortLabel: 'ยืนยันแบบแล้ว',
    badgeClass: 'bg-[#E3F5F2] text-[#0F6A5B] border-[#BEE6DF]',
  },
  PRINTING: {
    label: 'กำลังผลิต',
    shortLabel: 'กำลังผลิต',
    badgeClass: 'bg-[#E8F1FC] text-[#305D94] border-[#CADDF7]',
  },
  SHIPPED: {
    label: 'จัดส่งแล้ว',
    shortLabel: 'จัดส่งแล้ว',
    badgeClass: 'bg-[#F0F1F2] text-[#515962] border-[#DFE2E5]',
  },
  CANCELLED: {
    label: 'ยกเลิก',
    shortLabel: 'ยกเลิก',
    badgeClass: 'bg-[#FDECEC] text-[#A5323A] border-[#F7CACA]',
  },
};
