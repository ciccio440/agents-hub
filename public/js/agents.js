import { api } from './api.js';
import { state } from './state.js';
import { showView, closeSheet } from './chat.js';

export function initAgents() {
  document.getElementById('btn-add').addEventListener('click', () => {
    document.getElementById('create-model').value = state.model || '';
    document.getElementById('create-form').reset();
    document.getElementById('create-model').value = state.model || '';
    showView('create');
  });

  document.getElementById('create-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.target;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await api.createAgent({
        name: document.getElementById('create-name').value.trim(),
        role: document.getElementById('create-role').value.trim(),
        tasks: document.getElementById('create-tasks').value.trim(),
        model: document.getElementById('create-model').value.trim(),
      });
      closeSheet();
    } catch (error) {
      document.getElementById('create-name').focus();
    } finally {
      button.disabled = false;
    }
  });
}
