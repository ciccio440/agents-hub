// Coda seriale: una sola richiesta ai modelli alla volta (limiti endpoint gratuito).
export class SerialQueue {
  constructor() {
    this.tail = Promise.resolve();
    this.pending = 0;
  }

  run(task) {
    this.pending += 1;
    const result = this.tail.then(task, task);
    this.tail = result.then(() => undefined, () => undefined);
    return result.finally(() => {
      this.pending -= 1;
    });
  }

  get size() {
    return this.pending;
  }
}

export const queue = new SerialQueue();

/**
 * Retry solo per errori recuperabili: 429, timeout e rotazione dei backend
 * NVIDIA (404 "Function not found for account"). Massimo 3 tentativi totali.
 *
 * 401/403 non si ritentano: la chiave e' sbagliata, riprovare non serve.
 */
export function isRetryable(error) {
  return (
    error?.kind === 'rate_limit' ||
    error?.kind === 'timeout' ||
    // Rotazione backend: errore transitorio, non della richiesta.
    (error?.kind === 'network' && /ruotando/i.test(String(error?.message || '')))
  );
}

export async function withRetry(task, { attempts = 3, baseDelayMs = 1000, onRetry } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await task(attempt);
    } catch (error) {
      lastError = error;
      if (!isRetryable(error) || attempt === attempts) throw error;
      const delay = baseDelayMs * 2 ** (attempt - 1) + Math.floor(Math.random() * 250);
      onRetry?.({ attempt, attempts, delay, error });
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}
