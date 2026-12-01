import { PASSWORD_MIN_LENGTH, type Role, type UserSummary } from '@rss-gucker/shared';
import { useState, type FormEvent } from 'react';
import { useConfirm } from '../../components/ConfirmDialog';
import {
  Badge,
  Button,
  Card,
  Dialog,
  ErrorText,
  Field,
  Input,
  PageHeader,
  Select,
  Spinner,
  LoadError,
} from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { formatDateTime, formatRelative } from '../../lib/format';
import { useMe, useUserMutations, useUsers } from '../../lib/queries';

function CreateUserDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { create } = useUserMutations();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('user');
  const close = () => {
    setUsername('');
    setPassword('');
    setRole('user');
    create.reset();
    onClose();
  };
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    create.mutate({ username, password, role }, { onSuccess: close });
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title="Nutzer anlegen"
      footer={
        <>
          <Button onClick={close}>Abbrechen</Button>
          <Button variant="primary" onClick={() => submit()} busy={create.isPending}>
            Anlegen
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <Field
          label="Benutzername"
          hint="3–32 Zeichen: Buchstaben, Ziffern, Punkt, Binde- und Unterstrich."
        >
          {(id) => (
            <Input
              id={id}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="off"
              autoFocus
              required
            />
          )}
        </Field>
        <Field
          label="Anfangspasswort"
          hint={`Mindestens ${PASSWORD_MIN_LENGTH} Zeichen. Der Nutzer kann es danach selbst ändern.`}
        >
          {(id) => (
            <Input
              id={id}
              type="text"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="off"
              required
            />
          )}
        </Field>
        <Field label="Rolle">
          {(id) => (
            <Select id={id} value={role} onChange={(e) => setRole(e.target.value as Role)}>
              <option value="user">Nutzer</option>
              <option value="admin">Admin</option>
            </Select>
          )}
        </Field>
        <ErrorText>{create.isError && errorMessage(create.error)}</ErrorText>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

function ResetPasswordDialog({ user, onClose }: { user: UserSummary | null; onClose: () => void }) {
  const { resetPassword } = useUserMutations();
  const [password, setPassword] = useState('');
  const close = () => {
    setPassword('');
    resetPassword.reset();
    onClose();
  };
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (user) resetPassword.mutate({ id: user.id, password }, { onSuccess: close });
  };
  return (
    <Dialog
      open={!!user}
      onClose={close}
      title="Passwort zurücksetzen"
      footer={
        <>
          <Button onClick={close}>Abbrechen</Button>
          <Button variant="primary" onClick={() => submit()} busy={resetPassword.isPending}>
            Zurücksetzen
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-stone-600 dark:text-stone-400">
          Neues Passwort für <strong>{user?.username}</strong>. Alle Sitzungen des Nutzers werden
          beendet, eine Sperre nach Fehlversuchen wird aufgehoben.
        </p>
        <Field label="Neues Passwort" hint={`Mindestens ${PASSWORD_MIN_LENGTH} Zeichen.`}>
          {(id) => (
            <Input
              id={id}
              type="text"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="off"
              autoFocus
              required
            />
          )}
        </Field>
        <ErrorText>{resetPassword.isError && errorMessage(resetPassword.error)}</ErrorText>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

export function UsersPage() {
  const users = useUsers();
  const me = useMe();
  const { update, remove } = useUserMutations();
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState<UserSummary | null>(null);
  const [confirmElement, confirm] = useConfirm();
  const [error, setError] = useState<string | null>(null);
  const onError = (e: unknown) => setError(errorMessage(e));

  const toggleDisabled = async (u: UserSummary) => {
    if (!u.disabled) {
      const ok = await confirm({
        title: 'Nutzer sperren?',
        message: (
          <>
            „{u.username}“ wird abgemeldet und kann sich nicht mehr anmelden. Feeds werden nicht
            mehr abgerufen.
          </>
        ),
        confirmLabel: 'Sperren',
        danger: true,
      });
      if (!ok) return;
    }
    setError(null);
    update.mutate({ id: u.id, disabled: !u.disabled }, { onError });
  };

  const toggleRole = async (u: UserSummary) => {
    const toAdmin = u.role !== 'admin';
    const ok = await confirm({
      title: toAdmin ? 'Zum Admin machen?' : 'Adminrechte entziehen?',
      message: toAdmin ? (
        <>„{u.username}“ kann dann Nutzer verwalten und Systemwerte sehen.</>
      ) : (
        <>„{u.username}“ verliert den Zugriff auf die Nutzerverwaltung.</>
      ),
      confirmLabel: toAdmin ? 'Zum Admin machen' : 'Rechte entziehen',
    });
    if (!ok) return;
    setError(null);
    update.mutate({ id: u.id, role: toAdmin ? 'admin' : 'user' }, { onError });
  };

  const del = async (u: UserSummary) => {
    const ok = await confirm({
      title: 'Nutzer löschen?',
      message: (
        <>
          „{u.username}“ wird mit allen Feeds, Kategorien, Einträgen und Einstellungen endgültig
          gelöscht. Das lässt sich nicht rückgängig machen.
        </>
      ),
      confirmLabel: 'Endgültig löschen',
      danger: true,
    });
    if (!ok) return;
    setError(null);
    remove.mutate(u.id, { onError });
  };

  return (
    <section>
      <PageHeader
        title="Nutzer"
        description="Nur Admins sehen diesen Bereich. Inhalte anderer Nutzer bleiben verborgen."
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            Nutzer anlegen
          </Button>
        }
      />
      <ErrorText>{error}</ErrorText>
      {users.isPending && <Spinner />}
      {users.isError && (
        <LoadError message={errorMessage(users.error)} onRetry={() => void users.refetch()} />
      )}
      {users.data && (
        <Card className="mt-4 overflow-hidden">
          <ul className="divide-y divide-stone-200 dark:divide-stone-800">
            {users.data.map((u) => {
              const self = u.id === me.data?.id;
              return (
                <li
                  key={u.id}
                  className="flex flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{u.username}</span>
                      {self && <Badge tone="blue">Du</Badge>}
                      {u.role === 'admin' && <Badge tone="amber">Admin</Badge>}
                      {u.disabled && <Badge tone="red">Gesperrt</Badge>}
                      {u.lockedUntil && (
                        <Badge tone="red" title={`Bis ${formatDateTime(u.lockedUntil)}`}>
                          Vorübergehend gesperrt
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      {u.feedCount} Feeds · letzte Anmeldung{' '}
                      <span title={formatDateTime(u.lastLoginAt)}>
                        {u.lastLoginAt ? formatRelative(u.lastLoginAt) : 'noch nie'}
                      </span>{' '}
                      · angelegt {formatDateTime(u.createdAt)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" onClick={() => setResetting(u)}>
                      Passwort zurücksetzen
                    </Button>
                    {!self && (
                      <>
                        <Button size="sm" onClick={() => void toggleRole(u)}>
                          {u.role === 'admin' ? 'Adminrechte entziehen' : 'Zum Admin machen'}
                        </Button>
                        <Button size="sm" onClick={() => void toggleDisabled(u)}>
                          {u.disabled ? 'Entsperren' : 'Sperren'}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => void del(u)}>
                          Löschen
                        </Button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      <CreateUserDialog open={creating} onClose={() => setCreating(false)} />
      <ResetPasswordDialog user={resetting} onClose={() => setResetting(null)} />
      {confirmElement}
    </section>
  );
}
