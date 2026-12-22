import { authenticateOrderRequest, sanitizeOrderForCustomer } from '../../../_lib/auth';
import type { Env } from '../../../_lib/env';
import { errorResponse, jsonResponse } from '../../../_lib/http';

export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  const orderCode = String(params.orderCode ?? '').trim();
  const auth = await authenticateOrderRequest(request, env, orderCode);
  if (!auth.ok) return auth.response;

  const { order, supabase } = auth;

  if (order.status === 'SUBMITTED') {
    return jsonResponse({ order: sanitizeOrderForCustomer(order) });
  }

  if (order.status !== 'PENDING_UPLOAD') {
    return errorResponse('สถานะออเดอร์ไม่สามารถยืนยันส่งรูปซ้ำได้', 409, 'ORDER_LOCKED');
  }

  const [slotsRes, fieldsRes, uploadsRes] = await Promise.all([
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

  if (slotsRes.error || fieldsRes.error || uploadsRes.error) {
    return errorResponse('ไม่สามารถตรวจสอบความครบถ้วนของออเดอร์ได้', 500, 'DB_ERROR');
  }

  const uploadedSlotIds = new Set((uploadsRes.data ?? []).map((u) => u.slot_id));
  const missingSlots = (slotsRes.data ?? [])
    .filter((s) => s.is_required && !uploadedSlotIds.has(s.id))
    .map((s) => ({ id: s.id, slot_key: s.slot_key, label_display: s.label_display }));

  const fieldValues = order.field_values ?? {};
  const missingFields = (fieldsRes.data ?? [])
    .filter((f) => f.is_required && !(fieldValues[f.field_key] ?? '').trim())
    .map((f) => ({ field_key: f.field_key, label_th: f.label_th }));

  if (missingSlots.length > 0 || missingFields.length > 0) {
    return errorResponse(
      'กรุณาอัปโหลดรูปและกรอกข้อมูลที่จำเป็นให้ครบทุกช่องก่อนยืนยันส่งงาน',
      400,
      'INCOMPLETE_ORDER',
      { missingSlots, missingFields },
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

  return jsonResponse({
    order: sanitizeOrderForCustomer(updated),
  });
};
