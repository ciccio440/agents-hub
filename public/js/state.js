// Stato condiviso del client (agents, push, modelli, modello di default).
export const state = {
  agents: [],
  errors: [],
  push: { enabled: false, publicKey: '' },
  models: [],
  model: '',
  agentStates: {}, // ultimo stato omino per agente (idle, listening, thinking, alert...)
};

export function agentById(id) {
  return state.agents.find((agent) => agent.id === id) || null;
}

export function setAgents(agents) {
  state.agents = agents || [];
}
