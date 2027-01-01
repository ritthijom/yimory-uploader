import {
  authenticateAdminRequest,
  generateSecureToken,
  sanitizeOrderForCustomer,
  sha256Hex,
} from '../../_lib/auth';
import {
  ensureDynamicSlotsUpTo,
  FRAME_4X6_LAYOUT_TYPE,
  FRAME_4X6_SLUG,
} from '../../_lib/ensureFrame4x6';
import type { Env } from '../../_lib/env';
import { errorResponse, jsonResponse, parseJsonBody } from '../../_lib/http';
import {
  applyEffectiveStatusToOrder,
  PENDING_PAYMENT_STATUS,
  resolveEffectiveOrderStatus,
} from '../../_lib/orderStatus';

const VALID_CHANNELS = new Set([
  'FB',
  'LINE',
  'SP',
  'TM',
  'DIRECT',
  'FACEBOOK',
  'SHOPEE',
]);

interface ProductVariantDef {
  key: string;
  default?: string;
  options?: { value: string; label: string }[];
}

const PRODUCT_SKU_MAP: Record<string, string> = {
  'frame-12m': '12FYF',
  'frame-clock-12m': '12CLF',
  'frame-pet-1slot': '01PTF',
  'frame-4x6-pair': '46WF',
};

function getProductSkuCode(slug: string, customSkuCode?: string): string {
  const custom = (customSkuCode ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (custom) return custom;
  if (PRODUCT_SKU_MAP[slug]) return PRODUCT_SKU_MAP[slug];
  const cleaned = slug.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return (cleaned.slice(0, 5) || 'YMF').padEnd(3, 'F');
}

function getFrameColorCode(frameColor?: string): string {
  const c = (frameColor ?? '').trim().toLowerCase();
  if (!c) return 'X';
  if (c === 'white') return 'W';
  if (c === 'natural_wood' || c === 'natural') return 'N';
  return c[0].toUpperCase();
}

function getYYMMFromOrderDate(orderDate?: string): string {
  if (orderDate && /^\d{4}-\d{2}-\d{2}$/.test(orderDate.trim())) {
    const [yyyy, mm] = orderDate.trim().split('-');
    return `${yyyy.slice(-2)}${mm}`;
  }
  const nowBkk = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const yy = String(nowBkk.getUTCFullYear()).slice(-2);
  const mm = String(nowBkk.getUTCMonth() + 1).padStart(2, '0');
  return `${yy}${mm}`;
}

async function generateNextOrderCode(
  supabase: ReturnType<typeof import('../../_lib/supabase').createAdminSupabase>,
  opts: { productSlug: string; customSkuCode?: string; frameColor?: string; orderDate?: string },
): Promise<string> {
  const yymm = getYYMMFromOrderDate(opts.orderDate);
  const sku = getProductSkuCode(opts.productSlug, opts.customSkuCode);
  const colorCode = getFrameColorCode(opts.frameColor);
  const prefix = `${yymm}${sku}${colorCode}-`;

  // รีเซ็ตเลขลำดับ 0001 ใหม่ทุกเดือน (นับต่อเนื่องทุกออเดอร์ในเดือน YYMM เดียวกัน)
  const { data } = await supabase
    .from('orders')
    .select('order_code')
    .like('order_code', `${yymm}%-%`);

  let maxSeq = 0;
  for (const row of data ?? []) {
    const code = String(row.order_code ?? '');
    const dashIdx = code.lastIndexOf('-');
    if (dashIdx >= 0) {
      const num = parseInt(code.slice(dashIdx + 1), 10);
      if (Number.isFinite(num) && num > maxSeq) {
        maxSeq = num;
      }
    }
  }

  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await authenticateAdminRequest(request, env);
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const statusFilter = url.searchParams.get('status')?.trim();
  const channelFilter = url.searchParams.get('channel')?.trim();
  const productIdFilter = url.searchParams.get('productId')?.trim();
  const q = url.searchParams.get('q')?.trim();

  let query = auth.supabase
    .from('orders')
    .select(
      `
      id,
      order_code,
      channel,
      external_ref,
      customer_name,
      product_id,
      selected_variant,
      field_values,
      customer_note,
      upload_link_path,
      status,
      submitted_at,
      shipped_at,
      created_at,
      updated_at,
      products ( id, slug, name, layout_type, layout_config ),
      order_uploads ( id )
    `,
    )
    .order('created_at', { ascending: false })
    .limit(500);

  if (statusFilter && statusFilter !== 'ALL' && statusFilter !== PENDING_PAYMENT_STATUS) {
    query = query.eq('status', statusFilter);
  }

  if (channelFilter && channelFilter !== 'ALL') {
    query = query.eq('channel', channelFilter);
  }

  if (productIdFilter && productIdFilter !== 'ALL') {
    query = query.eq('product_id', productIdFilter);
  }

  if (q) {
    const safeQ = q.replace(/[%_,]/g, '');
    query = query.or(
      `order_code.ilike.%${safeQ}%,customer_name.ilike.%${safeQ}%,external_ref.ilike.%${safeQ}%`,
    );
  }

  const [ordersRes, slotCountsRes, submittedCountRes] = await Promise.all([
    query,
    auth.supabase.from('product_slots').select('product_id, is_required'),
    auth.supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'SUBMITTED'),
  ]);

  if (ordersRes.error) {
    return errorResponse('ไม่สามารถโหลดรายการออเดอร์ได้', 500, 'DB_ERROR');
  }

  const orders = ordersRes.data;
  const slotCounts = slotCountsRes.data;
  const storeSubmittedCount = submittedCountRes.count ?? 0;

  const productSlotTotals = new Map<string, { total: number; required: number }>();
  for (const row of slotCounts ?? []) {
    const cur = productSlotTotals.get(row.product_id) ?? { total: 0, required: 0 };
    cur.total += 1;
    if (row.is_required) cur.required += 1;
    productSlotTotals.set(row.product_id, cur);
  }

  const formattedRaw = (orders ?? []).map((row) => {
    const uploadsArr = Array.isArray(row.order_uploads) ? row.order_uploads : [];
    const counts = productSlotTotals.get(row.product_id) ?? { total: 0, required: 0 };
    const prod = (Array.isArray(row.products) ? row.products[0] : row.products) as
      | { layout_type?: string; slug?: string }
      | null;
    const isUnlimited =
      prod?.layout_type === 'unlimited_pairs' || prod?.slug === 'frame-4x6-pair';
    const { order_uploads: _u, ...rest } = row;
    const effectiveStatus = resolveEffectiveOrderStatus({
      status: String(rest.status ?? ''),
      field_values: (rest.field_values as Record<string, string> | null) ?? null,
    });
    return {
      ...rest,
      status: effectiveStatus,
      upload_count: uploadsArr.length,
      total_slots: isUnlimited
        ? Math.max(2, Math.ceil(uploadsArr.length / 2) * 2)
        : counts.total,
      required_slots: isUnlimited ? 2 : counts.required,
    };
  });

  const formatted =
    statusFilter && statusFilter !== 'ALL'
      ? formattedRaw.filter((row) => row.status === statusFilter)
      : formattedRaw;

  const effectiveSubmittedInList = formattedRaw.filter((row) => row.status === 'SUBMITTED').length;

  return jsonResponse({
    admin: auth.admin,
    orders: formatted,
    meta: {
      storeSubmittedCount:
        !statusFilter || statusFilter === 'ALL'
          ? Math.min(storeSubmittedCount, effectiveSubmittedInList)
          : storeSubmittedCount,
      totalMatching: formatted.length,
    },
  });
};

