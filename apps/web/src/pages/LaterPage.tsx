import { EntryList } from '../components/entries/EntryList';

export function LaterPage() {
  return (
    <EntryList
      title="Später lesen"
      description="Vorgemerkte Einträge – sie werden nicht automatisch gelöscht. Vormerken mit „s“ oder im Popup."
      readLater
      sort="later"
      view="later"
      trackSeen={false}
      allowMarkAll={false}
      emptyTitle="Nichts vorgemerkt"
      emptyText="Mit „Später lesen“ im Popup oder der Taste s landen Einträge hier."
    />
  );
}
