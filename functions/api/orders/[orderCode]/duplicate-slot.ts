import { authenticateOrderRequest } from '../../../_lib/auth';
import type { Env } from '../../../_lib/env';
import { buildRenamedFilename } from '../../../_lib/filename';
import { errorResponse, jsonResponse, parseJsonBody } from '../../../_lib/http';
import { createPresignedGetUrl } from '../../../_lib/r2';

interface DuplicateSlotBody {
  sourceSlotId?: string;
  targetSlotId?: string;
}

/**
 * Copies an already-uploaded photo from sourceSlotId into targetSlotId
 * within the same order (instant, zero re-upload bandwidth).
 * Used when a customer chooses "ใช้รูปนี้ทั้ง 2 กรอบ".
 */
export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  const orderCode = String(params.orderCode ?? '').trim();
  const auth = await authenticateOrderRequest(request, env, orderCode);
  if (!auth.ok) return auth.response;

  const { order, supabase } = auth;
  if (order.status !== 'PENDING_UPLOAD') {
    return errorResponse('ออเดอร์นี้ถูกส่งแล้ว ไม่สามารถแก้ไขรูปได้', 409, 'ORDER_LOCKED');
  }

  const body = await parseJsonBody<DuplicateSlotBody>(request);
  if (!body?.sourceSlotId || !body?.targetSlotId || body.sourceSlotId === body.targetSlotId) {
    return errorResponse('กรุณาระบุช่องต้นทางและช่องปลายทางให้ถูกต้อง', 400, 'INVALID_PAYLOAD');
  }

  const [sourceUploadRes, targetSlotRes, existingTargetRes] = await Promise.all([
    supabase
      .from('order_uploads')
      .select('*')
      .eq('order_id', order.id)
      .eq('slot_id', body.sourceSlotId)
      .maybeSingle(),
    supabase
      .from('product_slots')
      .select('id, slot_key, sort_order')
      .eq('id', body.targetSlotId)
      .eq('product_id', order.product_id)
      .maybeSingle(),
    supabase
      .from('order_uploads')
      .select('id')
      .eq('order_id', order.id)
      .eq('slot_id', body.targetSlotId)
      .maybeSingle(),
  ]);

  if (sourceUploadRes.error || !sourceUploadRes.data) {
    return errorResponse('ไม่พบรูปต้นฉบับที่ต้องการคัดลอก', 404, 'SOURCE_NOT_FOUND');
  }
  if (targetSlotRes.error || !targetSlotRes.data) {
    return errorResponse('ไม่พบกรอบปลายทางที่เลือก', 404, 'TARGET_SLOT_NOT_FOUND');
  }

  const src = sourceUploadRes.data;
  const targetSlot = targetSlotRes.data;
  const renamedFilename = buildRenamedFilename(
    order.order_code,
    targetSlot.sort_order,
    targetSlot.slot_key,
    src.mime_type,
  );

  const payload = {
    order_id: order.id,
    slot_id: targetSlot.id,
    original_key: src.original_key,
    thumb_key: src.thumb_key,
    original_filename: src.original_filename,
    renamed_filename: renamedFilename,
    file_hash: src.file_hash,
    mime_type: src.mime_type,
    file_size_bytes: src.file_size_bytes,
    width: src.width,
    height: src.height,
    uploaded_at: new Date().toISOString(),
  };

  const saveRes = existingTargetRes.data
    ? await supabase
        .from('order_uploads')
        .update(payload)
        .eq('id', existingTargetRes.data.id)
        .select('*')
        .single()
    : await supabase.from('order_uploads').insert(payload).select('*').single();

  if (saveRes.error || !saveRes.data) {
    return errorResponse('ไม่สามารถคัดลอกรูปไปยังกรอบที่เลือกได้', 500, 'DB_ERROR');
  }

  const thumbUrl = await createPresignedGetUrl(env, saveRes.data.thumb_key, 1800);
  return jsonResponse({
    upload: {
      ...saveRes.data,
      thumb_url: thumbUrl,
    },
  });
};
