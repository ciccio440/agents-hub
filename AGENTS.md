# AGENTS.md — HUB // UFFICIO

Hub personale per agenti IA: un "ufficio" in pixel art su canvas (160x120) con un omino per agente alla sua scrivania, chat in streaming, Web Push per errori e notifiche proattive. PWA installabile su iPhone, servita dal PC via Tailscale.

## Regole non negoziabili

- **Zero build step**: nessun bundler, transpiler, framework, npm script di build. Il browser carica ES modules nativi (`<script type="module">`). Non introdurre Vite/webpack/React/Tailwind.
- **Dipendenze**: solo `ws` e `web-push`, solo lato bridge. `public/` non deve mai importare da `node_modules` né da CDN: deve restare servibile come file statici.
- **Un solo processo**: `bridge/server.js` serve statico + WebSocket + API. Niente Docker, PM2 o processi paralleli.
- **`.env` via flag**: Node ≥ 22.3 → `node --env-file-if-exists=.env` (vedi `npm start`). Non aggiungere `dotenv` né codice di caricamento env.
- **Segreti solo in `.env`** (mai committato): `NVIDIA_API_KEY`, `ACCESS_TOKEN`, `VAPID_*`. MAI nel frontend, MAI in README/AGENTS.
- **Tema scuro sempre**: `color-scheme: dark`, `background_color`/`theme_color` del manifest scuri, `html/body` scuri nel CSS. Mai sfondo chiaro, nemmeno durante il caricamento (no flash), mai `prefers-color-scheme: light`.
- **Palette**: fondo `#0A0A0A`, testo bianco sporco `#E8E6E3`, 3 grigi (`#2A2A2A`/`#3A3A3A`/`#6B6B6B`), accento `#D97757` (agenti attivi + elementi interattivi), `#FF3B30` **solo** per errori.
- **Zero transizioni morbide**: niente `transition`, niente animazioni fluide; solo animazioni a scatti. Unica eccezione: il cursore lampeggiante.
- **Pixel art nel codice**: sprite e font 3x5 in `public/js/sprites.js`; nessun asset esterno per la scena. Le uniche immagini sono le icone PWA, generate a runtime da `bridge/icons.js` (in `public/icons/`, gitignored: non committarle).
- **Canvas**: 160x120 nativo, `image-rendering: pixelated`, ciclo a 120 ms (~8 fps). Non aumentare la risoluzione nativa né ingrandire con `ctx.scale`.
- **Il bridge non va esposto su internet**: gira su localhost/Tailscale e l'accesso passa dal token `ACCESS_TOKEN` → cookie di sessione firmato.

## Comandi

- Avvio: `npm start` → `node --env-file-if-exists=.env bridge/server.js` → http://localhost:8080
- HTTPS per l'iPhone: `tailscale serve --bg 8080` (verifica: `tailscale serve status`)
- Chiavi push (una volta): `npx web-push generate-vapid-keys` → incolla in `.env`
- Rigenerare icone: `npm run icons`
- Non esistono comandi di test/lint/build: la verifica è manuale (sezione finale). Non aggiungere bundler o test runner: le dipendenze restano due.
- `data/` è stato runtime (agents, history, subscriptions, errori): gitignored, non cancellarlo a mano mentre il bridge gira.

## Struttura (file piccoli, una responsabilità)

- `bridge/server.js` — HTTP statico + API REST + upgrade WebSocket
- `bridge/realtime.js` — protocollo WS, broadcast, chat in streaming, notifica proattiva
- `bridge/nim.js` — client NIM OpenAI-compatibile + tassonomia errori
- `bridge/queue.js` — coda seriale (1 richiesta alla volta) + retry con backoff
- `bridge/store.js` — persistenza JSON in `data/`, assegnazione scrivanie (`assignDesk`, max `MAX_DESKS` = 4 agenti; oltre → 409)
- `bridge/auth.js` — token + cookie di sessione stateless (HMAC)
- `bridge/push.js` — Web Push (web-push) · `bridge/icons.js` — PNG generati nel codice
- `bridge/claude.js` — placeholder Claude Code headless, disattivato (`CLAUDE_CODE_ENABLED=false`)
- `bridge/voice.js` — solo hook STT/TTS (non implementati)
- `public/js/office.js` — scena canvas isometrica, 4 scrivanie (`DESKS`, allineate a `MAX_DESKS`) · `public/js/sprites.js` — pixel art e font
- `public/js/chat.js`, `agents.js`, `errors.js`, `push.js`, `voice.js`, `api.js`, `state.js`, `bus.js`, `app.js` — client

