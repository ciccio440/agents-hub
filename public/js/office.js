// Ufficio 3D: 4 scrivanie rivolte verso la camera, omini che lavorano,
// vengono da te ("Tu", davanti) quando hanno una proposta o un errore e poi
// tornano a sedersi. Si gira col dito; al rilascio la camera torna frontale.
import { RED, COLORS as C, lerp, clamp, box, createCamera, project, poly, ring, drawFaces } from './scene3d.js';
import { YOU_Z, createWorker, updateWorker, comeToYou, backToDesk, leave, isBusy, workerFaces } from './workers.js';

// Allineate a MAX_DESKS in bridge/store.js.
const DESKS = [{ x: -2.6, z: -1.8 }, { x: 2.6, z: -1.8 }, { x: -2.6, z: 2.4 }, { x: 2.6, z: 2.4 }];
const TYPING = new Set(['thinking', 'speaking']);
const LABEL = { idle: 'libero', listening: 'ti ascolta', thinking: 'sta pensando', speaking: 'risponde', entering: 'arriva' };
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

function deskFaces(desk, screenRed, chairBack, faces) {
  const { x, z } = desk;
  box([x, 0.95, z], [2.2, 0.08, 1.2], C.desk, faces);
  box([x - 1.0, 0.47, z], [0.08, 0.95, 1.1], C.dark, faces);
  box([x + 1.0, 0.47, z], [0.08, 0.95, 1.1], C.dark, faces);
  box([x, 1.2, z - 0.42], [0.9, 0.42, 0.05], screenRed ? RED : C.screen, faces);
  box([x, 1.0, z - 0.42], [0.1, 0.05, 0.1], C.dark, faces);
  const cz = z + 0.9 + chairBack;
  box([x, 0.5, cz], [0.6, 0.08, 0.6], C.chair, faces);
  box([x, 0.88, cz + 0.32], [0.6, 0.7, 0.06], C.chair, faces);
  box([x, 0.25, cz], [0.06, 0.46, 0.06], C.dark, faces);
}

