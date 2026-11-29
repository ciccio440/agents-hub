import { currentAgent } from './chat.js';

// Hook voce: il protocollo esiste (voice:start / voice:chunk / voice:end -> voice:tts),
// ma registrazione mic (STT) e riproduzione TTS non sono implementati.
export function initVoice({ send }) {
  document.getElementById('btn-voice').addEventListener('click', () => {
    const agent = currentAgent();
    send({ type: 'voice:start', agentId: agent?.id || null });
    document.getElementById('voice-note').textContent = '[STUB] MIC -> BRIDGE (STT) NON IMPLEMENTATO';
  });
}
