import webpush from 'web-push';
import { config, pushEnabled } from './config.js';
import { store } from './store.js';

if (pushEnabled) {
  webpush.setVapidDetails(config.push.subject, config.push.publicKey, config.push.privateKey);
}

/** Invia una notifica Web Push a tutte le subscription salvate. */
export async function sendPush({ title, body, agentId = null, url = '', tag = 'hub' }) {
  if (!pushEnabled) return { sent: 0, disabled: true };
  const payload = JSON.stringify({ title, body, agentId, url, tag, at: Date.now() });
  let sent = 0;
  for (const subscription of store.getSubscriptions()) {
    try {
      await webpush.sendNotification(subscription, payload);
      sent += 1;
    } catch (error) {
      if (error?.statusCode === 404 || error?.statusCode === 410) {
        store.removeSubscription(subscription.endpoint);
      }
    }
  }
  return { sent, disabled: false };
}

export { pushEnabled };
