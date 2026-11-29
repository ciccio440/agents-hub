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
  retryLast,
  currentAgent,
  closeSheet,
} from './chat.js';
import { initAgents } from './agents.js';
import { initErrors, showBanner } from './errors.js';
import { initPush } from './push.js';
import { initVoice } from './voice.js';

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

function connect() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  socket = new WebSocket(`${protocol}//${location.host}/ws`);
  socket.addEventListener('open', () => setStatus('[LINK]'));
  socket.addEventListener('close', () => {
    setStatus('[OFFLINE]');
    showBanner('Bridge disconnesso: riavvia il processo Node.');
  });
  socket.addEventListener('message', (event) => {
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
        showBanner(`[${message.error.kind}] ${message.error.message}`, {
          onRetry: message.agentId ? () => retryAgent(message.agentId) : null,
        });
        break;
      case 'notice':
        showBanner(`[${message.kind || 'notifica'}] ${message.message}`, {
          onRetry: message.agentId ? () => retryAgent(message.agentId) : null,
        });
        break;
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
  connect();
  routeAgent();
}

function wire() {
  document.getElementById('sheet-close').addEventListener('click', () => {
    closeSheet();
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
}

async function boot() {
  office = createOffice(document.getElementById('office'), { onSelect: selectAgent });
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
}

boot();
