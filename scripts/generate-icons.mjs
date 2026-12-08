import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deflateSync } from 'node:zlib';

const OUT_DIR = resolve(process.cwd(), 'public', 'icons');
mkdirSync(OUT_DIR, { recursive: true });

// Minimal pure-Node RGBA PNG encoder using CRC32 + zlib
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter None
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }

  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function renderChessMentorIcon(size, maskable = false) {
  const rgba = Buffer.alloc(size * size * 4);
  const bg = [15, 23, 42, 255]; // #0f172a
  const card = [30, 41, 59, 255]; // #1e293b
  const emerald = [16, 185, 129, 255]; // #10b981
  const gold = [245, 158, 11, 255]; // #f59e0b
  const light = [248, 250, 252, 255]; // #f8fafc

  const pad = maskable ? size * 0.16 : size * 0.08;
  const radius = maskable ? 0 : size * 0.18;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      let color = bg;

      // Rounded inner board frame
      const inBox = x >= pad && x < size - pad && y >= pad && y < size - pad;
      if (inBox) {
        const nx = (x - pad) / (size - 2 * pad);
        const ny = (y - pad) / (size - 2 * pad);
        // 2x2 subtle chessboard quadrant hint + crisp crown/knight silhouette
        const cellX = Math.floor(nx * 4);
        const cellY = Math.floor(ny * 4);
        color = (cellX + cellY) % 2 === 0 ? card : bg;

        // Border ring
        const edgeDist = Math.min(x - pad, size - pad - x, y - pad, size - pad - y);
        if (edgeDist < size * 0.025) {
          color = emerald;
        }

        // Stylized crown / chess king emblem in center
        const cx = nx - 0.5;
        const cy = ny - 0.52;
        const inBase = Math.abs(cx) <= 0.24 && cy >= 0.15 && cy <= 0.24;
        const inBody = Math.abs(cx) <= 0.18 - cy * 0.18 && cy >= -0.06 && cy < 0.15;
        const inCrossV = Math.abs(cx) <= 0.032 && cy >= -0.28 && cy <= -0.08;
        const inCrossH = Math.abs(cx) <= 0.10 && cy >= -0.22 && cy <= -0.155;
        const inCrownJewel = Math.hypot(cx, cy + 0.01) <= 0.045;

        if (inBase || inBody || inCrossV || inCrossH) {
          color = light;
        }
        if (inCrownJewel || (Math.abs(cx) <= 0.24 && cy >= 0.19 && cy <= 0.24)) {
          color = gold;
        }
      }

      // Corner rounding for non-maskable icon
      if (radius > 0) {
        const rx = Math.max(radius - x, x - (size - 1 - radius), 0);
        const ry = Math.max(radius - y, y - (size - 1 - radius), 0);
        if (rx > 0 && ry > 0 && Math.hypot(rx, ry) > radius) {
          color = [0, 0, 0, 0];
        }
      }

      rgba[idx] = color[0];
      rgba[idx + 1] = color[1];
      rgba[idx + 2] = color[2];
      rgba[idx + 3] = color[3];
    }
  }
  return encodePng(size, size, rgba);
}

writeFileSync(resolve(OUT_DIR, 'icon-192.png'), renderChessMentorIcon(192, false));
writeFileSync(resolve(OUT_DIR, 'icon-512.png'), renderChessMentorIcon(512, false));
writeFileSync(resolve(OUT_DIR, 'icon-maskable-512.png'), renderChessMentorIcon(512, true));

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <rect width="128" height="128" rx="24" fill="#0f172a"/>
  <rect x="12" y="12" width="104" height="104" rx="16" fill="#1e293b" stroke="#10b981" stroke-width="4"/>
  <rect x="59" y="28" width="10" height="24" rx="2" fill="#f8fafc"/>
  <rect x="52" y="35" width="24" height="9" rx="2" fill="#f8fafc"/>
  <path d="M40 84 L44 54 L64 48 L84 54 L88 84 Z" fill="#f8fafc"/>
  <rect x="34" y="86" width="60" height="10" rx="3" fill="#f59e0b"/>
  <circle cx="64" cy="67" r="6" fill="#f59e0b"/>
</svg>\n`;
writeFileSync(resolve(OUT_DIR, 'icon.svg'), svg, 'utf8');
console.log('[prepare:icons] Generated icon-192.png, icon-512.png, icon-maskable-512.png, and icon.svg.');
