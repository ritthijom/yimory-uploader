# yimory-uploader (Phase 1 MVP)

เว็บแอปอัปโหลดรูปสั่งทำของแบรนด์ **YIMORY (Yimory Studio)** ออกแบบด้วยสถาปัตยกรรม **Template-Driven (Multi-Product Ready)** เริ่มต้นด้วยกรอบรูปความทรงจำ 12 เดือนแรก (`frame-12m`) และรองรับสินค้าอื่น เช่น กรอบรูปสัตว์เลี้ยง 1 ช่อง (`frame-pet-1slot`) โดยไม่ต้องแก้โค้ด UI

## สถาปัตยกรรมและเทคโนโลยี
- **Frontend:** React + Vite + TypeScript + Tailwind CSS (Mobile-First, Scandinavian Minimal)
- **Backend API:** Cloudflare Pages Functions (`/functions/api/*`)
- **Database & Auth:** Supabase PostgreSQL (เปิด RLS Deny-all สำหรับ `anon`) + Supabase Auth สำหรับ `/admin`
- **File Storage:** Cloudflare R2 (**Private Bucket เท่านั้น** ห้ามเปิด Public Access) เซ็น Presigned URL ด้วย `aws4fetch`
- **Client Utilities:** `heic2any` (แปลง `.heic/.heif` → JPEG บนเครื่องลูกค้า), Web Crypto API (`SHA-256`), Canvas Thumbnail (~320px), และ `fflate` (รวม ZIP ฝั่งเบราว์เซอร์เครื่อง Admin)

---

## 1. ตั้งค่า Supabase

