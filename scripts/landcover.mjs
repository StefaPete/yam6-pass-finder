// Landscape around each fire from NASA's yearly land-cover map (MODIS MCD12Q1, IGBP classes), read as a small picture from GIBS.
const CLASS = { '33,138,33': 'needleleaf forest', '49,204,49': 'evergreen forest', '152,204,49': 'larch forest', '150,250,150': 'deciduous forest', '141,186,141': 'mixed forest', '186,141,141': 'dense shrubland', '245,222,179': 'open shrubland', '218,235,157': 'wooded savanna', '255,213,0': 'savanna', '240,185,103': 'grassland', '71,131,181': 'wetland', '250,239,115': 'cropland', '255,0,0': 'built-up land', '153,147,86': 'farmland and bush mosaic', '255,255,255': 'snow', '191,191,189': 'bare ground', '134,202,227': 'water' };

export function describe(px) {
  const n = {}; let all = 0; for (const p of px) { const c = CLASS[p]; if (!c || c === 'water') continue; n[c] = (n[c] || 0) + 1; all++; }
  if (all < 40) return null;
  const s = Object.entries(n).map(([k, v]) => [k, 100 * v / all]).sort((a, b) => b[1] - a[1]), crop = Math.round((100 * (n.cropland || 0) + 50 * (n['farmland and bush mosaic'] || 0)) / all);
  const text = s[1] && s[0][1] < 75 && s[1][1] >= 20 ? s[0][0] + ' and ' + s[1][0] : s[0][0];
  return { text: text[0].toUpperCase() + text.slice(1), crop };
}
export function landUrl(f) {
  const h = 0.09, w = h / Math.max(0.15, Math.cos(f.lat * Math.PI / 180)), year = new Date().getUTCFullYear() - 2, n = v => v.toFixed(4);
  return `https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.1.1&LAYERS=MODIS_Combined_L3_IGBP_Land_Cover_Type_Annual&STYLES=&FORMAT=image/png&TRANSPARENT=true&SRS=EPSG:4326&WIDTH=48&HEIGHT=48&TIME=${year}-01-01&BBOX=${n(f.lon - w)},${n(f.lat - h)},${n(f.lon + w)},${n(f.lat + h)}`;
}
export async function landCover(list, cache, { attempt, landPixels }) {
  const key = f => 'land ' + f.lat.toFixed(1) + ',' + f.lon.toFixed(1), todo = list.filter(f => !cache[key(f)]);
  await attempt(`land cover, ${todo.length} new`, async () => {
    let bad = 0;                             // a picture that fails is tried again in the next scan
    for (let i = 0; i < todo.length && bad < 20; i += 6) await Promise.all(todo.slice(i, i + 6).map(async f => { try { const d = describe(await landPixels(f)); if (d) cache[key(f)] = d; } catch { bad++; } }));
    if (bad) throw Error(bad + ' pictures failed');
  });
  for (const f of list) if (cache[key(f)]) f.land = cache[key(f)];
}
