import { accessContext } from './handler.ts'

Deno.serve(request => accessContext(request, Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_ANON_KEY')))
