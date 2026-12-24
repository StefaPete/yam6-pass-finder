/* The page: ranked fires, one target at a time, live forecasts. Needs orbit.js, score.js, forecast.js, map.js. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id), { DAY, HALF_FOV } = Orbit, HOUR = 36e5, RAD = Math.PI / 180;
  const HOST = location.hostname.match(/^([\w-]+)\.github\.io$/i), REPO = HOST ? HOST[1] + '/' + location.pathname.split('/')[1] : 'StefaPete/yam6-pass-finder';   // forks read their own scan
  const SITE = HOST ? '' : `https://${REPO.split('/')[0].toLowerCase()}.github.io/${REPO.split('/')[1]}/`, WEB = SITE ? ` <a href="${SITE}" target="_blank" rel="noopener">Open the web version</a>` : '';
  const FEED = 'https://raw.githubusercontent.com/' + REPO + '/main/data/fires.json', TLE_API = 'https://tle.ivanstanojevic.me/api/tle/59126';
  const STORED = '1 59126U 24043AE  26357.37468536  .00003842  00000-0  98395-4 0  9996\n2 59126  97.5773 144.5349 0006425 271.2790  88.7719 15.40035868156404';

  // ---- small helpers
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const link = (u, t) => /^https?:\/\//.test(u || '') ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>` : esc(t);
  const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', CITY = TZ.split('/').pop().replace(/_/g, ' ');
  const fmt = (t, tz, o) => new Date(t).toLocaleString('en-AU', { timeZone: tz, ...o });
  const date = (t, tz) => fmt(t, tz, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
  const iso = t => new Date(t).toISOString(), utc = (t, s) => date(t, 'UTC') + ', ' + iso(t).slice(11, s ? 19 : 16) + ' UTC';
  const local = (t, s) => date(t, TZ) + ', ' + fmt(t, TZ, { hour: 'numeric', minute: '2-digit', ...(s ? { second: '2-digit' } : {}) }) + ' ' + CITY;
  const span = ms => { const m = Math.max(0, Math.round(ms / 6e4)), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60); return d ? `${d} d ${h} h` : h ? `${h} h ${m % 60} min` : `${m} min`; };
  const num = n => Math.round(n).toLocaleString('en-AU'), round5 = p => Math.round(p * 20) * 5, LOW = 0.025, pct = p => p < LOW ? 'under 5%' : round5(p) + '%';
  const WAY = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'], way = b => WAY[Math.round(b / 45) % 8];
  const html = (el, h) => { if (el.was !== h) { el.innerHTML = h; el.was = h; } };       // unchanged parts keep their focus
  const coord = (la, lo) => la.toFixed(3) + ', ' + lo.toFixed(3);
  const store = { get(k) { try { return JSON.parse(localStorage.getItem('yam6.' + k)); } catch { return null; } }, set(k, v) { try { v === null ? localStorage.removeItem('yam6.' + k) : localStorage.setItem('yam6.' + k, JSON.stringify(v)); } catch { } } };
  async function json(url, ms = 25000) { const c = new AbortController(), k = setTimeout(() => c.abort(), ms); try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw Error('HTTP ' + r.status); return await r.json(); } finally { clearTimeout(k); } }

  // ---- state
  let S = { tab: 'fires', open: false, fire: null, lat: null, lon: null, lim: 20, len: 20, win: 'task', region: 'all', order: 'news', night: false, base: 'map', cloud: true };
  let DATA = null, FIRES = [], ranked = [], show = 12, tle, T = null, nPass = 3, online = null;
  const keep = () => store.set('v2', S);

  // ---- fire data
  const CC = { au: 'AU NZ PG FJ NC VU SB', na: 'US CA MX GL', sa: 'AR BO BR CL CO EC FK GF GY PY PE SR UY VE BZ CR SV GT HN NI PA CU DO HT JM PR TT BS', eu: 'AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT LV LT LU MT MD ME NL MK NO PL PT RO RS SK SI ES SE CH UA GB XK', af: 'DZ AO BJ BW BF BI CV CM CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU MA MZ NA NE NG RW ST SN SC SL SO ZA SS SD TZ TG TN UG ZM ZW EH RE YT' };
  const regionOf = f => { for (const k in CC) if (f.cc && CC[k].includes(f.cc)) return k; return 'as'; };
  function load(d) {
    if (!d || !Array.isArray(d.fires) || (DATA && Date.parse(d.made) <= Date.parse(DATA.made))) return false;
    DATA = d; DATA.seen = Date.parse(d.hotspots); const made = Date.parse(d.made), used = {};
    FIRES = d.fires.map(f => {
      const n = f.note || {}, o = { ...f, key: f.lat.toFixed(2) + ',' + f.lon.toFixed(2) };
      o.name = n.name || (f.off && f.off.name) || f.park || f.town || f.local || 'Unnamed fire';
      if (used[o.name] && f.park && f.town) o.name = f.park + ', ' + f.town.replace(/^Near/, 'near');
      if (used[o.name]) o.name += ' ' + (++used[o.name]); else used[o.name] = 1;
      const parts = [f.park, f.town, f.local, f.region, f.country].filter((x, i, a) => x && !o.name.includes(x) && a.indexOf(x) === i);
      o.place = n.place || parts.join(', '); o.land = n.land || (f.land && f.land.text) || 'Not mapped';
      const told = n.since || (f.off && f.off.since), seen = [f.gd && f.gd.since, f.first].filter(Boolean).sort()[0], since = told || seen; o.since = since ? Date.parse(since) : null;
      o.week = !told && f.older && seen === f.first; o.atLeast = n.since ? n.atLeast : o.week;        // week: already burning when the 7-day hotspot record starts
      o.size = n.size ? { text: n.size, ha: null, src: 'news reports' } : f.off && f.off.ha ? { ha: f.off.ha, src: f.off.agency } : f.gd ? { ha: f.gd.ha, src: 'GDACS' } : { ha: f.ha, src: 'hotspots of the past 7 days' };
      o.sky = f.p.filter(p => p[2] !== null || p[8] !== null).map(p => ({ t: Date.parse(p[0] + 'Z'), clear: p[2], n: p[3], lo: p[4], hi: p[5], aod: p[6], t2: p[7], rh: p[8], wind: p[9], rain: p[10], bg: p[11] ?? null, made }));
      return o;
    });
    return true;
  }
  const days = f => f.since ? Math.max(1, Math.round((Date.now() - f.since) / DAY)) : null;
  const burningFor = f => f.week ? '7+ days' : days(f) === null ? 'unknown' : days(f) + (f.atLeast ? '+' : '') + (days(f) === 1 ? ' day' : ' days');
  const sizeOf = f => f.size.text || num(f.size.ha) + ' ha';
  const skyAt = (list, t) => { let b = null; for (const s of list || []) if (Math.abs(s.t - t) < 25 * 6e4 && (!b || s.made > b.made)) b = s; return b; };

  // Capture chance for one fire and one pass: still burning x clear sky x little haze
  function judge(f, p, len = S.len) {
    const s = skyAt(f.sky, p.t), w = s && s.rh != null ? { t: s.t2, rh: s.rh, wind: s.wind, rain: s.rain } : null;
    const lead = (p.t - DATA.seen) / DAY, burn = Score.burning(f, len, lead, w, DATA.model), clear = s && s.clear != null ? s.clear / 100 : null, hz = Score.haze(s && s.bg);
    return { s, lead, burn, clear, haze: hz, chance: burn * (clear === null ? 0.5 : clear) * hz };
  }
  function rank() {
    const now = Date.now(), [a, b] = S.win === 'task' ? [2, 5] : [0, 7], stamp = Math.floor(now / HOUR) + '|' + tle.epoch;
    ranked = [];
    for (const f of FIRES) {
      if (S.region !== 'all' && regionOf(f) !== S.region) continue;
      if (f.stamp !== stamp) {             // the scan already worked out the coming passes; redo them only when it is old
        f.all = now - Date.parse(DATA.made) < 1.5 * DAY ? f.p.map(q => ({ t: Date.parse(q[0] + 'Z'), offNadir: q[1] })) : Orbit.findPasses(tle.rec, f.lat, f.lon, { from: now, days: 7.2, limit: 30, count: 9, night: false }).passes;
        f.stamp = stamp;
      }
      const best = f.all.filter(p => p.t >= now + a * DAY && p.t <= now + b * DAY && p.offNadir <= S.lim).map(p => ({ p, j: judge(f, p) })).sort((x, y) => y.j.chance - x.j.chance)[0];
      const rep = Score.report(f); if (best && (S.order !== 'only' || rep.any)) ranked.push({ f, rep, tier: S.order !== 'news' ? 0 : !rep.any ? 1 : best.j.chance < LOW ? 2 : 0, ...best });
    }
    ranked.sort((x, y) => x.tier - y.tier || y.j.chance - x.j.chance);      // reported fires, satellite only, reported but hardly a chance
  }

  // ---- fire list
  const count = n => n + (n === 1 ? ' story' : ' stories'), told = (r, o) => [r.n ? `In the news (${count(r.n)})` : r.told ? 'In the news' : r.region ? 'District in the news' : '', r.by ? `${r.by} incident` : ''].filter(Boolean).join(', ') + (o && o.status ? ': ' + o.status[0].toLowerCase() + o.status.slice(1) : '');
  const plume = s => { const w = s && Score.smoke(s.aod, s.bg); return w ? `, ${w} smoke plume forecast` : ''; };
  function drawList() {
    rank(); const n = ranked.length, top = ranked.reduce((b, r, i) => r.j.chance > ranked[b].j.chance ? i : b, 0), now = Date.now(), w = S.win === 'task' ? [2, 5] : [0, 7];
    $('lead').textContent = n ? `${n} ${S.order === 'only' ? 'reported' : 'active'} ${n === 1 ? 'fire' : 'fires'} YAM-6 can image between ${date(now + w[0] * DAY, TZ)} and ${date(now + w[1] * DAY, TZ)}${S.order !== 'news' ? ', best chance first.' : '. Fires reported by the media or a fire service come first.' + (top > 0 && ranked[top].j.chance >= LOW ? ` The best capture chance is ${pct(ranked[top].j.chance)}, for fire ${top + 1}.` : '')}` : S.order === 'only' ? 'No reported fire is within reach in this period. Show all fires, or change the region or period.' : 'No active fire is within reach in this period. Allow a wider off-nadir angle, or change the region or period.';
    $('fsum').textContent = `Up to ${S.lim}° off-nadir, images ${S.len} km long`;
    const card = ({ f, p, j, rep }, i) => `<li${S.open && S.fire === f.key ? ' aria-current="true"' : ''}><button type="button" data-key="${esc(f.key)}"><span class="num">${i + 1}</span><span class="fn">${esc(f.name)}</span><span class="pct">${pct(j.chance)}<small>${j.clear === null ? 'cloud unknown' : 'chance'}</small></span>
<span class="place">${esc(f.place)}${f.place ? '. ' : ''}${coord(f.lat, f.lon)}</span>
<span class="facts">Burning ${esc(burningFor(f))}, ${esc(sizeOf(f))}, ${esc(f.land.toLowerCase())}</span>${told(rep) ? `
<span class="rep">${esc(told(rep, f.off))}</span>` : ''}
<span class="when"><b>${utc(p.t)}</b>, ${p.offNadir.toFixed(0)}° off-nadir${j.clear === null ? '' : `, ${Math.round(j.clear * 100)}% clear sky`}${plume(j.s)}</span></button></li>`;
    const cards = k => { const c = ranked.slice(0, show).map((r, i) => r.tier === k ? card(r, i) : '').join(''); return c && `<ol start="${ranked.findIndex(r => r.tier === k) + 1}">${c}</ol>`; }, faint = ranked.filter(r => r.tier === 2), part = (title, c) => c && `<h3>${title}</h3>${c}`;
    html($('list'), S.order !== 'news' || !n ? cards(0) : `<h3>Reported by the media or a fire service</h3>${cards(0) || (faint.length ? '' : '<p class="soft">None in this region and period.</p>')}${faint.length ? `
<p class="soft">${cards(0) ? 'Also reported, but' : 'Reported, but all'} with under 5% chance: ${faint.map(r => `<button type="button" class="link" data-key="${esc(r.f.key)}">${esc(r.f.name)}</button>`).join('; ')}.</p>` : ''}${part('Seen by satellite only', cards(1))}${part('Reported, but with under 5% chance', cards(2))}`);
    $('more').hidden = n <= show; $('csvList').hidden = !n;
    const old = (now - DATA.seen) / DAY;
    html($('fnote'), `Hotspots up to ${local(DATA.seen)}, ${span(now - DATA.seen)} ago.${old > 2 ? ' That is too old for tasking.' + WEB : ''} The chance covers three things together: the fire still burning strongly inside the image, a clear sky and little haze.`);
    FireMap.fires(ranked.map(r => r.f), S.open ? S.fire : null);
  }

  // ---- one target
  function open(o) {                                   // o: { key } for a fire, or { lat, lon } for a typed place
    const r = o.key && ranked.find(x => x.f.key === o.key), f = o.key ? FIRES.find(x => x.key === o.key) : null; if (o.key && !f) return false;
    S.open = true; S.fire = f ? f.key : null; S.lat = f ? f.lat : +o.lat.toFixed(5); S.lon = f ? f.lon : +(((o.lon + 180) % 360 + 360) % 360 - 180).toFixed(5); nPass = 3; keep();
    if (!f) { $('lat').value = S.lat; $('lon').value = S.lon; }
    T = { f, lat: S.lat, lon: S.lon, sky: f ? f.sky : [], i: 0, want: r ? r.p.t : null };
    compute(); layout(); drawTarget(); drawMap(true); refreshSky(); return true;
  }
  function compute() {
    let r, k = -1;
    for (; ; nPass += 3) {                 // the pass the list recommends must be among those shown
      r = Orbit.findPasses(tle.rec, T.lat, T.lon, { from: Date.now(), days: 60, limit: S.lim, count: nPass, night: S.night });
      k = T.want ? r.passes.findIndex(p => Math.abs(p.t - T.want) < 10 * 6e4) : 0; const last = r.passes[r.passes.length - 1];
      if (k >= 0 || !last || last.t > T.want || nPass > 12) break;
    }
    T.passes = r.passes; T.hidden = r.hidden; T.i = k >= 0 && r.passes.length ? k : 0;
  }
  function close() { S.open = false; S.fire = null; T = null; keep(); FireMap.clearTarget(); $('legend').hidden = true; layout(); drawList(); if (S.tab === 'fires') FireMap.world(ranked.map(r => r.f)); }
  function layout() {
    const fires = S.tab === 'fires';
    $('tabF').setAttribute('aria-selected', fires); $('tabP').setAttribute('aria-selected', !fires);
    $('viewF').hidden = !fires || S.open; $('viewP').hidden = fires; $('target').hidden = !S.open; $('back').hidden = !fires; $('cloudChk').hidden = !S.open;
    $(S.open ? 'slotT' : 'slotF').append($('settings'));       // one set of controls, shown wherever the person is
  }
  const row = (name, p, cls = '') => `<div class="${cls}"><span>${name}</span><span class="bar"><i style="width:${Math.max(2, Math.round(p * 100))}%"></i></span><b>${cls ? pct(p) : Math.round(p * 100) + '%'}</b></div>`;
  function drawTarget() {
    const f = T.f, P = T.passes;
    $('tname').textContent = f ? f.name : 'Your location'; $('tplace').textContent = (f && f.place ? f.place + '. ' : '') + coord(T.lat, T.lon);
    html($('fire'), f ? fireFacts(f) : '');
    $('phead').textContent = P.length ? `Next ${P.length === 1 ? '' : P.length + ' '}${S.night ? '' : 'daylight '}${P.length === 1 ? 'pass' : 'passes'} within ${S.lim}° off-nadir` : `No ${S.night ? '' : 'daylight '}pass within ${S.lim}° off-nadir in the next 60 days`;
    const wide = S.lim < 30 ? Orbit.findPasses(tle.rec, T.lat, T.lon, { from: Date.now(), days: P[0] ? (P[0].t - Date.now()) / DAY - 0.02 : 60, limit: 30, count: 1, night: S.night }).passes[0] : null, h = T.hidden.length;
    html($('pnote'), [wide ? `Sooner at a wider angle: ${utc(wide.t)}, ${wide.offNadir.toFixed(0)}° off-nadir.` : '', h ? `${h} night ${h === 1 ? 'pass is' : 'passes are'} hidden.` : '', online === false ? 'Live forecasts are not reachable from this copy.' + WEB : ''].filter(Boolean).join(' '));
    html($('passes'), P.map((p, i) => passCard(p, i)).join(''));
    $('morep').hidden = P.length < nPass;
  }
  function fireFacts(f) {
    const n = f.note || {}, o = f.off, g = f.gd, heat = f.h.slice(0, 7), top = Math.max(...heat, 100), end = DATA.seen;
    const src = [o ? link(o.url, o.agency) : '', g ? link(g.url, 'GDACS') : '', ...(n.links || []).map(l => link(l.u, l.t))].filter(Boolean);
    const hot = heat.slice(0, 4).filter(v => v >= 100).length, now = T.passes[T.i], better = now ? [60, 100].filter(L => L > S.len).map(L => [L, judge(f, now, L).burn]) : [], here = now ? judge(f, now).burn : 0, tip = better.find(b => b[1] - here >= 0.1);
    return `<dl class="grid"><div><dt>Burning</dt><dd>${esc(burningFor(f))}${f.since ? `<br><span class="soft">${f.atLeast ? 'since ' + fmt(f.since, 'UTC', { day: 'numeric', month: 'short' }) + ' or earlier' : 'since ' + fmt(f.since, 'UTC', { day: 'numeric', month: 'short' })}</span>` : ''}</dd></div>
<div><dt>Size</dt><dd>${esc(sizeOf(f))}<br><span class="soft">${esc(f.size.src)}</span></dd></div><div><dt>Landscape</dt><dd>${esc(f.land)}</dd></div>${o ? `<div><dt>Status</dt><dd>${esc(o.status)}<br><span class="soft">${esc(o.agency)}</span></dd></div>` : ''}</dl>
<h3>Heat inside a 20 km image here, by day</h3><div class="heat">${heat.map((v, i) => `<div><b>${num(v)}</b><i style="height:${Math.round(54 * v / top)}px"></i><span>${fmt(end - (i + 0.5) * DAY, 'UTC', { day: 'numeric', month: 'short' })}</span></div>`).reverse().join('')}</div>
<p class="soft">Megawatts seen by NASA's VIIRS satellites. 100 MW or more on ${hot} of the last 4 days.${tip ? ` A ${tip[0]} km long image raises the chance of catching strong fire from ${pct(here)} to ${pct(tip[1])}, because fronts move.` : ''}</p>
${n.text ? `<p class="soft">${esc(n.text)}</p>` : ''}${src.length ? `<p class="soft">Sources: ${src.join(', ')}</p>` : ''}
${f.news ? `<h3>In the news</h3><ul class="news">${f.news.top.map(s => `<li>${link(s.u, s.t)} <span class="soft">${esc(s.s)}, ${fmt(Date.parse(s.d), 'UTC', { day: 'numeric', month: 'short' })}</span></li>`).join('')}</ul><p class="soft">${count(f.news.n)} on ${f.news.sites} ${f.news.sites === 1 ? 'site' : 'sites'} name a bushfire within about 30 km of here, the latest on ${fmt(Date.parse(f.news.last || f.news.top[0].d), 'UTC', { day: 'numeric', month: 'short' })}. They are matched automatically, so check that a story is about this fire.</p>` : ''}`;
  }
  function passCard(p, i) {
    const f = T.f, j = f ? judge(f, p) : null, s = skyAt(T.sky, p.t), R = Orbit.reachKm(S.lim, p.alt), half = p.alt * Math.tan(HALF_FOV * RAD), x = -Math.sign(p.eastKm) * p.km, l = Math.max(-R, x - half), r = Math.min(R, x + half), pc = v => 50 + v / R * 50;
    const d = Orbit.drift(p, tle.epoch), far = p.t - Date.now() > 14.5 * DAY, spread = s && s.lo != null && s.hi - s.lo > 0 ? `, ${s.lo} to ${s.hi}% between models` : '';
    let odds = '';
    if (f && j.lead <= 8) odds = row('Still burning', j.burn) + (j.clear === null ? '' : row('Clear sky', j.clear)) + (s && s.bg != null ? row('Little haze', j.haze) : '') + row('Capture', j.chance, 'all');
    else if (s && s.clear != null) odds = row('Clear sky', s.clear / 100);
    const cloud = s && s.clear != null ? `${s.n} forecasts${spread}.${s.g ? ` GFS cloud ${s.g[0]}% (low ${s.g[1]}, middle ${s.g[2]}, high ${s.g[3]}).` : ''}` : far ? 'Cloud forecasts start 14 days ahead.' : T.busy ? 'The free weather service is busy. This page tries again in a minute.' : online === false ? '' : 'Cloud forecast is loading.';
    const due = p.t - 2 * DAY, task = due > Date.now() ? `Task by ${local(due)} for 2 days' notice.` : 'Less than 2 days away.';
    return `<li${i === T.i ? ' aria-current="true"' : ''}><div class="top"><div><b>${utc(p.t, 1)}</b>${TZ === 'UTC' ? '' : local(p.t, 1)}</div><span class="in">in ${span(p.t - Date.now())}</span></div>
${odds ? `<div class="odds">${odds}</div>` : ''}${cloud ? `<p class="soft">${cloud}</p>` : ''}
<div><div class="strip" role="img" aria-label="Where the ground track runs relative to the target"><i style="left:${pc(l)}%;width:${pc(r) - pc(l)}%"></i><b></b></div><div class="ends"><span>${R.toFixed(0)} km west</span><span>target</span><span>${R.toFixed(0)} km east</span></div></div>
<dl class="pf"><div><dt>Off-nadir</dt><dd>${p.offNadir.toFixed(1)}°${p.offNadir <= HALF_FOV ? ', overhead' : ', look ' + way(p.bearing)}</dd></div><div><dt>Track</dt><dd>${p.km.toFixed(0)} km ${way((p.bearing + 180) % 360)} of target</dd></div><div><dt>Sun</dt><dd>${p.day ? p.sun.toFixed(0) + '° high' : 'night'}</dd></div>${s && s.rh != null ? `<div><dt>Weather</dt><dd>${s.t2}°C, ${s.rh}% humidity, wind ${s.wind} km/h</dd></div>` : ''}${s && s.bg != null ? `<div><dt>Haze</dt><dd>${Score.hazeWord(s.bg)}</dd></div>` : ''}${s && Score.smoke(s.aod, s.bg) ? `<div><dt>Smoke</dt><dd>${Score.smoke(s.aod, s.bg)} plume forecast</dd></div>` : ''}</dl>
<p class="soft">${task} Orbit forecast: ${d.level.toLowerCase()}, timing ±${d.s < 10 ? d.s.toFixed(1) : d.s.toFixed(0)} s, track ±${d.km < 10 ? d.km.toFixed(1) : d.km.toFixed(0)} km${d.level === 'Indicative' ? '. Check again closer to the date' : ''}.</p>
<div class="row" style="margin:0"><button type="button" data-show="${i}"${i === T.i ? ' class="on"' : ''}>${i === T.i ? 'On the map' : 'Show on map'}</button><button type="button" data-copy="${i}">Copy request</button></div></li>`;
  }
  function drawMap(move) {
    const p = T.passes[T.i], hot = []; for (const f of FIRES) if (Math.abs(f.lat - T.lat) < 1.6 && Math.abs(f.lon - T.lon) < 1.8) for (const [a, b, d] of f.pts || []) hot.push([f.lat + a / 1000, f.lon + b / 1000, d]);
    $('nasaName').textContent = 'NASA ' + fmt(Date.parse(FireMap.setBase(S.base, T.lon)), 'UTC', { day: 'numeric', month: 'short' });
    FireMap.fires(ranked.map(r => r.f).concat(T.f && !ranked.some(r => r.f === T.f) ? [T.f] : []), S.fire); FireMap.show(T.lat, T.lon, { rec: tle.rec, pass: p, lenKm: S.len, limit: S.lim, hot });
    if (move) FireMap.fit(T.lat, T.lon, innerWidth < 980 ? 260 : 340);
    legend(null); drawCloud();
  }
  function legend(cloudText) {
    const p = T && T.passes[T.i]; if (!p) { $('legend').hidden = true; return; }
    $('legend').hidden = false; $('legend').innerHTML = `<b>${utc(p.t)}</b><div class="key"><span style="--k:var(--a)">image, 20 x ${S.len} km</span><span style="--k:var(--c)">ground track</span>${T.f ? '<span style="--k:#ff3d00;--r:50%">hotspots, last 24 h</span><span style="--k:#ffb000;--r:50%">day before</span>' : ''}</div>${cloudText || ''}`;
  }

  // ---- live forecasts (Open-Meteo)
  const live = async (pts, layers) => (await Forecast.sky(json, pts, layers)).map(x => ({ ...x, made: Date.now() }));    // newest wins
  async function refreshSky() {
    const me = T, want = T.passes.filter(p => p.t - Date.now() < 14.5 * DAY && !(skyAt(T.sky, p.t) || {}).g); if (!want.length) return;
    try {
      const s = await live(want.map(p => ({ lat: me.lat, lon: me.lon, t: p.t })), true); s.forEach(x => { if (x.clear !== null) me.sky.push(x); }); online = true;
      me.busy = s.some(x => x.clear === null) && (me.tries = (me.tries || 0) + 1) < 4;       // over the free service's limit per minute
    } catch (e) { me.busy = /429/.test(e.message) && (me.tries = (me.tries || 0) + 1) < 4; if (!me.busy && online === null) online = false; }
    if (me.busy) setTimeout(() => { if (T === me) refreshSky(); }, 65000);
    if (T === me) { drawTarget(); if (me.f) rank(); }
  }
  async function fillList() {                          // cloud odds for listed fires the scan had no forecast for
    const need = ranked.slice(0, 30).filter(r => r.j.clear === null).slice(0, 20); if (!need.length || online === false) return;
    try { const s = await live(need.map(r => ({ lat: r.f.lat, lon: r.f.lon, t: r.p.t }))); s.forEach((x, i) => { if (x.clear !== null) need[i].f.sky.push(x); }); online = true; if (!S.open) drawList(); } catch { if (online === null) online = false; }
  }
  // Forecast cloud over the map at pass time: the mean of five weather models on a coarse grid
  const grids = {}; let cloudTimer;
  function drawCloud() {
    clearTimeout(cloudTimer); FireMap.setCloud(null); const p = T && T.passes[T.i]; if (!S.cloud || !p) return;
    if (p.t - Date.now() > 10 * DAY) return legend('<span class="soft">Cloud map starts 10 days ahead.</span>');
    const id = T.lat.toFixed(1) + T.lon.toFixed(1) + Forecast.hourOf(p.t), put = g => { FireMap.setCloud(g); legend(`<div class="ramp"></div>Forecast cloud, clear to overcast. Mean of ${g.n} weather models.`); };
    if (grids[id]) return put(grids[id]);
    const me = T;
    cloudTimer = setTimeout(async () => {
      if (T !== me) return;                // closed or changed in the meantime
      const nx = 13, ny = 9, sy = 0.75, sx = 0.75 / Math.cos(Math.min(70, Math.abs(me.lat)) * RAD), la = [], lo = [];
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { la.push(Math.max(-89, Math.min(89, me.lat + ((ny - 1) / 2 - j) * sy)).toFixed(2)); lo.push(((((me.lon + (i - (nx - 1) / 2) * sx) + 180) % 360 + 360) % 360 - 180).toFixed(2)); }
      try {
        const r = await json(`https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&hourly=cloud_cover&models=gfs_seamless,ecmwf_ifs025,icon_seamless,gem_seamless,ukmo_seamless&start_hour=${Forecast.hourOf(p.t)}&end_hour=${Forecast.hourOf(p.t)}&timezone=UTC`); let n = 0;
        const v = r.map(q => { const a = Object.entries(q.hourly).filter(([k, x]) => k !== 'time' && x[0] != null).map(([, x]) => x[0]); n = Math.max(n, a.length); return a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0; });
        grids[id] = { lat0: me.lat - (ny - 1) / 2 * sy, lat1: me.lat + (ny - 1) / 2 * sy, lon0: me.lon - (nx - 1) / 2 * sx, lon1: me.lon + (nx - 1) / 2 * sx, nx, ny, v, n };
        if (T === me && T.passes[T.i] === p && S.cloud) put(grids[id]);
      } catch (e) { if (T === me) legend(`<span class="soft">${/429/.test(e.message) ? 'The free weather service is busy. Try again in a minute.' : 'The cloud map is not reachable from this copy.'}</span>`); }
    }, 600);
  }

  // ---- orbit data: the newest of every set we have, unless one was pasted by hand
  function chooseTle() {
    const c = [], add = (t, src) => { try { c.push({ ...Orbit.readTle(t), src }); } catch { } }, own = store.get('own'), live = store.get('live');
    if (own) add(own, 'pasted by you');
    if (!c.length) { add(STORED, 'Space-Track through SatNOGS DB'); if (DATA && DATA.tle) add(DATA.tle.text, DATA.tle.src); if (live) add(live.t, 'CelesTrak through the TLE API'); c.sort((a, b) => b.epoch - a.epoch); }
    const old = tle && tle.epoch; tle = c[0]; const a = (Date.now() - tle.epoch) / DAY;
    $('age').textContent = `Measured ${utc(tle.epoch)}, ${a < 2 ? Math.max(0, a * 24).toFixed(0) + ' hours' : a.toFixed(0) + ' days'} ago. Source: ${tle.src}.${a > 14 ? ' This is getting old, so load a newer set before tasking.' : ''}`;
    $('tle').value = tle.l1 + '\n' + tle.l2; $('reset').hidden = !own; return old !== tle.epoch;
  }
  async function liveTle() {
    const last = store.get('live'); if (last && Date.now() - last.at < 3 * HOUR) return;
    try { const j = await json(TLE_API), t = j.line1 + '\n' + j.line2; Orbit.readTle(t); store.set('live', { t, at: Date.now() }); if (chooseTle()) redraw(); } catch { }
  }
  function redraw() { if (S.open) { compute(); drawTarget(); drawMap(false); rank(); } else drawList(); }

  // ---- text for elsewhere
  function request(p) {
    const f = T.f, s = skyAt(T.sky, p.t), d = Orbit.drift(p, tle.epoch);
    return ['YAM-6 capture request', `Target: ${f ? f.name + (f.place ? ', ' + f.place : '') : 'typed location'} (${T.lat.toFixed(4)}, ${T.lon.toFixed(4)})`, `Pass: ${iso(p.t).slice(0, 19).replace('T', ' ')} UTC (${local(p.t, 1)})`, `Geometry: ${p.offNadir.toFixed(1)} degrees off-nadir, look ${way(p.bearing)}, track ${p.km.toFixed(0)} km ${way((p.bearing + 180) % 360)} of target, ${p.northbound ? 'northbound' : 'southbound'}`, `Image: 20 km swath, ${S.len} km along track, centred on the target`, `Sun: ${p.sun.toFixed(0)} degrees high`, s && s.clear != null ? `Clear sky: ${s.clear}% of ${s.n} forecasts` : '', f ? `Fire: burning ${burningFor(f)}, ${sizeOf(f)}, ${f.land.toLowerCase()}. Capture chance about ${pct(judge(f, p).chance)}` : '', `Orbit data: epoch ${iso(tle.epoch).slice(0, 19)}Z, expected timing error ${d.s.toFixed(1)} s`].filter(Boolean).join('\n');
  }
  async function copy(text, b) {
    let ok = true; try { await navigator.clipboard.writeText(text); } catch { const t = document.createElement('textarea'); t.value = text; document.body.append(t); t.select(); try { ok = document.execCommand('copy'); } catch { ok = false; } t.remove(); }
    const was = b.textContent; b.textContent = ok ? 'Copied' : 'Copying is blocked here'; setTimeout(() => b.textContent = was, 1800);
  }
  function csvList() {
    const q = v => /[",\n]/.test(v = String(v ?? '')) ? '"' + v.replace(/"/g, '""') + '"' : v;
    const rows = ranked.map(({ f, p, j, rep }, i) => [i + 1, f.name, f.country, f.place, f.lat, f.lon, days(f), f.size.ha ?? '', sizeOf(f), f.size.src, f.land, f.off ? f.off.status + ' (' + f.off.agency + ')' : '', iso(p.t).slice(0, 19) + 'Z', p.offNadir.toFixed(1), Math.round(j.chance * 100), Math.round(j.burn * 100), j.clear === null ? '' : Math.round(j.clear * 100), j.s && j.s.bg != null ? j.s.bg.toFixed(2) : '', j.s ? Score.smoke(j.s.aod, j.s.bg) : '', S.len, rep.any ? 'yes' : 'no', rep.n || rep.told ? 'near this fire' : rep.region ? 'district' : '', rep.n, rep.by].map(q).join(','));
    return ['rank,fire,country,place,lat,lon,days_burning,size_ha,size,size_source,landscape,status,pass_utc,off_nadir_deg,capture_chance_pct,still_burning_pct,clear_sky_pct,haze_aod_150km,smoke_plume_forecast,image_length_km,reported,media_evidence,news_stories,fire_service', ...rows].join('\n');
  }
  function how() {
    const name = { africa: 'African savanna', other: 'Elsewhere' }, c = DATA.check || {}, part = g => { const x = (c[g] || {})[S.len]; return x ? `<table><tr><th>${name[g]}, ${S.len} km image</th><th>Forecast</th><th>Really burning</th></tr>${x.bins.map(b => `<tr><td>${num(b[0])} cases</td><td>${b[1]}%</td><td>${b[2]}%</td></tr>`).join('')}</table>` : ''; };
    $('how').innerHTML = `<p><b>Capture = still burning x clear sky x little haze.</b></p>
<p><b>Order.</b> The list starts from satellite hotspots, and each fire is then looked up in the media. Fires reported by the media or listed by a fire service come first, then those only the satellites have seen. Within each group the best capture chance comes first. Reported fires with under 5% chance are named below the first group and stand at the end.</p>
<p><b>Media.</b> News comes from the GDELT Project, which reads news sites in over 60 languages, and from reports checked by hand. A story counts when its headline names a fire, it is no older than 10 days, and it places a bushfire within about 30 km of the hotspots. Small local outlets can be missing, so no news does not mean no fire.</p>
<p><b>Still burning</b> is the chance that at least 100 MW of fire will be inside the image at pass time. The scan learns it each time it runs, by aiming at every fire in the world as it looked 2 to 4 days earlier and checking what burned next. Steady heat is the best sign. Outside Africa a fire front has often moved out of a 20 km image after 3 days, so longer images help a lot.</p>
${part('africa')}${part('other')}
<p>Three adjustments on top are judgement, not measured: hot, dry wind raises the odds outside Africa and rain or cool damp air lowers them, and fires an agency calls controlled count for less.</p>
<p><b>Clear sky</b> is the share of up to 161 weather forecasts with under 30% cloud at the pass hour, from five centres: ECMWF, NOAA (GFS), DWD, Environment Canada and the UK Met Office. <b>Haze</b> is the Copernicus aerosol forecast for the air 150 km around, 5 days ahead. When the forecast has much more aerosol over the fire than around it, the list says a smoke plume is forecast.</p>
<p><b>Passes</b> use the method of the YAM-6-Fire-Proposal repo: SGP4 orbit, highest point of each pass seen from the target. They match Skyfield within a second and 0.1 km. Off-nadir is measured at the target, as in the repo; the spacecraft roll is about 0.93 of it.</p>
<p>The list covers fires of 1,000 ha or more, and from 300 ha when they are in the news. Gas flares, smelters, volcanoes and stubble burning are left out.</p>
<p>These are geometric opportunities. Check payload availability, power and manoeuvres with Loft Orbital.</p>`;
  }

  // ---- inputs
  const ONE = String.raw`[+-]?\d+(?:\.\d+)?\s*°?\s*`, clean = s => String(s).trim().replace(/[−–]/g, '-');
  const number = (s, neg) => { const m = clean(s).match(/^([+-]?\d+(?:\.\d+)?)\s*°?\s*([NSEW])?$/i); return m ? (m[2] && neg === m[2].toUpperCase() ? -1 : 1) * +m[1] : NaN; };
  const both = s => { const m = clean(s).match(new RegExp(`^(${ONE}[NS]?)\\s*[,;\\s]\\s*(${ONE}[EW]?)$`, 'i')); return m ? [m[1].trim(), m[2].trim()] : null; };
  const fail = t => { $('err').textContent = t; $('err').hidden = !t; };
  function submit() {
    const b = both($('lat').value) || both($('lon').value); if (b) { $('lat').value = b[0]; $('lon').value = b[1]; }
    const la = number($('lat').value, 'S'), lo = number($('lon').value, 'W');
    if (isNaN(la) || Math.abs(la) > 90) return fail('Latitude should be a number from -90 to 90. South is negative.');
    if (isNaN(lo) || Math.abs(lo) > 360) return fail('Longitude should be a number from -180 to 180. West is negative.');
    fail(''); open({ lat: la, lon: lo });
  }
  const toTop = () => { if (innerWidth < 980) $('target').scrollIntoView({ block: 'start' }); else $('panel').scrollTop = 0; };
  function tab(t) { if (S.tab === t) { if (t === 'fires' && S.open) close(); return; } S.tab = t; S.open = false; S.fire = null; T = null; FireMap.clearTarget(); $('legend').hidden = true; keep(); layout(); drawList(); if (t === 'point' && $('lat').value && $('lon').value) submit(); else if (t === 'fires') FireMap.world(ranked.map(r => r.f)); }
  function wire() {
    $('tabF').onclick = () => tab('fires'); $('tabP').onclick = () => tab('point'); $('back').onclick = close;
    $('list').onclick = e => { const b = e.target.closest('[data-key]'); if (b && open({ key: b.dataset.key })) toTop(); };
    $('passes').onclick = e => { const b = e.target.closest('[data-show]'), c = e.target.closest('[data-copy]'); if (b) { T.i = +b.dataset.show; T.want = T.passes[T.i].t; drawTarget(); drawMap(false); if (innerWidth < 980) $('mapwrap').scrollIntoView({ block: 'start' }); } if (c) copy(request(T.passes[+c.dataset.copy]), c); };
    $('form').onsubmit = e => { e.preventDefault(); submit(); };
    $('region').onchange = e => { S.region = e.target.value; show = 12; keep(); drawList(); fillList(); FireMap.world(ranked.map(r => r.f)); }; $('win').onchange = e => { S.win = e.target.value; show = 12; keep(); drawList(); fillList(); };
    $('order').onchange = e => { S.order = e.target.value; show = 12; keep(); drawList(); fillList(); FireMap.world(ranked.map(r => r.f)); };
    $('more').onclick = () => { show += 12; drawList(); fillList(); }; $('morep').onclick = () => { nPass += 3; compute(); drawTarget(); refreshSky(); };
    $('lim').onchange = e => { S.lim = +e.target.value; keep(); redraw(); refreshSky(); }; $('len').onchange = e => { S.len = +e.target.value; keep(); how(); redraw(); };
    $('night').onchange = e => { S.night = e.target.checked; keep(); redraw(); refreshSky(); };
    $('base').onchange = e => { S.base = e.target.value; keep(); if (T) return drawMap(false); const d = FireMap.setBase(S.base, T ? T.lon : 0); $('nasaName').textContent = 'NASA ' + fmt(Date.parse(d), 'UTC', { day: 'numeric', month: 'short' }); };
    $('cloudOn').onchange = e => { S.cloud = e.target.checked; keep(); if (T) { legend(null); drawCloud(); } };
    $('csvList').onclick = e => { const t = csvList(); try { const u = URL.createObjectURL(new Blob([t], { type: 'text/csv' })), a = document.createElement('a'); if (window.top !== window) throw 0; a.href = u; a.download = 'yam6-fires-' + iso(Date.now()).slice(0, 10) + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); } catch { copy(t, e.target); } };
    $('use').onclick = () => { try { const t = Orbit.readTle($('tle').value); store.set('own', t.l1 + '\n' + t.l2); chooseTle(); redraw(); $('msg').textContent = 'Using the set you pasted.'; } catch (e) { $('msg').textContent = e.message; } };
    $('reset').onclick = () => { store.set('own', null); chooseTle(); redraw(); $('msg').textContent = 'Back to the public orbit data.'; };
  }
  function sync() { ($('lim' + S.lim) || $('lim20')).checked = true; ($('len' + S.len) || $('len20')).checked = true; $('night').checked = S.night; $('cloudOn').checked = S.cloud; $('region').value = S.region; $('win').value = S.win; $('order').value = S.order; ({ map: $('baseMap'), sat: $('baseSat'), nasa: $('baseNasa') }[S.base] || $('baseMap')).checked = true; }

  async function boot(saved) {
    const world = window.YAM6_WORLD || await json('data/world.json').catch(() => []);
    S = { ...S, ...store.get('v2'), ...(saved && saved.tab ? saved : {}) }; load(window.YAM6_DATA);
    if (!DATA) load(await json('data/fires.json').catch(() => null));
    if (!DATA) load(await json(FEED).catch(() => null));
    if (!DATA) load({ made: iso(Date.now() - 9 * DAY), hotspots: iso(Date.now() - 9 * DAY), fires: [] });
    chooseTle(); sync(); wire(); FireMap.start($('map'), world, (la, lo) => { S.tab = 'point'; fail(''); open({ lat: +la.toFixed(3), lon: +lo.toFixed(3) }); }, k => { S.tab = 'fires'; if (open({ key: k })) toTop(); });
    $('nasaName').textContent = 'NASA ' + fmt(Date.parse(FireMap.setBase(S.base, 0)), 'UTC', { day: 'numeric', month: 'short' });
    drawList(); how(); layout();
    if (!(S.open && (S.fire ? open({ key: S.fire }) : S.lat !== null && open({ lat: S.lat, lon: S.lon })))) { S.open = false; layout(); FireMap.world(ranked.map(r => r.f)); }
    liveTle(); fillList();
    const fresh = await json(FEED).catch(() => null); if (fresh && load(fresh)) { chooseTle(); how(); if (S.open && T.f && !FIRES.some(f => f.key === S.fire)) { const near = FIRES.map(f => [Math.hypot(f.lat - T.lat, f.lon - T.lon), f]).sort((a, b) => a[0] - b[0])[0]; near && near[0] < 0.4 ? (rank(), open({ key: near[1].key })) : close(); } else if (S.open && T.f) { T.f = FIRES.find(f => f.key === S.fire); T.sky = T.f.sky; refreshSky(); } redraw(); fillList(); }
    setInterval(() => { if (document.hidden) return; if (S.open) { if (T.passes[0] && T.passes[0].t < Date.now()) compute(); drawTarget(); } else drawList(); }, 60000);
  }
  if (window.claude && window.claude.hot && window.claude.hot.snapshot) window.claude.hot.snapshot(() => S);
  window.claude && window.claude.hot && window.claude.hot.ready ? window.claude.hot.ready(boot) : boot();
})();
