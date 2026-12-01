import { EntryList } from '../components/entries/EntryList';

export function SeenPage() {
  return (
    <EntryList
      title="Gesehen"
      description="Einträge, die du in der Übersicht durchgescrollt hast – zuletzt gesehene zuerst."
      state="seen"
      sort="seen"
      view="seen"
      trackSeen={false}
      allowMarkAll={false}
      emptyTitle="Noch nichts gesehen"
      emptyText="Einträge landen hier, sobald du sie in der Übersicht nach oben herausscrollst."
    />
  );
}
