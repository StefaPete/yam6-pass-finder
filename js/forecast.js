/* Clear-sky chance, weather, haze and smoke at given places and hours, from Open-Meteo. Shared by the page and the scan. */
(function (root) {
  'use strict';
  const MODELS = ['ecmwf_ifs025', 'gfs025', 'icon_global', 'gem_global', 'ukmo_global_ensemble_20km'], HOUR = 36e5, RING = 1.35;   // degrees, about 150 km
  const hourOf = t => new Date(Math.round(t / HOUR) * HOUR).toISOString().slice(0, 16), list = j => Array.isArray(j) ? j : [j];
  const middle = a => { const s = a.filter(v => v !== null && v !== undefined).sort((x, y) => x - y), n = s.length; return n < 2 ? null : (s[(n - 1) >> 1] + s[n >> 1]) / 2; };

  // pts: [{ lat, lon, t }], json(url): fetches and parses. One record per point; anything a service did not deliver stays null.
  // clear: % of forecasts with under 30% cloud, lo and hi: the same by weather centre, n: number of forecasts,
  // aod: aerosol over the target, bg: aerosol 150 km around it, g: cloud total, low, middle, high from GFS
  async function sky(json, pts, layers) {
    const H = pts.map(p => hourOf(p.t)), now = hourOf(Date.now()), at = 'latitude=' + pts.map(p => p.lat) + '&longitude=' + pts.map(p => p.lon) + '&timezone=UTC', one = `&start_hour=${H}&end_hour=${H}`;
    const ring = pts.flatMap(p => { const e = RING / Math.max(0.3, Math.cos(p.lat * Math.PI / 180)); return [[0, 0], [RING, 0], [-RING, 0], [0, e], [0, -e]].map(([a, b]) => [Math.max(-89, Math.min(89, p.lat + a)).toFixed(2), (((p.lon + b + 180) % 360 + 360) % 360 - 180).toFixed(2)]); });
    const out = pts.map(p => ({ t: p.t, clear: null, n: null, lo: null, hi: null, aod: null, bg: null, t2: null, rh: null, wind: null, rain: null }));
    const [e, w, a, g] = await Promise.allSettled([
      json(`https://ensemble-api.open-meteo.com/v1/ensemble?${at}&hourly=cloud_cover&models=${MODELS}${one}`),
      json(`https://api.open-meteo.com/v1/forecast?${at}&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation&start_hour=${H.map(h => h < now ? h : now)}&end_hour=${H}`),
      json(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${ring.map(r => r[0])}&longitude=${ring.map(r => r[1])}&hourly=aerosol_optical_depth&forecast_days=6&timezone=UTC`),
      layers ? json(`https://api.open-meteo.com/v1/forecast?${at}&hourly=cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high&models=gfs_seamless${one}`) : null]);
    if (e.status === 'fulfilled') list(e.value).forEach((r, i) => {
      const all = [], by = {};
      for (const [k, v] of Object.entries(r.hourly)) if (k !== 'time' && v[0] !== null && v[0] !== undefined) { all.push(v[0]); const m = MODELS.find(x => k.includes(x)) || k; (by[m] = by[m] || []).push(v[0]); }
      if (!all.length) return;
      const share = x => Math.round(100 * x.filter(v => v < 30).length / x.length), s = Object.values(by).map(share);
      Object.assign(out[i], { clear: share(all), n: all.length, lo: Math.min(...s), hi: Math.max(...s) });
    });
    if (w.status === 'fulfilled') list(w.value).forEach((r, i) => {
      const h = r.hourly, x = h.time.length - 1; if (x < 0 || h.relative_humidity_2m[x] === null) return;
      Object.assign(out[i], { t2: Math.round(h.temperature_2m[x]), rh: Math.round(h.relative_humidity_2m[x]), wind: Math.round(h.wind_speed_10m[x]), rain: +h.precipitation.reduce((s, v) => s + (v || 0), 0).toFixed(1) });
    });
    if (a.status === 'fulfilled') { const q = list(a.value); pts.forEach((p, i) => {
      const v = [0, 1, 2, 3, 4].map(k => { const h = q[i * 5 + k].hourly, x = h.time.indexOf(H[i]); return x < 0 ? null : h.aerosol_optical_depth[x]; }); if (v[0] === null || v[0] === undefined) return;
      const b = middle(v.slice(1)); out[i].aod = +v[0].toFixed(2); out[i].bg = b === null ? null : +b.toFixed(2);
    }); }
    if (g.status === 'fulfilled' && g.value) list(g.value).forEach((r, i) => { const h = r.hourly; if (h.cloud_cover[0] !== null) out[i].g = [h.cloud_cover[0], h.cloud_cover_low[0], h.cloud_cover_mid[0], h.cloud_cover_high[0]]; });
    out.failed = [['cloud', e], ['weather', w], ['haze', a]].filter(x => x[1].status !== 'fulfilled').map(x => x[0] + ': ' + (x[1].reason && x[1].reason.message || 'failed'));
    if (out.failed.length === 3) throw Error(out.failed[0]);
    return out;
  }
  const api = { hourOf, sky };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Forecast = api;
})(typeof self !== 'undefined' ? self : this);
