# HUB // UFFICIO

Hub personale per agenti IA. Un ufficio in pixel art: ogni agente è un omino alla sua scrivania, e lo si chiama toccandolo. PWA installabile su iPhone, servita dal PC via Tailscale.

## Requisiti

- Node ≥ 22.3 (testato su Node 26)
- Tailscale installato e attivo sul PC (per l'accesso dall'iPhone)

## Setup (Windows, PowerShell)

```powershell
npm install
Copy-Item .env.example .env
notepad .env
```

In `.env` serve:

- `ACCESS_TOKEN` — token con cui fai login dalla PWA (stringa lunga e casuale)
- `NVIDIA_API_KEY` — chiave NVIDIA NIM per l'endpoint `https://integrate.api.nvidia.com/v1`

## Avvio

```powershell
npm start
```

Output atteso:

```
[HUB] bridge in ascolto su http://localhost:8080
[HUB] agenti: 0 · push: disattivata (VAPID mancanti)
[HUB] nvidia api key: presente · modello: nvidia/nemotron-3.5-bolt-e4b
```

Apri `http://localhost:8080`, inserisci il token, premi `[ENTRA]`.

## Notifiche push (Web Push, non ntfy)

```powershell
npx web-push generate-vapid-keys
```

Copia `VAPID_PUBLIC_KEY` e `VAPID_PRIVATE_KEY` in `.env`, riavvia il bridge, poi nell'app premi la campanella in alto.
Su iOS la push funziona solo sulla PWA installata (Safari → Condividi → "Aggiungi alla schermata Home") e dopo un tocco esplicito.

## Accesso dall'iPhone

```powershell
tailscale serve --bg 8080
tailscale serve status
```

Apri l'URL HTTPS mostrato (es. `https://macchina.tailnet.ts.net`) dall'iPhone, accedi col token, installa la PWA.
Il bridge resta su localhost: non è esposto su internet.

## Scelta del modello

In chat e in creazione agente c'è una select con i modelli NVIDIA **realmente disponibili** per la tua chiave.

L'elenco non è scritto a mano: `bridge/models.js` chiama `GET /v1/models` di NVIDIA e scarta ciò che non può fare chat — embedding, guard di sicurezza, encoder vision-only, detector — più i modelli che per l'account rispondono 404 o vanno in timeout.

Ogni voce è marcata secondo la sua affidabilità:

- senza etichetta — verificato, testato con una chiamata reale
- `· lento` — funziona, ma servono decine di secondi
- `· instabile` — funziona a intermittenza, il backend ruota
- `· non verificato` — candidato noto, non ancora testato

La scelta vale per il singolo agente e viene salvata con lui.

## Claude Code headless (opzionale, disattivato)

In `.env`:

```
CLAUDE_CODE_ENABLED=true
```

Il modulo è isolato in `bridge/claude.js`; per ora è solo un segnaposto.

## Struttura

```
bridge/   server.js realtime.js nim.js models.js queue.js store.js auth.js push.js icons.js claude.js voice.js
public/   index.html style.css manifest.webmanifest sw.js js/
data/     agents.json history.json subscriptions.json errors.json  (generati, gitignored)
```

## API

| Metodo | Endpoint | Descrizione |
| --- | --- | --- |
| POST | `/api/login` | `{token}` → cookie di sessione |
| POST | `/api/logout` | revoca il cookie |
| GET | `/api/state` | agenti, ultimi errori, stato push |
| POST | `/api/agents` | crea un agente `{name, role, tasks, model}` |
| GET | `/api/models` | modelli NVIDIA disponibili per la chat (`?refresh=1` rilettura) |
| GET | `/api/history?agent=<id>` | cronologia chat |
| GET | `/api/errors` | log errori |
| POST | `/api/push/subscribe` | salva la subscription Web Push |

WebSocket su `/ws` (richiede il cookie di sessione): protocollo descritto in `AGENTS.md`.
