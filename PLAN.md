# RSS Gucker – Entwicklungsplan für Claude Code

Dieser Plan ist die verbindliche Vorgabe für die Entwicklung. Er enthält die Anforderungen, die Architektur, die Arbeitsregeln für Claude Code und die Phasen. In Phase 1 legt Claude Code daraus das Repo samt `CLAUDE.md` an.

---

## 1. Ziel

RSS Gucker ist ein selbst gehosteter RSS-Reader als Web-App. Er ruft Feeds regelmäßig ab, zeigt ungelesene Einträge in Listen- oder Kachelform, markiert Einträge beim Durchscrollen automatisch und stellt die Inhalte über eine API und einen MCP-Server für eine KI bereit.

## 2. Rahmenbedingungen

| Thema         | Festlegung                                                                                                                       |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Name          | RSS Gucker                                                                                                                       |
| Betrieb       | Ein Docker-Container, öffentlich im Internet erreichbar, steht in der DMZ hinter einem Reverse Proxy (HTTPS endet am Proxy)      |
| Datenbank     | SQLite im Container, Datei liegt in einem Volume                                                                                 |
| Repo          | Neues öffentliches GitHub-Repo, MIT-Lizenz                                                                                       |
| Deployment    | Image aus der GitHub Container Registry (GHCR), Stack-Datei (`compose.yaml`) im Repo, das Docker-Management zieht Updates selbst |
| Versionierung | SemVer automatisch aus Commit-Nachrichten (Conventional Commits)                                                                 |
| Freigabe      | Claude Code pusht, öffnet Pull Requests und merged sie nach grüner CI selbst nach `main` (Merge-Commit)                          |
| Sprache       | Oberfläche nur Deutsch                                                                                                           |
| Geräte        | Desktop-Ansicht hat Vorrang; mobile Ansicht als installierbare PWA                                                               |
| Entwicklung   | Claude Code auf dem code-server in einem LXC-Container                                                                           |

## 3. Technischer Stack

Ein Container, durchgehend TypeScript.

- **Laufzeit:** aktuelle Node.js-LTS, pnpm-Workspace mit `apps/server`, `apps/web`, `packages/shared`
- **Backend:** Fastify, Zod für Validierung, OpenAPI-Dokument wird aus den Schemas erzeugt
- **Datenbank:** SQLite über `better-sqlite3` im WAL-Modus, Drizzle ORM mit Migrationen, Volltextsuche mit FTS5
- **Feed-Abruf:** eigener Scheduler im Serverprozess, Feed-Parser für RSS 2.0, Atom und JSON Feed
- **Volltext:** Mozilla Readability mit jsdom, HTML wird mit DOMPurify bereinigt, Markdown-Fassung über Turndown
- **Bilder:** Download und Verkleinerung mit sharp, Ablage im Volume
- **Frontend:** React, Vite, TanStack Query, React Router, Tailwind CSS, Motion für Layout-Animationen, `vite-plugin-pwa`
- **MCP:** offizielles TypeScript-SDK, Streamable HTTP unter `/mcp` im selben Prozess
- **Tests:** Vitest (Unit und Integration), Playwright (End-to-End)
- **CI/CD:** GitHub Actions, semantic-release, Docker-Build nach GHCR

Claude Code prüft zu Beginn von Phase 1 die aktuellen Versionen der Bibliotheken und fragt nach, bevor es von dieser Liste abweicht.

## 4. Funktionale Anforderungen

### 4.1 Nutzer und Anmeldung

- Mehrere Nutzer, keine öffentliche Registrierung. Nur ein Admin legt Nutzer an, sperrt sie, setzt Passwörter zurück, ändert Rollen und löscht Nutzer samt ihrer Daten. Der letzte aktive Admin kann weder gesperrt, gelöscht noch herabgestuft werden.
- Jeder Nutzer kann sein eigenes Passwort ändern (mit Angabe des bisherigen).
- Der erste Admin entsteht beim ersten Start aus Umgebungsvariablen.
- Lokaler Login mit Benutzername und Passwort (Argon2id), Sitzung über ein sicheres HttpOnly-Cookie. Die Sitzung gilt 30 Tage und verlängert sich bei jeder Nutzung (per Umgebungsvariable einstellbar). Kein 2FA, kein SSO.
- Sperre nach mehreren Fehlversuchen: nach 5 Fehlversuchen 15 Minuten Sperre pro Konto, zusätzlich Ratenbegrenzung pro IP. Beide Werte sind per Umgebungsvariable einstellbar.
- Jeder Nutzer hat eigene Feeds, Kategorien, Einstellungen, Lesestatus, Tokens und Statistik. Nutzer sehen nichts voneinander.

