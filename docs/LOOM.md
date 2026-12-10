# Loom walkthrough: about 7 minutes

Record a 5–10 minute screen walkthrough using your own voice. Keep a browser on the deployed application and an editor/terminal ready with the risk code and tests. Hide unrelated tabs and notifications.

| Time | Show | Explain |
| --- | --- | --- |
| 0:00–0:40 | Public app URL and trip workspace | The task: compare real road options against weather at arrival time for a specified load. Explain the light dispatch layout. |
| 0:40–1:40 | Search origin/destination, choose departure, load and interval; compare | City selection, visible timezone, 10/25/50-mile spacing, loading/error behavior. Use a trip you verified just before recording. |
| 1:40–2:40 | Route comparison and map | Three real alternatives when available; recommendation follows Severe miles, High miles, average risk and duration. Select another route and open a checkpoint popup. |
| 2:40–3:30 | Checkpoint table | Cumulative road distance, final partial interval, ETA and weather units. Forecast time is selected using arrival, not the current weather. |
| 3:30–4:20 | Forecast playback and slider to +48h | Corridor sampling, lateral weather cells and preloaded hourly frames. Explain why the route's ETA colors stay fixed while the heatmap changes. |
| 4:20–5:30 | `risk.py`, selected boundary tests | Strict >30,000/>40,000 load boundaries, rain/snow overlaps resolved conservatively, No Travel exclusion, distance weighting and ranking order. Run the tests. |
| 5:30–6:20 | Provider/service files and CI | Batched weather requests, cached upstream data, timeouts, validation and explicit missing weather handling. Note tests use deterministic provider responses. |
| 6:20–7:00 | README limits and deployed app | OSRM car profile, no truck clearance/HOS, city-level geocoding and provider coverage. State one concrete next step: supported truck routing and distributed cache/rate limiting. |

If the live forecast is all Low, say so. Show the deterministic boundary tests to explain hazardous cases rather than altering live data. If all routes are blocked, explain the absence of a recommendation.

Before submitting, open the Loom link in an incognito/private window to check reviewer access. Submit the GitHub repository, verified hosted URL and your actual Loom recording link together. Do not submit the outline as a video link.
