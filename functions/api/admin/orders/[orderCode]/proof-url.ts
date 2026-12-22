import { authenticateAdminRequest } from '../../../../_lib/auth';
import type { Env } from '../../../../_lib/env';
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  extFromMimeType,
  MAX_ORIGINAL_SIZE_BYTES,
} from '../../../../_lib/filename';
import { errorResponse, jsonResponse, parseJsonBody } from '../../../../_lib/http';
import { createPresignedPutUrl } from '../../../../_lib/r2';

interface ProofUrlBody {
  mimeType?: string;
  fileSizeBytes?: number;
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  const auth = await authenticateAdminRequest(request, env);
  if (!auth.ok) return auth.response;

  const orderCode = String(params.orderCode ?? '').trim();
  const body = await parseJsonBody<ProofUrlBody>(request);
  if (!body) {
    return errorResponse('รูปแบบข้อมูลไม่ถูกต้อง', 400, 'INVALID_JSON');
  }

  const mimeType = (body.mimeType ?? 'image/jpeg').toLowerCase();
  const fileSizeBytes = Number(body.fileSizeBytes ?? 0);

  if (!ALLOWED_UPLOAD_MIME_TYPES.has(mimeType)) {
    return errorResponse('รองรับเฉพาะไฟล์ภาพ JPG, PNG หรือ WebP สำหรับดราฟต์ตรวจแบบ', 400, 'UNSUPPORTED_MIME');
  }
  if (!Number.isFinite(fileSizeBytes) || fileSizeBytes <= 0 || fileSizeBytes > MAX_ORIGINAL_SIZE_BYTES) {
    return errorResponse('ขนาดไฟล์ดราฟต์ต้องไม่เกิน 15 MB', 400, 'FILE_TOO_LARGE');
  }

  const { data: order, error: orderError } = await auth.supabase
    .from('orders')
    .select('id, order_code')
    .eq('order_code', orderCode)
    .maybeSingle();

  if (orderError || !order) {
    return errorResponse('ไม่พบคำสั่งซื้อนี้', 404, 'ORDER_NOT_FOUND');
  }

  const { data: latestProof } = await auth.supabase
    .from('order_proofs')
    .select('version')
    .eq('order_id', order.id)
    .order('version', { ascending: false })
    .limit(1)
    .maybeSingle();

  const nextVersion = (latestProof?.version ?? 0) + 1;
  const ext = extFromMimeType(mimeType);
  const proofKey = `orders/${order.order_code}/proofs/v${nextVersion}_${crypto.randomUUID()}.${ext}`;

  const expiresInSeconds = 300;
  const uploadUrl = await createPresignedPutUrl(env, proofKey, mimeType, expiresInSeconds);

  return jsonResponse({
    version: nextVersion,
    proofKey,
    uploadUrl,
    expiresInSeconds,
  });
};
