/**
 * Versionshinweise für Nutzer (Deutsch, verständlich formuliert). Die technische
 * `CHANGELOG.md` erzeugt semantic-release aus den Commits; diese Liste wird bei
 * jeder Änderung, die Nutzer bemerken, von Hand ergänzt – neueste Version oben.
 */

export const releaseNoteKinds = ['neu', 'verbessert', 'behoben'] as const;
export type ReleaseNoteKind = (typeof releaseNoteKinds)[number];

export interface ReleaseNote {
  version: string;
  /** Erscheinungsdatum (YYYY-MM-DD). */
  date: string;
  /** Kurze Überschrift der Version. */
  title: string;
  items: { kind: ReleaseNoteKind; text: string }[];
}

export const releaseNotes: ReleaseNote[] = [
  {
    version: '1.5.0',
    date: '2026-12-08',
    title: 'Doppelte Beiträge nur einmal',
    items: [
      {
        kind: 'neu',
        text: 'Steht derselbe Beitrag in mehreren Feeds, erscheint er in der Übersicht nur noch einmal. Liegen die Feeds in verschiedenen Kategorien, ist der Rahmen abwechselnd in deren Farben gestreift.',
      },
      {
        kind: 'neu',
        text: 'Gesehen, gelesen und ungelesen gelten für alle Kopien eines Beitrags gemeinsam – auch für Kopien, die erst später in einem anderen Feed auftauchen. Benachrichtigt wird nur einmal.',
      },
    ],
  },
  {
    version: '1.4.0',
    date: '2026-12-03',
    title: 'Doppelte Beiträge erkennen',
    items: [
      {
        kind: 'neu',
        text: 'Steht derselbe Beitrag (gleicher Titel) in mehreren Feeds, zeigt die Karte oben rechts ein Symbol mit der Anzahl. Fährt man mit der Maus darüber – mobil: antippen –, erscheint, in welchen Feeds er noch steht.',
      },
      {
        kind: 'behoben',
        text: 'Neue Versionen kommen jetzt auch in bereits offenen Tabs an, ohne den Browser zu schließen. Die Seite lädt dafür kurz neu – aber nie mitten im Lesen, sondern beim Wechsel der Ansicht oder wenn der Tab im Hintergrund ist.',
      },
    ],
  },
  {
    version: '1.3.0',
    date: '2026-12-02',
    title: 'Filter je Feed',
    items: [
      {
        kind: 'neu',
        text: 'Unter Verwaltung › Feeds › Bearbeiten lassen sich Filterregeln anlegen, z. B. „Titel beginnt mit Anzeige:“. Passende Einträge verschwinden aus der Übersicht, den Zählern und den Benachrichtigungen – auch bereits abgerufene.',
      },
      {
        kind: 'neu',
        text: 'Die neue Ansicht „Gefiltert“ in der Seitenleiste (mobil unter „Mehr“) zeigt alle ausgeblendeten Einträge. In der Suche sind sie als „gefiltert“ gekennzeichnet.',
      },
    ],
  },
  {
    version: '1.2.1',
    date: '2026-12-02',
    title: 'Keine Cookie-Hinweise mehr statt Artikeltext',
    items: [
      {
        kind: 'behoben',
        text: 'Manche Seiten (z. B. Golem) liefern statt des Artikels nur ihren Cookie-Zustimmungsdialog. Dieser Text erscheint nicht mehr als Artikel – stattdessen zeigt RSS Gucker den Anriss aus dem Feed. Bereits betroffene Einträge werden nach dem Update automatisch korrigiert.',
      },
    ],
  },
  {
    version: '1.2.0',
    date: '2026-12-01',
    title: 'Später lesen direkt auf der Karte',
    items: [
      {
        kind: 'neu',
        text: 'Jede Karte in Liste und Kacheln hat ein Lesezeichen: Ein Klick merkt den Artikel für „Später lesen“ vor, ohne ihn zu öffnen.',
      },
      {
        kind: 'neu',
        text: 'In der Seitenleiste steht bei „Später lesen“, wie viele Artikel vorgemerkt sind und wie viele davon noch ungelesen sind.',
      },
    ],
  },
  {
    version: '1.1.0',
    date: '2026-12-01',
    title: 'Was ist neu?',
    items: [
      {
        kind: 'neu',
        text: 'Nach einem Update zeigt RSS Gucker einmalig, was sich geändert hat.',
      },
      {
        kind: 'neu',
        text: 'Unter Verwaltung › Changelog stehen alle Versionen mit ihren Änderungen.',
      },
    ],
  },
  {
    version: '1.0.1',
    date: '2026-12-01',
    title: 'Bilder in den Kacheln',
    items: [
      {
        kind: 'behoben',
        text: 'Bilder erscheinen jetzt auch kurz nach dem Hinzufügen vieler Feeds – die neuesten Einträge zuerst und ohne Neuladen der Seite.',
      },
      {
        kind: 'verbessert',
        text: 'Fehlt das Bild aus dem Feed, wird das Vorschaubild der Artikelseite verwendet.',
      },
    ],
  },
  {
    version: '1.0.0',
    date: '2026-12-01',
    title: 'Version 1.0',
    items: [
      {
        kind: 'verbessert',
        text: 'Die Feed-Verwaltung und das Aktualisieren vieler Feeds sind deutlich schneller.',
      },
      {
        kind: 'verbessert',
        text: 'Die App lädt schneller; selten genutzte Seiten werden erst bei Bedarf geladen.',
      },
      {
        kind: 'verbessert',
        text: 'Bessere Lesbarkeit und Bedienung per Tastatur und Screenreader (WCAG 2.1 AA).',
      },
      {
        kind: 'neu',
        text: 'Hinweise bei Ladefehlern mit „Erneut versuchen“, Offline-Hinweis und Rückkehr zur Anmeldung, wenn die Sitzung abgelaufen ist.',
      },
      {
        kind: 'neu',
        text: 'Für Betreiber: Sicherung im laufenden Betrieb und Notfall-Zurücksetzen des Passworts.',
      },
    ],
  },
  {
    version: '0.7.0',
    date: '2026-12-01',
    title: 'Statistik',
    items: [
      {
        kind: 'neu',
        text: 'Statistikseite mit Leseverlauf, Ranglisten der Feeds, Wochen-Heatmap und Feed-Gesundheit.',
      },
      {
        kind: 'neu',
        text: 'In der Feed-Verwaltung zeigen Hinweise Fehlerquote und Feeds, die lange nichts Neues hatten.',
      },
    ],
  },
  {
    version: '0.6.0',
    date: '2026-12-01',
    title: 'Benachrichtigungen, Widget und App',
    items: [
      {
        kind: 'neu',
        text: 'Pushover-Benachrichtigungen für ausgewählte Feeds, Stichwörter und hohe KI-Relevanz.',
      },
      {
        kind: 'neu',
        text: 'Widget für den iPhone-Homebildschirm (Scriptable) mit der Zahl ungelesener Einträge.',
      },
      {
        kind: 'neu',
        text: 'RSS Gucker lässt sich als App installieren; mobile Navigation und Wischen im Artikel.',
      },
    ],
  },
  {
    version: '0.5.0',
    date: '2026-12-01',
    title: 'API und KI-Anbindung',
    items: [
      { kind: 'neu', text: 'Lesende REST-API mit Token und OpenAPI-Beschreibung.' },
      {
        kind: 'neu',
        text: 'MCP-Server, damit KI-Assistenten Feeds lesen und Einschätzungen zurückschreiben können.',
      },
      { kind: 'neu', text: 'KI-Relevanz und Zusammenfassungen erscheinen an den Einträgen.' },
    ],
  },
  {
    version: '0.4.0',
    date: '2026-12-01',
    title: 'Volltext, Bilder und Suche',
    items: [
      {
        kind: 'neu',
        text: 'Artikel werden im Volltext geladen; Bilder und Feed-Icons kommen aus dem eigenen Zwischenspeicher.',
      },
      { kind: 'neu', text: 'Volltextsuche mit Filtern und hervorgehobenen Treffern.' },
      {
        kind: 'neu',
        text: '„Später lesen“ und einstellbare Aufbewahrungsdauer für Einträge und Bilder.',
      },
    ],
  },
  {
    version: '0.3.0',
    date: '2026-12-01',
    title: 'Übersicht zum Lesen',
    items: [
      {
        kind: 'neu',
        text: 'Übersicht als Liste oder Kacheln, nach Datum oder Kategorie gruppiert.',
      },
      { kind: 'neu', text: 'Durchgescrollte Einträge gelten als gesehen; geöffnete als gelesen.' },
      { kind: 'neu', text: 'Artikel-Popup und Tastenkürzel.' },
    ],
  },
  {
    version: '0.2.0',
    date: '2026-12-01',
    title: 'Feeds und Nutzer',
    items: [
      { kind: 'neu', text: 'Anmeldung, mehrere Nutzer und Nutzerverwaltung für Admins.' },
      {
        kind: 'neu',
        text: 'Feeds und Kategorien verwalten; Feeds werden auf Webseiten automatisch gefunden.',
      },
      { kind: 'neu', text: 'RSS, Atom, RDF und JSON Feed werden regelmäßig abgerufen.' },
    ],
  },
  {
    version: '0.1.0',
    date: '2026-12-01',
    title: 'Erste Version',
    items: [{ kind: 'neu', text: 'Grundgerüst mit hellem und dunklem Design.' }],
  },
];

export const latestReleaseNotesVersion = releaseNotes[0]!.version;

/** Vergleicht zwei Versionen (x.y.z); negativ, wenn a älter ist. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Hinweise, die ein Nutzer noch nicht gesehen hat. Ohne gespeicherten Stand
 * (Nutzer aus der Zeit vor dieser Funktion) nur die neueste Version.
 */
export function unseenReleaseNotes(seen: string | null): ReleaseNote[] {
  if (seen === null) return releaseNotes.slice(0, 1);
  return releaseNotes.filter((n) => compareVersions(n.version, seen) > 0);
}

export const isKnownReleaseNotesVersion = (version: string) =>
  releaseNotes.some((n) => n.version === version);
