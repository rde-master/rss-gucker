# CLAUDE.md – RSS Gucker

Selbst gehosteter RSS-Reader (Web-App, API, MCP-Server) in einem Docker-Container.
**`PLAN.md` ist die verbindliche Vorgabe.** Diese Datei enthält die Arbeitsregeln, Befehle und die Struktur.

## Arbeitsregeln

1. **Nachfragen statt annehmen.** Bei jeder Unklarheit, jedem Widerspruch zum Plan und jeder Entscheidung, die der Plan nicht abdeckt, erst fragen und dann weiterarbeiten.
2. **Der Plan gilt.** `PLAN.md` ist die Vorgabe. Änderungen am Umfang nur nach Rückfrage; danach wird `PLAN.md` angepasst.
3. **Phasenweise arbeiten.** Immer nur eine Phase. Am Ende jeder Phase steht ein lauffähiger Stand, die Abnahmekriterien sind erfüllt, und Claude Code meldet sich mit einer kurzen Zusammenfassung und wartet auf die Freigabe für die nächste Phase.
4. **Nie direkt auf `main`.** Arbeit auf `dev` oder Feature-Branches, Pull Request nach `main`; nach grüner CI selbst mergen (`gh pr merge <n> --merge`, kein Squash) und den Release-Lauf prüfen. Kein Force-Push auf geteilte Branches.
5. **Commits** klein, thematisch sauber und als Conventional Commits, weil daraus die Version entsteht.
6. **Tests gehören zur Arbeit.** Neue Logik bekommt Tests. Vor jedem Push laufen Lint, Typprüfung und Tests grün (`pnpm check`). Fehlschlagende Tests werden behoben, nicht abgeschaltet.
7. **Sprache:** Oberfläche und Dokumentation auf Deutsch; Code, Bezeichner und Commits auf Englisch.
8. **Sicherheit vor Bequemlichkeit.** Die Punkte aus `PLAN.md` Abschnitt 6 dürfen nicht umgangen werden. Jeder ausgehende Abruf läuft über den zentralen, abgesicherten HTTP-Client.
9. **Datenbank:** Änderungen nur über Migrationen. Jede Abfrage ist auf den Nutzer eingeschränkt.
10. **Keine Geheimnisse** im Repo, in Logs oder in Testdaten.
11. **Abhängigkeiten** sparsam einsetzen; neue größere Bibliotheken vorher nennen.
12. **Dokumentation mitführen:** `README.md`, `.env.example`, `CHANGELOG.md` (automatisch) und `docs/` bleiben aktuell.
13. **Oberfläche prüfen:** Änderungen an der Oberfläche im Browser ansehen, hell und dunkel, Desktop und mobil.

## Befehle

| Befehl                               | Zweck                                                        |
| ------------------------------------ | ------------------------------------------------------------ |
| `pnpm install`                       | Abhängigkeiten installieren                                  |
| `pnpm dev`                           | Server (Port 3000, tsx watch) und Vite (Port 5173) starten   |
| `pnpm check`                         | Lint, Formatprüfung, Typprüfung, Unit-Tests – vor jedem Push |
| `pnpm build`                         | Alle Pakete bauen (`shared` → `server` und `web`)            |
| `pnpm test` / `pnpm test:watch`      | Vitest (Unit und Integration)                                |
| `pnpm test:e2e`                      | Playwright gegen `test/e2e-server.ts` (vorher `pnpm build`)  |
| `pnpm format`                        | Prettier schreiben                                           |
| `pnpm db:generate --name <name>`     | Migration aus `apps/server/src/db/schema.ts` erzeugen        |
| `docker build -t rss-gucker:local .` | Image lokal bauen                                            |

## Struktur

```
apps/server     Fastify-Server: API, später MCP, Scheduler; liefert die Web-App aus
  src/config.ts   Umgebungsvariablen (Zod)
  src/db/         SQLite (better-sqlite3, WAL), Drizzle-Schema, Migrationen mit Sicherung
  src/routes/     HTTP-Routen
  drizzle/        Generierte Migrationen (nie von Hand ändern, nur neue erzeugen)
  test/           Integrationstests (Fastify inject, temporäre Datenbank)
apps/web        React + Vite + Tailwind + React Router + TanStack Query
  e2e/            Playwright-Tests
packages/shared Gemeinsame Typen und Zod-Schemas für Server und Web
docs/           Dokumentation (Deutsch)
```

## Technische Hinweise

