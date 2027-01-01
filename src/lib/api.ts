import type {
  AdminOrderListItem,
  CustomerOrderPayload,
  ExportUrlsResponse,
  Order,
  OrderChannel,
  OrderProof,
  OrderStatus,
  OrderUpload,
  PairPricingConfig,
  Product,
  ProductFeaturesConfig,
  ProductSlot,
} from '../types/domain';

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: unknown;

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      data.error || `เกิดข้อผิดพลาด (HTTP ${res.status})`,
      res.status,
      data.code,
      data.details,
    );
  }
  return data as T;
}

// ============================================================
// Customer API (ใช้ header x-order-token)
// ============================================================
function customerHeaders(token: string, hasBody = false): Record<string, string> {
  return {
    'x-order-token': token,
    ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
  };
}

export function fetchCustomerOrder(orderCode: string, token: string): Promise<CustomerOrderPayload> {
  return requestJson<CustomerOrderPayload>(`/api/orders/${encodeURIComponent(orderCode)}`, {
    method: 'GET',
    headers: customerHeaders(token),
  });
}

export function patchCustomerOrder(
  orderCode: string,
  token: string,
  payload: {
    selected_variant?: Record<string, string>;
    field_values?: Record<string, string>;
    customer_note?: string | null;
  },
): Promise<{ order: Order }> {
  return requestJson<{ order: Order }>(`/api/orders/${encodeURIComponent(orderCode)}`, {
    method: 'PATCH',
    headers: customerHeaders(token, true),
    body: JSON.stringify(payload),
  });
}

export function requestUploadPresignedUrls(
  orderCode: string,
  token: string,
  payload: {
    slotId: string;
    mimeType: string;
    fileSizeBytes: number;
    thumbMimeType: string;
    thumbSizeBytes: number;
  },
): Promise<{
  slotId: string;
  originalKey: string;
  thumbKey: string;
  originalUploadUrl: string;
  thumbUploadUrl: string;
  expiresInSeconds: number;
}> {
  return requestJson(`/api/orders/${encodeURIComponent(orderCode)}/upload-url`, {
    method: 'POST',
    headers: customerHeaders(token, true),
    body: JSON.stringify(payload),
  });
}

export function confirmSlotUpload(
  orderCode: string,
  token: string,
  payload: {
    slotId: string;
    originalKey: string;
    thumbKey: string;
    originalFilename: string;
    fileHash: string;
    mimeType: string;
    width: number;
    height: number;
  },
): Promise<{ upload: OrderUpload }> {
  return requestJson(`/api/orders/${encodeURIComponent(orderCode)}/upload-confirm`, {
    method: 'POST',
    headers: customerHeaders(token, true),
    body: JSON.stringify(payload),
  });
}

export function swapOrderSlots(
  orderCode: string,
  token: string,
  slotAId: string,
  slotBId: string,
): Promise<{ uploads: OrderUpload[] }> {
  return requestJson(`/api/orders/${encodeURIComponent(orderCode)}/swap`, {
    method: 'POST',
    headers: customerHeaders(token, true),
    body: JSON.stringify({ slotAId, slotBId }),
  });
}

export function deleteSlotUpload(
  orderCode: string,
  token: string,
  slotId: string,
): Promise<{ deleted: boolean; slotId: string }> {
  return requestJson(
    `/api/orders/${encodeURIComponent(orderCode)}/upload-delete?slotId=${encodeURIComponent(slotId)}`,
    {
      method: 'DELETE',
      headers: customerHeaders(token),
    },
  );
}

export function duplicateOrderSlot(
  orderCode: string,
  token: string,
  sourceSlotId: string,
  targetSlotId: string,
): Promise<{ upload: OrderUpload }> {
  return requestJson(`/api/orders/${encodeURIComponent(orderCode)}/duplicate-slot`, {
    method: 'POST',
    headers: customerHeaders(token, true),
    body: JSON.stringify({ sourceSlotId, targetSlotId }),
  });
}

export function ensureOrderSlots(
  orderCode: string,
  token: string,
  targetCount: number,
): Promise<{ slots: ProductSlot[] }> {
  return requestJson(`/api/orders/${encodeURIComponent(orderCode)}/ensure-slots`, {
    method: 'POST',
    headers: customerHeaders(token, true),
    body: JSON.stringify({ targetCount }),
  });
}

export function addCustomerOrderItem(
  orderCode: string,
  token: string,
  payload?: { productId?: string; itemLabel?: string },
): Promise<{ addedOrderCode: string; bundleTotal: number }> {
  return requestJson(`/api/orders/${encodeURIComponent(orderCode)}/add-item`, {
    method: 'POST',
    headers: customerHeaders(token, true),
    body: JSON.stringify(payload ?? {}),
  });
}

