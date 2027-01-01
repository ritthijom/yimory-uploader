import type { SupabaseClient } from '@supabase/supabase-js';
import type { Env } from './env';
import { errorResponse } from './http';
import { createAdminSupabase } from './supabase';

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function generateSecureToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export interface OrderRecord {
  id: string;
  order_code: string;
  access_token_hash: string;
  upload_link_path?: string | null;
  channel: 'FB' | 'LINE' | 'SP' | 'TM' | 'DIRECT' | 'FACEBOOK' | 'SHOPEE';
  external_ref: string | null;
  customer_name: string | null;
  product_id: string;
  selected_variant: Record<string, string>;
  field_values: Record<string, string>;
  customer_note: string | null;
  status: string;
  submitted_at: string | null;
  shipped_at: string | null;
  created_at: string;
  updated_at: string;
}

export function sanitizeOrderForCustomer(order: OrderRecord) {
  const { access_token_hash: _hidden, upload_link_path: _hiddenLink, ...safeOrder } = order;
  return safeOrder;
}

export async function authenticateOrderRequest(
  request: Request,
  env: Env,
  orderCode: string,
): Promise<
  | { ok: true; order: OrderRecord; supabase: SupabaseClient }
  | { ok: false; response: Response }
> {
  const token = request.headers.get('x-order-token')?.trim();
  if (!token) {
    return {
      ok: false,
      response: errorResponse('ไม่พบรหัสยืนยันการเข้าถึง (token)', 401, 'MISSING_TOKEN'),
    };
  }

  const supabase = createAdminSupabase(env);
  const { data: order, error } = await supabase
    .from('orders')
    .select('*')
    .eq('order_code', orderCode)
    .maybeSingle();

  if (error) {
    return {
      ok: false,
      response: errorResponse('ไม่สามารถตรวจสอบข้อมูลออเดอร์ได้', 500, 'DB_ERROR'),
    };
  }

  if (!order) {
    return {
      ok: false,
      response: errorResponse('ไม่พบคำสั่งซื้อนี้ หรือรหัสลิงก์ไม่ถูกต้อง', 404, 'ORDER_NOT_FOUND'),
    };
  }

  const tokenHash = await sha256Hex(token);
  if (!timingSafeEqual(tokenHash, order.access_token_hash)) {
    return {
      ok: false,
      response: errorResponse('ลิงก์ไม่ถูกต้องหรือไม่มีสิทธิ์เข้าถึงออเดอร์นี้', 401, 'INVALID_TOKEN'),
    };
  }

  return { ok: true, order: order as OrderRecord, supabase };
}

export interface AdminUserRecord {
  email: string;
  display_name: string | null;
}

export async function authenticateAdminRequest(
  request: Request,
  env: Env,
): Promise<
  | { ok: true; admin: AdminUserRecord; supabase: SupabaseClient }
  | { ok: false; response: Response }
> {
  const authHeader = request.headers.get('authorization') ?? '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return {
      ok: false,
      response: errorResponse('กรุณาเข้าสู่ระบบผู้ดูแลก่อนใช้งาน', 401, 'MISSING_AUTH'),
    };
  }

  const jwt = match[1].trim();
  const supabase = createAdminSupabase(env);
  const { data: userData, error: userError } = await supabase.auth.getUser(jwt);

  if (userError || !userData?.user?.email) {
    return {
      ok: false,
      response: errorResponse('เซสชันหมดอายุหรือไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่', 401, 'INVALID_JWT'),
    };
  }

  const email = userData.user.email.trim().toLowerCase();
  const { data: adminRow, error: adminError } = await supabase
    .from('admin_users')
    .select('email, display_name')
    .ilike('email', email)
    .maybeSingle();

  if (adminError) {
    return {
      ok: false,
      response: errorResponse('ไม่สามารถตรวจสอบสิทธิ์ผู้ดูแลได้', 500, 'DB_ERROR'),
    };
  }

  if (!adminRow) {
    return {
      ok: false,
      response: errorResponse('บัญชีนี้ไม่ได้รับสิทธิ์เข้าถึงระบบหลังบ้าน YIMORY', 403, 'NOT_ADMIN'),
    };
  }

  return { ok: true, admin: adminRow as AdminUserRecord, supabase };
}

/**
 * Authenticates either a logged-in Admin (via Authorization: Bearer <JWT>)
 * OR the order's customer link token (via x-order-token).
 * Allows admins to upload/replace/delete customer photos directly from Admin Drawer.
 */
export async function authenticateOrderOrAdminRequest(
  request: Request,
  env: Env,
  orderCode: string,
): Promise<
  | { ok: true; isAdmin: boolean; order: OrderRecord; supabase: SupabaseClient }
  | { ok: false; response: Response }
> {
  const authHeader = request.headers.get('authorization') ?? '';
  if (/^Bearer\s+.+/i.test(authHeader)) {
    const adminAuth = await authenticateAdminRequest(request, env);
    if (!adminAuth.ok) return adminAuth;

    const { data: order, error } = await adminAuth.supabase
      .from('orders')
      .select('*')
      .eq('order_code', orderCode)
      .maybeSingle();

    if (error) {
      return {
        ok: false,
        response: errorResponse('ไม่สามารถตรวจสอบข้อมูลออเดอร์ได้', 500, 'DB_ERROR'),
      };
    }
    if (!order) {
      return {
        ok: false,
        response: errorResponse('ไม่พบคำสั่งซื้อนี้', 404, 'ORDER_NOT_FOUND'),
      };
    }
    return {
      ok: true,
      isAdmin: true,
      order: order as OrderRecord,
      supabase: adminAuth.supabase,
    };
  }

  const custAuth = await authenticateOrderRequest(request, env, orderCode);
  if (!custAuth.ok) return custAuth;
  return {
    ok: true,
    isAdmin: false,
    order: custAuth.order,
    supabase: custAuth.supabase,
  };
}
