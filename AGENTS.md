# AGENTS.md — HUB // UFFICIO

Hub personale per agenti IA: un "ufficio" 3D a volumi su canvas con un omino per agente alla sua scrivania, chat in streaming, Web Push per errori e notifiche proattive. Ogni agente segue un progetto del PC, propone da solo migliorie e, se approvi, le fa realizzare in un branch separato (Paseo con Claude Code o GLM). PWA installabile su iPhone, servita dal PC via Tailscale.

## Regole non negoziabili

- **Zero build step**: nessun bundler, transpiler, framework, npm script di build. Il browser carica ES modules nativi (`<script type="module">`). Non introdurre Vite/webpack/React/Tailwind.
- **Dipendenze**: solo `ws` e `web-push`, solo lato bridge. `public/` non deve mai importare da `node_modules` né da CDN: deve restare servibile come file statici.
- **Un solo processo**: `bridge/server.js` serve statico + WebSocket + API. Niente Docker, PM2 o processi paralleli.
- **`.env` via flag**: Node ≥ 22.3 → `node --env-file-if-exists=.env` (vedi `npm start`). Non aggiungere `dotenv` né codice di caricamento env.
- **Segreti solo in `.env`** (mai committato): `NVIDIA_API_KEY`, `ACCESS_TOKEN`, `VAPID_*`. MAI nel frontend, MAI in README/AGENTS.
- **Tema scuro sempre**: `color-scheme: dark`, `background_color`/`theme_color` del manifest scuri, `html/body` scuri nel CSS. Mai sfondo chiaro, nemmeno durante il caricamento (no flash), mai `prefers-color-scheme: light`.
- **Palette (Nothing OS)**: fondo nero OLED `#000000`, card `#141414`, campi `#1F1F1F`, testo `#FFFFFF`, secondario `#8C8C8C`, linee `#262626`/`#3A3A3A`. Rosso Nothing `#D71921` = accento: LED "live", agente al lavoro, azione principale. Gli **errori** non usano un colore a parte: blocco **invertito** (bianco, testo nero) + LED rosso che **lampeggia**. Le notifiche normali sono card scure con LED fisso.
- **Zero transizioni morbide nell'interfaccia**: niente `transition` CSS; LED, cursore e "!" lampeggiano a scatti (`steps(1)`), il misuratore della dettatura si aggiorna a scatti ogni ~90 ms. **Eccezione: la scena 3D** (`office.js`) si muove fluida a 60 fps (omini che camminano, si siedono, scrivono; camera che torna frontale dopo il trascinamento in ~2,2 s con partenza e arrivo dolci). `prefers-reduced-motion` spegne i lampeggi e rende istantanei i movimenti della scena, non il misuratore.
- **Grafica nel codice**: la scena 3D e' disegnata a mano su canvas 2D (`public/js/scene3d.js`: proiezione prospettica, facce piatte, ordinamento del pittore; nessuna libreria 3D); omini a guscio bianco, visore nero, LED rossi in `public/js/workers.js`; font a matrice di punti 5x7 e icone in `public/js/dots.js` (SVG di cerchi). Nessun file di font o immagine esterna. Le uniche immagini sono le icone PWA, generate a runtime da `bridge/icons.js` (in `public/icons/`, gitignored: non committarle).
- **Canvas**: a piena larghezza, alto `min(46vh, 370px)`, disegnato alla densita' del dispositivo con `requestAnimationFrame`. Camera frontale alle scrivanie, "Tu" (punto rosso) davanti: si trascina per girare e torna da sola.
- **Esecuzione delle proposte solo in branch separati**: mai modificare il branch corrente del progetto dell'utente; niente push, niente PR. Progetti non git → niente Realizza.
- **Il bridge non va esposto su internet**: gira su localhost/Tailscale e l'accesso passa dal token `ACCESS_TOKEN` → cookie di sessione firmato.

## Comandi

- Avvio: `npm start` → `node --env-file-if-exists=.env bridge/server.js` → http://localhost:8080
- HTTPS per l'iPhone: `tailscale serve --bg 8080` (verifica: `tailscale serve status`)
- Chiavi push (una volta): `npx web-push generate-vapid-keys` → incolla in `.env`
- Rigenerare icone: `npm run icons`
- Test: `npm test` (`node --test`, solo libreria standard, file in `test/`). Nessun lint/build. Non aggiungere bundler o test runner: le dipendenze restano due. La parte visiva si verifica a mano (sezione finale).
- `data/` è stato runtime (agents, history, subscriptions, errori, proposals): gitignored, non cancellarlo a mano mentre il bridge gira.

## Struttura (file piccoli, una responsabilità)

