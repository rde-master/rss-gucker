# Architektur

Ein Container, ein Node.js-Prozess, durchgehend TypeScript.

```
Browser ──HTTPS──▶ Reverse Proxy ──HTTP──▶ Fastify (apps/server)
                                              ├─ /api/…    REST, JSON
                                              ├─ /mcp      MCP-Server (Phase 5)
                                              ├─ /         Web-App (apps/web/dist, SPA)
                                              └─ SQLite    /data/rss-gucker.db (WAL)
```

## Pakete

| Paket             | Aufgabe                                                     |
| ----------------- | ----------------------------------------------------------- |
| `apps/server`     | HTTP-Server, Datenbank, Migrationen, Scheduler, API und MCP |
| `apps/web`        | React-Oberfläche, wird gebaut und vom Server ausgeliefert   |
| `packages/shared` | Typen und Zod-Schemas, die Server und Web gemeinsam nutzen  |

## Datenmodell

| Tabelle            | Inhalt                                                                      |
| ------------------ | --------------------------------------------------------------------------- |
| `users`            | Konto, Rolle, Argon2id-Hash, Sperre, Fehlversuche                           |
| `sessions`         | SHA-256 des Sitzungstokens, Ablauf (gleitend)                               |
| `settings`         | Einstellungen pro Nutzer (Intervall, Thema, Darstellung, Fristen, Pushover) |
| `categories`       | Name, Farbe, Reihenfolge – pro Nutzer                                       |
| `feeds`            | Adresse, Kategorie, Intervall, Abrufstatus (ETag, Fehler, nächster Abruf)   |
| `entries`          | Einträge mit bereinigtem HTML, Text, Zustand; Dubletten-Hash je Feed        |
| `events`           | Rohereignisse für die Statistik (Anmeldungen, Abrufe, Änderungen)           |
| `stats_daily`      | Verdichtete Tageswerte für die Statistik (bleiben dauerhaft)                |
| `images`           | Zwischengespeicherte Bilder und Feed-Icons (Datei im Volume)                |
| `entry_tombstones` | Hash gelöschter Einträge je Feed (kein erneutes Auftauchen)                 |
| `entries_fts`      | FTS5-Index über Titel und Text (per Trigger aktuell)                        |
| `tokens`           | API- und Widget-Token (nur SHA-256)                                         |
| `ai_results`       | KI-Ergebnis je Eintrag (Zusammenfassung, Schlagwörter, Relevanz)            |
| `widgets`          | Widget-Konfigurationen für Scriptable                                       |
| `notifications`    | Verlauf gesendeter Pushover-Nachrichten                                     |

Feeds, Kategorien, Einträge und Einstellungen gehören immer genau einem Nutzer; jede Abfrage filtert nach dem angemeldeten Nutzer.

## Lesestatus

Jeder Eintrag hat genau einen Zustand: `unread` → `seen` (oben aus dem Bild gescrollt) → `read` (Popup geöffnet). „Als ungelesen markieren“ setzt zurück auf `unread`. Gesehen-Markierungen stufen gelesene Einträge nie zurück.

Die Übersicht lädt nur ungelesene Einträge und hält die geladene Liste bis zum nächsten Laden oder „Aktualisieren“ fest. Ein `IntersectionObserver` merkt sich, welche Karten sichtbar waren; verlässt eine solche Karte den Bildbereich nach oben, wird sie sofort ausgegraut und gesammelt (`SeenQueue`, gebündelt nach 1,5 s, beim Verlassen der Seite per `keepalive`) an `POST /api/entries/seen` gemeldet. „Alle als gelesen“ bezieht sich nur auf Einträge bis zur `snapshotId` der geladenen Liste – später eingetroffene bleiben ungelesen.

| Endpunkt                          | Zweck                                         |
| --------------------------------- | --------------------------------------------- |
| `GET /api/entries`                | Liste nach Zustand, Kategorie, Feed; Blättern |
| `GET /api/entries/counts`         | Ungelesene gesamt und je Kategorie            |
| `GET /api/entries/:id`            | Details mit bereinigtem HTML                  |
| `POST /api/entries/seen`          | Bis zu 500 IDs als gesehen                    |
| `POST /api/entries/:id/read`      | Gelesen (Popup)                               |
| `POST /api/entries/:id/unread`    | Als ungelesen markieren                       |
| `POST /api/entries/mark-all-read` | Alle / pro Kategorie bis `maxId`              |
| `POST /api/entries/:id/external`  | „Extern lesen“ für die Statistik              |

## Filterregeln

Filterregeln stehen als JSON in `feeds.filters` (Schema `feedFiltersSchema` in `packages/shared`). `matchesFilters()` (`feeds/filters.ts`) prüft Titel bzw. Titel und Anriss mit „beginnt mit“ oder „enthält“, ohne Groß-/Kleinschreibung. Das Ergebnis steht als Kennzeichen `entries.filtered`: `storeEntries()` setzt es beim Abruf, `applyFilters()` bewertet beim Speichern der Regeln alle Einträge des Feeds neu.

