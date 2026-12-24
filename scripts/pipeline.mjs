// From hotspots to a ranked, described list of fires. `io` brings the outside world: get, attempt, wait, log and landPixels,
// so the same code runs in GitHub Actions and in a browser test.
import * as C from './scan-core.mjs';
import Orbit from '../js/orbit.js';
import Score from '../js/score.js';
import Forecast from '../js/forecast.js';
import { landCover } from './landcover.mjs';
import { officialFires } from './agencies.mjs';
import { evidence } from './news.mjs';
const HOUR = 36e5, DAY = 864e5, SMALLEST = 1000, REPORTED = 300, iso = (ms, n = 16) => new Date(ms).toISOString().slice(0, n);

// Volcanoes that glow for months at a time and would otherwise look like fires
const VOLCANOES = [[-1.52, 29.25], [-1.41, 29.2], [13.6, 40.67], [-2.76, 35.91], [19.41, -155.29], [37.75, 14.99], [38.79, 15.21], [19.02, -98.62], [14.47, -90.88], [14.74, -91.57], [11.98, -86.16], [-2, -78.34], [-0.08, -77.66], [-39.42, -71.93], [-15.79, -71.86], [-19.53, 169.44], [-16.25, 168.12], [-6.14, 155.2], [-4.08, 145.04], [-5.05, 151.33], [-8.11, 112.92], [-7.54, 110.45], [1.69, 127.89], [1.49, 127.63], [-8.54, 122.77], [-8.27, 123.51], [-6.1, 105.42], [13.26, 123.69], [31.58, 130.66], [29.64, 129.71], [56.06, 160.64], [56.65, 161.36], [55.97, 160.6], [54.05, 159.44], [54.76, -163.97], [52.08, -176.13], [-53.1, 73.51], [12.28, 93.86], [-21.24, 55.71], [63.88, -22.3]];

// ---- 2. Orbit: the newest YAM-6 element set from two public sources
async function orbit(old, { get, attempt }) {
  const sets = old ? [old] : [];
  const add = (text, src) => sets.push({ text, src });
  await attempt('orbit SatNOGS', async () => { const j = (await get('https://db.satnogs.org/api/tle/?norad_cat_id=59126&format=json'))[0]; Orbit.readTle(j.tle1 + '\n' + j.tle2); add(j.tle1 + '\n' + j.tle2, 'Space-Track through SatNOGS DB'); });
  await attempt('orbit TLE API', async () => { const j = await get('https://tle.ivanstanojevic.me/api/tle/59126'); Orbit.readTle(j.line1 + '\n' + j.line2); add(j.line1 + '\n' + j.line2, 'CelesTrak through the TLE API'); });
  const best = sets.map(s => ({ ...s, epoch: Orbit.readTle(s.text).epoch })).sort((a, b) => b.epoch - a.epoch)[0];
  if (!best) throw Error('No orbit data');
  return best;
}

// ---- 3. GDACS: size, first and last date of every fire over 5,000 ha
async function gdacs({ get }, now) {
  const out = new Map(), from = iso(now - 60 * DAY, 10), to = iso(now + DAY, 10);
  for (let page = 1; page <= 25; page++) {
    let j; try { j = await get(`https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=WF&fromDate=${from}&toDate=${to}&alertlevel=Green;Orange;Red&pagesize=100&pagenumber=${page}`, { tries: 2 }); } catch (e) { if (page === 1) throw e; break; }
    const n = out.size;
    for (const f of j.features || []) { const p = f.properties; out.set(p.eventid, { id: p.eventid, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], ha: Math.round(p.severitydata?.severity || 0), since: p.fromdate.slice(0, 10), last: p.todate.slice(0, 10), url: p.url?.report }); }
    if (out.size === n) break;
  }
  return [...out.values()];
}

