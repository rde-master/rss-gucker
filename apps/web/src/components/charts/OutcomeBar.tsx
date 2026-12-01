import type { Outcome } from '@rss-gucker/shared';
import { percent } from '../../lib/format';

const parts = [
  { key: 'read', label: 'Gelesen', color: 'var(--chart-read)' },
  { key: 'seen', label: 'Nur gesehen', color: 'var(--chart-seen)' },
  { key: 'unseen', label: 'Nie angesehen', color: 'var(--chart-unseen)' },
] as const;

/** Anteile als ein gestapelter Balken mit 2-px-Abständen und beschrifteter Legende. */
export function OutcomeBar({ outcome }: { outcome: Outcome }) {
  const total = outcome.read + outcome.seen + outcome.unseen;
  return (
    <div>
      <div
        className="flex h-4 w-full gap-[2px] overflow-hidden rounded-[4px] bg-stone-100 dark:bg-stone-800"
        role="img"
        aria-label={parts.map((p) => `${p.label} ${outcome[p.key]}`).join(', ')}
      >
        {total > 0 &&
          parts.map((p) =>
            outcome[p.key] > 0 ? (
              <span
                key={p.key}
                title={`${p.label}: ${outcome[p.key]}`}
                style={{ width: `${(outcome[p.key] / total) * 100}%`, backgroundColor: p.color }}
              />
            ) : null,
          )}
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
        {parts.map((p) => (
          <div key={p.key}>
            <dt className="flex items-center gap-1.5 text-xs text-stone-500">
              <span
                className="size-2.5 rounded-sm"
                style={{ backgroundColor: p.color }}
                aria-hidden="true"
              />
              {p.label}
            </dt>
            <dd className="font-semibold tabular-nums">
              {outcome[p.key]}{' '}
              <span className="font-normal text-stone-500">
                · {percent(total ? outcome[p.key] / total : null)}
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
