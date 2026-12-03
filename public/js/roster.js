import { dotText, dotIcon } from './dots.js';

// Le scrivanie: come MAX_DESKS in bridge/store.js e DESKS in office.js.
const SLOTS = 4;
const WORKING = new Set(['listening', 'thinking', 'speaking', 'walking', 'entering']);
const STATE_TEXT = {
  idle: 'Libero',
  listening: 'Ti ascolta',
  thinking: 'Sta pensando',
  speaking: 'Risponde',
  walking: 'Sta arrivando',
  entering: 'Sta arrivando',
  alert: 'Errore: apri la chat',
};

/**
 * Glyph bar (una striscia LED per scrivania) + griglia di card agente.
 * Le scrivanie libere sono il tasto per assumere un nuovo agente.
 */
export function createRoster({ grid, glyph, summary, onSelect, onCreate }) {
  let agents = [];
  const states = new Map();
  let selectedId = null;

  function slots() {
    const bySlot = new Array(SLOTS).fill(null);
    agents.forEach((agent, index) => {
      let desk = Number.isInteger(agent.desk) ? agent.desk % SLOTS : index % SLOTS;
      while (bySlot[desk] && bySlot.includes(null)) desk = (desk + 1) % SLOTS;
      bySlot[desk] = agent;
    });
    return bySlot;
  }

  function card(agent) {
    const state = states.get(agent.id) || 'idle';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'agent-card';
    button.dataset.state = WORKING.has(state) ? 'working' : state;
    if (agent.id === selectedId) button.classList.add('selected');
    button.setAttribute('aria-label', `${agent.name}, ${STATE_TEXT[state] || state}. Apri la chat`);

    const head = document.createElement('span');
    head.className = 'card-head';
    const name = document.createElement('span');
    name.className = 'card-name';
    name.appendChild(dotText(agent.name.slice(0, 10), { pitch: 3 }));
    const led = document.createElement('i');
    led.className = 'led';
    head.append(name, led);

    const role = document.createElement('span');
    role.className = 'card-role';
    role.textContent = agent.role || 'Senza ruolo';

    const status = document.createElement('span');
    status.className = 'card-state';
    status.textContent = STATE_TEXT[state] || state;

    button.append(head, role, status);
    button.addEventListener('click', () => onSelect?.(agent.id));
    return button;
  }

  function freeCard() {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'agent-card free';
    const icon = document.createElement('span');
    icon.className = 'free-icon';
    icon.appendChild(dotIcon('plus', { pitch: 4 }));
    const text = document.createElement('span');
    text.className = 'card-role';
    text.textContent = 'Scrivania libera: assumi un agente';
    button.append(icon, text);
    button.addEventListener('click', () => onCreate?.());
    return button;
  }

  function render() {
    const bySlot = slots();
    grid.replaceChildren(...bySlot.map((agent) => (agent ? card(agent) : freeCard())));

    glyph.replaceChildren(
      ...bySlot.map((agent) => {
        const bar = document.createElement('i');
        const state = agent ? states.get(agent.id) || 'idle' : 'free';
        bar.className = 'glyph-bar';
        bar.dataset.state = WORKING.has(state) ? 'working' : state;
        return bar;
      }),
    );

    const working = agents.filter((agent) => WORKING.has(states.get(agent.id))).length;
    const alerts = agents.filter((agent) => states.get(agent.id) === 'alert').length;
    const parts = [agents.length === 1 ? '1 agente' : `${agents.length} agenti`];
    if (working) parts.push(`${working} al lavoro`);
    if (alerts) parts.push(alerts === 1 ? '1 in errore' : `${alerts} in errore`);
    if (!agents.length) parts[0] = 'Ufficio vuoto';
    summary.textContent = parts.join(', ');
  }

  return {
    setAgents(list) {
      agents = list || [];
      render();
    },
    setState(id, state) {
      states.set(id, state);
      render();
    },
    select(id) {
      selectedId = id;
      render();
    },
  };
}
