// Pixel art isometrica: niente asset esterni. Sprite, toni e font vivono qui.
// Convenzione colori sprite (stile Nothing: guscio bianco, visore nero, LED rosso):
// A = guscio chiaro (fronte), a = guscio medio, r = guscio in ombra,
// W = visore scuro, K = LED rosso (pupille, bocca), G = grigio (dettagli varianti).

export const PALETTE = {
  bg: '#000000',
  shadow: '#0D0D0D',
  shadowSoft: '#101010',
  lightPool: '#242424',
  floorA: '#202020',
  floorB: '#171717',
  wallLeft: '#141414',
  wallRight: '#1A1A1A',
  wallEdge: '#2A2A2A',
  outline: '#2A2A2A',
  gray: '#3A3A3A',
  grayLight: '#6B6B6B',
  accent: '#D71921',
  shell: '#E6E6E6',
  shellDark: '#A8A8A8',
  shellDeep: '#6E6E6E',
  visor: '#111111',
  text: '#FFFFFF',
  error: '#D71921',
};

const CHAR_COLORS = {
  A: PALETTE.shell,
  a: PALETTE.shellDark,
  r: PALETTE.shellDeep,
  W: PALETTE.visor,
  K: PALETTE.accent,
  G: PALETTE.gray,
  L: PALETTE.grayLight,
};

// Omino 12x16 in vista 3/4: fronte chiara, fianco destro in ombra.
const BASE = [
  '............',
  '.....AA.....',
  '.....aA.....',
  '...AAAAAA...',
  '..AAAAAAAr..',
  '..AWWAWWAr..',
  '..AWKAWKAr..',
  '..AAAAAAAr..',
  '...aaaaaa...',
  '..AAAAAAAr..',
  '.AAAAaaaar..',
  '.AAAAaaaar..',
  '.AAAAaaaar..',
  '..AAAAAAr...',
  '...AAA.AA...',
  '..AAAA.AAA..',
];

function withPixels(matrix, pixels) {
  const rows = matrix.map((row) => row.split(''));
  for (const [x, y, ch] of pixels) {
    if (!rows[y] || x < 0 || x >= rows[y].length) continue;
    rows[y][x] = ch;
  }
  return rows.map((row) => row.join(''));
}

function shiftHead(matrix, dx) {
  const rows = matrix.map((row) => row.split(''));
  for (let y = 3; y <= 7; y += 1) {
    const row = rows[y];
    if (dx > 0) {
      row.pop();
      row.unshift('.');
    } else {
      row.shift();
      row.push('.');
    }
  }
  return rows.map((row) => row.join(''));
}

/** Dettagli distintivi per agente: antenna, visiera, orecchie. */
function applyVariant(matrix, variant) {
  if (variant === 'visor') {
    return matrix.map((row, y) => (y === 5 || y === 6 ? '..AWWWWWWr..' : row));
  }
  if (variant === 'ears') {
    return matrix.map((row, y) => {
      if (y === 4) return '.GAAAAAAArG.';
      if (y === 5) return '.GAWWAWWArG.';
      if (y === 6) return '.GAWKAWKArG.';
      return row;
    });
  }
  return matrix;
}

const IDLE = [
  withPixels(BASE, [[4, 11, 'A'], [5, 11, 'A'], [4, 12, 'A'], [5, 12, 'A']]),
  withPixels(BASE, [[4, 10, 'A'], [5, 10, 'A'], [4, 11, 'A'], [5, 11, 'A']]),
];

const LISTENING = [shiftHead(IDLE[0], 1), shiftHead(IDLE[1], 1)];

const THINKING = [
  withPixels(BASE, [[6, 6, 'r'], [7, 6, 'r'], [5, 7, 'r'], [6, 7, 'r'], [7, 7, 'r']]),
  withPixels(BASE, [[6, 7, 'r'], [7, 7, 'r'], [5, 8, 'r'], [6, 8, 'r'], [7, 8, 'r']]),
];

const SPEAKING = [
  withPixels(BASE, [[5, 7, 'K'], [6, 7, 'K']]),
  withPixels(BASE, [[5, 7, 'K'], [6, 7, 'K'], [5, 8, 'K'], [6, 8, 'K']]),
];

