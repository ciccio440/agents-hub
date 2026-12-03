import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, pushEnabled } from './config.js';
import { createSession, clearCookie, getSession, validSession, sessionCookie, tokenMatches } from './auth.js';
import { store, newAgent, MAX_DESKS } from './store.js';
import { attachRealtime, broadcast } from './realtime.js';
import { sendPush } from './push.js';
import { ensureIcons } from './icons.js';
import { fetchChatModels } from './models.js';
import { transcribe, MAX_AUDIO_BYTES } from './stt.js';
import { listDirs, insideRoot } from './projects.js';
import { startScheduler, visibleProposals } from './scheduler.js';
import { JOBS, jobById } from './jobs.js';
import { resumeRuns } from './executor.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function json(res, status, body, headers = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
  res.end(payload);
}

function readBody(req, limit = 256 * 1024) {
  return readBytes(req, limit).then((buffer) => {
    try {
      return buffer.length ? JSON.parse(buffer.toString('utf8')) : {};
    } catch {
      throw new Error('invalid json');
    }
  });
}

function readBytes(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        // Scarta il resto senza chiudere il socket: cosi' il client riceve la risposta (413).
        chunks.length = 0;
        reject(new Error('body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function serveStatic(req, res, pathname) {
  let relative = decodeURIComponent(pathname);
  // Deep link della push (/agente/<id>, /lavoro/<id>, /proposte): stessa app, il routing lo fa app.js.
  if (relative.endsWith('/') || /^\/(agente|lavoro)\/|^\/proposte$/.test(relative)) relative = '/index.html';
  const file = path.resolve(PUBLIC_DIR, `.${relative}`);
  if (!file.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  fs.readFile(file, (error, data) => {
    if (error) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('404');
      return;
    }
    const ext = path.extname(file).toLowerCase();
    const noCache = ext === '.html' || file.endsWith('sw.js');
    res.writeHead(200, {
      'content-type': MIME[ext] || 'application/octet-stream',
      'cache-control': noCache ? 'no-cache' : 'public, max-age=60',
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const { pathname } = url;

  if (!pathname.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end('method not allowed');
      return;
    }
    serveStatic(req, res, pathname);
    return;
  }

  const authenticated = validSession(getSession(req));

  try {
    if (pathname === '/api/login' && req.method === 'POST') {
      const body = await readBody(req);
      if (!tokenMatches(body.token)) {
        json(res, 401, { ok: false, message: 'Token non valido.' });
        return;
      }
      json(res, 200, { ok: true }, { 'set-cookie': sessionCookie(createSession(), req) });
      return;
    }

    if (pathname === '/api/logout' && req.method === 'POST') {
      json(res, 200, { ok: true }, { 'set-cookie': clearCookie(req) });
      return;
    }

    if (!authenticated) {
      json(res, 401, { ok: false, message: 'Autenticazione richiesta.' });
      return;
    }

    if (pathname === '/api/state' && req.method === 'GET') {
      json(res, 200, {
        agents: store.getAgents(),
        errors: store.getErrors().slice(0, 50),
        proposals: visibleProposals(),
        jobs: JOBS.map(({ id, label }) => ({ id, label })),
        push: { enabled: pushEnabled, publicKey: config.push.publicKey },
        model: config.nim.defaultModel,
      });
      return;
    }

    if (pathname === '/api/agents' && req.method === 'POST') {
      const body = await readBody(req);
      if (!String(body.name || '').trim()) {
        json(res, 400, { ok: false, message: 'Nome agente obbligatorio.' });
        return;
      }
      if (store.getAgents().length >= MAX_DESKS) {
        json(res, 409, { ok: false, message: `Ufficio pieno (${MAX_DESKS} scrivanie): licenzia un agente.` });
        return;
      }
      const agent = newAgent(body);
      store.addAgent(agent);
      broadcast({ type: 'agents', agents: store.getAgents() });
      json(res, 200, { ok: true, agent });
      return;
    }

    if (pathname.startsWith('/api/agents/') && req.method === 'DELETE') {
      const id = pathname.slice('/api/agents/'.length);
      if (!store.getAgent(id)) {
        json(res, 404, { ok: false, message: 'Agente non trovato.' });
        return;
      }
      store.removeAgent(id);
      broadcast({ type: 'agents', agents: store.getAgents() });
      json(res, 200, { ok: true });
      return;
    }

    // Progetto dell'agente: solo cartelle esistenti dentro PROJECTS_ROOT.
    if (pathname.startsWith('/api/agents/') && req.method === 'PATCH') {
      const agent = store.getAgent(pathname.slice('/api/agents/'.length));
      if (!agent) {
        json(res, 404, { ok: false, message: 'Agente non trovato.' });
        return;
      }
      const body = await readBody(req, 4096);
      const changes = {};
      if ('project' in body) {
        const project = String(body.project || '');
        if (project && (!config.projectsRoot || !insideRoot(config.projectsRoot, project) || !fs.existsSync(project))) {
          json(res, 403, { ok: false, message: 'Cartella non valida o fuori da PROJECTS_ROOT.' });
          return;
        }
        changes.project = project ? path.resolve(project) : '';
      }
      if ('job' in body) {
        const job = String(body.job || '');
        if (job && !jobById(job)) {
          json(res, 400, { ok: false, message: 'Mestiere sconosciuto.' });
          return;
        }
        changes.job = job;
      }
      store.updateAgent(agent.id, changes);
      broadcast({ type: 'agents', agents: store.getAgents() });
      json(res, 200, { ok: true, agent: store.getAgent(agent.id) });
      return;
    }

    if (pathname === '/api/fs' && req.method === 'GET') {
      if (!config.projectsRoot) {
        json(res, 409, { ok: false, message: 'Imposta PROJECTS_ROOT in .env sul PC per scegliere i progetti.' });
        return;
      }
      try {
        json(res, 200, listDirs(config.projectsRoot, url.searchParams.get('path') || config.projectsRoot));
      } catch (error) {
        json(res, error.status || 400, { ok: false, message: error.message });
      }
      return;
    }

    if (pathname === '/api/models' && req.method === 'GET') {
      const models = await fetchChatModels({ force: url.searchParams.get('refresh') === '1' });
      json(res, 200, { models, default: config.nim.defaultModel });
      return;
    }

    if (pathname === '/api/history' && req.method === 'GET') {
      const agentId = url.searchParams.get('agent') || '';
      json(res, 200, { messages: store.getHistory(agentId) });
      return;
    }

    // Dettatura: PCM 16 bit mono 16 kHz grezzo -> testo (Whisper NVIDIA). Fuori dalla coda
    // della chat: una risposta lunga in streaming non deve bloccare la trascrizione.
    if (pathname === '/api/stt' && req.method === 'POST') {
      let pcm;
      try {
        pcm = await readBytes(req, MAX_AUDIO_BYTES);
      } catch {
        json(res, 413, { ok: false, message: 'Audio troppo lungo: massimo 30 secondi.' });
        return;
      }
      if (pcm.length < 3200 || pcm.length % 2) {
        json(res, 400, { ok: false, message: 'Audio troppo corto.' });
        return;
      }
      try {
        json(res, 200, { text: await transcribe(pcm) });
      } catch (error) {
        const kind = error.kind || 'unknown';
        store.addError({ at: Date.now(), agentId: null, agentName: 'Dettatura', kind, message: error.message });
        json(res, 502, { ok: false, kind, message: error.message });
      }
      return;
    }

    // Problemi del microfono visti dal client (iPhone): finiscono nel log errori consultabile.
    if (pathname === '/api/voice-log' && req.method === 'POST') {
      const body = await readBody(req, 4096);
      const message = String(body.message || '').slice(0, 500);
      if (message) store.addError({ at: Date.now(), agentId: null, agentName: 'Dettatura', kind: 'voice', message });
      json(res, 200, { ok: true });
      return;
    }

    if (pathname === '/api/errors' && req.method === 'GET') {
      json(res, 200, { errors: store.getErrors() });
      return;
    }

    if (pathname === '/api/push/subscribe' && req.method === 'POST') {
      const body = await readBody(req);
      if (!body?.endpoint) {
        json(res, 400, { ok: false, message: 'Subscription non valida.' });
        return;
      }
      store.addSubscription(body);
      json(res, 200, { ok: true });
      return;
    }

    if (pathname === '/api/push/unsubscribe' && req.method === 'POST') {
      const body = await readBody(req);
      if (body?.endpoint) store.removeSubscription(body.endpoint);
      json(res, 200, { ok: true });
      return;
    }

    json(res, 404, { ok: false, message: 'Endpoint sconosciuto.' });
  } catch (error) {
    json(res, 400, { ok: false, message: error.message || 'Richiesta non valida.' });
  }
});

ensureIcons();
attachRealtime(server);

server.listen(config.port, config.host, () => {
  startScheduler();
  resumeRuns();
  console.log(`[HUB] bridge in ascolto su http://localhost:${config.port}`);
  console.log(`[HUB] agenti: ${store.getAgents().length} · push: ${pushEnabled ? 'attiva' : 'disattivata (VAPID mancanti)'}`);
  console.log(`[HUB] nvidia api key: ${config.nim.apiKey ? 'presente' : 'MANCANTE in .env'} · modello: ${config.nim.defaultModel}`);
  if (config.accessTokenGenerated) {
    console.log(`[HUB] token di accesso generato per questa sessione: ${config.accessToken}`);
  }
});
