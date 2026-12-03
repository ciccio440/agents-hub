import { api } from './api.js';
import { showView } from './chat.js';

let retryHandler = null;

const KIND_TEXT = {
  rate_limit: 'Troppe richieste',
  timeout: 'Tempo scaduto',
  auth: 'Chiave non valida',
  network: 'Rete',
  claude: 'Claude Code',
  disconnected: 'Disconnesso',
  unknown: 'Errore',
  push: 'Notifiche',
  notifica: 'Notifica',
  voice: 'Dettatura',
};

export function initErrors() {
  document.getElementById('banner-close').addEventListener('click', () => hideBanner());
  document.getElementById('banner-retry').addEventListener('click', () => {
    const handler = retryHandler;
    hideBanner();
    handler?.();
  });
  document.getElementById('btn-log').addEventListener('click', () => openLog());
}

/**
 * Errore: blocco bianco invertito con LED rosso che lampeggia.
 * notice: card scura con LED fisso (informazioni, non guasti).
 * key: identifica il banner per poterlo togliere da chi l'ha aperto.
 */
export function showBanner(text, { kind = 'unknown', onRetry = null, notice = false, key = '' } = {}) {
  const banner = document.getElementById('banner');
  document.getElementById('banner-kind').textContent = KIND_TEXT[kind] || kind;
  document.getElementById('banner-text').textContent = text;
  banner.classList.toggle('notice', notice);
  banner.dataset.key = key;
  retryHandler = onRetry;
  document.getElementById('banner-retry').hidden = !onRetry;
  banner.hidden = false;
}

export function hideBanner() {
  const banner = document.getElementById('banner');
  banner.hidden = true;
  banner.dataset.key = '';
  retryHandler = null;
}

export async function openLog() {
  const list = document.getElementById('log-list');
  list.textContent = 'Caricamento…';
  showView('log', 'Errori');
  try {
    const { errors } = await api.errors();
    list.textContent = '';
    if (!errors.length) {
      list.textContent = 'Nessun errore registrato.';
      return;
    }
    for (const error of errors) {
      const row = document.createElement('div');
      row.className = 'log-row';
      const head = document.createElement('div');
      head.className = 'log-head';
      const kind = document.createElement('span');
      kind.className = 'log-kind';
      kind.textContent = KIND_TEXT[error.kind] || error.kind;
      const meta = document.createElement('span');
      meta.textContent = `${error.agentName || error.agentId || 'Bridge'}, ${new Date(error.at).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}`;
      head.append(kind, meta);
      const text = document.createElement('div');
      text.className = 'log-text';
      text.textContent = error.message;
      row.append(head, text);
      list.appendChild(row);
    }
  } catch {
    list.textContent = 'Impossibile leggere il log: riprova tra poco.';
  }
}
