// Omini dell'ufficio 3D: figura articolata e movimenti (alzarsi, girarsi,
// camminare, sedersi). Coordinate: x a destra, z verso il fondo; la camera
// guarda da -z, "Tu" e' davanti (z negativo).
import { RED, COLORS as C, lerp, clamp, add, rx, corners, pushFaces } from './scene3d.js';

export const YOU_Z = -4.0;
export const CORRIDOR_X = 0.2;
export const DOOR_Z = 3.9;
const FRONT = Math.PI; // rivolto verso la camera
const SLOTS = [0, -0.95, 0.95, -1.9];
const angDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

export function createWorker(id, desk, { seated = true } = {}) {
  const seatZ = desk.z + 0.85;
  const w = {
    id, desk, seatZ,
    pos: seated ? [desk.x, seatZ] : [CORRIDOR_X, DOOR_Z],
    h: seated ? FRONT : FRONT,
    s: seated ? 1 : 0,
    phase: 0, stride: 0, tasks: [], t0: Math.random() * 10,
    where: seated ? 'desk' : 'door', // desk | you | door | gone
    slot: 0, wave: false,
  };
  if (!seated) walkToDesk(w);
  return w;
}

const standZ = (w) => w.seatZ + 0.15;

function walkToDesk(w) {
  w.tasks.push({ type: 'walk', to: [CORRIDOR_X, standZ(w)] }, { type: 'walk', to: [w.desk.x, standZ(w)] },
    { type: 'turn', to: FRONT }, { type: 'sit', to: 1, dur: 0.7 }, { type: 'where', to: 'desk' });
}

export function comeToYou(w, slot) {
  w.slot = slot;
  w.tasks.push({ type: 'sit', to: 0, dur: 0.7 }, { type: 'walk', to: [CORRIDOR_X, standZ(w)] },
    { type: 'walk', to: [CORRIDOR_X, YOU_Z + 1.4] }, { type: 'walk', to: [CORRIDOR_X + SLOTS[slot], YOU_Z + 0.8] },
    { type: 'turn', to: FRONT }, { type: 'where', to: 'you' });
}

export function backToDesk(w) {
  w.tasks.push({ type: 'walk', to: [CORRIDOR_X, YOU_Z + 1.4] }, { type: 'where', to: 'walking' });
  walkToDesk(w);
}

export function leave(w) {
  if (w.where === 'desk') w.tasks.push({ type: 'sit', to: 0, dur: 0.7 }, { type: 'walk', to: [CORRIDOR_X, standZ(w)] });
  w.tasks.push({ type: 'walk', to: [CORRIDOR_X, DOOR_Z] }, { type: 'where', to: 'gone' });
}

/** Avanza i movimenti; `instant` (riduci movimento) completa subito ogni passo. */
export function updateWorker(w, dt, instant = false) {
  let moving = false;
  for (let guard = 0; guard < 20; guard += 1) {
    const task = w.tasks[0];
    if (!task) break;
    if (task.type === 'where') {
      w.where = task.to;
      w.tasks.shift();
      continue;
    }
    if (task.type === 'sit') {
      w.s = instant ? task.to : clamp(w.s + (Math.sign(task.to - w.s) * dt) / task.dur, 0, 1);
      if (w.where === 'desk' || task.to === 1) { w.pos[0] = w.desk.x; w.pos[1] = w.seatZ + (1 - w.s) * 0.15; }
      if (w.s !== task.to) break;
    } else if (task.type === 'turn') {
      const d = angDiff(w.h, task.to);
      w.h = instant ? task.to : w.h + clamp(d, -6 * dt, 6 * dt);
      if (Math.abs(angDiff(w.h, task.to)) > 0.01) break;
      w.h = task.to;
    } else if (task.type === 'walk') {
      const dx = task.to[0] - w.pos[0];
      const dz = task.to[1] - w.pos[1];
      const dist = Math.hypot(dx, dz);
      if (instant || dist < 0.01) {
        w.pos = task.to.slice();
        if (dist > 0.01) w.h = Math.atan2(dx, dz);
      } else {
        const want = Math.atan2(dx, dz);
        const d = angDiff(w.h, want);
        w.h += clamp(d, -7 * dt, 7 * dt);
        if (Math.abs(d) < 0.5) { // cammina quando e' quasi girato nella direzione giusta
          const step = Math.min(dist, 1.5 * dt);
          w.pos[0] += (dx / dist) * step;
          w.pos[1] += (dz / dist) * step;
          w.phase += step * 5.2;
          moving = true;
        }
        break;
      }
    }
    w.tasks.shift();
    if (!instant) break;
  }
  w.stride = clamp(w.stride + (moving ? 6 : -5) * dt, 0, 1);
  if (!moving && w.stride === 0) w.phase = 0;
}

export const isBusy = (w) => w.tasks.length > 0;

/** Facce dell'omino. look: { typing, visorOn, wave } */
export function workerFaces(w, time, look, faces) {
  const t = time + w.t0;
  const s = w.s;
  const sw = Math.sin(w.phase) * w.stride;
  const hipY = lerp(0.9, 0.58, s) + Math.abs(Math.sin(w.phase)) * 0.04 * w.stride;
  const lean = lerp(0.04 * w.stride, look.typing ? 0.16 : 0.06, s) + Math.sin(t * 1.8) * 0.012;
  const c = Math.cos(w.h);
  const sn = Math.sin(w.h);
  const world = (p) => [w.pos[0] + p[0] * c + p[2] * sn, p[1], w.pos[1] - p[0] * sn + p[2] * c];
  const part = (pivot, off, size, ang, color) => {
    const local = (k) => add(pivot, rx(add(off, k), ang));
    pushFaces(corners(size, (k) => world(local(k))), world(local([0, 0, 0])), color, faces, w.id);
  };
  const hip = [0, hipY, 0];
  for (const side of [-1, 1]) {
    const swing = 0.55 * sw * side;
    const thigh = lerp(swing, -Math.PI / 2, s);
    const bend = 0.7 * Math.max(0, Math.sin(w.phase + (side > 0 ? 0 : Math.PI))) * w.stride;
    const shin = lerp(swing + bend, 0, s);
    const hp = [0.14 * side, hipY, 0];
    part(hp, [0, -0.22, 0], [0.18, 0.46, 0.2], thigh, C.dark);
    part(add(hp, rx([0, -0.44, 0], thigh)), [0, -0.22, 0], [0.16, 0.46, 0.18], shin, C.dark);
  }
  part(hip, [0, 0.4, 0], [0.56, 0.78, 0.36], lean, C.body);
  const neck = add(hip, rx([0, 0.8, 0], lean));
  const nod = look.typing ? 0.18 + Math.sin(t * 2.3) * 0.03 : Math.sin(t * 0.7) * 0.05;
  part(neck, [0, 0.22, 0], [0.44, 0.42, 0.42], nod, C.head);
  part(neck, [0, 0.24, 0.215], [0.36, 0.12, 0.02], nod, look.visorOn ? RED : C.visor);
  for (const side of [-1, 1]) {
    let arm = lerp(-0.5 * sw * side, look.typing ? -1.35 + Math.sin(t * 16 + side * 1.7) * 0.07 : -1.15, s);
    if (look.wave && side > 0) arm = -2.75 + Math.sin(t * 7) * 0.28;
    part(add(hip, rx([0.36 * side, 0.72, 0], lean)), [0, -0.3, 0], [0.13, 0.62, 0.15], arm, C.body);
  }
  return hipY;
}
