// Push delle proposte raggruppate: quelle arrivate entro 60 s diventano una
// notifica sola. Le notifiche di fine lavoro restano singole e immediate.
import { sendPush } from './push.js';

export function createBatcher({ delayMs = 60000, send }) {
  let items = [];
  let timer = null;
  const flush = () => {
    const batch = items;
    items = [];
    timer = null;
    if (batch.length === 1) {
      const [{ proposal, agent }] = batch;
      send({ title: `[${agent.name}]`, body: `Nuova idea: ${proposal.title}`, agentId: agent.id, url: `/agente/${agent.id}`, tag: 'proposte' });
    } else if (batch.length > 1) {
      const names = [...new Set(batch.map(({ agent }) => agent.name))].join(', ');
      send({ title: 'HUB', body: `${batch.length} nuove proposte: ${names}`, agentId: null, url: '/proposte', tag: 'proposte' });
    }
  };
  return {
    add(proposal, agent) {
      items.push({ proposal, agent });
      if (!timer) timer = setTimeout(flush, delayMs);
    },
  };
}

export function runDoneMessage(proposal, agent) {
  const body = proposal.status === 'done'
    ? `Fatto: ${proposal.title} (branch ${proposal.run?.branch})`
    : `Non riuscito: ${proposal.title} (${proposal.run?.note || 'errore'})`;
  return { title: `[${agent.name}]`, body, agentId: agent.id, url: `/lavoro/${proposal.id}`, tag: `lavoro-${proposal.id}` };
}

const batcher = createBatcher({ send: (message) => sendPush(message).catch(() => {}) });
export const notifyProposal = (proposal, agent) => batcher.add(proposal, agent);
export const notifyRunDone = (proposal, agent) => sendPush(runDoneMessage(proposal, agent)).catch(() => {});
