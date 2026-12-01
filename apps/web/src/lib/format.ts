const relative = new Intl.RelativeTimeFormat('de', { numeric: 'auto' });
const absolute = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' });

/** „vor 5 Minuten“, „in 2 Stunden“ … */
export function formatRelative(iso: string | null, now = Date.now()): string {
  if (!iso) return '–';
  const diff = new Date(iso).getTime() - now;
  const abs = Math.abs(diff);
  if (abs < 60_000) return diff < 0 ? 'gerade eben' : 'gleich';
  if (abs < 3_600_000) return relative.format(Math.round(diff / 60_000), 'minute');
  if (abs < 86_400_000) return relative.format(Math.round(diff / 3_600_000), 'hour');
  return relative.format(Math.round(diff / 86_400_000), 'day');
}

export function formatDateTime(iso: string | null): string {
  return iso ? absolute.format(new Date(iso)) : '–';
}

export function formatInterval(minutes: number): string {
  if (minutes < 60) return `${minutes} Min.`;
  if (minutes % 60 === 0) return minutes === 60 ? '1 Std.' : `${minutes / 60} Std.`;
  return `${Math.floor(minutes / 60)} Std. ${minutes % 60} Min.`;
}

export const intervalOptions = [5, 10, 15, 30, 60, 120, 180, 360, 720, 1440];

export const percent = (v: number | null) => (v === null ? '–' : `${Math.round(v * 100)} %`);
