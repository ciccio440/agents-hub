import { WebSocket, WebSocketServer } from 'ws';
import { validSession, getSession } from './auth.js';
import { store } from './store.js';
import { queue, withRetry } from './queue.js';
import { streamChat, ERROR_MESSAGES } from './nim.js';
import { sendPush } from './push.js';
import { handleVoiceMessage } from './voice.js';
import { config, pushEnabled } from './config.js';
import { proposeNow, visibleProposals } from './scheduler.js';
import { runProposal, discussProposal, discardProposal } from './executor.js';
import { openWork, closeWork, sendToWork, stopWork } from './worklog.js';
import { quickMessages } from './quick.js';
import { chatContext } from './proposals.js';

const clients = new Set();

export function broadcast(message) {
  const data = JSON.stringify(message);
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) client.send(data);
  }
}

export function setAgentState(agentId, state) {
  broadcast({ type: 'agent:state', agentId, state });
}

/** Notifica proattiva: l'agente si alza e cerca l'utente ("!"). */
export async function raiseNotice(agentId, message, { kind = 'notice' } = {}) {
  const agent = store.getAgent(agentId);
  setAgentState(agentId, 'alert');
  broadcast({ type: 'notice', agentId, message, kind });
  await sendPush({
    title: agent ? `[${agent.name}]` : '[HUB]',
    body: message,
    agentId,
    tag: `agent-${agentId}`,
  });
}

/**
 * Normalizza lo storico per l'API.
 *
 * Lo storico puo' contenere due messaggi 'user' consecutivi: accade quando
 * una chiamata al modello fallisce (429/timeout) dopo che il messaggio
 * utente e' gia' stato salvato. Molti modelli rifiutano con 400 un history
 * con ruoli non alternati, quindi accorpiamo i 'user' consecutivi in uno
 * solo e alterniamo correttamente user/assistant.
 */
export function normalizeHistory(history) {
  const out = [];
  for (const message of history) {
    const role = message.role === 'assistant' ? 'assistant' : 'user';
    const content = String(message.content || '').trim();
    if (!content) continue;
    const last = out[out.length - 1];
    if (last && last.role === role) {
      // Due 'user' di fila: unificati nello stesso turno.
      if (role === 'user') last.content = `${last.content}\n${content}`;
      continue;
    }
    out.push({ role, content });
  }
  // La conversazione deve iniziare con 'user': uno 'assistant' iniziale
  // viene scartato.
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

function buildMessages(agent, history) {
  const system = [
    `Sei "${agent.name}", un agente del mio ufficio.`,
    agent.role ? `Ruolo: ${agent.role}.` : '',
    agent.tasks ? `Compiti: ${agent.tasks}.` : '',
    chatContext(agent, store.getProposals()),
    'Rispondi in italiano, in modo breve e concreto.',
  ]
    .filter(Boolean)
    .join(' ');
  const clean = normalizeHistory(history);
  return [{ role: 'system', content: system }, ...clean];
}

async function handleChat(socket, { agentId, message }) {
  const agent = store.getAgent(agentId);
  if (!agent) {
    socket.send(JSON.stringify({ type: 'error', agentId, error: { kind: 'unknown', message: 'Agente sconosciuto.' } }));
    return;
  }
  const text = String(message || '').trim();
  if (!text) return;

  // [RIPROVA] rimanda lo stesso messaggio rimasto senza risposta: non salvarlo due volte.
  const last = store.getHistory(agentId).at(-1);
  if (!(last?.role === 'user' && last.content === text)) store.addMessage(agentId, 'user', text);
  setAgentState(agentId, 'thinking');
  broadcast({ type: 'chat:user', agentId, message: text });

  const history = store.getHistory(agentId).slice(-20);
  const messages = buildMessages(agent, history);

  try {
    const full = await queue.run(() =>
      withRetry(
        () =>
          streamChat({
            model: agent.model || undefined,
            messages,
            onDelta: (delta) => broadcast({ type: 'chat:delta', agentId, delta }),
          }),
        {
          attempts: 3,
          onRetry: ({ attempt, delay }) => broadcast({ type: 'chat:retry', agentId, attempt, delay }),
        },
      ),
    );

    store.addMessage(agentId, 'assistant', full);
    broadcast({ type: 'chat:done', agentId, message: full });
    setAgentState(agentId, 'speaking');
    setTimeout(() => setAgentState(agentId, 'idle'), 2500);
  } catch (error) {
    const kind = error.kind || 'unknown';
    const payload = {
      kind,
      message: error.message || ERROR_MESSAGES[kind] || ERROR_MESSAGES.unknown,
      retryable: Boolean(error.retryable),
    };
    store.addError({
      at: Date.now(),
      agentId,
      agentName: agent.name,
      kind,
      message: payload.message,
    });
    broadcast({ type: 'error', agentId, error: payload });
    await raiseNotice(agentId, payload.message, { kind });
  }
}

/** Chat veloce: risposta solo a chi l'ha chiesta, niente in data/. */
async function handleQuick(socket, { model, messages }) {
  const reply = (payload) => socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify(payload));
  const history = quickMessages(messages);
  if (history.length < 2) return;
  try {
    const full = await queue.run(() =>
      withRetry(() => streamChat({ model: String(model || '') || undefined, messages: history, onDelta: (delta) => reply({ type: 'quick:delta', delta }) }), { attempts: 3 }),
    );
    reply({ type: 'quick:done', message: full });
  } catch (error) {
    const kind = error.kind || 'unknown';
    reply({ type: 'quick:error', error: { kind, message: error.message || ERROR_MESSAGES[kind] || ERROR_MESSAGES.unknown } });
  }
}

