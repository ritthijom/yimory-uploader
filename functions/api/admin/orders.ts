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
  getBundleId,
  getBundleItemIndex,
  isBundleChild,
  parseBundleChildren,
} from '../../_lib/bundle';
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
      | { id: string; slug: string; name: string; layout_type: string; layout_config?: Record<string, unknown> }
      | null;
    const isUnlimited =
      prod?.layout_type === 'unlimited_pairs' || prod?.slug === 'frame-4x6-pair';
    const { order_uploads: _u, ...rest } = row;
    const fv = (rest.field_values as Record<string, string> | null) ?? null;
    const effectiveStatus = resolveEffectiveOrderStatus({
      status: String(rest.status ?? ''),
      field_values: fv,
    });
    return {
      ...rest,
      products: prod,
      status: effectiveStatus,
      upload_count: uploadsArr.length,
      total_slots: isUnlimited
        ? Math.max(2, Math.ceil(uploadsArr.length / 2) * 2)
        : counts.total,
      required_slots: isUnlimited ? 2 : counts.required,
    };
  });

  // Group multi-item bundle children under their primary parent order
  const childrenByBundleId = new Map<string, typeof formattedRaw>();
  for (const row of formattedRaw) {
    const fv = (row.field_values as Record<string, string> | null) ?? null;
    if (isBundleChild({ field_values: fv })) {
      const bId = getBundleId({ order_code: row.order_code, field_values: fv });
      if (bId) {
        const list = childrenByBundleId.get(bId) ?? [];
        list.push(row);
        childrenByBundleId.set(bId, list);
      }
    }
  }

  const groupedTopLevel = formattedRaw
    .filter((row) => {
      const fv = (row.field_values as Record<string, string> | null) ?? null;
      if (!isBundleChild({ field_values: fv })) return true;
      // Keep orphan child visible only if its parent isn't in the result set
      const bId = getBundleId({ order_code: row.order_code, field_values: fv });
      return !bId || !formattedRaw.some((p) => p.order_code === bId);
    })
    .map((row) => {
      const children = childrenByBundleId.get(row.order_code) ?? [];
      if (children.length === 0) return row;

      const allMembers = [row, ...children].sort(
        (a, b) =>
          getBundleItemIndex({ field_values: a.field_values as Record<string, string> | null }) -
          getBundleItemIndex({ field_values: b.field_values as Record<string, string> | null }),
      );

      const bundleItems = allMembers.map((m, idx) => {
        const mFv = (m.field_values as Record<string, string> | null) ?? null;
        return {
          order_code: m.order_code,
          product_id: m.product_id,
          product_name: m.products?.name ?? 'สินค้า',
          product_slug: m.products?.slug ?? '',
          layout_type: m.products?.layout_type ?? 'grid',
          item_index: idx + 1,
          item_label: mFv?._bundle_label || null,
          upload_count: m.upload_count,
          total_slots: m.total_slots,
          required_slots: m.required_slots,
          status: m.status,
        };
      });

      const totalUploads = bundleItems.reduce((sum, it) => sum + it.upload_count, 0);
      const totalSlots = bundleItems.reduce((sum, it) => sum + it.total_slots, 0);
      const requiredSlots = bundleItems.reduce((sum, it) => sum + it.required_slots, 0);

      return {
        ...row,
        upload_count: totalUploads,
        total_slots: totalSlots,
        required_slots: requiredSlots,
        bundle_items: bundleItems,
      };
    });

  const formatted =
    statusFilter && statusFilter !== 'ALL'
      ? groupedTopLevel.filter((row) => row.status === statusFilter)
      : groupedTopLevel;

  const effectiveSubmittedInList = groupedTopLevel.filter((row) => row.status === 'SUBMITTED').length;

  return jsonResponse({
    admin: auth.admin,
    orders: formatted,
    meta: {
      storeSubmittedCount:
        !statusFilter || statusFilter === 'ALL'
          ? effectiveSubmittedInList
          : storeSubmittedCount,
      totalMatching: formatted.length,
    },
  });
};

