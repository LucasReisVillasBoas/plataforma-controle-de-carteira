import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from './useAuth';
import { updatePassword } from './session';

export function FirstAccessPage() {
  const { user, onPasswordSaved } = useAuth();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function setInitialPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError('');
    try {
      await updatePassword(password);
      setPassword('');
      onPasswordSaved();
    } catch {
      setError('Não foi possível salvar a senha. Tente uma senha mais forte ou abra um novo convite.');
    } finally { setSubmitting(false); }
  }

  return <main className="access-main">
    <div className="access-content">
      <h1>Defina sua senha</h1>
      <p>Escolha uma senha para acessar a Plataforma Tua com {user.email}.</p>
      <form className="access-form" onSubmit={event => void setInitialPassword(event)}>
        <label htmlFor="new-password">Nova senha (mínimo de 8 caracteres)</label>
        <Input id="new-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={event => setPassword(event.target.value)} />
        {error && <p role="alert">{error}</p>}
        <Button type="submit" disabled={submitting}>Salvar senha e entrar</Button>
      </form>
    </div>
  </main>;
}
