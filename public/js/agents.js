import { api } from './api.js';
import { state } from './state.js';
import { showView, closeSheet, currentAgent } from './chat.js';
import { setModelFor } from './models.js';

export function initAgents() {
  const errorElement = document.getElementById('create-error');

  document.getElementById('btn-add').addEventListener('click', () => {
    document.getElementById('create-form').reset();
    errorElement.textContent = '';
    setModelFor('create-model', state.model || '');
    showView('create', '[NUOVO AGENTE]');
  });

  document.getElementById('create-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.target;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    errorElement.textContent = '';
    try {
      await api.createAgent({
        name: document.getElementById('create-name').value.trim(),
        role: document.getElementById('create-role').value.trim(),
        tasks: document.getElementById('create-tasks').value.trim(),
        model: document.getElementById('create-model').value.trim(),
      });
      closeSheet();
    } catch (error) {
      errorElement.textContent = error.message.toUpperCase();
    } finally {
      button.disabled = false;
    }
  });

  document.getElementById('btn-fire').addEventListener('click', async () => {
    const agent = currentAgent();
    if (!agent || !confirm(`Licenziare ${agent.name}? Lo storico chat viene cancellato.`)) return;
    try {
      closeSheet();
      history.replaceState({}, '', '/');
      await api.deleteAgent(agent.id);
    } catch (error) {
      alert(error.message);
    }
  });
}
