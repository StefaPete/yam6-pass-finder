/* The map: fires, ground track, image footprint, hotspots, daily NASA imagery and forecast cloud. Leaflet underneath. */
(function (root) {
  'use strict';
  const L = root.L, RAD = Math.PI / 180, css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  let map, base, host, last, outline, pins, shapes, cloud, target, seen = false, onPick, onFire, nasaDate = '';
  const probe = document.createElement('i');       // resolves light-dark() colours for the canvas and SVG layers
  const colour = n => { probe.style.color = 'var(' + n + ')'; if (!probe.isConnected) (host || document.body).append(probe); return getComputedStyle(probe).color; };

  function start(el, world, pick, fire) {
    onPick = pick; onFire = fire; host = el.parentElement;
    map = L.map(el, { zoomControl: false, worldCopyJump: true, minZoom: 2, maxZoom: 14, attributionControl: true, zoomSnap: 0.5 }).setView([-5, 60], 2.5);
    L.control.zoom({ position: 'bottomright' }).addTo(map); L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
    map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
    map.createPane('land').style.zIndex = 150; map.createPane('cloud').style.zIndex = 350;
    const rings = world.map(([, rs]) => rs.map(d => { let x = d[0], y = d[1]; const p = [[y / 10, x / 10]]; for (let i = 2; i < d.length; i += 2) p.push([(y += d[i + 1]) / 10, (x += d[i]) / 10]); return p; }).map(r => [r]));
    outline = L.polygon(rings.flat(), { pane: 'land', renderer: L.canvas({ pane: 'land' }), interactive: false, weight: 1, color: colour('--edge'), fillColor: colour('--land'), fillOpacity: 1 }).addTo(map);
    pins = L.layerGroup().addTo(map); shapes = L.layerGroup().addTo(map);
    map.on('click', e => onPick(e.latlng.lat, ((e.latlng.lng + 180) % 360 + 360) % 360 - 180));
    new ResizeObserver(() => map.invalidateSize()).observe(el);
  }
  // Latest afternoon VIIRS image that should have reached NASA's server: overpass near 13:30 local, plus about 5 hours
  function imageDate(lon) {
    for (let d = 0; d < 4; d++) { const day = new Date(Date.now() - d * 864e5).toISOString().slice(0, 10); if (Date.parse(day) + (13.5 - lon / 15 + 5) * 36e5 < Date.now()) return day; }
  }
  function setBase(kind, lon) {
    const date = imageDate(lon || 0); if (base && base.kind === kind && (kind !== 'nasa' || date === nasaDate)) return date;
    if (base) map.removeLayer(base); nasaDate = date;
    const B = {
      map: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: '<a href="https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer">Esri World Topographic Map</a>: HERE, Garmin, Intermap, USGS, FAO, &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, GIS User Community' }],
      sat: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community' }],
      nasa: ['https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default/' + date + '/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg', { maxNativeZoom: 9, maxZoom: 14, attribution: 'VIIRS NOAA-20, ' + date + ': <a href="https://earthdata.nasa.gov/gibs">NASA GIBS</a>' }]
    }[kind];
    base = L.tileLayer(B[0], B[1]); base.kind = kind;
    base.on('tileload', () => { if (!seen) { seen = true; outline.setStyle({ fillOpacity: 0, opacity: 0 }); tint(); if (last) show(...last); } });   // outlines are only a stand-in when no tiles arrive
    base.addTo(map); if (seen) tint(); return date;
  }
  const tint = () => { host.dataset.base = base.kind; };      // track and frame colours follow the background, not the page theme (style.css)
  function fires(list, sel) {
    pins.clearLayers();
    list.forEach((f, i) => {
      const top = i < 30, on = f.key === sel, s = on ? 30 : top ? 26 : 12;
      L.marker([f.lat, f.lon], { icon: L.divIcon({ className: 'pin' + (on ? ' sel' : top ? '' : ' dim'), html: top ? String(i + 1) : '', iconSize: [s, s] }), zIndexOffset: on ? 900 : top ? 500 - i : 0, title: f.name, alt: f.name, keyboard: top })
        .on('click', () => onFire(f.key)).addTo(pins);
    });
  }
  // o: { rec, pass, lenKm, limit, hot: [[lat, lon, day]] }
  function show(lat, lon, o) {
    last = [lat, lon, o]; shapes.clearLayers(); const g = [];
    if (o.pass) {
      const p = o.pass, track = root.Orbit.groundTrack(o.rec, p.t, 7, 60), R = root.Orbit.reachKm(o.limit, p.alt);
      const side = s => track.map((q, i) => { const a = track[Math.max(0, i - 1)], b = track[Math.min(track.length - 1, i + 1)], k = Math.cos(q[0] * RAD); let dx = (((b[1] - a[1] + 540) % 360) - 180) * k, dy = b[0] - a[0]; const m = Math.hypot(dx, dy); return [q[0] - s * dx / m / 111.2, q[1] + s * dy / m / 111.2 / k]; });
      const near = pts => { let last = null; return pts.map(q => { let x = q[1]; if (last !== null) { while (x - last > 180) x -= 360; while (x - last < -180) x += 360; } else { while (x - lon > 180) x -= 360; while (x - lon < -180) x += 360; } last = x; return [q[0], x]; }); };
      L.polygon([...near(side(-R)), ...near(side(R)).reverse()], { stroke: false, fillColor: colour('--c'), fillOpacity: 0.12, interactive: false }).addTo(shapes);
      L.polyline(near(track), { color: colour('--c'), weight: 2.5, dashArray: '7 6', interactive: false }).addTo(shapes);
      const f = root.Orbit.imageStrip(o.rec, p, o.lenKm, 20); L.polygon(f, { color: colour('--a'), weight: 2.5, fillColor: colour('--a'), fillOpacity: 0.1, interactive: false }).addTo(shapes); g.push(...f);
    }
    for (const h of o.hot || []) L.circleMarker([h[0], h[1]], { radius: h[2] ? 3 : 4.5, stroke: true, weight: 1, color: '#5a1500', fillColor: h[2] ? '#ffb000' : '#ff3d00', fillOpacity: 0.9, interactive: false }).addTo(shapes);
    if (target) map.removeLayer(target);
    target = L.marker([lat, lon], { interactive: false, zIndexOffset: 1000, icon: L.divIcon({ className: 'cross', iconSize: [40, 40], html: '<svg width="40" height="40" fill="none"><g stroke="#fff" stroke-width="5"><circle cx="20" cy="20" r="9"/><path d="M20 0V13M20 27V40M0 20H13M27 20H40"/></g><g stroke="#13242e" stroke-width="2.2"><circle cx="20" cy="20" r="9"/><path d="M20 0V13M20 27V40M0 20H13M27 20H40"/></g></svg>' }) }).addTo(map);
  }
  const fit = (lat, lon, km) => map.fitBounds(L.latLng(lat, lon).toBounds(km * 1000), { animate: false });
  const world = list => { if (list.length > 1) map.fitBounds(list.slice(0, 12).map(f => [f.lat, f.lon]), { padding: [40, 40], maxZoom: 5, animate: false }); };
  function clearTarget() { last = null; shapes.clearLayers(); if (target) { map.removeLayer(target); target = null; } setCloud(null); }
  // grid: { lat0, lat1, lon0, lon1, nx, ny, v: rows from north to south of 0 to 100 or null }
  function setCloud(grid) {
    if (cloud) { map.removeLayer(cloud); cloud = null; } if (!grid) return;
    const c = document.createElement('canvas'), S = 24, W = (grid.nx - 1) * S, H = (grid.ny - 1) * S; c.width = W; c.height = H;
    const x = c.getContext('2d'), im = x.createImageData(W, H), at = (i, j) => grid.v[Math.min(grid.ny - 1, j) * grid.nx + Math.min(grid.nx - 1, i)];
    for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
      const fx = px / S, fy = py / S, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, q = (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v, k = (py * W + px) * 4;
      im.data[k] = 74 - q * 0.15; im.data[k + 1] = 79 - q * 0.16; im.data[k + 2] = 128 - q * 0.21; im.data[k + 3] = Math.max(0, Math.min(225, (q - 8) * 2.45));
    }
    x.putImageData(im, 0, 0);
    cloud = L.imageOverlay(c.toDataURL(), [[grid.lat0, grid.lon0], [grid.lat1, grid.lon1]], { pane: 'cloud', opacity: 0.8, interactive: false }).addTo(map);
  }
  root.FireMap = { start, setBase, fires, show, fit, world, setCloud, clearTarget, hasTiles: () => seen };
})(self);
