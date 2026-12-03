import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listDirs, projectContext, insideRoot, isGitRepo } from '../bridge/projects.js';

function tmpRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-proj-'));
  for (const dir of ['.git', 'node_modules', 'a', 'b/.git', 'Windows']) fs.mkdirSync(path.join(root, dir), { recursive: true });
  return root;
}

test('listDirs rifiuta percorsi fuori dalla radice', () => {
  const root = tmpRoot();
  assert.throws(() => listDirs(root, path.join(root, '..')), (e) => e.status === 403);
  assert.throws(() => listDirs(root, path.parse(root).root), (e) => e.status === 403);
  assert.throws(() => listDirs(root, path.join(root, 'nope')), (e) => e.status === 404);
  assert.equal(insideRoot(root, path.join(root, 'a')), true);
  assert.equal(insideRoot(root, `${root}-altro`), false);
});

test('listDirs nasconde cartelle di sistema e segnala i repo git', () => {
  const root = tmpRoot();
  const out = listDirs(root);
  assert.deepEqual(out.dirs.map((d) => d.name), ['a', 'b']);
  assert.equal(out.dirs.find((d) => d.name === 'b').git, true);
  assert.equal(out.parent, null);
  assert.equal(listDirs(root, path.join(root, 'b')).parent, root);
  assert.equal(isGitRepo(path.join(root, 'b')), true);
});

test('projectContext non include segreti e resta sotto il limite', () => {
  const root = tmpRoot();
  fs.writeFileSync(path.join(root, '.env'), 'NVIDIA_API_KEY=SEGRETO');
  fs.writeFileSync(path.join(root, 'secrets.json'), '{"k":"SEGRETO"}');
  fs.writeFileSync(path.join(root, 'README.md'), 'x'.repeat(50000));
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"demo"}');
  const context = projectContext(root);
  assert.ok(!context.includes('SEGRETO'));
  assert.ok(context.includes('"name":"demo"'));
  assert.ok(Buffer.byteLength(context) <= 12000);
  assert.ok(!context.includes('node_modules'));
});
