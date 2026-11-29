import { PALETTE, agentMatrix, drawMatrix, drawText } from './sprites.js';

const COLS = 4;
const ROWS = 2;
const SPRITE_W = 12;
const SPRITE_H = 16;
const DESK_W = 22;
const FLOOR_Y = 28;

function deskPosition(desk) {
  const col = desk % COLS;
  const row = Math.floor(desk / COLS);
  return { x: 8 + col * 38, y: 46 + row * 40 };
}

export function createOffice(canvas, { onSelect } = {}) {
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.imageSmoothingEnabled = false;

  const agents = new Map();
  let selectedId = null;
  let frame = 0;

  function setAgents(list) {
    const seen = new Set();
    for (const agent of list) {
      seen.add(agent.id);
      const existing = agents.get(agent.id);
      if (existing) {
        existing.agent = agent;
      } else {
        agents.set(agent.id, {
          agent,
          state: 'entering',
          enter: 0,
          x: -SPRITE_W,
          frame: 0,
        });
      }
    }
    for (const id of [...agents.keys()]) {
      if (!seen.has(id)) agents.delete(id);
    }
  }

  function setState(id, state) {
    const runtime = agents.get(id);
    if (!runtime) return;
    if (state === 'entering' && runtime.enter >= 1) return;
    runtime.state = state;
  }

  function select(id) {
    selectedId = id;
  }

  function drawBackground() {
    ctx.fillStyle = PALETTE.bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = PALETTE.wall;
    ctx.fillRect(0, 0, canvas.width, FLOOR_Y);
    ctx.fillStyle = PALETTE.floor;
    ctx.fillRect(0, FLOOR_Y, canvas.width, canvas.height - FLOOR_Y);
    ctx.fillStyle = PALETTE.line;
    ctx.fillRect(0, FLOOR_Y, canvas.width, 1);

    // Porta a sinistra: da qui entrano i nuovi agenti.
    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(0, 8, 7, 20);
    ctx.fillStyle = PALETTE.gray;
    ctx.fillRect(1, 9, 5, 18);
    ctx.fillStyle = PALETTE.accent;
    ctx.fillRect(5, 19, 1, 1);
  }

  function drawDesk(desk, label, active) {
    const { x, y } = deskPosition(desk);
    ctx.fillStyle = PALETTE.gray;
    ctx.fillRect(x, y, DESK_W, 3);
    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(x + 3, y + 3, 2, 6);
    ctx.fillRect(x + DESK_W - 5, y + 3, 2, 6);
    // Monitorino.
    ctx.fillStyle = PALETTE.outline;
    ctx.fillRect(x + 8, y - 8, 8, 6);
    ctx.fillStyle = active ? PALETTE.accent : PALETTE.gray;
    ctx.fillRect(x + 10, y - 6, 4, 1);
    if (label) {
      drawText(ctx, label, x, y + 11, active ? PALETTE.accent : PALETTE.grayLight);
    }
  }

  function drawAgent(runtime) {
    const { agent, state } = runtime;
    const desk = deskPosition(agent.desk ?? 0);
    const targetX = desk.x;
    if (state === 'entering' || runtime.enter < 1) {
      runtime.enter = Math.min(1, runtime.enter + 0.045);
      runtime.x = -SPRITE_W + (targetX + SPRITE_W) * runtime.enter;
      if (runtime.enter >= 1) {
        runtime.x = targetX;
        runtime.state = 'idle';
      }
    } else {
      runtime.x = targetX;
    }

    const y = desk.y + 2 - SPRITE_H;
    const matrix = agentMatrix(agent.variant, runtime.state);
    drawMatrix(ctx, matrix, runtime.x, y);

    if (runtime.state === 'idle') {
      // Scrive: la mano alterna due posizioni sul tavolo.
      const phase = Math.floor(runtime.frame / 4) % 2;
      ctx.fillStyle = PALETTE.accent;
      ctx.fillRect(desk.x + (phase ? 7 : 4), desk.y, 2, 1);
    }
    if (runtime.state === 'thinking') {
      drawText(ctx, '...', runtime.x + 2, y - 7, PALETTE.grayLight);
      ctx.fillStyle = PALETTE.accent;
      ctx.fillRect(runtime.x + 8, y + 7, 2, 2);
    }
    if (runtime.state === 'speaking') {
      ctx.fillStyle = PALETTE.outline;
      ctx.fillRect(runtime.x + 1, y - 12, 10, 7);
      ctx.fillRect(runtime.x + 2, y - 5, 2, 2);
      ctx.fillStyle = PALETTE.text;
      ctx.fillRect(runtime.x + 3, y - 10, 6, 1);
      ctx.fillStyle = PALETTE.accent;
      ctx.fillRect(runtime.x + 3, y - 8, 4, 1);
    }
    if (runtime.state === 'alert') {
      drawText(ctx, '!', runtime.x + 5, y - 9, PALETTE.error, 1);
    }
    if (selectedId === agent.id) {
      ctx.fillStyle = PALETTE.accent;
      ctx.fillRect(desk.x, desk.y + 17, DESK_W, 1);
    }
  }

  function render() {
    frame += 1;
    drawBackground();
    const list = [...agents.values()].sort((a, b) => (a.agent.desk ?? 0) - (b.agent.desk ?? 0));
    for (const runtime of list) {
      drawDesk(runtime.agent.desk ?? 0, runtime.agent.name, selectedId === runtime.agent.id || runtime.state !== 'idle');
    }
    for (const runtime of list) drawAgent(runtime);
  }

  const timer = setInterval(render, 120); // ~8 fps, animazione a scatti
  render();

  canvas.addEventListener('click', (event) => {
    const rect = canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((event.clientY - rect.top) / rect.height) * canvas.height;
    for (const runtime of agents.values()) {
      const desk = deskPosition(runtime.agent.desk ?? 0);
      const spriteY = desk.y + 2 - SPRITE_H;
      if (x >= runtime.x - 2 && x <= runtime.x + SPRITE_W + 2 && y >= spriteY - 12 && y <= spriteY + SPRITE_H + 2) {
        select(runtime.agent.id);
        onSelect?.(runtime.agent.id);
        return;
      }
    }
  });

  return {
    setAgents,
    setState,
    select,
    agentAt: (id) => agents.get(id)?.agent || null,
    stop: () => clearInterval(timer),
  };
}
