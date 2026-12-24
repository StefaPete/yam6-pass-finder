// node --test tests/
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import * as C from '../scripts/scan-core.mjs';
import Orbit from '../js/orbit.js'; import Score from '../js/score.js'; import { readPng } from '../scripts/png.mjs'; import { describe } from '../scripts/landcover.mjs'; import { control } from '../scripts/agencies.mjs'; import { nearest, landWords } from '../scripts/pipeline.mjs'; import { stories, unzipFirst, updateNews, evidence } from '../scripts/news.mjs'; import { zip, row } from './gdelt.mjs';
const DAY6 = 6 * 36e5, T = 500000, rnd = (s => () => (s = s * 16807 % 2147483647) / 2147483647)(7), rows = [];
for (let d = 0; d < 7; d++) {
  for (let i = 0; i < 120; i++) rows.push([-29.9 + rnd() * .1, 131.5 - d * .25 + rnd() * .1, T - d * 24 - 10 - rnd() * 3, 12]);                 // front moving 24 km a day
  for (let i = 0; i < 20; i++) rows.push([9.64 + Math.round(rnd() * 2) * .0036, -63.63 + Math.round(rnd() * 2) * .0036, T - d * 24 - 8, 20]);  // gas flare
  if (d >= 4) for (let i = 0; i < 80; i++) rows.push([-33 + rnd() * .1, 19 + rnd() * .1, T - d * 24 - 9, 10]);                                // out for 4 days
  for (let i = 0; i < 60; i++) rows.push([9 + rnd() * .12, 31 + rnd() * .12, T - d * 24 - 11, 10]);                                          // steady savanna fire
}
const g = C.makeIndex(rows, T), c = C.candidates(g, 0);
test('finds fires burning now and ignores one that went out', () => { for (const [a, b] of [[-29.85, 131.55], [9.64, -63.63], [9.06, 31.06]]) assert.ok(c.some(f => C.km(f.lat, f.lon, a, b) < 15)); assert.ok(!c.some(f => C.km(f.lat, f.lon, -33, 19) < 50)); });
test('recognises a gas flare', () => { const s = c.map(f => [f.lat, C.looksStatic(C.closeTo(C.near(g, f.lat, f.lon, .2), f.lat, f.lon))]); assert.deepEqual(s.filter(x => x[1]).map(x => Math.round(x[0])), [10]); });
test('steady fire keeps its heat in one image, moving front does not', () => {
  const st = c.find(f => f.lat > 8 && f.lat < 9.3), mv = c.find(f => f.lat < -29), h = f => C.strip(C.near(g, f.lat, f.lon, .6), f.lat, f.lon, 20);
  assert.ok(h(st).slice(0, 4).every(v => v > 300)); assert.ok(h(mv)[2] < 100);
  const e = C.extent(g, st.lat, st.lon); assert.ok(e.ha > 1000 && e.has(9.05, 31.05) && !e.has(9.05, 31.6));
});
test('learns that steady heat lasts', () => {
  const R = []; for (let i = 0; i < 4000; i++) { const x = rnd(); R.push([[1, x], rnd() < .1 + .7 * x ? 1 : 0]); }
  const w = C.logistic(R), p = x => Score.logit([1, x], w); assert.ok(Math.abs(p(.5) - .45) < .06); assert.ok(p(1) > .7 && p(0) < .2);
});
test('reads element sets, rebuilds squeezed spaces, rejects a wrong digit and another satellite', () => {
  const a = '1 59126U 24043AE 26357.37468536 .00003842 00000-0 98395-4 0 9996\n2 59126 97.5773 144.5349 0006425 271.2790 88.7719 15.40035868156404';
  assert.equal(new Date(Orbit.readTle(a).epoch).toISOString().slice(0, 19), '2026-12-23T08:59:32');
  assert.throws(() => Orbit.readTle(a.replace('97.5773', '97.5774')), /checksum/);
  assert.throws(() => Orbit.readTle('1 25544U 98067A   26064.77024645  .00007682  00000-0  15013-3 0  9999\n2 25544  51.6317  91.7338 0008144 160.7168 199.4130 15.48462755555720'), /25544/);
});
test('passes match Skyfield, the method used by the original repo', () => {
  const ref = JSON.parse(fs.readFileSync(new URL('./skyfield-reference.json', import.meta.url))), rec = Orbit.readTle(ref.tle).rec;
  for (const s of ref.sites) {
    const p = Orbit.findPasses(rec, s.lat, s.lon, { from: Date.parse(ref.from), days: ref.days, limit: 20, count: 999, night: true }).passes;
    assert.equal(p.length, s.passes.length, s.name);
    s.passes.forEach((q, i) => { assert.ok(Math.abs(p[i].t - Date.parse(q[0])) < 700, s.name); assert.ok(Math.abs(p[i].offNadir - q[1]) < .05, s.name); assert.ok(Math.abs(p[i].km - q[2]) < .4, s.name); assert.ok(Math.abs(p[i].sun - q[3]) < .05, s.name); });
  }
});
test('names the landscape from NASA land-cover pictures', () => {
  const car = 'iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAAXElEQVRoge3PMRGAQBAEwXOLRoTgAwePh08aigk63KqdWdesL5vd4X0e/Py/A96iAK0ArQCtAK0ArQCtAK0ArQCtAK0ArQCtAK0ArQCtAK0ArQCtAK0ArQCtAO0BMrls8KF3KB8AAAAASUVORK5CYII=';
  const px = readPng(Buffer.from(car, 'base64')); assert.equal(px.length, 48 * 48); assert.deepEqual(describe(px), { text: 'Savanna', crop: 0 });
});
test('a fire\'s own smoke is not counted as haze', () => { assert.equal(Score.haze(0.05), 1); assert.ok(Score.haze(0.9) < 0.75); assert.equal(Score.smoke(1.0, 0.05), 'thick'); assert.equal(Score.smoke(0.5, 0.25), 'light'); assert.equal(Score.smoke(0.72, 0.7), ''); });
test('keeps a slow forest fire, drops a flare field', () => {
  const slow = [], field = []; for (let d = 0; d < 5; d++) for (let i = 0; i < 140; i++) slow.push([-32 + Math.floor((d * 40 + i / 1.4) / 20) * .004, 149 + Math.floor((d * 40 + i / 1.4) % 20) * .004, 12, d, 0]);
  for (let d = 0; d < 7; d++) for (let i = 0; i < 160; i++) field.push([9.6 + (i % 16) * .0036, -63.6 + Math.floor(i / 16) * .0036, 9, d, 0]);
  assert.equal(C.looksStatic(slow), 0); assert.ok(C.looksStatic(field) >= 0.5);
});
test('uses Australian words for Australian vegetation', () => { assert.equal(landWords('Evergreen forest and wooded savanna', 'AU'), 'Evergreen forest and open forest'); assert.equal(landWords('Wooded savanna', 'AU'), 'Open forest'); assert.equal(landWords('Savanna', 'SS'), 'Savanna'); });
test('reads agency status wording', () => { assert.deepEqual(['Going', 'Not Yet Under Control', 'Not Under Control', 'Being controlled', 'Contained', 'Under control', 'Patrol', 'Safe'].map(control), ['going', 'going', 'going', 'being controlled', 'being controlled', 'controlled', 'controlled', 'controlled']); });
test('names a remote fire by its nearest town', () => { const T = [[5.4, 26.49, 'Obo', 'CF'], [5.1, 26, 'Zemio', 'CF']]; assert.deepEqual(nearest({ lat: 5.6, lon: 26.7 }, T), { text: '32 km north-east of Obo', cc: 'CF' }); assert.equal(nearest({ lat: 5.41, lon: 26.5 }, T).text, 'Near Obo'); assert.equal(nearest({ lat: -30, lon: 130 }, T).text, ''); });
const NEWS = [
  row('NATURAL_DISASTER_BUSHFIRES,861;NATURAL_DISASTER_BUSHFIRE,1624', '4#Lughrata, Tasmania, Australia#AS#AS06#5335#-39.9333#147.917#-1584834#689;4#Ballarat, Victoria, Australia#AS#AS07#5377#-37.5627#143.863#-1557125#1584;1#Australia#AS#AS##-25#135#AS#1657;4#Sydney, New South Wales, Australia#AS#AS02#154637#-33.8833#151.217#-1603135#3716', 'Hoping for &#x2018;miracle&#x2019; as bushfire flares again | Canberra Times'),
  row('CEASEFIRE,100;TAX_WEAPONS_FIREARM,120;DISASTER_FIRE,90', '4#Ballarat, Victoria, Australia#AS#AS07#5377#-37.5627#143.863#-1557125#100', 'Something else', { url: 'https://a.example/2' }),
  row('NATURAL_DISASTER_FOREST_FIRE,50', '4#Patagonia, Argentina (General), Argentina#AR#AR#1#-44#-68#-1#40', 'Incendios', { url: 'https://a.example/3' }),
  row('NATURAL_DISASTER_FOREST_FIRE,50', '4#Valencia, Carabobo, Venezuela#VE#VE07#1#10.18#-68#-1#60;1#Spain#SP#SP##40#-4#SP#90;4#Alicante, Comunidad Valenciana, Spain#SP#SP60#1#38.3#-0.48#-1#120', 'Incendio forestal en Valencia', { url: 'https://a.example/4' })].join('\n');
