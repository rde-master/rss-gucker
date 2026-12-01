import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { Logo } from '../components/Logo';
import { Button, ErrorText, Field, Input } from '../components/ui';
import { errorMessage } from '../lib/api';
import { useLogin, useMe } from '../lib/queries';

function safeNext(value: string | null): string {
  // Nur interne Pfade zulassen (kein Weiterleiten auf fremde Seiten).
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/';
}

export function LoginPage() {
  const me = useMe();
  const login = useLogin();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const next = safeNext(params.get('weiter'));

  if (me.data) return <Navigate to={next} replace />;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate({ username, password }, { onSuccess: () => navigate(next, { replace: true }) });
  };

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-3">
          <Logo className="size-12" />
          <h1 className="text-2xl font-semibold tracking-tight">RSS Gucker</h1>
        </div>
        <form
          onSubmit={submit}
          className="space-y-4 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm dark:border-stone-800 dark:bg-stone-900"
        >
          <h2 className="text-lg font-semibold">Anmelden</h2>
          <Field label="Benutzername">
            {(id) => (
              <Input
                id={id}
                autoComplete="username"
                autoCapitalize="none"
                autoFocus
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            )}
          </Field>
          <Field label="Passwort">
            {(id) => (
              <Input
                id={id}
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            )}
          </Field>
          <ErrorText>{login.isError && errorMessage(login.error)}</ErrorText>
          <Button type="submit" variant="primary" className="w-full" busy={login.isPending}>
            Anmelden
          </Button>
        </form>
      </div>
    </main>
  );
}