### 4.2 Feeds und Kategorien

- Feeds anlegen, bearbeiten, pausieren, löschen. Bei Eingabe einer Website-Adresse sucht die App den Feed selbst (Link-Tags im HTML, übliche Pfade) und bietet Treffer zur Auswahl an.
- Jeder Feed gehört zu genau einer Kategorie. Keine Unterkategorien. Jeder neue Nutzer erhält automatisch die Kategorie „Allgemein“.
- Jede Kategorie hat einen Namen und eine Farbe. Einträge werden in der Übersicht mit der Farbe ihrer Kategorie umrandet.
- Abrufintervall pro Feed einstellbar. Ist keines gesetzt, gilt das globale Intervall des Nutzers (Standard 30 Minuten).
- Der Abruf nutzt ETag und Last-Modified, hat Zeitlimits und eine Größenbegrenzung und verlängert bei wiederholten Fehlern die Wartezeit. Fehlerstatus und letzter erfolgreicher Abruf sind in der Feed-Verwaltung sichtbar.
- Dubletten werden über GUID, ersatzweise über Link und Titel erkannt.
- **Filterregeln je Feed** (im Dialog „Feed bearbeiten“): Feld „Titel“ oder „Titel/Text“ (Titel oder Anriss), Art „beginnt mit“ oder „enthält“, ohne Beachtung der Groß-/Kleinschreibung; keine regulären Ausdrücke. Höchstens 50 Regeln je Feed. Treffer werden ausgeblendet: nicht in Übersicht, Gesehen, Gelesen, Zählern, „Alle als gelesen“, Benachrichtigungen, Widgets und den Listen von API und MCP. Sichtbar bleiben sie in der Ansicht „Gefiltert“, in der Suche (gekennzeichnet) und unter „Später lesen“, wenn man sie selbst vormerkt. Regeln gelten rückwirkend: Beim Speichern werden alle vorhandenen Einträge des Feeds neu bewertet. Aufbewahrung wie bei allen Einträgen.
- Nicht im Umfang: OPML, Feeds mit Zugangsdaten, Sonderbehandlung für YouTube, Podcasts oder Reddit.

### 4.3 Inhalte, Bilder, Aufbewahrung

- Nach dem Abruf versucht die App, den vollen Artikeltext von der Website zu laden. Gelingt das nicht, bleibt der Anrisstext aus dem Feed, und das Popup verweist auf den Link.
- Das Bild eines Eintrags stammt aus dem Feed (Enclosure, Media-Tags, erstes Bild im Inhalt), ersatzweise aus dem `og:image` der Seite.
- Bilder werden lokal zwischengespeichert, verkleinert und über die App ausgeliefert. Löschung nach einer einstellbaren Frist, Standard 30 Tage.
- Einträge werden nach einer einstellbaren Frist gelöscht, Standard 30 Tage ab Abruf. Einträge in „Später lesen“ sind von der Löschung ausgenommen.
- Von gelöschten Einträgen bleibt ein Kennzeichen (Hash der GUID) erhalten, damit sie beim nächsten Abruf nicht erneut erscheinen.
- Das Feed-Icon (Favicon) wird ebenfalls zwischengespeichert.

### 4.4 Lesestatus

Drei Zustände pro Eintrag und Nutzer:

| Zustand   | Auslöser                                                 |
| --------- | -------------------------------------------------------- |
| ungelesen | neu abgerufen                                            |
| gesehen   | Eintrag war sichtbar und ist oben aus dem Bild gescrollt |
| gelesen   | Popup wurde geöffnet                                     |

- Beim Durchscrollen wird ein Eintrag sofort ausgegraut und im Hintergrund als gesehen gespeichert (gebündelte Anfragen). Er bleibt bis zum nächsten Laden oder Aktualisieren der Übersicht stehen und verschwindet dann.
- Am Ende der Übersicht steht eine Bildschirmhöhe Platz, damit auch die letzten Einträge herausgescrollt werden können. Ist alles gesehen, erscheint der Hinweis „Du bist auf dem neuesten Stand“ (auch bei leerer Übersicht).
- „Alle als gelesen markieren“ gibt es für die ganze Übersicht und pro Kategorie, jeweils mit Rückfrage.
- Im Popup gibt es einen Button „Als ungelesen markieren“.