test('reads bushfire stories and the places beside them, ignores other fires, whole regions and namesakes abroad', () => {
  const s = stories(unzipFirst(zip(NEWS)).toString('utf8')); assert.equal(s.length, 2); assert.deepEqual(s[1].p, [[38.3, -0.48, 70]]);      // Spain, not Venezuela
  assert.deepEqual(s[0], { t: 'Hoping for ‘miracle’ as bushfire flares again', u: 'https://www.canberratimes.com.au/story/1/', s: 'canberratimes.com.au', d: '2026-12-22T06:30Z', p: [[-39.93, 147.92, 172], [-37.56, 143.86, 40]] });
});
test('news counts for fires close by, once per story, and only since the fire began', () => {
  const s = stories(NEWS), copy = { ...s[0], u: 'https://b.example/1', s: 'b.example', t: 'Hoping for ‘miracle’ as bushfire flares again | The Examiner' }, all = [...s, copy], fire = { lat: -39.93, lon: 147.9 };
  const now = Date.parse('2026-12-24'), e = evidence(fire, all, 20000, '2026-12-19', now); assert.equal(e.n, 1); assert.equal(e.sites, 2); assert.equal(e.near, 2); assert.equal(e.last, '2026-12-22'); assert.equal(e.top[0].d, '2026-12-22');
  const other = t => ({ ...s[0], u: 'https://c.example/' + t, t }); assert.equal(evidence(fire, [other('Heat hits the nation'), other('Ceasefire holds'), other('Coach fired')], 20000, '2026-12-19', now), null);      // the headline must name a fire
  for (const t of ['Incendio forestal', 'Incêndio atinge reserva', 'Feu de brousse', 'Лесной пожар', '山火', 'Orman yangını', 'حرائق الغابات', 'Kebakaran hutan']) assert.equal(evidence(fire, [other(t)], 20000, '2026-12-19', now).n, 1, t);
  assert.equal(evidence({ lat: -29.86, lon: 131.5 }, all, 40000, '2026-12-16', now), null); assert.equal(evidence({ lat: -39.55, lon: 147.9 }, all, 1000, '2026-12-16', now), null); assert.equal(evidence(fire, all, 20000, '2026-12-28', now), null); assert.equal(evidence(fire, all, 20000, '2026-11-19', now + 9 * 864e5), null);
  assert.deepEqual([{}, { news: { n: 1 } }, { news: { n: 3 } }, { off: { agency: 'SA CFS', ctrl: 'going' } }, { off: { agency: 'x', ctrl: 'controlled' } }, { note: { links: [1] } }, { note: { links: [1], region: true } }].map(f => Score.report(f).any), [false, true, true, true, false, true, true]);
});
test('news store reads back, then grows by what is new, and forgets after 12 days', async () => {
  const now = Date.parse('2026-12-22T08:00Z'), asked = [], io = { log() {}, get: async u => { asked.push(u); if (u.includes('translation')) throw Error('404'); return zip(NEWS); } };
  const first = await updateNews(null, io, now); assert.equal(asked.length, 2 * (10 * 96 + 1)); assert.equal(first.stories.length, 2); assert.equal(first.upTo, '2026-12-22T07:30:00.000Z');
  asked.length = 0; const b = await updateNews({ ...first, stories: [...first.stories, { u: 'old', d: '2026-12-01T00:00Z', p: [] }] }, io, now + 30 * 6e4); assert.equal(asked.length, 4); assert.equal(b.stories.length, 2); assert.equal(b.from, first.from);
  await assert.rejects(updateNews(first, { log() {}, get: async () => { throw Error('down'); } }, now + DAY6)); assert.equal((await updateNews({ stories: [], upTo: first.upTo }, io, now)).from, first.from);
});
