import { authenticateOrderOrAdminRequest } from '../../../_lib/auth';
import type { Env } from '../../../_lib/env';
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  extFromMimeType,
  MAX_ORIGINAL_SIZE_BYTES,
  MAX_THUMB_SIZE_BYTES,
} from '../../../_lib/filename';
import { errorResponse, jsonResponse, parseJsonBody } from '../../../_lib/http';
import { createPresignedPutUrl } from '../../../_lib/r2';

interface UploadUrlBody {
  slotId?: string;
  mimeType?: string;
  fileSizeBytes?: number;
  thumbMimeType?: string;
  thumbSizeBytes?: number;
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  const orderCode = String(params.orderCode ?? '').trim();
  const auth = await authenticateOrderOrAdminRequest(request, env, orderCode);
  if (!auth.ok) return auth.response;

  const { order, supabase, isAdmin } = auth;
  if (!isAdmin && order.status !== 'PENDING_UPLOAD' && order.status !== 'PENDING_PAYMENT') {
    return errorResponse('ออเดอร์นี้ถูกส่งแล้ว ไม่สามารถอัปโหลดรูปเพิ่มได้', 409, 'ORDER_LOCKED');
  }

  const body = await parseJsonBody<UploadUrlBody>(request);
  if (!body || !body.slotId) {
    return errorResponse('กรุณาระบุช่องรูปภาพ (slotId)', 400, 'MISSING_SLOT_ID');
  }

  const mimeType = (body.mimeType ?? '').toLowerCase();
  const thumbMimeType = (body.thumbMimeType ?? 'image/jpeg').toLowerCase();
  const fileSizeBytes = Number(body.fileSizeBytes ?? 0);
  const thumbSizeBytes = Number(body.thumbSizeBytes ?? 0);

  if (!ALLOWED_UPLOAD_MIME_TYPES.has(mimeType)) {
    return errorResponse(
      'รองรับเฉพาะไฟล์ภาพ JPG, PNG, WebP (ไฟล์ HEIC จะถูกแปลงเป็น JPEG อัตโนมัติ)',
      400,
      'UNSUPPORTED_MIME',
    );
  }
  if (!ALLOWED_UPLOAD_MIME_TYPES.has(thumbMimeType)) {
    return errorResponse('ประเภทไฟล์ Thumbnail ไม่ถูกต้อง', 400, 'UNSUPPORTED_THUMB_MIME');
  }
  if (!Number.isFinite(fileSizeBytes) || fileSizeBytes <= 0 || fileSizeBytes > MAX_ORIGINAL_SIZE_BYTES) {
    return errorResponse('ขนาดไฟล์ต้องไม่เกิน 15 MB ต่อรูป', 400, 'FILE_TOO_LARGE');
  }
  if (!Number.isFinite(thumbSizeBytes) || thumbSizeBytes <= 0 || thumbSizeBytes > MAX_THUMB_SIZE_BYTES) {
    return errorResponse('ขนาดไฟล์ Thumbnail เกินกำหนด', 400, 'THUMB_TOO_LARGE');
  }

  const { data: slot, error: slotError } = await supabase
    .from('product_slots')
    .select('id, slot_key, sort_order')
    .eq('id', body.slotId)
    .eq('product_id', order.product_id)
    .maybeSingle();

  if (slotError || !slot) {
    return errorResponse('ไม่พบช่องรูปภาพที่เลือกสำหรับสินค้านี้', 404, 'SLOT_NOT_FOUND');
  }

  const fileUuid = crypto.randomUUID();
  const origExt = extFromMimeType(mimeType);
  const thumbExt = extFromMimeType(thumbMimeType);
  const originalKey = `orders/${order.order_code}/orig/${fileUuid}.${origExt}`;
  const thumbKey = `orders/${order.order_code}/thumb/${fileUuid}.${thumbExt}`;

  const expiresInSeconds = 300;
  const [originalUploadUrl, thumbUploadUrl] = await Promise.all([
    createPresignedPutUrl(env, originalKey, mimeType, expiresInSeconds),
    createPresignedPutUrl(env, thumbKey, thumbMimeType, expiresInSeconds),
  ]);

  return jsonResponse({
    slotId: slot.id,
    originalKey,
    thumbKey,
    originalUploadUrl,
    thumbUploadUrl,
    expiresInSeconds,
  });
};
