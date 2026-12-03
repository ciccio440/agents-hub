import { config } from './config.js';

/**
 * Classificazione dei modelli NVIDIA.
 *
 * L'endpoint GET /v1/models elenca TUTTO cio' che l'account puo' invocare,
 * ma l'elenco include anche modelli che non reggono una chat:
 *   - embedding (embed-*, nv-embedqa-*, arctic-embed-l, gliner2-pii)
 *   - guard di sicurezza (nemoguard-*, nemotron-safety-guard-*)
 *   - encoder vision-only (nvclip, cosmos-reason2-8b)
 *   - detector (ai-synthetic-video-detector)
 * Alcuni di questi rispondono 404 "Function not found for account" seppure
 * compaiano nell'elenco: sono abilitati a livello di piattaforma, non per
 * questa chiave.
 *
 * Per non consegnare all'utente una lista piena di scarti, ogni modello
 * viene classificato per **capacita' reale**, dedotte dal nome del vendor:
 * i modelli chat sono quelli con prefisso noto.
 */

/**
 * Modelli che reggono davvero una chat su questo endpoint.
 *
 * L'elenco di /v1/models e' pieno di modelli che non sono utilizzabili per
 * conversare: embedding, guard di sicurezza, encoder vision-only, detector.
 * E include anche modelli chat "normali" che pero' per questo account
 * rispondono 404 "Function not found for account" oppure vanno in timeout
 * (il backend esiste ma non e' attivo per la nostra chiave).
 *
 * Elenco verificato sperimentalmente con un probe reale su /v1/chat/completions
 * (streaming + content + tempi), poi confermato nel flusso completo del bridge.
 *
 * 'flaky' = funziona solo a intermittenza: il backend ruota e a volte il
 * modello non e' allocato per l'account. Resta selezionabile, ma e' bene
 * saperlo.
 */
const VERIFIED_CHAT = new Set([
  'nvidia/nemotron-3.5-bolt-e4b',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
  'nvidia/nemotron-3.5-lightning-30b-a3b',
  'nvidia/nemotron-3.5-super-vl-120b-a12b',
  'nvidia/nemotron-3-ultra-550b-a55b',
  'nvidia/riva-translate-4b-instruct-v2',
  'poolside/laguna-xs-2.1',
  'stepfun-ai/step-5-preview',
  'minimaxai/minimax-m3.1-flash',
  'moonshotai/kimi-k3.1-pro',
]);

/** Modelli che rispondono solo a intermittenza (rotazione dei backend). */
const FLAKY_CHAT = new Set([
  'mistralai/mistral-large-4-1t-a52b',
]);

/**
 * Modelli affidabili ma lenti: rispondono, ma servono decine di secondi
 * (o piu', in coda). Non e' un difetto: e' solo da sapere prima di
 * aspettare una risposta.
 */
const SLOW_CHAT = new Set([
  'moonshotai/kimi-k3.1-pro',
  'stepfun-ai/step-5-preview',
  'minimaxai/minimax-m3.1-flash',
  'nvidia/riva-translate-4b-instruct-v2',
]);

/** Modelli che per questo account restano inutilizzabili (404 o timeout). */
const UNUSABLE_CHAT = new Set([
  'z-ai/glm-5.3-flash',
  'google/gemma-3-12b-it',
  'google/gemma-3-4b-it',
  'bigcode/starcoder2-15b',
]);

/**
 * Pattern dei modelli chat noti. Servono per includere i modelli che NVIDIA
 * aggiunge in futuro e che non sono ancora nella lista verificata, pur
 * escludendo embedding/guard/encoder. Un modello che combacia entra nella
 * lista "candidato" e viene marcato come non verificato.
 */
const CHAT_CANDIDATE = /^(nvidia\/(nemotron-3|nemotron-3\.5-)|poolside\/|mistralai\/mistral-|stepfun-ai\/|minimaxai\/|moonshotai\/kimi|z-ai\/|google\/gemma|bigcode\/starcoder|qwen)/;

// Modelli con API dedicata (endpoint diverso da /v1/chat/completions).
const NON_CHAT = [
  /embed/i,
  /nvclip/i,
  /gliner/i,
  /nemoguard/i,
  /safety-guard/i,
  /content-safety/i,
  /ising/i,
  /video-detector/i,
  /cosmos-reason/i,
  /nemoretriever/i,
];

const VENDOR_LABEL = {
  nvidia: 'NVIDIA',
  mistralai: 'Mistral',
  'poolside': 'Poolside',
  'stepfun-ai': 'StepFun',
  minimaxai: 'MiniMax',
  moonshotai: 'Moonshot',
  'z-ai': 'Z.AI',
  google: 'Google',
  bigcode: 'BigCode',
};

const KIND_LABEL = {
  general: 'generale',
  reasoning: 'reasoning',
  fast: 'veloce',
  code: 'codice',
  translate: 'traduzione',
  vision: 'vision',
  omni: 'omni',
};