interface CreateOrderItemInput {
  productId: string;
  selectedVariant?: Record<string, string>;
  initialFrameCount?: number;
  itemLabel?: string;
}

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
  items?: CreateOrderItemInput[];
  economics?: {
    subtotal?: number;
    shippingFee?: number;
    discount?: number;
    codFee?: number;
    grandTotal?: number;
    paymentMethod?: 'TRANSFER' | 'COD';
  };
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await authenticateAdminRequest(request, env);
  if (!auth.ok) return auth.response;

  const body = await parseJsonBody<CreateOrderBody>(request);
  const normalizedItems: CreateOrderItemInput[] =
    Array.isArray(body?.items) && body!.items.length > 0
      ? body!.items.filter((it) => Boolean(it?.productId))
      : body?.productId
        ? [
            {
              productId: body.productId,
              selectedVariant: body.selectedVariant,
              initialFrameCount: body.initialFrameCount,
            },
          ]
        : [];

  if (!body || normalizedItems.length === 0) {
    return errorResponse('กรุณาเลือกสินค้าอย่างน้อย 1 รายการ', 400, 'MISSING_PRODUCT');
  }

  const channel = body.channel ?? 'FB';
  if (!VALID_CHANNELS.has(channel)) {
    return errorResponse('ช่องทางสั่งซื้อไม่ถูกต้อง (FB / LINE / SP / TM / DIRECT)', 400, 'INVALID_CHANNEL');
  }

  const uniqueProductIds = Array.from(new Set(normalizedItems.map((it) => it.productId)));
  const [productsRes, fieldsRes] = await Promise.all([
    auth.supabase
      .from('products')
      .select('id, slug, name, layout_type, layout_config, variants')
      .in('id', uniqueProductIds),
    auth.supabase
      .from('product_fields')
      .select('product_id, field_key, default_value')
      .in('product_id', uniqueProductIds),
  ]);

  if (productsRes.error || !productsRes.data || productsRes.data.length === 0) {
    return errorResponse('ไม่พบสินค้าที่เลือก', 404, 'PRODUCT_NOT_FOUND');
  }

  const productById = new Map(productsRes.data.map((p) => [p.id, p]));
  const fieldsByProductId = new Map<string, Array<{ field_key: string; default_value: string | null }>>();
  for (const f of fieldsRes.data ?? []) {
    const arr = fieldsByProductId.get(f.product_id) ?? [];
    arr.push(f);
    fieldsByProductId.set(f.product_id, arr);
  }

  const primaryItem = normalizedItems[0];
  const primaryProduct = productById.get(primaryItem.productId);
  if (!primaryProduct) {
    return errorResponse('ไม่พบสินค้าชิ้นแรกที่เลือก', 404, 'PRODUCT_NOT_FOUND');
  }

  const buildItemDefaults = async (item: CreateOrderItemInput) => {
    const prod = productById.get(item.productId);
    if (!prod) throw new Error('PRODUCT_NOT_FOUND');

    const defaultVariant: Record<string, string> = {};
    const variantDefs = (prod.variants ?? []) as ProductVariantDef[];
    for (const v of variantDefs) {
      if (v.default) {
        defaultVariant[v.key] = v.default;
      } else if (v.options && v.options.length > 0) {
        defaultVariant[v.key] = v.options[0].value;
      }
    }

    const defaultFieldValues: Record<string, string> = {};
    for (const f of fieldsByProductId.get(prod.id) ?? []) {
      if (f.default_value) {
        defaultFieldValues[f.field_key] = f.default_value;
      }
    }

    const isUnlimited4x6 =
      prod.layout_type === FRAME_4X6_LAYOUT_TYPE || prod.slug === FRAME_4X6_SLUG;
    if (
      isUnlimited4x6 &&
      typeof item.initialFrameCount === 'number' &&
      Number.isFinite(item.initialFrameCount)
    ) {
      const cleanFrames = Math.min(500, Math.max(2, Math.ceil(item.initialFrameCount / 2) * 2));
      defaultFieldValues.initial_frame_count = String(cleanFrames);
      await ensureDynamicSlotsUpTo(auth.supabase, prod.id, cleanFrames);
    }

    return {
      prod,
      mergedVariant: {
        ...defaultVariant,
        ...(item.selectedVariant ?? {}),
      },
      defaultFieldValues,
    };
  };

  let preparedItems;
  try {
    preparedItems = await Promise.all(normalizedItems.map((it) => buildItemDefaults(it)));
  } catch {
    return errorResponse('ไม่พบสินค้าบางรายการที่เลือก', 404, 'PRODUCT_NOT_FOUND');
  }

  const primaryLayoutConfig = (primaryProduct.layout_config ?? {}) as { skuCode?: string };
  const primaryOrderCode =
    body.orderCode?.trim().toUpperCase() ||
    (await generateNextOrderCode(auth.supabase, {
      productSlug: primaryProduct.slug,
      customSkuCode: primaryLayoutConfig.skuCode,
      frameColor: preparedItems[0].mergedVariant.frame_color,
      orderDate: body.orderDate,
    }));

  const rawToken = generateSecureToken(32);
  const accessTokenHash = await sha256Hex(rawToken);
  const uploadPath = `/u?order=${encodeURIComponent(primaryOrderCode)}&token=${encodeURIComponent(rawToken)}`;

  let createdAtIso: string | undefined;
  if (body.orderDate && /^\d{4}-\d{2}-\d{2}$/.test(body.orderDate.trim())) {
    const todayBkk = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
    if (body.orderDate.trim() !== todayBkk) {
      createdAtIso = `${body.orderDate.trim()}T05:00:00.000Z`;
    }
  }

  const requestedStatus =
    body.initialStatus === PENDING_PAYMENT_STATUS ? PENDING_PAYMENT_STATUS : 'PENDING_UPLOAD';
  const isBundle = preparedItems.length >= 2;
  const childCodes = isBundle
    ? preparedItems.slice(1).map((_, i) => `${primaryOrderCode}-${i + 2}`)
    : [];

  const insertSingleRow = async (
    code: string,
    idx: number,
    prep: (typeof preparedItems)[number],
    rawItem: CreateOrderItemInput,
  ) => {
    const fv: Record<string, string> = {
      ...prep.defaultFieldValues,
    };
    if (idx === 0 && body.economics && typeof body.economics === 'object') {
      const safeNum = (v: unknown) => {
        const n = typeof v === 'number' ? v : Number(v);
        return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
      };
      const sub = safeNum(body.economics.subtotal);
      const ship = safeNum(body.economics.shippingFee);
      const disc = safeNum(body.economics.discount);
      const cod = safeNum(body.economics.codFee);
      const tot =
        body.economics.grandTotal !== undefined
          ? safeNum(body.economics.grandTotal)
          : Math.max(0, sub + ship + cod - disc);
      fv._econ_subtotal = String(sub);
      fv._econ_shipping = String(ship);
      fv._econ_discount = String(disc);
      fv._econ_cod = String(cod);
      fv._econ_total = String(tot);
      fv._econ_payment_method = body.economics.paymentMethod === 'COD' ? 'COD' : 'TRANSFER';
    }
    if (isBundle) {
      fv._bundle_id = primaryOrderCode;
      fv._bundle_role = idx === 0 ? 'primary' : 'child';
      fv._bundle_index = String(idx + 1);
      fv._bundle_total = String(preparedItems.length);
      if (rawItem.itemLabel?.trim()) {
        fv._bundle_label = rawItem.itemLabel.trim();
      }
      if (idx === 0) {
        fv._bundle_children = JSON.stringify(childCodes);
      }
    }

    const rowPayload = {
      order_code: code,
      access_token_hash: accessTokenHash,
      upload_link_path: uploadPath,
      channel,
      external_ref: body.externalRef?.trim() || null,
      customer_name: body.customerName?.trim() || null,
      product_id: prep.prod.id,
      selected_variant: prep.mergedVariant,
      field_values: fv,
      customer_note: body.customerNote?.trim() || null,
      status: requestedStatus,
      ...(createdAtIso ? { created_at: createdAtIso } : {}),
    };

    let { data: created, error: insertError } = await auth.supabase
      .from('orders')
      .insert(rowPayload)
      .select('*')
      .single();

    if (insertError?.code === '23514' && requestedStatus === PENDING_PAYMENT_STATUS) {
      const retry = await auth.supabase
        .from('orders')
        .insert({
          ...rowPayload,
          status: 'PENDING_UPLOAD',
          field_values: {
            ...fv,
            status_override: PENDING_PAYMENT_STATUS,
          },
        })
        .select('*')
        .single();
      created = retry.data;
      insertError = retry.error;
    }

    return { created, insertError };
  };

  const createdRows = [];
  for (let i = 0; i < preparedItems.length; i++) {
    const code = i === 0 ? primaryOrderCode : childCodes[i - 1];
    const { created, insertError } = await insertSingleRow(
      code,
      i,
      preparedItems[i],
      normalizedItems[i],
    );
    if (insertError || !created) {
      // Roll back previously inserted rows in this bundle on failure
      if (createdRows.length > 0) {
        await auth.supabase
          .from('orders')
          .delete()
          .in(
            'id',
            createdRows.map((r) => r.id),
          );
      }
      if (insertError?.code === '23505') {
        return errorResponse(
          `รหัสออเดอร์ ${code} มีอยู่ในระบบแล้ว กรุณาใช้รหัสอื่น`,
          409,
          'DUPLICATE_ORDER_CODE',
        );
      }
      return errorResponse('ไม่สามารถสร้างออเดอร์ได้', 500, 'DB_ERROR');
    }
    createdRows.push(created);
  }

  const sanitizedList = createdRows.map((r) =>
    applyEffectiveStatusToOrder({
      ...sanitizeOrderForCustomer(r),
      upload_link_path: uploadPath,
    }),
  );

  // Also ensure unused import parseBundleChildren is referenced cleanly if needed
  void parseBundleChildren;

  return jsonResponse(
    {
      order: sanitizedList[0],
      ...(isBundle ? { bundleOrders: sanitizedList } : {}),
      uploadToken: rawToken,
      uploadPath,
    },
    201,
  );
};
