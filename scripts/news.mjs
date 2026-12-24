// News evidence: which fires does the press report as bushfires? Source: GDELT Global Knowledge Graph (gdeltproject.org),
// which publishes one file of English and one of machine-translated news every 15 minutes. Each article comes with the
// coordinates of the places it mentions and the position in the text of places and of words such as "bushfire".
import zlib from 'node:zlib';
import { km } from './scan-core.mjs';
const BASE = 'https://data.gdeltproject.org/gdeltv2/', STEP = 15 * 6e4, DAY = 864e5, KEEP = 30 * DAY, BACK = 24 * DAY;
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
    const p = new Map();
    for (const s of q[10].split(';')) {
      const w = s.split('#'); if ((w[0] !== '3' && w[0] !== '4') || /\(General\)/.test(w[1])) continue;               // towns and places only, no states or countries
      const gap = Math.min(...at.map(a => Math.abs(a - w[8]))), k = w[5] + w[6], was = p.get(k);
      if (gap <= NEAR && !(was && was[2] <= gap)) p.set(k, [+(+w[5]).toFixed(2), +(+w[6]).toFixed(2), gap]);
    }
    const title = plain((q[26].match(/<PAGE_TITLE>(.*?)<\/PAGE_TITLE>/) || [])[1] || '').replace(/\s\|\s[^|]{2,40}$/, '').slice(0, 140);
    if (p.size && title && /^https?:\/\//.test(q[4])) out.push(copy({ t: title, u: q[4], s: q[3], d: q[1].replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d).*/, '$1-$2-$3T$4:$5Z'), p: [...p.values()] }));
  }
  return out;
}
// Adds everything published since the last scan; the first run reads back 24 days
export async function updateNews(store, { get, log }, now = Date.now()) {
  if (!store || !store.from) store = null;
  const end = Math.floor((now - 30 * 6e4) / STEP) * STEP, start = end - BACK, jobs = [], have = store ? [Date.parse(store.from), Date.parse(store.upTo)] : [Infinity, -Infinity];
  for (let t = start; t <= end; t += STEP) if (t < have[0] || t > have[1]) for (const kind of ['', '.translation']) jobs.push(new Date(t).toISOString().replace(/[-:T]/g, '').slice(0, 14) + kind + '.gkg.csv.zip');
  const found = []; let missing = 0, k = 0;
  await Promise.all(Array.from({ length: 8 }, async () => { while (k < jobs.length) { const j = jobs[k++]; try { found.push(...stories(unzipFirst(await get(BASE + j, { as: 'bytes', tries: 2, timeout: 60e3 })).toString('utf8'))); } catch { missing++; } } }));
  if (jobs.length && missing > jobs.length * 0.6) throw Error(missing + ' of ' + jobs.length + ' files failed');       // try the same period again next time
  const seen = new Set(), all = [...(store ? store.stories : []), ...found].filter(s => Date.parse(s.d) > now - KEEP && !seen.has(s.u) && seen.add(s.u));
  log('news', jobs.length - missing, 'files read,', found.length, 'new and', all.length, 'recent bushfire stories');
  return { from: new Date(Math.min(start, have[0])).toISOString(), upTo: new Date(end).toISOString(), stories: all };
}
// Stories that place a bushfire within about 50 km of this fire since it started. Copies of one agency text count once.
// The headlines shown first are those that name a fire and place it closest.
const HEAD = /fire|blaze|burn|incend|incênd|feu|fogo|queimad|brand|kebakaran|karhutla|yangın|пожар|огон|火|حريق|حرائق/i;
export function evidence(f, list, ha, since) {
  const reach = 50 + 2 * Math.sqrt(ha / 100 / Math.PI), from = Date.parse(since) - 3 * DAY, by = new Map(); let near = 9999;
  for (const s of list) {
    if (Date.parse(s.d) < from) continue;
    const far = Math.min(...s.p.map(p => { const d = Math.abs(p[0] - f.lat) < 2 ? km(f.lat, f.lon, p[0], p[1]) : 9999; if (d <= reach) near = Math.min(near, d); return d <= reach ? d + (p[2] || 0) / 5 : 9999; })); if (far === 9999) continue;
    const k = s.t.toLowerCase().replace(/\s[|–-]\s[^|–-]*$/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 60), v = by.get(k), order = (HEAD.test(s.t) ? 0 : 1000) + far;
    if (v) { v.sites.add(s.s); if (order < v.order) Object.assign(v, { s, order }); } else by.set(k, { s, order, sites: new Set([s.s]) });
  }
  if (!by.size) return null;
  const top = [...by.values()].sort((a, b) => a.order - b.order);
  return { n: by.size, near: Math.round(near), sites: new Set(top.flatMap(v => [...v.sites])).size, top: top.slice(0, 4).map(v => ({ t: v.s.t, u: v.s.u, s: v.s.s, d: v.s.d.slice(0, 10) })) };
}
