// Generates deterministic PWA PNG icons into public/icons/.
// Pure Node implementation: zlib deflate + manually built PNG chunks, no dependencies.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    let c = (crc ^ buf[i]) & 0xff;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crcBuf]);
}

function encodePng(size, px) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  const stride = 1 + size * 4;
  const raw = Buffer.alloc(size * stride);
  for (let y = 0; y < size; y += 1) {
    raw[y * stride] = 0; // filter: none
    px.copy(raw, y * stride + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

const lerp = (a, b, t) => a + (b - a) * t;
function mix(c1, c2, t) {
  return [0, 1, 2].map((i) => Math.round(lerp(c1[i], c2[i], t)));
}

// Dark shell + cyan-to-indigo orb + soft ring, matching the app's #090d18 theme.
function draw(size, { maskable = false } = {}) {
  const px = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const ringR = 0.30 * size;
  const ringW = Math.max(2.5, size * 0.009);
  const orbR = (maskable ? 0.26 : 0.215) * size;
  const hiX = cx - 0.06 * size;
  const hiY = cy - 0.08 * size;
  const HI = [224, 242, 254];
  const MID = [56, 189, 248];
  const EDGE = [99, 102, 241];
  const BG = [10, 14, 26];

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let color = BG;
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = Math.hypot(dx, dy);
      const dOrb = Math.hypot(x + 0.5 - hiX, y + 0.5 - hiY);
      if (dOrb <= orbR) {
        const t = dOrb / orbR;
        color = t < 0.55 ? mix(HI, MID, t / 0.55) : mix(MID, EDGE, (t - 0.55) / 0.45);
      } else if (Math.abs(d - ringR) <= ringW / 2 && (!maskable || d < size * 0.36)) {
        color = [147, 197, 253];
      }
      const o = (y * size + x) * 4;
      px[o] = color[0];
      px[o + 1] = color[1];
      px[o + 2] = color[2];
      px[o + 3] = 255;
    }
  }
  return encodePng(size, px);
}

// filename, size, maskable — all geometry is size-relative, so one draw covers every variant.
const VARIANTS = Object.freeze([
  ['favicon-32.png', 32, false],
  ['apple-touch-icon.png', 180, false],
  ['icon-192.png', 192, false],
  ['icon-512.png', 512, false],
  ['icon-192-maskable.png', 192, true],
  ['icon-maskable-512.png', 512, true]
]);

const outDir = resolve(projectRoot, 'public', 'icons');
mkdirSync(outDir, { recursive: true });
for (const [name, size, maskable] of VARIANTS) {
  writeFileSync(resolve(outDir, name), draw(size, { maskable }));
}
console.log(`Generated ${VARIANTS.length} PWA icons in public/icons/.`);
