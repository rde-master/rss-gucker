/** Kennzeichen für die KI-Relevanz (0–100). */
export function AiBadge({ relevance, className = '' }: { relevance: number; className?: string }) {
  const tone =
    relevance >= 70
      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
      : relevance >= 40
        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
        : 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-400';
  return (
    <span
      title={`KI-Relevanz ${relevance} von 100`}
      aria-label={`KI-Relevanz ${relevance} von 100`}
      className={`inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${tone} ${className}`}
    >
      KI {relevance}
    </span>
  );
}
