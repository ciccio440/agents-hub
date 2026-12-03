// Chat veloce: nessun agente, nessun salvataggio. Lo storico vive nel client
// e torna intero a ogni turno; qui si pulisce e si limita.
import { normalizeHistory } from './realtime.js';

export function quickMessages(messages) {
  const clean = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant'))
    .slice(-20)
    .map((m) => ({ role: m.role, content: String(m.content || '').slice(0, 4000) }));
  return [{ role: 'system', content: 'Rispondi in italiano, in modo breve e concreto.' }, ...normalizeHistory(clean)];
}
