import { authenticateAdminRequest, sanitizeOrderForCustomer } from '../../../_lib/auth';
import type { Env } from '../../../_lib/env';
import { errorResponse, jsonResponse, parseJsonBody } from '../../../_lib/http';
import {
  applyEffectiveStatusToOrder,
  PENDING_PAYMENT_STATUS,
} from '../../../_lib/orderStatus';
import { createPresignedGetUrl, deleteR2Object } from '../../../_lib/r2';

const VALID_STATUSES = new Set([
  'PENDING_PAYMENT',
  'PENDING_UPLOAD',
  'SUBMITTED',
  'DRAFTING',
  'WAITING_APPROVAL',
  'APPROVED',
  'PRINTING',
  'SHIPPED',
  'CANCELLED',
]);

export const onRequestGet: PagesFunction<Env> = async ({ request, env, params }) => {
  const auth = await authenticateAdminRequest(request, env);
  if (!auth.ok) return auth.response;

  const orderCode = String(params.orderCode ?? '').trim();
  const { data: order, error } = await auth.supabase
    .from('orders')
    .select('*')
    .eq('order_code', orderCode)
    .maybeSingle();

  if (error || !order) {
    return errorResponse('ไม่พบคำสั่งซื้อนี้', 404, 'ORDER_NOT_FOUND');
  }

  const [productRes, slotsRes, fieldsRes, uploadsRes, proofsRes] = await Promise.all([
    auth.supabase.from('products').select('*').eq('id', order.product_id).single(),
    auth.supabase
      .from('product_slots')
      .select('*')
      .eq('product_id', order.product_id)
      .order('sort_order', { ascending: true }),
    auth.supabase
      .from('product_fields')
      .select('*')
      .eq('product_id', order.product_id)
      .order('sort_order', { ascending: true }),
    auth.supabase
      .from('order_uploads')
      .select('*')
      .eq('order_id', order.id)
      .order('uploaded_at', { ascending: true }),
    auth.supabase
      .from('order_proofs')
      .select('*')
      .eq('order_id', order.id)
      .order('version', { ascending: false }),
  ]);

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
    order: applyEffectiveStatusToOrder(sanitizeOrderForCustomer(order)),
    product: productRes.data,
    slots: slotsRes.data ?? [],
    fields: fieldsRes.data ?? [],
    uploads: uploadsWithUrls,
    proofs: proofsWithUrls,
  });
};

interface PatchAdminOrderBody {
  status?: string;
  customer_name?: string | null;
  external_ref?: string | null;
  customer_note?: string | null;
  field_values?: Record<string, string>;
}

export const onRequestPatch: PagesFunction<Env> = async ({ request, env, params }) => {
  const auth = await authenticateAdminRequest(request, env);
  if (!auth.ok) return auth.response;

  const orderCode = String(params.orderCode ?? '').trim();
  const body = await parseJsonBody<PatchAdminOrderBody>(request);
  if (!body) {
    return errorResponse('รูปแบบข้อมูลไม่ถูกต้อง', 400, 'INVALID_JSON');
  }

  const updates: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };

  const needsCurrentOrder =
    body.status !== undefined || (body.field_values && typeof body.field_values === 'object');
  const currentOrderRes = needsCurrentOrder
    ? await auth.supabase
        .from('orders')
        .select('status, field_values')
        .eq('order_code', orderCode)
        .maybeSingle()
    : null;

  const existingFieldValues: Record<string, string> = {
    ...((currentOrderRes?.data?.field_values as Record<string, string> | null) ?? {}),
  };

  if (body.field_values && typeof body.field_values === 'object') {
    Object.assign(existingFieldValues, body.field_values);
    updates.field_values = existingFieldValues;
  }

  if (body.status !== undefined) {
    if (!VALID_STATUSES.has(body.status)) {
      return errorResponse('สถานะออเดอร์ไม่ถูกต้อง', 400, 'INVALID_STATUS');
    }

    if (body.status === PENDING_PAYMENT_STATUS) {
      // Clear any previous override before attempting native status write
      const cleanFields = { ...existingFieldValues };
      delete cleanFields.status_override;
      updates.status = PENDING_PAYMENT_STATUS;
      if (existingFieldValues.status_override) {
        updates.field_values = cleanFields;
      }
    } else {
      updates.status = body.status;
      if (body.status === 'SHIPPED') {
        updates.shipped_at = new Date().toISOString();
      }
      if (existingFieldValues.status_override) {
        const cleanFields = { ...existingFieldValues };
        delete cleanFields.status_override;
        updates.field_values = cleanFields;
      }
    }
  }

  if (body.customer_name !== undefined) updates.customer_name = body.customer_name;
  if (body.external_ref !== undefined) updates.external_ref = body.external_ref;
  if (body.customer_note !== undefined) updates.customer_note = body.customer_note;

  let { data: updated, error } = await auth.supabase
    .from('orders')
    .update(updates)
    .eq('order_code', orderCode)
    .select('*')
    .maybeSingle();

  // Graceful fallback if live DB orders_status_check constraint has not been migrated yet (Postgres 23514)
  if (error?.code === '23514' && body.status === PENDING_PAYMENT_STATUS) {
    const fallbackUpdates: Record<string, unknown> = {
      ...updates,
      field_values: {
        ...existingFieldValues,
        status_override: PENDING_PAYMENT_STATUS,
      },
    };
    delete fallbackUpdates.status;
    const retry = await auth.supabase
      .from('orders')
      .update(fallbackUpdates)
      .eq('order_code', orderCode)
      .select('*')
      .maybeSingle();
    updated = retry.data;
    error = retry.error;
  }

  if (error) {
    return errorResponse('ไม่สามารถอัปเดตสถานะออเดอร์ได้', 500, 'DB_ERROR');
  }

  if (!updated) {
    return errorResponse('ไม่พบคำสั่งซื้อนี้', 404, 'ORDER_NOT_FOUND');
  }

  return jsonResponse({
    order: applyEffectiveStatusToOrder(sanitizeOrderForCustomer(updated)),
  });
};

