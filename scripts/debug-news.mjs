import fs from 'node:fs'; import { unzipFirst } from './news.mjs'; import { km } from './scan-core.mjs';
const j = JSON.parse(fs.readFileSync('data/fires.json')), F = j.fires.map((f, i) => ({ i, lat: f.lat, lon: f.lon, cc: f.cc, name: (f.off && f.off.name) || f.park || f.town, R: 50 + 2 * Math.sqrt(Math.max(f.ha, f.gd ? f.gd.ha : 0) / 100 / Math.PI), hit: [] }));
const W = /NATURAL_DISASTER_(?:BUSH|WILD|FOREST|GRASS|BRUSH|SCRUB|VEGETATION)_?FIRES?,(\d+)/g, D = /(?:^|;)(?:NATURAL_)?DISASTER_FIRES?,(\d+)/g, copy = o => JSON.parse(JSON.stringify(o));
const plain = s => s.replace(/&#x([0-9a-f]+);?/gi, (m, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&[a-z]+;/g, ' ');
const end = Math.floor((Date.now() - 45 * 6e4) / 9e5) * 9e5, jobs = []; for (let t = end - 8 * 864e5; t <= end; t += 9e5) for (const k of ['', '.translation']) jobs.push(new Date(t).toISOString().replace(/[-:T]/g, '').slice(0, 14) + k);
const themes = {}, seen = new Set(); let k = 0, arts = 0;
await Promise.all(Array.from({ length: 6 }, async () => { while (k < jobs.length) { const n = jobs[k++]; let text; try { const r = await fetch('https://data.gdeltproject.org/gdeltv2/' + n + '.gkg.csv.zip'); if (!r.ok) continue; text = unzipFirst(Buffer.from(await r.arrayBuffer())).toString('utf8'); } catch { continue; }
  for (const line of text.split('\n')) {
    const q = line.split('\t'); if (q.length < 27) continue; arts++;
    const w = [...q[8].matchAll(W)].map(m => +m[1]), d = [...q[8].matchAll(D)].map(m => +m[1]); if (!w.length && !d.length) continue;
    if (seen.has(q[4])) continue; let used = false;
    const ha = /(?:hectare|acre|\bha\b|manzana|alqueire)/i.test(q[24]);
    for (const s of q[10].split(';')) { const x = s.split('#'); if ((x[0] !== '3' && x[0] !== '4') || /\(General\)/.test(x[1])) continue;
      for (const f of F) { if (Math.abs(x[5] - f.lat) > 1.2) continue; const dist = km(f.lat, f.lon, +x[5], +x[6]); if (dist > f.R) continue;
        const dw = w.length ? Math.min(...w.map(a => Math.abs(a - x[8]))) : 9999, dd = d.length ? Math.min(...d.map(a => Math.abs(a - x[8]))) : 9999;
        f.hit.push(copy({ dw, dd, ha, km: Math.round(dist), place: x[1].split(',')[0], t: plain((q[26].match(/<PAGE_TITLE>(.*?)<\/PAGE_TITLE>/) || [])[1] || '').slice(0, 95), s: q[3], d: q[1].slice(4, 8), u: q[4] })); used = true; } }
    if (used) seen.add(copy(q[4]));
  } } }));
console.log('articles', arts, 'files', jobs.length);
for (const f of F) { if (!f.hit.length) continue; const by = new Map(); for (const h of f.hit) { const id = h.t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').slice(0, 50), o = by.get(id); if (!o || Math.min(h.dw, h.dd) < Math.min(o.dw, o.dd)) by.set(id, h); }
  const L = [...by.values()].sort((a, b) => Math.min(a.dw, a.dd + 300) - Math.min(b.dw, b.dd + 300)); console.log('## ' + f.name + ' ' + f.cc + ' ' + f.lat + ',' + f.lon + ' | ' + L.length + ' stories');
  for (const h of L.slice(0, 9)) console.log(`   W${h.dw} F${h.dd}${h.ha ? ' HA' : ''} ${h.km}km ${h.place} | ${h.d} ${h.s}: ${h.t}`); }
