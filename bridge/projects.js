// Progetti: cartelle del PC sotto PROJECTS_ROOT, sfogliabili dall'app e lette
// (mai scritte) dagli agenti per proporre idee.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const HIDDEN = new Set(['node_modules', 'windows', 'program files', 'program files (x86)', 'programdata', 'appdata', 'system volume information']);
const SKIP_TREE = new Set(['node_modules', '.git', 'dist', 'build', 'data', '.superpowers']);
const SECRET = /^\.env|secret|credential|\.pem$|\.key$|id_rsa/i;
const MANIFESTS = ['package.json', 'project.godot', 'pyproject.toml', 'Cargo.toml', 'go.mod'];

const fail = (status, message) => Object.assign(new Error(message), { status });
const norm = (p) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));

export function insideRoot(root, target) {
  const rel = path.relative(norm(root), norm(target));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function isGitRepo(dir) {
  return fs.existsSync(path.join(dir, '.git'));
}

export function listDirs(root, target = root) {
  const dir = path.resolve(target || root);
  if (!insideRoot(root, dir)) throw fail(403, 'Cartella fuori da PROJECTS_ROOT.');
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    throw fail(404, 'Cartella non trovata.');
  }
  const dirs = entries
    .filter((e) => e.isDirectory() && !/^[.$]/.test(e.name) && !HIDDEN.has(e.name.toLowerCase()))
    .map((e) => ({ name: e.name, path: path.join(dir, e.name), git: isGitRepo(path.join(dir, e.name)) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const atRoot = norm(dir) === norm(root);
  return { root: path.resolve(root), path: dir, parent: atRoot ? null : path.dirname(dir), dirs };
}

function tree(dir, depth, prefix = '') {
  let out = '';
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return out;
  }
  for (const e of entries.slice(0, 60)) {
    if (SKIP_TREE.has(e.name) || SECRET.test(e.name)) continue;
    out += `${prefix}${e.name}${e.isDirectory() ? '/' : ''}\n`;
    if (e.isDirectory() && depth > 1) out += tree(path.join(dir, e.name), depth - 1, `${prefix}  `);
  }
  return out;
}

function readSafe(file, limit) {
  try {
    return fs.readFileSync(file, 'utf8').slice(0, limit);
  } catch {
    return '';
  }
}

/** Riassunto testuale del progetto per il modello, mai oltre maxBytes. */
export function projectContext(dir, { maxBytes = 12000 } = {}) {
  const parts = [`Cartella: ${path.basename(dir)}`, `Struttura:\n${tree(dir, 2)}`];
  const readme = fs.readdirSync(dir).find((name) => /^readme/i.test(name));
  if (readme) parts.push(`${readme}:\n${readSafe(path.join(dir, readme), 4000)}`);
  const manifest = MANIFESTS.find((name) => fs.existsSync(path.join(dir, name)));
  if (manifest) parts.push(`${manifest}:\n${readSafe(path.join(dir, manifest), 2500)}`);
  if (isGitRepo(dir)) {
    try {
      const log = execFileSync('git', ['log', '--oneline', '-15'], { cwd: dir, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
      parts.push(`Ultimi commit:\n${log}`);
    } catch {}
  }
  const text = parts.join('\n\n');
  const buf = Buffer.from(text, 'utf8');
  return buf.length <= maxBytes ? text : buf.subarray(0, maxBytes).toString('utf8').replace(/�+$/, '');
}