// ---- 4. Names: district and protected area from OpenStreetMap (cached in data/places.json), nearest town from data/towns.csv
// NASA's classes call open eucalypt country savanna, so Australian fires get the words used there
export const landWords = (text, cc) => cc !== 'AU' ? text : (t => t[0].toUpperCase() + t.slice(1))(text.toLowerCase().replace('wooded savanna', 'open forest').replace('savanna', 'grassy woodland'));
async function names(list, cache, towns, { get, attempt, wait, log }) {
  const key = f => f.lat.toFixed(1) + ',' + f.lon.toFixed(1), fresh = list.filter(f => !cache[key(f)]);
  let misses = 0;
  for (const f of fresh) {
    if (misses > 4) break;
    try {
      const j = await get(`https://nominatim.openstreetmap.org/reverse?lat=${f.lat.toFixed(4)}&lon=${f.lon.toFixed(4)}&format=jsonv2&zoom=10&accept-language=en`, { tries: 1, timeout: 20e3 }), a = j.address || {};
      const local = a.city || a.town || a.municipality || a.village || a.county || a.state_district || a.region || a.state || '', region = [a.county, a.state_district, a.state].find(x => x && x !== local) || '';
      cache[key(f)] = { local, region, country: a.country || '', cc: (a.country_code || '').toUpperCase() };
    } catch { misses++; }
    await wait(1100);                        // Nominatim allows one request a second
  }
  log(misses > 4 ? 'SKIP' : 'ok  ', 'place names', fresh.length, 'new');
  const todo = list.filter(f => cache[key(f)] && cache[key(f)].park === undefined);
  for (let i = 0, failed = 0; i < todo.length && failed < 2; i += 25) {     // a busy server is tried again in the next scan
    const part = todo.slice(i, i + 25);
    const ok = await attempt(`parks ${i + 1}-${i + part.length} of ${todo.length}`, async () => {
      const q = '[out:json][timeout:90];' + part.map(f => `is_in(${f.lat.toFixed(4)},${f.lon.toFixed(4)})->.a;area.a["boundary"~"protected_area|national_park"]["name"];out tags;make end n=1;out;`).join('');
      const j = await get('https://overpass-api.de/api/interpreter', { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, tries: 3, timeout: 120e3 });
      let k = 0, parks = [];
      for (const e of j.elements) {
        if (e.type !== 'end') { parks.push(e.tags); continue; }
        const c = part[k] && cache[key(part[k])]; if (c) c.park = pickPark(parks); k++; parks = [];
      }
      return true;
    }, false);
    if (!ok) failed++;
    await wait(3000);
  }
  for (const f of list) {                      // the nearest town also gives the country when the name service is not available
    const c = cache[key(f)] || {}, t = nearest(f, towns), cc = c.cc || t.cc;
    Object.assign(f, { local: c.local || '', region: c.region || '', country: c.country || countryName(cc), cc, park: c.park || '', town: t.text }); if (f.land) f.land = { ...f.land, text: landWords(f.land.text, f.cc) };
  }
}
const WAY = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export function nearest(f, towns) {          // towns are [lat, lon, name, country code]; text is for example "38 km north-east of Obo"
  let d = 400, t = null; for (const x of towns) if (Math.abs(x[0] - f.lat) < 3.6) { const k = C.km(f.lat, f.lon, x[0], x[1]); if (k < d) { d = k; t = x; } }
  if (!t) return { text: '', cc: '' };
  const b = Math.atan2((f.lon - t[1]) * Math.cos(f.lat * Math.PI / 180), f.lat - t[0]) * 180 / Math.PI;
  return { text: d < 5 ? 'Near ' + t[2] : `${Math.round(d)} km ${WAY[Math.round((b + 360) / 45) % 8]} of ${t[2]}`, cc: t[3] || '' };
}
const countryName = cc => { try { return cc ? new Intl.DisplayNames(['en'], { type: 'region' }).of(cc) : ''; } catch { return ''; } };
function pickPark(tags) {                    // prefer national parks, then the strictest class; skip world-heritage and marine overlays
  const s = tags.filter(t => !/world heritage|biosphere|ramsar|marine|indigenous protected|cyn[ée]g|chasse|hunting|safari/i.test((t.name || '') + (t.protection_title || ''))).map(t => ({ n: t['name:en'] || t.name, r: /national park/i.test((t['name:en'] || '') + t.name + (t.boundary || '') + (t.protection_title || '')) ? 0 : +(t.protect_class || 9) || 9 })).sort((a, b) => a.r - b.r);
  return s[0] ? s[0].n : '';
}

// ---- 5. Forecasts at each pass (Open-Meteo), 25 at a time with a minute between, as the free service asks
async function forecasts(jobs, { get, attempt, wait, log }) {
  for (let i = 0; i < jobs.length; i += 25) {
    const part = jobs.slice(i, i + 25), ok = await attempt(`forecasts ${i + 1}-${i + part.length} of ${jobs.length}`, async () => {
      const s = await Forecast.sky(u => get(u, { tries: 2 }), part.map(j => ({ lat: j.f.lat, lon: j.f.lon, t: j.p.t })));
      s.forEach(({ t, ...sky }, k) => Object.assign(part[k].p, sky)); if (s.failed.length) log('SKIP', s.failed.join('; ')); return true;
    }, false);
    if (!ok && i > 0) break;                 // over the limit: keep what we have, the page fetches the rest live
    if (i + 25 < jobs.length) await wait(62e3);
  }
}

