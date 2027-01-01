import { authenticateAdminRequest, sanitizeOrderForCustomer } from '../../../_lib/auth';
import {
  getBundleId,
  getBundleItemIndex,
  parseBundleChildren,
} from '../../../_lib/bundle';
import {
  ensureDynamicSlotsUpTo,
  FRAME_4X6_LAYOUT_TYPE,
  FRAME_4X6_SLUG,
} from '../../../_lib/ensureFrame4x6';
import type { Env } from '../../../_lib/env';
import { errorResponse, jsonResponse, parseJsonBody } from '../../../_lib/http';
import {
  applyEffectiveStatusToOrder,
  PENDING_PAYMENT_STATUS,
  resolveEffectiveOrderStatus,
} from '../../../_lib/orderStatus';
import { createPresignedGetUrl, deleteR2Object } from '../../../_lib/r2';

const VALID_STATUSES = new Set([
  'PENDING_PAYMENT',
  'PENDING_UPLOAD',
  'SUBMITTED',
  'DRAFTING',
  'WAITING_APPROVAL',
  'APPROVED',
  'PRINTING',
  'SHIPPED',
  'CANCELLED',
]);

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

  const [productRes, slotsRes, fieldsRes, uploadsRes, proofsRes] = await Promise.all([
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
    auth.supabase
      .from('order_uploads')
      .select('*')
      .eq('order_id', order.id)
      .order('uploaded_at', { ascending: true }),
    auth.supabase
      .from('order_proofs')
      .select('*')
      .eq('order_id', order.id)
      .order('version', { ascending: false }),
  ]);

  const [uploadsWithUrls, proofsWithUrls] = await Promise.all([
    Promise.all(
      (uploadsRes.data ?? []).map(async (u) => ({
        ...u,
        thumb_url: await createPresignedGetUrl(env, u.thumb_key, 1800),
      })),
    ),
    Promise.all(
      (proofsRes.data ?? []).map(async (p) => ({
        ...p,
        proof_url: await createPresignedGetUrl(env, p.proof_key, 1800),
      })),
    ),
  ]);

  // Resolve bundle siblings if this order belongs to a multi-item bundle
  let bundleSiblings: Array<{
    order_code: string;
    product_id: string;
    product_name: string;
    product_slug: string;
    layout_type: string;
    item_index: number;
    item_label: string | null;
    upload_count: number;
    total_slots: number;
    required_slots: number;
    status: string;
  }> | undefined;

  const fv = (order.field_values as Record<string, string> | null) ?? null;
  const bundleId = getBundleId({ order_code: order.order_code, field_values: fv });
  if (bundleId) {
    const primaryRes =
      bundleId === order.order_code
        ? { data: order }
        : await auth.supabase
            .from('orders')
            .select('order_code, field_values')
            .eq('order_code', bundleId)
            .maybeSingle();

    const childCodes = parseBundleChildren(
      (primaryRes.data?.field_values as Record<string, string> | null) ?? null,
    );
    const allCodes = [bundleId, ...childCodes];
    if (allCodes.length >= 2) {
      const [sibRes, allSlotsRes] = await Promise.all([
        auth.supabase
          .from('orders')
          .select('id, order_code, product_id, status, field_values, products(id, slug, name, layout_type), order_uploads(id)')
          .in('order_code', allCodes),
        auth.supabase.from('product_slots').select('product_id, is_required'),
      ]);
      const slotMap = new Map<string, { total: number; required: number }>();
      for (const s of allSlotsRes.data ?? []) {
        const cur = slotMap.get(s.product_id) ?? { total: 0, required: 0 };
        cur.total += 1;
        if (s.is_required) cur.required += 1;
        slotMap.set(s.product_id, cur);
      }
      const sortedSibs = (sibRes.data ?? []).sort(
        (a, b) =>
          getBundleItemIndex({ field_values: a.field_values as Record<string, string> | null }) -
          getBundleItemIndex({ field_values: b.field_values as Record<string, string> | null }),
      );
      bundleSiblings = sortedSibs.map((s, idx) => {
        const prod = (Array.isArray(s.products) ? s.products[0] : s.products) as
          | { slug?: string; name?: string; layout_type?: string }
          | null;
        const uploadsLen = Array.isArray(s.order_uploads) ? s.order_uploads.length : 0;
        const counts = slotMap.get(s.product_id) ?? { total: 0, required: 0 };
        const isUnlim = prod?.layout_type === 'unlimited_pairs' || prod?.slug === 'frame-4x6-pair';
        const sFv = (s.field_values as Record<string, string> | null) ?? null;
        return {
          order_code: s.order_code,
          product_id: s.product_id,
          product_name: prod?.name ?? 'สินค้า',
          product_slug: prod?.slug ?? '',
          layout_type: prod?.layout_type ?? 'grid',
          item_index: idx + 1,
          item_label: sFv?._bundle_label || null,
          upload_count: uploadsLen,
          total_slots: isUnlim ? Math.max(2, Math.ceil(uploadsLen / 2) * 2) : counts.total,
          required_slots: isUnlim ? 2 : counts.required,
          status: resolveEffectiveOrderStatus({ status: String(s.status ?? ''), field_values: sFv }),
        };
      });
    }
  }

  return jsonResponse({
    order: applyEffectiveStatusToOrder(sanitizeOrderForCustomer(order)),
    product: productRes.data,
    slots: slotsRes.data ?? [],
    fields: fieldsRes.data ?? [],
    uploads: uploadsWithUrls,
    proofs: proofsWithUrls,
    ...(bundleSiblings && bundleSiblings.length >= 2 ? { bundle_siblings: bundleSiblings } : {}),
  });
};

