import { api } from './api.js';
import { state } from './state.js';
import { showBanner } from './errors.js';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((char) => char.charCodeAt(0)));
}

function setLabel(text) {
  document.getElementById('btn-push').textContent = text;
}

export function initPush() {
  document.getElementById('btn-push').addEventListener('click', () => enableNotifications());
  // Dopo un ricaricamento il tasto deve ricordare l'iscrizione gia' attiva.
  if ('serviceWorker' in navigator && 'PushManager' in window) {
    navigator.serviceWorker.ready
      .then((registration) => registration.pushManager.getSubscription())
      .then((subscription) => subscription && setLabel('[PUSH ON]'))
      .catch(() => {});
  }
}

export async function enableNotifications() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    setLabel('[PUSH N/D]');
    // Su iOS PushManager esiste solo nella PWA installata.
    showBanner('[push] Notifiche disponibili solo dall’app installata: Condividi → Aggiungi alla schermata Home.', { notice: true });
    return;
  }
  if (!state.push.enabled || !state.push.publicKey) {
    setLabel('[PUSH OFF]');
    showBanner('[push] Push disattivata sul bridge: mancano le chiavi VAPID in .env.', { notice: true });
    return;
  }
  try {
    const registration = await navigator.serviceWorker.ready;
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      setLabel('[PUSH NO]');
      return;
    }
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(state.push.publicKey),
    });
    await api.subscribePush(subscription.toJSON());
    setLabel('[PUSH ON]');
  } catch {
    setLabel('[PUSH ERR]');
  }
}
