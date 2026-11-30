export const project = 'https://ppnlkjsoxhjrhutzivng.supabase.co'
export const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}

export function failure(status: number, code: string) {
  return Object.assign(new Error(code), { status, code })
}

export async function readBody(request: Request, limit = 64 * 1024) {
  if (Number(request.headers.get('content-length')) > limit) {
    throw failure(413, 'body_too_large')
  }
  const reader = request.body?.getReader()
  if (!reader) throw failure(422, 'invalid_request')
  const decoder = new TextDecoder()
  let size = 0, text = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > limit) {
      await reader.cancel()
      throw failure(413, 'body_too_large')
    }
    text += decoder.decode(value, { stream: true })
  }
  try {
    return JSON.parse(text + decoder.decode())
  } catch {
    throw failure(422, 'invalid_request')
  }
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export async function verifyUser(authorization: string, anonKey: string, send: typeof fetch) {
  const user = await send(project + '/auth/v1/user', {
    headers: { authorization, apikey: anonKey },
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  })
  if ([401, 403].includes(user.status)) throw failure(401, 'unauthenticated')
  if (!user.ok) throw failure(503, 'auth_unavailable')
  const identity = await user.json()
  if (
    typeof identity.id !== 'string' || !uuid.test(identity.id) ||
    identity.is_anonymous === true
  ) throw failure(401, 'unauthenticated')
}