export function submitCustomerOrder(
  orderCode: string,
  token: string,
  allowIncomplete = false,
): Promise<{ order: Order }> {
  return requestJson(`/api/orders/${encodeURIComponent(orderCode)}/submit`, {
    method: 'POST',
    headers: customerHeaders(token, true),
    body: JSON.stringify({ allowIncomplete }),
  });
}

export function respondToOrderProof(
  orderCode: string,
  token: string,
  payload: {
    proofId: string;
    decision: 'APPROVED' | 'REVISION';
    feedback?: string;
  },
): Promise<{ proof: OrderProof; order: Order }> {
  return requestJson(`/api/orders/${encodeURIComponent(orderCode)}/proof-respond`, {
    method: 'POST',
    headers: customerHeaders(token, true),
    body: JSON.stringify(payload),
  });
}

// ============================================================
// Admin API (ใช้ Authorization: Bearer <Supabase JWT>)
// ============================================================
function adminHeaders(jwt: string, hasBody = false): Record<string, string> {
  return {
    Authorization: `Bearer ${jwt}`,
    ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
  };
}

export function fetchAdminProducts(
  jwt: string,
  options?: { includeInactive?: boolean },
): Promise<{ products: Product[] }> {
  const qs = options?.includeInactive ? '?includeInactive=1' : '';
  return requestJson(`/api/admin/products${qs}`, {
    method: 'GET',
    headers: adminHeaders(jwt),
  });
}

export function createAdminProduct(
  jwt: string,
  payload: {
    name: string;
    basePrice: number;
    skuCode?: string;
    layoutType: 'single_canvas' | 'grid' | 'unlimited_pairs' | 'grid_ring' | 'clock_ring';
    slotCount?: number;
    pairPricing?: PairPricingConfig;
    features?: ProductFeaturesConfig;
    variants?: Product['variants'];
  },
): Promise<{ product: Product }> {
  return requestJson('/api/admin/products', {
    method: 'POST',
    headers: adminHeaders(jwt, true),
    body: JSON.stringify(payload),
  });
}

export function updateAdminProduct(
  jwt: string,
  payload: {
    productId: string;
    name?: string;
    basePrice?: number;
    skuCode?: string;
    isActive?: boolean;
    pairPricing?: PairPricingConfig;
    features?: ProductFeaturesConfig;
    variants?: Product['variants'];
  },
): Promise<{ product: Product }> {
  return requestJson('/api/admin/products', {
    method: 'PATCH',
    headers: adminHeaders(jwt, true),
    body: JSON.stringify(payload),
  });
}

export function updateAdminProductVariants(
  jwt: string,
  productId: string,
  variants: Product['variants'],
  skuCode?: string,
): Promise<{ product: Product }> {
  return updateAdminProduct(jwt, { productId, variants, skuCode });
}

export function fetchAdminOrders(
  jwt: string,
  params?: { status?: string; channel?: string; productId?: string; q?: string },
): Promise<{
  admin: { email: string; display_name: string | null };
  orders: AdminOrderListItem[];
  meta?: { storeSubmittedCount: number; totalMatching: number };
}> {
  const sp = new URLSearchParams();
  if (params?.status && params.status !== 'ALL') sp.set('status', params.status);
  if (params?.channel && params.channel !== 'ALL') sp.set('channel', params.channel);
  if (params?.productId && params.productId !== 'ALL') sp.set('productId', params.productId);
  if (params?.q?.trim()) sp.set('q', params.q.trim());
  const qs = sp.toString() ? `?${sp.toString()}` : '';
  return requestJson(`/api/admin/orders${qs}`, {
    method: 'GET',
    headers: adminHeaders(jwt),
  });
}

export interface CreateAdminOrderItemInput {
  productId: string;
  selectedVariant?: Record<string, string>;
  initialFrameCount?: number;
  itemLabel?: string;
}

export interface CreateAdminOrderEconomicsInput {
  subtotal: number;
  shippingFee: number;
  discount: number;
  codFee?: number;
  grandTotal: number;
  paymentMethod?: 'TRANSFER' | 'COD';
}

export function createAdminOrder(
  jwt: string,
  payload: {
    orderCode?: string;
    productId: string;
    channel: OrderChannel;
    orderDate?: string;
    externalRef?: string;
    customerName?: string;
    selectedVariant?: Record<string, string>;
    initialFrameCount?: number;
    initialStatus?: 'PENDING_UPLOAD' | 'PENDING_PAYMENT';
    customerNote?: string;
    items?: CreateAdminOrderItemInput[];
    economics?: CreateAdminOrderEconomicsInput;
  },
): Promise<{
  order: Order;
  bundleOrders?: Order[];
  uploadToken: string;
  uploadPath: string;
}> {
  return requestJson('/api/admin/orders', {
    method: 'POST',
    headers: adminHeaders(jwt, true),
    body: JSON.stringify(payload),
  });
}

