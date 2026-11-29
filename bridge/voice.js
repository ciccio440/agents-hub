// Hook voce: solo il protocollo, nessuna implementazione STT/TTS.
// Inbound (client -> bridge): voice:start, voice:chunk, voice:end
// Outbound (bridge -> client): voice:tts (streaming audio base64 + mime)

export const VOICE_PROTOCOL = {
  inbound: ['voice:start', 'voice:chunk', 'voice:end'],
  outbound: ['voice:tts'],
};

export function handleVoiceMessage(message) {
  return {
    handled: false,
    reason: 'voice_not_implemented',
    type: message?.type || 'unknown',
  };
}