1. สร้างโปรเจกต์ใหม่บน [Supabase](https://supabase.com/)
2. เปิด **SQL Editor** แล้วรันสคริปต์ตามลำดับ:
   1. `supabase/schema.sql` — สร้างตารางทั้งหมด, เปิด RLS (Deny-all สำหรับ `anon`), และสร้าง RPC `swap_order_slots`
   2. `supabase/seed.sql` — เพิ่มสินค้า `frame-12m` (13 ช่อง, 5 ฟิลด์) และ `frame-pet-1slot` (1 ช่อง, 4 ฟิลด์)
3. สร้างบัญชีผู้ดูแลร้านที่ **Authentication > Users > Add user** (อีเมล + รหัสผ่าน)
4. เพิ่มอีเมลเดียวกันลงในตาราง `admin_users` ผ่าน SQL Editor:
   ```sql
   INSERT INTO admin_users (email, display_name)
   VALUES ('admin@your-domain.com', 'YIMORY Admin')
   ON CONFLICT (email) DO NOTHING;
   ```

---

## 2. ตั้งค่า Cloudflare R2 (Private Bucket + CORS + Lifecycle 60 วัน)

### 2.1 สร้าง Private Bucket และ API Token
1. ไปที่ **Cloudflare Dashboard > R2 Object Storage > Create bucket** (เช่น `yimory-uploads-private`)
2. **ห้ามเปิด Public Development URL (`r2.dev`)** และห้ามผูก Public Custom Domain กับ Bucket นี้
3. ไปที่ **R2 > Manage R2 API Tokens > Create API token**:
   - Permissions: **Object Read & Write**
   - Specify bucket: เลือกเฉพาะ `yimory-uploads-private`
   - เก็บค่า `Access Key ID`, `Secret Access Key` และ S3 Endpoint (`https://<ACCOUNT_ID>.r2.cloudflarestorage.com`) ไว้ใส่ใน Cloudflare Pages

### 2.2 ตั้งค่า CORS Policy (จำเป็นสำหรับการอัปโหลดตรงและ Export ZIP)
ไปที่ **Bucket > Settings > CORS Policy > Edit CORS policy** แล้ววาง JSON ด้านล่าง (เปลี่ยนโดเมนให้ตรงกับเว็บจริงของคุณ):

```json
[
  {
    "AllowedOrigins": [
      "https://yimory-uploader.pages.dev",
      "https://upload.yimory.studio"
    ],
    "AllowedMethods": [
      "PUT",
      "GET",
      "HEAD"
    ],
    "AllowedHeaders": [
      "Content-Type"
    ],
    "ExposeHeaders": [
      "ETag"
    ],
    "MaxAgeSeconds": 3600
  }
]
```
> หมายเหตุ: หากทดสอบบน Preview URL ของ Cloudflare Pages สามารถเพิ่มโดเมน Preview ที่ใช้งานลงใน `AllowedOrigins` ได้

### 2.3 ตั้งค่า Lifecycle Rule ลบไฟล์อัตโนมัติหลัง 60 วัน
เพื่อลดค่าจัดเก็บและไม่เก็บภาพส่วนตัวของลูกค้าไว้เกินความจำเป็น:
1. ไปที่ **Bucket > Settings > Object lifecycle rules > Add rule**
2. ตั้งชื่อ Rule: `delete-order-uploads-after-60d`
3. Prefix: `orders/`
4. เลือก **Delete uploaded objects after** → `60` days
5. บันทึก (Save)

---

## 3. Deploy บน Cloudflare Pages (Zero-Local-Server)

1. Push โค้ดขึ้น GitHub / GitLab (ตรวจสอบว่า **ไม่มี** ไฟล์ `.env` หรือ Secret Keys จริงใน Repo)
2. ไปที่ **Cloudflare Dashboard > Workers & Pages > Create > Pages > Connect to Git**
3. ตั้งค่า Build:
   - **Framework preset:** Vite
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
4. เพิ่ม **Environment variables** (ทั้ง Production และ Preview ตามต้องการ) อ้างอิงจาก `.env.example`:

| Variable Name | ประเภท | คำอธิบาย |
| :--- | :--- | :--- |
| `SUPABASE_URL` | Plaintext | Project URL จาก Supabase Settings > API |
| `SUPABASE_ANON_KEY` | Plaintext | Anon / Public Key (ใช้ใน `/admin` ผ่าน `GET /api/public-config`) |
| `SUPABASE_SERVICE_ROLE_KEY` | **Secret** | Service Role Key (ใช้เฉพาะใน Pages Functions เท่านั้น) |
| `R2_ACCOUNT_ID` | Plaintext | Cloudflare Account ID |
| `R2_BUCKET_NAME` | Plaintext | ชื่อ Private Bucket เช่น `yimory-uploads-private` |
| `R2_ACCESS_KEY_ID` | **Secret** | R2 S3 API Access Key ID |
| `R2_SECRET_ACCESS_KEY` | **Secret** | R2 S3 API Secret Access Key |
| `R2_ENDPOINT` | Plaintext | `https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com` |

5. กด **Save and Deploy** — Cloudflare Pages จะ Build ฝั่ง React (`dist`) และ Deploy `/functions/api/*` ให้อัตโนมัติโดยไม่ต้องใช้ Tunnel หรือเซิร์ฟเวอร์ในเครื่อง

---

## 4. การใช้งานและทดสอบ Multi-Product

1. เข้า `/admin` และล็อกอินด้วยอีเมลที่เพิ่มไว้ใน Supabase Auth + `admin_users`
2. กด **สร้างออเดอร์ใหม่** เลือกสินค้า `frame-12m` (13 ช่อง) หรือ `frame-pet-1slot` (1 ช่อง)
3. คัดลอก **ลิงก์ลูกค้าแบบแสดงครั้งเดียว** (`/u?order=...&token=...`) ส่งให้ลูกค้าทางแชท
4. ลูกค้าอัปโหลดรูปทีละช่อง, สลับช่องได้, แก้ไขข้อความ/ตัวเลือกกรอบแบบ Auto-save และกดยืนยันส่งงาน
5. เมื่อสถานะเป็น `SUBMITTED` แอดมินสามารถกด **Export ZIP** เพื่อดาวน์โหลด `{order_code}.zip` ที่มีไฟล์เรียงชื่อ `{order_code}_{sort_order}_{slot_key}.{ext}` พร้อมไฟล์สรุป `order_summary.txt` ได้ทันที
