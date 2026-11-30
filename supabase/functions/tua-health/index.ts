import { withSupabase } from 'npm:@supabase/server@^1'

const PROJECT_URL = 'https://ppnlkjsoxhjrhutzivng.supabase.co'
const noStore = { 'cache-control': 'no-store' }

export default {
  fetch: withSupabase({ auth: 'publishable' }, async (request) => {
    if (request.method !== 'GET') {
      return Response.json({ status: 'method_not_allowed' }, { status: 405, headers: noStore })
    }
    if (Deno.env.get('SUPABASE_URL') !== PROJECT_URL) {
      return Response.json({ status: 'unavailable' }, { status: 503, headers: noStore })
    }

    const key = request.headers.get('apikey')
    if (!key?.startsWith('sb_publishable_')) {
      return Response.json({ status: 'unauthorized' }, { status: 401, headers: noStore })
    }

    try {
      const upstream = await fetch(`${PROJECT_URL}/auth/v1/health`, {
        headers: { apikey: key },
        signal: AbortSignal.timeout(8_000),
      })
      return Response.json(
        { status: upstream.ok ? 'connected' : 'unavailable' },
        { status: upstream.ok ? 200 : 502, headers: noStore },
      )
    } catch {
      return Response.json({ status: 'unavailable' }, { status: 502, headers: noStore })
    }
  }),
}
