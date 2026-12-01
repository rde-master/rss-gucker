/** Feed-Symbol: Anfangsbuchstabe in der Kategoriefarbe (Favicons folgen in Phase 4). */
export function FeedIcon({
  title,
  color,
  className = 'size-6 text-xs',
}: {
  title: string;
  color: string;
  className?: string;
}) {
  const letter = title.trim().charAt(0).toUpperCase() || '?';
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-md font-semibold text-white ${className}`}
      style={{ backgroundColor: color }}
    >
      {letter}
    </span>
  );
}