Gefilterte Einträge fehlen überall, wo Einträge gelistet oder gezählt werden (Lese-Ansichten, Zähler, „Alle als gelesen“, Benachrichtigungen, Widgets, API- und MCP-Listen). Ausnahmen: die Ansicht „Gefiltert“ (`GET /api/entries?filtered=true`), die Suche und selbst vorgemerkte Einträge unter „Später lesen“. Neue Abfragen über Einträge müssen `filtered = 0` berücksichtigen.

## Doppelte Beiträge

Als Duplikat gilt ein Eintrag, dessen Titel exakt so auch in einem anderen Feed desselben Nutzers steht (Index `entries_user_title_idx`). Es gibt keine eigene Spalte, alles wird bei der Abfrage berechnet (`entries/duplicates.ts`):

- **Nur einmal anzeigen:** `notHiddenDuplicate` blendet einen Eintrag aus, wenn ein anderer Feed einen ungefilterten Eintrag mit gleichem Titel und kleinerer ID hat. Sichtbar bleibt damit der zuerst gespeicherte Eintrag. Die Bedingung steht in den Listen (außer Feed-Ansicht, „Gefiltert“, „Später lesen“), in `countUnread`, `markAllRead`, im `Notifier` und in Widgets (außer Feed-Widgets). Wird der erste Eintrag gelöscht oder gefiltert, rückt automatisch der nächste nach.
- **Gemeinsamer Status:** `syncDuplicateState()` überträgt gesehen, gelesen und ungelesen auf alle Einträge eines Titels, der in mindestens zwei Feeds vorkommt. Neue Einträge übernehmen beim Speichern den Status des vorhandenen Beitrags (`inheritedState()`). Die Migration `0013_sync_duplicate_states.sql` hat bestehende Gruppen auf den weitesten Stand gebracht.
- **Anzeige:** `findDuplicates()` (`entries/service.ts`) liefert zu jedem Eintrag die anderen Feeds (je Feed der neueste) als `duplicates`. Die Karte zeigt sie über `DuplicatesBadge` (Popup als Portal, weil die Karte ihren Inhalt abschneidet). `borderStyle()` streift den Rahmen in den Farben aller beteiligten Kategorien.

## Volltext, Bilder und Aufbewahrung

Ein Hintergrund-Worker (`content/worker.ts`) verarbeitet neue Einträge: Er lädt die verlinkte Seite, zieht den Artikel mit Mozilla Readability heraus (jsdom ohne Skripte), bereinigt ihn mit DOMPurify und erzeugt mit Turndown eine Markdown-Fassung sowie reinen Text. Ist der Artikel zu kurz oder nicht ladbar, bleibt der Anriss aus dem Feed (`fulltext_status = fallback`). Dasselbe gilt für Cookie-Einwilligungsseiten, die manche Verlage ohne Cookies statt des Artikels ausliefern (z. B. Golem): `isConsentWall()` in `content/fulltext.ts` erkennt sie an der Adresse nach Umleitung (ganze Pfadsegmente bzw. Hostnamen-Teile wie `zustimmung` oder `consent`) oder an typischen Begriffen in kurzen Texten. Ihr Bild wird ebenfalls verworfen, weil es meist das Verlagslogo ist.

Das Eintragsbild stammt aus dem Feed (Enclosure, Media-Tags, erstes Bild im Inhalt), sonst aus `og:image`. Es wird über den abgesicherten HTTP-Client geladen, mit sharp auf höchstens 1200 px verkleinert, als WebP neu kodiert und unter `<DATA_DIR>/images/<nutzer>/` abgelegt. Feed-Icons (64 px PNG, auch aus `.ico`) holt der Worker wöchentlich. Ausgeliefert werden Bilder nur über `GET /api/images/:id` an ihren Besitzer; eingebettete Bilder im Artikeltext werden nicht angezeigt.

Reihenfolge im Worker: Zuerst speichert ein schneller Durchlauf die Bilder, deren Adresse schon im Feed steht (Spalte `image_tried`, damit Fehlschläge nicht wiederholt werden). Danach folgen die Volltexte. Beide Durchläufe arbeiten die neuesten Einträge zuerst ab. Die Eintragsliste im Browser bleibt bis zum Neuladen stehen. Für Einträge mit `imagePending` fragt sie deshalb alle 5 Sekunden `GET /api/entries/images?ids=…` ab und setzt neue Bilder an Ort und Stelle ein.

Der stündliche Bereinigungslauf (`retention/cleanup.ts`) löscht Einträge nach der Frist des Nutzers (Standard 30 Tage ab Abruf; „Später lesen“ bleibt) und legt für jeden ein Kennzeichen an. Bilder laufen nach ihrer eigenen Frist ab; verwaiste Dateien werden entfernt.

