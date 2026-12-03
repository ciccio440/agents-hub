import { config } from './config.js';

export const ERROR_KINDS = {
  RATE_LIMIT: 'rate_limit',
  TIMEOUT: 'timeout',
  AUTH: 'auth',
  NETWORK: 'network',
  CLAUDE: 'claude',
  DISCONNECTED: 'disconnected',
  UNKNOWN: 'unknown',
};

export const ERROR_MESSAGES = {
  rate_limit: 'Troppe richieste al modello (429). Riprova tra poco.',
  timeout: 'Il modello ha superato il tempo limite. Riprova.',
  auth: 'Chiave API non valida o permessi negati (401/403). Controlla NVIDIA_API_KEY.',
  network: 'Rete assente: il bridge non riesce a contattare il modello.',
  claude: 'Claude Code headless ha restituito un errore.',
  disconnected: 'Bridge disconnesso.',
  unknown: 'Errore sconosciuto.',
};

export class BridgeError extends Error {
  constructor(kind, message, { status = 0, retryable = false } = {}) {
    super(message || ERROR_MESSAGES[kind] || ERROR_MESSAGES.unknown);
    this.name = 'BridgeError';
    this.kind = kind;
    this.status = status;
    this.retryable = retryable;
  }
}

/**
 * NVIDIA ruota i backend che servono ogni modello. Durante la rotazione
 * l'endpoint risponde 404 "Function not found for account" anche se il
 * modello e' perfettamente valido: basta attendere qualche secondo e
 * riprovare. Lo stesso modello risponde 200 al tentativo successivo.
 *
 * Non e' un errore della richiesta, quindi vale la pena ritentarlo.
 */
function isBackendRotation(status, detail) {
  if (status !== 404) return false;
  return /not found for account|function.*not found/i.test(String(detail || ''));
}

function statusToError(status, detail) {
  if (status === 429) return new BridgeError(ERROR_KINDS.RATE_LIMIT, ERROR_MESSAGES.rate_limit, { status, retryable: true });
  if (status === 401 || status === 403) return new BridgeError(ERROR_KINDS.AUTH, ERROR_MESSAGES.auth, { status });
  if (status === 408 || status === 504) return new BridgeError(ERROR_KINDS.TIMEOUT, ERROR_MESSAGES.timeout, { status, retryable: true });
  if (status >= 500) return new BridgeError(ERROR_KINDS.NETWORK, `Errore del provider (${status}).`, { status, retryable: true });
  if (isBackendRotation(status, detail)) {
    return new BridgeError(ERROR_KINDS.NETWORK, 'Il backend del modello sta ruotando: riprova.', {
      status,
      retryable: true,
    });
  }
  return new BridgeError(ERROR_KINDS.UNKNOWN, `Errore del provider (${status}).`, { status });
}

/**
 * Modelli che rifiutano il campo reasoning_effort (400 extra_forbidden).
 * La lista e' volutamente corta: copre i guard, che non accettano parametri
 * extra. Tutti i modelli chat "normali" lo accettano.
 */
const NO_REASONING_EFFORT = [
  /nemoguard/i,
  /safety-guard/i,
  /content-safety/i,
  /riva-translate/i,
];

function supportsReasoningEffort(model) {
  return !NO_REASONING_EFFORT.some((pattern) => pattern.test(String(model)));
}

/**
 * Chat in streaming verso l'endpoint OpenAI-compatibile di NVIDIA NIM.
 * onDelta riceve i frammenti di testo; risolve con il testo completo.
 */
export async function streamChat({ model, messages, onDelta, timeoutMs = config.nim.timeoutMs }) {
  if (!config.nim.apiKey) {
    throw new BridgeError(ERROR_KINDS.AUTH, 'NVIDIA_API_KEY mancante in .env sul bridge.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response;
  try {
    const body = {
      model: model || config.nim.defaultModel,
      messages,
      stream: true,
      max_tokens: 1024,
    };
    // reasoning_effort non e' accettato da tutti i modelli (alcuni rispondono
    // 400 "extra_forbidden"): lo mando solo a chi lo supporta.
    if (supportsReasoningEffort(model || config.nim.defaultModel)) {
      body.reasoning_effort = config.nim.reasoningEffort;
    }
    response = await fetch(`${config.nim.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.nim.apiKey}`,
        accept: 'text/event-stream',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new BridgeError(ERROR_KINDS.TIMEOUT, ERROR_MESSAGES.timeout, { retryable: true });
    }
    throw new BridgeError(ERROR_KINDS.NETWORK, `${ERROR_MESSAGES.network} (${error?.message || error})`);
  }

  if (!response.ok) {
    let detail = '';
    try {
      detail = (await response.text()).slice(0, 300);
    } catch {
      detail = '';
    }
    const error = statusToError(response.status, detail);
    error.detail = detail;
    throw error;
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';
  // Alcuni modelli (Nemotron, Laguna) emettono il testo SOLO in
  // reasoning_content e lasciano delta.content vuoto: senza questo fallback
  // la chat resterebbe muta. Se arrive content vero, lo preferiamo.
  let reasoningOnly = '';

  try {
    for await (const chunk of response.body) {
      buffer += decoder.decode(chunk, { stream: true });
      let index;
      while ((index = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payload);
          const delta = parsed?.choices?.[0]?.delta;
          const content = delta?.content;
          const reasoning = delta?.reasoning_content;
          if (content) {
            full += content;
            onDelta?.(content);
          } else if (reasoning) {
            reasoningOnly += reasoning;
          }
        } catch {
          // Frammento non JSON: ignorato (keep-alive o rumore del provider).
        }
      }
    }
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new BridgeError(ERROR_KINDS.TIMEOUT, ERROR_MESSAGES.timeout, { retryable: true });
    }
    throw new BridgeError(ERROR_KINDS.NETWORK, `${ERROR_MESSAGES.network} (${error?.message || error})`);
  } finally {
    clearTimeout(timer);
  }

  // Nessun content ma solo reasoning: il modello ha esaurito il budget sui
  // token di ragionamento. Restituiamo il ragionamento, cosi' l'utente vede
  // qualcosa invece di una chat vuota.
  if (!full && reasoningOnly) {
    full = reasoningOnly;
    onDelta?.(reasoningOnly);
  }

  return full;
}
