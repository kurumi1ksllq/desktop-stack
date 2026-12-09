/**
 * 极简 PNG 编解码（8bit RGB/RGBA），零依赖。
 * 只服务 scripts/shot.mjs 与 scripts/check-render.mjs —— 不做通用图像处理。
 */
import { inflateSync, deflateSync } from 'node:zlib';

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

const crc32 = (buf) => {
  let c = -1;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};

const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typed = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typed));
  return Buffer.concat([len, typed, crc]);
};

export function decodePNG(buf) {
  let pos = 8, w = 0, h = 0, bitDepth = 0, colorType = 0, interlace = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  // 交错图如果按逐行解码，会得到一份乱码网格而且不报错 —— 指纹会莫名其妙地红。
  // 宁可直接说清楚不支持。
  if (interlace !== 0) {
    throw new Error(`不支持交错 PNG（IHDR interlace=${interlace}）；基准图请用非交错图重存一次`);
  }
  const bpp = { 0: 1, 2: 3, 4: 2, 6: 4 }[colorType];
  if (!bpp) {
    throw new Error(`不支持的 PNG colorType=${colorType}` +
      (colorType === 3 ? '（调色板 PNG，多半被 pngquant 之类优化过；请重存为 8bit RGB/RGBA）' : ''));
  }
  if (bitDepth !== 8) {
    throw new Error(`不支持的 PNG bitDepth=${bitDepth}（只支持 8）`);
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const out = Buffer.alloc(h * stride);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride);
    const cur = Buffer.alloc(stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let v = line[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[x] = v & 255;
    }
    cur.copy(out, y * stride);
    prev = cur;
  }
  return { w, h, bpp, data: out };
}

export function encodePNG(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = w * 4;
  const raw = Buffer.alloc(h * (stride + 1));
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const toLinear = (c) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

/** 单像素的 WCAG 相对亮度 */
export function relLuma(img, x, y) {
  const i = (y * img.w + x) * img.bpp;
  return 0.2126 * toLinear(img.data[i]) + 0.7152 * toLinear(img.data[i + 1]) + 0.0722 * toLinear(img.data[i + 2]);
}

/**
 * 把整图压成 cols×rows 的平均亮度网格。
 * 这是跨平台可比的“结构指纹”：抗字体抗锯齿差异，但对主题/配色/布局变化敏感。
 */
export function lumaGrid(img, cols = 40, rows = 21) {
  const grid = new Float64Array(cols * rows);
  const counts = new Uint32Array(cols * rows);
  for (let y = 0; y < img.h; y++) {
    const gy = Math.min(rows - 1, Math.floor((y * rows) / img.h));
    for (let x = 0; x < img.w; x++) {
      const gx = Math.min(cols - 1, Math.floor((x * cols) / img.w));
      grid[gy * cols + gx] += relLuma(img, x, y);
      counts[gy * cols + gx]++;
    }
  }
  for (let i = 0; i < grid.length; i++) grid[i] /= counts[i] || 1;
  return { grid, cols, rows };
}

/** 两个指纹的差异：平均绝对差 + 显著变化格占比 */
export function gridDiff(a, b, cellThreshold = 0.12) {
  if (a.cols !== b.cols || a.rows !== b.rows) throw new Error('指纹尺寸不一致');
  let sum = 0, changed = 0, max = 0, maxIdx = 0;
  for (let i = 0; i < a.grid.length; i++) {
    const d = Math.abs(a.grid[i] - b.grid[i]);
    sum += d;
    if (d > cellThreshold) changed++;
    if (d > max) { max = d; maxIdx = i; }
  }
  const n = a.grid.length;
  return {
    meanAbsL: sum / n,
    changedRatio: changed / n,
    maxAbsL: max,
    maxCell: { col: maxIdx % a.cols, row: Math.floor(maxIdx / a.cols) },
  };
}
