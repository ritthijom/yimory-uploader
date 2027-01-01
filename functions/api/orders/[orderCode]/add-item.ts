import { authenticateOrderRequest } from '../../../_lib/auth';
import { parseBundleChildren } from '../../../_lib/bundle';
import type { Env } from '../../../_lib/env';
import { errorResponse, jsonResponse, parseJsonBody } from '../../../_lib/http';
import { PENDING_PAYMENT_STATUS, resolveEffectiveOrderStatus } from '../../../_lib/orderStatus';

const MAX_BUNDLE_ITEMS = 20;

interface AddItemBody {
  productId?: string;
  itemLabel?: string;
}

interface ProductVariantDef {
  key: string;
  default?: string;
  options?: Array<{ value: string }>;
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  const orderCode = String(params.orderCode ?? '').trim();
  if (!orderCode) {
    return errorResponse('ไม่พบรหัสคำสั่งซื้อ', 400, 'INVALID_ORDER_CODE');
  }

  const auth = await authenticateOrderRequest(request, env, orderCode);
  if (!auth.ok) return auth.response;

  const { order, supabase } = auth;
  const effectiveStatus = resolveEffectiveOrderStatus(order);
  if (effectiveStatus !== 'PENDING_UPLOAD' && effectiveStatus !== 'PENDING_PAYMENT') {
    return errorResponse(
      'ออเดอร์นี้ถูกยืนยันส่งรูปแล้ว ไม่สามารถเพิ่มชิ้นงานได้',
      409,
      'ORDER_LOCKED',
    );
  }

  const body = (await parseJsonBody<AddItemBody>(request)) ?? {};
  const existingFv: Record<string, string> = {
    ...((order.field_values as Record<string, string> | null) ?? {}),
  };

  // Ensure we always attach to the bundle primary order
  if (existingFv._bundle_role === 'child') {
    return errorResponse('กรุณาเพิ่มชิ้นงานจากออเดอร์หลัก', 400, 'MUST_ADD_ON_PRIMARY');
  }

  const existingChildren = parseBundleChildren(existingFv);
  const currentTotal = existingChildren.length > 0 ? existingChildren.length + 1 : 1;
  if (currentTotal >= MAX_BUNDLE_ITEMS) {
    return errorResponse(`เพิ่มได้สูงสุด ${MAX_BUNDLE_ITEMS} ชิ้นต่อ 1 ออเดอร์`, 400, 'MAX_ITEMS_REACHED');
  }

  const targetProductId = body.productId?.trim() || order.product_id;

  const [productRes, fieldsRes] = await Promise.all([
    supabase
      .from('products')
      .select('id, slug, name, layout_type, layout_config, variants')
      .eq('id', targetProductId)
      .maybeSingle(),
    supabase
      .from('product_fields')
      .select('field_key, default_value')
      .eq('product_id', targetProductId),
  ]);

  if (productRes.error || !productRes.data) {
    return errorResponse('ไม่พบข้อมูลสินค้าที่ต้องการเพิ่ม', 404, 'PRODUCT_NOT_FOUND');
  }

  const prod = productRes.data;
  const defaultVariant: Record<string, string> = {};
  for (const v of (prod.variants ?? []) as ProductVariantDef[]) {
    if (v.default) defaultVariant[v.key] = v.default;
    else if (v.options && v.options.length > 0) defaultVariant[v.key] = v.options[0].value;
  }

  const defaultFieldValues: Record<string, string> = {};
  for (const f of fieldsRes.data ?? []) {
    if (f.default_value) defaultFieldValues[f.field_key] = f.default_value;
  }

  const nextIndex = currentTotal + 1;
  const newTotal = nextIndex;
  let suffix = nextIndex;
  let childCode = `${order.order_code}-${suffix}`;
  while (existingChildren.includes(childCode)) {
    suffix += 1;
    childCode = `${order.order_code}-${suffix}`;
  }

