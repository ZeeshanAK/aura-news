import { createClient, SupabaseClient } from '@supabase/supabase-js';

// Get Supabase configuration strictly from environment variables.
// Only the explicitly-named anon key var is accepted — no generic
// *_KEY fallback, so a service_role key can never be wired in here.
export const getSupabaseConfig = () => {
  const metaEnv = (import.meta as unknown as { env?: Record<string, string> }).env || {};
  const url = metaEnv.VITE_SUPABASE_URL || '';
  const key = metaEnv.VITE_SUPABASE_ANON_KEY || '';

  return { url, key, isConfigured: Boolean(url && key) };
};

// Belt-and-suspenders: even if a service_role key somehow ends up in
// VITE_SUPABASE_ANON_KEY, decode the JWT and refuse to use it.
function isAnonKey(key: string): boolean {
  try {
    const payload = JSON.parse(atob(key.split('.')[1]));
    return payload.role === 'anon';
  } catch {
    return false; // malformed JWT — don't trust it
  }
}

let cachedClient: SupabaseClient | null = null;
let lastUrl = '';
let lastKey = '';

export const getSupabaseClient = (): SupabaseClient | null => {
  const { url, key } = getSupabaseConfig();
  if (!url || !key) {
    return null;
  }

  if (!isAnonKey(key)) {
    console.error('Refusing to initialize Supabase client: key is not an anon key.');
    return null;
  }

  if (cachedClient && lastUrl === url && lastKey === key) {
    return cachedClient;
  }

  try {
    cachedClient = createClient(url, key);
    lastUrl = url;
    lastKey = key;
    return cachedClient;
  } catch (err) {
    console.error('Failed to initialize Supabase client:', err);
    return null;
  }
};