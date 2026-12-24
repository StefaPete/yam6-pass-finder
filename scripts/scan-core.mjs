// Finds active fires in a week of VIIRS hotspots and learns how often they are still burning days later.
// Pure functions: no network, no files. A row is [lat, lon, hours since 1970, fire radiative power in MW].
import Score from '../js/score.js';

const RAD = Math.PI / 180, BIN = 4;      // spatial index: 0.25 degree bins
const PIX = 0.0036;                      // about 400 m, close to one VIIRS 375 m pixel
export const ACTIVE = 100;               // MW inside one image in one day that counts as burning strongly
export const LENGTHS = [20, 60, 100];    // image strip lengths along the track, km; the swath is 20 km

const lonHalf = (lat, h) => h / Math.max(0.15, Math.cos(lat * RAD));
export const km = (a, b, c, d) => { let l = Math.abs(b - d); if (l > 180) l = 360 - l; return 111.2 * Math.hypot(a - c, l * Math.cos((a + c) / 2 * RAD)); };
export const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// Bins every hotspot with its age in whole days: 0 is the last 24 hours before tEnd
export function makeIndex(rows, tEnd) {
  const g = new Map();
  for (const r of rows) {
    const day = Math.floor((tEnd - r[2]) / 24);
    if (day < 0 || day > 7) continue;
    const k = Math.floor(r[0] * BIN) * 4000 + Math.floor((r[1] + 180) * BIN);
    let v = g.get(k); if (!v) g.set(k, v = []);
    v.push([r[0], r[1], r[3], day, r[2]]);
  }
  return g;
}
export function near(g, lat, lon, h) {
  const w = lonHalf(lat, h), out = [];
  for (let a = Math.floor((lat - h) * BIN); a <= Math.floor((lat + h) * BIN); a++)
    for (let b = Math.floor((lon + 180 - w) * BIN); b <= Math.floor((lon + 180 + w) * BIN); b++)
      for (const p of g.get(a * 4000 + b) || []) if (Math.abs(p[0] - lat) <= h && Math.abs(p[1] - lon) <= w) out.push(p);
  return out;
}
// YAM-6's daylight passes run south and slightly west: angle between the track and true north-south
const tilt = lat => Math.asin(Math.min(1, 0.1319 / Math.cos(lat * RAD))) + Math.atan(0.0659 * Math.cos(lat * RAD));
// Heat per day (MW) inside an image strip 20 km wide and `length` km long, centred on lat, lon
export function strip(pts, lat, lon, length) {
  const t = tilt(lat), c = Math.cos(t), s = Math.sin(t), kx = 111.32 * Math.cos(lat * RAD), d = [0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of pts) {
    const x = (p[1] - lon) * kx, y = (p[0] - lat) * 110.9;
    if (Math.abs(x * c - y * s) <= 10 && Math.abs(y * c + x * s) <= length / 2) d[p[3]] += p[2];
  }
  return d;
}
// Where to point, knowing only the hotspots up to a given day: most heat that day, then the day before
export function aim(pts, day) {
  const c = pts.filter(p => p[3] === day || p[3] === day + 1), step = Math.max(1, Math.floor(c.length / 70));
  let best = null;
  for (let i = 0; i < c.length; i += step) {
    const d = strip(c, c[i][0], c[i][1], 20), s = Math.sqrt(d[day]) + 0.6 * Math.sqrt(d[day + 1] || 0);
    if (!best || s > best.s) best = { lat: c[i][0], lon: c[i][1], s };
  }
  return best;
}
// Candidate targets as seen on a given day, hottest first, none closer together than `gap` km
export function candidates(g, day, gap = 22, minHeat = 60) {
  const sq = new Map();
  for (const pts of g.values()) for (const p of pts) {
    if (p[3] !== day && p[3] !== day + 1) continue;
    const a = Math.floor(p[0] / 0.18), b = Math.floor(p[1] / lonHalf(p[0], 0.18)), k = a + ',' + b;
    let v = sq.get(k); if (!v) sq.set(k, v = { lat: 0, lon: 0, w: 0 });
    v.lat += p[0] * p[2]; v.lon += p[1] * p[2]; v.w += p[2];
  }
  const seeds = [...sq.values()].filter(v => v.w >= minHeat).sort((x, y) => y.w - x.w), out = [], taken = new Map();
  const free = (lat, lon) => {
    const a = Math.floor(lat), b = Math.floor(lon);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of taken.get((a + i) + ',' + (b + j)) || []) if (km(lat, lon, o.lat, o.lon) < gap) return false;
    return true;
  };
  for (const s of seeds) {
    const lat = s.lat / s.w, lon = s.lon / s.w;
    if (!free(lat, lon)) continue;
    const f = aim(near(g, lat, lon, 0.16), day);
    if (!f || !free(f.lat, f.lon)) continue;
    out.push(f); const k = Math.floor(f.lat) + ',' + Math.floor(f.lon); (taken.get(k) || taken.set(k, []).get(k)).push(f);
  }
  return out;
}
// Gas flares, smelters and volcanoes light up the same spots day after day; a moving fire lights up new ones.
// `same` is the share of heat from 800 m squares lit on 4 or more days. In a week of real data flares, smelters and
// volcanoes scored 42 to 100% and wildfires 0 to 45%, where every wildfire above 30% covered at least 100 pixels.
export function looksStatic(pts) {
  const px = new Set(), days = new Set(), sq = new Map(); let all = 0, same = 0;
  for (const p of pts) {
    const at = d => Math.round(p[0] / d) + ',' + Math.round(p[1] * Math.cos(p[0] * RAD) / d), k = at(0.0075);
    let v = sq.get(k); if (!v) sq.set(k, v = { d: new Set(), w: 0 });
    v.d.add(p[3]); v.w += p[2]; all += p[2]; px.add(at(PIX)); days.add(p[3]);
  }
  if (days.size < 4) return 0;
  for (const v of sq.values()) if (v.d.size >= 4) same += v.w;
  return same / all >= (px.size < 100 ? 0.3 : 0.5) ? same / all : 0;      // 0: moves like a wildfire
}
export const closeTo = (pts, lat, lon) => pts.filter(p => Math.abs(p[0] - lat) < 0.1 && Math.abs(p[1] - lon) < lonHalf(lat, 0.1));

