import { Link } from 'react-router';
import { EntryList } from '../components/entries/EntryList';

export function FilteredPage() {
  return (
    <EntryList
      title="Gefiltert"
      description={
        <>
          Einträge, die eine Filterregel ihres Feeds ausblendet – sie fehlen in Übersicht, Zählern
          und Benachrichtigungen. Regeln stellst du unter{' '}
          <Link to="/verwaltung/feeds" className="underline hover:text-brand-700">
            Verwaltung › Feeds
          </Link>{' '}
          je Feed ein.
        </>
      }
      filtered
      sort="published"
      view="filtered"
      trackSeen={false}
      allowMarkAll={false}
      emptyTitle="Nichts gefiltert"
      emptyText="Lege in „Feed bearbeiten“ Filterregeln an, z. B. „Titel beginnt mit Anzeige:“."
    />
  );
}
