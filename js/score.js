/* The capture chance: fire still burning x clear sky x low haze. Shared by the page and the scan.
   "Still burning" is a logistic model fitted to the latest week of worldwide hotspots (scripts/scan-core.mjs).
   The weather, control-status and haze adjustments are judgement, not fitted; README says so. */
(function (root) {
  'use strict';
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  // Model from 16-23 December 2026, used only if a data file brings none. w: constant, log10 of steady heat,
  // share of the last 4 days above 100 MW, log10 of the latest day's heat, days ahead minus 3.
  // cap: how often the most promising cases really were still burning, so the model never promises more.
  const FALLBACK = {
    africa: { 20: { w: [-1.655, 1.337, 0.755, 0.667, -0.240], cap: 0.73 }, 60: { w: [-0.952, 1.934, 0.562, 0.600, -0.244], cap: 0.94 }, 100: { w: [-0.801, 2.334, 0.479, 0.690, -0.246], cap: 0.95 } },
    other: { 20: { w: [-2.276, 1.028, 0.447, 0.511, -0.110], cap: 0.22 }, 60: { w: [-1.645, 1.117, 0.566, 0.523, -0.061], cap: 0.36 }, 100: { w: [-1.555, 1.245, 0.880, 0.578, -0.041], cap: 0.50 } }
  };
  // Tropical African savanna burns steadily through its dry season; elsewhere fronts move and weather turns
  const group = (lat, lon) => lat > -25 && lat < 16 && lon > -18 && lon < 43 ? 'africa' : 'other';
  // heat: MW per day in the strip, latest day first
  function features(heat, lead) {
    const w = [0, 1, 2, 3].map(i => heat[i] || 0), s = [...w].sort((a, b) => a - b), steady = (s[1] + s[2]) / 2;
    return [1, Math.min(1, Math.log10(10 + steady) - 2), w.filter(v => v >= 100).length / 4, Math.min(1, Math.log10(10 + w[0]) - 2), clamp(lead, 1, 7) - 3];
  }
  const logit = (x, w) => 1 / (1 + Math.exp(-x.reduce((s, v, i) => s + v * w[i], 0)));
  // McArthur forest fire danger with a drought factor of 10: a rough guide to how hard a fire will run
  const fireDanger = w => 2 * Math.exp(-0.45 + 0.987 * Math.log(10) - 0.0345 * w.rh + 0.0338 * w.t + 0.0234 * w.wind);
  function burning(f, km, lead, w, model) {
    const m = ((model || {})[f.group] || {})[km] || FALLBACK[f.group][km], heat = km === 20 ? f.h : km === 60 ? f.h60 : f.h100;
    const p = clamp(logit(features(heat, lead), m.w), 0.01, m.cap); let odds = p / (1 - p);
    if (w) { const d = fireDanger(w); if (w.rain >= 5) odds *= 0.5; if (d < 8) odds *= 0.6; if (d >= 35 && f.group === 'other') odds *= 1.5; }
    const c = f.off && f.off.ctrl; if (c === 'being controlled') odds *= 0.6; if (c === 'controlled') odds *= 0.3;
    return clamp(odds / (1 + odds), 0.01, 0.95);
  }
  // Haze is judged from the air 150 km around, so that a fire's own smoke plume never counts against it
  const haze = around => around === null || around === undefined ? 1 : 1 - 0.4 * clamp((around - 0.3) / 0.9, 0, 1);
  const hazeWord = around => around < 0.3 ? 'low' : around < 0.7 ? 'moderate' : 'heavy';
  const smoke = (over, around) => over === null || around === null || over === undefined || around === undefined || over - around < 0.15 ? '' : over - around < 0.4 ? 'light' : 'thick';
  // Satellite fires with media evidence rank higher: three or more separate news stories count three times, one or two (or a report
  // checked by hand) twice. A report about bushfires in the wider district, or an incident that a fire service still has open, counts
  // 1.5 times. The capture chance itself stays as it is.
  function report(f) {
    const n = f.news ? f.news.n : 0, links = !!(f.note && f.note.links), region = links && !!f.note.region, told = links && !region, open = !!(f.off && f.off.ctrl !== 'controlled');
    return { n, told, region, by: f.off ? f.off.agency : '', weight: n >= 3 ? 3 : n || told ? 2 : region || open ? 1.5 : 1 };
  }
  const api = { FALLBACK, group, features, logit, fireDanger, burning, haze, hazeWord, smoke, report };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Score = api;
})(typeof self !== 'undefined' ? self : this);
