import { useState, type FormEvent } from 'react';
import type { Category } from '@rss-gucker/shared';
import { useConfirm } from '../../components/ConfirmDialog';
import {
  Button,
  Card,
  ErrorText,
  Field,
  Input,
  PageHeader,
  Spinner,
  LoadError,
} from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { useCategories, useCategoryMutations } from '../../lib/queries';

const palette = [
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#14b8a6',
  '#0ea5e9',
  '#6366f1',
  '#a855f7',
  '#ec4899',
  '#64748b',
];

function ColorPicker({
  value,
  onChange,
  id,
}: {
  value: string;
  onChange: (c: string) => void;
  id?: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {palette.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onChange(c)}
          aria-label={`Farbe ${c}`}
          aria-pressed={value === c}
          className={`size-6 rounded-full ring-offset-2 ring-offset-white dark:ring-offset-stone-900 ${value === c ? 'ring-2 ring-stone-900 dark:ring-stone-100' : ''}`}
          style={{ backgroundColor: c }}
        />
      ))}
      <input
        id={id}
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Eigene Farbe"
        className="h-7 w-9 cursor-pointer rounded border border-stone-300 bg-transparent dark:border-stone-700"
      />
    </div>
  );
}

function CategoryRow({
  category,
  isFirst,
  isLast,
  onMove,
  onDelete,
}: {
  category: Category;
  isFirst: boolean;
  isLast: boolean;
  onMove: (dir: -1 | 1) => void;
  onDelete: () => void;
}) {
  const { update } = useCategoryMutations();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(category.name);
  const [color, setColor] = useState(category.color);

  const save = (e: FormEvent) => {
    e.preventDefault();
    update.mutate({ id: category.id, name, color }, { onSuccess: () => setEditing(false) });
  };

  if (editing) {
    return (
      <li className="px-4 py-3">
        <form onSubmit={save} className="space-y-3">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-label="Name"
            autoFocus
            required
            maxLength={50}
          />
          <ColorPicker value={color} onChange={setColor} />
          <ErrorText>{update.isError && errorMessage(update.error)}</ErrorText>
          <div className="flex gap-2">
            <Button type="submit" size="sm" variant="primary" busy={update.isPending}>
              Speichern
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setEditing(false);
                setName(category.name);
                setColor(category.color);
                update.reset();
              }}
            >
              Abbrechen
            </Button>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <span
        className="size-4 shrink-0 rounded-full"
        style={{ backgroundColor: category.color }}
        aria-hidden="true"
      />
      <span className="flex-1 font-medium">
        {category.name}
        <span className="ml-2 text-xs font-normal text-stone-500">
          {category.feedCount} {category.feedCount === 1 ? 'Feed' : 'Feeds'}
        </span>
      </span>
      <div className="flex gap-1">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => onMove(-1)}
          disabled={isFirst}
          aria-label={`${category.name} nach oben`}
        >
          ↑
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => onMove(1)}
          disabled={isLast}
          aria-label={`${category.name} nach unten`}
        >
          ↓
        </Button>
        <Button size="sm" onClick={() => setEditing(true)}>
          Bearbeiten
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={onDelete}
          disabled={category.feedCount > 0}
          title={category.feedCount > 0 ? 'Enthält noch Feeds' : undefined}
        >
          Löschen
        </Button>
      </div>
    </li>
  );
}

export function CategoriesPage() {
  const categories = useCategories();
  const { create, update, remove } = useCategoryMutations();
  const [name, setName] = useState('');
  const [color, setColor] = useState(palette[5]!);
  const [confirmElement, confirm] = useConfirm();
  const list = categories.data ?? [];

  const add = (e: FormEvent) => {
    e.preventDefault();
    create.mutate({ name, color }, { onSuccess: () => setName('') });
  };

  const move = async (index: number, dir: -1 | 1) => {
    const order = [...list];
    const [item] = order.splice(index, 1);
    order.splice(index + dir, 0, item!);
    await Promise.all(
      order.map((c, position) =>
        c.position !== position ? update.mutateAsync({ id: c.id, position }) : null,
      ),
    );
  };

  const del = async (category: Category) => {
    const ok = await confirm({
      title: 'Kategorie löschen?',
      message: <>Die Kategorie „{category.name}“ wird gelöscht.</>,
      confirmLabel: 'Löschen',
      danger: true,
    });
    if (ok) remove.mutate(category.id);
  };

  return (
    <section>
      <PageHeader
        title="Kategorien"
        description="Jeder Feed gehört zu genau einer Kategorie. Die Farbe umrandet die Einträge in der Übersicht."
      />
      <Card className="mb-6 p-4">
        <form onSubmit={add} className="space-y-3">
          <Field label="Neue Kategorie">
            {(id) => (
              <Input
                id={id}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Name"
                required
                maxLength={50}
              />
            )}
          </Field>
          <ColorPicker value={color} onChange={setColor} />
          <ErrorText>{create.isError && errorMessage(create.error)}</ErrorText>
          <Button type="submit" variant="primary" busy={create.isPending}>
            Anlegen
          </Button>
        </form>
      </Card>
      {categories.isPending && <Spinner />}
      {categories.isError && (
        <LoadError
          message={errorMessage(categories.error)}
          onRetry={() => void categories.refetch()}
        />
      )}
      <ErrorText>{remove.isError && errorMessage(remove.error)}</ErrorText>
      {list.length > 0 && (
        <Card>
          <ul className="divide-y divide-stone-200 dark:divide-stone-800">
            {list.map((c, i) => (
              <CategoryRow
                key={c.id}
                category={c}
                isFirst={i === 0}
                isLast={i === list.length - 1}
                onMove={(dir) => void move(i, dir)}
                onDelete={() => void del(c)}
              />
            ))}
          </ul>
        </Card>
      )}
      {confirmElement}
    </section>
  );
}
