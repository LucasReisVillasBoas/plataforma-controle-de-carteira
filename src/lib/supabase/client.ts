import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { isPublicSupabaseKey, projectRef } from './public-supabase-key'

export const PROJECT_URL = `https://${projectRef}.supabase.co`
export const PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
let client: SupabaseClient | undefined

export const isSupabaseConfigured = () =>
  isPublicSupabaseKey(PUBLISHABLE_KEY)

export function getSupabaseClient(): SupabaseClient {
  if (!isSupabaseConfigured()) throw new Error('Supabase não configurado neste ambiente.')
  return client ??= createClient(PROJECT_URL, PUBLISHABLE_KEY, {
    auth: {
      storage: window.sessionStorage,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  })
}
