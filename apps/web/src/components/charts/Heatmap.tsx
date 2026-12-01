import { useState } from 'react';

const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const DAY_NAMES = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

/** Wochentag × Uhrzeit, ein Farbton hell → dunkel (sequenziell). */
export function Heatmap({ data, title }: { data: number[][]; title: string }) {
  const [hover, setHover] = useState<{ d: number; h: number } | null>(null);
  const max = Math.max(0, ...data.flat());
  const step = (v: number) => (v === 0 || max === 0 ? 0 : Math.max(1, Math.ceil((v / max) * 6)));

  return (
    <figure className="min-w-0">
      <figcaption className="sr-only">{title}</figcaption>
      <div
        className="overflow-x-auto"
        tabIndex={0}
        role="group"
        aria-label={`${title} (waagerecht scrollbar)`}
      >
        <div
          className="relative inline-grid min-w-full grid-cols-[2rem_repeat(24,minmax(14px,1fr))] gap-[2px] text-[10px] text-stone-500"
          role="img"
          aria-label={title}
        >
          <span />
          {Array.from({ length: 24 }, (_, h) => (
            <span key={h} className="text-center">
              {h % 3 === 0 ? h : ''}
            </span>
          ))}
          {data.map((row, d) => (
            <div key={d} className="contents">
              <span className="pr-1 text-right leading-[18px]">{DAYS[d]}</span>
              {row.map((v, h) => (
                <span
                  key={h}
                  onPointerEnter={() => setHover({ d, h })}
                  onPointerLeave={() => setHover(null)}
                  title={`${DAY_NAMES[d]}, ${h}–${h + 1} Uhr: ${v} gelesen`}
                  className="h-[18px] rounded-[3px]"
                  style={{ backgroundColor: `var(--heat-${step(v)})` }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500">
        <span className="flex items-center gap-1" aria-hidden="true">
          weniger
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <span
              key={i}
              className="size-3 rounded-[3px]"
              style={{ backgroundColor: `var(--heat-${i})` }}
            />
          ))}
          mehr
        </span>
        <span role="status" className="tabular-nums">
          {hover
            ? `${DAY_NAMES[hover.d]}, ${hover.h}–${hover.h + 1} Uhr: ${data[hover.d]![hover.h]} gelesen`
            : `Höchstwert: ${max} gelesen je Stunde`}
        </span>
      </div>
    </figure>
  );
}
