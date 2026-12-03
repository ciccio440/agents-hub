# Agenti autonomi, ufficio 3D e chat veloce — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agenti che seguono un progetto del PC, propongono idee ogni 6 ore, le fanno realizzare a Claude Code o GLM via Paseo (diario visibile in app), in un ufficio 3D a volumi dove gli omini camminano fino all'utente; piu' chat veloce.

**Architecture:** Il bridge aggiunge moduli piccoli (progetti, proposte, scheduler, notifiche raggruppate, esecutore Paseo, chat veloce) agganciati a `server.js` (REST) e `realtime.js` (WS). Le CLI `claude` e `paseo` si lanciano con `child_process.spawn` (argomenti in array). Il client sostituisce la scena isometrica con un motore 3D a facce scritto a mano su canvas 2D e aggiunge viste nel foglio esistente.

**Tech Stack:** Node ≥ 22.3 (ESM, `node:test`), `ws`, `web-push`; client ES modules senza build.

**Spec:** `docs/superpowers/specs/2026-12-03-agenti-autonomi-design.md`

## Global Constraints

- Zero build, dipendenze solo `ws` e `web-push`; test con `node --test` (stdlib, nessun runner aggiunto).
- Segreti solo in `.env`; nuova variabile `PROJECTS_ROOT` (assente → progetti disattivati con messaggio).
- Tema scuro, palette Nothing: `#000000`, `#141414`, `#1F1F1F`, `#FFFFFF`, `#8C8C8C`, `#262626`/`#3A3A3A`, rosso `#D71921`.
- LED, cursore e "!" lampeggiano a scatti (`steps(1)` / 500 ms); scena 3D e ritorno camera fluidi; `prefers-reduced-motion` → niente camminate (salto a destinazione) e niente ritorno animato.
- Proposte: ogni 6 h per agente, mai 23:00–08:00 (ora locale PC), max 1 in attesa per agente, max 3 elaborazioni insieme, corsia separata dalla coda chat (che resta a 1).
- Esecutore: Claude Code se settimanale ≤ 70% **e** 5 h ≤ 80% e `CLAUDE_CODE_ENABLED=true`, altrimenti `opencode/nvidia/z-ai/glm-5.3-flash`; sempre `paseo run` in worktree su branch `hub/<slug>`; max 3 realizzazioni insieme; progetto non git → "Realizza" disattivato.
- Push raggruppate: finestra 60 s; 1 proposta → `/agente/<id>`, piu' → "N nuove proposte: nomi" → `/proposte`; fine lavoro → push singola → `/lavoro/<proposalId>`.
- Testo utente verso CLI sempre come elemento di array a `spawn`, mai shell.
- Copy in italiano, frasi normali.

## Review Focus

