import { api } from './api.js';
import { state, setAgents, openProposalOf, runningProposalOf } from './state.js';
import { createOffice } from './office.js';
import {
  initChat,
  openChat,
  sendMessage,
  handleDelta,
  handleDone,
  handleRetryNotice,
  handleError,
  abortPending,
  retryLast,
  currentAgent,
  closeSheet,
  chatMode,
  setSheetFull,
} from './chat.js';
import { on } from './bus.js';
import { initProjects, setProjectAgent, renderProjectRow } from './projects.js';
import { initProposals, setProposalAgent, renderProposalCard, renderProposalList, openProposals, handleProposalReply } from './proposals.js';
import { initWork, openWork, handleWorkLog, refreshWork, sendWork, leaveWork, resumeWork } from './work.js';
import { initQuick, openQuick, sendQuick, handleQuick, leaveQuick } from './quick.js';
import { initAgents, openCreate } from './agents.js';
import { createRoster } from './roster.js';
import { renderDots } from './dots.js';
import { initErrors, showBanner, hideBanner } from './errors.js';
import { initPush } from './push.js';
import { initVoice } from './voice.js';
import { registerModelSelect, loadModels, setModelFor } from './models.js';

let socket = null;
let office = null;
let roster = null;

const STATUS_TEXT = { boot: 'Avvio', live: 'Live', offline: 'Offline' };

function setStatus(key) {
  const element = document.getElementById('status');
  element.dataset.state = key;
  element.textContent = STATUS_TEXT[key];
}

function sendToSocket(payload) {
  if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
}

/** Proposte -> ufficio: chi ha un'idea aperta viene da te, chi la realizza lavora. */
function applyProposals() {
  for (const agent of state.agents) {
    office?.setAway(agent.id, Boolean(openProposalOf(agent.id)));
    office?.setWorking(agent.id, Boolean(runningProposalOf(agent.id)));
  }
}

function applyState(data) {
  if (data.agents) {
    setAgents(data.agents);
    office?.setAgents(data.agents);
    roster?.setAgents(data.agents);
  }
  if (data.jobs) state.jobs = data.jobs;
  if (data.proposals) state.proposals = data.proposals;
  if (data.agents || data.proposals) {
    applyProposals();
    renderProposalCard();
    refreshWork();
    if (!document.getElementById('view-proposals').hidden) renderProposalList();
    const agent = currentAgent();
    if (agent) renderProjectRow(agent.id);
  }
  if (data.push) state.push = data.push;
  if (data.model) state.model = data.model;
}

function retryAgent(agentId) {
  retryLast(agentId);
}

const OFFLINE_TEXT = 'Bridge non raggiungibile: controlla che il PC e il processo Node siano accesi.';
let failures = 0;
let reconnectTimer = null;
let stopped = false;

/** Sessione scaduta o logout: niente piu' tentativi, si torna al login. */
function showLogin(message = '') {
  stopped = true;
  clearTimeout(reconnectTimer);
  socket?.close();
  document.getElementById('app').hidden = true;
  document.getElementById('login').hidden = false;
  document.getElementById('login-error').textContent = message;
}

// iOS chiude il socket quando la PWA va in background: si riconnette da solo,
// il banner compare solo dopo 3 tentativi falliti di fila.
function connect() {
  if (stopped) return;
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return;
  clearTimeout(reconnectTimer);
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${protocol}//${location.host}/ws`);
  socket = ws;
  ws.addEventListener('open', () => {
    failures = 0;
    setStatus('live');
    if (document.getElementById('banner').dataset.key === 'offline') hideBanner();
  });
  ws.addEventListener('close', () => {
    if (stopped || socket !== ws) return;
    failures += 1;
    setStatus('offline');
    abortPending();
    // Il bridge risponde ma rifiuta la sessione (cookie scaduto o token cambiato).
    api.state().catch((error) => {
      if (error.status === 401) showLogin('Sessione scaduta: rientra col token.');
    });
    if (failures === 3) showBanner(OFFLINE_TEXT, { kind: 'disconnected', key: 'offline' });
    reconnectTimer = setTimeout(connect, Math.min(1000 * 2 ** (failures - 1), 15000));
  });
  ws.addEventListener('message', (event) => {
    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    switch (message.type) {
      case 'hello':
        applyState({ agents: message.agents, push: message.push, proposals: message.proposals || [] });
        resumeWork();
        setStatus('live');
        break;
      case 'agents':
        applyState({ agents: message.agents });
        break;
      case 'proposals':
        applyState({ proposals: message.proposals });
        break;
      case 'proposal:now':
      case 'proposal:run':
      case 'proposal:discuss':
      case 'proposal:discard':
        handleProposalReply(message);
        break;
      case 'work:log':
        handleWorkLog(message);
        break;
      case 'quick:delta':
      case 'quick:done':
      case 'quick:error':
        handleQuick(message);
        break;
      case 'agent:state':
        state.agentStates[message.agentId] = message.state;
        office?.setState(message.agentId, message.state);
        roster?.setState(message.agentId, message.state);
        break;
      case 'chat:delta':
        handleDelta(message.agentId, message.delta);
        break;
      case 'chat:done':
        handleDone(message.agentId, message.message);
        break;
      case 'chat:retry':
        handleRetryNotice(message.agentId, message.attempt);
        break;
      case 'error':
        handleError(message.agentId);
        showBanner(message.error.message, {
          kind: message.error.kind,
          onRetry: message.agentId ? () => retryAgent(message.agentId) : null,
        });
        break;
      case 'notice': {
        // Le notice nate da un errore portano il tipo d'errore: banner d'errore con "Riprova".
        const isError = Boolean(message.kind) && message.kind !== 'notice';
        showBanner(message.message, {
          kind: message.kind || 'notifica',
          onRetry: isError && message.agentId ? () => retryAgent(message.agentId) : null,
          notice: !isError,
        });
        break;
      }
      default:
        break;
    }
  });
}

