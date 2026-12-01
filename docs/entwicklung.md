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

## Prüfungen

| Befehl              | Inhalt                                            |
| ------------------- | ------------------------------------------------- |
| `pnpm lint`         | ESLint                                            |
| `pnpm format:check` | Prettier                                          |
| `pnpm typecheck`    | `tsc --noEmit` in allen Paketen                   |
| `pnpm test`         | Vitest: Unit- und Integrationstests               |
| `pnpm check`        | alles oben zusammen                               |
| `pnpm test:e2e`     | Playwright, Desktop und Mobil (nach `pnpm build`) |

Die Integrationstests starten Fastify mit `inject()` gegen eine temporäre SQLite-Datei. Playwright startet den gebauten Server auf Port 3100 mit Daten in `test-results/e2e-data`.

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
