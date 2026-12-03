// Font a matrice di punti 5x7 (stile Nothing) e icone, disegnati nel codice come
// SVG di cerchi: nessun file di font. Ogni glifo e' una lista di 7 righe; la
// larghezza e' quella della riga (punteggiatura stretta).

const GLYPHS = {
  A: '.###./#...#/#...#/#####/#...#/#...#/#...#',
  B: '####./#...#/#...#/####./#...#/#...#/####.',
  C: '.###./#...#/#..../#..../#..../#...#/.###.',
  D: '####./#...#/#...#/#...#/#...#/#...#/####.',
  E: '#####/#..../#..../####./#..../#..../#####',
  F: '#####/#..../#..../####./#..../#..../#....',
  G: '.###./#...#/#..../#.###/#...#/#...#/.####',
  H: '#...#/#...#/#...#/#####/#...#/#...#/#...#',
  I: '.###./..#../..#../..#../..#../..#../.###.',
  J: '..###/...#./...#./...#./...#./#..#./.##..',
  K: '#...#/#..#./#.#../##.../#.#../#..#./#...#',
  L: '#..../#..../#..../#..../#..../#..../#####',
  M: '#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#',
  N: '#...#/#...#/##..#/#.#.#/#..##/#...#/#...#',
  O: '.###./#...#/#...#/#...#/#...#/#...#/.###.',
  P: '####./#...#/#...#/####./#..../#..../#....',
  Q: '.###./#...#/#...#/#...#/#.#.#/#..#./.##.#',
  R: '####./#...#/#...#/####./#.#../#..#./#...#',
  S: '.####/#..../#..../.###./....#/....#/####.',
  T: '#####/..#../..#../..#../..#../..#../..#..',
  U: '#...#/#...#/#...#/#...#/#...#/#...#/.###.',
  V: '#...#/#...#/#...#/#...#/#...#/.#.#./..#..',
  W: '#...#/#...#/#...#/#.#.#/#.#.#/#.#.#/.#.#.',
  X: '#...#/#...#/.#.#./..#../.#.#./#...#/#...#',
  Y: '#...#/#...#/.#.#./..#../..#../..#../..#..',
  Z: '#####/....#/...#./..#../.#.../#..../#####',
  0: '.###./#...#/#..##/#.#.#/##..#/#...#/.###.',
  1: '..#../.##../..#../..#../..#../..#../.###.',
  2: '.###./#...#/....#/...#./..#../.#.../#####',
  3: '#####/...#./..#../...#./....#/#...#/.###.',
  4: '...#./..##./.#.#./#..#./#####/...#./...#.',
  5: '#####/#..../####./....#/....#/#...#/.###.',
  6: '..##./.#.../#..../####./#...#/#...#/.###.',
  7: '#####/....#/...#./..#../.#.../.#.../.#...',
  8: '.###./#...#/#...#/.###./#...#/#...#/.###.',
  9: '.###./#...#/#...#/.####/....#/...#./.##..',
  ' ': '.../.../.../.../.../.../...',
  ':': './././#/./#/.',
  '.': '././././././#',
  ',': '../../../../../.#/#.',
  '!': '#/#/#/#/#/./#',
  "'": '#/#/././././.',
  '-': '.../.../.../###/.../.../...',
  '+': '...../..#../..#../#####/..#../..#../.....',
  '/': '....#/...#./...#./..#../.#.../.#.../#....',
  '?': '.###./#...#/....#/...#./..#../...../..#..',
};

// Icone 5x7 sulla stessa griglia del font.
const ICONS = {
  bell: '..#../.###./.#.#./.#.#./#...#/#####/..#..',
  list: '#####/...../#####/...../#####/...../#####',
  power: '..#../#.#.#/#.#.#/#...#/#...#/#...#/.###.',
  plus: GLYPHS['+'],
  expand: '##.##/#...#/...../...../...../#...#/##.##',
  shrink: '...../...../#...#/.#.#./..#../...../.....',
  close: '...../#...#/.#.#./..#../.#.#./#...#/.....',
  send: '..#../.###./#.#.#/..#../..#../..#../..#..',
  mic: '.###./.###./#.#.#/#.#.#/.###./..#../.###.',
  chat: '.###./#...#/#...#/#...#/.###./.#.../#....', // fumetto con la coda
};

const SVG = 'http://www.w3.org/2000/svg';
const ACCENTS = { À: 'A', È: 'E', É: 'E', Ì: 'I', Ò: 'O', Ù: 'U' };

function rowsFor(char) {
  return (GLYPHS[ACCENTS[char] || char] || GLYPHS[' ']).split('/');
}

/**
 * Disegna righe di punti. `grid` aggiunge i punti spenti (pannello LED):
 * si usa solo per il titolo grande, e' l'elemento distintivo.
 */
function matrixSvg(glyphs, { pitch = 4, grid = false, label = '' } = {}) {
  const r = pitch * 0.42;
  let width = 0;
  const lit = [];
  const off = [];
  glyphs.forEach((rows, index) => {
    const cols = rows[0].length;
    rows.forEach((row, y) => {
      for (let x = 0; x < cols; x += 1) (row[x] === '#' ? lit : off).push([width + x, y]);
    });
    width += cols + (index < glyphs.length - 1 ? 1 : 0);
    if (grid && index < glyphs.length - 1) for (let y = 0; y < 7; y += 1) off.push([width - 1, y]);
  });

  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width * pitch} ${7 * pitch}`);
  svg.setAttribute('width', width * pitch);
  svg.setAttribute('height', 7 * pitch);
  if (label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
  } else {
    svg.setAttribute('aria-hidden', 'true');
  }
  const dot = ([x, y], cls) => {
    const circle = document.createElementNS(SVG, 'circle');
    circle.setAttribute('cx', (x + 0.5) * pitch);
    circle.setAttribute('cy', (y + 0.5) * pitch);
    circle.setAttribute('r', r);
    if (cls) circle.setAttribute('class', cls);
    svg.appendChild(circle);
  };
  if (grid) off.forEach((point) => dot(point, 'dot-off'));
  lit.forEach((point) => dot(point));
  return svg;
}

export function dotText(text, options = {}) {
  const chars = [...String(text).toUpperCase()];
  return matrixSvg(chars.map(rowsFor), { label: text, ...options });
}

export function dotIcon(name, options = {}) {
  return matrixSvg([ICONS[name].split('/')], options);
}

export function setDots(element, text, options = {}) {
  element.replaceChildren(dotText(text, options));
}

/** Rende gli elementi statici con data-dots="TESTO" o data-icon="nome". */
export function renderDots(root = document) {
  for (const element of root.querySelectorAll('[data-dots]')) {
    setDots(element, element.dataset.dots, {
      pitch: Number(element.dataset.pitch) || 4,
      grid: element.hasAttribute('data-grid'),
    });
  }
  for (const element of root.querySelectorAll('[data-icon]')) {
    element.replaceChildren(dotIcon(element.dataset.icon, { pitch: Number(element.dataset.pitch) || 3 }));
  }
}