// The whole fire: every hotspot linked to a starting point through neighbouring squares. The square is 1.1 km wide in
// African savanna, where fires burn side by side (22 fires: 0.86 times the GDACS size, typically within a factor of 1.8),
// and 1.8 km elsewhere, where fast fronts leave gaps between satellite passes.
// Starts from hotspots within `reach` km of the point, no older than `maxAge` days.
export function extent(g, lat, lon, reach = 10, maxAge = 1) {
  const S = Score.group(lat, lon) === 'africa' ? 0.01 : 0.016, pts = near(g, lat, lon, 1.2), cell = new Map(), key = (a, b) => a * 100000 + b, at = (y, x) => key(Math.floor((y + 90) / S), Math.floor((x + 180) / S));
  for (const p of pts) { const k = at(p[0], p[1]); (cell.get(k) || cell.set(k, []).get(k)).push(p); }
  const todo = [], seen = new Set();
  for (const [k, v] of cell) if (v.some(p => p[3] <= maxAge && km(p[0], p[1], lat, lon) <= reach)) { todo.push(k); seen.add(k); }
  const px = new Set(); let first = Infinity, last = 0;
  while (todo.length) {
    const k = todo.pop(), a = Math.floor(k / 100000), b = k % 100000;
    for (const p of cell.get(k)) { px.add(Math.round(p[0] / PIX) + ',' + Math.round(p[1] * Math.cos(p[0] * RAD) / PIX)); first = Math.min(first, p[4]); last = Math.max(last, p[4]); }
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const q = key(a + i, b + j); if (!seen.has(q) && cell.has(q)) { seen.add(q); todo.push(q); } }
  }
  const has = (y, x) => { const k = at(y, x), a = Math.floor(k / 100000), b = k % 100000; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (seen.has(key(a + i, b + j))) return true; return false; };
  return { ha: Math.round(px.size * 16), first, last, has };
}

