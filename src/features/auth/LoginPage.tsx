import { useState, type FormEvent } from 'react';
import { ArrowRight, KeyRound, LockKeyhole } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from './useAuth';
import { requestPasswordRecovery, signInWithPassword } from './session';

export function LoginPage() {
  const { configured, ready, onSignedIn, sessionError } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(sessionError);
  const [recovering, setRecovering] = useState(false);
  const [notice, setNotice] = useState('');

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!configured || !ready || submitting) return;
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      if (recovering) {
        await requestPasswordRecovery(email.trim());
        setNotice('Se este e-mail estiver cadastrado, você receberá as instruções para recuperar sua senha.');
        return;
      }
      const authenticated = await signInWithPassword(email.trim(), password);
      setPassword('');
      onSignedIn(authenticated);
    } catch {
      setPassword('');
      setError(recovering ? 'Não foi possível solicitar a recuperação. Tente novamente mais tarde.' : 'Não foi possível entrar. Confira seu e-mail e senha e tente novamente.');
    } finally { setSubmitting(false); }
  }

  return <div className="access-root">
    <section className="access-brand-panel" aria-label="Tua Seguros">
      <header className="access-brand">Tua Seguros</header>
      <svg className="access-graphic" viewBox="0 0 640 540" aria-hidden="true" fill="none">
        <defs><linearGradient id="access-lines" x1="60" y1="20" x2="620" y2="510" gradientUnits="userSpaceOnUse"><stop stopColor="#61ce70" stopOpacity=".75"/><stop offset="1" stopColor="#61ce70" stopOpacity=".08"/></linearGradient></defs>
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(i => <rect key={i} x={137 + i * 13} y={46 + i * 13} width={365 - i * 26} height={365 - i * 26} rx="32" transform="rotate(32 319.5 228.5)" stroke="url(#access-lines)"/>)}
        <circle cx="481" cy="327" r="5" fill="#93e3a0"/><circle cx="233" cy="82" r="4" fill="#93e3a0"/>
      </svg>
      <div className="access-intro my-auto"><span className="access-overline"><i/> TUA SEGUROS</span><p className="access-display">Plataforma<br/><em>Tua</em></p><p>Ambiente interno da Tua Seguros.</p></div>
    </section>
    <main className="access-main">
      <div className="access-topline"><LockKeyhole size={14} aria-hidden="true"/> ACESSO RESTRITO</div>
      <div className="access-content">
        <div className="access-login-icon"><KeyRound size={24} aria-hidden="true"/></div>
        <h1>{recovering ? 'Recuperar senha' : 'Bem-vindo à Plataforma Tua'}</h1>
        <p>{recovering ? 'Informe seu e-mail para receber as instruções.' : 'Entre com seu e-mail e senha da Tua Seguros.'}</p>
        {notice && <p role="status" className="access-feedback">{notice}</p>}
        {error && <p className="access-feedback access-error" role="alert">{error}</p>}
        <form className="access-form" onSubmit={event => void signIn(event)}>
          <label htmlFor="access-email">E-mail</label>
          <Input id="access-email" type="email" autoComplete="username" required value={email} onChange={event => setEmail(event.target.value)} disabled={!configured || !ready || submitting} />
          {!recovering && <><label htmlFor="access-password">Senha</label>
          <Input id="access-password" type="password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} disabled={!configured || !ready || submitting} /></>}
          <Button className="access-enter" type="submit" disabled={!configured || !ready || submitting}>{!ready || submitting ? 'Aguarde…' : recovering ? 'Enviar instruções' : 'Entrar'}<ArrowRight size={17} aria-hidden="true"/></Button>
          <Button type="button" variant="ghost" disabled={!configured || !ready || submitting}
            onClick={() => { setRecovering(!recovering); setPassword(''); setError(''); setNotice(''); }}>
            {recovering ? 'Voltar ao login' : 'Esqueci minha senha'}
          </Button>
        </form>
        {!configured && <div className="access-feedback"><LockKeyhole size={16} aria-hidden="true"/><div><strong>Login indisponível nesta prévia</strong><p>A chave publicável do Supabase ainda não foi configurada.</p></div></div>}
      </div>
      <footer className="access-footer"><span>Tua Seguros</span><span>Autenticação segura</span></footer>
    </main>
  </div>;
}