- `bridge/server.js` — HTTP statico + API REST + upgrade WebSocket
- `bridge/realtime.js` — protocollo WS, broadcast, chat in streaming, notifica proattiva
- `bridge/nim.js` — client NIM OpenAI-compatibile + tassonomia errori
- `bridge/queue.js` — coda seriale (1 richiesta alla volta) + retry con backoff
- `bridge/store.js` — persistenza JSON in `data/`, assegnazione scrivanie (`assignDesk`, max `MAX_DESKS` = 4 agenti; oltre → 409)
- `bridge/auth.js` — token + cookie di sessione stateless (HMAC)
- `bridge/push.js` — Web Push (web-push) · `bridge/icons.js` — PNG generati nel codice
- `bridge/claude.js` — placeholder Claude Code headless, disattivato (`CLAUDE_CODE_ENABLED=false`)
- `bridge/projects.js` — cartelle sotto `PROJECTS_ROOT` (`GET /api/fs`), contesto del progetto per le proposte (albero, README, manifest, `git log`; mai file di segreti)
- `bridge/proposals.js` — una proposta per agente: prompt, parsing del JSON, salvataggio in `data/proposals.json`
- `bridge/scheduler.js` — una proposta ogni 6 ore per agente con progetto (senza progetto non fa nulla), mai 23:00–08:00, al massimo 1 aperta per agente, un'ora di pausa dopo un errore; "Proponi ora"
- `bridge/queue.js` — anche `Lane(3)`: al massimo 3 agenti elaborano proposte e 3 lavori girano insieme
- Chat dell'agente: il prompt include mestiere, progetto e l'idea aperta/in discussione (`chatContext` in `bridge/proposals.js`), perche' lo storico scarta un messaggio dell'agente iniziale e il modello altrimenti non la vedrebbe
- `bridge/jobs.js` — 10 mestieri (UI, UX, ideatore di giochi, artista…) da scegliere dopo il progetto: orientano le idee dell'agente (`agent.job`)
- `bridge/executor.js` — Realizza: legge i limiti di Claude, sceglie Claude Code o GLM, lancia `paseo run` in un worktree sul branch `hub/<slug>`, controlla lo stato ogni 15 s, push a fine lavoro
- `bridge/paseo.js` — avvio della CLI Paseo (`node` + script, niente shell) · `bridge/worklog.js` — diario `paseo logs -f` inoltrato via WS, scrivi e ferma
- `bridge/notify.js` — push raggruppate: proposte entro 60 s in una sola notifica (→ `/proposte`), una sola → `/agente/<id>`, fine lavoro → `/lavoro/<id>`
- `bridge/quick.js` — chat veloce: nessun agente, nessun salvataggio
- `bridge/stt.js` — dettatura: PCM 16 kHz → testo con Whisper large v3 ospitato da NVIDIA (Riva gRPC su `grpc.nvcf.nvidia.com`, HTTP/2 di Node + protobuf a mano, nessuna dipendenza)
- `bridge/voice.js` — solo hook TTS (non implementato)
- `public/js/office.js` — ufficio 3D, 4 scrivanie (`DESKS`, allineate a `MAX_DESKS`); chi ha una proposta aperta si alza e viene da te, chi la realizza scrive · `public/js/scene3d.js` — motore (camera, scatole, proiezione) · `public/js/workers.js` — omini articolati e loro compiti (camminare, sedersi, salutare)
- `public/js/projects.js` — scelta del progetto · `public/js/proposals.js` — card proposta e `/proposte` · `public/js/work.js` — schermata Lavoro (`/lavoro/<id>`) · `public/js/quick.js` — chat veloce; tutte e tre riusano la vista chat (stesso campo e microfono)
- `public/js/dots.js` — font a puntini 5x7 + icone · `public/js/roster.js` — glyph bar (un LED per scrivania) e card agente
- `public/js/voice.js` — dettatura: un solo `getUserMedia` alimenta misuratore e registrazione (ricampionata a 16 kHz), ogni ~2 s una trascrizione parziale compare sopra le colonne, allo stop quella finale va nel campo (non parte da sola). Se il microfono non registra o arriva muto, la diagnostica (stato del contesto audio, campioni, traccia, versione iOS) va in `POST /api/voice-log` → log errori "Dettatura". Niente Web Speech API: nelle PWA installate su iPhone non funziona
- `public/js/chat.js`, `agents.js`, `errors.js`, `push.js`, `voice.js`, `api.js`, `state.js`, `bus.js`, `app.js` — client

## Protocollo WebSocket (`/ws`, cookie di sessione obbligatorio)

- Client → server: `chat {agentId,message}`, `chat:quick {model,messages}`, `agent:state {agentId,state}`, `agent:model {agentId,model}`, `proposal:now {agentId}`, `proposal:run|proposal:discuss|proposal:discard {id}`, `work:open|work:close|work:stop {proposalId}`, `work:send {proposalId,text}`, `voice:start|voice:chunk|voice:end`, `ping`
- Server → client: `hello {agents,push,proposals}`, `agents {agents}`, `proposals {proposals}`, risposta a chi chiede `proposal:* {…,result}`, `work:log {proposalId,reset,items}`, `quick:delta|quick:done|quick:error`, `agent:state {agentId,state}`, `chat:delta`, `chat:done`, `chat:retry`, `error {agentId,error{kind,message,retryable}}`, `notice {agentId,message,kind}`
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
- **Dettatura**: `POST /api/stt` (sessione obbligatoria, corpo = PCM Int16 mono 16 kHz grezzo, max 30 s → 413). Whisper su NVCF, function-id in `bridge/stt.js`, stessa `NVIDIA_API_KEY`. Non passa dalla coda seriale della chat: una risposta lunga non deve bloccare la dettatura. Gli errori finiscono in `data/errors.json` come "Dettatura".
- Claude Code headless è un segnaposto isolato: non chiamarlo finché `CLAUDE_CODE_ENABLED` non è `true`.