// ---- Learning from the past week: aim at every fire as it looked 2 to 4 days ago, then see what burned
function solve(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
    for (let r = i + 1; r < n; r++) { const f = A[r][i] / A[i][i]; for (let k = i; k < n; k++) A[r][k] -= f * A[i][k]; b[r] -= f * b[i]; }
  }
  const x = Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let k = i + 1; k < n; k++) s -= A[i][k] * x[k]; x[i] = s / A[i][i]; }
  return x;
}
export function logistic(rows) {           // rows of [features, 0 or 1]; Newton's method with a little shrinkage
  const n = rows[0][0].length; let w = Array(n).fill(0);
  for (let it = 0; it < 30; it++) {
    const H = Array.from({ length: n }, () => Array(n).fill(0)), G = Array(n).fill(0);
    for (const [x, y] of rows) {
      const p = 1 / (1 + Math.exp(-x.reduce((s, v, j) => s + v * w[j], 0))), q = p * (1 - p);
      for (let i = 0; i < n; i++) { G[i] += (y - p) * x[i]; for (let j = 0; j < n; j++) H[i][j] += q * x[i] * x[j]; }
    }
    for (let i = 1; i < n; i++) { H[i][i] += 2; G[i] -= 2 * w[i]; }
    const d = solve(H, G); w = w.map((v, i) => v + d[i]);
    if (Math.max(...d.map(Math.abs)) < 1e-7) break;
  }
  return w;
}
export function learn(g) {
  const D = {};
  for (const base of [2, 3, 4]) for (const f of candidates(g, base)) {
    const pts = near(g, f.lat, f.lon, 0.62);
    if (looksStatic(closeTo(pts, f.lat, f.lon))) continue;
    const G = Score.group(f.lat, f.lon);
    for (const L of LENGTHS) {
      const d = strip(pts, f.lat, f.lon, L), past = d.slice(base, base + 4);
      if (past[0] + (past[1] || 0) < 60) continue;
      for (const lead of [2, 3, 4]) if (base - lead >= 0) ((D[G] ||= {})[L] ||= []).push([Score.features(past, lead), d[base - lead] >= ACTIVE ? 1 : 0]);
    }
  }
  const model = {}, check = {};
  for (const G of ['africa', 'other']) for (const L of LENGTHS) {
    const rows = D[G]?.[L] || [];
    if (rows.length < 400 || rows.filter(r => r[1]).length < 30) continue;    // too little to learn from: the page keeps its fallback
    const w = logistic(rows), z = rows.map(([x, y]) => [Score.logit(x, w), y]).sort((a, b) => b[0] - a[0]);
    const n = Math.max(40, Math.round(z.length * 0.015)), top = z.slice(0, n).reduce((s, r) => s + r[1], 0) / n;
    (model[G] ||= {})[L] = { w: w.map(v => +v.toFixed(3)), cap: +Math.min(0.95, Math.max(0.15, top)).toFixed(2) };
    const bins = [[0, 0.1], [0.1, 0.2], [0.2, 0.35], [0.35, 0.5], [0.5, 0.7], [0.7, 1.01]].map(([a, b]) => { const s = z.filter(r => r[0] >= a && r[0] < b); return s.length < 20 ? null : [s.length, Math.round(100 * s.reduce((q, r) => q + r[0], 0) / s.length), Math.round(100 * s.reduce((q, r) => q + r[1], 0) / s.length)]; }).filter(Boolean);
    (check[G] ||= {})[L] = { cases: rows.length, bins };
  }
  return { model, check };
}
