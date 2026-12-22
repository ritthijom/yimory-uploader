import { authenticateOrderRequest } from '../../../_lib/auth';
import type { Env } from '../../../_lib/env';
import { buildRenamedFilename } from '../../../_lib/filename';
import { errorResponse, jsonResponse, parseJsonBody } from '../../../_lib/http';
import { createPresignedGetUrl } from '../../../_lib/r2';

interface SwapBody {
  slotAId?: string;
  slotBId?: string;
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  const orderCode = String(params.orderCode ?? '').trim();
  const auth = await authenticateOrderRequest(request, env, orderCode);
  if (!auth.ok) return auth.response;

  const { order, supabase } = auth;
  if (order.status !== 'PENDING_UPLOAD') {
    return errorResponse('ออเดอร์นี้ถูกส่งแล้ว ไม่สามารถสลับช่องรูปได้', 409, 'ORDER_LOCKED');
  }

  const body = await parseJsonBody<SwapBody>(request);
  if (!body || !body.slotAId || !body.slotBId) {
    return errorResponse('กรุณาระบุทั้ง 2 ช่องที่ต้องการสลับ', 400, 'INVALID_PAYLOAD');
  }

  if (body.slotAId === body.slotBId) {
    return errorResponse('ไม่สามารถสลับช่องเดียวกันได้', 400, 'SAME_SLOT');
  }

  // ตรวจว่าทั้งสองช่องเป็นของสินค้าในออเดอร์นี้จริง
  const { data: slots, error: slotsError } = await supabase
    .from('product_slots')
    .select('id, slot_key, sort_order')
    .eq('product_id', order.product_id)
    .in('id', [body.slotAId, body.slotBId]);

  if (slotsError || !slots || slots.length !== 2) {
    return errorResponse('ไม่พบช่องรูปภาพที่ต้องการสลับ', 404, 'SLOT_NOT_FOUND');
  }

  const slotMap = new Map(slots.map((s) => [s.id, s]));

  // เรียก Postgres RPC swap_order_slots แบบ Atomic
  const { error: rpcError } = await supabase.rpc('swap_order_slots', {
    p_order_id: order.id,
    p_slot_a: body.slotAId,
    p_slot_b: body.slotBId,
  });

  if (rpcError) {
    return errorResponse('ไม่สามารถสลับตำแหน่งรูปภาพได้', 500, 'SWAP_RPC_ERROR');
  }

  // อัปเดต renamed_filename ของช่องที่สลับให้ตรงกับ sort_order และ slot_key ปลายทางเสมอ
  const { data: swappedRows, error: fetchSwappedError } = await supabase
    .from('order_uploads')
    .select('id, slot_id, mime_type')
    .eq('order_id', order.id)
    .in('slot_id', [body.slotAId, body.slotBId]);

  if (fetchSwappedError) {
    return errorResponse('สลับช่องแล้วแต่ไม่สามารถอัปเดตชื่อไฟล์ได้', 500, 'RENAME_FETCH_ERROR');
  }

  await Promise.all(
    (swappedRows ?? []).map(async (row) => {
      const targetSlot = slotMap.get(row.slot_id);
      if (!targetSlot) return;
      const nextName = buildRenamedFilename(
        order.order_code,
        targetSlot.sort_order,
        targetSlot.slot_key,
        row.mime_type,
      );
      await supabase
        .from('order_uploads')
        .update({ renamed_filename: nextName })
        .eq('id', row.id);
    }),
  );

  // คืนรายการ uploads ล่าสุดของออเดอร์พร้อม Presigned thumb_url
  const { data: allUploads, error: listError } = await supabase
    .from('order_uploads')
    .select('*')
    .eq('order_id', order.id)
    .order('uploaded_at', { ascending: true });

  if (listError) {
    return errorResponse('ไม่สามารถโหลดรายการรูปภาพล่าสุดได้', 500, 'DB_ERROR');
  }

  const uploadsWithUrls = await Promise.all(
    (allUploads ?? []).map(async (u) => ({
      ...u,
      thumb_url: await createPresignedGetUrl(env, u.thumb_key, 1800),
    })),
  );

  return jsonResponse({ uploads: uploadsWithUrls });
};
