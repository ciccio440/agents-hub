import { api } from './api.js';
import { state } from './state.js';
import { showBanner } from './errors.js';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((char) => char.charCodeAt(0)));
}

/** Il LED rosso sul tasto campanella dice se le notifiche sono attive. */
function setPushOn(on) {
  const button = document.getElementById('btn-push');
  button.toggleAttribute('data-on', on);
  button.setAttribute('aria-label', on ? 'Notifiche attive' : 'Attiva le notifiche');
}

export function initPush() {
  document.getElementById('btn-push').addEventListener('click', () => enableNotifications());
  // Dopo un ricaricamento il tasto deve ricordare l'iscrizione gia' attiva.
  if ('serviceWorker' in navigator && 'PushManager' in window) {
    navigator.serviceWorker.ready
      .then((registration) => registration.pushManager.getSubscription())
      .then((subscription) => setPushOn(Boolean(subscription)))
      .catch(() => {});
  }
}

export async function enableNotifications() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    // Su iOS PushManager esiste solo nella PWA installata.
    showBanner('Disponibili solo dall’app installata: Condividi, poi Aggiungi alla schermata Home.', { kind: 'push', notice: true });
    return;
  }
  if (!state.push.enabled || !state.push.publicKey) {
    showBanner('Push disattivata sul bridge: mancano le chiavi VAPID in .env.', { kind: 'push', notice: true });
    return;
  }
  try {
    const registration = await navigator.serviceWorker.ready;
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      setPushOn(false);
      showBanner('Permesso negato: riattiva le notifiche da Impostazioni, Notifiche, Ufficio.', { kind: 'push', notice: true });
      return;
    }
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(state.push.publicKey),
    });
    await api.subscribePush(subscription.toJSON());
    setPushOn(true);
    showBanner('Notifiche attive: riceverai errori e avvisi anche ad app chiusa.', { kind: 'push', notice: true });
  } catch {
    showBanner('Iscrizione alle notifiche fallita: riprova dall’app installata.', { kind: 'push' });
  }
}
