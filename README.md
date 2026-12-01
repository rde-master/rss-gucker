# RSS Gucker

Selbst gehosteter RSS-Reader als Web-App. Ruft Feeds regelmäßig ab, zeigt ungelesene Einträge als Liste oder Kacheln, markiert Einträge beim Durchscrollen automatisch und stellt die Inhalte über eine API und einen MCP-Server für KI-Werkzeuge bereit.

> **Stand:** Phase 4 von 8 – Volltext, Bilder, Aufbewahrung, Suche und „Später lesen“. Die Funktionen entstehen schrittweise nach [`PLAN.md`](PLAN.md).

## Schnellstart mit Docker

```sh
curl -O https://raw.githubusercontent.com/rde-master/rss-gucker/main/compose.yaml
ADMIN_PASSWORD='ein-langes-passwort' docker compose up -d
```

Beim ersten Start legt die App aus `ADMIN_USERNAME` (Standard `admin`) und `ADMIN_PASSWORD` den ersten Admin an.

Die App läuft dann auf Port 3000. Datenbank und Bilder liegen im Volume `rss-gucker-data` (`/data` im Container). Für den Betrieb im Internet gehört ein Reverse Proxy mit HTTPS davor – siehe [docs/betrieb.md](docs/betrieb.md).

## Konfiguration

Alle Einstellungen laufen über Umgebungsvariablen; Übersicht mit Erklärungen in [`.env.example`](.env.example).

## Entwicklung

Voraussetzungen: Node.js 26, pnpm 12.

```sh
pnpm install
pnpm dev       # Server auf :3000, Web-App mit Hot Reload auf :5173
pnpm check     # Lint, Format, Typen, Tests
```

Mehr in [docs/entwicklung.md](docs/entwicklung.md).

## Technik

TypeScript durchgehend: Fastify, Zod, SQLite (better-sqlite3, Drizzle), React, Vite, Tailwind CSS, TanStack Query. Ein Container, Images in der GitHub Container Registry, Versionen automatisch über semantic-release.

## Lizenz

[MIT](LICENSE)
