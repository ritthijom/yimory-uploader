import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let clientPromise: Promise<SupabaseClient> | null = null;

export function getSupabaseClient(): Promise<SupabaseClient> {
  if (!clientPromise) {
    clientPromise = (async () => {
      const res = await fetch('/api/public-config', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.supabaseUrl || !data.supabaseAnonKey) {
        clientPromise = null;
        throw new Error(
          data.error || 'ไม่สามารถโหลดค่าตั้งต้น Supabase จาก /api/public-config ได้',
        );
      }
      return createClient(data.supabaseUrl, data.supabaseAnonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      });
    })();
  }
  return clientPromise;
}
