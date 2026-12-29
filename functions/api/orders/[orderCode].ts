import { authenticateOrderRequest, sanitizeOrderForCustomer } from '../../_lib/auth';
import type { Env } from '../../_lib/env';
import { errorResponse, jsonResponse, parseJsonBody } from '../../_lib/http';
import { createPresignedGetUrl } from '../../_lib/r2';

function stripInternalFields(order: ReturnType<typeof sanitizeOrderForCustomer>) {
  const safeFieldValues: Record<string, string> = {};
  for (const [k, v] of Object.entries(order.field_values ?? {})) {
    if (!k.startsWith('_')) {
      safeFieldValues[k] = v;
    }
  }
  return {
    ...order,
    field_values: safeFieldValues,
  };
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env, params }) => {
  const orderCode = String(params.orderCode ?? '').trim();
  if (!orderCode) {
    return errorResponse('ไม่พบรหัสคำสั่งซื้อ', 400, 'INVALID_ORDER_CODE');
  }

  const auth = await authenticateOrderRequest(request, env, orderCode);
  if (!auth.ok) return auth.response;

  const { order, supabase } = auth;

  const [productRes, slotsRes, fieldsRes, uploadsRes, proofsRes] = await Promise.all([
    supabase.from('products').select('*').eq('id', order.product_id).single(),
    supabase
      .from('product_slots')
      .select('*')
      .eq('product_id', order.product_id)
      .order('sort_order', { ascending: true }),
    supabase
      .from('product_fields')
      .select('*')
      .eq('product_id', order.product_id)
      .order('sort_order', { ascending: true }),
    supabase
      .from('order_uploads')
      .select('*')
      .eq('order_id', order.id)
      .order('uploaded_at', { ascending: true }),
    supabase
      .from('order_proofs')
      .select('*')
      .eq('order_id', order.id)
      .order('version', { ascending: false }),
  ]);

  if (productRes.error || !productRes.data) {
    return errorResponse('ไม่พบข้อมูลเทมเพลตสินค้า', 500, 'PRODUCT_NOT_FOUND');
  }
  if (slotsRes.error || fieldsRes.error || uploadsRes.error || proofsRes.error) {
    return errorResponse('ไม่สามารถโหลดข้อมูลรายละเอียดออเดอร์ได้', 500, 'DB_ERROR');
  }

  const [uploadsWithUrls, proofsWithUrls] = await Promise.all([
    Promise.all(
      (uploadsRes.data ?? []).map(async (u) => ({
        ...u,
        thumb_url: await createPresignedGetUrl(env, u.thumb_key, 1800),
      })),
    ),
    Promise.all(
      (proofsRes.data ?? []).map(async (p) => ({
        ...p,
        proof_url: await createPresignedGetUrl(env, p.proof_key, 1800),
      })),
    ),
  ]);

  return jsonResponse({
    order: stripInternalFields(sanitizeOrderForCustomer(order)),
    product: productRes.data,
    slots: slotsRes.data ?? [],
    fields: fieldsRes.data ?? [],
    uploads: uploadsWithUrls,
    proofs: proofsWithUrls,
  });
};

interface PatchOrderBody {
  selected_variant?: Record<string, string>;
  field_values?: Record<string, string>;
  customer_note?: string | null;
}

export const onRequestPatch: PagesFunction<Env> = async ({ request, env, params }) => {
  const orderCode = String(params.orderCode ?? '').trim();
  if (!orderCode) {
    return errorResponse('ไม่พบรหัสคำสั่งซื้อ', 400, 'INVALID_ORDER_CODE');
  }

  const auth = await authenticateOrderRequest(request, env, orderCode);
  if (!auth.ok) return auth.response;

  const { order, supabase } = auth;
  if (order.status !== 'PENDING_UPLOAD') {
    return errorResponse(
      'ออเดอร์นี้ถูกยืนยันส่งรูปแล้ว ไม่สามารถแก้ไขข้อมูลได้',
      409,
      'ORDER_LOCKED',
    );
  }

  const body = await parseJsonBody<PatchOrderBody>(request);
  if (!body) {
    return errorResponse('รูปแบบข้อมูล JSON ไม่ถูกต้อง', 400, 'INVALID_JSON');
  }

  const updates: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };

  if (body.selected_variant && typeof body.selected_variant === 'object') {
    updates.selected_variant = {
      ...(order.selected_variant ?? {}),
      ...body.selected_variant,
    };
  }

  if (body.field_values && typeof body.field_values === 'object') {
    const mergedFields: Record<string, string> = {
      ...(order.field_values ?? {}),
    };
    for (const [k, v] of Object.entries(body.field_values)) {
      if (!k.startsWith('_') && typeof v === 'string') {
        mergedFields[k] = v;
      }
    }
    updates.field_values = mergedFields;
    if (typeof mergedFields.customer_note === 'string') {
      updates.customer_note = mergedFields.customer_note;
    }
  }

  if (body.customer_note !== undefined) {
    updates.customer_note = body.customer_note;
  }

  const { data: updated, error } = await supabase
    .from('orders')
    .update(updates)
    .eq('id', order.id)
    .select('*')
    .single();

  if (error || !updated) {
    return errorResponse('ไม่สามารถบันทึกข้อมูลได้ กรุณาลองใหม่อีกครั้ง', 500, 'DB_ERROR');
  }

  return jsonResponse({
    order: stripInternalFields(sanitizeOrderForCustomer(updated)),
  });
};