function vendorOf(id) {
  return String(id).split('/')[0] || '';
}

function kindOf(id) {
  const name = String(id).toLowerCase();
  if (/ultra|super-vl|omni/.test(name)) return 'vision';
  if (/reasoning|step-5/.test(name)) return 'reasoning';
  if (/bolt|lightning|flash|m3\.1|laguna/.test(name)) return 'fast';
  if (/translate/.test(name)) return 'translate';
  if (/starcoder/.test(name)) return 'code';
  return 'general';
}

/**
 * Un modello entra nella lista solo se:
 *  - e' gia' stato verificato con un probe reale, oppure
 *  - e' un candidato chat conosciuto ma non ancora verificato (marchiato).
 * I modelli esclusi (embedding, guard, 404, timeout) restano fuori.
 */
function isChatCapable(id) {
  const name = String(id);
  if (NON_CHAT.some((pattern) => pattern.test(name))) return false;
  if (UNUSABLE_CHAT.has(name)) return false;
  if (VERIFIED_CHAT.has(name) || FLAKY_CHAT.has(name)) return true;
  return CHAT_CANDIDATE.test(name);
}

function shortName(id) {
  return String(id).split('/').pop() || String(id);
}

function labelFor(id) {
  const vendor = VENDOR_LABEL[vendorOf(id)] || vendorOf(id) || 'NVIDIA';
  const kind = KIND_LABEL[kindOf(id)] || 'generale';
  return `${vendor} ${shortName(id)} (${kind})`;
}

let cache = { at: 0, models: [] };
const TTL_MS = 5 * 60 * 1000;

function normalize(entry) {
  const id = entry?.id;
  if (!id) return null;
  const kind = kindOf(id);
  const verified = VERIFIED_CHAT.has(id);
  const flaky = FLAKY_CHAT.has(id);
  const slow = SLOW_CHAT.has(id);
  return {
    id,
    label: labelFor(id),
    vendor: vendorOf(id),
    kind,
    short: shortName(id),
    // 'verified' = testato e funziona. 'flaky' = testato, funziona a
    // intermittenza. 'candidate' = non ancora testato.
    status: verified ? 'verified' : flaky ? 'flaky' : 'candidate',
    verified,
    flaky,
    slow,
    contextWindow: Number(entry.context_window) || null,
    supportsThinking: Boolean(entry.supports_thinking),
    supportsTools: Boolean(entry.supports_tools),
    supportsStructuredOutput: Boolean(entry.supports_structured_output),
    modelType: entry.model_type || null,
  };
}

/**
 * Interroga l'endpoint /v1/models di NVIDIA e restituisce i modelli
 * utilizzabili per chat. Il default del bridge e' sempre incluso, anche se
 * l'API non lo elencasse.
 */
export async function fetchChatModels({ force = false } = {}) {
  if (!force && cache.models.length && Date.now() - cache.at < TTL_MS) {
    return cache.models;
  }

  if (!config.nim.apiKey) {
    cache = { at: Date.now(), models: [] };
    return [];
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  let list = [];
  try {
    const response = await fetch(`${config.nim.baseUrl}/models`, {
      headers: {
        authorization: `Bearer ${config.nim.apiKey}`,
        accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (response.ok) {
      const payload = await response.json();
      const data = Array.isArray(payload?.data) ? payload.data : [];
      list = data.map(normalize).filter(Boolean);
    }
  } catch {
    list = [];
  } finally {
    clearTimeout(timer);
  }

  const chatModels = list.filter((model) => isChatCapable(model.id));

  // Il modello di default viene incluso solo se e' utilizzabile: se e' in
  // UNUSABLE_CHAT (404 o timeout per questo account) non ha senso
  // proporlo, lascia l'utente con una scelta che non funziona.
  const fallback = normalize({ id: config.nim.defaultModel });
  if (fallback && !UNUSABLE_CHAT.has(fallback.id) && !chatModels.some((model) => model.id === fallback.id)) {
    chatModels.unshift(fallback);
  }

  // Ordine: prima i verificati (dal piu' veloce), poi gli instabili, poi
  // i candidati non verificati.
  const speed = { fast: 0, general: 1, reasoning: 2, code: 3, translate: 4, vision: 5, omni: 5 };
  const trust = { verified: 0, flaky: 1, candidate: 2 };
  chatModels.sort(
    (a, b) =>
      (trust[a.status] ?? 9) - (trust[b.status] ?? 9) ||
      (speed[a.kind] ?? 9) - (speed[b.kind] ?? 9) ||
      a.id.localeCompare(b.id),
  );

  cache = { at: Date.now(), models: chatModels };
  return chatModels;
}

/** Elenco gia' filtrato, senza rete (usato per il fallback offline). */
export function cachedModels() {
  return cache.models;
}
