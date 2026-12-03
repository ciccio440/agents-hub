import { api } from './api.js';
import { state } from './state.js';

/**
 * Selettore dei modelli NVIDIA.
 *
 * L'elenco arriva dal bridge (GET /api/models), che interroga l'API NVIDIA e
 * scarta i modelli che non reggono una chat (embedding, guard, encoder).
 * Ogni <select> viene popolato dalla stessa lista.
 */

const selects = [];

export function registerModelSelect(id) {
  const element = document.getElementById(id);
  if (!element) return;
  selects.push(element);
  element.addEventListener('change', () => {
    state.model = element.value;
  });
}

function optionLabel(model) {
  const label = model.label || model.id;
  const marks = [];
  if (model.status === 'flaky') marks.push('instabile');
  if (model.slow) marks.push('lento');
  if (model.status === 'candidate') marks.push('non verificato');
  return marks.length ? `${label} · ${marks.join(' · ')}` : label;
}

function fillSelect(element, models, selected) {
  element.innerHTML = '';
  const target = selected || state.model || '';
  let matched = false;

  for (const model of models) {
    const option = document.createElement('option');
    option.value = model.id;
    option.textContent = optionLabel(model);
    if (model.id === target) {
      option.selected = true;
      matched = true;
    }
    element.appendChild(option);
  }

  // Se l'agente usa un modello che non e' piu' nell'elenco (es. rimosso
  // dall'account), lo mostriamo comunque come voce corrente.
  if (target && !matched) {
    const option = document.createElement('option');
    option.value = target;
    option.textContent = `${target} (non disponibile)`;
    option.selected = true;
    element.appendChild(option);
  }

  if (!target && models.length) {
    element.value = models[0].id;
    state.model = models[0].id;
  }
}

/** Carica i modelli e aggiorna tutti i select registrati. */
export async function loadModels({ refresh = false } = {}) {
  try {
    const payload = await api.models({ refresh });
    state.models = payload?.models || [];
    state.model = payload?.default || state.model;
  } catch {
    state.models = state.models || [];
  }

  for (const element of selects) {
    fillSelect(element, state.models, element.dataset.pinned || '');
  }
  return state.models;
}

/** Imposta il modello di un select specifico (chat di un agente). */
export function setModelFor(selectId, modelId) {
  const element = document.getElementById(selectId);
  if (!element) return;
  element.dataset.pinned = modelId || '';
  if (modelId) {
    const exists = [...element.options].some((option) => option.value === modelId);
    if (!exists) {
      const option = document.createElement('option');
      option.value = modelId;
      option.textContent = `${modelId} (non disponibile)`;
      element.appendChild(option);
    }
    element.value = modelId;
  }
}
