import type { SupabaseClient } from '@supabase/supabase-js';

export const FRAME_4X6_SLUG = 'frame-4x6-pair';
export const FRAME_4X6_LAYOUT_TYPE = 'unlimited_pairs';
const INITIAL_SLOT_COUNT = 20;

function buildSlotRow(productId: string, index1Based: number) {
  const padded = String(index1Based).padStart(2, '0');
  const sortOrder = index1Based - 1;
  const rowStart = Math.floor(sortOrder / 2) + 1;
  const colStart = (sortOrder % 2) + 1;

  return {
    product_id: productId,
    slot_key: `photo_${padded}`,
    label_display: `กรอบที่ ${index1Based}`,
    slot_type: 'portrait',
    sort_order: sortOrder,
    grid_area: {
      rowStart,
      rowEnd: rowStart + 1,
      colStart,
      colEnd: colStart + 1,
    },
    guide_text: 'แนะนำรูปแนวตั้งหรือแนวนอนคมชัด สัดส่วน 4×6 นิ้ว (พิมพ์สีสวยคมชัดทุกกรอบ)',
    is_required: index1Based <= 2,
  };
}

/**
 * Ensures the `frame-4x6-pair` product exists in Supabase (idempotent).
 * Runs automatically when Admin loads products if not yet seeded.
 */
export async function ensureFrame4x6Product(supabase: SupabaseClient): Promise<void> {
  const { data: existing } = await supabase
    .from('products')
    .select('id')
    .eq('slug', FRAME_4X6_SLUG)
    .maybeSingle();

  let productId = existing?.id as string | undefined;

  if (!productId) {
    const { data: inserted, error: insertErr } = await supabase
      .from('products')
      .insert({
        slug: FRAME_4X6_SLUG,
        name: 'กรอบขาวพร้อมพิมพ์รูป 4×6 นิ้ว',
        is_active: true,
        layout_type: FRAME_4X6_LAYOUT_TYPE,
        layout_config: {
          cols: 2,
          aspectRatio: '2/3',
          exportOrder: 'sort_order_asc',
          skuCode: '46WF',
          brandCaption: 'Y I M O R Y',
        },
        variants: [
          {
            key: 'frame_color',
            label: 'สีกรอบ',
            default: 'white',
            options: [{ value: 'white', label: 'กรอบขาวมินิมอล (4×6 นิ้ว)', colorHex: '#FFFFFF' }],
          },
        ],
      })
      .select('id')
      .single();

    if (insertErr || !inserted?.id) {
      // Handle race condition if another request inserted simultaneously
      const { data: retry } = await supabase
        .from('products')
        .select('id')
        .eq('slug', FRAME_4X6_SLUG)
        .maybeSingle();
      productId = retry?.id as string | undefined;
    } else {
      productId = inserted.id as string;
    }
  }

  if (!productId) return;

  // Seed initial 20 slots (and can grow infinitely via ensureDynamicSlotsUpTo)
  await ensureDynamicSlotsUpTo(supabase, productId, INITIAL_SLOT_COUNT);

  // Seed optional customer_note field
  await supabase
    .from('product_fields')
    .upsert(
      [
        {
          product_id: productId,
          field_key: 'customer_note',
          label_th: 'หมายเหตุเพิ่มเติมถึงทางร้าน (ไม่บังคับ)',
          input_type: 'textarea',
          options: null,
          default_value: null,
          max_length: 500,
          is_required: false,
          sort_order: 1,
        },
      ],
      { onConflict: 'product_id,field_key', ignoreDuplicates: true },
    );
}

/**
 * Dynamically creates photo_XX slots up to `targetCount` so customers can upload
 * unlimited pairs of 4x6 photos while keeping full compatibility with order_uploads & Export ZIP.
 */
export async function ensureDynamicSlotsUpTo(
  supabase: SupabaseClient,
  productId: string,
  targetCount: number,
) {
  const safeTarget = Math.min(500, Math.max(2, Math.ceil(targetCount)));

  const { data: currentSlots, error: fetchErr } = await supabase
    .from('product_slots')
    .select('*')
    .eq('product_id', productId)
    .order('sort_order', { ascending: true });

  if (fetchErr) {
    throw new Error('ไม่สามารถโหลดช่องอัปโหลดรูปภาพได้');
  }

  const existingKeys = new Set((currentSlots ?? []).map((s) => String(s.slot_key)));
  const toInsert = [];

  for (let i = 1; i <= safeTarget; i++) {
    const key = `photo_${String(i).padStart(2, '0')}`;
    if (!existingKeys.has(key)) {
      toInsert.push(buildSlotRow(productId, i));
    }
  }

  if (toInsert.length > 0) {
    const { error: upsertErr } = await supabase
      .from('product_slots')
      .upsert(toInsert, { onConflict: 'product_id,slot_key', ignoreDuplicates: true });

    if (upsertErr) {
      throw new Error('ไม่สามารถเพิ่มช่องอัปโหลดรูปเพิ่มเติมได้');
    }

    const { data: refreshed, error: refreshErr } = await supabase
      .from('product_slots')
      .select('*')
      .eq('product_id', productId)
      .order('sort_order', { ascending: true });

    if (refreshErr) {
      throw new Error('ไม่สามารถโหลดรายการช่องอัปโหลดที่อัปเดตแล้วได้');
    }

    return refreshed ?? [];
  }

  return currentSlots ?? [];
}
