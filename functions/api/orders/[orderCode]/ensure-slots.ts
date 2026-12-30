import { authenticateOrderRequest } from '../../../_lib/auth';
import {
  ensureDynamicSlotsUpTo,
  FRAME_4X6_LAYOUT_TYPE,
  FRAME_4X6_SLUG,
} from '../../../_lib/ensureFrame4x6';
import type { Env } from '../../../_lib/env';
import { errorResponse, jsonResponse, parseJsonBody } from '../../../_lib/http';

interface EnsureSlotsBody {
  targetCount?: number;
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  const orderCode = String(params.orderCode ?? '').trim();
  const auth = await authenticateOrderRequest(request, env, orderCode);
  if (!auth.ok) return auth.response;

  const { order, supabase } = auth;
  if (order.status !== 'PENDING_UPLOAD') {
    return errorResponse('ออเดอร์นี้ถูกส่งแล้ว ไม่สามารถเพิ่มช่องอัปโหลดได้', 409, 'ORDER_LOCKED');
  }

  const body = await parseJsonBody<EnsureSlotsBody>(request);
  const requested = Number(body?.targetCount ?? 0);
  if (!Number.isFinite(requested) || requested < 2 || requested > 500) {
    return errorResponse('จำนวนช่องที่ต้องการไม่ถูกต้อง', 400, 'INVALID_TARGET_COUNT');
  }

  const { data: product, error: prodErr } = await supabase
    .from('products')
    .select('id, slug, layout_type')
    .eq('id', order.product_id)
    .maybeSingle();

  if (prodErr || !product) {
    return errorResponse('ไม่พบข้อมูลสินค้า', 404, 'PRODUCT_NOT_FOUND');
  }

  const isUnlimited =
    product.layout_type === FRAME_4X6_LAYOUT_TYPE || product.slug === FRAME_4X6_SLUG;
  if (!isUnlimited) {
    return errorResponse('สินค้านี้ไม่รองรับการเพิ่มจำนวนช่องอัตโนมัติ', 400, 'NOT_UNLIMITED_PRODUCT');
  }

  try {
    const slots = await ensureDynamicSlotsUpTo(supabase, product.id, requested);
    return jsonResponse({ slots });
  } catch (err) {
    return errorResponse(
      err instanceof Error ? err.message : 'ไม่สามารถเพิ่มช่องอัปโหลดได้',
      500,
      'DB_ERROR',
    );
  }
};
