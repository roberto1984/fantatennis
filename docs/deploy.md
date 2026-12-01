# Deploy del backend FantaTennis

Il server è un'applicazione Node.js/TypeScript che parla con **SQLite** tramite
il modulo integrato `node:sqlite` (nessun binario esterno, nessun Docker).
Richiede **Node.js >= 22.5** (per `node:sqlite`).

## 1. Build

```bash
cd fantatennis/server
npm ci                 # o npm install
npm run build          # tsc -> dist/ + copia dist/db/schema.sql
npm test               # 49 test (domain + API)
```

`npm run build` produce:

```
dist/
  index.js          # entry point
  db/schema.sql     # schema applicato all'avvio (CREATE TABLE IF NOT EXISTS)
  domain/ services/ http/ auth.js seed.js ...
```

## 2. Variabili d'ambiente

| Variabile | Default | Note |
|---|---|---|
| `PORT` | `3000` | porta HTTP |
| `DB_PATH` | `data/fantatennis.db` | percorso del file SQLite (creato se manca) |
| `JWT_SECRET` | segreto di sviluppo | **obbligatorio in produzione** |
| `TOKEN_TTL_SECONDS` | `2592000` (30 giorni) | durata del token |
| `NODE_ENV` | – | `production` |

Esempio `/etc/fantatennis/fantatennis.env`:

```ini
NODE_ENV=production
PORT=3000
DB_PATH=/var/lib/fantatennis/fantatennis.db
JWT_SECRET=cambia-questo-valore-con-openssl-rand-hex-32
TOKEN_TTL_SECONDS=2592000
```

Genera il segreto con `openssl rand -hex 32`.

## 3. Preparazione dati

All'avvio lo schema viene applicato automaticamente (idempotente), ma **non**
viene creata alcuna stagione: senza una riga attiva in `seasons` quasi tutte le
API rispondono 404 «Nessuna stagione attiva».

Prima installazione, con il database ancora vuoto:

```bash
cd /opt/fantatennis/server
set -a; . /etc/fantatennis/fantatennis.env; set +a
node --disable-warning=ExperimentalWarning dist/seed.js
```

Il seed crea 40 tennisti, 5 utenti demo, 4 rose complete, 3 tornei, un tabellone
a 4 partecipanti e calcola il primo torneo (6 risultati). Per ripartire da zero
usare `node dist/seed.js --reset`, che svuota tutte le tabelle e ricrea i dati
demo (utenti compresi).

## 4. Servizio systemd

`/etc/systemd/system/fantatennis.service`:

```ini
[Unit]
Description=FantaTennis API
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=fantatennis
Group=fantatennis
WorkingDirectory=/opt/fantatennis/server
EnvironmentFile=/etc/fantatennis/fantatennis.env
ExecStart=/usr/bin/node --disable-warning=ExperimentalWarning dist/index.js
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ReadWritePaths=/var/lib/fantatennis
StateDirectory=fantatennis

[Install]
WantedBy=multi-user.target
```

Creazione utente e cartelle:

```bash
sudo useradd --system --home /var/lib/fantatennis --shell /usr/sbin/nologin fantatennis
sudo mkdir -p /opt/fantatennis /etc/fantatennis /var/lib/fantatennis
sudo chown -R fantatennis:fantatennis /var/lib/fantatennis
sudo rsync -a --delete server/dist/ /opt/fantatennis/server/dist/
sudo cp server/package.json /opt/fantatennis/server/
# servono solo le dipendenze di produzione
cd /opt/fantatennis/server && sudo -u fantatennis npm install --omit=dev
```

Aggiornamento del codice:

```bash
cd fantatennis/server && npm ci && npm run build
sudo rsync -a --delete dist/ /opt/fantatennis/server/dist/
sudo systemctl restart fantatennis
```

Verifica:

```bash
curl -s https://tuo-dominio/api/health      # {"ok":true,...}
journalctl -u fantatennis -f
```

## 5. Reverse proxy e HTTPS

L'app Android accetta un `baseUrl` completo, quindi il server può stare dietro
un proxy che termina TLS. Esempio nginx (`/etc/nginx/sites-available/fantatennis`):

```nginx
server {
    listen 80;
    server_name fantatennis.example.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/fantatennis /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d fantatennis.example.com
```

Con HTTPS attivo:

- nel client Android usare `https://fantatennis.example.com` come server API;
- rimuovere `android:usesCleartextTraffic="true"` dal manifest (vedi §7);
- il token JWT viaggia nell'header `Authorization: Bearer …`, non nei cookie:
  nessuna configurazione CORS necessaria per l'app nativa.

## 6. Backup e manutenzione

SQLite in modalità WAL: per un backup coerente usare l'API di backup, non `cp`
del solo file principale.

```bash
sudo -u fantatennis sqlite3 /var/lib/fantatennis/fantatennis.db ".backup '/var/backups/fantatennis/fantatennis-$(date +%F).db'"
```

Cron giornaliero:

```cron
0 3 * * * fantatennis sqlite3 /var/lib/fantatennis/fantatennis.db ".backup '/var/backups/fantatennis/fantatennis-$(date +\%F).db'" && find /var/backups/fantatennis -name '*.db' -mtime +14 -delete
```

Il file `-wal` cresce durante l'uso: nessuna pulizia manuale necessaria, SQLite
lo tronca ai checkpoint.

## 7. App Android

### Build di debug contro il server

- Emulatore: `http://10.0.2.2:3000` (default del client).
- Dispositivo fisico: `http://<IP-del-PC>:3000`, con PC e telefono sulla stessa
  rete. Il campo "Server API" nella schermata di login è modificabile e viene
  salvato in `SharedPreferences`.

```bash
cd fantatennis/android
JAVA_HOME=/snap/android-studio/current/jbr ANDROID_HOME=$HOME/Android/Sdk \
  /home/roberto/.local/gradle-9.8.2/bin/gradle assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

### Release

1. Creare il keystore (una volta sola, conservarlo fuori dal repository):

   ```bash
   keytool -genkeypair -v -keystore fantatennis-release.jks \
     -alias fantatennis -keyalg RSA -keysize 2048 -validity 10000
   ```

2. `android/keystore.properties` (non versionato):

   ```ini
   storeFile=/percorso/fantatennis-release.jks
   storePassword=...
   keyAlias=fantatennis
   keyPassword=...
   ```

3. In `app/build.gradle.kts` caricare il file e impostare `signingConfigs` solo
   se `keystore.properties` esiste, così la build di debug continua a funzionare
   senza chiavi.

4. Rimuovere `android:usesCleartextTraffic="true"` da
   `app/src/main/AndroidManifest.xml` e usare un URL `https://`.

5. `gradle assembleRelease` e distribuire l'APK (o un AAB per il Play Store).

### Note sul client

- Token e base URL sono in `SharedPreferences` tramite `SessionStore`; il token
  scade secondo `TOKEN_TTL_SECONDS`, alla 401 l'app torna al login.
- Il client richiede `INTERNET`; nessun permesso storage o location.
- Per pubblicare sul Play Store servono `versionCode`/`versionName` aggiornati e
  la policy sulla privacy (dati: username, nome visualizzato, formazioni).