export const onRequestDelete: PagesFunction<Env> = async ({ request, env, params }) => {
  const auth = await authenticateAdminRequest(request, env);
  if (!auth.ok) return auth.response;

  const orderCode = String(params.orderCode ?? '').trim();
  const url = new URL(request.url);
  const mode = url.searchParams.get('mode') === 'files_only' ? 'files_only' : 'full';

  const { data: order, error: findError } = await auth.supabase
    .from('orders')
    .select('id, order_code')
    .eq('order_code', orderCode)
    .maybeSingle();

  if (findError) {
    return errorResponse('ไม่สามารถค้นหาออเดอร์ที่ต้องการลบได้', 500, 'DB_ERROR');
  }

  if (!order) {
    return errorResponse('ไม่พบคำสั่งซื้อนี้', 404, 'ORDER_NOT_FOUND');
  }

  // รวบรวม R2 keys ทั้งหมด (ต้นฉบับ + thumbnail + ดราฟต์) เพื่อลบคืนพื้นที่ R2
  const [uploadsRes, proofsRes] = await Promise.all([
    auth.supabase
      .from('order_uploads')
      .select('original_key, thumb_key')
      .eq('order_id', order.id),
    auth.supabase
      .from('order_proofs')
      .select('proof_key')
      .eq('order_id', order.id),
  ]);

  const keysToDelete: string[] = [];
  for (const u of uploadsRes.data ?? []) {
    if (u.original_key) keysToDelete.push(u.original_key);
    if (u.thumb_key) keysToDelete.push(u.thumb_key);
  }
  for (const p of proofsRes.data ?? []) {
    if (p.proof_key) keysToDelete.push(p.proof_key);
  }

  if (keysToDelete.length > 0) {
    await Promise.allSettled(keysToDelete.map((key) => deleteR2Object(env, key)));
  }

  if (mode === 'files_only') {
    await Promise.all([
      auth.supabase.from('order_uploads').delete().eq('order_id', order.id),
      auth.supabase.from('order_proofs').delete().eq('order_id', order.id),
    ]);
    return jsonResponse({
      deleted: true,
      mode: 'files_only',
      orderCode: order.order_code,
      deletedR2ObjectsCount: keysToDelete.length,
    });
  }

  const { error: deleteOrderError } = await auth.supabase
    .from('orders')
    .delete()
    .eq('id', order.id);

  if (deleteOrderError) {
    return errorResponse('ลบไฟล์แล้วแต่ไม่สามารถลบแถวออเดอร์ออกจากฐานข้อมูลได้', 500, 'DB_ERROR');
  }

  return jsonResponse({
    deleted: true,
    mode: 'full',
    orderCode: order.order_code,
    deletedR2ObjectsCount: keysToDelete.length,
  });
};
