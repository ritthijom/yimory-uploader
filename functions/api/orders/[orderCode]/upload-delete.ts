import { authenticateOrderRequest } from '../../../_lib/auth';
import type { Env } from '../../../_lib/env';
import { errorResponse, jsonResponse, parseJsonBody } from '../../../_lib/http';
import { deleteR2Object } from '../../../_lib/r2';

interface DeleteBody {
  slotId?: string;
}

export const onRequestDelete: PagesFunction<Env> = async ({ request, env, params }) => {
  const orderCode = String(params.orderCode ?? '').trim();
  const auth = await authenticateOrderRequest(request, env, orderCode);
  if (!auth.ok) return auth.response;

  const { order, supabase } = auth;
  if (order.status !== 'PENDING_UPLOAD') {
    return errorResponse('ออเดอร์นี้ถูกส่งแล้ว ไม่สามารถลบรูปได้', 409, 'ORDER_LOCKED');
  }

  const url = new URL(request.url);
  let slotId = url.searchParams.get('slotId')?.trim() ?? '';
  if (!slotId) {
    const body = await parseJsonBody<DeleteBody>(request);
    slotId = body?.slotId?.trim() ?? '';
  }

  if (!slotId) {
    return errorResponse('กรุณาระบุช่องรูปภาพที่ต้องการลบ (slotId)', 400, 'MISSING_SLOT_ID');
  }

  const { data: existing, error: findError } = await supabase
    .from('order_uploads')
    .select('id, original_key, thumb_key')
    .eq('order_id', order.id)
    .eq('slot_id', slotId)
    .maybeSingle();

  if (findError) {
    return errorResponse('ไม่สามารถค้นหารูปภาพที่ต้องการลบได้', 500, 'DB_ERROR');
  }

  if (!existing) {
    return jsonResponse({ deleted: true, slotId });
  }

  const { error: deleteError } = await supabase
    .from('order_uploads')
    .delete()
    .eq('id', existing.id);

  if (deleteError) {
    return errorResponse('ไม่สามารถลบข้อมูลรูปภาพได้', 500, 'DB_ERROR');
  }

  await Promise.allSettled([
    deleteR2Object(env, existing.original_key),
    deleteR2Object(env, existing.thumb_key),
  ]);

  return jsonResponse({ deleted: true, slotId });
};
