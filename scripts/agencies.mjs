// Official bushfire incidents from Australian agencies that publish an open feed: name, status, size, start.
const title = s => String(s || '').toLowerCase().replace(/(^|[\s(/-])([a-z])/g, (m, a, b) => a + b.toUpperCase()).trim();
export function control(s) {
  s = String(s || '').toLowerCase();
  if (/not (yet )?(under )?control|out of control|uncontrolled|not yet/.test(s)) return 'going';
  if (/being controlled|contained|monitor|on scene/.test(s)) return 'being controlled';
  if (/under control|controlled|patrol|safe|complete|closed/.test(s)) return 'controlled';
  return 'going';
}
const point = g => { if (!g) return null; if (g.type === 'Point') return g.coordinates; for (const x of g.geometries || g.features || []) { const p = point(x.geometry || x); if (p) return p; } return null; };
const make = (agency, url, name, status, lat, lon, ha, since, extra = '') => ({ agency, url, name, status: title(status).replace(/^(.)(.*)$/, (m, a, b) => a + b.toLowerCase()) + extra, ctrl: control(status), lat: +lat, lon: +lon, ha: Math.round(+ha || 0), since: since ? String(since).slice(0, 10) : null });

export async function officialFires(get, attempt) {
  const out = [], opt = { tries: 2, timeout: 40e3 };
  await attempt('SA CFS', async () => {
    for (const x of await get('https://data.eso.sa.gov.au/feeds/prod/cfs_current_incidents.json', opt)) {
      if (!/fire/i.test(x.incident?.type || '') || /building|vehicle|structure/i.test(x.incident.type)) continue;
      const r = x.resources || {}, none = r.ground === 0 && r.aircraft === 0;
      out.push(make('SA CFS', 'https://www.cfs.sa.gov.au/', title(x.location.name), x.incident.status, x.location.coordinates.lat, x.location.coordinates.lon, 0, x.reported?.date?.split('/').reverse().join('-'), none ? ', no crews or aircraft assigned' : ''));
    }
  });
  await attempt('NSW RFS', async () => {
    for (const x of (await get('https://www.rfs.nsw.gov.au/feeds/majorIncidents.json', opt)).features) {
      const d = x.properties.description || '', f = k => (d.match(new RegExp(k + ': ([^<]+)')) || [])[1]?.trim(), p = point(x.geometry); if (!p || !/fire/i.test(f('TYPE') || '')) continue;
      out.push(make('NSW RFS', 'https://www.rfs.nsw.gov.au/fire-information/fires-near-me', title(x.properties.title), f('STATUS'), p[1], p[0], (f('SIZE') || '').replace(/[^\d.]/g, ''), null));
    }
  });
  await attempt('VicEmergency', async () => {
    for (const x of (await get('https://emergency.vic.gov.au/public/events-geojson.json', opt)).features) {
      const p = x.properties, c = point(x.geometry); if (!c || p.feedType !== 'incident' || p.category1 !== 'Fire' || !/bushfire|grass|scrub|forest/i.test(p.category2 || '')) continue;
      out.push(make('VicEmergency', 'https://emergency.vic.gov.au/respond/', p.sourceTitle || p.location, p.status, c[1], c[0], parseFloat(p.sizeFmt) || 0, p.created));
    }
  });
  await attempt('Emergency WA', async () => {
    for (const x of (await get('https://api.emergency.wa.gov.au/v1/incidents', opt)).incidents) {
      if (x['incident-type'] !== 'Bushfire' || !x.location) continue;
      out.push(make('Emergency WA', 'https://www.emergency.wa.gov.au/', title((x.suburbs || [])[0] || 'Bushfire'), x['incident-status'], x.location.latitude, x.location.longitude, 0, x['start-date-time']));
    }
  });
  await attempt('TasALERT', async () => {
    const F = (await get('https://alert.tas.gov.au/data/data.geojson', opt)).features;
    for (const x of F) {
      const p = x.properties, c = point(x.geometry); if (!c || p.feedType !== 'incident' || !/bushfire|vegetation/i.test(p.type?.name || '')) continue;
      const w = F.find(q => q.properties.feedType === 'warning' && q.properties.incident?.id === p.id && q.properties.area && /bushfire/i.test(q.properties.type?.name || ''));
      out.push(make('TasALERT', 'https://alert.tas.gov.au/', w ? w.properties.area : 'Tasmanian bushfire ' + (p.number || ''), p.status?.name || p.status, c[1], c[0], p.burntArea?.value || p.burntArea || 0, p.created));
    }
  });
  return out.filter(x => isFinite(x.lat) && isFinite(x.lon) && Date.now() - (x.since ? Date.parse(x.since) : Date.now()) < 120 * 864e5);
}