const VALID_CHANNELS = new Set([
  'FB',
  'LINE',
  'SP',
  'TM',
  'DIRECT',
  'FACEBOOK',
  'SHOPEE',
  'IG',
  'TIKTOK',
]);

interface ProductVariantDef {
  key: string;
  default?: string;
  options?: Array<{ value: string }>;
}

function preserveSystemFields(fv: Record<string, string>): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const [k, v] of Object.entries(fv)) {
    if (
      k.startsWith('_bundle_') ||
      k.startsWith('_econ_') ||
      k === 'status_override' ||
      k === 'shipping_name' ||
      k === 'shipping_phone' ||
      k === 'shipping_address' ||
      k === 'shipping_carrier' ||
      k === 'tracking_number' ||
      k === 'customer_note'
    ) {
      kept[k] = v;
    }
  }
  return kept;
}

async function buildProductDefaultsForEdit(
  supabase: ReturnType<typeof import('../../../_lib/supabase').createAdminSupabase>,
  productId: string,
  initialFrameCount?: number,
) {
  const [productRes, fieldsRes] = await Promise.all([
    supabase
      .from('products')
      .select('id, slug, layout_type, variants')
      .eq('id', productId)
      .maybeSingle(),
    supabase
      .from('product_fields')
      .select('field_key, default_value')
      .eq('product_id', productId),
  ]);

  if (productRes.error || !productRes.data) {
    return null;
  }

  const prod = productRes.data;
  const defaultVariant: Record<string, string> = {};
  const variantDefs = (prod.variants ?? []) as ProductVariantDef[];
  for (const v of variantDefs) {
    if (v.default) {
      defaultVariant[v.key] = v.default;
    } else if (v.options && v.options.length > 0) {
      defaultVariant[v.key] = v.options[0].value;
    }
  }

  const defaultFieldValues: Record<string, string> = {};
  for (const f of fieldsRes.data ?? []) {
    if (f.default_value) {
      defaultFieldValues[f.field_key] = f.default_value;
    }
  }

  const isUnlimited4x6 =
    prod.layout_type === FRAME_4X6_LAYOUT_TYPE || prod.slug === FRAME_4X6_SLUG;
  if (isUnlimited4x6 && typeof initialFrameCount === 'number' && Number.isFinite(initialFrameCount)) {
    const cleanFrames = Math.min(500, Math.max(2, Math.ceil(initialFrameCount / 2) * 2));
    defaultFieldValues.initial_frame_count = String(cleanFrames);
    await ensureDynamicSlotsUpTo(supabase, prod.id, cleanFrames);
  }

  return { prod, defaultVariant, defaultFieldValues };
}

