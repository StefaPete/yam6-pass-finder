// Reads the small land-cover pictures: enough of PNG for 8-bit palette, RGB and RGBA without interlacing.
import zlib from 'node:zlib';
export function readPng(b) {
  let i = 8, w = 0, h = 0, type = 0, pal = null, alpha = null; const data = [];
  while (i < b.length) {
    const n = b.readUInt32BE(i), k = b.toString('latin1', i + 4, i + 8), d = b.subarray(i + 8, i + 8 + n); i += 12 + n;
    if (k === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); type = d[9]; if (d[12]) throw Error('interlaced PNG'); var depth = d[8]; }
    if (k === 'PLTE') pal = d; if (k === 'tRNS') alpha = d; if (k === 'IDAT') data.push(d); if (k === 'IEND') break;
  }
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type], raw = zlib.inflateSync(Buffer.concat(data)), bits = ch * depth, bpp = Math.max(1, bits >> 3), row = Math.ceil(w * bits / 8), out = [];
  let prev = Buffer.alloc(row);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)], cur = Buffer.from(raw.subarray(y * (row + 1) + 1, (y + 1) * (row + 1)));
    for (let x = 0; x < row; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0, u = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let add = 0; if (f === 1) add = a; else if (f === 2) add = u; else if (f === 3) add = (a + u) >> 1; else if (f === 4) { const p = a + u - c, pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c); add = pa <= pb && pa <= pc ? a : pb <= pc ? u : c; }
      cur[x] = (cur[x] + add) & 255;
    }
    for (let x = 0; x < w; x++) {
      if (type === 3) { const v = (cur[(x * depth) >> 3] >> (8 - depth - (x * depth) % 8)) & ((1 << depth) - 1); out.push(alpha && v < alpha.length && alpha[v] < 10 ? null : [pal[v * 3], pal[v * 3 + 1], pal[v * 3 + 2]].join()); }
      else if (type === 6) out.push(cur[x * 4 + 3] < 10 ? null : [cur[x * 4], cur[x * 4 + 1], cur[x * 4 + 2]].join());
      else if (type === 2) out.push([cur[x * 3], cur[x * 3 + 1], cur[x * 3 + 2]].join());
      else throw Error('PNG type ' + type);
    }
    prev = cur;
  }
  return out;
}
