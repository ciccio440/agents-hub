import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRateLimits, chooseExecutor, branchFor, parseRunOutput, lastText, executorPrompt } from '../bridge/executor.js';

const SAMPLE = [
  '{"type":"system","subtype":"init"}',
  '{"type":"rate_limit_event","rate_limit_info":{"status":"allowed","unifiedWindows":{"five_hour":{"utilization":0.06},"seven_day":{"utilization":0}}}}',
  '{"type":"assistant"}',
].join('\n');

test('parseRateLimits legge le finestre 5 ore e settimanale', () => {
  assert.deepEqual(parseRateLimits(SAMPLE), { fiveHour: 0.06, sevenDay: 0 });
  assert.equal(parseRateLimits('{"type":"assistant"}\nnot json'), null);
});

test('chooseExecutor: Claude solo sotto le soglie e se abilitato', () => {
  assert.equal(chooseExecutor({ fiveHour: 0.8, sevenDay: 0.7 }, true), 'claude');
  assert.equal(chooseExecutor({ fiveHour: 0, sevenDay: 0.71 }, true), 'glm');
  assert.equal(chooseExecutor({ fiveHour: 0.81, sevenDay: 0 }, true), 'glm');
  assert.equal(chooseExecutor(null, true), 'glm');
  assert.equal(chooseExecutor({ fiveHour: 0, sevenDay: 0 }, false), 'glm');
});

test('branchFor crea un nome di branch sicuro', () => {
  assert.equal(branchFor({ title: 'Login sicuro!', id: 'p_ab12cd34' }), 'hub/login-sicuro-cd34');
  assert.equal(branchFor({ title: 'Àccènti & spazi   doppi', id: 'p_00000001' }), 'hub/accenti-spazi-doppi-0001');
  assert.ok(branchFor({ title: 'x'.repeat(100), id: 'p_00000001' }).length <= 4 + 40 + 5);
});

test('parseRunOutput trova il JSON dopo le righe di Paseo', () => {
  const out = 'Created workspace wks_1 - hub/x (hub/x)\nTip: pass --workspace\n{\n  "agentId": "d408ff90-ee81",\n  "status": "running"\n}\n';
  assert.equal(parseRunOutput(out).agentId, 'd408ff90-ee81');
  assert.equal(parseRunOutput('Error: daemon not running'), null);
});

test('lastText prende l\'ultimo testo dell\'agente, non le azioni', () => {
  const log = '[User] fai x\nInizio.\n[Write] a.py\nFatto! Ho creato a.py.\nUsalo cosi.\n[Thought] ok';
  assert.equal(lastText(log), 'Fatto! Ho creato a.py.\nUsalo cosi.');
  assert.equal(lastText('[User] x\n[Write] a'), '');
});

test('executorPrompt chiede commit sul branch e riassunto', () => {
  const text = executorPrompt({ title: 'Login', prompt: 'Aggiungi hash' }, 'hub/login-0001');
  assert.ok(text.includes('hub/login-0001') && text.includes('Aggiungi hash') && /commit/i.test(text));
});
