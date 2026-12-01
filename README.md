# FantaTennis

Lega fantatennis: backend REST Node/TypeScript con SQLite e client Android
nativo in Jetpack Compose.

```
fantatennis/
├── server/    API REST (Express 5, node:sqlite, Zod), motore di calcolo
├── android/   app Compose Material 3 (login, tornei, formazione, classifica)
└── docs/      regolamento codificato e note di deploy
```

## Backend

Requisiti: **Node.js >= 22.5** (usa `node:sqlite`, nessuna dipendenza nativa).

```bash
cd server
npm install
npm run seed          # 40 tennisti, 5 utenti, 4 rose, 3 tornei (il primo già calcolato)
npm run dev           # http://localhost:3000
```

Comandi utili:

| Comando | Effetto |
|---|---|
| `npm run dev` | server con reload (`tsx watch`) |
| `npm run build` | compila in `dist/` e copia `schema.sql` |
| `npm start` | esegue `dist/index.js` |
| `npm test` | 49 test (scoring, formazione, API end-to-end) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run seed:reset` | ricrea il database demo da zero |

Variabili: `PORT` (3000), `DB_PATH` (`data/fantatennis.db`), `JWT_SECRET`,
`TOKEN_TTL_SECONDS`. Dettagli in [docs/deploy.md](docs/deploy.md).

Credenziali demo del seed:

| utente | password | ruolo |
|---|---|---|
| `presidente` | `presidente123` | PRESIDENT |
| `mario` | `password123` | PLAYER |
| `lucia`, `gino`, `sara` | `password123` | PLAYER |

Solo il presidente può creare tornei, caricare i risultati settimanali,
generare gli accoppiamenti e calcolare le partite.

## App Android

Requisiti: JDK 17+ (lo JBR di Android Studio va bene), Android SDK 37.

```bash
cd android
JAVA_HOME=/snap/android-studio/current/jbr ANDROID_HOME=$HOME/Android/Sdk \
  /home/roberto/.local/gradle-9.8.2/bin/gradle assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

- Server API configurabile nel login; default `http://10.0.2.2:3000`
  (emulatore → localhost del PC). Su dispositivo fisico usare l'IP del PC.
- Token JWT e URL sono salvati in `SharedPreferences`; con 401 l'app torna al
  login.
- Schermate: login, tornei (con formazione e risultati), rosa, classifica.
  La formazione mostra 3 set (ATP/Masters 1000) o 5 (Slam), 3 tennisti per set,
  due riserve ordinate, esclude i tennisti già schierati e applica la formazione
  ereditata quando presente.
- Il pulsante "Calcola risultato" compare solo per il presidente.

## Regole

Il dettaglio di punteggio, tie-break, riserve, eredità della formazione e
criteri di classifica è in [docs/regolamento.md](docs/regolamento.md).

## Test

```bash
cd server && npm test          # vitest: 49 test verdi
cd server && npm run typecheck
```

I test API usano un database SQLite in memoria e una porta effimera, quindi non
toccano `data/fantatennis.db` né richiedono un server già avviato.
