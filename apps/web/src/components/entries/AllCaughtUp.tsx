import { motion, useReducedMotion } from 'motion/react';
import { Button } from '../ui';

/** Hinweis in der Übersicht, wenn nichts Ungelesenes mehr übrig ist. */
export function AllCaughtUp({ onRefresh, busy }: { onRefresh: () => void; busy?: boolean }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      role="status"
      initial={reduce ? false : { opacity: 0, y: 12, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 260, damping: 24 }}
      className="mx-auto flex max-w-md flex-col items-center rounded-2xl border border-stone-200 bg-white px-6 py-10 text-center shadow-sm dark:border-stone-800 dark:bg-stone-900"
    >
      <span className="relative mb-4 flex size-16 items-center justify-center">
        <span
          aria-hidden="true"
          className="absolute inset-0 rounded-full bg-emerald-100 dark:bg-emerald-950"
        />
        <motion.svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="relative size-8 text-emerald-600 dark:text-emerald-400"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <motion.path
            d="M5 12.5l4.5 4.5L19 7.5"
            initial={reduce ? false : { pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ delay: 0.15, duration: 0.45, ease: 'easeOut' }}
          />
        </motion.svg>
      </span>
      <p className="text-lg font-semibold">Du bist auf dem neuesten Stand</p>
      <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
        Alle Einträge sind gelesen. Neue erscheinen nach dem nächsten Abruf.
      </p>
      <Button size="sm" className="mt-5" onClick={onRefresh} busy={busy}>
        Nach neuen Einträgen sehen
      </Button>
    </motion.div>
  );
}
