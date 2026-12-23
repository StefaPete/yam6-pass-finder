/* Pass prediction for YAM-6. Port of satellite.py and passage.py from the YAM-6-Fire-Proposal repo by Yu Sun.
   A pass is a culmination (highest point) seen from the target, kept when the satellite is at least
   (90 - limit) degrees above the target's horizon. SGP4 comes from satellite.js. Works in the browser and in Node. */
(function (root) {
  'use strict';
  const satellite = root.satellite || (typeof require === 'function' ? require('../vendor/satellite.min.js') : null);
  const RAD = Math.PI / 180, RE = 6378.137, E2 = 0.00669437999014, DAY = 864e5;
  const HALF_FOV = Math.atan(10 / 474) / RAD;   // 20 km swath from 474 km, as in satellite.py: 1.21 degrees either side
  const SUNSET = -0.8333;                       // sunrise and sunset altitude used by Skyfield's almanac
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const len = a => Math.hypot(a[0], a[1], a[2]), jd = ms => ms / DAY + 2440587.5;

  // Geodetic position (degrees) to Earth-fixed km, with local up, east and north
  function site(lat, lon) {
    const p = lat * RAD, l = lon * RAD, s = Math.sin(p), c = Math.cos(p), N = RE / Math.sqrt(1 - E2 * s * s);
    return { r: [N * c * Math.cos(l), N * c * Math.sin(l), N * (1 - E2) * s], up: [c * Math.cos(l), c * Math.sin(l), s], east: [-Math.sin(l), Math.cos(l), 0], north: [-s * Math.cos(l), -s * Math.sin(l), c] };
  }
  function earthFixed(v, ms) { const g = satellite.gstime(jd(ms)), c = Math.cos(g), s = Math.sin(g); return [v[0] * c + v[1] * s, -v[0] * s + v[1] * c, v[2]]; }
  function satAt(rec, ms) {
    const pv = satellite.sgp4(rec, (jd(ms) - rec.jdsatepoch) * 1440);
    return !pv || !pv.position || isNaN(pv.position.x) ? null : earthFixed([pv.position.x, pv.position.y, pv.position.z], ms);
  }
  function geodetic(r) {
    const p = Math.hypot(r[0], r[1]); let lat = Math.atan2(r[2], p * (1 - E2)), N = RE;
    for (let i = 0; i < 6; i++) { const s = Math.sin(lat); N = RE / Math.sqrt(1 - E2 * s * s); lat = Math.atan2(r[2] + E2 * N * s, p); }
    return { lat: lat / RAD, lon: Math.atan2(r[1], r[0]) / RAD, alt: p / Math.cos(lat) - N };
  }
  function sunDir(ms) {                         // low-precision solar position, good to about 0.01 degrees
    const n = jd(ms) - 2451545, g = (357.528 + 0.9856003 * n) * RAD;
    const lam = (280.460 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD, e = (23.439 - 4e-7 * n) * RAD;
    return earthFixed([Math.cos(lam), Math.cos(e) * Math.sin(lam), Math.sin(e) * Math.sin(lam)], ms);
  }
  const elevation = (st, r) => { const d = sub(r, st.r); return Math.asin(dot(d, st.up) / len(d)) / RAD; };
  // Distance from the ground track (km) at which the off-nadir angle, measured at the target, reaches z degrees
  const reachKm = (z, alt) => (z * RAD - Math.asin(RE / (RE + alt) * Math.sin(z * RAD))) * RE;

  function describe(rec, st, lat, lon, t) {
    const r = satAt(rec, t), sp = geodetic(r), under = site(sp.lat, sp.lon), d = sub(st.r, under.r), e = dot(d, st.east), n = dot(d, st.north);
    const sun = Math.asin(dot(sunDir(t), st.up)) / RAD;
    return { t, lat, lon, offNadir: 90 - elevation(st, r), km: len(d), eastKm: e, bearing: (Math.atan2(e, n) / RAD + 360) % 360, subLat: sp.lat, subLon: sp.lon, alt: sp.alt, northbound: satAt(rec, t + 1000)[2] > r[2], sun, day: sun > SUNSET };
  }
  // o: { from (ms), days, limit (deg off-nadir), count, night } gives { passes, hidden (night passes left out), end }
  function findPasses(rec, lat, lon, o) {
    const st = site(lat, lon), step = 60e3, end = o.from + o.days * DAY, passes = [], hidden = [], g = (Math.sqrt(5) - 1) / 2;
    const near = ms => { const r = satAt(rec, ms); return r ? dot(r, st.up) / len(r) : NaN; };
    let a = near(o.from - step), b = near(o.from);
    for (let t = o.from; t <= end && passes.length < o.count; t += step) {
      const c = near(t + step);
      if (isNaN(c)) return { passes, hidden, end: t, lost: true };
      if (b >= a && b > c && b > 0.98) {        // closest approach within about 11 degrees of arc: refine it
        let x0 = t - step, x1 = t + step; const f = ms => elevation(st, satAt(rec, ms));
        let u = x1 - g * (x1 - x0), v = x0 + g * (x1 - x0), fu = f(u), fv = f(v);
        while (x1 - x0 > 1) {                   // golden-section search to 1 ms
          if (fu > fv) { x1 = v; v = u; fv = fu; u = x1 - g * (x1 - x0); fu = f(u); } else { x0 = u; u = v; fu = fv; v = x0 + g * (x1 - x0); fv = f(v); }
        }
        const tc = (x0 + x1) / 2;
        if (tc >= o.from && 90 - f(tc) <= o.limit) { const p = describe(rec, st, lat, lon, tc); (p.day || o.night ? passes : hidden).push(p); }
      }
      a = b; b = c;
    }
    return { passes, hidden, end };
  }
  // Points under the satellite for some minutes either side of a pass, as [lat, lon]
  function groundTrack(rec, t, minutes, n) {
    const out = [];
    for (let i = 0; i <= n; i++) { const q = geodetic(satAt(rec, t + (i / n * 2 - 1) * minutes * 6e4)); out.push([q.lat, q.lon]); }
    return out;
  }
  // Corner points of an image strip centred on the target, lying along the track direction
  function imageStrip(rec, p, lengthKm, widthKm) {
    const a = geodetic(satAt(rec, p.t - 5000)), b = geodetic(satAt(rec, p.t + 5000)), k = Math.cos(p.lat * RAD) * 111.32;
    let dx = (((b.lon - a.lon + 540) % 360) - 180) * k, dy = (b.lat - a.lat) * 110.9; const m = Math.hypot(dx, dy); dx /= m; dy /= m;
    const at = (s, c) => [p.lat + (dy * s - dx * c) / 110.9, p.lon + (dx * s + dy * c) / k], L = lengthKm / 2, W = widthKm / 2;
    return [at(-L, -W), at(L, -W), at(L, W), at(-L, W)];
  }
  // How far a forecast drifts as the orbit data ages. Measured on YAM-6's own element sets in December 2026:
  // a 3-day-old set was 0.5 s out and a 21-day-old set 41 s out, which follows 0.094 x days squared.
  function drift(p, epoch) {
    const d = Math.abs(p.t - epoch) / DAY, s = Math.max(0.3, 0.094 * d * d), km = s * 0.4651 * Math.cos(p.lat * RAD);
    return { days: d, s, km, level: km <= 2 ? 'Firm' : km <= 10 ? 'Likely' : 'Indicative' };
  }
  const checksum = l => { let s = 0; for (const c of l.slice(0, 68)) s += c >= '0' && c <= '9' ? +c : c === '-' ? 1 : 0; return s % 10; };
  // Websites often squeeze the spaces in an element set, so rebuild the fixed columns from the fields.
  // The checksum ignores spaces, so it still catches a wrong digit.
  function columns(l) {
    const f = l.split(/\s+/), W = f[0] === '1' ? [1, 6, -8, 14, 10, 8, 8, 1, 5] : [1, 5, 8, 8, 7, 8, 8, 17];
    return l.length === 69 || f.length !== W.length ? l : f.map((s, i) => W[i] < 0 ? s.padEnd(-W[i]) : s.padStart(W[i])).join(' ');
  }
  function readTle(text) {                      // finds and checks a two-line element set in any pasted text
    const L = String(text).replace(/\s+(?=1 \d{5}[UCS] |2 \d{5} )/g, '\n').split(/\r?\n/).map(s => columns(s.trim()));
    const l1 = L.find(s => /^1 [ 0-9A-Z]{5}[UCS] /.test(s)), l2 = L.find(s => /^2 [ 0-9A-Z]{5} /.test(s));
    if (!l1 || !l2) throw Error('Paste both lines of the element set, starting with 1 and 2.');
    if (l1.length !== 69 || l2.length !== 69) throw Error('Each line should be 69 characters. Check that the whole line was copied.');
    if (checksum(l1) !== +l1[68] || checksum(l2) !== +l2[68]) throw Error('The checksum does not match, so a digit is wrong or missing.');
    if (l1.slice(2, 7) !== '59126' || l2.slice(2, 7) !== '59126') throw Error('That is satellite ' + l1.slice(2, 7).trim() + '. YAM-6 is 59126.');
    const rec = satellite.twoline2satrec(l1, l2);
    if (rec.error) throw Error('The orbit in this element set could not be read.');
    return { l1, l2, rec, epoch: (rec.jdsatepoch - 2440587.5) * DAY };
  }
  const api = { DAY, HALF_FOV, findPasses, groundTrack, imageStrip, reachKm, drift, readTle, geodetic, satAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Orbit = api;
})(typeof self !== 'undefined' ? self : this);
