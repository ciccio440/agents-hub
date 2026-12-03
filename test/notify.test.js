import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createBatcher, runDoneMessage } from '../bridge/notify.js';

const agent = (id, name) => ({ id, name });
const proposal = (id, agentId, title) => ({ id, agentId, title });

test('due proposte nella stessa finestra diventano una notifica sola', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const sent = [];
  const batcher = createBatcher({ delayMs: 60000, send: (m) => sent.push(m) });
  batcher.add(proposal('p1', 'a1', 'Uno'), agent('a1', 'Pixel'));
  mock.timers.tick(10000);
  batcher.add(proposal('p2', 'a2', 'Due'), agent('a2', 'Bit'));
  mock.timers.tick(49999);
  assert.equal(sent.length, 0);
  mock.timers.tick(1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body, '2 nuove proposte: Pixel, Bit');
  assert.equal(sent[0].url, '/proposte');
  mock.timers.reset();
});

test('una proposta sola apre la chat del suo agente', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const sent = [];
  const batcher = createBatcher({ delayMs: 60000, send: (m) => sent.push(m) });
  batcher.add(proposal('p1', 'a1', 'Login sicuro'), agent('a1', 'Pixel'));
  mock.timers.tick(60000);
  assert.deepEqual(sent[0], { title: '[Pixel]', body: 'Nuova idea: Login sicuro', agentId: 'a1', url: '/agente/a1', tag: 'proposte' });
  mock.timers.reset();
});

test('la fine lavoro e una notifica separata e immediata', () => {
  const ok = runDoneMessage({ id: 'p9', title: 'Login', status: 'done', run: { branch: 'hub/login-p9' } }, agent('a1', 'Pixel'));
  assert.deepEqual(ok, { title: '[Pixel]', body: 'Fatto: Login (branch hub/login-p9)', agentId: 'a1', url: '/lavoro/p9', tag: 'lavoro-p9' });
  const ko = runDoneMessage({ id: 'p9', title: 'Login', status: 'failed', run: { note: 'Paseo non risponde' } }, agent('a1', 'Pixel'));
  assert.equal(ko.body, 'Non riuscito: Login (Paseo non risponde)');
});