async function clearUploadsForProductChange(
  supabase: ReturnType<typeof import('../../../_lib/supabase').createAdminSupabase>,
  env: Env,
  orderId: string,
) {
  const { data: uploads } = await supabase
    .from('order_uploads')
    .select('original_key, thumb_key')
    .eq('order_id', orderId);
  const keys: string[] = [];
  for (const u of uploads ?? []) {
    if (u.original_key) keys.push(u.original_key);
    if (u.thumb_key) keys.push(u.thumb_key);
  }
  if (keys.length > 0) {
    await Promise.allSettled(keys.map((k) => deleteR2Object(env, k)));
    await supabase.from('order_uploads').delete().eq('order_id', orderId);
  }
}

interface PatchAdminOrderBody {
  status?: string;
  product_id?: string;
  initial_frame_count?: number;
  channel?: string;
  customer_name?: string | null;
  external_ref?: string | null;
  customer_note?: string | null;
  selected_variant?: Record<string, string>;
  field_values?: Record<string, string>;
  bundle_item_updates?: Array<{
    order_code: string;
    product_id?: string;
    item_label?: string | null;
    initial_frame_count?: number;
  }>;
  add_bundle_items?: Array<{
    product_id: string;
    item_label?: string | null;
    initial_frame_count?: number;
  }>;
}

