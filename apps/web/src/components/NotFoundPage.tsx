import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <section className="mx-auto max-w-5xl">
      <h1 className="text-2xl font-semibold tracking-tight">Seite nicht gefunden</h1>
      <p className="mt-2 text-stone-600 dark:text-stone-400">
        Diese Adresse gibt es nicht.{' '}
        <Link to="/" className="font-medium text-brand-700 underline dark:text-brand-500">
          Zur Übersicht
        </Link>
      </p>
    </section>
  );
}
