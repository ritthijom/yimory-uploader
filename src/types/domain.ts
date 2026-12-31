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

export interface ProductLayoutConfig {
  cols?: number;
  rows?: number;
  aspectRatio?: string;
  exportOrder?: string;
  skuCode?: string;
  basePrice?: number;
  slotCount?: number;
  pairPricing?: PairPricingConfig;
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

export interface CustomerOrderPayload {
  order: Order;
  product: Product;
  slots: ProductSlot[];
  fields: ProductField[];
  uploads: OrderUpload[];
  proofs?: OrderProof[];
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
}

export const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; badgeClass: string }
> = {
  PENDING_UPLOAD: {
    label: 'รอส่งรูปภาพ',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  SUBMITTED: {
    label: 'ส่งรูปครบแล้ว',
    badgeClass: 'bg-yimory-coral-soft text-yimory-coral border-yimory-coral/30',
  },
  DRAFTING: {
    label: 'กำลังออกแบบ',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  WAITING_APPROVAL: {
    label: 'รอลูกค้าตรวจแบบ',
    badgeClass: 'bg-purple-50 text-purple-800 border-purple-200',
  },
  APPROVED: {
    label: 'ยืนยันแบบแล้ว',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  PRINTING: {
    label: 'กำลังผลิต/พิมพ์',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  SHIPPED: {
    label: 'จัดส่งแล้ว',
    badgeClass: 'bg-stone-100 text-stone-700 border-stone-200',
  },
  CANCELLED: {
    label: 'ยกเลิก',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
};
