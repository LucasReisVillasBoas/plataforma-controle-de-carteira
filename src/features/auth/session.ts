import type { User } from '@supabase/supabase-js'
import { getSupabaseClient } from '@/lib/supabase/client'

export async function currentSupabaseUser(): Promise<User | null> {
  const supabase = getSupabaseClient()
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) return null
  const { data, error } = await supabase.auth.getUser()
  if (error) throw error
  return data.user
}

export async function signInWithPassword(email: string, password: string): Promise<User> {
  const { error } = await getSupabaseClient().auth.signInWithPassword({ email, password })
  if (error) throw error
  const user = await currentSupabaseUser()
  if (!user) throw new Error('Sessão não confirmada.')
  return user
}

export async function signOut(): Promise<void> {
  const { error } = await getSupabaseClient().auth.signOut({ scope: 'local' })
  if (error) throw error
}

export async function requestPasswordRecovery(email: string) {
  const redirectTo = new URL('/primeiro-acesso', window.location.origin).href
  const { error } = await getSupabaseClient().auth.resetPasswordForEmail(email, { redirectTo })
  if (error) throw error
}

export async function updatePassword(password: string) {
  const { error } = await getSupabaseClient().auth.updateUser({ password })
  if (error) throw error
}