function handleMessage(socket, raw) {
  let message;
  try {
    message = JSON.parse(raw.toString());
  } catch {
    return;
  }
  const { type } = message;

  if (type === 'ping') {
    socket.send(JSON.stringify({ type: 'pong' }));
    return;
  }
  if (type === 'chat') {
    handleChat(socket, message);
    return;
  }
  if (type === 'chat:quick') {
    handleQuick(socket, message);
    return;
  }
  if (type === 'agent:state') {
    setAgentState(message.agentId, message.state);
    return;
  }
  if (type === 'proposal:now') {
    socket.send(JSON.stringify({ type: 'proposal:now', agentId: message.agentId, result: proposeNow(message.agentId) }));
    return;
  }
  if (type === 'proposal:run' || type === 'proposal:discuss' || type === 'proposal:discard') {
    const id = String(message.id || '');
    const result = type === 'proposal:run' ? runProposal(id) : (type === 'proposal:discuss' ? discussProposal(id) : discardProposal(id)) ? 'ok' : 'not-open';
    socket.send(JSON.stringify({ type, id, result }));
    return;
  }
  if (type === 'work:open') {
    openWork(socket, String(message.proposalId || ''));
    return;
  }
  if (type === 'work:close') {
    closeWork(socket, String(message.proposalId || ''));
    return;
  }
  if (type === 'work:send' || type === 'work:stop') {
    const proposalId = String(message.proposalId || '');
    const job = type === 'work:send' ? sendToWork(proposalId, message.text) : stopWork(proposalId);
    job.then((result) => socket.send(JSON.stringify({ type, proposalId, result })));
    return;
  }
  if (type === 'agent:model') {
    const agent = store.getAgent(message.agentId);
    if (agent) {
      store.updateAgent(agent.id, { model: String(message.model || '').slice(0, 80) });
      broadcast({ type: 'agents', agents: store.getAgents() });
    }
    return;
  }
  if (type?.startsWith('voice:')) {
    // Hook voce: il protocollo esiste, STT/TTS non sono implementati.
    broadcast({ type: 'voice:ack', ...handleVoiceMessage(message) });
  }
}

/** Collega il WebSocket al server HTTP (path /ws, sessione cookie obbligatoria). */
export function attachRealtime(server) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const path = (req.url || '').split('?')[0];
    if (path !== '/ws') {
      socket.destroy();
      return;
    }
    if (!validSession(getSession(req))) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  wss.on('connection', (socket) => {
    clients.add(socket);
    socket.send(
      JSON.stringify({
        type: 'hello',
        agents: store.getAgents(),
        proposals: visibleProposals(),
        push: { enabled: pushEnabled, publicKey: config.push.publicKey },
      }),
    );
    socket.on('message', (raw) => handleMessage(socket, raw));
    socket.on('close', () => {
      clients.delete(socket);
      closeWork(socket);
    });
    socket.on('error', () => clients.delete(socket));
  });

  return wss;
}
