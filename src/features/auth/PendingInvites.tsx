import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { adminCall } from '@/features/usuarios/api'
import { actionNames, displayDate, type Action } from '@/features/usuarios/model'
import { clearInviteLink, readInviteLink } from './inviteLink'

type Invite = {
  id: string
  email: string
  generation: number
  expires_at: string
  access: { scope: string; actions: Action[] }[]
}

export function PendingInvites({ onAccepted }: { onAccepted: () => void }) {
  const [invites, setInvites] = useState<Invite[]>([])
  const [link, setLink] = useState(readInviteLink)
  const [attempt, setAttempt] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [accepting, setAccepting] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    void adminCall<{ items: Invite[] }>('invite.mine').then(result => {
      if (active) setInvites(result.items)
    }).catch(() => {
      if (active) setError('Não foi possível verificar seus convites.')
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [attempt])

  async function accept(invite: Invite) {
    if (accepting) return
    setAccepting(true)
    setError('')
    try {
      await adminCall('invite.accept', { id: invite.id, generation: invite.generation, request_id: crypto.randomUUID() })
      clearInviteLink()
      onAccepted()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível aceitar este convite.')
    } finally { setAccepting(false) }
  }

  if (loading) return <p role="status">Verificando seus convites…</p>
  const shown = invites.filter(i => !link || (i.id === link.id && i.generation === link.generation))
  if (!error && !link && !shown.length) return null
  return <section aria-label="Convites para a TUA">
    {error && <div role="alert"><p>{error}</p><Button onClick={() => setAttempt(n => n + 1)}>Atualizar convites</Button></div>}
    {link && !shown.length && !error && <div><p>Este link de convite venceu, foi substituído ou pertence a outra conta.</p>
      <Button onClick={() => { clearInviteLink(); setLink(null); setAttempt(n => n + 1) }}>Consultar convites atuais</Button></div>}
    {shown.map(i => <div className="access-form" key={i.id}>
      <h2>Convite para a TUA</h2>
      <p>Convidado(a) como {i.email}. Válido até {displayDate(i.expires_at)}.</p>
      {i.access.length ? <ul>{i.access.map((g, index) => <li key={index}>{g.scope} · {g.actions.map(a => actionNames[a]).join(', ')}</li>)}</ul>
        : <p>Este convite permite entrar na plataforma. Nenhuma carteira foi atribuída.</p>}
      <Button disabled={accepting} onClick={() => void accept(i)}>{accepting ? 'Aceitando…' : 'Aceitar convite e entrar'}</Button>
    </div>)}
  </section>
}
