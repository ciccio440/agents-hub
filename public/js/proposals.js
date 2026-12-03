// Proposte degli agenti: card nella chat (Parliamone / Realizza / Scarta),
// "Proponi ora" ed elenco di tutte le proposte (rotta /proposte).
import { state, agentById, openProposalOf, OPEN_PROPOSAL } from './state.js';
import { showView, openChat } from './chat.js';
import { setDots } from './dots.js';

let send = () => {};
let agentId = null;
let openWork = () => {};

const STATUS = { pending: 'In attesa', discussed: 'Ne state parlando', running: 'In lavorazione', done: 'Fatto', failed: 'Non riuscito', discarded: 'Scartata' };
const EXECUTOR = { claude: 'Claude Code', glm: 'GLM 5.3 Flash' };
const RESULT = {
  started: 'Sta leggendo il progetto: la proposta arriva tra poco.',
  open: 'Ha gia\' una proposta aperta: decidi prima quella.',
  busy: 'Ci sta gia\' pensando.',
  'no-project': 'Scegli prima un progetto.',
  'not-git': 'Il progetto non e\' un repository git: senza un branch separato non lo faccio modificare.',
  'not-open': 'La proposta non e\' piu\' aperta.',
};

function note(text) {
  document.getElementById('project-note').textContent = text || '';
}

/** Ultima proposta da mostrare nella chat: quella aperta, o l'ultima in corso/finita da meno di 3 giorni. */
function proposalFor(id) {
  const open = openProposalOf(id);
  if (open) return open;
  const recent = Date.now() - 3 * 86400000;
  return state.proposals.find((p) => p.agentId === id && ['running', 'done', 'failed'].includes(p.status) && p.createdAt > recent) || null;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function button(label, className, onClick, disabled = false) {
  const b = el('button', `pill ${className}`, label);
  b.type = 'button';
  b.disabled = disabled;
  b.addEventListener('click', onClick);
  return b;
}

export function renderProposalCard() {
  const card = document.getElementById('proposal-card');
  const agent = agentById(agentId);
  const p = agentId && proposalFor(agentId);
  document.getElementById('btn-propose').disabled = !agent?.project || Boolean(openProposalOf(agentId));
  if (!p) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  card.dataset.status = p.status;
  card.classList.toggle('compact', p.status === 'discussed');
  const parts = [el('p', 'proposal-status', STATUS[p.status]), el('h3', 'proposal-title', p.title)];
  if (p.status === 'discussed') {
    // Il testo dell'idea e' gia' in chat: restano solo le due decisioni.
    const actions = el('div', 'proposal-actions');
    actions.append(
      button('Scarta', 'ghost', () => send({ type: 'proposal:discard', id: p.id })),
      button('Realizza', 'primary', () => send({ type: 'proposal:run', id: p.id }), !p.project || p.git === false),
    );
    parts.push(actions);
  } else if (OPEN_PROPOSAL.has(p.status)) {
    if (p.why) parts.push(el('p', 'proposal-why', p.why));
    const meta = [`Lavoro ${p.effort}`, p.files?.length ? `File: ${p.files.join(', ')}` : ''].filter(Boolean).join('. ');
    parts.push(el('p', 'proposal-meta', meta));
    const actions = el('div', 'proposal-actions');
    actions.append(
      button('Parliamone', 'ghost', () => send({ type: 'proposal:discuss', id: p.id }), p.status === 'discussed'),
      button('Scarta', 'ghost', () => send({ type: 'proposal:discard', id: p.id })),
      button('Realizza', 'primary', () => send({ type: 'proposal:run', id: p.id }), !p.project || p.git === false),
    );
    parts.push(actions);
    if (!p.project) parts.push(el('p', 'proposal-meta', "Idea libera: senza un progetto non c'e' nulla da modificare. Parlane con l'agente."));
    else if (p.git === false) parts.push(el('p', 'proposal-meta', RESULT['not-git']));
  } else {
    const run = p.run || {};
    const who = EXECUTOR[run.executor] ? `${EXECUTOR[run.executor]}, ` : '';
    const line = p.status === 'running' ? `${who}branch ${run.branch}${run.note ? ` (${run.note})` : ''}` : (p.status === 'done' ? `${who}branch ${run.branch}` : run.note || '');
    parts.push(el('p', 'proposal-meta', line));
    if (run.paseoId) {
      const actions = el('div', 'proposal-actions');
      actions.append(button('Apri il lavoro', 'ghost', () => openWork(p.id)));
      parts.push(actions);
    }
  }
  card.replaceChildren(...parts);
}

export function renderProposalList() {
  const list = document.getElementById('proposal-list');
  const items = state.proposals.filter((p) => p.status !== 'discarded').slice(0, 30);
  if (!items.length) {
    list.replaceChildren(el('p', 'project-note', 'Nessuna proposta per ora. Gli agenti con un progetto ne fanno una ogni 6 ore.'));
    return;
  }
  list.replaceChildren(...items.map((p) => {
    const row = el('button', 'log-row proposal-row');
    row.type = 'button';
    const head = el('span', 'log-head');
    head.append(el('span', 'log-kind', agentById(p.agentId)?.name || 'Agente'), el('span', '', STATUS[p.status]));
    row.append(head, el('span', 'log-text', p.title));
    row.addEventListener('click', () => (p.run?.paseoId ? openWork(p.id) : openChat(p.agentId)));
    return row;
  }));
}

export function openProposals() {
  setDots(document.getElementById('sheet-title'), 'PROPOSTE', { pitch: 3 });
  renderProposalList();
  showView('proposals');
}

/** Risposte del bridge a proposal:* (via WS). */
export function handleProposalReply(message) {
  if (message.type === 'proposal:now' && message.agentId === agentId) note(RESULT[message.result] || '');
  if (message.type === 'proposal:run' && message.result !== 'started') note(RESULT[message.result] || '');
  if (message.type === 'proposal:run' && message.result === 'started') note('');
  if (message.type === 'proposal:discuss' && message.result === 'ok' && agentId) openChat(agentId).then(() => document.getElementById('chat-input').focus());
}

export function setProposalAgent(id) {
  agentId = id;
  note('');
  renderProposalCard();
}

export function initProposals(handlers) {
  send = handlers.send;
  openWork = handlers.openWork;
  document.getElementById('btn-propose').addEventListener('click', () => {
    if (agentId) send({ type: 'proposal:now', agentId });
  });
}
