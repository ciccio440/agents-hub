// Proposte autonome: ogni 6 ore per agente con progetto (il mestiere ne orienta l'idea),
// mai di notte, un'ora di pausa dopo un errore,
// al massimo una aperta per agente (la concorrenza la limita proposalLane).
import { store } from './store.js';
import { generateProposal, hasOpenProposal } from './proposals.js';
import { broadcast, setAgentState } from './realtime.js';
import { notifyProposal } from './notify.js';
import { isGitRepo } from './projects.js';

const EVERY_MS = 6 * 3600 * 1000;
const OPEN = new Set(['pending', 'discussed']);
const RETRY_MS = 3600 * 1000;
const busy = new Set();
const tries = new Map(); // agentId -> ultimo tentativo (anche fallito)

export function isNight(date) {
  const hour = date.getHours();
  return hour >= 23 || hour < 8;
}

export function dueAgents(agents, proposals, now, inFlight = busy, lastTries = tries) {
  if (isNight(now)) return [];
  return agents.filter((agent) => {
    if (!agent.project || inFlight.has(agent.id)) return false;
    if (now.getTime() - (lastTries.get(agent.id) || 0) < RETRY_MS) return false;
    const own = proposals.filter((p) => p.agentId === agent.id);
    if (own.some((p) => OPEN.has(p.status))) return false;
    const last = Math.max(0, ...own.map((p) => p.createdAt || 0));
    return now.getTime() - last >= EVERY_MS;
  });
}

/** Le proposte che il client mostra: le ultime 60 (aperte, in corso, finite). */
export function visibleProposals() {
  return store.getProposals().slice(0, 60).map((p) => ({ ...p, git: Boolean(p.project) && isGitRepo(p.project) }));
}

export function broadcastProposals() {
  broadcast({ type: 'proposals', proposals: visibleProposals() });
}

async function propose(agent) {
  busy.add(agent.id);
  tries.set(agent.id, Date.now());
  setAgentState(agent.id, 'thinking');
  try {
    const proposal = await generateProposal(agent);
    if (proposal) {
      broadcastProposals();
      notifyProposal(proposal, agent);
    }
  } finally {
    busy.delete(agent.id);
    setAgentState(agent.id, 'idle');
  }
}

/** "Proponi ora": salta le 6 ore e la notte, non la proposta gia' aperta. */
export function proposeNow(agentId) {
  const agent = store.getAgent(agentId);
  if (!agent) return 'missing';
  if (!agent.project) return 'no-project';
  if (hasOpenProposal(agentId)) return 'open';
  if (busy.has(agentId)) return 'busy';
  propose(agent);
  return 'started';
}

export function startScheduler({ intervalMs = 600000 } = {}) {
  const tick = () => {
    for (const agent of dueAgents(store.getAgents(), store.getProposals(), new Date())) propose(agent);
  };
  setTimeout(tick, 30000).unref?.();
  setInterval(tick, intervalMs).unref?.();
}
