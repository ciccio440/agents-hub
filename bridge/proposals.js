// Proposte: l'agente legge il suo progetto e propone UNA idea concreta.
import crypto from 'node:crypto';
import { store } from './store.js';
import { streamChat } from './nim.js';
import { proposalLane, withRetry } from './queue.js';
import { projectContext } from './projects.js';
import { jobById } from './jobs.js';

const EFFORTS = ['piccolo', 'medio', 'grande'];
const OPEN = new Set(['pending', 'discussed']);

export function buildProposalMessages(agent, context, discardedTitles = []) {
  const avoid = discardedTitles.length ? `\n\nIdee gia' scartate, non riproporle:\n- ${discardedTitles.join('\n- ')}` : '';
  const job = jobById(agent.job);
  const system = [
    `Sei "${agent.name}", un agente del mio ufficio.`,
    job ? `Mestiere: ${job.label}. ${job.brief}` : '',
    agent.role ? `Ruolo: ${agent.role}.` : '',
    agent.tasks ? `Compiti: ${agent.tasks}.` : '',
    'Leggi il riassunto del progetto e proponi UNA sola idea concreta da aggiungere o migliorare, adatta al tuo ruolo.',
    'Rispondi SOLO con un oggetto JSON, senza altro testo:',
    '{"title": "titolo breve", "why": "perche\' serve, 1-2 frasi", "files": ["file coinvolti"], "effort": "piccolo|medio|grande", "prompt": "istruzioni complete e autosufficienti per un agente di codice che la realizzera\'"}',
    'Scrivi in italiano.',
  ].filter(Boolean).join(' ');
  return [
    { role: 'system', content: system },
    { role: 'user', content: `Riassunto del progetto:\n${context}${avoid}` },
  ];
}

/** Primo oggetto JSON nel testo -> proposta valida, oppure null. */
export function parseProposal(text) {
  const source = String(text || '');
  const start = source.indexOf('{');
  if (start === -1) return null;
  for (let end = source.lastIndexOf('}'); end > start; end = source.lastIndexOf('}', end - 1)) {
    let data;
    try {
      data = JSON.parse(source.slice(start, end + 1));
    } catch {
      continue;
    }
    const title = String(data?.title || '').trim();
    const prompt = String(data?.prompt || '').trim();
    if (!title || !prompt) return null;
    return {
      title: title.slice(0, 80),
      why: String(data.why || '').trim().slice(0, 400),
      files: (Array.isArray(data.files) ? data.files : []).map(String).slice(0, 12),
      effort: EFFORTS.includes(data.effort) ? data.effort : 'medio',
      prompt: prompt.slice(0, 4000),
    };
  }
  return null;
}

/** Cio' che l'agente deve ricordare quando parli con lui: mestiere, progetto e idea aperta. */
export function chatContext(agent, proposals) {
  const job = jobById(agent.job);
  const idea = proposals.find((p) => p.agentId === agent.id && OPEN.has(p.status));
  return [
    job ? `Mestiere: ${job.label}. ${job.brief}` : '',
    agent.project ? `Segui il progetto in ${agent.project}.` : '',
    idea
      ? `Idea che hai proposto e di cui stiamo parlando: "${idea.title}". ${idea.why} ${idea.files?.length ? `File coinvolti: ${idea.files.join(', ')}.` : ''} Lavoro: ${idea.effort}. Se ti chiedo chiarimenti, spiega proprio questa idea.`
      : '',
  ].filter(Boolean).join(' ');
}

export function hasOpenProposal(agentId) {
  return store.getProposals().some((p) => p.agentId === agentId && OPEN.has(p.status));
}

/** Chiede al modello dell'agente una proposta; null se non e' arrivato JSON valido. */
export function generateProposal(agent) {
  return proposalLane.run(async () => {
    const discarded = store.getProposals().filter((p) => p.agentId === agent.id && p.status === 'discarded').slice(0, 10).map((p) => p.title);
    const messages = buildProposalMessages(agent, projectContext(agent.project), discarded);
    let parsed = null;
    try {
      const text = await withRetry(() => streamChat({ model: agent.model || undefined, messages, timeoutMs: 180000 }), { attempts: 3 });
      parsed = parseProposal(text);
      if (!parsed) throw Object.assign(new Error('Il modello non ha restituito una proposta valida (JSON).'), { kind: 'unknown' });
    } catch (error) {
      store.addError({ at: Date.now(), agentId: agent.id, agentName: agent.name, kind: error.kind || 'unknown', message: `Proposta: ${error.message}` });
      return null;
    }
    return store.addProposal({
      id: `p_${crypto.randomBytes(4).toString('hex')}`,
      agentId: agent.id,
      project: agent.project,
      ...parsed,
      status: 'pending',
      createdAt: Date.now(),
    });
  });
}