### 4.5 Ansichten

- **Übersicht:** nur ungelesene Einträge, neueste zuerst.
  - Umschalter Darstellung: Liste oder Kachel.
  - Umschalter Gruppierung: alles gemischt nach Datum oder nach Kategorie gruppiert. Beim Umschalten fliegen die Karten animiert an ihren neuen Platz.
  - Beide Einstellungen werden pro Nutzer serverseitig gespeichert.
  - Einträge ohne Bild erhalten ein eigenes Layout mit Text und Feed-Icon.
  - **Doppelte Beiträge:** Ein Beitrag mit genau gleichem Titel in mehreren Feeds erscheint nur einmal, und zwar als der zuerst abgerufene Eintrag. Das gilt für Übersicht, Gesehen, Gelesen, Kategorien, Zähler, „Alle als gelesen“, Widgets (außer Feed-Widgets) und Benachrichtigungen. Gesehen, gelesen und ungelesen wirken auf alle Kopien; später abgerufene Kopien übernehmen den Status. Die Karte zeigt oben rechts ein Symbol mit der Anzahl der Feeds, bei Hover (mobil per Antippen) ein Popup mit diesen Feeds. Liegen die Feeds in verschiedenen Kategorien, ist der Rahmen abwechselnd in deren Farben gestreift. In der Ansicht eines einzelnen Feeds, unter „Gefiltert“, „Später lesen“, in der Suche sowie in API und MCP erscheint jeder Eintrag einzeln. Wiederholungen im selben Feed zählen nicht als Duplikat.
- **Gesehen:** durchgescrollte Einträge.
- **Gelesen:** geöffnete Einträge.
- **Später lesen:** vorgemerkte Einträge.
- **Gefiltert:** durch Filterregeln ausgeblendete Einträge (siehe 4.2), mit Anzahl in der Seitenleiste; mobil über „Mehr“.
- **Suche:** Volltextsuche über alle vorhandenen Einträge des Nutzers, filterbar nach Kategorie, Feed und Zustand.
- **Statistik:** siehe 4.10.
- **Verwaltung:** Feeds, Kategorien, Einstellungen, Tokens, Widgets, Changelog; für Admins zusätzlich Nutzer und Systemstatus.
- **Changelog und „Was ist neu“:** Deutsche, nutzerverständliche Versionshinweise (`packages/shared/src/releaseNotes.ts`, von Hand gepflegt; die technische `CHANGELOG.md` bleibt daneben bestehen). Die Seite „Changelog“ zeigt alle Versionen. Nach einem Update erscheint einmal pro Nutzer ein Popup mit den noch nicht gesehenen Hinweisen; der Stand wird serverseitig gespeichert. Neue Nutzer sehen das Popup nicht.

### 4.6 Popup

- Öffnet sich mittig über der Übersicht. Oben das Bild, darunter Titel, Text und die Angaben Quelle, Datum, Autor und Kategorie.
- Sind KI-Ergebnisse vorhanden, erscheinen Zusammenfassung, Tags und Relevanz in einem eigenen Bereich.
- Buttons: „Extern lesen“ (öffnet in neuem Tab), „Später lesen“, „Als ungelesen markieren“, Schließen.
- Vor und Zurück zum Nachbareintrag über Schaltflächen, Pfeiltasten und Wischen.

### 4.7 Tastaturkürzel

| Taste            | Aktion                        |
| ---------------- | ----------------------------- |
| `j` / `k`        | nächster / vorheriger Eintrag |
| `Enter` oder `o` | Popup öffnen                  |
| `Esc`            | Popup schließen               |
| `←` / `→`        | im Popup zurück / vor         |
| `v`              | extern lesen                  |
| `s`              | später lesen                  |
| `u`              | als ungelesen markieren       |
| `g`              | Gruppierung umschalten        |
| `l`              | Liste / Kachel umschalten     |
| `/`              | Suche                         |
| `r`              | Übersicht aktualisieren       |
| `?`              | Kürzelübersicht               |

### 4.8 Darstellung

- Hell, Dunkel und Auto (folgt dem System). Die Wahl wird pro Nutzer gespeichert.
- Desktop zuerst gestalten, danach die mobile Ansicht. PWA mit Manifest, Icons und Service Worker für die App-Hülle; Inhalte werden nicht offline vorgehalten.

