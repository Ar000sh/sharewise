# ShareWise Deployment & Automated CD (`10.0.30.181`)

Dieses Setup trennt **zustandsbehaftete Dienste** (`db` = PostgreSQL 17, `keycloak` = Keycloak 26) von den **zustandslosen App-Containern** (`backend`, `frontend`).
Datenbank und Keycloak laufen dauerhaft auf benannten Docker-Volumes (`sharewise-db`, `sharewise-keycloak`). Bei jedem CD-Deploy werden ausschließlich `backend` und `frontend` neu gezogen und mit `--no-deps` neu gestartet – Benutzer, Gruppen, Ausgaben und Salden gehen dabei **nicht** verloren.

---

## 1. Einmaliges Server-Setup auf `10.0.30.181` (Konsole / SSH)

```bash
# Arbeitsverzeichnis auf dem Server anlegen
sudo mkdir -p /opt/sharewise/deploy/keycloak /opt/sharewise/deploy/keycloak-themes/sharewise /opt/sharewise/deploy/postgres
sudo chown -R "$USER":"$USER" /opt/sharewise
cd /opt/sharewise

# Deploy-Dateien aus dem Repo kopieren (oder via git clone / scp)
# Erforderlich in /opt/sharewise/deploy:
#   docker-compose.prod.yml
#   .env (Kopie von .env.example mit sicheren Passwörtern!)
#   keycloak/sharewise-realm.json
#   keycloak-themes/sharewise/ (aus docker/keycloak-themes/sharewise/)
#   postgres/init-keycloak-db.sql
cp deploy/.env.example deploy/.env
nano deploy/.env
```

Passe in `/opt/sharewise/deploy/.env` mindestens `DB_PASSWORD` und `KC_BOOTSTRAP_ADMIN_PASSWORD` an.

Anschließend **einmalig** PostgreSQL und Keycloak starten:

```bash
cd /opt/sharewise/deploy
docker compose -f docker-compose.prod.yml up -d db keycloak
```

Prüfen, ob beide laufen (`healthy` / `running`):

```bash
docker compose -f docker-compose.prod.yml ps
```

> **Hinweis:** Beim allerersten Start legt PostgreSQL neben `sharewise` auch die Datenbank `keycloak` an und Keycloak importiert automatisch `keycloak/sharewise-realm.json` (inkl. `loginTheme: sharewise`). Solange die Volumes `sharewise-db` und `sharewise-keycloak` bestehen bleiben, werden sie bei späteren App-Updates nicht neu initialisiert. Falls das Realm-Volume bereits existiert hat, kannst du in der Keycloak Admin-Konsole (`:8180`) unter **Realm settings → Themes → Login theme** einmalig **`sharewise`** auswählen und speichern.

---

## 2. GitHub Actions Self-Hosted Runner auf `10.0.30.181` einrichten

Da der Server `10.0.30.181` im Hochschulnetz steht und von außen über SSH oft nicht direkt erreichbar ist, zieht sich ein **Self-Hosted Runner** den Deploy-Auftrag aktiv von GitHub:

1. Im GitHub-Repository öffnen: **Settings → Actions → Runners → New self-hosted runner** (OS: `Linux`, Architecture: `x64`).
2. Auf dem Server `10.0.30.181` als Benutzer mit Docker-Rechten (`sudo usermod -aG docker "$USER"`) ausführen:

```bash
mkdir -p ~/actions-runner && cd ~/actions-runner
# Die genauen Download- & config.sh-Befehle (mit zeitlich begrenztem Token) direkt aus GitHub kopieren!
./config.sh --url https://github.com/Ar000sh/sharewise --token <DEIN_RUNNER_TOKEN>
```

3. Runner dauerhaft als Systemdienst (`systemd`) installieren und starten:

```bash
sudo ./svc.sh install
sudo ./svc.sh start
sudo ./svc.sh status
```

4. Falls die GHCR-Images (`ghcr.io/ar000sh/sharewise-backend` / `sharewise-frontend`) **privat** sind: einmalig auf dem Server `docker login ghcr.io` ausführen (oder im GitHub-Repository ein Secret `GHCR_TOKEN` mit `read:packages` anlegen).

---

## 3. Wie das automatisierte CD funktioniert

Die Pipeline `.github/workflows/cd.yml` startet automatisch:
- immer dann, wenn der **CI**-Workflow auf `main` erfolgreich abgeschlossen wurde (`publish` hat die getesteten Images nach GHCR gepusht), oder
- manuell über **GitHub → Actions → CD → Run workflow** (`workflow_dispatch`).

Beim Deploy passiert auf `10.0.30.181`:
1. `docker-compose.prod.yml`, `keycloak/sharewise-realm.json` und `postgres/init-keycloak-db.sql` werden nach `/opt/sharewise/deploy/` synchronisiert (`.env` bleibt unverändert!).
2. `docker compose -f docker-compose.prod.yml pull backend frontend` lädt die neuen App-Images.
3. `docker compose -f docker-compose.prod.yml up -d --no-deps --force-recreate backend frontend` aktualisiert **nur** `backend` und `frontend` – `db` und `keycloak` laufen ohne Unterbrechung weiter.
4. Smoke-Check prüft `/actuator/health` des Backends sowie HTTP 200 auf `/login` des Frontends.

---

## 4. Backup von Postgres & Keycloak

```bash
cd /opt/sharewise/deploy
docker compose -f docker-compose.prod.yml exec -T db pg_dumpall -U sharewise > "backup-$(date +%F).sql"
```
