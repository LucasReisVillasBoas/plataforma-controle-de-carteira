import { useEffect, useState } from 'react'
import { Database } from 'lucide-react'
import { checkSupabaseConnection, type SupabaseConnection } from './supabase-health'

export function SupabaseStatus() {
  const [status, setStatus] = useState<SupabaseConnection | 'checking'>('checking')

  useEffect(() => {
    const controller = new AbortController()
    void checkSupabaseConnection(controller.signal).then(result => {
      if (!controller.signal.aborted) setStatus(result)
    })
    return () => controller.abort()
  }, [])

  const label = {
    checking: 'Verificando conexão',
    connected: 'Conexão disponível',
    not_configured: 'Conexão pendente de configuração',
    unavailable: 'Conexão indisponível',
  }[status]

  return <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm" aria-live="polite">
    <div className="flex items-center gap-3">
      <Database className="h-5 w-5 text-[#386d12]" aria-hidden="true" />
      <div>
        <h2 className="text-base font-semibold text-[#022259]">Supabase · Tua Seguros</h2>
        <p className="text-sm text-slate-600">{label}</p>
      </div>
    </div>
  </section>
}
