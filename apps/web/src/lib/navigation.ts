export interface NavItem {
  path: string;
  label: string;
  description: string;
}

export const navItems: NavItem[] = [
  { path: '/', label: 'Übersicht', description: 'Ungelesene Einträge, neueste zuerst.' },
  { path: '/gesehen', label: 'Gesehen', description: 'Einträge, die du durchgescrollt hast.' },
  { path: '/gelesen', label: 'Gelesen', description: 'Einträge, die du geöffnet hast.' },
  { path: '/spaeter', label: 'Später lesen', description: 'Vorgemerkte Einträge.' },
  {
    path: '/gefiltert',
    label: 'Gefiltert',
    description: 'Einträge, die Filterregeln deiner Feeds ausblenden.',
  },
  { path: '/suche', label: 'Suche', description: 'Volltextsuche über alle Einträge.' },
  { path: '/statistik', label: 'Statistik', description: 'Zahlen zu Feeds und Leseverhalten.' },
  {
    path: '/verwaltung',
    label: 'Verwaltung',
    description: 'Feeds, Kategorien, Einstellungen und Tokens.',
  },
];
