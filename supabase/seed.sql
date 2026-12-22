-- =====================================================================
-- YIMORY (yimory-uploader) - Seed Data (Phase 1 MVP)
-- รันหลังจากสร้างตารางจาก supabase/schema.sql แล้วเท่านั้น
-- Idempotent: รันซ้ำได้โดยไม่สร้างแถวซ้ำ (อัปเดตค่าตามข้อมูลล่าสุด)
-- =====================================================================

BEGIN;

DO $$
DECLARE
  v_frame_12m_id UUID;
  v_frame_pet_id UUID;
BEGIN
  -- -------------------------------------------------------------------
  -- 1) สินค้าหลัก: กรอบรูปเก็บความทรงจำ 12 เดือนแรก (frame-12m)
  -- -------------------------------------------------------------------
  INSERT INTO products (
    slug,
    name,
    is_active,
    layout_type,
    layout_config,
    variants
  )
  VALUES (
    'frame-12m',
    'กรอบรูปเก็บความทรงจำ 12 เดือนแรก',
    true,
    'grid_ring',
    '{
      "cols": 4,
      "rows": 4,
      "aspectRatio": "3/4",
      "exportOrder": "sort_order_asc",
      "centerHeaderField": "child_name",
      "centerHeaderDecorationField": "name_decoration",
      "centerFooterTitleField": "header_title",
      "centerFooterDateField": "milestone_date"
    }'::jsonb,
    '[
      {
        "key": "size",
        "label": "ขนาดกรอบ",
        "default": "A4",
        "options": [
          { "value": "A4", "label": "A4 (ตั้งโต๊ะ / แขวนผนัง)" },
          { "value": "8x10", "label": "8x10 นิ้ว" }
        ]
      },
      {
        "key": "frame_depth",
        "label": "ประเภทกรอบ",
        "default": "deep",
        "options": [
          { "value": "shallow", "label": "กรอบตื้น" },
          { "value": "deep", "label": "กรอบลึก" }
        ]
      },
      {
        "key": "frame_color",
        "label": "สีกรอบ",
        "default": "white",
        "options": [
          { "value": "white", "label": "ขาว" },
          { "value": "natural_wood", "label": "ไม้ธรรมชาติ" }
        ]
      }
    ]'::jsonb
  )
  ON CONFLICT (slug) DO UPDATE SET
    name          = EXCLUDED.name,
    is_active     = EXCLUDED.is_active,
    layout_type   = EXCLUDED.layout_type,
    layout_config = EXCLUDED.layout_config,
    variants      = EXCLUDED.variants
  RETURNING id INTO v_frame_12m_id;

  -- ผัง 13 ช่องของ frame-12m (CSS Grid 4x4 เรียงตามเข็มนาฬิกา)
  INSERT INTO product_slots (
    product_id,
    slot_key,
    label_display,
    slot_type,
    sort_order,
    grid_area,
    guide_text,
    is_required
  )
  VALUES
    (v_frame_12m_id, 'newborn',     'Newborn',          'portrait',  0,  '{"rowStart":1,"rowEnd":2,"colStart":1,"colEnd":2}'::jsonb, 'หน้าตรงหรือครึ่งตัวชัดเจน แสงไม่ย้อน', true),
    (v_frame_12m_id, 'month_01',    '1 month',          'portrait',  1,  '{"rowStart":1,"rowEnd":2,"colStart":2,"colEnd":3}'::jsonb, 'หน้าตรงหรือครึ่งตัวชัดเจน แสงไม่ย้อน', true),
    (v_frame_12m_id, 'month_02',    '2 months',         'portrait',  2,  '{"rowStart":1,"rowEnd":2,"colStart":3,"colEnd":4}'::jsonb, 'หน้าตรงหรือครึ่งตัวชัดเจน แสงไม่ย้อน', true),
    (v_frame_12m_id, 'month_03',    '3 months',         'portrait',  3,  '{"rowStart":1,"rowEnd":2,"colStart":4,"colEnd":5}'::jsonb, 'หน้าตรงหรือครึ่งตัวชัดเจน แสงไม่ย้อน', true),
    (v_frame_12m_id, 'month_04',    '4 months',         'portrait',  4,  '{"rowStart":2,"rowEnd":3,"colStart":4,"colEnd":5}'::jsonb, 'หน้าตรงหรือครึ่งตัวชัดเจน แสงไม่ย้อน', true),
    (v_frame_12m_id, 'month_05',    '5 months',         'portrait',  5,  '{"rowStart":3,"rowEnd":4,"colStart":4,"colEnd":5}'::jsonb, 'หน้าตรงหรือครึ่งตัวชัดเจน แสงไม่ย้อน', true),
    (v_frame_12m_id, 'month_06',    '6 months',         'portrait',  6,  '{"rowStart":4,"rowEnd":5,"colStart":4,"colEnd":5}'::jsonb, 'หน้าตรงหรือครึ่งตัวชัดเจน แสงไม่ย้อน', true),
    (v_frame_12m_id, 'month_07',    '7 months',         'portrait',  7,  '{"rowStart":4,"rowEnd":5,"colStart":3,"colEnd":4}'::jsonb, 'หน้าตรงหรือครึ่งตัวชัดเจน แสงไม่ย้อน', true),
    (v_frame_12m_id, 'month_08',    '8 months',         'portrait',  8,  '{"rowStart":4,"rowEnd":5,"colStart":2,"colEnd":3}'::jsonb, 'หน้าตรงหรือครึ่งตัวชัดเจน แสงไม่ย้อน', true),
    (v_frame_12m_id, 'month_09',    '9 months',         'portrait',  9,  '{"rowStart":4,"rowEnd":5,"colStart":1,"colEnd":2}'::jsonb, 'หน้าตรงหรือครึ่งตัวชัดเจน แสงไม่ย้อน', true),
    (v_frame_12m_id, 'month_10',    '10 months',        'portrait',  10, '{"rowStart":3,"rowEnd":4,"colStart":1,"colEnd":2}'::jsonb, 'หน้าตรงหรือครึ่งตัวชัดเจน แสงไม่ย้อน', true),
    (v_frame_12m_id, 'month_11',    '11 months',        'portrait',  11, '{"rowStart":2,"rowEnd":3,"colStart":1,"colEnd":2}'::jsonb, 'หน้าตรงหรือครึ่งตัวชัดเจน แสงไม่ย้อน', true),
    (v_frame_12m_id, 'center_hero', 'Center (1 ขวบ)',   'full_body', 12, '{"rowStart":2,"rowEnd":4,"colStart":2,"colEnd":4}'::jsonb, 'รูปเต็มตัว ยืนหรือนั่ง ไม่โดนตัดศีรษะหรือเท้า', true)
  ON CONFLICT (product_id, slot_key) DO UPDATE SET
    label_display = EXCLUDED.label_display,
    slot_type     = EXCLUDED.slot_type,
    sort_order    = EXCLUDED.sort_order,
    grid_area     = EXCLUDED.grid_area,
    guide_text    = EXCLUDED.guide_text,
    is_required   = EXCLUDED.is_required;

  -- ช่องข้อความบนกรอบ 5 ฟิลด์ของ frame-12m
  INSERT INTO product_fields (
    product_id,
    field_key,
    label_th,
    input_type,
    options,
    default_value,
    max_length,
    is_required,
    sort_order
  )
  VALUES
    (v_frame_12m_id, 'child_name',      'ชื่อน้อง (แสดงด้านบนรูปตรงกลาง)', 'text',     NULL, NULL,         25,  true,  1),
    (v_frame_12m_id, 'name_decoration', 'สัญลักษณ์ตกแต่งข้างชื่อ',          'select',   '[{"value":"heart","label":"หัวใจ (♡ ชื่อ ♡)"},{"value":"none","label":"ไม่ใส่สัญลักษณ์"}]'::jsonb, 'heart', 20, false, 2),
    (v_frame_12m_id, 'header_title',    'ข้อความหัวเรื่องใต้รูปกลาง',        'text',     NULL, 'FIRST YEAR', 40,  true,  3),
    (v_frame_12m_id, 'milestone_date',  'วันที่ / วันเกิด (รูปแบบแนะนำ DD MMM, YY)', 'text', NULL, NULL, 30, false, 4),
    (v_frame_12m_id, 'customer_note',   'หมายเหตุเพิ่มเติมถึงทีมออกแบบ',     'textarea', NULL, NULL,         500, false, 5)
  ON CONFLICT (product_id, field_key) DO UPDATE SET
    label_th      = EXCLUDED.label_th,
    input_type    = EXCLUDED.input_type,
    options       = EXCLUDED.options,
    default_value = EXCLUDED.default_value,
    max_length    = EXCLUDED.max_length,
    is_required   = EXCLUDED.is_required,
    sort_order    = EXCLUDED.sort_order;

  -- -------------------------------------------------------------------
  -- 2) สินค้าตัวอย่างที่ 2: กรอบรูปสัตว์เลี้ยง 1 ช่อง (frame-pet-1slot)
  --    ใช้ทดสอบว่า UI รองรับหลายสินค้าได้จริงแบบ Template-Driven
  -- -------------------------------------------------------------------
  INSERT INTO products (
    slug,
    name,
    is_active,
    layout_type,
    layout_config,
    variants
  )
  VALUES (
    'frame-pet-1slot',
    'กรอบรูปภาพวาดสัตว์เลี้ยง (1 ช่อง)',
    true,
    'single_canvas',
    '{
      "cols": 1,
      "rows": 1,
      "aspectRatio": "3/4",
      "exportOrder": "sort_order_asc"
    }'::jsonb,
    '[
      {
        "key": "size",
        "label": "ขนาดกรอบ",
        "default": "A4",
        "options": [
          { "value": "A4", "label": "A4 (ตั้งโต๊ะ / แขวนผนัง)" },
          { "value": "8x10", "label": "8x10 นิ้ว" }
        ]
      },
      {
        "key": "frame_depth",
        "label": "ประเภทกรอบ",
        "default": "deep",
        "options": [
          { "value": "shallow", "label": "กรอบตื้น" },
          { "value": "deep", "label": "กรอบลึก" }
        ]
      },
      {
        "key": "frame_color",
        "label": "สีกรอบ",
        "default": "white",
        "options": [
          { "value": "white", "label": "ขาว" },
          { "value": "natural_wood", "label": "ไม้ธรรมชาติ" }
        ]
      }
    ]'::jsonb
  )
  ON CONFLICT (slug) DO UPDATE SET
    name          = EXCLUDED.name,
    is_active     = EXCLUDED.is_active,
    layout_type   = EXCLUDED.layout_type,
    layout_config = EXCLUDED.layout_config,
    variants      = EXCLUDED.variants
  RETURNING id INTO v_frame_pet_id;

  -- ผัง 1 ช่องของ frame-pet-1slot
  INSERT INTO product_slots (
    product_id,
    slot_key,
    label_display,
    slot_type,
    sort_order,
    grid_area,
    guide_text,
    is_required
  )
  VALUES
    (v_frame_pet_id, 'main_photo', 'รูปสัตว์เลี้ยงหลัก', 'portrait', 0, '{"rowStart":1,"rowEnd":2,"colStart":1,"colEnd":2}'::jsonb, 'เห็นใบหน้าและช่วงตัวชัดเจน ไม่เบลอและไม่ย้อนแสง', true)
  ON CONFLICT (product_id, slot_key) DO UPDATE SET
    label_display = EXCLUDED.label_display,
    slot_type     = EXCLUDED.slot_type,
    sort_order    = EXCLUDED.sort_order,
    grid_area     = EXCLUDED.grid_area,
    guide_text    = EXCLUDED.guide_text,
    is_required   = EXCLUDED.is_required;

  -- ช่องข้อความ 4 ฟิลด์ของ frame-pet-1slot
  INSERT INTO product_fields (
    product_id,
    field_key,
    label_th,
    input_type,
    options,
    default_value,
    max_length,
    is_required,
    sort_order
  )
  VALUES
    (v_frame_pet_id, 'pet_name',      'ชื่อน้องสัตว์เลี้ยง (ไม่บังคับ)',       'text',     NULL, NULL,         30,  false, 1),
    (v_frame_pet_id, 'subtitle_text', 'ข้อความใต้ชื่อ / วันที่พิเศษ (ไม่บังคับ)', 'text',     NULL, NULL,         40,  false, 2),
    (v_frame_pet_id, 'bg_tone',       'โทนสีพื้นหลังที่ต้องการ',                'select',   '[{"value":"warm_white","label":"ขาวอุ่น (Warm White)"},{"value":"soft_beige","label":"เบจอ่อน (Soft Beige)"},{"value":"custom","label":"ระบุเพิ่มเติมในหมายเหตุ"}]'::jsonb, 'warm_white', 20, false, 3),
    (v_frame_pet_id, 'customer_note', 'หมายเหตุเพิ่มเติมถึงทีมออกแบบ',          'textarea', NULL, NULL,         500, false, 4)
  ON CONFLICT (product_id, field_key) DO UPDATE SET
    label_th      = EXCLUDED.label_th,
    input_type    = EXCLUDED.input_type,
    options       = EXCLUDED.options,
    default_value = EXCLUDED.default_value,
    max_length    = EXCLUDED.max_length,
    is_required   = EXCLUDED.is_required,
    sort_order    = EXCLUDED.sort_order;
END $$;

COMMIT;

-- ---------------------------------------------------------------------
-- เพิ่มอีเมล Admin (ให้เอาเครื่องหมาย -- ออก แล้วแก้เป็นอีเมลบัญชีร้าน YIMORY
-- ที่สร้างไว้ใน Supabase Auth ก่อนรัน)
-- ---------------------------------------------------------------------
-- INSERT INTO admin_users (email, display_name)
-- VALUES ('replace-with-yimory-admin@example.com', 'YIMORY Admin')
-- ON CONFLICT (email) DO NOTHING;

-- ---------------------------------------------------------------------
-- คำสั่งตรวจผลลัพธ์หลังรัน (ควรได้ frame-12m: 13 slots, 5 fields |
-- frame-pet-1slot: 1 slot, 4 fields)
-- ---------------------------------------------------------------------
SELECT
  p.slug,
  p.layout_type,
  (SELECT count(*) FROM product_slots  s WHERE s.product_id = p.id) AS slot_count,
  (SELECT count(*) FROM product_fields f WHERE f.product_id = p.id) AS field_count
FROM products p
ORDER BY p.slug;
