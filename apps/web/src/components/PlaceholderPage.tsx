import type { NavItem } from '../lib/navigation';

export function PlaceholderPage({ item }: { item: NavItem }) {
  return (
    <section className="mx-auto max-w-5xl">
      <h1 className="text-2xl font-semibold tracking-tight">{item.label}</h1>
      <p className="mt-1 text-stone-600 dark:text-stone-400">{item.description}</p>
      <div className="mt-8 rounded-xl border border-dashed border-stone-300 px-6 py-16 text-center text-sm text-stone-500 dark:border-stone-700 dark:text-stone-400">
        Dieser Bereich wird in einer späteren Phase gebaut.
      </div>
    </section>
  );
}
