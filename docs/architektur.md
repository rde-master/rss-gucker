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

| Paket             | Aufgabe                                                       |
| ----------------- | ------------------------------------------------------------- |
| `apps/server`     | HTTP-Server, Datenbank, Migrationen, später Scheduler und MCP |
| `apps/web`        | React-Oberfläche, wird gebaut und vom Server ausgeliefert     |
| `packages/shared` | Typen und Zod-Schemas, die Server und Web gemeinsam nutzen    |

## Start des Servers

1. Konfiguration aus Umgebungsvariablen lesen und prüfen (`src/config.ts`).
2. SQLite öffnen (WAL, Fremdschlüssel an).
3. Offene Migrationen ermitteln; bei vorhandenen Daten Sicherung anlegen; Migrationen ausführen.
4. Fastify mit Sicherheits-Headern, API-Routen und Auslieferung der Web-App starten.

## Sicherheits-Header

`@fastify/helmet` setzt eine strenge Content-Security-Policy ohne Inline-Skripte, ohne fremde Quellen und ohne Einbettung in fremde Seiten (`frame-ancestors 'none'`).
