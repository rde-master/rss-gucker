import { PASSWORD_MIN_LENGTH } from '@rss-gucker/shared';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import {
  Button,
  Card,
  ErrorText,
  Field,
  Input,
  PageHeader,
  SuccessText,
} from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { useChangePassword, useLogout, useMe } from '../../lib/queries';

export function AccountPage() {
  const me = useMe();
  const change = useChangePassword();
  const logout = useLogout();
  const navigate = useNavigate();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (next !== repeat) {
      setLocalError('Die beiden neuen Passwörter stimmen nicht überein.');
      return;
    }
    change.mutate(
      { currentPassword: current, newPassword: next },
      {
        onSuccess: () => {
          setCurrent('');
          setNext('');
          setRepeat('');
        },
      },
    );
  };

  return (
    <section>
      <PageHeader
        title="Konto"
        description={
          me.data
            ? `Angemeldet als ${me.data.username}${me.data.role === 'admin' ? ' (Admin)' : ''}.`
            : undefined
        }
        actions={
          <Button
            onClick={() =>
              logout.mutate(undefined, {
                onSettled: () => navigate('/anmelden', { replace: true }),
              })
            }
          >
            Abmelden
          </Button>
        }
      />
      <Card className="max-w-xl p-5">
        <h2 className="mb-4 font-semibold">Passwort ändern</h2>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Bisheriges Passwort">
            {(id) => (
              <Input
                id={id}
                type="password"
                autoComplete="current-password"
                required
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
              />
            )}
          </Field>
          <Field label="Neues Passwort" hint={`Mindestens ${PASSWORD_MIN_LENGTH} Zeichen.`}>
            {(id) => (
              <Input
                id={id}
                type="password"
                autoComplete="new-password"
                required
                minLength={PASSWORD_MIN_LENGTH}
                value={next}
                onChange={(e) => setNext(e.target.value)}
              />
            )}
          </Field>
          <Field label="Neues Passwort wiederholen">
            {(id) => (
              <Input
                id={id}
                type="password"
                autoComplete="new-password"
                required
                value={repeat}
                onChange={(e) => setRepeat(e.target.value)}
              />
            )}
          </Field>
          <ErrorText>{localError ?? (change.isError && errorMessage(change.error))}</ErrorText>
          <SuccessText>
            {change.isSuccess && 'Passwort geändert. Andere Geräte wurden abgemeldet.'}
          </SuccessText>
          <Button type="submit" variant="primary" busy={change.isPending}>
            Passwort ändern
          </Button>
        </form>
      </Card>
    </section>
  );
}
