import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = path.join(ROOT, 'data');

const files = {
  agents: path.join(DATA_DIR, 'agents.json'),
  history: path.join(DATA_DIR, 'history.json'),
  subscriptions: path.join(DATA_DIR, 'subscriptions.json'),
  errors: path.join(DATA_DIR, 'errors.json'),
  proposals: path.join(DATA_DIR, 'proposals.json'),
};

function read(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function write(file, value) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}

const state = {
  agents: read(files.agents, []),
  history: read(files.history, {}),
  subscriptions: read(files.subscriptions, []),
  errors: read(files.errors, []),
  proposals: read(files.proposals, []),
};

const MAX_ERRORS = 200;

export const store = {
  getAgents() {
    return state.agents;
  },

  getAgent(id) {
    return state.agents.find((agent) => agent.id === id) || null;
  },

  addAgent(agent) {
    state.agents.push(agent);
    write(files.agents, state.agents);
    return agent;
  },

  updateAgent(id, patch) {
    const agent = this.getAgent(id);
    if (!agent) return null;
    Object.assign(agent, patch);
    write(files.agents, state.agents);
    return agent;
  },

  removeAgent(id) {
    state.agents = state.agents.filter((agent) => agent.id !== id);
    delete state.history[id];
    state.proposals = state.proposals.filter((proposal) => proposal.agentId !== id);
    write(files.agents, state.agents);
    write(files.history, state.history);
    write(files.proposals, state.proposals);
  },

  getProposals() {
    return state.proposals;
  },

  getProposal(id) {
    return state.proposals.find((proposal) => proposal.id === id) || null;
  },

  addProposal(proposal) {
    state.proposals.unshift(proposal);
    if (state.proposals.length > 300) state.proposals.length = 300;
    write(files.proposals, state.proposals);
    return proposal;
  },

  updateProposal(id, patch) {
    const proposal = this.getProposal(id);
    if (!proposal) return null;
    Object.assign(proposal, patch);
    write(files.proposals, state.proposals);
    return proposal;
  },

  getHistory(agentId) {
    return state.history[agentId] || [];
  },

  addMessage(agentId, role, content) {
    if (!state.history[agentId]) state.history[agentId] = [];
    const message = { role, content, at: Date.now() };
    state.history[agentId].push(message);
    write(files.history, state.history);
    return message;
  },

  getErrors() {
    return state.errors;
  },

  addError(entry) {
    state.errors.unshift(entry);
    if (state.errors.length > MAX_ERRORS) state.errors.length = MAX_ERRORS;
    write(files.errors, state.errors);
    return entry;
  },

  getSubscriptions() {
    return state.subscriptions;
  },

  addSubscription(subscription) {
    const exists = state.subscriptions.some((sub) => sub.endpoint === subscription.endpoint);
    if (exists) return;
    state.subscriptions.push(subscription);
    write(files.subscriptions, state.subscriptions);
  },

  removeSubscription(endpoint) {
    state.subscriptions = state.subscriptions.filter((sub) => sub.endpoint !== endpoint);
    write(files.subscriptions, state.subscriptions);
  },
};

// Le scrivanie disegnate in public/js/office.js (DESKS): tenere allineati.
export const MAX_DESKS = 4;

/** Assegna la prima scrivania libera. */
export function assignDesk(agents) {
  const used = new Set(agents.map((agent) => agent.desk));
  for (let desk = 0; desk < MAX_DESKS; desk += 1) {
    if (!used.has(desk)) return desk;
  }
  return agents.length % MAX_DESKS;
}

export function newAgent(input) {
  const variants = ['antenna', 'visor', 'ears'];
  const desk = assignDesk(state.agents);
  const variant = variants[state.agents.length % variants.length];
  return {
    id: `a_${crypto.randomBytes(4).toString('hex')}`,
    name: String(input.name || 'AGENTE').slice(0, 24),
    role: String(input.role || '').slice(0, 80),
    tasks: String(input.tasks || '').slice(0, 400),
    model: String(input.model || '').slice(0, 80),
    project: '',
    job: '',
    desk,
    variant,
    createdAt: Date.now(),
  };
}
