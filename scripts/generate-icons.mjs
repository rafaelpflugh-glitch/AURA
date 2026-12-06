import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function makeCrcTable() {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
}

const CRC_TABLE = makeCrcTable();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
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

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function blendPixel(buf, idx, r, g, b, alpha) {
  const a = Math.max(0, Math.min(1, alpha));
  const inv = 1 - a;
  buf[idx] = Math.round(buf[idx] * inv + r * a);
  buf[idx + 1] = Math.round(buf[idx + 1] * inv + g * a);
  buf[idx + 2] = Math.round(buf[idx + 2] * inv + b * a);
  buf[idx + 3] = 255;
}

function renderAuraIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const half = size / 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      // Background #090B10 with subtle radial glow
      const nx = (x - half) / half;
      const ny = (y - half) / half;
      const dist = Math.hypot(nx, ny);
      const tGrad = Math.max(0, Math.min(1, (x + y) / (2 * size)));

      // Gradient Indigo (#6366F1 = 99,102,241) -> Cyan (#22D3EE = 34,211,238) -> Emerald (#10B981 = 16,185,129)
      let gr, gg, gb;
      if (tGrad < 0.5) {
        const k = tGrad * 2;
        gr = lerp(99, 34, k);
        gg = lerp(102, 211, k);
        gb = lerp(241, 238, k);
      } else {
        const k = (tGrad - 0.5) * 2;
        gr = lerp(34, 16, k);
        gg = lerp(211, 185, k);
        gb = lerp(238, 129, k);
      }

      // Base obsidian
      buf[idx] = 9;
      buf[idx + 1] = 11;
      buf[idx + 2] = 16;
      buf[idx + 3] = 255;

      // Soft inner aura glow
      if (dist < 0.65) {
        const glowAlpha = (1 - dist / 0.65) * 0.2;
        blendPixel(buf, idx, gr, gg, gb, glowAlpha);
      }

      // Subtle rounded border
      const margin = size * 0.04;
      const radius = size * 0.21;
      const cx = Math.max(margin + radius, Math.min(size - margin - radius, x));
      const cy = Math.max(margin + radius, Math.min(size - margin - radius, y));
      const boxDist = Math.hypot(x - cx, y - cy) - radius;
      if (Math.abs(boxDist) < size * 0.01) {
        blendPixel(buf, idx, gr, gg, gb, 0.35);
      }

      // Outer gradient ring
      const ringRadius = 0.56;
      const ringThickness = 0.085;
      const ringEdge = Math.abs(dist - ringRadius);
      if (ringEdge < ringThickness / 2 + 0.015) {
        const aa = Math.max(0, Math.min(1, (ringThickness / 2 + 0.015 - ringEdge) / 0.015));
        blendPixel(buf, idx, gr, gg, gb, aa);
      }

      // Center 4-point star (superellipse / diamond star)
      const sx = Math.abs(nx) / 0.33;
      const sy = Math.abs(ny) / 0.33;
      const starDist = Math.pow(sx, 0.58) + Math.pow(sy, 0.58);
      if (starDist < 1.04) {
        const aa = Math.max(0, Math.min(1, (1.04 - starDist) / 0.06));
        blendPixel(buf, idx, gr, gg, gb, aa);
      }
    }
  }

  return encodePng(size, size, buf);
}

const publicDir = path.resolve(process.cwd(), 'public');
fs.mkdirSync(publicDir, { recursive: true });

for (const size of [192, 512]) {
  const png = renderAuraIcon(size);
  const outPath = path.join(publicDir, `icon-${size}.png`);
  fs.writeFileSync(outPath, png);
  console.log(`✅ Generated ${outPath} (${png.length} bytes)`);
}
