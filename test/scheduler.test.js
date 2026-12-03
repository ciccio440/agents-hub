import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNight, dueAgents } from '../bridge/scheduler.js';

const at = (h, m = 0) => new Date(2026, 11, 3, h, m);

test('isNight: dalle 23 alle 8 escluse le 8', () => {
  assert.equal(isNight(at(22, 59)), false);
  assert.equal(isNight(at(23, 0)), true);
  assert.equal(isNight(at(7, 59)), true);
  assert.equal(isNight(at(8, 0)), false);
});

test('dueAgents rispetta progetto, proposte aperte e 6 ore', () => {
  const now = at(12);
  const H = 3600 * 1000;
  const agents = [
    { id: 'a', project: 'D:\\x' },
    { id: 'b', project: '' },
    { id: 'c', project: 'D:\\x' },
    { id: 'd', project: 'D:\\x' },
    { id: 'e', project: 'D:\\x' },
  ];
  const proposals = [
    { agentId: 'c', status: 'pending', createdAt: now - 10 * H },
    { agentId: 'd', status: 'done', createdAt: now - (6 * H - 60000) },
    { agentId: 'e', status: 'discarded', createdAt: now - 6 * H },
  ];
  assert.deepEqual(dueAgents(agents, proposals, new Date(now)).map((a) => a.id), ['a', 'b', 'e']);
  assert.deepEqual(dueAgents(agents, proposals, at(23, 30)), []);
  assert.deepEqual(dueAgents(agents, proposals, new Date(now), new Set(['a'])).map((a) => a.id), ['b', 'e']);
});

test("dueAgents aspetta un'ora dopo un tentativo fallito", () => {
  const now = at(12);
  const tries = new Map([['a', now.getTime() - 30 * 60000], ['b', now.getTime() - 61 * 60000]]);
  const agents = [{ id: 'a', project: 'D:/x' }, { id: 'b', project: '' }];
  assert.deepEqual(dueAgents(agents, [], now, new Set(), tries).map((a) => a.id), ['b']);
});
