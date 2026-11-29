import { api } from './api.js';
import { state } from './state.js';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((char) => char.charCodeAt(0)));
}

function setLabel(text) {
  document.getElementById('btn-push').textContent = text;
}

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

export function initPush() {
  document.getElementById('btn-push').addEventListener('click', () => enableNotifications());
}

export async function enableNotifications() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    setLabel('[PUSH N/D]');
    return;
  }
  if (!state.push.enabled || !state.push.publicKey) {
    setLabel('[PUSH OFF]');
    return;
  }
  try {
    const registration = await navigator.serviceWorker.ready;
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      setLabel('[PUSH NEGATA]');
      return;
    }
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(state.push.publicKey),
    });
    await api.subscribePush(subscription.toJSON());
    setLabel('[PUSH ON]');
    if (!isStandalone()) {
      setLabel('[PUSH ON ·]');
    }
  } catch {
    setLabel('[PUSH ERR]');
  }
}
