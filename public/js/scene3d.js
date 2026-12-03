// Mini motore 3D su canvas 2D: box a facce piatte, proiezione prospettica,
// ordinamento per profondita'. Niente WebGL, niente librerie.

export const RED = '#d71921';
export const COLORS = { desk: '#d9d9d9', dark: '#3a3a3a', screen: '#262626', chair: '#4a4a4a', body: '#e6e6e6', head: '#f2f2f2', visor: '#0a0a0a' };

export const lerp = (a, b, k) => a + (b - a) * k;
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** Rotazione attorno all'asse x. */
export function rx(v, t) {
  const c = Math.cos(t);
  const s = Math.sin(t);
  return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c];
}

const FACES = [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]];

export function corners(size, map) {
  const out = [];
  for (let i = 0; i < 2; i += 1) for (let j = 0; j < 2; j += 1) for (let k = 0; k < 2; k += 1) {
    out.push(map([(i - 0.5) * size[0], (j - 0.5) * size[1], (k - 0.5) * size[2]]));
  }
  return out;
}

/** Facce di un box dati gli 8 vertici: la normale e' centro faccia - centro box. */
export function pushFaces(cs, center, color, faces, owner = null) {
  for (const f of FACES) {
    const pts = f.map((i) => cs[i]);
    const fc = [0, 1, 2].map((axis) => pts.reduce((sum, p) => sum + p[axis], 0) / 4);
    faces.push({ pts, n: [fc[0] - center[0], fc[1] - center[1], fc[2] - center[2]], color, owner });
  }
}

export function box(center, size, color, faces) {
  pushFaces(corners(size, (c) => add(center, c)), center, color, faces);
}

export function createCamera({ yaw = 0, pitch = 0.6, dist = 15, zoom = 1.5, target = [0, 0.5, -0.4] } = {}) {
  return { yaw, pitch, dist, zoom, target, rest: { yaw, pitch }, W: 0, H: 0 };
}

export function toCamera(cam, v, withTarget = true) {
  let [x, y, z] = withTarget ? [v[0] - cam.target[0], v[1] - cam.target[1], v[2] - cam.target[2]] : v;
  const cy = Math.cos(cam.yaw);
  const sy = Math.sin(cam.yaw);
  [x, z] = [x * cy - z * sy, x * sy + z * cy];
  const cp = Math.cos(cam.pitch);
  const sp = Math.sin(cam.pitch);
  [y, z] = [y * cp + z * sp, -y * sp + z * cp];
  return [x, y, z];
}

export function project(cam, p) {
  const [x, y, z] = toCamera(cam, p);
  const depth = z + cam.dist;
  const f = (Math.min(cam.W, cam.H) * 1.25 * cam.zoom) / depth;
  return { x: cam.W / 2 + x * f, y: cam.H * 0.5 - y * f, depth };
}

const LIGHT = (() => {
  const v = [0.35, 0.85, -0.4];
  const m = Math.hypot(...v);
  return v.map((c) => c / m);
})();

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.round(Math.min(255, v * k));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

export function poly(ctx, pts) {
  ctx.beginPath();
  pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
  ctx.closePath();
}

export function ring(cam, cx, cz, r, y = 0.01) {
  const out = [];
  for (let t = 0; t < 6.29; t += 0.25) out.push(project(cam, [cx + Math.cos(t) * r, y, cz + Math.sin(t) * r]));
  return out;
}

/**
 * Disegna le facce visibili dal fondo verso la camera. Restituisce, per ogni
 * owner, il rettangolo a schermo occupato (per il tocco sugli omini).
 */
export function drawFaces(ctx, cam, faces) {
  const drawn = [];
  const bounds = new Map();
  for (const f of faces) {
    if (toCamera(cam, f.n, false)[2] > 0.001) continue; // faccia di spalle
    const pts = f.pts.map((p) => project(cam, p));
    const m = Math.hypot(...f.n) || 1;
    const flat = f.color === RED || f.color === COLORS.visor;
    const lit = flat ? 1 : 0.42 + 0.58 * Math.max(0, (f.n[0] * LIGHT[0] + f.n[1] * LIGHT[1] + f.n[2] * LIGHT[2]) / m);
    const depth = pts.reduce((s, q) => s + q.depth, 0) / 4;
    drawn.push({ pts, depth, color: shade(f.color, lit) });
    if (f.owner) {
      const b = bounds.get(f.owner) || { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, depth: Infinity };
      for (const q of pts) {
        b.x0 = Math.min(b.x0, q.x); b.y0 = Math.min(b.y0, q.y);
        b.x1 = Math.max(b.x1, q.x); b.y1 = Math.max(b.y1, q.y);
      }
      b.depth = Math.min(b.depth, depth);
      bounds.set(f.owner, b);
    }
  }
  drawn.sort((a, b) => b.depth - a.depth);
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = 'rgba(0,0,0,.28)';
  for (const f of drawn) {
    poly(ctx, f.pts);
    ctx.fillStyle = f.color;
    ctx.fill();
    ctx.stroke();
  }
  return bounds;
}
