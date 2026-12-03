import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Lane } from '../bridge/queue.js';

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};
const tick = () => new Promise((r) => setImmediate(r));

test('Lane limita i task contemporanei', async () => {
  const lane = new Lane(3);
  const gates = Array.from({ length: 5 }, deferred);
  const runs = gates.map((g) => lane.run(() => g.promise));
  await tick();
  assert.equal(lane.active, 3);
  assert.equal(lane.waiting, 2);
  gates[0].resolve('a');
  assert.equal(await runs[0], 'a');
  await tick();
  assert.equal(lane.active, 3);
  assert.equal(lane.waiting, 1);
  gates[1].reject(new Error('x'));
  await assert.rejects(runs[1], /x/);
  await tick();
  assert.equal(lane.active, 3);
  assert.equal(lane.waiting, 0);
  gates.slice(2).forEach((g) => g.resolve());
  await Promise.all(runs.slice(2));
  assert.equal(lane.active, 0);
});
