import { authenticateOrderOrAdminRequest } from '../../../_lib/auth';
import type { Env } from '../../../_lib/env';
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  buildRenamedFilename,
  MAX_ORIGINAL_SIZE_BYTES,
  MAX_THUMB_SIZE_BYTES,
} from '../../../_lib/filename';
import { errorResponse, jsonResponse, parseJsonBody } from '../../../_lib/http';
import { createPresignedGetUrl, deleteR2Object, headR2Object } from '../../../_lib/r2';

interface UploadConfirmBody {
  slotId?: string;
  originalKey?: string;
  thumbKey?: string;
  originalFilename?: string;
  fileHash?: string;
  mimeType?: string;
  width?: number | null;
  height?: number | null;
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  const orderCode = String(params.orderCode ?? '').trim();
  const auth = await authenticateOrderOrAdminRequest(request, env, orderCode);
  if (!auth.ok) return auth.response;

  const { order, supabase, isAdmin } = auth;
  if (!isAdmin && order.status !== 'PENDING_UPLOAD' && order.status !== 'PENDING_PAYMENT') {
    return errorResponse('ออเดอร์นี้ถูกส่งแล้ว ไม่สามารถแก้ไขรูปได้', 409, 'ORDER_LOCKED');
  }

  const body = await parseJsonBody<UploadConfirmBody>(request);
  if (!body || !body.slotId || !body.originalKey || !body.thumbKey || !body.fileHash) {
    return errorResponse('ข้อมูลยืนยันการอัปโหลดไม่ครบถ้วน', 400, 'INVALID_PAYLOAD');
  }

  const expectedOrigPrefix = `orders/${order.order_code}/orig/`;
  const expectedThumbPrefix = `orders/${order.order_code}/thumb/`;
  if (
    !body.originalKey.startsWith(expectedOrigPrefix) ||
    !body.thumbKey.startsWith(expectedThumbPrefix) ||
    body.originalKey.includes('..') ||
    body.thumbKey.includes('..')
  ) {
    return errorResponse('ตำแหน่งไฟล์ (object key) ไม่ถูกต้อง', 400, 'INVALID_KEY');
  }

  const mimeType = (body.mimeType ?? 'image/jpeg').toLowerCase();
  if (!ALLOWED_UPLOAD_MIME_TYPES.has(mimeType)) {
    return errorResponse('ประเภทไฟล์ไม่รองรับ', 400, 'UNSUPPORTED_MIME');
  }

  const { data: slot, error: slotError } = await supabase
    .from('product_slots')
    .select('id, slot_key, sort_order')
    .eq('id', body.slotId)
    .eq('product_id', order.product_id)
    .maybeSingle();

  if (slotError || !slot) {
    return errorResponse('ไม่พบช่องรูปภาพที่เลือก', 404, 'SLOT_NOT_FOUND');
  }

  // ตรวจไฟล์จริงบน R2 ด้วย HeadObject ก่อนบันทึกลงฐานข้อมูล
  let origHead;
  let thumbHead;
  try {
    [origHead, thumbHead] = await Promise.all([
      headR2Object(env, body.originalKey),
      headR2Object(env, body.thumbKey),
    ]);
  } catch (err) {
    return errorResponse(
      err instanceof Error ? err.message : 'ไม่สามารถตรวจสอบไฟล์บนระบบจัดเก็บได้',
      502,
      'R2_HEAD_FAILED',
    );
  }

  if (!origHead || !thumbHead) {
    return errorResponse(
      'ไม่พบไฟล์ที่อัปโหลดบนระบบจัดเก็บ กรุณาลองอัปโหลดใหม่อีกครั้ง',
      400,
      'OBJECT_NOT_FOUND',
    );
  }

  if (
    origHead.contentLength <= 0 ||
    origHead.contentLength > MAX_ORIGINAL_SIZE_BYTES ||
    thumbHead.contentLength <= 0 ||
    thumbHead.contentLength > MAX_THUMB_SIZE_BYTES
  ) {
    await Promise.allSettled([
      deleteR2Object(env, body.originalKey),
      deleteR2Object(env, body.thumbKey),
    ]);
    return errorResponse('ขนาดไฟล์ที่อัปโหลดเกินขีดจำกัด (15 MB)', 400, 'FILE_TOO_LARGE');
  }

  // ตรวจสอบว่าช่องนี้มีรูปเดิมอยู่หรือไม่ เพื่อลบไฟล์เก่าออกจาก R2 หลังอัปเดตสำเร็จ
  const { data: existing } = await supabase
    .from('order_uploads')
    .select('id, original_key, thumb_key')
    .eq('order_id', order.id)
    .eq('slot_id', slot.id)
    .maybeSingle();

  const renamedFilename = buildRenamedFilename(
    order.order_code,
    slot.sort_order,
    slot.slot_key,
    mimeType,
  );

  const width =
    typeof body.width === 'number' && Number.isFinite(body.width) ? Math.round(body.width) : null;
  const height =
    typeof body.height === 'number' && Number.isFinite(body.height) ? Math.round(body.height) : null;

  const recordPayload = {
    order_id: order.id,
    slot_id: slot.id,
    original_key: body.originalKey,
    thumb_key: body.thumbKey,
    original_filename: body.originalFilename?.slice(0, 255) ?? null,
    renamed_filename: renamedFilename,
    file_hash: body.fileHash.slice(0, 128),
    mime_type: mimeType,
    file_size_bytes: origHead.contentLength,
    width,
    height,
    uploaded_at: new Date().toISOString(),
  };

  // หมายเหตุ: uq_order_slot เป็น DEFERRABLE INITIALLY DEFERRED (เพื่อรองรับ swap_order_slots)
  // PostgreSQL จึงไม่รองรับ ON CONFLICT บน constraint นี้ — ให้แยก UPDATE / INSERT ชัดเจนแทน upsert
  const saveResult = existing
    ? await supabase
        .from('order_uploads')
        .update(recordPayload)
        .eq('id', existing.id)
        .select('*')
        .single()
    : await supabase
        .from('order_uploads')
        .insert(recordPayload)
        .select('*')
        .single();

  const { data: saved, error: upsertError } = saveResult;

  if (upsertError || !saved) {
    return errorResponse(
      'ไม่สามารถบันทึกข้อมูลรูปภาพลงฐานข้อมูลได้',
      500,
      'DB_ERROR',
      upsertError?.message,
    );
  }

  // ลบไฟล์เก่าบน R2 แบบ best-effort หากมีการอัปโหลดทับช่องเดิม
  if (existing) {
    const keysToDelete: string[] = [];
    if (existing.original_key && existing.original_key !== body.originalKey) {
      keysToDelete.push(existing.original_key);
    }
    if (existing.thumb_key && existing.thumb_key !== body.thumbKey) {
      keysToDelete.push(existing.thumb_key);
    }
    if (keysToDelete.length > 0) {
      await Promise.allSettled(keysToDelete.map((k) => deleteR2Object(env, k)));
    }
  }

  const thumbUrl = await createPresignedGetUrl(env, saved.thumb_key, 1800);

  return jsonResponse({
    upload: {
      ...saved,
      thumb_url: thumbUrl,
    },
  });
};
