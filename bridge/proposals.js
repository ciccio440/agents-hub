// Proposte: l'agente legge il suo progetto e propone UNA idea concreta.
import crypto from 'node:crypto';
import { store } from './store.js';
import { streamChat } from './nim.js';
import { proposalLane, withRetry } from './queue.js';
import { projectContext } from './projects.js';

const EFFORTS = ['piccolo', 'medio', 'grande'];
const OPEN = new Set(['pending', 'discussed']);

export function buildProposalMessages(agent, context, discardedTitles = []) {
  const avoid = discardedTitles.length ? `\n\nIdee gia' scartate, non riproporle:\n- ${discardedTitles.join('\n- ')}` : '';
  if (!context) {
    // Senza progetto: un'idea libera, nata dal ruolo e dai compiti. Si discute in chat, non si realizza.
    const free = [
      `Sei "${agent.name}", un agente del mio ufficio.`,
      agent.role ? `Ruolo: ${agent.role}.` : '',
      agent.tasks ? `Compiti: ${agent.tasks}.` : '',
      "Non hai un progetto assegnato: tocca a te avere un'idea utile per me, nel tuo ruolo, da raccontarmi e discutere insieme.",
      'Rispondi SOLO con un oggetto JSON, senza altro testo:',
      '{"title": "titolo breve", "why": "l\'idea e perche\' ti sembra utile, 2-3 frasi", "effort": "piccolo|medio|grande"}',
      'Scrivi in italiano.',
    ].filter(Boolean).join(' ');
    return [
      { role: 'system', content: free },
      { role: 'user', content: `Proponi la tua idea di oggi.${avoid}` },
    ];
  }
  const system = [
    `Sei "${agent.name}", un agente del mio ufficio.`,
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
export function parseProposal(text, { free = false } = {}) {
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
    if (!title || (!prompt && !free)) return null;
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

export function hasOpenProposal(agentId) {
  return store.getProposals().some((p) => p.agentId === agentId && OPEN.has(p.status));
}

/** Chiede al modello dell'agente una proposta; null se non e' arrivato JSON valido. */
export function generateProposal(agent) {
  return proposalLane.run(async () => {
    const discarded = store.getProposals().filter((p) => p.agentId === agent.id && p.status === 'discarded').slice(0, 10).map((p) => p.title);
    const messages = buildProposalMessages(agent, agent.project ? projectContext(agent.project) : '', discarded);
    let parsed = null;
    try {
      const text = await withRetry(() => streamChat({ model: agent.model || undefined, messages, timeoutMs: 180000 }), { attempts: 3 });
      parsed = parseProposal(text, { free: !agent.project });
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