export async function buildList({ rows, sensors, old = {}, notes = [], places = {}, towns = [], stories = [] }, io) {
  const now = Date.now(), { get, attempt, log } = io, tEnd = rows.reduce((m, r) => Math.max(m, r[2]), 0), g = C.makeIndex(rows, tEnd);
  log(rows.length, 'hotspots up to', iso(tEnd * HOUR));
  const { model, check } = C.learn(g);
  log('learned from', Object.values(check).flatMap(x => Object.values(x)).reduce((s, c) => s + c.cases, 0), 'cases');
  const tle = await orbit(old.tle, io), rec = Orbit.readTle(tle.text).rec, events = await attempt('GDACS', () => gdacs(io, now), []), known = notes.filter(n => Date.parse(n.until) > now);
  const agency = [...await officialFires(get, attempt), ...known.filter(n => n.off).map(n => ({ ...n.off, lat: n.lat, lon: n.lon }))];

  const list = [], add = (f, off) => {
    const pts = C.near(g, f.lat, f.lon, 0.62); if (!off && VOLCANOES.some(v => C.km(f.lat, f.lon, v[0], v[1]) < 15)) return;
    const [h, h60, h100] = C.LENGTHS.map(L => C.strip(pts, f.lat, f.lon, L).slice(0, 7).map(Math.round));
    const o = { lat: +f.lat.toFixed(3), lon: +f.lon.toFixed(3), group: Score.group(f.lat, f.lon), h, h60: h60.slice(0, 4), h100: h100.slice(0, 4) }; if (off) o.off = off; else o.still = C.looksStatic(C.closeTo(pts, f.lat, f.lon));
    o.best = Score.burning(o, 60, 3, null, model);
    o.pts = pts.filter(p => p[3] <= 1).sort((a, b) => b[2] - a[2]).slice(0, 60).map(p => [Math.round((p[0] - o.lat) * 1000), Math.round((p[1] - o.lon) * 1000), p[3]]);
    list.push(o);
  };
  for (const f of C.candidates(g, 0)) add(f);
  // Agencies give the ignition point, which can be far from today's front, so link through the connected burned ground.
  // Big uncontrolled incidents are kept even when the satellites see little heat, for example under cloud.
  for (const a of agency) {
    const e = C.extent(g, a.lat, a.lon, 6, 7), old = events.filter(x => C.km(a.lat, a.lon, x.lat, x.lon) < 12 && Date.parse(x.last) > now - 60 * DAY).sort((x, y) => y.ha - x.ha)[0];
    a.area = a.ha || Math.max(e.ha, old ? old.ha : 0, a.area || 0);
    const on = list.filter(f => e.has(f.lat, f.lon) || C.km(f.lat, f.lon, a.lat, a.lon) < 8);
    for (const f of on) if (!f.off || a.area > f.off.area) f.off = a;
    if (!on.length && a.ctrl === 'going' && a.area >= 1000) add(C.aim(C.near(g, a.lat, a.lon, 0.35), 0) || a, a);
  }
  // Keep fires YAM-6 can see in daylight within the next 7 days
  for (const f of list) f.passes = Orbit.findPasses(rec, f.lat, f.lon, { from: now, days: 7, limit: 30, count: 9, night: false }).passes;
  const seen = list.filter(f => f.passes.length).sort((a, b) => b.best - a.best), start = rows.reduce((m, r) => Math.min(m, r[2]), Infinity);
  for (const f of seen) {
    f.e = C.extent(g, f.lat, f.lon); Object.assign(f, { ha: f.e.ha, first: isFinite(f.e.first) ? iso(f.e.first * HOUR, 10) : null, last: f.e.last ? iso(f.e.last * HOUR) : null });
    if (isFinite(f.e.first) && f.e.first < start + 30) f.older = true;     // already burning when the 7-day record starts
  }
  // Each GDACS event goes to the nearest target only
  const pairs = events.filter(x => Date.parse(x.last) > now - 4 * DAY).flatMap(x => seen.map(f => [C.km(f.lat, f.lon, x.lat, x.lon), f, x])).filter(([d, , x]) => d < 9 + Math.sqrt(x.ha / 100) * 0.6).sort((a, b) => a[0] - b[0]), used = new Set();
  for (const [, f, x] of pairs) if (!f.gd && !used.has(x.id)) { used.add(x.id); f.gd = { id: x.id, ha: x.ha, since: x.since, last: x.last, url: x.url }; }
  // Large fires only, one target per fire, the most promising of each region
  const size = f => Math.max(f.ha, f.gd ? f.gd.ha : 0), kept = [];
  // Is it in the media, or on a fire service's list? Reported fires come first, so that none of them is cut below
  let big = seen.filter(f => f.off && f.off.area >= SMALLEST || size(f) >= REPORTED);
  for (const f of big) {
    const n = known.find(n => C.km(f.lat, f.lon, n.lat, n.lon) < n.km); if (n) { const { lat, lon, km, until, off, ...note } = n; f.note = note; }
    const since = [f.first, f.gd && f.gd.since, f.off && f.off.since, f.note && f.note.since].filter(Boolean).sort()[0], ev = evidence(f, stories, Math.max(size(f), f.off ? f.off.area : 0), since || iso(now - 7 * DAY, 10), now);
    if (ev) { f.news = ev; log('  in the news:', f.lat, f.lon, Math.round(size(f)), 'ha,', ev.n, 'stories, nearest', ev.near, 'km', f.still ? '(steady heat ' + f.still.toFixed(2) + ')' : '', '|', ev.top[0].t.slice(0, 90)); }
    f.rank = f.best + (Score.report(f).any ? 1 : 0);
  }
  // Heat that stays in one place is a gas flare or a smelter. A slow fire in the mountains can look the same, so it is kept when a
  // fire service lists it, or when news stories name a bushfire right there and a good part of the heat does move.
  const told = f => { const r = Score.report(f); return r.n > 0 || r.told; }, slow = f => f.off || Score.report(f).told || f.still < 0.75 && f.news && f.news.n > 1 && f.news.near <= 15;
  big = big.filter(f => (f.off && f.off.area >= SMALLEST || size(f) >= SMALLEST || told(f)) && (!f.still || slow(f))).sort((a, b) => b.rank - a.rank);
  for (const f of big) if (!kept.some(o => f.off && o.off ? f.off === o.off : C.km(f.lat, f.lon, o.lat, o.lon) < 200 && (o.e.has(f.lat, f.lon) || f.e.has(o.lat, o.lon)))) kept.push(f);
  const uniq = [...new Set([...kept.filter(f => f.group === 'africa').slice(0, 70), ...kept.filter(f => f.group === 'other').slice(0, 70), ...kept.filter(f => f.off)])].sort((a, b) => b.rank - a.rank);
  log(list.length, 'fires,', seen.length, 'within reach,', big.length, 'large,', uniq.length, 'kept,', uniq.filter(told).length, 'in the media,', uniq.filter(f => f.still).length, 'of them saved from the flare check');
  await landCover(uniq, places, io);
  const wild = uniq.filter(f => f.off || told(f) || !(f.land && f.land.crop >= 60));                                             // stubble burning is not a wildfire
  await names(wild, places, towns, io);
  // Every fire's passes 2 to 5 days ahead come first, then the others, as far as the free service allows
  const soon = p => p.t > now + 1.9 * DAY && p.t < now + 5.1 * DAY && p.offNadir <= 20 ? 1 : 0;
  const jobs = wild.flatMap(f => f.passes.filter(p => p.t < now + 5.6 * DAY).map(p => ({ f, p }))).sort((a, b) => soon(b.p) - soon(a.p) || b.f.rank - a.f.rank).slice(0, 125);
  await forecasts(jobs, io);
  wild.sort((a, b) => b.rank - a.rank);

  const fires = wild.map(({ passes, best, rank, still, e, ...f }) => ({ ...f, p: passes.map(p => [iso(p.t, 19), +p.offNadir.toFixed(1), p.clear ?? null, p.n ?? null, p.lo ?? null, p.hi ?? null, p.aod ?? null, p.t2 ?? null, p.rh ?? null, p.wind ?? null, p.rain ?? null, p.bg ?? null]) }));
  const out = { made: iso(now, 19) + 'Z', hotspots: iso(tEnd * HOUR) + 'Z', sensors, tle: { text: tle.text, src: tle.src }, model, check, fires };
  log(fires.length, 'fires,', fires.filter(f => f.p.some(p => p[2] !== null)).length, 'with cloud odds');
  return out;
}
