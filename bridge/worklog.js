// Diario dei lavori Paseo per la schermata "Lavoro": `paseo logs <id> -f`
// (rimanda lo storico e poi segue), un processo per lavoro osservato.
import { WebSocket } from 'ws';
import { store } from './store.js';
import { spawnPaseo, paseo } from './paseo.js';
import { broadcastProposals } from './scheduler.js';

export function parseLogLine(line) {
  const match = /^\[([A-Z][\w ]*)\]\s?(.*)$/.exec(line);
  if (!match) return { kind: 'text', text: line };
  const [, tag, text] = match;
  if (tag === 'User') return { kind: 'user', text };
  if (tag === 'Thought') return { kind: 'thought', text };
  return { kind: 'tool', tool: tag, text };
}

/** Righe -> elementi; le righe di testo consecutive diventano un messaggio. */
export function parseLog(text) {
  const items = [];
  for (const line of String(text).replace(/\r/g, '').split('\n')) {
    if (!line.trim() || /^--- .* ---$/.test(line.trim())) continue; // righe di servizio della CLI
    const item = parseLogLine(line);
    const last = items.at(-1);
    if (item.kind === 'text' && last?.kind === 'text') last.text += `\n${item.text}`;
    else items.push(item);
  }
  return items;
}

const watchers = new Map(); // proposalId -> { child, sockets, partial }

function send(socket, payload) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
}

export function openWork(socket, proposalId) {
  const proposal = store.getProposal(proposalId);
  const paseoId = proposal?.run?.paseoId;
  if (!paseoId) {
    send(socket, { type: 'work:log', proposalId, reset: true, items: [], note: proposal?.run?.note || 'Lavoro non ancora partito.' });
    return;
  }
  let watcher = watchers.get(proposalId);
  if (watcher) {
    // Gia' seguito da un altro schermo: riparte uno storico solo per questo socket.
    watcher.sockets.add(socket);
    paseo(['logs', paseoId, '--tail', '200'], { timeoutMs: 30000 }).then(({ stdout }) => send(socket, { type: 'work:log', proposalId, reset: true, items: parseLog(stdout) }));
    return;
  }
  const child = spawnPaseo(['logs', paseoId, '-f', '--tail', '200']);
  watcher = { child, sockets: new Set([socket]), partial: '' };
  watchers.set(proposalId, watcher);
  for (const s of watcher.sockets) send(s, { type: 'work:log', proposalId, reset: true, items: [] });
  child.stdout.on('data', (chunk) => {
    const text = watcher.partial + chunk.toString();
    const cut = text.lastIndexOf('\n');
    watcher.partial = text.slice(cut + 1);
    const items = parseLog(text.slice(0, cut + 1));
    if (items.length) for (const s of watcher.sockets) send(s, { type: 'work:log', proposalId, items });
  });
  child.on('close', () => watchers.delete(proposalId));
  child.on('error', () => watchers.delete(proposalId));
}

export function closeWork(socket, proposalId) {
  for (const [id, watcher] of watchers) {
    if (proposalId && id !== proposalId) continue;
    watcher.sockets.delete(socket);
    if (!watcher.sockets.size) watcher.child.kill();
  }
}

export async function sendToWork(proposalId, text) {
  const proposal = store.getProposal(proposalId);
  const paseoId = proposal?.status === 'running' && proposal.run?.paseoId;
  const message = String(text || '').trim().slice(0, 4000);
  if (!paseoId || !message) return 'not-running';
  const { code } = await paseo(['send', paseoId, message, '--no-wait'], { timeoutMs: 30000 });
  return code === 0 ? 'ok' : 'error';
}

export async function stopWork(proposalId) {
  const proposal = store.getProposal(proposalId);
  if (proposal?.status !== 'running' || !proposal.run?.paseoId) return 'not-running';
  await paseo(['stop', proposal.run.paseoId], { timeoutMs: 30000 });
  store.updateProposal(proposalId, { status: 'failed', run: { ...proposal.run, note: 'fermato da te', endedAt: Date.now() } });
  broadcastProposals();
  return 'ok';
}
