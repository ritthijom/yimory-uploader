import { authenticateAdminRequest, sanitizeOrderForCustomer } from '../../../../_lib/auth';
import type { Env } from '../../../../_lib/env';
import { MAX_ORIGINAL_SIZE_BYTES } from '../../../../_lib/filename';
import { errorResponse, jsonResponse, parseJsonBody } from '../../../../_lib/http';
import { createPresignedGetUrl, deleteR2Object, headR2Object } from '../../../../_lib/r2';

interface ProofConfirmBody {
  version?: number;
  proofKey?: string;
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  const auth = await authenticateAdminRequest(request, env);
  if (!auth.ok) return auth.response;

  const orderCode = String(params.orderCode ?? '').trim();
  const body = await parseJsonBody<ProofConfirmBody>(request);
  if (!body || !body.proofKey || !body.version) {
    return errorResponse('ข้อมูลยืนยันดราฟต์ไม่ครบถ้วน', 400, 'INVALID_PAYLOAD');
  }

  const { data: order, error: orderError } = await auth.supabase
    .from('orders')
    .select('*')
    .eq('order_code', orderCode)
    .maybeSingle();

  if (orderError || !order) {
    return errorResponse('ไม่พบคำสั่งซื้อนี้', 404, 'ORDER_NOT_FOUND');
  }

  const expectedPrefix = `orders/${order.order_code}/proofs/`;
  if (!body.proofKey.startsWith(expectedPrefix) || body.proofKey.includes('..')) {
    return errorResponse('ตำแหน่งไฟล์ดราฟต์ไม่ถูกต้อง', 400, 'INVALID_KEY');
  }

  const head = await headR2Object(env, body.proofKey);
  if (!head) {
    return errorResponse('ไม่พบไฟล์ดราฟต์บนระบบจัดเก็บ กรุณาลองอัปโหลดใหม่', 400, 'OBJECT_NOT_FOUND');
  }

  if (head.contentLength <= 0 || head.contentLength > MAX_ORIGINAL_SIZE_BYTES) {
    await deleteR2Object(env, body.proofKey).catch(() => {});
    return errorResponse('ขนาดไฟล์ดราฟต์เกินขีดจำกัด (15 MB)', 400, 'FILE_TOO_LARGE');
  }

  const { data: savedProof, error: insertError } = await auth.supabase
    .from('order_proofs')
    .insert({
      order_id: order.id,
      version: Math.round(body.version),
      proof_key: body.proofKey,
      status: 'WAITING',
    })
    .select('*')
    .single();

  if (insertError || !savedProof) {
    return errorResponse('ไม่สามารถบันทึกข้อมูลดราฟต์ได้', 500, 'DB_ERROR');
  }

  const { data: updatedOrder, error: orderUpdateError } = await auth.supabase
    .from('orders')
    .update({
      status: 'WAITING_APPROVAL',
      updated_at: new Date().toISOString(),
    })
    .eq('id', order.id)
    .select('*')
    .single();

  if (orderUpdateError || !updatedOrder) {
    return errorResponse('บันทึกดราฟต์แล้วแต่ไม่สามารถอัปเดตสถานะออเดอร์ได้', 500, 'DB_ERROR');
  }

  const proofUrl = await createPresignedGetUrl(env, savedProof.proof_key, 1800);

  return jsonResponse({
    proof: {
      ...savedProof,
      proof_url: proofUrl,
    },
    order: sanitizeOrderForCustomer(updatedOrder),
  });
};
