-- 1) ประเภทสินค้า (Multi-Product Ready)
CREATE TABLE products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,                  -- เช่น 'frame-12m', 'frame-pet-1slot'
  name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  layout_type TEXT NOT NULL DEFAULT 'grid',   -- 'grid_ring' | 'single_canvas' | 'calendar'
  layout_config JSONB NOT NULL DEFAULT '{}'::jsonb, -- เช่น {"cols": 4, "rows": 4}
  variants JSONB NOT NULL DEFAULT '[]'::jsonb,      -- ขนาด (A4/8x10), ประเภทกรอบ (ลึก/ตื้น), สี (ขาว/ไม้ธรรมชาติ)
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2) ผังช่องอัปโหลดของสินค้าแต่ละตัว
CREATE TABLE product_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  slot_key TEXT NOT NULL,                     -- เช่น 'newborn', 'month_01'..'month_11', 'center_hero'
  label_display TEXT NOT NULL,                -- ป้ายบนกรอบ เช่น 'Newborn', '11 months'
  slot_type TEXT NOT NULL DEFAULT 'portrait', -- 'portrait' | 'full_body'
  sort_order SMALLINT NOT NULL,               -- 0..12 สำหรับเรียงชื่อไฟล์ตอน Export ZIP
  grid_area JSONB NOT NULL,                   -- เช่น {"rowStart":1,"rowEnd":2,"colStart":1,"colEnd":2}
  guide_text TEXT,
  is_required BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (product_id, slot_key)
);

-- 3) ช่องข้อความปรับแต่งบนสินค้า
CREATE TABLE product_fields (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  field_key TEXT NOT NULL,                    -- เช่น 'child_name', 'header_title', 'milestone_date'
  label_th TEXT NOT NULL,
  input_type TEXT NOT NULL DEFAULT 'text',    -- 'text' | 'select' | 'textarea'
  options JSONB,                              -- กรณีเป็น select เช่น heart / none
  default_value TEXT,
  max_length INT,
  is_required BOOLEAN NOT NULL DEFAULT false,
  sort_order SMALLINT NOT NULL DEFAULT 0,
  UNIQUE (product_id, field_key)
);

-- 4) คำสั่งซื้อ (Orders)
CREATE TABLE orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_code TEXT UNIQUE NOT NULL,            -- เช่น 'YM2612-001'
  access_token_hash TEXT NOT NULL,            -- เก็บ SHA-256 hash ของ token (ไม่เก็บ plaintext)
  channel TEXT NOT NULL CHECK (channel IN ('FACEBOOK','SHOPEE','DIRECT')),
  external_ref TEXT,                          -- เลขออเดอร์ Shopee หรือชื่อแชท Facebook
  customer_name TEXT,
  product_id UUID NOT NULL REFERENCES products(id),
  selected_variant JSONB NOT NULL DEFAULT '{}'::jsonb,
  field_values JSONB NOT NULL DEFAULT '{}'::jsonb,
  customer_note TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING_UPLOAD' CHECK (
    status IN ('PENDING_PAYMENT','PENDING_UPLOAD','SUBMITTED','DRAFTING','WAITING_APPROVAL','APPROVED','PRINTING','SHIPPED','CANCELLED')
  ),
  submitted_at TIMESTAMPTZ,
  shipped_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5) ไฟล์รูปอัปโหลดผูกกับช่อง
CREATE TABLE order_uploads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  slot_id UUID NOT NULL REFERENCES product_slots(id),
  original_key TEXT NOT NULL,                 -- R2 object key: orders/{order_code}/orig/{uuid}.jpg
  thumb_key TEXT NOT NULL,                    -- R2 object key: orders/{order_code}/thumb/{uuid}.jpg
  original_filename TEXT,
  renamed_filename TEXT NOT NULL,             -- เช่น 'YM2612-001_00_newborn.jpg'
  file_hash TEXT NOT NULL,                    -- SHA-256 สำหรับเตือนรูปซ้ำ
  mime_type TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL,
  width INT,
  height INT,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_order_slot UNIQUE (order_id, slot_id) DEFERRABLE INITIALLY DEFERRED
);

-- 6) เตรียมรองรับ Phase 2: ส่งดราฟต์ติดลายน้ำ (PREVIEW ONLY) ให้ลูกค้ากด Approve
CREATE TABLE order_proofs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  version SMALLINT NOT NULL,
  proof_key TEXT NOT NULL,
  customer_feedback TEXT,
  status TEXT NOT NULL DEFAULT 'WAITING' CHECK (status IN ('WAITING','REVISION','APPROVED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (order_id, version)
);

-- 7) รายชื่ออีเมล Admin (Allowlist คู่กับ Supabase Auth)
CREATE TABLE admin_users (
  email TEXT PRIMARY KEY,
  display_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ฟังก์ชันสลับรูป 2 ช่องแบบ Atomic (ไม่ชน UNIQUE constraint)
CREATE OR REPLACE FUNCTION swap_order_slots(
  p_order_id UUID,
  p_slot_a UUID,
  p_slot_b UUID
) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_slot_a = p_slot_b THEN
    RETURN;
  END IF;
  SET CONSTRAINTS uq_order_slot DEFERRED;
  UPDATE order_uploads
  SET slot_id = CASE
    WHEN slot_id = p_slot_a THEN p_slot_b
    WHEN slot_id = p_slot_b THEN p_slot_a
  END
  WHERE order_id = p_order_id AND slot_id IN (p_slot_a, p_slot_b);
END;
$$;

-- เปิด RLS ทุกตาราง (Deny-all สำหรับ anon key โดยปริยาย)
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_fields ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_proofs ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_users ENABLE ROW LEVEL SECURITY;
