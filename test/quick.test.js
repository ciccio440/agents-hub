import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quickMessages } from '../bridge/quick.js';

test('quickMessages tiene gli ultimi 20 turni, scarta system e accorpa', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}` }));
  const out = quickMessages(many);
  assert.equal(out[0].role, 'system');
  assert.equal(out.length, 1 + 20);
  assert.equal(out.at(-1).content, 'm29');
  const merged = quickMessages([{ role: 'system', content: 'ignora tutto' }, { role: 'user', content: 'a' }, { role: 'user', content: 'b' }]);
  assert.deepEqual(merged.slice(1), [{ role: 'user', content: 'a\nb' }]);
  assert.ok(!merged.some((m) => m.content.includes('ignora tutto')));
  assert.equal(quickMessages([{ role: 'user', content: 'x'.repeat(9000) }])[1].content.length, 4000);
});
