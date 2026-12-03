// Chat veloce: nessun agente, nessuna scrivania, niente salvato. Lo storico
// vive solo qui e sparisce quando chiudi.
import { state } from './state.js';
import { setChatMode, chatMode, appendMessage, logElement } from './chat.js';
import { setModelFor } from './models.js';

let send = () => {};
let messages = [];
let pending = null;

function setPending(bubble) {
  pending?.classList.remove('cursor');
  pending = bubble;
  pending?.classList.add('cursor');
  document.querySelector('#chat-form button[type="submit"]').disabled = Boolean(bubble);
}

export function openQuick() {
  messages = [];
  setChatMode('quick', { title: 'VELOCE', meta: 'Non viene salvata', placeholder: 'Chiedi qualcosa' });
  setModelFor('chat-model', state.model || '');
  setPending(null);
  if (location.pathname !== '/') history.pushState({}, '', '/');
}

export function sendQuick(text) {
  const message = String(text || '').trim();
  if (!message || pending) return;
  messages.push({ role: 'user', content: message });
  appendMessage('user', message);
  setPending(appendMessage('bot', ''));
  send({ type: 'chat:quick', model: document.getElementById('chat-model').value.trim(), messages });
}

export function handleQuick(message) {
  if (chatMode() !== 'quick' || !pending) return;
  if (message.type === 'quick:delta') pending.textContent += message.delta;
  if (message.type === 'quick:done') {
    pending.textContent = message.message;
    messages.push({ role: 'assistant', content: message.message });
    setPending(null);
  }
  if (message.type === 'quick:error') {
    pending.textContent = message.error.message;
    pending.classList.add('notice');
    messages.pop(); // la domanda senza risposta non resta nello storico
    setPending(null);
  }
  logElement().scrollTop = logElement().scrollHeight;
}

export function leaveQuick() {
  messages = [];
  setPending(null);
}

export function initQuick(handlers) {
  send = handlers.send;
}