1. `GET /api/fs` con `path` fuori da `PROJECTS_ROOT` (`..`, altro disco, `C:\`) → 403, mai elenco. Test in Task 2.
2. Risposta del modello non JSON o JSON incompleto per la proposta → nessuna proposta salvata, errore nel log "Proposte", l'agente riprova al giro successivo. Test in Task 3.
3. `claude` assente o probe fallito/timeout → si usa GLM, nessun crash. Test in Task 6.
4. Bridge riavviato con proposte `running` → ripreso il controllo via Paseo; Paseo spento → status `failed` con nota leggibile. Test in Task 6.
5. Due notifiche nella stessa finestra di 60 s per lo stesso agente (proposta + fine lavoro) → la fine lavoro non viene inghiottita dal raccoglitore. Test in Task 5.

---

### Task 1: Corsie di concorrenza e comando test

**Files:**
- Modify: `bridge/queue.js`, `package.json`
- Test: `test/queue.test.js`

**Interfaces:**
- Produces: `class Lane { constructor(limit: number); run<T>(task: () => Promise<T>): Promise<T>; get active(): number; get waiting(): number }`, `proposalLane = new Lane(3)`, `runLane = new Lane(3)` esportati da `bridge/queue.js`. `queue` (SerialQueue) invariato.

- [ ] Step 1: test `Lane(3)` con 5 task che attendono un deferred: `active === 3`, `waiting === 2`; risolto uno → `active === 3`, `waiting === 1`; un task che lancia libera il posto.
- [ ] Step 2: `npm test` → FAIL (Lane non esiste).
- [ ] Step 3: implementa `Lane`; `package.json` script `"test": "node --test test/"`.
- [ ] Step 4: `npm test` → PASS.
- [ ] Step 5: commit.

### Task 2: Progetti (cartelle del PC)

**Files:**
- Create: `bridge/projects.js`
- Modify: `bridge/config.js` (`projectsRoot: process.env.PROJECTS_ROOT || ''`), `bridge/store.js` (`newAgent` aggiunge `project: ''`), `bridge/server.js`
- Test: `test/projects.test.js` (usa una cartella temporanea `fs.mkdtempSync`)

**Interfaces:**
- Produces:
  - `insideRoot(root: string, target: string): boolean` (confronto su `path.resolve` + `path.relative`, case-insensitive su win32)
  - `listDirs(root: string, target?: string): { root, path, parent: string|null, dirs: {name, path, git: boolean}[] }` — lancia `Error` con `status=403` fuori root, `404` se non esiste. Salta nomi che iniziano con `.` o `$` e `node_modules`, `Windows`, `Program Files`, `Program Files (x86)`, `ProgramData`, `AppData`, `System Volume Information`, `$Recycle.Bin`. Ordinate per nome.
  - `projectContext(dir: string, { maxBytes = 12000 } = {}): string` — albero 2 livelli (salta `node_modules .git dist build data .superpowers`), README*, primo manifest trovato tra `package.json project.godot pyproject.toml Cargo.toml go.mod`, `git log --oneline -15` (via `execFileSync('git', [...], {cwd})`, errori ignorati). Mai file che matchano `/^\.env|secret|credential|\.pem$|\.key$|id_rsa/i`. Tronca a `maxBytes`.
  - `isGitRepo(dir): boolean`
  - REST: `GET /api/fs?path=` → `listDirs` (403/404/409 se `PROJECTS_ROOT` assente con messaggio "Imposta PROJECTS_ROOT in .env"); `PATCH /api/agents/:id` body `{project}` → valida con `insideRoot` + esistenza, salva, broadcast `agents`.

- [ ] Step 1: test: `listDirs(root, root+'/../')` → status 403; `listDirs(root, 'C:\\')` (o `/` su posix) → 403; cartelle `.git`, `node_modules`, `a` → solo `a`; `git` true se contiene `.git`; `projectContext` con `.env` contenente `SEGRETO` → output non contiene `SEGRETO`; contesto ≤ 12000 byte con README enorme.
- [ ] Step 2: `npm test` → FAIL.
- [ ] Step 3: implementa `bridge/projects.js` + route in `server.js` (path `/api/agents/:id` con `PATCH`).
- [ ] Step 4: `npm test` → PASS; `curl` con cookie: `GET /api/fs` → JSON; `GET /api/fs?path=C:\Windows` → 403.
- [ ] Step 5: commit.

### Task 3: Proposte (modello, parsing, persistenza)

**Files:**
- Create: `bridge/proposals.js`
- Modify: `bridge/store.js` (file `proposals.json`; `getProposals()`, `addProposal(p)`, `updateProposal(id, patch)`; `removeAgent` rimuove anche le sue proposte)
- Test: `test/proposals.test.js`

**Interfaces:**
- Consumes: `projectContext` (Task 2), `streamChat` (`bridge/nim.js`), `proposalLane` (Task 1), `withRetry` (`bridge/queue.js`)
- Produces:
  - Proposta: `{id:'p_<hex8>', agentId, project, title, why, files: string[], effort: 'piccolo'|'medio'|'grande', prompt, status: 'pending'|'discussed'|'running'|'done'|'failed'|'discarded', createdAt, run?: {executor:'claude'|'glm', paseoId, branch, summary, note}}`
  - `buildProposalMessages(agent, context: string, discardedTitles: string[]): {role,content}[]` — system in italiano: ruolo+compiti dell'agente, "proponi UNA sola idea concreta per questo progetto", "rispondi solo con JSON {title, why, files, effort, prompt}", elenco "non riproporre".
  - `parseProposal(text: string): {title, why, files, effort, prompt} | null` — prende il primo oggetto JSON nel testo (anche dentro ```json```), richiede `title` e `prompt` stringhe non vuote; tronca title 80, why 400, prompt 4000, files max 12; effort fuori lista → `medio`.
  - `generateProposal(agent): Promise<Proposal|null>` — nel `proposalLane`, con `withRetry`; null → `store.addError({agentName: agent.name, kind:'proposal', message})`.
  - `hasOpenProposal(agentId): boolean` (status `pending` o `discussed`)

- [ ] Step 1: test `parseProposal`: JSON in blocco ```json``` → oggetto; testo senza JSON → null; manca `prompt` → null; `effort:"enorme"` → `medio`; title 200 char → 80. Test `buildProposalMessages` contiene i titoli scartati.
- [ ] Step 2: FAIL. Step 3: implementa. Step 4: PASS.
- [ ] Step 5: commit.

### Task 4: Scheduler e "Proponi ora"

**Files:**
- Create: `bridge/scheduler.js`
- Modify: `bridge/realtime.js` (WS `proposal:now {agentId}`), `bridge/server.js` (avvio `startScheduler()` dopo `listen`)
- Test: `test/scheduler.test.js`

**Interfaces:**
- Consumes: `generateProposal`, `hasOpenProposal` (Task 3), `store`
- Produces:
  - `isNight(date: Date): boolean` → true se ora locale ≥ 23 o < 8
  - `dueAgents(agents, proposals, now: Date): Agent[]` — agenti con `project`, nessuna proposta aperta, nessuna elaborazione in corso, ultima `createdAt` di sue proposte ≤ now − 6 h (o nessuna), non notte
  - `startScheduler({ intervalMs = 600000 } = {})`, `proposeNow(agentId): Promise<'started'|'busy'|'open'|'no-project'>`
  - Effetti: a proposta creata → `broadcast({type:'proposals', proposals})`, `setAgentState(agentId,'alert')`, `notifyProposal(proposal, agent)` (Task 5). Mentre elabora → `setAgentState(agentId,'thinking')`, poi `idle` se nulla.
  - WS client→server `proposal:now`; server→client `proposals {proposals}` (anche in `hello`).

- [ ] Step 1: test `isNight` su 22:59 false, 23:00 true, 07:59 true, 08:00 false; `dueAgents`: senza project escluso, con pending escluso, ultima a 5h59 escluso, 6h00 incluso, di notte nessuno.
- [ ] Step 2: FAIL. Step 3: implementa. Step 4: PASS.
- [ ] Step 5: commit.

### Task 5: Notifiche raggruppate

**Files:**
- Create: `bridge/notify.js`
- Modify: `bridge/push.js` (payload accetta `url`), `public/sw.js` (`data.url = payload.url || (agentId ? /agente/<id> : '/')`, bump `CACHE`), `bridge/server.js` (`serveStatic`: anche `/proposte` e `/lavoro/` → index.html)
- Test: `test/notify.test.js` (con `mock.timers` di `node:test`)

**Interfaces:**
- Produces: `createBatcher({ delayMs = 60000, send })` → `{ add(proposal, agent) }`; `send({title, body, agentId, url, tag})`. Export `notifyProposal(proposal, agent)` (istanza con `sendPush`) e `notifyRunDone(proposal, agent)` (push immediata, fuori dal raccoglitore: titolo `[Nome]`, body `Fatto: <titolo> (branch <branch>)` o `Non riuscito: <titolo>`, url `/lavoro/<id>`).
  - 1 proposta → title `[Nome]`, body `Nuova idea: <titolo>`, url `/agente/<agentId>`; ≥2 → title `HUB`, body `3 nuove proposte: Pixel, Bit, Nova`, url `/proposte`.

- [ ] Step 1: test: due `add` a 10 s di distanza → una sola `send` dopo 60 s dal primo con body "2 nuove proposte: A, B"; una sola `add` → url `/agente/a1`; `notifyRunDone` chiamata dentro la finestra → `send` immediata separata.
- [ ] Step 2: FAIL. Step 3: implementa. Step 4: PASS.
- [ ] Step 5: commit.

### Task 6: Esecutore (limiti Claude + Paseo)

**Files:**
- Create: `bridge/executor.js`
- Modify: `bridge/realtime.js` (WS `proposal:run|discuss|discard {id}`), `bridge/server.js` (all'avvio `resumeRuns()`)
- Test: `test/executor.test.js`

**Interfaces:**
- Consumes: `store`, `runLane`, `notifyRunDone`, `isGitRepo`
- Produces:
  - `parseRateLimits(streamJson: string): {fiveHour:number, sevenDay:number} | null` — prima riga `type:"rate_limit_event"`, valori da `rate_limit_info.unifiedWindows.{five_hour,seven_day}.utilization` (0–1).
  - `chooseExecutor(limits|null, claudeEnabled: boolean): 'claude'|'glm'` — claude solo se enabled e `sevenDay ≤ 0.70` e `fiveHour ≤ 0.80`.
  - `readClaudeLimits(): Promise<limits|null>` — `spawn(config.claude.bin, ['-p','ok','--model','haiku','--output-format','stream-json','--verbose'])`, timeout 60 s, errori → null.
  - `branchFor(proposal): string` → `hub/` + slug ascii del titolo (max 40, `-`) + `-` + ultime 4 cifre dell'id.
  - `paseoArgs(proposal, executor): string[]` → `['run','--no-wait','--json','--provider', executor==='claude' ? 'claude' : 'opencode/nvidia/z-ai/glm-5.3-flash','--cwd', project,'--new-workspace','worktree','--new-branch', branch,'--title', `${agent}: ${title}`, prompt]` (verificare la forma esatta con `paseo run --help` e una prova reale; adattare il test se Paseo usa un altro flag per il modello).
  - `runProposal(id)`: status→`running` subito, poi limiti → executor → `paseo run` → salva `paseoId`; segue con `paseo wait <id>` poi riassunto = ultimo blocco di testo di `paseo logs <id> --tail 40`; status `done`/`failed`; `notifyRunDone`. Errori (paseo assente, exit≠0) → `failed` con `run.note`.
  - `discussProposal(id)`: `store.addMessage(agentId,'assistant', "Idea: <titolo>\n<why>\nFile: …\nLavoro: <effort>")`, status `discussed`.
  - `discardProposal(id)`: status `discarded`, agente → `idle`.
  - `resumeRuns()`: per ogni `running` con `paseoId` riprende il `wait`; senza `paseoId` → `failed` "interrotto dal riavvio".
  - Helper unico `runCli(bin, args, {timeoutMs}) → Promise<{code, stdout, stderr}>` (spawn, mai shell, su Windows `paseo` si risolve con `shell:false` usando `paseo.cmd` → usare `process.platform === 'win32' ? 'paseo.cmd' : 'paseo'` e, se serve, `cmd.exe /d /s /c` NO: preferire il percorso del `.cmd` via `where` all'avvio).

- [ ] Step 1: test `parseRateLimits` sul campione reale (five 0.06, seven 0) → `{fiveHour:0.06, sevenDay:0}`; testo senza evento → null. `chooseExecutor`: (0.70, 0.80) → claude; (0.71, 0) → glm; (0, 0.81) → glm; null → glm; enabled false → glm. `branchFor({title:'Login sicuro!', id:'p_ab12cd34'})` → `hub/login-sicuro-cd34`.
- [ ] Step 2: FAIL. Step 3: implementa; prova manuale di `paseo run --json` su un repo di prova per fissare il parsing dell'id.
- [ ] Step 4: PASS + prova reale end-to-end su una cartella git temporanea (proposta finta → Realizza → branch creato).
- [ ] Step 5: commit.

### Task 7: Diario del lavoro (WS)

**Files:**
- Create: `bridge/worklog.js`
- Modify: `bridge/realtime.js`
- Test: `test/worklog.test.js`

**Interfaces:**
- Produces:
  - `parseLogLine(line): {kind:'user'|'tool'|'text', text, tool?}` — `[User] x` → user; `[Nome] arg` (Nome = parola con maiuscola) → tool; altro → text.
  - WS: `work:open {proposalId}` → risposta al solo socket `work:log {proposalId, reset:true, lines}` (storico `paseo logs <id>`), poi segue `paseo logs <id> -f` (un processo per proposta, condiviso, chiuso quando nessun socket guarda o il lavoro finisce); `work:close {proposalId}`; `work:send {proposalId, text}` → `paseo send <id> <text>`; `work:stop {proposalId}` → `paseo stop <id>`, status `failed`, note "fermato".

- [ ] Step 1: test `parseLogLine` sui casi del campione (`[User] crea…`, `[Write] D:\x\a.py`, `[Search] **`, `Fatto! Ho creato…`).
- [ ] Step 2: FAIL. Step 3: implementa. Step 4: PASS.
- [ ] Step 5: commit.

### Task 8: Chat veloce (bridge)

**Files:**
- Modify: `bridge/realtime.js`
- Test: `test/quick.test.js`

**Interfaces:**
- Produces: `quickMessages(messages): {role,content}[]` (export da `realtime.js` o modulo `bridge/quick.js`) — ultimi 20, ruoli solo user/assistant, contenuti ≤ 4000, normalizzati come `normalizeHistory`, system "Rispondi in italiano, breve e concreto.". WS `chat:quick {model, messages}` → coda seriale chat → al solo socket `quick:delta {delta}`, `quick:done {message}`, `quick:error {error}`. Nessuna scrittura in `data/`.

- [ ] Step 1: test: 30 messaggi → 20; ruolo `system` dal client scartato; due user di fila accorpati.
- [ ] Step 2–4: FAIL → implementa → PASS.
- [ ] Step 5: commit.

### Task 9: Ufficio 3D (client)

**Files:**
- Create: `public/js/scene3d.js` (camera, proiezione, facce, disegno), `public/js/workers.js` (omino articolato, task di movimento)
- Replace: `public/js/office.js` (stessa API) ; Delete: `public/js/sprites.js`
- Modify: `public/style.css` (`#office` a larghezza piena, altezza `min(52vh, 420px)`), `public/sw.js` (SHELL)

**Interfaces:**
- Consumes: bozza approvata `.superpowers/brainstorm/610-1796304040/content/ufficio-b3.html` (porta il codice, non riscriverlo).
- Produces: `createOffice(canvas, { onSelect })` → `{ setAgents(list), setState(id, state), setAway(id, away: boolean), setWorking(id, working: boolean), select(id) }`.
  - Scrivanie: `DESKS` = `[{x:-2.6,z:-1.8},{x:2.6,z:-1.8},{x:-2.6,z:2.4},{x:2.6,z:2.4}]` per `agent.desk` 0–3.
  - `setAway(true)` → sequenza alza/gira/corridoio/davanti a "Tu"/saluta; `false` → ritorno e seduto. Se un secondo agente e' gia' davanti, si mette accanto (x ± 0.9).
  - Ingresso nuovo agente (`entering`): appare in fondo (z 3.4) e cammina alla scrivania; agente rimosso: si alza ed esce verso il fondo, poi sparisce.
  - Tocco: hit test sul rettangolo dell'etichetta e sul bounding box proiettato della figura → `onSelect(id)`.
  - Etichette: ordinate per profondita', spostate in su di 34 px se si sovrappongono a una gia' disegnata.
  - `requestAnimationFrame` solo con pagina visibile; `prefers-reduced-motion` → posizioni finali immediate.
- Wiring in `app.js`: `away = state==='alert' || hasOpenProposal(agent)`; `working = ['thinking','speaking'].includes(state) || proposta running`.

- [ ] Step 1: porta il motore dalla bozza in `scene3d.js`/`workers.js`; `office.js` usa i dati reali.
- [ ] Step 2: verifica con CDP (390×844): screenshot a riposo, dopo `setAway(true)` (agente davanti a "Tu"), dopo `setAway(false)` (seduto); tocco su un omino apre la chat; zero errori console.
- [ ] Step 3: commit.

### Task 10: UI progetti, proposte, lavoro, chat veloce (client)

**Files:**
- Create: `public/js/projects.js`, `public/js/proposals.js`, `public/js/work.js`, `public/js/quick.js`
- Modify: `public/index.html` (viste `view-project`, `view-proposals`, `view-work`, `view-quick`; riga progetto + slot proposta nella vista chat; tasto header chat veloce), `public/js/app.js` (eventi WS e rotte `/proposte`, `/lavoro/<id>`), `public/js/api.js` (`fs(path)`, `setProject(id, path)`), `public/js/state.js` (`proposals: []`), `public/js/dots.js` (icona `chat`), `public/style.css`, `public/sw.js` (SHELL + `CACHE`)

**Interfaces:**
- Consumes: REST/WS dei Task 2–8; `showView` di `chat.js`; voce di `voice.js` (il microfono va anche in chat veloce e in Lavoro: `initVoice` prende l'input attivo dal form che contiene il tasto toccato).
- Produces:
  - Chat agente: riga "Progetto: <nome cartella>" + tasto "Cambia" → `view-project` (lista cartelle, "Su", "Scegli questa"); tasto "Proponi ora" (disattivato senza progetto o con proposta aperta, motivo come testo).
  - Card proposta in cima alla chat se aperta: titolo, motivo, file, lavoro; tasti **Parliamone**, **Realizza** (disattivato se progetto non git, con motivo), **Scarta**; se `running|done|failed` → riga stato + "Apri il lavoro".
  - `view-proposals` (rotta `/proposte`): elenco aperte e in corso di tutti gli agenti.
  - `view-work` (rotta `/lavoro/<id>`): diario (bolle testo/utente, righe grigie strumenti), LED che lampeggia se `running`, campo + microfono → `work:send`, tasto **Ferma** → `work:stop`.
  - `view-quick`: titolo "Chat veloce", select modello, log, campo + microfono; storico solo in memoria, perso alla chiusura.

- [ ] Step 1: implementa viste e wiring.
- [ ] Step 2: verifica CDP sul server di prova: scelta progetto (cartella temporanea), proposta finta iniettata in `data/proposals.json` → card con 3 tasti, omino davanti a "Tu"; Scarta → torna seduto; chat veloce risponde e sparisce alla chiusura; `/lavoro/<id>` mostra il diario di un agente Paseo esistente.
- [ ] Step 3: commit.

### Task 11: Documentazione e verifica finale

**Files:**
- Modify: `AGENTS.md` (struttura nuovi file, protocollo WS, regola animazioni, `PROJECTS_ROOT`, Paseo/limiti, `npm test`, verifica manuale), `.env` locale (`PROJECTS_ROOT=D:\`, non committato)

- [ ] Step 1: aggiorna AGENTS.md.
- [ ] Step 2: `npm test` tutto verde; riavvio bridge reale; prova vera: un agente con progetto git di prova → "Proponi ora" → proposta + push → Realizza → Paseo crea branch → push fine lavoro → diario visibile.
- [ ] Step 3: commit.
