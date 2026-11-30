export const projectRef = 'ppnlkjsoxhjrhutzivng'

/** Only keys intended for browser use may enter the Vite bundle. */
export function isPublicSupabaseKey(key: unknown): key is string {
  if (typeof key !== 'string') return false
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true
  const parts = key.split('.')
  if (parts.length !== 3 || !parts.every(part => /^[A-Za-z0-9_-]+$/.test(part))) return false
  try {
    const claims = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')))
    return claims.role === 'anon' && claims.ref === projectRef
  } catch {
    return false
  }
}
