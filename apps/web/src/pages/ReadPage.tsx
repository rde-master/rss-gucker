import { EntryList } from '../components/entries/EntryList';

export function ReadPage() {
  return (
    <EntryList
      title="Gelesen"
      description="Einträge, die du geöffnet hast – zuletzt gelesene zuerst."
      state="read"
      sort="read"
      view="read"
      trackSeen={false}
      allowMarkAll={false}
      emptyTitle="Noch nichts gelesen"
      emptyText="Einträge landen hier, sobald du sie öffnest."
    />
  );
}
