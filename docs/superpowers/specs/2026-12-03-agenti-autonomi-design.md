# Agenti autonomi, progetti e chat veloce — design

Data: 2026-12-03 · Branch di partenza: `ufficio-iso-fix`

## Intento

Gli agenti dell'ufficio smettono di essere solo chat: ognuno segue un progetto
(una cartella del PC) e, da solo, propone idee concrete da aggiungere. L'utente
decide dall'iPhone cosa farne: parlarne con l'agente, farla realizzare a un
agente di codice (Claude Code o GLM via OpenCode, lanciati da Paseo) oppure
scartarla. In piu' una chat veloce e usa-e-getta, senza agente.

## Obiettivi

- Scegliere dall'app un progetto per agente, sfogliando le cartelle del PC.
- Ogni agente con progetto propone un'idea ogni 6 ore (mai 23:00–08:00), piu'
  il tasto "Proponi ora".
- Proposta → notifica push + "!" sull'omino + card con tre azioni:
  Parliamone / Realizza / Scarta.
- "Realizza" sceglie l'esecutore dai limiti di Claude e lancia `paseo run` in
  un worktree git; a fine lavoro push con riassunto e branch.
- Chat veloce: un tasto in alto, nessuna scrivania, nessun salvataggio.

## Non-obiettivi

- L'agente che propone non modifica mai file: solo lettura.
- Nessun merge automatico: il branch resta li', decide l'utente.
- Nessun caricamento di file dall'iPhone (Safari non sceglie cartelle intere).
- Non si ricostruisce tutta l'app Paseo: nell'ufficio solo diario, scrivi e
  ferma del lavoro lanciato da una proposta.

## Anti-obiettivi (fallimento anche se "funziona")

- Le proposte bloccano o rallentano molto la chat dell'utente.
- Un esecutore scrive sul branch principale di un progetto.
- Il browser delle cartelle permette di uscire da `PROJECTS_ROOT` o di leggere
  file fuori dal progetto scelto.
- Notifiche a raffica: piu' di una proposta in attesa per agente.

## Vincoli (da AGENTS.md)

Zero build, dipendenze solo `ws` e `web-push`, un solo processo, segreti solo in
`.env`, tema scuro, stile Nothing OS, bridge solo su Tailscale. Paseo e
Claude Code sono CLI gia' installate sul PC, lanciate con `child_process`: non
sono dipendenze npm.

## Approcci considerati (esecuzione delle idee)

- **A. Tutto via Paseo — scelto dall'utente.** Il bridge lancia `paseo run`
  con provider `claude` oppure `opencode/nvidia/z-ai/glm-5.3-flash`, `--cwd`
  progetto, `--new-workspace worktree`. Il lavoro e' visibile e controllabile
  dall'app Paseo; il bridge resta piccolo. Richiede il demone Paseo acceso.
- B. Il bridge lancia direttamente `claude -p` / `opencode run --worktree`.
  Niente Paseo, ma seguire/fermare il lavoro va costruito nell'ufficio.
- C. Il bridge fa scrivere file a GLM con tool propri. Scartato: nessuna prova
  del codice, piu' codice nostro, rischio di rompere i progetti.

## Decisioni dell'utente

1. **Progetto**: cartella del PC scelta dall'app, sotto `PROJECTS_ROOT` (.env).
2. **Proposte**: ogni 6 ore per agente, mai di notte, + "Proponi ora".
3. **Concorrenza**: al massimo **3 agenti** che elaborano una proposta nello
   stesso momento.
4. **Azioni sulla proposta**: Parliamone (chat con l'idea gia' inserita),
   Realizza, Scarta.
5. **Scelta dell'esecutore**: Claude Code se il limite settimanale e' ≤ 70% e
   quello di 5 ore e' ≤ 80%; altrimenti OpenCode con GLM 5.3 Flash. Entrambi
   via Paseo.
6. **Chat veloce**: si apre da un tasto in alto, sparisce alla chiusura.
7. **Notifiche raggruppate**: proposte arrivate a meno di un minuto l'una
   dall'altra → una sola push ("3 nuove proposte: Pixel, Bit, Nova") che apre
   la lista proposte; una proposta sola → push normale verso la chat
   dell'agente. Le push di fine lavoro restano singole.
8. **Lavoro visibile nell'app**: schermata "Lavoro" con diario in diretta,
   campo per scrivere all'agente e tasto Ferma.

## Design

### Configurazione (.env)

