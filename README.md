# RSS Gucker

Selbst gehosteter RSS-Reader als Web-App und PWA. Ruft Feeds regelmäßig ab, lädt den vollständigen Artikel und ein Bild in den eigenen Speicher, zeigt ungelesene Einträge als Liste oder Kacheln und markiert sie beim Durchscrollen automatisch. KI-Werkzeuge greifen über eine REST-API und einen MCP-Server auf die Inhalte zu und legen Zusammenfassungen ab.

## Funktionen

- **Lesen:** Übersicht als Liste oder Kacheln, gruppiert nach Datum oder Kategorie; „gesehen“ beim Durchscrollen, „gelesen“ im Popup; Später lesen; Volltextsuche; doppelte Beiträge aus mehreren Feeds nur einmal (gemeinsam gelesen); Tastaturkürzel; mobile Ansicht mit Wischgesten, installierbar als PWA
- **Feeds:** RSS, Atom, RSS 1.0 und JSON Feed; Feed-Suche über die Website-Adresse; Kategorien mit Farben; Abrufintervall je Feed; Filterregeln je Feed (z. B. Titel beginnt mit „Anzeige:“) mit eigener Ansicht „Gefiltert“; Volltext über Mozilla Readability; Bilder und Feed-Icons im eigenen Speicher; Aufbewahrungsfristen
- **Mehrere Nutzer:** Admin legt Nutzer an; Daten sind strikt getrennt
- **KI und Automatisierung:** REST-API mit OpenAPI-Dokument, MCP-Server (`/mcp`), KI-Ergebnisse (Zusammenfassung, Schlagwörter, Relevanz) im Popup
- **Benachrichtigungen:** Pushover für einzelne Feeds, Stichwörter und hohe KI-Relevanz, gebündelt je Abruf
- **Widgets:** Anzahl ungelesener Einträge als Scriptable-Widget auf dem iPhone
- **Statistik:** Lesequote, Verlauf, Ranglisten, Lesezeiten, Feed-Gesundheit; Systemwerte für Admins
- **Neuigkeiten:** Changelog in der Verwaltung und einmaliges „Was ist neu“ nach jedem Update
- **Sicherheit:** SSRF-Schutz für alle Abrufe, bereinigtes HTML, strenge CSP, Argon2id, Ratenbegrenzung, Container ohne Root mit schreibgeschütztem Dateisystem

## Schnellstart mit Docker

```sh
curl -O https://raw.githubusercontent.com/rde-master/rss-gucker/main/compose.yaml
ADMIN_PASSWORD='ein-langes-passwort' docker compose up -d
```

Beim ersten Start legt die App aus `ADMIN_USERNAME` (Standard `admin`) und `ADMIN_PASSWORD` den ersten Admin an. Für den Betrieb im Internet gehört ein Reverse Proxy mit HTTPS davor.

**Ausführlich:** [docs/betrieb.md](docs/betrieb.md) – Installation, Reverse Proxy, Sicherung, Wiederherstellung, Aktualisierung.

## API und MCP

Unter **Verwaltung › API & MCP** ein Token erzeugen. Dann:

- REST-API: `https://<host>/api/v1` – Dokumentation in der App, maschinenlesbar unter `/api/v1/openapi.json`
- MCP-Server: `https://<host>/mcp` (Streamable HTTP), z. B. für Claude Code:
  `claude mcp add --transport http rss-gucker https://<host>/mcp --header "Authorization: Bearer <TOKEN>"`

KI-Werkzeuge können Einträge lesen und Zusammenfassungen, Schlagwörter und Relevanz zurückschreiben – sonst nichts.

## Entwicklung

Voraussetzungen: Node.js 26, pnpm 12.

```sh
pnpm install
pnpm dev       # Server auf :3000, Web-App mit Hot Reload auf :5173
pnpm check     # Lint, Format, Typen, Tests
```

Mehr in [docs/entwicklung.md](docs/entwicklung.md) und [docs/architektur.md](docs/architektur.md).

## Technik

TypeScript durchgehend: Fastify, Zod, SQLite (better-sqlite3, Drizzle, FTS5), React, Vite, Tailwind CSS, TanStack Query, Motion. Ein Container, Images in der GitHub Container Registry, Versionen automatisch über semantic-release.

## Lizenz

[MIT](LICENSE)
