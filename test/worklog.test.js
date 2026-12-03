import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLogLine, parseLog } from '../bridge/worklog.js';

test('parseLogLine distingue utente, azioni, pensieri e testo', () => {
  assert.deepEqual(parseLogLine('[User] crea un test'), { kind: 'user', text: 'crea un test' });
  assert.deepEqual(parseLogLine('[Write] D:\\x\\a.py'), { kind: 'tool', tool: 'Write', text: 'D:\\x\\a.py' });
  assert.deepEqual(parseLogLine('[Search] **'), { kind: 'tool', tool: 'Search', text: '**' });
  assert.deepEqual(parseLogLine('[Thought] devo leggere il file'), { kind: 'thought', text: 'devo leggere il file' });
  assert.deepEqual(parseLogLine('Fatto! Ho creato i file'), { kind: 'text', text: 'Fatto! Ho creato i file' });
});

test('parseLog unisce le righe di testo consecutive in un messaggio', () => {
  const items = parseLog('[User] ciao\nRiga uno\nRiga due\n[Write] a.py\n\nFine');
  assert.deepEqual(items.map((i) => i.kind), ['user', 'text', 'tool', 'text']);
  assert.equal(items[1].text, 'Riga uno\nRiga due');
});

test('parseLog scarta le righe di servizio della CLI di Paseo', () => {
  assert.deepEqual(parseLog('--- Following logs (last 10 entries; Ctrl+C to stop) ---\nFatto'), [{ kind: 'text', text: 'Fatto' }]);
});