## Progetti, proposte, lavori

- `PROJECTS_ROOT` in `.env` (es. `D:\`): l'app sfoglia solo sotto questa cartella (fuori → 403); senza → 409.
- Proposta = `{title, why, files, effort, prompt}` dal modello dell'agente; azioni: Parliamone (va in chat), Realizza, Scarta.
- Realizza: Claude Code se il limite settimanale è ≤70% **e** quello di 5 ore è ≤80% (letti da `claude -p … --output-format stream-json`), altrimenti `opencode/nvidia/z-ai/glm-5.3-flash`. Sempre via Paseo (`paseo run --no-wait --json … --new-workspace worktree --new-branch hub/<slug>`); `PASEO_BIN` sovrascrive il percorso della CLI.
- Il lavoro finisce con un commit sul branch: il merge lo decidi tu.


## Errori, log, notifiche

- 429/timeout → retry automatico (la bolla mostra il tentativo); poi banner d'errore invertito in italiano con "Riprova", "!" rosso sull'omino, card agente invertita, Web Push anche ad app chiusa.
- 401/403 → "chiave non valida": niente retry, il banner spiega cosa correggere.
- Ogni errore finisce in `data/errors.json` ed è consultabile in app dal tasto lista (icona a righe) in alto.
- Web Push (non ntfy): subscription in `data/subscriptions.json`; il tap sulla notifica apre `/agente/<id>`.
- Su iOS la push funziona solo sulla PWA **installata** e dopo un tocco utente: il tasto campanella va premuto dall'app aperta (LED rosso = iscritto).
- `ACCESS_TOKEN` assente in `.env` → il bridge genera un token casuale e lo stampa in console a ogni avvio.

## UI (Nothing OS)

- Titoli, nomi agenti e icone nel font a puntini di `dots.js`; il resto in font di sistema (SF Pro su iPhone), frasi normali, niente MAIUSCOLO tra parentesi quadre.
- Widget arrotondati con raggi per gerarchia: widget 24px, card agente 20px, campi 14px, tasti a pillola. Niente ombre, niente gradienti decorativi.
- La **glyph bar** in alto è l'elemento distintivo: 4 LED (uno per scrivania). Spento = libera, bianco = agente libero, rosso = al lavoro, rosso lampeggiante = errore.
- Le scrivanie libere nella griglia sono il tasto per assumere un agente (non c'è un "+" flottante).
- Dettatura: tasto microfono accanto all'invio (invertito mentre ascolta). Il pannello sopra il campo mostra colonne verticali di punti dalla riga centrale: piene al centro (colonna rossa), sempre piu' calme ai lati. Il pannello e' sovrapposto, non nel flusso: il tasto non si sposta sotto il dito. Sopra le colonne il testo trascritto dal vivo. Secondo tocco = ferma e trascrivi ("Trascrivo…"); invio, chiusura chat o app in background = annulla senza trascrivere.
- Tasti di almeno 44px; campi a 16px (niente zoom iOS).
- Ogni elemento deve avere uno scopo; se non serve, toglilo.

## Verifica manuale

1. `npm start` → apri `http://localhost:8080` e fai login con il token di `.env`.
2. Card "Scrivania libera" → crea un agente: deve entrare dalla porta e sedersi alla scrivania (con 4 agenti l'ufficio è pieno: licenziane uno dalla chat).
3. Tocca l'omino o la sua card → si apre la chat; senza `NVIDIA_API_KEY` deve comparire il banner invertito "Chiave non valida".
4. Tasto lista → l'errore deve comparire nel log consultabile.
5. Scegli un progetto git per un agente (tasto Progetto in chat) → "Proponi ora": l'omino si alza e viene da "Tu" con la proposta; Scarta → torna alla scrivania; Realizza → la card mostra esecutore e branch, "Apri il lavoro" mostra il diario; a fine lavoro arriva la push.
6. Tasto fumetto in alto → chat veloce: risponde, e chiudendo sparisce.
7. In chat tocca il microfono, parla, ritocca: le colonne si muovono con la voce, poi "Trascrivo…" e il testo compare nel campo (l'indicatore del microfono del sistema si spegne).
8. `tailscale serve --bg 8080` → apri l'URL HTTPS dall'iPhone, "Aggiungi alla schermata Home", poi la campanella.
