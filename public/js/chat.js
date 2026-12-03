import { api } from './api.js';
import { state, agentById } from './state.js';
import { setModelFor } from './models.js';
import { setDots } from './dots.js';
import { stopVoice } from './voice.js';

let send = () => {};
let currentAgentId = null;
let pendingBubble = null;
const lastMessage = new Map();

export function initChat(handlers) {
  send = handlers.send;
}

function logElement() {
  return document.getElementById('chat-log');
}

export function showView(view, title) {
  if (title) document.getElementById('sheet-title').textContent = title;
  for (const element of document.querySelectorAll('.view')) element.hidden = element.id !== `view-${view}`;
  document.getElementById('sheet').hidden = false;
}

/** Chat chiusa o cambiata: l'omino che ti ascoltava torna idle. Errori e risposte in corso restano. */
function releaseAgent() {
  if (!currentAgentId || pendingBubble || document.getElementById('view-chat').hidden) return;
  if (state.agentStates[currentAgentId] !== 'listening') return;
  send({ type: 'agent:state', agentId: currentAgentId, state: 'idle' });
}

export function closeSheet() {
  stopVoice();
  releaseAgent();
  document.getElementById('sheet').hidden = true;
}

function appendMessage(role, content) {
  const bubble = document.createElement('div');
  bubble.className = `msg ${role === 'user' ? 'user' : 'bot'}`;
  bubble.textContent = content;
  logElement().appendChild(bubble);
  logElement().scrollTop = logElement().scrollHeight;
  return bubble;
}

/** Una risposta alla volta: finche' c'e' una bolla in attesa [INVIA] resta spento. */
function setPending(bubble) {
  pendingBubble = bubble;
  if (bubble) bubble.classList.add('cursor');
  document.querySelector('#chat-form button[type="submit"]').disabled = Boolean(bubble);
}

/** Chiude la bolla in attesa (errore o socket caduto); vuota diventa una nota. */
function finishPending(note) {
  if (!pendingBubble) return;
  pendingBubble.classList.remove('cursor');
  if (!pendingBubble.textContent || pendingBubble.dataset.notice) {
    pendingBubble.textContent = note;
    pendingBubble.classList.add('notice');
  }
  setPending(null);
}

export async function openChat(agentId) {
  stopVoice();
  if (agentId !== currentAgentId && !document.getElementById('sheet').hidden) releaseAgent();
  currentAgentId = agentId;
  const agent = agentById(agentId);
  setPending(null);
  setDots(document.getElementById('sheet-title'), (agent?.name || 'Agente').slice(0, 12), { pitch: 3 });
  document.getElementById('chat-agent').textContent = agent?.role || 'Senza ruolo';
  setModelFor('chat-model', agent?.model || state.model || '');
  showView('chat');
  const container = logElement();
  container.innerHTML = '';
  const { messages } = await api.history(agentId);
  for (const message of messages) appendMessage(message.role, message.content);
  send({ type: 'agent:state', agentId, state: 'listening' });
}

export function sendMessage(text) {
  const message = String(text || '').trim();
  if (!message || !currentAgentId || pendingBubble) return;
  appendMessage('user', message);
  lastMessage.set(currentAgentId, message);
  setPending(appendMessage('bot', ''));
  send({ type: 'chat', agentId: currentAgentId, message });
}

export function handleDelta(agentId, delta) {
  if (agentId !== currentAgentId || !pendingBubble) return;
  if (pendingBubble.dataset.notice) {
    pendingBubble.textContent = '';
    delete pendingBubble.dataset.notice;
    pendingBubble.classList.remove('notice');
  }
  pendingBubble.textContent += delta;
  logElement().scrollTop = logElement().scrollHeight;
}

export function handleRetryNotice(agentId, attempt) {
  if (agentId !== currentAgentId) return;
  if (!pendingBubble) return;
  // Il server ha fallito il tentativo `attempt`: ora parte il successivo (max 3).
  pendingBubble.textContent = `Il modello non risponde: tentativo ${attempt + 1} di 3…`;
  pendingBubble.dataset.notice = '1';
  pendingBubble.classList.add('notice');
}

export function handleError(agentId) {
  if (agentId === currentAgentId) finishPending('Nessuna risposta: il motivo è nel banner in alto.');
}

/** Socket caduto: la risposta in corso e' persa lato client (resta nello storico del server). */
export function abortPending() {
  finishPending('Connessione persa: riapri la chat per leggere la risposta.');
}

export function handleDone(agentId, message) {
  if (agentId !== currentAgentId) return;
  if (!pendingBubble) pendingBubble = appendMessage('bot', '');
  pendingBubble.classList.remove('cursor');
  pendingBubble.textContent = message || (pendingBubble.dataset.notice ? '' : pendingBubble.textContent);
  delete pendingBubble.dataset.notice;
  pendingBubble.classList.remove('notice');
  setPending(null);
  logElement().scrollTop = logElement().scrollHeight;
}

export function currentAgent() {
  return agentById(currentAgentId);
}

/** "Riprova": rinvia l'ultimo messaggio inviato a quell'agente. */
export async function retryLast(agentId) {
  const message = lastMessage.get(agentId);
  if (!message) return;
  // openChat ricarica lo storico, che contiene gia' il messaggio rimasto senza risposta.
  await openChat(agentId);
  setPending(appendMessage('bot', ''));
  send({ type: 'chat', agentId, message });
}
