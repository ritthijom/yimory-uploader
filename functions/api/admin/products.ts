import { authenticateAdminRequest } from '../../_lib/auth';
import {
  ensureDynamicSlotsUpTo,
  ensureFrame4x6Product,
  FRAME_4X6_SLUG,
} from '../../_lib/ensureFrame4x6';
import type { Env } from '../../_lib/env';
import { errorResponse, jsonResponse, parseJsonBody } from '../../_lib/http';

interface VariantOptionInput {
  value?: string;
  label?: string;
  colorHex?: string;
  priceDelta?: number;
}

interface VariantGroupInput {
  key?: string;
  label?: string;
  default?: string;
  options?: VariantOptionInput[];
}

interface PairPricingInput {
  firstPairPrice?: number;
  secondPairPrice?: number;
  extraPairStep?: number;
}

interface ProductFeaturesInput {
  allowText?: boolean;
  allowBackgroundColor?: boolean;
  allowDecoration?: boolean;
  allowDateField?: boolean;
  allowEditSlotLabels?: boolean;
  allowCustomerNote?: boolean;
}

interface CreateProductBody {
  name?: string;
  slug?: string;
  skuCode?: string;
  basePrice?: number;
  layoutType?: 'single_canvas' | 'grid' | 'unlimited_pairs' | 'grid_ring' | 'clock_ring';
  slotCount?: number;
  pairPricing?: PairPricingInput;
  features?: ProductFeaturesInput;
  variants?: VariantGroupInput[];
}

interface PatchProductBody {
  productId?: string;
  name?: string;
  basePrice?: number;
  skuCode?: string;
  isActive?: boolean;
  pairPricing?: PairPricingInput;
  features?: ProductFeaturesInput;
  variants?: VariantGroupInput[];
}

function sanitizeVariants(rawVariants: VariantGroupInput[]): {
  ok: true;
  variants: Array<{
    key: string;
    label: string;
    default: string;
    options: Array<{ value: string; label: string; colorHex?: string; priceDelta?: number }>;
  }>;
} | { ok: false; message: string; code: string } {
  const sanitized = [];
  for (const group of rawVariants) {
    const key = String(group.key ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_');
    const label = String(group.label ?? '').trim();
    if (!key || !label) {
      return { ok: false, message: 'ชื่อหัวข้อตัวเลือกไม่ถูกต้อง', code: 'INVALID_VARIANT_GROUP' };
    }

    const rawOptions = Array.isArray(group.options) ? group.options : [];
    const seenValues = new Set<string>();
    const options = [];

    for (const opt of rawOptions) {
      const optValue = String(opt.value ?? '')
        .trim()
        .replace(/[^a-zA-Z0-9_-]/g, '_');
      const optLabel = String(opt.label ?? '').trim();
      if (!optValue || !optLabel || seenValues.has(optValue)) continue;
      seenValues.add(optValue);

      const colorHex =
        typeof opt.colorHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(opt.colorHex.trim())
          ? opt.colorHex.trim()
          : undefined;

      const rawDelta = Number(opt.priceDelta);
      const priceDelta =
        opt.priceDelta !== undefined &&
        opt.priceDelta !== null &&
        Number.isFinite(rawDelta) &&
        rawDelta !== 0
          ? Math.round(rawDelta)
          : undefined;

      options.push({
        value: optValue,
        label: optLabel,
        ...(colorHex ? { colorHex } : {}),
        ...(priceDelta !== undefined ? { priceDelta } : {}),
      });
    }

    if (options.length === 0) {
      return {
        ok: false,
        message: `หัวข้อ "${label}" ต้องมีตัวเลือกอย่างน้อย 1 รายการ`,
        code: 'EMPTY_OPTIONS',
      };
    }

    const defaultVal =
      group.default && seenValues.has(group.default) ? group.default : options[0].value;

    sanitized.push({
      key,
      label,
      default: defaultVal,
      options,
    });
  }

  return { ok: true, variants: sanitized };
}

function sanitizePairPricing(input?: PairPricingInput | null) {
  if (!input || typeof input !== 'object') return undefined;
  const first = Number(input.firstPairPrice);
  const second = Number(input.secondPairPrice);
  const step = Number(input.extraPairStep);
  if (!Number.isFinite(first) || first < 0) return undefined;
  if (!Number.isFinite(second) || second < 0) return undefined;
  if (!Number.isFinite(step) || step < 0) return undefined;
  return {
    firstPairPrice: Math.round(first),
    secondPairPrice: Math.round(second),
    extraPairStep: Math.round(step),
  };
}

function sanitizeFeatures(input?: ProductFeaturesInput | null): ProductFeaturesInput | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const out: ProductFeaturesInput = {};
  if (typeof input.allowText === 'boolean') out.allowText = input.allowText;
  if (typeof input.allowBackgroundColor === 'boolean')
    out.allowBackgroundColor = input.allowBackgroundColor;
  if (typeof input.allowDecoration === 'boolean') out.allowDecoration = input.allowDecoration;
  if (typeof input.allowDateField === 'boolean') out.allowDateField = input.allowDateField;
  if (typeof input.allowEditSlotLabels === 'boolean')
    out.allowEditSlotLabels = input.allowEditSlotLabels;
  if (typeof input.allowCustomerNote === 'boolean') out.allowCustomerNote = input.allowCustomerNote;
  return Object.keys(out).length > 0 ? out : undefined;
}