- **Node 26, pnpm 12.** Corepack ist in Node 26 nicht mehr enthalten; pnpm wird global installiert.
- **TypeScript 6.0**, nicht 7: `typescript-eslint` unterstützt nur `<6.1` (Stand 2026-12-01). Wechsel auf TS 7, sobald typescript-eslint es unterstützt – vorher Besitzer fragen.
- **Paket `shared` ohne Build im Entwicklungsbetrieb:** Die Export-Bedingung `@rss-gucker/source` zeigt auf `src/`. tsc, Vite, Vitest und tsx nutzen sie; Node in Produktion nutzt `dist/`.
- **Install-Skripte** sind in pnpm 12 standardmäßig gesperrt. Freigaben stehen in `pnpm-workspace.yaml` unter `allowBuilds`.
- **Migrationen** laufen beim Start. Sind Migrationen offen und enthält die Datenbank Tabellen, wird vorher `/data/backups/rss-gucker-<zeit>-vor-migration.db` angelegt.
- **Sicherheits-Header** über `@fastify/helmet` mit strenger CSP (keine Inline-Skripte). Das Thema-Skript vor dem Rendern liegt deshalb als Datei in `apps/web/public/theme-init.js`.
- **Proxy:** `TRUST_PROXY` nimmt IPs/CIDR des Reverse Proxys; leer = keinen `X-Forwarded-*`-Headern vertrauen.
- **Ausgehende Abrufe** nur über `HttpClient` (`apps/server/src/net/http-client.ts`). Tests erlauben `127.0.0.1` über eine eigene `AddressPolicy` (`test/helpers.ts`); in der App gibt es dafür bewusst keinen Schalter.
- **CSRF:** Ändernde `/api`-Anfragen brauchen `X-Requested-With: rss-gucker` (der Web-Client setzt ihn in `apps/web/src/lib/api.ts`).
- **Drizzle-Falle:** In `sql`-Unterabfragen setzt Drizzle keine Tabellennamen vor Spalten (`${feeds.userId}` → `"user_id"`). Korrelierte Unterabfragen deshalb voll qualifiziert als Text schreiben (`"feeds"."user_id" = "users"."id"`) und mit mehreren Datensätzen testen.
- **Fehler** an die Oberfläche als `AppError` (deutsche Meldung + Code); Eingaben mit `parse(schema, …)` aus `lib/validate.ts`. Gemeinsame Schemas liegen in `packages/shared/src/api.ts`.
- **Gesehen-Erkennung** (`apps/web/src/components/entries/EntryList.tsx`): Nur Karten zählen, die sichtbar waren und den Bildbereich nach oben verlassen. Ausgehängte Karten (Neuladen, Umgruppieren) melden Position 0 und werden deshalb ignoriert. E2E-Tests dürfen nicht unbeabsichtigt scrollen – Playwright scrollt zu Klickzielen, und das markiert zu Recht Einträge als gesehen.
- **Bilder** nur aus dem eigenen Zwischenspeicher (`ImageStore`, `GET /api/images/:id`, CSP `img-src 'self'`). Eingebettete Medien im Artikeltext entfernt das Popup; Turndown lässt sie in Markdown weg (eigene Regel – `remove()` greift bei `img` nicht).
- **Volltext/Bilder/Icons** verarbeitet der `ContentWorker` im Hintergrund (startet mit dem Scheduler). Tests rufen `processEntries()`/`processIcons()` direkt auf.
- **FTS5**: virtuelle Tabelle und Trigger stehen in einer eigenen Migration (`drizzle/0003_entries_fts.sql`, mit `drizzle-kit generate --custom` angelegt); Drizzle kennt sie nicht, Abfragen über `database.sqlite`.
- **Aufbewahrung**: Löschen immer über `runCleanup()` – sonst fehlen die Kennzeichen in `entry_tombstones` und gelöschte Einträge tauchen wieder auf.
- **Öffentliche API** (`apps/server/src/v1`): nur Bearer-Token (kein Cookie, daher vom CSRF-Hook ausgenommen). Neue Endpunkte immer mit Zod-Schema in `v1/schemas.ts` anlegen und in `v1/openapi.ts` eintragen; Schreibzugriffe außer KI-Ergebnissen bleiben verboten (Catch-all 405).
- **MCP** (`apps/server/src/mcp`): zustandslos, ein `McpServer` je Anfrage; Werkzeuge nutzen dieselben Dienste wie die API. Tests mit dem offiziellen SDK-Client (`test/mcp.test.ts`).
- **Mobile Breite**: Rasterzellen mit breitem Inhalt (z. B. `<pre>`) brauchen `min-w-0`, sonst wird die Seite breiter als der Bildschirm. `e2e/layout.spec.ts` prüft alle Seiten.
- **Benachrichtigungen** laufen über den `Notifier` (`notify/notifier.ts`): Treffer sammeln, nach jedem Abruflauf gebündelt senden. Tests nutzen einen nachgebauten Pushover-Dienst (`buildApp({ pushoverBaseUrl })` – nur im Code, keine Umgebungsvariable).
- **Widget-Token** gilt nur für `GET /api/widget/:id`. Neue Endpunkte dürfen es nie akzeptieren.
- **Optimistische Schalter**: `onMutate` von TanStack Query läuft asynchron – kontrollierte Checkboxen brauchen zusätzlich lokalen Zustand, sonst springen sie kurz zurück.
- **Shell-Falle**: `pkill -f` mit einem Muster, das in der eigenen Befehlszeile steht, beendet die eigene Shell (z. B. `pkill -f "test/e2e-serve[r].ts"` verwenden).
- **Barrierefreiheit**: `e2e/barrierefreiheit.spec.ts` prüft jede Seite mit axe. Neue Seiten in die Liste aufnehmen. Hinweistext `text-stone-500` wird im Dunkelmodus per CSS auf `stone-400` gehoben; Haupt-Schaltflächen nutzen `brand-700` (Kontrast).
- **Neue Seiten** außerhalb der Lese-Ansichten im Router per `lazyPage()` einbinden (eigene Datei im Build).
- **Betrieb**: Sicherung nur über `cli/backup.js` (SQLite-Online-Backup), nie Datei im laufenden Betrieb kopieren. Lasttest mit `pnpm --filter @rss-gucker/server loadtest`.
- **Ereignisse** für die Statistik mit `recordEvent()`; Typen in `eventTypes` (`packages/shared`). Ereignisse zu Einträgen tragen `feedId`, sonst fehlen sie in den Feed-Ranglisten. Neue Ereignistypen brauchen einen Eintrag in `MAPPINGS` (`stats/aggregate.ts`).
- **Statistik**: Einträge nie direkt löschen – vorher `recordOutcomes()` (macht `runCleanup()` und `FeedService.remove()`), sonst geht die Lesequote verloren.
- **Versionshinweise** (`packages/shared/src/releaseNotes.ts`): Jede für Nutzer spürbare Änderung bekommt einen deutschen Eintrag unter der Version, die semantic-release vergeben wird (`feat` → Minor, `fix` → Patch), neueste oben. Daraus speisen sich die Seite „Changelog“ und das Popup „Was ist neu“.
- **Filterregeln** (`feeds/filters.ts`): Gefilterte Einträge (`entries.filtered`) zählen nirgends mit. Jede neue Listen- oder Zählabfrage über Einträge braucht `filtered = 0` – außer Suche, Ansicht „Gefiltert“ und selbst vorgemerkte unter „Später lesen“.
- **Doppelte Beiträge** (`entries/duplicates.ts`): Neue Listen- oder Zählabfragen der Lese-Ansichten brauchen `notHiddenDuplicate` (Ausnahmen wie bei Filterregeln plus Feed-Ansicht). Statusänderungen an Einträgen immer mit `syncDuplicateState()` auf die Kopien übertragen.
- **Ende der Übersicht**: Der Bereich `listen-ende` ist eine Bildschirmhöhe hoch, damit die letzten Karten oben herausgescrollt werden können – nicht verkleinern.
- **Aktualisierung offener Tabs** (`lib/appUpdate.ts`, `lib/updateScheduler.ts`): Service Worker mit `skipWaiting`/`clientsClaim`, eigene Registrierung ohne `virtual:pwa-register`. Nach `controllerchange` lädt die Seite neu, aber nie bei offenem Dialog. Nicht auf wartende Worker mit `SKIP_WAITING`-Nachricht umstellen (unzuverlässig). Der E2E-Test nutzt das Cookie `e2e-sw=neu` (nur `test/e2e-server.ts`), weil Playwright Service-Worker-Skripte nicht abfangen kann.
- **Diagramme**: Farben als CSS-Variablen `--chart-*`/`--heat-*` in `index.css`, hell und dunkel getrennt; geprüft mit dem Palette-Validator des dataviz-Skills.

## Versionen und Releases

- Conventional Commits auf Englisch. `feat` → Minor, `fix`/`perf` → Patch.
- **Ab 1.0.0** gilt Semantic Versioning ohne Sonderregel: Breaking Changes (`feat!:` bzw. `BREAKING CHANGE:`) erhöhen die Hauptversion. Nur einsetzen, wenn Betreiber eingreifen müssen (z. B. geänderte Umgebungsvariablen, nicht rückwärtskompatible API).
- semantic-release läuft nach dem Merge in `main`, schreibt `CHANGELOG.md`, setzt das Tag und erstellt das GitHub-Release. Danach baut `image.yml` das Image (`X.Y.Z`, `X.Y`, `X`, `latest`). Push auf `dev` erzeugt das Tag `dev`.
- Pull Requests werden mit **Merge-Commit** gemergt (nicht Squash), damit semantic-release die einzelnen Commit-Typen auswerten kann.
- `main` ist per Ruleset „main schützen“ geschützt. Einzige Ausnahme sind Deploy-Keys; der einzige Key („semantic-release“, Secret `RELEASE_DEPLOY_KEY`) dient nur dem Release-Workflow. Keine weiteren Deploy-Keys anlegen.
