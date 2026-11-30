const key = 'tua.invite-link'
type Link = { id: string; generation: number }

// Auth redirects may later navigate via the password setup form. Preserve only
// the public invite reference, never the provider token or full redirect URL.
export function captureInviteLink(search: string) {
  const query = new URLSearchParams(search)
  const id = query.get('convite')
  const generation = Number(query.get('geracao'))
  if (id && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id) &&
      Number.isSafeInteger(generation) && generation > 0) {
    window.sessionStorage.setItem(key, JSON.stringify({ id, generation }))
  }
}

export function readInviteLink(): Link | null {
  try { return JSON.parse(window.sessionStorage.getItem(key) ?? 'null') as Link | null } catch { return null }
}

export function clearInviteLink() {
  window.sessionStorage.removeItem(key)
}
