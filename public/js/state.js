// Stato condiviso del client (agents, push, modelli, modello di default).
export const state = {
  agents: [],
  errors: [],
  push: { enabled: false, publicKey: '' },
  models: [],
  model: '',
  agentStates: {}, // ultimo stato omino per agente (idle, listening, thinking, alert...)
  jobs: [], // mestieri tra cui scegliere (id, label)
  proposals: [], // ultime proposte (aperte, in corso, finite) di tutti gli agenti
};

export const OPEN_PROPOSAL = new Set(['pending', 'discussed']);

export function openProposalOf(agentId) {
  return state.proposals.find((p) => p.agentId === agentId && OPEN_PROPOSAL.has(p.status)) || null;
}

export function runningProposalOf(agentId) {
  return state.proposals.find((p) => p.agentId === agentId && p.status === 'running') || null;
}

export function agentById(id) {
  return state.agents.find((agent) => agent.id === id) || null;
}

export function setAgents(agents) {
  state.agents = agents || [];
}