interface CreateOrderBody {
  orderCode?: string;
  productId?: string;
  channel?: 'FB' | 'LINE' | 'SP' | 'TM' | 'DIRECT' | 'FACEBOOK' | 'SHOPEE';
  orderDate?: string; // YYYY-MM-DD วันที่เปิดงาน
  externalRef?: string;
  customerName?: string;
  selectedVariant?: Record<string, string>;
  initialFrameCount?: number;
  initialStatus?: 'PENDING_UPLOAD' | 'PENDING_PAYMENT';
  customerNote?: string;
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await authenticateAdminRequest(request, env);
  if (!auth.ok) return auth.response;

  const body = await parseJsonBody<CreateOrderBody>(request);
  if (!body || !body.productId) {
    return errorResponse('กรุณาเลือกสินค้า (productId)', 400, 'MISSING_PRODUCT');
  }

  const channel = body.channel ?? 'FB';
  if (!VALID_CHANNELS.has(channel)) {
    return errorResponse('ช่องทางสั่งซื้อไม่ถูกต้อง (FB / LINE / SP / TM / DIRECT)', 400, 'INVALID_CHANNEL');
  }

  const [productRes, fieldsRes] = await Promise.all([
    auth.supabase
      .from('products')
      .select('id, slug, name, layout_type, layout_config, variants')
      .eq('id', body.productId)
      .maybeSingle(),
    auth.supabase
      .from('product_fields')
      .select('field_key, default_value')
      .eq('product_id', body.productId),
  ]);

  if (productRes.error || !productRes.data) {
    return errorResponse('ไม่พบสินค้าที่เลือก', 404, 'PRODUCT_NOT_FOUND');
  }

