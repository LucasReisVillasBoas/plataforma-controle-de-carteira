import { carteiraHandler } from './handler.ts'

Deno.serve((request) => carteiraHandler(request, {
  url: Deno.env.get('SUPABASE_URL'),
  anonKey: Deno.env.get('SUPABASE_ANON_KEY'),
}))
