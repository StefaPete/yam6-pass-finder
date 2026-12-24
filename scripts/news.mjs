// News evidence: which fires does the press report as bushfires? Source: GDELT Global Knowledge Graph (gdeltproject.org),
// which publishes one file of English and one of machine-translated news every 15 minutes. Each article comes with the
// coordinates of the places it mentions and the position in the text of places and of words such as "bushfire".
import zlib from 'node:zlib';
import { km } from './scan-core.mjs';
const BASE = 'https://data.gdeltproject.org/gdeltv2/', STEP = 15 * 6e4, DAY = 864e5, KEEP = 12 * DAY, BACK = 10 * DAY, VERSION = 2;
const FIRE = /NATURAL_DISASTER_(?:BUSH|WILD|FOREST|GRASS|BRUSH|SCRUB|VEGETATION)_?FIRES?,(\d+)/g, NEAR = 250;      // characters between the fire word and the place

export function unzipFirst(b) {              // GDELT zips hold a single file
  let e = b.length - 22; while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw Error('not a zip file');
  const c = b.readUInt32LE(e + 16), from = 30 + b.readUInt16LE(26) + b.readUInt16LE(28), raw = b.subarray(from, from + b.readUInt32LE(c + 20));
  return b.readUInt16LE(8) === 0 ? raw : zlib.inflateRawSync(raw);
}
const plain = s => s.replace(/&#x([0-9a-f]+);?/gi, (m, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);?/g, (m, d) => String.fromCodePoint(+d)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const copy = o => JSON.parse(JSON.stringify(o));      // a piece cut from a string keeps the whole 30 MB file in memory; a copy does not
// One record per article that puts a bushfire next to a named place: { t: title, u: link, s: site, d: time, p: [[lat, lon, characters to the fire word], ...] }
export function stories(text) {
  const out = [];
  for (const line of text.split('\n')) {
    if (!line.includes('FIRE')) continue;
    const q = line.split('\t'); if (q.length < 27) continue;
    const at = [...q[8].matchAll(FIRE)].map(m => +m[1]); if (!at.length) continue;
    // Towns share names: a story about Valencia in Spain can be placed in Venezuela. So a place counts only when it lies in the
    // country that the article names most places in.
    const p = new Map(), spots = q[10].split(';').map(s => s.split('#')), land = new Map();
    for (const w of spots) if (w[2]) (land.get(w[2]) || land.set(w[2], new Set()).get(w[2])).add(w[1]);
    const about = cc => [...land].every(([c, v]) => c === cc || v.size < land.get(cc).size);
    for (const w of spots) {
      if ((w[0] !== '3' && w[0] !== '4') || /\(General\)/.test(w[1]) || !w[2] || !about(w[2])) continue;               // towns and places only, no states or countries
      const gap = Math.min(...at.map(a => Math.abs(a - w[8]))), k = w[5] + w[6], was = p.get(k);
      if (gap <= NEAR && !(was && was[2] <= gap)) p.set(k, [+(+w[5]).toFixed(2), +(+w[6]).toFixed(2), gap]);
    }
    const title = plain((q[26].match(/<PAGE_TITLE>(.*?)<\/PAGE_TITLE>/) || [])[1] || '').replace(/\s\|\s[^|]{2,40}$/, '').slice(0, 140);
    if (p.size && title && /^https?:\/\//.test(q[4])) out.push(copy({ t: title, u: q[4], s: q[3], d: q[1].replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d).*/, '$1-$2-$3T$4:$5Z'), p: [...p.values()] }));
  }
  return out;
}
// Adds everything published since the last scan; the first run reads back 10 days
export async function updateNews(store, { get, log }, now = Date.now()) {
  if (!store || store.v !== VERSION) store = null;
  const end = Math.floor((now - 30 * 6e4) / STEP) * STEP, start = end - BACK, jobs = [], have = store ? [Date.parse(store.from), Date.parse(store.upTo)] : [Infinity, -Infinity];
  for (let t = start; t <= end; t += STEP) if (t < have[0] || t > have[1]) for (const kind of ['', '.translation']) jobs.push(new Date(t).toISOString().replace(/[-:T]/g, '').slice(0, 14) + kind + '.gkg.csv.zip');
  const found = []; let missing = 0, k = 0;
  await Promise.all(Array.from({ length: 8 }, async () => { while (k < jobs.length) { const j = jobs[k++]; try { found.push(...stories(unzipFirst(await get(BASE + j, { as: 'bytes', tries: 2, timeout: 60e3 })).toString('utf8'))); } catch { missing++; } } }));
  if (jobs.length && missing > jobs.length * 0.6) throw Error(missing + ' of ' + jobs.length + ' files failed');       // try the same period again next time
  const seen = new Set(), all = [...(store ? store.stories : []), ...found].filter(s => Date.parse(s.d) > now - KEEP && !seen.has(s.u) && seen.add(s.u));
  log('news', jobs.length - missing, 'files read,', found.length, 'new and', all.length, 'recent bushfire stories');
  return { v: VERSION, from: new Date(Math.min(start, have[0])).toISOString(), upTo: new Date(end).toISOString(), stories: all };
}
// A headline that names a fire, in the main languages of the regions that burn
const HEAD = /(?<!cease|gun|cross|camp)fire(?!d\b|arm|work|wall|place)|blaze|\bburn|inferno|smoke|incend|incênd|fuego|fogo|\bfeux?\b|llamas|chamas|flamme|queima|quema|waldbr|feuer|natuurbr|bosbr|veldbr|skogsbr|brann|пожар|пожеж|огон|požar|požár|pożar|πυρκαγ|φωτι|yangın|kebakaran|karhutla|cháy|ไฟ|ភ្លើង|မီး|山火|林火|野火|大火|火災|火灾|火情|산불|화재|حريق|حرائق|نيران|آتش|डढेल|वणव|दावानल|आग(?:\s|$)|আগুন|שריפ/iu;
// Stories that place a bushfire within about 30 km of this fire (more for very large ones), from the past 10 days and not from
// before it began. Copies of one agency text count once. The closest come first.
export function evidence(f, list, ha, since, now = Date.now()) {
  const reach = 30 + 2 * Math.sqrt(ha / 100 / Math.PI), from = Math.max(Date.parse(since) - 3 * DAY, now - 10 * DAY), by = new Map(); let near = 9999, last = '';
  for (const s of list) {
    if (Date.parse(s.d) < from || !HEAD.test(s.t)) continue;
    let far = 9999; for (const p of s.p) { const d = Math.abs(p[0] - f.lat) < 2 ? km(f.lat, f.lon, p[0], p[1]) : 9999; if (d <= reach) { near = Math.min(near, d); far = Math.min(far, d + (p[2] || 0) / 5); } } if (far === 9999) continue;
    const k = s.t.toLowerCase().replace(/\s[|–-]\s[^|–-]*$/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 60), v = by.get(k); if (s.d > last) last = s.d;
    if (v) { v.sites.add(s.s); if (far < v.far) Object.assign(v, { s, far }); } else by.set(k, { s, far, sites: new Set([s.s]) });
  }
  if (!by.size) return null;
  const top = [...by.values()].sort((a, b) => a.far - b.far);
  return { n: by.size, near: Math.round(near), last: last.slice(0, 10), sites: new Set(top.flatMap(v => [...v.sites])).size, top: top.slice(0, 4).map(v => ({ t: v.s.t, u: v.s.u, s: v.s.s, d: v.s.d.slice(0, 10) })) };
}
