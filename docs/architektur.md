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

## Datenmodell (Stand Phase 2)

| Tabelle      | Inhalt                                                                    |
| ------------ | ------------------------------------------------------------------------- |
| `users`      | Konto, Rolle, Argon2id-Hash, Sperre, Fehlversuche                         |
| `sessions`   | SHA-256 des Sitzungstokens, Ablauf (gleitend)                             |
| `settings`   | Einstellungen pro Nutzer (Intervall, Thema, später weitere)               |
| `categories` | Name, Farbe, Reihenfolge – pro Nutzer                                     |
| `feeds`      | Adresse, Kategorie, Intervall, Abrufstatus (ETag, Fehler, nächster Abruf) |
| `entries`    | Einträge mit bereinigtem HTML, Text, Zustand; Dubletten-Hash je Feed      |
| `events`     | Rohereignisse für die Statistik (Anmeldungen, Abrufe, Änderungen)         |

Feeds, Kategorien, Einträge und Einstellungen gehören immer genau einem Nutzer; jede Abfrage filtert nach dem angemeldeten Nutzer.

## Ausgehende Abrufe

Alle Abrufe laufen über `apps/server/src/net/http-client.ts`. Der Client prüft Schema (nur http/https), IP-Literale und – beim Verbindungsaufbau – jede aufgelöste Adresse gegen die Richtlinie in `address-policy.ts` (nur öffentliches Unicast). Weiterleitungen folgt er selbst und prüft jede Station neu. Zeitlimit und Größenbegrenzung gelten für jeden Abruf.

## Anmeldung und CSRF

Die Sitzung steckt in einem HttpOnly-Cookie (`Secure`, `SameSite=Lax`); gespeichert wird nur ein Hash des Tokens. Ändernde Anfragen an `/api` brauchen den Header `X-Requested-With: rss-gucker` und dürfen nicht als `Sec-Fetch-Site: cross-site` markiert sein – fremde Seiten können so keine Aktionen auslösen.

## Start des Servers

1. Konfiguration aus Umgebungsvariablen lesen und prüfen (`src/config.ts`).
2. SQLite öffnen (WAL, Fremdschlüssel an).
3. Offene Migrationen ermitteln; bei vorhandenen Daten Sicherung anlegen; Migrationen ausführen.
4. Gibt es noch keinen Nutzer, den ersten Admin aus `ADMIN_USERNAME`/`ADMIN_PASSWORD` anlegen.
5. Fastify mit Sicherheits-Headern, API-Routen und Auslieferung der Web-App starten; Scheduler starten.

## Sicherheits-Header

`@fastify/helmet` setzt eine strenge Content-Security-Policy ohne Inline-Skripte, ohne fremde Quellen und ohne Einbettung in fremde Seiten (`frame-ancestors 'none'`).
