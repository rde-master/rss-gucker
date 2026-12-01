import { EntryList } from '../components/entries/EntryList';

export function OverviewPage() {
  return (
    <EntryList
      title="Übersicht"
      description="Ungelesene Einträge, neueste zuerst. Durchgescrollte Einträge werden ausgegraut."
      state="unread"
      sort="published"
      view="overview"
      trackSeen
      allowMarkAll
      emptyTitle="Keine ungelesenen Einträge"
      emptyText="Alles gesehen. Neue Einträge erscheinen nach dem nächsten Abruf."
    />
  );
}