  const defaultVariant: Record<string, string> = {};
  const variantDefs = (productRes.data.variants ?? []) as ProductVariantDef[];
  for (const v of variantDefs) {
    if (v.default) {
      defaultVariant[v.key] = v.default;
    } else if (v.options && v.options.length > 0) {
      defaultVariant[v.key] = v.options[0].value;
    }
  }

  const defaultFieldValues: Record<string, string> = {};
  for (const f of fieldsRes.data ?? []) {
    if (f.default_value) {
      defaultFieldValues[f.field_key] = f.default_value;
    }
  }

  const isUnlimited4x6 =
    productRes.data.layout_type === FRAME_4X6_LAYOUT_TYPE ||
    productRes.data.slug === FRAME_4X6_SLUG;

  if (isUnlimited4x6 && typeof body.initialFrameCount === 'number' && Number.isFinite(body.initialFrameCount)) {
    const cleanFrames = Math.min(500, Math.max(2, Math.ceil(body.initialFrameCount / 2) * 2));
    defaultFieldValues.initial_frame_count = String(cleanFrames);
    await ensureDynamicSlotsUpTo(auth.supabase, productRes.data.id, cleanFrames);
  }

  const mergedVariant = {
    ...defaultVariant,
    ...(body.selectedVariant ?? {}),
  };

  const productLayoutConfig = (productRes.data.layout_config ?? {}) as { skuCode?: string };

  const orderCode =
    body.orderCode?.trim().toUpperCase() ||
    (await generateNextOrderCode(auth.supabase, {
      productSlug: productRes.data.slug,
      customSkuCode: productLayoutConfig.skuCode,
      frameColor: mergedVariant.frame_color,
      orderDate: body.orderDate,
    }));

  const rawToken = generateSecureToken(32);
  const accessTokenHash = await sha256Hex(rawToken);
  const uploadPath = `/u?order=${encodeURIComponent(orderCode)}&token=${encodeURIComponent(rawToken)}`;

  // รองรับการกำหนดวันที่เปิดงาน (YYYY-MM-DD) โดยใช้คอลัมน์ created_at เดิม
  let createdAtIso: string | undefined;
  if (body.orderDate && /^\d{4}-\d{2}-\d{2}$/.test(body.orderDate.trim())) {
    const todayBkk = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
    if (body.orderDate.trim() !== todayBkk) {
      createdAtIso = `${body.orderDate.trim()}T05:00:00.000Z`;
    }
  }

  const requestedStatus =
    body.initialStatus === PENDING_PAYMENT_STATUS ? PENDING_PAYMENT_STATUS : 'PENDING_UPLOAD';

  const insertPayload = {
    order_code: orderCode,
    access_token_hash: accessTokenHash,
    upload_link_path: uploadPath,
    channel,
    external_ref: body.externalRef?.trim() || null,
    customer_name: body.customerName?.trim() || null,
    product_id: productRes.data.id,
    selected_variant: {
      ...defaultVariant,
      ...(body.selectedVariant ?? {}),
    },
    field_values: defaultFieldValues,
    customer_note: body.customerNote?.trim() || null,
    status: requestedStatus,
    ...(createdAtIso ? { created_at: createdAtIso } : {}),
  };

  let { data: created, error: insertError } = await auth.supabase
    .from('orders')
    .insert(insertPayload)
    .select('*')
    .single();

  // Graceful fallback if DB orders_status_check constraint has not added PENDING_PAYMENT yet
  if (insertError?.code === '23514' && requestedStatus === PENDING_PAYMENT_STATUS) {
    const retry = await auth.supabase
      .from('orders')
      .insert({
        ...insertPayload,
        status: 'PENDING_UPLOAD',
        field_values: {
          ...defaultFieldValues,
          status_override: PENDING_PAYMENT_STATUS,
        },
      })
      .select('*')
      .single();
    created = retry.data;
    insertError = retry.error;
  }

  if (insertError || !created) {
    if (insertError?.code === '23505') {
      return errorResponse(
        `รหัสออเดอร์ ${orderCode} มีอยู่ในระบบแล้ว กรุณาใช้รหัสอื่น`,
        409,
        'DUPLICATE_ORDER_CODE',
      );
    }
    return errorResponse('ไม่สามารถสร้างออเดอร์ได้', 500, 'DB_ERROR');
  }

  return jsonResponse(
    {
      order: applyEffectiveStatusToOrder({
        ...sanitizeOrderForCustomer(created),
        upload_link_path: uploadPath,
      }),
      uploadToken: rawToken,
      uploadPath,
    },
    201,
  );
};
