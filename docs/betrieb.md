# Betrieb

> Wird in Phase 8 vervollständigt (Reverse Proxy im Detail, Sicherung und Wiederherstellung).

## Container

Das Image liegt unter `ghcr.io/rde-master/rss-gucker`:

| Tag                 | Inhalt                                        |
| ------------------- | --------------------------------------------- |
| `latest`            | neueste freigegebene Version                  |
| `X.Y.Z`, `X.Y`, `X` | bestimmte Version bzw. Versionsreihe          |
| `dev`               | aktueller Stand des Branches `dev` zum Testen |

Die Stack-Datei [`compose.yaml`](../compose.yaml) startet einen Dienst mit:

- Volume `rss-gucker-data` unter `/data` (Datenbank, Sicherungen, später Bilder)
- schreibgeschütztem Dateisystem außerhalb von `/data` und `/tmp`
- Nutzer `node` (UID 1000), ohne Root-Rechte und ohne Linux-Capabilities
- Healthcheck auf `/api/health`

Über Umgebungsvariablen der Stack-Umgebung lassen sich steuern: `RSS_GUCKER_TAG` (Standard `latest`), `RSS_GUCKER_PORT` (Standard `3000`), `LOG_LEVEL`, `TRUST_PROXY`, `ADMIN_USERNAME`, `ADMIN_PASSWORD` und `TZ`. Alle weiteren Einstellungen stehen in [`.env.example`](../.env.example).

## Erster Start

Beim ersten Start gibt es noch keinen Nutzer. Die App legt dann aus `ADMIN_PASSWORD` (mindestens 12 Zeichen) und `ADMIN_USERNAME` (optional, Standard `admin`) den ersten Admin an. Fehlt das Passwort, bricht der Start mit einer Meldung ab. Nach dem ersten Start `ADMIN_PASSWORD` wieder entfernen – es wird nicht mehr gelesen. Weitere Nutzer legt der Admin unter **Verwaltung › Nutzer** an.

## Anmeldung und Sperren

- Sitzungen gelten 30 Tage und verlängern sich bei Nutzung (`SESSION_DAYS`).
- Nach 5 Fehlversuchen ist ein Konto 15 Minuten gesperrt (`LOGIN_MAX_ATTEMPTS`, `LOGIN_LOCK_MINUTES`). Ein Admin kann die Sperre durch Zurücksetzen des Passworts oder Entsperren aufheben.
- Zusätzlich sind pro IP höchstens 20 Anmeldeversuche in 15 Minuten möglich (`LOGIN_IP_LIMIT`, `LOGIN_IP_WINDOW_MINUTES`). Damit das hinter dem Reverse Proxy pro Client wirkt, muss `TRUST_PROXY` gesetzt sein.

## Feed-Abruf

Ein Scheduler im Serverprozess prüft alle 30 Sekunden, welche Feeds fällig sind, und ruft höchstens `FETCH_CONCURRENCY` gleichzeitig ab. Jeder Abruf nutzt ETag und Last-Modified, hat ein Zeitlimit (`FETCH_TIMEOUT_SECONDS`) und eine Größenbegrenzung (`FETCH_MAX_MB`). Nach Fehlern verdoppelt sich die Wartezeit je Fehler bis höchstens 24 Stunden; ein `Retry-After` des Servers wird beachtet.

Ausgehende Abrufe gehen nur an öffentliche Adressen: private, lokale und Link-Local-Netze sind gesperrt – auch nach Weiterleitungen und wenn ein Name erst bei der Auflösung auf eine solche Adresse zeigt. Feeds aus dem eigenen Heimnetz lassen sich deshalb bewusst nicht abonnieren.

## Reverse Proxy

HTTPS endet am Reverse Proxy. Damit die App die echte Client-Adresse sieht, `TRUST_PROXY` auf die Adresse des Proxys setzen (IP oder CIDR, mehrere kommagetrennt). Ohne diese Einstellung vertraut die App keinen `X-Forwarded-*`-Headern.

## API und MCP hinter dem Reverse Proxy

`/api/v1` und `/mcp` laufen im selben Container und brauchen keine eigene Proxy-Regel. Für `/mcp` sollte der Proxy Antworten nicht puffern und längere Laufzeiten zulassen (z. B. nginx `proxy_buffering off; proxy_read_timeout 300s;`). Die Ratenbegrenzung gilt je Token (`API_RATE_LIMIT`, `MCP_RATE_LIMIT`).

## Pushover und Widgets

- **Pushover:** Unter **Verwaltung › Benachrichtigungen** Nutzerschlüssel und App-Token eintragen und mit „Testnachricht senden“ prüfen. Mit `PUBLIC_URL` (z. B. `https://rss.example.com`) verlinken gebündelte Nachrichten auf die App.
- **Widgets:** Unter **Verwaltung › Widgets** ein Widget-Token erzeugen, ein Widget anlegen und das Skript in die iOS-App Scriptable kopieren. Der Zähler-Endpunkt `/api/widget/{id}` ist je Token begrenzt (`WIDGET_RATE_LIMIT`, Standard 60/min).

## Installation auf dem iPhone

Die App unter ihrer HTTPS-Adresse in Safari öffnen, **Teilen › Zum Home-Bildschirm** wählen. Sie startet dann ohne Browserleiste. Auf Android bietet Chrome „App installieren“ an. Ohne HTTPS (außer `localhost`) funktioniert der Service Worker nicht.

## Speicherbedarf

Datenbank und Bilder liegen im Volume `/data`. Bilder werden verkleinert (WebP, höchstens 1200 px) und brauchen im Mittel etwa 50–100 kB. Wie lange Einträge und Bilder aufbewahrt werden, stellt jeder Nutzer unter **Verwaltung › Einstellungen** ein (Standard je 30 Tage). Der Bereinigungslauf läuft stündlich.

## Updates und Migrationen

Das Docker-Management zieht neue Images selbst. Beim Start führt die App offene Datenbankmigrationen aus. Vorher legt sie eine Kopie der Datenbank unter `/data/backups/rss-gucker-<zeitpunkt>-vor-migration.db` an.
