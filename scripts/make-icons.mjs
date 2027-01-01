// Generates the app icons (PNG, pure Node: no rasteriser needed) and the SVG
// favicon. Original mark: an "L" (for Lekka, "ledger") with a coin beside it.
// Run: node scripts/make-icons.mjs [red]   (outputs are committed in public/)
// 'red' makes the red icon the app's own. It is the owner's second choice, shown
// in About in light mode (icon-red.svg, decisions #36).
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

// Background: a slight vertical gradient around Graphite's dark tile (#2d3235).
const GROUNDS = {
  graphite: [[0x43, 0x49, 0x4d], [0x23, 0x28, 0x2a]],
  red: [[0xde, 0x50, 0x54], [0xbd, 0x34, 0x38]],
};
const ground = process.argv[2] ?? 'graphite';
if (!(ground in GROUNDS)) throw new Error(`unknown icon: ${ground}`);
const [BG_TOP, BG_BOTTOM] = GROUNDS[ground];
const INK = [0xff, 0xff, 0xff];
const GOLD = [0xff, 0xc9, 0x4a];

/** Background colour at height t (0 top, 1 bottom) of the full-bleed square. */
function bg(t) {
  return BG_TOP.map((c, i) => c + (BG_BOTTOM[i] - c) * t);
}

// Shapes in a 100-unit square. rr = rounded rect, c = circle. The L is 16
// thick with round ends. Its arms are equal and the coin is on the diagonal, so
// the mark is symmetric and centred (owner, 2026-12-25). Shapes do not overlap
// in different colours.
const SHAPES = [
  { t: 'rr', x: 24, y: 24, w: 16, h: 52, r: 8, color: INK },
  { t: 'rr', x: 24, y: 60, w: 52, h: 16, r: 8, color: INK },
  { t: 'c', cx: 64, cy: 36, r: 12, color: GOLD },
];

function inside(s, x, y) {
  if (s.t === 'c') return (x - s.cx) ** 2 + (y - s.cy) ** 2 <= s.r ** 2;
  const cx = Math.min(Math.max(x, s.x + s.r), s.x + s.w - s.r);
  const cy = Math.min(Math.max(y, s.y + s.r), s.y + s.h - s.r);
  return x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h && (x - cx) ** 2 + (y - cy) ** 2 <= s.r ** 2;
}

function render(size, scale) {
  const SS = 4;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let py = 0; py < size; py++) {
    raw[py * (size * 4 + 1)] = 0;
    for (let px = 0; px < size; px++) {
      let cov = 0;
      let fg = INK;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const ux = ((px + (sx + 0.5) / SS) / size) * 100;
          const uy = ((py + (sy + 0.5) / SS) / size) * 100;
          const x = (ux - 50) / scale + 50;
          const y = (uy - 50) / scale + 50;
          const hit = SHAPES.find((s) => inside(s, x, y));
          if (hit) {
            cov++;
            fg = hit.color;
          }
        }
      }
      const a = cov / (SS * SS);
      const o = py * (size * 4 + 1) + 1 + px * 4;
      const back = bg((py + 0.5) / size);
      for (let i = 0; i < 3; i++) raw[o + i] = Math.round(back[i] * (1 - a) + fg[i] * a);
      raw[o + 3] = 255;
    }
  }
  return raw;
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, scale) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(render(size, scale), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/icon-192.png', png(192, 1));
writeFileSync('public/icons/icon-512.png', png(512, 1));
writeFileSync('public/icons/icon-maskable-512.png', png(512, 0.78)); // inside the 80% safe zone
writeFileSync('public/icons/apple-touch-icon.png', png(180, 1));

// The favicon draws the same mark: the L as one round stroke, and the coin.
const hex = (rgb) => `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
const svg = ([top, bottom]) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="lk-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${hex(top)}"/><stop offset="1" stop-color="${hex(bottom)}"/></linearGradient></defs><rect width="100" height="100" rx="22" fill="url(#lk-bg)"/><path d="M32 32v36H68" fill="none" stroke="#fff" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/><circle cx="64" cy="36" r="12" fill="#ffc94a"/></svg>\n`;
writeFileSync('public/icons/icon.svg', svg(GROUNDS[ground]));
writeFileSync('public/icons/icon-red.svg', svg(GROUNDS.red));
console.log('icons written');
