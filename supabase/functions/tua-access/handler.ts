const project = 'https://ppnlkjsoxhjrhutzivng.supabase.co'
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Cache-Control': 'no-store',
}

export async function accessContext(request: Request, url: string | undefined, anonKey: string | undefined, send = fetch) {
  const reply = (status: number, body: object) => Response.json(body, { status, headers })
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'GET') return reply(405, { error: 'method_not_allowed' })
  const authorization = request.headers.get('authorization')
  if (!authorization || !/^Bearer \S+$/i.test(authorization)) return reply(401, { error: 'unauthenticated' })
  if (url !== project || !anonKey) return reply(503, { error: 'unavailable' })

  // Both upstreams receive the caller's bearer token. PostgREST applies RLS.
  const get = (path: string) => send(project + path, {
    headers: { authorization, apikey: anonKey }, redirect: 'error', signal: AbortSignal.timeout(8000),
  })
  try {
    const identity = await get('/auth/v1/user')
    if ([401, 403].includes(identity.status)) return reply(401, { error: 'unauthenticated' })
    if (!identity.ok) return reply(503, { error: 'unavailable' })
    const { id } = await identity.json()
    if (typeof id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return reply(401, { error: 'unauthenticated' })

    const result = await get('/rest/v1/tua_memberships?select=management_role&organization=eq.tua&status=eq.active&user_id=eq.' + id)
    if (!result.ok) return reply(503, { error: 'unavailable' })
    const rows = await result.json()
    if (Array.isArray(rows) && rows.length === 0) return reply(403, { error: 'no_active_membership' })
    if (!Array.isArray(rows) || rows.length !== 1 || !['owner', 'member'].includes(rows[0]?.management_role)) return reply(503, { error: 'unavailable' })
    return reply(200, { organization: 'tua', userId: id, role: rows[0].management_role })
  } catch {
    return reply(503, { error: 'unavailable' })
  }
}