## Suche

`GET /api/search` nutzt FTS5 (`unicode61`, Akzente werden ignoriert). Die Eingabe wird in Wörter zerlegt, jedes als Präfix gesucht; FTS-Syntax aus der Eingabe wird nie ausgewertet. Filter: Kategorie, Feed, Zustand (inkl. „Später lesen“); Sortierung nach Relevanz (Titel zählt stärker) oder Datum.

## API und MCP-Server

Jeder Nutzer kann unter **Verwaltung › API & MCP** genau ein API-Token erzeugen (`rssg_api_…`). Es wird nur einmal angezeigt und nur als SHA-256 gespeichert; ein neues Token macht das alte ungültig.

- **REST-API** unter `/api/v1` (nur `Authorization: Bearer …`, keine Cookies). Lesend: Einträge (Filter Zustand, Kategorie, Feed, „Später lesen“, Zeitraum, `since`, `sinceId`; Sortierung nach Datum oder – zum Nachladen – aufsteigend nach ID; Blättern per Cursor), einzelner Eintrag, Suche, Feeds, Kategorien. Einträge kommen als JSON mit Text als Markdown und reinem Text, das bereinigte HTML mit `html=true`. Einziger Schreibzugriff: `PUT /api/v1/entries/{id}/ai`. Alle anderen Schreibversuche liefern 405. Die API verändert den Lesestatus nicht.
- **OpenAPI** unter `/api/v1/openapi.json`, erzeugt aus den Zod-Schemas (`v1/schemas.ts`, `z.toJSONSchema`); die App zeigt daraus eine Endpunkt-Übersicht.
- **MCP-Server** unter `/mcp` (Streamable HTTP, zustandslos, gleiches Token): `list_entries`, `get_entry`, `search_entries`, `list_feeds`, `list_categories`, `save_ai_result`.
- **KI-Ergebnisse** (`ai_results`): Zusammenfassung, Schlagwörter, Relevanz 0–100, Modell – eines je Eintrag, wird beim erneuten Ablegen ersetzt. Die Übersicht zeigt die Relevanz, das Popup das ganze Ergebnis.
- Ratenbegrenzung je Token (`API_RATE_LIMIT`, `MCP_RATE_LIMIT`, Standard 120/min); jeder Aufruf wird für die Statistik erfasst.

## Benachrichtigungen (Pushover)

Jeder Nutzer hinterlegt Nutzerschlüssel und App-Token (das App-Token wird zum Senden gebraucht und deshalb im Klartext gespeichert, aber nie an die Oberfläche zurückgegeben oder protokolliert). Auslöser:

- neue Einträge aus Feeds mit dem Schalter „Benachrichtigen“,
- Stichwörter (eines je Zeile) in Titel oder Anriss – über alle Feeds,
- optional eine KI-Relevanz ab einem Schwellwert, sobald ein KI-Ergebnis abgelegt wird.

Der `Notifier` sammelt Treffer je Nutzer und sendet nach jedem Abruflauf (bzw. spätestens nach einer Minute) eine gebündelte Nachricht; jeder Eintrag wird höchstens einmal gemeldet (`entries.notified_at`). Der Erstimport eines neuen Feeds löst nichts aus. Gesendete Nachrichten stehen in `notifications`.

## Widgets (Scriptable)

Widget-Konfigurationen (`widgets`) legen Filter (alle, Kategorie, Feed), Beschriftung, Größe und Farben fest. Die App erzeugt daraus ein fertiges Scriptable-Skript (`packages/shared/src/scriptable.ts`), das `GET /api/widget/{id}` mit dem Widget-Token abruft. Dieses Token gilt ausschließlich für den Zähler-Endpunkt; API-Token und Sitzungen gelten dort nicht. Das Skript wird in Tests mit nachgebildeten Scriptable-Klassen ausgeführt.

## PWA und mobile Ansicht

`vite-plugin-pwa` erzeugt Manifest und Service Worker. Der Service Worker hält nur die App-Hülle vor; `/api` und `/mcp` werden nie aus dem Cache beantwortet. Die Registrierung steckt im App-Bundle (`apps/web/src/lib/appUpdate.ts`, kein Inline-Skript, passend zur CSP).