- `PROJECTS_ROOT` — cartella base sfogliabile (es. `D:\`). Assente → la
  funzione progetti e' disattivata e l'app lo dice.
- `CLAUDE_CODE_ENABLED` resta l'interruttore: `false` → si usa sempre GLM.

### Progetti

- Campo `project` (percorso assoluto) sull'agente, in `data/agents.json`.
- `GET /api/fs?path=` → sottocartelle (solo directory, niente file), con
  `path.resolve` + controllo che resti sotto `PROJECTS_ROOT` (stesso schema di
  `serveStatic`). Nasconde cartelle di sistema e quelle che iniziano con `.`.
- Nella chat dell'agente: riga "Progetto: <nome>" con tasto per cambiarlo;
  vista "Scegli progetto" nel foglio esistente (stesso pattern di
  `view-create`/`view-log`).

### Contesto del progetto (lettura)

Il bridge costruisce un riassunto testuale limitato (~12 KB): albero delle
cartelle (2 livelli, saltando `node_modules`, `.git`, `dist`, `build`, `data`),
README, manifest (`package.json`, `project.godot`, `pyproject.toml`, ...),
`git log --oneline -15` se e' un repo. Mai `.env` o file che sembrano segreti.

### Scheduler delle proposte

- Nel bridge, un timer ogni 10 minuti: per ogni agente con progetto, se sono
  passate ≥ 6 ore dall'ultima proposta, non e' notte (23–08 ora locale del PC)
  e non ha una proposta in attesa → in coda.
- Concorrenza massima 3 elaborazioni. Le chiamate NIM delle proposte usano una
  corsia separata dalla coda seriale della chat (che resta a 1): la chat non
  aspetta mai le proposte. 429/timeout → stesso `withRetry`. AGENTS.md va
  aggiornato: "una richiesta alla volta per la chat, fino a 3 per le proposte".
- "Proponi ora" salta il controllo delle 6 ore e della notte, non quello della
  proposta in attesa.
- Modello: quello dell'agente (o il default). Prompt: ruolo + compiti
  dell'agente, contesto del progetto, ultime 10 proposte scartate ("non
  riproporre"); risposta JSON `{title, why, files[], effort: piccolo|medio|grande, prompt}`
  dove `prompt` e' il testo da dare all'esecutore.

### Proposte

- `data/proposals.json`: `{id, agentId, project, title, why, files, effort,
  prompt, status: pending|discussed|running|done|failed|discarded, createdAt,
  run?: {executor, paseoId, branch, summary}}`.
- Nuova proposta → omino "!" e WS `notice` subito; la push passa da un
  raccoglitore: attende 60 s dalla prima proposta, poi manda una push sola
  (una proposta → titolo agente + idea, deep link `/agente/<id>`; piu'
  proposte → "N nuove proposte: nomi", deep link `/proposte`).
- Vista "Proposte" nel foglio: elenco delle proposte in attesa e in corso di
  tutti gli agenti (tocco → chat dell'agente o schermata Lavoro).
- In chat dell'agente: card della proposta in testa con i tre tasti.
  - **Parliamone**: inserisce la proposta come messaggio di contesto nella
    chat dell'agente e apre il campo.
  - **Scarta**: status `discarded`, entra nella lista "non riproporre".
  - **Realizza**: vedi sotto.

### Realizzazione via Paseo

1. Limiti: `claude -p "ok" --model haiku --output-format stream-json --verbose`
   e lettura dell'evento `rate_limit_event.rate_limit_info.unifiedWindows`
   (`five_hour.utilization`, `seven_day.utilization`, valori 0–1). Verificato
   il 2026-12-03 con Claude Code 2.1.335. Se la lettura fallisce → GLM.
2. `paseo run --no-wait --json --provider <claude | opencode/nvidia/z-ai/glm-5.3-flash>
   --cwd <progetto> --new-workspace worktree --new-branch hub/<slug-proposta>
   --title "<agente>: <titolo>" "<prompt>"`.
3. Il bridge segue il lavoro (`paseo wait <id>` / `paseo inspect <id> --json`);
   a fine lavoro status `done`/`failed`, push "[Agente] Fatto: <titolo> —
   branch hub/<slug>" con l'ultimo messaggio dell'esecutore come riassunto.
4. Al massimo 3 realizzazioni contemporanee; la quarta aspetta.
5. Progetto che non e' un repo git → "Realizza" disattivato con spiegazione
   (il worktree e' la protezione del branch principale).

### Schermata "Lavoro"

- Si apre dalla card di una proposta `running`/`done`/`failed` o dalla push di
  fine lavoro (deep link `/lavoro/<proposalId>`).
- Diario: il bridge esegue `paseo logs <id> -f` (un processo per lavoro
  osservato, chiuso quando nessun client guarda piu' e il lavoro e' finito) e
  inoltra le righe via WS `work:log {proposalId, line}`; all'apertura manda lo
  storico con `paseo logs <id>`. Righe del testo dell'agente → bolle;
  righe `[User]` → bolla utente; righe `[Strumento] arg` → riga piccola grigia.
  LED rosso lampeggiante finche' il lavoro e' attivo.
- Scrivi: campo + microfono come la chat → WS `work:send` → `paseo send <id> "<testo>"`.
- Ferma: `paseo stop <id>`; il branch resta, status `failed` con nota "fermato".
- Argomenti sempre passati come array a `spawn` (mai stringa di shell): il
  testo dell'utente non diventa mai un comando.

### Chat veloce

- Tasto nell'header (icona nuova in `dots.js`), apre la vista chat senza
  agente: titolo "Chat veloce", selettore modello, microfono incluso.
- WS `chat:quick {id, messages}`: storico tenuto solo nel client e rimandato a
  ogni turno; il bridge non salva nulla in `data/`. Passa dalla coda seriale
  della chat. Chiusura del foglio → storico perso.

## Ufficio 3D (sostituisce la scena isometrica 2.5D)

Scelto dall'utente sulla bozza `.superpowers/brainstorm/.../ufficio-b3.html`
(direzione "B, volumi").

- Canvas 2D con un mini motore 3D scritto a mano (proiezione prospettica,
  facce di box ordinate per profondita', luce piatta): niente WebGL, niente
  librerie. Sostituisce `public/js/office.js`; `sprites.js` resta per cio' che
  usa ancora il font 3x5 (o va tolto se non serve piu').
- Stile: solidi a facce piatte nei grigi Nothing, rosso solo per schermo/visore
  di chi lavora o ha una domanda, pavimento `#141414`, sfondo nero.
- 4 scrivanie (2 file), omini seduti **rivolti verso la camera** (schermi bassi
  tipo portatile per non coprire le facce).
- Camera: a riposo **frontale** agli omini; trascinando si gira (±60° in
  orizzontale, inclinazione 0.22–1.15 rad) e al rilascio **torna da sola** in
  ~0.55 s con rallentamento finale.
- Punto "Tu" (cerchio rosso) davanti, lato camera.
- Omini articolati (cosce, stinchi, busto, testa, visore, braccia) con
  animazioni fluide a 60 fps:
  - lavora: chino, braccia che battono, schermo e visore rossi;
  - libero: respira, muove appena la testa;
  - ha una domanda/proposta: si alza (sedia che scorre indietro), si gira,
    corridoio centrale, si ferma davanti a "Tu" girato verso la camera, visore
    rosso, saluta con il braccio, "!" che lampeggia a scatti;
  - risposta data / proposta decisa: torna, si gira verso lo schermo, si
    risiede (sedia che rientra);
  - nuovo agente: entra dal fondo e si siede; licenziato: si alza ed esce.
- Tocco su un omino (hit test sulla sua etichetta/figura) → apre la sua chat,
  o la proposta se e' in piedi davanti a te.
- Etichette nome+stato sopra la testa, disposte senza sovrapporsi.
- Regola AGENTS.md aggiornata: la scena 3D e il ritorno della camera sono
  fluidi; LED, cursore e "!" restano a scatti; il misuratore resta a scatti.
  `prefers-reduced-motion` → niente camminate (teletrasporto alla
  destinazione), niente ritorno animato della camera.

## Lasciato al builder

- Formato del diario: verificato `paseo logs <id>` (testo, righe `[User]`,
  `[Search]`, `[Write] <path>`); controllare anche `--json` e `-f`.
- Formato esatto dell'output JSON di `paseo run/inspect` (verificarlo con
  una prova vera) e come estrarre l'ultimo messaggio come riassunto.
- Elenco preciso delle cartelle nascoste nel browser e dei file "segreti".
- Layout dettagliato della card proposta e della vista cartelle, nello stile
  Nothing esistente.
- Ripresa dei lavori Paseo in corso dopo un riavvio del bridge (minimo:
  rileggere le proposte `running` e interrogare Paseo all'avvio).