const ALERT = [
  withPixels(BASE, [
    [4, 5, 'W'], [5, 5, 'W'], [6, 5, 'W'], [7, 5, 'W'],
    [4, 6, 'K'], [5, 6, 'W'], [6, 6, 'W'], [7, 6, 'K'],
  ]),
];

const WALKING = [
  withPixels(BASE, [[3, 14, 'A'], [4, 14, 'A'], [8, 14, 'A'], [9, 14, 'A']]),
  withPixels(BASE, [[4, 14, 'A'], [5, 14, 'A'], [7, 14, 'A'], [8, 14, 'A']]),
];

const FRAMES = {
  idle: IDLE,
  listening: LISTENING,
  thinking: THINKING,
  speaking: SPEAKING,
  alert: ALERT,
  walking: WALKING,
};

export function framesFor(variant, state) {
  const list = FRAMES[state] || IDLE;
  return list.map((frame) => applyVariant(frame, variant));
}

export function drawMatrix(ctx, matrix, x, y, { colors = CHAR_COLORS } = {}) {
  matrix.forEach((row, rowIndex) => {
    for (let colIndex = 0; colIndex < row.length; colIndex += 1) {
      const color = colors[row[colIndex]];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x + colIndex, y + rowIndex, 1, 1);
    }
  });
}

// Font 3x5 pixel (maiuscole, cifre, simboli base) per le etichette.
const FONT = {
  A: '.#./#.#/###/#.#/#.#', B: '##./#.#/##./#.#/##.', C: '.##/#../#../#../.##',
  D: '##./#.#/#.#/#.#/##.', E: '###/#../##./#../###', F: '###/#../##./#../#..',
  G: '.##/#../#.#/#.#/.##', H: '#.#/#.#/###/#.#/#.#', I: '###/.#./.#./.#./###',
  J: '..#/..#/..#/#.#/.#.', K: '#.#/#.#/##./#.#/#.#', L: '#../#../#../#../###',
  M: '#.#/###/###/#.#/#.#', N: '#.#/###/###/###/#.#', O: '.#./#.#/#.#/#.#/.#.',
  P: '##./#.#/##./#../#..', Q: '.#./#.#/#.#/##./.##', R: '##./#.#/##./#.#/#.#',
  S: '.##/#../.#./..#/##.', T: '###/.#./.#./.#./.#.', U: '#.#/#.#/#.#/#.#/.#.',
  V: '#.#/#.#/#.#/.#./.#.', W: '#.#/#.#/###/###/#.#', X: '#.#/#.#/.#./#.#/#.#',
  Y: '#.#/#.#/.#./.#./.#.', Z: '###/..#/.#./#../###', 0: '###/#.#/#.#/#.#/###',
  1: '.#./##./.#./.#./###', 2: '##./..#/.#./#../###', 3: '##./..#/.#./..#/##.',
  4: '#.#/#.#/###/..#/..#', 5: '###/#../##./..#/##.', 6: '.##/#../###/#.#/###',
  7: '###/..#/..#/.#./.#.', 8: '.#./#.#/.#./#.#/.#.', 9: '###/#.#/###/..#/##.',
  '-': '.../.../###/.../...', '.': '.../.../.../.../.#.', '_': '.../.../.../.../###',
  '!': '.#./.#./.#./.../.#.', '?': '.#./#.#/..#/.../.#.', ':': '.../.#./.../.#./...',
  '/': '..#/..#/.#./#../#..', '+': '.../.#./###/.#./...', ' ': '.../.../.../.../...',
};

export function drawText(ctx, text, x, y, color = PALETTE.grayLight) {
  let cursor = x;
  for (const char of String(text).toUpperCase()) {
    const glyph = FONT[char] || FONT[' '];
    ctx.fillStyle = color;
    glyph.split('/').forEach((row, rowIndex) => {
      row.split('').forEach((cell, colIndex) => {
        if (cell === '#') ctx.fillRect(cursor + colIndex, y + rowIndex, 1, 1);
      });
    });
    cursor += 4;
  }
  return cursor;
}

export function textWidth(text) {
  return String(text).length * 4;
}
