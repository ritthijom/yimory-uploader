import {
  authenticateAdminRequest,
  generateSecureToken,
  sanitizeOrderForCustomer,
  sha256Hex,
} from '../../_lib/auth';
import type { Env } from '../../_lib/env';
import { errorResponse, jsonResponse, parseJsonBody } from '../../_lib/http';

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

async function generateNextOrderCode(
  supabase: ReturnType<typeof import('../../_lib/supabase').createAdminSupabase>,
): Promise<string> {
  const now = new Date();
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const prefix = `YM${yy}${mm}-`;

  const { data } = await supabase
    .from('orders')
    .select('order_code')
    .like('order_code', `${prefix}%`)
    .order('order_code', { ascending: false })
    .limit(1);

  let nextSeq = 1;
  if (data && data.length > 0) {
    const lastCode = String(data[0].order_code);
    const suffix = lastCode.slice(prefix.length);
    const parsed = parseInt(suffix, 10);
    if (Number.isFinite(parsed) && parsed >= 1) {
      nextSeq = parsed + 1;
    }
  }

  return `${prefix}${String(nextSeq).padStart(3, '0')}`;
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await authenticateAdminRequest(request, env);
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const statusFilter = url.searchParams.get('status')?.trim();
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
      products ( id, slug, name, layout_type ),
      order_uploads ( id )
    `,
    )
    .order('created_at', { ascending: false })
    .limit(200);

  if (statusFilter && statusFilter !== 'ALL') {
    query = query.eq('status', statusFilter);
  }

  if (q) {
    const safeQ = q.replace(/[%_,]/g, '');
    query = query.or(
      `order_code.ilike.%${safeQ}%,customer_name.ilike.%${safeQ}%,external_ref.ilike.%${safeQ}%`,
    );
  }

  const { data: orders, error } = await query;
  if (error) {
    return errorResponse('ไม่สามารถโหลดรายการออเดอร์ได้', 500, 'DB_ERROR');
  }

  // นับจำนวนช่องทั้งหมดของแต่ละสินค้าเพื่อให้แสดงความคืบหน้า เช่น 13/13
  const { data: slotCounts } = await auth.supabase
    .from('product_slots')
    .select('product_id, is_required');

  const productSlotTotals = new Map<string, { total: number; required: number }>();
  for (const row of slotCounts ?? []) {
    const cur = productSlotTotals.get(row.product_id) ?? { total: 0, required: 0 };
    cur.total += 1;
    if (row.is_required) cur.required += 1;
    productSlotTotals.set(row.product_id, cur);
  }

  const formatted = (orders ?? []).map((row) => {
    const uploadsArr = Array.isArray(row.order_uploads) ? row.order_uploads : [];
    const counts = productSlotTotals.get(row.product_id) ?? { total: 0, required: 0 };
    const { order_uploads: _u, ...rest } = row;
    return {
      ...rest,
      upload_count: uploadsArr.length,
      total_slots: counts.total,
      required_slots: counts.required,
    };
  });

  return jsonResponse({
    admin: auth.admin,
    orders: formatted,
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
      .select('id, slug, name, variants')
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

  const orderCode =
    body.orderCode?.trim().toUpperCase() || (await generateNextOrderCode(auth.supabase));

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

  const { data: created, error: insertError } = await auth.supabase
    .from('orders')
    .insert({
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
      status: 'PENDING_UPLOAD',
      ...(createdAtIso ? { created_at: createdAtIso } : {}),
    })
    .select('*')
    .single();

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
      order: {
        ...sanitizeOrderForCustomer(created),
        upload_link_path: uploadPath,
      },
      uploadToken: rawToken,
      uploadPath,
    },
    201,
  );
};
