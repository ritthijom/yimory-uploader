import {
  authenticateAdminRequest,
  sanitizeOrderForCustomer,
  type OrderRecord,
} from '../../../../_lib/auth';
import {
  getBundleId,
  getBundleItemIndex,
  parseBundleChildren,
  sanitizeFolderSegment,
} from '../../../../_lib/bundle';
import type { Env } from '../../../../_lib/env';
import { errorResponse, jsonResponse } from '../../../../_lib/http';
import { createPresignedGetUrl } from '../../../../_lib/r2';

async function buildExportSection(
  supabase: ReturnType<typeof import('../../../../_lib/supabase').createAdminSupabase>,
  env: Env,
  order: OrderRecord,
  expiresInSeconds: number,
  folderPrefix?: string,
) {
  const productId = String(order.product_id);
  const orderId = String(order.id);
  const [productRes, slotsRes, fieldsRes, uploadsRes] = await Promise.all([
    supabase.from('products').select('*').eq('id', productId).single(),
    supabase
      .from('product_slots')
      .select('*')
      .eq('product_id', productId)
      .order('sort_order', { ascending: true }),
    supabase
      .from('product_fields')
      .select('*')
      .eq('product_id', productId)
      .order('sort_order', { ascending: true }),
    supabase.from('order_uploads').select('*').eq('order_id', orderId),
  ]);

  if (productRes.error || slotsRes.error || fieldsRes.error || uploadsRes.error) {
    throw new Error('EXPORT_LOAD_FAILED');
  }

  const uploadBySlotId = new Map((uploadsRes.data ?? []).map((u) => [u.slot_id, u]));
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
          renamedFilename: folderPrefix
            ? `${folderPrefix}/${upload.renamed_filename}`
            : upload.renamed_filename,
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

  return {
    order: sanitizeOrderForCustomer(order),
    product: productRes.data,
    fields: fieldsRes.data ?? [],
    files: orderedFiles,
  };
}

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

  const expiresInSeconds = 900; // 15 นาที
  const fv = (order.field_values as Record<string, string> | null) ?? null;
  const bundleId = getBundleId({ order_code: order.order_code, field_values: fv });

  try {
    // Check if this order is part of a multi-item bundle -> export ALL items in subfolders
    if (bundleId) {
      const primaryRes =
        bundleId === order.order_code
          ? { data: order }
          : await auth.supabase.from('orders').select('*').eq('order_code', bundleId).maybeSingle();
      const childCodes = parseBundleChildren(
        (primaryRes.data?.field_values as Record<string, string> | null) ?? null,
      );
      const allCodes = [bundleId, ...childCodes];

      if (allCodes.length >= 2) {
        const { data: allOrders } = await auth.supabase
          .from('orders')
          .select('*')
          .in('order_code', allCodes);

        const sortedOrders = (allOrders ?? []).sort(
          (a, b) =>
            getBundleItemIndex({ field_values: a.field_values as Record<string, string> | null }) -
            getBundleItemIndex({ field_values: b.field_values as Record<string, string> | null }),
        );

        const sections = [];
        for (let i = 0; i < sortedOrders.length; i++) {
          const itemOrder = sortedOrders[i];
          const prodMeta = await auth.supabase
            .from('products')
            .select('slug')
            .eq('id', itemOrder.product_id)
            .maybeSingle();
          const folderName = `${String(i + 1).padStart(2, '0')}_${sanitizeFolderSegment(
            prodMeta.data?.slug || `item-${i + 1}`,
          )}`;
          const sec = await buildExportSection(
            auth.supabase,
            env,
            itemOrder,
            expiresInSeconds,
            folderName,
          );
          const itemFv = (itemOrder.field_values as Record<string, string> | null) ?? null;
          sections.push({
            itemIndex: i + 1,
            itemLabel: itemFv?._bundle_label || null,
            folderName,
            ...sec,
          });
        }

        const primarySec = sections[0];
        const allFiles = sections.flatMap((s) => s.files);

        return jsonResponse({
          order: primarySec.order,
          product: primarySec.product,
          fields: primarySec.fields,
          files: allFiles,
          expiresInSeconds,
          bundleSections: sections,
        });
      }
    }

    const single = await buildExportSection(auth.supabase, env, order, expiresInSeconds);
    return jsonResponse({
      ...single,
      expiresInSeconds,
    });
  } catch {
    return errorResponse('ไม่สามารถเตรียมข้อมูลสำหรับ Export ได้', 500, 'DB_ERROR');
  }
};
