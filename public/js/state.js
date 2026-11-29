// Stato condiviso del client (agents, push, modello di default).
export const state = {
  agents: [],
  errors: [],
  push: { enabled: false, publicKey: '' },
  model: '',
};

export function agentById(id) {
  return state.agents.find((agent) => agent.id === id) || null;
}

export function setAgents(agents) {
  state.agents = agents || [];
}
