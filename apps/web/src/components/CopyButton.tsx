import { useState } from 'react';
import { Button } from './ui';

/** Kopiert Text in die Zwischenablage und bestätigt kurz. */
export function CopyButton({ text, label = 'Kopieren' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Ersatz für unsichere Kontexte ohne Clipboard-API
      const area = document.createElement('textarea');
      area.value = text;
      document.body.append(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    setDone(true);
    setTimeout(() => setDone(false), 1500);
  };
  return (
    <Button size="sm" onClick={() => void copy()} aria-live="polite">
      {done ? 'Kopiert' : label}
    </Button>
  );
}

export function CodeBlock({ code, label }: { code: string; label?: string }) {
  return (
    <div className="overflow-hidden rounded-lg bg-stone-900 dark:bg-stone-950">
      <div className="flex justify-end border-b border-stone-700/60 px-2 py-1.5">
        <CopyButton text={code} {...(label ? { label } : {})} />
      </div>
      <pre
        tabIndex={0}
        aria-label={label ?? 'Code'}
        className="overflow-x-auto p-4 text-xs leading-relaxed text-stone-100 focus-visible:outline-2 focus-visible:outline-brand-500"
      >
        <code>{code}</code>
      </pre>
    </div>
  );
}
