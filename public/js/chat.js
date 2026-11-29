import { api } from './api.js';
import { state, agentById } from './state.js';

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

export function showView(view) {
  for (const element of document.querySelectorAll('.view')) element.hidden = element.id !== `view-${view}`;
  document.getElementById('sheet').hidden = false;
}

export function closeSheet() {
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

export async function openChat(agentId) {
  currentAgentId = agentId;
  const agent = agentById(agentId);
  pendingBubble = null;
  document.getElementById('sheet-title').textContent = `[CHAT ${(agent?.name || 'AGENTE').toUpperCase()}]`;
  document.getElementById('chat-agent').textContent = agent?.role || 'senza ruolo';
  document.getElementById('chat-model').value = agent?.model || state.model || '';
  showView('chat');
  const container = logElement();
  container.innerHTML = '';
  const { messages } = await api.history(agentId);
  for (const message of messages) appendMessage(message.role, message.content);
  send({ type: 'agent:state', agentId, state: 'listening' });
}

export function sendMessage(text) {
  const message = String(text || '').trim();
  if (!message || !currentAgentId) return;
  appendMessage('user', message);
  lastMessage.set(currentAgentId, message);
  pendingBubble = appendMessage('bot', '');
  pendingBubble.classList.add('cursor');
  send({ type: 'chat', agentId: currentAgentId, message });
}

export function handleDelta(agentId, delta) {
  if (agentId !== currentAgentId || !pendingBubble) return;
  pendingBubble.textContent += delta;
  logElement().scrollTop = logElement().scrollHeight;
}

export function handleRetryNotice(agentId, attempt) {
  if (agentId !== currentAgentId) return;
  if (pendingBubble) pendingBubble.textContent = '';
}

export function handleDone(agentId, message) {
  if (agentId !== currentAgentId) return;
  if (!pendingBubble) pendingBubble = appendMessage('bot', '');
  pendingBubble.classList.remove('cursor');
  pendingBubble.textContent = message || pendingBubble.textContent;
  pendingBubble = null;
  logElement().scrollTop = logElement().scrollHeight;
}

export function currentAgent() {
  return agentById(currentAgentId);
}

/** "Riprova": rinvia l'ultimo messaggio inviato a quell'agente. */
export async function retryLast(agentId) {
  const message = lastMessage.get(agentId);
  if (!message) return;
  await openChat(agentId);
  appendMessage('user', message);
  pendingBubble = appendMessage('bot', '');
  pendingBubble.classList.add('cursor');
  send({ type: 'chat', agentId, message });
}
