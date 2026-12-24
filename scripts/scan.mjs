// Builds data/fires.json: active fires YAM-6 can image in the coming week, with everything the page needs to rank them.
// Run by .github/workflows/scan.yml several times a day. No keys or accounts needed: every source is public.
// Only the hotspots are essential. If any other source is down, its fields are left out and the rest carries on.
import fs from 'node:fs/promises';
import { buildList } from './pipeline.mjs';
import { landUrl } from './landcover.mjs';
import { readPng } from './png.mjs';
import { updateNews } from './news.mjs';

const root = new URL('../', import.meta.url), HOUR = 36e5;
const UA = 'yam6-pass-finder/1.0 (+https://github.com/StefaPete/yam6-pass-finder)';
const wait = ms => new Promise(r => setTimeout(r, process.env.FAST ? 0 : ms)), log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const readJson = async (p, other) => { try { return JSON.parse(await fs.readFile(new URL(p, root), 'utf8')); } catch { return other; } };

export async function get(url, { as = 'json', tries = 3, timeout = 90e3, ...o } = {}) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { ...o, headers: { 'User-Agent': UA, ...o.headers }, signal: AbortSignal.timeout(timeout) });
      if (!r.ok) throw Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 160).replace(/\s+/g, ' '));
      return as === 'json' ? await r.json() : as === 'text' ? await r.text() : Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (i >= tries) throw Error(url.slice(0, 90) + ': ' + (e.message || e));
      await wait(4000 * i * i);
    }
  }
}
const attempt = async (name, fn, other) => { try { const r = await fn(); log('ok  ', name); return r; } catch (e) { log('SKIP', name, '-', String(e.message || e).slice(0, 200)); return other; } };

// Hotspots: the last 7 days from each working VIIRS sensor (NASA FIRMS)
async function hotspots() {
  const base = 'https://firms.modaps.eosdis.nasa.gov/data/active_fire/', rows = [], used = [];
  for (const [name, path] of [['NOAA-21', 'noaa-21-viirs-c2/csv/J2_VIIRS_C2_Global_7d.csv'], ['NOAA-20', 'noaa-20-viirs-c2/csv/J1_VIIRS_C2_Global_7d.csv'], ['S-NPP', 'suomi-npp-viirs-c2/csv/SUOMI_VIIRS_C2_Global_7d.csv']]) {
    const text = await attempt('hotspots ' + name, () => get(base + path, { as: 'text', timeout: 240e3 }), null);
    if (!text) continue;
    const L = text.split('\n'), h = L[0].trim().split(','), at = n => h.indexOf(n), [a, b, d, m, c, f] = ['latitude', 'longitude', 'acq_date', 'acq_time', 'confidence', 'frp'].map(at);
    let n = 0;
    for (let i = 1; i < L.length; i++) {
      const q = L[i].split(','); if (q.length < 8 || q[c][0] === 'l') continue;
      const t = q[m].replace(':', '').padStart(4, '0'), ms = Date.parse(q[d] + 'T' + t.slice(0, 2) + ':' + t.slice(2) + 'Z');
      if (!isNaN(ms) && !isNaN(+q[f])) { rows.push([+q[a], +q[b], ms / HOUR, +q[f]]); n++; }
    }
    if (n) used.push(name);
  }
  if (rows.length < 5000) throw Error('Too few hotspots (' + rows.length + '), so the old list is kept.');
  return { rows, used };
}
async function main() {
  const { rows, used } = await hotspots();
  const places = await readJson('data/places.json', {}), landPixels = async f => readPng(await get(landUrl(f), { as: 'bytes', tries: 2, timeout: 30e3 }));
  const towns = (await fs.readFile(new URL('data/towns.csv', root), 'utf8')).trim().split('\n').slice(1).map(l => { const [a, b, name, cc] = l.split(','); return [+a, +b, name, cc]; });
  const store = await readJson('.cache/news.json', null), news = await attempt('news', () => updateNews(store, { get, log }), store);      // GitHub keeps .cache between runs
  if (news) { await fs.mkdir(new URL('.cache/', root), { recursive: true }); await fs.writeFile(new URL('.cache/news.json', root), JSON.stringify(news)); }
  const out = await buildList({ rows, sensors: used, towns, stories: news ? news.stories : [], old: await readJson('data/fires.json', {}), notes: await readJson('data/notes.json', []), places }, { get, attempt, wait, log, landPixels });
  const lines = (o, open, close) => open + '\n' + o.join(',\n') + '\n' + close;      // one record per line keeps the git history small and readable
  await fs.writeFile(new URL('data/fires.json', root), lines(Object.entries(out).map(([k, v]) => JSON.stringify(k) + ':' + (k === 'fires' ? lines(v.map(f => JSON.stringify(f)), '[', ']') : JSON.stringify(v))), '{', '}') + '\n');
  await fs.writeFile(new URL('data/places.json', root), lines(Object.entries(places).sort().slice(-4000).map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v)), '{', '}') + '\n');
}
main().catch(e => { console.error('FAILED', e); process.exit(1); });
