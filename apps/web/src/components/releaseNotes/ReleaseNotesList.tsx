import type { ReleaseNote, ReleaseNoteKind } from '@rss-gucker/shared';
import { Badge } from '../ui';

const kindLabel: Record<ReleaseNoteKind, { label: string; tone: 'green' | 'blue' | 'amber' }> = {
  neu: { label: 'Neu', tone: 'green' },
  verbessert: { label: 'Verbessert', tone: 'blue' },
  behoben: { label: 'Behoben', tone: 'amber' },
};

const dateFormat = new Intl.DateTimeFormat('de-DE', { dateStyle: 'long' });

/** Versionshinweise; `headingLevel` passend zur umgebenden Seite bzw. zum Dialog. */
export function ReleaseNotesList({
  notes,
  headingLevel = 2,
}: {
  notes: ReleaseNote[];
  headingLevel?: 2 | 3;
}) {
  const Heading = `h${headingLevel}` as const;
  return (
    <ol className="space-y-6">
      {notes.map((note) => (
        <li key={note.version}>
          <Heading className="flex flex-wrap items-baseline gap-x-2 font-semibold">
            <span>Version {note.version}</span>
            <span className="text-stone-500">·</span>
            <span>{note.title}</span>
          </Heading>
          <p className="text-xs text-stone-500">
            <time dateTime={note.date}>{dateFormat.format(new Date(note.date))}</time>
          </p>
          <ul className="mt-2 space-y-2">
            {note.items.map((item) => (
              <li key={item.text} className="flex items-start gap-2 text-sm">
                <span className="w-20 shrink-0">
                  <Badge tone={kindLabel[item.kind].tone}>{kindLabel[item.kind].label}</Badge>
                </span>
                <span className="text-stone-700 dark:text-stone-300">{item.text}</span>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