function routeAgent() {
  if (location.pathname === '/proposte') {
    openProposals();
    return;
  }
  const work = location.pathname.match(/^\/lavoro\/([\w-]+)/);
  if (work) {
    openWork(work[1]);
    return;
  }
  const match = location.pathname.match(/^\/agente\/([\w-]+)/);
  if (!match) return;
  const agent = state.agents.find((item) => item.id === match[1]);
  if (!agent) return;
  office?.select(agent.id);
  roster?.select(agent.id);
  openChat(agent.id);
}

function selectAgent(agentId) {
  office?.select(agentId);
  roster?.select(agentId);
  openChat(agentId);
  history.pushState({}, '', `/agente/${agentId}`);
}

async function enterApp() {
  const data = await api.state();
  applyState(data);
  document.getElementById('login').hidden = true;
  document.getElementById('app').hidden = false;
  stopped = false;
  failures = 0;
  connect();
  routeAgent();
}

function wire() {
  document.getElementById('sheet-full').addEventListener('click', (e) => setSheetFull(e.currentTarget.getAttribute('aria-pressed') !== 'true'));
  document.getElementById('sheet-close').addEventListener('click', () => {
    closeSheet();
    office?.select(null);
    roster?.select(null);
    history.pushState({}, '', '/');
  });

  document.getElementById('chat-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const input = document.getElementById('chat-input');
    const value = input.value;
    input.value = '';
    const mode = chatMode();
    if (mode === 'quick') sendQuick(value);
    else if (mode === 'work') sendWork(value);
    else sendMessage(value);
  });

  document.getElementById('chat-model').addEventListener('change', (event) => {
    const agent = currentAgent();
    if (!agent) return;
    sendToSocket({ type: 'agent:model', agentId: agent.id, model: event.target.value.trim() });
  });
  document.getElementById('btn-logout').addEventListener('click', async () => {
    stopped = true;
    await api.logout().catch(() => {});
    socket?.close();
    location.reload();
  });

  document.getElementById('login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorElement = document.getElementById('login-error');
    errorElement.textContent = '';
    try {
      await api.login(document.getElementById('login-token').value);
      await enterApp();
    } catch {
      errorElement.textContent = 'Token non valido.';
    }
  });

  window.addEventListener('popstate', routeAgent);

  document.getElementById('btn-quick').addEventListener('click', openQuick);
  on('chat:agent', ({ agentId }) => {
    setProjectAgent(agentId);
    setProposalAgent(agentId);
  });
  on('chat:leave', ({ mode }) => {
    if (mode === 'work') leaveWork();
    if (mode === 'quick') leaveQuick();
  });

  // Tocco su una notifica con l'app gia' aperta: il service worker passa l'indirizzo.
  navigator.serviceWorker?.addEventListener('message', (event) => {
    if (event.data?.type !== 'open' || !event.data.url) return;
    history.pushState({}, '', event.data.url);
    routeAgent();
  });

  // Ritorno dal background: riconnessione immediata, senza aspettare il backoff.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !document.getElementById('app').hidden) connect();
  });
}

async function boot() {
  renderDots();
  office = createOffice(document.getElementById('office'), { onSelect: selectAgent });
  roster = createRoster({
    grid: document.getElementById('roster'),
    glyph: document.getElementById('glyph'),
    summary: document.getElementById('summary'),
    onSelect: selectAgent,
    onCreate: openCreate,
  });
  registerModelSelect('chat-model');
  registerModelSelect('create-model');
  initChat({ send: sendToSocket });
  initProjects();
  initProposals({ send: sendToSocket, openWork });
  initWork({ send: sendToSocket });
  initQuick({ send: sendToSocket });
  initAgents();
  initErrors();
  initPush();
  initVoice();
  wire();
  setStatus('boot');

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  try {
    await enterApp();
  } catch {
    document.getElementById('login').hidden = false;
    document.getElementById('app').hidden = true;
  }

  // L'elenco modelli arriva da NVIDIA: si carica dopo il login, in modo che
  // la select sia gia' popolata quando l'utente apre la chat.
  loadModels().catch(() => {});
}

boot();
