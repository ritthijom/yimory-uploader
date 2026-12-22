import { authenticateAdminRequest } from '../../_lib/auth';
import type { Env } from '../../_lib/env';
import { errorResponse, jsonResponse } from '../../_lib/http';

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await authenticateAdminRequest(request, env);
  if (!auth.ok) return auth.response;

  const { data: products, error } = await auth.supabase
    .from('products')
    .select('id, slug, name, is_active, layout_type, variants')
    .eq('is_active', true)
    .order('created_at', { ascending: true });

  if (error) {
    return errorResponse('ไม่สามารถโหลดรายการสินค้าได้', 500, 'DB_ERROR');
  }

  return jsonResponse({ products: products ?? [] });
};