### 4.9 Benachrichtigungen (Pushover)

- Jeder Nutzer hinterlegt seine Pushover-Zugangsdaten in den Einstellungen; ein Testbutton prüft sie.
- Auslöser: Schalter „Benachrichtigen“ pro Feed sowie eine Stichwortliste, die über alle Feeds des Nutzers gilt.
- Optional und abschaltbar: Benachrichtigung, wenn die KI-Relevanz eines Eintrags einen einstellbaren Schwellwert erreicht.
- Mehrere Treffer aus einem Abruflauf werden zu einer Nachricht gebündelt.

### 4.10 Statistik

Alle Vorgänge fließen in die Statistik ein. Damit die Zahlen die Löschung der Einträge überdauern, werden Ereignisse in einer eigenen Tabelle erfasst und täglich zu Tageswerten verdichtet.

Erfasst wird:

- Einträge: abgerufen, gesehen, gelesen, als ungelesen markiert, später gelesen, extern geöffnet, gelöscht
- Feeds: Abrufe, Dauer, Fehler, neue Einträge pro Abruf, Erfolgsquote beim Volltext
- Bilder: Anzahl und Speicherbedarf des Zwischenspeichers
- Nutzung: Anmeldungen, Suchanfragen, Nutzung der Ansichten
- Schnittstellen: API-Aufrufe, MCP-Aufrufe, Widget-Aufrufe, gespeicherte KI-Ergebnisse
- Benachrichtigungen: gesendet, nach Auslöser

Die Statistikseite zeigt, jeweils mit wählbarem Zeitraum:

- Kennzahlen: ungelesen aktuell, neue Einträge, Lesequote (gelesen gegenüber gesehen gegenüber nie angesehen)
- Verlauf pro Tag: abgerufen, gesehen, gelesen
- Rangliste der Feeds und Kategorien nach Menge und nach Lesequote
- Leseverhalten nach Wochentag und Uhrzeit
- Feed-Gesundheit: Fehlerquote, letzter Erfolg, Feeds ohne neue Einträge
- Schnittstellen- und Benachrichtigungszahlen

Admins sehen zusätzlich systemweite Werte (Datenbankgröße, Bildspeicher, Abrufläufe, Nutzerzahl), aber keine Inhalte anderer Nutzer.

### 4.11 API

- REST unter `/api/v1`, JSON, Anmeldung per Bearer-Token. Jeder Nutzer hat genau ein API-Token; es wird nur einmal angezeigt, gehasht gespeichert und kann neu erzeugt werden.
- Lesend: Einträge (Filter nach Zustand, Kategorie, Feed, Zeitraum, „seit ID/Zeitpunkt“, mit Blättern), einzelner Eintrag, Suche, Feeds, Kategorien.
- Einziger schreibender Endpunkt: KI-Ergebnis zu einem Eintrag ablegen (`PUT /api/v1/entries/{id}/ai`) mit Zusammenfassung, Tags, Relevanz (0 bis 100) und Modellname.
- Inhaltsformat: JSON mit Metadaten, dazu der Text als Markdown und als reiner Text. Das bereinigte HTML gibt es auf Wunsch per Parameter.
- Die API verändert den Lesestatus nicht. Feeds anlegen ist per API nicht möglich.
- OpenAPI-Dokument und eine Dokumentationsseite in der App.

### 4.12 MCP-Server

- Endpunkt `/mcp` (Streamable HTTP), Anmeldung mit demselben API-Token.
- Werkzeuge: `list_entries`, `get_entry`, `search_entries`, `list_feeds`, `list_categories`, `save_ai_result`.
- Gleiche Rechte wie die API: lesen und KI-Ergebnisse ablegen, sonst nichts.

### 4.13 Scriptable-Widgets

- Das Widget zeigt die Anzahl ungelesener Einträge.
- Widget-Editor in der App: Filter (alle, eine Kategorie oder ein Feed), Farben, Beschriftung, Widget-Größe, Live-Vorschau.
- Die App erzeugt das fertige Scriptable-Skript mit Kopier-Button.
- Eigenes Widget-Token pro Nutzer, das ausschließlich den Zähler-Endpunkt lesen darf.

## 5. Datenmodell (Überblick)