  const childFv: Record<string, string> = {
    ...defaultFieldValues,
    _bundle_id: order.order_code,
    _bundle_role: 'child',
    _bundle_index: String(nextIndex),
    _bundle_total: String(newTotal),
    _customer_added: '1',
  };
  if (body.itemLabel?.trim()) {
    childFv._bundle_label = body.itemLabel.trim();
  }
  if (existingFv.shipping_name) childFv.shipping_name = existingFv.shipping_name;
  if (existingFv.shipping_phone) childFv.shipping_phone = existingFv.shipping_phone;
  if (existingFv.shipping_address) childFv.shipping_address = existingFv.shipping_address;

  const childPayload = {
    order_code: childCode,
    access_token_hash: order.access_token_hash,
    upload_link_path: order.upload_link_path,
    channel: order.channel,
    external_ref: order.external_ref,
    customer_name: order.customer_name,
    product_id: prod.id,
    selected_variant: defaultVariant,
    field_values: childFv,
    customer_note: order.customer_note,
    status: effectiveStatus,
  };

  let ins = await supabase.from('orders').insert(childPayload).select('order_code').single();
  if (ins.error?.code === '23514' && effectiveStatus === PENDING_PAYMENT_STATUS) {
    ins = await supabase
      .from('orders')
      .insert({
        ...childPayload,
        status: 'PENDING_UPLOAD',
        field_values: { ...childFv, status_override: PENDING_PAYMENT_STATUS },
      })
      .select('order_code')
      .single();
  }

  if (ins.error || !ins.data) {
    return errorResponse('ไม่สามารถเพิ่มชิ้นงานใหม่ได้ กรุณาลองอีกครั้ง', 500, 'INSERT_FAILED');
  }

  const allChildren = [...existingChildren, childCode];
  const updatedPrimaryFv: Record<string, string> = {
    ...existingFv,
    _bundle_id: order.order_code,
    _bundle_role: 'primary',
    _bundle_index: '1',
    _bundle_total: String(newTotal),
    _bundle_children: JSON.stringify(allChildren),
  };

  // Also increment recorded order economics if present so admin stats stay accurate
  const layoutCfg = (prod.layout_config ?? {}) as { basePrice?: number };
  const addedPrice =
    typeof layoutCfg.basePrice === 'number' && Number.isFinite(layoutCfg.basePrice) && layoutCfg.basePrice >= 0
      ? Math.round(layoutCfg.basePrice)
      : null;
  if (addedPrice !== null && existingFv._econ_total) {
    const prevSub = parseInt(existingFv._econ_subtotal ?? '', 10) || 0;
    const prevShip = parseInt(existingFv._econ_shipping ?? '', 10) || 0;
    const prevDisc = parseInt(existingFv._econ_discount ?? '', 10) || 0;
    const prevCod = parseInt(existingFv._econ_cod ?? '', 10) || 0;
    const nextSub = prevSub + addedPrice;
    const nextTot = Math.max(0, nextSub + prevShip + prevCod - prevDisc);
    updatedPrimaryFv._econ_subtotal = String(nextSub);
    updatedPrimaryFv._econ_total = String(nextTot);
  }

  await supabase
    .from('orders')
    .update({
      field_values: updatedPrimaryFv,
      updated_at: new Date().toISOString(),
    })
    .eq('id', order.id);

  // Sync _bundle_total on previously existing children
  if (existingChildren.length > 0) {
    const { data: oldChildren } = await supabase
      .from('orders')
      .select('id, field_values')
      .in('order_code', existingChildren);
    await Promise.allSettled(
      (oldChildren ?? []).map((oc) =>
        supabase
          .from('orders')
          .update({
            field_values: {
              ...((oc.field_values as Record<string, string> | null) ?? {}),
              _bundle_total: String(newTotal),
            },
          })
          .eq('id', oc.id),
      ),
    );
  }

  return jsonResponse({
    addedOrderCode: childCode,
    bundleTotal: newTotal,
  });
};
