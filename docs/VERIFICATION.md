# Verification evidence

Local verification on 10 December 2026:

- Backend: 68 deterministic pytest cases passed. Coverage includes every weather boundary, strict load cutoffs, missing values, invalid values, Voronoi midpoint segment exposure without double-counting, all recommendation tiebreakers, checkpoint interpolation, forecast alignment, snowfall conversion, grid-cell deduplication, load-aware corridor heatmap generation, request validation, CSRF rejection and API provider errors.
- Frontend: 7 presentation tests passed, including hour rounding, preserving road geometry between checkpoint boundaries, Voronoi midpoint segment splitting, heatmap metric level mapping, Unknown color and local datetime formatting.
- Production frontend: Vite build completed successfully (about 121 KB gzipped JS).
- Django: system check passed.
- Dependencies: npm audit reported zero known vulnerabilities after updating Vitest to its patched release.
- Real services: city geocoding succeeded; Chicago–Detroit returned three routes of about 281, 282 and 336 miles, complete ETA weather and 66 corridor samples. Live forecasts were Low during this verification. No forecasts are hardcoded into the product.
- Browser: real default comparison completed, three options and checkpoint table rendered without console errors; mobile and desktop layouts inspected. Initial tile-provider inspection revealed an API-key watermark, so the browser also received blocked images from OpenStreetMap's public service, so the final basemap uses Esri Light Gray Canvas with its published attribution.

The original `router.osrm.org` endpoint failed TLS certificate validation during testing. The application now uses `router.project-osrm.org`, which passed TLS and returned real routes. Certificate verification was kept enabled.

GitHub repository created and owner/push permission verified through the connected account: `Aayush10016/spotter-dispatch`.

Production deployment: https://spotter-dispatch.vercel.app . Anonymous HTTP checks passed for the home page, health endpoint and both JS/CSS assets. A production POST with a valid CSRF cookie returned 200 in 2.8 seconds, with three real routes, 41 checkpoints and 66 corridor samples.

The Vercel startup path was corrected after the first deployment failed; the successful production app uses the explicit root WSGI entrypoint. GitHub Actions is supplied as `docs/ci-workflow.yml` because the refreshed CLI authorization lacks workflow scope; no remote CI run is claimed. Local automated checks were run successfully.

Automatic GitHub-to-Vercel deploy connection was unavailable through the current Vercel integration. The production release was published using the authenticated Vercel CLI. The app and repository are accessible independently.
