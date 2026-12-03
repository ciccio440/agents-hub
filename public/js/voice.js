import { api } from './api.js';
import { showBanner } from './errors.js';

// Dettatura: il microfono (getUserMedia) passa da un contesto Web Audio che fornisce
// sia il livello per le colonne sia i campioni da trascrivere. Mentre parli, ogni
// ~2 s l'audio finora va al bridge (/api/stt, Whisper NVIDIA) e il testo compare
// sopra le colonne; al secondo tocco la trascrizione finale va nel campo della chat,
// senza partire da sola. Niente Web Speech API: nelle PWA installate su iPhone non va.
// Il misuratore e' una matrice di punti: colonne verticali dal centro, aggiornate a
// scatti (TICK) e quantizzate a punti interi, niente animazione fluida.

const COLS = 25; // dispari: c'e' una colonna centrale
const ROWS = 11; // dispari: le colonne crescono su e giu' dalla riga centrale
const HALF = (ROWS - 1) / 2;
const PITCH = 10;
const TICK = 90;
const RATE = 16_000; // quello che si aspetta il bridge
const MAX_MS = 30_000; // oltre, si ferma e trascrive da solo
const LIVE_EVERY_MS = 2000; // trascrizione parziale mentre parli
const WATCHDOG_MS = 1200; // nessun campione entro questo tempo: il contesto audio e' bloccato
const SVG = 'http://www.w3.org/2000/svg';
const AudioContextClass = window.AudioContext || window.webkitAudioContext;

let session = null; // registrazione in corso
let transcribing = null; // { cancelled } durante la trascrizione finale
let dots = [];

