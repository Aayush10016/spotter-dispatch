# Spotter Dispatch

A light, map-first weather routing workspace built with React and Django for the Spotter full stack assessment.

Enter two cities, a departure time, load in pounds, and a 10/25/50-mile sampling interval. Compare real road alternatives, inspect arrival-time weather at each checkpoint, and scrub a 0–48-hour corridor forecast. Recommendations follow the assignment's ordered risk criteria and explain the result.

## Run locally

Requires Python 3.11+ and Node 22. No API keys or database are required for the public demonstration providers.

```sh
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements-dev.txt
npm ci --prefix frontend
npm run build --prefix frontend
python manage.py collectstatic --noinput
python manage.py runserver
```

Open http://127.0.0.1:8000. For frontend development, run `npm run dev --prefix frontend` in a second terminal; Vite proxies `/api` to Django. The date picker explicitly shows the browser timezone, and requests send UTC timestamps.

```sh
pytest -q
npm test --prefix frontend
npm run build --prefix frontend
python manage.py check
```

## Core behavior

| Requirement | Implementation |
| --- | --- |
| Real alternatives | OSRM full road geometry and per-edge duration/distance annotations; requests up to three alternatives, then real via-point routes if necessary |
| Checkpoint spacing | Interpolation at cumulative road distances of 10/25/50 miles, plus both endpoints and final partial interval |
| ETA weather | Cumulative annotated edge time, not straight-line distance or constant average speed |
| Risk | Worst of wind, rain and snow categories; exact strict load cutoffs |
| Recommendation | Eligible routes ordered by Severe miles, High miles, distance-weighted average risk, travel time |
| Map | All route geometries; selected route risk segments, interactive checkpoint popups, arrival times and comparison controls |
| Corridor | Samples along all alternatives (~30 longitudinal slices per route plus any escalated checkpoints) with perpendicular ±10 mi lateral lanes; 49 hourly frames prefetched for Risk, Wind, Rain, and Snow playback |
| Failures | Explicit input/provider errors, unavailable weather marked Unknown, no fabricated routes or forecasts |

## Risk rules and ambiguity decisions

Values use mph, inches/hour, and pounds. The maximum condition category owns the checkpoint.

| Condition | Low | Moderate | High | Severe | No Travel |
| --- | --- | --- | --- | --- | --- |
| Wind | <25 | ≥25, <35 | ≥35, <45 | ≥45, <55 | ≥55 |
| Rain | <0.10 | ≥0.10, <0.25 | ≥0.25, <0.50 | ≥0.50, ≤1.00 | >1.00 |
| Snow | <0.5 | ≥0.5, <1.0 | ≥1.0, <2.0 | ≥2.0, ≤3.0 | >3.0 |

The PDF overlaps the exact rain/snow boundaries. This implementation gives a shared boundary to the higher category, except the explicitly strict No Travel thresholds: rain exactly 1.00 and snow exactly 3.0 remain Severe. Fractional wind values use continuous cutoffs at 25/35/45/55.

- Wind ≥55 mph: No Travel for any load.
- Wind ≥45 mph and load >30,000 lb: No Travel.
- Wind ≥35 mph and load >40,000 lb: at least Severe (the No Travel rule takes precedence).
- Segment exposure uses Voronoi/midpoint ownership around each checkpoint so risk miles sum cleanly to total route distance without double-counting single points. The final partial segment is included.
- Routes containing No Travel or Unknown miles cannot be recommended. If every route is excluded, the response has `recommended_id: null`.
- Severity scores 0–4 weight average risk by distance, not checkpoint count. No Travel miles are not silently folded into Severe miles; they make the route ineligible first.

## Forecast time and units

Departure must be timezone-aware and within the next 48 hours. Open-Meteo hourly precipitation represents the preceding hour. We select the hour ending at or just after checkpoint ETA, which contains that arrival time. Exact hourly arrivals use that exact hour. We also use that hour's wind sample; no claim of minute-level forecast precision is made.

Rain includes rain plus convective showers. Open-Meteo returns snowfall in centimeters even when rain uses inches; snowfall is divided by 2.54. Missing or out-of-horizon values remain Unknown. The adapter requests seven forecast days; it never substitutes the last known hour when an ETA exceeds coverage.

Route colors always represent checkpoint ETA risk. The corridor heatmap represents a common timestamp, departure plus the slider offset. Moving the slider does not alter the trip departure or recommendation. This distinction is printed beneath the timeline.

## Architecture

```text
React + Leaflet
  → Django input validation
  → OSRM geometry + annotated travel times
  → road-distance checkpoints + corridor samples
  → batched Open-Meteo hourly forecasts
  → pure risk classification + distance exposure
  → eligible route ranking
  → JSON with route risk, checkpoint log and 49 heatmap frames
```

`backend/routing/risk.py` is deterministic and framework independent. `providers.py` owns HTTP timeouts, caching and batches. `service.py` owns geometry, time alignment and orchestration. `views.py` handles the HTTP boundary. The frontend does not recalculate safety rules.

Provider responses are cached for ten minutes (city searches for one day). Forecast lookups deduplicate coordinates onto a 0.1° grid with per-cell caching and send parallel batches of up to 80 coordinates (max 6 workers). Planning supports up to 1,200 route checkpoints across the three options, plus perpendicular lateral corridor samples. Playback performs no network requests. Leaflet uses its canvas renderer with Voronoi-matched route segments; the heatmap renders an offscreen-buffered continuous corridor field.

## Deployment

Vercel is the preferred target; `vercel.json` uses native Django detection and builds React first. Django serves the React entry HTML, while collected assets are served by the platform. [Deployment instructions](docs/DEPLOYMENT.md) include environment variables and smoke checks. `render.yaml` provides a single-service alternative with Gunicorn and WhiteNoise.

## Verification

Automated verification covers 68 backend pytest cases and 7 frontend Vitest tests, production Vite bundling, and `python manage.py check`. A ready-to-enable GitHub Actions template is included at `docs/ci-workflow.yml`; move it to `.github/workflows/ci.yml` using GitHub’s editor or an authorization with workflow scope. The current CLI authorization can push application code but cannot create workflow files.

Browser verification covered the default trip, loading, recommendation and checkpoint table at mobile and desktop widths. See [verification notes](docs/VERIFICATION.md) for the latest evidence and deployment status.

## Deliberate limits

- Public OSRM uses a **car** profile. This assessment is weather-aware route comparison, not certified truck navigation. Bridge clearance, axle/weight limits, live traffic, driver hours and stops are not modeled.
- Public routing/geocoding/weather services have fair-use limits and no application SLA. OSRM may provide fewer than three distinct options; the app reports the actual count. Via-point alternatives may be longer detours. Production traffic needs supported provider contracts and distributed caching/rate limiting.
- City search is city-level geocoding, not street-address lookup.
- Corridor visualization is a sampled forecast risk field, not radar or a continuous weather model. The lateral grid is approximate, and snowfall has hourly forecast precision.
- No user accounts, stored trip history or database were added; they are outside the brief.

## Walkthrough

Use the [7-minute Loom outline](docs/LOOM.md). Record your own screen and explanation, showing the actual deployment, tests and known limits. A recording is not generated by this repository.

Data attribution: [OSRM](https://project-osrm.org/), [OpenStreetMap](https://www.openstreetmap.org/copyright), [Open-Meteo](https://open-meteo.com/). Open-Meteo weather attribution follows its CC BY 4.0 terms. Basemap tiles use Esri's public Light Gray Canvas service, with its source attribution shown on the map. Use an appropriately licensed production basemap provider for higher traffic.
