// Pixel art: niente asset esterni. Tutto (sprite, font, palette) vive nel codice.

export const PALETTE = {
  bg: '#0A0A0A',
  wall: '#0D0D0D',
  floor: '#121212',
  line: '#1E1E1E',
  outline: '#2A2A2A',
  gray: '#3A3A3A',
  grayLight: '#6B6B6B',
  accent: '#D97757',
  text: '#E8E6E3',
  error: '#FF3B30',
};

const CHAR_COLORS = {
  K: PALETTE.outline,
  G: PALETTE.gray,
  L: PALETTE.grayLight,
  A: PALETTE.accent,
  W: PALETTE.text,
  E: PALETTE.error,
};

// Omino base: 12x16 pixel.
export const AGENT_BASE = [
  '....KKKK....',
  '...KAAAAK...',
  '..KAAAAAAK..',
  '..KAWAAWAK..',
  '..KAWAAWAK..',
  '..KAAAAAAK..',
  '...KAAAAK...',
  '....KKKK....',
  '..K.KAAK.K..',
  '.K..KAAK..K.',
  '.K..KAAK..K.',
  '.K..KAAK..K.',
  '.....AA.....',
  '.....AA.....',
  '....KAAK....',
  '....KKKK....',
];

/** Varianti estetiche: ogni agente ha un dettaglio distinto. */
export function agentMatrix(variant = 'antenna', state = 'idle') {
  const rows = AGENT_BASE.map((row) => row.split(''));
  if (variant === 'visor') {
    rows[3] = '..KWWWWWWK..';
    rows[4] = '..KWWWWWWK..';
  }
  if (state === 'listening') {
    // Si gira verso l'utente: gli occhi scorrono a destra.
    for (const index of [3, 4]) {
      const row = rows[index];
      row[3] = '.';
      row[4] = 'A';
      row[5] = 'W';
      row[6] = 'A';
      row[7] = 'W';
      row[8] = '.';
    }
  }
  if (state === 'alert') {
    rows[2] = '..KAEAAAAK..';
  }
  return rows.map((row) => row.join(''));
}

// Font 3x5 pixel (maiuscole, cifre, simboli base).
const FONT = {
  A: '.#./#.#/###/#.#/#.#',
  B: '##./#.#/##./#.#/##.',
  C: '.##/#../#../#../.##',
  D: '##./#.#/#.#/#.#/##.',
  E: '###/#../##./#../###',
  F: '###/#../##./#../#..',
  G: '.##/#../#.#/#.#/.##',
  H: '#.#/#.#/###/#.#/#.#',
  I: '###/.#./.#./.#./###',
  J: '..#/..#/..#/#.#/.#.',
  K: '#.#/#.#/##./#.#/#.#',
  L: '#../#../#../#../###',
  M: '#.#/###/###/#.#/#.#',
  N: '#.#/###/###/###/#.#',
  O: '.#./#.#/#.#/#.#/.#.',
  P: '##./#.#/##./#../#..',
  Q: '.#./#.#/#.#/##./.##',
  R: '##./#.#/##./#.#/#.#',
  S: '.##/#../.#./..#/##.',
  T: '###/.#./.#./.#./.#.',
  U: '#.#/#.#/#.#/#.#/.#.',
  V: '#.#/#.#/#.#/.#./.#.',
  W: '#.#/#.#/###/###/#.#',
  X: '#.#/#.#/.#./#.#/#.#',
  Y: '#.#/#.#/.#./.#./.#.',
  Z: '###/..#/.#./#../###',
  0: '###/#.#/#.#/#.#/###',
  1: '.#./##./.#./.#./###',
  2: '##./..#/.#./#../###',
  3: '##./..#/.#./..#/##.',
  4: '#.#/#.#/###/..#/..#',
  5: '###/#../##./..#/##.',
  6: '.##/#../###/#.#/###',
  7: '###/..#/..#/.#./.#.',
  8: '.#./#.#/.#./#.#/.#.',
  9: '###/#.#/###/..#/##.',
  '-': '.../.../###/.../...',
  '.': '.../.../.../.../.#.',
  '_': '.../.../.../.../###',
  '!': '.#./.#./.#./.../.#.',
  '?': '.#./#.#/..#/.../.#.',
  ':': '.../.#./.../.#./...',
  '/': '..#/..#/.#./#../#..',
  ' ': '.../.../.../.../...',
};

export function drawMatrix(ctx, matrix, x, y, { scale = 1, colors = CHAR_COLORS } = {}) {
  matrix.forEach((row, rowIndex) => {
    row.split('').forEach((char, colIndex) => {
      const color = colors[char];
      if (!color) return;
      ctx.fillStyle = color;
      ctx.fillRect(x + colIndex * scale, y + rowIndex * scale, scale, scale);
    });
  });
}

export function drawText(ctx, text, x, y, color = PALETTE.grayLight, scale = 1) {
  let cursor = x;
  for (const char of String(text).toUpperCase()) {
    const glyph = FONT[char] || FONT[' '];
    ctx.fillStyle = color;
    glyph.split('/').forEach((row, rowIndex) => {
      row.split('').forEach((cell, colIndex) => {
        if (cell === '#') ctx.fillRect(cursor + colIndex * scale, y + rowIndex * scale, scale, scale);
      });
    });
    cursor += 4 * scale;
  }
  return cursor;
}

export function textWidth(text, scale = 1) {
  return String(text).length * 4 * scale;
}
