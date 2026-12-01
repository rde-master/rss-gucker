# Betrieb

Diese Anleitung beschreibt Installation, Reverse Proxy, Sicherung, Wiederherstellung und Aktualisierung von RSS Gucker. Die App läuft als **ein Container** mit **einem Volume** (`/data`).

## Inhalt

1. [Voraussetzungen](#voraussetzungen)
2. [Installation](#installation)
3. [Konfiguration](#konfiguration)
4. [Reverse Proxy und HTTPS](#reverse-proxy-und-https)
5. [Sicherung](#sicherung)
6. [Wiederherstellung](#wiederherstellung)
7. [Aktualisierung](#aktualisierung)
8. [Überwachung und Fehlersuche](#überwachung-und-fehlersuche)
9. [Sicherheit im Betrieb](#sicherheit-im-betrieb)
10. [Funktionen im Betrieb](#funktionen-im-betrieb)

## Voraussetzungen

- Docker mit Compose (oder ein Docker-Management, das Compose-Stacks versteht)
- Ein Reverse Proxy mit HTTPS (nginx, Caddy, Traefik o. Ä.) – für Anmeldung, PWA und Sicherheit Pflicht
- Ausgehender Internetzugang des Containers (Feeds, Volltext, Bilder, Pushover)
- Speicher: Richtwert 1–2 GB für Datenbank und Bilder bei einigen Nutzern mit je 50 Feeds und 30 Tagen Aufbewahrung

## Installation

Das Image liegt öffentlich unter `ghcr.io/rde-master/rss-gucker`:

| Tag                 | Inhalt                                        |
| ------------------- | --------------------------------------------- |
| `latest`            | neueste freigegebene Version                  |
| `X.Y.Z`, `X.Y`, `X` | bestimmte Version bzw. Versionsreihe          |
| `dev`               | aktueller Stand des Branches `dev` zum Testen |

1. Stack-Datei holen:

   ```sh
   curl -O https://raw.githubusercontent.com/rde-master/rss-gucker/main/compose.yaml
   ```

2. Eine `.env` neben der `compose.yaml` anlegen (Werte anpassen):

   ```sh
   ADMIN_PASSWORD=ein-langes-startpasswort
   TRUST_PROXY=172.18.0.1
   PUBLIC_URL=https://rss.example.com
   ```

3. Starten:

   ```sh
   docker compose up -d
   docker compose logs -f
   ```

   Im Log erscheint „Erster Admin angelegt“. Danach `ADMIN_PASSWORD` aus der `.env` entfernen – es wird nur beim allerersten Start gelesen.

4. Unter der HTTPS-Adresse anmelden (Benutzer `admin`, sofern `ADMIN_USERNAME` nicht gesetzt ist) und das Passwort unter **Verwaltung › Konto** ändern. Weitere Nutzer legt der Admin unter **Verwaltung › Nutzer** an.

Die `compose.yaml` startet den Container

- als Nutzer `node` (UID 1000), ohne Root-Rechte, ohne Linux-Capabilities und mit `no-new-privileges`,
- mit schreibgeschütztem Dateisystem; beschreibbar sind nur `/data` und `/tmp`,
- mit Healthcheck auf `/api/health` und `restart: unless-stopped`.

## Konfiguration

Alle Einstellungen laufen über Umgebungsvariablen. Die vollständige Liste mit Erklärungen steht in [`.env.example`](../.env.example). In der `compose.yaml` sind bereits durchgereicht:

| Variable          | Standard        | Zweck                                                        |
| ----------------- | --------------- | ------------------------------------------------------------ |
| `RSS_GUCKER_TAG`  | `latest`        | Image-Version                                                |
| `RSS_GUCKER_PORT` | `3000`          | Port auf dem Host                                            |
| `TRUST_PROXY`     | leer            | IP/CIDR des Reverse Proxys (siehe unten)                     |
| `PUBLIC_URL`      | leer            | Öffentliche Adresse, für Links in Pushover-Nachrichten       |
| `ADMIN_USERNAME`  | `admin`         | Name des ersten Admins (nur erster Start)                    |
| `ADMIN_PASSWORD`  | leer            | Passwort des ersten Admins, mindestens 12 Zeichen            |
| `TZ`              | `Europe/Berlin` | Zeitzone – bestimmt Tagesgrenzen und Uhrzeiten der Statistik |
| `LOG_LEVEL`       | `info`          | `fatal`, `error`, `warn`, `info`, `debug`, `trace`           |

Weitere Variablen (Sitzungsdauer, Sperren, Ratenbegrenzungen, Abruf-Zeitlimits) bei Bedarf unter `environment:` ergänzen.

## Reverse Proxy und HTTPS

HTTPS endet am Reverse Proxy, der Container spricht intern HTTP auf Port 3000. Wichtig:

- **`TRUST_PROXY`** auf die Adresse setzen, mit der der Proxy beim Container ankommt – nicht die öffentliche Adresse. Läuft der Proxy auf dem Host, ist das das Gateway des Docker-Netzes (z. B. `172.18.0.1`); läuft er als Container im selben Netz, dessen Adresse oder das Netz (z. B. `172.18.0.0/16`). Nur dann sieht die App die echte Client-Adresse – die Ratenbegrenzung beim Anmelden wirkt sonst für alle Nutzer gemeinsam. Ohne `TRUST_PROXY` vertraut die App keinem `X-Forwarded-*`-Header (das ist Absicht).
- **Cookies** werden nur über HTTPS gesendet (`COOKIE_SECURE=true`). Ohne HTTPS ist keine Anmeldung möglich.
- **`/mcp`**: Antworten nicht puffern und längere Laufzeiten erlauben.
- Die App setzt selbst HSTS, CSP und weitere Sicherheits-Header; der Proxy muss keine eigenen setzen.

**nginx**

```nginx
server {
  listen 443 ssl;
  http2 on;
  server_name rss.example.com;
  # ssl_certificate …; ssl_certificate_key …;

  client_max_body_size 2m;

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }

  location /mcp {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;
    proxy_read_timeout 300s;
  }
}
```

Hier läuft nginx auf dem Host. Den Port nur lokal veröffentlichen (`RSS_GUCKER_PORT=127.0.0.1:3000`). Die Anfragen kommen im Container dann **vom Gateway des Docker-Netzes** an, nicht von `127.0.0.1` – `TRUST_PROXY` also auf dieses Gateway setzen. Es steht in `docker network inspect <stack>_default --format '{{(index .IPAM.Config 0).Gateway}}'` (häufig `172.17.0.1` oder `172.18.0.1`); im Protokoll zeigt `remoteAddress` den tatsächlichen Wert.

**Caddy**

```caddy
rss.example.com {
  reverse_proxy rss-gucker:3000 {
    flush_interval -1
  }
}
```

**Traefik** (Labels am Dienst, Proxy im selben Docker-Netz)

```yaml
labels:
  - traefik.enable=true
  - traefik.http.routers.rss.rule=Host(`rss.example.com`)
  - traefik.http.routers.rss.entrypoints=websecure
  - traefik.http.routers.rss.tls.certresolver=letsencrypt
  - traefik.http.services.rss.loadbalancer.server.port=3000
```

In diesen beiden Fällen braucht der Dienst keinen veröffentlichten Port; `TRUST_PROXY` ist die Adresse bzw. das Netz des Proxy-Containers.

**Prüfen:** Nach der Einrichtung sollte `curl -sI https://rss.example.com/api/health` unter anderem `strict-transport-security` und `content-security-policy` zeigen.

## Sicherung

Alle Daten liegen im Volume `/data`:

| Pfad                    | Inhalt                                            | Sichern?                               |
| ----------------------- | ------------------------------------------------- | -------------------------------------- |
| `rss-gucker.db` (+ WAL) | Nutzer, Feeds, Einträge, Einstellungen, Statistik | **ja** – über den Sicherungsbefehl     |
| `images/`               | Zwischengespeicherte Bilder und Feed-Icons        | optional – wird bei Bedarf neu geladen |
| `backups/`              | Sicherungen und Kopien vor Migrationen            | auf ein anderes System übertragen      |

**Sicherung im laufenden Betrieb** – erzeugt mit der Online-Sicherung von SQLite eine konsistente, geprüfte Einzeldatei in `/data/backups/`:

```sh
docker compose exec rss-gucker node server/dist/cli/backup.js --keep 14
```

`--keep 14` behält die 14 neuesten regelmäßigen Sicherungen (Kopien vor Migrationen bleiben unberührt). Die Datenbankdatei **nicht** einfach im laufenden Betrieb kopieren – wegen des WAL-Modus kann die Kopie unvollständig sein.

**Täglich automatisch** per Cron auf dem Host (Beispiel, 3:30 Uhr):

```cron
30 3 * * * cd /pfad/zum/stack && docker compose exec -T rss-gucker node server/dist/cli/backup.js --keep 14 >> /var/log/rss-gucker-backup.log 2>&1
```

**Auf ein anderes System übertragen** – Sicherungen im selben Volume schützen nicht vor Plattenausfall. Zum Beispiel:

```sh
docker run --rm -v <stack>_rss-gucker-data:/data:ro -v /srv/sicherung:/ziel alpine \
  sh -c 'cp /data/backups/rss-gucker-*.db /ziel/'
```

(`<stack>` ist der Name des Compose-Projekts, meist der Ordnername; `docker volume ls` zeigt den genauen Namen.)

## Wiederherstellung

1. Container anhalten:

   ```sh
   docker compose stop rss-gucker
   ```

2. Die gewünschte Sicherung als Datenbank einsetzen und die WAL-Dateien der alten Datenbank entfernen:

   ```sh
   docker run --rm --user 1000:1000 -v <stack>_rss-gucker-data:/data alpine sh -c '
     ls -1 /data/backups/
     cp /data/backups/rss-gucker-2026-12-01_03-30-00.db /data/rss-gucker.db
     rm -f /data/rss-gucker.db-wal /data/rss-gucker.db-shm'
   ```

   Liegt die Sicherung auf einem anderen System, sie zuvor nach `/data/backups/` kopieren.

3. Container starten und prüfen:

   ```sh
   docker compose start rss-gucker
   docker compose logs --tail 20 rss-gucker
   ```

Alle Sitzungen und Tokens entsprechen dem Stand der Sicherung; Nutzer melden sich gegebenenfalls neu an. Ist die Sicherung älter als die laufende Version, führt die App beim Start die fehlenden Migrationen aus. Die Bilder im Volume dürfen bleiben; nicht mehr benötigte Dateien entfernt der stündliche Bereinigungslauf.

## Aktualisierung

```sh
docker compose pull
docker compose up -d
```

Beim Start führt die App offene Datenbankmigrationen aus und legt **vorher** automatisch eine Kopie an: `/data/backups/rss-gucker-<zeitpunkt>-vor-migration.db`. Das Docker-Management kann neue Images auch selbst ziehen.

Versionen folgen Semantic Versioning: `X.Y.Z` → Patch und Minor sind ohne Eingriff einspielbar; bei einer neuen Hauptversion `X` vorher die Hinweise im [CHANGELOG](../CHANGELOG.md) lesen. Wer Hauptversionen bewusst einspielen möchte, setzt `RSS_GUCKER_TAG=1` statt `latest`.

**Zurück auf eine ältere Version:** Ältere Versionen können mit einer bereits migrierten Datenbank nicht arbeiten. Deshalb: Container anhalten, die passende `…-vor-migration.db` wie unter [Wiederherstellung](#wiederherstellung) einsetzen, `RSS_GUCKER_TAG` auf die alte Version setzen und starten.

## Überwachung und Fehlersuche

- **Gesundheit:** `GET /api/health` liefert `{"status":"ok","version":"…","database":"ok"}` bzw. Status 503, wenn die Datenbank nicht erreichbar ist. Docker zeigt den Zustand in `docker compose ps`.
- **Protokolle:** `docker compose logs rss-gucker` (JSON, eine Zeile je Ereignis). Passwörter, Cookies und Tokens werden nicht protokolliert.
- **Feed-Probleme:** **Verwaltung › Feeds** zeigt je Feed den letzten Fehler, die Fehlerquote der letzten 7 Tage und wann zuletzt etwas Neues kam; die **Statistik** enthält die Feed-Gesundheit über längere Zeiträume. Admins sehen dort zusätzlich Datenbank- und Bildspeichergröße.
- **„Adresse nicht erlaubt“:** Feeds aus privaten Netzen (Heimnetz, `localhost`) werden bewusst abgelehnt.
- **Anmeldung klappt nicht:** HTTPS prüfen (Cookies sind `Secure`); nach 5 Fehlversuchen ist ein Konto 15 Minuten gesperrt – ein Admin kann es unter **Verwaltung › Nutzer** entsperren.
- **Alle Nutzer gleichzeitig „Zu viele Anmeldeversuche“:** `TRUST_PROXY` fehlt oder ist falsch, die App sieht nur die Adresse des Proxys.
- **Vergessenes Admin-Passwort** (kein anderer Admin vorhanden): Container stoppen, Sicherung anlegen, dann

  ```sh
  docker compose run --rm -e RESET_USER=admin -e RESET_PASSWORD='neues-langes-passwort' rss-gucker node server/dist/cli/reset-password.js
  ```

## Sicherheit im Betrieb

- Die App gehört hinter HTTPS; den Port 3000 nicht direkt ins Internet geben.
- Ausgehende Abrufe gehen nur an öffentliche Adressen (Schutz vor SSRF) – eine Firewall-Regel gegen das interne Netz ist trotzdem sinnvoll.
- API-, MCP- und Widget-Tokens sind nur als Hash gespeichert und lassen sich jederzeit neu erzeugen (das alte wird ungültig).
- Das Pushover-App-Token muss zum Senden im Klartext in der Datenbank liegen; es wird nie angezeigt oder protokolliert. Sicherungen deshalb wie Zugangsdaten behandeln.
- Die CI prüft bei jedem Pull Request und wöchentlich die Abhängigkeiten (`pnpm audit`) und das Image (Trivy).

## Funktionen im Betrieb

### Anmeldung und Sperren

- Sitzungen gelten 30 Tage und verlängern sich bei Nutzung (`SESSION_DAYS`).
- Nach 5 Fehlversuchen ist ein Konto 15 Minuten gesperrt (`LOGIN_MAX_ATTEMPTS`, `LOGIN_LOCK_MINUTES`).
- Pro IP sind höchstens 20 Anmeldeversuche in 15 Minuten möglich (`LOGIN_IP_LIMIT`, `LOGIN_IP_WINDOW_MINUTES`).

### Feed-Abruf

Ein Scheduler prüft alle 30 Sekunden, welche Feeds fällig sind, und ruft höchstens `FETCH_CONCURRENCY` gleichzeitig ab – mit ETag/Last-Modified, Zeitlimit (`FETCH_TIMEOUT_SECONDS`) und Größenbegrenzung (`FETCH_MAX_MB`). Nach Fehlern verdoppelt sich die Wartezeit je Fehler bis höchstens 24 Stunden; `Retry-After` wird beachtet.

### Aufbewahrung und Statistik

Einträge und Bilder werden nach der Frist des Nutzers gelöscht (**Verwaltung › Einstellungen**, Standard je 30 Tage ab Abruf; „Später lesen“ bleibt). Die Statistik wird stündlich zu Tageswerten verdichtet; die Rohereignisse werden nach 30 Tagen gelöscht, die Tageswerte bleiben dauerhaft.

### API und MCP

`/api/v1` und `/mcp` laufen im selben Container. Die Ratenbegrenzung gilt je Token (`API_RATE_LIMIT`, `MCP_RATE_LIMIT`, Standard 120/min).

### Pushover und Widgets

- **Pushover:** Unter **Verwaltung › Benachrichtigungen** Nutzerschlüssel und App-Token eintragen und mit „Testnachricht senden“ prüfen.
- **Widgets:** Unter **Verwaltung › Widgets** ein Widget-Token erzeugen, ein Widget anlegen und das Skript in die iOS-App Scriptable kopieren (`WIDGET_RATE_LIMIT`, Standard 60/min).

### Installation auf dem iPhone

Die App in Safari öffnen, **Teilen › Zum Home-Bildschirm** wählen. Auf Android bietet Chrome „App installieren“ an. Das funktioniert nur über HTTPS.
