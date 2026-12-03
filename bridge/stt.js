// Trascrizione vocale: Whisper large v3 ospitato da NVIDIA (Riva ASR via gRPC).
// Niente dipendenze: gRPC = HTTP/2 di Node + protobuf scritto a mano (pochi campi).
// L'audio arriva dal client gia' in PCM 16 bit mono a 16 kHz.
import http2 from 'node:http2';

const HOST = 'https://grpc.nvcf.nvidia.com:443';
const PATH = '/nvidia.riva.asr.RivaSpeechRecognition/Recognize';
const WHISPER_FUNCTION_ID = 'b702f636-f60c-4a3d-a6f4-f3568c13bd7d'; // ai-whisper-large-v3 su NVCF
const TIMEOUT_MS = 30_000;
export const SAMPLE_RATE = 16_000;
export const MAX_AUDIO_BYTES = 31 * SAMPLE_RATE * 2; // 30 s + margine

// --- protobuf minimo ---------------------------------------------------------
function varint(value) {
  const bytes = [];
  let n = value >>> 0;
  while (n > 127) {
    bytes.push((n & 127) | 128);
    n >>>= 7;
  }
  bytes.push(n);
  return Buffer.from(bytes);
}
const key = (field, wire) => varint((field << 3) | wire);
const int = (field, value) => Buffer.concat([key(field, 0), varint(value)]);
const bytes = (field, buffer) => Buffer.concat([key(field, 2), varint(buffer.length), buffer]);
const text = (field, value) => bytes(field, Buffer.from(value, 'utf8'));

function readVarint(buffer, offset) {
  let result = 0;
  let shift = 0;
  let byte;
  do {
    byte = buffer[offset];
    offset += 1;
    result += (byte & 127) * 2 ** shift;
    shift += 7;
  } while (byte & 128);
  return [result, offset];
}

/** Campi length-delimited di un messaggio: [[numero, Buffer], ...]. Gli altri tipi vengono saltati. */
function fields(buffer) {
  const out = [];
  let offset = 0;
  while (offset < buffer.length) {
    let tag;
    [tag, offset] = readVarint(buffer, offset);
    const wire = tag & 7;
    if (wire === 0) [, offset] = readVarint(buffer, offset);
    else if (wire === 1) offset += 8;
    else if (wire === 5) offset += 4;
    else if (wire === 2) {
      let length;
      [length, offset] = readVarint(buffer, offset);
      out.push([tag >>> 3, buffer.subarray(offset, offset + length)]);
      offset += length;
    } else throw new Error(`protobuf: wire type ${wire} non gestito`);
  }
  return out;
}

export function encodeRequest(pcm, language) {
  const config = Buffer.concat([
    int(1, 1), // encoding = LINEAR_PCM
    int(2, SAMPLE_RATE),
    text(3, language),
    int(4, 1), // max_alternatives
    int(7, 1), // audio_channel_count
    int(11, 1), // enable_automatic_punctuation
  ]);
  return Buffer.concat([bytes(1, config), bytes(2, pcm)]);
}

/** RecognizeResponse -> results[].alternatives[0].transcript, uniti. */
export function decodeTranscript(message) {
  const parts = [];
  for (const [field, result] of fields(message)) {
    if (field !== 1) continue;
    const alternative = fields(result).find(([number]) => number === 1);
    if (!alternative) continue;
    const transcript = fields(alternative[1]).find(([number]) => number === 1);
    if (transcript) parts.push(transcript[1].toString('utf8').trim());
  }
  return parts.filter(Boolean).join(' ');
}

// --- chiamata gRPC unaria -----------------------------------------------------
export function transcribe(pcm, { language = 'it' } = {}) {
  const apiKey = process.env.NVIDIA_API_KEY;
  if (!apiKey) return Promise.reject(Object.assign(new Error('NVIDIA_API_KEY mancante in .env sul bridge.'), { kind: 'auth' }));

  const body = encodeRequest(pcm, language);
  const frame = Buffer.alloc(5 + body.length);
  frame.writeUInt32BE(body.length, 1); // byte 0 = non compresso
  body.copy(frame, 5);

  return new Promise((resolve, reject) => {
    const client = http2.connect(HOST);
    const fail = (error) => {
      client.close();
      reject(error);
    };
    client.on('error', (error) => fail(Object.assign(error, { kind: 'network' })));
    client.setTimeout(TIMEOUT_MS, () => fail(Object.assign(new Error('Trascrizione: tempo scaduto.'), { kind: 'timeout' })));

    const request = client.request({
      ':method': 'POST',
      ':path': PATH,
      'content-type': 'application/grpc',
      te: 'trailers',
      authorization: `Bearer ${apiKey}`,
      'function-id': WHISPER_FUNCTION_ID,
    });
    const chunks = [];
    let status = null;
    let statusMessage = '';
    request.on('response', (headers) => {
      if (headers['grpc-status'] !== undefined) status = Number(headers['grpc-status']);
      statusMessage = headers['grpc-message'] || statusMessage;
    });
    request.on('trailers', (trailers) => {
      status = Number(trailers['grpc-status']);
      statusMessage = trailers['grpc-message'] || '';
    });
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('error', (error) => fail(Object.assign(error, { kind: 'network' })));
    request.on('end', () => {
      client.close();
      if (status !== 0) {
        let message = statusMessage || `grpc-status ${status}`;
        try {
          message = decodeURIComponent(message);
        } catch {}
        // 16 UNAUTHENTICATED, 7 PERMISSION_DENIED, 8 RESOURCE_EXHAUSTED, 4 DEADLINE_EXCEEDED
        const kind = { 16: 'auth', 7: 'auth', 8: 'rate_limit', 4: 'timeout' }[status] || 'unknown';
        reject(Object.assign(new Error(`Trascrizione fallita: ${message}`), { kind }));
        return;
      }
      const data = Buffer.concat(chunks);
      resolve(data.length >= 5 ? decodeTranscript(data.subarray(5, 5 + data.readUInt32BE(1))) : '');
    });
    request.end(frame);
  });
}