## Protocollo WebSocket (`/ws`, cookie di sessione obbligatorio)

- Client → server: `chat {agentId,message}`, `agent:state {agentId,state}`, `agent:model {agentId,model}`, `voice:start|voice:chunk|voice:end`, `ping`
- Server → client: `hello {agents,push}`, `agents {agents}`, `agent:state {agentId,state}`, `chat:delta`, `chat:done`, `chat:retry`, `error {agentId,error{kind,message,retryable}}`, `notice {agentId,message,kind}`
- Stati omino: `idle | listening | thinking | speaking | alert | entering`
- Tipi errore: `rate_limit | timeout | auth | network | claude | disconnected | unknown`

## Modelli

- Endpoint OpenAI-compatibile: `https://integrate.api.nvidia.com/v1`; chiave in `NVIDIA_API_KEY` (`.env`).
- Modello di default `nvidia/nemotron-3.5-bolt-e4b`; override per singolo agente con `NIM_MODEL` o col campo modello dell'agente (modificabile anche dalla chat).
- **Elenco modelli reale**: `bridge/models.js` interroga `GET /v1/models` e classifica i modelli per capacità chat reale. L'elenco grezzo di NVIDIA contiene embedding, guard, encoder e modelli non allocati per l'account: vengono scartati. Ogni modello è marcato `verified` (testato), `flaky` (rotazione backend) o `candidate`, con il flag `slow` per quelli che impiegano decine di secondi.
- Endpoint per il frontend: `GET /api/models` → `{models, default}`. Cache 5 minuti; `?refresh=1` forza la rilettura.
- `reasoning_effort: "low"` (accettati `low|high|max`): inviato solo ai modelli che lo tollerano.
- I modelli che emettono solo `reasoning_content` (Nemotron, Laguna) vengono letti come fallback: senza questo la chat resta muta.
- Lo storico viene normalizzato (ruoli alternati): due `user` consecutivi non confondono il provider.
- **Coda seriale**: mai più di una richiesta in contemporanea (`bridge/queue.js`).
- Retry automatico **solo** su 429, timeout e rotazione backend (404 "Function not found for account"): max 3 tentativi, backoff esponenziale (~1s, ~2s). 401/403 non si ritentano.
- La rotazione backend di NVIDIA e' transitoria: lo stesso modello risponde 200 al tentativo successivo, quindi va ritentata.
- Claude Code headless è un segnaposto isolato: non chiamarlo finché `CLAUDE_CODE_ENABLED` non è `true`.

## Errori, log, notifiche

- 429/timeout → retry automatico; poi banner `[ERROR]` in italiano, "!" rosso sull'omino, Web Push anche ad app chiusa.
- 401/403 → "chiave non valida": niente retry, il banner spiega cosa correggere.
- Ogni errore finisce in `data/errors.json` ed è consultabile in app dal tasto `[LOG]`.
- Web Push (non ntfy): subscription in `data/subscriptions.json`; il tap sulla notifica apre `/agente/<id>`.
- Su iOS la push funziona solo sulla PWA **installata** e dopo un tocco utente: il tasto `[PUSH]` va premuto dall'app aperta.
- `ACCESS_TOKEN` assente in `.env` → il bridge genera un token casuale e lo stampa in console a ogni avvio.

## UI (stile terminale + Nothing OS)

- Etichette in maiuscolo tra parentesi quadre: `[LINK]`, `[IDLE]`, `[RIPROVA]`.
- Monospazio ovunque; titoli con `letter-spacing`. Nessun font esterno: se si aggiunge un font a matrice di puntini, deve essere **incluso nel repo** con licenza libera, mai CDN.
- Linee sottili (`1px`), angoli netti, nessun riquadro decorativo, tanto spazio vuoto.
- Ogni elemento deve avere uno scopo; se non serve, toglilo.

## Verifica manuale

1. `npm start` → apri `http://localhost:8080` e fai login con il token di `.env`.
2. Tasto `+` → crea un agente: deve entrare dalla porta e sedersi a una scrivania libera.
3. Tocca l'omino → si apre la chat; senza `NVIDIA_API_KEY` deve comparire il banner `[auth]`.
4. `[LOG]` → l'errore deve comparire nel log consultabile.
5. `tailscale serve --bg 8080` → apri l'URL HTTPS dall'iPhone, "Aggiungi alla schermata Home", poi `[PUSH]`.
