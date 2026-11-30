import { adminHandler } from './handler.ts'

Deno.serve((request) =>
  adminHandler(request, {
    url: Deno.env.get('SUPABASE_URL'),
    anonKey: Deno.env.get('SUPABASE_ANON_KEY'),
    serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
    redirectUrl: Deno.env.get('TUA_AUTH_REDIRECT_URL'),
  })
)
