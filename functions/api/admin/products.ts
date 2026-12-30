import { authenticateAdminRequest } from '../../_lib/auth';
import { ensureFrame4x6Product, FRAME_4X6_SLUG } from '../../_lib/ensureFrame4x6';
import type { Env } from '../../_lib/env';
import { errorResponse, jsonResponse, parseJsonBody } from '../../_lib/http';

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await authenticateAdminRequest(request, env);
  if (!auth.ok) return auth.response;

  let { data: products, error } = await auth.supabase
    .from('products')
    .select('id, slug, name, is_active, layout_type, layout_config, variants')
    .eq('is_active', true)
    .order('created_at', { ascending: true });

  if (error) {
    return errorResponse('ไม่สามารถโหลดรายการสินค้าได้', 500, 'DB_ERROR');
  }

  // Auto-seed new unlimited 4x6 white frame product if not yet in Supabase
  if (!(products ?? []).some((p) => p.slug === FRAME_4X6_SLUG)) {
    try {
      await ensureFrame4x6Product(auth.supabase);
      const refreshed = await auth.supabase
        .from('products')
        .select('id, slug, name, is_active, layout_type, layout_config, variants')
        .eq('is_active', true)
        .order('created_at', { ascending: true });
      if (!refreshed.error && refreshed.data) {
        products = refreshed.data;
      }
    } catch {
      // non-fatal: still return existing products
    }
  }

  return jsonResponse({ products: products ?? [] });
};

interface VariantOptionInput {
  value?: string;
  label?: string;
  colorHex?: string;
}

interface VariantGroupInput {
  key?: string;
  label?: string;
  default?: string;
  options?: VariantOptionInput[];
}

interface PatchProductVariantsBody {
  productId?: string;
  variants?: VariantGroupInput[];
  skuCode?: string;
}

export const onRequestPatch: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await authenticateAdminRequest(request, env);
  if (!auth.ok) return auth.response;

  const body = await parseJsonBody<PatchProductVariantsBody>(request);
  if (!body || !body.productId || !Array.isArray(body.variants)) {
    return errorResponse('ข้อมูลตัวเลือกสินค้าไม่ครบถ้วน', 400, 'INVALID_PAYLOAD');
  }

  // ตรวจสอบและทำความสะอาดโครงสร้าง variants ก่อนบันทึก
  const sanitizedVariants = [];
  for (const group of body.variants) {
    const key = String(group.key ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_');
    const label = String(group.label ?? '').trim();
    if (!key || !label) {
      return errorResponse('ชื่อหัวข้อตัวเลือกไม่ถูกต้อง', 400, 'INVALID_VARIANT_GROUP');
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

      options.push({
        value: optValue,
        label: optLabel,
        ...(colorHex ? { colorHex } : {}),
      });
    }

    if (options.length === 0) {
      return errorResponse(
        `หัวข้อ "${label}" ต้องมีตัวเลือกอย่างน้อย 1 รายการ`,
        400,
        'EMPTY_OPTIONS',
      );
    }

    const defaultVal =
      group.default && seenValues.has(group.default) ? group.default : options[0].value;

    sanitizedVariants.push({
      key,
      label,
      default: defaultVal,
      options,
    });
  }

  const updatePayload: Record<string, unknown> = {
    variants: sanitizedVariants,
  };

  if (typeof body.skuCode === 'string') {
    const cleanSku = body.skuCode
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 12);

    const { data: currentProd } = await auth.supabase
      .from('products')
      .select('layout_config')
      .eq('id', body.productId)
      .maybeSingle();

    const currentConfig =
      (currentProd?.layout_config as Record<string, unknown> | null) ?? {};

    updatePayload.layout_config = {
      ...currentConfig,
      ...(cleanSku ? { skuCode: cleanSku } : { skuCode: undefined }),
    };
  }

  const { data: updated, error } = await auth.supabase
    .from('products')
    .update(updatePayload)
    .eq('id', body.productId)
    .select('id, slug, name, is_active, layout_type, layout_config, variants')
    .single();

  if (error || !updated) {
    return errorResponse('ไม่สามารถบันทึกตัวเลือกสินค้าได้', 500, 'DB_ERROR');
  }

  return jsonResponse({ product: updated });
};
