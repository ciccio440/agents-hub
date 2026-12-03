// Progetto dell'agente: riga nella chat e vista per sfogliare le cartelle del PC.
import { api } from './api.js';
import { agentById, state } from './state.js';
import { showView, openChat } from './chat.js';
import { setDots } from './dots.js';

let agentId = null;
let current = null; // cartella mostrata

const baseName = (p) => String(p || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;

export function renderProjectRow(id) {
  const agent = agentById(id);
  document.getElementById('project-name').textContent = agent?.project ? `Progetto: ${baseName(agent.project)}` : 'Nessun progetto: non propone nulla';
  // Il mestiere si sceglie dopo il progetto.
  const row = document.getElementById('job-row');
  const select = document.getElementById('job-select');
  row.hidden = !agent?.project;
  select.replaceChildren(new Option('Nessuno: usa ruolo e compiti', ''), ...state.jobs.map((job) => new Option(job.label, job.id)));
  select.value = agent?.job || '';
}

async function show(path) {
  const error = document.getElementById('dir-error');
  error.textContent = '';
  let data;
  try {
    data = await api.fs(path);
  } catch (e) {
    error.textContent = e.message;
    return;
  }
  current = data.path;
  document.getElementById('dir-path').textContent = data.path;
  const list = document.getElementById('dir-list');
  const rows = [];
  if (data.parent) rows.push(row('Su di un livello', data.parent, false, true));
  for (const dir of data.dirs) rows.push(row(dir.name, dir.path, dir.git));
  if (!data.dirs.length) {
    const empty = document.createElement('p');
    empty.className = 'project-note';
    empty.textContent = 'Nessuna sottocartella.';
    rows.push(empty);
  }
  list.replaceChildren(...rows);
  list.scrollTop = 0;
}

function row(name, path, git, up = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `dir-row${up ? ' up' : ''}`;
  const label = document.createElement('span');
  label.textContent = name;
  button.append(label);
  if (git) {
    const chip = document.createElement('span');
    chip.className = 'dir-git';
    chip.textContent = 'git';
    button.append(chip);
  }
  button.addEventListener('click', () => show(path));
  return button;
}

async function pick(path) {
  try {
    await api.setProject(agentId, path);
    await openChat(agentId);
  } catch (e) {
    document.getElementById('dir-error').textContent = e.message;
  }
}

export function initProjects() {
  document.getElementById('btn-project').addEventListener('click', () => {
    const agent = agentById(agentId);
    if (!agent) return;
    setDots(document.getElementById('sheet-title'), 'PROGETTO', { pitch: 3 });
    showView('project');
    show(agent.project || '');
  });
  document.getElementById('dir-pick').addEventListener('click', () => current && pick(current));
  document.getElementById('job-select').addEventListener('change', (e) => api.setJob(agentId, e.target.value).catch(() => {}));
  document.getElementById('dir-clear').addEventListener('click', () => pick(''));
}

/** La chat agente e' aperta su questo agente. */
export function setProjectAgent(id) {
  agentId = id;
  renderProjectRow(id);
}
