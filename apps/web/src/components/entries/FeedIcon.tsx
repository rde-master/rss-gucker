/** Feed-Symbol: zwischengespeichertes Favicon, sonst Anfangsbuchstabe in der Kategoriefarbe. */
export function FeedIcon({
  title,
  color,
  iconUrl,
  className = 'size-6 text-xs',
}: {
  title: string;
  color: string;
  iconUrl?: string | null;
  className?: string;
}) {
  if (iconUrl) {
    return (
      <img
        src={iconUrl}
        alt=""
        aria-hidden="true"
        className={`shrink-0 rounded-md bg-white object-contain ${className}`}
      />
    );
  }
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
