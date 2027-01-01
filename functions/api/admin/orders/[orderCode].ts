import { authenticateAdminRequest, sanitizeOrderForCustomer } from '../../../_lib/auth';
import {
  getBundleId,
  getBundleItemIndex,
  parseBundleChildren,
} from '../../../_lib/bundle';
import type { Env } from '../../../_lib/env';
import { errorResponse, jsonResponse, parseJsonBody } from '../../../_lib/http';
import {
  applyEffectiveStatusToOrder,
  PENDING_PAYMENT_STATUS,
  resolveEffectiveOrderStatus,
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

  // Resolve bundle siblings if this order belongs to a multi-item bundle
  let bundleSiblings: Array<{
    order_code: string;
    product_id: string;
    product_name: string;
    product_slug: string;
    layout_type: string;
    item_index: number;
    item_label: string | null;
    upload_count: number;
    total_slots: number;
    required_slots: number;
    status: string;
  }> | undefined;

  const fv = (order.field_values as Record<string, string> | null) ?? null;
  const bundleId = getBundleId({ order_code: order.order_code, field_values: fv });
  if (bundleId) {
    const primaryRes =
      bundleId === order.order_code
        ? { data: order }
        : await auth.supabase
            .from('orders')
            .select('order_code, field_values')
            .eq('order_code', bundleId)
            .maybeSingle();

    const childCodes = parseBundleChildren(
      (primaryRes.data?.field_values as Record<string, string> | null) ?? null,
    );
    const allCodes = [bundleId, ...childCodes];
    if (allCodes.length >= 2) {
      const [sibRes, allSlotsRes] = await Promise.all([
        auth.supabase
          .from('orders')
          .select('id, order_code, product_id, status, field_values, products(id, slug, name, layout_type), order_uploads(id)')
          .in('order_code', allCodes),
        auth.supabase.from('product_slots').select('product_id, is_required'),
      ]);
      const slotMap = new Map<string, { total: number; required: number }>();
      for (const s of allSlotsRes.data ?? []) {
        const cur = slotMap.get(s.product_id) ?? { total: 0, required: 0 };
        cur.total += 1;
        if (s.is_required) cur.required += 1;
        slotMap.set(s.product_id, cur);
      }
      const sortedSibs = (sibRes.data ?? []).sort(
        (a, b) =>
          getBundleItemIndex({ field_values: a.field_values as Record<string, string> | null }) -
          getBundleItemIndex({ field_values: b.field_values as Record<string, string> | null }),
      );
      bundleSiblings = sortedSibs.map((s, idx) => {
        const prod = (Array.isArray(s.products) ? s.products[0] : s.products) as
          | { slug?: string; name?: string; layout_type?: string }
          | null;
        const uploadsLen = Array.isArray(s.order_uploads) ? s.order_uploads.length : 0;
        const counts = slotMap.get(s.product_id) ?? { total: 0, required: 0 };
        const isUnlim = prod?.layout_type === 'unlimited_pairs' || prod?.slug === 'frame-4x6-pair';
        const sFv = (s.field_values as Record<string, string> | null) ?? null;
        return {
          order_code: s.order_code,
          product_id: s.product_id,
          product_name: prod?.name ?? 'สินค้า',
          product_slug: prod?.slug ?? '',
          layout_type: prod?.layout_type ?? 'grid',
          item_index: idx + 1,
          item_label: sFv?._bundle_label || null,
          upload_count: uploadsLen,
          total_slots: isUnlim ? Math.max(2, Math.ceil(uploadsLen / 2) * 2) : counts.total,
          required_slots: isUnlim ? 2 : counts.required,
          status: resolveEffectiveOrderStatus({ status: String(s.status ?? ''), field_values: sFv }),
        };
      });
    }
  }

  return jsonResponse({
    order: applyEffectiveStatusToOrder(sanitizeOrderForCustomer(order)),
    product: productRes.data,
    slots: slotsRes.data ?? [],
    fields: fieldsRes.data ?? [],
    uploads: uploadsWithUrls,
    proofs: proofsWithUrls,
    ...(bundleSiblings && bundleSiblings.length >= 2 ? { bundle_siblings: bundleSiblings } : {}),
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

  // Sync status & shared shipping/tracking fields across sibling bundle orders
  const updatedFv = (updated.field_values as Record<string, string> | null) ?? null;
  const bundleId = getBundleId({ order_code: updated.order_code, field_values: updatedFv });
  if (bundleId && (body.status !== undefined || body.field_values?.tracking_number || body.field_values?.shipping_carrier)) {
    const primaryRes =
      bundleId === updated.order_code
        ? { data: updated }
        : await auth.supabase
            .from('orders')
            .select('order_code, field_values')
            .eq('order_code', bundleId)
            .maybeSingle();
    const childCodes = parseBundleChildren(
      (primaryRes.data?.field_values as Record<string, string> | null) ?? null,
    );
    const siblingCodes = [bundleId, ...childCodes].filter((c) => c !== updated.order_code);
    if (siblingCodes.length > 0) {
      const { data: sibRows } = await auth.supabase
        .from('orders')
        .select('id, field_values')
        .in('order_code', siblingCodes);

      await Promise.allSettled(
        (sibRows ?? []).map(async (sib) => {
          const sibFv: Record<string, string> = {
            ...((sib.field_values as Record<string, string> | null) ?? {}),
          };
          if (body.field_values?.shipping_carrier) {
            sibFv.shipping_carrier = body.field_values.shipping_carrier;
          }
          if (body.field_values?.tracking_number) {
            sibFv.tracking_number = body.field_values.tracking_number;
          }
          const sibUpdates: Record<string, unknown> = {
            updated_at: new Date().toISOString(),
            field_values: sibFv,
          };
          if (body.status !== undefined) {
            if (body.status === PENDING_PAYMENT_STATUS) {
              delete sibFv.status_override;
              sibUpdates.status = PENDING_PAYMENT_STATUS;
            } else {
              delete sibFv.status_override;
              sibUpdates.status = body.status;
              if (body.status === 'SHIPPED') sibUpdates.shipped_at = new Date().toISOString();
            }
          }
          const res = await auth.supabase.from('orders').update(sibUpdates).eq('id', sib.id);
          if (res.error?.code === '23514' && body.status === PENDING_PAYMENT_STATUS) {
            const fb: Record<string, unknown> = {
              ...sibUpdates,
              field_values: { ...sibFv, status_override: PENDING_PAYMENT_STATUS },
            };
            delete fb.status;
            await auth.supabase.from('orders').update(fb).eq('id', sib.id);
          }
        }),
      );
    }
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
    .select('id, order_code, field_values')
    .eq('order_code', orderCode)
    .maybeSingle();

  if (findError) {
    return errorResponse('ไม่สามารถค้นหาออเดอร์ที่ต้องการลบได้', 500, 'DB_ERROR');
  }

  if (!order) {
    return errorResponse('ไม่พบคำสั่งซื้อนี้', 404, 'ORDER_NOT_FOUND');
  }

  // If deleting a bundle primary order, include all child orders in cleanup
  const childCodes = parseBundleChildren(
    (order.field_values as Record<string, string> | null) ?? null,
  );
  let targetOrderIds = [order.id];
  if (childCodes.length > 0) {
    const { data: childOrders } = await auth.supabase
      .from('orders')
      .select('id')
      .in('order_code', childCodes);
    targetOrderIds = [order.id, ...(childOrders ?? []).map((c) => c.id)];
  }

  const [uploadsRes, proofsRes] = await Promise.all([
    auth.supabase
      .from('order_uploads')
      .select('original_key, thumb_key')
      .in('order_id', targetOrderIds),
    auth.supabase
      .from('order_proofs')
      .select('proof_key')
      .in('order_id', targetOrderIds),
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
      auth.supabase.from('order_uploads').delete().in('order_id', targetOrderIds),
      auth.supabase.from('order_proofs').delete().in('order_id', targetOrderIds),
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
    .in('id', targetOrderIds);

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
