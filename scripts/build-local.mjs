// Run this before you commit a change to js/, css/ or vendor/. It does two things:
// 1. puts a version on every file link in index.html, so that browsers fetch a changed file at once and never mix old and new files
// 2. packs the whole app into one file that opens with a double click: dist/yam6-pass-finder.html
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
const root = new URL('../', import.meta.url), rd = p => fs.readFile(new URL(p, root), 'utf8');
let h = (await rd('index.html')).replace(/\?v=[0-9a-f]{8}"/g, '"');
let site = h; for (const [, file] of h.matchAll(/(?:src|href)="((?:js|css|vendor)\/[\w.]+)"/g)) site = site.replace(`"${file}"`, `"${file}?v=${createHash('sha256').update(await rd(file)).digest('hex').slice(0, 8)}"`);
await fs.writeFile(new URL('index.html', root), site);
const swap = (a, b) => { if (h.split(a).length !== 2) throw Error('expected once: ' + a); h = h.replace(a, () => b); };
const script = s => '<script>\n' + s.replace(/<\/script/gi, '<\\/script').replace(/^\/\/# sourceMappingURL.*$/m, '') + '\n</script>';
const css = (await rd('vendor/leaflet.css')).replace(/url\((?!data:)[^)]*\)/g, 'none');
swap('<link rel="stylesheet" href="vendor/leaflet.css">', '<style>\n' + css + '\n</style>');
swap('<link rel="stylesheet" href="css/style.css">', '<style>\n' + await rd('css/style.css') + '\n</style>');
const data = JSON.stringify(JSON.parse(await rd('data/fires.json'))).replace(/</g, '\\u003c'), world = JSON.stringify(JSON.parse(await rd('data/world.json'))).replace(/</g, '\\u003c');
swap('<script src="vendor/satellite.min.js"></script>', `<script>window.YAM6_WORLD=${world};\nwindow.YAM6_DATA=${data};</script>\n` + script(await rd('vendor/satellite.min.js')));
for (const f of ['vendor/leaflet.js', 'js/orbit.js', 'js/score.js', 'js/forecast.js', 'js/map.js', 'js/app.js']) swap(`<script src="${f}"></script>`, script(await rd(f)));
await fs.mkdir(new URL('dist/', root), { recursive: true });
await fs.writeFile(new URL('dist/yam6-pass-finder.html', root), h);
console.log('dist/yam6-pass-finder.html', Math.round(h.length / 1024), 'KB');
