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

Über Umgebungsvariablen der Stack-Umgebung lassen sich steuern: `RSS_GUCKER_TAG` (Standard `latest`), `RSS_GUCKER_PORT` (Standard `3000`), `LOG_LEVEL`, `TRUST_PROXY`.

## Reverse Proxy

HTTPS endet am Reverse Proxy. Damit die App die echte Client-Adresse sieht, `TRUST_PROXY` auf die Adresse des Proxys setzen (IP oder CIDR, mehrere kommagetrennt). Ohne diese Einstellung vertraut die App keinen `X-Forwarded-*`-Headern.

## Updates und Migrationen

Das Docker-Management zieht neue Images selbst. Beim Start führt die App offene Datenbankmigrationen aus. Vorher legt sie eine Kopie der Datenbank unter `/data/backups/rss-gucker-<zeitpunkt>-vor-migration.db` an.
