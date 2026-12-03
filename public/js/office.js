import { PALETTE, framesFor, drawMatrix, drawText } from './sprites.js';

// Proiezione isometrica 2:1 con tile 20x10 (metà interi, niente pixel sfocati).
const TILE_W = 20;
const TILE_H = 10;
const ROOM = 8;
const WALL_H = 40;
const SPRITE_W = 12;
const SPRITE_H = 16;

// 4 scrivanie: footprint 1.8 x 1.0 tile, angolo posteriore in tile coords.
// Il limite agenti lato server e' MAX_DESKS in bridge/store.js: tenerli allineati.
const DESKS = [
  { ix: 1.2, iy: 1.2 },
  { ix: 4.6, iy: 1.2 },
  { ix: 1.2, iy: 4.6 },
  { ix: 4.6, iy: 4.6 },
];
const DESK_W = 1.8;
const DESK_D = 1.0;
const DESK_H = 7;

const DOOR = { ix: 0.3, iy: 5.3 };
const PLANT = { ix: 6.8, iy: 1.3 };
const LAMP = { ix: 0.8, iy: 6.9 };

const TONES = {
  top: PALETTE.gray,
  left: PALETTE.outline,
  right: '#1A1A1A',
};

export function createOffice(canvas, { onSelect } = {}) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const agents = new Map();
  let selectedId = null;
  let tick = 0;
  let view = null;
  let background = null;
  let firstLoad = true;

  const iso = (ix, iy) => ({
    x: Math.round(view.cx + (ix - iy) * (TILE_W / 2)),
    y: Math.round(view.y0 + (ix + iy) * (TILE_H / 2)),
  });

  function fillPolyOn(target, points, color) {
    let minY = Infinity;
    let maxY = -Infinity;
    for (const point of points) {
      minY = Math.min(minY, point.y);
      maxY = Math.max(maxY, point.y);
    }
    target.fillStyle = color;
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y += 1) {
      const hits = [];
      for (let i = 0; i < points.length; i += 1) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
          hits.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
        }
      }
      hits.sort((p, q) => p - q);
      for (let i = 0; i + 1 < hits.length; i += 2) {
        const x0 = Math.round(hits[i]);
        const x1 = Math.round(hits[i + 1]);
        if (x1 > x0) target.fillRect(x0, y, x1 - x0, 1);
      }
    }
  }

  function line(target, a, b, color) {
    target.fillStyle = color;
    const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    for (let i = 0; i <= steps; i += 1) {
      const t = steps ? i / steps : 0;
      target.fillRect(Math.round(a.x + (b.x - a.x) * t), Math.round(a.y + (b.y - a.y) * t), 1, 1);
    }
  }

  /** Ombra a due passi: alone a scacchi + nucleo pieno. */
  function shadow(target, cx, cy, halfW, halfH) {
    target.fillStyle = PALETTE.shadowSoft;
    for (let dy = -halfH; dy <= halfH; dy += 1) {
      const w = Math.round(halfW * (1 - Math.abs(dy) / halfH));
      for (let dx = -w; dx <= w; dx += 1) {
        if (((cx + dx + cy + dy) & 1) === 0) continue;
        target.fillRect(cx + dx, cy + dy, 1, 1);
      }
    }
    target.fillStyle = PALETTE.shadow;
    for (let dy = -Math.floor(halfH / 2); dy <= Math.floor(halfH / 2); dy += 1) {
      const w = Math.round((halfW - 1) * (1 - Math.abs(dy) / (halfH / 2)));
      if (w <= 0) continue;
      target.fillRect(cx - w, cy + dy, w * 2, 1);
    }
  }

  function isoBoxOn(target, ix, iy, w, d, h, tones) {
    const a = iso(ix, iy);
    const b = iso(ix + w, iy);
    const c = iso(ix + w, iy + d);
    const e = iso(ix, iy + d);
    const lift = (p) => ({ x: p.x, y: p.y - h });
    fillPolyOn(target, [e, c, lift(c), lift(e)], tones.left);
    fillPolyOn(target, [c, b, lift(b), lift(c)], tones.right);
    fillPolyOn(target, [lift(a), lift(b), lift(c), lift(e)], tones.top);
    return { a, b, c, e, top: lift(a) };
  }

  function wallPoint(from, to, u, v) {
    return {
      x: from.x + (to.x - from.x) * u,
      y: from.y + (to.y - from.y) * u - v,
    };
  }

  function buildBackground() {
    background = document.createElement('canvas');
    background.width = canvas.width;
    background.height = canvas.height;
    const bg = background.getContext('2d');
    bg.imageSmoothingEnabled = false;
    // Fuori dalla stanza: stesso fondo della pagina (senza, il canvas opaco resta nero puro).
    bg.fillStyle = PALETTE.bg;
    bg.fillRect(0, 0, background.width, background.height);

    // Pavimento a piastrelle: due grigi scuri alternati.
    for (let ix = 0; ix < ROOM; ix += 1) {
      for (let iy = 0; iy < ROOM; iy += 1) {
        fillPolyOn(
          bg,
          [iso(ix, iy), iso(ix + 1, iy), iso(ix + 1, iy + 1), iso(ix, iy + 1)],
          ((ix >> 1) + (iy >> 1)) % 2 === 0 ? PALETTE.floorA : PALETTE.floorB,
        );
      }
    }

    const back = iso(0, 0);
    const left = iso(0, ROOM);
    const right = iso(ROOM, 0);
    const up = (p) => ({ x: p.x, y: p.y - WALL_H });

    // Due muri visibili, toni diversi per la profondità.
    fillPolyOn(bg, [back, left, up(left), up(back)], PALETTE.wallLeft);
    fillPolyOn(bg, [back, right, up(right), up(back)], PALETTE.wallRight);
    line(bg, up(back), up(left), PALETTE.wallEdge);
    line(bg, up(back), up(right), PALETTE.wallEdge);
    line(bg, up(left), left, PALETTE.wallEdge);
    line(bg, up(right), right, PALETTE.wallEdge);
    line(bg, back, left, PALETTE.bg);
    line(bg, back, right, PALETTE.bg);

    // Porta sul muro sinistro.
    fillPolyOn(
      bg,
      [
        wallPoint(back, left, 0.5, 0),
        wallPoint(back, left, 0.74, 0),
        wallPoint(back, left, 0.74, 26),
        wallPoint(back, left, 0.5, 26),
      ],
      PALETTE.wallEdge,
    );
    fillPolyOn(
      bg,
      [
        wallPoint(back, left, 0.53, 2),
        wallPoint(back, left, 0.71, 2),
        wallPoint(back, left, 0.71, 25),
        wallPoint(back, left, 0.53, 25),
      ],
      '#101010',
    );
    const handle = wallPoint(back, left, 0.68, 13);
    bg.fillStyle = PALETTE.accent;
    bg.fillRect(Math.round(handle.x), Math.round(handle.y), 1, 1);

    // Finestra sul muro destro, con traversa.
    fillPolyOn(
      bg,
      [
        wallPoint(back, right, 0.18, 14),
        wallPoint(back, right, 0.46, 14),
        wallPoint(back, right, 0.46, 32),
        wallPoint(back, right, 0.18, 32),
      ],
      PALETTE.wallEdge,
    );
    fillPolyOn(
      bg,
      [
        wallPoint(back, right, 0.21, 16),
        wallPoint(back, right, 0.43, 16),
        wallPoint(back, right, 0.43, 30),
        wallPoint(back, right, 0.21, 30),
      ],
      '#0F0F0F',
    );
    line(bg, wallPoint(back, right, 0.32, 16), wallPoint(back, right, 0.32, 30), PALETTE.wallEdge);
    line(bg, wallPoint(back, right, 0.21, 23), wallPoint(back, right, 0.43, 23), PALETTE.wallEdge);

    // Ombre statiche di scrivanie, pianta e lampada.
    DESKS.forEach((desk) => {
      const p = iso(desk.ix + DESK_W / 2, desk.iy + DESK_D / 2);
      shadow(bg, p.x, p.y + 1, 14, 5);
    });
    const plantBase = iso(PLANT.ix, PLANT.iy);
    shadow(bg, plantBase.x, plantBase.y + 1, 6, 2);
    const lampBase = iso(LAMP.ix, LAMP.iy);
    shadow(bg, lampBase.x, lampBase.y + 1, 6, 2);

    // Pozza di luce della lampada, a scacchi.
    const pool = iso(LAMP.ix + 1.3, LAMP.iy - 0.5);
    bg.fillStyle = PALETTE.lightPool;
    for (let dy = -9; dy <= 9; dy += 1) {
      const w = Math.round(14 * (1 - Math.abs(dy) / 9));
      for (let dx = -w; dx <= w; dx += 1) {
        if (((pool.x + dx + pool.y + dy) & 1) !== 0) continue;
        bg.fillRect(pool.x + dx, pool.y + dy, 1, 1);
      }
    }
  }

  function computeView() {
    const content = WALL_H + ROOM * TILE_H;
    const top = Math.max(0, Math.round((canvas.height - content) / 2));
    return { w: canvas.width, h: canvas.height, cx: Math.round(canvas.width / 2), y0: top + WALL_H };
  }

  function resize() {
    const width = Math.floor(canvas.parentElement.clientWidth);
    // #app è hidden al boot: larghezza 0. Aspettiamo il ResizeObserver.
    if (width < 200) return;
    // Scala intera: scena nativa ~200px, poi zoom 2x/3x...
    const scale = Math.max(2, Math.floor(width / 200));
    const nativeW = Math.floor(width / scale);
    const nativeH = Math.round(nativeW * 0.62);
    if (view && canvas.width === nativeW && canvas.height === nativeH) return;
    canvas.width = nativeW;
    canvas.height = nativeH;
    canvas.style.width = `${nativeW * scale}px`;
    canvas.style.height = `${nativeH * scale}px`;
    ctx.imageSmoothingEnabled = false;
    view = computeView();
    buildBackground();
  }

  function seatForIndex(deskIndex) {
    const desk = DESKS[deskIndex % DESKS.length];
    // Seduto DIETRO la scrivania: il piano copre gambe e parte del busto.
    return { ix: desk.ix + 0.4, iy: desk.iy - 0.3 };
  }

  function walkPath(seat) {
    // Dalla porta al corridoio davanti alla scrivania, poi dietro il piano.
    return [
      { ix: DOOR.ix, iy: seat.iy },
      { ix: seat.ix, iy: seat.iy },
    ];
  }

  function setAgents(list) {
    const seen = new Set();
    const used = new Set();
    list.forEach((agent, index) => {
      seen.add(agent.id);
      let deskIndex = Number.isInteger(agent.desk) ? agent.desk % DESKS.length : index % DESKS.length;
      let guard = 0;
      while (used.has(deskIndex) && guard < DESKS.length) {
        deskIndex = (deskIndex + 1) % DESKS.length;
        guard += 1;
      }
      used.add(deskIndex);
      const seat = seatForIndex(deskIndex);
      const existing = agents.get(agent.id);
      if (existing) {
        existing.agent = agent;
        existing.seat = seat;
        return;
      }
      agents.set(agent.id, {
        agent,
        seat,
        ix: firstLoad ? seat.ix : DOOR.ix,
        iy: firstLoad ? seat.iy : DOOR.iy,
        state: firstLoad ? 'idle' : 'walking',
        desired: 'idle',
        path: firstLoad ? [] : walkPath(seat),
      });
    });
    for (const id of [...agents.keys()]) {
      if (!seen.has(id)) agents.delete(id);
    }
    firstLoad = false;
  }

  function setState(id, state) {
    const runtime = agents.get(id);
    if (!runtime) return;
    runtime.desired = state;
    if (!runtime.path.length) runtime.state = state;
  }

  function select(id) {
    selectedId = id;
  }

  function drawDesk(desk) {
    isoBoxOn(ctx, desk.ix, desk.iy, DESK_W, DESK_D, DESK_H, TONES);

    // Bordo scuro sul piano: stacca la scrivania dal pavimento.
    const a = iso(desk.ix, desk.iy);
    const b = iso(desk.ix + DESK_W, desk.iy);
    const c = iso(desk.ix + DESK_W, desk.iy + DESK_D);
    const e = iso(desk.ix, desk.iy + DESK_D);
    const lift = (p) => ({ x: p.x, y: p.y - DESK_H });
    line(ctx, lift(a), lift(b), PALETTE.bg);
    line(ctx, lift(b), lift(c), PALETTE.bg);

    // Monitor sul lato destro del piano, schermo acceso.
    const m = iso(desk.ix + DESK_W - 0.1, desk.iy + 0.1);
    const top = m.y - DESK_H - 10;
    ctx.fillStyle = PALETTE.bg;
    ctx.fillRect(m.x - 5, top - 1, 11, 9);
    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(m.x - 4, top, 9, 7);
    ctx.fillStyle = PALETTE.grayLight;
    ctx.fillRect(m.x - 3, top + 1, 7, 4);
    ctx.fillStyle = PALETTE.accent;
    ctx.fillRect(m.x - 2, top + 2, 3, 1);
    ctx.fillStyle = PALETTE.gray;
    ctx.fillRect(m.x - 1, top + 7, 2, 2);
    ctx.fillRect(m.x - 2, top + 9, 4, 1);
  }

  function drawPlant() {
    isoBoxOn(ctx, PLANT.ix, PLANT.iy, 0.6, 0.6, 6, {
      top: PALETTE.gray,
      left: PALETTE.outline,
      right: '#1A1A1A',
    });
    const base = iso(PLANT.ix + 0.3, PLANT.iy + 0.3);
    // Foglie: tre ciuffi a toni diversi.
    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(base.x - 2, base.y - 13, 5, 7);
    ctx.fillStyle = PALETTE.gray;
    ctx.fillRect(base.x - 4, base.y - 16, 4, 5);
    ctx.fillRect(base.x + 1, base.y - 15, 4, 4);
    ctx.fillStyle = PALETTE.grayLight;
    ctx.fillRect(base.x - 2, base.y - 18, 3, 3);
    ctx.fillRect(base.x + 2, base.y - 12, 2, 2);
  }

  function drawLamp() {
    const base = iso(LAMP.ix, LAMP.iy);
    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(base.x - 2, base.y - 2, 6, 2);
    ctx.fillStyle = PALETTE.gray;
    ctx.fillRect(base.x, base.y - 28, 1, 26);
    // Paralume: fascia chiara sopra, ombra sotto.
    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(base.x - 5, base.y - 34, 11, 4);
    ctx.fillStyle = PALETTE.grayLight;
    ctx.fillRect(base.x - 4, base.y - 34, 9, 2);
    ctx.fillStyle = PALETTE.gray;
    ctx.fillRect(base.x - 3, base.y - 30, 7, 1);
  }

  function drawBubble(p) {
    const x = p.x - 6;
    const y = p.y - SPRITE_H - 13;
    ctx.fillStyle = PALETTE.grayLight;
    ctx.fillRect(x, y, 13, 8);
    ctx.fillStyle = PALETTE.bg;
    ctx.fillRect(x + 1, y + 1, 11, 5);
    ctx.fillStyle = PALETTE.accent;
    ctx.fillRect(x + 2, y + 3, 6, 2);
    ctx.fillStyle = PALETTE.grayLight;
    ctx.fillRect(x + 4, y + 8, 2, 1);
    ctx.fillRect(x + 5, y + 9, 1, 1);
  }

  function drawAgent(runtime) {
    const p = iso(runtime.ix, runtime.iy);
    const state = runtime.state;
    const frames = framesFor(runtime.agent.variant, state);
    const hold = state === 'walking' ? 3 : state === 'thinking' ? 10 : 8;
    const frame = frames[Math.floor(tick / hold) % frames.length];

    shadow(ctx, p.x, p.y - 1, 5, 2);
    drawMatrix(ctx, frame, p.x - SPRITE_W / 2, p.y - SPRITE_H);

    if (state === 'thinking') drawText(ctx, '...', p.x + 3, p.y - SPRITE_H - 6, PALETTE.grayLight);
    if (state === 'speaking') drawBubble(p);
    if (state === 'alert') drawText(ctx, '!', p.x + 4, p.y - SPRITE_H - 6, PALETTE.error);
  }

  function drawLabel(runtime) {
    const p = iso(runtime.ix, runtime.iy);
    const label = runtime.agent.name.slice(0, 10).toUpperCase();
    const x = Math.round(p.x - (label.length * 4) / 2);
    drawText(ctx, label, x, p.y + 3, PALETTE.text);
    // LED rosso accanto al nome: agente al lavoro o selezionato.
    if (selectedId === runtime.agent.id || runtime.state !== 'idle') {
      ctx.fillStyle = PALETTE.accent;
      ctx.fillRect(x - 4, p.y + 4, 2, 2);
    }
  }

  function update() {
    for (const runtime of agents.values()) {
      if (!runtime.path.length) continue;
      const target = runtime.path[0];
      const dx = target.ix - runtime.ix;
      const dy = target.iy - runtime.iy;
      const distance = Math.hypot(dx, dy);
      const step = 0.22;
      if (distance <= step) {
        runtime.ix = target.ix;
        runtime.iy = target.iy;
        runtime.path.shift();
        if (!runtime.path.length) runtime.state = runtime.desired || 'idle';
      } else {
        runtime.ix += (dx / distance) * step;
        runtime.iy += (dy / distance) * step;
        runtime.state = 'walking';
      }
    }
  }

  function render() {
    if (!view) return;
    tick += 1;
    update();
    ctx.drawImage(background, 0, 0);

    const items = [];
    DESKS.forEach((desk) => {
      items.push({ depth: iso(desk.ix + DESK_W, desk.iy + DESK_D).y, draw: () => drawDesk(desk) });
    });
    items.push({ depth: iso(PLANT.ix, PLANT.iy).y, draw: () => drawPlant() });
    items.push({ depth: iso(LAMP.ix, LAMP.iy).y, draw: () => drawLamp() });
    for (const runtime of agents.values()) {
      items.push({ depth: iso(runtime.ix, runtime.iy).y, draw: () => drawAgent(runtime) });
    }
    items.sort((a, b) => a.depth - b.depth);
    for (const item of items) item.draw();
    for (const runtime of agents.values()) drawLabel(runtime);

    // Ufficio vuoto: dice cosa fare invece di mostrare una stanza muta.
    if (!agents.size) {
      const hint = 'UFFICIO VUOTO';
      const p = iso(ROOM / 2, ROOM / 2);
      const x = Math.round(p.x - (hint.length * 4) / 2);
      // Fascia scura dietro: la scritta passa sopra una scrivania.
      ctx.fillStyle = PALETTE.bg;
      ctx.fillRect(x - 3, p.y - 3, hint.length * 4 + 5, 11);
      drawText(ctx, hint, x, p.y, PALETTE.text);
    }
  }

  canvas.addEventListener('click', (event) => {
    const rect = canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((event.clientY - rect.top) / rect.height) * canvas.height;
    // Dal piu' vicino al piu' lontano: se due omini si coprono vince quello davanti.
    const byDepth = [...agents.values()].sort((a, b) => iso(b.ix, b.iy).y - iso(a.ix, a.iy).y);
    for (const runtime of byDepth) {
      const p = iso(runtime.ix, runtime.iy);
      if (x >= p.x - SPRITE_W / 2 - 2 && x <= p.x + SPRITE_W / 2 + 2 && y >= p.y - SPRITE_H - 4 && y <= p.y + 2) {
        select(runtime.agent.id);
        onSelect?.(runtime.agent.id);
        return;
      }
    }
  });

  window.addEventListener('resize', () => resize());
  const observer = new ResizeObserver(() => resize());
  observer.observe(canvas.parentElement);
  resize();
  const timer = setInterval(render, 120); // ~8 fps, animazione a scatti
  render();

  return {
    setAgents,
    setState,
    select,
    stop: () => {
      clearInterval(timer);
      observer.disconnect();
    },
  };
}
