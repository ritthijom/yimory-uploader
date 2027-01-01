import {
  authenticateOrderRequest,
  sanitizeOrderForCustomer,
  type OrderRecord,
} from '../../_lib/auth';
import {
  getBundleId,
  getBundleItemIndex,
  parseBundleChildren,
} from '../../_lib/bundle';
import type { Env } from '../../_lib/env';
import { errorResponse, jsonResponse, parseJsonBody } from '../../_lib/http';
import { applyEffectiveStatusToOrder } from '../../_lib/orderStatus';
import { createPresignedGetUrl } from '../../_lib/r2';

async function loadSingleCustomerPayload(
  supabase: ReturnType<typeof import('../../_lib/supabase').createAdminSupabase>,
  env: Env,
  order: OrderRecord,
) {
  const productId = String(order.product_id);
  const orderId = String(order.id);
  const [productRes, slotsRes, fieldsRes, uploadsRes, proofsRes] = await Promise.all([
    supabase.from('products').select('*').eq('id', productId).single(),
    supabase
      .from('product_slots')
      .select('*')
      .eq('product_id', productId)
      .order('sort_order', { ascending: true }),
    supabase
      .from('product_fields')
      .select('*')
      .eq('product_id', productId)
      .order('sort_order', { ascending: true }),
    supabase
      .from('order_uploads')
      .select('*')
      .eq('order_id', orderId)
      .order('uploaded_at', { ascending: true }),
    supabase
      .from('order_proofs')
      .select('*')
      .eq('order_id', orderId)
      .order('version', { ascending: false }),
  ]);

  if (productRes.error || !productRes.data) {
    throw new Error('PRODUCT_NOT_FOUND');
  }
  if (slotsRes.error || fieldsRes.error || uploadsRes.error || proofsRes.error) {
    throw new Error('DB_ERROR');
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

  return {
    order: applyEffectiveStatusToOrder(sanitizeOrderForCustomer(order)),
    product: productRes.data,
    slots: slotsRes.data ?? [],
    fields: fieldsRes.data ?? [],
    uploads: uploadsWithUrls,
    proofs: proofsWithUrls,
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

  try {
    const primaryPayload = await loadSingleCustomerPayload(supabase, env, order);
    const fv = (order.field_values as Record<string, string> | null) ?? null;
    const childCodes = parseBundleChildren(fv);

    if (childCodes.length > 0) {
      const { data: childOrders } = await supabase
        .from('orders')
        .select('*')
        .in('order_code', childCodes);

      const sortedChildren = (childOrders ?? []).sort(
        (a, b) =>
          getBundleItemIndex({ field_values: a.field_values as Record<string, string> | null }) -
          getBundleItemIndex({ field_values: b.field_values as Record<string, string> | null }),
      );

      const childPayloads = await Promise.all(
        sortedChildren.map((co) => loadSingleCustomerPayload(supabase, env, co)),
      );

      return jsonResponse({
        ...primaryPayload,
        bundle_items: [primaryPayload, ...childPayloads],
      });
    }

    return jsonResponse(primaryPayload);
  } catch (err) {
    const msg = err instanceof Error && err.message === 'PRODUCT_NOT_FOUND'
      ? 'ไม่พบข้อมูลเทมเพลตสินค้า'
      : 'ไม่สามารถโหลดข้อมูลรายละเอียดออเดอร์ได้';
    return errorResponse(msg, 500, 'DB_ERROR');
  }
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
  if (order.status !== 'PENDING_UPLOAD' && order.status !== 'PENDING_PAYMENT') {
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
      // Prevent client from overwriting internal _bundle_*, _econ_*, or status_override keys
      if (k.startsWith('_bundle_') || k.startsWith('_econ_') || k === 'status_override') continue;
      if (typeof v === 'string') {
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

  // If shipping fields were updated on a bundle order, sync them to sibling items too
  const updatedFv = (updated.field_values as Record<string, string> | null) ?? null;
  const bundleId = getBundleId({ order_code: updated.order_code, field_values: updatedFv });
  if (
    bundleId &&
    body.field_values &&
    ('shipping_name' in body.field_values ||
      'shipping_phone' in body.field_values ||
      'shipping_address' in body.field_values)
  ) {
    const childCodes = parseBundleChildren(updatedFv);
    const siblingCodes = childCodes.filter((c) => c !== updated.order_code);
    if (siblingCodes.length > 0) {
      const { data: sibRows } = await supabase
        .from('orders')
        .select('id, field_values')
        .in('order_code', siblingCodes);
      await Promise.allSettled(
        (sibRows ?? []).map(async (sib) => {
          const sibFv: Record<string, string> = {
            ...((sib.field_values as Record<string, string> | null) ?? {}),
          };
          if (typeof body.field_values?.shipping_name === 'string') {
            sibFv.shipping_name = body.field_values.shipping_name;
          }
          if (typeof body.field_values?.shipping_phone === 'string') {
            sibFv.shipping_phone = body.field_values.shipping_phone;
          }
          if (typeof body.field_values?.shipping_address === 'string') {
            sibFv.shipping_address = body.field_values.shipping_address;
          }
          await supabase
            .from('orders')
            .update({ field_values: sibFv, updated_at: new Date().toISOString() })
            .eq('id', sib.id);
        }),
      );
    }
  }

  return jsonResponse({
    order: applyEffectiveStatusToOrder(sanitizeOrderForCustomer(updated)),
  });
};
