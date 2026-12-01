# Entwicklung

## Voraussetzungen

- Node.js 26 (LTS)
- pnpm 12 (`npm install -g pnpm@12`; Corepack ist in Node 26 nicht mehr enthalten)
- Für End-to-End-Tests: Chromium über `pnpm exec playwright install --with-deps chromium`

## Ablauf

```sh
pnpm install
pnpm dev
```

`pnpm dev` startet den Server mit `tsx watch` auf Port 3000 und Vite auf Port 5173. Vite leitet `/api` und `/mcp` an den Server weiter. Die Entwicklungsdatenbank liegt in `apps/server/data/` (nicht im Repo).

Eine `.env`-Datei liest der Server nicht; die Werte als Umgebungsvariablen setzen, z. B.:

```sh
ADMIN_USERNAME=admin ADMIN_PASSWORD=entwicklung-123 COOKIE_SECURE=false pnpm dev
```

`COOKIE_SECURE=false` ist nur nötig, wenn die App über eine andere Adresse als `localhost` ohne HTTPS aufgerufen wird.

## Prüfungen

| Befehl              | Inhalt                                            |
| ------------------- | ------------------------------------------------- |
| `pnpm lint`         | ESLint                                            |
| `pnpm format:check` | Prettier                                          |
| `pnpm typecheck`    | `tsc --noEmit` in allen Paketen                   |
| `pnpm test`         | Vitest: Unit- und Integrationstests               |
| `pnpm check`        | alles oben zusammen                               |
| `pnpm test:e2e`     | Playwright, Desktop und Mobil (nach `pnpm build`) |

Die Integrationstests starten Fastify mit `inject()` gegen eine temporäre SQLite-Datei und einen lokalen Testserver mit Beispiel-Feeds (`apps/server/test/fixtures`).

Playwright startet `apps/server/test/e2e-server.ts` auf Port 3100 (Daten in `test-results/e2e-data`, bei jedem Start frisch) und einen Beispiel-Feed-Server auf Port 3101. Nur dieses Testskript erlaubt Abrufe von `127.0.0.1`; die App selbst kennt keine Einstellung, um die Sperre privater Adressen abzuschalten. Die Web-App muss vorher gebaut sein (`pnpm build`).

## Barrierefreiheit und Lasttest

- `e2e/barrierefreiheit.spec.ts` prüft alle Seiten mit axe (WCAG 2.1 AA), hell und dunkel, Desktop und mobil.
- `pnpm --filter @rss-gucker/server loadtest [nutzer] [feeds] [einträge]` misst Abruf und Abfragen mit einer temporären Datenbank (Standard: 5 Nutzer × 50 Feeds × 100 Einträge). Richtwerte (Stand 1.0): Übersicht ≈ 20 ms, Feed-Liste ≈ 6 ms, Suche ≈ 10 ms, Statistik ≈ 0,2 s, erneuter Abruf von 250 Feeds ≈ 9 s.

## Datenbank und Migrationen

Das Schema steht in `apps/server/src/db/schema.ts`. Nach einer Änderung:

```sh
pnpm db:generate --name kurze_beschreibung
```

Die erzeugten Dateien in `apps/server/drizzle/` werden mit eingecheckt und nie nachträglich geändert. Beim Start führt der Server offene Migrationen aus und legt vorher eine Sicherung in `<DATA_DIR>/backups/` an.

## Commits und Branches

- Arbeit auf `dev` oder Feature-Branches, Pull Requests nach `main`.
- Conventional Commits auf Englisch (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`, `ci:` …). Daraus ergibt sich die Version.
- Bis Version 1.0.0 erhöhen Breaking Changes nur die Minor-Version.
