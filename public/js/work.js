// Schermata "Lavoro": diario in diretta dell'agente Paseo che realizza una
// proposta, campo per scrivergli (anche col microfono) e tasto Ferma.
import { state, agentById } from './state.js';
import { setChatMode, chatMode, appendMessage, logElement } from './chat.js';

let send = () => {};
let proposalId = null;

function proposal() {
  return state.proposals.find((p) => p.id === proposalId) || null;
}

function meta() {
  const p = proposal();
  if (!p) return 'Lavoro non trovato';
  const status = { running: 'in corso', done: 'finito', failed: 'non riuscito' }[p.status] || p.status;
  return `${agentById(p.agentId)?.name || 'Agente'}: ${p.title} (${status})`;
}

function line(item) {
  if (item.kind === 'user') return appendMessage('user', item.text);
  if (item.kind === 'text') return appendMessage('bot', item.text);
  const row = document.createElement('div');
  row.className = `msg ${item.kind}`;
  row.textContent = item.kind === 'tool' ? `${item.tool} ${item.text}` : item.text;
  logElement().appendChild(row);
  return row;
}

export function openWork(id) {
  proposalId = id;
  setChatMode('work', { title: 'LAVORO', meta: meta(), placeholder: 'Scrivi a chi lavora' });
  document.getElementById('btn-stop').disabled = proposal()?.status !== 'running';
  send({ type: 'work:open', proposalId: id });
  if (location.pathname !== `/lavoro/${id}`) history.pushState({}, '', `/lavoro/${id}`);
}

/** Socket (ri)connesso con la schermata Lavoro aperta: riparte il diario. */
export function resumeWork() {
  if (chatMode() === 'work' && proposalId) send({ type: 'work:open', proposalId });
}

export function handleWorkLog(message) {
  if (chatMode() !== 'work' || message.proposalId !== proposalId) return;
  const log = logElement();
  if (message.reset) log.innerHTML = '';
  if (message.note) appendMessage('bot', message.note).classList.add('notice');
  const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  for (const item of message.items || []) line(item);
  if (atBottom || message.reset) log.scrollTop = log.scrollHeight;
}

/** Le proposte sono cambiate: aggiorna stato e tasto Ferma. */
export function refreshWork() {
  if (chatMode() !== 'work') return;
  document.getElementById('chat-agent').textContent = meta();
  document.getElementById('btn-stop').disabled = proposal()?.status !== 'running';
}

export function sendWork(text) {
  const message = String(text || '').trim();
  if (!message || !proposalId) return;
  if (proposal()?.status !== 'running') {
    appendMessage('bot', 'Il lavoro e\' finito: per altro, parlane con l\'agente o falla proporre di nuovo.').classList.add('notice');
    return;
  }
  send({ type: 'work:send', proposalId, text: message });
}

export function initWork(handlers) {
  send = handlers.send;
  document.getElementById('btn-stop').addEventListener('click', () => {
    if (proposalId && confirm('Fermare il lavoro? Il branch resta com\'e\'.')) send({ type: 'work:stop', proposalId });
  });
}

/** Uscita dalla schermata: il bridge smette di seguire il diario. */
export function leaveWork() {
  if (proposalId) send({ type: 'work:close', proposalId });
  proposalId = null;
}
