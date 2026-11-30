import { PROJECT_URL, PUBLISHABLE_KEY, isSupabaseConfigured } from '@/lib/supabase/client'

export type SupabaseConnection = 'connected' | 'not_configured' | 'unavailable'

export async function checkSupabaseConnection(signal?: AbortSignal): Promise<SupabaseConnection> {
  if (!isSupabaseConfigured()) return 'not_configured'
  try {
    const response = await fetch(`${PROJECT_URL}/functions/v1/tua-health`, {
      method: 'GET',
      headers: { apikey: PUBLISHABLE_KEY },
      cache: 'no-store',
      signal,
    })
    if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) return 'unavailable'
    const answer: unknown = await response.json()
    return answer && typeof answer === 'object' && 'status' in answer && answer.status === 'connected'
      ? 'connected'
      : 'unavailable'
  } catch {
    return 'unavailable'
  }
}
