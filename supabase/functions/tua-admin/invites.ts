type InviteContext = {
  rpc: (
    name: string,
    body: Record<string, unknown>,
    service?: boolean,
  ) => Promise<unknown>
  url: string
  anonKey: string
  serviceKey: string
  redirectUrl: string
  send: typeof fetch
}

type DeliveryOutcome = 'sent' | 'failed' | 'uncertain'

function validDestination(redirectUrl: string): URL {
  const invalid = () =>
    Object.assign(new Error('Destino de primeiro acesso indisponível.'), {
      status: 503,
    })
  let url: URL
  try {
    url = new URL(redirectUrl)
  } catch {
    throw invalid()
  }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (
    (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) ||
    url.username || url.password || url.search || url.hash ||
    url.pathname !== '/primeiro-acesso'
  ) throw invalid()
  return url
}

async function sendInvite(
  ctx: InviteContext,
  destination: URL,
  email: string,
  existing: boolean,
): Promise<DeliveryOutcome> {
  // An existing confirmed account signs in without changing its password.
  const endpoint = new URL(
    existing ? '/auth/v1/otp' : '/auth/v1/invite',
    ctx.url,
  )
  if (existing) destination.pathname = '/plataforma'
  endpoint.searchParams.set('redirect_to', destination.toString())
  const key = existing ? ctx.anonKey : ctx.serviceKey
  const headers: Record<string, string> = {
    apikey: key,
    'content-type': 'application/json',
  }
  // Modern publishable and secret API keys are not bearer JWTs.
  if (key.split('.').length === 3) headers.authorization = `Bearer ${key}`
  try {
    const result = await ctx.send(endpoint.toString(), {
      method: 'POST',
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify(
        existing ? { email, create_user: false } : { email },
      ),
    })
    if (result.ok) return 'sent'
    if (result.status >= 400 && result.status < 500 && result.status !== 408) {
      return 'failed'
    }
    return 'uncertain'
  } catch {
    return 'uncertain'
  }
}

export async function dispatchInvite(
  op: string,
  args: Record<string, unknown>,
  ctx: InviteContext,
): Promise<unknown> {
  const sending = op === 'invite.create' || op === 'invite.resend'
  const destination = sending ? validDestination(ctx.redirectUrl) : null
  if (sending && !ctx.serviceKey) {
    throw Object.assign(new Error('Envio de convites indisponível.'), {
      status: 503,
    })
  }
  const result = await ctx.rpc('tua_invites', { p_op: op, p_args: args })
  if (!destination) return result
  const item = result as { id: string; generation: number; status: string }
  if (item.status !== 'queued') return item
  const job = {
    p_id: item.id,
    p_generation: item.generation,
    p_request_id: args.request_id,
  }
  const claim = await ctx.rpc('tua_invite_delivery', {
    ...job,
    p_action: 'claim',
    p_outcome: null,
  }, true) as {
    claimed: boolean
    email?: string
    existing?: boolean
    item: unknown
  }
  if (!claim.claimed) return claim.item
  destination.searchParams.set('convite', item.id)
  destination.searchParams.set('geracao', String(item.generation))
  const outcome = await sendInvite(
    ctx,
    destination,
    claim.email!,
    claim.existing === true,
  )
  return ctx.rpc('tua_invite_delivery', {
    ...job,
    p_action: 'finish',
    p_outcome: outcome,
  }, true)
}