export const onRequestPatch: PagesFunction<Env> = async ({ request, env, params }) => {
  const auth = await authenticateAdminRequest(request, env);
  if (!auth.ok) return auth.response;

  const orderCode = String(params.orderCode ?? '').trim();
  const body = await parseJsonBody<PatchAdminOrderBody>(request);
  if (!body) {
    return errorResponse('รูปแบบข้อมูลไม่ถูกต้อง', 400, 'INVALID_JSON');
  }

  const { data: currentOrder, error: findErr } = await auth.supabase
    .from('orders')
    .select('*')
    .eq('order_code', orderCode)
    .maybeSingle();

  if (findErr) {
    return errorResponse('ไม่สามารถค้นหาออเดอร์ได้', 500, 'DB_ERROR');
  }
  if (!currentOrder) {
    return errorResponse('ไม่พบคำสั่งซื้อนี้', 404, 'ORDER_NOT_FOUND');
  }

  const updates: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };

  let existingFieldValues: Record<string, string> = {
    ...((currentOrder.field_values as Record<string, string> | null) ?? {}),
  };

  // 1. Handle product switch on the target order (e.g. admin picked wrong product when creating)
  if (body.product_id && body.product_id !== currentOrder.product_id) {
    const defaults = await buildProductDefaultsForEdit(
      auth.supabase,
      body.product_id,
      body.initial_frame_count,
    );
    if (!defaults) {
      return errorResponse('ไม่พบสินค้าที่ต้องการเปลี่ยน', 404, 'PRODUCT_NOT_FOUND');
    }
    await clearUploadsForProductChange(auth.supabase, env, currentOrder.id);
    updates.product_id = defaults.prod.id;
    updates.selected_variant = defaults.defaultVariant;
    existingFieldValues = {
      ...defaults.defaultFieldValues,
      ...preserveSystemFields(existingFieldValues),
    };
    updates.field_values = existingFieldValues;
  } else if (
    typeof body.initial_frame_count === 'number' &&
    Number.isFinite(body.initial_frame_count)
  ) {
    const cleanFrames = Math.min(500, Math.max(2, Math.ceil(body.initial_frame_count / 2) * 2));
    existingFieldValues.initial_frame_count = String(cleanFrames);
    updates.field_values = existingFieldValues;
    await ensureDynamicSlotsUpTo(auth.supabase, currentOrder.product_id, cleanFrames);
  }

  // 2. Merge explicit selected_variant & field_values patch (e.g. admin editing for customer, economics, tracking)
  if (body.selected_variant && typeof body.selected_variant === 'object') {
    updates.selected_variant = {
      ...((updates.selected_variant as Record<string, string> | undefined) ??
        (currentOrder.selected_variant as Record<string, string> | null) ??
        {}),
      ...body.selected_variant,
    };
  }
  if (body.field_values && typeof body.field_values === 'object') {
    Object.assign(existingFieldValues, body.field_values);
    updates.field_values = existingFieldValues;
  }

  if (body.channel !== undefined) {
    const cleanChannel = String(body.channel).trim().toUpperCase();
    if (!VALID_CHANNELS.has(cleanChannel)) {
      return errorResponse('ช่องทางสั่งซื้อไม่ถูกต้อง', 400, 'INVALID_CHANNEL');
    }
    updates.channel = cleanChannel;
  }

  if (body.status !== undefined) {
    if (!VALID_STATUSES.has(body.status)) {
      return errorResponse('สถานะออเดอร์ไม่ถูกต้อง', 400, 'INVALID_STATUS');
    }

    if (body.status === PENDING_PAYMENT_STATUS) {
      const cleanFields = { ...existingFieldValues };
      delete cleanFields.status_override;
      updates.status = PENDING_PAYMENT_STATUS;
      if (existingFieldValues.status_override) {
        existingFieldValues = cleanFields;
        updates.field_values = cleanFields;
      }
    } else {
      updates.status = body.status;
      if (body.status === 'SUBMITTED' && !currentOrder.submitted_at) {
        updates.submitted_at = new Date().toISOString();
      }
      if (body.status === 'SHIPPED') {
        updates.shipped_at = new Date().toISOString();
      }
      if (existingFieldValues.status_override) {
        const cleanFields = { ...existingFieldValues };
        delete cleanFields.status_override;
        existingFieldValues = cleanFields;
        updates.field_values = cleanFields;
      }
    }
  }

  if (body.customer_name !== undefined) updates.customer_name = body.customer_name;
  if (body.external_ref !== undefined) updates.external_ref = body.external_ref;
  if (body.customer_note !== undefined) updates.customer_note = body.customer_note;

  // 3. Optionally add new bundle child items using the SAME customer link & token!
  if (Array.isArray(body.add_bundle_items) && body.add_bundle_items.length > 0) {
    const existingChildren = parseBundleChildren(existingFieldValues);
    const currentTotal = existingChildren.length > 0 ? existingChildren.length + 1 : 1;
    const newTotal = currentTotal + body.add_bundle_items.length;
    const addedCodes: string[] = [];

    for (let i = 0; i < body.add_bundle_items.length; i++) {
      const rawAdd = body.add_bundle_items[i];
      if (!rawAdd?.product_id) continue;
      const defaults = await buildProductDefaultsForEdit(
        auth.supabase,
        rawAdd.product_id,
        rawAdd.initial_frame_count,
      );
      if (!defaults) continue;

      const itemIdx = currentTotal + addedCodes.length + 1;
      let childCode = `${currentOrder.order_code}-${itemIdx}`;
      // Ensure unique child order_code if a previous child existed with that suffix
      let suffix = itemIdx;
      while (existingChildren.includes(childCode) || addedCodes.includes(childCode)) {
        suffix += 1;
        childCode = `${currentOrder.order_code}-${suffix}`;
      }

      const childFv: Record<string, string> = {
        ...defaults.defaultFieldValues,
        _bundle_id: currentOrder.order_code,
        _bundle_role: 'child',
        _bundle_index: String(itemIdx),
        _bundle_total: String(newTotal),
      };
      if (rawAdd.item_label?.trim()) childFv._bundle_label = rawAdd.item_label.trim();
      if (existingFieldValues.shipping_name) childFv.shipping_name = existingFieldValues.shipping_name;
      if (existingFieldValues.shipping_phone) childFv.shipping_phone = existingFieldValues.shipping_phone;
      if (existingFieldValues.shipping_address) childFv.shipping_address = existingFieldValues.shipping_address;
      if (existingFieldValues.shipping_carrier) childFv.shipping_carrier = existingFieldValues.shipping_carrier;
      if (existingFieldValues.tracking_number) childFv.tracking_number = existingFieldValues.tracking_number;

      const effectiveStatus = resolveEffectiveOrderStatus(currentOrder);
      const childPayload = {
        order_code: childCode,
        access_token_hash: currentOrder.access_token_hash,
        upload_link_path: currentOrder.upload_link_path,
        channel: (updates.channel as string | undefined) ?? currentOrder.channel,
        external_ref:
          body.external_ref !== undefined ? body.external_ref : currentOrder.external_ref,
        customer_name:
          body.customer_name !== undefined ? body.customer_name : currentOrder.customer_name,
        product_id: defaults.prod.id,
        selected_variant: defaults.defaultVariant,
        field_values: childFv,
        customer_note:
          body.customer_note !== undefined ? body.customer_note : currentOrder.customer_note,
        status: effectiveStatus,
      };

      const ins = await auth.supabase.from('orders').insert(childPayload).select('order_code').single();
      if (ins.error?.code === '23514' && effectiveStatus === PENDING_PAYMENT_STATUS) {
        const retryIns = await auth.supabase
          .from('orders')
          .insert({
            ...childPayload,
            status: 'PENDING_UPLOAD',
            field_values: { ...childFv, status_override: PENDING_PAYMENT_STATUS },
          })
          .select('order_code')
          .single();
        if (retryIns.data?.order_code) addedCodes.push(retryIns.data.order_code);
      } else if (ins.data?.order_code) {
        addedCodes.push(ins.data.order_code);
      }
    }

    if (addedCodes.length > 0) {
      const allChildCodes = [...existingChildren, ...addedCodes];
      const finalTotal = allChildCodes.length + 1;
      existingFieldValues._bundle_id = currentOrder.order_code;
      existingFieldValues._bundle_role = 'primary';
      existingFieldValues._bundle_index = '1';
      existingFieldValues._bundle_total = String(finalTotal);
      existingFieldValues._bundle_children = JSON.stringify(allChildCodes);
      updates.field_values = existingFieldValues;

      // Update _bundle_total on previously existing children
      if (existingChildren.length > 0) {
        const { data: oldChildren } = await auth.supabase
          .from('orders')
          .select('id, field_values')
          .in('order_code', existingChildren);
        await Promise.allSettled(
          (oldChildren ?? []).map((oc) =>
            auth.supabase
              .from('orders')
              .update({
                field_values: {
                  ...((oc.field_values as Record<string, string> | null) ?? {}),
                  _bundle_total: String(finalTotal),
                },
              })
              .eq('id', oc.id),
          ),
        );
      }
    }
  }

  let { data: updated, error } = await auth.supabase
    .from('orders')
    .update(updates)
    .eq('order_code', orderCode)
    .select('*')
    .maybeSingle();

  // Graceful fallback if live DB orders_status_check constraint has not been migrated yet (Postgres 23514)
  if (error?.code === '23514' && body.status === PENDING_PAYMENT_STATUS) {
    const fallbackUpdates: Record<string, unknown> = {
      ...updates,
      field_values: {
        ...existingFieldValues,
        status_override: PENDING_PAYMENT_STATUS,
      },
    };
    delete fallbackUpdates.status;
    const retry = await auth.supabase
      .from('orders')
      .update(fallbackUpdates)
      .eq('order_code', orderCode)
      .select('*')
      .maybeSingle();
    updated = retry.data;
    error = retry.error;
  }

  if (error) {
    return errorResponse('ไม่สามารถอัปเดตออเดอร์ได้', 500, 'DB_ERROR');
  }

  if (!updated) {
    return errorResponse('ไม่พบคำสั่งซื้อนี้', 404, 'ORDER_NOT_FOUND');
  }

  // 4. Handle per-item edits on sibling items (product_id / item_label / initial_frame_count)
  if (Array.isArray(body.bundle_item_updates) && body.bundle_item_updates.length > 0) {
    for (const itemEdit of body.bundle_item_updates) {
      if (!itemEdit?.order_code || itemEdit.order_code === orderCode) continue;
      const { data: sib } = await auth.supabase
        .from('orders')
        .select('*')
        .eq('order_code', itemEdit.order_code)
        .maybeSingle();
      if (!sib) continue;

      let sibFv: Record<string, string> = {
        ...((sib.field_values as Record<string, string> | null) ?? {}),
      };
      const sibUpdates: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };

      if (itemEdit.product_id && itemEdit.product_id !== sib.product_id) {
        const defaults = await buildProductDefaultsForEdit(
          auth.supabase,
          itemEdit.product_id,
          itemEdit.initial_frame_count,
        );
        if (defaults) {
          await clearUploadsForProductChange(auth.supabase, env, sib.id);
          sibUpdates.product_id = defaults.prod.id;
          sibUpdates.selected_variant = defaults.defaultVariant;
          sibFv = {
            ...defaults.defaultFieldValues,
            ...preserveSystemFields(sibFv),
          };
        }
      } else if (
        typeof itemEdit.initial_frame_count === 'number' &&
        Number.isFinite(itemEdit.initial_frame_count)
      ) {
        const cleanFrames = Math.min(
          500,
          Math.max(2, Math.ceil(itemEdit.initial_frame_count / 2) * 2),
        );
        sibFv.initial_frame_count = String(cleanFrames);
        await ensureDynamicSlotsUpTo(auth.supabase, sib.product_id, cleanFrames);
      }

      if (itemEdit.item_label !== undefined) {
        if (itemEdit.item_label?.trim()) {
          sibFv._bundle_label = itemEdit.item_label.trim();
        } else {
          delete sibFv._bundle_label;
        }
      }

      sibUpdates.field_values = sibFv;
      await auth.supabase.from('orders').update(sibUpdates).eq('id', sib.id);
    }
  }

  // 5. Sync status & shared metadata/shipping/tracking fields across sibling bundle orders
  const updatedFv = (updated.field_values as Record<string, string> | null) ?? null;
  const bundleId = getBundleId({ order_code: updated.order_code, field_values: updatedFv });
  const hasSharedSync =
    body.status !== undefined ||
    body.channel !== undefined ||
    body.customer_name !== undefined ||
    body.external_ref !== undefined ||
    body.customer_note !== undefined ||
    Boolean(body.field_values && 'shipping_name' in body.field_values) ||
    Boolean(body.field_values && 'shipping_phone' in body.field_values) ||
    Boolean(body.field_values && 'shipping_address' in body.field_values) ||
    Boolean(body.field_values?.tracking_number) ||
    Boolean(body.field_values?.shipping_carrier);

  if (bundleId && hasSharedSync) {
    const primaryRes =
      bundleId === updated.order_code
        ? { data: updated }
        : await auth.supabase
            .from('orders')
            .select('order_code, field_values')
            .eq('order_code', bundleId)
            .maybeSingle();
    const childCodes = parseBundleChildren(
      (primaryRes.data?.field_values as Record<string, string> | null) ?? null,
    );
    const siblingCodes = [bundleId, ...childCodes].filter((c) => c !== updated.order_code);
    if (siblingCodes.length > 0) {
      const { data: sibRows } = await auth.supabase
        .from('orders')
        .select('id, field_values')
        .in('order_code', siblingCodes);

      await Promise.allSettled(
        (sibRows ?? []).map(async (sib) => {
          const sibFv: Record<string, string> = {
            ...((sib.field_values as Record<string, string> | null) ?? {}),
          };
          if (body.field_values && 'shipping_name' in body.field_values) {
            sibFv.shipping_name = body.field_values.shipping_name;
          }
          if (body.field_values && 'shipping_phone' in body.field_values) {
            sibFv.shipping_phone = body.field_values.shipping_phone;
          }
          if (body.field_values && 'shipping_address' in body.field_values) {
            sibFv.shipping_address = body.field_values.shipping_address;
          }
          if (body.field_values?.shipping_carrier) {
            sibFv.shipping_carrier = body.field_values.shipping_carrier;
          }
          if (body.field_values?.tracking_number) {
            sibFv.tracking_number = body.field_values.tracking_number;
          }
          const sibUpdates: Record<string, unknown> = {
            updated_at: new Date().toISOString(),
            field_values: sibFv,
          };
          if (updates.channel !== undefined) sibUpdates.channel = updates.channel;
          if (body.customer_name !== undefined) sibUpdates.customer_name = body.customer_name;
          if (body.external_ref !== undefined) sibUpdates.external_ref = body.external_ref;
          if (body.customer_note !== undefined) sibUpdates.customer_note = body.customer_note;
          if (body.status !== undefined) {
            if (body.status === PENDING_PAYMENT_STATUS) {
              delete sibFv.status_override;
              sibUpdates.status = PENDING_PAYMENT_STATUS;
            } else {
              delete sibFv.status_override;
              sibUpdates.status = body.status;
              if (body.status === 'SUBMITTED') {
                sibUpdates.submitted_at = new Date().toISOString();
              }
              if (body.status === 'SHIPPED') sibUpdates.shipped_at = new Date().toISOString();
            }
          }
          const res = await auth.supabase.from('orders').update(sibUpdates).eq('id', sib.id);
          if (res.error?.code === '23514' && body.status === PENDING_PAYMENT_STATUS) {
            const fb: Record<string, unknown> = {
              ...sibUpdates,
              field_values: { ...sibFv, status_override: PENDING_PAYMENT_STATUS },
            };
            delete fb.status;
            await auth.supabase.from('orders').update(fb).eq('id', sib.id);
          }
        }),
      );
    }
  }

  return jsonResponse({
    order: applyEffectiveStatusToOrder(sanitizeOrderForCustomer(updated)),
  });
};

