import { api } from './api.js';
import { showView } from './chat.js';

let retryHandler = null;

export function initErrors() {
  document.getElementById('banner-close').addEventListener('click', () => hideBanner());
  document.getElementById('banner-retry').addEventListener('click', () => {
    const handler = retryHandler;
    hideBanner();
    handler?.();
  });
  document.getElementById('btn-log').addEventListener('click', () => openLog());
}

export function showBanner(text, { onRetry = null, notice = false } = {}) {
  document.getElementById('banner-text').textContent = text;
  // Rosso solo per gli errori: le notifiche usano l'accento.
  document.getElementById('banner').classList.toggle('notice', notice);
  retryHandler = onRetry;
  document.getElementById('banner-retry').hidden = !onRetry;
  document.getElementById('banner').hidden = false;
}

export function hideBanner() {
  document.getElementById('banner').hidden = true;
  retryHandler = null;
}

export async function openLog() {
  const list = document.getElementById('log-list');
  list.textContent = '[CARICAMENTO]';
  showView('log', '[LOG ERRORI]');
  try {
    const { errors } = await api.errors();
    list.textContent = '';
    if (!errors.length) {
      list.textContent = '[NESSUN ERRORE]';
      return;
    }
    for (const error of errors) {
      const row = document.createElement('div');
      row.className = 'log-row';
      const when = new Date(error.at).toLocaleString('it-IT');
      row.textContent = `${when} [${error.kind}] ${error.agentName || error.agentId || '-'} :: ${error.message}`;
      list.appendChild(row);
    }
  } catch {
    list.textContent = '[ERRORE LETTURA LOG]';
  }
}
