import { authenticateOrderRequest, sanitizeOrderForCustomer } from '../../../_lib/auth';
import { parseBundleChildren } from '../../../_lib/bundle';
import type { Env } from '../../../_lib/env';
import { errorResponse, jsonResponse, parseJsonBody } from '../../../_lib/http';
import { applyEffectiveStatusToOrder } from '../../../_lib/orderStatus';

interface SubmitOrderBody {
  allowIncomplete?: boolean;
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  const orderCode = String(params.orderCode ?? '').trim();
  const auth = await authenticateOrderRequest(request, env, orderCode);
  if (!auth.ok) return auth.response;

  const { order, supabase } = auth;

  if (order.status === 'SUBMITTED') {
    return jsonResponse({ order: sanitizeOrderForCustomer(order) });
  }

  if (order.status !== 'PENDING_UPLOAD' && order.status !== 'PENDING_PAYMENT') {
    return errorResponse('สถานะออเดอร์ไม่สามารถยืนยันส่งรูปซ้ำได้', 409, 'ORDER_LOCKED');
  }

  const body = (await parseJsonBody<SubmitOrderBody>(request)) ?? {};
  const allowIncomplete = Boolean(body.allowIncomplete);

  const [productRes, slotsRes, fieldsRes, uploadsRes] = await Promise.all([
    supabase
      .from('products')
      .select('slug, layout_type')
      .eq('id', order.product_id)
      .maybeSingle(),
    supabase
      .from('product_slots')
      .select('id, slot_key, label_display, is_required')
      .eq('product_id', order.product_id)
      .order('sort_order', { ascending: true }),
    supabase
      .from('product_fields')
      .select('field_key, label_th, is_required')
      .eq('product_id', order.product_id)
      .order('sort_order', { ascending: true }),
    supabase.from('order_uploads').select('slot_id').eq('order_id', order.id),
  ]);

  if (productRes.error || slotsRes.error || fieldsRes.error || uploadsRes.error) {
    return errorResponse('ไม่สามารถตรวจสอบความครบถ้วนของออเดอร์ได้', 500, 'DB_ERROR');
  }

  const uploadedSlotIds = new Set((uploadsRes.data ?? []).map((u) => u.slot_id));
  const bundleChildCodes = parseBundleChildren(
    (order.field_values as Record<string, string> | null) ?? null,
  );

  let totalBundleUploads = uploadedSlotIds.size;
  if (totalBundleUploads === 0 && bundleChildCodes.length > 0) {
    const { data: childOrders } = await supabase
      .from('orders')
      .select('id')
      .in('order_code', bundleChildCodes);
    if (childOrders && childOrders.length > 0) {
      const { count } = await supabase
        .from('order_uploads')
        .select('id', { count: 'exact', head: true })
        .in(
          'order_id',
          childOrders.map((c) => c.id),
        );
      totalBundleUploads += count ?? 0;
    }
  }

  if (totalBundleUploads === 0) {
    return errorResponse(
      'กรุณาอัปโหลดรูปอย่างน้อย 1 รูปก่อนกดยืนยันส่งงาน',
      400,
      'NO_UPLOADS',
    );
  }

  const isUnlimitedPairs =
    productRes.data?.layout_type === 'unlimited_pairs' ||
    productRes.data?.slug === 'frame-4x6-pair';

  const missingSlots = isUnlimitedPairs
    ? uploadedSlotIds.size >= 2
      ? []
      : (slotsRes.data ?? [])
          .filter((s) => s.is_required && !uploadedSlotIds.has(s.id))
          .map((s) => ({ id: s.id, slot_key: s.slot_key, label_display: s.label_display }))
    : (slotsRes.data ?? [])
        .filter((s) => s.is_required && !uploadedSlotIds.has(s.id))
        .map((s) => ({ id: s.id, slot_key: s.slot_key, label_display: s.label_display }));

  const fieldValues = order.field_values ?? {};
  const missingFields = (fieldsRes.data ?? [])
    .filter((f) => f.is_required && !(fieldValues[f.field_key] ?? '').trim())
    .map((f) => ({ field_key: f.field_key, label_th: f.label_th }));

  if (missingFields.length > 0) {
    return errorResponse(
      'กรุณากรอกข้อมูลข้อความที่จำเป็นให้ครบก่อนยืนยันส่งงาน',
      400,
      'MISSING_FIELDS',
      { missingFields },
    );
  }

  if (missingSlots.length > 0 && !allowIncomplete) {
    return errorResponse(
      'ยังอัปโหลดรูปไม่ครบทุกช่อง กรุณายืนยันหากต้องการส่งเท่าที่มี',
      400,
      'INCOMPLETE_SLOTS',
      { missingSlots },
    );
  }

  const now = new Date().toISOString();
  const { data: updated, error: updateError } = await supabase
    .from('orders')
    .update({
      status: 'SUBMITTED',
      submitted_at: now,
      updated_at: now,
    })
    .eq('id', order.id)
    .select('*')
    .single();

  if (updateError || !updated) {
    return errorResponse('ไม่สามารถอัปเดตสถานะออเดอร์ได้ กรุณาลองใหม่อีกครั้ง', 500, 'DB_ERROR');
  }

  // Also mark sibling bundle children submitted if this is a multi-item bundle primary order
  const childCodes = parseBundleChildren(
    (updated.field_values as Record<string, string> | null) ?? null,
  );
  if (childCodes.length > 0) {
    await supabase
      .from('orders')
      .update({
        status: 'SUBMITTED',
        submitted_at: now,
        updated_at: now,
      })
      .in('order_code', childCodes)
      .in('status', ['PENDING_UPLOAD', 'PENDING_PAYMENT']);
  }

  return jsonResponse({
    order: applyEffectiveStatusToOrder(sanitizeOrderForCustomer(updated)),
  });
};
