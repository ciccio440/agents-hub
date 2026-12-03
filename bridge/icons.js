import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ICONS_DIR = path.join(ROOT, 'public', 'icons');

const BG = [0x00, 0x00, 0x00, 0xff];
const COLORS = {
  '.': null,
  // Stile Nothing: guscio bianco, contorni grigi, occhi LED rossi.
  K: [0x3a, 0x3a, 0x3a, 0xff],
  A: [0xe6, 0xe6, 0xe6, 0xff],
  W: [0xd7, 0x19, 0x21, 0xff],
};

// Robot 16x16, disegnato nel codice: nessun asset esterno.
const ROBOT = [
  '.......KK.......',
  '.......AA.......',
  '....KKKKKKKK....',
  '...KAAAAAAAAK...',
  '...KAWAAAAWAK...',
  '...KAWAAAAWAK...',
  '...KAAAAAAAAK...',
  '....KKKKKKKK....',
  '..KKKAAAAAKKK...',
  '..KAAAAAAAAAK...',
  '..KAAWAAAAWAK...',
  '..KKKAAAAAKKK...',
  '...KKKAAAKKK....',
  '...KKKAAAKKK....',
  '....KKKKKK......',
  '................',
];

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let crc = -1;
  for (let i = 0; i < buffer.length; i += 1) crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function renderIcon(size, scale) {
  const rgba = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i += 1) {
    rgba[i * 4] = BG[0];
    rgba[i * 4 + 1] = BG[1];
    rgba[i * 4 + 2] = BG[2];
    rgba[i * 4 + 3] = BG[3];
  }
  const art = scale * 16;
  const offset = Math.floor((size - art) / 2);
  for (let y = 0; y < art; y += 1) {
    for (let x = 0; x < art; x += 1) {
      const color = COLORS[ROBOT[Math.floor(y / scale)][Math.floor(x / scale)]];
      if (!color) continue;
      const px = offset + x;
      const py = offset + y;
      if (px < 0 || py < 0 || px >= size || py >= size) continue;
      const index = (py * size + px) * 4;
      rgba[index] = color[0];
      rgba[index + 1] = color[1];
      rgba[index + 2] = color[2];
      rgba[index + 3] = color[3];
    }
  }
  return encodePng(size, size, rgba);
}

const TARGETS = [
  { file: 'icon-192.png', size: 192, scale: 11 },
  { file: 'icon-512.png', size: 512, scale: 30 },
  { file: 'icon-180.png', size: 180, scale: 10 },
];

/** Genera le icone PNG nel codice: nessun binario nel repo. */
export function ensureIcons({ force = false } = {}) {
  fs.mkdirSync(ICONS_DIR, { recursive: true });
  for (const target of TARGETS) {
    const file = path.join(ICONS_DIR, target.file);
    if (!force && fs.existsSync(file)) continue;
    fs.writeFileSync(file, renderIcon(target.size, target.scale));
  }
  return ICONS_DIR;
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}`) {
  ensureIcons({ force: true });
  console.log(`icone generate in ${ICONS_DIR}`);
}