export const onRequestDelete: PagesFunction<Env> = async ({ request, env, params }) => {
  const auth = await authenticateAdminRequest(request, env);
  if (!auth.ok) return auth.response;

  const orderCode = String(params.orderCode ?? '').trim();
  const url = new URL(request.url);
  const mode = url.searchParams.get('mode') === 'files_only' ? 'files_only' : 'full';

  const { data: order, error: findError } = await auth.supabase
    .from('orders')
    .select('id, order_code, field_values')
    .eq('order_code', orderCode)
    .maybeSingle();

  if (findError) {
    return errorResponse('ไม่สามารถค้นหาออเดอร์ที่ต้องการลบได้', 500, 'DB_ERROR');
  }

  if (!order) {
    return errorResponse('ไม่พบคำสั่งซื้อนี้', 404, 'ORDER_NOT_FOUND');
  }

  // If deleting a bundle primary order, include all child orders in cleanup
  const childCodes = parseBundleChildren(
    (order.field_values as Record<string, string> | null) ?? null,
  );
  let targetOrderIds = [order.id];
  if (childCodes.length > 0) {
    const { data: childOrders } = await auth.supabase
      .from('orders')
      .select('id')
      .in('order_code', childCodes);
    targetOrderIds = [order.id, ...(childOrders ?? []).map((c) => c.id)];
  }

  const [uploadsRes, proofsRes] = await Promise.all([
    auth.supabase
      .from('order_uploads')
      .select('original_key, thumb_key')
      .in('order_id', targetOrderIds),
    auth.supabase
      .from('order_proofs')
      .select('proof_key')
      .in('order_id', targetOrderIds),
  ]);

  const keysToDelete: string[] = [];
  for (const u of uploadsRes.data ?? []) {
    if (u.original_key) keysToDelete.push(u.original_key);
    if (u.thumb_key) keysToDelete.push(u.thumb_key);
  }
  for (const p of proofsRes.data ?? []) {
    if (p.proof_key) keysToDelete.push(p.proof_key);
  }

  if (keysToDelete.length > 0) {
    await Promise.allSettled(keysToDelete.map((key) => deleteR2Object(env, key)));
  }

  if (mode === 'files_only') {
    await Promise.all([
      auth.supabase.from('order_uploads').delete().in('order_id', targetOrderIds),
      auth.supabase.from('order_proofs').delete().in('order_id', targetOrderIds),
    ]);
    return jsonResponse({
      deleted: true,
      mode: 'files_only',
      orderCode: order.order_code,
      deletedR2ObjectsCount: keysToDelete.length,
    });
  }

  const { error: deleteOrderError } = await auth.supabase
    .from('orders')
    .delete()
    .in('id', targetOrderIds);

  if (deleteOrderError) {
    return errorResponse('ลบไฟล์แล้วแต่ไม่สามารถลบแถวออเดอร์ออกจากฐานข้อมูลได้', 500, 'DB_ERROR');
  }

  return jsonResponse({
    deleted: true,
    mode: 'full',
    orderCode: order.order_code,
    deletedR2ObjectsCount: keysToDelete.length,
  });
};
