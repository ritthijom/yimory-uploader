import { assertEnv, type Env } from '../_lib/env';
import { errorResponse, jsonResponse } from '../_lib/http';

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  try {
    assertEnv(env, ['SUPABASE_URL', 'SUPABASE_ANON_KEY']);
    return jsonResponse({
      supabaseUrl: env.SUPABASE_URL,
      supabaseAnonKey: env.SUPABASE_ANON_KEY,
    });
  } catch (err) {
    return errorResponse(
      err instanceof Error ? err.message : 'Server configuration error',
      500,
      'CONFIG_ERROR',
    );
  }
};
