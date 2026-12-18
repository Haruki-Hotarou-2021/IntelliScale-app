import { useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  resendVerificationEmail,
  signInWithEmail,
  signInWithGooglePopup,
  signOutFirebase,
  signUpWithEmail,
} from '../lib/firebase';

interface AuthScreenProps {
  authReady: boolean;
  unverifiedUser: User | null;
  onUserVerified: () => void;
}

function mapFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  const msg = err instanceof Error ? err.message : '';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'E-mail ou senha incorretos.';
    case 'auth/email-already-in-use':
      return 'Este e-mail já possui uma conta cadastrada.';
    case 'auth/weak-password':
      return 'A senha deve ter pelo menos 6 caracteres.';
    case 'auth/invalid-email':
      return 'Digite um e-mail válido.';
    case 'auth/popup-closed-by-user':
      return 'Janela de login fechada antes de concluir.';
    case 'auth/popup-blocked':
      return 'O navegador bloqueou a janela de login do Google. Permita pop-ups e tente novamente.';
    case 'auth/unauthorized-domain':
      return 'Domínio não autorizado no Firebase Authentication. Adicione este domínio em Authentication → Settings → Authorized domains.';
    case 'auth/cancelled-popup-request':
      return 'Solicitação de login cancelada. Tente novamente.';
    case 'auth/too-many-requests':
      return 'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.';
    case 'auth/network-request-failed':
      return 'Falha de conexão com a internet. Verifique sua rede e tente novamente.';
    case 'auth/user-disabled':
      return 'Esta conta foi desativada.';
    case 'auth/operation-not-allowed':
      return 'Login com e-mail/senha não está ativado no Console do Firebase (Authentication → Sign-in method → E-mail/senha). Use o botão "Entrar com o Google" ou ative no console.';
    default:
      return msg || 'Não foi possível autenticar. Tente novamente.';
  }
}

export function AuthScreen({ authReady, unverifiedUser, onUserVerified }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  if (!authReady) {
    return (
      <p className="mu" style={{ textAlign: 'center', marginTop: '20vh' }}>
        Verificando sua conta…
      </p>
    );
  }

  if (unverifiedUser) {
    return (
      <div className="card auth-card" style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 42 }}>✉️</div>
        <h1>Confirme seu e-mail</h1>
        <p className="mu">
          Enviamos um link de confirmação para <b>{unverifiedUser.email}</b>. Clique no link do
          e-mail e depois toque em continuar.
        </p>
        {error && (
          <p className="bad" style={{ fontSize: 13 }}>
            {error}
          </p>
        )}
        {info && (
          <p style={{ color: 'var(--ac)', fontSize: 13, fontWeight: 600 }}>{info}</p>
        )}
        <div className="row" style={{ justifyContent: 'center', marginTop: 12 }}>
          <button
            type="button"
            className="p"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError('');
              setInfo('');
              try {
                await unverifiedUser.reload();
                if (unverifiedUser.emailVerified) {
                  await unverifiedUser.getIdToken(true);
                  onUserVerified();
                } else {
                  setError('E-mail ainda não confirmado. Verifique sua caixa de entrada ou spam.');
                }
              } catch (e) {
                setError(mapFirebaseAuthError(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            Já confirmei, continuar
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError('');
              setInfo('');
              try {
                await resendVerificationEmail();
                setInfo('E-mail de confirmação reenviado.');
              } catch (e) {
                setError(mapFirebaseAuthError(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            Reenviar e-mail
          </button>
          <button type="button" onClick={() => signOutFirebase()}>
            Sair
          </button>
        </div>
      </div>
    );
  }

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setError('Preencha o e-mail e a senha.');
      return;
    }
    if (mode === 'signup' && password.length < 6) {
      setError('A senha deve ter pelo menos 6 caracteres.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(cleanEmail, password);
      } else {
        await signUpWithEmail(cleanEmail, password, name);
        setInfo('Conta criada! Enviamos um e-mail de confirmação para você.');
      }
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    setError('');
    setInfo('');
    setBusy(true);
    try {
      await signInWithGooglePopup();
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card auth-card">
      <div style={{ fontSize: 42, textAlign: 'center' }}>📅</div>
      <h1 style={{ textAlign: 'center' }}>Escala de Funcionários</h1>
      <p className="mu" style={{ textAlign: 'center', marginBottom: 14 }}>
        Entre na sua conta para usar o app. Sua equipe, regras e escalas ficam salvas na nuvem.
      </p>

      <div className="auth-tabs">
        <button
          type="button"
          className={mode === 'login' ? 'on' : ''}
          onClick={() => {
            setMode('login');
            setError('');
            setInfo('');
          }}
        >
          Entrar
        </button>
        <button
          type="button"
          className={mode === 'signup' ? 'on' : ''}
          onClick={() => {
            setMode('signup');
            setError('');
            setInfo('');
          }}
        >
          Criar conta
        </button>
      </div>

      <button
        type="button"
        className="auth-btn-google"
        onClick={handleGoogle}
        disabled={busy}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
          />
          <path
            fill="#34A853"
            d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.25 0-6-2.19-6.98-5.14H1.01v3.14C3.02 21.17 7.21 24 12 24Z"
          />
          <path
            fill="#FBBC05"
            d="M5.02 14.03c-.25-.74-.39-1.54-.39-2.36 0-.82.14-1.62.39-2.36V6.17H1.01C.37 7.45 0 8.88 0 10.37c0 1.49.37 2.92 1.01 4.2l4.01-3.14Z"
          />
          <path
            fill="#EA4335"
            d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.02 2.83 1.01 6.83l4.01 3.14c.98-2.95 3.73-5.22 6.98-5.22Z"
          />
        </svg>
        Entrar com o Google
      </button>

      <div className="auth-divider">ou com e-mail e senha</div>

      <form onSubmit={handleEmailSubmit}>
        {mode === 'signup' && (
          <div className="auth-field">
            <label className="mu" htmlFor="auth-name">
              Nome (opcional)
            </label>
            <input
              id="auth-name"
              type="text"
              placeholder="Seu nome"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={busy}
            />
          </div>
        )}

        <div className="auth-field">
          <label className="mu" htmlFor="auth-email">
            E-mail
          </label>
          <input
            id="auth-email"
            type="email"
            placeholder="seu@email.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            disabled={busy}
          />
        </div>

        <div className="auth-field">
          <label className="mu" htmlFor="auth-pass">
            Senha
          </label>
          <input
            id="auth-pass"
            type="password"
            placeholder="Mínimo 6 caracteres"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            disabled={busy}
          />
        </div>

        {error && (
          <p className="bad" style={{ fontSize: 13, margin: '8px 0' }}>
            {error}
          </p>
        )}
        {info && (
          <p style={{ color: 'var(--ac)', fontSize: 13, margin: '8px 0', fontWeight: 600 }}>
            {info}
          </p>
        )}

        <button type="submit" className="p" style={{ width: '100%', marginTop: 6 }} disabled={busy}>
          {busy ? 'Aguarde…' : mode === 'login' ? 'Entrar com e-mail' : 'Criar conta'}
        </button>
      </form>
    </div>
  );
}