function slugifyProductName(name: string): string {
  const ascii = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const suffix = Date.now().toString(36).slice(-5);
  return ascii.length >= 3 ? `${ascii}-${suffix}` : `product-${suffix}`;
}

function buildInitialSlots(
  productId: string,
  layoutType: string,
  requestedSlotCount: number,
) {
  if (layoutType === 'single_canvas') {
    return [
      {
        product_id: productId,
        slot_key: 'photo_01',
        label_display: 'รูปภาพหลัก',
        slot_type: 'portrait',
        sort_order: 0,
        grid_area: { rowStart: 1, rowEnd: 2, colStart: 1, colEnd: 2 },
        guide_text: 'แนะนำรูปภาพคมชัด ไม่ย้อนแสง เพื่อให้พิมพ์ออกมาสวยที่สุด',
        is_required: true,
      },
    ];
  }

  if (layoutType === 'clock_ring') {
    const slots = [];
    for (let i = 1; i <= 12; i++) {
      const padded = String(i).padStart(2, '0');
      slots.push({
        product_id: productId,
        slot_key: `clock_${padded}`,
        label_display: `${i} เดือน`,
        slot_type: 'portrait',
        sort_order: i - 1,
        grid_area: { rowStart: 1, rowEnd: 2, colStart: 1, colEnd: 2, clockPosition: i },
        guide_text: 'แนะนำรูปหน้าชัดให้อยู่กลางภาพ',
        is_required: true,
      });
    }
    return slots;
  }

  if (layoutType === 'grid_ring') {
    const ringCoords: Array<{ key: string; label: string; r: number; c: number; rEnd?: number; cEnd?: number; type?: string }> = [
      { key: 'slot_01', label: 'Newborn', r: 1, c: 1 },
      { key: 'slot_02', label: '1 Month', r: 1, c: 2 },
      { key: 'slot_03', label: '2 Months', r: 1, c: 3 },
      { key: 'slot_04', label: '3 Months', r: 1, c: 4 },
      { key: 'slot_05', label: '4 Months', r: 2, c: 4 },
      { key: 'slot_06', label: '5 Months', r: 3, c: 4 },
      { key: 'slot_07', label: '6 Months', r: 4, c: 4 },
      { key: 'slot_08', label: '7 Months', r: 4, c: 3 },
      { key: 'slot_09', label: '8 Months', r: 4, c: 2 },
      { key: 'slot_10', label: '9 Months', r: 4, c: 1 },
      { key: 'slot_11', label: '10 Months', r: 3, c: 1 },
      { key: 'slot_12', label: '11 Months', r: 2, c: 1 },
      { key: 'center_hero', label: 'รูปกลาง (12 Months)', r: 2, c: 2, rEnd: 4, cEnd: 4, type: 'full_body' },
    ];
    return ringCoords.map((item, idx) => ({
      product_id: productId,
      slot_key: item.key,
      label_display: item.label,
      slot_type: item.type ?? 'portrait',
      sort_order: idx,
      grid_area: {
        rowStart: item.r,
        rowEnd: item.rEnd ?? item.r + 1,
        colStart: item.c,
        colEnd: item.cEnd ?? item.c + 1,
      },
      guide_text: 'แนะนำรูปคมชัด แสงสว่างชัดเจน',
      is_required: true,
    }));
  }

  // Generic grid (2..24 slots)
  const count = Math.min(24, Math.max(2, Math.round(requestedSlotCount || 4)));
  const cols = count <= 2 ? 2 : count <= 4 ? 2 : count <= 9 ? 3 : 4;
  const slots = [];
  for (let i = 1; i <= count; i++) {
    const sortOrder = i - 1;
    const rowStart = Math.floor(sortOrder / cols) + 1;
    const colStart = (sortOrder % cols) + 1;
    slots.push({
      product_id: productId,
      slot_key: `photo_${String(i).padStart(2, '0')}`,
      label_display: `รูปที่ ${i}`,
      slot_type: 'portrait',
      sort_order: sortOrder,
      grid_area: {
        rowStart,
        rowEnd: rowStart + 1,
        colStart,
        colEnd: colStart + 1,
      },
      guide_text: 'แนะนำรูปภาพคมชัด ไม่ย้อนแสง',
      is_required: true,
    });
  }
  return slots;
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await authenticateAdminRequest(request, env);
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const includeInactive = url.searchParams.get('includeInactive') === '1';

  const fetchList = async () => {
    let query = auth.supabase
      .from('products')
      .select('id, slug, name, is_active, layout_type, layout_config, variants, created_at')
      .order('created_at', { ascending: true });
    if (!includeInactive) {
      query = query.eq('is_active', true);
    }
    return query;
  };

  let { data: products, error } = await fetchList();

  if (error) {
    return errorResponse('ไม่สามารถโหลดรายการสินค้าได้', 500, 'DB_ERROR');
  }

  // Auto-seed unlimited 4x6 white frame product if not yet in Supabase
  if (!(products ?? []).some((p) => p.slug === FRAME_4X6_SLUG)) {
    try {
      await ensureFrame4x6Product(auth.supabase);
      const refreshed = await fetchList();
      if (!refreshed.error && refreshed.data) {
        products = refreshed.data;
      }
    } catch {
      // non-fatal
    }
  }

  return jsonResponse({ products: products ?? [] });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await authenticateAdminRequest(request, env);
  if (!auth.ok) return auth.response;

  const body = await parseJsonBody<CreateProductBody>(request);
  if (!body) {
    return errorResponse('ข้อมูลสินค้าไม่ครบถ้วน', 400, 'INVALID_PAYLOAD');
  }

  const name = String(body.name ?? '').trim();
  if (!name || name.length > 120) {
    return errorResponse('กรุณากรอกชื่อสินค้า (1–120 ตัวอักษร)', 400, 'INVALID_NAME');
  }

  const rawPrice = Number(body.basePrice);
  if (!Number.isFinite(rawPrice) || rawPrice < 0) {
    return errorResponse('กรุณาระบุราคาขายเริ่มต้นที่ถูกต้อง (0 บาทขึ้นไป)', 400, 'INVALID_PRICE');
  }
  const basePrice = Math.round(rawPrice);

  const allowedLayouts = new Set([
    'single_canvas',
    'grid',
    'unlimited_pairs',
    'grid_ring',
    'clock_ring',
  ]);
  const layoutType = allowedLayouts.has(body.layoutType ?? '')
    ? (body.layoutType as NonNullable<CreateProductBody['layoutType']>)
    : 'single_canvas';

  const cleanSku = String(body.skuCode ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);

  const slug =
    typeof body.slug === 'string' && /^[a-z0-9-]{3,48}$/.test(body.slug.trim())
      ? body.slug.trim()
      : slugifyProductName(cleanSku || name);

  const rawVariants = Array.isArray(body.variants) ? body.variants : [];
  const variantCheck = sanitizeVariants(rawVariants);
  if (!variantCheck.ok) {
    return errorResponse(variantCheck.message, 400, variantCheck.code);
  }

  const slotCount =
    layoutType === 'single_canvas'
      ? 1
      : layoutType === 'grid_ring'
        ? 13
        : layoutType === 'clock_ring'
          ? 12
          : layoutType === 'unlimited_pairs'
            ? 20
            : Math.min(24, Math.max(2, Math.round(Number(body.slotCount) || 4)));

  const cols =
    layoutType === 'single_canvas'
      ? 1
      : layoutType === 'grid_ring'
        ? 4
        : layoutType === 'unlimited_pairs'
          ? 2
          : slotCount <= 4
            ? 2
            : slotCount <= 9
              ? 3
              : 4;
  const rows =
    layoutType === 'single_canvas'
      ? 1
      : layoutType === 'grid_ring'
        ? 4
        : layoutType === 'unlimited_pairs'
          ? 1
          : Math.ceil(slotCount / cols);

  const pairPricing =
    layoutType === 'unlimited_pairs'
      ? sanitizePairPricing(body.pairPricing) ?? {
          firstPairPrice: basePrice || 99,
          secondPairPrice: Math.max(0, (basePrice || 99) * 2 - 9),
          extraPairStep: Math.max(0, (basePrice || 99) - 19),
        }
      : undefined;

  const cleanFeatures = sanitizeFeatures(body.features);

  const layoutConfig: Record<string, unknown> = {
    cols,
    rows,
    aspectRatio: layoutType === 'unlimited_pairs' ? '2/3' : '3/4',
    exportOrder: 'sort_order_asc',
    brandCaption: 'Y I M O R Y',
    basePrice: pairPricing ? pairPricing.firstPairPrice : basePrice,
    slotCount,
    ...(cleanSku ? { skuCode: cleanSku } : {}),
    ...(pairPricing ? { pairPricing } : {}),
    ...(cleanFeatures ? { features: cleanFeatures } : {}),
    ...(layoutType === 'grid_ring' || layoutType === 'clock_ring'
      ? {
          centerHeaderField: 'child_name',
          centerFooterTitleField: 'header_title',
        }
      : {}),
  };

  const { data: created, error: createErr } = await auth.supabase
    .from('products')
    .insert({
      slug,
      name,
      is_active: true,
      layout_type: layoutType,
      layout_config: layoutConfig,
      variants: variantCheck.variants,
    })
    .select('id, slug, name, is_active, layout_type, layout_config, variants, created_at')
    .single();

  if (createErr || !created) {
    return errorResponse(
      createErr?.code === '23505'
        ? 'รหัสสินค้านี้ซ้ำในระบบ กรุณาลองอีกครั้ง'
        : 'ไม่สามารถสร้างสินค้าใหม่ได้',
      createErr?.code === '23505' ? 409 : 500,
      'DB_ERROR',
    );
  }

  // Seed product_slots
  try {
    if (layoutType === 'unlimited_pairs') {
      await ensureDynamicSlotsUpTo(auth.supabase, created.id, 20);
    } else {
      const slotRows = buildInitialSlots(created.id, layoutType, slotCount);
      if (slotRows.length > 0) {
        await auth.supabase.from('product_slots').insert(slotRows);
      }
    }

    // Seed standard product_fields so customers can leave notes (and custom title for ring/clock)
    const fields = [];
    if (layoutType === 'grid_ring' || layoutType === 'clock_ring') {
      fields.push(
        {
          product_id: created.id,
          field_key: 'child_name',
          label_th: 'ชื่อบนกรอบ (เช่น น้องมะลิ / ชื่อคนสำคัญ)',
          input_type: 'text',
          options: null,
          default_value: null,
          max_length: 60,
          is_required: false,
          sort_order: 1,
        },
        {
          product_id: created.id,
          field_key: 'header_title',
          label_th: 'ข้อความรอง (เช่น MY FIRST YEAR)',
          input_type: 'text',
          options: null,
          default_value: 'MY FIRST YEAR',
          max_length: 60,
          is_required: false,
          sort_order: 2,
        },
      );
    }
    fields.push({
      product_id: created.id,
      field_key: 'customer_note',
      label_th: 'หมายเหตุเพิ่มเติมถึงทางร้าน (ไม่บังคับ)',
      input_type: 'textarea',
      options: null,
      default_value: null,
      max_length: 500,
      is_required: false,
      sort_order: 10,
    });

    await auth.supabase.from('product_fields').insert(fields);
  } catch {
    // non-fatal; product row already exists
  }

  return jsonResponse({ product: created }, 201);
};

