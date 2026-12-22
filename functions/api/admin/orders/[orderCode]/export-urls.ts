import { authenticateAdminRequest, sanitizeOrderForCustomer } from '../../../../_lib/auth';
import type { Env } from '../../../../_lib/env';
import { errorResponse, jsonResponse } from '../../../../_lib/http';
import { createPresignedGetUrl } from '../../../../_lib/r2';

export const onRequestGet: PagesFunction<Env> = async ({ request, env, params }) => {
  const auth = await authenticateAdminRequest(request, env);
  if (!auth.ok) return auth.response;

  const orderCode = String(params.orderCode ?? '').trim();
  const { data: order, error } = await auth.supabase
    .from('orders')
    .select('*')
    .eq('order_code', orderCode)
    .maybeSingle();

  if (error || !order) {
    return errorResponse('ไม่พบคำสั่งซื้อนี้', 404, 'ORDER_NOT_FOUND');
  }

  const [productRes, slotsRes, fieldsRes, uploadsRes] = await Promise.all([
    auth.supabase.from('products').select('*').eq('id', order.product_id).single(),
    auth.supabase
      .from('product_slots')
      .select('*')
      .eq('product_id', order.product_id)
      .order('sort_order', { ascending: true }),
    auth.supabase
      .from('product_fields')
      .select('*')
      .eq('product_id', order.product_id)
      .order('sort_order', { ascending: true }),
    auth.supabase.from('order_uploads').select('*').eq('order_id', order.id),
  ]);

  if (productRes.error || slotsRes.error || fieldsRes.error || uploadsRes.error) {
    return errorResponse('ไม่สามารถเตรียมข้อมูลสำหรับ Export ได้', 500, 'DB_ERROR');
  }

  const uploadBySlotId = new Map((uploadsRes.data ?? []).map((u) => [u.slot_id, u]));
  const expiresInSeconds = 900; // 15 นาที

  const orderedFiles = await Promise.all(
    (slotsRes.data ?? [])
      .filter((slot) => uploadBySlotId.has(slot.id))
      .map(async (slot) => {
        const upload = uploadBySlotId.get(slot.id)!;
        const downloadUrl = await createPresignedGetUrl(
          env,
          upload.original_key,
          expiresInSeconds,
        );
        return {
          slotId: slot.id,
          slotKey: slot.slot_key,
          labelDisplay: slot.label_display,
          sortOrder: slot.sort_order,
          renamedFilename: upload.renamed_filename,
          originalFilename: upload.original_filename,
          mimeType: upload.mime_type,
          fileSizeBytes: upload.file_size_bytes,
          width: upload.width,
          height: upload.height,
          fileHash: upload.file_hash,
          downloadUrl,
        };
      }),
  );

  return jsonResponse({
    order: sanitizeOrderForCustomer(order),
    product: productRes.data,
    fields: fieldsRes.data ?? [],
    files: orderedFiles,
    expiresInSeconds,
  });
};
