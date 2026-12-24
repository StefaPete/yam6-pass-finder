// Stands in for every outside service, using the real response formats, so the whole scan can run offline:
//   FAST=1 node --import ./tests/mock-fetch.mjs scripts/scan.mjs
import { zip, row } from './gdelt.mjs';
const HOUR = 36e5, T = Math.floor(Date.now() / HOUR) - 3, rnd = (s => () => (s = s * 16807 % 2147483647) / 2147483647)(11);
const stamp = h => { const d = new Date(h * HOUR).toISOString(); return [d.slice(0, 10), d.slice(11, 13) + d.slice(14, 16)]; };
const csv = seed => {
  const L = ['latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,confidence,version,bright_ti5,frp,daynight'];
  const put = (la, lo, h, f) => { const [d, t] = stamp(h); L.push([la.toFixed(5), lo.toFixed(5), 330, .4, .4, d, t, 'N21', 'nominal', '2.0NRT', 290, f.toFixed(2), 'D'].join()); };
  for (let d = 0; d < 7; d++) {
    for (let i = 0; i < 90; i++) put(-29.88 + rnd() * .08, 131.5 - d * .03 + rnd() * .1, T - d * 24 - 9, 14);
    for (let k = 0; k < 420; k++) { const la = 4 + rnd() * 6, lo = -10 + (k * 7.31 + seed) % 44; if (rnd() < .55) for (let i = 0; i < 8; i++) put(la + rnd() * .1, lo + rnd() * .1, T - d * 24 - 8 - rnd() * 4, 4 + rnd() * 20); }
    for (let k = 0; k < 60; k++) { const la = 5 + k * .08, lo = 15 + (k * 3.7) % 18; for (let i = 0; i < 14; i++) put(la + rnd() * .1, lo + rnd() * .1, T - d * 24 - 9, 10 + rnd() * 20); }
    for (let k = 0; k < 160; k++) { const la = -40 + rnd() * 25, lo = 115 + rnd() * 35; for (let i = 0; i < 5; i++) put(la + rnd() * .05, lo + rnd() * .05, T - d * 24 - 9, 5 + rnd() * 25); }
    for (let i = 0; i < 12; i++) put(9.64 + Math.round(rnd() * 2) * .0036, -63.63 + Math.round(rnd() * 2) * .0036, T - d * 24 - 7, 20);
  }
  return L.join('\n');
};
const PNG = { car: 'iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAAXElEQVRoge3PMRGAQBAEwXOLRoTgAwePh08aigk63KqdWdesL5vd4X0e/Py/A96iAK0ArQCtAK0ArQCtAK0ArQCtAK0ArQCtAK0ArQCtAK0ArQCtAK0ArQCtAO0BMrls8KF3KB8AAAAASUVORK5CYII=' };
const hours = (n, f) => { const t0 = Math.floor(Date.now() / 864e5) * 24, time = [], v = {}; for (let i = 0; i < n; i++) { time.push(new Date((t0 + i) * HOUR).toISOString().slice(0, 16)); for (const k in f) (v[k] ||= []).push(f[k](i)); } return { time, ...v }; };
const gd = (id, la, lo, ha) => ({ geometry: { coordinates: [lo, la] }, properties: { eventid: id, country: 'x', fromdate: '2026-12-16T00:00:00', todate: new Date(Date.now() - 864e5).toISOString().slice(0, 19), severitydata: { severity: ha }, url: { report: 'https://www.gdacs.org/report.aspx?eventid=' + id + '&eventtype=WF' } } });
const down = (process.env.DOWN || '').split(',').filter(Boolean);
globalThis.fetch = async (url, o = {}) => {
  url = String(url); const q = new URL(url).searchParams, n = (q.get('latitude') || '').split(',').length, many = f => { const a = Array.from({ length: n }, (_, i) => f(i)); return n === 1 ? a[0] : a; };
  const J = x => new Response(JSON.stringify(x), { status: 200 });
  if (down.some(d => url.includes(d))) return new Response('service down', { status: 503 });
  if (url.includes('J2_VIIRS')) return new Response(csv(0)); if (url.includes('J1_VIIRS')) return new Response(csv(1)); if (url.includes('SUOMI')) return new Response('gone', { status: 404 });
  if (url.includes('satnogs')) return J([{ tle0: '0 YAM-6', tle1: '1 59126U 24043AE  26357.37468536  .00003842  00000-0  98395-4 0  9996', tle2: '2 59126  97.5773 144.5349 0006425 271.2790  88.7719 15.40035868156404' }]);
  if (url.includes('ivanstanojevic')) return J({ line1: '1 59126U 24043AE  26356.14014463  .00003651  00000+0  93648-4 0  9999', line2: '2 59126  97.5770 143.2563 0006424 276.7814  83.2701 15.40026341156217' });
  if (url.includes('gdacs')) return J({ features: q.get('pagenumber') === '1' ? [gd(1034570, -29.94, 131.4, 39978), gd(1, 7.1, 20.2, 6000)] : [] });
  if (url.includes('nominatim')) return J({ address: +q.get('lat') < 0 ? { state: 'South Australia', country: 'Australia', country_code: 'au' } : { county: 'Fangak', state: 'Jonglei', country: 'South Sudan', country_code: 'ss' } });
  if (url.includes('gdeltproject')) {          // three stories near one savanna fire in the newest English file, none elsewhere
    const d = url.match(/(\d{14})/)[1], fresh = Date.now() - Date.parse(d.replace(/(....)(..)(..)(..)(..)(..)/, '$1-$2-$3T$4:$5:$6Z')) < 2 * HOUR && !url.includes('translation');
    return new Response(zip(fresh ? ['Bush fire destroys farms', 'Bushfires spread near town', 'Fire service warns of bushfires'].map((t, i) => row('NATURAL_DISASTER_BUSHFIRE,100', '4#Town, Region, Country#XX#XX01#1#7.7#29.2#-1#140', t, { d, url: 'https://news.example/' + i, site: 'news.example' })).join('\n') : ''));
  }
  if (url.includes('overpass')) { const k = (decodeURIComponent(o.body).match(/is_in/g) || []).length; return J({ elements: Array.from({ length: k }, (_, i) => i % 3 ? [{ type: 'end', tags: { n: '1' } }] : [{ type: 'area', tags: { name: 'Parc National X', 'name:en': 'X National Park', boundary: 'national_park', protect_class: '2' } }, { type: 'end', tags: { n: '1' } }]).flat() }); }
  if (url.includes('gibs')) return new Response(Buffer.from(PNG.car, 'base64'));
  if (url.includes('ensemble-api')) return J(many(i => ({ hourly: { time: [q.get('start_hour').split(',')[i]], ...Object.fromEntries(Array.from({ length: 12 }, (_, m) => ['cloud_cover_member' + m + '_' + ['ecmwf_ifs025', 'gfs025', 'icon_global'][m % 3], [m * 9 % 100]])) } })));
  if (url.includes('air-quality')) return J(many(() => ({ hourly: hours(144, { aerosol_optical_depth: i => i > 120 ? null : .4 }) })));
  if (url.includes('open-meteo')) return J(many(() => ({ hourly: hours(192, { temperature_2m: () => 37.6, relative_humidity_2m: () => 12, wind_speed_10m: () => 14.4, precipitation: () => 0 }) })));
  if (url.includes('data.eso.sa')) return J([{ id: 'F2612160173', agency: 'CFS', incident: { status: 'Going', type: 'GRASS FIRE', level: 'L1' }, location: { name: 'OOLDEA', coordinates: { lat: '-29.9166', lon: '131.3349' } }, reported: { date: '16/12/2026', time: '20:58' }, resources: { ground: 0, aircraft: 0 } }]);
  if (url.includes('rfs.nsw')) return J({ features: [{ geometry: { type: 'GeometryCollection', geometries: [{ type: 'Point', coordinates: [148.973, -31.988] }] }, properties: { title: 'IRONBARK RIDGE', description: 'ALERT LEVEL: Advice <br />LOCATION: MOUNT CARL RD <br />STATUS: Being controlled <br />TYPE: Bush Fire <br />FIRE: Yes <br />SIZE: 2128 ha <br />' } }] });
  if (url.includes('emergency.vic')) return J({ features: [{ geometry: { type: 'Point', coordinates: [143.78, -37.768] }, properties: { feedType: 'incident', category1: 'Fire', category2: 'Bushfire', status: 'Not Yet Under Control', sourceTitle: 'Enfield - Grubbed Rd', sizeFmt: '1988 Ha.', created: '2026-12-22T01:40:00Z' } }] });
  if (url.includes('emergency.wa')) return J({ incidents: [{ 'incident-type': 'Bushfire', 'incident-status': 'Monitoring', suburbs: ['INGGARDA'], location: { latitude: -24.73, longitude: 113.73 }, 'start-date-time': '2026-12-23T17:16:32+08:00' }] });
  if (url.includes('alert.tas')) return J({ features: [{ geometry: { type: 'GeometryCollection', geometries: [{ type: 'Point', coordinates: [147.9083, -39.7978] }] }, properties: { id: 'a', feedType: 'incident', type: { name: 'Bushfire' }, status: { name: 'Not Under Control' }, created: '2026-11-19T00:34:41+00:00', burntArea: null } }, { geometry: { type: 'Point', coordinates: [147.93, -39.83] }, properties: { feedType: 'warning', type: { name: 'Bushfire' }, area: 'North Flinders Island', incident: { id: 'a' } } }] });
  throw Error('unexpected address ' + url);
};