export function fetchAdminOrderDetail(
  jwt: string,
  orderCode: string,
): Promise<CustomerOrderPayload> {
  return requestJson<CustomerOrderPayload>(
    `/api/admin/orders/${encodeURIComponent(orderCode)}`,
    {
      method: 'GET',
      headers: adminHeaders(jwt),
    },
  );
}

export function patchAdminOrder(
  jwt: string,
  orderCode: string,
  payload: {
    status?: OrderStatus;
    product_id?: string;
    initial_frame_count?: number;
    channel?: OrderChannel;
    customer_name?: string | null;
    external_ref?: string | null;
    customer_note?: string | null;
    selected_variant?: Record<string, string>;
    field_values?: Record<string, string>;
    bundle_item_updates?: Array<{
      order_code: string;
      product_id?: string;
      item_label?: string | null;
      initial_frame_count?: number;
    }>;
    add_bundle_items?: Array<{
      product_id: string;
      item_label?: string | null;
      initial_frame_count?: number;
    }>;
  },
): Promise<{ order: Order }> {
  return requestJson(`/api/admin/orders/${encodeURIComponent(orderCode)}`, {
    method: 'PATCH',
    headers: adminHeaders(jwt, true),
    body: JSON.stringify(payload),
  });
}

export function adminRequestSlotUploadUrls(
  jwt: string,
  orderCode: string,
  payload: {
    slotId: string;
    mimeType: string;
    fileSizeBytes: number;
    thumbMimeType: string;
    thumbSizeBytes: number;
  },
): Promise<{
  slotId: string;
  originalKey: string;
  thumbKey: string;
  originalUploadUrl: string;
  thumbUploadUrl: string;
  expiresInSeconds: number;
}> {
  return requestJson(`/api/orders/${encodeURIComponent(orderCode)}/upload-url`, {
    method: 'POST',
    headers: adminHeaders(jwt, true),
    body: JSON.stringify(payload),
  });
}

export function adminConfirmSlotUpload(
  jwt: string,
  orderCode: string,
  payload: {
    slotId: string;
    originalKey: string;
    thumbKey: string;
    originalFilename: string;
    fileHash: string;
    mimeType: string;
    width: number | null;
    height: number | null;
  },
): Promise<{ upload: OrderUpload }> {
  return requestJson(`/api/orders/${encodeURIComponent(orderCode)}/upload-confirm`, {
    method: 'POST',
    headers: adminHeaders(jwt, true),
    body: JSON.stringify(payload),
  });
}

export function adminDeleteSlotUpload(
  jwt: string,
  orderCode: string,
  slotId: string,
): Promise<{ deleted: boolean; slotId: string }> {
  return requestJson(
    `/api/orders/${encodeURIComponent(orderCode)}/upload-delete?slotId=${encodeURIComponent(slotId)}`,
    {
      method: 'DELETE',
      headers: adminHeaders(jwt),
    },
  );
}

export function deleteAdminOrder(
  jwt: string,
  orderCode: string,
  mode: 'files_only' | 'full' = 'full',
): Promise<{
  deleted: boolean;
  mode: 'files_only' | 'full';
  orderCode: string;
  deletedR2ObjectsCount: number;
}> {
  return requestJson(
    `/api/admin/orders/${encodeURIComponent(orderCode)}?mode=${mode}`,
    {
      method: 'DELETE',
      headers: adminHeaders(jwt),
    },
  );
}

export function fetchAdminExportUrls(
  jwt: string,
  orderCode: string,
): Promise<ExportUrlsResponse> {
  return requestJson(`/api/admin/orders/${encodeURIComponent(orderCode)}/export-urls`, {
    method: 'GET',
    headers: adminHeaders(jwt),
  });
}

export function requestAdminProofUploadUrl(
  jwt: string,
  orderCode: string,
  payload: { mimeType: string; fileSizeBytes: number },
): Promise<{ version: number; proofKey: string; uploadUrl: string; expiresInSeconds: number }> {
  return requestJson(`/api/admin/orders/${encodeURIComponent(orderCode)}/proof-url`, {
    method: 'POST',
    headers: adminHeaders(jwt, true),
    body: JSON.stringify(payload),
  });
}

export function confirmAdminProofUpload(
  jwt: string,
  orderCode: string,
  payload: { version: number; proofKey: string },
): Promise<{ proof: OrderProof; order: Order }> {
  return requestJson(`/api/admin/orders/${encodeURIComponent(orderCode)}/proof-confirm`, {
    method: 'POST',
    headers: adminHeaders(jwt, true),
    body: JSON.stringify(payload),
  });
}
