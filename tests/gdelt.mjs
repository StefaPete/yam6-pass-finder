// Builds GDELT-like files for the tests
import zlib from 'node:zlib';
export function zip(text) {
  const d = zlib.deflateRawSync(Buffer.from(text)), n = Buffer.from('x.csv'), h = Buffer.alloc(30), c = Buffer.alloc(46), e = Buffer.alloc(22);
  h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt16LE(n.length, 26);
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt16LE(n.length, 28);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt32LE(30 + n.length + d.length, 16);
  return Buffer.concat([h, n, d, c, n, e]);
}
export const row = (themes, places, title, { url = 'https://www.canberratimes.com.au/story/1/', site = 'canberratimes.com.au', d = '20261222063000' } = {}) => { const q = Array(27).fill(''); q[1] = d; q[3] = site; q[4] = url; q[8] = themes; q[10] = places; q[26] = `<PAGE_TITLE>${title}</PAGE_TITLE>`; return q.join('\t'); };