function buildMeter(container) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${COLS * PITCH} ${ROWS * PITCH}`);
  svg.setAttribute('aria-hidden', 'true');
  dots = [];
  for (let x = 0; x < COLS; x += 1) {
    const column = [];
    for (let y = 0; y < ROWS; y += 1) {
      const circle = document.createElementNS(SVG, 'circle');
      circle.setAttribute('cx', (x + 0.5) * PITCH);
      circle.setAttribute('cy', (y + 0.5) * PITCH);
      circle.setAttribute('r', PITCH * 0.36);
      svg.appendChild(circle);
      column.push(circle);
    }
    dots.push(column);
  }
  container.replaceChildren(svg);
}

/** Altezza (0..HALF punti) di ogni colonna: piena al centro, sempre piu' calma ai lati. */
export function columnHeights(level, jitter = () => 1) {
  const center = (COLS - 1) / 2;
  return Array.from({ length: COLS }, (_, x) => {
    const distance = Math.abs(x - center) / center; // 0 al centro, 1 ai bordi
    const weight = 0.18 + 0.82 * Math.exp(-(distance * distance) / 0.15); // i lati si muovono poco, mai zero
    return Math.min(HALF, Math.round(level * weight * jitter(distance) * HALF));
  });
}

function paint(heights) {
  const center = (COLS - 1) / 2;
  heights.forEach((height, x) => {
    dots[x].forEach((circle, y) => {
      const lit = Math.abs(y - HALF) <= height;
      let cls = 'dot-off';
      if (lit && height > 0) cls = x === center ? 'dot-red' : '';
      else if (y === HALF) cls = 'dot-dim'; // linea di riposo
      circle.setAttribute('class', cls);
    });
  });
}

/** Testo sopra le colonne: solo la coda, cosi' l'ultima parola detta e' sempre visibile. */
function showText(text) {
  const clean = String(text || '').trim();
  const tail = clean.length > 90 ? `…${clean.slice(-90).replace(/^\S*\s/, '')}` : clean;
  document.getElementById('voice-text').textContent = tail;
}

/** Stato visivo: idle (pannello chiuso), listening (misuratore), transcribing (attesa testo). */
function setMode(mode) {
  const button = document.getElementById('btn-voice');
  button.setAttribute('aria-pressed', String(mode === 'listening'));
  button.setAttribute('aria-label', mode === 'listening' ? 'Ferma e trascrivi' : 'Detta il messaggio');
  button.disabled = mode === 'transcribing';
  document.getElementById('voice-panel').hidden = mode === 'idle';
  document.getElementById('voice-caption').textContent =
    mode === 'transcribing' ? 'Trascrivo…' : 'Tocca il microfono quando hai finito';
  if (mode === 'idle') showText('');
  if (mode !== 'listening') paint(columnHeights(0));
}

/** Diagnostica per il log del bridge: su iPhone e' l'unico modo di sapere cosa non va. */
function describe(current) {
  const track = current.stream?.getAudioTracks()[0];
  const ios = navigator.userAgent.match(/OS (\d+[_\d]*)/)?.[1]?.replace(/_/g, '.') || '?';
  return [
    `audio ${current.audio?.state || 'assente'} ${current.audio?.sampleRate || 0} Hz`,
    `blocchi ${current.blocks}`,
    `picco ${current.peak.toFixed(3)}`,
    `rms max ${current.ceiling.toFixed(4)}`,
    `colonna max ${current.tallest}`,
    `riduci movimento ${matchMedia('(prefers-reduced-motion: reduce)').matches ? 'si' : 'no'}`,
    `traccia ${track ? `${track.readyState}${track.muted ? ' muta' : ''}` : 'assente'}`,
    `iOS ${ios}`,
    `app installata ${navigator.standalone ? 'si' : 'no'}`,
  ].join(', ');
}

function report(text) {
  api.voiceLog(text).catch(() => {});
}

/** Float32 al rate del dispositivo (44.1/48 kHz su iPhone) -> Int16 a 16 kHz, media a blocchi. */
export function toPcm16(chunks, sourceRate) {
  const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const input = new Float32Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    input.set(chunk, offset);
    offset += chunk.length;
  }
  const ratio = sourceRate / RATE;
  const output = new Int16Array(Math.floor(length / ratio));
  for (let i = 0; i < output.length; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.max(start + 1, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j += 1) sum += input[j];
    const sample = Math.max(-1, Math.min(1, sum / (end - start)));
    output[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return output;
}

function tick() {
  const current = session;
  if (!current) return;
  if (current.stream && Date.now() - current.startedAt > MAX_MS) {
    finishVoice();
    return;
  }
  if (current.blocks > 20 && current.peak === 0 && !current.silenceReported) {
    // Campioni che arrivano ma tutti a zero (~2 s): il sistema passa un microfono muto.
    current.silenceReported = true;
    report(`Microfono muto: ${describe(current)}`);
    showBanner('Il microfono arriva muto. Dettagli nel log errori.', { kind: 'voice', notice: true });
  }
  // Livello relativo alla voce piu' forte degli ultimi secondi: il microfono grezzo
  // dell'iPhone e' molto piu' basso di quello di un PC, una scala fissa resta piatta.
  current.ceiling = Math.max(current.rms, current.ceiling * 0.985, 0.008);
  const raw = Math.min(1, Math.max(0, (current.rms - 0.0015) / current.ceiling) ** 0.7);
  // Sale subito, scende piano: le colonne non sfarfallano tra una sillaba e l'altra.
  current.level = raw > current.level ? raw : current.level * 0.75 + raw * 0.25;
  // Anche con "Riduci movimento": e' un indicatore di livello, non una decorazione.
  const heights = columnHeights(current.level, (distance) => 1 - distance * 0.5 * Math.random());
  current.tallest = Math.max(current.tallest, heights[(COLS - 1) / 2]);
  paint(heights);
  if (!current.live && current.blocks && Date.now() - current.lastLive > LIVE_EVERY_MS) liveTranscript(current);
}

/** Trascrizione parziale: una richiesta alla volta, il risultato vale solo se la sessione e' ancora questa. */
async function liveTranscript(current) {
  const pcm = toPcm16(current.chunks, current.audio.sampleRate);
  if (pcm.length < RATE / 2) return;
  current.live = true;
  try {
    const { text } = await api.stt(pcm.buffer);
    if (session === current && text) showText(text);
  } catch {
    // La trascrizione finale riprova e, se serve, mostra l'errore.
  } finally {
    current.live = false;
    current.lastLive = Date.now();
  }
}

function release(current) {
  clearInterval(current.timer);
  clearTimeout(current.watchdog);
  if (current.processor) current.processor.onaudioprocess = null;
  current.stream?.getTracks().forEach((track) => track.stop()); // spegne l'indicatore del microfono
  current.audio?.close().catch(() => {});
}

/** Annulla tutto senza trascrivere (chat chiusa, cambio agente, invio, app in background). */
export function stopVoice() {
  if (transcribing) transcribing.cancelled = true;
  transcribing = null;
  const current = session;
  session = null;
  if (current) release(current);
  setMode('idle');
}

/** Secondo tocco: chiude il microfono e manda tutto l'audio al bridge. */
async function finishVoice() {
  const current = session;
  if (!current) return;
  session = null;
  release(current);
  const pcm = current.audio ? toPcm16(current.chunks, current.audio.sampleRate) : new Int16Array(0);
  if (pcm.length < RATE / 4) {
    setMode('idle');
    if (current.stream && Date.now() - current.startedAt > 1000) {
      // Hai parlato per piu' di un secondo ma non e' arrivato audio: va detto, non ignorato.
      report(`Nessun audio registrato: ${describe(current)}`);
      showBanner('Il microfono non ha registrato audio. Dettagli nel log errori.', { kind: 'voice' });
    }
    return;
  }
  if (current.tallest === 0) report(`Colonne ferme con audio presente: ${describe(current)}`);
  const job = { cancelled: false };
  transcribing = job;
  setMode('transcribing');
  try {
    const { text } = await api.stt(pcm.buffer);
    if (job.cancelled) return;
    const input = document.getElementById('chat-input');
    if (text) {
      input.value = [input.value.trim(), text].filter(Boolean).join(' ');
      input.scrollLeft = input.scrollWidth; // si vede l'ultima parola
    } else {
      if (current.peak < 0.01) report(`Audio muto: ${describe(current)}`);
      showBanner('Non ho sentito parole: riprova più vicino al telefono.', { kind: 'voice', notice: true });
    }
  } catch (error) {
    if (!job.cancelled) showBanner(error.message, { kind: error.kind || 'voice' });
  } finally {
    if (!job.cancelled) {
      transcribing = null;
      setMode('idle');
    }
  }
}

/** Collega microfono -> ScriptProcessor (campioni + livello) -> uscita muta, su un contesto audio. */
function wire(current, audio) {
  current.audio = audio;
  const source = audio.createMediaStreamSource(current.stream);
  // ScriptProcessor: deprecato ma ovunque disponibile, e non richiede un file worklet.
  // Su iOS gira solo se collegato all'uscita: passa da un guadagno 0, niente eco.
  const processor = audio.createScriptProcessor(4096, 1, 1);
  const mute = audio.createGain();
  mute.gain.value = 0;
  processor.onaudioprocess = (event) => {
    const samples = new Float32Array(event.inputBuffer.getChannelData(0));
    let sum = 0;
    let peak = 0;
    for (const value of samples) {
      sum += value * value;
      if (Math.abs(value) > peak) peak = Math.abs(value);
    }
    current.rms = Math.sqrt(sum / samples.length);
    current.peak = Math.max(current.peak, peak);
    current.blocks += 1;
    current.chunks.push(samples);
  };
  source.connect(processor);
  processor.connect(mute);
  mute.connect(audio.destination);
  current.processor = processor;
  // iOS sospende o "interrompe" il contesto quando cambia la sessione audio: lo si riprende.
  audio.onstatechange = () => {
    if (session === current && current.audio === audio && audio.state !== 'running' && audio.state !== 'closed') {
      audio.resume().catch(() => {});
    }
  };
  audio.resume().catch(() => {});
}

/** Nessun campione: si rifa' il contesto una volta (ora il microfono e' attivo), poi ci si arrende. */
function watchdog(current, retried) {
  if (session !== current || current.blocks > 0) return;
  if (!retried) {
    report(`Contesto audio fermo, lo ricreo: ${describe(current)}`);
    current.processor.onaudioprocess = null;
    current.audio.close().catch(() => {});
    wire(current, new AudioContextClass());
    current.watchdog = setTimeout(() => watchdog(current, true), WATCHDOG_MS);
    return;
  }
  report(`Il microfono non produce campioni: ${describe(current)}`);
  stopVoice();
  showBanner('Il microfono non registra. Dettagli nel log errori.', { kind: 'voice' });
}

function startVoice() {
  if (!navigator.mediaDevices?.getUserMedia || !AudioContextClass) {
    showBanner('Il microfono richiede HTTPS: apri l’app dall’indirizzo Tailscale.', { kind: 'voice', notice: true });
    return;
  }
  // iOS: il contesto audio va creato dentro il tocco, poi si collega quando arriva il microfono.
  const audio = new AudioContextClass();
  audio.resume().catch(() => {});
  const current = {
    audio: null,
    chunks: [],
    blocks: 0,
    rms: 0,
    peak: 0,
    level: 0,
    live: false,
    lastLive: Date.now(),
    startedAt: Date.now(),
    ceiling: 0,
    tallest: 0, // colonna centrale piu' alta vista: 0 a fine sessione = misuratore fermo
    processor: null,
    stream: null,
    timer: 0,
    watchdog: 0,
  };
  session = current;
  setMode('listening');
  current.timer = setInterval(tick, TICK);

  // Audio grezzo: il filtro anti-rumore del browser taglia sillabe e Whisper perde parole.
  const raw = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  navigator.mediaDevices.getUserMedia({ audio: raw }).then(
    (stream) => {
      if (session !== current) {
        stream.getTracks().forEach((track) => track.stop());
        audio.close().catch(() => {});
        return;
      }
      current.stream = stream;
      current.startedAt = Date.now(); // il conteggio parte quando il microfono e' davvero aperto
      current.lastLive = Date.now();
      wire(current, audio);
      current.watchdog = setTimeout(() => watchdog(current, false), WATCHDOG_MS);
    },
    (error) => {
      audio.close().catch(() => {});
      if (session !== current) return;
      stopVoice();
      report(`getUserMedia rifiutato: ${error?.name || 'errore'} ${error?.message || ''}`);
      showBanner('Microfono bloccato: consentilo nelle impostazioni di Safari per questo sito.', {
        kind: 'voice',
        notice: true,
      });
    },
  );
}

export function initVoice() {
  buildMeter(document.getElementById('voice-meter'));
  setMode('idle');
  document.getElementById('btn-voice').addEventListener('click', () => (session ? finishVoice() : startVoice()));
  // Invio a mano durante la dettatura: la registrazione si butta, vale quello che hai scritto.
  document.getElementById('chat-form').addEventListener('submit', stopVoice);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') stopVoice();
  });
}
