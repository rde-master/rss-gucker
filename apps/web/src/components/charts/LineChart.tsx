import { useEffect, useRef, useState } from 'react';

export interface Series {
  key: string;
  label: string;
  /** CSS-Variable der Farbe, z. B. var(--chart-read) */
  color: string;
  values: number[];
}

const H = 220;
const PAD = { top: 12, right: 12, bottom: 26, left: 36 };

function niceMax(v: number): number {
  if (v <= 5) return 5;
  const p = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / p) * p;
}

const dayLabel = (day: string) => {
  const [, m, d] = day.split('-');
  return `${Number(d)}.${Number(m)}.`;
};

/** Liniendiagramm über Tage mit Fadenkreuz und Tooltip; eine Achse, dünne Linien. */
export function LineChart({
  days,
  series,
  title,
}: {
  days: string[];
  series: Series[];
  title: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) =>
      setWidth(Math.max(280, Math.round(e!.contentRect.width))),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const max = niceMax(Math.max(1, ...series.flatMap((s) => s.values)));
  const innerW = width - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const x = (i: number) =>
    PAD.left + (days.length <= 1 ? innerW / 2 : (i / (days.length - 1)) * innerW);
  const y = (v: number) => PAD.top + innerH - (v / max) * innerH;
  const ticks = [0, max / 2, max];
  const labelEvery = Math.max(1, Math.ceil(days.length / Math.floor(innerW / 56)));

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rel = ((e.clientX - rect.left) / rect.width) * innerW;
    setHover(
      Math.max(0, Math.min(days.length - 1, Math.round((rel / innerW) * (days.length - 1)))),
    );
  };

  return (
    <figure className="min-w-0">
      <figcaption className="sr-only">{title}</figcaption>
      <ul
        className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600 dark:text-stone-400"
        aria-label="Legende"
      >
        {series.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span
              className="h-0.5 w-4 rounded-full"
              style={{ backgroundColor: s.color }}
              aria-hidden="true"
            />
            {s.label}
          </li>
        ))}
      </ul>
      <div ref={wrap} className="relative">
        <svg width={width} height={H} role="img" aria-label={title} className="block max-w-full">
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={PAD.left}
                x2={width - PAD.right}
                y1={y(t)}
                y2={y(t)}
                stroke="var(--chart-grid)"
              />
              <text
                x={PAD.left - 6}
                y={y(t)}
                dy="0.32em"
                textAnchor="end"
                fontSize="10"
                fill="var(--chart-axis)"
              >
                {Math.round(t)}
              </text>
            </g>
          ))}
          {days.map((d, i) =>
            i % labelEvery === 0 ? (
              <text
                key={d}
                x={x(i)}
                y={H - 8}
                textAnchor="middle"
                fontSize="10"
                fill="var(--chart-axis)"
              >
                {dayLabel(d)}
              </text>
            ) : null,
          )}
          {series.map((s) => (
            <polyline
              key={s.key}
              fill="none"
              stroke={s.color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}
            />
          ))}
          {hover !== null && (
            <g>
              <line
                x1={x(hover)}
                x2={x(hover)}
                y1={PAD.top}
                y2={PAD.top + innerH}
                stroke="var(--chart-axis)"
                strokeDasharray="3 3"
              />
              {series.map((s) => (
                <circle
                  key={s.key}
                  cx={x(hover)}
                  cy={y(s.values[hover] ?? 0)}
                  r={4}
                  fill={s.color}
                  stroke="var(--color-white, #fff)"
                  strokeWidth={2}
                />
              ))}
            </g>
          )}
          <rect
            x={PAD.left}
            y={PAD.top}
            width={innerW}
            height={innerH}
            fill="transparent"
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
          />
        </svg>
        {hover !== null && (
          <div
            role="status"
            className="pointer-events-none absolute top-1 z-10 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-stone-700 dark:bg-stone-900"
            style={
              x(hover) > width / 2 ? { right: width - x(hover) + 10 } : { left: x(hover) + 10 }
            }
          >
            <p className="mb-1 font-semibold">{dayLabel(days[hover]!)}</p>
            {series.map((s) => (
              <p key={s.key} className="flex items-center gap-2 tabular-nums">
                <span
                  className="size-2 rounded-full"
                  style={{ backgroundColor: s.color }}
                  aria-hidden="true"
                />
                <span className="text-stone-600 dark:text-stone-400">{s.label}</span>
                <span className="ml-auto font-semibold">{s.values[hover]}</span>
              </p>
            ))}
          </div>
        )}
      </div>
    </figure>
  );
}