export const onRequestPatch: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await authenticateAdminRequest(request, env);
  if (!auth.ok) return auth.response;

  const body = await parseJsonBody<PatchProductBody>(request);
  if (!body || !body.productId) {
    return errorResponse('ข้อมูลสินค้าไม่ครบถ้วน', 400, 'INVALID_PAYLOAD');
  }

  const { data: currentProd, error: fetchErr } = await auth.supabase
    .from('products')
    .select('id, slug, name, is_active, layout_type, layout_config, variants')
    .eq('id', body.productId)
    .maybeSingle();

  if (fetchErr || !currentProd) {
    return errorResponse('ไม่พบสินค้าที่ต้องการแก้ไข', 404, 'NOT_FOUND');
  }

  const updatePayload: Record<string, unknown> = {};

  if (typeof body.name === 'string') {
    const trimmedName = body.name.trim();
    if (!trimmedName || trimmedName.length > 120) {
      return errorResponse('กรุณากรอกชื่อสินค้าให้ถูกต้อง (1–120 ตัวอักษร)', 400, 'INVALID_NAME');
    }
    updatePayload.name = trimmedName;
  }

  if (typeof body.isActive === 'boolean') {
    updatePayload.is_active = body.isActive;
  }

  if (Array.isArray(body.variants)) {
    const check = sanitizeVariants(body.variants);
    if (!check.ok) {
      return errorResponse(check.message, 400, check.code);
    }
    updatePayload.variants = check.variants;
  }

  const currentConfig =
    (currentProd.layout_config as Record<string, unknown> | null) ?? {};
  const nextConfig: Record<string, unknown> = { ...currentConfig };
  let configChanged = false;

  if (typeof body.skuCode === 'string') {
    const cleanSku = body.skuCode
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 12);
    if (cleanSku) {
      nextConfig.skuCode = cleanSku;
    } else {
      delete nextConfig.skuCode;
    }
    configChanged = true;
  }

  if (body.basePrice !== undefined) {
    const rawPrice = Number(body.basePrice);
    if (!Number.isFinite(rawPrice) || rawPrice < 0) {
      return errorResponse('กรุณาระบุราคาขายที่ถูกต้อง (0 บาทขึ้นไป)', 400, 'INVALID_PRICE');
    }
    nextConfig.basePrice = Math.round(rawPrice);
    configChanged = true;
  }

  if (body.pairPricing !== undefined) {
    const cleanPair = sanitizePairPricing(body.pairPricing);
    if (!cleanPair) {
      return errorResponse('กรุณาระบุราคาขั้นบันไดต่อคู่ให้ถูกต้อง', 400, 'INVALID_PAIR_PRICING');
    }
    nextConfig.pairPricing = cleanPair;
    nextConfig.basePrice = cleanPair.firstPairPrice;
    configChanged = true;
  }

  if (body.features !== undefined) {
    const cleanFeatures = sanitizeFeatures(body.features);
    if (cleanFeatures) {
      nextConfig.features = {
        ...((currentConfig.features as Record<string, unknown> | undefined) ?? {}),
        ...cleanFeatures,
      };
      configChanged = true;
    }
  }

  if (configChanged) {
    updatePayload.layout_config = nextConfig;
  }

  if (Object.keys(updatePayload).length === 0) {
    return jsonResponse({ product: currentProd });
  }

  const { data: updated, error } = await auth.supabase
    .from('products')
    .update(updatePayload)
    .eq('id', body.productId)
    .select('id, slug, name, is_active, layout_type, layout_config, variants, created_at')
    .single();

  if (error || !updated) {
    return errorResponse('ไม่สามารถบันทึกข้อมูลสินค้าได้', 500, 'DB_ERROR');
  }

  return jsonResponse({ product: updated });
};
