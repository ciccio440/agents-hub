// Realizzazione delle proposte: Claude Code se i limiti lo permettono,
// altrimenti GLM via OpenCode, sempre lanciati da Paseo in un worktree git.
import { store } from './store.js';
import { config } from './config.js';
import { runLane } from './queue.js';
import { isGitRepo } from './projects.js';
import { notifyRunDone } from './notify.js';
import { paseo, spawnCli, collect } from './paseo.js';
import { broadcastProposals } from './scheduler.js';

const OPEN = new Set(['pending', 'discussed']);
const GLM = 'opencode/nvidia/z-ai/glm-5.3-flash';
const POLL_MS = 15000;
const MAX_RUN_MS = 3 * 3600 * 1000;

export function parseRateLimits(streamJson) {
  for (const line of String(streamJson).split('\n')) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    const windows = event?.type === 'rate_limit_event' && event.rate_limit_info?.unifiedWindows;
    if (windows) return { fiveHour: Number(windows.five_hour?.utilization ?? 1), sevenDay: Number(windows.seven_day?.utilization ?? 1) };
  }
  return null;
}

export function chooseExecutor(limits, claudeEnabled) {
  return claudeEnabled && limits && limits.sevenDay <= 0.7 && limits.fiveHour <= 0.8 ? 'claude' : 'glm';
}

export function branchFor(proposal) {
  const slug = proposal.title.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
  return `hub/${slug || 'idea'}-${proposal.id.slice(-4)}`;
}

export function parseRunOutput(stdout) {
  const start = String(stdout).indexOf('{');
  if (start === -1) return null;
  try {
    return JSON.parse(stdout.slice(start, stdout.lastIndexOf('}') + 1));
  } catch {
    return null;
  }
}

const isAction = (line) => /^\[[A-Z][\w ]*\]/.test(line);

/** Ultimo blocco di testo scritto dall'agente (non le righe [Azione]). */
export function lastText(log) {
  const lines = String(log).replace(/\r/g, '').split('\n');
  let end = lines.length - 1;
  while (end >= 0 && (isAction(lines[end]) || !lines[end].trim())) end -= 1;
  let start = end;
  while (start > 0 && !isAction(lines[start - 1])) start -= 1;
  return end < 0 ? '' : lines.slice(start, end + 1).join('\n').trim();
}

export function executorPrompt(proposal, branch) {
  return [
    `Lavori in un worktree git sul branch ${branch}. Compito: ${proposal.title}.`,
    '',
    proposal.prompt,
    '',
    'Alla fine: esegui i test del progetto se esistono, fai commit di tutte le modifiche su questo branch con un messaggio chiaro, poi scrivi un breve riassunto in italiano di cosa hai fatto e di cosa resta da controllare.',
  ].join('\n');
}

export async function readClaudeLimits() {
  const child = spawnCli(config.claude.bin, ['-p', 'ok', '--model', 'haiku', '--output-format', 'stream-json', '--verbose']);
  const { stdout } = await collect(child, { timeoutMs: 60000 });
  return parseRateLimits(stdout);
}

function update(id, patch) {
  const proposal = store.getProposal(id);
  const next = store.updateProposal(id, { ...patch, run: { ...(proposal?.run || {}), ...(patch.run || {}) } });
  broadcastProposals();
  return next;
}

function finish(id, status, run) {
  const proposal = update(id, { status, run: { ...run, endedAt: Date.now() } });
  const agent = proposal && store.getAgent(proposal.agentId);
  if (agent) notifyRunDone(proposal, agent);
}

async function watch(id) {
  const started = Date.now();
  for (;;) {
    const proposal = store.getProposal(id);
    if (!proposal || proposal.status !== 'running') return;
    const { code, stdout, stderr } = await paseo(['inspect', proposal.run.paseoId, '--json'], { timeoutMs: 30000 });
    const status = code === 0 ? parseRunOutput(stdout)?.Status : null;
    if (code !== 0) return finish(id, 'failed', { note: `Paseo non risponde (${(stderr || '').trim().slice(0, 120) || `exit ${code}`})` });
    if (status && status !== 'running') {
      const logs = await paseo(['logs', proposal.run.paseoId, '--tail', '60'], { timeoutMs: 30000 });
      const summary = lastText(logs.stdout).slice(0, 1500);
      return status === 'idle'
        ? finish(id, 'done', { summary })
        : finish(id, 'failed', { summary, note: `stato Paseo: ${status}` });
    }
    if (Date.now() - started > MAX_RUN_MS) return finish(id, 'failed', { note: 'oltre 3 ore senza finire: controlla in Paseo' });
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

/** "Realizza": restituisce subito; il lavoro gira in runLane (max 3). */
export function runProposal(id) {
  const proposal = store.getProposal(id);
  if (!proposal || !OPEN.has(proposal.status)) return 'not-open';
  if (!isGitRepo(proposal.project)) return 'not-git';
  const agent = store.getAgent(proposal.agentId);
  const branch = branchFor(proposal);
  update(id, { status: 'running', run: { branch, startedAt: Date.now(), note: 'in coda' } });
  runLane.run(async () => {
    const limits = config.claude.enabled ? await readClaudeLimits() : null;
    const executor = chooseExecutor(limits, config.claude.enabled);
    const args = ['run', '--no-wait', '--json', '--provider', executor === 'claude' ? 'claude' : GLM, '--cwd', proposal.project,
      '--new-workspace', 'worktree', '--new-branch', branch, '--title', `${agent?.name || 'Agente'}: ${proposal.title}`, executorPrompt(proposal, branch)];
    const { code, stdout, stderr } = await paseo(args, { timeoutMs: 120000 });
    const paseoId = parseRunOutput(stdout)?.agentId;
    if (code !== 0 || !paseoId) return finish(id, 'failed', { executor, note: `Paseo non ha avviato il lavoro (${(stderr || stdout).trim().slice(0, 160)})` });
    update(id, { run: { executor, paseoId, limits, note: '' } });
    await watch(id);
  }).catch((error) => finish(id, 'failed', { note: error.message }));
  return 'started';
}

export function discussProposal(id) {
  const proposal = store.getProposal(id);
  if (!proposal || !OPEN.has(proposal.status)) return null;
  const files = proposal.files.length ? `\nFile: ${proposal.files.join(', ')}` : '';
  store.addMessage(proposal.agentId, 'assistant', `Idea: ${proposal.title}\n${proposal.why}${files}\nLavoro: ${proposal.effort}\n\nParliamone: cosa ne pensi?`);
  return update(id, { status: 'discussed' });
}

export function discardProposal(id) {
  const proposal = store.getProposal(id);
  if (!proposal || !OPEN.has(proposal.status)) return null;
  return update(id, { status: 'discarded' });
}

/** Avvio del bridge: riprende i lavori in corso, chiude quelli mai partiti. */
export function resumeRuns() {
  for (const proposal of store.getProposals()) {
    if (proposal.status !== 'running') continue;
    if (proposal.run?.paseoId) runLane.run(() => watch(proposal.id)).catch(() => {});
    else finish(proposal.id, 'failed', { note: 'interrotto dal riavvio del bridge' });
  }
}
