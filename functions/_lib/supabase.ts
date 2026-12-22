import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { assertEnv, type Env } from './env';

export function createAdminSupabase(env: Env): SupabaseClient {
  assertEnv(env, ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']);
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