**Neue Versionen in offenen Tabs:** Die offene Seite fragt alle fünf Minuten, bei der Rückkehr zum Tab und nach einem Verbindungsabbruch nach einer neuen `sw.js` (`registration.update()`). Ein neuer Service Worker übernimmt sofort (`skipWaiting`, `clientsClaim`), die Seite läuft aber mit dem alten Code weiter. Nach der Übernahme (`controllerchange`) lädt sie neu – nur zu einem unauffälligen Zeitpunkt: im Hintergrund, bis 15 Sekunden nach dem Öffnen oder der Rückkehr zum Tab oder beim Wechsel der Ansicht. Solange ein Dialog (z. B. das Artikel-Popup) offen ist oder in einem Eingabefeld Text steht, wird gewartet (`lib/updateScheduler.ts`). Ohne Service Worker (z. B. HTTP ohne TLS) vergleicht die Seite stattdessen die Version aus `/api/health`. Ein früherer Ansatz mit wartendem Worker und `SKIP_WAITING`-Nachricht war unzuverlässig (Nachricht wurde teils nicht verarbeitet).

## Statistik

Rohereignisse (`events`) werden stündlich für alle abgeschlossenen Tage zu Tageswerten in `stats_daily` verdichtet (`stats/rollup.ts`, je Tag nach lokaler Zeit, Nutzer, Kennzahl, Feed und optionaler Aufteilung wie Wochentag-Stunde, Ansicht oder Benachrichtigungs-Auslöser). Rohereignisse älter als 30 Tage werden danach gelöscht; die Tageswerte bleiben.

Damit die Lesequote nach dem Löschen alter Einträge stimmt, hält die Bereinigung (und das Löschen eines Feeds) vorher fest, wie die Einträge ausgegangen sind (`outcome.read/seen/unread` je Abruftag und Feed). `GET /api/stats` kombiniert verdichtete Tage, heutige Rohereignisse und vorhandene Einträge; `GET /api/stats/system` liefert Admins nur Summen über alle Nutzer, nie Inhalte.

## Ausgehende Abrufe

Alle Abrufe laufen über `apps/server/src/net/http-client.ts`. Der Client prüft Schema (nur http/https), IP-Literale und – beim Verbindungsaufbau – jede aufgelöste Adresse gegen die Richtlinie in `address-policy.ts` (nur öffentliches Unicast). Weiterleitungen folgt er selbst und prüft jede Station neu. Zeitlimit und Größenbegrenzung gelten für jeden Abruf.

## Anmeldung und CSRF

Die Sitzung steckt in einem HttpOnly-Cookie (`Secure`, `SameSite=Lax`); gespeichert wird nur ein Hash des Tokens. Ändernde Anfragen an `/api` brauchen den Header `X-Requested-With: rss-gucker` und dürfen nicht als `Sec-Fetch-Site: cross-site` markiert sein – fremde Seiten können so keine Aktionen auslösen.

## Kommandozeilenwerkzeuge

| Befehl                                   | Zweck                                                                                |
| ---------------------------------------- | ------------------------------------------------------------------------------------ |
| `node server/dist/cli/backup.js`         | Konsistente Online-Sicherung (SQLite-Backup-API) nach `/data/backups`                |
| `node server/dist/cli/reset-password.js` | Notfall: Passwort zurücksetzen und Konto entsperren (`RESET_USER`, `RESET_PASSWORD`) |

## Web-App: Laden und Fehler

Übersicht, Gesehen, Gelesen und Später lesen sind im Hauptpaket; Suche, Statistik, Verwaltung und „Mehr“ werden bei Bedarf nachgeladen, Bibliotheken liegen in eigenen, lange cachebaren Dateien. Fehlt nach einem Update eine nachgeladene Datei, lädt die Fehlerseite einmal neu. Ladefehler zeigen „Erneut versuchen“; eine abgelaufene Sitzung führt zur Anmeldung, ein nicht erreichbarer Server nicht.

Versionshinweise für Nutzer stehen auf Deutsch in `packages/shared/src/releaseNotes.ts`. Daraus entstehen die Seite **Verwaltung › Changelog** und das Popup „Was ist neu“. Welche Version ein Nutzer zuletzt gesehen hat, steht in `settings.release_notes_seen`; geschlossen wird das Popup über `POST /api/settings/release-notes-seen`. Neue Nutzer starten auf der neuesten Version. Bei Nutzern aus der Zeit vor dieser Funktion (`null`) zeigt das Popup nur die neueste Version.

## Start des Servers

1. Konfiguration aus Umgebungsvariablen lesen und prüfen (`src/config.ts`).
2. SQLite öffnen (WAL, Fremdschlüssel an).
3. Offene Migrationen ermitteln; bei vorhandenen Daten Sicherung anlegen; Migrationen ausführen.
4. Gibt es noch keinen Nutzer, den ersten Admin aus `ADMIN_USERNAME`/`ADMIN_PASSWORD` anlegen.
5. Fastify mit Sicherheits-Headern, API-Routen und Auslieferung der Web-App starten; Scheduler starten.

## Sicherheits-Header

`@fastify/helmet` setzt eine strenge Content-Security-Policy ohne Inline-Skripte, ohne fremde Quellen und ohne Einbettung in fremde Seiten (`frame-ancestors 'none'`).
