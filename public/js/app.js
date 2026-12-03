import { api } from './api.js';
import { state, setAgents } from './state.js';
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
} from './chat.js';
import { initAgents } from './agents.js';
import { initErrors, showBanner, hideBanner } from './errors.js';
import { initPush } from './push.js';
import { initVoice } from './voice.js';
import { registerModelSelect, loadModels, setModelFor } from './models.js';

let socket = null;
let office = null;

function setStatus(text) {
  document.getElementById('status').textContent = text;
}

function sendToSocket(payload) {
  if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
}

function applyState(data) {
  if (data.agents) {
    setAgents(data.agents);
    office?.setAgents(data.agents);
  }
  if (data.push) state.push = data.push;
  if (data.model) state.model = data.model;
}

function retryAgent(agentId) {
  retryLast(agentId);
}

const OFFLINE_TEXT = '[disconnected] Bridge non raggiungibile: controlla che il PC e il processo Node siano accesi.';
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
    setStatus('[LINK]');
    if (document.getElementById('banner-text').textContent === OFFLINE_TEXT) hideBanner();
  });
  ws.addEventListener('close', () => {
    if (stopped || socket !== ws) return;
    failures += 1;
    setStatus('[OFFLINE]');
    abortPending();
    // Il bridge risponde ma rifiuta la sessione (cookie scaduto o token cambiato).
    api.state().catch((error) => {
      if (error.status === 401) showLogin('SESSIONE SCADUTA: RIENTRA COL TOKEN');
    });
    if (failures === 3) showBanner(OFFLINE_TEXT);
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
        applyState({ agents: message.agents, push: message.push });
        setStatus('[LINK]');
        break;
      case 'agents':
        applyState({ agents: message.agents });
        break;
      case 'agent:state':
        office?.setState(message.agentId, message.state);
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
        showBanner(`[${message.error.kind}] ${message.error.message}`, {
          onRetry: message.agentId ? () => retryAgent(message.agentId) : null,
        });
        break;
      case 'notice': {
        // Le notice nate da un errore portano il tipo d'errore: rosse e con [RIPROVA].
        const isError = Boolean(message.kind) && message.kind !== 'notice';
        showBanner(`[${message.kind || 'notifica'}] ${message.message}`, {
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
  const match = location.pathname.match(/^\/agente\/([\w-]+)/);
  if (!match) return;
  const agent = state.agents.find((item) => item.id === match[1]);
  if (!agent) return;
  office?.select(agent.id);
  openChat(agent.id);
}

function selectAgent(agentId) {
  office?.select(agentId);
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
  document.getElementById('sheet-close').addEventListener('click', () => {
    closeSheet();
    office?.select(null);
    history.pushState({}, '', '/');
  });

  document.getElementById('chat-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const input = document.getElementById('chat-input');
    const value = input.value;
    input.value = '';
    sendMessage(value);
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
      errorElement.textContent = 'TOKEN NON VALIDO';
    }
  });

  window.addEventListener('popstate', routeAgent);

  // Ritorno dal background: riconnessione immediata, senza aspettare il backoff.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !document.getElementById('app').hidden) connect();
  });
}

async function boot() {
  office = createOffice(document.getElementById('office'), { onSelect: selectAgent });
  registerModelSelect('chat-model');
  registerModelSelect('create-model');
  initChat({ send: sendToSocket });
  initAgents();
  initErrors();
  initPush();
  initVoice({ send: sendToSocket });
  wire();
  setStatus('[BOOT]');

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