export function createOffice(canvas, { onSelect } = {}) {
  const cam = createCamera();
  const ctx = canvas.getContext('2d');
  const workers = new Map(); // id -> worker
  const info = new Map(); // id -> { name, state, away, working, error }
  let selectedId = null;
  let firstLoad = true;
  let hits = [];
  let blink = true;
  setInterval(() => (blink = !blink), 500); // "!" a scatti come gli altri LED

  function resize() {
    const dpr = Math.min(3, devicePixelRatio || 1);
    cam.W = canvas.clientWidth;
    cam.H = canvas.clientHeight;
    canvas.width = Math.round(cam.W * dpr);
    canvas.height = Math.round(cam.H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // Chi e' davanti a te occupa un posto; il primo libero va al nuovo arrivato.
  function freeSlot() {
    const used = new Set([...workers.values()].filter((w) => w.wantYou).map((w) => w.slot));
    for (let i = 0; i < 4; i += 1) if (!used.has(i)) return i;
    return 0;
  }

  function reconcile(w) {
    if (isBusy(w)) return;
    const want = info.get(w.id)?.away;
    if (want && w.where === 'desk') {
      w.wantYou = true;
      comeToYou(w, freeSlot());
    } else if (!want && w.where === 'you') {
      w.wantYou = false;
      backToDesk(w);
    }
  }

  function labelFor(id, w) {
    const a = info.get(id) || {};
    if (w.where === 'you' || (w.wantYou && isBusy(w))) return { text: a.error ? 'errore: toccami' : 'ha una proposta', red: true };
    if (w.where !== 'desk' && isBusy(w)) return { text: 'torna al posto', red: false };
    if (a.working) return { text: 'al lavoro', red: true };
    return { text: LABEL[a.state] || 'libero', red: TYPING.has(a.state) };
  }

  function drawLabels(heads) {
    // dal piu' vicino: chi e' davanti tiene il posto, chi e' dietro sale
    const placed = [];
    const items = heads.sort((a, b) => a.p.depth - b.p.depth).map(({ id, w, p }) => {
      const r = { x: p.x - 46, y: p.y - 28, w: 92, h: 34 };
      while (placed.some((o) => r.x < o.x + o.w && o.x < r.x + r.w && r.y < o.y + o.h && o.y < r.y + r.h)) r.y -= 36;
      placed.push(r);
      return { id, w, r };
    });
    hits = [];
    ctx.textAlign = 'center';
    for (const { id, w, r } of items.reverse()) {
      const name = info.get(id)?.name || '';
      const label = labelFor(id, w);
      ctx.fillStyle = 'rgba(0,0,0,.78)';
      ctx.beginPath();
      ctx.roundRect(r.x, r.y, r.w, r.h, 10);
      ctx.fill();
      if (id === selectedId) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.font = '600 12px -apple-system, system-ui, sans-serif';
      ctx.fillStyle = '#fff';
      ctx.fillText(name.slice(0, 14), r.x + r.w / 2, r.y + 14);
      ctx.font = '11px -apple-system, system-ui, sans-serif';
      ctx.fillStyle = label.red ? RED : '#8c8c8c';
      ctx.fillText(label.text, r.x + r.w / 2, r.y + 28);
      if (w.where === 'you' && blink) {
        ctx.fillStyle = RED;
        ctx.beginPath();
        ctx.arc(r.x + r.w + 8, r.y + 12, 7, 0, 6.29);
        ctx.fill();
        ctx.fillStyle = '#000';
        ctx.font = '700 11px system-ui';
        ctx.fillText('!', r.x + r.w + 8, r.y + 16);
      }
      hits.push({ id, ...r });
    }
  }

  function draw(time) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, cam.W, cam.H);
    poly(ctx, [[-4.5, 0, -4.8], [4.5, 0, -4.8], [4.5, 0, 4.0], [-4.5, 0, 4.0]].map((p) => project(cam, p)));
    ctx.fillStyle = '#141414';
    ctx.fill();
    ctx.strokeStyle = '#262626';
    ctx.lineWidth = 1;
    ctx.stroke();
    poly(ctx, ring(cam, 0, YOU_Z, 0.42));
    ctx.fillStyle = RED;
    ctx.fill();
    const you = project(cam, [0, 0, YOU_Z - 0.75]);
    ctx.font = '600 12px -apple-system, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Tu', you.x, you.y + 6);

    const faces = [];
    const occupied = new Map([...workers.values()].map((w) => [w.desk, w]));
    for (const desk of DESKS) {
      const w = occupied.get(desk);
      const a = w && info.get(w.id);
      const red = Boolean(a && (a.working || TYPING.has(a.state)) && w.where === 'desk');
      deskFaces(desk, red, w && w.where === 'desk' ? (1 - w.s) * 0.5 : w ? 0.5 : 0.25, faces);
    }
    const heads = [];
    for (const w of workers.values()) {
      if (w.where === 'gone') continue;
      poly(ctx, ring(cam, w.pos[0], w.pos[1], 0.38));
      ctx.fillStyle = 'rgba(0,0,0,.45)';
      ctx.fill();
      const a = info.get(w.id) || {};
      const atDesk = w.where === 'desk' && !isBusy(w);
      const typing = atDesk && (a.working || TYPING.has(a.state));
      const atYou = w.where === 'you';
      workerFaces(w, time, { typing, visorOn: typing || atYou, wave: atYou }, faces);
      heads.push({ id: w.id, w, p: project(cam, [w.pos[0], lerp(2.55, 2.25, w.s), w.pos[1]]) });
    }
    const bounds = drawFaces(ctx, cam, faces);
    drawLabels(heads);
    const figures = [...bounds].sort((a, b) => a[1].depth - b[1].depth); // il piu' vicino vince il tocco
    for (const [id, b] of figures) hits.push({ id, x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 });
  }

  // --- camera: trascina, al rilascio torna frontale ---------------------------
  let drag = null;
  let spring = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY };
    spring = null;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    cam.yaw = clamp(cam.yaw + (e.clientX - drag.x) * 0.01, -1.1, 1.1);
    cam.pitch = clamp(cam.pitch + (e.clientY - drag.y) * 0.006, 0.22, 1.15);
    drag.x = e.clientX;
    drag.y = e.clientY;
  });
  const release = (e) => {
    if (!drag) return;
    const tap = Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 8;
    drag = null;
    spring = { yaw: cam.yaw, pitch: cam.pitch, t: reduced.matches ? 1 : 0 };
    if (!tap) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const hit = hits.filter((h) => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h)[0];
    if (hit) onSelect?.(hit.id);
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', () => {
    drag = null;
    spring = { yaw: cam.yaw, pitch: cam.pitch, t: 0 };
  });

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (canvas.clientWidth !== cam.W || canvas.clientHeight !== cam.H) resize();
    if (spring) {
      spring.t = Math.min(1, spring.t + dt / 1.6);
      const k = spring.t * spring.t * (3 - 2 * spring.t); // parte e arriva piano
      cam.yaw = lerp(spring.yaw, cam.rest.yaw, k);
      cam.pitch = lerp(spring.pitch, cam.rest.pitch, k);
      if (spring.t === 1) spring = null;
    }
    for (const w of [...workers.values()]) {
      updateWorker(w, dt, reduced.matches);
      if (w.where === 'gone') workers.delete(w.id);
      else reconcile(w);
    }
    if (cam.W && cam.H) draw(now / 1000);
    requestAnimationFrame(frame);
  }
  resize();
  requestAnimationFrame(frame);

  return {
    setAgents(list) {
      const ids = new Set(list.map((a) => a.id));
      for (const agent of list) {
        const prev = info.get(agent.id) || { state: 'idle', away: false, working: false, error: false };
        info.set(agent.id, { ...prev, name: agent.name });
        if (!workers.has(agent.id)) {
          const desk = DESKS[(Number.isInteger(agent.desk) ? agent.desk : 0) % DESKS.length];
          workers.set(agent.id, createWorker(agent.id, desk, { seated: firstLoad || reduced.matches }));
        }
      }
      for (const [id, w] of workers) if (!ids.has(id) && w.where !== 'gone' && !w.leaving) {
        w.leaving = true;
        w.tasks.length = 0;
        leave(w);
      }
      firstLoad = false;
    },
    setState(id, state) {
      const a = info.get(id) || {};
      info.set(id, { ...a, state, error: state === 'alert', away: state === 'alert' || Boolean(a.proposal) });
    },
    /** Proposta aperta: l'agente viene da te finche' non decidi. */
    setAway(id, away) {
      const a = info.get(id) || {};
      info.set(id, { ...a, proposal: away, away: away || a.state === 'alert' });
    },
    setWorking(id, working) {
      info.set(id, { ...(info.get(id) || {}), working });
    },
    select(id) {
      selectedId = id;
    },
  };
}
