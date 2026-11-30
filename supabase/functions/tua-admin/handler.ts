import { dispatchInvite } from './invites.ts'

const project = 'https://ppnlkjsoxhjrhutzivng.supabase.co'
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}
const core = new Set([
  'me',
  'user.get',
  'users.list',
  'catalog',
  'user.status',
  'user.grants',
  'user.mandate',
  'profile.preview',
  'profile.save',
  'scope.create',
  'transfer.propose',
  'transfer.accept',
  'transfer.cancel',
  'audit.list',
  'portfolio.list',
  'portfolio.edit',
  'portfolio.export',
])
const invites = new Set([
  'invite.create',
  'invite.list',
  'invite.mine',
  'invite.accept',
  'invite.resend',
  'invite.cancel',
  'invite.reconcile',
])
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const databaseStatuses: Record<string, number> = {
  '42501': 403,
  '23505': 409,
  '22P02': 422,
  '22007': 422,
  '22023': 422,
}
const actionErrors: Record<string, string> = {
  'Entre novamente como titular': 'fresh_login_required',
  'Aceite recente do sucessor obrigatório': 'fresh_login_required',
  'Já existe um convite em aberto.': 'invite_exists',
  'Revise as permissões e crie um novo convite.': 'invite_review_required',
  'A proposta de permissões precisa ser revisada.': 'invite_review_required',
  'O impacto mudou. Revise as pessoas e carteiras afetadas': 'impact_changed',
}
export interface AdminConfig {
  url?: string
  anonKey?: string
  serviceKey?: string
  redirectUrl?: string
}

function failure(status: number, code: string) {
  return Object.assign(new Error(code), { status, code })
}

function allowedRedirect(value?: string) {
  if (!value) return ''
  try {
    const url = new URL(value)
    if (
      url.username || url.password || url.search || url.hash ||
      url.pathname !== '/primeiro-acesso'
    ) return ''
    if (
      url.protocol !== 'https:' &&
      !(url.protocol === 'http:' &&
        ['localhost', '127.0.0.1'].includes(url.hostname))
    ) return ''
    return url.href
  } catch {
    return ''
  }
}

async function readBody(request: Request) {
  const limit = 64 * 1024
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

export async function adminHandler(
  request: Request,
  config: AdminConfig,
  send: typeof fetch = fetch,
) {
  const reply = (status: number, body: object) =>
    Response.json(body, { status, headers })
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers })
  }
  if (request.method !== 'POST') {
    return reply(405, { error: 'method_not_allowed' })
  }
  const authorization = request.headers.get('authorization') ?? ''
  if (!/^Bearer [^\s,]+$/i.test(authorization)) {
    return reply(401, { error: 'unauthenticated' })
  }
  if (config.url !== project || !config.anonKey) {
    return reply(503, { error: 'unavailable' })
  }
  const { anonKey } = config
  const serviceKey = config.serviceKey ?? ''
  if ([anonKey, serviceKey].includes(authorization.slice(7))) {
    return reply(401, { error: 'unauthenticated' })
  }
  if (
    request.headers.get('content-type')?.split(';')[0].trim() !==
      'application/json'
  ) return reply(415, { error: 'json_required' })
  try {
    const body = await readBody(request)
    if (
      !body || typeof body.op !== 'string' ||
      !(invites.has(body.op) || core.has(body.op))
    ) throw failure(422, 'unknown_operation')
    const args = body.args === undefined ? {} : body.args
    if (!args || typeof args !== 'object' || Array.isArray(args)) {
      throw failure(422, 'invalid_args')
    }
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

    async function rpc(
      name: string,
      params: Record<string, unknown>,
      service = false,
    ) {
      if (
        service
          ? name !== 'tua_invite_delivery' || !serviceKey
          : !['tua_admin', 'tua_invites'].includes(name)
      ) throw failure(503, 'unavailable')
      const result = await send(project + '/rest/v1/rpc/' + name, {
        method: 'POST',
        headers: {
          authorization: service ? 'Bearer ' + serviceKey : authorization,
          apikey: service ? serviceKey : anonKey,
          'content-type': 'application/json',
        },
        body: JSON.stringify(params),
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      })
      if (!result.ok) {
        const error = await result.json().catch(() => ({}))
        const sqlCode = typeof error.code === 'string' ? error.code : ''
        const pgStatus = /^PT(400|401|403|404|409|422|429)$/.test(sqlCode)
          ? Number(sqlCode.slice(2))
          : 0
        const status = pgStatus ||
          (databaseStatuses[sqlCode] ?? (result.status === 401 ? 401 : 503))
        const code = pgStatus && Object.hasOwn(actionErrors, error.message)
          ? actionErrors[error.message]
          : 'operation_failed'
        throw failure(status, code)
      }
      return result.status === 204 ? null : await result.json()
    }
    const data = invites.has(body.op)
      ? await dispatchInvite(body.op, args, {
        rpc,
        url: project,
        anonKey,
        serviceKey,
        redirectUrl: allowedRedirect(config.redirectUrl),
        send,
      })
      : await rpc('tua_admin', { p_op: body.op, p_args: args })
    return reply(200, { data })
  } catch (error) {
    const known = error as { status?: number; code?: string }
    const status =
      [400, 401, 403, 404, 409, 413, 422, 429, 503].includes(known?.status ?? 0)
        ? known.status!
        : 503
    return reply(status, {
      error: known?.code && /^[a-z][a-z0-9_]{0,63}$/.test(known.code)
        ? known.code
        : 'unavailable',
    })
  }
}
