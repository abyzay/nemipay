import { Platform } from 'react-native';
import { createClient } from '@supabase/supabase-js';
import { env } from '@/config/env';
import type { Database } from '@/types/database';
import { secureSupabaseStorage } from './secureStorage';

const isTestEnv = process.env.NODE_ENV === 'test';

export const supabase = createClient<Database>(env.supabaseUrl, env.supabaseAnonKey, {
  auth: {
    ...(Platform.OS !== 'web' && !isTestEnv ? { storage: secureSupabaseStorage } : {}),
    persistSession: !isTestEnv,
    autoRefreshToken: !isTestEnv,
    detectSessionInUrl: false,
  },
});
