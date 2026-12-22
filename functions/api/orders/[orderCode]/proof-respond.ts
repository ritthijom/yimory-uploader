import { authenticateOrderRequest, sanitizeOrderForCustomer } from '../../../_lib/auth';
import type { Env } from '../../../_lib/env';
import { errorResponse, jsonResponse, parseJsonBody } from '../../../_lib/http';
import { createPresignedGetUrl } from '../../../_lib/r2';

interface ProofRespondBody {
  proofId?: string;
  decision?: 'APPROVED' | 'REVISION';
  feedback?: string;
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  const orderCode = String(params.orderCode ?? '').trim();
  const auth = await authenticateOrderRequest(request, env, orderCode);
  if (!auth.ok) return auth.response;

  const { order, supabase } = auth;
  const body = await parseJsonBody<ProofRespondBody>(request);
  if (!body || !body.proofId || (body.decision !== 'APPROVED' && body.decision !== 'REVISION')) {
    return errorResponse('กรุณาระบุการตัดสินใจตรวจแบบให้ถูกต้อง (APPROVED / REVISION)', 400, 'INVALID_PAYLOAD');
  }

  const feedback = (body.feedback ?? '').trim();
  if (body.decision === 'REVISION' && !feedback) {
    return errorResponse('กรุณาระบุรายละเอียดจุดที่ต้องการแก้ไขก่อนส่งกลับทีมออกแบบ', 400, 'FEEDBACK_REQUIRED');
  }

  const { data: proof, error: proofError } = await supabase
    .from('order_proofs')
    .select('*')
    .eq('id', body.proofId)
    .eq('order_id', order.id)
    .maybeSingle();

  if (proofError || !proof) {
    return errorResponse('ไม่พบแบบดราฟต์ที่ระบุ', 404, 'PROOF_NOT_FOUND');
  }

  if (proof.status !== 'WAITING') {
    return errorResponse('แบบดราฟต์เวอร์ชันนี้ได้รับการตอบกลับไปแล้ว', 409, 'PROOF_ALREADY_RESPONDED');
  }

  const { data: updatedProof, error: updateProofError } = await supabase
    .from('order_proofs')
    .update({
      status: body.decision,
      customer_feedback: feedback || null,
    })
    .eq('id', proof.id)
    .select('*')
    .single();

  if (updateProofError || !updatedProof) {
    return errorResponse('ไม่สามารถบันทึกผลการตรวจแบบได้', 500, 'DB_ERROR');
  }

  const nextOrderStatus = body.decision === 'APPROVED' ? 'APPROVED' : 'DRAFTING';
  const { data: updatedOrder, error: updateOrderError } = await supabase
    .from('orders')
    .update({
      status: nextOrderStatus,
      updated_at: new Date().toISOString(),
    })
    .eq('id', order.id)
    .select('*')
    .single();

  if (updateOrderError || !updatedOrder) {
    return errorResponse('บันทึกผลการตรวจแบบแล้วแต่ไม่สามารถอัปเดตสถานะออเดอร์ได้', 500, 'DB_ERROR');
  }

  const proofUrl = await createPresignedGetUrl(env, updatedProof.proof_key, 1800);

  return jsonResponse({
    proof: {
      ...updatedProof,
      proof_url: proofUrl,
    },
    order: sanitizeOrderForCustomer(updatedOrder),
  });
};