| Tabelle            | Inhalt                                                                                                                                         |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`            | Konto, Rolle, Passwort-Hash, Sperrstatus                                                                                                       |
| `sessions`         | Anmeldesitzungen                                                                                                                               |
| `settings`         | Einstellungen pro Nutzer (Intervall, Fristen, Darstellung, Gruppierung, Thema, Pushover, Stichworte)                                           |
| `categories`       | Name, Farbe, Reihenfolge, Nutzer                                                                                                               |
| `feeds`            | Adresse, Titel, Kategorie, Intervall, Benachrichtigen-Schalter, Abrufstatus, Icon, Filterregeln (JSON)                                         |
| `entries`          | Titel, Link, Autor, Datum, Anriss, Volltext (HTML, Markdown, Text), Bildverweis, Zustand, Später-lesen- und Gefiltert-Kennzeichen, Zeitstempel |
| `entries_fts`      | FTS5-Index über Titel und Text                                                                                                                 |
| `entry_tombstones` | Hashes gelöschter Einträge                                                                                                                     |
| `images`           | Datei, Größe, Abrufdatum                                                                                                                       |
| `ai_results`       | Zusammenfassung, Tags, Relevanz, Modell, Zeitpunkt                                                                                             |
| `tokens`           | API-Token und Widget-Token (gehasht)                                                                                                           |
| `widgets`          | gespeicherte Widget-Konfigurationen                                                                                                            |
| `events`           | Rohereignisse für die Statistik                                                                                                                |
| `stats_daily`      | verdichtete Tageswerte                                                                                                                         |
| `notifications`    | gesendete Benachrichtigungen                                                                                                                   |

Feeds und Einträge gehören immer genau einem Nutzer. Jede Abfrage filtert nach dem Nutzer.

## 6. Sicherheit

Die App steht öffentlich im Internet und in der DMZ, deshalb sind diese Punkte Pflicht:

- **Schutz vor SSRF:** Jeder ausgehende Abruf (Feed, Feed-Suche, Volltext, Bild) löst die Zieladresse auf und verweigert private, lokale und Link-Local-Adressen, auch nach Weiterleitungen. Nur `http` und `https`, mit Zeitlimit und Größenbegrenzung.
- Fremdes HTML wird vor dem Speichern bereinigt; eine strenge Content-Security-Policy verhindert Skripte aus Inhalten.
- Bilder kommen nur aus dem eigenen Zwischenspeicher, nie direkt von der Quelle.
- Cookies mit `Secure`, `HttpOnly`, `SameSite=Lax`; Schutz vor CSRF bei allen ändernden Anfragen.
- Ratenbegrenzung für Login, API, MCP und Widget-Endpunkt.
- Tokens und Passwörter werden nur gehasht gespeichert und nie protokolliert.
- Der Container läuft ohne Root-Rechte, mit schreibgeschütztem Dateisystem außerhalb des Daten-Volumes.
- Die App vertraut Proxy-Headern nur vom konfigurierten Reverse Proxy.
- Keine Geheimnisse im Repo; Konfiguration über Umgebungsvariablen, dokumentiert in `.env.example`.

## 7. Repo, Versionierung, Deployment

- **Branches:** `main` ist geschützt. Claude Code arbeitet auf `dev` oder Feature-Branches, öffnet Pull Requests nach `main` und merged sie nach grüner CI selbst (Merge-Commit).
- **Commits:** Conventional Commits (`feat:`, `fix:`, `feat!:` usw.), auf Englisch.
- **Release:** Nach dem Merge in `main` ermittelt semantic-release die Version, setzt das Tag, schreibt `CHANGELOG.md` und erstellt das GitHub-Release.
- **Image:** GitHub Actions baut das Image und veröffentlicht es in GHCR mit den Tags `X.Y.Z`, `X.Y`, `X` und `latest`. Vom Branch `dev` entsteht zusätzlich das Tag `dev` zum Testen.
- **Stack:** `compose.yaml` im Repo, ein Dienst, ein Volume `/data` (Datenbank und Bilder), Healthcheck auf `/api/health`.
- **Betrieb:** Das Docker-Management zieht Stack und Image selbst. Datenbankmigrationen laufen beim Start automatisch; vor jeder Migration wird eine Sicherungskopie der Datenbankdatei im Volume angelegt.

## 8. Arbeitsregeln für Claude Code (Inhalt der `CLAUDE.md`)

Diese Regeln übernimmt Claude Code in Phase 1 in die `CLAUDE.md` und ergänzt sie um Befehle und Projektstruktur.

1. **Nachfragen statt annehmen.** Bei jeder Unklarheit, jedem Widerspruch zum Plan und jeder Entscheidung, die der Plan nicht abdeckt, erst fragen und dann weiterarbeiten.
2. **Der Plan gilt.** `PLAN.md` ist die Vorgabe. Änderungen am Umfang nur nach Rückfrage; danach wird `PLAN.md` angepasst.
3. **Phasenweise arbeiten.** Immer nur eine Phase. Am Ende jeder Phase steht ein lauffähiger Stand, die Abnahmekriterien sind erfüllt, und Claude Code meldet sich mit einer kurzen Zusammenfassung und wartet auf die Freigabe für die nächste Phase.
4. **Nie direkt auf `main`.** Arbeit auf `dev` oder Feature-Branches, Pull Request nach `main`; nach grüner CI merged Claude Code selbst per Merge-Commit und prüft den Release-Lauf. Kein Force-Push auf geteilte Branches.
5. **Commits** klein, thematisch sauber und als Conventional Commits, weil daraus die Version entsteht.
6. **Tests gehören zur Arbeit.** Neue Logik bekommt Tests. Vor jedem Push laufen Lint, Typprüfung und Tests grün. Fehlschlagende Tests werden behoben, nicht abgeschaltet.
7. **Sprache:** Oberfläche und Dokumentation auf Deutsch; Code, Bezeichner und Commits auf Englisch.
8. **Sicherheit vor Bequemlichkeit.** Die Punkte aus Abschnitt 6 dürfen nicht umgangen werden. Jeder ausgehende Abruf läuft über den zentralen, abgesicherten HTTP-Client.
9. **Datenbank:** Änderungen nur über Migrationen. Jede Abfrage ist auf den Nutzer eingeschränkt.
10. **Keine Geheimnisse** im Repo, in Logs oder in Testdaten.
11. **Abhängigkeiten** sparsam einsetzen; neue größere Bibliotheken vorher nennen.
12. **Dokumentation mitführen:** `README.md`, `.env.example`, `CHANGELOG.md` (automatisch) und `docs/` bleiben aktuell.
13. **Oberfläche prüfen:** Änderungen an der Oberfläche im Browser ansehen, hell und dunkel, Desktop und mobil.

## 9. Phasen

Jede Phase endet mit einem lauffähigen Stand und einem gemergten Pull Request; die nächste Phase beginnt nach Freigabe durch den Besitzer.

### Phase 1 – Repo und Grundgerüst

- Voraussetzungen klären: Zugriff auf GitHub (Repo anlegen oder vorhandenes nutzen), Name des Repos, Rechte für GHCR.
- Repo-Struktur als pnpm-Workspace, `CLAUDE.md` (aus Abschnitt 8), `PLAN.md`, `README.md`, `LICENSE` (MIT), `.gitignore`, `.editorconfig`, `.env.example`, `docs/`.
- Lint, Formatierung, Typprüfung, Vitest und Playwright einrichten.
- Dockerfile (mehrstufig, ohne Root), `compose.yaml`, Healthcheck.
- GitHub Actions: Prüfungen für Pull Requests, semantic-release, Image-Build nach GHCR.
- Grundgerüst: Server mit `/api/health`, leere Web-App mit Layout und Themenumschalter, Datenbankanbindung mit erster Migration.

**Abnahme:** Der Container startet aus dem GHCR-Image, die Startseite lädt, die CI ist grün, der erste Release-Lauf erzeugt eine Version.

### Phase 2 – Nutzer, Feeds, Abruf

- Login, Sitzungen, Sperre nach Fehlversuchen, erster Admin, Nutzerverwaltung.
- Kategorien mit Farbe, Feeds mit Kategorie und Intervall, automatische Feed-Suche.
- Abgesicherter HTTP-Client (Abschnitt 6), Scheduler, Parser, Dublettenerkennung, Fehlerbehandlung.
- Ereigniserfassung für die Statistik ab jetzt bei jedem Vorgang.
- Einfache Liste der Einträge zur Kontrolle.

**Abnahme:** Feeds lassen sich anlegen und werden nach Intervall abgerufen; ein zweiter Nutzer sieht nichts vom ersten; private Adressen werden abgelehnt.

### Phase 3 – Übersicht, Lesestatus, Popup

- Übersicht mit Liste und Kachel, Layout für Einträge ohne Bild, Kategoriefarbe als Rahmen.
- Umschalter Gruppierung mit Animation; Einstellungen serverseitig gespeichert.
- Gesehen-Erkennung beim Scrollen, Ausgrauen, Ansichten „Gesehen“ und „Gelesen“.
- Popup mit Navigation, „Extern lesen“, „Als ungelesen markieren“, „Alle als gelesen markieren“.
- Tastaturkürzel, heller und dunkler Modus.

**Abnahme:** Durchscrollen graut Einträge aus und entfernt sie nach dem Neuladen; das Popup setzt den Zustand auf gelesen; End-to-End-Tests decken diese Abläufe ab.

### Phase 4 – Volltext, Bilder, Aufbewahrung, Suche, Später lesen

- Volltext nachladen mit Rückfall auf den Anriss, Bereinigung, Markdown-Fassung.
- Bildspeicher mit Verkleinerung und Löschfrist, Feed-Icons.
- Aufbewahrungsfristen mit Bereinigungslauf und Kennzeichen für gelöschte Einträge.
- Volltextsuche mit Filtern, „Später lesen“ samt Ansicht.

**Abnahme:** Bilder kommen aus dem eigenen Speicher; die Bereinigung löscht nach Frist und verschont „Später lesen“; gelöschte Einträge tauchen nicht wieder auf.

### Phase 5 – API, MCP, KI-Ergebnisse

- API-Token, lesende Endpunkte, OpenAPI-Dokument, Dokumentationsseite.
- Endpunkt für KI-Ergebnisse, Anzeige im Popup und als Kennzeichen in der Übersicht.
- MCP-Server mit den Werkzeugen aus 4.12.

**Abnahme:** Ein Abruf mit Token liefert Einträge als Markdown; ein KI-Ergebnis erscheint im Popup; der MCP-Server lässt sich in einem MCP-Client einbinden; andere Schreibzugriffe werden abgelehnt.

### Phase 6 – Pushover, Widgets, PWA

- Pushover mit Feed-Schalter, Stichwortliste, Bündelung, optionalem Relevanz-Schwellwert.
- Widget-Token, Zähler-Endpunkt, Widget-Editor mit Vorschau und Kopier-Button.
- Mobile Ansicht, PWA-Manifest, Icons, Service Worker, Wischgesten im Popup.

**Abnahme:** Eine Testnachricht kommt an; das erzeugte Skript zeigt in Scriptable die richtige Zahl; die App lässt sich auf dem iPhone installieren.

### Phase 7 – Statistik

- Tägliche Verdichtung der Ereignisse, Statistikseite nach 4.10, Systemwerte für Admins.
- Feed-Gesundheit in der Feed-Verwaltung.

**Abnahme:** Die Zahlen stimmen mit Testdaten überein und bleiben nach der Löschung alter Einträge erhalten.

### Phase 8 – Härtung und Version 1.0

- Sicherheitsdurchsicht gegen Abschnitt 6, Abhängigkeitsprüfung in der CI.
- Lasttest mit 50 Feeds und mehreren Nutzern, Optimierung langsamer Abfragen.
- Barrierefreiheit der Kernabläufe, Fehler- und Leerzustände.
- Betriebsdokumentation: Installation, Reverse Proxy, Sicherung und Wiederherstellung, Aktualisierung.
- Release 1.0.0.

**Abnahme:** Alle Tests grün, Dokumentation vollständig, Version 1.0.0 läuft in der DMZ.

## 10. Tests

- **Unit:** Parser, Dublettenerkennung, SSRF-Prüfung, Zustandslogik, Aufbewahrung, Statistikverdichtung, Auslöser für Benachrichtigungen.
- **Integration:** API- und MCP-Endpunkte gegen eine Testdatenbank, Nutzertrennung, Tokenrechte, Feed-Abruf gegen einen lokalen Testserver mit Beispiel-Feeds.
- **End-to-End:** Login, Feed anlegen, Scrollen und Ausgrauen, Popup, Gruppierung umschalten, Suche, Später lesen, Widget-Editor.
- Alle Tests laufen in GitHub Actions bei jedem Pull Request.

## 11. Nicht im Umfang

OPML, Feeds mit Zugangsdaten, YouTube/Podcast/Reddit-Sonderfälle, 2FA und SSO, weitere Sprachen, native Apps, Offline-Lesen, Schreibzugriffe per API außer KI-Ergebnissen.
