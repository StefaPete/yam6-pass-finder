# yam6-pass-finder

Plans image captures with the YAM-6 satellite: the next passes over any place, the cloud odds for each pass, and a ranked list of large wildfires burning now.

**Open the app: https://stefapete.github.io/yam6-pass-finder/**

## Project context

- **Project:** SmokeScout, onboard AI for wildfire smoke detection, demonstrated on YAM-6
- **Partners:** Loft Orbital, Swinburne University of Technology
- **Funding:** ASII (formerly SmartSat CRC)
- **Group:** Geospatial Science, Adelaide University (Stefan Peters)

## What it does

- **Fires to task** lists large active wildfires that YAM-6 can image in daylight, best chance first. Each has a name, place, coordinates, days burning, size, landscape, best pass and capture chance.
- **Any location** takes a latitude and longitude and lists the next passes.
- Every pass shows its time, off-nadir angle, image footprint, chance of clear sky, haze and weather, and the time to submit the task.
- The map shows forecast cloud at pass time over a topographic map, satellite imagery or the latest NASA daily image.

These are geometric opportunities. Payload availability, power and manoeuvres are for Loft Orbital to confirm.

## How the ranking works

**Capture chance = still burning x clear sky x little haze**

- **Still burning** is the chance of at least 100 MW of fire inside the image at pass time. Each scan relearns it from the past week: it aims at every fire in the world as it looked 2 to 4 days earlier, then checks what burned next. The app shows forecast against outcome under "How the ranking works".
- **Clear sky** is the share of up to 161 ensemble forecasts with under 30% cloud at the pass hour.
- **Haze** comes from the Copernicus aerosol forecast.
- **Order:** every satellite fire is looked up in the media. Fires reported by the media or listed by a fire service come first, then those only the satellites have seen, each group sorted by capture chance. Reported fires with under 5% chance are named below the first group. The ranking can be switched to capture chance only, or to reported fires only.
- Adjustments for fire weather, haze and containment status are judgement, not measured. They are in `js/score.js`.

The list covers fires of 1,000 ha or more, and from 300 ha when they are in the news. Gas flares, smelters, volcanoes and stubble burning are left out. Heat that stays in one place counts as a flare unless a fire service lists it, or at least two stories report a bushfire within 15 km and a quarter of the heat does move.

## Data

Every source is public and needs no account. Nothing is stored in Box.

| Dataset | Provider | Used for |
|---|---|---|
| VIIRS active fires, last 7 days | NASA FIRMS | finding fires, daily heat, burned area |
| Wildfire events over 5,000 ha | GDACS | size, start date |
| Bushfire incidents | SA CFS, NSW RFS, VicEmergency, Emergency WA, TasALERT | name, status, size |
| Bushfire news, past 10 days | GDELT Project (Global Knowledge Graph) | evidence that a fire is reported |
| Cloud ensembles, weather, aerosol | Open-Meteo (ECMWF, NOAA, DWD, Environment Canada, UK Met Office, Copernicus), CC BY 4.0 | cloud odds, fire weather, haze |
| Land cover, daily imagery | NASA GIBS (MODIS MCD12Q1, VIIRS) | landscape, background map |
| Place names, parks | OpenStreetMap contributors, ODbL | names |
| Towns (`data/towns.csv`) | GeoNames, CC BY 4.0; Natural Earth | names of remote fires |
| Topographic map, satellite imagery | Esri | background map |
| Country outlines | Natural Earth | background map |
| Orbit (TLE) | Space-Track through SatNOGS DB, CelesTrak through the TLE API | pass times |

A news story counts when its headline names a fire, it is no older than 10 days, and it mentions a bushfire within 250 characters of a place that lies within about 30 km of the hotspots (more for very large fires) and in the country the article is mostly about. The match is automatic and can be wrong, so the app links the stories. Small local outlets can be missing: no news does not mean no fire. Reports checked by hand are in `data/notes.json`.

Queensland and the Northern Territory have no incident feed the scan can read, so fires there carry satellite data only. `data/notes.json` holds hand-written details for fires that no feed describes. Each entry expires on its `until` date.

## Usage

The website is plain HTML and JavaScript without a build step. The scan needs Node 20 or later.

```bash
npm test         # pass times against Skyfield, fire detection, orbit data checks
npm run scan     # refresh data/fires.json (about 10 minutes, because free services limit the pace)
npm run local    # run after every change to js/ or css/: updates the file versions in index.html and packs
                 # everything into dist/yam6-pass-finder.html, which opens with a double click
```

GitHub runs the scan four times a day (`.github/workflows/scan.yml`).

| Path | Contents |
|---|---|
| `js/orbit.js` | pass prediction |
| `js/score.js` | capture chance |
| `js/map.js`, `js/app.js` | the page |
| `scripts/` | the fire scan |
| `tests/` | tests and Skyfield reference passes |

## Accuracy

Pass prediction is a port of `satellite.py` and `passage.py` from the YAM-6-Fire-Proposal repo. It matches Skyfield within 0.2 s and 0.1 km. Real timing drifts as the orbit data ages: about 1 s after 3 days and 40 s after 3 weeks. Off-nadir angle is measured at the target.

## Authors and contact

- Stefan Peters, Adelaide University (stefan.peters@adelaide.edu.au)
- Yu Sun, Swinburne University of Technology: original pass prediction method (YAM-6-Fire-Proposal)

## Licence

Code is released under the MIT Licence; see `LICENSE`. Leaflet (BSD-2-Clause) and satellite.js (MIT) are included in `vendor/` with their licences. Data are subject to the licences of their providers listed above.

## How to cite

Peters, S. and Sun, Y. (2026) yam6-pass-finder. GitHub: https://github.com/StefaPete/yam6-pass-finder
